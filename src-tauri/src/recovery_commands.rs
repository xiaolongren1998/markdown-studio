use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

static RECOVERY_TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoverySnapshot {
    pub id: String,
    pub file_path: Option<String>,
    pub file_name: String,
    pub content: String,
    pub updated_at: u64,
}

fn recovery_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("无法获取配置目录: {}", e))?;
    Ok(base.join("recovery"))
}

fn logs_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("无法获取配置目录: {}", e))?;
    Ok(base.join("logs"))
}

fn sanitize_id(id: &str) -> String {
    id.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

#[tauri::command]
pub fn save_recovery_snapshot(app: AppHandle, snapshot: RecoverySnapshot) -> Result<(), String> {
    let dir = recovery_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| format!("创建恢复目录失败: {}", e))?;
    let safe_id = sanitize_id(&snapshot.id);
    let target = dir.join(format!("{}.json", safe_id));

    let json = serde_json::to_string_pretty(&snapshot)
        .map_err(|e| format!("序列化恢复快照失败: {}", e))?;
    let (temp, mut file) = loop {
        let sequence = RECOVERY_TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let candidate = dir.join(format!(
            "{}.{}.{}.tmp",
            safe_id,
            std::process::id(),
            sequence
        ));
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(file) => break (candidate, file),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(format!("创建恢复临时文件失败: {}", error)),
        }
    };

    let result = (|| -> Result<(), String> {
        file.write_all(json.as_bytes())
            .map_err(|e| format!("写入恢复临时文件失败: {}", e))?;
        file.sync_all()
            .map_err(|e| format!("刷新恢复快照失败: {}", e))?;
        drop(file);
        crate::platform::replace_file(&temp, &target)
            .map_err(|e| format!("保存恢复快照失败: {}", e))?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

#[tauri::command]
pub fn list_recovery_snapshots(app: AppHandle) -> Result<Vec<RecoverySnapshot>, String> {
    let dir = recovery_dir(&app)?;
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let entries = fs::read_dir(&dir).map_err(|e| format!("读取恢复目录失败: {}", e))?;
    let mut snapshots = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|e| format!("读取恢复目录条目失败: {}", e))?;
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("json") {
            continue;
        }
        let raw = fs::read_to_string(&path)
            .map_err(|e| format!("读取快照文件 {} 失败: {}", path.display(), e))?;
        let snap = serde_json::from_str::<RecoverySnapshot>(&raw)
            .map_err(|e| format!("解析快照文件 {} 失败: {}", path.display(), e))?;
        snapshots.push(snap);
    }
    snapshots.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(snapshots)
}

#[tauri::command]
pub fn delete_recovery_snapshot(app: AppHandle, id: String) -> Result<(), String> {
    let dir = recovery_dir(&app)?;
    let safe_id = sanitize_id(&id);
    let target = dir.join(format!("{}.json", safe_id));
    if target.exists() {
        fs::remove_file(&target).map_err(|e| format!("删除恢复快照失败: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
pub fn append_app_log(app: AppHandle, level: String, message: String) -> Result<(), String> {
    let dir = logs_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| format!("创建日志目录失败: {}", e))?;
    let log_file = dir.join("app.log");
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_file)
        .map_err(|e| format!("打开日志文件失败: {}", e))?;

    writeln!(file, "[{}] [{}] {}", ts, level.to_uppercase(), message)
        .map_err(|e| format!("写入日志失败: {}", e))?;
    Ok(())
}
