import type { OutlineItem } from '../../core/markdown/outline';

export interface OutlineChangeRange {
  oldFromLine: number;
  oldToLine: number;
  newFromLine: number;
  newToLine: number;
  removedText: string;
  insertedText: string;
  newLineTexts: string[];
}

/**
 * Rebuild the outline only when a transaction can change heading structure,
 * heading text, or line numbers. Ordinary edits in paragraph text do not
 * invalidate cached heading metadata.
 */
export function shouldRefreshOutline(
  changes: OutlineChangeRange[],
  outline: OutlineItem[],
): boolean {
  if (changes.length === 0) return false;

  const headingLines = new Set(outline.map((item) => item.line));
  const atxHeading = /^ {0,3}#{1,6}\s+/;

  return changes.some((change) => {
    if (
      change.oldFromLine !== change.oldToLine ||
      change.newFromLine !== change.newToLine ||
      change.removedText.includes('\n') ||
      change.insertedText.includes('\n')
    ) {
      return true;
    }

    if (headingLines.has(change.oldFromLine) || headingLines.has(change.newFromLine)) {
      return true;
    }

    return change.newLineTexts.some((line) => atxHeading.test(line));
  });
}
