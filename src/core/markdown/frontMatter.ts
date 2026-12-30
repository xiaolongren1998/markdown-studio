import { translate, type TranslationKey } from '../../i18n';
import type { Language } from '../../types/settings';

export type FrontMatterValueType = 'string' | 'number' | 'boolean' | 'date' | 'list';
export type FrontMatterFieldValue = string | boolean | string[];

export type FrontMatterComplexReason =
  | 'comment'
  | 'anchor'
  | 'block-scalar'
  | 'nested'
  | 'unsupported';

export const FRONT_MATTER_COMPLEX_REASON_LABELS: Record<FrontMatterComplexReason, string> = {
  comment: '注释',
  anchor: '锚点/引用/标签',
  'block-scalar': '多行字符串',
  nested: '嵌套结构',
  unsupported: '不支持的 YAML 结构',
};

const FRONT_MATTER_COMPLEX_REASON_KEYS: Record<FrontMatterComplexReason, TranslationKey> = {
  comment: 'frontMatter.reason.comment',
  anchor: 'frontMatter.reason.anchor',
  'block-scalar': 'frontMatter.reason.block-scalar',
  nested: 'frontMatter.reason.nested',
  unsupported: 'frontMatter.reason.unsupported',
};

export function getFrontMatterComplexReasonLabel(
  reason: FrontMatterComplexReason,
  language: Language = 'zh-CN',
): string {
  if (language === 'zh-CN') return FRONT_MATTER_COMPLEX_REASON_LABELS[reason];
  return translate(language, FRONT_MATTER_COMPLEX_REASON_KEYS[reason]);
}

export interface FrontMatterEntry {
  key: string;
  keyRaw: string;
  type: FrontMatterValueType;
  value: FrontMatterFieldValue;
  /** Raw source lines of this entry (without line endings). */
  rawLines: string[];
  /** 0-based start line inside the YAML content. */
  startLine: number;
  /** Whitespace between the colon and the inline value. */
  separator: string;
  quote: '"' | "'" | null;
  listStyle: 'flow' | 'block' | null;
  listIndent: string;
}

export interface FrontMatterValidationResult {
  valid: boolean;
  error: string | null;
  line: number | null;
}

export interface FrontMatterAnalysis {
  raw: string;
  entries: FrontMatterEntry[];
  editable: boolean;
  complexReasons: FrontMatterComplexReason[];
  valid: boolean;
  error: string | null;
}

export interface FrontMatterMutationSuccess {
  ok: true;
  raw: string;
  analysis: FrontMatterAnalysis;
}

export interface FrontMatterMutationFailure {
  ok: false;
  error: string;
}

export type FrontMatterMutationResult = FrontMatterMutationSuccess | FrontMatterMutationFailure;

export interface FrontMatterRegion {
  startOffset: number;
  /** Start offset of the YAML content (right after the opening fence line). */
  contentStart: number;
  /** Offset of the closing fence line start. */
  contentEnd: number;
  /** Offset right after the closing fence token (before its line ending). */
  endOffset: number;
  /** Offset of the document body after the closing fence line. */
  bodyStart: number;
  eol: '\n' | '\r\n';
  /** YAML content exactly as remark-frontmatter exposes it on the yaml node. */
  raw: string;
  body: string;
}

export interface FrontMatterDocumentParts {
  region: FrontMatterRegion | null;
  analysis: FrontMatterAnalysis | null;
  body: string;
}

const NUMBER_PATTERN = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

function normalizeLineEndings(raw: string): string {
  return raw.replace(/\r\n?/g, '\n');
}

function splitLines(raw: string): string[] {
  const normalized = normalizeLineEndings(raw);
  return normalized === '' ? [] : normalized.split('\n');
}

function eolLengthAt(text: string, index: number): number {
  if (text.startsWith('\r\n', index)) return 2;
  const ch = text[index];
  return ch === '\n' || ch === '\r' ? 1 : 0;
}

/**
 * Locates a leading YAML Front Matter block (`---\n...\n---`) in a Markdown
 * document. Returns null when the document does not start with a closed block.
 */
