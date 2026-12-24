import type { Node as ProseMirrorNode } from '@milkdown/kit/prose/model';
import { isWholeWordMatch } from '../../core/markdown/search';

export interface WysiwygTextMatch {
  from: number;
  to: number;
}

type TextSegment = {
  textFrom: number;
  textTo: number;
  docFrom: number;
};

// ProseMirror documents are immutable. A document node is therefore a safe,
// weakly-held cache key: edits create a new node and cannot reuse stale ranges.
const matchCache = new WeakMap<ProseMirrorNode, Map<string, WysiwygTextMatch[]>>();
const MAX_QUERIES_PER_DOCUMENT = 20;

function findSegmentIndex(
  segments: TextSegment[],
  offset: number,
  isEnd: boolean,
): number {
  let low = 0;
  let high = segments.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    const segment = segments[middle];
    const contains = isEnd
      ? offset > segment.textFrom && offset <= segment.textTo
      : offset >= segment.textFrom && offset < segment.textTo;
    if (contains) return middle;
    if (offset <= segment.textFrom) high = middle - 1;
    else low = middle + 1;
  }
  return -1;
}

/**
 * Search text within each ProseMirror text block. Inline atoms and hard breaks
 * remain boundaries, while adjacent text nodes (including differently marked
 * text) can form one match. Results are cached per immutable document/query.
 */
export function collectWysiwygMatches(
  doc: ProseMirrorNode,
  query: string,
  caseSensitive: boolean,
  wholeWord = false,
): WysiwygTextMatch[] {
  if (!query) return [];

  const cacheKey = JSON.stringify([query, caseSensitive, wholeWord]);
  const cached = matchCache.get(doc)?.get(cacheKey);
  if (cached) return cached;

  const needle = caseSensitive ? query : query.toLocaleLowerCase();
  const matches: WysiwygTextMatch[] = [];

  doc.descendants((block, blockPos) => {
    if (!block.isTextblock) return;
    let blockText = '';
    const segments: TextSegment[] = [];
    block.forEach((child, offset) => {
      if (!child.isText || !child.text) {
        // Do not allow a match to bridge an image, hard break, or inline atom.
        blockText += '\u0000';
        return;
      }
      const textFrom = blockText.length;
      blockText += child.text;
      segments.push({ textFrom, textTo: blockText.length, docFrom: blockPos + 1 + offset });
    });

    const haystack = caseSensitive ? blockText : blockText.toLocaleLowerCase();
    let offset = haystack.indexOf(needle);
    while (offset !== -1) {
      if (!wholeWord || isWholeWordMatch(haystack, offset, needle)) {
        const end = offset + query.length;
        const startIndex = findSegmentIndex(segments, offset, false);
        const endIndex = findSegmentIndex(segments, end, true);
        const startSegment = segments[startIndex];
        const endSegment = segments[endIndex];
        if (startSegment && endSegment) {
          matches.push({
            from: startSegment.docFrom + offset - startSegment.textFrom,
            to: endSegment.docFrom + end - endSegment.textFrom,
          });
        }
        offset = haystack.indexOf(needle, offset + Math.max(1, query.length));
      } else {
        offset = haystack.indexOf(needle, offset + 1);
      }
    }
  });

  let documentCache = matchCache.get(doc);
  if (!documentCache) {
    documentCache = new Map();
    matchCache.set(doc, documentCache);
  }
  documentCache.set(cacheKey, matches);
  if (documentCache.size > MAX_QUERIES_PER_DOCUMENT) {
    const oldestKey = documentCache.keys().next().value;
    if (oldestKey !== undefined) documentCache.delete(oldestKey);
  }
  return matches;
}
