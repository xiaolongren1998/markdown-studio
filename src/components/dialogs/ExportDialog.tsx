import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { ExportTheme, PdfPageSize } from '../../core/markdown/exporter';
import {
  EXPORT_PRESET_VERSION,
  areExportPresetOptionsEqual,
  cloneExportPresetOptions,
  createDefaultExportOptions,
  createExportPreset,
  findExportPresetByName,
  normalizeExportPresetName,
  validateExportPresetName,
  type ExportFormat,
  type ExportPreset,
  type ExportPresetOptions,
} from '../../core/markdown/exportPresets';
import {
  PANDOC_FORMATS,
  PANDOC_HIGHLIGHT_LIMITATION_NOTE,
  PANDOC_INSTALL_URL,
  PANDOC_MIN_VERSION,
  buildPandocInstallGuide,
  formatPandocDetectionMessage,
  getPandocFormatInfo,
  isPandocExportFormat,
  type PandocDetection,
  type PandocExportFormat,
} from '../../core/markdown/pandocExport';
import { pandocExportService } from '../../services/export-service/pandocExportService';
import { exportService } from '../../services/export-service/exportService';
import { useSettingsStore } from '../../stores/settingsStore';
import { copyTextToClipboard } from '../../utils/clipboard';

interface ExportDialogProps {
  open: boolean;
  defaultTitle: string;
  onExportHtml: (opts: {
    title: string;
    theme: ExportTheme;
    includeFrontMatter: boolean;
    includeToc: boolean;
    tocMaxDepth: number;
    codeLineNumbers: boolean;
  }) => Promise<void>;
  onExportPdf: (opts: {
    title: string;
    pageSize: PdfPageSize;
    marginMm: number;
    includeFrontMatter: boolean;
    showPageHeader: boolean;
    includeToc: boolean;
    tocMaxDepth: number;
    codeLineNumbers: boolean;
    showPageNumbers: boolean;
    hideFirstPageNumber: boolean;
    headerTemplate: string;
    footerTemplate: string;
  }) => Promise<void>;
  onExportPandoc: (opts: {
    title: string;
    format: PandocExportFormat;
    cssPath?: string;
    templatePath?: string;
  }) => Promise<void>;
  onClose: () => void;
}

