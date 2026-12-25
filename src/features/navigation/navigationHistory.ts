import type { EditorMode } from '../../core/document/types';

export type NavigationEntryKind = 'heading' | 'line' | 'scroll' | 'selection';

export interface NavigationEntry {
  tabId: string;
  filePath: string | null;
  kind: NavigationEntryKind;
  headingText?: string;
  line?: number;
  scrollProgress?: number;
  offset?: number;
  timestamp?: number;
}

export interface NavigationHistoryState {
  entries: NavigationEntry[];
  index: number;
}

export interface NavigationHistoryOptions {
  maxLength?: number;
  scrollThreshold?: number;
  lineThreshold?: number;
  offsetThreshold?: number;
}

export interface NavigationMoveResult {
  state: NavigationHistoryState;
  entry: NavigationEntry;
}

export interface NavigationRestoreOutlineItem {
  line: number;
  text: string;
}

export interface NavigationRestoreEditor {
  scrollToHeading?: (line: number, text: string) => void;
  scrollToLine?: (line: number) => boolean;
  scrollToProgress?: (progress: number) => void;
  selectRange?: (from: number, to: number) => void;
}

export type NavigationRestoreStrategy = 'heading' | 'line' | 'selection' | 'scroll';

export const DEFAULT_NAVIGATION_HISTORY_LIMIT = 50;
const DEFAULT_SCROLL_THRESHOLD = 0.02;
const DEFAULT_LINE_THRESHOLD = 2;
const DEFAULT_OFFSET_THRESHOLD = 8;

export function createNavigationHistory(): NavigationHistoryState {
  return { entries: [], index: -1 };
}

export function canGoBack(state: NavigationHistoryState): boolean {
  return state.index > 0 && state.index < state.entries.length;
}

export function canGoForward(state: NavigationHistoryState): boolean {
  return state.index >= 0 && state.index < state.entries.length - 1;
}

/**
 * Two locations merge only when they refer to the same tab and the same kind
 * of anchor within the configured thresholds. This keeps repeated outline
 * clicks or scroll nudges from flooding the stack without collapsing distinct
 * destinations.
 */
export function isSameNavigationLocation(
  left: NavigationEntry,
  right: NavigationEntry,
  options: NavigationHistoryOptions = {},
): boolean {
  if (left.tabId !== right.tabId) return false;
  if (left.kind !== right.kind) return false;
  const lineThreshold = options.lineThreshold ?? DEFAULT_LINE_THRESHOLD;
  const scrollThreshold = options.scrollThreshold ?? DEFAULT_SCROLL_THRESHOLD;
  const offsetThreshold = options.offsetThreshold ?? DEFAULT_OFFSET_THRESHOLD;
  switch (left.kind) {
    case 'heading': {
      const leftText = left.headingText?.trim();
      const rightText = right.headingText?.trim();
      if (leftText && rightText) return leftText === rightText;
      return (
        left.line != null &&
        right.line != null &&
        Math.abs(left.line - right.line) <= lineThreshold
      );
    }
    case 'line':
      return (
        left.line != null &&
        right.line != null &&
        Math.abs(left.line - right.line) <= lineThreshold
      );
    case 'scroll':
      return (
        Math.abs((left.scrollProgress ?? 0) - (right.scrollProgress ?? 0)) <= scrollThreshold
      );
    case 'selection':
      return (
        left.offset != null &&
        right.offset != null &&
        Math.abs(left.offset - right.offset) <= offsetThreshold
      );
    default:
      return false;
  }
}

export function pushNavigationEntry(
  state: NavigationHistoryState,
  entry: NavigationEntry,
  options: NavigationHistoryOptions = {},
): NavigationHistoryState {
  const maxLength = Math.max(1, options.maxLength ?? DEFAULT_NAVIGATION_HISTORY_LIMIT);
  if (state.index >= 0 && state.entries[state.index]) {
    const current = state.entries[state.index];
    if (isSameNavigationLocation(current, entry, options)) {
      const entries = state.entries.slice();
      entries[state.index] = entry;
      return { entries, index: state.index };
    }
    const entries = state.entries.slice(0, state.index + 1);
    entries.push(entry);
    const overflow = entries.length - maxLength;
    if (overflow > 0) entries.splice(0, overflow);
    return { entries, index: entries.length - 1 };
  }
  return { entries: [entry], index: 0 };
}

/**
 * Replace the current entry in place. Used for continuous find jumps and for
 * upgrading a provisional scroll destination to a resolved heading anchor.
 */
export function replaceCurrentNavigationEntry(
  state: NavigationHistoryState,
  entry: NavigationEntry,
  options: NavigationHistoryOptions = {},
): NavigationHistoryState {
  if (
    state.index < 0 ||
    !state.entries[state.index] ||
    state.entries[state.index].tabId !== entry.tabId
  ) {
    return pushNavigationEntry(state, entry, options);
  }
  const entries = state.entries.slice();
  entries[state.index] = entry;
  return { entries, index: state.index };
}

export function goBack(state: NavigationHistoryState): NavigationMoveResult | null {
  if (!canGoBack(state)) return null;
  const index = state.index - 1;
  return {
    state: { entries: state.entries.slice(), index },
    entry: state.entries[index],
  };
}

export function goForward(state: NavigationHistoryState): NavigationMoveResult | null {
  if (!canGoForward(state)) return null;
  const index = state.index + 1;
  return {
    state: { entries: state.entries.slice(), index },
    entry: state.entries[index],
  };
}

