import { describe, expect, it, vi } from 'vitest';
import {
  canGoBack,
  canGoForward,
  clearNavigationHistory,
  createNavigationHistory,
  findNavigationHeading,
  goBack,
  goForward,
  isSameNavigationLocation,
  pushNavigationEntry,
  removeTabFromNavigationHistory,
  replaceCurrentNavigationEntry,
  restoreNavigationEntry,
  syncNavigationHistoryWithTabs,
  updateNavigationEntryPath,
  type NavigationEntry,
  type NavigationHistoryState,
} from '../../src/features/navigation/navigationHistory';

function heading(tabId: string, text: string, line: number, extra: Partial<NavigationEntry> = {}): NavigationEntry {
  return { tabId, filePath: `/${tabId}.md`, kind: 'heading', headingText: text, line, ...extra };
}

function scroll(tabId: string, progress: number, extra: Partial<NavigationEntry> = {}): NavigationEntry {
  return { tabId, filePath: `/${tabId}.md`, kind: 'scroll', scrollProgress: progress, ...extra };
}

function lineEntry(tabId: string, line: number, extra: Partial<NavigationEntry> = {}): NavigationEntry {
  return { tabId, filePath: `/${tabId}.md`, kind: 'line', line, ...extra };
}

function pushAll(entries: NavigationEntry[], options = {}): NavigationHistoryState {
  return entries.reduce(
    (state, entry) => pushNavigationEntry(state, entry, options),
    createNavigationHistory(),
  );
}

