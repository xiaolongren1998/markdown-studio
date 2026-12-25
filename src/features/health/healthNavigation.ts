import type { OutlineItem } from '../../core/markdown/outline';

/**
 * Pick the closest heading at or before the target line so WYSIWYG mode can
 * scroll to the surrounding section when exact line positioning is unavailable.
 */
export function findNearestHeadingAtOrBefore(
  items: OutlineItem[],
  line: number,
): OutlineItem | null {
  if (items.length === 0) return null;
  const targetLine = Math.max(1, Math.floor(line));
  let candidate: OutlineItem | null = null;
  for (const item of items) {
    if (item.line <= targetLine && (!candidate || item.line >= candidate.line)) {
      candidate = item;
    }
  }
  return candidate ?? items[0];
}
