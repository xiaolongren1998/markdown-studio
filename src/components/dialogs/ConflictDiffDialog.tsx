import { memo, useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { ExternalConflictAction } from '../../features/external-conflict/conflictState';
import { computeLineDiff } from '../../features/history/lineDiff';
import { fileService } from '../../services/file-service/fileService';

type ConflictDiffDialogProps = {
  open: boolean;
  filePath: string | null;
  fileName: string;
  localContent: string;
  lastSavedAt: number | null;
  actions: ExternalConflictAction[];
  onClose: () => void;
  onReloadDisk: () => void;
  onOverwriteDisk: () => void;
  onSaveAsCopy: () => void;
};

function formatTimestamp(value: number): string {
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ConflictDiffDialog = memo(function ConflictDiffDialog({
  open,
  filePath,
  fileName,
  localContent,
  lastSavedAt,
  actions,
  onClose,
  onReloadDisk,
  onOverwriteDisk,
  onSaveAsCopy,
}: ConflictDiffDialogProps) {
  const [diskContent, setDiskContent] = useState<string | null>(null);
  const [diskMtime, setDiskMtime] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !filePath) return;
    let active = true;
    setLoading(true);
    setError(null);
    setDiskContent(null);
    setDiskMtime(null);
    void (async () => {
      try {
        const disk = await fileService.readMarkdownFileWithMeta(filePath);
        if (!active) return;
        setDiskContent(disk.content);
        setDiskMtime(disk.mtime);
      } catch (caught) {
        if (active) {
          setError(caught instanceof Error ? caught.message : '读取磁盘版本失败');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [open, filePath]);

  const diff = useMemo(
    () => computeLineDiff(diskContent ?? '', localContent),
    [diskContent, localContent],
  );

  if (!open) return null;

  const diskBytes = diskContent === null ? 0 : new TextEncoder().encode(diskContent).byteLength;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card conflict-diff-card"
        role="dialog"
        aria-modal="true"
        aria-label="外部修改冲突差异"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h3>外部修改冲突 · {fileName}</h3>
          <button type="button" className="panel-close-btn" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body conflict-diff-body">
          {loading ? <p className="empty-panel-hint">正在读取磁盘版本…</p> : null}
          {error ? (
            <p className="history-error" role="alert">
              读取磁盘版本失败：{error}
            </p>
          ) : null}
          {!loading && !error && diskContent !== null ? (
            <>
              <div className="conflict-diff-meta">
                <span>
                  磁盘版本：{diskMtime ? formatTimestamp(diskMtime) : '未知时间'} ·{' '}
                  {formatBytes(diskBytes)}
                </span>
                <span>
                  编辑器版本：{lastSavedAt ? `上次保存于 ${formatTimestamp(lastSavedAt)}，` : ''}
                  有未保存修改
                </span>
                <span className="history-diff-summary">
                  本地新增 +{diff.added} / 删除 -{diff.removed}
                  {diff.truncated ? '（已截断大范围差异）' : ''}
                </span>
              </div>
              <div className="history-diff" aria-label="磁盘版本与编辑器版本差异（只读）">
                {diff.lines.map((line, index) => (
                  <div key={index} className={`history-diff-line ${line.kind}`}>
                    <span className="history-diff-gutter">{line.oldLine ?? ''}</span>
                    <span className="history-diff-gutter">{line.newLine ?? ''}</span>
                    <span className="history-diff-marker">
                      {line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '}
                    </span>
                    <span className="history-diff-text">{line.text || ' '}</span>
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </div>
        <div className="history-actions">
          <button type="button" className="secondary-btn" onClick={onClose}>
            关闭
          </button>
          {actions.includes('save-as-copy') && (
            <button type="button" className="secondary-btn" onClick={onSaveAsCopy}>
              另存为副本...
            </button>
          )}
          {actions.includes('reload-disk') && (
            <button
              type="button"
              className="secondary-btn"
              disabled={loading || Boolean(error)}
              onClick={onReloadDisk}
            >
              重新加载磁盘版本
            </button>
          )}
          {actions.includes('overwrite-disk') && (
            <button type="button" className="primary-btn" onClick={onOverwriteDisk}>
              覆盖磁盘
            </button>
          )}
        </div>
      </div>
    </div>
  );
});
