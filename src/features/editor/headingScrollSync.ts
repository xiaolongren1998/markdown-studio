export interface HeadingScrollAnchor {
  index: number;
  progress: number;
}

/**
 * Finds the heading section containing a scroll position. Positions must be
 * sorted in document order and expressed in the scroll container's content
 * coordinate system.
 */
export function getHeadingScrollAnchor(
  scrollTop: number,
  headingPositions: number[],
  maxScrollTop: number,
): HeadingScrollAnchor | null {
  if (headingPositions.length === 0) return null;
  if (scrollTop < headingPositions[0]) return null;

  const lastIndex = headingPositions.length - 1;
  for (let index = 0; index <= lastIndex; index += 1) {
    const start = headingPositions[index];
    const end = headingPositions[index + 1] ?? Math.max(start, maxScrollTop);
    if (scrollTop <= end || index === lastIndex) {
      const range = end - start;
      const progress = range > 0 ? (scrollTop - start) / range : 0;
      return { index, progress: Math.max(0, Math.min(1, progress)) };
    }
  }
  return null;
}

/** Maps a heading section anchor into another pane's heading positions. */
export function getScrollTopForHeadingAnchor(
  anchor: HeadingScrollAnchor,
  headingPositions: number[],
  maxScrollTop: number,
): number | null {
  const start = headingPositions[anchor.index];
  if (start === undefined) return null;

  const end = headingPositions[anchor.index + 1] ?? Math.max(start, maxScrollTop);
  const progress = Number.isFinite(anchor.progress)
    ? Math.max(0, Math.min(1, anchor.progress))
    : 0;
  return start + (end - start) * progress;
}
