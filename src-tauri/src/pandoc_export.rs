use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs::{self, OpenOptions};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitStatus, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

const MIN_SUPPORTED_PANDOC_VERSION: (u32, u32) = (2, 11);
const DETECT_TIMEOUT: Duration = Duration::from_secs(8);
const EXPORT_TIMEOUT: Duration = Duration::from_secs(120);
const MAX_ERROR_OUTPUT_CHARS: usize = 2000;
const MAX_STDIO_BYTES: u64 = 64 * 1024;
#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

static PANDOC_TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

fn active_jobs() -> &'static Mutex<HashSet<String>> {
    static JOBS: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
    JOBS.get_or_init(|| Mutex::new(HashSet::new()))
}

fn cancelled_jobs() -> &'static Mutex<HashSet<String>> {
    static JOBS: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
    JOBS.get_or_init(|| Mutex::new(HashSet::new()))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PandocDetection {
    pub available: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub supported: bool,
    pub source: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PandocExtensionOptions {
    pub highlight: bool,
    pub superscript: bool,
    pub subscript: bool,
    pub definition_list: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PandocExportRequest {
    pub markdown: String,
    pub target_path: String,
    pub format: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub custom_path: Option<String>,
    #[serde(default)]
    pub resource_paths: Vec<String>,
    #[serde(default)]
    pub extensions: PandocExtensionOptions,
    #[serde(default)]
    pub css_path: Option<String>,
    #[serde(default)]
    pub template_path: Option<String>,
    #[serde(default)]
    pub job_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PandocExportResult {
    pub target_path: String,
    pub format: String,
}

struct PandocFormatSpec {
    id: &'static str,
    output_extension: &'static str,
    standalone: bool,
    css_supported: bool,
    template_flag: Option<&'static str>,
}

fn pandoc_format_spec(format: &str) -> Result<PandocFormatSpec, String> {
    match format {
        "docx" => Ok(PandocFormatSpec {
            id: "docx",
            output_extension: "docx",
            standalone: false,
            css_supported: false,
            template_flag: Some("--reference-doc"),
        }),
        "epub" => Ok(PandocFormatSpec {
            id: "epub",
            output_extension: "epub",
            standalone: true,
            css_supported: true,
            template_flag: Some("--template"),
        }),
        "latex" => Ok(PandocFormatSpec {
            id: "latex",
            output_extension: "tex",
            standalone: true,
            css_supported: false,
            template_flag: Some("--template"),
        }),
        other => Err(format!("不支持的 Pandoc 导出格式：{other}")),
    }
}

fn build_pandoc_from_format(extensions: &PandocExtensionOptions) -> String {
    let mut value = String::from("markdown");
    if extensions.superscript {
        value.push_str("+superscript");
    }
    if extensions.subscript {
        value.push_str("+subscript");
    }
    if extensions.definition_list {
        value.push_str("+definition_lists");
    }
    value
}

fn sanitize_metadata_value(value: &str, max_chars: usize) -> String {
    value
        .chars()
        .filter(|character| !character.is_control())
        .collect::<String>()
        .trim()
        .chars()
        .take(max_chars)
        .collect()
}

fn resolve_existing_file(path: Option<&str>, label: &str) -> Result<Option<PathBuf>, String> {
    let Some(raw) = path.map(str::trim).filter(|value| !value.is_empty()) else {
        return Ok(None);
    };
    let candidate = PathBuf::from(raw);
    if !candidate.is_file() {
        return Err(format!("{label}不存在或不是文件：{raw}"));
    }
    Ok(Some(candidate))
}

fn collect_resource_paths(raw_paths: &[String]) -> Vec<PathBuf> {
    let mut seen = HashSet::new();
    let mut collected = Vec::new();
    for raw in raw_paths {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let path = PathBuf::from(trimmed);
        if !path.is_dir() {
            continue;
        }
        let key = path.to_string_lossy().replace('/', "\\").to_lowercase();
        if seen.insert(key) {
            collected.push(path);
        }
    }
    collected
}

fn build_pandoc_export_args(
    request: &PandocExportRequest,
    input_path: &Path,
    output_path: &Path,
    spec: &PandocFormatSpec,
) -> Result<Vec<String>, String> {
    let css_path = resolve_existing_file(request.css_path.as_deref(), "CSS 样式文件")?;
    if css_path.is_some() && !spec.css_supported {
        return Err(format!("{} 格式不支持 CSS 样式文件", spec.id));
    }
    let template_path = resolve_existing_file(request.template_path.as_deref(), "模板文件")?;

    let mut args: Vec<String> = vec![
        "--from".to_string(),
        build_pandoc_from_format(&request.extensions),
        "--to".to_string(),
        spec.id.to_string(),
        "--output".to_string(),
        output_path.to_string_lossy().into_owned(),
    ];
    if spec.standalone {
        args.push("--standalone".to_string());
    }
    if let Some(title) = request.title.as_deref() {
        let sanitized = sanitize_metadata_value(title, 200);
        if !sanitized.is_empty() {
            args.push("--metadata".to_string());
            args.push(format!("title={sanitized}"));
        }
    }
    let resource_paths = collect_resource_paths(&request.resource_paths);
    if !resource_paths.is_empty() {
        let joined = std::env::join_paths(&resource_paths)
            .map_err(|error| format!("资源目录路径无效：{error}"))?;
        args.push("--resource-path".to_string());
        args.push(joined.to_string_lossy().into_owned());
    }
    if let Some(css) = css_path {
        args.push("--css".to_string());
        args.push(css.to_string_lossy().into_owned());
    }
    if let (Some(flag), Some(template)) = (spec.template_flag, template_path) {
        args.push(flag.to_string());
        args.push(template.to_string_lossy().into_owned());
    }
    args.push(input_path.to_string_lossy().into_owned());
    Ok(args)
}

fn parse_pandoc_version_output(output: &str) -> Option<String> {
    output.lines().find_map(|line| {
        let mut parts = line.trim().split_whitespace();
        let program = parts.next()?;
        if !program.to_ascii_lowercase().starts_with("pandoc") {
            return None;
        }
        let version = parts.next()?;
        let valid = version.contains('.')
            && version
                .chars()
                .all(|character| character.is_ascii_digit() || character == '.')
            && version
                .chars()
                .next()
                .is_some_and(|character| character.is_ascii_digit());
        valid.then(|| version.to_string())
    })
}

fn parse_version_parts(version: &str) -> Option<(u32, u32)> {
    let mut parts = version.split('.');
    let major = parts.next()?.parse::<u32>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u32>().ok()?;
    Some((major, minor))
}

fn is_pandoc_version_supported(version: &str) -> bool {
    let Some(parsed) = parse_version_parts(version) else {
        return false;
    };
    parsed >= MIN_SUPPORTED_PANDOC_VERSION
}

fn summarize_process_output(output: &str) -> String {
    let trimmed = output.trim();
    if trimmed.is_empty() {
        return "无错误输出".to_string();
    }
    let mut summary: String = trimmed.chars().take(MAX_ERROR_OUTPUT_CHARS).collect();
    if trimmed.chars().count() > MAX_ERROR_OUTPUT_CHARS {
        summary.push_str("…（输出已截断）");
    }
    summary
}

fn hide_console_window(command: &mut Command) {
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

struct CapturedProcess {
    status: Option<i32>,
    success: bool,
    stdout: String,
    stderr: String,
}

fn read_limited_text(path: &Path) -> String {
    let Ok(file) = fs::File::open(path) else {
        return String::new();
    };
    let mut buffer = Vec::new();
    let _ = file.take(MAX_STDIO_BYTES).read_to_end(&mut buffer);
    String::from_utf8_lossy(&buffer).into_owned()
}

fn wait_for_child(
    child: &mut std::process::Child,
    timeout: Duration,
    cancel_check: &dyn Fn() -> bool,
) -> Result<ExitStatus, String> {
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return Ok(status),
            Ok(None) => {
                if cancel_check() {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err("已取消 Pandoc 导出".to_string());
                }
                if started.elapsed() >= timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(format!(
                        "Pandoc 执行超时（{} 秒），已终止进程",
                        timeout.as_secs().max(1)
                    ));
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            Err(error) => return Err(format!("等待 Pandoc 进程失败：{error}")),
        }
    }
}

fn spawn_captured(
    mut command: Command,
    timeout: Duration,
    cancel_check: &dyn Fn() -> bool,
    scratch_dir: &Path,
) -> Result<CapturedProcess, String> {
    fs::create_dir_all(scratch_dir)
        .map_err(|error| format!("创建临时工作目录失败：{error}"))?;
    let stdout_path = scratch_dir.join("stdout.log");
    let stderr_path = scratch_dir.join("stderr.log");
    let stdout = OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(true)
        .open(&stdout_path)
        .map_err(|error| format!("创建标准输出日志失败：{error}"))?;
    let stderr = OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(true)
        .open(&stderr_path)
        .map_err(|error| format!("创建错误输出日志失败：{error}"))?;
    command
        .stdin(Stdio::null())
        .stdout(Stdio::from(stdout))
        .stderr(Stdio::from(stderr));

    let mut child = command.spawn().map_err(|error| format!("启动 Pandoc 失败：{error}"))?;
    let status = wait_for_child(&mut child, timeout, cancel_check)?;
    let stdout = read_limited_text(&stdout_path);
    let stderr = read_limited_text(&stderr_path);
    Ok(CapturedProcess {
        status: status.code(),
        success: status.success(),
        stdout,
        stderr,
    })
}

fn pandoc_candidate_names() -> Vec<&'static str> {
    if cfg!(windows) {
        vec!["pandoc.exe"]
    } else {
        vec!["pandoc"]
    }
}

fn find_pandoc_candidates() -> Vec<(PathBuf, &'static str)> {
    let mut candidates: Vec<(PathBuf, &'static str)> = Vec::new();
    let exe_names = pandoc_candidate_names();
    if let Some(path_var) = std::env::var_os("PATH") {
        'search: for dir in std::env::split_paths(&path_var) {
            if dir.as_os_str().is_empty() {
                continue;
            }
            for name in &exe_names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    candidates.push((candidate, "path"));
                    break 'search;
                }
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            candidates.push((PathBuf::from(local).join("Pandoc").join("pandoc.exe"), "common"));
        }
        if let Some(program_files) = std::env::var_os("ProgramFiles") {
            candidates.push((
                PathBuf::from(program_files).join("Pandoc").join("pandoc.exe"),
                "common",
            ));
        }
        if let Some(program_files_x86) = std::env::var_os("ProgramFiles(x86)") {
            candidates.push((
                PathBuf::from(program_files_x86)
                    .join("Pandoc")
                    .join("pandoc.exe"),
                "common",
            ));
        }
    }

    #[cfg(target_os = "macos")]
    {
        candidates.push((PathBuf::from("/usr/local/bin/pandoc"), "common"));
        candidates.push((PathBuf::from("/opt/homebrew/bin/pandoc"), "common"));
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        candidates.push((PathBuf::from("/usr/bin/pandoc"), "common"));
        candidates.push((PathBuf::from("/usr/local/bin/pandoc"), "common"));
    }

    let mut seen = HashSet::new();
    candidates
        .into_iter()
        .filter(|(path, _)| path.is_file())
        .filter(|(path, _)| {
            let key = path.to_string_lossy().replace('/', "\\").to_lowercase();
            seen.insert(key)
        })
        .collect()
}

fn resolve_custom_pandoc_path(raw: &str) -> PathBuf {
    let direct = PathBuf::from(raw);
    if direct.is_file() {
        return direct;
    }
    let has_separator = raw.contains('/') || raw.contains('\\');
    if !has_separator {
        let names: Vec<String> = if cfg!(windows) && !raw.to_ascii_lowercase().ends_with(".exe") {
            vec![raw.to_string(), format!("{raw}.exe")]
        } else {
            vec![raw.to_string()]
        };
        if let Some(path_var) = std::env::var_os("PATH") {
            for dir in std::env::split_paths(&path_var) {
                for name in &names {
                    let candidate = dir.join(name);
                    if candidate.is_file() {
                        return candidate;
                    }
                }
            }
        }
    }
    direct
}

fn unavailable_detection(
    path: Option<&Path>,
    source: Option<&str>,
    error: String,
) -> PandocDetection {
    PandocDetection {
        available: false,
        path: path.map(|value| value.to_string_lossy().into_owned()),
        version: None,
        supported: false,
        source: source.map(str::to_string),
        error: Some(error),
    }
}

fn detect_pandoc_at(path: &Path, source: &str) -> PandocDetection {
    if !path.is_file() {
        return unavailable_detection(
            Some(path),
            Some(source),
            format!("Pandoc 可执行文件不存在：{}", path.display()),
        );
    }
    let mut command = Command::new(path);
    command.arg("--version");
    hide_console_window(&mut command);
    let scratch_dir = temp_work_dir("detect");
    let outcome = spawn_captured(command, DETECT_TIMEOUT, &|| false, &scratch_dir);
    let _ = fs::remove_dir_all(&scratch_dir);

    match outcome {
        Ok(captured) if captured.success => match parse_pandoc_version_output(&captured.stdout) {
            Some(version) => {
                let supported = is_pandoc_version_supported(&version);
                PandocDetection {
                    available: true,
                    path: Some(path.to_string_lossy().into_owned()),
                    version: Some(version.clone()),
                    supported,
                    source: Some(source.to_string()),
                    error: if supported {
                        None
                    } else {
                        Some(format!(
                            "Pandoc 版本过旧（{version}），需要 {}.{} 或更高版本",
                            MIN_SUPPORTED_PANDOC_VERSION.0, MIN_SUPPORTED_PANDOC_VERSION.1
                        ))
                    },
                }
            }
            None => unavailable_detection(
                Some(path),
                Some(source),
                "无法解析 Pandoc 版本输出".to_string(),
            ),
        },
        Ok(captured) => unavailable_detection(
            Some(path),
            Some(source),
            format!(
                "Pandoc 检测失败（退出码 {}）：{}",
                captured
                    .status
                    .map(|code| code.to_string())
                    .unwrap_or_else(|| "未知".to_string()),
                summarize_process_output(&captured.stderr)
            ),
        ),
        Err(error) => unavailable_detection(Some(path), Some(source), error),
    }
}

fn detect_pandoc_blocking(custom_path: Option<String>) -> PandocDetection {
    if let Some(raw) = custom_path.as_deref().map(str::trim).filter(|value| !value.is_empty()) {
        let resolved = resolve_custom_pandoc_path(raw);
        return detect_pandoc_at(&resolved, "custom");
    }
    for (candidate, source) in find_pandoc_candidates() {
        let detection = detect_pandoc_at(&candidate, source);
        if detection.available {
            return detection;
        }
    }
    unavailable_detection(
        None,
        None,
        "未检测到 Pandoc，请安装 Pandoc 或在设置中配置可执行文件路径".to_string(),
    )
}

#[tauri::command]
pub async fn detect_pandoc(custom_path: Option<String>) -> PandocDetection {
    match tauri::async_runtime::spawn_blocking(move || detect_pandoc_blocking(custom_path)).await {
        Ok(detection) => detection,
        Err(error) => unavailable_detection(
            None,
            None,
            format!("Pandoc 检测任务失败：{error}"),
        ),
    }
}

#[tauri::command]
pub fn cancel_pandoc_export(job_id: String) -> bool {
    let trimmed = job_id.trim();
    if trimmed.is_empty() {
        return false;
    }
    let is_active = active_jobs()
        .lock()
        .map(|jobs| jobs.contains(trimmed))
        .unwrap_or(false);
    if !is_active {
        return false;
    }
    if let Ok(mut cancelled) = cancelled_jobs().lock() {
        cancelled.insert(trimmed.to_string());
        return true;
    }
    false
}

fn is_job_cancelled(job_id: Option<&str>) -> bool {
    let Some(id) = job_id else {
        return false;
    };
    cancelled_jobs()
        .lock()
        .map(|jobs| jobs.contains(id))
        .unwrap_or(false)
}

struct ActiveJobGuard {
    job_id: Option<String>,
}

impl ActiveJobGuard {
    fn register(job_id: Option<&str>) -> Self {
        let normalized = job_id
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);
        if let Some(id) = normalized.as_deref() {
            if let Ok(mut jobs) = active_jobs().lock() {
                jobs.insert(id.to_string());
            }
        }
        Self {
            job_id: normalized,
        }
    }
}

