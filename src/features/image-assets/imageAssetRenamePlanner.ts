import { unified } from 'unified';
import remarkParse from 'remark-parse';

export interface MarkdownImageReferenceEdit {
  destination: string;
  replacement: string;
  line: number;
  syntax: 'markdown' | 'definition' | 'html';
}

export interface MarkdownImageRenamePlan {
  updatedMarkdown: string;
  edits: MarkdownImageReferenceEdit[];
  skippedReferences: number;
}

type Node = {
  type?: string;
  url?: string;
  identifier?: string;
  value?: string;
  position?: {
    start?: { line?: number; offset?: number };
    end?: { offset?: number };
  };
  children?: Node[];
};

function normalizePath(value: string): string {
  let path = value.replace(/\\/g, '/');
  if (/^\/\/\?\/unc\//i.test(path)) path = `//${path.slice(8)}`;
  else if (/^\/\/\?\/[a-z]:\//i.test(path)) path = path.slice(4);
  const drive = /^[a-z]:/i.test(path) ? path.slice(0, 2).toLowerCase() : '';
  const absolute = Boolean(drive) || path.startsWith('/');
  const rest = drive ? path.slice(2) : path;
  const segments: string[] = [];
  for (const part of rest.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (segments.length && segments[segments.length - 1] !== '..') segments.pop();
      else if (!absolute) segments.push(part);
    } else segments.push(part);
  }
  const rootPrefix = !drive && path.startsWith('/') ? '/' : '';
  const normalized = `${rootPrefix}${drive}${absolute && drive ? '/' : ''}${segments.join('/')}`;
  return drive ? normalized.toLowerCase() : normalized;
}

function decodePath(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

function isExternal(value: string): boolean {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value.trim()) &&
    !/^[a-z]:[\\/]/i.test(value.trim());
}

function resolveDestination(destination: string, documentPath: string): string {
  const decoded = decodePath(destination.trim());
  const doc = normalizePath(documentPath);
  const directory = doc.slice(0, Math.max(doc.lastIndexOf('/'), 0));
  const absolute = /^[a-z]:\//i.test(decoded.replace(/\\/g, '/')) ||
    decoded.startsWith('/') || decoded.startsWith('\\\\');
  return normalizePath(absolute ? decoded : `${directory}/${decoded.replace(/^\.\//, '')}`);
}

function pathSegmentsPreservingCase(value: string): string[] {
  const segments: string[] = [];
  for (const part of value.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (segments.length && segments[segments.length - 1] !== '..') segments.pop();
      else segments.push(part);
    } else segments.push(part);
  }
  return segments;
}

function relativePath(fromDirectory: string, targetPath: string): string {
  const from = pathSegmentsPreservingCase(fromDirectory);
  const target = pathSegmentsPreservingCase(targetPath);
  if (from[0]?.endsWith(':') && target[0]?.endsWith(':') && from[0] !== target[0]) {
    return targetPath.replace(/\\/g, '/');
  }
  let common = 0;
  while (common < from.length && common < target.length && from[common].toLowerCase() === target[common].toLowerCase()) common++;
  const parts = [...Array(from.length - common).fill('..'), ...target.slice(common)];
  return parts.join('/') || '.';
}

function replacementFor(destination: string, documentPath: string, newImagePath: string): string {
  const normalizedDestination = destination.trim();
  const normalizedNew = newImagePath.replace(/\\/g, '/');
  const usesAbsolute = /^[a-z]:[\\/]/i.test(normalizedDestination) ||
    normalizedDestination.startsWith('/') || normalizedDestination.startsWith('\\\\');
  const directory = documentPath.replace(/\\/g, '/').replace(/\/[^/]*$/, '');
  const path = usesAbsolute ? normalizedNew : relativePath(directory, normalizedNew);
  return path.split('/').map((part, index) =>
    index === 0 && /^[a-z]:$/i.test(part) ? part : encodeURIComponent(part)
  ).join('/');
}

