use base64::Engine as _;
use serde::Serialize;
use std::fs::{self, File, OpenOptions};
use std::io::Read;
use std::net::IpAddr;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedImageResult {
    pub markdown_path: String,
    pub absolute_path: String,
}

const ALLOWED_IMAGE_EXTS: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "avif", "svg"];
const MAX_REMOTE_IMAGE_BYTES: usize = 20 * 1024 * 1024;
const MAX_EMBEDDED_IMAGE_BYTES: u64 = 50 * 1024 * 1024;

fn image_mime_for_extension(ext: &str) -> Option<&'static str> {
    match ext {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "avif" => Some("image/avif"),
        "svg" => Some("image/svg+xml"),
        _ => None,
    }
}

fn sanitize_stem(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('-');
    if trimmed.is_empty() {
        "image".to_string()
    } else {
        trimmed.chars().take(40).collect()
    }
}

fn unique_timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn resolve_assets_dir(
    app: &AppHandle,
    doc_path: Option<&str>,
    workspace_path: Option<&str>,
) -> Result<(PathBuf, bool), String> {
    if let Some(doc) = doc_path.filter(|s| !s.trim().is_empty()) {
        let doc_parent = Path::new(doc)
            .parent()
            .ok_or_else(|| "无法解析文档所在目录".to_string())?;
        return Ok((doc_parent.join("assets"), true));
    }

    if let Some(ws) = workspace_path.filter(|s| !s.trim().is_empty()) {
        return Ok((Path::new(ws).join("assets"), true));
    }

    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("无法获取缓存目录: {}", e))?;
    Ok((cache_dir.join("draft-assets"), false))
}

fn build_unique_target(assets_dir: &Path, stem: &str, ext: &str) -> PathBuf {
    let candidate = assets_dir.join(format!("{}.{}", stem, ext));
    if !candidate.exists() {
        return candidate;
    }
    let ts = unique_timestamp();
    assets_dir.join(format!("{}-{}.{}", stem, ts, ext))
}

#[tauri::command]
pub fn save_image_bytes(
    app: AppHandle,
    bytes: Vec<u8>,
    file_name: String,
    doc_path: Option<String>,
    workspace_path: Option<String>,
) -> Result<SavedImageResult, String> {
    let orig = Path::new(&file_name);
    let ext = orig
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("png")
        .to_ascii_lowercase();

    if !ALLOWED_IMAGE_EXTS.contains(&ext.as_str()) {
        return Err(format!("不支持的图片格式: .{}", ext));
    }

    let stem = orig
        .file_stem()
        .and_then(|s| s.to_str())
        .map(sanitize_stem)
        .unwrap_or_else(|| format!("img-{}", unique_timestamp()));

    let (assets_dir, use_relative) =
        resolve_assets_dir(&app, doc_path.as_deref(), workspace_path.as_deref())?;
    fs::create_dir_all(&assets_dir).map_err(|e| format!("创建图片目录失败: {}", e))?;

    let target = build_unique_target(&assets_dir, &stem, &ext);
    fs::write(&target, &bytes).map_err(|e| format!("保存图片失败: {}", e))?;

    let final_name = target
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| "无效的图片文件名".to_string())?;
    let abs_str = target.to_string_lossy().to_string();
    let md_path = if use_relative {
        format!("./assets/{}", final_name)
    } else {
        abs_str.clone()
    };

    Ok(SavedImageResult {
        markdown_path: md_path,
        absolute_path: abs_str,
    })
}

