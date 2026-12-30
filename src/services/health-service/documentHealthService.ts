import { fileService, type FileTreeNode } from '../file-service/fileService';
import { imageService } from '../image-service/imageService';
import {
  analyzeDocumentHealth,
  analyzeWorkspaceHealth,
  DEFAULT_MAX_HEALTH_DOCUMENTS,
  DEFAULT_MAX_HEALTH_ISSUES,
  type DocumentHealthReport,
} from '../../features/health/documentHealth';
import { useSettingsStore } from '../../stores/settingsStore';
import { translate } from '../../i18n';

const MAX_HEALTH_DOCUMENT_BYTES = 5 * 1024 * 1024;
const MARKDOWN_EXTENSION_PATTERN = /\.(?:md|markdown|mdown|txt)$/i;

function errorMessage(cause: unknown, fallback: string): string {
  if (cause instanceof Error && cause.message) return cause.message;
  if (typeof cause === 'string' && cause.trim()) return cause;
  return fallback;
}

function normalizeKey(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function collectWorkspaceFilePaths(nodes: FileTreeNode[], result: string[] = []): string[] {
  for (const node of nodes) {
    if (node.isDir) {
      if (node.children) collectWorkspaceFilePaths(node.children, result);
    } else {
      result.push(node.path);
    }
  }
  return result;
}

async function fileExistsOnDisk(path: string): Promise<boolean> {
  try {
    const metadata = await fileService.getFileMetadataStrict(path);
    return metadata !== null;
  } catch {
    return false;
  }
}

export interface HealthScanDocumentInput {
  filePath: string | null;
  markdown: string;
  workspacePath: string | null;
}

export interface HealthScanWorkspaceInput {
  workspacePath: string;
  openDocuments?: Array<{ path: string; content: string }>;
  signal?: AbortSignal;
  onProgress?: (processed: number, total: number) => void;
  maxIssues?: number;
  maxDocuments?: number;
}

export const documentHealthService = {
  isDesktop(): boolean {
    return fileService.isDesktop();
  },

  async scanDocument(input: HealthScanDocumentInput): Promise<DocumentHealthReport> {
    const language = useSettingsStore.getState().language;
    if (!fileService.isDesktop()) {
      throw new Error(translate(language, 'healthDialog.desktopOnlyDocument'));
    }
    if (!input.filePath) {
      throw new Error(translate(language, 'healthDialog.documentUnsaved'));
    }
    try {
      const result = await analyzeDocumentHealth(input.filePath, input.markdown, {
        workspacePath: input.workspacePath,
        assetPaths: [],
        fileExists: fileExistsOnDisk,
        extensions: useSettingsStore.getState().extensions,
        language,
      });
      return {
        issues: result.issues,
        stats: {
          scannedDocuments: 1,
          skippedLargeDocuments: 0,
          skippedUnreadableDocuments: 0,
          skippedOverLimitDocuments: 0,
          scannedLinks: result.scannedLinks,
          scannedImages: result.scannedImages,
          truncated: false,
          cancelled: result.cancelled,
        },
      };
    } catch (cause) {
      throw new Error(errorMessage(cause, translate(language, 'healthDialog.documentScanFailed')));
    }
  },

  async scanWorkspace(input: HealthScanWorkspaceInput): Promise<DocumentHealthReport> {
    const language = useSettingsStore.getState().language;
    if (!fileService.isDesktop()) {
      throw new Error(translate(language, 'healthDialog.desktopOnlyWorkspace'));
    }
    if (!input.workspacePath) {
      throw new Error(translate(language, 'healthDialog.workspaceRequired'));
    }
    const maxDocuments = Math.max(1, input.maxDocuments ?? DEFAULT_MAX_HEALTH_DOCUMENTS);
    const maxIssues = Math.max(1, input.maxIssues ?? DEFAULT_MAX_HEALTH_ISSUES);
    const signal = input.signal;

    let allFilePaths: string[];
    let imageScan: Awaited<ReturnType<typeof imageService.scanWorkspaceImageAssets>>;
    try {
      const tree = await fileService.listWorkspaceTree(input.workspacePath);
      allFilePaths = collectWorkspaceFilePaths(tree);
      if (signal?.aborted) {
        return {
          issues: [],
          stats: {
            scannedDocuments: 0,
            skippedLargeDocuments: 0,
            skippedUnreadableDocuments: 0,
            skippedOverLimitDocuments: 0,
            scannedLinks: 0,
            scannedImages: 0,
            truncated: false,
            cancelled: true,
          },
        };
      }
      imageScan = await imageService.scanWorkspaceImageAssets(input.workspacePath);
    } catch (cause) {
      throw new Error(errorMessage(cause, translate(language, 'healthDialog.workspaceScanFailed')));
    }

    if (signal?.aborted) {
      return {
        issues: [],
        stats: {
          scannedDocuments: 0,
          skippedLargeDocuments: 0,
          skippedUnreadableDocuments: 0,
          skippedOverLimitDocuments: 0,
          scannedLinks: 0,
          scannedImages: 0,
          truncated: false,
          cancelled: true,
        },
      };
    }

    const markdownPaths = allFilePaths
      .filter((path) => MARKDOWN_EXTENSION_PATTERN.test(path))
      .sort((left, right) => left.toLowerCase().localeCompare(right.toLowerCase()));
    const limitedPaths = markdownPaths.slice(0, maxDocuments);
    const skippedOverLimitDocuments = Math.max(0, markdownPaths.length - limitedPaths.length);

    const openContent = new Map<string, string>();
    for (const document of input.openDocuments ?? []) {
      openContent.set(normalizeKey(document.path), document.content);
    }

    const documents: Array<{ filePath: string; content: string }> = [];
    let skippedLargeDocuments = 0;
    let skippedUnreadableDocuments = 0;
    let cancelledDuringRead = false;

    for (let index = 0; index < limitedPaths.length; index += 1) {
      if (signal?.aborted) {
        cancelledDuringRead = true;
        break;
      }
      const path = limitedPaths[index];
      const memoryContent = openContent.get(normalizeKey(path));
      if (memoryContent !== undefined) {
        documents.push({ filePath: path, content: memoryContent });
        input.onProgress?.(index + 1, limitedPaths.length);
        continue;
      }
      try {
        const metadata = await fileService.getFileMetadataStrict(path);
        if (signal?.aborted) {
          cancelledDuringRead = true;
          break;
        }
        if (!metadata) {
          skippedUnreadableDocuments += 1;
        } else if (metadata.size > MAX_HEALTH_DOCUMENT_BYTES) {
          skippedLargeDocuments += 1;
        } else {
          const content = await fileService.readMarkdownFile(path);
          if (signal?.aborted) {
            cancelledDuringRead = true;
            break;
          }
          documents.push({ filePath: path, content });
        }
      } catch {
        skippedUnreadableDocuments += 1;
      }
      input.onProgress?.(index + 1, limitedPaths.length);
    }

    return analyzeWorkspaceHealth({
      workspacePath: input.workspacePath,
      documents,
      workspaceFilePaths: allFilePaths,
      assets: imageScan.assets.map((asset) => ({
        path: asset.path,
        relativePath: asset.relativePath,
        referenced: asset.referenced,
      })),
      fileExists: fileExistsOnDisk,
      extensions: useSettingsStore.getState().extensions,
      language,
      maxIssues,
      signal: cancelledDuringRead ? undefined : signal,
      skippedLargeDocuments: Math.max(skippedLargeDocuments, imageScan.skippedLargeDocuments),
      skippedUnreadableDocuments,
      skippedOverLimitDocuments,
      cancelled: cancelledDuringRead,
    });
  },
};