impl Drop for ActiveJobGuard {
    fn drop(&mut self) {
        if let Some(id) = self.job_id.as_deref() {
            if let Ok(mut jobs) = active_jobs().lock() {
                jobs.remove(id);
            }
            if let Ok(mut cancelled) = cancelled_jobs().lock() {
                cancelled.remove(id);
            }
        }
    }
}

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    fn create(prefix: &str) -> Result<Self, String> {
        let sequence = PANDOC_TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "markdown-studio-pandoc-{}-{}-{}",
            prefix,
            std::process::id(),
            sequence
        ));
        fs::create_dir_all(&path)
            .map_err(|error| format!("创建 Pandoc 临时目录失败：{error}"))?;
        Ok(Self { path })
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn temp_work_dir(prefix: &str) -> PathBuf {
    let sequence = PANDOC_TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    std::env::temp_dir().join(format!(
        "markdown-studio-pandoc-{}-{}-{}",
        prefix,
        std::process::id(),
        sequence
    ))
}

fn publish_output(output_path: &Path, target_path: &Path) -> Result<(), String> {
    if !output_path.is_file() {
        return Err("Pandoc 未生成输出文件".to_string());
    }
    let parent = target_path
        .parent()
        .filter(|value| !value.as_os_str().is_empty())
        .ok_or_else(|| "导出目标路径无效".to_string())?;
    fs::create_dir_all(parent).map_err(|error| format!("创建导出目录失败：{error}"))?;
    let file_name = target_path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("export");
    let sequence = PANDOC_TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let staged_path = parent.join(format!(
        ".{}.{}.{}.ms.tmp",
        file_name,
        std::process::id(),
        sequence
    ));
    let publish_result = (|| -> Result<(), String> {
        let mut source =
            fs::File::open(output_path).map_err(|error| format!("读取 Pandoc 输出失败：{error}"))?;
        let mut staged = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&staged_path)
            .map_err(|error| format!("创建临时导出文件失败：{error}"))?;
        std::io::copy(&mut source, &mut staged)
            .map_err(|error| format!("写入临时导出文件失败：{error}"))?;
        staged
            .sync_all()
            .map_err(|error| format!("刷新临时导出文件失败：{error}"))?;
        drop(staged);
        crate::replace_file(&staged_path, target_path)
            .map_err(|error| format!("替换目标文件失败：{error}"))?;
        Ok(())
    })();
    if publish_result.is_err() {
        let _ = fs::remove_file(&staged_path);
    }
    publish_result
}

