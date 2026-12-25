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

afterEach(async () => {
  await act(async () => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  for (const container of mountedContainers.splice(0)) container.remove();
});

async function renderSidebar(handleRef?: RefObject<SidebarPanelHandle | null>) {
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
    tree,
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

  it('moves a file into a directory by drag and drop and highlights the drop target', async () => {
    const { container, onMoveEntry } = await renderSidebar();
    const rows = Array.from(container.querySelectorAll('.tree-row')) as HTMLElement[];
    const fileRow = rows[0];
    const folderRow = rows[1];
    const dataTransfer = {
      effectAllowed: 'none',
      dropEffect: 'none',
      setData: vi.fn(),
      getData: vi.fn(() => 'C:\\docs\\guide.md'),
    };

    const fireDrag = (target: HTMLElement, type: string) => {
      const event = new Event(type, { bubbles: true, cancelable: true }) as Event & { dataTransfer?: unknown };
      event.dataTransfer = dataTransfer;
      act(() => {
        target.dispatchEvent(event);
      });
    };

    fireDrag(fileRow, 'dragstart');
    expect(dataTransfer.effectAllowed).toBe('move');
    fireDrag(folderRow, 'dragover');
    expect(folderRow.classList.contains('drop-target')).toBe(true);
    fireDrag(folderRow, 'drop');
    expect(onMoveEntry).toHaveBeenCalledWith(tree[0], 'C:\\docs\\archive');
  });

  it('rejects dropping a directory into itself', async () => {
    const { container, onMoveEntry } = await renderSidebar();
    const folderRow = (container.querySelectorAll('.tree-row')[1]) as HTMLElement;
    const dataTransfer = {
      effectAllowed: 'none',
      dropEffect: 'none',
      setData: vi.fn(),
      getData: vi.fn(() => 'C:\\docs\\archive'),
    };

    const fireDrag = (type: string) => {
      const event = new Event(type, { bubbles: true, cancelable: true }) as Event & { dataTransfer?: unknown };
      event.dataTransfer = dataTransfer;
      act(() => {
        folderRow.dispatchEvent(event);
      });
    };

    fireDrag('dragstart');
    fireDrag('dragover');
    expect(folderRow.classList.contains('drop-target')).toBe(false);
    fireDrag('drop');
    expect(onMoveEntry).not.toHaveBeenCalled();
  });
});