function openExternalUrl(url: string): void {
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    void openUrl(url).catch(() => undefined);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

type PresetFeedback = { kind: 'error' | 'info'; message: string };
type PendingConfirm =
  | { kind: 'overwrite'; presetId: string }
  | { kind: 'delete'; presetId: string };

export function ExportDialog({
  open,
  defaultTitle,
  onExportHtml,
  onExportPdf,
  onExportPandoc,
  onClose,
}: ExportDialogProps) {
  const exportPresets = useSettingsStore((state) => state.exportPresets);
  const saveExportPreset = useSettingsStore((state) => state.saveExportPreset);
  const deleteExportPreset = useSettingsStore((state) => state.deleteExportPreset);
  const pandocPath = useSettingsStore((state) => state.pandocPath);

  const [format, setFormat] = useState<ExportFormat>('html');
  const [theme, setTheme] = useState<ExportTheme>('light');
  const [pageSize, setPageSize] = useState<PdfPageSize>('A4');
  const [marginMm, setMarginMm] = useState<number>(18);
  const [includeFrontMatter, setIncludeFrontMatter] = useState<boolean>(true);
  const [showPageHeader, setShowPageHeader] = useState<boolean>(true);
  const [includeToc, setIncludeToc] = useState<boolean>(false);
  const [tocMaxDepth, setTocMaxDepth] = useState<number>(3);
  const [codeLineNumbers, setCodeLineNumbers] = useState<boolean>(false);
  const [showPageNumbers, setShowPageNumbers] = useState<boolean>(false);
  const [hideFirstPageNumber, setHideFirstPageNumber] = useState<boolean>(false);
  const [headerTemplate, setHeaderTemplate] = useState<string>('');
  const [footerTemplate, setFooterTemplate] = useState<string>('');
  const [exporting, setExporting] = useState<boolean>(false);

  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [presetName, setPresetName] = useState<string>('');
  const [presetFeedback, setPresetFeedback] = useState<PresetFeedback | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  const [pandocDetection, setPandocDetection] = useState<PandocDetection | null>(null);
  const [pandocChecking, setPandocChecking] = useState<boolean>(false);
  const [pandocNotice, setPandocNotice] = useState<string>('');
  const [cssPath, setCssPath] = useState<string>('');
  const [templatePath, setTemplatePath] = useState<string>('');
  const detectionRequestRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const requestId = ++detectionRequestRef.current;
    setPandocChecking(true);
    setPandocNotice('');
    void pandocExportService
      .detectPandoc(pandocPath)
      .then((result) => {
        if (cancelled || requestId !== detectionRequestRef.current) return;
        setPandocDetection(result);
      })
      .finally(() => {
        if (cancelled || requestId !== detectionRequestRef.current) return;
        setPandocChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, pandocPath]);

  if (!open) return null;

  const refreshPandocDetection = async () => {
    const requestId = ++detectionRequestRef.current;
    setPandocChecking(true);
    setPandocNotice('');
    try {
      const result = await pandocExportService.detectPandoc(pandocPath);
      if (requestId !== detectionRequestRef.current) return;
      setPandocDetection(result);
    } finally {
      if (requestId === detectionRequestRef.current) {
        setPandocChecking(false);
      }
    }
  };

  const isPandocFormat = isPandocExportFormat(format);
  const pandocInfo = isPandocFormat ? getPandocFormatInfo(format) : null;
  const pandocAvailable = Boolean(pandocDetection?.available && pandocDetection.supported);

  const handlePickPandocFile = async (kind: 'css' | 'template') => {
    if (!pandocInfo) return;
    const filters =
      kind === 'css'
        ? [{ name: 'CSS 样式文件', extensions: pandocInfo.cssExtensions }]
        : [{ name: '模板文件', extensions: pandocInfo.templateExtensions }];
    try {
      const selected = await pandocExportService.pickAuxiliaryFile(filters);
      if (!selected) return;
      if (kind === 'css') {
        setCssPath(selected);
        setPandocNotice(`已选择 CSS 文件：${selected}`);
      } else {
        setTemplatePath(selected);
        setPandocNotice(`已选择模板文件：${selected}`);
      }
    } catch (error) {
      setPandocNotice(
        `选择文件失败：${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };

  const handleCopyPandocGuide = async () => {
    try {
      await copyTextToClipboard(buildPandocInstallGuide());
      setPandocNotice('已复制 Pandoc 安装指引');
    } catch {
      setPandocNotice('复制安装指引失败，请检查剪贴板权限');
    }
  };

  const options: ExportPresetOptions = {
    format,
    theme,
    pageSize,
    marginMm,
    includeFrontMatter,
    showPageHeader,
    includeToc,
    tocMaxDepth,
    codeLineNumbers,
    showPageNumbers,
    hideFirstPageNumber,
    headerTemplate,
    footerTemplate,
  };
  const selectedPreset = selectedPresetId
    ? exportPresets.find((preset) => preset.id === selectedPresetId) ?? null
    : null;
  const normalizedPresetName = normalizeExportPresetName(presetName);
  const presetDirty = selectedPreset
    ? !areExportPresetOptionsEqual(selectedPreset.options, options) ||
      normalizedPresetName !== selectedPreset.name
    : false;

  const clearTransientPresetState = () => {
    setPendingConfirm(null);
    setPresetFeedback(null);
  };

  const applyOptions = (next: ExportPresetOptions) => {
    setFormat(next.format);
    setTheme(next.theme);
    setPageSize(next.pageSize);
    setMarginMm(next.marginMm);
    setIncludeFrontMatter(next.includeFrontMatter);
    setShowPageHeader(next.showPageHeader);
    setIncludeToc(next.includeToc);
    setTocMaxDepth(next.tocMaxDepth);
    setCodeLineNumbers(next.codeLineNumbers);
    setShowPageNumbers(next.showPageNumbers);
    setHideFirstPageNumber(next.hideFirstPageNumber);
    setHeaderTemplate(next.headerTemplate);
    setFooterTemplate(next.footerTemplate);
  };

  const persistPreset = (preset: ExportPreset, message: string) => {
    saveExportPreset(preset);
    setSelectedPresetId(preset.id);
    setPresetName(preset.name);
    setPendingConfirm(null);
    setPresetFeedback({ kind: 'info', message });
  };

  const validatePresetNameInput = (): string | null => {
    const validated = validateExportPresetName(presetName);
    if (!validated.ok) {
      setPendingConfirm(null);
      setPresetFeedback({ kind: 'error', message: validated.error });
      return null;
    }
    return validated.name;
  };

  const handleSelectPreset = (presetId: string) => {
    clearTransientPresetState();
    if (!presetId) {
      setSelectedPresetId(null);
      setPresetName('');
      return;
    }
    const preset = exportPresets.find((entry) => entry.id === presetId);
    if (!preset) return;
    setSelectedPresetId(preset.id);
    setPresetName(preset.name);
    applyOptions(cloneExportPresetOptions(preset.options));
  };

  const handleSavePreset = () => {
    const name = validatePresetNameInput();
    if (name === null) return;
    setPresetFeedback(null);

    if (!selectedPreset) {
      const conflict = findExportPresetByName(exportPresets, name);
      if (conflict) {
        setPendingConfirm({ kind: 'overwrite', presetId: conflict.id });
        return;
      }
      const created = createExportPreset(
        name,
        options,
        exportPresets.map((preset) => preset.id),
      );
      persistPreset(created, `已保存预设「${name}」`);
      return;
    }

    const conflict = findExportPresetByName(exportPresets, name, selectedPreset.id);
    if (conflict) {
      setPendingConfirm({ kind: 'overwrite', presetId: conflict.id });
      return;
    }

    const nameChanged = name !== selectedPreset.name;
    const optionsChanged = !areExportPresetOptionsEqual(selectedPreset.options, options);
    if (!nameChanged && !optionsChanged) {
      setPresetFeedback({ kind: 'info', message: '当前预设没有未保存的修改' });
      return;
    }
    const updated: ExportPreset = {
      ...selectedPreset,
      name,
      version: EXPORT_PRESET_VERSION,
      options: cloneExportPresetOptions(options),
    };
    persistPreset(
      updated,
      nameChanged ? `已重命名并保存预设「${name}」` : `已保存预设「${name}」`,
    );
  };

  const handleSaveAsPreset = () => {
    const name = validatePresetNameInput();
    if (name === null) return;
    if (selectedPreset && name === selectedPreset.name) {
      setPresetFeedback({ kind: 'error', message: '另存为需要输入新的预设名称' });
      return;
    }
    setPresetFeedback(null);
    const conflict = findExportPresetByName(exportPresets, name);
    if (conflict) {
      setPendingConfirm({ kind: 'overwrite', presetId: conflict.id });
      return;
    }
    const created = createExportPreset(
      name,
      options,
      exportPresets.map((preset) => preset.id),
    );
    persistPreset(created, `已另存为预设「${name}」`);
  };

  const handleConfirmOverwrite = () => {
    if (!pendingConfirm || pendingConfirm.kind !== 'overwrite') return;
    const target = exportPresets.find((preset) => preset.id === pendingConfirm.presetId);
    const validated = validateExportPresetName(presetName);
    if (!target || !validated.ok) {
      setPendingConfirm(null);
      return;
    }
    const updated: ExportPreset = {
      ...target,
      name: validated.name,
      version: EXPORT_PRESET_VERSION,
      options: cloneExportPresetOptions(options),
    };
    persistPreset(updated, `已覆盖预设「${validated.name}」`);
  };

  const handleRequestDelete = () => {
    if (!selectedPreset) return;
    setPendingConfirm({ kind: 'delete', presetId: selectedPreset.id });
  };

  const handleConfirmDelete = () => {
    if (!pendingConfirm || pendingConfirm.kind !== 'delete') return;
    const target = exportPresets.find((preset) => preset.id === pendingConfirm.presetId);
    if (!target) {
      setPendingConfirm(null);
      return;
    }
    deleteExportPreset(target.id);
    setSelectedPresetId(null);
    setPresetName('');
    setPendingConfirm(null);
    setPresetFeedback({ kind: 'info', message: `已删除预设「${target.name}」` });
  };

  const handleRestoreDefaults = () => {
    applyOptions(createDefaultExportOptions());
    setSelectedPresetId(null);
    setPresetName('');
    setPendingConfirm(null);
    setPresetFeedback({ kind: 'info', message: '已恢复默认导出配置' });
  };

  const handleConfirm = async () => {
    setExporting(true);
    try {
      if (format === 'html') {
        await onExportHtml({
          title: defaultTitle,
          theme,
          includeFrontMatter,
          includeToc,
          tocMaxDepth,
          codeLineNumbers,
        });
      } else if (format === 'pdf') {
        await onExportPdf({
          title: defaultTitle,
          pageSize,
          marginMm,
          includeFrontMatter,
          showPageHeader,
          includeToc,
          tocMaxDepth,
          codeLineNumbers,
          showPageNumbers,
          hideFirstPageNumber,
          headerTemplate,
          footerTemplate,
        });
      } else {
        await onExportPandoc({
          title: defaultTitle,
          format,
          cssPath: cssPath || undefined,
          templatePath: templatePath || undefined,
        });
      }
      onClose();
    } finally {
      setExporting(false);
    }
  };

  const confirmTarget =
    pendingConfirm && pendingConfirm.kind === 'overwrite'
      ? exportPresets.find((preset) => preset.id === pendingConfirm.presetId)
      : undefined;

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
          <div className="export-preset-panel">
            <label className="form-row">
              <span>导出预设</span>
              <select
                aria-label="导出预设"
                value={selectedPreset ? selectedPreset.id : ''}
                onChange={(e) => handleSelectPreset(e.target.value)}
              >
                <option value="">未选择预设（默认配置）</option>
                {exportPresets.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="export-preset-actions">
              <input
                className="export-preset-name"
                aria-label="预设名称"
                placeholder="预设名称（最多 40 个字符）"
                value={presetName}
                onChange={(e) => {
                  setPresetName(e.target.value);
                  clearTransientPresetState();
                }}
              />
              {selectedPreset ? (
                <>
                  <button type="button" className="secondary-btn" onClick={handleSavePreset}>
                    保存修改
                  </button>
                  <button type="button" className="secondary-btn" onClick={handleSaveAsPreset}>
                    另存为
                  </button>
                  <button type="button" className="secondary-btn" onClick={handleRequestDelete}>
                    删除
                  </button>
                </>
              ) : (
                <button type="button" className="secondary-btn" onClick={handleSavePreset}>
                  保存为预设
                </button>
              )}
              <button type="button" className="secondary-btn" onClick={handleRestoreDefaults}>
                恢复默认
              </button>
            </div>
            {selectedPreset && presetDirty ? (
              <p className="export-preset-hint">
                当前预设已修改（仅本次导出临时生效），点击“保存修改”或“另存为”后才会持久化。
              </p>
            ) : null}
            {selectedPreset && !presetDirty ? (
              <p className="export-preset-hint">修改预设名称后点击“保存修改”可重命名预设。</p>
            ) : null}
            {presetFeedback ? (
              <p
                className={`export-preset-hint${presetFeedback.kind === 'error' ? ' is-error' : ''}`}
                role={presetFeedback.kind === 'error' ? 'alert' : 'status'}
              >
                {presetFeedback.message}
              </p>
            ) : null}
            {pendingConfirm ? (
              <div className="export-preset-confirm">
                {pendingConfirm.kind === 'overwrite' ? (
                  <span>
                    已存在同名预设「{confirmTarget?.name ?? ''}」，覆盖后其配置将替换为当前设置。
                  </span>
                ) : (
                  <span>确认删除预设「{selectedPreset?.name ?? ''}」？删除后无法恢复。</span>
                )}
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={
                    pendingConfirm.kind === 'overwrite'
                      ? handleConfirmOverwrite
                      : handleConfirmDelete
                  }
                >
                  {pendingConfirm.kind === 'overwrite' ? '确认覆盖' : '确认删除'}
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={clearTransientPresetState}
                >
                  取消
                </button>
              </div>
            ) : null}
          </div>

          <label className="form-row">
            <span>导出格式</span>
            <select
              value={format}
              onChange={(e) => {
                setFormat(e.target.value as ExportFormat);
                clearTransientPresetState();
              }}
            >
              <option value="html">HTML（独立网页文件）</option>
              <option value="pdf">PDF（直接保存文件）</option>
              <optgroup label="Pandoc 扩展格式（需本机安装 Pandoc）">
                {PANDOC_FORMATS.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>

          {format === 'html' || format === 'pdf' ? (
            <div className="export-enhance-panel" role="group" aria-label="目录与代码块">
              <label className="form-check">
                <input
                  type="checkbox"
                  checked={includeToc}
                  onChange={(e) => {
                    setIncludeToc(e.target.checked);
                    clearTransientPresetState();
                  }}
                />
                <span>生成目录（TOC）</span>
              </label>
              {includeToc ? (
                <label className="form-row">
                  <span>目录深度</span>
                  <select
                    value={tocMaxDepth}
                    onChange={(e) => {
                      setTocMaxDepth(Number(e.target.value));
                      clearTransientPresetState();
                    }}
                  >
                    <option value={2}>最多 2 级</option>
                    <option value={3}>最多 3 级</option>
                    <option value={4}>最多 4 级</option>
                    <option value={5}>最多 5 级</option>
                    <option value={6}>最多 6 级</option>
                  </select>
                </label>
              ) : null}
              <label className="form-check">
                <input
                  type="checkbox"
                  checked={codeLineNumbers}
                  onChange={(e) => {
                    setCodeLineNumbers(e.target.checked);
                    clearTransientPresetState();
                  }}
                />
                <span>代码块显示行号</span>
              </label>
              <p className="export-preset-hint">
                目录使用标题锚点生成可点击链接；代码块行号由 CSS 计数器渲染，不会混入复制的代码文本。
              </p>
            </div>
          ) : null}

          {format === 'html' ? (
            <label className="form-row">
              <span>导出主题</span>
              <select
                value={theme}
                onChange={(e) => {
                  setTheme(e.target.value as ExportTheme);
                  clearTransientPresetState();
                }}
              >
                <option value="light">浅色 (Light)</option>
                <option value="dark">深色 (Dark)</option>
                <option value="paper">暖纸 (Paper)</option>
              </select>
            </label>
          ) : format === 'pdf' ? (
            <>
              <label className="form-row">
                <span>纸张大小</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(e.target.value as PdfPageSize);
                    clearTransientPresetState();
                  }}
                >
                  <option value="A4">A4</option>
                  <option value="Letter">Letter</option>
                </select>
              </label>
              <label className="form-row">
                <span>页边距</span>
                <select
                  value={marginMm}
                  onChange={(e) => {
                    setMarginMm(Number(e.target.value));
                    clearTransientPresetState();
                  }}
                >
                  <option value={12}>窄 (12mm)</option>
                  <option value={18}>标准 (18mm)</option>
                  <option value={25}>宽 (25mm)</option>
                </select>
              </label>
              <label className="form-check">
                <input
                  type="checkbox"
                  checked={showPageHeader}
                  onChange={(e) => {
                    setShowPageHeader(e.target.checked);
                    clearTransientPresetState();
                  }}
                />
                <span>显示页眉（文档标题与日期）</span>
              </label>
              <label className="form-check">
                <input
                  type="checkbox"
                  checked={showPageNumbers}
                  onChange={(e) => {
                    setShowPageNumbers(e.target.checked);
                    clearTransientPresetState();
                  }}
                />
                <span>显示页码</span>
              </label>
              <label className="form-check">
                <input
                  type="checkbox"
                  checked={hideFirstPageNumber}
                  onChange={(e) => {
                    setHideFirstPageNumber(e.target.checked);
                    clearTransientPresetState();
                  }}
                />
                <span>首页不显示页码</span>
              </label>
              <label className="form-row">
                <span>页眉文本（可选）</span>
                <input
                  type="text"
                  aria-label="页眉文本"
                  placeholder="支持 {title} {date} {page} {total}，留空不显示"
                  value={headerTemplate}
                  onChange={(e) => {
                    setHeaderTemplate(e.target.value);
                    clearTransientPresetState();
                  }}
                />
              </label>
              <label className="form-row">
                <span>页脚文本（可选）</span>
                <input
                  type="text"
                  aria-label="页脚文本"
                  placeholder="留空且勾选“显示页码”时使用默认页码"
                  value={footerTemplate}
                  onChange={(e) => {
                    setFooterTemplate(e.target.value);
                    clearTransientPresetState();
                  }}
                />
              </label>
              <p className="export-preset-hint">
                占位符：{'{title}'} 标题、{'{date}'} 日期、{'{page}'} 当前页、{'{total}'} 总页数；页眉页脚通过打印页边距区域渲染。
              </p>
            </>
          ) : null}

          {isPandocFormat && pandocInfo ? (
            <div className="export-pandoc-panel" role="group" aria-label="Pandoc 导出设置">
              <p className="export-preset-hint">{pandocInfo.description}</p>
              <p
                className={`export-pandoc-status${pandocAvailable ? ' is-ready' : ' is-warning'}`}
                role="status"
              >
                {pandocChecking
                  ? '正在检测本机 Pandoc...'
                  : pandocDetection
                    ? formatPandocDetectionMessage(pandocDetection)
                    : '尚未检测 Pandoc'}
              </p>
              <div className="export-pandoc-actions">
                <button
                  type="button"
                  className="secondary-btn"
                  disabled={pandocChecking}
                  onClick={() => void refreshPandocDetection()}
                >
                  重新检测
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => openExternalUrl(PANDOC_INSTALL_URL)}
                >
                  打开安装指引
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => void handleCopyPandocGuide()}
                >
                  复制安装指引
                </button>
              </div>
              {pandocNotice ? (
                <p className="export-preset-hint" role="status">
                  {pandocNotice}
                </p>
              ) : null}
              {!pandocChecking && !pandocAvailable ? (
                <p className="export-pandoc-warning" role="alert">
                  {`未检测到可用的 Pandoc（需要 ${PANDOC_MIN_VERSION} 或更高版本），DOCX / EPUB / LaTeX 导出已禁用；HTML 与 PDF 导出不受影响。可在“设置 → 外部工具”中配置 Pandoc 可执行文件路径。`}
                </p>
              ) : null}
              <p className="export-preset-hint">{PANDOC_HIGHLIGHT_LIMITATION_NOTE}</p>
              {pandocInfo.supportsCss ? (
                <div className="export-pandoc-file">
                  <span>{pandocInfo.cssLabel}</span>
                  <span className="export-pandoc-file-path">{cssPath || '未选择'}</span>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => void handlePickPandocFile('css')}
                  >
                    选择...
                  </button>
                  {cssPath ? (
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => setCssPath('')}
                    >
                      清除
                    </button>
                  ) : null}
                </div>
              ) : null}
              {pandocInfo.supportsTemplate ? (
                <div className="export-pandoc-file">
                  <span>{pandocInfo.templateLabel}</span>
                  <span className="export-pandoc-file-path">{templatePath || '未选择'}</span>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => void handlePickPandocFile('template')}
                  >
                    选择...
                  </button>
                  {templatePath ? (
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => setTemplatePath('')}
                    >
                      清除
                    </button>
                  ) : null}
                </div>
              ) : null}
              <p className="export-preset-hint">
                导出时会把当前 Markdown 写入临时文件交给本机 Pandoc 处理，失败、超时或取消不会覆盖已有目标文件；相对路径图片从文档目录与工作区目录解析。
              </p>
            </div>
          ) : null}

          <label className="form-check">
            <input
              type="checkbox"
              checked={includeFrontMatter}
              onChange={(e) => {
                setIncludeFrontMatter(e.target.checked);
                clearTransientPresetState();
              }}
            />
            <span>展示 Front Matter 元数据摘要</span>
          </label>

          <div className="modal-footer">
            <button type="button" className="secondary-btn" onClick={onClose}>
              取消
            </button>
            {exporting && isPandocFormat ? (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => void pandocExportService.cancelActiveExport()}
              >
                取消导出
              </button>
            ) : null}
            {exporting && format === 'pdf' ? (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => void exportService.cancelPdfExport()}
              >
                取消导出
              </button>
            ) : null}
            <button
              type="button"
              className="primary-btn"
              disabled={exporting || (isPandocFormat && !pandocAvailable)}
              onClick={() => void handleConfirm()}
            >
              {exporting
                ? '处理中...'
                : format === 'html'
                  ? '导出 HTML'
                  : format === 'pdf'
                    ? '导出 PDF'
                    : `导出 ${format.toUpperCase()}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
