// @vitest-environment jsdom

import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OutlinePanel } from '../../src/components/outline/OutlinePanel';
import type { OutlineItem } from '../../src/core/markdown/outline';

const items: OutlineItem[] = [
  { id: 'h1', level: 1, line: 1, text: 'Introduction' },
  { id: 'h2', level: 2, line: 5, text: '中文标题' },
  { id: 'h3', level: 3, line: 9, text: 'Deep Needle' },
  { id: 'h2b', level: 2, line: 15, text: 'Another section' },
  { id: 'h1b', level: 1, line: 20, text: 'Needle intro' },
];

const secondDocumentItems: OutlineItem[] = [
  { id: 'b1', level: 1, line: 1, text: 'Doc B' },
  { id: 'b2', level: 2, line: 4, text: 'B child' },
];

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

interface HarnessProps {
  items: OutlineItem[];
  documentKey: string;
  activeHeadingId?: string | null;
  initialVisibleLevels?: number[];
  onSelectHeading?: (item: OutlineItem) => void;
  onLevelsChange?: (levels: number[]) => void;
}

function OutlineHarness({
  items: currentItems,
  documentKey,
  activeHeadingId = null,
  initialVisibleLevels = [1, 2, 3, 4, 5, 6],
  onSelectHeading = () => undefined,
  onLevelsChange,
}: HarnessProps) {
  const [levels, setLevels] = useState(initialVisibleLevels);
  return createElement(OutlinePanel, {
    width: 220,
    documentKey,
    items: currentItems,
    activeHeadingId,
    visibleLevels: levels,
    onChangeVisibleLevels: (next) => {
      onLevelsChange?.(next);
      setLevels(next);
    },
    onSelectHeading,
    onClose: () => undefined,
  });
}

async function mountOutline(props: HarnessProps) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  await act(async () => {
    root.render(createElement(OutlineHarness, props));
  });
  const rerender = async (nextProps: HarnessProps) => {
    await act(async () => {
      root.render(createElement(OutlineHarness, nextProps));
    });
  };
  return { container, root, rerender };
}

const setInputValue = Object.getOwnPropertyDescriptor(
  HTMLInputElement.prototype,
  'value',
)?.set;

