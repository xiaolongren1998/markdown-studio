use crate::workspace_image_assets::write_synced_new_file;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const INDEX_FILE_NAME: &str = "index.json";
const SNAPSHOTS_DIR_NAME: &str = "snapshots";
const MAX_HISTORY_FILE_BYTES: u64 = 2 * 1024 * 1024;

static SNAPSHOT_SEQUENCE: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentHistoryPolicy {
    pub enabled: bool,
    pub max_snapshots: u32,
    pub max_days: u32,
    pub max_file_bytes: u64,
}

impl Default for DocumentHistoryPolicy {
    fn default() -> Self {
        Self {
            enabled: true,
            max_snapshots: 30,
            max_days: 30,
            max_file_bytes: MAX_HISTORY_FILE_BYTES,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentHistoryEntry {
    pub id: String,
    pub document_key: String,
    pub file_path: String,
    pub file_name: String,
    pub created_at: u64,
    pub size_bytes: u64,
    pub content_hash: String,
    pub reason: String,
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn fnv1a64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in bytes {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

fn fnv1a_hex(bytes: &[u8]) -> String {
    format!("{:016x}", fnv1a64(bytes))
}

fn normalize_document_path(file_path: &str) -> String {
    let replaced = file_path.replace('\\', "/");
    let trimmed = replaced
        .strip_prefix("//?/")
        .unwrap_or(&replaced)
        .trim_end_matches('/');
    crate::platform::fold_path_case(trimmed.to_string())
}

fn document_key(file_path: &str) -> String {
    fnv1a_hex(normalize_document_path(file_path).as_bytes())
}

fn extract_file_name(file_path: &str) -> String {
    file_path
        .replace('\\', "/")
        .rsplit('/')
        .next()
        .unwrap_or(file_path)
        .to_string()
}

fn normalize_reason(reason: &str) -> String {
    match reason {
        "save" | "external-reload" | "external-change" | "before-restore" | "manual" => {
            reason.to_string()
        }
        _ => "manual".to_string(),
    }
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.chars().all(|ch| ch.is_ascii_hexdigit() || ch == '-')
}

fn make_id(now: u64) -> String {
    let sequence = SNAPSHOT_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    format!("{}-{:06x}", now, sequence)
}

fn history_dir(base_dir: &Path) -> PathBuf {
    base_dir.join("history")
}

fn index_path(base_dir: &Path) -> PathBuf {
    history_dir(base_dir).join(INDEX_FILE_NAME)
}

fn snapshots_dir(base_dir: &Path) -> PathBuf {
    history_dir(base_dir).join(SNAPSHOTS_DIR_NAME)
}

fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "历史文件路径缺少父目录".to_string())?;
    fs::create_dir_all(parent).map_err(|error| format!("创建历史目录失败: {}", error))?;
    let sequence = SNAPSHOT_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let mut temp = path.to_path_buf();
    let candidate = format!(
        "{}.{}.{}.tmp",
        path.file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("snapshot"),
        std::process::id(),
        sequence
    );
    temp.set_file_name(candidate);
    let write_result = (|| -> Result<(), String> {
        write_synced_new_file(&temp, bytes)?;
        crate::platform::replace_file(&temp, path)
            .map_err(|error| format!("写入历史文件失败: {}", error))
    })();
    if write_result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    write_result
}

fn load_index(base_dir: &Path) -> Result<Vec<DocumentHistoryEntry>, String> {
    let path = index_path(base_dir);
    if !path.exists() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(&path).map_err(|error| format!("读取历史索引失败: {}", error))?;
    match serde_json::from_str::<Vec<DocumentHistoryEntry>>(&raw) {
        Ok(entries) => Ok(entries),
        Err(_) => {
            // Preserve the damaged index for inspection and start a clean index.
            let backup = path.with_extension(format!("corrupt-{}.json", now_secs()));
            let _ = fs::rename(&path, &backup);
            Ok(Vec::new())
        }
    }
}

fn save_index(base_dir: &Path, entries: &[DocumentHistoryEntry]) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(entries)
        .map_err(|error| format!("序列化历史索引失败: {}", error))?;
    atomic_write(&index_path(base_dir), &bytes)
}

fn rotate_index(
    base_dir: &Path,
    entries: &mut Vec<DocumentHistoryEntry>,
    policy: &DocumentHistoryPolicy,
) {
    let max_snapshots = policy.max_snapshots.clamp(1, 200) as usize;
    let max_days = policy.max_days.clamp(1, 365) as u64;
    let cutoff = now_secs().saturating_sub(max_days.saturating_mul(86400));

    let mut grouped: HashMap<String, Vec<DocumentHistoryEntry>> = HashMap::new();
    for entry in entries.drain(..) {
        grouped
            .entry(entry.document_key.clone())
            .or_default()
            .push(entry);
    }

    let mut kept = Vec::new();
    let mut removed = Vec::new();
    for (_, mut group) in grouped {
        group.sort_by(|left, right| {
            right
                .created_at
                .cmp(&left.created_at)
                .then_with(|| right.id.cmp(&left.id))
        });
        let mut count = 0usize;
        for entry in group {
            if count < max_snapshots && entry.created_at >= cutoff {
                kept.push(entry);
                count += 1;
            } else {
                removed.push(entry.id);
            }
        }
    }
    kept.sort_by(|left, right| {
        right
            .created_at
            .cmp(&left.created_at)
            .then_with(|| right.id.cmp(&left.id))
    });

    let dir = snapshots_dir(base_dir);
    for id in removed {
        if valid_id(&id) {
            let _ = fs::remove_file(dir.join(format!("{}.md", id)));
        }
    }
    *entries = kept;
}

pub fn create_history_snapshot(
    base_dir: &Path,
    file_path: &str,
    content: &str,
    reason: &str,
    policy: &DocumentHistoryPolicy,
) -> Result<Option<DocumentHistoryEntry>, String> {
    if !policy.enabled || file_path.trim().is_empty() {
        return Ok(None);
    }
    if policy.max_file_bytes == 0 || content.len() as u64 > policy.max_file_bytes {
        return Ok(None);
    }
    let reason = normalize_reason(reason);
    let now = now_secs();
    let hash = fnv1a_hex(content.as_bytes());
    let key = document_key(file_path);
    let mut entries = load_index(base_dir)?;

    if let Some(latest) = entries
        .iter()
        .filter(|entry| entry.document_key == key)
        .max_by(|left, right| {
            left.created_at
                .cmp(&right.created_at)
                .then_with(|| left.id.cmp(&right.id))
        })
    {
        if latest.content_hash == hash {
            return Ok(None);
        }
    }

    let id = make_id(now);
    atomic_write(
        &snapshots_dir(base_dir).join(format!("{}.md", id)),
        content.as_bytes(),
    )?;
    let entry = DocumentHistoryEntry {
        id: id.clone(),
        document_key: key,
        file_path: file_path.to_string(),
        file_name: extract_file_name(file_path),
        created_at: now,
        size_bytes: content.len() as u64,
        content_hash: hash,
        reason,
    };
    entries.push(entry.clone());
    rotate_index(base_dir, &mut entries, policy);
    save_index(base_dir, &entries)?;
    Ok(Some(entry))
}

pub fn list_history_entries(
    base_dir: &Path,
    file_path: &str,
) -> Result<Vec<DocumentHistoryEntry>, String> {
    let key = document_key(file_path);
    let mut entries: Vec<_> = load_index(base_dir)?
        .into_iter()
        .filter(|entry| entry.document_key == key)
        .collect();
    entries.sort_by(|left, right| {
        right
            .created_at
            .cmp(&left.created_at)
            .then_with(|| right.id.cmp(&left.id))
    });
    Ok(entries)
}

pub fn read_snapshot_content(base_dir: &Path, id: &str) -> Result<String, String> {
    if !valid_id(id) {
        return Err("历史快照编号无效".to_string());
    }
    let path = snapshots_dir(base_dir).join(format!("{}.md", id));
    fs::read_to_string(&path).map_err(|error| format!("读取历史快照失败: {}", error))
}

#[tauri::command]
pub fn create_document_history_snapshot(
    app: AppHandle,
    file_path: String,
    content: String,
    reason: String,
    policy: DocumentHistoryPolicy,
) -> Result<Option<DocumentHistoryEntry>, String> {
    let base_dir = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("无法获取配置目录: {}", error))?;
    create_history_snapshot(&base_dir, &file_path, &content, &reason, &policy)
}

#[tauri::command]
pub fn list_document_history(
    app: AppHandle,
    file_path: String,
) -> Result<Vec<DocumentHistoryEntry>, String> {
    let base_dir = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("无法获取配置目录: {}", error))?;
    list_history_entries(&base_dir, &file_path)
}

