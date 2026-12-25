// @vitest-environment jsdom

import { act, createElement, createRef, type RefObject } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SidebarPanel, type SidebarPanelHandle } from '../../src/components/sidebar/SidebarPanel';
import type { FileTreeNode } from '../../src/services/file-service/fileService';

const tree: FileTreeNode[] = [
  { name: 'guide.md', path: 'C:\\docs\\guide.md', isDir: false },
  { name: 'archive', path: 'C:\\docs\\archive', isDir: true, children: [] },
];

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];
const originalElementFromPoint = document.elementFromPoint;

afterEach(async () => {
  await act(async () => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  for (const container of mountedContainers.splice(0)) container.remove();
  document.elementFromPoint = originalElementFromPoint;
  document.body.classList.remove('tree-dragging-active');
});

function makePointerEvent(type: string, clientX = 0, clientY = 0) {
  const event = new Event(type, { bubbles: true, cancelable: true }) as Event & {
    clientX: number;
    clientY: number;
    pointerId: number;
    button: number;
  };
  event.clientX = clientX;
  event.clientY = clientY;
  event.pointerId = 1;
  event.button = 0;
  return event;
}

function createPointerDrag() {
  let hovered: Element | null = null;
  document.elementFromPoint = vi.fn(() => hovered);
  return {
    hover(element: Element | null) {
      hovered = element;
    },
    start(target: HTMLElement) {
      act(() => {
        target.dispatchEvent(makePointerEvent('pointerdown', 0, 0));
      });
    },
    move() {
      act(() => {
        window.dispatchEvent(makePointerEvent('pointermove', 20, 20));
      });
    },
    end() {
      act(() => {
        window.dispatchEvent(makePointerEvent('pointerup', 20, 20));
      });
    },
    cancel() {
      act(() => {
        window.dispatchEvent(makePointerEvent('pointercancel'));
      });
    },
  };
}

async function renderSidebar(handleRef?: RefObject<SidebarPanelHandle | null>, customTree?: FileTreeNode[]) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  const onCommitCreateFile = vi.fn().mockResolvedValue(undefined);
  const onCommitCreateFolder = vi.fn().mockResolvedValue(undefined);
  const onCommitRenameEntry = vi.fn().mockResolvedValue(undefined);

  const props = {
    width: 280,
    workspacePath: 'C:\\docs',
    tree: customTree ?? tree,
    activeFilePath: 'C:\\docs\\guide.md',
    activeMarkdown: '',
    openDocuments: [],
    onWorkspaceDocumentsUpdated: vi.fn().mockResolvedValue(undefined),
    onOpenWorkspace: vi.fn(),
    onRefreshWorkspace: vi.fn().mockResolvedValue(true),
    onSelectFile: vi.fn(),
    onSelectSearchResult: vi.fn(),
    onSearchWorkspaceContent: vi.fn().mockResolvedValue({ matches: [], truncated: false, skippedLargeFiles: 0, unreadableFiles: 0 }),
    onCommitCreateFile,
    onCommitCreateFolder,
    onCommitRenameEntry,
    onMoveEntry: vi.fn().mockResolvedValue(undefined),
    onDeleteEntry: vi.fn(),
    onClose: vi.fn(),
    ref: handleRef,
  };

  await act(async () => {
    root.render(createElement(SidebarPanel, props));
  });
  return { container, onCommitCreateFile, onCommitCreateFolder, onCommitRenameEntry, onMoveEntry: props.onMoveEntry };
}

async function typeAndSubmit(input: HTMLInputElement, nextValue: string, key: 'Enter' | 'Escape') {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, nextValue);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
}