async function typeFilter(container: HTMLElement, value: string) {
  const input = container.querySelector('input[aria-label="筛选大纲标题"]') as HTMLInputElement;
  await act(async () => {
    setInputValue?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  return input;
}

function getItemTexts(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('.outline-item'))
    .map((element) => element.textContent?.replace(/^H\d/, '').trim() ?? '');
}

function findLevelButton(container: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll<HTMLButtonElement>('.outline-level-toggle'))
    .find((element) => element.textContent?.trim() === label);
  expect(button).toBeDefined();
  return button as HTMLButtonElement;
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

describe('OutlinePanel enhancements', () => {
  it('filters headings with highlight, Enter/Esc rules and IME protection', async () => {
    const onSelectHeading = vi.fn();
    const { container } = await mountOutline({
      items,
      documentKey: 'doc-a',
      onSelectHeading,
    });

    expect(getItemTexts(container)).toHaveLength(5);
    const input = await typeFilter(container, 'needle');

    expect(getItemTexts(container)).toEqual(['Deep Needle', 'Needle intro']);
    expect(container.querySelectorAll('.outline-toggle')).toHaveLength(0);
    expect(
      Array.from(container.querySelectorAll('.outline-match')).map(
        (element) => element.textContent,
      ),
    ).toEqual(['Needle', 'Needle']);
    expect(container.querySelector('.outline-filter-summary')?.textContent)
      .toContain('显示 2 / 5 个标题');

    const imeEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(imeEvent, 'keyCode', { value: 229 });
    await act(async () => {
      input.dispatchEvent(imeEvent);
    });
    expect(onSelectHeading).not.toHaveBeenCalled();

    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          code: 'Enter',
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(onSelectHeading).toHaveBeenCalledTimes(1);
    expect(onSelectHeading).toHaveBeenCalledWith(items[2]);

    await typeFilter(container, '中文');
    expect(getItemTexts(container)).toEqual(['中文标题']);
    const legacyEscape = new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(legacyEscape, 'keyCode', { value: 229 });
    await act(async () => {
      input.dispatchEvent(legacyEscape);
    });
    expect(input.value).toBe('中文');
    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          code: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(input.value).toBe('');
    expect(getItemTexts(container)).toHaveLength(5);

    onSelectHeading.mockClear();
    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          code: 'Enter',
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(onSelectHeading).not.toHaveBeenCalled();

    await typeFilter(container, 'zzz');
    expect(container.textContent).toContain('未找到匹配的标题。');
    const clearButton = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent?.trim() === '清空筛选') as HTMLButtonElement;
    expect(clearButton).toBeDefined();
    await act(async () => {
      clearButton.click();
    });
    expect(getItemTexts(container)).toHaveLength(5);
  });

  it('filters by heading levels and restores all levels', async () => {
    const onLevelsChange = vi.fn();
    const { container } = await mountOutline({
      items,
      documentKey: 'doc-a',
      onLevelsChange,
    });

    const allButton = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent?.trim() === '全部') as HTMLButtonElement;
    expect(allButton.disabled).toBe(true);

    await act(async () => {
      findLevelButton(container, 'H3').click();
    });
    expect(onLevelsChange).toHaveBeenLastCalledWith([1, 2, 4, 5, 6]);
    expect(getItemTexts(container)).toEqual([
      'Introduction',
      '中文标题',
      'Another section',
      'Needle intro',
    ]);
    expect(findLevelButton(container, 'H3').getAttribute('aria-pressed')).toBe('false');
    expect(allButton.disabled).toBe(false);

    for (const label of ['H1', 'H2', 'H4', 'H5', 'H6']) {
      await act(async () => {
        findLevelButton(container, label).click();
      });
    }
    expect(container.textContent).toContain('当前层级筛选隐藏了全部标题。');
    expect(container.querySelectorAll('.outline-item')).toHaveLength(0);

    const restoreButton = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent?.trim() === '显示全部层级') as HTMLButtonElement;
    expect(restoreButton).toBeDefined();
    await act(async () => {
      restoreButton.click();
    });
    expect(getItemTexts(container)).toHaveLength(5);
    for (const label of ['H1', 'H2', 'H3', 'H4', 'H5', 'H6']) {
      expect(findLevelButton(container, label).getAttribute('aria-pressed')).toBe('true');
    }
    expect(allButton.disabled).toBe(true);
  });

  it('collapses/expands all headings and remembers collapse state per document', async () => {
    const { container, rerender } = await mountOutline({
      items,
      documentKey: 'doc-a',
    });

    const collapseAll = container.querySelector('button[aria-label="全部折叠"]') as HTMLButtonElement;
    const expandAll = container.querySelector('button[aria-label="全部展开"]') as HTMLButtonElement;
    expect(collapseAll.disabled).toBe(false);
    expect(expandAll.disabled).toBe(true);

    await act(async () => {
      collapseAll.click();
    });
    expect(getItemTexts(container)).toEqual(['Introduction', 'Needle intro']);
    expect(collapseAll.disabled).toBe(true);
    expect(expandAll.disabled).toBe(false);

    const h1Toggle = container.querySelector('button[aria-label="展开：Introduction"]') as HTMLButtonElement;
    expect(h1Toggle).not.toBeNull();
    await act(async () => {
      h1Toggle.click();
    });
    expect(getItemTexts(container)).toEqual([
      'Introduction',
      '中文标题',
      'Another section',
      'Needle intro',
    ]);
    expect(
      container.querySelector('button[aria-label="展开：中文标题"]'),
    ).not.toBeNull();

    await act(async () => {
      expandAll.click();
    });
    expect(getItemTexts(container)).toHaveLength(5);
    expect(expandAll.disabled).toBe(true);

    const collapseH1 = container.querySelector('button[aria-label="折叠：Introduction"]') as HTMLButtonElement;
    await act(async () => {
      collapseH1.click();
    });
    expect(getItemTexts(container)).toEqual(['Introduction', 'Needle intro']);

    await typeFilter(container, 'intro');
    expect(getItemTexts(container)).toEqual(['Introduction', 'Needle intro']);

    await rerender({
      items: secondDocumentItems,
      documentKey: 'doc-b',
    });
    expect(getItemTexts(container)).toEqual(['Doc B', 'B child']);
    const filterInput = container.querySelector('input[aria-label="筛选大纲标题"]') as HTMLInputElement;
    expect(filterInput.value).toBe('');

    await rerender({
      items,
      documentKey: 'doc-a',
    });
    expect(getItemTexts(container)).toEqual(['Introduction', 'Needle intro']);

    await act(async () => {
      (container.querySelector('button[aria-label="展开：Introduction"]') as HTMLButtonElement).click();
    });
    expect(getItemTexts(container)).toHaveLength(5);
  });

  it('highlights the active heading and marks collapsed ancestors', async () => {
    const { container, rerender } = await mountOutline({
      items,
      documentKey: 'doc-a',
      activeHeadingId: 'h3',
    });

    const activeItem = container.querySelector('.outline-item.active') as HTMLElement;
    expect(activeItem.textContent).toContain('Deep Needle');
    expect(activeItem.getAttribute('aria-current')).toBe('location');

    await act(async () => {
      (container.querySelector('button[aria-label="折叠：Introduction"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('.outline-item.active')).toBeNull();
    const containsActive = container.querySelectorAll('.outline-item.contains-active');
    expect(containsActive).toHaveLength(1);
    expect(containsActive[0].textContent).toContain('Introduction');
    expect(containsActive[0].getAttribute('aria-current')).toBeNull();

    await act(async () => {
      (container.querySelector('button[aria-label="展开：Introduction"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('button[aria-label="折叠：中文标题"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('.outline-item.active')).toBeNull();
    const nestedContains = container.querySelectorAll('.outline-item.contains-active');
    expect(nestedContains).toHaveLength(1);
    expect(nestedContains[0].textContent).toContain('中文标题');

    await act(async () => {
      (container.querySelector('button[aria-label="展开：中文标题"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('.outline-item.active')?.textContent).toContain('Deep Needle');

    await typeFilter(container, 'Another');
    expect(container.querySelector('.outline-item.active')).toBeNull();
    expect(container.querySelector('.outline-item.contains-active')).toBeNull();

    await rerender({
      items,
      documentKey: 'doc-a',
      activeHeadingId: 'ghost',
    });
    expect(container.querySelector('.outline-item.active')).toBeNull();
  });

  it('supports keyboard navigation between outline items', async () => {
    const onSelectHeading = vi.fn();
    const { container } = await mountOutline({
      items,
      documentKey: 'doc-a',
      onSelectHeading,
    });

    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('.outline-item'));
    expect(buttons).toHaveLength(5);

    const press = async (target: HTMLElement, key: string) => {
      await act(async () => {
        target.dispatchEvent(
          new KeyboardEvent('keydown', {
            key,
            code: key,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
    };

    await act(async () => {
      buttons[0].focus();
    });
    expect(document.activeElement).toBe(buttons[0]);

    await press(buttons[0], 'ArrowDown');
    expect(document.activeElement).toBe(buttons[1]);
    await press(buttons[1], 'ArrowDown');
    expect(document.activeElement).toBe(buttons[2]);
    await press(buttons[2], 'ArrowUp');
    expect(document.activeElement).toBe(buttons[1]);
    await press(buttons[1], 'End');
    expect(document.activeElement).toBe(buttons[4]);
    await press(buttons[4], 'Home');
    expect(document.activeElement).toBe(buttons[0]);

    await act(async () => {
      buttons[1].click();
    });
    expect(onSelectHeading).toHaveBeenCalledWith(items[1]);
  });
});
