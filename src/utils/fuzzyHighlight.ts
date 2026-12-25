export interface FuzzyHighlightSegment {
  text: string;
  matched: boolean;
}

function fuzzySubsequencePositions(text: string, query: string): number[] {
  if (!query) return [];
  const positions: number[] = [];
  let textIndex = 0;
  let queryIndex = 0;
  while (textIndex < text.length && queryIndex < query.length) {
    if (text[textIndex] === query[queryIndex]) {
      positions.push(textIndex);
      queryIndex += 1;
    }
    textIndex += 1;
  }
  return queryIndex === query.length ? positions : [];
}

/**
 * Split `text` into matched / unmatched segments for a query. Substring
 * occurrences win; when the query only matches as a subsequence, contiguous
 * runs of matched characters are highlighted.
 */
export function getFuzzyHighlightSegments(text: string, query: string): FuzzyHighlightSegment[] {
  if (!text) return [];
  const normalizedQuery = query.trim().replace(/\\/g, '/');
  if (!normalizedQuery) return [{ text, matched: false }];
  const lowerText = text.toLocaleLowerCase();
  const lowerQuery = normalizedQuery.toLocaleLowerCase();
  const ranges: Array<{ from: number; to: number }> = [];

  let cursor = 0;
  while (cursor < lowerText.length) {
    const index = lowerText.indexOf(lowerQuery, cursor);
    if (index === -1) break;
    ranges.push({ from: index, to: index + lowerQuery.length });
    cursor = index + lowerQuery.length;
  }
  if (ranges.length === 0) {
    const positions = fuzzySubsequencePositions(lowerText, lowerQuery);
    if (positions.length > 0) {
      let start = positions[0];
      let previous = positions[0];
      for (let index = 1; index < positions.length; index += 1) {
        if (positions[index] === previous + 1) {
          previous = positions[index];
          continue;
        }
        ranges.push({ from: start, to: previous + 1 });
        start = positions[index];
        previous = positions[index];
      }
      ranges.push({ from: start, to: previous + 1 });
    }
  }
  if (ranges.length === 0) return [{ text, matched: false }];

  const segments: FuzzyHighlightSegment[] = [];
  let last = 0;
  for (const range of ranges) {
    if (range.from > last) {
      segments.push({ text: text.slice(last, range.from), matched: false });
    }
    segments.push({ text: text.slice(range.from, range.to), matched: true });
    last = range.to;
  }
  if (last < text.length) {
    segments.push({ text: text.slice(last), matched: false });
  }
  return segments;
}
