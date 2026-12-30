import { translate } from '../../i18n';
import type { Language } from '../../types/settings';

export type ParagraphFocusMode = 'off' | 'highlight' | 'dim';
export type ParagraphFocusDimLevel = 'low' | 'medium' | 'high';

export const PARAGRAPH_FOCUS_MODE_ORDER: ParagraphFocusMode[] = ['off', 'highlight', 'dim'];

export const PARAGRAPH_FOCUS_MODE_LABELS: Record<ParagraphFocusMode, string> = {
  off: '关闭',
  highlight: '仅高亮当前段',
  dim: '高亮当前段并弱化其余段落',
};

export const PARAGRAPH_FOCUS_DIM_LEVELS: ParagraphFocusDimLevel[] = ['low', 'medium', 'high'];

export const PARAGRAPH_FOCUS_DIM_LEVEL_LABELS: Record<ParagraphFocusDimLevel, string> = {
  low: '轻度（80%）',
  medium: '中度（65%）',
  high: '较强（50%）',
};

export const PARAGRAPH_FOCUS_DIM_OPACITY: Record<ParagraphFocusDimLevel, number> = {
  low: 0.8,
  medium: 0.65,
  high: 0.5,
};

export function getParagraphFocusModeLabel(
  mode: ParagraphFocusMode,
  language: Language = 'zh-CN',
): string {
  if (mode === 'highlight') return translate(language, 'settings.focus.mode.highlight');
  if (mode === 'dim') return translate(language, 'settings.focus.mode.dim');
  return translate(language, 'settings.focus.mode.off');
}

export function getParagraphFocusDimLevelLabel(
  level: ParagraphFocusDimLevel,
  language: Language = 'zh-CN',
): string {
  if (level === 'low') return translate(language, 'settings.focus.dim.low');
  if (level === 'medium') return translate(language, 'settings.focus.dim.medium');
  return translate(language, 'settings.focus.dim.high');
}

export function isParagraphFocusMode(value: unknown): value is ParagraphFocusMode {
  return value === 'off' || value === 'highlight' || value === 'dim';
}

export function isParagraphFocusDimLevel(value: unknown): value is ParagraphFocusDimLevel {
  return value === 'low' || value === 'medium' || value === 'high';
}

export interface TextRange {
  from: number;
  to: number;
}

const SENTENCE_TERMINATORS = new Set(['。', '！', '？', '；', '!', '?', ';', '…']);
const SENTENCE_CLOSERS = new Set([
  '”',
  '’',
  '」',
  '』',
  '）',
  ')',
  '】',
  '》',
  '}',
  ']',
  '"',
  "'",
]);

function isWhitespace(char: string | undefined): boolean {
  return char !== undefined && /\s/.test(char);
}

function isCjk(char: string | undefined): boolean {
  return char !== undefined && /[\u3400-\u9fff]/.test(char);
}

function isSentenceTerminatorAt(text: string, index: number): boolean {
  const char = text[index];
  if (SENTENCE_TERMINATORS.has(char)) return true;
  if (char === '.') {
    const next = text[index + 1];
    if (next === undefined) return true;
    if (isWhitespace(next)) return true;
    if (isCjk(next)) return true;
    if (SENTENCE_CLOSERS.has(next)) return true;
    return false;
  }
  return false;
}

function pushTrimmedRange(ranges: TextRange[], text: string, rawFrom: number, rawTo: number): void {
  let from = rawFrom;
  let to = rawTo;
  while (from < to && isWhitespace(text[from])) from += 1;
  while (to > from && isWhitespace(text[to - 1])) to -= 1;
  if (to > from) ranges.push({ from, to });
}

/**
 * Split plain text into sentence ranges. Chinese and English sentence
 * terminators (。！？；.!?;…) end a sentence; a period only ends a sentence
 * when followed by whitespace, CJK text, a closing quote/bracket, or the end
 * of the text, so decimals and file names such as `1.5` / `file.ts` stay
 * intact. Closing quotes/brackets immediately after terminators belong to the
 * ending sentence; runs like `？！` / `……` stay together. Newlines always end
 * a sentence, and leading/trailing whitespace is excluded from ranges.
 */
export function findSentenceRanges(text: string): TextRange[] {
  const ranges: TextRange[] = [];
  if (!text) return ranges;
  let sentenceStart = 0;
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char === '\n' || char === '\r') {
      pushTrimmedRange(ranges, text, sentenceStart, index);
      sentenceStart = index + 1;
      index += 1;
      continue;
    }
    if (isSentenceTerminatorAt(text, index)) {
      let end = index + 1;
      while (end < text.length) {
        const nextChar = text[end];
        if (nextChar === '\n' || nextChar === '\r') break;
        if (isSentenceTerminatorAt(text, end) || SENTENCE_CLOSERS.has(nextChar)) {
          end += 1;
          continue;
        }
        break;
      }
      pushTrimmedRange(ranges, text, sentenceStart, end);
      sentenceStart = end;
      index = end;
      continue;
    }
    index += 1;
  }
  if (sentenceStart < text.length) {
    pushTrimmedRange(ranges, text, sentenceStart, text.length);
  }
  return ranges;
}

/**
 * Find the sentence containing `position`. A position exactly at a sentence
 * boundary is biased toward the sentence on the left, so a caret right after a
 * terminator keeps highlighting the sentence that was just typed.
 */
export function findSentenceAt(text: string, position: number): TextRange | null {
  if (!text) return null;
  const clamped = Math.max(0, Math.min(position, text.length));
  const ranges = findSentenceRanges(text);
  let previous: TextRange | null = null;
  for (const range of ranges) {
    if (clamped < range.from) {
      return previous ?? range;
    }
    if (clamped <= range.to) {
      return range;
    }
    previous = range;
  }
  return previous;
}

/**
 * Subtract exclusion ranges from a base range and return the remaining
 * non-overlapping segments in ascending order.
 */
export function subtractRanges(base: TextRange, exclusions: TextRange[]): TextRange[] {
  if (base.to <= base.from) return [];
  const relevant = exclusions
    .filter((range) => range.to > range.from && range.to > base.from && range.from < base.to)
    .sort((a, b) => a.from - b.from || a.to - b.to);
  const result: TextRange[] = [];
  let cursor = base.from;
  for (const exclusion of relevant) {
    const from = Math.max(base.from, exclusion.from);
    const to = Math.min(base.to, exclusion.to);
    if (to <= cursor) continue;
    if (from > cursor) {
      result.push({ from: cursor, to: Math.min(from, base.to) });
    }
    cursor = Math.max(cursor, to);
    if (cursor >= base.to) break;
  }
  if (cursor < base.to) {
    result.push({ from: cursor, to: base.to });
  }
  return result;
}
