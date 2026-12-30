// @vitest-environment jsdom

import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppDialogHost } from '../../src/components/dialogs/AppDialogHost';
import { appDialog, useAppDialogStore } from '../../src/components/dialogs/appDialogStore';
import { ContextMenu } from '../../src/components/context-menu/ContextMenu';
import { MenuBar } from '../../src/components/menu-bar/MenuBar';
import { TabBar } from '../../src/components/tabs/TabBar';
import { Toolbar } from '../../src/components/toolbar/Toolbar';
import type { TabDocument } from '../../src/stores/documentStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

beforeEach(() => {
  useAppDialogStore.setState({ queue: [] });
});

afterEach(async () => {
  await act(async () => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  for (const container of mountedContainers.splice(0)) container.remove();
  document.body.innerHTML = '';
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
  return { container, root };
}

function keyDown(target: EventTarget, key: string, init: KeyboardEventInit = {}) {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
  );
}

function menuBarProps() {
  return {
    mode: 'wysiwyg' as const,
    theme: 'light' as const,
    showSidebar: true,
    showOutline: false,
    editorMaxWidth: 760,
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
    canNavigateBack: false,
    canNavigateForward: false,
    onNavigateBack: vi.fn(),
    onNavigateForward: vi.fn(),
  };
}

function toolbarProps() {
  return {
    mode: 'wysiwyg' as const,
    theme: 'light' as const,
    showSidebar: true,
    showOutline: false,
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
    canNavigateBack: true,
    canNavigateForward: true,
    onNavigateBack: vi.fn(),
    onNavigateForward: vi.fn(),
  };
}

function tab(id: string, fileName: string, dirty = false): TabDocument {
  return {
    id,
    filePath: `/ws/${fileName}`,
    fileName,
    mode: 'wysiwyg',
    dirty,
    revision: 0,
    editorVersion: 0,
    lastSavedAt: null,
    content: '',
    lastKnownMtime: null,
    lastKnownSize: null,
    externalModified: false,
  };
}

describe('MenuBar keyboard navigation', () => {
  it('opens menus with ArrowDown, moves through items and returns focus to the trigger', async () => {
    const props = menuBarProps();
    const { container } = await mount(createElement(MenuBar, props));
    const triggers = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[role="menuitem"][aria-haspopup="menu"]'),
    );
    expect(triggers).toHaveLength(4);
    expect(triggers[0].getAttribute('aria-expanded')).toBe('false');
    expect(triggers[0].getAttribute('aria-controls')).toBeNull();

    triggers[0].focus();
    await act(async () => {
      keyDown(triggers[0], 'ArrowDown');
    });

    expect(triggers[0].getAttribute('aria-expanded')).toBe('true');
    expect(triggers[0].getAttribute('aria-controls')).toBe('menu-file');
    const menu = container.querySelector<HTMLElement>('#menu-file')!;
    expect(menu.getAttribute('role')).toBe('menu');
    const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    expect(items.length).toBeGreaterThan(1);
    expect(document.activeElement).toBe(items[0]);

    await act(async () => {
      keyDown(document.activeElement!, 'ArrowDown');
    });
    expect(document.activeElement).toBe(items[1]);

    await act(async () => {
      keyDown(document.activeElement!, 'ArrowUp');
    });
    expect(document.activeElement).toBe(items[0]);

    await act(async () => {
      keyDown(document.activeElement!, 'Escape');
    });
    expect(container.querySelector('#menu-file')).toBeNull();
    expect(triggers[0].getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(triggers[0]);

    await act(async () => {
      keyDown(triggers[0], 'Enter');
    });
    expect(container.querySelector('#menu-file')).not.toBeNull();
    const firstAction = document.activeElement as HTMLButtonElement;
    await act(async () => {
      firstAction.click();
    });
    expect(props.onNew).toHaveBeenCalledTimes(1);
    expect(container.querySelector('#menu-file')).toBeNull();
    expect(document.activeElement).toBe(triggers[0]);
  });

  it('moves between top-level menus with ArrowRight and supports Home/End', async () => {
    const { container } = await mount(createElement(MenuBar, menuBarProps()));
    const triggers = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[role="menuitem"][aria-haspopup="menu"]'),
    );

    triggers[0].focus();
    await act(async () => {
      keyDown(triggers[0], 'ArrowRight');
    });
    expect(document.activeElement).toBe(triggers[1]);

    await act(async () => {
      keyDown(triggers[1], 'End');
    });
    expect(document.activeElement).toBe(triggers[3]);

    await act(async () => {
      keyDown(triggers[3], 'Home');
    });
    expect(document.activeElement).toBe(triggers[0]);

    await act(async () => {
      keyDown(triggers[0], 'ArrowDown');
    });
    expect(container.querySelector('#menu-file')).not.toBeNull();

    await act(async () => {
      keyDown(document.activeElement!, 'ArrowRight');
    });
    const editMenu = container.querySelector<HTMLElement>('#menu-edit');
    expect(editMenu).not.toBeNull();
    expect(triggers[1].getAttribute('aria-expanded')).toBe('true');
    const editItems = editMenu!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    expect(document.activeElement).toBe(editItems[0]);
  });
});

