import { create } from 'zustand';
import {
  mergeSettingsWithDefaults,
  settingsService,
} from '../services/storage-service/settingsService';
import {
  AUTO_SAVE_DELAY_RANGE,
  DEFAULT_SETTINGS,
  EDITOR_FONT_SIZE_RANGE,
  EDITOR_LINE_HEIGHT_RANGE,
  HISTORY_MAX_DAYS_RANGE,
  HISTORY_MAX_SNAPSHOTS_RANGE,
  normalizeLanguage,
  PARAGRAPH_SPACING_RANGE,
  type AppSettings,
  type Language,
  type ThemeMode,
  type ThemePack,
  type TypographyPresetId,
  type WindowState,
} from '../types/settings';
import { validateThemePackObject } from '../features/theme/themePack';
import type { TypographyRuleId } from '../core/markdown/typography';
import type { ParagraphFocusDimLevel, ParagraphFocusMode } from '../core/markdown/focus';
import {
  getTypographyPreset,
  matchTypographyPresetIds,
  type TypographyMetrics,
} from '../features/typography/typographyPresets';
import { normalizeOutlineVisibleLevels } from '../features/outline/outlineView';
import {
  normalizeMarkdownExtensions,
  type MarkdownExtensionId,
} from '../core/markdown/extensions';
import {
  removeExportPreset,
  upsertExportPreset,
  type ExportPreset,
} from '../core/markdown/exportPresets';
import { sanitizePandocPath } from '../core/markdown/pandocExport';

