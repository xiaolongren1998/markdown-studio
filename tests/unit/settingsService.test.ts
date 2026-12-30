// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from 'vitest';
import { mergeSettingsWithDefaults, settingsService } from '../../src/services/storage-service/settingsService';
import { DEFAULT_SETTINGS } from '../../src/types/settings';

describe('settingsService compatibility', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('fills missing fields from defaults for legacy settings', async () => {
    localStorage.setItem(
      'markdown-studio.settings',
      JSON.stringify({
        theme: 'dark',
        defaultMode: 'source',
        showSidebar: false,
        showOutline: true,
        sidebarWidth: 240,
        outlineWidth: 220,
        autoSave: true,
        autoSaveDelay: 1500,
        defaultFontSize: 16,
        lastWorkspace: 'D:/notes',
        recentFiles: ['D:/notes/a.md'],
        window: { width: 1000 },
      }),
    );

    const loaded = await settingsService.load();
    expect(loaded.language).toBe('zh-CN');
    expect(loaded.theme).toBe('dark');
    expect(loaded.defaultMode).toBe('source');
    expect(loaded.lastWorkspace).toBe('D:/notes');
    expect(loaded.editorMaxWidth).toBe(0);
    expect(loaded.editorLineHeight).toBe(1.8);
    expect(loaded.typographyPreset).toBe('default');
    expect(loaded.paragraphSpacing).toBe(1);
    expect(loaded.bodyFontFamily).toBe(DEFAULT_SETTINGS.bodyFontFamily);
    expect(loaded.codeFontFamily).toBe(DEFAULT_SETTINGS.codeFontFamily);
    expect(loaded.keybindings).toEqual({});
    expect(loaded.customThemes).toEqual([]);
    expect(loaded.activeThemeId).toBeNull();
    expect(loaded.typographyEnabled).toBe(true);
    expect(loaded.typographyRules).toEqual(DEFAULT_SETTINGS.typographyRules);
    expect(loaded.typographyCheckCodeBlocks).toBe(false);
    expect(loaded.autoPairPunctuation).toBe(true);
    expect(loaded.wrapSelectionWithPair).toBe(true);
    expect(loaded.paragraphFocusMode).toBe('off');
    expect(loaded.paragraphFocusDimLevel).toBe('medium');
    expect(loaded.sentenceFocusHighlight).toBe(false);
    expect(loaded.extensions).toEqual({
      highlight: false,
      superscript: false,
      subscript: false,
      definitionList: false,
    });
    expect(loaded.openFiles).toEqual([]);
    expect(loaded.activeFilePath).toBeNull();
    expect(loaded.outlineVisibleLevels).toEqual([1, 2, 3, 4, 5, 6]);
    expect(loaded.window).toEqual({
      width: 1000,
      height: DEFAULT_SETTINGS.window.height,
      x: null,
      y: null,
      maximized: false,
    });
  });

  it('normalizes the interface language setting', () => {
    expect(mergeSettingsWithDefaults({}).language).toBe('zh-CN');
    expect(mergeSettingsWithDefaults({ language: 'en-US' }).language).toBe('en-US');
    expect(mergeSettingsWithDefaults({ language: 'fr-FR' as never }).language).toBe('zh-CN');
  });

  it('normalizes extension switches and falls back to disabled defaults', () => {
    const normalized = mergeSettingsWithDefaults({
      extensions: {
        highlight: true,
        superscript: 'yes' as never,
        definitionList: true,
      },
    });
    expect(normalized.extensions).toEqual({
      highlight: true,
      superscript: false,
      subscript: false,
      definitionList: true,
    });
    expect(mergeSettingsWithDefaults({}).extensions).toEqual({
      highlight: false,
      superscript: false,
      subscript: false,
      definitionList: false,
    });
  });

  it('falls back to defaults for invalid JSON or invalid values', async () => {
    localStorage.setItem('markdown-studio.settings', '{bad json');
    expect(await settingsService.load()).toEqual(DEFAULT_SETTINGS);

    const normalized = mergeSettingsWithDefaults({
      defaultMode: 'split' as never,
      defaultFontSize: 90,
      editorLineHeight: 0.4,
      autoSaveDelay: 10,
    });
    expect(normalized.defaultMode).toBe('wysiwyg');
    expect(normalized.defaultFontSize).toBe(24);
    expect(normalized.editorLineHeight).toBe(1.2);
    expect(normalized.autoSaveDelay).toBe(500);

    const withDefaults = mergeSettingsWithDefaults({ editorLineHeight: undefined });
    expect(withDefaults.editorLineHeight).toBe(DEFAULT_SETTINGS.editorLineHeight);

    const withOutlineLevels = mergeSettingsWithDefaults({
      outlineVisibleLevels: [3, 1, 3, 9] as never,
    });
    expect(withOutlineLevels.outlineVisibleLevels).toEqual([1, 3]);
    const withInvalidOutlineLevels = mergeSettingsWithDefaults({
      outlineVisibleLevels: 'all' as never,
    });
    expect(withInvalidOutlineLevels.outlineVisibleLevels).toEqual([1, 2, 3, 4, 5, 6]);

    const withKeybindings = mergeSettingsWithDefaults({
      keybindings: {
        'file.save': 'alt+ctrl+s',
        'file.open': '',
        'file.new': 'Esc',
      },
    });
    expect(withKeybindings.keybindings).toEqual({
      'file.save': 'Ctrl+Alt+S',
      'file.open': '',
    });
  });

  it('sanitizes typography fields and detects matching presets', () => {
    const normalized = mergeSettingsWithDefaults({
      defaultFontSize: 99,
      editorLineHeight: 0.2,
      paragraphSpacing: 99,
      bodyFontFamily: 'Arial; background: url(x)',
      codeFontFamily: '<script>alert(1)</script>',
    });
    expect(normalized.defaultFontSize).toBe(24);
    expect(normalized.editorLineHeight).toBe(1.2);
    expect(normalized.paragraphSpacing).toBe(2.5);
    expect(normalized.bodyFontFamily).toBe(DEFAULT_SETTINGS.bodyFontFamily);
    expect(normalized.codeFontFamily).toBe(DEFAULT_SETTINGS.codeFontFamily);
    expect(normalized.typographyPreset).toBe('custom');

    const comfortable = mergeSettingsWithDefaults({
      defaultFontSize: 17,
      editorLineHeight: 2,
      paragraphSpacing: 1.4,
    });
    expect(comfortable.typographyPreset).toBe('comfortable');

    const legacyDefault = mergeSettingsWithDefaults({
      defaultFontSize: 16,
      editorLineHeight: 1.8,
    });
    expect(legacyDefault.typographyPreset).toBe('default');
    expect(legacyDefault.paragraphSpacing).toBe(1);
  });

  it('sanitizes typography check settings and rule toggles', () => {
    const normalized = mergeSettingsWithDefaults({
      typographyEnabled: 'yes' as never,
      typographyCheckCodeBlocks: 1 as never,
      autoPairPunctuation: 'yes' as never,
      wrapSelectionWithPair: 0 as never,
      paragraphFocusMode: 'focus' as never,
      paragraphFocusDimLevel: 'strong' as never,
      sentenceFocusHighlight: 'yes' as never,
      typographyRules: {
        'cjk-latin-spacing': false,
        'spacing-whitespace': 'yes' as never,
        'unknown-rule': true,
      } as never,
    });
    expect(normalized.typographyEnabled).toBe(true);
    expect(normalized.typographyCheckCodeBlocks).toBe(false);
    expect(normalized.autoPairPunctuation).toBe(true);
    expect(normalized.wrapSelectionWithPair).toBe(true);
    expect(normalized.paragraphFocusMode).toBe('off');
    expect(normalized.paragraphFocusDimLevel).toBe('medium');
    expect(normalized.sentenceFocusHighlight).toBe(false);
    expect(normalized.typographyRules).toEqual({
      'cjk-latin-spacing': false,
      'halfwidth-punctuation': true,
      'repeated-punctuation': true,
      'unpaired-quotes': true,
      'spacing-whitespace': false,
    });
  });

  it('normalizes export presets and keeps legacy settings compatible', () => {
    expect(mergeSettingsWithDefaults({}).exportPresets).toEqual([]);
    const normalized = mergeSettingsWithDefaults({
      exportPresets: [
        {
          id: 'blog',
          name: ' 博客 ',
          version: 1,
          options: {
            format: 'html',
            theme: 'paper',
            pageSize: 'A4',
            marginMm: 18,
            includeFrontMatter: false,
            showPageHeader: true,
          },
        },
        { id: '', name: '' },
      ] as never,
    });
    expect(normalized.exportPresets).toEqual([
      {
        id: 'blog',
        name: '博客',
        version: 1,
        options: {
          format: 'html',
          theme: 'paper',
          pageSize: 'A4',
          marginMm: 18,
          includeFrontMatter: false,
          showPageHeader: true,
          includeToc: false,
          tocMaxDepth: 3,
          codeLineNumbers: false,
          showPageNumbers: false,
          hideFirstPageNumber: false,
          headerTemplate: '',
          footerTemplate: '',
        },
      },
    ]);
  });

  it('sanitizes pandoc path and keeps legacy settings compatible', () => {
    expect(mergeSettingsWithDefaults({}).pandocPath).toBe('');
    expect(
      mergeSettingsWithDefaults({ pandocPath: '  C:\\Program Files\\Pandoc\\pandoc.exe ' })
        .pandocPath,
    ).toBe('C:\\Program Files\\Pandoc\\pandoc.exe');
    expect(mergeSettingsWithDefaults({ pandocPath: 42 } as never).pandocPath).toBe('');
    expect(mergeSettingsWithDefaults({ pandocPath: 'C:\\Bad\u0000Path' }).pandocPath).toBe(
      'C:\\BadPath',
    );
  });

  it('drops invalid theme packs and clears a dangling active theme id', () => {
    const merged = mergeSettingsWithDefaults({
      customThemes: [
        {
          id: 'ocean',
          name: 'Ocean',
          version: '1.0.0',
          base: 'both',
          variables: { light: { '--accent-color': '#0ea5e9' } },
        },
        {
          id: 'broken',
          name: 'Broken',
          version: '1.0.0',
          base: 'both',
          variables: { light: { '--accent-color': 'url(x)' } },
        },
      ],
      activeThemeId: 'broken',
    });
    expect(merged.customThemes.map((pack) => pack.id)).toEqual(['ocean']);
    expect(merged.activeThemeId).toBeNull();

    const validActive = mergeSettingsWithDefaults({
      customThemes: merged.customThemes,
      activeThemeId: 'ocean',
    });
    expect(validActive.activeThemeId).toBe('ocean');
  });
});
