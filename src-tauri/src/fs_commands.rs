use crate::portable_path;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileTreeNode {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub children: Option<Vec<FileTreeNode>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileMetadata {
    pub mtime: u64,
    pub size: u64,
}

const IGNORED_DIRS: &[&str] = &[".git", "node_modules", "target", "dist", ".next"];

fn is_supported_doc(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|s| s.to_str()) else {
        return false;
    };
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "md" | "markdown" | "mdown" | "txt"
    )
}

fn read_dir_recursive(dir: &Path, depth: usize) -> Result<Vec<FileTreeNode>, String> {
    if depth > 8 {
        return Ok(Vec::new());
    }

    let entries =
        fs::read_dir(dir).map_err(|e| format!("读取目录失败 ({}): {}", dir.display(), e))?;
    let mut dirs = Vec::new();
    let mut files = Vec::new();

    for entry in entries {
        let entry = entry.map_err(|e| format!("读取目录条目失败 ({}): {}", dir.display(), e))?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let file_type = entry
            .file_type()
            .map_err(|e| format!("读取文件类型失败 ({}): {}", path.display(), e))?;

        // Do not follow symlinks: they may escape the selected workspace or form cycles.
        if file_type.is_symlink() || name.starts_with('.') {
            continue;
        }

        if file_type.is_dir() {
            if IGNORED_DIRS.contains(&name.as_str()) {
                continue;
            }
            let children = read_dir_recursive(&path, depth + 1)?;
            dirs.push(FileTreeNode {
                name,
                path: path.to_string_lossy().to_string(),
                is_dir: true,
                children: Some(children),
            });
        } else if file_type.is_file() && is_supported_doc(&path) {
            files.push(FileTreeNode {
                name,
                path: path.to_string_lossy().to_string(),
                is_dir: false,
                children: None,
            });
        }
    }

    dirs.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    files.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    dirs.extend(files);
    Ok(dirs)
}

