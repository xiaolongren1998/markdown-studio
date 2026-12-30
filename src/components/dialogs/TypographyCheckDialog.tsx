import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, RefreshCw, SlidersHorizontal, X } from 'lucide-react';
import {
  analyzeTypographyAsync,
  buildTypographyFixPlan,
  formatTypographyLocation,
  getTypographyRuleDescription,
  getTypographyRuleLabel,
  getTypographySeverityLabel,
  TYPOGRAPHY_RULE_ORDER,
  type TypographyFixPlan,
  type TypographyIssue,
  type TypographyRuleId,
  type TypographyScanProgress,
  type TypographyScanResult,
} from '../../core/markdown/typography';
import { computeLineDiff } from '../../features/history/lineDiff';
import type { TranslateFn } from '../../i18n';
import { useI18n } from '../../i18n/useI18n';
import { useDialogFocusTrap } from '../../utils/focusTrap';

type RuleFilter = 'all' | TypographyRuleId;

export interface TypographyCheckDialogProps {
  open: boolean;
  markdown: string;
  typographyEnabled: boolean;
  rules: Record<TypographyRuleId, boolean>;
  checkCodeBlocks: boolean;
  onToggleEnabled: (enabled: boolean) => void;
  onToggleRule: (ruleId: TypographyRuleId, enabled: boolean) => void;
  onToggleCheckCodeBlocks: (enabled: boolean) => void;
  onClose: () => void;
  onJump: (issue: TypographyIssue) => void;
  onApply: (plan: TypographyFixPlan) => boolean;
}

function describeReplacement(issue: TypographyIssue, t: TranslateFn): string {
  if (issue.replacement === null) return '';
  if (issue.replacement === ' ') return t('typographyDialog.replSpace');
  if (issue.replacement === '') return t('typographyDialog.replDelete');
  return t('typographyDialog.replReplace', { text: issue.replacement });
}

