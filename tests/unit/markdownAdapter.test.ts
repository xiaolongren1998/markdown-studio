import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { markdownAdapter } from '../../src/core/markdown/adapter';

const FIXTURES_DIR = resolve(__dirname, '../fixtures');

function listFixtureFiles(directory: string, prefix = ''): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolutePath = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      return listFixtureFiles(absolutePath, relativePath);
    }
    return entry.isFile() && entry.name.endsWith('.md') ? [relativePath] : [];
  });
}

function loadFixture(name: string): string {
  return readFileSync(resolve(FIXTURES_DIR, name), 'utf-8');
}

function stripPositions(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripPositions);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      if (key === 'position') continue;
      out[key] = stripPositions(val);
    }
    return out;
  }
  return value;
}

describe('RemarkMarkdownAdapter', () => {
  const fixtureFiles = listFixtureFiles(FIXTURES_DIR);

  it.each(fixtureFiles)('retains semantic AST when original Markdown is preserved for %s', async (file) => {
    const raw = loadFixture(file);
    const validation = markdownAdapter.validate(raw);
    expect(validation.valid).toBe(true);

    const doc1 = await markdownAdapter.parse(raw);
    const serialized = await markdownAdapter.serialize(doc1);
    const doc2 = await markdownAdapter.parse(serialized);

    expect(serialized).toBe(raw.replace(/\r\n/g, '\n'));
    expect(stripPositions(doc2.ast)).toEqual(stripPositions(doc1.ast));
  });

  it('normalizes CRLF line endings without altering semantic structure', async () => {
    const basic = loadFixture('basic.md').replace(/\n/g, '\r\n');
    const doc = await markdownAdapter.parse(basic);
    const out = await markdownAdapter.serialize(doc);

    expect(out).not.toContain('\r\n');
    expect(out).toContain('# 一级标题');
  });

  it('detects frontmatter, math, and raw HTML in complex document without dropping them', async () => {
    const complex = loadFixture('complex-document.md');
    const validation = markdownAdapter.validate(complex);

    expect(validation.valid).toBe(true);
    expect(validation.specialNodes).toContain('yaml');
    expect(validation.specialNodes).toContain('math');
    expect(validation.specialNodes).toContain('html');
    expect(validation.warnings.length).toBeGreaterThanOrEqual(2);

    const doc = await markdownAdapter.parse(complex);
    const out = await markdownAdapter.serialize(doc);
    expect(out).toContain('title: Phase 0 综合验证文档');
    expect(out).toContain('$E = mc^2$');
    expect(out).toContain('<details>');
    expect(out).toContain('```mermaid');
  });
});
