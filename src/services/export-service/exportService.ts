import { translate } from '../../i18n';
import { useSettingsStore } from '../../stores/settingsStore';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { save } from '@tauri-apps/plugin-dialog';
import { buildStandaloneHtml, type ExportOptions, type PdfPageSize } from '../../core/markdown/exporter';
import { renderMermaidDiagram } from '../../core/markdown/mermaidRenderer';
import { imageService } from '../image-service/imageService';

export interface ExportAssetContext {
  documentPath?: string | null;
  workspacePath?: string | null;
  /** Receives non-fatal issues such as images that could not be embedded. */
  onWarning?: (message: string) => void;
}

interface PdfExportFinishedPayload {
  jobId: string;
  success: boolean;
  error?: string | null;
}

const PDF_PAGE_DIMENSIONS_MM: Record<PdfPageSize, { widthMm: number; heightMm: number }> = {
  A4: { widthMm: 210, heightMm: 297 },
  Letter: { widthMm: 215.9, heightMm: 279.4 },
};

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function stripExtension(fileName: string): string {
  return fileName.replace(/\.(md|markdown|mdown|txt)$/i, '') || 'document';
}

function createJobId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function createImageResolver(context?: ExportAssetContext) {
  const cache = new Map<string, Promise<string | null>>();
  const warnUnresolved = (src: string, reason: string) => {
    if (/^(?:https?:|data:)/i.test(src)) return;
    context?.onWarning?.(`${reason}：${src}`);
  };
  return (src: string) => {
    let pending = cache.get(src);
    if (!pending) {
      pending = imageService
        .resolveImageForExport(
          src,
          context?.documentPath ?? null,
          context?.workspacePath ?? '',
        )
        .then((resolved) => {
          if (!resolved) {
            warnUnresolved(
              src,
              translate(useSettingsStore.getState().language, 'exportService.imageUnresolved'),
            );
          }
          return resolved;
        })
        .catch(() => {
          warnUnresolved(
            src,
            translate(useSettingsStore.getState().language, 'exportService.imageReadFailed'),
          );
          return null;
        });
      cache.set(src, pending);
    }
    return pending;
  };
}

async function printHtmlInIframe(html: string): Promise<void> {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    throw new Error(
      translate(useSettingsStore.getState().language, 'exportService.printWindowFailed'),
    );
  }

  const loaded = new Promise<void>((resolve) => {
    iframe.addEventListener('load', () => resolve(), { once: true });
  });
  doc.open();
  doc.write(html);
  doc.close();
  await Promise.race([
    loaded,
    new Promise<void>((resolve) => window.setTimeout(resolve, 3000)),
  ]);

  const imageReady = Promise.all(
    Array.from(doc.images).map((image) =>
      image.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            image.addEventListener('load', () => resolve(), { once: true });
            image.addEventListener('error', () => resolve(), { once: true });
          }),
    ),
  );
  await Promise.race([
    imageReady,
    new Promise<void>((resolve) => window.setTimeout(resolve, 3000)),
  ]);

  await new Promise<void>((resolve) => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
        resolve();
      }, 800);
    }
  });
}

interface ActivePdfExport {
  jobId: string;
  cancel: () => void;
}

let activePdfExport: ActivePdfExport | null = null;

