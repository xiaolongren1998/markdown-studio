import { describe, expect, it, vi } from 'vitest';
import {
  buildAppContextMenuItems,
  buildMarkdownImageReference,
  buildMarkdownLink,
  type AppContextMenuActions,
  type AppContextMenuState,
  type ContextMenuTargetInfo,
} from '../../src/components/context-menu/appContextMenu';
import {
  clampContextMenuPosition,
  getEnabledActionIndices,
  type ContextMenuItem,
} from '../../src/components/context-menu/contextMenuModel';

function createActions(): AppContextMenuActions {
  return {
    onOpenFile: vi.fn(),
    onOpenFileDialog: vi.fn(),
    onCreateFile: vi.fn(),
    onCreateFolder: vi.fn(),
    onRenameEntry: vi.fn(),
    onDeleteEntry: vi.fn(),
    onRenameImage: vi.fn(),
    onDeleteImage: vi.fn(),
    onImportImage: vi.fn(),
    onRefreshImages: vi.fn(),
    onRefreshWorkspace: vi.fn(),
    onOpenWorkspace: vi.fn(),
    onRevealInSidebar: vi.fn(),
    onCloseTab: vi.fn(),
    onCloseOtherTabs: vi.fn(),
    onCloseAllTabs: vi.fn(),
    onNewTab: vi.fn(),
    onOpenLink: vi.fn(),
    onEditCommand: vi.fn(),
    onCopyAs: vi.fn(),
    onOpenFind: vi.fn(),
    onInsertImage: vi.fn(),
    onSave: vi.fn(),
    onSaveAs: vi.fn(),
    onExport: vi.fn(),
    onSwitchMode: vi.fn(),
    onToggleSidebar: vi.fn(),
    onToggleOutline: vi.fn(),
    onToggleFocusMode: vi.fn(),
    onShowShortcuts: vi.fn(),
    onCopyText: vi.fn(),
  };
}

function createState(): AppContextMenuState {
  return {
    mode: 'wysiwyg',
    sidebarRoot: 'C:\\docs',
    activeFilePath: 'C:\\docs\\index.md',
    tabs: [
      { id: 'tab-1', fileName: 'index.md', filePath: 'C:\\docs\\index.md', dirty: false },
      { id: 'tab-2', fileName: 'README.md', filePath: 'C:\\docs\\README.md', dirty: true },
    ],
  };
}

function findAction(items: ContextMenuItem[], id: string) {
  const item = items.find((entry) => entry.kind === 'action' && entry.id === id);
  if (!item || item.kind !== 'action') throw new Error(`Missing action: ${id}`);
  return item;
}

describe('buildMarkdownLink', () => {
  it('builds a relative Markdown link against the active document directory', () => {
    expect(buildMarkdownLink('C:\\docs\\01 产品需求.md', '01 产品需求.md', 'C:\\docs\\index.md', 'C:\\docs'))
      .toBe('[01 产品需求.md](01%20%E4%BA%A7%E5%93%81%E9%9C%80%E6%B1%82.md)');
  });

  it('uses ../ when the target is in a sibling directory', () => {
    expect(buildMarkdownLink('C:\\docs\\archive\\old.md', 'old.md', 'C:\\docs\\index.md', 'C:\\docs'))
      .toBe('[old.md](archive/old.md)');
    expect(buildMarkdownLink('C:\\docs\\index.md', 'index.md', 'C:\\docs\\archive\\old.md', 'C:\\docs'))
      .toBe('[index.md](../index.md)');
  });

  it('escapes brackets in the link label', () => {
    expect(buildMarkdownLink('C:\\docs\\[draft].md', '[draft].md', 'C:\\docs\\index.md', 'C:\\docs'))
      .toBe('[\\[draft\\].md](%5Bdraft%5D.md)');
  });

  it('returns null when the target is outside the active document directory', () => {
    expect(buildMarkdownLink('D:\\other\\note.md', 'note.md', 'C:\\docs\\index.md', 'C:\\docs')).toBeNull();
  });
});

