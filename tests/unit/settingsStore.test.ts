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
