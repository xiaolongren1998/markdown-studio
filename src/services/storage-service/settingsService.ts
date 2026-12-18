import { invoke } from '@tauri-apps/api/core';
import { DEFAULT_SETTINGS, type AppSettings } from '../../types/settings';

const LOCAL_STORAGE_KEY = 'markdown-studio.settings';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export const settingsService = {
  async load(): Promise<AppSettings> {
    if (!isTauriRuntime()) {
      try {
        const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (!raw) return DEFAULT_SETTINGS;
        return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } as AppSettings;
      } catch {
        return DEFAULT_SETTINGS;
      }
    }

    try {
      const loaded = await invoke<AppSettings>('load_settings');
      return {
        ...DEFAULT_SETTINGS,
        ...loaded,
        window: {
          ...DEFAULT_SETTINGS.window,
          ...(loaded.window ?? {}),
        },
      };
    } catch {
      return DEFAULT_SETTINGS;
    }
  },

  async save(settings: AppSettings): Promise<void> {
    if (!isTauriRuntime()) {
      try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(settings));
      } catch {
        // Ignore storage quota errors in browser preview
      }
      return;
    }

    await invoke<void>('save_settings', { settings });
  },
};
