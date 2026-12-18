import { describe, expect, it } from 'vitest';
import { getActiveMatchIndexForTabChange } from '../../src/features/search/tabSearchState';

describe('getActiveMatchIndexForTabChange', () => {
  it('preserves the active match index while staying in the same document', () => {
    expect(getActiveMatchIndexForTabChange('tab-a', 'tab-a', 2)).toBe(2);
  });

  it('resets the active match index when switching to another document', () => {
    expect(getActiveMatchIndexForTabChange('tab-a', 'tab-b', 2)).toBe(0);
  });

  it('resets again when switching back to a previously visited document', () => {
    expect(getActiveMatchIndexForTabChange('tab-b', 'tab-a', 1)).toBe(0);
  });
});
