import { translate } from '../../i18n';
import { useSettingsStore } from '../../stores/settingsStore';
import type { Node as ProseMirrorNode } from '@milkdown/kit/prose/model';
import { NodeSelection, TextSelection } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';

const DRAG_THRESHOLD = 4;
const AUTO_SCROLL_EDGE = 64;
const AUTO_SCROLL_MAX_SPEED = 18;

export interface BlockMovePlan {
  from: number;
  to: number;
  target: number;
  node: ProseMirrorNode;
}

/**
 * Compute a top-level block move. `insertPos` is a boundary between top-level
 * nodes in the original document. Returns null for invalid, nested, or no-op
 * moves so drag code can simply ignore them.
 */
export function planBlockMove(
  doc: ProseMirrorNode,
  from: number,
  insertPos: number,
): BlockMovePlan | null {
  if (!Number.isFinite(from) || !Number.isFinite(insertPos)) return null;
  if (from < 0 || from > doc.content.size) return null;
  if (insertPos < 0 || insertPos > doc.content.size) return null;
  if (doc.resolve(from).depth !== 0 || doc.resolve(insertPos).depth !== 0) return null;

  const node = doc.nodeAt(from);
  if (!node) return null;
  const to = from + node.nodeSize;
  // Dropping before itself or right after itself would not change the document.
  if (insertPos >= from && insertPos <= to) return null;

  const target = insertPos > to ? insertPos - node.nodeSize : insertPos;
  if (target === from) return null;
  return { from, to, target, node };
}

/** Move a top-level block so it starts at `insertPos` in the original document. */
export function moveTopLevelBlock(view: EditorView, from: number, insertPos: number): boolean {
  const plan = planBlockMove(view.state.doc, from, insertPos);
  if (!plan) return false;

  const tr = view.state.tr.delete(plan.from, plan.to).insert(plan.target, plan.node);
  const caret = Math.min(plan.target + 1, tr.doc.content.size);
  tr.setSelection(TextSelection.near(tr.doc.resolve(caret)));
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}

interface TopLevelBlock {
  pos: number;
  node: ProseMirrorNode;
  dom: HTMLElement;
  rect: DOMRect;
}

interface DropTarget {
  insertPos: number;
  top: number;
  left: number;
  width: number;
}

interface ActiveDrag {
  pointerId: number | null;
  view: EditorView;
  block: TopLevelBlock;
  startX: number;
  startY: number;
  pointerX: number;
  pointerY: number;
  dragging: boolean;
  dropTarget: DropTarget | null;
  preview: HTMLElement | null;
  indicator: HTMLElement | null;
  scrollContainer: HTMLElement | null;
  scrollFrame: number | null;
  autoScrollSpeed: number;
}

export interface BlockPointerDragOptions {
  root: HTMLElement;
  getView: () => EditorView | null;
}

export interface BlockPointerDrag {
  destroy: () => void;
}

function collectTopLevelBlocks(view: EditorView): TopLevelBlock[] {
  const blocks: TopLevelBlock[] = [];
  view.state.doc.forEach((node, pos) => {
    const dom = view.nodeDOM(pos);
    if (!(dom instanceof HTMLElement)) return;
    blocks.push({ pos, node, dom, rect: dom.getBoundingClientRect() });
  });
  return blocks;
}

function findBlockAtY(blocks: TopLevelBlock[], y: number): TopLevelBlock | null {
  if (blocks.length === 0) return null;
  let nearest: TopLevelBlock = blocks[0];
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const block of blocks) {
    if (y >= block.rect.top && y <= block.rect.bottom) return block;
    const center = block.rect.top + block.rect.height / 2;
    const distance = Math.abs(y - center);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = block;
    }
  }
  return nearest;
}

