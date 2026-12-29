import { unified, type PluggableList } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkFrontmatter from 'remark-frontmatter';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeKatex from 'rehype-katex';
import rehypeStringify from 'rehype-stringify';
import {
  DEFAULT_BODY_FONT_FAMILY,
  DEFAULT_CODE_FONT_FAMILY,
  EDITOR_FONT_SIZE_RANGE,
  EDITOR_LINE_HEIGHT_RANGE,
  PARAGRAPH_SPACING_RANGE,
} from '../../types/settings';
import { sanitizeFontFamily } from '../../utils/fontFamily';
import {
  analyzeFrontMatter,
  parseFrontMatterRegion,
  type FrontMatterEntry,
} from './frontMatter';
import {
  hasAnyMarkdownExtension,
  markdownExtensionRehypeHandlers,
  markdownExtensionsRemarkPlugin,
  normalizeMarkdownExtensions,
  type MarkdownExtensionsConfig,
} from './extensions';
import {
  buildPageMarginRules,
  buildTocHtml,
  rehypeCodeLineNumbers,
  rehypeHeadingAnchors,
  rehypeNormalizeInternalLinks,
  type ExportHeading,
} from './exportEnhancements';

export type ExportTheme = 'light' | 'dark' | 'paper';
export type PdfPageSize = 'A4' | 'Letter';

export type ImageSrcResolver = (src: string) => Promise<string | null> | string | null;

export interface ExportTypography {
  fontSize: number;
  lineHeight: number;
  paragraphSpacing: number;
  bodyFontFamily: string;
  codeFontFamily: string;
}

export interface ExportOptions {
  title: string;
  theme: ExportTheme;
  includeFrontMatter?: boolean;
  pageSize?: PdfPageSize;
  marginMm?: number;
  showPageHeader?: boolean;
  typography?: ExportTypography;
  resolveImageSrc?: ImageSrcResolver;
  renderMermaid?: (code: string, theme: 'default' | 'dark') => Promise<{ svg?: string; error?: string }>;
  /** Optional syntax extensions enabled for this export (defaults to GFM only). */
  extensions?: Partial<MarkdownExtensionsConfig> | null;
  /** Include an auto-generated table of contents (HTML/PDF). */
  includeToc?: boolean;
  /** Maximum heading depth included in the TOC (1-6, defaults to 3). */
  tocMaxDepth?: number;
  /** Show CSS-counter line numbers in code blocks (not part of copied text). */
  codeLineNumbers?: boolean;
  /** Print page numbers in the @page bottom margin box. */
  showPageNumbers?: boolean;
  /** Hide the page number on the first page (e.g. cover page). */
  hideFirstPageNumber?: boolean;
  /** Custom page header text; supports {title}, {date}, {page}, {total}. */
  headerTemplate?: string;
  /** Custom page footer text; supports {title}, {date}, {page}, {total}. */
  footerTemplate?: string;
}

export interface ParsedFrontMatter {
  raw: string | null;
  fields: Record<string, string>;
  body: string;
}

const sanitizeSchema: Parameters<typeof rehypeSanitize>[0] = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'details', 'summary', 'mark'],
  attributes: {
    ...defaultSchema.attributes,
    code: [...(defaultSchema.attributes?.code ?? []), 'className'],
    span: [...(defaultSchema.attributes?.span ?? []), 'className'],
    div: [...(defaultSchema.attributes?.div ?? []), 'className'],
  },
  protocols: {
    ...defaultSchema.protocols,
    // Local images are converted to data URLs before sanitization so HTML/PDF
    // exports stay self-contained. Keep this limited to resource URLs.
    src: [...(defaultSchema.protocols?.src ?? []), 'data'],
  },
};

