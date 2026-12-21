import { syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';

/** Return the raw link destination whose node covers the given document position. */
export function getLinkHrefAtPosition(state: EditorState, position: number): string | null {
  const tree = syntaxTree(state);
  let href: string | null = null;
  let activeLink: { from: number; to: number } | null = null;

  tree.iterate({
    from: 0,
    to: state.doc.length,
    enter: (node) => {
      if (node.name === 'Link' && position >= node.from && position <= node.to) {
        activeLink = { from: node.from, to: node.to };
        return;
      }
      if (
        node.name === 'URL' &&
        activeLink &&
        node.from >= activeLink.from &&
        node.to <= activeLink.to
      ) {
        href = state.doc.sliceString(node.from, node.to);
      }
    },
    leave: (node) => {
      if (node.name === 'Link' && activeLink?.from === node.from) {
        activeLink = null;
      }
    },
  });

  return href;
}
