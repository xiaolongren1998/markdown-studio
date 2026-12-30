import type { MarkdownExtensionsConfig } from './extensions';
import { translate } from '../../i18n';
import type { Language } from '../../types/settings';

export type PandocExportFormat = 'docx' | 'epub' | 'latex';

export interface PandocFormatInfo {
  id: PandocExportFormat;
  label: string;
  description: string;
  extension: string;
  filterName: string;
  supportsCss: boolean;
  supportsTemplate: boolean;
  cssLabel: string;
  cssExtensions: string[];
  templateLabel: string;
  templateExtensions: string[];
}

export const PANDOC_FORMATS: readonly PandocFormatInfo[] = [
  {
    id: 'docx',
    label: 'DOCX（Word 文档）',
    description: '通过 Pandoc 生成可编辑的 Word 文档，可选用 .docx 参考文档定制样式。',
    extension: 'docx',
    filterName: 'Word 文档',
    supportsCss: false,
    supportsTemplate: true,
    cssLabel: '样式 CSS（可选）',
    cssExtensions: ['css'],
    templateLabel: '参考文档（.docx，可选）',
    templateExtensions: ['docx'],
  },
  {
    id: 'epub',
    label: 'EPUB（电子书）',
    description: '通过 Pandoc 生成 EPUB 电子书，可选用 CSS 样式与模板。',
    extension: 'epub',
    filterName: 'EPUB 电子书',
    supportsCss: true,
    supportsTemplate: true,
    cssLabel: '样式 CSS（可选）',
    cssExtensions: ['css'],
    templateLabel: '模板文件（可选）',
    templateExtensions: ['html', 'tpl', 'epub'],
  },
  {
    id: 'latex',
    label: 'LaTeX（.tex 源码）',
    description: '通过 Pandoc 生成 LaTeX 源码，可选用模板文件。',
    extension: 'tex',
    filterName: 'LaTeX 源码',
    supportsCss: false,
    supportsTemplate: true,
    cssLabel: '样式 CSS（可选）',
    cssExtensions: ['css'],
    templateLabel: '模板文件（可选）',
    templateExtensions: ['tex', 'latex', 'tpl'],
  },
];

export const PANDOC_INSTALL_URL = 'https://pandoc.org/installing.html';
export const PANDOC_OFFICIAL_SITE_URL = 'https://pandoc.org/';
export const PANDOC_MIN_VERSION = '2.11';
export const PANDOC_PATH_MAX_LENGTH = 4096;
export const PANDOC_EXPORT_TIMEOUT_MS = 120000;
export const PANDOC_HIGHLIGHT_LIMITATION_NOTE =
  '高亮语法 ==文本== 在 Pandoc 导出中按普通文本输出，不会被识别为高亮标记。';

export interface PandocDetection {
  available: boolean;
  path: string | null;
  version: string | null;
  supported: boolean;
  source: string | null;
  error: string | null;
}

export interface PandocExtensionOptions {
  highlight: boolean;
  superscript: boolean;
  subscript: boolean;
  definitionList: boolean;
}

export function isPandocExportFormat(value: unknown): value is PandocExportFormat {
  return value === 'docx' || value === 'epub' || value === 'latex';
}

export function getPandocFormats(language: Language = 'zh-CN'): readonly PandocFormatInfo[] {
  return PANDOC_FORMATS.map((info) => localizePandocFormat(info, language));
}

function localizePandocFormat(info: PandocFormatInfo, language: Language): PandocFormatInfo {
  return {
    ...info,
    label: translate(language, `pandoc.format.${info.id}.label`),
    description: translate(language, `pandoc.format.${info.id}.description`),
    filterName: translate(language, `pandoc.format.${info.id}.filterName`),
    cssLabel: translate(language, 'pandoc.cssLabel'),
    templateLabel: translate(language, `pandoc.format.${info.id}.templateLabel`),
  };
}

export function getPandocFormatInfo(
  format: PandocExportFormat,
  language: Language = 'zh-CN',
): PandocFormatInfo {
  const info = PANDOC_FORMATS.find((entry) => entry.id === format);
  if (!info) {
    throw new Error(translate(language, 'pandoc.unsupportedFormat', { format: String(format) }));
  }
  return language === 'zh-CN' ? info : localizePandocFormat(info, language);
}

export function buildPandocInstallGuide(language: Language = 'zh-CN'): string {
  return translate(language, 'settings.tools.installGuide', { version: PANDOC_MIN_VERSION });
}

