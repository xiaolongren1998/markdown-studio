import { useMemo } from 'react';
import { useSettingsStore } from '../stores/settingsStore';
import { getTranslator, type TranslateFn } from './index';
import type { Language } from '../types/settings';

export function useI18n(): { language: Language; t: TranslateFn } {
  const language = useSettingsStore((state) => state.language);
  const t = useMemo(() => getTranslator(language), [language]);
  return { language, t };
}
