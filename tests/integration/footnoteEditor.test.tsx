// @vitest-environment jsdom

import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Crepe } from '@milkdown/crepe';
import { editorViewCtx } from '@milkdown/kit/core';
import { undo } from '@milkdown/kit/prose/history';
import { htmlBreakPlugin } from '../../src/features/editor/htmlBreaks';
import { createFootnoteViewPlugin } from '../../src/features/editor/footnote/footnoteExtension';
import {
  frontMatterRemarkPlugin,
  frontMatterSchema,
} from '../../src/features/editor/frontMatter/frontMatterExtension';
import { WysiwygEditor, type EditorHandle } from '../../src/features/editor/WysiwygEditor';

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
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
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
  HTMLElement.prototype.scrollIntoView = vi.fn();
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

async function settle(ms = 0): Promise<void> {
  await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function waitFor<T>(predicate: () => T | null | undefined, timeoutMs = 4000): Promise<T> {
  const startedAt = Date.now();
  for (;;) {
    const value = predicate();
    if (value) return value;
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error('Timed out waiting for footnote editor state');
    }
    await settle(10);
  }
}

const instances: Crepe[] = [];
const roots: HTMLElement[] = [];
const reactRoots: Root[] = [];
const reactContainers: HTMLElement[] = [];

async function createFootnoteEditor(
  markdown: string,
  options: { readOnly?: boolean; withFrontMatter?: boolean } = {},
): Promise<{ crepe: Crepe; root: HTMLElement }> {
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
  });
  crepe.editor.use(htmlBreakPlugin);
  if (options.withFrontMatter) {
    crepe.editor.use(frontMatterRemarkPlugin);
    crepe.editor.use(frontMatterSchema);
  }
  crepe.editor.use(createFootnoteViewPlugin(options.readOnly ?? false));
  instances.push(crepe);
  await crepe.create();
  if (options.readOnly) crepe.setReadonly(true);
  await settle(0);
  return { crepe, root };
}

