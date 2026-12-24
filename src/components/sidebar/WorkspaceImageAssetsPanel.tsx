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
        setError('检测到未完成的图片重命名事务。为保护文档和图片，已暂停资源管理操作；请先处理事务恢复。');
        return;
      }
      const result = await imageService.scanWorkspaceImageAssets(workspacePath);
      setScan(result);
    } catch (cause) {
      setScan(null);
      setError(cause instanceof Error ? cause.message : '扫描图片资源失败');
    } finally {
      setLoading(false);
    }
  }, [workspacePath]);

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
      title: '恢复图片重命名事务',
      message: `检测到 ${pendingTransactions.length} 个未完成的图片重命名事务。将根据事务阶段恢复未完成操作或完成已提交事务的清理；若发现文件被外部修改或恢复材料异常，会停止并保留现场。是否继续？`,
      confirmLabel: '继续恢复',
    });
    if (!confirmed) return;
    setRecovering(true);
    setError(null);
    try {
      const results = await imageService.recoverWorkspaceImageRenameTransactions(workspacePath);
      setPendingTransactions([]);
      setError(
        results.length > 0
          ? `恢复处理完成：${results.map((item) => `${item.transactionId}（${item.phase}）`).join('；')}`
          : '没有需要恢复的事务。',
      );
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '恢复图片重命名事务失败；恢复材料已保留');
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
        setError(`图片已导入：${result.markdownPath}。但自动复制失败，请手动复制 Markdown 引用：${markdownReference}`);
      }
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '导入图片失败');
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
    const invalid = validateEntryName(nextName);
    if (invalid) {
      setError(invalid);
      setRenamingPath(null);
      return;
    }
    if (!nextName.includes('.')) {
      setError('请保留图片扩展名（例如 .png）');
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
            throw new Error(`文档存在未保存修改或外部版本冲突，请先处理后重试：${document.relativePath}`);
          }
          if (document.path.toLowerCase() === activeDocumentPath?.toLowerCase() && document.content !== activeMarkdown) {
            throw new Error(`当前文档内容与磁盘版本不一致，请先保存或重新加载：${document.relativePath}`);
          }

          const newImagePath = path.replace(/[^\\/]+$/, nextName.trim());
          const plan = planMarkdownImageReferenceRename(document.content, document.path, path, newImagePath);
          if (plan.skippedReferences > 0) {
            throw new Error(`文档包含无法安全定位的图片引用，已中止重命名：${document.relativePath}`);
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
          throw new Error('资源清单认为该图片可能已被引用，但未找到可精确重写的引用。为避免断链，未执行重命名。');
        }

        const preflight = await imageService.preflightWorkspaceImageRename(workspacePath, path, nextName.trim(), updates);
        const preview = affected.map((item) => `• ${item.path}（${item.count} 处引用）`).join('\n');
        const confirmed = await appDialog.confirm({
          title: '重命名已引用图片',
          message: `即将重命名已引用图片：\n${fileName} → ${nextName.trim()}\n\n将更新 ${preflight.changedDocumentCount} 个文档，共 ${totalEdits} 处引用：\n${preview}\n\n系统会先准备备份和恢复日志，再执行可回滚提交。期间请勿关闭应用或修改这些文件。是否继续？`,
          confirmLabel: '继续重命名',
        });
        if (!confirmed) return;

        const result = await imageService.executeWorkspaceImageRename(workspacePath, path, nextName.trim(), updates);
        await onDocumentsUpdated(updates.filter((item) => item.originalContent !== item.updatedContent));
        setRenameMessage(`重命名事务已完成：更新 ${result.updatedDocumentCount} 个文档，事务编号 ${result.transactionId}`);
      }
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '重命名图片失败');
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
          kindLabel: '图片',
          affectedTabCount: 0,
          dirtyTabCount: 0,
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
      setError(cause instanceof Error ? cause.message : '删除图片失败');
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
    <section className="workspace-image-assets" aria-label="图片资源管理" data-context-menu="image-panel">
      <div className="image-assets-toolbar">
        <div className="image-assets-count">
          {scan ? `共 ${scan.assets.length} 张图片` : '图片资源'}
        </div>
        <div className="image-assets-toolbar-actions">
          <button type="button" className="image-assets-import" onClick={() => void handleImport()} disabled={!workspacePath || importing || renamingPath !== null || deletingPath !== null || pendingTransactions.length > 0} title="导入图片到当前文档的 assets 目录">
            <Upload size={13} />
            {importing ? '导入中…' : '导入图片'}
          </button>
          <button type="button" className="panel-close-btn" onClick={() => void refresh()} disabled={loading || importing || renamingPath !== null || deletingPath !== null} title="重新扫描">
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      {loading && <div className="workspace-search-notice" role="status">正在扫描工作空间图片…</div>}
      {error && <div className="image-assets-error" role="alert">{error}</div>}
      {pendingTransactions.length > 0 && (
        <div className="image-assets-warning" role="alert">
          <div>发现 {pendingTransactions.length} 个未完成事务，当前工作空间的图片扫描、删除和重命名已锁定。</div>
          <div className="image-assets-toolbar-actions">
            <button
              type="button"
              className="image-assets-import"
              onClick={() => void handleRecoverTransactions()}
              disabled={recovering || loading}
            >
              {recovering ? '恢复中…' : '恢复到操作前状态'}
            </button>
          </div>
          {pendingTransactions.map((item) => (
            <div className="image-assets-missing-row" key={item.transactionId}>
              <code>{item.transactionId}</code>
              <span>{item.phase} · {item.documentCount} 个文档</span>
            </div>
          ))}
        </div>
      )}
      {renameMessage && (
        <div className="image-assets-import-success" role="status">{renameMessage}</div>
      )}
      {copiedPath && (
        <div className="image-assets-import-success" role="status">
          <Check size={13} /> 已导入并复制 Markdown 引用：<code>{copiedPath}</code>
        </div>
      )}

      {scan && (
        <>
          <div className="image-assets-summary">
            <span>已检查 {scan.scannedDocuments} 个文档</span>
            <span>{scan.skippedLargeDocuments > 0 ? `跳过大文件 ${scan.skippedLargeDocuments} 个` : '文档扫描完整'}</span>
          </div>
          {scan.skippedLargeDocuments > 0 && (
            <div className="image-assets-warning">
              存在超过 5 MiB 的文档，引用检查可能不完整。为避免误删，当前禁止删除图片。
            </div>
          )}

          {audit && audit.missing.length > 0 && (
            <div className="image-assets-missing">
              <div className="panel-section-label">当前文档缺失引用（{audit.missing.length}）</div>
              {audit.missing.map((item, index) => (
                <div className="image-assets-missing-row" key={`${item.line}:${item.destination}:${index}`}>
                  <span>第 {item.line} 行</span>
                  <code title={item.destination}>{item.destination}</code>
                </div>
              ))}
            </div>
          )}

          <div className="image-assets-filters" role="group" aria-label="图片筛选">
            <button type="button" className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>全部</button>
            <button type="button" className={filter === 'referenced' ? 'active' : ''} onClick={() => setFilter('referenced')}>可能已引用</button>
            <button type="button" className={filter === 'unused' ? 'active' : ''} onClick={() => setFilter('unused')}>未检测到引用</button>
          </div>

          {visibleAssets.length === 0 ? (
            <div className="empty-panel-hint"><Image size={20} /><p>没有符合条件的图片资源。</p></div>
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
                        ariaLabel="重命名图片"
                        onCommit={(next) => void commitRename(asset.path, asset.fileName, asset.referenced, next)}
                        onCancel={() => setRenamingPath(null)}
                      />
                    ) : (
                      <div className="image-asset-name" title={asset.relativePath}>{asset.fileName}</div>
                    )}
                    <div className="image-asset-meta">{asset.relativePath} · {formatBytes(asset.size)}</div>
                    <div className={asset.referenced ? 'image-asset-status referenced' : 'image-asset-status unused'}>
                      {asset.referenced ? `可能已引用 · ${asset.referenceDocuments.length} 个文档` : '未检测到引用'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="image-asset-rename"
                    title={asset.referenced ? '重命名并同步更新工作空间引用' : '重命名未引用图片'}
                    disabled={scan.skippedLargeDocuments > 0 || importing || renamingPath !== null || deletingPath !== null || pendingTransactions.length > 0}
                    onClick={() => startRename(asset.path)}
                  >
                    <Pencil size={13} />
                  </button>
                  {!asset.referenced && (
                    <button
                      type="button"
                      className="image-asset-delete"
                      title="将未引用图片移到回收站"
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
