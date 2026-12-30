use crate::platform::{fold_path_case, portable_path};
use crate::workspace_image_assets::{
    DOCUMENT_EXTENSIONS, IGNORED_DIRS, MAX_DEPTH, MAX_DOCUMENT_BYTES, copy_synced_new_file,
    ensure_no_pending_image_rename_transactions, has_extension, is_regular_file,
    replace_from_staged_preserving_stage, restore_backup_file, unique_sibling_path,
    write_synced_new_file,
};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::UNIX_EPOCH;

const JOURNAL_DIR_NAME: &str = ".markdown-studio-document-moves";
const JOURNAL_VERSION: u32 = 1;
const JOURNAL_KIND: &str = "document-move";

static TRANSACTION_SEQUENCE: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentMovePreflightResult {
    pub source_path: String,
    pub target_path: String,
    pub source_is_dir: bool,
    pub moved_entry_count: usize,
    pub changed_document_count: usize,
    pub total_edits: usize,
    pub changed_document_paths: Vec<String>,
    pub created_directories: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceDocumentMoveResult {
    pub transaction_id: String,
    pub source_path: String,
    pub target_path: String,
    pub moved_entry_count: usize,
    pub updated_document_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentMoveRecoveryItem {
    pub transaction_id: String,
    pub phase: String,
    pub document_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct JournalMovedFile {
    source_path: String,
    backup_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct JournalDocument {
    path: String,
    staged_path: String,
    backup_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct DocumentMoveJournal {
    version: u32,
    kind: String,
    transaction_id: String,
    phase: String,
    source_path: String,
    target_path: String,
    source_is_dir: bool,
    target_moved: bool,
    created_directories: Vec<String>,
    moved_files: Vec<JournalMovedFile>,
    documents: Vec<JournalDocument>,
    updated_document_count: usize,
}

#[derive(Debug, Clone)]
struct MovedFileMapping {
    old_key: String,
    new_path: String,
}

#[derive(Debug, Clone)]
struct MovePlan {
    source: PathBuf,
    target: PathBuf,
    source_is_dir: bool,
    moved_files: Vec<(PathBuf, PathBuf)>,
    file_mappings: Vec<MovedFileMapping>,
    dir_mappings: Vec<MovedFileMapping>,
    created_directories: Vec<String>,
    document_updates: Vec<DocumentUpdate>,
    total_edits: usize,
}

#[derive(Debug, Clone)]
struct DocumentUpdate {
    path: PathBuf,
    updated: String,
    edits: usize,
}

fn normalize_key(path: &str) -> String {
    let mut value = portable_path(Path::new(path)).replace('\\', "/");
    if let Some(rest) = value.strip_prefix("//?/UNC/") {
        value = format!("//{}", rest);
    } else if let Some(rest) = value.strip_prefix("//?/") {
        value = rest.to_string();
    }
    let drive = if value.len() >= 2
        && value.as_bytes()[1] == b':'
        && value.as_bytes()[0].is_ascii_alphabetic()
    {
        let letter = value[..1].to_ascii_lowercase();
        value = value[2..].to_string();
        letter
    } else {
        String::new()
    };
    let absolute = !drive.is_empty() || value.starts_with('/');
    let mut segments: Vec<String> = Vec::new();
    for part in value.split('/') {
        if part.is_empty() || part == "." {
            continue;
        }
        if part == ".." {
            if !segments.is_empty() && segments.last().is_some_and(|last| last != "..") {
                segments.pop();
            } else if !absolute {
                segments.push("..".to_string());
            }
            continue;
        }
        segments.push(part.to_string());
    }
    let mut result = String::new();
    if !drive.is_empty() {
        result.push_str(&drive);
        result.push(':');
    }
    if absolute {
        result.push('/');
    }
    result.push_str(&segments.join("/"));
    fold_path_case(result)
}

fn key_of(path: &Path) -> String {
    normalize_key(&path.to_string_lossy())
}

fn encode_uri_segment(segment: &str) -> String {
    let mut result = String::with_capacity(segment.len());
    for byte in segment.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            result.push(byte as char);
        } else {
            result.push_str(&format!("%{:02X}", byte));
        }
    }
    result
}

fn portable_segments(path: &str) -> Vec<String> {
    let text = portable_path(Path::new(path)).replace('\\', "/");
    let normalized = if let Some(rest) = text.strip_prefix("//?/UNC/") {
        format!("//{}", rest)
    } else if let Some(rest) = text.strip_prefix("//?/") {
        rest.to_string()
    } else {
        text
    };
    normalized
        .split('/')
        .filter(|part| !part.is_empty() && *part != ".")
        .map(|part| part.to_string())
        .collect()
}

fn same_path_segment(left: &str, right: &str) -> bool {
    if cfg!(windows) {
        left.eq_ignore_ascii_case(right)
    } else {
        left == right
    }
}

fn relative_reference(from_directory: &str, target_path: &str) -> String {
    let from_segments = portable_segments(from_directory);
    let to_segments = portable_segments(target_path);
    if from_segments.len() >= 2
        && to_segments.len() >= 2
        && from_segments[0].ends_with(':')
        && to_segments[0].ends_with(':')
        && !same_path_segment(&from_segments[0], &to_segments[0])
    {
        return to_segments
            .iter()
            .map(|part| {
                if part.ends_with(':') {
                    part.clone()
                } else {
                    encode_uri_segment(part)
                }
            })
            .collect::<Vec<_>>()
            .join("/");
    }
    let mut common = 0;
    while common < from_segments.len()
        && common < to_segments.len()
        && same_path_segment(&from_segments[common], &to_segments[common])
    {
        common += 1;
    }
    let mut parts: Vec<String> = Vec::new();
    for _ in common..from_segments.len() {
        parts.push("..".to_string());
    }
    for segment in &to_segments[common..] {
        parts.push(if segment.ends_with(':') {
            segment.clone()
        } else {
            encode_uri_segment(segment)
        });
    }
    parts.join("/")
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut decoded: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let Ok(byte) = u8::from_str_radix(&value[index + 1..index + 3], 16) {
                decoded.push(byte);
                index += 3;
                continue;
            }
        }
        decoded.push(bytes[index]);
        index += 1;
    }
    String::from_utf8(decoded).unwrap_or_else(|_| value.to_string())
}

fn is_external_destination(value: &str) -> bool {
    let trimmed = value.trim();
    let looks_like_protocol = trimmed.len() > 2
        && trimmed.as_bytes()[0].is_ascii_alphabetic()
        && trimmed[1..].find(':').is_some_and(|colon| {
            colon > 0
                && trimmed[1..1 + colon].bytes().all(|byte| {
                    byte.is_ascii_alphanumeric() || byte == b'+' || byte == b'-' || byte == b'.'
                })
        });
    looks_like_protocol
        && !(trimmed.len() >= 3
            && trimmed.as_bytes()[0].is_ascii_alphabetic()
            && trimmed.as_bytes()[1] == b':'
            && matches!(trimmed.as_bytes()[2], b'\\' | b'/'))
}

fn is_absolute_destination(value: &str) -> bool {
    let normalized = value.trim().replace('\\', "/");
    normalized.starts_with('/')
        || (normalized.len() >= 3
            && normalized.as_bytes()[0].is_ascii_alphabetic()
            && normalized.as_bytes()[1] == b':'
            && normalized.as_bytes()[2] == b'/')
}

fn split_destination(raw: &str) -> (String, String, bool) {
    let trimmed = raw.trim();
    let wrapped = trimmed.starts_with('<') && trimmed.ends_with('>') && trimmed.len() >= 2;
    let without_wrapper = if wrapped {
        &trimmed[1..trimmed.len() - 1]
    } else {
        trimmed
    };
    let (path, anchor) = match without_wrapper.find('#') {
        Some(index) => (
            without_wrapper[..index].to_string(),
            without_wrapper[index..].to_string(),
        ),
        None => (without_wrapper.to_string(), String::new()),
    };
    (path, anchor, wrapped)
}

fn resolve_relative_key(destination_path: &str, document_directory: &str) -> String {
    let decoded = percent_decode(destination_path.trim());
    normalize_key(&format!("{}/{}", document_directory, decoded))
}

fn map_directory_key(key: &str, mappings: &[MovedFileMapping]) -> Option<String> {
    let mut best: Option<&MovedFileMapping> = None;
    for mapping in mappings {
        let matches = key == mapping.old_key
            || key.starts_with(&format!("{}/", mapping.old_key))
            || key.starts_with(&format!("{}\\", mapping.old_key));
        if matches && best.is_none_or(|current| mapping.old_key.len() > current.old_key.len()) {
            best = Some(mapping);
        }
    }
    best.map(|mapping| {
        let original_key = normalize_key(&mapping.old_key);
        let suffix = &key[original_key.len()..];
        format!("{}{}", mapping.new_path.replace('\\', "/"), suffix)
    })
}

enum RewriteDecision {
    Unchanged,
    Updated(String),
    Unsupported,
}

fn rewrite_destination(raw: &str, document_directory: &str, plan: &MovePlan) -> RewriteDecision {
    let (destination_path, anchor, wrapped) = split_destination(raw);
    if destination_path.is_empty()
        || is_external_destination(&destination_path)
        || is_absolute_destination(&destination_path)
    {
        return RewriteDecision::Unchanged;
    }
    let resolved = resolve_relative_key(&destination_path, document_directory);
    let current_document_directory = normalize_key(document_directory);
    let new_document_directory = map_directory_key(&current_document_directory, &plan.dir_mappings)
        .unwrap_or_else(|| current_document_directory.clone());
    let document_moved = new_document_directory != current_document_directory;
    let mut exact_match: Option<(&MovedFileMapping, bool)> = None;
    for mapping in &plan.file_mappings {
        if mapping.old_key == resolved {
            exact_match = Some((mapping, false));
            break;
        }
    }
    if exact_match.is_none() && !has_extension(Path::new(&destination_path), DOCUMENT_EXTENSIONS) {
        for mapping in &plan.file_mappings {
            if mapping.old_key == format!("{}.md", resolved) {
                exact_match = Some((mapping, true));
                break;
            }
        }
    }
    let (new_target, inferred) = match exact_match {
        Some((mapping, inferred)) => (mapping.new_path.clone(), inferred),
        None => match map_directory_key(&resolved, &plan.dir_mappings) {
            Some(new_target) => (new_target, false),
            None if document_moved => (resolved.clone(), false),
            None => return RewriteDecision::Unchanged,
        },
    };

    if destination_path.contains(' ') && !wrapped {
        return RewriteDecision::Unsupported;
    }
    if destination_path.contains('\\') && !destination_path.contains('/') {
        // Backslash destinations are rewritten with forward slashes only when
        // the original spelling can be reconstructed unambiguously.
        return RewriteDecision::Unsupported;
    }

    let mut replacement = relative_reference(&new_document_directory, &new_target);
    if inferred {
        replacement = replacement
            .rsplit_once('/')
            .map(|(dir, name)| {
                let stripped = name.rsplit_once('.').map(|(stem, _)| stem).unwrap_or(name);
                format!("{}/{}", dir, stripped)
            })
            .unwrap_or_else(|| {
                replacement
                    .rsplit_once('.')
                    .map(|(stem, _)| stem.to_string())
                    .unwrap_or(replacement)
            });
    }
    if wrapped {
        RewriteDecision::Updated(format!("<{}{}>", replacement, anchor))
    } else {
        RewriteDecision::Updated(format!("{}{}", replacement, anchor))
    }
}

fn rewrite_markdown(
    markdown: &str,
    document_path: &Path,
    plan: &MovePlan,
) -> Result<DocumentUpdate, String> {
    let document_directory = document_path
        .parent()
        .map(|dir| dir.to_string_lossy().to_string())
        .unwrap_or_default();
    let mut updated = markdown.to_string();
    let mut edits = 0usize;
    let mut unsupported = false;

    {
        let html = Regex::new(
            r#"(?i)(<(?:img|a)\b[^>]*?\b(?:src|href)\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>]+))"#,
        )
        .map_err(|error| error.to_string())?;
        updated = html
            .replace_all(&updated, |caps: &regex::Captures| {
                let prefix = caps.get(1).map(|m| m.as_str()).unwrap_or_default();
                let value = caps.get(2).or_else(|| caps.get(3)).or_else(|| caps.get(4));
                let Some(value) = value else {
                    return prefix.to_string();
                };
                match rewrite_destination(value.as_str(), &document_directory, plan) {
                    RewriteDecision::Unchanged => caps.get(0).unwrap().as_str().to_string(),
                    RewriteDecision::Updated(replacement) => {
                        edits += 1;
                        format!("{}\"{}\"", prefix, replacement)
                    }
                    RewriteDecision::Unsupported => {
                        unsupported = true;
                        caps.get(0).unwrap().as_str().to_string()
                    }
                }
            })
            .into_owned();
    }

    {
        let inline = Regex::new(r"(?P<prefix>!?\[[^\]\n]*\])\((?P<dest>[^)\n]*)\)")
            .map_err(|error| error.to_string())?;
        updated = inline
            .replace_all(&updated, |caps: &regex::Captures| {
                let prefix = caps.name("prefix").map(|m| m.as_str()).unwrap_or_default();
                let dest = caps.name("dest").map(|m| m.as_str()).unwrap_or_default();
                match rewrite_destination(dest, &document_directory, plan) {
                    RewriteDecision::Unchanged => caps.get(0).unwrap().as_str().to_string(),
                    RewriteDecision::Updated(replacement) => {
                        edits += 1;
                        format!("{}({})", prefix, replacement)
                    }
                    RewriteDecision::Unsupported => {
                        unsupported = true;
                        caps.get(0).unwrap().as_str().to_string()
                    }
                }
            })
            .into_owned();
    }

    {
        let definitions = Regex::new(
            r"(?m)^(?P<prefix>[ \t]{0,3}\[[^\]\n]+\]:[ \t]+)(?P<dest><[^>\n]+>|[^\s\n]+)",
        )
        .map_err(|error| error.to_string())?;
        updated = definitions
            .replace_all(&updated, |caps: &regex::Captures| {
                let prefix = caps.name("prefix").map(|m| m.as_str()).unwrap_or_default();
                let dest = caps.name("dest").map(|m| m.as_str()).unwrap_or_default();
                match rewrite_destination(dest, &document_directory, plan) {
                    RewriteDecision::Unchanged => caps.get(0).unwrap().as_str().to_string(),
                    RewriteDecision::Updated(replacement) => {
                        edits += 1;
                        format!("{}{}", prefix, replacement)
                    }
                    RewriteDecision::Unsupported => {
                        unsupported = true;
                        caps.get(0).unwrap().as_str().to_string()
                    }
                }
            })
            .into_owned();
    }

    if unsupported {
        return Err(format!(
            "文档包含无法安全重写的链接，已中止移动：{}",
            portable_path(document_path)
        ));
    }
    Ok(DocumentUpdate {
        path: document_path.to_path_buf(),
        updated,
        edits,
    })
}

fn collect_workspace_files(
    root: &Path,
    current: &Path,
    depth: usize,
    files: &mut Vec<PathBuf>,
) -> Result<(), String> {
    if depth > MAX_DEPTH {
        return Ok(());
    }
    for entry in
        fs::read_dir(current).map_err(|error| format!("读取工作空间条目失败: {}", error))?
    {
        let entry = entry.map_err(|error| format!("读取工作空间条目失败: {}", error))?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let kind = entry
            .file_type()
            .map_err(|error| format!("读取文件类型失败: {}", error))?;
        if kind.is_symlink() || name.starts_with('.') || IGNORED_DIRS.contains(&name.as_str()) {
            continue;
        }
        if kind.is_dir() {
            collect_workspace_files(root, &path, depth + 1, files)?;
        } else if kind.is_file() {
            files.push(path);
        }
    }
    let _ = root;
    Ok(())
}

fn canonical_target_path(target: &Path) -> Result<PathBuf, String> {
    let parent = target
        .parent()
        .ok_or_else(|| "目标路径缺少父目录".to_string())?
        .canonicalize()
        .map_err(|error| format!("目标目录不存在或无法访问: {}", error))?;
    let name = target
        .file_name()
        .ok_or_else(|| "目标名称无效".to_string())?;
    Ok(parent.join(name))
}

fn validate_move_endpoints(
    root: &Path,
    source: &Path,
    target: &Path,
) -> Result<(bool, PathBuf, PathBuf), String> {
    let source = source
        .canonicalize()
        .map_err(|error| format!("无法访问源路径: {}", error))?;
    if source == root {
        return Err("不能移动工作空间根目录本身".into());
    }
    if !source.starts_with(root) {
        return Err("源路径不在当前工作空间内".into());
    }
    let metadata =
        fs::symlink_metadata(&source).map_err(|error| format!("读取源路径失败: {}", error))?;
    if metadata.file_type().is_symlink() {
        return Err("不支持移动符号链接".into());
    }
    let source_is_dir = metadata.file_type().is_dir();
    let target = canonical_target_path(target)?;
    let target_parent = target
        .parent()
        .ok_or_else(|| "目标路径缺少父目录".to_string())?;
    if !target_parent.starts_with(root) {
        return Err("目标路径不在当前工作空间内".into());
    }
    let source_key = key_of(&source);
    let target_key = key_of(&target);
    if source_key == target_key {
        return Err("源路径与目标路径相同".into());
    }
    if source_is_dir
        && (target_key == source_key
            || target_key.starts_with(&format!("{}/", source_key))
            || target_key.starts_with(&format!("{}\\", source_key)))
    {
        return Err("不能将文件夹移动到自身或其子目录中".into());
    }
    let target_name = target
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "目标名称无效".to_string())?;
    for entry in
        fs::read_dir(target_parent).map_err(|error| format!("读取目标目录失败: {}", error))?
    {
        let entry = entry.map_err(|error| format!("读取目标目录条目失败: {}", error))?;
        let existing = entry.file_name().to_string_lossy().to_string();
        let equal = if cfg!(windows) {
            existing.eq_ignore_ascii_case(target_name)
        } else {
            existing == target_name
        };
        if equal {
            return Err(format!("目标路径已存在同名项目: {}", target_name));
        }
    }
    Ok((source_is_dir, source, target))
}