/// Read a local image referenced by Markdown and encode it as a data URL for
/// standalone HTML/PDF export. The UI resolves the Markdown destination to an
/// absolute path before calling this command.
#[tauri::command]
pub fn read_image_as_data_url(path: String) -> Result<String, String> {
    let file_path = Path::new(&path);
    if !file_path.is_file() {
        return Err(format!("图片文件不存在: {}", path));
    }

    let ext = file_path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let mime =
        image_mime_for_extension(&ext).ok_or_else(|| format!("不支持的图片格式: .{}", ext))?;

    let metadata =
        fs::metadata(file_path).map_err(|error| format!("读取图片信息失败: {}", error))?;
    if metadata.len() > MAX_EMBEDDED_IMAGE_BYTES {
        return Err("图片超过 50 MB，无法内嵌导出".to_string());
    }

    let bytes = fs::read(file_path).map_err(|error| format!("读取图片失败: {}", error))?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:{};base64,{}", mime, encoded))
}

fn is_allowed_remote_image_url(url: &reqwest::Url) -> bool {
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return false;
    }

    let Some(host) = url.host_str() else {
        return false;
    };
    let normalized_host = host
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim_end_matches('.')
        .to_ascii_lowercase();

    // reqwest/url may expose bracketed IPv6 host text. Reject the loopback
    // literal explicitly before IP parsing as a defense-in-depth check.
    if normalized_host == "::1" {
        return false;
    }

    if normalized_host == "localhost"
        || normalized_host.ends_with(".localhost")
        || normalized_host.ends_with(".local")
        || normalized_host.ends_with(".internal")
    {
        return false;
    }

    if let Ok(ip) = normalized_host.parse::<IpAddr>() {
        return match ip {
            IpAddr::V4(ipv4) => {
                !ipv4.is_private()
                    && !ipv4.is_loopback()
                    && !ipv4.is_link_local()
                    && !ipv4.is_unspecified()
                    && !ipv4.is_multicast()
            }
            IpAddr::V6(ipv6) => {
                // URL parsers may canonicalize dotted IPv4-mapped IPv6 hosts
                // (for example, ::ffff:192.168.1.10) into hexadecimal form.
                // Check the mapped representation explicitly before the broader
                // compatibility conversion so private IPv4 targets cannot bypass
                // the IPv4 address restrictions.
                if let Some(mapped_ipv4) = ipv6.to_ipv4_mapped().or_else(|| ipv6.to_ipv4()) {
                    !mapped_ipv4.is_private()
                        && !mapped_ipv4.is_loopback()
                        && !mapped_ipv4.is_link_local()
                        && !mapped_ipv4.is_unspecified()
                        && !mapped_ipv4.is_multicast()
                } else {
                    !ipv6.is_loopback()
                        && !ipv6.is_unique_local()
                        && !ipv6.is_unicast_link_local()
                        && !ipv6.is_unspecified()
                        && !ipv6.is_multicast()
                }
            }
        };
    }

    // Reject single-label intranet hostnames even when they are not named
    // localhost; public image hosts normally use a fully qualified domain.
    normalized_host.contains('.') || normalized_host.contains(':')
}

fn extension_for_image_content_type(content_type: &str) -> Option<&'static str> {
    let mime = content_type
        .split(';')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();

    match mime.as_str() {
        "image/png" | "image/x-png" => Some("png"),
        "image/jpeg" | "image/jpg" => Some("jpg"),
        "image/gif" => Some("gif"),
        "image/webp" => Some("webp"),
        "image/avif" => Some("avif"),
        "image/svg+xml" => Some("svg"),
        _ => None,
    }
}

