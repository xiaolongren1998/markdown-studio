use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowState {
    pub width: u32,
    pub height: u32,
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub maximized: bool,
}

impl Default for WindowState {
    fn default() -> Self {
        Self {
            width: 1200,
            height: 800,
            x: None,
            y: None,
            maximized: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub theme: String,
    pub default_mode: String,
    pub show_sidebar: bool,
    pub show_outline: bool,
    pub sidebar_width: u32,
    pub outline_width: u32,
    #[serde(default)]
    pub editor_max_width: u32,
    pub auto_save: bool,
    pub auto_save_delay: u32,
    pub default_font_size: u32,
    #[serde(default)]
    pub last_workspace: String,
    #[serde(default)]
    pub sidebar_root: String,
    #[serde(default)]
    pub recent_files: Vec<String>,
    #[serde(default)]
    pub open_files: Vec<String>,
    #[serde(default)]
    pub active_file_path: Option<String>,
    pub window: WindowState,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: "system".to_string(),
            default_mode: "wysiwyg".to_string(),
            show_sidebar: true,
            show_outline: true,
            sidebar_width: 240,
            outline_width: 220,
            editor_max_width: 0,
            auto_save: true,
            auto_save_delay: 1500,
            default_font_size: 16,
            last_workspace: String::new(),
            sidebar_root: String::new(),
            recent_files: Vec::new(),
            open_files: Vec::new(),
            active_file_path: None,
            window: WindowState::default(),
        }
    }
}

fn settings_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("无法获取配置目录: {}", e))?;
    Ok(dir.join("settings.json"))
}

pub fn load_settings_from_disk(app: &AppHandle) -> AppSettings {
    let Ok(path) = settings_file_path(app) else {
        return AppSettings::default();
    };
    if !path.exists() {
        return AppSettings::default();
    }
    match fs::read_to_string(&path) {
        Ok(raw) => serde_json::from_str::<AppSettings>(&raw).unwrap_or_default(),
        Err(_) => AppSettings::default(),
    }
}

#[tauri::command]
pub fn load_settings(app: AppHandle) -> Result<AppSettings, String> {
    Ok(load_settings_from_disk(&app))
}

#[tauri::command]
pub fn save_settings(app: AppHandle, settings: AppSettings) -> Result<(), String> {
    let path = settings_file_path(&app)?;
    if let Some(parent) = path.parent() {
        if !parent.exists() {
            fs::create_dir_all(parent).map_err(|e| format!("创建配置目录失败: {}", e))?;
        }
    }
    let json =
        serde_json::to_string_pretty(&settings).map_err(|e| format!("序列化配置失败: {}", e))?;
    let temp_path = path.with_extension("json.tmp");
    fs::write(&temp_path, json.as_bytes()).map_err(|e| format!("写入临时配置失败: {}", e))?;
    fs::rename(&temp_path, &path).map_err(|e| format!("保存配置失败: {}", e))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::AppSettings;

    const LEGACY_SETTINGS: &str = r#"{
        "theme": "dark",
        "defaultMode": "source",
        "showSidebar": true,
        "showOutline": false,
        "sidebarWidth": 240,
        "outlineWidth": 220,
        "autoSave": true,
        "autoSaveDelay": 1500,
        "defaultFontSize": 16,
        "lastWorkspace": "D:/notes",
        "recentFiles": ["D:/notes/a.md"],
        "window": {
            "width": 1200,
            "height": 800,
            "x": null,
            "y": null,
            "maximized": false
        }
    }"#;

    #[test]
    fn loads_legacy_settings_without_document_session_fields() {
        let settings: AppSettings = serde_json::from_str(LEGACY_SETTINGS).unwrap();

        assert!(settings.open_files.is_empty());
        assert!(settings.active_file_path.is_none());
        assert_eq!(settings.last_workspace, "D:/notes");
        assert_eq!(settings.sidebar_root, "");
        assert_eq!(settings.editor_max_width, 0);
    }

    #[test]
    fn serializes_and_restores_document_session_fields() {
        let mut settings: AppSettings = serde_json::from_str(LEGACY_SETTINGS).unwrap();
        settings.open_files = vec!["D:/notes/a.md".to_string(), "D:/notes/b.md".to_string()];
        settings.active_file_path = Some("D:/notes/b.md".to_string());

        let serialized = serde_json::to_string(&settings).unwrap();
        let restored: AppSettings = serde_json::from_str(&serialized).unwrap();

        assert_eq!(restored.open_files, settings.open_files);
        assert_eq!(restored.active_file_path, settings.active_file_path);
    }
}
