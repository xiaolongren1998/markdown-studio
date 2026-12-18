import { describe, expect, it } from 'vitest';
import {
  isFileMonitorSnapshotCurrent,
  shouldFlagExternalModification,
  type FileMonitorSnapshot,
} from '../../src/features/file-monitor/fileMonitor';

const snapshot: FileMonitorSnapshot = {
  id: 'tab-1',
  filePath: 'D:/notes/a.md',
  lastKnownMtime: 1000,
  lastKnownSize: 12,
  externalModified: false,
};

describe('file monitor snapshot validation', () => {
  it('accepts only the same open tab, path, and disk baseline', () => {
    expect(isFileMonitorSnapshotCurrent(snapshot, { ...snapshot })).toBe(true);
    expect(isFileMonitorSnapshotCurrent(snapshot, undefined)).toBe(false);
    expect(isFileMonitorSnapshotCurrent(snapshot, { ...snapshot, id: 'tab-2' })).toBe(false);
    expect(isFileMonitorSnapshotCurrent(snapshot, { ...snapshot, filePath: 'D:/notes/b.md' })).toBe(false);
    expect(isFileMonitorSnapshotCurrent(snapshot, { ...snapshot, lastKnownMtime: 2000 })).toBe(false);
    expect(isFileMonitorSnapshotCurrent(snapshot, { ...snapshot, lastKnownSize: 13 })).toBe(false);
    expect(isFileMonitorSnapshotCurrent(snapshot, { ...snapshot, externalModified: true })).toBe(false);
  });

  it('flags a missing file or a newer disk timestamp for a current snapshot', () => {
    expect(shouldFlagExternalModification(snapshot, { ...snapshot }, null)).toBe(true);
    expect(shouldFlagExternalModification(snapshot, { ...snapshot }, { mtime: 1001, size: 12 })).toBe(true);
  });

  it('flags a changed byte length even when the modification timestamp is unchanged or older', () => {
    expect(shouldFlagExternalModification(snapshot, { ...snapshot }, { mtime: 1000, size: 13 })).toBe(true);
    expect(shouldFlagExternalModification(snapshot, { ...snapshot }, { mtime: 999, size: 13 })).toBe(true);
  });

  it('does not flag equal/older timestamps when the byte length is unchanged', () => {
    expect(shouldFlagExternalModification(snapshot, { ...snapshot }, { mtime: 1000, size: 12 })).toBe(false);
    expect(shouldFlagExternalModification(snapshot, { ...snapshot }, { mtime: 999, size: 12 })).toBe(false);
  });

  it('ignores late stat responses after a save, reload, rename, close, or prior warning', () => {
    const changedBaselines = [
      { ...snapshot, lastKnownMtime: 1001 },
      { ...snapshot, lastKnownMtime: 2000 },
      { ...snapshot, lastKnownSize: 14 },
      { ...snapshot, filePath: 'D:/archive/a.md' },
      undefined,
      { ...snapshot, externalModified: true },
    ];

    for (const currentTab of changedBaselines) {
      expect(shouldFlagExternalModification(snapshot, currentTab, { mtime: 3000, size: 99 })).toBe(false);
      expect(shouldFlagExternalModification(snapshot, currentTab, null)).toBe(false);
    }
  });
});
