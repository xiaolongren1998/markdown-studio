import { translate, zhCN, type TranslationKey } from '../../i18n';
import type { Language } from '../../types/settings';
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
  keywords?: string[];
}

export const COMMANDS: CommandDefinition[] = [
  {
    id: 'file.new',
    title: '新建文档',
    category: 'file',
    defaultShortcuts: ['Ctrl+N'],
    keywords: ['new', 'xinjian', 'xj'],
  },
  {
    id: 'file.open',
    title: '打开文件',
    category: 'file',
    defaultShortcuts: ['Ctrl+O'],
    keywords: ['open', 'dakai', 'dk'],
  },
  {
    id: 'file.openWorkspace',
    title: '打开工作目录',
    category: 'file',
    defaultShortcuts: [],
    keywords: ['workspace', 'folder', 'open workspace', 'dakai gongzuo mulu', 'gzml'],
  },
  {
    id: 'file.quickOpen',
    title: '快速打开',
    category: 'file',
    defaultShortcuts: ['Ctrl+P'],
    keywords: ['quick open', 'quickopen', 'kuaisu dakai', 'ksdk'],
  },
  {
    id: 'file.save',
    title: '保存文档',
    category: 'file',
    defaultShortcuts: ['Ctrl+S'],
    keywords: ['save', 'baocun', 'bc'],
  },
  {
    id: 'file.saveAs',
    title: '另存为',
    category: 'file',
    defaultShortcuts: ['Ctrl+Shift+S'],
    keywords: ['save as', 'saveas', 'lingcunwei', 'lcw'],
  },
  {
    id: 'file.closeTab',
    title: '关闭当前标签页',
    category: 'file',
    defaultShortcuts: ['Ctrl+W'],
    keywords: ['close', 'close tab', 'guanbi', 'gb'],
  },
  {
    id: 'file.loadSample',
    title: '加载验证样本',
    category: 'file',
    defaultShortcuts: [],
    keywords: ['sample', 'demo', 'yangli', 'yl'],
  },
  {
    id: 'file.export',
    title: '导出 (HTML / PDF)',
    category: 'file',
    defaultShortcuts: [],
    keywords: ['export', 'daochu', 'dc', 'html', 'pdf'],
  },
  {
    id: 'file.history',
    title: '本地历史',
    category: 'file',
    defaultShortcuts: ['Ctrl+Shift+H'],
    keywords: ['history', 'bendi lishi', 'bdls'],
  },
  {
    id: 'edit.undo',
    title: '撤销',
    category: 'edit',
    defaultShortcuts: ['Ctrl+Z'],
    keywords: ['undo', 'chexiao', 'cx'],
  },
  {
    id: 'edit.redo',
    title: '重做',
    category: 'edit',
    defaultShortcuts: ['Ctrl+Y', 'Ctrl+Shift+Z'],
    keywords: ['redo', 'chongzuo', 'cz'],
  },
  {
    id: 'edit.find',
    title: '查找与替换',
    category: 'edit',
    defaultShortcuts: ['Ctrl+F', 'Ctrl+H'],
    keywords: ['find', 'replace', 'chazhao', 'tihuan'],
  },
  {
    id: 'edit.findNext',
    title: '查找下一个',
    category: 'edit',
    defaultShortcuts: ['Ctrl+G'],
    keywords: ['find next', 'chazhao xiayige', 'czxyg'],
  },
  {
    id: 'edit.findPrev',
    title: '查找上一个',
    category: 'edit',
    defaultShortcuts: ['Ctrl+Shift+G'],
    keywords: ['find prev', 'chazhao shangyige', 'czsyg'],
  },
  {
    id: 'edit.toggleMode',
    title: '切换可视化 / 源码模式',
    category: 'edit',
    defaultShortcuts: ['Ctrl+/'],
    keywords: ['toggle mode', 'source', 'wysiwyg', 'qiehuan moshi', 'qhm'],
  },
  {
    id: 'edit.insertImage',
    title: '插入图片',
    category: 'edit',
    defaultShortcuts: [],
    keywords: ['image', 'picture', 'charu tupian', 'ctp'],
  },
  {
    id: 'edit.insertFrontMatter',
    title: '插入 Front Matter',
    category: 'edit',
    defaultShortcuts: [],
    keywords: ['front matter', 'frontmatter', 'yaml', 'metadata', 'charu front matter', 'cftm'],
  },
  {
    id: 'edit.insertFootnote',
    title: '插入脚注',
    category: 'edit',
    defaultShortcuts: [],
    keywords: ['footnote', 'jiaozhu', 'jz', '脚注', 'fn'],
  },
  {
    id: 'edit.copyAsHtml',
    title: '复制为富文本 HTML',
    category: 'edit',
    defaultShortcuts: [],
    keywords: ['copy as html', 'rich text', 'fuzhi wei', 'fzw'],
  },
  {
    id: 'edit.copyAsMarkdown',
    title: '复制为 Markdown',
    category: 'edit',
    defaultShortcuts: [],
    keywords: ['copy as markdown', 'source', 'fuzhi wei', 'fzw'],
  },
  {
    id: 'edit.copyAsPlainText',
    title: '复制为纯文本',
    category: 'edit',
    defaultShortcuts: [],
    keywords: ['copy as plain text', 'plain', 'fuzhi wei', 'fzw'],
  },
  {
    id: 'nav.back',
    title: '后退',
    category: 'view',
    defaultShortcuts: ['Alt+Left'],
    keywords: ['back', 'go back', 'navigate back', 'houtui', 'ht'],
  },
  {
    id: 'nav.forward',
    title: '前进',
    category: 'view',
    defaultShortcuts: ['Alt+Right'],
    keywords: ['forward', 'go forward', 'navigate forward', 'qianjin', 'qj'],
  },
  {
    id: 'view.toggleSidebar',
    title: '显示 / 隐藏左侧文件栏',
    category: 'view',
    defaultShortcuts: ['Ctrl+Shift+B'],
    keywords: ['sidebar', 'toggle sidebar', 'cebianlan', 'cbl'],
  },
  {
    id: 'view.toggleOutline',
    title: '显示 / 隐藏右侧文档大纲',
    category: 'view',
    defaultShortcuts: ['Ctrl+Shift+O'],
    keywords: ['outline', 'toggle outline', 'dagang', 'dg'],
  },
  {
    id: 'view.toggleFocus',
    title: '切换专注模式',
    category: 'view',
    defaultShortcuts: ['Ctrl+Shift+F'],
    keywords: ['focus', 'toggle focus', 'zhuanzhu', 'zz'],
  },
  {
    id: 'view.typewriterMode',
    title: '切换打字机模式',
    category: 'view',
    defaultShortcuts: [],
    keywords: ['typewriter', 'daziji', 'dzj'],
  },
  {
    id: 'view.mermaidPreview',
    title: 'Mermaid 图表预览',
    category: 'view',
    defaultShortcuts: [],
    keywords: ['mermaid', 'chart', 'diagram', 'tubiao', 'yb'],
  },
  {
    id: 'view.healthCheck',
    title: '文档健康检查',
    category: 'view',
    defaultShortcuts: ['Ctrl+Shift+J'],
    keywords: ['health', 'health check', 'jiankang jiancha', 'jkjc'],
  },
  {
    id: 'view.typographyCheck',
    title: '中文排版体检',
    category: 'view',
    defaultShortcuts: ['Ctrl+Shift+K'],
    keywords: ['typography', 'typography check', 'paiban tijian', 'pbtj'],
  },
  {
    id: 'view.themeSystem',
    title: '主题：跟随系统',
    category: 'view',
    defaultShortcuts: [],
    keywords: ['theme system', 'gensui xitong', 'zt'],
  },
  {
    id: 'view.themeLight',
    title: '主题：浅色',
    category: 'view',
    defaultShortcuts: [],
    keywords: ['theme light', 'qianse', 'zt'],
  },
  {
    id: 'view.themeDark',
    title: '主题：深色',
    category: 'view',
    defaultShortcuts: [],
    keywords: ['theme dark', 'shense', 'zt'],
  },
  {
    id: 'app.settings',
    title: '打开设置',
    category: 'app',
    defaultShortcuts: ['Ctrl+,'],
    keywords: ['settings', 'preferences', 'shezhi', 'sz'],
  },
  {
    id: 'app.shortcuts',
    title: '快捷键与关于',
    category: 'app',
    defaultShortcuts: [],
    keywords: ['shortcuts', 'help', 'about', 'kuaijiejian', 'gy'],
  },
  {
    id: 'app.commandPalette',
    title: '命令面板',
    category: 'app',
    defaultShortcuts: ['Ctrl+Shift+P'],
    keywords: ['command palette', 'commands', 'mingling mianban', 'mlmb'],
  },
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

function commandTitleKey(commandId: string): TranslationKey | null {
  const key = `command.${commandId}`;
  return key in zhCN ? (key as TranslationKey) : null;
}

export function getCommandTitle(commandId: string, language: Language = 'zh-CN'): string {
  const command = COMMAND_MAP.get(commandId);
  const key = commandTitleKey(commandId);
  if (!key) return command?.title ?? commandId;
  return translate(language, key, undefined, command?.title);
}

export function getCommandCategoryLabel(
  category: CommandCategory,
  language: Language = 'zh-CN',
): string {
  const key = `commandCategory.${category}`;
  const fallback = COMMAND_CATEGORY_LABELS[category];
  if (!(key in zhCN)) return fallback;
  return translate(language, key as TranslationKey, undefined, fallback);
}

export function getReservedShortcutReason(
  shortcut: string,
  language: Language = 'zh-CN',
): string | null {
  const normalized = normalizeShortcut(shortcut);
  if (!normalized) return null;
  const fallback = RESERVED_SHORTCUTS[normalized] ?? null;
  const key = `reserved.${normalized}`;
  if (key in zhCN) {
    return translate(language, key as TranslationKey, undefined, fallback ?? undefined);
  }
  return fallback;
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
