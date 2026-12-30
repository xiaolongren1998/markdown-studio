import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, RefreshCw, X } from 'lucide-react';
import {
  DOCUMENT_HEALTH_KIND_ORDER,
  formatHealthIssueLocation,
  getDocumentHealthKindLabel,
  getDocumentHealthSeverityLabel,
  type DocumentHealthIssue,
  type DocumentHealthIssueKind,
  type DocumentHealthReport,
} from '../../features/health/documentHealth';
import { documentHealthService } from '../../services/health-service/documentHealthService';
import { useI18n } from '../../i18n/useI18n';
import { useDialogFocusTrap } from '../../utils/focusTrap';

type HealthScope = 'document' | 'workspace';
type HealthKindFilter = 'all' | DocumentHealthIssueKind;

export interface HealthCheckDialogProps {
  open: boolean;
  filePath: string | null;
  markdown: string;
  workspacePath: string;
  openDocuments: Array<{ path: string; content: string }>;
  onClose: () => void;
  onJump: (issue: DocumentHealthIssue) => void;
}

export function HealthCheckDialog({
  open,
  filePath,
  markdown,
  workspacePath,
  openDocuments,
  onClose,
  onJump,
}: HealthCheckDialogProps) {
  const { language, t } = useI18n();
  const dialogRef = useDialogFocusTrap(open, onClose);
  const [scope, setScope] = useState<HealthScope>(() =>
    workspacePath && !filePath ? 'workspace' : 'document',
  );
  const [kindFilter, setKindFilter] = useState<HealthKindFilter>('all');
  const [report, setReport] = useState<DocumentHealthReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState({ processed: 0, total: 0 });
  const [refreshTick, setRefreshTick] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const latestPropsRef = useRef({ filePath, markdown, workspacePath, openDocuments });
  latestPropsRef.current = { filePath, markdown, workspacePath, openDocuments };

  useEffect(() => {
    if (!open) return;
    const props = latestPropsRef.current;
    if (scope === 'workspace' && !props.workspacePath) {
      setLoading(false);
      setReport(null);
      setError(t('healthDialog.workspaceRequired'));
      return;
    }
    if (scope === 'document' && !props.filePath) {
      setLoading(false);
      setReport(null);
      setError(null);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    let active = true;
    setLoading(true);
    setError(null);
    setReport(null);
    setProgress({ processed: 0, total: 0 });

    void (async () => {
      try {
        const result =
          scope === 'workspace'
            ? await documentHealthService.scanWorkspace({
                workspacePath: props.workspacePath,
                openDocuments: props.openDocuments,
                signal: controller.signal,
                onProgress: (processed, total) => {
                  if (active) setProgress({ processed, total });
                },
              })
            : await documentHealthService.scanDocument({
                filePath: props.filePath,
                markdown: props.markdown,
                workspacePath: props.workspacePath || null,
              });
        if (!active) return;
        setReport(result);
      } catch (caught) {
        if (!active) return;
        setError(caught instanceof Error ? caught.message : t('healthDialog.scanFailed'));
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [open, scope, refreshTick, t]);

  const issues = useMemo(() => report?.issues ?? [], [report]);
  const kindCounts = useMemo(() => {
    const counts: Record<DocumentHealthIssueKind, number> = {
      'broken-link': 0,
      'missing-image': 0,
      'unused-image': 0,
      'markdown-compat': 0,
    };
    for (const issue of issues) counts[issue.kind] += 1;
    return counts;
  }, [issues]);
  const visibleIssues = useMemo(
    () => (kindFilter === 'all' ? issues : issues.filter((issue) => issue.kind === kindFilter)),
    [issues, kindFilter],
  );

  if (!open) return null;

  const hasIssues = issues.length > 0;
  const unsavedDocument = scope === 'document' && !filePath;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="modal-card history-dialog-card health-dialog-card"
        role="dialog"
        aria-modal="true"
        aria-label={t('healthDialog.title')}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h3>{t('healthDialog.title')}</h3>
          <button
            type="button"
            className="panel-close-btn"
            onClick={onClose}
            aria-label={t('common.close')}
          >
            <X size={16} />
          </button>
        </div>
        <div className="modal-body health-dialog-body">
          <div className="health-toolbar">
            <div
              className="health-scope-tabs"
              role="group"
              aria-label={t('healthDialog.scopeAria')}
            >
              <button
                type="button"
                className={scope === 'document' ? 'active' : ''}
                aria-pressed={scope === 'document'}
                disabled={loading}
                onClick={() => {
                  setKindFilter('all');
                  setScope('document');
                }}
              >
                {t('healthDialog.scopeDocument')}
              </button>
              <button
                type="button"
                className={scope === 'workspace' ? 'active' : ''}
                aria-pressed={scope === 'workspace'}
                disabled={loading || !workspacePath}
                title={workspacePath ? undefined : t('healthDialog.workspaceUnavailable')}
                onClick={() => {
                  setKindFilter('all');
                  setScope('workspace');
                }}
              >
                {t('healthDialog.scopeWorkspace')}
              </button>
            </div>
            <div className="health-toolbar-actions">
              {loading && scope === 'workspace' && (
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => abortRef.current?.abort()}
                >
                  {t('healthDialog.cancelScan')}
                </button>
              )}
              <button
                type="button"
                className="secondary-btn"
                disabled={loading || unsavedDocument}
                onClick={() => setRefreshTick((value) => value + 1)}
              >
                <RefreshCw size={13} /> {t('healthDialog.rescan')}
              </button>
            </div>
          </div>

          {loading && (
            <div className="health-status" role="status">
              {scope === 'workspace'
                ? t('healthDialog.scanningWorkspace')
                : t('healthDialog.scanningDocument')}
              {scope === 'workspace' && progress.total > 0
                ? t('healthDialog.scanningProgress', {
                    processed: progress.processed,
                    total: progress.total,
                  })
                : ''}
            </div>
          )}
          {error && (
            <p className="health-error" role="alert">
              {error}
            </p>
          )}
          {!loading && !error && unsavedDocument && (
            <p className="empty-panel-hint">{t('healthDialog.unsavedDocumentHint')}</p>
          )}

          {!loading && !error && report && (
            <>
              <div className="health-summary" role="status">
                <span>
                  {t('healthDialog.scannedDocuments', { count: report.stats.scannedDocuments })}
                </span>
                <span>
                  {hasIssues
                    ? t('healthDialog.foundIssues', { count: issues.length })
                    : t('healthDialog.noIssues')}
                </span>
                {report.stats.cancelled && (
                  <span className="health-cancelled">{t('healthDialog.scanCancelled')}</span>
                )}
              </div>
              {(report.stats.skippedLargeDocuments > 0 ||
                report.stats.skippedUnreadableDocuments > 0 ||
                report.stats.skippedOverLimitDocuments > 0) && (
                <div className="health-notice" role="status">
                  {report.stats.skippedLargeDocuments > 0
                    ? t('healthDialog.skippedLarge', {
                        count: report.stats.skippedLargeDocuments,
                      })
                    : ''}
                  {report.stats.skippedUnreadableDocuments > 0
                    ? t('healthDialog.skippedUnreadable', {
                        count: report.stats.skippedUnreadableDocuments,
                      })
                    : ''}
                  {report.stats.skippedOverLimitDocuments > 0
                    ? t('healthDialog.skippedOverLimit', {
                        count: report.stats.skippedOverLimitDocuments,
                      })
                    : ''}
                  {report.stats.skippedLargeDocuments > 0 && scope === 'workspace'
                    ? t('healthDialog.unusedIncomplete')
                    : ''}
                </div>
              )}
              {report.stats.truncated && (
                <div className="health-notice" role="status">
                  {t('healthDialog.truncated')}
                </div>
              )}

              {hasIssues && (
                <div
                  className="health-filters"
                  role="group"
                  aria-label={t('healthDialog.filtersAria')}
                >
                  <button
                    type="button"
                    className={kindFilter === 'all' ? 'active' : ''}
                    onClick={() => setKindFilter('all')}
                  >
                    {t('healthDialog.filterAll', { count: issues.length })}
                  </button>
                  {DOCUMENT_HEALTH_KIND_ORDER.map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      className={kindFilter === kind ? 'active' : ''}
                      onClick={() => setKindFilter(kind)}
                    >
                      {getDocumentHealthKindLabel(kind, language)} ({kindCounts[kind]})
                    </button>
                  ))}
                </div>
              )}

              {!hasIssues ? (
                <div className="empty-panel-hint health-empty">
                  <Check size={22} />
                  <p>{t('healthDialog.empty')}</p>
                </div>
              ) : visibleIssues.length === 0 ? (
                <div className="empty-panel-hint">
                  <p>{t('healthDialog.emptyFiltered')}</p>
                </div>
              ) : (
                <div className="health-list" aria-label={t('healthDialog.listAria')}>
                  {visibleIssues.map((issue) => {
                    const content = (
                      <>
                        <span className={`health-severity health-severity-${issue.severity}`}>
                          {getDocumentHealthSeverityLabel(issue.severity, language)}
                        </span>
                        <span className="health-kind">
                          {getDocumentHealthKindLabel(issue.kind, language)}
                        </span>
                        <span className="health-location">
                          {formatHealthIssueLocation(issue, language)}
                        </span>
                        <span className="health-message">{issue.message}</span>
                        {issue.fixHint && (
                          <span className="health-fix">
                            {t('healthDialog.fixHintLabel', { hint: issue.fixHint })}
                          </span>
                        )}
                      </>
                    );
                    return issue.kind === 'unused-image' ? (
                      <div key={issue.id} className="health-issue" title={issue.filePath}>
                        {content}
                      </div>
                    ) : (
                      <button
                        key={issue.id}
                        type="button"
                        className="health-issue"
                        title={t('healthDialog.jumpTitle', { path: issue.filePath })}
                        onClick={() => onJump(issue)}
                      >
                        {content}
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
