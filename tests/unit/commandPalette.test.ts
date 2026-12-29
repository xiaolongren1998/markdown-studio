import { describe, expect, it } from 'vitest';
import { COMMANDS } from '../../src/core/commands/commandRegistry';
import {
  buildCommandPaletteCommands,
  COMMAND_PALETTE_RESULT_LIMIT,
  searchCommandPalette,
  type CommandPaletteCommand,
  type CommandPaletteContext,
} from '../../src/features/commandPalette/commandPalette';

const baseContext: CommandPaletteContext = {
  hasActiveDocument: true,
  hasFilePath: true,
  findOpen: false,
};

function build(
  overrides: Partial<CommandPaletteContext> = {},
  keybindings: Record<string, string> = {},
): CommandPaletteCommand[] {
  return buildCommandPaletteCommands({
    keybindings,
    context: { ...baseContext, ...overrides },
  });
}

function byId(commands: CommandPaletteCommand[], id: string): CommandPaletteCommand {
  const command = commands.find((item) => item.id === id);
  if (!command) throw new Error(`missing command ${id}`);
  return command;
}

describe('commandPalette', () => {
  it('builds palette entries with category labels, shortcuts and context availability', () => {
    const commands = build();
    expect(commands).toHaveLength(COMMANDS.length);

    const save = byId(commands, 'file.save');
    expect(save.title).toBe('保存文档');
    expect(save.categoryLabel).toBe('文件');
    expect(save.keywords).toContain('save');
    expect(save.shortcuts).toEqual(['Ctrl+S']);
    expect(save.shortcutLabel).toBe('Ctrl+S');
    expect(save.enabled).toBe(true);
    expect(save.disabledReason).toBeNull();

    const palette = byId(commands, 'app.commandPalette');
    expect(palette.title).toBe('命令面板');
    expect(palette.categoryLabel).toBe('应用');
    expect(palette.shortcutLabel).toBe('Ctrl+Shift+P');

    const findNext = byId(commands, 'edit.findNext');
    expect(findNext.enabled).toBe(false);
    expect(findNext.disabledReason).toBe('需先打开查找栏');

    const findNextOpen = byId(build({ findOpen: true }), 'edit.findNext');
    expect(findNextOpen.enabled).toBe(true);
    expect(findNextOpen.disabledReason).toBeNull();

    const historyWithoutFile = byId(build({ hasFilePath: false }), 'file.history');
    expect(historyWithoutFile.enabled).toBe(false);
    expect(historyWithoutFile.disabledReason).toBe('当前文档尚未保存到磁盘');

    const noDocument = build({ hasActiveDocument: false });
    expect(byId(noDocument, 'file.save').disabledReason).toBe('当前没有可用的文档');
    expect(byId(noDocument, 'app.settings').enabled).toBe(true);

    const rebound = byId(build({}, { 'file.save': 'Ctrl+Alt+S', 'file.open': '' }), 'file.save');
    expect(rebound.shortcutLabel).toBe('Ctrl+Alt+S');
    expect(byId(build({}, { 'file.open': '' }), 'file.open').shortcutLabel).toBe('');

    const navDefault = byId(commands, 'nav.back');
    expect(navDefault.enabled).toBe(true);
    expect(navDefault.shortcutLabel).toBe('Alt+ArrowLeft');

    const navDisabled = build({ canNavigateBack: false, canNavigateForward: false });
    expect(byId(navDisabled, 'nav.back').disabledReason).toBe('没有可后退的历史记录');
    expect(byId(navDisabled, 'nav.forward').disabledReason).toBe('没有可前进的历史记录');
  });

  it('searches by Chinese title, keyword, category and pinyin aliases', () => {
    const commands = build();

    expect(searchCommandPalette(commands, '保存').results[0].id).toBe('file.save');
    expect(searchCommandPalette(commands, 'save').results[0].id).toBe('file.save');
    expect(searchCommandPalette(commands, 'settings').results[0].id).toBe('app.settings');
    expect(searchCommandPalette(commands, 'sz').results[0].id).toBe('app.settings');
    expect(searchCommandPalette(commands, 'SOURCE').results[0].id).toBe('edit.toggleMode');
    expect(searchCommandPalette(commands, 'quickopen').results[0].id).toBe('file.quickOpen');
    expect(searchCommandPalette(commands, 'export').results[0].id).toBe('file.export');
    expect(
      searchCommandPalette(commands, '主题')
        .results.map((command) => command.id)
        .sort(),
    ).toEqual(['view.themeDark', 'view.themeLight', 'view.themeSystem']);

    const viewResults = searchCommandPalette(commands, '视图');
    expect(viewResults.totalMatches).toBe(
      commands.filter((command) => command.category === 'view').length,
    );
    expect(viewResults.results.every((command) => command.category === 'view')).toBe(true);

    const categoryInTitle = searchCommandPalette(commands, '设置');
    expect(categoryInTitle.results[0].id).toBe('app.settings');

    const empty = searchCommandPalette(commands, 'qqqqzzzz');
    expect(empty.results).toEqual([]);
    expect(empty.totalMatches).toBe(0);
    expect(empty.truncated).toBe(false);
  });

  it('ranks enabled commands ahead of matching disabled commands', () => {
    const closedFind = build({ findOpen: false });
    const closedResults = searchCommandPalette(closedFind, '查找').results;
    expect(closedResults.map((command) => command.id)).toEqual([
      'edit.find',
      'edit.findNext',
      'edit.findPrev',
    ]);
    expect(closedResults[0].enabled).toBe(true);
    expect(closedResults[1].enabled).toBe(false);
    expect(closedResults[1].disabledReason).toBe('需先打开查找栏');

    const openFind = build({ findOpen: true });
    expect(searchCommandPalette(openFind, '查找').results.map((command) => command.id)).toEqual([
      'edit.find',
      'edit.findNext',
      'edit.findPrev',
    ]);
    expect(
      searchCommandPalette(openFind, '查找').results.every((command) => command.enabled),
    ).toBe(true);
  });

  it('orders an empty query by category with enabled commands first within each category', () => {
    const commands = build({ findOpen: false, hasFilePath: false });
    const result = searchCommandPalette(commands, '   ');
    const categories = result.results.map((command) => command.category);
    const categoryOrder = ['file', 'edit', 'view', 'app'];
    const indices = categories.map((category) => categoryOrder.indexOf(category));
    expect(indices).toEqual([...indices].sort((a, b) => a - b));
    expect(result.results[0].id).toBe('file.new');

    const fileIds = result.results
      .filter((command) => command.category === 'file')
      .map((command) => command.id);
    expect(fileIds.indexOf('file.history')).toBeGreaterThan(fileIds.indexOf('file.closeTab'));

    const editIds = result.results
      .filter((command) => command.category === 'edit')
      .map((command) => command.id);
    expect(editIds.indexOf('edit.findNext')).toBeGreaterThan(editIds.indexOf('edit.find'));
  });

  it('exposes the insert Front Matter command and disables it without an active document', () => {
    const commands = build();
    const command = byId(commands, 'edit.insertFrontMatter');
    expect(command.title).toBe('插入 Front Matter');
    expect(command.category).toBe('edit');
    expect(command.keywords).toContain('frontmatter');
    expect(command.enabled).toBe(true);

    const noDocument = byId(build({ hasActiveDocument: false }), 'edit.insertFrontMatter');
    expect(noDocument.enabled).toBe(false);
    expect(noDocument.disabledReason).toBe('当前没有可用的文档');
  });

  it('exposes the insert footnote command and disables it without an active document', () => {
    const commands = build();
    const command = byId(commands, 'edit.insertFootnote');
    expect(command.title).toBe('插入脚注');
    expect(command.category).toBe('edit');
    expect(command.keywords).toContain('footnote');
    expect(command.enabled).toBe(true);

    const noDocument = byId(build({ hasActiveDocument: false }), 'edit.insertFootnote');
    expect(noDocument.enabled).toBe(false);
    expect(noDocument.disabledReason).toBe('当前没有可用的文档');
  });

  it('disables copy-as commands without a selection and enables them with one', () => {
    const withoutSelection = build({ hasSelection: false });
    for (const id of ['edit.copyAsHtml', 'edit.copyAsMarkdown', 'edit.copyAsPlainText']) {
      const command = byId(withoutSelection, id);
      expect(command.enabled).toBe(false);
      expect(command.disabledReason).toBe('请先选择要复制的内容');
    }

    const withSelection = build({ hasSelection: true });
    for (const id of ['edit.copyAsHtml', 'edit.copyAsMarkdown', 'edit.copyAsPlainText']) {
      const command = byId(withSelection, id);
      expect(command.enabled).toBe(true);
      expect(command.disabledReason).toBeNull();
    }

    const noDocument = build({ hasActiveDocument: false, hasSelection: false });
    expect(byId(noDocument, 'edit.copyAsHtml').disabledReason).toBe('当前没有可用的文档');
  });

  it('truncates results beyond the configured limit', () => {
    const template = byId(build(), 'file.save');
    const many: CommandPaletteCommand[] = Array.from({ length: 65 }, (_, index) => ({
      ...template,
      id: `synthetic.${index}`,
      title: `命令 ${index}`,
      keywords: ['command'],
      shortcutLabel: '',
    }));

    const emptyQuery = searchCommandPalette(many, '');
    expect(emptyQuery.results).toHaveLength(COMMAND_PALETTE_RESULT_LIMIT);
    expect(emptyQuery.totalMatches).toBe(65);
    expect(emptyQuery.truncated).toBe(true);

    const limited = searchCommandPalette(many, 'command', 5);
    expect(limited.results).toHaveLength(5);
    expect(limited.totalMatches).toBe(65);
    expect(limited.truncated).toBe(true);

    const all = searchCommandPalette(many, '', 100);
    expect(all.results).toHaveLength(65);
    expect(all.truncated).toBe(false);
  });
});
