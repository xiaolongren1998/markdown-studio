// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import { markdownToPlainText } from '../../src/core/markdown/plainText';
import {
  analyzeClipboardHtmlImages,
  buildCopyAsPayload,
  cleanClipboardHtml,
} from '../../src/features/editor/copyAs';

describe('markdownToPlainText', () => {
  it('strips heading, emphasis, link, inline code and image markup', () => {
    const md = [
      '# 标题',
      '',
      '这是 **粗体**、*斜体*、~~删除~~ 与 `code`，以及 [链接](https://example.com) 和 ![示例图](./assets/a.png)。',
    ].join('\n');

    const text = markdownToPlainText(md);
    expect(text).toContain('标题');
    expect(text).toContain('这是 粗体、斜体、删除 与 code，以及 链接 (https://example.com) 和 示例图。');
    expect(text).not.toContain('#');
    expect(text).not.toContain('**');
    expect(text).not.toContain('`');
    expect(text).not.toContain('![');
    expect(text).not.toContain('](');
  });

  it('keeps code block contents intact and strips list markers', () => {
    const md = [
      '- 第一项',
      '- 第二项',
      '',
      '```ts',
      'const a = "**not bold**";',
      '  const b = 2;',
      '```',
    ].join('\n');

    const text = markdownToPlainText(md);
    expect(text).toContain('• 第一项');
    expect(text).toContain('• 第二项');
    expect(text).toContain('const a = "**not bold**";');
    expect(text).toContain('  const b = 2;');
  });

  it('renders ordered lists and tables without Markdown separators', () => {
    const md = ['1. 甲', '2. 乙', '', '| 列1 | 列2 |', '| --- | --- |', '| A | B |'].join('\n');
    const text = markdownToPlainText(md);
    expect(text).toContain('1. 甲');
    expect(text).toContain('2. 乙');
    expect(text).toContain('列1 | 列2');
    expect(text).toContain('A | B');
    expect(text).not.toContain('---');
  });

  it('omits front matter and returns empty text for blank input', () => {
    expect(markdownToPlainText('---\ntitle: 示例\n---\n\n正文')).toBe('正文');
    expect(markdownToPlainText('   ')).toBe('');
  });
});

describe('clipboard HTML helpers', () => {
  it('removes editor internal attributes but keeps image restoration markers', () => {
    const html =
      '<div data-pm-slice="0 0 []" contenteditable="true"><img data-type="image-block" data-markdown-src="./assets/a.png" src="data:image/png;base64,AAAA"></div>';
    const cleaned = cleanClipboardHtml(html);
    expect(cleaned).not.toContain('data-pm-slice');
    expect(cleaned).not.toContain('contenteditable');
    expect(cleaned).toContain('data-markdown-src="./assets/a.png"');
    expect(cleaned).toContain('data-type="image-block"');
  });

  it('distinguishes image-only and mixed selections', () => {
    expect(analyzeClipboardHtmlImages('<img src="./assets/a.png" alt="a">')).toEqual({
      sources: ['./assets/a.png'],
      imageOnly: true,
    });
    expect(analyzeClipboardHtmlImages('<p>文字</p><img src="./assets/a.png">')).toEqual({
      sources: ['./assets/a.png'],
      imageOnly: false,
    });
    expect(analyzeClipboardHtmlImages('<p>无图</p>')).toEqual({ sources: [], imageOnly: false });
  });
});

describe('buildCopyAsPayload', () => {
  it('keeps Markdown source with relative image paths unchanged', async () => {
    const markdown = '文字\n\n![图](./assets/a.png)';
    const payload = await buildCopyAsPayload({ format: 'markdown', markdown });
    expect(payload).toEqual({
      format: 'markdown',
      html: '',
      plainText: markdown,
      png: null,
      imageOnly: false,
    });
  });

  it('produces plain text without Markdown markup', async () => {
    const payload = await buildCopyAsPayload({ format: 'plain', markdown: '# 标题\n\n**内容**' });
    expect(payload.plainText).toBe('标题\n\n内容');
    expect(payload.html).toBe('');
  });

  it('converts Markdown to clean HTML and embeds local images as data URLs', async () => {
    const dataUrl = 'data:image/png;base64,AAAA';
    const resolveImageSrc = vi.fn().mockResolvedValue(dataUrl);
    const payload = await buildCopyAsPayload({
      format: 'html',
      markdown: '文字\n\n![图](./assets/a.png)',
      resolveImageSrc,
    });

    expect(resolveImageSrc).toHaveBeenCalledWith('./assets/a.png');
    expect(payload.plainText).toBe('文字\n\n![图](./assets/a.png)');
    expect(payload.html).toContain('data-markdown-src="./assets/a.png"');
    expect(payload.html).toContain(`src="${dataUrl}"`);
    expect(payload.imageOnly).toBe(false);
    expect(payload.png).toBeNull();
  });

  it('cleans editor HTML input and keeps relative images when resolution fails', async () => {
    const payload = await buildCopyAsPayload({
      format: 'html',
      markdown: '文字 ![图](./assets/a.png)',
      html: '<p data-pm-slice="1 1 []">文字 <img src="./assets/a.png" alt="图"></p>',
      resolveImageSrc: vi.fn().mockRejectedValue(new Error('missing')),
    });
    expect(payload.html).not.toContain('data-pm-slice');
    expect(payload.html).toContain('src="./assets/a.png"');
    expect(payload.html).not.toContain('data-markdown-src');
  });

  it('produces a PNG blob for an image-only rich copy', async () => {
    const dataUrl = 'data:image/png;base64,AAAA';
    const payload = await buildCopyAsPayload({
      format: 'html',
      markdown: '![图](./assets/a.png)',
      html: '<img data-type="image-block" src="./assets/a.png" alt="图">',
      resolveImageSrc: vi.fn().mockResolvedValue(dataUrl),
    });
    expect(payload.imageOnly).toBe(true);
    expect(payload.png?.type).toBe('image/png');
    expect(payload.html).toContain(`src="${dataUrl}"`);
  });
});
