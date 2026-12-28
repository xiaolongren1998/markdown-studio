import type { Root } from 'mdast';
import { parseMarkdownAst } from './markdownProcessor';

export const FOOTNOTE_PLACEHOLDER = '脚注内容';

export interface FootnoteReferenceInfo {
  identifier: string;
  label: string;
  line: number;
  number: number;
  occurrence: number;
}

export interface FootnoteDefinitionInfo {
  identifier: string;
  label: string;
  line: number;
  number: number | null;
  referenced: boolean;
}

export interface FootnoteIssue {
  identifier: string;
  label: string;
  line: number;
}

export interface FootnoteAnalysis {
  references: FootnoteReferenceInfo[];
  definitions: FootnoteDefinitionInfo[];
  undefinedReferences: FootnoteIssue[];
  unreferencedDefinitions: FootnoteIssue[];
  numbers: Map<string, number>;
}

export interface InsertFootnoteResult {
  markdown: string;
  changed: boolean;
  identifier: string;
  selection: { from: number; to: number };
}

interface MdastLikeNode {
  type?: string;
  value?: string;
  identifier?: string;
  label?: string;
  children?: MdastLikeNode[];
  position?: {
    start?: { line?: number; offset?: number };
    end?: { line?: number; offset?: number };
  };
}

/**
 * Mirrors GFM footnote identifier normalization (micromark's
 * normalizeIdentifier followed by lower-casing, as mdast-util-gfm-footnote
 * stores identifiers on mdast nodes).
 */
export function normalizeFootnoteIdentifier(label: string): string {
  return label.replace(/[\t\n\r ]+/g, ' ').trim().toLowerCase();
}

function lineNumberAt(source: string, offset: number): number {
  let line = 1;
  const limit = Math.max(0, Math.min(offset, source.length));
  for (let index = 0; index < limit; index += 1) {
    if (source.charCodeAt(index) === 10) line += 1;
  }
  return line;
}

function countNewlines(value: string): number {
  let count = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) === 10) count += 1;
  }
  return count;
}

/**
 * Collects `[^label]` sequences that remark left as plain text. Such
 * sequences have no matching definition (otherwise they would have been
 * parsed as footnoteReference nodes).
 */
function collectUndefinedReferencesFromText(
  node: MdastLikeNode,
  source: string,
  issues: FootnoteIssue[],
): void {
  const value = typeof node.value === 'string' ? node.value : '';
  if (!value.includes('[^')) return;
  const startOffset = node.position?.start?.offset ?? -1;
  const startLine = node.position?.start?.line ?? 1;
  const pattern = /\[\^([^\]\n]+)\]/g;
  let match: RegExpExecArray | null;
  let searchCursor = Math.max(0, startOffset);

  while ((match = pattern.exec(value)) !== null) {
    const rawLabel = match[1];
    const label = rawLabel.trim();
    if (!label) continue;
    const identifier = normalizeFootnoteIdentifier(label);
    if (!identifier) continue;

    let line = startLine + countNewlines(value.slice(0, match.index));
    if (startOffset >= 0) {
      const rawIndex = source.indexOf(match[0], Math.max(0, searchCursor));
      if (rawIndex >= 0) {
        searchCursor = rawIndex + match[0].length;
        let backslashes = 0;
        for (let index = rawIndex - 1; index >= 0 && source[index] === '\\'; index -= 1) {
          backslashes += 1;
        }
        if (backslashes % 2 === 1) continue;
        line = lineNumberAt(source, rawIndex);
      }
    }

    issues.push({ identifier, label, line });
  }
}

