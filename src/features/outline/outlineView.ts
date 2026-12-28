import type { OutlineItem } from '../../core/markdown/outline';
import { findMatches } from '../../core/markdown/search';
import type { HeadingScrollAnchor } from '../editor/headingScrollSync';

export const OUTLINE_LEVELS = [1, 2, 3, 4, 5, 6] as const;
export const ALL_OUTLINE_LEVELS: number[] = [...OUTLINE_LEVELS];

export interface OutlineFilterOptions {
  query?: string;
  visibleLevels?: ReadonlySet<number> | readonly number[];
}

export interface OutlineTextSegment {
  text: string;
  matched: boolean;
}

/**
 * Normalizes persisted heading level visibility. Missing or fully invalid
 * values fall back to all levels; an explicitly empty array means every level
 * is hidden and is preserved so the UI can explain the empty state.
 */
export function normalizeOutlineVisibleLevels(value: unknown): number[] {
  if (!Array.isArray(value)) return [...ALL_OUTLINE_LEVELS];
  const levels = new Set<number>();
  for (const entry of value) {
    if (
      typeof entry === 'number' &&
      Number.isInteger(entry) &&
      entry >= 1 &&
      entry <= 6
    ) {
      levels.add(entry);
    }
  }
  if (levels.size === 0 && value.length > 0) return [...ALL_OUTLINE_LEVELS];
  return Array.from(levels).sort((left, right) => left - right);
}

export function isOutlineQueryMatch(item: OutlineItem, query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return item.text.toLowerCase().includes(normalized);
}

/**
 * Filters headings by visible levels first, then by a case-insensitive
 * substring query. Keyword-matched results are rendered as a flat list by the
 * panel so matching descendants are never hidden behind unmatched ancestors.
 */
export function filterOutlineItems(
  items: OutlineItem[],
  options: OutlineFilterOptions = {},
): OutlineItem[] {
  const levelSet = options.visibleLevels ? new Set(options.visibleLevels) : null;
  const query = (options.query ?? '').trim();
  return items.filter((item) => {
    if (levelSet && !levelSet.has(item.level)) return false;
    return isOutlineQueryMatch(item, query);
  });
}

export function highlightOutlineText(text: string, query: string): OutlineTextSegment[] {
  if (!text) return [];
  const trimmed = query.trim();
  if (!trimmed) return [{ text, matched: false }];
  const ranges = findMatches(text, trimmed, false, false);
  if (ranges.length === 0) return [{ text, matched: false }];

  const segments: OutlineTextSegment[] = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.from > cursor) {
      segments.push({ text: text.slice(cursor, range.from), matched: false });
    }
    segments.push({ text: text.slice(range.from, range.to), matched: true });
    cursor = range.to;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), matched: false });
  }
  return segments;
}

/** Finds the last heading at or before a 1-based source line. */
export function findActiveOutlineIndexByLine(
  items: OutlineItem[],
  line: number | null | undefined,
): number | null {
  if (items.length === 0 || line == null || !Number.isFinite(line)) return null;
  let active: number | null = null;
  for (let index = 0; index < items.length; index += 1) {
    if (items[index].line <= line) {
      active = index;
    } else {
      break;
    }
  }
  return active;
}

/** Maps a scroll anchor heading index into the current outline array. */
export function resolveActiveOutlineIndex(
  anchor: HeadingScrollAnchor | null | undefined,
  items: OutlineItem[],
): number | null {
  if (!anchor || items.length === 0) return null;
  if (!Number.isInteger(anchor.index) || anchor.index < 0) return null;
  return Math.min(anchor.index, items.length - 1);
}

/** Returns the ids of every heading that has at least one visible child. */
export function collectCollapsibleOutlineIds(items: OutlineItem[]): string[] {
  const stack: OutlineItem[] = [];
  const ids = new Set<string>();
  for (const item of items) {
    while (stack.length > 0 && stack[stack.length - 1].level >= item.level) {
      stack.pop();
    }
    const parent = stack[stack.length - 1];
    if (parent) ids.add(parent.id);
    stack.push(item);
  }
  return Array.from(ids);
}

export function collapseAllOutlineItems(items: OutlineItem[]): Set<string> {
  return new Set(collectCollapsibleOutlineIds(items));
}

export function expandAllOutlineItems(): Set<string> {
  return new Set();
}

export function pruneOutlineCollapsedIds(
  collapsedIds: ReadonlySet<string>,
  items: OutlineItem[],
): Set<string> {
  const validIds = new Set(items.map((item) => item.id));
  return new Set(Array.from(collapsedIds).filter((id) => validIds.has(id)));
}

/** Returns the ancestor heading ids for a heading, from root to direct parent. */
export function getOutlineAncestorIds(items: OutlineItem[], targetId: string): string[] {
  const stack: OutlineItem[] = [];
  for (const item of items) {
    while (stack.length > 0 && stack[stack.length - 1].level >= item.level) {
      stack.pop();
    }
    if (item.id === targetId) return stack.map((ancestor) => ancestor.id);
    stack.push(item);
  }
  return [];
}

/** Computes nesting depth for each heading in document order. */
export function getOutlineDepthMap(items: OutlineItem[]): Map<string, number> {
  const stack: OutlineItem[] = [];
  const depths = new Map<string, number>();
  for (const item of items) {
    while (stack.length > 0 && stack[stack.length - 1].level >= item.level) {
      stack.pop();
    }
    depths.set(item.id, stack.length);
    stack.push(item);
  }
  return depths;
}
