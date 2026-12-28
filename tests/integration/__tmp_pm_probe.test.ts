// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Crepe } from '@milkdown/crepe';
import { editorViewCtx } from '@milkdown/kit/core';
import { $nodeSchema, $remark } from '@milkdown/kit/utils';
import remarkFrontmatter from 'remark-frontmatter';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { htmlBreakPlugin } from '../../src/features/editor/htmlBreaks';

class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }
class IntersectionObserverStub { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } }

const remarkFrontMatterPlugin = $remark('markdownStudioFrontMatter', () => remarkFrontmatter as never, 'yaml' as never);
const frontMatterSchema = $nodeSchema('front_matter', () => ({
  atom: true,
  isolating: true,
  selectable: true,
  defining: true,
  group: 'block',
  attrs: {
    value: { default: '' },
  },
  parseDOM: [
    {
      tag: 'div[data-type="front_matter"]',
      getAttrs: (dom) => ({
        value: (dom as HTMLElement).dataset.value ?? '',
      }),
    },
  ],
  toDOM: (node) => [
    'div',
    { 'data-type': 'front_matter', 'data-value': node.attrs.value as string },
    `FM:${String(node.attrs.value)}`,
  ],
  parseMarkdown: {
    match: ({ type }) => type === 'yaml',
    runner: (state, node, type) => {
      state.addNode(type, { value: typeof node.value === 'string' ? node.value : '' });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'front_matter',
    runner: (state, node) => {
      state.addNode('yaml', undefined, String(node.attrs.value ?? ''));
    },
  },
}));

const instances: Crepe[] = [];
const roots: HTMLElement[] = [];

afterEach(async () => {
  for (const instance of instances.splice(0)) await instance.destroy();
  for (const root of roots.splice(0)) root.remove();
  vi.unstubAllGlobals();
});

async function createEditor(markdown: string): Promise<Crepe> {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  vi.stubGlobal('IntersectionObserver', IntersectionObserverStub);
  const root = document.createElement('div');
  document.body.appendChild(root);
  roots.push(root);
  const crepe = new Crepe({
    root,
    defaultValue: markdown,
    preserveSource: true,
    features: { [Crepe.Feature.Table]: true },
    featureConfigs: { [Crepe.Feature.Table]: { selectCellOnClick: false } },
  });
  crepe.editor.use(htmlBreakPlugin);
  crepe.editor.use(remarkFrontMatterPlugin);
  crepe.editor.use(frontMatterSchema);
  instances.push(crepe);
  await crepe.create();
  return crepe;
}

describe('probe frontmatter node', () => {
  it('parses, preserves and edits frontmatter', async () => {
    const source = readFileSync(resolve(process.cwd(), 'tests/fixtures/frontmatter.md'), 'utf8');
    const editor = await createEditor(source);
    const doc = editor.editor.action((ctx) => ctx.get(editorViewCtx).state.doc.toJSON());
    console.log('PMDOC:', JSON.stringify(doc, null, 2));
    console.log('ROUNDTRIP_EQUAL:', editor.getMarkdown() === source, JSON.stringify(editor.getMarkdown()));

    // edit heading
    editor.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      let insertionPoint: number | undefined;
      view.state.doc.descendants((node, position) => {
        if (node.type.name === 'heading' && node.textContent.trim() === '正文标题') {
          insertionPoint = position + node.nodeSize - 1;
        }
      });
      if (insertionPoint === undefined) throw new Error('no heading');
      view.dispatch(view.state.tr.insertText('（已编辑）', insertionPoint));
    });
    console.log('AFTER_HEADING_EDIT:', JSON.stringify(editor.getMarkdown()));

    // edit front matter attr
    editor.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const first = view.state.doc.child(0);
      console.log('FIRST_NODE:', first.type.name, JSON.stringify(first.attrs));
      view.dispatch(
        view.state.tr.setNodeMarkup(0, undefined, {
          value: 'title: 新标题\ndate: 2026-12-14\ndraft: false',
        }),
      );
    });
    console.log('AFTER_FM_EDIT:', JSON.stringify(editor.getMarkdown()));

    // edit again with second transaction
    editor.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(
        view.state.tr.setNodeMarkup(0, undefined, {
          value: 'title: 再改\n',
        }),
      );
    });
    console.log('AFTER_FM_EDIT2:', JSON.stringify(editor.getMarkdown()));

    expect(true).toBe(true);
  });

  it('empty frontmatter parse', async () => {
    const source = '---\n\n---\n\n# 标题';
    const editor = await createEditor(source);
    const doc = editor.editor.action((ctx) => ctx.get(editorViewCtx).state.doc.toJSON());
    console.log('EMPTY_PMDOC:', JSON.stringify(doc, null, 2));
    console.log('EMPTY_OUT:', JSON.stringify(editor.getMarkdown()));
    expect(true).toBe(true);
  });

  it('crlf frontmatter', async () => {
    const source = '---\r\ntitle: CRLF\r\n---\r\n\r\n# 标题\r\n';
    const editor = await createEditor(source);
    console.log('CRLF_EQUAL:', editor.getMarkdown() === source, JSON.stringify(editor.getMarkdown()));
    expect(true).toBe(true);
  });
});
