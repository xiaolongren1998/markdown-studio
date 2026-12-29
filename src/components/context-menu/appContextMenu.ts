import {
  ClipboardPaste,
  Code2,
  Columns2,
  Copy,
  Download,
  Eye,
  FilePlus,
  FileText,
  FolderOpen,
  FolderPlus,
  ImagePlus,
  Keyboard,
  Link2,
  Maximize2,
  PanelLeft,
  PanelRight,
  Pencil,
  Redo2,
  RefreshCw,
  Save,
  Scissors,
  Search,
  SquareCheck,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import type { EditorMode } from '../../core/document/types';
import type { CopyAsFormat } from '../../features/editor/copyAs';
import type { FileTreeNode } from '../../services/file-service/fileService';
import type { ContextMenuItem } from './contextMenuModel';

export type ContextMenuTarget =
  | 'tree-file'
  | 'tree-dir'
  | 'tree-blank'
  | 'image-asset'
  | 'image-panel'
  | 'tab'
  | 'tab-blank'
  | 'editor'
  | 'text-input'
  | 'global';

export type EditCommand = 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll';

export interface ContextMenuTargetInfo {
  target: ContextMenuTarget;
  node?: FileTreeNode;
  tabId?: string;
  href?: string | null;
  assetPath?: string;
  assetName?: string;
  assetReferenced?: boolean;
}

export interface AppContextMenuState {
  mode: EditorMode;
  sidebarRoot: string;
  activeFilePath: string | null;
  tabs: Array<{ id: string; fileName: string; filePath: string | null; dirty: boolean }>;
  hasSelection?: boolean;
}

export interface AppContextMenuActions {
  onOpenFile: (filePath: string) => void;
  onOpenFileDialog: () => void;
  onCreateFile: (dir: string) => void;
  onCreateFolder: (dir: string) => void;
  onRenameEntry: (node: FileTreeNode) => void;
  onDeleteEntry: (node: FileTreeNode) => void;
  onRenameImage: (path: string) => void;
  onDeleteImage: (path: string, fileName: string) => void;
  onImportImage: () => void;
  onRefreshImages: () => void;
  onRefreshWorkspace: () => void;
  onOpenWorkspace: () => void;
  onRevealInSidebar: (filePath: string) => void;
  onCloseTab: (tabId: string) => void;
  onCloseOtherTabs: (tabId: string) => void;
  onCloseAllTabs: () => void;
  onNewTab: () => void;
  onOpenLink: (href: string) => void;
  onEditCommand: (command: EditCommand) => void;
  onCopyAs: (format: CopyAsFormat) => void;
  onOpenFind: () => void;
  onInsertImage: () => void;
  onInsertFrontMatter: () => void;
  onInsertFootnote: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onExport: () => void;
  onSwitchMode: (mode: EditorMode) => void;
  onToggleSidebar: () => void;
  onToggleOutline: () => void;
  onToggleFocusMode: () => void;
  onShowShortcuts: () => void;
  onCopyText: (text: string) => void;
}

function parentDirOf(filePath: string): string {
  const index = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  return index > 0 ? filePath.slice(0, index) : '';
}

function relativeToBase(targetPath: string, baseDir: string): string | null {
  const targetParts = targetPath.replace(/\\/g, '/').replace(/\/+$/, '').split('/');
  const baseParts = baseDir.replace(/\\/g, '/').replace(/\/+$/, '').split('/');
  if (targetParts.some((part) => !part) || baseParts.some((part) => !part)) return null;

  let common = 0;
  while (
    common < targetParts.length &&
    common < baseParts.length &&
    targetParts[common].toLowerCase() === baseParts[common].toLowerCase()
  ) {
    common += 1;
  }
  // Different drives or unrelated roots have no safe relative path.
  if (common === 0) return null;

  const up = baseParts.length - common;
  const parts = [...Array<string>(up).fill('..'), ...targetParts.slice(common)];
  return parts.length > 0 ? parts.join('/') : null;
}

function encodeMarkdownDestination(relativePath: string): string {
  return relativePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

/** Build a Markdown link usable from the currently active document. */
export function buildMarkdownLink(
  targetPath: string,
  targetName: string,
  activeFilePath: string | null,
  sidebarRoot: string,
): string | null {
  const baseDir = activeFilePath ? parentDirOf(activeFilePath) : sidebarRoot;
  const relative = relativeToBase(targetPath, baseDir);
  if (!relative) return null;
  const destination = encodeMarkdownDestination(relative);
  return targetName.includes('[') || targetName.includes(']')
    ? `[${targetName.replace(/([[\]])/g, '\\$1')}](${destination})`
    : `[${targetName}](${destination})`;
}

/** Build a relative Markdown image reference from the currently active document. */
export function buildMarkdownImageReference(
  assetPath: string,
  activeFilePath: string | null,
  sidebarRoot: string,
): string | null {
  const baseDir = activeFilePath ? parentDirOf(activeFilePath) : sidebarRoot;
  const relative = relativeToBase(assetPath, baseDir);
  if (!relative) return null;
  return `![](${encodeMarkdownDestination(relative)})`;
}

function editItems(
  actions: AppContextMenuActions,
  prefix: string,
  options?: { copyAs?: boolean; hasSelection?: boolean },
): ContextMenuItem[] {
  const copyAsItems: ContextMenuItem[] = options?.copyAs
    ? [
        { kind: 'separator', id: `${prefix}-sep-copy-as` },
        { kind: 'heading', id: `${prefix}-copy-as-heading`, label: '复制为' },
        {
          kind: 'action',
          id: `${prefix}-copy-as-html`,
          label: '富文本 HTML',
          icon: FileText,
          disabled: !options.hasSelection,
          onSelect: () => actions.onCopyAs('html'),
        },
        {
          kind: 'action',
          id: `${prefix}-copy-as-markdown`,
          label: 'Markdown 源码',
          icon: Code2,
          disabled: !options.hasSelection,
          onSelect: () => actions.onCopyAs('markdown'),
        },
        {
          kind: 'action',
          id: `${prefix}-copy-as-plain`,
          label: '纯文本',
          icon: Type,
          disabled: !options.hasSelection,
          onSelect: () => actions.onCopyAs('plain'),
        },
      ]
    : [];

  return [
    { kind: 'action', id: `${prefix}-undo`, label: '撤销', icon: Undo2, shortcut: 'Ctrl+Z', onSelect: () => actions.onEditCommand('undo') },
    { kind: 'action', id: `${prefix}-redo`, label: '重做', icon: Redo2, shortcut: 'Ctrl+Y', onSelect: () => actions.onEditCommand('redo') },
    { kind: 'separator', id: `${prefix}-sep-edit` },
    { kind: 'action', id: `${prefix}-cut`, label: '剪切', icon: Scissors, shortcut: 'Ctrl+X', onSelect: () => actions.onEditCommand('cut') },
    { kind: 'action', id: `${prefix}-copy`, label: '复制', icon: Copy, shortcut: 'Ctrl+C', onSelect: () => actions.onEditCommand('copy') },
    { kind: 'action', id: `${prefix}-paste`, label: '粘贴', icon: ClipboardPaste, shortcut: 'Ctrl+V', onSelect: () => actions.onEditCommand('paste') },
    { kind: 'action', id: `${prefix}-select-all`, label: '全选', icon: SquareCheck, shortcut: 'Ctrl+A', onSelect: () => actions.onEditCommand('selectAll') },
    ...copyAsItems,
  ];
}

function fileItems(
  info: ContextMenuTargetInfo,
  state: AppContextMenuState,
  actions: AppContextMenuActions,
): ContextMenuItem[] {
  const node = info.node;
  if (!node) return [];
  const relativeToRoot = relativeToBase(node.path, state.sidebarRoot);
  const markdownLink = buildMarkdownLink(
    node.path,
    node.name,
    state.activeFilePath,
    state.sidebarRoot,
  );

  if (node.isDir) {
    return [
      { kind: 'action', id: 'dir-new-file', label: '在此新建 Markdown 文件', icon: FilePlus, onSelect: () => actions.onCreateFile(node.path) },
      { kind: 'action', id: 'dir-new-folder', label: '在此新建文件夹', icon: FolderPlus, onSelect: () => actions.onCreateFolder(node.path) },
      { kind: 'separator', id: 'dir-sep-copy' },
      ...(relativeToRoot
        ? [{ kind: 'action', id: 'dir-copy-relative', label: '复制相对路径', icon: Copy, onSelect: () => actions.onCopyText(relativeToRoot) } satisfies ContextMenuItem]
        : []),
      { kind: 'action', id: 'dir-copy-path', label: '复制完整路径', icon: Copy, onSelect: () => actions.onCopyText(node.path) },
      { kind: 'separator', id: 'dir-sep-manage' },
      { kind: 'action', id: 'dir-rename', label: '重命名...', icon: Pencil, onSelect: () => actions.onRenameEntry(node) },
      { kind: 'action', id: 'dir-delete', label: '移到回收站', icon: Trash2, danger: true, onSelect: () => actions.onDeleteEntry(node) },
      { kind: 'separator', id: 'dir-sep-refresh' },
      { kind: 'action', id: 'dir-refresh', label: '刷新目录', icon: RefreshCw, onSelect: actions.onRefreshWorkspace },
    ];
  }

  return [
    { kind: 'action', id: 'file-open', label: '打开', icon: FileText, onSelect: () => actions.onOpenFile(node.path) },
    { kind: 'separator', id: 'file-sep-copy' },
    ...(markdownLink
      ? [{ kind: 'action', id: 'file-copy-link', label: '复制 Markdown 链接', icon: Link2, onSelect: () => actions.onCopyText(markdownLink) } satisfies ContextMenuItem]
      : []),
    ...(relativeToRoot
      ? [{ kind: 'action', id: 'file-copy-relative', label: '复制相对路径', icon: Copy, onSelect: () => actions.onCopyText(relativeToRoot) } satisfies ContextMenuItem]
      : []),
    { kind: 'action', id: 'file-copy-path', label: '复制完整路径', icon: Copy, onSelect: () => actions.onCopyText(node.path) },
    { kind: 'separator', id: 'file-sep-manage' },
    { kind: 'action', id: 'file-rename', label: '重命名...', icon: Pencil, onSelect: () => actions.onRenameEntry(node) },
    { kind: 'action', id: 'file-delete', label: '移到回收站', icon: Trash2, danger: true, onSelect: () => actions.onDeleteEntry(node) },
    { kind: 'separator', id: 'file-sep-refresh' },
    { kind: 'action', id: 'file-refresh', label: '刷新目录', icon: RefreshCw, onSelect: actions.onRefreshWorkspace },
  ];
}

function tabItems(
  info: ContextMenuTargetInfo,
  state: AppContextMenuState,
  actions: AppContextMenuActions,
): ContextMenuItem[] {
  const tab = state.tabs.find((item) => item.id === info.tabId);
  if (!tab) return [];

  return [
    { kind: 'action', id: 'tab-close', label: '关闭标签页', icon: X, shortcut: 'Ctrl+W', onSelect: () => actions.onCloseTab(tab.id) },
    { kind: 'action', id: 'tab-close-others', label: '关闭其他标签页', icon: X, disabled: state.tabs.length <= 1, onSelect: () => actions.onCloseOtherTabs(tab.id) },
    { kind: 'action', id: 'tab-close-all', label: '关闭全部标签页', icon: X, disabled: state.tabs.length === 0, onSelect: actions.onCloseAllTabs },
    ...(tab.filePath
      ? [
          { kind: 'separator', id: 'tab-sep-path' },
          { kind: 'action', id: 'tab-reveal', label: '在文件管理器中定位', icon: FolderOpen, onSelect: () => actions.onRevealInSidebar(tab.filePath as string) },
          { kind: 'action', id: 'tab-copy-path', label: '复制完整路径', icon: Copy, onSelect: () => actions.onCopyText(tab.filePath as string) },
        ] satisfies ContextMenuItem[]
      : []),
  ];
}

export function buildAppContextMenuItems(
  info: ContextMenuTargetInfo,
  state: AppContextMenuState,
  actions: AppContextMenuActions,
): ContextMenuItem[] {
  switch (info.target) {
    case 'tree-file':
    case 'tree-dir':
      return fileItems(info, state, actions);

    case 'tree-blank':
      return [
        { kind: 'action', id: 'blank-new-file', label: '新建 Markdown 文件', icon: FilePlus, disabled: !state.sidebarRoot, onSelect: () => actions.onCreateFile(state.sidebarRoot) },
        { kind: 'action', id: 'blank-new-folder', label: '新建文件夹', icon: FolderPlus, disabled: !state.sidebarRoot, onSelect: () => actions.onCreateFolder(state.sidebarRoot) },
        { kind: 'separator', id: 'blank-sep-refresh' },
        { kind: 'action', id: 'blank-refresh', label: '刷新目录', icon: RefreshCw, disabled: !state.sidebarRoot, onSelect: actions.onRefreshWorkspace },
        { kind: 'action', id: 'blank-open-workspace', label: '打开工作目录...', icon: FolderOpen, onSelect: actions.onOpenWorkspace },
      ];

    case 'image-asset': {
      const assetPath = info.assetPath;
      const assetName = info.assetName ?? '';
      if (!assetPath) return [];
      const referenced = Boolean(info.assetReferenced);
      const markdownReference = buildMarkdownImageReference(
        assetPath,
        state.activeFilePath,
        state.sidebarRoot,
      );
      const workspaceRelative = relativeToBase(assetPath, state.sidebarRoot);
      return [
        {
          kind: 'action',
          id: 'asset-rename',
          label: '重命名图片...',
          icon: Pencil,
          onSelect: () => actions.onRenameImage(assetPath),
        },
        {
          kind: 'action',
          id: 'asset-delete',
          label: referenced ? '移到回收站（仍被引用）' : '移到回收站',
          icon: Trash2,
          danger: true,
          disabled: referenced,
          onSelect: () => actions.onDeleteImage(assetPath, assetName),
        },
        { kind: 'separator', id: 'asset-sep-copy' },
        ...(markdownReference
          ? [{ kind: 'action', id: 'asset-copy-reference', label: '复制 Markdown 引用', icon: Link2, onSelect: () => actions.onCopyText(markdownReference) } satisfies ContextMenuItem]
          : []),
        ...(workspaceRelative
          ? [{ kind: 'action', id: 'asset-copy-relative', label: '复制相对路径', icon: Copy, onSelect: () => actions.onCopyText(workspaceRelative) } satisfies ContextMenuItem]
          : []),
        { kind: 'action', id: 'asset-copy-path', label: '复制完整路径', icon: Copy, onSelect: () => actions.onCopyText(assetPath) },
      ];
    }

    case 'image-panel':
      return [
        { kind: 'action', id: 'image-panel-import', label: '导入图片到当前文档...', icon: ImagePlus, onSelect: actions.onImportImage },
        { kind: 'action', id: 'image-panel-refresh', label: '重新扫描图片资源', icon: RefreshCw, onSelect: actions.onRefreshImages },
        { kind: 'separator', id: 'image-panel-sep' },
        { kind: 'action', id: 'image-panel-refresh-tree', label: '刷新目录', icon: RefreshCw, disabled: !state.sidebarRoot, onSelect: actions.onRefreshWorkspace },
      ];

    case 'tab':
      return tabItems(info, state, actions);

    case 'tab-blank':
      return [
        { kind: 'action', id: 'tab-blank-new', label: '新建文档', icon: FilePlus, shortcut: 'Ctrl+N', onSelect: actions.onNewTab },
        { kind: 'action', id: 'tab-blank-close-all', label: '关闭全部标签页', icon: X, disabled: state.tabs.length === 0, onSelect: actions.onCloseAllTabs },
      ];

    case 'editor': {
      const items: ContextMenuItem[] = [];
      if (info.href) {
        items.push(
          { kind: 'action', id: 'editor-open-link', label: '打开链接', icon: Link2, shortcut: 'Ctrl+Click', onSelect: () => actions.onOpenLink(info.href as string) },
          { kind: 'action', id: 'editor-copy-link', label: '复制链接地址', icon: Copy, onSelect: () => actions.onCopyText(info.href as string) },
          { kind: 'separator', id: 'editor-sep-link' },
        );
      }
      return [
        ...items,
        ...editItems(actions, 'editor', { copyAs: true, hasSelection: Boolean(state.hasSelection) }),
        { kind: 'separator', id: 'editor-sep-find' },
        { kind: 'action', id: 'editor-find', label: '查找与替换', icon: Search, shortcut: 'Ctrl+F', onSelect: actions.onOpenFind },
        { kind: 'action', id: 'editor-insert-image', label: '插入图片...', icon: ImagePlus, onSelect: actions.onInsertImage },
        { kind: 'action', id: 'editor-insert-frontmatter', label: '插入 Front Matter', icon: FileText, onSelect: actions.onInsertFrontMatter },
        { kind: 'action', id: 'editor-insert-footnote', label: '插入脚注', icon: FileText, onSelect: actions.onInsertFootnote },
        { kind: 'separator', id: 'editor-sep-mode' },
        { kind: 'action', id: 'editor-mode-wysiwyg', label: '可视化编辑', icon: Eye, checked: state.mode === 'wysiwyg', onSelect: () => actions.onSwitchMode('wysiwyg') },
        { kind: 'action', id: 'editor-mode-source', label: 'Markdown 源码', icon: Code2, checked: state.mode === 'source', onSelect: () => actions.onSwitchMode('source') },
        { kind: 'action', id: 'editor-mode-split', label: '双栏分屏', icon: Columns2, checked: state.mode === 'split', onSelect: () => actions.onSwitchMode('split') },
        { kind: 'separator', id: 'editor-sep-save' },
        { kind: 'action', id: 'editor-save', label: '保存', icon: Save, shortcut: 'Ctrl+S', onSelect: actions.onSave },
        { kind: 'action', id: 'editor-save-as', label: '另存为...', icon: Copy, shortcut: 'Ctrl+Shift+S', onSelect: actions.onSaveAs },
        { kind: 'action', id: 'editor-export', label: '导出 (HTML / PDF)...', icon: Download, onSelect: actions.onExport },
      ];
    }

    case 'text-input':
      return editItems(actions, 'input');

    case 'global':
      return [
        { kind: 'heading', id: 'global-heading-file', label: '文件' },
        { kind: 'action', id: 'global-new', label: '新建文档', icon: FilePlus, shortcut: 'Ctrl+N', onSelect: actions.onNewTab },
        { kind: 'action', id: 'global-open', label: '打开文件...', icon: FolderOpen, shortcut: 'Ctrl+O', onSelect: actions.onOpenFileDialog },
        { kind: 'action', id: 'global-open-workspace', label: '打开工作目录...', icon: FolderOpen, onSelect: actions.onOpenWorkspace },
        { kind: 'separator', id: 'global-sep-save' },
        { kind: 'action', id: 'global-save', label: '保存', icon: Save, shortcut: 'Ctrl+S', onSelect: actions.onSave },
        { kind: 'action', id: 'global-save-as', label: '另存为...', icon: Copy, shortcut: 'Ctrl+Shift+S', onSelect: actions.onSaveAs },
        { kind: 'action', id: 'global-export', label: '导出 (HTML / PDF)...', icon: Download, onSelect: actions.onExport },
        { kind: 'separator', id: 'global-sep-view' },
        { kind: 'action', id: 'global-toggle-sidebar', label: '显示 / 隐藏文件侧边栏', icon: PanelLeft, shortcut: 'Ctrl+Shift+B', onSelect: actions.onToggleSidebar },
        { kind: 'action', id: 'global-toggle-outline', label: '显示 / 隐藏文档大纲', icon: PanelRight, shortcut: 'Ctrl+Shift+O', onSelect: actions.onToggleOutline },
        { kind: 'action', id: 'global-focus', label: '切换专注模式', icon: Maximize2, shortcut: 'Ctrl+Shift+F', onSelect: actions.onToggleFocusMode },
        { kind: 'separator', id: 'global-sep-help' },
        { kind: 'action', id: 'global-shortcuts', label: '快捷键与关于', icon: Keyboard, onSelect: actions.onShowShortcuts },
      ];
  }
}
