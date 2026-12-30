// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Crepe } from '@milkdown/crepe';
import { editorViewCtx, parserCtx } from '@milkdown/kit/core';
import { replaceAll } from '@milkdown/kit/utils';
import { htmlBreakPlugin } from '../../src/features/editor/htmlBreaks';
import {
  createFrontMatterViewPlugin,
  frontMatterRemarkPlugin,
  frontMatterSchema,
} from '../../src/features/editor/frontMatter/frontMatterExtension';
import { FRONT_MATTER_FIELD_COMMIT_DELAY_MS } from '../../src/features/editor/frontMatter/FrontMatterCard';
import { insertEmptyFrontMatter, parseFrontMatterRegion } from '../../src/core/markdown/frontMatter';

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
}

const instances: Crepe[] = [];
const roots: HTMLElement[] = [];

async function settle(ms = 0): Promise<void> {
  await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function waitFor<T>(predicate: () => T | null | undefined, timeoutMs = 4000): Promise<T> {
  const startedAt = Date.now();
  for (;;) {
    const value = predicate();
    if (value) return value;
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error('Timed out waiting for Front Matter card DOM');
    }
    await settle(10);
  }
}

async function createFrontMatterEditor(
  markdown: string,
  options: { readOnly?: boolean } = {},
): Promise<{ crepe: Crepe; root: HTMLElement }> {
  installBrowserStubs();
  const root = document.createElement('div');
  document.body.appendChild(root);
  roots.push(root);

  const crepe = new Crepe({
    root,
    defaultValue: markdown,
    preserveSource: true,
  });
  crepe.editor.use(htmlBreakPlugin);
  crepe.editor.use(frontMatterRemarkPlugin);
  crepe.editor.use(frontMatterSchema);
  crepe.editor.use(createFrontMatterViewPlugin(options.readOnly ?? false));
  await crepe.create();
  if (options.readOnly) crepe.setReadonly(true);
  instances.push(crepe);
  await waitFor(() => root.querySelector('.front-matter-card'));
  return { crepe, root };
}

function setNativeValue(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
): void {
  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  setter?.call(element, value);
  const eventName = element instanceof HTMLSelectElement ? 'change' : 'input';
  element.dispatchEvent(new Event(eventName, { bubbles: true }));
}

function blurElement(element: HTMLElement): void {
  element.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
}

function getField(root: HTMLElement, key: string): HTMLElement {
  const field = root.querySelector<HTMLElement>(`[data-front-matter-field="${key}"]`);
  if (!field) throw new Error(`Missing field ${key}`);
  return field;
}

function getValueControl(root: HTMLElement, key: string): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  const control = getField(root, key).querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
    '.front-matter-value-input',
  );
  if (!control) throw new Error(`Missing value control for ${key}`);
  return control;
}

afterEach(async () => {
  for (const crepe of instances.splice(0)) {
    try {
      await crepe.destroy();
    } catch {
      // Ignore double-destroy in teardown.
    }
  }
  for (const root of roots.splice(0)) {
    root.remove();
  }
});

