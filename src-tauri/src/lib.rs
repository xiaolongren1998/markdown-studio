mod document_history;
mod fs_commands;
mod image_commands;
mod pandoc_export;
mod pdf_export;
mod recovery_commands;
mod settings;
mod workspace_document_move;
mod workspace_image_assets;

use document_history::{
    create_document_history_snapshot, list_document_history, read_document_history_snapshot,
};
use fs_commands::{
    create_directory, create_markdown_file, delete_entry, get_file_metadata, get_file_mtime,
    list_workspace_tree, move_entry_to_trash, rename_entry, search_workspace_content,
};
use image_commands::{
    copy_document_assets_for_save_as, copy_image_to_assets, download_remote_image_to_assets,
    read_image_as_data_url, save_image_bytes,
};
use pandoc_export::{cancel_pandoc_export, detect_pandoc, export_with_pandoc};
use pdf_export::{cancel_pdf_export, export_html_to_pdf};
use recovery_commands::{
    append_app_log, delete_recovery_snapshot, list_recovery_snapshots, save_recovery_snapshot,
};
use settings::{
    load_settings, load_settings_from_disk, read_settings_file, save_settings, write_settings_file,
};
use std::collections::HashSet;
use std::ffi::OsStr;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::UNIX_EPOCH;
use tauri::{Manager, PhysicalPosition, PhysicalSize, Position, Size};
use workspace_document_move::{
    execute_workspace_document_move, inspect_workspace_document_move_transactions,
    preflight_workspace_document_move, recover_workspace_document_move_transactions,
};
use workspace_image_assets::{
    delete_workspace_image_asset, execute_workspace_image_rename,
    inspect_workspace_image_rename_transactions, move_workspace_image_asset_to_trash,
    preflight_workspace_image_rename, recover_workspace_image_rename_transactions,
    rename_workspace_image_asset, scan_workspace_image_assets,
    snapshot_workspace_markdown_documents,
};

static TEMP_FILE_SEQUENCE: AtomicU64 = AtomicU64::new(0);

fn file_modified_millis(path: &Path) -> Result<u64, String> {
    let metadata = fs::metadata(path).map_err(|error| error.to_string())?;
    let modified = metadata.modified().map_err(|error| error.to_string())?;
    let duration = modified
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?;
    Ok(duration.as_millis() as u64)
}

#[cfg(target_os = "windows")]
pub(crate) fn replace_file(temp_path: &Path, target_path: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "Kernel32")]
    unsafe extern "system" {
        fn MoveFileExW(existing: *const u16, new: *const u16, flags: u32) -> i32;
    }

    let existing: Vec<u16> = temp_path.as_os_str().encode_wide().chain(Some(0)).collect();
    let target: Vec<u16> = target_path
        .as_os_str()
        .encode_wide()
        .chain(Some(0))
        .collect();
    // MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH
    let result = unsafe { MoveFileExW(existing.as_ptr(), target.as_ptr(), 0x1 | 0x8) };
    if result == 0 {
        return Err(std::io::Error::last_os_error().to_string());
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn replace_file(temp_path: &Path, target_path: &Path) -> Result<(), String> {
    fs::rename(temp_path, target_path).map_err(|error| error.to_string())
}
/// Strip Windows extended-length (`\\?\`) prefixes for user-facing path text.
/// Only display/copy/return values go through this; internal filesystem checks
/// keep using canonical paths so prefix-sensitive comparisons stay valid.
fn strip_verbatim_prefix(text: &str) -> Option<String> {
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        return Some(format!(r"\\{}", rest));
    }
    if let Some(rest) = text.strip_prefix(r"\\?\") {
        return Some(rest.to_string());
    }
    None
}

pub(crate) fn portable_path(path: &Path) -> String {
    let text = path.to_string_lossy().into_owned();
    #[cfg(windows)]
    {
        if let Some(portable) = strip_verbatim_prefix(&text) {
            return portable;
        }
    }
    text
}

