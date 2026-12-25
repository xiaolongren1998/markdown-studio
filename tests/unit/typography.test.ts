import { describe, expect, it, vi } from 'vitest';
import {
  analyzeTypography,
  analyzeTypographyAsync,
  applyTypographyEdits,
  buildTypographyFixPlan,
  compareTypographyIssues,
  formatTypographyLocation,
  type TypographyIssue,
} from '../../src/core/markdown/typography';

function issuesForRule(
  markdown: string,
  ruleId: TypographyIssue['ruleId'],
  options: Parameters<typeof analyzeTypography>[1] = {},
): TypographyIssue[] {
  return analyzeTypography(markdown, options).issues.filter((issue) => issue.ruleId === ruleId);
}

describe('typography: cjk-latin-spacing', () => {
  it('inserts spaces between CJK and Latin letters or digits and reports stable locations', () => {
    const markdown = '第一行\n中文English混合123数字';
    const result = analyzeTypography(markdown);
    const spacing = result.issues.filter((issue) => issue.ruleId === 'cjk-latin-spacing');
    expect(spacing).toHaveLength(4);
    expect(spacing.map((issue) => issue.line)).toEqual([2, 2, 2, 2]);
    expect(spacing.map((issue) => issue.column)).toEqual([3, 10, 12, 15]);
    expect(spacing.every((issue) => issue.replacement === ' ')).toBe(true);
    expect(spacing[0].snippet).toContain('中文English');

    const plan = buildTypographyFixPlan(markdown, result.issues);
    expect(plan.affectedIssues).toBe(4);
    expect(plan.skippedIssueIds).toEqual([]);
    expect(plan.fixedText).toBe('第一行\n中文 English 混合 123 数字');
  });

  it('does not flag protected code, math, links, URLs, paths, front matter, or HTML attributes', () => {
    expect(
      issuesForRule('```\n中文English\n```', 'cjk-latin-spacing'),
    ).toHaveLength(0);
    expect(
      issuesForRule('```\n中文English\n```', 'cjk-latin-spacing', { checkCodeBlocks: true }),
    ).toHaveLength(1);
    expect(
      issuesForRule('`中文English` 正文', 'cjk-latin-spacing'),
    ).toHaveLength(0);
    expect(
      issuesForRule('$中文English$ 正文', 'cjk-latin-spacing'),
    ).toHaveLength(0);
    expect(
      issuesForRule('[中文English](https://example.com/中文English)', 'cjk-latin-spacing'),
    ).toHaveLength(0);
    expect(
      issuesForRule('访问 https://example.com/中文English', 'cjk-latin-spacing'),
    ).toHaveLength(0);
    expect(
      issuesForRule('路径 D:\\notes\\中文English.md', 'cjk-latin-spacing'),
    ).toHaveLength(0);
    expect(
      issuesForRule('---\ntitle: 中文English\n---\n正文', 'cjk-latin-spacing'),
    ).toHaveLength(0);
    expect(
      issuesForRule('<div title="中文English">正文</div>', 'cjk-latin-spacing'),
    ).toHaveLength(0);
    expect(issuesForRule('版本v1.2.3 与 Node.js', 'cjk-latin-spacing')).toHaveLength(1);

    const mixed = '访问 https://example.com/中文English 与 `中文English` 和 正常中文English';
    const spacing = issuesForRule(mixed, 'cjk-latin-spacing');
    expect(spacing).toHaveLength(1);
    expect(buildTypographyFixPlan(mixed, spacing).fixedText).toBe(
      '访问 https://example.com/中文English 与 `中文English` 和 正常中文 English',
    );
  });

  it('skips inline code and fenced code blocks only in the excluded ranges', () => {
    const markdown = '前中文English `代码中文English` 后中文English\n\n```\n代码块中文English\n```';
    const spacing = issuesForRule(markdown, 'cjk-latin-spacing');
    expect(spacing).toHaveLength(2);
    expect(spacing.map((issue) => issue.line)).toEqual([1, 1]);
  });
});

