// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Crepe } from '@milkdown/crepe';
import { editorViewCtx, parserCtx } from '@milkdown/kit/core';
import { uploadConfig } from '@milkdown/kit/plugin/upload';
import { trailingConfig } from '@milkdown/kit/plugin/trailing';
import { collectWysiwygMatches } from '../../src/features/editor/wysiwygSearch';
import { countProseMirrorHeadings } from '../../src/features/editor/WysiwygEditor';
import { getProseMirrorDocumentDiff } from '../../src/features/editor/proseMirrorDocumentDiff';
import { htmlBreakPlugin } from '../../src/features/editor/htmlBreaks';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const FIXTURES_DIR = resolve(process.cwd(), 'tests/fixtures');

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

class IntersectionObserverStub {
  private readonly callback: IntersectionObserverCallback;

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
  }

  observe(target: Element): void {
    const rect = target.getBoundingClientRect();
    const entry = {
      boundingClientRect: rect,
      intersectionRatio: 1,
      intersectionRect: rect,
      isIntersecting: true,
      rootBounds: null,
      target,
      time: performance.now(),
    } satisfies IntersectionObserverEntry;

    queueMicrotask(() => {
      this.callback([entry], this as unknown as IntersectionObserver);
    });
  }

  unobserve() {}
  disconnect() {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

function installBrowserStubs(): void {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  vi.stubGlobal('IntersectionObserver', IntersectionObserverStub);

  if (!window.matchMedia) {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  }

  if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = vi.fn();
  }
}

const instances: Crepe[] = [];
const roots: HTMLElement[] = [];

function getProseMirrorDocument(editor: Crepe): unknown {
  return editor.editor.action((ctx) => ctx.get(editorViewCtx).state.doc.toJSON());
}

async function createEditor(markdown: string, readOnly = false): Promise<Crepe> {
  const root = document.createElement('div');
  document.body.appendChild(root);
  roots.push(root);

  const crepe = new Crepe({
    root,
    defaultValue: markdown,
    preserveSource: true,
    features: {
      [Crepe.Feature.Table]: true,
    },
    featureConfigs: {
      [Crepe.Feature.Table]: {
        selectCellOnClick: false,
      },
    },
  });
  crepe.editor.use(htmlBreakPlugin);
  crepe.editor.config((ctx) => {
    ctx.update(uploadConfig.key, (previous) => ({
      ...previous,
      enableHtmlFileUploader: true,
    }));
    if (readOnly) {
      ctx.update(trailingConfig.key, (previous) => ({
        ...previous,
        shouldAppend: () => false,
      }));
    }
  });
  instances.push(crepe);
  await crepe.create();
  if (readOnly) crepe.setReadonly(true);
  return crepe;
}

function appendToHeading(editor: Crepe, headingText: string, suffix: string): void {
  editor.editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    let insertionPoint: number | undefined;

    view.state.doc.descendants((node, position) => {
      if (
        insertionPoint === undefined &&
        node.type.name === 'heading' &&
        node.textContent.trim() === headingText
      ) {
        insertionPoint = position + node.nodeSize - 1;
      }
    });

    if (insertionPoint === undefined) {
      throw new Error(`Could not find Markdown heading: ${headingText}`);
    }

    view.dispatch(view.state.tr.insertText(suffix, insertionPoint));
  });
}

afterEach(async () => {
  for (const instance of instances.splice(0)) {
    await instance.destroy();
  }
  for (const root of roots.splice(0)) {
    root.remove();
  }
  vi.unstubAllGlobals();
});

