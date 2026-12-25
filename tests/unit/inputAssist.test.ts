import { describe, expect, it } from 'vitest';
import {
  getParagraphBeforeContext,
  getPunctuationPairByOpen,
  isInsideMathRange,
  isProtectedSourceSyntaxNode,
  PUNCTUATION_PAIRS,
  planPairDeletion,
  planPunctuationInput,
} from '../../src/features/editor/inputAssist';

const enabled = { autoPairPunctuation: true, wrapSelectionWithPair: true };
const noWrap = { autoPairPunctuation: true, wrapSelectionWithPair: false };
const disabled = { autoPairPunctuation: false, wrapSelectionWithPair: true };

describe('punctuation input planning', () => {
  it('auto-pairs common Chinese punctuation, quotes and parentheses with one character', () => {
    expect(getPunctuationPairByOpen('（')).toMatchObject({ close: '）' });
    expect(getPunctuationPairByOpen('“')).toMatchObject({ close: '”' });
    expect(getPunctuationPairByOpen('「')).toMatchObject({ close: '」' });
    expect(getPunctuationPairByOpen('《')).toMatchObject({ close: '》' });
    expect(getPunctuationPairByOpen('(')).toMatchObject({ close: ')' });
    expect(PUNCTUATION_PAIRS.every((pair) => pair.open.length === 1 && pair.close.length === 1)).toBe(
      true,
    );

    expect(
      planPunctuationInput({ char: '（', hasSelection: false, before: '', after: '', options: enabled }),
    ).toEqual({ kind: 'pair', open: '（', close: '）' });
    expect(
      planPunctuationInput({ char: '“', hasSelection: false, before: '开头空白 ', after: '', options: enabled }),
    ).toEqual({ kind: 'pair', open: '“', close: '”' });
    expect(
      planPunctuationInput({ char: '「', hasSelection: false, before: '', after: '', options: enabled }),
    ).toEqual({ kind: 'pair', open: '「', close: '」' });
  });

  it('wraps selected text only when wrapping is enabled', () => {
    expect(
      planPunctuationInput({ char: '“', hasSelection: true, before: '', after: '', options: enabled }),
    ).toEqual({ kind: 'wrap', open: '“', close: '”' });
    expect(
      planPunctuationInput({ char: '“', hasSelection: true, before: '', after: '', options: noWrap }),
    ).toBeNull();
    expect(
      planPunctuationInput({ char: 'a', hasSelection: true, before: '', after: '', options: enabled }),
    ).toBeNull();
  });

  it('converts a repeated smart quote opener into a closing quote in prose', () => {
    expect(
      planPunctuationInput({ char: '“', hasSelection: false, before: '他说：“你好', after: '', options: enabled }),
    ).toEqual({ kind: 'convertToClose', insert: '”' });
    expect(
      planPunctuationInput({
        char: '‘',
        hasSelection: false,
        before: '外层“内层‘内容',
        after: '结束',
        options: enabled,
      }),
    ).toEqual({ kind: 'convertToClose', insert: '’' });
    expect(
      planPunctuationInput({ char: '“', hasSelection: false, before: '他说：\n', after: '', options: enabled }),
    ).toEqual({ kind: 'pair', open: '“', close: '”' });
    expect(
      planPunctuationInput({ char: '（', hasSelection: false, before: '中文（注', after: '', options: enabled }),
    ).toEqual({ kind: 'pair', open: '（', close: '）' });
  });

  it('skips over an existing adjacent closer instead of duplicating it', () => {
    expect(
      planPunctuationInput({ char: '“', hasSelection: false, before: '', after: '”', options: enabled }),
    ).toEqual({ kind: 'skip', count: 1 });
    expect(
      planPunctuationInput({ char: '”', hasSelection: false, before: '“你好', after: '”', options: enabled }),
    ).toEqual({ kind: 'skip', count: 1 });
    expect(
      planPunctuationInput({ char: '）', hasSelection: false, before: '（', after: '）', options: enabled }),
    ).toEqual({ kind: 'skip', count: 1 });
    expect(
      planPunctuationInput({ char: '”', hasSelection: false, before: '“你好', after: '', options: enabled }),
    ).toBeNull();
  });

  it('returns null for non-pair characters and when auto pairing is disabled', () => {
    expect(
      planPunctuationInput({ char: '你', hasSelection: false, before: '', after: '', options: enabled }),
    ).toBeNull();
    expect(
      planPunctuationInput({ char: '（', hasSelection: false, before: '', after: '', options: disabled }),
    ).toBeNull();
    expect(
      planPunctuationInput({ char: '”', hasSelection: false, before: '“你好', after: '”', options: disabled }),
    ).toBeNull();
  });

  it('plans deleting both sides of an adjacent pair only between matching symbols', () => {
    expect(planPairDeletion('（', '）')).toEqual({ open: '（', close: '）' });
    expect(planPairDeletion('“', '”')).toEqual({ open: '“', close: '”' });
    expect(planPairDeletion('(', ')')).toEqual({ open: '(', close: ')' });
    expect(planPairDeletion('（', '】')).toBeNull();
    expect(planPairDeletion('', '）')).toBeNull();
    expect(planPairDeletion('中', '文')).toBeNull();
    expect(planPairDeletion('中文', '（')).toBeNull();
  });
});

describe('input assist protected contexts', () => {
  it('bounds smart quote context to the current paragraph', () => {
    expect(getParagraphBeforeContext('第一段\n\n第二段“你好', 11)).toBe('第二段“你好');
    expect(getParagraphBeforeContext('第一段\r\n\r\n第二段', 10)).toBe('第二段');
    expect(getParagraphBeforeContext('很长文本'.repeat(20), 80, 10)).toBe('很长文本'.repeat(20).slice(70, 80));
  });

  it('detects inline and block math ranges', () => {
    const inline = '前文 $（内容）$ 后文';
    expect(isInsideMathRange(inline, inline.indexOf('（'), inline.indexOf('（'))).toBe(true);
    expect(isInsideMathRange(inline, 0, 0)).toBe(false);
    expect(isInsideMathRange('价格 $5 很便宜', 3, 3)).toBe(false);

    const block = '$$\n中文（说明）\n$$';
    expect(isInsideMathRange(block, 6, 6)).toBe(true);
    expect(isInsideMathRange(block, 0, 0)).toBe(true);
    expect(isInsideMathRange(`${block}\n后文`, block.length + 2, block.length + 2)).toBe(false);
  });

  it('marks code, link, url and html syntax nodes as protected', () => {
    expect(isProtectedSourceSyntaxNode('FencedCode')).toBe(true);
    expect(isProtectedSourceSyntaxNode('InlineCode')).toBe(true);
    expect(isProtectedSourceSyntaxNode('CodeBlock')).toBe(true);
    expect(isProtectedSourceSyntaxNode('URL')).toBe(true);
    expect(isProtectedSourceSyntaxNode('Link')).toBe(true);
    expect(isProtectedSourceSyntaxNode('Image')).toBe(true);
    expect(isProtectedSourceSyntaxNode('HTMLTag')).toBe(true);
    expect(isProtectedSourceSyntaxNode('Paragraph')).toBe(false);
    expect(isProtectedSourceSyntaxNode('Emphasis')).toBe(false);
  });
});