describe('typography: halfwidth-punctuation', () => {
  it('converts half-width punctuation in Chinese context to full-width punctuation', () => {
    const markdown = '你好,世界。这是测试.还有;分号:冒号?问题!感叹';
    const issues = issuesForRule(markdown, 'halfwidth-punctuation');
    expect(issues).toHaveLength(6);
    expect(issues.map((issue) => issue.replacement)).toEqual(['，', '。', '；', '：', '？', '！']);
    expect(buildTypographyFixPlan(markdown, issues).fixedText).toBe(
      '你好，世界。这是测试。还有；分号：冒号？问题！感叹',
    );
  });

  it('does not flag English punctuation, numbers, times, versions, URLs, or ellipsis', () => {
    expect(
      issuesForRule('Hello, world. This is a test; ok: yes? no!', 'halfwidth-punctuation'),
    ).toHaveLength(0);
    expect(
      issuesForRule('版本 1.2, 时间 12:30, 访问 https://a.com/x,y', 'halfwidth-punctuation'),
    ).toHaveLength(0);
    expect(issuesForRule('等等...', 'halfwidth-punctuation')).toHaveLength(0);
    expect(issuesForRule('中文.com', 'halfwidth-punctuation')).toHaveLength(0);
  });

  it('leaves repeated exclamation or question marks to the repeated-punctuation hint rule', () => {
    const result = analyzeTypography('你好!!');
    expect(result.issues.filter((issue) => issue.ruleId === 'halfwidth-punctuation')).toHaveLength(0);
    const repeated = result.issues.filter((issue) => issue.ruleId === 'repeated-punctuation');
    expect(repeated).toHaveLength(1);
    expect(repeated[0].severity).toBe('info');
    expect(repeated[0].replacement).toBeNull();
  });
});

describe('typography: repeated-punctuation', () => {
  it('suggests merging safe repeats and only hints expressive repeats', () => {
    const markdown = '你好。。世界，，继续！！真的？？';
    const issues = issuesForRule(markdown, 'repeated-punctuation');
    expect(issues).toHaveLength(4);
    expect(issues.filter((issue) => issue.replacement !== null).map((issue) => issue.replacement)).toEqual([
      '。',
      '，',
    ]);
    expect(issues.filter((issue) => issue.replacement === null)).toHaveLength(2);

    const plan = buildTypographyFixPlan(markdown, issues);
    expect(plan.affectedIssues).toBe(2);
    expect(plan.skippedIssueIds).toHaveLength(2);
    expect(plan.fixedText).toBe('你好。世界，继续！！真的？？');
  });

  it('allows Chinese and ASCII ellipsis forms without flagging', () => {
    expect(analyzeTypography('等等……').issues).toEqual([]);
    expect(analyzeTypography('wait...').issues).toEqual([]);
  });
});

describe('typography: unpaired-quotes', () => {
  it('accepts balanced Chinese quotes and full-width parentheses, including nesting', () => {
    expect(analyzeTypography('他说：“你好。”她回答：‘好的。’（附注）').issues).toEqual([]);
    expect(analyzeTypography('“外层‘内层’结束”').issues).toEqual([]);
    expect(issuesForRule('中文(附注)与(示例)', 'unpaired-quotes')).toHaveLength(0);
  });

  it('reports missing and extra quote or parenthesis characters without replacement', () => {
    const unclosed = issuesForRule('“你好', 'unpaired-quotes');
    expect(unclosed).toHaveLength(1);
    expect(unclosed[0].message).toContain('未闭合的““”');
    expect(unclosed[0].replacement).toBeNull();

    const extra = issuesForRule('你好”', 'unpaired-quotes');
    expect(extra).toHaveLength(1);
    expect(extra[0].message).toContain('多余的“””');

    expect(issuesForRule('（你好', 'unpaired-quotes')).toHaveLength(1);
    expect(issuesForRule('你好）', 'unpaired-quotes')).toHaveLength(1);
    expect(issuesForRule('“一“二”', 'unpaired-quotes')).toHaveLength(1);

    const halfWidthUnclosed = issuesForRule('(哈哈哈哈', 'unpaired-quotes');
    expect(halfWidthUnclosed).toHaveLength(1);
    expect(halfWidthUnclosed[0].message).toContain('未闭合的“(”');
    expect(issuesForRule('你好)', 'unpaired-quotes')[0].message).toContain('多余的“)”');

    const plan = buildTypographyFixPlan('你好”', extra);
    expect(plan.affectedIssues).toBe(0);
    expect(plan.fixedText).toBe('你好”');
    expect(plan.skippedIssueIds).toEqual([extra[0].id]);
  });

  it('ignores quotes inside code, math, links, and HTML tags', () => {
    expect(issuesForRule('`“` 正常', 'unpaired-quotes')).toHaveLength(0);
    expect(issuesForRule('$“$ 正常', 'unpaired-quotes')).toHaveLength(0);
    expect(issuesForRule('[“](/x) 正常', 'unpaired-quotes')).toHaveLength(0);
    expect(issuesForRule('<span title="“">正常</span>', 'unpaired-quotes')).toHaveLength(0);
  });
});

