// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandPalette } from '../../src/components/quick-pick/CommandPalette';
import {
  buildCommandPaletteCommands,
  type CommandPaletteCommand,
  type CommandPaletteContext,
} from '../../src/features/commandPalette/commandPalette';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(async () => {
  await act(async () => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  for (const container of mountedContainers.splice(0)) container.remove();
});

async function mountWithCommands(commands: CommandPaletteCommand[]) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  const onExecute = vi.fn();
  const onClose = vi.fn();
  await act(async () => {
    root.render(
      createElement(CommandPalette, {
        commands,
        onExecute,
        onClose,
      }),
    );
  });
  const input = container.querySelector('input.quick-pick-input') as HTMLInputElement;
  const getOptions = () =>
    Array.from(container.querySelectorAll('[role="option"]')) as HTMLElement[];
  const getOptionLabel = (option: HTMLElement) =>
    option.querySelector('.quick-pick-item-label')?.textContent ?? '';
  return { container, input, onExecute, onClose, getOptions, getOptionLabel, commands };
}

async function mountPalette(
  contextOverrides: Partial<CommandPaletteContext> = {},
  keybindings: Record<string, string> = {},
) {
  const commands = buildCommandPaletteCommands({
    keybindings,
    context: {
      hasActiveDocument: true,
      hasFilePath: true,
      findOpen: false,
      ...contextOverrides,
    },
  });
  return mountWithCommands(commands);
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function dispatchKeydown(target: HTMLElement, key: string) {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }),
  );
}

function dispatchMouse(target: HTMLElement, type: string) {
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
}

