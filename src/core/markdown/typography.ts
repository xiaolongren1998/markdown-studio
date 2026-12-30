import { parseMarkdownAst } from './adapter';
import { translate } from '../../i18n';
import type { Language } from '../../types/settings';

export type TypographyRuleId =
  | 'cjk-latin-spacing'
  | 'halfwidth-punctuation'
  | 'repeated-punctuation'
  | 'unpaired-quotes'
  | 'spacing-whitespace';

export type TypographySeverity = 'warning' | 'info';

export const TYPOGRAPHY_RULE_ORDER: TypographyRuleId[] = [
  'cjk-latin-spacing',
  'halfwidth-punctuation',
  'repeated-punctuation',
  'unpaired-quotes',
  'spacing-whitespace',
];

export const TYPOGRAPHY_RULE_LABELS: Record<TypographyRuleId, string> = {
  'cjk-latin-spacing': '中英文/数字间缺少空格',
  'halfwidth-punctuation': '中文语境使用半角标点',
  'repeated-punctuation': '重复标点',
  'unpaired-quotes': '引号/括号不配对',
  'spacing-whitespace': '空格混用或行尾空白',
};

export const TYPOGRAPHY_RULE_DESCRIPTIONS: Record<TypographyRuleId, string> = {
  'cjk-latin-spacing': '在中文与英文、数字直接相邻处建议插入空格（如 中文English → 中文 English）。',
  'halfwidth-punctuation': '中文语境中的 , . ; : ? ! 建议改为全角标点（如 你好,世界 → 你好，世界）。',
  'repeated-punctuation': '重复的句号、逗号、顿号等可安全合并；语气性重复感叹号/问号仅提示。',
  'unpaired-quotes': '检查中文引号与括号（含半角括号）是否成对，不配对时仅提示位置。',
  'spacing-whitespace': '可选：提示全角空格与行尾空白，不自动修改（行尾两个空格可能是 Markdown 硬换行）。',
};

export const DEFAULT_TYPOGRAPHY_RULES: Record<TypographyRuleId, boolean> = {
  'cjk-latin-spacing': true,
  'halfwidth-punctuation': true,
  'repeated-punctuation': true,
  'unpaired-quotes': true,
  'spacing-whitespace': false,
};

export const DEFAULT_MAX_TYPOGRAPHY_ISSUES = 1000;

export const TYPOGRAPHY_SEVERITY_LABELS: Record<TypographySeverity, string> = {
  warning: '提醒',
  info: '建议',
};

export function getTypographySeverityLabel(
  severity: TypographySeverity,
  language: Language = 'zh-CN',
): string {
  if (language === 'zh-CN') return TYPOGRAPHY_SEVERITY_LABELS[severity];
  return severity === 'warning'
    ? translate(language, 'typography.severity.warning')
    : translate(language, 'typography.severity.info');
}

export function getTypographyRuleLabel(
  ruleId: TypographyRuleId,
  language: Language = 'zh-CN',
): string {
  if (language === 'zh-CN') return TYPOGRAPHY_RULE_LABELS[ruleId];
  if (ruleId === 'cjk-latin-spacing') {
    return translate(language, 'settings.typography.rule.cjk-latin-spacing.label');
  }
  if (ruleId === 'halfwidth-punctuation') {
    return translate(language, 'settings.typography.rule.halfwidth-punctuation.label');
  }
  if (ruleId === 'repeated-punctuation') {
    return translate(language, 'settings.typography.rule.repeated-punctuation.label');
  }
  if (ruleId === 'unpaired-quotes') {
    return translate(language, 'settings.typography.rule.unpaired-quotes.label');
  }
  return translate(language, 'settings.typography.rule.spacing-whitespace.label');
}

export function getTypographyRuleDescription(
  ruleId: TypographyRuleId,
  language: Language = 'zh-CN',
): string {
  if (language === 'zh-CN') return TYPOGRAPHY_RULE_DESCRIPTIONS[ruleId];
  if (ruleId === 'cjk-latin-spacing') {
    return translate(language, 'settings.typography.rule.cjk-latin-spacing.description');
  }
  if (ruleId === 'halfwidth-punctuation') {
    return translate(language, 'settings.typography.rule.halfwidth-punctuation.description');
  }
  if (ruleId === 'repeated-punctuation') {
    return translate(language, 'settings.typography.rule.repeated-punctuation.description');
  }
  if (ruleId === 'unpaired-quotes') {
    return translate(language, 'settings.typography.rule.unpaired-quotes.description');
  }
  return translate(language, 'settings.typography.rule.spacing-whitespace.description');
}

