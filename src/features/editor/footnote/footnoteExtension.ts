import type { Node as ProseMirrorNode } from '@milkdown/kit/prose/model';
import { Plugin, Selection } from '@milkdown/kit/prose/state';
import type { EditorView, NodeView, ViewMutationRecord } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';
import { normalizeFootnoteIdentifier } from '../../../core/markdown/footnote';
import { translate, type TranslationKey } from '../../../i18n';
import { useSettingsStore } from '../../../stores/settingsStore';

function ft(
  key: TranslationKey,
  vars?: Record<string, string | number>,
  fallback?: string,
): string {
  return translate(useSettingsStore.getState().language, key, vars, fallback);
}

export const FOOTNOTE_HIGHLIGHT_DURATION_MS = 1200;
const SOURCE_EXCERPT_MAX_LENGTH = 42;
const PREVIEW_TEXT_MAX_LENGTH = 80;

interface FootnoteSourceExcerpt {
  short: string;
  full: string;
}

export function normalizeFootnoteKey(label: unknown): string {
  return normalizeFootnoteIdentifier(typeof label === 'string' ? label : String(label ?? ''));
}

function normalizeExcerptText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1))}…`;
}

function collectDefinitionContentText(node: ProseMirrorNode): string {
  const parts: string[] = [];
  node.forEach((child) => {
    const text = normalizeExcerptText(child.textContent);
    if (text) parts.push(text);
  });
  if (parts.length === 0) {
    const fallback = normalizeExcerptText(node.textContent);
    if (fallback) parts.push(fallback);
  }
  return parts.join(' ');
}

/**
 * Assigns footnote display numbers by first reference appearance in the
 * document, matching GFM HTML export numbering.
 */
export function computeFootnoteNumbers(doc: ProseMirrorNode): Map<string, number> {
  const numbers = new Map<string, number>();
  doc.descendants((node) => {
    if (node.type.name !== 'footnote_reference') return;
    const key = normalizeFootnoteKey(node.attrs.label);
    if (key && !numbers.has(key)) {
      numbers.set(key, numbers.size + 1);
    }
  });
  return numbers;
}

interface RegisteredReference {
  readonly key: string;
  getPosValue: () => number | undefined;
  setOccurrence: (occurrence: number) => void;
  refreshNumber: (number: number | null) => void;
  setLinked: (active: boolean) => void;
  readonly dom: HTMLElement;
}

interface RegisteredDefinition {
  readonly key: string;
  getPosValue: () => number | undefined;
  refreshState: (
    number: number | null,
    referenced: boolean,
    source: FootnoteSourceExcerpt | null,
    contentText: string,
  ) => void;
  isCollapsible: () => boolean;
  isCollapsed: () => boolean;
  setCollapsed: (collapsed: boolean) => void;
  setLinked: (active: boolean) => void;
  readonly dom: HTMLElement;
}

class FootnoteCoordinator {
  private readonly view: EditorView;
  private readonly references = new Set<RegisteredReference>();
  private readonly definitions = new Set<RegisteredDefinition>();
  private readonly lastReferenceOccurrence = new Map<string, number>();
  private readonly flashTimers = new Map<HTMLElement, number>();

  constructor(view: EditorView) {
    this.view = view;
  }

  registerReference(reference: RegisteredReference): void {
    this.references.add(reference);
  }

  unregisterReference(reference: RegisteredReference): void {
    this.references.delete(reference);
  }

  registerDefinition(definition: RegisteredDefinition): void {
    this.definitions.add(definition);
  }

  unregisterDefinition(definition: RegisteredDefinition): void {
    this.definitions.delete(definition);
  }

  refresh(doc: ProseMirrorNode = this.view.state.doc): void {
    const numbers = computeFootnoteNumbers(doc);
    const sources = new Map<string, FootnoteSourceExcerpt>();
    doc.descendants((node, _pos, parent) => {
      if (node.type.name !== 'footnote_reference') return;
      const key = normalizeFootnoteKey(node.attrs.label);
      if (!key || sources.has(key)) return;
      const full = normalizeExcerptText(parent?.textContent ?? '');
      if (full) {
        sources.set(key, { short: truncateText(full, SOURCE_EXCERPT_MAX_LENGTH), full });
      }
    });
    const sortedReferences = Array.from(this.references).sort(
      (left, right) => (left.getPosValue() ?? 0) - (right.getPosValue() ?? 0),
    );
    const occurrences = new Map<string, number>();
    for (const reference of sortedReferences) {
      if (!reference.key) continue;
      const occurrence = (occurrences.get(reference.key) ?? 0) + 1;
      occurrences.set(reference.key, occurrence);
      reference.setOccurrence(occurrence);
      reference.refreshNumber(numbers.get(reference.key) ?? null);
    }
    for (const definition of this.definitions) {
      const number = definition.key ? numbers.get(definition.key) ?? null : null;
      const pos = definition.getPosValue();
      const node = typeof pos === 'number' ? doc.nodeAt(pos) : null;
      definition.refreshState(
        number,
        number !== null,
        definition.key ? sources.get(definition.key) ?? null : null,
        node ? collectDefinitionContentText(node) : '',
      );
    }
  }

  /**
   * Keeps editable definitions compact while not being edited: collapsed rows
   * expand only when they intersect the current selection.
   */
  syncSelection(): void {
    const selection = this.view.state.selection;
    const doc = this.view.state.doc;
    for (const definition of this.definitions) {
      if (!definition.isCollapsible()) continue;
      const pos = definition.getPosValue();
      if (pos === undefined) continue;
      const node = doc.nodeAt(pos);
      if (!node) continue;
      const end = pos + node.nodeSize;
      const intersects = selection.from < end && selection.to > pos;
      definition.setCollapsed(!intersects);
    }
  }

  setLinked(key: string, active: boolean): void {
    if (!key) return;
    for (const reference of this.references) {
      if (reference.key === key) reference.setLinked(active);
    }
    for (const definition of this.definitions) {
      if (definition.key === key) definition.setLinked(active);
    }
  }

  private flash(element: HTMLElement): void {
    element.classList.add('is-highlighted');
    const existing = this.flashTimers.get(element);
    if (existing !== undefined) window.clearTimeout(existing);
    const timer = window.setTimeout(() => {
      element.classList.remove('is-highlighted');
      this.flashTimers.delete(element);
    }, FOOTNOTE_HIGHLIGHT_DURATION_MS);
    this.flashTimers.set(element, timer);
  }

  jumpToDefinition(key: string, occurrence: number): boolean {
    if (!key) return false;
    this.lastReferenceOccurrence.set(key, occurrence);
    const definition = Array.from(this.definitions)
      .filter((entry) => entry.key === key)
      .sort((left, right) => (left.getPosValue() ?? 0) - (right.getPosValue() ?? 0))[0];
    if (!definition) return false;
    definition.setCollapsed(false);
    definition.dom.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    this.flash(definition.dom);
    return true;
  }

  jumpToReference(key: string): boolean {
    if (!key) return false;
    const references = Array.from(this.references)
      .filter((entry) => entry.key === key)
      .sort((left, right) => (left.getPosValue() ?? 0) - (right.getPosValue() ?? 0));
    if (references.length === 0) return false;
    const occurrence = this.lastReferenceOccurrence.get(key) ?? 1;
    const reference = references.find((_, index) => index + 1 === occurrence) ?? references[0];
    reference.dom.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    this.flash(reference.dom);
    return true;
  }

  dispose(): void {
    for (const timer of this.flashTimers.values()) window.clearTimeout(timer);
    this.flashTimers.clear();
  }
}

const coordinators = new WeakMap<EditorView, FootnoteCoordinator>();

function getCoordinator(view: EditorView): FootnoteCoordinator {
  let coordinator = coordinators.get(view);
  if (!coordinator) {
    coordinator = new FootnoteCoordinator(view);
    coordinators.set(view, coordinator);
  }
  return coordinator;
}

function deleteFootnote(view: EditorView, definitionPos: number | undefined): boolean {
  if (typeof definitionPos !== 'number') return false;
  const doc = view.state.doc;
  if (definitionPos < 0 || definitionPos >= doc.content.size) return false;
  const definitionNode = doc.nodeAt(definitionPos);
  if (!definitionNode || definitionNode.type.name !== 'footnote_definition') return false;
  const key = normalizeFootnoteKey(definitionNode.attrs.label);
  if (!key) return false;

  const ranges: Array<{ from: number; to: number }> = [
    { from: definitionPos, to: definitionPos + definitionNode.nodeSize },
  ];
  const definitionEnd = definitionPos + definitionNode.nodeSize;
  doc.descendants((node, position) => {
    if (node.type.name !== 'footnote_reference') return;
    if (position >= definitionPos && position < definitionEnd) return;
    if (normalizeFootnoteKey(node.attrs.label) === key) {
      ranges.push({ from: position, to: position + node.nodeSize });
    }
  });

  ranges.sort((left, right) => right.from - left.from);
  let transaction = view.state.tr;
  for (const range of ranges) {
    transaction = transaction.delete(range.from, range.to);
  }
  view.dispatch(transaction);
  return true;
}

class FootnoteReferenceNodeView implements RegisteredReference, NodeView {
  readonly dom: HTMLElement;
  private readonly link: HTMLAnchorElement;
  private readonly view: EditorView;
  private readonly getPos: () => number | undefined;
  private readonly coordinator: FootnoteCoordinator;
  private label: string;
  private currentKey: string;
  private occurrence = 1;

  constructor(
    node: ProseMirrorNode,
    view: EditorView,
    getPos: () => number | undefined,
    coordinator: FootnoteCoordinator,
  ) {
    this.view = view;
    this.getPos = getPos;
    this.coordinator = coordinator;
    this.label = String(node.attrs.label ?? '');
    this.currentKey = normalizeFootnoteKey(this.label);

    const dom = document.createElement('sup');
    dom.className = 'footnote-reference';
    dom.dataset.type = 'footnote_reference';
    dom.dataset.footnoteKey = this.currentKey;
    dom.dataset.label = this.label;
    dom.contentEditable = 'false';

    const link = document.createElement('a');
    link.className = 'footnote-reference-link';
    link.dataset.footnoteRefLink = 'true';
    link.setAttribute('role', 'link');
    link.tabIndex = 0;
    link.href = `#footnote-def-${encodeURIComponent(this.currentKey)}`;
    link.addEventListener('click', this.handleActivate);
    link.addEventListener('keydown', this.handleKeyDown);
    dom.appendChild(link);
    dom.addEventListener('mouseenter', this.handleMouseEnter);
    dom.addEventListener('mouseleave', this.handleMouseLeave);

    this.dom = dom;
    this.link = link;
    this.coordinator.registerReference(this);
  }

  get key(): string {
    return this.currentKey;
  }

  getPosValue(): number | undefined {
    try {
      return this.getPos();
    } catch {
      return undefined;
    }
  }

  private readonly handleActivate = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
    this.coordinator.jumpToDefinition(this.currentKey, this.occurrence);
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    this.coordinator.jumpToDefinition(this.currentKey, this.occurrence);
  };

  private readonly handleMouseEnter = (): void => {
    this.coordinator.setLinked(this.currentKey, true);
  };

  private readonly handleMouseLeave = (): void => {
    this.coordinator.setLinked(this.currentKey, false);
  };

  setLinked(active: boolean): void {
    this.dom.classList.toggle('is-linked', active);
  }

  setOccurrence(occurrence: number): void {
    this.occurrence = occurrence;
    this.dom.dataset.footnoteOccurrence = String(occurrence);
  }

  refreshNumber(number: number | null): void {
    const displayNumber = number ?? null;
    this.link.textContent = displayNumber === null ? this.label : String(displayNumber);
    this.dom.dataset.footnoteNumber = displayNumber === null ? '' : String(displayNumber);
    this.link.setAttribute(
      'aria-label',
      displayNumber === null
        ? ft('footnote.refMissing', { label: this.label })
        : ft('footnote.refJump', { number: displayNumber }),
    );
    this.link.href = `#footnote-def-${encodeURIComponent(this.currentKey)}`;
  }

  update(node: ProseMirrorNode): boolean {
    if (node.type.name !== 'footnote_reference') return false;
    const nextLabel = String(node.attrs.label ?? '');
    if (nextLabel !== this.label) {
      this.label = nextLabel;
      this.currentKey = normalizeFootnoteKey(nextLabel);
      this.dom.dataset.footnoteKey = this.currentKey;
      this.dom.dataset.label = this.label;
      this.coordinator.refresh(this.view.state.doc);
    }
    return true;
  }

  stopEvent(event: Event): boolean {
    return (
      event.target instanceof Element &&
      Boolean(event.target.closest('a[data-footnote-ref-link]'))
    );
  }

  ignoreMutation(): boolean {
    return true;
  }

  destroy(): void {
    this.coordinator.unregisterReference(this);
  }
}

