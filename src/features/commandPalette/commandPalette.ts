import {
  COMMAND_CATEGORY_ORDER,
  COMMANDS,
  getCommandCategoryLabel,
  getCommandTitle,
  getEffectiveShortcuts,
  type CommandCategory,
} from '../../core/commands/commandRegistry';
import { getTranslator } from '../../i18n';
import type { Language } from '../../types/settings';

export interface CommandPaletteCommand {
  id: string;
  title: string;
  category: CommandCategory;
  categoryLabel: string;
  keywords: string[];
  shortcuts: string[];
  shortcutLabel: string;
  enabled: boolean;
  disabledReason: string | null;
}

export interface CommandPaletteContext {
  hasActiveDocument: boolean;
  hasFilePath: boolean;
  findOpen: boolean;
  hasSelection?: boolean;
  canNavigateBack?: boolean;
  canNavigateForward?: boolean;
}

export interface BuildCommandPaletteCommandsInput {
  keybindings: Record<string, string>;
  context: CommandPaletteContext;
  language?: Language;
}

export interface CommandPaletteSearchResult {
  results: CommandPaletteCommand[];
  totalMatches: number;
  truncated: boolean;
}

export const COMMAND_PALETTE_RESULT_LIMIT = 60;

const DOCUMENT_COMMAND_IDS = new Set([
  'file.closeTab',
  'file.history',
  'file.save',
  'file.saveAs',
  'edit.undo',
  'edit.redo',
  'edit.find',
  'edit.findNext',
  'edit.findPrev',
  'edit.toggleMode',
  'edit.insertFrontMatter',
  'edit.insertFootnote',
  'edit.copyAsHtml',
  'edit.copyAsMarkdown',
  'edit.copyAsPlainText',
  'view.toggleOutline',
  'view.healthCheck',
  'view.typographyCheck',
]);

const COPY_AS_COMMAND_IDS = new Set([
  'edit.copyAsHtml',
  'edit.copyAsMarkdown',
  'edit.copyAsPlainText',
]);

export function getCommandDisabledReason(
  commandId: string,
  context: CommandPaletteContext,
  language: Language = 'zh-CN',
): string | null {
  const t = getTranslator(language);
  if (DOCUMENT_COMMAND_IDS.has(commandId) && !context.hasActiveDocument) {
    return t('commandPalette.noDocument');
  }
  if (COPY_AS_COMMAND_IDS.has(commandId) && !context.hasSelection) {
    return t('commandPalette.needsSelection');
  }
  if (commandId === 'file.history' && !context.hasFilePath) {
    return t('commandPalette.notSaved');
  }
  if ((commandId === 'edit.findNext' || commandId === 'edit.findPrev') && !context.findOpen) {
    return t('commandPalette.openFindFirst');
  }
  if (commandId === 'nav.back' && context.canNavigateBack === false) {
    return t('commandPalette.noBackHistory');
  }
  if (commandId === 'nav.forward' && context.canNavigateForward === false) {
    return t('commandPalette.noForwardHistory');
  }
  return null;
}

export function buildCommandPaletteCommands(
  input: BuildCommandPaletteCommandsInput,
): CommandPaletteCommand[] {
  const language = input.language ?? 'zh-CN';
  return COMMANDS.map((command) => {
    const disabledReason = getCommandDisabledReason(command.id, input.context, language);
    const shortcuts = getEffectiveShortcuts(command.id, input.keybindings);
    return {
      id: command.id,
      title: getCommandTitle(command.id, language),
      category: command.category,
      categoryLabel: getCommandCategoryLabel(command.category, language),
      keywords: command.keywords ?? [],
      shortcuts,
      shortcutLabel: shortcuts.join(' / '),
      enabled: disabledReason === null,
      disabledReason,
    };
  });
}