interface SettingsStore extends AppSettings {
  hydrated: boolean;
  resolvedTheme: 'light' | 'dark';
  hydrate: () => Promise<void>;
  setLanguage: (language: Language) => void;
  setTheme: (theme: ThemeMode) => void;
  setResolvedTheme: (resolved: 'light' | 'dark') => void;
  setDefaultMode: (mode: 'wysiwyg' | 'source') => void;
  setDefaultFontSize: (size: number) => void;
  setEditorLineHeight: (height: number) => void;
  setParagraphSpacing: (spacing: number) => void;
  setTypographyPreset: (presetId: TypographyPresetId) => void;
  setAutoSave: (enabled: boolean) => void;
  setAutoSaveDelay: (delay: number) => void;
  setHistoryEnabled: (enabled: boolean) => void;
  setHistoryMaxSnapshots: (count: number) => void;
  setHistoryMaxDays: (days: number) => void;
  setKeybinding: (commandId: string, shortcut: string) => void;
  resetKeybinding: (commandId: string) => void;
  resetAllKeybindings: () => void;
  addThemePack: (pack: ThemePack) => string;
  removeThemePack: (id: string) => void;
  setActiveThemeId: (id: string | null) => void;
  importSettingsPatch: (patch: Partial<AppSettings>) => void;
  toggleSidebar: () => void;
  toggleOutline: () => void;
  setShowRevisionInStatusBar: (enabled: boolean) => void;
  setTypographyEnabled: (enabled: boolean) => void;
  setTypographyRule: (ruleId: TypographyRuleId, enabled: boolean) => void;
  setTypographyCheckCodeBlocks: (enabled: boolean) => void;
  setAutoPairPunctuation: (enabled: boolean) => void;
  setWrapSelectionWithPair: (enabled: boolean) => void;
  setParagraphFocusMode: (mode: ParagraphFocusMode) => void;
  setParagraphFocusDimLevel: (level: ParagraphFocusDimLevel) => void;
  setSentenceFocusHighlight: (enabled: boolean) => void;
  setMarkdownExtension: (id: MarkdownExtensionId, enabled: boolean) => void;
  saveExportPreset: (preset: ExportPreset) => void;
  deleteExportPreset: (id: string) => void;
  setPandocPath: (path: string) => void;
  setSidebarWidth: (width: number) => void;
  setOutlineWidth: (width: number) => void;
  setOutlineVisibleLevels: (levels: number[]) => void;
  resizeSidebarBy: (delta: number) => void;
  resizeOutlineBy: (delta: number) => void;
  setEditorMaxWidth: (width: number) => void;
  setLastWorkspace: (path: string) => void;
  setSidebarRoot: (path: string) => void;
  setSidebarRootFromDocument: (filePath: string) => void;
  addRecentFile: (path: string) => void;
  clearRecentFiles: () => void;
  setOpenFiles: (paths: string[], activePath: string | null) => void;
  replacePathsAfterDocumentMove: (oldPath: string, newPath: string, isDirectory?: boolean) => void;
  updateWindowState: (patch: Partial<WindowState>) => void;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;

function buildPayload(s: SettingsStore): AppSettings {
  return {
    language: s.language,
    theme: s.theme,
    defaultMode: s.defaultMode,
    showSidebar: s.showSidebar,
    showOutline: s.showOutline,
    showRevisionInStatusBar: s.showRevisionInStatusBar,
    typographyEnabled: s.typographyEnabled,
    typographyRules: s.typographyRules,
    typographyCheckCodeBlocks: s.typographyCheckCodeBlocks,
    autoPairPunctuation: s.autoPairPunctuation,
    wrapSelectionWithPair: s.wrapSelectionWithPair,
    paragraphFocusMode: s.paragraphFocusMode,
    paragraphFocusDimLevel: s.paragraphFocusDimLevel,
    sentenceFocusHighlight: s.sentenceFocusHighlight,
    extensions: s.extensions,
    exportPresets: s.exportPresets,
    pandocPath: s.pandocPath,
    sidebarWidth: s.sidebarWidth,
    outlineWidth: s.outlineWidth,
    outlineVisibleLevels: s.outlineVisibleLevels,
    editorMaxWidth: s.editorMaxWidth,
    autoSave: s.autoSave,
    autoSaveDelay: s.autoSaveDelay,
    historyEnabled: s.historyEnabled,
    historyMaxSnapshots: s.historyMaxSnapshots,
    historyMaxDays: s.historyMaxDays,
    defaultFontSize: s.defaultFontSize,
    editorLineHeight: s.editorLineHeight,
    typographyPreset: s.typographyPreset,
    bodyFontFamily: s.bodyFontFamily,
    codeFontFamily: s.codeFontFamily,
    paragraphSpacing: s.paragraphSpacing,
    keybindings: s.keybindings,
    customThemes: s.customThemes,
    activeThemeId: s.activeThemeId,
    lastWorkspace: s.lastWorkspace,
    sidebarRoot: s.sidebarRoot,
    recentFiles: s.recentFiles,
    openFiles: s.openFiles,
    activeFilePath: s.activeFilePath,
    window: s.window,
  };
}

function remapPathAfterMove(path: string, oldPath: string, newPath: string, isDirectory: boolean): string {
  if (!path) return path;
  const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '');
  const oldNormalized = oldPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const newNormalized = newPath.replace(/\\/g, '/').replace(/\/+$/, '');
  if (!oldNormalized) return path;
  const separator = path.includes('\\') ? '\\' : '/';
  const toPlatform = (value: string) => value.replace(/\//g, separator);
  if (normalized.toLowerCase() === oldNormalized.toLowerCase()) {
    return toPlatform(newNormalized);
  }
  if (isDirectory) {
    const prefix = `${oldNormalized.toLowerCase()}/`;
    if (normalized.toLowerCase().startsWith(prefix)) {
      return toPlatform(`${newNormalized}/${normalized.slice(oldNormalized.length + 1)}`);
    }
  }
  return path;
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

function pickTypographyMetrics(state: TypographyMetrics): TypographyMetrics {
  return {
    defaultFontSize: state.defaultFontSize,
    editorLineHeight: state.editorLineHeight,
    paragraphSpacing: state.paragraphSpacing,
    bodyFontFamily: state.bodyFontFamily,
    codeFontFamily: state.codeFontFamily,
  };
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

  setLanguage: (language) => {
    set({ language: normalizeLanguage(language) });
    scheduleSave(get);
  },

  setTheme: (theme) => {
    set({
      theme,
      resolvedTheme: resolveSystemTheme(theme),
    });
    scheduleSave(get);
  },

  setResolvedTheme: (resolvedTheme) => set({ resolvedTheme }),

  setDefaultMode: (defaultMode) => {
    set({ defaultMode: defaultMode === 'source' ? 'source' : 'wysiwyg' });
    scheduleSave(get);
  },

  setDefaultFontSize: (size) => {
    if (!Number.isFinite(size)) return;
    const clamped = Math.max(
      EDITOR_FONT_SIZE_RANGE.min,
      Math.min(EDITOR_FONT_SIZE_RANGE.max, Math.round(size)),
    );
    set((state) => ({
      defaultFontSize: clamped,
      typographyPreset: matchTypographyPresetIds({
        ...pickTypographyMetrics(state),
        defaultFontSize: clamped,
      }),
    }));
    scheduleSave(get);
  },

  setEditorLineHeight: (height) => {
    if (!Number.isFinite(height)) return;
    const clamped = Math.max(
      EDITOR_LINE_HEIGHT_RANGE.min,
      Math.min(EDITOR_LINE_HEIGHT_RANGE.max, Math.round(height * 100) / 100),
    );
    set((state) => ({
      editorLineHeight: clamped,
      typographyPreset: matchTypographyPresetIds({
        ...pickTypographyMetrics(state),
        editorLineHeight: clamped,
      }),
    }));
    scheduleSave(get);
  },

  setParagraphSpacing: (spacing) => {
    if (!Number.isFinite(spacing)) return;
    const clamped = Math.max(
      PARAGRAPH_SPACING_RANGE.min,
      Math.min(PARAGRAPH_SPACING_RANGE.max, Math.round(spacing * 100) / 100),
    );
    set((state) => ({
      paragraphSpacing: clamped,
      typographyPreset: matchTypographyPresetIds({
        ...pickTypographyMetrics(state),
        paragraphSpacing: clamped,
      }),
    }));
    scheduleSave(get);
  },

  setTypographyPreset: (presetId) => {
    const preset = getTypographyPreset(presetId);
    if (!preset) {
      set({ typographyPreset: presetId });
      scheduleSave(get);
      return;
    }
    set({
      typographyPreset: preset.id,
      defaultFontSize: preset.defaultFontSize,
      editorLineHeight: preset.editorLineHeight,
      paragraphSpacing: preset.paragraphSpacing,
      bodyFontFamily: preset.bodyFontFamily,
      codeFontFamily: preset.codeFontFamily,
    });
    scheduleSave(get);
  },

  setAutoSave: (autoSave) => {
    set({ autoSave });
    scheduleSave(get);
  },

  setAutoSaveDelay: (delay) => {
    if (!Number.isFinite(delay)) return;
    const clamped = Math.max(
      AUTO_SAVE_DELAY_RANGE.min,
      Math.min(AUTO_SAVE_DELAY_RANGE.max, Math.round(delay)),
    );
    set({ autoSaveDelay: clamped });
    scheduleSave(get);
  },

  setHistoryEnabled: (historyEnabled) => {
    set({ historyEnabled });
    scheduleSave(get);
  },

  setHistoryMaxSnapshots: (count) => {
    if (!Number.isFinite(count)) return;
    const clamped = Math.max(
      HISTORY_MAX_SNAPSHOTS_RANGE.min,
      Math.min(HISTORY_MAX_SNAPSHOTS_RANGE.max, Math.round(count)),
    );
    set({ historyMaxSnapshots: clamped });
    scheduleSave(get);
  },

  setHistoryMaxDays: (days) => {
    if (!Number.isFinite(days)) return;
    const clamped = Math.max(
      HISTORY_MAX_DAYS_RANGE.min,
      Math.min(HISTORY_MAX_DAYS_RANGE.max, Math.round(days)),
    );
    set({ historyMaxDays: clamped });
    scheduleSave(get);
  },

  setKeybinding: (commandId, shortcut) => {
    if (!commandId) return;
    set((state) => ({
      keybindings: { ...state.keybindings, [commandId]: shortcut.trim() },
    }));
    scheduleSave(get);
  },

  resetKeybinding: (commandId) => {
    if (!(commandId in get().keybindings)) return;
    set((state) => {
      const next = { ...state.keybindings };
      delete next[commandId];
      return { keybindings: next };
    });
    scheduleSave(get);
  },

  resetAllKeybindings: () => {
    set({ keybindings: {} });
    scheduleSave(get);
  },

  addThemePack: (pack) => {
    const existingIds = get().customThemes.map((item) => item.id);
    const sanitized = validateThemePackObject(pack, existingIds);
    set((state) => ({ customThemes: [...state.customThemes, sanitized] }));
    scheduleSave(get);
    return sanitized.id;
  },

  removeThemePack: (id) => {
    const current = get();
    if (!current.customThemes.some((item) => item.id === id)) return;
    set({
      customThemes: current.customThemes.filter((item) => item.id !== id),
      activeThemeId: current.activeThemeId === id ? null : current.activeThemeId,
    });
    scheduleSave(get);
  },

  setActiveThemeId: (id) => {
    const current = get();
    if (id !== null && !current.customThemes.some((item) => item.id === id)) return;
    if (current.activeThemeId === id) return;
    set({ activeThemeId: id });
    scheduleSave(get);
  },

  importSettingsPatch: (patch) => {
    const merged = mergeSettingsWithDefaults({
      ...buildPayload(get()),
      ...patch,
    });
    set({
      ...merged,
      resolvedTheme: resolveSystemTheme(merged.theme),
    });
    scheduleSave(get);
  },

  toggleSidebar: () => {
    set((state) => ({ showSidebar: !state.showSidebar }));
    scheduleSave(get);
  },

  toggleOutline: () => {
    set((state) => ({ showOutline: !state.showOutline }));
    scheduleSave(get);
  },

  setShowRevisionInStatusBar: (showRevisionInStatusBar) => {
    set({ showRevisionInStatusBar });
    scheduleSave(get);
  },

  setTypographyEnabled: (typographyEnabled) => {
    set({ typographyEnabled });
    scheduleSave(get);
  },

  setTypographyRule: (ruleId, enabled) => {
    set((state) => ({
      typographyRules: { ...state.typographyRules, [ruleId]: enabled },
    }));
    scheduleSave(get);
  },

  setTypographyCheckCodeBlocks: (typographyCheckCodeBlocks) => {
    set({ typographyCheckCodeBlocks });
    scheduleSave(get);
  },

  setAutoPairPunctuation: (autoPairPunctuation) => {
    set({ autoPairPunctuation });
    scheduleSave(get);
  },

  setWrapSelectionWithPair: (wrapSelectionWithPair) => {
    set({ wrapSelectionWithPair });
    scheduleSave(get);
  },

  setParagraphFocusMode: (paragraphFocusMode) => {
    set({ paragraphFocusMode });
    scheduleSave(get);
  },

  setParagraphFocusDimLevel: (paragraphFocusDimLevel) => {
    set({ paragraphFocusDimLevel });
    scheduleSave(get);
  },

  setSentenceFocusHighlight: (sentenceFocusHighlight) => {
    set({ sentenceFocusHighlight });
    scheduleSave(get);
  },

  setMarkdownExtension: (id, enabled) => {
    set((state) => ({
      extensions: normalizeMarkdownExtensions({ ...state.extensions, [id]: enabled }),
    }));
    scheduleSave(get);
  },

  saveExportPreset: (preset) => {
    set((state) => ({
      exportPresets: upsertExportPreset(state.exportPresets, preset),
    }));
    scheduleSave(get);
  },

  deleteExportPreset: (id) => {
    set((state) => ({
      exportPresets: removeExportPreset(state.exportPresets, id),
    }));
    scheduleSave(get);
  },

  setPandocPath: (path) => {
    set({ pandocPath: sanitizePandocPath(path) });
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

  setOutlineVisibleLevels: (levels) => {
    set({ outlineVisibleLevels: normalizeOutlineVisibleLevels(levels) });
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

  replacePathsAfterDocumentMove: (oldPath, newPath, isDirectory = false) => {
    let changed = false;
    set((state) => {
      const remap = (path: string) => remapPathAfterMove(path, oldPath, newPath, isDirectory);
      const nextLastWorkspace = remap(state.lastWorkspace);
      const nextSidebarRoot = remap(state.sidebarRoot);
      const nextRecentFiles = state.recentFiles.map(remap);
      const nextOpenFiles = state.openFiles.map(remap);
      const nextActiveFilePath = state.activeFilePath ? remap(state.activeFilePath) : null;
      changed =
        nextLastWorkspace !== state.lastWorkspace ||
        nextSidebarRoot !== state.sidebarRoot ||
        nextRecentFiles.some((path, index) => path !== state.recentFiles[index]) ||
        nextOpenFiles.some((path, index) => path !== state.openFiles[index]) ||
        nextActiveFilePath !== state.activeFilePath;
      if (!changed) return state;
      return {
        lastWorkspace: nextLastWorkspace,
        sidebarRoot: nextSidebarRoot,
        recentFiles: nextRecentFiles,
        openFiles: nextOpenFiles,
        activeFilePath: nextActiveFilePath,
      };
    });
    if (changed) scheduleSave(get);
  },

  updateWindowState: (patch) => {
    set((state) => ({
      window: { ...state.window, ...patch },
    }));
    scheduleSave(get);
  },
}));
