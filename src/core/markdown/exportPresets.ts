import type { ExportTheme, PdfPageSize } from './exporter';
import { sanitizePageTemplate } from './exportEnhancements';
import { isPandocExportFormat, type PandocExportFormat } from './pandocExport';
import { translate } from '../../i18n';
import type { Language } from '../../types/settings';

export type ExportFormat = 'html' | 'pdf' | PandocExportFormat;

export interface ExportPresetOptions {
  format: ExportFormat;
  theme: ExportTheme;
  pageSize: PdfPageSize;
  marginMm: number;
  includeFrontMatter: boolean;
  showPageHeader: boolean;
  includeToc: boolean;
  tocMaxDepth: number;
  codeLineNumbers: boolean;
  showPageNumbers: boolean;
  hideFirstPageNumber: boolean;
  headerTemplate: string;
  footerTemplate: string;
}

export interface ExportPreset {
  id: string;
  name: string;
  version: number;
  options: ExportPresetOptions;
}

export const EXPORT_PRESET_VERSION = 1;
export const EXPORT_PRESET_NAME_MAX_LENGTH = 40;
export const EXPORT_PRESET_MARGIN_RANGE = { min: 5, max: 50 } as const;
export const EXPORT_PRESET_TOC_DEPTH_RANGE = { min: 1, max: 6 } as const;
export const EXPORT_PRESET_OPTION_KEYS: ReadonlyArray<keyof ExportPresetOptions> = [
  'format',
  'theme',
  'pageSize',
  'marginMm',
  'includeFrontMatter',
  'showPageHeader',
  'includeToc',
  'tocMaxDepth',
  'codeLineNumbers',
  'showPageNumbers',
  'hideFirstPageNumber',
  'headerTemplate',
  'footerTemplate',
];

export const DEFAULT_EXPORT_OPTIONS: ExportPresetOptions = {
  format: 'html',
  theme: 'light',
  pageSize: 'A4',
  marginMm: 18,
  includeFrontMatter: true,
  showPageHeader: true,
  includeToc: false,
  tocMaxDepth: 3,
  codeLineNumbers: false,
  showPageNumbers: false,
  hideFirstPageNumber: false,
  headerTemplate: '',
  footerTemplate: '',
};

let presetIdSequence = 0;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isExportFormat(value: unknown): value is ExportFormat {
  return value === 'html' || value === 'pdf' || isPandocExportFormat(value);
}

function isExportTheme(value: unknown): value is ExportTheme {
  return value === 'light' || value === 'dark' || value === 'paper';
}

function isPdfPageSize(value: unknown): value is PdfPageSize {
  return value === 'A4' || value === 'Letter';
}

export function createDefaultExportOptions(): ExportPresetOptions {
  return { ...DEFAULT_EXPORT_OPTIONS };
}

export function cloneExportPresetOptions(options: ExportPresetOptions): ExportPresetOptions {
  return { ...options };
}

export function areExportPresetOptionsEqual(
  left: ExportPresetOptions,
  right: ExportPresetOptions,
): boolean {
  return (
    left.format === right.format &&
    left.theme === right.theme &&
    left.pageSize === right.pageSize &&
    left.marginMm === right.marginMm &&
    left.includeFrontMatter === right.includeFrontMatter &&
    left.showPageHeader === right.showPageHeader &&
    left.includeToc === right.includeToc &&
    left.tocMaxDepth === right.tocMaxDepth &&
    left.codeLineNumbers === right.codeLineNumbers &&
    left.showPageNumbers === right.showPageNumbers &&
    left.hideFirstPageNumber === right.hideFirstPageNumber &&
    left.headerTemplate === right.headerTemplate &&
    left.footerTemplate === right.footerTemplate
  );
}

export function normalizeExportPresetName(name: string): string {
  return name.trim();
}

export function validateExportPresetName(
  name: string,
  language: Language = 'zh-CN',
): { ok: true; name: string } | { ok: false; error: string } {
  const normalized = normalizeExportPresetName(name);
  if (!normalized) {
    return { ok: false, error: translate(language, 'export.preset.nameEmpty') };
  }
  if (normalized.length > EXPORT_PRESET_NAME_MAX_LENGTH) {
    return {
      ok: false,
      error: translate(language, 'export.preset.nameTooLong', {
        max: EXPORT_PRESET_NAME_MAX_LENGTH,
      }),
    };
  }
  return { ok: true, name: normalized };
}

