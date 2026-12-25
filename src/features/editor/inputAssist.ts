export interface PunctuationPair {
  open: string;
  close: string;
  label: string;
  smartQuote?: boolean;
}

export const PUNCTUATION_PAIRS: readonly PunctuationPair[] = [
  { open: '（', close: '）', label: '全角括号' },
  { open: '“', close: '”', label: '双引号', smartQuote: true },
  { open: '‘', close: '’', label: '单引号', smartQuote: true },
  { open: '「', close: '」', label: '直角引号', smartQuote: true },
  { open: '『', close: '』', label: '双直角引号', smartQuote: true },
  { open: '【', close: '】', label: '方头括号' },
  { open: '《', close: '》', label: '书名号' },
  { open: '(', close: ')', label: '半角括号' },
];

const PAIR_BY_OPEN = new Map<string, PunctuationPair>(
  PUNCTUATION_PAIRS.map((pair) => [pair.open, pair]),
);
const PAIR_BY_CLOSE = new Map<string, PunctuationPair>(
  PUNCTUATION_PAIRS.map((pair) => [pair.close, pair]),
);

export function getPunctuationPairByOpen(char: string): PunctuationPair | null {
  return PAIR_BY_OPEN.get(char) ?? null;
}

export function getPunctuationPairByClose(char: string): PunctuationPair | null {
  return PAIR_BY_CLOSE.get(char) ?? null;
}

export interface PunctuationInputOptions {
  autoPairPunctuation: boolean;
  wrapSelectionWithPair: boolean;
}

export type PunctuationInputPlan =
  | { kind: 'pair'; open: string; close: string }
  | { kind: 'wrap'; open: string; close: string }
  | { kind: 'convertToClose'; insert: string }
  | { kind: 'skip'; count: number };

export interface PlanPunctuationInputParams {
  char: string;
  hasSelection: boolean;
  before: string;
  after: string;
  options: PunctuationInputOptions;
}

function unmatchedOpenCount(before: string, pair: PunctuationPair): number {
  let depth = 0;
  for (const char of before) {
    if (char === pair.open) depth += 1;
    else if (char === pair.close && depth > 0) depth -= 1;
  }
  return depth;
}

function lastChar(text: string): string {
  return text.length > 0 ? text[text.length - 1] : '';
}

function isWhitespaceChar(char: string): boolean {
  return char === '' || /\s/.test(char);
}

/**
 * Decide how a single typed punctuation character should be handled.
 * Returns null when the editor's default text insertion should proceed.
 */
export function planPunctuationInput({
  char,
  hasSelection,
  before,
  after,
  options,
}: PlanPunctuationInputParams): PunctuationInputPlan | null {
  if (!options.autoPairPunctuation) return null;

  const openPair = PAIR_BY_OPEN.get(char);
  if (openPair) {
    if (hasSelection) {
      return options.wrapSelectionWithPair
        ? { kind: 'wrap', open: openPair.open, close: openPair.close }
        : null;
    }
    if (openPair.smartQuote) {
      if (after.startsWith(openPair.close)) {
        return { kind: 'skip', count: openPair.close.length };
      }
      if (!isWhitespaceChar(lastChar(before)) && unmatchedOpenCount(before, openPair) > 0) {
        return { kind: 'convertToClose', insert: openPair.close };
      }
    }
    return { kind: 'pair', open: openPair.open, close: openPair.close };
  }

  const closePair = PAIR_BY_CLOSE.get(char);
  if (closePair && !hasSelection && after.startsWith(char)) {
    return { kind: 'skip', count: char.length };
  }
  return null;
}

export interface PairDeletionPlan {
  open: string;
  close: string;
}

/**
 * Backspace/Delete between an auto-paired opener and closer removes both.
 */
export function planPairDeletion(before: string, after: string): PairDeletionPlan | null {
  if (!before || !after) return null;
  const pair = PAIR_BY_OPEN.get(lastChar(before));
  if (pair && pair.close === after[0]) {
    return { open: pair.open, close: pair.close };
  }
  return null;
}

/**
 * Text before the caret within the current paragraph, bounded to avoid
 * scanning the entire document on every punctuation keypress.
 */
export function getParagraphBeforeContext(text: string, position: number, maxLength = 4000): string {
  const start = Math.max(0, position - maxLength);
  const slice = text.slice(start, position);
  const blankBreak = slice.lastIndexOf('\n\n');
  if (blankBreak >= 0) return slice.slice(blankBreak + 2);
  const crlfBreak = slice.lastIndexOf('\r\n\r\n');
  if (crlfBreak >= 0) return slice.slice(crlfBreak + 4);
  return slice;
}

