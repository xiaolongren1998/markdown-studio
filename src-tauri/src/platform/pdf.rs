use serde::Serialize;
use tauri::AppHandle;

#[cfg(target_os = "windows")]
use std::collections::HashMap;
#[cfg(target_os = "windows")]
use std::fs;
#[cfg(target_os = "windows")]
use std::os::windows::ffi::OsStrExt;
#[cfg(any(target_os = "windows", test))]
use std::path::{Path, PathBuf};
#[cfg(target_os = "windows")]
use std::sync::atomic::{AtomicU64, Ordering};
#[cfg(target_os = "windows")]
use std::sync::{Mutex, OnceLock};
#[cfg(target_os = "windows")]
use tauri::webview::{PageLoadEvent, PlatformWebview};
#[cfg(target_os = "windows")]
use tauri::{Emitter, Manager, Url, WebviewUrl, WebviewWindowBuilder};

#[cfg(target_os = "windows")]
static PDF_EXPORT_SEQUENCE: AtomicU64 = AtomicU64::new(0);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PdfExportFinishedPayload {
    job_id: String,
    success: bool,
    error: Option<String>,
}

#[derive(Clone, Copy)]
struct PdfPrintSettings {
    page_width_inches: f64,
    page_height_inches: f64,
    margin_inches: f64,
}

impl PdfPrintSettings {
    fn from_mm(page_width_mm: f64, page_height_mm: f64, margin_mm: f64) -> Result<Self, String> {
        if !page_width_mm.is_finite()
            || !page_height_mm.is_finite()
            || !margin_mm.is_finite()
            || page_width_mm <= 0.0
            || page_height_mm <= 0.0
            || margin_mm < 0.0
        {
            return Err("PDF 纸张或页边距参数无效".to_string());
        }
        if margin_mm * 2.0 >= page_width_mm.min(page_height_mm) {
            return Err("PDF 页边距过大，已取消导出".to_string());
        }
        Ok(Self {
            page_width_inches: page_width_mm / 25.4,
            page_height_inches: page_height_mm / 25.4,
            margin_inches: margin_mm / 25.4,
        })
    }
}

#[cfg(any(target_os = "windows", test))]
fn temp_pdf_path(target_path: &Path, sequence: u64) -> PathBuf {
    let file_name = target_path
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.is_empty())
        .unwrap_or("document.pdf");
    target_path.with_file_name(format!(
        ".{}.{}.{}.ms.pdf.tmp",
        file_name,
        std::process::id(),
        sequence
    ))
}

#[tauri::command]
pub async fn export_html_to_pdf(
    app: AppHandle,
    html: String,
    target_path: String,
    job_id: String,
    page_width_mm: f64,
    page_height_mm: f64,
    margin_mm: f64,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        export_html_to_pdf_windows(
            app,
            html,
            target_path,
            job_id,
            page_width_mm,
            page_height_mm,
            margin_mm,
        )
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (
            app,
            html,
            target_path,
            job_id,
            page_width_mm,
            page_height_mm,
            margin_mm,
        );
        Err("PDF_DIRECT_UNSUPPORTED：当前平台暂不支持直接保存 PDF".to_string())
    }
}

#[tauri::command]
pub fn cancel_pdf_export(app: AppHandle, job_id: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let job = pdf_export_jobs()
            .lock()
            .map_err(|_| "PDF 导出任务状态异常".to_string())?
            .remove(&job_id);
        if let Some(job) = job {
            cleanup_pdf_job_files(&job);
            let payload = PdfExportFinishedPayload {
                job_id: job.job_id.clone(),
                success: false,
                error: Some("已取消导出".to_string()),
            };
            let _ = app.emit("pdf-export-finished", payload);
            exit_hidden_window(&app, &job.label);
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, job_id);
    }
    Ok(())
}

#[cfg(target_os = "windows")]
#[derive(Clone)]
struct PdfExportJob {
    label: String,
    job_id: String,
    temp_html: PathBuf,
    temp_pdf: PathBuf,
    target_path: PathBuf,
}

#[cfg(target_os = "windows")]
fn pdf_export_jobs() -> &'static Mutex<HashMap<String, PdfExportJob>> {
    static JOBS: OnceLock<Mutex<HashMap<String, PdfExportJob>>> = OnceLock::new();
    JOBS.get_or_init(|| Mutex::new(HashMap::new()))
}

#[cfg(target_os = "windows")]
fn cleanup_pdf_job_files(job: &PdfExportJob) {
    let _ = fs::remove_file(&job.temp_html);
    let _ = fs::remove_file(&job.temp_pdf);
}

#[cfg(target_os = "windows")]
fn exit_hidden_window(app: &AppHandle, label: &str) {
    let close_app = app.clone();
    let close_label = label.to_string();
    let _ = app.run_on_main_thread(move || {
        if let Some(window) = close_app.get_webview_window(&close_label) {
            let _ = window.close();
        }
    });
}

