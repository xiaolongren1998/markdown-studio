import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkFrontmatter from 'remark-frontmatter';
import remarkMath from 'remark-math';
import remarkStringify from 'remark-stringify';
import type { Root } from 'mdast';

export function normalizeMarkdownLineEndings(markdown: string): string {
  return markdown.replace(/\r\n/g, '\n');
}

/**
 * Shared remark pipeline used by the Markdown adapter and standalone
 * analysis modules so syntax support stays consistent across features.
 */
export const markdownProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkFrontmatter, ['yaml'])
  .use(remarkMath)
  .use(remarkStringify, {
    bullet: '-',
    emphasis: '*',
    strong: '*',
    fence: '`',
    fences: true,
    listItemIndent: 'one',
  });

/** Parse Markdown with the same syntax extensions the editor adapter uses. */
export function parseMarkdownAst(markdown: string): Root {
  return markdownProcessor.parse(normalizeMarkdownLineEndings(markdown)) as Root;
}
