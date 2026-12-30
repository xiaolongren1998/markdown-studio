use std::path::PathBuf;
use std::process::Command;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Prevents background child processes from opening a console window on Windows.
/// On other platforms this is a no-op.
pub(crate) fn hide_console_window(command: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = command;
    }
}

/// Candidate executable names for a command entered without a path, adding
/// `.exe` on Windows.
pub(crate) fn executable_names(raw: &str) -> Vec<String> {
    if cfg!(windows) && !raw.to_ascii_lowercase().ends_with(".exe") {
        vec![raw.to_string(), format!("{raw}.exe")]
    } else {
        vec![raw.to_string()]
    }
}

/// Executable file names probed on `PATH` for Pandoc.
pub(crate) fn pandoc_candidate_names() -> Vec<&'static str> {
    if cfg!(windows) {
        vec!["pandoc.exe"]
    } else {
        vec!["pandoc"]
    }
}

/// Common Pandoc installation directories for the current platform.
pub(crate) fn system_pandoc_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();

    #[cfg(target_os = "windows")]
    {
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            candidates.push(PathBuf::from(local).join("Pandoc").join("pandoc.exe"));
        }
        if let Some(program_files) = std::env::var_os("ProgramFiles") {
            candidates.push(
                PathBuf::from(program_files)
                    .join("Pandoc")
                    .join("pandoc.exe"),
            );
        }
        if let Some(program_files_x86) = std::env::var_os("ProgramFiles(x86)") {
            candidates.push(
                PathBuf::from(program_files_x86)
                    .join("Pandoc")
                    .join("pandoc.exe"),
            );
        }
    }

    #[cfg(target_os = "macos")]
    {
        candidates.push(PathBuf::from("/usr/local/bin/pandoc"));
        candidates.push(PathBuf::from("/opt/homebrew/bin/pandoc"));
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        candidates.push(PathBuf::from("/usr/bin/pandoc"));
        candidates.push(PathBuf::from("/usr/local/bin/pandoc"));
    }

    candidates
}