describe('Front Matter card in Crepe', () => {
  it('renders a metadata card for YAML Front Matter and keeps untouched bytes', async () => {
    const source = readFileSync(resolve(FIXTURES_DIR, 'frontmatter-simple.md'), 'utf8');
    const { crepe, root } = await createFrontMatterEditor(source);

    const docJson = crepe.editor.action((ctx) => ctx.get(editorViewCtx).state.doc.toJSON()) as {
      content: Array<{ type: string; attrs?: { value?: string } }>;
    };
    expect(docJson.content[0].type).toBe('front_matter');
    expect(docJson.content[0].attrs?.value).toBe(
      'title: 简单 Front Matter 测试\ndate: 2026-12-14\ndraft: false\nversion: 1.2',
    );
    expect(docJson.content[1].type).toBe('heading');
    expect(crepe.getMarkdown()).toBe(source);

    const card = root.querySelector('.front-matter-card');
    expect(card).not.toBeNull();
    expect(root.querySelectorAll('[data-front-matter-field]')).toHaveLength(4);
    expect(getValueControl(root, 'title')).toHaveProperty('value', '简单 Front Matter 测试');
    expect(getValueControl(root, 'date')).toHaveProperty('value', '2026-12-14');
    expect(getValueControl(root, 'draft')).toHaveProperty('value', 'false');
    expect(getValueControl(root, 'version')).toHaveProperty('value', '1.2');
    expect(getField(root, 'date').querySelector('[data-front-matter-type="date"]')).not.toBeNull();
    expect(getField(root, 'draft').querySelector('[data-front-matter-type="boolean"]')).not.toBeNull();
  });

  it('updates only the edited field after the debounce and preserves other fields and body bytes', async () => {
    const source = readFileSync(resolve(FIXTURES_DIR, 'frontmatter-simple.md'), 'utf8');
    const { crepe, root } = await createFrontMatterEditor(source);

    const titleInput = getValueControl(root, 'title') as HTMLInputElement;
    setNativeValue(titleInput, '新标题');
    await settle(FRONT_MATTER_FIELD_COMMIT_DELAY_MS + 80);

    const updated = crepe.getMarkdown();
    expect(updated).toBe(
      source.replace('title: 简单 Front Matter 测试', 'title: 新标题'),
    );
    expect(root.querySelector('[data-front-matter-field="title"]')).not.toBeNull();
    expect(getValueControl(root, 'title')).toHaveProperty('value', '新标题');
  });

  it('flushes the pending field edit on blur', async () => {
    const source = readFileSync(resolve(FIXTURES_DIR, 'frontmatter-simple.md'), 'utf8');
    const { crepe, root } = await createFrontMatterEditor(source);

    const versionInput = getValueControl(root, 'version') as HTMLInputElement;
    setNativeValue(versionInput, '2.0');
    blurElement(versionInput);

    expect(crepe.getMarkdown()).toBe(source.replace('version: 1.2', 'version: 2.0'));
  });

  it('preserves Front Matter bytes when editing the body and round-trips repeatedly', async () => {
    const source = readFileSync(resolve(FIXTURES_DIR, 'frontmatter-simple.md'), 'utf8');
    const frontMatterBlock = '---\ntitle: 简单 Front Matter 测试\ndate: 2026-12-14\ndraft: false\nversion: 1.2\n---';
    const { crepe, root } = await createFrontMatterEditor(source);

    crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      let headingEnd = -1;
      view.state.doc.descendants((node, pos) => {
        if (node.type.name === 'heading') {
          headingEnd = pos + node.nodeSize - 1;
          return false;
        }
        return true;
      });
      view.dispatch(view.state.tr.insertText('（已编辑）', headingEnd));
    });

    const first = crepe.getMarkdown();
    expect(first).toContain(frontMatterBlock);
    expect(first).toContain('简单 Front Matter 文档（已编辑）');

    await crepe.destroy();
    instances.splice(instances.indexOf(crepe), 1);
    const second = await createFrontMatterEditor(first);
    expect(second.crepe.getMarkdown()).toBe(first);
    await waitFor(() => second.root.querySelector('.front-matter-card'));
  });

  it('supports renaming, adding and deleting fields through the card', async () => {
    const source = readFileSync(resolve(FIXTURES_DIR, 'frontmatter-simple.md'), 'utf8');
    const { crepe, root } = await createFrontMatterEditor(source);

    const versionKeyInput = getField(root, 'version').querySelector<HTMLInputElement>(
      '.front-matter-key-input',
    );
    expect(versionKeyInput).not.toBeNull();
    if (versionKeyInput) {
      versionKeyInput.value = 'revision';
      blurElement(versionKeyInput);
    }
    await settle(20);
    expect(crepe.getMarkdown()).toContain('revision: 1.2');
    expect(crepe.getMarkdown()).not.toContain('version: 1.2');

    const addButton = root.querySelector<HTMLButtonElement>('[data-front-matter-add="true"]');
    expect(addButton).not.toBeNull();
    addButton?.click();
    await settle(20);
    expect(crepe.getMarkdown()).toContain('new_field: ""');
    expect(root.querySelectorAll('[data-front-matter-field]')).toHaveLength(5);

    const deleteButton = root.querySelector<HTMLButtonElement>('[aria-label="删除字段 draft"]');
    expect(deleteButton).not.toBeNull();
    deleteButton?.click();
    await settle(20);
    expect(crepe.getMarkdown()).not.toContain('draft: false');
    expect(root.querySelectorAll('[data-front-matter-field]')).toHaveLength(4);

    const updatedFrontMatter = parseFrontMatterRegion(crepe.getMarkdown());
    expect(updatedFrontMatter?.raw).toContain('title: 简单 Front Matter 测试');
    expect(updatedFrontMatter?.raw).toContain('date: 2026-12-14');
  });

  it('updates boolean and list fields and blocks invalid key renames', async () => {
    const source = readFileSync(resolve(FIXTURES_DIR, 'frontmatter-lists.md'), 'utf8');
    const { crepe, root } = await createFrontMatterEditor(source);

    const draftSource = '---\ntitle: 列表 Front Matter\ndraft: false\ntags: [markdown, frontmatter, "hello, world"]\nauthors:\n  - Alice\n  - Bob\n---\n\n# 列表文档\n\n正文内容。\n';
    await crepe.editor.action(replaceAll(draftSource));
    await settle(30);
    root.querySelector('.front-matter-card');
    await waitFor(() => getField(root, 'draft'));

    const draftSelect = getValueControl(root, 'draft') as HTMLSelectElement;
    setNativeValue(draftSelect, 'true');
    await settle(20);
    expect(crepe.getMarkdown()).toContain('draft: true');

    const authorsInput = getValueControl(root, 'authors') as HTMLTextAreaElement;
    setNativeValue(authorsInput, 'Alice\nCarol');
    blurElement(authorsInput);
    await settle(20);
    expect(crepe.getMarkdown()).toContain('authors:\n  - Alice\n  - Carol');

    const titleKeyInput = getField(root, 'title').querySelector<HTMLInputElement>('.front-matter-key-input');
    expect(titleKeyInput).not.toBeNull();
    if (titleKeyInput) {
      titleKeyInput.value = 'draft';
      blurElement(titleKeyInput);
    }
    await settle(20);
    expect(crepe.getMarkdown()).toContain('title: 列表 Front Matter');
    expect(getField(root, 'title').querySelector('.front-matter-field-error')?.textContent).toContain(
      '已存在',
    );
  });

  it('keeps complex YAML read-only with raw preview and applies only validated raw edits', async () => {
    const source = readFileSync(resolve(FIXTURES_DIR, 'frontmatter-multiline.md'), 'utf8');
    const { crepe, root } = await createFrontMatterEditor(source);

    expect(crepe.getMarkdown()).toBe(source);
    const notice = root.querySelector('.front-matter-notice');
    expect(notice?.textContent).toContain('多行字符串');
    expect(root.querySelector('.front-matter-key-input')).toBeNull();
    const preview = root.querySelector('[data-front-matter-raw-preview="true"]');
    expect(preview?.textContent).toContain('description: |');

    const toggleRaw = root.querySelector<HTMLButtonElement>('.front-matter-action-button');
    expect(toggleRaw).not.toBeNull();
    toggleRaw?.click();
    const textarea = await waitFor(() =>
      root.querySelector<HTMLTextAreaElement>('[data-front-matter-raw-input="true"]'),
    );
    expect(textarea.value).toBe(
      'title: 多行字符串测试\ndescription: |\n  第一行描述\n  第二行描述\nsummary: >\n  这是折叠的多行摘要。',
    );

    setNativeValue(textarea, 'title: 多行字符串测试\ndescription: [unclosed');
    blurElement(textarea);
    await settle(20);
    const rawError = root.querySelector('[data-front-matter-raw-error="true"]');
    expect(rawError?.textContent).toContain('括号或引号未闭合');
    expect(crepe.getMarkdown()).toBe(source);

    setNativeValue(textarea, 'title: 已更新\ndraft: true');
    blurElement(textarea);
    await settle(30);
    expect(root.querySelector('[data-front-matter-raw-error="true"]')).toBeNull();
    expect(crepe.getMarkdown()).toContain('---\ntitle: 已更新\ndraft: true\n---');
    expect(crepe.getMarkdown()).toContain('# 多行字符串文档');
    await waitFor(() => getField(root, 'title'));
    expect(getValueControl(root, 'title')).toHaveProperty('value', '已更新');
  });

  it('protects commented/anchor YAML and cancels raw editing with Escape', async () => {
    const source = readFileSync(resolve(FIXTURES_DIR, 'frontmatter-comments.md'), 'utf8');
    const { crepe, root } = await createFrontMatterEditor(source);

    expect(crepe.getMarkdown()).toBe(source);
    const notice = root.querySelector('.front-matter-notice');
    expect(notice?.textContent).toContain('注释');
    expect(notice?.textContent).toContain('锚点');

    root.querySelector<HTMLButtonElement>('.front-matter-action-button')?.click();
    const textarea = await waitFor(() =>
      root.querySelector<HTMLTextAreaElement>('[data-front-matter-raw-input="true"]'),
    );
    setNativeValue(textarea, 'title: 不应写入');
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle(20);
    expect(root.querySelector('[data-front-matter-raw-input="true"]')).toBeNull();
    expect(crepe.getMarkdown()).toBe(source);
  });

  it('shows an error for unparseable YAML without rewriting the document', async () => {
    const source = readFileSync(resolve(FIXTURES_DIR, 'frontmatter-invalid.md'), 'utf8');
    const { crepe, root } = await createFrontMatterEditor(source);

    expect(crepe.getMarkdown()).toBe(source);
    const notice = root.querySelector('.front-matter-notice.is-error');
    expect(notice?.textContent).toContain('括号或引号未闭合');
    const preview = root.querySelector('[data-front-matter-raw-preview="true"]');
    expect(preview?.textContent).toContain('tags: [unclosed');
  });

  it('renders a read-only card in preview instances', async () => {
    const source = readFileSync(resolve(FIXTURES_DIR, 'frontmatter-simple.md'), 'utf8');
    const { root } = await createFrontMatterEditor(source, { readOnly: true });

    expect(root.querySelector('.front-matter-card')).not.toBeNull();
    expect(root.querySelector('.front-matter-key-input')).toBeNull();
    expect(root.querySelector('[data-front-matter-add="true"]')).toBeNull();
    expect(root.querySelectorAll('[data-front-matter-field]')).toHaveLength(4);
    expect(root.querySelector('[data-front-matter-field="title"]')?.textContent).toContain(
      '简单 Front Matter 测试',
    );
  });

  it('collapses and expands the card', async () => {
    const source = readFileSync(resolve(FIXTURES_DIR, 'frontmatter-simple.md'), 'utf8');
    const { root } = await createFrontMatterEditor(source);

    const toggle = root.querySelector<HTMLButtonElement>('.front-matter-toggle');
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    toggle?.click();
    await settle(20);
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(root.querySelector('.front-matter-body')).toBeNull();
    toggle?.click();
    await settle(20);
    expect(root.querySelectorAll('[data-front-matter-field]')).toHaveLength(4);
  });

  it('renders a newly inserted empty Front Matter block and allows adding the first field', async () => {
    const source = '# 无元数据文档\n\n正文。\n';
    const inserted = insertEmptyFrontMatter(source);
    expect(inserted.changed).toBe(true);
    const { crepe, root } = await createFrontMatterEditor(inserted.markdown);

    expect(crepe.getMarkdown()).toBe(inserted.markdown);
    expect(root.querySelector('.front-matter-card')).not.toBeNull();
    expect(root.querySelectorAll('[data-front-matter-field]')).toHaveLength(0);
    expect(root.querySelector('.front-matter-summary')?.textContent).toContain('0 个字段');

    root.querySelector<HTMLButtonElement>('[data-front-matter-add="true"]')?.click();
    await waitFor(() => root.querySelector('[data-front-matter-field]'));
    expect(crepe.getMarkdown()).toBe('---\nnew_field: ""\n---\n\n# 无元数据文档\n\n正文。\n');
    expect(root.querySelectorAll('[data-front-matter-field]')).toHaveLength(1);
  });

  it('keeps parsed Front Matter values consistent with raw YAML', async () => {
    const source = [
      '---',
      'title: "Quoted: Title"',
      'count: 3',
      'draft: true',
      'tags: [a, b]',
      '---',
      '',
      '# Heading',
    ].join('\n');
    const { crepe, root } = await createFrontMatterEditor(source);

    const parsed = crepe.editor.action((ctx) => ctx.get(parserCtx)(source));
    expect(parsed).not.toBeNull();
    expect(crepe.getMarkdown()).toBe(source);
    expect(getValueControl(root, 'title')).toHaveProperty('value', 'Quoted: Title');
    expect(getField(root, 'count').querySelector('[data-front-matter-type="number"]')).not.toBeNull();
    expect(getValueControl(root, 'tags')).toHaveProperty('value', 'a\nb');
  });

  it('preserves CRLF Front Matter bytes until edited and keeps sibling fields when edited', async () => {
    const source =
      '---\r\ntitle: CRLF 测试\r\ndraft: false\r\n---\r\n\r\n# CRLF 标题\r\n\r\n正文内容。\r\n';
    const { crepe, root } = await createFrontMatterEditor(source);

    expect(crepe.getMarkdown()).toBe(source);
    expect(getValueControl(root, 'title')).toHaveProperty('value', 'CRLF 测试');

    const titleInput = getValueControl(root, 'title') as HTMLInputElement;
    setNativeValue(titleInput, '新 CRLF 标题');
    blurElement(titleInput);
    await settle(30);

    const updated = crepe.getMarkdown();
    const region = parseFrontMatterRegion(updated);
    expect(region?.raw.replace(/\r\n/g, '\n')).toBe('title: 新 CRLF 标题\ndraft: false');
    expect(updated).toContain('# CRLF 标题\r\n');
    expect(updated).toContain('正文内容。\r\n');
    expect(getValueControl(root, 'draft')).toHaveProperty('value', 'false');

    await crepe.destroy();
    instances.splice(instances.indexOf(crepe), 1);
    const reloaded = await createFrontMatterEditor(updated);
    expect(reloaded.crepe.getMarkdown()).toBe(updated);
    expect(getValueControl(reloaded.root, 'title')).toHaveProperty('value', '新 CRLF 标题');
  });
});
