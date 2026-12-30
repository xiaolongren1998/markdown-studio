import { forwardRef, memo, useEffect, useImperativeHandle, useMemo, useRef, type CSSProperties } from 'react';
import { Crepe } from '@milkdown/crepe';
import { editorViewCtx, parserCtx, serializerCtx } from '@milkdown/kit/core';
import { Plugin, PluginKey, TextSelection, type EditorState, type Selection } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import { DOMSerializer, type Node as ProseMirrorNode, type Slice } from '@milkdown/kit/prose/model';
import { redo, undo } from '@milkdown/kit/prose/history';
import { uploadConfig } from '@milkdown/kit/plugin/upload';
import { trailingConfig } from '@milkdown/kit/plugin/trailing';
import { $prose, replaceAll } from '@milkdown/kit/utils';
import { extractRemoteImageSources, replaceHtmlImageSources } from './remoteImagePaste';
import { parseMarkdownAst } from '../../core/markdown/adapter';
import {
  getParagraphBeforeContext,
  getPunctuationPairByClose,
  getPunctuationPairByOpen,
  planPairDeletion,
  planPunctuationInput,
} from './inputAssist';
import { createCompositionTracker, isImeComposition } from '../../utils/keyboard';
import {
  PARAGRAPH_FOCUS_DIM_OPACITY,
  type ParagraphFocusDimLevel,
  type ParagraphFocusMode,
} from '../../core/markdown/focus';
import { buildWysiwygFocusDecorations } from './wysiwygFocus';
import {
  collectClipboardImages,
  embedHtmlImageSources,
  imageDataUrlToPngBlob,
  restoreMarkdownImageSources,
  writeClipboardWithImage,
  type ClipboardImageSummary,
} from './imageClipboardCopy';
import { getScrollProgress, setScrollProgress } from './bidirectionalScrollSync';
import { getHeadingScrollAnchor, getScrollTopForHeadingAnchor, type HeadingScrollAnchor } from './headingScrollSync';
import { collectWysiwygMatches } from './wysiwygSearch';
import { getProseMirrorDocumentDiff } from './proseMirrorDocumentDiff';
import { htmlBreakPlugin } from './htmlBreaks';
import {
  createFrontMatterViewPlugin,
  frontMatterRemarkPlugin,
  frontMatterSchema,
} from './frontMatter/frontMatterExtension';
import { createFootnoteViewPlugin } from './footnote/footnoteExtension';
import { FOOTNOTE_PLACEHOLDER, suggestFootnoteIdentifier } from '../../core/markdown/footnote';
import { insertEmptyFrontMatter } from '../../core/markdown/frontMatter';
import { createCodeBlockCopyFeedback } from './codeBlockCopyFeedback';
import { createBlockPointerDrag } from './blockDrag';
import { installMarkdownExtensions } from './extensions/markdownExtensionsExtension';
import {
  markdownExtensionsKey,
  normalizeMarkdownExtensions,
  type MarkdownExtensionsConfig,
} from '../../core/markdown/extensions';
import { computeSelectionStats, type SelectionStats } from '../../core/markdown/outline';
import { createCrepeLocales } from './crepeLocale';
import { useI18n } from '../../i18n/useI18n';
import { tableColumnMenuIcon, tableRowMenuIcon } from './crepeTableIcons';
import '@milkdown/crepe/theme/common/style.css';
import '@milkdown/crepe/theme/frame.css';

export interface EditorNavigationState {
  scrollProgress: number;
  headingAnchor: HeadingScrollAnchor | null;
  cursorLine: number | null;
  offset: number | null;
}

export interface EditorSelectionContent {
  markdown: string;
  html: string | null;
  text: string;
}

export interface EditorHandle {
  getMarkdown: () => string;
  getSelectionContent?: () => EditorSelectionContent | null;
  focus?: () => void;
  getNavigationState?: () => EditorNavigationState | null;
  undo?: () => boolean;
  redo?: () => boolean;
  scrollToHeading?: (line: number, text: string) => void;
  insertText?: (snippet: string) => void;
  insertImage?: (src: string, alt?: string) => void;
  insertFrontMatter?: () => boolean;
  insertFootnote?: () => boolean;
  selectRange?: (from: number, to: number) => void;
  findTextMatches?: (query: string, caseSensitive?: boolean, wholeWord?: boolean) => Array<{ from: number; to: number }>;
  selectTextMatch?: (query: string, caseSensitive: boolean, index: number, wholeWord?: boolean) => boolean;
  replaceTextMatch?: (query: string, replacement: string, caseSensitive: boolean, index: number, wholeWord?: boolean) => boolean;
  replaceAllTextMatches?: (query: string, replacement: string, caseSensitive: boolean, wholeWord?: boolean) => number;
  replaceRange?: (from: number, to: number, replacement: string, nextSelection?: { from: number; to: number }) => boolean;
  replaceRanges?: (ranges: Array<{ from: number; to: number }>, replacement: string, nextSelection?: { from: number; to: number }) => boolean;
  applyMarkdownEdits?: (edits: Array<{ from: number; to: number; insert: string }>, nextMarkdown: string) => boolean;
  scrollToLine?: (line: number) => boolean;
  setSearchHighlights?: (query: string, caseSensitive: boolean, activeIndex: number, wholeWord?: boolean) => void;
  scrollToProgress?: (progress: number) => void;
  scrollToHeadingAnchor?: (anchor: HeadingScrollAnchor) => boolean;
}

interface WysiwygEditorProps {
  initialValue: string;
  docVersion: number;
  readOnly?: boolean;
  typewriterMode?: boolean;
  autoPairPunctuation?: boolean;
  wrapSelectionWithPair?: boolean;
  paragraphFocusMode?: ParagraphFocusMode;
  paragraphFocusDimLevel?: ParagraphFocusDimLevel;
  sentenceFocusHighlight?: boolean;
  extensions?: Partial<MarkdownExtensionsConfig> | null;
  onUploadImage?: (file: File) => Promise<string>;
  onImportRemoteImage?: (url: string) => Promise<string>;
  proxyImageUrl?: (url: string) => Promise<string> | string;
  resolveImageDataUrl?: (url: string) => Promise<string | null>;
  onOpenLink?: (href: string) => void;
  onChange?: (markdown: string) => void;
  onSelectionChange?: (stats: SelectionStats | null) => void;
  onSelectionPresenceChange?: (hasSelection: boolean) => void;
  onReady?: () => void;
  onScrollProgress?: (progress: number, anchor?: HeadingScrollAnchor | null) => void;
  onCursorHeadingIndex?: (index: number | null) => void;
}

function resolveWysiwygScrollContainer(root: HTMLElement | null): HTMLElement | null {
  if (!root) return null;
  return (root.closest('.split-pane-right') ??
    root.closest('.editor-workspace')) as HTMLElement | null;
}

