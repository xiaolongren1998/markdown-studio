import { translate } from '../../i18n';
import { useSettingsStore } from '../../stores/settingsStore';

/**
 * Crepe's code-block Copy button only copies to the clipboard and exposes an
 * `onCopy` hook; it has no built-in success state. This helper pairs a capture
 * phase click listener with that hook so the button visibly confirms success
 * (or reports a copy failure) and then returns to its idle label.
 */

const DEFAULT_RESET_DELAY = 1600;
const DEFAULT_FAILURE_TIMEOUT = 600;

export interface CodeBlockCopyFeedbackOptions {
  root: HTMLElement;
  copiedLabel?: string;
  failedLabel?: string;
  resetDelay?: number;
  failureTimeout?: number;
}

export interface CodeBlockCopyFeedback {
  onCopy: () => void;
  destroy: () => void;
}

interface ButtonState {
  originalHtml: string;
  originalTitle: string | null;
  restoreTimer: number | null;
}

function findCopyButton(target: EventTarget | null, root: HTMLElement): HTMLButtonElement | null {
  if (!(target instanceof Element)) return null;
  const button = target.closest('button.copy-button');
  if (!(button instanceof HTMLButtonElement) || !root.contains(button)) return null;
  return button;
}

function showState(
  button: HTMLButtonElement,
  states: Map<HTMLButtonElement, ButtonState>,
  state: 'copied' | 'failed',
  label: string,
  resetDelay: number,
): void {
  const language = useSettingsStore.getState().language;
  let snapshot = states.get(button);
  if (!snapshot) {
    snapshot = {
      originalHtml: button.innerHTML,
      originalTitle: button.getAttribute('title'),
      restoreTimer: null,
    };
    states.set(button, snapshot);
  }
  if (snapshot.restoreTimer !== null) {
    window.clearTimeout(snapshot.restoreTimer);
  }

  button.dataset.copyState = state;
  button.setAttribute(
    'title',
    state === 'copied'
      ? translate(language, 'codeBlockCopy.copiedTitle')
      : translate(language, 'codeBlockCopy.failedTitle'),
  );
  button.textContent = '';
  const icon = document.createElement('span');
  icon.className = 'copy-feedback-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = state === 'copied' ? '✓' : '!';
  const text = document.createElement('span');
  text.textContent = label;
  button.append(icon, text);

  snapshot.restoreTimer = window.setTimeout(() => {
    button.innerHTML = snapshot.originalHtml;
    if (snapshot.originalTitle === null) button.removeAttribute('title');
    else button.setAttribute('title', snapshot.originalTitle);
    delete button.dataset.copyState;
    snapshot.restoreTimer = null;
    states.delete(button);
  }, resetDelay);
}

export function createCodeBlockCopyFeedback({
  root,
  copiedLabel,
  failedLabel,
  resetDelay = DEFAULT_RESET_DELAY,
  failureTimeout = DEFAULT_FAILURE_TIMEOUT,
}: CodeBlockCopyFeedbackOptions): CodeBlockCopyFeedback {
  const language = useSettingsStore.getState().language;
  const resolvedCopiedLabel = copiedLabel ?? translate(language, 'codeBlockCopy.copied');
  const resolvedFailedLabel = failedLabel ?? translate(language, 'codeBlockCopy.failed');
  const states = new Map<HTMLButtonElement, ButtonState>();
  let pendingButton: HTMLButtonElement | null = null;
  let failureTimer: number | null = null;

  const clearFailureTimer = () => {
    if (failureTimer !== null) {
      window.clearTimeout(failureTimer);
      failureTimer = null;
    }
  };

  const handleClick = (event: MouseEvent) => {
    const button = findCopyButton(event.target, root);
    if (!button) return;
    clearFailureTimer();
    pendingButton = button;
    failureTimer = window.setTimeout(() => {
      failureTimer = null;
      if (pendingButton === button) {
        pendingButton = null;
        showState(button, states, 'failed', resolvedFailedLabel, resetDelay);
      }
    }, failureTimeout);
  };

  root.addEventListener('click', handleClick, true);

  return {
    onCopy: () => {
      clearFailureTimer();
      const button = pendingButton;
      pendingButton = null;
      if (!button || !root.contains(button)) return;
      showState(button, states, 'copied', resolvedCopiedLabel, resetDelay);
    },
    destroy: () => {
      root.removeEventListener('click', handleClick, true);
      clearFailureTimer();
      pendingButton = null;
      for (const [button, snapshot] of states) {
        if (snapshot.restoreTimer !== null) window.clearTimeout(snapshot.restoreTimer);
        button.innerHTML = snapshot.originalHtml;
        if (snapshot.originalTitle === null) button.removeAttribute('title');
        else button.setAttribute('title', snapshot.originalTitle);
        delete button.dataset.copyState;
      }
      states.clear();
    },
  };
}
