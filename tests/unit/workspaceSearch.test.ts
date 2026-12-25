import { describe, expect, it } from 'vitest';
import {
  buildWorkspaceSearchRenderPlan,
  clearWorkspaceSearchHistory,
  countWorkspaceSearchResults,
  getWorkspaceParentDirectory,
  getWorkspaceRelativeDirectory,
  groupWorkspaceSearchMatches,
  highlightWorkspaceSearchText,
  loadWorkspaceSearchHistory,
  parseWorkspaceSearchHistory,
  recordWorkspaceSearchQuery,
  resolveWorkspaceSearchTarget,
  saveWorkspaceSearchHistory,
  WORKSPACE_SEARCH_HISTORY_STORAGE_KEY,
  type WorkspaceSearchHistoryStorage,
} from '../../src/features/workspaceSearch/workspaceSearch';
import type { WorkspaceContentMatch } from '../../src/services/file-service/fileService';

function match(overrides: Partial<WorkspaceContentMatch> = {}): WorkspaceContentMatch {
  return {
    filePath: 'C:\\ws\\docs\\guide.md',
    fileName: 'guide.md',
    lineNumber: 1,
    linePreview: 'needle',
    contextBefore: '',
    contextAfter: '',
    matchCount: 1,
    fileModified: 100,
    ...overrides,
  };
}

function memoryStorage(): WorkspaceSearchHistoryStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

describe('workspaceSearch grouping and sorting', () => {
  it('groups matches per file with counts and relative directories', () => {
    const matches = [
      match({ lineNumber: 12, matchCount: 2 }),
      match({ lineNumber: 3, matchCount: 1 }),
      match({ filePath: 'C:\\ws\\notes.md', fileName: 'notes.md', lineNumber: 1, matchCount: 4, fileModified: 300 }),
    ];
    const groups = groupWorkspaceSearchMatches(matches, 'path', 'C:\\ws');
    expect(groups.map((group) => group.fileName)).toEqual(['guide.md', 'notes.md']);
    const guide = groups[0];
    expect(guide.matches.map((item) => item.lineNumber)).toEqual([3, 12]);
    expect(guide.lineCount).toBe(2);
    expect(guide.matchCount).toBe(3);
    expect(guide.relativeDirectory).toBe('docs');
    expect(groups[1].relativeDirectory).toBe('');
    expect(countWorkspaceSearchResults(groups)).toEqual({
      fileCount: 2,
      lineCount: 3,
      matchCount: 7,
    });
  });

  it('sorts groups by path, modification time and relevance', () => {
    const matches = [
      match({ filePath: 'C:\\ws\\a.md', fileName: 'a.md', lineNumber: 1, matchCount: 5, fileModified: 100 }),
      match({ filePath: 'C:\\ws\\b.md', fileName: 'b.md', lineNumber: 1, matchCount: 1, fileModified: 300 }),
      match({ filePath: 'C:\\ws\\c.md', fileName: 'c.md', lineNumber: 1, matchCount: 2, fileModified: 200 }),
    ];
    expect(groupWorkspaceSearchMatches(matches, 'path').map((g) => g.fileName)).toEqual([
      'a.md',
      'b.md',
      'c.md',
    ]);
    expect(groupWorkspaceSearchMatches(matches, 'modified').map((g) => g.fileName)).toEqual([
      'b.md',
      'c.md',
      'a.md',
    ]);
    expect(groupWorkspaceSearchMatches(matches, 'relevance').map((g) => g.fileName)).toEqual([
      'a.md',
      'c.md',
      'b.md',
    ]);
  });

  it('derives relative directories and parent directories across separators', () => {
    expect(getWorkspaceRelativeDirectory('C:\\ws\\docs\\guide.md', 'C:\\ws')).toBe('docs');
    expect(getWorkspaceRelativeDirectory('C:/ws/a/b/c.md', 'C:\\ws')).toBe('a/b');
    expect(getWorkspaceRelativeDirectory('D:\\other\\c.md', 'C:\\ws')).toBe('');
    expect(getWorkspaceParentDirectory('C:\\ws\\docs\\guide.md')).toBe('C:\\ws\\docs');
    expect(getWorkspaceParentDirectory(null)).toBeNull();
  });

  it('builds render plans with collapsing and pagination limits', () => {
    const matches = [
      match({ lineNumber: 1 }),
      match({ lineNumber: 2 }),
      match({ lineNumber: 3 }),
      match({ filePath: 'C:\\ws\\notes.md', fileName: 'notes.md', lineNumber: 1 }),
      match({ filePath: 'C:\\ws\\notes.md', fileName: 'notes.md', lineNumber: 2 }),
    ];
    const groups = groupWorkspaceSearchMatches(matches, 'path');
    const paged = buildWorkspaceSearchRenderPlan(groups, new Set(), 4);
    expect(paged.visibleMatches).toHaveLength(4);
    expect(paged.totalMatches).toBe(5);
    expect(paged.hiddenMatches).toBe(1);
    expect(paged.hasMore).toBe(true);
    expect(paged.rows.map((row) => row.visibleMatches.length)).toEqual([3, 1]);
    expect(paged.rows[1].hiddenMatchCount).toBe(1);

    const collapsed = buildWorkspaceSearchRenderPlan(groups, new Set(['C:\\ws\\docs\\guide.md']), 4);
    expect(collapsed.rows[0].collapsed).toBe(true);
    expect(collapsed.visibleMatches).toHaveLength(2);
    expect(collapsed.hasMore).toBe(false);
  });
});

