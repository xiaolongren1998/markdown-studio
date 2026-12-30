import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ChevronDown,
  ChevronRight,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  History as HistoryIcon,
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
  WorkspaceContentSearchOptions,
  WorkspaceContentSearchResult,
  WorkspaceContentSearchScope,
} from '../../services/file-service/fileService';
import type { WorkspaceMarkdownUpdate } from '../../services/image-service/imageService';
import { getFileTreeAncestorDirectories, getFileTreeNameMatch, searchFileTree } from '../../features/workspace/fileTreeSearch';
import {
  buildWorkspaceSearchRenderPlan,
  clearWorkspaceSearchHistory,
  countWorkspaceSearchResults,
  groupWorkspaceSearchMatches,
  highlightWorkspaceSearchText,
  loadWorkspaceSearchHistory,
  recordWorkspaceSearchQuery,
  resolveWorkspaceSearchTarget,
  saveWorkspaceSearchHistory,
  WORKSPACE_SEARCH_PAGE_SIZE,
  type WorkspaceSearchSort,
} from '../../features/workspaceSearch/workspaceSearch';
import { isImeComposition } from '../../utils/keyboard';
import { InlineEditInput } from '../common/InlineEditInput';
import { useI18n } from '../../i18n/useI18n';

const INLINE_EDIT_PATH = '__markdown_studio_inline_edit__';

function treeContainsPath(nodes: FileTreeNode[], path: string | null): boolean {
  if (!path) return false;
  return nodes.some(
    (node) =>
      node.path === path ||
      (node.children ? treeContainsPath(node.children, path) : false),
  );
}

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
  onSelectSearchResult: (
    result: WorkspaceContentMatch,
    query: string,
    options: WorkspaceContentSearchOptions,
  ) => void;
  onSearchWorkspaceContent: (
    query: string,
    options: WorkspaceContentSearchOptions,
  ) => Promise<WorkspaceContentSearchResult>;
  onCommitCreateFile: (parentDir: string, name: string) => Promise<void>;
  onCommitCreateFolder: (parentDir: string, name: string) => Promise<void>;
  onCommitRenameEntry: (node: FileTreeNode, nextName: string) => Promise<void>;
  onMoveEntry: (node: FileTreeNode, targetDir: string) => Promise<void>;
  onDeleteEntry: (node: FileTreeNode) => void;
  onClose: () => void;
}

function getWorkspaceLabel(workspacePath: string, fallbackLabel: string): string {
  if (!workspacePath) return fallbackLabel;
  const parts = workspacePath.split(/[/\\\\]/).filter(Boolean);
  return parts[parts.length - 1] || workspacePath;
}

function parentDirOf(path: string): string {
  const index = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return index > 0 ? path.slice(0, index) : '';
}

