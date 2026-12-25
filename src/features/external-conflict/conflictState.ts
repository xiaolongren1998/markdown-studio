export type ExternalConflictState = 'clean' | 'external-clean' | 'conflict';

export type ExternalConflictAction =
  | 'view-diff'
  | 'reload-disk'
  | 'overwrite-disk'
  | 'save-as-copy'
  | 'keep-current';

export interface ExternalConflictTabLike {
  dirty: boolean;
  externalModified: boolean;
}

/**
 * Derive the conflict state from per-tab flags:
 * - clean: editor matches the last known disk baseline
 * - external-clean: disk changed externally, but the editor has no local edits
 * - conflict: disk changed externally while the editor also has unsaved edits
 */
export function getExternalConflictState(tab: ExternalConflictTabLike): ExternalConflictState {
  if (!tab.externalModified) return 'clean';
  return tab.dirty ? 'conflict' : 'external-clean';
}

export function getConflictAvailableActions(
  state: ExternalConflictState,
): ExternalConflictAction[] {
  switch (state) {
    case 'external-clean':
      return ['view-diff', 'save-as-copy', 'reload-disk', 'keep-current'];
    case 'conflict':
      return ['view-diff', 'save-as-copy', 'overwrite-disk', 'reload-disk'];
    default:
      return [];
  }
}

/** While any external change is unresolved, manual/auto saves must not silently overwrite disk. */
export function shouldBlockSaveForExternalChange(tab: ExternalConflictTabLike): boolean {
  return tab.externalModified;
}

/** Compare two absolute file paths using the same case-insensitive, separator-agnostic rules as the app. */
export function isSameFilePath(left: string, right: string): boolean {
  const normalize = (value: string) => value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return normalize(left) === normalize(right);
}
