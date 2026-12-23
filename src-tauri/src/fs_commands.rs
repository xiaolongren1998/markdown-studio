use crate::portable_path;
use serde::Serialize;
use std::fs;
use std::path::Path;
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

fn line_contains_query(
    line: &str,
    query: &str,
    lowercase_query: &str,
    case_sensitive: bool,
) -> bool {
    if case_sensitive {
        line.contains(query)
    } else {
        line.to_lowercase().contains(lowercase_query)
    }
}

fn line_preview(line: &str) -> String {
    let trimmed = line.trim();
    let mut preview: String = trimmed.chars().take(MAX_LINE_PREVIEW_CHARS).collect();
    if trimmed.chars().count() > MAX_LINE_PREVIEW_CHARS {
        preview.push('…');
    }
    preview
}

fn search_workspace_dir(
    dir: &Path,
    depth: usize,
    query: &str,
    lowercase_query: &str,
    case_sensitive: bool,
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
                case_sensitive,
                result,
            )?;
            continue;
        }

        if !file_type.is_file() || !is_supported_doc(&path) {
            continue;
        }

        let metadata = match entry.metadata() {
            Ok(metadata) => metadata,
            Err(_) => {
                result.unreadable_files += 1;
                continue;
            }
        };
        if metadata.len() > MAX_CONTENT_SEARCH_FILE_BYTES {
            result.skipped_large_files += 1;
            continue;
        }

        let content = match fs::read_to_string(&path) {
            Ok(content) => content,
            Err(_) => {
                result.unreadable_files += 1;
                continue;
            }
        };

        let file_name = path
            .file_name()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_else(|| name.clone());

        for (index, line) in content.lines().enumerate() {
            if !line_contains_query(line, query, lowercase_query, case_sensitive) {
                continue;
            }

            if result.matches.len() >= MAX_CONTENT_SEARCH_RESULTS {
                result.truncated = true;
                break;
            }

            result.matches.push(WorkspaceContentMatch {
                file_path: portable_path(&path),
                file_name: file_name.clone(),
                line_number: index + 1,
                line_preview: line_preview(line),
            });
        }
    }

    Ok(())
}

fn search_workspace_content_sync(
    root_path: String,
    query: String,
    case_sensitive: bool,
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

    let mut result = WorkspaceContentSearchResult {
        matches: Vec::new(),
        truncated: false,
        skipped_large_files: 0,
        unreadable_files: 0,
    };
    let lowercase_query = query.to_lowercase();
    search_workspace_dir(
        &root,
        0,
        &query,
        &lowercase_query,
        case_sensitive,
        &mut result,
    )?;
    Ok(result)
}

#[tauri::command]
pub async fn search_workspace_content(
    root_path: String,
    query: String,
    case_sensitive: bool,
) -> Result<WorkspaceContentSearchResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        search_workspace_content_sync(root_path, query, case_sensitive)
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

#[tauri::command]
pub fn delete_entry(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    if !target.exists() {
        return Ok(());
    }
    if target.is_dir() {
        fs::remove_dir_all(target).map_err(|e| format!("删除文件夹失败: {}", e))
    } else {
        fs::remove_file(target).map_err(|e| format!("删除文件失败: {}", e))
    }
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
        FileMetadata, MAX_CONTENT_SEARCH_FILE_BYTES, MAX_CONTENT_SEARCH_RESULTS,
        MAX_LINE_PREVIEW_CHARS, WorkspaceContentSearchResult, get_file_metadata, get_file_mtime,
        read_dir_recursive, search_workspace_dir,
    };
    use std::fs;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_SEQUENCE: AtomicU64 = AtomicU64::new(0);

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
        search_workspace_dir(&root, 0, "needle", &lowercase_query, false, &mut result).unwrap();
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
            true,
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
        search_workspace_dir(&root, 0, "needle", &lowercase_query, false, &mut result).unwrap();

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
        search_workspace_dir(&root, 0, "needle", &lowercase_query, false, &mut result).unwrap();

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
            false,
            &mut search_result,
        )
        .unwrap();
        assert!(search_result.matches.is_empty());

        fs::remove_dir_all(root).unwrap();
        fs::remove_dir_all(outside).unwrap();
    }
}
