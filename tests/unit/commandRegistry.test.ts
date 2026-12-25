import { describe, expect, it } from 'vitest';
import {
  COMMANDS,
  getConflictingCommandIds,
  getEffectiveShortcuts,
  getReservedShortcutReason,
  getShortcutLabel,
  resolveCommandForShortcut,
  sanitizeKeybindings,
} from '../../src/core/commands/commandRegistry';

describe('commandRegistry', () => {
  it('has unique command ids and resolves all default shortcuts', () => {
    const ids = COMMANDS.map((command) => command.id);
    expect(new Set(ids).size).toBe(ids.length);

    expect(resolveCommandForShortcut('Ctrl+N', {})?.id).toBe('file.new');
    expect(resolveCommandForShortcut('Ctrl+P', {})?.id).toBe('file.quickOpen');
    expect(resolveCommandForShortcut('Ctrl+S', {})?.id).toBe('file.save');
    expect(resolveCommandForShortcut('Ctrl+Shift+S', {})?.id).toBe('file.saveAs');
    expect(resolveCommandForShortcut('Ctrl+Shift+Z', {})?.id).toBe('edit.redo');
    expect(resolveCommandForShortcut('Ctrl+Y', {})?.id).toBe('edit.redo');
    expect(resolveCommandForShortcut('Ctrl+H', {})?.id).toBe('edit.find');
    expect(resolveCommandForShortcut('Ctrl+/', {})?.id).toBe('edit.toggleMode');
    expect(resolveCommandForShortcut('Ctrl+Shift+J', {})?.id).toBe('view.healthCheck');
    expect(resolveCommandForShortcut('Ctrl+Shift+K', {})?.id).toBe('view.typographyCheck');
    expect(resolveCommandForShortcut('Ctrl+,', {})?.id).toBe('app.settings');
    expect(resolveCommandForShortcut('Ctrl+Shift+P', {})?.id).toBe('app.commandPalette');
    expect(resolveCommandForShortcut('Alt+Left', {})?.id).toBe('nav.back');
    expect(resolveCommandForShortcut('Alt+ArrowLeft', {})?.id).toBe('nav.back');
    expect(resolveCommandForShortcut('Alt+Right', {})?.id).toBe('nav.forward');
    expect(resolveCommandForShortcut('Alt+ArrowRight', {})?.id).toBe('nav.forward');
    expect(resolveCommandForShortcut('Ctrl+K', {})).toBeNull();
  });

  it('lets user overrides win and supports disabling a command with empty string', () => {
    const keybindings = { 'file.save': 'Ctrl+Alt+S', 'file.open': '' };
    expect(getEffectiveShortcuts('file.save', keybindings)).toEqual(['Ctrl+Alt+S']);
    expect(resolveCommandForShortcut('Ctrl+Alt+S', keybindings)?.id).toBe('file.save');
    expect(resolveCommandForShortcut('Ctrl+S', keybindings)).toBeNull();

    expect(getEffectiveShortcuts('file.open', keybindings)).toEqual([]);
    expect(resolveCommandForShortcut('Ctrl+O', keybindings)).toBeNull();
    expect(getShortcutLabel('file.open', keybindings)).toBe('');
  });

  it('falls back to defaults for invalid overrides', () => {
    expect(getEffectiveShortcuts('file.save', { 'file.save': 'Ctrl+Shift' })).toEqual(['Ctrl+S']);
    expect(getEffectiveShortcuts('file.save', { 'file.save': 'Esc' })).toEqual(['Ctrl+S']);
  });

  it('detects duplicate bindings across commands', () => {
    expect(getConflictingCommandIds('file.save', 'Ctrl+N', {})).toEqual(['file.new']);
    expect(getConflictingCommandIds('file.save', 'Ctrl+Alt+S', {})).toEqual([]);
    expect(
      getConflictingCommandIds('file.save', 'Ctrl+N', { 'file.new': 'Ctrl+Alt+N' }),
    ).toEqual([]);
  });

  it('flags reserved system and WebView shortcuts', () => {
    expect(getReservedShortcutReason('F5')).toBe('刷新页面');
    expect(getReservedShortcutReason('Ctrl+R')).toBe('WebView 重新加载页面');
    expect(getReservedShortcutReason('Ctrl+Alt+S')).toBeNull();
  });

  it('sanitizes persisted keybindings', () => {
    expect(
      sanitizeKeybindings({
        'file.save': 'shift+ctrl+s',
        'file.open': '',
        'file.new': 'Esc',
        'unknown.command': 'Ctrl+U',
        'file.closeTab': 123,
      }),
    ).toEqual({
      'file.save': 'Ctrl+Shift+S',
      'file.open': '',
    });
    expect(sanitizeKeybindings(null)).toEqual({});
    expect(sanitizeKeybindings(['Ctrl+S'])).toEqual({});
  });
});
