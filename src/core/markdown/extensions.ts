import type { Root } from 'mdast';
import { translate, type TranslationKey } from '../../i18n';
import type { Language } from '../../types/settings';

export type MarkdownExtensionId = 'highlight' | 'superscript' | 'subscript' | 'definitionList';

export interface MarkdownExtensionsConfig {
  highlight: boolean;
  superscript: boolean;
  subscript: boolean;
  definitionList: boolean;
}

export interface MarkdownExtensionIssue {
  code: MarkdownExtensionId;
  message: string;
  line: number;
}

export const MARKDOWN_EXTENSION_ORDER: MarkdownExtensionId[] = [
  'highlight',
  'superscript',
  'subscript',
  'definitionList',
];

export const MARKDOWN_EXTENSION_LABELS: Record<MarkdownExtensionId, string> = {
  highlight: '高亮 ==text==',
  superscript: '上标 ^text^',
  subscript: '下标 ~text~',
  definitionList: '定义列表 term / : definition',
};

export const MARKDOWN_EXTENSION_DESCRIPTIONS: Record<MarkdownExtensionId, string> = {
  highlight: '使用 ==文本== 渲染为高亮标记；关闭时按普通文本显示',
  superscript: '使用 ^文本^ 渲染为上标；关闭时按普通文本显示，不影响删除线 ~~text~~',
  subscript: '使用 ~文本~ 渲染为下标；关闭时按普通文本显示，不影响删除线 ~~text~~',
  definitionList: '使用“术语”下一行“: 描述”的写法渲染为定义列表；关闭时按普通段落显示',
};

export const DEFAULT_MARKDOWN_EXTENSIONS: MarkdownExtensionsConfig = {
  highlight: false,
  superscript: false,
  subscript: false,
  definitionList: false,
};

export function getMarkdownExtensionLabel(
  id: MarkdownExtensionId,
  language: Language = 'zh-CN',
): string {
  if (id === 'highlight') return translate(language, 'settings.extensions.highlight.label');
  if (id === 'superscript') return translate(language, 'settings.extensions.superscript.label');
  if (id === 'subscript') return translate(language, 'settings.extensions.subscript.label');
  return translate(language, 'settings.extensions.definitionList.label');
}

export function getMarkdownExtensionDescription(
  id: MarkdownExtensionId,
  language: Language = 'zh-CN',
): string {
  if (id === 'highlight') return translate(language, 'settings.extensions.highlight.description');
  if (id === 'superscript') return translate(language, 'settings.extensions.superscript.description');
  if (id === 'subscript') return translate(language, 'settings.extensions.subscript.description');
  return translate(language, 'settings.extensions.definitionList.description');
}

export function normalizeMarkdownExtensions(
  value: Partial<MarkdownExtensionsConfig> | null | undefined,
): MarkdownExtensionsConfig {
  const source = value && typeof value === 'object' ? value : {};
  return {
    highlight: source.highlight === true,
    superscript: source.superscript === true,
    subscript: source.subscript === true,
    definitionList: source.definitionList === true,
  };
}

export function hasAnyMarkdownExtension(config: MarkdownExtensionsConfig): boolean {
  return (
    config.highlight || config.superscript || config.subscript || config.definitionList
  );
}

export function markdownExtensionsKey(
  value: Partial<MarkdownExtensionsConfig> | null | undefined,
): string {
  const config = normalizeMarkdownExtensions(value);
  return MARKDOWN_EXTENSION_ORDER.map((id) => (config[id] ? '1' : '0')).join('');
}

type Position = {
  start: { line: number; column: number; offset?: number };
  end: { line: number; column: number; offset?: number };
};

interface LooseNode {
  type: string;
  value?: string;
  children?: LooseNode[];
  position?: Position;
}

interface SerializerStateLike {
  enter: (name: string) => () => void;
  containerPhrasing: (node: LooseNode, info: unknown) => string;
}

interface RehypeStateLike {
  all: (node: LooseNode) => unknown[];
  patch: (from: LooseNode, to: unknown) => void;
  applyData: (from: LooseNode, to: unknown) => unknown;
}

