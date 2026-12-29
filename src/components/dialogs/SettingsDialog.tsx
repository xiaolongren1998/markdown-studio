import { useEffect, useRef, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { openUrl } from '@tauri-apps/plugin-opener';
import {
  APP_DESCRIPTION,
  APP_LICENSE,
  APP_NAME,
  APP_REPOSITORY_URL,
  APP_VERSION,
} from '../../configs/appInfo';
import {
  COMMANDS,
  COMMAND_CATEGORY_LABELS,
  COMMAND_CATEGORY_ORDER,
  getCommand,
  getConflictingCommandIds,
  getEffectiveShortcuts,
  getReservedShortcutReason,
} from '../../core/commands/commandRegistry';
import { useSettingsStore } from '../../stores/settingsStore';
import {
  TYPOGRAPHY_RULE_DESCRIPTIONS,
  TYPOGRAPHY_RULE_LABELS,
  TYPOGRAPHY_RULE_ORDER,
} from '../../core/markdown/typography';
import {
  PARAGRAPH_FOCUS_DIM_LEVELS,
  PARAGRAPH_FOCUS_DIM_LEVEL_LABELS,
  PARAGRAPH_FOCUS_MODE_LABELS,
  PARAGRAPH_FOCUS_MODE_ORDER,
  type ParagraphFocusDimLevel,
  type ParagraphFocusMode,
} from '../../core/markdown/focus';
import {
  MARKDOWN_EXTENSION_DESCRIPTIONS,
  MARKDOWN_EXTENSION_LABELS,
  MARKDOWN_EXTENSION_ORDER,
} from '../../core/markdown/extensions';
import {
  PANDOC_HIGHLIGHT_LIMITATION_NOTE,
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
  type ThemePack,
  type TypographyPresetId,
} from '../../types/settings';
import {
  TYPOGRAPHY_PRESETS,
  getTypographyPreset,
} from '../../features/typography/typographyPresets';
import {
  THEME_PACK_VARIABLE_DOCS,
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

const SECTIONS: Array<{ id: SettingsSection; label: string }> = [
  { id: 'appearance', label: '外观' },
  { id: 'editor', label: '编辑' },
  { id: 'files', label: '文件与保存' },
  { id: 'tools', label: '外部工具' },
  { id: 'shortcuts', label: '快捷键' },
  { id: 'about', label: '关于' },
];

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), select:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

const THEME_PACK_BASE_LABELS: Record<ThemePack['base'], string> = {
  light: '仅浅色',
  dark: '仅深色',
  both: '浅色/深色通用',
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
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const recordingCommandIdRef = useRef<string | null>(recordingCommandId);
  const pendingBindingRef = useRef<PendingBinding | null>(pendingBinding);
  recordingCommandIdRef.current = recordingCommandId;
  pendingBindingRef.current = pendingBinding;

  const {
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
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    dialog?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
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
        return;
      }
      if (recordingCommandIdRef.current) return;
      if (event.key !== 'Tab' || !dialog) return;
      const focusables = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (focusables.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || active === dialog) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      if (previousFocus?.isConnected) previousFocus.focus();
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
        setRecordingMessage('请按下包含 Ctrl / Alt / Shift 的组合键（F1–F12 可单独使用），按 Esc 取消。');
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
      const reason = getReservedShortcutReason(shortcut);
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
  }, [keybindings, open, recordingCommandId, setKeybinding]);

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
    setRecordingMessage('请按下新的组合键，或按 Esc 取消。');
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
    error instanceof Error ? error.message : String(error) || '操作失败';

  const handleExportSettings = async () => {
    setTransferMessage('');
    try {
      const exportedPath = await settingsTransferService.exportSettings(useSettingsStore.getState());
      if (!exportedPath) return;
      setTransferMessage(`设置已导出到：${exportedPath}`);
    } catch (error) {
      await appDialog.alert({ title: '导出设置失败', message: toErrorMessage(error) });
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
        await appDialog.alert({ title: '无法导入设置', message: toErrorMessage(error) });
        return;
      }

      const fileName = picked.filePath.split(/[/\\]/).pop() || picked.filePath;
      const warningText =
        parsed.warnings.length > 0 ? `\n\n注意：\n- ${parsed.warnings.join('\n- ')}` : '';
      const confirmed = await appDialog.confirm({
        title: '导入设置',
        message: `将使用「${fileName}」中的内容覆盖当前可迁移偏好（外观、编辑、自动保存与延迟、快捷键、自定义主题包等）。\n窗口位置、最近打开记录、当前工作区与已打开文档列表不会改变。${warningText}`,
        confirmLabel: '导入并覆盖',
        cancelLabel: '取消',
      });
      if (!confirmed) return;

      importSettingsPatch(parsed.settings);
      setTransferMessage('已导入设置并立即生效');
    } catch (error) {
      await appDialog.alert({ title: '导入设置失败', message: toErrorMessage(error) });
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
      setThemeMessage(`已导入并启用主题包「${pack.name}」`);
    } catch (error) {
      await appDialog.alert({ title: '无法导入主题包', message: toErrorMessage(error) });
    }
  };

  const handleExportThemeTemplate = async () => {
    setThemeMessage('');
    try {
      const exportedPath = await themePackService.exportTemplate();
      if (!exportedPath) return;
      setThemeMessage(`主题包模板已导出到：${exportedPath}`);
    } catch (error) {
      await appDialog.alert({ title: '导出主题包模板失败', message: toErrorMessage(error) });
    }
  };

  const handleToggleThemePack = (pack: ThemePack) => {
    if (activeThemeId === pack.id) {
      setActiveThemeId(null);
      setThemeMessage('已停用主题包，恢复默认外观');
      return;
    }
    setActiveThemeId(pack.id);
    setThemeMessage(`已启用主题包「${pack.name}」`);
  };

  const handleDeleteThemePack = async (pack: ThemePack) => {
    const confirmed = await appDialog.confirm({
      title: '删除主题包',
      message: `确定删除主题包「${pack.name}」吗？${
        activeThemeId === pack.id ? '\n这是当前启用的主题包，删除后将恢复默认外观。' : ''
      }`,
      confirmLabel: '删除',
      cancelLabel: '取消',
      danger: true,
    });
    if (!confirmed) return;
    removeThemePack(pack.id);
    setThemeMessage(`已删除主题包「${pack.name}」`);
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
    const validated = validatePandocPathInput(pandocInput);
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
      nextPath
        ? '已保存 Pandoc 路径，正在重新检测'
        : '已清除自定义路径，将自动检测系统 PATH 与常见安装目录',
    );
    if (nextPath === pandocPath) {
      void handleRefreshPandocDetection(nextPath);
    }
  };

  const handleClearPandocPath = () => {
    setPandocError('');
    setPandocInput('');
    setPandocPath('');
    setPandocNotice('已清除自定义路径，将自动检测系统 PATH 与常见安装目录');
    if (!pandocPath) {
      void handleRefreshPandocDetection('');
    }
  };

  const handleBrowsePandocPath = async () => {
    setPandocError('');
    try {
      const selected = await pandocExportService.pickAuxiliaryFile([
        { name: 'Pandoc 可执行文件', extensions: ['exe'] },
      ]);
      if (!selected) return;
      setPandocInput(selected);
      setPandocNotice('已选择路径，点击“保存并检测”后生效');
    } catch (error) {
      setPandocError(`选择文件失败：${toErrorMessage(error)}`);
    }
  };

  const handleCopyPandocGuide = async () => {
    try {
      await copyTextToClipboard(buildPandocInstallGuide());
      setPandocNotice('已复制 Pandoc 安装指引');
      setPandocError('');
    } catch {
      setPandocError('复制安装指引失败，请检查剪贴板权限');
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
      command.title.toLowerCase().includes(shortcutQuery) ||
      COMMAND_CATEGORY_LABELS[command.category].toLowerCase().includes(shortcutQuery) ||
      shortcuts.toLowerCase().includes(shortcutQuery) ||
      command.id.toLowerCase().includes(shortcutQuery)
    );
  });

  const hasCustomMaxWidth =
    editorMaxWidth !== 0 && editorMaxWidth !== 900 && editorMaxWidth !== 1200 && editorMaxWidth !== 1600;
  const previewWidthLabel = editorMaxWidth === 0 ? '自适应铺满' : `${editorMaxWidth}px`;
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
        aria-label="设置"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>设置</h3>
          <button type="button" className="panel-close-btn" onClick={onClose} aria-label="关闭设置">
            <X size={16} />
          </button>
        </div>

        <div className="settings-layout">
          <nav className="settings-nav" aria-label="设置分组">
            {SECTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={section === item.id ? 'active' : ''}
                aria-current={section === item.id ? 'page' : undefined}
                onClick={() => setSection(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="settings-pane" role="region" aria-label={SECTIONS.find((item) => item.id === section)?.label}>
            {section === 'appearance' && (
              <>
                <h4 className="settings-section-title">外观</h4>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>主题</span>
                    <small>跟随系统会随 Windows 深浅色设置自动切换</small>
                  </span>
                  <select value={theme} onChange={(e) => setTheme(e.target.value as typeof theme)}>
                    <option value="system">跟随系统</option>
                    <option value="light">浅色 (Light)</option>
                    <option value="dark">深色 (Dark)</option>
                  </select>
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>排版预设</span>
                    <small>
                      {typographyPreset === 'custom'
                        ? '已自定义：可在下方分别微调字号、行高与段落间距'
                        : getTypographyPreset(typographyPreset)?.description ??
                          '预设会同时调整字体回退栈、字号、行高与段落间距'}
                    </small>
                  </span>
                  <select
                    value={typographyPreset}
                    onChange={(e) => setTypographyPreset(e.target.value as TypographyPresetId)}
                  >
                    {TYPOGRAPHY_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                    {typographyPreset === 'custom' && <option value="custom">自定义</option>}
                  </select>
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>正文字号</span>
                    <small>同时作用于可视化与源码编辑器，并同步到导出</small>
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
                    <span>行高</span>
                    <small>调整正文行距，设置后立即生效</small>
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
                    <span>段落间距</span>
                    <small>控制段落之间的距离，仅影响可视化编辑与导出</small>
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
                    <span>正文最大宽度</span>
                    <small>控制正文区域的最大显示宽度</small>
                  </span>
                  <select
                    value={editorMaxWidth}
                    onChange={(e) => setEditorMaxWidth(Number(e.target.value))}
                  >
                    <option value={0}>自适应铺满</option>
                    <option value={900}>紧凑 (900px)</option>
                    <option value={1200}>标准 (1200px)</option>
                    <option value={1600}>宽松 (1600px)</option>
                    {hasCustomMaxWidth && (
                      <option value={editorMaxWidth}>{editorMaxWidth}px</option>
                    )}
                  </select>
                </label>

                <div className="settings-preview-block">
                  <div className="settings-preview-header">
                    <span className="settings-preview-label">实时预览</span>
                    <span className="settings-preview-meta">
                      正文宽度：{previewWidthLabel}（按比例示意）
                    </span>
                  </div>
                  <div className="settings-typography-preview" aria-label="排版预览">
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
                        中文排版预览：春江潮水连海平，海上明月共潮生。
                      </p>
                      <p style={{ marginBottom: `${paragraphSpacing}em` }}>
                        正文使用中文字体回退栈，支持{' '}
                        <code style={{ fontFamily: codeFontFamily }}>inline code</code>{' '}
                        与段落间距即时调整。
                      </p>
                      <pre style={{ fontFamily: codeFontFamily }}>
                        <code>const greeting = '你好，Markdown Studio';</code>
                      </pre>
                    </div>
                  </div>
                </div>

                <div className="settings-divider" />
                <div className="settings-shortcuts-header">
                  <h4 className="settings-section-title">主题包</h4>
                  <span className="settings-note">
                    {activeThemePack ? `当前启用：${activeThemePack.name}` : '未启用（使用默认主题）'}
                  </span>
                </div>
                <p className="settings-note">
                  主题包只覆盖白名单内的颜色变量，不执行任意 CSS 或脚本；系统深浅色决定明暗基调，主题包按
                  light / dark 覆写变量，缺失的变量回退默认主题。导出 HTML / PDF 仍使用导出对话框中的标准导出主题。
                  模板与导出 JSON 内含 variableNotes 变量说明，可对照了解每个变量影响的板块。
                </p>
                <details className="settings-theme-guide">
                  <summary>变量说明（修改后会影响哪些板块）</summary>
                  <ul>
                    {THEME_PACK_VARIABLE_DOCS.map((doc) => (
                      <li key={doc.name}>
                        <code>{doc.name}</code>
                        <span>
                          <strong>{doc.label}</strong>：{doc.affects}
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
                    导入主题包...
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => void handleExportThemeTemplate()}
                  >
                    导出模板...
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    aria-expanded={showThemeTemplate}
                    onClick={() => setShowThemeTemplate((visible) => !visible)}
                  >
                    {showThemeTemplate ? '收起模板' : '查看模板'}
                  </button>
                </div>
                {themeMessage && (
                  <p className="settings-note" role="status">{themeMessage}</p>
                )}
                {customThemes.length === 0 ? (
                  <p className="settings-note">尚未导入主题包，可通过“导入主题包...”选择一个主题包 JSON 文件。</p>
                ) : (
                  <ul className="settings-theme-pack-list">
                    {customThemes.map((pack) => {
                      const isActive = pack.id === activeThemeId;
                      return (
                        <li key={pack.id} className={isActive ? 'active' : ''}>
                          <div className="settings-theme-pack-info">
                            <span className="settings-theme-pack-name">
                              <span>{pack.name}</span>
                              {isActive && <span className="settings-shortcut-badge">已启用</span>}
                            </span>
                            <small>
                              {pack.author ? `${pack.author} · ` : ''}v{pack.version} ·{' '}
                              {THEME_PACK_BASE_LABELS[pack.base]}
                            </small>
                          </div>
                          <div className="settings-theme-pack-actions">
                            <button
                              type="button"
                              className="secondary-btn settings-mini-btn"
                              onClick={() => handleToggleThemePack(pack)}
                            >
                              {isActive ? '停用' : '启用'}
                            </button>
                            <button
                              type="button"
                              className="secondary-btn settings-mini-btn"
                              onClick={() => void handleDeleteThemePack(pack)}
                            >
                              删除
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {showThemeTemplate && (
                  <pre className="settings-template-preview" aria-label="主题包模板">
                    {serializeThemePackTemplate()}
                  </pre>
                )}
              </>
            )}

            {section === 'editor' && (
              <>
                <h4 className="settings-section-title">编辑</h4>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>新建文档默认模式</span>
                    <small>仅影响之后新建的文档；当前标签页模式不会被改变</small>
                  </span>
                  <select
                    value={defaultMode}
                    onChange={(e) => setDefaultMode(e.target.value as typeof defaultMode)}
                  >
                    <option value="wysiwyg">可视化编辑</option>
                    <option value="source">Markdown 源码</option>
                  </select>
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>状态栏显示修订版本号</span>
                    <small>调试用途：在状态栏显示 Rev #编号；默认隐藏，不影响文档内容</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={showRevisionInStatusBar}
                    onChange={(e) => setShowRevisionInStatusBar(e.target.checked)}
                  />
                </label>
                <h4 className="settings-section-title">中文排版体检</h4>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>启用排版体检</span>
                    <small>总开关：关闭后“排版体检”面板不再扫描文档，也不输出告警</small>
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
                      <span>{TYPOGRAPHY_RULE_LABELS[ruleId]}</span>
                      <small>{TYPOGRAPHY_RULE_DESCRIPTIONS[ruleId]}</small>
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
                    <span>检查代码块与行内代码</span>
                    <small>默认关闭，避免对代码中的中英文混排误报</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={typographyCheckCodeBlocks}
                    onChange={(e) => setTypographyCheckCodeBlocks(e.target.checked)}
                  />
                </label>
                <h4 className="settings-section-title">中文标点输入</h4>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>自动配对中文标点</span>
                    <small>
                      输入成对括号、引号时自动补全另一端，支持中文引号智能闭合；代码块、行内代码、链接与公式内不生效
                    </small>
                  </span>
                  <input
                    type="checkbox"
                    checked={autoPairPunctuation}
                    onChange={(e) => setAutoPairPunctuation(e.target.checked)}
                  />
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>选中文本时包裹配对</span>
                    <small>选中文字后输入成对符号，自动用配对符号包裹选区（需开启自动配对）</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={wrapSelectionWithPair}
                    onChange={(e) => setWrapSelectionWithPair(e.target.checked)}
                  />
                </label>
                <h4 className="settings-section-title">专注增强（段落聚焦）</h4>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>段落聚焦模式</span>
                    <small>
                      独立开关：开启后在普通模式与专注模式下均生效，仅调整视觉突出程度，不改文档内容与导出；关闭即完全恢复默认样式
                    </small>
                  </span>
                  <select
                    value={paragraphFocusMode}
                    onChange={(e) => setParagraphFocusMode(e.target.value as ParagraphFocusMode)}
                  >
                    {PARAGRAPH_FOCUS_MODE_ORDER.map((mode) => (
                      <option key={mode} value={mode}>
                        {PARAGRAPH_FOCUS_MODE_LABELS[mode]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>其余段落暗化程度</span>
                    <small>仅在“高亮当前段并弱化其余段落”时生效，保证变暗后仍可阅读</small>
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
                        {PARAGRAPH_FOCUS_DIM_LEVEL_LABELS[level]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>高亮当前句</span>
                    <small>
                      按中英文句末标点断句，仅高亮光标所在句；代码块、行内代码、链接与公式内不生效（需先开启段落聚焦）
                    </small>
                  </span>
                  <input
                    type="checkbox"
                    checked={sentenceFocusHighlight}
                    disabled={paragraphFocusMode === 'off'}
                    onChange={(e) => setSentenceFocusHighlight(e.target.checked)}
                  />
                </label>
                <h4 className="settings-section-title">扩展语法（Markdown 扩展）</h4>
                <p className="settings-note">
                  以下语法默认全部关闭，开启后解析、可视化编辑、源码切换与导出保持一致；关闭时按普通文本显示且不会误报告警。启用任一扩展后，导出的 HTML/PDF 不再是纯 GFM，分享或发布前请注意兼容性。
                </p>
                {MARKDOWN_EXTENSION_ORDER.map((extensionId) => (
                  <label key={extensionId} className="settings-row">
                    <span className="settings-row-label">
                      <span>{MARKDOWN_EXTENSION_LABELS[extensionId]}</span>
                      <small>{MARKDOWN_EXTENSION_DESCRIPTIONS[extensionId]}</small>
                    </span>
                    <input
                      type="checkbox"
                      checked={extensions[extensionId]}
                      onChange={(e) => setMarkdownExtension(extensionId, e.target.checked)}
                    />
                  </label>
                ))}
                <p className="settings-note">
                  切换开关后当前文档会按新配置自动重新解析并保留未保存内容。
                </p>
              </>
            )}

            {section === 'files' && (
              <>
                <h4 className="settings-section-title">文件与保存</h4>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>自动保存</span>
                    <small>对已保存到磁盘的文档在停止输入后自动写回；未命名文档不会自动保存</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={autoSave}
                    onChange={(e) => setAutoSave(e.target.checked)}
                  />
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>自动保存延迟</span>
                    <small>停止输入后等待多久触发自动保存</small>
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
                <h4 className="settings-section-title">本地历史</h4>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>启用本地历史快照</span>
                    <small>保存或外部重载前在应用数据目录记录版本，单文件超过 2 MB 自动跳过</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={historyEnabled}
                    onChange={(e) => setHistoryEnabled(e.target.checked)}
                  />
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>每份文档最多保留份数</span>
                    <small>超出后按时间从旧到新清理，崩溃恢复快照不受影响</small>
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
                    <span className="settings-range-value">{historyMaxSnapshots} 份</span>
                  </span>
                </label>
                <label className="settings-row">
                  <span className="settings-row-label">
                    <span>历史保留天数</span>
                    <small>超过天数的快照自动清理</small>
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
                    <span className="settings-range-value">{historyMaxDays} 天</span>
                  </span>
                </label>
                <div className="settings-divider" />
                <h4 className="settings-section-title">设置迁移</h4>
                <p className="settings-note">
                  导出外观、编辑、自动保存、快捷键与自定义主题包等可迁移偏好；窗口位置、最近文件、上次工作区与已打开文档等本机状态不会导出，也不会在导入时改变。
                </p>
                <div className="settings-transfer-actions">
                  <button type="button" className="secondary-btn" onClick={() => void handleExportSettings()}>
                    导出设置...
                  </button>
                  <button type="button" className="secondary-btn" onClick={() => void handleImportSettings()}>
                    导入设置...
                  </button>
                </div>
                {transferMessage && (
                  <p className="settings-note" role="status">{transferMessage}</p>
                )}
              </>
            )}

            {section === 'tools' && (
              <>
                <h4 className="settings-section-title">Pandoc（可选外部工具）</h4>
                <p className="settings-note">
                  {`安装本机 Pandoc 后，导出对话框可额外导出 DOCX / EPUB / LaTeX；未安装不影响 HTML / PDF 导出。需要 Pandoc ${PANDOC_MIN_VERSION} 或更高版本。`}
                </p>
                <p
                  className={`settings-note${pandocDetection?.available && pandocDetection.supported ? '' : ' settings-warning'}`}
                  role="status"
                >
                  {pandocChecking
                    ? '正在检测本机 Pandoc...'
                    : pandocDetection
                      ? formatPandocDetectionMessage(pandocDetection)
                      : '尚未检测 Pandoc'}
                </p>
                <div className="settings-pandoc-editor">
                  <label className="settings-row-label" htmlFor="settings-pandoc-path">
                    <span>Pandoc 可执行文件路径</span>
                    <small>
                      留空时自动查找系统 PATH 与常见安装目录；也可填写完整路径（如
                      C:\Program Files\Pandoc\pandoc.exe）
                    </small>
                  </label>
                  <div className="settings-pandoc-input-row">
                    <input
                      id="settings-pandoc-path"
                      className="settings-search-input"
                      type="text"
                      value={pandocInput}
                      placeholder="留空自动检测，或填写 pandoc.exe 完整路径"
                      aria-label="Pandoc 可执行文件路径"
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
                      浏览...
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={handleSavePandocPath}
                    >
                      保存并检测
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={!pandocInput && !pandocPath}
                      onClick={handleClearPandocPath}
                    >
                      清除路径
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={pandocChecking}
                      onClick={() => void handleRefreshPandocDetection()}
                    >
                      重新检测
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
                <p className="settings-note">{PANDOC_HIGHLIGHT_LIMITATION_NOTE}</p>
                <p className="settings-note">
                  安全说明：导出时仅按固定参数白名单直接调用 Pandoc 可执行文件，不经过 Shell，不执行任意脚本；CSS 与模板文件由你显式选择并按文件参数传入。临时输入/输出文件在导出结束后清理，失败、超时或取消不会覆盖已有目标文件。
                </p>
              </>
            )}

            {section === 'shortcuts' && (
              <>
                <div className="settings-shortcuts-header">
                  <h4 className="settings-section-title">快捷键</h4>
                  <button
                    type="button"
                    className="secondary-btn settings-mini-btn"
                    disabled={Object.keys(keybindings).length === 0}
                    onClick={handleResetAllShortcuts}
                  >
                    全部重置
                  </button>
                </div>
                <p className="settings-note">
                  点击“修改”后按下新的组合键；重复绑定与系统保留键会给出提示并由你确认处理方式。
                </p>
                <input
                  className="settings-search-input"
                  type="search"
                  placeholder="搜索命令或快捷键..."
                  aria-label="搜索快捷键"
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
                        快捷键 <kbd>{formatShortcutDisplay(pendingBinding.shortcut)}</kbd> 已被
                        「{pendingBinding.conflictIds.map((id) => getCommand(id)?.title ?? id).join('、')}」使用。
                      </p>
                    ) : (
                      <p>
                        快捷键 <kbd>{formatShortcutDisplay(pendingBinding.shortcut)}</kbd> 可能被系统或 WebView
                        占用（{pendingBinding.reason}）。
                      </p>
                    )}
                    <div className="settings-conflict-actions">
                      <button
                        type="button"
                        className="primary-btn"
                        onClick={pendingBinding.kind === 'duplicate' ? handleResolveDuplicate : handleConfirmReserved}
                      >
                        {pendingBinding.kind === 'duplicate' ? '解除冲突并使用' : '仍然绑定'}
                      </button>
                      <button type="button" className="secondary-btn" onClick={handleCancelPending}>
                        取消
                      </button>
                    </div>
                  </div>
                )}
                {COMMAND_CATEGORY_ORDER.map((category) => {
                  const items = filteredCommands.filter((command) => command.category === category);
                  if (items.length === 0) return null;
                  return (
                    <div key={category} className="settings-shortcut-group">
                      <h5 className="settings-shortcut-group-title">{COMMAND_CATEGORY_LABELS[category]}</h5>
                      <ul className="settings-shortcut-list">
                        {items.map((command) => {
                          const isRecording = recordingCommandId === command.id;
                          const customized = Object.prototype.hasOwnProperty.call(keybindings, command.id);
                          const shortcuts = getEffectiveShortcuts(command.id, keybindings);
                          return (
                            <li key={command.id} className={isRecording ? 'recording' : ''}>
                              <div className="settings-shortcut-info">
                                <span>{command.title}</span>
                                {customized && <span className="settings-shortcut-badge">已自定义</span>}
                              </div>
                              <div className="settings-shortcut-controls">
                                {isRecording ? (
                                  <span className="settings-recording-hint">
                                    {pendingBinding ? '等待处理冲突...' : '请按下新组合键...'}
                                  </span>
                                ) : shortcuts.length > 0 ? (
                                  shortcuts.map((shortcut) => (
                                    <kbd key={shortcut}>{formatShortcutDisplay(shortcut)}</kbd>
                                  ))
                                ) : (
                                  <span className="settings-unbound">未绑定</span>
                                )}
                                {isRecording ? (
                                  <button
                                    type="button"
                                    className="secondary-btn settings-mini-btn"
                                    onClick={handleCancelRecording}
                                  >
                                    取消
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="secondary-btn settings-mini-btn"
                                    onClick={() => handleStartRecording(command.id)}
                                  >
                                    修改
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="secondary-btn settings-mini-btn"
                                  disabled={!customized}
                                  title="恢复默认快捷键"
                                  onClick={() => handleResetCommand(command.id)}
                                >
                                  重置
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
                {filteredCommands.length === 0 && <p className="settings-note">没有匹配的命令。</p>}
              </>
            )}

            {section === 'about' && (
              <>
                <h4 className="settings-section-title">关于</h4>
                <div className="settings-about">
                  <p className="settings-about-name">
                    {APP_NAME} <span>v{APP_VERSION}</span>
                  </p>
                  <p className="settings-note">{APP_DESCRIPTION}。</p>
                  <p className="settings-note">许可证：{APP_LICENSE}</p>
                  <button
                    type="button"
                    className="secondary-btn settings-repo-btn"
                    onClick={() => openExternalUrl(APP_REPOSITORY_URL)}
                  >
                    <ExternalLink size={13} />
                    <span>打开项目仓库</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="settings-footer">
          <span className="settings-note">设置会自动保存并立即生效</span>
          <button type="button" className="secondary-btn" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
