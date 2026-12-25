import type { Node as ProseMirrorNode } from '@milkdown/kit/prose/model';
import type { EditorState } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import {
  findSentenceAt,
  type ParagraphFocusMode,
} from '../../core/markdown/focus';

export interface WysiwygFocusConfig {
  mode: ParagraphFocusMode;
  sentenceHighlight: boolean;
}

function isProtectedBlockNode(node: ProseMirrorNode): boolean {
  return node.type.spec.code === true || /code|math|html/i.test(node.type.name);
}

function isProtectedMarkName(name: string): boolean {
  return /code|math|link/i.test(name);
}

interface TextblockMapping {
  text: string;
  positions: number[];
  allowed: boolean[];
}

function buildTextblockMapping(
  blockNode: ProseMirrorNode,
  blockPos: number,
): TextblockMapping {
  const contentStart = blockPos + 1;
  let text = '';
  const positions: number[] = [];
  const allowed: boolean[] = [];
  blockNode.forEach((child, offset) => {
    const childPos = contentStart + offset;
    if (child.isText) {
      const value = child.text ?? '';
      const protectedByMark = child.marks.some((mark) => isProtectedMarkName(mark.type.name));
      for (let index = 0; index < value.length; index += 1) {
        text += value[index];
        positions.push(childPos + index);
        allowed.push(!protectedByMark);
      }
      return;
    }
    text += '\uFFFC';
    positions.push(childPos);
    allowed.push(false);
  });
  return { text, positions, allowed };
}

function findTopLevelChildAt(
  doc: ProseMirrorNode,
  position: number,
): { node: ProseMirrorNode; pos: number } | null {
  let childPos = 0;
  for (let index = 0; index < doc.childCount; index += 1) {
    const child = doc.child(index);
    const childEnd = childPos + child.nodeSize;
    if (position >= childPos && position <= childEnd) {
      return { node: child, pos: childPos };
    }
    childPos = childEnd;
  }
  return null;
}

function buildSentenceDecorations(
  blockNode: ProseMirrorNode,
  blockPos: number,
  selectionFrom: number,
): Decoration[] {
  const mapping = buildTextblockMapping(blockNode, blockPos);
  if (!mapping.text) return [];
  const localPos = Math.max(
    0,
    Math.min(selectionFrom - (blockPos + 1), mapping.text.length),
  );
  const sentence = findSentenceAt(mapping.text, localPos);
  if (!sentence) return [];

  const decorations: Decoration[] = [];
  let runStart = -1;
  let runEnd = -1;
  let lastDocPos = -2;
  const flush = () => {
    if (runStart >= 0 && runEnd > runStart) {
      decorations.push(Decoration.inline(runStart, runEnd, { class: 'focus-sentence' }));
    }
    runStart = -1;
    runEnd = -1;
    lastDocPos = -2;
  };
  for (let index = sentence.from; index < sentence.to; index += 1) {
    if (!mapping.allowed[index]) {
      flush();
      continue;
    }
    const docPos = mapping.positions[index];
    if (runStart >= 0 && docPos === lastDocPos + 1) {
      runEnd = docPos + 1;
      lastDocPos = docPos;
    } else {
      flush();
      runStart = docPos;
      runEnd = docPos + 1;
      lastDocPos = docPos;
    }
  }
  flush();
  return decorations;
}

export function buildWysiwygFocusDecorations(
  state: EditorState,
  config: WysiwygFocusConfig,
): DecorationSet {
  if (config.mode === 'off') return DecorationSet.empty;
  const { doc, selection } = state;
  const $from = selection.$from;
  const decorations: Decoration[] = [];

  let blockNode: ProseMirrorNode | null = null;
  let blockPos = -1;
  let blockDepth = -1;
  if ($from.depth >= 1) {
    for (let depth = $from.depth; depth >= 1; depth -= 1) {
      const node = $from.node(depth);
      if (node.isTextblock) {
        blockNode = node;
        blockPos = $from.before(depth);
        blockDepth = depth;
        break;
      }
    }
  }

  if (!blockNode || blockDepth < 1) {
    const top = findTopLevelChildAt(doc, selection.from);
    if (top) {
      decorations.push(
        Decoration.node(top.pos, top.pos + top.node.nodeSize, {
          class: 'focus-path focus-current-block',
        }),
      );
    }
    return DecorationSet.create(doc, decorations);
  }

  const topNode = $from.node(1);
  const topPos = $from.before(1);
  const topClasses = ['focus-path'];
  if (blockDepth === 1) topClasses.push('focus-current-block');
  decorations.push(
    Decoration.node(topPos, topPos + topNode.nodeSize, {
      class: topClasses.join(' '),
    }),
  );

  if (blockDepth > 1) {
    const blockEnd = blockPos + $from.node(blockDepth).nodeSize;
    decorations.push(
      Decoration.node(blockPos, blockEnd, { class: 'focus-current-block' }),
    );
  }

  if (config.mode === 'dim') {
    for (let parentDepth = 1; parentDepth < blockDepth; parentDepth += 1) {
      const parent = $from.node(parentDepth);
      const parentPos = $from.before(parentDepth);
      const pathIndex = $from.index(parentDepth);
      parent.forEach((child, offset, index) => {
        if (index === pathIndex) return;
        const childFrom = parentPos + 1 + offset;
        decorations.push(
          Decoration.node(childFrom, childFrom + child.nodeSize, {
            class: 'focus-dim-node',
          }),
        );
      });
    }
  }

  if (config.sentenceHighlight && blockNode && !isProtectedBlockNode(blockNode)) {
    decorations.push(...buildSentenceDecorations(blockNode, blockPos, selection.from));
  }

  decorations.sort((a, b) => a.from - b.from || a.to - b.to);
  return DecorationSet.create(doc, decorations);
}