fn build_move_plan(root: &Path, source: &Path, target: &Path) -> Result<MovePlan, String> {
    let (source_is_dir, source, target) = validate_move_endpoints(root, source, target)?;
    let mut moved_files = Vec::new();
    let mut file_mappings = Vec::new();
    let mut dir_mappings = Vec::new();
    if source_is_dir {
        let mut files = Vec::new();
        collect_workspace_files(root, &source, 0, &mut files)?;
        files.sort();
        for file in files {
            let relative = file
                .strip_prefix(&source)
                .map_err(|_| "解析移动文件相对路径失败".to_string())?;
            let destination = target.join(relative);
            file_mappings.push(MovedFileMapping {
                old_key: key_of(&file),
                new_path: portable_path(&destination),
            });
            moved_files.push((file, destination));
        }
        dir_mappings.push(MovedFileMapping {
            old_key: key_of(&source),
            new_path: portable_path(&target),
        });
    } else {
        file_mappings.push(MovedFileMapping {
            old_key: key_of(&source),
            new_path: portable_path(&target),
        });
        moved_files.push((source.clone(), target.clone()));
    }
    file_mappings.sort_by(|left, right| right.old_key.len().cmp(&left.old_key.len()));

    let mut workspace_files = Vec::new();
    collect_workspace_files(root, root, 0, &mut workspace_files)?;
    workspace_files.sort();
    let mut document_updates = Vec::new();
    let mut total_edits = 0usize;
    for file in workspace_files {
        if !has_extension(&file, DOCUMENT_EXTENSIONS) {
            continue;
        }
        let metadata =
            fs::metadata(&file).map_err(|error| format!("读取文档元信息失败: {}", error))?;
        if metadata.len() > MAX_DOCUMENT_BYTES {
            return Err(format!(
                "工作空间存在超过 5 MiB 的文档，引用扫描不完整，已阻止移动：{}",
                portable_path(&file)
            ));
        }
        let content = fs::read_to_string(&file)
            .map_err(|error| format!("读取文档内容失败 ({}): {}", portable_path(&file), error))?;
        let update = rewrite_markdown(
            &content,
            &file,
            &MovePlan {
                source: source.clone(),
                target: target.clone(),
                source_is_dir,
                moved_files: moved_files.clone(),
                file_mappings: file_mappings.clone(),
                dir_mappings: dir_mappings.clone(),
                created_directories: Vec::new(),
                document_updates: Vec::new(),
                total_edits: 0,
            },
        )?;
        if update.edits > 0 {
            total_edits += update.edits;
            document_updates.push(update);
        }
    }
    let created_directories = if source_is_dir {
        vec![portable_path(&target)]
    } else {
        Vec::new()
    };
    Ok(MovePlan {
        source,
        target,
        source_is_dir,
        moved_files,
        file_mappings,
        dir_mappings,
        created_directories,
        document_updates,
        total_edits,
    })
}

