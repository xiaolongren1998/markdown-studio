export interface FindMatchRange {
  from: number;
  to: number;
}

function findInHaystack(
  haystack: string,
  needle: string,
): FindMatchRange[] {
  if (!needle) return [];
  const matches: FindMatchRange[] = [];
  let idx = haystack.indexOf(needle);
  while (idx !== -1) {
    matches.push({ from: idx, to: idx + needle.length });
    idx = haystack.indexOf(needle, idx + Math.max(1, needle.length));
  }
  return matches;
}

function countInHaystack(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let idx = haystack.indexOf(needle);
  while (idx !== -1) {
    count += 1;
    idx = haystack.indexOf(needle, idx + Math.max(1, needle.length));
  }
  return count;
}

export function findMatches(
  text: string,
  query: string,
  caseSensitive = false,
): FindMatchRange[] {
  if (!query) return [];
  return findInHaystack(
    caseSensitive ? text : text.toLowerCase(),
    caseSensitive ? query : query.toLowerCase(),
  );
}

/**
 * Creates a document-scoped matcher. Case-folded document text is computed
 * lazily and reused while the query changes, avoiding a full lowercase copy
 * for every keystroke in the FindReplaceBar.
 */
/**
 * Creates a document-scoped counter for UI states that only need the number
 * of matches. Unlike createFindMatcher, this avoids allocating one range
 * object per match while the user is typing a query.
 */
export function createFindMatchCounter(text: string): (
  query: string,
  caseSensitive?: boolean,
) => number {
  let lowercasedText: string | undefined;
  return (query, caseSensitive = false) => {
    if (!query) return 0;
    if (caseSensitive) return countInHaystack(text, query);
    lowercasedText ??= text.toLowerCase();
    return countInHaystack(lowercasedText, query.toLowerCase());
  };
}

export function createFindMatcher(text: string): (
  query: string,
  caseSensitive?: boolean,
) => FindMatchRange[] {
  let lowercasedText: string | undefined;
  return (query, caseSensitive = false) => {
    if (!query) return [];
    if (caseSensitive) return findInHaystack(text, query);
    lowercasedText ??= text.toLowerCase();
    return findInHaystack(lowercasedText, query.toLowerCase());
  };
}

export function replaceAllMatchesFromRanges(
  text: string,
  matches: FindMatchRange[],
  replacement: string,
): { nextText: string; count: number } {
  if (matches.length === 0) {
    return { nextText: text, count: 0 };
  }

  let result = '';
  let cursor = 0;
  for (const match of matches) {
    if (
      !Number.isInteger(match.from) ||
      !Number.isInteger(match.to) ||
      match.from < cursor ||
      match.to < match.from ||
      match.to > text.length
    ) {
      throw new RangeError('Replacement ranges must be ordered, non-overlapping, and within the source text');
    }
    result += text.slice(cursor, match.from) + replacement;
    cursor = match.to;
  }
  result += text.slice(cursor);

  return { nextText: result, count: matches.length };
}

export function replaceAllMatches(
  text: string,
  query: string,
  replacement: string,
  caseSensitive = false,
): { nextText: string; count: number } {
  return replaceAllMatchesFromRanges(
    text,
    findMatches(text, query, caseSensitive),
    replacement,
  );
}

export function replaceSingleMatch(
  text: string,
  match: FindMatchRange,
  replacement: string,
): string {
  return text.slice(0, match.from) + replacement + text.slice(match.to);
}