class FootnoteDefinitionNodeView implements RegisteredDefinition, NodeView {
  readonly dom: HTMLElement;
  readonly contentDOM: HTMLElement;
  private readonly numberEl: HTMLElement;
  private readonly labelEl: HTMLElement;
  private readonly sourceEl: HTMLAnchorElement;
  private readonly previewEl: HTMLElement;
  private readonly backLink: HTMLAnchorElement;
  private readonly toggleButton: HTMLButtonElement | null;
  private readonly deleteButton: HTMLButtonElement | null;
  private readonly view: EditorView;
  private readonly getPos: () => number | undefined;
  private readonly coordinator: FootnoteCoordinator;
  private readonly readOnly: boolean;
  private label: string;
  private currentKey: string;
  private collapsed = false;

  constructor(
    node: ProseMirrorNode,
    view: EditorView,
    getPos: () => number | undefined,
    readOnly: boolean,
    coordinator: FootnoteCoordinator,
  ) {
    this.view = view;
    this.getPos = getPos;
    this.coordinator = coordinator;
    this.readOnly = readOnly;
    this.label = String(node.attrs.label ?? '');
    this.currentKey = normalizeFootnoteKey(this.label);

    const dom = document.createElement('aside');
    dom.className = 'footnote-definition';
    dom.dataset.type = 'footnote_definition';
    dom.dataset.footnoteKey = this.currentKey;
    dom.dataset.label = this.label;
    dom.tabIndex = -1;
    dom.setAttribute('aria-label', ft('footnote.defAria', { label: this.label }));
    dom.addEventListener('mouseenter', this.handleMouseEnter);
    dom.addEventListener('mouseleave', this.handleMouseLeave);

    const header = document.createElement('div');
    header.className = 'footnote-definition-header';
    header.dataset.footnoteHeader = 'true';
    header.contentEditable = 'false';
    header.addEventListener('click', this.handleHeaderClick);

    const numberEl = document.createElement('span');
    numberEl.className = 'footnote-definition-number';

    const labelEl = document.createElement('span');
    labelEl.className = 'footnote-definition-label';
    labelEl.textContent = `[^${this.label}]`;
    labelEl.title = ft('footnote.idTitle', { label: this.label });

    const sourceEl = document.createElement('a');
    sourceEl.className = 'footnote-definition-source';
    sourceEl.dataset.footnoteSource = 'true';
    sourceEl.setAttribute('role', 'link');
    sourceEl.tabIndex = -1;
    sourceEl.hidden = true;
    sourceEl.href = `#footnote-ref-${encodeURIComponent(this.currentKey)}`;
    sourceEl.addEventListener('click', this.handleSource);
    sourceEl.addEventListener('keydown', this.handleSourceKeyDown);

    const previewEl = document.createElement('span');
    previewEl.className = 'footnote-definition-preview';
    const initialText = collectDefinitionContentText(node);
    previewEl.textContent = initialText
      ? truncateText(initialText, PREVIEW_TEXT_MAX_LENGTH)
      : ft('footnote.empty');
    previewEl.title = initialText;

    const actions = document.createElement('span');
    actions.className = 'footnote-definition-actions';

    const backLink = document.createElement('a');
    backLink.className = 'footnote-backref';
    backLink.dataset.footnoteBackref = 'true';
    backLink.setAttribute('role', 'link');
    backLink.tabIndex = 0;
    backLink.href = `#footnote-ref-${encodeURIComponent(this.currentKey)}`;
    backLink.textContent = '↩';
    backLink.addEventListener('click', this.handleBack);
    backLink.addEventListener('keydown', this.handleBackKeyDown);
    actions.appendChild(backLink);

    let toggleButton: HTMLButtonElement | null = null;
    let deleteButton: HTMLButtonElement | null = null;
    if (!readOnly) {
      toggleButton = document.createElement('button');
      toggleButton.type = 'button';
      toggleButton.className = 'footnote-toggle';
      toggleButton.dataset.footnoteToggle = 'true';
      toggleButton.addEventListener('click', this.handleToggle);
      actions.appendChild(toggleButton);

      deleteButton = document.createElement('button');
      deleteButton.type = 'button';
      deleteButton.className = 'footnote-delete';
      deleteButton.dataset.footnoteDelete = 'true';
      deleteButton.setAttribute('aria-label', ft('footnote.deleteAria', { label: this.label }));
      deleteButton.textContent = ft('footnote.delete');
      deleteButton.addEventListener('click', this.handleDelete);
      actions.appendChild(deleteButton);
    }

    header.append(numberEl, labelEl, sourceEl, previewEl, actions);

    const contentDOM = document.createElement('div');
    contentDOM.className = 'footnote-definition-content';

    dom.append(header, contentDOM);

    this.dom = dom;
    this.contentDOM = contentDOM;
    this.numberEl = numberEl;
    this.labelEl = labelEl;
    this.sourceEl = sourceEl;
    this.previewEl = previewEl;
    this.backLink = backLink;
    this.toggleButton = toggleButton;
    this.deleteButton = deleteButton;
    this.coordinator.registerDefinition(this);
    this.setCollapsed(!readOnly);
  }