fn preflight_document_move_sync(
    root_path: &str,
    source_path: &str,
    target_path: &str,
) -> Result<DocumentMovePreflightResult, String> {
    ensure_no_pending_image_rename_transactions(root_path)?;
    let root = Path::new(root_path)
        .canonicalize()
        .map_err(|error| format!("无法访问工作空间: {}", error))?;
    let plan = build_move_plan(&root, Path::new(source_path), Path::new(target_path))?;
    Ok(DocumentMovePreflightResult {
        source_path: portable_path(&plan.source),
        target_path: portable_path(&plan.target),
        source_is_dir: plan.source_is_dir,
        moved_entry_count: plan.moved_files.len(),
        changed_document_count: plan.document_updates.len(),
        total_edits: plan.total_edits,
        changed_document_paths: plan
            .document_updates
            .iter()
            .map(|item| portable_path(&item.path))
            .collect(),
        created_directories: plan.created_directories.clone(),
    })
}

fn make_transaction_id() -> String {
    let sequence = TRANSACTION_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    format!(
        "docmove-{}-{}-{}",
        std::process::id(),
        sequence,
        std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    )
}

fn journal_dir(root: &Path) -> PathBuf {
    root.join(JOURNAL_DIR_NAME)
}

fn persist_journal(journal_path: &Path, journal: &DocumentMoveJournal) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(journal)
        .map_err(|error| format!("序列化事务日志失败: {}", error))?;
    let temp = journal_path.with_extension("json.tmp");
    if temp.exists() {
        fs::remove_file(&temp).map_err(|error| format!("清理旧事务临时日志失败: {}", error))?;
    }
    write_synced_new_file(&temp, &bytes)?;
    crate::platform::replace_file(&temp, journal_path).map_err(|error| {
        let _ = fs::remove_file(&temp);
        format!("写入事务日志失败: {}", error)
    })
}

