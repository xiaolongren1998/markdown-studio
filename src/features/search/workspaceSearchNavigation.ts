import { findMatches } from '../../core/markdown/search';

/**
 * Returns the zero-based occurrence index for the first query match on a
 * one-based Markdown line. null means the requested line has no match.
 */
export function findMatchIndexOnLine(
  markdown: string,
  query: string,
  lineNumber: number,
  caseSensitive = false,
  wholeWord = false,
): number | null {
  if (!query || !Number.isInteger(lineNumber) || lineNumber < 1) return null;

  const matches = findMatches(markdown, query, caseSensitive, wholeWord);
  if (matches.length === 0) return null;

  let currentLine = 1;
  let scannedTo = 0;

  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index];
    while (scannedTo < match.from) {
      if (markdown.charCodeAt(scannedTo) === 10) currentLine += 1;
      scannedTo += 1;
    }

    if (currentLine === lineNumber) return index;
    if (currentLine > lineNumber) return null;
  }

  return null;
}
