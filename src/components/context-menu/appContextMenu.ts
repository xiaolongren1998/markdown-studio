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
import { getTranslator, type TranslateFn } from '../../i18n';
import type { FileTreeNode } from '../../services/file-service/fileService';
import type { Language } from '../../types/settings';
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
  t: TranslateFn,
  actions: AppContextMenuActions,
  prefix: string,
  options?: { copyAs?: boolean; hasSelection?: boolean },
): ContextMenuItem[] {
  const copyAsItems: ContextMenuItem[] = options?.copyAs
    ? [
        { kind: 'separator', id: `${prefix}-sep-copy-as` },
        { kind: 'heading', id: `${prefix}-copy-as-heading`, label: t('menu.edit.copyAs') },
        {
          kind: 'action',
          id: `${prefix}-copy-as-html`,
          label: t('menu.edit.copyAsHtml'),
          icon: FileText,
          disabled: !options.hasSelection,
          onSelect: () => actions.onCopyAs('html'),
        },
        {
          kind: 'action',
          id: `${prefix}-copy-as-markdown`,
          label: t('menu.edit.copyAsMarkdown'),
          icon: Code2,
          disabled: !options.hasSelection,
          onSelect: () => actions.onCopyAs('markdown'),
        },
        {
          kind: 'action',
          id: `${prefix}-copy-as-plain`,
          label: t('menu.edit.copyAsPlain'),
          icon: Type,
          disabled: !options.hasSelection,
          onSelect: () => actions.onCopyAs('plain'),
        },
      ]
    : [];

  return [
    { kind: 'action', id: `${prefix}-undo`, label: t('menu.edit.undo'), icon: Undo2, shortcut: 'Ctrl+Z', onSelect: () => actions.onEditCommand('undo') },
    { kind: 'action', id: `${prefix}-redo`, label: t('menu.edit.redo'), icon: Redo2, shortcut: 'Ctrl+Y', onSelect: () => actions.onEditCommand('redo') },
    { kind: 'separator', id: `${prefix}-sep-edit` },
    { kind: 'action', id: `${prefix}-cut`, label: t('menu.edit.cut'), icon: Scissors, shortcut: 'Ctrl+X', onSelect: () => actions.onEditCommand('cut') },
    { kind: 'action', id: `${prefix}-copy`, label: t('menu.edit.copy'), icon: Copy, shortcut: 'Ctrl+C', onSelect: () => actions.onEditCommand('copy') },
    { kind: 'action', id: `${prefix}-paste`, label: t('menu.edit.paste'), icon: ClipboardPaste, shortcut: 'Ctrl+V', onSelect: () => actions.onEditCommand('paste') },
    { kind: 'action', id: `${prefix}-select-all`, label: t('menu.edit.selectAll'), icon: SquareCheck, shortcut: 'Ctrl+A', onSelect: () => actions.onEditCommand('selectAll') },
    ...copyAsItems,
  ];
}