  get key(): string {
    return this.currentKey;
  }

  getPosValue(): number | undefined {
    try {
      return this.getPos();
    } catch {
      return undefined;
    }
  }

  isCollapsible(): boolean {
    return !this.readOnly;
  }

  isCollapsed(): boolean {
    return this.collapsed;
  }

  setCollapsed(collapsed: boolean): void {
    if (!this.isCollapsible()) return;
    if (this.collapsed === collapsed) return;
    this.collapsed = collapsed;
    this.dom.classList.toggle('is-collapsed', collapsed);
    this.updateToggleLabel();
  }

  private updateToggleLabel(): void {
    if (!this.toggleButton) return;
    const collapsed = this.collapsed;
    this.toggleButton.textContent = collapsed ? ft('footnote.expand') : ft('footnote.collapse');
    this.toggleButton.setAttribute('aria-expanded', String(!collapsed));
    this.toggleButton.setAttribute(
      'aria-label',
      collapsed
        ? ft('footnote.expandAria', { label: this.label })
        : ft('footnote.collapseAria', { label: this.label }),
    );
  }

  private readonly handleMouseEnter = (): void => {
    this.coordinator.setLinked(this.currentKey, true);
  };

  private readonly handleMouseLeave = (): void => {
    this.coordinator.setLinked(this.currentKey, false);
  };

