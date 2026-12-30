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
  PANDOC_INSTALL_URL,
  PANDOC_MIN_VERSION,
  buildPandocInstallGuide,
  formatPandocDetectionMessage,
  getPandocFormatInfo,
  getPandocFormats,
  isPandocExportFormat,
  type PandocDetection,
  type PandocExportFormat,
} from '../../core/markdown/pandocExport';
import { useI18n } from '../../i18n/useI18n';
import { useDialogFocusTrap } from '../../utils/focusTrap';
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
  const { language, t } = useI18n();
  const dialogRef = useDialogFocusTrap(open, onClose);
  const pandocFormats = getPandocFormats(language);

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
  const pandocInfo = isPandocFormat ? getPandocFormatInfo(format, language) : null;
  const pandocAvailable = Boolean(pandocDetection?.available && pandocDetection.supported);

  const handlePickPandocFile = async (kind: 'css' | 'template') => {
    if (!pandocInfo) return;
    const filters =
      kind === 'css'
        ? [{ name: t('export.pandoc.cssFileType'), extensions: pandocInfo.cssExtensions }]
        : [{ name: t('export.pandoc.templateFileType'), extensions: pandocInfo.templateExtensions }];
    try {
      const selected = await pandocExportService.pickAuxiliaryFile(filters);
      if (!selected) return;
      if (kind === 'css') {
        setCssPath(selected);
        setPandocNotice(t('export.pandoc.cssSelected', { path: selected }));
      } else {
        setTemplatePath(selected);
        setPandocNotice(t('export.pandoc.templateSelected', { path: selected }));
      }
    } catch (error) {
      setPandocNotice(
        t('export.pandoc.pickFileFailed', {
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  };

  const handleCopyPandocGuide = async () => {
    try {
      await copyTextToClipboard(buildPandocInstallGuide(language));
      setPandocNotice(t('settings.tools.guideCopied'));
    } catch {
      setPandocNotice(t('settings.tools.guideCopyFailed'));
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
    const validated = validateExportPresetName(presetName, language);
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
      persistPreset(created, t('export.preset.saved', { name }));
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
      setPresetFeedback({ kind: 'info', message: t('export.preset.noChanges') });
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
      nameChanged
        ? t('export.preset.renamedAndSaved', { name })
        : t('export.preset.saved', { name }),
    );
  };

  const handleSaveAsPreset = () => {
    const name = validatePresetNameInput();
    if (name === null) return;
    if (selectedPreset && name === selectedPreset.name) {
      setPresetFeedback({ kind: 'error', message: t('export.preset.saveAsNeedsNewName') });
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
    persistPreset(created, t('export.preset.savedAs', { name }));
  };

  const handleConfirmOverwrite = () => {
    if (!pendingConfirm || pendingConfirm.kind !== 'overwrite') return;
    const target = exportPresets.find((preset) => preset.id === pendingConfirm.presetId);
    const validated = validateExportPresetName(presetName, language);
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
    persistPreset(updated, t('export.preset.overwritten', { name: validated.name }));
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
    setPresetFeedback({ kind: 'info', message: t('export.preset.deleted', { name: target.name }) });
  };

  const handleRestoreDefaults = () => {
    applyOptions(createDefaultExportOptions());
    setSelectedPresetId(null);
    setPresetName('');
    setPendingConfirm(null);
    setPresetFeedback({ kind: 'info', message: t('export.preset.restoredDefaults') });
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
        ref={dialogRef}
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label={t('export.title')}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>{t('export.title')}</h3>
          <button type="button" className="panel-close-btn" onClick={onClose} aria-label={t('export.closeAria')}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body export-form">
          <div className="export-preset-panel">
            <label className="form-row">
              <span>{t('export.preset.section')}</span>
              <select
                aria-label={t('export.preset.selectAria')}
                value={selectedPreset ? selectedPreset.id : ''}
                onChange={(e) => handleSelectPreset(e.target.value)}
              >
                <option value="">{t('export.preset.noneOption')}</option>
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
                aria-label={t('export.preset.nameAria')}
                placeholder={t('export.preset.namePlaceholder')}
                value={presetName}
                onChange={(e) => {
                  setPresetName(e.target.value);
                  clearTransientPresetState();
                }}
              />
              {selectedPreset ? (
                <>
                  <button type="button" className="secondary-btn" onClick={handleSavePreset}>
                    {t('export.preset.saveChanges')}
                  </button>
                  <button type="button" className="secondary-btn" onClick={handleSaveAsPreset}>
                    {t('export.preset.saveAs')}
                  </button>
                  <button type="button" className="secondary-btn" onClick={handleRequestDelete}>
                    {t('export.preset.delete')}
                  </button>
                </>
              ) : (
                <button type="button" className="secondary-btn" onClick={handleSavePreset}>
                  {t('export.preset.saveAsPreset')}
                </button>
              )}
              <button type="button" className="secondary-btn" onClick={handleRestoreDefaults}>
                {t('export.preset.restoreDefaults')}
              </button>
            </div>
            {selectedPreset && presetDirty ? (
              <p className="export-preset-hint">{t('export.preset.dirtyHint')}</p>
            ) : null}
            {selectedPreset && !presetDirty ? (
              <p className="export-preset-hint">{t('export.preset.renameHint')}</p>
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
                    {t('export.preset.overwriteConfirm', { name: confirmTarget?.name ?? '' })}
                  </span>
                ) : (
                  <span>
                    {t('export.preset.deleteConfirm', { name: selectedPreset?.name ?? '' })}
                  </span>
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
                  {pendingConfirm.kind === 'overwrite'
                    ? t('export.preset.confirmOverwrite')
                    : t('export.preset.confirmDelete')}
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={clearTransientPresetState}
                >
                  {t('export.cancel')}
                </button>
              </div>
            ) : null}
          </div>

          <label className="form-row">
            <span>{t('export.format')}</span>
            <select
              value={format}
              onChange={(e) => {
                setFormat(e.target.value as ExportFormat);
                clearTransientPresetState();
              }}
            >
              <option value="html">{t('export.format.html')}</option>
              <option value="pdf">{t('export.format.pdf')}</option>
              <optgroup label={t('export.format.pandocGroup')}>
                {pandocFormats.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>

          {format === 'html' || format === 'pdf' ? (
            <div className="export-enhance-panel" role="group" aria-label={t('export.enhance.aria')}>
              <label className="form-check">
                <input
                  type="checkbox"
                  checked={includeToc}
                  onChange={(e) => {
                    setIncludeToc(e.target.checked);
                    clearTransientPresetState();
                  }}
                />
                <span>{t('export.enhance.toc')}</span>
              </label>
              {includeToc ? (
                <label className="form-row">
                  <span>{t('export.enhance.tocDepth')}</span>
                  <select
                    value={tocMaxDepth}
                    onChange={(e) => {
                      setTocMaxDepth(Number(e.target.value));
                      clearTransientPresetState();
                    }}
                  >
                    {[2, 3, 4, 5, 6].map((depth) => (
                      <option key={depth} value={depth}>
                        {t('export.enhance.tocDepthOption', { depth })}
                      </option>
                    ))}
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
                <span>{t('export.enhance.lineNumbers')}</span>
              </label>
              <p className="export-preset-hint">{t('export.enhance.hint')}</p>
            </div>
          ) : null}

          {format === 'html' ? (
            <label className="form-row">
              <span>{t('export.theme')}</span>
              <select
                value={theme}
                onChange={(e) => {
                  setTheme(e.target.value as ExportTheme);
                  clearTransientPresetState();
                }}
              >
                <option value="light">{t('export.themeLight')}</option>
                <option value="dark">{t('export.themeDark')}</option>
                <option value="paper">{t('export.themePaper')}</option>
              </select>
            </label>
          ) : format === 'pdf' ? (
            <>
              <label className="form-row">
                <span>{t('export.pageSize')}</span>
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
                <span>{t('export.margin')}</span>
                <select
                  value={marginMm}
                  onChange={(e) => {
                    setMarginMm(Number(e.target.value));
                    clearTransientPresetState();
                  }}
                >
                  <option value={12}>{t('export.marginNarrow')}</option>
                  <option value={18}>{t('export.marginStandard')}</option>
                  <option value={25}>{t('export.marginWide')}</option>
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
                <span>{t('export.header')}</span>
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
                <span>{t('export.pageNumbers')}</span>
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
                <span>{t('export.hideFirstPageNumber')}</span>
              </label>
              <label className="form-row">
                <span>{t('export.headerTemplate')}</span>
                <input
                  type="text"
                  aria-label={t('export.headerTemplateAria')}
                  placeholder={t('export.headerTemplatePlaceholder', {
                    title: '{title}',
                    date: '{date}',
                    page: '{page}',
                    total: '{total}',
                  })}
                  value={headerTemplate}
                  onChange={(e) => {
                    setHeaderTemplate(e.target.value);
                    clearTransientPresetState();
                  }}
                />
              </label>
              <label className="form-row">
                <span>{t('export.footerTemplate')}</span>
                <input
                  type="text"
                  aria-label={t('export.footerTemplateAria')}
                  placeholder={t('export.footerTemplatePlaceholder')}
                  value={footerTemplate}
                  onChange={(e) => {
                    setFooterTemplate(e.target.value);
                    clearTransientPresetState();
                  }}
                />
              </label>
              <p className="export-preset-hint">
                {t('export.templateHint', {
                  title: '{title}',
                  date: '{date}',
                  page: '{page}',
                  total: '{total}',
                })}
              </p>
            </>
          ) : null}

          {isPandocFormat && pandocInfo ? (
            <div className="export-pandoc-panel" role="group" aria-label={t('export.pandoc.aria')}>
              <p className="export-preset-hint">{pandocInfo.description}</p>
              <p
                className={`export-pandoc-status${pandocAvailable ? ' is-ready' : ' is-warning'}`}
                role="status"
              >
                {pandocChecking
                  ? t('export.pandoc.checking')
                  : pandocDetection
                    ? formatPandocDetectionMessage(pandocDetection, language)
                    : t('export.pandoc.notDetected')}
              </p>
              <div className="export-pandoc-actions">
                <button
                  type="button"
                  className="secondary-btn"
                  disabled={pandocChecking}
                  onClick={() => void refreshPandocDetection()}
                >
                  {t('settings.tools.redetect')}
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => openExternalUrl(PANDOC_INSTALL_URL)}
                >
                  {t('settings.tools.openGuide')}
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => void handleCopyPandocGuide()}
                >
                  {t('settings.tools.copyGuide')}
                </button>
              </div>
              {pandocNotice ? (
                <p className="export-preset-hint" role="status">
                  {pandocNotice}
                </p>
              ) : null}
              {!pandocChecking && !pandocAvailable ? (
                <p className="export-pandoc-warning" role="alert">
                  {t('export.pandoc.unavailableWarning', { version: PANDOC_MIN_VERSION })}
                </p>
              ) : null}
              <p className="export-preset-hint">{t('settings.tools.highlightLimitation')}</p>
              {pandocInfo.supportsCss ? (
                <div className="export-pandoc-file">
                  <span>{pandocInfo.cssLabel}</span>
                  <span className="export-pandoc-file-path">{cssPath || t('export.pandoc.notSelected')}</span>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => void handlePickPandocFile('css')}
                  >
                    {t('export.pandoc.choose')}
                  </button>
                  {cssPath ? (
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => setCssPath('')}
                    >
                      {t('export.pandoc.clear')}
                    </button>
                  ) : null}
                </div>
              ) : null}
              {pandocInfo.supportsTemplate ? (
                <div className="export-pandoc-file">
                  <span>{pandocInfo.templateLabel}</span>
                  <span className="export-pandoc-file-path">{templatePath || t('export.pandoc.notSelected')}</span>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => void handlePickPandocFile('template')}
                  >
                    {t('export.pandoc.choose')}
                  </button>
                  {templatePath ? (
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => setTemplatePath('')}
                    >
                      {t('export.pandoc.clear')}
                    </button>
                  ) : null}
                </div>
              ) : null}
              <p className="export-preset-hint">{t('export.pandoc.tempHint')}</p>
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
            <span>{t('export.frontMatterSummary')}</span>
          </label>

          <div className="modal-footer">
            <button type="button" className="secondary-btn" onClick={onClose}>
              {t('export.cancel')}
            </button>
            {exporting && isPandocFormat ? (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => void pandocExportService.cancelActiveExport()}
              >
                {t('export.cancelExport')}
              </button>
            ) : null}
            {exporting && format === 'pdf' ? (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => void exportService.cancelPdfExport()}
              >
                {t('export.cancelExport')}
              </button>
            ) : null}
            <button
              type="button"
              className="primary-btn"
              disabled={exporting || (isPandocFormat && !pandocAvailable)}
              onClick={() => void handleConfirm()}
            >
              {exporting
                ? t('export.processing')
                : format === 'html'
                  ? t('export.confirmHtml')
                  : format === 'pdf'
                    ? t('export.confirmPdf')
                    : t('export.confirmFormat', { format: format.toUpperCase() })}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