function findScrollContainer(root: HTMLElement): HTMLElement | null {
  const workspace = root.closest<HTMLElement>('.editor-workspace');
  if (workspace) return workspace;
  let parent = root.parentElement;
  while (parent) {
    const style = window.getComputedStyle(parent);
    if (/(auto|scroll)/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight) {
      return parent;
    }
    parent = parent.parentElement;
  }
  return null;
}

function selectTopLevelBlock(view: EditorView, pos: number): void {
  const node = view.state.doc.nodeAt(pos);
  if (!node || !NodeSelection.isSelectable(node)) return;
  try {
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
    view.focus();
  } catch {
    // Ignore a stale position if the document changed before the handle click.
  }
}

function createPreview(block: TopLevelBlock): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'milkdown block-drag-preview';
  wrapper.setAttribute('aria-hidden', 'true');

  const surface = document.createElement('div');
  surface.className = 'ProseMirror';
  const clone = block.dom.cloneNode(true) as HTMLElement;
  clone.classList.remove('block-drag-source');
  clone.removeAttribute('contenteditable');
  clone.querySelectorAll('[contenteditable]').forEach((node) => node.removeAttribute('contenteditable'));
  clone.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
  clone.querySelectorAll('script, style').forEach((node) => node.remove());
  surface.appendChild(clone);
  wrapper.appendChild(surface);

  wrapper.style.left = `${block.rect.left}px`;
  wrapper.style.top = `${block.rect.top}px`;
  wrapper.style.width = `${block.rect.width}px`;
  document.body.appendChild(wrapper);
  return wrapper;
}

function createIndicator(): HTMLElement {
  const indicator = document.createElement('div');
  indicator.className = 'block-drop-indicator';
  indicator.style.display = 'none';
  document.body.appendChild(indicator);
  return indicator;
}

