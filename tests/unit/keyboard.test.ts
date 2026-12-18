import { describe, expect, it } from 'vitest';
import { isImeComposition } from '../../src/utils/keyboard';

describe('isImeComposition', () => {
  it('recognizes the standard isComposing flag', () => {
    expect(isImeComposition({ isComposing: true, keyCode: 13 })).toBe(true);
  });

  it('recognizes the legacy composition key code', () => {
    expect(isImeComposition({ isComposing: false, keyCode: 229 })).toBe(true);
  });

  it('does not classify ordinary keyboard events as composition', () => {
    expect(isImeComposition({ isComposing: false, keyCode: 13 })).toBe(false);
    expect(isImeComposition({ isComposing: false, keyCode: 27 })).toBe(false);
  });
});
