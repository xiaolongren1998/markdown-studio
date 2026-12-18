import { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import {
  extractMermaidBlocks,
  renderMermaidDiagram,
  type MermaidRenderResult,
} from '../../core/markdown/mermaidRenderer';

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
        className="modal-card modal-wide"
        role="dialog"
        aria-modal="true"
        aria-label="Mermaid 图表预览"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>Mermaid 图表预览（按需渲染）</h3>
          <div className="panel-header-actions">
            <button
              type="button"
              className="panel-close-btn"
              onClick={() => void renderAll()}
              title="重新渲染"
            >
              <RefreshCw size={14} />
            </button>
            <button type="button" className="panel-close-btn" onClick={onClose} title="关闭">
              <X size={16} />
            </button>
          </div>
        </div>
        <div className="modal-body modal-scroll">
          {loading ? (
            <p className="about-note">正在渲染 Mermaid 图表...</p>
          ) : entries.length === 0 ? (
            <p className="about-note">当前文档未包含 ```mermaid 代码块。</p>
          ) : (
            <div className="mermaid-preview-list">
              {entries.map((entry, idx) => (
                <div key={entry.id} className="mermaid-preview-card">
                  <div className="mermaid-card-title">
                    图表 #{idx + 1}（第 {entry.line} 行）
                  </div>
                  {entry.result.svg ? (
                    <div
                      className="mermaid-svg-wrap"
                      dangerouslySetInnerHTML={{ __html: entry.result.svg }}
                    />
                  ) : (
                    <div className="mermaid-error-box">
                      语法错误：{entry.result.error ?? '未知错误'}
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