describe('ContextMenu keyboard support and focus restoration', () => {
  it('navigates actions with arrows and activates with Enter restoring the previous focus', async () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'trigger';
    document.body.appendChild(trigger);
    trigger.focus();

    let focusAtSelect: Element | null = null;
    const onSelect = vi.fn(() => {
      focusAtSelect = document.activeElement;
    });
    const onClose = vi.fn();
    const menu = {
      x: 10,
      y: 10,
      items: [
        { kind: 'action' as const, id: 'open', label: '打开', onSelect },
        { kind: 'separator' as const, id: 'sep' },
        { kind: 'action' as const, id: 'copy', label: '复制', onSelect: vi.fn() },
      ],
    };
    const { container } = await mount(createElement(ContextMenu, { menu, onClose }));
    const root = container.querySelector<HTMLElement>('[role="menu"]')!;
    expect(document.activeElement).toBe(root);
    expect(root.getAttribute('aria-activedescendant')).toBeNull();

    await act(async () => {
      keyDown(window, 'ArrowDown');
    });
    expect(root.getAttribute('aria-activedescendant')).toBe('context-menu-item-0');
    expect(container.querySelector('#context-menu-item-0')?.className).toContain('active');

    await act(async () => {
      keyDown(window, 'End');
    });
    expect(root.getAttribute('aria-activedescendant')).toBe('context-menu-item-2');

    await act(async () => {
      keyDown(window, 'Home');
    });
    expect(root.getAttribute('aria-activedescendant')).toBe('context-menu-item-0');

    await act(async () => {
      keyDown(window, 'Enter');
    });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(focusAtSelect).toBe(trigger);
  });

  it('marks headings, separators and disabled items for assistive technology', async () => {
    const menu = {
      x: 0,
      y: 0,
      items: [
        { kind: 'heading' as const, id: 'h', label: '分组' },
        { kind: 'action' as const, id: 'a', label: '可用', onSelect: vi.fn() },
        { kind: 'action' as const, id: 'b', label: '不可用', disabled: true, onSelect: vi.fn() },
        { kind: 'separator' as const, id: 's' },
      ],
    };
    const { container } = await mount(createElement(ContextMenu, { menu, onClose: vi.fn() }));
    expect(container.querySelector('[role="presentation"]')?.textContent).toBe('分组');
    expect(container.querySelectorAll('[role="separator"]')).toHaveLength(1);
    const items = container.querySelectorAll('[role="menuitem"]');
    expect(items[0].getAttribute('aria-disabled')).toBeNull();
    expect(items[1].getAttribute('aria-disabled')).toBe('true');
  });
});

describe('Toolbar accessibility and keyboard mode switching', () => {
  it('gives every button an accessible name and exposes toggle state', async () => {
    const props = toolbarProps();
    const { container } = await mount(createElement(Toolbar, props));
    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button'));
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      const name =
        button.getAttribute('aria-label') ??
        button.getAttribute('title') ??
        button.textContent?.trim();
      expect(name, `button ${button.className} needs an accessible name`).toBeTruthy();
    }
    const sidebarToggle = container.querySelector<HTMLButtonElement>(
      'button[aria-label][aria-pressed]',
    )!;
    expect(sidebarToggle.getAttribute('aria-pressed')).toBe('true');
    await act(async () => {
      sidebarToggle.click();
    });
    expect(props.onToggleSidebar).toHaveBeenCalledTimes(1);
  });

  it('switches editor mode with arrow keys and Home/End', async () => {
    const props = toolbarProps();
    function ToolbarHarness() {
      const [mode, setMode] = useState<'wysiwyg' | 'source' | 'split'>('wysiwyg');
      return createElement(Toolbar, {
        ...props,
        mode,
        onSwitchMode: (next) => {
          props.onSwitchMode(next);
          setMode(next);
        },
      });
    }
    const { container } = await mount(createElement(ToolbarHarness));
    const tablist = container.querySelector<HTMLElement>('[role="tablist"]')!;
    const tabs = Array.from(tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs).toHaveLength(3);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[1].getAttribute('aria-selected')).toBe('false');

    await act(async () => {
      keyDown(tablist, 'ArrowRight');
    });
    expect(props.onSwitchMode).toHaveBeenLastCalledWith('source');
    expect(document.activeElement).toBe(tabs[1]);
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');

    await act(async () => {
      keyDown(tablist, 'ArrowLeft');
    });
    expect(props.onSwitchMode).toHaveBeenLastCalledWith('wysiwyg');
    expect(document.activeElement).toBe(tabs[0]);

    await act(async () => {
      keyDown(tablist, 'End');
    });
    expect(props.onSwitchMode).toHaveBeenLastCalledWith('split');
    expect(document.activeElement).toBe(tabs[2]);

    await act(async () => {
      keyDown(tablist, 'Home');
    });
    expect(props.onSwitchMode).toHaveBeenLastCalledWith('wysiwyg');
    expect(document.activeElement).toBe(tabs[0]);
  });
});

