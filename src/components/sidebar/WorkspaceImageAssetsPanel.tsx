import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useState } from 'react';
import { Check, Image, Pencil, RefreshCw, Trash2, Upload } from 'lucide-react';
import { convertFileSrc } from '@tauri-apps/api/core';
import {
  imageService,
  type WorkspaceImageRenameRecoveryItem,
  type WorkspaceImageScanResult,
  type WorkspaceMarkdownUpdate,
} from '../../services/image-service/imageService';
import { auditMarkdownImageAssets } from '../../features/image-assets/imageAssetAudit';
import { planMarkdownImageReferenceRename } from '../../features/image-assets/imageAssetRenamePlanner';
import { appDialog } from '../dialogs/appDialogStore';
import { runDeleteEntryFlow } from '../../services/file-service/fileDeleteFlow';
import { InlineEditInput } from '../common/InlineEditInput';
import { validateEntryName } from '../../features/workspace/entryName';
import { useI18n } from '../../i18n/useI18n';

interface OpenWorkspaceDocument {
  path: string;
  dirty: boolean;
  externalModified: boolean;
}

interface WorkspaceImageAssetsPanelProps {
  workspacePath: string;
  activeMarkdown: string;
  activeDocumentPath: string | null;
  openDocuments: OpenWorkspaceDocument[];
  onDocumentsUpdated: (updates: WorkspaceMarkdownUpdate[]) => Promise<void>;
}

export interface WorkspaceImageAssetsPanelHandle {
  startRename: (path: string) => void;
  deleteAsset: (path: string, fileName: string) => Promise<void>;
  importImage: () => Promise<void>;
  refresh: () => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const WorkspaceImageAssetsPanel = forwardRef<WorkspaceImageAssetsPanelHandle, WorkspaceImageAssetsPanelProps>(function WorkspaceImageAssetsPanel({
  workspacePath,
  activeMarkdown,
  activeDocumentPath,
  openDocuments,
  onDocumentsUpdated,
}, ref) {
  const { language, t } = useI18n();
  const [scan, setScan] = useState<WorkspaceImageScanResult | null>(null);
  const [pendingTransactions, setPendingTransactions] = useState<WorkspaceImageRenameRecoveryItem[]>([]);
  const [recovering, setRecovering] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'unused' | 'referenced'>('all');
  const [deletingPath, setDeletingPath] = useState<string | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [renameMessage, setRenameMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!workspacePath) return;
    setLoading(true);
    setError(null);
    try {
      const transactions = await imageService.inspectWorkspaceImageRenameTransactions(workspacePath);
      setPendingTransactions(transactions);
      if (transactions.length > 0) {
        setScan(null);
        setError(t('images.errorPendingLock'));
        return;
      }
      const result = await imageService.scanWorkspaceImageAssets(workspacePath);
      setScan(result);
    } catch (cause) {
      setScan(null);
      setError(cause instanceof Error ? cause.message : t('images.errorScanFailed'));
    } finally {
      setLoading(false);
    }
  }, [t, workspacePath]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const audit = useMemo(() => {
    if (!scan || !activeDocumentPath) return null;
    return auditMarkdownImageAssets(
      activeMarkdown,
      activeDocumentPath,
      workspacePath,
      scan.assets.map((asset) => asset.path),
    );
  }, [activeMarkdown, activeDocumentPath, scan, workspacePath]);

  const visibleAssets = useMemo(() => {
    if (!scan) return [];
    return scan.assets.filter((asset) => (
      filter === 'all' || (filter === 'unused' ? !asset.referenced : asset.referenced)
    ));
  }, [filter, scan]);

  const handleRecoverTransactions = async () => {
    if (!workspacePath || recovering || pendingTransactions.length === 0) return;
    const confirmed = await appDialog.confirm({
      title: t('images.recoverTitle'),
      message: t('images.recoverMessage', { count: pendingTransactions.length }),
      confirmLabel: t('images.recoverConfirm'),
    });
    if (!confirmed) return;
    setRecovering(true);
    setError(null);
    try {
      const results = await imageService.recoverWorkspaceImageRenameTransactions(workspacePath);
      setPendingTransactions([]);
      setError(
        results.length > 0
          ? t('images.recoverDone', {
              items: results
                .map((item) => t('images.recoverItem', { id: item.transactionId, phase: item.phase }))
                .join('；'),
            })
          : t('images.recoverNothing'),
      );
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('images.recoverFailed'));
      try {
        setPendingTransactions(await imageService.inspectWorkspaceImageRenameTransactions(workspacePath));
      } catch {
        // Keep the original recovery error visible when the journal itself is unreadable.
      }
    } finally {
      setRecovering(false);
    }
  };

