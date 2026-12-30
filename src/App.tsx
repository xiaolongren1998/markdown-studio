import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createCompositionTracker, isImeComposition, shortcutFromKeyboardEvent } from './utils/keyboard';
import { resolveCommandForShortcut } from './core/commands/commandRegistry';
import { createSplitPreviewSyncScheduler } from './features/editor/splitPreviewSync';
import { createBidirectionalScrollSync } from './features/editor/bidirectionalScrollSync';
import { areFindResultsCurrent } from './features/search/findResultState';
import { getActiveMatchIndexForTabChange } from './features/search/tabSearchState';
import { findMatchIndexOnLine } from './features/search/workspaceSearchNavigation';
import { isFileMonitorSnapshotCurrent, shouldFlagExternalModification } from './features/file-monitor/fileMonitor';
import {
  THEME_PACK_ALLOWED_VARIABLES,
  resolveThemePackVariables,
} from './features/theme/themePack';
import { convertFileSrc } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { openUrl } from '@tauri-apps/plugin-opener';
import { WysiwygEditor, type EditorHandle } from './features/editor/WysiwygEditor';
import { SourceEditor } from './features/source-editor/SourceEditor';
import { MenuBar } from './components/menu-bar/MenuBar';
import { Toolbar } from './components/toolbar/Toolbar';
import { TabBar } from './components/tabs/TabBar';
import { FindReplaceBar } from './components/search/FindReplaceBar';
import { QuickOpen } from './components/quick-pick/QuickOpen';
import { CommandPalette } from './components/quick-pick/CommandPalette';
import type { QuickOpenEntry } from './features/quickOpen/quickOpen';
import { buildCommandPaletteCommands } from './features/commandPalette/commandPalette';
import { useI18n } from './i18n/useI18n';
import {
  canGoBack,
  canGoForward,
  createNavigationHistory,
  goBack,
  goForward,
  pushNavigationEntry,
  replaceCurrentNavigationEntry,
  restoreNavigationEntry,
  syncNavigationHistoryWithTabs,
  type NavigationEntry,
  type NavigationHistoryState,
} from './features/navigation/navigationHistory';
import { SidebarPanel, type SidebarPanelHandle } from './components/sidebar/SidebarPanel';
import { OutlinePanel } from './components/outline/OutlinePanel';
import { StatusBar } from './components/status-bar/StatusBar';
import { ResizeHandle } from './components/layout/ResizeHandle';
import { ShortcutsDialog } from './components/dialogs/ShortcutsDialog';
import { SettingsDialog } from './components/dialogs/SettingsDialog';
import { AppDialogHost } from './components/dialogs/AppDialogHost';
import { ConflictDiffDialog } from './components/dialogs/ConflictDiffDialog';
import { ModeSwitchPreviewDialog } from './components/dialogs/ModeSwitchPreviewDialog';
import { useModeSwitchPreviewFlow } from './features/editor/useModeSwitchPreviewFlow';
import { insertEmptyFrontMatter } from './core/markdown/frontMatter';
import { insertFootnoteIntoMarkdown } from './core/markdown/footnote';
import { DocumentHistoryDialog } from './components/dialogs/DocumentHistoryDialog';
import { HealthCheckDialog } from './components/dialogs/HealthCheckDialog';
import { TypographyCheckDialog } from './components/dialogs/TypographyCheckDialog';
import { appDialog } from './components/dialogs/appDialogStore';
import { ContextMenu } from './components/context-menu/ContextMenu';
import { buildAppContextMenuItems, type ContextMenuTarget, type ContextMenuTargetInfo, type EditCommand } from './components/context-menu/appContextMenu';
import type { ContextMenuState } from './components/context-menu/contextMenuModel';
import { copyTextToClipboard } from './utils/clipboard';
import { buildCopyAsPayload, type CopyAsFormat } from './features/editor/copyAs';
import { writeClipboardWithImage } from './features/editor/imageClipboardCopy';
import { ExportDialog } from './components/dialogs/ExportDialog';
import { MermaidPreviewModal } from './components/preview/MermaidPreviewModal';
import {
  analyzeMarkdown,
  EMPTY_DOCUMENT_STATS,
  extractOutline,
  type OutlineItem,
  type SelectionStats,
} from './core/markdown/outline';
import { findOutlineItemByAnchor } from './core/markdown/headingAnchor';
import {
  findActiveOutlineIndexByLine,
  resolveActiveOutlineIndex,
} from './features/outline/outlineView';
import { findNearestHeadingAtOrBefore } from './features/health/healthNavigation';
import type { DocumentHealthIssue } from './features/health/documentHealth';
import type { TypographyFixPlan, TypographyIssue } from './core/markdown/typography';
import { hasFileExtension, resolveDocumentLink } from './services/link-service/documentLink';
import { normalizeNewFileName, validateEntryName } from './features/workspace/entryName';
import { createFindMatchCounter, findMatches, replaceAllMatchesFromRanges, replaceSingleMatch } from './core/markdown/search';
import { fileService, type FileMetadata, type FileTreeNode, type WorkspaceContentMatch, type WorkspaceContentSearchOptions } from './services/file-service/fileService';
import { runDeleteEntryFlow } from './services/file-service/fileDeleteFlow';
import { imageService, type WorkspaceMarkdownUpdate } from './services/image-service/imageService';
import { resolveLocalImagePath } from './services/image-service/imagePath';
import { exportService } from './services/export-service/exportService';
import { pandocExportService } from './services/export-service/pandocExportService';
import { recoveryService } from './services/recovery-service/recoveryService';
import {
  documentHistoryService,
  type DocumentHistoryReason,
} from './services/history-service/documentHistoryService';
import {
  getConflictAvailableActions,
  getExternalConflictState,
  isSameFilePath,
  shouldBlockSaveForExternalChange,
} from './features/external-conflict/conflictState';
import { useDocumentStore, getActiveTabWarnings } from './stores/documentStore';
import { flushSettingsSave, resolveSystemTheme, useSettingsStore } from './stores/settingsStore';
import type { EditorMode } from './core/document/types';
import type { ThemeMode } from './types/settings';
import './themes/tokens.css';
import './App.css';

const PHASE0_SAMPLE_MARKDOWN = `---
title: Phase 0 技术验证样本
author: Markdown Studio
---

# Markdown Studio — 验证样本

这是一段包含**粗体**、*斜体*、~~删除线~~、\`行内代码\` 以及 [链接](https://example.com) 的中文混合 English 测试段落。

## 列表与任务

- 无序列表 1
  - 嵌套列表 A
- [x] 已完成任务
- [ ] 待办任务

## 表格

| 模块 | 状态 | 说明 |
|---|---|---|
| Milkdown Crepe | 已验证 | WYSIWYG 编辑 |
| CodeMirror 6 | 已验证 | 源码编辑 |

## 代码块

\`\`\`typescript
export function greet(name: string): string {
  return \`Hello, \${name}\`;
}
\`\`\`

## 数学公式与图表

行内公式：$E = mc^2$

$$
\\int_{-\\infty}^{\\infty} e^{-x^2} dx = \\sqrt{\\pi}
$$

\`\`\`mermaid
flowchart LR
  WYSIWYG --> Adapter --> Source
\`\`\`
`;

function joinPath(dir: string, name: string): string {
  const sep = dir.includes('\\') ? '\\' : '/';
  return `${dir.replace(/[\\/]+$/, '')}${sep}${name}`;
}

function parentDirOf(filePath: string): string {
  const idx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  return idx > 0 ? filePath.slice(0, idx) : '';
}

function isSameOrDescendantPath(candidatePath: string, rootPath: string): boolean {
  const candidate = candidatePath.replace(/[\\/]+$/, '').toLowerCase();
  const root = rootPath.replace(/[\\/]+$/, '').toLowerCase();
  return candidate === root || candidate.startsWith(`${root}/`) || candidate.startsWith(`${root}\\`);
}

function relativePathWithinRoot(filePath: string, rootPath: string): string | null {
  const normalizedFile = filePath.replace(/\\/g, '/');
  const normalizedRoot = rootPath.replace(/[\\/]+$/, '').replace(/\\/g, '/');
  const fileLower = normalizedFile.toLowerCase();
  const rootLower = normalizedRoot.toLowerCase();
  if (fileLower === rootLower) return '';
  if (!fileLower.startsWith(`${rootLower}/`)) return null;
  return normalizedFile.slice(normalizedRoot.length + 1);
}

function joinWorkspacePath(rootPath: string, relativePath: string): string {
  const separator = rootPath.includes('\\') ? '\\' : '/';
  return `${rootPath.replace(/[\\/]+$/, '')}${separator}${relativePath.replace(/[\\/]/g, separator)}`;
}

function isExternalModificationError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes('文件已在外部修改') || message.includes('已被删除，已阻止覆盖');
}

const COMMAND_PALETTE_EDITOR_FOCUS_COMMANDS = new Set([
  'file.new',
  'file.closeTab',
  'edit.undo',
  'edit.redo',
  'edit.findNext',
  'edit.findPrev',
  'edit.toggleMode',
  'view.toggleSidebar',
  'view.toggleOutline',
  'view.toggleFocus',
  'view.typewriterMode',
  'nav.back',
  'nav.forward',
]);

