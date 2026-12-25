import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ChevronDown,
  ChevronRight,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  XCircle,
  FolderPlus,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { WorkspaceImageAssetsPanel, type WorkspaceImageAssetsPanelHandle } from './WorkspaceImageAssetsPanel';
import type {
  FileTreeNode,
  WorkspaceContentMatch,
  WorkspaceContentSearchResult,
} from '../../services/file-service/fileService';
import type { WorkspaceMarkdownUpdate } from '../../services/image-service/imageService';
import { getFileTreeAncestorDirectories, getFileTreeNameMatch, searchFileTree } from '../../features/workspace/fileTreeSearch';
import { InlineEditInput } from '../common/InlineEditInput';

const INLINE_EDIT_PATH = '__markdown_studio_inline_edit__';

type InlineEditState =
  | { kind: 'rename'; node: FileTreeNode; parentDir: string }
  | { kind: 'new-file'; parentDir: string }
  | { kind: 'new-folder'; parentDir: string };

export interface SidebarPanelHandle {
  startCreateFile: (parentDir: string) => void;
  startCreateFolder: (parentDir: string) => void;
  startRename: (node: FileTreeNode) => void;
  startImageRename: (path: string) => void;
  deleteImageAsset: (path: string, fileName: string) => void;
  importImageAsset: () => void;
  refreshImageAssets: () => void;
}

interface SidebarPanelProps {
  width: number;
  workspacePath: string;
  tree: FileTreeNode[];
  activeFilePath: string | null;
  activeMarkdown: string;
  openDocuments: Array<{ path: string; dirty: boolean; externalModified: boolean }>;
  onWorkspaceDocumentsUpdated: (updates: WorkspaceMarkdownUpdate[]) => Promise<void>;
  onOpenWorkspace: () => void;
  onRefreshWorkspace: () => Promise<boolean>;
  onSelectFile: (filePath: string) => void;
  onSelectSearchResult: (result: WorkspaceContentMatch, query: string) => void;
  onSearchWorkspaceContent: (query: string) => Promise<WorkspaceContentSearchResult>;
  onCommitCreateFile: (parentDir: string, name: string) => Promise<void>;
  onCommitCreateFolder: (parentDir: string, name: string) => Promise<void>;
  onCommitRenameEntry: (node: FileTreeNode, nextName: string) => Promise<void>;
  onMoveEntry: (node: FileTreeNode, targetDir: string) => Promise<void>;
  onDeleteEntry: (node: FileTreeNode) => void;
  onClose: () => void;
}

function getWorkspaceLabel(workspacePath: string): string {
  if (!workspacePath) return '未选择工作目录';
  const parts = workspacePath.split(/[/\\\\]/).filter(Boolean);
  return parts[parts.length - 1] || workspacePath;
}

function parentDirOf(path: string): string {
  const index = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return index > 0 ? path.slice(0, index) : '';
}

function isSameOrDescendantPath(candidatePath: string, rootPath: string): boolean {
  const candidate = candidatePath.replace(/[\\/]+$/, '').toLowerCase();
  const root = rootPath.replace(/[\\/]+$/, '').toLowerCase();
  return candidate === root || candidate.startsWith(`${root}/`) || candidate.startsWith(`${root}\\`);
}

function canDropIntoDirectory(node: FileTreeNode, targetDir: string): boolean {
  if (parentDirOf(node.path) === targetDir) return false;
  if (isSameOrDescendantPath(targetDir, node.path)) return false;
  return true;
}

function insertPendingTreeNode(nodes: FileTreeNode[], parentDir: string, pending: FileTreeNode): FileTreeNode[] {
  return nodes.map((node) => {
    if (node.path === parentDir && node.isDir) {
      return { ...node, children: [...(node.children ?? []), pending] };
    }
    if (!node.isDir || !node.children?.length) return node;
    return { ...node, children: insertPendingTreeNode(node.children, parentDir, pending) };
  });
}