fn export_with_pandoc_blocking(request: PandocExportRequest) -> Result<PandocExportResult, String> {
    let target_raw = request.target_path.trim().to_string();
    if target_raw.is_empty() {
        return Err("导出目标路径为空".to_string());
    }
    let target_path = PathBuf::from(&target_raw);
    if target_path.is_dir() {
        return Err(format!("导出目标是一个目录：{target_raw}"));
    }
    let spec = pandoc_format_spec(request.format.trim())?;

    let detection = detect_pandoc_blocking(request.custom_path.clone());
    if !detection.available {
        return Err(detection
            .error
            .unwrap_or_else(|| "未检测到 Pandoc，请先安装或在设置中配置路径".to_string()));
    }
    if !detection.supported {
        return Err(detection.error.unwrap_or_else(|| {
            format!(
                "Pandoc 版本过旧，需要 {}.{} 或更高版本",
                MIN_SUPPORTED_PANDOC_VERSION.0, MIN_SUPPORTED_PANDOC_VERSION.1
            )
        }));
    }
    let executable = detection
        .path
        .as_deref()
        .map(PathBuf::from)
        .ok_or_else(|| "未找到可用的 Pandoc 可执行文件".to_string())?;

    let _job_guard = ActiveJobGuard::register(request.job_id.as_deref());
    if is_job_cancelled(request.job_id.as_deref()) {
        return Err("已取消 Pandoc 导出".to_string());
    }

    let workdir = TempDirGuard::create("export")?;
    let input_path = workdir.path.join("input.md");
    let output_path = workdir.path.join(format!("output.{}", spec.output_extension));
    fs::write(&input_path, request.markdown.as_bytes())
        .map_err(|error| format!("写入 Pandoc 输入文件失败：{error}"))?;

    let args = build_pandoc_export_args(&request, &input_path, &output_path, &spec)?;
    let mut command = Command::new(&executable);
    command.args(&args).current_dir(&workdir.path);
    hide_console_window(&mut command);

    let job_id = request.job_id.clone();
    let captured = spawn_captured(command, EXPORT_TIMEOUT, &|| is_job_cancelled(job_id.as_deref()), &workdir.path)?;
    if !captured.success {
        let detail = if !captured.stderr.trim().is_empty() {
            summarize_process_output(&captured.stderr)
        } else {
            summarize_process_output(&captured.stdout)
        };
        return Err(format!(
            "Pandoc 导出失败（退出码 {}）：{}",
            captured
                .status
                .map(|code| code.to_string())
                .unwrap_or_else(|| "未知".to_string()),
            detail
        ));
    }

    publish_output(&output_path, &target_path)?;
    Ok(PandocExportResult {
        target_path: target_raw,
        format: spec.id.to_string(),
    })
}

