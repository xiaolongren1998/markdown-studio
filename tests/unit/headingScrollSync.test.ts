import { describe, expect, it } from 'vitest';
import {
  getHeadingScrollAnchor,
  getScrollTopForHeadingAnchor,
} from '../../src/features/editor/headingScrollSync';

describe('heading-based scroll anchors', () => {
  it('returns no semantic anchor before the first heading', () => {
    expect(getHeadingScrollAnchor(40, [100, 400], 900)).toBeNull();
  });

  it('calculates the relative position between adjacent headings', () => {
    expect(getHeadingScrollAnchor(250, [100, 400, 800], 1000)).toEqual({
      index: 0,
      progress: 0.5,
    });
  });

  it('maps the same heading section into different pane geometry', () => {
    const anchor = { index: 1, progress: 0.25 };
    expect(getScrollTopForHeadingAnchor(anchor, [100, 500, 900], 1200)).toBe(600);
  });

  it('uses the end of the scroll range as the final section boundary', () => {
    expect(getHeadingScrollAnchor(900, [100, 400], 1000)).toEqual({
      index: 1,
      progress: 5 / 6,
    });
  });

  it('falls back when the target pane has no matching heading index', () => {
    expect(getScrollTopForHeadingAnchor({ index: 2, progress: 0.5 }, [100, 400], 900)).toBeNull();
  });

  it('clamps invalid progress to a safe range', () => {
    expect(getScrollTopForHeadingAnchor({ index: 0, progress: Number.NaN }, [100], 500)).toBe(100);
    expect(getScrollTopForHeadingAnchor({ index: 0, progress: 4 }, [100], 500)).toBe(500);
  });
});
