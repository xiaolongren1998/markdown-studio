// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExportDialog } from '../../src/components/dialogs/ExportDialog';
import { useSettingsStore } from '../../src/stores/settingsStore';
import { DEFAULT_SETTINGS } from '../../src/types/settings';
import type { ExportPreset } from '../../src/core/markdown/exportPresets';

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
});

interface DialogHandlers {
  onExportHtml: ReturnType<typeof vi.fn>;
  onExportPdf: ReturnType<typeof vi.fn>;
  onClose: ReturnType<typeof vi.fn>;
}

async function mountDialog(handlers?: Partial<DialogHandlers>): Promise<{
  container: HTMLElement;
  handlers: DialogHandlers;
}> {
  const resolved: DialogHandlers = {
    onExportHtml: handlers?.onExportHtml ?? vi.fn().mockResolvedValue(undefined),
    onExportPdf: handlers?.onExportPdf ?? vi.fn().mockResolvedValue(undefined),
    onClose: handlers?.onClose ?? vi.fn(),
  };
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  await act(async () => {
    root.render(
      createElement(ExportDialog, {
        open: true,
        defaultTitle: '测试文档',
        onExportHtml: resolved.onExportHtml,
        onExportPdf: resolved.onExportPdf,
        onClose: resolved.onClose,
      }),
    );
  });
  return { container, handlers: resolved };
}

function setNativeInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function findButton(container: HTMLElement, text: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll('button')).find(
    (entry) => entry.textContent?.trim() === text,
  );
  if (!button) throw new Error(`button not found: ${text}`);
  return button;
}

function findSelectByLabel(container: HTMLElement, label: string): HTMLSelectElement {
  const row = Array.from(container.querySelectorAll('label.form-row')).find(
    (entry) => entry.querySelector('span')?.textContent === label,
  );
  if (!row) throw new Error(`select row not found: ${label}`);
  return row.querySelector('select') as HTMLSelectElement;
}

async function clickButton(container: HTMLElement, text: string): Promise<void> {
  const button = findButton(container, text);
  await act(async () => {
    button.click();
  });
}

