import { describe, expect, it } from 'vitest';
import {
  analyzeMarkdown,
  computeDocumentStats,
  computeSelectionStats,
  estimateReadingMinutes,
  extractOutline,
} from '../../src/core/markdown/outline';

describe('outline & stats helpers', () => {
  it('extracts H1-H6 headings while ignoring headings inside fenced code blocks', () => {
    const md = [
      '# 一级标题',
      '正文内容',
      '```markdown',
      '# 代码块中的假标题',
      '```',
      '## 二级标题',
      '### 三级标题 ###',
    ].join('\n');

    const outline = extractOutline(md);
    expect(outline).toHaveLength(3);
    expect(outline[0]).toMatchObject({ level: 1, text: '一级标题', line: 1 });
    expect(outline[1]).toMatchObject({ level: 2, text: '二级标题', line: 6 });
    expect(outline[2]).toMatchObject({ level: 3, text: '三级标题', line: 7 });
  });

  it('recognizes ATX headings with up to three leading spaces but ignores four-space code indentation', () => {
    const outline = extractOutline([
      '   ## Indented heading',
      '    ## Code-indented text',
    ].join('\n'));

    expect(outline).toHaveLength(1);
    expect(outline[0]).toMatchObject({ level: 2, text: 'Indented heading', line: 1 });
  });

  it('extracts headings correctly from a large document', () => {
    const lines = Array.from({ length: 10_000 }, (_, index) =>
      index % 100 === 0 ? `## Section ${index / 100 + 1}` : `Paragraph ${index + 1}`,
    );
    const outline = extractOutline(lines.join('\n'));

    expect(outline).toHaveLength(100);
    expect(outline[0]).toMatchObject({ level: 2, text: 'Section 1', line: 1 });
    expect(outline.at(-1)).toMatchObject({ level: 2, text: 'Section 100', line: 9_901 });
  });

  it('computes lines, characters, and mixed CJK/English word count', () => {
    const md = '你好世界 hello world\n第二行';
    const stats = computeDocumentStats(md);
    expect(stats.lines).toBe(2);
    expect(stats.words).toBe(9);
    expect(stats.characters).toBe(md.replace(/\n/g, '').length);
  });

  it('preserves document-stat semantics for empty, CRLF, whitespace, and Unicode input', () => {
    const samples = [
      '',
      '\n',
      '\r\n',
      'one\rtwo',
      'one\r\ntwo\n',
      '  hello\tworld  ',
      '中文，English mixed',
      '你好😀\nA\u00a0B',
      '\u2003alpha\u2003beta',
    ];

    for (const markdown of samples) {
      const lines = markdown ? markdown.split(/\r?\n/).length : 1;
      const characters = markdown.replace(/\r?\n/g, '').length;
      const cjkCharacters = markdown.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
      const latinWords = markdown
        .replace(/[\u4e00-\u9fff]/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean).length;

      expect(computeDocumentStats(markdown)).toMatchObject({
        lines,
        characters,
        words: cjkCharacters + latinWords,
      });
    }
  });

  it('matches JavaScript whitespace semantics for every relevant whitespace code point', () => {
    const whitespaceCodePoints = [
      0x0009, 0x000a, 0x000b, 0x000c, 0x000d, 0x0020, 0x00a0, 0x1680,
      0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007,
      0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff,
    ];
    const markdown = whitespaceCodePoints
      .map((codePoint) => `left${String.fromCodePoint(codePoint)}right`)
      .join('|');
    const cjkCharacters = markdown.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
    const latinWords = markdown
      .replace(/[\u4e00-\u9fff]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;

    expect(computeDocumentStats(markdown)).toMatchObject({
      lines: markdown.split(/\r?\n/).length,
      characters: markdown.replace(/\r?\n/g, '').length,
      words: cjkCharacters + latinWords,
    });
  });

  it('reports CJK characters, Latin tokens, non-space characters, paragraphs, and reading time', () => {
    const mixed = computeDocumentStats('你好世界 hello world\n第二行');
    expect(mixed).toMatchObject({
      lines: 2,
      characters: 19,
      charactersNoSpaces: 17,
      cjkCharacters: 7,
      latinWords: 2,
      words: 9,
      paragraphs: 1,
    });

    expect(computeDocumentStats('中文，English mixed')).toMatchObject({
      characters: 16,
      charactersNoSpaces: 15,
      cjkCharacters: 2,
      latinWords: 2,
      words: 4,
      paragraphs: 1,
    });

    expect(computeDocumentStats('one\rtwo')).toMatchObject({
      lines: 1,
      characters: 7,
      charactersNoSpaces: 6,
      cjkCharacters: 0,
      latinWords: 2,
      words: 2,
      paragraphs: 1,
    });

    expect(computeDocumentStats('你好😀\nA\u00a0B')).toMatchObject({
      lines: 2,
      characters: 7,
      charactersNoSpaces: 6,
      cjkCharacters: 2,
      latinWords: 3,
      words: 5,
      paragraphs: 1,
    });

    expect(computeDocumentStats('')).toEqual({
      lines: 1,
      characters: 0,
      words: 0,
      charactersNoSpaces: 0,
      cjkCharacters: 0,
      latinWords: 0,
      paragraphs: 0,
      readingMinutes: 0,
    });

    expect(computeDocumentStats('  \n\n  ')).toMatchObject({
      lines: 3,
      paragraphs: 0,
      words: 0,
      readingMinutes: 0,
    });
  });

  it('counts paragraphs by blank-line separated blocks and includes fenced code blocks', () => {
    const markdown = [
      '# 标题',
      '',
      '第一段',
      '续行 `inline` 仍属同段',
      '',
      '',
      '第二段',
    ].join('\n');

    const stats = computeDocumentStats(markdown);
    expect(stats.lines).toBe(7);
    expect(stats.paragraphs).toBe(3);

    const fenced = computeDocumentStats('```\n# not heading\n中文\n```');
    expect(fenced).toMatchObject({
      lines: 4,
      paragraphs: 1,
      cjkCharacters: 2,
      latinWords: 5,
      words: 7,
    });
  });

  it('estimates reading minutes with CJK and Latin speed constants and rounds to whole minutes', () => {
    expect(estimateReadingMinutes(0, 0)).toBe(0);
    expect(estimateReadingMinutes(400, 0)).toBe(1);
    expect(estimateReadingMinutes(1000, 0)).toBe(3);
    expect(estimateReadingMinutes(0, 220)).toBe(1);
    expect(estimateReadingMinutes(0, 440)).toBe(2);
    expect(estimateReadingMinutes(400, 220)).toBe(2);

    expect(computeDocumentStats('中文'.repeat(500)).readingMinutes).toBe(3);
    expect(computeDocumentStats('中'.repeat(400)).readingMinutes).toBe(1);
  });

  it('computes selection stats with the same counting rules as document stats', () => {
    expect(computeSelectionStats('')).toEqual({
      characters: 0,
      charactersNoSpaces: 0,
      words: 0,
      cjkCharacters: 0,
      latinWords: 0,
    });
    expect(computeSelectionStats('你好 hello\nworld')).toEqual({
      characters: 13,
      charactersNoSpaces: 12,
      words: 4,
      cjkCharacters: 2,
      latinWords: 2,
    });
  });
});

describe('analyzeMarkdown', () => {
  it('computes stats and outline in one pass with the same semantics as existing helpers', () => {
    const samples = [
      '',
      '# Heading\ntext\r\n## Second\r\n```md\n# ignored\n```\n',
      '你好😀\n  ## 标题 ###\n    # code',
      'one\rtwo\n~~~\n# fenced\n~~~\n',
    ];

    for (const markdown of samples) {
      const analysis = analyzeMarkdown(markdown);
      expect(analysis.stats).toEqual(computeDocumentStats(markdown));
      expect(analysis.outline).toEqual(extractOutline(markdown));
    }
  });

  it('can skip outline extraction when the outline panel is hidden', () => {
    const analysis = analyzeMarkdown('# Heading\ntext', false);

    expect(analysis.stats).toEqual(computeDocumentStats('# Heading\ntext'));
    expect(analysis.outline).toEqual([]);
  });
});
