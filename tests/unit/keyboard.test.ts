import { describe, expect, it } from 'vitest';
import {
  createCompositionTracker,
  formatShortcutDisplay,
  isBindableShortcut,
  isImeComposition,
  normalizeShortcut,
  shortcutFromKeyboardEvent,
  shortcutsEqual,
} from '../../src/utils/keyboard';

function keyEvent(init: Partial<KeyboardEvent>): KeyboardEvent {
  return {
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    code: '',
    key: '',
    ...init,
  } as KeyboardEvent;
}

describe('isImeComposition', () => {
  it('recognizes the standard isComposing flag', () => {
    expect(isImeComposition({ isComposing: true, keyCode: 13 })).toBe(true);
  });

  it('recognizes the legacy composition key code', () => {
    expect(isImeComposition({ isComposing: false, keyCode: 229 })).toBe(true);
  });

  it('does not classify ordinary keyboard events as composition', () => {
    expect(isImeComposition({ isComposing: false, keyCode: 13 })).toBe(false);
    expect(isImeComposition({ isComposing: false, keyCode: 27 })).toBe(false);
  });

  it('tracks compositionstart/compositionend until reset or blur', () => {
    const tracker = createCompositionTracker();
    expect(tracker.isComposing()).toBe(false);
    tracker.handleStart();
    expect(tracker.isComposing()).toBe(true);
    tracker.handleEnd();
    expect(tracker.isComposing()).toBe(false);

    tracker.handleStart();
    tracker.handleStart();
    tracker.handleEnd();
    expect(tracker.isComposing()).toBe(true);
    tracker.reset();
    expect(tracker.isComposing()).toBe(false);
    tracker.handleEnd();
    expect(tracker.isComposing()).toBe(false);
  });
});

describe('shortcut normalization', () => {
  it('orders modifiers as Ctrl, Alt, Shift, Meta and normalizes casing', () => {
    expect(normalizeShortcut('shift+ctrl+s')).toBe('Ctrl+Shift+S');
    expect(normalizeShortcut('Control + Alt + /')).toBe('Ctrl+Alt+/');
    expect(normalizeShortcut('win+k')).toBe('Meta+K');
    expect(normalizeShortcut('ctrl + numpad5')).toBe('Ctrl+Numpad5');
    expect(normalizeShortcut(' f12 ')).toBe('F12');
    expect(normalizeShortcut('Alt+Left')).toBe('Alt+ArrowLeft');
    expect(normalizeShortcut('Alt+Right')).toBe('Alt+ArrowRight');
    expect(normalizeShortcut('Alt+ArrowLeft')).toBe('Alt+ArrowLeft');
  });

  it('rejects empty or ambiguous shortcuts', () => {
    expect(normalizeShortcut('')).toBeNull();
    expect(normalizeShortcut('Ctrl+Shift')).toBeNull();
    expect(normalizeShortcut('Ctrl+A+B')).toBeNull();
    expect(normalizeShortcut('Ctrl+UnknownKey')).toBeNull();
  });

  it('reads keyboard events using code so shifted symbols stay stable', () => {
    expect(
      shortcutFromKeyboardEvent(
        keyEvent({ ctrlKey: true, shiftKey: true, code: 'Slash', key: '?' }),
      ),
    ).toBe('Ctrl+Shift+/');
    expect(
      shortcutFromKeyboardEvent(keyEvent({ ctrlKey: true, code: 'Numpad1', key: '1' })),
    ).toBe('Ctrl+Numpad1');
    expect(shortcutFromKeyboardEvent(keyEvent({ metaKey: true, code: 'KeyK', key: 'k' }))).toBe(
      'Meta+K',
    );
    expect(shortcutFromKeyboardEvent(keyEvent({ code: 'KeyA', key: 'a' }))).toBe('A');
    expect(
      shortcutFromKeyboardEvent(keyEvent({ altKey: true, code: 'ArrowLeft', key: 'ArrowLeft' })),
    ).toBe('Alt+ArrowLeft');
    expect(
      shortcutFromKeyboardEvent(keyEvent({ altKey: true, code: 'ArrowRight', key: 'ArrowRight' })),
    ).toBe('Alt+ArrowRight');
    expect(shortcutFromKeyboardEvent(keyEvent({ ctrlKey: true, code: 'Control', key: 'Control' }))).toBeNull();
  });

  it('validates bindable shortcuts and formats display', () => {
    expect(isBindableShortcut('Ctrl+S')).toBe(true);
    expect(isBindableShortcut('F5')).toBe(true);
    expect(isBindableShortcut('S')).toBe(false);
    expect(isBindableShortcut('Esc')).toBe(false);
    expect(isBindableShortcut('Ctrl+Esc')).toBe(false);
    expect(formatShortcutDisplay('Ctrl+Shift+S')).toBe('Ctrl + Shift + S');
  });

  it('compares shortcuts in canonical form', () => {
    expect(shortcutsEqual('shift+ctrl+s', 'Ctrl+Shift+S')).toBe(true);
    expect(shortcutsEqual('Ctrl+S', 'Ctrl+Shift+S')).toBe(false);
  });
});