function clickElement(element: Element): void {
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

afterEach(async () => {
  await act(async () => {
    for (const root of reactRoots.splice(0)) root.unmount();
  });
  for (const container of reactContainers.splice(0)) container.remove();
  for (const crepe of instances.splice(0)) {
    try {
      await crepe.destroy();
    } catch {
      // Ignore double-destroy in teardown.
    }
  }
  for (const root of roots.splice(0)) root.remove();
  vi.unstubAllGlobals();
});

describe('Footnote editor integration', () => {
  it('numbers references by first appearance and renders definitions with read-only labels', async () => {
    const source = [
      '引用[^b] 与 [^a]，再次[^b]。',
      '',
      '[^a]: 甲',
      '[^b]: 乙',
      '[^unused]: 未用',
      '',
    ].join('\n');
    const { crepe, root } = await createFootnoteEditor(source);

    const references = Array.from(root.querySelectorAll('.footnote-reference'));
    expect(references.map((ref) => ref.getAttribute('data-footnote-key'))).toEqual(['b', 'a', 'b']);
    expect(references.map((ref) => ref.querySelector('a')?.textContent)).toEqual(['1', '2', '1']);
    const firstLink = references[0].querySelector('a');
    expect(firstLink?.getAttribute('role')).toBe('link');
    expect(firstLink?.getAttribute('tabindex')).toBe('0');
    expect(firstLink?.getAttribute('aria-label')).toContain('脚注 1');
    expect(firstLink?.getAttribute('href')).toBe('#footnote-def-b');

    const definitions = Array.from(root.querySelectorAll('.footnote-definition'));
    expect(definitions.map((def) => def.getAttribute('data-footnote-key'))).toEqual([
      'a',
      'b',
      'unused',
    ]);
    expect(
      root.querySelector('[data-footnote-key="a"] .footnote-definition-number')?.textContent,
    ).toBe('2.');
    expect(
      root.querySelector('[data-footnote-key="a"] .footnote-definition-label')?.textContent,
    ).toBe('[^a]');
    expect(
      root
        .querySelector('[data-footnote-key="a"] .footnote-definition-label')
        ?.getAttribute('title'),
    ).toContain('只读');
    const unused = root.querySelector('.footnote-definition[data-footnote-key="unused"]');
    expect(unused?.classList.contains('is-unreferenced')).toBe(true);
    expect(unused?.querySelector('.footnote-definition-number')?.textContent).toBe('未引用');
    const unusedBackref = unused?.querySelector<HTMLElement>('.footnote-backref');
    expect(unusedBackref?.hidden).toBe(true);
    expect(unusedBackref?.tabIndex).toBe(-1);

    expect(root.querySelectorAll('[data-footnote-delete]')).toHaveLength(3);
    expect(crepe.getMarkdown()).toBe(source);
  });

  it('jumps from a reference to its definition and returns to the clicked occurrence', async () => {
    const source = '第一处[^a] 第二处[^a] 另一[^b]。\n\n[^a]: 脚注 A\n[^b]: 脚注 B\n';
    const { root } = await createFootnoteEditor(source);
    const scrollSpy = HTMLElement.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    scrollSpy.mockClear();

    const referencesA = Array.from(
      root.querySelectorAll<HTMLElement>('.footnote-reference[data-footnote-key="a"]'),
    );
    expect(referencesA).toHaveLength(2);
    const definitionA = root.querySelector<HTMLElement>(
      '.footnote-definition[data-footnote-key="a"]',
    );
    expect(definitionA).not.toBeNull();

    clickElement(referencesA[1].querySelector('a')!);
    expect(scrollSpy).toHaveBeenCalled();
    expect(definitionA?.classList.contains('is-highlighted')).toBe(true);
    expect(definitionA?.classList.contains('is-collapsed')).toBe(false);

    clickElement(definitionA!.querySelector('.footnote-backref')!);
    expect(referencesA[1].classList.contains('is-highlighted')).toBe(true);
    expect(referencesA[0].classList.contains('is-highlighted')).toBe(false);

    referencesA[0].querySelector('a')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    expect(definitionA?.getAttribute('data-footnote-number')).toBe('1');

    const definitionB = root.querySelector<HTMLElement>(
      '.footnote-definition[data-footnote-key="b"]',
    );
    clickElement(definitionB!.querySelector('.footnote-backref')!);
    const referenceB = root.querySelector<HTMLElement>(
      '.footnote-reference[data-footnote-key="b"]',
    );
    expect(referenceB?.classList.contains('is-highlighted')).toBe(true);
  });

  it('supports reference and backlink navigation in read-only preview without delete controls', async () => {
    const source = '引用[^note]。\n\n[^note]: 只读脚注\n';
    const { crepe, root } = await createFootnoteEditor(source, { readOnly: true });
    const scrollSpy = HTMLElement.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    scrollSpy.mockClear();

    expect(root.querySelector('[data-footnote-delete]')).toBeNull();
    const reference = root.querySelector<HTMLElement>('.footnote-reference');
    const definition = root.querySelector<HTMLElement>('.footnote-definition');
    expect(reference?.querySelector('a')?.textContent).toBe('1');
    expect(definition?.querySelector('.footnote-definition-number')?.textContent).toBe('1.');

    clickElement(reference!.querySelector('a')!);
    expect(scrollSpy).toHaveBeenCalled();
    expect(definition?.classList.contains('is-highlighted')).toBe(true);

    clickElement(definition!.querySelector('.footnote-backref')!);
    expect(reference?.classList.contains('is-highlighted')).toBe(true);
    expect(crepe.getMarkdown()).toBe(source);
  });

  it('edits footnote definition content while preserving id and other content', async () => {
    const source = '正文[^a]。\n\n[^a]: 原始脚注内容\n\n尾段。\n';
    const { crepe, root } = await createFootnoteEditor(source);

    crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      let insertionPoint: number | undefined;
      view.state.doc.descendants((node, position) => {
        if (node.type.name !== 'footnote_definition' || !node.firstChild) return;
        insertionPoint = position + 1 + (node.firstChild.nodeSize - 1);
      });
      expect(insertionPoint).toBeDefined();
      view.dispatch(view.state.tr.insertText('（已编辑）', insertionPoint!));
    });
    await settle(0);

    expect(crepe.getMarkdown()).toBe('正文[^a]。\n\n[^a]: 原始脚注内容（已编辑）\n\n尾段。\n');
    expect(root.querySelector('.footnote-reference a')?.textContent).toBe('1');
    expect(
      root.querySelector('.footnote-definition .footnote-definition-label')?.textContent,
    ).toBe('[^a]');
  });

  it('deletes a footnote definition and all references in one undoable transaction', async () => {
    const source = '引用[^a] 与 [^b]。\n\n[^a]: 脚注 A\n[^b]: 脚注 B\n';
    const { crepe, root } = await createFootnoteEditor(source);

    const deleteButton = root.querySelector<HTMLButtonElement>(
      '.footnote-definition[data-footnote-key="a"] [data-footnote-delete]',
    );
    expect(deleteButton).not.toBeNull();
    clickElement(deleteButton!);
    await settle(0);

    expect(crepe.getMarkdown()).toBe('引用 与 [^b]。\n\n[^b]: 脚注 B\n');
    expect(root.querySelectorAll('.footnote-reference')).toHaveLength(1);
    expect(root.querySelectorAll('.footnote-definition')).toHaveLength(1);
    expect(
      root.querySelector('.footnote-definition[data-footnote-key="b"] .footnote-definition-number')
        ?.textContent,
    ).toBe('1.');
    expect(root.querySelector('.footnote-reference a')?.textContent).toBe('1');

    const undone = crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      return undo(view.state, view.dispatch, view);
    });
    expect(undone).toBe(true);
    await settle(0);
    expect(crepe.getMarkdown()).toBe(source);
    expect(root.querySelectorAll('.footnote-reference')).toHaveLength(2);
    expect(root.querySelectorAll('.footnote-definition')).toHaveLength(2);
  });

  it('inserts unique footnotes from WysiwygEditor and updates the document', async () => {
    installBrowserStubs();
    const container = document.createElement('div');
    document.body.appendChild(container);
    reactContainers.push(container);
    const root = createRoot(container);
    reactRoots.push(root);
    const editorRef = createRef<EditorHandle>();
    const changes: string[] = [];
    let ready = false;

    await act(async () => {
      root.render(
        createElement(WysiwygEditor, {
          ref: editorRef,
          initialValue: '正文内容[^1]。\n\n[^1]: 现有脚注\n',
          docVersion: 1,
          onChange: (markdown) => changes.push(markdown),
          onReady: () => {
            ready = true;
          },
        }),
      );
    });
    await waitFor(() => ready);

    await act(async () => {
      editorRef.current?.selectTextMatch?.('正文内容', false, 0);
    });
    await act(async () => {
      expect(editorRef.current?.insertFootnote?.()).toBe(true);
    });
    await waitFor(() =>
      container.querySelector('.footnote-definition[data-footnote-key="2"]'),
    );

    expect(editorRef.current?.getMarkdown()).toBe(
      '正文内容[^2][^1]。\n\n[^1]: 现有脚注\n\n[^2]: 脚注内容\n',
    );
    const insertedDefinition = container.querySelector<HTMLElement>(
      '.footnote-definition[data-footnote-key="2"]',
    );
    expect(insertedDefinition?.classList.contains('is-collapsed')).toBe(false);
    expect(
      insertedDefinition?.querySelector('.footnote-definition-preview')?.textContent,
    ).toBe('脚注内容');
    expect(
      insertedDefinition?.querySelector('.footnote-definition-source')?.textContent,
    ).toBe('引用自：正文内容。');
    expect(
      container.querySelector(
        '.footnote-definition[data-footnote-key="1"]',
      )?.classList.contains('is-collapsed'),
    ).toBe(true);
    expect(
      container.querySelector(
        '.footnote-definition[data-footnote-key="2"] .footnote-definition-number',
      )?.textContent,
    ).toBe('1.');
    expect(
      container.querySelector(
        '.footnote-definition[data-footnote-key="1"] .footnote-definition-number',
      )?.textContent,
    ).toBe('2.');
    const latestChange = await waitFor(() => changes.at(-1));
    expect(latestChange).toBe('正文内容[^2][^1]。\n\n[^1]: 现有脚注\n\n[^2]: 脚注内容\n');

    await act(async () => {
      editorRef.current?.selectTextMatch?.('正文内容', false, 0);
    });
    await act(async () => {
      expect(editorRef.current?.insertFootnote?.()).toBe(true);
    });
    await settle(0);
    expect(editorRef.current?.getMarkdown()).toContain('[^3]: 脚注内容');
    expect(editorRef.current?.getMarkdown()).toContain('[^2]: 脚注内容');
  });

  it('preserves mixed Front Matter, table, list, code block and footnote syntax', async () => {
    const source = [
      '---',
      'title: 脚注混排',
      '---',
      '',
      '# 标题',
      '',
      '段落[^note] 与第二处[^note]。',
      '',
      '| 列 | 说明 |',
      '|---|---|',
      '| A | 表格[^tbl] |',
      '',
      '- 列表项[^list]',
      '',
      '```ts',
      'const code = "[^not-a-footnote]";',
      '```',
      '',
      '[^note]: 混合脚注内容',
      '[^tbl]: 表格脚注',
      '[^list]: 列表脚注',
      '',
    ].join('\n');
    const { crepe, root } = await createFootnoteEditor(source, { withFrontMatter: true });

    expect(crepe.getMarkdown()).toBe(source);
    expect(root.querySelectorAll('.footnote-reference')).toHaveLength(4);
    expect(root.querySelectorAll('.footnote-definition')).toHaveLength(3);
    expect(
      root.querySelector('.footnote-definition[data-footnote-key="tbl"] .footnote-definition-number')
        ?.textContent,
    ).toBe('2.');
    expect(
      root.querySelector('.footnote-definition[data-footnote-key="list"] .footnote-definition-number')
        ?.textContent,
    ).toBe('3.');

    crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      let insertionPoint: number | undefined;
      view.state.doc.descendants((node, position) => {
        if (insertionPoint === undefined && node.type.name === 'heading') {
          insertionPoint = position + node.nodeSize - 1;
        }
      });
      expect(insertionPoint).toBeDefined();
      view.dispatch(view.state.tr.insertText('（已编辑）', insertionPoint!));
    });

    const serialized = crepe.getMarkdown();
    expect(serialized).toContain('title: 脚注混排');
    expect(serialized).toContain('# 标题（已编辑）');
    expect(serialized).toContain('段落[^note] 与第二处[^note]。');
    expect(serialized).toContain('[^note]: 混合脚注内容');
    expect(serialized).toContain('[^tbl]: 表格脚注');
    expect(serialized).toContain('[^list]: 列表脚注');
    expect(serialized).toContain('const code = "[^not-a-footnote]";');
  });

  it('keeps missing definitions and unreferenced definitions readable without crashing', async () => {
    const source = '引用[^missing] 与 [^a]。\n\n[^a]: 已引用\n[^unused]: 未引用\n';
    const { crepe, root } = await createFootnoteEditor(source);

    expect(crepe.getMarkdown()).toBe(source);
    expect(root.querySelectorAll('.footnote-reference')).toHaveLength(1);
    expect(root.querySelector('.ProseMirror')?.textContent).toContain('[^missing]');
    expect(
      root.querySelector('.footnote-definition[data-footnote-key="unused"]')?.classList.contains(
        'is-unreferenced',
      ),
    ).toBe(true);
  });

  it('collapses definitions by default, shows the referenced sentence and expands on demand', async () => {
    const source = [
      '第一句[^a] 接着[^a]。',
      '',
      '另一句[^b]。',
      '',
      '[^a]: 脚注 A 内容',
      '[^b]: 脚注 B 内容',
      '',
    ].join('\n');
    const { crepe, root } = await createFootnoteEditor(source);

    const definitionA = root.querySelector<HTMLElement>(
      '.footnote-definition[data-footnote-key="a"]',
    );
    expect(definitionA?.classList.contains('is-collapsed')).toBe(true);
    expect(
      definitionA?.querySelector('.footnote-definition-preview')?.textContent,
    ).toBe('脚注 A 内容');
    const sourceLink = definitionA?.querySelector<HTMLElement>('.footnote-definition-source');
    expect(sourceLink?.hidden).toBe(false);
    expect(sourceLink?.textContent).toBe('引用自：第一句 接着。');
    expect(sourceLink?.getAttribute('aria-label')).toContain('第一句 接着。');

    const toggle = definitionA?.querySelector<HTMLButtonElement>('[data-footnote-toggle]');
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    clickElement(toggle!);
    await settle(0);
    expect(definitionA?.classList.contains('is-collapsed')).toBe(false);
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    const selectionInsideDefinition = crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const { $from } = view.state.selection;
      for (let depth = $from.depth; depth > 0; depth -= 1) {
        if ($from.node(depth).type.name === 'footnote_definition') return true;
      }
      return false;
    });
    expect(selectionInsideDefinition).toBe(true);

    clickElement(toggle!);
    await settle(0);
    expect(definitionA?.classList.contains('is-collapsed')).toBe(true);

    const header = definitionA?.querySelector<HTMLElement>('[data-footnote-header]');
    clickElement(header!);
    await settle(0);
    expect(definitionA?.classList.contains('is-collapsed')).toBe(false);

    const referenceA = root.querySelector<HTMLElement>(
      '.footnote-reference[data-footnote-key="a"]',
    );
    const scrollSpy = HTMLElement.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    scrollSpy.mockClear();
    clickElement(sourceLink!);
    expect(scrollSpy).toHaveBeenCalled();
    expect(referenceA?.classList.contains('is-highlighted')).toBe(true);

    referenceA?.dispatchEvent(new MouseEvent('mouseenter'));
    expect(definitionA?.classList.contains('is-linked')).toBe(true);
    referenceA?.dispatchEvent(new MouseEvent('mouseleave'));
    expect(definitionA?.classList.contains('is-linked')).toBe(false);
    definitionA?.dispatchEvent(new MouseEvent('mouseenter'));
    expect(referenceA?.classList.contains('is-linked')).toBe(true);
    definitionA?.dispatchEvent(new MouseEvent('mouseleave'));
    expect(referenceA?.classList.contains('is-linked')).toBe(false);

    expect(crepe.getMarkdown()).toBe(source);
  });

  it('updates the collapsed preview and source excerpt after editing content', async () => {
    const source = '被引用的句子[^a]。\n\n[^a]: 原始内容\n';
    const { crepe, root } = await createFootnoteEditor(source);
    const definition = root.querySelector<HTMLElement>(
      '.footnote-definition[data-footnote-key="a"]',
    );
    expect(
      definition?.querySelector('.footnote-definition-source')?.textContent,
    ).toBe('引用自：被引用的句子。');

    crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      let insertionPoint: number | undefined;
      view.state.doc.descendants((node, position) => {
        if (node.type.name !== 'footnote_definition' || !node.firstChild) return;
        insertionPoint = position + 1 + (node.firstChild.nodeSize - 1);
      });
      expect(insertionPoint).toBeDefined();
      view.dispatch(view.state.tr.insertText('（已编辑）', insertionPoint!));
    });
    await settle(0);

    expect(
      definition?.querySelector('.footnote-definition-preview')?.textContent,
    ).toBe('原始内容（已编辑）');
    expect(crepe.getMarkdown()).toBe('被引用的句子[^a]。\n\n[^a]: 原始内容（已编辑）\n');
  });

  it('renders navigable footnotes in the read-only WysiwygEditor preview instance', async () => {
    installBrowserStubs();
    const container = document.createElement('div');
    document.body.appendChild(container);
    reactContainers.push(container);
    const root = createRoot(container);
    reactRoots.push(root);
    const editorRef = createRef<EditorHandle>();
    let ready = false;

    await act(async () => {
      root.render(
        createElement(WysiwygEditor, {
          ref: editorRef,
          initialValue: '预览引用[^note]。\n\n[^note]: 预览脚注\n',
          docVersion: 1,
          readOnly: true,
          onReady: () => {
            ready = true;
          },
        }),
      );
    });
    await waitFor(() => ready);
    await waitFor(() => container.querySelector('.footnote-reference'));
    const scrollSpy = HTMLElement.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    scrollSpy.mockClear();

    expect(container.querySelector('[data-footnote-delete]')).toBeNull();
    expect(container.querySelector('[data-footnote-toggle]')).toBeNull();
    const reference = container.querySelector<HTMLElement>('.footnote-reference');
    const definition = container.querySelector<HTMLElement>('.footnote-definition');
    expect(definition?.classList.contains('is-collapsed')).toBe(false);
    expect(
      definition?.querySelector('.footnote-definition-source')?.textContent,
    ).toBe('引用自：预览引用。');
    expect(reference?.querySelector('a')?.textContent).toBe('1');
    expect(definition?.querySelector('.footnote-definition-number')?.textContent).toBe('1.');

    clickElement(reference!.querySelector('a')!);
    expect(scrollSpy).toHaveBeenCalled();
    expect(definition?.classList.contains('is-highlighted')).toBe(true);
    clickElement(definition!.querySelector('.footnote-backref')!);
    expect(reference?.classList.contains('is-highlighted')).toBe(true);
  });
});
