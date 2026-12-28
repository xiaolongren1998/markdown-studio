import type { Editor } from '@milkdown/kit/core';
import { $markSchema, $nodeSchema, $remark } from '@milkdown/kit/utils';
import {
  hasAnyMarkdownExtension,
  markdownExtensionsRemarkPlugin,
  normalizeMarkdownExtensions,
  type MarkdownExtensionsConfig,
} from '../../../core/markdown/extensions';

function createInlineExtensionSchema(
  name: 'highlight' | 'superscript' | 'subscript',
  tagName: 'mark' | 'sup' | 'sub',
  domAttrs: Record<string, string> = {},
) {
  return $markSchema(name, () => ({
    parseDOM: [{ tag: tagName }],
    toDOM: () => [tagName, domAttrs, 0],
    parseMarkdown: {
      match: (node) => node.type === name,
      runner: (state, node, markType) => {
        if (state.hasMark(markType)) {
          state.next(node.children);
          return;
        }
        state.openMark(markType);
        state.next(node.children);
        state.closeMark(markType);
      },
    },
    toMarkdown: {
      match: (mark) => mark.type.name === name,
      runner: (state, mark) => {
        state.withMark(mark, name);
      },
    },
  }));
}

export const markdownHighlightSchema = createInlineExtensionSchema('highlight', 'mark', {
  'data-highlight': 'true',
});

export const markdownSuperscriptSchema = createInlineExtensionSchema('superscript', 'sup');

export const markdownSubscriptSchema = createInlineExtensionSchema('subscript', 'sub');

export const markdownDefinitionListSchema = $nodeSchema('definition_list', () => ({
  content: '(definition_term | definition_description)+',
  group: 'block',
  defining: true,
  parseDOM: [{ tag: 'dl' }],
  toDOM: () => ['dl', 0],
  parseMarkdown: {
    match: ({ type }) => type === 'definitionList',
    runner: (state, node, type) => {
      state.openNode(type);
      if (node.children) state.next(node.children);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'definition_list',
    runner: (state, node) => {
      state.openNode('definitionList');
      state.next(node.content);
      state.closeNode();
    },
  },
}));

export const markdownDefinitionTermSchema = $nodeSchema('definition_term', () => ({
  content: 'inline*',
  group: 'block',
  defining: true,
  parseDOM: [{ tag: 'dt' }],
  toDOM: () => ['dt', 0],
  parseMarkdown: {
    match: ({ type }) => type === 'definitionTerm',
    runner: (state, node, type) => {
      state.openNode(type);
      if (node.children) state.next(node.children);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'definition_term',
    runner: (state, node) => {
      state.openNode('definitionTerm');
      state.next(node.content);
      state.closeNode();
    },
  },
}));

export const markdownDefinitionDescriptionSchema = $nodeSchema('definition_description', () => ({
  content: 'inline*',
  group: 'block',
  defining: true,
  parseDOM: [{ tag: 'dd' }],
  toDOM: () => ['dd', 0],
  parseMarkdown: {
    match: ({ type }) => type === 'definitionDescription',
    runner: (state, node, type) => {
      state.openNode(type);
      if (node.children) state.next(node.children);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'definition_description',
    runner: (state, node) => {
      state.openNode('definitionDescription');
      state.next(node.content);
      state.closeNode();
    },
  },
}));

function createMarkdownExtensionsRemarkPlugin(config: MarkdownExtensionsConfig) {
  return $remark(
    'markdownStudioExtensions',
    () => markdownExtensionsRemarkPlugin(config) as never,
  );
}

/**
 * Installs the optional extension syntax schemas and remark transformer on a
 * Milkdown editor. Disabled extensions contribute no schema nodes or marks, so
 * default GFM behavior stays untouched.
 */
export function installMarkdownExtensions(
  editor: Editor,
  value?: Partial<MarkdownExtensionsConfig> | null,
): void {
  const config = normalizeMarkdownExtensions(value);
  if (!hasAnyMarkdownExtension(config)) return;
  editor.use(createMarkdownExtensionsRemarkPlugin(config));
  if (config.highlight) editor.use(markdownHighlightSchema);
  if (config.superscript) editor.use(markdownSuperscriptSchema);
  if (config.subscript) editor.use(markdownSubscriptSchema);
  if (config.definitionList) {
    editor.use(markdownDefinitionListSchema);
    editor.use(markdownDefinitionTermSchema);
    editor.use(markdownDefinitionDescriptionSchema);
  }
}