export default function App() {
  const {
    tabs,
    activeTabId,
    lastError,
    createNewTab,
    createRecoveredTab,
    openOrActivateFile,
    switchTab,
    closeTab,
    setActiveMode,
    applyDefaultModeToUntouchedTab,
    setActiveContent,
    markActiveDirty,
    markTabDirty,
    updateTabContent,
    markTabSaved,
    setTabExternalModified,
    reloadTabContent,
    updatePathAfterRename,
    rebasePathsAfterWorkspaceMove,
    setLastError,
  } = useDocumentStore();

  const { language, t } = useI18n();

  const activeTab = useMemo(
    () => tabs.find((tab) => tab.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId],
  );

  useEffect(() => {
    const appName = t('app.title');
    const documentName = activeTab.fileName?.trim();
    document.title = documentName
      ? `${activeTab.dirty ? '● ' : ''}${documentName} - ${appName}`
      : appName;
  }, [activeTab.fileName, activeTab.dirty, t]);

  useEffect(() => {
    useDocumentStore.getState().syncLocalizedDefaults(language);
  }, [language]);

  // Derive warnings from the active document so switching tabs, loading files,
  // or editing content always reflects the current tab instead of stale global state.
  const extensionSettings = useSettingsStore((state) => state.extensions);
  const warnings = useMemo(
    () => getActiveTabWarnings(tabs, activeTabId, extensionSettings),
    [tabs, activeTabId, extensionSettings],
  );

  // Editor components only need a fresh initial document when the active
  // document, its external version, or editing mode changes. While typing,
  // the editor owns its live state and should not receive a changing init prop.
  const editorInitialValue = useMemo(
    () => activeTab.content,
    [activeTab.id, activeTab.editorVersion, activeTab.mode],
  );

  const {
    hydrated,
    theme,
    resolvedTheme,
    showSidebar,
    showOutline,
    showRevisionInStatusBar,
    typographyEnabled,
    typographyRules,
    typographyCheckCodeBlocks,
    autoPairPunctuation,
    wrapSelectionWithPair,
    paragraphFocusMode,
    paragraphFocusDimLevel,
    sentenceFocusHighlight,
    sidebarWidth,
    outlineWidth,
    outlineVisibleLevels,
    editorMaxWidth,
    defaultMode,
    defaultFontSize,
    editorLineHeight,
    bodyFontFamily,
    codeFontFamily,
    paragraphSpacing,
    historyEnabled,
    historyMaxSnapshots,
    historyMaxDays,
    lastWorkspace,
    sidebarRoot,
    recentFiles,
    openFiles,
    activeFilePath,
    autoSave,
    autoSaveDelay,
    pandocPath,
    keybindings,
    customThemes,
    activeThemeId,
    hydrate,
    setTheme,
    setResolvedTheme,
    toggleSidebar,
    toggleOutline,
    resizeSidebarBy,
    resizeOutlineBy,
    setOutlineVisibleLevels,
    setEditorMaxWidth,
    setLastWorkspace,
    setSidebarRoot,
    setSidebarRootFromDocument,
    addRecentFile,
    clearRecentFiles,
    setOpenFiles,
    updateWindowState,
    setTypographyEnabled,
    setTypographyRule,
    setTypographyCheckCodeBlocks,
  } = useSettingsStore();
  const extensions = extensionSettings;

  const [workspaceTree, setWorkspaceTree] = useState<FileTreeNode[]>([]);
  const [liveMarkdown, setLiveMarkdown] = useState<string>(activeTab.content);
  const [splitPreviewMarkdown, setSplitPreviewMarkdown] = useState<string>(activeTab.content);
  const [selectionStats, setSelectionStats] = useState<SelectionStats | null>(null);
  const [hasEditorSelection, setHasEditorSelection] = useState<boolean>(false);
  const [activeHeadingIndex, setActiveHeadingIndex] = useState<number | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [historyDialogOpen, setHistoryDialogOpen] = useState<boolean>(false);
  const [healthDialogOpen, setHealthDialogOpen] = useState<boolean>(false);
  const [healthJumpHint, setHealthJumpHint] = useState<string | null>(null);
  const [typographyDialogOpen, setTypographyDialogOpen] = useState<boolean>(false);
  const [typographyJumpHint, setTypographyJumpHint] = useState<string | null>(null);
  const [conflictDiffOpen, setConflictDiffOpen] = useState<boolean>(false);
  const [exportOpen, setExportOpen] = useState<boolean>(false);
  const [exportNotice, setExportNotice] = useState<{
    message: string;
    path: string | null;
    warnings?: string[];
  } | null>(null);
  const [mermaidOpen, setMermaidOpen] = useState<boolean>(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [focusMode, setFocusMode] = useState<boolean>(false);
  const [typewriterMode, setTypewriterMode] = useState<boolean>(false);
  const [findOpen, setFindOpen] = useState<boolean>(false);
  const [quickOpenOpen, setQuickOpenOpen] = useState<boolean>(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [findQuery, setFindQuery] = useState<string>('');
  const [replaceText, setReplaceText] = useState<string>('');
  const [caseSensitive, setCaseSensitive] = useState<boolean>(false);
  const [wholeWord, setWholeWord] = useState<boolean>(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState<number>(0);
  const [editorReadyRevision, setEditorReadyRevision] = useState(0);
  const [pendingWorkspaceNavigation, setPendingWorkspaceNavigation] = useState<{
    tabId: string;
    query: string;
    lineNumber: number;
    caseSensitive: boolean;
    wholeWord: boolean;
    readyRevision: number;
    requiresReadySignal: boolean;
  } | null>(null);
  const [pendingLinkAnchor, setPendingLinkAnchor] = useState<{
    tabId: string;
    anchor: string;
    readyRevision: number;
  } | null>(null);
  const [pendingHealthNavigation, setPendingHealthNavigation] = useState<{
    tabId: string;
    line: number;
    readyRevision: number;
  } | null>(null);
  const [pendingNavigationRestore, setPendingNavigationRestore] = useState<{
    tabId: string;
    entry: NavigationEntry;
    readyRevision: number;
  } | null>(null);
  const navigationHistoryRef = useRef<NavigationHistoryState>(createNavigationHistory());
  const [navigationHistory, setNavigationHistory] = useState<NavigationHistoryState>(
    navigationHistoryRef.current,
  );
  const findNavigationSessionRef = useRef(false);
  const findNavigationTargetRecordedRef = useRef(false);

  const commitNavigationHistory = useCallback((next: NavigationHistoryState) => {
    navigationHistoryRef.current = next;
    setNavigationHistory(next);
  }, []);

  const previousFindTabIdRef = useRef(activeTab.id);
  const sidebarPanelRef = useRef<SidebarPanelHandle | null>(null);
  const editorRef = useRef<EditorHandle | null>(null);
  const splitPreviewEditorRef = useRef<EditorHandle | null>(null);
  const outlineItemsRef = useRef<OutlineItem[]>([]);
  const compositionTrackerRef = useRef(createCompositionTracker());
  const splitScrollSyncRef = useRef<ReturnType<typeof createBidirectionalScrollSync> | null>(null);
  if (!splitScrollSyncRef.current) {
    splitScrollSyncRef.current = createBidirectionalScrollSync(
      (progress) => editorRef.current?.scrollToProgress?.(progress),
      (progress) => splitPreviewEditorRef.current?.scrollToProgress?.(progress),
    );
  }
  const splitPreviewSyncRef = useRef<ReturnType<typeof createSplitPreviewSyncScheduler> | null>(null);
  if (!splitPreviewSyncRef.current) {
    splitPreviewSyncRef.current = createSplitPreviewSyncScheduler((markdown) => {
      setSplitPreviewMarkdown(markdown);
    });
  }
  const recoveryInitializedRef = useRef(false);
  const initialDefaultModeAppliedRef = useRef(false);
  const sessionRestoreStartedRef = useRef(false);
  const [startupRecoveryComplete, setStartupRecoveryComplete] = useState(false);
  const [sessionRestoreComplete, setSessionRestoreComplete] = useState(false);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Offer recovery snapshots once after settings hydration. Restored content is opened
  // as a separate unsaved document so it can never overwrite its original file silently.
  useEffect(() => {
    if (!hydrated || recoveryInitializedRef.current) return;
    recoveryInitializedRef.current = true;
    if (!recoveryService.isAvailable()) {
      setStartupRecoveryComplete(true);
      return;
    }

    void (async () => {
      try {
        await recoveryService.log('info', 'startup recovery check started');
        const snapshots = await recoveryService.list();
        await recoveryService.log('info', `startup recovery check found ${snapshots.length} snapshot(s)`);
        for (const snapshot of snapshots) {
          await recoveryService.log('info', `recovery prompt shown; id=${snapshot.id}; name=${snapshot.fileName}; chars=${snapshot.content.length}`);
          const shouldRestore = await appDialog.confirm({
            title: t('app.confirmRestoreSnapshotTitle'),
            message: t('app.confirmRestoreSnapshotMessage', {
              fileName: snapshot.fileName,
              updatedAt: new Date(snapshot.updatedAt).toLocaleString(),
            }),
            confirmLabel: t('app.confirmRestoreSnapshotConfirm'),
            cancelLabel: t('app.confirmRestoreSnapshotCancel'),
          });
          await recoveryService.log('info', `recovery prompt answer; id=${snapshot.id}; restore=${shouldRestore}`);
          if (shouldRestore) {
            const restoredTabId = createRecoveredTab(snapshot.content, snapshot.fileName);
            await recoveryService.save({
              ...snapshot,
              id: restoredTabId,
              filePath: null,
              updatedAt: Date.now(),
            });
            await recoveryService.log('info', `snapshot migrated; oldId=${snapshot.id}; newId=${restoredTabId}`);
          }
          await recoveryService.remove(snapshot.id);
        }
      } catch (error) {
        await recoveryService.log('error', `startup recovery flow failed: ${error instanceof Error ? error.message : String(error)}`);
        setLastError(error instanceof Error ? error.message : t('app.restoreSnapshotReadFailed'));
      } finally {
        setStartupRecoveryComplete(true);
      }
    })();
  }, [hydrated, createRecoveredTab, setLastError]);

  // Persist every dirty tab on a fixed cadence, even while the user keeps typing.
  useEffect(() => {
    if (!hydrated || !recoveryService.isAvailable()) return;
    const timer = window.setInterval(() => {
      const dirtyTabs = useDocumentStore.getState().tabs.filter((tab) => tab.dirty);
      for (const tab of dirtyTabs) {
        void recoveryService.save({
          id: tab.id,
          filePath: tab.filePath,
          fileName: tab.fileName,
          content: tab.content,
          updatedAt: Date.now(),
        }).then(() => {
          void recoveryService.log('info', `periodic snapshot saved; id=${tab.id}; chars=${tab.content.length}`);
        }).catch((error) => {
          void recoveryService.log('error', `periodic snapshot failed; id=${tab.id}; error=${error instanceof Error ? error.message : String(error)}`);
          setLastError(error instanceof Error ? error.message : t('app.restoreSnapshotSaveFailed'));
        });
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [hydrated, setLastError]);

  // A periodic snapshot can still be in flight when the user closes the window.
  // Intercept the native close request and wait for every dirty tab to reach disk
  // before destroying the WebView, otherwise the final snapshot may be lost.
  useEffect(() => {
    if (!hydrated || !recoveryService.isAvailable()) return;

    const appWindow = getCurrentWindow();
    let disposed = false;
    let unlisten: (() => void) | undefined;
    let closing = false;

    void appWindow.onCloseRequested((event) => {
      event.preventDefault();
      if (closing) return;
      closing = true;

      void (async () => {
        const store = useDocumentStore.getState();
        const latestEditorContent = editorRef.current?.getMarkdown();
        const activeTab = store.tabs.find((tab) => tab.id === store.activeTabId);
        if (
          latestEditorContent !== undefined &&
          activeTab &&
          latestEditorContent !== activeTab.content
        ) {
          store.updateTabContent(store.activeTabId, latestEditorContent);
        }

        const dirtyTabs = useDocumentStore.getState().tabs.filter((tab) => tab.dirty);
        await recoveryService.log('info', `close requested; totalTabs=${useDocumentStore.getState().tabs.length}; dirtyTabs=${dirtyTabs.length}; ids=${dirtyTabs.map((tab) => tab.id).join(',') || '(none)'}`);
        await Promise.all(
          dirtyTabs.map(async (tab) => {
            await recoveryService.log('info', `close snapshot save started; id=${tab.id}; name=${tab.fileName}; chars=${tab.content.length}`);
            await recoveryService.save({
              id: tab.id,
              filePath: tab.filePath,
              fileName: tab.fileName,
              content: tab.content,
              updatedAt: Date.now(),
            });
            await recoveryService.log('info', `close snapshot save succeeded; id=${tab.id}`);
          }),
        );

        if (sessionRestoreComplete) {
          const latestStore = useDocumentStore.getState();
          const openPaths = latestStore.tabs.flatMap((tab) => tab.filePath ? [tab.filePath] : []);
          const activePath = latestStore.tabs.find((tab) => tab.id === latestStore.activeTabId)?.filePath ?? null;
          useSettingsStore.getState().setOpenFiles(openPaths, activePath);
        }
        await flushSettingsSave();

        await recoveryService.log('info', 'all close snapshots and document session saved; destroying window');
        await appWindow.destroy();
      })().catch(async (error) => {
        closing = false;
        const message = error instanceof Error ? error.message : String(error);
        await recoveryService.log('error', `close protection failed: ${message}`);
        setLastError(message);
        await appDialog.alert({
          title: t('app.exitUnsafeTitle'),
          message: t('app.exitUnsafeMessage', { message }),
        });
      });
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    }).catch((error) => {
      void recoveryService.log('error', `register close protection failed: ${error instanceof Error ? error.message : String(error)}`);
      setLastError(error instanceof Error ? error.message : t('app.exitGuardRegisterFailed'));
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [hydrated, sessionRestoreComplete, setLastError]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', resolvedTheme);
  }, [resolvedTheme]);

  // Theme packs override allow-listed CSS variables on the document root so
  // every surface (including overlays and scrollbars) picks them up instantly.
  useEffect(() => {
    const root = document.documentElement;
    const activePack = customThemes.find((pack) => pack.id === activeThemeId) ?? null;
    const variables = resolveThemePackVariables(activePack, resolvedTheme);
    for (const name of THEME_PACK_ALLOWED_VARIABLES) {
      if (!(name in variables)) root.style.removeProperty(name);
    }
    for (const [name, value] of Object.entries(variables)) {
      root.style.setProperty(name, value);
    }
    return () => {
      for (const name of THEME_PACK_ALLOWED_VARIABLES) root.style.removeProperty(name);
    };
  }, [activeThemeId, customThemes, resolvedTheme]);

  useEffect(() => {
    if (theme !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setResolvedTheme(resolveSystemTheme('system'));
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [theme, setResolvedTheme]);

  const refreshWorkspaceTree = useCallback(
    async (rootPath?: string): Promise<boolean> => {
      const target = rootPath ?? sidebarRoot;
      if (!target || !fileService.isDesktop()) {
        setWorkspaceTree([]);
        return false;
      }
      try {
        const tree = await fileService.listWorkspaceTree(target);
        setWorkspaceTree(tree);
        return true;
      } catch (error) {
        const message = error instanceof Error ? error.message : t('app.workspaceReadFailed');
        setWorkspaceTree([]);
        setLastError(t('app.workspaceUnaccessible', { message }));
        return false;
      }
    },
    [sidebarRoot, setLastError],
  );

  useEffect(() => {
    if (hydrated && sidebarRoot) {
      void refreshWorkspaceTree(sidebarRoot);
    }
  }, [hydrated, sidebarRoot, refreshWorkspaceTree]);

  // Refresh the cached workspace tree when quick open is summoned so stale
  // trees after external changes are picked up without polling in the background.
  useEffect(() => {
    if (!quickOpenOpen) return;
    if (!sidebarRoot || !fileService.isDesktop()) return;
    void refreshWorkspaceTree(sidebarRoot);
  }, [quickOpenOpen, refreshWorkspaceTree, sidebarRoot]);

  const captureHistory = useCallback(
    (filePath: string, content: string, reason: DocumentHistoryReason): Promise<void> => {
      const policy = documentHistoryService.policyFromSettings({
        historyEnabled,
        historyMaxSnapshots,
        historyMaxDays,
      });
      return documentHistoryService
        .capture(filePath, content, reason, policy)
        .then(() => undefined)
        .catch(() => undefined);
    },
    [historyEnabled, historyMaxDays, historyMaxSnapshots],
  );

  const documentMoveRecoveryCheckedRootRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      !hydrated ||
      !sidebarRoot ||
      !fileService.isDesktop() ||
      documentMoveRecoveryCheckedRootRef.current === sidebarRoot
    ) {
      return;
    }
    documentMoveRecoveryCheckedRootRef.current = sidebarRoot;
    void (async () => {
      try {
        const pending = await fileService.inspectWorkspaceDocumentMoveTransactions(sidebarRoot);
        if (pending.length === 0) return;
        const confirmed = await appDialog.confirm({
          title: t('app.confirmRestoreMoveTxTitle'),
          message: t('app.confirmRestoreMoveTxMessage', { count: pending.length }),
          confirmLabel: t('app.confirmRestoreMoveTxConfirm'),
          cancelLabel: t('app.confirmRestoreMoveTxCancel'),
        });
        if (!confirmed) return;
        await fileService.recoverWorkspaceDocumentMoveTransactions(sidebarRoot);
        await refreshWorkspaceTree();
        sidebarPanelRef.current?.refreshImageAssets();
      } catch (error) {
        setLastError(error instanceof Error ? error.message : t('app.checkMoveTxFailed'));
      }
    })();
  }, [hydrated, refreshWorkspaceTree, setLastError, sidebarRoot]);

  useEffect(() => {
    splitScrollSyncRef.current?.cancel();
  }, [activeTab.id, activeTab.editorVersion, activeTab.mode]);

  // Keep the preview sync controller free of pending work on unmount.
  useEffect(() => () => splitScrollSyncRef.current?.cancel(), []);

  useEffect(() => {
    // A delayed update belongs to the document and mode that scheduled it.
    // Cancel it before resetting the preview for the next editor instance.
    splitPreviewSyncRef.current?.cancel();
    setLiveMarkdown(activeTab.content);
    setSplitPreviewMarkdown(activeTab.content);
    setSelectionStats(null);
    setHasEditorSelection(false);

    return () => {
      splitPreviewSyncRef.current?.cancel();
    };
  }, [activeTab.id, activeTab.editorVersion, activeTab.mode]);

  useEffect(() => {
    if (!fileService.isDesktop()) return;
    const appWindow = getCurrentWindow();
    let unlistenResize: (() => void) | undefined;
    let unlistenMove: (() => void) | undefined;

    const syncWindowState = async () => {
      try {
        const [size, pos, maximized] = await Promise.all([
          appWindow.outerSize(),
          appWindow.outerPosition(),
          appWindow.isMaximized(),
        ]);
        updateWindowState({
          width: size.width,
          height: size.height,
          x: pos.x,
          y: pos.y,
          maximized,
        });
      } catch {
        // Ignore transient window state query errors
      }
    };

    void appWindow.onResized(() => void syncWindowState()).then((fn) => {
      unlistenResize = fn;
    });
    void appWindow.onMoved(() => void syncWindowState()).then((fn) => {
      unlistenMove = fn;
    });

    return () => {
      unlistenResize?.();
      unlistenMove?.();
    };
  }, [updateWindowState]);

  useEffect(() => {
    const onBeforeUnload = () => {
      flushSettingsSave();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // Poll open tabs without overlapping scans. A delayed stat response must not
  // flag a tab that has since been saved, reloaded, renamed, closed, or rebased.
  useEffect(() => {
    if (!fileService.isDesktop()) return;

    let pollInFlight = false;
    let disposed = false;

    const pollOpenTabs = async () => {
      if (pollInFlight || disposed) return;
      pollInFlight = true;

      try {
        const snapshots = useDocumentStore.getState().tabs.map((tab) => ({
          id: tab.id,
          filePath: tab.filePath,
          lastKnownMtime: tab.lastKnownMtime,
          lastKnownSize: tab.lastKnownSize,
          externalModified: tab.externalModified,
        }));

        for (const snapshot of snapshots) {
          if (disposed) return;
          if (!snapshot.filePath || snapshot.lastKnownMtime === null || snapshot.lastKnownSize === null || snapshot.externalModified) {
            continue;
          }

          const beforeStat = useDocumentStore.getState().tabs.find((tab) => tab.id === snapshot.id);
          if (!isFileMonitorSnapshotCurrent(snapshot, beforeStat)) continue;

          let diskMetadata: FileMetadata | null;
          try {
            diskMetadata = await fileService.getFileMetadataStrict(snapshot.filePath);
          } catch {
            // Permission and transient metadata errors are not proof of deletion.
            // Leave the tab unchanged and retry on the next polling cycle.
            continue;
          }

          if (disposed) return;

          const latestTab = useDocumentStore.getState().tabs.find((tab) => tab.id === snapshot.id);
          if (shouldFlagExternalModification(snapshot, latestTab, diskMetadata)) {
            setTabExternalModified(snapshot.id, true);
          }
        }
      } finally {
        pollInFlight = false;
      }
    };

    const timer = window.setInterval(() => {
      void pollOpenTabs();
    }, 3000);

    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [setTabExternalModified]);

  // Keep full-document metadata work out of the urgent keystroke render path.
  // React can render these derived views at lower priority while the editor stays responsive.
  const deferredMarkdown = useDeferredValue(liveMarkdown);
  const deferredFindQuery = useDeferredValue(findQuery);
  const sourceFindMatchCounter = useMemo(() => createFindMatchCounter(deferredMarkdown), [deferredMarkdown]);
  // Skip expensive derived metadata when its corresponding UI is hidden.
  // Focus mode hides both the outline and status bar; a collapsed outline also
  // does not need a freshly parsed heading list until it becomes visible again.
  const markdownAnalysis = useMemo(
    () => (focusMode ? null : analyzeMarkdown(deferredMarkdown, showOutline)),
    [deferredMarkdown, showOutline, focusMode],
  );
  const outlineItems = markdownAnalysis?.outline ?? [];
  outlineItemsRef.current = outlineItems;

  const buildNavigationEntryForActiveTab = useCallback((): NavigationEntry | null => {
    const base = { tabId: activeTab.id, filePath: activeTab.filePath, timestamp: Date.now() };
    const editor = editorRef.current;
    const nav = editor?.getNavigationState?.() ?? null;
    const markdown = editor?.getMarkdown?.() ?? liveMarkdown;
    const outline = outlineItems.length > 0 ? outlineItems : extractOutline(markdown);
    if (activeTab.mode === 'wysiwyg') {
      const heading = nav?.headingAnchor ? outline[nav.headingAnchor.index] : undefined;
      if (heading) {
        return {
          ...base,
          kind: 'heading',
          headingText: heading.text,
          line: heading.line,
          scrollProgress: nav?.scrollProgress,
        };
      }
      return { ...base, kind: 'scroll', scrollProgress: nav?.scrollProgress ?? 0 };
    }
    if (nav && nav.cursorLine != null && nav.offset != null) {
      return {
        ...base,
        kind: 'selection',
        line: nav.cursorLine,
        offset: nav.offset,
        scrollProgress: nav.scrollProgress,
      };
    }
    return { ...base, kind: 'scroll', scrollProgress: nav?.scrollProgress ?? 0 };
  }, [activeTab, liveMarkdown, outlineItems]);

  const recordNavigationEntry = useCallback(
    (entry: NavigationEntry) => {
      commitNavigationHistory(pushNavigationEntry(navigationHistoryRef.current, entry));
    },
    [commitNavigationHistory],
  );

  const pushNavigationSource = useCallback(
    (entry: NavigationEntry) => {
      const state = navigationHistoryRef.current;
      const top = state.index >= 0 ? state.entries[state.index] : undefined;
      // The current heading entry already covers this position when the source
      // cursor sits on that heading's line; skipping avoids duplicate entries.
      if (
        top &&
        top.tabId === entry.tabId &&
        top.kind === 'heading' &&
        entry.kind !== 'heading' &&
        top.line != null &&
        entry.line != null &&
        Math.abs(top.line - entry.line) <= 2
      ) {
        return;
      }
      commitNavigationHistory(pushNavigationEntry(state, entry));
    },
    [commitNavigationHistory],
  );

  const resetFindNavigationSession = useCallback(() => {
    findNavigationSessionRef.current = false;
    findNavigationTargetRecordedRef.current = false;
  }, []);

  const buildTabDestinationEntry = useCallback(
    (tab: { id: string; filePath: string | null }): NavigationEntry => {
      const entries = navigationHistoryRef.current.entries;
      for (let index = entries.length - 1; index >= 0; index -= 1) {
        const candidate = entries[index];
        if (candidate && candidate.tabId === tab.id) {
          return { ...candidate, filePath: tab.filePath, timestamp: Date.now() };
        }
      }
      return {
        tabId: tab.id,
        filePath: tab.filePath,
        kind: 'scroll',
        scrollProgress: 0,
        timestamp: Date.now(),
      };
    },
    [],
  );

  useEffect(() => {
    const current = navigationHistoryRef.current;
    const next = syncNavigationHistoryWithTabs(current, tabs);
    if (next !== current) commitNavigationHistory(next);
  }, [commitNavigationHistory, tabs]);
  const docStats = markdownAnalysis?.stats ?? null;
  const findResultsAreCurrent = areFindResultsCurrent(
    activeTab.mode,
    liveMarkdown,
    activeTab.content,
    deferredMarkdown,
    deferredFindQuery,
    findQuery,
  );
  const findResultCount = useMemo(() => {
    if (!findOpen || !findQuery) return 0;
    if (activeTab.mode === 'wysiwyg') {
      return editorRef.current?.findTextMatches?.(findQuery, caseSensitive, wholeWord).length ?? 0;
    }
    if (deferredFindQuery !== findQuery || deferredMarkdown !== liveMarkdown) return 0;
    return sourceFindMatchCounter(deferredFindQuery, caseSensitive, wholeWord);
  }, [
    activeTab.mode,
    liveMarkdown,
    deferredMarkdown,
    findOpen,
    findQuery,
    deferredFindQuery,
    sourceFindMatchCounter,
    caseSensitive,
    wholeWord,
    editorReadyRevision,
  ]);
  useEffect(() => {
    const nextIndex = getActiveMatchIndexForTabChange(
      previousFindTabIdRef.current,
      activeTab.id,
      activeMatchIdx,
    );
    previousFindTabIdRef.current = activeTab.id;
    if (nextIndex !== activeMatchIdx) {
      setActiveMatchIdx(nextIndex);
    }
  }, [activeTab.id, activeMatchIdx]);

  useEffect(() => {
    if (activeTab.mode !== 'wysiwyg') return;
    editorRef.current?.setSearchHighlights?.(
      findOpen ? findQuery : '',
      caseSensitive,
      activeMatchIdx,
      wholeWord,
    );
  }, [
    activeTab.mode,
    activeMatchIdx,
    caseSensitive,
    wholeWord,
    findOpen,
    findQuery,
    findResultCount,
    liveMarkdown,
    editorReadyRevision,
  ]);

  useEffect(() => {
    if (findResultCount === 0) {
      setActiveMatchIdx(0);
    } else if (activeMatchIdx >= findResultCount) {
      setActiveMatchIdx(0);
    }
  }, [activeMatchIdx, findResultCount]);

  useEffect(() => {
    const pending = pendingWorkspaceNavigation;
    if (!pending) return;
    if (pending.tabId !== activeTab.id) {
      setPendingWorkspaceNavigation(null);
      return;
    }
    if (!findOpen || findQuery !== pending.query) {
      setPendingWorkspaceNavigation(null);
      return;
    }
    if (pending.requiresReadySignal && editorReadyRevision <= pending.readyRevision) return;

    const editor = editorRef.current;
    if (!editor) return;
    const markdown = editor.getMarkdown();
    const matchIndex = findMatchIndexOnLine(
      markdown,
      pending.query,
      pending.lineNumber,
      pending.caseSensitive,
      pending.wholeWord,
    );
    if (matchIndex === null) {
      setPendingWorkspaceNavigation(null);
      return;
    }

    let targetOffset: number | undefined;
    if (activeTab.mode === 'wysiwyg') {
      const visibleMatches =
        editor.findTextMatches?.(pending.query, pending.caseSensitive, pending.wholeWord) ?? [];
      // The Crepe instance becomes searchable only after its ready callback.
      if (visibleMatches.length === 0) {
        setPendingWorkspaceNavigation(null);
        return;
      }
      if (matchIndex >= visibleMatches.length) {
        setPendingWorkspaceNavigation(null);
        return;
      }
      const selected =
        editor.selectTextMatch?.(
          pending.query,
          pending.caseSensitive,
          matchIndex,
          pending.wholeWord,
        ) ?? false;
      if (!selected) return;
    } else {
      const matches = findMatches(
        markdown,
        pending.query,
        pending.caseSensitive,
        pending.wholeWord,
      );
      const match = matches[matchIndex];
      if (!match) {
        setPendingWorkspaceNavigation(null);
        return;
      }
      targetOffset = match.from;
      editor.selectRange?.(match.from, match.to);
    }

    setActiveMatchIdx(matchIndex);
    setPendingWorkspaceNavigation(null);
    recordNavigationEntry({
      tabId: activeTab.id,
      filePath: activeTab.filePath,
      kind: 'line',
      line: pending.lineNumber,
      offset: targetOffset,
      scrollProgress: editor.getNavigationState?.()?.scrollProgress,
      timestamp: Date.now(),
    });
  }, [
    activeTab.filePath,
    activeTab.id,
    activeTab.mode,
    editorReadyRevision,
    findOpen,
    findQuery,
    findResultCount,
    liveMarkdown,
    pendingWorkspaceNavigation,
    recordNavigationEntry,
  ]);

  // A relative link may point at another document with a heading anchor.
  // Wait until the target tab's editor is ready before scrolling to it.
  useEffect(() => {
    const pending = pendingLinkAnchor;
    if (!pending) return;
    if (pending.tabId !== activeTab.id) return;
    if (editorReadyRevision <= pending.readyRevision) return;
    const item = findOutlineItemByAnchor(outlineItems, pending.anchor);
    if (item && editorRef.current) {
      editorRef.current.scrollToHeading?.(item.line, item.text);
      recordNavigationEntry({
        tabId: activeTab.id,
        filePath: activeTab.filePath,
        kind: 'heading',
        headingText: item.text,
        line: item.line,
        scrollProgress: editorRef.current.getNavigationState?.()?.scrollProgress,
        timestamp: Date.now(),
      });
    }
    setPendingLinkAnchor(null);
  }, [activeTab.filePath, activeTab.id, editorReadyRevision, outlineItems, pendingLinkAnchor, recordNavigationEntry]);

  useEffect(() => {
    const pending = pendingHealthNavigation;
    if (!pending) return;
    if (pending.tabId !== activeTab.id) return;
    if (editorReadyRevision <= pending.readyRevision) return;
    if (activeTab.mode === 'wysiwyg') {
      const heading = findNearestHeadingAtOrBefore(outlineItems, pending.line);
      if (heading) editorRef.current?.scrollToHeading?.(heading.line, heading.text);
      setHealthJumpHint(t('app.locatedNearLineWysiwyg', { line: pending.line }));
    } else {
      editorRef.current?.scrollToHeading?.(pending.line, '');
      setHealthJumpHint(null);
    }
    setPendingHealthNavigation(null);
  }, [activeTab.id, activeTab.mode, editorReadyRevision, outlineItems, pendingHealthNavigation, t]);

  useEffect(() => {
    if (!healthJumpHint) return;
    const timer = window.setTimeout(() => setHealthJumpHint(null), 6000);
    return () => window.clearTimeout(timer);
  }, [healthJumpHint]);

  useEffect(() => {
    if (!typographyJumpHint) return;
    const timer = window.setTimeout(() => setTypographyJumpHint(null), 6000);
    return () => window.clearTimeout(timer);
  }, [typographyJumpHint]);

  const openFileByPath = useCallback(
    async (
      targetPath: string,
      options: { updateSidebarRoot?: boolean } = {},
    ): Promise<boolean> => {
      try {
        setLastError(null);
        const result = await fileService.readMarkdownFileWithMeta(targetPath);
        // Selecting a document already inside the sidebar tree, restoring a
        // session, or following a same-root search result must not move the
        // sidebar. Only genuine "open a new document" actions re-anchor it.
        if (options.updateSidebarRoot !== false) {
          setSidebarRootFromDocument(result.filePath);
        }
        openOrActivateFile(result.filePath, result.content, result.mtime);
        addRecentFile(result.filePath);
        return true;
      } catch (error) {
        setLastError(error instanceof Error ? error.message : t('app.openFileFailed'));
        return false;
      }
    },
    [addRecentFile, openOrActivateFile, setLastError, setSidebarRootFromDocument, t],
  );

  const openFileWithNavigation = useCallback(
    async (
      targetPath: string,
      options: { updateSidebarRoot?: boolean } = {},
    ): Promise<boolean> => {
      resetFindNavigationSession();
      const sourceEntry = buildNavigationEntryForActiveTab();
      const previousTabId = useDocumentStore.getState().activeTabId;
      const opened = await openFileByPath(targetPath, options);
      if (!opened) return false;
      const state = useDocumentStore.getState();
      if (state.activeTabId !== previousTabId) {
        if (sourceEntry) pushNavigationSource(sourceEntry);
        const targetTab = state.tabs.find((tab) => tab.id === state.activeTabId);
        if (targetTab) recordNavigationEntry(buildTabDestinationEntry(targetTab));
      }
      return true;
    },
    [
      buildNavigationEntryForActiveTab,
      buildTabDestinationEntry,
      openFileByPath,
      pushNavigationSource,
      recordNavigationEntry,
      resetFindNavigationSession,
    ],
  );

  const handleOpenLink = useCallback(
    async (href: string) => {
      const resolved = resolveDocumentLink(href, activeTab.filePath);
      if (resolved.kind === 'invalid') {
        setLastError(resolved.reason);
        return;
      }
      if (resolved.kind === 'external') {
        try {
          await openUrl(resolved.url);
        } catch (error) {
          setLastError(error instanceof Error ? error.message : t('app.openExternalLinkFailed'));
        }
        return;
      }

      let targetPath = resolved.path;
      let metadata = await fileService.getFileMetadataStrict(targetPath);
      if (!metadata && !hasFileExtension(targetPath)) {
        // A bare destination such as `[guide](guide)` conventionally means `guide.md`.
        const withExtension = `${targetPath}.md`;
        const extensionMetadata = await fileService.getFileMetadataStrict(withExtension);
        if (extensionMetadata) {
          targetPath = withExtension;
          metadata = extensionMetadata;
        }
      }
      if (!metadata) {
        setLastError(t('app.linkTargetMissing', { path: targetPath }));
        return;
      }

      const previousTabId = activeTab.id;
      resetFindNavigationSession();
      const sourceEntry = buildNavigationEntryForActiveTab();
      const opened = await openFileByPath(targetPath, { updateSidebarRoot: false });
      if (!opened) return;
      if (sourceEntry) pushNavigationSource(sourceEntry);
      const targetState = useDocumentStore.getState();
      const targetTabId = targetState.activeTabId;
      const targetTab = targetState.tabs.find((tab) => tab.id === targetTabId);
      if (!resolved.anchor) {
        if (targetTabId !== previousTabId && targetTab) {
          recordNavigationEntry(buildTabDestinationEntry(targetTab));
        }
        return;
      }
      if (targetTabId === previousTabId) {
        // Same tab: the editor is already mounted, so no ready signal is coming.
        const item = findOutlineItemByAnchor(outlineItems, resolved.anchor);
        if (item) {
          editorRef.current?.scrollToHeading?.(item.line, item.text);
        }
        recordNavigationEntry({
          tabId: activeTab.id,
          filePath: activeTab.filePath,
          kind: 'heading',
          headingText: item?.text,
          line: item?.line,
          scrollProgress: editorRef.current?.getNavigationState?.()?.scrollProgress,
          timestamp: Date.now(),
        });
        return;
      }
      setPendingLinkAnchor({
        tabId: targetTabId,
        anchor: resolved.anchor,
        readyRevision: editorReadyRevision,
      });
    },
    [
      activeTab.filePath,
      activeTab.id,
      buildNavigationEntryForActiveTab,
      buildTabDestinationEntry,
      editorReadyRevision,
      openFileByPath,
      outlineItems,
      pushNavigationSource,
      recordNavigationEntry,
      resetFindNavigationSession,
      setLastError,
      t,
    ],
  );

  // Restore the previous file-backed tab session only after crash recovery has
  // completed. Unsaved documents remain the responsibility of recovery snapshots.
  // A file association launch supplies the requested document as a command-line
  // argument; that document always takes priority over the restored active tab.
  useEffect(() => {
    if (!hydrated || !startupRecoveryComplete || sessionRestoreStartedRef.current) return;
    sessionRestoreStartedRef.current = true;

    if (!fileService.isDesktop()) {
      setSessionRestoreComplete(true);
      return;
    }

    const previousActiveTabId = useDocumentStore.getState().activeTabId;
    const paths = openFiles.filter((path, index) =>
      path && openFiles.findIndex((candidate) => candidate.toLowerCase() === path.toLowerCase()) === index,
    );

    void (async () => {
      const unavailable: string[] = [];
      for (const path of paths) {
        const opened = await openFileByPath(path, { updateSidebarRoot: false });
        if (!opened) unavailable.push(path);
      }

      const launchPaths = await fileService.getLaunchFilePaths();
      const launchFailures: string[] = [];
      let launchTabId: string | null = null;
      for (const requestedPath of launchPaths) {
        const normalize = (value: string) => value.replace(/\\/g, '/').toLowerCase();
        const alreadyOpen = useDocumentStore.getState().tabs.find(
          (tab) => tab.filePath && normalize(tab.filePath) === normalize(requestedPath),
        );
        const opened = await openFileByPath(alreadyOpen?.filePath ?? requestedPath, {
          updateSidebarRoot: false,
        });
        if (!opened) {
          launchFailures.push(requestedPath);
          continue;
        }
        launchTabId = useDocumentStore.getState().activeTabId;
      }

      const state = useDocumentStore.getState();
      const restoredActiveTab = activeFilePath
        ? state.tabs.find((tab) => tab.filePath?.toLowerCase() === activeFilePath.toLowerCase())
        : state.tabs.find((tab) => tab.id === previousActiveTabId);
      const activeTab = launchTabId
        ? state.tabs.find((tab) => tab.id === launchTabId)
        : restoredActiveTab;
      if (activeTab) {
        state.switchTab(activeTab.id);
        // A file-association launch re-anchors the sidebar once on the launched
        // document. A plain launch keeps the persisted root; only fall back to
        // the active document when no root was recorded yet.
        // Never let each restored tab re-anchor it in sequence.
        if (activeTab.filePath && (launchTabId || !sidebarRoot)) {
          setSidebarRootFromDocument(activeTab.filePath);
        }
      }

      const messages: string[] = [];
      if (unavailable.length > 0) {
        messages.push(t('app.unavailableDocsRestored', { count: unavailable.length }));
      }
      if (launchFailures.length > 0) {
        messages.push(t('app.launchOpenFailed', { files: launchFailures.join(', ') }));
      }
      if (messages.length > 0) {
        setLastError(messages.join(' '));
      }
      setSessionRestoreComplete(true);
    })().catch((error) => {
      setLastError(error instanceof Error ? error.message : t('app.restoreLastDocsFailed'));
      setSessionRestoreComplete(true);
    });
  }, [
    activeFilePath,
    hydrated,
    openFileByPath,
    openFiles,
    setLastError,
    setSidebarRootFromDocument,
    sidebarRoot,
    startupRecoveryComplete,
  ]);

  // Apply the configured default mode once to the untouched welcome tab after
  // recovery and session restoration have settled.
  useEffect(() => {
    if (!hydrated || !sessionRestoreComplete || initialDefaultModeAppliedRef.current) return;
    initialDefaultModeAppliedRef.current = true;
    applyDefaultModeToUntouchedTab(defaultMode);
  }, [hydrated, sessionRestoreComplete, defaultMode, applyDefaultModeToUntouchedTab]);

  // Persist only file-backed tabs; unsaved content is stored by the recovery service.
  useEffect(() => {
    if (!hydrated || !sessionRestoreComplete || !fileService.isDesktop()) return;
    const paths = tabs.flatMap((tab) => tab.filePath ? [tab.filePath] : []);
    const activePath = tabs.find((tab) => tab.id === activeTabId)?.filePath ?? null;
    setOpenFiles(paths, activePath);
  }, [activeTabId, hydrated, sessionRestoreComplete, setOpenFiles, tabs]);

  const handleSearchWorkspaceContent = useCallback(
    (query: string, options?: WorkspaceContentSearchOptions) =>
      fileService.searchWorkspaceContent(sidebarRoot, query, options),
    [sidebarRoot],
  );

  const handleSelectWorkspaceSearchResult = useCallback(
    async (result: WorkspaceContentMatch, query: string, options?: WorkspaceContentSearchOptions) => {
      resetFindNavigationSession();
      const sourceEntry = buildNavigationEntryForActiveTab();
      const previousState = useDocumentStore.getState();
      const previousTabId = previousState.activeTabId;
      const previousTab = previousState.tabs.find((tab) => tab.id === previousTabId);
      const previousEditorVersion = previousTab?.editorVersion;
      const opened = await openFileByPath(result.filePath, { updateSidebarRoot: false });
      if (!opened) return;
      if (sourceEntry) pushNavigationSource(sourceEntry);
      const targetState = useDocumentStore.getState();
      const targetTabId = targetState.activeTabId;
      const targetTab = targetState.tabs.find((tab) => tab.id === targetTabId);
      const searchCaseSensitive = options?.caseSensitive ?? false;
      const searchWholeWord = options?.wholeWord ?? false;
      setCaseSensitive(searchCaseSensitive);
      setWholeWord(searchWholeWord);
      setFindQuery(query);
      setFindOpen(true);
      setActiveMatchIdx(0);
      setPendingWorkspaceNavigation({
        tabId: targetTabId,
        query,
        lineNumber: result.lineNumber,
        caseSensitive: searchCaseSensitive,
        wholeWord: searchWholeWord,
        readyRevision: editorReadyRevision,
        requiresReadySignal:
          targetTabId !== previousTabId || targetTab?.editorVersion !== previousEditorVersion,
      });
    },
    [
      buildNavigationEntryForActiveTab,
      editorReadyRevision,
      openFileByPath,
      pushNavigationSource,
      resetFindNavigationSession,
    ],
  );

  const handleNew = useCallback(() => {
    const currentContent = editorRef.current?.getMarkdown();
    if (currentContent !== undefined) {
      switchTab(activeTab.id, currentContent);
    }
    createNewTab('');
  }, [activeTab.id, createNewTab, switchTab]);

  const handleLoadSample = useCallback(() => {
    setActiveContent(PHASE0_SAMPLE_MARKDOWN);
    markActiveDirty(true);
  }, [markActiveDirty, setActiveContent]);

  const handleOpen = useCallback(async () => {
    try {
      setLastError(null);
      const previousTabId = useDocumentStore.getState().activeTabId;
      const sourceEntry = buildNavigationEntryForActiveTab();
      const result = await fileService.openMarkdownFile();
      if (!result) return;
      resetFindNavigationSession();
      setSidebarRootFromDocument(result.filePath);
      openOrActivateFile(result.filePath, result.content, result.mtime);
      addRecentFile(result.filePath);
      const nextState = useDocumentStore.getState();
      if (nextState.activeTabId !== previousTabId) {
        if (sourceEntry) pushNavigationSource(sourceEntry);
        const targetTab = nextState.tabs.find((tab) => tab.id === nextState.activeTabId);
        if (targetTab) recordNavigationEntry(buildTabDestinationEntry(targetTab));
      }
    } catch (error) {
      setLastError(error instanceof Error ? error.message : t('app.openFileFailed'));
    }
  }, [
    addRecentFile,
    buildNavigationEntryForActiveTab,
    buildTabDestinationEntry,
    openOrActivateFile,
    pushNavigationSource,
    recordNavigationEntry,
    resetFindNavigationSession,
    setLastError,
    setSidebarRootFromDocument,
    t,
  ]);

  const handleOpenWorkspace = useCallback(async () => {
    try {
      setLastError(null);
      const dir = await fileService.openWorkspaceFolder();
      if (!dir) return;

      const previousRoot = lastWorkspace;
      if (previousRoot && previousRoot.toLowerCase() !== dir.toLowerCase()) {
        const currentTabs = useDocumentStore.getState().tabs;
        const candidates = currentTabs.flatMap((tab) => {
          const relativePath = tab.filePath ? relativePathWithinRoot(tab.filePath, previousRoot) : null;
          return relativePath === null ? [] : [{ tab, relativePath }];
        });
        const mappings: Array<{ tabId: string; filePath: string; mtime: number | null }> = [];
        for (const item of candidates) {
          const nextPath = joinWorkspacePath(dir, item.relativePath);
          const mtime = await fileService.getFileMtime(nextPath);
          if (mtime !== null) mappings.push({ tabId: item.tab.id, filePath: nextPath, mtime });
        }
        rebasePathsAfterWorkspaceMove(mappings);
        const mappedTabIds = new Set(mappings.map((mapping) => mapping.tabId));
        const unresolvedTabs = candidates.filter((item) => !mappedTabIds.has(item.tab.id));
        unresolvedTabs.forEach((item) => setTabExternalModified(item.tab.id, true));
        if (unresolvedTabs.length > 0) {
          setLastError(t('app.workspaceSwitchedUnresolved', { count: unresolvedTabs.length }));
        }
      }

      setLastWorkspace(dir);
      setSidebarRoot(dir);
      await refreshWorkspaceTree(dir);
    } catch (error) {
      setLastError(error instanceof Error ? error.message : t('app.openWorkspaceFailed'));
    }
  }, [lastWorkspace, rebasePathsAfterWorkspaceMove, refreshWorkspaceTree, setLastError, setLastWorkspace, setSidebarRoot, setTabExternalModified, t]);

  const handleSave = useCallback(async () => {
    const snapshot = useDocumentStore.getState().tabs.find((tab) => tab.id === activeTab.id);
    if (!snapshot) return;
    const tabId = snapshot.id;
    const savedRevision = snapshot.revision;
    const currentContent = editorRef.current?.getMarkdown() ?? snapshot.content;
    const targetPath = snapshot.filePath;
    const defaultName = snapshot.fileName;

    if (shouldBlockSaveForExternalChange(snapshot)) {
      setLastError(t('app.externalModifiedBlocked'));
      return;
    }

    try {
      setLastError(null);
      if (targetPath) {
        if (snapshot.lastKnownMtime === null) {
          setTabExternalModified(tabId, true);
          throw new Error(t('app.diskVersionUnknown'));
        }
        const mtime = await fileService.saveMarkdownFile(targetPath, currentContent, snapshot.lastKnownMtime);
        markTabSaved(tabId, targetPath, currentContent, savedRevision, mtime);
        void captureHistory(targetPath, currentContent, 'save');
        const savedTab = useDocumentStore.getState().tabs.find((tab) => tab.id === tabId);
        if (savedTab && !savedTab.dirty && savedTab.revision === savedRevision) {
          await recoveryService.remove(tabId);
        }
        addRecentFile(targetPath);
      } else {
        const saved = await fileService.saveMarkdownFileAs(
          currentContent,
          defaultName,
          async (targetPath) => {
            await imageService.copyDocumentAssetsForSaveAs(snapshot.filePath, lastWorkspace, targetPath);
          },
        );
        if (saved) {
          markTabSaved(tabId, saved.filePath, currentContent, savedRevision, saved.mtime);
          void captureHistory(saved.filePath, currentContent, 'save');
          const savedTab = useDocumentStore.getState().tabs.find((tab) => tab.id === tabId);
          if (savedTab && !savedTab.dirty && savedTab.revision === savedRevision) {
            await recoveryService.remove(tabId);
          }
          addRecentFile(saved.filePath);
          if (sidebarRoot) void refreshWorkspaceTree(sidebarRoot);
        }
      }
    } catch (error) {
      if (isExternalModificationError(error)) setTabExternalModified(tabId, true);
      setLastError(error instanceof Error ? error.message : String(error) || t('app.saveFileFailed'));
    }
  }, [activeTab.id, addRecentFile, captureHistory, lastWorkspace, markTabSaved, refreshWorkspaceTree, setLastError, setTabExternalModified, sidebarRoot, t]);

  const handleSaveAs = useCallback(async () => {
    const snapshot = useDocumentStore.getState().tabs.find((tab) => tab.id === activeTab.id);
    if (!snapshot) return;
    const tabId = snapshot.id;
    const savedRevision = snapshot.revision;
    const currentContent = editorRef.current?.getMarkdown() ?? snapshot.content;

    try {
      setLastError(null);
      const saved = await fileService.saveMarkdownFileAs(
        currentContent,
        snapshot.fileName,
        async (targetPath) => {
          if (
            snapshot.externalModified &&
            snapshot.filePath &&
            isSameFilePath(snapshot.filePath, targetPath)
          ) {
            throw new Error(t('app.saveAsExternalConflict'));
          }
          await imageService.copyDocumentAssetsForSaveAs(snapshot.filePath, lastWorkspace, targetPath);
        },
      );
      if (saved) {
        markTabSaved(tabId, saved.filePath, currentContent, savedRevision, saved.mtime);
        void captureHistory(saved.filePath, currentContent, 'save');
        const savedTab = useDocumentStore.getState().tabs.find((tab) => tab.id === tabId);
        if (savedTab && !savedTab.dirty && savedTab.revision === savedRevision) {
          await recoveryService.remove(tabId);
        }
        addRecentFile(saved.filePath);
        if (sidebarRoot) void refreshWorkspaceTree(sidebarRoot);
      }
    } catch (error) {
      setLastError(error instanceof Error ? error.message : t('app.saveAsFailed'));
    }
  }, [activeTab.id, addRecentFile, captureHistory, lastWorkspace, markTabSaved, refreshWorkspaceTree, setLastError, sidebarRoot]);

  // Debounced document auto-save. Unsaved documents and externally modified files are skipped.
  useEffect(() => {
    if (!hydrated || !autoSave || !fileService.isDesktop()) return;

    const timers: number[] = [];
    for (const tab of tabs) {
      if (!tab.dirty || !tab.filePath || tab.externalModified || tab.lastKnownMtime === null) continue;

      const { id, filePath, content, revision, lastKnownMtime } = tab;
      const timer = window.setTimeout(async () => {
        const latest = useDocumentStore.getState().tabs.find((item) => item.id === id);
        if (
          !latest ||
          !latest.dirty ||
          latest.revision !== revision ||
          latest.filePath !== filePath ||
          latest.externalModified
        ) {
          return;
        }

        try {
          // Check the disk version immediately before writing to avoid silently replacing
          // a file changed by another application since it was opened or last saved.
          const diskMtime = await fileService.getFileMtime(filePath);
          if (
            lastKnownMtime !== null &&
            (diskMtime === null || diskMtime > lastKnownMtime)
          ) {
            setTabExternalModified(id, true);
            return;
          }

          const mtime = await fileService.saveMarkdownFile(filePath, content, lastKnownMtime);
          markTabSaved(id, filePath, content, revision, mtime);
          void captureHistory(filePath, content, 'save');
          const savedTab = useDocumentStore.getState().tabs.find((item) => item.id === id);
          if (savedTab && !savedTab.dirty && savedTab.revision === revision) {
            await recoveryService.remove(id);
          }
        } catch (error) {
          if (isExternalModificationError(error)) setTabExternalModified(id, true);
          setLastError(error instanceof Error ? error.message : String(error) || t('app.autoSaveFailed'));
        }
      }, Math.max(500, autoSaveDelay));

      timers.push(timer);
    }

    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [
    tabs,
    hydrated,
    autoSave,
    autoSaveDelay,
    captureHistory,
    markTabSaved,
    setLastError,
    setTabExternalModified,
  ]);

  const handleSelectTab = useCallback(
    (targetTabId: string) => {
      if (targetTabId === activeTabId) return;
      resetFindNavigationSession();
      const targetTab = tabs.find((tab) => tab.id === targetTabId);
      const sourceEntry = buildNavigationEntryForActiveTab();
      const currentContent = editorRef.current?.getMarkdown();
      if (sourceEntry) pushNavigationSource(sourceEntry);
      if (targetTab) recordNavigationEntry(buildTabDestinationEntry(targetTab));
      switchTab(targetTabId, currentContent);
    },
    [
      activeTabId,
      buildNavigationEntryForActiveTab,
      buildTabDestinationEntry,
      pushNavigationSource,
      recordNavigationEntry,
      resetFindNavigationSession,
      switchTab,
      tabs,
    ],
  );

  const handleCloseTab = useCallback(
    (targetTabId: string) => {
      void (async () => {
        const target = tabs.find((t) => t.id === targetTabId);
        if (target?.dirty) {
          const confirmed = await appDialog.confirm({
            title: target.externalModified
              ? t('app.closeConflictTabTitle')
              : t('app.closeUnsavedTabTitle'),
            message: target.externalModified
              ? t('app.closeConflictTabMessage', { fileName: target.fileName })
              : t('app.closeUnsavedTabMessage', { fileName: target.fileName }),
            confirmLabel: t('app.closeConfirm'),
            danger: true,
          });
          if (!confirmed) return;
        }
        if (target) void recoveryService.remove(targetTabId).catch(() => undefined);
        closeTab(targetTabId);
      })();
    },
    [closeTab, t, tabs],
  );

  const handleCommitCreateFile = useCallback(
    async (parentDir: string, name: string) => {
      const invalid = validateEntryName(name, language);
      if (invalid) {
        setLastError(invalid);
        return;
      }
      const targetPath = joinPath(parentDir, normalizeNewFileName(name));
      try {
        setLastError(null);
        await fileService.createMarkdownFile(targetPath);
        await refreshWorkspaceTree();
        await openFileByPath(targetPath, { updateSidebarRoot: false });
      } catch (error) {
        setLastError(error instanceof Error ? error.message : t('app.createFileFailed'));
      }
    },
    [openFileByPath, refreshWorkspaceTree, setLastError, t],
  );

  const handleCommitCreateFolder = useCallback(
    async (parentDir: string, name: string) => {
      const invalid = validateEntryName(name, language);
      if (invalid) {
        setLastError(invalid);
        return;
      }
      const targetPath = joinPath(parentDir, name);
      try {
        setLastError(null);
        await fileService.createDirectory(targetPath);
        await refreshWorkspaceTree();
      } catch (error) {
        setLastError(error instanceof Error ? error.message : t('app.createFolderFailed'));
      }
    },
    [refreshWorkspaceTree, setLastError, t],
  );

  const commitWorkspaceDocumentMove = useCallback(
    async (sourcePath: string, targetPath: string, isDir: boolean) => {
      const root = sidebarRoot || lastWorkspace;
      const affectedTabs = tabs.filter(
        (tab) => tab.filePath !== null && isSameOrDescendantPath(tab.filePath, sourcePath),
      );
      // Pause autosave on affected dirty tabs while the transaction is in flight.
      // Stale timers check filePath and bail once paths are rebased below.
      const pausedTabs = affectedTabs.filter((tab) => tab.dirty && !tab.externalModified);
      pausedTabs.forEach((tab) => setTabExternalModified(tab.id, true));
      try {
        if (root && isSameOrDescendantPath(sourcePath, root) && fileService.isDesktop()) {
          await fileService.executeWorkspaceDocumentMove(root, sourcePath, targetPath);
        } else {
          await fileService.renameEntry(sourcePath, targetPath);
        }
        updatePathAfterRename(sourcePath, targetPath, isDir);
        useSettingsStore.getState().replacePathsAfterDocumentMove(sourcePath, targetPath, isDir);
        await refreshWorkspaceTree();
        sidebarPanelRef.current?.refreshImageAssets();

        // Reload clean tabs whose content was rewritten by link updates.
        const latestTabs = useDocumentStore.getState().tabs;
        for (const tab of latestTabs) {
          if (tab.dirty || tab.externalModified || !tab.filePath) continue;
          if (!isSameOrDescendantPath(tab.filePath, root || targetPath)) continue;
          try {
            const disk = await fileService.readMarkdownFileWithMeta(tab.filePath);
            if (disk.mtime !== tab.lastKnownMtime || disk.content !== tab.content) {
              reloadTabContent(tab.id, disk.content, disk.mtime);
            }
          } catch {
            // A rewritten document may have been removed concurrently; refresh
            // will report the workspace state on the next pass.
          }
        }
      } catch (error) {
        pausedTabs.forEach((tab) => setTabExternalModified(tab.id, false));
        throw error;
      }
    },
    [
      lastWorkspace,
      refreshWorkspaceTree,
      reloadTabContent,
      setTabExternalModified,
      sidebarRoot,
      tabs,
      updatePathAfterRename,
    ],
  );

  const handleCommitRenameEntry = useCallback(
    async (node: FileTreeNode, nextName: string) => {
      const invalid = validateEntryName(nextName, language);
      if (invalid) {
        setLastError(invalid);
        return;
      }
      if (nextName === node.name) return;
      const newPath = joinPath(parentDirOf(node.path), nextName);
      try {
        setLastError(null);
        await commitWorkspaceDocumentMove(node.path, newPath, node.isDir);
      } catch (error) {
        setLastError(error instanceof Error ? error.message : t('app.renameFailed'));
      }
    },
    [commitWorkspaceDocumentMove, setLastError, t],
  );

  const handleMoveEntry = useCallback(
    async (node: FileTreeNode, targetDir: string) => {
      if (!targetDir || targetDir === parentDirOf(node.path)) return;
      if (isSameOrDescendantPath(targetDir, node.path)) return;
      const newPath = joinPath(targetDir, node.name);
      try {
        setLastError(null);
        await commitWorkspaceDocumentMove(node.path, newPath, node.isDir);
      } catch (error) {
        setLastError(error instanceof Error ? error.message : t('app.moveFailed'));
      }
    },
    [commitWorkspaceDocumentMove, setLastError, t],
  );

  const handleDeleteEntry = useCallback(
    async (node: FileTreeNode) => {
      const affectedTabs = tabs.filter(
        (tab) => tab.filePath !== null && isSameOrDescendantPath(tab.filePath, node.path),
      );
      const dirtyCount = affectedTabs.filter((tab) => tab.dirty).length;
      const result = await runDeleteEntryFlow(
        {
          name: node.name,
          path: node.path,
          isDir: node.isDir,
          affectedTabCount: affectedTabs.length,
          dirtyTabCount: dirtyCount,
          language,
        },
        {
          confirm: (options) => appDialog.confirm(options),
          moveToTrash: (path) => fileService.moveEntryToTrash(path),
          deletePermanently: (path) => fileService.deleteEntryPermanently(path),
        },
      );
      if (result.status === 'cancelled') return;
      if (result.status === 'failed') {
        setLastError(result.message);
        return;
      }

      try {
        // A directory deletion affects every open document below that directory.
        // Close tabs first so autosave cannot recreate a removed path.
        affectedTabs.forEach((tab) => closeTab(tab.id));
        const cleanupResults = await Promise.allSettled(
          affectedTabs.map((tab) => recoveryService.remove(tab.id)),
        );

        const cleanupFailed = cleanupResults.some((item) => item.status === 'rejected');
        if (cleanupFailed) {
          setLastError(
            result.status === 'trashed'
              ? t('app.deleteSnapshotCleanupPartialTrash')
              : t('app.deleteSnapshotCleanupPartialPermanent'),
          );
        }
        await refreshWorkspaceTree();
        sidebarPanelRef.current?.refreshImageAssets();
      } catch (error) {
        setLastError(error instanceof Error ? error.message : t('app.refreshWorkspaceFailed'));
      }
    },
    [closeTab, refreshWorkspaceTree, setLastError, t, tabs],
  );

  const handleReloadExternal = useCallback(async () => {
    const tab = useDocumentStore.getState().tabs.find((item) => item.id === activeTab.id);
    if (!tab?.filePath) return;
    if (tab.dirty) {
      const confirmed = await appDialog.confirm({
        title: t('app.confirmReloadTitle'),
        message: t('app.confirmReloadMessage', { fileName: tab.fileName }),
        confirmLabel: t('app.confirmReload'),
        danger: true,
      });
      if (!confirmed) return;
    }
    const localContent = editorRef.current?.getMarkdown() ?? tab.content;
    // Preserve the editor version before discarding it, regardless of history settings.
    await captureHistory(tab.filePath, localContent, 'external-reload');
    try {
      const result = await fileService.readMarkdownFileWithMeta(tab.filePath);
      reloadTabContent(tab.id, result.content, result.mtime);
      await recoveryService.remove(tab.id);
      setConflictDiffOpen(false);
    } catch (error) {
      setLastError(error instanceof Error ? error.message : t('app.reloadFailed'));
    }
  }, [activeTab.id, captureHistory, reloadTabContent, setLastError, t]);

  const handleOverwriteExternal = useCallback(async () => {
    const tab = useDocumentStore.getState().tabs.find((item) => item.id === activeTab.id);
    if (!tab?.filePath) return;
    const confirmed = await appDialog.confirm({
      title: t('app.confirmOverwriteTitle'),
      message: t('app.confirmOverwriteMessage', {
        fileName: tab.fileName,
        note: historyEnabled
          ? t('app.confirmOverwriteNoteHistory')
          : t('app.confirmOverwriteNoteNoUndo'),
      }),
      confirmLabel: t('app.confirmOverwrite'),
      danger: true,
    });
    if (!confirmed) return;

    const savedRevision = tab.revision;
    const currentContent = editorRef.current?.getMarkdown() ?? tab.content;
    try {
      setLastError(null);
      try {
        const disk = await fileService.readMarkdownFileWithMeta(tab.filePath);
        await captureHistory(tab.filePath, disk.content, 'external-change');
      } catch {
        // The disk version may be missing or unreadable; the confirmed overwrite can still proceed.
      }
      const mtime = await fileService.forceOverwriteMarkdownFile(tab.filePath, currentContent);
      markTabSaved(tab.id, tab.filePath, currentContent, savedRevision, mtime);
      void captureHistory(tab.filePath, currentContent, 'save');
      const savedTab = useDocumentStore.getState().tabs.find((item) => item.id === tab.id);
      if (savedTab && !savedTab.dirty && savedTab.revision === savedRevision) {
        await recoveryService.remove(tab.id);
      }
      addRecentFile(tab.filePath);
      setConflictDiffOpen(false);
    } catch (error) {
      // Keep externalModified set so the conflict banner and save guard remain active.
      setLastError(error instanceof Error ? error.message : t('app.overwriteDiskFailed'));
    }
  }, [activeTab.id, addRecentFile, captureHistory, historyEnabled, markTabSaved, setLastError, t]);

  const handleConflictSaveAsCopy = useCallback(async () => {
    const tab = useDocumentStore.getState().tabs.find((item) => item.id === activeTab.id);
    if (!tab) return;
    const savedRevision = tab.revision;
    const currentContent = editorRef.current?.getMarkdown() ?? tab.content;
    const originalPath = tab.filePath;
    const extensionMatch = tab.fileName.match(/\.[^.]+$/);
    const baseName = tab.fileName.replace(/\.(md|markdown|mdown|txt)$/i, '');
    const defaultName = t('app.copyDefaultName', {
      baseName,
      extension: extensionMatch?.[0] ?? '.md',
    });

    try {
      setLastError(null);
      const saved = await fileService.saveMarkdownFileAs(
        currentContent,
        defaultName,
        async (targetPath) => {
          if (originalPath && isSameFilePath(originalPath, targetPath)) {
            throw new Error(t('app.saveCopyCannotOverwrite'));
          }
          await imageService.copyDocumentAssetsForSaveAs(originalPath, lastWorkspace, targetPath);
        },
      );
      if (!saved) return;
      markTabSaved(tab.id, saved.filePath, currentContent, savedRevision, saved.mtime);
      void captureHistory(saved.filePath, currentContent, 'save');
      const savedTab = useDocumentStore.getState().tabs.find((item) => item.id === tab.id);
      if (savedTab && !savedTab.dirty && savedTab.revision === savedRevision) {
        await recoveryService.remove(tab.id);
      }
      addRecentFile(saved.filePath);
      if (sidebarRoot) void refreshWorkspaceTree(sidebarRoot);
      setConflictDiffOpen(false);
    } catch (error) {
      setLastError(error instanceof Error ? error.message : t('app.saveCopyFailed'));
    }
  }, [activeTab.id, addRecentFile, captureHistory, lastWorkspace, markTabSaved, refreshWorkspaceTree, setLastError, sidebarRoot, t]);

  const handleIgnoreExternal = useCallback(async () => {
    const tab = useDocumentStore.getState().tabs.find((item) => item.id === activeTab.id);
    if (!tab?.filePath) return;
    try {
      const disk = await fileService.readMarkdownFileWithMeta(tab.filePath);
      const metadata = await fileService.getFileMetadataStrict(tab.filePath);
      if (!metadata) throw new Error(t('app.diskFileMissing'));
      // Keep the externally modified disk version recoverable if a later save overwrites it.
      await captureHistory(tab.filePath, disk.content, 'external-change');
      useDocumentStore.setState((state) => ({
        tabs: state.tabs.map((item) =>
          item.id === tab.id
            ? {
                ...item,
                externalModified: false,
                lastKnownMtime: metadata.mtime,
                lastKnownSize: metadata.size,
              }
            : item,
        ),
      }));
      setConflictDiffOpen(false);
    } catch (error) {
      setLastError(error instanceof Error ? error.message : t('app.keepCurrentFailed'));
    }
  }, [activeTab.id, captureHistory, setLastError, t]);

  const handleOpenHistory = useCallback(() => setHistoryDialogOpen(true), []);
  const handleOpenHealthCheck = useCallback(() => setHealthDialogOpen(true), []);
  const handleOpenTypographyCheck = useCallback(() => setTypographyDialogOpen(true), []);

  const handleTypographyJump = useCallback(
    (issue: TypographyIssue) => {
      setTypographyDialogOpen(false);
      const currentMarkdown = editorRef.current?.getMarkdown() ?? activeTab.content;
      if (activeTab.mode === 'wysiwyg') {
        const located = editorRef.current?.scrollToLine?.(issue.line) ?? false;
        if (!located) {
          const outline = extractOutline(currentMarkdown);
          const heading = findNearestHeadingAtOrBefore(outline, issue.line);
          if (heading) editorRef.current?.scrollToHeading?.(heading.line, heading.text);
        }
        setTypographyJumpHint(t('app.locatedNearIssueParagraph', { line: issue.line }));
        return;
      }
      const from = Math.max(0, Math.min(issue.from, currentMarkdown.length));
      const to =
        issue.to > issue.from
          ? Math.min(issue.to, currentMarkdown.length)
          : Math.min(from + 1, currentMarkdown.length);
      editorRef.current?.selectRange?.(from, to);
      editorRef.current?.focus?.();
      setTypographyJumpHint(null);
    },
    [activeTab.content, activeTab.mode, t],
  );

  const handleHealthJump = useCallback(
    async (issue: DocumentHealthIssue) => {
      if (issue.kind === 'unused-image') return;
      setHealthDialogOpen(false);
      const previousTabId = useDocumentStore.getState().activeTabId;
      const currentTab = useDocumentStore.getState().tabs.find((tab) => tab.id === previousTabId);
      let switchedDocument = false;
      if (!currentTab?.filePath || !isSameFilePath(currentTab.filePath, issue.filePath)) {
        const opened = await openFileByPath(issue.filePath, { updateSidebarRoot: false });
        if (!opened) return;
        switchedDocument = true;
      }
      const state = useDocumentStore.getState();
      const targetTabId = state.activeTabId;
      const targetTab = state.tabs.find((tab) => tab.id === targetTabId);
      if (!targetTab) return;
      const line = Math.max(1, issue.line || 1);
      if (targetTabId === previousTabId) {
        const applyJump = () => {
          if (targetTab.mode === 'wysiwyg') {
            const outline = extractOutline(editorRef.current?.getMarkdown() ?? targetTab.content);
            const heading = findNearestHeadingAtOrBefore(outline, line);
            if (heading) editorRef.current?.scrollToHeading?.(heading.line, heading.text);
            setHealthJumpHint(t('app.locatedNearLineWysiwyg', { line }));
          } else {
            editorRef.current?.scrollToHeading?.(line, '');
            setHealthJumpHint(null);
          }
        };
        if (switchedDocument) {
          // A reused tab updates its document asynchronously; wait for the next frame.
          window.requestAnimationFrame(applyJump);
        } else {
          applyJump();
        }
        return;
      }
      setPendingHealthNavigation({
        tabId: targetTabId,
        line,
        readyRevision: editorReadyRevision,
      });
    },
    [editorReadyRevision, openFileByPath, t],
  );

  const handleHistoryRestore = useCallback(
    async (content: string) => {
      const tab = useDocumentStore.getState().tabs.find((item) => item.id === activeTab.id);
      if (!tab) return;
      const currentContent = editorRef.current?.getMarkdown() ?? tab.content;
      if (tab.filePath) await captureHistory(tab.filePath, currentContent, 'before-restore');
      useDocumentStore.setState((state) => ({
        tabs: state.tabs.map((item) =>
          item.id === tab.id
            ? {
                ...item,
                content,
                dirty: true,
                revision: item.revision + 1,
                editorVersion: item.editorVersion + 1,
              }
            : item,
        ),
      }));
    },
    [activeTab.id, captureHistory],
  );

  const handleHistorySaveAs = useCallback(
    async (content: string) => {
      const baseName = activeTab.fileName.replace(/\.(md|markdown|mdown|txt)$/i, '');
      const saved = await fileService.saveMarkdownFileAs(
        content,
        t('app.historyVersionFileName', { baseName }),
      );
      if (!saved) return;
      addRecentFile(saved.filePath);
      if (sidebarRoot) void refreshWorkspaceTree(sidebarRoot);
    },
    [activeTab.fileName, addRecentFile, refreshWorkspaceTree, sidebarRoot, t],
  );

  const {
    dialog: modeSwitchDialog,
    dontAskAgain: modeSwitchDontAskAgain,
    setDontAskAgain: setModeSwitchDontAskAgain,
    requestSwitch: requestModeSwitchPreview,
    cancel: cancelModeSwitchPreview,
    continueSwitch: continueModeSwitchPreview,
  } = useModeSwitchPreviewFlow({
    onCommitSwitch: (targetMode, content) => {
      const latestContent = editorRef.current?.getMarkdown() ?? content;
      setActiveMode(targetMode, latestContent);
    },
    extensions,
  });

  useEffect(() => {
    if (activeTab.mode !== 'split') return;
    const latest = editorRef.current?.getMarkdown() ?? activeTab.content;
    splitPreviewSyncRef.current?.cancel();
    setSplitPreviewMarkdown(latest);
  }, [extensions]);

  useEffect(() => {
    cancelModeSwitchPreview();
  }, [activeTabId, cancelModeSwitchPreview]);

  const handleSwitchMode = useCallback(
    async (targetMode: EditorMode) => {
      if (targetMode === activeTab.mode) return;
      try {
        setLastError(null);
        const currentContent = editorRef.current?.getMarkdown() ?? activeTab.content;
        const handledByPreview = await requestModeSwitchPreview(
          targetMode,
          activeTab.mode,
          currentContent,
        );
        if (!handledByPreview) {
          // Crepe owns the actual Markdown <-> ProseMirror conversion when the
          // WYSIWYG instance mounts. Keep the original source unchanged here to
          // avoid accidental normalization.
          setActiveMode(targetMode, currentContent);
        }
      } catch (error) {
        setLastError(error instanceof Error ? error.message : t('app.modeSwitchFailed'));
      }
    },
    [activeTab.content, activeTab.mode, requestModeSwitchPreview, setActiveMode, setLastError, t],
  );

  const handleEditorChange = useCallback(
    (nextMarkdown?: string) => {
      const latest = nextMarkdown ?? editorRef.current?.getMarkdown();
      if (latest !== undefined) {
        updateTabContent(activeTab.id, latest);
        setLiveMarkdown(latest);
        if (activeTab.mode === 'split') {
          splitPreviewSyncRef.current?.schedule(latest);
        }
      }
    },
    [activeTab.id, activeTab.mode, updateTabContent],
  );

  const handleTypographyApply = useCallback(
    (plan: TypographyFixPlan): boolean => {
      if (plan.edits.length === 0) return false;
      const applied =
        editorRef.current?.applyMarkdownEdits?.(plan.edits, plan.fixedText) ?? false;
      if (!applied) return false;
      handleEditorChange(plan.fixedText);
      setTypographyDialogOpen(false);
      setTypographyJumpHint(t('app.typographyApplied', { count: plan.affectedIssues }));
      return true;
    },
    [handleEditorChange, t],
  );

  const handleEditorReady = useCallback(() => {
    setEditorReadyRevision((revision) => revision + 1);
  }, []);

  const handleEditorScrollAnchor = useCallback(
    (_progress: number, anchor?: { index: number; progress: number } | null) => {
      setActiveHeadingIndex(resolveActiveOutlineIndex(anchor, outlineItemsRef.current));
    },
    [],
  );

  const handleCursorLineChange = useCallback((line: number) => {
    setActiveHeadingIndex(findActiveOutlineIndexByLine(outlineItemsRef.current, line));
  }, []);

  const handleCursorHeadingIndex = useCallback((index: number | null) => {
    setActiveHeadingIndex(index);
  }, []);

  useEffect(() => {
    setActiveHeadingIndex(null);
  }, [activeTab.id, activeTab.mode]);

  useEffect(() => {
    const editor = editorRef.current;
    const nav = editor?.getNavigationState?.();
    if (!nav) return;
    if (nav.headingAnchor) {
      setActiveHeadingIndex(resolveActiveOutlineIndex(nav.headingAnchor, outlineItemsRef.current));
    } else if (nav.cursorLine != null) {
      setActiveHeadingIndex(findActiveOutlineIndexByLine(outlineItemsRef.current, nav.cursorLine));
    }
  }, [activeTab.id, activeTab.mode, editorReadyRevision]);

  const handleSourceScrollProgress = useCallback((progress: number, anchor?: { index: number; progress: number } | null) => {
    setActiveHeadingIndex(resolveActiveOutlineIndex(anchor, outlineItemsRef.current));
    if (anchor && splitPreviewEditorRef.current?.scrollToHeadingAnchor?.(anchor)) return;
    splitScrollSyncRef.current?.sourceScrolled(progress);
  }, []);

  const handlePreviewScrollProgress = useCallback((progress: number, anchor?: { index: number; progress: number } | null) => {
    setActiveHeadingIndex(resolveActiveOutlineIndex(anchor, outlineItemsRef.current));
    if (anchor && editorRef.current?.scrollToHeadingAnchor?.(anchor)) return;
    splitScrollSyncRef.current?.previewScrolled(progress);
  }, []);

  const handleSelectHeading = useCallback(
    (item: OutlineItem) => {
      resetFindNavigationSession();
      const currentEntry = buildNavigationEntryForActiveTab();
      const alreadyAtHeading =
        currentEntry !== null &&
        currentEntry.tabId === activeTab.id &&
        ((currentEntry.kind === 'heading' &&
          currentEntry.headingText?.trim() === item.text.trim()) ||
          (currentEntry.line != null && Math.abs(currentEntry.line - item.line) <= 2));
      if (!alreadyAtHeading && currentEntry) pushNavigationSource(currentEntry);
      editorRef.current?.scrollToHeading?.(item.line, item.text);
      const targetIndex = outlineItemsRef.current.findIndex(
        (entry) => entry.line === item.line && entry.text === item.text,
      );
      if (targetIndex >= 0) setActiveHeadingIndex(targetIndex);
      if (!alreadyAtHeading) {
        recordNavigationEntry({
          tabId: activeTab.id,
          filePath: activeTab.filePath,
          kind: 'heading',
          headingText: item.text,
          line: item.line,
          scrollProgress: editorRef.current?.getNavigationState?.()?.scrollProgress,
          timestamp: Date.now(),
        });
      }
    },
    [
      activeTab.filePath,
      activeTab.id,
      buildNavigationEntryForActiveTab,
      pushNavigationSource,
      recordNavigationEntry,
      resetFindNavigationSession,
    ],
  );

  const handleCycleTheme = useCallback(() => {
    const order: ThemeMode[] = ['system', 'light', 'dark'];
    const next = order[(order.indexOf(theme) + 1) % order.length];
    setTheme(next);
  }, [setTheme, theme]);

  const handleInsertImage = useCallback(async () => {
    try {
      setLastError(null);
      const result = await imageService.pickAndImportImage(activeTab.filePath, lastWorkspace);
      if (!result) return;
      if (activeTab.mode === 'wysiwyg') {
        editorRef.current?.insertImage?.(result.markdownPath, 'image');
      } else {
        editorRef.current?.insertText?.(`![image](${result.markdownPath})`);
      }
      markActiveDirty(true);
    } catch (error) {
      setLastError(error instanceof Error ? error.message : t('app.insertImageFailed'));
    }
  }, [activeTab.filePath, activeTab.mode, lastWorkspace, markActiveDirty, setLastError, t]);

  const handleInsertFrontMatter = useCallback(() => {
    try {
      setLastError(null);
      const currentMarkdown = editorRef.current?.getMarkdown() ?? activeTab.content;
      const result = insertEmptyFrontMatter(currentMarkdown);
      if (activeTab.mode === 'wysiwyg') {
        const inserted = editorRef.current?.insertFrontMatter?.();
        if (!inserted && result.changed) {
          editorRef.current?.applyMarkdownEdits?.([], result.markdown);
          editorRef.current?.focus?.();
        }
      } else if (result.changed) {
        const eol = result.markdown.includes('\r\n') ? '\r\n' : '\n';
        const block = `---${eol}${eol}---${eol}`;
        const leadingMatch = /^(?:\r\n|\n|\r)+/.exec(currentMarkdown);
        const leadingLength = leadingMatch ? leadingMatch[0].length : 0;
        const stripped = currentMarkdown.slice(leadingLength);
        const insertion = stripped === '' ? block : `${block}${eol}`;
        const cursor = 3 + eol.length;
        editorRef.current?.replaceRange?.(0, leadingLength, insertion, {
          from: cursor,
          to: cursor,
        });
      } else {
        editorRef.current?.selectRange?.(0, 0);
        editorRef.current?.focus?.();
      }
      if (result.changed) {
        markActiveDirty(true);
      }
    } catch (error) {
      setLastError(error instanceof Error ? error.message : t('app.insertFrontMatterFailed'));
    }
  }, [activeTab.content, activeTab.mode, markActiveDirty, setLastError, t]);

  const handleInsertFootnote = useCallback(() => {
    try {
      setLastError(null);
      const currentMarkdown = editorRef.current?.getMarkdown() ?? activeTab.content;
      if (activeTab.mode === 'wysiwyg') {
        const inserted = editorRef.current?.insertFootnote?.();
        if (!inserted) {
          setLastError(t('app.insertFootnoteNeedsCaret'));
          return;
        }
        markActiveDirty(true);
      } else {
        const cursor =
          editorRef.current?.getNavigationState?.()?.offset ?? currentMarkdown.length;
        const result = insertFootnoteIntoMarkdown(currentMarkdown, cursor);
        if (result.changed) {
          editorRef.current?.replaceRange?.(
            0,
            currentMarkdown.length,
            result.markdown,
            result.selection,
          );
          markActiveDirty(true);
        }
      }
    } catch (error) {
      setLastError(error instanceof Error ? error.message : t('app.insertFootnoteFailed'));
    }
  }, [activeTab.content, activeTab.mode, markActiveDirty, setLastError, t]);

  const handleUploadWysiwygImage = useCallback(
    async (file: File): Promise<string> => {
      try {
        setLastError(null);
        const saved = await imageService.saveClipboardImage(
          file,
          activeTab.filePath,
          lastWorkspace,
        );
        markTabDirty(activeTab.id, true);
        return saved.markdownPath;
      } catch (error) {
        setLastError(error instanceof Error ? error.message : t('app.saveImageFailed'));
        return URL.createObjectURL(file);
      }
    },
    [activeTab.filePath, activeTab.id, lastWorkspace, markTabDirty, setLastError, t],
  );

  const handleImportRemoteImage = useCallback(
    async (url: string): Promise<string> => {
      try {
        setLastError(null);
        const saved = await imageService.downloadRemoteImage(
          url,
          activeTab.filePath,
          lastWorkspace,
        );
        markTabDirty(activeTab.id, true);
        return saved.markdownPath;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setLastError(t('app.downloadWebImageFailed', { message }));
        throw error;
      }
    },
    [activeTab.filePath, activeTab.id, lastWorkspace, markTabDirty, setLastError, t],
  );

  const proxyImageUrl = useCallback(
    (url: string): string => {
      if (!url || !fileService.isDesktop()) return url;

      const baseDir = activeTab.filePath
        ? parentDirOf(activeTab.filePath)
        : lastWorkspace;
      const absPath = resolveLocalImagePath(url, baseDir);
      return absPath ? convertFileSrc(absPath) : url;
    },
    [activeTab.filePath, lastWorkspace],
  );

  const resolveImageDataUrl = useCallback(
    (url: string) => imageService.resolveImageForExport(url, activeTab.filePath, lastWorkspace),
    [activeTab.filePath, lastWorkspace],
  );

  const handleWorkspacePaste = useCallback(
    async (event: React.ClipboardEvent<HTMLElement>) => {
      // WYSIWYG mode handles image paste via Crepe ImageBlock.onUpload
      if (activeTab.mode === 'wysiwyg') return;
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (!file) continue;
          event.preventDefault();
          try {
            setLastError(null);
            const saved = await imageService.saveClipboardImage(
              file,
              activeTab.filePath,
              lastWorkspace,
            );
            editorRef.current?.insertText?.(`![image](${saved.markdownPath})`);
            markActiveDirty(true);
          } catch (error) {
            setLastError(error instanceof Error ? error.message : t('app.pasteImageFailed'));
          }
          break;
        }
      }
    },
    [activeTab.filePath, activeTab.mode, lastWorkspace, markActiveDirty, setLastError, t],
  );

  useEffect(() => {
    if (!fileService.isDesktop()) return;
    let unlistenDrop: (() => void) | undefined;
    const appWindow = getCurrentWindow();

    void appWindow
      .onDragDropEvent(async (event) => {
        if (event.payload.type !== 'drop') return;
        for (const droppedPath of event.payload.paths) {
          const lower = droppedPath.toLowerCase();
          if (/\.(md|markdown|mdown|txt)$/.test(lower)) {
            await openFileByPath(droppedPath);
          } else if (/\.(png|jpg|jpeg|gif|webp|svg)$/.test(lower)) {
            try {
              const currentTab = useDocumentStore
                .getState()
                .tabs.find((t) => t.id === useDocumentStore.getState().activeTabId);
              const saved = await imageService.importImageFromPath(
                droppedPath,
                currentTab?.filePath ?? null,
                useSettingsStore.getState().lastWorkspace,
              );
              if (currentTab?.mode === 'wysiwyg') {
                editorRef.current?.insertImage?.(saved.markdownPath, 'image');
              } else {
                editorRef.current?.insertText?.(`![image](${saved.markdownPath})`);
              }
              markActiveDirty(true);
            } catch (error) {
              setLastError(error instanceof Error ? error.message : t('app.dropImageFailed'));
            }
          }
        }
      })
      .then((fn) => {
        unlistenDrop = fn;
      });

    return () => {
      unlistenDrop?.();
    };
  }, [markActiveDirty, openFileByPath, setLastError, t]);

  const handleFindQueryChange = useCallback(
    (value: string) => {
      resetFindNavigationSession();
      setFindQuery(value);
      setActiveMatchIdx(0);
    },
    [resetFindNavigationSession],
  );

  const handleCloseFind = useCallback(() => {
    resetFindNavigationSession();
    setFindOpen(false);
    window.requestAnimationFrame(() => editorRef.current?.focus?.());
  }, [resetFindNavigationSession]);

  const restoreEditorFocus = useCallback(() => {
    window.requestAnimationFrame(() => editorRef.current?.focus?.());
  }, []);

  const handleOpenQuickOpen = useCallback(() => {
    setCommandPaletteOpen(false);
    setQuickOpenOpen(true);
  }, []);

  const handleCloseQuickOpen = useCallback(() => {
    setQuickOpenOpen(false);
    restoreEditorFocus();
  }, [restoreEditorFocus]);

  const handleToggleQuickOpen = useCallback(() => {
    if (quickOpenOpen) {
      handleCloseQuickOpen();
    } else {
      handleOpenQuickOpen();
    }
  }, [handleCloseQuickOpen, handleOpenQuickOpen, quickOpenOpen]);

  const handleOpenCommandPalette = useCallback(() => {
    setQuickOpenOpen(false);
    setCommandPaletteOpen(true);
  }, []);

  const handleCloseCommandPalette = useCallback(() => {
    setCommandPaletteOpen(false);
    restoreEditorFocus();
  }, [restoreEditorFocus]);

  const handleToggleCommandPalette = useCallback(() => {
    if (commandPaletteOpen) {
      handleCloseCommandPalette();
    } else {
      handleOpenCommandPalette();
    }
  }, [commandPaletteOpen, handleCloseCommandPalette, handleOpenCommandPalette]);

  const restoreNavigationEntryInEditor = useCallback(
    (entry: NavigationEntry) => {
      const editor = editorRef.current;
      if (!editor) return;
      const markdown = editor.getMarkdown?.() ?? activeTab.content;
      const outlineSource = outlineItems.length > 0 ? outlineItems : extractOutline(markdown);
      const restoreEditor = {
        ...(editor.scrollToHeading
          ? {
              scrollToHeading: (line: number, text: string) =>
                editor.scrollToHeading?.(line, text),
            }
          : {}),
        ...(editor.scrollToLine
          ? { scrollToLine: (line: number) => editor.scrollToLine?.(line) ?? false }
          : {}),
        ...(editor.scrollToProgress
          ? { scrollToProgress: (progress: number) => editor.scrollToProgress?.(progress) }
          : {}),
        ...(editor.selectRange
          ? { selectRange: (from: number, to: number) => editor.selectRange?.(from, to) }
          : {}),
      };
      restoreNavigationEntry(
        entry,
        activeTab.mode,
        outlineSource.map((item) => ({ line: item.line, text: item.text })),
        restoreEditor,
      );
    },
    [activeTab.content, activeTab.mode, outlineItems],
  );

  useEffect(() => {
    const pending = pendingNavigationRestore;
    if (!pending) return;
    if (pending.tabId !== activeTab.id) return;
    if (editorReadyRevision <= pending.readyRevision) return;
    restoreNavigationEntryInEditor(pending.entry);
    setPendingNavigationRestore(null);
    window.requestAnimationFrame(() => editorRef.current?.focus?.());
  }, [activeTab.id, editorReadyRevision, pendingNavigationRestore, restoreNavigationEntryInEditor]);

  const navigateHistory = useCallback(
    (direction: 'back' | 'forward') => {
      resetFindNavigationSession();
      const storeState = useDocumentStore.getState();
      const currentTabs = storeState.tabs;
      const synced = syncNavigationHistoryWithTabs(navigationHistoryRef.current, currentTabs);
      const result = direction === 'back' ? goBack(synced) : goForward(synced);
      if (!result) {
        if (synced !== navigationHistoryRef.current) commitNavigationHistory(synced);
        return;
      }
      const targetTab = currentTabs.find((tab) => tab.id === result.entry.tabId);
      if (!targetTab) {
        commitNavigationHistory(synced);
        return;
      }
      commitNavigationHistory(result.state);
      if (result.entry.tabId === storeState.activeTabId) {
        restoreNavigationEntryInEditor(result.entry);
        window.requestAnimationFrame(() => editorRef.current?.focus?.());
        return;
      }
      switchTab(result.entry.tabId, editorRef.current?.getMarkdown());
      setPendingNavigationRestore({
        tabId: result.entry.tabId,
        entry: result.entry,
        readyRevision: editorReadyRevision,
      });
    },
    [
      commitNavigationHistory,
      editorReadyRevision,
      resetFindNavigationSession,
      restoreNavigationEntryInEditor,
      switchTab,
    ],
  );

  const handleNavigateBack = useCallback(() => navigateHistory('back'), [navigateHistory]);
  const handleNavigateForward = useCallback(() => navigateHistory('forward'), [navigateHistory]);

  const handleQuickOpenSelect = useCallback(
    (entry: QuickOpenEntry) => {
      setQuickOpenOpen(false);
      resetFindNavigationSession();
      const state = useDocumentStore.getState();
      const normalize = (value: string) => value.replace(/\\/g, '/').toLocaleLowerCase();
      const existingTab = state.tabs.find(
        (tab) => tab.filePath && normalize(tab.filePath) === normalize(entry.path),
      );
      if (existingTab) {
        // Reuse the open tab (keeping unsaved edits) instead of re-reading disk.
        if (existingTab.id !== state.activeTabId) {
          const sourceEntry = buildNavigationEntryForActiveTab();
          if (sourceEntry) pushNavigationSource(sourceEntry);
          recordNavigationEntry(buildTabDestinationEntry(existingTab));
        }
        switchTab(existingTab.id, editorRef.current?.getMarkdown());
        restoreEditorFocus();
        return;
      }
      void openFileWithNavigation(entry.path, { updateSidebarRoot: false }).then((opened) => {
        if (opened) restoreEditorFocus();
      });
    },
    [
      buildNavigationEntryForActiveTab,
      buildTabDestinationEntry,
      openFileWithNavigation,
      pushNavigationSource,
      recordNavigationEntry,
      resetFindNavigationSession,
      restoreEditorFocus,
      switchTab,
    ],
  );

  const handleToggleCaseSensitive = useCallback(() => {
    setCaseSensitive((current) => !current);
    setActiveMatchIdx(0);
  }, []);

  const handleToggleWholeWord = useCallback(() => {
    setWholeWord((current) => !current);
    setActiveMatchIdx(0);
  }, []);

  const recordFindNavigationTarget = useCallback(() => {
    if (!findNavigationSessionRef.current) return;
    const entry = buildNavigationEntryForActiveTab();
    if (!entry) return;
    const state = navigationHistoryRef.current;
    if (!findNavigationTargetRecordedRef.current) {
      commitNavigationHistory(pushNavigationEntry(state, entry));
      findNavigationTargetRecordedRef.current = true;
      return;
    }
    commitNavigationHistory(replaceCurrentNavigationEntry(state, entry));
  }, [buildNavigationEntryForActiveTab, commitNavigationHistory]);

  const jumpToMatch = useCallback(
    (index: number) => {
      const currentMarkdown = editorRef.current?.getMarkdown() ?? liveMarkdown;
      const currentMatches = activeTab.mode === 'wysiwyg'
        ? editorRef.current?.findTextMatches?.(findQuery, caseSensitive, wholeWord) ?? []
        : findMatches(currentMarkdown, findQuery, caseSensitive, wholeWord);
      if (currentMatches.length === 0) return;
      if (!findNavigationSessionRef.current) {
        findNavigationSessionRef.current = true;
        findNavigationTargetRecordedRef.current = false;
        const sourceEntry = buildNavigationEntryForActiveTab();
        if (sourceEntry) pushNavigationSource(sourceEntry);
      }
      const wrapped = ((index % currentMatches.length) + currentMatches.length) % currentMatches.length;
      setActiveMatchIdx(wrapped);
      if (activeTab.mode === 'wysiwyg') {
        editorRef.current?.selectTextMatch?.(findQuery, caseSensitive, wrapped, wholeWord);
      } else {
        const match = currentMatches[wrapped];
        editorRef.current?.selectRange?.(match.from, match.to);
      }
      window.requestAnimationFrame(() => recordFindNavigationTarget());
    },
    [
      activeTab.mode,
      buildNavigationEntryForActiveTab,
      caseSensitive,
      findQuery,
      liveMarkdown,
      pushNavigationSource,
      recordFindNavigationTarget,
      wholeWord,
    ],
  );

  const handleReplaceOne = useCallback(() => {
    if (activeTab.mode === 'wysiwyg') {
      const replaced = editorRef.current?.replaceTextMatch?.(
        findQuery,
        replaceText,
        caseSensitive,
        activeMatchIdx,
        wholeWord,
      );
      if (replaced) {
        markActiveDirty(true);
        const nextMatches = editorRef.current?.findTextMatches?.(findQuery, caseSensitive, wholeWord) ?? [];
        setActiveMatchIdx(nextMatches.length > 0 ? Math.min(activeMatchIdx, nextMatches.length - 1) : 0);
      }
      return;
    }

    const current = editorRef.current?.getMarkdown() ?? liveMarkdown;
    const currentMatches = findMatches(current, findQuery, caseSensitive, wholeWord);
    if (currentMatches.length === 0) return;
    const match = currentMatches[activeMatchIdx] ?? currentMatches[0];
    const nextText = replaceSingleMatch(current, match, replaceText);
    const nextMatches = findMatches(nextText, findQuery, caseSensitive, wholeWord);
    const nextIndex = nextMatches.length > 0 ? Math.min(activeMatchIdx, nextMatches.length - 1) : 0;
    const replaced = editorRef.current?.replaceRange?.(
      match.from,
      match.to,
      replaceText,
      nextMatches[nextIndex],
    );
    if (replaced) {
      markActiveDirty(true);
      setActiveMatchIdx(nextIndex);
    }
  }, [activeTab.mode, activeMatchIdx, caseSensitive, wholeWord, findQuery, liveMarkdown, markActiveDirty, replaceText]);

  const handleReplaceAll = useCallback(() => {
    if (activeTab.mode === 'wysiwyg') {
      const count = editorRef.current?.replaceAllTextMatches?.(
        findQuery,
        replaceText,
        caseSensitive,
        wholeWord,
      ) ?? 0;
      if (count > 0) {
        markActiveDirty(true);
        setActiveMatchIdx(0);
      }
      return;
    }

    const current = editorRef.current?.getMarkdown() ?? liveMarkdown;
    const currentMatches = findMatches(current, findQuery, caseSensitive, wholeWord);
    const { nextText, count } = replaceAllMatchesFromRanges(current, currentMatches, replaceText);
    if (count > 0) {
      const nextMatch = findMatches(nextText, findQuery, caseSensitive, wholeWord)[0];
      const replaced = editorRef.current?.replaceRanges?.(currentMatches, replaceText, nextMatch);
      if (replaced) {
        setActiveMatchIdx(0);
        markActiveDirty(true);
      }
    }
  }, [activeTab.mode, caseSensitive, wholeWord, findQuery, liveMarkdown, markActiveDirty, replaceText]);

  const handleEditorUndo = useCallback(() => {
    editorRef.current?.undo?.();
  }, []);

  const handleEditorRedo = useCallback(() => {
    editorRef.current?.redo?.();
  }, []);

  const handleEditCommand = useCallback((command: EditCommand) => {
    if (command === 'undo' && editorRef.current?.undo) {
      editorRef.current.undo();
      return;
    }
    if (command === 'redo' && editorRef.current?.redo) {
      editorRef.current.redo();
      return;
    }
    document.execCommand(command);
  }, []);

  const handleCloseTabs = useCallback(
    (shouldClose: (tab: { id: string; dirty: boolean }) => boolean) => {
      const targets = tabs.filter(shouldClose);
      if (targets.length === 0) return;
      const dirtyCount = targets.filter((tab) => tab.dirty).length;
      void (async () => {
        if (dirtyCount > 0) {
          const confirmed = await appDialog.confirm({
            title: t('app.confirmCloseDirtyTabsTitle'),
            message: t('app.confirmCloseDirtyTabsMessage', {
              count: dirtyCount,
              total: targets.length,
            }),
            confirmLabel: t('app.closeConfirm'),
            danger: true,
          });
          if (!confirmed) return;
        }
        for (const tab of targets) {
          void recoveryService.remove(tab.id).catch(() => undefined);
          closeTab(tab.id);
        }
      })();
    },
    [closeTab, t, tabs],
  );

  const handleRevealInSidebar = useCallback(
    (filePath: string) => {
      const parent = parentDirOf(filePath);
      if (parent) {
        setSidebarRoot(parent);
        void refreshWorkspaceTree(parent);
      }
      const matchingTab = tabs.find((tab) => tab.filePath?.toLowerCase() === filePath.toLowerCase());
      if (matchingTab && matchingTab.id !== activeTabId) {
        handleSelectTab(matchingTab.id);
      }
    },
    [activeTabId, handleSelectTab, refreshWorkspaceTree, setSidebarRoot, tabs],
  );

  const handleCopyText = useCallback((text: string) => {
    void copyTextToClipboard(text).catch(() => setLastError(t('app.clipboardCopyFailed')));
  }, [setLastError, t]);

  const handleCopyAs = useCallback(
    async (format: CopyAsFormat) => {
      const selection = editorRef.current?.getSelectionContent?.();
      if (!selection) {
        setLastError(t('app.copyNeedsSelection'));
        return;
      }
      try {
        const payload = await buildCopyAsPayload({
          format,
          markdown: selection.markdown,
          html: selection.html,
          resolveImageSrc: resolveImageDataUrl,
          extensions,
        });
        if (format === 'html' && payload.html) {
          const written = await writeClipboardWithImage({
            html: payload.html,
            plainText: payload.plainText,
            png: payload.png,
            imageOnly: payload.imageOnly,
          });
          if (!written) throw new Error(t('app.richClipboardUnsupported'));
        } else {
          await copyTextToClipboard(payload.plainText);
        }
        setLastError(null);
      } catch (error) {
        setLastError(error instanceof Error ? error.message : t('app.clipboardCopyFailed'));
      }
    },
    [extensions, resolveImageDataUrl, setLastError, t],
  );

  useEffect(() => {
    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      setContextMenu(null);

      const target = event.target instanceof Element ? event.target : null;
      let host: Element | null = target;
      let kind: ContextMenuTarget = 'global';
      while (host) {
        const declared = host.getAttribute('data-context-menu') as ContextMenuTarget | null;
        if (declared) {
          kind = declared;
          break;
        }
        host = host.parentElement;
      }
      // Search/find/dialog inputs need clipboard actions rather than the
      // surrounding panel's menu, while the editor keeps its richer menu.
      if (
        target?.closest('input, textarea, [contenteditable="true"]') &&
        (kind === 'global' || kind === 'tree-blank' || kind === 'tab-blank')
      ) {
        kind = 'text-input';
        host = null;
      }

      const path = host?.getAttribute('data-node-path') ?? null;
      const info: ContextMenuTargetInfo = {
        target: kind,
        node: path
          ? {
              path,
              name: host?.getAttribute('data-node-name') ?? '',
              isDir: host?.getAttribute('data-node-is-dir') === 'true',
            }
          : undefined,
        tabId: host?.getAttribute('data-tab-id') ?? undefined,
        href: target?.closest('a[href]')?.getAttribute('href') ?? null,
        assetPath: host?.getAttribute('data-asset-path') ?? undefined,
        assetName: host?.getAttribute('data-asset-name') ?? undefined,
        assetReferenced: host?.getAttribute('data-asset-referenced') === 'true',
      };

      const items = buildAppContextMenuItems(
        info,
        {
          mode: activeTab.mode,
          sidebarRoot,
          activeFilePath: activeTab.filePath,
          tabs,
          hasSelection: Boolean(editorRef.current?.getSelectionContent?.()),
        },
        {
          onOpenFile: (filePath) => void openFileWithNavigation(filePath),
          onOpenFileDialog: () => void handleOpen(),
          onCreateFile: (dir) => sidebarPanelRef.current?.startCreateFile(dir),
          onCreateFolder: (dir) => sidebarPanelRef.current?.startCreateFolder(dir),
          onRenameEntry: (node) => sidebarPanelRef.current?.startRename(node),
          onDeleteEntry: (node) => void handleDeleteEntry(node),
          onRenameImage: (path) => sidebarPanelRef.current?.startImageRename(path),
          onDeleteImage: (path, fileName) => sidebarPanelRef.current?.deleteImageAsset(path, fileName),
          onImportImage: () => sidebarPanelRef.current?.importImageAsset(),
          onRefreshImages: () => sidebarPanelRef.current?.refreshImageAssets(),
          onRefreshWorkspace: () => void refreshWorkspaceTree(),
          onOpenWorkspace: () => void handleOpenWorkspace(),
          onRevealInSidebar: handleRevealInSidebar,
          onCloseTab: handleCloseTab,
          onCloseOtherTabs: (tabId) => handleCloseTabs((tab) => tab.id !== tabId),
          onCloseAllTabs: () => handleCloseTabs(() => true),
          onNewTab: handleNew,
          onOpenLink: (href) => void handleOpenLink(href),
          onEditCommand: handleEditCommand,
          onCopyAs: (format) => void handleCopyAs(format),
          onOpenFind: () => setFindOpen(true),
          onInsertImage: () => void handleInsertImage(),
          onInsertFrontMatter: handleInsertFrontMatter,
          onInsertFootnote: handleInsertFootnote,
          onSave: () => void handleSave(),
          onSaveAs: () => void handleSaveAs(),
          onExport: () => setExportOpen(true),
          onSwitchMode: (mode) => void handleSwitchMode(mode),
          onToggleSidebar: toggleSidebar,
          onToggleOutline: toggleOutline,
          onToggleFocusMode: () => setFocusMode((v) => !v),
          onShowShortcuts: () => setShortcutsOpen(true),
          onCopyText: handleCopyText,
        },
        language,
      );
      if (items.length > 0) {
        setContextMenu({ x: event.clientX, y: event.clientY, items });
      }
    };

    window.addEventListener('contextmenu', onContextMenu);
    return () => window.removeEventListener('contextmenu', onContextMenu);
  }, [
    activeTab.filePath,
    activeTab.mode,
    handleCloseTab,
    handleCloseTabs,
    handleCopyAs,
    handleCopyText,
    handleDeleteEntry,
    handleEditCommand,
    handleInsertImage,
    handleInsertFrontMatter,
    handleInsertFootnote,
    handleNew,
    handleOpen,
    handleOpenLink,
    handleOpenWorkspace,
    handleRevealInSidebar,
    handleSave,
    handleSaveAs,
    handleSwitchMode,
    language,
    openFileWithNavigation,
    refreshWorkspaceTree,
    sidebarRoot,
    tabs,
    toggleOutline,
    toggleSidebar,
  ]);

  const commandHandlers = useMemo<Record<string, () => void>>(
    () => ({
      'file.new': handleNew,
      'file.open': () => void handleOpen(),
      'file.openWorkspace': () => void handleOpenWorkspace(),
      'file.quickOpen': handleToggleQuickOpen,
      'file.save': () => void handleSave(),
      'file.saveAs': () => void handleSaveAs(),
      'file.export': () => setExportOpen(true),
      'file.closeTab': () => handleCloseTab(activeTab.id),
      'file.loadSample': handleLoadSample,
      'file.history': handleOpenHistory,
      'edit.undo': handleEditorUndo,
      'edit.redo': handleEditorRedo,
      'edit.find': () => setFindOpen(true),
      'edit.findNext': () => jumpToMatch(activeMatchIdx + 1),
      'edit.findPrev': () => jumpToMatch(activeMatchIdx - 1),
      'edit.toggleMode': () =>
        void handleSwitchMode(activeTab.mode === 'wysiwyg' ? 'source' : 'wysiwyg'),
      'edit.insertImage': () => void handleInsertImage(),
      'edit.insertFrontMatter': handleInsertFrontMatter,
      'edit.insertFootnote': handleInsertFootnote,
      'edit.copyAsHtml': () => void handleCopyAs('html'),
      'edit.copyAsMarkdown': () => void handleCopyAs('markdown'),
      'edit.copyAsPlainText': () => void handleCopyAs('plain'),
      'view.toggleSidebar': toggleSidebar,
      'view.toggleOutline': toggleOutline,
      'view.toggleFocus': () => setFocusMode((v) => !v),
      'view.typewriterMode': () => setTypewriterMode((v) => !v),
      'view.mermaidPreview': () => setMermaidOpen(true),
      'view.healthCheck': handleOpenHealthCheck,
      'view.typographyCheck': handleOpenTypographyCheck,
      'view.themeSystem': () => setTheme('system'),
      'view.themeLight': () => setTheme('light'),
      'view.themeDark': () => setTheme('dark'),
      'app.settings': () => setSettingsOpen(true),
      'app.shortcuts': () => setShortcutsOpen(true),
      'app.commandPalette': handleToggleCommandPalette,
      'nav.back': handleNavigateBack,
      'nav.forward': handleNavigateForward,
    }),
    [
      activeMatchIdx,
      activeTab.id,
      activeTab.mode,
      handleCloseTab,
      handleCopyAs,
      handleEditorRedo,
      handleEditorUndo,
      handleInsertFrontMatter,
      handleInsertFootnote,
      handleInsertImage,
      handleLoadSample,
      handleNavigateBack,
      handleNavigateForward,
      handleNew,
      handleOpen,
      handleOpenWorkspace,
      handleOpenHealthCheck,
      handleOpenTypographyCheck,
      handleOpenHistory,
      handleSwitchMode,
      handleToggleCommandPalette,
      handleToggleQuickOpen,
      handleSave,
      handleSaveAs,
      jumpToMatch,
      setTheme,
      toggleOutline,
      toggleSidebar,
    ],
  );
  const commandHandlersRef = useRef(commandHandlers);
  commandHandlersRef.current = commandHandlers;

  const canNavigateBack = canGoBack(navigationHistory);
  const canNavigateForward = canGoForward(navigationHistory);

  const commandPaletteCommands = useMemo(
    () =>
      buildCommandPaletteCommands({
        keybindings,
        language,
        context: {
          hasActiveDocument: Boolean(activeTab),
          hasFilePath: Boolean(activeTab.filePath),
          findOpen,
          hasSelection: hasEditorSelection,
          canNavigateBack,
          canNavigateForward,
        },
      }),
    [activeTab, canNavigateBack, canNavigateForward, findOpen, hasEditorSelection, keybindings, language],
  );

  const handleExecuteCommandPaletteCommand = useCallback(
    (commandId: string) => {
      setCommandPaletteOpen(false);
      const handler = commandHandlersRef.current[commandId];
      if (!handler) {
        setLastError(t('app.commandUnavailable', { commandId }));
        return;
      }
      handler();
      if (COMMAND_PALETTE_EDITOR_FOCUS_COMMANDS.has(commandId)) {
        restoreEditorFocus();
      }
    },
    [restoreEditorFocus, setLastError, t],
  );

  useEffect(() => {
    const tracker = compositionTrackerRef.current;
    const handleStart = () => tracker.handleStart();
    const handleEnd = () => tracker.handleEnd();
    const handleReset = () => tracker.reset();
    window.addEventListener('compositionstart', handleStart, true);
    window.addEventListener('compositionend', handleEnd, true);
    window.addEventListener('blur', handleReset);
    return () => {
      window.removeEventListener('compositionstart', handleStart, true);
      window.removeEventListener('compositionend', handleEnd, true);
      window.removeEventListener('blur', handleReset);
      tracker.reset();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isImeComposition(event) || compositionTrackerRef.current.isComposing()) return;
      const shortcut = shortcutFromKeyboardEvent(event);
      if (!shortcut) return;
      const command = resolveCommandForShortcut(shortcut, keybindings);
      if (!command) return;

      // While a palette panel is visible only its own toggle shortcut may fire;
      // other global commands would otherwise hijack the focused input.
      if (quickOpenOpen) {
        if (command.id !== 'file.quickOpen') return;
      } else if (commandPaletteOpen) {
        if (command.id !== 'app.commandPalette') return;
      }

      if ((command.id === 'edit.findNext' || command.id === 'edit.findPrev') && !findOpen) return;

      if (command.id === 'edit.undo' || command.id === 'edit.redo') {
        if (event.defaultPrevented) return;
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (target?.closest('input, textarea, select')) return;
      }

      event.preventDefault();
      commandHandlersRef.current[command.id]?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandPaletteOpen, findOpen, keybindings, quickOpenOpen]);

  const editorContentMaxWidth = editorMaxWidth > 0 ? `${editorMaxWidth}px` : 'none';
  const editorStyleVariables = {
    '--editor-content-max-width': editorContentMaxWidth,
    '--editor-font-size': `${defaultFontSize}px`,
    '--editor-line-height': `${editorLineHeight}`,
    '--editor-font-family': bodyFontFamily,
    '--editor-code-font-family': codeFontFamily,
    '--editor-paragraph-spacing': `${paragraphSpacing}`,
  } as CSSProperties;
  const exportTypography = {
    fontSize: defaultFontSize,
    lineHeight: editorLineHeight,
    paragraphSpacing,
    bodyFontFamily,
    codeFontFamily,
  };
  const activeConflictState = getExternalConflictState(activeTab);
  const activeConflictActions = getConflictAvailableActions(activeConflictState);

  return (
    <div
      className={`app-shell ${focusMode ? 'focus-mode' : ''}`}
      style={editorStyleVariables}
    >
      {focusMode && (
        <button
          type="button"
          className="focus-exit-btn"
          onClick={() => setFocusMode(false)}
          title={t('app.focusExitTitle')}
        >
          {t('app.focusExit')}
        </button>
      )}

      {!focusMode && (
        <>
          <MenuBar
            mode={activeTab.mode}
            theme={theme}
            showSidebar={showSidebar}
            showOutline={showOutline}
            editorMaxWidth={editorMaxWidth}
            focusMode={focusMode}
            typewriterMode={typewriterMode}
            recentFiles={recentFiles}
            keybindings={keybindings}
            onNew={handleNew}
            onOpen={() => void handleOpen()}
            onQuickOpen={handleOpenQuickOpen}
            onOpenWorkspace={() => void handleOpenWorkspace()}
            onOpenRecentFile={(p) => void openFileWithNavigation(p)}
            onClearRecentFiles={clearRecentFiles}
            onSave={() => void handleSave()}
            onUndo={handleEditorUndo}
            onRedo={handleEditorRedo}
            onSaveAs={() => void handleSaveAs()}
            onExport={() => setExportOpen(true)}
            onCloseTab={() => handleCloseTab(activeTab.id)}
            onLoadSample={handleLoadSample}
            onOpenFind={() => setFindOpen(true)}
            onInsertImage={() => void handleInsertImage()}
            onInsertFrontMatter={handleInsertFrontMatter}
            onInsertFootnote={handleInsertFootnote}
            onCopyAs={(format) => void handleCopyAs(format)}
            canCopyAs={hasEditorSelection}
            onOpenMermaidPreview={() => setMermaidOpen(true)}
            onSwitchMode={(m) => void handleSwitchMode(m)}
            onToggleSidebar={toggleSidebar}
            onToggleOutline={toggleOutline}
            onSetEditorMaxWidth={setEditorMaxWidth}
            onToggleFocusMode={() => setFocusMode((v) => !v)}
            onToggleTypewriterMode={() => setTypewriterMode((v) => !v)}
            onSetTheme={setTheme}
            onShowShortcuts={() => setShortcutsOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenHistory={handleOpenHistory}
            onOpenHealthCheck={handleOpenHealthCheck}
            onOpenTypographyCheck={handleOpenTypographyCheck}
            onOpenCommandPalette={handleOpenCommandPalette}
            canNavigateBack={canNavigateBack}
            canNavigateForward={canNavigateForward}
            onNavigateBack={handleNavigateBack}
            onNavigateForward={handleNavigateForward}
          />

          <Toolbar
            mode={activeTab.mode}
            theme={theme}
            showSidebar={showSidebar}
            showOutline={showOutline}
            focusMode={focusMode}
            typewriterMode={typewriterMode}
            dirty={activeTab.dirty}
            keybindings={keybindings}
            onNew={handleNew}
            onOpen={() => void handleOpen()}
            onSave={() => void handleSave()}
            onOpenFind={() => setFindOpen(true)}
            onInsertImage={() => void handleInsertImage()}
            onOpenExport={() => setExportOpen(true)}
            onOpenMermaidPreview={() => setMermaidOpen(true)}
            onSwitchMode={(m) => void handleSwitchMode(m)}
            onToggleSidebar={toggleSidebar}
            onToggleOutline={toggleOutline}
            onToggleFocusMode={() => setFocusMode((v) => !v)}
            onToggleTypewriterMode={() => setTypewriterMode((v) => !v)}
            onCycleTheme={handleCycleTheme}
            onOpenSettings={() => setSettingsOpen(true)}
            canNavigateBack={canNavigateBack}
            canNavigateForward={canNavigateForward}
            onNavigateBack={handleNavigateBack}
            onNavigateForward={handleNavigateForward}
          />
        </>
      )}

      {activeTab.externalModified && (
        <div className="notice warning external-banner">
          <span>
            {activeConflictState === 'conflict'
              ? t('app.conflictDirtyBanner')
              : t('app.conflictBanner')}
          </span>
          <div className="external-banner-actions">
            {activeConflictActions.includes('view-diff') && (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setConflictDiffOpen(true)}
              >
                {t('app.viewDiff')}
              </button>
            )}
            {activeConflictActions.includes('save-as-copy') && (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => void handleConflictSaveAsCopy()}
              >
                {t('app.saveAsCopy')}
              </button>
            )}
            {activeConflictActions.includes('overwrite-disk') && (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => void handleOverwriteExternal()}
              >
                {t('app.overwriteDiskAction')}
              </button>
            )}
            {activeConflictActions.includes('reload-disk') && (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => void handleReloadExternal()}
              >
                {activeConflictState === 'conflict'
                  ? t('app.reloadFromDiskDiscard')
                  : t('app.reloadFromDisk')}
              </button>
            )}
            {activeConflictActions.includes('keep-current') && (
              <button
                type="button"
                className="secondary-btn"
                title={t('app.keepCurrentTitle')}
                onClick={() => void handleIgnoreExternal()}
              >
                {t('app.keepCurrent')}
              </button>
            )}
          </div>
        </div>
      )}

      {(lastError || warnings.length > 0) && (
        <div className={lastError ? 'notice error' : 'notice warning'}>
          {lastError ? (
            <span>{t('app.errorPrefix')}{lastError}</span>
          ) : (
            <span>{t('app.exportWarningsPrefix')}{warnings.join(' | ')}</span>
          )}
        </div>
      )}

      {exportNotice && (
        <div className="notice success export-notice" role="status">
          <span className="export-notice-message">{exportNotice.message}</span>
          {exportNotice.path ? (
            <span className="export-notice-path">{exportNotice.path}</span>
          ) : null}
          {exportNotice.warnings && exportNotice.warnings.length > 0 ? (
            <span className="export-notice-warnings">
              {t('app.exportWarningsPrefix')}{exportNotice.warnings.join(' | ')}
            </span>
          ) : null}
          <button
            type="button"
            className="export-notice-close"
            onClick={() => setExportNotice(null)}
            aria-label={t('app.dismissExportNotice')}
          >
            {t('common.close')}
          </button>
        </div>
      )}

      {healthJumpHint && (
        <div className="notice" role="status">
          {healthJumpHint}
        </div>
      )}

      {typographyJumpHint && (
        <div className="notice" role="status">
          {typographyJumpHint}
        </div>
      )}

      <div className="workbench">
        {!focusMode && showSidebar && (
          <>
            <SidebarPanel
              ref={sidebarPanelRef}
              width={sidebarWidth}
              workspacePath={sidebarRoot}
              tree={workspaceTree}
              activeFilePath={activeTab.filePath}
              activeMarkdown={activeTab.content}
              openDocuments={tabs
                .filter((tab) => tab.filePath && isSameOrDescendantPath(tab.filePath, sidebarRoot))
                .map((tab) => ({
                  path: tab.filePath as string,
                  dirty: tab.dirty,
                  externalModified: tab.externalModified,
                }))}
              onWorkspaceDocumentsUpdated={async (updates: WorkspaceMarkdownUpdate[]) => {
                for (const update of updates) {
                  const openedTabs = useDocumentStore.getState().tabs.filter(
                    (tab) => tab.filePath?.toLowerCase() === update.path.toLowerCase(),
                  );
                  if (openedTabs.length === 0) continue;
                  let mtime: number | null = null;
                  try {
                    mtime = await fileService.getFileMtime(update.path);
                  } catch {
                    // Keep the rewritten content visible, but flag the tab if its new disk version cannot be verified.
                  }
                  for (const tab of openedTabs) {
                    reloadTabContent(tab.id, update.updatedContent, mtime);
                    if (mtime === null) setTabExternalModified(tab.id, true);
                    await recoveryService.remove(tab.id);
                  }
                }
              }}
              onOpenWorkspace={() => void handleOpenWorkspace()}
              onRefreshWorkspace={() => refreshWorkspaceTree()}
              onSelectFile={(p) => void openFileWithNavigation(p, { updateSidebarRoot: false })}
              onSelectSearchResult={(result, query, options) =>
                void handleSelectWorkspaceSearchResult(result, query, options)
              }
              onSearchWorkspaceContent={handleSearchWorkspaceContent}
              onCommitCreateFile={handleCommitCreateFile}
              onCommitCreateFolder={handleCommitCreateFolder}
              onCommitRenameEntry={handleCommitRenameEntry}
              onMoveEntry={handleMoveEntry}
              onDeleteEntry={(node) => void handleDeleteEntry(node)}
              onClose={toggleSidebar}
            />
            <ResizeHandle direction="left" onResize={resizeSidebarBy} />
          </>
        )}

        <div className="editor-column">
          {!focusMode && (
            <TabBar
              tabs={tabs}
              activeTabId={activeTabId}
              onSelectTab={handleSelectTab}
              onCloseTab={handleCloseTab}
              onNewTab={handleNew}
            />
          )}

          <FindReplaceBar
            open={findOpen}
            query={findQuery}
            replacement={replaceText}
            caseSensitive={caseSensitive}
            wholeWord={wholeWord}
            matchCount={findResultsAreCurrent ? findResultCount : 0}
            activeMatchIndex={activeMatchIdx}
            onQueryChange={handleFindQueryChange}
            onReplacementChange={setReplaceText}
            onToggleCaseSensitive={handleToggleCaseSensitive}
            onToggleWholeWord={handleToggleWholeWord}
            onNext={() => jumpToMatch(activeMatchIdx + 1)}
            onPrev={() => jumpToMatch(activeMatchIdx - 1)}
            onReplaceOne={handleReplaceOne}
            onReplaceAll={handleReplaceAll}
            onClose={handleCloseFind}
          />

          <main
            className={`editor-workspace ${typewriterMode ? 'typewriter-mode' : ''}`}
            data-context-menu="editor"
            onPaste={(e) => void handleWorkspacePaste(e)}
          >
            {activeTab.mode === 'wysiwyg' && (
              <WysiwygEditor
                key={`w-${activeTab.id}`}
                ref={editorRef}
                initialValue={editorInitialValue}
                docVersion={activeTab.editorVersion}
                onReady={handleEditorReady}
                typewriterMode={typewriterMode}
                autoPairPunctuation={autoPairPunctuation}
                wrapSelectionWithPair={wrapSelectionWithPair}
                paragraphFocusMode={paragraphFocusMode}
                paragraphFocusDimLevel={paragraphFocusDimLevel}
                sentenceFocusHighlight={sentenceFocusHighlight}
                extensions={extensions}
                onUploadImage={handleUploadWysiwygImage}
                onImportRemoteImage={handleImportRemoteImage}
                proxyImageUrl={proxyImageUrl}
                resolveImageDataUrl={resolveImageDataUrl}
                onOpenLink={(href) => void handleOpenLink(href)}
                onChange={handleEditorChange}
                onSelectionChange={setSelectionStats}
                onSelectionPresenceChange={setHasEditorSelection}
                onScrollProgress={handleEditorScrollAnchor}
                onCursorHeadingIndex={handleCursorHeadingIndex}
              />
            )}
            {activeTab.mode === 'source' && (
              <SourceEditor
                key={`s-${activeTab.id}`}
                ref={editorRef}
                initialValue={editorInitialValue}
                docVersion={activeTab.editorVersion}
                theme={resolvedTheme}
                typewriterMode={typewriterMode}
                findActive={findOpen}
                autoPairPunctuation={autoPairPunctuation}
                wrapSelectionWithPair={wrapSelectionWithPair}
                paragraphFocusMode={paragraphFocusMode}
                paragraphFocusDimLevel={paragraphFocusDimLevel}
                sentenceFocusHighlight={sentenceFocusHighlight}
                extensions={extensions}
                onOpenLink={(href) => void handleOpenLink(href)}
                onReady={handleEditorReady}
                onChange={handleEditorChange}
                onSelectionChange={setSelectionStats}
                onSelectionPresenceChange={setHasEditorSelection}
                onScrollProgress={handleEditorScrollAnchor}
                onCursorLineChange={handleCursorLineChange}
              />
            )}
            {activeTab.mode === 'split' && (
              <div className="split-pane">
                <div className="split-pane-left">
                  <SourceEditor
                    key={`sp-${activeTab.id}`}
                    ref={editorRef}
                    initialValue={editorInitialValue}
                    docVersion={activeTab.editorVersion}
                    theme={resolvedTheme}
                    typewriterMode={typewriterMode}
                    findActive={findOpen}
                    autoPairPunctuation={autoPairPunctuation}
                    wrapSelectionWithPair={wrapSelectionWithPair}
                    paragraphFocusMode={paragraphFocusMode}
                    paragraphFocusDimLevel={paragraphFocusDimLevel}
                    sentenceFocusHighlight={sentenceFocusHighlight}
                    extensions={extensions}
                    onOpenLink={(href) => void handleOpenLink(href)}
                    onReady={handleEditorReady}
                    onChange={handleEditorChange}
                    onSelectionChange={setSelectionStats}
                    onSelectionPresenceChange={setHasEditorSelection}
                    onScrollProgress={handleSourceScrollProgress}
                    onCursorLineChange={handleCursorLineChange}
                  />
                </div>
                <div className="split-pane-right">
                  <WysiwygEditor
                    ref={splitPreviewEditorRef}
                    initialValue={splitPreviewMarkdown}
                    docVersion={activeTab.editorVersion}
                    extensions={extensions}
                    proxyImageUrl={proxyImageUrl}
                    resolveImageDataUrl={resolveImageDataUrl}
                    onOpenLink={(href) => void handleOpenLink(href)}
                    onScrollProgress={handlePreviewScrollProgress}
                    readOnly
                  />
                </div>
              </div>
            )}
          </main>
        </div>

        {!focusMode && showOutline && (
          <>
            <ResizeHandle direction="right" onResize={resizeOutlineBy} />
            <OutlinePanel
              width={outlineWidth}
              documentKey={activeTab.id}
              items={outlineItems}
              activeHeadingId={
                activeHeadingIndex != null
                  ? outlineItems[Math.min(activeHeadingIndex, outlineItems.length - 1)]?.id ?? null
                  : null
              }
              visibleLevels={outlineVisibleLevels}
              onChangeVisibleLevels={setOutlineVisibleLevels}
              onSelectHeading={handleSelectHeading}
              onClose={toggleOutline}
            />
          </>
        )}
      </div>

      {!focusMode && (
        <StatusBar
          filePath={activeTab.filePath}
          fileName={activeTab.fileName}
          dirty={activeTab.dirty}
          mode={activeTab.mode}
          theme={theme}
          revision={activeTab.revision}
          stats={docStats ?? EMPTY_DOCUMENT_STATS}
          selectionStats={selectionStats}
          showRevision={showRevisionInStatusBar}
        />
      )}

      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      {quickOpenOpen && (
        <QuickOpen
          workspaceTree={workspaceTree}
          workspaceRoot={sidebarRoot}
          recentFiles={recentFiles}
          tabs={tabs}
          activeTabId={activeTab.id}
          onSelect={handleQuickOpenSelect}
          onClose={handleCloseQuickOpen}
        />
      )}

      {commandPaletteOpen && (
        <CommandPalette
          commands={commandPaletteCommands}
          onExecute={handleExecuteCommandPaletteCommand}
          onClose={handleCloseCommandPalette}
        />
      )}

      <DocumentHistoryDialog
        open={historyDialogOpen}
        filePath={activeTab.filePath}
        currentContent={editorRef.current?.getMarkdown() ?? activeTab.content}
        onClose={() => setHistoryDialogOpen(false)}
        onRestore={handleHistoryRestore}
        onSaveAs={handleHistorySaveAs}
      />

      {healthDialogOpen && (
        <HealthCheckDialog
          open
          filePath={activeTab.filePath}
          markdown={editorRef.current?.getMarkdown() ?? activeTab.content}
          workspacePath={sidebarRoot}
          openDocuments={tabs.flatMap((tab) => {
            if (!tab.filePath) return [];
            return [
              {
                path: tab.filePath,
                content:
                  tab.id === activeTab.id
                    ? (editorRef.current?.getMarkdown() ?? tab.content)
                    : tab.content,
              },
            ];
          })}
          onClose={() => setHealthDialogOpen(false)}
          onJump={(issue) => void handleHealthJump(issue)}
        />
      )}

      {typographyDialogOpen && (
        <TypographyCheckDialog
          open
          markdown={editorRef.current?.getMarkdown() ?? activeTab.content}
          typographyEnabled={typographyEnabled}
          rules={typographyRules}
          checkCodeBlocks={typographyCheckCodeBlocks}
          onToggleEnabled={setTypographyEnabled}
          onToggleRule={setTypographyRule}
          onToggleCheckCodeBlocks={setTypographyCheckCodeBlocks}
          onClose={() => setTypographyDialogOpen(false)}
          onJump={handleTypographyJump}
          onApply={handleTypographyApply}
        />
      )}

      <ConflictDiffDialog
        open={conflictDiffOpen && activeTab.externalModified}
        filePath={activeTab.filePath}
        fileName={activeTab.fileName}
        localContent={editorRef.current?.getMarkdown() ?? activeTab.content}
        lastSavedAt={activeTab.lastSavedAt}
        actions={activeConflictActions}
        onClose={() => setConflictDiffOpen(false)}
        onReloadDisk={() => void handleReloadExternal()}
        onOverwriteDisk={() => void handleOverwriteExternal()}
        onSaveAsCopy={() => void handleConflictSaveAsCopy()}
      />

      <ModeSwitchPreviewDialog
        open={modeSwitchDialog.open}
        fileName={activeTab.fileName}
        originalMarkdown={modeSwitchDialog.originalMarkdown}
        loading={modeSwitchDialog.loading}
        preview={modeSwitchDialog.preview}
        skippedLargeDocument={modeSwitchDialog.skippedLargeDocument}
        error={modeSwitchDialog.error}
        dontAskAgain={modeSwitchDontAskAgain}
        onDontAskAgainChange={setModeSwitchDontAskAgain}
        onCancel={cancelModeSwitchPreview}
        onContinue={continueModeSwitchPreview}
      />

      <ExportDialog
        open={exportOpen}
        defaultTitle={activeTab.fileName.replace(/\.(md|markdown|mdown|txt)$/i, '')}
        onExportHtml={async (opts) => {
          setExportNotice(null);
          try {
            const current = editorRef.current?.getMarkdown() ?? activeTab.content;
            const exportWarnings: string[] = [];
            const resultPath = await exportService.exportHtml(
              current,
              activeTab.fileName,
              {
                ...opts,
                typography: exportTypography,
                extensions,
              },
              {
                documentPath: activeTab.filePath,
                workspacePath: lastWorkspace,
                onWarning: (message) => {
                  if (!exportWarnings.includes(message)) exportWarnings.push(message);
                },
              },
            );
            if (resultPath === null) {
              setLastError(null);
              return;
            }
            setExportNotice({
              message: t('app.exportSuccessHtml'),
              path: resultPath,
              warnings: exportWarnings,
            });
            setLastError(null);
          } catch (error) {
            setLastError(error instanceof Error ? error.message : t('app.exportHtmlFailed'));
          }
        }}
        onExportPdf={async (opts) => {
          setExportNotice(null);
          try {
            const current = editorRef.current?.getMarkdown() ?? activeTab.content;
            const exportWarnings: string[] = [];
            const resultPath = await exportService.exportPdf(
              current,
              activeTab.fileName,
              {
                title: opts.title,
                theme: 'light',
                includeFrontMatter: opts.includeFrontMatter,
                pageSize: opts.pageSize,
                marginMm: opts.marginMm,
                showPageHeader: opts.showPageHeader,
                includeToc: opts.includeToc,
                tocMaxDepth: opts.tocMaxDepth,
                codeLineNumbers: opts.codeLineNumbers,
                showPageNumbers: opts.showPageNumbers,
                hideFirstPageNumber: opts.hideFirstPageNumber,
                headerTemplate: opts.headerTemplate,
                footerTemplate: opts.footerTemplate,
                typography: exportTypography,
                extensions,
              },
              {
                documentPath: activeTab.filePath,
                workspacePath: lastWorkspace,
                onWarning: (message) => {
                  if (!exportWarnings.includes(message)) exportWarnings.push(message);
                },
              },
            );
            if (resultPath === null) {
              setLastError(null);
              return;
            }
            setExportNotice({
              message: t('app.exportSuccessPdf'),
              path: resultPath,
              warnings: exportWarnings,
            });
            setLastError(null);
          } catch (error) {
            setLastError(error instanceof Error ? error.message : t('app.exportPdfFailed'));
          }
        }}
        onExportPandoc={async (opts) => {
          setExportNotice(null);
          try {
            const current = editorRef.current?.getMarkdown() ?? activeTab.content;
            const resourcePaths: string[] = [];
            if (activeTab.filePath) {
              const separator = Math.max(
                activeTab.filePath.lastIndexOf('/'),
                activeTab.filePath.lastIndexOf('\\'),
              );
              if (separator > 0) {
                resourcePaths.push(activeTab.filePath.slice(0, separator));
              }
            }
            if (lastWorkspace) {
              resourcePaths.push(lastWorkspace);
            }
            const resultPath = await pandocExportService.exportPandoc({
              markdown: current,
              defaultFileName: activeTab.fileName,
              format: opts.format,
              title: opts.title,
              customPath: pandocPath,
              resourcePaths,
              extensions,
              cssPath: opts.cssPath ?? null,
              templatePath: opts.templatePath ?? null,
            });
            if (resultPath) {
              setExportNotice({
                message: t('app.exportSuccessFormat', { format: opts.format.toUpperCase() }),
                path: resultPath,
              });
              setLastError(null);
            }
          } catch (error) {
            setLastError(error instanceof Error ? error.message : t('app.exportPandocFailed'));
          }
        }}
        onClose={() => setExportOpen(false)}
      />

      <MermaidPreviewModal
        open={mermaidOpen}
        markdown={editorRef.current?.getMarkdown() ?? liveMarkdown}
        theme={resolvedTheme}
        onClose={() => setMermaidOpen(false)}
      />

      <ContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />
      <AppDialogHost />
    </div>
  );
}