describe('SidebarPanel inline editing', () => {
  it('renames a file in place instead of using a browser prompt', async () => {
    const { container, onCommitRenameEntry } = await renderSidebar();
    const renameButton = container.querySelector('.tree-row [title="重命名"]') as HTMLButtonElement;

    await act(async () => {
      renameButton.click();
    });
    const input = container.querySelector('.inline-edit-input') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.value).toBe('guide.md');
    expect(input.selectionEnd).toBe('guide'.length);

    await typeAndSubmit(input, 'index.md', 'Enter');
    expect(onCommitRenameEntry).toHaveBeenCalledWith(tree[0], 'index.md');
  });

  it('creates a file in place from the header button', async () => {
    const { container, onCommitCreateFile } = await renderSidebar();
    const newFileButton = container.querySelector('.panel-header-actions [title="新建文件"]') as HTMLButtonElement;

    await act(async () => {
      newFileButton.click();
    });
    const input = container.querySelector('.inline-edit-input') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.value).toBe('untitled.md');

    await typeAndSubmit(input, 'notes.md', 'Enter');
    expect(onCommitCreateFile).toHaveBeenCalledWith('C:\\docs', 'notes.md');
  });

  it('cancels inline editing on Escape', async () => {
    const { container, onCommitRenameEntry } = await renderSidebar();
    await act(async () => {
      (container.querySelector('.tree-row [title="重命名"]') as HTMLButtonElement).click();
    });
    const input = container.querySelector('.inline-edit-input') as HTMLInputElement;
    await typeAndSubmit(input, 'ignored.md', 'Escape');
    expect(onCommitRenameEntry).not.toHaveBeenCalled();
  });

  it('exposes imperative handlers for the context menu', async () => {
    const handleRef = createRef<SidebarPanelHandle | null>();
    const { container, onCommitRenameEntry } = await renderSidebar(handleRef);

    await act(async () => {
      handleRef.current?.startRename(tree[1]);
    });
    const input = container.querySelector('.inline-edit-input') as HTMLInputElement;
    expect(input.value).toBe('archive');
    expect(input.selectionEnd).toBe('archive'.length);

    await typeAndSubmit(input, 'docs-old', 'Enter');
    expect(onCommitRenameEntry).toHaveBeenCalledWith(tree[1], 'docs-old');
  });

  it('moves a file into a directory via pointer drag and highlights the drop target', async () => {
    const { container, onMoveEntry } = await renderSidebar();
    const rows = Array.from(container.querySelectorAll('.tree-row')) as HTMLElement[];
    const fileRow = rows[0];
    const folderRow = rows[1];
    const drag = createPointerDrag();

    drag.start(fileRow);
    drag.hover(folderRow);
    drag.move();
    expect(folderRow.classList.contains('drop-target')).toBe(true);
    expect(document.body.classList.contains('tree-dragging-active')).toBe(true);
    drag.end();
    expect(onMoveEntry).toHaveBeenCalledWith(tree[0], 'C:\\docs\\archive');
    expect(document.body.classList.contains('tree-dragging-active')).toBe(false);
  });

  it('rejects dragging a directory onto itself', async () => {
    const { container, onMoveEntry } = await renderSidebar();
    const folderRow = (container.querySelectorAll('.tree-row')[1]) as HTMLElement;
    const drag = createPointerDrag();

    drag.start(folderRow);
    drag.hover(folderRow);
    drag.move();
    expect(folderRow.classList.contains('drop-target')).toBe(false);
    drag.end();
    expect(onMoveEntry).not.toHaveBeenCalled();
  });

  it('drops onto a file row into that file parent directory', async () => {
    const nestedTree: FileTreeNode[] = [
      { name: 'guide.md', path: 'C:\\docs\\guide.md', isDir: false },
      {
        name: 'archive',
        path: 'C:\\docs\\archive',
        isDir: true,
        children: [{ name: 'notes.md', path: 'C:\\docs\\archive\\notes.md', isDir: false }],
      },
    ];
    const { container, onMoveEntry } = await renderSidebar(undefined, nestedTree);
    await act(async () => {
      (container.querySelectorAll('.tree-row')[1] as HTMLElement).click();
    });
    const rows = Array.from(container.querySelectorAll('.tree-row')) as HTMLElement[];
    const draggedRow = rows[0];
    const targetFileRow = rows[2];
    const drag = createPointerDrag();

    drag.start(draggedRow);
    drag.hover(targetFileRow);
    drag.move();
    expect(targetFileRow.classList.contains('drop-target')).toBe(true);
    drag.end();
    expect(onMoveEntry).toHaveBeenCalledWith(nestedTree[0], 'C:\\docs\\archive');
  });

  it('shows the root drop hint only when the dragged item can move to workspace root', async () => {
    const nestedTree: FileTreeNode[] = [
      { name: 'guide.md', path: 'C:\\docs\\guide.md', isDir: false },
      {
        name: 'archive',
        path: 'C:\\docs\\archive',
        isDir: true,
        children: [{ name: 'notes.md', path: 'C:\\docs\\archive\\notes.md', isDir: false }],
      },
    ];
    const { container, onMoveEntry } = await renderSidebar(undefined, nestedTree);
    await act(async () => {
      (container.querySelectorAll('.tree-row')[1] as HTMLElement).click();
    });
    const rows = Array.from(container.querySelectorAll('.tree-row')) as HTMLElement[];
    const drag = createPointerDrag();

    drag.start(rows[0]);
    drag.hover(rows[0]);
    drag.move();
    expect(container.querySelector('.file-tree-root-drop')).toBeNull();
    drag.cancel();
    expect(onMoveEntry).not.toHaveBeenCalled();

    drag.start(rows[2]);
    drag.move();
    const rootDrop = container.querySelector('.file-tree-root-drop');
    expect(rootDrop).not.toBeNull();
    drag.hover(rootDrop);
    drag.move();
    expect(rootDrop?.classList.contains('drop-target')).toBe(true);
    drag.end();
    expect(onMoveEntry).toHaveBeenCalledWith(nestedTree[1].children?.[0], 'C:\\docs');
  });

  it('does not start a drag on a short click', async () => {
    const { container, onMoveEntry } = await renderSidebar();
    const drag = createPointerDrag();
    drag.start(container.querySelectorAll('.tree-row')[0] as HTMLElement);
    drag.end();
    expect(onMoveEntry).not.toHaveBeenCalled();
    expect(document.body.classList.contains('tree-dragging-active')).toBe(false);
  });
});