#[tauri::command]
pub fn list_workspace_tree(root_path: String) -> Result<Vec<FileTreeNode>, String> {
    let root = Path::new(&root_path);
    if !root.exists() || !root.is_dir() {
        return Err(format!("工作目录不存在或不是文件夹: {}", root_path));
    }
    read_dir_recursive(root, 0)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceContentMatch {
    pub file_path: String,
    pub file_name: String,
    pub line_number: usize,
    pub line_preview: String,
    pub context_before: String,
    pub context_after: String,
    pub match_count: usize,
    pub file_modified: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceContentSearchResult {
    pub matches: Vec<WorkspaceContentMatch>,
    pub truncated: bool,
    pub skipped_large_files: usize,
    pub unreadable_files: usize,
}

const MAX_CONTENT_SEARCH_RESULTS: usize = 200;
const MAX_CONTENT_SEARCH_FILE_BYTES: u64 = 5 * 1024 * 1024;
const MAX_CONTENT_SEARCH_DEPTH: usize = 8;
const MAX_LINE_PREVIEW_CHARS: usize = 240;

#[derive(Debug, Clone, Copy)]
struct ContentSearchOptions {
    case_sensitive: bool,
    whole_word: bool,
}

enum WorkspaceSearchTarget {
    Workspace,
    Folder(PathBuf),
    File(PathBuf),
}

fn is_word_char(value: char) -> bool {
    value.is_ascii_alphanumeric() || value == '_'
}

fn count_line_matches(
    line: &str,
    query: &str,
    lowercase_query: &str,
    options: ContentSearchOptions,
) -> usize {
    if query.is_empty() {
        return 0;
    }
    let lowercased_line = if options.case_sensitive {
        String::new()
    } else {
        line.to_lowercase()
    };
    let haystack = if options.case_sensitive {
        line
    } else {
        lowercased_line.as_str()
    };
    let needle = if options.case_sensitive {
        query
    } else {
        lowercase_query
    };
    if needle.is_empty() {
        return 0;
    }
    let first_is_word = needle.chars().next().map(is_word_char).unwrap_or(false);
    let last_is_word = needle.chars().last().map(is_word_char).unwrap_or(false);

    let mut count = 0usize;
    let mut search_from = 0usize;
    while search_from < haystack.len() {
        let Some(relative) = haystack[search_from..].find(needle) else {
            break;
        };
        let start = search_from + relative;
        let end = start + needle.len();
        let boundary_ok = !options.whole_word
            || !(first_is_word
                && haystack[..start]
                    .chars()
                    .next_back()
                    .map(is_word_char)
                    .unwrap_or(false))
                && !(last_is_word
                    && haystack[end..]
                        .chars()
                        .next()
                        .map(is_word_char)
                        .unwrap_or(false));
        if boundary_ok {
            count += 1;
            search_from = end;
        } else {
            let next_after_start = haystack[start..]
                .chars()
                .next()
                .map(|value| start + value.len_utf8())
                .unwrap_or(haystack.len());
            search_from = next_after_start.max(start + 1);
        }
    }
    count
}

fn line_preview(line: &str) -> String {
    let trimmed = line.trim();
    let mut preview: String = trimmed.chars().take(MAX_LINE_PREVIEW_CHARS).collect();
    if trimmed.chars().count() > MAX_LINE_PREVIEW_CHARS {
        preview.push('…');
    }
    preview
}

fn push_file_content_matches(
    path: &Path,
    content: &str,
    query: &str,
    lowercase_query: &str,
    options: ContentSearchOptions,
    file_modified: u64,
    result: &mut WorkspaceContentSearchResult,
) {
    let file_path = portable_path(path);
    let file_name = path
        .file_name()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_default();
    let lines: Vec<&str> = content.lines().collect();
    for (index, line) in lines.iter().enumerate() {
        let match_count = count_line_matches(line, query, lowercase_query, options);
        if match_count == 0 {
            continue;
        }
        if result.matches.len() >= MAX_CONTENT_SEARCH_RESULTS {
            result.truncated = true;
            break;
        }
        let context_before = if index > 0 {
            line_preview(lines[index - 1])
        } else {
            String::new()
        };
        let context_after = if index + 1 < lines.len() {
            line_preview(lines[index + 1])
        } else {
            String::new()
        };
        result.matches.push(WorkspaceContentMatch {
            file_path: file_path.clone(),
            file_name: file_name.clone(),
            line_number: index + 1,
            line_preview: line_preview(line),
            context_before,
            context_after,
            match_count,
            file_modified,
        });
    }
}

fn search_workspace_file(
    path: &Path,
    query: &str,
    lowercase_query: &str,
    options: ContentSearchOptions,
    result: &mut WorkspaceContentSearchResult,
) {
    let metadata = match fs::metadata(path) {
        Ok(metadata) => metadata,
        Err(_) => {
            result.unreadable_files += 1;
            return;
        }
    };
    if metadata.len() > MAX_CONTENT_SEARCH_FILE_BYTES {
        result.skipped_large_files += 1;
        return;
    }
    let content = match fs::read_to_string(path) {
        Ok(content) => content,
        Err(_) => {
            result.unreadable_files += 1;
            return;
        }
    };
    let file_modified = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0);
    push_file_content_matches(
        path,
        &content,
        query,
        lowercase_query,
        options,
        file_modified,
        result,
    );
}

fn search_workspace_dir(
    dir: &Path,
    depth: usize,
    query: &str,
    lowercase_query: &str,
    options: ContentSearchOptions,
    result: &mut WorkspaceContentSearchResult,
) -> Result<(), String> {
    if depth > MAX_CONTENT_SEARCH_DEPTH || result.truncated {
        return Ok(());
    }

    let mut entries = fs::read_dir(dir)
        .map_err(|error| format!("读取搜索目录失败 ({}): {}", dir.display(), error))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| format!("读取搜索目录条目失败 ({}): {}", dir.display(), error))?;
    entries.sort_by_key(|entry| entry.file_name().to_string_lossy().to_lowercase());

    for entry in entries {
        if result.truncated {
            break;
        }

        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let file_type = entry
            .file_type()
            .map_err(|error| format!("读取文件类型失败 ({}): {}", path.display(), error))?;

        // Never follow symlinks or traverse hidden/build directories.
        if file_type.is_symlink() || name.starts_with('.') {
            continue;
        }

        if file_type.is_dir() {
            if IGNORED_DIRS.contains(&name.as_str()) {
                continue;
            }
            search_workspace_dir(
                &path,
                depth + 1,
                query,
                lowercase_query,
                options,
                result,
            )?;
            continue;
        }

        if !file_type.is_file() || !is_supported_doc(&path) {
            continue;
        }

        search_workspace_file(&path, query, lowercase_query, options, result);
    }

    Ok(())
}