#[tauri::command]
pub fn read_document_history_snapshot(app: AppHandle, id: String) -> Result<String, String> {
    let base_dir = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("无法获取配置目录: {}", error))?;
    read_snapshot_content(&base_dir, &id)
}

#[cfg(test)]
mod tests {
    use super::{
        DocumentHistoryPolicy, create_history_snapshot, list_history_entries, read_snapshot_content,
    };
    use std::fs;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};

    static SEQUENCE: AtomicU64 = AtomicU64::new(0);

    fn temp_base() -> PathBuf {
        let path = std::env::temp_dir().join(format!(
            "ms-doc-history-{}-{}",
            std::process::id(),
            SEQUENCE.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&path).unwrap();
        path
    }

    fn policy(max_snapshots: u32) -> DocumentHistoryPolicy {
        DocumentHistoryPolicy {
            enabled: true,
            max_snapshots,
            max_days: 30,
            max_file_bytes: 1024 * 1024,
        }
    }

    #[test]
    fn deduplicates_unchanged_content_and_rotates_by_count() {
        let base = temp_base();
        let file = "C:/docs/guide.md";
        let p = policy(2);

        assert!(
            create_history_snapshot(&base, file, "# v1", "save", &p)
                .unwrap()
                .is_some()
        );
        assert!(
            create_history_snapshot(&base, file, "# v1", "save", &p)
                .unwrap()
                .is_none()
        );
        assert!(
            create_history_snapshot(&base, file, "# v2", "before-restore", &p)
                .unwrap()
                .is_some()
        );
        assert!(
            create_history_snapshot(&base, file, "# v3", "before-restore", &p)
                .unwrap()
                .is_some()
        );

        let entries = list_history_entries(&base, file).unwrap();
        assert_eq!(entries.len(), 2);
        assert_eq!(
            read_snapshot_content(&base, &entries[0].id).unwrap(),
            "# v3"
        );
        assert_eq!(
            read_snapshot_content(&base, &entries[1].id).unwrap(),
            "# v2"
        );
        let files = fs::read_dir(base.join("history/snapshots"))
            .unwrap()
            .count();
        assert_eq!(files, 2);
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn stores_distinct_content_saved_within_seconds() {
        let base = temp_base();
        let file = "C:/docs/guide.md";
        let p = policy(10);
        create_history_snapshot(&base, file, "# v1", "save", &p).unwrap();
        create_history_snapshot(&base, file, "# v2", "save", &p).unwrap();

        let entries = list_history_entries(&base, file).unwrap();
        assert_eq!(entries.len(), 2);
        assert_eq!(
            read_snapshot_content(&base, &entries[0].id).unwrap(),
            "# v2"
        );
        assert_eq!(
            read_snapshot_content(&base, &entries[1].id).unwrap(),
            "# v1"
        );
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn separates_history_by_document_and_ignores_path_case_and_separator() {
        let base = temp_base();
        let p = policy(10);
        create_history_snapshot(&base, "C:\\Docs\\guide.md", "# v1", "save", &p).unwrap();
        create_history_snapshot(&base, "C:/docs/other.md", "# other", "save", &p).unwrap();

        let entries = list_history_entries(&base, "c:/DOCS/GUIDE.md").unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].file_name, "guide.md");
        assert_eq!(
            read_snapshot_content(&base, &entries[0].id).unwrap(),
            "# v1"
        );
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn respects_disabled_policy_oversized_content_and_invalid_ids() {
        let base = temp_base();
        let mut disabled = policy(10);
        disabled.enabled = false;
        assert!(
            create_history_snapshot(&base, "C:/docs/a.md", "# v1", "save", &disabled)
                .unwrap()
                .is_none()
        );

        let mut small = policy(10);
        small.max_file_bytes = 4;
        assert!(
            create_history_snapshot(&base, "C:/docs/a.md", "# too long", "save", &small)
                .unwrap()
                .is_none()
        );

        assert!(read_snapshot_content(&base, "../secret").is_err());
        assert!(fs::read_dir(base.join("history")).is_err());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn recovers_from_corrupted_index_without_losing_snapshot_files() {
        let base = temp_base();
        let p = policy(10);
        let first = create_history_snapshot(&base, "C:/docs/a.md", "# v1", "save", &p)
            .unwrap()
            .unwrap();
        let index = base.join("history/index.json");
        fs::write(&index, "{corrupted").unwrap();

        assert!(
            list_history_entries(&base, "C:/docs/a.md")
                .unwrap()
                .is_empty()
        );
        assert!(read_snapshot_content(&base, &first.id).unwrap() == "# v1");
        assert!(fs::read_dir(base.join("history")).unwrap().any(|entry| {
            entry
                .unwrap()
                .file_name()
                .to_string_lossy()
                .contains("corrupt")
        }));
        fs::remove_dir_all(base).unwrap();
    }
}
