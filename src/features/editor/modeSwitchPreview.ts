import { parseMarkdownAst } from '../../core/markdown/adapter';
import type { MarkdownExtensionsConfig } from '../../core/markdown/extensions';
import {
  FRONT_MATTER_COMPLEX_REASON_LABELS,
  analyzeFrontMatter,
} from '../../core/markdown/frontMatter';
import { computeLineDiff, type LineDiffResult } from '../history/lineDiff';

export type ModeSwitchChangeCategory = 'format' | 'structure' | 'text';
export type ModeSwitchRisk = 'low' | 'high';

export interface ModeSwitchChangeItem {
  code: string;
  category: ModeSwitchChangeCategory;
  risk: ModeSwitchRisk;
  title: string;
  detail: string;
  line: number | null;
}

export interface ModeSwitchPreviewSummary {
  added: number;
  removed: number;
  itemCount: number;
  highRiskCount: number;
  truncated: boolean;
}

export interface ModeSwitchPreview {
  changed: boolean;
  formattingOnly: boolean;
  items: ModeSwitchChangeItem[];
  summary: ModeSwitchPreviewSummary;
  diff: LineDiffResult;
  originalMarkdown: string;
  targetMarkdown: string;
}

export const MODE_SWITCH_PREVIEW_MAX_CHARS = 300_000;
export const MODE_SWITCH_PREVIEW_MAX_ITEMS = 12;
export const MODE_SWITCH_PREVIEW_SKIP_SESSION_KEY = 'markdown-studio:mode-switch-preview-skip';

export function loadModeSwitchPreviewSkip(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    return window.sessionStorage.getItem(MODE_SWITCH_PREVIEW_SKIP_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveModeSwitchPreviewSkip(skip: boolean): void {
  try {
    if (typeof window === 'undefined') return;
    if (skip) {
      window.sessionStorage.setItem(MODE_SWITCH_PREVIEW_SKIP_SESSION_KEY, '1');
    } else {
      window.sessionStorage.removeItem(MODE_SWITCH_PREVIEW_SKIP_SESSION_KEY);
    }
  } catch {
    // sessionStorage may be unavailable in restricted environments.
  }
}

/**
 * Normalizes only differences that never affect Markdown semantics or layout
 * meaningfully: line endings, Unicode composition, trailing spaces and the
 * trailing newline. List markers, emphasis markers and blank lines are kept so
 * they still surface in the preview as low-risk formatting changes.
 */
export function normalizeMarkdownForModeSwitch(markdown: string): string {
  return markdown
    .replace(/\r\n?/g, '\n')
    .normalize('NFC')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n+$/g, '');
}

export function isEquivalentMarkdownForModeSwitch(original: string, target: string): boolean {
  return normalizeMarkdownForModeSwitch(original) === normalizeMarkdownForModeSwitch(target);
}

interface LocatedValue {
  value: string;
  line: number;
}

type LooseNode = {
  type: string;
  value?: string;
  depth?: number;
  checked?: boolean | null;
  identifier?: string;
  lang?: string | null;
  url?: string;
  alt?: string | null;
  title?: string | null;
  children?: LooseNode[];
  position?: { start?: { line?: number; offset?: number } };
};

interface FeatureCollection {
  semanticSignature: string;
  nodeCounts: Record<string, number>;
  headingDepths: number[];
  maxListDepth: number;
  yaml: LocatedValue[];
  html: LocatedValue[];
  htmlRisk: LocatedValue[];
  math: LocatedValue[];
  footnotes: LocatedValue[];
  mermaid: LocatedValue[];
  resources: LocatedValue[];
  checkedTasks: number;
  uncheckedTasks: number;
  plainText: string;
}

const STRUCTURE_LABELS: Array<[string, string]> = [
  ['paragraph', '段落'],
  ['table', '表格'],
  ['code', '代码块'],
  ['blockquote', '引用块'],
  ['list', '列表'],
  ['listItem', '列表项'],
  ['thematicBreak', '分隔线'],
  ['link', '链接'],
  ['image', '图片'],
  ['inlineCode', '行内代码'],
  ['strong', '加粗'],
  ['emphasis', '斜体'],
  ['delete', '删除线'],
  ['definition', '链接定义'],
  ['highlight', '高亮'],
  ['superscript', '上标'],
  ['subscript', '下标'],
  ['definitionList', '定义列表'],
  ['definitionTerm', '定义术语'],
  ['definitionDescription', '定义描述'],
];

const EMPTY_FEATURES: FeatureCollection = {
  semanticSignature: '',
  nodeCounts: {},
  headingDepths: [0, 0, 0, 0, 0, 0],
  maxListDepth: 0,
  yaml: [],
  html: [],
  htmlRisk: [],
  math: [],
  footnotes: [],
  mermaid: [],
  resources: [],
  checkedTasks: 0,
  uncheckedTasks: 0,
  plainText: '',
};

function stripPositions(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => stripPositions(entry));
  }
  if (!value || typeof value !== 'object') return value;
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'position') continue;
    result[key] = stripPositions(entry);
  }
  return result;
}

