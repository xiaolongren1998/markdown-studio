import { beforeEach, describe, expect, it } from 'vitest';
import { useSettingsStore } from '../../src/stores/settingsStore';
import { DEFAULT_SETTINGS } from '../../src/types/settings';

describe('settingsStore panel resizing', () => {
  beforeEach(() => {
    useSettingsStore.setState({
      ...DEFAULT_SETTINGS,
      hydrated: false,
      resolvedTheme: 'light',
    });
  });

  it('accumulates sidebar width deltas and clamps to [180, 420]', () => {
    const store = useSettingsStore.getState();
    store.resizeSidebarBy(15);
    store.resizeSidebarBy(25);
    expect(useSettingsStore.getState().sidebarWidth).toBe(280);

    store.resizeSidebarBy(500);
    expect(useSettingsStore.getState().sidebarWidth).toBe(420);

    store.resizeSidebarBy(-500);
    expect(useSettingsStore.getState().sidebarWidth).toBe(180);
  });

  it('accumulates outline width deltas and clamps to [180, 380]', () => {
    const store = useSettingsStore.getState();
    store.resizeOutlineBy(20);
    store.resizeOutlineBy(-5);
    expect(useSettingsStore.getState().outlineWidth).toBe(235);

    store.resizeOutlineBy(300);
    expect(useSettingsStore.getState().outlineWidth).toBe(380);

    store.resizeOutlineBy(-300);
    expect(useSettingsStore.getState().outlineWidth).toBe(180);
  });

  it('normalizes and stores visible outline levels', () => {
    const store = useSettingsStore.getState();
    expect(useSettingsStore.getState().outlineVisibleLevels).toEqual([1, 2, 3, 4, 5, 6]);

    store.setOutlineVisibleLevels([4, 2, 2, 8]);
    expect(useSettingsStore.getState().outlineVisibleLevels).toEqual([2, 4]);

    store.setOutlineVisibleLevels([]);
    expect(useSettingsStore.getState().outlineVisibleLevels).toEqual([]);
  });
});


describe('settingsStore language', () => {
  beforeEach(() => {
    useSettingsStore.setState({
      ...DEFAULT_SETTINGS,
      hydrated: false,
      resolvedTheme: 'light',
    });
  });

  it('updates the language immediately and normalizes invalid values', () => {
    expect(useSettingsStore.getState().language).toBe('zh-CN');
    useSettingsStore.getState().setLanguage('en-US');
    expect(useSettingsStore.getState().language).toBe('en-US');
    useSettingsStore.getState().setLanguage('fr-FR' as never);
    expect(useSettingsStore.getState().language).toBe('zh-CN');
  });
});


describe('settingsStore editor content width', () => {
  beforeEach(() => {
    useSettingsStore.setState({
      ...DEFAULT_SETTINGS,
      hydrated: false,
      resolvedTheme: 'light',
    });
  });

  it('keeps adaptive width as 0 and clamps explicit widths to [640, 2400]', () => {
    const store = useSettingsStore.getState();
    store.setEditorMaxWidth(1200);
    expect(useSettingsStore.getState().editorMaxWidth).toBe(1200);

    store.setEditorMaxWidth(100);
    expect(useSettingsStore.getState().editorMaxWidth).toBe(640);

    store.setEditorMaxWidth(5000);
    expect(useSettingsStore.getState().editorMaxWidth).toBe(2400);

    store.setEditorMaxWidth(0);
    expect(useSettingsStore.getState().editorMaxWidth).toBe(0);
  });
});


