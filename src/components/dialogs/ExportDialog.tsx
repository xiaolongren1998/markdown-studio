import { useState } from 'react';
import { X } from 'lucide-react';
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
  type ExportPreset,
  type ExportPresetOptions,
} from '../../core/markdown/exportPresets';
import { useSettingsStore } from '../../stores/settingsStore';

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

type PresetFeedback = { kind: 'error' | 'info'; message: string };
type PendingConfirm =
  | { kind: 'overwrite'; presetId: string }
  | { kind: 'delete'; presetId: string };

export function ExportDialog({
  open,
  defaultTitle,
  onExportHtml,
  onExportPdf,
  onClose,
}: ExportDialogProps) {
  const exportPresets = useSettingsStore((state) => state.exportPresets);
  const saveExportPreset = useSettingsStore((state) => state.saveExportPreset);
  const deleteExportPreset = useSettingsStore((state) => state.deleteExportPreset);

  const [format, setFormat] = useState<'html' | 'pdf'>('html');
  const [theme, setTheme] = useState<ExportTheme>('light');
  const [pageSize, setPageSize] = useState<PdfPageSize>('A4');
  const [marginMm, setMarginMm] = useState<number>(18);
  const [includeFrontMatter, setIncludeFrontMatter] = useState<boolean>(true);
  const [showPageHeader, setShowPageHeader] = useState<boolean>(true);
  const [exporting, setExporting] = useState<boolean>(false);

  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [presetName, setPresetName] = useState<string>('');
  const [presetFeedback, setPresetFeedback] = useState<PresetFeedback | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  if (!open) return null;

  const options: ExportPresetOptions = {
    format,
    theme,
    pageSize,
    marginMm,
    includeFrontMatter,
    showPageHeader,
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
                setFormat(e.target.value as 'html' | 'pdf');
                clearTransientPresetState();
              }}
            >
              <option value="html">HTML（独立网页文件）</option>
              <option value="pdf">PDF（直接保存文件）</option>
            </select>
          </label>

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
          ) : (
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
            </>
          )}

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
            <button
              type="button"
              className="primary-btn"
              disabled={exporting}
              onClick={() => void handleConfirm()}
            >
              {exporting ? '处理中...' : format === 'html' ? '导出 HTML' : '导出 PDF'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
