import { useEffect, useRef, useState } from 'react';
import type { EditorMode } from '../../core/document/types';
import { getShortcutLabel } from '../../core/commands/commandRegistry';
import type { CopyAsFormat } from '../../features/editor/copyAs';
import { useI18n } from '../../i18n/useI18n';
import type { ThemeMode } from '../../types/settings';

interface MenuBarProps {
  mode: EditorMode;
  theme: ThemeMode;
  showSidebar: boolean;
  showOutline: boolean;
  editorMaxWidth: number;
  focusMode: boolean;
  typewriterMode: boolean;
  recentFiles: string[];
  keybindings: Record<string, string>;
  onNew: () => void;
  onOpen: () => void;
  onQuickOpen: () => void;
  onOpenWorkspace: () => void;
  onOpenRecentFile: (filePath: string) => void;
  onClearRecentFiles: () => void;
  onSave: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSaveAs: () => void;
  onExport: () => void;
  onCloseTab: () => void;
  onLoadSample: () => void;
  onOpenFind: () => void;
  onInsertImage: () => void;
  onInsertFrontMatter: () => void;
  onInsertFootnote: () => void;
  onCopyAs: (format: CopyAsFormat) => void;
  canCopyAs: boolean;
  onOpenMermaidPreview: () => void;
  onSwitchMode: (mode: EditorMode) => void;
  onToggleSidebar: () => void;
  onToggleOutline: () => void;
  onSetEditorMaxWidth: (width: number) => void;
  onToggleFocusMode: () => void;
  onToggleTypewriterMode: () => void;
  onSetTheme: (theme: ThemeMode) => void;
  onShowShortcuts: () => void;
  onOpenSettings: () => void;
  onOpenHistory: () => void;
  onOpenHealthCheck: () => void;
  onOpenTypographyCheck: () => void;
  onOpenCommandPalette: () => void;
  canNavigateBack: boolean;
  canNavigateForward: boolean;
  onNavigateBack: () => void;
  onNavigateForward: () => void;
}

type MenuKey = 'file' | 'edit' | 'view' | 'help' | null;