async function selectValue(select: HTMLSelectElement, value: string): Promise<void> {
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

async function setName(container: HTMLElement, value: string): Promise<void> {
  const input = container.querySelector('input[aria-label="预设名称"]') as HTMLInputElement;
  await act(async () => {
    setNativeInputValue(input, value);
  });
}

function presetSelect(container: HTMLElement): HTMLSelectElement {
  return container.querySelector('select[aria-label="导出预设"]') as HTMLSelectElement;
}

function checkboxByLabel(container: HTMLElement, label: string): HTMLInputElement {
  const row = Array.from(container.querySelectorAll('label.form-check')).find(
    (entry) => entry.textContent?.includes(label),
  );
  if (!row) throw new Error(`checkbox row not found: ${label}`);
  return row.querySelector('input[type="checkbox"]') as HTMLInputElement;
}

async function toggleCheckbox(input: HTMLInputElement): Promise<void> {
  await act(async () => {
    input.click();
  });
}

function makePreset(
  id: string,
  name: string,
  overrides: Partial<ExportPreset['options']> = {},
): ExportPreset {
  return {
    id,
    name,
    version: 1,
    options: {
      format: 'html',
      theme: 'light',
      pageSize: 'A4',
      marginMm: 18,
      includeFrontMatter: true,
      showPageHeader: true,
      ...overrides,
    },
  };
}

describe('ExportDialog export presets', () => {
  it('keeps default export behavior when no preset is selected', async () => {
    const { container, handlers } = await mountDialog();
    await clickButton(container, '导出 HTML');
    expect(handlers.onExportHtml).toHaveBeenCalledWith({
      title: '测试文档',
      theme: 'light',
      includeFrontMatter: true,
    });
    expect(handlers.onClose).toHaveBeenCalledTimes(1);

    const pdf = await mountDialog();
    await selectValue(findSelectByLabel(pdf.container, '导出格式'), 'pdf');
    await selectValue(findSelectByLabel(pdf.container, '纸张大小'), 'Letter');
    await selectValue(findSelectByLabel(pdf.container, '页边距'), '25');
    await toggleCheckbox(checkboxByLabel(pdf.container, '显示页眉'));
    await toggleCheckbox(checkboxByLabel(pdf.container, 'Front Matter'));
    await clickButton(pdf.container, '导出 PDF');
    expect(pdf.handlers.onExportPdf).toHaveBeenCalledWith({
      title: '测试文档',
      pageSize: 'Letter',
      marginMm: 25,
      includeFrontMatter: false,
      showPageHeader: false,
    });
  });

  it('saves a named preset and restores all options when selected', async () => {
    const { container } = await mountDialog();
    await selectValue(findSelectByLabel(container, '导出主题'), 'paper');
    await toggleCheckbox(checkboxByLabel(container, 'Front Matter'));
    await setName(container, '博客 HTML 浅色');
    await clickButton(container, '保存为预设');

    const saved = useSettingsStore.getState().exportPresets;
    expect(saved).toHaveLength(1);
    expect(saved[0].name).toBe('博客 HTML 浅色');
    expect(saved[0].options).toMatchObject({
      format: 'html',
      theme: 'paper',
      includeFrontMatter: false,
    });
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      '已保存预设「博客 HTML 浅色」',
    );
    expect(presetSelect(container).value).toBe(saved[0].id);

    await selectValue(findSelectByLabel(container, '导出主题'), 'dark');
    expect(container.textContent).toContain('仅本次导出临时生效');

    await selectValue(presetSelect(container), saved[0].id);
    expect(findSelectByLabel(container, '导出主题').value).toBe('paper');
    expect(checkboxByLabel(container, 'Front Matter').checked).toBe(false);
    expect(container.textContent).not.toContain('仅本次导出临时生效');
  });

  it('blocks invalid names and asks for overwrite confirmation on duplicates', async () => {
    const { container } = await mountDialog();
    await selectValue(findSelectByLabel(container, '导出主题'), 'dark');
    await setName(container, '重复预设');
    await clickButton(container, '保存为预设');

    await setName(container, '   ');
    await clickButton(container, '保存修改');
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('预设名称不能为空');
    expect(useSettingsStore.getState().exportPresets[0].name).toBe('重复预设');

    await setName(container, 'x'.repeat(41));
    await clickButton(container, '保存修改');
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      '预设名称不能超过 40 个字符',
    );

    await selectValue(presetSelect(container), '');
    await setName(container, '重复预设');
    await selectValue(findSelectByLabel(container, '导出主题'), 'paper');
    await clickButton(container, '保存为预设');
    expect(container.textContent).toContain('已存在同名预设「重复预设」');
    expect(useSettingsStore.getState().exportPresets).toHaveLength(1);
    expect(useSettingsStore.getState().exportPresets[0].options.theme).toBe('dark');

    await clickButton(container, '确认覆盖');
    expect(useSettingsStore.getState().exportPresets).toHaveLength(1);
    expect(useSettingsStore.getState().exportPresets[0].options.theme).toBe('paper');
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      '已覆盖预设「重复预设」',
    );
  });

  it('saves modifications, renames, deletes with confirmation and restores defaults', async () => {
    const { container } = await mountDialog();
    await setName(container, '旧名称');
    await clickButton(container, '保存为预设');

    await setName(container, '旧名称');
    await clickButton(container, '保存修改');
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      '当前预设没有未保存的修改',
    );

    await selectValue(findSelectByLabel(container, '导出主题'), 'dark');
    await clickButton(container, '保存修改');
    expect(useSettingsStore.getState().exportPresets[0].options.theme).toBe('dark');

    await setName(container, '新名称');
    await clickButton(container, '保存修改');
    expect(useSettingsStore.getState().exportPresets[0].name).toBe('新名称');
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      '已重命名并保存预设「新名称」',
    );

    await clickButton(container, '删除');
    expect(container.textContent).toContain('确认删除预设「新名称」');
    expect(useSettingsStore.getState().exportPresets).toHaveLength(1);
    await clickButton(container, '取消');
    expect(container.textContent).not.toContain('确认删除预设');

    await clickButton(container, '删除');
    await clickButton(container, '确认删除');
    expect(useSettingsStore.getState().exportPresets).toEqual([]);
    expect(presetSelect(container).value).toBe('');
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      '已删除预设「新名称」',
    );

    await clickButton(container, '恢复默认');
    expect(findSelectByLabel(container, '导出格式').value).toBe('html');
    expect(findSelectByLabel(container, '导出主题').value).toBe('light');
    expect(checkboxByLabel(container, 'Front Matter').checked).toBe(true);
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      '已恢复默认导出配置',
    );
  });

  it('exports with the options loaded from the selected preset', async () => {
    useSettingsStore.setState((state) => ({
      ...state,
      exportPresets: [
        makePreset('pdf-formal', 'A4 正式 PDF', {
          format: 'pdf',
          pageSize: 'Letter',
          marginMm: 25,
          includeFrontMatter: false,
          showPageHeader: false,
        }),
        makePreset('blog-html', '博客 HTML 深色', {
          format: 'html',
          theme: 'paper',
          includeFrontMatter: false,
        }),
      ],
    }));
    const { container, handlers } = await mountDialog();

    await selectValue(presetSelect(container), 'pdf-formal');
    expect(findSelectByLabel(container, '导出格式').value).toBe('pdf');
    expect(findSelectByLabel(container, '纸张大小').value).toBe('Letter');
    expect(findSelectByLabel(container, '页边距').value).toBe('25');
    expect(checkboxByLabel(container, '显示页眉').checked).toBe(false);
    await clickButton(container, '导出 PDF');
    expect(handlers.onExportPdf).toHaveBeenCalledWith({
      title: '测试文档',
      pageSize: 'Letter',
      marginMm: 25,
      includeFrontMatter: false,
      showPageHeader: false,
    });

    const second = await mountDialog();
    await selectValue(presetSelect(second.container), 'blog-html');
    expect(findSelectByLabel(second.container, '导出格式').value).toBe('html');
    expect(findSelectByLabel(second.container, '导出主题').value).toBe('paper');
    expect(checkboxByLabel(second.container, 'Front Matter').checked).toBe(false);
    await clickButton(second.container, '导出 HTML');
    expect(second.handlers.onExportHtml).toHaveBeenCalledWith({
      title: '测试文档',
      theme: 'paper',
      includeFrontMatter: false,
    });
  });

  it('remounts with persisted presets available after restart', async () => {
    const first = await mountDialog();
    await selectValue(findSelectByLabel(first.container, '导出格式'), 'pdf');
    await selectValue(findSelectByLabel(first.container, '页边距'), '12');
    await setName(first.container, '窄边距 PDF');
    await clickButton(first.container, '保存为预设');
    const persisted = useSettingsStore.getState().exportPresets;

    await act(async () => {
      for (const root of mountedRoots.splice(0)) root.unmount();
    });
    for (const container of mountedContainers.splice(0)) container.remove();

    const second = await mountDialog();
    const options = Array.from(presetSelect(second.container).options).map(
      (option) => option.textContent,
    );
    expect(options).toContain('窄边距 PDF');
    await selectValue(presetSelect(second.container), persisted[0].id);
    expect(findSelectByLabel(second.container, '导出格式').value).toBe('pdf');
    expect(findSelectByLabel(second.container, '页边距').value).toBe('12');
  });
});