describe('buildAppContextMenuItems', () => {
  it('builds file actions and wires copy Markdown link to clipboard', () => {
    const actions = createActions();
    const info: ContextMenuTargetInfo = {
      target: 'tree-file',
      node: { path: 'C:\\docs\\01 产品需求.md', name: '01 产品需求.md', isDir: false },
    };
    const items = buildAppContextMenuItems(info, createState(), actions);

    findAction(items, 'file-open').onSelect();
    findAction(items, 'file-copy-link').onSelect();
    findAction(items, 'file-copy-relative').onSelect();
    findAction(items, 'file-copy-path').onSelect();
    findAction(items, 'file-rename').onSelect();
    findAction(items, 'file-delete').onSelect();
    findAction(items, 'file-refresh').onSelect();

    expect(actions.onOpenFile).toHaveBeenCalledWith('C:\\docs\\01 产品需求.md');
    expect(actions.onCopyText).toHaveBeenCalledWith('[01 产品需求.md](01%20%E4%BA%A7%E5%93%81%E9%9C%80%E6%B1%82.md)');
    expect(actions.onCopyText).toHaveBeenCalledWith('01 产品需求.md');
    expect(actions.onCopyText).toHaveBeenCalledWith('C:\\docs\\01 产品需求.md');
    expect(actions.onRenameEntry).toHaveBeenCalledWith(info.node);
    expect(actions.onDeleteEntry).toHaveBeenCalledWith(info.node);
    expect(findAction(items, 'file-delete').label).toBe('移到回收站');
    expect(actions.onRefreshWorkspace).toHaveBeenCalledTimes(1);
  });

  it('builds directory actions that create children inside the clicked folder', () => {
    const actions = createActions();
    const info: ContextMenuTargetInfo = {
      target: 'tree-dir',
      node: { path: 'C:\\docs\\archive', name: 'archive', isDir: true },
    };
    const items = buildAppContextMenuItems(info, createState(), actions);

    findAction(items, 'dir-new-file').onSelect();
    findAction(items, 'dir-new-folder').onSelect();
    findAction(items, 'dir-copy-relative').onSelect();

    expect(actions.onCreateFile).toHaveBeenCalledWith('C:\\docs\\archive');
    expect(actions.onCreateFolder).toHaveBeenCalledWith('C:\\docs\\archive');
    expect(actions.onCopyText).toHaveBeenCalledWith('archive');
    expect(findAction(items, 'dir-delete').label).toBe('移到回收站');
    expect(items.some((item) => item.id === 'file-copy-link')).toBe(false);
  });

  it('disables blank-area actions when no sidebar root is set', () => {
    const state = { ...createState(), sidebarRoot: '' };
    const items = buildAppContextMenuItems({ target: 'tree-blank' }, state, createActions());
    expect(findAction(items, 'blank-new-file').disabled).toBe(true);
    expect(findAction(items, 'blank-refresh').disabled).toBe(true);
    expect(findAction(items, 'blank-open-workspace').disabled).toBeFalsy();
  });

  it('builds tab actions including close others, reveal and copy path', () => {
    const actions = createActions();
    const items = buildAppContextMenuItems({ target: 'tab', tabId: 'tab-1' }, createState(), actions);

    findAction(items, 'tab-close').onSelect();
    findAction(items, 'tab-close-others').onSelect();
    findAction(items, 'tab-reveal').onSelect();
    findAction(items, 'tab-copy-path').onSelect();

    expect(actions.onCloseTab).toHaveBeenCalledWith('tab-1');
    expect(actions.onCloseOtherTabs).toHaveBeenCalledWith('tab-1');
    expect(actions.onRevealInSidebar).toHaveBeenCalledWith('C:\\docs\\index.md');
    expect(actions.onCopyText).toHaveBeenCalledWith('C:\\docs\\index.md');
  });

  it('disables close others with only one tab', () => {
    const state = { ...createState(), tabs: createState().tabs.slice(0, 1) };
    const items = buildAppContextMenuItems({ target: 'tab', tabId: 'tab-1' }, state, createActions());
    expect(findAction(items, 'tab-close-others').disabled).toBe(true);
  });

  it('adds link actions and marks the active editor mode', () => {
    const actions = createActions();
    const items = buildAppContextMenuItems(
      { target: 'editor', href: './guide.md' },
      createState(),
      actions,
    );

    findAction(items, 'editor-open-link').onSelect();
    findAction(items, 'editor-copy-link').onSelect();
    findAction(items, 'editor-undo').onSelect();
    findAction(items, 'editor-mode-source').onSelect();

    expect(actions.onOpenLink).toHaveBeenCalledWith('./guide.md');
    expect(actions.onCopyText).toHaveBeenCalledWith('./guide.md');
    expect(actions.onEditCommand).toHaveBeenCalledWith('undo');
    expect(actions.onSwitchMode).toHaveBeenCalledWith('source');
    expect(findAction(items, 'editor-mode-wysiwyg').checked).toBe(true);
    expect(findAction(items, 'editor-mode-source').checked).toBeFalsy();
  });

  it('provides standard edit actions for text inputs', () => {
    const actions = createActions();
    const items = buildAppContextMenuItems({ target: 'text-input' }, createState(), actions);
    findAction(items, 'input-paste').onSelect();
    expect(actions.onEditCommand).toHaveBeenCalledWith('paste');
    expect(items.some((item) => item.id === 'input-copy-as-html')).toBe(false);
  });

  it('disables copy-as actions without a selection and wires all three formats', () => {
    const actions = createActions();
    const withoutSelection = buildAppContextMenuItems(
      { target: 'editor' },
      { ...createState(), hasSelection: false },
      actions,
    );
    expect(findAction(withoutSelection, 'editor-copy-as-html').disabled).toBe(true);
    expect(findAction(withoutSelection, 'editor-copy-as-markdown').disabled).toBe(true);
    expect(findAction(withoutSelection, 'editor-copy-as-plain').disabled).toBe(true);
    expect(withoutSelection.some((item) => item.kind === 'heading' && item.label === '复制为')).toBe(true);

    const withSelection = buildAppContextMenuItems(
      { target: 'editor' },
      { ...createState(), hasSelection: true },
      actions,
    );
    expect(findAction(withSelection, 'editor-copy-as-html').disabled).toBeFalsy();
    findAction(withSelection, 'editor-copy-as-html').onSelect();
    findAction(withSelection, 'editor-copy-as-markdown').onSelect();
    findAction(withSelection, 'editor-copy-as-plain').onSelect();
    expect(actions.onCopyAs).toHaveBeenNthCalledWith(1, 'html');
    expect(actions.onCopyAs).toHaveBeenNthCalledWith(2, 'markdown');
    expect(actions.onCopyAs).toHaveBeenNthCalledWith(3, 'plain');
  });

  it('builds image asset actions with relative Markdown image references', () => {
    const actions = createActions();
    const items = buildAppContextMenuItems(
      {
        target: 'image-asset',
        assetPath: 'C:\\docs\\assets\\cover image.png',
        assetName: 'cover image.png',
        assetReferenced: false,
      },
      createState(),
      actions,
    );

    findAction(items, 'asset-rename').onSelect();
    findAction(items, 'asset-copy-reference').onSelect();
    findAction(items, 'asset-copy-relative').onSelect();
    findAction(items, 'asset-copy-path').onSelect();
    findAction(items, 'asset-delete').onSelect();

    expect(actions.onRenameImage).toHaveBeenCalledWith('C:\\docs\\assets\\cover image.png');
    expect(actions.onCopyText).toHaveBeenCalledWith('![](assets/cover%20image.png)');
    expect(actions.onCopyText).toHaveBeenCalledWith('assets/cover image.png');
    expect(actions.onCopyText).toHaveBeenCalledWith('C:\\docs\\assets\\cover image.png');
    expect(actions.onDeleteImage).toHaveBeenCalledWith('C:\\docs\\assets\\cover image.png', 'cover image.png');
  });

  it('disables deleting a referenced image and resolves references from nested documents', () => {
    const actions = createActions();
    const state = { ...createState(), activeFilePath: 'C:\\docs\\archive\\deep.md' };
    const items = buildAppContextMenuItems(
      {
        target: 'image-asset',
        assetPath: 'C:\\docs\\assets\\cover.png',
        assetName: 'cover.png',
        assetReferenced: true,
      },
      state,
      actions,
    );

    expect(findAction(items, 'asset-delete').disabled).toBe(true);
    expect(findAction(items, 'asset-delete').label).toContain('仍被引用');
    findAction(items, 'asset-copy-reference').onSelect();
    expect(actions.onCopyText).toHaveBeenCalledWith('![](../assets/cover.png)');
  });

  it('builds image panel actions for import and rescan', () => {
    const actions = createActions();
    const items = buildAppContextMenuItems({ target: 'image-panel' }, createState(), actions);
    findAction(items, 'image-panel-import').onSelect();
    findAction(items, 'image-panel-refresh-tree').onSelect();
    expect(actions.onImportImage).toHaveBeenCalledTimes(1);
    expect(actions.onRefreshWorkspace).toHaveBeenCalledTimes(1);
  });
});

