import { useEffect, useRef, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { openUrl } from '@tauri-apps/plugin-opener';
import {
  APP_DESCRIPTION,
  APP_ISSUES_URL,
  APP_LICENSE,
  APP_NAME,
  APP_PRIVACY_URL,
  APP_RELEASES_URL,
  APP_REPOSITORY_URL,
  APP_VERSION,
} from '../../configs/appInfo';
import {
  COMMANDS,
  COMMAND_CATEGORY_ORDER,
  getCommandCategoryLabel,
  getCommandTitle,
  getConflictingCommandIds,
  getEffectiveShortcuts,
  getReservedShortcutReason,
} from '../../core/commands/commandRegistry';
import { useI18n } from '../../i18n/useI18n';
import { useDialogFocusTrap } from '../../utils/focusTrap';
import type { TranslationKey } from '../../i18n';
import { useSettingsStore } from '../../stores/settingsStore';
import {
  TYPOGRAPHY_RULE_ORDER,
  getTypographyRuleDescription,
  getTypographyRuleLabel,
} from '../../core/markdown/typography';
import {
  PARAGRAPH_FOCUS_DIM_LEVELS,
  PARAGRAPH_FOCUS_MODE_ORDER,
  getParagraphFocusDimLevelLabel,
  getParagraphFocusModeLabel,
  type ParagraphFocusDimLevel,
  type ParagraphFocusMode,
} from '../../core/markdown/focus';
import {
  MARKDOWN_EXTENSION_ORDER,
  getMarkdownExtensionDescription,
  getMarkdownExtensionLabel,
} from '../../core/markdown/extensions';
import {
  PANDOC_INSTALL_URL,
  PANDOC_MIN_VERSION,
  buildPandocInstallGuide,
  formatPandocDetectionMessage,
  validatePandocPathInput,
  type PandocDetection,
} from '../../core/markdown/pandocExport';
import { pandocExportService } from '../../services/export-service/pandocExportService';
import { copyTextToClipboard } from '../../utils/clipboard';
import {
  AUTO_SAVE_DELAY_RANGE,
  EDITOR_FONT_SIZE_RANGE,
  EDITOR_LINE_HEIGHT_RANGE,
  HISTORY_MAX_DAYS_RANGE,
  HISTORY_MAX_SNAPSHOTS_RANGE,
  PARAGRAPH_SPACING_RANGE,
  SUPPORTED_LANGUAGES,
  type Language,
  type ThemePack,
  type TypographyPresetId,
} from '../../types/settings';
import {
  TYPOGRAPHY_PRESETS,
  getTypographyPreset,
} from '../../features/typography/typographyPresets';
import {
  getThemePackVariableDocs,
  serializeThemePackTemplate,
} from '../../features/theme/themePack';
import { themePackService } from '../../services/theme-service/themePackService';
import { formatShortcutDisplay, isBindableShortcut, shortcutFromKeyboardEvent } from '../../utils/keyboard';
import { appDialog } from './appDialogStore';
import {
  parseSettingsImport,
  settingsTransferService,
} from '../../services/storage-service/settingsTransfer';

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
}

type SettingsSection = 'appearance' | 'editor' | 'files' | 'tools' | 'shortcuts' | 'about';

const SECTIONS: Array<{ id: SettingsSection; labelKey: TranslationKey }> = [
  { id: 'appearance', labelKey: 'settings.section.appearance' },
  { id: 'editor', labelKey: 'settings.section.editor' },
  { id: 'files', labelKey: 'settings.section.files' },
  { id: 'tools', labelKey: 'settings.section.tools' },
  { id: 'shortcuts', labelKey: 'settings.section.shortcuts' },
  { id: 'about', labelKey: 'settings.section.about' },
];

const THEME_PACK_BASE_LABEL_KEYS: Record<ThemePack['base'], TranslationKey> = {
  light: 'settings.themePack.baseLight',
  dark: 'settings.themePack.baseDark',
  both: 'settings.themePack.baseBoth',
};

interface PendingBinding {
  commandId: string;
  shortcut: string;
  kind: 'duplicate' | 'reserved';
  conflictIds: string[];
  reason?: string;
}

