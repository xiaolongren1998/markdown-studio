import { describe, expect, it } from 'vitest';
import { findMatchIndexOnLine } from '../../src/features/search/workspaceSearchNavigation';

describe('findMatchIndexOnLine', () => {
  it('returns the global occurrence index for the first match on a requested line', () => {
    const markdown = 'before target\nsecond target target\nlast target';

    expect(findMatchIndexOnLine(markdown, 'target', 2)).toBe(1);
    expect(findMatchIndexOnLine(markdown, 'target', 3)).toBe(3);
  });

  it('handles case-insensitive matching and CRLF line endings', () => {
    const markdown = 'beta first\r\nBETA beta\r\nGamma';

    expect(findMatchIndexOnLine(markdown, 'beta', 2)).toBe(1);
    expect(findMatchIndexOnLine(markdown, 'BETA', 2, true)).toBe(0);
  });

  it('returns null for invalid lines, empty queries, and lines without matches', () => {
    const markdown = 'first line\nsecond line';

    expect(findMatchIndexOnLine(markdown, 'line', 0)).toBeNull();
    expect(findMatchIndexOnLine(markdown, '', 1)).toBeNull();
    expect(findMatchIndexOnLine(markdown, 'missing', 1)).toBeNull();
    expect(findMatchIndexOnLine(markdown, 'first', 2)).toBeNull();
  });

  it('counts Unicode query occurrences without changing the line coordinate', () => {
    const markdown = '😀 first\nemoji 😀 match 😀';

    expect(findMatchIndexOnLine(markdown, '😀', 2)).toBe(1);
  });
});
