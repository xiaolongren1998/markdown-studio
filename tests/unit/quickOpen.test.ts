import { describe, expect, it } from 'vitest';
import {
  buildQuickOpenEntries,
  getDefaultQuickOpenEntries,
  getQuickOpenHighlights,
  searchQuickOpen,
  toQuickOpenRelativePath,
  type QuickOpenEntry,
} from '../../src/features/quickOpen/quickOpen';

function createEntries() {
  return buildQuickOpenEntries({
    workspaceRoot: 'D:\\notes',
    workspaceTree: [
      {
        name: 'docs',
        path: 'D:\\notes\\docs',
        isDir: true,
        children: [
          { name: '指南.md', path: 'D:\\notes\\docs\\指南.md', isDir: false },
          { name: 'API Guide.md', path: 'D:\\notes\\docs\\API Guide.md', isDir: false },
        ],
      },
      { name: 'README.md', path: 'D:\\notes\\README.md', isDir: false },
      { name: 'notes.md', path: 'D:\\notes\\notes.md', isDir: false },
    ],
    recentFiles: ['D:\\\\notes\\\\notes.md', 'D:/external/archive.md'],
    tabs: [
      { id: 'tab-1', filePath: 'D:\\notes\\docs\\指南.md', fileName: '指南.md' },
      { id: 'tab-2', filePath: 'D:\\notes\\README.md', fileName: 'README.md' },
      { id: 'tab-3', filePath: null },
    ],
    activeTabId: 'tab-2',
  });
}

describe('quick open entries', () => {
  it('merges workspace files, open tabs and recent files with normalized paths', () => {
    const { entries, workspaceTruncated } = createEntries();
    expect(workspaceTruncated).toBe(false);
    expect(entries).toHaveLength(5);

    const notes = entries.find((entry) => entry.fileName === 'notes.md');
    expect(notes).toMatchObject({
      path: 'D:/notes/notes.md',
      relativePath: 'notes.md',
      inWorkspace: true,
      isOpen: false,
      recentIndex: 0,
    });

    const guide = entries.find((entry) => entry.fileName === '指南.md');
    expect(guide).toMatchObject({
      path: 'D:/notes/docs/指南.md',
      relativePath: 'docs/指南.md',
      inWorkspace: true,
      isOpen: true,
      isActiveTab: false,
      tabOrder: 0,
    });

    const readme = entries.find((entry) => entry.fileName === 'README.md');
    expect(readme).toMatchObject({ isOpen: true, isActiveTab: true, tabOrder: 1 });

    const external = entries.find((entry) => entry.fileName === 'archive.md');
    expect(external).toMatchObject({
      inWorkspace: false,
      relativePath: 'D:/external/archive.md',
      recentIndex: 1,
    });
  });

  it('caps workspace scanning and reports truncation', () => {
    const { entries, workspaceTruncated } = buildQuickOpenEntries({
      workspaceRoot: 'D:/notes',
      workspaceTree: [
        { name: 'a.md', path: 'D:/notes/a.md', isDir: false },
        { name: 'b.md', path: 'D:/notes/b.md', isDir: false },
        { name: 'c.md', path: 'D:/notes/c.md', isDir: false },
      ],
      recentFiles: [],
      tabs: [],
      activeTabId: 'none',
      maxWorkspaceFiles: 2,
    });
    expect(workspaceTruncated).toBe(true);
    expect(entries.map((entry) => entry.fileName)).toEqual(['a.md', 'b.md']);
  });

  it('orders empty-query defaults as active tab, open tabs, then recent files', () => {
    const { entries } = createEntries();
    expect(getDefaultQuickOpenEntries(entries).map((entry) => entry.fileName)).toEqual([
      'README.md',
      '指南.md',
      'notes.md',
      'archive.md',
    ]);
  });

  it('keeps recent and open tab entries when there is no workspace', () => {
    const entries = buildQuickOpenEntries({
      workspaceRoot: '',
      workspaceTree: [],
      recentFiles: ['C:/outside/draft.md'],
      tabs: [{ id: 'tab-1', filePath: null }],
      activeTabId: 'tab-1',
    }).entries;
    expect(entries).toHaveLength(1);
    expect(getDefaultQuickOpenEntries(entries)[0]?.fileName).toBe('draft.md');
    expect(toQuickOpenRelativePath('C:\\outside\\draft.md', '')).toBe('C:/outside/draft.md');
  });
});

