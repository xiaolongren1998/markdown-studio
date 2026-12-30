// @vitest-environment jsdom

import { act, createElement, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SourceEditor } from '../../src/features/source-editor/SourceEditor';
import type { EditorHandle } from '../../src/features/editor/WysiwygEditor';
import type { EditorMode } from '../../src/core/document/types';
import { ModeSwitchPreviewDialog } from '../../src/components/dialogs/ModeSwitchPreviewDialog';
import { useModeSwitchPreviewFlow } from '../../src/features/editor/useModeSwitchPreviewFlow';
import type { WysiwygRoundTripResult } from '../../src/features/editor/wysiwygRoundTrip';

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

interface FlowController {
  switchTo: (mode: EditorMode) => Promise<void>;
  getMode: () => EditorMode;
  getMarkdown: () => string;
  replaceSource: (markdown: string) => void;
  selectRange: (from: number, to: number) => void;
  undo: () => boolean;
  getLastSelection: () => unknown;
}

interface SkipState {
  current: boolean;
}

function ModeSwitchFlowHarness({
  initialMarkdown,
  controller,
  computeTarget,
  loadingDelayMs = 0,
  skipState,
}: {
  initialMarkdown: string;
  controller: FlowController;
  computeTarget?: (
    markdown: string,
    options?: { signal?: AbortSignal; maxChars?: number },
  ) => Promise<WysiwygRoundTripResult>;
  loadingDelayMs?: number;
  skipState?: SkipState;
}) {
  const [mode, setMode] = useState<EditorMode>('source');
  const [markdown, setMarkdown] = useState(initialMarkdown);
  const [docVersion, setDocVersion] = useState(1);
  const sourceRef = useRef<EditorHandle | null>(null);
  const selectionRef = useRef<unknown>(null);

  const commit = (targetMode: EditorMode, content: string) => {
    setMarkdown(content);
    setMode(targetMode);
    setDocVersion((version) => version + 1);
  };

  const flow = useModeSwitchPreviewFlow({
    onCommitSwitch: commit,
    computeTarget,
    loadingDelayMs,
    loadSessionSkip: () => skipState?.current ?? false,
    saveSessionSkip: (skip) => {
      if (skipState) skipState.current = skip;
    },
  });

  controller.getMode = () => mode;
  controller.getMarkdown = () => sourceRef.current?.getMarkdown() ?? markdown;
  controller.replaceSource = (nextMarkdown) => {
    const editor = sourceRef.current;
    if (!editor?.selectRange || !editor.insertText) {
      throw new Error('Source editor is not mounted');
    }
    editor.selectRange(0, editor.getMarkdown().length);
    editor.insertText(nextMarkdown);
  };
  controller.selectRange = (from, to) => sourceRef.current?.selectRange?.(from, to);
  controller.undo = () => sourceRef.current?.undo?.() ?? false;
  controller.getLastSelection = () => selectionRef.current;
  controller.switchTo = async (targetMode) => {
    if (targetMode === mode) return;
    const content = sourceRef.current?.getMarkdown() ?? markdown;
    const handled = await flow.requestSwitch(targetMode, mode, content);
    if (!handled) {
      commit(targetMode, content);
    }
  };

  return createElement(
    'div',
    null,
    mode === 'source' || mode === 'split'
      ? createElement(SourceEditor, {
          key: 'source-editor',
          ref: sourceRef,
          initialValue: markdown,
          docVersion,
          theme: 'light',
          onChange: setMarkdown,
          onSelectionChange: (stats: unknown) => {
            selectionRef.current = stats;
          },
        })
      : createElement('div', { 'data-mode': 'wysiwyg' }, markdown),
    createElement(ModeSwitchPreviewDialog, {
      open: flow.dialog.open,
      fileName: 'guide.md',
      originalMarkdown: flow.dialog.originalMarkdown,
      loading: flow.dialog.loading,
      preview: flow.dialog.preview,
      skippedLargeDocument: flow.dialog.skippedLargeDocument,
      error: flow.dialog.error,
      dontAskAgain: flow.dontAskAgain,
      onDontAskAgainChange: flow.setDontAskAgain,
      onCancel: flow.cancel,
      onContinue: flow.continueSwitch,
    }),
  );
}

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