describe('CommandPalette panel', () => {
  it('renders grouped commands with category headers, shortcut hints and context-disabled entries', async () => {
    const { container, input, getOptions, getOptionLabel } = await mountPalette();

    expect(document.activeElement).toBe(input);
    const groups = Array.from(container.querySelectorAll('.quick-pick-group')).map(
      (group) => group.textContent,
    );
    expect(groups).toEqual(['文件', '编辑', '视图', '应用']);

    const options = getOptions();
    expect(options.length).toBeGreaterThan(10);
    expect(getOptionLabel(options[0])).toBe('新建文档');
    expect(options[0].querySelector('.quick-pick-shortcut')?.textContent).toBe('Ctrl+N');

    const paletteOption = options.find(
      (option) => getOptionLabel(option) === '命令面板',
    ) as HTMLElement;
    expect(paletteOption.querySelector('.quick-pick-shortcut')?.textContent).toBe('Ctrl+Shift+P');

    const disabled = options.find(
      (option) => getOptionLabel(option) === '查找下一个',
    ) as HTMLElement;
    expect(disabled.getAttribute('aria-disabled')).toBe('true');
    expect(disabled.className).toContain('disabled');
    expect(disabled.querySelector('.quick-pick-badge-disabled')?.textContent).toBe(
      '需先打开查找栏',
    );
  });

  it('filters by Chinese title, keyword and category and executes the active command on Enter', async () => {
    const { container, input, onExecute, getOptions, getOptionLabel, commands } =
      await mountPalette();

    await act(async () => {
      setInputValue(input, '设置');
    });
    let options = getOptions();
    expect(options).toHaveLength(1);
    expect(getOptionLabel(options[0])).toBe('打开设置');
    expect(options[0].querySelector('.quick-pick-item-label mark')?.textContent).toBe('设置');

    await act(async () => {
      dispatchKeydown(input, 'Enter');
    });
    expect(onExecute).toHaveBeenCalledWith('app.settings');

    await act(async () => {
      setInputValue(input, 'save');
    });
    options = getOptions();
    expect(getOptionLabel(options[0])).toBe('保存文档');
    expect(options[0].textContent).toContain('文件');
    expect(options[0].querySelector('.quick-pick-shortcut')?.textContent).toBe('Ctrl+S');

    await act(async () => {
      setInputValue(input, '视图');
    });
    options = getOptions();
    expect(options).toHaveLength(
      commands.filter((command) => command.category === 'view' && command.enabled).length,
    );
    expect(options.every((option) => option.textContent?.includes('视图'))).toBe(true);
    expect(container.querySelectorAll('.quick-pick-group')).toHaveLength(0);

    await act(async () => {
      setInputValue(input, '不存在的命令zzz');
    });
    expect(getOptions()).toHaveLength(0);
    expect(container.querySelector('.quick-pick-empty')?.textContent).toBe(
      '没有匹配“不存在的命令zzz”的命令',
    );
  });

  it('skips disabled entries during keyboard and mouse selection', async () => {
    const closedFind = await mountPalette({ findOpen: false });
    await act(async () => {
      setInputValue(closedFind.input, '查找');
    });
    let options = closedFind.getOptions();
    expect(options.map(closedFind.getOptionLabel)).toEqual([
      '查找与替换',
      '查找下一个',
      '查找上一个',
    ]);
    expect(options[0].getAttribute('aria-selected')).toBe('true');

    await act(async () => {
      dispatchKeydown(closedFind.input, 'ArrowDown');
      dispatchMouse(options[1], 'mouseover');
      dispatchMouse(options[1], 'click');
    });
    expect(closedFind.getOptions()[0].getAttribute('aria-selected')).toBe('true');
    expect(closedFind.onExecute).not.toHaveBeenCalled();

    await act(async () => {
      dispatchKeydown(closedFind.input, 'Enter');
    });
    expect(closedFind.onExecute).toHaveBeenCalledWith('edit.find');

    const openFind = await mountPalette({ findOpen: true });
    await act(async () => {
      setInputValue(openFind.input, '查找');
    });
    await act(async () => {
      dispatchKeydown(openFind.input, 'ArrowDown');
    });
    expect(openFind.getOptions()[1].getAttribute('aria-selected')).toBe('true');
    await act(async () => {
      dispatchKeydown(openFind.input, 'Enter');
    });
    expect(openFind.onExecute).toHaveBeenCalledWith('edit.findNext');
  });

  it('supports mouse click selection, Escape and backdrop close', async () => {
    const { container, input, onExecute, onClose, getOptions, getOptionLabel } =
      await mountPalette();

    const options = getOptions();
    const saveIndex = options.findIndex((option) => getOptionLabel(option) === '保存文档');
    expect(saveIndex).toBeGreaterThanOrEqual(0);
    await act(async () => {
      dispatchMouse(options[saveIndex], 'mouseover');
    });
    expect(getOptions()[saveIndex].getAttribute('aria-selected')).toBe('true');

    await act(async () => {
      dispatchMouse(options[saveIndex], 'mousedown');
      dispatchMouse(options[saveIndex], 'click');
    });
    expect(onExecute).toHaveBeenCalledTimes(1);
    expect(onExecute.mock.calls[0][0]).toBe('file.save');
    expect(getOptionLabel(options[saveIndex])).toBe('保存文档');

    await act(async () => {
      dispatchKeydown(input, 'Escape');
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    const overlay = container.querySelector('.quick-pick-overlay') as HTMLElement;
    await act(async () => {
      dispatchMouse(overlay, 'mousedown');
    });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('ignores Enter and Escape while an IME composition is active', async () => {
    const { input, onExecute, onClose } = await mountPalette();

    await act(async () => {
      input.dispatchEvent(new Event('compositionstart', { bubbles: true }));
      dispatchKeydown(input, 'Enter');
      dispatchKeydown(input, 'Escape');
    });
    expect(onExecute).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      input.dispatchEvent(new Event('compositionend', { bubbles: true }));
      dispatchKeydown(input, 'Enter');
    });
    expect(onExecute).toHaveBeenCalledTimes(1);
    expect(onExecute).toHaveBeenCalledWith('file.new');

    const legacyEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(legacyEvent, 'keyCode', { value: 229 });
    await act(async () => {
      input.dispatchEvent(legacyEvent);
    });
    expect(onExecute).toHaveBeenCalledTimes(1);
  });

  it('disables navigation commands when no history is available', async () => {
    const { input, getOptions, getOptionLabel } = await mountPalette({
      canNavigateBack: false,
      canNavigateForward: false,
    });
    await act(async () => {
      setInputValue(input, '后退');
    });
    const options = getOptions();
    expect(options).toHaveLength(1);
    expect(getOptionLabel(options[0])).toBe('后退');
    expect(options[0].getAttribute('aria-disabled')).toBe('true');
    expect(options[0].querySelector('.quick-pick-badge-disabled')?.textContent).toBe(
      '没有可后退的历史记录',
    );
  });

  it('reports truncation when matching commands exceed the visible limit', async () => {
    const base = buildCommandPaletteCommands({
      keybindings: {},
      context: { hasActiveDocument: true, hasFilePath: true, findOpen: false },
    })[0];
    const many: CommandPaletteCommand[] = Array.from({ length: 65 }, (_, index) => ({
      ...base,
      id: `synthetic.${index}`,
      title: `命令 ${index}`,
      keywords: ['command'],
      shortcutLabel: '',
    }));
    const { container, getOptions } = await mountWithCommands(many);
    expect(getOptions()).toHaveLength(60);
    expect(container.querySelector('.quick-pick-notices')?.textContent).toContain(
      '匹配命令过多，仅显示前 60 项（共 65 项）',
    );
  });
});
