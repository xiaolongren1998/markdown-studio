import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { APP_VERSION } from '../../configs/appInfo';
import { sanitizeKeybindings } from '../../core/commands/commandRegistry';
import {
  DEFAULT_TYPOGRAPHY_RULES,
  TYPOGRAPHY_RULE_ORDER,
  type TypographyRuleId,
} from '../../core/markdown/typography';
import { validateThemePackObject } from '../../features/theme/themePack';
import {
  isParagraphFocusDimLevel,
  isParagraphFocusMode,
} from '../../core/markdown/focus';
import {
  AUTO_SAVE_DELAY_RANGE,
  DEFAULT_SETTINGS,
  EDITOR_FONT_SIZE_RANGE,
  EDITOR_LINE_HEIGHT_RANGE,
  HISTORY_MAX_DAYS_RANGE,
  HISTORY_MAX_SNAPSHOTS_RANGE,
  PARAGRAPH_SPACING_RANGE,
  type AppSettings,
} from '../../types/settings';
import { sanitizeFontFamily } from '../../utils/fontFamily';
import { normalizeOutlineVisibleLevels } from '../../features/outline/outlineView';
import {
  MARKDOWN_EXTENSION_ORDER,
  normalizeMarkdownExtensions,
  type MarkdownExtensionId,
} from '../../core/markdown/extensions';
import { validateExportPresetsForImport } from '../../core/markdown/exportPresets';
import { validatePandocPathInput } from '../../core/markdown/pandocExport';

export const SETTINGS_EXPORT_SCHEMA_VERSION = 1;

const MACHINE_SETTING_KEYS = [
  'lastWorkspace',
  'sidebarRoot',
  'recentFiles',
  'openFiles',
  'activeFilePath',
  'window',
] as const;

export type MachineSettingKey = (typeof MACHINE_SETTING_KEYS)[number];
export type PortableSettingKey = Exclude<keyof AppSettings, MachineSettingKey>;

const MACHINE_SET_KEY_SET = new Set<string>(MACHINE_SETTING_KEYS);
const PORTABLE_SETTING_KEYS = (Object.keys(DEFAULT_SETTINGS) as Array<keyof AppSettings>).filter(
  (key): key is PortableSettingKey => !MACHINE_SET_KEY_SET.has(key),
);
const PORTABLE_SET_KEY_SET = new Set<string>(PORTABLE_SETTING_KEYS);

const SETTINGS_JSON_FILTERS = [
  {
    name: 'Markdown Studio 设置',
    extensions: ['json'],
  },
];

export const SETTINGS_EXPORT_FIELD_SUMMARY = {
  portable: PORTABLE_SETTING_KEYS,
  machineOnly: MACHINE_SETTING_KEYS,
};

export interface SettingsExportFile {
  schemaVersion: number;
  exportedAt: string;
  appVersion: string;
  settings: Partial<AppSettings>;
}

export interface ParsedSettingsImport {
  settings: Partial<AppSettings>;
  warnings: string[];
}

export class SettingsImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SettingsImportError';
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function buildSettingsExport(
  settings: AppSettings,
  options: { appVersion?: string; now?: Date } = {},
): SettingsExportFile {
  const exported: Record<string, unknown> = {};
  for (const key of PORTABLE_SETTING_KEYS) {
    const value = settings[key];
    exported[key] = key === 'keybindings' ? { ...(value as Record<string, string>) } : value;
  }
  return {
    schemaVersion: SETTINGS_EXPORT_SCHEMA_VERSION,
    exportedAt: (options.now ?? new Date()).toISOString(),
    appVersion: options.appVersion ?? APP_VERSION,
    settings: exported as Partial<AppSettings>,
  };
}

export function serializeSettingsExport(
  settings: AppSettings,
  options: { appVersion?: string; now?: Date } = {},
): string {
  return `${JSON.stringify(buildSettingsExport(settings, options), null, 2)}\n`;
}

function validateNumberField(
  key: string,
  value: unknown,
  min: number,
  max: number,
  unitHint = '',
): number {
  if (!isFiniteNumber(value)) {
    throw new SettingsImportError(`字段 ${key} 必须是数字`);
  }
  if (value < min || value > max) {
    throw new SettingsImportError(
      `字段 ${key} 超出允许范围（${min}–${max}${unitHint}）：${value}`,
    );
  }
  return value;
}

