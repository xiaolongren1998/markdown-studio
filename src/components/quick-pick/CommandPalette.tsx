import { Command } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  COMMAND_PALETTE_RESULT_LIMIT,
  searchCommandPalette,
  type CommandPaletteCommand,
} from '../../features/commandPalette/commandPalette';
import { getFuzzyHighlightSegments } from '../../utils/fuzzyHighlight';
import { QuickPick, type QuickPickItem } from './QuickPick';

export interface CommandPaletteProps {
  commands: CommandPaletteCommand[];
  onExecute: (commandId: string) => void;
  onClose: () => void;
}

export function CommandPalette({ commands, onExecute, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState('');

  const trimmedQuery = query.trim();
  const search = useMemo(
    () => searchCommandPalette(commands, query),
    [commands, query],
  );

  const items = useMemo<QuickPickItem[]>(() => {
    let previousGroup: string | undefined;
    return search.results.map((command) => {
      const group = trimmedQuery ? undefined : command.categoryLabel;
      const showGroup = group && group !== previousGroup ? group : undefined;
      previousGroup = group;
      return {
        id: command.id,
        label: getFuzzyHighlightSegments(command.title, trimmedQuery),
        group: showGroup,
        badges: trimmedQuery ? [command.categoryLabel] : undefined,
        shortcut: command.shortcutLabel || undefined,
        disabled: !command.enabled,
        disabledHint: command.disabledReason ?? undefined,
        icon: <Command size={14} aria-hidden="true" />,
      };
    });
  }, [search.results, trimmedQuery]);

  const handleSelect = (item: QuickPickItem) => {
    if (item.disabled) return;
    onExecute(item.id);
  };

  return (
    <QuickPick
      ariaLabel="命令面板"
      inputLabel="命令面板：输入命令名称、关键词或分类"
      placeholder="输入命令名称、关键词或分类..."
      query={query}
      onQueryChange={setQuery}
      items={items}
      onSelect={handleSelect}
      onClose={onClose}
      emptyMessage={trimmedQuery ? `没有匹配“${trimmedQuery}”的命令` : '暂无可执行的命令'}
      footer={
        <>
          {search.truncated && (
            <div className="quick-pick-notices" role="status">
              <span className="quick-pick-notice">
                匹配命令过多，仅显示前 {COMMAND_PALETTE_RESULT_LIMIT} 项（共 {search.totalMatches} 项）
              </span>
            </div>
          )}
          <div className="quick-pick-keys" aria-hidden="true">
            <span>↑↓ 选择</span>
            <span>Enter 执行</span>
            <span>Esc 关闭</span>
          </div>
        </>
      }
    />
  );
}