function openExternalUrl(url: string): void {
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    void openUrl(url).catch(() => undefined);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function SettingsDialog({ open, onClose }: SettingsDialogProps) {
  const { language, t } = useI18n();
  const [section, setSection] = useState<SettingsSection>('appearance');
  const [shortcutSearch, setShortcutSearch] = useState('');
  const [recordingCommandId, setRecordingCommandId] = useState<string | null>(null);
  const [recordingMessage, setRecordingMessage] = useState('');
  const [pendingBinding, setPendingBinding] = useState<PendingBinding | null>(null);
  const [transferMessage, setTransferMessage] = useState('');
  const [themeMessage, setThemeMessage] = useState('');
  const [showThemeTemplate, setShowThemeTemplate] = useState(false);
  const [pandocInput, setPandocInput] = useState('');
  const [pandocDetection, setPandocDetection] = useState<PandocDetection | null>(null);
  const [pandocChecking, setPandocChecking] = useState(false);
  const [pandocNotice, setPandocNotice] = useState('');
  const [pandocError, setPandocError] = useState('');
  const pandocDetectionRequestRef = useRef(0);
  const dialogRef = useDialogFocusTrap(open, onClose, { closeOnEscape: false });
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const recordingCommandIdRef = useRef<string | null>(recordingCommandId);
  const pendingBindingRef = useRef<PendingBinding | null>(pendingBinding);
  recordingCommandIdRef.current = recordingCommandId;
  pendingBindingRef.current = pendingBinding;

  const {
    language: currentLanguage,
    setLanguage,
    theme,
    defaultMode,
    showRevisionInStatusBar,
    typographyEnabled,
    typographyRules,
    typographyCheckCodeBlocks,
    autoPairPunctuation,
    wrapSelectionWithPair,
    paragraphFocusMode,
    paragraphFocusDimLevel,
    sentenceFocusHighlight,
    extensions,
    defaultFontSize,
    editorLineHeight,
    typographyPreset,
    bodyFontFamily,
    codeFontFamily,
    paragraphSpacing,
    editorMaxWidth,
    autoSave,
    autoSaveDelay,
    keybindings,
    customThemes,
    activeThemeId,
    pandocPath,
    setPandocPath,
    setTheme,
    setDefaultMode,
    setShowRevisionInStatusBar,
    setTypographyEnabled,
    setTypographyRule,
    setTypographyCheckCodeBlocks,
    setAutoPairPunctuation,
    setWrapSelectionWithPair,
    setParagraphFocusMode,
    setParagraphFocusDimLevel,
    setSentenceFocusHighlight,
    setMarkdownExtension,
    setDefaultFontSize,
    setEditorLineHeight,
    setParagraphSpacing,
    setTypographyPreset,
    setEditorMaxWidth,
    setAutoSave,
    setAutoSaveDelay,
    historyEnabled,
    historyMaxSnapshots,
    historyMaxDays,
    setHistoryEnabled,
    setHistoryMaxSnapshots,
    setHistoryMaxDays,
    setKeybinding,
    resetKeybinding,
    resetAllKeybindings,
    addThemePack,
    removeThemePack,
    setActiveThemeId,
    importSettingsPatch,
  } = useSettingsStore();

  useEffect(() => {
    if (!open) return;
    setRecordingCommandId(null);
    setPendingBinding(null);
    setRecordingMessage('');
    setTransferMessage('');
    setThemeMessage('');
    setShowThemeTemplate(false);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (pendingBindingRef.current) {
        setPendingBinding(null);
        return;
      }
      if (recordingCommandIdRef.current) {
        setRecordingCommandId(null);
        setRecordingMessage('');
        return;
      }
      onCloseRef.current();
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setPandocInput(pandocPath);
    setPandocNotice('');
    setPandocError('');
    let cancelled = false;
    const requestId = ++pandocDetectionRequestRef.current;
    setPandocChecking(true);
    void pandocExportService
      .detectPandoc(pandocPath)
      .then((result) => {
        if (cancelled || requestId !== pandocDetectionRequestRef.current) return;
        setPandocDetection(result);
      })
      .finally(() => {
        if (cancelled || requestId !== pandocDetectionRequestRef.current) return;
        setPandocChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, pandocPath]);

  useEffect(() => {
    if (!open || !recordingCommandId) return;
    const onRecordKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') return;
      if (pendingBindingRef.current) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Control' || event.key === 'Shift' || event.key === 'Alt' || event.key === 'Meta') {
        return;
      }
      const shortcut = shortcutFromKeyboardEvent(event);
      if (!shortcut || !isBindableShortcut(shortcut)) {
        setRecordingMessage(t('settings.shortcuts.recordingHint1'));
        return;
      }
      const conflicts = getConflictingCommandIds(recordingCommandId, shortcut, keybindings);
      if (conflicts.length > 0) {
        setPendingBinding({
          commandId: recordingCommandId,
          shortcut,
          kind: 'duplicate',
          conflictIds: conflicts,
        });
        return;
      }
      const reason = getReservedShortcutReason(shortcut, language);
      if (reason) {
        setPendingBinding({
          commandId: recordingCommandId,
          shortcut,
          kind: 'reserved',
          conflictIds: [],
          reason,
        });
        return;
      }
      setKeybinding(recordingCommandId, shortcut);
      setRecordingCommandId(null);
      setRecordingMessage('');
      setPendingBinding(null);
    };
    window.addEventListener('keydown', onRecordKeyDown, true);
    return () => window.removeEventListener('keydown', onRecordKeyDown, true);
  }, [keybindings, language, open, recordingCommandId, setKeybinding, t]);

  if (!open) return null;

  const handleStartRecording = (commandId: string) => {
    setPendingBinding(null);
    setRecordingMessage('');
    setRecordingCommandId(commandId);
  };

  const handleCancelRecording = () => {
    setRecordingCommandId(null);
    setPendingBinding(null);
    setRecordingMessage('');
  };

  const handleResolveDuplicate = () => {
    if (!pendingBinding) return;
    for (const conflictId of pendingBinding.conflictIds) {
      setKeybinding(conflictId, '');
    }
    setKeybinding(pendingBinding.commandId, pendingBinding.shortcut);
    setPendingBinding(null);
    setRecordingCommandId(null);
    setRecordingMessage('');
  };

  const handleConfirmReserved = () => {
    if (!pendingBinding) return;
    setKeybinding(pendingBinding.commandId, pendingBinding.shortcut);
    setPendingBinding(null);
    setRecordingCommandId(null);
    setRecordingMessage('');
  };

  const handleCancelPending = () => {
    setPendingBinding(null);
    setRecordingMessage(t('settings.shortcuts.recordingHint2'));
  };

  const handleResetCommand = (commandId: string) => {
    resetKeybinding(commandId);
    if (recordingCommandId === commandId) handleCancelRecording();
  };

  const handleResetAllShortcuts = () => {
    resetAllKeybindings();
    handleCancelRecording();
  };

  const toErrorMessage = (error: unknown) =>
    error instanceof Error ? error.message : String(error) || t('settings.common.actionFailed');

  const handleExportSettings = async () => {
    setTransferMessage('');
    try {
      const exportedPath = await settingsTransferService.exportSettings(useSettingsStore.getState());
      if (!exportedPath) return;
      setTransferMessage(t('settings.transfer.exportedTo', { path: exportedPath }));
    } catch (error) {
      await appDialog.alert({
        title: t('settings.transfer.exportFailedTitle'),
        message: toErrorMessage(error),
      });
    }
  };

  const handleImportSettings = async () => {
    setTransferMessage('');
    try {
      const picked = await settingsTransferService.pickSettingsFileToImport();
      if (!picked) return;

      let parsed;
      try {
        parsed = parseSettingsImport(picked.raw);
      } catch (error) {
        await appDialog.alert({
          title: t('settings.transfer.importUnavailableTitle'),
          message: toErrorMessage(error),
        });
        return;
      }

      const fileName = picked.filePath.split(/[/\\]/).pop() || picked.filePath;
      const warningText =
        parsed.warnings.length > 0
          ? `${t('settings.transfer.importWarningsPrefix')}\n- ${parsed.warnings.join('\n- ')}`
          : '';
      const confirmed = await appDialog.confirm({
        title: t('settings.transfer.importConfirmTitle'),
        message: t('settings.transfer.importConfirmMessage', { fileName, warnings: warningText }),
        confirmLabel: t('settings.transfer.confirmImport'),
        cancelLabel: t('settings.transfer.cancel'),
      });
      if (!confirmed) return;

      importSettingsPatch(parsed.settings);
      setTransferMessage(t('settings.transfer.imported'));
    } catch (error) {
      await appDialog.alert({
        title: t('settings.transfer.importFailedTitle'),
        message: toErrorMessage(error),
      });
    }
  };

  const handleImportThemePack = async () => {
    setThemeMessage('');
    try {
      const existingIds = useSettingsStore.getState().customThemes.map((pack) => pack.id);
      const pack = await themePackService.pickAndParseThemePack(existingIds);
      if (!pack) return;
      const storedId = addThemePack(pack);
      setActiveThemeId(storedId);
      setThemeMessage(t('settings.themePack.imported', { name: pack.name }));
    } catch (error) {
      await appDialog.alert({
        title: t('settings.themePack.importFailedTitle'),
        message: toErrorMessage(error),
      });
    }
  };

  const handleExportThemeTemplate = async () => {
    setThemeMessage('');
    try {
      const exportedPath = await themePackService.exportTemplate();
      if (!exportedPath) return;
      setThemeMessage(t('settings.themePack.templateExported', { path: exportedPath }));
    } catch (error) {
      await appDialog.alert({
        title: t('settings.themePack.exportFailedTitle'),
        message: toErrorMessage(error),
      });
    }
  };

  const handleToggleThemePack = (pack: ThemePack) => {
    if (activeThemeId === pack.id) {
      setActiveThemeId(null);
      setThemeMessage(t('settings.themePack.deactivated'));
      return;
    }
    setActiveThemeId(pack.id);
    setThemeMessage(t('settings.themePack.activated', { name: pack.name }));
  };

  const handleDeleteThemePack = async (pack: ThemePack) => {
    const confirmed = await appDialog.confirm({
      title: t('settings.themePack.deleteTitle'),
      message: t('settings.themePack.deleteMessage', {
        name: pack.name,
        activeNote:
          activeThemeId === pack.id ? t('settings.themePack.deleteActiveNote') : '',
      }),
      confirmLabel: t('settings.themePack.deleteConfirm'),
      cancelLabel: t('settings.transfer.cancel'),
      danger: true,
    });
    if (!confirmed) return;
    removeThemePack(pack.id);
    setThemeMessage(t('settings.themePack.deleted', { name: pack.name }));
  };

  const handleRefreshPandocDetection = async (pathOverride?: string) => {
    const requestId = ++pandocDetectionRequestRef.current;
    setPandocChecking(true);
    try {
      const result = await pandocExportService.detectPandoc(
        pathOverride !== undefined ? pathOverride : pandocPath,
      );
      if (requestId !== pandocDetectionRequestRef.current) return;
      setPandocDetection(result);
    } finally {
      if (requestId === pandocDetectionRequestRef.current) {
        setPandocChecking(false);
      }
    }
  };

  const handleSavePandocPath = () => {
    const validated = validatePandocPathInput(pandocInput, language);
    if (!validated.ok) {
      setPandocError(validated.error);
      setPandocNotice('');
      return;
    }
    setPandocError('');
    const nextPath = validated.path;
    setPandocInput(nextPath);
    setPandocPath(nextPath);
    setPandocNotice(
      nextPath ? t('settings.tools.pandocPathSaved') : t('settings.tools.pandocPathCleared'),
    );
    if (nextPath === pandocPath) {
      void handleRefreshPandocDetection(nextPath);
    }
  };

  const handleClearPandocPath = () => {
    setPandocError('');
    setPandocInput('');
    setPandocPath('');
    setPandocNotice(t('settings.tools.pandocPathCleared'));
    if (!pandocPath) {
      void handleRefreshPandocDetection('');
    }
  };

  const handleBrowsePandocPath = async () => {
    setPandocError('');
    try {
      const selected = await pandocExportService.pickAuxiliaryFile([
        { name: t('settings.tools.pandocFileType'), extensions: ['exe'] },
      ]);
      if (!selected) return;
      setPandocInput(selected);
      setPandocNotice(t('settings.tools.pandocPathSelected'));
    } catch (error) {
      setPandocError(t('settings.tools.pickFileFailed', { error: toErrorMessage(error) }));
    }
  };

  const handleCopyPandocGuide = async () => {
    try {
      await copyTextToClipboard(buildPandocInstallGuide(language));
      setPandocNotice(t('settings.tools.guideCopied'));
      setPandocError('');
    } catch {
      setPandocError(t('settings.tools.guideCopyFailed'));
    }
  };

  const activeThemePack = customThemes.find((pack) => pack.id === activeThemeId) ?? null;

  const shortcutQuery = shortcutSearch.trim().toLowerCase();
  const filteredCommands = COMMANDS.filter((command) => {
    if (!shortcutQuery) return true;
    const shortcuts = getEffectiveShortcuts(command.id, keybindings)
      .map(formatShortcutDisplay)
      .join(' ');
    return (
      getCommandTitle(command.id, language).toLowerCase().includes(shortcutQuery) ||
      getCommandCategoryLabel(command.category, language).toLowerCase().includes(shortcutQuery) ||
      shortcuts.toLowerCase().includes(shortcutQuery) ||
      command.id.toLowerCase().includes(shortcutQuery)
    );
  });

  const hasCustomMaxWidth =
    editorMaxWidth !== 0 && editorMaxWidth !== 900 && editorMaxWidth !== 1200 && editorMaxWidth !== 1600;
  const previewWidthLabel =
    editorMaxWidth === 0
      ? t('settings.appearance.widthFill')
      : `${editorMaxWidth}px`;
  const previewWidthPercent =
    editorMaxWidth <= 0
      ? 100
      : Math.min(100, Math.max(45, Math.round((editorMaxWidth / 1600) * 100)));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="modal-card settings-card"
        role="dialog"
        aria-modal="true"
        aria-label={t('settings.title')}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>{t('settings.title')}</h3>
          <button
            type="button"
            className="panel-close-btn"
            onClick={onClose}
            aria-label={t('settings.close')}
          >
            <X size={16} />
          </button>
        </div>

        <div className="settings-layout">
          <nav className="settings-nav" aria-label={t('settings.navAria')}>
            {SECTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={section === item.id ? 'active' : ''}
                aria-current={section === item.id ? 'page' : undefined}
                onClick={() => setSection(item.id)}
              >
                {t(item.labelKey)}
              </button>
            ))}
          </nav>

          <div
            className="settings-pane"
            role="region"
            aria-label={t(SECTIONS.find((item) => item.id === section)?.labelKey ?? 'settings.title')}
          >
            {section === 'appearance' && (
              <>
                <h4 className="settings-section-title">{t('settings.appearance.title')}</h4>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.appearance.theme')}</span>
                    <small>{t('settings.appearance.themeHint')}</small>
                  </span>
                  <select value={theme} onChange={(e) => setTheme(e.target.value as typeof theme)}>
                    <option value="system">{t('settings.appearance.themeSystem')}</option>
                    <option value="light">{t('settings.appearance.themeLight')}</option>
                    <option value="dark">{t('settings.appearance.themeDark')}</option>
                  </select>
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.appearance.typographyPreset')}</span>
                    <small>
                      {typographyPreset === 'custom'
                        ? t('settings.appearance.typographyCustomHint')
                        : typographyPreset === 'default'
                          ? t('settings.preset.defaultDescription')
                          : typographyPreset === 'comfortable'
                            ? t('settings.preset.comfortableDescription')
                            : typographyPreset === 'compact'
                              ? t('settings.preset.compactDescription')
                              : getTypographyPreset(typographyPreset)?.description ??
                                t('settings.appearance.typographyDefaultHint')}
                    </small>
                  </span>
                  <select
                    value={typographyPreset}
                    onChange={(e) => setTypographyPreset(e.target.value as TypographyPresetId)}
                  >
                    {TYPOGRAPHY_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.id === 'default'
                          ? t('settings.preset.defaultLabel')
                          : preset.id === 'comfortable'
                            ? t('settings.preset.comfortableLabel')
                            : t('settings.preset.compactLabel')}
                      </option>
                    ))}
                    {typographyPreset === 'custom' && (
                      <option value="custom">{t('settings.appearance.customPreset')}</option>
                    )}
                  </select>
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.appearance.fontSize')}</span>
                    <small>{t('settings.appearance.fontSizeHint')}</small>
                  </span>
                  <span className="settings-range">
                    <input
                      type="range"
                      min={EDITOR_FONT_SIZE_RANGE.min}
                      max={EDITOR_FONT_SIZE_RANGE.max}
                      step={1}
                      value={defaultFontSize}
                      onChange={(e) => setDefaultFontSize(Number(e.target.value))}
                    />
                    <span className="settings-range-value">{defaultFontSize}px</span>
                  </span>
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.appearance.lineHeight')}</span>
                    <small>{t('settings.appearance.lineHeightHint')}</small>
                  </span>
                  <span className="settings-range">
                    <input
                      type="range"
                      min={EDITOR_LINE_HEIGHT_RANGE.min}
                      max={EDITOR_LINE_HEIGHT_RANGE.max}
                      step={0.05}
                      value={editorLineHeight}
                      onChange={(e) => setEditorLineHeight(Number(e.target.value))}
                    />
                    <span className="settings-range-value">{editorLineHeight.toFixed(2)}</span>
                  </span>
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.appearance.paragraphSpacing')}</span>
                    <small>{t('settings.appearance.paragraphSpacingHint')}</small>
                  </span>
                  <span className="settings-range">
                    <input
                      type="range"
                      min={PARAGRAPH_SPACING_RANGE.min}
                      max={PARAGRAPH_SPACING_RANGE.max}
                      step={0.05}
                      value={paragraphSpacing}
                      onChange={(e) => setParagraphSpacing(Number(e.target.value))}
                    />
                    <span className="settings-range-value">{paragraphSpacing.toFixed(2)}em</span>
                  </span>
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.appearance.maxWidth')}</span>
                    <small>{t('settings.appearance.maxWidthHint')}</small>
                  </span>
                  <select
                    value={editorMaxWidth}
                    onChange={(e) => setEditorMaxWidth(Number(e.target.value))}
                  >
                    <option value={0}>{t('settings.appearance.widthFill')}</option>
                    <option value={900}>{t('settings.appearance.widthCompact')}</option>
                    <option value={1200}>{t('settings.appearance.widthStandard')}</option>
                    <option value={1600}>{t('settings.appearance.widthWide')}</option>
                    {hasCustomMaxWidth && (
                      <option value={editorMaxWidth}>{editorMaxWidth}px</option>
                    )}
                  </select>
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.appearance.language')}</span>
                    <small>{t('settings.appearance.languageHint')}</small>
                  </span>
                  <select
                    value={currentLanguage}
                    onChange={(e) => setLanguage(e.target.value as Language)}
                  >
                    {SUPPORTED_LANGUAGES.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="settings-preview-block">
                  <div className="settings-preview-header">
                    <span className="settings-preview-label">
                      {t('settings.appearance.previewLabel')}
                    </span>
                    <span className="settings-preview-meta">
                      {t('settings.appearance.previewMeta', { width: previewWidthLabel })}
                    </span>
                  </div>
                  <div
                    className="settings-typography-preview"
                    aria-label={t('settings.appearance.previewAria')}
                  >
                    <div
                      className="settings-typography-preview-page"
                      style={{
                        width: `${previewWidthPercent}%`,
                        fontFamily: bodyFontFamily,
                        fontSize: `${defaultFontSize}px`,
                        lineHeight: editorLineHeight,
                      }}
                    >
                      <p style={{ marginBottom: `${paragraphSpacing}em` }}>
                        {t('settings.appearance.previewLine1')}
                      </p>
                      <p style={{ marginBottom: `${paragraphSpacing}em` }}>
                        {t('settings.appearance.previewLine2Prefix')}{' '}
                        <code style={{ fontFamily: codeFontFamily }}>inline code</code>{' '}
                        {t('settings.appearance.previewLine2Suffix')}
                      </p>
                      <pre style={{ fontFamily: codeFontFamily }}>
                        <code>{t('settings.appearance.previewCode')}</code>
                      </pre>
                    </div>
                  </div>
                </div>

                <div className="settings-divider" />
                <div className="settings-shortcuts-header">
                  <h4 className="settings-section-title">{t('settings.themePack.title')}</h4>
                  <span className="settings-note">
                    {activeThemePack
                      ? t('settings.themePack.active', { name: activeThemePack.name })
                      : t('settings.themePack.inactive')}
                  </span>
                </div>
                <p className="settings-note">{t('settings.themePack.description')}</p>
                <details className="settings-theme-guide">
                  <summary>{t('settings.themePack.guideSummary')}</summary>
                  <ul>
                    {getThemePackVariableDocs(language).map((doc) => (
                      <li key={doc.name}>
                        <code>{doc.name}</code>
                        <span>
                          <strong>{doc.label}</strong>
                          {language === 'zh-CN' ? '：' : ': '}
                          {doc.affects}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
                <div className="settings-transfer-actions">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => void handleImportThemePack()}
                  >
                    {t('settings.themePack.import')}
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => void handleExportThemeTemplate()}
                  >
                    {t('settings.themePack.exportTemplate')}
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    aria-expanded={showThemeTemplate}
                    onClick={() => setShowThemeTemplate((visible) => !visible)}
                  >
                    {showThemeTemplate
                      ? t('settings.themePack.hideTemplate')
                      : t('settings.themePack.showTemplate')}
                  </button>
                </div>
                {themeMessage && (
                  <p className="settings-note" role="status">{themeMessage}</p>
                )}
                {customThemes.length === 0 ? (
                  <p className="settings-note">{t('settings.themePack.empty')}</p>
                ) : (
                  <ul className="settings-theme-pack-list">
                    {customThemes.map((pack) => {
                      const isActive = pack.id === activeThemeId;
                      return (
                        <li key={pack.id} className={isActive ? 'active' : ''}>
                          <div className="settings-theme-pack-info">
                            <span className="settings-theme-pack-name">
                              <span>{pack.name}</span>
                              {isActive && (
                                <span className="settings-shortcut-badge">
                                  {t('settings.themePack.enabled')}
                                </span>
                              )}
                            </span>
                            <small>
                              {pack.author ? `${pack.author} · ` : ''}v{pack.version} ·{' '}
                              {t(THEME_PACK_BASE_LABEL_KEYS[pack.base])}
                            </small>
                          </div>
                          <div className="settings-theme-pack-actions">
                            <button
                              type="button"
                              className="secondary-btn settings-mini-btn"
                              onClick={() => handleToggleThemePack(pack)}
                            >
                              {isActive
                                ? t('settings.themePack.deactivate')
                                : t('settings.themePack.activate')}
                            </button>
                            <button
                              type="button"
                              className="secondary-btn settings-mini-btn"
                              onClick={() => void handleDeleteThemePack(pack)}
                            >
                              {t('settings.themePack.delete')}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {showThemeTemplate && (
                  <pre
                    className="settings-template-preview"
                    aria-label={t('settings.themePack.templateAria')}
                  >
                    {serializeThemePackTemplate()}
                  </pre>
                )}
              </>
            )}

            {section === 'editor' && (
              <>
                <h4 className="settings-section-title">{t('settings.editor.sectionTitle')}</h4>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.editor.defaultMode')}</span>
                    <small>{t('settings.editor.defaultModeHint')}</small>
                  </span>
                  <select
                    value={defaultMode}
                    onChange={(e) => setDefaultMode(e.target.value as typeof defaultMode)}
                  >
                    <option value="wysiwyg">{t('settings.editor.modeWysiwyg')}</option>
                    <option value="source">{t('settings.editor.modeSource')}</option>
                  </select>
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.editor.showRevision')}</span>
                    <small>{t('settings.editor.showRevisionHint')}</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={showRevisionInStatusBar}
                    onChange={(e) => setShowRevisionInStatusBar(e.target.checked)}
                  />
                </label>
                <h4 className="settings-section-title">{t('settings.typography.sectionTitle')}</h4>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.typography.enable')}</span>
                    <small>{t('settings.typography.enableHint')}</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={typographyEnabled}
                    onChange={(e) => setTypographyEnabled(e.target.checked)}
                  />
                </label>
                {TYPOGRAPHY_RULE_ORDER.map((ruleId) => (
                  <label key={ruleId} className="settings-row">
                    <span className="settings-row-label">
                      <span>{getTypographyRuleLabel(ruleId, language)}</span>
                      <small>{getTypographyRuleDescription(ruleId, language)}</small>
                    </span>
                    <input
                      type="checkbox"
                      checked={typographyRules[ruleId]}
                      onChange={(e) => setTypographyRule(ruleId, e.target.checked)}
                    />
                  </label>
                ))}
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.typography.checkCodeBlocks')}</span>
                    <small>{t('settings.typography.checkCodeBlocksHint')}</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={typographyCheckCodeBlocks}
                    onChange={(e) => setTypographyCheckCodeBlocks(e.target.checked)}
                  />
                </label>
                <h4 className="settings-section-title">{t('settings.punctuation.sectionTitle')}</h4>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.punctuation.autoPair')}</span>
                    <small>{t('settings.punctuation.autoPairHint')}</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={autoPairPunctuation}
                    onChange={(e) => setAutoPairPunctuation(e.target.checked)}
                  />
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.punctuation.wrapSelection')}</span>
                    <small>{t('settings.punctuation.wrapSelectionHint')}</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={wrapSelectionWithPair}
                    onChange={(e) => setWrapSelectionWithPair(e.target.checked)}
                  />
                </label>
                <h4 className="settings-section-title">{t('settings.focus.sectionTitle')}</h4>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.focus.mode')}</span>
                    <small>{t('settings.focus.modeHint')}</small>
                  </span>
                  <select
                    value={paragraphFocusMode}
                    onChange={(e) => setParagraphFocusMode(e.target.value as ParagraphFocusMode)}
                  >
                    {PARAGRAPH_FOCUS_MODE_ORDER.map((mode) => (
                      <option key={mode} value={mode}>
                        {getParagraphFocusModeLabel(mode, language)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.focus.dimLevel')}</span>
                    <small>{t('settings.focus.dimLevelHint')}</small>
                  </span>
                  <select
                    value={paragraphFocusDimLevel}
                    disabled={paragraphFocusMode !== 'dim'}
                    onChange={(e) =>
                      setParagraphFocusDimLevel(e.target.value as ParagraphFocusDimLevel)
                    }
                  >
                    {PARAGRAPH_FOCUS_DIM_LEVELS.map((level) => (
                      <option key={level} value={level}>
                        {getParagraphFocusDimLevelLabel(level, language)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.focus.highlightSentence')}</span>
                    <small>{t('settings.focus.highlightSentenceHint')}</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={sentenceFocusHighlight}
                    disabled={paragraphFocusMode === 'off'}
                    onChange={(e) => setSentenceFocusHighlight(e.target.checked)}
                  />
                </label>
                <h4 className="settings-section-title">{t('settings.extensions.sectionTitle')}</h4>
                <p className="settings-note">{t('settings.extensions.note')}</p>
                {MARKDOWN_EXTENSION_ORDER.map((extensionId) => (
                  <label key={extensionId} className="settings-row">
                    <span className="settings-row-label">
                      <span>{getMarkdownExtensionLabel(extensionId, language)}</span>
                      <small>{getMarkdownExtensionDescription(extensionId, language)}</small>
                    </span>
                    <input
                      type="checkbox"
                      checked={extensions[extensionId]}
                      onChange={(e) => setMarkdownExtension(extensionId, e.target.checked)}
                    />
                  </label>
                ))}
                <p className="settings-note">{t('settings.extensions.reparseNote')}</p>
              </>
            )}

            {section === 'files' && (
              <>
                <h4 className="settings-section-title">{t('settings.files.sectionTitle')}</h4>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.files.autoSave')}</span>
                    <small>{t('settings.files.autoSaveHint')}</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={autoSave}
                    onChange={(e) => setAutoSave(e.target.checked)}
                  />
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.files.autoSaveDelay')}</span>
                    <small>{t('settings.files.autoSaveDelayHint')}</small>
                  </span>
                  <span className="settings-range">
                    <input
                      type="range"
                      min={AUTO_SAVE_DELAY_RANGE.min}
                      max={AUTO_SAVE_DELAY_RANGE.max}
                      step={100}
                      value={autoSaveDelay}
                      disabled={!autoSave}
                      onChange={(e) => setAutoSaveDelay(Number(e.target.value))}
                    />
                    <span className="settings-range-value">{autoSaveDelay} ms</span>
                  </span>
                </label>
                <div className="settings-divider" />
                <h4 className="settings-section-title">{t('settings.history.sectionTitle')}</h4>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.history.enable')}</span>
                    <small>{t('settings.history.enableHint')}</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={historyEnabled}
                    onChange={(e) => setHistoryEnabled(e.target.checked)}
                  />
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.history.maxSnapshots')}</span>
                    <small>{t('settings.history.maxSnapshotsHint')}</small>
                  </span>
                  <span className="settings-range">
                    <input
                      type="range"
                      min={HISTORY_MAX_SNAPSHOTS_RANGE.min}
                      max={HISTORY_MAX_SNAPSHOTS_RANGE.max}
                      step={1}
                      value={historyMaxSnapshots}
                      disabled={!historyEnabled}
                      onChange={(e) => setHistoryMaxSnapshots(Number(e.target.value))}
                    />
                    <span className="settings-range-value">
                      {t('settings.history.maxSnapshotsValue', { count: historyMaxSnapshots })}
                    </span>
                  </span>
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>{t('settings.history.maxDays')}</span>
                    <small>{t('settings.history.maxDaysHint')}</small>
                  </span>
                  <span className="settings-range">
                    <input
                      type="range"
                      min={HISTORY_MAX_DAYS_RANGE.min}
                      max={HISTORY_MAX_DAYS_RANGE.max}
                      step={1}
                      value={historyMaxDays}
                      disabled={!historyEnabled}
                      onChange={(e) => setHistoryMaxDays(Number(e.target.value))}
                    />
                    <span className="settings-range-value">
                      {t('settings.history.maxDaysValue', { count: historyMaxDays })}
                    </span>
                  </span>
                </label>
                <div className="settings-divider" />
                <h4 className="settings-section-title">{t('settings.transfer.sectionTitle')}</h4>
                <p className="settings-note">{t('settings.transfer.note')}</p>
                <div className="settings-transfer-actions">
                  <button type="button" className="secondary-btn" onClick={() => void handleExportSettings()}>
                    {t('settings.transfer.exportButton')}
                  </button>
                  <button type="button" className="secondary-btn" onClick={() => void handleImportSettings()}>
                    {t('settings.transfer.importButton')}
                  </button>
                </div>
                {transferMessage && (
                  <p className="settings-note" role="status">{transferMessage}</p>
                )}
              </>
            )}

            {section === 'tools' && (
              <>
                <h4 className="settings-section-title">{t('settings.tools.pandocTitle')}</h4>
                <p className="settings-note">
                  {t('settings.tools.pandocIntro', { version: PANDOC_MIN_VERSION })}
                </p>
                <p
                  className={`settings-note${pandocDetection?.available && pandocDetection.supported ? '' : ' settings-warning'}`}
                  role="status"
                >
                  {pandocChecking
                    ? t('settings.tools.pandocChecking')
                    : pandocDetection
                      ? formatPandocDetectionMessage(pandocDetection, language)
                      : t('settings.tools.pandocNotDetected')}
                </p>
                <div className="settings-pandoc-editor">
                  <label className="settings-row-label" htmlFor="settings-pandoc-path">
                    <span>{t('settings.tools.pandocPathLabel')}</span>
                    <small>{t('settings.tools.pandocPathHint')}</small>
                  </label>
                  <div className="settings-pandoc-input-row">
                    <input
                      id="settings-pandoc-path"
                      className="settings-search-input"
                      type="text"
                      value={pandocInput}
                      placeholder={t('settings.tools.pandocPathPlaceholder')}
                      aria-label={t('settings.tools.pandocPathLabel')}
                      onChange={(e) => {
                        setPandocInput(e.target.value);
                        setPandocError('');
                      }}
                    />
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => void handleBrowsePandocPath()}
                    >
                      {t('settings.tools.browse')}
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={handleSavePandocPath}
                    >
                      {t('settings.tools.saveAndDetect')}
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={!pandocInput && !pandocPath}
                      onClick={handleClearPandocPath}
                    >
                      {t('settings.tools.clearPath')}
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={pandocChecking}
                      onClick={() => void handleRefreshPandocDetection()}
                    >
                      {t('settings.tools.redetect')}
                    </button>
                  </div>
                </div>
                {pandocError ? (
                  <p className="settings-warning" role="alert">
                    {pandocError}
                  </p>
                ) : null}
                {pandocNotice ? (
                  <p className="settings-note" role="status">
                    {pandocNotice}
                  </p>
                ) : null}
                <div className="settings-pandoc-actions">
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
                <p className="settings-note">{t('settings.tools.highlightLimitation')}</p>
                <p className="settings-note">{t('settings.tools.pandocSecurityNote')}</p>
              </>
            )}

            {section === 'shortcuts' && (
              <>
                <div className="settings-shortcuts-header">
                  <h4 className="settings-section-title">{t('settings.shortcuts.title')}</h4>
                  <button
                    type="button"
                    className="secondary-btn settings-mini-btn"
                    disabled={Object.keys(keybindings).length === 0}
                    onClick={handleResetAllShortcuts}
                  >
                    {t('settings.shortcuts.resetAll')}
                  </button>
                </div>
                <p className="settings-note">{t('settings.shortcuts.hint')}</p>
                <input
                  className="settings-search-input"
                  type="search"
                  placeholder={t('settings.shortcuts.searchPlaceholder')}
                  aria-label={t('settings.shortcuts.searchAria')}
                  value={shortcutSearch}
                  onChange={(e) => setShortcutSearch(e.target.value)}
                />
                {recordingMessage && !pendingBinding && (
                  <p className="settings-warning" role="status">{recordingMessage}</p>
                )}
                {pendingBinding && (
                  <div className="settings-conflict" role="alert">
                    {pendingBinding.kind === 'duplicate' ? (
                      <p>
                        {t('settings.shortcuts.duplicate', {
                          shortcut: formatShortcutDisplay(pendingBinding.shortcut),
                          commands: pendingBinding.conflictIds
                            .map((id) => getCommandTitle(id, language))
                            .join(language === 'en-US' ? ', ' : '、'),
                        })}
                      </p>
                    ) : (
                      <p>
                        {t('settings.shortcuts.reserved', {
                          shortcut: formatShortcutDisplay(pendingBinding.shortcut),
                          reason: pendingBinding.reason ?? '',
                        })}
                      </p>
                    )}
                    <div className="settings-conflict-actions">
                      <button
                        type="button"
                        className="primary-btn"
                        onClick={pendingBinding.kind === 'duplicate' ? handleResolveDuplicate : handleConfirmReserved}
                      >
                        {pendingBinding.kind === 'duplicate'
                          ? t('settings.shortcuts.resolveDuplicate')
                          : t('settings.shortcuts.bindAnyway')}
                      </button>
                      <button type="button" className="secondary-btn" onClick={handleCancelPending}>
                        {t('settings.shortcuts.cancel')}
                      </button>
                    </div>
                  </div>
                )}
                {COMMAND_CATEGORY_ORDER.map((category) => {
                  const items = filteredCommands.filter((command) => command.category === category);
                  if (items.length === 0) return null;
                  return (
                    <div key={category} className="settings-shortcut-group">
                      <h5 className="settings-shortcut-group-title">
                        {getCommandCategoryLabel(category, language)}
                      </h5>
                      <ul className="settings-shortcut-list">
                        {items.map((command) => {
                          const isRecording = recordingCommandId === command.id;
                          const customized = Object.prototype.hasOwnProperty.call(keybindings, command.id);
                          const shortcuts = getEffectiveShortcuts(command.id, keybindings);
                          return (
                            <li key={command.id} className={isRecording ? 'recording' : ''}>
                              <div className="settings-shortcut-info">
                                <span>{getCommandTitle(command.id, language)}</span>
                                {customized && (
                                  <span className="settings-shortcut-badge">
                                    {t('settings.shortcuts.customized')}
                                  </span>
                                )}
                              </div>
                              <div className="settings-shortcut-controls">
                                {isRecording ? (
                                  <span className="settings-recording-hint">
                                    {pendingBinding
                                      ? t('settings.shortcuts.waitingConflict')
                                      : t('settings.shortcuts.pressNew')}
                                  </span>
                                ) : shortcuts.length > 0 ? (
                                  shortcuts.map((shortcut) => (
                                    <kbd key={shortcut}>{formatShortcutDisplay(shortcut)}</kbd>
                                  ))
                                ) : (
                                  <span className="settings-unbound">
                                    {t('settings.shortcuts.unbound')}
                                  </span>
                                )}
                                {isRecording ? (
                                  <button
                                    type="button"
                                    className="secondary-btn settings-mini-btn"
                                    onClick={handleCancelRecording}
                                  >
                                    {t('settings.shortcuts.cancel')}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="secondary-btn settings-mini-btn"
                                    onClick={() => handleStartRecording(command.id)}
                                  >
                                    {t('settings.shortcuts.edit')}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="secondary-btn settings-mini-btn"
                                  disabled={!customized}
                                  title={t('settings.shortcuts.resetTitle')}
                                  onClick={() => handleResetCommand(command.id)}
                                >
                                  {t('settings.shortcuts.reset')}
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
                {filteredCommands.length === 0 && (
                  <p className="settings-note">{t('settings.shortcuts.noMatch')}</p>
                )}
              </>
            )}

            {section === 'about' && (
              <>
                <h4 className="settings-section-title">{t('settings.section.about')}</h4>
                <div className="settings-about">
                  <p className="settings-about-name">
                    {APP_NAME} <span>v{APP_VERSION}</span>
                  </p>
                  <p className="settings-note">{t('app.description', undefined, APP_DESCRIPTION)}。</p>
                  <p className="settings-note">
                    {t('settings.about.license', { license: APP_LICENSE })}
                  </p>
                  <p className="settings-note">{t('settings.about.linkNote')}</p>
                  <div className="settings-about-actions">
                    <button
                      type="button"
                      className="secondary-btn settings-repo-btn"
                      onClick={() => openExternalUrl(APP_REPOSITORY_URL)}
                    >
                      <ExternalLink size={13} />
                      <span>{t('settings.about.openRepo')}</span>
                    </button>
                    <button
                      type="button"
                      className="secondary-btn settings-repo-btn"
                      onClick={() => openExternalUrl(APP_PRIVACY_URL)}
                    >
                      <ExternalLink size={13} />
                      <span>{t('settings.about.privacy')}</span>
                    </button>
                    <button
                      type="button"
                      className="secondary-btn settings-repo-btn"
                      onClick={() => openExternalUrl(APP_RELEASES_URL)}
                    >
                      <ExternalLink size={13} />
                      <span>{t('settings.about.releases')}</span>
                    </button>
                    <button
                      type="button"
                      className="secondary-btn settings-repo-btn"
                      onClick={() => openExternalUrl(APP_ISSUES_URL)}
                    >
                      <ExternalLink size={13} />
                      <span>{t('settings.about.feedback')}</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="settings-footer">
          <span className="settings-note">{t('settings.footer.note')}</span>
          <button type="button" className="secondary-btn" onClick={onClose}>
            {t('settings.footer.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
