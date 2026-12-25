// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FindReplaceBar } from '../../src/components/search/FindReplaceBar';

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

async function mountBar() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  const onNext = vi.fn();
  const onPrev = vi.fn();
  const onReplaceOne = vi.fn();
  const onClose = vi.fn();
  await act(async () => {
    root.render(
      createElement(FindReplaceBar, {
        open: true,
        query: '',
        replacement: '',
        caseSensitive: false,
        wholeWord: false,
        matchCount: 2,
        activeMatchIndex: 0,
        onQueryChange: () => undefined,
        onReplacementChange: () => undefined,
        onToggleCaseSensitive: () => undefined,
        onToggleWholeWord: () => undefined,
        onNext,
        onPrev,
        onReplaceOne,
        onReplaceAll: () => undefined,
        onClose,
      }),
    );
  });
  const inputs = Array.from(container.querySelectorAll('input')) as HTMLInputElement[];
  return { queryInput: inputs[0], replacementInput: inputs[1], onNext, onPrev, onReplaceOne, onClose };
}

function dispatchComposition(target: HTMLElement, type: 'compositionstart' | 'compositionend') {
  target.dispatchEvent(new Event(type, { bubbles: true }));
}

function dispatchKeydown(target: HTMLElement, key: string) {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }),
  );
}

describe('FindReplaceBar IME composition protection', () => {
  it('ignores Enter and Escape until composition ends in the query input', async () => {
    const { queryInput, onNext, onClose } = await mountBar();

    await act(async () => {
      dispatchComposition(queryInput, 'compositionstart');
      dispatchKeydown(queryInput, 'Enter');
      dispatchKeydown(queryInput, 'Escape');
    });
    expect(onNext).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      dispatchComposition(queryInput, 'compositionend');
      dispatchKeydown(queryInput, 'Enter');
    });
    expect(onNext).toHaveBeenCalledTimes(1);

    await act(async () => {
      dispatchKeydown(queryInput, 'Escape');
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ignores Enter and Escape during composition in the replacement input', async () => {
    const { replacementInput, onReplaceOne, onClose } = await mountBar();

    await act(async () => {
      dispatchComposition(replacementInput, 'compositionstart');
      dispatchKeydown(replacementInput, 'Enter');
      dispatchKeydown(replacementInput, 'Escape');
    });
    expect(onReplaceOne).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      dispatchComposition(replacementInput, 'compositionend');
      dispatchKeydown(replacementInput, 'Enter');
    });
    expect(onReplaceOne).toHaveBeenCalledTimes(1);

    await act(async () => {
      dispatchKeydown(replacementInput, 'Escape');
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('also ignores legacy keyCode 229 events without composition events', async () => {
    const { queryInput, onNext } = await mountBar();
    const legacyEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(legacyEvent, 'keyCode', { value: 229 });
    await act(async () => {
      queryInput.dispatchEvent(legacyEvent);
    });
    expect(onNext).not.toHaveBeenCalled();
  });
});
