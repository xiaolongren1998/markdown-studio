// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { AppDialogHost } from '../../src/components/dialogs/AppDialogHost';
import { appDialog, useAppDialogStore } from '../../src/components/dialogs/appDialogStore';

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

afterEach(async () => {
  await act(async () => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  for (const container of mountedContainers.splice(0)) container.remove();
  useAppDialogStore.setState({ queue: [] });
});

async function mountHost() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  await act(async () => {
    root.render(createElement(AppDialogHost));
  });
  return container;
}

describe('AppDialogHost', () => {
  it('resolves confirm with true on confirm and false on cancel', async () => {
    const container = await mountHost();
    let pending: Promise<boolean>;
    await act(async () => {
      pending = appDialog.confirm({
        title: '删除文件',
        message: '第一行\n第二行',
        confirmLabel: '删除',
        danger: true,
      });
    });

    expect(container.textContent).toContain('删除文件');
    expect(container.textContent).toContain('第一行');
    expect(container.textContent).toContain('第二行');
    const buttons = container.querySelectorAll('.app-dialog-actions button');
    expect(buttons).toHaveLength(2);
    expect(buttons[1].className).toContain('danger-btn');

    await act(async () => {
      (buttons[0] as HTMLButtonElement).click();
    });
    expect(await pending!).toBe(false);
    expect(container.querySelector('.app-dialog-card')).toBeNull();

    let second: Promise<boolean>;
    await act(async () => {
      second = appDialog.confirm({ title: '再次确认', message: '确定吗？' });
    });
    await act(async () => {
      (container.querySelector('.app-dialog-actions .primary-btn') as HTMLButtonElement).click();
    });
    expect(await second!).toBe(true);
  });

  it('renders alert-style dialogs with no cancel button and closes with Escape', async () => {
    const container = await mountHost();
    let pending: Promise<void>;
    await act(async () => {
      pending = appDialog.alert({ title: '无法安全退出', message: '写入失败' });
    });

    expect(container.querySelectorAll('.app-dialog-actions button')).toHaveLength(1);

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await pending!;
    expect(container.querySelector('.app-dialog-card')).toBeNull();
  });

  it('queues dialogs opened while another is visible', async () => {
    const container = await mountHost();
    let first: Promise<boolean>;
    let second: Promise<boolean>;
    await act(async () => {
      first = appDialog.confirm({ title: '第一', message: '1' });
      second = appDialog.confirm({ title: '第二', message: '2' });
    });

    expect(container.textContent).toContain('第一');
    expect(container.textContent).not.toContain('第二');

    await act(async () => {
      (container.querySelector('.app-dialog-actions .primary-btn') as HTMLButtonElement).click();
    });
    expect(await first!).toBe(true);
    expect(container.textContent).toContain('第二');

    await act(async () => {
      (container.querySelector('.app-dialog-actions .primary-btn') as HTMLButtonElement).click();
    });
    expect(await second!).toBe(true);
  });
});