const LAUNCH_FILE_EXTENSIONS: [&str; 4] = ["md", "markdown", "mdown", "txt"];

/// Pick the Markdown documents out of a process argument list. Windows file
/// associations ("Open with...") launch the app as `app.exe "<path>"`, so the
/// requested document arrives as a plain positional argument.
fn filter_launch_paths<I, S>(args: I) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<OsStr>,
{
    let mut seen = HashSet::new();
    args.into_iter()
        .filter_map(|arg| {
            let path = PathBuf::from(arg.as_ref());
            let raw = path.to_string_lossy();
            // Ignore Tauri / WebView runtime flags and other switches.
            if raw.starts_with('-') {
                return None;
            }
            let extension = path.extension()?.to_string_lossy().to_lowercase();
            if !LAUNCH_FILE_EXTENSIONS.contains(&extension.as_str()) || !path.is_file() {
                return None;
            }
            // Windows paths are case-insensitive and accept both separators.
            let normalized = raw.replace('/', "\\").to_lowercase();
            if !seen.insert(normalized) {
                return None;
            }
            Some(raw.into_owned())
        })
        .collect()
}

#[tauri::command]
fn get_launch_file_paths() -> Vec<String> {
    filter_launch_paths(std::env::args_os().skip(1))
}

#[tauri::command]
fn read_markdown_file(path: String) -> Result<String, String> {
    let file_path = Path::new(&path);
    if !file_path.exists() {
        return Err(format!("文件不存在: {}", path));
    }
    fs::read_to_string(file_path).map_err(|e| format!("读取文件失败: {}", e))
}

