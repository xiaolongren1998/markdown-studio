import { describe, expect, it } from 'vitest';
import {
  buildStandaloneHtml,
  extractFrontMatter,
  markdownToHtmlFragment,
} from '../../src/core/markdown/exporter';
import { extractMermaidBlocks } from '../../src/core/markdown/mermaidRenderer';

describe('exporter & mermaid helpers', () => {
  it('extracts YAML front matter fields and strips them from body', () => {
    const md = `---\ntitle: 测试文档\nauthor: Alice\n---\n\n# 正文`;
    const fm = extractFrontMatter(md);
    expect(fm.fields.title).toBe('测试文档');
    expect(fm.fields.author).toBe('Alice');
    expect(fm.body.trim()).toBe('# 正文');
  });

  it('sanitizes unsafe scripts while preserving KaTeX, footnotes, and tables', async () => {
    const md = [
      '# 标题',
      '',
      '行内公式 $E = mc^2$ 与脚注[^1]。',
      '',
      '<script>alert(1)</script>',
      '',
      '| A | B |',
      '|---|---|',
      '| 1 | 2 |',
      '',
      '[^1]: 脚注说明',
    ].join('\n');

    const html = await markdownToHtmlFragment(md);
    expect(html).not.toContain('<script>');
    expect(html).toContain('katex');
    expect(html).toContain('<table>');
    expect(html).toContain('脚注说明');
  });

  it('builds standalone HTML with theme styles and rendered mermaid SVG', async () => {
    const md = `---\ntitle: 导出测试\n---\n\n\`\`\`mermaid\nflowchart LR\n  A --> B\n\`\`\``;
    const html = await buildStandaloneHtml(md, {
      title: 'fallback',
      theme: 'dark',
      includeFrontMatter: true,
      renderMermaid: async () => ({ svg: '<svg data-test="mermaid"></svg>' }),
    });

    expect(html).toContain('<title>导出测试</title>');
    expect(html).toContain('#111318');
    expect(html).toContain('<svg data-test="mermaid"></svg>');
  });

  it('resolves local image sources into self-contained data URLs before sanitization', async () => {
    const seen: string[] = [];
    const html = await markdownToHtmlFragment(
      [
        '![相对图](./assets/pic.png)',
        '',
        '![绝对图](C:/Users/demo/pic.jpg)',
        '',
        '<img src="./assets/raw.png" alt="raw">',
        '',
        '![远程图](https://example.com/remote.png)',
      ].join('\n'),
      async (src) => {
        seen.push(src);
        if (src.startsWith('http')) return null;
        return `data:image/png;base64,RESOLVED${seen.length}`;
      },
    );

    expect(seen).toEqual([
      './assets/pic.png',
      'C:/Users/demo/pic.jpg',
      './assets/raw.png',
      'https://example.com/remote.png',
    ]);
    expect(html).toContain('src="data:image/png;base64,RESOLVED1"');
    expect(html).toContain('src="data:image/png;base64,RESOLVED2"');
    expect(html).toContain('src="data:image/png;base64,RESOLVED3"');
    expect(html).not.toContain('C:/Users/demo/pic.jpg');
    expect(html).toContain('src="https://example.com/remote.png"');
  });

  it('extracts mermaid blocks with line numbers', () => {
    const md = `# 标题\n\n\`\`\`mermaid\ngraph TD\n  A-->B\n\`\`\`\n`;
    const blocks = extractMermaidBlocks(md);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].line).toBe(3);
    expect(blocks[0].code).toContain('A-->B');
  });
});