export function parseFrontMatterRegion(markdown: string): FrontMatterRegion | null {
  const openMatch = /^(\uFEFF)?---(\r\n|\n)/.exec(markdown);
  if (!openMatch) return null;
  const startOffset = openMatch[1] ? 1 : 0;
  const eol = openMatch[2] as '\n' | '\r\n';
  const contentStart = openMatch[0].length;
  let lineStart = contentStart;
  let closeLineStart = -1;
  let closeLineEnd = -1;

  while (lineStart <= markdown.length) {
    let lineEnd = lineStart;
    while (
      lineEnd < markdown.length &&
      markdown[lineEnd] !== '\n' &&
      markdown[lineEnd] !== '\r'
    ) {
      lineEnd += 1;
    }
    const lineText = markdown.slice(lineStart, lineEnd);
    if (/^---[ \t]*$/.test(lineText)) {
      closeLineStart = lineStart;
      closeLineEnd = lineEnd;
      break;
    }
    const nextEol = eolLengthAt(markdown, lineEnd);
    if (nextEol === 0) break;
    lineStart = lineEnd + nextEol;
  }

  if (closeLineStart < 0 || closeLineEnd < 0) return null;

  const data = markdown.slice(contentStart, closeLineStart);
  // Mirrors mdast-util-frontmatter: strip one leading and one trailing EOL.
  const raw = data.replace(/^(\r\n|\n|\r)|(\r\n|\n|\r)$/g, '');
  const closeEol = eolLengthAt(markdown, closeLineEnd);
  const bodyStart = closeLineEnd + closeEol;
  return {
    startOffset,
    contentStart,
    contentEnd: closeLineStart,
    endOffset: closeLineEnd,
    bodyStart,
    eol,
    raw,
    body: markdown.slice(bodyStart),
  };
}

export function splitFrontMatterDocument(markdown: string): FrontMatterDocumentParts {
  const region = parseFrontMatterRegion(markdown);
  if (!region) {
    return { region: null, analysis: null, body: markdown };
  }
  return {
    region,
    analysis: analyzeFrontMatter(region.raw),
    body: region.body,
  };
}

/**
 * Rewrites the Front Matter block of a Markdown document, keeping all bytes
 * outside the block untouched. Returns null when the document has no block.
 */
export function replaceFrontMatterContentInMarkdown(
  markdown: string,
  nextRaw: string,
): string | null {
  const region = parseFrontMatterRegion(markdown);
  if (!region) return null;
  const normalized = normalizeLineEndings(nextRaw);
  const inner =
    normalized === ''
      ? region.contentEnd > region.contentStart
        ? region.eol
        : ''
      : normalized.split('\n').join(region.eol) + region.eol;
  return markdown.slice(0, region.contentStart) + inner + markdown.slice(region.contentEnd);
}

/**
 * Inserts an empty Front Matter block at the top of the document. Existing
 * Front Matter is left untouched.
 */
export function insertEmptyFrontMatter(markdown: string): { markdown: string; changed: boolean } {
  if (parseFrontMatterRegion(markdown)) {
    return { markdown, changed: false };
  }
  const eol: '\n' | '\r\n' = markdown.includes('\r\n') ? '\r\n' : '\n';
  const body = markdown.replace(/^(?:\r\n|\n|\r)+/, '');
  const block = `---${eol}${eol}---${eol}`;
  return {
    markdown: body === '' ? block : `${block}${eol}${body}`,
    changed: true,
  };
}

function leadingWhitespace(text: string): string {
  return /^[ \t]*/.exec(text)?.[0] ?? '';
}

function scanQuoted(text: string, start: number): number {
  const quote = text[start];
  for (let index = start + 1; index < text.length; index += 1) {
    const ch = text[index];
    if (quote === '"') {
      if (ch === '\\') {
        index += 1;
        continue;
      }
      if (ch === '"') return index;
    } else if (ch === "'") {
      if (ch === "'") {
        if (text[index + 1] === "'") {
          index += 1;
          continue;
        }
        return index;
      }
    }
  }
  return -1;
}

function scanBalanced(text: string, start: number): number {
  const opener = text[start];
  if (opener !== '[' && opener !== '{') return -1;
  const stack: string[] = [opener === '[' ? ']' : '}'];
  for (let index = start + 1; index < text.length; index += 1) {
    const ch = text[index];
    if (ch === '"' || ch === "'") {
      const end = scanQuoted(text, index);
      if (end < 0) return -1;
      index = end;
      continue;
    }
    if (ch === '[') {
      stack.push(']');
      continue;
    }
    if (ch === '{') {
      stack.push('}');
      continue;
    }
    if (ch === ']' || ch === '}') {
      if (stack[stack.length - 1] !== ch) return -1;
      stack.pop();
      if (stack.length === 0) return index;
    }
  }
  return -1;
}

