import type { OutlineItem } from './outline';

/** Normalize a heading label or link anchor to a comparable slug. */
export function normalizeHeadingAnchor(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[`*_~[\]()#]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Find the outline item matching a Markdown link anchor. */
export function findOutlineItemByAnchor(items: OutlineItem[], anchor: string): OutlineItem | null {
  const target = normalizeHeadingAnchor(anchor);
  if (!target) return null;
  return items.find((item) => normalizeHeadingAnchor(item.text) === target) ?? null;
}
