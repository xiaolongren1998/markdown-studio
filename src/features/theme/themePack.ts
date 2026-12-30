import type { ThemePack, ThemePackVariables } from '../../types/settings';
import { translate, type TranslationKey } from '../../i18n';
import type { Language } from '../../types/settings';

export const THEME_PACK_SCHEMA_VERSION = 1;

export const THEME_PACK_ALLOWED_VARIABLES = [
  '--bg-primary',
  '--bg-secondary',
  '--bg-elevated',
  '--bg-hover',
  '--text-primary',
  '--text-secondary',
  '--border-color',
  '--accent-color',
  '--accent-contrast',
  '--warning-bg',
  '--warning-text',
  '--success-bg',
  '--success-text',
  '--error-bg',
  '--error-text',
  '--code-bg',
  '--quote-border',
  '--quote-bg',
  '--table-header-bg',
  '--table-row-alt-bg',
  '--selection-bg',
  '--search-highlight-bg',
  '--search-highlight-active-bg',
] as const;

export type ThemePackVariableName = (typeof THEME_PACK_ALLOWED_VARIABLES)[number];

export interface ThemePackVariableDoc {
  name: ThemePackVariableName;
  label: string;
  affects: string;
}

/**
 * Human-readable guide for every allow-listed variable. Shared between the
 * settings UI guide and the exported template JSON (variableNotes).
 */
export const THEME_PACK_VARIABLE_DOCS: ThemePackVariableDoc[] = [
  { name: '--bg-primary', label: '主背景色', affects: '应用主界面、编辑器正文区、弹窗、下拉菜单与输入框底色。' },
  { name: '--bg-secondary', label: '次级背景色', affects: '菜单栏、标签栏、状态栏、侧栏、设置导航与页脚等次级区域底色，也是代码块/表格等组件的默认表面色。' },
  { name: '--bg-elevated', label: '浮层背景色', affects: '悬浮工具条、表格行列手柄、链接预览、弹出控件等浮层背景。' },
  { name: '--bg-hover', label: '悬停背景色', affects: '菜单项、按钮、列表项、设置导航的悬停态，以及源码编辑器当前行高亮。' },
  { name: '--text-primary', label: '主文字色', affects: '正文、标题、菜单、按钮与表单控件的主要文字。' },
  { name: '--text-secondary', label: '次文字色', affects: '说明文字、占位符、状态栏、未选中导航、行号与辅助信息文字。' },
  { name: '--border-color', label: '边框与分割线', affects: '面板边界、菜单/弹窗边框、输入框、表格边框与各类分割线。' },
  { name: '--accent-color', label: '强调色', affects: '主按钮、选中态、链接、焦点描边、光标、进度条与表格选区等交互强调元素。' },
  { name: '--accent-contrast', label: '强调色前景色', affects: '主按钮及强调色背景上的文字与图标颜色，需与强调色保持高对比。' },
  { name: '--warning-bg', label: '警告背景色', affects: '未保存提示、快捷键冲突、警告提示等警告区域的背景。' },
  { name: '--warning-text', label: '警告文字色', affects: '警告提示文字、未保存状态文字与警告区域边框。' },
  { name: '--success-bg', label: '成功背景色', affects: '保存成功、复制成功等成功反馈区域的背景。' },
  { name: '--success-text', label: '成功文字色', affects: '成功反馈区域的文字与图标颜色。' },
  { name: '--error-bg', label: '错误背景色', affects: '错误提示、校验失败、Mermaid 语法错误等错误区域的背景。' },
  { name: '--error-text', label: '错误文字色', affects: '错误提示文字与错误图标颜色。' },
  { name: '--code-bg', label: '代码背景色', affects: '行内代码、代码块，以及设置页排版预览中的代码区域背景。' },
  { name: '--quote-border', label: '引用块竖条', affects: '可视化编辑器中 Markdown 引用块左侧竖条的颜色。' },
  { name: '--quote-bg', label: '引用块背景', affects: '可视化编辑器中 Markdown 引用块的背景色，默认透明。' },
  { name: '--table-header-bg', label: '表格表头背景', affects: '可视化编辑器中 Markdown 表格表头单元格的背景色。' },
  { name: '--table-row-alt-bg', label: '表格隔行背景', affects: '可视化编辑器中 Markdown 表格偶数行单元格的背景色。' },
  { name: '--selection-bg', label: '文本选区背景', affects: '应用界面与源码编辑器、可视化编辑器中选中文本的背景色。' },
  { name: '--search-highlight-bg', label: '查找匹配高亮', affects: '查找时普通匹配项的高亮背景（可视化编辑器查找与源码编辑器匹配高亮）。' },
  { name: '--search-highlight-active-bg', label: '当前查找匹配高亮', affects: '查找时当前定位匹配项的高亮背景，需比普通匹配更醒目。' },
];

