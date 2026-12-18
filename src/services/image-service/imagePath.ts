/**
 * Resolve a Markdown image destination to a local filesystem path.
 *
 * Returns null for remote/data URLs so callers can leave those URLs untouched.
 * Windows drive-letter paths accept both slash styles; relative paths are
 * resolved against the Markdown document's directory (or workspace fallback).
 */
export function resolveLocalImagePath(url: string, baseDir: string): string | null {
  const value = url.trim();
  if (!value || /^(https?:|data:|blob:|asset:|mailto:|tel:)/i.test(value)) {
    return null;
  }

  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    // Keep the original path if it contains an invalid percent escape.
  }

  // A drive-letter path is absolute regardless of whether Markdown used
  // Windows separators or URL-style forward slashes.
  if (/^[a-zA-Z]:[\\/]/.test(decoded)) {
    return decoded.replace(/\//g, '\\');
  }

  // Preserve UNC network shares as absolute paths instead of joining them
  // to the current document directory.
  if (/^(?:\\\\|\/\/)/.test(decoded)) {
    return decoded.replace(/\//g, '\\');
  }

  // Unix absolute paths are already rooted and must not be joined to baseDir.
  if (decoded.startsWith('/')) {
    return decoded;
  }

  if (!baseDir) return null;

  const normalizedRelative = decoded.replace(/^\.\//, '');
  const separator = baseDir.includes('\\') ? '\\' : '/';
  const normalizedBase = baseDir.replace(/[\\/]+$/, '');
  const relative = normalizedRelative.replace(/[\\/]+/g, separator);
  return normalizedBase + separator + relative;
}