describe('quick open search', () => {
  it('ranks exact filename, prefix, filename substring, path match and fuzzy matches', () => {
    const entries: QuickOpenEntry[] = [
      {
        path: '/w/guide.md',
        fileName: 'guide.md',
        relativePath: 'guide.md',
        inWorkspace: true,
        isOpen: false,
        isActiveTab: false,
        recentIndex: null,
        tabOrder: null,
      },
      {
        path: '/w/guide-extra.md',
        fileName: 'guide-extra.md',
        relativePath: 'guide-extra.md',
        inWorkspace: true,
        isOpen: false,
        isActiveTab: false,
        recentIndex: null,
        tabOrder: null,
      },
      {
        path: '/w/my-guide.md',
        fileName: 'my-guide.md',
        relativePath: 'my-guide.md',
        inWorkspace: true,
        isOpen: false,
        isActiveTab: false,
        recentIndex: null,
        tabOrder: null,
      },
      {
        path: '/w/guide/notes.md',
        fileName: 'notes.md',
        relativePath: 'guide/notes.md',
        inWorkspace: true,
        isOpen: false,
        isActiveTab: false,
        recentIndex: null,
        tabOrder: null,
      },
      {
        path: '/w/g-u-i-d-e.md',
        fileName: 'g-u-i-d-e.md',
        relativePath: 'g-u-i-d-e.md',
        inWorkspace: true,
        isOpen: false,
        isActiveTab: false,
        recentIndex: null,
        tabOrder: null,
      },
    ];

    const result = searchQuickOpen(entries, 'guide');
    expect(result.results.map((entry) => entry.fileName)).toEqual([
      'guide.md',
      'guide-extra.md',
      'my-guide.md',
      'notes.md',
      'g-u-i-d-e.md',
    ]);
    expect(result.totalMatches).toBe(5);
    expect(result.truncated).toBe(false);
  });

  it('matches Chinese names, ignores case and normalizes backslashes in queries', () => {
    const { entries } = createEntries();
    expect(searchQuickOpen(entries, '指南').results[0]?.relativePath).toBe('docs/指南.md');
    expect(searchQuickOpen(entries, 'api guide').results[0]?.fileName).toBe('API Guide.md');
    expect(searchQuickOpen(entries, 'docs\\api').results[0]?.fileName).toBe('API Guide.md');
  });

  it('uses recency and active state as deterministic tie breakers', () => {
    const entries = buildQuickOpenEntries({
      workspaceRoot: 'D:/w',
      workspaceTree: [],
      recentFiles: ['D:/w/old.md', 'D:/w/new.md'],
      tabs: [{ id: 'tab-new', filePath: 'D:/w/new.md' }],
      activeTabId: 'tab-new',
    }).entries;
    expect(searchQuickOpen(entries, '.md').results.map((entry) => entry.fileName)).toEqual([
      'new.md',
      'old.md',
    ]);
  });

  it('reports truncation when matches exceed the result limit', () => {
    const { entries } = createEntries();
    const result = searchQuickOpen(entries, 'md', 2);
    expect(result.results).toHaveLength(2);
    expect(result.totalMatches).toBeGreaterThan(2);
    expect(result.truncated).toBe(true);
  });

  it('returns an empty result when nothing matches', () => {
    const { entries } = createEntries();
    const result = searchQuickOpen(entries, '不存在');
    expect(result.results).toEqual([]);
    expect(result.totalMatches).toBe(0);
    expect(result.truncated).toBe(false);
  });
});

describe('quick open highlights', () => {
  it('highlights substring occurrences case-insensitively', () => {
    expect(getQuickOpenHighlights('API Guide.md', 'api')).toEqual([
      { text: 'API', matched: true },
      { text: ' Guide.md', matched: false },
    ]);
    expect(getQuickOpenHighlights('指南.md', '指南')).toEqual([
      { text: '指南', matched: true },
      { text: '.md', matched: false },
    ]);
  });

  it('highlights fuzzy subsequence characters when no substring matches', () => {
    expect(getQuickOpenHighlights('docs/API Guide.md', 'agi')).toEqual([
      { text: 'docs/', matched: false },
      { text: 'A', matched: true },
      { text: 'PI ', matched: false },
      { text: 'G', matched: true },
      { text: 'u', matched: false },
      { text: 'i', matched: true },
      { text: 'de.md', matched: false },
    ]);
  });

  it('returns a single unmatched segment for empty queries or unmatched text', () => {
    expect(getQuickOpenHighlights('README.md', '')).toEqual([
      { text: 'README.md', matched: false },
    ]);
    expect(getQuickOpenHighlights('README.md', 'zzz')).toEqual([
      { text: 'README.md', matched: false },
    ]);
  });
});
