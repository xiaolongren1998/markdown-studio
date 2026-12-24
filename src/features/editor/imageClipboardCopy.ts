import type { Slice } from '@milkdown/kit/prose/model';

const IMAGE_NODE_TYPES = new Set(['image-block', 'image', 'image-inline']);

export interface ClipboardImageSummary {
  hasImages: boolean;
  imageOnly: boolean;
  sources: string[];
}

/**
 * Inspect a copied ProseMirror slice for image nodes and record whether the
 * selection contains anything other than images (so mixed text selections
 * keep their existing plain-text behavior).
 */
export function collectClipboardImages(slice: Slice): ClipboardImageSummary {
  const sources: string[] = [];
  const seen = new Set<string>();
  let hasNonImageContent = false;

  slice.content.descendants((node) => {
    if (IMAGE_NODE_TYPES.has(node.type.name)) {
      const source = typeof node.attrs.src === 'string' ? node.attrs.src.trim() : '';
      if (source && !seen.has(source)) {
        seen.add(source);
        sources.push(source);
      }
      return false;
    }

    if (node.isText) {
      if (node.text && node.text.trim().length > 0) {
        hasNonImageContent = true;
      }
      return false;
    }

    if (node.isLeaf) {
      hasNonImageContent = true;
      return false;
    }

    return true;
  });

  return {
    hasImages: sources.length > 0,
    imageOnly: sources.length > 0 && !hasNonImageContent,
    sources,
  };
}

export function dataUrlToBlob(dataUrl: string): Blob | null {
  const match = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/i.exec(dataUrl);
  if (!match) return null;

  const mime = match[1] || 'application/octet-stream';
  const isBase64 = Boolean(match[2]);
  const payload = match[3];

  try {
    if (isBase64) {
      const binary = atob(payload);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new Blob([bytes], { type: mime });
    }
    return new Blob([decodeURIComponent(payload)], { type: mime });
  } catch {
    return null;
  }
}

export async function imageDataUrlToPngBlob(dataUrl: string): Promise<Blob | null> {
  const blob = dataUrlToBlob(dataUrl);
  if (!blob) return null;
  if (blob.type === 'image/png') return blob;
  if (typeof Image === 'undefined' || typeof document === 'undefined') return null;

  return new Promise((resolve) => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(blob);
    let settled = false;

    const finish = (result: Blob | null) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(objectUrl);
      resolve(result);
    };

    image.onload = () => {
      try {
        const width = image.naturalWidth || image.width;
        const height = image.naturalHeight || image.height;
        if (!width || !height) {
          finish(null);
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) {
          finish(null);
          return;
        }
        context.drawImage(image, 0, 0, width, height);
        canvas.toBlob((png) => finish(png), 'image/png');
      } catch {
        finish(null);
      }
    };
    image.onerror = () => finish(null);
    image.src = objectUrl;
  });
}

/**
 * Rewrite local <img src> values to data URLs for external paste targets.
 * The original Markdown destination is kept in `data-markdown-src` so an
 * in-app paste can restore the reference instead of inserting a data URL.
 */
export function embedHtmlImageSources(
  html: string,
  replacements: ReadonlyMap<string, string>,
): { html: string; embedded: boolean } {
  if (!html || replacements.size === 0) return { html, embedded: false };

  const parsed = new DOMParser().parseFromString(html, 'text/html');
  let embedded = false;
  for (const image of Array.from(parsed.querySelectorAll('img[src]'))) {
    const source = image.getAttribute('src')?.trim();
    const replacement = source ? replacements.get(source) : undefined;
    if (!source || !replacement) continue;
    image.setAttribute('data-markdown-src', source);
    image.setAttribute('src', replacement);
    embedded = true;
  }

  return { html: embedded ? parsed.body.innerHTML : html, embedded };
}

/** Restore Markdown image destinations from clipboard HTML written by this app. */
export function restoreMarkdownImageSources(html: string): { html: string; restored: boolean } {
  if (!html || !html.includes('data-markdown-src')) return { html, restored: false };

  const parsed = new DOMParser().parseFromString(html, 'text/html');
  let restored = false;
  for (const image of Array.from(parsed.querySelectorAll('img[data-markdown-src]'))) {
    const source = image.getAttribute('data-markdown-src');
    image.removeAttribute('data-markdown-src');
    if (source) {
      image.setAttribute('src', source);
      restored = true;
    }
  }

  return { html: restored ? parsed.body.innerHTML : html, restored };
}

export interface ImageClipboardPayload {
  html: string;
  plainText: string;
  png: Blob | null;
  imageOnly: boolean;
}

export async function writeClipboardWithImage(payload: ImageClipboardPayload): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }

  const textRepresentations: Record<string, Blob> = {
    'text/html': new Blob([payload.html], { type: 'text/html' }),
    'text/plain': new Blob([payload.plainText], { type: 'text/plain' }),
  };

  if (payload.png) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ ...textRepresentations, 'image/png': payload.png }),
      ]);
      return true;
    } catch {
      if (!payload.imageOnly) return false;
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': payload.png })]);
        return true;
      } catch {
        return false;
      }
    }
  }

  try {
    await navigator.clipboard.write([new ClipboardItem(textRepresentations)]);
    return true;
  } catch {
    return false;
  }
}
