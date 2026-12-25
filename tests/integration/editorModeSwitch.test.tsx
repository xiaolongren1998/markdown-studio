// @vitest-environment jsdom

import { act, createElement, createRef, useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SourceEditor } from '../../src/features/source-editor/SourceEditor';
import { WysiwygEditor, type EditorHandle } from '../../src/features/editor/WysiwygEditor';
import { findMatches } from '../../src/core/markdown/search';

type EditorMode = 'source' | 'wysiwyg' | 'split';

interface HarnessController {
  switchMode: (mode: EditorMode) => void;
  getMarkdown: () => string;
  getPreviewMarkdown: () => string;
  replaceSource: (markdown: string) => void;
  insertActiveText: (text: string) => void;
  replaceSourceRange: (from: number, to: number, replacement: string, nextSelection?: { from: number; to: number }) => boolean;
  replaceSourceRanges: (ranges: Array<{ from: number; to: number }>, replacement: string, nextSelection?: { from: number; to: number }) => boolean;
  undo: () => boolean;
  redo: () => boolean;
  focus: () => void;
}

interface HarnessProps {
  initialMarkdown: string;
  controller: HarnessController;
}

function EditorModeHarness({ initialMarkdown, controller }: HarnessProps) {
  const [mode, setMode] = useState<EditorMode>('source');
  const [markdown, setMarkdown] = useState(initialMarkdown);
  const [docVersion, setDocVersion] = useState(1);
  const editorRef = useRef<EditorHandle | null>(null);
  const previewRef = useRef<EditorHandle | null>(null);

  controller.getPreviewMarkdown = () => previewRef.current?.getMarkdown() ?? markdown;
  controller.insertActiveText = (text) => editorRef.current?.insertText?.(text);
  controller.getMarkdown = () => editorRef.current?.getMarkdown() ?? markdown;
  controller.undo = () => editorRef.current?.undo?.() ?? false;
  controller.redo = () => editorRef.current?.redo?.() ?? false;
  controller.focus = () => editorRef.current?.focus?.();
  controller.switchMode = (nextMode) => {
    if (nextMode === mode) return;
    const committedMarkdown = editorRef.current?.getMarkdown() ?? markdown;
    setMarkdown(committedMarkdown);
    setMode(nextMode);
    setDocVersion((version) => version + 1);
  };
  controller.replaceSourceRange = (from, to, replacement, nextSelection) =>
    editorRef.current?.replaceRange?.(from, to, replacement, nextSelection) ?? false;
  controller.replaceSourceRanges = (ranges, replacement, nextSelection) =>
    editorRef.current?.replaceRanges?.(ranges, replacement, nextSelection) ?? false;
  controller.replaceSource = (nextMarkdown) => {
    const editor = editorRef.current;
    if (!editor?.selectRange || !editor.insertText) {
      throw new Error('The active editor does not expose source editing operations');
    }
    editor.selectRange(0, editor.getMarkdown().length);
    editor.insertText(nextMarkdown);
  };

  if (mode === 'source') {
    return createElement(SourceEditor, {
      ref: editorRef,
      initialValue: markdown,
      docVersion,
      theme: 'light',
      onChange: setMarkdown,
    });
  }

  if (mode === 'split') {
    return createElement('div', { className: 'split-pane' },
      createElement('div', { className: 'split-pane-left' },
        createElement(SourceEditor, {
          ref: editorRef,
          initialValue: markdown,
          docVersion,
          theme: 'light',
          onChange: setMarkdown,
        }),
      ),
      createElement('div', { className: 'split-pane-right' },
        createElement(WysiwygEditor, {
          ref: previewRef,
          initialValue: markdown,
          docVersion,
          readOnly: true,
        }),
      ),
    );
  }

  return createElement(WysiwygEditor, {
    ref: editorRef,
    initialValue: markdown,
    docVersion,
    onChange: setMarkdown,
  });
}

function WysiwygFindLifecycleHarness({
  tabId,
  markdown,
  query,
  activeIndex,
}: {
  tabId: string;
  markdown: string;
  query: string;
  activeIndex: number;
}) {
  const editorRef = useRef<EditorHandle | null>(null);
  const [editorRevision, setEditorRevision] = useState(0);

  useEffect(() => {
    editorRef.current?.setSearchHighlights?.(query, false, activeIndex);
  }, [activeIndex, editorRevision, query]);

  return createElement(WysiwygEditor, {
    key: tabId,
    ref: editorRef,
    initialValue: markdown,
    docVersion: 1,
    onReady: () => setEditorRevision((revision) => revision + 1),
  });
}

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

