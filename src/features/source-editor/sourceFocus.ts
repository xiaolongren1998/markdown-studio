import { StateEffect, type EditorState, type Range } from '@codemirror/state';
import {
  Decoration,
  ViewPlugin,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import {
  findSentenceAt,
  subtractRanges,
  type ParagraphFocusMode,
  type TextRange,
} from '../../core/markdown/focus';
import { findMathRanges, isProtectedSourceSyntaxNode } from '../editor/inputAssist';

export interface SourceFocusConfig {
  mode: ParagraphFocusMode;
  sentenceHighlight: boolean;
}

export const refreshSourceFocusEffect = StateEffect.define<null>();

const SOURCE_FOCUS_BLOCK_NAMES = new Set([
  'Paragraph',
  'ATXHeading1',
  'ATXHeading2',
  'ATXHeading3',
  'ATXHeading4',
  'ATXHeading5',
  'ATXHeading6',
  'SetextHeading1',
  'SetextHeading2',
  'FencedCode',
  'CodeBlock',
  'HTMLBlock',
  'HorizontalRule',
  'Table',
  'TableRow',
  'TableCell',
]);

const PROTECTED_SENTENCE_BLOCK_NAMES = new Set([
  'FencedCode',
  'CodeBlock',
  'HTMLBlock',
  'HorizontalRule',
]);

interface SourceFocusBlock {
  from: number;
  to: number;
  kind: string;
  protectedBlock: boolean;
}

function resolveFocusNode(tree: ReturnType<typeof syntaxTree>, position: number, side: -1 | 1) {
  const start = tree.resolveInner(position, side);
  let current: typeof start | null = start;
  while (current) {
    if (SOURCE_FOCUS_BLOCK_NAMES.has(current.name)) return current;
    current = current.parent;
  }
  return null;
}

function findSourceFocusBlock(state: EditorState, position: number): SourceFocusBlock {
  const doc = state.doc;
  const clamped = Math.max(0, Math.min(position, doc.length));
  const line = doc.lineAt(clamped);
  if (line.text.trim().length === 0) {
    return { from: line.from, to: line.to, kind: '', protectedBlock: false };
  }
  const tree = syntaxTree(state);
  const resolved =
    resolveFocusNode(tree, clamped, 1) ?? resolveFocusNode(tree, clamped, -1);
  if (!resolved || clamped < resolved.from || clamped > resolved.to) {
    return { from: line.from, to: line.to, kind: '', protectedBlock: false };
  }
  return {
    from: resolved.from,
    to: resolved.to,
    kind: resolved.name,
    protectedBlock: PROTECTED_SENTENCE_BLOCK_NAMES.has(resolved.name),
  };
}

function collectSourceSentenceExclusions(
  state: EditorState,
  blockFrom: number,
  blockTo: number,
  blockText: string,
): TextRange[] {
  const exclusions: TextRange[] = [];
  syntaxTree(state).iterate({
    from: blockFrom,
    to: blockTo,
    enter(node) {
      if (isProtectedSourceSyntaxNode(node.name)) {
        exclusions.push({ from: node.from, to: node.to });
        return false;
      }
      return undefined;
    },
  });
  for (const range of findMathRanges(blockText)) {
    exclusions.push({ from: blockFrom + range.from, to: blockFrom + range.to });
  }
  return exclusions;
}

export function buildSourceFocusDecorations(
  state: EditorState,
  config: SourceFocusConfig,
): DecorationSet {
  if (config.mode === 'off') return Decoration.none;
  const doc = state.doc;
  const head = state.selection.main.head;
  const block = findSourceFocusBlock(state, head);
  const decorations: Range<Decoration>[] = [];

  const startLine = doc.lineAt(block.from).number;
  const blockEnd = block.to > block.from ? block.to - 1 : block.to;
  const endLine = doc.lineAt(Math.max(0, Math.min(blockEnd, doc.length))).number;
  for (let lineNumber = startLine; lineNumber <= endLine; lineNumber += 1) {
    const line = doc.line(lineNumber);
    decorations.push(
      Decoration.line({ class: 'cm-focus-current-line' }).range(line.from),
    );
  }

  if (config.sentenceHighlight && !block.protectedBlock && block.to > block.from) {
    const blockText = doc.sliceString(block.from, block.to);
    const localPos = Math.max(0, Math.min(head - block.from, blockText.length));
    const sentence = findSentenceAt(blockText, localPos);
    if (sentence) {
      const base = { from: block.from + sentence.from, to: block.from + sentence.to };
      const exclusions = collectSourceSentenceExclusions(state, block.from, block.to, blockText);
      for (const segment of subtractRanges(base, exclusions)) {
        if (segment.to > segment.from) {
          decorations.push(
            Decoration.mark({ class: 'cm-focus-sentence' }).range(segment.from, segment.to),
          );
        }
      }
    }
  }

  return Decoration.set(decorations, true);
}

export function createSourceFocusPlugin(getConfig: () => SourceFocusConfig) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildSourceFocusDecorations(view.state, getConfig());
      }

      update(update: ViewUpdate) {
        const config = getConfig();
        if (config.mode === 'off') {
          if (this.decorations !== Decoration.none) {
            this.decorations = Decoration.none;
          }
          return;
        }
        const refreshed = update.transactions.some((transaction) =>
          transaction.effects.some((effect) => effect.is(refreshSourceFocusEffect)),
        );
        if (update.docChanged || update.selectionSet || refreshed) {
          this.decorations = buildSourceFocusDecorations(update.state, config);
        }
      }
    },
    {
      decorations: (plugin) => plugin.decorations,
    },
  );
}
