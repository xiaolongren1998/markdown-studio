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
  const ThemeIcon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;
  const themeLabel = theme === 'light' ? '浅色' : theme === 'dark' ? '深色' : '跟随系统';
  const shortcut = (commandId: string) => {
    const label = getShortcutLabel(commandId, keybindings).split(' / ')[0];
    return label ? ` (${label})` : '';
  };

  return (
    <div className="toolbar" role="toolbar" aria-label="快捷工具栏">
      <div className="toolbar-group">
        <button
          type="button"
          className={`icon-btn ${showSidebar ? 'active' : ''}`}
          onClick={onToggleSidebar}
          title={`切换左侧文件栏${shortcut('view.toggleSidebar')}`}
        >
          <PanelLeft size={15} />
        </button>
        <div className="toolbar-sep" />
        <button
          type="button"
          className="icon-btn"
          disabled={!canNavigateBack}
          onClick={onNavigateBack}
          title={`导航后退${shortcut('nav.back')}`}
          aria-label="导航后退"
        >
          <ArrowLeft size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={!canNavigateForward}
          onClick={onNavigateForward}
          title={`导航前进${shortcut('nav.forward')}`}
          aria-label="导航前进"
        >
          <ArrowRight size={15} />
        </button>
        <div className="toolbar-sep" />
        <button type="button" className="icon-btn" onClick={onNew} title={`新建文档${shortcut('file.new')}`}>
          <FilePlus size={15} />
          <span>新建</span>
        </button>
        <button type="button" className="icon-btn" onClick={onOpen} title={`打开文件${shortcut('file.open')}`}>
          <FolderOpen size={15} />
          <span>打开</span>
        </button>
        <button
          type="button"
          className={`icon-btn ${dirty ? 'accent-dot' : ''}`}
          onClick={onSave}
          title={`保存文件${shortcut('file.save')}`}
        >
          <Save size={15} />
          <span>保存</span>
        </button>
        <div className="toolbar-sep" />
        <button type="button" className="icon-btn" onClick={onInsertImage} title="插入图片到 assets/">
          <ImagePlus size={15} />
        </button>
        <button type="button" className="icon-btn" onClick={onOpenFind} title={`查找与替换${shortcut('edit.find')}`}>
          <Search size={15} />
        </button>
        <button type="button" className="icon-btn" onClick={onOpenMermaidPreview} title="Mermaid 图表预览">
          <Workflow size={15} />
        </button>
        <button type="button" className="icon-btn" onClick={onOpenExport} title="导出 HTML / PDF">
          <Download size={15} />
        </button>
      </div>

      <div className="toolbar-group">
        <div className="mode-switch" role="tablist" aria-label="编辑模式">
          <button
            type="button"
            className={mode === 'wysiwyg' ? 'active' : ''}
            onClick={() => onSwitchMode('wysiwyg')}
            title="可视化编辑模式（直接呈现排版效果）"
          >
            <Eye size={14} />
            <span>可视化</span>
          </button>
          <button
            type="button"
            className={mode === 'source' ? 'active' : ''}
            onClick={() => onSwitchMode('source')}
            title={`Markdown 源码模式${shortcut('edit.toggleMode')}`}
          >
            <Code2 size={14} />
            <span>源码</span>
          </button>
          <button
            type="button"
            className={mode === 'split' ? 'active' : ''}
            onClick={() => onSwitchMode('split')}
            title="双栏分屏模式"
          >
            <Columns2 size={14} />
            <span>双栏</span>
          </button>
        </div>

        <div className="toolbar-sep" />

        <button
          type="button"
          className={`icon-btn ${typewriterMode ? 'active' : ''}`}
          onClick={onToggleTypewriterMode}
          title="打字机模式（光标居中）"
        >
          <AlignCenter size={15} />
        </button>
        <button
          type="button"
          className={`icon-btn ${focusMode ? 'active' : ''}`}
          onClick={onToggleFocusMode}
          title={`专注模式${shortcut('view.toggleFocus')}`}
        >
          <Focus size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={onCycleTheme}
          title={`当前主题：${themeLabel}，点击切换`}
        >
          <ThemeIcon size={15} />
          <span>{themeLabel}</span>
        </button>

        <button
          type="button"
          className={`icon-btn ${showOutline ? 'active' : ''}`}
          onClick={onToggleOutline}
          title={`切换右侧大纲${shortcut('view.toggleOutline')}`}
        >
          <PanelRight size={15} />
        </button>
        <button type="button" className="icon-btn" onClick={onOpenSettings} title={`设置${shortcut('app.settings')}`}>
          <Settings size={15} />
        </button>
      </div>
    </div>
  );
}
