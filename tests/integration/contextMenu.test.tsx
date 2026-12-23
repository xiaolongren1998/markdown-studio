// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContextMenu } from '../../src/components/context-menu/ContextMenu';
import type { ContextMenuState } from '../../src/components/context-menu/contextMenuModel';

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

afterEach(async () => {
  await act(async () => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  for (const container of mountedContainers.splice(0)) container.remove();
});

async function renderMenu(menu: ContextMenuState, onClose = vi.fn()) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  await act(async () => {
    root.render(createElement(ContextMenu, { menu, onClose }));
  });
  return { container, onClose };
}

describe('ContextMenu', () => {
  it('renders actions and runs the selected action once', async () => {
    const onSelect = vi.fn();
    const { container, onClose } = await renderMenu({
      x: 40,
      y: 60,
      items: [
        { kind: 'action', id: 'open', label: '打开', shortcut: 'Enter', onSelect },
        { kind: 'separator', id: 'sep' },
        { kind: 'action', id: 'delete', label: '删除', danger: true, onSelect: vi.fn() },
      ],
    });

    const items = container.querySelectorAll('[role="menuitem"]');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('打开');
    expect(items[0].textContent).toContain('Enter');
    expect(items[1].className).toContain('danger');

    await act(async () => {
      (items[0] as HTMLButtonElement).click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('does not invoke disabled actions', async () => {
    const onSelect = vi.fn();
    const { container } = await renderMenu({
      x: 10,
      y: 10,
      items: [{ kind: 'action', id: 'disabled', label: '不可用', disabled: true, onSelect }],
    });

    const item = container.querySelector('[role="menuitem"]') as HTMLButtonElement;
    expect(item.disabled).toBe(true);
    await act(async () => {
      item.click();
    });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('closes on Escape and on outside mousedown', async () => {
    const { onClose } = await renderMenu({
      x: 10,
      y: 10,
      items: [{ kind: 'action', id: 'a', label: 'A', onSelect: vi.fn() }],
    });

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    await act(async () => {
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('supports arrow-key navigation and Enter activation', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const { onClose } = await renderMenu({
      x: 10,
      y: 10,
      items: [
        { kind: 'action', id: 'first', label: 'First', onSelect: first },
        { kind: 'separator', id: 'sep' },
        { kind: 'action', id: 'second', label: 'Second', onSelect: second },
      ],
    });

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