interface HastNode {
  type?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

function rehypeResolveImages(options: { resolveImageSrc?: ImageSrcResolver }) {
  return async (tree: HastNode): Promise<void> => {
    const resolveImageSrc = options.resolveImageSrc;
    if (!resolveImageSrc) return;

    const tasks: Promise<void>[] = [];
    const walk = (node: HastNode) => {
      if (
        node.type === 'element' &&
        node.tagName === 'img' &&
        node.properties &&
        typeof node.properties.src === 'string'
      ) {
        const properties = node.properties;
        const originalSrc = properties.src;
        if (typeof originalSrc !== 'string') {
          node.children?.forEach(walk);
          return;
        }
        tasks.push(
          Promise.resolve(resolveImageSrc(originalSrc))
            .then((resolved) => {
              if (resolved) properties.src = resolved;
            })
            .catch(() => undefined),
        );
      }
      node.children?.forEach(walk);
    };
    walk(tree);
    await Promise.all(tasks);
  };
}

/**
 * rehype-sanitize prefixes `id`/`aria-*` attributes with `user-content-` but
 * leaves fragment hrefs untouched. Rewrite internal links (including GFM
 * footnote references/backlinks) so they target the clobbered ids.
 */
function rehypeResolveClobberedFragmentLinks() {
  return (tree: HastNode): void => {
    const ids = new Set<string>();
    const collectIds = (node: HastNode) => {
      if (
        node.type === 'element' &&
        node.properties &&
        typeof node.properties.id === 'string'
      ) {
        ids.add(node.properties.id);
      }
      node.children?.forEach(collectIds);
    };
    collectIds(tree);

    const rewrite = (node: HastNode) => {
      if (
        node.type === 'element' &&
        node.properties &&
        typeof node.properties.href === 'string'
      ) {
        const href = node.properties.href;
        if (href.startsWith('#') && href.length > 1) {
          const target = href.slice(1);
          if (!ids.has(target) && ids.has(`user-content-${target}`)) {
            node.properties.href = `#user-content-${target}`;
          }
        }
      }
      node.children?.forEach(rewrite);
    };
    rewrite(tree);
  };
}

function formatEntryForSummary(entry: FrontMatterEntry): string {
  if (Array.isArray(entry.value)) return entry.value.join(', ');
  if (typeof entry.value === 'boolean') return entry.value ? 'true' : 'false';
  return String(entry.value);
}

function extractFallbackFields(raw: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || /^\s/.test(line)) continue;
    const separatorIndex = trimmed.indexOf(':');
    if (separatorIndex <= 0) continue;
    const key = trimmed.slice(0, separatorIndex).trim();
    const value = trimmed
      .slice(separatorIndex + 1)
      .trim()
      .replace(/\s+#.*$/, '')
      .replace(/^["']|["']$/g, '');
    if (!key || !value || /^[|>{[]/.test(value)) continue;
    fields[key] = value;
  }
  return fields;
}

export function extractFrontMatter(markdown: string): ParsedFrontMatter {
  const region = parseFrontMatterRegion(markdown);
  if (!region) {
    return { raw: null, fields: {}, body: markdown.replace(/\r\n/g, '\n') };
  }

  const raw = region.raw.replace(/\r\n/g, '\n');
  const analysis = analyzeFrontMatter(region.raw);
  const fields: Record<string, string> = {};
  if (analysis.valid && analysis.editable) {
    for (const entry of analysis.entries) {
      if (entry.key) fields[entry.key] = formatEntryForSummary(entry);
    }
  } else {
    Object.assign(fields, extractFallbackFields(raw));
  }

  return {
    raw,
    fields,
    body: region.body.replace(/\r\n/g, '\n'),
  };
}

export async function markdownToHtmlFragment(
  markdown: string,
  resolveImageSrc?: ImageSrcResolver,
  extensions?: Partial<MarkdownExtensionsConfig> | null,
): Promise<string> {
  return (await renderMarkdownFragment(markdown, resolveImageSrc, extensions, {})).html;
}

async function renderMarkdownFragment(
  markdown: string,
  resolveImageSrc?: ImageSrcResolver,
  extensions?: Partial<MarkdownExtensionsConfig> | null,
  options: { codeLineNumbers?: boolean } = {},
): Promise<{ html: string; headings: ExportHeading[] }> {
  const extensionConfig = normalizeMarkdownExtensions(extensions);
  const extensionPlugins: PluggableList = hasAnyMarkdownExtension(extensionConfig)
    ? [markdownExtensionsRemarkPlugin(extensionConfig)]
    : [];
  const headings: ExportHeading[] = [];
  const enhancementPlugins: PluggableList = options.codeLineNumbers
    ? [rehypeCodeLineNumbers]
    : [];
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkFrontmatter, ['yaml'])
    .use(remarkMath)
    .use(extensionPlugins)
    .use(remarkRehype, {
      allowDangerousHtml: true,
      clobberPrefix: '',
      footnoteLabel: '脚注',
      footnoteBackLabel: (referenceIndex: number, rereferenceIndex: number) =>
        `返回引用 ${referenceIndex + 1}${rereferenceIndex > 1 ? `-${rereferenceIndex}` : ''}`,
      handlers: hasAnyMarkdownExtension(extensionConfig)
        ? (markdownExtensionRehypeHandlers as never)
        : undefined,
    })
    .use(rehypeRaw)
    .use(rehypeResolveImages, { resolveImageSrc })
    .use(rehypeSanitize, sanitizeSchema)
    .use(rehypeResolveClobberedFragmentLinks)
    .use(rehypeHeadingAnchors, headings)
    .use(rehypeNormalizeInternalLinks, headings)
    .use(enhancementPlugins)
    .use(rehypeKatex)
    .use(rehypeStringify);
  const file = await processor.process(markdown);
  return { html: String(file), headings };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function decodeHtmlEntities(html: string): string {
  return html
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

async function replaceMermaidBlocks(
  html: string,
  theme: ExportTheme,
  renderMermaid?: ExportOptions['renderMermaid'],
): Promise<string> {
  if (!renderMermaid) return html;
  const mermaidTheme = theme === 'dark' ? 'dark' : 'default';
  const blockRegex = /<pre><code class="language-mermaid">([\s\S]*?)<\/code><\/pre>/g;
  const matches = Array.from(html.matchAll(blockRegex));
  if (matches.length === 0) return html;

  let output = html;
  for (const match of matches) {
    const fullTag = match[0];
    const rawCode = decodeHtmlEntities(match[1]).trim();
    const rendered = await renderMermaid(rawCode, mermaidTheme);
    if (rendered.svg) {
      output = output.replace(
        fullTag,
        `<div class="mermaid-diagram">${rendered.svg}</div>`,
      );
    } else if (rendered.error) {
      output = output.replace(
        fullTag,
        `<div class="mermaid-error"><strong>Mermaid 语法错误：</strong>${escapeHtml(rendered.error)}<pre><code>${escapeHtml(rawCode)}</code></pre></div>`,
      );
    }
  }
  return output;
}

function clampExportNumber(value: unknown, min: number, max: number, fallback: number): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(min, Math.min(max, numeric));
}

function getThemeStyles(
  theme: ExportTheme,
  pageSize: PdfPageSize,
  marginMm: number,
  typography?: ExportTypography,
  pageChrome?: { showPageNumbers?: boolean; hideFirstPageNumber?: boolean; headerTemplate?: string; footerTemplate?: string; title?: string; date?: string },
): string {
  const fontSize = clampExportNumber(
    typography?.fontSize,
    EDITOR_FONT_SIZE_RANGE.min,
    EDITOR_FONT_SIZE_RANGE.max,
    16,
  );
  const lineHeight = clampExportNumber(
    typography?.lineHeight,
    EDITOR_LINE_HEIGHT_RANGE.min,
    EDITOR_LINE_HEIGHT_RANGE.max,
    1.8,
  );
  const paragraphSpacing = clampExportNumber(
    typography?.paragraphSpacing,
    PARAGRAPH_SPACING_RANGE.min,
    PARAGRAPH_SPACING_RANGE.max,
    1,
  );
  const bodyFontFamily = sanitizeFontFamily(typography?.bodyFontFamily, DEFAULT_BODY_FONT_FAMILY);
  const codeFontFamily = sanitizeFontFamily(typography?.codeFontFamily, DEFAULT_CODE_FONT_FAMILY);
  const palette =
    theme === 'dark'
      ? {
          bg: '#111318',
          surface: '#191c23',
          text: '#e6e8ef',
          muted: '#9ca3af',
          border: '#2b303b',
          accent: '#7c9aff',
        }
      : theme === 'paper'
        ? {
            bg: '#faf8f5',
            surface: '#f2efe9',
            text: '#2c2925',
            muted: '#6e675f',
            border: '#e0dad0',
            accent: '#3b5bdb',
          }
        : {
            bg: '#ffffff',
            surface: '#f7f8fa',
            text: '#202124',
            muted: '#6b7280',
            border: '#e5e7eb',
            accent: '#4f7cff',
          };

  return `
    @page {
      size: ${pageSize};
      margin: ${marginMm}mm;
${buildPageMarginRules({ ...pageChrome, color: palette.muted })}
    }
${pageChrome?.hideFirstPageNumber ? '    @page :first { @bottom-center { content: none; } }' : ''}
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 20px;
      background: ${palette.bg};
      color: ${palette.text};
      font-family: ${bodyFontFamily};
      font-size: ${fontSize}px;
      line-height: ${lineHeight};
    }
    .doc-container {
      max-width: 820px;
      margin: 0 auto;
    }
    .doc-container p {
      margin: 0 0 ${paragraphSpacing}em;
    }
    .doc-meta {
      margin-bottom: 24px;
      padding: 12px 16px;
      background: ${palette.surface};
      border: 1px solid ${palette.border};
      border-radius: 6px;
      font-size: 13px;
      color: ${palette.muted};
    }
    .doc-toc {
      margin: 20px 0 28px;
      padding: 12px 16px;
      background: ${palette.surface};
      border: 1px solid ${palette.border};
      border-radius: 6px;
      font-size: 0.92em;
    }
    .doc-toc-title {
      font-weight: 600;
      margin-bottom: 8px;
    }
    .doc-toc ul {
      margin: 0;
      padding-left: 0;
      list-style: none;
    }
    .doc-toc li {
      margin: 4px 0;
    }
    .doc-toc li.toc-level-1 {
      font-weight: 600;
    }
    .doc-toc li.toc-level-2 {
      padding-left: 1em;
    }
    .doc-toc li.toc-level-3 {
      padding-left: 2em;
    }
    .doc-toc li.toc-level-4 {
      padding-left: 3em;
    }
    .doc-toc li.toc-level-5 {
      padding-left: 4em;
    }
    .doc-toc li.toc-level-6 {
      padding-left: 5em;
    }
    .doc-toc a {
      color: ${palette.text};
      text-decoration: none;
    }
    .doc-toc a:hover {
      color: ${palette.accent};
      text-decoration: underline;
    }
    h1, h2, h3, h4, h5, h6 {
      margin-top: 1.5em;
      margin-bottom: 0.6em;
      line-height: 1.35;
      font-weight: 600;
    }
    h1 { font-size: 1.9em; border-bottom: 1px solid ${palette.border}; padding-bottom: 0.3em; }
    h2 { font-size: 1.5em; }
    h3 { font-size: 1.25em; }
    a { color: ${palette.accent}; text-decoration: none; }
    a:hover { text-decoration: underline; }
    sup {
      line-height: 0;
    }
    sub {
      line-height: 0;
    }
    mark {
      padding: 0 0.15em;
      border-radius: 3px;
      background: ${palette.accent}33;
      color: inherit;
    }
    dl {
      margin: 16px 0;
    }
    dt {
      margin-top: 10px;
      font-weight: 600;
    }
    dt:first-child {
      margin-top: 0;
    }
    dd {
      margin: 4px 0 0 1.5em;
      color: ${palette.muted};
    }
    sup a[data-footnote-ref] {
      color: ${palette.accent};
      font-weight: 600;
      text-decoration: none;
    }
    sup a[data-footnote-ref]:hover {
      text-decoration: underline;
    }
    .footnotes {
      margin-top: 36px;
      padding-top: 16px;
      border-top: 1px solid ${palette.border};
      color: ${palette.muted};
      font-size: 0.9em;
    }
    .footnotes ol {
      margin: 0;
      padding-left: 1.5em;
    }
    .footnotes li {
      margin: 0 0 8px;
    }
    .footnotes li p {
      margin: 0 0 0.4em;
    }
    .footnotes li:last-child p {
      margin-bottom: 0;
    }
    a[data-footnote-backref] {
      margin-left: 4px;
      color: ${palette.accent};
      font-size: 0.85em;
      text-decoration: none;
    }
    a[data-footnote-backref]:hover {
      text-decoration: underline;
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }
    code {
      padding: 0.15em 0.4em;
      border-radius: 4px;
      background: ${palette.surface};
      font-family: ${codeFontFamily};
      font-size: 0.9em;
    }
    pre {
      padding: 14px 16px;
      border-radius: 6px;
      background: ${palette.surface};
      border: 1px solid ${palette.border};
      overflow-x: auto;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    pre code {
      padding: 0;
      background: transparent;
    }
    pre.code-with-line-numbers {
      counter-reset: code-line;
    }
    pre.code-with-line-numbers code {
      display: inline;
    }
    .code-line {
      display: inline;
    }
    .code-line::before {
      counter-increment: code-line;
      content: counter(code-line);
      display: inline-block;
      min-width: 2em;
      margin-right: 1em;
      text-align: right;
      color: ${palette.muted};
      user-select: none;
      -webkit-user-select: none;
    }
    blockquote {
      margin: 16px 0;
      padding: 4px 16px;
      border-left: 3px solid ${palette.accent};
      color: ${palette.muted};
      background: ${palette.surface};
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 16px 0;
    }
    th, td {
      padding: 8px 12px;
      border: 1px solid ${palette.border};
      text-align: left;
    }
    th {
      background: ${palette.surface};
      font-weight: 600;
    }
    img {
      max-width: 100%;
      height: auto;
      border-radius: 4px;
    }
    hr {
      border: none;
      border-top: 1px solid ${palette.border};
      margin: 24px 0;
    }
    .mermaid-diagram {
      margin: 16px 0;
      text-align: center;
      overflow-x: auto;
    }
    .mermaid-error {
      margin: 16px 0;
      padding: 12px;
      border: 1px solid #ef4444;
      border-radius: 6px;
      color: #ef4444;
      font-size: 13px;
    }
    .print-header {
      font-size: 12px;
      color: ${palette.muted};
      border-bottom: 1px solid ${palette.border};
      padding-bottom: 8px;
      margin-bottom: 20px;
      display: flex;
      justify-content: space-between;
    }
    @media print {
      body {
        background: #ffffff !important;
        color: #202124 !important;
        padding: 0;
      }
      h1, h2, h3, h4, h5, h6 {
        break-after: avoid;
        page-break-after: avoid;
      }
      pre, blockquote, table, .mermaid-diagram, .doc-toc {
        break-inside: avoid;
      }
      tr, img {
        break-inside: avoid;
      }
      img {
        max-height: 100vh;
      }
      .footnotes li {
        break-inside: avoid;
      }
    }
  `;
}

export async function buildStandaloneHtml(
  markdown: string,
  options: ExportOptions,
): Promise<string> {
  const fm = extractFrontMatter(markdown);
  const docTitle = fm.fields.title || options.title || 'Markdown Studio Document';
  const pageSize = options.pageSize ?? 'A4';
  const marginMm = options.marginMm ?? 18;

  const rendered = await renderMarkdownFragment(
    fm.body,
    options.resolveImageSrc,
    options.extensions,
    { codeLineNumbers: options.codeLineNumbers },
  );
  let fragment = await replaceMermaidBlocks(rendered.html, options.theme, options.renderMermaid);
  const tocHtml = options.includeToc ? buildTocHtml(rendered.headings, options.tocMaxDepth ?? 3) : '';
  const docDate = fm.fields.date || new Date().toLocaleDateString();

  const metaEntries = Object.entries(fm.fields);
  const metaBlock =
    options.includeFrontMatter !== false && metaEntries.length > 0
      ? `<div class="doc-meta">${metaEntries
          .map(([k, v]) => `<span><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</span>`)
          .join(' &nbsp;·&nbsp; ')}</div>`
      : '';

  const headerBlock = options.showPageHeader
    ? `<div class="print-header"><span>${escapeHtml(docTitle)}</span><span>${escapeHtml(docDate)}</span></div>`
    : '';

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(docTitle)}</title>
  <style>${getThemeStyles(options.theme, pageSize, marginMm, options.typography, {
    showPageNumbers: options.showPageNumbers,
    hideFirstPageNumber: options.hideFirstPageNumber,
    headerTemplate: options.headerTemplate,
    footerTemplate: options.footerTemplate,
    title: docTitle,
    date: docDate,
  })}</style>
</head>
<body>
  <article class="doc-container">
    ${headerBlock}
    ${metaBlock}
    ${tocHtml}
    ${fragment}
  </article>
</body>
</html>`;
}
