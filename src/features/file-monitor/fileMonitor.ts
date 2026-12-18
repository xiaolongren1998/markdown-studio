export interface FileMonitorMetadata {
  mtime: number;
  size: number;
}

export interface FileMonitorSnapshot {
  id: string;
  filePath: string | null;
  lastKnownMtime: number | null;
  lastKnownSize: number | null;
  externalModified: boolean;
}

/**
 * A stat result is only meaningful while the tab still represents the exact
 * file version that started the request.
 */
export function isFileMonitorSnapshotCurrent(
  snapshot: FileMonitorSnapshot,
  currentTab: FileMonitorSnapshot | undefined,
): boolean {
  return Boolean(
    currentTab &&
    snapshot.filePath &&
    snapshot.lastKnownMtime !== null &&
    snapshot.lastKnownSize !== null &&
    !snapshot.externalModified &&
    currentTab.id === snapshot.id &&
    currentTab.filePath === snapshot.filePath &&
    currentTab.lastKnownMtime === snapshot.lastKnownMtime &&
    currentTab.lastKnownSize === snapshot.lastKnownSize &&
    !currentTab.externalModified
  );
}

/**
 * Missing files, newer timestamps, or a changed byte length indicate an
 * external change. Equal/older timestamps with the same size are unchanged.
 */
export function shouldFlagExternalModification(
  snapshot: FileMonitorSnapshot,
  currentTab: FileMonitorSnapshot | undefined,
  diskMetadata: FileMonitorMetadata | null,
): boolean {
  if (!isFileMonitorSnapshotCurrent(snapshot, currentTab)) return false;
  return (
    diskMetadata === null ||
    diskMetadata.mtime > snapshot.lastKnownMtime! ||
    diskMetadata.size !== snapshot.lastKnownSize
  );
}