describe('buildMarkdownImageReference', () => {
  it('returns null when the asset is on another drive', () => {
    expect(buildMarkdownImageReference('D:\\img\\a.png', 'C:\\docs\\index.md', 'C:\\docs')).toBeNull();
  });
});

describe('contextMenuModel helpers', () => {
  it('keeps the menu inside the viewport', () => {
    expect(clampContextMenuPosition(950, 700, {
      width: 220,
      height: 300,
      viewportWidth: 1000,
      viewportHeight: 800,
    })).toEqual({ left: 772, top: 492 });
    expect(clampContextMenuPosition(-10, -10, {
      width: 220,
      height: 300,
      viewportWidth: 1000,
      viewportHeight: 800,
    })).toEqual({ left: 8, top: 8 });
  });

  it('lists only enabled actions for keyboard navigation', () => {
    const items: ContextMenuItem[] = [
      { kind: 'action', id: 'a', label: 'A', onSelect: () => undefined },
      { kind: 'separator', id: 'sep' },
      { kind: 'action', id: 'b', label: 'B', disabled: true, onSelect: () => undefined },
      { kind: 'heading', id: 'h', label: 'H' },
      { kind: 'action', id: 'c', label: 'C', onSelect: () => undefined },
    ];
    expect(getEnabledActionIndices(items)).toEqual([0, 4]);
  });
});