describe('settingsStore sidebar root', () => {
  beforeEach(() => {
    useSettingsStore.setState({
      ...DEFAULT_SETTINGS,
      hydrated: false,
      resolvedTheme: 'light',
    });
  });

  it('adopts the parent directory of an opened document', () => {
    useSettingsStore.getState().setSidebarRootFromDocument('D:\\notes\\projects\\guide.md');
    expect(useSettingsStore.getState().sidebarRoot).toBe('D:\\notes\\projects');
  });

  it('supports forward-slash paths', () => {
    useSettingsStore.getState().setSidebarRootFromDocument('D:/notes/guide.md');
    expect(useSettingsStore.getState().sidebarRoot).toBe('D:/notes');
  });

  it('re-anchors when a document from another directory is opened', () => {
    useSettingsStore.getState().setSidebarRootFromDocument('D:\\notes\\a.md');
    useSettingsStore.getState().setSidebarRootFromDocument('E:\\other\\b.md');
    expect(useSettingsStore.getState().sidebarRoot).toBe('E:\\other');
  });

  it('does not touch the explicit workspace when a document is opened', () => {
    useSettingsStore.setState({ lastWorkspace: 'D:\\workspace' });
    useSettingsStore.getState().setSidebarRootFromDocument('E:\\other\\b.md');
    expect(useSettingsStore.getState().lastWorkspace).toBe('D:\\workspace');
    expect(useSettingsStore.getState().sidebarRoot).toBe('E:\\other');
  });

  it('ignores paths without a parent directory', () => {
    useSettingsStore.getState().setSidebarRootFromDocument('guide.md');
    expect(useSettingsStore.getState().sidebarRoot).toBe('');
  });

  it('sets the sidebar root explicitly for a workspace switch', () => {
    useSettingsStore.getState().setSidebarRoot('D:\\workspace');
    expect(useSettingsStore.getState().sidebarRoot).toBe('D:\\workspace');
    expect(useSettingsStore.getState().lastWorkspace).toBe('');
  });
});


describe('settingsStore editor preferences', () => {
  beforeEach(() => {
    useSettingsStore.setState({
      ...DEFAULT_SETTINGS,
      hydrated: false,
      resolvedTheme: 'light',
    });
  });

  it('updates default mode, auto save and clamps font size and delay', () => {
    const store = useSettingsStore.getState();
    store.setDefaultMode('source');
    expect(useSettingsStore.getState().defaultMode).toBe('source');

    store.setDefaultFontSize(20);
    expect(useSettingsStore.getState().defaultFontSize).toBe(20);
    store.setDefaultFontSize(4);
    expect(useSettingsStore.getState().defaultFontSize).toBe(12);
    store.setDefaultFontSize(99);
    expect(useSettingsStore.getState().defaultFontSize).toBe(24);

    store.setAutoSave(false);
    expect(useSettingsStore.getState().autoSave).toBe(false);

    store.setAutoSaveDelay(2000);
    expect(useSettingsStore.getState().autoSaveDelay).toBe(2000);
    store.setAutoSaveDelay(50);
    expect(useSettingsStore.getState().autoSaveDelay).toBe(500);
    store.setAutoSaveDelay(999999);
    expect(useSettingsStore.getState().autoSaveDelay).toBe(10000);
  });

  it('clamps editor line height and rounds to two decimals', () => {
    const store = useSettingsStore.getState();
    store.setEditorLineHeight(2.05);
    expect(useSettingsStore.getState().editorLineHeight).toBe(2.05);
    store.setEditorLineHeight(0.5);
    expect(useSettingsStore.getState().editorLineHeight).toBe(1.2);
    store.setEditorLineHeight(9);
    expect(useSettingsStore.getState().editorLineHeight).toBe(2.4);
  });

  it('applies typography presets and switches to custom after manual tuning', () => {
    const store = useSettingsStore.getState();
    store.setTypographyPreset('comfortable');
    let state = useSettingsStore.getState();
    expect(state.typographyPreset).toBe('comfortable');
    expect(state.defaultFontSize).toBe(17);
    expect(state.editorLineHeight).toBe(2);
    expect(state.paragraphSpacing).toBe(1.4);

    store.setParagraphSpacing(9);
    state = useSettingsStore.getState();
    expect(state.paragraphSpacing).toBe(2.5);
    expect(state.typographyPreset).toBe('custom');

    store.setTypographyPreset('compact');
    state = useSettingsStore.getState();
    expect(state.typographyPreset).toBe('compact');
    expect(state.defaultFontSize).toBe(14);
    expect(state.editorLineHeight).toBe(1.6);
    expect(state.paragraphSpacing).toBe(0.75);

    store.setDefaultFontSize(15);
    state = useSettingsStore.getState();
    expect(state.defaultFontSize).toBe(15);
    expect(state.typographyPreset).toBe('custom');
  });

  it('stores, resets single and resets all keybindings', () => {
    const store = useSettingsStore.getState();
    store.setKeybinding('file.save', ' Ctrl+Alt+S ');
    expect(useSettingsStore.getState().keybindings).toEqual({ 'file.save': 'Ctrl+Alt+S' });

    store.setKeybinding('file.open', '');
    expect(useSettingsStore.getState().keybindings['file.open']).toBe('');

    store.resetKeybinding('file.open');
    expect(useSettingsStore.getState().keybindings).toEqual({ 'file.save': 'Ctrl+Alt+S' });

    store.resetAllKeybindings();
    expect(useSettingsStore.getState().keybindings).toEqual({});
  });

  it('imports portable settings patches while keeping machine/session state', () => {
    useSettingsStore.setState({
      ...DEFAULT_SETTINGS,
      lastWorkspace: 'D:/workspace',
      recentFiles: ['D:/workspace/a.md'],
      openFiles: ['D:/workspace/a.md'],
      activeFilePath: 'D:/workspace/a.md',
    });
    useSettingsStore.getState().importSettingsPatch({
      theme: 'dark',
      defaultFontSize: 20,
      keybindings: { 'file.save': 'ctrl+alt+s' },
    });

    const state = useSettingsStore.getState();
    expect(state.theme).toBe('dark');
    expect(state.resolvedTheme).toBe('dark');
    expect(state.defaultFontSize).toBe(20);
    expect(state.keybindings).toEqual({ 'file.save': 'Ctrl+Alt+S' });
    expect(state.lastWorkspace).toBe('D:/workspace');
    expect(state.recentFiles).toEqual(['D:/workspace/a.md']);
    expect(state.openFiles).toEqual(['D:/workspace/a.md']);
    expect(state.activeFilePath).toBe('D:/workspace/a.md');
  });
});