fn resolve_workspace_search_target(
    root: &Path,
    scope: &str,
    target_path: &str,
) -> Result<WorkspaceSearchTarget, String> {
    let normalized_scope = scope.trim().to_ascii_lowercase();
    if normalized_scope.is_empty() || normalized_scope == "workspace" || normalized_scope == "all" {
        return Ok(WorkspaceSearchTarget::Workspace);
    }
    if normalized_scope == "folder" {
        let target = if target_path.trim().is_empty() {
            root.to_path_buf()
        } else {
            PathBuf::from(target_path)
        };
        let canonical = target
            .canonicalize()
            .map_err(|error| format!("无法访问搜索文件夹: {}", error))?;
        if !canonical.is_dir() {
            return Err(format!("搜索范围不是文件夹: {}", canonical.display()));
        }
        if !canonical.starts_with(root) {
            return Err(format!(
                "搜索文件夹不在当前工作目录内: {}",
                canonical.display()
            ));
        }
        return Ok(WorkspaceSearchTarget::Folder(canonical));
    }
    if normalized_scope == "currentfile" || normalized_scope == "current_file" {
        if target_path.trim().is_empty() {
            return Err("当前文档尚未保存到磁盘，无法搜索当前文件".to_string());
        }
        let canonical = PathBuf::from(target_path)
            .canonicalize()
            .map_err(|error| format!("无法访问当前文档: {}", error))?;
        if !canonical.is_file() {
            return Err(format!("搜索目标不是文件: {}", canonical.display()));
        }
        if !canonical.starts_with(root) {
            return Err(format!(
                "搜索文件不在当前工作目录内: {}",
                canonical.display()
            ));
        }
        if !is_supported_doc(&canonical) {
            return Err("仅支持搜索 Markdown 文本文件".to_string());
        }
        return Ok(WorkspaceSearchTarget::File(canonical));
    }
    Err(format!("不支持的搜索范围: {}", scope))
}

fn search_workspace_content_sync(
    root_path: String,
    query: String,
    case_sensitive: bool,
    whole_word: bool,
    scope: String,
    target_path: String,
) -> Result<WorkspaceContentSearchResult, String> {
    let query = query.trim().to_string();
    if query.is_empty() {
        return Ok(WorkspaceContentSearchResult {
            matches: Vec::new(),
            truncated: false,
            skipped_large_files: 0,
            unreadable_files: 0,
        });
    }

    let root = Path::new(&root_path)
        .canonicalize()
        .map_err(|error| format!("无法访问工作目录: {}", error))?;
    if !root.is_dir() {
        return Err(format!("工作目录不是文件夹: {}", root.display()));
    }
    let target = resolve_workspace_search_target(&root, &scope, &target_path)?;

    let mut result = WorkspaceContentSearchResult {
        matches: Vec::new(),
        truncated: false,
        skipped_large_files: 0,
        unreadable_files: 0,
    };
    let lowercase_query = query.to_lowercase();
    let options = ContentSearchOptions {
        case_sensitive,
        whole_word,
    };
    match target {
        WorkspaceSearchTarget::Workspace => search_workspace_dir(
            &root,
            0,
            &query,
            &lowercase_query,
            options,
            &mut result,
        )?,
        WorkspaceSearchTarget::Folder(folder) => search_workspace_dir(
            &folder,
            0,
            &query,
            &lowercase_query,
            options,
            &mut result,
        )?,
        WorkspaceSearchTarget::File(file) => {
            search_workspace_file(&file, &query, &lowercase_query, options, &mut result);
        }
    }
    Ok(result)
}

#[tauri::command]
pub async fn search_workspace_content(
    root_path: String,
    query: String,
    case_sensitive: bool,
    whole_word: bool,
    scope: String,
    target_path: String,
) -> Result<WorkspaceContentSearchResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        search_workspace_content_sync(
            root_path,
            query,
            case_sensitive,
            whole_word,
            scope,
            target_path,
        )
    })
    .await
    .map_err(|error| format!("工作空间搜索任务执行失败: {}", error))?
}

#[tauri::command]
pub fn create_markdown_file(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    if target.exists() {
        return Err(format!("文件已存在: {}", path));
    }
    if let Some(parent) = target.parent() {
        if !parent.exists() {
            fs::create_dir_all(parent).map_err(|e| format!("创建父目录失败: {}", e))?;
        }
    }
    fs::write(target, b"").map_err(|e| format!("创建文件失败: {}", e))
}

#[tauri::command]
pub fn create_directory(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    if target.exists() {
        return Err(format!("文件夹已存在: {}", path));
    }
    fs::create_dir_all(target).map_err(|e| format!("创建文件夹失败: {}", e))
}

