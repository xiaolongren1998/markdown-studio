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
    expect(html).toContain('data-footnotes');
    expect(html).not.toContain('[^1]');
  });

  it('renders an accessible Chinese footnote section with consistent internal anchors', async () => {
    const md = [
      '正文[^a]，再次[^a]，另一[^中文]。',
      '',
      '[^a]: 甲',
      '[^中文]: 中文脚注',
      '',
      '[^unused]: 未使用',
    ].join('\n');
    const html = await markdownToHtmlFragment(md);

    expect(html).not.toContain('[^a]');
    expect(html).not.toContain('[^中文]');
    expect(html).not.toContain('未使用');
    expect(html).not.toContain('Footnotes');
    expect(html).toContain('<section data-footnotes="" class="footnotes">');
    expect(html).toContain('class="sr-only"');
    expect(html).toContain('>脚注</h2>');
    expect(html).toContain('data-footnote-backref');
    expect(html).toContain('aria-label="返回引用 1"');
    expect(html).toContain('aria-label="返回引用 1-2"');
    expect(html).toContain('aria-label="返回引用 2"');

    const ids = new Set(Array.from(html.matchAll(/\bid="([^"]+)"/g), (match) => match[1]));
    const localTargets = Array.from(
      html.matchAll(/\bhref="#([^"]+)"/g),
      (match) => match[1],
    );
    expect(localTargets.some((target) => target.includes('fnref-a'))).toBe(true);
    expect(localTargets.some((target) => target.includes('fn-a'))).toBe(true);
    for (const target of localTargets) {
      expect(ids.has(target), `Missing fragment target for #${target}`).toBe(true);
    }
    expect(Array.from(ids).filter((id) => id.startsWith('user-content-user-content-'))).toEqual([]);

    const standalone = await buildStandaloneHtml(md, { title: '脚注导出', theme: 'light' });
    expect(standalone).toContain('data-footnotes');
    expect(standalone).toContain('.footnotes {');
    expect(standalone).toContain('.sr-only {');
    expect(standalone).not.toContain('[^a]');
  });

  it('keeps undefined footnote-like text without emitting a footnote section', async () => {
    const html = await markdownToHtmlFragment('引用[^missing]。');
    expect(html).toContain('[^missing]');
    expect(html).not.toContain('data-footnotes');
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

  it('embeds typography settings in exported HTML and sanitizes font stacks', async () => {
    const html = await buildStandaloneHtml('# 你好\n\n正文段落。', {
      title: '排版导出',
      theme: 'light',
      typography: {
        fontSize: 18,
        lineHeight: 2.1,
        paragraphSpacing: 1.4,
        bodyFontFamily: "'Noto Sans CJK SC', sans-serif",
        codeFontFamily: "'JetBrains Mono', monospace",
      },
    });
    expect(html).toContain("font-family: 'Noto Sans CJK SC', sans-serif");
    expect(html).toContain('font-size: 18px');
    expect(html).toContain('line-height: 2.1');
    expect(html).toContain('margin: 0 0 1.4em');
    expect(html).toContain("font-family: 'JetBrains Mono', monospace");

    const unsafe = await buildStandaloneHtml('# x', {
      title: 'x',
      theme: 'light',
      typography: {
        fontSize: 999,
        lineHeight: 0.1,
        paragraphSpacing: 99,
        bodyFontFamily: 'Arial; } body { background: url(x)',
        codeFontFamily: 'monospace; color: red',
      },
    });
    expect(unsafe).not.toContain('url(x)');
    expect(unsafe).not.toContain('color: red');
    expect(unsafe).toContain('font-size: 24px');
    expect(unsafe).toContain('line-height: 1.2');
    expect(unsafe).toContain('margin: 0 0 2.5em');
    expect(unsafe).toContain("font-family: 'Microsoft YaHei UI'");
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

  it('summarizes CRLF, list and boolean Front Matter without leaking raw delimiters', async () => {
    const md =
      '---\r\ntitle: CRLF 导出\r\ntags: [a, b]\r\nauthors:\r\n  - Alice\r\n  - Bob\r\ndraft: false\r\n---\r\n\r\n# 正文';
    const fm = extractFrontMatter(md);
    expect(fm.raw).toBe(
      'title: CRLF 导出\ntags: [a, b]\nauthors:\n  - Alice\n  - Bob\ndraft: false',
    );
    expect(fm.fields).toEqual({
      title: 'CRLF 导出',
      tags: 'a, b',
      authors: 'Alice, Bob',
      draft: 'false',
    });
    expect(fm.body.trim()).toBe('# 正文');

    const html = await buildStandaloneHtml(md, {
      title: 'fallback',
      theme: 'light',
      includeFrontMatter: true,
    });
    expect(html).toContain('<title>CRLF 导出</title>');
    expect(html).toContain('class="doc-meta"');
    expect(html).toContain('<strong>tags:</strong> a, b');
    expect(html).toContain('<strong>authors:</strong> Alice, Bob');
    expect(html).not.toContain('tags: [a, b]');
    expect(html).not.toContain('<hr');

    const withoutMeta = await buildStandaloneHtml(md, {
      title: 'fallback',
      theme: 'light',
      includeFrontMatter: false,
    });
    expect(withoutMeta).not.toContain('class="doc-meta"');
    expect(withoutMeta).toContain('<h1 id="正文">正文</h1>');
    expect(withoutMeta).not.toContain('tags: [a, b]');

    const fragment = await markdownToHtmlFragment(md);
    expect(fragment).not.toContain('---');
    expect(fragment).not.toContain('CRLF 导出');
    expect(fragment).toContain('<h1 id="正文">正文</h1>');
  });

  it('falls back to simple scalar fields for complex Front Matter summaries', async () => {
    const md =
      '---\n# 注释\ntitle: 复杂导出\ndescription: |\n  第一行\n  第二行\n---\n\n# 正文';
    const fm = extractFrontMatter(md);
    expect(fm.fields.title).toBe('复杂导出');
    expect(fm.fields.description).toBeUndefined();

    const html = await buildStandaloneHtml(md, {
      title: 'fallback',
      theme: 'light',
      includeFrontMatter: true,
    });
    expect(html).toContain('<title>复杂导出</title>');
    expect(html).toContain('<strong>title:</strong> 复杂导出');
    expect(html).not.toContain('<strong>description:</strong>');
    expect(html).not.toContain('第一行');
  });
});
