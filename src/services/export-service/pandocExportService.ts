import { translate } from '../../i18n';
import { useSettingsStore } from '../../stores/settingsStore';
import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import type { MarkdownExtensionsConfig } from '../../core/markdown/extensions';
import {
  PANDOC_EXPORT_TIMEOUT_MS,
  buildPandocSuggestedFileName,
  getPandocFormatInfo,
  normalizePandocExtensionOptions,
  sanitizePandocPath,
  validatePandocPathInput,
  type PandocDetection,
  type PandocExportFormat,
} from '../../core/markdown/pandocExport';

export interface PandocExportParams {
  markdown: string;
  defaultFileName: string;
  format: PandocExportFormat;
  title: string;
  customPath?: string | null;
  resourcePaths?: string[];
  extensions?: Partial<MarkdownExtensionsConfig> | null;
  cssPath?: string | null;
  templatePath?: string | null;
}

interface PandocExportResultPayload {
  targetPath: string;
  format: string;
}

interface PandocExportRequestPayload {
  markdown: string;
  targetPath: string;
  format: PandocExportFormat;
  title: string;
  customPath: string | null;
  resourcePaths: string[];
  extensions: {
    highlight: boolean;
    superscript: boolean;
    subscript: boolean;
    definitionList: boolean;
  };
  cssPath: string | null;
  templatePath: string | null;
  jobId: string;
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function createJobId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

let activeJobId: string | null = null;

function unavailableDetection(
  path: string,
  error: string,
): PandocDetection {
  return {
    available: false,
    path: path || null,
    version: null,
    supported: false,
    source: path ? 'custom' : null,
    error,
  };
}

export const pandocExportService = {
  async detectPandoc(customPath?: string | null): Promise<PandocDetection> {
    const normalizedPath = sanitizePandocPath(customPath ?? '');
    if (normalizedPath) {
      const validated = validatePandocPathInput(
        normalizedPath,
        useSettingsStore.getState().language,
      );
      if (!validated.ok) {
        return unavailableDetection(normalizedPath, validated.error);
      }
    }
    if (!isTauriRuntime()) {
      return unavailableDetection(
        normalizedPath,
        translate(useSettingsStore.getState().language, 'pandocService.desktopDetectOnly'),
      );
    }
    try {
      return await invoke<PandocDetection>('detect_pandoc', {
        customPath: normalizedPath || null,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return unavailableDetection(
        normalizedPath,
        translate(useSettingsStore.getState().language, 'pandocService.detectFailed', { message }),
      );
    }
  },

  async exportPandoc(params: PandocExportParams): Promise<string | null> {
    if (!isTauriRuntime()) {
      throw new Error(
        translate(useSettingsStore.getState().language, 'pandocService.desktopExportOnly'),
      );
    }
    const customPath = sanitizePandocPath(params.customPath ?? '');
    const validatedPath = validatePandocPathInput(
      customPath,
      useSettingsStore.getState().language,
    );
    if (!validatedPath.ok) {
      throw new Error(validatedPath.error);
    }
    const info = getPandocFormatInfo(params.format, useSettingsStore.getState().language);
    const suggestedName = buildPandocSuggestedFileName(params.defaultFileName, params.format);
    const targetPath = await save({
      defaultPath: suggestedName,
      filters: [{ name: info.filterName, extensions: [info.extension] }],
    });
    if (!targetPath) return null;

    const jobId = createJobId();
    activeJobId = jobId;
    const request: PandocExportRequestPayload = {
      markdown: params.markdown,
      targetPath,
      format: params.format,
      title: params.title,
      customPath: validatedPath.path || null,
      resourcePaths: (params.resourcePaths ?? []).map((entry) => entry.trim()).filter(Boolean),
      extensions: normalizePandocExtensionOptions(params.extensions),
      cssPath: info.supportsCss ? params.cssPath?.trim() || null : null,
      templatePath: info.supportsTemplate ? params.templatePath?.trim() || null : null,
      jobId,
    };

    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        invoke<PandocExportResultPayload>('export_with_pandoc', { request }),
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(() => {
            void pandocExportService.cancelActiveExport();
            reject(
              new Error(
                translate(useSettingsStore.getState().language, 'pandocService.exportTimeout', {
                  seconds: Math.round(PANDOC_EXPORT_TIMEOUT_MS / 1000),
                }),
              ),
            );
          }, PANDOC_EXPORT_TIMEOUT_MS + 5000);
        }),
      ]);
      return result?.targetPath ?? targetPath;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('已取消 Pandoc 导出')) {
        return null;
      }
      throw error instanceof Error ? error : new Error(message);
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      if (activeJobId === jobId) activeJobId = null;
    }
  },

  async cancelActiveExport(): Promise<boolean> {
    const jobId = activeJobId;
    if (!jobId || !isTauriRuntime()) return false;
    try {
      return await invoke<boolean>('cancel_pandoc_export', { jobId });
    } catch {
      return false;
    }
  },

  async pickAuxiliaryFile(filters: Array<{ name: string; extensions: string[] }>): Promise<string | null> {
    if (!isTauriRuntime()) {
      throw new Error(
        translate(useSettingsStore.getState().language, 'pandocService.desktopPickOnly'),
      );
    }
    const selected = await open({
      multiple: false,
      directory: false,
      filters,
    });
    if (!selected || Array.isArray(selected)) return null;
    return selected;
  },
};