fn cleanup_journal(root: &Path, journal: &DocumentMoveJournal) -> Result<(), String> {
    for document in &journal.documents {
        let staged = Path::new(&document.staged_path);
        if staged.exists() {
            let _ = fs::remove_file(staged);
        }
    }
    let journal_path = journal_dir(root).join(format!("{}.json", journal.transaction_id));
    let _ = fs::remove_file(&journal_path);
    let _ = fs::remove_dir_all(journal_dir(root).join(&journal.transaction_id));
    Ok(())
}

fn rollback_document_move(
    root: &Path,
    journal: &mut DocumentMoveJournal,
    journal_path: &Path,
) -> Result<(), String> {
    journal.phase = "rolling-back".into();
    persist_journal(journal_path, journal)?;
    let source = PathBuf::from(&journal.source_path);
    let target = PathBuf::from(&journal.target_path);

    for document in journal.documents.iter().rev() {
        restore_backup_file(
            Path::new(&document.path),
            Path::new(&document.backup_path),
            &journal.transaction_id,
        )?;
    }
    if journal.target_moved && target.exists() {
        if let Some(parent) = source.parent() {
            fs::create_dir_all(parent).map_err(|error| format!("恢复源目录失败: {}", error))?;
        }
        fs::rename(&target, &source).map_err(|error| format!("恢复源路径失败: {}", error))?;
    }
    journal.phase = "rolled-back".into();
    persist_journal(journal_path, journal)?;
    cleanup_journal(root, journal)?;
    Ok(())
}

