import { describe, expect, it } from 'vitest';
import {
  buildStandaloneHtml,
  markdownToHtmlFragment,
} from '../../src/core/markdown/exporter';

const ENABLED = {
  highlight: true,
  superscript: true,
  subscript: true,
  definitionList: true,
};

const SOURCE = [
  '==高亮文本== 与 ^上标^ 与 H~2~O 与 **加粗**。',
  '',
  '术语',
  ': 第一条描述',
  ': 第二条描述',
].join('\n');

describe('extension syntax export', () => {
  it('keeps extension syntax as plain text for default GFM exports', async () => {
    const html = await markdownToHtmlFragment(SOURCE);
    expect(html).not.toContain('<mark');
    expect(html).not.toContain('<sup');
    expect(html).not.toContain('<sub');
    expect(html).not.toContain('<dl');
    expect(html).toContain('==高亮文本==');
    expect(html).toContain('^上标^');
    expect(html).toContain('术语');
    expect(html).toContain(': 第一条描述');
    expect(html).not.toContain('高亮文本</mark>');
  });

  it('renders semantic HTML elements when extensions are enabled', async () => {
    const html = await markdownToHtmlFragment(SOURCE, undefined, ENABLED);
    expect(html).toContain('<mark>高亮文本</mark>');
    expect(html).toContain('<sup>上标</sup>');
    expect(html).toContain('<sub>2</sub>');
    expect(html).toContain('<strong>加粗</strong>');
    expect(html).toContain('<dl>');
    expect(html).toContain('<dt>术语</dt>');
    expect(html).toContain('<dd>第一条描述</dd>');
    expect(html).toContain('<dd>第二条描述</dd>');
    expect(html).not.toContain('==高亮文本==');
  });

  it('renders each extension independently', async () => {
    const html = await markdownToHtmlFragment(SOURCE, undefined, { highlight: true });
    expect(html).toContain('<mark>高亮文本</mark>');
    expect(html).not.toContain('<sup>');
    expect(html).not.toContain('<sub>');
    expect(html).not.toContain('<dl>');
    expect(html).toContain('^上标^');
  });

  it('does not conflict with strikethrough and keeps sanitizer protection', async () => {
    const html = await markdownToHtmlFragment(
      '~~删除线~~ 与 ~下标~ 与 ==高亮==\n\n<script>alert(1)</script>',
      undefined,
      { highlight: true, subscript: true },
    );
    expect(html).toContain('<del>删除线</del>');
    expect(html).toContain('<sub>下标</sub>');
    expect(html).toContain('<mark>高亮</mark>');
    expect(html).not.toContain('<script>');
  });

  it('includes extension styles in standalone HTML exports', async () => {
    const standalone = await buildStandaloneHtml(SOURCE, {
      title: '扩展语法导出',
      theme: 'light',
      extensions: ENABLED,
    });
    expect(standalone).toContain('<mark>高亮文本</mark>');
    expect(standalone).toContain('mark {');
    expect(standalone).toContain('dl {');
    expect(standalone).toContain('dt {');
    expect(standalone).toContain('dd {');
  });
});
