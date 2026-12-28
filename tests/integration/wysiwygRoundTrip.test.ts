// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { analyzeModeSwitchPreview } from '../../src/features/editor/modeSwitchPreview';
import {
  clearWysiwygRoundTripCache,
  computeWysiwygTargetMarkdown,
} from '../../src/features/editor/wysiwygRoundTrip';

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

beforeEach(() => {
  installBrowserStubs();
  clearWysiwygRoundTripCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('WYSIWYG mode switch round trip', () => {
  it('commits canonical Markdown with no preview dialog', async () => {
    const source = readFileSync(resolve(FIXTURES_DIR, 'basic.md'), 'utf8');
    const result = await computeWysiwygTargetMarkdown(source);

    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    const preview = analyzeModeSwitchPreview(source, result.markdown);
    expect(preview.changed).toBe(false);
    expect(preview.items).toEqual([]);
  });

  it('does not warn for structured Front Matter but still flags raw HTML as high-risk', async () => {
    const frontMatterSource = readFileSync(resolve(FIXTURES_DIR, 'frontmatter.md'), 'utf8');
    const frontMatterResult = await computeWysiwygTargetMarkdown(frontMatterSource);
    expect(frontMatterResult.status).toBe('ok');
    if (frontMatterResult.status === 'ok') {
      expect(frontMatterResult.markdown).toBe(frontMatterSource);
      const preview = analyzeModeSwitchPreview(frontMatterSource, frontMatterResult.markdown);
      expect(preview.changed).toBe(false);
      expect(preview.items).toEqual([]);
    }

    const htmlSource = readFileSync(resolve(FIXTURES_DIR, 'html.md'), 'utf8');
    const htmlResult = await computeWysiwygTargetMarkdown(htmlSource);
    expect(htmlResult.status).toBe('ok');
    if (htmlResult.status === 'ok') {
      const preview = analyzeModeSwitchPreview(htmlSource, htmlResult.markdown);
      expect(preview.changed).toBe(true);
      expect(preview.items.some((item) => item.code.startsWith('html'))).toBe(true);
      expect(preview.summary.highRiskCount).toBeGreaterThanOrEqual(1);
    }
  });

  it('warns for complex or invalid YAML Front Matter without rewriting its bytes', async () => {
    const complexSource = readFileSync(resolve(FIXTURES_DIR, 'frontmatter-multiline.md'), 'utf8');
    const complexResult = await computeWysiwygTargetMarkdown(complexSource);
    expect(complexResult.status).toBe('ok');
    if (complexResult.status === 'ok') {
      expect(complexResult.markdown).toBe(complexSource);
      const preview = analyzeModeSwitchPreview(complexSource, complexResult.markdown);
      expect(preview.changed).toBe(true);
      const item = preview.items.find((entry) => entry.code === 'frontmatter-risk');
      expect(item).toMatchObject({ risk: 'low', category: 'structure', line: 1 });
      expect(item?.detail).toContain('多行字符串');
    }

    const invalidSource = readFileSync(resolve(FIXTURES_DIR, 'frontmatter-invalid.md'), 'utf8');
    const invalidResult = await computeWysiwygTargetMarkdown(invalidSource);
    expect(invalidResult.status).toBe('ok');
    if (invalidResult.status === 'ok') {
      expect(invalidResult.markdown).toBe(invalidSource);
      const preview = analyzeModeSwitchPreview(invalidSource, invalidResult.markdown);
      expect(
        preview.items.some(
          (entry) => entry.code === 'frontmatter-risk' && entry.risk === 'high',
        ),
      ).toBe(true);
    }
  });

  it('round-trips extension syntax fixtures with the extensions enabled', async () => {
    const extensions = {
      highlight: true,
      superscript: true,
      subscript: true,
      definitionList: true,
    };
    for (const fixture of [
      'extension-highlight.md',
      'extension-super-sub.md',
      'extension-deflist.md',
      'extension-mixed.md',
    ]) {
      const source = readFileSync(resolve(FIXTURES_DIR, fixture), 'utf8');
      const result = await computeWysiwygTargetMarkdown(source, { extensions });
      expect(result.status, fixture).toBe('ok');
      if (result.status !== 'ok') continue;
      expect(result.markdown, fixture).toBe(source);
      const preview = analyzeModeSwitchPreview(source, result.markdown, extensions);
      expect(preview.changed, fixture).toBe(false);
      expect(preview.items, fixture).toEqual([]);
    }
  });

  it('round-trips GFM footnotes without preview warnings', async () => {
    for (const fixture of [
      'footnote-simple.md',
      'footnote-multi.md',
      'footnote-paragraphs.md',
      'footnote-chinese.md',
      'footnote-missing.md',
    ]) {
      const source = readFileSync(resolve(FIXTURES_DIR, fixture), 'utf8');
      const result = await computeWysiwygTargetMarkdown(source);
      expect(result.status, fixture).toBe('ok');
      if (result.status !== 'ok') continue;
      expect(result.markdown, fixture).toBe(source);
      const preview = analyzeModeSwitchPreview(source, result.markdown);
      expect(preview.changed, fixture).toBe(false);
      expect(preview.items, fixture).toEqual([]);
    }
  });

  it('flags non-canonical list markers as low-risk formatting differences', async () => {
    const source = '* 项目一\n* 项目二';
    const result = await computeWysiwygTargetMarkdown(source);
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;

    const preview = analyzeModeSwitchPreview(source, result.markdown);
    expect(preview.changed).toBe(true);
    expect(preview.formattingOnly).toBe(true);
    expect(preview.summary.highRiskCount).toBe(0);
    expect(preview.items.some((item) => item.category === 'format' && item.risk === 'low')).toBe(true);
  });

  it('reports risks for the complex fixture without altering its content', async () => {
    const source = readFileSync(resolve(FIXTURES_DIR, 'complex-document.md'), 'utf8');
    const result = await computeWysiwygTargetMarkdown(source);
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;

    const preview = analyzeModeSwitchPreview(source, result.markdown);
    expect(preview.changed).toBe(true);
    expect(preview.summary.highRiskCount).toBeGreaterThanOrEqual(1);
    expect(result.markdown).toContain('Markdown Studio 技术验证样本');
  });

  it('skips large documents and respects cancellation', async () => {
    const skipped = await computeWysiwygTargetMarkdown('# 大文档', { maxChars: 2 });
    expect(skipped).toEqual({ status: 'skipped', reason: 'too-large' });

    const controller = new AbortController();
    controller.abort();
    const cancelled = await computeWysiwygTargetMarkdown('# 文档', {
      signal: controller.signal,
    });
    expect(cancelled).toEqual({ status: 'cancelled' });
  });

  it('caches the round-trip result for identical source', async () => {
    const source = '* 缓存测试';
    const first = await computeWysiwygTargetMarkdown(source);
    expect(first.status).toBe('ok');
    const second = await computeWysiwygTargetMarkdown(source);
    expect(second).toEqual(first);
  });
});
