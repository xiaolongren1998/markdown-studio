import { FileText } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { FileTreeNode } from '../../services/file-service/fileService';
import {
  buildQuickOpenEntries,
  getQuickOpenHighlights,
  QUICK_OPEN_MAX_WORKSPACE_FILES,
  QUICK_OPEN_RESULT_LIMIT,
  searchQuickOpen,
  type QuickOpenEntry,
  type QuickOpenTabLike,
} from '../../features/quickOpen/quickOpen';
import { QuickPick, type QuickPickItem } from './QuickPick';
import { useI18n } from '../../i18n/useI18n';

export interface QuickOpenProps {
  workspaceTree: FileTreeNode[];
  workspaceRoot: string;
  recentFiles: string[];
  tabs: QuickOpenTabLike[];
  activeTabId: string;
  onSelect: (entry: QuickOpenEntry) => void;
  onClose: () => void;
}

function directoryOfRelativePath(relativePath: string, fileName: string): string {
  const suffix = `/${fileName}`;
  if (relativePath.toLocaleLowerCase().endsWith(suffix.toLocaleLowerCase())) {
    return relativePath.slice(0, -suffix.length);
  }
  return '';
}

export function QuickOpen({
  workspaceTree,
  workspaceRoot,
  recentFiles,
  tabs,
  activeTabId,
  onSelect,
  onClose,
}: QuickOpenProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');

  const entrySet = useMemo(
    () =>
      buildQuickOpenEntries({
        workspaceTree,
        workspaceRoot,
        recentFiles,
        tabs,
        activeTabId,
      }),
    [activeTabId, recentFiles, tabs, workspaceRoot, workspaceTree],
  );

  const search = useMemo(
    () => searchQuickOpen(entrySet.entries, query),
    [entrySet.entries, query],
  );

  const entryByPath = useMemo(
    () => new Map(search.results.map((entry) => [entry.path, entry])),
    [search.results],
  );

  const items = useMemo<QuickPickItem[]>(
    () =>
      search.results.map((entry) => {
        const directory = directoryOfRelativePath(entry.relativePath, entry.fileName);
        const badges: string[] = [];
        if (entry.isActiveTab) badges.push(t('quickOpen.badgeCurrent'));
        else if (entry.isOpen) badges.push(t('quickOpen.badgeOpen'));
        if (entry.recentIndex !== null && !entry.isOpen) badges.push(t('quickOpen.badgeRecent'));
        return {
          id: entry.path,
          label: getQuickOpenHighlights(entry.fileName, query),
          description: directory ? getQuickOpenHighlights(directory, query) : undefined,
          descriptionTitle: entry.path,
          badges,
          icon: <FileText size={14} aria-hidden="true" />,
        };
      }),
    [query, search.results, t],
  );

  const handleSelectItem = (item: QuickPickItem) => {
    const entry = entryByPath.get(item.id);
    if (entry) onSelect(entry);
  };

  const trimmedQuery = query.trim();
  const emptyMessage = trimmedQuery
    ? t('quickOpen.noMatch', { query: trimmedQuery })
    : !workspaceRoot && search.totalMatches === 0
      ? t('quickOpen.emptyNoRecent')
      : t('quickOpen.empty');

  const notices: string[] = [];
  if (!workspaceRoot) {
    notices.push(t('quickOpen.noWorkspaceNotice'));
  }
  if (entrySet.workspaceTruncated) {
    notices.push(t('quickOpen.workspaceTruncated', { limit: QUICK_OPEN_MAX_WORKSPACE_FILES }));
  }
  if (search.truncated) {
    notices.push(
      t('quickOpen.truncated', {
        limit: QUICK_OPEN_RESULT_LIMIT,
        total: search.totalMatches,
      }),
    );
  }

  return (
    <QuickPick
      ariaLabel={t('quickOpen.aria')}
      inputLabel={t('quickOpen.inputLabel')}
      placeholder={t('quickOpen.placeholder')}
      query={query}
      onQueryChange={setQuery}
      items={items}
      onSelect={handleSelectItem}
      onClose={onClose}
      emptyMessage={emptyMessage}
      footer={
        <>
          {notices.length > 0 && (
            <div className="quick-pick-notices" role="status">
              {notices.map((notice) => (
                <span key={notice} className="quick-pick-notice">
                  {notice}
                </span>
              ))}
            </div>
          )}
          <div className="quick-pick-keys" aria-hidden="true">
            <span>{t('picker.selectHint')}</span>
            <span>{t('quickOpen.openHint')}</span>
            <span>{t('picker.closeHint')}</span>
          </div>
        </>
      }
    />
  );
}