export function analyzeFootnotes(markdown: string, ast?: Root): FootnoteAnalysis {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const tree = (ast ?? parseMarkdownAst(normalized)) as unknown as MdastLikeNode;
  const rawReferences: Array<{ identifier: string; label: string; line: number }> = [];
  const definitions: FootnoteDefinitionInfo[] = [];
  const undefinedReferences: FootnoteIssue[] = [];

  const visit = (node: MdastLikeNode): void => {
    if (node.type === 'footnoteDefinition') {
      const rawLabel =
        typeof node.label === 'string' && node.label.length > 0
          ? node.label
          : typeof node.identifier === 'string'
            ? node.identifier
            : '';
      const identifier = normalizeFootnoteIdentifier(
        typeof node.identifier === 'string' && node.identifier.length > 0
          ? node.identifier
          : rawLabel,
      );
      if (identifier) {
        definitions.push({
          identifier,
          label: rawLabel || identifier,
          line: node.position?.start?.line ?? 1,
          number: null,
          referenced: false,
        });
      }
    } else if (node.type === 'footnoteReference') {
      const rawLabel =
        typeof node.label === 'string' && node.label.length > 0
          ? node.label
          : typeof node.identifier === 'string'
            ? node.identifier
            : '';
      const identifier = normalizeFootnoteIdentifier(
        typeof node.identifier === 'string' && node.identifier.length > 0
          ? node.identifier
          : rawLabel,
      );
      if (identifier) {
        rawReferences.push({
          identifier,
          label: rawLabel || identifier,
          line: node.position?.start?.line ?? 1,
        });
      }
    } else if (node.type === 'text') {
      collectUndefinedReferencesFromText(node, normalized, undefinedReferences);
    }

    if (node.children) {
      for (const child of node.children) visit(child);
    }
  };

  visit(tree);

  const numbers = new Map<string, number>();
  const occurrences = new Map<string, number>();
  const references: FootnoteReferenceInfo[] = [];
  for (const reference of rawReferences) {
    let number = numbers.get(reference.identifier);
    if (number === undefined) {
      number = numbers.size + 1;
      numbers.set(reference.identifier, number);
    }
    const occurrence = (occurrences.get(reference.identifier) ?? 0) + 1;
    occurrences.set(reference.identifier, occurrence);
    references.push({ ...reference, number, occurrence });
  }

  for (const definition of definitions) {
    const number = numbers.get(definition.identifier);
    definition.number = number ?? null;
    definition.referenced = number !== undefined;
  }

  const unreferencedDefinitions: FootnoteIssue[] = definitions
    .filter((definition) => !definition.referenced)
    .map((definition) => ({
      identifier: definition.identifier,
      label: definition.label,
      line: definition.line,
    }));

  return {
    references,
    definitions,
    undefinedReferences,
    unreferencedDefinitions,
    numbers,
  };
}

export function collectFootnoteLabels(analysis: FootnoteAnalysis): string[] {
  return [
    ...analysis.references.map((reference) => reference.label),
    ...analysis.definitions.map((definition) => definition.label),
    ...analysis.undefinedReferences.map((reference) => reference.label),
  ];
}

/**
 * Generates the next numeric footnote identifier that does not collide with
 * existing labels (numeric or non-numeric).
 */
export function suggestFootnoteIdentifier(existingLabels: Iterable<string>): string {
  const identifiers = new Set<string>();
  let maxNumeric = 0;
  for (const label of existingLabels) {
    const identifier = normalizeFootnoteIdentifier(label);
    if (!identifier) continue;
    identifiers.add(identifier);
    if (/^\d+$/.test(identifier)) {
      const numeric = Number(identifier);
      if (Number.isSafeInteger(numeric) && numeric > maxNumeric) maxNumeric = numeric;
    }
  }
  let next = maxNumeric + 1;
  while (identifiers.has(String(next))) next += 1;
  return String(next);
}

/**
 * Inserts a footnote reference at the cursor position (keeping selected text
 * intact) and appends a definition with placeholder content. Returns the new
 * Markdown and a selection covering the placeholder so typing replaces it.
 */
export function insertFootnoteIntoMarkdown(
  markdown: string,
  cursorPosition = markdown.length,
): InsertFootnoteResult {
  const analysis = analyzeFootnotes(markdown);
  const identifier = suggestFootnoteIdentifier(collectFootnoteLabels(analysis));
  const cursor = Math.max(0, Math.min(cursorPosition, markdown.length));
  const eol = markdown.includes('\r\n') ? '\r\n' : '\n';
  const token = `[^${identifier}]`;
  const withReference = `${markdown.slice(0, cursor)}${token}${markdown.slice(cursor)}`;

  let separator = '';
  if (withReference.length > 0) {
    if (withReference.endsWith(`${eol}${eol}`)) separator = '';
    else if (withReference.endsWith(eol)) separator = eol;
    else separator = `${eol}${eol}`;
  }

  const definitionPrefix = `[^${identifier}]: `;
  const definitionLine = `${definitionPrefix}${FOOTNOTE_PLACEHOLDER}`;
  const suffix = /\r?\n$/.test(markdown) ? eol : '';
  const nextMarkdown = `${withReference}${separator}${definitionLine}${suffix}`;
  const placeholderFrom = withReference.length + separator.length + definitionPrefix.length;
  const placeholderTo = placeholderFrom + FOOTNOTE_PLACEHOLDER.length;

  return {
    markdown: nextMarkdown,
    changed: nextMarkdown !== markdown,
    identifier,
    selection: { from: placeholderFrom, to: placeholderTo },
  };
}