function lineBoundsAt(text: string, position: number): { start: number; end: number } {
  const clamped = Math.max(0, Math.min(position, text.length));
  const previousNewline = clamped > 0 ? text.lastIndexOf('\n', clamped - 1) : -1;
  const start = previousNewline + 1;
  const nextNewline = text.indexOf('\n', clamped);
  const end = nextNewline === -1 ? text.length : nextNewline;
  return { start, end };
}

function lineContainsInlineMath(line: string, relativePosition: number): boolean {
  const delimiters: number[] = [];
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '\\') {
      index += 1;
      continue;
    }
    if (char === '$') delimiters.push(index);
  }
  let openStart = -1;
  for (const delimiter of delimiters) {
    if (openStart === -1) {
      openStart = delimiter;
    } else {
      if (relativePosition > openStart && relativePosition <= delimiter) return true;
      openStart = -1;
    }
  }
  return false;
}

/**
 * Collect approximate math ranges (fenced $$ blocks across the document and
 * inline $...$ spans within a line) for highlighting exclusions.
 */
export function findMathRanges(text: string): Array<{ from: number; to: number }> {
  const ranges: Array<{ from: number; to: number }> = [];
  if (!text) return ranges;
  let blockStart = -1;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\\') {
      index += 1;
      continue;
    }
    if (text[index] === '$' && text[index + 1] === '$') {
      if (blockStart === -1) {
        blockStart = index;
      } else {
        ranges.push({ from: blockStart, to: index + 2 });
        blockStart = -1;
      }
      index += 1;
    }
  }
  if (blockStart !== -1) {
    ranges.push({ from: blockStart, to: text.length });
  }
  const insideBlock = (position: number) =>
    ranges.some((range) => position >= range.from && position < range.to);

  let lineStart = 0;
  while (lineStart <= text.length) {
    let lineEnd = text.indexOf('\n', lineStart);
    if (lineEnd === -1) lineEnd = text.length;
    const line = text.slice(lineStart, lineEnd);
    const delimiters: number[] = [];
    for (let index = 0; index < line.length; index += 1) {
      const char = line[index];
      if (char === '\\') {
        index += 1;
        continue;
      }
      if (char !== '$') continue;
      if (line[index + 1] === '$' || (index > 0 && line[index - 1] === '$')) continue;
      const position = lineStart + index;
      if (insideBlock(position)) continue;
      delimiters.push(index);
    }
    for (let index = 0; index + 1 < delimiters.length; index += 2) {
      const from = lineStart + delimiters[index];
      const to = lineStart + delimiters[index + 1] + 1;
      if (!insideBlock(from)) ranges.push({ from, to });
    }
    if (lineEnd === text.length) break;
    lineStart = lineEnd + 1;
  }
  return ranges.sort((a, b) => a.from - b.from || a.to - b.to);
}

/**
 * Approximate math protection for the source editor: fenced $$ blocks and
 * inline $...$ spans on the current line.
 */
export function isInsideMathRange(text: string, from: number, to: number): boolean {
  const position = Math.max(0, Math.min(from, text.length));
  const { start, end } = lineBoundsAt(text, position);
  const line = text.slice(start, end);
  if (lineContainsInlineMath(line, position - start)) return true;
  if (to > position && to <= end && lineContainsInlineMath(line, to - start)) return true;

  let blockStart = -1;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\\') {
      index += 1;
      continue;
    }
    if (text[index] === '$' && text[index + 1] === '$') {
      if (blockStart === -1) {
        blockStart = index;
      } else {
        if (from >= blockStart && to <= index + 2) return true;
        blockStart = -1;
      }
      index += 1;
    }
  }
  return blockStart !== -1 && from >= blockStart;
}

const PROTECTED_SOURCE_NODE_NAMES = new Set([
  'CodeBlock',
  'FencedCode',
  'CodeText',
  'CodeInfo',
  'InlineCode',
  'HTMLBlock',
  'HTMLTag',
  'CommentBlock',
  'Comment',
  'ProcessingInstructionBlock',
  'ProcessingInstruction',
  'URL',
  'Link',
  'Image',
  'Autolink',
  'LinkReference',
  'ImageReference',
  'LinkTitle',
  'LinkLabel',
  'LinkMark',
]);

export function isProtectedSourceSyntaxNode(name: string): boolean {
  return PROTECTED_SOURCE_NODE_NAMES.has(name);
}
