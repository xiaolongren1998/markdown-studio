// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SidebarPanel } from '../../src/components/sidebar/SidebarPanel';
import type {
  WorkspaceContentMatch,
  WorkspaceContentSearchOptions,
  WorkspaceContentSearchResult,
} from '../../src/services/file-service/fileService';
import {
  loadWorkspaceSearchHistory,
  WORKSPACE_SEARCH_HISTORY_STORAGE_KEY,
} from '../../src/features/workspaceSearch/workspaceSearch';

const RESULT_EMPTY: WorkspaceContentSearchResult = {
  matches: [],
  truncated: false,
  skippedLargeFiles: 0,
  unreadableFiles: 0,
};

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

type SearchHandler = (
  query: string,
  options: WorkspaceContentSearchOptions,
) => Promise<WorkspaceContentSearchResult>;

type SelectHandler = (
  result: WorkspaceContentMatch,
  query: string,
  options: WorkspaceContentSearchOptions,
) => void;

interface MountOptions {
  workspacePath?: string;
  activeFilePath?: string | null;
  onSearchWorkspaceContent?: SearchHandler;
  onSelectSearchResult?: SelectHandler;
}

async function mountSidebar(options: MountOptions = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);

  const root = createRoot(container);
  mountedRoots.push(root);
  const onSearchWorkspaceContent = vi.fn<SearchHandler>(
    options.onSearchWorkspaceContent ?? (() => Promise.resolve(RESULT_EMPTY)),
  );
  const onSelectSearchResult = vi.fn<SelectHandler>(
    options.onSelectSearchResult ?? (() => undefined),
  );

  await act(async () => {
    root.render(createElement(SidebarPanel, {
      width: 280,
      workspacePath: options.workspacePath ?? 'C:\\docs',
      tree: [],
      activeFilePath: options.activeFilePath ?? null,
      activeMarkdown: '',
      openDocuments: [],
      onWorkspaceDocumentsUpdated: vi.fn().mockResolvedValue(undefined),
      onOpenWorkspace: vi.fn(),
      onRefreshWorkspace: vi.fn().mockResolvedValue(true),
      onSelectFile: vi.fn(),
      onSelectSearchResult,
      onSearchWorkspaceContent,
      onCommitCreateFile: vi.fn().mockResolvedValue(undefined),
      onCommitCreateFolder: vi.fn().mockResolvedValue(undefined),
      onCommitRenameEntry: vi.fn().mockResolvedValue(undefined),
      onMoveEntry: vi.fn().mockResolvedValue(undefined),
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

  return { container, onSearchWorkspaceContent, onSelectSearchResult };
}

function getSearchInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector('input[aria-label="搜索文档内容"]') as HTMLInputElement | null;
  expect(input).not.toBeNull();
  return input as HTMLInputElement;
}

const setInputValue = Object.getOwnPropertyDescriptor(
  HTMLInputElement.prototype,
  'value',
)?.set;

async function typeQuery(container: HTMLElement, value: string) {
  const input = getSearchInput(container);
  await act(async () => {
    setInputValue?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function flush(ms = 300) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

async function clickByText(container: HTMLElement, text: string) {
  const button = Array.from(container.querySelectorAll('button'))
    .find((item) => item.textContent?.trim() === text);
  expect(button).toBeDefined();
  await act(async () => {
    button?.click();
  });
}

function getResultTexts(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('.workspace-search-result'))
    .map((item) => item.textContent ?? '');
}

beforeEach(() => {
  window.sessionStorage.clear();
});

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

describe('SidebarPanel workspace search enhancements', () => {
  it('groups results by file with counts, context lines and collapsible headers', async () => {
    const matches: WorkspaceContentMatch[] = [
      {
        filePath: 'C:\\docs\\a.md',
        fileName: 'a.md',
        lineNumber: 2,
        linePreview: 'alpha needle here',
        matchCount: 2,
        contextBefore: 'before alpha',
        contextAfter: 'after alpha',
      },
      {
        filePath: 'C:\\docs\\a.md',
        fileName: 'a.md',
        lineNumber: 5,
        linePreview: 'second needle',
      },
      {
        filePath: 'C:\\docs\\sub\\b.md',
        fileName: 'b.md',
        lineNumber: 1,
        linePreview: 'sub Needle',
      },
    ];
    const result: WorkspaceContentSearchResult = {
      matches,
      truncated: false,
      skippedLargeFiles: 0,
      unreadableFiles: 0,
    };
    const { container } = await mountSidebar({
      onSearchWorkspaceContent: () => Promise.resolve(result),
    });

    await typeQuery(container, 'needle');
    await flush();

    expect(container.querySelector('.workspace-search-summary')?.textContent)
      .toContain('找到 4 处匹配（3 行，2 个文件）');

    const headers = Array.from(container.querySelectorAll('.workspace-search-group-header'));
    expect(headers).toHaveLength(2);
    expect(headers[0].querySelector('.workspace-search-group-name')?.textContent).toBe('a.md');
    expect(headers[0].querySelector('.workspace-search-group-count')?.textContent).toBe('2 行 · 3 处');
    expect(headers[0].querySelector('.workspace-search-group-dir')).toBeNull();
    expect(headers[1].querySelector('.workspace-search-group-name')?.textContent).toBe('b.md');
    expect(headers[1].querySelector('.workspace-search-group-dir')?.textContent).toBe('sub');

    const resultButtons = Array.from(
      container.querySelectorAll('.workspace-search-result'),
    ) as HTMLButtonElement[];
    expect(resultButtons).toHaveLength(3);
    expect(resultButtons[0].textContent).toContain('第 2 行 · 2 处');
    expect(resultButtons[0].querySelector('.workspace-search-result-preview mark')?.textContent)
      .toBe('needle');
    expect(resultButtons[0].querySelectorAll('.workspace-search-context')).toHaveLength(2);
    expect(container.textContent).toContain('before alpha');
    expect(container.textContent).toContain('after alpha');
    expect(resultButtons[2].querySelector('mark')?.textContent).toBe('Needle');

    await act(async () => {
      headers[0].click();
    });
    expect(headers[0].getAttribute('aria-expanded')).toBe('false');
    expect(getResultTexts(container)).toHaveLength(1);
    expect(getResultTexts(container)[0]).toContain('sub Needle');

    await act(async () => {
      headers[0].click();
    });
    expect(headers[0].getAttribute('aria-expanded')).toBe('true');
    expect(getResultTexts(container)).toHaveLength(3);

    await clickByText(container, 'Aa');
    await flush();
    const caseSensitiveButtons = Array.from(
      container.querySelectorAll('.workspace-search-result'),
    ) as HTMLButtonElement[];
    expect(caseSensitiveButtons).toHaveLength(3);
    expect(caseSensitiveButtons[0].querySelector('mark')?.textContent).toBe('needle');
    expect(caseSensitiveButtons[2].querySelector('mark')).toBeNull();
  });

  it('re-searches with options, scope and sort, and supports keyboard selection with IME guard', async () => {
    const matches: WorkspaceContentMatch[] = [
      {
        filePath: 'C:\\docs\\a.md',
        fileName: 'a.md',
        lineNumber: 1,
        linePreview: 'needle one',
        fileModified: 100,
      },
      {
        filePath: 'C:\\docs\\sub\\b.md',
        fileName: 'b.md',
        lineNumber: 3,
        linePreview: 'needle two',
        matchCount: 3,
        fileModified: 50,
      },
      {
        filePath: 'C:\\docs\\sub\\b.md',
        fileName: 'b.md',
        lineNumber: 9,
        linePreview: 'needle three',
        fileModified: 50,
      },
    ];
    const result: WorkspaceContentSearchResult = {
      matches,
      truncated: false,
      skippedLargeFiles: 0,
      unreadableFiles: 0,
    };
    const { container, onSearchWorkspaceContent, onSelectSearchResult } = await mountSidebar({
      activeFilePath: 'C:\\docs\\sub\\b.md',
      onSearchWorkspaceContent: () => Promise.resolve(result),
    });

    await typeQuery(container, 'needle');
    await flush();
    expect(onSearchWorkspaceContent).toHaveBeenLastCalledWith(
      'needle',
      expect.objectContaining({
        caseSensitive: false,
        wholeWord: false,
        scope: 'workspace',
        targetPath: null,
      }),
    );

    await clickByText(container, 'Aa');
    await flush();
    expect(onSearchWorkspaceContent).toHaveBeenLastCalledWith(
      'needle',
      expect.objectContaining({ caseSensitive: true, wholeWord: false }),
    );

    await clickByText(container, '全字');
    await flush();
    expect(onSearchWorkspaceContent).toHaveBeenLastCalledWith(
      'needle',
      expect.objectContaining({ caseSensitive: true, wholeWord: true }),
    );

    const scopeSelect = container.querySelector('select[aria-label="搜索范围"]') as HTMLSelectElement;
    await act(async () => {
      scopeSelect.value = 'folder';
      scopeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();
    expect(onSearchWorkspaceContent).toHaveBeenLastCalledWith(
      'needle',
      expect.objectContaining({ scope: 'folder', targetPath: 'C:\\docs\\sub' }),
    );

    await act(async () => {
      scopeSelect.value = 'currentFile';
      scopeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();
    expect(onSearchWorkspaceContent).toHaveBeenLastCalledWith(
      'needle',
      expect.objectContaining({
        scope: 'currentFile',
        targetPath: 'C:\\docs\\sub\\b.md',
      }),
    );
    const callCountBeforeSort = onSearchWorkspaceContent.mock.calls.length;

    const sortSelect = container.querySelector('select[aria-label="结果排序"]') as HTMLSelectElement;
    await act(async () => {
      sortSelect.value = 'relevance';
      sortSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush(30);
    expect(onSearchWorkspaceContent).toHaveBeenCalledTimes(callCountBeforeSort);
    const sortedHeaders = Array.from(
      container.querySelectorAll('.workspace-search-group-name'),
    ).map((item) => item.textContent);
    expect(sortedHeaders).toEqual(['b.md', 'a.md']);

    const input = getSearchInput(container);
    const dispatchKey = async (key: string, keyCode?: number) => {
      const event = new KeyboardEvent('keydown', {
        key,
        code: key,
        bubbles: true,
        cancelable: true,
      });
      if (keyCode !== undefined) {
        Object.defineProperty(event, 'keyCode', { value: keyCode });
      }
      await act(async () => {
        input.dispatchEvent(event);
      });
    };

    await dispatchKey('ArrowDown');
    expect(
      (container.querySelector('.workspace-search-result.active') as HTMLElement | null)
        ?.getAttribute('title'),
    ).toBe('C:\\docs\\sub\\b.md:3');

    await dispatchKey('ArrowDown');
    expect(
      (container.querySelector('.workspace-search-result.active') as HTMLElement | null)
        ?.getAttribute('title'),
    ).toBe('C:\\docs\\sub\\b.md:9');

    await dispatchKey('ArrowUp');
    expect(
      (container.querySelector('.workspace-search-result.active') as HTMLElement | null)
        ?.getAttribute('title'),
    ).toBe('C:\\docs\\sub\\b.md:3');

    await dispatchKey('Enter', 229);
    expect(onSelectSearchResult).not.toHaveBeenCalled();

    await dispatchKey('Enter');
    expect(onSelectSearchResult).toHaveBeenCalledTimes(1);
    expect(onSelectSearchResult).toHaveBeenCalledWith(
      matches[1],
      'needle',
      expect.objectContaining({
        caseSensitive: true,
        wholeWord: true,
        scope: 'currentFile',
        targetPath: 'C:\\docs\\sub\\b.md',
      }),
    );

    await dispatchKey('Escape');
    expect(input.value).toBe('');
  });

  it('disables current-file scope without an active file and explains the error', async () => {
    const { container, onSearchWorkspaceContent } = await mountSidebar({
      activeFilePath: null,
      onSearchWorkspaceContent: () => Promise.resolve(RESULT_EMPTY),
    });

    const scopeSelect = container.querySelector('select[aria-label="搜索范围"]') as HTMLSelectElement;
    const currentFileOption = Array.from(scopeSelect.options)
      .find((option) => option.value === 'currentFile') as HTMLOptionElement;
    expect(currentFileOption.disabled).toBe(true);

    await typeQuery(container, 'needle');
    await act(async () => {
      scopeSelect.value = 'currentFile';
      scopeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush(50);

    expect(onSearchWorkspaceContent).not.toHaveBeenCalled();
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('当前文档尚未保存到磁盘');
  });

  it('shows a cancellable loading state and discards stale results', async () => {
    let resolveFirst: (value: WorkspaceContentSearchResult) => void = () => undefined;
    const firstSearch = new Promise<WorkspaceContentSearchResult>((resolve) => {
      resolveFirst = resolve;
    });
    const onSearchWorkspaceContent = vi.fn<SearchHandler>()
      .mockImplementationOnce(() => firstSearch)
      .mockResolvedValue({
        matches: [{
          filePath: 'C:\\docs\\other.md',
          fileName: 'other.md',
          lineNumber: 4,
          linePreview: 'new other result',
        }],
        truncated: false,
        skippedLargeFiles: 0,
        unreadableFiles: 0,
      });
    const { container } = await mountSidebar({ onSearchWorkspaceContent });

    await typeQuery(container, 'needle');
    await flush();
    expect(container.textContent).toContain('正在搜索工作空间…');
    expect(onSearchWorkspaceContent).toHaveBeenCalledTimes(1);

    await clickByText(container, '取消搜索');
    expect(container.textContent).toContain('已取消搜索');

    await act(async () => {
      resolveFirst({
        matches: [{
          filePath: 'C:\\docs\\stale.md',
          fileName: 'stale.md',
          lineNumber: 1,
          linePreview: 'stale needle',
        }],
        truncated: false,
        skippedLargeFiles: 0,
        unreadableFiles: 0,
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(container.querySelector('.workspace-search-result')).toBeNull();
    expect(container.textContent).toContain('已取消搜索');

    await typeQuery(container, 'other');
    await flush();
    expect(container.querySelector('.workspace-search-result')).not.toBeNull();
    expect(container.textContent).toContain('new other result');
  });

  it('paginates large results and reports truncation plus skipped files', async () => {
    const matches: WorkspaceContentMatch[] = Array.from({ length: 130 }, (_, index) => ({
      filePath: 'C:\\docs\\big.md',
      fileName: 'big.md',
      lineNumber: index + 1,
      linePreview: `needle line ${index + 1}`,
      matchCount: 1,
    }));
    const result: WorkspaceContentSearchResult = {
      matches,
      truncated: true,
      skippedLargeFiles: 1,
      unreadableFiles: 2,
    };
    const { container } = await mountSidebar({
      onSearchWorkspaceContent: () => Promise.resolve(result),
    });

    await typeQuery(container, 'needle');
    await flush();

    expect(container.querySelector('.workspace-search-summary')?.textContent)
      .toContain('找到 130 处匹配（130 行，1 个文件）');
    expect(container.querySelector('.workspace-search-summary')?.textContent)
      .toContain('结果已达到上限 200 行，仅显示部分结果');
    expect(container.querySelectorAll('.workspace-search-result')).toHaveLength(100);

    const moreButton = container.querySelector('.workspace-search-more') as HTMLButtonElement | null;
    expect(moreButton?.textContent).toContain('显示更多（还有 30 条）');
    await act(async () => {
      moreButton?.click();
    });
    expect(container.querySelectorAll('.workspace-search-result')).toHaveLength(130);
    expect(container.querySelector('.workspace-search-more')).toBeNull();

    expect(container.querySelector('.workspace-search-notice')?.textContent)
      .toContain('已跳过 1 个超过 5 MB 的文件');
    expect(container.querySelector('.workspace-search-notice')?.textContent)
      .toContain('有 2 个文件无法读取');
  });

  it('records search history, reuses entries and clears them', async () => {
    const { container } = await mountSidebar({
      onSearchWorkspaceContent: () => Promise.resolve(RESULT_EMPTY),
    });

    await typeQuery(container, 'Alpha');
    await flush();
    await typeQuery(container, 'beta');
    await flush();
    expect(loadWorkspaceSearchHistory()).toEqual(['beta', 'Alpha']);
    expect(window.sessionStorage.getItem(WORKSPACE_SEARCH_HISTORY_STORAGE_KEY))
      .toContain('beta');

    const historyButton = container.querySelector('button[aria-label="搜索历史"]') as HTMLButtonElement;
    await act(async () => {
      historyButton.click();
    });
    const historyItems = Array.from(
      container.querySelectorAll('.workspace-search-history-item'),
    );
    expect(historyItems.map((item) => item.textContent?.trim())).toEqual(['beta', 'Alpha']);

    await act(async () => {
      (historyItems[1] as HTMLButtonElement).click();
    });
    expect(getSearchInput(container).value).toBe('Alpha');
    expect(container.querySelector('.workspace-search-history')).toBeNull();

    await act(async () => {
      historyButton.click();
    });
    await clickByText(container, '清空');
    expect(container.querySelector('.workspace-search-history-empty')?.textContent)
      .toBe('暂无搜索历史');
    expect(loadWorkspaceSearchHistory()).toEqual([]);
  });
});