fn execute_document_move_sync(
    root_path: &str,
    source_path: &str,
    target_path: &str,
) -> Result<WorkspaceDocumentMoveResult, String> {
    ensure_no_pending_image_rename_transactions(root_path)?;
    let root = Path::new(root_path)
        .canonicalize()
        .map_err(|error| format!("无法访问工作空间: {}", error))?;
    let pending = inspect_document_move_transactions_sync(root_path)?;
    if !pending.is_empty() {
        return Err(format!(
            "工作空间存在未完成的文档移动事务，请先执行恢复：{}",
            pending
                .iter()
                .map(|item| item.transaction_id.as_str())
                .collect::<Vec<_>>()
                .join("、")
        ));
    }
    let plan = build_move_plan(&root, Path::new(source_path), Path::new(target_path))?;
    let transaction_id = make_transaction_id();
    let transactions_dir = journal_dir(&root);
    fs::create_dir_all(&transactions_dir)
        .map_err(|error| format!("创建事务目录失败: {}", error))?;
    let backup_dir = transactions_dir.join(&transaction_id);
    fs::create_dir_all(&backup_dir).map_err(|error| format!("创建事务备份目录失败: {}", error))?;
    let journal_path = transactions_dir.join(format!("{}.json", transaction_id));

    let mut journal = DocumentMoveJournal {
        version: JOURNAL_VERSION,
        kind: JOURNAL_KIND.to_string(),
        transaction_id: transaction_id.clone(),
        phase: "preparing".into(),
        source_path: portable_path(&plan.source),
        target_path: portable_path(&plan.target),
        source_is_dir: plan.source_is_dir,
        target_moved: false,
        created_directories: plan.created_directories.clone(),
        moved_files: Vec::new(),
        documents: Vec::new(),
        updated_document_count: 0,
    };
    persist_journal(&journal_path, &journal)?;

    let mut artifacts: Vec<PathBuf> = Vec::new();
    let prepare_result = (|| -> Result<(), String> {
        for (index, (source, _target)) in plan.moved_files.iter().enumerate() {
            let backup = backup_dir.join(format!("moved-{}.bak", index));
            copy_synced_new_file(source, &backup)?;
            artifacts.push(backup.clone());
            journal.moved_files.push(JournalMovedFile {
                source_path: portable_path(source),
                backup_path: portable_path(&backup),
            });
        }
        for (index, update) in plan.document_updates.iter().enumerate() {
            let backup = backup_dir.join(format!("doc-{}.bak", index));
            copy_synced_new_file(&update.path, &backup)?;
            let staged = unique_sibling_path(&update.path, &transaction_id, "ms-staged")?;
            write_synced_new_file(&staged, update.updated.as_bytes())?;
            artifacts.push(backup.clone());
            artifacts.push(staged.clone());
            journal.documents.push(JournalDocument {
                path: portable_path(&update.path),
                staged_path: portable_path(&staged),
                backup_path: portable_path(&backup),
            });
        }
        journal.updated_document_count = journal.documents.len();
        journal.phase = "prepared".into();
        persist_journal(&journal_path, &journal)
    })();

    if let Err(error) = prepare_result {
        for artifact in artifacts.iter().rev() {
            let _ = fs::remove_file(artifact);
        }
        let _ = fs::remove_file(&journal_path);
        let _ = fs::remove_dir_all(&backup_dir);
        return Err(format!("准备文件移动事务失败: {}", error));
    }

    let commit_result = (|| -> Result<(), String> {
        journal.phase = "committing".into();
        persist_journal(&journal_path, &journal)?;
        for document in &journal.documents {
            replace_from_staged_preserving_stage(
                Path::new(&document.staged_path),
                Path::new(&document.path),
                &transaction_id,
            )?;
        }
        if let Some(parent) = plan.target.parent() {
            fs::create_dir_all(parent).map_err(|error| format!("创建目标父目录失败: {}", error))?;
        }
        fs::rename(&plan.source, &plan.target)
            .map_err(|error| format!("移动文件或文件夹失败: {}", error))?;
        journal.target_moved = true;
        journal.phase = "committed".into();
        persist_journal(&journal_path, &journal)?;
        cleanup_journal(&root, &journal)?;
        Ok(())
    })();

    if let Err(error) = commit_result {
        let rollback_error = rollback_document_move(&root, &mut journal, &journal_path);
        return Err(match rollback_error {
            Ok(()) => format!("移动失败并已回滚到原状态: {}", error),
            Err(rollback_error) => format!(
                "移动失败 ({})，且自动回滚未完全完成 ({}); 请重启应用后执行事务恢复",
                error, rollback_error
            ),
        });
    }

    Ok(WorkspaceDocumentMoveResult {
        transaction_id,
        source_path: portable_path(&plan.source),
        target_path: portable_path(&plan.target),
        moved_entry_count: plan.moved_files.len(),
        updated_document_count: journal.updated_document_count,
    })
}

