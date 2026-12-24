export interface FindMatchRange {
  from: number;
  to: number;
}

function isAsciiWordChar(char: string | undefined): boolean {
  if (!char) return false;
  const code = char.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95
  );
}

/**
 * Matches only treat ASCII letters, digits and underscore as word characters.
 * CJK and other non-ASCII characters act as boundaries so searching Chinese
 * text keeps behaving like ordinary substring search.
 */
export function isWholeWordMatch(haystack: string, start: number, needle: string): boolean {
  if (!needle) return false;
  const end = start + needle.length;
  if (isAsciiWordChar(needle[0]) && isAsciiWordChar(haystack[start - 1])) return false;
  if (isAsciiWordChar(needle[needle.length - 1]) && isAsciiWordChar(haystack[end])) return false;
  return true;
}

function findInHaystack(
  haystack: string,
  needle: string,
  wholeWord = false,
): FindMatchRange[] {
  if (!needle) return [];
  const matches: FindMatchRange[] = [];
  let idx = haystack.indexOf(needle);
  while (idx !== -1) {
    if (!wholeWord || isWholeWordMatch(haystack, idx, needle)) {
      matches.push({ from: idx, to: idx + needle.length });
      idx = haystack.indexOf(needle, idx + Math.max(1, needle.length));
    } else {
      idx = haystack.indexOf(needle, idx + 1);
    }
  }
  return matches;
}

function countInHaystack(haystack: string, needle: string, wholeWord = false): number {
  if (!needle) return 0;
  let count = 0;
  let idx = haystack.indexOf(needle);
  while (idx !== -1) {
    if (!wholeWord || isWholeWordMatch(haystack, idx, needle)) {
      count += 1;
      idx = haystack.indexOf(needle, idx + Math.max(1, needle.length));
    } else {
      idx = haystack.indexOf(needle, idx + 1);
    }
  }
  return count;
}

export function findMatches(
  text: string,
  query: string,
  caseSensitive = false,
  wholeWord = false,
): FindMatchRange[] {
  if (!query) return [];
  return findInHaystack(
    caseSensitive ? text : text.toLowerCase(),
    caseSensitive ? query : query.toLowerCase(),
    wholeWord,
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
  wholeWord?: boolean,
) => number {
  let lowercasedText: string | undefined;
  return (query, caseSensitive = false, wholeWord = false) => {
    if (!query) return 0;
    if (caseSensitive) return countInHaystack(text, query, wholeWord);
    lowercasedText ??= text.toLowerCase();
    return countInHaystack(lowercasedText, query.toLowerCase(), wholeWord);
  };
}

export function createFindMatcher(text: string): (
  query: string,
  caseSensitive?: boolean,
  wholeWord?: boolean,
) => FindMatchRange[] {
  let lowercasedText: string | undefined;
  return (query, caseSensitive = false, wholeWord = false) => {
    if (!query) return [];
    if (caseSensitive) return findInHaystack(text, query, wholeWord);
    lowercasedText ??= text.toLowerCase();
    return findInHaystack(lowercasedText, query.toLowerCase(), wholeWord);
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
  wholeWord = false,
): { nextText: string; count: number } {
  return replaceAllMatchesFromRanges(
    text,
    findMatches(text, query, caseSensitive, wholeWord),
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