describe('settingsStore theme packs', () => {
  const pack = {
    id: 'ocean',
    name: 'Ocean',
    version: '1.0.0',
    base: 'both' as const,
    variables: {
      light: { '--accent-color': '#0ea5e9' },
      dark: { '--accent-color': '#38bdf8' },
    },
  };

  beforeEach(() => {
    useSettingsStore.setState({
      ...DEFAULT_SETTINGS,
      hydrated: false,
      resolvedTheme: 'light',
    });
  });

  it('adds theme packs with unique ids, enables and disables them', () => {
    const store = useSettingsStore.getState();
    expect(store.addThemePack(pack)).toBe('ocean');
    expect(store.addThemePack(pack)).toBe('ocean-2');
    expect(useSettingsStore.getState().customThemes.map((item) => item.id)).toEqual([
      'ocean',
      'ocean-2',
    ]);

    store.setActiveThemeId('ocean');
    expect(useSettingsStore.getState().activeThemeId).toBe('ocean');

    store.setActiveThemeId('missing');
    expect(useSettingsStore.getState().activeThemeId).toBe('ocean');

    store.setActiveThemeId(null);
    expect(useSettingsStore.getState().activeThemeId).toBeNull();
  });

  it('falls back to default theme when deleting the active pack', () => {
    const store = useSettingsStore.getState();
    const id = store.addThemePack(pack);
    store.setActiveThemeId(id);
    store.removeThemePack(id);

    const state = useSettingsStore.getState();
    expect(state.customThemes).toEqual([]);
    expect(state.activeThemeId).toBeNull();
  });

  it('imports theme packs and keeps only valid active theme ids', () => {
    useSettingsStore.getState().importSettingsPatch({
      customThemes: [pack],
      activeThemeId: 'ocean',
    });
    expect(useSettingsStore.getState().customThemes).toHaveLength(1);
    expect(useSettingsStore.getState().activeThemeId).toBe('ocean');

    useSettingsStore.getState().importSettingsPatch({ activeThemeId: 'missing' });
    expect(useSettingsStore.getState().activeThemeId).toBeNull();
  });
});


