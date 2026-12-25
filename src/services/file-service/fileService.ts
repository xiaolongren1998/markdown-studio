import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export interface FileMetadata {
  mtime: number;
  size: number;
}

export interface OpenedFileResult {
  filePath: string;
  content: string;
  mtime: number | null;
}

export interface FileTreeNode {
  name: string;
  path: string;
  isDir: boolean;
  children?: FileTreeNode[];
}

export interface WorkspaceContentMatch {
  filePath: string;
  fileName: string;
  lineNumber: number;
  linePreview: string;
  contextBefore?: string;
  contextAfter?: string;
  matchCount?: number;
  fileModified?: number;
}

export type WorkspaceContentSearchScope = 'workspace' | 'folder' | 'currentFile';

export interface WorkspaceContentSearchOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
  scope?: WorkspaceContentSearchScope;
  targetPath?: string | null;
}

export interface WorkspaceContentSearchResult {
  matches: WorkspaceContentMatch[];
  truncated: boolean;
  skippedLargeFiles: number;
  unreadableFiles: number;
}

export type TrashFailureKind = 'unsupported' | 'permission' | 'cancelled' | 'failed';

export interface EntryDeleteOutcome {
  status: 'trashed' | 'permanent' | 'failed';
  path: string;
  errorKind?: TrashFailureKind | null;
  message?: string | null;
}

export interface DocumentMovePreflightResult {
  sourcePath: string;
  targetPath: string;
  sourceIsDir: boolean;
  movedEntryCount: number;
  changedDocumentCount: number;
  totalEdits: number;
  changedDocumentPaths: string[];
  createdDirectories: string[];
}

export interface WorkspaceDocumentMoveResult {
  transactionId: string;
  sourcePath: string;
  targetPath: string;
  movedEntryCount: number;
  updatedDocumentCount: number;
}

export interface DocumentMoveRecoveryItem {
  transactionId: string;
  phase: string;
  documentCount: number;
}

const pendingWrites = new Map<string, Promise<void>>();

function enqueueFileWrite(
  filePath: string,
  content: string,
  expectedMtime: number | null = null,
  force = false,
): Promise<void> {
  const previous = pendingWrites.get(filePath) ?? Promise.resolve();
  const current = previous
    .catch(() => undefined)
    .then(() =>
      invoke<void>('write_markdown_file', { path: filePath, content, expectedMtime, force }),
    );
  pendingWrites.set(filePath, current);
  return current.finally(() => {
    if (pendingWrites.get(filePath) === current) {
      pendingWrites.delete(filePath);
    }
  });
}

const MARKDOWN_FILTERS = [
  {
    name: 'Markdown',
    extensions: ['md', 'markdown', 'mdown', 'txt'],
  },
];