export function TypographyCheckDialog({
  open,
  markdown,
  typographyEnabled,
  rules,
  checkCodeBlocks,
  onToggleEnabled,
  onToggleRule,
  onToggleCheckCodeBlocks,
  onClose,
  onJump,
  onApply,
}: TypographyCheckDialogProps) {
  const { language, t } = useI18n();
  const dialogRef = useDialogFocusTrap(open, onClose);
  const [ruleFilter, setRuleFilter] = useState<RuleFilter>('all');
  const [result, setResult] = useState<TypographyScanResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<TypographyScanProgress | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [plan, setPlan] = useState<TypographyFixPlan | null>(null);
  const [showRuleSettings, setShowRuleSettings] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const rulesRef = useRef(rules);
  rulesRef.current = rules;
  const rulesKey = TYPOGRAPHY_RULE_ORDER.map((ruleId) => (rules[ruleId] ? '1' : '0')).join('|');

  useEffect(() => {
    if (!open) return;
    setPlan(null);
    setApplyError(null);
    setSelectedIds(new Set());
    setRuleFilter('all');
    if (!typographyEnabled) {
      abortRef.current?.abort();
      setLoading(false);
      setResult(null);
      setError(null);
      setProgress(null);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    let active = true;
    setLoading(true);
    setError(null);
    setResult(null);
    setProgress(null);

    void (async () => {
      try {
        const scan = await analyzeTypographyAsync(markdown, {
          rules: rulesRef.current,
          checkCodeBlocks,
          language,
          signal: controller.signal,
          onProgress: (next) => {
            if (active) setProgress(next);
          },
        });
        if (!active) return;
        setResult(scan);
      } catch (caught) {
        if (!active) return;
        setError(caught instanceof Error ? caught.message : t('typographyDialog.scanFailed'));
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [open, markdown, typographyEnabled, rulesKey, checkCodeBlocks, refreshTick, language, t]);

  const issues = useMemo(() => result?.issues ?? [], [result]);
  const ruleCounts = useMemo(() => {
    const counts: Record<TypographyRuleId, number> = {
      'cjk-latin-spacing': 0,
      'halfwidth-punctuation': 0,
      'repeated-punctuation': 0,
      'unpaired-quotes': 0,
      'spacing-whitespace': 0,
    };
    for (const issue of issues) counts[issue.ruleId] += 1;
    return counts;
  }, [issues]);
  const visibleIssues = useMemo(
    () =>
      ruleFilter === 'all' ? issues : issues.filter((issue) => issue.ruleId === ruleFilter),
    [issues, ruleFilter],
  );
  const selectedIssues = useMemo(
    () => issues.filter((issue) => selectedIds.has(issue.id)),
    [issues, selectedIds],
  );
  const fixableCount = useMemo(
    () => issues.filter((issue) => issue.replacement !== null).length,
    [issues],
  );
  const previewDiff = useMemo(
    () => (plan ? computeLineDiff(markdown, plan.fixedText) : null),
    [plan, markdown],
  );

  if (!open) return null;

  const toggleSelected = (issueId: string) => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(issueId)) next.delete(issueId);
      else next.add(issueId);
      return next;
    });
  };

  const openPreviewAll = () => {
    setSelectedIds(new Set());
    setApplyError(null);
    setRuleFilter('all');
    setPlan(buildTypographyFixPlan(markdown, issues));
  };

  const openPreviewSelected = () => {
    setApplyError(null);
    setPlan(buildTypographyFixPlan(markdown, selectedIssues));
  };

  const handleApply = () => {
    if (!plan) return;
    const applied = onApply(plan);
    if (!applied) {
      setApplyError(t('typographyDialog.applyFailed'));
      return;
    }
    setPlan(null);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="modal-card history-dialog-card health-dialog-card typography-dialog-card"
        role="dialog"
        aria-modal="true"
        aria-label={t('typographyDialog.title')}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h3>{t('typographyDialog.title')}</h3>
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
              aria-label={t('typographyDialog.actionsAria')}
            >
              <button
                type="button"
                className={showRuleSettings ? 'active' : ''}
                aria-expanded={showRuleSettings}
                onClick={() => setShowRuleSettings((value) => !value)}
              >
                <SlidersHorizontal size={12} /> {t('typographyDialog.ruleSettings')}
              </button>
              <button type="button" disabled={loading} onClick={() => setRuleFilter('all')}>
                {t('typographyDialog.resetFilter')}
              </button>
            </div>
            <div className="health-toolbar-actions">
              {loading && (
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => abortRef.current?.abort()}
                >
                  {t('typographyDialog.cancelScan')}
                </button>
              )}
              <button
                type="button"
                className="secondary-btn"
                disabled={loading || !typographyEnabled}
                onClick={() => setRefreshTick((value) => value + 1)}
              >
                <RefreshCw size={13} /> {t('typographyDialog.rescan')}
              </button>
            </div>
          </div>

          {showRuleSettings && (
            <div
              className="typography-rules-panel"
              role="group"
              aria-label={t('typographyDialog.ruleSettings')}
            >
              <label className="typography-rule-toggle">
                <span>
                  <strong>{t('typographyDialog.enabledLabel')}</strong>
                  <small>{t('typographyDialog.enabledHint')}</small>
                </span>
                <input
                  type="checkbox"
                  checked={typographyEnabled}
                  onChange={(event) => onToggleEnabled(event.target.checked)}
                />
              </label>
              {TYPOGRAPHY_RULE_ORDER.map((ruleId) => (
                <label key={ruleId} className="typography-rule-toggle">
                  <span>
                    <strong>{getTypographyRuleLabel(ruleId, language)}</strong>
                    <small>{getTypographyRuleDescription(ruleId, language)}</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={rules[ruleId]}
                    onChange={(event) => onToggleRule(ruleId, event.target.checked)}
                  />
                </label>
              ))}
              <label className="typography-rule-toggle">
                <span>
                  <strong>{t('typographyDialog.checkCodeBlocks')}</strong>
                  <small>{t('typographyDialog.checkCodeBlocksHint')}</small>
                </span>
                <input
                  type="checkbox"
                  checked={checkCodeBlocks}
                  onChange={(event) => onToggleCheckCodeBlocks(event.target.checked)}
                />
              </label>
            </div>
          )}

          {loading && (
            <div className="health-status" role="status">
              {t('typographyDialog.scanning')}
              {progress
                ? t('typographyDialog.scanningRule', {
                    rule: getTypographyRuleLabel(progress.ruleId, language),
                  })
                : ''}
            </div>
          )}
          {error && (
            <p className="health-error" role="alert">
              {error}
            </p>
          )}

          {!typographyEnabled && (
            <div className="empty-panel-hint health-empty">
              <p>{t('typographyDialog.disabledHint')}</p>
            </div>
          )}

          {typographyEnabled && !loading && !error && result && plan && previewDiff && (
            <>
              <div className="health-summary typography-preview-summary" role="status">
                <span>{t('typographyDialog.previewAffected', { count: plan.affectedIssues })}</span>
                {plan.skippedIssueIds.length > 0 && (
                  <span>
                    {t('typographyDialog.previewSkipped', { count: plan.skippedIssueIds.length })}
                  </span>
                )}
              </div>
              <div
                className="history-diff typography-preview-diff"
                aria-label={t('typographyDialog.previewDiffAria')}
              >
                {previewDiff.lines.map((line, index) => (
                  <div
                    key={`${line.kind}-${line.oldLine ?? 'x'}-${line.newLine ?? 'x'}-${index}`}
                    className={`history-diff-line ${line.kind === 'added' ? 'added' : line.kind === 'removed' ? 'removed' : ''}`}
                  >
                    <span className="history-diff-gutter">
                      {line.kind === 'removed' ? line.oldLine : line.newLine ?? line.oldLine}
                    </span>
                    <span className="history-diff-marker">
                      {line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '}
                    </span>
                    <span className="history-diff-text">{line.text || ' '}</span>
                  </div>
                ))}
              </div>
              {previewDiff.truncated && (
                <div className="health-notice" role="status">
                  {t('typographyDialog.diffTruncated')}
                </div>
              )}
              {applyError && (
                <p className="health-error" role="alert">
                  {applyError}
                </p>
              )}
              <div className="history-actions typography-preview-actions">
                <button type="button" className="secondary-btn" onClick={() => setPlan(null)}>
                  {t('typographyDialog.cancel')}
                </button>
                <button
                  type="button"
                  className="primary-btn"
                  disabled={plan.affectedIssues === 0}
                  onClick={handleApply}
                >
                  {t('typographyDialog.apply')}
                </button>
              </div>
            </>
          )}

          {typographyEnabled && !loading && !error && result && !plan && (
            <>
              <div className="health-summary" role="status">
                <span>
                  {t('typographyDialog.scannedChars', {
                    count: result.stats.scannedCharacters.toLocaleString(),
                  })}
                </span>
                <span>
                  {issues.length > 0
                    ? t('typographyDialog.foundIssues', { count: issues.length })
                    : t('typographyDialog.noIssues')}
                </span>
                {issues.length > 0 && (
                  <span>{t('typographyDialog.fixableCount', { count: fixableCount })}</span>
                )}
                {result.stats.cancelled && (
                  <span className="health-cancelled">{t('typographyDialog.scanCancelled')}</span>
                )}
              </div>
              {result.stats.truncated && (
                <div className="health-notice" role="status">
                  {t('typographyDialog.truncated')}
                </div>
              )}

              {issues.length > 0 && (
                <>
                  <div
                    className="health-filters"
                    role="group"
                    aria-label={t('typographyDialog.filtersAria')}
                  >
                    <button
                      type="button"
                      className={ruleFilter === 'all' ? 'active' : ''}
                      onClick={() => setRuleFilter('all')}
                    >
                      {t('typographyDialog.filterAll', { count: issues.length })}
                    </button>
                    {TYPOGRAPHY_RULE_ORDER.map((ruleId) => (
                      <button
                        key={ruleId}
                        type="button"
                        className={ruleFilter === ruleId ? 'active' : ''}
                        onClick={() => setRuleFilter(ruleId)}
                      >
                        {getTypographyRuleLabel(ruleId, language)} ({ruleCounts[ruleId]})
                      </button>
                    ))}
                  </div>
                  <div className="typography-actions">
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={fixableCount === 0}
                      onClick={openPreviewAll}
                    >
                      {t('typographyDialog.fixAll', { count: fixableCount })}
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={selectedIssues.length === 0}
                      onClick={openPreviewSelected}
                    >
                      {t('typographyDialog.fixSelected', { count: selectedIssues.length })}
                    </button>
                  </div>
                </>
              )}

              {issues.length === 0 ? (
                <div className="empty-panel-hint health-empty">
                  <Check size={22} />
                  <p>{t('typographyDialog.empty')}</p>
                </div>
              ) : visibleIssues.length === 0 ? (
                <div className="empty-panel-hint">
                  <p>{t('typographyDialog.emptyFiltered')}</p>
                </div>
              ) : (
                <div
                  className="health-list typography-list"
                  aria-label={t('typographyDialog.listAria')}
                >
                  {visibleIssues.map((issue) => {
                    const selected = selectedIds.has(issue.id);
                    return (
                      <div
                        key={issue.id}
                        className={`health-issue typography-issue${selected ? ' selected' : ''}`}
                      >
                        <input
                          type="checkbox"
                          className="typography-issue-check"
                          aria-label={t('typographyDialog.selectIssue', { message: issue.message })}
                          checked={selected}
                          onChange={() => toggleSelected(issue.id)}
                        />
                        <button
                          type="button"
                          className="typography-issue-main"
                          title={t('typographyDialog.jumpTitle')}
                          onClick={() => onJump(issue)}
                        >
                          <span className={`health-severity health-severity-${issue.severity}`}>
                            {getTypographySeverityLabel(issue.severity, language)}
                          </span>
                          <span className="health-kind">
                            {getTypographyRuleLabel(issue.ruleId, language)}
                          </span>
                          <span className="health-location">
                            {formatTypographyLocation(issue, language)}
                          </span>
                          <span className="health-message">{issue.message}</span>
                          {issue.snippet && (
                            <code className="typography-snippet">{issue.snippet}</code>
                          )}
                          {issue.replacement !== null ? (
                            <span className="typography-fixable">
                              {t('typographyDialog.fixableLabel', {
                                replacement: describeReplacement(issue, t),
                              })}
                            </span>
                          ) : issue.fixHint ? (
                            <span className="health-fix">
                              {t('typographyDialog.fixHintLabel', { hint: issue.fixHint })}
                            </span>
                          ) : null}
                        </button>
                      </div>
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
