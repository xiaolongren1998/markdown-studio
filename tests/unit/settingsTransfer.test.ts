import { describe, expect, it } from 'vitest';
import {
  buildSettingsExport,
  parseSettingsImport,
  serializeSettingsExport,
  SETTINGS_EXPORT_SCHEMA_VERSION,
  SettingsImportError,
} from '../../src/services/storage-service/settingsTransfer';
import { DEFAULT_SETTINGS, type AppSettings } from '../../src/types/settings';

const sampleThemePack = {
  id: 'ocean',
  name: 'Ocean',
  author: 'Tester',
  version: '1.0.0',
  base: 'both' as const,
  variables: {
    light: { '--accent-color': '#0ea5e9' },
    dark: { '--accent-color': '#38bdf8' },
  },
};

function sampleSettings(): AppSettings {
  return {
    ...DEFAULT_SETTINGS,
    theme: 'dark',
    defaultMode: 'source',
    defaultFontSize: 18,
    editorLineHeight: 2,
    typographyPreset: 'comfortable' as const,
    bodyFontFamily: "'Noto Sans CJK SC', sans-serif",
    codeFontFamily: "'JetBrains Mono', monospace",
    paragraphSpacing: 1.4,
    editorMaxWidth: 1200,
    sidebarWidth: 260,
    outlineVisibleLevels: [1, 2],
    autoSave: false,
    autoSaveDelay: 2500,
    keybindings: { 'file.save': 'Ctrl+Alt+S' },
    customThemes: [sampleThemePack],
    activeThemeId: 'ocean',
    lastWorkspace: 'D:/secret-workspace',
    sidebarRoot: 'D:/secret-root',
    recentFiles: ['D:/secret-root/a.md'],
    openFiles: ['D:/secret-root/a.md'],
    activeFilePath: 'D:/secret-root/a.md',
    window: { width: 1440, height: 900, x: 10, y: 20, maximized: true },
  };
}

describe('settings export', () => {
  it('exports portable fields and drops machine/session state', () => {
    const exported = buildSettingsExport(sampleSettings(), {
      appVersion: '9.9.9',
      now: new Date('2026-12-24T08:00:00.000Z'),
    });

    expect(exported.schemaVersion).toBe(SETTINGS_EXPORT_SCHEMA_VERSION);
    expect(exported.appVersion).toBe('9.9.9');
    expect(exported.exportedAt).toBe('2026-12-24T08:00:00.000Z');
    expect(exported.settings.theme).toBe('dark');
    expect(exported.settings.language).toBe('zh-CN');
    expect(exported.settings.defaultFontSize).toBe(18);
    expect(exported.settings.editorLineHeight).toBe(2);
    expect(exported.settings.typographyPreset).toBe('comfortable');
    expect(exported.settings.bodyFontFamily).toBe("'Noto Sans CJK SC', sans-serif");
    expect(exported.settings.codeFontFamily).toBe("'JetBrains Mono', monospace");
    expect(exported.settings.paragraphSpacing).toBe(1.4);
    expect(exported.settings.outlineVisibleLevels).toEqual([1, 2]);
    expect(exported.settings.keybindings).toEqual({ 'file.save': 'Ctrl+Alt+S' });
    expect(exported.settings.customThemes).toEqual([sampleThemePack]);
    expect(exported.settings.activeThemeId).toBe('ocean');

    const exportedKeys = Object.keys(exported.settings);
    for (const machineKey of [
      'lastWorkspace',
      'sidebarRoot',
      'recentFiles',
      'openFiles',
      'activeFilePath',
      'window',
    ]) {
      expect(exportedKeys).not.toContain(machineKey);
    }
    expect(serializeSettingsExport(sampleSettings())).not.toContain('secret-workspace');
  });

  it('round-trips exported settings through import validation', () => {
    const raw = serializeSettingsExport(sampleSettings(), {
      now: new Date('2026-12-24T08:00:00.000Z'),
    });
    const parsed = parseSettingsImport(raw);

    expect(parsed.warnings).toEqual([]);
    expect(parsed.settings).toEqual({
      language: 'zh-CN',
      theme: 'dark',
      defaultMode: 'source',
      showSidebar: true,
      showOutline: true,
      showRevisionInStatusBar: false,
      typographyEnabled: true,
      typographyRules: {
        'cjk-latin-spacing': true,
        'halfwidth-punctuation': true,
        'repeated-punctuation': true,
        'unpaired-quotes': true,
        'spacing-whitespace': false,
      },
      typographyCheckCodeBlocks: false,
      autoPairPunctuation: true,
      wrapSelectionWithPair: true,
      paragraphFocusMode: 'off',
      paragraphFocusDimLevel: 'medium',
      sentenceFocusHighlight: false,
      extensions: { ...DEFAULT_SETTINGS.extensions },
      exportPresets: [],
      pandocPath: '',
      sidebarWidth: 260,
      outlineWidth: 220,
      outlineVisibleLevels: [1, 2],
      editorMaxWidth: 1200,
      autoSave: false,
      autoSaveDelay: 2500,
      historyEnabled: true,
      historyMaxSnapshots: 30,
      historyMaxDays: 30,
      defaultFontSize: 18,
      editorLineHeight: 2,
      typographyPreset: 'comfortable',
      bodyFontFamily: "'Noto Sans CJK SC', sans-serif",
      codeFontFamily: "'JetBrains Mono', monospace",
      paragraphSpacing: 1.4,
      keybindings: { 'file.save': 'Ctrl+Alt+S' },
      customThemes: [sampleThemePack],
      activeThemeId: 'ocean',
    });
  });
});

