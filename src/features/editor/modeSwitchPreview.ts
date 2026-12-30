import { parseMarkdownAst } from '../../core/markdown/adapter';
import type { MarkdownExtensionsConfig } from '../../core/markdown/extensions';
import {
  analyzeFrontMatter,
  getFrontMatterComplexReasonLabel,
} from '../../core/markdown/frontMatter';
import { computeLineDiff, type LineDiffResult } from '../history/lineDiff';
import { translate, type TranslationKey } from '../../i18n';
import type { Language } from '../../types/settings';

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

const STRUCTURE_LABELS: Array<[string, string, TranslationKey]> = [
  ['paragraph', '段落', 'modeSwitch.structure.paragraph'],
  ['table', '表格', 'modeSwitch.structure.table'],
  ['code', '代码块', 'modeSwitch.structure.code'],
  ['blockquote', '引用块', 'modeSwitch.structure.blockquote'],
  ['list', '列表', 'modeSwitch.structure.list'],
  ['listItem', '列表项', 'modeSwitch.structure.listItem'],
  ['thematicBreak', '分隔线', 'modeSwitch.structure.thematicBreak'],
  ['link', '链接', 'modeSwitch.structure.link'],
  ['image', '图片', 'modeSwitch.structure.image'],
  ['inlineCode', '行内代码', 'modeSwitch.structure.inlineCode'],
  ['strong', '加粗', 'modeSwitch.structure.strong'],
  ['emphasis', '斜体', 'modeSwitch.structure.emphasis'],
  ['delete', '删除线', 'modeSwitch.structure.delete'],
  ['definition', '链接定义', 'modeSwitch.structure.definition'],
  ['highlight', '高亮', 'modeSwitch.structure.highlight'],
  ['superscript', '上标', 'modeSwitch.structure.superscript'],
  ['subscript', '下标', 'modeSwitch.structure.subscript'],
  ['definitionList', '定义列表', 'modeSwitch.structure.definitionList'],
  ['definitionTerm', '定义术语', 'modeSwitch.structure.definitionTerm'],
  ['definitionDescription', '定义描述', 'modeSwitch.structure.definitionDescription'],
];

function structureLabel(entry: [string, string, TranslationKey], language: Language): string {
  if (language === 'zh-CN') return entry[1];
  return translate(language, entry[2]);
}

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

