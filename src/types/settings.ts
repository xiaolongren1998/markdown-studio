export type ThemeMode = 'light' | 'dark' | 'system';

export interface WindowState {
  width: number;
  height: number;
  x: number | null;
  y: number | null;
  maximized: boolean;
}

export interface AppSettings {
  theme: ThemeMode;
  defaultMode: 'wysiwyg' | 'source';
  showSidebar: boolean;
  showOutline: boolean;
  sidebarWidth: number;
  outlineWidth: number;
  editorMaxWidth: number;
  autoSave: boolean;
  autoSaveDelay: number;
  defaultFontSize: number;
  lastWorkspace: string;
  sidebarRoot: string;
  recentFiles: string[];
  openFiles: string[];
  activeFilePath: string | null;
  window: WindowState;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  defaultMode: 'wysiwyg',
  showSidebar: true,
  showOutline: true,
  sidebarWidth: 240,
  outlineWidth: 220,
  editorMaxWidth: 0,
  autoSave: true,
  autoSaveDelay: 1500,
  defaultFontSize: 16,
  lastWorkspace: '',
  sidebarRoot: '',
  recentFiles: [],
  openFiles: [],
  activeFilePath: null,
  window: {
    width: 1200,
    height: 800,
    x: null,
    y: null,
    maximized: false,
  },
};
