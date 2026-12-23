// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InlineEditInput } from '../../src/components/common/InlineEditInput';

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

afterEach(async () => {
  await act(async () => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  for (const container of mountedContainers.splice(0)) container.remove();
});

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function renderInput(value: string, selectBaseName = false) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  const onCommit = vi.fn();
  const onCancel = vi.fn();
  await act(async () => {
    root.render(createElement(InlineEditInput, { value, selectBaseName, onCommit, onCancel }));
  });
  const input = container.querySelector('input') as HTMLInputElement;
  return { container, input, onCommit, onCancel };
}

describe('InlineEditInput', () => {
  it('selects only the base name when requested', async () => {
    const { input } = await renderInput('notes.md', true);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe('notes'.length);
  });

  it('commits the trimmed value on Enter', async () => {
    const { input, onCommit, onCancel } = await renderInput('old.md');
    await act(async () => {
      setInputValue(input, '  new.md  ');
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(onCommit).toHaveBeenCalledWith('new.md');
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('cancels on Escape without committing on the following blur', async () => {
    const { input, onCommit, onCancel } = await renderInput('old.md');
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      input.dispatchEvent(new Event('blur', { bubbles: true }));
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('commits on blur', async () => {
    const { input, onCommit } = await renderInput('folder');
    await act(async () => {
      setInputValue(input, 'archive');
      input.blur();
    });
    expect(onCommit).toHaveBeenCalledWith('archive');
  });
});