#[tauri::command]
fn write_markdown_file(
    path: String,
    content: String,
    expected_mtime: Option<u64>,
    force: Option<bool>,
) -> Result<(), String> {
    let file_path = Path::new(&path);
    if let Some(parent) = file_path.parent() {
        if !parent.exists() {
            fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {}", e))?;
        }
    }

    let file_name = file_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("document.md");

    // Create a unique sibling temp file so concurrent saves never share a staging path.
    let (temp_path, mut temp_file) = loop {
        let sequence = TEMP_FILE_SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let candidate = file_path.with_file_name(format!(
            ".{}.{}.{}.ms.tmp",
            file_name,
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
            Err(error) => return Err(format!("创建临时文件失败: {}", error)),
        }
    };

    let write_result = (|| -> Result<(), String> {
        temp_file
            .write_all(content.as_bytes())
            .map_err(|e| format!("写入临时文件失败: {}", e))?;
        temp_file
            .sync_all()
            .map_err(|e| format!("刷新磁盘缓存失败: {}", e))?;
        drop(temp_file);

        // Reject stale saves so another application’s newer version is never silently overwritten.
        // `force` is only set after the user explicitly confirms overwriting the disk version.
        if force != Some(true) {
            if let Some(expected) = expected_mtime {
                let current = file_modified_millis(file_path)
                    .map_err(|_| format!("文件已在外部修改或已被删除，已阻止覆盖: {}", path))?;
                if current != expected {
                    return Err(format!("文件已在外部修改，已阻止覆盖: {}", path));
                }
            }
        }

        replace_file(&temp_path, file_path).map_err(|e| format!("安全替换目标文件失败: {}", e))?;
        Ok(())
    })();

    if write_result.is_err() {
        let _ = fs::remove_file(&temp_path);
    }
    write_result
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let saved = load_settings_from_disk(app.handle());
            if let Some(window) = app.get_webview_window("main") {
                let width = saved.window.width.clamp(640, 3840);
                let height = saved.window.height.clamp(480, 2160);
                let _ = window.set_size(Size::Physical(PhysicalSize { width, height }));

                if let (Some(x), Some(y)) = (saved.window.x, saved.window.y) {
                    if x > -2000 && y > -2000 && x < 4000 && y < 3000 {
                        let _ = window.set_position(Position::Physical(PhysicalPosition { x, y }));
                    }
                }
                if saved.window.maximized {
                    let _ = window.maximize();
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            read_markdown_file,
            write_markdown_file,
            get_launch_file_paths,
            load_settings,
            save_settings,
            read_settings_file,
            write_settings_file,
            list_workspace_tree,
            search_workspace_content,
            create_markdown_file,
            create_directory,
            rename_entry,
            move_entry_to_trash,
            delete_entry,
            get_file_mtime,
            get_file_metadata,
            save_image_bytes,
            read_image_as_data_url,
            copy_image_to_assets,
            copy_document_assets_for_save_as,
            download_remote_image_to_assets,
            export_html_to_pdf,
            cancel_pdf_export,
            detect_pandoc,
            export_with_pandoc,
            cancel_pandoc_export,
            scan_workspace_image_assets,
            snapshot_workspace_markdown_documents,
            preflight_workspace_image_rename,
            execute_workspace_image_rename,
            inspect_workspace_image_rename_transactions,
            recover_workspace_image_rename_transactions,
            move_workspace_image_asset_to_trash,
            delete_workspace_image_asset,
            preflight_workspace_document_move,
            execute_workspace_document_move,
            inspect_workspace_document_move_transactions,
            recover_workspace_document_move_transactions,
            rename_workspace_image_asset,
            save_recovery_snapshot,
            list_recovery_snapshots,
            delete_recovery_snapshot,
            create_document_history_snapshot,
            list_document_history,
            read_document_history_snapshot,
            append_app_log
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod file_write_tests {
    use super::write_markdown_file;
    use std::fs;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_SEQUENCE: AtomicU64 = AtomicU64::new(0);

    fn test_path(name: &str) -> std::path::PathBuf {
        let sequence = TEST_SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let test_dir = std::env::temp_dir().join(format!(
            "markdown-studio-write-test-{}-{}",
            std::process::id(),
            sequence
        ));
        fs::create_dir_all(&test_dir).unwrap();
        test_dir.join(name)
    }

    #[test]
    fn replaces_an_existing_markdown_file() {
        let path = test_path("replace.md");
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "old content").unwrap();

        write_markdown_file(
            path.to_string_lossy().to_string(),
            "new content".to_string(),
            None,
            None,
        )
        .unwrap();

        assert_eq!(fs::read_to_string(&path).unwrap(), "new content");
        let parent = path.parent().unwrap();
        assert!(
            !fs::read_dir(parent)
                .unwrap()
                .filter_map(Result::ok)
                .any(|entry| entry.file_name().to_string_lossy().ends_with(".ms.tmp"))
        );
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn rejects_a_stale_save_and_preserves_the_external_version() {
        use std::thread;
        use std::time::Duration;

        let path = test_path("stale-save.md");
        fs::write(&path, "original").unwrap();
        let expected_mtime = super::file_modified_millis(&path).unwrap();

        thread::sleep(Duration::from_millis(5));
        fs::write(&path, "external edit").unwrap();

        let result = write_markdown_file(
            path.to_string_lossy().to_string(),
            "local edit".to_string(),
            Some(expected_mtime),
            None,
        );

        assert!(result.unwrap_err().contains("文件已在外部修改"));
        assert_eq!(fs::read_to_string(&path).unwrap(), "external edit");
        let parent = path.parent().unwrap();
        assert!(
            !fs::read_dir(parent)
                .unwrap()
                .filter_map(Result::ok)
                .any(|entry| entry.file_name().to_string_lossy().ends_with(".ms.tmp"))
        );
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn force_overwrite_replaces_the_external_disk_version() {
        use std::thread;
        use std::time::Duration;

        let path = test_path("force-overwrite.md");
        fs::write(&path, "original").unwrap();
        let expected_mtime = super::file_modified_millis(&path).unwrap();

        thread::sleep(Duration::from_millis(5));
        fs::write(&path, "external edit").unwrap();

        write_markdown_file(
            path.to_string_lossy().to_string(),
            "local edit".to_string(),
            Some(expected_mtime),
            Some(true),
        )
        .unwrap();

        assert_eq!(fs::read_to_string(&path).unwrap(), "local edit");
        let parent = path.parent().unwrap();
        assert!(
            !fs::read_dir(parent)
                .unwrap()
                .filter_map(Result::ok)
                .any(|entry| entry.file_name().to_string_lossy().ends_with(".ms.tmp"))
        );
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn failed_replacement_preserves_the_existing_directory() {
        let path = test_path("target-directory");
        fs::create_dir_all(&path).unwrap();

        let result = write_markdown_file(
            path.to_string_lossy().to_string(),
            "content".to_string(),
            None,
            None,
        );

        assert!(result.is_err());
        assert!(path.is_dir());
        assert!(
            fs::read_dir(path.parent().unwrap())
                .unwrap()
                .filter_map(Result::ok)
                .all(|entry| !entry.file_name().to_string_lossy().ends_with(".ms.tmp"))
        );
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }
}

#[cfg(test)]
mod launch_path_tests {
    use super::filter_launch_paths;
    use std::ffi::OsString;
    use std::fs;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_SEQUENCE: AtomicU64 = AtomicU64::new(0);

    fn test_dir() -> std::path::PathBuf {
        let sequence = TEST_SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "markdown-studio-launch-test-{}-{}",
            std::process::id(),
            sequence
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn picks_requested_documents_and_ignores_flags_and_missing_files() {
        let dir = test_dir();
        let target = dir.join("notes.md");
        let other = dir.join("readme.MARKDOWN");
        let image = dir.join("picture.png");
        fs::write(&target, "# notes").unwrap();
        fs::write(&other, "readme").unwrap();
        fs::write(&image, "not markdown").unwrap();
        let missing = dir.join("missing.md");

        let args: Vec<OsString> = vec![
            OsString::from("--some-runtime-flag"),
            target.as_os_str().to_os_string(),
            missing.as_os_str().to_os_string(),
            image.as_os_str().to_os_string(),
            other.as_os_str().to_os_string(),
            target.as_os_str().to_os_string(),
        ];
        let result = filter_launch_paths(args.iter());

        assert_eq!(
            result,
            vec![
                target.to_string_lossy().into_owned(),
                other.to_string_lossy().into_owned(),
            ]
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn returns_empty_without_a_requested_document() {
        assert!(filter_launch_paths(Vec::<&str>::new()).is_empty());
        assert!(filter_launch_paths(["--flag", "--other"]).is_empty());
    }
}

#[cfg(test)]
mod portable_path_tests {
    use super::{portable_path, strip_verbatim_prefix};
    use std::path::Path;

    #[test]
    fn strips_windows_drive_and_unc_verbatim_prefixes() {
        assert_eq!(
            strip_verbatim_prefix(r"\\?\C:\Users\demo\assets\image.png").as_deref(),
            Some(r"C:\Users\demo\assets\image.png")
        );
        assert_eq!(
            strip_verbatim_prefix(r"\\?\UNC\server\share\image.png").as_deref(),
            Some(r"\\server\share\image.png")
        );
        assert_eq!(strip_verbatim_prefix(r"C:\Users\demo\image.png"), None);
        assert_eq!(strip_verbatim_prefix("/home/demo/image.png"), None);
    }

    #[test]
    fn only_strips_prefix_on_windows() {
        let _ = Path::new(r"C:\Users\demo\image.png");
        #[cfg(windows)]
        assert_eq!(
            portable_path(Path::new(r"\\?\C:\Users\demo\assets\image.png")),
            r"C:\Users\demo\assets\image.png"
        );
        #[cfg(not(windows))]
        assert_eq!(
            portable_path(Path::new("/home/demo/assets/image.png")),
            "/home/demo/assets/image.png"
        );
    }
}
