import { describe, expect, it } from 'vitest';
import {
  createFindMatchCounter,
  createFindMatcher,
  findMatches,
  replaceAllMatches,
  replaceAllMatchesFromRanges,
  replaceSingleMatch,
} from '../../src/core/markdown/search';

describe('markdown search & replace helpers', () => {
  it('finds case-insensitive and case-sensitive matches', () => {
    const text = 'Markdown studio markdown STUDIO';
    expect(findMatches(text, 'studio', false)).toHaveLength(2);
    expect(findMatches(text, 'studio', true)).toHaveLength(1);
    expect(findMatches(text, '', false)).toHaveLength(0);
  });

  it('replaces a single match and replaces all matches', () => {
    const text = 'foo bar foo baz foo';
    const matches = findMatches(text, 'foo', true);
    expect(matches).toHaveLength(3);

    const single = replaceSingleMatch(text, matches[1], 'qux');
    expect(single).toBe('foo bar qux baz foo');

    const { nextText, count } = replaceAllMatches(text, 'foo', 'qux', true);
    expect(count).toBe(3);
    expect(nextText).toBe('qux bar qux baz qux');
  });
});


describe('replaceAllMatchesFromRanges', () => {
  it('reuses precomputed ranges without changing replacement semantics', () => {
    const text = 'foo bar foo baz foo';
    const matches = findMatches(text, 'foo', true);

    expect(replaceAllMatchesFromRanges(text, matches, 'qux')).toEqual({
      nextText: 'qux bar qux baz qux',
      count: 3,
    });
  });

  it('returns the original text when there are no ranges', () => {
    expect(replaceAllMatchesFromRanges('unchanged', [], 'x')).toEqual({
      nextText: 'unchanged',
      count: 0,
    });
  });

  it('rejects overlapping, unordered, or out-of-bounds ranges', () => {
    expect(() => replaceAllMatchesFromRanges('abcdef', [
      { from: 1, to: 4 },
      { from: 3, to: 5 },
    ], 'x')).toThrow(RangeError);

    expect(() => replaceAllMatchesFromRanges('abcdef', [
      { from: 4, to: 5 },
      { from: 1, to: 2 },
    ], 'x')).toThrow(RangeError);

    expect(() => replaceAllMatchesFromRanges('abcdef', [
      { from: 1, to: 8 },
    ], 'x')).toThrow(RangeError);
  });
});


describe('createFindMatcher', () => {
  it('reuses a document-scoped matcher across query changes with identical results', () => {
    const text = 'Markdown studio markdown STUDIO';
    const matcher = createFindMatcher(text);

    expect(matcher('studio')).toEqual(findMatches(text, 'studio'));
    expect(matcher('MARK')).toEqual(findMatches(text, 'MARK'));
    expect(matcher('studio', true)).toEqual(findMatches(text, 'studio', true));
    expect(matcher('')).toEqual([]);
  });

  it('keeps matching ranges in the original document coordinate space', () => {
    const text = 'foo FOO bar';
    const matcher = createFindMatcher(text);
    expect(matcher('foo')).toEqual([
      { from: 0, to: 3 },
      { from: 4, to: 7 },
    ]);
  });
});


describe('createFindMatchCounter', () => {
  it('counts the same non-overlapping matches as findMatches without returning ranges', () => {
    const samples = [
      { text: 'aaaaa', query: 'aa' },
      { text: 'Markdown studio markdown STUDIO', query: 'studio' },
      { text: 'foo FOO foo', query: 'FOO' },
      { text: '中文中文测试中文', query: '中文' },
      { text: '😀a😀a', query: '😀a' },
      { text: 'nothing here', query: 'missing' },
      { text: 'anything', query: '' },
    ];

    for (const { text, query } of samples) {
      const counter = createFindMatchCounter(text);
      expect(counter(query)).toBe(findMatches(text, query).length);
      expect(counter(query, true)).toBe(findMatches(text, query, true).length);
    }
  });

  it('reuses a document-scoped case-folded copy across query changes', () => {
    const counter = createFindMatchCounter('Alpha alpha ALPHA beta');
    expect(counter('alpha')).toBe(3);
    expect(counter('beta')).toBe(1);
    expect(counter('ALPHA', true)).toBe(1);
    expect(counter('')).toBe(0);
  });
});
