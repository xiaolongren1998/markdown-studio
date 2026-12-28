import { describe, expect, it } from 'vitest';
import {
  analyzeFootnotes,
  FOOTNOTE_PLACEHOLDER,
  insertFootnoteIntoMarkdown,
  normalizeFootnoteIdentifier,
  suggestFootnoteIdentifier,
} from '../../src/core/markdown/footnote';

describe('footnote analysis and insertion helpers', () => {
  it('numbers references by first appearance and matches definitions by identifier', () => {
    const analysis = analyzeFootnotes('引用[^b] 和 [^a]，再次[^b]。\n\n[^a]: 甲\n[^b]: 乙');

    expect(analysis.references.map((ref) => [ref.label, ref.number, ref.occurrence])).toEqual([
      ['b', 1, 1],
      ['a', 2, 1],
      ['b', 1, 2],
    ]);
    expect(analysis.definitions.map((def) => [def.label, def.number, def.referenced])).toEqual([
      ['a', 2, true],
      ['b', 1, true],
    ]);
    expect(analysis.undefinedReferences).toEqual([]);
    expect(analysis.unreferencedDefinitions).toEqual([]);
    expect(analysis.numbers.get('b')).toBe(1);
    expect(analysis.numbers.get('a')).toBe(2);
  });

  it('normalizes footnote identifiers across case and markdown whitespace', () => {
    expect(normalizeFootnoteIdentifier('  Note  ')).toBe('note');
    expect(normalizeFootnoteIdentifier('中文 注释')).toBe('中文 注释');

    const analysis = analyzeFootnotes('引用[^Note]。\n\n[^note]: 内容');
    expect(analysis.references).toHaveLength(1);
    expect(analysis.definitions).toHaveLength(1);
    expect(analysis.definitions[0].referenced).toBe(true);
    expect(analysis.undefinedReferences).toEqual([]);
    expect(analysis.unreferencedDefinitions).toEqual([]);
  });

  it('supports multi-paragraph definitions and Chinese labels', () => {
    const analysis = analyzeFootnotes(
      '多段[^中文]。\n\n[^中文]: 第一段\n\n    第二段\n',
    );

    expect(analysis.references[0]).toMatchObject({ label: '中文', number: 1, line: 1 });
    expect(analysis.definitions[0]).toMatchObject({ label: '中文', number: 1, line: 3 });
    expect(analysis.undefinedReferences).toEqual([]);
    expect(analysis.unreferencedDefinitions).toEqual([]);
  });

  it('detects undefined references and unreferenced definitions with line numbers', () => {
    const analysis = analyzeFootnotes(
      ['第一行引用[^missing]。', '', '> 引用块内[^other]', '', '[^unused]: 未被引用'].join('\n'),
    );

    expect(analysis.undefinedReferences).toEqual([
      { identifier: 'missing', label: 'missing', line: 1 },
      { identifier: 'other', label: 'other', line: 3 },
    ]);
    expect(analysis.unreferencedDefinitions).toEqual([
      { identifier: 'unused', label: 'unused', line: 5 },
    ]);
  });

  it('ignores footnote-like text inside code, escapes and Front Matter', () => {
    const markdown = [
      '---',
      'key: [^fm]',
      '---',
      '',
      '`[^inline]` 与转义 \\[^escaped] 以及真实引用[^real]。',
      '',
      '```text',
      '[^fenced]',
      '```',
      '',
      '[^real]: 真实脚注',
    ].join('\n');
    const analysis = analyzeFootnotes(markdown);

    expect(analysis.references.map((ref) => ref.label)).toEqual(['real']);
    expect(analysis.definitions.map((def) => def.label)).toEqual(['real']);
    expect(analysis.undefinedReferences).toEqual([]);
    expect(analysis.unreferencedDefinitions).toEqual([]);
  });

  it('treats escaped backslashes before a footnote call as a real reference', () => {
    const analysis = analyzeFootnotes('路径结尾\\\\[^x]\n');
    expect(analysis.undefinedReferences).toEqual([
      { identifier: 'x', label: 'x', line: 1 },
    ]);
  });

  it('suggests numeric identifiers without colliding with existing labels', () => {
    expect(suggestFootnoteIdentifier([])).toBe('1');
    expect(suggestFootnoteIdentifier(['1', '3'])).toBe('4');
    expect(suggestFootnoteIdentifier(['note'])).toBe('1');
    expect(suggestFootnoteIdentifier(['1', 'note'])).toBe('2');
    expect(suggestFootnoteIdentifier(['1', '2'])).toBe('3');
    expect(suggestFootnoteIdentifier(['00'])).toBe('1');
  });

  it('inserts a footnote into an empty document', () => {
    const result = insertFootnoteIntoMarkdown('', 0);

    expect(result.markdown).toBe(`[^1]\n\n[^1]: ${FOOTNOTE_PLACEHOLDER}`);
    expect(result.identifier).toBe('1');
    expect(result.selection).toEqual({
      from: `[^1]\n\n[^1]: `.length,
      to: `[^1]\n\n[^1]: `.length + FOOTNOTE_PLACEHOLDER.length,
    });
  });

  it('inserts a reference at the cursor and appends a definition without replacing existing text', () => {
    const source = '正文[^1] 续写。\n\n[^1]: 已有脚注\n';
    const cursor = '正文[^1] 续'.length;
    const result = insertFootnoteIntoMarkdown(source, cursor);

    expect(result.identifier).toBe('2');
    expect(result.markdown).toBe(
      `正文[^1] 续[^2]写。\n\n[^1]: 已有脚注\n\n[^2]: ${FOOTNOTE_PLACEHOLDER}\n`,
    );
    const analysis = analyzeFootnotes(result.markdown);
    expect(analysis.undefinedReferences).toEqual([]);
    expect(analysis.unreferencedDefinitions).toEqual([]);
    expect(result.markdown.slice(result.selection.from, result.selection.to)).toBe(
      FOOTNOTE_PLACEHOLDER,
    );
  });

  it('preserves CRLF line endings when inserting a footnote', () => {
    const source = '第一行。\r\n\r\n第二行。\r\n';
    const result = insertFootnoteIntoMarkdown(source, source.indexOf('第二行'));

    expect(result.markdown).toContain('\r\n');
    expect(result.markdown.replace(/\r\n/g, '')).not.toContain('\n');
    expect(result.markdown).toBe(
      `第一行。\r\n\r\n[^1]第二行。\r\n\r\n[^1]: ${FOOTNOTE_PLACEHOLDER}\r\n`,
    );
    expect(result.markdown.slice(result.selection.from, result.selection.to)).toBe(
      FOOTNOTE_PLACEHOLDER,
    );
  });

  it('uses a non-numeric next identifier when only custom labels exist', () => {
    const source = '引用[^note]。\n\n[^note]: 自定义标签\n';
    const result = insertFootnoteIntoMarkdown(source);

    expect(result.identifier).toBe('1');
    expect(analyzeFootnotes(result.markdown).undefinedReferences).toEqual([]);
  });
});
