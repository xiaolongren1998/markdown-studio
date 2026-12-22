const INVALID_NAME_CHARS = /[\\/:*?"<>|]/;
const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Returns a user-facing error when a file/folder name cannot be used on Windows. */
export function validateEntryName(rawName: string): string | null {
  const name = rawName.trim();
  if (!name) return '名称不能为空';
  if (name === '.' || name === '..') return '名称不能为 . 或 ..';
  if (INVALID_NAME_CHARS.test(name)) return '名称不能包含 \\ / : * ? " < > | 等字符';
  if (name.endsWith(' ') || name.endsWith('.')) return '名称不能以空格或句点结尾';
  const stem = name.split('.')[0];
  if (WINDOWS_RESERVED_NAMES.test(stem)) return `「${stem}」是系统保留名称`;
  return null;
}

/** Match the previous create-file flow: append .md when no explicit .md suffix is given. */
export function normalizeNewFileName(rawName: string): string {
  const name = rawName.trim();
  return name.toLowerCase().endsWith('.md') ? name : `${name}.md`;
}
