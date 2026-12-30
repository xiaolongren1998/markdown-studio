import type { Language } from '../types/settings';
import { enUS } from './locales/en-US';
import { zhCN, type TranslationKey } from './locales/zh-CN';

function normalizeLanguage(value: unknown): Language {
  return value === 'en-US' ? 'en-US' : 'zh-CN';
}

export type { TranslationKey };
export type TranslateVars = Record<string, string | number>;
export type TranslateFn = (
  key: TranslationKey,
  vars?: TranslateVars,
  fallback?: string,
) => string;

const DICTIONARIES: Record<Language, Record<TranslationKey, string>> = {
  'zh-CN': zhCN,
  'en-US': enUS,
};

function interpolate(template: string, vars?: TranslateVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
  );
}

/**
 * Translate a key for the given language. Missing entries fall back to
 * Simplified Chinese first, then to the supplied fallback text.
 */
export function translate(
  language: Language | string | null | undefined,
  key: TranslationKey,
  vars?: TranslateVars,
  fallback?: string,
): string {
  const locale = normalizeLanguage(language);
  const template =
    DICTIONARIES[locale][key] ?? DICTIONARIES['zh-CN'][key] ?? fallback ?? key;
  return interpolate(template, vars);
}

export function getTranslator(language: Language | string | null | undefined): TranslateFn {
  const locale = normalizeLanguage(language);
  return (key, vars, fallback) => translate(locale, key, vars, fallback);
}

export function getLocaleDictionary(language: Language | string | null | undefined): Record<
  TranslationKey,
  string
> {
  return DICTIONARIES[normalizeLanguage(language)];
}

export function getTranslationKeys(): TranslationKey[] {
  return Object.keys(zhCN) as TranslationKey[];
}

export { zhCN, enUS };
