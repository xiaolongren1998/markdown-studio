import { describe, expect, it } from 'vitest';
import { areFindResultsCurrent } from '../../src/features/search/findResultState';

describe('areFindResultsCurrent', () => {
  it('hides previous-tab results while live markdown belongs to another document', () => {
    expect(areFindResultsCurrent(
      'source',
      'previous tab content',
      'active tab content',
      'previous tab content',
      'needle',
      'needle',
    )).toBe(false);
  });

  it('waits for deferred source markdown and query to catch up', () => {
    expect(areFindResultsCurrent('source', 'active', 'active', 'stale', 'needle', 'needle'))
      .toBe(false);
    expect(areFindResultsCurrent('source', 'active', 'active', 'active', 'stale', 'needle'))
      .toBe(false);
  });

  it('allows source results once all values belong to the active document and query', () => {
    expect(areFindResultsCurrent('source', 'active', 'active', 'active', 'needle', 'needle'))
      .toBe(true);
  });

  it('still validates active document ownership for WYSIWYG results', () => {
    expect(areFindResultsCurrent('wysiwyg', 'previous', 'active', 'previous', 'needle', 'needle'))
      .toBe(false);
    expect(areFindResultsCurrent('wysiwyg', 'active', 'active', 'previous', 'stale', 'needle'))
      .toBe(true);
  });
});
