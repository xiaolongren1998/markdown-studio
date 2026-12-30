import { translate } from '../../i18n';
import type { Language } from '../../types/settings';

const INVALID_NAME_CHARS = /[\\/:*?"<>|]/;
const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Returns a user-facing error when a file/folder name cannot be used on Windows. */
export function validateEntryName(rawName: string, language: Language = 'zh-CN'): string | null {
  const name = rawName.trim();
  if (!name) return translate(language, 'entryName.empty');
  if (name === '.' || name === '..') return translate(language, 'entryName.dotNames');
  if (INVALID_NAME_CHARS.test(name)) return translate(language, 'entryName.invalidChars');
  if (name.endsWith(' ') || name.endsWith('.')) return translate(language, 'entryName.trailing');
  const stem = name.split('.')[0];
  if (WINDOWS_RESERVED_NAMES.test(stem)) {
    return translate(language, 'entryName.reserved', { name: stem });
  }
  return null;
}

/** Match the previous create-file flow: append .md when no explicit .md suffix is given. */
export function normalizeNewFileName(rawName: string): string {
  const name = rawName.trim();
  return name.toLowerCase().endsWith('.md') ? name : `${name}.md`;
}