export function findExportPresetByName(
  presets: readonly ExportPreset[],
  name: string,
  excludeId?: string | null,
): ExportPreset | undefined {
  const target = normalizeExportPresetName(name).toLocaleLowerCase();
  if (!target) return undefined;
  return presets.find(
    (preset) =>
      preset.id !== excludeId && preset.name.toLocaleLowerCase() === target,
  );
}

export function normalizeExportPresetOptions(value: unknown): ExportPresetOptions {
  const source = isPlainRecord(value) ? value : {};
  const format = isExportFormat(source.format) ? source.format : DEFAULT_EXPORT_OPTIONS.format;
  const theme = isExportTheme(source.theme) ? source.theme : DEFAULT_EXPORT_OPTIONS.theme;
  const pageSize = isPdfPageSize(source.pageSize)
    ? source.pageSize
    : DEFAULT_EXPORT_OPTIONS.pageSize;
  const rawMargin = source.marginMm;
  const numericMargin =
    typeof rawMargin === 'number' && Number.isFinite(rawMargin)
      ? rawMargin
      : Number(rawMargin);
  const marginMm = Number.isFinite(numericMargin)
    ? Math.round(
        Math.max(
          EXPORT_PRESET_MARGIN_RANGE.min,
          Math.min(EXPORT_PRESET_MARGIN_RANGE.max, numericMargin),
        ),
      )
    : DEFAULT_EXPORT_OPTIONS.marginMm;
  const rawTocDepth = source.tocMaxDepth;
  const numericTocDepth =
    typeof rawTocDepth === 'number' && Number.isFinite(rawTocDepth)
      ? rawTocDepth
      : Number(rawTocDepth);
  const tocMaxDepth = Number.isFinite(numericTocDepth)
    ? Math.round(
        Math.max(
          EXPORT_PRESET_TOC_DEPTH_RANGE.min,
          Math.min(EXPORT_PRESET_TOC_DEPTH_RANGE.max, numericTocDepth),
        ),
      )
    : DEFAULT_EXPORT_OPTIONS.tocMaxDepth;
  return {
    format,
    theme,
    pageSize,
    marginMm,
    includeFrontMatter:
      typeof source.includeFrontMatter === 'boolean'
        ? source.includeFrontMatter
        : DEFAULT_EXPORT_OPTIONS.includeFrontMatter,
    showPageHeader:
      typeof source.showPageHeader === 'boolean'
        ? source.showPageHeader
        : DEFAULT_EXPORT_OPTIONS.showPageHeader,
    includeToc:
      typeof source.includeToc === 'boolean'
        ? source.includeToc
        : DEFAULT_EXPORT_OPTIONS.includeToc,
    tocMaxDepth,
    codeLineNumbers:
      typeof source.codeLineNumbers === 'boolean'
        ? source.codeLineNumbers
        : DEFAULT_EXPORT_OPTIONS.codeLineNumbers,
    showPageNumbers:
      typeof source.showPageNumbers === 'boolean'
        ? source.showPageNumbers
        : DEFAULT_EXPORT_OPTIONS.showPageNumbers,
    hideFirstPageNumber:
      typeof source.hideFirstPageNumber === 'boolean'
        ? source.hideFirstPageNumber
        : DEFAULT_EXPORT_OPTIONS.hideFirstPageNumber,
    headerTemplate: sanitizePageTemplate(source.headerTemplate),
    footerTemplate: sanitizePageTemplate(source.footerTemplate),
  };
}

export function createExportPresetId(existingIds: Iterable<string> = []): string {
  const used = new Set(existingIds);
  let id = '';
  do {
    presetIdSequence += 1;
    id = `export-preset-${Date.now().toString(36)}-${presetIdSequence}`;
  } while (used.has(id));
  return id;
}

export function createExportPreset(
  name: string,
  options: ExportPresetOptions,
  existingIds: Iterable<string> = [],
): ExportPreset {
  return {
    id: createExportPresetId(existingIds),
    name: normalizeExportPresetName(name),
    version: EXPORT_PRESET_VERSION,
    options: cloneExportPresetOptions(options),
  };
}

