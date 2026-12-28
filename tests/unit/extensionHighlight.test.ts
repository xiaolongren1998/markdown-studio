// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { markdown } from '@codemirror/lang-markdown';
import { createExtensionHighlightPlugin } from '../../src/features/source-editor/extensionHighlight';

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

function mountSource(doc: string, extensions: Parameters<typeof createExtensionHighlightPlugin>[0]) {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const state = EditorState.create({
    doc,
    extensions: [markdown(), createExtensionHighlightPlugin(extensions)],
  });
  const view = new EditorView({ state, parent });
  return { parent, view };
}

describe('extension source highlight', () => {
  it('marks enabled inline extensions outside code and escapes', () => {
    const { parent, view } = mountSource(
      [
        '==高亮== 与 ^上标^ 与 H~2~O 与 ~~删除~~',
        '',
        '`==inline==` 与 \\==转义==',
        '',
        '```text',
        '==fenced== 与 ~fenced~',
        '```',
      ].join('\n'),
      { highlight: true, superscript: true, subscript: true },
    );
    try {
      expect(
        Array.from(parent.querySelectorAll('.cm-markdown-highlight')).map(
          (element) => element.textContent,
        ),
      ).toEqual(['==高亮==']);
      expect(
        Array.from(parent.querySelectorAll('.cm-markdown-superscript')).map(
          (element) => element.textContent,
        ),
      ).toEqual(['^上标^']);
      expect(
        Array.from(parent.querySelectorAll('.cm-markdown-subscript')).map(
          (element) => element.textContent,
        ),
      ).toEqual(['~2~']);
    } finally {
      view.destroy();
      parent.remove();
    }
  });

  it('does not mark extension syntax when disabled', () => {
    const { parent, view } = mountSource('==高亮== ^上标^ H~2~O\n\n术语\n: 描述', {});
    try {
      expect(parent.querySelectorAll('.cm-markdown-highlight')).toHaveLength(0);
      expect(parent.querySelectorAll('.cm-markdown-superscript')).toHaveLength(0);
      expect(parent.querySelectorAll('.cm-markdown-subscript')).toHaveLength(0);
      expect(parent.querySelectorAll('.cm-markdown-deflist-term-line')).toHaveLength(0);
      expect(parent.querySelectorAll('.cm-markdown-deflist-description-line')).toHaveLength(0);
    } finally {
      view.destroy();
      parent.remove();
    }
  });

  it('marks definition list lines when enabled', () => {
    const { parent, view } = mountSource('术语\n: 第一条描述\n: 第二条描述', {
      definitionList: true,
    });
    try {
      expect(parent.querySelectorAll('.cm-markdown-deflist-term-line')).toHaveLength(1);
      expect(parent.querySelectorAll('.cm-markdown-deflist-description-line')).toHaveLength(2);
    } finally {
      view.destroy();
      parent.remove();
    }
  });
});