function nodeLine(node: LooseNode): number {
  return node.position?.start?.line ?? 1;
}

function collectFeaturesFromAst(ast: LooseNode): Omit<FeatureCollection, 'semanticSignature'> {
  const features: Omit<FeatureCollection, 'semanticSignature'> = {
    nodeCounts: {},
    headingDepths: [0, 0, 0, 0, 0, 0],
    maxListDepth: 0,
    yaml: [],
    html: [],
    htmlRisk: [],
    math: [],
    footnotes: [],
    mermaid: [],
    resources: [],
    checkedTasks: 0,
    uncheckedTasks: 0,
    plainText: '',
  };
  const textParts: string[] = [];

  const visit = (node: LooseNode, listDepth: number): void => {
    if (node.type !== 'root') {
      features.nodeCounts[node.type] = (features.nodeCounts[node.type] ?? 0) + 1;
    }

    switch (node.type) {
      case 'heading': {
        const depth = Math.min(6, Math.max(1, node.depth ?? 1));
        features.headingDepths[depth - 1] += 1;
        break;
      }
      case 'yaml':
        features.yaml.push({ value: node.value ?? '', line: nodeLine(node) });
        break;
      case 'html': {
        const located = { value: node.value ?? '', line: nodeLine(node) };
        features.html.push(located);
        // Break-only HTML is converted by Milkdown's htmlBreakPlugin and should
        // not trigger the raw HTML risk advisory.
        if (!/^(?:\s*<br\s*\/?\s*>\s*)+$/i.test(located.value)) {
          features.htmlRisk.push(located);
        }
        break;
      }
      case 'math':
      case 'inlineMath':
        features.math.push({ value: node.value ?? '', line: nodeLine(node) });
        break;
      case 'footnoteDefinition':
        features.footnotes.push({ value: `definition:${node.identifier ?? ''}`, line: nodeLine(node) });
        break;
      case 'footnoteReference':
        features.footnotes.push({ value: `reference:${node.identifier ?? ''}`, line: nodeLine(node) });
        break;
      case 'code':
        if ((node.lang ?? '').toLowerCase() === 'mermaid') {
          features.mermaid.push({ value: node.value ?? '', line: nodeLine(node) });
        }
        textParts.push(node.value ?? '');
        break;
      case 'listItem': {
        features.maxListDepth = Math.max(features.maxListDepth, listDepth);
        if (node.checked === true) features.checkedTasks += 1;
        if (node.checked === false) features.uncheckedTasks += 1;
        break;
      }
      case 'text':
      case 'inlineCode':
        textParts.push(node.value ?? '');
        break;
      case 'link':
      case 'image':
      case 'definition':
        features.resources.push({
          value: `${node.type}:${node.url ?? ''}:${node.alt ?? ''}:${node.title ?? ''}`,
          line: nodeLine(node),
        });
        break;
      default:
        break;
    }

    if (node.children) {
      const nextListDepth = node.type === 'list' ? listDepth + 1 : listDepth;
      for (const child of node.children) {
        visit(child, nextListDepth);
      }
    }
  };

  visit(ast, 0);
  features.plainText = textParts.join('\n');
  return features;
}

function collectFeatures(
  markdown: string,
  extensions?: Partial<MarkdownExtensionsConfig> | null,
): FeatureCollection {
  try {
    const ast = parseMarkdownAst(markdown, extensions) as unknown as LooseNode;
    return {
      ...collectFeaturesFromAst(ast),
      semanticSignature: JSON.stringify(stripPositions(ast)),
    };
  } catch {
    const normalized = normalizeMarkdownForModeSwitch(markdown);
    return {
      ...EMPTY_FEATURES,
      semanticSignature: normalized,
      plainText: normalized,
    };
  }
}

