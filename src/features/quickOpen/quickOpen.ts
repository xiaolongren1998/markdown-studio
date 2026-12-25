export interface QuickOpenWorkspaceNode {
  name: string;
  path: string;
  isDir: boolean;
  children?: QuickOpenWorkspaceNode[];
}

export interface QuickOpenTabLike {
  id: string;
  filePath: string | null;
  fileName?: string;
}

export interface QuickOpenEntry {
  path: string;
  fileName: string;
  relativePath: string;
  inWorkspace: boolean;
  isOpen: boolean;
  isActiveTab: boolean;
  recentIndex: number | null;
  tabOrder: number | null;
}

export interface BuildQuickOpenEntriesInput {
  workspaceTree: QuickOpenWorkspaceNode[];
  workspaceRoot: string;
  recentFiles: string[];
  tabs: QuickOpenTabLike[];
  activeTabId: string;
  maxWorkspaceFiles?: number;
}

export interface BuildQuickOpenEntriesResult {
  entries: QuickOpenEntry[];
  workspaceTruncated: boolean;
}

export interface QuickOpenSearchResult {
  results: QuickOpenEntry[];
  totalMatches: number;
  truncated: boolean;
}

export interface QuickOpenHighlightSegment {
  text: string;
  matched: boolean;
}

export const QUICK_OPEN_MAX_WORKSPACE_FILES = 5000;
export const QUICK_OPEN_RESULT_LIMIT = 200;

export function normalizeQuickOpenPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+/g, '/');
}

function quickOpenPathKey(path: string): string {
  return normalizeQuickOpenPath(path).toLocaleLowerCase();
}

function baseNameOf(path: string): string {
  const normalized = normalizeQuickOpenPath(path).replace(/\/+$/, '');
  const parts = normalized.split('/');
  return parts[parts.length - 1] || normalized || path;
}

export function toQuickOpenRelativePath(filePath: string, workspaceRoot: string): string {
  const normalizedFile = normalizeQuickOpenPath(filePath);
  const normalizedRoot = normalizeQuickOpenPath(workspaceRoot).replace(/\/+$/, '');
  if (!normalizedRoot) return normalizedFile;
  const lowerFile = normalizedFile.toLocaleLowerCase();
  const lowerRoot = normalizedRoot.toLocaleLowerCase();
  if (lowerFile === lowerRoot) return baseNameOf(normalizedFile);
  if (lowerFile.startsWith(`${lowerRoot}/`)) {
    return normalizedFile.slice(normalizedRoot.length + 1);
  }
  return normalizedFile;
}

function collectWorkspaceFiles(
  nodes: QuickOpenWorkspaceNode[],
  limit: number,
): { files: Array<{ path: string; name: string }>; truncated: boolean } {
  const files: Array<{ path: string; name: string }> = [];
  let truncated = false;
  const visit = (entries: QuickOpenWorkspaceNode[]) => {
    for (const node of entries) {
      if (truncated) return;
      if (node.isDir) {
        visit(node.children ?? []);
      } else if (files.length >= limit) {
        truncated = true;
        return;
      } else {
        files.push({ path: node.path, name: node.name || baseNameOf(node.path) });
      }
    }
  };
  visit(nodes);
  return { files, truncated };
}

