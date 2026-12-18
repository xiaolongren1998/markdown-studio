import type { Node as ProseMirrorNode, Slice } from '@milkdown/kit/prose/model';

export interface ProseMirrorDocumentDiff {
  from: number;
  to: number;
  slice: Slice;
}

/**
 * Finds a replacement range between two immutable ProseMirror documents.
 *
 * The Fragment diff is only a candidate: open slices and schema fitting can
 * make applying it produce a document that is not structurally equal to the
 * target. Verify the candidate with ProseMirror's own replace operation and
 * fall back to a full-content slice when necessary.
 */
export function getProseMirrorDocumentDiff(
  previous: ProseMirrorNode,
  next: ProseMirrorNode,
): ProseMirrorDocumentDiff | null {
  if (previous.eq(next)) return null;

  const from = previous.content.findDiffStart(next.content);
  if (from === null) return null;

  const end = previous.content.findDiffEnd(next.content);
  if (!end) return null;

  // The changed prefix and common suffix may overlap. Clamp both end
  // positions to the start of the changed region before creating the slice.
  const overlap = from - Math.min(end.a, end.b);
  if (overlap > 0) {
    end.a += overlap;
    end.b += overlap;
  }

  const candidate: ProseMirrorDocumentDiff = {
    from,
    to: end.a,
    slice: next.slice(from, end.b),
  };

  try {
    if (previous.replace(candidate.from, candidate.to, candidate.slice).eq(next)) {
      return candidate;
    }
  } catch {
    // A candidate that cannot be fitted by the schema must use the safe path.
  }

  // Preserve correctness over locality. This fallback is expected for
  // parser/source-preservation differences that cannot be represented by the
  // candidate open slice as a local replacement.
  return {
    from: 0,
    to: previous.content.size,
    slice: next.slice(0, next.content.size),
  };
}