export const fileService = {
  isDesktop(): boolean {
    return isTauriRuntime();
  },

  async openMarkdownFile(): Promise<OpenedFileResult | null> {
    if (!isTauriRuntime()) {
      return null;
    }

    const selected = await open({
      multiple: false,
      directory: false,
      filters: MARKDOWN_FILTERS,
    });

    if (!selected || Array.isArray(selected)) {
      return null;
    }

    return this.readMarkdownFileWithMeta(selected);
  },

  async openWorkspaceFolder(): Promise<string | null> {
    if (!isTauriRuntime()) {
      return null;
    }

    const selected = await open({
      multiple: false,
      directory: true,
    });

    if (!selected || Array.isArray(selected)) {
      return null;
    }

    return selected;
  },

  /**
   * Documents requested by the OS when the app was launched through a file
   * association ("Open with..." or double-clicking a Markdown file). The path
   * arrives as a process argument, so it must be read explicitly.
   */
  async getLaunchFilePaths(): Promise<string[]> {
    if (!isTauriRuntime()) {
      return [];
    }
    try {
      return await invoke<string[]>('get_launch_file_paths');
    } catch {
      return [];
    }
  },

  async readMarkdownFile(filePath: string): Promise<string> {
    return invoke<string>('read_markdown_file', { path: filePath });
  },

  async readMarkdownFileWithMeta(filePath: string): Promise<OpenedFileResult> {
    const [content, mtime] = await Promise.all([
      invoke<string>('read_markdown_file', { path: filePath }),
      this.getFileMtime(filePath),
    ]);
    return { filePath, content, mtime };
  },

  async saveMarkdownFile(filePath: string, content: string, expectedMtime: number | null = null): Promise<number | null> {
    if (!isTauriRuntime()) {
      throw new Error('当前非 Tauri 桌面环境，无法直接写入本地磁盘');
    }
    await enqueueFileWrite(filePath, content, expectedMtime);
    return this.getFileMtime(filePath);
  },

  /**
   * Explicitly overwrite the disk file after the user confirmed resolving an
   * external-modification conflict. Still uses the atomic temp-file replace path.
   */
  async forceOverwriteMarkdownFile(filePath: string, content: string): Promise<number | null> {
    if (!isTauriRuntime()) {
      throw new Error('当前非 Tauri 桌面环境，无法直接写入本地磁盘');
    }
    await enqueueFileWrite(filePath, content, null, true);
    return this.getFileMtime(filePath);
  },

  async saveMarkdownFileAs(
    content: string,
    defaultPath?: string | null,
    beforeSave?: (targetPath: string) => Promise<void>,
  ): Promise<{ filePath: string; mtime: number | null } | null> {
    if (!isTauriRuntime()) {
      return null;
    }

    const targetPath = await save({
      defaultPath: defaultPath ?? 'untitled.md',
      filters: MARKDOWN_FILTERS,
    });

    if (!targetPath) {
      return null;
    }

    // Prepare relative attachments before committing the Markdown file. If a
    // destination asset name conflicts, abort instead of silently breaking refs.
    await beforeSave?.(targetPath);
    await enqueueFileWrite(targetPath, content);
    const mtime = await this.getFileMtime(targetPath);
    return { filePath: targetPath, mtime };
  },

  async listWorkspaceTree(rootPath: string): Promise<FileTreeNode[]> {
    if (!isTauriRuntime()) {
      return [];
    }
    return invoke<FileTreeNode[]>('list_workspace_tree', { rootPath });
  },

  async searchWorkspaceContent(
    rootPath: string,
    query: string,
    options: WorkspaceContentSearchOptions = {},
  ): Promise<WorkspaceContentSearchResult> {
    if (!isTauriRuntime() || !query.trim()) {
      return { matches: [], truncated: false, skippedLargeFiles: 0, unreadableFiles: 0 };
    }
    return invoke<WorkspaceContentSearchResult>('search_workspace_content', {
      rootPath,
      query,
      caseSensitive: options.caseSensitive ?? false,
      wholeWord: options.wholeWord ?? false,
      scope: options.scope ?? 'workspace',
      targetPath: options.targetPath ?? '',
    });
  },

  async createMarkdownFile(path: string): Promise<void> {
    await invoke<void>('create_markdown_file', { path });
  },

  async createDirectory(path: string): Promise<void> {
    await invoke<void>('create_directory', { path });
  },

  async renameEntry(oldPath: string, newPath: string): Promise<void> {
    await invoke<void>('rename_entry', { oldPath, newPath });
  },

  async preflightWorkspaceDocumentMove(
    rootPath: string,
    sourcePath: string,
    targetPath: string,
  ): Promise<DocumentMovePreflightResult> {
    return invoke<DocumentMovePreflightResult>('preflight_workspace_document_move', {
      rootPath,
      sourcePath,
      targetPath,
    });
  },

  async executeWorkspaceDocumentMove(
    rootPath: string,
    sourcePath: string,
    targetPath: string,
  ): Promise<WorkspaceDocumentMoveResult> {
    return invoke<WorkspaceDocumentMoveResult>('execute_workspace_document_move', {
      rootPath,
      sourcePath,
      targetPath,
    });
  },

  async inspectWorkspaceDocumentMoveTransactions(
    rootPath: string,
  ): Promise<DocumentMoveRecoveryItem[]> {
    return invoke<DocumentMoveRecoveryItem[]>('inspect_workspace_document_move_transactions', {
      rootPath,
    });
  },

  async recoverWorkspaceDocumentMoveTransactions(
    rootPath: string,
  ): Promise<DocumentMoveRecoveryItem[]> {
    return invoke<DocumentMoveRecoveryItem[]>('recover_workspace_document_move_transactions', {
      rootPath,
    });
  },

  async moveEntryToTrash(path: string): Promise<EntryDeleteOutcome> {
    return invoke<EntryDeleteOutcome>('move_entry_to_trash', { path });
  },

  /** Explicit fallback used only after the user confirms permanent deletion. */
  async deleteEntryPermanently(path: string): Promise<EntryDeleteOutcome> {
    return invoke<EntryDeleteOutcome>('delete_entry', { path });
  },

  async getFileMetadataStrict(path: string): Promise<FileMetadata | null> {
    if (!isTauriRuntime()) {
      return null;
    }
    return invoke<FileMetadata | null>('get_file_metadata', { path });
  },

  async getFileMtimeStrict(path: string): Promise<number | null> {
    if (!isTauriRuntime()) {
      return null;
    }
    return invoke<number | null>('get_file_mtime', { path });
  },

  async getFileMtime(path: string): Promise<number | null> {
    try {
      return await this.getFileMtimeStrict(path);
    } catch {
      return null;
    }
  },
};
