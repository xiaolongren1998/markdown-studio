import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Node as ProseMirrorNode } from '@milkdown/kit/prose/model';
import type { EditorView, NodeView } from '@milkdown/kit/prose/view';
import { $nodeSchema, $remark, $view } from '@milkdown/kit/utils';
import remarkFrontmatter from 'remark-frontmatter';
import { FrontMatterCard } from './FrontMatterCard';

/**
 * remark-frontmatter only recognizes YAML blocks when its `yaml` preset is
 * passed explicitly; Milkdown's $remark forwards the third argument as the
 * plugin options.
 */
export const frontMatterRemarkPlugin = $remark(
  'markdownStudioFrontMatter',
  () => remarkFrontmatter as never,
  'yaml' as never,
);

export const frontMatterSchema = $nodeSchema('front_matter', () => ({
  atom: true,
  isolating: true,
  selectable: true,
  defining: true,
  group: 'block',
  attrs: {
    value: { default: '' },
  },
  parseDOM: [
    {
      tag: 'div[data-type="front_matter"]',
      getAttrs: (dom) => ({
        value: (dom as HTMLElement).dataset.value ?? '',
      }),
    },
  ],
  toDOM: (node) => [
    'div',
    {
      'data-type': 'front_matter',
      'data-value': String(node.attrs.value ?? ''),
    },
    String(node.attrs.value ?? ''),
  ],
  parseMarkdown: {
    match: ({ type }) => type === 'yaml',
    runner: (state, node, type) => {
      state.addNode(type, {
        value: typeof node.value === 'string' ? node.value : '',
      });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'front_matter',
    runner: (state, node) => {
      // Keep the YAML node value LF-normalized; Milkdown's preserveSource
      // converts edited blocks back to the document EOL when possible, and
      // verifying CRLF output requires both sides to serialize identically.
      state.addNode(
        'yaml',
        undefined,
        String(node.attrs.value ?? '').replace(/\r\n?/g, '\n'),
      );
    },
  },
}));

class FrontMatterNodeView implements NodeView {
  dom: HTMLElement;
  private readonly root: Root;
  private readonly view: EditorView;
  private readonly getPos: () => number | undefined;
  private readonly readOnly: boolean;
  private raw: string;
  private renderedReadOnly: boolean;

  constructor(
    node: ProseMirrorNode,
    view: EditorView,
    getPos: () => number | undefined,
    readOnly: boolean,
  ) {
    this.view = view;
    this.getPos = getPos;
    this.readOnly = readOnly;
    this.raw = String(node.attrs.value ?? '');
    this.renderedReadOnly = readOnly;
    this.dom = document.createElement('div');
    this.dom.className = 'front-matter-node';
    this.dom.contentEditable = 'false';
    this.dom.setAttribute('data-front-matter-node', 'true');
    this.root = createRoot(this.dom);
    this.render();
  }

  private render(): void {
    this.root.render(
      createElement(FrontMatterCard, {
        raw: this.raw,
        readOnly: this.renderedReadOnly,
        onChange: this.handleChange,
      }),
    );
  }

  private readonly handleChange = (nextRaw: string): void => {
    if (this.readOnly) return;
    if (nextRaw === this.raw) return;
    const pos = this.getPos();
    if (typeof pos !== 'number') return;
    const node = this.view.state.doc.nodeAt(pos);
    if (!node || node.type.name !== 'front_matter') return;
    const currentValue = String(node.attrs.value ?? '');
    if (currentValue === nextRaw) return;
    this.raw = nextRaw;
    this.view.dispatch(
      this.view.state.tr.setNodeMarkup(pos, undefined, {
        ...node.attrs,
        value: nextRaw,
      }),
    );
  };

  update(node: ProseMirrorNode): boolean {
    if (node.type.name !== 'front_matter') return false;
    const nextRaw = String(node.attrs.value ?? '');
    if (nextRaw === this.raw && this.renderedReadOnly === this.readOnly) return true;
    this.raw = nextRaw;
    this.renderedReadOnly = this.readOnly;
    this.render();
    return true;
  }

  stopEvent(event: Event): boolean {
    return event.target instanceof Node && this.dom.contains(event.target);
  }

  ignoreMutation(): boolean {
    return true;
  }

  selectNode(): void {
    this.dom.classList.add('is-selected');
  }

  deselectNode(): void {
    this.dom.classList.remove('is-selected');
  }

  destroy(): void {
    const root = this.root;
    queueMicrotask(() => {
      try {
        root.unmount();
      } catch {
        // The root may already be torn down when the editor is destroyed.
      }
    });
  }
}

export function createFrontMatterViewPlugin(readOnly = false) {
  return $view(
    frontMatterSchema.node,
    () => (node, view, getPos) => new FrontMatterNodeView(node, view, getPos, readOnly),
  );
}
