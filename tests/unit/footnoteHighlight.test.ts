// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { markdown } from '@codemirror/lang-markdown';
import { createFootnoteHighlightPlugin } from '../../src/features/source-editor/footnoteHighlight';

const originalGetClientRects = Range.prototype.getClientRects;
const originalGetBoundingClientRect = Range.prototype.getBoundingClientRect;

beforeEach(() => {
  const emptyRect = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    toJSON: () => ({}),
  } as DOMRect;
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => emptyRect;
  HTMLElement.prototype.scrollIntoView = () => undefined;
});

afterEach(() => {
  Range.prototype.getClientRects = originalGetClientRects;
  Range.prototype.getBoundingClientRect = originalGetBoundingClientRect;
});

describe('footnote source highlight', () => {
  it('marks footnote references and definitions outside code and escapes', () => {
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const state = EditorState.create({
      doc: [
        '引用[^a]。',
        '',
        '`[^code]` 与转义 \\[^escaped]',
        '',
        '[^a]: 内容',
        '',
        '```text',
        '[^fence]',
        '```',
      ].join('\n'),
      extensions: [markdown(), createFootnoteHighlightPlugin()],
    });
    const view = new EditorView({ state, parent });
    try {
      const marks = Array.from(parent.querySelectorAll('.cm-footnote-syntax')).map(
        (element) => element.textContent,
      );
      expect(marks).toEqual(['[^a]', '[^a]']);
    } finally {
      view.destroy();
      parent.remove();
    }
  });
});
