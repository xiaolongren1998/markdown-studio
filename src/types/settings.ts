import { DEFAULT_TYPOGRAPHY_RULES, type TypographyRuleId } from '../core/markdown/typography';
import type { ParagraphFocusDimLevel, ParagraphFocusMode } from '../core/markdown/focus';
import {
  DEFAULT_MARKDOWN_EXTENSIONS,
  type MarkdownExtensionsConfig,
} from '../core/markdown/extensions';
import type { ExportPreset } from '../core/markdown/exportPresets';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface ThemePackVariables {
  light?: Record<string, string>;
  dark?: Record<string, string>;
}

export interface ThemePack {
  id: string;
  name: string;
  author?: string;
  version: string;
  base: 'light' | 'dark' | 'both';
  variables: ThemePackVariables;
}

export const EDITOR_FONT_SIZE_RANGE = { min: 12, max: 24 } as const;
export const EDITOR_LINE_HEIGHT_RANGE = { min: 1.2, max: 2.4 } as const;
export const PARAGRAPH_SPACING_RANGE = { min: 0, max: 2.5 } as const;
export const AUTO_SAVE_DELAY_RANGE = { min: 500, max: 10000 } as const;
export const HISTORY_MAX_SNAPSHOTS_RANGE = { min: 1, max: 200 } as const;
export const HISTORY_MAX_DAYS_RANGE = { min: 1, max: 365 } as const;
export const DEFAULT_HISTORY_MAX_FILE_BYTES = 2 * 1024 * 1024;

export type TypographyPresetId = 'default' | 'comfortable' | 'compact' | 'custom';

export const DEFAULT_BODY_FONT_FAMILY =
  "'Microsoft YaHei UI', 'Microsoft YaHei', 'Noto Sans CJK SC', 'PingFang SC', sans-serif";
export const DEFAULT_CODE_FONT_FAMILY =
  "'Cascadia Code', 'JetBrains Mono', Consolas, monospace";

export type Language = 'zh-CN' | 'en-US';

export const SUPPORTED_LANGUAGES: ReadonlyArray<{ id: Language; label: string }> = [
  { id: 'zh-CN', label: '简体中文' },
  { id: 'en-US', label: 'English' },
];

export function normalizeLanguage(value: unknown): Language {
  return value === 'en-US' ? 'en-US' : 'zh-CN';
}

export interface WindowState {
  width: number;
  height: number;
  x: number | null;
  y: number | null;
  maximized: boolean;
}

export interface AppSettings {
  language: Language;
  theme: ThemeMode;
  defaultMode: 'wysiwyg' | 'source';
  showSidebar: boolean;
  showOutline: boolean;
  showRevisionInStatusBar: boolean;
  typographyEnabled: boolean;
  typographyRules: Record<TypographyRuleId, boolean>;
  typographyCheckCodeBlocks: boolean;
  autoPairPunctuation: boolean;
  wrapSelectionWithPair: boolean;
  paragraphFocusMode: ParagraphFocusMode;
  paragraphFocusDimLevel: ParagraphFocusDimLevel;
  sentenceFocusHighlight: boolean;
  extensions: MarkdownExtensionsConfig;
  exportPresets: ExportPreset[];
  pandocPath: string;
  sidebarWidth: number;
  outlineWidth: number;
  outlineVisibleLevels: number[];
  editorMaxWidth: number;
  autoSave: boolean;
  autoSaveDelay: number;
  defaultFontSize: number;
  editorLineHeight: number;
  typographyPreset: TypographyPresetId;
  bodyFontFamily: string;
  codeFontFamily: string;
  paragraphSpacing: number;
  historyEnabled: boolean;
  historyMaxSnapshots: number;
  historyMaxDays: number;
  keybindings: Record<string, string>;
  customThemes: ThemePack[];
  activeThemeId: string | null;
  lastWorkspace: string;
  sidebarRoot: string;
  recentFiles: string[];
  openFiles: string[];
  activeFilePath: string | null;
  window: WindowState;
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'zh-CN',
  theme: 'system',
  defaultMode: 'wysiwyg',
  showSidebar: true,
  showOutline: true,
  showRevisionInStatusBar: false,
  typographyEnabled: true,
  typographyRules: { ...DEFAULT_TYPOGRAPHY_RULES },
  typographyCheckCodeBlocks: false,
  autoPairPunctuation: true,
  wrapSelectionWithPair: true,
  paragraphFocusMode: 'off',
  paragraphFocusDimLevel: 'medium',
  sentenceFocusHighlight: false,
  extensions: { ...DEFAULT_MARKDOWN_EXTENSIONS },
  exportPresets: [],
  pandocPath: '',
  sidebarWidth: 240,
  outlineWidth: 220,
  outlineVisibleLevels: [1, 2, 3, 4, 5, 6],
  editorMaxWidth: 0,
  autoSave: true,
  autoSaveDelay: 1500,
  defaultFontSize: 16,
  editorLineHeight: 1.8,
  typographyPreset: 'default',
  bodyFontFamily: DEFAULT_BODY_FONT_FAMILY,
  codeFontFamily: DEFAULT_CODE_FONT_FAMILY,
  paragraphSpacing: 1,
  historyEnabled: true,
  historyMaxSnapshots: 30,
  historyMaxDays: 30,
  keybindings: {},
  customThemes: [],
  activeThemeId: null,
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
