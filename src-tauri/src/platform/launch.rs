use std::collections::HashSet;
use std::ffi::OsStr;
use std::path::PathBuf;

pub(crate) const LAUNCH_FILE_EXTENSIONS: [&str; 4] = ["md", "markdown", "mdown", "txt"];

/// Launch arguments that request opening Markdown documents.
///
/// Windows file associations ("Open with...") launch the app as
/// `app.exe "<path>"`, so the requested document arrives as a plain positional
/// argument. Other platforms use the same positional convention.
pub(crate) fn filter_launch_paths<I, S>(args: I) -> Vec<String>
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
            if !seen.insert(fold_launch_path_key(&raw)) {
                return None;
            }
            Some(raw.into_owned())
        })
        .collect()
}

/// Normalizes a launch-argument path for duplicate detection. Windows paths are
/// case-insensitive and accept both separators; other platforms keep exact
/// spellings.
#[cfg(windows)]
fn fold_launch_path_key(raw: &str) -> String {
    raw.replace('/', "\\").to_lowercase()
}

#[cfg(not(windows))]
fn fold_launch_path_key(raw: &str) -> String {
    raw.to_string()
}

#[cfg(test)]
mod tests {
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