export function getThemePackVariableDocs(language: Language = 'zh-CN'): ThemePackVariableDoc[] {
  if (language === 'zh-CN') return THEME_PACK_VARIABLE_DOCS;
  return THEME_PACK_VARIABLE_DOCS.map((doc) => {
    const slug = doc.name.replace(/^--/, '');
    return {
      name: doc.name,
      label: translate(language, `themeDocs.${slug}.label` as TranslationKey),
      affects: translate(language, `themeDocs.${slug}.affects` as TranslationKey),
    };
  });
}

const ALLOWED_VARIABLE_SET = new Set<string>(THEME_PACK_ALLOWED_VARIABLES);
const MAX_VALUE_LENGTH = 120;
const MAX_THEME_PACK_VARIABLES = THEME_PACK_ALLOWED_VARIABLES.length * 2;

const COLOR_PATTERNS: RegExp[] = [
  /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/,
  /^rgba?\(\s*(?:\d{1,3}%?|0?\.\d+|1(?:\.0+)?)\s*(?:,|\s)\s*(?:\d{1,3}%?|0?\.\d+|1(?:\.0+)?)\s*(?:,|\s)\s*(?:\d{1,3}%?|0?\.\d+|1(?:\.0+)?)\s*(?:(?:,|\/)\s*(?:\d{1,3}%?|0?\.\d+|1(?:\.0+)?)\s*)?\)$/,
  /^hsla?\(\s*(?:\d{1,3}(?:\.\d+)?(?:deg)?)\s*(?:,|\s)\s*(?:\d{1,3}(?:\.\d+)?%)\s*(?:,|\s)\s*(?:\d{1,3}(?:\.\d+)?%)\s*(?:(?:,|\/)\s*(?:\d{1,3}%?|0?\.\d+|1(?:\.0+)?)\s*)?\)$/,
  /^var\(--[a-z0-9-]+\)$/,
  /^transparent$/i,
];

export class ThemePackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ThemePackError';
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isValidThemePackColor(value: string): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_VALUE_LENGTH) return false;
  if (trimmed.includes('(') && !/^(?:rgba?|hsla?|var)\(/i.test(trimmed)) return false;
  if (/^var\(--[a-z0-9-]+\)$/i.test(trimmed)) {
    const referenced = trimmed.slice(4, -1).toLowerCase();
    return ALLOWED_VARIABLE_SET.has(referenced);
  }
  return COLOR_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function validateVariableMap(
  map: unknown,
  scope: 'light' | 'dark',
): Record<string, string> {
  if (!isPlainRecord(map)) {
    throw new ThemePackError(`variables.${scope} 必须是颜色变量对象`);
  }
  const entries = Object.entries(map);
  if (entries.length > MAX_THEME_PACK_VARIABLES) {
    throw new ThemePackError(`variables.${scope} 变量数量过多`);
  }
  const result: Record<string, string> = {};
  for (const [name, rawValue] of entries) {
    if (!ALLOWED_VARIABLE_SET.has(name)) {
      throw new ThemePackError(`不支持的变量：${name}`);
    }
    if (typeof rawValue !== 'string') {
      throw new ThemePackError(`变量 ${name} 的值必须是颜色字符串`);
    }
    const value = rawValue.trim();
    if (!isValidThemePackColor(value)) {
      throw new ThemePackError(
        `变量 ${name} 的值不合法（仅支持 hex / rgb / hsl / var(--允许的变量) / transparent，且禁止脚本或外部资源）：${value || '(空)'}`,
      );
    }
    result[name] = value;
  }
  return result;
}

function slugifyThemeName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'theme';
}

function allocateThemePackId(preferredId: string, existingIds: string[]): string {
  const existing = new Set(existingIds);
  if (!existing.has(preferredId)) return preferredId;
  let index = 2;
  while (existing.has(`${preferredId}-${index}`)) index += 1;
  return `${preferredId}-${index}`;
}