class IntersectionObserverStub {
  private readonly callback: IntersectionObserverCallback;

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
  }

  observe(target: Element): void {
    const rect = target.getBoundingClientRect();
    const entry = {
      boundingClientRect: rect,
      intersectionRatio: 1,
      intersectionRect: rect,
      isIntersecting: true,
      rootBounds: null,
      target,
      time: performance.now(),
    } satisfies IntersectionObserverEntry;

    queueMicrotask(() => {
      this.callback([entry], this as unknown as IntersectionObserver);
    });
  }

  unobserve() {}
  disconnect() {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

class ClipboardDataTransferStub {
  private readonly values = new Map<string, string>();
  readonly files = [] as unknown as FileList;
  readonly items = [] as unknown as DataTransferItemList;

  get types(): readonly string[] {
    return Array.from(this.values.keys());
  }

  setData(type: string, value: string): void {
    this.values.set(type, value);
  }

  getData(type: string): string {
    return this.values.get(type) ?? '';
  }
}

class ClipboardEventStub extends Event {
  readonly clipboardData: DataTransfer | null;

  constructor(type: string, init: ClipboardEventInit = {}) {
    super(type, init);
    this.clipboardData = init.clipboardData ?? null;
  }
}

function installBrowserStubs(): void {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  vi.stubGlobal('IntersectionObserver', IntersectionObserverStub);
  vi.stubGlobal('DataTransfer', ClipboardDataTransferStub);
  vi.stubGlobal('ClipboardEvent', ClipboardEventStub);

  // jsdom does not implement the Range geometry APIs used by CodeMirror's
  // cursor and selection measurement. Return empty geometry rather than
  // mocking CodeMirror itself; real document updates and editor state remain active.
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
}

async function waitForElement(
  container: HTMLElement,
  selector: string,
  timeoutMs = 5000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!container.querySelector(selector)) {
    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for ${selector}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

function dispatchBeforeInputEvent(
  target: Element,
  inputType: string,
  data: string | null = null,
): boolean {
  const event =
    typeof InputEvent === 'function'
      ? new InputEvent('beforeinput', {
          inputType,
          data,
          bubbles: true,
          cancelable: true,
        })
      : Object.assign(new Event('beforeinput', { bubbles: true, cancelable: true }), {
          inputType,
          data,
        });
  return target.dispatchEvent(event);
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
  await new Promise((resolve) => setTimeout(resolve, 0));
  vi.unstubAllGlobals();
});

describe('Source and WYSIWYG mode switching', () => {
  it('reports and applies normalized CodeMirror scroll progress', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);
    const root = createRoot(container);
    mountedRoots.push(root);
    const editorRef = createRef<EditorHandle>();
    const onScrollProgress = vi.fn();

    await act(async () => {
      root.render(createElement(SourceEditor, {
        ref: editorRef,
        initialValue: Array.from({ length: 30 }, (_, index) => `# Heading ${index + 1}`).join(String.fromCharCode(10, 10)),
        docVersion: 1,
        theme: 'light',
        onScrollProgress,
      }));
    });
    await waitForElement(container, '.cm-scroller');

    const scroller = container.querySelector('.cm-scroller') as HTMLElement;
    Object.defineProperties(scroller, {
      scrollHeight: { configurable: true, value: 1200 },
      clientHeight: { configurable: true, value: 200 },
      scrollTop: { configurable: true, writable: true, value: 250 },
    });

    await act(async () => {
      scroller.dispatchEvent(new Event('scroll'));
    });
    expect(onScrollProgress.mock.calls[onScrollProgress.mock.calls.length - 1]?.[0]).toBe(0.25);

    await act(async () => {
      editorRef.current?.scrollToProgress?.(0.75);
    });
    expect(scroller.scrollTop).toBe(750);
  });

  it('uses matching heading sections for semantic preview scroll synchronization', async () => {
    installBrowserStubs();

    const wrapper = document.createElement('div');
    wrapper.className = 'split-pane-right';
    const container = document.createElement('div');
    wrapper.appendChild(container);
    document.body.appendChild(wrapper);
    mountedContainers.push(wrapper);

    const root = createRoot(container);
    mountedRoots.push(root);
    const editorRef = createRef<EditorHandle>();
    const onScrollProgress = vi.fn();
    const markdown = ['# First heading', 'First section', '# Second heading', 'Second section'].join(String.fromCharCode(10, 10));

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        ref: editorRef,
        initialValue: markdown,
        docVersion: 1,
        readOnly: true,
        onScrollProgress,
      }));
    });
    await waitForElement(container, '.ProseMirror');

    const headings = Array.from(container.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6'));
    expect(headings).toHaveLength(2);
    Object.defineProperties(wrapper, {
      scrollHeight: { configurable: true, value: 1000 },
      clientHeight: { configurable: true, value: 400 },
      scrollTop: { configurable: true, writable: true, value: 250 },
    });
    wrapper.getBoundingClientRect = () => ({ top: 0 } as DOMRect);
    // Keep viewport coordinates consistent with the wrapper's current scrollTop.
    // The headings are at content positions 100 and 400 respectively.
    headings[0].getBoundingClientRect = () => ({ top: 100 - wrapper.scrollTop } as DOMRect);
    headings[1].getBoundingClientRect = () => ({ top: 400 - wrapper.scrollTop } as DOMRect);

    await act(async () => {
      wrapper.dispatchEvent(new Event('scroll'));
    });
    expect(onScrollProgress.mock.calls[onScrollProgress.mock.calls.length - 1]?.[1]).toEqual({
      index: 0,
      progress: 0.5,
    });

    wrapper.scrollTop = 0;
    await act(async () => {
      expect(editorRef.current?.scrollToHeadingAnchor?.({ index: 0, progress: 0.5 })).toBe(true);
    });
    expect(wrapper.scrollTop).toBe(250);
  });

  it('reports and applies normalized read-only preview scroll progress', async () => {
    installBrowserStubs();

    const wrapper = document.createElement('div');
    wrapper.className = 'split-pane-right';
    const container = document.createElement('div');
    wrapper.appendChild(container);
    document.body.appendChild(wrapper);
    mountedContainers.push(wrapper);

    const root = createRoot(container);
    mountedRoots.push(root);
    const editorRef = createRef<EditorHandle>();
    const onScrollProgress = vi.fn();

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        ref: editorRef,
        initialValue: Array.from({ length: 30 }, (_, index) => `# Preview ${index + 1}`).join(String.fromCharCode(10, 10)),
        docVersion: 1,
        readOnly: true,
        onScrollProgress,
      }));
    });
    await waitForElement(container, '.ProseMirror');

    Object.defineProperties(wrapper, {
      scrollHeight: { configurable: true, value: 1600 },
      clientHeight: { configurable: true, value: 400 },
      scrollTop: { configurable: true, writable: true, value: 300 },
    });

    await act(async () => {
      wrapper.dispatchEvent(new Event('scroll'));
    });
    expect(onScrollProgress.mock.calls[onScrollProgress.mock.calls.length - 1]?.[0]).toBe(0.25);

    await act(async () => {
      editorRef.current?.scrollToProgress?.(0.6);
    });
    expect(wrapper.scrollTop).toBe(720);
  });

  it('restores focus to the active CodeMirror editor after closing find', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);

    const root = createRoot(container);
    mountedRoots.push(root);
    const controller: HarnessController = {
      switchMode: () => undefined,
      getMarkdown: () => '',
      getPreviewMarkdown: () => '',
      replaceSource: () => undefined,
      insertActiveText: () => undefined,
      replaceSourceRange: () => false,
      replaceSourceRanges: () => false,
      undo: () => false,
      redo: () => false,
      focus: () => undefined,
    };

    await act(async () => {
      root.render(createElement(EditorModeHarness, {
        initialMarkdown: '用于测试焦点恢复',
        controller,
      }));
    });
    await waitForElement(container, '.cm-editor');

    const input = document.createElement('input');
    container.appendChild(input);
    input.focus();
    expect(document.activeElement).toBe(input);

    await act(async () => {
      controller.focus();
    });

    expect(container.querySelector('.cm-content')).toBe(document.activeElement);
  });

  it('routes undo and redo to the active CodeMirror history', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);

    const root = createRoot(container);
    mountedRoots.push(root);
    const controller: HarnessController = {
      switchMode: () => undefined,
      getMarkdown: () => '',
      replaceSource: () => undefined,
      insertActiveText: () => undefined,
      replaceSourceRange: () => false,
      replaceSourceRanges: () => false,
      undo: () => false,
      redo: () => false,
      focus: () => undefined,
    };

    await act(async () => {
      root.render(createElement(EditorModeHarness, {
        initialMarkdown: '原始内容',
        controller,
      }));
    });

    await waitForElement(container, '.cm-editor');
    expect(controller.getMarkdown()).toBe('原始内容');

    await act(async () => {
      controller.replaceSource('修改后的内容');
    });
    expect(controller.getMarkdown()).toBe('修改后的内容');

    await act(async () => {
      expect(controller.undo()).toBe(true);
    });
    expect(controller.getMarkdown()).toBe('原始内容');

    await act(async () => {
      expect(controller.redo()).toBe(true);
    });
    expect(controller.getMarkdown()).toBe('修改后的内容');
  });

  it('preserves CodeMirror history during source replacement', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);

    const root = createRoot(container);
    mountedRoots.push(root);
    const controller: HarnessController = {
      switchMode: () => undefined,
      getMarkdown: () => '',
      replaceSource: () => undefined,
      insertActiveText: () => undefined,
      replaceSourceRange: () => false,
      replaceSourceRanges: () => false,
      undo: () => false,
      redo: () => false,
      focus: () => undefined,
    };

    await act(async () => {
      root.render(createElement(EditorModeHarness, {
        initialMarkdown: 'needle middle needle',
        controller,
      }));
    });
    await waitForElement(container, '.cm-editor');

    await act(async () => {
      expect(controller.replaceSourceRange(0, 6, 'done', { from: 12, to: 18 })).toBe(true);
    });
    expect(controller.getMarkdown()).toBe('done middle needle');

    await act(async () => {
      expect(controller.undo()).toBe(true);
    });
    expect(controller.getMarkdown()).toBe('needle middle needle');

    await act(async () => {
      expect(controller.replaceSourceRanges(
        [{ from: 0, to: 6 }, { from: 14, to: 20 }],
        'done',
      )).toBe(true);
    });
    expect(controller.getMarkdown()).toBe('done middle done');

    await act(async () => {
      expect(controller.undo()).toBe(true);
    });
    expect(controller.getMarkdown()).toBe('needle middle needle');
  });

  it('routes undo and redo to the active Crepe history', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);

    const root = createRoot(container);
    mountedRoots.push(root);
    const editorRef = createRef<EditorHandle>();

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        ref: editorRef,
        initialValue: '原始内容',
        docVersion: 1,
      }));
    });
    await waitForElement(container, '.ProseMirror');

    const deadline = Date.now() + 3000;
    while (!editorRef.current && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(editorRef.current).not.toBeNull();

    await act(async () => {
      editorRef.current?.insertText?.('追加内容');
    });
    expect(editorRef.current?.getMarkdown()).toContain('追加内容');

    await act(async () => {
      expect(editorRef.current?.undo?.()).toBe(true);
    });
    expect(editorRef.current?.getMarkdown()).not.toContain('追加内容');
    expect(editorRef.current?.getMarkdown()).toContain('原始内容');

    await act(async () => {
      expect(editorRef.current?.redo?.()).toBe(true);
    });
    expect(editorRef.current?.getMarkdown()).toContain('追加内容');
  });

  it('downloads HTML-only remote images before replaying a webpage paste', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);

    const root = createRoot(container);
    mountedRoots.push(root);
    const onImportRemoteImage = vi.fn(async () => './assets/web-image.jpg');
    const markdownUpdates: string[] = [];

    await act(async () => {
      root.render(
        createElement(WysiwygEditor, {
          initialValue: '',
          docVersion: 1,
          onImportRemoteImage,
          onChange: (markdown: string) => markdownUpdates.push(markdown),
        }),
      );
    });
    await waitForElement(container, '.ProseMirror');

    const editable = container.querySelector('[contenteditable="true"]') as HTMLElement;
    const transfer = new ClipboardDataTransferStub();
    transfer.setData(
      'text/html',
      '<p>网页图片</p><img src="https://images.example.com/copied.jpg" alt="网页图片">',
    );

    await act(async () => {
      editable.dispatchEvent(
        new ClipboardEventStub('paste', {
          clipboardData: transfer as unknown as DataTransfer,
          bubbles: true,
          cancelable: true,
        }),
      );
      await Promise.resolve();
    });

    const deadline = Date.now() + 3000;
    while (
      !markdownUpdates.some((markdown) => markdown.includes('./assets/web-image.jpg')) &&
      Date.now() < deadline
    ) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    expect(onImportRemoteImage).toHaveBeenCalledWith('https://images.example.com/copied.jpg');
    expect(markdownUpdates.some((markdown) => markdown.includes('./assets/web-image.jpg'))).toBe(true);
    expect(markdownUpdates[markdownUpdates.length - 1]).not.toContain('https://images.example.com/copied.jpg');
  });

  it('updates read-only preview content without recreating the Crepe editor', async () => {
    installBrowserStubs();

    const wrapper = document.createElement('div');
    wrapper.className = 'split-pane-right';
    const container = document.createElement('div');
    wrapper.appendChild(container);
    document.body.appendChild(wrapper);
    mountedContainers.push(wrapper);

    const root = createRoot(container);
    mountedRoots.push(root);

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        initialValue: '# 初始预览',
        docVersion: 1,
        readOnly: true,
      }));
    });
    await waitForElement(container, '.ProseMirror');
    const originalEditor = container.querySelector('.ProseMirror');
    expect(originalEditor?.textContent).toContain('初始预览');

    // jsdom has no layout/overflow geometry and clamps scrollTop to zero.
    // Model a scrollable pane explicitly so the preservation contract is testable.
    Object.defineProperty(wrapper, 'scrollTop', { configurable: true, writable: true, value: 36 });
    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        initialValue: '# 更新后的预览\\n\\n第二段内容',
        docVersion: 2,
        readOnly: true,
      }));
      await new Promise((resolve) => setTimeout(resolve, 20));
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    });

    expect(container.querySelector('.ProseMirror')).toBe(originalEditor);
    expect(container.querySelector('.ProseMirror')?.textContent).toContain('更新后的预览');
    expect(container.querySelector('.ProseMirror')?.textContent).toContain('第二段内容');
    expect(wrapper.scrollTop).toBe(36);
  });

  it('proxies local image paths in a read-only WYSIWYG preview', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);

    const root = createRoot(container);
    mountedRoots.push(root);
    const proxyImageUrl = vi.fn((url: string) => (
      `https://asset-proxy.test/${encodeURIComponent(url)}`
    ));

    await act(async () => {
      root.render(
        createElement(WysiwygEditor, {
          initialValue: '![本地图片](./assets/local-image.png)',
          docVersion: 1,
          proxyImageUrl,
          readOnly: true,
        }),
      );
    });
    await waitForElement(container, '.ProseMirror img');

    expect(proxyImageUrl).toHaveBeenCalledWith('./assets/local-image.png');
    expect(container.querySelector('.ProseMirror img')?.getAttribute('src')).toBe(
      'https://asset-proxy.test/.%2Fassets%2Flocal-image.png',
    );
  });

  it('reapplies active find highlights after switching between WYSIWYG tabs', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);

    const root = createRoot(container);
    mountedRoots.push(root);
    const markdown = '# Shared search state\n\nneedle **needle** needle';

    await act(async () => {
      root.render(createElement(WysiwygFindLifecycleHarness, {
        tabId: 'tab-a',
        markdown,
        query: 'needle',
        activeIndex: 0,
      }));
    });
    await waitForElement(container, '.wysiwyg-search-match-active');

    expect(container.querySelectorAll('.wysiwyg-search-match')).toHaveLength(3);
    expect(container.querySelectorAll('.wysiwyg-search-match-active')).toHaveLength(1);

    await act(async () => {
      root.render(createElement(WysiwygFindLifecycleHarness, {
        tabId: 'tab-b',
        markdown,
        query: 'needle',
        activeIndex: 0,
      }));
    });
    await waitForElement(container, '.wysiwyg-search-match-active');

    expect(container.querySelectorAll('.wysiwyg-search-match')).toHaveLength(3);
    expect(container.querySelectorAll('.wysiwyg-search-match-active')).toHaveLength(1);
    expect(Array.from(container.querySelectorAll('.wysiwyg-search-match-active'))
      .map((node) => node.textContent).join('')).toBe('needle');
  });

  it('finds, selects, and replaces WYSIWYG text across inline formatting', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);

    const root = createRoot(container);
    mountedRoots.push(root);
    const editorRef = createRef<EditorHandle>();

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        ref: editorRef,
        initialValue: '一个**跨格式**查找，另一个跨格式查找。',
        docVersion: 1,
      }));
    });
    await waitForElement(container, '.ProseMirror');

    const deadline = Date.now() + 3000;
    while (!editorRef.current && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    expect(editorRef.current?.findTextMatches?.('跨格式查找')).toHaveLength(2);

    await act(async () => {
      editorRef.current?.setSearchHighlights?.('跨格式查找', false, 0);
    });
    expect(Array.from(container.querySelectorAll('.wysiwyg-search-match')).map((node) => node.textContent).join(''))
      .toBe('跨格式查找跨格式查找');
    expect(Array.from(container.querySelectorAll('.wysiwyg-search-match-active')).map((node) => node.textContent).join(''))
      .toBe('跨格式查找');

    await act(async () => {
      editorRef.current?.setSearchHighlights?.('跨格式查找', false, 1);
    });
    expect(Array.from(container.querySelectorAll('.wysiwyg-search-match-active')).map((node) => node.textContent).join(''))
      .toBe('跨格式查找');

    await act(async () => {
      editorRef.current?.setSearchHighlights?.('', false, 0);
    });
    expect(container.querySelectorAll('.wysiwyg-search-match').length).toBe(0);

    await act(async () => {
      expect(editorRef.current?.selectTextMatch?.('跨格式查找', false, 1)).toBe(true);
    });
    expect(window.getSelection()?.toString()).toBe('跨格式查找');

    await act(async () => {
      expect(editorRef.current?.replaceTextMatch?.('跨格式查找', '已替换', false, 0)).toBe(true);
    });
    expect(editorRef.current?.getMarkdown()).toContain('已替换');
    expect(window.getSelection()?.toString()).toBe('跨格式查找');

    await act(async () => {
      expect(editorRef.current?.undo?.()).toBe(true);
    });
    expect(editorRef.current?.getMarkdown()).toContain('跨格式');
    expect(editorRef.current?.getMarkdown()).not.toContain('已替换');

    await act(async () => {
      expect(editorRef.current?.replaceAllTextMatches?.('跨格式查找', '统一', false)).toBe(2);
    });
    expect(editorRef.current?.getMarkdown()).toContain('统一');
    expect(editorRef.current?.getMarkdown()).not.toContain('跨格式');
  });

  it('keeps the read-only Split preview synchronized with source edits', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);

    const root = createRoot(container);
    mountedRoots.push(root);
    const controller: HarnessController = {
      switchMode: () => undefined,
      getMarkdown: () => '',
      getPreviewMarkdown: () => '',
      replaceSource: () => undefined,
      insertActiveText: () => undefined,
      replaceSourceRange: () => false,
      replaceSourceRanges: () => false,
      undo: () => false,
      redo: () => false,
      focus: () => undefined,
    };

    const initialMarkdown = '# Split 初始内容\n\n第一段。';
    const editedMarkdown = '# Split 初始内容\n\n第一段。\n\n源码中新写入的段落。';

    await act(async () => {
      root.render(createElement(EditorModeHarness, { initialMarkdown, controller }));
    });
    await waitForElement(container, '.cm-editor');

    await act(async () => {
      controller.switchMode('split');
    });
    await waitForElement(container, '.split-pane-right .ProseMirror');

    const originalPreview = container.querySelector('.split-pane-right .ProseMirror');
    expect(originalPreview?.textContent).toContain('第一段。');

    await act(async () => {
      controller.replaceSource(editedMarkdown);
    });

    const deadline = Date.now() + 3000;
    while (
      !controller.getPreviewMarkdown().includes('源码中新写入的段落。') &&
      Date.now() < deadline
    ) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
    }

    expect(controller.getMarkdown()).toBe(editedMarkdown);
    expect(controller.getPreviewMarkdown()).toContain('源码中新写入的段落。');
    expect(container.querySelector('.split-pane-right .ProseMirror')).toBe(originalPreview);
  });

  it('keeps WYSIWYG edits through repeated switches to source and back', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);

    const root = createRoot(container);
    mountedRoots.push(root);
    const controller: HarnessController = {
      switchMode: () => undefined,
      getMarkdown: () => '',
      getPreviewMarkdown: () => '',
      replaceSource: () => undefined,
      insertActiveText: () => undefined,
      replaceSourceRange: () => false,
      replaceSourceRanges: () => false,
      undo: () => false,
      redo: () => false,
      focus: () => undefined,
    };

    const initialMarkdown = '# 双向模式切换\n\n初始段落。';

    await act(async () => {
      root.render(createElement(EditorModeHarness, { initialMarkdown, controller }));
    });
    await waitForElement(container, '.cm-editor');

    await act(async () => {
      controller.switchMode('wysiwyg');
    });
    await waitForElement(container, '.ProseMirror');

    await act(async () => {
      controller.insertActiveText('编辑器切换后写入的内容。');
    });
    const firstWysiwygMarkdown = controller.getMarkdown();
    expect(firstWysiwygMarkdown).toContain('编辑器切换后写入的内容。');

    await act(async () => {
      controller.switchMode('source');
    });
    expect(container.querySelector('.cm-editor')).not.toBeNull();
    expect(controller.getMarkdown()).toBe(firstWysiwygMarkdown);

    await act(async () => {
      controller.switchMode('wysiwyg');
    });
    await waitForElement(container, '.ProseMirror');
    expect(controller.getMarkdown()).toContain('编辑器切换后写入的内容。');

    await act(async () => {
      controller.switchMode('source');
    });
    expect(container.querySelector('.cm-editor')).not.toBeNull();
    expect(controller.getMarkdown()).toBe(firstWysiwygMarkdown);
  });

  it('keeps source edits when switching to WYSIWYG and back to source', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);

    const root = createRoot(container);
    mountedRoots.push(root);

    const controller: HarnessController = {
      switchMode: () => {
        throw new Error('Harness has not rendered');
      },
      getMarkdown: () => {
        throw new Error('Harness has not rendered');
      },
      getPreviewMarkdown: () => '',
      replaceSource: () => {
        throw new Error('Harness has not rendered');
      },
      insertActiveText: () => undefined,
      replaceSourceRange: () => false,
      replaceSourceRanges: () => false,
      undo: () => false,
      redo: () => false,
      focus: () => undefined,
    };

    const initialMarkdown = '# 模式切换测试\n\n原始段落。';
    const editedMarkdown = '# 模式切换测试\n\n原始段落。\n\n从源码模式新增的内容。';

    await act(async () => {
      root.render(createElement(EditorModeHarness, { initialMarkdown, controller }));
    });

    expect(container.querySelector('.cm-editor')).not.toBeNull();

    await act(async () => {
      controller.replaceSource(editedMarkdown);
    });
    expect(controller.getMarkdown()).toBe(editedMarkdown);

    await act(async () => {
      controller.switchMode('wysiwyg');
    });
    await waitForElement(container, '.ProseMirror');
    await act(async () => {
      // Flush React updates triggered while the asynchronous Crepe instance mounts.
    });

    const wysiwygMarkdown = controller.getMarkdown();
    expect(wysiwygMarkdown).toContain('原始段落。');
    expect(wysiwygMarkdown).toContain('从源码模式新增的内容。');

    await act(async () => {
      controller.switchMode('source');
    });

    expect(container.querySelector('.cm-editor')).not.toBeNull();
    expect(controller.getMarkdown()).toBe(wysiwygMarkdown);
    expect(controller.getMarkdown()).toContain('从源码模式新增的内容。');
  });
  it('preserves find and replace results across WYSIWYG and Source remounts', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);

    const root = createRoot(container);
    mountedRoots.push(root);
    const wysiwygRef = createRef<EditorHandle>();
    const sourceRef = createRef<EditorHandle>();
    const initialMarkdown = '# 查找替换模式切换\n\nneedle **needle** needle';

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        ref: wysiwygRef,
        initialValue: initialMarkdown,
        docVersion: 1,
      }));
    });
    await waitForElement(container, '.ProseMirror');

    const wysiwygDeadline = Date.now() + 3000;
    while (!wysiwygRef.current && Date.now() < wysiwygDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(wysiwygRef.current?.findTextMatches?.('needle')).toHaveLength(3);

    await act(async () => {
      expect(wysiwygRef.current?.replaceTextMatch?.('needle', 'replaced', false, 1)).toBe(true);
    });
    const afterWysiwygReplace = wysiwygRef.current?.getMarkdown() ?? '';
    expect(afterWysiwygReplace).toContain('replaced');
    expect(findMatches(afterWysiwygReplace, 'needle')).toHaveLength(2);

    await act(async () => {
      root.render(createElement(SourceEditor, {
        ref: sourceRef,
        initialValue: afterWysiwygReplace,
        docVersion: 2,
        theme: 'light',
      }));
    });
    await waitForElement(container, '.cm-editor');
    expect(sourceRef.current?.getMarkdown()).toBe(afterWysiwygReplace);

    const sourceMatches = findMatches(sourceRef.current?.getMarkdown() ?? '', 'needle');
    expect(sourceMatches).toHaveLength(2);
    await act(async () => {
      expect(sourceRef.current?.replaceRange?.(
        sourceMatches[0].from,
        sourceMatches[0].to,
        'source-replaced',
      )).toBe(true);
    });
    const afterSourceReplace = sourceRef.current?.getMarkdown() ?? '';
    expect(afterSourceReplace).toContain('source-replaced');
    expect(findMatches(afterSourceReplace, 'needle')).toHaveLength(1);

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        ref: wysiwygRef,
        initialValue: afterSourceReplace,
        docVersion: 3,
      }));
    });
    await waitForElement(container, '.ProseMirror');
    const finalDeadline = Date.now() + 3000;
    while (!wysiwygRef.current && Date.now() < finalDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(wysiwygRef.current?.getMarkdown()).toContain('replaced');
    expect(wysiwygRef.current?.getMarkdown()).toContain('source-replaced');
    expect(wysiwygRef.current?.findTextMatches?.('needle')).toHaveLength(1);
  });

  it('reports selection statistics from Source and WYSIWYG editors and clears them', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);
    const root = createRoot(container);
    mountedRoots.push(root);
    const editorRef = createRef<EditorHandle>();
    const onSelectionChange = vi.fn();

    await act(async () => {
      root.render(createElement(SourceEditor, {
        ref: editorRef,
        initialValue: '你好 hello\nworld',
        docVersion: 1,
        theme: 'light',
        onSelectionChange,
      }));
    });
    await waitForElement(container, '.cm-editor');

    await act(async () => {
      editorRef.current?.selectRange?.(0, 2);
    });
    expect(onSelectionChange).toHaveBeenLastCalledWith({
      characters: 2,
      charactersNoSpaces: 2,
      words: 2,
      cjkCharacters: 2,
      latinWords: 0,
    });

    await act(async () => {
      editorRef.current?.selectRange?.(0, 0);
    });
    expect(onSelectionChange).toHaveBeenLastCalledWith(null);

    onSelectionChange.mockClear();
    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        key: 'wysiwyg-selection',
        ref: editorRef,
        initialValue: '你好 hello\nworld',
        docVersion: 2,
        onSelectionChange,
      }));
    });
    await waitForElement(container, '.ProseMirror');
    const readyDeadline = Date.now() + 3000;
    while (!editorRef.current && Date.now() < readyDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    await act(async () => {
      expect(editorRef.current?.selectTextMatch?.('你好', false, 0)).toBe(true);
    });
    expect(onSelectionChange).toHaveBeenLastCalledWith({
      characters: 2,
      charactersNoSpaces: 2,
      words: 2,
      cjkCharacters: 2,
      latinWords: 0,
    });

    await act(async () => {
      const dom = container.querySelector('.ProseMirror') as HTMLElement;
      dom.dispatchEvent(new FocusEvent('blur'));
    });
    expect(onSelectionChange).toHaveBeenLastCalledWith(null);

    await act(async () => {
      const dom = container.querySelector('.ProseMirror') as HTMLElement;
      dom.dispatchEvent(new FocusEvent('focus'));
    });
    expect(onSelectionChange).toHaveBeenLastCalledWith({
      characters: 2,
      charactersNoSpaces: 2,
      words: 2,
      cjkCharacters: 2,
      latinWords: 0,
    });

    await act(async () => {
      editorRef.current?.insertText?.('');
    });
    expect(onSelectionChange).toHaveBeenLastCalledWith(null);
  });

  it('applies typography edits as one undoable transaction in Source and WYSIWYG editors', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);
    const root = createRoot(container);
    mountedRoots.push(root);
    const editorRef = createRef<EditorHandle>();
    const onChange = vi.fn();

    await act(async () => {
      root.render(createElement(SourceEditor, {
        ref: editorRef,
        initialValue: '你好,世界',
        docVersion: 1,
        theme: 'light',
        onChange,
      }));
    });
    await waitForElement(container, '.cm-editor');

    await act(async () => {
      expect(
        editorRef.current?.applyMarkdownEdits?.(
          [{ from: 2, to: 3, insert: '，' }],
          '你好，世界',
        ),
      ).toBe(true);
    });
    expect(editorRef.current?.getMarkdown()).toBe('你好，世界');
    expect(onChange).toHaveBeenLastCalledWith('你好，世界');

    await act(async () => {
      expect(editorRef.current?.undo?.()).toBe(true);
    });
    expect(editorRef.current?.getMarkdown()).toBe('你好,世界');

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        key: 'wysiwyg-typography',
        ref: editorRef,
        initialValue: '你好,世界',
        docVersion: 2,
        onChange,
      }));
    });
    await waitForElement(container, '.ProseMirror');
    const readyDeadline = Date.now() + 3000;
    while (!editorRef.current && Date.now() < readyDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    await act(async () => {
      expect(
        editorRef.current?.applyMarkdownEdits?.(
          [{ from: 2, to: 3, insert: '，' }],
          '你好，世界',
        ),
      ).toBe(true);
    });
    expect(editorRef.current?.getMarkdown()).toContain('你好，世界');

    await act(async () => {
      expect(editorRef.current?.undo?.()).toBe(true);
    });
    expect(editorRef.current?.getMarkdown()).toContain('你好,世界');

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        key: 'wysiwyg-scroll-line',
        ref: editorRef,
        initialValue: '第一段。\n\n第二段。\n\n第三段。',
        docVersion: 3,
      }));
    });
    await waitForElement(container, '.ProseMirror');
    const scrollDeadline = Date.now() + 3000;
    while (!editorRef.current && Date.now() < scrollDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await act(async () => {
      expect(editorRef.current?.scrollToLine?.(5)).toBe(true);
    });
  });

  it('auto-pairs, wraps, unwraps, ignores protected regions and honors switches in Source mode', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);
    const root = createRoot(container);
    mountedRoots.push(root);
    const editorRef = createRef<EditorHandle>();

    await act(async () => {
      root.render(createElement(SourceEditor, {
        ref: editorRef,
        initialValue: '中文',
        docVersion: 1,
        theme: 'light',
        autoPairPunctuation: true,
        wrapSelectionWithPair: true,
      }));
    });
    await waitForElement(container, '.cm-editor');
    let content = container.querySelector('.cm-content') as HTMLElement;

    await act(async () => {
      editorRef.current?.selectRange?.(0, 2);
    });
    await act(async () => {
      expect(dispatchBeforeInputEvent(content, 'insertText', '“')).toBe(false);
    });
    expect(editorRef.current?.getMarkdown()).toBe('“中文”');
    await act(async () => {
      expect(editorRef.current?.undo?.()).toBe(true);
    });
    expect(editorRef.current?.getMarkdown()).toBe('中文');

    await act(async () => {
      editorRef.current?.selectRange?.(0, 0);
    });
    await act(async () => {
      dispatchBeforeInputEvent(content, 'insertText', '（');
    });
    expect(editorRef.current?.getMarkdown()).toBe('（）中文');
    await act(async () => {
      editorRef.current?.selectRange?.(1, 1);
      dispatchBeforeInputEvent(content, 'deleteContentBackward');
    });
    expect(editorRef.current?.getMarkdown()).toBe('中文');

    await act(async () => {
      editorRef.current?.selectRange?.(0, 2);
      editorRef.current?.insertText?.('`代码`');
      editorRef.current?.selectRange?.(2, 2);
    });
    expect(editorRef.current?.getMarkdown()).toBe('`代码`');
    await act(async () => {
      expect(dispatchBeforeInputEvent(content, 'insertText', '（')).toBe(true);
    });
    expect(editorRef.current?.getMarkdown()).toBe('`代码`');

    await act(async () => {
      editorRef.current?.selectRange?.(0, editorRef.current.getMarkdown().length);
      editorRef.current?.insertText?.('```\n中文\n```');
      editorRef.current?.selectRange?.(5, 5);
    });
    expect(editorRef.current?.getMarkdown()).toBe('```\n中文\n```');
    await act(async () => {
      expect(dispatchBeforeInputEvent(content, 'insertText', '（')).toBe(true);
    });
    expect(editorRef.current?.getMarkdown()).toBe('```\n中文\n```');

    await act(async () => {
      root.render(createElement(SourceEditor, {
        key: 'source-pair-off',
        ref: editorRef,
        initialValue: '',
        docVersion: 2,
        theme: 'light',
        autoPairPunctuation: false,
        wrapSelectionWithPair: true,
      }));
    });
    await waitForElement(container, '.cm-editor');
    content = container.querySelector('.cm-content') as HTMLElement;
    await act(async () => {
      expect(dispatchBeforeInputEvent(content, 'insertText', '（')).toBe(true);
    });
    expect(editorRef.current?.getMarkdown()).toBe('');
  });

  it('auto-pairs, wraps, deletes pairs, skips closers and ignores code in WYSIWYG mode', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);
    const root = createRoot(container);
    mountedRoots.push(root);
    const editorRef = createRef<EditorHandle>();

    async function waitReady() {
      await waitForElement(container, '.ProseMirror');
      const deadline = Date.now() + 3000;
      while (!editorRef.current && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        key: 'wysiwyg-pair',
        ref: editorRef,
        initialValue: '',
        docVersion: 1,
        autoPairPunctuation: true,
        wrapSelectionWithPair: true,
      }));
    });
    await waitReady();
    let prose = container.querySelector('.ProseMirror') as HTMLElement;

    await act(async () => {
      expect(dispatchBeforeInputEvent(prose, 'insertText', '（')).toBe(false);
    });
    expect(editorRef.current?.getMarkdown()).toContain('（）');
    await act(async () => {
      dispatchBeforeInputEvent(prose, 'deleteContentBackward');
    });
    expect(editorRef.current?.getMarkdown()).not.toContain('（');
    expect(editorRef.current?.getMarkdown()).not.toContain('）');

    await act(async () => {
      dispatchBeforeInputEvent(prose, 'insertText', '（');
    });
    expect(editorRef.current?.getMarkdown()).toContain('（）');
    await act(async () => {
      dispatchBeforeInputEvent(prose, 'insertText', '）');
      editorRef.current?.insertText?.('文');
    });
    expect(editorRef.current?.getMarkdown()).toContain('（）文');

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        key: 'wysiwyg-wrap',
        ref: editorRef,
        initialValue: '中文',
        docVersion: 2,
        autoPairPunctuation: true,
        wrapSelectionWithPair: true,
      }));
    });
    await waitReady();
    prose = container.querySelector('.ProseMirror') as HTMLElement;
    await act(async () => {
      expect(editorRef.current?.selectTextMatch?.('中文', false, 0)).toBe(true);
    });
    await act(async () => {
      expect(dispatchBeforeInputEvent(prose, 'insertText', '（')).toBe(false);
    });
    expect(editorRef.current?.getMarkdown()).toContain('（中文）');
    await act(async () => {
      expect(editorRef.current?.undo?.()).toBe(true);
    });
    expect(editorRef.current?.getMarkdown()).toContain('中文');
    expect(editorRef.current?.getMarkdown()).not.toContain('（中文）');

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        key: 'wysiwyg-wrap-off',
        ref: editorRef,
        initialValue: '中文',
        docVersion: 3,
        autoPairPunctuation: true,
        wrapSelectionWithPair: false,
      }));
    });
    await waitReady();
    prose = container.querySelector('.ProseMirror') as HTMLElement;
    await act(async () => {
      editorRef.current?.selectTextMatch?.('中文', false, 0);
    });
    await act(async () => {
      expect(dispatchBeforeInputEvent(prose, 'insertText', '（')).toBe(true);
    });
    expect(editorRef.current?.getMarkdown()).toContain('中文');
    expect(editorRef.current?.getMarkdown()).not.toContain('（中文）');

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        key: 'wysiwyg-code',
        ref: editorRef,
        initialValue: '`中文`',
        docVersion: 4,
        autoPairPunctuation: true,
        wrapSelectionWithPair: true,
      }));
    });
    await waitReady();
    prose = container.querySelector('.ProseMirror') as HTMLElement;
    await act(async () => {
      editorRef.current?.selectTextMatch?.('中文', false, 0);
    });
    await act(async () => {
      expect(dispatchBeforeInputEvent(prose, 'insertText', '（')).toBe(true);
    });
    expect(editorRef.current?.getMarkdown()).toContain('`中文`');
    expect(editorRef.current?.getMarkdown()).not.toContain('（');

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        key: 'wysiwyg-code-block',
        ref: editorRef,
        initialValue: '```\n中文\n```',
        docVersion: 5,
        autoPairPunctuation: true,
        wrapSelectionWithPair: true,
      }));
    });
    await waitReady();
    prose = container.querySelector('.ProseMirror') as HTMLElement;
    await act(async () => {
      editorRef.current?.selectTextMatch?.('中文', false, 0);
    });
    await act(async () => {
      expect(dispatchBeforeInputEvent(prose, 'insertText', '（')).toBe(true);
    });
    expect(editorRef.current?.getMarkdown()).toContain('中文');
    expect(editorRef.current?.getMarkdown()).not.toContain('（');
  });

  it('suppresses editor formatting shortcuts during IME composition and resumes afterwards', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);
    const root = createRoot(container);
    mountedRoots.push(root);
    const sourceRef = createRef<EditorHandle>();

    await act(async () => {
      root.render(createElement(SourceEditor, {
        ref: sourceRef,
        initialValue: '中文',
        docVersion: 1,
        theme: 'light',
      }));
    });
    await waitForElement(container, '.cm-editor');
    await act(async () => {
      sourceRef.current?.selectRange?.(0, 2);
    });
    const cmEditor = container.querySelector('.cm-editor') as HTMLElement;
    const cmContent = container.querySelector('.cm-content') as HTMLElement;
    cmEditor.dispatchEvent(new Event('compositionstart', { bubbles: true }));
    cmContent.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'b',
      code: 'KeyB',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    }));
    expect(sourceRef.current?.getMarkdown()).toBe('中文');
    cmEditor.dispatchEvent(new Event('compositionend', { bubbles: true }));
    await act(async () => {
      cmContent.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'b',
        code: 'KeyB',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }));
    });
    expect(sourceRef.current?.getMarkdown()).toBe('**中文**');

    const wysiwygRef = createRef<EditorHandle>();
    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        key: 'wysiwyg-ime-guard',
        ref: wysiwygRef,
        initialValue: '中文',
        docVersion: 2,
      }));
    });
    await waitForElement(container, '.ProseMirror');
    const wysiwygDeadline = Date.now() + 3000;
    while (!wysiwygRef.current && Date.now() < wysiwygDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const prose = container.querySelector('.ProseMirror') as HTMLElement;
    const host = container.querySelector('.wysiwyg-editor-host') ?? container.firstElementChild;
    expect(host).not.toBeNull();
    const windowKeydown = vi.fn();
    window.addEventListener('keydown', windowKeydown);
    try {
      host?.dispatchEvent(new Event('compositionstart', { bubbles: true }));
      prose.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'b',
        code: 'KeyB',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }));
      expect(windowKeydown).not.toHaveBeenCalled();
      host?.dispatchEvent(new Event('compositionend', { bubbles: true }));
      prose.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'b',
        code: 'KeyB',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }));
      expect(windowKeydown).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('keydown', windowKeydown);
    }
  });

  it('highlights the current paragraph and sentence and dims other paragraphs in Source mode', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);
    const root = createRoot(container);
    mountedRoots.push(root);
    const editorRef = createRef<EditorHandle>();
    const initialValue = '第一句。第二句。\n\n第二段。\n\n```\n代码。\n```';

    async function renderSource(props: Record<string, unknown>) {
      await act(async () => {
        root.render(createElement(SourceEditor, {
          ref: editorRef,
          initialValue,
          docVersion: 1,
          theme: 'light',
          ...props,
        }));
      });
      await waitForElement(container, '.cm-editor');
    }

    await renderSource({
      paragraphFocusMode: 'dim',
      paragraphFocusDimLevel: 'high',
      sentenceFocusHighlight: true,
    });
    let host = container.querySelector('.source-editor-host') as HTMLElement;
    expect(host.className).toContain('source-focus-enabled');
    expect(host.className).toContain('source-focus-dim');
    expect(host.style.getPropertyValue('--focus-dim-opacity')).toBe('0.5');

    const lines = () => Array.from(container.querySelectorAll('.cm-line')) as HTMLElement[];
    const sentenceText = () =>
      Array.from(container.querySelectorAll('.cm-focus-sentence'))
        .map((element) => element.textContent ?? '')
        .join('');

    expect(lines()[0].className).toContain('cm-focus-current-line');
    expect(lines()[2].className).not.toContain('cm-focus-current-line');
    expect(sentenceText()).toBe('第一句。');

    await act(async () => {
      editorRef.current?.selectRange?.(11, 11);
    });
    expect(lines()[2].className).toContain('cm-focus-current-line');
    expect(lines()[0].className).not.toContain('cm-focus-current-line');
    expect(sentenceText()).toBe('第二段。');

    await act(async () => {
      editorRef.current?.selectRange?.(20, 20);
    });
    expect(lines()[5].className).toContain('cm-focus-current-line');
    expect(container.querySelectorAll('.cm-focus-sentence').length).toBe(0);

    await renderSource({
      paragraphFocusMode: 'highlight',
      paragraphFocusDimLevel: 'low',
      sentenceFocusHighlight: false,
    });
    host = container.querySelector('.source-editor-host') as HTMLElement;
    expect(host.className).toContain('source-focus-enabled');
    expect(host.className).not.toContain('source-focus-dim');
    expect(host.style.getPropertyValue('--focus-dim-opacity')).toBe('');
    expect(container.querySelectorAll('.cm-focus-current-line').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.cm-focus-sentence').length).toBe(0);

    await renderSource({
      paragraphFocusMode: 'off',
      sentenceFocusHighlight: true,
    });
    host = container.querySelector('.source-editor-host') as HTMLElement;
    expect(host.className).not.toContain('source-focus-enabled');
    expect(host.className).not.toContain('source-focus-dim');
    expect(container.querySelectorAll('.cm-focus-current-line').length).toBe(0);
    expect(container.querySelectorAll('.cm-focus-sentence').length).toBe(0);

    await act(async () => {
      root.render(createElement(SourceEditor, {
        key: 'source-focus-inline-code',
        ref: editorRef,
        initialValue: '使用 `代码。` 完成。',
        docVersion: 1,
        theme: 'light',
        paragraphFocusMode: 'highlight',
        sentenceFocusHighlight: true,
      }));
    });
    await waitForElement(container, '.cm-editor');
    await act(async () => {
      editorRef.current?.selectRange?.(0, 0);
    });
    const inlineSentenceText = Array.from(container.querySelectorAll('.cm-focus-sentence'))
      .map((element) => element.textContent ?? '')
      .join('');
    expect(inlineSentenceText).not.toContain('代码');

    await act(async () => {
      root.render(createElement(SourceEditor, {
        key: 'source-focus-math',
        ref: editorRef,
        initialValue: '公式 $x+y。$ 结束。',
        docVersion: 1,
        theme: 'light',
        paragraphFocusMode: 'highlight',
        sentenceFocusHighlight: true,
      }));
    });
    await waitForElement(container, '.cm-editor');
    await act(async () => {
      editorRef.current?.selectRange?.(0, 0);
    });
    const mathSentenceText = Array.from(container.querySelectorAll('.cm-focus-sentence'))
      .map((element) => element.textContent ?? '')
      .join('');
    expect(mathSentenceText).not.toContain('$');
    expect(mathSentenceText).not.toContain('x+y');
  });

  it('highlights the current block and sentence and dims nested siblings in WYSIWYG mode', async () => {
    installBrowserStubs();

    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);
    const root = createRoot(container);
    mountedRoots.push(root);
    const editorRef = createRef<EditorHandle>();

    async function waitReady() {
      await waitForElement(container, '.ProseMirror');
      const deadline = Date.now() + 3000;
      while (!editorRef.current && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }

    const initialValue = '第一句。第二句。\n\n第二段。';
    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        key: 'wysiwyg-focus',
        ref: editorRef,
        initialValue,
        docVersion: 1,
        paragraphFocusMode: 'dim',
        paragraphFocusDimLevel: 'low',
        sentenceFocusHighlight: true,
      }));
    });
    await waitReady();

    const host = container.querySelector('.wysiwyg-editor-host') as HTMLElement;
    expect(host.className).toContain('wysiwyg-focus-enabled');
    expect(host.className).toContain('wysiwyg-focus-dim');
    expect(host.style.getPropertyValue('--focus-dim-opacity')).toBe('0.8');

    const paragraphs = () =>
      Array.from(container.querySelectorAll('.ProseMirror > p')) as HTMLElement[];
    const sentenceText = () =>
      Array.from(container.querySelectorAll('.focus-sentence'))
        .map((element) => element.textContent ?? '')
        .join('');

    await act(async () => {
      expect(editorRef.current?.selectTextMatch?.('第一句', false, 0)).toBe(true);
    });
    expect(paragraphs()[0].className).toContain('focus-path');
    expect(paragraphs()[0].className).toContain('focus-current-block');
    expect(paragraphs()[1].className).not.toContain('focus-current-block');
    expect(sentenceText()).toBe('第一句。');

    await act(async () => {
      editorRef.current?.setSearchHighlights?.('第一句', false, 0);
    });
    expect(container.querySelectorAll('.wysiwyg-search-match').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.focus-sentence').length).toBeGreaterThan(0);

    await act(async () => {
      expect(editorRef.current?.selectTextMatch?.('第二段', false, 0)).toBe(true);
    });
    expect(paragraphs()[1].className).toContain('focus-path');
    expect(paragraphs()[1].className).toContain('focus-current-block');
    expect(paragraphs()[0].className).not.toContain('focus-current-block');
    expect(sentenceText()).toBe('第二段。');

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        key: 'wysiwyg-focus',
        ref: editorRef,
        initialValue,
        docVersion: 1,
        paragraphFocusMode: 'off',
        sentenceFocusHighlight: true,
      }));
    });
    await act(async () => {
      await Promise.resolve();
    });
    const updatedHost = container.querySelector('.wysiwyg-editor-host') as HTMLElement;
    expect(updatedHost.className).not.toContain('wysiwyg-focus-enabled');
    expect(updatedHost.className).not.toContain('wysiwyg-focus-dim');
    expect(container.querySelectorAll('.focus-current-block').length).toBe(0);
    expect(container.querySelectorAll('.focus-sentence').length).toBe(0);

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        key: 'wysiwyg-focus-inline-code',
        ref: editorRef,
        initialValue: '使用 `代码。` 完成。',
        docVersion: 1,
        paragraphFocusMode: 'highlight',
        sentenceFocusHighlight: true,
      }));
    });
    await waitReady();
    await act(async () => {
      expect(editorRef.current?.selectTextMatch?.('使用', false, 0)).toBe(true);
    });
    const codeSentenceText = Array.from(container.querySelectorAll('.focus-sentence'))
      .map((element) => element.textContent ?? '')
      .join('');
    expect(codeSentenceText).not.toContain('代码');

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        key: 'wysiwyg-focus-code-block',
        ref: editorRef,
        initialValue: '```\n代码。\n```',
        docVersion: 1,
        paragraphFocusMode: 'highlight',
        sentenceFocusHighlight: true,
      }));
    });
    await waitReady();
    await act(async () => {
      expect(editorRef.current?.selectTextMatch?.('代码', false, 0)).toBe(true);
    });
    expect(container.querySelectorAll('.focus-sentence').length).toBe(0);
    expect(container.querySelectorAll('.focus-current-block').length).toBeGreaterThan(0);

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        key: 'wysiwyg-focus-link',
        ref: editorRef,
        initialValue: '[链接文字。](https://example.com)',
        docVersion: 1,
        paragraphFocusMode: 'highlight',
        sentenceFocusHighlight: true,
      }));
    });
    await waitReady();
    await act(async () => {
      expect(editorRef.current?.selectTextMatch?.('链接文字', false, 0)).toBe(true);
    });
    const linkSentenceText = Array.from(container.querySelectorAll('.focus-sentence'))
      .map((element) => element.textContent ?? '')
      .join('');
    expect(linkSentenceText).not.toContain('链接');

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        key: 'wysiwyg-focus-list',
        ref: editorRef,
        initialValue: '- 第一项。\n- 第二项。',
        docVersion: 1,
        paragraphFocusMode: 'dim',
        paragraphFocusDimLevel: 'medium',
        sentenceFocusHighlight: false,
      }));
    });
    await waitReady();
    await act(async () => {
      expect(editorRef.current?.selectTextMatch?.('第二项', false, 0)).toBe(true);
    });
    const listBlocks = Array.from(
      container.querySelectorAll('.ProseMirror .milkdown-list-item-block'),
    ) as HTMLElement[];
    expect(listBlocks.length).toBe(2);
    expect(listBlocks[0].className).toContain('focus-dim-node');
    expect(listBlocks[1].className).not.toContain('focus-dim-node');
    expect(
      container.querySelectorAll('.ProseMirror .focus-current-block').length,
    ).toBeGreaterThan(0);

    await act(async () => {
      root.render(createElement(WysiwygEditor, {
        key: 'wysiwyg-focus-table',
        ref: editorRef,
        initialValue: '| 第一格 | 第二格 |\n| --- | --- |\n| 甲 | 乙 |',
        docVersion: 1,
        paragraphFocusMode: 'dim',
        paragraphFocusDimLevel: 'medium',
        sentenceFocusHighlight: false,
      }));
    });
    await waitReady();
    await act(async () => {
      expect(editorRef.current?.selectTextMatch?.('乙', false, 0)).toBe(true);
    });
    expect(container.querySelectorAll('.focus-current-block').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.focus-dim-node').length).toBeGreaterThan(0);
  });
});