/// Download a remote image copied from a webpage and persist it next to the
/// Markdown document. This is intentionally a paste-only operation: existing
/// remote Markdown image URLs are not downloaded when a document is opened.
#[tauri::command]
pub async fn download_remote_image_to_assets(
    app: AppHandle,
    url: String,
    doc_path: Option<String>,
    workspace_path: Option<String>,
) -> Result<SavedImageResult, String> {
    if url.len() > 4096 {
        return Err("图片地址过长，已取消下载".to_string());
    }

    let parsed_url =
        reqwest::Url::parse(&url).map_err(|error| format!("无效的图片地址: {}", error))?;
    if !is_allowed_remote_image_url(&parsed_url) {
        return Err("仅支持从公开 HTTP(S) 图片地址下载；本机或内网地址已被阻止".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 5 || !is_allowed_remote_image_url(attempt.url()) {
                attempt.stop()
            } else {
                attempt.follow()
            }
        }))
        .build()
        .map_err(|error| format!("创建图片下载客户端失败: {}", error))?;

    let mut response = client
        .get(parsed_url)
        .header(
            reqwest::header::ACCEPT,
            "image/avif,image/webp,image/png,image/jpeg,image/gif,image/svg+xml;q=0.9,*/*;q=0.5",
        )
        .send()
        .await
        .map_err(|error| format!("下载网页图片失败: {}", error))?;

    if !response.status().is_success() {
        return Err(format!("图片服务器返回 HTTP {}", response.status()));
    }
    if !is_allowed_remote_image_url(response.url()) {
        return Err("图片重定向到了不允许访问的地址".to_string());
    }

    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();
    let extension = extension_for_image_content_type(content_type)
        .ok_or_else(|| format!("服务器返回的内容不是支持的图片格式: {}", content_type))?;

    if response
        .content_length()
        .is_some_and(|length| length > MAX_REMOTE_IMAGE_BYTES as u64)
    {
        return Err("图片超过 20 MB，已取消下载".to_string());
    }

    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| format!("读取网页图片失败: {}", error))?
    {
        if bytes.len().saturating_add(chunk.len()) > MAX_REMOTE_IMAGE_BYTES {
            return Err("图片超过 20 MB，已取消下载".to_string());
        }
        bytes.extend_from_slice(&chunk);
    }

    if bytes.is_empty() {
        return Err("图片内容为空，未创建本地附件".to_string());
    }

    save_image_bytes(
        app,
        bytes,
        format!("pasted-web-image.{}", extension),
        doc_path,
        workspace_path,
    )
}