/// Commits a finished print job: only when the job is still active (not
/// cancelled) is the temporary PDF atomically moved over the target path.
#[cfg(target_os = "windows")]
fn complete_pdf_export(app: &AppHandle, job_id: &str, print_result: Result<(), String>) {
    let job = pdf_export_jobs()
        .lock()
        .ok()
        .and_then(|mut jobs| jobs.remove(job_id));
    let Some(job) = job else {
        return;
    };
    let result = match print_result {
        Ok(()) => crate::platform::fs::replace_file(&job.temp_pdf, &job.target_path)
            .map_err(|error| format!("替换目标 PDF 文件失败: {}", error)),
        Err(error) => Err(error),
    };
    cleanup_pdf_job_files(&job);
    let payload = PdfExportFinishedPayload {
        job_id: job.job_id.clone(),
        success: result.is_ok(),
        error: result.err(),
    };
    let _ = app.emit("pdf-export-finished", payload);
    exit_hidden_window(app, &job.label);
}

#[cfg(target_os = "windows")]
fn export_html_to_pdf_windows(
    app: AppHandle,
    html: String,
    target_path: String,
    job_id: String,
    page_width_mm: f64,
    page_height_mm: f64,
    margin_mm: f64,
) -> Result<(), String> {
    if target_path.trim().is_empty() {
        return Err("PDF 保存路径为空".to_string());
    }
    let settings = PdfPrintSettings::from_mm(page_width_mm, page_height_mm, margin_mm)?;
    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|error| format!("无法获取缓存目录: {}", error))?;
    let export_dir = cache_dir.join("pdf-export");
    fs::create_dir_all(&export_dir).map_err(|error| format!("创建导出目录失败: {}", error))?;

    // Clean up temporary pages left behind by interrupted exports.
    if let Ok(entries) = fs::read_dir(&export_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if name.starts_with("export-") && name.ends_with(".html") {
                let _ = fs::remove_file(entry.path());
            }
        }
    }

    let sequence = PDF_EXPORT_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let temp_path = export_dir.join(format!("export-{}-{}.html", std::process::id(), sequence));
    fs::write(&temp_path, html.as_bytes())
        .map_err(|error| format!("写入临时导出页面失败: {}", error))?;

    let url = match Url::from_file_path(&temp_path) {
        Ok(url) => url,
        Err(()) => {
            let _ = fs::remove_file(&temp_path);
            return Err(format!("无法转换临时导出页面路径: {}", temp_path.display()));
        }
    };

    let target_path_buf = PathBuf::from(&target_path);
    let temp_pdf = temp_pdf_path(&target_path_buf, sequence);
    let label = format!("pdf-export-{}", sequence);
    let job = PdfExportJob {
        label: label.clone(),
        job_id: job_id.clone(),
        temp_html: temp_path.clone(),
        temp_pdf: temp_pdf.clone(),
        target_path: target_path_buf,
    };
    pdf_export_jobs()
        .lock()
        .map_err(|_| {
            let _ = fs::remove_file(&temp_path);
            "PDF 导出任务状态异常".to_string()
        })?
        .insert(job_id.clone(), job);

    let on_load_app = app.clone();
    let on_load_job = job_id.clone();
    let on_load_temp_html = temp_path.clone();
    let on_load_temp_pdf = temp_pdf.clone();

    let build_result = WebviewWindowBuilder::new(&app, &label, WebviewUrl::External(url))
        .title("PDF 导出")
        .visible(false)
        .focused(false)
        .decorations(false)
        .shadow(false)
        .skip_taskbar(true)
        .inner_size(1024.0, 1400.0)
        .on_page_load(move |window, payload| {
            if payload.event() != PageLoadEvent::Finished {
                return;
            }
            let app_inner = on_load_app.clone();
            let job_inner = on_load_job.clone();
            let temp_html_inner = on_load_temp_html.clone();
            let temp_pdf_inner = on_load_temp_pdf.clone();
            let app_for_print = app_inner.clone();
            let job_for_print = job_inner.clone();
            let temp_html_for_print = temp_html_inner.clone();
            let temp_pdf_for_print = temp_pdf_inner.clone();
            let with_result = window.with_webview(move |webview| {
                let print_result = print_webview_to_pdf(
                    &webview,
                    &temp_html_for_print,
                    &temp_pdf_for_print,
                    settings,
                    app_for_print.clone(),
                    job_for_print.clone(),
                );
                if let Err(error) = print_result {
                    complete_pdf_export(&app_for_print, &job_for_print, Err(error));
                }
            });
            if let Err(error) = with_result {
                complete_pdf_export(
                    &app_inner,
                    &job_inner,
                    Err(format!("启动 PDF 打印失败: {}", error)),
                );
            }
        })
        .build();

    if let Err(error) = build_result {
        let removed = pdf_export_jobs()
            .lock()
            .ok()
            .and_then(|mut jobs| jobs.remove(&job_id));
        if let Some(job) = removed {
            cleanup_pdf_job_files(&job);
        } else {
            let _ = fs::remove_file(&temp_path);
            let _ = fs::remove_file(&temp_pdf);
        }
        return Err(format!("创建 PDF 导出窗口失败: {}", error));
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn print_webview_to_pdf(
    webview: &PlatformWebview,
    temp_html: &Path,
    temp_pdf: &Path,
    settings: PdfPrintSettings,
    app: AppHandle,
    job_id: String,
) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Environment6, ICoreWebView2_7,
    };
    use webview2_com::PrintToPdfCompletedHandler;
    use windows_core::{Interface, PCWSTR};

    let target_wide: Vec<u16> = temp_pdf
        .as_os_str()
        .encode_wide()
        .chain(Some(0))
        .collect();
    let cleanup_html = temp_html.to_path_buf();
    let cleanup_pdf = temp_pdf.to_path_buf();

    unsafe {
        let controller = webview.controller();
        let core_webview = controller
            .CoreWebView2()
            .map_err(|error| format!("无法访问 PDF 导出窗口内核: {}", error))?;
        let print_webview = core_webview
            .cast::<ICoreWebView2_7>()
            .map_err(|error| format!("当前 WebView2 版本不支持直接导出 PDF: {}", error))?;
        let environment = webview
            .environment()
            .cast::<ICoreWebView2Environment6>()
            .map_err(|error| format!("当前 WebView2 版本不支持 PDF 打印设置: {}", error))?;
        let print_settings = environment
            .CreatePrintSettings()
            .map_err(|error| format!("创建 PDF 打印设置失败: {}", error))?;

        print_settings
            .SetPageWidth(settings.page_width_inches)
            .map_err(|error| format!("设置 PDF 页面宽度失败: {}", error))?;
        print_settings
            .SetPageHeight(settings.page_height_inches)
            .map_err(|error| format!("设置 PDF 页面高度失败: {}", error))?;
        print_settings
            .SetMarginTop(settings.margin_inches)
            .map_err(|error| format!("设置 PDF 上边距失败: {}", error))?;
        print_settings
            .SetMarginBottom(settings.margin_inches)
            .map_err(|error| format!("设置 PDF 下边距失败: {}", error))?;
        print_settings
            .SetMarginLeft(settings.margin_inches)
            .map_err(|error| format!("设置 PDF 左边距失败: {}", error))?;
        print_settings
            .SetMarginRight(settings.margin_inches)
            .map_err(|error| format!("设置 PDF 右边距失败: {}", error))?;
        print_settings
            .SetShouldPrintBackgrounds(true)
            .map_err(|error| format!("设置 PDF 背景打印失败: {}", error))?;
        print_settings
            .SetShouldPrintHeaderAndFooter(false)
            .map_err(|error| format!("设置 PDF 页眉页脚失败: {}", error))?;

        let handler = PrintToPdfCompletedHandler::create(Box::new(move |hr, success| {
            let result = if hr.is_ok() && success {
                Ok(())
            } else {
                Err(format!("WebView2 生成 PDF 失败: {:?}", hr))
            };
            complete_pdf_export(&app, &job_id, result);
            // A cancelled job cleans up again here in case the print call
            // still wrote the temporary file after cancellation.
            let _ = fs::remove_file(&cleanup_pdf);
            let _ = fs::remove_file(&cleanup_html);
            Ok(())
        }));

        print_webview
            .PrintToPdf(PCWSTR(target_wide.as_ptr()), &print_settings, &handler)
            .map_err(|error| format!("调用 WebView2 PDF 导出失败: {}", error))?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::PdfPrintSettings;
    #[cfg(any(target_os = "windows", test))]
    use super::temp_pdf_path;
    #[cfg(any(target_os = "windows", test))]
    use std::path::Path;

    #[test]
    fn converts_millimeters_to_inches() {
        let settings = PdfPrintSettings::from_mm(210.0, 297.0, 18.0).unwrap();
        assert!((settings.page_width_inches - 210.0 / 25.4).abs() < f64::EPSILON);
        assert!((settings.page_height_inches - 297.0 / 25.4).abs() < f64::EPSILON);
        assert!((settings.margin_inches - 18.0 / 25.4).abs() < f64::EPSILON);
    }

    #[test]
    fn rejects_invalid_page_geometry() {
        assert!(PdfPrintSettings::from_mm(0.0, 297.0, 18.0).is_err());
        assert!(PdfPrintSettings::from_mm(f64::NAN, 297.0, 18.0).is_err());
        assert!(PdfPrintSettings::from_mm(210.0, 297.0, -1.0).is_err());
        assert!(PdfPrintSettings::from_mm(210.0, 297.0, 150.0).is_err());
    }

    #[test]
    fn builds_temporary_pdf_next_to_target() {
        let target = Path::new("/tmp/docs/report.pdf");
        let first = temp_pdf_path(target, 1);
        let second = temp_pdf_path(target, 2);
        assert_eq!(first.parent(), target.parent());
        assert_ne!(first, target);
        assert_ne!(first, second);
        let name = first.file_name().unwrap().to_string_lossy();
        assert!(name.starts_with(".report.pdf."));
        assert!(name.ends_with(".ms.pdf.tmp"));
    }
}