describe('typography: spacing-whitespace', () => {
  it('is disabled by default and only hints when enabled', () => {
    expect(issuesForRule('你好\u3000世界', 'spacing-whitespace')).toHaveLength(0);

    const enabled = { rules: { 'spacing-whitespace': true } };
    const fullwidth = issuesForRule('你好\u3000世界', 'spacing-whitespace', enabled);
    expect(fullwidth).toHaveLength(1);
    expect(fullwidth[0].severity).toBe('info');
    expect(fullwidth[0].replacement).toBeNull();

    const trailing = issuesForRule('你好  \n下一行\t', 'spacing-whitespace', enabled);
    expect(trailing).toHaveLength(2);
    expect(trailing[0].message).toContain('行尾存在 2 个多余空白');
    expect(trailing[0].fixHint).toContain('硬换行');

    expect(
      issuesForRule('```\n代码  \n```', 'spacing-whitespace', enabled),
    ).toHaveLength(0);
    expect(
      issuesForRule('```\n代码  \n```', 'spacing-whitespace', { ...enabled, checkCodeBlocks: true }),
    ).toHaveLength(1);
  });
});

describe('typography scan, fix plan, and helpers', () => {
  it('respects rule switches, caps issues, and reports truncation', () => {
    const markdown = '中文English中文English';
    const noRules = analyzeTypography(markdown, {
      rules: {
        'cjk-latin-spacing': false,
        'halfwidth-punctuation': false,
        'repeated-punctuation': false,
        'unpaired-quotes': false,
        'spacing-whitespace': false,
      },
    });
    expect(noRules.issues).toEqual([]);

    const capped = analyzeTypography(markdown, { maxIssues: 2 });
    expect(capped.issues).toHaveLength(2);
    expect(capped.stats.truncated).toBe(true);
  });

  it('sorts issues deterministically and formats locations', () => {
    const issues = analyzeTypography('第一行\n中文English,世界').issues;
    expect([...issues].sort(compareTypographyIssues)).toEqual(issues);
    const sorted = [...issues].sort(compareTypographyIssues);
    expect(formatTypographyLocation(sorted[0])).toMatch(/^第 \d+ 行 · 第 \d+ 列$/);
    const duplicate = analyzeTypography('中文English').issues[0];
    expect(compareTypographyIssues(duplicate, { ...duplicate })).toBe(0);
  });

  it('builds non-overlapping edits and skips overlapping or hint-only issues', () => {
    const markdown = '中文English';
    const spacing = analyzeTypography(markdown).issues;
    const accepted: TypographyIssue = {
      ...spacing[0],
      id: 'custom:accepted',
      from: 2,
      to: 3,
      replacement: ' X',
    };
    const overlapping: TypographyIssue = {
      ...spacing[0],
      id: 'custom:overlap',
      from: 2,
      to: 4,
      replacement: 'Y',
    };
    const plan = buildTypographyFixPlan(markdown, [accepted, overlapping, ...spacing]);
    expect(plan.edits.some((edit) => edit.issueId === 'custom:accepted')).toBe(true);
    expect(plan.edits.some((edit) => edit.issueId === 'custom:overlap')).toBe(false);
    expect(plan.skippedIssueIds).toContain('custom:overlap');
    expect(applyTypographyEdits(markdown, plan.edits)).toBe(plan.fixedText);

    const emptyPlan = buildTypographyFixPlan('你好', []);
    expect(emptyPlan).toEqual({
      edits: [],
      affectedIssues: 0,
      skippedIssueIds: [],
      fixedText: '你好',
    });
    expect(applyTypographyEdits('你好', [])).toBe('你好');
  });

  it('reports progress and cancellation in the async scan', async () => {
    const markdown = '中文English\n'.repeat(60);
    const progress = vi.fn();
    const controller = new AbortController();
    const result = await analyzeTypographyAsync(markdown, {
      signal: controller.signal,
      onProgress: (info) => {
        progress(info);
        if (info.ruleIndex >= 1) controller.abort();
      },
    });
    expect(result.stats.cancelled).toBe(true);
    expect(result.issues.length).toBeGreaterThan(0);
    expect(progress).toHaveBeenCalled();
    expect(progress.mock.calls[0][0].ruleId).toBe('cjk-latin-spacing');

    const preAborted = new AbortController();
    preAborted.abort();
    const cancelled = await analyzeTypographyAsync(markdown, { signal: preAborted.signal });
    expect(cancelled.stats.cancelled).toBe(true);
    expect(cancelled.issues).toEqual([]);
  });

  it('scans a large Chinese document asynchronously with a capped issue list', async () => {
    const markdown = '中文English混排，测试。\n'.repeat(4000);
    const result = await analyzeTypographyAsync(markdown, { maxIssues: 100 });
    expect(result.stats.cancelled).toBe(false);
    expect(result.stats.truncated).toBe(true);
    expect(result.issues).toHaveLength(100);
    expect(result.stats.scannedCharacters).toBe(markdown.length);
  });
});
