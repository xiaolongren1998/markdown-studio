import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { resolveLocalImagePath } from './imagePath';
import type { EntryDeleteOutcome } from '../file-service/fileService';

export interface SavedImageResult {
  markdownPath: string;
  absolutePath: string;
}

export interface CopiedAssetsResult {
  copiedFiles: number;
  reusedFiles: number;
}

export interface WorkspaceImageAsset {
  path: string;
  relativePath: string;
  fileName: string;
  size: number;
  modifiedMillis: number | null;
  referenced: boolean;
  referenceDocuments: string[];
}

export interface WorkspaceImageScanResult {
  assets: WorkspaceImageAsset[];
  scannedDocuments: number;
  skippedLargeDocuments: number;
}



export interface WorkspaceImageRenameRecoveryItem {
  transactionId: string;
  phase: string;
  documentCount: number;
}

export interface WorkspaceMarkdownUpdate {
  path: string;
  originalContent: string;
  updatedContent: string;
  skippedReferences: number;
}

export interface WorkspaceImageRenamePreflightResult {
  documentCount: number;
  changedDocumentCount: number;
  totalOriginalBytes: number;
  sourceImagePath: string;
  destinationImagePath: string;
}

export interface WorkspaceImageRenameResult {
  transactionId: string;
  renamedImagePath: string;
  updatedDocumentCount: number;
}

export interface WorkspaceMarkdownSnapshot {
  path: string;
  relativePath: string;
  content: string;
  size: number;
  modifiedMillis: number;
}

export interface WorkspaceMarkdownSnapshotResult {
  documents: WorkspaceMarkdownSnapshot[];
  totalBytes: number;
}

const IMAGE_FILTERS = [
  {
    name: 'Images',
    extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg'],
  },
];

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function parentDirectory(filePath: string): string {
  const index = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  return index > 0 ? filePath.slice(0, index) : '';
}

