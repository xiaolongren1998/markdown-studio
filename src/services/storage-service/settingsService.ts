import { invoke } from '@tauri-apps/api/core';
import {
  AUTO_SAVE_DELAY_RANGE,
  DEFAULT_BODY_FONT_FAMILY,
  DEFAULT_CODE_FONT_FAMILY,
  DEFAULT_SETTINGS,
  EDITOR_FONT_SIZE_RANGE,
  EDITOR_LINE_HEIGHT_RANGE,
  HISTORY_MAX_DAYS_RANGE,
  HISTORY_MAX_SNAPSHOTS_RANGE,
  normalizeLanguage,
  PARAGRAPH_SPACING_RANGE,
  type AppSettings,
} from '../../types/settings';
import { sanitizeKeybindings } from '../../core/commands/commandRegistry';
import {
  isParagraphFocusDimLevel,
  isParagraphFocusMode,
} from '../../core/markdown/focus';
import {
  DEFAULT_TYPOGRAPHY_RULES,
  TYPOGRAPHY_RULE_ORDER,
  type TypographyRuleId,
} from '../../core/markdown/typography';
import {
  normalizeActiveThemeId,
  sanitizeThemePacks,
} from '../../features/theme/themePack';
import { matchTypographyPresetIds } from '../../features/typography/typographyPresets';
import { sanitizeFontFamily } from '../../utils/fontFamily';
import { normalizeOutlineVisibleLevels } from '../../features/outline/outlineView';
import { normalizeMarkdownExtensions } from '../../core/markdown/extensions';
import { sanitizeExportPresets } from '../../core/markdown/exportPresets';
import { sanitizePandocPath } from '../../core/markdown/pandocExport';

const LOCAL_STORAGE_KEY = 'markdown-studio.settings';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(min, Math.min(max, numeric));
}

/**
 * Merge persisted settings over defaults and normalize values that may be
 * missing or out of range in older settings files.
 */