describe('navigationHistory', () => {
  it('tracks back/forward availability and moves along the stack', () => {
    const empty = createNavigationHistory();
    expect(canGoBack(empty)).toBe(false);
    expect(canGoForward(empty)).toBe(false);
    expect(goBack(empty)).toBeNull();
    expect(goForward(empty)).toBeNull();

    const state = pushAll([heading('a', 'One', 1), heading('a', 'Two', 10), heading('b', 'Intro', 1)]);
    expect(state.index).toBe(2);
    expect(canGoBack(state)).toBe(true);
    expect(canGoForward(state)).toBe(false);

    const back = goBack(state);
    expect(back?.entry.headingText).toBe('Two');
    expect(back?.state.index).toBe(1);
    expect(canGoForward(back!.state)).toBe(true);
    expect(goForward(back!.state)?.entry.tabId).toBe('b');

    const backAgain = goBack(back!.state);
    expect(backAgain?.entry.headingText).toBe('One');
    expect(canGoBack(backAgain!.state)).toBe(false);
  });

  it('merges same-kind nearby locations and keeps distinct destinations', () => {
    const mergedHeading = pushAll([
      heading('a', 'Intro', 1),
      heading('a', 'Intro', 1, { scrollProgress: 0.1 }),
    ]);
    expect(mergedHeading.entries).toHaveLength(1);
    expect(mergedHeading.entries[0].scrollProgress).toBe(0.1);

    const differentHeading = pushAll([
      heading('a', 'Intro', 1),
      heading('a', 'Body', 20),
      heading('a', 'Body', 20),
    ]);
    expect(differentHeading.entries).toHaveLength(2);

    const lineMerge = pushAll([lineEntry('a', 10), lineEntry('a', 11), lineEntry('a', 14)]);
    expect(lineMerge.entries.map((entry) => entry.line)).toEqual([11, 14]);

    const scrollMerge = pushAll([scroll('a', 0.2), scroll('a', 0.21), scroll('a', 0.5)]);
    expect(scrollMerge.entries.map((entry) => entry.scrollProgress)).toEqual([0.21, 0.5]);

    const selectionMerge = pushAll([
      { tabId: 'a', filePath: null, kind: 'selection', offset: 100 },
      { tabId: 'a', filePath: null, kind: 'selection', offset: 104 },
      { tabId: 'a', filePath: null, kind: 'selection', offset: 200 },
    ]);
    expect(selectionMerge.entries.map((entry) => entry.offset)).toEqual([104, 200]);

    expect(
      isSameNavigationLocation(heading('a', 'Intro', 1), heading('b', 'Intro', 1)),
    ).toBe(false);
    expect(
      isSameNavigationLocation(heading('a', 'Intro', 1), scroll('a', 0)),
    ).toBe(false);
    expect(
      isSameNavigationLocation(lineEntry('a', 10), lineEntry('a', 13), { lineThreshold: 4 }),
    ).toBe(true);
  });

  it('truncates forward history on new navigation and caps stack length', () => {
    const state = pushAll([
      heading('a', 'One', 1),
      heading('a', 'Two', 10),
      heading('a', 'Three', 20),
    ]);
    const back = goBack(state)!.state;
    expect(canGoForward(back)).toBe(true);

    const branched = pushNavigationEntry(back, heading('a', 'Branched', 30));
    expect(branched.entries.map((entry) => entry.headingText)).toEqual(['One', 'Two', 'Branched']);
    expect(branched.index).toBe(2);
    expect(canGoForward(branched)).toBe(false);

    const capped = pushAll(
      [
        heading('a', 'One', 1),
        heading('a', 'Two', 10),
        heading('a', 'Three', 20),
        heading('a', 'Four', 30),
      ],
      { maxLength: 3 },
    );
    expect(capped.entries.map((entry) => entry.headingText)).toEqual(['Two', 'Three', 'Four']);
    expect(capped.index).toBe(2);
  });

  it('replaces the current entry in place without pushing', () => {
    const state = pushAll([heading('a', 'One', 1), heading('b', 'Two', 1)]);
    const replaced = replaceCurrentNavigationEntry(state, heading('b', 'Two', 12));
    expect(replaced.entries).toHaveLength(2);
    expect(replaced.index).toBe(1);
    expect(replaced.entries[1].line).toBe(12);

    const upgraded = replaceCurrentNavigationEntry(
      pushAll([scroll('a', 0)]),
      heading('a', 'Resolved', 5),
    );
    expect(upgraded.entries).toHaveLength(1);
    expect(upgraded.entries[0].kind).toBe('heading');

    const otherTab = replaceCurrentNavigationEntry(state, heading('c', 'Other', 1));
    expect(otherTab.entries.map((entry) => entry.tabId)).toEqual(['a', 'b', 'c']);
  });

  it('removes closed-tab entries and keeps the index on a valid neighbour', () => {
    const base = pushAll([
      heading('a', 'A1', 1),
      heading('b', 'B1', 1),
      heading('a', 'A2', 20),
    ]);
    const withoutA = removeTabFromNavigationHistory(base, 'a');
    expect(withoutA.entries.map((entry) => entry.tabId)).toEqual(['b']);
    expect(withoutA.index).toBe(0);

    const middleCurrent = pushAll([
      heading('a', 'A', 1),
      heading('b', 'B', 1),
      heading('c', 'C', 1),
    ]);
    const backToB = goBack(middleCurrent)!.state;
    const removedCurrent = removeTabFromNavigationHistory(backToB, 'b');
    expect(removedCurrent.entries.map((entry) => entry.tabId)).toEqual(['a', 'c']);
    expect(removedCurrent.index).toBe(0);

    const removedBefore = removeTabFromNavigationHistory(backToB, 'a');
    expect(removedBefore.entries.map((entry) => entry.tabId)).toEqual(['b', 'c']);
    expect(removedBefore.index).toBe(0);

    const removedAll = removeTabFromNavigationHistory(
      pushAll([heading('a', 'A', 1), heading('a', 'A2', 2)]),
      'a',
    );
    expect(removedAll.entries).toEqual([]);
    expect(removedAll.index).toBe(-1);
  });

  it('syncs paths after renames and drops entries for missing tabs', () => {
    const state = pushAll([
      { tabId: 'a', filePath: '/old/a.md', kind: 'heading', headingText: 'A', line: 1 },
      { tabId: 'b', filePath: '/b.md', kind: 'heading', headingText: 'B', line: 1 },
    ]);
    const renamed = updateNavigationEntryPath(state, 'a', '/new/a.md');
    expect(renamed.entries[0].filePath).toBe('/new/a.md');
    expect(renamed.entries[1].filePath).toBe('/b.md');

    const synced = syncNavigationHistoryWithTabs(renamed, [
      { id: 'a', filePath: '/moved/a.md' },
      { id: 'c', filePath: '/c.md' },
    ]);
    expect(synced.entries).toHaveLength(1);
    expect(synced.entries[0]).toMatchObject({ tabId: 'a', filePath: '/moved/a.md' });
    expect(synced.index).toBe(0);

    expect(syncNavigationHistoryWithTabs(renamed, [
      { id: 'a', filePath: '/new/a.md' },
      { id: 'b', filePath: '/b.md' },
    ])).toBe(renamed);

    expect(clearNavigationHistory()).toEqual({ entries: [], index: -1 });
  });
});

