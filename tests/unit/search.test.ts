import { describe, expect, it } from 'vitest';
import { Schema } from '@milkdown/kit/prose/model';
import {
  createFindMatchCounter,
  createFindMatcher,
  findMatches,
  isWholeWordMatch,
  replaceAllMatches,
  replaceAllMatchesFromRanges,
  replaceSingleMatch,
} from '../../src/core/markdown/search';
import { collectWysiwygMatches } from '../../src/features/editor/wysiwygSearch';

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

describe('whole word matching', () => {
  it('matches only ASCII word-delimited occurrences', () => {
    const text = 'cat concatenate category cat.';
    expect(findMatches(text, 'cat', false, true)).toEqual([
      { from: 0, to: 3 },
      { from: 25, to: 28 },
    ]);
  });

  it('combines whole word with case sensitivity', () => {
    const text = 'Cat cat CAT';
    expect(findMatches(text, 'cat', false, true)).toHaveLength(3);
    expect(findMatches(text, 'cat', true, true)).toEqual([{ from: 4, to: 7 }]);
  });

  it('treats digits and underscore as word characters', () => {
    const text = 'foo foo_bar foo1 bar foo';
    expect(findMatches(text, 'foo', false, true)).toEqual([
      { from: 0, to: 3 },
      { from: 21, to: 24 },
    ]);
  });

  it('keeps CJK text matched as ordinary substrings', () => {
    const text = '一篇测试文档，测试。';
    expect(findMatches(text, '测试', false, true)).toEqual([
      { from: 2, to: 4 },
      { from: 7, to: 9 },
    ]);
  });

  it('keeps scanning candidates rejected by a boundary without skipping valid ones', () => {
    expect(findMatches('xa-a-a', 'a-a', false, true)).toEqual([{ from: 3, to: 6 }]);
    expect(isWholeWordMatch('xa-a-a', 1, 'a-a')).toBe(false);
    expect(isWholeWordMatch('xa-a-a', 3, 'a-a')).toBe(true);
  });

  it('applies whole word to counters, matchers and replaceAllMatches', () => {
    const text = 'cat concatenate cat';
    const counter = createFindMatchCounter(text);
    const matcher = createFindMatcher(text);

    expect(counter('cat', false, true)).toBe(2);
    expect(counter('cat', false, false)).toBe(3);
    expect(matcher('cat', false, true)).toEqual(findMatches(text, 'cat', false, true));
    expect(matcher('cat', false, false)).toEqual(findMatches(text, 'cat', false, false));
    expect(replaceAllMatches(text, 'cat', 'dog', false, true)).toEqual({
      nextText: 'dog concatenate dog',
      count: 2,
    });
  });

  it('supports whole word in WYSIWYG block matching and caches both modes separately', () => {
    const schema = new Schema({
      nodes: {
        doc: { content: 'paragraph+' },
        paragraph: { content: 'text*' },
        text: {},
      },
    });
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [schema.text('cat concatenate cat')]),
    ]);

    expect(collectWysiwygMatches(doc, 'cat', false)).toHaveLength(3);
    expect(collectWysiwygMatches(doc, 'cat', false, true)).toEqual([
      { from: 1, to: 4 },
      { from: 17, to: 20 },
    ]);
    expect(collectWysiwygMatches(doc, 'cat', false)).toHaveLength(3);
  });
});
