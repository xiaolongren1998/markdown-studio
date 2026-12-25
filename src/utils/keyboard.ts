export interface KeyboardCompositionState {
  isComposing?: boolean;
  keyCode?: number;
}

/**
 * Browsers expose IME composition through isComposing. The legacy 229
 * keyCode fallback covers composition events in older Chromium/WebView paths.
 */
export function isImeComposition(event: KeyboardCompositionState): boolean {
  return event.isComposing === true || event.keyCode === 229;
}

export interface CompositionTracker {
  handleStart: () => void;
  handleEnd: () => void;
  reset: () => void;
  isComposing: () => boolean;
}

/**
 * Tracks compositionstart/compositionend pairs for environments where a
 * keydown event no longer reports isComposing (notably some Windows IME
 * candidate confirmation sequences).
 */
export function createCompositionTracker(): CompositionTracker {
  let depth = 0;
  return {
    handleStart: () => {
      depth += 1;
    },
    handleEnd: () => {
      depth = Math.max(0, depth - 1);
    },
    reset: () => {
      depth = 0;
    },
    isComposing: () => depth > 0,
  };
}

export const CANONICAL_MODIFIER_ORDER = ['Ctrl', 'Alt', 'Shift', 'Meta'] as const;
export type CanonicalModifier = (typeof CANONICAL_MODIFIER_ORDER)[number];

const EVENT_CODE_KEY_MAP: Record<string, string> = {
  Slash: '/',
  Comma: ',',
  Period: '.',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
  Space: 'Space',
  Enter: 'Enter',
  Escape: 'Esc',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ArrowUp: 'ArrowUp',
  ArrowDown: 'ArrowDown',
  ArrowLeft: 'ArrowLeft',
  ArrowRight: 'ArrowRight',
};

const KEY_ALIASES: Record<string, string> = {
  esc: 'Esc',
  escape: 'Esc',
  space: 'Space',
  spacebar: 'Space',
  enter: 'Enter',
  return: 'Enter',
  tab: 'Tab',
  backspace: 'Backspace',
  delete: 'Delete',
  del: 'Delete',
  insert: 'Insert',
  ins: 'Insert',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
};

function keyTokenFromEvent(event: KeyboardEvent): string | null {
  const code = event.code;
  if (code) {
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^Numpad[0-9]$/.test(code)) return code;
    if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
    if (EVENT_CODE_KEY_MAP[code]) return EVENT_CODE_KEY_MAP[code];
  }

  const key = event.key;
  if (!key || key === 'Control' || key === 'Shift' || key === 'Alt' || key === 'Meta') {
    return null;
  }
  if (key.length === 1) {
    if (key === ' ') return 'Space';
    return /[a-z]/i.test(key) ? key.toUpperCase() : key;
  }
  const alias = KEY_ALIASES[key.toLowerCase()];
  if (alias) return alias;
  if (/^F([1-9]|1[0-9]|2[0-4])$/i.test(key)) return key.toUpperCase();
  return null;
}

function normalizeKeyToken(token: string): string | null {
  if (/^[a-z]$/i.test(token)) return token.toUpperCase();
  if (/^[0-9]$/.test(token)) return token;
  if (/^F([1-9]|1[0-9]|2[0-4])$/i.test(token)) return token.toUpperCase();
  if (/^Numpad[0-9]$/i.test(token)) return `Numpad${token.slice(-1)}`;
  const alias = KEY_ALIASES[token.toLowerCase()];
  if (alias) return alias;
  if (/^[/,.;'\[\]\\\-=`]$/.test(token)) return token;
  return null;
}

/**
 * Convert a keyboard event into the canonical shortcut string, e.g.
 * "Ctrl+Shift+S" or "Ctrl+/". Uses KeyboardEvent.code when available so
 * shifted symbols and Numpad keys stay stable across keyboard layouts.
 */
export function shortcutFromKeyboardEvent(event: KeyboardEvent): string | null {
  const key = keyTokenFromEvent(event);
  if (!key) return null;
  const modifiers = new Set<CanonicalModifier>();
  if (event.ctrlKey) modifiers.add('Ctrl');
  if (event.altKey) modifiers.add('Alt');
  if (event.shiftKey) modifiers.add('Shift');
  if (event.metaKey) modifiers.add('Meta');
  return [...CANONICAL_MODIFIER_ORDER.filter((modifier) => modifiers.has(modifier)), key].join('+');
}

/**
 * Normalize a persisted or user-entered shortcut into canonical order and
 * casing. Returns null when the input is empty or contains multiple keys.
 */
export function normalizeShortcut(input: string): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  const parts = trimmed.split('+').map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return null;

  const modifiers = new Set<CanonicalModifier>();
  let key: string | null = null;
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === 'ctrl' || lower === 'control') {
      modifiers.add('Ctrl');
    } else if (lower === 'alt') {
      modifiers.add('Alt');
    } else if (lower === 'shift') {
      modifiers.add('Shift');
    } else if (lower === 'meta' || lower === 'cmd' || lower === 'command' || lower === 'win') {
      modifiers.add('Meta');
    } else if (key === null) {
      key = normalizeKeyToken(part);
      if (!key) return null;
    } else {
      return null;
    }
  }
  if (!key) return null;
  const ordered = CANONICAL_MODIFIER_ORDER.filter((modifier) => modifiers.has(modifier));
  return [...ordered, key].join('+');
}

/**
 * A bindable shortcut must be canonical, must not be a lone Escape, and must
 * include a modifier unless it is a function key.
 */
export function isBindableShortcut(input: string): boolean {
  const normalized = normalizeShortcut(input);
  if (!normalized) return false;
  const parts = normalized.split('+');
  const key = parts[parts.length - 1];
  if (key === 'Esc') return false;
  const hasModifier = parts.length > 1;
  if (!hasModifier) return /^F([1-9]|1[0-9]|2[0-4])$/.test(key);
  return true;
}

export function formatShortcutDisplay(shortcut: string): string {
  const normalized = normalizeShortcut(shortcut);
  if (!normalized) return shortcut;
  return normalized.split('+').join(' + ');
}

export function shortcutsEqual(left: string, right: string): boolean {
  const a = normalizeShortcut(left);
  const b = normalizeShortcut(right);
  return a !== null && b !== null && a === b;
}