fn validate_journal(
    root: &Path,
    transactions_dir: &Path,
    journal_path: &Path,
    journal: &DocumentMoveJournal,
) -> Result<(), String> {
    let valid_phase = matches!(
        journal.phase.as_str(),
        "preparing" | "prepared" | "committing" | "committed" | "rolling-back" | "rolled-back"
    );
    if journal.version != JOURNAL_VERSION
        || journal.kind != JOURNAL_KIND
        || !valid_phase
        || journal.transaction_id.is_empty()
        || !journal
            .transaction_id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-')
        || journal_path.file_name().and_then(|name| name.to_str())
            != Some(format!("{}.json", journal.transaction_id).as_str())
        || journal_path.parent() != Some(transactions_dir)
        || !is_regular_file(journal_path)?
    {
        return Err("文档移动事务日志版本、编号或阶段无效，已保留恢复材料".into());
    }
    let root_key = key_of(root);
    let source_key = normalize_key(&journal.source_path);
    let target_key = normalize_key(&journal.target_path);
    let prefix = format!("{}/", root_key);
    if !source_key.starts_with(&prefix)
        || !target_key.starts_with(&prefix)
        || source_key == target_key
        || source_key == root_key
    {
        return Err("文档移动事务路径越出工作空间，已保留恢复材料".into());
    }
    let backup_root = normalize_key(
        &transactions_dir
            .join(&journal.transaction_id)
            .to_string_lossy()
            .to_string(),
    );
    for item in &journal.moved_files {
        if !normalize_key(&item.backup_path).starts_with(&format!("{}/", backup_root)) {
            return Err("文档移动事务备份路径异常，已保留恢复材料".into());
        }
    }
    for document in &journal.documents {
        if !normalize_key(&document.path).starts_with(&prefix)
            || !normalize_key(&document.backup_path).starts_with(&format!("{}/", backup_root))
        {
            return Err("文档移动事务文档路径异常，已保留恢复材料".into());
        }
    }
    Ok(())
}

fn inspect_document_move_transactions_sync(
    root_path: &str,
) -> Result<Vec<DocumentMoveRecoveryItem>, String> {
    let root = Path::new(root_path)
        .canonicalize()
        .map_err(|error| format!("无法访问工作空间: {}", error))?;
    let transactions_dir = journal_dir(&root);
    let metadata = match fs::symlink_metadata(&transactions_dir) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(format!("读取事务目录失败: {}", error)),
    };
    if metadata.file_type().is_symlink() || !metadata.is_dir() {
        return Err("文档移动事务目录不是普通目录".into());
    }
    let mut items = Vec::new();
    for entry in
        fs::read_dir(&transactions_dir).map_err(|error| format!("读取事务目录失败: {}", error))?
    {
        let entry = entry.map_err(|error| format!("读取事务目录条目失败: {}", error))?;
        let path = entry.path();
        if path.extension().and_then(|value| value.to_str()) != Some("json") {
            continue;
        }
        let bytes = fs::read(&path).map_err(|error| format!("读取事务日志失败: {}", error))?;
        let journal: DocumentMoveJournal = serde_json::from_slice(&bytes)
            .map_err(|error| format!("文档移动事务日志损坏 ({}): {}", path.display(), error))?;
        validate_journal(&root, &transactions_dir, &path, &journal)?;
        items.push(DocumentMoveRecoveryItem {
            transaction_id: journal.transaction_id,
            phase: journal.phase,
            document_count: journal.documents.len(),
        });
    }
    items.sort_by(|left, right| left.transaction_id.cmp(&right.transaction_id));
    Ok(items)
}

fn recover_one_document_move(
    root: &Path,
    journal_path: &Path,
) -> Result<DocumentMoveRecoveryItem, String> {
    let bytes = fs::read(journal_path).map_err(|error| format!("读取事务日志失败: {}", error))?;
    let mut journal: DocumentMoveJournal = serde_json::from_slice(&bytes)
        .map_err(|error| format!("文档移动事务日志损坏: {}", error))?;
    validate_journal(root, &journal_dir(root), journal_path, &journal)?;
    if matches!(journal.phase.as_str(), "committed" | "rolled-back") {
        cleanup_journal(root, &journal)?;
        return Ok(DocumentMoveRecoveryItem {
            transaction_id: journal.transaction_id,
            phase: "cleanup-completed".into(),
            document_count: journal.documents.len(),
        });
    }
    if journal.phase == "preparing" {
        let source = PathBuf::from(&journal.source_path);
        let target = PathBuf::from(&journal.target_path);
        if !source.exists() || target.exists() {
            return Err("准备阶段检测到源路径缺失或目标已存在，拒绝自动清理".into());
        }
        cleanup_journal(root, &journal)?;
        return Ok(DocumentMoveRecoveryItem {
            transaction_id: journal.transaction_id,
            phase: "prepare-cleaned".into(),
            document_count: journal.documents.len(),
        });
    }
    for document in &journal.documents {
        let backup = fs::read(&document.backup_path)
            .map_err(|error| format!("文档恢复备份不可用: {}", error))?;
        let staged = fs::read(&document.staged_path)
            .map_err(|error| format!("文档 staging 文件不可用: {}", error))?;
        let current_path = Path::new(&document.path);
        if !is_regular_file(current_path)? {
            return Err(format!("原文档缺失，拒绝自动恢复: {}", document.path));
        }
        let current = fs::read(current_path).map_err(|error| error.to_string())?;
        if current != backup && current != staged {
            return Err(format!(
                "文档出现事务之外的修改，拒绝覆盖: {}",
                document.path
            ));
        }
    }
    let source = PathBuf::from(&journal.source_path);
    let target = PathBuf::from(&journal.target_path);
    if journal.target_moved && target.exists() && source.exists() {
        return Err("目标与源路径同时存在，拒绝自动恢复以避免覆盖".into());
    }
    rollback_document_move(root, &mut journal, journal_path)?;
    Ok(DocumentMoveRecoveryItem {
        transaction_id: journal.transaction_id,
        phase: "recovered-to-original".into(),
        document_count: journal.documents.len(),
    })
}

fn recover_document_move_transactions_sync(
    root_path: &str,
) -> Result<Vec<DocumentMoveRecoveryItem>, String> {
    let root = Path::new(root_path)
        .canonicalize()
        .map_err(|error| format!("无法访问工作空间: {}", error))?;
    let pending = inspect_document_move_transactions_sync(root_path)?;
    let mut recovered = Vec::new();
    for item in pending {
        let journal_path = journal_dir(&root).join(format!("{}.json", item.transaction_id));
        recovered.push(recover_one_document_move(&root, &journal_path)?);
    }
    Ok(recovered)
}

