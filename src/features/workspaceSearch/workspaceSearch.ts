import { findMatches } from '../../core/markdown/search';
import type {
  WorkspaceContentMatch,
  WorkspaceContentSearchScope,
} from '../../services/file-service/fileService';

export type WorkspaceSearchSort = 'path' | 'modified' | 'relevance';

export interface WorkspaceSearchGroup {
  filePath: string;
  fileName: string;
  relativeDirectory: string;
  fileModified: number;
  matches: WorkspaceContentMatch[];
  lineCount: number;
  matchCount: number;
}

export interface WorkspaceSearchHighlightSegment {
  text: string;
  matched: boolean;
}

export interface WorkspaceSearchGroupRow {
  group: WorkspaceSearchGroup;
  collapsed: boolean;
  visibleMatches: WorkspaceContentMatch[];
  hiddenMatchCount: number;
}

export interface WorkspaceSearchRenderPlan {
  rows: WorkspaceSearchGroupRow[];
  visibleMatches: WorkspaceContentMatch[];
  totalMatches: number;
  hiddenMatches: number;
  hasMore: boolean;
}

export interface WorkspaceSearchHistoryStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export const WORKSPACE_SEARCH_HISTORY_LIMIT = 10;
export const WORKSPACE_SEARCH_HISTORY_STORAGE_KEY = 'markdown-studio.workspace-search-history';
export const WORKSPACE_SEARCH_PAGE_SIZE = 100;

function normalizeSeparators(value: string): string {
  return value.replace(/\\/g, '/');
}

export function getWorkspaceSearchMatchCount(match: WorkspaceContentMatch): number {
  return Math.max(1, match.matchCount ?? 1);
}

export function getWorkspaceRelativeDirectory(filePath: string, rootPath: string): string {
  if (!rootPath) return '';
  const normalizedFile = normalizeSeparators(filePath).replace(/\/+$/, '');
  const normalizedRoot = normalizeSeparators(rootPath).replace(/\/+$/, '');
  const fileLower = normalizedFile.toLowerCase();
  const rootLower = normalizedRoot.toLowerCase();
  const prefix = `${rootLower}/`;
  if (!fileLower.startsWith(prefix)) return '';
  const relative = normalizedFile.slice(normalizedRoot.length + 1);
  const lastSlash = relative.lastIndexOf('/');
  return lastSlash > 0 ? relative.slice(0, lastSlash) : '';
}

export function getWorkspaceParentDirectory(filePath: string | null): string | null {
  if (!filePath) return null;
  const normalized = normalizeSeparators(filePath);
  const lastSlash = normalized.lastIndexOf('/');
  if (lastSlash <= 0) return null;
  return filePath.slice(0, Math.max(lastSlash, 0));
}

/**
 * Resolves the target path sent to the backend for a search scope. The
 * workspace scope needs no target, the folder scope searches the active file's
 * folder (falling back to the workspace root), and the current-file scope
 * searches only the active document.
 */
export function resolveWorkspaceSearchTarget(
  scope: WorkspaceContentSearchScope,
  workspacePath: string,
  activeFilePath: string | null,
): string | null {
  if (scope === 'currentFile') return activeFilePath || null;
  if (scope === 'folder') {
    return getWorkspaceParentDirectory(activeFilePath) || workspacePath || null;
  }
  return null;
}

export function groupWorkspaceSearchMatches(
  matches: WorkspaceContentMatch[],
  sort: WorkspaceSearchSort = 'path',
  rootPath = '',
): WorkspaceSearchGroup[] {
  const groupsByPath = new Map<string, WorkspaceSearchGroup>();
  for (const match of matches) {
    const existing = groupsByPath.get(match.filePath);
    if (existing) {
      existing.matches.push(match);
      existing.lineCount += 1;
      existing.matchCount += getWorkspaceSearchMatchCount(match);
      existing.fileModified = Math.max(existing.fileModified, match.fileModified ?? 0);
      continue;
    }
    groupsByPath.set(match.filePath, {
      filePath: match.filePath,
      fileName: match.fileName,
      relativeDirectory: getWorkspaceRelativeDirectory(match.filePath, rootPath),
      fileModified: match.fileModified ?? 0,
      matches: [match],
      lineCount: 1,
      matchCount: getWorkspaceSearchMatchCount(match),
    });
  }

  const groups = Array.from(groupsByPath.values());
  for (const group of groups) {
    group.matches.sort((left, right) => left.lineNumber - right.lineNumber);
  }

  const comparePath = (left: WorkspaceSearchGroup, right: WorkspaceSearchGroup) =>
    normalizeSeparators(left.filePath)
      .toLocaleLowerCase()
      .localeCompare(normalizeSeparators(right.filePath).toLocaleLowerCase());

  groups.sort((left, right) => {
    if (sort === 'modified') {
      return right.fileModified - left.fileModified || comparePath(left, right);
    }
    if (sort === 'relevance') {
      return (
        right.matchCount - left.matchCount ||
        right.lineCount - left.lineCount ||
        comparePath(left, right)
      );
    }
    return comparePath(left, right);
  });
  return groups;
}