function findLiteralRange(markdown: string, start: number, end: number, value: string): [number, number] | null {
  if (start < 0 || end > markdown.length || start >= end || !value) return null;
  const raw = markdown.slice(start, end);
  const index = raw.lastIndexOf(value);
  return index < 0 ? null : [start + index, start + index + value.length];
}

/**
 * Builds a non-mutating text rewrite plan for references to one image in one
 * Markdown document. Unsupported/escaped destination spellings are reported
 * as skipped rather than guessed. Filesystem writes are deliberately outside
 * this pure helper and must be coordinated by a separate transaction.
 */
export function planMarkdownImageReferenceRename(
  markdown: string,
  documentPath: string,
  oldImagePath: string,
  newImagePath: string,
): MarkdownImageRenamePlan {
  const tree = unified().use(remarkParse).parse(markdown) as unknown as Node;
  const oldPath = normalizePath(oldImagePath);
  const definitions = new Map<string, Node>();
  const usedDefinitions = new Set<string>();
  const editsByRange = new Map<string, MarkdownImageReferenceEdit>();
  let skippedReferences = 0;

  const visitDefinitions = (node: Node) => {
    if (node.type === 'definition' && node.identifier && node.url) {
      definitions.set(node.identifier.toLowerCase(), node);
    }
    node.children?.forEach(visitDefinitions);
  };
  visitDefinitions(tree);

  const addEdit = (
    destination: string,
    start: number | undefined,
    end: number | undefined,
    line: number,
    syntax: MarkdownImageReferenceEdit['syntax'],
  ) => {
    if (!destination || isExternal(destination)) return;
    if (resolveDestination(destination, documentPath) !== oldPath) return;
    if (start === undefined || end === undefined) { skippedReferences++; return; }
    const range = findLiteralRange(markdown, start, end, destination);
    if (!range) { skippedReferences++; return; }
    const [from, to] = range;
    editsByRange.set(`${from}:${to}`, {
      destination,
      replacement: replacementFor(destination, documentPath, newImagePath),
      line,
      syntax,
    });
  };

  const walk = (node: Node) => {
    const start = node.position?.start?.offset;
    const end = node.position?.end?.offset;
    const line = node.position?.start?.line ?? 1;
    if (node.type === 'image' && node.url) {
      addEdit(node.url, start, end, line, 'markdown');
    } else if (node.type === 'imageReference' && node.identifier) {
      const key = node.identifier.toLowerCase();
      const definition = definitions.get(key);
      if (definition) usedDefinitions.add(key);
    } else if (node.type === 'html' && node.value && start !== undefined) {
      const pattern = /(<img\b[^>]*?\bsrc\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
      for (const match of node.value.matchAll(pattern)) {
        const destination = match[2] ?? match[3] ?? match[4];
        if (!destination) continue;
        const valueOffset = match.index + match[1].length +
          (match[2] !== undefined || match[3] !== undefined ? 1 : 0);
        const valueEnd = valueOffset + destination.length;
        addEdit(destination, start + valueOffset, start + valueEnd, line, 'html');
      }
    }
    node.children?.forEach(walk);
  };
  walk(tree);

  for (const key of usedDefinitions) {
    const definition = definitions.get(key);
    if (definition?.url) {
      addEdit(
        definition.url,
        definition.position?.start?.offset,
        definition.position?.end?.offset,
        definition.position?.start?.line ?? 1,
        'definition',
      );
    }
  }

  const edits = [...editsByRange.entries()]
    .map(([range, edit]) => ({ range: range.split(':').map(Number), edit }))
    .sort((a, b) => b.range[0] - a.range[0]);
  let updatedMarkdown = markdown;
  for (const { range: [start, end], edit } of edits) {
    updatedMarkdown = updatedMarkdown.slice(0, start) + edit.replacement + updatedMarkdown.slice(end);
  }

  return {
    updatedMarkdown,
    edits: edits.map(({ edit }) => edit).reverse(),
    skippedReferences,
  };
}
