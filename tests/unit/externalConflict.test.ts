import { describe, expect, it } from 'vitest';
import {
  getConflictAvailableActions,
  getExternalConflictState,
  isSameFilePath,
  shouldBlockSaveForExternalChange,
} from '../../src/features/external-conflict/conflictState';

describe('external conflict state machine', () => {
  it('derives clean, external-clean and conflict states from tab flags', () => {
    expect(getExternalConflictState({ dirty: false, externalModified: false })).toBe('clean');
    expect(getExternalConflictState({ dirty: true, externalModified: false })).toBe('clean');
    expect(getExternalConflictState({ dirty: false, externalModified: true })).toBe('external-clean');
    expect(getExternalConflictState({ dirty: true, externalModified: true })).toBe('conflict');
  });

  it('offers the right actions for each conflict state', () => {
    expect(getConflictAvailableActions('clean')).toEqual([]);
    expect(getConflictAvailableActions('external-clean')).toEqual([
      'view-diff',
      'save-as-copy',
      'reload-disk',
      'keep-current',
    ]);
    expect(getConflictAvailableActions('conflict')).toEqual([
      'view-diff',
      'save-as-copy',
      'overwrite-disk',
      'reload-disk',
    ]);
    expect(getConflictAvailableActions('conflict')).not.toContain('keep-current');
  });

  it('blocks saves while an external change is unresolved', () => {
    expect(shouldBlockSaveForExternalChange({ dirty: false, externalModified: false })).toBe(false);
    expect(shouldBlockSaveForExternalChange({ dirty: true, externalModified: false })).toBe(false);
    expect(shouldBlockSaveForExternalChange({ dirty: false, externalModified: true })).toBe(true);
    expect(shouldBlockSaveForExternalChange({ dirty: true, externalModified: true })).toBe(true);
  });

  it('compares file paths case-insensitively and across separators', () => {
    expect(isSameFilePath('C:\\Docs\\a.md', 'c:/docs/A.MD')).toBe(true);
    expect(isSameFilePath('C:\\Docs\\a.md', 'C:\\Docs\\b.md')).toBe(false);
    expect(isSameFilePath('C:\\Docs\\a.md', 'D:\\Docs\\a.md')).toBe(false);
  });
});
