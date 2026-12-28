import { describe, expect, it } from 'vitest';
import {
  addFrontMatterEntry,
  analyzeFrontMatter,
  insertEmptyFrontMatter,
  parseFrontMatterRegion,
  removeFrontMatterEntry,
  renameFrontMatterEntry,
  replaceFrontMatterContentInMarkdown,
  replaceFrontMatterRaw,
  splitFrontMatterDocument,
  suggestFrontMatterKey,
  updateFrontMatterEntry,
  validateFrontMatterYaml,
} from '../../src/core/markdown/frontMatter';

const SIMPLE_RAW = ['title: Front Matter 测试', 'date: 2026-12-14', 'draft: false'].join('\n');

describe('Front Matter region parsing', () => {
  it('locates a leading LF Front Matter block and keeps the body intact', () => {
    const markdown = `---\n${SIMPLE_RAW}\n---\n\n# 正文标题\n\n正文内容。\n`;
    const region = parseFrontMatterRegion(markdown);

    expect(region).not.toBeNull();
    expect(region?.raw).toBe(SIMPLE_RAW);
    expect(region?.eol).toBe('\n');
    expect(region?.body).toBe('\n# 正文标题\n\n正文内容。\n');
  });

  it('detects CRLF documents and keeps CRLF when replacing content', () => {
    const markdown = `---\r\ntitle: CRLF 测试\r\ndraft: false\r\n---\r\n\r\n# 标题\r\n`;
    const region = parseFrontMatterRegion(markdown);

    expect(region).not.toBeNull();
    expect(region?.eol).toBe('\r\n');
    expect(region?.raw).toBe('title: CRLF 测试\r\ndraft: false');
    expect(region?.body).toBe('\r\n# 标题\r\n');

    const replaced = replaceFrontMatterContentInMarkdown(markdown, 'title: 新标题\ndraft: false');
    expect(replaced).toBe('---\r\ntitle: 新标题\r\ndraft: false\r\n---\r\n\r\n# 标题\r\n');
  });

  it('returns null when the document has no closed leading block', () => {
    expect(parseFrontMatterRegion('# 标题\n\n---\ntitle: x\n---\n')).toBeNull();
    expect(parseFrontMatterRegion('---\ntitle: x\n')).toBeNull();
    expect(parseFrontMatterRegion('正文\n')).toBeNull();
  });

  it('recognizes an empty Front Matter block', () => {
    const markdown = '---\n\n---\n\n# 标题\n';
    const region = parseFrontMatterRegion(markdown);

    expect(region).not.toBeNull();
    expect(region?.raw).toBe('');
    const analysis = analyzeFrontMatter(region?.raw ?? '');
    expect(analysis.valid).toBe(true);
    expect(analysis.editable).toBe(true);
    expect(analysis.entries).toEqual([]);
  });

  it('round-trips a document without rewriting untouched bytes', () => {
    const markdown = `---\n${SIMPLE_RAW}\n---\n\n# 正文\n`;
    const parts = splitFrontMatterDocument(markdown);

    expect(parts.region).not.toBeNull();
    expect(parts.body).toBe('\n# 正文\n');
    expect(replaceFrontMatterContentInMarkdown(markdown, parts.region?.raw ?? '')).toBe(markdown);
  });
});