describe('Crepe Markdown integration', () => {
  it('enables Milkdown HTML clipboard image uploads', async () => {
    installBrowserStubs();
    const editor = await createEditor('');

    const enabled = editor.editor.action((ctx) =>
      ctx.get(uploadConfig.key).enableHtmlFileUploader,
    );

    expect(enabled).toBe(true);
  });

  it('renders HTML br tags as hard line breaks in paragraphs and table cells', async () => {
    installBrowserStubs();
    const source = [
      '| 第一列 | 第二列 |',
      '| --- | --- |',
      '| 单元格前<br>单元格后 | 保持不变 |',
      '',
      '段落前<BR />段落后',
    ].join('\n');
    const editor = await createEditor(source);

    const doc = editor.editor.action((ctx) => ctx.get(editorViewCtx).state.doc);
    const hardBreaks: number[] = [];
    doc.descendants((node, position) => {
      if (node.type.name === 'hardbreak') hardBreaks.push(position);
    });

    expect(hardBreaks).toHaveLength(2);
    expect(doc.textContent).toContain('单元格前\n单元格后');
    expect(doc.textContent).toContain('段落前\n段落后');

    const serialized = editor.getMarkdown();
    expect(serialized).toContain('单元格前<br>单元格后');
    expect(serialized).toContain('段落前<BR />段落后');
  });

  it('parses and serializes basic Markdown through a real Crepe instance', async () => {
    installBrowserStubs();
    const source = readFileSync(resolve(FIXTURES_DIR, 'basic.md'), 'utf8');
    const editor = await createEditor(source);

    const serialized = editor.getMarkdown();

    expect(serialized).toContain('# 一级标题');
    expect(serialized).toContain('正文段落');
    expect(serialized).toContain('inlineCode()');
    expect(serialized).toContain('列表项 1');
    expect(serialized).toContain('有序 1');
  });

  it.each([
    ['headings.md', ['标题 1', '标题 6']],
    ['blockquotes.md', ['单行引用', '嵌套引用内容']],
    ['lists.md', ['无序项 A', '有序项 1', '已完成任务', '未完成任务']],
    ['nested-lists.md', ['一级无序', '二级无序', '三级有序 A']],
    ['tables.md', ['列 A', '左对齐', '居中', '右对齐']],
    ['code-blocks.md', ['const x = 42;', 'export function add', 'Hello Markdown Studio']],
    ['links.md', ['Markdown Studio', 'https://example.com', 'Tauri']],
  ])('retains core content when Crepe round-trips %s', async (fixture, markers) => {
    installBrowserStubs();
    const source = readFileSync(resolve(FIXTURES_DIR, fixture), 'utf8');
    const editor = await createEditor(source);

    const serialized = editor.getMarkdown();

    for (const marker of markers) {
      expect(serialized, `Missing "${marker}" after Crepe serialization of ${fixture}`).toContain(marker);
    }
  });

  it('edits table cell content without changing the table structure or alignment', async () => {
    installBrowserStubs();
    const source = readFileSync(resolve(FIXTURES_DIR, 'tables.md'), 'utf8');
    const editor = await createEditor(source);

    const before = getProseMirrorDocument(editor) as {
      content: Array<{
        type: string;
        content?: Array<{
          type: string;
          attrs?: Record<string, unknown>;
          content?: Array<{ type: string; text?: string }>;
        }>;
      }>;
    };
    const tableBefore = before.content.find((node) => node.type === 'table');
    expect(tableBefore).toBeDefined();
    expect(tableBefore?.content).toHaveLength(3);

    editor.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      let insertionPoint: number | undefined;
      view.state.doc.descendants((node, position) => {
        if (node.type.name === 'table_cell' && node.textContent === '左对齐') {
          insertionPoint = position + 2;
        }
      });
      expect(insertionPoint).toBeDefined();
      view.dispatch(view.state.tr.insertText('已编辑-', insertionPoint));
    });

    const serialized = editor.getMarkdown();
    expect(serialized).toContain('已编辑-左对齐');

    // Markdown serializers may pad alignment delimiters to match column widths.
    // Assert alignment semantics rather than one exact number of hyphens.
    const delimiterRow = serialized
      .split(/\r?\n/)
      .find((line) => /^\|.*-+.*\|$/.test(line));
    expect(delimiterRow).toBeDefined();
    const alignmentCells = delimiterRow!
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    expect(alignmentCells).toHaveLength(3);
    expect(alignmentCells[0]).toMatch(/^:-+$/);
    expect(alignmentCells[1]).toMatch(/^:-+:$/);
    expect(alignmentCells[2]).toMatch(/^-+:$/);

    const after = getProseMirrorDocument(editor) as typeof before;
    const tableAfter = after.content.find((node) => node.type === 'table');
    expect(tableAfter?.content).toHaveLength(3);
    expect(tableAfter?.content?.map((row) => row.content?.length)).toEqual([3, 3, 3]);
  });

  it('keeps serialized Markdown parseable after destroying and recreating the editor', async () => {
    installBrowserStubs();
    const source = readFileSync(resolve(FIXTURES_DIR, 'complex-document.md'), 'utf8');
    const first = await createEditor(source);
    const firstOutput = first.getMarkdown();

    await first.destroy();
    instances.splice(instances.indexOf(first), 1);

    const second = await createEditor(firstOutput);
    const secondOutput = second.getMarkdown();

    expect(secondOutput.trim().length).toBeGreaterThan(0);
    expect(secondOutput).toContain('Markdown Studio');
    expect(secondOutput).toContain('WYSIWYG');
  });

  it.each([
    ['edge-cases/unicode.md', ['中文', '日本語', '한국어', '👩‍💻']],
    ['edge-cases/escapes.md', ['不是强调', '不是代码', '不是链接']],
    ['edge-cases/unknown-syntax.md', ['未知扩展代码内容', '保留这些原始行。']],
  ])('retains edge-case content through Crepe for %s', async (fixture, markers) => {
    installBrowserStubs();
    const source = readFileSync(resolve(FIXTURES_DIR, fixture), 'utf8');
    const editor = await createEditor(source);
    const serialized = editor.getMarkdown();

    for (const marker of markers) {
      expect(serialized, `Missing "${marker}" after Crepe serialization of ${fixture}`).toContain(marker);
    }
  });

  it.each([
    'basic.md',
    'headings.md',
    'blockquotes.md',
    'lists.md',
    'nested-lists.md',
    'tables.md',
    'code-blocks.md',
    'links.md',
  ])('preserves ProseMirror document semantics across serialization for %s', async (fixture) => {
    installBrowserStubs();
    const source = readFileSync(resolve(FIXTURES_DIR, fixture), 'utf8');
    const first = await createEditor(source);
    const firstDocument = getProseMirrorDocument(first);
    const serialized = first.getMarkdown();

    await first.destroy();
    instances.splice(instances.indexOf(first), 1);

    const second = await createEditor(serialized);
    const secondDocument = getProseMirrorDocument(second);

    expect(secondDocument).toEqual(firstDocument);
  });

  it('serializes a real ProseMirror transaction after editing document content', async () => {
    installBrowserStubs();
    const editor = await createEditor('# 编辑操作测试\n\n原始段落。');

    editor.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const insertionPoint = view.state.doc.content.size - 1;
      view.dispatch(view.state.tr.insertText('追加文本', insertionPoint));
    });

    expect(editor.getMarkdown()).toContain('原始段落。追加文本');
    expect(getProseMirrorDocument(editor)).toMatchObject({
      type: 'doc',
      content: expect.any(Array),
    });
  });


  it.each([
    ['math.md', ['a^2 + b^2 = c^2', '\\sum_{i=1}^{n} i']],
    ['mermaid.md', ['sequenceDiagram', 'User->>Editor: 输入 Markdown']],
  ])('preserves supported extension syntax through Crepe serialization for %s', async (fixture, markers) => {
    installBrowserStubs();
    const source = readFileSync(resolve(FIXTURES_DIR, fixture), 'utf8');
    const editor = await createEditor(source);
    const serialized = editor.getMarkdown();

    for (const marker of markers) {
      expect(serialized, `Missing "${marker}" after Crepe serialization of ${fixture}`).toContain(marker);
    }
  });


  it.each([
    ['math.md', 'a^2 + b^2 = c^2'],
    ['mermaid.md', 'sequenceDiagram'],
  ])('keeps %s extension content after a real document edit', async (fixture, marker) => {
    installBrowserStubs();
    const source = readFileSync(resolve(FIXTURES_DIR, fixture), 'utf8') + '\n\n编辑前占位。';
    const editor = await createEditor(source);

    editor.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const insertionPoint = view.state.doc.content.size - 1;
      view.dispatch(view.state.tr.insertText('追加内容', insertionPoint));
    });

    const serialized = editor.getMarkdown();
    expect(serialized).toContain(marker);
    expect(serialized).toContain('编辑前占位。追加内容');
  });

  it('returns the exact original YAML Front Matter source when untouched', async () => {
    installBrowserStubs();
    const source = readFileSync(resolve(FIXTURES_DIR, 'frontmatter.md'), 'utf8');
    const editor = await createEditor(source);

    expect(editor.getMarkdown()).toBe(source);
  });

  it('preserves YAML Front Matter source while editing a body heading', async () => {
    installBrowserStubs();
    const source = readFileSync(resolve(FIXTURES_DIR, 'frontmatter.md'), 'utf8');
    const frontMatter = source.slice(0, source.search(/\r?\n\r?\n# 正文标题/));
    const editor = await createEditor(source);

    appendToHeading(editor, '正文标题', '（已编辑）');

    const serialized = editor.getMarkdown();
    expect(serialized).toContain(frontMatter);
    expect(serialized).toContain('正文标题（已编辑）');
  });

  it('returns the exact original raw HTML source when untouched', async () => {
    installBrowserStubs();
    const source = readFileSync(resolve(FIXTURES_DIR, 'html.md'), 'utf8');
    const editor = await createEditor(source);

    expect(editor.getMarkdown()).toBe(source);
  });

  it('preserves untouched raw HTML while editing a Markdown heading', async () => {
    installBrowserStubs();
    const source = readFileSync(resolve(FIXTURES_DIR, 'html.md'), 'utf8');
    const htmlBlock = source.match(/<h2>[\s\S]*?<\/h2>/)?.[0];
    expect(htmlBlock).toBeDefined();

    const editor = await createEditor(source);
    appendToHeading(editor, 'HTML 原文保护测试', '（已编辑）');

    const serialized = editor.getMarkdown();
    expect(serialized).toContain(htmlBlock!);
    expect(serialized).toContain('<strong>内联 HTML</strong>');
    expect(serialized).toContain('HTML 原文保护测试（已编辑）');
  });

  it('updates only the changed ProseMirror slice and preserves unchanged complex blocks', async () => {
    installBrowserStubs();
    const source = [
      '# 固定标题',
      '',
      '前置段落。',
      '',
      '| 列 A | 列 B |',
      '| --- | --- |',
      '| 原始单元格 | 保持不变 |',
      '',
      '```ts',
      'const stable = true;',
      '```',
      '',
      '末尾段落。',
    ].join('\n');
    const editor = await createEditor(source);

    const view = editor.editor.action((ctx) => ctx.get(editorViewCtx));
    const previous = view.state.doc;
    let cellPosition: number | undefined;
    previous.descendants((node, position) => {
      if (node.type.name === 'table_cell' && node.textContent === '原始单元格') {
        cellPosition = position + 2;
      }
    });
    expect(cellPosition).toBeDefined();

    // Build the expected edited document with a real ProseMirror transaction.
    // This isolates the diff helper's contract from parser/source-preservation
    // metadata, which may legitimately make a reparsed document differ earlier.
    const next = view.state.tr.insertText('修改后的单元格', cellPosition).doc;
    const diff = getProseMirrorDocumentDiff(previous, next);
    expect(diff).not.toBeNull();
    expect(diff!.from).toBeGreaterThan(0);
    expect(diff!.to).toBeLessThan(previous.content.size);

    const firstBlock = previous.child(0);
    const lastBlock = previous.child(previous.childCount - 1);
    view.dispatch(view.state.tr.replace(diff!.from, diff!.to, diff!.slice));

    expect(view.state.doc.eq(next)).toBe(true);
    expect(view.state.doc.child(0)).toBe(firstBlock);
    expect(view.state.doc.child(view.state.doc.childCount - 1)).toBe(lastBlock);
    expect(view.state.doc.textContent).toContain('修改后的单元格');
  });

  it('applies parser-generated readonly preview diffs and preserves complex blocks', async () => {
    installBrowserStubs();
    const source = '# 标题\n\n前置段落\n\n| A | B |\n| --- | --- |\n| 原文 | 保留 |\n\n```ts\nconst stable = true;\n```';
    const updated = source.replace('原文', '更新后的内容');
    const editor = await createEditor(source, true);
    const view = editor.editor.action((ctx) => ctx.get(editorViewCtx));
    const parser = editor.editor.action((ctx) => ctx.get(parserCtx));
    const parsed = parser(updated);
    expect(parsed).toBeDefined();

    // The mounted Crepe editor may normalize its initial document (for example,
    // by appending a trailing paragraph) after parsing defaultValue. Use that
    // real mounted document as the diff source, just as syncReadonlyDocument
    // does in production, rather than assuming it equals a fresh parser call.
    const previous = view.state.doc;
    const diff = getProseMirrorDocumentDiff(previous, parsed!);
    expect(diff).not.toBeNull();
    const transaction = view.state.tr.replace(diff!.from, diff!.to, diff!.slice);
    expect(transaction.doc.eq(parsed!), 'replace transaction must reconstruct the parser document').toBe(true);

    // Production applies this read-only projection with EditorState.apply,
    // intentionally bypassing appendTransaction hooks that may normalize it.
    const nextState = view.state.apply(transaction);
    expect(nextState.doc.eq(parsed!), 'read-only application must retain the parser document').toBe(true);

    view.updateState(nextState);

    // EditorView plugin views may synchronously normalize the mounted state
    // after updateState (for example, trailing-node behavior). The transaction
    // above is required to match the parser document exactly; after mounting,
    // verify the user-visible content and unchanged complex structures.
    expect(view.state.doc.textContent).toContain('更新后的内容');
    expect(view.state.doc.child(0).type.name).toBe('heading');
    expect(view.state.doc.content.content.filter((node) => node.type.name === 'table')).toHaveLength(1);
    expect(view.state.doc.content.content.filter((node) => node.type.name === 'code_block')).toHaveLength(1);
  });

  it('returns no ProseMirror diff for equivalent documents', async () => {
    installBrowserStubs();
    const editor = await createEditor('# 相同文档\n\n正文');
    const doc = editor.editor.action((ctx) => ctx.get(editorViewCtx).state.doc);

    expect(getProseMirrorDocumentDiff(doc, doc)).toBeNull();
  });

  it('counts WYSIWYG headings from the ProseMirror document tree', async () => {
    installBrowserStubs();
    const editor = await createEditor('# 一级标题\n\n正文\n\n### 三级标题');

    const doc = editor.editor.action((ctx) => ctx.get(editorViewCtx).state.doc);
    expect(countProseMirrorHeadings(doc)).toBe(2);
  });

  it('caches WYSIWYG search matches for an immutable ProseMirror document', async () => {
    installBrowserStubs();
    const editor = await createEditor('普通**加粗**后续内容');

    const firstDoc = editor.editor.action((ctx) => ctx.get(editorViewCtx).state.doc);
    const firstMatches = collectWysiwygMatches(firstDoc, '通加粗后', true);

    expect(firstMatches).toHaveLength(1);
    expect(collectWysiwygMatches(firstDoc, '通加粗后', true)).toBe(firstMatches);

    editor.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(view.state.tr.insertText('追加', view.state.doc.content.size - 1));
    });

    const updatedDoc = editor.editor.action((ctx) => ctx.get(editorViewCtx).state.doc);
    const updatedMatches = collectWysiwygMatches(updatedDoc, '追加', true);
    expect(updatedDoc).not.toBe(firstDoc);
    expect(updatedMatches).toHaveLength(1);
    expect(updatedMatches).not.toBe(firstMatches);
  });

  it('does not match across inline image atoms', async () => {
    installBrowserStubs();
    const editor = await createEditor('前文 ![图片](https://example.com/image.png) 后文');
    const doc = editor.editor.action((ctx) => ctx.get(editorViewCtx).state.doc);

    expect(collectWysiwygMatches(doc, '前文后文', true)).toEqual([]);
  });

  it('accepts an empty Markdown document', async () => {
    installBrowserStubs();
    const source = readFileSync(resolve(FIXTURES_DIR, 'edge-cases/empty-document.md'), 'utf8');
    const editor = await createEditor(source);

    expect(editor.getMarkdown().trim()).toBe('');
  });

  it('preserves untouched complex syntax while editing a heading in the same document', async () => {
    installBrowserStubs();
    const source = readFileSync(resolve(FIXTURES_DIR, 'complex-document.md'), 'utf8');
    const frontMatter = source.slice(0, source.search(/\r?\n\r?\n# Markdown Studio/));
    const htmlBlock = source.match(/<details>[\s\S]*?<\/details>/)?.[0];
    expect(htmlBlock).toBeDefined();
    const editor = await createEditor(source);

    appendToHeading(editor, 'Markdown Studio 技术验证样本', '（组合回归已编辑）');

    const serialized = editor.getMarkdown();
    expect(serialized.startsWith(frontMatter)).toBe(true);
    expect(serialized).toContain('Markdown Studio 技术验证样本（组合回归已编辑）');
    expect(serialized).toContain('深层有序子项 1');
    expect(serialized).toContain('Milkdown');
    expect(serialized).toContain('WYSIWYG 核心');
    expect(serialized).toContain('interface MarkdownAdapter');
    expect(serialized).toContain('$E = mc^2$');
    expect(serialized).toContain('\\int_{-\\infty}^{\\infty} e^{-x^2} dx');
    expect(serialized).toContain('```mermaid');
    expect(serialized).toContain('A[WYSIWYG] --> B[MarkdownAdapter]');
    expect(serialized).toContain(htmlBlock!);
  });

});
