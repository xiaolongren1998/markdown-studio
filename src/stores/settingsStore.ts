import { create } from 'zustand';
import { settingsService } from '../services/storage-service/settingsService';
import { DEFAULT_SETTINGS, type AppSettings, type ThemeMode, type WindowState } from '../types/settings';

interface SettingsStore extends AppSettings {
  hydrated: boolean;
  resolvedTheme: 'light' | 'dark';
  hydrate: () => Promise<void>;
  setTheme: (theme: ThemeMode) => void;
  setResolvedTheme: (resolved: 'light' | 'dark') => void;
  toggleSidebar: () => void;
  toggleOutline: () => void;
  setSidebarWidth: (width: number) => void;
  setOutlineWidth: (width: number) => void;
  resizeSidebarBy: (delta: number) => void;
  resizeOutlineBy: (delta: number) => void;
  setEditorMaxWidth: (width: number) => void;
  setLastWorkspace: (path: string) => void;
  setSidebarRoot: (path: string) => void;
  setSidebarRootFromDocument: (filePath: string) => void;
  addRecentFile: (path: string) => void;
  clearRecentFiles: () => void;
  setOpenFiles: (paths: string[], activePath: string | null) => void;
  updateWindowState: (patch: Partial<WindowState>) => void;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;

function buildPayload(s: SettingsStore): AppSettings {
  return {
    theme: s.theme,
    defaultMode: s.defaultMode,
    showSidebar: s.showSidebar,
    showOutline: s.showOutline,
    sidebarWidth: s.sidebarWidth,
    outlineWidth: s.outlineWidth,
    editorMaxWidth: s.editorMaxWidth,
    autoSave: s.autoSave,
    autoSaveDelay: s.autoSaveDelay,
    defaultFontSize: s.defaultFontSize,
    lastWorkspace: s.lastWorkspace,
    sidebarRoot: s.sidebarRoot,
    recentFiles: s.recentFiles,
    openFiles: s.openFiles,
    activeFilePath: s.activeFilePath,
    window: s.window,
  };
}

function scheduleSave(getState: () => SettingsStore): void {
  if (saveTimer !== null) {
    globalThis.clearTimeout(saveTimer);
  }
  saveTimer = globalThis.setTimeout(() => {
    saveTimer = null;
    void settingsService.save(buildPayload(getState()));
  }, 200);
}

export async function flushSettingsSave(): Promise<void> {
  if (saveTimer !== null) {
    globalThis.clearTimeout(saveTimer);
    saveTimer = null;
  }
  const s = useSettingsStore.getState();
  if (s.hydrated) {
    await settingsService.save(buildPayload(s));
  }
}

export function resolveSystemTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  ...DEFAULT_SETTINGS,
  hydrated: false,
  resolvedTheme: resolveSystemTheme(DEFAULT_SETTINGS.theme),

  hydrate: async () => {
    const loaded = await settingsService.load();
    set({
      ...loaded,
      hydrated: true,
      resolvedTheme: resolveSystemTheme(loaded.theme),
    });
  },

  setTheme: (theme) => {
    set({
      theme,
      resolvedTheme: resolveSystemTheme(theme),
    });
    scheduleSave(get);
  },

  setResolvedTheme: (resolvedTheme) => set({ resolvedTheme }),

  toggleSidebar: () => {
    set((state) => ({ showSidebar: !state.showSidebar }));
    scheduleSave(get);
  },

  toggleOutline: () => {
    set((state) => ({ showOutline: !state.showOutline }));
    scheduleSave(get);
  },

  setSidebarWidth: (width) => {
    const clamped = Math.max(180, Math.min(420, Math.round(width)));
    set({ sidebarWidth: clamped });
    scheduleSave(get);
  },

  setOutlineWidth: (width) => {
    const clamped = Math.max(180, Math.min(380, Math.round(width)));
    set({ outlineWidth: clamped });
    scheduleSave(get);
  },

  resizeSidebarBy: (delta) => {
    set((state) => ({
      sidebarWidth: Math.max(180, Math.min(420, Math.round(state.sidebarWidth + delta))),
    }));
    scheduleSave(get);
  },

  resizeOutlineBy: (delta) => {
    set((state) => ({
      outlineWidth: Math.max(180, Math.min(380, Math.round(state.outlineWidth + delta))),
    }));
    scheduleSave(get);
  },

  setEditorMaxWidth: (width) => {
    const clamped = width <= 0 ? 0 : Math.max(640, Math.min(2400, Math.round(width)));
    set({ editorMaxWidth: clamped });
    scheduleSave(get);
  },

  setLastWorkspace: (lastWorkspace) => {
    set({ lastWorkspace });
    scheduleSave(get);
  },

  setSidebarRoot: (sidebarRoot) => {
    set({ sidebarRoot });
    scheduleSave(get);
  },

  setSidebarRootFromDocument: (filePath) => {
    // Opening a document moves the sidebar to that document's parent directory.
    // The explicit workspace (lastWorkspace) is deliberately left untouched so
    // rebase and asset paths stay tied to the folder chosen via "Open Folder".
    const separator = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
    const parent = separator > 0 ? filePath.slice(0, separator) : '';
    if (!parent || parent === get().sidebarRoot) return;
    set({ sidebarRoot: parent });
    scheduleSave(get);
  },

  addRecentFile: (filePath) => {
    if (!filePath) return;
    set((state) => {
      const filtered = state.recentFiles.filter((p) => p !== filePath);
      return { recentFiles: [filePath, ...filtered].slice(0, 10) };
    });
    scheduleSave(get);
  },

  clearRecentFiles: () => {
    set({ recentFiles: [] });
    scheduleSave(get);
  },

  setOpenFiles: (paths, activePath) => {
    const uniquePaths = paths.filter((path, index) =>
      path && paths.findIndex((candidate) => candidate.toLowerCase() === path.toLowerCase()) === index,
    );
    const current = get();
    const unchanged =
      current.activeFilePath?.toLowerCase() === activePath?.toLowerCase() &&
      current.openFiles.length === uniquePaths.length &&
      current.openFiles.every((path, index) => path.toLowerCase() === uniquePaths[index].toLowerCase());
    if (unchanged) return;
    set({ openFiles: uniquePaths, activeFilePath: activePath });
    scheduleSave(get);
  },

  updateWindowState: (patch) => {
    set((state) => ({
      window: { ...state.window, ...patch },
    }));
    scheduleSave(get);
  },
}));