describe('Front Matter analysis', () => {
  it('parses common field types and keeps raw slices', () => {
    const raw = [
      'title: "Hello: World"',
      'count: 12',
      'draft: true',
      'date: 2026-12-14',
      'tags: [markdown, yaml]',
      'authors:',
      '  - Alice',
      '  - Bob',
    ].join('\n');
    const analysis = analyzeFrontMatter(raw);

    expect(analysis.valid).toBe(true);
    expect(analysis.editable).toBe(true);
    expect(analysis.complexReasons).toEqual([]);

    const [title, count, draft, date, tags, authors] = analysis.entries;
    expect(title).toMatchObject({
      key: 'title',
      type: 'string',
      value: 'Hello: World',
      quote: '"',
      startLine: 0,
    });
    expect(count).toMatchObject({ key: 'count', type: 'number', value: '12' });
    expect(draft).toMatchObject({ key: 'draft', type: 'boolean', value: true });
    expect(date).toMatchObject({ key: 'date', type: 'date', value: '2026-12-14' });
    expect(tags).toMatchObject({
      key: 'tags',
      type: 'list',
      value: ['markdown', 'yaml'],
      listStyle: 'flow',
    });
    expect(authors).toMatchObject({
      key: 'authors',
      type: 'list',
      value: ['Alice', 'Bob'],
      listStyle: 'block',
      listIndent: '  ',
      startLine: 5,
    });
    expect(authors.rawLines).toHaveLength(3);
  });

  it('marks comments, anchors, block scalars and nested structures as read-only', () => {
    const comment = analyzeFrontMatter('# 顶部注释\ntitle: Demo');
    expect(comment.valid).toBe(true);
    expect(comment.editable).toBe(false);
    expect(comment.complexReasons).toContain('comment');
    expect(comment.entries).toEqual([]);

    const anchor = analyzeFrontMatter('defaults: &base\n  retries: 2');
    expect(anchor.valid).toBe(true);
    expect(anchor.editable).toBe(false);
    expect(anchor.complexReasons).toContain('anchor');
    expect(anchor.complexReasons).toContain('nested');

    const blockScalar = analyzeFrontMatter([
      'description: |',
      '  第一行',
      '  第二行',
    ].join('\n'));
    expect(blockScalar.valid).toBe(true);
    expect(blockScalar.editable).toBe(false);
    expect(blockScalar.complexReasons).toContain('block-scalar');

    const nestedMap = analyzeFrontMatter('author:\n  name: Alice');
    expect(nestedMap.valid).toBe(true);
    expect(nestedMap.editable).toBe(false);
    expect(nestedMap.complexReasons).toContain('nested');

    const flowMap = analyzeFrontMatter('meta: {owner: team}');
    expect(flowMap.valid).toBe(true);
    expect(flowMap.editable).toBe(false);
    expect(flowMap.complexReasons).toContain('nested');
  });

  it('does not treat hashes inside quoted values or URLs as comments', () => {
    const analysis = analyzeFrontMatter('title: "C# 指南"\nissue: https://example.com/a#frag');
    expect(analysis.valid).toBe(true);
    expect(analysis.editable).toBe(true);
    expect(analysis.entries.map((entry) => entry.value)).toEqual(['C# 指南', 'https://example.com/a#frag']);
  });
});

describe('Front Matter YAML validation', () => {
  it('accepts common YAML shapes including nested maps and block scalars in raw mode', () => {
    expect(validateFrontMatterYaml(SIMPLE_RAW).valid).toBe(true);
    expect(validateFrontMatterYaml('tags:\n  - a\n  - b').valid).toBe(true);
    expect(validateFrontMatterYaml('author:\n  name: Alice').valid).toBe(true);
    expect(validateFrontMatterYaml('description: >\n  多行文本').valid).toBe(true);
    expect(validateFrontMatterYaml('# comment\ntitle: Demo').valid).toBe(true);
    expect(validateFrontMatterYaml('title: "a: b"').valid).toBe(true);
  });

  it('rejects missing colons, unclosed quotes/brackets, duplicate keys and bad indentation', () => {
    expect(validateFrontMatterYaml('title Demo')).toMatchObject({
      valid: false,
      line: 1,
    });
    expect(validateFrontMatterYaml('title: "未闭合')).toMatchObject({ valid: false, line: 1 });
    expect(validateFrontMatterYaml('tags: [a, b')).toMatchObject({ valid: false, line: 1 });
    expect(validateFrontMatterYaml('title: A\ntitle: B')).toMatchObject({ valid: false, line: 2 });
    expect(validateFrontMatterYaml('title: A\n  stray: value')).toMatchObject({
      valid: false,
      line: 2,
    });
    expect(validateFrontMatterYaml('title: A\n\tindented: value')).toMatchObject({
      valid: false,
      line: 2,
    });
    expect(validateFrontMatterYaml('summary: a: b')).toMatchObject({ valid: false, line: 1 });
  });
});

