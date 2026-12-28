import { syntaxTree } from '@codemirror/language';
import { RangeSetBuilder, type EditorState } from '@codemirror/state';
import {
  Decoration,
  ViewPlugin,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from '@codemirror/view';

const FOOTNOTE_PATTERN = /\[\^([^\]\n]+)\]/g;
const footnoteMark = Decoration.mark({ class: 'cm-footnote-syntax' });

function isInsideCode(state: EditorState, position: number): boolean {
  const tree = syntaxTree(state);
  for (const side of [-1, 1] as const) {
    for (
      let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(position, side);
      node;
      node = node.parent
    ) {
      if (
        node.name === 'InlineCode' ||
        node.name === 'FencedCode' ||
        node.name === 'CodeBlock' ||
        node.name === 'CodeText'
      ) {
        return true;
      }
    }
  }
  return false;
}

function hasOddBackslashesBefore(state: EditorState, position: number): boolean {
  let count = 0;
  for (let index = position - 1; index >= 0; index -= 1) {
    if (state.doc.sliceString(index, index + 1) !== '\\') break;
    count += 1;
  }
  return count % 2 === 1;
}

function buildDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges) {
    const text = view.state.doc.sliceString(from, to);
    FOOTNOTE_PATTERN.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = FOOTNOTE_PATTERN.exec(text)) !== null) {
      if (!match[1].trim()) continue;
      const start = from + match.index;
      const end = start + match[0].length;
      if (hasOddBackslashesBefore(view.state, start)) continue;
      if (isInsideCode(view.state, start) || isInsideCode(view.state, end - 1)) continue;
      builder.add(start, end, footnoteMark);
    }
  }
  return builder.finish();
}

/**
 * Marks GFM footnote references and definitions in the Markdown source editor
 * so they stand out from regular link syntax. Code spans, fenced code and
 * escaped brackets are skipped.
 */
export function createFootnoteHighlightPlugin() {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildDecorations(view);
      }

      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = buildDecorations(update.view);
        }
      }
    },
    {
      decorations: (value) => value.decorations,
    },
  );
}