function locatedValues(values: LocatedValue[]): string {
  return values.map((entry) => entry.value).join('\u0000');
}

function sortedLocatedValues(values: LocatedValue[]): string {
  return values
    .map((entry) => entry.value)
    .sort()
    .join('\u0000');
}

function sameValues(before: LocatedValue[], after: LocatedValue[], sorted = false): boolean {
  return sorted ? sortedLocatedValues(before) === sortedLocatedValues(after) : locatedValues(before) === locatedValues(after);
}

function formatHeadingDepths(depths: number[]): string {
  const parts: string[] = [];
  depths.forEach((count, index) => {
    if (count > 0) parts.push(`H${index + 1}×${count}`);
  });
  return parts.length > 0 ? parts.join(' ') : '无标题';
}

function firstLineOf(values: LocatedValue[]): number | null {
  return values.length > 0 ? values[0].line : null;
}

function clipSnippet(value: string, maxLength = 72): string {
  const singleLine = value.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= maxLength) return singleLine;
  return `${singleLine.slice(0, maxLength)}…`;
}

function firstChangedLine(diff: LineDiffResult): number | null {
  const changed = diff.lines.find((line) => line.kind !== 'same');
  if (!changed) return null;
  return changed.oldLine ?? changed.newLine;
}

function describeTextChange(beforeText: string, afterText: string): string {
  const oldLines = beforeText.split('\n');
  const newLines = afterText.split('\n');
  const length = Math.max(oldLines.length, newLines.length);
  for (let index = 0; index < length; index += 1) {
    const oldLine = oldLines[index];
    const newLine = newLines[index];
    if (oldLine === newLine) continue;
    if (oldLine === undefined) {
      return `新增文本：${clipSnippet(newLine ?? '')}`;
    }
    if (newLine === undefined) {
      return `移除文本：${clipSnippet(oldLine)}`;
    }
    return `原：${clipSnippet(oldLine)} → 新：${clipSnippet(newLine)}`;
  }
  return '文本内容发生变化';
}