  setLinked(active: boolean): void {
    this.dom.classList.toggle('is-linked', active);
  }

  private expandAndFocus(): void {
    this.setCollapsed(false);
    const pos = this.getPosValue();
    if (typeof pos !== 'number') return;
    const doc = this.view.state.doc;
    const node = doc.nodeAt(pos);
    if (!node) return;
    const end = Math.min(pos + node.nodeSize - 1, doc.content.size);
    const selection = Selection.near(doc.resolve(end), -1);
    this.view.dispatch(this.view.state.tr.setSelection(selection).scrollIntoView());
    this.view.focus();
  }

  private collapseAndMoveSelection(): void {
    const pos = this.getPosValue();
    const selection = this.view.state.selection;
    let moveSelection = false;
    let end = 0;
    if (typeof pos === 'number') {
      const node = this.view.state.doc.nodeAt(pos);
      if (node) {
        end = pos + node.nodeSize;
        moveSelection = selection.from > pos && selection.from < end;
      }
    }
    this.setCollapsed(true);
    if (!moveSelection) return;
    const doc = this.view.state.doc;
    const target = Math.min(end, doc.content.size);
    const nextSelection = Selection.near(doc.resolve(target), 1);
    this.view.dispatch(this.view.state.tr.setSelection(nextSelection));
  }

