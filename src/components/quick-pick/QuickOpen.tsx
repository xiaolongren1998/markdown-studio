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
        if (entry.isActiveTab) badges.push('当前标签');
        else if (entry.isOpen) badges.push('已打开');
        if (entry.recentIndex !== null && !entry.isOpen) badges.push('最近');
        return {
          id: entry.path,
          label: getQuickOpenHighlights(entry.fileName, query),
          description: directory ? getQuickOpenHighlights(directory, query) : undefined,
          descriptionTitle: entry.path,
          badges,
          icon: <FileText size={14} aria-hidden="true" />,
        };
      }),
    [query, search.results],
  );

  const handleSelectItem = (item: QuickPickItem) => {
    const entry = entryByPath.get(item.id);
    if (entry) onSelect(entry);
  };

  const trimmedQuery = query.trim();
  const emptyMessage = trimmedQuery
    ? `没有匹配“${trimmedQuery}”的文档`
    : !workspaceRoot && search.totalMatches === 0
      ? '暂无当前标签或最近文档'
      : '没有可打开的文档';

  const notices: string[] = [];
  if (!workspaceRoot) {
    notices.push('未打开工作目录，仅显示当前标签与最近文档');
  }
  if (entrySet.workspaceTruncated) {
    notices.push(
      `工作区文件超过 ${QUICK_OPEN_MAX_WORKSPACE_FILES} 个，仅索引前 ${QUICK_OPEN_MAX_WORKSPACE_FILES} 个`,
    );
  }
  if (search.truncated) {
    notices.push(
      `匹配结果过多，仅显示前 ${QUICK_OPEN_RESULT_LIMIT} 项（共 ${search.totalMatches} 项）`,
    );
  }

  return (
    <QuickPick
      ariaLabel="快速打开"
      inputLabel="快速打开：输入文件名或路径"
      placeholder="输入文件名或路径片段..."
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
            <span>↑↓ 选择</span>
            <span>Enter 打开</span>
            <span>Esc 关闭</span>
          </div>
        </>
      }
    />
  );
}