function classifyLineFormatting(oldLine: string, newLine: string): string | null {
  if (oldLine === newLine) return null;
  const normalizeSpaces = (line: string): string => line.replace(/[ \t]+/g, ' ').replace(/^ | $/g, '');
  let a = oldLine;
  let b = newLine;

  const steps: Array<{ label: string; fix: (line: string) => string }> = [
    {
      label: '列表符号',
      fix: (line) =>
        line
          .replace(/^(\s*)[*+](\s+)/, '$1-$2')
          .replace(/^(\s*)(\d+)\)(\s+)/, '$1$2.$3'),
    },
    {
      label: '强调标记',
      fix: (line) =>
        line
          .replace(/__/g, '**')
          .replace(/(^|[^\w])_([^_\n]+)_(?=$|[^\w])/g, '$1*$2*'),
    },
    {
      label: '表格分隔线空格',
      fix: (line) =>
        /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/.test(line) ? line.replace(/\s+/g, '') : line,
    },
    {
      label: '转义与空白',
      fix: (line) =>
        normalizeSpaces(
          line.replace(/\\([\\`*_{}[\]()#+\-.!])/g, '$1'),
        ),
    },
  ];

  for (const step of steps) {
    const previousA = a;
    const previousB = b;
    a = step.fix(a);
    b = step.fix(b);
    if (a !== previousA || b !== previousB) {
      if (normalizeSpaces(a) === normalizeSpaces(b)) return step.label;
    }
  }
  if (normalizeSpaces(a) === normalizeSpaces(b)) return '空白与缩进';
  return null;
}

function detectFormattingKinds(original: string, target: string): string[] {
  const oldLines = normalizeMarkdownForModeSwitch(original).split('\n');
  const newLines = normalizeMarkdownForModeSwitch(target).split('\n');
  const kinds = new Set<string>();

  const compareLines = (left: string[], right: string[]): boolean => {
    if (left.length !== right.length) return false;
    for (let index = 0; index < left.length; index += 1) {
      if (left[index] === right[index]) continue;
      const kind = classifyLineFormatting(left[index], right[index]);
      if (!kind) return false;
      kinds.add(kind);
    }
    return true;
  };

  if (compareLines(oldLines, newLines)) {
    return Array.from(kinds);
  }

  const stripBlank = (lines: string[]): string[] => lines.filter((line) => line.trim() !== '');
  const oldStripped = stripBlank(oldLines);
  const newStripped = stripBlank(newLines);
  if (oldStripped.length !== newStripped.length) {
    return ['空行与段落间距'];
  }
  if (!compareLines(oldStripped, newStripped)) {
    return ['排版与空白规范化'];
  }
  const result = ['空行与段落间距', ...kinds];
  return result;
}

export function detectNonCanonicalListMarkers(
  markdown: string,
): Array<{ marker: string; canonical: string; line: number }> {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const findings: Array<{ marker: string; canonical: string; line: number }> = [];
  let fenceMarker: string | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const fence = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fence) {
      const marker = fence[1][0];
      if (fenceMarker === null) {
        fenceMarker = marker;
      } else if (fenceMarker === marker) {
        fenceMarker = null;
      }
      continue;
    }
    if (fenceMarker !== null) continue;

    const bullet = /^(\s*)([*+])(\s+)\S/.exec(line);
    if (bullet) {
      findings.push({ marker: bullet[2], canonical: '-', line: index + 1 });
      continue;
    }
    const ordered = /^(\s*)(\d+)\)(\s+)\S/.exec(line);
    if (ordered) {
      findings.push({ marker: `${ordered[2]})`, canonical: `${ordered[2]}.`, line: index + 1 });
    }
  }

  return findings;
}

export function analyzeModeSwitchPreview(
  originalMarkdown: string,
  targetMarkdown: string,
  extensions?: Partial<MarkdownExtensionsConfig> | null,
): ModeSwitchPreview {
  const diff = computeLineDiff(originalMarkdown, targetMarkdown);
  const rawEquivalent = isEquivalentMarkdownForModeSwitch(originalMarkdown, targetMarkdown);
  // Byte-identical round trips need only one parse: the feature collection is
  // immutable and both sides describe the same source blocks.
  const before = collectFeatures(originalMarkdown, extensions);
  const after = originalMarkdown === targetMarkdown
    ? before
    : collectFeatures(targetMarkdown, extensions);
  const semanticEqual = before.semanticSignature === after.semanticSignature;
  const items: ModeSwitchChangeItem[] = [];
  const changedLine = firstChangedLine(diff);

  const push = (item: ModeSwitchChangeItem): void => {
    items.push(item);
  };

  // Front Matter (YAML) risks.
  if (before.yaml.length > 0 || after.yaml.length > 0) {
    if (before.yaml.length > 0 && after.yaml.length === 0) {
      push({
        code: 'frontmatter-lost',
        category: 'structure',
        risk: 'high',
        title: 'YAML Front Matter 可能丢失',
        detail: `原始文档包含 ${before.yaml.length} 段 YAML Front Matter，切换后未能原样保留。`,
        line: firstLineOf(before.yaml),
      });
    } else if (!sameValues(before.yaml, after.yaml)) {
      push({
        code: 'frontmatter-changed',
        category: 'structure',
        risk: 'high',
        title: 'YAML Front Matter 内容发生变化',
        detail: `Front Matter 段数：${before.yaml.length} → ${after.yaml.length}，元数据内容将被改写。`,
        line: firstLineOf(before.yaml) ?? firstLineOf(after.yaml),
      });
    } else {
      const analyses = before.yaml.map((entry) => analyzeFrontMatter(entry.value));
      const invalid = analyses.find((analysis) => !analysis.valid);
      const complex = analyses.find((analysis) => analysis.valid && !analysis.editable);
      if (invalid) {
        push({
          code: 'frontmatter-risk',
          category: 'structure',
          risk: 'high',
          title: 'YAML Front Matter 无法解析',
          detail: `检测到 ${before.yaml.length} 段无法解析的 YAML Front Matter（${invalid.error ?? 'YAML 语法错误'}）；切换后将以原始 YAML 只读展示并尽量原样保留。`,
          line: firstLineOf(before.yaml),
        });
      } else if (complex) {
        const reasons = complex.complexReasons
          .map((reason) => FRONT_MATTER_COMPLEX_REASON_LABELS[reason])
          .join('、');
        push({
          code: 'frontmatter-risk',
          category: 'structure',
          risk: 'low',
          title: '复杂 YAML Front Matter 以只读方式保留',
          detail: `检测到 ${before.yaml.length} 段包含复杂结构（${reasons}）的 YAML Front Matter；切换后将以原始 YAML 只读展示并原样保留，不重写内容。`,
          line: firstLineOf(before.yaml),
        });
      }
    }
  }

  // Raw HTML risks.
  if (before.html.length > 0 || after.html.length > 0) {
    if (before.html.length > 0 && after.html.length === 0) {
      push({
        code: 'html-lost',
        category: 'structure',
        risk: 'high',
        title: '原始 HTML 可能丢失',
        detail: `原始文档包含 ${before.html.length} 处原始 HTML 节点，切换后未能保留。`,
        line: firstLineOf(before.html),
      });
    } else if (!sameValues(before.html, after.html)) {
      push({
        code: 'html-changed',
        category: 'structure',
        risk: 'high',
        title: '原始 HTML 内容被改写',
        detail: `原始 HTML 节点数量或内容发生变化：${before.html.length} → ${after.html.length}。`,
        line: firstLineOf(before.html) ?? firstLineOf(after.html),
      });
    } else if (before.htmlRisk.length > 0) {
      push({
        code: 'html-risk',
        category: 'structure',
        risk: 'high',
        title: '原始 HTML 需核对保留情况',
        detail: `检测到 ${before.htmlRisk.length} 处原始 HTML 节点，当前预计算显示可原样保留；请确认切回 WYSIWYG 后未被静默丢弃或改写。`,
        line: firstLineOf(before.htmlRisk),
      });
    }
  }

  // Footnote syntax risks.
  if (!sameValues(before.footnotes, after.footnotes, true)) {
    const lost = after.footnotes.length === 0 && before.footnotes.length > 0;
    push({
      code: 'footnote-changed',
      category: 'structure',
      risk: 'high',
      title: lost ? '脚注语法可能丢失' : '脚注语法发生变化',
      detail: `脚注定义/引用数量：${before.footnotes.length} → ${after.footnotes.length}。`,
      line: firstLineOf(before.footnotes) ?? firstLineOf(after.footnotes),
    });
  }

  // Math syntax risks.
  if (!rawEquivalent && !sameValues(before.math, after.math)) {
    const lost = after.math.length === 0 && before.math.length > 0;
    push({
      code: 'math-changed',
      category: 'structure',
      risk: 'high',
      title: lost ? '数学公式可能丢失' : '数学公式内容发生变化',
      detail: `数学公式数量：${before.math.length} → ${after.math.length}，公式源码可能被改写。`,
      line: firstLineOf(before.math) ?? firstLineOf(after.math),
    });
  }

  // Extension syntax risks (Mermaid diagrams).
  if (!rawEquivalent && !sameValues(before.mermaid, after.mermaid)) {
    const lost = after.mermaid.length === 0 && before.mermaid.length > 0;
    push({
      code: 'extension-changed',
      category: 'structure',
      risk: 'high',
      title: lost ? '扩展语法（Mermaid）可能丢失' : '扩展语法（Mermaid）发生变化',
      detail: `Mermaid 图表数量：${before.mermaid.length} → ${after.mermaid.length}。`,
      line: firstLineOf(before.mermaid) ?? firstLineOf(after.mermaid),
    });
  }

  // Heading structure.
  const headingChanged =
    before.headingDepths.some((count, index) => count !== after.headingDepths[index]);
  if (headingChanged) {
    push({
      code: 'heading-structure',
      category: 'structure',
      risk: 'low',
      title: '标题结构发生变化',
      detail: `标题层级分布：${formatHeadingDepths(before.headingDepths)} → ${formatHeadingDepths(after.headingDepths)}。`,
      line: null,
    });
  }

  // Nested list structure.
  if (before.maxListDepth !== after.maxListDepth) {
    push({
      code: 'list-structure',
      category: 'structure',
      risk: 'low',
      title: '列表嵌套结构发生变化',
      detail: `列表最大嵌套层级：${before.maxListDepth} → ${after.maxListDepth}。`,
      line: null,
    });
  }

  // Task list checked state.
  if (
    before.checkedTasks !== after.checkedTasks ||
    before.uncheckedTasks !== after.uncheckedTasks
  ) {
    push({
      code: 'task-structure',
      category: 'structure',
      risk: 'low',
      title: '任务列表状态发生变化',
      detail: `已勾选/未勾选：${before.checkedTasks}/${before.uncheckedTasks} → ${after.checkedTasks}/${after.uncheckedTasks}。`,
      line: null,
    });
  }

  // Generic structural node counts.
  const structureDetails: string[] = [];
  for (const [type, label] of STRUCTURE_LABELS) {
    const oldCount = before.nodeCounts[type] ?? 0;
    const newCount = after.nodeCounts[type] ?? 0;
    if (oldCount !== newCount) {
      structureDetails.push(`${label}：${oldCount} → ${newCount}`);
    }
  }
  if (structureDetails.length > 0) {
    push({
      code: 'structure-changed',
      category: 'structure',
      risk: 'low',
      title: '结构节点数量发生变化',
      detail: structureDetails.join('；'),
      line: null,
    });
  }

  // Link / image / definition target changes.
  if (!sameValues(before.resources, after.resources)) {
    push({
      code: 'resource-changed',
      category: 'text',
      risk: 'low',
      title: '链接或图片地址发生变化',
      detail: `链接/图片/定义数量：${before.resources.length} → ${after.resources.length}，地址或标题可能被改写。`,
      line: firstLineOf(before.resources) ?? firstLineOf(after.resources),
    });
  }

  // Text content changes.
  if (before.plainText !== after.plainText) {
    push({
      code: 'text-changed',
      category: 'text',
      risk: 'low',
      title: '文本内容发生变化',
      detail: describeTextChange(before.plainText, after.plainText),
      line: changedLine,
    });
  }

  const actualFormattingOnly = !rawEquivalent && semanticEqual;
  if (actualFormattingOnly) {
    const kinds = detectFormattingKinds(originalMarkdown, targetMarkdown);
    push({
      code: 'format-changed',
      category: 'format',
      risk: 'low',
      title: '仅排版格式发生变化',
      detail: `排版规范化：${kinds.join('、')}。Markdown 语义与文本内容保持不变。`,
      line: changedLine,
    });
  } else if (!rawEquivalent && items.length === 0) {
    push({
      code: 'content-changed',
      category: 'structure',
      risk: 'low',
      title: 'Markdown 内容发生变化',
      detail: '切换后 Markdown 序列化结果与原始内容存在差异，请展开完整差异核对。',
      line: changedLine,
    });
  }

  // Non-canonical list markers are preserved byte-for-byte by preserveSource
  // until edited, but still deserve a low-risk formatting heads-up.
  const nonCanonicalMarkers = detectNonCanonicalListMarkers(originalMarkdown);
  const alreadyReportsListMarker = items.some(
    (item) => item.code === 'format-changed' && item.detail.includes('列表符号'),
  );
  if (nonCanonicalMarkers.length > 0 && !alreadyReportsListMarker) {
    const bulletLines = nonCanonicalMarkers
      .filter((finding) => finding.canonical === '-')
      .map((finding) => finding.line);
    const orderedLines = nonCanonicalMarkers
      .filter((finding) => finding.canonical !== '-')
      .map((finding) => finding.line);
    const segments: string[] = [];
    if (bulletLines.length > 0) {
      segments.push(`无序列表使用了非默认符号（第 ${bulletLines.slice(0, 5).join('、')} 行），当前会原样保留`);
    }
    if (orderedLines.length > 0) {
      segments.push(`有序列表使用了非默认标记（第 ${orderedLines.slice(0, 5).join('、')} 行），当前会原样保留`);
    }
    push({
      code: 'format-noncanonical',
      category: 'format',
      risk: 'low',
      title: '检测到非默认列表格式',
      detail: `${segments.join('；')}；编辑对应列表项时仍会保留原始符号，其他未保留原始标记的工具可能按默认符号规范化。`,
      line: nonCanonicalMarkers[0].line,
    });
  }

  const changed = !rawEquivalent || items.length > 0;
  const formattingOnly =
    changed && semanticEqual && items.every((item) => item.category === 'format');
  const totalItems = items.length;
  const visibleItems = items.slice(0, MODE_SWITCH_PREVIEW_MAX_ITEMS);
  const highRiskCount = visibleItems.filter((item) => item.risk === 'high').length;

  return {
    changed,
    formattingOnly,
    items: visibleItems,
    summary: {
      added: rawEquivalent ? 0 : diff.added,
      removed: rawEquivalent ? 0 : diff.removed,
      itemCount: totalItems,
      highRiskCount,
      truncated: diff.truncated || totalItems > MODE_SWITCH_PREVIEW_MAX_ITEMS,
    },
    diff,
    originalMarkdown,
    targetMarkdown,
  };
}
