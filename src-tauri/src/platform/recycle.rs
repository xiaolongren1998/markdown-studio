use serde::Serialize;
use std::path::Path;

use crate::platform::portable_path;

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

#[cfg(target_os = "windows")]
const ERROR_ACCESS_DENIED_CODE: i32 = 5;
#[cfg(target_os = "windows")]
const ERROR_SHARING_VIOLATION_CODE: i32 = 32;
#[cfg(target_os = "windows")]
const ERROR_LOCK_VIOLATION_CODE: i32 = 33;
#[cfg(target_os = "windows")]
const DE_ACCESSDENIEDSRC_CODE: i32 = 0x78;
#[cfg(target_os = "windows")]
const DE_CANCELLED_CODE: i32 = 0x4C7;

pub(crate) fn trash_success(path: &str) -> EntryDeleteOutcome {
    EntryDeleteOutcome {
        status: DELETE_STATUS_TRASHED.to_string(),
        path: path.to_string(),
        error_kind: None,
        message: None,
    }
}

pub(crate) fn trash_failure(
    path: &str,
    error_kind: &str,
    message: impl Into<String>,
) -> EntryDeleteOutcome {
    EntryDeleteOutcome {
        status: DELETE_STATUS_FAILED.to_string(),
        path: path.to_string(),
        error_kind: Some(error_kind.to_string()),
        message: Some(message.into()),
    }
}

pub(crate) fn permanent_success(path: &str, message: Option<String>) -> EntryDeleteOutcome {
    EntryDeleteOutcome {
        status: DELETE_STATUS_PERMANENT.to_string(),
        path: path.to_string(),
        error_kind: None,
        message,
    }
}

#[cfg(target_os = "windows")]
pub(crate) fn classify_shell_delete_error(code: i32, aborted: bool) -> (&'static str, String) {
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
        format!("移入回收站失败（错误码 {}），文件未被删除。", code),
    )
}

#[cfg(target_os = "windows")]
pub(crate) fn drive_root_for_shell_path(path: &str) -> Option<String> {
    let bytes = path.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        Some(format!("{}:\\", &path[..1]))
    } else {
        None
    }
}

#[cfg(target_os = "windows")]
pub(crate) fn is_recycle_bin_supported_drive_type(drive_type: u32) -> bool {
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
        FO_DELETE, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT,
        FOF_WANTNUKEWARNING, SHFILEOPSTRUCTW, SHFileOperationW,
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

/// Moves an entry to the platform recycle bin. Windows uses the shell recycle
/// bin on fixed drives; other platforms currently return an explicit
/// `unsupported` failure instead of deleting anything.
pub(crate) fn move_to_trash(path: &str) -> EntryDeleteOutcome {
    let target = Path::new(path);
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

#[cfg(test)]
mod tests {
    use super::move_to_trash;
    use std::fs;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_SEQUENCE: AtomicU64 = AtomicU64::new(0);

    fn test_dir() -> PathBuf {
        let sequence = TEST_SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "markdown-studio-recycle-test-{}-{}",
            std::process::id(),
            sequence
        ));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn classifies_shell_delete_errors_for_cancel_permission_and_generic_failures() {
        use super::classify_shell_delete_error;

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
        let file_outcome = move_to_trash(&file.to_string_lossy());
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
        let dir_outcome = move_to_trash(&dir.to_string_lossy());
        if dir_outcome.status == "trashed" {
            assert!(!dir.exists());
        } else {
            assert_eq!(dir_outcome.status, "failed");
            assert!(dir.exists());
            assert!(dir.join("nested.md").exists());
        }

        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn reports_unsupported_instead_of_deleting_on_other_platforms() {
        let root = test_dir();
        let file = root.join("keep-me.md");
        fs::write(&file, "# keep").unwrap();
        let outcome = move_to_trash(&file.to_string_lossy());
        assert_eq!(outcome.status, "failed");
        assert_eq!(outcome.error_kind.as_deref(), Some("unsupported"));
        assert!(file.exists());
        fs::remove_dir_all(root).unwrap();
    }
}
