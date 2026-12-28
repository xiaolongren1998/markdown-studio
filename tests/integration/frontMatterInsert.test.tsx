// @vitest-environment jsdom

import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

function installBrowserStubs(): void {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  vi.stubGlobal('IntersectionObserver', IntersectionObserverStub);
  if (!window.matchMedia) {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  }
  if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = vi.fn();
  }
  const rangePrototype = Range.prototype as Range & {
    getClientRects?: () => DOMRectList;
    getBoundingClientRect?: () => DOMRect;
  };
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
  if (!rangePrototype.getClientRects) {
    Object.defineProperty(rangePrototype, 'getClientRects', {
      configurable: true,
      value: () => [] as unknown as DOMRectList,
    });
  }
  if (!rangePrototype.getBoundingClientRect) {
    Object.defineProperty(rangePrototype, 'getBoundingClientRect', {
      configurable: true,
      value: () => emptyRect,
    });
  }
}

const roots: Root[] = [];
const containers: HTMLElement[] = [];

afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  for (const container of containers.splice(0)) container.remove();
  vi.unstubAllGlobals();
});

async function waitFor<T>(predicate: () => T | null | undefined, timeoutMs = 4000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = predicate();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('Timed out waiting for editor state');
    await act(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
    });
  }
}

describe('WysiwygEditor insert Front Matter command', () => {
  it('inserts an empty Front Matter block at the top and focuses the metadata card', async () => {
    installBrowserStubs();
    const container = document.createElement('div');
    document.body.appendChild(container);
    containers.push(container);
    const root = createRoot(container);
    roots.push(root);
    const editorRef = createRef<EditorHandle>();
    const changes: string[] = [];
    let ready = false;

    await act(async () => {
      root.render(
        createElement(WysiwygEditor, {
          ref: editorRef,
          initialValue: '# 标题\n\n正文。',
          docVersion: 1,
          onChange: (markdown) => {
            changes.push(markdown);
          },
          onReady: () => {
            ready = true;
          },
        }),
      );
    });
    await waitFor(() => ready);

    await act(async () => {
      expect(editorRef.current?.insertFrontMatter?.()).toBe(true);
    });

    await waitFor(() =>
      container.querySelector<HTMLElement>('.front-matter-node .front-matter-card'),
    );
    expect(editorRef.current?.getMarkdown()).toBe('---\n\n---\n\n# 标题\n\n正文。');
    const latestChange = await waitFor(() => changes.at(-1));
    expect(latestChange).toBe('---\n\n---\n\n# 标题\n\n正文。');

    await waitFor(() => {
      const active = document.activeElement;
      return active instanceof HTMLElement && active.closest('.front-matter-node')
        ? active
        : null;
    });
    expect(container.querySelector('.front-matter-summary')?.textContent).toContain('0 个字段');
  });
});
