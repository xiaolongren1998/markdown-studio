// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Crepe } from '@milkdown/crepe';
import { editorViewCtx } from '@milkdown/kit/core';
import { uploadConfig } from '@milkdown/kit/plugin/upload';
import { trailingConfig } from '@milkdown/kit/plugin/trailing';
import { htmlBreakPlugin } from '../../src/features/editor/htmlBreaks';
import { installMarkdownExtensions } from '../../src/features/editor/extensions/markdownExtensionsExtension';
import type { MarkdownExtensionsConfig } from '../../src/core/markdown/extensions';

const ALL_ENABLED: MarkdownExtensionsConfig = {
  highlight: true,
  superscript: true,
  subscript: true,
  definitionList: true,
};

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
  if (!globalThis.ResizeObserver) globalThis.ResizeObserver = ResizeObserverStub as never;
  if (!globalThis.IntersectionObserver) {
    globalThis.IntersectionObserver = IntersectionObserverStub as never;
  }
  if (!window.matchMedia) {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({
        matches: false,
        media: '',
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      }),
    });
  }
  if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = () => undefined;
  }
}

const instances: Crepe[] = [];
const roots: HTMLElement[] = [];

async function createEditor(
  markdown: string,
  extensions: Partial<MarkdownExtensionsConfig>,
  preserveSource = true,
): Promise<{ crepe: Crepe; root: HTMLElement }> {
  const root = document.createElement('div');
  document.body.appendChild(root);
  roots.push(root);
  const crepe = new Crepe({
    root,
    defaultValue: markdown,
    preserveSource,
    features: { [Crepe.Feature.Table]: true },
    featureConfigs: { [Crepe.Feature.Table]: { selectCellOnClick: false } },
  });
  crepe.editor.use(htmlBreakPlugin);
  installMarkdownExtensions(crepe.editor, extensions);
  crepe.editor.config((ctx) => {
    ctx.update(uploadConfig.key, (previous) => ({
      ...previous,
      enableHtmlFileUploader: true,
    }));
    ctx.update(trailingConfig.key, (previous) => ({
      ...previous,
      shouldAppend: () => false,
    }));
  });
  instances.push(crepe);
  await crepe.create();
  return { crepe, root };
}

beforeEach(() => {
  installBrowserStubs();
});

afterEach(async () => {
  for (const crepe of instances.splice(0)) {
    try {
      await crepe.destroy();
    } catch {
      // Ignore teardown errors in tests.
    }
  }
  for (const root of roots.splice(0)) root.remove();
});

describe('WYSIWYG optional Markdown extensions', () => {
  it('renders and round-trips highlight, superscript and subscript when enabled', async () => {
    const source = '==高亮== 与 ^上标^ 与 H~2~O 与 ~~删除~~\n';
    const { crepe, root } = await createEditor(source, {
      highlight: true,
      superscript: true,
      subscript: true,
    });

    expect(root.querySelector('mark')?.textContent).toBe('高亮');
    expect(root.querySelector('sup')?.textContent).toBe('上标');
    expect(root.querySelector('sub')?.textContent).toBe('2');
    expect(root.querySelector('del')?.textContent ?? root.querySelector('s')?.textContent).toBe(
      '删除',
    );

    const docTypes = crepe.editor.action((ctx) => {
      const doc = ctx.get(editorViewCtx).state.doc;
      return doc.toJSON() as unknown as { content?: Array<{ type: string }> };
    });
    expect(JSON.stringify(docTypes)).toContain('highlight');
    expect(crepe.getMarkdown()).toBe(source);
  });

  it('renders definition lists and round-trips them', async () => {
    const source = '术语\n: 第一条描述\n: 第二条描述\n';
    const { crepe, root } = await createEditor(source, { definitionList: true });

    const terms = Array.from(root.querySelectorAll('dt')).map((el) => el.textContent);
    const descriptions = Array.from(root.querySelectorAll('dd')).map((el) => el.textContent);
    expect(terms).toEqual(['术语']);
    expect(descriptions).toEqual(['第一条描述', '第二条描述']);
    expect(root.querySelector('dl')).not.toBeNull();
    expect(crepe.getMarkdown()).toBe(source);
  });

  it('keeps extension syntax as ordinary text when disabled', async () => {
    const source = '==高亮== 与 ^上标^ 与 H~2~O\n';
    const { crepe, root } = await createEditor(source, {});
    expect(root.querySelector('mark')).toBeNull();
    expect(root.querySelector('sup')).toBeNull();
    expect(root.querySelector('sub')).toBeNull();
    expect(crepe.getMarkdown()).toBe(source);
  });

  it('preserves extension syntax when editing another block', async () => {
    const source = '==高亮== 与 ^上标^ 与 H~2~O\n\n术语\n: 描述\n\n可编辑段落\n';
    const { crepe } = await createEditor(source, ALL_ENABLED, false);
    const serialized = crepe.getMarkdown();
    expect(serialized).toContain('==高亮==');
    expect(serialized).toContain('^上标^');
    expect(serialized).toContain('H~2~O');
    expect(serialized).toContain('术语\n: 描述');
  });

  it.each([
    'extension-highlight.md',
    'extension-super-sub.md',
    'extension-deflist.md',
    'extension-boundaries.md',
    'extension-mixed.md',
  ])('round-trips fixture %s in the editor when enabled', async (fixture) => {
    const source = readFileSync(resolve(process.cwd(), 'tests/fixtures', fixture), 'utf8');
    const { crepe } = await createEditor(source, ALL_ENABLED);
    expect(crepe.getMarkdown()).toBe(source);
  });
});
