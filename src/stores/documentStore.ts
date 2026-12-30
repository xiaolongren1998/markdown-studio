import { create } from 'zustand';
import { markdownAdapter } from '../core/markdown/adapter';
import type { MarkdownExtensionsConfig } from '../core/markdown/extensions';
import type { DocumentState, EditorMode } from '../core/document/types';
import { useSettingsStore } from './settingsStore';
import { translate } from '../i18n';
import type { Language } from '../types/settings';

export interface TabDocument extends DocumentState {
  content: string;
  lastKnownMtime: number | null;
  lastKnownSize: number | null;
  externalModified: boolean;
}

interface DocumentStore {
  tabs: TabDocument[];
  activeTabId: string;
  lastError: string | null;

  createNewTab: (content?: string, filePath?: string | null, mtime?: number | null) => string;
  createRecoveredTab: (content: string, fileName: string) => string;
  openOrActivateFile: (filePath: string, content: string, mtime: number | null) => string;
  switchTab: (targetTabId: string, currentEditorContent?: string) => void;
  closeTab: (targetTabId: string) => void;

  setActiveMode: (mode: EditorMode, committedContent: string) => void;
  applyDefaultModeToUntouchedTab: (mode: EditorMode) => void;
  setActiveContent: (content: string) => void;
  markActiveDirty: (dirty?: boolean) => void;
  markTabDirty: (tabId: string, dirty?: boolean) => void;
  updateTabContent: (tabId: string, content: string) => void;
  markTabSaved: (tabId: string, filePath: string, savedContent: string, savedRevision: number, mtime: number | null) => void;
  setTabExternalModified: (tabId: string, modified: boolean) => void;
  reloadTabContent: (tabId: string, content: string, mtime: number | null) => void;
  updatePathAfterRename: (oldPath: string, newPath: string, isDirectory?: boolean) => void;
  rebasePathsAfterWorkspaceMove: (mappings: Array<{ tabId: string; filePath: string; mtime: number | null }>) => void;
  syncLocalizedDefaults: (language: Language) => void;

  setLastError: (error: string | null) => void;
}

const SUPPORTED_LOCALES: Language[] = ['zh-CN', 'en-US'];

export function getWelcomeMarkdown(language: Language = 'zh-CN'): string {
  return translate(language, 'welcome.markdown');
}

export function getUntitledFileName(language: Language = 'zh-CN'): string {
  return translate(language, 'document.untitledFileName');
}

function isWelcomeMarkdown(content: string): boolean {
  return SUPPORTED_LOCALES.some((locale) => content === getWelcomeMarkdown(locale));
}

function isUntitledFileName(fileName: string): boolean {
  return SUPPORTED_LOCALES.some((locale) => fileName === getUntitledFileName(locale));
}

function hasRecoveredPrefix(fileName: string): boolean {
  return SUPPORTED_LOCALES.some((locale) => fileName.startsWith(translate(locale, 'document.recoveredPrefix')));
}

export const INITIAL_WELCOME_MARKDOWN = getWelcomeMarkdown('zh-CN');
export const INITIAL_UNTITLED_FILE_NAME = getUntitledFileName('zh-CN');

let nextTabSeq = 2;

export function extractFileName(filePath: string | null, language: Language = 'zh-CN'): string {
  if (!filePath) return getUntitledFileName(language);
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || getUntitledFileName(language);
}

export function getActiveTabWarnings(
  tabs: Array<Pick<TabDocument, 'id' | 'content'>>,
  activeTabId: string,
  extensions?: Partial<MarkdownExtensionsConfig> | null,
): string[] {
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0];
  if (!activeTab) return [];
  return markdownAdapter.validate(
    activeTab.content,
    extensions,
    useSettingsStore.getState().language,
  ).warnings;
}

function resolveNewTabMode(): EditorMode {
  return useSettingsStore.getState().defaultMode === 'source' ? 'source' : 'wysiwyg';
}

function createTab(
  content = '',
  filePath: string | null = null,
  mtime: number | null = null,
  mode: EditorMode = resolveNewTabMode(),
): TabDocument {
  const id = `doc-${nextTabSeq++}`;
  return {
    id,
    filePath,
    fileName: extractFileName(filePath, useSettingsStore.getState().language),
    content,
    mode,
    dirty: false,
    revision: 1,
    editorVersion: 1,
    lastSavedAt: null,
    lastKnownMtime: mtime,
    lastKnownSize: new TextEncoder().encode(content).byteLength,
    externalModified: false,
  };
}


function isSameOrDescendantPath(candidatePath: string, rootPath: string): boolean {
  const candidate = candidatePath.replace(/[\\/]+$/, '').toLowerCase();
  const root = rootPath.replace(/[\\/]+$/, '').toLowerCase();
  return candidate === root || candidate.startsWith(`${root}/`) || candidate.startsWith(`${root}\\`);
}