describe('workspaceSearch highlighting', () => {
  it('splits preview text into matched and unmatched segments', () => {
    expect(highlightWorkspaceSearchText('Needle and needle', 'needle')).toEqual([
      { text: 'Needle', matched: true },
      { text: ' and ', matched: false },
      { text: 'needle', matched: true },
    ]);
    expect(highlightWorkspaceSearchText('Needle', 'needle', true)).toEqual([
      { text: 'Needle', matched: false },
    ]);
    expect(highlightWorkspaceSearchText('needles needle', 'needle', false, true)).toEqual([
      { text: 'needles ', matched: false },
      { text: 'needle', matched: true },
    ]);
    expect(highlightWorkspaceSearchText('中文关键词测试', '关键词')).toEqual([
      { text: '中文', matched: false },
      { text: '关键词', matched: true },
      { text: '测试', matched: false },
    ]);
    expect(highlightWorkspaceSearchText('', 'needle')).toEqual([]);
    expect(highlightWorkspaceSearchText('plain', '  ')).toEqual([{ text: 'plain', matched: false }]);
  });
});

describe('workspaceSearch scope targets', () => {
  it('resolves workspace, folder and current-file targets', () => {
    expect(resolveWorkspaceSearchTarget('workspace', 'C:\\ws', 'C:\\ws\\docs\\a.md')).toBeNull();
    expect(resolveWorkspaceSearchTarget('folder', 'C:\\ws', 'C:\\ws\\docs\\a.md')).toBe('C:\\ws\\docs');
    expect(resolveWorkspaceSearchTarget('folder', 'C:\\ws', null)).toBe('C:\\ws');
    expect(resolveWorkspaceSearchTarget('currentFile', 'C:\\ws', 'C:\\ws\\docs\\a.md')).toBe('C:\\ws\\docs\\a.md');
    expect(resolveWorkspaceSearchTarget('currentFile', 'C:\\ws', null)).toBeNull();
  });
});

describe('workspaceSearch history', () => {
  it('deduplicates, limits and keeps the latest query first', () => {
    let history: string[] = [];
    history = recordWorkspaceSearchQuery(history, 'needle');
    history = recordWorkspaceSearchQuery(history, '中文');
    expect(recordWorkspaceSearchQuery(history, '中文')).toBe(history);
    history = recordWorkspaceSearchQuery(history, 'Needle');
    expect(history).toEqual(['Needle', '中文']);
    history = recordWorkspaceSearchQuery(history, '   ');
    expect(history).toEqual(['Needle', '中文']);

    let limited: string[] = [];
    for (let index = 0; index < 15; index += 1) {
      limited = recordWorkspaceSearchQuery(limited, `query-${index}`);
    }
    expect(limited).toHaveLength(10);
    expect(limited[0]).toBe('query-14');
    expect(limited[9]).toBe('query-5');
  });

  it('parses, loads, saves and clears session storage safely', () => {
    expect(parseWorkspaceSearchHistory(null)).toEqual([]);
    expect(parseWorkspaceSearchHistory('not json')).toEqual([]);
    expect(parseWorkspaceSearchHistory(JSON.stringify({ a: 1 }))).toEqual([]);
    expect(
      parseWorkspaceSearchHistory(JSON.stringify([' needle ', '', 'NEEDLE', 42, '中文'])),
    ).toEqual(['needle', '中文']);

    const storage = memoryStorage();
    saveWorkspaceSearchHistory(['needle', '中文'], storage);
    expect(storage.getItem(WORKSPACE_SEARCH_HISTORY_STORAGE_KEY)).toBe('["needle","中文"]');
    expect(loadWorkspaceSearchHistory(storage)).toEqual(['needle', '中文']);
    clearWorkspaceSearchHistory(storage);
    expect(loadWorkspaceSearchHistory(storage)).toEqual([]);
    expect(loadWorkspaceSearchHistory(null)).toEqual([]);
    saveWorkspaceSearchHistory(['x'], null);
    clearWorkspaceSearchHistory(null);
  });
});
