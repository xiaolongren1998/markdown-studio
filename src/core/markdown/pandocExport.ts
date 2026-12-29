import type { MarkdownExtensionsConfig } from './extensions';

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

export function getPandocFormatInfo(format: PandocExportFormat): PandocFormatInfo {
  const info = PANDOC_FORMATS.find((entry) => entry.id === format);
  if (!info) {
    throw new Error(`不支持的 Pandoc 导出格式：${String(format)}`);
  }
  return info;
}

export function buildPandocInstallGuide(): string {
  return [
    'Markdown Studio 使用本机安装的 Pandoc 导出 DOCX / EPUB / LaTeX。',
    `要求 Pandoc ${PANDOC_MIN_VERSION} 或更高版本。`,
    '',
    'Windows：',
    '  winget install --id JohnMacFarlane.Pandoc',
    '  或从官网下载安装包：https://pandoc.org/installing.html',
    'macOS：',
    '  brew install pandoc',
    'Linux（Debian/Ubuntu）：',
    '  sudo apt install pandoc',
    '',
    '安装后在“设置 → 外部工具”中确认检测状态，或在导出对话框中点击“重新检测”。',
  ].join('\n');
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
): { ok: true; path: string } | { ok: false; error: string } {
  if (typeof value !== 'string') {
    return { ok: false, error: 'Pandoc 路径必须是字符串' };
  }
  const raw = value.trim();
  if (!raw) {
    return { ok: true, path: '' };
  }
  if (raw.length > PANDOC_PATH_MAX_LENGTH) {
    return {
      ok: false,
      error: `Pandoc 路径不能超过 ${PANDOC_PATH_MAX_LENGTH} 个字符`,
    };
  }
  if (/[\u0000-\u001f\u007f]/.test(raw)) {
    return { ok: false, error: 'Pandoc 路径不能包含换行或控制字符' };
  }
  const isWindowsAbsolute = /^[a-zA-Z]:[\\/]/.test(raw);
  const isUnc = /^\\\\[^\\]+\\[^\\]+/.test(raw);
  const isPosixAbsolute = raw.startsWith('/');
  if (!isWindowsAbsolute && !isUnc && !isPosixAbsolute) {
    return {
      ok: false,
      error: '请输入 Pandoc 可执行文件的完整路径（例如 C:\\Program Files\\Pandoc\\pandoc.exe）',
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

const PANDOC_SOURCE_LABELS: Record<string, string> = {
  custom: '自定义路径',
  path: '系统 PATH',
  common: '常见安装目录',
};

export function formatPandocDetectionMessage(detection: PandocDetection): string {
  if (!detection.available) {
    return detection.error || '未检测到 Pandoc，请安装 Pandoc 或在设置中配置可执行文件路径。';
  }
  if (!detection.supported) {
    return (
      detection.error ||
      `Pandoc 版本过旧（${detection.version ?? '未知'}），需要 ${PANDOC_MIN_VERSION} 或更高版本。`
    );
  }
  const sourceLabel = detection.source
    ? PANDOC_SOURCE_LABELS[detection.source] ?? detection.source
    : '未知来源';
  const version = detection.version ? `Pandoc ${detection.version}` : 'Pandoc';
  return `${version} 已就绪（${sourceLabel}${detection.path ? `：${detection.path}` : ''}）`;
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