#[tauri::command]
pub fn rename_entry(old_path: String, new_path: String) -> Result<(), String> {
    let src = Path::new(&old_path);
    let dst = Path::new(&new_path);
    if !src.exists() {
        return Err(format!("源路径不存在: {}", old_path));
    }
    if dst.exists() {
        return Err(format!("目标路径已存在: {}", new_path));
    }
    fs::rename(src, dst).map_err(|e| format!("重命名失败: {}", e))
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EntryDeleteOutcome {
    /// `trashed` | `permanent` | `failed`
    pub status: String,
    pub path: String,
    /// `unsupported` | `permission` | `cancelled` | `failed`
    pub error_kind: Option<String>,
    pub message: Option<String>,
}

const DELETE_STATUS_TRASHED: &str = "trashed";
const DELETE_STATUS_PERMANENT: &str = "permanent";
const DELETE_STATUS_FAILED: &str = "failed";
const DELETE_ERROR_UNSUPPORTED: &str = "unsupported";
const DELETE_ERROR_PERMISSION: &str = "permission";
const DELETE_ERROR_CANCELLED: &str = "cancelled";
const DELETE_ERROR_FAILED: &str = "failed";
const ERROR_ACCESS_DENIED_CODE: i32 = 5;
const ERROR_SHARING_VIOLATION_CODE: i32 = 32;
const ERROR_LOCK_VIOLATION_CODE: i32 = 33;
const DE_ACCESSDENIEDSRC_CODE: i32 = 0x78;
const DE_CANCELLED_CODE: i32 = 0x4C7;

fn trash_success(path: &str) -> EntryDeleteOutcome {
    EntryDeleteOutcome {
        status: DELETE_STATUS_TRASHED.to_string(),
        path: path.to_string(),
        error_kind: None,
        message: None,
    }
}

fn trash_failure(path: &str, error_kind: &str, message: impl Into<String>) -> EntryDeleteOutcome {
    EntryDeleteOutcome {
        status: DELETE_STATUS_FAILED.to_string(),
        path: path.to_string(),
        error_kind: Some(error_kind.to_string()),
        message: Some(message.into()),
    }
}

fn permanent_success(path: &str, message: Option<String>) -> EntryDeleteOutcome {
    EntryDeleteOutcome {
        status: DELETE_STATUS_PERMANENT.to_string(),
        path: path.to_string(),
        error_kind: None,
        message,
    }
}

fn classify_shell_delete_error(code: i32, aborted: bool) -> (&'static str, String) {
    if aborted || code == DE_CANCELLED_CODE {
        return (
            DELETE_ERROR_CANCELLED,
            "已取消移入回收站操作，文件未被删除。".to_string(),
        );
    }
    if code == ERROR_SHARING_VIOLATION_CODE || code == ERROR_LOCK_VIOLATION_CODE {
        return (
            DELETE_ERROR_PERMISSION,
            format!(
                "移入回收站失败：文件正被其他程序占用（错误码 {}），文件未被删除。",
                code
            ),
        );
    }
    if code == ERROR_ACCESS_DENIED_CODE || code == DE_ACCESSDENIEDSRC_CODE {
        return (
            DELETE_ERROR_PERMISSION,
            format!(
                "移入回收站失败：没有访问权限（错误码 {}），文件未被删除。",
                code
            ),
        );
    }
    (
        DELETE_ERROR_FAILED,
        format!(
            "移入回收站失败（错误码 {}），文件未被删除。",
            code
        ),
    )
}

#[cfg(target_os = "windows")]
fn drive_root_for_shell_path(path: &str) -> Option<String> {
    let bytes = path.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        Some(format!("{}:\\", &path[..1]))
    } else {
        None
    }
}

#[cfg(target_os = "windows")]
fn is_recycle_bin_supported_drive_type(drive_type: u32) -> bool {
    use windows_sys::Win32::System::WindowsProgramming::DRIVE_FIXED;
    drive_type == DRIVE_FIXED
}

#[cfg(target_os = "windows")]
fn supports_system_recycle_bin(shell_path: &str) -> bool {
    use windows_sys::Win32::Storage::FileSystem::GetDriveTypeW;

    let Some(root) = drive_root_for_shell_path(shell_path) else {
        return false;
    };
    let wide: Vec<u16> = root.encode_utf16().chain(Some(0)).collect();
    let drive_type = unsafe { GetDriveTypeW(wide.as_ptr()) };
    is_recycle_bin_supported_drive_type(drive_type)
}