async function waitForElement(
  container: HTMLElement,
  selector: string,
  timeoutMs = 4000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!container.querySelector(selector)) {
    if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${selector}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function mountFlow(
  initialMarkdown: string,
  options: {
    computeTarget?: (
      markdown: string,
      opts?: { signal?: AbortSignal; maxChars?: number },
    ) => Promise<WysiwygRoundTripResult>;
    loadingDelayMs?: number;
    skipState?: SkipState;
  } = {},
) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  const controller: FlowController = {
    switchTo: async () => undefined,
    getMode: () => 'source',
    getMarkdown: () => '',
    replaceSource: () => undefined,
    selectRange: () => undefined,
    undo: () => false,
    getLastSelection: () => null,
  };
  await act(async () => {
    root.render(
      createElement(ModeSwitchFlowHarness, {
        initialMarkdown,
        controller,
        computeTarget: options.computeTarget,
        loadingDelayMs: options.loadingDelayMs ?? 0,
        skipState: options.skipState,
      }),
    );
  });
  await waitForElement(container, '.cm-editor');
  return { container, controller };
}

function findButton(container: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll('button')).find(
    (item) => item.textContent === label,
  );
  expect(button, `Missing button: ${label}`).toBeTruthy();
  return button as HTMLButtonElement;
}

