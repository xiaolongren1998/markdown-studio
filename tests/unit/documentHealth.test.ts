import { describe, expect, it } from 'vitest';
import {
  analyzeDocumentHealth,
  analyzeMarkdownCompatibility,
  analyzeWorkspaceHealth,
  collectMarkdownDocumentLinks,
  type DocumentHealthIssue,
} from '../../src/features/health/documentHealth';
import { findNearestHeadingAtOrBefore } from '../../src/features/health/healthNavigation';
import type { OutlineItem } from '../../src/core/markdown/outline';

function issueKinds(issues: DocumentHealthIssue[]): string[] {
  return issues.map((issue) => issue.kind);
}

describe('documentHealth', () => {
  it('reports broken relative document links with line numbers and handles bare names and anchors', async () => {
    const documentPath = 'C:/ws/docs/guide.md';
    const markdown = [
      '# Guide',
      '',
      'See [missing](./missing.md) and [ok](../index.md).',
      'Also [bare](notes) and [anchored](other.md#intro) and [web](https://example.com).',
      'Mail [mail](mailto:someone@example.com) and [self](#guide).',
    ].join('\n');

    const result = await analyzeDocumentHealth(documentPath, markdown, {
      workspacePath: 'C:/ws',
      workspaceFilePaths: [
        'C:/ws/index.md',
        'C:/ws/docs/guide.md',
        'C:/ws/docs/notes.md',
        'C:/ws/docs/other.md',
      ],
    });

    expect(result.issues).toHaveLength(1);
    const [issue] = result.issues;
    expect(issue.kind).toBe('broken-link');
    expect(issue.severity).toBe('error');
    expect(issue.filePath).toBe(documentPath);
    expect(issue.line).toBe(3);
    expect(issue.message).toContain('链接目标不存在：./missing.md');
    expect(issue.relatedPath).toBe('C:/ws/docs/missing.md');
    expect(issue.fixHint).toContain('相对路径');
    expect(result.scannedLinks).toBe(5);
    expect(result.cancelled).toBe(false);
  });

  it('flags links escaping the workspace and unsupported protocols without checking the network', async () => {
    const documentPath = 'C:/ws/docs/a.md';
    const markdown = [
      '[escape](../../secret.md)',
      '[bad](javascript:void(0))',
      '[ok](b.md)',
    ].join('\n');

    const result = await analyzeDocumentHealth(documentPath, markdown, {
      workspacePath: 'C:/ws',
      workspaceFilePaths: ['C:/ws/docs/a.md', 'C:/ws/docs/b.md'],
    });

    expect(result.issues).toHaveLength(2);
    const [escapeIssue, invalidIssue] = result.issues;
    expect(escapeIssue.kind).toBe('broken-link');
    expect(escapeIssue.severity).toBe('warning');
    expect(escapeIssue.line).toBe(1);
    expect(escapeIssue.message).toContain('工作区范围之外');
    expect(escapeIssue.relatedPath).toBe('C:/secret.md');
    expect(invalidIssue.kind).toBe('broken-link');
    expect(invalidIssue.severity).toBe('warning');
    expect(invalidIssue.message).toContain('链接无法打开');
  });

  it('reports missing local images from Markdown, reference-style and HTML syntax while ignoring remote/data URLs', async () => {
    const documentPath = 'C:/ws/docs/a.md';
    const markdown = [
      '![ok](../assets/present.png)',
      '![gone](./assets/gone.png)',
      '<img src="../assets/html-gone.png" />',
      '![remote](https://example.com/x.png)',
      '![data](data:image/png;base64,abc)',
    ].join('\n');

    const result = await analyzeDocumentHealth(documentPath, markdown, {
      workspacePath: 'C:/ws',
      workspaceFilePaths: [
        'C:/ws/docs/a.md',
        'C:/ws/assets/present.png',
        'C:/ws/assets/html-gone.png',
      ],
      assetPaths: ['C:/ws/assets/present.png'],
    });

    const missing = result.issues.filter((issue) => issue.kind === 'missing-image');
    // html-gone.png is present in the workspace inventory, so only the Markdown file is missing.
    expect(missing).toHaveLength(1);
    expect(missing[0].severity).toBe('error');
    expect(missing[0].line).toBe(2);
    expect(missing[0].message).toContain('缺失本地图片：./assets/gone.png');
    expect(result.scannedImages).toBe(5);
  });

  it('uses the fileExists fallback for local images outside the workspace inventory', async () => {
    const documentPath = 'C:/ws/docs/a.md';
    const result = await analyzeDocumentHealth(documentPath, '![img](./outside.png)', {
      workspacePath: 'C:/ws',
      workspaceFilePaths: ['C:/ws/docs/a.md'],
      assetPaths: [],
      fileExists: (path) => normalizeForTest(path) === normalizeForTest('C:/ws/docs/outside.png'),
    });

    expect(result.issues.some((issue) => issue.kind === 'missing-image')).toBe(false);
  });

  it('reports raw HTML warnings while ignoring paired footnotes', async () => {
    const markdown = [
      '---',
      'title: Demo',
      '---',
      '',
      '# Title',
      '',
      'Text <strong>bold</strong> and <br> break.',
      '',
      'Footnote[^1].',
      '',
      '[^1]: note',
    ].join('\n');

    const issues = analyzeMarkdownCompatibility(markdown, 'C:/ws/a.md');

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      kind: 'markdown-compat',
      severity: 'warning',
      line: 7,
    });
    expect(issues[0].message).toContain('原始 HTML');
  });

  it('reports undefined footnote references and unreferenced definitions', () => {
    const issues = analyzeMarkdownCompatibility(
      ['引用[^missing]。', '', '[^unused]: 未引用', ''].join('\n'),
      'C:/ws/a.md',
    );

    expect(issues).toHaveLength(2);
    expect(issues[0]).toMatchObject({
      kind: 'markdown-compat',
      severity: 'warning',
      line: 1,
    });
    expect(issues[0].message).toContain('未定义的脚注引用：[^missing]');
    expect(issues[0].fixHint).toContain('脚注引用与定义');
    expect(issues[1]).toMatchObject({ line: 3 });
    expect(issues[1].message).toContain('脚注定义未被引用：[^unused]');

    const codeOnly = analyzeMarkdownCompatibility(
      ['`[^inline]` 与转义 \\[^escaped]', '', '```text', '[^fenced]', '```'].join('\n'),
      'C:/ws/a.md',
    );
    expect(codeOnly).toEqual([]);
  });

  it('reports complex or invalid Front Matter compatibility warnings', () => {
    const complexIssues = analyzeMarkdownCompatibility(
      ['---', '# 注释', 'title: Demo', 'author:', '  name: Alice', '---', '', '# Title'].join('\n'),
      'C:/ws/a.md',
    );
    expect(complexIssues).toHaveLength(1);
    expect(complexIssues[0]).toMatchObject({
      kind: 'markdown-compat',
      severity: 'warning',
      line: 1,
    });
    expect(complexIssues[0].message).toContain('YAML Front Matter');
    expect(complexIssues[0].message).toContain('复杂');

    const invalidIssues = analyzeMarkdownCompatibility(
      ['---', 'title: Demo', 'tags: [unclosed', '---', '', '# Title'].join('\n'),
      'C:/ws/a.md',
    );
    expect(invalidIssues).toHaveLength(1);
    expect(invalidIssues[0].message).toContain('无法解析的 YAML Front Matter');
  });

  it('reports extension syntax warnings only when the matching extension is enabled', () => {
    const markdown = ['未闭合 ==高亮 与未闭合 ^上标。', ''].join('\n');
    expect(analyzeMarkdownCompatibility(markdown, 'C:/ws/a.md')).toEqual([]);

    const issues = analyzeMarkdownCompatibility(markdown, 'C:/ws/a.md', {
      highlight: true,
      superscript: true,
    });
    expect(issues).toHaveLength(2);
    expect(issues[0]).toMatchObject({
      kind: 'markdown-compat',
      severity: 'warning',
      line: 1,
    });
    expect(issues[0].message).toContain('高亮');
    expect(issues[0].fixHint).toContain('扩展语法');
    expect(issues[1].message).toContain('上标');
  });

  it('does not warn about supported <br> tags or TypeScript generics', () => {
    expect(analyzeMarkdownCompatibility('第一行<br>第二行\n\n第三行<br/>第四行', 'C:/ws/a.md')).toEqual([]);
    expect(analyzeMarkdownCompatibility('返回 Promise<string>；接收 Array<number>；自定义 foo<T>。', 'C:/ws/a.md')).toEqual([]);
  });

  it('collects inline, reference-style and HTML links with line numbers', () => {
    const links = collectMarkdownDocumentLinks(
      [
        '[inline](a.md)',
        '[reference][ref]',
        '<a href="b.md">html</a>',
        '',
        '[ref]: c.md',
      ].join('\n'),
    );

    expect(links).toEqual([
      { destination: 'a.md', line: 1 },
      { destination: 'c.md', line: 2 },
      { destination: 'b.md', line: 3 },
    ]);
  });

  it('sorts and deduplicates workspace issues, aggregates stats and lists unused images', async () => {
    const report = await analyzeWorkspaceHealth({
      workspacePath: 'C:/ws',
      workspaceFilePaths: ['C:/ws/a.md', 'C:/ws/b.md', 'C:/ws/assets/unused.png'],
      documents: [
        {
          filePath: 'C:/ws/a.md',
          content: '[missing](missing.md) [missing](missing.md)\n![img](assets/missing.png)\n',
        },
        {
          filePath: 'C:/ws/b.md',
          content: '<div>raw</div>\n',
        },
      ],
      assets: [
        { path: 'C:/ws/assets/used.png', relativePath: 'assets/used.png', referenced: true },
        { path: 'C:/ws/assets/unused.png', relativePath: 'assets/unused.png', referenced: false },
      ],
    });

    expect(issueKinds(report.issues)).toEqual([
      'broken-link',
      'missing-image',
      'markdown-compat',
      'unused-image',
    ]);
    expect(report.issues[0].line).toBe(1);
    expect(report.issues[1].line).toBe(2);
    expect(report.issues[3].severity).toBe('info');
    expect(report.issues[3].message).toContain('assets/unused.png');
    expect(report.stats).toMatchObject({
      scannedDocuments: 2,
      scannedLinks: 2,
      scannedImages: 1,
      cancelled: false,
      truncated: false,
    });
  });

  it('stops workspace analysis at the issue limit and honours cancellation', async () => {
    const documents = [
      { filePath: 'C:/ws/a.md', content: '[missing](missing.md)\n![img](gone.png)\n' },
      { filePath: 'C:/ws/b.md', content: '[missing](missing.md)\n' },
    ];

    const limited = await analyzeWorkspaceHealth({
      workspacePath: 'C:/ws',
      workspaceFilePaths: ['C:/ws/a.md', 'C:/ws/b.md'],
      documents,
      maxIssues: 1,
    });
    expect(limited.issues).toHaveLength(1);
    expect(limited.stats.truncated).toBe(true);

    const controller = new AbortController();
    const cancelled = await analyzeWorkspaceHealth({
      workspacePath: 'C:/ws',
      workspaceFilePaths: ['C:/ws/a.md', 'C:/ws/b.md'],
      documents,
      signal: controller.signal,
      onProgress: (processed) => {
        if (processed === 1) controller.abort();
      },
    });
    expect(cancelled.stats.cancelled).toBe(true);
    expect(cancelled.stats.scannedDocuments).toBe(1);
  });

  it('picks the nearest heading at or before the target line for WYSIWYG jumps', () => {
    const outline: OutlineItem[] = [
      { id: 'h-1-1', level: 1, text: 'Title', line: 1 },
      { id: 'h-5-2', level: 2, text: 'Section', line: 5 },
      { id: 'h-12-2', level: 2, text: 'Later', line: 12 },
    ];

    expect(findNearestHeadingAtOrBefore(outline, 7)?.text).toBe('Section');
    expect(findNearestHeadingAtOrBefore(outline, 1)?.text).toBe('Title');
    expect(findNearestHeadingAtOrBefore(outline, 30)?.text).toBe('Later');
    expect(findNearestHeadingAtOrBefore([], 5)).toBeNull();
  });
});

function normalizeForTest(path: string): string {
  return path.replace(/\\/g, '/').toLowerCase();
}
