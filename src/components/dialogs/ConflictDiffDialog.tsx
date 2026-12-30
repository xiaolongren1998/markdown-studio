import { memo, useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { ExternalConflictAction } from '../../features/external-conflict/conflictState';
import { computeLineDiff } from '../../features/history/lineDiff';
import { fileService } from '../../services/file-service/fileService';
import type { Language } from '../../types/settings';
import { useI18n } from '../../i18n/useI18n';
import { useDialogFocusTrap } from '../../utils/focusTrap';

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

function formatTimestamp(value: number, language: Language): string {
  return new Date(value).toLocaleString(language, { hour12: false });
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
  const { language, t } = useI18n();
  const dialogRef = useDialogFocusTrap(open, onClose);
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
          setError(caught instanceof Error ? caught.message : t('conflictDiff.readFailedTitle'));
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [open, filePath, t]);

  const diff = useMemo(
    () => computeLineDiff(diskContent ?? '', localContent),
    [diskContent, localContent],
  );

  if (!open) return null;

  const diskBytes = diskContent === null ? 0 : new TextEncoder().encode(diskContent).byteLength;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="modal-card conflict-diff-card"
        role="dialog"
        aria-modal="true"
        aria-label={t('conflictDiff.aria')}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h3>{t('conflictDiff.title', { fileName })}</h3>
          <button
            type="button"
            className="panel-close-btn"
            onClick={onClose}
            aria-label={t('common.close')}
          >
            <X size={16} />
          </button>
        </div>
        <div className="modal-body conflict-diff-body">
          {loading ? <p className="empty-panel-hint">{t('conflictDiff.reading')}</p> : null}
          {error ? (
            <p className="history-error" role="alert">
              {t('conflictDiff.readFailed', { error })}
            </p>
          ) : null}
          {!loading && !error && diskContent !== null ? (
            <>
              <div className="conflict-diff-meta">
                <span>
                  {t('conflictDiff.diskVersion', {
                    time: diskMtime
                      ? formatTimestamp(diskMtime, language)
                      : t('conflictDiff.unknownTime'),
                    size: formatBytes(diskBytes),
                  })}
                </span>
                <span>
                  {lastSavedAt
                    ? t('conflictDiff.editorVersionWithSavedAt', {
                        time: formatTimestamp(lastSavedAt, language),
                      })
                    : t('conflictDiff.editorVersion')}
                </span>
                <span className="history-diff-summary">
                  {t('conflictDiff.diffSummary', { added: diff.added, removed: diff.removed })}
                  {diff.truncated ? t('conflictDiff.diffTruncated') : ''}
                </span>
              </div>
              <div className="history-diff" aria-label={t('conflictDiff.diffAria')}>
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
            {t('conflictDiff.close')}
          </button>
          {actions.includes('save-as-copy') && (
            <button type="button" className="secondary-btn" onClick={onSaveAsCopy}>
              {t('conflictDiff.saveAsCopy')}
            </button>
          )}
          {actions.includes('reload-disk') && (
            <button
              type="button"
              className="secondary-btn"
              disabled={loading || Boolean(error)}
              onClick={onReloadDisk}
            >
              {t('conflictDiff.reloadDisk')}
            </button>
          )}
          {actions.includes('overwrite-disk') && (
            <button type="button" className="primary-btn" onClick={onOverwriteDisk}>
              {t('conflictDiff.overwriteDisk')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
});