function validatePortableField(key: PortableSettingKey, value: unknown, warnings: string[]): unknown {
  switch (key) {
    case 'language':
      if (value !== 'zh-CN' && value !== 'en-US') {
        throw new SettingsImportError('字段 language 必须是 zh-CN 或 en-US');
      }
      return value;
    case 'theme':
      if (value !== 'light' && value !== 'dark' && value !== 'system') {
        throw new SettingsImportError('字段 theme 必须是 light、dark 或 system');
      }
      return value;
    case 'defaultMode':
      if (value !== 'wysiwyg' && value !== 'source') {
        throw new SettingsImportError('字段 defaultMode 必须是 wysiwyg 或 source');
      }
      return value;
    case 'showSidebar':
    case 'showOutline':
    case 'showRevisionInStatusBar':
    case 'typographyEnabled':
    case 'typographyCheckCodeBlocks':
    case 'autoPairPunctuation':
    case 'wrapSelectionWithPair':
    case 'sentenceFocusHighlight':
    case 'autoSave':
      if (typeof value !== 'boolean') {
        throw new SettingsImportError(`字段 ${key} 必须是布尔值`);
      }
      return value;
    case 'typographyRules': {
      if (!isPlainRecord(value)) {
        throw new SettingsImportError('字段 typographyRules 必须是规则开关映射对象');
      }
      const rules: Record<TypographyRuleId, boolean> = { ...DEFAULT_TYPOGRAPHY_RULES };
      const unknownRules: string[] = [];
      for (const [ruleId, enabled] of Object.entries(value)) {
        if (!TYPOGRAPHY_RULE_ORDER.includes(ruleId as TypographyRuleId)) {
          unknownRules.push(ruleId);
          continue;
        }
        if (typeof enabled !== 'boolean') {
          throw new SettingsImportError(`字段 typographyRules.${ruleId} 必须是布尔值`);
        }
        rules[ruleId as TypographyRuleId] = enabled;
      }
      if (unknownRules.length > 0) {
        warnings.push(`已忽略未知排版规则：${unknownRules.join('、')}`);
      }
      return rules;
    }
    case 'extensions': {
      if (!isPlainRecord(value)) {
        throw new SettingsImportError('字段 extensions 必须是扩展语法开关对象');
      }
      const unknown: string[] = [];
      for (const [id, enabled] of Object.entries(value)) {
        if (!MARKDOWN_EXTENSION_ORDER.includes(id as MarkdownExtensionId)) {
          unknown.push(id);
          continue;
        }
        if (typeof enabled !== 'boolean') {
          throw new SettingsImportError(`字段 extensions.${id} 必须是布尔值`);
        }
      }
      if (unknown.length > 0) {
        warnings.push(`已忽略未知扩展语法：${unknown.join('、')}`);
      }
      return normalizeMarkdownExtensions(value);
    }
    case 'exportPresets': {
      try {
        return validateExportPresetsForImport(value, warnings);
      } catch (error) {
        throw new SettingsImportError(
          error instanceof Error ? error.message : '字段 exportPresets 无效',
        );
      }
    }
    case 'pandocPath': {
      if (typeof value !== 'string') {
        throw new SettingsImportError('字段 pandocPath 必须是字符串');
      }
      const validated = validatePandocPathInput(value);
      if (!validated.ok) {
        throw new SettingsImportError(`字段 pandocPath 无效：${validated.error}`);
      }
      return validated.path;
    }
    case 'paragraphFocusMode':
      if (!isParagraphFocusMode(value)) {
        throw new SettingsImportError('字段 paragraphFocusMode 必须是 off、highlight 或 dim');
      }
      return value;
    case 'paragraphFocusDimLevel':
      if (!isParagraphFocusDimLevel(value)) {
        throw new SettingsImportError('字段 paragraphFocusDimLevel 必须是 low、medium 或 high');
      }
      return value;
    case 'sidebarWidth':
      return Math.round(validateNumberField(key, value, 180, 420, 'px'));
    case 'outlineWidth':
      return Math.round(validateNumberField(key, value, 180, 380, 'px'));
    case 'outlineVisibleLevels': {
      if (!Array.isArray(value)) {
        throw new SettingsImportError('字段 outlineVisibleLevels 必须是 1–6 的标题层级数组');
      }
      for (const entry of value) {
        if (
          typeof entry !== 'number' ||
          !Number.isInteger(entry) ||
          entry < 1 ||
          entry > 6
        ) {
          throw new SettingsImportError(
            `字段 outlineVisibleLevels 包含无效标题层级：${String(entry)}`,
          );
        }
      }
      return normalizeOutlineVisibleLevels(value);
    }
    case 'editorMaxWidth': {
      const numeric = validateNumberField(key, value, 0, 2400, 'px');
      if (numeric !== 0 && numeric < 640) {
        throw new SettingsImportError('字段 editorMaxWidth 只能为 0（自适应）或 640–2400');
      }
      return Math.round(numeric);
    }
    case 'defaultFontSize':
      return Math.round(
        validateNumberField(
          key,
          value,
          EDITOR_FONT_SIZE_RANGE.min,
          EDITOR_FONT_SIZE_RANGE.max,
          'px',
        ),
      );
    case 'editorLineHeight':
      return (
        Math.round(
          validateNumberField(
            key,
            value,
            EDITOR_LINE_HEIGHT_RANGE.min,
            EDITOR_LINE_HEIGHT_RANGE.max,
          ) * 100,
        ) / 100
      );
    case 'typographyPreset':
      if (
        value !== 'default' &&
        value !== 'comfortable' &&
        value !== 'compact' &&
        value !== 'custom'
      ) {
        throw new SettingsImportError(
          '字段 typographyPreset 必须是 default、comfortable、compact 或 custom',
        );
      }
      return value;
    case 'bodyFontFamily':
    case 'codeFontFamily': {
      if (typeof value !== 'string') {
        throw new SettingsImportError(`字段 ${key} 必须是字符串`);
      }
      const sanitized = sanitizeFontFamily(value, '');
      if (!sanitized) {
        throw new SettingsImportError(`字段 ${key} 包含不支持的字符或为空`);
      }
      return sanitized;
    }
    case 'paragraphSpacing':
      return (
        Math.round(
          validateNumberField(
            key,
            value,
            PARAGRAPH_SPACING_RANGE.min,
            PARAGRAPH_SPACING_RANGE.max,
            'em',
          ) * 100,
        ) / 100
      );
    case 'autoSaveDelay':
      return Math.round(
        validateNumberField(
          key,
          value,
          AUTO_SAVE_DELAY_RANGE.min,
          AUTO_SAVE_DELAY_RANGE.max,
          'ms',
        ),
      );
    case 'historyEnabled':
      if (typeof value !== 'boolean') {
        throw new SettingsImportError(`字段 ${key} 必须是布尔值`);
      }
      return value;
    case 'historyMaxSnapshots':
      return Math.round(
        validateNumberField(
          key,
          value,
          HISTORY_MAX_SNAPSHOTS_RANGE.min,
          HISTORY_MAX_SNAPSHOTS_RANGE.max,
        ),
      );
    case 'historyMaxDays':
      return Math.round(
        validateNumberField(
          key,
          value,
          HISTORY_MAX_DAYS_RANGE.min,
          HISTORY_MAX_DAYS_RANGE.max,
          '天',
        ),
      );
    case 'keybindings': {
      if (!isPlainRecord(value)) {
        throw new SettingsImportError('字段 keybindings 必须是快捷键映射对象');
      }
      for (const [commandId, shortcut] of Object.entries(value)) {
        if (typeof shortcut !== 'string') {
          throw new SettingsImportError(`字段 keybindings.${commandId} 必须是字符串`);
        }
      }
      const sanitized = sanitizeKeybindings(value);
      const dropped = Object.keys(value).filter(
        (commandId) => !Object.prototype.hasOwnProperty.call(sanitized, commandId),
      );
      if (dropped.length > 0) {
        warnings.push(`已忽略无效的快捷键绑定：${dropped.join('、')}`);
      }
      return sanitized;
    }
    case 'customThemes': {
      if (!Array.isArray(value)) {
        throw new SettingsImportError('字段 customThemes 必须是主题包数组');
      }
      const packs = [];
      const existingIds: string[] = [];
      for (const [index, item] of value.entries()) {
        if (!isPlainRecord(item)) {
          throw new SettingsImportError(`字段 customThemes[${index}] 必须是主题包对象`);
        }
        try {
          const pack = validateThemePackObject(item, existingIds);
          packs.push(pack);
          existingIds.push(pack.id);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          throw new SettingsImportError(`字段 customThemes[${index}] 无效：${reason}`);
        }
      }
      return packs;
    }
    case 'activeThemeId': {
      if (value === null) return null;
      if (typeof value !== 'string') {
        throw new SettingsImportError('字段 activeThemeId 必须是主题包 id 或 null');
      }
      return value;
    }
    default: {
      const unknown: never = key;
      return unknown;
    }
  }
}

