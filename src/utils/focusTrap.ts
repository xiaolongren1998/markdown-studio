import { useEffect, useRef, type RefObject } from 'react';

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'object',
  'embed',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export interface DialogFocusTrapOptions {
  /** When false, the caller keeps handling Escape itself (e.g. IME or shortcut recording). */
  closeOnEscape?: boolean;
  /** Preferred element to focus when the dialog opens. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Restore focus to the previously focused element when the dialog closes. Defaults to true. */
  restoreFocus?: boolean;
}

function isFocusableVisible(element: HTMLElement): boolean {
  if (element.hidden) return false;
  if (element.closest('[hidden], [aria-hidden="true"], [inert]')) return false;
  const view = element.ownerDocument.defaultView;
  const style = view?.getComputedStyle(element);
  if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
  return true;
}

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    isFocusableVisible,
  );
}

/**
 * Keeps Tab / Shift+Tab focus inside a dialog container. Returns true when the
 * event was handled and prevented.
 */
export function trapFocusKey(event: KeyboardEvent, container: HTMLElement): boolean {
  if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return false;
  const focusables = getFocusableElements(container);
  if (focusables.length === 0) {
    event.preventDefault();
    container.focus({ preventScroll: true });
    return true;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = container.ownerDocument.activeElement as HTMLElement | null;
  if (!active || !container.contains(active)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus({ preventScroll: true });
    return true;
  }
  if (event.shiftKey && (active === first || active === container)) {
    event.preventDefault();
    last.focus({ preventScroll: true });
    return true;
  }
  if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus({ preventScroll: true });
    return true;
  }
  return false;
}

const dialogStack: HTMLElement[] = [];

function removeFromStack(container: HTMLElement) {
  const index = dialogStack.lastIndexOf(container);
  if (index >= 0) dialogStack.splice(index, 1);
}

/**
 * Shared focus management for modal surfaces:
 * - remembers the trigger element and restores focus on close;
 * - moves focus into the dialog (preferred element, autofocus target, or container);
 * - traps Tab / Shift+Tab inside the dialog;
 * - optionally closes on Escape;
 * - only the topmost open dialog reacts, so stacked dialogs do not fight.
 *
 * Attach the returned ref to the dialog element and give it `tabIndex={-1}`.
 */
export function useDialogFocusTrap(
  open: boolean,
  onClose: () => void,
  options: DialogFocusTrapOptions = {},
): RefObject<HTMLDivElement | null> {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousActive =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    dialogStack.push(dialog);

    const isTopmost = () => dialogStack[dialogStack.length - 1] === dialog;
    const preferred =
      optionsRef.current.initialFocusRef?.current ??
      dialog.querySelector<HTMLElement>('[data-autofocus]') ??
      null;
    const active = document.activeElement;
    if (!dialog.contains(active)) {
      const target = preferred ?? dialog;
      target.focus({ preventScroll: true });
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isTopmost()) return;
      if (event.key === 'Escape') {
        if (optionsRef.current.closeOnEscape === false) return;
        if (event.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key === 'Tab') {
        trapFocusKey(event, dialog);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      removeFromStack(dialog);
      if (optionsRef.current.restoreFocus !== false && previousActive?.isConnected) {
        previousActive.focus({ preventScroll: true });
      }
    };
  }, [open]);

  return dialogRef;
}
