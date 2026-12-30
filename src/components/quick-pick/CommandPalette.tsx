import { Command } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  COMMAND_PALETTE_RESULT_LIMIT,
  searchCommandPalette,
  type CommandPaletteCommand,
} from '../../features/commandPalette/commandPalette';
import { getFuzzyHighlightSegments } from '../../utils/fuzzyHighlight';
import { useI18n } from '../../i18n/useI18n';
import { QuickPick, type QuickPickItem } from './QuickPick';

export interface CommandPaletteProps {
  commands: CommandPaletteCommand[];
  onExecute: (commandId: string) => void;
  onClose: () => void;
}

export function CommandPalette({ commands, onExecute, onClose }: CommandPaletteProps) {
  const { t } = useI18n();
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
      ariaLabel={t('commandPalette.aria')}
      inputLabel={t('commandPalette.inputLabel')}
      placeholder={t('commandPalette.placeholder')}
      query={query}
      onQueryChange={setQuery}
      items={items}
      onSelect={handleSelect}
      onClose={onClose}
      emptyMessage={
        trimmedQuery
          ? t('commandPalette.emptyMatch', { query: trimmedQuery })
          : t('commandPalette.empty')
      }
      footer={
        <>
          {search.truncated && (
            <div className="quick-pick-notices" role="status">
              <span className="quick-pick-notice">
                {t('commandPalette.truncated', {
                  limit: COMMAND_PALETTE_RESULT_LIMIT,
                  total: search.totalMatches,
                })}
              </span>
            </div>
          )}
          <div className="quick-pick-keys" aria-hidden="true">
            <span>{t('picker.selectHint')}</span>
            <span>{t('commandPalette.runHint')}</span>
            <span>{t('picker.closeHint')}</span>
          </div>
        </>
      }
    />
  );
}