export function parseSettingsImport(raw: string): ParsedSettingsImport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new SettingsImportError('所选文件不是有效的 JSON 格式');
  }
  if (!isPlainRecord(parsed)) {
    throw new SettingsImportError('设置文件顶层必须是 JSON 对象');
  }
  if (!isFiniteNumber(parsed.schemaVersion) || !Number.isInteger(parsed.schemaVersion)) {
    throw new SettingsImportError('设置文件缺少有效的 schemaVersion');
  }
  if (parsed.schemaVersion !== SETTINGS_EXPORT_SCHEMA_VERSION) {
    throw new SettingsImportError(
      `不支持的设置文件版本：${parsed.schemaVersion}（当前仅支持版本 ${SETTINGS_EXPORT_SCHEMA_VERSION}）`,
    );
  }
  if (!isPlainRecord(parsed.settings)) {
    throw new SettingsImportError('设置文件缺少 settings 对象');
  }

  const warnings: string[] = [];
  const settings: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed.settings)) {
    if (MACHINE_SET_KEY_SET.has(key)) {
      warnings.push(`已忽略机器相关设置：${key}`);
      continue;
    }
    if (!PORTABLE_SET_KEY_SET.has(key)) {
      warnings.push(`已忽略未知设置字段：${key}`);
      continue;
    }
    settings[key] = validatePortableField(key as PortableSettingKey, value, warnings);
  }

  if (
    typeof settings.activeThemeId === 'string' &&
    Array.isArray(settings.customThemes) &&
    !(settings.customThemes as Array<{ id: string }>).some(
      (pack) => pack.id === settings.activeThemeId,
    )
  ) {
    warnings.push(`已忽略不存在的启用主题：${settings.activeThemeId}`);
    settings.activeThemeId = null;
  }

  if (Object.keys(settings).length === 0) {
    throw new SettingsImportError('设置文件中没有可导入的设置项');
  }

  return {
    settings: settings as Partial<AppSettings>,
    warnings,
  };
}

export const settingsTransferService = {
  async exportSettings(settings: AppSettings): Promise<string | null> {
    if (!isTauriRuntime()) {
      throw new Error('仅在桌面应用中支持导出设置文件');
    }
    const date = new Date().toISOString().slice(0, 10);
    const targetPath = await save({
      defaultPath: `markdown-studio-settings-${date}.json`,
      filters: SETTINGS_JSON_FILTERS,
    });
    if (!targetPath) return null;
    const content = serializeSettingsExport(settings);
    await invoke<void>('write_settings_file', { path: targetPath, content });
    return targetPath;
  },

  async pickSettingsFileToImport(): Promise<{ filePath: string; raw: string } | null> {
    if (!isTauriRuntime()) {
      throw new Error('仅在桌面应用中支持导入设置文件');
    }
    const selected = await open({
      multiple: false,
      directory: false,
      filters: SETTINGS_JSON_FILTERS,
    });
    if (!selected || Array.isArray(selected)) return null;
    const raw = await invoke<string>('read_settings_file', { path: selected });
    return { filePath: selected, raw };
  },
};