function fileItems(
  t: TranslateFn,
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
      { kind: 'action', id: 'dir-new-file', label: t('contextMenu.newMarkdownFileHere'), icon: FilePlus, onSelect: () => actions.onCreateFile(node.path) },
      { kind: 'action', id: 'dir-new-folder', label: t('contextMenu.newFolderHere'), icon: FolderPlus, onSelect: () => actions.onCreateFolder(node.path) },
      { kind: 'separator', id: 'dir-sep-copy' },
      ...(relativeToRoot
        ? [{ kind: 'action', id: 'dir-copy-relative', label: t('contextMenu.copyRelativePath'), icon: Copy, onSelect: () => actions.onCopyText(relativeToRoot) } satisfies ContextMenuItem]
        : []),
      { kind: 'action', id: 'dir-copy-path', label: t('contextMenu.copyFullPath'), icon: Copy, onSelect: () => actions.onCopyText(node.path) },
      { kind: 'separator', id: 'dir-sep-manage' },
      { kind: 'action', id: 'dir-rename', label: t('contextMenu.rename'), icon: Pencil, onSelect: () => actions.onRenameEntry(node) },
      { kind: 'action', id: 'dir-delete', label: t('contextMenu.moveToTrash'), icon: Trash2, danger: true, onSelect: () => actions.onDeleteEntry(node) },
      { kind: 'separator', id: 'dir-sep-refresh' },
      { kind: 'action', id: 'dir-refresh', label: t('contextMenu.refreshDir'), icon: RefreshCw, onSelect: actions.onRefreshWorkspace },
    ];
  }

  return [
    { kind: 'action', id: 'file-open', label: t('contextMenu.open'), icon: FileText, onSelect: () => actions.onOpenFile(node.path) },
    { kind: 'separator', id: 'file-sep-copy' },
    ...(markdownLink
      ? [{ kind: 'action', id: 'file-copy-link', label: t('contextMenu.copyMarkdownLink'), icon: Link2, onSelect: () => actions.onCopyText(markdownLink) } satisfies ContextMenuItem]
      : []),
    ...(relativeToRoot
      ? [{ kind: 'action', id: 'file-copy-relative', label: t('contextMenu.copyRelativePath'), icon: Copy, onSelect: () => actions.onCopyText(relativeToRoot) } satisfies ContextMenuItem]
      : []),
    { kind: 'action', id: 'file-copy-path', label: t('contextMenu.copyFullPath'), icon: Copy, onSelect: () => actions.onCopyText(node.path) },
    { kind: 'separator', id: 'file-sep-manage' },
    { kind: 'action', id: 'file-rename', label: t('contextMenu.rename'), icon: Pencil, onSelect: () => actions.onRenameEntry(node) },
    { kind: 'action', id: 'file-delete', label: t('contextMenu.moveToTrash'), icon: Trash2, danger: true, onSelect: () => actions.onDeleteEntry(node) },
    { kind: 'separator', id: 'file-sep-refresh' },
    { kind: 'action', id: 'file-refresh', label: t('contextMenu.refreshDir'), icon: RefreshCw, onSelect: actions.onRefreshWorkspace },
  ];
}

function tabItems(
  t: TranslateFn,
  info: ContextMenuTargetInfo,
  state: AppContextMenuState,
  actions: AppContextMenuActions,
): ContextMenuItem[] {
  const tab = state.tabs.find((item) => item.id === info.tabId);
  if (!tab) return [];

  return [
    { kind: 'action', id: 'tab-close', label: t('contextMenu.closeTab'), icon: X, shortcut: 'Ctrl+W', onSelect: () => actions.onCloseTab(tab.id) },
    { kind: 'action', id: 'tab-close-others', label: t('contextMenu.closeOtherTabs'), icon: X, disabled: state.tabs.length <= 1, onSelect: () => actions.onCloseOtherTabs(tab.id) },
    { kind: 'action', id: 'tab-close-all', label: t('contextMenu.closeAllTabs'), icon: X, disabled: state.tabs.length === 0, onSelect: actions.onCloseAllTabs },
    ...(tab.filePath
      ? [
          { kind: 'separator', id: 'tab-sep-path' },
          { kind: 'action', id: 'tab-reveal', label: t('contextMenu.revealInFileManager'), icon: FolderOpen, onSelect: () => actions.onRevealInSidebar(tab.filePath as string) },
          { kind: 'action', id: 'tab-copy-path', label: t('contextMenu.copyFullPath'), icon: Copy, onSelect: () => actions.onCopyText(tab.filePath as string) },
        ] satisfies ContextMenuItem[]
      : []),
  ];
}