export function buildQuickOpenEntries(
  input: BuildQuickOpenEntriesInput,
): BuildQuickOpenEntriesResult {
  const limit = Math.max(1, input.maxWorkspaceFiles ?? QUICK_OPEN_MAX_WORKSPACE_FILES);
  const { files, truncated } = collectWorkspaceFiles(input.workspaceTree ?? [], limit);
  const entries = new Map<string, QuickOpenEntry>();

  const ensureEntry = (path: string, nameOverride?: string): QuickOpenEntry => {
    const key = quickOpenPathKey(path);
    let entry = entries.get(key);
    if (!entry) {
      const displayPath = normalizeQuickOpenPath(path);
      entry = {
        path: displayPath,
        fileName: nameOverride?.trim() || baseNameOf(displayPath),
        relativePath: toQuickOpenRelativePath(displayPath, input.workspaceRoot),
        inWorkspace: false,
        isOpen: false,
        isActiveTab: false,
        recentIndex: null,
        tabOrder: null,
      };
      entries.set(key, entry);
    }
    return entry;
  };

  for (const file of files) {
    const entry = ensureEntry(file.path, file.name);
    entry.inWorkspace = true;
    entry.relativePath = toQuickOpenRelativePath(file.path, input.workspaceRoot);
  }

  input.tabs.forEach((tab, index) => {
    if (!tab.filePath) return;
    const entry = ensureEntry(tab.filePath, tab.fileName);
    entry.isOpen = true;
    entry.isActiveTab = tab.id === input.activeTabId;
    entry.tabOrder = index;
  });

  input.recentFiles.forEach((recentPath, index) => {
    if (!recentPath) return;
    const entry = ensureEntry(recentPath);
    if (entry.recentIndex === null) entry.recentIndex = index;
  });

  return { entries: Array.from(entries.values()), workspaceTruncated: truncated };
}

export function getDefaultQuickOpenEntries(entries: QuickOpenEntry[]): QuickOpenEntry[] {
  const result: QuickOpenEntry[] = [];
  const seen = new Set<string>();
  const add = (entry: QuickOpenEntry) => {
    const key = quickOpenPathKey(entry.path);
    if (seen.has(key)) return;
    seen.add(key);
    result.push(entry);
  };

  const active = entries.find((entry) => entry.isOpen && entry.isActiveTab);
  if (active) add(active);
  const openTabs = entries
    .filter((entry) => entry.isOpen && !entry.isActiveTab)
    .sort((a, b) => (a.tabOrder ?? Number.MAX_SAFE_INTEGER) - (b.tabOrder ?? Number.MAX_SAFE_INTEGER));
  for (const entry of openTabs) add(entry);
  const recent = entries
    .filter((entry) => entry.recentIndex !== null)
    .sort((a, b) => (a.recentIndex ?? Number.MAX_SAFE_INTEGER) - (b.recentIndex ?? Number.MAX_SAFE_INTEGER));
  for (const entry of recent) add(entry);
  return result;
}

function fuzzySubsequencePositions(text: string, query: string): number[] {
  if (!query) return [];
  const positions: number[] = [];
  let textIndex = 0;
  let queryIndex = 0;
  while (textIndex < text.length && queryIndex < query.length) {
    if (text[textIndex] === query[queryIndex]) {
      positions.push(textIndex);
      queryIndex += 1;
    }
    textIndex += 1;
  }
  return queryIndex === query.length ? positions : [];
}

function fuzzySubsequenceScore(text: string, query: string): number | null {
  const positions = fuzzySubsequencePositions(text, query);
  if (positions.length === 0 || positions.length !== query.length) return null;
  const firstIndex = positions[0];
  let consecutive = 0;
  for (let index = 1; index < positions.length; index += 1) {
    if (positions[index] === positions[index - 1] + 1) consecutive += 1;
  }
  const span = positions[positions.length - 1] - firstIndex + 1;
  return (
    400 +
    consecutive * 12 -
    Math.min(firstIndex, 80) * 2 -
    Math.max(0, span - query.length) * 2 +
    (firstIndex === 0 ? 20 : 0)
  );
}

function scoreQuickOpenEntry(entry: QuickOpenEntry, query: string): number | null {
  const fileName = entry.fileName.toLocaleLowerCase();
  const relative = entry.relativePath.toLocaleLowerCase();
  const stem = fileName.replace(/\.[a-z0-9]+$/i, '');
  if (fileName === query || stem === query) return 1000;
  if (fileName.startsWith(query)) {
    return 920 - Math.min(fileName.length - query.length, 80);
  }
  const nameIndex = fileName.indexOf(query);
  if (nameIndex >= 0) {
    return 820 - Math.min(nameIndex * 4 + (fileName.length - query.length), 120);
  }
  if (relative === query) return 800;
  if (relative.startsWith(query)) return 760;
  const segmentIndex = relative.indexOf(`/${query}`);
  if (segmentIndex >= 0) return 720 - Math.min(segmentIndex, 50);
  const pathIndex = relative.indexOf(query);
  if (pathIndex >= 0) return 660 - Math.min(pathIndex, 80);
  const fuzzyName = fuzzySubsequenceScore(fileName, query);
  if (fuzzyName !== null) return fuzzyName + 100;
  const fuzzyPath = fuzzySubsequenceScore(relative, query);
  if (fuzzyPath !== null) return fuzzyPath;
  return null;
}

