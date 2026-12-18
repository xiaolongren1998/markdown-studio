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