function normalizeStoredPreset(
  value: unknown,
  index: number,
  existingIds: Set<string>,
  existingNames: Set<string>,
): ExportPreset | null {
  if (!isPlainRecord(value)) return null;
  const validatedName = validateExportPresetName(
    typeof value.name === 'string' ? value.name : '',
  );
  if (!validatedName.ok) return null;
  const nameKey = validatedName.name.toLocaleLowerCase();
  if (existingNames.has(nameKey)) return null;

  let id = typeof value.id === 'string' ? value.id.trim() : '';
  if (!id || existingIds.has(id)) {
    id = createExportPresetId(existingIds);
  }
  const rawVersion = value.version;
  const version =
    typeof rawVersion === 'number' &&
    Number.isInteger(rawVersion) &&
    rawVersion > 0
      ? rawVersion
      : EXPORT_PRESET_VERSION;

  existingIds.add(id);
  existingNames.add(nameKey);
  return {
    id: id || `export-preset-restored-${index + 1}`,
    name: validatedName.name,
    version,
    options: normalizeExportPresetOptions(value.options),
  };
}

/** Leniently restores presets from persisted settings, dropping invalid entries. */
export function sanitizeExportPresets(value: unknown): ExportPreset[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  const names = new Set<string>();
  const result: ExportPreset[] = [];
  for (const [index, entry] of value.entries()) {
    const preset = normalizeStoredPreset(entry, index, ids, names);
    if (preset) result.push(preset);
  }
  return result;
}

/**
 * Strictly validates presets from a settings import file. Invalid entries or
 * duplicate names throw an Error with a user-facing message.
 */
