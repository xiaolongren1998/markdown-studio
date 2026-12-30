use serde::{Deserialize, Serialize};
use std::collections::HashMap;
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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MarkdownExtensions {
    pub highlight: bool,
    pub superscript: bool,
    pub subscript: bool,
    pub definition_list: bool,
}

impl Default for MarkdownExtensions {
    fn default() -> Self {
        Self {
            highlight: false,
            superscript: false,
            subscript: false,
            definition_list: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ExportPresetOptions {
    pub format: String,
    pub theme: String,
    pub page_size: String,
    pub margin_mm: f64,
    pub include_front_matter: bool,
    pub show_page_header: bool,
    pub include_toc: bool,
    pub toc_max_depth: u32,
    pub code_line_numbers: bool,
    pub show_page_numbers: bool,
    pub hide_first_page_number: bool,
    pub header_template: String,
    pub footer_template: String,
}

impl Default for ExportPresetOptions {
    fn default() -> Self {
        Self {
            format: "html".to_string(),
            theme: "light".to_string(),
            page_size: "A4".to_string(),
            margin_mm: 18.0,
            include_front_matter: true,
            show_page_header: true,
            include_toc: false,
            toc_max_depth: 3,
            code_line_numbers: false,
            show_page_numbers: false,
            hide_first_page_number: false,
            header_template: String::new(),
            footer_template: String::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ExportPreset {
    pub id: String,
    pub name: String,
    pub version: u32,
    pub options: ExportPresetOptions,
}

impl Default for ExportPreset {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            version: 1,
            options: ExportPresetOptions::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default = "default_language")]
    pub language: String,
    pub theme: String,
    pub default_mode: String,
    pub show_sidebar: bool,
    pub show_outline: bool,
    #[serde(default)]
    pub show_revision_in_status_bar: bool,
    #[serde(default = "default_typography_enabled")]
    pub typography_enabled: bool,
    #[serde(default = "default_typography_rules")]
    pub typography_rules: HashMap<String, bool>,
    #[serde(default = "default_typography_check_code_blocks")]
    pub typography_check_code_blocks: bool,
    #[serde(default = "default_auto_pair_punctuation")]
    pub auto_pair_punctuation: bool,
    #[serde(default = "default_wrap_selection_with_pair")]
    pub wrap_selection_with_pair: bool,
    #[serde(default = "default_paragraph_focus_mode")]
    pub paragraph_focus_mode: String,
    #[serde(default = "default_paragraph_focus_dim_level")]
    pub paragraph_focus_dim_level: String,
    #[serde(default)]
    pub sentence_focus_highlight: bool,
    #[serde(default)]
    pub extensions: MarkdownExtensions,
    #[serde(default)]
    pub export_presets: Vec<ExportPreset>,
    #[serde(default)]
    pub pandoc_path: String,
    pub sidebar_width: u32,
    pub outline_width: u32,
    #[serde(default)]
    pub editor_max_width: u32,
    pub auto_save: bool,
    pub auto_save_delay: u32,
    pub default_font_size: u32,
    #[serde(default = "default_editor_line_height")]
    pub editor_line_height: f64,
    #[serde(default = "default_typography_preset")]
    pub typography_preset: String,
    #[serde(default = "default_body_font_family")]
    pub body_font_family: String,
    #[serde(default = "default_code_font_family")]
    pub code_font_family: String,
    #[serde(default = "default_paragraph_spacing")]
    pub paragraph_spacing: f64,
    #[serde(default = "default_history_enabled")]
    pub history_enabled: bool,
    #[serde(default = "default_history_max_snapshots")]
    pub history_max_snapshots: u32,
    #[serde(default = "default_history_max_days")]
    pub history_max_days: u32,
    #[serde(default)]
    pub keybindings: HashMap<String, String>,
    #[serde(default)]
    pub custom_themes: Vec<serde_json::Value>,
    #[serde(default)]
    pub active_theme_id: Option<String>,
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

fn default_language() -> String {
    "zh-CN".to_string()
}

fn default_editor_line_height() -> f64 {
    1.8
}

fn default_typography_preset() -> String {
    "default".to_string()
}

fn default_body_font_family() -> String {
    "'Microsoft YaHei UI', 'Microsoft YaHei', 'Noto Sans CJK SC', 'PingFang SC', sans-serif"
        .to_string()
}

fn default_code_font_family() -> String {
    "'Cascadia Code', 'JetBrains Mono', Consolas, monospace".to_string()
}

fn default_paragraph_spacing() -> f64 {
    1.0
}

fn default_history_enabled() -> bool {
    true
}

fn default_history_max_snapshots() -> u32 {
    30
}

fn default_history_max_days() -> u32 {
    30
}

fn default_typography_enabled() -> bool {
    true
}

fn default_typography_check_code_blocks() -> bool {
    false
}

fn default_auto_pair_punctuation() -> bool {
    true
}

fn default_wrap_selection_with_pair() -> bool {
    true
}

fn default_paragraph_focus_mode() -> String {
    "off".to_string()
}

fn default_paragraph_focus_dim_level() -> String {
    "medium".to_string()
}

fn default_typography_rules() -> HashMap<String, bool> {
    let mut rules = HashMap::new();
    rules.insert("cjk-latin-spacing".to_string(), true);
    rules.insert("halfwidth-punctuation".to_string(), true);
    rules.insert("repeated-punctuation".to_string(), true);
    rules.insert("unpaired-quotes".to_string(), true);
    rules.insert("spacing-whitespace".to_string(), false);
    rules
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            language: default_language(),
            theme: "system".to_string(),
            default_mode: "wysiwyg".to_string(),
            show_sidebar: true,
            show_outline: true,
            show_revision_in_status_bar: false,
            typography_enabled: default_typography_enabled(),
            typography_rules: default_typography_rules(),
            typography_check_code_blocks: default_typography_check_code_blocks(),
            auto_pair_punctuation: default_auto_pair_punctuation(),
            wrap_selection_with_pair: default_wrap_selection_with_pair(),
            paragraph_focus_mode: default_paragraph_focus_mode(),
            paragraph_focus_dim_level: default_paragraph_focus_dim_level(),
            sentence_focus_highlight: false,
            extensions: MarkdownExtensions::default(),
            export_presets: Vec::new(),
            pandoc_path: String::new(),
            sidebar_width: 240,
            outline_width: 220,
            editor_max_width: 0,
            auto_save: true,
            auto_save_delay: 1500,
            default_font_size: 16,
            editor_line_height: default_editor_line_height(),
            typography_preset: default_typography_preset(),
            body_font_family: default_body_font_family(),
            code_font_family: default_code_font_family(),
            paragraph_spacing: default_paragraph_spacing(),
            history_enabled: default_history_enabled(),
            history_max_snapshots: default_history_max_snapshots(),
            history_max_days: default_history_max_days(),
            keybindings: HashMap::new(),
            custom_themes: Vec::new(),
            active_theme_id: None,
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

const MAX_SETTINGS_FILE_BYTES: u64 = 1024 * 1024;

#[tauri::command]
pub fn read_settings_file(path: String) -> Result<String, String> {
    let file_path = PathBuf::from(&path);
    if !file_path.exists() {
        return Err(format!("设置文件不存在: {}", path));
    }
    let metadata = fs::metadata(&file_path).map_err(|e| format!("读取设置文件信息失败: {}", e))?;
    if metadata.len() > MAX_SETTINGS_FILE_BYTES {
        return Err("设置文件过大，无法导入（最大 1 MB）".to_string());
    }
    fs::read_to_string(&file_path).map_err(|e| format!("读取设置文件失败: {}", e))
}

#[tauri::command]
pub fn write_settings_file(path: String, content: String) -> Result<(), String> {
    let file_path = PathBuf::from(&path);
    if let Some(parent) = file_path.parent() {
        if !parent.as_os_str().is_empty() && !parent.exists() {
            fs::create_dir_all(parent).map_err(|e| format!("创建导出目录失败: {}", e))?;
        }
    }
    let temp_path = file_path.with_extension("json.tmp");
    fs::write(&temp_path, content.as_bytes()).map_err(|e| format!("写入导出文件失败: {}", e))?;
    fs::rename(&temp_path, &file_path).map_err(|e| {
        let _ = fs::remove_file(&temp_path);
        format!("保存导出文件失败: {}", e)
    })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::AppSettings;
    use std::fs;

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
        assert_eq!(settings.language, "zh-CN");
        assert_eq!(settings.last_workspace, "D:/notes");
        assert!(!settings.show_revision_in_status_bar);
        assert!(settings.typography_enabled);
        assert!(!settings.typography_check_code_blocks);
        assert!(settings.auto_pair_punctuation);
        assert!(settings.wrap_selection_with_pair);
        assert_eq!(settings.paragraph_focus_mode, "off");
        assert_eq!(settings.paragraph_focus_dim_level, "medium");
        assert!(!settings.sentence_focus_highlight);
        assert!(!settings.extensions.highlight);
        assert!(!settings.extensions.superscript);
        assert!(!settings.extensions.subscript);
        assert!(!settings.extensions.definition_list);
        assert!(settings.export_presets.is_empty());
        assert_eq!(settings.pandoc_path, "");
        assert_eq!(
            settings.typography_rules.get("cjk-latin-spacing").copied(),
            Some(true)
        );
        assert_eq!(
            settings.typography_rules.get("spacing-whitespace").copied(),
            Some(false)
        );
        assert_eq!(settings.sidebar_root, "");
        assert_eq!(settings.editor_max_width, 0);
        assert_eq!(settings.editor_line_height, 1.8);
        assert_eq!(settings.typography_preset, "default");
        assert_eq!(settings.paragraph_spacing, 1.0);
        assert!(settings.body_font_family.contains("Microsoft YaHei"));
        assert!(settings.code_font_family.contains("Cascadia Code"));
        assert!(settings.keybindings.is_empty());
        assert!(settings.custom_themes.is_empty());
        assert!(settings.active_theme_id.is_none());
    }

    #[test]
    fn serializes_and_restores_markdown_extensions() {
        let mut settings: AppSettings = serde_json::from_str(LEGACY_SETTINGS).unwrap();
        settings.extensions.highlight = true;
        settings.extensions.definition_list = true;

        let serialized = serde_json::to_string(&settings).unwrap();
        assert!(serialized.contains("\"definitionList\":true"));
        let restored: AppSettings = serde_json::from_str(&serialized).unwrap();

        assert!(restored.extensions.highlight);
        assert!(!restored.extensions.superscript);
        assert!(!restored.extensions.subscript);
        assert!(restored.extensions.definition_list);
    }

    #[test]
    fn serializes_and_restores_export_presets() {
        let mut settings: AppSettings = serde_json::from_str(LEGACY_SETTINGS).unwrap();
        settings.export_presets.push(super::ExportPreset {
            id: "export-preset-blog".to_string(),
            name: "博客 HTML 浅色".to_string(),
            version: 1,
            options: super::ExportPresetOptions {
                format: "html".to_string(),
                theme: "paper".to_string(),
                page_size: "Letter".to_string(),
                margin_mm: 25.0,
                include_front_matter: false,
                show_page_header: false,
                include_toc: true,
                toc_max_depth: 4,
                code_line_numbers: true,
                show_page_numbers: true,
                hide_first_page_number: true,
                header_template: "{title}".to_string(),
                footer_template: "{page}".to_string(),
            },
        });

        let serialized = serde_json::to_string(&settings).unwrap();
        assert!(serialized.contains("\"exportPresets\""));
        assert!(serialized.contains("\"pageSize\":\"Letter\""));
        assert!(serialized.contains("\"includeFrontMatter\":false"));
        assert!(serialized.contains("\"hideFirstPageNumber\":true"));
        assert!(serialized.contains("\"headerTemplate\":\"{title}\""));
        let restored: AppSettings = serde_json::from_str(&serialized).unwrap();

        assert_eq!(restored.export_presets.len(), 1);
        let preset = &restored.export_presets[0];
        assert_eq!(preset.id, "export-preset-blog");
        assert_eq!(preset.name, "博客 HTML 浅色");
        assert_eq!(preset.version, 1);
        assert_eq!(preset.options.format, "html");
        assert_eq!(preset.options.theme, "paper");
        assert_eq!(preset.options.page_size, "Letter");
        assert_eq!(preset.options.margin_mm, 25.0);
        assert!(!preset.options.include_front_matter);
        assert!(!preset.options.show_page_header);
        assert!(preset.options.include_toc);
        assert_eq!(preset.options.toc_max_depth, 4);
        assert!(preset.options.code_line_numbers);
        assert!(preset.options.show_page_numbers);
        assert!(preset.options.hide_first_page_number);
        assert_eq!(preset.options.header_template, "{title}");
        assert_eq!(preset.options.footer_template, "{page}");
    }

    #[test]
    fn serializes_and_restores_language() {
        let mut settings: AppSettings = serde_json::from_str(LEGACY_SETTINGS).unwrap();
        settings.language = "en-US".to_string();

        let serialized = serde_json::to_string(&settings).unwrap();
        assert!(serialized.contains("\"language\":\"en-US\""));
        let restored: AppSettings = serde_json::from_str(&serialized).unwrap();
        assert_eq!(restored.language, "en-US");
    }

    #[test]
    fn serializes_and_restores_pandoc_path() {
        let mut settings: AppSettings = serde_json::from_str(LEGACY_SETTINGS).unwrap();
        settings.pandoc_path = "C:\\Program Files\\Pandoc\\pandoc.exe".to_string();

        let serialized = serde_json::to_string(&settings).unwrap();
        assert!(serialized.contains("\"pandocPath\""));
        let restored: AppSettings = serde_json::from_str(&serialized).unwrap();
        assert_eq!(
            restored.pandoc_path,
            "C:\\Program Files\\Pandoc\\pandoc.exe"
        );
    }

    #[test]
    fn serializes_and_restores_custom_themes() {        let mut settings: AppSettings = serde_json::from_str(LEGACY_SETTINGS).unwrap();
        settings.custom_themes = vec![serde_json::json!({
            "id": "ocean",
            "name": "Ocean",
            "version": "1.0.0",
            "base": "both",
            "variables": {
                "light": { "--accent-color": "#0ea5e9" },
                "dark": { "--accent-color": "#38bdf8" }
            }
        })];
        settings.active_theme_id = Some("ocean".to_string());

        let serialized = serde_json::to_string(&settings).unwrap();
        let restored: AppSettings = serde_json::from_str(&serialized).unwrap();

        assert_eq!(restored.custom_themes.len(), 1);
        assert_eq!(restored.custom_themes[0]["id"], "ocean");
        assert_eq!(
            restored.custom_themes[0]["variables"]["light"]["--accent-color"],
            "#0ea5e9"
        );
        assert_eq!(restored.active_theme_id.as_deref(), Some("ocean"));
    }

    #[test]
    fn serializes_and_restores_typography_fields() {
        let mut settings: AppSettings = serde_json::from_str(LEGACY_SETTINGS).unwrap();
        settings.typography_preset = "comfortable".to_string();
        settings.body_font_family = "'Noto Sans CJK SC', sans-serif".to_string();
        settings.code_font_family = "'Cascadia Code', monospace".to_string();
        settings.paragraph_spacing = 1.4;

        let serialized = serde_json::to_string(&settings).unwrap();
        let restored: AppSettings = serde_json::from_str(&serialized).unwrap();

        assert_eq!(restored.typography_preset, "comfortable");
        assert_eq!(restored.body_font_family, "'Noto Sans CJK SC', sans-serif");
        assert_eq!(restored.code_font_family, "'Cascadia Code', monospace");
        assert_eq!(restored.paragraph_spacing, 1.4);
    }

    #[test]
    fn serializes_and_restores_keybindings() {
        let mut settings: AppSettings = serde_json::from_str(LEGACY_SETTINGS).unwrap();
        settings
            .keybindings
            .insert("file.save".to_string(), "Ctrl+Alt+S".to_string());

        let serialized = serde_json::to_string(&settings).unwrap();
        let restored: AppSettings = serde_json::from_str(&serialized).unwrap();

        assert_eq!(
            restored.keybindings.get("file.save").map(String::as_str),
            Some("Ctrl+Alt+S")
        );
    }

    #[test]
    fn serializes_and_restores_editor_line_height() {
        let mut settings: AppSettings = serde_json::from_str(LEGACY_SETTINGS).unwrap();
        settings.editor_line_height = 2.1;

        let serialized = serde_json::to_string(&settings).unwrap();
        let restored: AppSettings = serde_json::from_str(&serialized).unwrap();

        assert_eq!(restored.editor_line_height, 2.1);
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

    #[test]
    fn writes_and_reads_settings_transfer_file() {
        let dir = std::env::temp_dir().join(format!(
            "markdown-studio-settings-transfer-{}",
            std::process::id()
        ));
        let path = dir.join("exported-settings.json");
        let path_string = path.to_string_lossy().to_string();

        super::write_settings_file(path_string.clone(), "{\"schemaVersion\":1}".to_string())
            .unwrap();
        let read = super::read_settings_file(path_string).unwrap();
        assert_eq!(read, "{\"schemaVersion\":1}");

        let missing = super::read_settings_file(
            dir.join("missing.json").to_string_lossy().to_string(),
        );
        assert!(missing.is_err());

        let _ = fs::remove_dir_all(&dir);
    }
}