/**
 * Validate a parsed theme pack object. Throws ThemePackError with a specific
 * reason when any part of the pack is invalid.
 */
export function validateThemePackObject(
  raw: unknown,
  existingIds: string[] = [],
): ThemePack {
  if (!isPlainRecord(raw)) {
    throw new ThemePackError('主题包顶层必须是 JSON 对象');
  }
  if (
    raw.schemaVersion !== undefined &&
    raw.schemaVersion !== THEME_PACK_SCHEMA_VERSION
  ) {
    throw new ThemePackError(`不支持的主题包版本：${String(raw.schemaVersion)}`);
  }
  if (typeof raw.name !== 'string' || !raw.name.trim()) {
    throw new ThemePackError('主题包缺少 name（主题名称）');
  }
  const name = raw.name.trim();
  if (name.length > 80) {
    throw new ThemePackError('主题包名称过长（最多 80 个字符）');
  }
  if (raw.author !== undefined && typeof raw.author !== 'string') {
    throw new ThemePackError('主题包 author 必须是字符串');
  }
  const author = typeof raw.author === 'string' ? raw.author.trim().slice(0, 80) : '';
  if (raw.version !== undefined && typeof raw.version !== 'string') {
    throw new ThemePackError('主题包 version 必须是字符串');
  }
  const version = typeof raw.version === 'string' && raw.version.trim() ? raw.version.trim() : '1.0.0';
  if (raw.base !== undefined && raw.base !== 'light' && raw.base !== 'dark' && raw.base !== 'both') {
    throw new ThemePackError('主题包 base 必须是 light、dark 或 both');
  }
  const base: ThemePack['base'] = raw.base === 'light' || raw.base === 'dark' ? raw.base : 'both';

  if (!isPlainRecord(raw.variables)) {
    throw new ThemePackError('主题包缺少 variables 变量表');
  }
  const variableKeys = Object.keys(raw.variables);
  if (variableKeys.some((key) => key !== 'light' && key !== 'dark')) {
    const invalidKey = variableKeys.find((key) => key !== 'light' && key !== 'dark');
    throw new ThemePackError(
      `variables 仅支持 light / dark 两个分组，发现未知分组：${invalidKey}`,
    );
  }
  const variables: ThemePackVariables = {};
  for (const scope of ['light', 'dark'] as const) {
    if (raw.variables[scope] !== undefined) {
      variables[scope] = validateVariableMap(raw.variables[scope], scope);
    }
  }
  if (!variables.light && !variables.dark) {
    throw new ThemePackError('主题包未定义任何 light 或 dark 颜色变量');
  }
  if (base === 'light' && !variables.light) {
    throw new ThemePackError('浅色专用主题包必须在 variables.light 中定义变量');
  }
  if (base === 'dark' && !variables.dark) {
    throw new ThemePackError('深色专用主题包必须在 variables.dark 中定义变量');
  }

  let preferredId: string;
  if (raw.id !== undefined) {
    if (typeof raw.id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(raw.id)) {
      throw new ThemePackError('主题包 id 只能包含字母、数字、- 和 _，且最长 64 个字符');
    }
    preferredId = raw.id;
  } else {
    preferredId = slugifyThemeName(name);
  }
  const id = allocateThemePackId(preferredId, existingIds);

  return {
    id,
    name,
    ...(author ? { author } : {}),
    version,
    base,
    variables,
  };
}

export function parseThemePack(raw: string, existingIds: string[] = []): ThemePack {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ThemePackError('所选文件不是有效的 JSON 格式');
  }
  return validateThemePackObject(parsed, existingIds);
}

export function serializeThemePack(pack: ThemePack): string {
  return `${JSON.stringify(
    {
      schemaVersion: THEME_PACK_SCHEMA_VERSION,
      id: pack.id,
      name: pack.name,
      ...(pack.author ? { author: pack.author } : {}),
      version: pack.version,
      base: pack.base,
      variables: {
        ...(pack.variables.light ? { light: pack.variables.light } : {}),
        ...(pack.variables.dark ? { dark: pack.variables.dark } : {}),
      },
    },
    null,
    2,
  )}\n`;
}

