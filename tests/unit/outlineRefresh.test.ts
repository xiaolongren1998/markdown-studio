import { describe, expect, it } from 'vitest';
import { shouldRefreshOutline, type OutlineChangeRange } from '../../src/features/source-editor/outlineRefresh';
import type { OutlineItem } from '../../src/core/markdown/outline';

const outline: OutlineItem[] = [
  { id: 'h-1-1', level: 1, text: 'Title', line: 1 },
  { id: 'h-8-2', level: 2, text: 'Section', line: 8 },
];

function change(overrides: Partial<OutlineChangeRange> = {}): OutlineChangeRange {
  return {
    oldFromLine: 4,
    oldToLine: 4,
    newFromLine: 4,
    newToLine: 4,
    removedText: 'paragraph',
    insertedText: 'updated paragraph',
    newLineTexts: ['updated paragraph'],
    ...overrides,
  };
}

describe('shouldRefreshOutline', () => {
  it('skips outline parsing for ordinary paragraph edits on an unchanged line', () => {
    expect(shouldRefreshOutline([change()], outline)).toBe(false);
  });

  it('refreshes when an existing heading line is edited', () => {
    expect(shouldRefreshOutline([change({
      oldFromLine: 8,
      oldToLine: 8,
      newFromLine: 8,
      newToLine: 8,
    })], outline)).toBe(true);
  });

  it('refreshes when a paragraph becomes an ATX heading', () => {
    expect(shouldRefreshOutline([change({
      newLineTexts: ['## New section'],
      insertedText: '## New section',
    })], outline)).toBe(true);
  });

  it('refreshes for up to three leading spaces but not four-space code indentation', () => {
    expect(shouldRefreshOutline([change({
      newLineTexts: ['   ## Indented heading'],
      insertedText: '   ## Indented heading',
    })], outline)).toBe(true);
    expect(shouldRefreshOutline([change({
      newLineTexts: ['    ## Code-indented text'],
      insertedText: '    ## Code-indented text',
    })], outline)).toBe(false);
  });

  it('refreshes when a transaction inserts or removes line breaks', () => {
    expect(shouldRefreshOutline([change({ insertedText: 'first\nsecond' })], outline)).toBe(true);
    expect(shouldRefreshOutline([change({ removedText: 'first\nsecond' })], outline)).toBe(true);
  });

  it('refreshes when a changed range spans multiple lines even if text metadata is empty', () => {
    expect(shouldRefreshOutline([change({ oldToLine: 5, newToLine: 5 })], outline)).toBe(true);
  });

  it('does not refresh for an empty change list', () => {
    expect(shouldRefreshOutline([], outline)).toBe(false);
  });
});
