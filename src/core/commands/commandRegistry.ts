import { isBindableShortcut, normalizeShortcut } from '../../utils/keyboard';

export type CommandCategory = 'file' | 'edit' | 'view' | 'app';

export const COMMAND_CATEGORY_ORDER: CommandCategory[] = ['file', 'edit', 'view', 'app'];

export const COMMAND_CATEGORY_LABELS: Record<CommandCategory, string> = {
  file: '文件',
  edit: '编辑',
  view: '视图',
  app: '应用',
};

export interface CommandDefinition {
  id: string;
  title: string;
  category: CommandCategory;
  defaultShortcuts: string[];
}

export const COMMANDS: CommandDefinition[] = [
  { id: 'file.new', title: '新建文档', category: 'file', defaultShortcuts: ['Ctrl+N'] },
  { id: 'file.open', title: '打开文件', category: 'file', defaultShortcuts: ['Ctrl+O'] },
  { id: 'file.quickOpen', title: '快速打开', category: 'file', defaultShortcuts: ['Ctrl+P'] },
  { id: 'file.save', title: '保存文档', category: 'file', defaultShortcuts: ['Ctrl+S'] },
  { id: 'file.saveAs', title: '另存为', category: 'file', defaultShortcuts: ['Ctrl+Shift+S'] },
  { id: 'file.closeTab', title: '关闭当前标签页', category: 'file', defaultShortcuts: ['Ctrl+W'] },
  { id: 'file.history', title: '本地历史', category: 'file', defaultShortcuts: ['Ctrl+Shift+H'] },
  { id: 'edit.undo', title: '撤销', category: 'edit', defaultShortcuts: ['Ctrl+Z'] },
  {
    id: 'edit.redo',
    title: '重做',
    category: 'edit',
    defaultShortcuts: ['Ctrl+Y', 'Ctrl+Shift+Z'],
  },
  {
    id: 'edit.find',
    title: '查找与替换',
    category: 'edit',
    defaultShortcuts: ['Ctrl+F', 'Ctrl+H'],
  },
  { id: 'edit.findNext', title: '查找下一个', category: 'edit', defaultShortcuts: ['Ctrl+G'] },
  {
    id: 'edit.findPrev',
    title: '查找上一个',
    category: 'edit',
    defaultShortcuts: ['Ctrl+Shift+G'],
  },
  {
    id: 'edit.toggleMode',
    title: '切换可视化 / 源码模式',
    category: 'edit',
    defaultShortcuts: ['Ctrl+/'],
  },
  {
    id: 'view.toggleSidebar',
    title: '显示 / 隐藏左侧文件栏',
    category: 'view',
    defaultShortcuts: ['Ctrl+Shift+B'],
  },
  {
    id: 'view.toggleOutline',
    title: '显示 / 隐藏右侧文档大纲',
    category: 'view',
    defaultShortcuts: ['Ctrl+Shift+O'],
  },
  {
    id: 'view.toggleFocus',
    title: '切换专注模式',
    category: 'view',
    defaultShortcuts: ['Ctrl+Shift+F'],
  },
  {
    id: 'view.healthCheck',
    title: '文档健康检查',
    category: 'view',
    defaultShortcuts: ['Ctrl+Shift+J'],
  },
  {
    id: 'view.typographyCheck',
    title: '中文排版体检',
    category: 'view',
    defaultShortcuts: ['Ctrl+Shift+K'],
  },
  { id: 'app.settings', title: '打开设置', category: 'app', defaultShortcuts: ['Ctrl+,'] },
];

const COMMAND_MAP = new Map(COMMANDS.map((command) => [command.id, command]));

export const RESERVED_SHORTCUTS: Record<string, string> = {
  'Alt+F4': '系统关闭窗口',
  'Alt+Tab': '系统切换窗口',
  'Ctrl+Alt+Delete': '系统安全界面',
  'Ctrl+Shift+Esc': '系统任务管理器',
  'Ctrl+R': 'WebView 重新加载页面',
  'Ctrl+Shift+R': 'WebView 强制重新加载页面',
  F5: '刷新页面',
  F11: '全屏',
  F12: '开发者工具',
  'Ctrl+Shift+I': '开发者工具',
  'Ctrl+Tab': '切换标签',
  'Ctrl+Shift+Tab': '切换标签',
};

export function getCommand(commandId: string): CommandDefinition | null {
  return COMMAND_MAP.get(commandId) ?? null;
}

export function getReservedShortcutReason(shortcut: string): string | null {
  const normalized = normalizeShortcut(shortcut);
  if (!normalized) return null;
  return RESERVED_SHORTCUTS[normalized] ?? null;
}

/**
 * Resolve the shortcuts currently active for a command: a user override wins
 * over defaults, an empty override explicitly disables the command.
 */
export function getEffectiveShortcuts(
  commandId: string,
  keybindings: Record<string, string>,
): string[] {
  const command = COMMAND_MAP.get(commandId);
  if (!command) return [];
  if (Object.prototype.hasOwnProperty.call(keybindings, commandId)) {
    const override = keybindings[commandId] ?? '';
    if (!override.trim()) return [];
    const normalized = normalizeShortcut(override);
    if (normalized && isBindableShortcut(normalized)) return [normalized];
  }
  return command.defaultShortcuts
    .map((shortcut) => normalizeShortcut(shortcut))
    .filter((shortcut): shortcut is string => shortcut !== null);
}

export function getShortcutLabel(commandId: string, keybindings: Record<string, string>): string {
  return getEffectiveShortcuts(commandId, keybindings).join(' / ');
}

export function resolveCommandForShortcut(
  shortcut: string,
  keybindings: Record<string, string>,
): CommandDefinition | null {
  const normalized = normalizeShortcut(shortcut);
  if (!normalized) return null;
  for (const command of COMMANDS) {
    if (getEffectiveShortcuts(command.id, keybindings).includes(normalized)) {
      return command;
    }
  }
  return null;
}

export function getConflictingCommandIds(
  commandId: string,
  shortcut: string,
  keybindings: Record<string, string>,
): string[] {
  const normalized = normalizeShortcut(shortcut);
  if (!normalized) return [];
  return COMMANDS.filter(
    (command) =>
      command.id !== commandId &&
      getEffectiveShortcuts(command.id, keybindings).includes(normalized),
  ).map((command) => command.id);
}

export function sanitizeKeybindings(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, string> = {};
  for (const [commandId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!COMMAND_MAP.has(commandId) || typeof value !== 'string') continue;
    if (!value.trim()) {
      result[commandId] = '';
      continue;
    }
    const normalized = normalizeShortcut(value);
    if (normalized && isBindableShortcut(normalized)) {
      result[commandId] = normalized;
    }
  }
  return result;
}
