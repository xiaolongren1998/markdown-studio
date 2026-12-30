import { forwardRef, memo, useEffect, useImperativeHandle, useRef, type CSSProperties } from 'react';
import { basicSetup } from 'codemirror';
import { Compartment, EditorSelection, EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab, redo, undo } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { bracketMatching, foldGutter, indentOnInput, syntaxTree } from '@codemirror/language';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { oneDark } from '@codemirror/theme-one-dark';
import type { EditorHandle } from '../editor/WysiwygEditor';
import { getScrollProgress, setScrollProgress } from '../editor/bidirectionalScrollSync';
import { getHeadingScrollAnchor, getScrollTopForHeadingAnchor, type HeadingScrollAnchor } from '../editor/headingScrollSync';
import {
  getParagraphBeforeContext,
  getPunctuationPairByClose,
  getPunctuationPairByOpen,
  isInsideMathRange,
  isProtectedSourceSyntaxNode,
  planPairDeletion,
  planPunctuationInput,
} from '../editor/inputAssist';
import { createCompositionTracker, isImeComposition } from '../../utils/keyboard';
import {
  PARAGRAPH_FOCUS_DIM_OPACITY,
  type ParagraphFocusDimLevel,
  type ParagraphFocusMode,
} from '../../core/markdown/focus';
import { createSourceFocusPlugin, refreshSourceFocusEffect } from './sourceFocus';
import { computeSelectionStats, extractOutline, type SelectionStats } from '../../core/markdown/outline';
import { shouldRefreshOutline } from './outlineRefresh';
import { createFootnoteHighlightPlugin } from './footnoteHighlight';
import { createExtensionHighlightPlugin } from './extensionHighlight';
import {
  markdownExtensionsKey,
  normalizeMarkdownExtensions,
  type MarkdownExtensionsConfig,
} from '../../core/markdown/extensions';
import { getLinkHrefAtPosition } from './linkAtPosition';
import { getTranslator } from '../../i18n';
import { useSettingsStore } from '../../stores/settingsStore';

interface SourceEditorProps {
  initialValue: string;
  docVersion: number;
  theme: 'light' | 'dark';
  typewriterMode?: boolean;
  findActive?: boolean;
  autoPairPunctuation?: boolean;
  wrapSelectionWithPair?: boolean;
  paragraphFocusMode?: ParagraphFocusMode;
  paragraphFocusDimLevel?: ParagraphFocusDimLevel;
  sentenceFocusHighlight?: boolean;
  extensions?: Partial<MarkdownExtensionsConfig> | null;
  onOpenLink?: (href: string) => void;
  onChange?: (markdown: string) => void;
  onSelectionChange?: (stats: SelectionStats | null) => void;
  onSelectionPresenceChange?: (hasSelection: boolean) => void;
  onScrollProgress?: (progress: number, anchor?: HeadingScrollAnchor | null) => void;
  onCursorLineChange?: (line: number) => void;
  onReady?: () => void;
}

function wrapSelection(view: EditorView, prefix: string, suffix = prefix): boolean {
  const { state } = view;
  const changes = state.changeByRange((range) => {
    const selected = state.sliceDoc(range.from, range.to);
    const replacement = `${prefix}${selected}${suffix}`;
    const anchor = range.from + prefix.length;
    const head = selected.length > 0 ? anchor + selected.length : anchor;
    return {
      changes: { from: range.from, to: range.to, insert: replacement },
      range: EditorSelection.range(anchor, head),
    };
  });
  view.dispatch(changes);
  return true;
}

function insertMarkdownLink(view: EditorView): boolean {
  const { state } = view;
  const changes = state.changeByRange((range) => {
    const selected = state.sliceDoc(range.from, range.to);
    const t = getTranslator(useSettingsStore.getState().language);
    const label = selected || t('sourceEditor.linkTextPlaceholder');
    const replacement = `[${label}](https://)`;
    const urlStart = range.from + label.length + 3;
    const urlEnd = urlStart + 'https://'.length;
    return {
      changes: { from: range.from, to: range.to, insert: replacement },
      range: EditorSelection.range(urlStart, urlEnd),
    };
  });
  view.dispatch(changes);
  return true;
}

