import { useEffect, useRef, useState } from 'react';
import type { EditorMode } from '../../core/document/types';
import { getShortcutLabel } from '../../core/commands/commandRegistry';
import type { CopyAsFormat } from '../../features/editor/copyAs';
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
    <div ref={barRef} className="menu-bar" role="menubar" aria-label="主菜单">
      <div className="menu-item-wrapper">
        <button
          type="button"
          className={`menu-trigger ${openMenu === 'file' ? 'open' : ''}`}
          onClick={() => setOpenMenu(openMenu === 'file' ? null : 'file')}
        >
          文件
        </button>
        {openMenu === 'file' && (
          <div className="menu-dropdown" role="menu">
            <button type="button" onClick={() => runAndClose(onNew)}>
              <span>新建文档</span>
              <kbd>{shortcut('file.new')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onOpen)}>
              <span>打开文件...</span>
              <kbd>{shortcut('file.open')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onOpenWorkspace)}>
              <span>打开工作目录...</span>
              <kbd>{shortcut('file.openWorkspace')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onQuickOpen)}>
              <span>快速打开...</span>
              <kbd>{shortcut('file.quickOpen')}</kbd>
            </button>
            <div className="menu-divider" />
            <button type="button" onClick={() => runAndClose(onSave)}>
              <span>保存</span>
              <kbd>{shortcut('file.save')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onSaveAs)}>
              <span>另存为...</span>
              <kbd>{shortcut('file.saveAs')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onExport)}>
              <span>导出 (HTML / PDF)...</span>
              <kbd>{shortcut('file.export')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onOpenHistory)}>
              <span>本地历史...</span>
              <kbd>{shortcut('file.history')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onCloseTab)}>
              <span>关闭当前标签页</span>
              <kbd>{shortcut('file.closeTab')}</kbd>
            </button>
            {recentFiles.length > 0 && (
              <>
                <div className="menu-divider" />
                <div className="menu-section-title">最近打开</div>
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
                  <span>清空最近记录</span>
                </button>
              </>
            )}
            <div className="menu-divider" />
            <button type="button" onClick={() => runAndClose(onLoadSample)}>
              <span>加载验证样本</span>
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
          编辑
        </button>
        {openMenu === 'edit' && (
          <div className="menu-dropdown" role="menu">
            <button type="button" onClick={() => runAndClose(onUndo)}>
              <span>撤销</span>
              <kbd>{shortcut('edit.undo')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onRedo)}>
              <span>重做</span>
              <kbd>{shortcut('edit.redo')}</kbd>
            </button>
            <div className="menu-divider" />
            <button type="button" onClick={() => runAndClose(() => document.execCommand('cut'))}>
              <span>剪切</span>
              <kbd>Ctrl+X</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(() => document.execCommand('copy'))}>
              <span>复制</span>
              <kbd>Ctrl+C</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(() => document.execCommand('paste'))}>
              <span>粘贴</span>
              <kbd>Ctrl+V</kbd>
            </button>
            <div className="menu-divider" />
            <div className="menu-section-title">复制为</div>
            <button
              type="button"
              disabled={!canCopyAs}
              onClick={() => runAndClose(() => onCopyAs('html'))}
            >
              <span>富文本 HTML</span>
              <kbd />
            </button>
            <button
              type="button"
              disabled={!canCopyAs}
              onClick={() => runAndClose(() => onCopyAs('markdown'))}
            >
              <span>Markdown 源码</span>
              <kbd />
            </button>
            <button
              type="button"
              disabled={!canCopyAs}
              onClick={() => runAndClose(() => onCopyAs('plain'))}
            >
              <span>纯文本</span>
              <kbd />
            </button>
            <div className="menu-divider" />
            <button type="button" onClick={() => runAndClose(onOpenFind)}>
              <span>查找与替换</span>
              <kbd>{shortcut('edit.find')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onInsertImage)}>
              <span>插入图片...</span>
              <kbd>{shortcut('edit.insertImage')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onInsertFrontMatter)}>
              <span>插入 Front Matter</span>
              <kbd>{shortcut('edit.insertFrontMatter')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onInsertFootnote)}>
              <span>插入脚注</span>
              <kbd>{shortcut('edit.insertFootnote')}</kbd>
            </button>
            <div className="menu-divider" />
            <button type="button" onClick={() => runAndClose(onOpenSettings)}>
              <span>设置...</span>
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
          视图
        </button>
        {openMenu === 'view' && (
          <div className="menu-dropdown" role="menu">
            <button type="button" onClick={() => runAndClose(onOpenCommandPalette)}>
              <span>命令面板...</span>
              <kbd>{shortcut('app.commandPalette')}</kbd>
            </button>
            <div className="menu-divider" />
            <button
              type="button"
              disabled={!canNavigateBack}
              onClick={() => runAndClose(onNavigateBack)}
            >
              <span>后退</span>
              <kbd>{shortcut('nav.back')}</kbd>
            </button>
            <button
              type="button"
              disabled={!canNavigateForward}
              onClick={() => runAndClose(onNavigateForward)}
            >
              <span>前进</span>
              <kbd>{shortcut('nav.forward')}</kbd>
            </button>
            <div className="menu-divider" />
            <button
              type="button"
              onClick={() => runAndClose(() => onSwitchMode('wysiwyg'))}
            >
              <span>{mode === 'wysiwyg' ? '✓ ' : ''}可视化编辑</span>
              <kbd>{shortcut('edit.toggleMode')}</kbd>
            </button>
            <button
              type="button"
              onClick={() => runAndClose(() => onSwitchMode('source'))}
            >
              <span>{mode === 'source' ? '✓ ' : ''}Markdown 源码</span>
              <kbd>{shortcut('edit.toggleMode')}</kbd>
            </button>
            <button
              type="button"
              onClick={() => runAndClose(() => onSwitchMode('split'))}
            >
              <span>{mode === 'split' ? '✓ ' : ''}双栏分屏 (Split)</span>
              <kbd />
            </button>
            <div className="menu-divider" />
            <button type="button" onClick={() => runAndClose(onToggleSidebar)}>
              <span>{showSidebar ? '✓ ' : ''}显示文件侧边栏</span>
              <kbd>{shortcut('view.toggleSidebar')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onToggleOutline)}>
              <span>{showOutline ? '✓ ' : ''}显示文档大纲</span>
              <kbd>{shortcut('view.toggleOutline')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onToggleFocusMode)}>
              <span>{focusMode ? '✓ ' : ''}专注模式</span>
              <kbd>{shortcut('view.toggleFocus')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onToggleTypewriterMode)}>
              <span>{typewriterMode ? '✓ ' : ''}打字机模式</span>
              <kbd>{shortcut('view.typewriterMode')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onOpenMermaidPreview)}>
              <span>Mermaid 图表预览</span>
              <kbd>{shortcut('view.mermaidPreview')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onOpenHealthCheck)}>
              <span>文档健康检查...</span>
              <kbd>{shortcut('view.healthCheck')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(onOpenTypographyCheck)}>
              <span>中文排版体检...</span>
              <kbd>{shortcut('view.typographyCheck')}</kbd>
            </button>
            <div className="menu-divider" />
            <button type="button" onClick={() => runAndClose(() => onSetEditorMaxWidth(0))}>
              <span>{editorMaxWidth === 0 ? '✓ ' : ''}正文宽度：自适应铺满</span>
              <kbd />
            </button>
            <button type="button" onClick={() => runAndClose(() => onSetEditorMaxWidth(900))}>
              <span>{editorMaxWidth === 900 ? '✓ ' : ''}正文宽度：紧凑 (900px)</span>
              <kbd />
            </button>
            <button type="button" onClick={() => runAndClose(() => onSetEditorMaxWidth(1200))}>
              <span>{editorMaxWidth === 1200 ? '✓ ' : ''}正文宽度：标准 (1200px)</span>
              <kbd />
            </button>
            <button type="button" onClick={() => runAndClose(() => onSetEditorMaxWidth(1600))}>
              <span>{editorMaxWidth === 1600 ? '✓ ' : ''}正文宽度：宽松 (1600px)</span>
              <kbd />
            </button>
            <div className="menu-divider" />
            <button type="button" onClick={() => runAndClose(() => onSetTheme('system'))}>
              <span>{theme === 'system' ? '✓ ' : ''}主题：跟随系统</span>
              <kbd>{shortcut('view.themeSystem')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(() => onSetTheme('light'))}>
              <span>{theme === 'light' ? '✓ ' : ''}主题：浅色 (Light)</span>
              <kbd>{shortcut('view.themeLight')}</kbd>
            </button>
            <button type="button" onClick={() => runAndClose(() => onSetTheme('dark'))}>
              <span>{theme === 'dark' ? '✓ ' : ''}主题：深色 (Dark)</span>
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
          帮助
        </button>
        {openMenu === 'help' && (
          <div className="menu-dropdown" role="menu">
            <button type="button" onClick={() => runAndClose(onShowShortcuts)}>
              <span>快捷键与关于</span>
              <kbd>{shortcut('app.shortcuts')}</kbd>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