describe('TabBar keyboard navigation', () => {
  it('switches tabs with arrow keys, Home/End and labels icon buttons', async () => {
    const onSelectTab = vi.fn();
    const tabs = [tab('a', 'one.md'), tab('b', 'two.md', true), tab('c', 'three.md')];
    function TabBarHarness() {
      const [activeTabId, setActiveTabId] = useState('a');
      return createElement(TabBar, {
        tabs,
        activeTabId,
        onSelectTab: (tabId) => {
          onSelectTab(tabId);
          setActiveTabId(tabId);
        },
        onCloseTab: vi.fn(),
        onNewTab: vi.fn(),
      });
    }
    const { container } = await mount(createElement(TabBarHarness));
    const tablist = container.querySelector<HTMLElement>('[role="tablist"]')!;
    const tabEls = Array.from(container.querySelectorAll<HTMLElement>('[role="tab"]'));
    expect(tabEls).toHaveLength(3);
    expect(tabEls[0].getAttribute('aria-selected')).toBe('true');
    expect(tabEls[0].getAttribute('tabindex')).toBe('0');
    expect(tabEls[1].getAttribute('tabindex')).toBe('-1');

    await act(async () => {
      keyDown(tablist, 'ArrowRight');
    });
    expect(onSelectTab).toHaveBeenLastCalledWith('b');
    expect(document.activeElement).toBe(tabEls[1]);
    expect(tabEls[1].getAttribute('aria-selected')).toBe('true');

    await act(async () => {
      keyDown(tablist, 'End');
    });
    expect(onSelectTab).toHaveBeenLastCalledWith('c');
    expect(document.activeElement).toBe(tabEls[2]);

    await act(async () => {
      keyDown(tablist, 'ArrowRight');
    });
    expect(onSelectTab).toHaveBeenLastCalledWith('a');
    expect(document.activeElement).toBe(tabEls[0]);

    await act(async () => {
      keyDown(tablist, 'ArrowLeft');
    });
    expect(onSelectTab).toHaveBeenLastCalledWith('c');

    const closeButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('.tab-close-btn'));
    for (const close of closeButtons) {
      expect(close.getAttribute('aria-label')).toBeTruthy();
    }
    const newButton = container.querySelector<HTMLButtonElement>('.tab-new-btn')!;
    expect(newButton.getAttribute('aria-label')).toBeTruthy();
  });
});

describe('AppDialogHost focus trap', () => {
  it('traps Tab inside the dialog and restores focus to the trigger on close', async () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'outside';
    document.body.appendChild(trigger);
    trigger.focus();

    await mount(createElement(AppDialogHost));
    let pending: Promise<boolean>;
    await act(async () => {
      pending = appDialog.confirm({
        title: '确认操作',
        message: '确定继续吗？',
        confirmLabel: '确定',
        cancelLabel: '取消',
      });
    });

    const dialog = document.querySelector<HTMLElement>('.app-dialog-card')!;
    expect(dialog.getAttribute('role')).toBe('alertdialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.tabIndex).toBe(-1);
    const buttons = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button'));
    expect(buttons).toHaveLength(2);
    expect(dialog.contains(document.activeElement)).toBe(true);

    buttons[1].focus();
    await act(async () => {
      keyDown(buttons[1], 'Tab');
    });
    expect(document.activeElement).toBe(buttons[0]);

    await act(async () => {
      keyDown(buttons[0], 'Tab', { shiftKey: true });
    });
    expect(document.activeElement).toBe(buttons[1]);

    await act(async () => {
      keyDown(window, 'Escape');
    });
    expect(await pending!).toBe(false);
    expect(document.querySelector('.app-dialog-card')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