describe('settingsStore document session', () => {
  beforeEach(() => {
    useSettingsStore.setState({
      ...DEFAULT_SETTINGS,
      hydrated: false,
      resolvedTheme: 'light',
    });
  });

  it('stores unique open file paths and the active document path', () => {
    useSettingsStore.getState().setOpenFiles(
      ['D:/notes/a.md', 'D:/notes/b.md', 'd:/NOTES/A.md'],
      'D:/notes/b.md',
    );

    expect(useSettingsStore.getState().openFiles).toEqual(['D:/notes/a.md', 'D:/notes/b.md']);
    expect(useSettingsStore.getState().activeFilePath).toBe('D:/notes/b.md');
  });

  it('does not change the store when the session is unchanged ignoring path case', () => {
    useSettingsStore.getState().setOpenFiles(['D:/notes/a.md'], 'D:/notes/a.md');
    const before = useSettingsStore.getState();
    useSettingsStore.getState().setOpenFiles(['d:/NOTES/A.md'], 'd:/notes/a.md');
    expect(useSettingsStore.getState()).toBe(before);
  });
});

describe('settingsStore document move path remapping', () => {
  beforeEach(() => {
    useSettingsStore.setState({
      ...DEFAULT_SETTINGS,
      hydrated: false,
      resolvedTheme: 'light',
    });
  });

  it('updates file paths, recent files, open files and active path after a file move', () => {
    useSettingsStore.setState({
      lastWorkspace: 'D:\\notes',
      sidebarRoot: 'D:\\notes',
      recentFiles: ['D:\\notes\\old.md', 'D:\\notes\\other.md'],
      openFiles: ['D:\\notes\\old.md', 'D:\\notes\\other.md'],
      activeFilePath: 'D:\\notes\\old.md',
    });

    useSettingsStore.getState().replacePathsAfterDocumentMove('D:\\notes\\old.md', 'D:\\notes\\archive\\new.md');

    expect(useSettingsStore.getState().recentFiles).toEqual([
      'D:\\notes\\archive\\new.md',
      'D:\\notes\\other.md',
    ]);
    expect(useSettingsStore.getState().openFiles).toEqual([
      'D:\\notes\\archive\\new.md',
      'D:\\notes\\other.md',
    ]);
    expect(useSettingsStore.getState().activeFilePath).toBe('D:\\notes\\archive\\new.md');
  });

  it('remaps workspace roots and descendant paths after a directory move', () => {
    useSettingsStore.setState({
      lastWorkspace: 'D:\\notes\\projects',
      sidebarRoot: 'D:\\notes\\projects',
      recentFiles: ['D:\\notes\\projects\\docs\\guide.md'],
      openFiles: ['D:\\notes\\projects\\docs\\guide.md'],
      activeFilePath: 'D:\\notes\\projects\\docs\\guide.md',
    });

    useSettingsStore.getState().replacePathsAfterDocumentMove(
      'D:\\notes\\projects',
      'D:\\notes\\archive\\projects',
      true,
    );

    const state = useSettingsStore.getState();
    expect(state.lastWorkspace).toBe('D:\\notes\\archive\\projects');
    expect(state.sidebarRoot).toBe('D:\\notes\\archive\\projects');
    expect(state.activeFilePath).toBe('D:\\notes\\archive\\projects\\docs\\guide.md');
    expect(state.recentFiles).toEqual(['D:\\notes\\archive\\projects\\docs\\guide.md']);
    expect(state.openFiles).toEqual(['D:\\notes\\archive\\projects\\docs\\guide.md']);
  });
});

