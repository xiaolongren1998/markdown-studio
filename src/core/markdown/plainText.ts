import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkFrontmatter from 'remark-frontmatter';
import remarkMath from 'remark-math';

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  ordered?: boolean | null;
  start?: number | null;
  url?: string;
  alt?: string | null;
  label?: string | null;
}

const plainTextProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkFrontmatter, ['yaml'])
  .use(remarkMath);

function stripHtmlTags(value: string): string {
  return value.replace(/<[^>]*>/g, '');
}

function renderInlineChildren(node: MdNode): string {
  return (node.children ?? []).map(renderInline).join('');
}

function renderInline(node: MdNode): string {
  switch (node.type) {
    case 'text':
    case 'inlineCode':
    case 'math':
      return node.value ?? '';
    case 'break':
      return '\n';
    case 'image':
    case 'imageReference':
      return node.alt ?? '';
    case 'footnoteReference':
      return node.label ? `[${node.label}]` : '';
    case 'link': {
      const label = renderInlineChildren(node);
      const url = node.url ?? '';
      if (!url) return label;
      if (!label.trim()) return url;
      return label === url ? label : `${label} (${url})`;
    }
    case 'html':
      return stripHtmlTags(node.value ?? '');
    default:
      if (node.children) return renderInlineChildren(node);
      return node.value ?? '';
  }
}

function renderBlock(node: MdNode): string {
  switch (node.type) {
    case 'paragraph':
    case 'heading':
    case 'tableRow':
    case 'tableCell':
      return renderInlineChildren(node);
    case 'thematicBreak':
      return '';
    case 'code':
    case 'math':
      return node.value ?? '';
    case 'blockquote':
      return renderBlocks(node.children ?? [])
        .map((block) =>
          block
            .split('\n')
            .map((line) => (line ? `  ${line}` : ''))
            .join('\n'),
        )
        .join('\n\n');
    case 'list': {
      const ordered = Boolean(node.ordered);
      const start = typeof node.start === 'number' ? node.start : 1;
      return (node.children ?? [])
        .map((item, index) => {
          const marker = ordered ? `${start + index}. ` : '• ';
          const body = renderBlocks(item.children ?? []).join('\n\n');
          return body ? `${marker}${body}` : marker.trimEnd();
        })
        .join('\n');
    }
    case 'listItem':
      return renderBlocks(node.children ?? []).join('\n\n');
    case 'table': {
      return (node.children ?? [])
        .map((row) =>
          (row.children ?? [])
            .map((cell) => renderInlineChildren(cell).replace(/\s+/g, ' ').trim())
            .join(' | '),
        )
        .join('\n');
    }
    case 'footnoteDefinition': {
      const label = node.label ?? '';
      const body = renderBlocks(node.children ?? []).join('\n\n');
      return label ? `[${label}] ${body}` : body;
    }
    case 'html':
      return stripHtmlTags(node.value ?? '');
    case 'text':
      return node.value ?? '';
    default:
      if (node.children) return renderBlocks(node.children).join('\n\n');
      return node.value ?? '';
  }
}

function renderBlocks(children: MdNode[]): string[] {
  const blocks: string[] = [];
  for (const child of children) {
    if (child.type === 'yaml' || child.type === 'toml' || child.type === 'definition') continue;
    const text = renderBlock(child);
    if (text.length > 0) blocks.push(text);
  }
  return blocks;
}

/**
 * Convert Markdown into plain text suitable for the plain-text clipboard:
 * headings, lists, emphasis, links, code blocks, tables and images lose their
 * Markdown syntax while code block contents and line breaks stay intact.
 */
export function markdownToPlainText(markdown: string): string {
  if (!markdown.trim()) return '';
  const tree = plainTextProcessor.parse(markdown) as unknown as MdNode;
  return renderBlocks(tree.children ?? []).join('\n\n').trimEnd();
}
