// @vitest-environment jsdom

import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WysiwygEditor, type EditorHandle } from '../../src/features/editor/WysiwygEditor';
import { SourceEditor } from '../../src/features/source-editor/SourceEditor';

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
  HTMLElement.prototype.scrollIntoView = vi.fn();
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

async function settle(ms = 0): Promise<void> {
  await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function waitFor<T>(predicate: () => T | null | undefined, timeoutMs = 4000): Promise<T> {
  const startedAt = Date.now();
  for (;;) {
    const value = predicate();
    if (value) return value;
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error('Timed out waiting for editor selection state');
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
  vi.unstubAllGlobals();
});

describe('editor selection content for copy-as', () => {
  it('exposes source selection text and presence changes', async () => {
    const marker = '这是标题\n\n正文';
    const editorRef = createRef<EditorHandle>();
    const presenceChanges: boolean[] = [];
    let ready = false;
    const container = document.createElement('div');
    document.body.appendChild(container);
    reactContainers.push(container);
    const root = createRoot(container);
    reactRoots.push(root);
    await act(async () => {
      root.render(
        createElement(SourceEditor, {
          ref: editorRef,
          initialValue: marker,
          docVersion: 1,
          theme: 'light',
          onSelectionPresenceChange: (present) => presenceChanges.push(present),
          onReady: () => {
            ready = true;
          },
        }),
      );
    });
    expect(ready).toBe(true);
    expect(editorRef.current?.getSelectionContent?.()).toBeNull();

    await act(async () => {
      editorRef.current?.selectRange?.(0, 4);
    });
    await settle(10);
    expect(presenceChanges.at(-1)).toBe(true);
    expect(editorRef.current?.getSelectionContent?.()).toEqual({
      markdown: '这是标题',
      html: null,
      text: '这是标题',
    });

    await act(async () => {
      editorRef.current?.selectRange?.(0, 0);
    });
    await settle(10);
    expect(presenceChanges.at(-1)).toBe(false);
    expect(editorRef.current?.getSelectionContent?.()).toBeNull();
  });

  it('exposes WYSIWYG selection markdown and HTML', async () => {
    const editorRef = createRef<EditorHandle>();
    const presenceChanges: boolean[] = [];
    let ready = false;
    const container = document.createElement('div');
    document.body.appendChild(container);
    reactContainers.push(container);
    const root = createRoot(container);
    reactRoots.push(root);
    await act(async () => {
      root.render(
        createElement(WysiwygEditor, {
          ref: editorRef,
          initialValue: '# 标题\n\n正文内容支持 **粗体**。\n',
          docVersion: 1,
          onSelectionPresenceChange: (present) => presenceChanges.push(present),
          onReady: () => {
            ready = true;
          },
        }),
      );
    });
    await waitFor(() => ready);

    await act(async () => {
      editorRef.current?.selectTextMatch?.('正文内容', false, 0);
    });
    await waitFor(() => presenceChanges.at(-1) === true);
    const selection = editorRef.current?.getSelectionContent?.();
    expect(selection?.markdown).toContain('正文内容');
    expect(selection?.html).toContain('正文内容');
    expect(selection?.text).toContain('正文内容');
  });
});
