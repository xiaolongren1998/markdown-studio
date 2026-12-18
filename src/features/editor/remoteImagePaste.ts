/**
 * Helpers for importing images copied as HTML from a webpage.
 * Existing Markdown image URLs are deliberately not scanned here.
 */

export function extractRemoteImageSources(html: string): string[] {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const sources = new Set<string>();

  for (const image of Array.from(parsed.querySelectorAll('img[src]'))) {
    const source = image.getAttribute('src')?.trim();
    if (source && /^https?:\/\//i.test(source)) {
      sources.add(source);
    }
  }

  return Array.from(sources);
}

export function replaceHtmlImageSources(
  html: string,
  replacements: ReadonlyMap<string, string>,
): string {
  if (replacements.size === 0) return html;

  const parsed = new DOMParser().parseFromString(html, 'text/html');
  for (const image of Array.from(parsed.querySelectorAll('img[src]'))) {
    const source = image.getAttribute('src')?.trim();
    const replacement = source ? replacements.get(source) : undefined;
    if (replacement) {
      image.setAttribute('src', replacement);
    }
  }

  return parsed.body.innerHTML;
}