export function createBlockPointerDrag({
  root,
  getView,
}: BlockPointerDragOptions): BlockPointerDrag {
  let active: ActiveDrag | null = null;

  const cancelActiveDrag = (restoreFocus: boolean) => {
    if (!active) return;
    const view = active.view;
    cleanupDrag();
    if (restoreFocus) view.focus();
  };

  const cleanupDrag = () => {
    const current = active;
    if (!current) return;
    active = null;

    if (current.scrollFrame !== null) {
      cancelAnimationFrame(current.scrollFrame);
      current.scrollFrame = null;
    }
    current.preview?.remove();
    current.indicator?.remove();
    current.block.dom.classList.remove('block-drag-source');
    delete root.dataset.blockDragging;

    if (current.scrollContainer) {
      current.scrollContainer.removeEventListener('scroll', onScroll);
    }
    window.removeEventListener('pointermove', onPointerMove, true);
    window.removeEventListener('pointerup', onPointerUp, true);
    window.removeEventListener('pointercancel', onPointerCancel, true);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('resize', onViewportChange);
  };

  const onScroll = () => {
    if (!active?.dragging) return;
    updateDrag(active);
  };

  const onViewportChange = () => {
    if (!active?.dragging) return;
    updateDrag(active);
  };

  const onKeyDown = (event: Event) => {
    const keyboardEvent = event as KeyboardEvent;
    if (keyboardEvent.key !== 'Escape') return;
    keyboardEvent.preventDefault();
    keyboardEvent.stopPropagation();
    cancelActiveDrag(true);
  };

  const onPointerMove = (event: Event) => {
    const pointerEvent = event as PointerEvent;
    const current = active;
    if (!current) return;
    if (
      current.pointerId !== null &&
      typeof pointerEvent.pointerId === 'number' &&
      pointerEvent.pointerId !== current.pointerId
    ) {
      return;
    }
    current.pointerX = pointerEvent.clientX;
    current.pointerY = pointerEvent.clientY;

    if (!current.dragging) {
      const distance = Math.hypot(
        current.pointerX - current.startX,
        current.pointerY - current.startY,
      );
      if (distance < DRAG_THRESHOLD) return;
      beginDragging(current);
    }

    pointerEvent.preventDefault();
    updateDrag(current);
  };

  const onPointerUp = (event: Event) => {
    const pointerEvent = event as PointerEvent;
    const current = active;
    if (!current) return;
    if (
      current.pointerId !== null &&
      typeof pointerEvent.pointerId === 'number' &&
      pointerEvent.pointerId !== current.pointerId
    ) {
      return;
    }
    pointerEvent.preventDefault();

    if (!current.dragging) {
      const view = current.view;
      const pos = current.block.pos;
      cleanupDrag();
      selectTopLevelBlock(view, pos);
      return;
    }

    const view = current.view;
    const from = current.block.pos;
    const dropTarget = current.dropTarget;
    cleanupDrag();
    if (!dropTarget || !moveTopLevelBlock(view, from, dropTarget.insertPos)) {
      view.focus();
    }
  };

  const onPointerCancel = () => {
    cancelActiveDrag(false);
  };

  const beginDragging = (current: ActiveDrag) => {
    current.dragging = true;
    root.dataset.blockDragging = 'true';
    current.block.dom.classList.add('block-drag-source');
    current.preview = createPreview(current.block);
    current.indicator = createIndicator();
    current.scrollContainer = findScrollContainer(root);
    current.scrollContainer?.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onViewportChange);
    updateDrag(current);
  };

  const updateDropTarget = (current: ActiveDrag): DropTarget | null => {
    const blocks = collectTopLevelBlocks(current.view);
    if (blocks.length === 0) return null;

    let insertPos = current.view.state.doc.content.size;
    let top = 0;
    let left = current.view.dom.getBoundingClientRect().left;
    let width = current.view.dom.getBoundingClientRect().width;
    let foundBefore = false;

    for (const block of blocks) {
      if (block.pos === current.block.pos) continue;
      const mid = block.rect.top + block.rect.height / 2;
      if (current.pointerY < mid) {
        insertPos = block.pos;
        top = block.rect.top - 3;
        left = block.rect.left;
        width = block.rect.width;
        foundBefore = true;
        break;
      }
    }

    if (!foundBefore) {
      const lastBlock = [...blocks].reverse().find((block) => block.pos !== current.block.pos);
      const lastRect = lastBlock?.rect ?? current.block.rect;
      top = lastRect.bottom + 3;
      if (lastBlock) {
        left = lastRect.left;
        width = lastRect.width;
      }
    }

    if (planBlockMove(current.view.state.doc, current.block.pos, insertPos) === null) {
      return null;
    }
    return { insertPos, top, left, width: Math.max(0, width) };
  };

  const updateAutoScroll = (current: ActiveDrag) => {
    const container = current.scrollContainer;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    let speed = 0;
    if (current.pointerY < rect.top + AUTO_SCROLL_EDGE) {
      const ratio = Math.min(1, (rect.top + AUTO_SCROLL_EDGE - current.pointerY) / AUTO_SCROLL_EDGE);
      speed = -Math.ceil(Math.max(0, ratio) * AUTO_SCROLL_MAX_SPEED);
    } else if (current.pointerY > rect.bottom - AUTO_SCROLL_EDGE) {
      const ratio = Math.min(1, (current.pointerY - (rect.bottom - AUTO_SCROLL_EDGE)) / AUTO_SCROLL_EDGE);
      speed = Math.ceil(Math.max(0, ratio) * AUTO_SCROLL_MAX_SPEED);
    }
    current.autoScrollSpeed = speed;

    if (speed === 0) {
      if (current.scrollFrame !== null) {
        cancelAnimationFrame(current.scrollFrame);
        current.scrollFrame = null;
      }
      return;
    }
    if (current.scrollFrame !== null) return;

    const step = () => {
      if (!active || active !== current) return;
      current.scrollFrame = null;
      if (!current.dragging || current.autoScrollSpeed === 0) return;
      const target = current.scrollContainer;
      if (!target) return;
      const before = target.scrollTop;
      target.scrollTop = before + current.autoScrollSpeed;
      if (target.scrollTop !== before) updateDrag(current);
    };
    current.scrollFrame = requestAnimationFrame(step);
  };

  const updateDrag = (current: ActiveDrag) => {
    if (!current.dragging) return;
    const preview = current.preview;
    if (preview) {
      const grabX = current.startX - current.block.rect.left;
      const grabY = current.startY - current.block.rect.top;
      preview.style.left = `${current.pointerX - grabX}px`;
      preview.style.top = `${current.pointerY - grabY}px`;
    }

    current.dropTarget = updateDropTarget(current);
    const indicator = current.indicator;
    if (indicator && current.dropTarget) {
      indicator.style.display = 'block';
      indicator.style.left = `${current.dropTarget.left}px`;
      indicator.style.top = `${current.dropTarget.top}px`;
      indicator.style.width = `${current.dropTarget.width}px`;
    } else if (indicator) {
      indicator.style.display = 'none';
    }

    updateAutoScroll(current);
  };

  const handlePointerDown = (event: Event) => {
    const pointerEvent = event as PointerEvent;
    if (active) return;
    if (pointerEvent.pointerType === 'mouse' && pointerEvent.button !== 0) return;
    if ((pointerEvent as PointerEvent).isPrimary === false) return;

    const target = event.target;
    if (!(target instanceof Element)) return;
    const item = target.closest<HTMLElement>('.milkdown-block-handle .operation-item');
    if (!item || item.classList.contains('add') || !root.contains(item)) return;

    const view = getView();
    if (!view || !view.editable) return;

    const handle = item.closest<HTMLElement>('.milkdown-block-handle');
    const handleRect = (handle?.getBoundingClientRect().height ? handle : item).getBoundingClientRect();
    const anchorY = handleRect.top + handleRect.height / 2;
    const block = findBlockAtY(collectTopLevelBlocks(view), anchorY);
    if (!block) return;

    event.preventDefault();
    event.stopPropagation();

    active = {
      pointerId: typeof pointerEvent.pointerId === 'number' ? pointerEvent.pointerId : null,
      view,
      block,
      startX: pointerEvent.clientX,
      startY: pointerEvent.clientY,
      pointerX: pointerEvent.clientX,
      pointerY: pointerEvent.clientY,
      dragging: false,
      dropTarget: null,
      preview: null,
      indicator: null,
      scrollContainer: null,
      scrollFrame: null,
      autoScrollSpeed: 0,
    };

    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('pointercancel', onPointerCancel, true);
    window.addEventListener('keydown', onKeyDown, true);
  };

  const handleDragStartCapture = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (!target.closest('.milkdown-block-handle')) return;
    // Crepe uses native HTML5 drag, which Tauri's Windows drop handler blocks.
    // Pointer-based dragging replaces it entirely.
    event.preventDefault();
    event.stopPropagation();
  };

  const handleMouseDownCapture = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const item = target.closest('.milkdown-block-handle .operation-item');
    if (!item || item.classList.contains('add')) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const handleHover = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const item = target.closest<HTMLElement>('.milkdown-block-handle .operation-item');
    if (!item || item.classList.contains('add') || item.title) return;
    item.title = translate(useSettingsStore.getState().language, 'blockDrag.dragTitle');
  };

  root.addEventListener('pointerdown', handlePointerDown, true);
  root.addEventListener('pointerover', handleHover, true);
  root.addEventListener('dragstart', handleDragStartCapture, true);
  root.addEventListener('mousedown', handleMouseDownCapture, true);

  return {
    destroy: () => {
      cleanupDrag();
      root.removeEventListener('pointerdown', handlePointerDown, true);
      root.removeEventListener('pointerover', handleHover, true);
      root.removeEventListener('dragstart', handleDragStartCapture, true);
      root.removeEventListener('mousedown', handleMouseDownCapture, true);
    },
  };
}
