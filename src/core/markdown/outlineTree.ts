import type { OutlineItem } from './outline';

export interface OutlineTreeNode {
  item: OutlineItem;
  children: OutlineTreeNode[];
}

/**
 * Builds a heading tree while tolerating skipped heading levels.
 * A heading becomes a child of the nearest preceding heading with a lower level.
 */
export function buildOutlineTree(items: OutlineItem[]): OutlineTreeNode[] {
  const roots: OutlineTreeNode[] = [];
  const stack: OutlineTreeNode[] = [];

  for (const item of items) {
    const node: OutlineTreeNode = { item, children: [] };

    while (stack.length > 0 && stack[stack.length - 1].item.level >= item.level) {
      stack.pop();
    }

    const parent = stack[stack.length - 1];
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }

    stack.push(node);
  }

  return roots;
}