export function searchQuickOpen(
  entries: QuickOpenEntry[],
  query: string,
  limit = QUICK_OPEN_RESULT_LIMIT,
): QuickOpenSearchResult {
  const normalizedQuery = query.trim().replace(/\\/g, '/').toLocaleLowerCase();
  const safeLimit = Math.max(1, limit);
  if (!normalizedQuery) {
    const defaults = getDefaultQuickOpenEntries(entries);
    return {
      results: defaults.slice(0, safeLimit),
      totalMatches: defaults.length,
      truncated: defaults.length > safeLimit,
    };
  }

  const matches: Array<{ entry: QuickOpenEntry; score: number }> = [];
  for (const entry of entries) {
    const score = scoreQuickOpenEntry(entry, normalizedQuery);
    if (score !== null) matches.push({ entry, score });
  }
  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.entry.isActiveTab !== b.entry.isActiveTab) return a.entry.isActiveTab ? -1 : 1;
    const aRecent = a.entry.recentIndex ?? Number.MAX_SAFE_INTEGER;
    const bRecent = b.entry.recentIndex ?? Number.MAX_SAFE_INTEGER;
    if (aRecent !== bRecent) return aRecent - bRecent;
    if (a.entry.isOpen !== b.entry.isOpen) return a.entry.isOpen ? -1 : 1;
    const pathOrder = a.entry.relativePath.localeCompare(b.entry.relativePath);
    if (pathOrder !== 0) return pathOrder;
    return a.entry.path.localeCompare(b.entry.path);
  });

  return {
    results: matches.slice(0, safeLimit).map((match) => match.entry),
    totalMatches: matches.length,
    truncated: matches.length > safeLimit,
  };
}

export function getQuickOpenHighlights(text: string, query: string): QuickOpenHighlightSegment[] {
  if (!text) return [];
  const normalizedQuery = query.trim().replace(/\\/g, '/');
  if (!normalizedQuery) return [{ text, matched: false }];
  const lowerText = text.toLocaleLowerCase();
  const lowerQuery = normalizedQuery.toLocaleLowerCase();
  const ranges: Array<{ from: number; to: number }> = [];

  let cursor = 0;
  while (cursor < lowerText.length) {
    const index = lowerText.indexOf(lowerQuery, cursor);
    if (index === -1) break;
    ranges.push({ from: index, to: index + lowerQuery.length });
    cursor = index + lowerQuery.length;
  }
  if (ranges.length === 0) {
    const positions = fuzzySubsequencePositions(lowerText, lowerQuery);
    if (positions.length > 0) {
      let start = positions[0];
      let previous = positions[0];
      for (let index = 1; index < positions.length; index += 1) {
        if (positions[index] === previous + 1) {
          previous = positions[index];
          continue;
        }
        ranges.push({ from: start, to: previous + 1 });
        start = positions[index];
        previous = positions[index];
      }
      ranges.push({ from: start, to: previous + 1 });
    }
  }
  if (ranges.length === 0) return [{ text, matched: false }];

  const segments: QuickOpenHighlightSegment[] = [];
  let last = 0;
  for (const range of ranges) {
    if (range.from > last) {
      segments.push({ text: text.slice(last, range.from), matched: false });
    }
    segments.push({ text: text.slice(range.from, range.to), matched: true });
    last = range.to;
  }
  if (last < text.length) {
    segments.push({ text: text.slice(last), matched: false });
  }
  return segments;
}
