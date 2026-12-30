// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getFocusableElements,
  trapFocusKey,
  useDialogFocusTrap,
} from '../../src/utils/focusTrap';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

afterEach(async () => {
  await act(async () => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  for (const container of mountedContainers.splice(0)) container.remove();
  document.body.innerHTML = '';
});

function tabEvent(shiftKey = false) {
  return new KeyboardEvent('keydown', {
    key: 'Tab',
    shiftKey,
    bubbles: true,
    cancelable: true,
  });
}

describe('focusTrap utilities', () => {
  it('collects only visible, enabled focusable elements', () => {
    const container = document.createElement('div');
    container.innerHTML = `
      <button id="enabled">enabled</button>
      <button id="disabled" disabled>disabled</button>
      <input id="text" />
      <input id="hidden-input" type="hidden" />
      <div hidden><button id="in-hidden">hidden</button></div>
      <div aria-hidden="true"><button id="aria-hidden">hidden</button></div>
      <div tabindex="0" id="custom">custom</div>
      <div tabindex="-1" id="skip">skip</div>
    `;
    expect(getFocusableElements(container).map((el) => el.id)).toEqual([
      'enabled',
      'text',
      'custom',
    ]);
  });

  it('wraps Tab from the last to the first focusable element and Shift+Tab backwards', () => {
    const container = document.createElement('div');
    container.innerHTML = '<button id="first">first</button><button id="last">last</button>';
    document.body.appendChild(container);
    const first = container.querySelector<HTMLButtonElement>('#first')!;
    const last = container.querySelector<HTMLButtonElement>('#last')!;

    last.focus();
    const forward = tabEvent();
    expect(trapFocusKey(forward, container)).toBe(true);
    expect(forward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);

    const backward = tabEvent(true);
    expect(trapFocusKey(backward, container)).toBe(true);
    expect(backward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);
  });

  it('moves focus into the container when focus is outside or nothing is focusable', () => {
    const container = document.createElement('div');
    container.tabIndex = -1;
    container.innerHTML = '<button id="first">first</button>';
    document.body.appendChild(container);
    const first = container.querySelector<HTMLButtonElement>('#first')!;

    const outside = tabEvent();
    expect(trapFocusKey(outside, container)).toBe(true);
    expect(document.activeElement).toBe(first);

    const empty = document.createElement('div');
    empty.tabIndex = -1;
    document.body.appendChild(empty);
    const emptyEvent = tabEvent();
    expect(trapFocusKey(emptyEvent, empty)).toBe(true);
    expect(emptyEvent.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(empty);
  });

  it('ignores non-Tab keys and modified Tab presses', () => {
    const container = document.createElement('div');
    container.innerHTML = '<button id="first">first</button>';
    document.body.appendChild(container);
    const first = container.querySelector<HTMLButtonElement>('#first')!;
    first.focus();

    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    expect(trapFocusKey(enter, container)).toBe(false);
    expect(enter.defaultPrevented).toBe(false);

    const ctrlTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    expect(trapFocusKey(ctrlTab, container)).toBe(false);
  });
});

interface HarnessProps {
  open: boolean;
  onClose: () => void;
  restoreFocus?: boolean;
}

function Harness({ open, onClose, restoreFocus }: HarnessProps) {
  const dialogRef = useDialogFocusTrap(open, onClose, { restoreFocus });
  return createElement(
    'div',
    null,
    createElement('button', { id: 'outside-trigger', type: 'button' }, 'trigger'),
    open
      ? createElement(
          'div',
          { ref: dialogRef, id: 'dialog', tabIndex: -1 },
          createElement('button', { id: 'dialog-first', type: 'button' }, 'first'),
          createElement('button', { id: 'dialog-last', type: 'button' }, 'last'),
        )
      : null,
  );
}

async function mountHarness(props: HarnessProps) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  await act(async () => {
    root.render(createElement(Harness, props));
  });
  return { container, root };
}

describe('useDialogFocusTrap', () => {
  it('moves focus into the dialog, traps Tab, closes on Escape and restores focus', async () => {
    const { container, root } = await mountHarness({ open: false, onClose: vi.fn() });
    const trigger = container.querySelector<HTMLButtonElement>('#outside-trigger')!;
    trigger.focus();
    const onClose = vi.fn();

    await act(async () => {
      root.render(createElement(Harness, { open: true, onClose }));
    });

    const dialog = container.querySelector<HTMLElement>('#dialog')!;
    expect(document.activeElement).toBe(dialog);

    const first = container.querySelector<HTMLButtonElement>('#dialog-first')!;
    const last = container.querySelector<HTMLButtonElement>('#dialog-last')!;
    last.focus();
    await act(async () => {
      last.dispatchEvent(tabEvent());
    });
    expect(document.activeElement).toBe(first);

    first.focus();
    await act(async () => {
      first.dispatchEvent(tabEvent(true));
    });
    expect(document.activeElement).toBe(last);

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.render(createElement(Harness, { open: false, onClose }));
    });
    expect(document.activeElement).toBe(trigger);
  });

  it('focuses data-autofocus target and can skip restoring focus', async () => {
    function AutoFocusHarness({ open }: { open: boolean }) {
      const dialogRef = useDialogFocusTrap(open, vi.fn(), { restoreFocus: false });
      return open
        ? createElement(
            'div',
            { ref: dialogRef, id: 'dialog', tabIndex: -1 },
            createElement('button', { id: 'auto', type: 'button', 'data-autofocus': true }, 'auto'),
          )
        : null;
    }
    const trigger = document.createElement('button');
    trigger.id = 'trigger';
    document.body.appendChild(trigger);
    trigger.focus();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);
    const root = createRoot(container);
    mountedRoots.push(root);
    await act(async () => {
      root.render(createElement(AutoFocusHarness, { open: true }));
    });
    const auto = container.querySelector<HTMLButtonElement>('#auto')!;
    expect(document.activeElement).toBe(auto);

    await act(async () => {
      root.render(createElement(AutoFocusHarness, { open: false }));
    });
    expect(document.activeElement).not.toBe(trigger);
  });
});