#[tauri::command]
pub async fn preflight_workspace_document_move(
    root_path: String,
    source_path: String,
    target_path: String,
) -> Result<DocumentMovePreflightResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        preflight_document_move_sync(&root_path, &source_path, &target_path)
    })
    .await
    .map_err(|error| format!("移动预检任务失败: {}", error))?
}

#[tauri::command]
pub async fn execute_workspace_document_move(
    root_path: String,
    source_path: String,
    target_path: String,
) -> Result<WorkspaceDocumentMoveResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        execute_document_move_sync(&root_path, &source_path, &target_path)
    })
    .await
    .map_err(|error| format!("移动事务任务失败: {}", error))?
}

#[tauri::command]
pub async fn inspect_workspace_document_move_transactions(
    root_path: String,
) -> Result<Vec<DocumentMoveRecoveryItem>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        inspect_document_move_transactions_sync(&root_path)
    })
    .await
    .map_err(|error| format!("检查文档移动事务失败: {}", error))?
}

#[tauri::command]
pub async fn recover_workspace_document_move_transactions(
    root_path: String,
) -> Result<Vec<DocumentMoveRecoveryItem>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        recover_document_move_transactions_sync(&root_path)
    })
    .await
    .map_err(|error| format!("恢复文档移动事务失败: {}", error))?
}