function findUnquotedCommentIndex(line: string): number {
  let quote: '"' | "'" | null = null;
  for (let index = 0; index < line.length; index += 1) {
    const ch = line[index];
    if (quote === '"') {
      if (ch === '\\') {
        index += 1;
        continue;
      }
      if (ch === '"') quote = null;
      continue;
    }
    if (quote === "'") {
      if (ch === "'") {
        if (line[index + 1] === "'") {
          index += 1;
          continue;
        }
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '#' && (index === 0 || /\s/.test(line[index - 1] ?? ''))) {
      return index;
    }
  }
  return -1;
}

function stripComment(line: string): string {
  const index = findUnquotedCommentIndex(line);
  return index >= 0 ? line.slice(0, index) : line;
}

function stripQuotedSegments(line: string): string {
  let result = '';
  for (let index = 0; index < line.length; index += 1) {
    const ch = line[index];
    if (ch === '"' || ch === "'") {
      const end = scanQuoted(line, index);
      if (end > index) {
        result += ' '.repeat(end - index + 1);
        index = end;
        continue;
      }
    }
    result += ch;
  }
  return result;
}

function unquoteDouble(text: string): string {
  return text
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

function unquoteSingle(text: string): string {
  return text.replace(/''/g, "'");
}

function parseQuotedToken(token: string): { value: string; quote: '"' | "'" } | null {
  if (token.startsWith('"')) {
    const end = scanQuoted(token, 0);
    if (end < 0) return null;
    return { value: unquoteDouble(token.slice(1, end)), quote: '"' };
  }
  if (token.startsWith("'")) {
    const end = scanQuoted(token, 0);
    if (end < 0) return null;
    return { value: unquoteSingle(token.slice(1, end)), quote: "'" };
  }
  return null;
}

function findUnquotedColonSpace(text: string): boolean {
  let quote: '"' | "'" | null = null;
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index];
    if (quote === '"') {
      if (ch === '\\') {
        index += 1;
        continue;
      }
      if (ch === '"') quote = null;
      continue;
    }
    if (quote === "'") {
      if (ch === "'") {
        if (text[index + 1] === "'") {
          index += 1;
          continue;
        }
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ':' && index + 1 < text.length && /\s/.test(text[index + 1])) {
      return true;
    }
  }
  return false;
}

interface KeyValueSplit {
  keyText: string;
  keyRaw: string;
  rawValue: string;
  separator: string;
}

function findKeyColon(text: string): number {
  let quote: '"' | "'" | null = null;
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index];
    if (quote === '"') {
      if (ch === '\\') {
        index += 1;
        continue;
      }
      if (ch === '"') quote = null;
      continue;
    }
    if (quote === "'") {
      if (ch === "'") {
        if (text[index + 1] === "'") {
          index += 1;
          continue;
        }
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ':' && (index + 1 >= text.length || /\s/.test(text[index + 1]))) {
      return index;
    }
  }
  return -1;
}