const TEMPLATE_LIGHT_VARIABLES: Record<string, string> = {
  '--bg-primary': '#ffffff',
  '--bg-secondary': '#f7f8fa',
  '--bg-elevated': '#ffffff',
  '--bg-hover': '#eef0f4',
  '--text-primary': '#202124',
  '--text-secondary': '#5f6672',
  '--border-color': '#e5e7eb',
  '--accent-color': '#3560e0',
  '--accent-contrast': '#ffffff',
  '--warning-bg': '#fffbeb',
  '--warning-text': '#92400e',
  '--success-bg': '#ecfdf5',
  '--success-text': '#047857',
  '--error-bg': '#fef2f2',
  '--error-text': '#b91c1c',
  '--code-bg': '#f3f4f6',
  '--quote-border': '#a7beff',
  '--quote-bg': 'transparent',
  '--table-header-bg': '#f7f8fa',
  '--table-row-alt-bg': '#fbfbfc',
  '--selection-bg': '#c9d8ff',
  '--search-highlight-bg': '#c9d8ff',
  '--search-highlight-active-bg': '#9cb8ff',
};

const TEMPLATE_DARK_VARIABLES: Record<string, string> = {
  '--bg-primary': '#111318',
  '--bg-secondary': '#191c23',
  '--bg-elevated': '#1e222b',
  '--bg-hover': '#232732',
  '--text-primary': '#e6e8ef',
  '--text-secondary': '#9ca3af',
  '--border-color': '#2b303b',
  '--accent-color': '#7c9aff',
  '--accent-contrast': '#111318',
  '--warning-bg': '#2a2211',
  '--warning-text': '#fbbf24',
  '--success-bg': '#102a22',
  '--success-text': '#34d399',
  '--error-bg': '#2c1618',
  '--error-text': '#f87171',
  '--code-bg': '#1e222b',
  '--quote-border': '#5a73b8',
  '--quote-bg': 'transparent',
  '--table-header-bg': '#191c23',
  '--table-row-alt-bg': '#15181e',
  '--selection-bg': '#2c3a5e',
  '--search-highlight-bg': '#2c3a5e',
  '--search-highlight-active-bg': '#40578a',
};

export function createThemePackTemplate(): ThemePack {
  return {
    id: 'custom-theme-template',
    name: '我的自定义主题',
    author: '',
    version: '1.0.0',
    base: 'both',
    variables: {
      light: { ...TEMPLATE_LIGHT_VARIABLES },
      dark: { ...TEMPLATE_DARK_VARIABLES },
    },
  };
}

const THEME_PACK_TEMPLATE_README =
  '这是 Markdown Studio 主题包模板。只需修改 variables.light（浅色基调）与 variables.dark（深色基调）中的颜色值；可删除不需要的变量，缺失项会自动回退默认主题。variableNotes 中的说明仅供参考，导入时会被忽略。';

export function serializeThemePackTemplate(): string {
  const template = createThemePackTemplate();
  const variableNotes = Object.fromEntries(
    THEME_PACK_VARIABLE_DOCS.map((doc) => [doc.name, `${doc.label}：${doc.affects}`]),
  );
  return `${JSON.stringify(
    {
      _readme: THEME_PACK_TEMPLATE_README,
      schemaVersion: THEME_PACK_SCHEMA_VERSION,
      name: template.name,
      author: template.author,
      version: template.version,
      base: template.base,
      variableNotes,
      variables: template.variables,
    },
    null,
    2,
  )}\n`;
}

/**
 * Leniently sanitize persisted theme packs from settings files. Invalid packs
 * are dropped instead of breaking the whole settings load.
 */
export function sanitizeThemePacks(raw: unknown): ThemePack[] {
  if (!Array.isArray(raw)) return [];
  const result: ThemePack[] = [];
  const existingIds: string[] = [];
  for (const item of raw) {
    try {
      const pack = validateThemePackObject(item, existingIds);
      result.push(pack);
      existingIds.push(pack.id);
    } catch {
      // Ignore corrupt persisted entries; settings fall back to defaults.
    }
  }
  return result;
}

export function normalizeActiveThemeId(raw: unknown, packs: ThemePack[]): string | null {
  if (typeof raw !== 'string' || !raw) return null;
  return packs.some((pack) => pack.id === raw) ? raw : null;
}

export function resolveThemePackVariables(
  pack: ThemePack | null | undefined,
  resolvedTheme: 'light' | 'dark',
): Record<string, string> {
  if (!pack) return {};
  if (pack.base !== 'both' && pack.base !== resolvedTheme) return {};
  return { ...(pack.variables[resolvedTheme] ?? {}) };
}