afterEach(async () => {
  await act(async () => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  for (const container of mountedContainers.splice(0)) container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Mode switch fidelity preview flow', () => {
  it('commits canonical Markdown directly without showing a preview dialog', async () => {
    installBrowserStubs();
    const source = '# 标题\n\n普通正文段落。';
    const { container, controller } = await mountFlow(source, { loadingDelayMs: 5 });

    await act(async () => {
      await controller.switchTo('wysiwyg');
    });

    expect(controller.getMode()).toBe('wysiwyg');
    expect(container.querySelector('.modal-backdrop')).toBeNull();
    expect(container.querySelector('[data-mode="wysiwyg"]')?.textContent).toBe(source);
  });

  it('cancels safely and keeps source content, selection and undo history intact', async () => {
    installBrowserStubs();
    const initial = '* 项目一\n\n# 标题\n\n原始段落。';
    const edited = '* 项目一\n\n# 标题\n\n修改后的段落。';
    const { container, controller } = await mountFlow(initial);

    await act(async () => {
      controller.replaceSource(edited);
    });
    expect(controller.getMarkdown()).toBe(edited);

    await act(async () => {
      container.querySelector<HTMLElement>('.cm-content')?.focus();
      controller.selectRange(4, 9);
    });
    const selectionBefore = controller.getLastSelection();
    expect(selectionBefore).not.toBeNull();

    await act(async () => {
      await controller.switchTo('wysiwyg');
    });

    expect(container.querySelector('.modal-backdrop')).not.toBeNull();
    expect(controller.getMode()).toBe('source');

    await act(async () => {
      findButton(container, '取消（留在源码）').click();
    });

    expect(container.querySelector('.modal-backdrop')).toBeNull();
    expect(controller.getMode()).toBe('source');
    expect(container.querySelector('.cm-editor')).not.toBeNull();
    expect(controller.getMarkdown()).toBe(edited);
    expect(controller.getLastSelection()).toEqual(selectionBefore);

    await act(async () => {
      expect(controller.undo()).toBe(true);
    });
    expect(controller.getMarkdown()).toBe(initial);
  });

  it('auto-switches documents with simple Front Matter without a preview dialog', async () => {
    installBrowserStubs();
    const source = '---\ntitle: 测试\ndraft: false\n---\n\n# 标题\n\n正文段落。';
    const { container, controller } = await mountFlow(source);

    await act(async () => {
      await controller.switchTo('wysiwyg');
    });

    expect(container.querySelector('.modal-backdrop')).toBeNull();
    expect(controller.getMode()).toBe('wysiwyg');
    expect(controller.getMarkdown()).toBe(source);
    expect(container.querySelector('[data-mode="wysiwyg"]')?.textContent).toBe(source);
  });

  it('continues switching with the original Markdown unchanged after confirmation', async () => {
    installBrowserStubs();
    const source = '# 标题\n\n<div class="box">原始内容</div>\n\n正文段落。';
    const { container, controller } = await mountFlow(source);

    await act(async () => {
      await controller.switchTo('wysiwyg');
    });
    expect(container.querySelector('.modal-backdrop')).not.toBeNull();
    expect(
      container.querySelector('.mode-switch-preview-item.high-risk')?.textContent,
    ).toContain('原始 HTML');

    await act(async () => {
      findButton(container, '继续切换').click();
    });

    expect(container.querySelector('.modal-backdrop')).toBeNull();
    expect(controller.getMode()).toBe('wysiwyg');
    expect(controller.getMarkdown()).toBe(source);
    expect(container.querySelector('[data-mode="wysiwyg"]')?.textContent).toBe(source);
  });

  it('remembers the session skip choice after continuing with the checkbox selected', async () => {
    installBrowserStubs();
    const source = '# 标题\n\n<div class="box">原始内容</div>\n\n正文段落。';
    const skipState: SkipState = { current: false };
    const { container, controller } = await mountFlow(source, { skipState });

    await act(async () => {
      await controller.switchTo('wysiwyg');
    });
    const checkbox = container.querySelector('.mode-switch-preview-skip input') as HTMLInputElement;
    await act(async () => {
      checkbox.click();
    });
    expect(checkbox.checked).toBe(true);

    await act(async () => {
      findButton(container, '继续切换').click();
    });
    expect(skipState.current).toBe(true);
    expect(controller.getMode()).toBe('wysiwyg');

    await act(async () => {
      await controller.switchTo('source');
    });
    await waitForElement(container, '.cm-editor');

    await act(async () => {
      await controller.switchTo('wysiwyg');
    });
    expect(container.querySelector('.modal-backdrop')).toBeNull();
    expect(controller.getMode()).toBe('wysiwyg');
  });

  it('shows a cancellable loading dialog while computing and aborts on cancel', async () => {
    installBrowserStubs();
    let aborted = false;
    const computeTarget = vi.fn(
      (_markdown: string, options?: { signal?: AbortSignal }) =>
        new Promise<WysiwygRoundTripResult>((resolve) => {
          options?.signal?.addEventListener('abort', () => {
            aborted = true;
            resolve({ status: 'cancelled' });
          });
        }),
    );
    const { container, controller } = await mountFlow('任意内容', {
      computeTarget,
      loadingDelayMs: 0,
    });

    await act(async () => {
      void controller.switchTo('wysiwyg');
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    expect(computeTarget).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.mode-switch-preview-status')?.textContent).toContain(
      '正在计算',
    );
    expect(findButton(container, '继续切换').disabled).toBe(true);

    await act(async () => {
      findButton(container, '取消（留在源码）').click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(aborted).toBe(true);
    expect(container.querySelector('.modal-backdrop')).toBeNull();
    expect(controller.getMode()).toBe('source');
  });

  it('shows a large-document notice when preview computation is skipped', async () => {
    installBrowserStubs();
    const computeTarget = vi.fn().mockResolvedValue({
      status: 'skipped',
      reason: 'too-large',
    } satisfies WysiwygRoundTripResult);
    const source = '# 大文档\n\n正文。';
    const { container, controller } = await mountFlow(source, { computeTarget });

    await act(async () => {
      await controller.switchTo('wysiwyg');
    });

    expect(container.querySelector('.mode-switch-preview-notice')?.textContent).toContain(
      '已跳过完整差异分析',
    );
    await act(async () => {
      findButton(container, '继续切换').click();
    });
    expect(controller.getMode()).toBe('wysiwyg');
    expect(controller.getMarkdown()).toBe(source);
  });
});