export function mergeSettingsWithDefaults(loaded: Partial<AppSettings> | null | undefined): AppSettings {
  const source = loaded && typeof loaded === 'object' ? loaded : {};
  const merged: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...source,
    window: {
      ...DEFAULT_SETTINGS.window,
      ...(source.window ?? {}),
    },
  };

  const defaultFontSize = Math.round(
    clampNumber(
      merged.defaultFontSize,
      EDITOR_FONT_SIZE_RANGE.min,
      EDITOR_FONT_SIZE_RANGE.max,
      DEFAULT_SETTINGS.defaultFontSize,
    ),
  );
  const editorLineHeight =
    Math.round(
      clampNumber(
        merged.editorLineHeight,
        EDITOR_LINE_HEIGHT_RANGE.min,
        EDITOR_LINE_HEIGHT_RANGE.max,
        DEFAULT_SETTINGS.editorLineHeight,
      ) * 100,
    ) / 100;
  const paragraphSpacing =
    Math.round(
      clampNumber(
        merged.paragraphSpacing,
        PARAGRAPH_SPACING_RANGE.min,
        PARAGRAPH_SPACING_RANGE.max,
        DEFAULT_SETTINGS.paragraphSpacing,
      ) * 100,
    ) / 100;
  const bodyFontFamily = sanitizeFontFamily(merged.bodyFontFamily, DEFAULT_BODY_FONT_FAMILY);
  const codeFontFamily = sanitizeFontFamily(merged.codeFontFamily, DEFAULT_CODE_FONT_FAMILY);
  const customThemes = sanitizeThemePacks(source.customThemes);
  const rawTypographyRules =
    source.typographyRules && typeof source.typographyRules === 'object'
      ? (source.typographyRules as Partial<Record<TypographyRuleId, unknown>>)
      : {};
  const typographyRules = TYPOGRAPHY_RULE_ORDER.reduce(
    (acc, ruleId) => {
      acc[ruleId] =
        typeof rawTypographyRules[ruleId] === 'boolean'
          ? (rawTypographyRules[ruleId] as boolean)
          : DEFAULT_TYPOGRAPHY_RULES[ruleId];
      return acc;
    },
    {} as Record<TypographyRuleId, boolean>,
  );
  return {
    ...merged,
    language: normalizeLanguage(source.language),
    defaultMode: merged.defaultMode === 'source' ? 'source' : 'wysiwyg',
    defaultFontSize,
    editorLineHeight,
    typographyPreset: matchTypographyPresetIds({
      defaultFontSize,
      editorLineHeight,
      paragraphSpacing,
      bodyFontFamily,
      codeFontFamily,
    }),
    bodyFontFamily,
    codeFontFamily,
    paragraphSpacing,
    autoSaveDelay: Math.round(
      clampNumber(
        merged.autoSaveDelay,
        AUTO_SAVE_DELAY_RANGE.min,
        AUTO_SAVE_DELAY_RANGE.max,
        DEFAULT_SETTINGS.autoSaveDelay,
      ),
    ),
    historyEnabled:
      typeof merged.historyEnabled === 'boolean'
        ? merged.historyEnabled
        : DEFAULT_SETTINGS.historyEnabled,
    showRevisionInStatusBar:
      typeof merged.showRevisionInStatusBar === 'boolean'
        ? merged.showRevisionInStatusBar
        : DEFAULT_SETTINGS.showRevisionInStatusBar,
    typographyEnabled:
      typeof merged.typographyEnabled === 'boolean'
        ? merged.typographyEnabled
        : DEFAULT_SETTINGS.typographyEnabled,
    typographyRules,
    typographyCheckCodeBlocks:
      typeof merged.typographyCheckCodeBlocks === 'boolean'
        ? merged.typographyCheckCodeBlocks
        : DEFAULT_SETTINGS.typographyCheckCodeBlocks,
    autoPairPunctuation:
      typeof merged.autoPairPunctuation === 'boolean'
        ? merged.autoPairPunctuation
        : DEFAULT_SETTINGS.autoPairPunctuation,
    wrapSelectionWithPair:
      typeof merged.wrapSelectionWithPair === 'boolean'
        ? merged.wrapSelectionWithPair
        : DEFAULT_SETTINGS.wrapSelectionWithPair,
    paragraphFocusMode: isParagraphFocusMode(merged.paragraphFocusMode)
      ? merged.paragraphFocusMode
      : DEFAULT_SETTINGS.paragraphFocusMode,
    paragraphFocusDimLevel: isParagraphFocusDimLevel(merged.paragraphFocusDimLevel)
      ? merged.paragraphFocusDimLevel
      : DEFAULT_SETTINGS.paragraphFocusDimLevel,
    sentenceFocusHighlight:
      typeof merged.sentenceFocusHighlight === 'boolean'
        ? merged.sentenceFocusHighlight
        : DEFAULT_SETTINGS.sentenceFocusHighlight,
    extensions: normalizeMarkdownExtensions(source.extensions),
    exportPresets: sanitizeExportPresets(source.exportPresets),
    pandocPath: sanitizePandocPath(source.pandocPath),
    historyMaxSnapshots: Math.round(
      clampNumber(
        merged.historyMaxSnapshots,
        HISTORY_MAX_SNAPSHOTS_RANGE.min,
        HISTORY_MAX_SNAPSHOTS_RANGE.max,
        DEFAULT_SETTINGS.historyMaxSnapshots,
      ),
    ),
    historyMaxDays: Math.round(
      clampNumber(
        merged.historyMaxDays,
        HISTORY_MAX_DAYS_RANGE.min,
        HISTORY_MAX_DAYS_RANGE.max,
        DEFAULT_SETTINGS.historyMaxDays,
      ),
    ),
    keybindings: sanitizeKeybindings(source.keybindings),
    customThemes,
    activeThemeId: normalizeActiveThemeId(source.activeThemeId, customThemes),
    outlineVisibleLevels: normalizeOutlineVisibleLevels(source.outlineVisibleLevels),
  };
}

export const settingsService = {
  async load(): Promise<AppSettings> {
    if (!isTauriRuntime()) {
      try {
        const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (!raw) return { ...DEFAULT_SETTINGS };
        return mergeSettingsWithDefaults(JSON.parse(raw) as Partial<AppSettings>);
      } catch {
        return { ...DEFAULT_SETTINGS };
      }
    }

    try {
      const loaded = await invoke<Partial<AppSettings>>('load_settings');
      return mergeSettingsWithDefaults(loaded);
    } catch {
      return { ...DEFAULT_SETTINGS };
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
