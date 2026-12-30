// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SettingsDialog } from '../../src/components/dialogs/SettingsDialog';
import { StatusBar } from '../../src/components/status-bar/StatusBar';
import { FindReplaceBar } from '../../src/components/search/FindReplaceBar';
import { useSettingsStore } from '../../src/stores/settingsStore';
import { DEFAULT_SETTINGS } from '../../src/types/settings';
import type { DocumentStats } from '../../src/core/markdown/outline';
import { getUntitledFileName, getWelcomeMarkdown } from '../../src/stores/documentStore';
import { getTypographyRuleLabel, getTypographySeverityLabel } from '../../src/core/markdown/typography';
import { getDocumentHealthKindLabel, getDocumentHealthSeverityLabel } from '../../src/features/health/documentHealth';
import { getPandocFormatInfo, getPandocFormats } from '../../src/core/markdown/pandocExport';
import { translate } from '../../src/i18n';

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

const stats: DocumentStats = {
  words: 12,
  characters: 34,
  charactersNoSpaces: 28,
  lines: 3,
  paragraphs: 2,
  readingMinutes: 1,
  cjkCharacters: 4,
  latinWords: 8,
};

beforeEach(() => {
  useSettingsStore.setState({
    ...DEFAULT_SETTINGS,
    hydrated: false,
    resolvedTheme: 'light',
  });
});

afterEach(async () => {
  await act(async () => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  for (const container of mountedContainers.splice(0)) container.remove();
});

async function mount(element: ReturnType<typeof createElement>) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  await act(async () => {
    root.render(element);
  });
  return container;
}

describe('language switching', () => {
  it('switches settings dialog and status bar copy between Chinese and English without resetting settings', async () => {
    useSettingsStore.setState({ theme: 'dark' });
    const container = await mount(createElement(SettingsDialog, { open: true, onClose: () => undefined }));

    expect(container.textContent).toContain('外观');
    expect(container.textContent).toContain('界面语言');
    const languageSelect = Array.from(container.querySelectorAll('select')).find((select) =>
      Array.from(select.options).some((option) => option.value === 'en-US'),
    ) as HTMLSelectElement;
    expect(languageSelect).toBeTruthy();
    expect(languageSelect.value).toBe('zh-CN');

    await act(async () => {
      languageSelect.value = 'en-US';
      languageSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(useSettingsStore.getState().language).toBe('en-US');
    expect(useSettingsStore.getState().theme).toBe('dark');
    expect(container.textContent).toContain('Appearance');
    expect(container.textContent).toContain('Language');
    expect(container.querySelector('.settings-nav')?.textContent).toContain('Shortcuts');

    const statusContainer = await mount(
      createElement(StatusBar, {
        filePath: null,
        fileName: 'guide.md',
        dirty: false,
        mode: 'wysiwyg',
        theme: 'system',
        revision: 1,
        stats,
      }),
    );
    expect(statusContainer.textContent).toContain('Words 12');
    expect(statusContainer.textContent).toContain('Saved');
    expect(statusContainer.textContent).not.toContain('字数');

    await act(async () => {
      useSettingsStore.getState().setLanguage('zh-CN');
    });
    expect(statusContainer.textContent).toContain('字数 12');
    expect(statusContainer.textContent).toContain('已保存');
  });

  it('translates the find and replace bar', async () => {
    const props = {
      open: true,
      query: '',
      replacement: '',
      caseSensitive: false,
      wholeWord: false,
      matchCount: 0,
      activeMatchIndex: 0,
      onQueryChange: () => undefined,
      onReplacementChange: () => undefined,
      onToggleCaseSensitive: () => undefined,
      onToggleWholeWord: () => undefined,
      onNext: () => undefined,
      onPrev: () => undefined,
      onReplaceOne: () => undefined,
      onReplaceAll: () => undefined,
      onClose: () => undefined,
    };
    const container = await mount(createElement(FindReplaceBar, props));
    expect(container.querySelector('input')?.getAttribute('placeholder')).toBe('查找...');

    useSettingsStore.setState({ language: 'en-US' });
    const enContainer = await mount(createElement(FindReplaceBar, props));
    expect(enContainer.querySelector('input')?.getAttribute('placeholder')).toBe('Find...');
    expect(enContainer.textContent).toContain('Replace');
  });

  it('localizes sidebar labels, default document names and data-driven labels in English', () => {
    expect(translate('en-US', 'sidebar.modeName')).toBe('Name');
    expect(translate('en-US', 'sidebar.modeContent')).toBe('Content');
    expect(translate('en-US', 'sidebar.modeImages')).toBe('Images');
    expect(translate('en-US', 'outline.title')).not.toMatch(/[\u4e00-\u9fa5]/);

    expect(getUntitledFileName('zh-CN')).toBe('未命名.md');
    expect(getUntitledFileName('en-US')).toBe('Untitled.md');
    expect(getWelcomeMarkdown('zh-CN')).toContain('欢迎使用 Markdown Studio');
    expect(getWelcomeMarkdown('en-US')).toContain('Welcome to Markdown Studio');
    expect(getWelcomeMarkdown('en-US')).not.toMatch(/[\u4e00-\u9fa5]/);

    expect(getTypographyRuleLabel('cjk-latin-spacing', 'en-US')).not.toMatch(/[\u4e00-\u9fa5]/);
    expect(getTypographySeverityLabel('warning', 'en-US')).toBe('Warning');
    expect(getDocumentHealthKindLabel('broken-link', 'en-US')).toBe('Broken link');
    expect(getDocumentHealthSeverityLabel('error', 'en-US')).toBe('Error');
    expect(getPandocFormats('en-US').every((format) => !/[\u4e00-\u9fa5]/.test(format.label))).toBe(true);
    expect(getPandocFormatInfo('docx', 'en-US').filterName).not.toMatch(/[\u4e00-\u9fa5]/);
  });
});