export interface TypographyIssue {
  id: string;
  ruleId: TypographyRuleId;
  severity: TypographySeverity;
  from: number;
  to: number;
  line: number;
  column: number;
  snippet: string;
  message: string;
  /** Safe automatic replacement; null means hint-only and never auto-fixed. */
  replacement: string | null;
  fixHint: string | null;
}

export interface TypographyFixEdit {
  from: number;
  to: number;
  insert: string;
  ruleId: TypographyRuleId;
  issueId: string;
}

export interface TypographyFixPlan {
  edits: TypographyFixEdit[];
  affectedIssues: number;
  skippedIssueIds: string[];
  fixedText: string;
}

export interface TypographyScanProgress {
  ruleId: TypographyRuleId;
  ruleIndex: number;
  ruleCount: number;
}

export interface TypographyScanOptions {
  rules?: Partial<Record<TypographyRuleId, boolean>>;
  checkCodeBlocks?: boolean;
  maxIssues?: number;
  language?: Language;
  signal?: AbortSignal;
  onProgress?: (progress: TypographyScanProgress) => void;
}

export interface ResolvedTypographyOptions {
  rules: Record<TypographyRuleId, boolean>;
  checkCodeBlocks: boolean;
  maxIssues: number;
  language: Language;
}

export interface TypographyScanResult {
  issues: TypographyIssue[];
  stats: {
    scannedCharacters: number;
    truncated: boolean;
    cancelled: boolean;
  };
}

interface TextExclusion {
  from: number;
  to: number;
}

interface TypographyAstNode {
  type?: string;
  position?: {
    start?: { line?: number; column?: number };
    end?: { line?: number; column?: number };
  };
  children?: TypographyAstNode[];
}

interface RuleScanResult {
  issues: TypographyIssue[];
  cancelled: boolean;
  truncated: boolean;
}

const ALWAYS_EXCLUDED_NODE_TYPES = new Set([
  'yaml',
  'html',
  'math',
  'inlineMath',
  'link',
  'image',
  'linkReference',
  'imageReference',
  'definition',
  'footnoteDefinition',
  'footnoteReference',
]);

const PROTECTED_TOKEN_PATTERNS: RegExp[] = [
  /(?:https?:\/\/|ftp:\/\/|www\.)[^\s<>"'`）】]+/gi,
  /[A-Za-z]:[\\/][^\s<>"'`）】]+/g,
  /(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+/g,
  /(?:\\[A-Za-z0-9_.-]+)+/g,
];

const HALF_TO_FULL_PUNCTUATION: Record<string, string> = {
  ',': '，',
  '.': '。',
  ';': '；',
  ':': '：',
  '?': '？',
  '!': '！',
};

const SAFE_REPEATABLE_PUNCTUATION = new Set(['。', '，', '、', '；', '：']);
const HINT_REPEATABLE_PUNCTUATION = new Set(['！', '？', '!', '?']);
const QUOTE_PAIRS = [
  { open: '“', close: '”', label: '双引号', labelKey: 'typography.quote.double' },
  { open: '‘', close: '’', label: '单引号', labelKey: 'typography.quote.single' },
  { open: '（', close: '）', label: '全角括号', labelKey: 'typography.quote.fullwidth' },
  { open: '(', close: ')', label: '半角括号', labelKey: 'typography.quote.halfwidth' },
] as const;

function isWhitespaceCode(code: number): boolean {
  return (
    (code >= 0x0009 && code <= 0x000d) ||
    code === 0x0020 ||
    code === 0x00a0 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000 ||
    code === 0xfeff
  );
}

function isCjkCode(code: number): boolean {
  return (
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xf900 && code <= 0xfaff)
  );
}

function isAsciiAlnumCode(code: number): boolean {
  return (
    (code >= 0x30 && code <= 0x39) ||
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a)
  );
}

function isInlineFormattingCode(code: number): boolean {
  return code === 42 || code === 95 || code === 126;
}

function hashValue(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function buildLineStarts(text: string): number[] {
  const starts = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) starts.push(index + 1);
  }
  return starts;
}

