import { describe, expect, it } from 'vitest';
import {
  analyzeModeSwitchPreview,
  isEquivalentMarkdownForModeSwitch,
  MODE_SWITCH_PREVIEW_MAX_ITEMS,
} from '../../src/features/editor/modeSwitchPreview';

describe('modeSwitchPreview', () => {
  it('treats line-ending, trailing-space and final-newline differences as equivalent', () => {
    const original = '# 标题  \r\n\r\n正文内容。\r\n\r\n';
    const target = '# 标题\n\n正文内容。';

    expect(isEquivalentMarkdownForModeSwitch(original, target)).toBe(true);
    const preview = analyzeModeSwitchPreview(original, target);
    expect(preview.changed).toBe(false);
    expect(preview.items).toEqual([]);
    expect(preview.summary).toMatchObject({ itemCount: 0, highRiskCount: 0 });
  });

  it('classifies non-canonical list markers as low-risk formatting-only changes', () => {
    const original = '* 项目一\n* 项目二';
    const target = '- 项目一\n- 项目二';

    const preview = analyzeModeSwitchPreview(original, target);

    expect(preview.changed).toBe(true);
    expect(preview.formattingOnly).toBe(true);
    expect(preview.summary.highRiskCount).toBe(0);
    expect(preview.items).toHaveLength(1);
    expect(preview.items[0]).toMatchObject({
      code: 'format-changed',
      category: 'format',
      risk: 'low',
    });
    expect(preview.items[0].detail).toContain('列表符号');
  });

  it('flags front matter loss as a high-risk change', () => {
    const original = '---\ntitle: 测试\nauthor: 作者\n---\n\n# 正文标题\n\n正文段落。';
    const target = '# 正文标题\n\n正文段落。';

    const preview = analyzeModeSwitchPreview(original, target);

    expect(preview.changed).toBe(true);
    expect(preview.formattingOnly).toBe(false);
    expect(preview.summary.highRiskCount).toBeGreaterThanOrEqual(1);
    expect(preview.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'frontmatter-lost',
          risk: 'high',
          line: 1,
        }),
      ]),
    );
  });

  it('does not flag simple Front Matter that round-trips unchanged', () => {
    const markdown = '---\ntitle: 测试\ndraft: false\ntags: [a, b]\n---\n\n# 标题\n\n正文段落。';
    const preview = analyzeModeSwitchPreview(markdown, markdown);

    expect(preview.changed).toBe(false);
    expect(preview.items).toEqual([]);
    expect(preview.summary.highRiskCount).toBe(0);
  });

  it('reports lost extension nodes only when extension syntax is enabled', () => {
    const source = '==高亮== 与 ^上标^\n';
    const preserved = analyzeModeSwitchPreview(source, source, {
      highlight: true,
      superscript: true,
    });
    expect(preserved.changed).toBe(false);
    expect(preserved.items).toEqual([]);

    const lost = analyzeModeSwitchPreview(source, '==高亮== 与 上标\n', {
      highlight: true,
      superscript: true,
    });
    expect(
      lost.items.some(
        (item) =>
          item.code === 'structure-changed' &&
          item.detail.includes('上标：1 → 0'),
      ),
    ).toBe(true);
  });

  it('warns about complex or invalid YAML Front Matter while keeping safe loss detection', () => {
    const complex =
      '---\n# 注释\ntitle: 测试\ndescription: |\n  第一行\n---\n\n正文段落。';
    const complexPreview = analyzeModeSwitchPreview(complex, complex);
    expect(complexPreview.changed).toBe(true);
    expect(complexPreview.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'frontmatter-risk',
          risk: 'low',
          line: 1,
        }),
      ]),
    );
    const complexItem = complexPreview.items.find((item) => item.code === 'frontmatter-risk');
    expect(complexItem?.detail).toContain('注释');
    expect(complexItem?.detail).toContain('多行字符串');

    const invalid = '---\ntitle: 测试\ntags: [unclosed\n---\n\n正文段落。';
    const invalidPreview = analyzeModeSwitchPreview(invalid, invalid);
    expect(invalidPreview.changed).toBe(true);
    expect(invalidPreview.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'frontmatter-risk',
          risk: 'high',
          line: 1,
        }),
      ]),
    );
  });

  it('flags raw HTML removal and rewriting as high-risk changes', () => {
    const original = '# 标题\n\n<div class="box">原始内容</div>\n\n段落。';
    const removed = analyzeModeSwitchPreview(original, '# 标题\n\n段落。');
    expect(removed.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'html-lost', risk: 'high' }),
      ]),
    );

    const rewritten = analyzeModeSwitchPreview(
      original,
      '# 标题\n\n<div class="other">原始内容</div>\n\n段落。',
    );
    expect(rewritten.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'html-changed', risk: 'high' }),
      ]),
    );
  });

  it('does not flag preserved GFM footnotes as a risk', () => {
    const source = '正文[^1] 与 [^a]。\n\n[^1]: 脚注\n[^a]: 甲';
    const preview = analyzeModeSwitchPreview(source, source);
    expect(preview.changed).toBe(false);
    expect(preview.items).toEqual([]);
  });

  it('flags footnote, math and extension syntax changes as high-risk', () => {
    const footnotePreview = analyzeModeSwitchPreview(
      '正文引用[^1]\n\n[^1]: 脚注内容',
      '正文引用\n\n脚注内容',
    );
    expect(footnotePreview.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'footnote-changed', risk: 'high' }),
      ]),
    );

    const mathPreview = analyzeModeSwitchPreview(
      '公式 $E = mc^2$ 结束。',
      '公式 E = mc^2 结束。',
    );
    expect(mathPreview.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'math-changed', risk: 'high' }),
      ]),
    );

    const mermaidPreview = analyzeModeSwitchPreview(
      '```mermaid\nsequenceDiagram\n  A->>B: 消息\n```',
      '```mermaid\nsequenceDiagram\n  A->>B: 改动\n```',
    );
    expect(mermaidPreview.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'extension-changed', risk: 'high' }),
      ]),
    );
  });

  it('detects heading level and nested list structure changes', () => {
    const headingPreview = analyzeModeSwitchPreview('## 标题\n\n正文', '### 标题\n\n正文');
    expect(headingPreview.changed).toBe(true);
    expect(headingPreview.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'heading-structure', risk: 'low' }),
      ]),
    );
    expect(headingPreview.items[0].detail).toContain('H2×1');

    const listPreview = analyzeModeSwitchPreview(
      '- 一级\n  - 二级',
      '- 一级\n- 二级',
    );
    expect(listPreview.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'list-structure', risk: 'low' }),
      ]),
    );
    expect(listPreview.formattingOnly).toBe(false);
  });

  it('detects text-only and resource target changes', () => {
    const textPreview = analyzeModeSwitchPreview('# 标题\n\n原始段落。', '# 标题\n\n修改后的段落。');
    expect(textPreview.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'text-changed', category: 'text', risk: 'low' }),
      ]),
    );
    expect(textPreview.summary.added).toBeGreaterThan(0);
    expect(textPreview.summary.removed).toBeGreaterThan(0);

    const linkPreview = analyzeModeSwitchPreview(
      '查看 [链接](https://example.com/a)。',
      '查看 [链接](https://example.com/b)。',
    );
    expect(linkPreview.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'resource-changed', risk: 'low' }),
      ]),
    );
  });

  it('caps reported items while keeping the diff available', () => {
    const original = Array.from({ length: 20 }, (_, index) => `## 标题 ${index}`).join('\n\n');
    const target = original.replace('## 标题 0', '### 标题 0');
    const preview = analyzeModeSwitchPreview(original, target);

    expect(preview.items.length).toBeLessThanOrEqual(MODE_SWITCH_PREVIEW_MAX_ITEMS);
    expect(preview.summary.truncated || preview.items.length <= MODE_SWITCH_PREVIEW_MAX_ITEMS).toBe(true);
    expect(preview.diff.lines.length).toBeGreaterThan(0);
  });
});
