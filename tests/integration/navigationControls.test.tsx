// @vitest-environment jsdom

import { act, createElement, type ComponentProps, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MenuBar } from '../../src/components/menu-bar/MenuBar';
import { Toolbar } from '../../src/components/toolbar/Toolbar';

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

async function mount(element: ReactElement) {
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

function makeToolbarProps(
  overrides: Partial<ComponentProps<typeof Toolbar>> = {},
): ComponentProps<typeof Toolbar> {
  return {
    mode: 'wysiwyg' as const,
    theme: 'system' as const,
    showSidebar: true,
    showOutline: true,
    focusMode: false,
    typewriterMode: false,
    dirty: false,
    keybindings: {},
    onNew: vi.fn(),
    onOpen: vi.fn(),
    onSave: vi.fn(),
    onOpenFind: vi.fn(),
    onInsertImage: vi.fn(),
    onOpenExport: vi.fn(),
    onOpenMermaidPreview: vi.fn(),
    onSwitchMode: vi.fn(),
    onToggleSidebar: vi.fn(),
    onToggleOutline: vi.fn(),
    onToggleFocusMode: vi.fn(),
    onToggleTypewriterMode: vi.fn(),
    onCycleTheme: vi.fn(),
    onOpenSettings: vi.fn(),
    canNavigateBack: false,
    canNavigateForward: true,
    onNavigateBack: vi.fn(),
    onNavigateForward: vi.fn(),
    ...overrides,
  };
}

function makeMenuBarProps(
  overrides: Partial<ComponentProps<typeof MenuBar>> = {},
): ComponentProps<typeof MenuBar> {
  return {
    mode: 'wysiwyg' as const,
    theme: 'system' as const,
    showSidebar: true,
    showOutline: true,
    editorMaxWidth: 0,
    focusMode: false,
    typewriterMode: false,
    recentFiles: [],
    keybindings: {},
    onNew: vi.fn(),
    onOpen: vi.fn(),
    onQuickOpen: vi.fn(),
    onOpenWorkspace: vi.fn(),
    onOpenRecentFile: vi.fn(),
    onClearRecentFiles: vi.fn(),
    onSave: vi.fn(),
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    onSaveAs: vi.fn(),
    onExport: vi.fn(),
    onCloseTab: vi.fn(),
    onLoadSample: vi.fn(),
    onOpenFind: vi.fn(),
    onInsertImage: vi.fn(),
    onInsertFrontMatter: vi.fn(),
    onInsertFootnote: vi.fn(),
    onCopyAs: vi.fn(),
    canCopyAs: false,
    onOpenMermaidPreview: vi.fn(),
    onSwitchMode: vi.fn(),
    onToggleSidebar: vi.fn(),
    onToggleOutline: vi.fn(),
    onSetEditorMaxWidth: vi.fn(),
    onToggleFocusMode: vi.fn(),
    onToggleTypewriterMode: vi.fn(),
    onSetTheme: vi.fn(),
    onShowShortcuts: vi.fn(),
    onOpenSettings: vi.fn(),
    onOpenHistory: vi.fn(),
    onOpenHealthCheck: vi.fn(),
    onOpenTypographyCheck: vi.fn(),
    onOpenCommandPalette: vi.fn(),
    canNavigateBack: true,
    canNavigateForward: false,
    onNavigateBack: vi.fn(),
    onNavigateForward: vi.fn(),
    ...overrides,
  };
}

describe('navigation controls', () => {
  it('renders toolbar back/forward buttons with disabled state and shortcut hints', async () => {
    const props = makeToolbarProps();
    const container = await mount(createElement(Toolbar, props));
    const back = container.querySelector('button[aria-label="导航后退"]') as HTMLButtonElement;
    const forward = container.querySelector('button[aria-label="导航前进"]') as HTMLButtonElement;

    expect(back).not.toBeNull();
    expect(forward).not.toBeNull();
    expect(back.disabled).toBe(true);
    expect(forward.disabled).toBe(false);
    expect(back.title).toContain('Alt+ArrowLeft');
    expect(forward.title).toContain('Alt+ArrowRight');

    await act(async () => {
      forward.click();
    });
    expect(props.onNavigateForward).toHaveBeenCalledTimes(1);
    expect(props.onNavigateBack).not.toHaveBeenCalled();
  });

  it('renders view menu navigation items with availability and invokes the handler', async () => {
    const props = makeMenuBarProps();
    const container = await mount(createElement(MenuBar, props));
    const viewTrigger = Array.from(container.querySelectorAll('.menu-trigger')).find(
      (button) => button.textContent === '视图',
    ) as HTMLButtonElement;
    await act(async () => {
      viewTrigger.click();
    });

    const items = Array.from(container.querySelectorAll('.menu-dropdown button')) as HTMLButtonElement[];
    const back = items.find((button) => button.querySelector('span')?.textContent === '后退');
    const forward = items.find((button) => button.querySelector('span')?.textContent === '前进');
    expect(back).toBeDefined();
    expect(forward).toBeDefined();
    expect(back?.disabled).toBe(false);
    expect(forward?.disabled).toBe(true);
    expect(back?.querySelector('kbd')?.textContent).toBe('Alt+ArrowLeft');
    expect(forward?.querySelector('kbd')?.textContent).toBe('Alt+ArrowRight');

    await act(async () => {
      back?.click();
    });
    expect(props.onNavigateBack).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.menu-dropdown')).toBeNull();
  });

  it('disables copy-as menu items without a selection and invokes the chosen format', async () => {
    const onCopyAs = vi.fn();
    const container = await mount(createElement(MenuBar, makeMenuBarProps({ onCopyAs, canCopyAs: false })));
    const editTrigger = Array.from(container.querySelectorAll('.menu-trigger')).find(
      (button) => button.textContent === '编辑',
    ) as HTMLButtonElement;
    await act(async () => {
      editTrigger.click();
    });
    const findItem = (label: string) =>
      Array.from(container.querySelectorAll('.menu-dropdown button')).find(
        (button) => button.querySelector('span')?.textContent === label,
      ) as HTMLButtonElement | undefined;

    expect(findItem('富文本 HTML')?.disabled).toBe(true);
    expect(findItem('Markdown 源码')?.disabled).toBe(true);
    expect(findItem('纯文本')?.disabled).toBe(true);

    const enabledContainer = await mount(createElement(MenuBar, makeMenuBarProps({ onCopyAs, canCopyAs: true })));
    const enabledEditTrigger = Array.from(enabledContainer.querySelectorAll('.menu-trigger')).find(
      (button) => button.textContent === '编辑',
    ) as HTMLButtonElement;
    await act(async () => {
      enabledEditTrigger.click();
    });
    const enabledItem = (label: string) =>
      Array.from(enabledContainer.querySelectorAll('.menu-dropdown button')).find(
        (button) => button.querySelector('span')?.textContent === label,
      ) as HTMLButtonElement;

    expect(enabledItem('富文本 HTML').disabled).toBe(false);
    await act(async () => {
      enabledItem('富文本 HTML').click();
    });
    expect(onCopyAs).toHaveBeenCalledWith('html');
  });
});