  const handleImport = async () => {
    if (!workspacePath || importing) return;
    setImporting(true);
    setError(null);
    setCopiedPath(null);
    try {
      const result = await imageService.pickAndImportImage(activeDocumentPath, workspacePath);
      if (!result) return;
      const encodedPath = result.markdownPath.split(/[\\/]/).map((segment) => encodeURIComponent(segment)).join('/');
      const markdownReference = `![](${encodedPath})`;
      try {
        await navigator.clipboard.writeText(markdownReference);
        setCopiedPath(result.markdownPath);
      } catch {
        setError(
          t('images.importCopyFailed', {
            path: result.markdownPath,
            reference: markdownReference,
          }),
        );
      }
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('images.importFailed'));
    } finally {
      setImporting(false);
    }
  };

  const startRename = (path: string) => {
    setRenamingPath(path);
    setError(null);
    setRenameMessage(null);
  };

  const commitRename = async (path: string, fileName: string, referenced: boolean, rawName: string) => {
    const nextName = rawName.trim();
    if (!nextName || nextName === fileName) {
      setRenamingPath(null);
      return;
    }
    const invalid = validateEntryName(nextName, language);
    if (invalid) {
      setError(invalid);
      setRenamingPath(null);
      return;
    }
    if (!nextName.includes('.')) {
      setError(t('images.keepExtension'));
      setRenamingPath(null);
      return;
    }
    setRenamingPath(path);
    setError(null);
    setRenameMessage(null);
    try {
      if (!referenced) {
        await imageService.renameWorkspaceImageAsset(workspacePath, path, nextName.trim());
      } else {
        const snapshot = await imageService.snapshotWorkspaceMarkdownDocuments(workspacePath);
        const updates: WorkspaceMarkdownUpdate[] = [];
        const affected: Array<{ path: string; count: number }> = [];
        let totalEdits = 0;

        for (const document of snapshot.documents) {
          const openDocument = openDocuments.find((item) => item.path.toLowerCase() === document.path.toLowerCase());
          if (openDocument?.dirty || openDocument?.externalModified) {
            throw new Error(t('images.dirtyDocumentError', { path: document.relativePath }));
          }
          if (document.path.toLowerCase() === activeDocumentPath?.toLowerCase() && document.content !== activeMarkdown) {
            throw new Error(t('images.activeMismatchError', { path: document.relativePath }));
          }

          const newImagePath = path.replace(/[^\\/]+$/, nextName.trim());
          const plan = planMarkdownImageReferenceRename(document.content, document.path, path, newImagePath);
          if (plan.skippedReferences > 0) {
            throw new Error(t('images.unsafeReferenceError', { path: document.relativePath }));
          }
          if (plan.edits.length > 0) {
            totalEdits += plan.edits.length;
            affected.push({ path: document.relativePath, count: plan.edits.length });
          }
          updates.push({
            path: document.path,
            originalContent: document.content,
            updatedContent: plan.updatedMarkdown,
            skippedReferences: plan.skippedReferences,
          });
        }

        if (totalEdits === 0) {
          throw new Error(t('images.noEditableRefError'));
        }

        const preflight = await imageService.preflightWorkspaceImageRename(workspacePath, path, nextName.trim(), updates);
        const preview = affected
          .map((item) => t('images.renamePreviewLine', { path: item.path, count: item.count }))
          .join('\n');
        const confirmed = await appDialog.confirm({
          title: t('images.renameReferencedTitle'),
          message: t('images.renameReferencedMessage', {
            from: fileName,
            to: nextName.trim(),
            documents: preflight.changedDocumentCount,
            edits: totalEdits,
            preview,
          }),
          confirmLabel: t('images.continueRename'),
        });
        if (!confirmed) return;

        const result = await imageService.executeWorkspaceImageRename(workspacePath, path, nextName.trim(), updates);
        await onDocumentsUpdated(updates.filter((item) => item.originalContent !== item.updatedContent));
        setRenameMessage(
          t('images.renameDone', {
            documents: result.updatedDocumentCount,
            transactionId: result.transactionId,
          }),
        );
      }
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('images.renameFailed'));
      try {
        setPendingTransactions(await imageService.inspectWorkspaceImageRenameTransactions(workspacePath));
      } catch {
        // Keep the original error visible.
      }
    } finally {
      setRenamingPath(null);
    }
  };

  const handleDelete = async (path: string, fileName: string) => {
    setDeletingPath(path);
    setError(null);
    try {
      const result = await runDeleteEntryFlow(
        {
          name: fileName,
          path,
          isDir: false,
          kindLabel: t('images.kindLabel'),
          affectedTabCount: 0,
          dirtyTabCount: 0,
          language,
        },
        {
          confirm: (options) => appDialog.confirm(options),
          moveToTrash: (imagePath) => imageService.moveWorkspaceImageAssetToTrash(workspacePath, imagePath),
          deletePermanently: (imagePath) => imageService.deleteWorkspaceImageAsset(workspacePath, imagePath),
          isBlockingError: () => true,
        },
      );
      if (result.status === 'cancelled') return;
      if (result.status === 'failed') {
        setError(result.message);
        return;
      }
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('images.deleteFailed'));
    } finally {
      setDeletingPath(null);
    }
  };

  useImperativeHandle(ref, () => ({
    startRename,
    deleteAsset: handleDelete,
    importImage: handleImport,
    refresh,
  }));

  return (
    <section className="workspace-image-assets" aria-label={t('images.aria')} data-context-menu="image-panel">
      <div className="image-assets-toolbar">
        <div className="image-assets-count">
          {scan ? t('images.count', { count: scan.assets.length }) : t('images.title')}
        </div>
        <div className="image-assets-toolbar-actions">
          <button type="button" className="image-assets-import" onClick={() => void handleImport()} disabled={!workspacePath || importing || renamingPath !== null || deletingPath !== null || pendingTransactions.length > 0} title={t('images.importTitle')}>
            <Upload size={13} />
            {importing ? t('images.importing') : t('images.import')}
          </button>
          <button
            type="button"
            className="panel-close-btn"
            onClick={() => void refresh()}
            disabled={loading || importing || renamingPath !== null || deletingPath !== null}
            title={t('images.rescanTitle')}
            aria-label={t('images.rescanTitle')}
          >
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      {loading && <div className="workspace-search-notice" role="status">{t('images.scanning')}</div>}
      {error && <div className="image-assets-error" role="alert">{error}</div>}
      {pendingTransactions.length > 0 && (
        <div className="image-assets-warning" role="alert">
          <div>{t('images.pendingNotice', { count: pendingTransactions.length })}</div>
          <div className="image-assets-toolbar-actions">
            <button
              type="button"
              className="image-assets-import"
              onClick={() => void handleRecoverTransactions()}
              disabled={recovering || loading}
            >
              {recovering ? t('images.recovering') : t('images.recoverAction')}
            </button>
          </div>
          {pendingTransactions.map((item) => (
            <div className="image-assets-missing-row" key={item.transactionId}>
              <code>{item.transactionId}</code>
              <span>{t('images.pendingRowMeta', { phase: item.phase, count: item.documentCount })}</span>
            </div>
          ))}
        </div>
      )}
      {renameMessage && (
        <div className="image-assets-import-success" role="status">{renameMessage}</div>
      )}
      {copiedPath && (
        <div className="image-assets-import-success" role="status">
          <Check size={13} /> {t('images.importedAndCopied')}<code>{copiedPath}</code>
        </div>
      )}

      {scan && (
        <>
          <div className="image-assets-summary">
            <span>{t('images.checkedDocuments', { count: scan.scannedDocuments })}</span>
            <span>
              {scan.skippedLargeDocuments > 0
                ? t('images.skippedLarge', { count: scan.skippedLargeDocuments })
                : t('images.scanComplete')}
            </span>
          </div>
          {scan.skippedLargeDocuments > 0 && (
            <div className="image-assets-warning">{t('images.largeWarning')}</div>
          )}

          {audit && audit.missing.length > 0 && (
            <div className="image-assets-missing">
              <div className="panel-section-label">{t('images.missingTitle', { count: audit.missing.length })}</div>
              {audit.missing.map((item, index) => (
                <div className="image-assets-missing-row" key={`${item.line}:${item.destination}:${index}`}>
                  <span>{t('images.lineNumber', { line: item.line })}</span>
                  <code title={item.destination}>{item.destination}</code>
                </div>
              ))}
            </div>
          )}

          <div className="image-assets-filters" role="group" aria-label={t('images.filterAria')}>
            <button type="button" className={filter === 'all' ? 'active' : ''} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>{t('images.filterAll')}</button>
            <button type="button" className={filter === 'referenced' ? 'active' : ''} aria-pressed={filter === 'referenced'} onClick={() => setFilter('referenced')}>{t('images.filterReferenced')}</button>
            <button type="button" className={filter === 'unused' ? 'active' : ''} aria-pressed={filter === 'unused'} onClick={() => setFilter('unused')}>{t('images.filterUnused')}</button>
          </div>

          {visibleAssets.length === 0 ? (
            <div className="empty-panel-hint"><Image size={20} /><p>{t('images.emptyFiltered')}</p></div>
          ) : (
            <div className="image-assets-list">
              {visibleAssets.map((asset) => (
                <article
                  className="image-asset-item"
                  key={asset.path}
                  data-context-menu="image-asset"
                  data-asset-path={asset.path}
                  data-asset-name={asset.fileName}
                  data-asset-referenced={asset.referenced ? 'true' : 'false'}
                >
                  <img src={convertFileSrc(asset.path)} alt="" loading="lazy" />
                  <div className="image-asset-info">
                    {renamingPath === asset.path ? (
                      <InlineEditInput
                        value={asset.fileName}
                        selectBaseName
                        ariaLabel={t('images.renameAria')}
                        onCommit={(next) => void commitRename(asset.path, asset.fileName, asset.referenced, next)}
                        onCancel={() => setRenamingPath(null)}
                      />
                    ) : (
                      <div className="image-asset-name" title={asset.relativePath}>{asset.fileName}</div>
                    )}
                    <div className="image-asset-meta">{asset.relativePath} · {formatBytes(asset.size)}</div>
                    <div className={asset.referenced ? 'image-asset-status referenced' : 'image-asset-status unused'}>
                      {asset.referenced
                        ? t('images.referencedMeta', { count: asset.referenceDocuments.length })
                        : t('images.unusedMeta')}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="image-asset-rename"
                    title={
                      asset.referenced
                        ? t('images.renameReferencedButtonTitle')
                        : t('images.renameUnusedTitle')
                    }
                    aria-label={
                      asset.referenced
                        ? t('images.renameReferencedButtonTitle')
                        : t('images.renameUnusedTitle')
                    }
                    disabled={scan.skippedLargeDocuments > 0 || importing || renamingPath !== null || deletingPath !== null || pendingTransactions.length > 0}
                    onClick={() => startRename(asset.path)}
                  >
                    <Pencil size={13} />
                  </button>
                  {!asset.referenced && (
                    <button
                      type="button"
                      className="image-asset-delete"
                      title={t('images.deleteTitle')}
                      aria-label={t('images.deleteTitle')}
                      disabled={scan.skippedLargeDocuments > 0 || importing || deletingPath !== null || renamingPath !== null || pendingTransactions.length > 0}
                      onClick={() => void handleDelete(asset.path, asset.fileName)}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
});