  private readonly handleHeaderClick = (event: MouseEvent): void => {
    if (!(event.target instanceof Element)) return;
    if (
      event.target.closest(
        '[data-footnote-source], [data-footnote-toggle], [data-footnote-backref], [data-footnote-delete]',
      )
    ) {
      return;
    }
    if (!this.collapsed) return;
    event.preventDefault();
    event.stopPropagation();
    this.expandAndFocus();
  };

  private readonly handleToggle = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
    if (this.readOnly) return;
    if (this.collapsed) {
      this.expandAndFocus();
    } else {
      this.collapseAndMoveSelection();
    }
  };

  private readonly handleBack = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
    this.coordinator.jumpToReference(this.currentKey);
  };

  private readonly handleBackKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    this.coordinator.jumpToReference(this.currentKey);
  };

  private readonly handleSource = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
    this.coordinator.jumpToReference(this.currentKey);
  };

  private readonly handleSourceKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    this.coordinator.jumpToReference(this.currentKey);
  };

  private readonly handleDelete = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
    if (this.readOnly) return;
    deleteFootnote(this.view, this.getPos());
  };

  refreshState(
    number: number | null,
    referenced: boolean,
    source: FootnoteSourceExcerpt | null,
    contentText: string,
  ): void {
    this.numberEl.textContent =
      referenced && number !== null ? `${number}.` : ft('footnote.unreferenced');
    this.dom.classList.toggle('is-unreferenced', !referenced);
    this.dom.dataset.footnoteNumber =
      referenced && number !== null ? String(number) : '';
    this.dom.setAttribute(
      'aria-label',
      referenced && number !== null
        ? ft('footnote.refBadgeAria', { number, label: this.label })
        : ft('footnote.unreferencedAria', { label: this.label }),
    );
    this.backLink.hidden = !referenced;
    this.backLink.tabIndex = referenced ? 0 : -1;
    this.backLink.href = `#footnote-ref-${encodeURIComponent(this.currentKey)}`;
    this.backLink.setAttribute(
      'aria-label',
      referenced && number !== null
        ? ft('footnote.backRef', { number })
        : ft('footnote.backRefLabel', { label: this.label }),
    );

    if (referenced && source) {
      this.sourceEl.hidden = false;
      this.sourceEl.tabIndex = 0;
      this.sourceEl.textContent = ft('footnote.sourceFrom', { source: source.short });
      this.sourceEl.title = ft('footnote.sourceFrom', { source: source.full });
      this.sourceEl.setAttribute('aria-label', ft('footnote.sourceAria', { source: source.full }));
      this.sourceEl.href = `#footnote-ref-${encodeURIComponent(this.currentKey)}`;
    } else {
      this.sourceEl.hidden = true;
      this.sourceEl.tabIndex = -1;
      this.sourceEl.textContent = '';
      this.sourceEl.removeAttribute('title');
      this.sourceEl.setAttribute('aria-label', ft('footnote.sourceAriaPlain'));
    }

    const normalizedContent = normalizeExcerptText(contentText);
    this.previewEl.textContent = normalizedContent
      ? truncateText(normalizedContent, PREVIEW_TEXT_MAX_LENGTH)
      : ft('footnote.empty');
    this.previewEl.title = normalizedContent;
  }

  update(node: ProseMirrorNode): boolean {
    if (node.type.name !== 'footnote_definition') return false;
    const nextLabel = String(node.attrs.label ?? '');
    if (nextLabel !== this.label) {
      this.label = nextLabel;
      this.currentKey = normalizeFootnoteKey(nextLabel);
      this.dom.dataset.footnoteKey = this.currentKey;
      this.dom.dataset.label = this.label;
      this.labelEl.textContent = `[^${this.label}]`;
      this.labelEl.title = ft('footnote.idTitle', { label: this.label });
      this.backLink.href = `#footnote-ref-${encodeURIComponent(this.currentKey)}`;
      this.sourceEl.href = `#footnote-ref-${encodeURIComponent(this.currentKey)}`;
      this.deleteButton?.setAttribute('aria-label', ft('footnote.deleteAria', { label: this.label }));
      this.updateToggleLabel();
      this.coordinator.refresh(this.view.state.doc);
    }
    return true;
  }

  stopEvent(event: Event): boolean {
    if (!(event.target instanceof Element)) return false;
    return Boolean(
      event.target.closest(
        '[data-footnote-header], [data-footnote-backref], [data-footnote-delete], [data-footnote-source], [data-footnote-toggle]',
      ),
    );
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    const target = mutation.target;
    if (this.contentDOM === target || this.contentDOM.contains(target)) return false;
    if (this.dom === target || this.dom.contains(target)) return true;
    return false;
  }

  destroy(): void {
    this.coordinator.unregisterDefinition(this);
  }
}

