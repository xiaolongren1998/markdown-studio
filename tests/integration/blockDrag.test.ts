// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Crepe } from '@milkdown/crepe';
import { editorViewCtx } from '@milkdown/kit/core';
import { undo } from '@milkdown/kit/prose/history';
import { uploadConfig } from '@milkdown/kit/plugin/upload';
import {
  createBlockPointerDrag,
  moveTopLevelBlock,
  planBlockMove,
  type BlockPointerDrag,
} from '../../src/features/editor/blockDrag';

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

function installBrowserStubs(): void {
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
  if (!rangePrototype.getClientRects) {
    Object.defineProperty(rangePrototype, 'getClientRects', {
      configurable: true,
      value: () => [] as unknown as DOMRectList,
    });
  }
  if (!rangePrototype.getBoundingClientRect) {
    Object.defineProperty(rangePrototype, 'getBoundingClientRect', {
      configurable: true,
      value: () => makeRect(0, 0, 0, 0),
    });
  }
}

function makeRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({}),
  } as DOMRect;
}

const instances: Crepe[] = [];
const roots: HTMLElement[] = [];
const drags: BlockPointerDrag[] = [];

async function createEditor(markdown: string): Promise<{ crepe: Crepe; root: HTMLElement }> {
  const root = document.createElement('div');
  document.body.appendChild(root);
  roots.push(root);

  const crepe = new Crepe({
    root,
    defaultValue: markdown,
    preserveSource: true,
    features: {
      [Crepe.Feature.Table]: true,
    },
  });
  crepe.editor.config((ctx) => {
    ctx.update(uploadConfig.key, (previous) => ({
      ...previous,
      enableHtmlFileUploader: true,
    }));
  });
  instances.push(crepe);
  await crepe.create();
  return { crepe, root };
}

function blockPositions(crepe: Crepe): number[] {
  return crepe.editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const positions: number[] = [];
    view.state.doc.forEach((_node, pos) => positions.push(pos));
    return positions;
  });
}

function mockBlockRects(crepe: Crepe, tops: number[]): void {
  crepe.editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const positions: number[] = [];
    view.state.doc.forEach((_node, pos) => positions.push(pos));
    positions.forEach((pos, index) => {
      const dom = view.nodeDOM(pos);
      if (dom instanceof HTMLElement) {
        dom.getBoundingClientRect = () => makeRect(100, tops[index] ?? index * 100, 500, 40);
      }
    });
  });
}

function createFakeHandle(root: HTMLElement, top: number): HTMLElement {
  const handle = document.createElement('div');
  handle.className = 'milkdown-block-handle';
  const add = document.createElement('div');
  add.className = 'operation-item add';
  const drag = document.createElement('div');
  drag.className = 'operation-item';
  handle.append(add, drag);
  handle.getBoundingClientRect = () => makeRect(60, top, 68, 32);
  drag.getBoundingClientRect = () => makeRect(94, top, 32, 32);
  root.appendChild(handle);
  return drag;
}

afterEach(async () => {
  for (const drag of drags.splice(0)) drag.destroy();
  for (const instance of instances.splice(0)) {
    await instance.destroy();
  }
  for (const root of roots.splice(0)) {
    root.remove();
  }
  document.querySelectorAll('.block-drag-preview, .block-drop-indicator').forEach((el) => el.remove());
  vi.unstubAllGlobals();
});

