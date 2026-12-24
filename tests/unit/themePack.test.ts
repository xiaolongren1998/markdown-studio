import { describe, expect, it } from 'vitest';
import {
  createThemePackTemplate,
  isValidThemePackColor,
  normalizeActiveThemeId,
  parseThemePack,
  resolveThemePackVariables,
  sanitizeThemePacks,
  serializeThemePack,
  serializeThemePackTemplate,
  THEME_PACK_ALLOWED_VARIABLES,
  THEME_PACK_VARIABLE_DOCS,
  ThemePackError,
  validateThemePackObject,
} from '../../src/features/theme/themePack';
import type { ThemePack } from '../../src/types/settings';

const validPackJson = JSON.stringify({
  schemaVersion: 1,
  id: 'ocean',
  name: 'Ocean',
  author: 'Tester',
  version: '1.2.0',
  base: 'both',
  variables: {
    light: { '--accent-color': '#0ea5e9', '--quote-bg': 'rgba(14, 165, 233, 0.08)' },
    dark: { '--accent-color': '#38bdf8', '--quote-bg': 'var(--bg-secondary)' },
  },
});

describe('theme pack validation', () => {
  it('accepts allow-listed color formats and rejects injection payloads', () => {
    for (const value of [
      '#fff',
      '#0ea5e9',
      '#0ea5e980',
      'rgb(14, 165, 233)',
      'rgba(14, 165, 233, 0.5)',
      'hsl(200, 80%, 50%)',
      'hsla(200, 80%, 50%, 0.5)',
      'var(--accent-color)',
      'transparent',
    ]) {
      expect(isValidThemePackColor(value), value).toBe(true);
    }

    for (const value of [
      'url(https://evil.example/x.png)',
      'expression(alert(1))',
      '@import "https://evil.example/x.css"',
      'red; background: url(x)',
      'var(--not-allowed)',
      'var(--accent-color); color: red',
      '</style><script>alert(1)</script>',
      'javascript:alert(1)',
      'linear-gradient(red, blue)',
      '',
      'x'.repeat(200),
    ]) {
      expect(isValidThemePackColor(value), value).toBe(false);
    }
  });

  it('imports a valid pack and rejects unknown variables with a specific reason', () => {
    const pack = parseThemePack(validPackJson);
    expect(pack).toEqual({
      id: 'ocean',
      name: 'Ocean',
      author: 'Tester',
      version: '1.2.0',
      base: 'both',
      variables: {
        light: { '--accent-color': '#0ea5e9', '--quote-bg': 'rgba(14, 165, 233, 0.08)' },
        dark: { '--accent-color': '#38bdf8', '--quote-bg': 'var(--bg-secondary)' },
      },
    });

    const unknownVariable = JSON.stringify({
      name: 'Bad',
      variables: { light: { '--injected-var': '#fff' } },
    });
    expect(() => parseThemePack(unknownVariable)).toThrow(ThemePackError);
    expect(() => parseThemePack(unknownVariable)).toThrow('不支持的变量：--injected-var');

    const injectedValue = JSON.stringify({
      name: 'Bad',
      variables: { light: { '--accent-color': 'url(https://evil.example/x.png)' } },
    });
    expect(() => parseThemePack(injectedValue)).toThrow('仅支持 hex / rgb / hsl');
  });

  it('rejects malformed payloads, bad ids and base/variable mismatches', () => {
    expect(() => parseThemePack('{bad')).toThrow('不是有效的 JSON');
    expect(() => parseThemePack('[]')).toThrow('顶层必须是 JSON 对象');
    expect(() => parseThemePack(JSON.stringify({ name: '', variables: {} }))).toThrow('name');
    expect(() =>
      parseThemePack(JSON.stringify({ schemaVersion: 2, name: 'X', variables: { light: { '--accent-color': '#fff' } } })),
    ).toThrow('不支持的主题包版本');
    expect(() =>
      parseThemePack(JSON.stringify({ name: 'X', variables: { sepia: { '--accent-color': '#fff' } } })),
    ).toThrow('未知分组：sepia');
    expect(() => parseThemePack(JSON.stringify({ name: 'X', variables: {} }))).toThrow('未定义任何');
    expect(() =>
      parseThemePack(
        JSON.stringify({ name: 'X', base: 'light', variables: { dark: { '--accent-color': '#fff' } } }),
      ),
    ).toThrow('variables.light');
    expect(() =>
      parseThemePack(
        JSON.stringify({ name: 'X', base: 'dark', variables: { light: { '--accent-color': '#fff' } } }),
      ),
    ).toThrow('variables.dark');
    expect(() =>
      parseThemePack(
        JSON.stringify({ id: 'bad id!', name: 'X', variables: { light: { '--accent-color': '#fff' } } }),
      ),
    ).toThrow('主题包 id');
  });

  it('allocates a unique id when an imported pack collides with an existing one', () => {
    const pack = parseThemePack(validPackJson, ['ocean']);
    expect(pack.id).toBe('ocean-2');

    const unnamed = validateThemePackObject({
      name: 'Ocean Theme',
      variables: { light: { '--accent-color': '#fff' } },
    });
    expect(unnamed.id).toBe('ocean-theme');
  });

  it('serializes packs and templates into re-importable JSON', () => {
    const pack = parseThemePack(validPackJson);
    const roundTripped = parseThemePack(serializeThemePack(pack));
    expect(roundTripped).toEqual(pack);

    const template = parseThemePack(serializeThemePackTemplate());
    expect(template.name).toBe(createThemePackTemplate().name);
    expect(Object.keys(template.variables.light ?? {}).every((name) =>
      (THEME_PACK_ALLOWED_VARIABLES as readonly string[]).includes(name),
    )).toBe(true);
    expect(Object.keys(template.variables.dark ?? {}).every((name) =>
      (THEME_PACK_ALLOWED_VARIABLES as readonly string[]).includes(name),
    )).toBe(true);
  });

  it('documents every allow-listed variable and embeds the notes in the template', () => {
    expect(THEME_PACK_VARIABLE_DOCS.map((doc) => doc.name)).toEqual([
      ...THEME_PACK_ALLOWED_VARIABLES,
    ]);
    for (const doc of THEME_PACK_VARIABLE_DOCS) {
      expect(doc.label.trim()).not.toBe('');
      expect(doc.affects.trim()).not.toBe('');
    }

    const parsedTemplate = JSON.parse(serializeThemePackTemplate()) as {
      _readme?: string;
      variableNotes?: Record<string, string>;
    };
    expect(parsedTemplate._readme).toContain('主题包模板');
    expect(Object.keys(parsedTemplate.variableNotes ?? {})).toEqual([
      ...THEME_PACK_ALLOWED_VARIABLES,
    ]);
    expect(parsedTemplate.variableNotes?.['--selection-bg']).toContain('选中文本');

    // Notes are informational metadata and must not break import.
    expect(() => parseThemePack(serializeThemePackTemplate())).not.toThrow();
  });
});