export function MenuBar({
  mode,
  theme,
  showSidebar,
  showOutline,
  editorMaxWidth,
  focusMode,
  typewriterMode,
  recentFiles,
  keybindings,
  onNew,
  onOpen,
  onQuickOpen,
  onOpenWorkspace,
  onOpenRecentFile,
  onClearRecentFiles,
  onSave,
  onUndo,
  onRedo,
  onSaveAs,
  onExport,
  onCloseTab,
  onLoadSample,
  onOpenFind,
  onInsertImage,
  onInsertFrontMatter,
  onInsertFootnote,
  onCopyAs,
  canCopyAs,
  onOpenMermaidPreview,
  onSwitchMode,
  onToggleSidebar,
  onToggleOutline,
  onSetEditorMaxWidth,
  onToggleFocusMode,
  onToggleTypewriterMode,
  onSetTheme,
  onShowShortcuts,
  onOpenSettings,
  onOpenHistory,
  onOpenHealthCheck,
  onOpenTypographyCheck,
  onOpenCommandPalette,
  canNavigateBack,
  canNavigateForward,
  onNavigateBack,
  onNavigateForward,
}: MenuBarProps) {
  const { t } = useI18n();
  const [openMenu, setOpenMenu] = useState<MenuKey>(null);
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, []);

  const runAndClose = (action: () => void) => {
    setOpenMenu(null);
    action();
  };
  const shortcut = (commandId: string) => getShortcutLabel(commandId, keybindings);

  return (
    <div ref={barRef} className="menu-bar" role="menubar" aria-label={t('menu.bar')}>
      <div className="menu-item-wrapper">
        <button
          type="button"
          className={`menu-trigger ${openMenu === 'file' ? 'open' : ''}`}
          onClick={() => setOpenMenu(openMenu === 'file' ? null : 'file')}
        >
          {t('menu.file')}
        </button>
        {openMenu === 'file' && (
          <div className="menu-dropdown" role="menu">
            <button type="button" onClick={() => runAndClose(onNew)}>
              <span>{t('menu.file.new')}</span>
              <kbd>{shortcut('file.new')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onOpen)}>
              <span>{t('menu.file.open')}</span>
              <kbd>{shortcut('file.open')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onOpenWorkspace)}>
              <span>{t('menu.file.openWorkspace')}</span>
              <kbd>{shortcut('file.openWorkspace')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onQuickOpen)}>
              <span>{t('menu.file.quickOpen')}</span>
              <kbd>{shortcut('file.quickOpen')}</kbd>
            </button>
            <div className="menu-divider" />
            <button type="button" onClick={() => runAndClose(onSave)}>
              <span>{t('menu.file.save')}</span>
              <kbd>{shortcut('file.save')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onSaveAs)}>
              <span>{t('menu.file.saveAs')}</span>
              <kbd>{shortcut('file.saveAs')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onExport)}>
              <span>{t('menu.file.export')}</span>
              <kbd>{shortcut('file.export')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onOpenHistory)}>
              <span>{t('menu.file.history')}</span>
              <kbd>{shortcut('file.history')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onCloseTab)}>
              <span>{t('menu.file.closeTab')}</span>
              <kbd>{shortcut('file.closeTab')}</kbd>
            </button>
            {recentFiles.length > 0 && (
              <>
                <div className="menu-divider" />
                <div className="menu-section-title">{t('menu.file.recent')}</div>
                {recentFiles.slice(0, 5).map((file) => {
                  const shortName = file.split(/[/\\]/).pop() || file;
                  return (
                    <button
                      key={file}
                      type="button"
                      title={file}
                      onClick={() => runAndClose(() => onOpenRecentFile(file))}
                    >
                      <span className="menu-truncate">{shortName}</span>
                    </button>
                  );
                })}
                <button type="button" onClick={() => runAndClose(onClearRecentFiles)}>
                  <span>{t('menu.file.clearRecent')}</span>
                </button>
              </>
            )}
            <div className="menu-divider" />
            <button type="button" onClick={() => runAndClose(onLoadSample)}>
              <span>{t('menu.file.loadSample')}</span>
              <kbd>{shortcut('file.loadSample')}</kbd>
            </button>
          </div>
        )}
      </div>

      <div className="menu-item-wrapper">
        <button
          type="button"
          className={`menu-trigger ${openMenu === 'edit' ? 'open' : ''}`}
          onClick={() => setOpenMenu(openMenu === 'edit' ? null : 'edit')}
        >
          {t('menu.edit')}
        </button>
        {openMenu === 'edit' && (
          <div className="menu-dropdown" role="menu">
            <button type="button" onClick={() => runAndClose(onUndo)}>
              <span>{t('menu.edit.undo')}</span>
              <kbd>{shortcut('edit.undo')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onRedo)}>
              <span>{t('menu.edit.redo')}</span>
              <kbd>{shortcut('edit.redo')}</kbd>
            </button>
            <div className="menu-divider" />
            <button type="button" onClick={() => runAndClose(() => document.execCommand('cut'))}>
              <span>{t('menu.edit.cut')}</span>
              <kbd>Ctrl+X</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(() => document.execCommand('copy'))}>
              <span>{t('menu.edit.copy')}</span>
              <kbd>Ctrl+C</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(() => document.execCommand('paste'))}>
              <span>{t('menu.edit.paste')}</span>
              <kbd>Ctrl+V</kbd>
            </button>
            <div className="menu-divider" />
            <div className="menu-section-title">{t('menu.edit.copyAs')}</div>
            <button
              type="button"
              disabled={!canCopyAs}
              onClick={() => runAndClose(() => onCopyAs('html'))}
            >
              <span>{t('menu.edit.copyAsHtml')}</span>
              <kbd />
            </button>
            <button
              type="button"
              disabled={!canCopyAs}
              onClick={() => runAndClose(() => onCopyAs('markdown'))}
            >
              <span>{t('menu.edit.copyAsMarkdown')}</span>
              <kbd />
            </button>
            <button
              type="button"
              disabled={!canCopyAs}
              onClick={() => runAndClose(() => onCopyAs('plain'))}
            >
              <span>{t('menu.edit.copyAsPlain')}</span>
              <kbd />
            </button>
            <div className="menu-divider" />
            <button type="button" onClick={() => runAndClose(onOpenFind)}>
              <span>{t('menu.edit.find')}</span>
              <kbd>{shortcut('edit.find')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onInsertImage)}>
              <span>{t('menu.edit.insertImage')}</span>
              <kbd>{shortcut('edit.insertImage')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onInsertFrontMatter)}>
              <span>{t('menu.edit.insertFrontMatter')}</span>
              <kbd>{shortcut('edit.insertFrontMatter')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onInsertFootnote)}>
              <span>{t('menu.edit.insertFootnote')}</span>
              <kbd>{shortcut('edit.insertFootnote')}</kbd>
            </button>
            <div className="menu-divider" />
            <button type="button" onClick={() => runAndClose(onOpenSettings)}>
              <span>{t('menu.edit.settings')}</span>
              <kbd>{shortcut('app.settings')}</kbd>
            </button>
          </div>
        )}
      </div>

      <div className="menu-item-wrapper">
        <button
          type="button"
          className={`menu-trigger ${openMenu === 'view' ? 'open' : ''}`}
          onClick={() => setOpenMenu(openMenu === 'view' ? null : 'view')}
        >
          {t('menu.view')}
        </button>
        {openMenu === 'view' && (
          <div className="menu-dropdown" role="menu">
            <button type="button" onClick={() => runAndClose(onOpenCommandPalette)}>
              <span>{t('menu.view.commandPalette')}</span>
              <kbd>{shortcut('app.commandPalette')}</kbd>
            </button>
            <div className="menu-divider" />
            <button
              type="button"
              disabled={!canNavigateBack}
              onClick={() => runAndClose(onNavigateBack)}
            >
              <span>{t('menu.view.back')}</span>
              <kbd>{shortcut('nav.back')}</kbd>
            </button>
            <button
              type="button"
              disabled={!canNavigateForward}
              onClick={() => runAndClose(onNavigateForward)}
            >
              <span>{t('menu.view.forward')}</span>
              <kbd>{shortcut('nav.forward')}</kbd>
            </button>
            <div className="menu-divider" />
            <button
              type="button"
              onClick={() => runAndClose(() => onSwitchMode('wysiwyg'))}
            >
              <span>{mode === 'wysiwyg' ? '✓ ' : ''}{t('menu.view.modeWysiwyg')}</span>
              <kbd>{shortcut('edit.toggleMode')}</kbd>
            </button>
            <button
              type="button"
              onClick={() => runAndClose(() => onSwitchMode('source'))}
            >
              <span>{mode === 'source' ? '✓ ' : ''}{t('menu.view.modeSource')}</span>
              <kbd>{shortcut('edit.toggleMode')}</kbd>
            </button>
            <button
              type="button"
              onClick={() => runAndClose(() => onSwitchMode('split'))}
            >
              <span>{mode === 'split' ? '✓ ' : ''}{t('menu.view.modeSplit')}</span>
              <kbd />
            </button>
            <div className="menu-divider" />
            <button type="button" onClick={() => runAndClose(onToggleSidebar)}>
              <span>{showSidebar ? '✓ ' : ''}{t('menu.view.toggleSidebar')}</span>
              <kbd>{shortcut('view.toggleSidebar')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onToggleOutline)}>
              <span>{showOutline ? '✓ ' : ''}{t('menu.view.toggleOutline')}</span>
              <kbd>{shortcut('view.toggleOutline')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onToggleFocusMode)}>
              <span>{focusMode ? '✓ ' : ''}{t('menu.view.focus')}</span>
              <kbd>{shortcut('view.toggleFocus')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onToggleTypewriterMode)}>
              <span>{typewriterMode ? '✓ ' : ''}{t('menu.view.typewriter')}</span>
              <kbd>{shortcut('view.typewriterMode')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onOpenMermaidPreview)}>
              <span>{t('menu.view.mermaidPreview')}</span>
              <kbd>{shortcut('view.mermaidPreview')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onOpenHealthCheck)}>
              <span>{t('menu.view.healthCheck')}</span>
              <kbd>{shortcut('view.healthCheck')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onOpenTypographyCheck)}>
              <span>{t('menu.view.typographyCheck')}</span>
              <kbd>{shortcut('view.typographyCheck')}</kbd>
            </button>
            <div className="menu-divider" />
            <button type="button" onClick={() => runAndClose(() => onSetEditorMaxWidth(0))}>
              <span>{editorMaxWidth === 0 ? '✓ ' : ''}{t('menu.view.widthFill')}</span>
              <kbd />
            </button>
            <button type="button" onClick={() => runAndClose(() => onSetEditorMaxWidth(900))}>
              <span>{editorMaxWidth === 900 ? '✓ ' : ''}{t('menu.view.widthCompact')}</span>
              <kbd />
            </button>
            <button type="button" onClick={() => runAndClose(() => onSetEditorMaxWidth(1200))}>
              <span>{editorMaxWidth === 1200 ? '✓ ' : ''}{t('menu.view.widthStandard')}</span>
              <kbd />
            </button>
            <button type="button" onClick={() => runAndClose(() => onSetEditorMaxWidth(1600))}>
              <span>{editorMaxWidth === 1600 ? '✓ ' : ''}{t('menu.view.widthWide')}</span>
              <kbd />
            </button>
            <div className="menu-divider" />
            <button type="button" onClick={() => runAndClose(() => onSetTheme('system'))}>
              <span>{theme === 'system' ? '✓ ' : ''}{t('menu.view.themeSystem')}</span>
              <kbd>{shortcut('view.themeSystem')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(() => onSetTheme('light'))}>
              <span>{theme === 'light' ? '✓ ' : ''}{t('menu.view.themeLight')}</span>
              <kbd>{shortcut('view.themeLight')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(() => onSetTheme('dark'))}>
              <span>{theme === 'dark' ? '✓ ' : ''}{t('menu.view.themeDark')}</span>
              <kbd>{shortcut('view.themeDark')}</kbd>
            </button>
          </div>
        )}
      </div>

      <div className="menu-item-wrapper">
        <button
          type="button"
          className={`menu-trigger ${openMenu === 'help' ? 'open' : ''}`}
          onClick={() => setOpenMenu(openMenu === 'help' ? null : 'help')}
        >
          {t('menu.help')}
        </button>
        {openMenu === 'help' && (
          <div className="menu-dropdown" role="menu">
            <button type="button" onClick={() => runAndClose(onShowShortcuts)}>
              <span>{t('menu.help.shortcuts')}</span>
              <kbd>{shortcut('app.shortcuts')}</kbd>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
