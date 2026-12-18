import type { EditorMode } from '../../core/document/types';

export function areFindResultsCurrent(
  mode: EditorMode,
  liveMarkdown: string,
  activeTabContent: string,
  deferredMarkdown: string,
  deferredQuery: string,
  query: string,
): boolean {
  // During a tab switch, liveMarkdown is synchronized in an effect. Never
  // present results from the previous document as if they belonged to the new tab.
  if (liveMarkdown !== activeTabContent) return false;

  // WYSIWYG performs matching against the live ProseMirror document. Source
  // matching waits for both deferred values to catch up with the current input.
  return mode === 'wysiwyg' ||
    (deferredMarkdown === liveMarkdown && deferredQuery === query);
}