function lineColumnAtOffset(starts: number[], offset: number): { line: number; column: number } {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle] <= offset) low = middle;
    else high = middle - 1;
  }
  return { line: low + 1, column: offset - starts[low] + 1 };
}

function positionToOffset(
  starts: number[],
  position: { line?: number; column?: number } | undefined,
  textLength: number,
): number | null {
  if (!position?.line) return null;
  const lineIndex = position.line - 1;
  if (lineIndex < 0 || lineIndex >= starts.length) return null;
  const column = Math.max(1, position.column ?? 1);
  return Math.min(starts[lineIndex] + column - 1, textLength);
}

function mergeExclusions(exclusions: TextExclusion[]): TextExclusion[] {
  if (exclusions.length === 0) return [];
  const sorted = [...exclusions].sort((left, right) => left.from - right.from || left.to - right.to);
  const merged: TextExclusion[] = [];
  for (const interval of sorted) {
    const last = merged[merged.length - 1];
    if (last && interval.from <= last.to) {
      last.to = Math.max(last.to, interval.to);
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

function buildTextExclusions(
  markdown: string,
  checkCodeBlocks: boolean,
  starts: number[],
): TextExclusion[] {
  const exclusions: TextExclusion[] = [];
  const addNode = (node: TypographyAstNode) => {
    const from = positionToOffset(starts, node.position?.start, markdown.length);
    const to = positionToOffset(starts, node.position?.end, markdown.length);
    if (from !== null && to !== null && to > from) {
      exclusions.push({ from, to });
    }
  };
  try {
    const tree = parseMarkdownAst(markdown) as unknown as TypographyAstNode;
    const walk = (node: TypographyAstNode) => {
      const type = node.type;
      if (type && ALWAYS_EXCLUDED_NODE_TYPES.has(type)) {
        addNode(node);
        return;
      }
      if (!checkCodeBlocks && (type === 'code' || type === 'inlineCode')) {
        addNode(node);
        return;
      }
      node.children?.forEach(walk);
    };
    walk(tree);
  } catch {
    // Fall through to token-based exclusions when the document cannot be parsed.
  }
  for (const pattern of PROTECTED_TOKEN_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of markdown.matchAll(pattern)) {
      const from = match.index ?? 0;
      if (match[0]) exclusions.push({ from, to: from + match[0].length });
    }
  }
  return mergeExclusions(exclusions);
}

function isExcluded(intervals: TextExclusion[], offset: number): boolean {
  let low = 0;
  let high = intervals.length - 1;
  let candidate = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (intervals[middle].from <= offset) {
      candidate = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return candidate >= 0 && offset < intervals[candidate].to;
}

function buildSnippet(markdown: string, from: number, to: number): string {
  const radius = 12;
  const start = Math.max(0, from - radius);
  const end = Math.min(markdown.length, Math.max(to, from) + radius);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < markdown.length ? '…' : '';
  const raw = markdown.slice(start, end).replace(/\r?\n/g, '↵');
  const clipped = raw.length > 80 ? `${raw.slice(0, 79)}…` : raw;
  return `${prefix}${clipped}${suffix}`;
}

function createIssue(
  markdown: string,
  starts: number[],
  ruleId: TypographyRuleId,
  severity: TypographySeverity,
  from: number,
  to: number,
  message: string,
  replacement: string | null,
  fixHint: string | null,
): TypographyIssue {
  const { line, column } = lineColumnAtOffset(starts, from);
  const seed = `${ruleId}|${from}|${to}|${message}`;
  return {
    id: `${ruleId}:${hashValue(seed)}`,
    ruleId,
    severity,
    from,
    to,
    line,
    column,
    snippet: buildSnippet(markdown, from, to),
    message,
    replacement,
    fixHint,
  };
}

function previousContextIndex(
  markdown: string,
  index: number,
  exclusions: TextExclusion[],
): number {
  const limit = Math.max(0, index - 12);
  for (let cursor = index - 1; cursor >= limit; cursor -= 1) {
    const code = markdown.charCodeAt(cursor);
    if (isWhitespaceCode(code) || isInlineFormattingCode(code)) continue;
    if (isExcluded(exclusions, cursor)) return -1;
    return cursor;
  }
  return -1;
}

function nextContextIndex(
  markdown: string,
  index: number,
  exclusions: TextExclusion[],
): number {
  const limit = Math.min(markdown.length - 1, index + 12);
  for (let cursor = index + 1; cursor <= limit; cursor += 1) {
    const code = markdown.charCodeAt(cursor);
    if (isWhitespaceCode(code) || isInlineFormattingCode(code)) continue;
    if (isExcluded(exclusions, cursor)) return -1;
    return cursor;
  }
  return -1;
}

function scanCjkLatinSpacing(
  markdown: string,
  exclusions: TextExclusion[],
  starts: number[],
  limit: number,
  language: Language,
  signal?: AbortSignal,
): RuleScanResult {
  const issues: TypographyIssue[] = [];
  let cancelled = false;
  let truncated = false;
  for (let index = 0; index + 1 < markdown.length; index += 1) {
    if ((index & 4095) === 0 && signal?.aborted) {
      cancelled = true;
      break;
    }
    const leftCode = markdown.charCodeAt(index);
    const rightCode = markdown.charCodeAt(index + 1);
    const leftCjk = isCjkCode(leftCode);
    const rightCjk = isCjkCode(rightCode);
    const leftAlnum = isAsciiAlnumCode(leftCode);
    const rightAlnum = isAsciiAlnumCode(rightCode);
    if (!((leftCjk && rightAlnum) || (leftAlnum && rightCjk))) continue;
    if (isExcluded(exclusions, index) || isExcluded(exclusions, index + 1)) continue;
    const insertAt = index + 1;
    const leftChar = markdown[index];
    const rightChar = markdown[index + 1];
    issues.push(
      createIssue(
        markdown,
        starts,
        'cjk-latin-spacing',
        'warning',
        insertAt,
        insertAt,
        translate(language, 'typography.issue.cjkSpacing.message', { chars: `${leftChar}${rightChar}` }),
        ' ',
        translate(language, 'typography.issue.cjkSpacing.fixHint'),
      ),
    );
    if (issues.length >= limit) {
      truncated = true;
      break;
    }
  }
  return { issues, cancelled, truncated };
}

function scanHalfwidthPunctuation(
  markdown: string,
  exclusions: TextExclusion[],
  starts: number[],
  limit: number,
  language: Language,
  signal?: AbortSignal,
): RuleScanResult {
  const issues: TypographyIssue[] = [];
  let cancelled = false;
  let truncated = false;
  for (let index = 0; index < markdown.length; index += 1) {
    if ((index & 4095) === 0 && signal?.aborted) {
      cancelled = true;
      break;
    }
    const char = markdown[index];
    if (!(char in HALF_TO_FULL_PUNCTUATION)) continue;
    if (isExcluded(exclusions, index)) continue;

    const prevImmediate = index > 0 ? markdown.charCodeAt(index - 1) : -1;
    const nextImmediate = index + 1 < markdown.length ? markdown.charCodeAt(index + 1) : -1;
    const prevIndex = previousContextIndex(markdown, index, exclusions);
    const nextIndex = nextContextIndex(markdown, index, exclusions);
    const prevCode = prevIndex >= 0 ? markdown.charCodeAt(prevIndex) : -1;
    const nextCode = nextIndex >= 0 ? markdown.charCodeAt(nextIndex) : -1;
    const prevCjk = isCjkCode(prevCode);
    const nextCjk = isCjkCode(nextCode);
    const prevAlnum = isAsciiAlnumCode(prevCode);
    let shouldFlag = false;

    if (char === ',' || char === ';' || char === ':') {
      shouldFlag = prevCjk && (nextCjk || nextIndex === -1);
    } else if (char === '.') {
      if (prevImmediate === 46 || nextImmediate === 46) {
        shouldFlag = false;
      } else if (isAsciiAlnumCode(prevImmediate) || isAsciiAlnumCode(nextImmediate)) {
        shouldFlag = false;
      } else {
        shouldFlag = prevCjk;
      }
    } else if (char === '?' || char === '!') {
      const prevChar = markdown[index - 1];
      const nextChar = markdown[index + 1];
      const inRun =
        (prevChar !== undefined && (prevChar === '!' || prevChar === '?' || prevChar === '！' || prevChar === '？')) ||
        (nextChar !== undefined && (nextChar === '!' || nextChar === '?' || nextChar === '！' || nextChar === '？'));
      if (!inRun) {
        shouldFlag = prevCjk || (nextCjk && !prevAlnum);
      }
    }

    if (!shouldFlag) continue;
    const fullWidth = HALF_TO_FULL_PUNCTUATION[char];
    issues.push(
      createIssue(
        markdown,
        starts,
        'halfwidth-punctuation',
        'warning',
        index,
        index + 1,
        translate(language, 'typography.issue.halfwidth.message', { char, fullWidth }),
        fullWidth,
        translate(language, 'typography.issue.halfwidth.fixHint', { fullWidth }),
      ),
    );
    if (issues.length >= limit) {
      truncated = true;
      break;
    }
  }
  return { issues, cancelled, truncated };
}

function scanRepeatedPunctuation(
  markdown: string,
  exclusions: TextExclusion[],
  starts: number[],
  limit: number,
  language: Language,
  signal?: AbortSignal,
): RuleScanResult {
  const issues: TypographyIssue[] = [];
  let cancelled = false;
  let truncated = false;
  for (let index = 0; index < markdown.length; index += 1) {
    if ((index & 4095) === 0 && signal?.aborted) {
      cancelled = true;
      break;
    }
    const char = markdown[index];
    const safeRepeat = SAFE_REPEATABLE_PUNCTUATION.has(char);
    const hintRepeat = HINT_REPEATABLE_PUNCTUATION.has(char);
    if (!safeRepeat && !hintRepeat) continue;
    if (isExcluded(exclusions, index)) continue;
    let end = index + 1;
    while (end < markdown.length && markdown[end] === char && !isExcluded(exclusions, end)) {
      end += 1;
    }
    const runLength = end - index;
    if (runLength < 2) continue;
    const runText = markdown.slice(index, end);
    issues.push(
      createIssue(
        markdown,
        starts,
        'repeated-punctuation',
        safeRepeat ? 'warning' : 'info',
        index,
        end,
        translate(language, 'typography.issue.repeated.message', { runText }),
        safeRepeat ? char : null,
        safeRepeat
          ? translate(language, 'typography.issue.repeated.safeHint', { char })
          : translate(language, 'typography.issue.repeated.hintOnly'),
      ),
    );
    if (issues.length >= limit) {
      truncated = true;
      break;
    }
    index = end - 1;
  }
  return { issues, cancelled, truncated };
}

function scanUnpairedQuotes(
  markdown: string,
  exclusions: TextExclusion[],
  starts: number[],
  limit: number,
  language: Language,
  signal?: AbortSignal,
): RuleScanResult {
  const issues: TypographyIssue[] = [];
  let cancelled = false;
  let truncated = false;
  const stacks = new Map<string, number[]>();
  const openToPair = new Map<string, (typeof QUOTE_PAIRS)[number]>();
  const closeToPair = new Map<string, (typeof QUOTE_PAIRS)[number]>();
  for (const pair of QUOTE_PAIRS) {
    stacks.set(pair.open, []);
    openToPair.set(pair.open, pair);
    closeToPair.set(pair.close, pair);
  }

  for (let index = 0; index < markdown.length; index += 1) {
    if ((index & 4095) === 0 && signal?.aborted) {
      cancelled = true;
      break;
    }
    const char = markdown[index];
    const opener = openToPair.get(char);
    const closer = closeToPair.get(char);
    if ((!opener && !closer) || isExcluded(exclusions, index)) continue;
    if (opener) {
      stacks.get(opener.open)?.push(index);
    } else if (closer) {
      const stack = stacks.get(closer.open) ?? [];
      if (stack.length === 0) {
        issues.push(
          createIssue(
            markdown,
            starts,
            'unpaired-quotes',
            'warning',
            index,
            index + 1,
            translate(language, 'typography.issue.unpaired.extraClose', {
              open: closer.open,
              close: closer.close,
            }),
            null,
            translate(language, 'typography.issue.unpaired.fixHint', {
              pair: translate(language, closer.labelKey),
            }),
          ),
        );
        if (issues.length >= limit) {
          truncated = true;
          break;
        }
      } else {
        stack.pop();
      }
    }
  }

  if (!cancelled && !truncated) {
    for (const pair of QUOTE_PAIRS) {
      const stack = stacks.get(pair.open) ?? [];
      for (const offset of stack) {
        issues.push(
          createIssue(
            markdown,
            starts,
            'unpaired-quotes',
            'warning',
            offset,
            offset + 1,
            translate(language, 'typography.issue.unpaired.missingClose', {
              open: pair.open,
              close: pair.close,
            }),
            null,
            translate(language, 'typography.issue.unpaired.fixHint', {
              pair: translate(language, pair.labelKey),
            }),
          ),
        );
        if (issues.length >= limit) {
          truncated = true;
          break;
        }
      }
      if (truncated) break;
    }
  }
  return { issues, cancelled, truncated };
}

function scanSpacingWhitespace(
  markdown: string,
  exclusions: TextExclusion[],
  starts: number[],
  limit: number,
  language: Language,
  signal?: AbortSignal,
): RuleScanResult {
  const issues: TypographyIssue[] = [];
  let cancelled = false;
  let truncated = false;

  for (let index = 0; index < markdown.length; index += 1) {
    if ((index & 4095) === 0 && signal?.aborted) {
      cancelled = true;
      break;
    }
    if (markdown.charCodeAt(index) !== 0x3000 || isExcluded(exclusions, index)) continue;
    let end = index + 1;
    while (end < markdown.length && markdown.charCodeAt(end) === 0x3000 && !isExcluded(exclusions, end)) {
      end += 1;
    }
    issues.push(
      createIssue(
        markdown,
        starts,
        'spacing-whitespace',
        'info',
        index,
        end,
        translate(language, 'typography.issue.whitespace.fullWidthMessage', {
          count: end - index,
        }),
        null,
        translate(language, 'typography.issue.whitespace.fullWidthHint'),
      ),
    );
    if (issues.length >= limit) {
      truncated = true;
      break;
    }
    index = end - 1;
  }

  if (!cancelled && !truncated) {
    for (let lineIndex = 0; lineIndex < starts.length; lineIndex += 1) {
      if ((lineIndex & 255) === 0 && signal?.aborted) {
        cancelled = true;
        break;
      }
      const lineStart = starts[lineIndex];
      const nextStart = lineIndex + 1 < starts.length ? starts[lineIndex + 1] : markdown.length;
      let lineEnd = nextStart;
      if (lineEnd > lineStart && markdown.charCodeAt(lineEnd - 1) === 10) lineEnd -= 1;
      if (lineEnd > lineStart && markdown.charCodeAt(lineEnd - 1) === 13) lineEnd -= 1;
      if (lineEnd <= lineStart) continue;
      let lastContent = lineEnd - 1;
      while (
        lastContent >= lineStart &&
        isWhitespaceCode(markdown.charCodeAt(lastContent)) &&
        markdown.charCodeAt(lastContent) !== 0x3000
      ) {
        lastContent -= 1;
      }
      const trailingStart = lastContent + 1;
      const trailingLength = lineEnd - trailingStart;
      if (lastContent < lineStart || trailingLength <= 0) continue;
      if (isExcluded(exclusions, lineStart) && isExcluded(exclusions, trailingStart)) continue;
      issues.push(
        createIssue(
          markdown,
          starts,
          'spacing-whitespace',
          'info',
          trailingStart,
          lineEnd,
          translate(language, 'typography.issue.whitespace.trailingMessage', {
            count: trailingLength,
          }),
          null,
          translate(language, 'typography.issue.whitespace.trailingHint'),
        ),
      );
      if (issues.length >= limit) {
        truncated = true;
        break;
      }
    }
  }

  return { issues, cancelled, truncated };
}

function runTypographyRule(
  ruleId: TypographyRuleId,
  markdown: string,
  exclusions: TextExclusion[],
  starts: number[],
  limit: number,
  language: Language,
  signal?: AbortSignal,
): RuleScanResult {
  switch (ruleId) {
    case 'cjk-latin-spacing':
      return scanCjkLatinSpacing(markdown, exclusions, starts, limit, language, signal);
    case 'halfwidth-punctuation':
      return scanHalfwidthPunctuation(markdown, exclusions, starts, limit, language, signal);
    case 'repeated-punctuation':
      return scanRepeatedPunctuation(markdown, exclusions, starts, limit, language, signal);
    case 'unpaired-quotes':
      return scanUnpairedQuotes(markdown, exclusions, starts, limit, language, signal);
    case 'spacing-whitespace':
      return scanSpacingWhitespace(markdown, exclusions, starts, limit, language, signal);
  }
}

export function resolveTypographyOptions(
  options: TypographyScanOptions = {},
): ResolvedTypographyOptions {
  return {
    rules: { ...DEFAULT_TYPOGRAPHY_RULES, ...(options.rules ?? {}) },
    checkCodeBlocks: options.checkCodeBlocks ?? false,
    maxIssues: Math.max(1, Math.round(options.maxIssues ?? DEFAULT_MAX_TYPOGRAPHY_ISSUES)),
    language: options.language ?? 'zh-CN',
  };
}

const RULE_RANK: Record<TypographyRuleId, number> = {
  'cjk-latin-spacing': 0,
  'halfwidth-punctuation': 1,
  'repeated-punctuation': 2,
  'unpaired-quotes': 3,
  'spacing-whitespace': 4,
};

const SEVERITY_RANK: Record<TypographySeverity, number> = {
  warning: 0,
  info: 1,
};

export function compareTypographyIssues(left: TypographyIssue, right: TypographyIssue): number {
  if (left.from !== right.from) return left.from - right.from;
  if (left.to !== right.to) return left.to - right.to;
  if (SEVERITY_RANK[left.severity] !== SEVERITY_RANK[right.severity]) {
    return SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity];
  }
  if (RULE_RANK[left.ruleId] !== RULE_RANK[right.ruleId]) {
    return RULE_RANK[left.ruleId] - RULE_RANK[right.ruleId];
  }
  if (left.message !== right.message) return left.message < right.message ? -1 : 1;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

function dedupeTypographyIssues(issues: TypographyIssue[]): TypographyIssue[] {
  const seen = new Set<string>();
  const result: TypographyIssue[] = [];
  for (const issue of issues) {
    if (seen.has(issue.id)) continue;
    seen.add(issue.id);
    result.push(issue);
  }
  return result;
}

function finalizeTypographyScan(
  markdown: string,
  issues: TypographyIssue[],
  truncated: boolean,
  cancelled: boolean,
  maxIssues: number,
): TypographyScanResult {
  const sorted = dedupeTypographyIssues([...issues].sort(compareTypographyIssues));
  if (sorted.length > maxIssues) sorted.length = maxIssues;
  return {
    issues: sorted,
    stats: {
      scannedCharacters: markdown.length,
      truncated,
      cancelled,
    },
  };
}

export function analyzeTypography(
  markdown: string,
  options: TypographyScanOptions = {},
): TypographyScanResult {
  const resolved = resolveTypographyOptions(options);
  const starts = buildLineStarts(markdown);
  const exclusions = buildTextExclusions(markdown, resolved.checkCodeBlocks, starts);
  const issues: TypographyIssue[] = [];
  let truncated = false;
  let cancelled = false;

  for (const ruleId of TYPOGRAPHY_RULE_ORDER) {
    if (!resolved.rules[ruleId]) continue;
    if (options.signal?.aborted) {
      cancelled = true;
      break;
    }
    const remaining = resolved.maxIssues - issues.length;
    if (remaining <= 0) {
      truncated = true;
      break;
    }
    options.onProgress?.({
      ruleId,
      ruleIndex: TYPOGRAPHY_RULE_ORDER.indexOf(ruleId),
      ruleCount: TYPOGRAPHY_RULE_ORDER.length,
    });
    const result = runTypographyRule(
      ruleId,
      markdown,
      exclusions,
      starts,
      remaining,
      resolved.language,
      options.signal,
    );
    issues.push(...result.issues);
    if (result.cancelled) {
      cancelled = true;
      break;
    }
    if (result.truncated) {
      truncated = true;
      break;
    }
  }

  return finalizeTypographyScan(markdown, issues, truncated, cancelled, resolved.maxIssues);
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Asynchronous wrapper that yields to the event loop between rule passes and
 * checks the abort signal inside each rule's scan loop. Partial results are
 * returned with `stats.cancelled` set when aborted.
 */
export async function analyzeTypographyAsync(
  markdown: string,
  options: TypographyScanOptions = {},
): Promise<TypographyScanResult> {
  const resolved = resolveTypographyOptions(options);
  const starts = buildLineStarts(markdown);
  const exclusions = buildTextExclusions(markdown, resolved.checkCodeBlocks, starts);
  const issues: TypographyIssue[] = [];
  let truncated = false;
  let cancelled = false;
  const enabledRules = TYPOGRAPHY_RULE_ORDER.filter((ruleId) => resolved.rules[ruleId]);

  for (let index = 0; index < enabledRules.length; index += 1) {
    if (options.signal?.aborted) {
      cancelled = true;
      break;
    }
    const ruleId = enabledRules[index];
    options.onProgress?.({
      ruleId,
      ruleIndex: TYPOGRAPHY_RULE_ORDER.indexOf(ruleId),
      ruleCount: TYPOGRAPHY_RULE_ORDER.length,
    });
    await yieldToMainThread();
    if (options.signal?.aborted) {
      cancelled = true;
      break;
    }
    const remaining = resolved.maxIssues - issues.length;
    if (remaining <= 0) {
      truncated = true;
      break;
    }
    const result = runTypographyRule(
      ruleId,
      markdown,
      exclusions,
      starts,
      remaining,
      resolved.language,
      options.signal,
    );
    issues.push(...result.issues);
    if (result.cancelled) {
      cancelled = true;
      break;
    }
    if (result.truncated) {
      truncated = true;
      break;
    }
  }

  return finalizeTypographyScan(markdown, issues, truncated, cancelled, resolved.maxIssues);
}

export function buildTypographyFixPlan(
  markdown: string,
  issues: TypographyIssue[],
): TypographyFixPlan {
  const sorted = [...issues].sort(compareTypographyIssues);
  const edits: TypographyFixEdit[] = [];
  const skippedIssueIds: string[] = [];
  let lastEditEnd = -1;
  let lastInsertOffset = -1;

  for (const issue of sorted) {
    if (issue.replacement === null) {
      skippedIssueIds.push(issue.id);
      continue;
    }
    if (issue.from < 0 || issue.to > markdown.length || issue.from > issue.to) {
      skippedIssueIds.push(issue.id);
      continue;
    }
    const isZeroLength = issue.from === issue.to;
    if (issue.from < lastEditEnd) {
      skippedIssueIds.push(issue.id);
      continue;
    }
    if (isZeroLength && issue.from === lastInsertOffset) {
      skippedIssueIds.push(issue.id);
      continue;
    }
    edits.push({
      from: issue.from,
      to: issue.to,
      insert: issue.replacement,
      ruleId: issue.ruleId,
      issueId: issue.id,
    });
    lastEditEnd = Math.max(issue.to, issue.from);
    if (isZeroLength) lastInsertOffset = issue.from;
  }

  return {
    edits,
    affectedIssues: edits.length,
    skippedIssueIds,
    fixedText: applyTypographyEdits(markdown, edits),
  };
}

export function applyTypographyEdits(markdown: string, edits: TypographyFixEdit[]): string {
  if (edits.length === 0) return markdown;
  const ordered = [...edits].sort((left, right) => right.from - left.from || right.to - left.to);
  let result = markdown;
  for (const edit of ordered) {
    result = `${result.slice(0, edit.from)}${edit.insert}${result.slice(edit.to)}`;
  }
  return result;
}

export function formatTypographyLocation(
  issue: TypographyIssue,
  language: Language = 'zh-CN',
): string {
  if (language === 'zh-CN') return `第 ${issue.line} 行 · 第 ${issue.column} 列`;
  return translate(language, 'typography.location', { line: issue.line, column: issue.column });
}