describe('settingsStore typography check preferences', () => {
  beforeEach(() => {
    useSettingsStore.setState({
      ...DEFAULT_SETTINGS,
      hydrated: false,
      resolvedTheme: 'light',
    });
  });

  it('toggles the total switch, per-rule switches and code-block checking', () => {
    const store = useSettingsStore.getState();
    store.setTypographyEnabled(false);
    store.setTypographyRule('spacing-whitespace', true);
    store.setTypographyRule('unpaired-quotes', false);
    store.setTypographyCheckCodeBlocks(true);

    const state = useSettingsStore.getState();
    expect(state.typographyEnabled).toBe(false);
    expect(state.typographyRules['spacing-whitespace']).toBe(true);
    expect(state.typographyRules['unpaired-quotes']).toBe(false);
    expect(state.typographyRules['cjk-latin-spacing']).toBe(true);
    expect(state.typographyCheckCodeBlocks).toBe(true);
  });

  it('toggles punctuation auto pairing and selection wrapping', () => {
    const store = useSettingsStore.getState();
    store.setAutoPairPunctuation(false);
    store.setWrapSelectionWithPair(false);
    let state = useSettingsStore.getState();
    expect(state.autoPairPunctuation).toBe(false);
    expect(state.wrapSelectionWithPair).toBe(false);

    store.setAutoPairPunctuation(true);
    store.setWrapSelectionWithPair(true);
    state = useSettingsStore.getState();
    expect(state.autoPairPunctuation).toBe(true);
    expect(state.wrapSelectionWithPair).toBe(true);
  });

  it('updates paragraph focus preferences', () => {
    const store = useSettingsStore.getState();
    store.setParagraphFocusMode('dim');
    store.setParagraphFocusDimLevel('high');
    store.setSentenceFocusHighlight(true);

    const state = useSettingsStore.getState();
    expect(state.paragraphFocusMode).toBe('dim');
    expect(state.paragraphFocusDimLevel).toBe('high');
    expect(state.sentenceFocusHighlight).toBe(true);

    store.setParagraphFocusMode('off');
    expect(useSettingsStore.getState().paragraphFocusMode).toBe('off');
  });

  it('toggles extension syntax switches', () => {
    const store = useSettingsStore.getState();
    store.setMarkdownExtension('highlight', true);
    store.setMarkdownExtension('definitionList', true);
    let state = useSettingsStore.getState();
    expect(state.extensions).toEqual({
      highlight: true,
      superscript: false,
      subscript: false,
      definitionList: true,
    });

    store.setMarkdownExtension('highlight', false);
    state = useSettingsStore.getState();
    expect(state.extensions.highlight).toBe(false);
    expect(state.extensions.definitionList).toBe(true);
  });

  it('saves, updates and deletes export presets', () => {
    const store = useSettingsStore.getState();
    store.saveExportPreset({
      id: 'blog',
      name: ' 博客 HTML ',
      version: 1,
      options: {
        format: 'html',
        theme: 'paper',
        pageSize: 'A4',
        marginMm: 18,
        includeFrontMatter: true,
        showPageHeader: true,
      },
    });
    let state = useSettingsStore.getState();
    expect(state.exportPresets).toEqual([
      {
        id: 'blog',
        name: '博客 HTML',
        version: 1,
        options: {
          format: 'html',
          theme: 'paper',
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
        },
      },
    ]);

    store.saveExportPreset({
      id: 'blog',
      name: '博客 HTML 改名',
      version: 1,
      options: {
        format: 'html',
        theme: 'dark',
        pageSize: 'A4',
        marginMm: 18,
        includeFrontMatter: false,
        showPageHeader: true,
      },
    });
    state = useSettingsStore.getState();
    expect(state.exportPresets).toHaveLength(1);
    expect(state.exportPresets[0]).toMatchObject({
      id: 'blog',
      name: '博客 HTML 改名',
      options: { theme: 'dark', includeFrontMatter: false },
    });

    store.deleteExportPreset('blog');
    expect(useSettingsStore.getState().exportPresets).toEqual([]);
  });

  it('stores a sanitized pandoc path', () => {
    const store = useSettingsStore.getState();
    store.setPandocPath('  C:\\Program Files\\Pandoc\\pandoc.exe  ');
    expect(useSettingsStore.getState().pandocPath).toBe(
      'C:\\Program Files\\Pandoc\\pandoc.exe',
    );
    store.setPandocPath('   ');
    expect(useSettingsStore.getState().pandocPath).toBe('');
  });
});
