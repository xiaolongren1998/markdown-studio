import { normalizeHeadingAnchor } from './headingAnchor';

interface HastNode {
  type?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
  value?: string;
}

export interface ExportHeading {
  level: number;
  id: string;
  text: string;
}

export const PAGE_TEMPLATE_MAX_LENGTH = 200;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function nodeText(node: HastNode): string {
  if (node.type === 'text') return node.value ?? '';
  return (node.children ?? []).map(nodeText).join('');
}

function headingLevel(tagName?: string): number | null {
  if (!tagName) return null;
  const match = /^h([1-6])$/i.exec(tagName);
  return match ? Number(match[1]) : null;
}

export function slugifyHeadingText(text: string): string {
  const base = normalizeHeadingAnchor(text)
    .replace(/[^\p{L}\p{N}\-_.]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return base || 'section';
}

/** Assign stable, unique ids to h1-h6 elements and collect them for the TOC. */
export function rehypeHeadingAnchors(headings: ExportHeading[]) {
  return (tree: HastNode): void => {
    const used = new Set<string>();
    const isFootnoteSection = (node: HastNode) =>
      node.tagName === 'section' &&
      (node.properties?.['data-footnotes'] !== undefined ||
        node.properties?.dataFootnotes !== undefined ||
        readClassNames(node).includes('footnotes'));
    const walk = (node: HastNode, inFootnoteSection = false) => {
      const insideFootnotes = inFootnoteSection || isFootnoteSection(node);
      const level = headingLevel(node.tagName);
      if (level && !insideFootnotes) {
        const text = nodeText(node).trim();
        const base = slugifyHeadingText(text);
        let id = base;
        let suffix = 2;
        while (used.has(id)) {
          id = `${base}-${suffix}`;
          suffix += 1;
        }
        used.add(id);
        node.properties = { ...(node.properties ?? {}), id };
        headings.push({ level, id, text });
      }
      node.children?.forEach((child) => walk(child, insideFootnotes));
    };
    walk(tree);
  };
}

/** Rewrite `#标题` style internal links to the heading's generated anchor id. */
export function rehypeNormalizeInternalLinks(headings: ExportHeading[]) {
  return (tree: HastNode): void => {
    const ids = new Set<string>();
    const collectIds = (node: HastNode) => {
      const id = node.properties?.id;
      if (typeof id === 'string') ids.add(id);
      node.children?.forEach(collectIds);
    };
    collectIds(tree);
    const byAnchor = new Map<string, string>();
    for (const heading of headings) {
      byAnchor.set(heading.id, heading.id);
      const normalized = normalizeHeadingAnchor(heading.text);
      if (normalized && !byAnchor.has(normalized)) byAnchor.set(normalized, heading.id);
    }

    const rewrite = (node: HastNode) => {
      if (node.tagName === 'a' && typeof node.properties?.href === 'string') {
        const href = node.properties.href;
        if (href.startsWith('#') && href.length > 1) {
          const rawTarget = href.slice(1);
          let decoded = rawTarget;
          try {
            decoded = decodeURIComponent(rawTarget);
          } catch {
            decoded = rawTarget;
          }
          if (!ids.has(rawTarget) && !ids.has(decoded)) {
            const mapped = byAnchor.get(normalizeHeadingAnchor(decoded));
            if (mapped) node.properties.href = `#${mapped}`;
          }
        }
      }
      node.children?.forEach(rewrite);
    };
    rewrite(tree);
  };
}

function readClassNames(node: HastNode): string[] {  const value = node.properties?.className;
  if (Array.isArray(value)) return value.map((entry) => String(entry));
  if (typeof value === 'string') return value.split(/\s+/).filter(Boolean);
  return [];
}

/**
 * Wrap each code line in a span so CSS counters can render line numbers without
 * adding number text to the DOM (copied/selected text stays unaffected).
 */
export function rehypeCodeLineNumbers() {
  return (tree: HastNode): void => {
    const walk = (node: HastNode) => {
      if (node.tagName === 'pre' && node.children) {
        const code = node.children.find(
          (child) => child.type === 'element' && child.tagName === 'code',
        );
        if (code) {
          const classNames = readClassNames(code);
          const isMermaid = classNames.some((name) => /language-mermaid|^mermaid$/i.test(name));
          const text = nodeText(code);
          if (!isMermaid && text.length > 0) {
            const lines = text.split('\n');
            const children: HastNode[] = [];
            lines.forEach((line, index) => {
              if (index > 0) children.push({ type: 'text', value: '\n' });
              children.push({
                type: 'element',
                tagName: 'span',
                properties: { className: ['code-line'] },
                children: line ? [{ type: 'text', value: line }] : [],
              });
            });
            code.children = children;
            const preClasses = readClassNames(node);
            node.properties = {
              ...(node.properties ?? {}),
              className: [...preClasses, 'code-with-line-numbers'],
            };
          }
        }
        return;
      }
      node.children?.forEach(walk);
    };
    walk(tree);
  };
}

export function buildTocHtml(headings: ExportHeading[], maxDepth = 3): string {
  const safeDepth = Number.isFinite(maxDepth) ? Math.max(1, Math.min(6, Math.trunc(maxDepth))) : 3;
  const items = headings.filter((heading) => heading.level <= safeDepth);
  if (items.length === 0) return '';
  const entries = items
    .map(
      (heading) =>
        `    <li class="toc-level-${heading.level}"><a href="#${escapeHtml(heading.id)}">${escapeHtml(heading.text)}</a></li>`,
    )
    .join('\n');
  return `<nav class="doc-toc" aria-label="目录">
  <div class="doc-toc-title">目录</div>
  <ul>
${entries}
  </ul>
</nav>`;
}

export function sanitizePageTemplate(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, PAGE_TEMPLATE_MAX_LENGTH);
}