describe('Front Matter mutations', () => {
  it('updates a single field while preserving other fields, order and quotes', () => {
    const raw = [
      'title: "旧标题"',
      'date: 2026-12-14',
      'draft: false',
      'tags: [a, b]',
    ].join('\n');

    const result = updateFrontMatterEntry(raw, 'title', '新标题');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.raw).toBe([
      'title: "新标题"',
      'date: 2026-12-14',
      'draft: false',
      'tags: [a, b]',
    ].join('\n'));
    expect(result.analysis.entries[0]).toMatchObject({ key: 'title', value: '新标题', quote: '"' });
  });

  it('updates typed values and lists without touching sibling entries', () => {
    const raw = [
      'count: 12',
      'draft: false',
      'tags: [markdown, yaml]',
      'authors:',
      '  - Alice',
      '  - Bob',
    ].join('\n');

    const number = updateFrontMatterEntry(raw, 'count', '42');
    expect(number.ok && number.raw.split('\n')[0]).toBe('count: 42');

    const boolean = updateFrontMatterEntry(raw, 'draft', true);
    expect(boolean.ok && boolean.raw.split('\n')[1]).toBe('draft: true');

    const flowList = updateFrontMatterEntry(raw, 'tags', ['markdown', 'a, b']);
    expect(flowList.ok && flowList.raw.split('\n')[2]).toBe('tags: [markdown, "a, b"]');

    const blockList = updateFrontMatterEntry(raw, 'authors', ['Alice', 'Carol']);
    expect(blockList.ok && blockList.raw.split('\n').slice(3).join('\n')).toBe(
      ['authors:', '  - Alice', '  - Carol'].join('\n'),
    );
  });

  it('adds, renames and removes fields while keeping the remaining source', () => {
    const added = addFrontMatterEntry(SIMPLE_RAW, 'tags', ['a', 'b']);
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.raw).toBe(`${SIMPLE_RAW}\ntags: [a, b]`);

    const addedEmpty = addFrontMatterEntry('', 'title', '');
    expect(addedEmpty.ok && addedEmpty.raw).toBe('title: ""');

    const renamed = renameFrontMatterEntry(added.raw, 'draft', 'published');
    expect(renamed.ok).toBe(true);
    if (!renamed.ok) return;
    expect(renamed.raw).toContain('published: false');
    expect(renamed.raw).not.toContain('draft: false');

    const removed = removeFrontMatterEntry(renamed.raw, 'date');
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(removed.raw).toBe([
      'title: Front Matter 测试',
      'published: false',
      'tags: [a, b]',
    ].join('\n'));
  });

  it('reports duplicate or invalid keys without modifying content', () => {
    expect(addFrontMatterEntry(SIMPLE_RAW, 'title', 'x')).toMatchObject({ ok: false });
    expect(addFrontMatterEntry(SIMPLE_RAW, 'bad:key', 'x')).toMatchObject({ ok: false });
    expect(renameFrontMatterEntry(SIMPLE_RAW, 'title', 'date')).toMatchObject({ ok: false });
    expect(renameFrontMatterEntry(SIMPLE_RAW, 'title', '#bad')).toMatchObject({ ok: false });
  });

  it('refuses structured edits for complex YAML but allows validated raw replacement', () => {
    const complexRaw = ['# 注释', 'title: Demo', 'description: |', '  第一行', '  第二行'].join('\n');
    expect(updateFrontMatterEntry(complexRaw, 'title', 'New')).toMatchObject({ ok: false });
    expect(removeFrontMatterEntry(complexRaw, 'title')).toMatchObject({ ok: false });
    expect(addFrontMatterEntry(complexRaw, 'draft', false)).toMatchObject({ ok: false });

    const rawEdit = replaceFrontMatterRaw(complexRaw, '# 新注释\ntitle: New');
    expect(rawEdit.ok).toBe(true);
    if (rawEdit.ok) {
      expect(rawEdit.raw).toBe('# 新注释\ntitle: New');
      expect(rawEdit.analysis.editable).toBe(false);
    }

    expect(replaceFrontMatterRaw(complexRaw, 'title: [未闭合')).toMatchObject({ ok: false });
  });

  it('suggests an unused key for newly added fields', () => {
    const analysis = analyzeFrontMatter(SIMPLE_RAW);
    expect(suggestFrontMatterKey(analysis)).toBe('new_field');
    const withNewField = analyzeFrontMatter(`${SIMPLE_RAW}\nnew_field: ""`);
    expect(suggestFrontMatterKey(withNewField)).toBe('new_field_2');
  });
});

describe('insertEmptyFrontMatter', () => {
  it('inserts an empty block at the top of an existing document', () => {
    const result = insertEmptyFrontMatter('# 标题\n\n正文\n');
    expect(result.changed).toBe(true);
    expect(result.markdown).toBe('---\n\n---\n\n# 标题\n\n正文\n');
  });

  it('handles empty documents and CRLF documents', () => {
    expect(insertEmptyFrontMatter('')).toEqual({
      markdown: '---\n\n---\n',
      changed: true,
    });
    expect(insertEmptyFrontMatter('# 标题\r\n')).toEqual({
      markdown: '---\r\n\r\n---\r\n\r\n# 标题\r\n',
      changed: true,
    });
  });

  it('leaves documents that already have Front Matter untouched', () => {
    const markdown = '---\ntitle: Demo\n---\n\n正文\n';
    expect(insertEmptyFrontMatter(markdown)).toEqual({ markdown, changed: false });
  });
});
