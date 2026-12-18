import { describe, expect, it } from 'vitest';
import type { OutlineItem } from '../../src/core/markdown/outline';
import { buildOutlineTree } from '../../src/core/markdown/outlineTree';

const heading = (id: string, level: number): OutlineItem => ({
  id,
  level,
  text: id,
  line: 1,
});

describe('buildOutlineTree', () => {
  it('nests headings under the nearest preceding heading with a lower level', () => {
    const tree = buildOutlineTree([
      heading('h1', 1),
      heading('h2', 2),
      heading('h3', 3),
      heading('h2b', 2),
      heading('h1b', 1),
    ]);

    expect(tree.map((node) => node.item.id)).toEqual(['h1', 'h1b']);
    expect(tree[0].children.map((node) => node.item.id)).toEqual(['h2', 'h2b']);
    expect(tree[0].children[0].children.map((node) => node.item.id)).toEqual(['h3']);
    expect(tree[1].children).toEqual([]);
  });

  it('handles skipped heading levels without creating phantom nodes', () => {
    const tree = buildOutlineTree([
      heading('h1', 1),
      heading('h4', 4),
      heading('h6', 6),
      heading('h2', 2),
    ]);

    expect(tree).toHaveLength(1);
    expect(tree[0].children[0].item.id).toBe('h4');
    expect(tree[0].children[0].children[0].item.id).toBe('h6');
    expect(tree[0].children[1].item.id).toBe('h2');
  });

  it('returns an empty tree for an empty outline', () => {
    expect(buildOutlineTree([])).toEqual([]);
  });
});