#[cfg(test)]
mod tests {
    use super::{
        DocumentUpdate, MovePlan, MovedFileMapping, encode_uri_segment, execute_document_move_sync,
        inspect_document_move_transactions_sync, key_of, normalize_key, portable_path,
        preflight_document_move_sync, recover_document_move_transactions_sync, relative_reference,
        rewrite_markdown,
    };
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicU64, Ordering};

    static SEQUENCE: AtomicU64 = AtomicU64::new(0);

    fn temp() -> PathBuf {
        let path = std::env::temp_dir().join(format!(
            "ms-doc-move-{}-{}",
            std::process::id(),
            SEQUENCE.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&path).unwrap();
        path.canonicalize().unwrap()
    }

    fn test_plan(
        root: &Path,
        source: &Path,
        target: &Path,
        mappings: Vec<MovedFileMapping>,
        dir_mappings: Vec<MovedFileMapping>,
    ) -> MovePlan {
        let _ = root;
        MovePlan {
            source: source.to_path_buf(),
            target: target.to_path_buf(),
            source_is_dir: false,
            moved_files: vec![(source.to_path_buf(), target.to_path_buf())],
            file_mappings: mappings,
            dir_mappings,
            created_directories: Vec::new(),
            document_updates: Vec::new(),
            total_edits: 0,
        }
    }

    #[test]
    fn encodes_uri_segments_and_builds_relative_paths() {
        assert_eq!(
            encode_uri_segment("中文 名.md"),
            "%E4%B8%AD%E6%96%87%20%E5%90%8D.md"
        );
        assert_eq!(
            relative_reference("C:/docs/notes", "C:/docs/archive/guide.md"),
            "../archive/guide.md"
        );
        assert_eq!(
            relative_reference("C:/docs", "C:/docs/中文 名.md"),
            "%E4%B8%AD%E6%96%87%20%E5%90%8D.md"
        );
        assert_eq!(
            normalize_key("C:\\Docs\\..\\notes\\a.md"),
            key_of(Path::new("c:/notes/a.md"))
        );
    }

    #[test]
    fn rewrites_relative_links_images_definitions_html_and_preserves_anchors() {
        let root = temp();
        fs::create_dir_all(root.join("notes")).unwrap();
        let source = root.join("notes/old.md");
        let target = root.join("archive/new.md");
        let plan = test_plan(
            &root,
            &source,
            &target,
            vec![MovedFileMapping {
                old_key: key_of(&source),
                new_path: portable_path(&target),
            }],
            vec![],
        );
        let markdown = concat!(
            "# 测试\n\n",
            "[指南](old.md#section)\n\n",
            "![封面](<old.md>)\n\n",
            "[ref][doc]\n\n",
            "[doc]: old.md\n\n",
            "<a href=\"old.md\">链接</a>\n",
        );
        let update: DocumentUpdate = rewrite_markdown(markdown, &source, &plan).unwrap();
        assert_eq!(update.edits, 4);
        assert!(update.updated.contains("[指南](../archive/new.md#section)"));
        assert!(update.updated.contains("![封面](<../archive/new.md>)"));
        assert!(update.updated.contains("[doc]: ../archive/new.md"));
        assert!(
            update
                .updated
                .contains("<a href=\"../archive/new.md\">链接</a>")
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn moves_a_document_and_rewrites_references_from_other_documents() {
        let root = temp();
        fs::create_dir_all(root.join("notes")).unwrap();
        fs::create_dir_all(root.join("archive")).unwrap();
        let source = root.join("notes/old.md");
        let target = root.join("archive/new.md");
        fs::write(&source, "# 旧文档").unwrap();
        fs::write(root.join("index.md"), "[进入](notes/old.md#top)").unwrap();

        let preflight = preflight_document_move_sync(
            root.to_str().unwrap(),
            source.to_str().unwrap(),
            target.to_str().unwrap(),
        )
        .unwrap();
        assert_eq!(preflight.changed_document_count, 1);
        assert_eq!(preflight.total_edits, 1);

        let result = execute_document_move_sync(
            root.to_str().unwrap(),
            source.to_str().unwrap(),
            target.to_str().unwrap(),
        )
        .unwrap();
        assert_eq!(result.updated_document_count, 1);
        assert!(!source.exists());
        assert_eq!(fs::read_to_string(&target).unwrap(), "# 旧文档");
        assert_eq!(
            fs::read_to_string(root.join("index.md")).unwrap(),
            "[进入](archive/new.md#top)"
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn moves_a_directory_and_rewrites_external_and_internal_links() {
        let root = temp();
        fs::create_dir_all(root.join("notes/sub")).unwrap();
        fs::create_dir_all(root.join("archive")).unwrap();
        fs::create_dir_all(root.join("notes/assets")).unwrap();
        fs::write(
            root.join("notes/sub/a.md"),
            "[外部](../../outside.md)\n![图](../assets/pic.png)",
        )
        .unwrap();
        fs::write(root.join("notes/assets/pic.png"), b"png").unwrap();
        fs::write(root.join("outside.md"), "[进入](notes/sub/a.md)").unwrap();

        let result = execute_document_move_sync(
            root.to_str().unwrap(),
            root.join("notes").to_str().unwrap(),
            root.join("archive/moved-notes").to_str().unwrap(),
        )
        .unwrap();
        assert!(result.moved_entry_count >= 2);
        assert_eq!(
            fs::read_to_string(root.join("outside.md")).unwrap(),
            "[进入](archive/moved-notes/sub/a.md)"
        );
        assert_eq!(
            fs::read_to_string(root.join("archive/moved-notes/sub/a.md")).unwrap(),
            "[外部](../../../outside.md)\n![图](../assets/pic.png)"
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn canonicalizes_non_canonical_target_paths_before_rewriting() {
        let root = temp();
        fs::create_dir_all(root.join("notes")).unwrap();
        fs::create_dir_all(root.join("archive")).unwrap();
        let source = root.join("notes/old.md");
        let target = root.join("archive/../archive/new.md");
        fs::write(&source, "# 旧文档").unwrap();
        fs::write(root.join("index.md"), "[进入](notes/old.md)").unwrap();

        execute_document_move_sync(
            root.to_str().unwrap(),
            source.to_str().unwrap(),
            target.to_str().unwrap(),
        )
        .unwrap();
        assert!(!source.exists());
        assert_eq!(
            fs::read_to_string(root.join("archive/new.md")).unwrap(),
            "# 旧文档"
        );
        assert_eq!(
            fs::read_to_string(root.join("index.md")).unwrap(),
            "[进入](archive/new.md)"
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rejects_cycles_and_conflicts_without_changing_files() {
        let root = temp();
        fs::create_dir_all(root.join("folder/child")).unwrap();
        fs::write(root.join("folder/child/a.md"), "# a").unwrap();
        fs::write(root.join("target.md"), "# target").unwrap();

        let cycle = preflight_document_move_sync(
            root.to_str().unwrap(),
            root.join("folder").to_str().unwrap(),
            root.join("folder/child/inner").to_str().unwrap(),
        )
        .unwrap_err();
        assert!(cycle.contains("子目录"));

        let conflict = preflight_document_move_sync(
            root.to_str().unwrap(),
            root.join("folder/child/a.md").to_str().unwrap(),
            root.join("target.md").to_str().unwrap(),
        )
        .unwrap_err();
        assert!(conflict.contains("同名"));

        assert_eq!(
            fs::read_to_string(root.join("target.md")).unwrap(),
            "# target"
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rewrites_encoded_chinese_and_space_paths() {
        let root = temp();
        fs::create_dir_all(root.join("归档")).unwrap();
        let source = root.join("笔记 一.md");
        let target = root.join("归档/新建 文档.md");
        fs::write(&source, "# 笔记").unwrap();
        fs::write(root.join("index.md"), "[链接](<笔记 一.md#标题>)").unwrap();

        execute_document_move_sync(
            root.to_str().unwrap(),
            source.to_str().unwrap(),
            target.to_str().unwrap(),
        )
        .unwrap();
        assert_eq!(
            fs::read_to_string(root.join("index.md")).unwrap(),
            "[链接](<%E5%BD%92%E6%A1%A3/%E6%96%B0%E5%BB%BA%20%E6%96%87%E6%A1%A3.md#标题>)"
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovers_interrupted_transaction_to_original_state() {
        let root = temp();
        fs::create_dir_all(root.join("notes")).unwrap();
        fs::create_dir_all(root.join("archive")).unwrap();
        let source = root.join("notes/old.md");
        let target = root.join("archive/new.md");
        let index = root.join("index.md");
        fs::write(&source, "# 旧文档").unwrap();
        fs::write(&index, "[进入](notes/old.md)").unwrap();

        let journal_id = "docmove-recovery-test-1";
        let transactions_dir = root.join(".markdown-studio-document-moves");
        let backup_dir = transactions_dir.join(journal_id);
        fs::create_dir_all(&backup_dir).unwrap();
        let backup = backup_dir.join("doc-0.bak");
        let staged = root.join("index.ms-staged");
        fs::write(&backup, "[进入](notes/old.md)").unwrap();
        fs::write(&staged, "[进入](archive/new.md)").unwrap();
        fs::write(&index, "[进入](archive/new.md)").unwrap();
        let journal = serde_json::json!({
            "version": 1,
            "kind": "document-move",
            "transaction_id": journal_id,
            "phase": "prepared",
            "source_path": portable_path(&source),
            "target_path": portable_path(&target),
            "source_is_dir": false,
            "target_moved": false,
            "created_directories": [],
            "moved_files": [{
                "source_path": portable_path(&source),
                "backup_path": portable_path(&backup_dir.join("moved-0.bak"))
            }],
            "documents": [{
                "path": portable_path(&index),
                "staged_path": portable_path(&staged),
                "backup_path": portable_path(&backup)
            }],
            "updated_document_count": 1
        });
        fs::write(
            transactions_dir.join(format!("{}.json", journal_id)),
            serde_json::to_vec_pretty(&journal).unwrap(),
        )
        .unwrap();

        let pending = inspect_document_move_transactions_sync(root.to_str().unwrap()).unwrap();
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0].phase, "prepared");
        let recovered = recover_document_move_transactions_sync(root.to_str().unwrap()).unwrap();
        assert_eq!(recovered[0].phase, "recovered-to-original");
        assert_eq!(fs::read_to_string(&index).unwrap(), "[进入](notes/old.md)");
        assert!(source.exists());
        assert!(!target.exists());
        assert!(
            inspect_document_move_transactions_sync(root.to_str().unwrap())
                .unwrap()
                .is_empty()
        );
        fs::remove_dir_all(root).unwrap();
    }
}
