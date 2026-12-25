import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, RefreshCw, SlidersHorizontal, X } from 'lucide-react';
import {
  analyzeTypographyAsync,
  buildTypographyFixPlan,
  formatTypographyLocation,
  TYPOGRAPHY_RULE_DESCRIPTIONS,
  TYPOGRAPHY_RULE_LABELS,
  TYPOGRAPHY_RULE_ORDER,
  TYPOGRAPHY_SEVERITY_LABELS,
  type TypographyFixPlan,
  type TypographyIssue,
  type TypographyRuleId,
  type TypographyScanProgress,
  type TypographyScanResult,
} from '../../core/markdown/typography';
import { computeLineDiff } from '../../features/history/lineDiff';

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

function describeReplacement(issue: TypographyIssue): string {
  if (issue.replacement === null) return '';
  if (issue.replacement === ' ') return '插入空格';
  if (issue.replacement === '') return '删除';
  return `改为「${issue.replacement}」`;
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
          signal: controller.signal,
          onProgress: (next) => {
            if (active) setProgress(next);
          },
        });
        if (!active) return;
        setResult(scan);
      } catch (caught) {
        if (!active) return;
        setError(caught instanceof Error ? caught.message : '排版检查失败');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [open, markdown, typographyEnabled, rulesKey, checkCodeBlocks, refreshTick]);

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
      setApplyError('应用修正失败，请确认编辑器已就绪后重试。');
      return;
    }
    setPlan(null);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card history-dialog-card health-dialog-card typography-dialog-card"
        role="dialog"
        aria-modal="true"
        aria-label="中文排版体检"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h3>中文排版体检</h3>
          <button type="button" className="panel-close-btn" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body health-dialog-body">
          <div className="health-toolbar">
            <div className="health-scope-tabs" role="group" aria-label="排版体检操作">
              <button
                type="button"
                className={showRuleSettings ? 'active' : ''}
                aria-expanded={showRuleSettings}
                onClick={() => setShowRuleSettings((value) => !value)}
              >
                <SlidersHorizontal size={12} /> 规则设置
              </button>
              <button type="button" disabled={loading} onClick={() => setRuleFilter('all')}>
                重置筛选
              </button>
            </div>
            <div className="health-toolbar-actions">
              {loading && (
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
                disabled={loading || !typographyEnabled}
                onClick={() => setRefreshTick((value) => value + 1)}
              >
                <RefreshCw size={13} /> 重新扫描
              </button>
            </div>
          </div>

          {showRuleSettings && (
            <div className="typography-rules-panel" role="group" aria-label="规则设置">
              <label className="typography-rule-toggle">
                <span>
                  <strong>启用排版体检</strong>
                  <small>总开关：关闭后不再扫描文档</small>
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
                    <strong>{TYPOGRAPHY_RULE_LABELS[ruleId]}</strong>
                    <small>{TYPOGRAPHY_RULE_DESCRIPTIONS[ruleId]}</small>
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
                  <strong>检查代码块与行内代码</strong>
                  <small>默认关闭；开启后代码中的中英文混排也可能提示</small>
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
              正在扫描排版…
              {progress ? ` 正在检查：${TYPOGRAPHY_RULE_LABELS[progress.ruleId]}` : ''}
            </div>
          )}
          {error && (
            <p className="health-error" role="alert">
              {error}
            </p>
          )}

          {!typographyEnabled && (
            <div className="empty-panel-hint health-empty">
              <p>排版体检总开关已关闭。可在“规则设置”或设置中心开启后重新检查。</p>
            </div>
          )}

          {typographyEnabled && !loading && !error && result && plan && previewDiff && (
            <>
              <div className="health-summary typography-preview-summary" role="status">
                <span>将修正 {plan.affectedIssues} 处问题</span>
                {plan.skippedIssueIds.length > 0 && (
                  <span>另有 {plan.skippedIssueIds.length} 处仅提示项不会自动修改</span>
                )}
              </div>
              <div className="history-diff typography-preview-diff" aria-label="修正预览差异">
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
                  差异内容过多，仅展示部分变更。
                </div>
              )}
              {applyError && (
                <p className="health-error" role="alert">
                  {applyError}
                </p>
              )}
              <div className="history-actions typography-preview-actions">
                <button type="button" className="secondary-btn" onClick={() => setPlan(null)}>
                  取消
                </button>
                <button
                  type="button"
                  className="primary-btn"
                  disabled={plan.affectedIssues === 0}
                  onClick={handleApply}
                >
                  应用修正
                </button>
              </div>
            </>
          )}

          {typographyEnabled && !loading && !error && result && !plan && (
            <>
              <div className="health-summary" role="status">
                <span>已检查 {result.stats.scannedCharacters.toLocaleString()} 个字符</span>
                <span>{issues.length > 0 ? `发现 ${issues.length} 个问题` : '未发现排版问题'}</span>
                {issues.length > 0 && <span>可自动修正 {fixableCount} 处</span>}
                {result.stats.cancelled && (
                  <span className="health-cancelled">扫描已取消，以下为部分结果</span>
                )}
              </div>
              {result.stats.truncated && (
                <div className="health-notice" role="status">
                  问题数量达到上限，结果已截断。
                </div>
              )}

              {issues.length > 0 && (
                <>
                  <div className="health-filters" role="group" aria-label="问题类型筛选">
                    <button
                      type="button"
                      className={ruleFilter === 'all' ? 'active' : ''}
                      onClick={() => setRuleFilter('all')}
                    >
                      全部 ({issues.length})
                    </button>
                    {TYPOGRAPHY_RULE_ORDER.map((ruleId) => (
                      <button
                        key={ruleId}
                        type="button"
                        className={ruleFilter === ruleId ? 'active' : ''}
                        onClick={() => setRuleFilter(ruleId)}
                      >
                        {TYPOGRAPHY_RULE_LABELS[ruleId]} ({ruleCounts[ruleId]})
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
                      一键修正全部安全项 ({fixableCount})
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={selectedIssues.length === 0}
                      onClick={openPreviewSelected}
                    >
                      修正选中项 ({selectedIssues.length})
                    </button>
                  </div>
                </>
              )}

              {issues.length === 0 ? (
                <div className="empty-panel-hint health-empty">
                  <Check size={22} />
                  <p>未发现排版问题。</p>
                </div>
              ) : visibleIssues.length === 0 ? (
                <div className="empty-panel-hint">
                  <p>当前筛选条件下没有发现问题。</p>
                </div>
              ) : (
                <div className="health-list typography-list" aria-label="排版体检问题列表">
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
                          aria-label={`选择问题：${issue.message}`}
                          checked={selected}
                          onChange={() => toggleSelected(issue.id)}
                        />
                        <button
                          type="button"
                          className="typography-issue-main"
                          title="点击定位到文档位置"
                          onClick={() => onJump(issue)}
                        >
                          <span className={`health-severity health-severity-${issue.severity}`}>
                            {TYPOGRAPHY_SEVERITY_LABELS[issue.severity]}
                          </span>
                          <span className="health-kind">
                            {TYPOGRAPHY_RULE_LABELS[issue.ruleId]}
                          </span>
                          <span className="health-location">
                            {formatTypographyLocation(issue)}
                          </span>
                          <span className="health-message">{issue.message}</span>
                          {issue.snippet && (
                            <code className="typography-snippet">{issue.snippet}</code>
                          )}
                          {issue.replacement !== null ? (
                            <span className="typography-fixable">
                              可自动修正：{describeReplacement(issue)}
                            </span>
                          ) : issue.fixHint ? (
                            <span className="health-fix">建议：{issue.fixHint}</span>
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
