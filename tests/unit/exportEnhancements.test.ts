import { describe, expect, it } from 'vitest';
import { buildStandaloneHtml, markdownToHtmlFragment } from '../../src/core/markdown/exporter';
import {
  PAGE_TEMPLATE_MAX_LENGTH,
  buildCssContentValue,
  buildPageMarginRules,
  buildTocHtml,
  sanitizePageTemplate,
  slugifyHeadingText,
} from '../../src/core/markdown/exportEnhancements';

const TOC_MARKDOWN = [
  '# 总览',
  '',
  '## 安装',
  '',
  '### 细节',
  '',
  '## 安装',
  '',
  '参见 [安装](#安装)。',
].join('\n');

describe('export enhancements', () => {
  it('assigns stable unique heading ids and normalizes internal heading links', async () => {
    const html = await markdownToHtmlFragment(TOC_MARKDOWN);
    expect(html).toContain('<h1 id="总览">总览</h1>');
    expect(html).toContain('<h2 id="安装">安装</h2>');
    expect(html).toContain('<h2 id="安装-2">安装</h2>');
    expect(html).toContain('href="#%E5%AE%89%E8%A3%85"');
    expect(slugifyHeadingText('安装 步骤')).toBe('安装-步骤');
    expect(slugifyHeadingText('   ')).toBe('section');
  });

  it('builds a TOC limited by depth with links matching heading ids', async () => {
    const html = await buildStandaloneHtml(TOC_MARKDOWN, {
      title: 'TOC',
      theme: 'light',
      includeToc: true,
      tocMaxDepth: 2,
    });
    expect(html).toContain('class="doc-toc"');
    expect(html).toContain('href="#总览"');
    expect(html).toContain('href="#安装-2"');
    expect(html).not.toContain('href="#细节"');
    expect(html).toContain('class="toc-level-2"');
    expect(html).not.toContain('class="toc-level-3"');

    const deep = await buildStandaloneHtml(TOC_MARKDOWN, {
      title: 'TOC',
      theme: 'light',
      includeToc: true,
      tocMaxDepth: 3,
    });
    expect(deep).toContain('href="#细节"');

    const without = await buildStandaloneHtml(TOC_MARKDOWN, { title: 'TOC', theme: 'light' });
    expect(without).not.toContain('class="doc-toc"');

    expect(buildTocHtml([])).toBe('');
  });

  it('excludes the generated footnote section heading from heading anchors and TOC', async () => {
    const md = '# 正文\n\n引用[^1]。\n\n[^1]: 脚注内容';
    const html = await buildStandaloneHtml(md, {
      title: '脚注',
      theme: 'light',
      includeToc: true,
    });
    expect(html).toContain('class="doc-toc"');
    expect(html).toContain('href="#正文"');
    expect(html).not.toContain('href="#脚注"');
    expect(html).not.toContain('<h2 id="脚注"');
  });

  it('wraps code lines for CSS counters without adding numbers to copied text', async () => {
    const md = '```ts\nconst a = 1;\n\nconst b = 2;\n```';
    const html = await buildStandaloneHtml(md, {
      title: '行号',
      theme: 'light',
      codeLineNumbers: true,
    });
    expect(html).toContain('class="code-with-line-numbers"');
    expect(html).toContain('<span class="code-line">const a = 1;</span>');
    expect(html).toContain('<span class="code-line"></span>');
    expect(html).toContain('<span class="code-line">const b = 2;</span>');
    expect(html).toContain('counter-increment: code-line');
    expect(html).toContain('user-select: none');
    expect(html).toContain('<span class="code-line">const a = 1;</span>\n<span class="code-line"></span>\n<span class="code-line">const b = 2;</span>');
    expect(html).not.toMatch(/<span class="code-line">\s*1\s*<\/span>/);
  });

  it('keeps mermaid language blocks out of line-number wrapping and degrades to code on failure', async () => {
    const md = '```mermaid\nflowchart LR\n  A --> B\n```';
    const rendered = await buildStandaloneHtml(md, {
      title: '图表',
      theme: 'light',
      codeLineNumbers: true,
      renderMermaid: async () => ({ svg: '<svg data-test="mermaid"></svg>' }),
    });
    expect(rendered).toContain('<svg data-test="mermaid"></svg>');
    expect(rendered).not.toContain('<pre class="code-with-line-numbers"');

    const failed = await buildStandaloneHtml(md, {
      title: '图表',
      theme: 'light',
      renderMermaid: async () => ({ error: '语法错误' }),
    });
    expect(failed).toContain('class="mermaid-error"');
    expect(failed).toContain('Mermaid 语法错误');
    expect(failed).toContain('flowchart LR');
  });

  it('renders page numbers and header/footer templates in @page margin boxes', async () => {
    const html = await buildStandaloneHtml('# 标题\n\n正文', {
      title: '文档标题',
      theme: 'light',
      showPageNumbers: true,
      headerTemplate: '{title} · {date}',
      footerTemplate: '第 {page} 页 / 共 {total} 页',
    });
    expect(html).toContain('@page {');
    expect(html).toContain('@top-center');
    expect(html).toContain('@bottom-center');
    expect(html).toContain('counter(page)');
    expect(html).toContain('counter(pages)');

    const defaultPageNumbers = await buildStandaloneHtml('# 标题', {
      title: '文档',
      theme: 'light',
      showPageNumbers: true,
    });
    expect(defaultPageNumbers).toContain('@bottom-center { content: "第 " counter(page) " 页 / 共 " counter(pages) " 页";');

    const plain = await buildStandaloneHtml('# 标题', { title: '文档', theme: 'light' });
    expect(plain).not.toContain('@bottom-center');
    expect(plain).not.toContain('@top-center');

    const hideFirst = await buildStandaloneHtml('# 标题', {
      title: '文档',
      theme: 'light',
      showPageNumbers: true,
      hideFirstPageNumber: true,
    });
    expect(hideFirst).toContain('@page :first { @bottom-center { content: none; } }');
  });

  it('sanitizes page templates and escapes CSS content values', () => {
    expect(sanitizePageTemplate('  页脚\n\t文本  ')).toBe('页脚 文本');
    expect(sanitizePageTemplate('x'.repeat(PAGE_TEMPLATE_MAX_LENGTH + 10))).toHaveLength(
      PAGE_TEMPLATE_MAX_LENGTH,
    );
    expect(buildCssContentValue('{title} - {page}', { title: 'A"B', date: '2026' })).toBe(
      '"A\\"B" " - " counter(page)',
    );
    const rules = buildPageMarginRules({ headerTemplate: '{title}', title: '标题', date: '日期' });
    expect(rules).toContain('@top-center');
    expect(rules).toContain('"标题"');
  });
});
