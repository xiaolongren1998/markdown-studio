import { memo, useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { copyTextToClipboard } from '../../utils/clipboard';
import {
  MODE_SWITCH_PREVIEW_MAX_CHARS,
  type ModeSwitchPreview,
} from '../../features/editor/modeSwitchPreview';
import { useI18n } from '../../i18n/useI18n';
import { useDialogFocusTrap } from '../../utils/focusTrap';

type ModeSwitchPreviewDialogProps = {
  open: boolean;
  fileName: string;
  originalMarkdown: string;
  loading: boolean;
  preview: ModeSwitchPreview | null;
  skippedLargeDocument: boolean;
  error: string | null;
  dontAskAgain: boolean;
  onDontAskAgainChange: (checked: boolean) => void;
  onCancel: () => void;
  onContinue: () => void;
};

function formatLargeDocumentLimit(): string {
  if (MODE_SWITCH_PREVIEW_MAX_CHARS % 1000 === 0) {
    return `${MODE_SWITCH_PREVIEW_MAX_CHARS / 1000}K`;
  }
  return String(MODE_SWITCH_PREVIEW_MAX_CHARS);
}

export const ModeSwitchPreviewDialog = memo(function ModeSwitchPreviewDialog({
  open,
  fileName,
  originalMarkdown,
  loading,
  preview,
  skippedLargeDocument,
  error,
  dontAskAgain,
  onDontAskAgainChange,
  onCancel,
  onContinue,
}: ModeSwitchPreviewDialogProps) {
  const { t } = useI18n();
  const dialogRef = useDialogFocusTrap(open, onCancel, { closeOnEscape: false });
  const [showFullDiff, setShowFullDiff] = useState(false);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');

  useEffect(() => {
    if (!open) {
      setShowFullDiff(false);
      setCopyStatus('idle');
    }
  }, [open]);

  useEffect(() => {
    setShowFullDiff(false);
    setCopyStatus('idle');
  }, [preview]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onCancel();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open, onCancel]);

  const handleCopyOriginal = useCallback(async () => {
    try {
      await copyTextToClipboard(originalMarkdown);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('error');
    }
  }, [originalMarkdown]);

  if (!open) return null;

  const hasPreview = preview?.changed === true;
  const highRiskCount = preview?.summary.highRiskCount ?? 0;

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div
        ref={dialogRef}
        className="modal-card mode-switch-preview-card"
        role="dialog"
        aria-modal="true"
        aria-label={t('modeSwitchDialog.aria')}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h3>{t('modeSwitchDialog.title', { fileName })}</h3>
          <button
            type="button"
            className="panel-close-btn"
            onClick={onCancel}
            aria-label={t('modeSwitchDialog.closeAria')}
          >
            <X size={16} />
          </button>
        </div>
        <div className="modal-body mode-switch-preview-body">
          {loading ? (
            <p className="mode-switch-preview-status" role="status">
              {t('modeSwitchDialog.loading')}
            </p>
          ) : null}

          {!loading && error ? (
            <>
              <p className="history-error" role="alert">
                {t('modeSwitchDialog.errorPrefix', { error })}
              </p>
              <p className="mode-switch-preview-note">{t('modeSwitchDialog.errorNote')}</p>
            </>
          ) : null}

          {!loading && !error && skippedLargeDocument ? (
            <p className="mode-switch-preview-notice" role="status">
              {t('modeSwitchDialog.largeNotice', { limit: formatLargeDocumentLimit() })}
            </p>
          ) : null}

          {!loading && !error && !skippedLargeDocument && hasPreview && preview ? (
            <>
              <div className="mode-switch-preview-summary">
                <span>
                  {t('modeSwitchDialog.summary', {
                    added: preview.summary.added,
                    removed: preview.summary.removed,
                  })}
                </span>
                <span>
                  {t('modeSwitchDialog.itemCount', { count: preview.summary.itemCount })}
                </span>
                {highRiskCount > 0 ? (
                  <span className="mode-switch-preview-high-count">
                    {t('modeSwitchDialog.highRiskCount', { count: highRiskCount })}
                  </span>
                ) : null}
                {preview.summary.truncated ? (
                  <span>{t('modeSwitchDialog.truncated')}</span>
                ) : null}
              </div>

              {preview.formattingOnly ? (
                <p className="mode-switch-preview-note">{t('modeSwitchDialog.formattingOnly')}</p>
              ) : null}

              <ul className="mode-switch-preview-items">
                {preview.items.map((item, index) => (
                  <li
                    key={`${item.code}-${index}`}
                    className={`mode-switch-preview-item ${item.risk === 'high' ? 'high-risk' : 'normal'}`}
                    data-risk={item.risk}
                    data-category={item.category}
                  >
                    <div className="mode-switch-preview-item-head">
                      <span className="mode-switch-preview-badge">
                        {item.risk === 'high'
                          ? t('modeSwitchDialog.badgeHighRisk')
                          : t(`modeSwitchDialog.category.${item.category}`)}
                      </span>
                      <span className="mode-switch-preview-item-title">{item.title}</span>
                      {item.line !== null ? (
                        <span className="mode-switch-preview-item-line">
                          {t('modeSwitchDialog.lineNumber', { line: item.line })}
                        </span>
                      ) : null}
                    </div>
                    <p className="mode-switch-preview-item-detail">{item.detail}</p>
                  </li>
                ))}
              </ul>

              {showFullDiff ? (
                preview.summary.added === 0 && preview.summary.removed === 0 ? (
                  <p className="mode-switch-preview-note">{t('modeSwitchDialog.noLineDiff')}</p>
                ) : (
                  <>
                    <div className="mode-switch-preview-diff-heading">
                      <span>{t('modeSwitchDialog.diffHeading')}</span>
                    </div>
                    <div
                      className="history-diff mode-switch-preview-diff"
                      aria-label={t('modeSwitchDialog.diffAria')}
                    >
                      {preview.diff.lines.map((line, index) => (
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
                )
              ) : null}
            </>
          ) : null}
        </div>

        <div className="history-actions mode-switch-preview-actions">
          {!loading && hasPreview ? (
            <label className="mode-switch-preview-skip">
              <input
                type="checkbox"
                checked={dontAskAgain}
                onChange={(event) => onDontAskAgainChange(event.target.checked)}
              />
              {t('modeSwitchDialog.skipSession')}
            </label>
          ) : null}
          {!loading && hasPreview ? (
            <button
              type="button"
              className="secondary-btn"
              aria-expanded={showFullDiff}
              onClick={() => setShowFullDiff((previous) => !previous)}
            >
              {showFullDiff
                ? t('modeSwitchDialog.collapseDiff')
                : t('modeSwitchDialog.expandDiff')}
            </button>
          ) : null}
          <button
            type="button"
            className="secondary-btn"
            onClick={() => void handleCopyOriginal()}
          >
            {t('modeSwitchDialog.copyOriginal')}
          </button>
          {copyStatus !== 'idle' ? (
            <span className="mode-switch-preview-copy-status" role="status">
              {copyStatus === 'copied'
                ? t('modeSwitchDialog.copied')
                : t('modeSwitchDialog.copyFailed')}
            </span>
          ) : null}
          <button type="button" className="secondary-btn" onClick={onCancel}>
            {t('modeSwitchDialog.cancelStaySource')}
          </button>
          <button
            type="button"
            className="primary-btn"
            disabled={loading}
            onClick={onContinue}
          >
            {t('modeSwitchDialog.continue')}
          </button>
        </div>
      </div>
    </div>
  );
});
