// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QuickOpen } from '../../src/components/quick-pick/QuickOpen';
import type { FileTreeNode } from '../../src/services/file-service/fileService';
import type { QuickOpenTabLike } from '../../src/features/quickOpen/quickOpen';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(async () => {
  await act(async () => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  for (const container of mountedContainers.splice(0)) container.remove();
});

interface MountOptions {
  workspaceTree?: FileTreeNode[];
  workspaceRoot?: string;
  recentFiles?: string[];
  tabs?: QuickOpenTabLike[];
  activeTabId?: string;
}

const sampleTree: FileTreeNode[] = [
  {
    name: 'docs',
    path: '/ws/docs',
    isDir: true,
    children: [
      { name: 'guide.md', path: '/ws/docs/guide.md', isDir: false },
      { name: '中文笔记.md', path: '/ws/docs/中文笔记.md', isDir: false },
    ],
  },
  { name: 'notes.md', path: '/ws/notes.md', isDir: false },
];

const sampleTabs: QuickOpenTabLike[] = [
  { id: 'tab-1', filePath: '/ws/docs/guide.md', fileName: 'guide.md' },
  { id: 'tab-2', filePath: '/ws/notes.md', fileName: 'notes.md' },
];

async function mountQuickOpen(options: MountOptions = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  const onSelect = vi.fn();
  const onClose = vi.fn();
  await act(async () => {
    root.render(
      createElement(QuickOpen, {
        workspaceTree: options.workspaceTree ?? [],
        workspaceRoot: options.workspaceRoot ?? '',
        recentFiles: options.recentFiles ?? [],
        tabs: options.tabs ?? [],
        activeTabId: options.activeTabId ?? '',
        onSelect,
        onClose,
      }),
    );
  });
  const input = container.querySelector('input.quick-pick-input') as HTMLInputElement;
  const getOptions = () =>
    Array.from(container.querySelectorAll('[role="option"]')) as HTMLElement[];
  const getOptionLabel = (option: HTMLElement) =>
    option.querySelector('.quick-pick-item-label')?.textContent ?? '';
  return { container, input, onSelect, onClose, getOptions, getOptionLabel };
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function dispatchComposition(target: HTMLElement, type: 'compositionstart' | 'compositionend') {
  target.dispatchEvent(new Event(type, { bubbles: true }));
}

function dispatchKeydown(target: HTMLElement, key: string) {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }),
  );
}

function dispatchMouse(target: HTMLElement, type: string) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