#[cfg(target_os = "windows")]
fn windows_shell_move_to_trash(target: &Path, display_path: &str) -> EntryDeleteOutcome {
    use windows_sys::Win32::System::Com::{
        CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED,
    };
    use windows_sys::Win32::UI::Shell::{
        FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FOF_WANTNUKEWARNING,
        FO_DELETE, SHFILEOPSTRUCTW, SHFileOperationW,
    };

    if !supports_system_recycle_bin(display_path) {
        return trash_failure(
            display_path,
            DELETE_ERROR_UNSUPPORTED,
            "当前驱动器或网络位置不支持系统回收站，文件未被删除。",
        );
    }

    let shell_path = display_path.to_string();
    let joined = std::thread::spawn(move || -> (i32, bool) {
        // SHFileOperation must run in an STA thread; a dedicated thread also
        // keeps the shell call off the UI/IPC thread.
        let com_initialized =
            unsafe { CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED as u32) } >= 0;

        // The shell expects a double NUL terminated UTF-16 path list.
        let mut wide: Vec<u16> = shell_path.encode_utf16().collect();
        wide.push(0);
        wide.push(0);

        let mut operation: SHFILEOPSTRUCTW = unsafe { std::mem::zeroed() };
        operation.wFunc = FO_DELETE;
        operation.pFrom = wide.as_ptr();
        operation.pTo = std::ptr::null();
        operation.fFlags = (FOF_ALLOWUNDO
            | FOF_NOCONFIRMATION
            | FOF_NOERRORUI
            | FOF_SILENT
            | FOF_WANTNUKEWARNING) as u16;

        let code = unsafe { SHFileOperationW(&mut operation) };
        let aborted = operation.fAnyOperationsAborted != 0;

        if com_initialized {
            unsafe { CoUninitialize() };
        }
        (code, aborted)
    })
    .join();

    let (code, aborted) = match joined {
        Ok(outcome) => outcome,
        Err(_) => {
            return trash_failure(
                display_path,
                DELETE_ERROR_FAILED,
                "移入回收站失败：系统外壳操作异常中断，文件未被删除。",
            );
        }
    };

    if code == 0 && !aborted {
        if target.exists() {
            return trash_failure(
                display_path,
                DELETE_ERROR_FAILED,
                "移入回收站未完成，文件仍保留在原位置。",
            );
        }
        return trash_success(display_path);
    }

    let (error_kind, message) = classify_shell_delete_error(code, aborted);
    trash_failure(display_path, error_kind, message)
}

#[tauri::command]
pub fn move_entry_to_trash(path: String) -> EntryDeleteOutcome {
    let target = Path::new(&path);
    let display_path = portable_path(target);
    if !target.exists() {
        return trash_success(&display_path);
    }

    #[cfg(target_os = "windows")]
    {
        windows_shell_move_to_trash(target, &display_path)
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = target;
        trash_failure(
            &display_path,
            DELETE_ERROR_UNSUPPORTED,
            "当前平台暂不支持移入系统回收站，文件未被删除。",
        )
    }
}

#[tauri::command]
pub fn delete_entry(path: String) -> Result<EntryDeleteOutcome, String> {
    let target = Path::new(&path);
    let display_path = portable_path(target);
    if !target.exists() {
        return Ok(permanent_success(
            &display_path,
            Some("路径已不存在，无需删除。".to_string()),
        ));
    }
    if target.is_dir() {
        fs::remove_dir_all(target).map_err(|e| format!("删除文件夹失败: {}", e))?;
    } else {
        fs::remove_file(target).map_err(|e| format!("删除文件失败: {}", e))?;
    }
    Ok(permanent_success(&display_path, None))
}

#[tauri::command]
pub fn get_file_mtime(path: String) -> Result<Option<u64>, String> {
    let target = Path::new(&path);
    let meta = match fs::metadata(target) {
        Ok(meta) => meta,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("读取文件元信息失败: {}", error)),
    };
    let modified = meta
        .modified()
        .map_err(|e| format!("读取修改时间失败: {}", e))?;
    let duration = modified
        .duration_since(UNIX_EPOCH)
        .map_err(|e| format!("计算时间戳失败: {}", e))?;
    Ok(Some(duration.as_millis() as u64))
}

#[tauri::command]
pub fn get_file_metadata(path: String) -> Result<Option<FileMetadata>, String> {
    let target = Path::new(&path);
    let meta = match fs::metadata(target) {
        Ok(meta) => meta,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("读取文件元信息失败: {}", error)),
    };
    let modified = meta
        .modified()
        .map_err(|e| format!("读取修改时间失败: {}", e))?;
    let duration = modified
        .duration_since(UNIX_EPOCH)
        .map_err(|e| format!("计算时间戳失败: {}", e))?;
    Ok(Some(FileMetadata {
        mtime: duration.as_millis() as u64,
        size: meta.len(),
    }))
}

#[cfg(test)]
mod tests {
    use super::{
        ContentSearchOptions, FileMetadata, MAX_CONTENT_SEARCH_FILE_BYTES, MAX_CONTENT_SEARCH_RESULTS,
        MAX_LINE_PREVIEW_CHARS, WorkspaceContentSearchResult, classify_shell_delete_error,
        delete_entry, get_file_metadata, get_file_mtime, move_entry_to_trash, read_dir_recursive,
        search_workspace_content_sync, search_workspace_dir,
    };
    use std::fs;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_SEQUENCE: AtomicU64 = AtomicU64::new(0);

    fn content_options(case_sensitive: bool) -> ContentSearchOptions {
        ContentSearchOptions {
            case_sensitive,
            whole_word: false,
        }
    }

