import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ListTree,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import type { OutlineItem } from '../../core/markdown/outline';
import { buildOutlineTree, type OutlineTreeNode } from '../../core/markdown/outlineTree';
import {
  ALL_OUTLINE_LEVELS,
  OUTLINE_LEVELS,
  collapseAllOutlineItems,
  collectCollapsibleOutlineIds,
  expandAllOutlineItems,
  filterOutlineItems,
  getOutlineAncestorIds,
  getOutlineDepthMap,
  highlightOutlineText,
  normalizeOutlineVisibleLevels,
  pruneOutlineCollapsedIds,
} from '../../features/outline/outlineView';
import { isImeComposition } from '../../utils/keyboard';

interface OutlinePanelProps {
  width: number;
  documentKey: string;
  items: OutlineItem[];
  activeHeadingId?: string | null;
  visibleLevels: readonly number[];
  onChangeVisibleLevels: (levels: number[]) => void;
  onSelectHeading: (item: OutlineItem) => void;
  onClose: () => void;
}

interface OutlineTreeProps {
  nodes: OutlineTreeNode[];
  collapsedIds: Set<string>;
  activeHeadingId: string | null;
  activeAncestorIds: Set<string>;
  filterQuery: string;
  onToggle: (id: string) => void;
  onSelectHeading: (item: OutlineItem) => void;
}

function renderOutlineText(text: string, filterQuery: string) {
  const segments = highlightOutlineText(text, filterQuery);
  if (segments.length === 0) return text;
  if (segments.length === 1 && !segments[0].matched) return text;
  return segments.map((segment, index) =>
    segment.matched ? (
      <mark className="outline-match" key={`m-${index}`}>
        {segment.text}
      </mark>
    ) : (
      <span key={`t-${index}`}>{segment.text}</span>
    ),
  );
}

