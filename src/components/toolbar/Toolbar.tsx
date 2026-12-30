import {
  FilePlus,
  FolderOpen,
  Save,
  PanelLeft,
  PanelRight,
  Code2,
  Eye,
  Columns2,
  Search,
  ImagePlus,
  Focus,
  AlignCenter,
  Download,
  Workflow,
  Sun,
  Moon,
  Monitor,
  Settings,
  ArrowLeft,
  ArrowRight,
} from 'lucide-react';
import type { EditorMode } from '../../core/document/types';
import { getShortcutLabel } from '../../core/commands/commandRegistry';
import { useI18n } from '../../i18n/useI18n';
import type { ThemeMode } from '../../types/settings';

interface ToolbarProps {
  mode: EditorMode;
  theme: ThemeMode;
  showSidebar: boolean;
  showOutline: boolean;
  focusMode: boolean;
  typewriterMode: boolean;
  dirty: boolean;
  keybindings: Record<string, string>;
  onNew: () => void;
  onOpen: () => void;
  onSave: () => void;
  onOpenFind: () => void;
  onInsertImage: () => void;
  onOpenExport: () => void;
  onOpenMermaidPreview: () => void;
  onSwitchMode: (mode: EditorMode) => void;
  onToggleSidebar: () => void;
  onToggleOutline: () => void;
  onToggleFocusMode: () => void;
  onToggleTypewriterMode: () => void;
  onCycleTheme: () => void;
  onOpenSettings: () => void;
  canNavigateBack: boolean;
  canNavigateForward: boolean;
  onNavigateBack: () => void;
  onNavigateForward: () => void;
}

export function Toolbar({
  mode,
  theme,
  showSidebar,
  showOutline,
  focusMode,
  typewriterMode,
  dirty,
  keybindings,
  onNew,
  onOpen,
  onSave,
  onOpenFind,
  onInsertImage,
  onOpenExport,
  onOpenMermaidPreview,
  onSwitchMode,
  onToggleSidebar,
  onToggleOutline,
  onToggleFocusMode,
  onToggleTypewriterMode,
  onCycleTheme,
  onOpenSettings,
  canNavigateBack,
  canNavigateForward,
  onNavigateBack,
  onNavigateForward,
}: ToolbarProps) {
  const { t } = useI18n();
  const ThemeIcon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;
  const themeLabel =
    theme === 'light'
      ? t('toolbar.themeLight')
      : theme === 'dark'
        ? t('toolbar.themeDark')
        : t('toolbar.themeSystem');
  const shortcut = (commandId: string) => {
    const label = getShortcutLabel(commandId, keybindings).split(' / ')[0];
    return label ? ` (${label})` : '';
  };

  return (
    <div className="toolbar" role="toolbar" aria-label={t('toolbar.label')}>
      <div className="toolbar-group">
        <button
          type="button"
          className={`icon-btn ${showSidebar ? 'active' : ''}`}
          onClick={onToggleSidebar}
          title={t('toolbar.toggleSidebar', { shortcut: shortcut('view.toggleSidebar') })}
        >
          <PanelLeft size={15} />
        </button>
        <div className="toolbar-sep" />
        <button
          type="button"
          className="icon-btn"
          disabled={!canNavigateBack}
          onClick={onNavigateBack}
          title={t('toolbar.navBack', { shortcut: shortcut('nav.back') })}
          aria-label={t('toolbar.navBack', { shortcut: '' }).trim()}
        >
          <ArrowLeft size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={!canNavigateForward}
          onClick={onNavigateForward}
          title={t('toolbar.navForward', { shortcut: shortcut('nav.forward') })}
          aria-label={t('toolbar.navForward', { shortcut: '' }).trim()}
        >
          <ArrowRight size={15} />
        </button>
        <div className="toolbar-sep" />
        <button
          type="button"
          className="icon-btn"
          onClick={onNew}
          title={t('toolbar.new', { shortcut: shortcut('file.new') })}
        >
          <FilePlus size={15} />
          <span>{t('toolbar.newLabel')}</span>
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={onOpen}
          title={t('toolbar.open', { shortcut: shortcut('file.open') })}
        >
          <FolderOpen size={15} />
          <span>{t('toolbar.openLabel')}</span>
        </button>
        <button
          type="button"
          className={`icon-btn ${dirty ? 'accent-dot' : ''}`}
          onClick={onSave}
          title={t('toolbar.save', { shortcut: shortcut('file.save') })}
        >
          <Save size={15} />
          <span>{t('toolbar.saveLabel')}</span>
        </button>
        <div className="toolbar-sep" />
        <button type="button" className="icon-btn" onClick={onInsertImage} title={t('toolbar.insertImage')}>
          <ImagePlus size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={onOpenFind}
          title={t('toolbar.find', { shortcut: shortcut('edit.find') })}
        >
          <Search size={15} />
        </button>
        <button type="button" className="icon-btn" onClick={onOpenMermaidPreview} title={t('toolbar.mermaid')}>
          <Workflow size={15} />
        </button>
        <button type="button" className="icon-btn" onClick={onOpenExport} title={t('toolbar.export')}>
          <Download size={15} />
        </button>
      </div>

      <div className="toolbar-group">
        <div className="mode-switch" role="tablist" aria-label={t('toolbar.modeTablist')}>
          <button
            type="button"
            className={mode === 'wysiwyg' ? 'active' : ''}
            onClick={() => onSwitchMode('wysiwyg')}
            title={t('toolbar.modeWysiwyg')}
          >
            <Eye size={14} />
            <span>{t('toolbar.wysiwygLabel')}</span>
          </button>
          <button
            type="button"
            className={mode === 'source' ? 'active' : ''}
            onClick={() => onSwitchMode('source')}
            title={t('toolbar.modeSource', { shortcut: shortcut('edit.toggleMode') })}
          >
            <Code2 size={14} />
            <span>{t('toolbar.sourceLabel')}</span>
          </button>
          <button
            type="button"
            className={mode === 'split' ? 'active' : ''}
            onClick={() => onSwitchMode('split')}
            title={t('toolbar.modeSplit')}
          >
            <Columns2 size={14} />
            <span>{t('toolbar.splitLabel')}</span>
          </button>
        </div>

        <div className="toolbar-sep" />

        <button
          type="button"
          className={`icon-btn ${typewriterMode ? 'active' : ''}`}
          onClick={onToggleTypewriterMode}
          title={t('toolbar.typewriter')}
        >
          <AlignCenter size={15} />
        </button>
        <button
          type="button"
          className={`icon-btn ${focusMode ? 'active' : ''}`}
          onClick={onToggleFocusMode}
          title={t('toolbar.focus', { shortcut: shortcut('view.toggleFocus') })}
        >
          <Focus size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={onCycleTheme}
          title={t('toolbar.themeTitle', { theme: themeLabel })}
        >
          <ThemeIcon size={15} />
          <span>{themeLabel}</span>
        </button>

        <button
          type="button"
          className={`icon-btn ${showOutline ? 'active' : ''}`}
          onClick={onToggleOutline}
          title={t('toolbar.toggleOutline', { shortcut: shortcut('view.toggleOutline') })}
        >
          <PanelRight size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={onOpenSettings}
          title={t('toolbar.settings', { shortcut: shortcut('app.settings') })}
        >
          <Settings size={15} />
        </button>
      </div>
    </div>
  );
}