async function exportPdfWithWebView2(
  html: string,
  targetPath: string,
  pageSize: PdfPageSize,
  marginMm: number,
): Promise<boolean> {
  const jobId = createJobId();
  const dimensions = PDF_PAGE_DIMENSIONS_MM[pageSize];
  let settled = false;
  let canceled = false;
  let unlisten: (() => void) | undefined;
  let timeoutId: number | undefined;
  let resolveFinished: () => void = () => undefined;
  let rejectFinished: (reason: unknown) => void = () => undefined;

  const finished = new Promise<void>((resolve, reject) => {
    resolveFinished = resolve;
    rejectFinished = reject;
  });
  void finished.catch(() => undefined);

  const cleanup = () => {
    unlisten?.();
    unlisten = undefined;
    if (timeoutId !== undefined) {
      window.clearTimeout(timeoutId);
      timeoutId = undefined;
    }
    if (activePdfExport?.jobId === jobId) {
      activePdfExport = null;
    }
  };

  activePdfExport = {
    jobId,
    cancel: () => {
      if (settled) return;
      settled = true;
      canceled = true;
      cleanup();
      void invoke<void>('cancel_pdf_export', { jobId }).catch(() => undefined);
      resolveFinished();
    },
  };

  unlisten = await listen<PdfExportFinishedPayload>('pdf-export-finished', (event) => {
    const payload = event.payload;
    if (!payload || payload.jobId !== jobId || settled) return;
    settled = true;
    cleanup();
    if (payload.success) {
      resolveFinished();
    } else {
      rejectFinished(
        new Error(
          payload.error || translate(useSettingsStore.getState().language, 'exportService.pdfFailed'),
        ),
      );
    }
  });
  if (canceled) {
    unlisten?.();
    unlisten = undefined;
    return false;
  }

  timeoutId = window.setTimeout(() => {
    if (settled) return;
    settled = true;
    cleanup();
    void invoke<void>('cancel_pdf_export', { jobId }).catch(() => undefined);
    rejectFinished(
      new Error(translate(useSettingsStore.getState().language, 'exportService.pdfTimeout')),
    );
  }, 60000);

  void invoke<void>('export_html_to_pdf', {
    html,
    targetPath,
    jobId,
    pageWidthMm: dimensions.widthMm,
    pageHeightMm: dimensions.heightMm,
    marginMm,
  }).catch((error) => {
    if (!settled) {
      settled = true;
      cleanup();
      rejectFinished(error instanceof Error ? error : new Error(String(error)));
    }
  });

  await finished;
  return !canceled;
}

export const exportService = {
  async exportHtml(
    markdown: string,
    defaultFileName: string,
    options: Omit<ExportOptions, 'renderMermaid' | 'resolveImageSrc'>,
    context?: ExportAssetContext,
  ): Promise<string | null> {
    const html = await buildStandaloneHtml(markdown, {
      ...options,
      renderMermaid: renderMermaidDiagram,
      resolveImageSrc: createImageResolver(context),
    });

    const suggestedName = `${stripExtension(defaultFileName)}.html`;

    if (!isTauriRuntime()) {
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = suggestedName;
      a.click();
      URL.revokeObjectURL(url);
      return suggestedName;
    }

    const targetPath = await save({
      defaultPath: suggestedName,
      filters: [{ name: 'HTML', extensions: ['html', 'htm'] }],
    });

    if (!targetPath) {
      return null;
    }

    await invoke<void>('write_markdown_file', { path: targetPath, content: html });
    return targetPath;
  },

  async exportPdf(
    markdown: string,
    defaultFileName: string,
    options: Omit<ExportOptions, 'renderMermaid' | 'resolveImageSrc'>,
    context?: ExportAssetContext,
  ): Promise<string | null> {
    const html = await buildStandaloneHtml(markdown, {
      ...options,
      theme: 'light',
      renderMermaid: renderMermaidDiagram,
      resolveImageSrc: createImageResolver(context),
    });
    const suggestedName = `${stripExtension(defaultFileName)}.pdf`;

    if (!isTauriRuntime()) {
      await printHtmlInIframe(html);
      return null;
    }

    const targetPath = await save({
      defaultPath: suggestedName,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (!targetPath) {
      return null;
    }

    const completed = await exportPdfWithWebView2(
      html,
      targetPath,
      options.pageSize ?? 'A4',
      options.marginMm ?? 18,
    );
    return completed ? targetPath : null;
  },

  async cancelPdfExport(): Promise<void> {
    activePdfExport?.cancel();
  },

  async exportPdfViaPrint(
    markdown: string,
    options: Omit<ExportOptions, 'renderMermaid' | 'resolveImageSrc'>,
    context?: ExportAssetContext,
  ): Promise<void> {
    const html = await buildStandaloneHtml(markdown, {
      ...options,
      theme: 'light',
      renderMermaid: renderMermaidDiagram,
      resolveImageSrc: createImageResolver(context),
    });
    await printHtmlInIframe(html);
  },
};
