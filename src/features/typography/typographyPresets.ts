import {
  DEFAULT_BODY_FONT_FAMILY,
  DEFAULT_CODE_FONT_FAMILY,
  type TypographyPresetId,
} from '../../types/settings';

export type ConcreteTypographyPresetId = Exclude<TypographyPresetId, 'custom'>;

export interface TypographyMetrics {
  defaultFontSize: number;
  editorLineHeight: number;
  paragraphSpacing: number;
  bodyFontFamily: string;
  codeFontFamily: string;
}

export interface TypographyPreset extends TypographyMetrics {
  id: ConcreteTypographyPresetId;
  label: string;
  description: string;
}

export const TYPOGRAPHY_PRESETS: TypographyPreset[] = [
  {
    id: 'default',
    label: '默认',
    description: '16px 字号、1.8 行高，适合日常写作。',
    defaultFontSize: 16,
    editorLineHeight: 1.8,
    paragraphSpacing: 1,
    bodyFontFamily: DEFAULT_BODY_FONT_FAMILY,
    codeFontFamily: DEFAULT_CODE_FONT_FAMILY,
  },
  {
    id: 'comfortable',
    label: '舒适长文',
    description: '17px 字号、2.0 行高与更宽松段距，适合中文长文阅读与写作。',
    defaultFontSize: 17,
    editorLineHeight: 2,
    paragraphSpacing: 1.4,
    bodyFontFamily: DEFAULT_BODY_FONT_FAMILY,
    codeFontFamily: DEFAULT_CODE_FONT_FAMILY,
  },
  {
    id: 'compact',
    label: '紧凑技术文档',
    description: '14px 字号、1.6 行高与紧凑段距，适合技术文档与代码示例。',
    defaultFontSize: 14,
    editorLineHeight: 1.6,
    paragraphSpacing: 0.75,
    bodyFontFamily: DEFAULT_BODY_FONT_FAMILY,
    codeFontFamily: DEFAULT_CODE_FONT_FAMILY,
  },
];

export const TYPOGRAPHY_PRESET_LABELS: Record<TypographyPresetId, string> = {
  default: '默认',
  comfortable: '舒适长文',
  compact: '紧凑技术文档',
  custom: '自定义',
};

export function isTypographyPresetId(value: unknown): value is TypographyPresetId {
  return (
    value === 'default' ||
    value === 'comfortable' ||
    value === 'compact' ||
    value === 'custom'
  );
}

export function getTypographyPreset(id: TypographyPresetId): TypographyPreset | null {
  if (id === 'custom') return null;
  return TYPOGRAPHY_PRESETS.find((preset) => preset.id === id) ?? null;
}

export function matchesTypographyPreset(
  preset: TypographyPreset,
  metrics: TypographyMetrics,
): boolean {
  return (
    preset.defaultFontSize === metrics.defaultFontSize &&
    preset.editorLineHeight === metrics.editorLineHeight &&
    preset.paragraphSpacing === metrics.paragraphSpacing &&
    preset.bodyFontFamily === metrics.bodyFontFamily &&
    preset.codeFontFamily === metrics.codeFontFamily
  );
}

export function matchTypographyPresetIds(metrics: TypographyMetrics): TypographyPresetId {
  const matched = TYPOGRAPHY_PRESETS.find((preset) => matchesTypographyPreset(preset, metrics));
  return matched ? matched.id : 'custom';
}
