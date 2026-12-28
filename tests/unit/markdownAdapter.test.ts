import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { markdownAdapter } from '../../src/core/markdown/adapter';

const FIXTURES_DIR = resolve(__dirname, '../fixtures');

function listFixtureFiles(directory: string, prefix = ''): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolutePath = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      return listFixtureFiles(absolutePath, relativePath);
    }
    return entry.isFile() && entry.name.endsWith('.md') ? [relativePath] : [];
  });
}

function loadFixture(name: string): string {
  return readFileSync(resolve(FIXTURES_DIR, name), 'utf-8');
}

function stripPositions(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripPositions);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      if (key === 'position') continue;
      out[key] = stripPositions(val);
    }
    return out;
  }
  return value;
}

describe('RemarkMarkdownAdapter', () => {
  const fixtureFiles = listFixtureFiles(FIXTURES_DIR);

  it.each(fixtureFiles)('retains semantic AST when original Markdown is preserved for %s', async (file) => {
    const raw = loadFixture(file);
    const validation = markdownAdapter.validate(raw);
    expect(validation.valid).toBe(true);

    const doc1 = await markdownAdapter.parse(raw);
    const serialized = await markdownAdapter.serialize(doc1);
    const doc2 = await markdownAdapter.parse(serialized);

    expect(serialized).toBe(raw.replace(/\r\n/g, '\n'));
    expect(stripPositions(doc2.ast)).toEqual(stripPositions(doc1.ast));
  });

  it('normalizes CRLF line endings without altering semantic structure', async () => {
    const basic = loadFixture('basic.md').replace(/\n/g, '\r\n');
    const doc = await markdownAdapter.parse(basic);
    const out = await markdownAdapter.serialize(doc);

    expect(out).not.toContain('\r\n');
    expect(out).toContain('# 一级标题');
  });

  it('does not warn for supported <br> tags', () => {
    const validation = markdownAdapter.validate(
      '第一行<br>第二行\n\n第三行<br/>第四行\n\n第五行<br />第六行\n\n| a | b |\n|---|---|\n| <br> | 文本 |',
    );

    expect(validation.valid).toBe(true);
    expect(validation.specialNodes).not.toContain('html');
    expect(validation.warnings.some((warning) => warning.includes('原始 HTML'))).toBe(false);
  });

  it('does not warn for generic angle brackets such as Promise<string>', () => {
    const validation = markdownAdapter.validate(
      '返回 Promise<string>；接收 Array<number>；映射 Map<string, number>；嵌套 Promise<Array<string>>；自定义 foo<T>。',
    );

    expect(validation.valid).toBe(true);
    expect(validation.specialNodes).not.toContain('html');
    expect(validation.warnings.some((warning) => warning.includes('原始 HTML'))).toBe(false);
  });

  it('still warns for real raw HTML tags and comments', () => {
    const samples = [
      '<details><summary>折叠详情</summary></details>',
      '<h2>标题</h2>',
      '文本 <strong>加粗</strong>',
      '<!-- comment -->',
      '<br class="highlighted">',
      'line<br>文本 <em>强调</em>',
    ];

    for (const sample of samples) {
      const validation = markdownAdapter.validate(sample);
      expect(validation.specialNodes, sample).toContain('html');
      expect(
        validation.warnings.some((warning) => warning.includes('原始 HTML')),
        sample,
      ).toBe(true);
    }
  });

  it('detects frontmatter, math, and raw HTML in complex document without dropping them', async () => {
    const complex = loadFixture('complex-document.md');
    const validation = markdownAdapter.validate(complex);

    expect(validation.valid).toBe(true);
    expect(validation.specialNodes).toContain('yaml');
    expect(validation.specialNodes).toContain('math');
    expect(validation.specialNodes).toContain('html');
    expect(validation.warnings.length).toBeGreaterThanOrEqual(1);
    expect(validation.warnings.some((warning) => warning.includes('YAML Front Matter'))).toBe(false);

    const doc = await markdownAdapter.parse(complex);
    const out = await markdownAdapter.serialize(doc);
    expect(out).toContain('title: Phase 0 综合验证文档');
    expect(out).toContain('$E = mc^2$');
    expect(out).toContain('<details>');
    expect(out).toContain('```mermaid');
  });

  it('warns only for complex or invalid YAML Front Matter', () => {
    const simple = markdownAdapter.validate('---\ntitle: Demo\ntags:\n  - a\n---\n\n正文');
    expect(simple.specialNodes).toContain('yaml');
    expect(simple.warnings).toEqual([]);

    const complex = markdownAdapter.validate(
      '---\n# 注释\ntitle: Demo\ndescription: |\n  第一行\n---\n\n正文',
    );
    expect(complex.specialNodes).toContain('yaml');
    expect(
      complex.warnings.some(
        (warning) => warning.includes('YAML Front Matter') && warning.includes('复杂'),
      ),
    ).toBe(true);
    expect(complex.warningDetails[0]).toMatchObject({ code: 'yaml', line: 1 });

    const invalid = markdownAdapter.validate('---\ntitle: Demo\ntags: [unclosed\n---\n\n正文');
    expect(invalid.specialNodes).toContain('yaml');
    expect(
      invalid.warnings.some((warning) => warning.includes('无法解析的 YAML Front Matter')),
    ).toBe(true);
    expect(invalid.warningDetails[0]).toMatchObject({ code: 'yaml', line: 1 });
  });

  it('does not warn for paired footnotes and reports missing or unreferenced definitions', () => {
    const paired = markdownAdapter.validate('正文[^1] 与 [^a]。\n\n[^1]: 一\n[^a]: 甲');
    expect(paired.specialNodes).toContain('footnote');
    expect(paired.warnings).toEqual([]);
    expect(paired.warningDetails).toEqual([]);

    const broken = markdownAdapter.validate(
      '正文[^missing] 与 [^a]。\n\n[^a]: 甲\n[^unused]: 乙',
    );
    expect(broken.valid).toBe(true);
    expect(broken.specialNodes).toContain('footnote');
    expect(broken.warnings).toEqual([
      '检测到未定义的脚注引用：[^missing]，将按普通文本显示。',
      '脚注定义未被引用：[^unused]，不会出现在导出脚注区。',
    ]);
    expect(broken.warningDetails).toEqual([
      {
        code: 'footnote',
        message: '检测到未定义的脚注引用：[^missing]，将按普通文本显示。',
        line: 1,
      },
      {
        code: 'footnote',
        message: '脚注定义未被引用：[^unused]，不会出现在导出脚注区。',
        line: 4,
      },
    ]);

    const codeOnly = markdownAdapter.validate(
      '`[^inline]` 与 \\[^escaped]\n\n```text\n[^fenced]\n```',
    );
    expect(codeOnly.specialNodes).not.toContain('footnote');
    expect(codeOnly.warnings).toEqual([]);
  });
});