describe('settings import validation', () => {
  const wrap = (settings: unknown, schemaVersion: unknown = SETTINGS_EXPORT_SCHEMA_VERSION) =>
    JSON.stringify({ schemaVersion, exportedAt: '2026-12-24T08:00:00.000Z', settings });

  it('ignores unknown fields and machine-related fields with warnings', () => {
    const parsed = parseSettingsImport(
      wrap({
        theme: 'light',
        futureField: 'x',
        lastWorkspace: 'D:/old',
        window: { width: 1000 },
        keybindings: { 'file.save': 'Ctrl+Alt+S', 'unknown.command': 'Ctrl+U' },
      }),
    );

    expect(parsed.settings.theme).toBe('light');
    expect(parsed.settings.lastWorkspace).toBeUndefined();
    expect(parsed.settings.window).toBeUndefined();
    expect(parsed.settings.keybindings).toEqual({ 'file.save': 'Ctrl+Alt+S' });
    expect(parsed.warnings).toContain('已忽略未知设置字段：futureField');
    expect(parsed.warnings).toContain('已忽略机器相关设置：lastWorkspace');
    expect(parsed.warnings).toContain('已忽略机器相关设置：window');
    expect(parsed.warnings).toContain('已忽略无效的快捷键绑定：unknown.command');
  });

  it('rejects malformed JSON and unsupported schema versions', () => {
    expect(() => parseSettingsImport('{bad')).toThrow(SettingsImportError);
    expect(() => parseSettingsImport('[]')).toThrow('顶层必须是 JSON 对象');
    expect(() => parseSettingsImport(JSON.stringify({ settings: {} }))).toThrow('schemaVersion');
    expect(() => parseSettingsImport(wrap({ theme: 'dark' }, 2))).toThrow('不支持的设置文件版本');
    expect(() => parseSettingsImport('{"schemaVersion":1}')).toThrow('缺少 settings 对象');
  });

  it('rejects type mismatches and out-of-range values with clear messages', () => {
    expect(() => parseSettingsImport(wrap({ historyEnabled: 'yes' }))).toThrow('historyEnabled');
    expect(() => parseSettingsImport(wrap({ historyMaxSnapshots: 0 }))).toThrow('historyMaxSnapshots');
    expect(() => parseSettingsImport(wrap({ historyMaxDays: 9999 }))).toThrow('historyMaxDays');
    expect(() => parseSettingsImport(wrap({ theme: 'blue' }))).toThrow('theme');
    expect(() => parseSettingsImport(wrap({ language: 'fr-FR' }))).toThrow(
      '字段 language 必须是 zh-CN 或 en-US',
    );
    expect(parseSettingsImport(wrap({ language: 'en-US' })).settings.language).toBe('en-US');
    expect(() => parseSettingsImport(wrap({ defaultMode: 'split' }))).toThrow('defaultMode');
    expect(() => parseSettingsImport(wrap({ autoSave: 'yes' }))).toThrow('autoSave 必须是布尔值');
    expect(() => parseSettingsImport(wrap({ defaultFontSize: 99 }))).toThrow('defaultFontSize 超出允许范围');
    expect(() => parseSettingsImport(wrap({ editorLineHeight: 0.5 }))).toThrow('editorLineHeight 超出允许范围');
    expect(() => parseSettingsImport(wrap({ autoSaveDelay: 10 }))).toThrow('autoSaveDelay 超出允许范围');
    expect(() => parseSettingsImport(wrap({ editorMaxWidth: 100 }))).toThrow('editorMaxWidth');
    expect(() => parseSettingsImport(wrap({ typographyPreset: 'fancy' }))).toThrow('typographyPreset');
    expect(() => parseSettingsImport(wrap({ paragraphSpacing: 9 }))).toThrow('paragraphSpacing 超出允许范围');
    expect(() => parseSettingsImport(wrap({ bodyFontFamily: 'Arial; background: url(x)' }))).toThrow(
      'bodyFontFamily 包含不支持的字符',
    );
    expect(() => parseSettingsImport(wrap({ codeFontFamily: 123 }))).toThrow('codeFontFamily 必须是字符串');
    expect(() => parseSettingsImport(wrap({ keybindings: [] }))).toThrow('keybindings 必须是快捷键映射对象');
    expect(() => parseSettingsImport(wrap({ keybindings: { 'file.save': 1 } }))).toThrow('keybindings.file.save');
    expect(() => parseSettingsImport(wrap({ customThemes: {} }))).toThrow('customThemes 必须是主题包数组');
    expect(() => parseSettingsImport(wrap({ customThemes: ['bad'] }))).toThrow('customThemes[0]');
    expect(() =>
      parseSettingsImport(
        wrap({
          customThemes: [
            { id: 'ocean', name: 'Ocean', version: '1.0.0', base: 'both', variables: { light: { '--evil': '#fff' } } },
          ],
        }),
      ),
    ).toThrow('字段 customThemes[0] 无效');
    expect(() => parseSettingsImport(wrap({ activeThemeId: 1 }))).toThrow('activeThemeId');
    expect(() => parseSettingsImport(wrap({ typographyEnabled: 'yes' }))).toThrow(
      'typographyEnabled 必须是布尔值',
    );
    expect(() => parseSettingsImport(wrap({ typographyCheckCodeBlocks: 1 }))).toThrow(
      'typographyCheckCodeBlocks 必须是布尔值',
    );
    expect(() => parseSettingsImport(wrap({ autoPairPunctuation: 'yes' }))).toThrow(
      'autoPairPunctuation 必须是布尔值',
    );
    expect(() => parseSettingsImport(wrap({ wrapSelectionWithPair: 0 }))).toThrow(
      'wrapSelectionWithPair 必须是布尔值',
    );
    expect(() => parseSettingsImport(wrap({ sentenceFocusHighlight: 'yes' }))).toThrow(
      'sentenceFocusHighlight 必须是布尔值',
    );
    expect(() => parseSettingsImport(wrap({ paragraphFocusMode: 'focus' }))).toThrow(
      'paragraphFocusMode 必须是 off、highlight 或 dim',
    );
    expect(() => parseSettingsImport(wrap({ paragraphFocusDimLevel: 'strong' }))).toThrow(
      'paragraphFocusDimLevel 必须是 low、medium 或 high',
    );
    expect(() => parseSettingsImport(wrap({ typographyRules: [] }))).toThrow(
      'typographyRules 必须是规则开关映射对象',
    );
    expect(() =>
      parseSettingsImport(wrap({ typographyRules: { 'cjk-latin-spacing': 'yes' } })),
    ).toThrow('typographyRules.cjk-latin-spacing 必须是布尔值');
    expect(() => parseSettingsImport(wrap({ futureField: true }))).toThrow('没有可导入的设置项');
    expect(() => parseSettingsImport(wrap({ outlineVisibleLevels: 'all' }))).toThrow(
      'outlineVisibleLevels 必须是 1–6 的标题层级数组',
    );
    expect(() => parseSettingsImport(wrap({ outlineVisibleLevels: [1, 7] }))).toThrow(
      'outlineVisibleLevels 包含无效标题层级：7',
    );
    expect(() => parseSettingsImport(wrap({ outlineVisibleLevels: [2, '3'] }))).toThrow(
      'outlineVisibleLevels 包含无效标题层级：3',
    );
  });

  it('deduplicates and sorts outline visible levels on import', () => {
    const parsed = parseSettingsImport(
      wrap({ outlineVisibleLevels: [3, 1, 3, 2] }),
    );
    expect(parsed.settings.outlineVisibleLevels).toEqual([1, 2, 3]);

    const empty = parseSettingsImport(wrap({ outlineVisibleLevels: [] }));
    expect(empty.settings.outlineVisibleLevels).toEqual([]);
  });

  it('sanitizes typography rule switches and warns about unknown rules', () => {
    const parsed = parseSettingsImport(
      wrap({
        typographyEnabled: false,
        typographyCheckCodeBlocks: true,
        typographyRules: {
          'cjk-latin-spacing': false,
          'spacing-whitespace': true,
          'future-rule': true,
        },
      }),
    );
    expect(parsed.settings.typographyEnabled).toBe(false);
    expect(parsed.settings.typographyCheckCodeBlocks).toBe(true);
    expect(parsed.settings.typographyRules).toEqual({
      'cjk-latin-spacing': false,
      'halfwidth-punctuation': true,
      'repeated-punctuation': true,
      'unpaired-quotes': true,
      'spacing-whitespace': true,
    });
    expect(parsed.warnings).toContain('已忽略未知排版规则：future-rule');
  });

  it('validates extension switches and warns about unknown extension ids', () => {
    const parsed = parseSettingsImport(
      wrap({
        extensions: {
          highlight: true,
          definitionList: true,
          futureExtension: true,
        },
      }),
    );
    expect(parsed.settings.extensions).toEqual({
      highlight: true,
      superscript: false,
      subscript: false,
      definitionList: true,
    });
    expect(parsed.warnings).toContain('已忽略未知扩展语法：futureExtension');

    expect(() =>
      parseSettingsImport(wrap({ extensions: { highlight: 'yes' } })),
    ).toThrow('字段 extensions.highlight 必须是布尔值');
    expect(() =>
      parseSettingsImport(wrap({ extensions: 'all' })),
    ).toThrow('字段 extensions 必须是扩展语法开关对象');
  });

  it('validates export presets on import', () => {
    const parsed = parseSettingsImport(
      wrap({
        exportPresets: [
          {
            id: 'export-preset-blog',
            name: '博客 HTML 浅色',
            version: 1,
            options: {
              format: 'html',
              theme: 'paper',
              pageSize: 'A4',
              marginMm: 18,
              includeFrontMatter: true,
              showPageHeader: true,
            },
          },
        ],
      }),
    );
    expect(parsed.settings.exportPresets).toHaveLength(1);
    expect(parsed.settings.exportPresets?.[0]).toMatchObject({
      id: 'export-preset-blog',
      name: '博客 HTML 浅色',
      options: { theme: 'paper', includeFrontMatter: true },
    });

    expect(() =>
      parseSettingsImport(wrap({ exportPresets: 'none' })),
    ).toThrow('字段 exportPresets 必须是导出预设数组');
    expect(() =>
      parseSettingsImport(
        wrap({
          exportPresets: [
            { id: 'a', name: '预设', options: { format: 'rtf' } },
          ],
        }),
      ),
    ).toThrow('字段 exportPresets[0].options.format 必须是 html、pdf、docx、epub 或 latex');
    expect(() =>
      parseSettingsImport(
        wrap({
          exportPresets: [
            { id: 'docx-preset', name: 'Word 预设', options: { format: 'docx' } },
          ],
        }),
      ),
    ).not.toThrow();
  });

  it('validates pandocPath on import', () => {
    const parsed = parseSettingsImport(
      wrap({ pandocPath: '  C:\\Program Files\\Pandoc\\pandoc.exe  ' }),
    );
    expect(parsed.settings.pandocPath).toBe('C:\\Program Files\\Pandoc\\pandoc.exe');

    const cleared = parseSettingsImport(wrap({ pandocPath: '   ' }));
    expect(cleared.settings.pandocPath).toBe('');

    expect(() => parseSettingsImport(wrap({ pandocPath: 42 }))).toThrow(
      '字段 pandocPath 必须是字符串',
    );
    expect(() => parseSettingsImport(wrap({ pandocPath: 'pandoc.exe' }))).toThrow(
      '字段 pandocPath 无效：请输入 Pandoc 可执行文件的完整路径',
    );
    expect(() => parseSettingsImport(wrap({ pandocPath: 'C:\\Pandoc\\bad\nname.exe' }))).toThrow(
      '字段 pandocPath 无效：Pandoc 路径不能包含换行或控制字符',
    );
  });

  it('accepts theme packs and warns when the active theme is missing', () => {
    const parsed = parseSettingsImport(
      wrap({
        customThemes: [sampleThemePack],
        activeThemeId: 'missing',
      }),
    );
    expect(parsed.settings.customThemes).toEqual([sampleThemePack]);
    expect(parsed.settings.activeThemeId).toBeNull();
    expect(parsed.warnings).toContain('已忽略不存在的启用主题：missing');
  });
});