    fn test_dir() -> PathBuf {
        let sequence = TEST_SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "markdown-studio-workspace-test-{}-{}",
            std::process::id(),
            sequence
        ));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn lists_supported_documents_with_directories_first_and_ignores_hidden_build_folders() {
        let root = test_dir();
        fs::create_dir_all(root.join("z-folder")).unwrap();
        fs::create_dir_all(root.join("a-folder")).unwrap();
        fs::create_dir_all(root.join(".hidden-folder")).unwrap();
        fs::create_dir_all(root.join("node_modules")).unwrap();
        fs::create_dir_all(root.join(".git")).unwrap();

        fs::write(root.join("z-folder").join("nested.md"), "# nested").unwrap();
        fs::write(root.join(".hidden-folder").join("secret.md"), "# hidden").unwrap();
        fs::write(root.join("node_modules").join("ignored.md"), "# ignored").unwrap();
        fs::write(root.join(".git").join("ignored.md"), "# ignored").unwrap();
        fs::write(root.join("b.MD"), "# B").unwrap();
        fs::write(root.join("a.markdown"), "# A").unwrap();
        fs::write(root.join("notes.pdf"), "not markdown").unwrap();

        let nodes = read_dir_recursive(&root, 0).unwrap();
        let names: Vec<&str> = nodes.iter().map(|node| node.name.as_str()).collect();

        assert_eq!(names, vec!["a-folder", "z-folder", "a.markdown", "b.MD"]);
        assert_eq!(nodes[1].children.as_ref().unwrap()[0].name, "nested.md");
        assert!(nodes.iter().all(|node| node.name != "notes.pdf"));

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn searches_markdown_content_recursively_and_respects_case_sensitivity() {
        let root = test_dir();
        fs::create_dir_all(root.join("nested")).unwrap();
        fs::create_dir_all(root.join(".hidden")).unwrap();
        fs::create_dir_all(root.join("node_modules")).unwrap();
        fs::write(
            root.join("nested").join("notes.md"),
            "Alpha needle\nNEEDLE here\nother",
        )
        .unwrap();
        fs::write(root.join(".hidden").join("private.md"), "needle").unwrap();
        fs::write(root.join("node_modules").join("ignored.md"), "needle").unwrap();
        fs::write(root.join("ignored.pdf"), "needle").unwrap();

        let mut result = WorkspaceContentSearchResult {
            matches: Vec::new(),
            truncated: false,
            skipped_large_files: 0,
            unreadable_files: 0,
        };
        let lowercase_query = "needle".to_lowercase();
        search_workspace_dir(
            &root,
            0,
            "needle",
            &lowercase_query,
            content_options(false),
            &mut result,
        )
        .unwrap();
        assert_eq!(result.matches.len(), 2);
        assert_eq!(result.matches[0].file_name, "notes.md");
        assert_eq!(result.matches[0].line_number, 1);
        assert_eq!(result.matches[1].line_number, 2);

        let mut case_sensitive = WorkspaceContentSearchResult {
            matches: Vec::new(),
            truncated: false,
            skipped_large_files: 0,
            unreadable_files: 0,
        };
        search_workspace_dir(
            &root,
            0,
            "needle",
            &lowercase_query,
            content_options(true),
            &mut case_sensitive,
        )
        .unwrap();
        assert_eq!(case_sensitive.matches.len(), 1);
        assert_eq!(case_sensitive.matches[0].line_number, 1);

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn caps_search_results_and_marks_the_result_as_truncated() {
        let root = test_dir();
        let content = (0..(MAX_CONTENT_SEARCH_RESULTS + 5))
            .map(|index| format!("needle {}", index))
            .collect::<Vec<_>>()
            .join("\n");
        fs::write(root.join("many.md"), content).unwrap();

        let mut result = WorkspaceContentSearchResult {
            matches: Vec::new(),
            truncated: false,
            skipped_large_files: 0,
            unreadable_files: 0,
        };
        let lowercase_query = "needle".to_lowercase();
        search_workspace_dir(
            &root,
            0,
            "needle",
            &lowercase_query,
            content_options(false),
            &mut result,
        )
        .unwrap();

        assert_eq!(result.matches.len(), MAX_CONTENT_SEARCH_RESULTS);
        assert!(result.truncated);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn skips_oversized_documents_and_limits_line_preview_length() {
        let root = test_dir();
        let oversized = vec![b'a'; (MAX_CONTENT_SEARCH_FILE_BYTES + 1) as usize];
        fs::write(root.join("large.md"), oversized).unwrap();
        fs::write(
            root.join("long-line.md"),
            format!("needle {}", "x".repeat(300)),
        )
        .unwrap();

        let mut result = WorkspaceContentSearchResult {
            matches: Vec::new(),
            truncated: false,
            skipped_large_files: 0,
            unreadable_files: 0,
        };
        let lowercase_query = "needle".to_lowercase();
        search_workspace_dir(
            &root,
            0,
            "needle",
            &lowercase_query,
            content_options(false),
            &mut result,
        )
        .unwrap();

        assert_eq!(result.skipped_large_files, 1);
        assert_eq!(result.matches.len(), 1);
        assert_eq!(
            result.matches[0].line_preview.chars().count(),
            MAX_LINE_PREVIEW_CHARS + 1
        );
        assert!(result.matches[0].line_preview.ends_with('…'));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn supports_whole_word_matches_context_lines_and_per_line_counts() {
        let root = test_dir();
        fs::write(
            root.join("notes.md"),
            "before context\nneedle needle\nneedles and needle_here\nafter context needle",
        )
        .unwrap();
        let root_path = root.to_string_lossy().to_string();

        let result = search_workspace_content_sync(
            root_path.clone(),
            "needle".to_string(),
            false,
            true,
            "workspace".to_string(),
            String::new(),
        )
        .unwrap();
        assert_eq!(result.matches.len(), 2);
        assert_eq!(result.matches[0].line_number, 2);
        assert_eq!(result.matches[0].match_count, 2);
        assert_eq!(result.matches[0].context_before, "before context");
        assert_eq!(result.matches[0].context_after, "needles and needle_here");
        assert!(result.matches[0].file_modified > 0);
        assert_eq!(result.matches[1].line_number, 4);
        assert_eq!(result.matches[1].match_count, 1);
        assert_eq!(result.matches[1].context_after, "");

        let without_whole_word = search_workspace_content_sync(
            root_path,
            "needle".to_string(),
            false,
            false,
            "workspace".to_string(),
            String::new(),
        )
        .unwrap();
        assert_eq!(without_whole_word.matches.len(), 3);
        assert_eq!(without_whole_word.matches[1].match_count, 2);

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn filters_workspace_content_search_by_folder_and_current_file() {
        let root = test_dir();
        fs::create_dir_all(root.join("sub").join("deep")).unwrap();
        fs::write(root.join("root.md"), "needle at root").unwrap();
        fs::write(root.join("sub").join("inside.md"), "needle inside folder").unwrap();
        fs::write(
            root.join("sub").join("deep").join("nested.md"),
            "needle nested",
        )
        .unwrap();
        let root_path = root.to_string_lossy().to_string();
        let folder_path = root.join("sub").to_string_lossy().to_string();
        let file_path = root.join("root.md").to_string_lossy().to_string();

        let folder_result = search_workspace_content_sync(
            root_path.clone(),
            "needle".to_string(),
            false,
            false,
            "folder".to_string(),
            folder_path,
        )
        .unwrap();
        assert_eq!(folder_result.matches.len(), 2);
        let mut folder_names: Vec<&str> = folder_result
            .matches
            .iter()
            .map(|item| item.file_name.as_str())
            .collect();
        folder_names.sort();
        assert_eq!(folder_names, vec!["inside.md", "nested.md"]);

        let current_file_result = search_workspace_content_sync(
            root_path.clone(),
            "needle".to_string(),
            false,
            false,
            "currentFile".to_string(),
            file_path,
        )
        .unwrap();
        assert_eq!(current_file_result.matches.len(), 1);
        assert_eq!(current_file_result.matches[0].file_name, "root.md");

        let outside = test_dir();
        fs::write(outside.join("outside.md"), "needle").unwrap();
        let outside_error = search_workspace_content_sync(
            root_path.clone(),
            "needle".to_string(),
            false,
            false,
            "currentFile".to_string(),
            outside.join("outside.md").to_string_lossy().to_string(),
        );
        assert!(outside_error.is_err());

        let unknown_scope = search_workspace_content_sync(
            root_path,
            "needle".to_string(),
            false,
            false,
            "unknown".to_string(),
            String::new(),
        );
        assert!(unknown_scope.is_err());

        fs::remove_dir_all(root).unwrap();
        fs::remove_dir_all(outside).unwrap();
    }

    #[test]
    fn returns_none_for_missing_files_and_mtime_for_existing_files() {
        let root = test_dir();
        let missing = root.join("missing.md");
        assert_eq!(
            get_file_mtime(missing.to_string_lossy().to_string()).unwrap(),
            None
        );

        let existing = root.join("existing.md");
        fs::write(&existing, "# Existing").unwrap();
        assert!(
            get_file_mtime(existing.to_string_lossy().to_string())
                .unwrap()
                .is_some()
        );

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn returns_file_metadata_with_byte_length_and_missing_state() {
        let root = test_dir();
        let missing = root.join("missing.md");
        assert!(
            get_file_metadata(missing.to_string_lossy().to_string())
                .unwrap()
                .is_none()
        );

        let existing = root.join("existing.md");
        let content = "# 中文";
        fs::write(&existing, content).unwrap();
        let metadata: FileMetadata = get_file_metadata(existing.to_string_lossy().to_string())
            .unwrap()
            .unwrap();
        assert_eq!(metadata.size, content.len() as u64);
        assert!(metadata.mtime > 0);

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn treats_missing_entry_as_already_trashed() {
        let root = test_dir();
        let missing = root.join("missing.md");
        let outcome = move_entry_to_trash(missing.to_string_lossy().to_string());
        assert_eq!(outcome.status, "trashed");
        assert!(outcome.error_kind.is_none());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn classifies_shell_delete_errors_for_cancel_permission_and_generic_failures() {
        let (kind, message) = classify_shell_delete_error(0, true);
        assert_eq!(kind, "cancelled");
        assert!(message.contains("取消"));

        let (kind, _) = classify_shell_delete_error(32, false);
        assert_eq!(kind, "permission");
        let (kind, _) = classify_shell_delete_error(5, false);
        assert_eq!(kind, "permission");

        let (kind, message) = classify_shell_delete_error(0x999, false);
        assert_eq!(kind, "failed");
        assert!(message.contains("2457"));
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn only_fixed_drives_use_system_recycle_bin_and_paths_resolve_to_drive_roots() {
        use super::{drive_root_for_shell_path, is_recycle_bin_supported_drive_type};

        assert!(is_recycle_bin_supported_drive_type(3));
        assert!(!is_recycle_bin_supported_drive_type(0));
        assert!(!is_recycle_bin_supported_drive_type(2));
        assert!(!is_recycle_bin_supported_drive_type(4));
        assert!(!is_recycle_bin_supported_drive_type(6));

        assert_eq!(
            drive_root_for_shell_path(r"D:\notes\a.md"),
            Some(r"D:\".to_string())
        );
        assert_eq!(drive_root_for_shell_path(r"\\server\share\a.md"), None);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn moving_to_recycle_bin_never_deletes_the_entry_on_failure() {
        let root = test_dir();
        let file = root.join("trash-me.md");
        fs::write(&file, "# trash").unwrap();
        let file_outcome = move_entry_to_trash(file.to_string_lossy().to_string());
        if file_outcome.status == "trashed" {
            assert!(!file.exists());
        } else {
            assert_eq!(file_outcome.status, "failed");
            assert!(file_outcome.error_kind.is_some());
            assert!(file_outcome.message.is_some());
            assert!(file.exists());
        }

        let dir = root.join("trash-folder");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("nested.md"), "# nested").unwrap();
        let dir_outcome = move_entry_to_trash(dir.to_string_lossy().to_string());
        if dir_outcome.status == "trashed" {
            assert!(!dir.exists());
        } else {
            assert_eq!(dir_outcome.status, "failed");
            assert!(dir.exists());
            assert!(dir.join("nested.md").exists());
        }

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn permanent_delete_removes_file_and_directory() {
        let root = test_dir();
        let file = root.join("permanent.md");
        fs::write(&file, "x").unwrap();
        let outcome = delete_entry(file.to_string_lossy().to_string()).unwrap();
        assert_eq!(outcome.status, "permanent");
        assert!(!file.exists());

        let dir = root.join("permanent-dir");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("inner.md"), "x").unwrap();
        let outcome = delete_entry(dir.to_string_lossy().to_string()).unwrap();
        assert_eq!(outcome.status, "permanent");
        assert!(!dir.exists());

        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn does_not_follow_symbolic_links_outside_the_workspace() {
        use std::os::unix::fs::symlink;

        let root = test_dir();
        let outside = test_dir();
        fs::write(outside.join("private.md"), "# outside").unwrap();
        symlink(&outside, root.join("linked-folder")).unwrap();

        let nodes = read_dir_recursive(&root, 0).unwrap();

        assert!(nodes.is_empty());
        let mut search_result = WorkspaceContentSearchResult {
            matches: Vec::new(),
            truncated: false,
            skipped_large_files: 0,
            unreadable_files: 0,
        };
        let lowercase_query = "outside".to_lowercase();
        search_workspace_dir(
            &root,
            0,
            "outside",
            &lowercase_query,
            content_options(false),
            &mut search_result,
        )
        .unwrap();
        assert!(search_result.matches.is_empty());

        fs::remove_dir_all(root).unwrap();
        fs::remove_dir_all(outside).unwrap();
    }
}
