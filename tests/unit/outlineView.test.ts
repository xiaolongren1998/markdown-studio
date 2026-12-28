import { describe, expect, it } from 'vitest';
import type { OutlineItem } from '../../src/core/markdown/outline';
import {
  ALL_OUTLINE_LEVELS,
  collapseAllOutlineItems,
  collectCollapsibleOutlineIds,
  expandAllOutlineItems,
  filterOutlineItems,
  findActiveOutlineIndexByLine,
  getOutlineAncestorIds,
  getOutlineDepthMap,
  highlightOutlineText,
  normalizeOutlineVisibleLevels,
  pruneOutlineCollapsedIds,
  resolveActiveOutlineIndex,
} from '../../src/features/outline/outlineView';

const item = (id: string, level: number, line: number, text = id): OutlineItem => ({
  id,
  level,
  line,
  text,
});

const items: OutlineItem[] = [
  item('h1', 1, 1, 'Introduction'),
  item('h2', 2, 5, '中文标题'),
  item('h3', 3, 9, 'Deep Needle'),
  item('h2b', 2, 15, 'Another section'),
  item('h1b', 1, 20, 'Needle intro'),
];

describe('outline view helpers', () => {
  it('normalizes persisted visible levels', () => {
    expect(normalizeOutlineVisibleLevels(undefined)).toEqual(ALL_OUTLINE_LEVELS);
    expect(normalizeOutlineVisibleLevels('bad')).toEqual(ALL_OUTLINE_LEVELS);
    expect(normalizeOutlineVisibleLevels([3, 1, 3, 9, 0, '2', 1.5])).toEqual([1, 3]);
    expect(normalizeOutlineVisibleLevels([9, -1])).toEqual(ALL_OUTLINE_LEVELS);
    expect(normalizeOutlineVisibleLevels([])).toEqual([]);
  });

  it('filters headings by level and case-insensitive keyword', () => {
    expect(filterOutlineItems(items, { visibleLevels: [1, 2] }).map((entry) => entry.id))
      .toEqual(['h1', 'h2', 'h2b', 'h1b']);
    expect(filterOutlineItems(items, { query: '  needle ' }).map((entry) => entry.id))
      .toEqual(['h3', 'h1b']);
    expect(filterOutlineItems(items, { query: '中文' }).map((entry) => entry.id))
      .toEqual(['h2']);
    expect(filterOutlineItems(items, { query: 'needle', visibleLevels: [1] }).map((entry) => entry.id))
      .toEqual(['h1b']);
    expect(filterOutlineItems(items, { query: 'missing' })).toEqual([]);
    expect(filterOutlineItems(items, {})).toHaveLength(5);
  });

  it('splits text into highlighted and plain segments', () => {
    expect(highlightOutlineText('Needle needle NEEDLE', 'needle')).toEqual([
      { text: 'Needle', matched: true },
      { text: ' ', matched: false },
      { text: 'needle', matched: true },
      { text: ' ', matched: false },
      { text: 'NEEDLE', matched: true },
    ]);
    expect(highlightOutlineText('Deep Needle', '')).toEqual([
      { text: 'Deep Needle', matched: false },
    ]);
    expect(highlightOutlineText('没有匹配', 'needle')).toEqual([
      { text: '没有匹配', matched: false },
    ]);
    expect(highlightOutlineText('', 'needle')).toEqual([]);
  });

  it('finds the active heading by source line', () => {
    expect(findActiveOutlineIndexByLine(items, null)).toBeNull();
    expect(findActiveOutlineIndexByLine(items, 0)).toBeNull();
    expect(findActiveOutlineIndexByLine(items, 1)).toBe(0);
    expect(findActiveOutlineIndexByLine(items, 4)).toBe(0);
    expect(findActiveOutlineIndexByLine(items, 5)).toBe(1);
    expect(findActiveOutlineIndexByLine(items, 14)).toBe(2);
    expect(findActiveOutlineIndexByLine(items, 999)).toBe(4);
    expect(findActiveOutlineIndexByLine([], 5)).toBeNull();
  });

  it('resolves scroll anchor indices against the current outline', () => {
    expect(resolveActiveOutlineIndex(null, items)).toBeNull();
    expect(resolveActiveOutlineIndex({ index: 2, progress: 0.5 }, items)).toBe(2);
    expect(resolveActiveOutlineIndex({ index: 9, progress: 0 }, items)).toBe(4);
    expect(resolveActiveOutlineIndex({ index: -1, progress: 0 }, items)).toBeNull();
    expect(resolveActiveOutlineIndex({ index: 0, progress: 0 }, [])).toBeNull();
  });

  it('collapses and expands headings, pruning stale ids', () => {
    expect(collectCollapsibleOutlineIds(items)).toEqual(['h1', 'h2']);
    expect(Array.from(collapseAllOutlineItems(items))).toEqual(['h1', 'h2']);
    expect(Array.from(expandAllOutlineItems())).toEqual([]);
    expect(
      Array.from(pruneOutlineCollapsedIds(new Set(['h1', 'ghost']), items)),
    ).toEqual(['h1']);
  });

  it('computes ancestors and depths for nested headings', () => {
    expect(getOutlineAncestorIds(items, 'h1')).toEqual([]);
    expect(getOutlineAncestorIds(items, 'h2')).toEqual(['h1']);
    expect(getOutlineAncestorIds(items, 'h3')).toEqual(['h1', 'h2']);
    expect(getOutlineAncestorIds(items, 'h2b')).toEqual(['h1']);
    expect(getOutlineAncestorIds(items, 'h1b')).toEqual([]);
    expect(getOutlineAncestorIds(items, 'missing')).toEqual([]);

    const depths = getOutlineDepthMap(items);
    expect(depths.get('h1')).toBe(0);
    expect(depths.get('h2')).toBe(1);
    expect(depths.get('h3')).toBe(2);
    expect(depths.get('h2b')).toBe(1);
    expect(depths.get('h1b')).toBe(0);
  });
});