export function buildAppContextMenuItems(
  info: ContextMenuTargetInfo,
  state: AppContextMenuState,
  actions: AppContextMenuActions,
  language: Language = 'zh-CN',
): ContextMenuItem[] {
  const t = getTranslator(language);
  switch (info.target) {
    case 'tree-file':
    case 'tree-dir':
      return fileItems(t, info, state, actions);

    case 'tree-blank':
      return [
        { kind: 'action', id: 'blank-new-file', label: t('contextMenu.newMarkdownFile'), icon: FilePlus, disabled: !state.sidebarRoot, onSelect: () => actions.onCreateFile(state.sidebarRoot) },
        { kind: 'action', id: 'blank-new-folder', label: t('contextMenu.newFolder'), icon: FolderPlus, disabled: !state.sidebarRoot, onSelect: () => actions.onCreateFolder(state.sidebarRoot) },
        { kind: 'separator', id: 'blank-sep-refresh' },
        { kind: 'action', id: 'blank-refresh', label: t('contextMenu.refreshDir'), icon: RefreshCw, disabled: !state.sidebarRoot, onSelect: actions.onRefreshWorkspace },
        { kind: 'action', id: 'blank-open-workspace', label: t('menu.file.openWorkspace'), icon: FolderOpen, onSelect: actions.onOpenWorkspace },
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
          label: t('contextMenu.renameImage'),
          icon: Pencil,
          onSelect: () => actions.onRenameImage(assetPath),
        },
        {
          kind: 'action',
          id: 'asset-delete',
          label: referenced ? t('contextMenu.moveToTrashReferenced') : t('contextMenu.moveToTrash'),
          icon: Trash2,
          danger: true,
          disabled: referenced,
          onSelect: () => actions.onDeleteImage(assetPath, assetName),
        },
        { kind: 'separator', id: 'asset-sep-copy' },
        ...(markdownReference
          ? [{ kind: 'action', id: 'asset-copy-reference', label: t('contextMenu.copyMarkdownReference'), icon: Link2, onSelect: () => actions.onCopyText(markdownReference) } satisfies ContextMenuItem]
          : []),
        ...(workspaceRelative
          ? [{ kind: 'action', id: 'asset-copy-relative', label: t('contextMenu.copyRelativePath'), icon: Copy, onSelect: () => actions.onCopyText(workspaceRelative) } satisfies ContextMenuItem]
          : []),
        { kind: 'action', id: 'asset-copy-path', label: t('contextMenu.copyFullPath'), icon: Copy, onSelect: () => actions.onCopyText(assetPath) },
      ];
    }

    case 'image-panel':
      return [
        { kind: 'action', id: 'image-panel-import', label: t('contextMenu.importImage'), icon: ImagePlus, onSelect: actions.onImportImage },
        { kind: 'action', id: 'image-panel-refresh', label: t('contextMenu.rescanImages'), icon: RefreshCw, onSelect: actions.onRefreshImages },
        { kind: 'separator', id: 'image-panel-sep' },
        { kind: 'action', id: 'image-panel-refresh-tree', label: t('contextMenu.refreshDir'), icon: RefreshCw, disabled: !state.sidebarRoot, onSelect: actions.onRefreshWorkspace },
      ];

    case 'tab':
      return tabItems(t, info, state, actions);

    case 'tab-blank':
      return [
        { kind: 'action', id: 'tab-blank-new', label: t('menu.file.new'), icon: FilePlus, shortcut: 'Ctrl+N', onSelect: actions.onNewTab },
        { kind: 'action', id: 'tab-blank-close-all', label: t('contextMenu.closeAllTabs'), icon: X, disabled: state.tabs.length === 0, onSelect: actions.onCloseAllTabs },
      ];

    case 'editor': {
      const items: ContextMenuItem[] = [];
      if (info.href) {
        items.push(
          { kind: 'action', id: 'editor-open-link', label: t('contextMenu.openLink'), icon: Link2, shortcut: 'Ctrl+Click', onSelect: () => actions.onOpenLink(info.href as string) },
          { kind: 'action', id: 'editor-copy-link', label: t('contextMenu.copyLinkAddress'), icon: Copy, onSelect: () => actions.onCopyText(info.href as string) },
          { kind: 'separator', id: 'editor-sep-link' },
        );
      }
      return [
        ...items,
        ...editItems(t, actions, 'editor', { copyAs: true, hasSelection: Boolean(state.hasSelection) }),
        { kind: 'separator', id: 'editor-sep-find' },
        { kind: 'action', id: 'editor-find', label: t('menu.edit.find'), icon: Search, shortcut: 'Ctrl+F', onSelect: actions.onOpenFind },
        { kind: 'action', id: 'editor-insert-image', label: t('menu.edit.insertImage'), icon: ImagePlus, onSelect: actions.onInsertImage },
        { kind: 'action', id: 'editor-insert-frontmatter', label: t('menu.edit.insertFrontMatter'), icon: FileText, onSelect: actions.onInsertFrontMatter },
        { kind: 'action', id: 'editor-insert-footnote', label: t('menu.edit.insertFootnote'), icon: FileText, onSelect: actions.onInsertFootnote },
        { kind: 'separator', id: 'editor-sep-mode' },
        { kind: 'action', id: 'editor-mode-wysiwyg', label: t('menu.view.modeWysiwyg'), icon: Eye, checked: state.mode === 'wysiwyg', onSelect: () => actions.onSwitchMode('wysiwyg') },
        { kind: 'action', id: 'editor-mode-source', label: t('menu.view.modeSource'), icon: Code2, checked: state.mode === 'source', onSelect: () => actions.onSwitchMode('source') },
        { kind: 'action', id: 'editor-mode-split', label: t('contextMenu.modeSplit'), icon: Columns2, checked: state.mode === 'split', onSelect: () => actions.onSwitchMode('split') },
        { kind: 'separator', id: 'editor-sep-save' },
        { kind: 'action', id: 'editor-save', label: t('menu.file.save'), icon: Save, shortcut: 'Ctrl+S', onSelect: actions.onSave },
        { kind: 'action', id: 'editor-save-as', label: t('menu.file.saveAs'), icon: Copy, shortcut: 'Ctrl+Shift+S', onSelect: actions.onSaveAs },
        { kind: 'action', id: 'editor-export', label: t('menu.file.export'), icon: Download, onSelect: actions.onExport },
      ];
    }

    case 'text-input':
      return editItems(t, actions, 'input');

    case 'global':
      return [
        { kind: 'heading', id: 'global-heading-file', label: t('commandCategory.file') },
        { kind: 'action', id: 'global-new', label: t('menu.file.new'), icon: FilePlus, shortcut: 'Ctrl+N', onSelect: actions.onNewTab },
        { kind: 'action', id: 'global-open', label: t('menu.file.open'), icon: FolderOpen, shortcut: 'Ctrl+O', onSelect: actions.onOpenFileDialog },
        { kind: 'action', id: 'global-open-workspace', label: t('menu.file.openWorkspace'), icon: FolderOpen, onSelect: actions.onOpenWorkspace },
        { kind: 'separator', id: 'global-sep-save' },
        { kind: 'action', id: 'global-save', label: t('menu.file.save'), icon: Save, shortcut: 'Ctrl+S', onSelect: actions.onSave },
        { kind: 'action', id: 'global-save-as', label: t('menu.file.saveAs'), icon: Copy, shortcut: 'Ctrl+Shift+S', onSelect: actions.onSaveAs },
        { kind: 'action', id: 'global-export', label: t('menu.file.export'), icon: Download, onSelect: actions.onExport },
        { kind: 'separator', id: 'global-sep-view' },
        { kind: 'action', id: 'global-toggle-sidebar', label: t('contextMenu.toggleSidebar'), icon: PanelLeft, shortcut: 'Ctrl+Shift+B', onSelect: actions.onToggleSidebar },
        { kind: 'action', id: 'global-toggle-outline', label: t('contextMenu.toggleOutline'), icon: PanelRight, shortcut: 'Ctrl+Shift+O', onSelect: actions.onToggleOutline },
        { kind: 'action', id: 'global-focus', label: t('contextMenu.toggleFocus'), icon: Maximize2, shortcut: 'Ctrl+Shift+F', onSelect: actions.onToggleFocusMode },
        { kind: 'separator', id: 'global-sep-help' },
        { kind: 'action', id: 'global-shortcuts', label: t('menu.help.shortcuts'), icon: Keyboard, onSelect: actions.onShowShortcuts },
      ];
  }
}
