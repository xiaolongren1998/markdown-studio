import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EXPORT_OPTIONS,
  EXPORT_PRESET_NAME_MAX_LENGTH,
  EXPORT_PRESET_VERSION,
  areExportPresetOptionsEqual,
  createDefaultExportOptions,
  createExportPreset,
  findExportPresetByName,
  normalizeExportPresetOptions,
  removeExportPreset,
  sanitizeExportPresets,
  upsertExportPreset,
  validateExportPresetName,
  validateExportPresetsForImport,
  type ExportPreset,
} from '../../src/core/markdown/exportPresets';

function makePreset(overrides: Partial<ExportPreset> = {}): ExportPreset {
  return {
    id: 'preset-1',
    name: '博客 HTML 浅色',
    version: 1,
    options: { ...DEFAULT_EXPORT_OPTIONS, theme: 'paper' },
    ...overrides,
  };
}

describe('exportPresets', () => {
  it('provides defaults matching the existing export dialog behavior', () => {
    expect(createDefaultExportOptions()).toEqual({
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
    });
    const defaults = createDefaultExportOptions();
    defaults.theme = 'dark';
    expect(DEFAULT_EXPORT_OPTIONS.theme).toBe('light');
  });

  it('validates preset names for empty and overly long input', () => {
    expect(validateExportPresetName('  博客  ')).toEqual({ ok: true, name: '博客' });
    expect(validateExportPresetName('   ')).toEqual({
      ok: false,
      error: '预设名称不能为空',
    });
    const tooLong = 'x'.repeat(EXPORT_PRESET_NAME_MAX_LENGTH + 1);
    expect(validateExportPresetName(tooLong).ok).toBe(false);
    expect(validateExportPresetName(tooLong)).toMatchObject({
      ok: false,
      error: `预设名称不能超过 ${EXPORT_PRESET_NAME_MAX_LENGTH} 个字符`,
    });
    expect(validateExportPresetName('x'.repeat(EXPORT_PRESET_NAME_MAX_LENGTH)).ok).toBe(true);
  });

  it('finds duplicate preset names case-insensitively while ignoring the edited preset', () => {
    const presets = [makePreset(), makePreset({ id: 'preset-2', name: 'A4 正式 PDF' })];
    expect(findExportPresetByName(presets, ' 博客 html 浅色 ')?.id).toBe('preset-1');
    expect(findExportPresetByName(presets, '博客 HTML 浅色', 'preset-1')).toBeUndefined();
    expect(findExportPresetByName(presets, '不存在')).toBeUndefined();
  });

  it('creates unique ids and clones options', () => {
    const options = { ...DEFAULT_EXPORT_OPTIONS, format: 'pdf' as const, marginMm: 25 };
    const first = createExportPreset(' A4 正式 PDF ', options);
    const second = createExportPreset('另一个', options, [first.id]);
    expect(first.id).not.toBe(second.id);
    expect(first.name).toBe('A4 正式 PDF');
    expect(first.version).toBe(EXPORT_PRESET_VERSION);
    expect(first.options).toEqual(options);
    expect(first.options).not.toBe(options);
  });

  it('compares options and normalizes out-of-range values', () => {
    expect(
      areExportPresetOptionsEqual(DEFAULT_EXPORT_OPTIONS, { ...DEFAULT_EXPORT_OPTIONS }),
    ).toBe(true);
    expect(
      areExportPresetOptionsEqual(DEFAULT_EXPORT_OPTIONS, {
        ...DEFAULT_EXPORT_OPTIONS,
        format: 'pdf',
      }),
    ).toBe(false);

    expect(
      normalizeExportPresetOptions({
        format: 'rtf',
        theme: 'neon',
        pageSize: 'B5',
        marginMm: 200,
        includeFrontMatter: 'yes',
        showPageHeader: 0,
        tocMaxDepth: 99,
        codeLineNumbers: 'yes',
      }),
    ).toEqual({
      format: 'html',
      theme: 'light',
      pageSize: 'A4',
      marginMm: 50,
      includeFrontMatter: true,
      showPageHeader: true,
      includeToc: false,
      tocMaxDepth: 6,
      codeLineNumbers: false,
      showPageNumbers: false,
      hideFirstPageNumber: false,
      headerTemplate: '',
      footerTemplate: '',
    });
    expect(
      normalizeExportPresetOptions({
        includeToc: true,
        tocMaxDepth: 0,
        codeLineNumbers: true,
        showPageNumbers: true,
        hideFirstPageNumber: true,
        headerTemplate: `  文档标题\u0000{page}  `,
        footerTemplate: 'x'.repeat(260),
      }),
    ).toMatchObject({
      includeToc: true,
      tocMaxDepth: 1,
      codeLineNumbers: true,
      showPageNumbers: true,
      hideFirstPageNumber: true,
      headerTemplate: '文档标题 {page}',
      footerTemplate: 'x'.repeat(200),
    });
  });

  it('sanitizes persisted presets leniently and upserts or removes them', () => {
    const restored = sanitizeExportPresets([
      {
        id: 'a',
        name: ' 预置 A ',
        version: 2,
        options: { format: 'pdf', theme: 'dark', pageSize: 'Letter', marginMm: 12 },
        unknown: true,
      },
      { id: 'b', name: '预置 A' },
      { id: 'a', name: '重复 id' },
      { id: '', name: '无 id' },
      null,
      { id: 'c', name: '' },
    ]);
    expect(restored.map((preset) => preset.name)).toEqual(['预置 A', '重复 id', '无 id']);
    expect(restored[0]).toMatchObject({
      id: 'a',
      version: 2,
      options: {
        format: 'pdf',
        theme: 'dark',
        pageSize: 'Letter',
        marginMm: 12,
        includeFrontMatter: true,
        showPageHeader: true,
      },
    });
    const ids = restored.map((preset) => preset.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(restored[1].id).not.toBe('a');
    expect(restored[1].id).not.toBe('');
    expect(restored[2].id).not.toBe('');
    expect(restored[2].id).not.toBe('a');
    expect(restored[2].id).not.toBe(restored[1].id);

    const created = makePreset({ id: 'new', name: '新预设' });
    const inserted = upsertExportPreset(restored, created);
    expect(inserted.map((preset) => preset.name)).toEqual([
      '预置 A',
      '重复 id',
      '无 id',
      '新预设',
    ]);
    const updated = upsertExportPreset(inserted, { ...created, name: '新预设改名' });
    expect(updated.find((preset) => preset.id === 'new')?.name).toBe('新预设改名');
    expect(updated).toHaveLength(4);
    expect(removeExportPreset(updated, 'new').map((preset) => preset.name)).toEqual([
      '预置 A',
      '重复 id',
      '无 id',
    ]);
  });

  it('validates imported presets strictly and warns about unknown option keys', () => {
    const warnings: string[] = [];
    const presets = validateExportPresetsForImport(
      [
        {
          id: 'export-preset-blog',
          name: ' 博客 HTML ',
          version: 1,
          options: {
            format: 'html',
            theme: 'paper',
            pageSize: 'A4',
            marginMm: 18,
            includeFrontMatter: false,
            showPageHeader: true,
            futureOption: 'ignored',
          },
        },
        {
          id: 'export-preset-pdf',
          name: '正式 PDF',
          options: { format: 'pdf', pageSize: 'Letter', marginMm: 25 },
        },
      ],
      warnings,
    );
    expect(presets).toHaveLength(2);
    expect(presets[0]).toMatchObject({
      id: 'export-preset-blog',
      name: '博客 HTML',
      version: 1,
      options: { theme: 'paper', includeFrontMatter: false },
    });
    expect(presets[1]).toMatchObject({
      id: 'export-preset-pdf',
      name: '正式 PDF',
      version: EXPORT_PRESET_VERSION,
      options: {
        format: 'pdf',
        theme: 'light',
        pageSize: 'Letter',
        marginMm: 25,
        includeFrontMatter: true,
        showPageHeader: true,
      },
    });
    expect(warnings).toContain(
      '已忽略导出预设「博客 HTML」中的未知选项：futureOption',
    );

    expect(() => validateExportPresetsForImport('all', [])).toThrow(
      '字段 exportPresets 必须是导出预设数组',
    );
    expect(() => validateExportPresetsForImport([{ id: '', name: 'x' }], [])).toThrow(
      '字段 exportPresets[0].id 必须是非空字符串',
    );
    expect(() =>
      validateExportPresetsForImport([{ id: 'a', name: '', options: {} }], []),
    ).toThrow('字段 exportPresets[0].name 无效：预设名称不能为空');
    expect(() =>
      validateExportPresetsForImport(
        [
          { id: 'a', name: '同名', options: {} },
          { id: 'b', name: ' 同名 ', options: {} },
        ],
        [],
      ),
    ).toThrow('字段 exportPresets 包含重名预设：同名');
    expect(() =>
      validateExportPresetsForImport([{ id: 'a', name: 'A', options: {} }], []),
    ).not.toThrow();
    expect(() =>
      validateExportPresetsForImport(
        [{ id: 'a', name: 'Word 预设', options: { format: 'docx' } }],
        [],
      ),
    ).not.toThrow();
    expect(() =>
      validateExportPresetsForImport([{ id: 'a', name: 'A', options: { format: 'rtf' } }], []),
    ).toThrow('字段 exportPresets[0].options.format 必须是 html、pdf、docx、epub 或 latex');
    expect(() =>
      validateExportPresetsForImport(
        [
          { id: 'a', name: 'A', options: {} },
          { id: 'a', name: 'B', options: {} },
        ],
        [],
      ),
    ).toThrow('字段 exportPresets 包含重复 id：a');
    expect(() =>
      validateExportPresetsForImport([{ id: 'a', name: 'A', version: 0, options: {} }], []),
    ).toThrow('字段 exportPresets[0].version 必须是正整数');
    expect(() =>
      validateExportPresetsForImport([{ id: 'a', name: 'A' }], []),
    ).toThrow('字段 exportPresets[0].options 必须是导出选项对象');
    expect(() =>
      validateExportPresetsForImport([{ id: 'a', name: 'A', options: { format: 'rtf' } }], []),
    ).toThrow('字段 exportPresets[0].options.format 必须是 html、pdf、docx、epub 或 latex');
    expect(() =>
      validateExportPresetsForImport([{ id: 'a', name: 'A', options: { theme: 'neon' } }], []),
    ).toThrow('字段 exportPresets[0].options.theme 必须是 light、dark 或 paper');
    expect(() =>
      validateExportPresetsForImport([{ id: 'a', name: 'A', options: { pageSize: 'B5' } }], []),
    ).toThrow('字段 exportPresets[0].options.pageSize 必须是 A4 或 Letter');
    expect(() =>
      validateExportPresetsForImport([{ id: 'a', name: 'A', options: { marginMm: 99 } }], []),
    ).toThrow('字段 exportPresets[0].options.marginMm 超出允许范围（5–50mm）');
    expect(() =>
      validateExportPresetsForImport(
        [{ id: 'a', name: 'A', options: { includeFrontMatter: 'yes' } }],
        [],
      ),
    ).toThrow('字段 exportPresets[0].options.includeFrontMatter 必须是布尔值');
    expect(() =>
      validateExportPresetsForImport(
        [{ id: 'a', name: 'A', options: { showPageHeader: 1 } }],
        [],
      ),
    ).toThrow('字段 exportPresets[0].options.showPageHeader 必须是布尔值');
    expect(() =>
      validateExportPresetsForImport(
        [{ id: 'a', name: 'A', options: { includeToc: 'yes' } }],
        [],
      ),
    ).toThrow('字段 exportPresets[0].options.includeToc 必须是布尔值');
    expect(() =>
      validateExportPresetsForImport(
        [{ id: 'a', name: 'A', options: { codeLineNumbers: 1 } }],
        [],
      ),
    ).toThrow('字段 exportPresets[0].options.codeLineNumbers 必须是布尔值');
    expect(() =>
      validateExportPresetsForImport(
        [{ id: 'a', name: 'A', options: { showPageNumbers: 'true' } }],
        [],
      ),
    ).toThrow('字段 exportPresets[0].options.showPageNumbers 必须是布尔值');
    expect(() =>
      validateExportPresetsForImport(
        [{ id: 'a', name: 'A', options: { tocMaxDepth: 7 } }],
        [],
      ),
    ).toThrow('字段 exportPresets[0].options.tocMaxDepth 必须是 1–6 的整数');
    expect(() =>
      validateExportPresetsForImport(
        [{ id: 'a', name: 'A', options: { tocMaxDepth: 2.5 } }],
        [],
      ),
    ).toThrow('字段 exportPresets[0].options.tocMaxDepth 必须是 1–6 的整数');
    expect(() =>
      validateExportPresetsForImport(
        [{ id: 'a', name: 'A', options: { hideFirstPageNumber: 1 } }],
        [],
      ),
    ).toThrow('字段 exportPresets[0].options.hideFirstPageNumber 必须是布尔值');
    expect(() =>
      validateExportPresetsForImport(
        [{ id: 'a', name: 'A', options: { headerTemplate: 1 } }],
        [],
      ),
    ).toThrow('字段 exportPresets[0].options.headerTemplate 必须是字符串');
    expect(() =>
      validateExportPresetsForImport(
        [{ id: 'a', name: 'A', options: { footerTemplate: null } }],
        [],
      ),
    ).toThrow('字段 exportPresets[0].options.footerTemplate 必须是字符串');
  });
});