const markdownShortcutKeymap = (shouldBlock: (view: EditorView) => boolean) =>
  keymap.of([
    { key: 'Mod-b', run: (view) => (shouldBlock(view) ? false : wrapSelection(view, '**')) },
    { key: 'Mod-i', run: (view) => (shouldBlock(view) ? false : wrapSelection(view, '*')) },
    { key: 'Mod-e', run: (view) => (shouldBlock(view) ? false : wrapSelection(view, '`')) },
    { key: 'Mod-k', run: (view) => (shouldBlock(view) ? false : insertMarkdownLink(view)) },
  ]);

function isProtectedSourcePosition(view: EditorView, from: number, to: number): boolean {
  const tree = syntaxTree(view.state);
  const positions = from === to ? [from] : [from, to];
  for (const position of positions) {
    const sides = [-1, 1] as const;
    for (const side of sides) {
      const startNode = tree.resolveInner(position, side);
      for (let current: typeof startNode | null = startNode; current; current = current.parent) {
        if (isProtectedSourceSyntaxNode(current.name)) return true;
      }
    }
  }
  return isInsideMathRange(view.state.doc.toString(), from, to);
}

const lightThemeExtension = EditorView.theme({
  '&': {
    backgroundColor: 'var(--bg-primary)',
    color: 'var(--text-primary)',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--bg-secondary)',
    color: 'var(--text-secondary)',
    borderRight: '1px solid var(--border-color)',
  },
  '.cm-activeLine': {
    backgroundColor: 'var(--bg-hover)',
  },
});