export const SidebarPanel = forwardRef<SidebarPanelHandle, SidebarPanelProps>(function SidebarPanel({
  width,
  workspacePath,
  tree,
  activeFilePath,
  activeMarkdown,
  openDocuments,
  onWorkspaceDocumentsUpdated,
  onOpenWorkspace,
  onRefreshWorkspace,
  onSelectFile,
  onSelectSearchResult,
  onSearchWorkspaceContent,
  onCommitCreateFile,
  onCommitCreateFolder,
  onCommitRenameEntry,
  onMoveEntry,
  onDeleteEntry,
  onClose,
}, ref) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'name' | 'content' | 'images'>('name');
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [contentSearchResult, setContentSearchResult] = useState<WorkspaceContentSearchResult | null>(null);
  const [contentSearchLoading, setContentSearchLoading] = useState(false);
  const [contentSearchError, setContentSearchError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refreshSequenceRef = useRef(0);
  const refreshTimerRef = useRef<number | null>(null);
  const searchRequestRef = useRef(0);
  const nameSearchInputRef = useRef<HTMLInputElement | null>(null);
  const imagePanelRef = useRef<WorkspaceImageAssetsPanelHandle | null>(null);

  // Opening a document from another directory invalidates content/image
  // results. Fall back to the file-name view so stale results from the old
  // root are never shown as if they belonged to the new one.
  const previousRootRef = useRef(workspacePath);
  useEffect(() => {
    if (previousRootRef.current === workspacePath) return;
    previousRootRef.current = workspacePath;
    setSearchMode('name');
    setSearchQuery('');
    setContentSearchResult(null);
    setContentSearchError(null);
    setExpandedDirs({});
    setInlineEdit(null);
  }, [workspacePath]);

  const fileTreeSearch = useMemo(
    () => searchFileTree(tree, searchMode === 'name' ? searchQuery : ''),
    [tree, searchMode, searchQuery],
  );
  const filteredTree = fileTreeSearch.nodes;
  const [inlineEdit, setInlineEdit] = useState<InlineEditState | null>(null);
  const [inlineValue, setInlineValue] = useState('');
  const inlineSubmittingRef = useRef(false);
  const [draggingNode, setDraggingNode] = useState<FileTreeNode | null>(null);
  const [dropTargetPath, setDropTargetPath] = useState<string | null>(null);
  const dragCandidateRef = useRef<{
    node: FileTreeNode;
    startX: number;
    startY: number;
    pointerId: number;
  } | null>(null);
  const draggingNodeRef = useRef<FileTreeNode | null>(null);
  const dropTargetRef = useRef<{ rowPath: string; directory: string } | null>(null);
  const suppressClickRef = useRef(false);

  const clearSearch = () => {
    setSearchQuery('');
    nameSearchInputRef.current?.focus();
  };

  const beginInlineEdit = (state: InlineEditState, value: string, parentDir: string) => {
    setSearchMode('name');
    setSearchQuery('');
    if (parentDir) setExpandedDirs((previous) => ({ ...previous, [parentDir]: true }));
    inlineSubmittingRef.current = false;
    setInlineEdit(state);
    setInlineValue(value);
  };

  const startCreateFile = (parentDir: string) => {
    if (!parentDir) return;
    beginInlineEdit({ kind: 'new-file', parentDir }, 'untitled.md', parentDir);
  };

  const startCreateFolder = (parentDir: string) => {
    if (!parentDir) return;
    beginInlineEdit({ kind: 'new-folder', parentDir }, '', parentDir);
  };

  const startRename = (node: FileTreeNode) => {
    const parentDir = parentDirOf(node.path);
    beginInlineEdit({ kind: 'rename', node, parentDir }, node.name, parentDir);
  };

  useImperativeHandle(ref, () => ({
    startCreateFile,
    startCreateFolder,
    startRename,
    startImageRename: (path) => imagePanelRef.current?.startRename(path),
    deleteImageAsset: (path, fileName) => {
      void imagePanelRef.current?.deleteAsset(path, fileName);
    },
    importImageAsset: () => {
      void imagePanelRef.current?.importImage();
    },
    refreshImageAssets: () => {
      void imagePanelRef.current?.refresh();
    },
  }));

  const cancelInlineEdit = () => {
    inlineSubmittingRef.current = true;
    setInlineEdit(null);
  };

  const commitInlineEdit = async (rawValue: string) => {
    const current = inlineEdit;
    if (!current || inlineSubmittingRef.current) return;
    inlineSubmittingRef.current = true;
    setInlineEdit(null);
    const name = rawValue.trim();
    if (!name) return;
    if (current.kind === 'rename') {
      if (name === current.node.name) return;
      await onCommitRenameEntry(current.node, name);
    } else if (current.kind === 'new-file') {
      await onCommitCreateFile(current.parentDir, name);
    } else {
      await onCommitCreateFolder(current.parentDir, name);
    }
  };

  const displayedTree = useMemo(() => {
    if (!inlineEdit || inlineEdit.kind === 'rename') return filteredTree;
    const pending: FileTreeNode = inlineEdit.kind === 'new-file'
      ? { name: '', path: INLINE_EDIT_PATH, isDir: false }
      : { name: '', path: INLINE_EDIT_PATH, isDir: true, children: [] };
    if (!inlineEdit.parentDir || inlineEdit.parentDir === workspacePath) {
      return [...filteredTree, pending];
    }
    return insertPendingTreeNode(filteredTree, inlineEdit.parentDir, pending);
  }, [filteredTree, inlineEdit, workspacePath]);

  useEffect(() => () => {
    if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
  }, []);

  const handleRefresh = () => {
    const sequence = ++refreshSequenceRef.current;
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
    setRefreshing(true);
    const startedAt = Date.now();
    void onRefreshWorkspace()
      .catch(() => undefined)
      .then(() => {
        if (refreshSequenceRef.current !== sequence) return;
        // Keep the spin visible briefly so a fast refresh still reads as an action.
        const remaining = Math.max(0, 350 - (Date.now() - startedAt));
        refreshTimerRef.current = window.setTimeout(() => {
          refreshTimerRef.current = null;
          if (refreshSequenceRef.current === sequence) setRefreshing(false);
        }, remaining);
      });
  };

  useEffect(() => {
    const requestId = ++searchRequestRef.current;
    const query = searchQuery.trim();

    if (searchMode !== 'content' || !query || !workspacePath) {
      setContentSearchResult(null);
      setContentSearchLoading(false);
      setContentSearchError(null);
      return;
    }

    setContentSearchLoading(true);
    setContentSearchError(null);
    const timer = window.setTimeout(() => {
      void onSearchWorkspaceContent(query)
        .then((result) => {
          if (searchRequestRef.current === requestId) {
            setContentSearchResult(result);
          }
        })
        .catch((error: unknown) => {
          if (searchRequestRef.current === requestId) {
            setContentSearchResult(null);
            setContentSearchError(error instanceof Error ? error.message : '工作空间内容搜索失败');
          }
        })
        .finally(() => {
          if (searchRequestRef.current === requestId) {
            setContentSearchLoading(false);
          }
        });
    }, 250);

    return () => {
      window.clearTimeout(timer);
      if (searchRequestRef.current === requestId) {
        searchRequestRef.current += 1;
      }
    };
  }, [onSearchWorkspaceContent, searchMode, searchQuery, workspacePath]);

  useEffect(() => {
    if (!activeFilePath) return;
    const ancestors = getFileTreeAncestorDirectories(tree, activeFilePath);
    if (ancestors.length === 0) return;

    setExpandedDirs((previous) => {
      let changed = false;
      const next = { ...previous };
      for (const path of ancestors) {
        if (!next[path]) {
          next[path] = true;
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }, [activeFilePath, tree]);

  const toggleDir = (dirPath: string) => {
    setExpandedDirs((prev) => ({
      ...prev,
      [dirPath]: !(prev[dirPath] ?? false),
    }));
  };

  // Pointer events are used instead of HTML5 drag & drop because Tauri's
  // Windows WebView2 native drag-drop handler hijacks internal dragover and
  // forces the forbidden cursor regardless of preventDefault().
  const finishPointerDrag = useCallback(() => {
    dragCandidateRef.current = null;
    draggingNodeRef.current = null;
    dropTargetRef.current = null;
    setDraggingNode(null);
    setDropTargetPath(null);
    document.body.classList.remove('tree-dragging-active');
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);
  }, []);

  useEffect(() => {
    const resolveDropTarget = (clientX: number, clientY: number) => {
      const dragged = draggingNodeRef.current;
      if (!dragged) return null;
      const element = document.elementFromPoint(clientX, clientY);
      if (element?.closest('[data-root-drop="true"]')) {
        return canDropIntoDirectory(dragged, workspacePath)
          ? { rowPath: workspacePath, directory: workspacePath }
          : null;
      }
      const row = element?.closest('.tree-row[data-node-path]') as HTMLElement | null;
      if (!row) return null;
      const rowPath = row.getAttribute('data-node-path') ?? '';
      if (!rowPath) return null;
      const isDir = row.getAttribute('data-node-is-dir') === 'true';
      const directory = isDir ? rowPath : parentDirOf(rowPath);
      return canDropIntoDirectory(dragged, directory) ? { rowPath, directory } : null;
    };

    const onPointerMove = (event: PointerEvent) => {
      const candidate = dragCandidateRef.current;
      if (!candidate || event.pointerId !== candidate.pointerId) return;
      if (!draggingNodeRef.current) {
        const distance = Math.hypot(event.clientX - candidate.startX, event.clientY - candidate.startY);
        if (distance < 5) return;
        draggingNodeRef.current = candidate.node;
        suppressClickRef.current = true;
        setDraggingNode(candidate.node);
        document.body.classList.add('tree-dragging-active');
      }
      event.preventDefault();
      const target = resolveDropTarget(event.clientX, event.clientY);
      const nextRowPath = target?.rowPath ?? null;
      dropTargetRef.current = target;
      setDropTargetPath((previous) => (previous === nextRowPath ? previous : nextRowPath));
    };

    const onPointerUp = (event: PointerEvent) => {
      const candidate = dragCandidateRef.current;
      if (!candidate || event.pointerId !== candidate.pointerId) return;
      const node = draggingNodeRef.current;
      const target = dropTargetRef.current;
      finishPointerDrag();
      if (node && target) void onMoveEntry(node, target.directory);
    };

    const onPointerCancel = () => {
      if (dragCandidateRef.current) finishPointerDrag();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('blur', onPointerCancel);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('blur', onPointerCancel);
      document.body.classList.remove('tree-dragging-active');
    };
  }, [finishPointerDrag, onMoveEntry, workspacePath]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>, node: FileTreeNode) => {
    if (inlineEdit !== null || event.button !== 0) return;
    if ((event.target as HTMLElement).closest('button, input')) return;
    dragCandidateRef.current = {
      node,
      startX: event.clientX,
      startY: event.clientY,
      pointerId: event.pointerId,
    };
  };

  const renderNode = (node: FileTreeNode, depth: number) => {
    const nameMatch = searchMode === 'name'
      ? getFileTreeNameMatch(node.name, searchQuery)
      : null;
    const isExpanded = searchQuery.trim().length > 0 || (expandedDirs[node.path] ?? false);
    const isActive = !node.isDir && activeFilePath === node.path;
    const isInlineEditing = inlineEdit !== null && (
      inlineEdit.kind === 'rename'
        ? inlineEdit.node.path === node.path
        : node.path === INLINE_EDIT_PATH
    );
    const isDragging = draggingNode?.path === node.path;
    const isDropTarget = dropTargetPath === node.path;

    return (
      <div key={node.path}>
        <div
          className={`tree-row ${isActive ? 'active' : ''} ${isDragging ? 'dragging' : ''} ${isDropTarget ? 'drop-target' : ''}`}
          style={{ paddingLeft: `${depth * 14 + 8}px` }}
          title={isInlineEditing ? undefined : node.path}
          data-context-menu={isInlineEditing ? undefined : (node.isDir ? 'tree-dir' : 'tree-file')}
          data-node-path={isInlineEditing ? undefined : node.path}
          data-node-name={isInlineEditing ? undefined : node.name}
          data-node-is-dir={isInlineEditing ? undefined : (node.isDir ? 'true' : 'false')}
          onPointerDown={(event) => handlePointerDown(event, node)}
          onClick={() => {
            if (isInlineEditing || suppressClickRef.current) return;
            if (node.isDir) {
              toggleDir(node.path);
            } else {
              onSelectFile(node.path);
            }
          }}
        >
          <span className="tree-chevron">
            {node.isDir ? (
              isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />
            ) : null}
          </span>
          <span className="tree-icon">
            {node.isDir ? <Folder size={14} /> : <FileText size={14} />}
          </span>
          {isInlineEditing && inlineEdit ? (
            <InlineEditInput
              value={inlineValue}
              selectBaseName={inlineEdit.kind === 'new-file' || (inlineEdit.kind === 'rename' && !inlineEdit.node.isDir)}
              ariaLabel={inlineEdit.kind === 'rename' ? '重命名' : '新建名称'}
              onCommit={(next) => void commitInlineEdit(next)}
              onCancel={cancelInlineEdit}
            />
          ) : (
            <span className="tree-name">
              {nameMatch ? (
                <>
                  {nameMatch.before}<mark className="tree-name-match">{nameMatch.match}</mark>{nameMatch.after}
                </>
              ) : node.name}
            </span>
          )}
          {!isInlineEditing && (
            <span className="tree-actions" onClick={(e) => e.stopPropagation()}>
              {node.isDir && (
                <>
                  <button
                    type="button"
                    title="在此新建 Markdown 文件"
                    onClick={() => startCreateFile(node.path)}
                  >
                    <FilePlus size={15} />
                  </button>
                  <button
                    type="button"
                    title="在此新建文件夹"
                    onClick={() => startCreateFolder(node.path)}
                  >
                    <FolderPlus size={15} />
                  </button>
                </>
              )}
              <button
                type="button"
                title="重命名"
                onClick={() => startRename(node)}
              >
                <Pencil size={15} />
              </button>
              <button
                type="button"
                title="移到回收站"
                onClick={() => onDeleteEntry(node)}
              >
                <Trash2 size={15} />
              </button>
            </span>
          )}
        </div>
        {node.isDir &&
          isExpanded &&
          node.children?.map((child) => renderNode(child, depth + 1))}
      </div>
    );
  };

  const renderContentSearchResults = () => {
    if (!searchQuery.trim()) {
      return <div className="empty-panel-hint"><p>输入关键词搜索工作目录中的 Markdown 正文。</p></div>;
    }
    if (contentSearchLoading) {
      return <div className="empty-panel-hint" role="status"><p>正在搜索工作空间…</p></div>;
    }
    if (contentSearchError) {
      return <div className="empty-panel-hint" role="alert"><p>{contentSearchError}</p></div>;
    }
    if (!contentSearchResult) return null;

    const { matches, truncated, skippedLargeFiles, unreadableFiles } = contentSearchResult;
    return (
      <div className="workspace-search-results" aria-label="工作空间内容搜索结果">
        <div className="workspace-search-summary" role="status">
          {matches.length > 0 ? `找到 ${matches.length} 条匹配行` : '未找到匹配内容'}
          {truncated ? '（结果已达到上限，显示部分结果）' : ''}
        </div>
        {matches.map((match, index) => (
          <button
            type="button"
            className="workspace-search-result"
            key={`${match.filePath}:${match.lineNumber}:${index}`}
            title={match.filePath}
            onClick={() => onSelectSearchResult(match, searchQuery.trim())}
          >
            <span className="workspace-search-result-title">
              <FileText size={12} />
              <span>{match.fileName}</span>
              <span className="workspace-search-result-line">第 {match.lineNumber} 行</span>
            </span>
            <span className="workspace-search-result-preview">{match.linePreview || '（空白行）'}</span>
          </button>
        ))}
        {(skippedLargeFiles > 0 || unreadableFiles > 0) && (
          <div className="workspace-search-notice">
            {skippedLargeFiles > 0 ? `已跳过 ${skippedLargeFiles} 个超过 5 MB 的文件。 ` : ''}
            {unreadableFiles > 0 ? `有 ${unreadableFiles} 个文件无法读取。` : ''}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="side-panel left-panel" style={{ width }} aria-label="文件管理器">
      <div className="panel-header">
        <span className="panel-title">文件管理器</span>
        <div className="panel-header-actions">
          {workspacePath && (
            <>
              <button
                type="button"
                className="panel-close-btn"
                onClick={() => startCreateFile(workspacePath)}
                title="新建文件"
              >
                <FilePlus size={15} />
              </button>
              <button
                type="button"
                className="panel-close-btn"
                onClick={() => startCreateFolder(workspacePath)}
                title="新建文件夹"
              >
                <FolderPlus size={15} />
              </button>
              <button
                type="button"
                className="panel-close-btn"
                onClick={handleRefresh}
                data-refreshing={refreshing ? 'true' : undefined}
                aria-busy={refreshing}
                title={refreshing ? '正在刷新目录…' : '刷新目录'}
              >
                <RefreshCw size={15} />
              </button>
            </>
          )}
          <button type="button" className="panel-close-btn" onClick={onClose} title="隐藏侧边栏">
            <X size={15} />
          </button>
        </div>
      </div>

      {workspacePath ? (
        <div className="sidebar-workspace-bar">
          <button
            type="button"
            className="workspace-name-btn"
            onClick={onOpenWorkspace}
            title={`当前工作目录：${workspacePath}（点击切换）`}
          >
            <FolderOpen size={15} />
            <span>{getWorkspaceLabel(workspacePath)}</span>
          </button>
          <div className="sidebar-search-modes" role="group" aria-label="文件管理器视图">
            <button
              type="button"
              className={searchMode === 'name' ? 'active' : ''}
              aria-pressed={searchMode === 'name'}
              onClick={() => setSearchMode('name')}
            >
              文件名
            </button>
            <button
              type="button"
              className={searchMode === 'content' ? 'active' : ''}
              aria-pressed={searchMode === 'content'}
              onClick={() => setSearchMode('content')}
            >
              正文
            </button>
            <button
              type="button"
              className={searchMode === 'images' ? 'active' : ''}
              aria-pressed={searchMode === 'images'}
              onClick={() => setSearchMode('images')}
            >
              图片
            </button>
          </div>
          {searchMode !== 'images' && <div className="sidebar-search-box">
            <Search size={14} />
            <input
              type="text"
              ref={searchMode === 'name' ? nameSearchInputRef : undefined}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && searchQuery) {
                  event.preventDefault();
                  clearSearch();
                }
              }}
              placeholder={searchMode === 'name' ? '搜索文件名...' : '搜索文档内容...'}
              aria-label={searchMode === 'name' ? '搜索文件名' : '搜索文档内容'}
            />
            {searchQuery && (
              <button
                type="button"
                className="sidebar-search-clear"
                title="清空搜索 (Esc)"
                aria-label="清空搜索"
                onClick={clearSearch}
              >
                <XCircle size={14} />
              </button>
            )}
          </div>}
        </div>
      ) : null}

      <div className="panel-body" data-context-menu={searchMode === 'name' ? 'tree-blank' : undefined}>
        {!workspacePath ? (
          <div className="empty-panel-hint">
            <Folder size={20} strokeWidth={1.5} />
            <p>选择一个本地工作目录以浏览、创建和管理 Markdown 文档。</p>
            <button type="button" className="secondary-btn" onClick={onOpenWorkspace}>
              打开文件夹
            </button>
          </div>
        ) : searchMode === 'images' ? (
          <WorkspaceImageAssetsPanel
            ref={imagePanelRef}
            workspacePath={workspacePath}
            activeMarkdown={activeMarkdown}
            activeDocumentPath={activeFilePath}
            openDocuments={openDocuments}
            onDocumentsUpdated={onWorkspaceDocumentsUpdated}
          />
        ) : searchMode === 'content' ? (
          renderContentSearchResults()
        ) : displayedTree.length === 0 ? (
          <div className="empty-panel-hint">
            <p>{searchQuery ? '未找到匹配的文件' : '当前目录暂无 Markdown 文档'}</p>
          </div>
        ) : (
          <>
            {searchQuery.trim() && (
              <div className="file-tree-search-summary" role="status">
                找到 {fileTreeSearch.matchingFiles} 个文件
                {fileTreeSearch.matchingDirectories > 0
                  ? `、${fileTreeSearch.matchingDirectories} 个同名文件夹`
                  : ''}
              </div>
            )}
            <div className="file-tree">
              {draggingNode && canDropIntoDirectory(draggingNode, workspacePath) && (
                <div
                  className={`file-tree-root-drop ${dropTargetPath === workspacePath ? 'drop-target' : ''}`}
                  data-root-drop="true"
                >
                  移到工作目录根目录
                </div>
              )}
              {displayedTree.map((node) => renderNode(node, 0))}
            </div>
          </>
        )}
      </div>
    </aside>
  );
});