function centerActiveCaretInScrollContainer(container: HTMLElement | null): void {
  if (!container) return;
  const scrollParent = container.closest('.editor-workspace');
  if (!scrollParent) return;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;

  const range = sel.getRangeAt(0);
  let rect = range.getBoundingClientRect();
  if (rect.height === 0 && rect.top === 0) {
    const focusEl =
      range.startContainer instanceof HTMLElement
        ? range.startContainer
        : range.startContainer.parentElement;
    if (!focusEl) return;
    rect = focusEl.getBoundingClientRect();
  }

  const parentRect = scrollParent.getBoundingClientRect();
  const targetOffset = rect.top - parentRect.top - parentRect.height / 2 + rect.height / 2;
  if (Math.abs(targetOffset) > 12) {
    scrollParent.scrollBy({ top: targetOffset, behavior: 'smooth' });
  }
}

function createDocumentLinkClickPlugin(
  getOnOpenLink: () => ((href: string) => void) | undefined,
) {
  return $prose(() => new Plugin({
    props: {
      handleClick: (view, pos, event) => {
        if (!event.ctrlKey && !event.metaKey) return false;
        const $pos = view.state.doc.resolve(Math.min(pos, view.state.doc.content.size));
        const linkMark = [...$pos.marks(), ...($pos.nodeAfter?.marks ?? [])]
          .find((mark) => mark.type.name === 'link');
        const href = linkMark?.attrs.href;
        if (typeof href !== 'string' || !href) return false;
        event.preventDefault();
        getOnOpenLink()?.(href);
        return true;
      },
    },
  }));
}

const searchHighlightKey = new PluginKey<DecorationSet>('markdownStudioSearchHighlights');
const searchHighlightPlugin = $prose(() => new Plugin<DecorationSet>({
  key: searchHighlightKey,
  state: {
    init: () => DecorationSet.empty,
    apply(transaction, decorations) {
      const next = transaction.getMeta(searchHighlightKey) as DecorationSet | undefined;
      return next ?? decorations.map(transaction.mapping, transaction.doc);
    },
  },
  props: {
    decorations(state) {
      return searchHighlightKey.getState(state) ?? DecorationSet.empty;
    },
  },
}));

const pendingReadonlyScrollRestores = new WeakMap<
  HTMLElement,
  { sequence: number; scrollTop: number }
>();

function isProtectedProseMirrorNodeType(type: { name: string; spec: { code?: boolean } }): boolean {
  return type.spec.code === true || /code|math|html/i.test(type.name);
}

function isProtectedProseMirrorMarkType(type: { name: string; spec: { code?: boolean } }): boolean {
  return type.spec.code === true || /code|math|link/i.test(type.name);
}

function isProtectedProseMirrorRange(state: EditorState, from: number, to: number): boolean {
  const isProtectedAt = (pos: number): boolean => {
    const $pos = state.doc.resolve(pos);
    for (let depth = $pos.depth; depth > 0; depth -= 1) {
      const node = $pos.node(depth);
      if (isProtectedProseMirrorNodeType(node.type as unknown as { name: string; spec: { code?: boolean } })) {
        return true;
      }
    }
    const marks = [
      ...$pos.marks(),
      ...($pos.nodeAfter?.marks ?? []),
      ...($pos.nodeBefore?.marks ?? []),
    ];
    return marks.some((mark) =>
      isProtectedProseMirrorMarkType(mark.type as unknown as { name: string; spec: { code?: boolean } }),
    );
  };
  if (isProtectedAt(from)) return true;
  if (from === to) return false;
  let protectedBetween = false;
  state.doc.nodesBetween(from, to, (node) => {
    if (isProtectedProseMirrorNodeType(node.type as unknown as { name: string; spec: { code?: boolean } })) {
      protectedBetween = true;
      return false;
    }
    return true;
  });
  if (protectedBetween) return true;
  return isProtectedAt(to);
}

function getProseMirrorBlockBefore(state: EditorState, pos: number): string {
  const $pos = state.doc.resolve(pos);
  return $pos.parent.textBetween(0, $pos.parentOffset, '\n', '\0');
}

function getProseMirrorBlockAfter(state: EditorState, pos: number): string {
  const $pos = state.doc.resolve(pos);
  return $pos.parent
    .textBetween($pos.parentOffset, $pos.parent.content.size, '\n', '\0')
    .slice(0, 2);
}

function getProseMirrorCharBefore(state: EditorState, pos: number): string {
  const $pos = state.doc.resolve(pos);
  if ($pos.parentOffset <= 0) return '';
  return $pos.parent.textBetween($pos.parentOffset - 1, $pos.parentOffset, '\n', '\0').slice(-1);
}

function getProseMirrorCharAfter(state: EditorState, pos: number): string {
  const $pos = state.doc.resolve(pos);
  if ($pos.parentOffset >= $pos.parent.content.size) return '';
  return $pos.parent
    .textBetween($pos.parentOffset, $pos.parentOffset + 1, '\n', '\0')
    .slice(0, 1);
}

export function countProseMirrorHeadings(doc: ProseMirrorNode): number {
  let count = 0;
  doc.descendants((node) => {
    if (node.type.name === 'heading') count += 1;
  });
  return count;
}

/**
 * Returns the 0-based index of the heading containing the cursor position, or
 * of the last heading before it. Returns null when the position sits before the
 * first heading.
 */
export function findProseMirrorHeadingIndexAtPos(
  doc: ProseMirrorNode,
  pos: number,
): number | null {
  let headingIndex = -1;
  let active: number | null = null;
  doc.descendants((node, nodePos) => {
    if (node.type.name !== 'heading') return true;
    headingIndex += 1;
    if (nodePos <= pos) {
      active = headingIndex;
    }
    return true;
  });
  return active;
}

