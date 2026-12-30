// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsDialog } from '../../src/components/dialogs/SettingsDialog';
import {
  APP_ISSUES_URL,
  APP_PRIVACY_URL,
  APP_RELEASES_URL,
  APP_REPOSITORY_URL,
  APP_VERSION,
} from '../../src/configs/appInfo';
import { pandocExportService } from '../../src/services/export-service/pandocExportService';
import { useSettingsStore } from '../../src/stores/settingsStore';
import { DEFAULT_SETTINGS } from '../../src/types/settings';

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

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
  vi.restoreAllMocks();
});

async function mountDialog(onClose: () => void) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  await act(async () => {
    root.render(createElement(SettingsDialog, { open: true, onClose }));
  });
  return container;
}

function setNativeInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('SettingsDialog', () => {
  it('renders groups and updates settings immediately', async () => {
    const container = await mountDialog(() => undefined);
    expect(container.textContent).toContain('外观');
    expect(container.textContent).toContain('编辑');
    expect(container.textContent).toContain('文件与保存');
    expect(container.textContent).toContain('外部工具');
    expect(container.textContent).toContain('快捷键');
    expect(container.textContent).toContain('关于');

    const themeSelect = container.querySelector('select') as HTMLSelectElement;
    await act(async () => {
      themeSelect.value = 'dark';
      themeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(useSettingsStore.getState().theme).toBe('dark');

    const fontSizeRange = container.querySelector('input[type="range"]') as HTMLInputElement;
    await act(async () => {
      setNativeInputValue(fontSizeRange, '20');
    });
    expect(useSettingsStore.getState().defaultFontSize).toBe(20);

    const navButtons = Array.from(container.querySelectorAll('.settings-nav button')) as HTMLButtonElement[];
    await act(async () => {
      navButtons[1].click();
    });
    const modeSelect = container.querySelector('.settings-pane select') as HTMLSelectElement;
    await act(async () => {
      modeSelect.value = 'source';
      modeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(useSettingsStore.getState().defaultMode).toBe('source');
  });

  it('toggles optional extension syntax switches with export compatibility guidance', async () => {
    const container = await mountDialog(() => undefined);
    const navButtons = Array.from(
      container.querySelectorAll('.settings-nav button'),
    ) as HTMLButtonElement[];
    await act(async () => {
      navButtons[1].click();
    });

    expect(container.textContent).toContain('扩展语法（Markdown 扩展）');
    expect(container.textContent).toContain('不再是纯 GFM');

    const highlightRow = Array.from(container.querySelectorAll('.settings-row')).find((row) =>
      row.textContent?.includes('高亮 ==text=='),
    );
    const highlightInput = highlightRow?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(highlightInput.checked).toBe(false);
    await act(async () => {
      highlightInput.click();
    });
    expect(useSettingsStore.getState().extensions.highlight).toBe(true);

    const definitionRow = Array.from(container.querySelectorAll('.settings-row')).find((row) =>
      row.textContent?.includes('定义列表'),
    );
    const definitionInput = definitionRow?.querySelector(
      'input[type="checkbox"]',
    ) as HTMLInputElement;
    await act(async () => {
      definitionInput.click();
    });
    expect(useSettingsStore.getState().extensions.definitionList).toBe(true);
  });

  it('closes on Escape', async () => {
    let closed = 0;
    await mountDialog(() => {
      closed += 1;
    });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(closed).toBe(1);
  });

  it('records, conflicts, resolves and resets shortcuts', async () => {
    let closed = 0;
    const container = await mountDialog(() => {
      closed += 1;
    });
    const navButtons = Array.from(container.querySelectorAll('.settings-nav button')) as HTMLButtonElement[];
    await act(async () => {
      navButtons.find((button) => button.textContent === '快捷键')?.click();
    });

    const findRow = () =>
      Array.from(container.querySelectorAll('.settings-shortcut-list li')).find((row) =>
        row.textContent?.includes('保存文档'),
      ) as HTMLElement | undefined;
    const findButton = (row: HTMLElement, label: string) =>
      Array.from(row.querySelectorAll('button')).find((button) => button.textContent === label) as
        | HTMLButtonElement
        | undefined;

    await act(async () => {
      findButton(findRow()!, '修改')?.click();
    });
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 's',
          code: 'KeyS',
          ctrlKey: true,
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(useSettingsStore.getState().keybindings['file.save']).toBe('Ctrl+Alt+S');

    // Escape cancels recording without closing the dialog.
    await act(async () => {
      findButton(findRow()!, '修改')?.click();
    });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(closed).toBe(0);
    expect(container.querySelector('.settings-conflict')).toBeNull();

    // Duplicate binding is detected and blocks until the user resolves it.
    await act(async () => {
      findButton(findRow()!, '修改')?.click();
    });
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'n',
          code: 'KeyN',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(useSettingsStore.getState().keybindings['file.save']).toBe('Ctrl+Alt+S');
    expect(container.querySelector('.settings-conflict')?.textContent).toContain('新建文档');

    const resolveButton = container.querySelector(
      '.settings-conflict-actions .primary-btn',
    ) as HTMLButtonElement;
    await act(async () => {
      resolveButton.click();
    });
    expect(useSettingsStore.getState().keybindings['file.save']).toBe('Ctrl+N');
    expect(useSettingsStore.getState().keybindings['file.new']).toBe('');

    const resetAllButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === '全部重置',
    ) as HTMLButtonElement;
    await act(async () => {
      resetAllButton.click();
    });
    expect(useSettingsStore.getState().keybindings).toEqual({});
  });

  it('applies typography presets and updates the live preview', async () => {
    const container = await mountDialog(() => undefined);
    const selects = Array.from(
      container.querySelectorAll('.settings-pane select'),
    ) as HTMLSelectElement[];
    const presetSelect = selects[1];
    expect(presetSelect.value).toBe('default');

    await act(async () => {
      presetSelect.value = 'comfortable';
      presetSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    let state = useSettingsStore.getState();
    expect(state.typographyPreset).toBe('comfortable');
    expect(state.defaultFontSize).toBe(17);
    expect(state.editorLineHeight).toBe(2);
    expect(state.paragraphSpacing).toBe(1.4);
    let page = container.querySelector('.settings-typography-preview-page') as HTMLElement;
    expect(page.style.fontSize).toBe('17px');
    expect(page.style.lineHeight).toBe('2');

    const ranges = Array.from(
      container.querySelectorAll('.settings-pane input[type="range"]'),
    ) as HTMLInputElement[];
    await act(async () => {
      setNativeInputValue(ranges[0], '19');
    });
    state = useSettingsStore.getState();
    expect(state.defaultFontSize).toBe(19);
    expect(state.typographyPreset).toBe('custom');
    expect(presetSelect.value).toBe('custom');
    page = container.querySelector('.settings-typography-preview-page') as HTMLElement;
    expect(page.style.fontSize).toBe('19px');

    const widthSelect = selects[2];
    expect(widthSelect.value).toBe('0');
    expect(page.style.width).toBe('100%');
    await act(async () => {
      widthSelect.value = '900';
      widthSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    page = container.querySelector('.settings-typography-preview-page') as HTMLElement;
    expect(useSettingsStore.getState().editorMaxWidth).toBe(900);
    expect(page.style.width).toBe('56%');
    expect(container.querySelector('.settings-preview-meta')?.textContent).toContain('900px');

    await act(async () => {
      widthSelect.value = '1600';
      widthSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    page = container.querySelector('.settings-typography-preview-page') as HTMLElement;
    expect(page.style.width).toBe('100%');
  });

  it('manages theme packs and previews the template from the appearance section', async () => {
    const pack = {
      id: 'ocean',
      name: 'Ocean',
      version: '1.0.0',
      base: 'both' as const,
      variables: {
        light: { '--accent-color': '#0ea5e9' },
        dark: { '--accent-color': '#38bdf8' },
      },
    };
    useSettingsStore.setState({
      ...DEFAULT_SETTINGS,
      customThemes: [pack],
      activeThemeId: 'ocean',
    });
    const container = await mountDialog(() => undefined);
    expect(container.textContent).toContain('Ocean');
    expect(container.querySelector('.settings-theme-pack-list li.active')).not.toBeNull();
    expect(container.querySelector('.settings-theme-guide')?.textContent).toContain('--selection-bg');

    const actionButton = (label: string) =>
      Array.from(container.querySelectorAll('.settings-theme-pack-actions button')).find(
        (button) => button.textContent === label,
      ) as HTMLButtonElement | undefined;

    await act(async () => {
      actionButton('停用')?.click();
    });
    expect(useSettingsStore.getState().activeThemeId).toBeNull();
    expect(actionButton('启用')).toBeTruthy();

    await act(async () => {
      actionButton('启用')?.click();
    });
    expect(useSettingsStore.getState().activeThemeId).toBe('ocean');

    const templateButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === '查看模板',
    ) as HTMLButtonElement;
    await act(async () => {
      templateButton.click();
    });
    expect(container.querySelector('.settings-template-preview')?.textContent).toContain(
      '"variables"',
    );

    const collapseButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === '收起模板',
    ) as HTMLButtonElement;
    await act(async () => {
      collapseButton.click();
    });
    expect(container.querySelector('.settings-template-preview')).toBeNull();
  });

  it('configures local history retention settings', async () => {
    const container = await mountDialog(() => undefined);
    const navButtons = Array.from(container.querySelectorAll('.settings-nav button')) as HTMLButtonElement[];
    await act(async () => {
      navButtons[2].click();
    });

    const checkboxes = Array.from(
      container.querySelectorAll('.settings-pane input[type="checkbox"]'),
    ) as HTMLInputElement[];
    expect(checkboxes).toHaveLength(2);
    await act(async () => {
      checkboxes[1].click();
    });
    expect(useSettingsStore.getState().historyEnabled).toBe(false);

    const ranges = Array.from(
      container.querySelectorAll('.settings-pane input[type="range"]'),
    ) as HTMLInputElement[];
    expect(ranges[1].disabled).toBe(true);
    expect(ranges[2].disabled).toBe(true);

    await act(async () => {
      checkboxes[1].click();
    });
    expect(useSettingsStore.getState().historyEnabled).toBe(true);

    await act(async () => {
      setNativeInputValue(ranges[1], '50');
    });
    expect(useSettingsStore.getState().historyMaxSnapshots).toBe(50);

    await act(async () => {
      setNativeInputValue(ranges[2], '7');
    });
    expect(useSettingsStore.getState().historyMaxDays).toBe(7);
  });

  it('configures typography check switches in the editor section', async () => {
    const container = await mountDialog(() => undefined);
    const navButtons = Array.from(
      container.querySelectorAll('.settings-nav button'),
    ) as HTMLButtonElement[];
    await act(async () => {
      navButtons[1].click();
    });

    const rows = Array.from(container.querySelectorAll('.settings-row')) as HTMLElement[];
    const inputFor = (text: string) => {
      const row = rows.find((item) => item.textContent?.includes(text));
      return row?.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
    };

    const enabledInput = inputFor('启用排版体检');
    const spacingInput = inputFor('中英文/数字间缺少空格');
    const codeInput = inputFor('检查代码块与行内代码');
    expect(enabledInput).not.toBeNull();
    expect(spacingInput).not.toBeNull();
    expect(codeInput).not.toBeNull();
    expect(enabledInput?.checked).toBe(true);
    expect(spacingInput?.checked).toBe(true);
    expect(codeInput?.checked).toBe(false);

    await act(async () => {
      enabledInput?.click();
      spacingInput?.click();
      codeInput?.click();
    });
    const state = useSettingsStore.getState();
    expect(state.typographyEnabled).toBe(false);
    expect(state.typographyRules['cjk-latin-spacing']).toBe(false);
    expect(state.typographyCheckCodeBlocks).toBe(true);
    expect(state.typographyRules['halfwidth-punctuation']).toBe(true);
  });

  it('configures punctuation input assist switches in the editor section', async () => {
    const container = await mountDialog(() => undefined);
    const navButtons = Array.from(
      container.querySelectorAll('.settings-nav button'),
    ) as HTMLButtonElement[];
    await act(async () => {
      navButtons[1].click();
    });

    const rows = Array.from(container.querySelectorAll('.settings-row')) as HTMLElement[];
    const inputFor = (text: string) => {
      const row = rows.find((item) => item.textContent?.includes(text));
      return row?.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
    };

    const autoPairInput = inputFor('自动配对中文标点');
    const wrapInput = inputFor('选中文本时包裹配对');
    expect(autoPairInput).not.toBeNull();
    expect(wrapInput).not.toBeNull();
    expect(autoPairInput?.checked).toBe(true);
    expect(wrapInput?.checked).toBe(true);

    await act(async () => {
      autoPairInput?.click();
      wrapInput?.click();
    });
    const state = useSettingsStore.getState();
    expect(state.autoPairPunctuation).toBe(false);
    expect(state.wrapSelectionWithPair).toBe(false);
  });

  it('configures paragraph focus enhancement switches in the editor section', async () => {
    const container = await mountDialog(() => undefined);
    const navButtons = Array.from(
      container.querySelectorAll('.settings-nav button'),
    ) as HTMLButtonElement[];
    await act(async () => {
      navButtons[1].click();
    });

    const rows = Array.from(container.querySelectorAll('.settings-row')) as HTMLElement[];
    const rowFor = (text: string) => rows.find((item) => item.textContent?.includes(text));
    const modeSelect = rowFor('段落聚焦模式')?.querySelector('select') as HTMLSelectElement | null;
    const dimSelect = rowFor('其余段落暗化程度')?.querySelector('select') as HTMLSelectElement | null;
    const sentenceInput = rowFor('高亮当前句')?.querySelector(
      'input[type="checkbox"]',
    ) as HTMLInputElement | null;

    expect(modeSelect).not.toBeNull();
    expect(dimSelect).not.toBeNull();
    expect(sentenceInput).not.toBeNull();
    expect(modeSelect?.value).toBe('off');
    expect(dimSelect?.disabled).toBe(true);
    expect(sentenceInput?.disabled).toBe(true);

    await act(async () => {
      if (modeSelect) {
        modeSelect.value = 'dim';
        modeSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    expect(useSettingsStore.getState().paragraphFocusMode).toBe('dim');

    await act(async () => {
      if (dimSelect) {
        dimSelect.value = 'high';
        dimSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    expect(useSettingsStore.getState().paragraphFocusDimLevel).toBe('high');

    await act(async () => {
      sentenceInput?.click();
    });
    expect(useSettingsStore.getState().sentenceFocusHighlight).toBe(true);

    const updatedDimSelect = Array.from(container.querySelectorAll('.settings-row'))
      .find((item) => item.textContent?.includes('其余段落暗化程度'))
      ?.querySelector('select') as HTMLSelectElement | null;
    expect(updatedDimSelect?.disabled).toBe(false);
  });

  it('configures the optional pandoc path and reports detection status', async () => {
    const missingDetection = {
      available: false,
      path: null,
      version: null,
      supported: false,
      source: null,
      error: '未检测到 Pandoc，请安装 Pandoc 或在设置中配置可执行文件路径',
    };
    const detectSpy = vi
      .spyOn(pandocExportService, 'detectPandoc')
      .mockResolvedValue(missingDetection);
    const container = await mountDialog(() => undefined);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const navButtons = Array.from(
      container.querySelectorAll('.settings-nav button'),
    ) as HTMLButtonElement[];
    await act(async () => {
      navButtons.find((button) => button.textContent === '外部工具')?.click();
    });
    expect(container.textContent).toContain('未检测到 Pandoc');
    expect(container.textContent).toContain('Pandoc（可选外部工具）');

    const input = container.querySelector(
      'input[aria-label="Pandoc 可执行文件路径"]',
    ) as HTMLInputElement;
    expect(input.value).toBe('');
    await act(async () => {
      setNativeInputValue(input, 'pandoc.exe');
    });
    await act(async () => {
      const saveButton = Array.from(container.querySelectorAll('button')).find(
        (button) => button.textContent === '保存并检测',
      ) as HTMLButtonElement;
      saveButton.click();
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('完整路径');
    expect(useSettingsStore.getState().pandocPath).toBe('');

    detectSpy.mockResolvedValue({
      available: true,
      path: 'C:\\Tools\\pandoc.exe',
      version: '3.1.2',
      supported: true,
      source: 'custom',
      error: null,
    });
    await act(async () => {
      setNativeInputValue(input, '  C:\\Tools\\pandoc.exe  ');
    });
    await act(async () => {
      const saveButton = Array.from(container.querySelectorAll('button')).find(
        (button) => button.textContent === '保存并检测',
      ) as HTMLButtonElement;
      saveButton.click();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(useSettingsStore.getState().pandocPath).toBe('C:\\Tools\\pandoc.exe');
    expect(container.textContent).toContain('Pandoc 3.1.2 已就绪');

    await act(async () => {
      const clearButton = Array.from(container.querySelectorAll('button')).find(
        (button) => button.textContent === '清除路径',
      ) as HTMLButtonElement;
      clearButton.click();
    });
    expect(useSettingsStore.getState().pandocPath).toBe('');
  });

  it('shows real version, license and manual external links on the about page', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const container = await mountDialog(() => undefined);
    const navButtons = Array.from(
      container.querySelectorAll('.settings-nav button'),
    ) as HTMLButtonElement[];
    await act(async () => {
      navButtons[5].click();
    });

    expect(container.textContent).toContain(`Markdown Studio v${APP_VERSION}`);
    expect(container.textContent).toContain('许可证：Apache License 2.0');
    expect(container.textContent).toContain('应用不会在后台检查更新或上传数据');

    const buttonByText = (text: string) =>
      Array.from(container.querySelectorAll('button')).find(
        (button) => button.textContent === text,
      ) as HTMLButtonElement | undefined;

    const expectations: Array<[string, string]> = [
      ['打开项目仓库', APP_REPOSITORY_URL],
      ['隐私声明', APP_PRIVACY_URL],
      ['检查更新（Releases）', APP_RELEASES_URL],
      ['问题反馈', APP_ISSUES_URL],
    ];
    for (const [label, url] of expectations) {
      const button = buttonByText(label);
      expect(button).toBeTruthy();
      await act(async () => {
        button?.click();
      });
      expect(openSpy).toHaveBeenCalledWith(url, '_blank', 'noopener,noreferrer');
    }
  });
});
