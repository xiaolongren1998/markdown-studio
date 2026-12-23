import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { markdown } from '@codemirror/lang-markdown';
import { getLinkHrefAtPosition } from '../../src/features/source-editor/linkAtPosition';

function stateOf(text: string): EditorState {
  return EditorState.create({ doc: text, extensions: [markdown()] });
}

describe('getLinkHrefAtPosition', () => {
  const text = 'see [05_开发计划.md](05_%E5%BC%80%E5%8F%91.md) and [x](https://a.com)';

  it('returns the destination when clicking the link label', () => {
    const state = stateOf(text);
    expect(getLinkHrefAtPosition(state, 8)).toBe('05_%E5%BC%80%E5%8F%91.md');
  });

  it('returns the destination when clicking the URL text', () => {
    const state = stateOf(text);
    expect(getLinkHrefAtPosition(state, 25)).toBe('05_%E5%BC%80%E5%8F%91.md');
  });

  it('returns the matching destination for a later link', () => {
    const state = stateOf(text);
    expect(getLinkHrefAtPosition(state, 55)).toBe('https://a.com');
  });

  it('returns null when the position is outside any link', () => {
    const state = stateOf(text);
    expect(getLinkHrefAtPosition(state, 1)).toBeNull();
    expect(getLinkHrefAtPosition(state, 45)).toBeNull();
  });
});