export function sanitizePandocPath(value: unknown): string {
  if (typeof value !== 'string') return '';
  const cleaned = Array.from(value)
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f;
    })
    .join('')
    .trim();
  return cleaned.slice(0, PANDOC_PATH_MAX_LENGTH);
}

export function validatePandocPathInput(
  value: string,
  language: Language = 'zh-CN',
): { ok: true; path: string } | { ok: false; error: string } {
  if (typeof value !== 'string') {
    return { ok: false, error: translate(language, 'settings.tools.pathInvalidType') };
  }
  const raw = value.trim();
  if (!raw) {
    return { ok: true, path: '' };
  }
  if (raw.length > PANDOC_PATH_MAX_LENGTH) {
    return {
      ok: false,
      error: translate(language, 'settings.tools.pathTooLong', { max: PANDOC_PATH_MAX_LENGTH }),
    };
  }
  if (/[\u0000-\u001f\u007f]/.test(raw)) {
    return { ok: false, error: translate(language, 'settings.tools.pathControlChars') };
  }
  const isWindowsAbsolute = /^[a-zA-Z]:[\\/]/.test(raw);
  const isUnc = /^\\\\[^\\]+\\[^\\]+/.test(raw);
  const isPosixAbsolute = raw.startsWith('/');
  if (!isWindowsAbsolute && !isUnc && !isPosixAbsolute) {
    return {
      ok: false,
      error: translate(language, 'settings.tools.pathIncomplete'),
    };
  }
  return { ok: true, path: raw };
}

export function parsePandocVersionOutput(output: string): string | null {
  for (const line of output.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 2) continue;
    const program = parts[0]?.toLowerCase() ?? '';
    if (!program.startsWith('pandoc')) continue;
    const version = parts[1] ?? '';
    if (/^\d+(\.\d+)*$/.test(version)) {
      return version;
    }
  }
  return null;
}

export function isPandocVersionSupported(
  version: string | null | undefined,
  minimum: string = PANDOC_MIN_VERSION,
): boolean {
  if (!version) return false;
  const parse = (value: string): [number, number] | null => {
    const match = /^(\d+)(?:\.(\d+))?/.exec(value.trim());
    if (!match) return null;
    return [Number(match[1]), Number(match[2] ?? '0')];
  };
  const actual = parse(version);
  const floor = parse(minimum);
  if (!actual || !floor) return false;
  if (actual[0] !== floor[0]) return actual[0] > floor[0];
  return actual[1] >= floor[1];
}

const PANDOC_SOURCE_KEYS: Record<string, 'settings.tools.source.custom' | 'settings.tools.source.path' | 'settings.tools.source.common'> = {
  custom: 'settings.tools.source.custom',
  path: 'settings.tools.source.path',
  common: 'settings.tools.source.common',
};

export function formatPandocDetectionMessage(
  detection: PandocDetection,
  language: Language = 'zh-CN',
): string {
  if (!detection.available) {
    return detection.error || translate(language, 'settings.tools.detection.noPandoc');
  }
  if (!detection.supported) {
    return (
      detection.error ||
      translate(language, 'settings.tools.detection.tooOld', {
        version: detection.version ?? translate(language, 'settings.tools.detection.unknownVersion'),
        minVersion: PANDOC_MIN_VERSION,
      })
    );
  }
  const sourceLabel = detection.source
    ? PANDOC_SOURCE_KEYS[detection.source]
      ? translate(language, PANDOC_SOURCE_KEYS[detection.source])
      : detection.source
    : translate(language, 'settings.tools.source.unknown');
  const version = detection.version ? `Pandoc ${detection.version}` : 'Pandoc';
  const pathSuffix = detection.path
    ? translate(language, 'settings.tools.detection.readyPath', { path: detection.path })
    : '';
  return translate(language, 'settings.tools.detection.ready', {
    version,
    source: sourceLabel,
    path: pathSuffix,
  });
}

export function buildPandocSuggestedFileName(
  fileName: string,
  format: PandocExportFormat,
): string {
  const base = fileName.replace(/\.(md|markdown|mdown|txt)$/i, '') || 'document';
  return `${base}.${getPandocFormatInfo(format).extension}`;
}

export function normalizePandocExtensionOptions(
  extensions: Partial<MarkdownExtensionsConfig> | null | undefined,
): PandocExtensionOptions {
  return {
    highlight: extensions?.highlight === true,
    superscript: extensions?.superscript === true,
    subscript: extensions?.subscript === true,
    definitionList: extensions?.definitionList === true,
  };
}
