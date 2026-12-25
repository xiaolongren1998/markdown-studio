use crate::fs_commands::{EntryDeleteOutcome, move_entry_to_trash};
use crate::portable_path;
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::UNIX_EPOCH;

const IMAGE_EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "avif", "svg"];
pub(crate) const DOCUMENT_EXTENSIONS: &[&str] = &["md", "markdown", "mdown", "txt"];
pub(crate) const IGNORED_DIRS: &[&str] = &[".git", "node_modules", "target", "dist", ".next"];
pub(crate) const MAX_DEPTH: usize = 8;
pub(crate) const MAX_DOCUMENT_BYTES: u64 = 5 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceImageAsset {
    pub path: String,
    pub relative_path: String,
    pub file_name: String,
    pub size: u64,
    pub modified_millis: Option<u64>,
    pub referenced: bool,
    pub reference_documents: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceImageScanResult {
    pub assets: Vec<WorkspaceImageAsset>,
    pub scanned_documents: usize,
    pub skipped_large_documents: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceMarkdownSnapshot {
    pub path: String,
    pub relative_path: String,
    pub content: String,
    pub size: u64,
    pub modified_millis: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceMarkdownSnapshotResult {
    pub documents: Vec<WorkspaceMarkdownSnapshot>,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceMarkdownUpdate {
    pub path: String,
    pub original_content: String,
    pub updated_content: String,
    pub skipped_references: usize,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceImageRenamePreflightResult {
    pub document_count: usize,
    pub changed_document_count: usize,
    pub total_original_bytes: u64,
    pub source_image_path: String,
    pub destination_image_path: String,
}

#[cfg(windows)]
fn path_key(path: &Path) -> String {
    path.to_string_lossy().to_lowercase()
}

#[cfg(not(windows))]
fn path_key(path: &Path) -> String {
    path.to_string_lossy().to_string()
}

fn preflight_rename_sync(
    root_path: &str,
    image_path: &str,
    new_file_name: &str,
    updates: Vec<WorkspaceMarkdownUpdate>,
) -> Result<WorkspaceImageRenamePreflightResult, String> {
    let root = Path::new(root_path)
        .canonicalize()
        .map_err(|error| format!("无法访问工作空间: {}", error))?;
    if !root.is_dir() {
        return Err("工作空间不是文件夹".into());
    }
    ensure_no_pending_image_rename_transactions(root.to_string_lossy().as_ref())?;

    let source_input = Path::new(image_path);
    let source_metadata =
        fs::symlink_metadata(source_input).map_err(|error| format!("读取源图片失败: {}", error))?;
    if source_metadata.file_type().is_symlink() || !source_metadata.is_file() {
        return Err("源图片必须是普通文件".into());
    }
    let source = source_input
        .canonicalize()
        .map_err(|error| format!("解析源图片路径失败: {}", error))?;
    if !source.starts_with(&root) || !has_extension(&source, IMAGE_EXTENSIONS) {
        return Err("源图片不在当前工作空间内或格式不受支持".into());
    }
    if !source.strip_prefix(&root).ok().is_some_and(|relative| {
        relative.components().any(|part| {
            part.as_os_str()
                .to_string_lossy()
                .eq_ignore_ascii_case("assets")
        })
    }) {
        return Err("仅允许重命名 assets 目录内的图片".into());
    }

    let requested = Path::new(new_file_name);
    if requested.components().count() != 1
        || requested.file_name().and_then(|name| name.to_str()) != Some(new_file_name)
    {
        return Err("新文件名不能包含目录路径".into());
    }
    let extension = requested
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if !IMAGE_EXTENSIONS.contains(&extension.as_str()) {
        return Err("新文件名必须保留受支持的图片扩展名".into());
    }
    let stem = requested
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or_default();
    if stem.trim().is_empty()
        || stem == "."
        || stem == ".."
        || stem.chars().any(|ch| {
            ch.is_control() || matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
        })
    {
        return Err("新文件名包含不支持的字符".into());
    }
    let destination = source.with_file_name(new_file_name);
    if destination == source {
        return Err("新文件名与原文件名相同".into());
    }
    match fs::symlink_metadata(&destination) {
        Ok(_) => return Err("目标文件名已存在，未覆盖任何文件".into()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(format!("检查目标文件失败: {}", error)),
    }

    let mut discovered = Vec::new();
    let mut ignored_images = Vec::new();
    collect_files(&root, &root, 0, &mut discovered, &mut ignored_images)?;
    discovered.sort();
    let mut discovered_paths = std::collections::HashMap::new();
    for path in discovered {
        let metadata = fs::symlink_metadata(&path)
            .map_err(|error| format!("读取文档信息失败 ({}): {}", path.display(), error))?;
        if metadata.file_type().is_symlink() || !metadata.is_file() {
            return Err(format!("发现非普通文档，已中止事务: {}", path.display()));
        }
        if metadata.len() > MAX_DOCUMENT_BYTES {
            return Err(format!(
                "文档超过 5 MiB，无法安全重命名: {}",
                path.display()
            ));
        }
        let canonical = path
            .canonicalize()
            .map_err(|error| format!("解析文档路径失败: {}", error))?;
        let key = path_key(&canonical);
        if discovered_paths.insert(key, canonical).is_some() {
            return Err("工作空间文档路径重复，已中止事务".into());
        }
    }

    let mut submitted = std::collections::HashMap::new();
    for update in updates {
        if update.skipped_references > 0 {
            return Err(format!(
                "文档存在无法安全改写的图片引用，已中止: {}",
                update.path
            ));
        }
        let input = Path::new(&update.path);
        let metadata = fs::symlink_metadata(input)
            .map_err(|error| format!("读取待更新文档失败: {}", error))?;
        if metadata.file_type().is_symlink() || !metadata.is_file() {
            return Err(format!("待更新文档不是普通文件: {}", update.path));
        }
        let canonical = input
            .canonicalize()
            .map_err(|error| format!("解析待更新文档路径失败: {}", error))?;
        if !canonical.starts_with(&root) {
            return Err(format!("待更新文档越出工作空间: {}", update.path));
        }
        let key = path_key(&canonical);
        if submitted.insert(key, (canonical, update)).is_some() {
            return Err("提交中包含重复文档路径".into());
        }
    }

    if submitted.len() != discovered_paths.len()
        || discovered_paths
            .keys()
            .any(|key| !submitted.contains_key(key))
    {
        return Err("提交的文档集合与工作空间当前文档集合不一致".into());
    }

    let mut changed_document_count = 0usize;
    let mut total_original_bytes = 0u64;
    for (key, (path, update)) in &submitted {
        let current = fs::read(path)
            .map_err(|error| format!("读取文档失败 ({}): {}", path.display(), error))?;
        if current != update.original_content.as_bytes() {
            return Err(format!("文档已被外部修改，事务已中止: {}", path.display()));
        }
        if !discovered_paths.contains_key(key) {
            return Err(format!("文档不属于当前工作空间: {}", path.display()));
        }
        total_original_bytes = total_original_bytes.saturating_add(current.len() as u64);
        if update.original_content != update.updated_content {
            changed_document_count += 1;
        }
    }
    if changed_document_count == 0 {
        return Err("没有可提交的文档更新".into());
    }

    Ok(WorkspaceImageRenamePreflightResult {
        document_count: submitted.len(),
        changed_document_count,
        total_original_bytes,
        source_image_path: source.to_string_lossy().to_string(),
        destination_image_path: destination.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub async fn preflight_workspace_image_rename(
    root_path: String,
    image_path: String,
    new_file_name: String,
    updates: Vec<WorkspaceMarkdownUpdate>,
) -> Result<WorkspaceImageRenamePreflightResult, String> {
    let mut result =
        tauri::async_runtime::spawn_blocking(move || {
            preflight_rename_sync(&root_path, &image_path, &new_file_name, updates)
        })
        .await
        .map_err(|error| format!("图片重命名预检任务失败: {}", error))??;
    result.source_image_path = portable_path(Path::new(&result.source_image_path));
    result.destination_image_path = portable_path(Path::new(&result.destination_image_path));
    Ok(result)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImageRenameJournalDocument {
    path: String,
    staged_path: String,
    backup_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImageRenameJournal {
    version: u32,
    transaction_id: String,
    phase: String,
    source_image_path: String,
    destination_image_path: String,
    image_backup_path: String,
    image_identity_path: String,
    documents: Vec<ImageRenameJournalDocument>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PreparedImageRename {
    transaction_id: String,
    journal_path: String,
    staged_document_count: usize,
}

static TRANSACTION_SEQUENCE: AtomicU64 = AtomicU64::new(0);

pub(crate) fn unique_sibling_path(path: &Path, transaction_id: &str, suffix: &str) -> Result<PathBuf, String> {
    let file_name = path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("file");
    let candidate = path.with_file_name(format!(".{}.{}.{}", file_name, transaction_id, suffix));
    if candidate.exists() {
        return Err(format!("事务临时路径已存在: {}", candidate.display()));
    }
    Ok(candidate)
}

pub(crate) fn copy_synced_new_file(source: &Path, destination: &Path) -> Result<(), String> {
    let mut created = false;
    let copy_result = (|| -> Result<(), String> {
        let mut input = fs::File::open(source)
            .map_err(|error| format!("打开备份源文件失败 ({}): {}", source.display(), error))?;
        let mut output = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(destination)
            .map_err(|error| format!("创建备份文件失败 ({}): {}", destination.display(), error))?;
        created = true;
        std::io::copy(&mut input, &mut output)
            .map_err(|error| format!("复制备份文件失败 ({}): {}", destination.display(), error))?;
        output
            .sync_all()
            .map_err(|error| format!("刷新备份文件失败 ({}): {}", destination.display(), error))?;
        Ok(())
    })();
    if copy_result.is_err() && created {
        let _ = fs::remove_file(destination);
    }
    copy_result
}

pub(crate) fn write_synced_new_file(path: &Path, content: &[u8]) -> Result<(), String> {
    let mut created = false;
    let write_result = (|| -> Result<(), String> {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(path)
            .map_err(|error| format!("创建事务临时文件失败 ({}): {}", path.display(), error))?;
        created = true;
        file.write_all(content)
            .map_err(|error| format!("写入事务临时文件失败 ({}): {}", path.display(), error))?;
        file.sync_all()
            .map_err(|error| format!("刷新事务临时文件失败 ({}): {}", path.display(), error))?;
        Ok(())
    })();
    if write_result.is_err() && created {
        let _ = fs::remove_file(path);
    }
    write_result
}

fn prepare_image_rename_sync(
    root_path: &str,
    image_path: &str,
    new_file_name: &str,
    updates: Vec<WorkspaceMarkdownUpdate>,
) -> Result<PreparedImageRename, String> {
    let preflight = preflight_rename_sync(root_path, image_path, new_file_name, updates.clone())?;
    let root = Path::new(root_path)
        .canonicalize()
        .map_err(|error| format!("无法访问工作空间: {}", error))?;
    let sequence = TRANSACTION_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let transaction_id = format!(
        "{}-{}-{}",
        std::process::id(),
        sequence,
        std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    );
    let transaction_dir = root.join(".markdown-studio-transactions");
    fs::create_dir_all(&transaction_dir).map_err(|error| format!("创建事务目录失败: {}", error))?;

    let source_image = PathBuf::from(&preflight.source_image_path);
    let destination_image = PathBuf::from(&preflight.destination_image_path);
    let image_backup = unique_sibling_path(&source_image, &transaction_id, "ms-backup")?;
    let image_identity = unique_sibling_path(&source_image, &transaction_id, "ms-identity")?;
    let journal_path = transaction_dir.join(format!("{}.json", transaction_id));
    let mut journal = ImageRenameJournal {
        version: 1,
        transaction_id: transaction_id.clone(),
        phase: "preparing".into(),
        source_image_path: source_image.to_string_lossy().to_string(),
        destination_image_path: destination_image.to_string_lossy().to_string(),
        image_backup_path: image_backup.to_string_lossy().to_string(),
        image_identity_path: image_identity.to_string_lossy().to_string(),
        documents: Vec::new(),
    };

    let mut journal_created = false;
    let mut created_artifacts: Vec<PathBuf> = Vec::new();
    let prepare_result = (|| -> Result<(), String> {
        // Create the initial journal with create_new semantics. A crash during
        // Prepare can then be detected without overwriting a pre-existing journal.
        let initial_journal = serde_json::to_vec_pretty(&journal)
            .map_err(|error| format!("序列化事务日志失败: {}", error))?;
        write_synced_new_file(&journal_path, &initial_journal)?;
        journal_created = true;
        for update in updates {
            if update.original_content == update.updated_content {
                continue;
            }
            let path = PathBuf::from(&update.path)
                .canonicalize()
                .map_err(|error| format!("重新解析文档路径失败: {}", error))?;
            let staged_path = unique_sibling_path(&path, &transaction_id, "ms-staged")?;
            let backup_path = unique_sibling_path(&path, &transaction_id, "ms-backup")?;
            journal.documents.push(ImageRenameJournalDocument {
                path: path.to_string_lossy().to_string(),
                staged_path: staged_path.to_string_lossy().to_string(),
                backup_path: backup_path.to_string_lossy().to_string(),
            });
            persist_image_rename_journal(&journal_path, &journal)?;
            write_synced_new_file(&staged_path, update.updated_content.as_bytes())?;
            created_artifacts.push(staged_path.clone());
            copy_synced_new_file(&path, &backup_path)?;
            created_artifacts.push(backup_path.clone());
            if fs::read(&backup_path).map_err(|error| error.to_string())?
                != update.original_content.as_bytes()
            {
                return Err(format!("创建备份期间文档发生外部修改: {}", path.display()));
            }
        }

        // Keep an immutable byte-for-byte backup plus a hard link used only to
        // verify file identity after the source path is moved.
        copy_synced_new_file(&source_image, &image_backup)?;
        created_artifacts.push(image_backup.clone());
        fs::hard_link(&source_image, &image_identity)
            .map_err(|error| format!("创建图片身份校验链接失败: {}", error))?;
        created_artifacts.push(image_identity.clone());
        if fs::read(&source_image).map_err(|error| error.to_string())?
            != fs::read(&image_backup).map_err(|error| error.to_string())?
            || !same_file_identity(&source_image, &image_identity)?
        {
            return Err("创建图片恢复材料期间源图片发生外部修改".into());
        }
        if destination_image.exists() {
            return Err("图片目标路径在准备阶段已存在".into());
        }
        journal.phase = "prepared".into();
        persist_image_rename_journal(&journal_path, &journal)?;
        if let Ok(directory) = fs::File::open(&transaction_dir) {
            let _ = directory.sync_all();
        }
        Ok(())
    })();

    if let Err(error) = prepare_result {
        for path in created_artifacts {
            let _ = fs::remove_file(path);
        }
        if journal_created {
            let _ = fs::remove_file(&journal_path);
        }
        return Err(error);
    }

    Ok(PreparedImageRename {
        transaction_id,
        journal_path: journal_path.to_string_lossy().to_string(),
        staged_document_count: journal.documents.len(),
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommittedImageRename {
    pub transaction_id: String,
    pub renamed_image_path: String,
    pub updated_document_count: usize,
}

fn persist_image_rename_journal(path: &Path, journal: &ImageRenameJournal) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(journal)
        .map_err(|error| format!("序列化事务日志失败: {}", error))?;
    let temp = unique_sibling_path(path, &journal.transaction_id, "journal-tmp")?;
    write_synced_new_file(&temp, &bytes)?;
    crate::replace_file(&temp, path).map_err(|error| {
        let _ = fs::remove_file(&temp);
        format!("持久化事务日志失败: {}", error)
    })?;
    if let Some(parent) = path.parent() {
        if let Ok(directory) = fs::File::open(parent) {
            let _ = directory.sync_all();
        }
    }
    Ok(())
}

pub(crate) fn replace_from_staged_preserving_stage(
    staged: &Path,
    original: &Path,
    transaction_id: &str,
) -> Result<(), String> {
    let bytes = fs::read(staged)
        .map_err(|error| format!("读取 staging 文件失败 ({}): {}", staged.display(), error))?;
    let commit_temp = unique_sibling_path(original, transaction_id, "commit")?;
    write_synced_new_file(&commit_temp, &bytes)?;
    crate::replace_file(&commit_temp, original).map_err(|error| {
        let _ = fs::remove_file(&commit_temp);
        format!("提交文档替换失败 ({}): {}", original.display(), error)
    })
}

pub(crate) fn restore_backup_file(original: &Path, backup: &Path, transaction_id: &str) -> Result<(), String> {
    let metadata = fs::symlink_metadata(backup)
        .map_err(|error| format!("恢复备份不存在或不可访问 ({}): {}", backup.display(), error))?;
    if metadata.file_type().is_symlink() || !metadata.is_file() {
        return Err(format!("恢复备份不是普通文件: {}", backup.display()));
    }
    let temp = unique_sibling_path(original, transaction_id, "rollback")?;
    copy_synced_new_file(backup, &temp)?;
    crate::replace_file(&temp, original).map_err(|error| {
        let _ = fs::remove_file(&temp);
        format!("恢复原文件失败 ({}): {}", original.display(), error)
    })
}

fn rollback_image_rename(
    journal_path: &Path,
    journal: &mut ImageRenameJournal,
) -> Result<(), String> {
    journal.phase = "rolling-back".into();
    persist_image_rename_journal(journal_path, journal)?;
    let mut failures = Vec::new();

    let source = Path::new(&journal.source_image_path);
    let destination = Path::new(&journal.destination_image_path);
    let image_backup = Path::new(&journal.image_backup_path);
    let image_identity = Path::new(&journal.image_identity_path);
    let image_check = (|| -> Result<(), String> {
        let backup_bytes =
            fs::read(image_backup).map_err(|error| format!("读取图片恢复备份失败: {}", error))?;
        if fs::read(image_identity).map_err(|error| error.to_string())? != backup_bytes {
            return Err("图片身份校验链接内容与独立备份不一致".into());
        }
        for path in [source, destination] {
            validate_optional_regular_file(path)?;
            if is_regular_file(path)? {
                if fs::read(path).map_err(|error| error.to_string())? != backup_bytes
                    || !same_file_identity(path, image_identity)?
                {
                    return Err(format!(
                        "图片路径已被外部替换或修改，拒绝回滚: {}",
                        path.display()
                    ));
                }
            }
        }
        if is_regular_file(destination)? {
            fs::remove_file(destination)
                .map_err(|error| format!("移除新图片路径失败: {}", error))?;
        }
        if !is_regular_file(source)? {
            fs::hard_link(image_identity, source)
                .map_err(|error| format!("恢复源图片失败: {}", error))?;
        }
        Ok(())
    })();
    if let Err(error) = image_check {
        failures.push(error);
    }

    for document in journal.documents.iter().rev() {
        let original = Path::new(&document.path);
        let backup = Path::new(&document.backup_path);
        match fs::read(backup) {
            Ok(bytes) => {
                if fs::read(original).ok().as_deref() != Some(bytes.as_slice()) {
                    if let Err(error) =
                        restore_backup_file(original, backup, &journal.transaction_id)
                    {
                        failures.push(error);
                    }
                }
            }
            Err(error) => failures.push(format!(
                "读取文档恢复备份失败 ({}): {}",
                backup.display(),
                error
            )),
        }
    }

    if !failures.is_empty() {
        journal.phase = "rollback-incomplete".into();
        let journal_error = persist_image_rename_journal(journal_path, journal).err();
        let mut message = failures.join("；");
        if let Some(error) = journal_error {
            message.push_str(&format!("；更新恢复日志也失败: {}", error));
        }
        return Err(format!("事务回滚未完成，恢复日志与备份已保留：{}", message));
    }

    journal.phase = "rolled-back".into();
    persist_image_rename_journal(journal_path, journal)?;
    for document in &journal.documents {
        let _ = fs::remove_file(&document.staged_path);
        let _ = fs::remove_file(&document.backup_path);
    }
    let _ = fs::remove_file(&journal.image_backup_path);
    let _ = fs::remove_file(&journal.image_identity_path);
    fs::remove_file(journal_path)
        .map_err(|error| format!("回滚完成但清理事务日志失败: {}", error))?;
    Ok(())
}

fn commit_prepared_image_rename_sync(
    prepared: &PreparedImageRename,
) -> Result<CommittedImageRename, String> {
    let journal_path = PathBuf::from(&prepared.journal_path);
    let mut journal: ImageRenameJournal = serde_json::from_slice(
        &fs::read(&journal_path).map_err(|error| format!("读取事务日志失败: {}", error))?,
    )
    .map_err(|error| format!("解析事务日志失败: {}", error))?;
    if journal.version != 1
        || journal.transaction_id != prepared.transaction_id
        || journal.phase != "prepared"
    {
        return Err("事务日志版本、编号或阶段不匹配，拒绝提交".into());
    }

    let source = PathBuf::from(&journal.source_image_path);
    let destination = PathBuf::from(&journal.destination_image_path);
    for document in &journal.documents {
        let original_meta = fs::symlink_metadata(&document.path)
            .map_err(|error| format!("提交前文档不可访问: {}", error))?;
        let staged_meta = fs::symlink_metadata(&document.staged_path)
            .map_err(|error| format!("提交前 staging 文件不可访问: {}", error))?;
        let backup_meta = fs::symlink_metadata(&document.backup_path)
            .map_err(|error| format!("提交前文档备份不可访问: {}", error))?;
        if original_meta.file_type().is_symlink()
            || !original_meta.is_file()
            || staged_meta.file_type().is_symlink()
            || !staged_meta.is_file()
            || backup_meta.file_type().is_symlink()
            || !backup_meta.is_file()
            || fs::read(&document.path).map_err(|error| error.to_string())?
                != fs::read(&document.backup_path).map_err(|error| error.to_string())?
        {
            return Err("提交前检测到文档被外部修改或存在非普通文件，事务未执行".into());
        }
    }
    let source_meta = fs::symlink_metadata(&source)
        .map_err(|error| format!("提交前源图片不可访问: {}", error))?;
    let backup_meta = fs::symlink_metadata(&journal.image_backup_path)
        .map_err(|error| format!("提交前图片备份不可访问: {}", error))?;
    let identity_meta = fs::symlink_metadata(&journal.image_identity_path)
        .map_err(|error| format!("提交前图片身份校验文件不可访问: {}", error))?;
    if source_meta.file_type().is_symlink()
        || !source_meta.is_file()
        || backup_meta.file_type().is_symlink()
        || !backup_meta.is_file()
        || identity_meta.file_type().is_symlink()
        || !identity_meta.is_file()
    {
        return Err("提交前图片路径状态异常，事务未执行".into());
    }
    let source_bytes =
        fs::read(&source).map_err(|error| format!("读取提交前源图片失败: {}", error))?;
    let backup_bytes = fs::read(&journal.image_backup_path)
        .map_err(|error| format!("读取提交前图片备份失败: {}", error))?;
    if source_bytes != backup_bytes
        || !same_file_identity(&source, Path::new(&journal.image_identity_path))?
    {
        return Err("提交前检测到源图片被外部修改或替换，事务未执行".into());
    }
    if destination.exists() {
        return Err("提交前图片目标路径已存在，事务未执行".into());
    }

    journal.phase = "committing".into();
    if let Err(error) = persist_image_rename_journal(&journal_path, &journal) {
        return Err(error);
    }

    let commit_result = (|| -> Result<(), String> {
        let documents_to_commit = journal.documents.clone();
        for document in &documents_to_commit {
            replace_from_staged_preserving_stage(
                Path::new(&document.staged_path),
                Path::new(&document.path),
                &journal.transaction_id,
            )?;
            journal.phase = format!("document-committed:{}", document.path);
            persist_image_rename_journal(&journal_path, &journal)?;
        }

        fs::hard_link(&source, &destination)
            .map_err(|error| format!("创建重命名图片目标失败: {}", error))?;
        fs::remove_file(&source).map_err(|error| format!("移除原图片路径失败: {}", error))?;
        journal.phase = "image-committed".into();
        persist_image_rename_journal(&journal_path, &journal)?;

        if !destination.is_file() || source.exists() {
            return Err("提交后图片路径校验失败".into());
        }
        for document in &journal.documents {
            if !Path::new(&document.path).is_file() {
                return Err(format!("提交后文档校验失败: {}", document.path));
            }
        }
        Ok(())
    })();

    if let Err(error) = commit_result {
        return match rollback_image_rename(&journal_path, &mut journal) {
            Ok(()) => Err(format!("图片重命名事务失败，已恢复原始文件：{}", error)),
            Err(rollback_error) => {
                Err(format!("图片重命名事务失败：{}；{}", error, rollback_error))
            }
        };
    }

    journal.phase = "committed".into();
    persist_image_rename_journal(&journal_path, &journal)?;
    for document in &journal.documents {
        fs::remove_file(&document.backup_path).map_err(|error| {
            format!("事务已提交，但文档备份清理失败，已保留事务日志: {}", error)
        })?;
    }
    fs::remove_file(&journal.image_backup_path)
        .map_err(|error| format!("事务已提交，但图片备份清理失败，已保留事务日志: {}", error))?;
    fs::remove_file(&journal.image_identity_path).map_err(|error| {
        format!(
            "事务已提交，但图片身份校验文件清理失败，已保留事务日志: {}",
            error
        )
    })?;
    for document in &journal.documents {
        if Path::new(&document.staged_path).exists() {
            fs::remove_file(&document.staged_path).map_err(|error| {
                format!(
                    "事务已提交，但 staging 文件清理失败，已保留事务日志: {}",
                    error
                )
            })?;
        }
    }
    fs::remove_file(&journal_path)
        .map_err(|error| format!("事务已提交，但清理日志失败: {}", error))?;

    Ok(CommittedImageRename {
        transaction_id: journal.transaction_id,
        renamed_image_path: journal.destination_image_path,
        updated_document_count: journal.documents.len(),
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceImageRenameRecoveryItem {
    pub transaction_id: String,
    pub phase: String,
    pub document_count: usize,
}

pub(crate) fn is_regular_file(path: &Path) -> Result<bool, String> {
    match fs::symlink_metadata(path) {
        Ok(metadata) => Ok(metadata.is_file() && !metadata.file_type().is_symlink()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(format!("检查事务文件失败 ({}): {}", path.display(), error)),
    }
}

#[cfg(unix)]
fn same_file_identity(left: &Path, right: &Path) -> Result<bool, String> {
    use std::os::unix::fs::MetadataExt;
    let left_meta = fs::metadata(left).map_err(|error| error.to_string())?;
    let right_meta = fs::metadata(right).map_err(|error| error.to_string())?;
    Ok(left_meta.dev() == right_meta.dev() && left_meta.ino() == right_meta.ino())
}

#[cfg(windows)]
fn same_file_identity(left: &Path, right: &Path) -> Result<bool, String> {
    fn file_identity(path: &Path) -> Result<(u32, u32, u32), String> {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
        use windows_sys::Win32::Storage::FileSystem::{
            BY_HANDLE_FILE_INFORMATION, CreateFileW, FILE_FLAG_BACKUP_SEMANTICS, FILE_SHARE_DELETE,
            FILE_SHARE_READ, FILE_SHARE_WRITE, GetFileInformationByHandle, OPEN_EXISTING,
        };

        let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
        let handle = unsafe {
            CreateFileW(
                wide.as_ptr(),
                0,
                FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                std::ptr::null(),
                OPEN_EXISTING,
                FILE_FLAG_BACKUP_SEMANTICS,
                0,
            )
        };
        if handle == INVALID_HANDLE_VALUE {
            return Err(format!(
                "打开文件身份句柄失败 ({}): {}",
                path.display(),
                std::io::Error::last_os_error()
            ));
        }
        let mut info: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
        let ok = unsafe { GetFileInformationByHandle(handle, &mut info) };
        unsafe { CloseHandle(handle) };
        if ok == 0 {
            return Err(format!(
                "读取文件身份失败 ({}): {}",
                path.display(),
                std::io::Error::last_os_error()
            ));
        }
        Ok((
            info.dwVolumeSerialNumber,
            info.nFileIndexHigh,
            info.nFileIndexLow,
        ))
    }

    Ok(file_identity(left)? == file_identity(right)?)
}

#[cfg(not(any(unix, windows)))]
fn same_file_identity(_left: &Path, _right: &Path) -> Result<bool, String> {
    Ok(false)
}

fn validate_optional_regular_file(path: &Path) -> Result<(), String> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_file() => {
            Err(format!("事务恢复路径不是普通文件: {}", path.display()))
        }
        Ok(_) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!(
            "检查事务恢复路径失败 ({}): {}",
            path.display(),
            error
        )),
    }
}

fn validate_recovery_path(
    root: &Path,
    path: &Path,
    expected_parent: Option<&Path>,
) -> Result<(), String> {
    if !path.starts_with(root) {
        return Err(format!("事务路径不在工作空间路径树内: {}", path.display()));
    }
    let parent = path
        .parent()
        .ok_or_else(|| "事务路径缺少父目录".to_string())?;
    let relative_parent = parent
        .strip_prefix(root)
        .map_err(|_| format!("事务路径越出工作空间: {}", path.display()))?;
    let mut current = root.to_path_buf();
    for component in relative_parent.components() {
        current.push(component);
        let metadata = fs::symlink_metadata(&current)
            .map_err(|error| format!("事务路径目录不可访问 ({}): {}", current.display(), error))?;
        if metadata.file_type().is_symlink() || !metadata.is_dir() {
            return Err(format!(
                "事务路径经过符号链接或非目录: {}",
                current.display()
            ));
        }
    }
    let canonical_parent = parent
        .canonicalize()
        .map_err(|error| format!("事务路径父目录不可访问 ({}): {}", parent.display(), error))?;
    if canonical_parent.as_path() != parent || !canonical_parent.starts_with(root) {
        return Err(format!("事务路径父目录不符合规范路径: {}", path.display()));
    }
    if let Some(expected) = expected_parent {
        if canonical_parent != expected {
            return Err(format!("事务临时文件不在原文件同目录: {}", path.display()));
        }
    }
    Ok(())
}

fn validate_recovery_journal(
    root: &Path,
    transaction_dir: &Path,
    journal_path: &Path,
    journal: &ImageRenameJournal,
) -> Result<(), String> {
    let valid_phase = matches!(
        journal.phase.as_str(),
        "preparing"
            | "prepared"
            | "committing"
            | "image-committed"
            | "rolling-back"
            | "rollback-incomplete"
            | "committed"
            | "rolled-back"
    ) || journal.phase.starts_with("document-committed:");
    if !valid_phase
        || journal.version != 1
        || journal.transaction_id.is_empty()
        || !journal
            .transaction_id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-')
        || journal_path.file_name().and_then(|name| name.to_str())
            != Some(format!("{}.json", journal.transaction_id).as_str())
    {
        return Err("事务日志版本、编号或文件名无效，已保留恢复材料".into());
    }
    if journal_path.parent() != Some(transaction_dir) || !is_regular_file(journal_path)? {
        return Err("事务日志路径异常或不是普通文件，已保留恢复材料".into());
    }

    let source = PathBuf::from(&journal.source_image_path);
    let destination = PathBuf::from(&journal.destination_image_path);
    let image_backup = PathBuf::from(&journal.image_backup_path);
    let image_identity = PathBuf::from(&journal.image_identity_path);
    validate_recovery_path(root, &source, None)?;
    validate_recovery_path(root, &destination, None)?;
    let source_parent = source
        .parent()
        .and_then(|path| path.canonicalize().ok())
        .ok_or_else(|| "源图片目录不可访问，已保留恢复材料".to_string())?;
    if !source_parent.starts_with(root)
        || destination
            .parent()
            .and_then(|path| path.canonicalize().ok())
            .as_deref()
            != Some(source_parent.as_path())
    {
        return Err("图片事务路径越出工作空间或目录不一致，已保留恢复材料".into());
    }
    validate_optional_regular_file(&source)?;
    validate_optional_regular_file(&destination)?;
    validate_optional_regular_file(&image_backup)?;
    let source_relative = source
        .strip_prefix(root)
        .map_err(|_| "源图片越出工作空间".to_string())?;
    if !source_relative.components().any(|part| {
        part.as_os_str()
            .to_string_lossy()
            .eq_ignore_ascii_case("assets")
    }) || !has_extension(&source, IMAGE_EXTENSIONS)
        || !has_extension(&destination, IMAGE_EXTENSIONS)
    {
        return Err("事务图片路径不符合 assets 图片约束，已保留恢复材料".into());
    }
    validate_recovery_path(root, &image_backup, Some(&source_parent))?;
    validate_recovery_path(root, &image_identity, Some(&source_parent))?;
    validate_optional_regular_file(&image_identity)?;
    let expected_identity_name = format!(
        ".{}.{}.ms-identity",
        source
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or_default(),
        journal.transaction_id
    );
    if image_identity.file_name().and_then(|name| name.to_str())
        != Some(expected_identity_name.as_str())
    {
        return Err("图片身份校验路径与事务编号不匹配，已保留恢复材料".into());
    }
    let expected_image_backup_name = format!(
        ".{}.{}.ms-backup",
        source
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or_default(),
        journal.transaction_id
    );
    if image_backup.file_name().and_then(|name| name.to_str())
        != Some(expected_image_backup_name.as_str())
        || source == destination
    {
        return Err("图片备份路径或源/目标路径与事务编号不匹配，已保留恢复材料".into());
    }

    let mut document_paths = std::collections::HashSet::new();
    for document in &journal.documents {
        if !document_paths.insert(path_key(Path::new(&document.path))) {
            return Err("事务日志包含重复文档路径，已保留恢复材料".into());
        }
        let original = PathBuf::from(&document.path);
        validate_recovery_path(root, &original, None)?;
        let parent = original
            .parent()
            .and_then(|path| path.canonicalize().ok())
            .ok_or_else(|| format!("文档目录不可访问: {}", original.display()))?;
        if !parent.starts_with(root) || !has_extension(&original, DOCUMENT_EXTENSIONS) {
            return Err(format!(
                "事务文档路径越出工作空间或格式无效: {}",
                original.display()
            ));
        }
        validate_optional_regular_file(&original)?;
        let original_name = original
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or_default();
        for (candidate, suffix) in [
            (PathBuf::from(&document.staged_path), "ms-staged"),
            (PathBuf::from(&document.backup_path), "ms-backup"),
        ] {
            validate_recovery_path(root, &candidate, Some(&parent))?;
            validate_optional_regular_file(&candidate)?;
            let expected = format!(".{}.{}.{}", original_name, journal.transaction_id, suffix);
            if candidate.file_name().and_then(|name| name.to_str()) != Some(expected.as_str()) {
                return Err(format!("文档事务文件名无效: {}", candidate.display()));
            }
        }
    }
    Ok(())
}

fn cleanup_image_rename_transaction(
    journal_path: &Path,
    journal: &ImageRenameJournal,
) -> Result<(), String> {
    for document in &journal.documents {
        for path in [&document.staged_path, &document.backup_path] {
            if is_regular_file(Path::new(path))? {
                fs::remove_file(path)
                    .map_err(|error| format!("清理事务文件失败 ({}): {}", path, error))?;
            }
        }
    }
    for path in [&journal.image_backup_path, &journal.image_identity_path] {
        if is_regular_file(Path::new(path))? {
            fs::remove_file(path)
                .map_err(|error| format!("清理图片恢复材料失败 ({}): {}", path, error))?;
        }
    }
    fs::remove_file(journal_path).map_err(|error| format!("清理事务日志失败: {}", error))?;
    Ok(())
}

fn recover_one_image_rename(
    root: &Path,
    transaction_dir: &Path,
    journal_path: &Path,
) -> Result<WorkspaceImageRenameRecoveryItem, String> {
    if !is_regular_file(journal_path)? {
        return Err(format!("事务日志不是普通文件: {}", journal_path.display()));
    }
    let bytes = fs::read(journal_path).map_err(|error| format!("读取事务日志失败: {}", error))?;
    let mut journal: ImageRenameJournal = serde_json::from_slice(&bytes).map_err(|error| {
        format!(
            "事务日志损坏，恢复材料已保留 ({}): {}",
            journal_path.display(),
            error
        )
    })?;
    validate_recovery_journal(root, transaction_dir, journal_path, &journal)?;

    if journal.phase == "committed" || journal.phase == "rolled-back" {
        cleanup_image_rename_transaction(journal_path, &journal)?;
        return Ok(WorkspaceImageRenameRecoveryItem {
            transaction_id: journal.transaction_id,
            phase: "cleanup-completed".into(),
            document_count: journal.documents.len(),
        });
    }
    if journal.phase == "preparing" {
        // Commit is forbidden until the journal reaches "prepared", so originals
        // must still be in place. Never clean the journal if that invariant fails.
        if !is_regular_file(Path::new(&journal.source_image_path))?
            || is_regular_file(Path::new(&journal.destination_image_path))?
        {
            return Err("准备阶段检测到源图片缺失或目标路径已出现，拒绝自动清理".into());
        }
        cleanup_image_rename_transaction(journal_path, &journal)?;
        return Ok(WorkspaceImageRenameRecoveryItem {
            transaction_id: journal.transaction_id,
            phase: "prepare-cleaned".into(),
            document_count: journal.documents.len(),
        });
    }

    // Before changing anything, verify every recovery source and ensure current
    // files are either the recorded original or the staged transaction output.
    let image_backup = fs::read(&journal.image_backup_path)
        .map_err(|error| format!("图片恢复备份不可用，已保留现场: {}", error))?;
    let image_identity = Path::new(&journal.image_identity_path);
    if fs::read(image_identity).map_err(|error| format!("图片身份校验材料不可用: {}", error))?
        != image_backup
    {
        return Err("图片身份校验材料内容与独立备份不一致，已保留现场".into());
    }
    let source = Path::new(&journal.source_image_path);
    let destination = Path::new(&journal.destination_image_path);
    let source_exists = is_regular_file(source)?;
    let destination_exists = is_regular_file(destination)?;
    if !source_exists
        && !destination_exists
        && !matches!(
            journal.phase.as_str(),
            "rolling-back" | "rollback-incomplete"
        )
    {
        return Err(
            "源图片和目标图片均不存在，且当前阶段无法证明是回滚中断；恢复材料已保留".into(),
        );
    }
    for path in [source, destination] {
        if is_regular_file(path)? {
            if fs::read(path).map_err(|error| error.to_string())? != image_backup {
                return Err(format!(
                    "图片路径内容与恢复备份不一致，拒绝覆盖: {}",
                    path.display()
                ));
            }
            if !same_file_identity(path, Path::new(&journal.image_identity_path))? {
                return Err(format!(
                    "图片路径与事务备份不是同一文件实体，拒绝自动恢复: {}",
                    path.display()
                ));
            }
        }
    }
    let mut document_restore = Vec::new();
    for document in &journal.documents {
        let backup = fs::read(&document.backup_path)
            .map_err(|error| format!("文档恢复备份不可用 ({}): {}", document.path, error))?;
        let staged = fs::read(&document.staged_path)
            .map_err(|error| format!("文档 staging 文件不可用 ({}): {}", document.path, error))?;
        let original_path = Path::new(&document.path);
        if !is_regular_file(original_path)? {
            return Err(format!(
                "原文档缺失或不是普通文件，拒绝自动恢复: {}",
                document.path
            ));
        }
        let current = fs::read(original_path).map_err(|error| error.to_string())?;
        if current != backup && current != staged {
            return Err(format!(
                "文档内容出现事务之外的修改，拒绝覆盖: {}",
                document.path
            ));
        }
        let needs_restore = current != backup;
        document_restore.push((document.clone(), backup, needs_restore));
    }

    journal.phase = "rolling-back".into();
    persist_image_rename_journal(journal_path, &journal)?;
    if destination_exists {
        fs::remove_file(destination)
            .map_err(|error| format!("移除未完成的目标图片失败，恢复材料已保留: {}", error))?;
    }
    if !source_exists {
        fs::hard_link(image_identity, source)
            .map_err(|error| format!("恢复源图片失败，恢复材料已保留: {}", error))?;
    }
    for (document, _backup, needs_restore) in document_restore.into_iter().rev() {
        if needs_restore {
            restore_backup_file(
                Path::new(&document.path),
                Path::new(&document.backup_path),
                &journal.transaction_id,
            )?;
        }
    }
    journal.phase = "rolled-back".into();
    persist_image_rename_journal(journal_path, &journal)?;
    cleanup_image_rename_transaction(journal_path, &journal)?;
    Ok(WorkspaceImageRenameRecoveryItem {
        transaction_id: journal.transaction_id,
        phase: "recovered-to-original".into(),
        document_count: journal.documents.len(),
    })
}

fn inspect_image_rename_transactions_sync(
    root_path: &str,
) -> Result<Vec<WorkspaceImageRenameRecoveryItem>, String> {
    let root = Path::new(root_path)
        .canonicalize()
        .map_err(|error| format!("无法访问工作空间: {}", error))?;
    let transaction_dir = root.join(".markdown-studio-transactions");
    let metadata = match fs::symlink_metadata(&transaction_dir) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(format!("读取事务目录失败: {}", error)),
    };
    if metadata.file_type().is_symlink() || !metadata.is_dir() {
        return Err("事务目录不是普通目录，已阻止工作空间操作".into());
    }
    let mut items = Vec::new();
    for entry in
        fs::read_dir(&transaction_dir).map_err(|error| format!("读取事务目录失败: {}", error))?
    {
        let entry = entry.map_err(|error| format!("读取事务目录条目失败: {}", error))?;
        let path = entry.path();
        if path.extension().and_then(|value| value.to_str()) != Some("json") {
            continue;
        }
        if !is_regular_file(&path)? {
            return Err(format!("事务日志不是普通文件: {}", path.display()));
        }
        let bytes = fs::read(&path).map_err(|error| format!("读取事务日志失败: {}", error))?;
        let journal: ImageRenameJournal = serde_json::from_slice(&bytes)
            .map_err(|error| format!("发现损坏的图片事务日志 ({}): {}", path.display(), error))?;
        validate_recovery_journal(&root, &transaction_dir, &path, &journal)?;
        items.push(WorkspaceImageRenameRecoveryItem {
            transaction_id: journal.transaction_id,
            phase: journal.phase,
            document_count: journal.documents.len(),
        });
    }
    items.sort_by(|left, right| left.transaction_id.cmp(&right.transaction_id));
    Ok(items)
}

fn recover_image_rename_transactions_sync(
    root_path: &str,
) -> Result<Vec<WorkspaceImageRenameRecoveryItem>, String> {
    let root = Path::new(root_path)
        .canonicalize()
        .map_err(|error| format!("无法访问工作空间: {}", error))?;
    let transaction_dir = root.join(".markdown-studio-transactions");
    let pending = inspect_image_rename_transactions_sync(root_path)?;
    let mut recovered = Vec::new();
    for item in pending {
        let journal_path = transaction_dir.join(format!("{}.json", item.transaction_id));
        recovered.push(recover_one_image_rename(
            &root,
            &transaction_dir,
            &journal_path,
        )?);
    }
    Ok(recovered)
}

pub(crate) fn ensure_no_pending_image_rename_transactions(root_path: &str) -> Result<(), String> {
    let pending = inspect_image_rename_transactions_sync(root_path)?;
    if pending.is_empty() {
        return Ok(());
    }
    let summary = pending
        .iter()
        .map(|item| format!("{} ({})", item.transaction_id, item.phase))
        .collect::<Vec<_>>()
        .join("、");
    Err(format!(
        "工作空间存在未完成的图片重命名事务，请先执行恢复：{}",
        summary
    ))
}

#[tauri::command]
pub async fn inspect_workspace_image_rename_transactions(
    root_path: String,
) -> Result<Vec<WorkspaceImageRenameRecoveryItem>, String> {
    tauri::async_runtime::spawn_blocking(move || inspect_image_rename_transactions_sync(&root_path))
        .await
        .map_err(|error| format!("检查图片重命名事务失败: {}", error))?
}

#[tauri::command]
pub async fn recover_workspace_image_rename_transactions(
    root_path: String,
) -> Result<Vec<WorkspaceImageRenameRecoveryItem>, String> {
    tauri::async_runtime::spawn_blocking(move || recover_image_rename_transactions_sync(&root_path))
        .await
        .map_err(|error| format!("恢复图片重命名事务失败: {}", error))?
}

fn execute_image_rename_sync(
    root_path: &str,
    image_path: &str,
    new_file_name: &str,
    updates: Vec<WorkspaceMarkdownUpdate>,
) -> Result<CommittedImageRename, String> {
    let prepared = prepare_image_rename_sync(root_path, image_path, new_file_name, updates)?;
    commit_prepared_image_rename_sync(&prepared)
}

#[tauri::command]
pub async fn execute_workspace_image_rename(
    root_path: String,
    image_path: String,
    new_file_name: String,
    updates: Vec<WorkspaceMarkdownUpdate>,
) -> Result<CommittedImageRename, String> {
    let mut result =
        tauri::async_runtime::spawn_blocking(move || {
            execute_image_rename_sync(&root_path, &image_path, &new_file_name, updates)
        })
        .await
        .map_err(|error| format!("执行工作空间图片重命名失败: {}", error))??;
    result.renamed_image_path = portable_path(Path::new(&result.renamed_image_path));
    Ok(result)
}

fn snapshot_sync(root_path: &str) -> Result<WorkspaceMarkdownSnapshotResult, String> {
    let root = Path::new(root_path)
        .canonicalize()
        .map_err(|error| format!("无法访问工作空间: {}", error))?;
    if !root.is_dir() {
        return Err("工作空间不是文件夹".into());
    }
    ensure_no_pending_image_rename_transactions(root.to_string_lossy().as_ref())?;
    let mut docs = Vec::new();
    let mut images = Vec::new();
    collect_files(&root, &root, 0, &mut docs, &mut images)?;
    docs.sort();

    let mut snapshots = Vec::with_capacity(docs.len());
    let mut total_bytes = 0u64;
    for doc in docs {
        let metadata = fs::symlink_metadata(&doc)
            .map_err(|error| format!("读取文档信息失败 ({}): {}", doc.display(), error))?;
        if metadata.file_type().is_symlink() || !metadata.is_file() {
            return Err(format!("文档不是普通文件，已中止快照: {}", doc.display()));
        }
        if metadata.len() > MAX_DOCUMENT_BYTES {
            return Err(format!(
                "文档超过 5 MiB，无法安全执行工作空间重命名: {}",
                doc.display()
            ));
        }
        let content = fs::read_to_string(&doc).map_err(|error| {
            format!(
                "文档不是有效 UTF-8 或读取失败 ({}): {}",
                doc.display(),
                error
            )
        })?;
        let modified_millis = metadata
            .modified()
            .map_err(|error| format!("读取文档修改时间失败: {}", error))?
            .duration_since(UNIX_EPOCH)
            .map_err(|error| format!("文档修改时间无效: {}", error))?
            .as_millis() as u64;
        total_bytes = total_bytes.saturating_add(metadata.len());
        let relative_path = doc
            .strip_prefix(&root)
            .map_err(|error| format!("解析文档相对路径失败: {}", error))?
            .to_string_lossy()
            .replace('\\', "/");
        snapshots.push(WorkspaceMarkdownSnapshot {
            path: doc.to_string_lossy().to_string(),
            relative_path,
            content,
            size: metadata.len(),
            modified_millis,
        });
    }
    Ok(WorkspaceMarkdownSnapshotResult {
        documents: snapshots,
        total_bytes,
    })
}

#[tauri::command]
pub async fn snapshot_workspace_markdown_documents(
    root_path: String,
) -> Result<WorkspaceMarkdownSnapshotResult, String> {
    let mut result = tauri::async_runtime::spawn_blocking(move || snapshot_sync(&root_path))
        .await
        .map_err(|error| format!("文档快照任务失败: {}", error))??;
    for document in &mut result.documents {
        document.path = portable_path(Path::new(&document.path));
    }
    Ok(result)
}

pub(crate) fn has_extension(path: &Path, extensions: &[&str]) -> bool {
    path.extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| extensions.contains(&value.to_ascii_lowercase().as_str()))
}

fn collect_files(
    root: &Path,
    current: &Path,
    depth: usize,
    docs: &mut Vec<PathBuf>,
    images: &mut Vec<PathBuf>,
) -> Result<(), String> {
    if depth > MAX_DEPTH {
        return Ok(());
    }
    let entries = fs::read_dir(current)
        .map_err(|e| format!("读取工作空间失败 ({}): {}", current.display(), e))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("读取工作空间条目失败: {}", e))?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let kind = entry
            .file_type()
            .map_err(|e| format!("读取文件类型失败 ({}): {}", path.display(), e))?;
        if kind.is_symlink() || name.starts_with('.') {
            continue;
        }
        if kind.is_dir() {
            if IGNORED_DIRS.contains(&name.as_str()) {
                continue;
            }
            collect_files(root, &path, depth + 1, docs, images)?;
        } else if kind.is_file() {
            if has_extension(&path, DOCUMENT_EXTENSIONS) {
                docs.push(path);
            } else if has_extension(&path, IMAGE_EXTENSIONS) {
                images.push(path);
            }
        }
    }
    let _ = root;
    Ok(())
}

fn normalized_text(value: &str) -> String {
    value.replace('\\', "/").to_lowercase()
}

fn scan_sync(root_path: &str) -> Result<WorkspaceImageScanResult, String> {
    let root = Path::new(root_path)
        .canonicalize()
        .map_err(|e| format!("无法访问工作空间: {}", e))?;
    if !root.is_dir() {
        return Err("工作空间不是文件夹".into());
    }
    ensure_no_pending_image_rename_transactions(root.to_string_lossy().as_ref())?;
    let mut docs = Vec::new();
    let mut images = Vec::new();
    collect_files(&root, &root, 0, &mut docs, &mut images)?;
    docs.sort();
    images.sort();

    let mut document_text = Vec::new();
    let mut skipped_large_documents = 0;
    for doc in &docs {
        let metadata = fs::metadata(doc)
            .map_err(|e| format!("读取 Markdown 文档信息失败 ({}): {}", doc.display(), e))?;
        if metadata.len() > MAX_DOCUMENT_BYTES {
            skipped_large_documents += 1;
            continue;
        }
        let content = fs::read_to_string(doc)
            .map_err(|e| format!("读取 Markdown 文档失败 ({}): {}", doc.display(), e))?;
        document_text.push((doc.clone(), normalized_text(&content)));
    }

    let mut assets = Vec::new();
    for image in images {
        let metadata = fs::symlink_metadata(&image)
            .map_err(|e| format!("读取图片信息失败 ({}): {}", image.display(), e))?;
        if metadata.file_type().is_symlink() || !metadata.is_file() {
            continue;
        }
        let file_name = image
            .file_name()
            .and_then(|v| v.to_str())
            .unwrap_or_default()
            .to_string();
        // Conservative protection: a basename occurrence in any workspace document
        // counts as a reference. This can produce false positives, never an unsafe
        // "unused" classification merely because a path syntax was unfamiliar.
        let needle = normalized_text(&file_name);
        let mut reference_documents = Vec::new();
        for (doc, content) in &document_text {
            if content.contains(&needle) {
                let relative = doc.strip_prefix(&root).unwrap_or(doc);
                reference_documents.push(relative.to_string_lossy().replace('\\', "/"));
            }
        }
        let modified_millis = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|duration| duration.as_millis() as u64);
        let relative_path = image
            .strip_prefix(&root)
            .map_err(|e| format!("解析图片相对路径失败: {}", e))?
            .to_string_lossy()
            .replace('\\', "/");
        assets.push(WorkspaceImageAsset {
            path: image.to_string_lossy().to_string(),
            relative_path,
            file_name,
            size: metadata.len(),
            modified_millis,
            referenced: !reference_documents.is_empty(),
            reference_documents,
        });
    }
    Ok(WorkspaceImageScanResult {
        assets,
        scanned_documents: document_text.len(),
        skipped_large_documents,
    })
}

#[tauri::command]
pub async fn scan_workspace_image_assets(
    root_path: String,
) -> Result<WorkspaceImageScanResult, String> {
    let mut result = tauri::async_runtime::spawn_blocking(move || scan_sync(&root_path))
        .await
        .map_err(|e| format!("图片资源扫描任务失败: {}", e))??;
    for asset in &mut result.assets {
        asset.path = portable_path(Path::new(&asset.path));
    }
    Ok(result)
}

fn resolve_deletable_image(root_path: &str, image_path: &str) -> Result<PathBuf, String> {
    let root = Path::new(root_path)
        .canonicalize()
        .map_err(|e| format!("无法访问工作空间: {}", e))?;
    let target_input = Path::new(image_path);
    let target_meta =
        fs::symlink_metadata(target_input).map_err(|e| format!("读取待删除图片失败: {}", e))?;
    if target_meta.file_type().is_symlink() || !target_meta.is_file() {
        return Err("仅允许删除普通图片文件".into());
    }
    let target = target_input
        .canonicalize()
        .map_err(|e| format!("解析图片路径失败: {}", e))?;
    if !target.starts_with(&root) {
        return Err("图片路径不在当前工作空间内".into());
    }
    if !has_extension(&target, IMAGE_EXTENSIONS) {
        return Err("目标文件不是支持的图片格式".into());
    }
    let assets_dir = target.strip_prefix(&root).ok().is_some_and(|relative| {
        relative.components().any(|component| {
            component
                .as_os_str()
                .to_string_lossy()
                .eq_ignore_ascii_case("assets")
        })
    });
    if !assets_dir {
        return Err("为避免误删，仅允许通过资源管理删除 assets 目录内的图片".into());
    }

    let scan = scan_sync(root.to_string_lossy().as_ref())?;
    if scan.skipped_large_documents > 0 {
        return Err("工作空间存在超过 5 MiB 的 Markdown 文档，引用扫描不完整，已阻止删除".into());
    }
    let asset = scan
        .assets
        .iter()
        .find(|item| Path::new(&item.path) == target)
        .ok_or_else(|| "图片不在当前工作空间资源清单中".to_string())?;
    if asset.referenced {
        return Err(format!(
            "图片仍可能被 Markdown 文档引用，已阻止删除：{}",
            asset.reference_documents.join("、")
        ));
    }
    Ok(target)
}

#[tauri::command]
pub async fn move_workspace_image_asset_to_trash(
    root_path: String,
    image_path: String,
) -> Result<EntryDeleteOutcome, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let target = resolve_deletable_image(&root_path, &image_path)?;
        Ok(move_entry_to_trash(portable_path(&target)))
    })
    .await
    .map_err(|e| format!("图片删除任务失败: {}", e))?
}

#[tauri::command]
pub async fn delete_workspace_image_asset(
    root_path: String,
    image_path: String,
) -> Result<EntryDeleteOutcome, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let target = resolve_deletable_image(&root_path, &image_path)?;
        fs::remove_file(&target).map_err(|e| format!("删除图片失败: {}", e))?;
        Ok(EntryDeleteOutcome {
            status: "permanent".to_string(),
            path: portable_path(&target),
            error_kind: None,
            message: None,
        })
    })
    .await
    .map_err(|e| format!("图片删除任务失败: {}", e))?
}

#[tauri::command]
pub async fn rename_workspace_image_asset(
    root_path: String,
    image_path: String,
    new_file_name: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = Path::new(&root_path)
            .canonicalize()
            .map_err(|error| format!("无法访问工作空间: {}", error))?;
        let input = Path::new(&image_path);
        let metadata =
            fs::symlink_metadata(input).map_err(|error| format!("读取图片失败: {}", error))?;
        if metadata.file_type().is_symlink() || !metadata.is_file() {
            return Err("仅允许重命名普通图片文件".to_string());
        }
        let target = input
            .canonicalize()
            .map_err(|error| format!("解析图片路径失败: {}", error))?;
        if !target.starts_with(&root) || !has_extension(&target, IMAGE_EXTENSIONS) {
            return Err("目标不是当前工作空间内的受支持图片".to_string());
        }
        if !target.strip_prefix(&root).ok().is_some_and(|relative| {
            relative.components().any(|part| {
                part.as_os_str()
                    .to_string_lossy()
                    .eq_ignore_ascii_case("assets")
            })
        }) {
            return Err("仅允许重命名 assets 目录内的图片".to_string());
        }
        let scan = scan_sync(root.to_string_lossy().as_ref())?;
        if scan.skipped_large_documents > 0 {
            return Err(
                "工作空间存在超过 5 MiB 的文档，无法确认引用完整性，已阻止重命名".to_string(),
            );
        }
        let asset = scan
            .assets
            .iter()
            .find(|item| Path::new(&item.path) == target)
            .ok_or_else(|| "图片不在当前工作空间资源清单中".to_string())?;
        if asset.referenced {
            return Err(format!(
                "图片可能仍被文档引用，当前版本仅允许重命名未引用图片：{}",
                asset.reference_documents.join("、")
            ));
        }
        let requested = Path::new(&new_file_name);
        if requested.components().count() != 1
            || requested.file_name().and_then(|name| name.to_str()) != Some(new_file_name.as_str())
        {
            return Err("新文件名不能包含目录路径".to_string());
        }
        let extension = requested
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase();
        if !IMAGE_EXTENSIONS.contains(&extension.as_str()) {
            return Err("新文件名必须保留受支持的图片扩展名".to_string());
        }
        let stem = requested
            .file_stem()
            .and_then(|value| value.to_str())
            .unwrap_or_default();
        if stem.trim().is_empty()
            || stem == "."
            || stem == ".."
            || stem.chars().any(|ch| {
                ch.is_control()
                    || matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
            })
        {
            return Err("新文件名包含不支持的字符".to_string());
        }
        let destination = target.with_file_name(&new_file_name);
        if destination == target {
            return Ok(portable_path(&target));
        }
        // Create the destination without replacement semantics, even if another
        // process races the preflight existence check. Both paths are in one directory.
        fs::hard_link(&target, &destination).map_err(|error| {
            if error.kind() == std::io::ErrorKind::AlreadyExists {
                "目标文件名已存在，未覆盖任何文件".to_string()
            } else {
                format!("创建重命名目标失败: {}", error)
            }
        })?;
        if let Err(error) = fs::remove_file(&target) {
            let _ = fs::remove_file(&destination);
            return Err(format!("清理原图片文件失败，已回滚目标文件: {}", error));
        }
        Ok(portable_path(&destination))
    })
    .await
    .map_err(|error| format!("图片重命名任务失败: {}", error))?
}

#[cfg(test)]
mod tests {
    use super::{resolve_deletable_image, scan_sync};
    use std::fs;
    use std::path::Path;
    use std::sync::atomic::{AtomicU64, Ordering};
    static SEQ: AtomicU64 = AtomicU64::new(0);
    fn temp() -> std::path::PathBuf {
        let path = std::env::temp_dir().join(format!(
            "ms-image-scan-{}-{}",
            std::process::id(),
            SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&path).unwrap();
        path
    }
    #[test]
    fn inventories_images_and_conservatively_marks_references_across_nested_documents() {
        let root = temp();
        fs::create_dir_all(root.join("nested")).unwrap();
        fs::create_dir_all(root.join("assets")).unwrap();
        fs::write(
            root.join("nested/readme.md"),
            "![diagram](../assets/diagram.png)",
        )
        .unwrap();
        fs::write(root.join("assets/diagram.png"), b"png").unwrap();
        fs::write(root.join("assets/unused.webp"), b"webp").unwrap();
        let result = scan_sync(root.to_str().unwrap()).unwrap();
        assert_eq!(result.scanned_documents, 1);
        assert!(
            result
                .assets
                .iter()
                .find(|a| a.file_name == "diagram.png")
                .unwrap()
                .referenced
        );
        assert!(
            !result
                .assets
                .iter()
                .find(|a| a.file_name == "unused.webp")
                .unwrap()
                .referenced
        );
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn blocks_deletion_of_referenced_assets_and_allows_unreferenced_assets() {
        let root = temp();
        fs::create_dir_all(root.join("assets")).unwrap();
        fs::write(root.join("note.md"), "![x](assets/used.png)").unwrap();
        fs::write(root.join("assets/used.png"), b"used").unwrap();
        fs::write(root.join("assets/free.png"), b"free").unwrap();
        let blocked = delete_sync_for_test(&root, &root.join("assets/used.png"));
        assert!(blocked.unwrap_err().contains("引用"));
        let allowed = delete_sync_for_test(&root, &root.join("assets/free.png"));
        assert!(allowed.is_ok());
        assert!(!root.join("assets/free.png").exists());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn image_delete_validation_requires_assets_directory_and_no_references() {
        let root = temp();
        fs::create_dir_all(root.join("assets")).unwrap();
        fs::write(root.join("note.md"), "![x](assets/used.png)").unwrap();
        fs::write(root.join("assets/used.png"), b"used").unwrap();
        fs::write(root.join("assets/free.png"), b"free").unwrap();
        fs::write(root.join("outside.png"), b"outside").unwrap();

        let blocked = resolve_deletable_image(
            root.to_str().unwrap(),
            root.join("assets/used.png").to_str().unwrap(),
        )
        .unwrap_err();
        assert!(blocked.contains("引用"));

        let outside = resolve_deletable_image(
            root.to_str().unwrap(),
            root.join("outside.png").to_str().unwrap(),
        )
        .unwrap_err();
        assert!(outside.contains("assets"));

        let allowed = resolve_deletable_image(
            root.to_str().unwrap(),
            root.join("assets/free.png").to_str().unwrap(),
        )
        .unwrap();
        assert!(allowed.ends_with("free.png"));

        fs::remove_dir_all(root).unwrap();
    }

    fn delete_sync_for_test(
        root: &std::path::Path,
        target: &std::path::Path,
    ) -> Result<(), String> {
        let scan = scan_sync(root.to_str().unwrap())?;
        if scan.skipped_large_documents > 0 {
            return Err("扫描不完整".into());
        }
        // scan_sync stores canonical absolute paths; normalize the test target too
        // so Windows extended-path prefixes and relative segments compare correctly.
        let canonical_target = target.canonicalize().map_err(|e| e.to_string())?;
        let item = scan
            .assets
            .iter()
            .find(|asset| Path::new(&asset.path) == canonical_target)
            .ok_or("not found")?;
        if item.referenced {
            return Err(format!(
                "仍可能被引用：{}",
                item.reference_documents.join("、")
            ));
        }
        fs::remove_file(&canonical_target).map_err(|e| e.to_string())
    }
    #[cfg(unix)]
    #[test]
    fn ignores_symlinked_images_and_never_deletes_outside_workspace() {
        use std::os::unix::fs::symlink;
        let root = temp();
        let outside = temp();
        fs::write(outside.join("escape.png"), b"x").unwrap();
        symlink(outside.join("escape.png"), root.join("escape.png")).unwrap();
        assert!(scan_sync(root.to_str().unwrap()).unwrap().assets.is_empty());
        fs::remove_dir_all(root).unwrap();
        fs::remove_dir_all(outside).unwrap();
    }
    #[test]
    fn snapshots_all_supported_markdown_documents_with_content_and_metadata() {
        let root = temp();
        fs::create_dir_all(root.join("nested")).unwrap();
        fs::write(root.join("note.md"), "![a](assets/a.png)").unwrap();
        fs::write(root.join("nested/guide.markdown"), "hello").unwrap();
        fs::write(root.join(".hidden.md"), "ignored").unwrap();
        fs::create_dir_all(root.join("node_modules")).unwrap();
        fs::write(root.join("node_modules/ignored.md"), "ignored").unwrap();

        let result = super::snapshot_sync(root.to_str().unwrap()).unwrap();
        assert_eq!(result.documents.len(), 2);
        assert_eq!(result.documents[0].relative_path, "nested/guide.markdown");
        assert_eq!(result.documents[0].content, "hello");
        assert_eq!(result.documents[1].relative_path, "note.md");
        assert_eq!(result.documents[1].content, "![a](assets/a.png)");
        assert_eq!(result.total_bytes, 5 + "![a](assets/a.png)".len() as u64);
        assert!(
            result
                .documents
                .iter()
                .all(|document| document.modified_millis > 0)
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn refuses_workspace_snapshot_when_a_document_is_oversized_or_invalid_utf8() {
        let root = temp();
        let oversized = vec![b'a'; (super::MAX_DOCUMENT_BYTES + 1) as usize];
        fs::write(root.join("large.md"), oversized).unwrap();
        assert!(
            super::snapshot_sync(root.to_str().unwrap())
                .unwrap_err()
                .contains("超过 5 MiB")
        );
        fs::remove_file(root.join("large.md")).unwrap();

        fs::write(root.join("invalid.md"), [0xff, 0xfe]).unwrap();
        assert!(
            super::snapshot_sync(root.to_str().unwrap())
                .unwrap_err()
                .contains("有效 UTF-8")
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn preflight_accepts_complete_fresh_document_set_and_detects_changed_files() {
        let root = temp();
        fs::create_dir_all(root.join("assets")).unwrap();
        fs::write(root.join("note.md"), "![x](assets/old.png)").unwrap();
        fs::write(root.join("guide.md"), "unrelated").unwrap();
        fs::write(root.join("assets/old.png"), b"image").unwrap();
        let updates = vec![
            super::WorkspaceMarkdownUpdate {
                path: root.join("note.md").to_string_lossy().to_string(),
                original_content: "![x](assets/old.png)".into(),
                updated_content: "![x](assets/new.png)".into(),
                skipped_references: 0,
            },
            super::WorkspaceMarkdownUpdate {
                path: root.join("guide.md").to_string_lossy().to_string(),
                original_content: "unrelated".into(),
                updated_content: "unrelated".into(),
                skipped_references: 0,
            },
        ];
        let result = super::preflight_rename_sync(
            root.to_str().unwrap(),
            root.join("assets/old.png").to_str().unwrap(),
            "new.png",
            updates.clone(),
        )
        .unwrap();
        assert_eq!(result.document_count, 2);
        assert_eq!(result.changed_document_count, 1);
        assert!(result.destination_image_path.ends_with("new.png"));

        fs::write(root.join("guide.md"), "external change").unwrap();
        let stale = super::preflight_rename_sync(
            root.to_str().unwrap(),
            root.join("assets/old.png").to_str().unwrap(),
            "new.png",
            updates,
        );
        assert!(stale.unwrap_err().contains("外部修改"));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn preflight_rejects_missing_documents_skipped_references_and_existing_target() {
        let root = temp();
        fs::create_dir_all(root.join("assets")).unwrap();
        fs::write(root.join("note.md"), "![x](assets/old.png)").unwrap();
        fs::write(root.join("assets/old.png"), b"image").unwrap();
        let update = super::WorkspaceMarkdownUpdate {
            path: root.join("note.md").to_string_lossy().to_string(),
            original_content: "![x](assets/old.png)".into(),
            updated_content: "![x](assets/new.png)".into(),
            skipped_references: 0,
        };
        let missing = super::preflight_rename_sync(
            root.to_str().unwrap(),
            root.join("assets/old.png").to_str().unwrap(),
            "new.png",
            Vec::new(),
        );
        assert!(missing.unwrap_err().contains("文档集合"));

        let skipped = super::preflight_rename_sync(
            root.to_str().unwrap(),
            root.join("assets/old.png").to_str().unwrap(),
            "new.png",
            vec![super::WorkspaceMarkdownUpdate {
                skipped_references: 1,
                ..update.clone()
            }],
        );
        assert!(skipped.unwrap_err().contains("无法安全改写"));

        fs::write(root.join("assets/new.png"), b"existing").unwrap();
        let collision = super::preflight_rename_sync(
            root.to_str().unwrap(),
            root.join("assets/old.png").to_str().unwrap(),
            "new.png",
            vec![update],
        );
        assert!(collision.unwrap_err().contains("已存在"));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn commits_prepared_image_rename_and_rewrites_markdown_documents() {
        let root = temp();
        fs::create_dir_all(root.join("assets")).unwrap();
        fs::write(root.join("note.md"), "![x](assets/old.png)").unwrap();
        fs::write(root.join("assets/old.png"), b"image-bytes").unwrap();
        let updates = vec![super::WorkspaceMarkdownUpdate {
            path: root.join("note.md").to_string_lossy().to_string(),
            original_content: "![x](assets/old.png)".into(),
            updated_content: "![x](assets/new.png)".into(),
            skipped_references: 0,
        }];
        let prepared = super::prepare_image_rename_sync(
            root.to_str().unwrap(),
            root.join("assets/old.png").to_str().unwrap(),
            "new.png",
            updates,
        )
        .unwrap();

        let committed = super::commit_prepared_image_rename_sync(&prepared).unwrap();
        assert_eq!(committed.updated_document_count, 1);
        assert!(root.join("assets/new.png").is_file());
        assert!(!root.join("assets/old.png").exists());
        assert_eq!(
            fs::read_to_string(root.join("note.md")).unwrap(),
            "![x](assets/new.png)"
        );
        assert!(!Path::new(&prepared.journal_path).exists());
        assert!(
            !root
                .join(".markdown-studio-transactions")
                .join(&prepared.transaction_id)
                .exists()
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn refuses_to_commit_if_a_document_changes_after_prepare() {
        let (root, prepared) = prepared_recovery_fixture();
        fs::write(root.join("note.md"), "external edit").unwrap();
        let result = super::commit_prepared_image_rename_sync(&prepared);
        assert!(result.unwrap_err().contains("外部修改"));
        assert_eq!(
            fs::read_to_string(root.join("note.md")).unwrap(),
            "external edit"
        );
        assert!(root.join("assets/old.png").exists());
        assert!(Path::new(&prepared.journal_path).exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn refuses_to_commit_if_the_source_image_is_modified_in_place_after_prepare() {
        let (root, prepared) = prepared_recovery_fixture();
        fs::write(root.join("assets/old.png"), b"external image edit").unwrap();
        let result = super::commit_prepared_image_rename_sync(&prepared);
        assert!(result.unwrap_err().contains("外部修改"));
        assert_eq!(
            fs::read(root.join("assets/old.png")).unwrap(),
            b"external image edit"
        );
        assert!(Path::new(&prepared.journal_path).exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn prepares_synced_document_staging_files_and_recovery_backups() {
        let root = temp();
        fs::create_dir_all(root.join("assets")).unwrap();
        fs::write(root.join("note.md"), "![x](assets/old.png)").unwrap();
        fs::write(root.join("guide.md"), "unchanged").unwrap();
        fs::write(root.join("assets/old.png"), b"image-bytes").unwrap();
        let updates = vec![
            super::WorkspaceMarkdownUpdate {
                path: root.join("note.md").to_string_lossy().to_string(),
                original_content: "![x](assets/old.png)".into(),
                updated_content: "![x](assets/new.png)".into(),
                skipped_references: 0,
            },
            super::WorkspaceMarkdownUpdate {
                path: root.join("guide.md").to_string_lossy().to_string(),
                original_content: "unchanged".into(),
                updated_content: "unchanged".into(),
                skipped_references: 0,
            },
        ];

        let prepared = super::prepare_image_rename_sync(
            root.to_str().unwrap(),
            root.join("assets/old.png").to_str().unwrap(),
            "new.png",
            updates,
        )
        .unwrap();
        assert_eq!(prepared.staged_document_count, 1);
        let journal: super::ImageRenameJournal =
            serde_json::from_slice(&fs::read(&prepared.journal_path).unwrap()).unwrap();
        assert_eq!(journal.phase, "prepared");
        assert_eq!(journal.documents.len(), 1);
        let document = &journal.documents[0];
        assert_eq!(
            fs::read(&document.staged_path).unwrap(),
            b"![x](assets/new.png)"
        );
        assert_eq!(
            fs::read(&document.backup_path).unwrap(),
            b"![x](assets/old.png)"
        );
        assert_eq!(
            fs::read(&journal.image_backup_path).unwrap(),
            b"image-bytes"
        );
        assert_eq!(
            fs::read(&journal.source_image_path).unwrap(),
            b"image-bytes"
        );
        assert!(
            !super::same_file_identity(
                Path::new(&journal.image_backup_path),
                Path::new(&journal.image_identity_path),
            )
            .unwrap()
        );
        assert!(
            super::same_file_identity(
                Path::new(&journal.source_image_path),
                Path::new(&journal.image_identity_path),
            )
            .unwrap()
        );
        assert!(
            !super::same_file_identity(
                Path::new(&journal.documents[0].backup_path),
                Path::new(&journal.documents[0].path),
            )
            .unwrap()
        );
        assert!(!Path::new(&journal.destination_image_path).exists());

        for document in &journal.documents {
            fs::remove_file(&document.staged_path).unwrap();
            fs::remove_file(&document.backup_path).unwrap();
        }
        fs::remove_file(&journal.image_backup_path).unwrap();
        fs::remove_file(&journal.image_identity_path).unwrap();
        fs::remove_file(&prepared.journal_path).unwrap();
        fs::remove_dir_all(root.join(".markdown-studio-transactions")).unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn create_new_failures_never_delete_pre_existing_files() {
        let root = temp();
        let source = root.join("source.bin");
        let destination = root.join("destination.bin");
        fs::write(&source, b"source").unwrap();
        fs::write(&destination, b"keep-existing").unwrap();

        assert!(super::copy_synced_new_file(&source, &destination).is_err());
        assert_eq!(fs::read(&destination).unwrap(), b"keep-existing");
        assert!(super::write_synced_new_file(&destination, b"replacement").is_err());
        assert_eq!(fs::read(&destination).unwrap(), b"keep-existing");
        fs::remove_dir_all(root).unwrap();
    }

    fn prepared_recovery_fixture() -> (std::path::PathBuf, super::PreparedImageRename) {
        let root = temp();
        fs::create_dir_all(root.join("assets")).unwrap();
        fs::write(root.join("note.md"), "![x](assets/old.png)").unwrap();
        fs::write(root.join("assets/old.png"), b"image-bytes").unwrap();
        let updates = vec![super::WorkspaceMarkdownUpdate {
            path: root.join("note.md").to_string_lossy().to_string(),
            original_content: "![x](assets/old.png)".into(),
            updated_content: "![x](assets/new.png)".into(),
            skipped_references: 0,
        }];
        let prepared = super::prepare_image_rename_sync(
            root.to_str().unwrap(),
            root.join("assets/old.png").to_str().unwrap(),
            "new.png",
            updates,
        )
        .unwrap();
        (root, prepared)
    }

    #[test]
    fn cleans_partial_prepare_without_touching_original_files() {
        let (root, prepared) = prepared_recovery_fixture();
        let journal_path = Path::new(&prepared.journal_path);
        let mut journal: super::ImageRenameJournal =
            serde_json::from_slice(&fs::read(journal_path).unwrap()).unwrap();
        journal.phase = "preparing".into();
        let document = &journal.documents[0];
        fs::remove_file(&document.backup_path).unwrap();
        fs::remove_file(&journal.image_backup_path).unwrap();
        super::persist_image_rename_journal(journal_path, &journal).unwrap();

        let recovered =
            super::recover_image_rename_transactions_sync(root.to_str().unwrap()).unwrap();
        assert_eq!(recovered[0].phase, "prepare-cleaned");
        assert_eq!(
            fs::read_to_string(root.join("note.md")).unwrap(),
            "![x](assets/old.png)"
        );
        assert_eq!(
            fs::read(root.join("assets/old.png")).unwrap(),
            b"image-bytes"
        );
        assert!(!Path::new(&document.staged_path).exists());
        assert!(!journal_path.exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn detects_and_recovers_a_prepared_transaction_to_original_state() {
        let (root, prepared) = prepared_recovery_fixture();
        let pending =
            super::inspect_image_rename_transactions_sync(root.to_str().unwrap()).unwrap();
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0].phase, "prepared");
        assert!(
            super::scan_sync(root.to_str().unwrap())
                .unwrap_err()
                .contains("请先执行恢复")
        );

        let recovered =
            super::recover_image_rename_transactions_sync(root.to_str().unwrap()).unwrap();
        assert_eq!(recovered.len(), 1);
        assert_eq!(recovered[0].phase, "recovered-to-original");
        assert_eq!(
            fs::read_to_string(root.join("note.md")).unwrap(),
            "![x](assets/old.png)"
        );
        assert_eq!(
            fs::read(root.join("assets/old.png")).unwrap(),
            b"image-bytes"
        );
        assert!(!root.join("assets/new.png").exists());
        assert!(!Path::new(&prepared.journal_path).exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovers_after_markdown_replacement_and_image_move_before_journal_update() {
        let (root, prepared) = prepared_recovery_fixture();
        let journal_path = Path::new(&prepared.journal_path);
        let mut journal: super::ImageRenameJournal =
            serde_json::from_slice(&fs::read(journal_path).unwrap()).unwrap();

        let document = &journal.documents[0];
        super::replace_from_staged_preserving_stage(
            Path::new(&document.staged_path),
            Path::new(&document.path),
            &journal.transaction_id,
        )
        .unwrap();
        let source = Path::new(&journal.source_image_path);
        let destination = Path::new(&journal.destination_image_path);
        fs::hard_link(source, destination).unwrap();
        fs::remove_file(source).unwrap();
        // Simulate a process crash before the phase update reached the journal.
        journal.phase = "committing".into();
        super::persist_image_rename_journal(journal_path, &journal).unwrap();

        let recovered =
            super::recover_image_rename_transactions_sync(root.to_str().unwrap()).unwrap();
        assert_eq!(recovered[0].phase, "recovered-to-original");
        assert_eq!(
            fs::read_to_string(root.join("note.md")).unwrap(),
            "![x](assets/old.png)"
        );
        assert_eq!(
            fs::read(root.join("assets/old.png")).unwrap(),
            b"image-bytes"
        );
        assert!(!root.join("assets/new.png").exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovers_when_image_hard_link_was_created_but_source_removal_did_not_finish() {
        let (root, _prepared) = prepared_recovery_fixture();
        let journal_path = root
            .join(".markdown-studio-transactions")
            .read_dir()
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        let journal: super::ImageRenameJournal =
            serde_json::from_slice(&fs::read(&journal_path).unwrap()).unwrap();
        fs::hard_link(&journal.source_image_path, &journal.destination_image_path).unwrap();

        let recovered =
            super::recover_image_rename_transactions_sync(root.to_str().unwrap()).unwrap();
        assert_eq!(recovered[0].phase, "recovered-to-original");
        assert!(root.join("assets/old.png").is_file());
        assert!(!root.join("assets/new.png").exists());
        assert_eq!(
            fs::read_to_string(root.join("note.md")).unwrap(),
            "![x](assets/old.png)"
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn resumes_rollback_when_both_image_paths_were_removed_before_restore() {
        let (root, prepared) = prepared_recovery_fixture();
        let journal_path = Path::new(&prepared.journal_path);
        let mut journal: super::ImageRenameJournal =
            serde_json::from_slice(&fs::read(journal_path).unwrap()).unwrap();
        journal.phase = "rollback-incomplete".into();
        fs::remove_file(&journal.source_image_path).unwrap();
        fs::remove_file(&journal.destination_image_path).ok();
        super::persist_image_rename_journal(journal_path, &journal).unwrap();

        let recovered =
            super::recover_image_rename_transactions_sync(root.to_str().unwrap()).unwrap();
        assert_eq!(recovered[0].phase, "recovered-to-original");
        assert!(root.join("assets/old.png").is_file());
        assert!(!root.join("assets/new.png").exists());
        assert_eq!(
            fs::read(root.join("assets/old.png")).unwrap(),
            b"image-bytes"
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn refuses_to_remove_an_external_same_content_destination_file() {
        let (root, prepared) = prepared_recovery_fixture();
        fs::write(root.join("assets/new.png"), b"image-bytes").unwrap();
        let result = super::recover_image_rename_transactions_sync(root.to_str().unwrap());
        assert!(result.unwrap_err().contains("不是同一文件实体"));
        assert!(Path::new(&prepared.journal_path).exists());
        assert!(root.join("assets/old.png").exists());
        assert_eq!(
            fs::read(root.join("assets/new.png")).unwrap(),
            b"image-bytes"
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn refuses_automatic_recovery_when_a_document_was_changed_after_the_crash() {
        let (root, prepared) = prepared_recovery_fixture();
        fs::write(root.join("note.md"), "external edit").unwrap();
        let result = super::recover_image_rename_transactions_sync(root.to_str().unwrap());
        assert!(result.unwrap_err().contains("事务之外的修改"));
        assert!(Path::new(&prepared.journal_path).exists());
        assert!(root.join("assets/old.png").exists());
        assert_eq!(
            fs::read_to_string(root.join("note.md")).unwrap(),
            "external edit"
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn finishes_cleanup_for_a_committed_transaction_without_rolling_it_back() {
        let (root, prepared) = prepared_recovery_fixture();
        let journal_path = Path::new(&prepared.journal_path);
        let mut journal: super::ImageRenameJournal =
            serde_json::from_slice(&fs::read(journal_path).unwrap()).unwrap();
        let document = &journal.documents[0];
        super::replace_from_staged_preserving_stage(
            Path::new(&document.staged_path),
            Path::new(&document.path),
            &journal.transaction_id,
        )
        .unwrap();
        let source = Path::new(&journal.source_image_path);
        let destination = Path::new(&journal.destination_image_path);
        fs::hard_link(source, destination).unwrap();
        fs::remove_file(source).unwrap();
        journal.phase = "committed".into();
        super::persist_image_rename_journal(journal_path, &journal).unwrap();
        fs::remove_file(&document.backup_path).unwrap();

        let recovered =
            super::recover_image_rename_transactions_sync(root.to_str().unwrap()).unwrap();
        assert_eq!(recovered[0].phase, "cleanup-completed");
        assert_eq!(
            fs::read_to_string(root.join("note.md")).unwrap(),
            "![x](assets/new.png)"
        );
        assert_eq!(
            fs::read(root.join("assets/new.png")).unwrap(),
            b"image-bytes"
        );
        assert!(!root.join("assets/old.png").exists());
        assert!(!journal_path.exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn executes_workspace_image_rename_and_rewrites_all_references() {
        let root = temp();
        fs::create_dir_all(root.join("assets")).unwrap();
        fs::write(
            root.join("note.md"),
            "![x](assets/old.png)\n<img src=\"assets/old.png\">",
        )
        .unwrap();
        fs::write(root.join("guide.md"), "No image reference here.").unwrap();
        fs::write(root.join("assets/old.png"), b"image-bytes").unwrap();
        let updates = vec![
            super::WorkspaceMarkdownUpdate {
                path: root.join("note.md").to_string_lossy().to_string(),
                original_content: "![x](assets/old.png)\n<img src=\"assets/old.png\">".into(),
                updated_content: "![x](assets/new.png)\n<img src=\"assets/new.png\">".into(),
                skipped_references: 0,
            },
            super::WorkspaceMarkdownUpdate {
                path: root.join("guide.md").to_string_lossy().to_string(),
                original_content: "No image reference here.".into(),
                updated_content: "No image reference here.".into(),
                skipped_references: 0,
            },
        ];

        let result = super::execute_image_rename_sync(
            root.to_str().unwrap(),
            root.join("assets/old.png").to_str().unwrap(),
            "new.png",
            updates,
        )
        .unwrap();

        assert_eq!(result.updated_document_count, 1);
        assert_eq!(
            fs::read_to_string(root.join("note.md")).unwrap(),
            "![x](assets/new.png)\n<img src=\"assets/new.png\">"
        );
        assert_eq!(
            fs::read_to_string(root.join("guide.md")).unwrap(),
            "No image reference here."
        );
        assert_eq!(
            fs::read(root.join("assets/new.png")).unwrap(),
            b"image-bytes"
        );
        assert!(!root.join("assets/old.png").exists());
        assert!(
            super::inspect_image_rename_transactions_sync(root.to_str().unwrap())
                .unwrap()
                .is_empty()
        );
        fs::remove_dir_all(root).unwrap();
    }
}
