import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { computeLineDiff } from '../../features/history/lineDiff';
import {
  documentHistoryService,
  reasonLabel,
  type DocumentHistoryEntry,
} from '../../services/history-service/documentHistoryService';
import type { Language } from '../../types/settings';
import { useI18n } from '../../i18n/useI18n';
import { useDialogFocusTrap } from '../../utils/focusTrap';

type DocumentHistoryDialogProps = {
  open: boolean;
  filePath: string | null;
  currentContent: string;
  onClose: () => void;
  onRestore: (content: string) => Promise<void>;
  onSaveAs: (content: string) => Promise<void>;
};

function formatTimestamp(seconds: number, language: Language): string {
  return new Date(seconds * 1000).toLocaleString(language, { hour12: false });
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
  const { language, t } = useI18n();
  const dialogRef = useDialogFocusTrap(open, onClose);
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
        if (active) setError(caught instanceof Error ? caught.message : t('historyDialog.readFailed'));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [open, filePath, t]);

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
        setError(caught instanceof Error ? caught.message : t('historyDialog.readSnapshotFailed'));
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
      if (!hasPrevious) return t('historyDialog.oldestSnapshot');
      if (previousContent === null) return t('historyDialog.readingPrevious');
      if (diff.added === 0 && diff.removed === 0) return t('historyDialog.sameAsPrevious');
      return t('historyDialog.diffPrevious', {
        added: diff.added,
        removed: diff.removed,
        truncated: diff.truncated ? t('conflictDiff.diffTruncated') : '',
      });
    }
    if (diff.added === 0 && diff.removed === 0) return t('historyDialog.sameAsCurrent');
    return t('historyDialog.diffCurrent', {
      added: diff.added,
      removed: diff.removed,
      truncated: diff.truncated ? t('conflictDiff.diffTruncated') : '',
    });
  };

  const handleAction = async (action: (content: string) => Promise<void>) => {
    if (!selected || busy) return;
    setBusy(true);
    try {
      const content = await documentHistoryService.read(selected.id);
      await action(content);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('historyDialog.actionFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="modal-card history-dialog-card"
        role="dialog"
        aria-modal="true"
        aria-label={t('historyDialog.title')}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h3>
            {t('historyDialog.title')}
            {selected?.fileName ? ` · ${selected.fileName}` : ''}
          </h3>
          <button
            type="button"
            className="panel-close-btn"
            onClick={onClose}
            aria-label={t('common.close')}
          >
            <X size={16} />
          </button>
        </div>
        <div className="modal-body history-dialog-body">
          {!filePath ? (
            <p className="empty-panel-hint">{t('historyDialog.openSavedFirst')}</p>
          ) : (
            <div className="history-dialog-grid">
              <div className="history-list" aria-label={t('historyDialog.listAria')}>
                {loading ? <p className="empty-panel-hint">{t('historyDialog.loading')}</p> : null}
                {!loading && entries.length === 0 ? (
                  <p className="empty-panel-hint">{t('historyDialog.empty')}</p>
                ) : null}
                {entries.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={`history-item ${entry.id === selectedId ? 'selected' : ''}`}
                    onClick={() => handleSelect(entry)}
                  >
                    <span className="history-item-time">
                      {formatTimestamp(entry.createdAt, language)}
                    </span>
                    <span className="history-item-meta">
                      {reasonLabel(entry.reason, language)} · {formatBytes(entry.sizeBytes)}
                    </span>
                  </button>
                ))}
              </div>
              <div className="history-preview">
                <div className="history-preview-toolbar">
                  <div
                    className="history-preview-tabs"
                    role="group"
                    aria-label={t('historyDialog.previewModesAria')}
                  >
                    <button
                      type="button"
                      className={view === 'preview' ? 'active' : ''}
                      onClick={() => setView('preview')}
                    >
                      {t('historyDialog.viewSnapshot')}
                    </button>
                    <button
                      type="button"
                      className={view === 'previous' ? 'active' : ''}
                      onClick={() => setView('previous')}
                    >
                      {t('historyDialog.viewPrevious')}
                    </button>
                    <button
                      type="button"
                      className={view === 'current' ? 'active' : ''}
                      onClick={() => setView('current')}
                    >
                      {t('historyDialog.viewCurrent')}
                    </button>
                  </div>
                  {selected && view !== 'preview' && (
                    <span className="history-diff-summary">{summaryText()}</span>
                  )}
                </div>
                {error ? (
                  <p className="history-error" role="alert">
                    {error}
                  </p>
                ) : null}
                {selected ? (
                  view === 'preview' ? (
                    <pre className="history-content">{previewContent}</pre>
                  ) : view === 'previous' && !hasPrevious ? (
                    <p className="empty-panel-hint">{t('historyDialog.oldestNoCompare')}</p>
                  ) : view === 'previous' && previousContent === null ? (
                    <p className="empty-panel-hint">{t('historyDialog.readingPrevious')}</p>
                  ) : (
                    renderDiffLines()
                  )
                ) : (
                  <p className="empty-panel-hint">{t('historyDialog.selectHint')}</p>
                )}
                <div className="history-actions">
                  <button
                    type="button"
                    className="secondary-btn"
                    disabled={!selected || busy}
                    onClick={() => void handleAction(onSaveAs)}
                  >
                    {t('historyDialog.saveAs')}
                  </button>
                  <button
                    type="button"
                    className="primary-btn"
                    disabled={!selected || busy}
                    onClick={() => void handleAction(onRestore)}
                  >
                    {t('historyDialog.restoreVersion')}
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