function fuzzySubsequenceScore(text: string, query: string): number | null {
  if (!query) return null;
  const positions: number[] = [];
  let textIndex = 0;
  let queryIndex = 0;
  while (textIndex < text.length && queryIndex < query.length) {
    if (text[textIndex] === query[queryIndex]) {
      positions.push(textIndex);
      queryIndex += 1;
    }
    textIndex += 1;
  }
  if (queryIndex !== query.length) return null;
  const firstIndex = positions[0];
  let consecutive = 0;
  for (let index = 1; index < positions.length; index += 1) {
    if (positions[index] === positions[index - 1] + 1) consecutive += 1;
  }
  const span = positions[positions.length - 1] - firstIndex + 1;
  return (
    400 +
    consecutive * 12 -
    Math.min(firstIndex, 80) * 2 -
    Math.max(0, span - query.length) * 2 +
    (firstIndex === 0 ? 20 : 0)
  );
}

function scoreCommand(command: CommandPaletteCommand, query: string): number | null {
  const title = command.title.toLocaleLowerCase();
  if (title === query) return 1000;
  if (title.startsWith(query)) return 920 - Math.min(title.length - query.length, 80);
  const titleIndex = title.indexOf(query);
  if (titleIndex >= 0) {
    return 820 - Math.min(titleIndex * 4 + (title.length - query.length), 120);
  }
  for (const keyword of command.keywords) {
    const normalizedKeyword = keyword.toLocaleLowerCase();
    if (normalizedKeyword === query) return 800;
    if (normalizedKeyword.startsWith(query)) {
      return 760 - Math.min(normalizedKeyword.length - query.length, 60);
    }
    const keywordIndex = normalizedKeyword.indexOf(query);
    if (keywordIndex >= 0) {
      return 700 - Math.min(keywordIndex * 4 + (normalizedKeyword.length - query.length), 100);
    }
  }
  const category = command.categoryLabel.toLocaleLowerCase();
  if (category === query) return 660;
  if (category.startsWith(query)) return 640;
  if (category.includes(query)) return 620;
  const id = command.id.toLocaleLowerCase();
  if (id === query) return 600;
  if (id.includes(query)) return 580;
  const fuzzyTitle = fuzzySubsequenceScore(title, query);
  if (fuzzyTitle !== null) return fuzzyTitle + 100;
  for (const keyword of command.keywords) {
    const fuzzyKeyword = fuzzySubsequenceScore(keyword.toLocaleLowerCase(), query);
    if (fuzzyKeyword !== null) return fuzzyKeyword;
  }
  return null;
}

export function searchCommandPalette(
  commands: CommandPaletteCommand[],
  query: string,
  limit = COMMAND_PALETTE_RESULT_LIMIT,
): CommandPaletteSearchResult {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const safeLimit = Math.max(1, limit);
  if (!normalizedQuery) {
    const ordered = commands
      .map((command, order) => ({ command, order }))
      .sort((a, b) => {
        const categoryDelta =
          COMMAND_CATEGORY_ORDER.indexOf(a.command.category) -
          COMMAND_CATEGORY_ORDER.indexOf(b.command.category);
        if (categoryDelta !== 0) return categoryDelta;
        if (a.command.enabled !== b.command.enabled) return a.command.enabled ? -1 : 1;
        return a.order - b.order;
      })
      .map((entry) => entry.command);
    return {
      results: ordered.slice(0, safeLimit),
      totalMatches: ordered.length,
      truncated: ordered.length > safeLimit,
    };
  }

  const matches: Array<{ command: CommandPaletteCommand; score: number; order: number }> = [];
  commands.forEach((command, order) => {
    const score = scoreCommand(command, normalizedQuery);
    if (score !== null) matches.push({ command, score, order });
  });
  matches.sort((a, b) => {
    if (a.command.enabled !== b.command.enabled) return a.command.enabled ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    const categoryDelta =
      COMMAND_CATEGORY_ORDER.indexOf(a.command.category) -
      COMMAND_CATEGORY_ORDER.indexOf(b.command.category);
    if (categoryDelta !== 0) return categoryDelta;
    return a.order - b.order;
  });

  return {
    results: matches.slice(0, safeLimit).map((match) => match.command),
    totalMatches: matches.length,
    truncated: matches.length > safeLimit,
  };
}