function removeTabsFromHistory(
  state: NavigationHistoryState,
  isRemoved: (tabId: string) => boolean,
): NavigationHistoryState {
  if (!state.entries.some((entry) => isRemoved(entry.tabId))) return state;
  const current = state.entries[state.index];
  const kept = state.entries.filter((entry) => !isRemoved(entry.tabId));
  if (kept.length === 0) return createNavigationHistory();
  if (!current || !isRemoved(current.tabId)) {
    const nextIndex = current
      ? kept.findIndex((entry) => entry === current)
      : -1;
    return {
      entries: kept,
      index:
        nextIndex >= 0
          ? nextIndex
          : Math.min(Math.max(state.index, 0), kept.length - 1),
    };
  }
  const beforeCount = state.entries
    .slice(0, Math.max(0, state.index))
    .filter((entry) => !isRemoved(entry.tabId)).length;
  return { entries: kept, index: beforeCount > 0 ? beforeCount - 1 : 0 };
}

export function removeTabFromNavigationHistory(
  state: NavigationHistoryState,
  tabId: string,
): NavigationHistoryState {
  return removeTabsFromHistory(state, (candidate) => candidate === tabId);
}

export function updateNavigationEntryPath(
  state: NavigationHistoryState,
  tabId: string,
  filePath: string | null,
): NavigationHistoryState {
  if (
    !state.entries.some(
      (entry) => entry.tabId === tabId && entry.filePath !== filePath,
    )
  ) {
    return state;
  }
  return {
    entries: state.entries.map((entry) =>
      entry.tabId === tabId && entry.filePath !== filePath ? { ...entry, filePath } : entry,
    ),
    index: state.index,
  };
}

/**
 * Drop entries whose tab no longer exists and refresh file paths after tabs
 * were renamed, moved, or rebased onto a new workspace directory.
 */
export function syncNavigationHistoryWithTabs(
  state: NavigationHistoryState,
  tabs: Array<{ id: string; filePath: string | null }>,
): NavigationHistoryState {
  if (state.entries.length === 0) return state;
  const tabIds = new Set(tabs.map((tab) => tab.id));
  let next = removeTabsFromHistory(state, (tabId) => !tabIds.has(tabId));
  const pathByTab = new Map(tabs.map((tab) => [tab.id, tab.filePath]));
  let pathChanged = false;
  const entries = next.entries.map((entry) => {
    const nextPath = pathByTab.get(entry.tabId);
    if (nextPath !== undefined && nextPath !== entry.filePath) {
      pathChanged = true;
      return { ...entry, filePath: nextPath };
    }
    return entry;
  });
  if (!pathChanged) return next;
  next = { entries, index: next.index };
  return next;
}

export function clearNavigationHistory(): NavigationHistoryState {
  return createNavigationHistory();
}

export function findNavigationHeading(
  entry: NavigationEntry,
  outline: NavigationRestoreOutlineItem[],
): NavigationRestoreOutlineItem | null {
  const headingText = entry.headingText?.trim();
  if (!headingText) return null;
  const matches = outline.filter((item) => item.text.trim() === headingText);
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0];
  if (entry.line != null) {
    const targetLine = entry.line;
    return matches.reduce((best, item) =>
      Math.abs(item.line - targetLine) < Math.abs(best.line - targetLine) ? item : best,
    );
  }
  return matches[0];
}

/**
 * Restore a navigation entry inside the active editor. Priority:
 * heading text anchor → exact line/cursor offset (source only) → line/block
 * (WYSIWYG scrolls to the mapped block) → scroll progress → bare offset.
 */
export function restoreNavigationEntry(
  entry: NavigationEntry,
  mode: EditorMode,
  outline: NavigationRestoreOutlineItem[],
  editor: NavigationRestoreEditor | null,
): NavigationRestoreStrategy | null {
  if (!editor) return null;

  const heading = findNavigationHeading(entry, outline);
  if (heading && editor.scrollToHeading) {
    editor.scrollToHeading(heading.line, heading.text);
    return 'heading';
  }
  if ((entry.headingText || entry.kind === 'heading') && entry.line != null && editor.scrollToHeading) {
    editor.scrollToHeading(entry.line, entry.headingText ?? '');
    return 'heading';
  }

  const canSelectOffset =
    mode !== 'wysiwyg' && entry.offset != null && typeof editor.selectRange === 'function';
  if ((entry.kind === 'line' || entry.kind === 'selection') && canSelectOffset) {
    editor.selectRange!(entry.offset as number, entry.offset as number);
    return 'selection';
  }

  if (entry.kind === 'line' && entry.line != null) {
    if (mode === 'wysiwyg') {
      if (editor.scrollToLine?.(entry.line)) return 'line';
    } else if (editor.scrollToHeading) {
      editor.scrollToHeading(entry.line, '');
      return 'line';
    } else if (editor.scrollToLine?.(entry.line)) {
      return 'line';
    }
  }

  if (entry.scrollProgress != null && editor.scrollToProgress) {
    editor.scrollToProgress(entry.scrollProgress);
    return 'scroll';
  }

  if (canSelectOffset) {
    editor.selectRange!(entry.offset as number, entry.offset as number);
    return 'selection';
  }

  if (entry.line != null) {
    if (mode === 'wysiwyg') {
      if (editor.scrollToLine?.(entry.line)) return 'line';
    } else if (editor.scrollToHeading) {
      editor.scrollToHeading(entry.line, entry.headingText ?? '');
      return 'line';
    } else if (editor.scrollToLine?.(entry.line)) {
      return 'line';
    }
  }

  return null;
}