export const imageService = {
  async scanWorkspaceImageAssets(workspacePath: string): Promise<WorkspaceImageScanResult> {
    if (!isTauriRuntime()) {
      throw new Error('仅 Tauri 桌面端支持扫描工作空间图片资源');
    }
    return invoke<WorkspaceImageScanResult>('scan_workspace_image_assets', {
      rootPath: workspacePath,
    });
  },

  async inspectWorkspaceImageRenameTransactions(workspacePath: string): Promise<WorkspaceImageRenameRecoveryItem[]> {
    if (!isTauriRuntime()) {
      throw new Error('仅 Tauri 桌面端支持检查图片重命名事务');
    }
    return invoke<WorkspaceImageRenameRecoveryItem[]>('inspect_workspace_image_rename_transactions', {
      rootPath: workspacePath,
    });
  },

  async recoverWorkspaceImageRenameTransactions(workspacePath: string): Promise<WorkspaceImageRenameRecoveryItem[]> {
    if (!isTauriRuntime()) {
      throw new Error('仅 Tauri 桌面端支持恢复图片重命名事务');
    }
    return invoke<WorkspaceImageRenameRecoveryItem[]>('recover_workspace_image_rename_transactions', {
      rootPath: workspacePath,
    });
  },

  async snapshotWorkspaceMarkdownDocuments(workspacePath: string): Promise<WorkspaceMarkdownSnapshotResult> {
    if (!isTauriRuntime()) {
      throw new Error('仅 Tauri 桌面端支持读取工作空间文档快照');
    }
    return invoke<WorkspaceMarkdownSnapshotResult>('snapshot_workspace_markdown_documents', {
      rootPath: workspacePath,
    });
  },


  async preflightWorkspaceImageRename(
    workspacePath: string,
    imagePath: string,
    newFileName: string,
    updates: WorkspaceMarkdownUpdate[],
  ): Promise<WorkspaceImageRenamePreflightResult> {
    if (!isTauriRuntime()) {
      throw new Error('仅 Tauri 桌面端支持工作空间图片重命名事务预检');
    }
    return invoke<WorkspaceImageRenamePreflightResult>('preflight_workspace_image_rename', {
      rootPath: workspacePath,
      imagePath,
      newFileName,
      updates,
    });
  },

  async renameWorkspaceImageAsset(workspacePath: string, imagePath: string, newFileName: string): Promise<string> {
    if (!isTauriRuntime()) {
      throw new Error('仅 Tauri 桌面端支持重命名图片资源');
    }
    return invoke<string>('rename_workspace_image_asset', {
      rootPath: workspacePath,
      imagePath,
      newFileName,
    });
  },

  async executeWorkspaceImageRename(
    workspacePath: string,
    imagePath: string,
    newFileName: string,
    updates: WorkspaceMarkdownUpdate[],
  ): Promise<WorkspaceImageRenameResult> {
    if (!isTauriRuntime()) {
      throw new Error('仅 Tauri 桌面端支持工作空间图片重命名事务');
    }
    return invoke<WorkspaceImageRenameResult>('execute_workspace_image_rename', {
      rootPath: workspacePath,
      imagePath,
      newFileName,
      updates,
    });
  },

  async moveWorkspaceImageAssetToTrash(workspacePath: string, imagePath: string): Promise<EntryDeleteOutcome> {
    if (!isTauriRuntime()) {
      throw new Error('仅 Tauri 桌面端支持删除工作空间图片资源');
    }
    return invoke<EntryDeleteOutcome>('move_workspace_image_asset_to_trash', {
      rootPath: workspacePath,
      imagePath,
    });
  },

  /** Explicit fallback used only after the user confirms permanent deletion. */
  async deleteWorkspaceImageAsset(workspacePath: string, imagePath: string): Promise<EntryDeleteOutcome> {
    if (!isTauriRuntime()) {
      throw new Error('仅 Tauri 桌面端支持删除工作空间图片资源');
    }
    return invoke<EntryDeleteOutcome>('delete_workspace_image_asset', {
      rootPath: workspacePath,
      imagePath,
    });
  },

  async copyDocumentAssetsForSaveAs(
    sourceDocPath: string | null,
    workspacePath: string,
    targetDocPath: string,
  ): Promise<CopiedAssetsResult> {
    if (!isTauriRuntime()) {
      return { copiedFiles: 0, reusedFiles: 0 };
    }
    return invoke<CopiedAssetsResult>('copy_document_assets_for_save_as', {
      sourceDocPath,
      workspacePath: workspacePath || null,
      targetDocPath,
    });
  },

  async saveClipboardImage(
    file: File,
    docPath: string | null,
    workspacePath: string,
  ): Promise<SavedImageResult> {
    if (!isTauriRuntime()) {
      throw new Error('仅 Tauri 桌面端支持保存本地图片附件');
    }
    const buffer = await file.arrayBuffer();
    const bytes = Array.from(new Uint8Array(buffer));
    const fileName = file.name || `pasted-${Date.now()}.png`;
    return invoke<SavedImageResult>('save_image_bytes', {
      bytes,
      fileName,
      docPath,
      workspacePath: workspacePath || null,
    });
  },

  async importImageFromPath(
    sourcePath: string,
    docPath: string | null,
    workspacePath: string,
  ): Promise<SavedImageResult> {
    if (!isTauriRuntime()) {
      throw new Error('仅 Tauri 桌面端支持导入本地图片');
    }
    return invoke<SavedImageResult>('copy_image_to_assets', {
      sourcePath,
      docPath,
      workspacePath: workspacePath || null,
    });
  },

  async downloadRemoteImage(
    url: string,
    docPath: string | null,
    workspacePath: string,
  ): Promise<SavedImageResult> {
    if (!isTauriRuntime()) {
      throw new Error('仅 Tauri 桌面端支持下载网页图片到本地附件');
    }
    return invoke<SavedImageResult>('download_remote_image_to_assets', {
      url,
      docPath,
      workspacePath: workspacePath || null,
    });
  },

  async resolveImageForExport(
    url: string,
    documentPath: string | null,
    workspacePath: string,
  ): Promise<string | null> {
    if (!isTauriRuntime()) {
      return null;
    }
    const baseDir = documentPath ? parentDirectory(documentPath) : workspacePath;
    const absolutePath = resolveLocalImagePath(url, baseDir);
    if (!absolutePath) {
      return null;
    }
    try {
      return await invoke<string>('read_image_as_data_url', { path: absolutePath });
    } catch {
      // Leave the original source untouched when a referenced image cannot be read.
      return null;
    }
  },

  async pickAndImportImage(
    docPath: string | null,
    workspacePath: string,
  ): Promise<SavedImageResult | null> {
    if (!isTauriRuntime()) {
      return null;
    }
    const selected = await open({
      multiple: false,
      directory: false,
      filters: IMAGE_FILTERS,
    });
    if (!selected || Array.isArray(selected)) {
      return null;
    }
    return this.importImageFromPath(selected, docPath, workspacePath);
  },
};
