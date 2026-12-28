// @vitest-environment jsdom

import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WysiwygEditor, type EditorHandle } from '../../src/features/editor/WysiwygEditor';

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

class IntersectionObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

const originalGetClientRects = Range.prototype.getClientRects;
const originalGetBoundingClientRect = Range.prototype.getBoundingClientRect;

function installBrowserStubs(): void {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  vi.stubGlobal('IntersectionObserver', IntersectionObserverStub);
  if (!window.matchMedia) {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({
        matches: false,
        media: '',
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      }),
    });
  }
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const emptyRect = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    toJSON: () => ({}),
  } as DOMRect;
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => emptyRect;
}

async function settle(ms = 0): Promise<void> {
  await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function waitFor<T>(predicate: () => T | null | undefined, timeoutMs = 4000): Promise<T> {
  const startedAt = Date.now();
  for (;;) {
    const value = predicate();
    if (value) return value;
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error('Timed out waiting for WYSIWYG editor state');
    }
    await settle(10);
  }
}

const reactRoots: Root[] = [];
const reactContainers: HTMLElement[] = [];

beforeEach(() => {
  installBrowserStubs();
});

afterEach(async () => {
  await act(async () => {
    for (const root of reactRoots.splice(0)) root.unmount();
  });
  for (const container of reactContainers.splice(0)) container.remove();
  Range.prototype.getClientRects = originalGetClientRects;
  Range.prototype.getBoundingClientRect = originalGetBoundingClientRect;
  vi.unstubAllGlobals();
});

describe('WysiwygEditor optional extension toggles', () => {
  it('preserves unsaved content when extensions are enabled and re-parses the document', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    reactContainers.push(container);
    const root = createRoot(container);
    reactRoots.push(root);
    const ref = createRef<EditorHandle>();
    let readyCount = 0;
    const onReady = () => {
      readyCount += 1;
    };

    await act(async () => {
      root.render(
        createElement(WysiwygEditor, {
          ref,
          initialValue: '==高亮== 与 ^上标^',
          docVersion: 1,
          onReady,
        } as never),
      );
    });
    await waitFor(() => (readyCount > 0 ? ref.current : null));
    expect(container.querySelector('mark')).toBeNull();
    expect(ref.current?.getMarkdown()).toBe('==高亮== 与 ^上标^');

    act(() => {
      ref.current?.insertText?.('前置 ');
    });
    const edited = await waitFor(() => {
      const value = ref.current?.getMarkdown() ?? '';
      return value.includes('前置') ? value : null;
    });

    await act(async () => {
      root.render(
        createElement(WysiwygEditor, {
          ref,
          initialValue: '==高亮== 与 ^上标^',
          docVersion: 1,
          extensions: {
            highlight: true,
            superscript: true,
            subscript: true,
            definitionList: true,
          },
          onReady,
        } as never),
      );
    });

    await waitFor(() => container.querySelector('mark'));
    expect(container.querySelector('mark')?.textContent).toBe('高亮');
    expect(container.querySelector('sup')?.textContent).toBe('上标');
    expect(ref.current?.getMarkdown()).toContain('前置');
    expect(ref.current?.getMarkdown()).toBe(edited);
  });
});
