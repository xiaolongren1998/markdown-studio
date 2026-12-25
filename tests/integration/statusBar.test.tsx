// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StatusBar, formatStatNumber } from '../../src/components/status-bar/StatusBar';
import type { DocumentStats, SelectionStats } from '../../src/core/markdown/outline';

const baseStats: DocumentStats = {
  lines: 35,
  characters: 2100,
  words: 1234,
  charactersNoSpaces: 1900,
  cjkCharacters: 800,
  latinWords: 434,
  paragraphs: 12,
  readingMinutes: 5,
};

const selectionStats: SelectionStats = {
  characters: 12,
  charactersNoSpaces: 10,
  words: 9,
  cjkCharacters: 5,
  latinWords: 4,
};

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

function renderStatusBar(props: Parameters<typeof StatusBar>[0]): {
  container: HTMLElement;
  root: Root;
} {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  act(() => {
    root.render(createElement(StatusBar, props));
  });
  return { container, root };
}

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

describe('StatusBar', () => {
  it('shows compact Chinese-aware statistics and opens the detailed popover', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const { container } = renderStatusBar({
      filePath: 'D:/notes/long-file-name.md',
      fileName: 'long-file-name.md',
      dirty: false,
      mode: 'source',
      theme: 'light',
      revision: 7,
      stats: baseStats,
    });

    const metrics = container.querySelector('.status-metrics') as HTMLElement;
    expect(metrics.textContent).toBe('字数 1,234 · 字符 2,100 · 行 35 · 约 5 分钟');
    expect(metrics.getAttribute('title')).toContain('中文字符 800');
    expect(metrics.getAttribute('title')).toContain('段落数：12');
    expect(container.querySelector('.status-revision')).toBeNull();
    expect(container.textContent).not.toContain('Rev #');

    const toggle = container.querySelector('.status-details-toggle') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    act(() => {
      toggle.click();
    });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const popover = container.querySelector('.status-details-popover') as HTMLElement;
    expect(popover).not.toBeNull();
    expect(popover.textContent).toContain('总字数');
    expect(popover.textContent).toContain('1,234');
    expect(popover.textContent).toContain('中文字符');
    expect(popover.textContent).toContain('800');
    expect(popover.textContent).toContain('英文/拉丁单词');
    expect(popover.textContent).toContain('字符数（不含空白）');
    expect(popover.textContent).toContain('1,900');
    expect(popover.textContent).toContain('段落数');
    expect(popover.textContent).toContain('预计阅读');
    expect(popover.textContent).toContain('约 5 分钟');
    expect(popover.textContent).toContain('400 字/分钟');

    act(() => {
      toggle.click();
    });
    expect(container.querySelector('.status-details-popover')).toBeNull();
  });

  it('shows selection statistics only when a non-empty selection exists', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const { container, root } = renderStatusBar({
      filePath: null,
      fileName: '未命名.md',
      dirty: true,
      mode: 'wysiwyg',
      theme: 'dark',
      revision: 1,
      stats: baseStats,
    });
    expect(container.querySelector('.status-selection')).toBeNull();

    act(() => {
      root.render(createElement(StatusBar, {
        filePath: null,
        fileName: '未命名.md',
        dirty: true,
        mode: 'wysiwyg',
        theme: 'dark',
        revision: 1,
        stats: baseStats,
        selectionStats,
        showRevision: true,
      }));
    });

    const selection = container.querySelector('.status-selection') as HTMLElement;
    expect(selection.textContent).toBe('已选 9 字');
    expect(selection.getAttribute('title')).toContain('中文字符 5');
    expect(container.querySelector('.status-revision')?.textContent).toBe('Rev #1');

    act(() => {
      root.render(createElement(StatusBar, {
        filePath: null,
        fileName: '未命名.md',
        dirty: true,
        mode: 'wysiwyg',
        theme: 'dark',
        revision: 1,
        stats: baseStats,
        selectionStats: null,
      }));
    });
    expect(container.querySelector('.status-selection')).toBeNull();
    expect(container.querySelector('.status-revision')).toBeNull();
  });

  it('omits reading time for an empty document and formats large numbers', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const emptyStats: DocumentStats = {
      lines: 1,
      characters: 0,
      words: 0,
      charactersNoSpaces: 0,
      cjkCharacters: 0,
      latinWords: 0,
      paragraphs: 0,
      readingMinutes: 0,
    };
    const { container } = renderStatusBar({
      filePath: null,
      fileName: '未命名.md',
      dirty: false,
      mode: 'source',
      theme: 'system',
      revision: 0,
      stats: emptyStats,
    });

    expect(container.querySelector('.status-metrics')?.textContent).toBe('字数 0 · 字符 0 · 行 1');
    expect(formatStatNumber(1234567)).toBe('1,234,567');
    expect(formatStatNumber(Number.NaN)).toBe('0');
  });
});
