// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Crepe } from '@milkdown/crepe';
import { editorViewCtx } from '@milkdown/kit/core';
import { TextSelection } from '@milkdown/kit/prose/state';
import { uploadConfig } from '@milkdown/kit/plugin/upload';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { htmlBreakPlugin } from '../../src/features/editor/htmlBreaks';
import {
  createFrontMatterViewPlugin,
  frontMatterRemarkPlugin,
  frontMatterSchema,
} from '../../src/features/editor/frontMatter/frontMatterExtension';
import { createFootnoteViewPlugin } from '../../src/features/editor/footnote/footnoteExtension';
import { installMarkdownExtensions } from '../../src/features/editor/extensions/markdownExtensionsExtension';
import { moveTopLevelBlock } from '../../src/features/editor/blockDrag';
import { markdownAdapter } from '../../src/core/markdown/adapter';
import type { MarkdownExtensionsConfig } from '../../src/core/markdown/extensions';

const FIXTURES_DIR = resolve(process.cwd(), 'tests/fixtures');

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

class IntersectionObserverStub {
  observe() {}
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

  // jsdom lacks Range geometry APIs used by ProseMirror's virtual cursor.
  const rangePrototype = Range.prototype as Range & {
    getClientRects?: () => DOMRectList;
    getBoundingClientRect?: () => DOMRect;
  };
  const emptyRect = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    toJSON: () => ({}),
  } as DOMRect;
  if (!rangePrototype.getClientRects) {
    Object.defineProperty(rangePrototype, 'getClientRects', {
      configurable: true,
      value: () => [] as unknown as DOMRectList,
    });
  }
  if (!rangePrototype.getBoundingClientRect) {
    Object.defineProperty(rangePrototype, 'getBoundingClientRect', {
      configurable: true,
      value: () => emptyRect,
    });
  }
}

const instances: Crepe[] = [];
const roots: HTMLElement[] = [];

async function createEditor(
  markdown: string,
  options: { extensions?: Partial<MarkdownExtensionsConfig> | null } = {},
): Promise<Crepe> {
  installBrowserStubs();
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
      [Crepe.Feature.Table]: { selectCellOnClick: false },
    },
  });
  crepe.editor.use(htmlBreakPlugin);
  crepe.editor.use(frontMatterRemarkPlugin);
  crepe.editor.use(frontMatterSchema);
  crepe.editor.use(createFrontMatterViewPlugin(false));
  crepe.editor.use(createFootnoteViewPlugin(false));
  installMarkdownExtensions(crepe.editor, options.extensions);
  crepe.editor.config((ctx) => {
    ctx.update(uploadConfig.key, (previous) => ({
      ...previous,
      enableHtmlFileUploader: true,
    }));
  });
  instances.push(crepe);
  await crepe.create();
  return crepe;
}

async function destroyEditor(crepe: Crepe): Promise<void> {
  const index = instances.indexOf(crepe);
  if (index >= 0) instances.splice(index, 1);
  await crepe.destroy();
}

function listFixtureFiles(directory: string, prefix = ''): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolutePath = resolve(directory, entry.name);
    if (entry.isDirectory()) return listFixtureFiles(absolutePath, relativePath);
    if (!entry.isFile() || !entry.name.endsWith('.md') || entry.name === 'README.md') return [];
    return relativePath;
  });
}

function loadFixture(name: string): string {
  return readFileSync(resolve(FIXTURES_DIR, name), 'utf8');
}

/** Inserts `suffix` right after the first occurrence of `anchor` inside a textblock. */
function typeAfter(crepe: Crepe, anchor: string, suffix: string): void {
  crepe.editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    let target: number | undefined;
    view.state.doc.descendants((node, pos) => {
      if (target !== undefined || !node.isTextblock) return;
      const index = node.textContent.indexOf(anchor);
      if (index >= 0) target = pos + 1 + index + anchor.length;
    });
    if (target === undefined) throw new Error(`anchor not found: ${anchor}`);
    view.dispatch(view.state.tr.insertText(suffix, target));
  });
}

