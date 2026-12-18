import { invoke } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { buildStandaloneHtml, type ExportOptions } from '../../core/markdown/exporter';
import { renderMermaidDiagram } from '../../core/markdown/mermaidRenderer';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function stripExtension(fileName: string): string {
  return fileName.replace(/\.(md|markdown|mdown|txt)$/i, '') || 'document';
}

export const exportService = {
  async exportHtml(
    markdown: string,
    defaultFileName: string,
    options: Omit<ExportOptions, 'renderMermaid'>,
  ): Promise<string | null> {
    const html = await buildStandaloneHtml(markdown, {
      ...options,
      renderMermaid: renderMermaidDiagram,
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

  async exportPdfViaPrint(
    markdown: string,
    options: Omit<ExportOptions, 'renderMermaid'>,
  ): Promise<void> {
    const html = await buildStandaloneHtml(markdown, {
      ...options,
      theme: 'light',
      renderMermaid: renderMermaidDiagram,
    });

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
      throw new Error('无法创建打印预览窗口');
    }

    doc.open();
    doc.write(html);
    doc.close();

    await new Promise<void>((resolve) => {
      window.setTimeout(() => {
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
      }, 250);
    });
  },
};
