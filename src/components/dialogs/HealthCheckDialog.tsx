import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, RefreshCw, X } from 'lucide-react';
import {
  DOCUMENT_HEALTH_KIND_LABELS,
  DOCUMENT_HEALTH_KIND_ORDER,
  DOCUMENT_HEALTH_SEVERITY_LABELS,
  formatHealthIssueLocation,
  type DocumentHealthIssue,
  type DocumentHealthIssueKind,
  type DocumentHealthReport,
} from '../../features/health/documentHealth';
import { documentHealthService } from '../../services/health-service/documentHealthService';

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
      setError('请先打开一个工作目录，再扫描工作区健康状态。');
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
        setError(caught instanceof Error ? caught.message : '健康检查失败');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [open, scope, refreshTick]);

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
        className="modal-card history-dialog-card health-dialog-card"
        role="dialog"
        aria-modal="true"
        aria-label="文档健康检查"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h3>文档健康检查</h3>
          <button type="button" className="panel-close-btn" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body health-dialog-body">
          <div className="health-toolbar">
            <div className="health-scope-tabs" role="group" aria-label="检查范围">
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
                当前文档
              </button>
              <button
                type="button"
                className={scope === 'workspace' ? 'active' : ''}
                aria-pressed={scope === 'workspace'}
                disabled={loading || !workspacePath}
                title={workspacePath ? undefined : '请先打开一个工作目录'}
                onClick={() => {
                  setKindFilter('all');
                  setScope('workspace');
                }}
              >
                当前工作区
              </button>
            </div>
            <div className="health-toolbar-actions">
              {loading && scope === 'workspace' && (
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => abortRef.current?.abort()}
                >
                  取消扫描
                </button>
              )}
              <button
                type="button"
                className="secondary-btn"
                disabled={loading || unsavedDocument}
                onClick={() => setRefreshTick((value) => value + 1)}
              >
                <RefreshCw size={13} /> 重新扫描
              </button>
            </div>
          </div>

          {loading && (
            <div className="health-status" role="status">
              正在扫描{scope === 'workspace' ? '工作区' : '当前文档'}…
              {scope === 'workspace' && progress.total > 0
                ? ` 已处理 ${progress.processed}/${progress.total} 个文档`
                : ''}
            </div>
          )}
          {error && (
            <p className="health-error" role="alert">
              {error}
            </p>
          )}
          {!loading && !error && unsavedDocument && (
            <p className="empty-panel-hint">
              当前文档尚未保存到磁盘，无法检查本地相对链接与图片引用。请先保存文档，或切换到工作区扫描。
            </p>
          )}

          {!loading && !error && report && (
            <>
              <div className="health-summary" role="status">
                <span>已检查 {report.stats.scannedDocuments} 个文档</span>
                <span>{hasIssues ? `发现 ${issues.length} 个问题` : '未发现问题'}</span>
                {report.stats.cancelled && <span className="health-cancelled">扫描已取消，以下为部分结果</span>}
              </div>
              {(report.stats.skippedLargeDocuments > 0 ||
                report.stats.skippedUnreadableDocuments > 0 ||
                report.stats.skippedOverLimitDocuments > 0) && (
                <div className="health-notice" role="status">
                  {report.stats.skippedLargeDocuments > 0
                    ? `已跳过 ${report.stats.skippedLargeDocuments} 个超过 5 MiB 的文档。`
                    : ''}
                  {report.stats.skippedUnreadableDocuments > 0
                    ? `有 ${report.stats.skippedUnreadableDocuments} 个文档无法读取。`
                    : ''}
                  {report.stats.skippedOverLimitDocuments > 0
                    ? `文档数量超过上限，已跳过 ${report.stats.skippedOverLimitDocuments} 个文档。`
                    : ''}
                  {report.stats.skippedLargeDocuments > 0 && scope === 'workspace'
                    ? '未引用图片结论可能不完整。'
                    : ''}
                </div>
              )}
              {report.stats.truncated && (
                <div className="health-notice" role="status">
                  问题数量达到上限，结果已截断。
                </div>
              )}

              {hasIssues && (
                <div className="health-filters" role="group" aria-label="问题类型筛选">
                  <button
                    type="button"
                    className={kindFilter === 'all' ? 'active' : ''}
                    onClick={() => setKindFilter('all')}
                  >
                    全部 ({issues.length})
                  </button>
                  {DOCUMENT_HEALTH_KIND_ORDER.map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      className={kindFilter === kind ? 'active' : ''}
                      onClick={() => setKindFilter(kind)}
                    >
                      {DOCUMENT_HEALTH_KIND_LABELS[kind]} ({kindCounts[kind]})
                    </button>
                  ))}
                </div>
              )}

              {!hasIssues ? (
                <div className="empty-panel-hint health-empty">
                  <Check size={22} />
                  <p>未发现问题，文档状态良好。</p>
                </div>
              ) : visibleIssues.length === 0 ? (
                <div className="empty-panel-hint">
                  <p>当前筛选条件下没有发现问题。</p>
                </div>
              ) : (
                <div className="health-list" aria-label="健康检查问题列表">
                  {visibleIssues.map((issue) => {
                    const content = (
                      <>
                        <span className={`health-severity health-severity-${issue.severity}`}>
                          {DOCUMENT_HEALTH_SEVERITY_LABELS[issue.severity]}
                        </span>
                        <span className="health-kind">{DOCUMENT_HEALTH_KIND_LABELS[issue.kind]}</span>
                        <span className="health-location">{formatHealthIssueLocation(issue)}</span>
                        <span className="health-message">{issue.message}</span>
                        {issue.fixHint && <span className="health-fix">建议：{issue.fixHint}</span>}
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
                        title={`${issue.filePath}（点击定位）`}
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
