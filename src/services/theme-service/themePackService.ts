import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { parseThemePack, serializeThemePackTemplate } from '../../features/theme/themePack';
import type { ThemePack } from '../../types/settings';

const THEME_PACK_JSON_FILTERS = [
  {
    name: 'Markdown Studio 主题包',
    extensions: ['json'],
  },
];

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export const themePackService = {
  async pickAndParseThemePack(existingIds: string[]): Promise<ThemePack | null> {
    if (!isTauriRuntime()) {
      throw new Error('仅在桌面应用中支持导入主题包文件');
    }
    const selected = await open({
      multiple: false,
      directory: false,
      filters: THEME_PACK_JSON_FILTERS,
    });
    if (!selected || Array.isArray(selected)) return null;
    const raw = await invoke<string>('read_settings_file', { path: selected });
    return parseThemePack(raw, existingIds);
  },

  async exportTemplate(): Promise<string | null> {
    if (!isTauriRuntime()) {
      throw new Error('仅在桌面应用中支持导出主题包模板');
    }
    const targetPath = await save({
      defaultPath: 'markdown-studio-theme-template.json',
      filters: THEME_PACK_JSON_FILTERS,
    });
    if (!targetPath) return null;
    await invoke<void>('write_settings_file', {
      path: targetPath,
      content: serializeThemePackTemplate(),
    });
    return targetPath;
  },
};