#[tauri::command]
pub fn copy_image_to_assets(
    app: AppHandle,
    source_path: String,
    doc_path: Option<String>,
    workspace_path: Option<String>,
) -> Result<SavedImageResult, String> {
    let src = Path::new(&source_path);
    if !src.exists() {
        return Err(format!("图片文件不存在: {}", source_path));
    }

    let bytes = fs::read(src).map_err(|e| format!("读取图片失败: {}", e))?;
    let file_name = src
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("image.png")
        .to_string();

    save_image_bytes(app, bytes, file_name, doc_path, workspace_path)
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopiedAssetsResult {
    pub copied_files: usize,
    pub reused_files: usize,
}

fn collect_image_assets(
    root: &Path,
    current: &Path,
    depth: usize,
    files: &mut Vec<PathBuf>,
) -> Result<(), String> {
    if depth > 16 {
        return Err("图片附件目录层级超过限制，已取消迁移".to_string());
    }

    let entries = fs::read_dir(current)
        .map_err(|error| format!("读取图片附件目录失败 ({}): {}", current.display(), error))?;
    for entry in entries {
        let entry = entry.map_err(|error| format!("读取图片附件条目失败: {}", error))?;
        let path = entry.path();
        let file_type = entry
            .file_type()
            .map_err(|error| format!("读取图片附件类型失败 ({}): {}", path.display(), error))?;

        // Never follow symlinks while migrating user-controlled attachment folders.
        if file_type.is_symlink() {
            continue;
        }
        if file_type.is_dir() {
            collect_image_assets(root, &path, depth + 1, files)?;
        } else if file_type.is_file() {
            let extension = path
                .extension()
                .and_then(|value| value.to_str())
                .unwrap_or_default()
                .to_ascii_lowercase();
            if ALLOWED_IMAGE_EXTS.contains(&extension.as_str()) {
                let relative = path
                    .strip_prefix(root)
                    .map_err(|error| format!("解析图片附件相对路径失败: {}", error))?;
                files.push(relative.to_path_buf());
            }
        }
    }
    Ok(())
}

fn files_are_identical(left: &Path, right: &Path) -> Result<bool, String> {
    let mut left_file = File::open(left)
        .map_err(|error| format!("读取源图片失败 ({}): {}", left.display(), error))?;
    let mut right_file = File::open(right)
        .map_err(|error| format!("读取目标图片失败 ({}): {}", right.display(), error))?;
    let mut left_buffer = [0_u8; 8192];
    let mut right_buffer = [0_u8; 8192];

    loop {
        let left_len = left_file
            .read(&mut left_buffer)
            .map_err(|error| format!("读取源图片失败 ({}): {}", left.display(), error))?;
        let right_len = right_file
            .read(&mut right_buffer)
            .map_err(|error| format!("读取目标图片失败 ({}): {}", right.display(), error))?;
        if left_len != right_len || left_buffer[..left_len] != right_buffer[..right_len] {
            return Ok(false);
        }
        if left_len == 0 {
            return Ok(true);
        }
    }
}

fn ensure_safe_asset_destination(root: &Path, relative: &Path) -> Result<(), String> {
    let mut current = root.to_path_buf();
    if let Ok(metadata) = fs::symlink_metadata(&current) {
        if metadata.file_type().is_symlink() || !metadata.is_dir() {
            return Err(format!(
                "目标附件目录不是安全的普通目录: {}",
                current.display()
            ));
        }
    }

    if let Some(parent) = relative.parent() {
        for component in parent.components() {
            current.push(component.as_os_str());
            match fs::symlink_metadata(&current) {
                Ok(metadata) => {
                    if metadata.file_type().is_symlink() || !metadata.is_dir() {
                        return Err(format!(
                            "目标附件路径包含符号链接或非目录: {}",
                            current.display()
                        ));
                    }
                }
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => break,
                Err(error) => {
                    return Err(format!(
                        "检查目标附件目录失败 ({}): {}",
                        current.display(),
                        error
                    ));
                }
            }
        }
    }
    Ok(())
}

fn copy_image_assets_directory(
    source_dir: &Path,
    target_dir: &Path,
) -> Result<CopiedAssetsResult, String> {
    let source_metadata = match fs::symlink_metadata(source_dir) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(CopiedAssetsResult::default());
        }
        Err(error) => return Err(format!("读取源图片附件目录失败: {}", error)),
    };
    if source_metadata.file_type().is_symlink() || !source_metadata.is_dir() {
        return Err("源图片附件路径不是安全的普通目录".to_string());
    }

    if source_dir == target_dir {
        return Ok(CopiedAssetsResult::default());
    }
    if target_dir.exists()
        && fs::canonicalize(source_dir)
            .ok()
            .zip(fs::canonicalize(target_dir).ok())
            .is_some_and(|(source, target)| source == target)
    {
        return Ok(CopiedAssetsResult::default());
    }

    let mut relative_files = Vec::new();
    collect_image_assets(source_dir, source_dir, 0, &mut relative_files)?;
    relative_files.sort();

    // Preflight every destination before copying anything. Existing files are
    // reusable only when their bytes are identical; conflicting assets abort.
    let mut pending = Vec::new();
    let mut reused_files = 0;
    for relative in relative_files {
        let source = source_dir.join(&relative);
        let target = target_dir.join(&relative);
        ensure_safe_asset_destination(target_dir, &relative)?;

        match fs::symlink_metadata(&target) {
            Ok(metadata) => {
                if metadata.file_type().is_symlink() || !metadata.is_file() {
                    return Err(format!(
                        "目标附件路径已被非普通文件占用: {}",
                        target.display()
                    ));
                }
                if !files_are_identical(&source, &target)? {
                    return Err(format!(
                        "另存为目标目录已存在同名但内容不同的图片「{}」，为避免覆盖已取消保存",
                        relative.display()
                    ));
                }
                reused_files += 1;
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                pending.push((source, target));
            }
            Err(error) => {
                return Err(format!(
                    "检查目标图片失败 ({}): {}",
                    target.display(),
                    error
                ));
            }
        }
    }

    let mut created_files = Vec::new();
    for (source, target) in &pending {
        let result = (|| -> Result<(), String> {
            let parent = target
                .parent()
                .ok_or_else(|| "无法解析目标图片目录".to_string())?;
            fs::create_dir_all(parent)
                .map_err(|error| format!("创建目标图片目录失败: {}", error))?;
            let mut source_file = File::open(source)
                .map_err(|error| format!("读取源图片失败 ({}): {}", source.display(), error))?;
            let mut destination = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(target)
                .map_err(|error| format!("创建目标图片失败 ({}): {}", target.display(), error))?;
            created_files.push(target.clone());
            std::io::copy(&mut source_file, &mut destination)
                .map_err(|error| format!("写入目标图片失败 ({}): {}", target.display(), error))?;
            destination
                .sync_all()
                .map_err(|error| format!("刷新目标图片失败 ({}): {}", target.display(), error))?;
            Ok(())
        })();

        if let Err(error) = result {
            for created in &created_files {
                let _ = fs::remove_file(created);
            }
            return Err(error);
        }
    }

    Ok(CopiedAssetsResult {
        copied_files: created_files.len(),
        reused_files,
    })
}

