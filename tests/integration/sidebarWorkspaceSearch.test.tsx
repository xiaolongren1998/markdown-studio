// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SidebarPanel } from '../../src/components/sidebar/SidebarPanel';
import type {
  WorkspaceContentMatch,
  WorkspaceContentSearchResult,
} from '../../src/services/file-service/fileService';

const match: WorkspaceContentMatch = {
  filePath: 'C:\\docs\\guide.md',
  fileName: 'guide.md',
  lineNumber: 12,
  linePreview: 'This line contains needle in the middle.',
};

const result: WorkspaceContentSearchResult = {
  matches: [match],
  truncated: false,
  skippedLargeFiles: 0,
  unreadableFiles: 0,
};

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

afterEach(async () => {
  await act(async () => {
    for (const root of mountedRoots.splice(0)) {
      root.unmount();
    }
  });
  for (const container of mountedContainers.splice(0)) {
    container.remove();
  }
});

describe('SidebarPanel workspace content search', () => {
  it('debounces content search and opens the selected result with its query', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);

    const root = createRoot(container);
    mountedRoots.push(root);
    const onSearchWorkspaceContent = vi.fn().mockResolvedValue(result);
    const onSelectSearchResult = vi.fn();

    await act(async () => {
      root.render(createElement(SidebarPanel, {
        width: 280,
        workspacePath: 'C:\\docs',
        tree: [],
        activeFilePath: null,
        onOpenWorkspace: vi.fn(),
        onRefreshWorkspace: vi.fn(),
        onSelectFile: vi.fn(),
        onSelectSearchResult,
        onSearchWorkspaceContent,
        onCreateFile: vi.fn(),
        onCreateFolder: vi.fn(),
        onRenameEntry: vi.fn(),
        onDeleteEntry: vi.fn(),
        onClose: vi.fn(),
      }));
    });

    const contentModeButton = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent?.trim() === '正文');
    expect(contentModeButton).toBeDefined();

    await act(async () => {
      contentModeButton?.click();
    });

    const input = container.querySelector('input') as HTMLInputElement;
    const setInputValue = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set;
    expect(setInputValue).toBeDefined();

    await act(async () => {
      setInputValue?.call(input, 'needle');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(onSearchWorkspaceContent).not.toHaveBeenCalled();

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });

    expect(onSearchWorkspaceContent).toHaveBeenCalledTimes(1);
    expect(onSearchWorkspaceContent).toHaveBeenCalledWith('needle');
    expect(container.querySelector('.workspace-search-result')).not.toBeNull();
    expect(container.textContent).toContain('第 12 行');
    expect(container.textContent).toContain(match.linePreview);

    await act(async () => {
      (container.querySelector('.workspace-search-result') as HTMLButtonElement).click();
    });
    expect(onSelectSearchResult).toHaveBeenCalledWith(match, 'needle');
  });
});