export function countWorkspaceSearchResults(groups: WorkspaceSearchGroup[]): {
  fileCount: number;
  lineCount: number;
  matchCount: number;
} {
  let lineCount = 0;
  let matchCount = 0;
  for (const group of groups) {
    lineCount += group.lineCount;
    matchCount += group.matchCount;
  }
  return { fileCount: groups.length, lineCount, matchCount };
}

export function buildWorkspaceSearchRenderPlan(
  groups: WorkspaceSearchGroup[],
  collapsedPaths: ReadonlySet<string>,
  limit = WORKSPACE_SEARCH_PAGE_SIZE,
): WorkspaceSearchRenderPlan {
  const safeLimit = Math.max(0, limit);
  let remaining = safeLimit;
  let totalMatches = 0;
  const rows: WorkspaceSearchGroupRow[] = [];
  const visibleMatches: WorkspaceContentMatch[] = [];

  for (const group of groups) {
    totalMatches += group.matches.length;
    const collapsed = collapsedPaths.has(group.filePath);
    if (collapsed) {
      rows.push({
        group,
        collapsed: true,
        visibleMatches: [],
        hiddenMatchCount: group.matches.length,
      });
      continue;
    }
    const take = Math.min(remaining, group.matches.length);
    const shown = group.matches.slice(0, take);
    remaining -= take;
    visibleMatches.push(...shown);
    rows.push({
      group,
      collapsed: false,
      visibleMatches: shown,
      hiddenMatchCount: group.matches.length - shown.length,
    });
  }

  return {
    rows,
    visibleMatches,
    totalMatches,
    hiddenMatches: totalMatches - visibleMatches.length,
    hasMore: rows.some((row) => !row.collapsed && row.hiddenMatchCount > 0),
  };
}

export interface WorkspaceSearchTextSegment {
  text: string;
  matched: boolean;
}

export function highlightWorkspaceSearchText(
  text: string,
  query: string,
  caseSensitive = false,
  wholeWord = false,
): WorkspaceSearchTextSegment[] {
  if (!text) return [];
  const trimmedQuery = query.trim();
  if (!trimmedQuery) return [{ text, matched: false }];
  const ranges = findMatches(text, trimmedQuery, caseSensitive, wholeWord);
  if (ranges.length === 0) return [{ text, matched: false }];

  const segments: WorkspaceSearchTextSegment[] = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.from > cursor) {
      segments.push({ text: text.slice(cursor, range.from), matched: false });
    }
    segments.push({ text: text.slice(range.from, range.to), matched: true });
    cursor = range.to;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), matched: false });
  }
  return segments;
}

export function getDefaultWorkspaceSearchStorage(): WorkspaceSearchHistoryStorage | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function parseWorkspaceSearchHistory(
  raw: string | null,
  limit = WORKSPACE_SEARCH_HISTORY_LIMIT,
): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const history: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!trimmed) continue;
      const key = trimmed.toLocaleLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      history.push(trimmed);
      if (history.length >= limit) break;
    }
    return history;
  } catch {
    return [];
  }
}

export function recordWorkspaceSearchQuery(
  history: string[],
  query: string,
  limit = WORKSPACE_SEARCH_HISTORY_LIMIT,
): string[] {
  const trimmed = query.trim();
  if (!trimmed) return history;
  const key = trimmed.toLocaleLowerCase();
  const withoutExisting = history.filter((item) => item.trim().toLocaleLowerCase() !== key);
  const next = [trimmed, ...withoutExisting].slice(0, Math.max(1, limit));
  if (
    next.length === history.length &&
    next.every((item, index) => item === history[index])
  ) {
    return history;
  }
  return next;
}

export function loadWorkspaceSearchHistory(
  storage: WorkspaceSearchHistoryStorage | null = getDefaultWorkspaceSearchStorage(),
  limit = WORKSPACE_SEARCH_HISTORY_LIMIT,
): string[] {
  if (!storage) return [];
  try {
    return parseWorkspaceSearchHistory(
      storage.getItem(WORKSPACE_SEARCH_HISTORY_STORAGE_KEY),
      limit,
    );
  } catch {
    return [];
  }
}

export function saveWorkspaceSearchHistory(
  history: string[],
  storage: WorkspaceSearchHistoryStorage | null = getDefaultWorkspaceSearchStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(WORKSPACE_SEARCH_HISTORY_STORAGE_KEY, JSON.stringify(history));
  } catch {
    // Session storage may be unavailable (private mode / quota); history stays in memory.
  }
}

export function clearWorkspaceSearchHistory(
  storage: WorkspaceSearchHistoryStorage | null = getDefaultWorkspaceSearchStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(WORKSPACE_SEARCH_HISTORY_STORAGE_KEY);
  } catch {
    // Ignore storage failures; the component clears its in-memory list too.
  }
}