const SKIP_INLINE_TYPES = new Set([
  'inlineCode',
  'code',
  'html',
  'yaml',
  'math',
  'inlineMath',
]);

const BLOCK_RECURSIVE_TYPES = new Set([
  'root',
  'blockquote',
  'listItem',
  'footnoteDefinition',
]);

const EXTENSION_ISSUE_MESSAGES: Record<MarkdownExtensionId, string> = {
  highlight: '检测到未闭合的高亮语法（==）：将按普通文本显示。',
  superscript: '检测到未闭合的上标语法（^）：将按普通文本显示。',
  subscript: '检测到未闭合的下标语法（~）：将按普通文本显示。',
  definitionList: '检测到格式不完整的定义列表（术语 / : 描述）：将按普通段落显示。',
};

const EXTENSION_ISSUE_KEYS: Record<MarkdownExtensionId, TranslationKey> = {
  highlight: 'extensionIssue.highlight',
  superscript: 'extensionIssue.superscript',
  subscript: 'extensionIssue.subscript',
  definitionList: 'extensionIssue.definitionList',
};

function countNewlines(value: string, from: number, to: number): number {
  let count = 0;
  for (let index = from; index < to; index += 1) {
    if (value.charCodeAt(index) === 10) count += 1;
  }
  return count;
}