function splitKeyValueLine(line: string): KeyValueSplit | null {
  const colonIndex = findKeyColon(line);
  if (colonIndex < 0) return null;
  const keyRaw = line.slice(0, colonIndex).trim();
  if (keyRaw === '') return null;

  let keyText: string;
  if (keyRaw.startsWith('"') || keyRaw.startsWith("'")) {
    const parsed = parseQuotedToken(keyRaw);
    if (!parsed) return null;
    keyText = parsed.value;
  } else {
    if (/^[-?:,[\]{}#&*!|>'"%@`]/.test(keyRaw)) return null;
    keyText = keyRaw;
  }
  if (keyText.trim() === '' || keyText.includes('\n')) return null;

  const after = line.slice(colonIndex + 1);
  const separator = leadingWhitespace(after);
  return {
    keyText,
    keyRaw,
    separator,
    rawValue: after.trim(),
  };
}

function validateInlineValue(
  rawValue: string,
  lineNumber: number,
): { error: string | null; kind: 'empty' | 'block-scalar' | 'inline' } {
  const value = rawValue.trim();
  if (value === '') return { error: null, kind: 'empty' };
  if (/^[|>][+-]?\d*$/.test(value)) return { error: null, kind: 'block-scalar' };

  if (value.startsWith('[') || value.startsWith('{')) {
    const end = scanBalanced(value, 0);
    if (end < 0) {
      return { error: `第 ${lineNumber} 行括号或引号未闭合`, kind: 'inline' };
    }
    const rest = value.slice(end + 1).trim();
    if (rest !== '' && !rest.startsWith('#')) {
      return { error: `第 ${lineNumber} 行存在多余内容`, kind: 'inline' };
    }
    return { error: null, kind: 'inline' };
  }

  if (value.startsWith('"') || value.startsWith("'")) {
    const end = scanQuoted(value, 0);
    if (end < 0) {
      return { error: `第 ${lineNumber} 行引号未闭合`, kind: 'inline' };
    }
    const rest = value.slice(end + 1).trim();
    if (rest !== '' && !rest.startsWith('#')) {
      return { error: `第 ${lineNumber} 行引号后存在多余内容`, kind: 'inline' };
    }
    return { error: null, kind: 'inline' };
  }

  const commentless = stripComment(value).trimEnd();
  if (/^[@`%]/.test(commentless)) {
    return { error: `第 ${lineNumber} 行使用了 YAML 保留字符`, kind: 'inline' };
  }
  if (findUnquotedColonSpace(commentless)) {
    return { error: `第 ${lineNumber} 行值包含未加引号的“: ”`, kind: 'inline' };
  }
  return { error: null, kind: 'inline' };
}

/**
 * Lightweight YAML syntax validation for Front Matter content. It catches the
 * errors users commonly introduce while editing (missing colon, unclosed
 * quotes/brackets, duplicate keys, stray indentation) without trying to be a
 * full YAML parser.
 */
export function validateFrontMatterYaml(raw: string): FrontMatterValidationResult {
  const normalized = normalizeLineEndings(raw);
  if (normalized.trim() === '') return { valid: true, error: null, line: null };
  const lines = normalized.split('\n');
  const keys = new Map<string, number>();
  let expectsIndented = false;
  let blockScalar = false;

  for (let index = 0; index < lines.length; index += 1) {
    const lineNumber = index + 1;
    const line = lines[index];
    if (line.trim() === '') continue;

    const indent = leadingWhitespace(line);
    const trimmed = line.trim();

    if (indent.length > 0 && !blockScalar) {
      if (indent.includes('\t')) {
        return {
          valid: false,
          error: `第 ${lineNumber} 行使用了 Tab 缩进，YAML 仅支持空格缩进`,
          line: lineNumber,
        };
      }
      if (!expectsIndented) {
        return {
          valid: false,
          error: `第 ${lineNumber} 行存在多余的缩进内容`,
          line: lineNumber,
        };
      }
      if (trimmed.startsWith('#')) continue;

      const listMatch = /^-(\s+.*)?$/.exec(trimmed);
      if (listMatch) {
        const item = (listMatch[1] ?? '').trim();
        if (item === '' || item.startsWith('- ')) continue;
        const nestedKey = splitKeyValueLine(item);
        if (nestedKey) {
          const nestedValidation = validateInlineValue(nestedKey.rawValue, lineNumber);
          if (nestedValidation.error) {
            return { valid: false, error: nestedValidation.error, line: lineNumber };
          }
          continue;
        }
        const itemValidation = validateInlineValue(item, lineNumber);
        if (
          itemValidation.error &&
          !/未加引号的“: ”/.test(itemValidation.error)
        ) {
          return { valid: false, error: itemValidation.error, line: lineNumber };
        }
        continue;
      }

      const nestedKey = splitKeyValueLine(trimmed);
      if (nestedKey) {
        const nestedValidation = validateInlineValue(nestedKey.rawValue, lineNumber);
        if (nestedValidation.error) {
          return { valid: false, error: nestedValidation.error, line: lineNumber };
        }
        continue;
      }
      return {
        valid: false,
        error: `第 ${lineNumber} 行存在无法识别的缩进内容`,
        line: lineNumber,
      };
    }

    if (blockScalar) {
      if (indent.length === 0) {
        blockScalar = false;
      } else {
        continue;
      }
    }

    if (trimmed.startsWith('#')) continue;

    if (indent.length > 0) continue;

    if (trimmed.startsWith('-')) {
      return {
        valid: false,
        error: `第 ${lineNumber} 行顶层必须是键值映射`,
        line: lineNumber,
      };
    }

    const split = splitKeyValueLine(line);
    if (!split) {
      return {
        valid: false,
        error: `第 ${lineNumber} 行缺少有效的键值分隔“:”`,
        line: lineNumber,
      };
    }
    if (keys.has(split.keyText)) {
      return {
        valid: false,
        error: `第 ${lineNumber} 行键名“${split.keyText}”重复（第 ${keys.get(split.keyText)} 行已定义）`,
        line: lineNumber,
      };
    }
    keys.set(split.keyText, lineNumber);

    const validation = validateInlineValue(split.rawValue, lineNumber);
    if (validation.error) {
      return { valid: false, error: validation.error, line: lineNumber };
    }
    if (validation.kind === 'block-scalar') {
      blockScalar = true;
      expectsIndented = false;
      continue;
    }
    expectsIndented =
      validation.kind === 'empty' ||
      (validation.kind === 'inline' &&
        /^(?:[&!][^\s]+(?:\s+[&!][^\s]+)?)$/.test(split.rawValue.trim()));
  }

  return { valid: true, error: null, line: null };
}

function addReason(reasons: FrontMatterComplexReason[], reason: FrontMatterComplexReason): void {
  if (!reasons.includes(reason)) reasons.push(reason);
}

function detectComplexReasons(lines: string[]): FrontMatterComplexReason[] {
  const reasons: FrontMatterComplexReason[] = [];
  let blockScalar = false;

  for (const line of lines) {
    if (line.trim() === '') continue;
    const indent = leadingWhitespace(line);
    const trimmed = line.trim();

    if (blockScalar) {
      if (indent.length === 0) {
        blockScalar = false;
      } else {
        continue;
      }
    }

    if (findUnquotedCommentIndex(line) >= 0) {
      addReason(reasons, 'comment');
    }
    if (trimmed.startsWith('#')) continue;

    const withoutQuotes = stripQuotedSegments(stripComment(line));
    if (/(^|[\s,[{])[&*!][A-Za-z0-9_!-]/.test(withoutQuotes)) {
      addReason(reasons, 'anchor');
    }
    if (/(^|\s)<<\s*:/.test(withoutQuotes)) {
      addReason(reasons, 'unsupported');
    }

    if (indent.length === 0) {
      const split = splitKeyValueLine(line);
      if (!split) continue;
      const value = split.rawValue;
      const commentlessValue = stripComment(value).trim();
      if (/^[|>][+-]?\d*$/.test(commentlessValue)) {
        addReason(reasons, 'block-scalar');
        blockScalar = true;
        continue;
      }
      if (commentlessValue.startsWith('{')) {
        addReason(reasons, 'nested');
        continue;
      }
      if (commentlessValue.startsWith('[')) {
        const commentless = commentlessValue;
        const inner = commentless.slice(1, -1);
        if (stripQuotedSegments(inner).includes('{') || stripQuotedSegments(inner).includes('[')) {
          addReason(reasons, 'nested');
        } else if (findUnquotedColonSpace(stripQuotedSegments(inner))) {
          addReason(reasons, 'nested');
        }
      }
      continue;
    }

    // Indented lines.
    const listMatch = /^[-]\s*(.*)$/.exec(trimmed);
    if (listMatch) {
      const item = listMatch[1].trim();
      if (item === '') continue;
      if (item.startsWith('{') || item.startsWith('[') || item.startsWith('- ')) {
        addReason(reasons, 'nested');
        continue;
      }
      const nestedSplit = splitKeyValueLine(item);
      if (nestedSplit) {
        addReason(reasons, 'nested');
        continue;
      }
      continue;
    }
    if (splitKeyValueLine(trimmed)) {
      addReason(reasons, 'nested');
      continue;
    }
    if (trimmed.startsWith('#')) continue;
    addReason(reasons, 'unsupported');
  }

  return reasons;
}

function splitFlowItems(inner: string): string[] {
  const items: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let depth = 0;

  for (let index = 0; index < inner.length; index += 1) {
    const ch = inner[index];
    if (quote === '"') {
      if (ch === '\\') {
        current += ch + (inner[index + 1] ?? '');
        index += 1;
        continue;
      }
      if (ch === '"') quote = null;
      current += ch;
      continue;
    }
    if (quote === "'") {
      if (ch === "'") {
        if (inner[index + 1] === "'") {
          current += "''";
          index += 1;
          continue;
        }
        quote = null;
      }
      current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '[' || ch === '{') {
      depth += 1;
      current += ch;
      continue;
    }
    if (ch === ']' || ch === '}') {
      depth -= 1;
      current += ch;
      continue;
    }
    if (ch === ',' && depth === 0) {
      items.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  items.push(current);

  const result: string[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const token = items[index].trim();
    if (token === '' && index === items.length - 1 && result.length >= 0 && items.length > 1) {
      continue;
    }
    if (token === '' && items.length === 1) continue;
    result.push(parseListScalarToken(token));
  }
  return result;
}

function parseListScalarToken(token: string): string {
  const trimmed = token.trim();
  if (trimmed === '') return '';
  const quoted = parseQuotedToken(trimmed);
  if (quoted) return quoted.value;
  return stripComment(trimmed).trim();
}

function inferScalar(token: string): {
  value: string;
  type: FrontMatterValueType;
  quote: '"' | "'" | null;
} {
  const trimmed = token.trim();
  if (trimmed === '') return { value: '', type: 'string', quote: null };
  if (trimmed.startsWith('"') || trimmed.startsWith("'")) {
    const parsed = parseQuotedToken(trimmed);
    if (parsed) return { value: parsed.value, type: 'string', quote: parsed.quote };
  }
  if (trimmed === 'true' || trimmed === 'false') {
    return { value: trimmed, type: 'boolean', quote: null };
  }
  if (NUMBER_PATTERN.test(trimmed)) {
    return { value: trimmed, type: 'number', quote: null };
  }
  if (DATE_PATTERN.test(trimmed)) {
    return { value: trimmed, type: 'date', quote: null };
  }
  return { value: stripComment(trimmed).trim(), type: 'string', quote: null };
}

function parseEntries(lines: string[]): FrontMatterEntry[] {
  const entries: FrontMatterEntry[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (line.trim() === '') {
      index += 1;
      continue;
    }
    if (leadingWhitespace(line).length > 0) {
      index += 1;
      continue;
    }
    const split = splitKeyValueLine(line);
    if (!split) {
      index += 1;
      continue;
    }

    const startLine = index;
    const rawLines: string[] = [line];
    index += 1;
    while (index < lines.length) {
      const next = lines[index];
      if (next.trim() === '') break;
      if (leadingWhitespace(next).length === 0) break;
      rawLines.push(next);
      index += 1;
    }

    const rawValue = split.rawValue;
    const base = {
      key: split.keyText,
      keyRaw: split.keyRaw,
      rawLines,
      startLine,
      separator: split.separator,
    };

    if (rawValue === '') {
      const continuations = rawLines.slice(1);
      if (continuations.length > 0) {
        const listIndent = leadingWhitespace(continuations[0]);
        const items: string[] = [];
        for (const continuation of continuations) {
          const itemMatch = /^[-]\s*(.*)$/.exec(continuation.trim());
          items.push(itemMatch ? parseListScalarToken(itemMatch[1]) : '');
        }
        entries.push({
          ...base,
          type: 'list',
          value: items,
          quote: null,
          listStyle: 'block',
          listIndent,
        });
      } else {
        entries.push({
          ...base,
          type: 'string',
          value: '',
          quote: null,
          listStyle: null,
          listIndent: '',
        });
      }
      continue;
    }

    if (rawValue.startsWith('[')) {
      const inner = rawValue.slice(1, rawValue.lastIndexOf(']'));
      entries.push({
        ...base,
        type: 'list',
        value: splitFlowItems(inner),
        quote: null,
        listStyle: 'flow',
        listIndent: '',
      });
      continue;
    }

    const inferred = inferScalar(rawValue);
    if (inferred.type === 'boolean') {
      entries.push({
        ...base,
        type: 'boolean',
        value: inferred.value === 'true',
        quote: null,
        listStyle: null,
        listIndent: '',
      });
    } else {
      entries.push({
        ...base,
        type: inferred.type,
        value: inferred.value,
        quote: inferred.quote,
        listStyle: null,
        listIndent: '',
      });
    }
  }

  return entries;
}

export function analyzeFrontMatter(raw: string): FrontMatterAnalysis {
  const normalized = normalizeLineEndings(raw);
  const lines = splitLines(normalized);
  const validation = validateFrontMatterYaml(normalized);
  const complexReasons = detectComplexReasons(lines);

  if (!validation.valid) {
    return {
      raw,
      entries: [],
      editable: false,
      complexReasons,
      valid: false,
      error: validation.error,
    };
  }

  const editable = complexReasons.length === 0;
  return {
    raw,
    entries: editable ? parseEntries(lines) : [],
    editable,
    complexReasons,
    valid: true,
    error: null,
  };
}

function needsQuoting(text: string): boolean {
  if (text === '') return true;
  if (text !== text.trim()) return true;
  if (/[\r\n]/.test(text)) return true;
  if (/^[-?:,[\]{}#&*!|>'"%@`]/.test(text)) return true;
  if (text.startsWith('- ') || text.startsWith('? ')) return true;
  if (text.includes(': ') || text.endsWith(':')) return true;
  if (/\s#/.test(text)) return true;
  return false;
}

function quoteDouble(text: string): string {
  return `"${text
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')}"`;
}

function quoteSingle(text: string): string {
  return `'${text.replace(/'/g, "''")}'`;
}

function formatScalar(text: string, entry: FrontMatterEntry | null): string {
  if (entry?.type === 'number' && NUMBER_PATTERN.test(text)) {
    return text;
  }
  if (entry?.type === 'date' && DATE_PATTERN.test(text)) {
    return text;
  }
  if (entry?.quote === '"') return quoteDouble(text);
  if (entry?.quote === "'") return quoteSingle(text);
  if (text === '') return '';
  if (needsQuoting(text)) return quoteDouble(text);
  return text;
}

function formatListItem(text: string, flow = false): string {
  if (text === '') return '""';
  if (needsQuoting(text) || (flow && /[,[\]{}]/.test(text))) return quoteDouble(text);
  return text;
}

function isValidKeyText(key: string): boolean {
  if (key.trim() === '' || key !== key.trim()) return false;
  if (/[:#\n\r]/.test(key)) return false;
  if (/^[-?:,[\]{}&*!|>'"%@`]/.test(key)) return false;
  return true;
}

function formatEntryLines(
  entry: FrontMatterEntry,
  value: FrontMatterFieldValue,
): string[] {
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return [`${entry.keyRaw}: []`];
    }
    if (entry.listStyle === 'block') {
      const indent = entry.listIndent || '  ';
      return [
        `${entry.keyRaw}:${entry.separator.trim() === '' ? '' : entry.separator}`,
        ...value.map((item) => `${indent}- ${formatListItem(item)}`),
      ];
    }
    return [`${entry.keyRaw}: [${value.map((item) => formatListItem(item, true)).join(', ')}]`];
  }
  if (typeof value === 'boolean') {
    return [`${entry.keyRaw}: ${value ? 'true' : 'false'}`];
  }
  const formatted = formatScalar(value, entry);
  return [`${entry.keyRaw}:${formatted === '' ? '' : `${entry.separator || ' '}${formatted}`}`];
}

function buildMutationResult(raw: string): FrontMatterMutationSuccess {
  return { ok: true, raw, analysis: analyzeFrontMatter(raw) };
}

function joinLines(lines: string[]): string {
  if (lines.length === 0) return '';
  if (lines.every((line) => line.trim() === '')) return '';
  return lines.join('\n');
}

export function updateFrontMatterEntry(
  raw: string,
  key: string,
  value: FrontMatterFieldValue,
): FrontMatterMutationResult {
  const analysis = analyzeFrontMatter(raw);
  if (!analysis.valid) {
    return { ok: false, error: analysis.error ?? 'YAML 语法无效' };
  }
  if (!analysis.editable) {
    return {
      ok: false,
      error: '当前 Front Matter 包含复杂结构，请使用原始 YAML 编辑',
    };
  }
  const entry = analysis.entries.find((candidate) => candidate.key === key);
  if (!entry) return { ok: false, error: `未找到字段“${key}”` };

  const lines = splitLines(raw);
  const nextLines = formatEntryLines(entry, value);
  lines.splice(entry.startLine, entry.rawLines.length, ...nextLines);
  return buildMutationResult(joinLines(lines));
}

export function renameFrontMatterEntry(
  raw: string,
  key: string,
  nextKey: string,
): FrontMatterMutationResult {
  const analysis = analyzeFrontMatter(raw);
  if (!analysis.valid) {
    return { ok: false, error: analysis.error ?? 'YAML 语法无效' };
  }
  if (!analysis.editable) {
    return {
      ok: false,
      error: '当前 Front Matter 包含复杂结构，请使用原始 YAML 编辑',
    };
  }
  const entry = analysis.entries.find((candidate) => candidate.key === key);
  if (!entry) return { ok: false, error: `未找到字段“${key}”` };
  const trimmed = nextKey.trim();
  if (!isValidKeyText(trimmed)) {
    return { ok: false, error: '键名无效：不能为空，且不能包含“:”“#”或以保留符号开头' };
  }
  if (trimmed === key) return buildMutationResult(raw);
  if (analysis.entries.some((candidate) => candidate.key === trimmed)) {
    return { ok: false, error: `键名“${trimmed}”已存在` };
  }

  const lines = splitLines(raw);
  const nextLines = entry.rawLines.slice();
  nextLines[0] = `${trimmed}${nextLines[0].slice(entry.keyRaw.length)}`;
  lines.splice(entry.startLine, entry.rawLines.length, ...nextLines);
  return buildMutationResult(joinLines(lines));
}

export function removeFrontMatterEntry(raw: string, key: string): FrontMatterMutationResult {
  const analysis = analyzeFrontMatter(raw);
  if (!analysis.valid) {
    return { ok: false, error: analysis.error ?? 'YAML 语法无效' };
  }
  if (!analysis.editable) {
    return {
      ok: false,
      error: '当前 Front Matter 包含复杂结构，请使用原始 YAML 编辑',
    };
  }
  const entry = analysis.entries.find((candidate) => candidate.key === key);
  if (!entry) return { ok: false, error: `未找到字段“${key}”` };

  const lines = splitLines(raw);
  lines.splice(entry.startLine, entry.rawLines.length);
  return buildMutationResult(joinLines(lines));
}

export function addFrontMatterEntry(
  raw: string,
  key: string,
  value: FrontMatterFieldValue = '',
): FrontMatterMutationResult {
  const trimmed = key.trim();
  if (!isValidKeyText(trimmed)) {
    return { ok: false, error: '键名无效：不能为空，且不能包含“:”“#”或以保留符号开头' };
  }
  const analysis = analyzeFrontMatter(raw);
  if (!analysis.valid) {
    return { ok: false, error: analysis.error ?? 'YAML 语法无效' };
  }
  if (!analysis.editable) {
    return {
      ok: false,
      error: '当前 Front Matter 包含复杂结构，请使用原始 YAML 编辑',
    };
  }
  if (analysis.entries.some((entry) => entry.key === trimmed)) {
    return { ok: false, error: `键名“${trimmed}”已存在` };
  }

  const stub: FrontMatterEntry = {
    key: trimmed,
    keyRaw: trimmed,
    type: typeof value === 'string' ? 'string' : Array.isArray(value) ? 'list' : 'boolean',
    value,
    rawLines: [],
    startLine: 0,
    separator: ' ',
    quote: typeof value === 'string' && value === '' ? '"' : null,
    listStyle: null,
    listIndent: '',
  };
  const newLines = formatEntryLines(stub, value);
  const lines = splitLines(raw);
  if (analysis.entries.length === 0) {
    const kept = lines.filter((line) => line.trim() !== '');
    return buildMutationResult(joinLines([...kept, ...newLines]));
  }
  const lastEntry = analysis.entries[analysis.entries.length - 1];
  const insertAt = lastEntry.startLine + lastEntry.rawLines.length;
  lines.splice(insertAt, 0, ...newLines);
  return buildMutationResult(joinLines(lines));
}

export function replaceFrontMatterRaw(
  raw: string,
  nextRaw: string,
): FrontMatterMutationResult {
  const normalized = normalizeLineEndings(nextRaw);
  const validation = validateFrontMatterYaml(normalized);
  if (!validation.valid) {
    return { ok: false, error: validation.error ?? 'YAML 语法无效' };
  }
  void raw;
  return buildMutationResult(normalized);
}

export function suggestFrontMatterKey(
  analysis: FrontMatterAnalysis | null,
  base = 'new_field',
): string {
  if (!analysis || analysis.entries.length === 0) return base;
  const existing = new Set(analysis.entries.map((entry) => entry.key));
  if (!existing.has(base)) return base;
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${base}_${index}`;
    if (!existing.has(candidate)) return candidate;
  }
  return `${base}_${Date.now()}`;
}

export function hasFrontMatter(markdown: string): boolean {
  return parseFrontMatterRegion(markdown) !== null;
}
