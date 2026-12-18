import { useState } from 'react';
import { X } from 'lucide-react';
import type { ExportTheme, PdfPageSize } from '../../core/markdown/exporter';

interface ExportDialogProps {
  open: boolean;
  defaultTitle: string;
  onExportHtml: (opts: {
    title: string;
    theme: ExportTheme;
    includeFrontMatter: boolean;
  }) => Promise<void>;
  onExportPdf: (opts: {
    title: string;
    pageSize: PdfPageSize;
    marginMm: number;
    includeFrontMatter: boolean;
    showPageHeader: boolean;
  }) => Promise<void>;
  onClose: () => void;
}

export function ExportDialog({
  open,
  defaultTitle,
  onExportHtml,
  onExportPdf,
  onClose,
}: ExportDialogProps) {
  const [format, setFormat] = useState<'html' | 'pdf'>('html');
  const [theme, setTheme] = useState<ExportTheme>('light');
  const [pageSize, setPageSize] = useState<PdfPageSize>('A4');
  const [marginMm, setMarginMm] = useState<number>(18);
  const [includeFrontMatter, setIncludeFrontMatter] = useState<boolean>(true);
  const [showPageHeader, setShowPageHeader] = useState<boolean>(true);
  const [exporting, setExporting] = useState<boolean>(false);

  if (!open) return null;

  const handleConfirm = async () => {
    setExporting(true);
    try {
      if (format === 'html') {
        await onExportHtml({ title: defaultTitle, theme, includeFrontMatter });
      } else {
        await onExportPdf({
          title: defaultTitle,
          pageSize,
          marginMm,
          includeFrontMatter,
          showPageHeader,
        });
      }
      onClose();
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="导出文档"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>导出文档</h3>
          <button type="button" className="panel-close-btn" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body export-form">
          <label className="form-row">
            <span>导出格式</span>
            <select value={format} onChange={(e) => setFormat(e.target.value as 'html' | 'pdf')}>
              <option value="html">HTML（独立网页文件）</option>
              <option value="pdf">PDF（打印导出）</option>
            </select>
          </label>

          {format === 'html' ? (
            <label className="form-row">
              <span>导出主题</span>
              <select value={theme} onChange={(e) => setTheme(e.target.value as ExportTheme)}>
                <option value="light">浅色 (Light)</option>
                <option value="dark">深色 (Dark)</option>
                <option value="paper">暖纸 (Paper)</option>
              </select>
            </label>
          ) : (
            <>
              <label className="form-row">
                <span>纸张大小</span>
                <select value={pageSize} onChange={(e) => setPageSize(e.target.value as PdfPageSize)}>
                  <option value="A4">A4</option>
                  <option value="Letter">Letter</option>
                </select>
              </label>
              <label className="form-row">
                <span>页边距</span>
                <select value={marginMm} onChange={(e) => setMarginMm(Number(e.target.value))}>
                  <option value={12}>窄 (12mm)</option>
                  <option value={18}>标准 (18mm)</option>
                  <option value={25}>宽 (25mm)</option>
                </select>
              </label>
              <label className="form-check">
                <input
                  type="checkbox"
                  checked={showPageHeader}
                  onChange={(e) => setShowPageHeader(e.target.checked)}
                />
                <span>显示页眉（文档标题与日期）</span>
              </label>
            </>
          )}

          <label className="form-check">
            <input
              type="checkbox"
              checked={includeFrontMatter}
              onChange={(e) => setIncludeFrontMatter(e.target.checked)}
            />
            <span>展示 Front Matter 元数据摘要</span>
          </label>

          <div className="modal-footer">
            <button type="button" className="secondary-btn" onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="primary-btn"
              disabled={exporting}
              onClick={() => void handleConfirm()}
            >
              {exporting ? '处理中...' : format === 'html' ? '导出 HTML' : '打开 PDF 打印'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