#[tauri::command]
pub fn copy_document_assets_for_save_as(
    source_doc_path: Option<String>,
    workspace_path: Option<String>,
    target_doc_path: String,
) -> Result<CopiedAssetsResult, String> {
    let source_base = source_doc_path
        .filter(|path| !path.trim().is_empty())
        .and_then(|path| Path::new(&path).parent().map(Path::to_path_buf))
        .or_else(|| {
            workspace_path
                .filter(|path| !path.trim().is_empty())
                .map(PathBuf::from)
        });

    let Some(source_base) = source_base else {
        // Unsaved documents without a workspace use an absolute cache path;
        // that reference remains valid after Save As.
        return Ok(CopiedAssetsResult::default());
    };

    let target_parent = Path::new(&target_doc_path)
        .parent()
        .ok_or_else(|| "无法解析另存为目标文档目录".to_string())?;
    copy_image_assets_directory(&source_base.join("assets"), &target_parent.join("assets"))
}

#[cfg(test)]
mod remote_image_import_tests {
    use super::{
        copy_image_assets_directory, extension_for_image_content_type, is_allowed_remote_image_url,
        read_image_as_data_url,
    };
    use base64::Engine as _;
    use std::fs;

    fn test_dir(label: &str) -> std::path::PathBuf {
        use std::sync::atomic::{AtomicU64, Ordering};
        static SEQUENCE: AtomicU64 = AtomicU64::new(0);
        let id = SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "markdown-studio-image-migration-{}-{}-{}",
            std::process::id(),
            label,
            id
        ));
        std::fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn migrates_nested_assets_and_reuses_identical_destination_files() {
        let root = test_dir("merge");
        let source = root.join("source/assets");
        let target = root.join("target/assets");
        std::fs::create_dir_all(source.join("nested")).unwrap();
        std::fs::create_dir_all(&target).unwrap();
        std::fs::write(source.join("logo.png"), b"logo").unwrap();
        std::fs::write(source.join("nested/diagram.webp"), b"diagram").unwrap();
        std::fs::write(target.join("logo.png"), b"logo").unwrap();

        let result = copy_image_assets_directory(&source, &target).unwrap();

        assert_eq!(result.copied_files, 1);
        assert_eq!(result.reused_files, 1);
        assert_eq!(
            std::fs::read(target.join("nested/diagram.webp")).unwrap(),
            b"diagram"
        );
        assert_eq!(std::fs::read(target.join("logo.png")).unwrap(), b"logo");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rejects_conflicting_asset_names_before_copying_any_file() {
        let root = test_dir("conflict");
        let source = root.join("source/assets");
        let target = root.join("target/assets");
        std::fs::create_dir_all(&source).unwrap();
        std::fs::create_dir_all(&target).unwrap();
        std::fs::write(source.join("a.png"), b"new image").unwrap();
        std::fs::write(source.join("z.png"), b"source version").unwrap();
        std::fs::write(target.join("z.png"), b"destination version").unwrap();

        let error = copy_image_assets_directory(&source, &target).unwrap_err();

        assert!(error.contains("同名但内容不同"));
        assert!(!target.join("a.png").exists());
        assert_eq!(
            std::fs::read(target.join("z.png")).unwrap(),
            b"destination version"
        );
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn missing_source_assets_are_a_safe_noop() {
        let root = test_dir("missing");
        let result =
            copy_image_assets_directory(&root.join("source/assets"), &root.join("target/assets"))
                .unwrap();

        assert_eq!(result.copied_files, 0);
        assert_eq!(result.reused_files, 0);
        assert!(!root.join("target/assets").exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn only_allows_public_http_image_hosts() {
        for url in [
            "https://th.bing.com/th/id/example",
            "http://images.example.com/photo.jpg",
            "https://[2606:4700:4700::1111]/image.png",
        ] {
            assert!(is_allowed_remote_image_url(
                &reqwest::Url::parse(url).unwrap()
            ));
        }

        for url in [
            "file:///C:/Windows/win.ini",
            "ftp://example.com/image.png",
            "http://localhost/image.png",
            "http://127.0.0.1/image.png",
            "http://192.168.1.10/image.png",
            "http://10.0.0.2/image.png",
            "http://printer.local/image.png",
            "http://intranet/image.png",
            "http://[::1]/image.png",
            "http://[::ffff:192.168.1.10]/image.png",
            "https://user:password@example.com/image.png",
        ] {
            let parsed = reqwest::Url::parse(url).unwrap();
            assert!(
                !is_allowed_remote_image_url(&parsed),
                "unexpectedly allowed remote image URL: {url} (parsed host: {:?})",
                parsed.host_str()
            );
        }
    }

    #[test]
    fn reads_supported_local_image_as_data_url() {
        let temp = std::env::temp_dir().join(format!(
            "markdown-studio-export-test-{}.png",
            std::process::id()
        ));
        let bytes = [0x89_u8, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
        fs::write(&temp, bytes).unwrap();

        let data = read_image_as_data_url(temp.to_string_lossy().into_owned()).unwrap();
        assert!(data.starts_with("data:image/png;base64,"));
        let encoded = data.strip_prefix("data:image/png;base64,").unwrap();
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .unwrap();
        assert_eq!(decoded, bytes);

        std::fs::remove_file(&temp).unwrap();
    }

    #[test]
    fn rejects_unsupported_image_extension_for_export() {
        let temp = std::env::temp_dir().join(format!(
            "markdown-studio-export-test-{}.txt",
            std::process::id()
        ));
        fs::write(&temp, b"not an image").unwrap();

        let error = read_image_as_data_url(temp.to_string_lossy().into_owned()).unwrap_err();
        assert!(error.contains("不支持的图片格式"));

        std::fs::remove_file(&temp).unwrap();
    }

    #[test]
    fn maps_only_supported_image_content_types() {
        assert_eq!(extension_for_image_content_type("image/jpeg"), Some("jpg"));
        assert_eq!(
            extension_for_image_content_type("image/png; charset=binary"),
            Some("png")
        );
        assert_eq!(extension_for_image_content_type("image/webp"), Some("webp"));
        assert_eq!(extension_for_image_content_type("text/html"), None);
        assert_eq!(
            extension_for_image_content_type("application/octet-stream"),
            None
        );
    }
}