function stripControlCharacters(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ');
}

function escapeCssString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * Convert a template with {title}/{date}/{page}/{total} placeholders into a CSS
 * `content` value using `counter(page)`/`counter(pages)` for page numbers.
 */
export function buildCssContentValue(
  template: string,
  values: { title: string; date: string },
): string {
  const tokens: string[] = [];
  const pushLiteral = (text: string) => {
    const cleaned = stripControlCharacters(text);
    if (!cleaned) return;
    tokens.push(`"${escapeCssString(cleaned)}"`);
  };
  const pushReplacement = (key: 'title' | 'date' | 'page' | 'total') => {
    if (key === 'page') tokens.push('counter(page)');
    else if (key === 'total') tokens.push('counter(pages)');
    else pushLiteral(key === 'title' ? values.title : values.date);
  };

  const regex = /\{(title|date|page|total)\}/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null = regex.exec(template);
  while (match) {
    pushLiteral(template.slice(lastIndex, match.index));
    pushReplacement(match[1] as 'title' | 'date' | 'page' | 'total');
    lastIndex = match.index + match[0].length;
    match = regex.exec(template);
  }
  pushLiteral(template.slice(lastIndex));
  return tokens.length > 0 ? tokens.join(' ') : '""';
}

export interface PageChromeOptions {
  showPageNumbers?: boolean;
  headerTemplate?: string;
  footerTemplate?: string;
  title?: string;
  date?: string;
  color?: string;
}

/** Build @page margin-box rules for PDF/print headers, footers and page numbers. */
export function buildPageMarginRules(options: PageChromeOptions): string {
  const header = sanitizePageTemplate(options.headerTemplate);
  const footer = sanitizePageTemplate(options.footerTemplate);
  const values = {
    title: sanitizePageTemplate(options.title),
    date: sanitizePageTemplate(options.date),
  };
  const color = options.color ?? '#6b7280';
  const rules: string[] = [];
  if (header) {
    rules.push(
      `    @top-center { content: ${buildCssContentValue(header, values)}; font-size: 10px; color: ${color}; }`,
    );
  }
  if (footer) {
    rules.push(
      `    @bottom-center { content: ${buildCssContentValue(footer, values)}; font-size: 10px; color: ${color}; }`,
    );
  } else if (options.showPageNumbers) {
    rules.push(
      `    @bottom-center { content: "第 " counter(page) " 页 / 共 " counter(pages) " 页"; font-size: 10px; color: ${color}; }`,
    );
  }
  return rules.join('\n');
}