function dedupeIssues(issues: MarkdownExtensionIssue[]): MarkdownExtensionIssue[] {
  const seen = new Set<string>();
  const result: MarkdownExtensionIssue[] = [];
  for (const issue of issues) {
    const key = `${issue.code}:${issue.line}:${issue.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(issue);
  }
  return result.sort((left, right) => left.line - right.line);
}

function pushIssue(
  issues: MarkdownExtensionIssue[],
  code: MarkdownExtensionId,
  line: number,
  language: Language = 'zh-CN',
): void {
  const message =
    language === 'zh-CN'
      ? EXTENSION_ISSUE_MESSAGES[code]
      : translate(language, EXTENSION_ISSUE_KEYS[code]);
  issues.push({ code, message, line });
}

function isWhitespace(char: string | undefined): boolean {
  return char === undefined || /\s/.test(char);
}

function parseInlineValue(
  value: string,
  config: MarkdownExtensionsConfig,
  issues: MarkdownExtensionIssue[],
  baseLine: number,
  language: Language = "zh-CN",
): LooseNode[] {
  const nodes: LooseNode[] = [];
  let buffer = '';
  let index = 0;

  const flush = () => {
    if (!buffer) return;
    nodes.push({ type: 'text', value: buffer });
    buffer = '';
  };

  const lineAt = (offset: number) => baseLine + countNewlines(value, 0, offset);

  const addWrapped = (
    type: string,
    inner: string,
    openStart: number,
    closeEnd: number,
  ): void => {
    const innerNodes = parseInlineValue(inner, config, issues, lineAt(openStart));
    nodes.push({
      type,
      children: innerNodes,
    });
    index = closeEnd;
  };

  while (index < value.length) {
    const char = value[index];

    if (config.highlight && char === '=' && value[index + 1] === '=') {
      if (value[index - 1] === '=' || value[index + 2] === '=' || isWhitespace(value[index + 2])) {
        buffer += '=';
        index += 1;
        continue;
      }
      const match = findHighlightMatch(value, index);
      if (match) {
        flush();
        addWrapped('highlight', match.inner, index, match.nextIndex);
        continue;
      }
      pushIssue(issues, 'highlight', lineAt(index), language);
      buffer += '==';
      index += 2;
      continue;
    }

    if (config.superscript && char === '^' && value[index + 1] !== '^') {
      if (value[index - 1] !== '^' && !isWhitespace(value[index + 1])) {
        const match = findCompactDelimitedMatch(value, index, '^');
        if (match) {
          flush();
          addWrapped('superscript', match.inner, index, match.nextIndex);
          continue;
        }
        pushIssue(issues, 'superscript', lineAt(index), language);
        buffer += '^';
        index += 1;
        continue;
      }
    }

    if (config.subscript && char === '~' && value[index + 1] === '~') {
      buffer += '~~';
      index += 2;
      continue;
    }

    if (config.subscript && char === '~' && value[index + 1] !== '~') {
      if (value[index - 1] !== '~' && !isWhitespace(value[index + 1]) && value[index + 1] !== '/') {
        const match = findCompactDelimitedMatch(value, index, '~');
        if (match) {
          flush();
          addWrapped('subscript', match.inner, index, match.nextIndex);
          continue;
        }
        pushIssue(issues, 'subscript', lineAt(index), language);
        buffer += '~';
        index += 1;
        continue;
      }
    }

    buffer += char;
    index += 1;
  }

  flush();
  return nodes;
}

function findHighlightMatch(
  value: string,
  openIndex: number,
): { inner: string; nextIndex: number } | null {
  let cursor = openIndex + 2;
  while (cursor < value.length) {
    const closeIndex = value.indexOf('==', cursor);
    if (closeIndex === -1) return null;
    const inner = value.slice(openIndex + 2, closeIndex);
    const valid =
      inner.length > 0 &&
      inner.trim() === inner &&
      !inner.includes('\n') &&
      !isWhitespace(value[closeIndex - 1]) &&
      value[closeIndex + 2] !== '=';
    if (valid) {
      return { inner, nextIndex: closeIndex + 2 };
    }
    cursor = closeIndex + 2;
  }
  return null;
}

function findCompactDelimitedMatch(
  value: string,
  openIndex: number,
  delimiter: '^' | '~',
): { inner: string; nextIndex: number } | null {
  let cursor = openIndex + 1;
  while (cursor < value.length) {
    const closeIndex = value.indexOf(delimiter, cursor);
    if (closeIndex === -1) return null;
    const inner = value.slice(openIndex + 1, closeIndex);
    const valid =
      inner.length > 0 &&
      !/\s/.test(inner) &&
      (delimiter !== '^' ||
        (value[closeIndex - 1] !== '^' && value[closeIndex + 1] !== '^')) &&
      (delimiter !== '~' ||
        (!inner.includes('~') &&
          !inner.includes('/') &&
          !inner.includes('\\') &&
          value[closeIndex - 1] !== '~' &&
          value[closeIndex + 1] !== '~'));
    if (valid) {
      return { inner, nextIndex: closeIndex + 1 };
    }
    cursor = closeIndex + 1;
  }
  return null;
}

function lineChildrenText(children: LooseNode[]): string {
  return children
    .map((child) => (child.type === 'text' ? child.value ?? '' : ''))
    .join('');
}

function hasInlineContent(children: LooseNode[]): boolean {
  return children.some((child) =>
    child.type === 'text' ? (child.value ?? '').trim().length > 0 : true,
  );
}

function trimLineChildren(children: LooseNode[]): LooseNode[] {
  const copy = children.map((child) => ({ ...child }));
  while (copy.length > 0 && copy[0].type === 'text') {
    copy[0].value = (copy[0].value ?? '').replace(/^[ \t]+/, '');
    if (copy[0].value) break;
    copy.shift();
  }
  while (copy.length > 0 && copy[copy.length - 1].type === 'text') {
    const last = copy[copy.length - 1];
    last.value = (last.value ?? '').replace(/[ \t]+$/, '');
    if (last.value) break;
    copy.pop();
  }
  return copy;
}

function splitParagraphLines(children: LooseNode[]): LooseNode[][] | null {
  const lines: LooseNode[][] = [[]];
  for (const child of children) {
    if (child.type === 'break') {
      lines.push([]);
      continue;
    }
    if (child.type === 'text' && typeof child.value === 'string' && child.value.includes('\n')) {
      const parts = child.value.split('\n');
      parts.forEach((part, partIndex) => {
        if (partIndex > 0) lines.push([]);
        if (part) {
          lines[lines.length - 1].push({
            type: 'text',
            value: part,
          });
        }
      });
      continue;
    }
    lines[lines.length - 1].push(child);
  }
  return lines;
}

function paragraphToDefinitionList(
  node: LooseNode,
  issues: MarkdownExtensionIssue[],
  language: Language = "zh-CN",
): LooseNode | null {
  const lines = node.children ? splitParagraphLines(node.children) : null;
  if (!lines || lines.length < 2) {
    const singleLine = node.children ? lineChildrenText(node.children).trim() : '';
    if (/^:[ \t]+/.test(singleLine) || /^~[ \t]+/.test(singleLine)) {
      pushIssue(issues, 'definitionList', node.position?.start.line ?? 1, language);
    }
    return null;
  }

  const trimmedLines = lines.map((line) => trimLineChildren(line));
  const descriptionPattern = /^:[ \t]+/;
  const hasDescriptionMarker = trimmedLines.some((line) => descriptionPattern.test(lineChildrenText(line)));
  if (!hasDescriptionMarker) return null;

  let seenDescription = false;
  const terms: LooseNode[] = [];
  const descriptions: LooseNode[] = [];
  const baseLine = node.position?.start.line ?? 1;

  for (let index = 0; index < trimmedLines.length; index += 1) {
    const line = trimmedLines[index];
    const text = lineChildrenText(line);
    const lineNumber = baseLine + index;
    if (descriptionPattern.test(text)) {
      seenDescription = true;
      const content = line.map((child) => ({ ...child }));
      const first = content[0];
      if (first && first.type === 'text') {
        first.value = (first.value ?? '').replace(/^:[ \t]+/, '');
        if (!first.value) content.shift();
      }
      if (!hasInlineContent(content)) {
        pushIssue(issues, 'definitionList', lineNumber, language);
        return null;
      }
      descriptions.push({
        type: 'definitionDescription',
        children: content,
      });
      continue;
    }

    if (seenDescription) {
      pushIssue(issues, 'definitionList', lineNumber, language);
      return null;
    }
    if (!hasInlineContent(line)) {
      pushIssue(issues, 'definitionList', lineNumber, language);
      return null;
    }
    terms.push({
      type: 'definitionTerm',
      children: line,
    });
  }

  if (terms.length === 0 || descriptions.length === 0) {
    pushIssue(issues, 'definitionList', baseLine, language);
    return null;
  }

  return {
    type: 'definitionList',
    children: [...terms, ...descriptions],
    position: node.position,
  };
}

function transformBlockChildren(
  children: LooseNode[],
  config: MarkdownExtensionsConfig,
  issues: MarkdownExtensionIssue[],
  language: Language = "zh-CN",
): LooseNode[] {
  const next: LooseNode[] = [];
  for (const child of children) {
    if (config.definitionList && child.type === 'paragraph') {
      const list = paragraphToDefinitionList(child, issues, language);
      if (list) {
        next.push(list);
        continue;
      }
    }
    if (child.children && BLOCK_RECURSIVE_TYPES.has(child.type)) {
      child.children = transformBlockChildren(child.children, config, issues, language);
    }
    next.push(child);
  }
  return next;
}

function transformInlineNode(
  node: LooseNode,
  config: MarkdownExtensionsConfig,
  issues: MarkdownExtensionIssue[],
  language: Language = "zh-CN",
): void {
  if (!node.children || SKIP_INLINE_TYPES.has(node.type)) return;
  const nextChildren: LooseNode[] = [];
  for (const child of node.children) {
    if (child.type === 'text') {
      const baseLine = child.position?.start.line ?? node.position?.start.line ?? 1;
      nextChildren.push(...parseInlineValue(child.value ?? '', config, issues, baseLine, language));
    } else {
      transformInlineNode(child, config, issues, language);
      nextChildren.push(child);
    }
  }
  node.children = nextChildren;
}

/**
 * Transforms custom extension syntax in an mdast tree after the regular
 * remark parse. Only enabled extensions are parsed; disabled syntax stays as
 * ordinary text. Returns non-blocking issues for unclosed or malformed syntax.
 */
function convertSingleTildeStrikes(node: LooseNode, source: string): void {
  if (node.type === 'delete') {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (typeof start === 'number' && typeof end === 'number') {
      const raw = source.slice(start, end);
      if (raw.startsWith('~') && !raw.startsWith('~~') && raw.endsWith('~')) {
        const inner = raw.slice(1, -1);
        if (
          inner.length > 0 &&
          !/\s/.test(inner) &&
          !inner.includes('~') &&
          !inner.includes('/') &&
          !inner.includes('\\')
        ) {
          node.type = 'subscript';
        }
      }
    }
  }
  if (node.children) {
    for (const child of node.children) {
      convertSingleTildeStrikes(child, source);
    }
  }
}

export function applyMarkdownExtensionsToAst(
  tree: Root,
  value?: Partial<MarkdownExtensionsConfig> | null,
  source?: string | null,
  language: Language = "zh-CN",
): MarkdownExtensionIssue[] {
  const config = normalizeMarkdownExtensions(value);
  if (!hasAnyMarkdownExtension(config)) return [];
  const issues: MarkdownExtensionIssue[] = [];
  const loose = tree as unknown as LooseNode;
  if (config.subscript && typeof source === 'string') {
    convertSingleTildeStrikes(loose, source);
  }
  loose.children = transformBlockChildren(loose.children ?? [], config, issues, language);
  transformInlineNode(loose, config, issues, language);
  return dedupeIssues(issues);
}

function wrapInlineHandler(open: string, close: string) {
  return (
    node: LooseNode,
    _parent: unknown,
    state: SerializerStateLike,
    info: unknown,
  ): string => {
    const exit = state.enter('phrasing');
    const content = state.containerPhrasing(node, info);
    exit();
    return `${open}${content}${close}`;
  };
}

export const markdownExtensionToMarkdownHandlers: Record<string, unknown> = {
  highlight: wrapInlineHandler('==', '=='),
  superscript: wrapInlineHandler('^', '^'),
  subscript: wrapInlineHandler('~', '~'),
  definitionList: (
    node: LooseNode,
    _parent: unknown,
    state: SerializerStateLike,
    info: unknown,
  ): string => {
    const exit = state.enter('definitionList');
    const lines: string[] = [];
    for (const child of node.children ?? []) {
      const content = state.containerPhrasing(child, info);
      lines.push(child.type === 'definitionDescription' ? `: ${content}` : content);
    }
    exit();
    return lines.join('\n');
  },
};

function makeHtmlElement(
  state: RehypeStateLike,
  node: LooseNode,
  tagName: string,
  children: unknown[],
  properties: Record<string, unknown> = {},
): unknown {
  const element = { type: 'element', tagName, properties, children };
  state.patch(node, element);
  return state.applyData(node, element);
}

export const markdownExtensionRehypeHandlers: Record<string, unknown> = {
  highlight: (state: RehypeStateLike, node: LooseNode) =>
    makeHtmlElement(state, node, 'mark', state.all(node)),
  superscript: (state: RehypeStateLike, node: LooseNode) =>
    makeHtmlElement(state, node, 'sup', state.all(node)),
  subscript: (state: RehypeStateLike, node: LooseNode) =>
    makeHtmlElement(state, node, 'sub', state.all(node)),
  definitionList: (state: RehypeStateLike, node: LooseNode) => {
    const children = (node.children ?? []).map((child) => {
      const tagName = child.type === 'definitionDescription' ? 'dd' : 'dt';
      return makeHtmlElement(state, child, tagName, state.all(child));
    });
    return makeHtmlElement(state, node, 'dl', children);
  },
};

type RemarkDataLike = {
  toMarkdownExtensions?: unknown[];
};

/**
 * Unified/remark plugin that parses the enabled optional syntaxes and
 * registers Markdown serializers for both the shared processor and Milkdown.
 */
export function markdownExtensionsRemarkPlugin(
  value?: Partial<MarkdownExtensionsConfig> | null,
) {
  const config = normalizeMarkdownExtensions(value);
  return function attacher(this: unknown): (tree: Root, file?: { value?: unknown }) => void {
    const processor = this as { data: () => RemarkDataLike };
    const data = processor.data();
    const extensions = Array.isArray(data.toMarkdownExtensions)
      ? data.toMarkdownExtensions
      : [];
    extensions.push({ handlers: markdownExtensionToMarkdownHandlers });
    data.toMarkdownExtensions = extensions;
    return (tree: Root, file?: { value?: unknown }) => {
      const source = typeof file?.value === 'string' ? file.value : null;
      applyMarkdownExtensionsToAst(tree, config, source);
    };
  };
}
