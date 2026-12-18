/**
 * A find query may remain active while the user changes documents, but the
 * active match position belongs to one document and must not leak to another.
 */
export function getActiveMatchIndexForTabChange(
  previousTabId: string,
  currentTabId: string,
  currentMatchIndex: number,
): number {
  return previousTabId === currentTabId ? currentMatchIndex : 0;
}
