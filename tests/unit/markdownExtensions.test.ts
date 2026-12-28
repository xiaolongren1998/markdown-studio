import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { markdownAdapter, parseMarkdownAst } from '../../src/core/markdown/adapter';
import {
  applyMarkdownExtensionsToAst,
  markdownExtensionsKey,
  normalizeMarkdownExtensions,
  type MarkdownExtensionsConfig,
} from '../../src/core/markdown/extensions';

const ALL_ENABLED: MarkdownExtensionsConfig = {
  highlight: true,
  superscript: true,
  subscript: true,
  definitionList: true,
};

function collectTypes(node: unknown, found: string[] = []): string[] {
  if (!node || typeof node !== 'object') return found;
  const record = node as { type?: string; children?: unknown[] };
  if (record.type) found.push(record.type);
  if (Array.isArray(record.children)) {
    for (const child of record.children) collectTypes(child, found);
  }
  return found;
}

describe('optional Markdown extensions', () => {
  it('normalizes configuration and defaults to all disabled', () => {
    expect(normalizeMarkdownExtensions(null)).toEqual({
      highlight: false,
      superscript: false,
      subscript: false,
      definitionList: false,
    });
    expect(markdownExtensionsKey(ALL_ENABLED)).toBe('1111');
    expect(markdownExtensionsKey({ highlight: true })).toBe('1000');
  });

  it('keeps extension syntax as plain text when disabled', () => {
    const source = '==高亮== 与 ^上标^ 与 ~下标~ 与 ~~删除线~~\n\n术语\n: 描述';
    const ast = parseMarkdownAst(source);
    const types = collectTypes(ast);
    expect(types).not.toContain('highlight');
    expect(types).not.toContain('superscript');
    expect(types).not.toContain('subscript');
    expect(types).not.toContain('definitionList');
    expect(types).toContain('delete');

    const validation = markdownAdapter.validate(source);
    expect(validation.warnings).toEqual([]);
    expect(validation.warningDetails).toEqual([]);
    expect(validation.specialNodes).not.toContain('extension');
  });

  it('parses highlight, superscript and subscript when enabled', () => {
    const ast = parseMarkdownAst('==高亮== 与 ^上标^ 与 ~下标~ 与 ~~删除线~~', {
      ...ALL_ENABLED,
    });
    const types = collectTypes(ast);
    expect(types).toContain('highlight');
    expect(types).toContain('superscript');
    expect(types).toContain('subscript');
    expect(types).toContain('delete');
  });

  it('keeps strikethrough working alongside subscript', () => {
    const ast = parseMarkdownAst('~~旧内容~~ 和 H~2~O', { subscript: true });
    const types = collectTypes(ast);
    expect(types).toContain('delete');
    expect(types).toContain('subscript');
    const deleteNode = JSON.stringify(ast).includes('旧内容');
    expect(deleteNode).toBe(true);
  });

  it('does not treat boundary or whitespace cases as extension syntax', () => {
    const source = [
      '普通 == 文本与 ==带空格 == 以及 =等号=。',
      '未闭合 ==高亮 与未闭合 ^上标 与 ~下标。',
      'x^2^ 与 H~2~O 与 a/b~c~ 与 \\==转义==。',
    ].join('\n\n');
    const issues = applyMarkdownExtensionsToAst(parseMarkdownAst(source), ALL_ENABLED);
    const ast = parseMarkdownAst(source, ALL_ENABLED);
    const content = JSON.stringify(ast);
    expect(content).toContain('==带空格 ==');
    expect(content).toContain('未闭合 ==高亮');
    expect(content).toContain('x');
    expect(issues.some((issue) => issue.code === 'highlight')).toBe(true);
  });

  it('parses definition lists and reports malformed definition lists only when enabled', () => {
    const source = '术语\n: 第一条描述\n: 第二条描述\n\n第二术语\n: 描述';
    const ast = parseMarkdownAst(source, { definitionList: true });
    const types = collectTypes(ast);
    expect(types).toContain('definitionList');
    expect(types).toContain('definitionTerm');
    expect(types).toContain('definitionDescription');

    const disabledAst = parseMarkdownAst(source);
    expect(collectTypes(disabledAst)).not.toContain('definitionList');

    const malformed = ': 只有描述没有术语';
    expect(markdownAdapter.validate(malformed).warnings).toEqual([]);
    const enabled = markdownAdapter.validate(malformed, { definitionList: true });
    expect(enabled.warningDetails.some((detail) => detail.code === 'extension')).toBe(true);
  });

  it('reports unclosed extension syntax only when the extension is enabled', () => {
    const source = '未闭合 ==高亮 与未闭合 ^上标 与未闭合 ~下标。';
    const enabled = markdownAdapter.validate(source, ALL_ENABLED);
    expect(enabled.valid).toBe(true);
    expect(enabled.warningDetails.map((detail) => detail.code)).toEqual([
      'extension',
      'extension',
      'extension',
    ]);
    expect(enabled.warnings).toContain('检测到未闭合的高亮语法（==）：将按普通文本显示。');

    const disabled = markdownAdapter.validate(source);
    expect(disabled.warnings).toEqual([]);
    expect(disabled.warningDetails).toEqual([]);
  });

  it('skips code, inline code, raw HTML and math content', () => {
    const source = [
      '`==inline==` 与 `^sup^` 与 `~sub~`',
      '',
      '```text',
      '==fenced==',
      '```',
      '',
      '$$',
      '==math==',
      '$$',
    ].join('\n');
    const ast = parseMarkdownAst(source, ALL_ENABLED);
    expect(collectTypes(ast)).not.toContain('highlight');
    expect(collectTypes(ast)).not.toContain('superscript');
    expect(markdownAdapter.validate(source, ALL_ENABLED).warnings).toEqual([]);
  });

  it('round-trips enabled extension syntax through the shared processor', async () => {
    const source = [
      '==高亮== 与 ^上标^ 与 H~2~O 与 **加粗**',
      '',
      '术语',
      ': 第一条描述',
      ': 第二条描述',
    ].join('\n');
    const doc = await markdownAdapter.parse(source, ALL_ENABLED);
    const serialized = await markdownAdapter.serialize(doc, ALL_ENABLED);
    expect(serialized).toBe(source);
  });

  it.each([
    'extension-highlight.md',
    'extension-super-sub.md',
    'extension-deflist.md',
    'extension-boundaries.md',
    'extension-malformed.md',
    'extension-mixed.md',
  ])('round-trips fixture %s with all extensions enabled', async (fixture) => {
    const source = readFileSync(resolve(__dirname, '../fixtures', fixture), 'utf8');
    const doc = await markdownAdapter.parse(source, ALL_ENABLED);
    const serialized = await markdownAdapter.serialize(doc, ALL_ENABLED);
    expect(serialized).toBe(source);
  });

  it('reports malformed fixture issues only when extensions are enabled', () => {
    const source = readFileSync(
      resolve(__dirname, '../fixtures', 'extension-malformed.md'),
      'utf8',
    );
    expect(markdownAdapter.validate(source).warnings).toEqual([]);
    const enabled = markdownAdapter.validate(source, ALL_ENABLED);
    expect(enabled.warningDetails.length).toBeGreaterThanOrEqual(2);
    expect(enabled.warningDetails.every((detail) => detail.code === 'extension')).toBe(true);
  });

  it('works alongside GFM, footnotes and front matter', () => {
    const source = [
      '---',
      'title: 扩展语法',
      '---',
      '',
      '==高亮== 与脚注[^a]。',
      '',
      '术语',
      ': 描述',
      '',
      '[^a]: 脚注内容',
    ].join('\n');
    const validation = markdownAdapter.validate(source, ALL_ENABLED);
    expect(validation.specialNodes).toEqual(
      expect.arrayContaining(['yaml', 'extension', 'footnote']),
    );
    expect(validation.warnings).toEqual([]);
  });
});
