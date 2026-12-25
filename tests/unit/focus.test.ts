import { describe, expect, it } from 'vitest';
import {
  findSentenceAt,
  findSentenceRanges,
  isParagraphFocusDimLevel,
  isParagraphFocusMode,
  subtractRanges,
} from '../../src/core/markdown/focus';

describe('focus sentence ranges', () => {
  it('splits Chinese sentences on Chinese and fullwidth terminators', () => {
    expect(findSentenceRanges('第一句。第二句！第三句？第四句；第五句')).toEqual([
      { from: 0, to: 4 },
      { from: 4, to: 8 },
      { from: 8, to: 12 },
      { from: 12, to: 16 },
      { from: 16, to: 19 },
    ]);
  });

  it('keeps closing quotes and repeated terminators with the ending sentence', () => {
    const text = '他说：“你好。”然后走了。真的吗？！等等……结束。';
    expect(findSentenceRanges(text)).toEqual([
      { from: 0, to: 8 },
      { from: 8, to: 13 },
      { from: 13, to: 18 },
      { from: 18, to: 22 },
      { from: 22, to: 25 },
    ]);
  });

  it('splits English sentences but preserves decimals and file names', () => {
    const text = 'Version 1.5 uses file.ts. Next sentence! Last one?';
    expect(findSentenceRanges(text)).toEqual([
      { from: 0, to: 25 },
      { from: 26, to: 40 },
      { from: 41, to: 50 },
    ]);
  });

  it('treats newlines as boundaries and trims surrounding whitespace', () => {
    expect(findSentenceRanges('  第一句。  \n\n  第二行没有句号')).toEqual([
      { from: 2, to: 6 },
      { from: 12, to: 19 },
    ]);
  });

  it('finds the sentence at a caret and biases boundaries to the left', () => {
    const text = '第一句。第二句。';
    expect(findSentenceAt(text, 0)).toEqual({ from: 0, to: 4 });
    expect(findSentenceAt(text, 2)).toEqual({ from: 0, to: 4 });
    expect(findSentenceAt(text, 4)).toEqual({ from: 0, to: 4 });
    expect(findSentenceAt(text, 5)).toEqual({ from: 4, to: 8 });
    expect(findSentenceAt(text, 8)).toEqual({ from: 4, to: 8 });
    expect(findSentenceAt('', 0)).toBeNull();
  });

  it('subtracts protected ranges from a sentence range', () => {
    expect(
      subtractRanges(
        { from: 0, to: 10 },
        [
          { from: 3, to: 5 },
          { from: 8, to: 12 },
        ],
      ),
    ).toEqual([
      { from: 0, to: 3 },
      { from: 5, to: 8 },
    ]);
    expect(subtractRanges({ from: 2, to: 2 }, [{ from: 0, to: 5 }])).toEqual([]);
    expect(subtractRanges({ from: 0, to: 4 }, [{ from: 1, to: 2 }, { from: 3, to: 4 }])).toEqual([
      { from: 0, to: 1 },
      { from: 2, to: 3 },
    ]);
  });

  it('validates paragraph focus setting values', () => {
    expect(isParagraphFocusMode('off')).toBe(true);
    expect(isParagraphFocusMode('highlight')).toBe(true);
    expect(isParagraphFocusMode('dim')).toBe(true);
    expect(isParagraphFocusMode('focus')).toBe(false);
    expect(isParagraphFocusDimLevel('low')).toBe(true);
    expect(isParagraphFocusDimLevel('medium')).toBe(true);
    expect(isParagraphFocusDimLevel('high')).toBe(true);
    expect(isParagraphFocusDimLevel(0.5)).toBe(false);
  });
});
