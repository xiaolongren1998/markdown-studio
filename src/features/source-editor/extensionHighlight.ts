import { syntaxTree } from '@codemirror/language';
import { RangeSetBuilder, type EditorState } from '@codemirror/state';
import {
  Decoration,
  ViewPlugin,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from '@codemirror/view';
import {
  normalizeMarkdownExtensions,
  type MarkdownExtensionsConfig,
} from '../../core/markdown/extensions';

const highlightMark = Decoration.mark({ class: 'cm-markdown-highlight' });
const superscriptMark = Decoration.mark({ class: 'cm-markdown-superscript' });
const subscriptMark = Decoration.mark({ class: 'cm-markdown-subscript' });
const definitionTermLine = Decoration.line({ class: 'cm-markdown-deflist-term-line' });
const definitionDescriptionLine = Decoration.line({
  class: 'cm-markdown-deflist-description-line',
});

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

function isWhitespace(char: string | undefined): boolean {
  return char === undefined || /\s/.test(char);
}

function findDelimitedClose(
  text: string,
  start: number,
  delimiter: string,
  extraInvalid = '',
): number {
  for (let index = start; index < text.length - delimiter.length + 1; index += 1) {
    const char = text[index];
    if (char === '\n') return -1;
    if (extraInvalid.includes(char)) return -1;
    if (text.startsWith(delimiter, index)) {
      if (index === start) return -1;
      const prev = text[index - 1];
      if (isWhitespace(prev)) return -1;
      const next = text[index + delimiter.length];
      if (next === delimiter[0]) continue;
      return index;
    }
  }
  return -1;
}

function findHighlightClose(text: string, start: number): number {
  for (let index = start; index < text.length - 1; index += 1) {
    if (text[index] === '\n') return -1;
    if (text[index] === '=' && text[index + 1] === '=') {
      if (text[index - 1] === '=') continue;
      if (isWhitespace(text[index - 1])) return -1;
      if (text[index + 2] === '=') continue;
      return index;
    }
  }
  return -1;
}

function buildDecorations(
  view: EditorView,
  config: MarkdownExtensionsConfig,
): DecorationSet {
  if (
    !config.highlight &&
    !config.superscript &&
    !config.subscript &&
    !config.definitionList
  ) {
    return Decoration.none;
  }

  const state = view.state;
  const doc = state.doc;
  const builder = new RangeSetBuilder<Decoration>();
  const visibleLines = new Set<number>();

  for (const { from, to } of view.visibleRanges) {
    const firstLine = doc.lineAt(from).number;
    const lastLine = doc.lineAt(to).number;
    for (let lineNumber = firstLine; lineNumber <= lastLine; lineNumber += 1) {
      visibleLines.add(lineNumber);
    }
  }

  const sortedLines = Array.from(visibleLines).sort((left, right) => left - right);
  const descriptionLines = new Set<number>();
  const termLines = new Set<number>();

  if (config.definitionList) {
    for (const lineNumber of sortedLines) {
      const line = doc.line(lineNumber);
      if (!/^[ \t]*:[ \t]+\S/.test(line.text)) continue;
      if (isInsideCode(state, line.from)) continue;
      descriptionLines.add(lineNumber);
      if (lineNumber > 1 && visibleLines.has(lineNumber - 1)) {
        const previous = doc.line(lineNumber - 1);
        if (previous.text.trim() && !/^[ \t]*:[ \t]+/.test(previous.text)) {
          termLines.add(lineNumber - 1);
        }
      }
    }
  }

  for (const lineNumber of sortedLines) {
    const line = doc.line(lineNumber);
    const lineInCode = isInsideCode(state, line.from);
    if (config.definitionList && !lineInCode) {
      if (termLines.has(lineNumber)) {
        builder.add(line.from, line.from, definitionTermLine);
      } else if (descriptionLines.has(lineNumber)) {
        builder.add(line.from, line.from, definitionDescriptionLine);
      }
    }
    if (lineInCode) continue;

    const text = line.text;
    let index = 0;
    while (index < text.length) {
      const char = text[index];
      const absolute = line.from + index;

      if (
        config.highlight &&
        char === '=' &&
        text[index + 1] === '=' &&
        text[index - 1] !== '=' &&
        text[index + 2] !== '=' &&
        !isWhitespace(text[index + 2])
      ) {
        const close = findHighlightClose(text, index + 2);
        if (close > index + 2) {
          const matchEnd = close + 2;
          const absoluteEnd = line.from + matchEnd;
          if (
            !hasOddBackslashesBefore(state, absolute) &&
            !isInsideCode(state, absolute) &&
            !isInsideCode(state, absoluteEnd - 1)
          ) {
            builder.add(absolute, absoluteEnd, highlightMark);
            index = matchEnd;
            continue;
          }
        }
      }

      if (
        config.superscript &&
        char === '^' &&
        text[index - 1] !== '^' &&
        text[index + 1] !== '^' &&
        !isWhitespace(text[index + 1])
      ) {
        const close = findDelimitedClose(text, index + 1, '^');
        if (close > index + 1 && text[close + 1] !== '^') {
          const absoluteEnd = line.from + close + 1;
          if (
            !hasOddBackslashesBefore(state, absolute) &&
            !isInsideCode(state, absolute) &&
            !isInsideCode(state, absoluteEnd - 1)
          ) {
            builder.add(absolute, absoluteEnd, superscriptMark);
            index = close + 1;
            continue;
          }
        }
      }

      if (
        config.subscript &&
        char === '~' &&
        text[index - 1] !== '~' &&
        text[index + 1] !== '~' &&
        !isWhitespace(text[index + 1]) &&
        text[index + 1] !== '/'
      ) {
        const close = findDelimitedClose(text, index + 1, '~', '/\\');
        if (close > index + 1 && text[close + 1] !== '~') {
          const absoluteEnd = line.from + close + 1;
          if (
            !hasOddBackslashesBefore(state, absolute) &&
            !isInsideCode(state, absolute) &&
            !isInsideCode(state, absoluteEnd - 1)
          ) {
            builder.add(absolute, absoluteEnd, subscriptMark);
            index = close + 1;
            continue;
          }
        }
      }

      if (config.subscript && char === '~' && text[index + 1] === '~') {
        index += 2;
        continue;
      }

      index += 1;
    }
  }

  return builder.finish();
}

/**
 * Highlights enabled optional Markdown extension syntax in the source editor.
 * Disabled syntaxes stay plain text, and code/escaped content is skipped.
 */
export function createExtensionHighlightPlugin(
  value?: Partial<MarkdownExtensionsConfig> | null,
) {
  const config = normalizeMarkdownExtensions(value);
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildDecorations(view, config);
      }

      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = buildDecorations(update.view, config);
        }
      }
    },
    {
      decorations: (value) => value.decorations,
    },
  );
}