const initialTab: TabDocument = {
  id: 'doc-1',
  filePath: null,
  fileName: INITIAL_UNTITLED_FILE_NAME,
  content: INITIAL_WELCOME_MARKDOWN,
  mode: 'wysiwyg',
  dirty: false,
  revision: 1,
  editorVersion: 1,
  lastSavedAt: null,
  lastKnownMtime: null,
  lastKnownSize: new TextEncoder().encode(INITIAL_WELCOME_MARKDOWN).byteLength,
  externalModified: false,
};

export const useDocumentStore = create<DocumentStore>((set, get) => ({
  tabs: [initialTab],
  activeTabId: initialTab.id,
  lastError: null,

  createNewTab: (content = '', filePath = null, mtime = null) => {
    const newTab = createTab(content, filePath, mtime);
    set((state) => ({
      tabs: [...state.tabs, newTab],
      activeTabId: newTab.id,
      lastError: null,
    }));
    return newTab.id;
  },

  createRecoveredTab: (content, fileName) => {
    // Tab sequence IDs restart from doc-1 on every application launch. A recovered
    // snapshot must use a globally unique ID so migrating it cannot overwrite and
    // then delete the original snapshot when both IDs happen to be identical.
    const recoveredId = `recovered-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
    const recoveredPrefix = translate(useSettingsStore.getState().language, 'document.recoveredPrefix');
    const recovered = {
      ...createTab(content),
      id: recoveredId,
      fileName: hasRecoveredPrefix(fileName) ? fileName : `${recoveredPrefix}${fileName}`,
      dirty: true,
    };
    set((state) => ({
      tabs: [...state.tabs, recovered],
      activeTabId: recovered.id,
      lastError: null,
    }));
    return recovered.id;
  },

  openOrActivateFile: (filePath, content, mtime) => {
    const { tabs, activeTabId } = get();
    const existing = tabs.find((t) => t.filePath === filePath);
    if (existing) {
      set({ activeTabId: existing.id, lastError: null });
      return existing.id;
    }

    const active = tabs.find((t) => t.id === activeTabId);
    const isInitialUntouched =
      tabs.length === 1 &&
      active &&
      active.filePath === null &&
      !active.dirty &&
      (active.content === '' || isWelcomeMarkdown(active.content));

    if (isInitialUntouched && active) {
      set({
        tabs: [
          {
            ...active,
            filePath,
            fileName: extractFileName(filePath),
            content,
            dirty: false,
            revision: active.revision + 1,
            editorVersion: active.editorVersion + 1,
            lastKnownMtime: mtime,
            lastKnownSize: new TextEncoder().encode(content).byteLength,
            externalModified: false,
          },
        ],
        lastError: null,
      });
      return active.id;
    }

    const newTab = createTab(content, filePath, mtime);
    set((state) => ({
      tabs: [...state.tabs, newTab],
      activeTabId: newTab.id,
      lastError: null,
    }));
    return newTab.id;
  },

  switchTab: (targetTabId, currentEditorContent) => {
    const { activeTabId, tabs } = get();
    if (targetTabId === activeTabId) return;
    set({
      tabs: tabs.map((tab) =>
        tab.id === activeTabId && currentEditorContent !== undefined
          ? { ...tab, content: currentEditorContent }
          : tab,
      ),
      activeTabId: targetTabId,
      lastError: null,
    });
  },

  closeTab: (targetTabId) => {
    const { tabs, activeTabId } = get();
    const index = tabs.findIndex((t) => t.id === targetTabId);
    if (index === -1) return;

    const remaining = tabs.filter((t) => t.id !== targetTabId);
    if (remaining.length === 0) {
      const fresh = createTab('');
      set({ tabs: [fresh], activeTabId: fresh.id, lastError: null });
      return;
    }

    let nextActiveId = activeTabId;
    if (targetTabId === activeTabId) {
      const fallbackIndex = Math.min(index, remaining.length - 1);
      nextActiveId = remaining[fallbackIndex].id;
    }
    set({ tabs: remaining, activeTabId: nextActiveId, lastError: null });
  },

  setActiveMode: (mode, committedContent) =>
    set((state) => ({
      tabs: state.tabs.map((tab) => {
        if (tab.id !== state.activeTabId) return tab;

        const contentChanged = tab.content !== committedContent;
        return {
          ...tab,
          mode,
          content: committedContent,
          dirty: tab.dirty || contentChanged,
          revision: contentChanged ? tab.revision + 1 : tab.revision,
          editorVersion: tab.editorVersion + 1,
        };
      }),
    })),

  applyDefaultModeToUntouchedTab: (mode) => {
    const { tabs, activeTabId } = get();
    if (tabs.length !== 1) return;
    const tab = tabs[0];
    if (
      tab.id !== activeTabId ||
      tab.filePath !== null ||
      tab.dirty ||
      tab.mode === mode ||
      (tab.content !== '' && !isWelcomeMarkdown(tab.content))
    ) {
      return;
    }
    set({
      tabs: [{ ...tab, mode, editorVersion: tab.editorVersion + 1 }],
    });
  },

  setActiveContent: (content) =>
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === state.activeTabId
          ? { ...tab, content, revision: tab.revision + 1, editorVersion: tab.editorVersion + 1 }
          : tab,
      ),
    })),

  markActiveDirty: (dirty = true) =>
    get().markTabDirty(get().activeTabId, dirty),

  markTabDirty: (tabId, dirty = true) =>
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === tabId
          ? { ...tab, dirty, revision: dirty ? tab.revision + 1 : tab.revision }
          : tab,
      ),
    })),

  updateTabContent: (tabId, content) =>
    set((state) => {
      const target = state.tabs.find((tab) => tab.id === tabId);
      if (!target || target.content === content) return state;

      return {
        tabs: state.tabs.map((tab) =>
          tab.id === tabId
            ? { ...tab, content, dirty: true, revision: tab.revision + 1 }
            : tab,
        ),
      };
    }),

  markTabSaved: (tabId, filePath, savedContent, savedRevision, mtime) =>
    set((state) => ({
      tabs: state.tabs.map((tab) => {
        if (tab.id !== tabId) return tab;
        const unchangedSinceSave = tab.revision === savedRevision;
        return {
          ...tab,
          filePath,
          fileName: extractFileName(filePath),
          content: unchangedSinceSave ? savedContent : tab.content,
          dirty: !unchangedSinceSave,
          lastSavedAt: Date.now(),
          lastKnownMtime: mtime,
          lastKnownSize: new TextEncoder().encode(savedContent).byteLength,
          externalModified: false,
        };
      }),
      lastError: null,
    })),

  setTabExternalModified: (tabId, externalModified) =>
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === tabId ? { ...tab, externalModified } : tab,
      ),
    })),

  reloadTabContent: (tabId, content, mtime) =>
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === tabId
          ? {
              ...tab,
              content,
              dirty: false,
              revision: tab.revision + 1,
              editorVersion: tab.editorVersion + 1,
              lastKnownMtime: mtime,
              lastKnownSize: new TextEncoder().encode(content).byteLength,
              externalModified: false,
            }
          : tab,
      ),
    })),

  updatePathAfterRename: (oldPath, newPath, isDirectory = false) =>
    set((state) => ({
      tabs: state.tabs.map((tab) => {
        if (!tab.filePath) return tab;
        const matches = isDirectory
          ? isSameOrDescendantPath(tab.filePath, oldPath)
          : tab.filePath.toLowerCase() === oldPath.toLowerCase();
        if (!matches) return tab;

        const suffix = tab.filePath.slice(oldPath.length);
        const nextPath = isDirectory && suffix
          ? `${newPath.replace(/[\\/]+$/, '')}${suffix}`
          : newPath;
        return { ...tab, filePath: nextPath, fileName: extractFileName(nextPath) };
      }),
    })),

  rebasePathsAfterWorkspaceMove: (mappings) => {
    const byTabId = new Map(mappings.map((mapping) => [mapping.tabId, mapping]));
    set((state) => ({
      tabs: state.tabs.map((tab) => {
        const mapping = byTabId.get(tab.id);
        if (!mapping) return tab;
        const changedOnDisk = tab.lastKnownMtime !== null && mapping.mtime !== null && mapping.mtime !== tab.lastKnownMtime;
        return {
          ...tab,
          filePath: mapping.filePath,
          fileName: extractFileName(mapping.filePath),
          lastKnownMtime: changedOnDisk ? tab.lastKnownMtime : mapping.mtime,
          externalModified: changedOnDisk,
        };
      }),
    }));
  },

  syncLocalizedDefaults: (language) => {
    const nextUntitled = getUntitledFileName(language);
    const nextWelcome = getWelcomeMarkdown(language);
    const nextWelcomeBytes = new TextEncoder().encode(nextWelcome).byteLength;
    set((state) => {
      let changed = false;
      const tabs = state.tabs.map((tab) => {
        let next = tab;
        if (tab.filePath === null && isUntitledFileName(tab.fileName) && tab.fileName !== nextUntitled) {
          next = { ...next, fileName: nextUntitled };
          changed = true;
        }
        if (isWelcomeMarkdown(next.content) && next.content !== nextWelcome) {
          next = {
            ...next,
            content: nextWelcome,
            revision: next.revision + 1,
            editorVersion: next.editorVersion + 1,
            lastKnownSize: nextWelcomeBytes,
          };
          changed = true;
        }
        return next;
      });
      return changed ? { tabs } : state;
    });
  },

  setLastError: (lastError) => set({ lastError }),
}));