function getSearchMatchKey(match: WorkspaceContentMatch): string {
  return `${match.filePath}:${match.lineNumber}`;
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
  const { t } = useI18n();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'name' | 'content' | 'images'>('name');
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [contentSearchResult, setContentSearchResult] = useState<WorkspaceContentSearchResult | null>(null);
  const [contentSearchLoading, setContentSearchLoading] = useState(false);
  const [contentSearchError, setContentSearchError] = useState<string | null>(null);
  const [contentSearchCancelled, setContentSearchCancelled] = useState(false);
  const [contentSearchCaseSensitive, setContentSearchCaseSensitive] = useState(false);
  const [contentSearchWholeWord, setContentSearchWholeWord] = useState(false);
  const [contentSearchScope, setContentSearchScope] = useState<WorkspaceContentSearchScope>('workspace');
  const [contentSearchSort, setContentSearchSort] = useState<WorkspaceSearchSort>('path');
  const [workspaceSearchHistory, setWorkspaceSearchHistory] = useState<string[]>(() =>
    loadWorkspaceSearchHistory(),
  );
  const [showSearchHistory, setShowSearchHistory] = useState(false);
  const [collapsedSearchFiles, setCollapsedSearchFiles] = useState<Set<string>>(() => new Set());
  const [contentSearchVisibleLimit, setContentSearchVisibleLimit] = useState(WORKSPACE_SEARCH_PAGE_SIZE);
  const [activeSearchMatchKey, setActiveSearchMatchKey] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refreshSequenceRef = useRef(0);
  const refreshTimerRef = useRef<number | null>(null);
  const contentSearchTimerRef = useRef<number | null>(null);
  const searchRequestRef = useRef(0);
  const searchResultRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const nameSearchInputRef = useRef<HTMLInputElement | null>(null);
  const imagePanelRef = useRef<WorkspaceImageAssetsPanelHandle | null>(null);

  const contentSearchTarget = useMemo(
    () => resolveWorkspaceSearchTarget(contentSearchScope, workspacePath, activeFilePath),
    [activeFilePath, contentSearchScope, workspacePath],
  );
  const contentSearchOptions = useMemo<WorkspaceContentSearchOptions>(
    () => ({
      caseSensitive: contentSearchCaseSensitive,
      wholeWord: contentSearchWholeWord,
      scope: contentSearchScope,
      targetPath: contentSearchTarget,
    }),
    [contentSearchCaseSensitive, contentSearchScope, contentSearchTarget, contentSearchWholeWord],
  );
  const contentSearchGroups = useMemo(
    () =>
      groupWorkspaceSearchMatches(
        contentSearchResult?.matches ?? [],
        contentSearchSort,
        workspacePath,
      ),
    [contentSearchResult, contentSearchSort, workspacePath],
  );
  const contentSearchCounts = useMemo(
    () => countWorkspaceSearchResults(contentSearchGroups),
    [contentSearchGroups],
  );
  const contentSearchPlan = useMemo(
    () =>
      buildWorkspaceSearchRenderPlan(
        contentSearchGroups,
        collapsedSearchFiles,
        contentSearchVisibleLimit,
      ),
    [collapsedSearchFiles, contentSearchGroups, contentSearchVisibleLimit],
  );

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
    setContentSearchCancelled(false);
    setContentSearchScope('workspace');
    setShowSearchHistory(false);
    setExpandedDirs({});
    setInlineEdit(null);
  }, [workspacePath]);

  useEffect(() => {
    saveWorkspaceSearchHistory(workspaceSearchHistory);
  }, [workspaceSearchHistory]);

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
    if (contentSearchTimerRef.current !== null) {
      window.clearTimeout(contentSearchTimerRef.current);
      contentSearchTimerRef.current = null;
    }

    if (searchMode !== 'content' || !query || !workspacePath) {
      setContentSearchResult(null);
      setContentSearchLoading(false);
      setContentSearchError(null);
      setContentSearchCancelled(false);
      return;
    }
    if (contentSearchScope === 'currentFile' && !contentSearchTarget) {
      setContentSearchResult(null);
      setContentSearchLoading(false);
      setContentSearchError(t('sidebar.unsavedCurrentFile'));
      setContentSearchCancelled(false);
      return;
    }

    setContentSearchLoading(true);
    setContentSearchError(null);
    setContentSearchCancelled(false);
    contentSearchTimerRef.current = window.setTimeout(() => {
      contentSearchTimerRef.current = null;
      if (searchRequestRef.current !== requestId) return;
      setWorkspaceSearchHistory((previous) => recordWorkspaceSearchQuery(previous, query));
      void onSearchWorkspaceContent(query, contentSearchOptions)
        .then((result) => {
          if (searchRequestRef.current === requestId) {
            setContentSearchResult(result);
          }
        })
        .catch((error: unknown) => {
          if (searchRequestRef.current === requestId) {
            setContentSearchResult(null);
            setContentSearchError(error instanceof Error ? error.message : t('sidebar.contentSearchFailed'));
          }
        })
        .finally(() => {
          if (searchRequestRef.current === requestId) {
            setContentSearchLoading(false);
          }
        });
    }, 250);

    return () => {
      if (contentSearchTimerRef.current !== null) {
        window.clearTimeout(contentSearchTimerRef.current);
        contentSearchTimerRef.current = null;
      }
      if (searchRequestRef.current === requestId) {
        searchRequestRef.current += 1;
      }
    };
  }, [
    contentSearchOptions,
    contentSearchScope,
    contentSearchTarget,
    onSearchWorkspaceContent,
    searchMode,
    searchQuery,
    t,
    workspacePath,
  ]);

  useEffect(() => {
    setCollapsedSearchFiles(new Set());
    setContentSearchVisibleLimit(WORKSPACE_SEARCH_PAGE_SIZE);
    setActiveSearchMatchKey(null);
  }, [contentSearchResult]);

  useEffect(() => {
    if (!activeSearchMatchKey) return;
    const element = searchResultRefs.current.get(activeSearchMatchKey);
    if (element && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'nearest' });
    }
  }, [activeSearchMatchKey, contentSearchPlan.visibleMatches.length]);

  const selectSearchMatch = useCallback(
    (match: WorkspaceContentMatch) => {
      onSelectSearchResult(match, searchQuery.trim(), contentSearchOptions);
    },
    [contentSearchOptions, onSelectSearchResult, searchQuery],
  );

  const toggleSearchGroup = (filePath: string) => {
    setActiveSearchMatchKey(null);
    setCollapsedSearchFiles((previous) => {
      const next = new Set(previous);
      if (next.has(filePath)) {
        next.delete(filePath);
      } else {
        next.add(filePath);
      }
      return next;
    });
  };

  const handleCancelContentSearch = useCallback(() => {
    searchRequestRef.current += 1;
    if (contentSearchTimerRef.current !== null) {
      window.clearTimeout(contentSearchTimerRef.current);
      contentSearchTimerRef.current = null;
    }
    setContentSearchLoading(false);
    setContentSearchResult(null);
    setContentSearchError(null);
    setContentSearchCancelled(true);
  }, []);

  const handleClearSearchHistory = useCallback(() => {
    setWorkspaceSearchHistory([]);
    clearWorkspaceSearchHistory();
  }, []);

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

  const hasActiveFileInTree = treeContainsPath(displayedTree, activeFilePath);

  const handleTreeKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (!target || !target.classList.contains('tree-row')) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      target.click();
      return;
    }
    const rows = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>('.tree-row[data-node-path]'),
    );
    const index = rows.indexOf(target);
    if (index < 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      rows[Math.min(rows.length - 1, index + 1)]?.focus({ preventScroll: true });
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      rows[Math.max(0, index - 1)]?.focus({ preventScroll: true });
    } else if (event.key === 'Home') {
      event.preventDefault();
      rows[0]?.focus({ preventScroll: true });
    } else if (event.key === 'End') {
      event.preventDefault();
      rows[rows.length - 1]?.focus({ preventScroll: true });
    } else if (event.key === 'ArrowRight') {
      if (target.dataset.nodeIsDir === 'true' && target.getAttribute('aria-expanded') === 'false') {
        event.preventDefault();
        target.click();
      }
    } else if (event.key === 'ArrowLeft') {
      if (target.dataset.nodeIsDir === 'true' && target.getAttribute('aria-expanded') === 'true') {
        event.preventDefault();
        target.click();
      } else {
        event.preventDefault();
        let parent = target.parentElement?.closest<HTMLElement>('.tree-row[data-node-path]');
        const currentDepth = Number(target.getAttribute('aria-level') ?? '1');
        while (parent && Number(parent.getAttribute('aria-level') ?? '1') >= currentDepth) {
          parent = parent.parentElement?.closest<HTMLElement>('.tree-row[data-node-path]') ?? null;
        }
        parent?.focus({ preventScroll: true });
      }
    }
  };

  const renderNode = (node: FileTreeNode, depth: number, isFirst = false) => {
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
          role="treeitem"
          aria-level={depth + 1}
          aria-selected={isActive}
          aria-expanded={node.isDir ? isExpanded : undefined}
          tabIndex={isActive || (isFirst && !hasActiveFileInTree) ? 0 : -1}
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
              ariaLabel={inlineEdit.kind === 'rename' ? t('sidebar.inlineRenameAria') : t('sidebar.inlineNewNameAria')}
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
                    title={t('sidebar.rowNewFileTitle')}
                    aria-label={t('sidebar.rowNewFileTitle')}
                    onClick={() => startCreateFile(node.path)}
                  >
                    <FilePlus size={15} />
                  </button>
                  <button
                    type="button"
                    title={t('sidebar.rowNewFolderTitle')}
                    aria-label={t('sidebar.rowNewFolderTitle')}
                    onClick={() => startCreateFolder(node.path)}
                  >
                    <FolderPlus size={15} />
                  </button>
                </>
              )}
              <button
                type="button"
                title={t('sidebar.rowRenameTitle')}
                aria-label={t('sidebar.rowRenameTitle')}
                onClick={() => startRename(node)}
              >
                <Pencil size={15} />
              </button>
              <button
                type="button"
                title={t('sidebar.rowTrashTitle')}
                aria-label={t('sidebar.rowTrashTitle')}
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

  const renderSearchHighlight = (text: string) => {
    const segments = highlightWorkspaceSearchText(
      text,
      searchQuery.trim(),
      contentSearchCaseSensitive,
      contentSearchWholeWord,
    );
    if (segments.length === 0) return text;
    return segments.map((segment, index) =>
      segment.matched ? (
        <mark className="workspace-search-match-mark" key={`m-${index}`}>
          {segment.text}
        </mark>
      ) : (
        <span key={`t-${index}`}>{segment.text}</span>
      ),
    );
  };

  const renderContentSearchResults = () => {
    if (!searchQuery.trim()) {
      return (
        <div className="empty-panel-hint">
          <p>{t('sidebar.contentHint')}</p>
        </div>
      );
    }
    if (contentSearchLoading) {
      return (
        <div className="empty-panel-hint" role="status">
          <p>{t('sidebar.searching')}</p>
          <button type="button" className="secondary-btn" onClick={handleCancelContentSearch}>
            {t('sidebar.cancelSearch')}
          </button>
        </div>
      );
    }
    if (contentSearchCancelled) {
      return (
        <div className="empty-panel-hint" role="status">
          <p>{t('sidebar.searchCancelled')}</p>
        </div>
      );
    }
    if (contentSearchError) {
      return (
        <div className="empty-panel-hint" role="alert">
          <p>{contentSearchError}</p>
        </div>
      );
    }
    if (!contentSearchResult) return null;

    const { truncated, skippedLargeFiles, unreadableFiles } = contentSearchResult;
    const { fileCount, lineCount, matchCount } = contentSearchCounts;
    const hiddenByLimit = contentSearchPlan.rows.reduce(
      (total, row) => total + (row.collapsed ? 0 : row.hiddenMatchCount),
      0,
    );
    return (
      <div className="workspace-search-results" aria-label={t('sidebar.contentResultsAria')}>
        <div className="workspace-search-summary" role="status">
          {lineCount > 0
            ? t('sidebar.contentSummary', { matches: matchCount, lines: lineCount, files: fileCount })
            : t('sidebar.contentNoMatch')}
          {truncated ? t('sidebar.contentTruncated') : ''}
        </div>
        {contentSearchPlan.rows.map((row) => (
          <div className="workspace-search-group" key={row.group.filePath}>
            <button
              type="button"
              className="workspace-search-group-header"
              aria-expanded={!row.collapsed}
              title={row.group.filePath}
              onClick={() => toggleSearchGroup(row.group.filePath)}
            >
              {row.collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
              <FileText size={13} />
              <span className="workspace-search-group-name">{row.group.fileName}</span>
              {row.group.relativeDirectory && (
                <span className="workspace-search-group-dir">{row.group.relativeDirectory}</span>
              )}
              <span className="workspace-search-group-count">
                {t('sidebar.groupCount', { lines: row.group.lineCount, matches: row.group.matchCount })}
              </span>
            </button>
            {!row.collapsed && row.visibleMatches.length > 0 && (
              <div className="workspace-search-group-matches">
                {row.visibleMatches.map((match) => {
                  const matchKey = getSearchMatchKey(match);
                  const isActive = activeSearchMatchKey === matchKey;
                  return (
                    <button
                      type="button"
                      className={`workspace-search-result ${isActive ? 'active' : ''}`}
                      key={`${matchKey}:${match.linePreview}`}
                      title={`${match.filePath}:${match.lineNumber}`}
                      aria-current={isActive ? 'true' : undefined}
                      ref={(element) => {
                        if (element) {
                          searchResultRefs.current.set(matchKey, element);
                        } else {
                          searchResultRefs.current.delete(matchKey);
                        }
                      }}
                      onMouseEnter={() => setActiveSearchMatchKey(matchKey)}
                      onClick={() => selectSearchMatch(match)}
                    >
                      <span className="workspace-search-result-title">
                        <span>{match.fileName}</span>
                        <span className="workspace-search-result-line">
                          {t('sidebar.lineNumber', { line: match.lineNumber })}
                          {(match.matchCount ?? 1) > 1
                            ? t('sidebar.matchCountInline', { count: match.matchCount ?? 1 })
                            : ''}
                        </span>
                      </span>
                      {match.contextBefore && (
                        <span className="workspace-search-context">
                          {renderSearchHighlight(match.contextBefore)}
                        </span>
                      )}
                      <span className="workspace-search-result-preview">
                        {match.linePreview
                          ? renderSearchHighlight(match.linePreview)
                          : t('sidebar.blankLine')}
                      </span>
                      {match.contextAfter && (
                        <span className="workspace-search-context">
                          {renderSearchHighlight(match.contextAfter)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ))}
        {contentSearchPlan.hasMore && (
          <button
            type="button"
            className="workspace-search-more"
            onClick={() => setContentSearchVisibleLimit((limit) => limit + WORKSPACE_SEARCH_PAGE_SIZE)}
          >
            {t('sidebar.showMore', { count: hiddenByLimit })}
          </button>
        )}
        {(skippedLargeFiles > 0 || unreadableFiles > 0) && (
          <div className="workspace-search-notice">
            {skippedLargeFiles > 0
              ? t('sidebar.skippedLargeFiles', { count: skippedLargeFiles })
              : ''}
            {unreadableFiles > 0
              ? t('sidebar.unreadableFiles', { count: unreadableFiles })
              : ''}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="side-panel left-panel" style={{ width }} aria-label={t('sidebar.aria')}>
      <div className="panel-header">
        <span className="panel-title">{t('sidebar.title')}</span>
        <div className="panel-header-actions">
          {workspacePath && (
            <>
              <button
                type="button"
                className="panel-close-btn"
                onClick={() => startCreateFile(workspacePath)}
                title={t('sidebar.newFileTitle')}
                aria-label={t('sidebar.newFileTitle')}
              >
                <FilePlus size={15} />
              </button>
              <button
                type="button"
                className="panel-close-btn"
                onClick={() => startCreateFolder(workspacePath)}
                title={t('sidebar.newFolderTitle')}
                aria-label={t('sidebar.newFolderTitle')}
              >
                <FolderPlus size={15} />
              </button>
              <button
                type="button"
                className="panel-close-btn"
                onClick={handleRefresh}
                data-refreshing={refreshing ? 'true' : undefined}
                aria-busy={refreshing}
                title={refreshing ? t('sidebar.refreshingTitle') : t('sidebar.refreshTitle')}
                aria-label={refreshing ? t('sidebar.refreshingTitle') : t('sidebar.refreshTitle')}
              >
                <RefreshCw size={15} />
              </button>
            </>
          )}
          <button
            type="button"
            className="panel-close-btn"
            onClick={onClose}
            title={t('sidebar.hideTitle')}
            aria-label={t('sidebar.hideTitle')}
          >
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
            title={t('sidebar.workspaceSwitchTitle', { path: workspacePath })}
          >
            <FolderOpen size={15} />
            <span>{getWorkspaceLabel(workspacePath, t('sidebar.workspaceUnselected'))}</span>
          </button>
          <div className="sidebar-search-modes" role="group" aria-label={t('sidebar.viewGroupAria')}>
            <button
              type="button"
              className={searchMode === 'name' ? 'active' : ''}
              aria-pressed={searchMode === 'name'}
              onClick={() => setSearchMode('name')}
            >
              {t('sidebar.modeName')}
            </button>
            <button
              type="button"
              className={searchMode === 'content' ? 'active' : ''}
              aria-pressed={searchMode === 'content'}
              onClick={() => setSearchMode('content')}
            >
              {t('sidebar.modeContent')}
            </button>
            <button
              type="button"
              className={searchMode === 'images' ? 'active' : ''}
              aria-pressed={searchMode === 'images'}
              onClick={() => setSearchMode('images')}
            >
              {t('sidebar.modeImages')}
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
                if (isImeComposition(event.nativeEvent)) return;
                if (searchMode === 'content') {
                  const visibleMatches = contentSearchPlan.visibleMatches;
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    if (visibleMatches.length > 0) {
                      event.preventDefault();
                      const currentIndex = activeSearchMatchKey
                        ? visibleMatches.findIndex(
                            (item) => getSearchMatchKey(item) === activeSearchMatchKey,
                          )
                        : -1;
                      const nextIndex =
                        event.key === 'ArrowDown'
                          ? currentIndex < 0
                            ? 0
                            : (currentIndex + 1) % visibleMatches.length
                          : currentIndex < 0
                            ? visibleMatches.length - 1
                            : (currentIndex - 1 + visibleMatches.length) % visibleMatches.length;
                      setActiveSearchMatchKey(getSearchMatchKey(visibleMatches[nextIndex]));
                    }
                    return;
                  }
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    const target = activeSearchMatchKey
                      ? visibleMatches.find(
                          (item) => getSearchMatchKey(item) === activeSearchMatchKey,
                        )
                      : visibleMatches[0];
                    if (target) selectSearchMatch(target);
                    return;
                  }
                }
                if (event.key === 'Escape' && searchQuery) {
                  event.preventDefault();
                  clearSearch();
                }
              }}
              placeholder={
                searchMode === 'name'
                  ? t('sidebar.searchNamePlaceholder')
                  : t('sidebar.searchContentPlaceholder')
              }
              aria-label={
                searchMode === 'name' ? t('sidebar.searchNameAria') : t('sidebar.searchContentAria')
              }
            />
            {searchQuery && (
              <button
                type="button"
                className="sidebar-search-clear"
                title={t('sidebar.clearSearchTitle')}
                aria-label={t('sidebar.clearSearchAria')}
                onClick={clearSearch}
              >
                <XCircle size={14} />
              </button>
            )}
          </div>}
          {searchMode === 'content' && (
            <div className="workspace-search-options" role="group" aria-label={t('sidebar.searchOptionsAria')}>
              <button
                type="button"
                className={`workspace-search-option ${contentSearchCaseSensitive ? 'active' : ''}`}
                aria-pressed={contentSearchCaseSensitive}
                title={t('sidebar.caseSensitive')}
                onClick={() => setContentSearchCaseSensitive((value) => !value)}
              >
                Aa
              </button>
              <button
                type="button"
                className={`workspace-search-option ${contentSearchWholeWord ? 'active' : ''}`}
                aria-pressed={contentSearchWholeWord}
                title={t('sidebar.wholeWordTitle')}
                onClick={() => setContentSearchWholeWord((value) => !value)}
              >
                {t('sidebar.wholeWordLabel')}
              </button>
              <select
                className="workspace-search-select"
                aria-label={t('sidebar.scopeAria')}
                title={t('sidebar.scopeAria')}
                value={contentSearchScope}
                onChange={(event) =>
                  setContentSearchScope(event.target.value as WorkspaceContentSearchScope)
                }
              >
                <option value="workspace">{t('sidebar.scopeWorkspace')}</option>
                <option value="folder">{t('sidebar.scopeFolder')}</option>
                <option value="currentFile" disabled={!activeFilePath}>
                  {t('sidebar.scopeCurrentFile')}
                </option>
              </select>
              <select
                className="workspace-search-select"
                aria-label={t('sidebar.sortAria')}
                title={t('sidebar.sortAria')}
                value={contentSearchSort}
                onChange={(event) => setContentSearchSort(event.target.value as WorkspaceSearchSort)}
              >
                <option value="path">{t('sidebar.sortPath')}</option>
                <option value="modified">{t('sidebar.sortModified')}</option>
                <option value="relevance">{t('sidebar.sortRelevance')}</option>
              </select>
              <button
                type="button"
                className={`workspace-search-option ${showSearchHistory ? 'active' : ''}`}
                aria-pressed={showSearchHistory}
                title={t('sidebar.historyTitle')}
                aria-label={t('sidebar.historyAria')}
                onClick={() => setShowSearchHistory((value) => !value)}
              >
                <HistoryIcon size={13} />
              </button>
            </div>
          )}
          {searchMode === 'content' && showSearchHistory && (
            <div className="workspace-search-history" aria-label={t('sidebar.historyAria')}>
              <div className="workspace-search-history-header">
                <span>{t('sidebar.recentSearches')}</span>
                {workspaceSearchHistory.length > 0 && (
                  <button type="button" onClick={handleClearSearchHistory}>
                    {t('sidebar.clear')}
                  </button>
                )}
              </div>
              {workspaceSearchHistory.length === 0 ? (
                <div className="workspace-search-history-empty">{t('sidebar.historyEmpty')}</div>
              ) : (
                <div className="workspace-search-history-list">
                  {workspaceSearchHistory.map((item) => (
                    <button
                      type="button"
                      key={item}
                      className="workspace-search-history-item"
                      title={item}
                      onClick={() => {
                        setSearchQuery(item);
                        setShowSearchHistory(false);
                      }}
                    >
                      <HistoryIcon size={12} />
                      <span>{item}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : null}

      <div className="panel-body" data-context-menu={searchMode === 'name' ? 'tree-blank' : undefined}>
        {!workspacePath ? (
          <div className="empty-panel-hint">
            <Folder size={20} strokeWidth={1.5} />
            <p>{t('sidebar.emptyNoWorkspace')}</p>
            <button type="button" className="secondary-btn" onClick={onOpenWorkspace}>
              {t('sidebar.openFolder')}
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
            <p>
              {searchQuery ? t('sidebar.noMatchingFiles') : t('sidebar.emptyDirectory')}
            </p>
          </div>
        ) : (
          <>
            {searchQuery.trim() && (
              <div className="file-tree-search-summary" role="status">
                {t('sidebar.searchSummaryFiles', { files: fileTreeSearch.matchingFiles })}
                {fileTreeSearch.matchingDirectories > 0
                  ? t('sidebar.searchSummaryDirectories', {
                      directories: fileTreeSearch.matchingDirectories,
                    })
                  : ''}
              </div>
            )}
            <div
              className="file-tree"
              role="tree"
              aria-label={t('sidebar.title')}
              onKeyDown={handleTreeKeyDown}
            >
              {draggingNode && canDropIntoDirectory(draggingNode, workspacePath) && (
                <div
                  className={`file-tree-root-drop ${dropTargetPath === workspacePath ? 'drop-target' : ''}`}
                  data-root-drop="true"
                >
                  {t('sidebar.dropToRoot')}
                </div>
              )}
              {displayedTree.map((node, index) => renderNode(node, 0, index === 0))}
            </div>
          </>
        )}
      </div>
    </aside>
  );
});
