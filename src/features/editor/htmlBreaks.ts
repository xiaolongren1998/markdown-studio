import { $remark } from '@milkdown/kit/utils';

interface MutableRemarkNode {
  type?: string;
  value?: unknown;
  children?: unknown[];
}

const BREAK_TAG_PATTERN = /(<br\s*\/?\s*>)/gi;
const BREAK_TAG_ONLY_PATTERN = /^<br\s*\/?\s*>$/i;

/**
 * Milkdown's CommonMark preset keeps authored HTML <br> tags as raw HTML.
 * Convert only br void elements to mdast break nodes so ProseMirror renders
 * them as real hard line breaks, including inside GFM table cells.
 * Other HTML remains untouched.
 */
function transformHtmlBreaks(tree: { children?: unknown[] }): void {
  if (!Array.isArray(tree.children)) return;

  const nextChildren: unknown[] = [];
  for (const child of tree.children) {
    if (!child || typeof child !== 'object') {
      nextChildren.push(child);
      continue;
    }

    const node = child as MutableRemarkNode;
    if (Array.isArray(node.children)) {
      transformHtmlBreaks(node as { children?: unknown[] });
    }

    if (node.type !== 'html' || typeof node.value !== 'string') {
      nextChildren.push(child);
      continue;
    }

    const parts = node.value.split(BREAK_TAG_PATTERN);
    if (parts.length === 1) {
      nextChildren.push(child);
      continue;
    }

    for (const part of parts) {
      if (!part) continue;
      if (BREAK_TAG_ONLY_PATTERN.test(part)) {
        nextChildren.push({ type: 'break' });
      } else {
        nextChildren.push({ ...node, value: part });
      }
    }
  }

  tree.children = nextChildren;
}

export const htmlBreakPlugin = $remark('markdownStudioHtmlBreak', () => () => (tree) => {
  transformHtmlBreaks(tree);
});