function formatHeadingDepths(depths: number[], language: Language): string {
  const parts: string[] = [];
  depths.forEach((count, index) => {
    if (count > 0) parts.push(`H${index + 1}×${count}`);
  });
  return parts.length > 0 ? parts.join(' ') : translate(language, 'modeSwitch.noTitle');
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

function describeTextChange(beforeText: string, afterText: string, language: Language): string {
  const oldLines = beforeText.split('\n');
  const newLines = afterText.split('\n');
  const length = Math.max(oldLines.length, newLines.length);
  for (let index = 0; index < length; index += 1) {
    const oldLine = oldLines[index];
    const newLine = newLines[index];
    if (oldLine === newLine) continue;
    if (oldLine === undefined) {
      return translate(language, 'modeSwitch.text.added', {
        text: clipSnippet(newLine ?? ''),
      });
    }
    if (newLine === undefined) {
      return translate(language, 'modeSwitch.text.removed', { text: clipSnippet(oldLine) });
    }
    return translate(language, 'modeSwitch.text.changed', {
      old: clipSnippet(oldLine),
      new: clipSnippet(newLine),
    });
  }
  return translate(language, 'modeSwitch.text.changedGeneric');
}

function classifyLineFormatting(
  oldLine: string,
  newLine: string,
  language: Language,
): string | null {
  if (oldLine === newLine) return null;
  const normalizeSpaces = (line: string): string => line.replace(/[ \t]+/g, ' ').replace(/^ | $/g, '');
  let a = oldLine;
  let b = newLine;

  const steps: Array<{ label: string; fix: (line: string) => string }> = [
    {
      label: translate(language, 'modeSwitch.formatKind.bullet'),
      fix: (line) =>
        line
          .replace(/^(\s*)[*+](\s+)/, '$1-$2')
          .replace(/^(\s*)(\d+)\)(\s+)/, '$1$2.$3'),
    },
    {
      label: translate(language, 'modeSwitch.formatKind.emphasis'),
      fix: (line) =>
        line
          .replace(/__/g, '**')
          .replace(/(^|[^\w])_([^_\n]+)_(?=$|[^\w])/g, '$1*$2*'),
    },
    {
      label: translate(language, 'modeSwitch.formatKind.tableSeparator'),
      fix: (line) =>
        /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/.test(line) ? line.replace(/\s+/g, '') : line,
    },
    {
      label: translate(language, 'modeSwitch.formatKind.escapeWhitespace'),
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
  if (normalizeSpaces(a) === normalizeSpaces(b)) {
    return translate(language, 'modeSwitch.formatKind.whitespace');
  }
  return null;
}

function detectFormattingKinds(original: string, target: string, language: Language): string[] {
  const oldLines = normalizeMarkdownForModeSwitch(original).split('\n');
  const newLines = normalizeMarkdownForModeSwitch(target).split('\n');
  const kinds = new Set<string>();

  const compareLines = (left: string[], right: string[]): boolean => {
    if (left.length !== right.length) return false;
    for (let index = 0; index < left.length; index += 1) {
      if (left[index] === right[index]) continue;
      const kind = classifyLineFormatting(left[index], right[index], language);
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
    return [translate(language, 'modeSwitch.formatKind.blankLines')];
  }
  if (!compareLines(oldStripped, newStripped)) {
    return [translate(language, 'modeSwitch.formatKind.typography')];
  }
  const result = [translate(language, 'modeSwitch.formatKind.blankLines'), ...kinds];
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
  language: Language = 'zh-CN',
): ModeSwitchPreview {
  const enumSeparator = translate(language, 'modeSwitch.enumSeparator');
  const listSeparator = translate(language, 'modeSwitch.listSeparator');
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
        title: translate(language, 'modeSwitch.frontmatterLost.title'),
        detail: translate(language, 'modeSwitch.frontmatterLost.detail', {
          count: before.yaml.length,
        }),
        line: firstLineOf(before.yaml),
      });
    } else if (!sameValues(before.yaml, after.yaml)) {
      push({
        code: 'frontmatter-changed',
        category: 'structure',
        risk: 'high',
        title: translate(language, 'modeSwitch.frontmatterChanged.title'),
        detail: translate(language, 'modeSwitch.frontmatterChanged.detail', {
          before: before.yaml.length,
          after: after.yaml.length,
        }),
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
          title: translate(language, 'modeSwitch.frontmatterInvalid.title'),
          detail: translate(language, 'modeSwitch.frontmatterInvalid.detail', {
            count: before.yaml.length,
            error: invalid.error ?? translate(language, 'modeSwitch.yamlSyntaxError'),
          }),
          line: firstLineOf(before.yaml),
        });
      } else if (complex) {
        const reasons = complex.complexReasons
          .map((reason) => getFrontMatterComplexReasonLabel(reason, language))
          .join(enumSeparator);
        push({
          code: 'frontmatter-risk',
          category: 'structure',
          risk: 'low',
          title: translate(language, 'modeSwitch.frontmatterComplex.title'),
          detail: translate(language, 'modeSwitch.frontmatterComplex.detail', {
            count: before.yaml.length,
            reasons,
          }),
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
        title: translate(language, 'modeSwitch.htmlLost.title'),
        detail: translate(language, 'modeSwitch.htmlLost.detail', {
          count: before.html.length,
        }),
        line: firstLineOf(before.html),
      });
    } else if (!sameValues(before.html, after.html)) {
      push({
        code: 'html-changed',
        category: 'structure',
        risk: 'high',
        title: translate(language, 'modeSwitch.htmlChanged.title'),
        detail: translate(language, 'modeSwitch.htmlChanged.detail', {
          before: before.html.length,
          after: after.html.length,
        }),
        line: firstLineOf(before.html) ?? firstLineOf(after.html),
      });
    } else if (before.htmlRisk.length > 0) {
      push({
        code: 'html-risk',
        category: 'structure',
        risk: 'high',
        title: translate(language, 'modeSwitch.htmlRisk.title'),
        detail: translate(language, 'modeSwitch.htmlRisk.detail', {
          count: before.htmlRisk.length,
        }),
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
      title: translate(
        language,
        lost ? 'modeSwitch.footnoteLost.title' : 'modeSwitch.footnoteChanged.title',
      ),
      detail: translate(language, 'modeSwitch.footnoteChanged.detail', {
        before: before.footnotes.length,
        after: after.footnotes.length,
      }),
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
      title: translate(
        language,
        lost ? 'modeSwitch.mathLost.title' : 'modeSwitch.mathChanged.title',
      ),
      detail: translate(language, 'modeSwitch.mathChanged.detail', {
        before: before.math.length,
        after: after.math.length,
      }),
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
      title: translate(
        language,
        lost ? 'modeSwitch.mermaidLost.title' : 'modeSwitch.mermaidChanged.title',
      ),
      detail: translate(language, 'modeSwitch.mermaidChanged.detail', {
        before: before.mermaid.length,
        after: after.mermaid.length,
      }),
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
      title: translate(language, 'modeSwitch.headingChanged.title'),
      detail: translate(language, 'modeSwitch.headingChanged.detail', {
        before: formatHeadingDepths(before.headingDepths, language),
        after: formatHeadingDepths(after.headingDepths, language),
      }),
      line: null,
    });
  }

  // Nested list structure.
  if (before.maxListDepth !== after.maxListDepth) {
    push({
      code: 'list-structure',
      category: 'structure',
      risk: 'low',
      title: translate(language, 'modeSwitch.listStructure.title'),
      detail: translate(language, 'modeSwitch.listStructure.detail', {
        before: before.maxListDepth,
        after: after.maxListDepth,
      }),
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
      title: translate(language, 'modeSwitch.taskStructure.title'),
      detail: translate(language, 'modeSwitch.taskStructure.detail', {
        beforeChecked: before.checkedTasks,
        beforeUnchecked: before.uncheckedTasks,
        afterChecked: after.checkedTasks,
        afterUnchecked: after.uncheckedTasks,
      }),
      line: null,
    });
  }

  // Generic structural node counts.
  const structureDetails: string[] = [];
  for (const entry of STRUCTURE_LABELS) {
    const [type] = entry;
    const oldCount = before.nodeCounts[type] ?? 0;
    const newCount = after.nodeCounts[type] ?? 0;
    if (oldCount !== newCount) {
      structureDetails.push(
        translate(language, 'modeSwitch.nodeCount.item', {
          label: structureLabel(entry, language),
          before: oldCount,
          after: newCount,
        }),
      );
    }
  }
  if (structureDetails.length > 0) {
    push({
      code: 'structure-changed',
      category: 'structure',
      risk: 'low',
      title: translate(language, 'modeSwitch.nodeCount.title'),
      detail: structureDetails.join(listSeparator),
      line: null,
    });
  }

  // Link / image / definition target changes.
  if (!sameValues(before.resources, after.resources)) {
    push({
      code: 'resource-changed',
      category: 'text',
      risk: 'low',
      title: translate(language, 'modeSwitch.resourceChanged.title'),
      detail: translate(language, 'modeSwitch.resourceChanged.detail', {
        before: before.resources.length,
        after: after.resources.length,
      }),
      line: firstLineOf(before.resources) ?? firstLineOf(after.resources),
    });
  }

  // Text content changes.
  if (before.plainText !== after.plainText) {
    push({
      code: 'text-changed',
      category: 'text',
      risk: 'low',
      title: translate(language, 'modeSwitch.textChanged.title'),
      detail: describeTextChange(before.plainText, after.plainText, language),
      line: changedLine,
    });
  }

  const actualFormattingOnly = !rawEquivalent && semanticEqual;
  if (actualFormattingOnly) {
    const kinds = detectFormattingKinds(originalMarkdown, targetMarkdown, language);
    push({
      code: 'format-changed',
      category: 'format',
      risk: 'low',
      title: translate(language, 'modeSwitch.formatOnly.title'),
      detail: translate(language, 'modeSwitch.formatOnly.detail', {
        kinds: kinds.join(enumSeparator),
      }),
      line: changedLine,
    });
  } else if (!rawEquivalent && items.length === 0) {
    push({
      code: 'content-changed',
      category: 'structure',
      risk: 'low',
      title: translate(language, 'modeSwitch.contentChanged.title'),
      detail: translate(language, 'modeSwitch.contentChanged.detail'),
      line: changedLine,
    });
  }

  // Non-canonical list markers are preserved byte-for-byte by preserveSource
  // until edited, but still deserve a low-risk formatting heads-up.
  const nonCanonicalMarkers = detectNonCanonicalListMarkers(originalMarkdown);
  const bulletLabel = translate(language, 'modeSwitch.formatKind.bullet');
  const alreadyReportsListMarker = items.some(
    (item) => item.code === 'format-changed' && item.detail.includes(bulletLabel),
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
      segments.push(
        translate(language, 'modeSwitch.nonCanonical.bulletSegment', {
          lines: bulletLines.slice(0, 5).join(enumSeparator),
        }),
      );
    }
    if (orderedLines.length > 0) {
      segments.push(
        translate(language, 'modeSwitch.nonCanonical.orderedSegment', {
          lines: orderedLines.slice(0, 5).join(enumSeparator),
        }),
      );
    }
    push({
      code: 'format-noncanonical',
      category: 'format',
      risk: 'low',
      title: translate(language, 'modeSwitch.nonCanonical.title'),
      detail: translate(language, 'modeSwitch.nonCanonical.detail', {
        segments: segments.join(listSeparator),
      }),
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