function syncReadonlyDocument(
  crepe: Crepe,
  root: HTMLElement,
  markdown: string,
  onHeadingCount?: (count: number) => void,
): void {
  try {
    const parser = crepe.editor.action((ctx) => ctx.get(parserCtx));
    const parsed = parser(markdown);
    if (!parsed) return;
    onHeadingCount?.(countProseMirrorHeadings(parsed));
    const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
    // Crepe already initialized the editor with this Markdown. Avoid a
    // redundant transaction and, importantly, avoid scheduling a stale
    // scroll restoration against the initial scroll position.
    const diff = getProseMirrorDocumentDiff(view.state.doc, parsed);
    if (!diff) return;
    const scrollContainer = root.closest('.split-pane-right') as HTMLElement | null;
    const pendingRestore = scrollContainer
      ? pendingReadonlyScrollRestores.get(scrollContainer)
      : undefined;
    const previousScrollTop = pendingRestore?.scrollTop ?? scrollContainer?.scrollTop ?? 0;
    // This is a read-only projection, not an editing operation. Apply the
    // document transaction directly so appendTransaction hooks cannot rewrite
    // parser-owned source metadata after the exact target document is built.
    // EditorView still reconciles the document and preserves unchanged nodes.
    const transaction = view.state.tr.replace(diff.from, diff.to, diff.slice);
    view.updateState(view.state.apply(transaction));
    if (scrollContainer) {
      const sequence = (pendingRestore?.sequence ?? 0) + 1;
      pendingReadonlyScrollRestores.set(scrollContainer, {
        sequence,
        scrollTop: previousScrollTop,
      });

      // Restore immediately to avoid a visible jump, then restore after layout
      // settles. A newer document update invalidates this scheduled callback.
      scrollContainer.scrollTop = previousScrollTop;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const latestRestore = pendingReadonlyScrollRestores.get(scrollContainer);
          if (latestRestore?.sequence !== sequence) return;
          scrollContainer.scrollTop = latestRestore.scrollTop;
          pendingReadonlyScrollRestores.delete(scrollContainer);
        });
      });
    }
  } catch {
    // Retry naturally on the next preview update if the editor is not ready.
  }
}