function findTopLevelBlock(
  crepe: Crepe,
  match: (node: { type: { name: string }; textContent: string }) => boolean,
): { from: number; to: number } {
  const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
  let found: { from: number; to: number } | undefined;
  view.state.doc.forEach((node, offset) => {
    if (found) return;
    if (match(node)) found = { from: offset, to: offset + node.nodeSize };
  });
  if (!found) throw new Error('top-level block not found');
  return found;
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

describe('untouched block source preservation', () => {
  it.each(listFixtureFiles(FIXTURES_DIR))(
    'returns the exact source bytes after opening %s without edits',
    async (fixture) => {
      const source = loadFixture(fixture);
      const editor = await createEditor(source);
      expect(editor.getMarkdown()).toBe(source);
      expect(editor.getMarkdown()).toBe(source);
      await destroyEditor(editor);
    },
    30_000,
  );

  it.each([
    ['LF document', '# 标题\n\n段落一\n\n段落二\n'],
    ['no trailing newline', '# 标题\n\n段落一'],
    ['trailing blank lines', '# 标题\n\n段落一\n\n\n'],
    ['mixed line endings', '# 标题\r\n\n段落一\n\n段落二\r\n'],
    ['CRLF Front Matter', '---\r\ntitle: CRLF\r\n---\r\n\r\n# 标题\r\n'],
    ['BOM document', '\uFEFF# 标题\n\n段落一\n'],
    ['setext heading', '标题\n=====\n\n副标题\n---\n\n正文\n'],
    ['non-canonical list markers', '* 甲\n* 乙\n\n+ 丙\n+ 丁\n'],
    ['ordered parenthesis list', '1) 甲\n2) 乙\n'],
    ['reference links', '参见 [链接][ref]。\n\n[ref]: https://example.com "标题"\n'],
    ['indented code block', '正文\n\n    const x = 1;\n    const y = 2;\n'],
    ['tilde fenced code block', '~~~py\nprint(1)\n~~~\n'],
    ['hard break with trailing spaces', '第一行  \n第二行\n'],
    ['HTML comment block', '<!-- 注释 -->\n\n正文\n'],
  ])('keeps %s byte-for-byte on open and close', async (_name, source) => {
    const editor = await createEditor(source);
    expect(editor.getMarkdown()).toBe(source);
    await destroyEditor(editor);
  });

  it('preserves CRLF, BOM and missing trailing newline while editing one block', async () => {
    const crlfSource = loadFixture('edge-cases/crlf.md');
    const crlfEditor = await createEditor(crlfSource);
    typeAfter(crlfEditor, '这是第一段。', '（已编辑）');
    expect(crlfEditor.getMarkdown()).toBe(
      crlfSource.replace('这是第一段。', '这是第一段。（已编辑）'),
    );
    await destroyEditor(crlfEditor);

    const bomSource = loadFixture('edge-cases/bom.md');
    const bomEditor = await createEditor(bomSource);
    typeAfter(bomEditor, '带 BOM 的段落。', '（已编辑）');
    expect(bomEditor.getMarkdown()).toBe(
      bomSource.replace('带 BOM 的段落。', '带 BOM 的段落。（已编辑）'),
    );
    await destroyEditor(bomEditor);

    const noTrailingNewline = '# 标题\n\n段落一';
    const noNewlineEditor = await createEditor(noTrailingNewline);
    typeAfter(noNewlineEditor, '段落一', '（已编辑）');
    expect(noNewlineEditor.getMarkdown()).toBe('# 标题\n\n段落一（已编辑）');
    await destroyEditor(noNewlineEditor);
  });

  it('keeps every other block byte-for-byte when editing a heading or paragraph', async () => {
    const source = loadFixture('fidelity-blocks.md');

    const headingEditor = await createEditor(source);
    typeAfter(headingEditor, '块级保真样本', '（已编辑）');
    expect(headingEditor.getMarkdown()).toBe(
      source.replace('# 块级保真样本', '# 块级保真样本（已编辑）'),
    );
    await destroyEditor(headingEditor);

    const paragraphEditor = await createEditor(source);
    typeAfter(paragraphEditor, '前置段落。', '（已编辑）');
    expect(paragraphEditor.getMarkdown()).toBe(
      source.replace('前置段落。', '前置段落。（已编辑）'),
    );
    await destroyEditor(paragraphEditor);
  });

  it('only re-serializes the touched table, code, quote, list or math block', async () => {
    const source = loadFixture('fidelity-blocks.md');

    const tableStart = source.indexOf('| 列 A | 列 B |');
    const tableEnd = source.indexOf('\n\n```ts');
    const tableHead = source.slice(0, tableStart);
    const tableTail = source.slice(tableEnd);
    const tableEditor = await createEditor(source);
    typeAfter(tableEditor, '原始单元格', '（已编辑）');
    const tableOutput = tableEditor.getMarkdown();
    expect(tableOutput.startsWith(tableHead)).toBe(true);
    expect(tableOutput.endsWith(tableTail)).toBe(true);
    const tableLines = tableOutput
      .slice(tableHead.length, tableOutput.length - tableTail.length)
      .trim()
      .split('\n');
    expect(tableLines).toHaveLength(3);
    expect(tableLines[0]).toMatch(/^\|\s*列 A\s*\|\s*列 B\s*\|$/);
    expect(tableLines[1]).toMatch(/^\|\s*-+\s*\|\s*-+\s*\|$/);
    expect(tableLines[2]).toContain('原始单元格（已编辑）');
    expect(tableLines[2]).toContain('保持不变');
    await destroyEditor(tableEditor);

    const codeFenceStart = source.indexOf('```ts');
    const codeFenceEnd = source.indexOf('\n\n> 引用');
    const codeHead = source.slice(0, codeFenceStart);
    const codeTail = source.slice(codeFenceEnd);
    const codeEditor = await createEditor(source);
    typeAfter(codeEditor, 'const stable = true;', ' // 已编辑');
    const codeOutput = codeEditor.getMarkdown();
    expect(codeOutput.startsWith(codeHead)).toBe(true);
    expect(codeOutput.endsWith(codeTail)).toBe(true);
    expect(codeOutput).toContain('const stable = true; // 已编辑');
    await destroyEditor(codeEditor);

    const quoteStart = source.indexOf('> 引用');
    const quoteEnd = source.indexOf('\n\n<div');
    const quoteHead = source.slice(0, quoteStart);
    const quoteTail = source.slice(quoteEnd);
    const quoteEditor = await createEditor(source);
    typeAfter(quoteEditor, '引用', '（已编辑）');
    const quoteOutput = quoteEditor.getMarkdown();
    expect(quoteOutput.startsWith(quoteHead)).toBe(true);
    expect(quoteOutput.endsWith(quoteTail)).toBe(true);
    expect(quoteOutput).toContain('引用（已编辑）');
    await destroyEditor(quoteEditor);

    const listStart = source.indexOf('- 列表项 1');
    const listEnd = source.indexOf('\n\n末尾段落。');
    const listHead = source.slice(0, listStart);
    const listTail = source.slice(listEnd);
    const listEditor = await createEditor(source);
    typeAfter(listEditor, '列表项 1', '（已编辑）');
    const listOutput = listEditor.getMarkdown();
    expect(listOutput.startsWith(listHead)).toBe(true);
    expect(listOutput.endsWith(listTail)).toBe(true);
    expect(listOutput).toContain('列表项 1（已编辑）');
    await destroyEditor(listEditor);

    const mathStart = source.indexOf('$$\nE = mc^2');
    const mathEnd = source.indexOf('\n\n```mermaid');
    const mathHead = source.slice(0, mathStart);
    const mathTail = source.slice(mathEnd);
    const mathEditor = await createEditor(source);
    mathEditor.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      let target: number | undefined;
      view.state.doc.descendants((node, pos) => {
        if (target === undefined && node.type.name === 'code_block' && node.textContent.includes('E = mc^2')) {
          target = pos + 1 + node.textContent.indexOf('E = mc^2') + 'E = mc^2'.length;
        }
      });
      if (target === undefined) throw new Error('math block not found');
      view.dispatch(view.state.tr.insertText('\nE = mc^3', target));
    });
    const mathOutput = mathEditor.getMarkdown();
    expect(mathOutput.startsWith(mathHead)).toBe(true);
    expect(mathOutput.endsWith(mathTail)).toBe(true);
    expect(mathOutput).toContain('E = mc^3');
    await destroyEditor(mathEditor);
  });

  it('preserves body blocks while editing Front Matter and footnote definitions', async () => {
    const frontMatterSource = loadFixture('frontmatter.md');
    const frontMatterEditor = await createEditor(frontMatterSource);
    frontMatterEditor.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const first = view.state.doc.child(0);
      view.dispatch(
        view.state.tr.setNodeMarkup(0, undefined, {
          value: 'title: 新标题\ndate: 2026-12-28\ndraft: false',
        }),
      );
    });
    const frontMatterOutput = frontMatterEditor.getMarkdown();
    const bodyStart = frontMatterSource.search(/\r?\n\r?\n(?=# 正文标题)/);
    expect(frontMatterOutput).toContain('title: 新标题');
    expect(frontMatterOutput.endsWith(frontMatterSource.slice(bodyStart))).toBe(true);
    await destroyEditor(frontMatterEditor);

    const footnoteSource = '正文[^1]。\n\n## 小节\n\n> 引用块。\n\n[^1]: 脚注内容\n';
    const footnoteEditor = await createEditor(footnoteSource);
    typeAfter(footnoteEditor, '脚注内容', '（已编辑）');
    expect(footnoteEditor.getMarkdown()).toBe(
      footnoteSource.replace('脚注内容', '脚注内容（已编辑）'),
    );
    await destroyEditor(footnoteEditor);
  });

  it('keeps untouched blocks intact when deleting a block', async () => {
    const source = [
      '# 标题',
      '',
      '第一段。',
      '',
      '> 引用 **强调**',
      '',
      '```ts',
      'const stable = true;',
      '```',
      '',
      '末段。',
      '',
    ].join('\n');
    const editor = await createEditor(source);
    const quote = findTopLevelBlock(editor, (node) => node.type.name === 'blockquote');
    editor.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(view.state.tr.delete(quote.from, quote.to));
    });
    expect(editor.getMarkdown()).toBe(
      '# 标题\n\n第一段。\n\n```ts\nconst stable = true;\n```\n\n末段。\n',
    );
    await destroyEditor(editor);
  });

  it('keeps existing blocks intact and writes only the new block when inserting', async () => {
    const source = [
      '# 标题',
      '',
      '第一段。',
      '',
      '```ts',
      'const stable = true;',
      '```',
      '',
      '末段。',
      '',
    ].join('\n');
    const editor = await createEditor(source);
    editor.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const doc = view.state.doc;
      let secondEnd = 0;
      doc.forEach((node, offset, index) => {
        if (index === 1) secondEnd = offset + node.nodeSize;
      });
      const paragraphType = view.state.schema.nodes.paragraph;
      const inserted = paragraphType.create(null, view.state.schema.text('插入的新段落。'));
      view.dispatch(view.state.tr.insert(secondEnd, inserted));
    });
    expect(editor.getMarkdown()).toBe(
      '# 标题\n\n第一段。\n\n插入的新段落。\n\n```ts\nconst stable = true;\n```\n\n末段。\n',
    );
    await destroyEditor(editor);
  });

  it('preserves the original text of a block after dragging it to a new position', async () => {
    const source = '* 甲\n* 乙\n\n# 标题\n\n> 引用 **强调**\n\n末段。\n';
    const editor = await createEditor(source);
    const list = findTopLevelBlock(editor, (node) => node.type.name === 'bullet_list');
    const moved = editor.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      return moveTopLevelBlock(view, list.from, view.state.doc.content.size);
    });
    expect(moved).toBe(true);
    const output = editor.getMarkdown();
    expect(output.indexOf('* 甲\n* 乙')).toBeGreaterThan(output.indexOf('末段。'));
    expect(output).toContain('# 标题\n\n> 引用 **强调**\n\n末段。');
    expect(markdownAdapter.validate(output).valid).toBe(true);
    await destroyEditor(editor);
  });

  it('keeps the original block text when duplicating a block', async () => {
    const source = '标题\n=====\n\n普通段。\n';
    const editor = await createEditor(source);
    editor.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const doc = view.state.doc;
      const first = doc.child(0);
      const slice = doc.slice(0, first.nodeSize);
      view.dispatch(view.state.tr.insert(doc.content.size, slice.content));
    });
    const output = editor.getMarkdown();
    expect(output.startsWith('标题\n=====\n\n普通段。\n\n')).toBe(true);
    expect(output).toMatch(/# 标题\n$/);
    await destroyEditor(editor);
  });

  it('does not rewrite the document for selection-only transactions', async () => {
    const source = loadFixture('edge-cases/crlf.md');
    const editor = await createEditor(source);
    const view = editor.editor.action((ctx) => ctx.get(editorViewCtx));
    const beforeDoc = view.state.doc;
    const beforeMarkdown = editor.getMarkdown();

    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(beforeDoc, beforeDoc.content.size - 1)),
    );

    expect(view.state.doc).toBe(beforeDoc);
    expect(editor.getMarkdown()).toBe(beforeMarkdown);
    expect(editor.getMarkdown()).toBe(source);
    await destroyEditor(editor);
  });

  it('preserves untouched extension blocks and edits highlighted text consistently', async () => {
    const source = [
      '# 扩展保真',
      '',
      '==高亮段== 与 ^上标^ 与 H~2~O。',
      '',
      '普通段落。',
      '',
      '术语',
      ': 定义描述',
      '',
    ].join('\n');
    const extensions: Partial<MarkdownExtensionsConfig> = {
      highlight: true,
      superscript: true,
      subscript: true,
      definitionList: true,
    };
    const untouched = await createEditor(source, { extensions });
    expect(untouched.getMarkdown()).toBe(source);
    await destroyEditor(untouched);

    const paragraphEditor = await createEditor(source, { extensions });
    typeAfter(paragraphEditor, '普通段落。', '（已编辑）');
    expect(paragraphEditor.getMarkdown()).toBe(
      source.replace('普通段落。', '普通段落。（已编辑）'),
    );
    await destroyEditor(paragraphEditor);

    const highlightEditor = await createEditor(source, { extensions });
    highlightEditor.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      let target: number | undefined;
      view.state.doc.descendants((node, pos) => {
        if (target === undefined && node.isTextblock && node.textContent.includes('高亮段')) {
          target = pos + 1 + node.textContent.indexOf('高亮段') + '高亮段'.length;
        }
      });
      if (target === undefined) throw new Error('highlight paragraph not found');
      view.dispatch(view.state.tr.insertText('（改）', target));
    });
    const highlightOutput = highlightEditor.getMarkdown();
    expect(highlightOutput).toContain('==高亮段（改）== 与 ^上标^ 与 H~2~O。');
    expect(highlightOutput).toContain('普通段落。');
    expect(highlightOutput).toContain('术语\n: 定义描述');
    await destroyEditor(highlightEditor);
  });

  it('locks known canonicalization boundaries when the touched block is rewritten', async () => {
    const referenceSource = '参见 [链接][ref]。\n\n其他段落。\n\n[ref]: https://example.com "标题"\n';
    const referenceEditor = await createEditor(referenceSource);
    typeAfter(referenceEditor, '参见', '（已编辑）');
    const referenceOutput = referenceEditor.getMarkdown();
    expect(referenceOutput).toContain('[链接](https://example.com "标题")');
    expect(referenceOutput).not.toContain('[ref]:');
    expect(referenceOutput).toContain('其他段落。');
    await destroyEditor(referenceEditor);

    const listSource = '* 甲\n* 乙\n\n+ 丙\n+ 丁\n\n1) 一\n2) 二\n\n末段。\n';
    const listEditor = await createEditor(listSource);
    typeAfter(listEditor, '甲', '（已编辑）');
    const listOutput = listEditor.getMarkdown();
    expect(listOutput).toContain('* 甲（已编辑）\n* 乙');
    expect(listOutput).toContain('+ 丙\n+ 丁');
    expect(listOutput).toContain('1) 一\n2) 二');
    expect(listOutput.endsWith('末段。\n')).toBe(true);
    await destroyEditor(listEditor);

    const orderedEditor = await createEditor(listSource);
    typeAfter(orderedEditor, '一', '（已编辑）');
    expect(orderedEditor.getMarkdown()).toContain('1) 一（已编辑）\n2) 二');
    await destroyEditor(orderedEditor);
  });
});