export function validateExportPresetsForImport(
  value: unknown,
  warnings: string[],
): ExportPreset[] {
  if (!Array.isArray(value)) {
    throw new Error('字段 exportPresets 必须是导出预设数组');
  }
  const ids = new Set<string>();
  const names = new Set<string>();
  const result: ExportPreset[] = [];
  for (const [index, entry] of value.entries()) {
    if (!isPlainRecord(entry)) {
      throw new Error(`字段 exportPresets[${index}] 必须是导出预设对象`);
    }
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    if (!id) {
      throw new Error(`字段 exportPresets[${index}].id 必须是非空字符串`);
    }
    if (ids.has(id)) {
      throw new Error(`字段 exportPresets 包含重复 id：${id}`);
    }
    const validatedName = validateExportPresetName(
      typeof entry.name === 'string' ? entry.name : '',
    );
    if (!validatedName.ok) {
      throw new Error(`字段 exportPresets[${index}].name 无效：${validatedName.error}`);
    }
    const nameKey = validatedName.name.toLocaleLowerCase();
    if (names.has(nameKey)) {
      throw new Error(`字段 exportPresets 包含重名预设：${validatedName.name}`);
    }
    const rawVersion = entry.version;
    if (
      rawVersion !== undefined &&
      (typeof rawVersion !== 'number' ||
        !Number.isInteger(rawVersion) ||
        rawVersion <= 0)
    ) {
      throw new Error(`字段 exportPresets[${index}].version 必须是正整数`);
    }
    if (!isPlainRecord(entry.options)) {
      throw new Error(`字段 exportPresets[${index}].options 必须是导出选项对象`);
    }
    const options = entry.options;
    const unknownKeys = Object.keys(options).filter(
      (key) => !(EXPORT_PRESET_OPTION_KEYS as readonly string[]).includes(key),
    );
    if (unknownKeys.length > 0) {
      warnings.push(
        `已忽略导出预设「${validatedName.name}」中的未知选项：${unknownKeys.join('、')}`,
      );
    }
    const opts = options as Record<string, unknown>;
    if (opts.format !== undefined && !isExportFormat(opts.format)) {
      throw new Error(
        `字段 exportPresets[${index}].options.format 必须是 html、pdf、docx、epub 或 latex`,
      );
    }
    if (opts.theme !== undefined && !isExportTheme(opts.theme)) {
      throw new Error(
        `字段 exportPresets[${index}].options.theme 必须是 light、dark 或 paper`,
      );
    }
    if (opts.pageSize !== undefined && !isPdfPageSize(opts.pageSize)) {
      throw new Error(
        `字段 exportPresets[${index}].options.pageSize 必须是 A4 或 Letter`,
      );
    }
    if (opts.marginMm !== undefined) {
      if (
        typeof opts.marginMm !== 'number' ||
        !Number.isFinite(opts.marginMm) ||
        opts.marginMm < EXPORT_PRESET_MARGIN_RANGE.min ||
        opts.marginMm > EXPORT_PRESET_MARGIN_RANGE.max
      ) {
        throw new Error(
          `字段 exportPresets[${index}].options.marginMm 超出允许范围（${EXPORT_PRESET_MARGIN_RANGE.min}–${EXPORT_PRESET_MARGIN_RANGE.max}mm）`,
        );
      }
    }
    if (
      opts.includeFrontMatter !== undefined &&
      typeof opts.includeFrontMatter !== 'boolean'
    ) {
      throw new Error(
        `字段 exportPresets[${index}].options.includeFrontMatter 必须是布尔值`,
      );
    }
    if (
      opts.showPageHeader !== undefined &&
      typeof opts.showPageHeader !== 'boolean'
    ) {
      throw new Error(
        `字段 exportPresets[${index}].options.showPageHeader 必须是布尔值`,
      );
    }
    if (opts.includeToc !== undefined && typeof opts.includeToc !== 'boolean') {
      throw new Error(
        `字段 exportPresets[${index}].options.includeToc 必须是布尔值`,
      );
    }
    if (opts.tocMaxDepth !== undefined) {
      if (
        typeof opts.tocMaxDepth !== 'number' ||
        !Number.isInteger(opts.tocMaxDepth) ||
        opts.tocMaxDepth < EXPORT_PRESET_TOC_DEPTH_RANGE.min ||
        opts.tocMaxDepth > EXPORT_PRESET_TOC_DEPTH_RANGE.max
      ) {
        throw new Error(
          `字段 exportPresets[${index}].options.tocMaxDepth 必须是 ${EXPORT_PRESET_TOC_DEPTH_RANGE.min}–${EXPORT_PRESET_TOC_DEPTH_RANGE.max} 的整数`,
        );
      }
    }
    if (
      opts.codeLineNumbers !== undefined &&
      typeof opts.codeLineNumbers !== 'boolean'
    ) {
      throw new Error(
        `字段 exportPresets[${index}].options.codeLineNumbers 必须是布尔值`,
      );
    }
    if (
      opts.showPageNumbers !== undefined &&
      typeof opts.showPageNumbers !== 'boolean'
    ) {
      throw new Error(
        `字段 exportPresets[${index}].options.showPageNumbers 必须是布尔值`,
      );
    }
    if (
      opts.hideFirstPageNumber !== undefined &&
      typeof opts.hideFirstPageNumber !== 'boolean'
    ) {
      throw new Error(
        `字段 exportPresets[${index}].options.hideFirstPageNumber 必须是布尔值`,
      );
    }
    if (opts.headerTemplate !== undefined && typeof opts.headerTemplate !== 'string') {
      throw new Error(
        `字段 exportPresets[${index}].options.headerTemplate 必须是字符串`,
      );
    }
    if (opts.footerTemplate !== undefined && typeof opts.footerTemplate !== 'string') {
      throw new Error(
        `字段 exportPresets[${index}].options.footerTemplate 必须是字符串`,
      );
    }
    ids.add(id);
    names.add(nameKey);
    result.push({
      id,
      name: validatedName.name,
      version: typeof rawVersion === 'number' ? rawVersion : EXPORT_PRESET_VERSION,
      options: normalizeExportPresetOptions(options),
    });
  }
  return result;
}

export function normalizeExportPresetForStore(preset: ExportPreset): ExportPreset {
  const validatedName = validateExportPresetName(preset.name);
  return {
    id: preset.id.trim() || createExportPresetId(),
    name: validatedName.ok ? validatedName.name : `预设 ${preset.id}`,
    version:
      typeof preset.version === 'number' &&
      Number.isInteger(preset.version) &&
      preset.version > 0
        ? preset.version
        : EXPORT_PRESET_VERSION,
    options: normalizeExportPresetOptions(preset.options),
  };
}

export function upsertExportPreset(
  presets: readonly ExportPreset[],
  preset: ExportPreset,
): ExportPreset[] {
  const normalized = normalizeExportPresetForStore(preset);
  const exists = presets.some((entry) => entry.id === normalized.id);
  return exists
    ? presets.map((entry) => (entry.id === normalized.id ? normalized : entry))
    : [...presets, normalized];
}

export function removeExportPreset(
  presets: readonly ExportPreset[],
  id: string,
): ExportPreset[] {
  return presets.filter((entry) => entry.id !== id);
}