export const WysiwygEditor = memo(forwardRef<EditorHandle, WysiwygEditorProps>(
  function WysiwygEditor(
    {
      initialValue,
      docVersion,
      readOnly = false,
      typewriterMode = false,
      autoPairPunctuation = true,
      wrapSelectionWithPair = true,
      paragraphFocusMode = 'off',
      paragraphFocusDimLevel = 'medium',
      sentenceFocusHighlight = false,
      extensions,
      onUploadImage,
      onImportRemoteImage,
      proxyImageUrl,
      resolveImageDataUrl,
      onOpenLink,
      onChange,
      onSelectionChange,
      onSelectionPresenceChange,
      onReady,
      onScrollProgress,
      onCursorHeadingIndex,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const { language } = useI18n();
    const crepeLocales = useMemo(() => createCrepeLocales(language), [language]);
    const buildKey = `${markdownExtensionsKey(extensions)}|${language}`;
    const crepeRef = useRef<Crepe | null>(null);
    const latestMarkdownRef = useRef<string>(initialValue);
    const extensionConfigRef = useRef(normalizeMarkdownExtensions(extensions));
    extensionConfigRef.current = normalizeMarkdownExtensions(extensions);
    const lastExtensionsKeyRef = useRef(buildKey);
    const outlineHeadingCountRef = useRef(0);
    const initialValueRef = useRef(initialValue);
    initialValueRef.current = initialValue;
    const onChangeRef = useRef(onChange);
    const onSelectionChangeRef = useRef(onSelectionChange);
    const onSelectionPresenceChangeRef = useRef(onSelectionPresenceChange);
    const onReadyRef = useRef(onReady);
    const onScrollProgressRef = useRef(onScrollProgress);
    const onCursorHeadingIndexRef = useRef(onCursorHeadingIndex);
    const suppressScrollEventRef = useRef(false);
    const onUploadImageRef = useRef(onUploadImage);
    const onImportRemoteImageRef = useRef(onImportRemoteImage);
    const replayingPasteRef = useRef(false);
    const proxyImageUrlRef = useRef(proxyImageUrl);
    const resolveImageDataUrlRef = useRef(resolveImageDataUrl);
    const onOpenLinkRef = useRef(onOpenLink);
    const typewriterRef = useRef(typewriterMode);
    const autoPairRef = useRef(autoPairPunctuation);
    const wrapSelectionRef = useRef(wrapSelectionWithPair);
    const focusConfigRef = useRef({
      mode: paragraphFocusMode,
      sentenceHighlight: sentenceFocusHighlight,
    });
    const compositionTrackerRef = useRef(createCompositionTracker());
    autoPairRef.current = autoPairPunctuation;
    wrapSelectionRef.current = wrapSelectionWithPair;
    focusConfigRef.current = {
      mode: paragraphFocusMode,
      sentenceHighlight: sentenceFocusHighlight,
    };

    onOpenLinkRef.current = onOpenLink;
    onChangeRef.current = onChange;
    onSelectionChangeRef.current = onSelectionChange;
    onSelectionPresenceChangeRef.current = onSelectionPresenceChange;
    onReadyRef.current = onReady;
    onScrollProgressRef.current = onScrollProgress;
    onCursorHeadingIndexRef.current = onCursorHeadingIndex;
    onUploadImageRef.current = onUploadImage;
    onImportRemoteImageRef.current = onImportRemoteImage;
    proxyImageUrlRef.current = proxyImageUrl;
    resolveImageDataUrlRef.current = resolveImageDataUrl;
    typewriterRef.current = typewriterMode;

    useImperativeHandle(
      ref,
      () => ({
        getMarkdown: () => {
          if (crepeRef.current) {
            try {
              return crepeRef.current.getMarkdown();
            } catch {
              return latestMarkdownRef.current;
            }
          }
          return latestMarkdownRef.current;
        },
        getSelectionContent: () => {
          const crepe = crepeRef.current;
          if (!crepe) return null;
          try {
            const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
            const { selection } = view.state;
            if (selection.empty) return null;
            const slice = selection.content();
            const wrap = document.createElement('div');
            wrap.appendChild(
              DOMSerializer.fromSchema(view.state.schema).serializeFragment(slice.content),
            );
            let markdown = '';
            try {
              const serializer = crepe.editor.action((ctx) => ctx.get(serializerCtx));
              const doc = view.state.schema.topNodeType.createAndFill(undefined, slice.content);
              if (doc) markdown = serializer(doc);
            } catch {
              // Fall back to plain text extraction below.
            }
            const text = slice.content.textBetween(0, slice.content.size, '\n\n');
            if (!markdown && !text && wrap.innerHTML.trim().length === 0) return null;
            return { markdown, html: wrap.innerHTML, text };
          } catch {
            return null;
          }
        },
        scrollToProgress: (progress: number) => {
          const root = containerRef.current;
          const scrollContainer = resolveWysiwygScrollContainer(root);
          if (!scrollContainer) return;
          setScrollProgress(scrollContainer, progress);
        },
        scrollToHeadingAnchor: (anchor: HeadingScrollAnchor) => {
          const root = containerRef.current;
          const scrollContainer = resolveWysiwygScrollContainer(root);
          if (!root || !scrollContainer) return false;
          const domHeadings = Array.from(root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6'));
          if (outlineHeadingCountRef.current !== domHeadings.length) return false;
          const containerRect = scrollContainer.getBoundingClientRect();
          const positions = domHeadings.map((heading) =>
            heading.getBoundingClientRect().top - containerRect.top + scrollContainer.scrollTop,
          );
          const maxScrollTop = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);
          const target = getScrollTopForHeadingAnchor(anchor, positions, maxScrollTop);
          if (target === null) return false;
          suppressScrollEventRef.current = true;
          scrollContainer.scrollTop = target;
          requestAnimationFrame(() => {
            suppressScrollEventRef.current = false;
          });
          return true;
        },
        getNavigationState: () => {
          const root = containerRef.current;
          if (!root) return null;
          const scrollContainer = resolveWysiwygScrollContainer(root);
          if (!scrollContainer) return null;
          const domHeadings = Array.from(root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6'));
          const containerRect = scrollContainer.getBoundingClientRect();
          const positions =
            outlineHeadingCountRef.current === domHeadings.length
              ? domHeadings.map(
                  (heading) =>
                    heading.getBoundingClientRect().top - containerRect.top + scrollContainer.scrollTop,
                )
              : [];
          const maxScrollTop = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);
          const anchor = getHeadingScrollAnchor(scrollContainer.scrollTop, positions, maxScrollTop);
          let offset: number | null = null;
          const crepe = crepeRef.current;
          if (crepe) {
            try {
              offset = crepe.editor.action((ctx) => ctx.get(editorViewCtx)).state.selection.from;
            } catch {
              offset = null;
            }
          }
          return {
            scrollProgress: getScrollProgress(scrollContainer),
            headingAnchor: anchor,
            cursorLine: null,
            offset,
          };
        },
        focus: () => {
          const crepe = crepeRef.current;
          if (!crepe) return;
          crepe.editor.action((ctx) => ctx.get(editorViewCtx)).focus();
        },
        undo: () => {
          const crepe = crepeRef.current;
          if (!crepe) return false;
          const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
          const handled = undo(view.state, view.dispatch, view);
          if (handled) view.focus();
          return handled;
        },
        redo: () => {
          const crepe = crepeRef.current;
          if (!crepe) return false;
          const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
          const handled = redo(view.state, view.dispatch, view);
          if (handled) view.focus();
          return handled;
        },
        findTextMatches: (query: string, caseSensitive = false, wholeWord = false) => {
          const crepe = crepeRef.current;
          if (!crepe) return [];
          const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
          return collectWysiwygMatches(view.state.doc, query, caseSensitive, wholeWord);
        },
        selectTextMatch: (query: string, caseSensitive: boolean, index: number, wholeWord = false) => {
          const crepe = crepeRef.current;
          if (!crepe) return false;
          const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
          const matches = collectWysiwygMatches(view.state.doc, query, caseSensitive, wholeWord);
          if (matches.length === 0) return false;
          const match = matches[((index % matches.length) + matches.length) % matches.length];
          const selection = TextSelection.create(view.state.doc, match.from, match.to);
          view.dispatch(view.state.tr.setSelection(selection).scrollIntoView());
          view.focus();
          return true;
        },
        replaceTextMatch: (
          query: string,
          replacement: string,
          caseSensitive: boolean,
          index: number,
          wholeWord = false,
        ) => {
          const crepe = crepeRef.current;
          if (!crepe) return false;
          const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
          const matches = collectWysiwygMatches(view.state.doc, query, caseSensitive, wholeWord);
          if (matches.length === 0) return false;
          const match = matches[((index % matches.length) + matches.length) % matches.length];
          const transaction = view.state.tr.insertText(replacement, match.from, match.to);
          const nextMatches = collectWysiwygMatches(transaction.doc, query, caseSensitive, wholeWord);
          if (nextMatches.length > 0) {
            const next = nextMatches[Math.min(index, nextMatches.length - 1)];
            transaction.setSelection(TextSelection.create(transaction.doc, next.from, next.to));
          } else {
            const cursor = Math.min(match.from + replacement.length, transaction.doc.content.size - 1);
            transaction.setSelection(TextSelection.create(transaction.doc, cursor));
          }
          view.dispatch(transaction.scrollIntoView());
          view.focus();
          return true;
        },
        replaceAllTextMatches: (
          query: string,
          replacement: string,
          caseSensitive: boolean,
          wholeWord = false,
        ) => {
          const crepe = crepeRef.current;
          if (!crepe) return 0;
          const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
          const matches = collectWysiwygMatches(view.state.doc, query, caseSensitive, wholeWord);
          if (matches.length === 0) return 0;
          let transaction = view.state.tr;
          for (const match of [...matches].reverse()) {
            transaction = transaction.insertText(replacement, match.from, match.to);
          }
          view.dispatch(transaction.scrollIntoView());
          view.focus();
          return matches.length;
        },
        setSearchHighlights: (
          query: string,
          caseSensitive: boolean,
          activeIndex: number,
          wholeWord = false,
        ) => {
          const crepe = crepeRef.current;
          if (!crepe) return;
          const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
          const currentDecorations = searchHighlightKey.getState(view.state) ?? DecorationSet.empty;
          if (!query && currentDecorations.find().length === 0) return;
          const matches = collectWysiwygMatches(view.state.doc, query, caseSensitive, wholeWord);
          const decorations = matches.map((match, index) =>
            Decoration.inline(match.from, match.to, {
              class: index === activeIndex
                ? 'wysiwyg-search-match wysiwyg-search-match-active'
                : 'wysiwyg-search-match',
            }),
          );
          view.dispatch(view.state.tr.setMeta(searchHighlightKey, DecorationSet.create(view.state.doc, decorations)));
        },
        scrollToHeading: (_line: number, text: string) => {
          const root = containerRef.current;
          if (!root) return;
          const headings = root.querySelectorAll('h1, h2, h3, h4, h5, h6');
          const targetText = text.trim();
          for (const heading of headings) {
            if (heading.textContent?.trim() === targetText) {
              heading.scrollIntoView({ behavior: 'smooth', block: 'start' });
              break;
            }
          }
        },
        insertText: (snippet: string) => {
          const crepe = crepeRef.current;
          if (!crepe) return;
          const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
          const { from, to } = view.state.selection;
          view.dispatch(view.state.tr.insertText(snippet, from, to));
          view.focus();
        },
        insertImage: (src: string, alt = 'image') => {
          const root = containerRef.current;
          if (!root) return;
          const editable = root.querySelector('[contenteditable="true"]') as HTMLElement | null;
          if (!editable) return;
          editable.focus();
          const dt = new DataTransfer();
          const safeSrc = src.replace(/"/g, '&quot;');
          const safeAlt = alt.replace(/"/g, '&quot;');
          dt.setData('text/html', `<img src="${safeSrc}" alt="${safeAlt}" />`);
          const pasteEvent = new ClipboardEvent('paste', {
            clipboardData: dt,
            bubbles: true,
            cancelable: true,
          });
          editable.dispatchEvent(pasteEvent);
        },
        insertFrontMatter: () => {
          const crepe = crepeRef.current;
          if (!crepe) return false;
          try {
            const result = insertEmptyFrontMatter(crepe.getMarkdown());
            if (result.changed) {
              crepe.editor.action(replaceAll(result.markdown));
              latestMarkdownRef.current = result.markdown;
            }
          } catch {
            return false;
          }
          requestAnimationFrame(() => {
            const root = containerRef.current;
            if (!root) return;
            const card = root.querySelector<HTMLElement>(
              '.front-matter-node .front-matter-value-input, .front-matter-node .front-matter-key-input, .front-matter-node .front-matter-toggle',
            );
            card?.focus();
          });
          return true;
        },
        insertFootnote: () => {
          const crepe = crepeRef.current;
          if (!crepe) return false;
          try {
            const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
            const state = view.state;
            const referenceType = state.schema.nodes.footnote_reference;
            const definitionType = state.schema.nodes.footnote_definition;
            const paragraphType = state.schema.nodes.paragraph;
            if (!referenceType || !definitionType || !paragraphType) return false;
            const { $from, $to } = state.selection;
            if (!$from.parent.inlineContent || !$to.parent.inlineContent) return false;
            for (let depth = $from.depth; depth > 0; depth -= 1) {
              if ($from.node(depth).type.name === 'footnote_definition') return false;
            }
            const existingLabels: string[] = [];
            state.doc.descendants((node) => {
              if (
                node.type.name === 'footnote_reference' ||
                node.type.name === 'footnote_definition'
              ) {
                const label = node.attrs.label;
                if (typeof label === 'string') existingLabels.push(label);
              }
            });
            const identifier = suggestFootnoteIdentifier(existingLabels);
            const referenceNode = referenceType.create({ label: identifier });
            const placeholderParagraph = paragraphType.create(
              null,
              state.schema.text(FOOTNOTE_PLACEHOLDER),
            );
            const definitionNode = definitionType.create(
              { label: identifier },
              placeholderParagraph,
            );
            let transaction = state.tr.insert(state.selection.to, referenceNode);
            const trailingParagraph = transaction.doc.lastChild;
            const definitionPos =
              transaction.doc.childCount > 1 &&
              trailingParagraph?.type.name === 'paragraph' &&
              trailingParagraph.content.size === 0
                ? transaction.doc.content.size - trailingParagraph.nodeSize
                : transaction.doc.content.size;
            transaction = transaction.insert(definitionPos, definitionNode);
            const placeholderFrom = definitionPos + 2;
            const placeholderTo = placeholderFrom + FOOTNOTE_PLACEHOLDER.length;
            transaction = transaction.setSelection(
              TextSelection.create(transaction.doc, placeholderFrom, placeholderTo),
            );
            view.dispatch(transaction.scrollIntoView());
            view.focus();
            return true;
          } catch {
            return false;
          }
        },
        applyMarkdownEdits: (_edits, nextMarkdown) => {
          const crepe = crepeRef.current;
          if (!crepe) return false;
          try {
            crepe.editor.action(replaceAll(nextMarkdown));
            latestMarkdownRef.current = nextMarkdown;
            const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
            view.focus();
            return true;
          } catch {
            return false;
          }
        },
        scrollToLine: (line) => {
          const crepe = crepeRef.current;
          if (!crepe) return false;
          let markdown = latestMarkdownRef.current;
          try {
            markdown = crepe.getMarkdown();
          } catch {
            // Fall back to the last known markdown source.
          }
          let blockIndex = 0;
          try {
            const ast = parseMarkdownAst(markdown, extensionConfigRef.current);
            const blocks = ast.children.filter((child) => Boolean(child.position));
            if (blocks.length > 0) {
              let found = 0;
              for (let index = 0; index < blocks.length; index += 1) {
                const startLine = blocks[index].position?.start.line ?? 1;
                if (startLine <= line) found = index;
                else break;
              }
              blockIndex = found;
            }
          } catch {
            blockIndex = 0;
          }
          const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
          const doc = view.state.doc;
          if (doc.childCount === 0) return false;
          const index = Math.max(0, Math.min(blockIndex, doc.childCount - 1));
          let pos = 0;
          for (let i = 0; i < index; i += 1) pos += doc.child(i).nodeSize;
          const dom = view.nodeDOM(pos);
          if (dom instanceof HTMLElement) {
            if (typeof dom.scrollIntoView === 'function') {
              dom.scrollIntoView({ block: 'center', behavior: 'smooth' });
            }
            return true;
          }
          return false;
        },
      }),
      [],
    );

    useEffect(() => {
      const root = containerRef.current;
      if (!root) return;

      let disposed = false;
      let caretFrame: number | null = null;
      const scheduleCaretCenter = () => {
        if (!typewriterRef.current || caretFrame !== null) return;
        caretFrame = requestAnimationFrame(() => {
          caretFrame = null;
          centerActiveCaretInScrollContainer(root);
        });
      };
      const preserveLatestMarkdown = lastExtensionsKeyRef.current !== buildKey;
      lastExtensionsKeyRef.current = buildKey;
      const initialDocument = preserveLatestMarkdown && !readOnly
        ? latestMarkdownRef.current
        : initialValueRef.current;
      if (!preserveLatestMarkdown) {
        latestMarkdownRef.current = initialDocument;
      }
      outlineHeadingCountRef.current = 0;
      const copyFeedback = createCodeBlockCopyFeedback({ root });
      const blockDrag = createBlockPointerDrag({
        root,
        getView: () => {
          const crepe = crepeRef.current;
          if (!crepe) return null;
          try {
            return crepe.editor.action((ctx) => ctx.get(editorViewCtx));
          } catch {
            return null;
          }
        },
      });

      const crepe = new Crepe({
        root,
        defaultValue: initialDocument,
        // Keep untouched Markdown blocks byte-for-byte where the serializer
        // can map them back to the original source.
        preserveSource: true,
        // Keep table editing explicitly enabled instead of relying on Crepe's
        // current defaults. Put the caret on the first click in a cell so
        // ordinary text editing does not require a second click.
        features: {
          [Crepe.Feature.Table]: true,
        },
        featureConfigs: {
          [Crepe.Feature.BlockEdit]: crepeLocales.blockEdit,
          [Crepe.Feature.Placeholder]: crepeLocales.placeholder,
          [Crepe.Feature.Toolbar]: crepeLocales.toolbar,
          [Crepe.Feature.LinkTooltip]: crepeLocales.linkTooltip,
          [Crepe.Feature.Table]: {
            selectCellOnClick: false,
            colDragHandleIcon: tableColumnMenuIcon,
            rowDragHandleIcon: tableRowMenuIcon,
          },
          [Crepe.Feature.CodeMirror]: {
            ...crepeLocales.codeMirror,
            onCopy: () => copyFeedback.onCopy(),
          },
          [Crepe.Feature.ImageBlock]: {
            ...crepeLocales.imageBlock,
            onUpload: async (file: File) => {
              if (onUploadImageRef.current) {
                return onUploadImageRef.current(file);
              }
              return URL.createObjectURL(file);
            },
            proxyDomURL: (url: string) => {
              if (proxyImageUrlRef.current) {
                return proxyImageUrlRef.current(url);
              }
              return url;
            },
          },
        },
      });

      crepe.editor.use(htmlBreakPlugin);
      crepe.editor.use(frontMatterRemarkPlugin);
      crepe.editor.use(frontMatterSchema);
      crepe.editor.use(createFrontMatterViewPlugin(readOnly));
      crepe.editor.use(createFootnoteViewPlugin(readOnly));
      installMarkdownExtensions(crepe.editor, extensionConfigRef.current);
      crepe.editor.use(searchHighlightPlugin);
      crepe.editor.use($prose(() => new Plugin({
        props: {
          decorations(state) {
            return buildWysiwygFocusDecorations(state, focusConfigRef.current);
          },
        },
      })));
      crepe.editor.use(createDocumentLinkClickPlugin(() => onOpenLinkRef.current));

      // Browser context-menu image copies often provide an HTML fragment plus
      // an image file in ClipboardData.files. Enable Milkdown's HTML-file
      // uploader so the image is persisted through onUpload instead of
      // inserting the original HTML <img> node into the Markdown document.
      crepe.editor.config((ctx) => {
        ctx.update(uploadConfig.key, (previous) => ({
          ...previous,
          enableHtmlFileUploader: true,
        }));
        // A read-only preview is a faithful projection of parsed Markdown,
        // not an editable surface. Milkdown's trailing plugin normally adds
        // an empty paragraph after block nodes such as fenced code blocks;
        // disable that normalization only for read-only instances so preview
        // transactions can retain the exact parser document.
        if (readOnly) {
          ctx.update(trailingConfig.key, (previous) => ({
            ...previous,
            shouldAppend: () => false,
          }));
        }
      });

      crepe.on((listener) => {
        let lastHeadingIndex: number | null = null;
        const emitHeadingIndex = (view: { state: EditorState }) => {
          try {
            const index = findProseMirrorHeadingIndexAtPos(
              view.state.doc,
              view.state.selection.from,
            );
            if (index !== lastHeadingIndex) {
              lastHeadingIndex = index;
              onCursorHeadingIndexRef.current?.(index);
            }
          } catch {
            // Editor view may be torn down during unmount.
          }
        };
        listener.markdownUpdated((ctx, markdown, prevMarkdown) => {
          if (markdown !== prevMarkdown) {
            latestMarkdownRef.current = markdown;
            outlineHeadingCountRef.current = countProseMirrorHeadings(
              ctx.get(editorViewCtx).state.doc,
            );
            onChangeRef.current?.(markdown);
            scheduleCaretCenter();
            if (!readOnly) {
              emitHeadingIndex(ctx.get(editorViewCtx));
            }
          }
        });
        if (!readOnly) {
          let lastSelectionText: string | null = null;
          let lastSelectionPresence: boolean | null = null;
          const emitSelectionPresence = (hasSelection: boolean) => {
            if (lastSelectionPresence === hasSelection) return;
            lastSelectionPresence = hasSelection;
            onSelectionPresenceChangeRef.current?.(hasSelection);
          };
          const emitSelectionText = (text: string | null) => {
            const normalized = text && text.trim().length > 0 ? text : null;
            if (lastSelectionText === normalized) return;
            lastSelectionText = normalized;
            onSelectionChangeRef.current?.(
              normalized === null ? null : computeSelectionStats(normalized),
            );
          };
          const emitSelection = (selection: Selection) => {
            emitSelectionPresence(!selection.empty);
            if (selection.empty) {
              emitSelectionText(null);
              return;
            }
            emitSelectionText(
              selection.$from.doc.textBetween(selection.from, selection.to, '\n'),
            );
          };
          listener.selectionUpdated((ctx, selection) => {
            emitSelection(selection);
            emitHeadingIndex(ctx.get(editorViewCtx));
          });
          listener.blur(() => {
            emitSelectionPresence(false);
            emitSelectionText(null);
          });
          listener.focus((ctx) => {
            try {
              const view = ctx.get(editorViewCtx);
              emitSelection(view.state.selection);
              emitHeadingIndex(view);
            } catch {
              emitSelectionText(null);
            }
          });
        }
      });

      crepe.create().then(() => {
        if (disposed) {
          crepe.destroy();
          return;
        }
        if (readOnly) {
          crepe.setReadonly(true);
        }
        crepeRef.current = crepe;
        outlineHeadingCountRef.current = countProseMirrorHeadings(
          crepe.editor.action((ctx) => ctx.get(editorViewCtx).state.doc),
        );
        // Crepe has already initialized defaultValue. Only synchronize when
        // the prop changed while create() was still pending.
        if (readOnly && initialValueRef.current !== initialDocument) {
          syncReadonlyDocument(crepe, root, initialValueRef.current, (count) => {
            outlineHeadingCountRef.current = count;
          });
          latestMarkdownRef.current = initialValueRef.current;
        }
        onReadyRef.current?.();
      });

      const replayPasteIntoEditor = (
        editable: HTMLElement,
        html: string,
        plainText: string,
      ) => {
        const transfer = new DataTransfer();
        transfer.setData('text/html', html);
        if (plainText) transfer.setData('text/plain', plainText);

        replayingPasteRef.current = true;
        try {
          editable.focus();
          editable.dispatchEvent(
            new ClipboardEvent('paste', {
              clipboardData: transfer,
              bubbles: true,
              cancelable: true,
            }),
          );
        } finally {
          replayingPasteRef.current = false;
        }
      };

      // A webpage copy can contain only an HTML <img src="https://…"> and no
      // binary clipboard file. Milkdown can display that URL but cannot save it
      // through ImageBlock.onUpload. Import those HTML-only images before the
      // paste reaches ProseMirror, then replay the same fragment with local URLs.
      const handleRemoteImagePaste = (event: ClipboardEvent) => {
        if (readOnly || replayingPasteRef.current) return;
        const clipboard = event.clipboardData;
        if (!clipboard) return;

        const html = clipboard.getData('text/html');
        const plainText = clipboard.getData('text/plain');

        // An in-app image copy embeds data URLs for external paste targets and
        // keeps the Markdown destination in data-markdown-src. Restore the
        // original reference before ProseMirror parses the fragment so pasting
        // back into the editor does not insert a data URL or re-upload a file.
        if (html) {
          const restored = restoreMarkdownImageSources(html);
          if (restored.restored) {
            event.preventDefault();
            event.stopImmediatePropagation();
            const editable = root.querySelector('[contenteditable="true"]') as HTMLElement | null;
            if (editable) {
              replayPasteIntoEditor(editable, restored.html, plainText);
            }
            return;
          }
        }

        const importRemoteImage = onImportRemoteImageRef.current;
        if (!importRemoteImage || !html) return;

        const hasImageFile =
          Array.from(clipboard.files).some((file) => file.type.startsWith('image/')) ||
          Array.from(clipboard.items).some(
            (item) => item.kind === 'file' && item.type.startsWith('image/'),
          );
        if (hasImageFile) return;

        const remoteSources = extractRemoteImageSources(html);
        if (remoteSources.length === 0) return;

        event.preventDefault();
        event.stopImmediatePropagation();

        void (async () => {
          const replacements = new Map<string, string>();
          for (const source of remoteSources) {
            try {
              replacements.set(source, await importRemoteImage(source));
            } catch {
              // App-level error handling has already informed the user.
              // Preserve the original URL for any image that failed to download.
            }
          }

          if (!root.isConnected) return;
          const editable = root.querySelector('[contenteditable="true"]') as HTMLElement | null;
          if (!editable) return;

          replayPasteIntoEditor(editable, replaceHtmlImageSources(html, replacements), plainText);
        })();
      };

      interface PendingImageCopy {
        token: number;
        slice: Slice;
        summary: ClipboardImageSummary;
      }
      let copySequence = 0;
      const pendingImageCopies = new WeakMap<Event, PendingImageCopy>();

      const serializeSliceFallback = (slice: Slice): { html: string; text: string } => {
        try {
          const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
          const wrap = document.createElement('div');
          wrap.appendChild(
            DOMSerializer.fromSchema(view.state.schema).serializeFragment(slice.content),
          );

          let text = '';
          try {
            const serializer = crepe.editor.action((ctx) => ctx.get(serializerCtx));
            const doc = view.state.schema.topNodeType.createAndFill(undefined, slice.content);
            if (doc) text = serializer(doc);
          } catch {
            // Fall back to plain text extraction below.
          }
          if (!text) {
            text = slice.content.textBetween(0, slice.content.size, '\n\n');
          }
          return { html: wrap.innerHTML, text };
        } catch {
          return { html: '', text: '' };
        }
      };

      // ProseMirror only writes HTML/text whose <img src> points at the local
      // Markdown destination (or an in-app asset URL). Capture the selection
      // before a cut mutates the document, then replace the clipboard with
      // HTML data URLs plus an image/png representation for external apps.
      const handleImageCopyStart = (event: Event) => {
        const token = ++copySequence;
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest('input, textarea, .cm-editor')) return;

        const activeCrepe = crepeRef.current;
        if (!activeCrepe) return;
        let view;
        try {
          view = activeCrepe.editor.action((ctx) => ctx.get(editorViewCtx));
        } catch {
          return;
        }

        const slice = view.state.selection.content();
        const summary = collectClipboardImages(slice);
        if (!summary.hasImages) return;
        pendingImageCopies.set(event, { token, slice, summary });
      };

      const handleImageCopyReady = (event: Event) => {
        const pending = pendingImageCopies.get(event);
        if (!pending) return;
        pendingImageCopies.delete(event);

        const clipboard = (event as ClipboardEvent).clipboardData;
        let html = clipboard?.getData('text/html') ?? '';
        let plainText = clipboard?.getData('text/plain') ?? '';
        if (!html || !plainText) {
          const fallback = serializeSliceFallback(pending.slice);
          if (!html) html = fallback.html;
          if (!plainText) plainText = fallback.text;
        }
        if (!html) return;

        const { token, summary } = pending;
        void (async () => {
          const resolveImageDataUrl = resolveImageDataUrlRef.current;
          const replacements = new Map<string, string>();
          for (const source of summary.sources) {
            if (/^data:image\//i.test(source)) {
              replacements.set(source, source);
              continue;
            }
            if (!resolveImageDataUrl) continue;
            try {
              const dataUrl = await resolveImageDataUrl(source);
              if (dataUrl && /^data:image\//i.test(dataUrl)) {
                replacements.set(source, dataUrl);
              }
            } catch {
              // Keep the original destination when the image cannot be read.
            }
          }

          // A newer copy/cut or editor teardown supersedes this write.
          if (token !== copySequence) return;
          if (replacements.size === 0) return;

          const embedded = embedHtmlImageSources(html, replacements);
          let png: Blob | null = null;
          if (summary.imageOnly && summary.sources.length === 1) {
            const dataUrl = replacements.get(summary.sources[0]);
            if (dataUrl) {
              png = await imageDataUrlToPngBlob(dataUrl);
              if (token !== copySequence) return;
            }
          }

          await writeClipboardWithImage({
            html: embedded.html,
            plainText,
            png,
            imageOnly: summary.imageOnly,
          });
        })();
      };

      const handleCaretActivity = scheduleCaretCenter;

      root.addEventListener('paste', handleRemoteImagePaste, true);
      root.addEventListener('copy', handleImageCopyStart, true);
      root.addEventListener('cut', handleImageCopyStart, true);
      root.addEventListener('copy', handleImageCopyReady);
      root.addEventListener('cut', handleImageCopyReady);
      root.addEventListener('keyup', handleCaretActivity);
      root.addEventListener('mouseup', handleCaretActivity);

      const compositionTracker = compositionTrackerRef.current;
      const handleCompositionStart = () => compositionTracker.handleStart();
      const handleCompositionEnd = () => compositionTracker.handleEnd();
      const handleCompositionReset = () => compositionTracker.reset();
      const handleKeyDownCapture = (event: KeyboardEvent) => {
        if (!event.ctrlKey && !event.metaKey && !event.altKey) return;
        if (compositionTracker.isComposing() || isImeComposition(event)) {
          event.stopPropagation();
        }
      };
      const handleBeforeInput = (event: InputEvent) => {
        if (readOnly) return;
        if (
          event.isComposing ||
          compositionTracker.isComposing() ||
          event.inputType === 'insertCompositionText' ||
          event.inputType === 'insertFromComposition' ||
          event.inputType === 'deleteCompositionText'
        ) {
          return;
        }
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest('.cm-editor, input, textarea')) return;
        const activeCrepe = crepeRef.current;
        if (!activeCrepe) return;
        let view;
        try {
          view = activeCrepe.editor.action((ctx) => ctx.get(editorViewCtx));
        } catch {
          return;
        }
        if (view.composing) return;
        const inputType = event.inputType ?? '';
        const state = view.state;
        const { from, to, empty } = state.selection;

        if (inputType === 'insertText') {
          if (!autoPairRef.current) return;
          const data = event.data ?? '';
          if (data.length !== 1) return;
          if (!getPunctuationPairByOpen(data) && !getPunctuationPairByClose(data)) return;
          if (isProtectedProseMirrorRange(state, from, to)) return;
          const beforeContext = getParagraphBeforeContext(
            getProseMirrorBlockBefore(state, from),
            getProseMirrorBlockBefore(state, from).length,
          );
          const afterContext = getProseMirrorBlockAfter(state, to);
          const plan = planPunctuationInput({
            char: data,
            hasSelection: !empty,
            before: beforeContext,
            after: afterContext,
            options: {
              autoPairPunctuation: true,
              wrapSelectionWithPair: wrapSelectionRef.current,
            },
          });
          if (!plan) return;
          event.preventDefault();
          if (plan.kind === 'skip') {
            const nextPos = Math.min(state.doc.content.size, to + plan.count);
            view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, nextPos)));
            return;
          }
          if (plan.kind === 'convertToClose') {
            const tr = state.tr.insertText(plan.insert, from, to);
            view.dispatch(
              tr.setSelection(TextSelection.create(tr.doc, from + plan.insert.length)),
            );
            return;
          }
          if (plan.kind === 'pair') {
            const insert = `${plan.open}${plan.close}`;
            const tr = state.tr.insertText(insert, from, to);
            view.dispatch(
              tr.setSelection(TextSelection.create(tr.doc, from + plan.open.length)),
            );
            return;
          }
          const selected = state.doc.textBetween(from, to, '\n', '\0');
          const insert = `${plan.open}${selected}${plan.close}`;
          const tr = state.tr.insertText(insert, from, to);
          view.dispatch(
            tr.setSelection(TextSelection.create(tr.doc, from + insert.length)),
          );
          return;
        }

        if (inputType === 'deleteContentBackward') {
          if (!empty || from === 0) return;
          if (isProtectedProseMirrorRange(state, from, to)) return;
          const beforeChar = getProseMirrorCharBefore(state, from);
          const afterChar = getProseMirrorCharAfter(state, to);
          const deletion = planPairDeletion(beforeChar, afterChar);
          if (!deletion) return;
          event.preventDefault();
          const start = from - deletion.open.length;
          const end = to + deletion.close.length;
          const tr = state.tr.delete(start, end);
          view.dispatch(tr.setSelection(TextSelection.create(tr.doc, start)));
        }
      };

      root.addEventListener('compositionstart', handleCompositionStart, true);
      root.addEventListener('compositionend', handleCompositionEnd, true);
      root.addEventListener('focusout', handleCompositionReset, true);
      root.addEventListener('keydown', handleKeyDownCapture, true);
      root.addEventListener('beforeinput', handleBeforeInput, true);

      return () => {
        disposed = true;
        copySequence += 1;
        if (caretFrame !== null) cancelAnimationFrame(caretFrame);
        root.removeEventListener('compositionstart', handleCompositionStart, true);
        root.removeEventListener('compositionend', handleCompositionEnd, true);
        root.removeEventListener('focusout', handleCompositionReset, true);
        root.removeEventListener('keydown', handleKeyDownCapture, true);
        root.removeEventListener('beforeinput', handleBeforeInput, true);
        compositionTracker.reset();
        root.removeEventListener('paste', handleRemoteImagePaste, true);
        root.removeEventListener('copy', handleImageCopyStart, true);
        root.removeEventListener('cut', handleImageCopyStart, true);
        root.removeEventListener('copy', handleImageCopyReady);
        root.removeEventListener('cut', handleImageCopyReady);
        root.removeEventListener('keyup', handleCaretActivity);
        root.removeEventListener('mouseup', handleCaretActivity);
        if (crepeRef.current === crepe) {
          if (!readOnly) {
            try {
              latestMarkdownRef.current = crepe.getMarkdown();
            } catch {
              // Keep the last markdown observed from update events.
            }
          }
          crepeRef.current = null;
        }
        copyFeedback.destroy();
        blockDrag.destroy();
        crepe.destroy();
      };
    }, [readOnly, readOnly ? undefined : docVersion, buildKey, crepeLocales]);

    useEffect(() => {
      const root = containerRef.current;
      if (!root) return;
      const scrollContainer = resolveWysiwygScrollContainer(root);
      if (!scrollContainer) return;

      const handleScroll = () => {
        if (suppressScrollEventRef.current) return;
        const domHeadings = Array.from(root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6'));
        const containerRect = scrollContainer.getBoundingClientRect();
        const positions = outlineHeadingCountRef.current === domHeadings.length
          ? domHeadings.map((heading) =>
              heading.getBoundingClientRect().top - containerRect.top + scrollContainer.scrollTop,
            )
          : [];
        const maxScrollTop = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);
        const anchor = getHeadingScrollAnchor(scrollContainer.scrollTop, positions, maxScrollTop);
        onScrollProgressRef.current?.(getScrollProgress(scrollContainer), anchor);
      };
      scrollContainer.addEventListener('scroll', handleScroll, { passive: true });
      return () => scrollContainer.removeEventListener('scroll', handleScroll);
    }, [readOnly]);

    // Keep the read-only split preview mounted; apply snapshots as document
    // transactions so typing does not reset the editor or its scroll position.
    useEffect(() => {
      if (!readOnly) return;
      const crepe = crepeRef.current;
      const root = containerRef.current;
      if (!crepe || !root) return;
      // A snapshot that equals the last projected Markdown cannot change the
      // read-only document, so skip reparsing and diffing untouched blocks.
      if (latestMarkdownRef.current === initialValue) return;
      latestMarkdownRef.current = initialValue;
      syncReadonlyDocument(crepe, root, initialValue, (count) => {
        outlineHeadingCountRef.current = count;
      });
    }, [initialValue, readOnly]);

    useEffect(() => {
      if (typewriterMode) {
        requestAnimationFrame(() => centerActiveCaretInScrollContainer(containerRef.current));
      }
    }, [typewriterMode]);

    useEffect(() => {
      const crepe = crepeRef.current;
      if (!crepe) return;
      try {
        const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
        view.dispatch(view.state.tr);
      } catch {
        // The editor may not be ready yet; decorations refresh on the next transaction.
      }
    }, [paragraphFocusMode, sentenceFocusHighlight]);

    const focusEnabled = paragraphFocusMode !== 'off';
    const focusDim = paragraphFocusMode === 'dim';
    const focusStyle = focusDim
      ? ({
          '--focus-dim-opacity': String(PARAGRAPH_FOCUS_DIM_OPACITY[paragraphFocusDimLevel]),
        } as CSSProperties)
      : undefined;

    return (
      <div
        ref={containerRef}
        className={`wysiwyg-editor-host${focusEnabled ? ' wysiwyg-focus-enabled' : ''}${focusDim ? ' wysiwyg-focus-dim' : ''}`}
        style={focusStyle}
        data-testid="wysiwyg-editor"
      />
    );
  },
));
