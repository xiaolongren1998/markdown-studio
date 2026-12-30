import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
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
type OpenMenuKey = Exclude<MenuKey, null>;
const MENU_ORDER: OpenMenuKey[] = ['file', 'edit', 'view', 'help'];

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
  const triggerRefs = useRef<Record<OpenMenuKey, HTMLButtonElement | null>>({
    file: null,
    edit: null,
    view: null,
    help: null,
  });
  const menuRefs = useRef<Record<OpenMenuKey, HTMLDivElement | null>>({
    file: null,
    edit: null,
    view: null,
    help: null,
  });
  const focusFirstItemRef = useRef(false);

  useEffect(() => {
    if (!openMenu || !focusFirstItemRef.current) return;
    focusFirstItemRef.current = false;
    const menu = menuRefs.current[openMenu];
    const items = Array.from(
      menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
    );
    items[0]?.focus({ preventScroll: true });
  }, [openMenu]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, []);

  const focusTrigger = (key: OpenMenuKey) => {
    triggerRefs.current[key]?.focus({ preventScroll: true });
  };

  const openMenuWithKeyboard = (key: OpenMenuKey) => {
    focusFirstItemRef.current = true;
    setOpenMenu(key);
  };

  const runAndClose = (action: () => void) => {
    const trigger = openMenu ? triggerRefs.current[openMenu] : null;
    setOpenMenu(null);
    trigger?.focus({ preventScroll: true });
    action();
  };

  const onTriggerKeyDown = (key: OpenMenuKey, event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const index = MENU_ORDER.indexOf(key);
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowLeft': {
        event.preventDefault();
        const delta = event.key === 'ArrowRight' ? 1 : -1;
        const next = MENU_ORDER[(index + delta + MENU_ORDER.length) % MENU_ORDER.length];
        if (openMenu !== null) openMenuWithKeyboard(next);
        focusTrigger(next);
        break;
      }
      case 'Home':
      case 'End': {
        event.preventDefault();
        const next = MENU_ORDER[event.key === 'Home' ? 0 : MENU_ORDER.length - 1];
        if (openMenu !== null) openMenuWithKeyboard(next);
        focusTrigger(next);
        break;
      }
      case 'ArrowDown':
        event.preventDefault();
        openMenuWithKeyboard(key);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (openMenu === key) {
          setOpenMenu(null);
        } else {
          openMenuWithKeyboard(key);
        }
        break;
      case 'Escape':
        if (openMenu !== null) {
          event.preventDefault();
          setOpenMenu(null);
          focusTrigger(key);
        }
        break;
      case 'Tab':
        if (openMenu !== null) setOpenMenu(null);
        break;
      default:
        break;
    }
  };

  const onMenuKeyDown = (key: OpenMenuKey, event: ReactKeyboardEvent<HTMLDivElement>) => {
    const menu = menuRefs.current[key];
    if (!menu) return;
    const items = Array.from(
      menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'),
    );
    const currentIndex =
      document.activeElement instanceof HTMLButtonElement
        ? items.indexOf(document.activeElement)
        : -1;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        if (items.length === 0) return;
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const next =
          currentIndex < 0
            ? delta > 0
              ? 0
              : items.length - 1
            : (currentIndex + delta + items.length) % items.length;
        items[next]?.focus({ preventScroll: true });
        break;
      }
      case 'Home':
      case 'End': {
        event.preventDefault();
        if (items.length === 0) return;
        items[event.key === 'Home' ? 0 : items.length - 1]?.focus({ preventScroll: true });
        break;
      }
      case 'Escape':
        event.preventDefault();
        setOpenMenu(null);
        focusTrigger(key);
        break;
      case 'ArrowLeft':
      case 'ArrowRight': {
        event.preventDefault();
        const index = MENU_ORDER.indexOf(key);
        const delta = event.key === 'ArrowRight' ? 1 : -1;
        const next = MENU_ORDER[(index + delta + MENU_ORDER.length) % MENU_ORDER.length];
        openMenuWithKeyboard(next);
        focusTrigger(next);
        break;
      }
      case 'Tab':
        setOpenMenu(null);
        break;
      default:
        break;
    }
  };

  const shortcut = (commandId: string) => getShortcutLabel(commandId, keybindings);

  return (
    <div ref={barRef} className="menu-bar" role="menubar" aria-label={t('menu.bar')}>
      <div className="menu-item-wrapper">
        <button
          ref={(node) => {
            triggerRefs.current.file = node;
          }}
          role="menuitem"
          type="button"
          className={`menu-trigger ${openMenu === 'file' ? 'open' : ''}`}
          aria-haspopup="menu"
          aria-expanded={openMenu === 'file'}
          aria-controls={openMenu === 'file' ? 'menu-file' : undefined}
          onClick={() => setOpenMenu(openMenu === 'file' ? null : 'file')}
          onKeyDown={(event) => onTriggerKeyDown('file', event)}
        >
          {t('menu.file')}
        </button>
        {openMenu === 'file' && (
          <div
            id="menu-file"
            ref={(node) => {
              menuRefs.current.file = node;
            }}
            className="menu-dropdown"
            role="menu"
            aria-label={t('menu.file')}
            onKeyDown={(event) => onMenuKeyDown('file', event)}
          >
            <button type="button" role="menuitem" onClick={() => runAndClose(onNew)}>
              <span>{t('menu.file.new')}</span>
              <kbd>{shortcut('file.new')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onOpen)}>
              <span>{t('menu.file.open')}</span>
              <kbd>{shortcut('file.open')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onOpenWorkspace)}>
              <span>{t('menu.file.openWorkspace')}</span>
              <kbd>{shortcut('file.openWorkspace')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onQuickOpen)}>
              <span>{t('menu.file.quickOpen')}</span>
              <kbd>{shortcut('file.quickOpen')}</kbd>
            </button>
            <div className="menu-divider" role="separator" />
            <button type="button" role="menuitem" onClick={() => runAndClose(onSave)}>
              <span>{t('menu.file.save')}</span>
              <kbd>{shortcut('file.save')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onSaveAs)}>
              <span>{t('menu.file.saveAs')}</span>
              <kbd>{shortcut('file.saveAs')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onExport)}>
              <span>{t('menu.file.export')}</span>
              <kbd>{shortcut('file.export')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onOpenHistory)}>
              <span>{t('menu.file.history')}</span>
              <kbd>{shortcut('file.history')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onCloseTab)}>
              <span>{t('menu.file.closeTab')}</span>
              <kbd>{shortcut('file.closeTab')}</kbd>
            </button>
            {recentFiles.length > 0 && (
              <>
                <div className="menu-divider" role="separator" />
                <div className="menu-section-title" role="presentation">{t('menu.file.recent')}</div>
                {recentFiles.slice(0, 5).map((file) => {
                  const shortName = file.split(/[/\\]/).pop() || file;
                  return (
                    <button
                      role="menuitem"
                      key={file}
                      type="button"
                      title={file}
                      onClick={() => runAndClose(() => onOpenRecentFile(file))}
                    >
                      <span className="menu-truncate">{shortName}</span>
                    </button>
                  );
                })}
                <button type="button" role="menuitem" onClick={() => runAndClose(onClearRecentFiles)}>
                  <span>{t('menu.file.clearRecent')}</span>
                </button>
              </>
            )}
            <div className="menu-divider" role="separator" />
            <button type="button" role="menuitem" onClick={() => runAndClose(onLoadSample)}>
              <span>{t('menu.file.loadSample')}</span>
              <kbd>{shortcut('file.loadSample')}</kbd>
            </button>
          </div>
        )}
      </div>

      <div className="menu-item-wrapper">
        <button
          ref={(node) => {
            triggerRefs.current.edit = node;
          }}
          role="menuitem"
          type="button"
          className={`menu-trigger ${openMenu === 'edit' ? 'open' : ''}`}
          aria-haspopup="menu"
          aria-expanded={openMenu === 'edit'}
          aria-controls={openMenu === 'edit' ? 'menu-edit' : undefined}
          onClick={() => setOpenMenu(openMenu === 'edit' ? null : 'edit')}
          onKeyDown={(event) => onTriggerKeyDown('edit', event)}
        >
          {t('menu.edit')}
        </button>
        {openMenu === 'edit' && (
          <div
            id="menu-edit"
            ref={(node) => {
              menuRefs.current.edit = node;
            }}
            className="menu-dropdown"
            role="menu"
            aria-label={t('menu.edit')}
            onKeyDown={(event) => onMenuKeyDown('edit', event)}
          >
            <button type="button" role="menuitem" onClick={() => runAndClose(onUndo)}>
              <span>{t('menu.edit.undo')}</span>
              <kbd>{shortcut('edit.undo')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onRedo)}>
              <span>{t('menu.edit.redo')}</span>
              <kbd>{shortcut('edit.redo')}</kbd>
            </button>
            <div className="menu-divider" role="separator" />
            <button type="button" role="menuitem" onClick={() => runAndClose(() => document.execCommand('cut'))}>
              <span>{t('menu.edit.cut')}</span>
              <kbd>Ctrl+X</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(() => document.execCommand('copy'))}>
              <span>{t('menu.edit.copy')}</span>
              <kbd>Ctrl+C</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(() => document.execCommand('paste'))}>
              <span>{t('menu.edit.paste')}</span>
              <kbd>Ctrl+V</kbd>
            </button>
            <div className="menu-divider" role="separator" />
            <div className="menu-section-title" role="presentation">{t('menu.edit.copyAs')}</div>
            <button
              role="menuitem"
              type="button"
              disabled={!canCopyAs}
              onClick={() => runAndClose(() => onCopyAs('html'))}
            >
              <span>{t('menu.edit.copyAsHtml')}</span>
              <kbd />
            </button>
            <button
              role="menuitem"
              type="button"
              disabled={!canCopyAs}
              onClick={() => runAndClose(() => onCopyAs('markdown'))}
            >
              <span>{t('menu.edit.copyAsMarkdown')}</span>
              <kbd />
            </button>
            <button
              role="menuitem"
              type="button"
              disabled={!canCopyAs}
              onClick={() => runAndClose(() => onCopyAs('plain'))}
            >
              <span>{t('menu.edit.copyAsPlain')}</span>
              <kbd />
            </button>
            <div className="menu-divider" role="separator" />
            <button type="button" role="menuitem" onClick={() => runAndClose(onOpenFind)}>
              <span>{t('menu.edit.find')}</span>
              <kbd>{shortcut('edit.find')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onInsertImage)}>
              <span>{t('menu.edit.insertImage')}</span>
              <kbd>{shortcut('edit.insertImage')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onInsertFrontMatter)}>
              <span>{t('menu.edit.insertFrontMatter')}</span>
              <kbd>{shortcut('edit.insertFrontMatter')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onInsertFootnote)}>
              <span>{t('menu.edit.insertFootnote')}</span>
              <kbd>{shortcut('edit.insertFootnote')}</kbd>
            </button>
            <div className="menu-divider" role="separator" />
            <button type="button" role="menuitem" onClick={() => runAndClose(onOpenSettings)}>
              <span>{t('menu.edit.settings')}</span>
              <kbd>{shortcut('app.settings')}</kbd>
            </button>
          </div>
        )}
      </div>

      <div className="menu-item-wrapper">
        <button
          ref={(node) => {
            triggerRefs.current.view = node;
          }}
          role="menuitem"
          type="button"
          className={`menu-trigger ${openMenu === 'view' ? 'open' : ''}`}
          aria-haspopup="menu"
          aria-expanded={openMenu === 'view'}
          aria-controls={openMenu === 'view' ? 'menu-view' : undefined}
          onClick={() => setOpenMenu(openMenu === 'view' ? null : 'view')}
          onKeyDown={(event) => onTriggerKeyDown('view', event)}
        >
          {t('menu.view')}
        </button>
        {openMenu === 'view' && (
          <div
            id="menu-view"
            ref={(node) => {
              menuRefs.current.view = node;
            }}
            className="menu-dropdown"
            role="menu"
            aria-label={t('menu.view')}
            onKeyDown={(event) => onMenuKeyDown('view', event)}
          >
            <button type="button" role="menuitem" onClick={() => runAndClose(onOpenCommandPalette)}>
              <span>{t('menu.view.commandPalette')}</span>
              <kbd>{shortcut('app.commandPalette')}</kbd>
            </button>
            <div className="menu-divider" role="separator" />
            <button
              role="menuitem"
              type="button"
              disabled={!canNavigateBack}
              onClick={() => runAndClose(onNavigateBack)}
            >
              <span>{t('menu.view.back')}</span>
              <kbd>{shortcut('nav.back')}</kbd>
            </button>
            <button
              role="menuitem"
              type="button"
              disabled={!canNavigateForward}
              onClick={() => runAndClose(onNavigateForward)}
            >
              <span>{t('menu.view.forward')}</span>
              <kbd>{shortcut('nav.forward')}</kbd>
            </button>
            <div className="menu-divider" role="separator" />
            <button
              role="menuitem"
              type="button"
              onClick={() => runAndClose(() => onSwitchMode('wysiwyg'))}
            >
              <span>{mode === 'wysiwyg' ? '✓ ' : ''}{t('menu.view.modeWysiwyg')}</span>
              <kbd>{shortcut('edit.toggleMode')}</kbd>
            </button>
            <button
              role="menuitem"
              type="button"
              onClick={() => runAndClose(() => onSwitchMode('source'))}
            >
              <span>{mode === 'source' ? '✓ ' : ''}{t('menu.view.modeSource')}</span>
              <kbd>{shortcut('edit.toggleMode')}</kbd>
            </button>
            <button
              role="menuitem"
              type="button"
              onClick={() => runAndClose(() => onSwitchMode('split'))}
            >
              <span>{mode === 'split' ? '✓ ' : ''}{t('menu.view.modeSplit')}</span>
              <kbd />
            </button>
            <div className="menu-divider" role="separator" />
            <button type="button" role="menuitem" onClick={() => runAndClose(onToggleSidebar)}>
              <span>{showSidebar ? '✓ ' : ''}{t('menu.view.toggleSidebar')}</span>
              <kbd>{shortcut('view.toggleSidebar')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onToggleOutline)}>
              <span>{showOutline ? '✓ ' : ''}{t('menu.view.toggleOutline')}</span>
              <kbd>{shortcut('view.toggleOutline')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onToggleFocusMode)}>
              <span>{focusMode ? '✓ ' : ''}{t('menu.view.focus')}</span>
              <kbd>{shortcut('view.toggleFocus')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onToggleTypewriterMode)}>
              <span>{typewriterMode ? '✓ ' : ''}{t('menu.view.typewriter')}</span>
              <kbd>{shortcut('view.typewriterMode')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onOpenMermaidPreview)}>
              <span>{t('menu.view.mermaidPreview')}</span>
              <kbd>{shortcut('view.mermaidPreview')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onOpenHealthCheck)}>
              <span>{t('menu.view.healthCheck')}</span>
              <kbd>{shortcut('view.healthCheck')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(onOpenTypographyCheck)}>
              <span>{t('menu.view.typographyCheck')}</span>
              <kbd>{shortcut('view.typographyCheck')}</kbd>
            </button>
            <div className="menu-divider" role="separator" />
            <button type="button" role="menuitem" onClick={() => runAndClose(() => onSetEditorMaxWidth(0))}>
              <span>{editorMaxWidth === 0 ? '✓ ' : ''}{t('menu.view.widthFill')}</span>
              <kbd />
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(() => onSetEditorMaxWidth(900))}>
              <span>{editorMaxWidth === 900 ? '✓ ' : ''}{t('menu.view.widthCompact')}</span>
              <kbd />
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(() => onSetEditorMaxWidth(1200))}>
              <span>{editorMaxWidth === 1200 ? '✓ ' : ''}{t('menu.view.widthStandard')}</span>
              <kbd />
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(() => onSetEditorMaxWidth(1600))}>
              <span>{editorMaxWidth === 1600 ? '✓ ' : ''}{t('menu.view.widthWide')}</span>
              <kbd />
            </button>
            <div className="menu-divider" role="separator" />
            <button type="button" role="menuitem" onClick={() => runAndClose(() => onSetTheme('system'))}>
              <span>{theme === 'system' ? '✓ ' : ''}{t('menu.view.themeSystem')}</span>
              <kbd>{shortcut('view.themeSystem')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(() => onSetTheme('light'))}>
              <span>{theme === 'light' ? '✓ ' : ''}{t('menu.view.themeLight')}</span>
              <kbd>{shortcut('view.themeLight')}</kbd>
            </button>
            <button type="button" role="menuitem" onClick={() => runAndClose(() => onSetTheme('dark'))}>
              <span>{theme === 'dark' ? '✓ ' : ''}{t('menu.view.themeDark')}</span>
              <kbd>{shortcut('view.themeDark')}</kbd>
            </button>
          </div>
        )}
      </div>

      <div className="menu-item-wrapper">
        <button
          ref={(node) => {
            triggerRefs.current.help = node;
          }}
          role="menuitem"
          type="button"
          className={`menu-trigger ${openMenu === 'help' ? 'open' : ''}`}
          aria-haspopup="menu"
          aria-expanded={openMenu === 'help'}
          aria-controls={openMenu === 'help' ? 'menu-help' : undefined}
          onClick={() => setOpenMenu(openMenu === 'help' ? null : 'help')}
          onKeyDown={(event) => onTriggerKeyDown('help', event)}
        >
          {t('menu.help')}
        </button>
        {openMenu === 'help' && (
          <div
            id="menu-help"
            ref={(node) => {
              menuRefs.current.help = node;
            }}
            className="menu-dropdown"
            role="menu"
            aria-label={t('menu.help')}
            onKeyDown={(event) => onMenuKeyDown('help', event)}
          >
            <button type="button" role="menuitem" onClick={() => runAndClose(onShowShortcuts)}>
              <span>{t('menu.help.shortcuts')}</span>
              <kbd>{shortcut('app.shortcuts')}</kbd>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