export const SourceEditor = memo(forwardRef<EditorHandle, SourceEditorProps>(
  function SourceEditor({ initialValue, docVersion, theme, typewriterMode = false, findActive = false, autoPairPunctuation = true, wrapSelectionWithPair = true, paragraphFocusMode = 'off', paragraphFocusDimLevel = 'medium', sentenceFocusHighlight = false, extensions, onOpenLink, onChange, onSelectionChange, onSelectionPresenceChange, onScrollProgress, onCursorLineChange, onReady }, ref) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const autoPairRef = useRef(autoPairPunctuation);
    const wrapSelectionRef = useRef(wrapSelectionWithPair);
    const compositionTrackerRef = useRef(createCompositionTracker());
    autoPairRef.current = autoPairPunctuation;
    wrapSelectionRef.current = wrapSelectionWithPair;
    const themeCompartmentRef = useRef<Compartment>(new Compartment());
    const selectionMatchesCompartmentRef = useRef<Compartment>(new Compartment());
    const extensionHighlightCompartmentRef = useRef<Compartment>(new Compartment());
    const extensionConfigRef = useRef(normalizeMarkdownExtensions(extensions));
    extensionConfigRef.current = normalizeMarkdownExtensions(extensions);
    const extensionsKey = markdownExtensionsKey(extensions);
    const latestMarkdownRef = useRef<string>(initialValue);
    const outlineItemsRef = useRef(extractOutline(initialValue));
    const initialValueRef = useRef(initialValue);
    initialValueRef.current = initialValue;
    const onChangeRef = useRef(onChange);
    const onSelectionChangeRef = useRef(onSelectionChange);
    const onSelectionPresenceChangeRef = useRef(onSelectionPresenceChange);
    const lastSelectionTextRef = useRef<string | null>(null);
    const lastSelectionPresenceRef = useRef<boolean | null>(null);
    const onOpenLinkRef = useRef(onOpenLink);
    const onScrollProgressRef = useRef(onScrollProgress);
    const onCursorLineChangeRef = useRef(onCursorLineChange);
    const lastCursorLineRef = useRef<number | null>(null);
    const onReadyRef = useRef(onReady);
    const suppressScrollEventRef = useRef(false);
    const typewriterRef = useRef(typewriterMode);
    const focusConfigRef = useRef({ mode: paragraphFocusMode, sentenceHighlight: sentenceFocusHighlight });
    onChangeRef.current = onChange;
    onSelectionChangeRef.current = onSelectionChange;
    onSelectionPresenceChangeRef.current = onSelectionPresenceChange;
    onOpenLinkRef.current = onOpenLink;
    onScrollProgressRef.current = onScrollProgress;
    onCursorLineChangeRef.current = onCursorLineChange;
    onReadyRef.current = onReady;
    typewriterRef.current = typewriterMode;
    focusConfigRef.current = {
      mode: paragraphFocusMode,
      sentenceHighlight: sentenceFocusHighlight,
    };

    useImperativeHandle(
      ref,
      () => ({
        getMarkdown: () => {
          if (viewRef.current) {
            return viewRef.current.state.doc.toString();
          }
          return latestMarkdownRef.current;
        },
        getSelectionContent: () => {
          const view = viewRef.current;
          if (!view) return null;
          const { from, to } = view.state.selection.main;
          if (from === to) return null;
          const markdown = view.state.sliceDoc(from, to);
          if (!markdown) return null;
          return { markdown, html: null, text: markdown };
        },
        focus: () => {
          viewRef.current?.focus();
        },
        getNavigationState: () => {
          const view = viewRef.current;
          if (!view) return null;
          const positions = outlineItemsRef.current.map((heading) =>
            view.lineBlockAt(view.state.doc.line(heading.line).from).top,
          );
          const maxScrollTop = Math.max(0, view.scrollDOM.scrollHeight - view.scrollDOM.clientHeight);
          const anchor = getHeadingScrollAnchor(view.scrollDOM.scrollTop, positions, maxScrollTop);
          const head = view.state.selection.main.head;
          return {
            scrollProgress: getScrollProgress(view.scrollDOM),
            headingAnchor: anchor,
            cursorLine: view.state.doc.lineAt(head).number,
            offset: head,
          };
        },
        scrollToProgress: (progress: number) => {
          const view = viewRef.current;
          if (!view) return;
          setScrollProgress(view.scrollDOM, progress);
        },
        scrollToHeadingAnchor: (anchor: HeadingScrollAnchor) => {
          const view = viewRef.current;
          if (!view) return false;
          const positions = outlineItemsRef.current.map((heading) =>
            view.lineBlockAt(view.state.doc.line(heading.line).from).top,
          );
          const maxScrollTop = Math.max(0, view.scrollDOM.scrollHeight - view.scrollDOM.clientHeight);
          const target = getScrollTopForHeadingAnchor(anchor, positions, maxScrollTop);
          if (target === null) return false;
          suppressScrollEventRef.current = true;
          view.scrollDOM.scrollTop = target;
          requestAnimationFrame(() => {
            suppressScrollEventRef.current = false;
          });
          return true;
        },
        undo: () => {
          const view = viewRef.current;
          if (!view) return false;
          const handled = undo(view);
          if (handled) view.focus();
          return handled;
        },
        redo: () => {
          const view = viewRef.current;
          if (!view) return false;
          const handled = redo(view);
          if (handled) view.focus();
          return handled;
        },
        scrollToHeading: (line: number) => {
          const view = viewRef.current;
          if (!view) return;
          const clampedLine = Math.max(1, Math.min(line, view.state.doc.lines));
          const lineInfo = view.state.doc.line(clampedLine);
          view.dispatch({
            selection: { anchor: lineInfo.from },
            effects: EditorView.scrollIntoView(lineInfo.from, { y: 'start', yMargin: 48 }),
          });
          view.focus();
        },
        insertText: (snippet: string) => {
          const view = viewRef.current;
          if (!view) return;
          const { from, to } = view.state.selection.main;
          view.dispatch({
            changes: { from, to, insert: snippet },
            selection: { anchor: from + snippet.length },
          });
          view.focus();
        },
        replaceRange: (from: number, to: number, replacement: string, nextSelection?: { from: number; to: number }) => {
          const view = viewRef.current;
          if (!view) return false;
          const max = view.state.doc.length;
          const safeFrom = Math.max(0, Math.min(from, max));
          const safeTo = Math.max(safeFrom, Math.min(to, max));
          const nextLength = max - (safeTo - safeFrom) + replacement.length;
          const selectionFrom = nextSelection
            ? Math.max(0, Math.min(nextSelection.from, nextLength))
            : safeFrom + replacement.length;
          const selectionTo = nextSelection
            ? Math.max(selectionFrom, Math.min(nextSelection.to, nextLength))
            : selectionFrom;
          view.dispatch({
            changes: { from: safeFrom, to: safeTo, insert: replacement },
            selection: { anchor: selectionFrom, head: selectionTo },
            effects: EditorView.scrollIntoView(selectionFrom, { y: 'center' }),
          });
          view.focus();
          return true;
        },
        replaceRanges: (ranges: Array<{ from: number; to: number }>, replacement: string, nextSelection?: { from: number; to: number }) => {
          const view = viewRef.current;
          if (!view || ranges.length === 0) return false;
          const changes = ranges.map((range) => ({ from: range.from, to: range.to, insert: replacement }));
          const selection = nextSelection
            ? { anchor: nextSelection.from, head: nextSelection.to }
            : undefined;
          view.dispatch({
            changes,
            selection,
            effects: nextSelection ? EditorView.scrollIntoView(nextSelection.from, { y: 'center' }) : undefined,
          });
          view.focus();
          return true;
        },
        selectRange: (from: number, to: number) => {
          const view = viewRef.current;
          if (!view) return;
          const max = view.state.doc.length;
          const safeFrom = Math.max(0, Math.min(from, max));
          const safeTo = Math.max(safeFrom, Math.min(to, max));
          view.dispatch({
            selection: { anchor: safeFrom, head: safeTo },
            effects: EditorView.scrollIntoView(safeFrom, { y: 'center' }),
          });
        },
        applyMarkdownEdits: (edits, _nextMarkdown) => {
          const view = viewRef.current;
          if (!view || edits.length === 0) return false;
          const max = view.state.doc.length;
          const changes = edits
            .filter(
              (edit) =>
                Number.isFinite(edit.from) &&
                Number.isFinite(edit.to) &&
                edit.from >= 0 &&
                edit.to >= edit.from &&
                edit.to <= max,
            )
            .map((edit) => ({ from: edit.from, to: edit.to, insert: edit.insert }));
          if (changes.length === 0) return false;
          view.dispatch({ changes });
          view.focus();
          return true;
        },
      }),
      [],
    );

    useEffect(() => {
      const parent = containerRef.current;
      if (!parent) return;

      const initialDocument = initialValueRef.current;
      latestMarkdownRef.current = initialDocument;
      outlineItemsRef.current = extractOutline(initialDocument);
      const themeCompartment = themeCompartmentRef.current;

      const state = EditorState.create({
        doc: initialDocument,
        extensions: [
          basicSetup,
          history(),
          markdown(),
          createFootnoteHighlightPlugin(),
          createSourceFocusPlugin(() => focusConfigRef.current),
          bracketMatching(),
          indentOnInput(),
          foldGutter(),
          selectionMatchesCompartmentRef.current.of(findActive ? [] : highlightSelectionMatches()),
          extensionHighlightCompartmentRef.current.of(
            createExtensionHighlightPlugin(extensionConfigRef.current),
          ),
          EditorView.lineWrapping,
          markdownShortcutKeymap(
            (currentView) =>
              compositionTrackerRef.current.isComposing() || currentView.composing,
          ),
          EditorView.domEventHandlers({
            mousedown: (event, view) => {
              if (!event.ctrlKey && !event.metaKey) return false;
              const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
              if (position === null) return false;
              const href = getLinkHrefAtPosition(view.state, position);
              if (!href) return false;
              event.preventDefault();
              onOpenLinkRef.current?.(href);
              return true;
            },
          }),
          keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap, ...searchKeymap]),
          themeCompartment.of(theme === 'dark' ? oneDark : lightThemeExtension),
          EditorView.updateListener.of((update) => {
            if (update.docChanged || update.selectionSet || update.focusChanged) {
              const cursorLine = update.state.doc.lineAt(update.state.selection.main.head).number;
              if (cursorLine !== lastCursorLineRef.current) {
                lastCursorLineRef.current = cursorLine;
                onCursorLineChangeRef.current?.(cursorLine);
              }
            }
            if (update.focusChanged && !update.view.hasFocus) {
              if (lastSelectionPresenceRef.current !== false) {
                lastSelectionPresenceRef.current = false;
                onSelectionPresenceChangeRef.current?.(false);
              }
              if (lastSelectionTextRef.current !== null) {
                lastSelectionTextRef.current = null;
                onSelectionChangeRef.current?.(null);
              }
            } else if (update.docChanged || update.selectionSet || update.focusChanged) {
              const range = update.state.selection.main;
              const hasSelection = range.from !== range.to;
              if (lastSelectionPresenceRef.current !== hasSelection) {
                lastSelectionPresenceRef.current = hasSelection;
                onSelectionPresenceChangeRef.current?.(hasSelection);
              }
              const rawText =
                range.from === range.to ? '' : update.state.sliceDoc(range.from, range.to);
              const selectedText = rawText.trim().length > 0 ? rawText : null;
              if (lastSelectionTextRef.current !== selectedText) {
                lastSelectionTextRef.current = selectedText;
                onSelectionChangeRef.current?.(
                  selectedText === null ? null : computeSelectionStats(selectedText),
                );
              }
            }
            if (update.docChanged) {
              const next = update.state.doc.toString();
              latestMarkdownRef.current = next;

              const outlineChanges: Array<{
                oldFromLine: number;
                oldToLine: number;
                newFromLine: number;
                newToLine: number;
                removedText: string;
                insertedText: string;
                newLineTexts: string[];
              }> = [];
              update.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
                const oldFromLine = update.startState.doc.lineAt(fromA).number;
                const oldToLine = update.startState.doc.lineAt(toA).number;
                const newFromLine = update.state.doc.lineAt(fromB).number;
                const newToLine = update.state.doc.lineAt(toB).number;
                const newLineTexts: string[] = [];
                for (let line = newFromLine; line <= newToLine; line += 1) {
                  newLineTexts.push(update.state.doc.line(line).text);
                }
                outlineChanges.push({
                  oldFromLine,
                  oldToLine,
                  newFromLine,
                  newToLine,
                  removedText: update.startState.doc.sliceString(fromA, toA),
                  insertedText: inserted.toString(),
                  newLineTexts,
                });
              });
              if (shouldRefreshOutline(outlineChanges, outlineItemsRef.current)) {
                outlineItemsRef.current = extractOutline(next);
              }
              onChangeRef.current?.(next);
            }
            if ((update.docChanged || update.selectionSet) && typewriterRef.current) {
              const head = update.state.selection.main.head;
              update.view.dispatch({
                effects: EditorView.scrollIntoView(head, { y: 'center' }),
              });
            }
          }),
        ],
      });

      const view = new EditorView({
        state,
        parent,
      });

      viewRef.current = view;
      onReadyRef.current?.();

      const handleScroll = () => {
        if (suppressScrollEventRef.current) return;
        const positions = outlineItemsRef.current.map((heading) =>
          view.lineBlockAt(view.state.doc.line(heading.line).from).top,
        );
        const maxScrollTop = Math.max(0, view.scrollDOM.scrollHeight - view.scrollDOM.clientHeight);
        const anchor = getHeadingScrollAnchor(view.scrollDOM.scrollTop, positions, maxScrollTop);
        onScrollProgressRef.current?.(getScrollProgress(view.scrollDOM), anchor);
      };
      view.scrollDOM.addEventListener('scroll', handleScroll, { passive: true });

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
        if (event.isComposing || view.composing || compositionTracker.isComposing()) return;
        const inputType = event.inputType ?? '';
        if (
          inputType.startsWith('insertComposition') ||
          inputType === 'insertFromComposition' ||
          inputType === 'deleteCompositionText'
        ) {
          return;
        }
        const { state: currentState } = view;
        if (currentState.selection.ranges.length !== 1) return;
        const range = currentState.selection.main;

        if (inputType === 'insertText') {
          if (!autoPairRef.current) return;
          const data = event.data ?? '';
          if (data.length !== 1) return;
          if (!getPunctuationPairByOpen(data) && !getPunctuationPairByClose(data)) return;
          if (isProtectedSourcePosition(view, range.from, range.to)) return;
          const rawBefore = currentState.doc.sliceString(Math.max(0, range.from - 4000), range.from);
          const before = getParagraphBeforeContext(rawBefore, rawBefore.length);
          const after = currentState.doc.sliceString(
            range.to,
            Math.min(currentState.doc.length, range.to + 2),
          );
          const plan = planPunctuationInput({
            char: data,
            hasSelection: !range.empty,
            before,
            after,
            options: {
              autoPairPunctuation: true,
              wrapSelectionWithPair: wrapSelectionRef.current,
            },
          });
          if (!plan) return;
          event.preventDefault();
          if (plan.kind === 'skip') {
            const nextPosition = Math.min(currentState.doc.length, range.to + plan.count);
            view.dispatch({ selection: EditorSelection.cursor(nextPosition) });
            return;
          }
          if (plan.kind === 'pair') {
            const insert = `${plan.open}${plan.close}`;
            view.dispatch({
              changes: { from: range.from, to: range.to, insert },
              selection: { anchor: range.from + plan.open.length },
            });
            return;
          }
          if (plan.kind === 'convertToClose') {
            view.dispatch({
              changes: { from: range.from, to: range.to, insert: plan.insert },
              selection: { anchor: range.from + plan.insert.length },
            });
            return;
          }
          const selected = currentState.doc.sliceString(range.from, range.to);
          const insert = `${plan.open}${selected}${plan.close}`;
          view.dispatch({
            changes: { from: range.from, to: range.to, insert },
            selection: { anchor: range.from + insert.length },
          });
          return;
        }

        if (inputType === 'deleteContentBackward') {
          if (!range.empty || range.from === 0) return;
          if (isProtectedSourcePosition(view, range.from, range.to)) return;
          const beforeChar = currentState.doc.sliceString(range.from - 1, range.from);
          const afterChar = currentState.doc.sliceString(
            range.to,
            Math.min(currentState.doc.length, range.to + 1),
          );
          const deletion = planPairDeletion(beforeChar, afterChar);
          if (!deletion) return;
          event.preventDefault();
          const from = range.from - deletion.open.length;
          const to = range.to + deletion.close.length;
          view.dispatch({
            changes: { from, to, insert: '' },
            selection: { anchor: from },
          });
        }
      };

      view.dom.addEventListener('compositionstart', handleCompositionStart, true);
      view.dom.addEventListener('compositionend', handleCompositionEnd, true);
      view.dom.addEventListener('blur', handleCompositionReset, true);
      view.dom.addEventListener('keydown', handleKeyDownCapture, true);
      view.contentDOM.addEventListener('beforeinput', handleBeforeInput, true);

      return () => {
        view.dom.removeEventListener('compositionstart', handleCompositionStart, true);
        view.dom.removeEventListener('compositionend', handleCompositionEnd, true);
        view.dom.removeEventListener('blur', handleCompositionReset, true);
        view.dom.removeEventListener('keydown', handleKeyDownCapture, true);
        view.contentDOM.removeEventListener('beforeinput', handleBeforeInput, true);
        view.scrollDOM.removeEventListener('scroll', handleScroll);
        compositionTracker.reset();
        if (viewRef.current === view) {
          viewRef.current = null;
        }
        view.destroy();
      };
    }, [docVersion]);

    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: selectionMatchesCompartmentRef.current.reconfigure(
          findActive ? [] : highlightSelectionMatches(),
        ),
      });
    }, [findActive]);

    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: extensionHighlightCompartmentRef.current.reconfigure(
          createExtensionHighlightPlugin(extensionConfigRef.current),
        ),
      });
    }, [extensionsKey]);

    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: themeCompartmentRef.current.reconfigure(
          theme === 'dark' ? oneDark : lightThemeExtension,
        ),
      });
    }, [theme]);

    useEffect(() => {
      const view = viewRef.current;
      if (!view || !typewriterMode) return;
      const head = view.state.selection.main.head;
      view.dispatch({
        effects: EditorView.scrollIntoView(head, { y: 'center' }),
      });
    }, [typewriterMode]);

    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({ effects: refreshSourceFocusEffect.of(null) });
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
        className={`source-editor-host${focusEnabled ? ' source-focus-enabled' : ''}${focusDim ? ' source-focus-dim' : ''}`}
        style={focusStyle}
        data-testid="source-editor"
      />
    );
  },
));