describe('navigationHistory restore', () => {
  it('resolves duplicate heading text to the nearest recorded line', () => {
    const outline = [
      { line: 1, text: 'Section' },
      { line: 40, text: 'Section' },
      { line: 80, text: 'Other' },
    ];
    expect(findNavigationHeading(heading('a', 'Section', 42), outline)).toEqual({
      line: 40,
      text: 'Section',
    });
    expect(findNavigationHeading(heading('a', 'Missing', 1), outline)).toBeNull();
  });

  it('restores source headings, lines, selections and scroll fallbacks', () => {
    const editor = {
      scrollToHeading: vi.fn(),
      scrollToProgress: vi.fn(),
      selectRange: vi.fn(),
    };
    const outline = [{ line: 20, text: 'Intro' }];

    expect(
      restoreNavigationEntry(
        heading('a', 'Intro', 99),
        'source',
        outline,
        editor,
      ),
    ).toBe('heading');
    expect(editor.scrollToHeading).toHaveBeenLastCalledWith(20, 'Intro');

    expect(
      restoreNavigationEntry(
        heading('a', 'Missing', 7),
        'source',
        outline,
        editor,
      ),
    ).toBe('heading');
    expect(editor.scrollToHeading).toHaveBeenLastCalledWith(7, 'Missing');

    expect(
      restoreNavigationEntry(
        lineEntry('a', 12, { offset: 300 }),
        'source',
        outline,
        editor,
      ),
    ).toBe('selection');
    expect(editor.selectRange).toHaveBeenLastCalledWith(300, 300);

    expect(
      restoreNavigationEntry(lineEntry('a', 12), 'source', outline, editor),
    ).toBe('line');
    expect(editor.scrollToHeading).toHaveBeenLastCalledWith(12, '');

    expect(
      restoreNavigationEntry(scroll('a', 0.42), 'source', outline, editor),
    ).toBe('scroll');
    expect(editor.scrollToProgress).toHaveBeenLastCalledWith(0.42);
  });

  it('restores WYSIWYG lines through scrollToLine and never passes markdown offsets to selectRange', () => {
    const editor = {
      scrollToHeading: vi.fn(),
      scrollToLine: vi.fn(() => true),
      scrollToProgress: vi.fn(),
      selectRange: vi.fn(),
    };
    const outline = [{ line: 5, text: 'Intro' }];

    expect(
      restoreNavigationEntry(heading('a', 'Intro', 5), 'wysiwyg', outline, editor),
    ).toBe('heading');
    expect(editor.scrollToHeading).toHaveBeenCalledWith(5, 'Intro');

    expect(
      restoreNavigationEntry(lineEntry('a', 18, { offset: 200 }), 'wysiwyg', outline, editor),
    ).toBe('line');
    expect(editor.scrollToLine).toHaveBeenCalledWith(18);
    expect(editor.selectRange).not.toHaveBeenCalled();

    expect(
      restoreNavigationEntry(
        { tabId: 'a', filePath: null, kind: 'selection', offset: 200, scrollProgress: 0.3 },
        'wysiwyg',
        outline,
        editor,
      ),
    ).toBe('scroll');
    expect(editor.scrollToProgress).toHaveBeenCalledWith(0.3);
    expect(editor.selectRange).not.toHaveBeenCalled();
  });

  it('handles split mode like source and tolerates missing editors or capabilities', () => {
    const editor = {
      scrollToHeading: vi.fn(),
      selectRange: vi.fn(),
    };
    expect(
      restoreNavigationEntry(
        { tabId: 'a', filePath: null, kind: 'selection', offset: 12 },
        'split',
        [],
        editor,
      ),
    ).toBe('selection');
    expect(editor.selectRange).toHaveBeenCalledWith(12, 12);

    expect(restoreNavigationEntry(heading('a', 'Intro', 1), 'source', [], null)).toBeNull();
    expect(
      restoreNavigationEntry(lineEntry('a', 3), 'wysiwyg', [], {
        scrollToLine: () => false,
        scrollToProgress: vi.fn(),
      }),
    ).toBeNull();
  });

  it('replays a cross-tab jump sequence with back/forward restore', () => {
    const state = pushAll([
      heading('a', 'Start', 1),
      lineEntry('a', 42, { offset: 120 }),
      heading('b', 'Target', 10),
    ]);
    const editorA = { scrollToHeading: vi.fn(), scrollToProgress: vi.fn(), selectRange: vi.fn() };
    const editorB = { scrollToHeading: vi.fn(), scrollToLine: vi.fn(() => true), scrollToProgress: vi.fn() };
    const outlineA = [{ line: 42, text: 'Target' }];

    const backToA = goBack(state)!;
    expect(backToA.entry).toMatchObject({ tabId: 'a', kind: 'line', offset: 120 });
    expect(restoreNavigationEntry(backToA.entry, 'source', outlineA, editorA)).toBe('selection');
    expect(editorA.selectRange).toHaveBeenLastCalledWith(120, 120);

    const backToStart = goBack(backToA.state)!;
    expect(backToStart.entry).toMatchObject({ tabId: 'a', kind: 'heading', headingText: 'Start' });
    expect(restoreNavigationEntry(backToStart.entry, 'source', outlineA, editorA)).toBe('heading');
    expect(editorA.scrollToHeading).toHaveBeenLastCalledWith(1, 'Start');

    const forwardToLine = goForward(backToStart.state)!;
    expect(restoreNavigationEntry(forwardToLine.entry, 'source', outlineA, editorA)).toBe('selection');
    const forwardToB = goForward(forwardToLine.state)!;
    expect(forwardToB.entry).toMatchObject({ tabId: 'b', kind: 'heading', headingText: 'Target' });
    expect(restoreNavigationEntry(forwardToB.entry, 'wysiwyg', [], editorB)).toBe('heading');
    expect(editorB.scrollToHeading).toHaveBeenLastCalledWith(10, 'Target');

    const afterClosingB = syncNavigationHistoryWithTabs(forwardToB.state, [
      { id: 'a', filePath: '/a.md' },
    ]);
    expect(afterClosingB.entries.every((entry) => entry.tabId === 'a')).toBe(true);
  });
});
