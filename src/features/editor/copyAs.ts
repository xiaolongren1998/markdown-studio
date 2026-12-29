import { markdownToHtmlFragment, type ImageSrcResolver } from '../../core/markdown/exporter';
import type { MarkdownExtensionsConfig } from '../../core/markdown/extensions';
import { markdownToPlainText } from '../../core/markdown/plainText';
import {
  embedHtmlImageSources,
  imageDataUrlToPngBlob,
} from './imageClipboardCopy';

export type CopyAsFormat = 'html' | 'markdown' | 'plain';

export interface CopyAsPayload {
  format: CopyAsFormat;
  html: string;
  plainText: string;
  png: Blob | null;
  imageOnly: boolean;
}

export interface ClipboardHtmlImageInfo {
  sources: string[];
  imageOnly: boolean;
}

const EDITOR_INTERNAL_ATTRIBUTES = [
  'data-pm-slice',
  'contenteditable',
  'draggable',
  'spellcheck',
  'translate',
];

/**
 * Drop editor-only attributes from copied HTML while keeping `data-markdown-src`
 * and `data-type` so an in-app paste can restore image references and nodes.
 */
export function cleanClipboardHtml(html: string): string {
  if (!html || typeof DOMParser === 'undefined') return html;
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  for (const element of Array.from(parsed.body.querySelectorAll('*'))) {
    for (const attribute of EDITOR_INTERNAL_ATTRIBUTES) {
      element.removeAttribute(attribute);
    }
  }
  return parsed.body.innerHTML;
}

/**
 * Inspect copied HTML for images and whether anything besides images is selected.
 */
export function analyzeClipboardHtmlImages(html: string): ClipboardHtmlImageInfo {
  if (!html || typeof DOMParser === 'undefined') return { sources: [], imageOnly: false };
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const body = parsed.body;
  const sources: string[] = [];
  const seen = new Set<string>();
  for (const image of Array.from(body.querySelectorAll('img'))) {
    const source = (
      image.getAttribute('data-markdown-src') ??
      image.getAttribute('src') ??
      ''
    ).trim();
    if (source && !seen.has(source)) {
      seen.add(source);
      sources.push(source);
    }
  }
  if (sources.length === 0) return { sources: [], imageOnly: false };

  let hasNonImageContent = false;
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      if ((node.textContent ?? '').trim().length > 0) hasNonImageContent = true;
      return;
    }
    if (node.nodeType !== 1) return;
    const element = node as Element;
    const tag = element.tagName.toLowerCase();
    if (tag === 'img') return;
    if (element.childNodes.length === 0) {
      if (tag !== 'p' && tag !== 'div' && tag !== 'span' && tag !== 'br') {
        hasNonImageContent = true;
      }
      return;
    }
    for (const child of Array.from(element.childNodes)) walk(child);
  };
  for (const child of Array.from(body.childNodes)) walk(child);

  return { sources, imageOnly: !hasNonImageContent };
}

export interface BuildCopyAsPayloadInput {
  format: CopyAsFormat;
  markdown: string;
  html?: string | null;
  resolveImageSrc?: ImageSrcResolver;
  extensions?: Partial<MarkdownExtensionsConfig> | null;
}

export async function buildCopyAsPayload(input: BuildCopyAsPayloadInput): Promise<CopyAsPayload> {
  if (input.format === 'markdown') {
    return {
      format: input.format,
      html: '',
      plainText: input.markdown,
      png: null,
      imageOnly: false,
    };
  }
  if (input.format === 'plain') {
    return {
      format: input.format,
      html: '',
      plainText: markdownToPlainText(input.markdown),
      png: null,
      imageOnly: false,
    };
  }

  let html = input.html ? cleanClipboardHtml(input.html) : '';
  if (!html.trim()) {
    html = cleanClipboardHtml(
      await markdownToHtmlFragment(input.markdown, undefined, input.extensions),
    );
  }

  const initialImages = analyzeClipboardHtmlImages(html);
  const replacements = new Map<string, string>();
  for (const source of initialImages.sources) {
    if (/^data:image\//i.test(source)) continue;
    if (!input.resolveImageSrc) continue;
    try {
      const dataUrl = await input.resolveImageSrc(source);
      if (dataUrl && /^data:image\//i.test(dataUrl)) {
        replacements.set(source, dataUrl);
      }
    } catch {
      // Keep the original destination when the image cannot be read.
    }
  }
  if (replacements.size > 0) {
    html = embedHtmlImageSources(html, replacements).html;
  }

  const finalImages = analyzeClipboardHtmlImages(html);
  let png: Blob | null = null;
  if (finalImages.imageOnly && finalImages.sources.length === 1) {
    const source = finalImages.sources[0];
    const dataUrl = replacements.get(source) ?? source;
    if (/^data:image\//i.test(dataUrl)) {
      png = await imageDataUrlToPngBlob(dataUrl);
    }
  }

  return {
    format: input.format,
    html,
    plainText: input.markdown,
    png,
    imageOnly: finalImages.imageOnly,
  };
}