#[tauri::command]
pub async fn export_with_pandoc(
    request: PandocExportRequest,
) -> Result<PandocExportResult, String> {
    tauri::async_runtime::spawn_blocking(move || export_with_pandoc_blocking(request))
        .await
        .map_err(|error| format!("Pandoc 导出任务失败：{error}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicBool;
    use std::sync::Arc;

    static TEST_SEQUENCE: AtomicU64 = AtomicU64::new(0);

    fn test_dir(label: &str) -> PathBuf {
        let sequence = TEST_SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "markdown-studio-pandoc-test-{}-{}-{}",
            label,
            std::process::id(),
            sequence
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn make_request(target_path: &str, format: &str) -> PandocExportRequest {
        PandocExportRequest {
            markdown: "# Title\n\nHello".to_string(),
            target_path: target_path.to_string(),
            format: format.to_string(),
            title: Some("测试文档".to_string()),
            custom_path: None,
            resource_paths: Vec::new(),
            extensions: PandocExtensionOptions::default(),
            css_path: None,
            template_path: None,
            job_id: None,
        }
    }

    #[test]
    fn parses_pandoc_version_lines() {
        assert_eq!(
            parse_pandoc_version_output("pandoc 3.1.2\nFeatures: +server").as_deref(),
            Some("3.1.2")
        );
        assert_eq!(
            parse_pandoc_version_output("pandoc.exe 2.19.2.1").as_deref(),
            Some("2.19.2.1")
        );
        assert_eq!(parse_pandoc_version_output("not pandoc\npandoc 3.0").as_deref(), Some("3.0"));
        assert_eq!(parse_pandoc_version_output("pandoc unknown"), None);
        assert_eq!(parse_pandoc_version_output(""), None);
    }

    #[test]
    fn enforces_minimum_supported_pandoc_version() {
        assert!(is_pandoc_version_supported("2.11"));
        assert!(is_pandoc_version_supported("3.1.2"));
        assert!(!is_pandoc_version_supported("2.9.2.1"));
        assert!(!is_pandoc_version_supported("invalid"));
    }

    #[test]
    fn builds_from_format_from_extension_flags() {
        assert_eq!(
            build_pandoc_from_format(&PandocExtensionOptions::default()),
            "markdown"
        );
        assert_eq!(
            build_pandoc_from_format(&PandocExtensionOptions {
                highlight: true,
                superscript: true,
                subscript: true,
                definition_list: true,
            }),
            "markdown+superscript+subscript+definition_lists"
        );
    }

    #[test]
    fn whitelists_pandoc_export_formats() {
        assert!(pandoc_format_spec("docx").is_ok());
        assert!(pandoc_format_spec("epub").is_ok());
        assert!(pandoc_format_spec("latex").is_ok());
        let error = pandoc_format_spec("pdf").err().unwrap();
        assert!(error.contains("不支持的 Pandoc 导出格式"));
    }

    #[test]
    fn builds_safe_export_arguments_and_rejects_invalid_resource_files() {
        let dir = test_dir("args");
        let css = dir.join("style.css");
        let template = dir.join("template.html");
        fs::write(&css, "body{}").unwrap();
        fs::write(&template, "<html>$body$</html>").unwrap();
        let input = dir.join("input.md");
        let output = dir.join("output.epub");

        let spec = pandoc_format_spec("epub").unwrap();
        let mut request = make_request("target.epub", "epub");
        request.extensions.superscript = true;
        request.extensions.definition_list = true;
        request.css_path = Some(css.to_string_lossy().into_owned());
        request.template_path = Some(template.to_string_lossy().into_owned());
        request.resource_paths = vec![
            dir.to_string_lossy().into_owned(),
            dir.to_string_lossy().into_owned(),
            dir.join("missing").to_string_lossy().into_owned(),
        ];
        request.title = Some("标题\n换行".to_string());

        let args = build_pandoc_export_args(&request, &input, &output, &spec).unwrap();
        assert!(args.contains(&"markdown+superscript+definition_lists".to_string()));
        assert!(args.windows(2).any(|pair| pair == ["--to", "epub"]));
        assert!(args.contains(&"--standalone".to_string()));
        assert!(args.windows(2).any(|pair| pair == ["--output", output.to_string_lossy().as_ref()]));
        assert!(args.windows(2).any(|pair| pair == ["--metadata", "title=标题换行"]));
        assert!(args.windows(2).any(|pair| pair[0] == "--css"));
        assert!(args.windows(2).any(|pair| pair[0] == "--template"));
        assert_eq!(args.last().map(String::as_str), Some(input.to_string_lossy().as_ref()));

        let docx_spec = pandoc_format_spec("docx").unwrap();
        let docx_args = build_pandoc_export_args(&request, &input, &dir.join("output.docx"), &docx_spec);
        assert!(docx_args.is_err());
        request.css_path = None;
        let docx_args = build_pandoc_export_args(&request, &input, &dir.join("output.docx"), &docx_spec).unwrap();
        assert!(docx_args.windows(2).any(|pair| pair[0] == "--reference-doc"));
        assert!(!docx_args.contains(&"--standalone".to_string()));

        request.template_path = Some(dir.join("missing-template").to_string_lossy().into_owned());
        let missing = build_pandoc_export_args(&request, &input, &output, &spec).unwrap_err();
        assert!(missing.contains("模板文件不存在或不是文件"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn reports_unavailable_when_custom_pandoc_path_is_missing() {
        let dir = test_dir("missing");
        let missing = dir.join("no-such-pandoc.exe");
        let detection = detect_pandoc_blocking(Some(missing.to_string_lossy().into_owned()));
        assert!(!detection.available);
        assert!(!detection.supported);
        assert!(detection.error.unwrap().contains("不存在"));

        let mut request = make_request(
            &dir.join("out.docx").to_string_lossy(),
            "docx",
        );
        request.custom_path = Some(missing.to_string_lossy().into_owned());
        let error = export_with_pandoc_blocking(request).unwrap_err();
        assert!(error.contains("不存在"));
        assert!(!dir.join("out.docx").exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn rejects_invalid_export_requests_before_running_pandoc() {
        let dir = test_dir("invalid");
        let empty = export_with_pandoc_blocking(make_request("   ", "docx")).unwrap_err();
        assert!(empty.contains("导出目标路径为空"));
        let bad_format = export_with_pandoc_blocking(make_request(
            &dir.join("out.pdf").to_string_lossy(),
            "pdf",
        ))
        .unwrap_err();
        assert!(bad_format.contains("不支持的 Pandoc 导出格式"));
        fs::create_dir_all(dir.join("folder")).unwrap();
        let dir_target = export_with_pandoc_blocking(make_request(
            &dir.join("folder").to_string_lossy(),
            "docx",
        ))
        .unwrap_err();
        assert!(dir_target.contains("目录"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn times_out_and_terminates_long_running_processes() {
        let scratch = test_dir("timeout");
        let command = {
            #[cfg(target_os = "windows")]
            {
                let mut command = Command::new("cmd");
                command.args(["/C", "ping", "-n", "6", "127.0.0.1"]);
                command
            }
            #[cfg(not(target_os = "windows"))]
            {
                let mut command = Command::new("sh");
                command.args(["-c", "sleep 5"]);
                command
            }
        };
        let result = spawn_captured(command, Duration::from_millis(200), &|| false, &scratch);
        let error = result.err().unwrap();
        assert!(error.contains("超时"));
        fs::remove_dir_all(&scratch).unwrap();
    }

    #[cfg(windows)]
    fn write_fake_pandoc_script(dir: &Path, name: &str, body: &str) -> PathBuf {
        let path = dir.join(name);
        fs::write(&path, body).unwrap();
        path
    }

    #[cfg(unix)]
    fn write_fake_pandoc_script(dir: &Path, name: &str, body: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let path = dir.join(name);
        fs::write(&path, body).unwrap();
        let mut permissions = fs::metadata(&path).unwrap().permissions();
        permissions.set_mode(0o755);
        fs::set_permissions(&path, permissions).unwrap();
        path
    }

    #[cfg(windows)]
    const FAKE_PANDOC_OK: &str = "@echo off\r\nsetlocal enabledelayedexpansion\r\nif \"%~1\"==\"--version\" (\r\n  echo pandoc 3.1.2\r\n  exit /b 0\r\n)\r\nset OUT=\r\n:loop\r\nif \"%~1\"==\"\" goto done\r\nif \"%~1\"==\"--output\" (\r\n  set \"OUT=%~2\"\r\n  shift\r\n)\r\nshift\r\ngoto loop\r\n:done\r\nif \"%OUT%\"==\"\" exit /b 2\r\necho fake-output> \"%OUT%\"\r\nexit /b 0\r\n";

    #[cfg(unix)]
    const FAKE_PANDOC_OK: &str = "#!/bin/sh\nif [ \"$1\" = \"--version\" ]; then\n  echo 'pandoc 3.1.2'\n  exit 0\nfi\nout=''\nwhile [ $# -gt 0 ]; do\n  if [ \"$1\" = \"--output\" ]; then\n    out=\"$2\"\n    shift\n  fi\n  shift\ndone\n[ -n \"$out\" ] || exit 2\nprintf 'fake-output' > \"$out\"\n";

    #[cfg(windows)]
    const FAKE_PANDOC_FAIL: &str = "@echo off\r\nif \"%~1\"==\"--version\" (\r\n  echo pandoc 3.1.2\r\n  exit /b 0\r\n)\r\necho pandoc failed 1>&2\r\nexit /b 3\r\n";

    #[cfg(unix)]
    const FAKE_PANDOC_FAIL: &str = "#!/bin/sh\nif [ \"$1\" = \"--version\" ]; then\n  echo 'pandoc 3.1.2'\n  exit 0\nfi\necho 'pandoc failed' 1>&2\nexit 3\n";

    #[cfg(windows)]
    const FAKE_PANDOC_OLD: &str = "@echo off\r\necho pandoc 2.9.2\r\nexit /b 0\r\n";

    #[cfg(unix)]
    const FAKE_PANDOC_OLD: &str = "#!/bin/sh\necho 'pandoc 2.9.2'\nexit 0\n";

    #[test]
    fn detects_and_exports_with_fake_pandoc_in_chinese_and_space_path() {
        let dir = test_dir("fake-ok").join("中文 路径");
        fs::create_dir_all(&dir).unwrap();
        let script_name = if cfg!(windows) { "fake-pandoc.cmd" } else { "fake-pandoc.sh" };
        let script = write_fake_pandoc_script(&dir, script_name, FAKE_PANDOC_OK);

        let detection = detect_pandoc_blocking(Some(script.to_string_lossy().into_owned()));
        assert!(detection.available);
        assert!(detection.supported);
        assert_eq!(detection.version.as_deref(), Some("3.1.2"));
        assert_eq!(detection.source.as_deref(), Some("custom"));
        assert!(detection.error.is_none());

        let target = dir.join("导出 文档.docx");
        fs::write(&target, "old-content").unwrap();
        let mut request = make_request(&target.to_string_lossy(), "docx");
        request.custom_path = Some(script.to_string_lossy().into_owned());
        request.job_id = Some("job-fake-ok".to_string());
        let result = export_with_pandoc_blocking(request).unwrap();
        assert_eq!(result.format, "docx");
        assert_eq!(fs::read_to_string(&target).unwrap().trim(), "fake-output");
        let leftover_temp = fs::read_dir(&dir)
            .unwrap()
            .filter_map(Result::ok)
            .any(|entry| entry.file_name().to_string_lossy().ends_with(".ms.tmp"));
        assert!(!leftover_temp);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn reports_pandoc_failure_and_preserves_existing_target() {
        let dir = test_dir("fake-fail");
        let script_name = if cfg!(windows) { "fake-pandoc-fail.cmd" } else { "fake-pandoc-fail.sh" };
        let script = write_fake_pandoc_script(&dir, script_name, FAKE_PANDOC_FAIL);
        let target = dir.join("existing.epub");
        fs::write(&target, "keep-me").unwrap();
        let mut request = make_request(&target.to_string_lossy(), "epub");
        request.custom_path = Some(script.to_string_lossy().into_owned());
        let error = export_with_pandoc_blocking(request).unwrap_err();
        assert!(error.contains("Pandoc 导出失败（退出码 3）"));
        assert!(error.contains("pandoc failed"));
        assert_eq!(fs::read_to_string(&target).unwrap(), "keep-me");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn rejects_outdated_pandoc_and_cleans_temp_directories() {
        let dir = test_dir("fake-old");
        let script_name = if cfg!(windows) { "fake-pandoc-old.cmd" } else { "fake-pandoc-old.sh" };
        let script = write_fake_pandoc_script(&dir, script_name, FAKE_PANDOC_OLD);
        let detection = detect_pandoc_blocking(Some(script.to_string_lossy().into_owned()));
        assert!(detection.available);
        assert!(!detection.supported);
        assert!(detection.error.unwrap().contains("版本过旧"));

        let target = dir.join("old.docx");
        let mut request = make_request(&target.to_string_lossy(), "docx");
        request.custom_path = Some(script.to_string_lossy().into_owned());
        let error = export_with_pandoc_blocking(request).unwrap_err();
        assert!(error.contains("版本过旧"));
        assert!(!target.exists());

        let guard = TempDirGuard::create("cleanup-test").unwrap();
        let guard_path = guard.path.clone();
        assert!(guard_path.is_dir());
        drop(guard);
        assert!(!guard_path.exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn cancels_active_job_when_requested() {
        let dir = test_dir("cancel");
        let script_name = if cfg!(windows) { "fake-pandoc-slow.cmd" } else { "fake-pandoc-slow.sh" };
        let body = if cfg!(windows) {
            "@echo off\r\nif \"%~1\"==\"--version\" (\r\n  echo pandoc 3.1.2\r\n  exit /b 0\r\n)\r\nping -n 4 127.0.0.1 > nul\r\nexit /b 0\r\n"
        } else {
            "#!/bin/sh\nif [ \"$1\" = \"--version\" ]; then\n  echo 'pandoc 3.1.2'\n  exit 0\nfi\nexec sleep 5\n"
        };
        let script = write_fake_pandoc_script(&dir, script_name, body);
        let target = dir.join("slow.docx");
        let mut request = make_request(&target.to_string_lossy(), "docx");
        request.custom_path = Some(script.to_string_lossy().into_owned());
        request.job_id = Some("job-cancel-test".to_string());

        let cancelled = Arc::new(AtomicBool::new(false));
        let canceller = cancelled.clone();
        let handle = std::thread::spawn(move || {
            let started = Instant::now();
            while started.elapsed() < Duration::from_secs(5) {
                let ok = active_jobs()
                    .lock()
                    .map(|jobs| jobs.contains("job-cancel-test"))
                    .unwrap_or(false);
                if ok {
                    canceller.store(true, Ordering::SeqCst);
                    assert!(cancel_pandoc_export("job-cancel-test".to_string()));
                    return;
                }
                std::thread::sleep(Duration::from_millis(10));
            }
        });
        let error = export_with_pandoc_blocking(request).unwrap_err();
        handle.join().unwrap();
        assert!(cancelled.load(Ordering::SeqCst));
        assert!(error.contains("已取消 Pandoc 导出"));
        assert!(!target.exists());
        assert!(!cancel_pandoc_export("job-cancel-test".to_string()));
        fs::remove_dir_all(&dir).unwrap();
    }
}