describe('QuickOpen panel', () => {
  it('lists the active tab, other open tabs and recent files by default with accessibility semantics', async () => {
    const { container, input, getOptions } = await mountQuickOpen({
      workspaceTree: sampleTree,
      workspaceRoot: '/ws',
      recentFiles: ['/outside/recent.md', '/ws/notes.md', '/outside/recent2.md'],
      tabs: sampleTabs,
      activeTabId: 'tab-1',
    });

    expect(document.activeElement).toBe(input);
    const options = getOptions();
    expect(options).toHaveLength(4);
    expect(options.map((option) => option.querySelector('.quick-pick-item-label')?.textContent)).toEqual([
      'guide.md',
      'notes.md',
      'recent.md',
      'recent2.md',
    ]);
    expect(options[0].textContent).toContain('当前标签');
    expect(options[1].textContent).toContain('已打开');
    expect(options[2].textContent).toContain('最近');
    expect(options[0].getAttribute('aria-selected')).toBe('true');
    expect(options[0].className).toContain('active');
    expect(options[1].getAttribute('aria-selected')).toBe('false');

    const listbox = container.querySelector('[role="listbox"]') as HTMLElement;
    expect(input.getAttribute('role')).toBe('combobox');
    expect(input.getAttribute('aria-controls')).toBe(listbox.id);
    expect(input.getAttribute('aria-activedescendant')).toBe(options[0].id);
    expect(container.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('快速打开');
  });

  it('filters workspace, recent and open documents by filename or path and highlights matches', async () => {
    const { input, getOptions, getOptionLabel } = await mountQuickOpen({
      workspaceTree: sampleTree,
      workspaceRoot: '/ws',
      recentFiles: ['/outside/recent.md'],
      tabs: sampleTabs,
      activeTabId: 'tab-1',
    });

    await act(async () => {
      setInputValue(input, '笔记');
    });
    let options = getOptions();
    expect(options).toHaveLength(1);
    expect(getOptionLabel(options[0])).toBe('中文笔记.md');
    expect(options[0].querySelector('.quick-pick-item-label mark')?.textContent).toBe('笔记');

    await act(async () => {
      setInputValue(input, 'docs');
    });
    options = getOptions();
    expect(options.map(getOptionLabel).sort()).toEqual(['guide.md', '中文笔记.md']);
    const markedPaths = options.map((option) =>
      option.querySelector('.quick-pick-item-description mark')?.textContent,
    );
    expect(markedPaths).toEqual(['docs', 'docs']);
  });

  it('navigates with arrow keys and selects the active option on Enter', async () => {
    const { input, onSelect, getOptions, getOptionLabel } = await mountQuickOpen({
      workspaceTree: sampleTree,
      workspaceRoot: '/ws',
      recentFiles: ['/outside/recent.md'],
      tabs: sampleTabs,
      activeTabId: 'tab-1',
    });

    await act(async () => {
      setInputValue(input, '.md');
    });
    const options = getOptions();
    expect(options.length).toBeGreaterThan(2);

    await act(async () => {
      dispatchKeydown(input, 'ArrowDown');
    });
    expect(getOptions()[1].getAttribute('aria-selected')).toBe('true');
    expect(input.getAttribute('aria-activedescendant')).toBe(getOptions()[1].id);

    await act(async () => {
      dispatchKeydown(input, 'PageDown');
    });
    expect(getOptions()[options.length - 1].getAttribute('aria-selected')).toBe('true');

    await act(async () => {
      dispatchKeydown(input, 'PageUp');
    });
    expect(getOptions()[0].getAttribute('aria-selected')).toBe('true');

    await act(async () => {
      dispatchKeydown(input, 'ArrowDown');
    });
    const activeOption = getOptions()[1];
    const activeLabel = getOptionLabel(activeOption);
    const activePath = activeOption.querySelector('.quick-pick-item-description')?.getAttribute('title');

    await act(async () => {
      dispatchKeydown(input, 'Enter');
    });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0].fileName).toBe(activeLabel);
    expect(onSelect.mock.calls[0][0].path).toBe(activePath);
  });

  it('supports mouse hover/click selection and closes on Escape or backdrop click', async () => {
    const { container, input, onSelect, onClose, getOptions, getOptionLabel } = await mountQuickOpen({
      workspaceTree: sampleTree,
      workspaceRoot: '/ws',
      recentFiles: ['/outside/recent.md'],
      tabs: sampleTabs,
      activeTabId: 'tab-1',
    });

    const options = getOptions();
    await act(async () => {
      dispatchMouse(options[2], 'mouseover');
    });
    expect(getOptions()[2].getAttribute('aria-selected')).toBe('true');

    await act(async () => {
      dispatchMouse(options[2], 'mousedown');
      dispatchMouse(options[2], 'click');
    });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0].fileName).toBe(getOptionLabel(options[2]));

    await act(async () => {
      dispatchKeydown(input, 'Escape');
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    const overlay = container.querySelector('.quick-pick-overlay') as HTMLElement;
    await act(async () => {
      dispatchMouse(overlay, 'mousedown');
    });
    expect(onClose).toHaveBeenCalledTimes(2);

    const panel = container.querySelector('.quick-pick-panel') as HTMLElement;
    await act(async () => {
      dispatchMouse(panel, 'mousedown');
    });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('ignores Enter, Escape and navigation keys while an IME composition is active', async () => {
    const { input, onSelect, onClose, getOptions } = await mountQuickOpen({
      workspaceTree: sampleTree,
      workspaceRoot: '/ws',
      tabs: sampleTabs,
      activeTabId: 'tab-1',
    });

    await act(async () => {
      dispatchComposition(input, 'compositionstart');
      dispatchKeydown(input, 'ArrowDown');
      dispatchKeydown(input, 'ArrowUp');
      dispatchKeydown(input, 'Enter');
      dispatchKeydown(input, 'Escape');
    });
    expect(onSelect).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(getOptions()[0].getAttribute('aria-selected')).toBe('true');

    await act(async () => {
      dispatchComposition(input, 'compositionend');
      dispatchKeydown(input, 'Enter');
    });
    expect(onSelect).toHaveBeenCalledTimes(1);

    const legacyEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(legacyEvent, 'keyCode', { value: 229 });
    await act(async () => {
      input.dispatchEvent(legacyEvent);
    });
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('shows an empty state and workspace hint when no workspace is open', async () => {
    const { container, input, getOptions } = await mountQuickOpen();

    expect(getOptions()).toHaveLength(0);
    expect(container.querySelector('.quick-pick-empty')?.textContent).toBe(
      '暂无当前标签或最近文档',
    );
    expect(container.querySelector('.quick-pick-notices')?.textContent).toContain(
      '未打开工作目录，仅显示当前标签与最近文档',
    );

    await act(async () => {
      setInputValue(input, '不存在');
    });
    expect(container.querySelector('.quick-pick-empty')?.textContent).toBe(
      '没有匹配“不存在”的文档',
    );
  });

  it('caps workspace scanning and visible results while reporting truncation', async () => {
    const files: FileTreeNode[] = Array.from({ length: 5001 }, (_, index) => {
      const name = `doc-${String(index).padStart(4, '0')}.md`;
      return { name, path: `/ws/${name}`, isDir: false };
    });
    const { container, input, getOptions } = await mountQuickOpen({
      workspaceTree: files,
      workspaceRoot: '/ws',
    });

    expect(getOptions()).toHaveLength(0);
    expect(container.querySelector('.quick-pick-notices')?.textContent).toContain(
      '工作区文件超过 5000 个，仅索引前 5000 个',
    );

    await act(async () => {
      setInputValue(input, 'doc');
    });
    expect(getOptions()).toHaveLength(200);
    expect(container.querySelector('.quick-pick-notices')?.textContent).toContain(
      '匹配结果过多，仅显示前 200 项（共 5000 项）',
    );
  });
});
