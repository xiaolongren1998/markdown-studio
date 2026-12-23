import { describe, expect, it } from 'vitest';
import {
  crepeBlockEditLocale,
  crepeCodeMirrorLocale,
  crepeImageBlockLocale,
  crepeLinkTooltipLocale,
  crepePlaceholderLocale,
  crepeToolbarLocale,
} from '../../src/features/editor/crepeLocale';

const hasLatinWord = (text: string) => /[A-Za-z]/.test(text);

describe('Crepe 中文文案配置', () => {
  it('块插入菜单的分组与条目均为中文', () => {
    const groups = [
      crepeBlockEditLocale.textGroup,
      crepeBlockEditLocale.listGroup,
      crepeBlockEditLocale.advancedGroup,
    ];
    expect(groups).toHaveLength(3);

    for (const group of groups) {
      expect(group?.label).toBeTruthy();
      expect(hasLatinWord(group?.label ?? '')).toBe(false);

      for (const [key, item] of Object.entries(group ?? {})) {
        if (key === 'label') continue;
        const label = (item as { label?: string } | undefined)?.label;
        expect(label).toBeTruthy();
        expect(hasLatinWord(label ?? '')).toBe(false);
      }
    }
  });

  it('占位提示、工具栏、图片块、代码块与链接输入框均为中文', () => {
    expect(hasLatinWord(crepePlaceholderLocale.text ?? '')).toBe(false);

    for (const value of Object.values(crepeToolbarLocale)) {
      if (typeof value === 'string') expect(hasLatinWord(value)).toBe(false);
    }

    for (const value of Object.values(crepeImageBlockLocale)) {
      if (typeof value === 'string') expect(hasLatinWord(value)).toBe(false);
    }

    for (const value of Object.values(crepeCodeMirrorLocale)) {
      if (typeof value === 'string') expect(hasLatinWord(value)).toBe(false);
    }
    expect(crepeCodeMirrorLocale.previewToggleText?.(true)).toBe('编辑');
    expect(crepeCodeMirrorLocale.previewToggleText?.(false)).toBe('隐藏');

    expect(hasLatinWord(crepeLinkTooltipLocale.inputPlaceholder ?? '')).toBe(false);
  });
});
