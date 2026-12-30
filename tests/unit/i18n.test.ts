import { describe, expect, it } from 'vitest';
import {
  enUS,
  getLocaleDictionary,
  getTranslationKeys,
  getTranslator,
  translate,
  zhCN,
  type TranslationKey,
} from '../../src/i18n';
import {
  COMMANDS,
  getCommandCategoryLabel,
  getCommandTitle,
  getReservedShortcutReason,
  RESERVED_SHORTCUTS,
} from '../../src/core/commands/commandRegistry';
import { createCrepeLocales } from '../../src/features/editor/crepeLocale';
import { normalizeLanguage } from '../../src/types/settings';

describe('i18n resources', () => {
  it('keeps zh-CN and en-US keys complete with no empty values', () => {
    const zhKeys = Object.keys(zhCN).sort();
    const enKeys = Object.keys(enUS).sort();
    expect(enKeys).toEqual(zhKeys);
    expect(getTranslationKeys().sort()).toEqual(zhKeys);

    for (const key of zhKeys) {
      expect((zhCN as Record<string, string>)[key].trim().length).toBeGreaterThan(0);
      expect((enUS as Record<string, string>)[key].trim().length).toBeGreaterThan(0);
    }
  });

  it('provides translations for every registered command, category and reserved shortcut', () => {
    for (const command of COMMANDS) {
      const key = `command.${command.id}`;
      expect(key in zhCN).toBe(true);
      expect(key in enUS).toBe(true);
    }
    for (const category of ['file', 'edit', 'view', 'app'] as const) {
      expect(`commandCategory.${category}` in zhCN).toBe(true);
      expect(`commandCategory.${category}` in enUS).toBe(true);
      expect(getCommandCategoryLabel(category, 'en-US')).toBe(
        (enUS as Record<string, string>)[`commandCategory.${category}`],
      );
    }
    for (const shortcut of Object.keys(RESERVED_SHORTCUTS)) {
      expect(`reserved.${shortcut}` in zhCN).toBe(true);
      expect(`reserved.${shortcut}` in enUS).toBe(true);
    }
  });

  it('interpolates variables and preserves unknown placeholders', () => {
    expect(translate('zh-CN', 'status.words', { count: 123 })).toBe('字数 123');
    expect(translate('en-US', 'status.words', { count: 123 })).toBe('Words 123');
    expect(translate('en-US', 'toolbar.themeTitle', { theme: 'Light' })).toBe(
      'Current theme: Light. Click to switch',
    );
    expect(translate('en-US', 'status.words')).toBe('Words {count}');
  });

  it('falls back to zh-CN when an en-US entry is missing, then to fallback text', () => {
    const enDict = getLocaleDictionary('en-US') as Record<string, string>;
    const original = enDict['common.close'];
    try {
      delete enDict['common.close'];
      expect(translate('en-US', 'common.close')).toBe('关闭');
    } finally {
      enDict['common.close'] = original;
    }
    expect(translate('en-US', 'missing.key' as TranslationKey, undefined, 'Fallback')).toBe(
      'Fallback',
    );
    expect(translate('en-US', 'missing.key' as TranslationKey)).toBe('missing.key');
  });

  it('normalizes unknown languages to zh-CN and resolves translators', () => {
    expect(normalizeLanguage('en-US')).toBe('en-US');
    expect(normalizeLanguage('zh-CN')).toBe('zh-CN');
    expect(normalizeLanguage('fr-FR')).toBe('zh-CN');
    expect(normalizeLanguage(null)).toBe('zh-CN');
    expect(getTranslator('en-US')('menu.file')).toBe('File');
    expect(getTranslator('unknown')('menu.file')).toBe('文件');
  });

  it('translates command titles, reserved shortcut reasons and Crepe locales', () => {
    expect(getCommandTitle('file.save', 'zh-CN')).toBe('保存文档');
    expect(getCommandTitle('file.save', 'en-US')).toBe('Save Document');
    expect(getCommandTitle('unknown.command', 'en-US')).toBe('unknown.command');
    expect(getReservedShortcutReason('F5', 'zh-CN')).toBe('刷新页面');
    expect(getReservedShortcutReason('F5', 'en-US')).toBe('Refresh page');

    const enCrepe = createCrepeLocales('en-US');
    expect(enCrepe.blockEdit.textGroup?.label).toBe('Text');
    expect(enCrepe.placeholder.text).toBe('Start writing...');
    expect(enCrepe.codeMirror.previewToggleText?.(true)).toBe('Edit');
    expect(enCrepe.codeMirror.previewToggleText?.(false)).toBe('Hide');

    const zhCrepe = createCrepeLocales('zh-CN');
    expect(zhCrepe.blockEdit.textGroup?.label).toBe('文本');
    expect(zhCrepe.placeholder.text).toBe('请输入内容...');
  });
});
