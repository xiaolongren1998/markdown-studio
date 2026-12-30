import { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import {
  extractMermaidBlocks,
  renderMermaidDiagram,
  type MermaidRenderResult,
} from '../../core/markdown/mermaidRenderer';
import { useI18n } from '../../i18n/useI18n';
import { useDialogFocusTrap } from '../../utils/focusTrap';

interface MermaidPreviewModalProps {
  open: boolean;
  markdown: string;
  theme: 'light' | 'dark';
  onClose: () => void;
}

interface RenderedEntry {
  id: string;
  line: number;
  result: MermaidRenderResult;
}

export function MermaidPreviewModal({
  open,
  markdown,
  theme,
  onClose,
}: MermaidPreviewModalProps) {
  const { t } = useI18n();
  const dialogRef = useDialogFocusTrap(open, onClose);
  const [entries, setEntries] = useState<RenderedEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const renderAll = async () => {
    const blocks = extractMermaidBlocks(markdown);
    if (blocks.length === 0) {
      setEntries([]);
      return;
    }
    setLoading(true);
    const mermaidTheme = theme === 'dark' ? 'dark' : 'default';
    const next: RenderedEntry[] = [];
    for (const block of blocks) {
      const result = await renderMermaidDiagram(block.code, mermaidTheme);
      next.push({ id: block.id, line: block.line, result });
    }
    setEntries(next);
    setLoading(false);
  };

  useEffect(() => {
    if (open) {
      void renderAll();
    }
  }, [open, theme]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="modal-card modal-wide"
        role="dialog"
        aria-modal="true"
        aria-label={t('mermaid.aria')}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>{t('mermaid.title')}</h3>
          <div className="panel-header-actions">
            <button
              type="button"
              className="panel-close-btn"
              onClick={() => void renderAll()}
              title={t('mermaid.rerender')}
              aria-label={t('mermaid.rerender')}
            >
              <RefreshCw size={14} />
            </button>
            <button type="button" className="panel-close-btn" onClick={onClose} title={t('common.close')} aria-label={t('common.close')}>
              <X size={16} />
            </button>
          </div>
        </div>
        <div className="modal-body modal-scroll">
          {loading ? (
            <p className="about-note">{t('mermaid.rendering')}</p>
          ) : entries.length === 0 ? (
            <p className="about-note">{t('mermaid.empty')}</p>
          ) : (
            <div className="mermaid-preview-list">
              {entries.map((entry, idx) => (
                <div key={entry.id} className="mermaid-preview-card">
                  <div className="mermaid-card-title">
                    {t('mermaid.cardTitle', { index: idx + 1, line: entry.line })}
                  </div>
                  {entry.result.svg ? (
                    <div
                      className="mermaid-svg-wrap"
                      dangerouslySetInnerHTML={{ __html: entry.result.svg }}
                    />
                  ) : (
                    <div className="mermaid-error-box">
                      {t('mermaid.syntaxError', {
                        error: entry.result.error ?? t('mermaid.unknownError'),
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