/**
 * Registers custom NodeViews for GFM footnotes: numbered superscript
 * references with keyboard-accessible jump links and definition blocks with
 * read-only labels, back links and (in editable mode) a delete action.
 */
export function createFootnoteViewPlugin(readOnly = false) {
  return $prose(
    () =>
      new Plugin({
        props: {
          nodeViews: {
            footnote_reference: (node, view, getPos) =>
              new FootnoteReferenceNodeView(node, view, getPos, getCoordinator(view)),
            footnote_definition: (node, view, getPos) =>
              new FootnoteDefinitionNodeView(
                node,
                view,
                getPos,
                readOnly,
                getCoordinator(view),
              ),
          },
        },
        view(editorView) {
          const coordinator = getCoordinator(editorView);
          coordinator.refresh(editorView.state.doc);
          coordinator.syncSelection();
          return {
            update(view, prevState) {
              const current = getCoordinator(view);
              if (view.state.doc !== prevState.doc) {
                current.refresh(view.state.doc);
              }
              if (
                view.state.doc !== prevState.doc ||
                view.state.selection !== prevState.selection
              ) {
                current.syncSelection();
              }
            },
            destroy() {
              const current = coordinators.get(editorView);
              if (current === coordinator) coordinators.delete(editorView);
              coordinator.dispose();
            },
          };
        },
      }),
  );
}
