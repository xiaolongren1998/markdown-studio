#[cfg(not(windows))]
use std::fs;
use std::path::Path;

/// Atomically replaces `target_path` with `temp_path`.
///
/// On Windows `MoveFileExW` with `MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH`
/// is used; on other platforms this falls back to `fs::rename` (atomic on the
/// same filesystem).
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

/// Strips Windows extended-length (`\\?\`) prefixes for user-facing path text.
/// Only display/copy/return values go through this; internal filesystem checks
/// keep using canonical paths so prefix-sensitive comparisons stay valid.
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn strip_verbatim_prefix(text: &str) -> Option<String> {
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

/// Folds a path string for identity comparisons. Windows paths are
/// case-insensitive, so they are lowercased; other platforms keep the exact
/// spelling.
#[cfg(windows)]
pub(crate) fn fold_path_case(value: String) -> String {
    value.to_lowercase()
}

#[cfg(not(windows))]
pub(crate) fn fold_path_case(value: String) -> String {
    value
}

/// Stable key used to compare two paths in maps/sets.
pub(crate) fn path_key(path: &Path) -> String {
    fold_path_case(path.to_string_lossy().into_owned())
}

/// Checks whether two paths refer to the same file on disk.
///
/// Uses device + inode on Unix and volume serial + file index on Windows.
/// Other platforms conservatively return `false`.
#[cfg(unix)]
pub(crate) fn same_file_identity(left: &Path, right: &Path) -> Result<bool, String> {
    use std::os::unix::fs::MetadataExt;
    let left_meta = fs::metadata(left).map_err(|error| error.to_string())?;
    let right_meta = fs::metadata(right).map_err(|error| error.to_string())?;
    Ok(left_meta.dev() == right_meta.dev() && left_meta.ino() == right_meta.ino())
}

#[cfg(windows)]
pub(crate) fn same_file_identity(left: &Path, right: &Path) -> Result<bool, String> {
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
pub(crate) fn same_file_identity(_left: &Path, _right: &Path) -> Result<bool, String> {
    Ok(false)
}