describe('Block drag reorder', () => {
  it('plans only valid top-level moves and ignores no-op or nested positions', async () => {
    installBrowserStubs();
    const { crepe } = await createEditor('# 标题\n\n第一段\n\n第二段');
    const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
    const positions = blockPositions(crepe);
    expect(positions).toHaveLength(3);

    expect(planBlockMove(view.state.doc, positions[0], positions[0])).toBeNull();
    expect(planBlockMove(view.state.doc, positions[0], positions[0] + 1)).toBeNull();
    expect(planBlockMove(view.state.doc, positions[0] + 1, positions[2])).toBeNull();
    const plan = planBlockMove(view.state.doc, positions[0], view.state.doc.content.size);
    expect(plan).not.toBeNull();
    expect(plan?.node.type.name).toBe('heading');
    expect(plan?.target).toBe(view.state.doc.content.size - (plan?.to ?? 0) + (plan?.from ?? 0));
  });

  it('moves a block to the end, updates Markdown, and can undo the move', async () => {
    installBrowserStubs();
    const { crepe } = await createEditor('# 标题\n\n第一段\n\n第二段');
    const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
    const firstPos = blockPositions(crepe)[0];

    expect(moveTopLevelBlock(view, firstPos, view.state.doc.content.size)).toBe(true);
    const moved = crepe.getMarkdown();
    expect(moved.indexOf('第一段')).toBeLessThan(moved.indexOf('第二段'));
    expect(moved.indexOf('第二段')).toBeLessThan(moved.indexOf('# 标题'));

    expect(undo(view.state, view.dispatch, view)).toBe(true);
    const restored = crepe.getMarkdown();
    expect(restored.indexOf('# 标题')).toBeLessThan(restored.indexOf('第一段'));
    expect(restored.indexOf('第一段')).toBeLessThan(restored.indexOf('第二段'));
  });

  it('drags a block with pointer events, shows preview and indicator, then drops in order', async () => {
    installBrowserStubs();
    const { crepe, root } = await createEditor('# 标题\n\n第一段\n\n第二段');
    const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
    mockBlockRects(crepe, [100, 200, 300]);
    const dragHandleItem = createFakeHandle(root, 104);
    const drag = createBlockPointerDrag({
      root,
      getView: () => crepe.editor.action((ctx) => ctx.get(editorViewCtx)),
    });
    drags.push(drag);

    dragHandleItem.dispatchEvent(
      new MouseEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: 110,
        clientY: 110,
      }),
    );
    window.dispatchEvent(
      new MouseEvent('pointermove', {
        bubbles: true,
        cancelable: true,
        clientX: 110,
        clientY: 330,
      }),
    );

    expect(root.dataset.blockDragging).toBe('true');
    expect(document.querySelector('.block-drag-preview')).not.toBeNull();
    const indicator = document.querySelector<HTMLElement>('.block-drop-indicator');
    expect(indicator).not.toBeNull();
    expect(indicator?.style.display).toBe('block');

    window.dispatchEvent(
      new MouseEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        clientX: 110,
        clientY: 330,
      }),
    );

    expect(root.dataset.blockDragging).toBeUndefined();
    expect(document.querySelector('.block-drag-preview')).toBeNull();
    expect(document.querySelector('.block-drop-indicator')).toBeNull();
    const moved = crepe.getMarkdown();
    expect(moved.indexOf('第一段')).toBeLessThan(moved.indexOf('第二段'));
    expect(moved.indexOf('第二段')).toBeLessThan(moved.indexOf('# 标题'));
    expect(view.state.selection.from).toBeGreaterThan(0);
  });

  it('cancels an active drag with Escape without changing the document', async () => {
    installBrowserStubs();
    const { crepe, root } = await createEditor('# 标题\n\n第一段');
    mockBlockRects(crepe, [100, 200]);
    const before = crepe.getMarkdown();
    const dragHandleItem = createFakeHandle(root, 104);
    const drag = createBlockPointerDrag({
      root,
      getView: () => crepe.editor.action((ctx) => ctx.get(editorViewCtx)),
    });
    drags.push(drag);

    dragHandleItem.dispatchEvent(
      new MouseEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: 110,
        clientY: 110,
      }),
    );
    window.dispatchEvent(
      new MouseEvent('pointermove', {
        bubbles: true,
        cancelable: true,
        clientX: 110,
        clientY: 220,
      }),
    );
    window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));

    expect(root.dataset.blockDragging).toBeUndefined();
    expect(document.querySelector('.block-drag-preview')).toBeNull();
    expect(document.querySelector('.block-drop-indicator')).toBeNull();
    expect(crepe.getMarkdown()).toBe(before);
  });
});