describe('theme pack persistence helpers', () => {
  it('drops corrupt packs but keeps valid ones', () => {
    const valid = parseThemePack(validPackJson);
    const sanitized = sanitizeThemePacks([
      valid,
      { id: 'broken', name: 'Broken', variables: { light: { '--evil': '#fff' } } },
      null,
      'oops',
    ]);
    expect(sanitized).toEqual([valid]);
    expect(sanitizeThemePacks('not-an-array')).toEqual([]);
  });

  it('normalizes activeThemeId to an existing pack or null', () => {
    const valid = parseThemePack(validPackJson);
    expect(normalizeActiveThemeId('ocean', [valid])).toBe('ocean');
    expect(normalizeActiveThemeId('missing', [valid])).toBeNull();
    expect(normalizeActiveThemeId(42, [valid])).toBeNull();
    expect(normalizeActiveThemeId('', [valid])).toBeNull();
  });

  it('resolves variables for the active resolved theme only', () => {
    const pack: ThemePack = parseThemePack(validPackJson);
    expect(resolveThemePackVariables(pack, 'light')).toEqual({
      '--accent-color': '#0ea5e9',
      '--quote-bg': 'rgba(14, 165, 233, 0.08)',
    });
    expect(resolveThemePackVariables(pack, 'dark')).toEqual({
      '--accent-color': '#38bdf8',
      '--quote-bg': 'var(--bg-secondary)',
    });

    const lightOnly: ThemePack = {
      id: 'light-only',
      name: 'Light Only',
      version: '1.0.0',
      base: 'light',
      variables: { light: { '--accent-color': '#111111' } },
    };
    expect(resolveThemePackVariables(lightOnly, 'light')).toEqual({
      '--accent-color': '#111111',
    });
    expect(resolveThemePackVariables(lightOnly, 'dark')).toEqual({});
    expect(resolveThemePackVariables(null, 'light')).toEqual({});
  });
});
