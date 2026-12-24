import { describe, expect, it } from 'vitest';
import {
  TYPOGRAPHY_PRESETS,
  getTypographyPreset,
  isTypographyPresetId,
  matchTypographyPresetIds,
} from '../../src/features/typography/typographyPresets';
import { sanitizeFontFamily } from '../../src/utils/fontFamily';
import {
  DEFAULT_BODY_FONT_FAMILY,
  DEFAULT_CODE_FONT_FAMILY,
  type TypographyPresetId,
} from '../../src/types/settings';

const defaultMetrics = {
  defaultFontSize: 16,
  editorLineHeight: 1.8,
  paragraphSpacing: 1,
  bodyFontFamily: DEFAULT_BODY_FONT_FAMILY,
  codeFontFamily: DEFAULT_CODE_FONT_FAMILY,
};

describe('typography presets', () => {
  it('exposes named presets and resolves them by id', () => {
    expect(TYPOGRAPHY_PRESETS.map((preset) => preset.id)).toEqual([
      'default',
      'comfortable',
      'compact',
    ]);
    expect(getTypographyPreset('comfortable')).toMatchObject({
      defaultFontSize: 17,
      editorLineHeight: 2,
      paragraphSpacing: 1.4,
      bodyFontFamily: DEFAULT_BODY_FONT_FAMILY,
      codeFontFamily: DEFAULT_CODE_FONT_FAMILY,
    });
    expect(getTypographyPreset('compact')).toMatchObject({
      defaultFontSize: 14,
      editorLineHeight: 1.6,
      paragraphSpacing: 0.75,
    });
    expect(getTypographyPreset('custom')).toBeNull();
  });

  it('validates preset ids and detects matching or custom metrics', () => {
    for (const id of ['default', 'comfortable', 'compact', 'custom'] as TypographyPresetId[]) {
      expect(isTypographyPresetId(id)).toBe(true);
    }
    expect(isTypographyPresetId('fancy')).toBe(false);
    expect(isTypographyPresetId(1)).toBe(false);

    expect(matchTypographyPresetIds(defaultMetrics)).toBe('default');
    expect(matchTypographyPresetIds({ ...defaultMetrics, defaultFontSize: 20 })).toBe('custom');
    expect(matchTypographyPresetIds({ ...defaultMetrics, paragraphSpacing: 0.75 })).toBe('custom');
  });
});

describe('font family sanitization', () => {
  it('accepts Chinese and Western font stacks', () => {
    expect(sanitizeFontFamily(DEFAULT_BODY_FONT_FAMILY, 'fallback')).toBe(DEFAULT_BODY_FONT_FAMILY);
    expect(sanitizeFontFamily("'Noto Sans CJK SC', 'Microsoft YaHei', sans-serif", 'fallback')).toBe(
      "'Noto Sans CJK SC', 'Microsoft YaHei', sans-serif",
    );
    expect(sanitizeFontFamily('微软雅黑, PingFang SC, sans-serif', 'fallback')).toBe(
      '微软雅黑, PingFang SC, sans-serif',
    );
  });

  it('falls back for injection payloads, empty and non-string values', () => {
    for (const value of [
      'Arial; color: red',
      'Arial } body { background: url(x)',
      'url(https://evil.example/font.woff)',
      'expression(alert(1))',
      '@import "evil.css"',
      '<script>alert(1)</script>',
      '',
      'x'.repeat(300),
      null,
      42,
    ]) {
      expect(sanitizeFontFamily(value, 'fallback'), String(value)).toBe('fallback');
    }
  });
});