function OutlineTree({
  nodes,
  collapsedIds,
  activeHeadingId,
  activeAncestorIds,
  filterQuery,
  onToggle,
  onSelectHeading,
}: OutlineTreeProps) {
  return (
    <ul className="outline-list">
      {nodes.map(({ item, children }) => {
        const hasChildren = children.length > 0;
        const collapsed = collapsedIds.has(item.id);
        const isActive = item.id === activeHeadingId;
        const containsActive = collapsed && activeAncestorIds.has(item.id);

        return (
          <li key={item.id} className="outline-node">
            <div className="outline-row">
              {hasChildren ? (
                <button
                  type="button"
                  className="outline-toggle"
                  aria-label={`${collapsed ? '展开' : '折叠'}：${item.text}`}
                  aria-expanded={!collapsed}
                  onClick={() => onToggle(item.id)}
                >
                  {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                </button>
              ) : (
                <span className="outline-toggle-placeholder" aria-hidden="true" />
              )}
              <button
                type="button"
                className={`outline-item${isActive ? ' active' : ''}${containsActive ? ' contains-active' : ''}`}
                title={`跳转到第 ${item.line} 行`}
                aria-current={isActive ? 'location' : undefined}
                onClick={() => onSelectHeading(item)}
              >
                <span className="outline-level">H{item.level}</span>
                <span className="outline-text">{renderOutlineText(item.text, filterQuery)}</span>
              </button>
            </div>
            {hasChildren && !collapsed && (
              <OutlineTree
                nodes={children}
                collapsedIds={collapsedIds}
                activeHeadingId={activeHeadingId}
                activeAncestorIds={activeAncestorIds}
                filterQuery={filterQuery}
                onToggle={onToggle}
                onSelectHeading={onSelectHeading}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function OutlinePanel({
  width,
  documentKey,
  items,
  activeHeadingId = null,
  visibleLevels,
  onChangeVisibleLevels,
  onSelectHeading,
  onClose,
}: OutlinePanelProps) {
  const [filterQuery, setFilterQuery] = useState('');
  const [collapsedByDocument, setCollapsedByDocument] = useState<Record<string, Set<string>>>({});
  const listRef = useRef<HTMLDivElement | null>(null);
  const filterInputRef = useRef<HTMLInputElement | null>(null);

  const normalizedLevels = useMemo(
    () => normalizeOutlineVisibleLevels([...visibleLevels]),
    [visibleLevels],
  );
  const levelSet = useMemo(() => new Set(normalizedLevels), [normalizedLevels]);
  const levelFilteredItems = useMemo(
    () => filterOutlineItems(items, { visibleLevels: levelSet }),
    [items, levelSet],
  );
  const queryActive = filterQuery.trim().length > 0;
  const visibleItems = useMemo(
    () => filterOutlineItems(levelFilteredItems, { query: filterQuery }),
    [filterQuery, levelFilteredItems],
  );
  const tree = useMemo(() => buildOutlineTree(visibleItems), [visibleItems]);
  const flatDepths = useMemo(() => getOutlineDepthMap(levelFilteredItems), [levelFilteredItems]);
  const collapsedIds = useMemo(
    () => collapsedByDocument[documentKey] ?? new Set<string>(),
    [collapsedByDocument, documentKey],
  );
  const collapsibleIds = useMemo(
    () => collectCollapsibleOutlineIds(levelFilteredItems),
    [levelFilteredItems],
  );

  const resolvedActiveHeadingId = useMemo(() => {
    if (!activeHeadingId) return null;
    return items.some((item) => item.id === activeHeadingId) ? activeHeadingId : null;
  }, [activeHeadingId, items]);
  const activeAncestorIds = useMemo(
    () =>
      resolvedActiveHeadingId
        ? new Set(getOutlineAncestorIds(levelFilteredItems, resolvedActiveHeadingId))
        : new Set<string>(),
    [levelFilteredItems, resolvedActiveHeadingId],
  );

  useEffect(() => {
    setFilterQuery('');
  }, [documentKey]);

  useEffect(() => {
    setCollapsedByDocument((previous) => {
      const current = previous[documentKey];
      if (!current) return previous;
      const pruned = pruneOutlineCollapsedIds(current, items);
      if (pruned.size === current.size) return previous;
      return { ...previous, [documentKey]: pruned };
    });
  }, [documentKey, items]);

  useEffect(() => {
    const element = listRef.current?.querySelector<HTMLElement>('.outline-item.active');
    if (element && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'nearest' });
    }
  }, [resolvedActiveHeadingId, filterQuery, collapsedByDocument, documentKey]);

  const updateCollapsed = (updater: (current: Set<string>) => Set<string>) => {
    setCollapsedByDocument((previous) => {
      const current = previous[documentKey] ?? new Set<string>();
      return { ...previous, [documentKey]: updater(current) };
    });
  };

  const handleToggle = (id: string) => {
    updateCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allCollapsed =
    collapsibleIds.length > 0 && collapsibleIds.every((id) => collapsedIds.has(id));
  const noneCollapsed =
    collapsibleIds.length === 0 || collapsibleIds.every((id) => !collapsedIds.has(id));

  const handleCollapseAll = () => {
    updateCollapsed(() => collapseAllOutlineItems(levelFilteredItems));
  };

  const handleExpandAll = () => {
    updateCollapsed(() => expandAllOutlineItems());
  };

  const handleToggleLevel = (level: number) => {
    const next = new Set(normalizedLevels);
    if (next.has(level)) next.delete(level);
    else next.add(level);
    onChangeVisibleLevels(Array.from(next).sort((left, right) => left - right));
  };

  const handleListKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (
      event.key !== 'ArrowDown' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (!target || !target.classList.contains('outline-item')) return;
    const buttons = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>('.outline-item') ?? [],
    );
    const index = buttons.indexOf(target as HTMLButtonElement);
    if (index < 0 || buttons.length === 0) return;
    event.preventDefault();
    let nextIndex = index;
    if (event.key === 'ArrowDown') nextIndex = Math.min(buttons.length - 1, index + 1);
    else if (event.key === 'ArrowUp') nextIndex = Math.max(0, index - 1);
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = buttons.length - 1;
    buttons[nextIndex]?.focus();
  };

  const handleClearFilter = () => {
    setFilterQuery('');
    filterInputRef.current?.focus();
  };

  const renderBody = () => {
    if (items.length === 0) {
      return (
        <div className="empty-panel-hint">
          <ListTree size={20} strokeWidth={1.5} />
          <p>暂无标题结构，输入 # 标题后将在此生成大纲。</p>
        </div>
      );
    }
    if (visibleItems.length === 0) {
      if (levelFilteredItems.length === 0) {
        return (
          <div className="empty-panel-hint">
            <ListTree size={20} strokeWidth={1.5} />
            <p>当前层级筛选隐藏了全部标题。</p>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => onChangeVisibleLevels([...ALL_OUTLINE_LEVELS])}
            >
              显示全部层级
            </button>
          </div>
        );
      }
      return (
        <div className="empty-panel-hint">
          <Search size={20} strokeWidth={1.5} />
          <p>未找到匹配的标题。</p>
          <button type="button" className="secondary-btn" onClick={handleClearFilter}>
            清空筛选
          </button>
        </div>
      );
    }
    return (
      <div ref={listRef} onKeyDown={handleListKeyDown}>
        {queryActive ? (
          <ul className="outline-list outline-flat-list">
            {visibleItems.map((item) => {
              const isActive = item.id === resolvedActiveHeadingId;
              return (
                <li key={item.id} className="outline-node">
                  <div className="outline-row">
                    <span
                      className="outline-toggle-placeholder"
                      style={{ width: `${(flatDepths.get(item.id) ?? 0) * 10}px`, flexBasis: `${(flatDepths.get(item.id) ?? 0) * 10}px` }}
                      aria-hidden="true"
                    />
                    <button
                      type="button"
                      className={`outline-item${isActive ? ' active' : ''}`}
                      title={`跳转到第 ${item.line} 行`}
                      aria-current={isActive ? 'location' : undefined}
                      onClick={() => onSelectHeading(item)}
                    >
                      <span className="outline-level">H{item.level}</span>
                      <span className="outline-text">
                        {renderOutlineText(item.text, filterQuery)}
                      </span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <OutlineTree
            nodes={tree}
            collapsedIds={collapsedIds}
            activeHeadingId={resolvedActiveHeadingId}
            activeAncestorIds={activeAncestorIds}
            filterQuery={filterQuery}
            onToggle={handleToggle}
            onSelectHeading={onSelectHeading}
          />
        )}
      </div>
    );
  };

  const filterActive = queryActive || normalizedLevels.length !== OUTLINE_LEVELS.length;

  return (
    <aside className="side-panel right-panel" style={{ width }} aria-label="文档大纲">
      <div className="panel-header">
        <span className="panel-title">文档大纲</span>
        <div className="panel-header-actions">
          <button
            type="button"
            className="panel-close-btn"
            onClick={handleCollapseAll}
            disabled={queryActive || collapsibleIds.length === 0 || allCollapsed}
            title="全部折叠"
            aria-label="全部折叠"
          >
            <ChevronsDownUp size={14} />
          </button>
          <button
            type="button"
            className="panel-close-btn"
            onClick={handleExpandAll}
            disabled={queryActive || collapsibleIds.length === 0 || noneCollapsed}
            title="全部展开"
            aria-label="全部展开"
          >
            <ChevronsUpDown size={14} />
          </button>
          <button type="button" className="panel-close-btn" onClick={onClose} title="隐藏大纲">
            <X size={15} />
          </button>
        </div>
      </div>

      {items.length > 0 && (
        <div className="outline-toolbar">
          <div className="outline-filter-box">
            <Search size={13} />
            <input
              ref={filterInputRef}
              type="text"
              value={filterQuery}
              placeholder="筛选标题..."
              aria-label="筛选大纲标题"
              onChange={(event) => setFilterQuery(event.target.value)}
              onKeyDown={(event) => {
                if (isImeComposition(event.nativeEvent)) return;
                if (event.key === 'Escape' && filterQuery) {
                  event.preventDefault();
                  setFilterQuery('');
                  return;
                }
                if (event.key === 'Enter' && queryActive) {
                  const target = visibleItems[0];
                  if (target) {
                    event.preventDefault();
                    onSelectHeading(target);
                  }
                }
              }}
            />
            {filterQuery && (
              <button
                type="button"
                className="outline-filter-clear"
                title="清空筛选 (Esc)"
                aria-label="清空标题筛选"
                onClick={handleClearFilter}
              >
                <XCircle size={13} />
              </button>
            )}
          </div>
          <div className="outline-level-filter" role="group" aria-label="标题层级筛选">
            {OUTLINE_LEVELS.map((level) => {
              const active = levelSet.has(level);
              return (
                <button
                  key={level}
                  type="button"
                  className={`outline-level-toggle${active ? ' active' : ''}`}
                  aria-pressed={active}
                  title={`${active ? '隐藏' : '显示'} H${level}`}
                  onClick={() => handleToggleLevel(level)}
                >
                  H{level}
                </button>
              );
            })}
            <button
              type="button"
              className="outline-level-all"
              title="显示全部层级"
              disabled={normalizedLevels.length === OUTLINE_LEVELS.length}
              onClick={() => onChangeVisibleLevels([...ALL_OUTLINE_LEVELS])}
            >
              全部
            </button>
          </div>
          {filterActive && (
            <div className="outline-filter-summary" role="status">
              显示 {visibleItems.length} / {items.length} 个标题
            </div>
          )}
        </div>
      )}

      <div className="panel-body">{renderBody()}</div>
    </aside>
  );
}
