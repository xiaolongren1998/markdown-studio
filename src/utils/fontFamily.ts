const FONT_FAMILY_PATTERN = /^[\p{L}\p{N}\s,'"_-]+$/u;
const MAX_FONT_FAMILY_LENGTH = 240;

/**
 * Font family stacks are injected into CSS/HTML export styles. Only allow
 * letters, numbers, whitespace, quotes, commas, hyphens and underscores so
 * semicolons, parentheses, braces, urls and script fragments are rejected.
 */
export function sanitizeFontFamily(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_FONT_FAMILY_LENGTH) return fallback;
  if (!FONT_FAMILY_PATTERN.test(trimmed)) return fallback;
  return trimmed;
}
