import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { computeLineDiff } from '../../features/history/lineDiff';
import {
  documentHistoryService,
  reasonLabel,
  type DocumentHistoryEntry,
} from '../../services/history-service/documentHistoryService';

type DocumentHistoryDialogProps = {
  open: boolean;
  filePath: string | null;
  currentContent: string;
  onClose: () => void;
  onRestore: (content: string) => Promise<void>;
  onSaveAs: (content: string) => Promise<void>;
};

function formatTimestamp(seconds: number): string {
  return new Date(seconds * 1000).toLocaleString('zh-CN', { hour12: false });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const DocumentHistoryDialog = memo(function DocumentHistoryDialog({
  open,
  filePath,
  currentContent,
  onClose,
  onRestore,
  onSaveAs,
}: DocumentHistoryDialogProps) {
  const [entries, setEntries] = useState<DocumentHistoryEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewContent, setPreviewContent] = useState<string>('');
  const [previousContent, setPreviousContent] = useState<string | null>(null);
  const [view, setView] = useState<'preview' | 'previous' | 'current'>('previous');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const selectedIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open || !filePath) return;
    let active = true;
    setLoading(true);
    setError(null);
    setSelectedId(null);
    selectedIdRef.current = null;
    setPreviewContent('');
    setPreviousContent(null);
    setView('previous');
    void (async () => {
      try {
        const list = await documentHistoryService.list(filePath);
        if (!active) return;
        setEntries(list);
        const first = list[0];
        if (!first) return;
        setSelectedId(first.id);
        selectedIdRef.current = first.id;
        const older = list[1] ?? null;
        const [content, olderContent] = await Promise.all([
          documentHistoryService.read(first.id),
          older ? documentHistoryService.read(older.id) : Promise.resolve<string | null>(null),
        ]);
        if (!active || selectedIdRef.current !== first.id) return;
        setPreviewContent(content);
        setPreviousContent(olderContent);
      } catch (caught) {
        if (active) setError(caught instanceof Error ? caught.message : '读取本地历史失败');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [open, filePath]);

  const handleSelect = (entry: DocumentHistoryEntry) => {
    const index = entries.findIndex((item) => item.id === entry.id);
    const older = index >= 0 ? entries[index + 1] ?? null : null;
    setSelectedId(entry.id);
    selectedIdRef.current = entry.id;
    setError(null);
    setPreviousContent(null);
    void Promise.all([
      documentHistoryService.read(entry.id),
      older ? documentHistoryService.read(older.id) : Promise.resolve<string | null>(null),
    ])
      .then(([content, olderContent]) => {
        if (selectedIdRef.current !== entry.id) return;
        setPreviewContent(content);
        setPreviousContent(olderContent);
      })
      .catch((caught: unknown) => {
        setError(caught instanceof Error ? caught.message : '读取所选快照失败');
      });
  };

  const selectedIndex = entries.findIndex((entry) => entry.id === selectedId);
  const hasPrevious = selectedIndex >= 0 && selectedIndex < entries.length - 1;

  const diff = useMemo(
    () =>
      view === 'current'
        ? computeLineDiff(previewContent, currentContent)
        : computeLineDiff(previousContent ?? '', previewContent),
    [view, previewContent, previousContent, currentContent],
  );

  if (!open) return null;

  const selected = entries.find((entry) => entry.id === selectedId) ?? null;

  const renderDiffLines = () => (
    <div className="history-diff">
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
  );

  const summaryText = () => {
    if (view === 'previous') {
      if (!hasPrevious) return '最早快照';
      if (previousContent === null) return '正在读取上一版本…';
      if (diff.added === 0 && diff.removed === 0) return '与上一版本一致';
      return `+${diff.added} / -${diff.removed}（相较上一版本）${
        diff.truncated ? '（已截断大范围差异）' : ''
      }`;
    }
    if (diff.added === 0 && diff.removed === 0) return '与当前文档一致';
    return `+${diff.added} / -${diff.removed}${diff.truncated ? '（已截断大范围差异）' : ''}`;
  };

  const handleAction = async (action: (content: string) => Promise<void>) => {
    if (!selected || busy) return;
    setBusy(true);
    try {
      const content = await documentHistoryService.read(selected.id);
      await action(content);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '操作失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card history-dialog-card"
        role="dialog"
        aria-modal="true"
        aria-label="本地历史"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h3>本地历史{selected?.fileName ? ` · ${selected.fileName}` : ''}</h3>
          <button type="button" className="panel-close-btn" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body history-dialog-body">
          {!filePath ? (
            <p className="empty-panel-hint">请先打开一个已保存的本地文档。</p>
          ) : (
            <div className="history-dialog-grid">
              <div className="history-list" aria-label="历史快照列表">
                {loading ? <p className="empty-panel-hint">正在加载本地历史…</p> : null}
                {!loading && entries.length === 0 ? (
                  <p className="empty-panel-hint">暂无历史快照，保存文档后会自动记录。</p>
                ) : null}
                {entries.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={`history-item ${entry.id === selectedId ? 'selected' : ''}`}
                    onClick={() => handleSelect(entry)}
                  >
                    <span className="history-item-time">{formatTimestamp(entry.createdAt)}</span>
                    <span className="history-item-meta">
                      {reasonLabel(entry.reason)} · {formatBytes(entry.sizeBytes)}
                    </span>
                  </button>
                ))}
              </div>
              <div className="history-preview">
                <div className="history-preview-toolbar">
                  <div className="history-preview-tabs" role="group" aria-label="预览模式">
                    <button
                      type="button"
                      className={view === 'preview' ? 'active' : ''}
                      onClick={() => setView('preview')}
                    >
                      快照内容
                    </button>
                    <button
                      type="button"
                      className={view === 'previous' ? 'active' : ''}
                      onClick={() => setView('previous')}
                    >
                      与上一版本对比
                    </button>
                    <button
                      type="button"
                      className={view === 'current' ? 'active' : ''}
                      onClick={() => setView('current')}
                    >
                      与当前文档对比
                    </button>
                  </div>
                  {selected && view !== 'preview' && (
                    <span className="history-diff-summary">{summaryText()}</span>
                  )}
                </div>
                {error ? <p className="history-error" role="alert">{error}</p> : null}
                {selected ? (
                  view === 'preview' ? (
                    <pre className="history-content">{previewContent}</pre>
                  ) : view === 'previous' && !hasPrevious ? (
                    <p className="empty-panel-hint">这是最早的历史快照，没有更早版本可对比。</p>
                  ) : view === 'previous' && previousContent === null ? (
                    <p className="empty-panel-hint">正在读取上一版本…</p>
                  ) : (
                    renderDiffLines()
                  )
                ) : (
                  <p className="empty-panel-hint">选择左侧快照以预览或对比。</p>
                )}
                <div className="history-actions">
                  <button
                    type="button"
                    className="secondary-btn"
                    disabled={!selected || busy}
                    onClick={() => void handleAction(onSaveAs)}
                  >
                    另存为
                  </button>
                  <button
                    type="button"
                    className="primary-btn"
                    disabled={!selected || busy}
                    onClick={() => void handleAction(onRestore)}
                  >
                    恢复此版本
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
