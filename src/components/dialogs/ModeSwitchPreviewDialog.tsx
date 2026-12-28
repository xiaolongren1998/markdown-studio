import { memo, useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { copyTextToClipboard } from '../../utils/clipboard';
import {
  MODE_SWITCH_PREVIEW_MAX_CHARS,
  type ModeSwitchChangeCategory,
  type ModeSwitchPreview,
} from '../../features/editor/modeSwitchPreview';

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

const CATEGORY_LABELS: Record<ModeSwitchChangeCategory, string> = {
  format: '排版',
  structure: '结构',
  text: '文本',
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
        className="modal-card mode-switch-preview-card"
        role="dialog"
        aria-modal="true"
        aria-label="模式切换前差异预览"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h3>模式切换前保真预览 · {fileName}</h3>
          <button
            type="button"
            className="panel-close-btn"
            onClick={onCancel}
            aria-label="关闭差异预览"
          >
            <X size={16} />
          </button>
        </div>
        <div className="modal-body mode-switch-preview-body">
          {loading ? (
            <p className="mode-switch-preview-status" role="status">
              正在计算切换到可视化模式后的 Markdown 差异…
            </p>
          ) : null}

          {!loading && error ? (
            <>
              <p className="history-error" role="alert">
                差异预览计算失败：{error}
              </p>
              <p className="mode-switch-preview-note">
                仍可继续切换到可视化模式，或取消并留在源码模式。原始 Markdown 保持不变。
              </p>
            </>
          ) : null}

          {!loading && !error && skippedLargeDocument ? (
            <p className="mode-switch-preview-notice" role="status">
              文档较大（超过 {formatLargeDocumentLimit()} 字符），已跳过完整差异分析。继续切换将直接进入可视化模式，原始 Markdown 不会被修改。
            </p>
          ) : null}

          {!loading && !error && !skippedLargeDocument && hasPreview && preview ? (
            <>
              <div className="mode-switch-preview-summary">
                <span>新增 +{preview.summary.added} / 删除 -{preview.summary.removed}</span>
                <span>共 {preview.summary.itemCount} 项提示</span>
                {highRiskCount > 0 ? (
                  <span className="mode-switch-preview-high-count">高风险 {highRiskCount} 项</span>
                ) : null}
                {preview.summary.truncated ? <span>（部分差异已截断）</span> : null}
              </div>

              {preview.formattingOnly ? (
                <p className="mode-switch-preview-note">
                  仅检测到排版格式变化，Markdown 语义与文本内容保持不变。
                </p>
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
                        {item.risk === 'high' ? '高风险' : CATEGORY_LABELS[item.category]}
                      </span>
                      <span className="mode-switch-preview-item-title">{item.title}</span>
                      {item.line !== null ? (
                        <span className="mode-switch-preview-item-line">第 {item.line} 行</span>
                      ) : null}
                    </div>
                    <p className="mode-switch-preview-item-detail">{item.detail}</p>
                  </li>
                ))}
              </ul>

              {showFullDiff ? (
                preview.summary.added === 0 && preview.summary.removed === 0 ? (
                  <p className="mode-switch-preview-note">
                    原始 Markdown 与切换后 Markdown 文本一致，未检测到逐行差异。
                  </p>
                ) : (
                  <>
                    <div className="mode-switch-preview-diff-heading">
                      <span>原始 Markdown（-）与切换后 Markdown（+）</span>
                    </div>
                    <div
                      className="history-diff mode-switch-preview-diff"
                      aria-label="原始 Markdown 与切换后 Markdown 差异（只读）"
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
              本次会话不再提示
            </label>
          ) : null}
          {!loading && hasPreview ? (
            <button
              type="button"
              className="secondary-btn"
              aria-expanded={showFullDiff}
              onClick={() => setShowFullDiff((previous) => !previous)}
            >
              {showFullDiff ? '收起完整差异' : '查看完整差异'}
            </button>
          ) : null}
          <button
            type="button"
            className="secondary-btn"
            onClick={() => void handleCopyOriginal()}
          >
            复制原 Markdown
          </button>
          {copyStatus !== 'idle' ? (
            <span className="mode-switch-preview-copy-status" role="status">
              {copyStatus === 'copied' ? '已复制原 Markdown' : '复制失败，请手动复制'}
            </span>
          ) : null}
          <button type="button" className="secondary-btn" onClick={onCancel}>
            取消（留在源码）
          </button>
          <button
            type="button"
            className="primary-btn"
            disabled={loading}
            onClick={onContinue}
          >
            继续切换
          </button>
        </div>
      </div>
    </div>
  );
});
