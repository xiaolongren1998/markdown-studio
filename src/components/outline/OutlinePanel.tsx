import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, ListTree, X } from 'lucide-react';
import type { OutlineItem } from '../../core/markdown/outline';
import { buildOutlineTree, type OutlineTreeNode } from '../../core/markdown/outlineTree';

interface OutlinePanelProps {
  width: number;
  items: OutlineItem[];
  onSelectHeading: (item: OutlineItem) => void;
  onClose: () => void;
}

interface OutlineTreeProps {
  nodes: OutlineTreeNode[];
  collapsedIds: Set<string>;
  onToggle: (id: string) => void;
  onSelectHeading: (item: OutlineItem) => void;
}

function OutlineTree({
  nodes,
  collapsedIds,
  onToggle,
  onSelectHeading,
}: OutlineTreeProps) {
  return (
    <ul className="outline-list">
      {nodes.map(({ item, children }) => {
        const hasChildren = children.length > 0;
        const collapsed = collapsedIds.has(item.id);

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
                className="outline-item"
                title={`跳转到第 ${item.line} 行`}
                onClick={() => onSelectHeading(item)}
              >
                <span className="outline-level">H{item.level}</span>
                <span className="outline-text">{item.text}</span>
              </button>
            </div>
            {hasChildren && !collapsed && (
              <OutlineTree
                nodes={children}
                collapsedIds={collapsedIds}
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

export function OutlinePanel({ width, items, onSelectHeading, onClose }: OutlinePanelProps) {
  const tree = useMemo(() => buildOutlineTree(items), [items]);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const validIds = new Set(items.map((item) => item.id));
    setCollapsedIds((current) => {
      const next = new Set(Array.from(current).filter((id) => validIds.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [items]);

  const handleToggle = (id: string) => {
    setCollapsedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <aside className="side-panel right-panel" style={{ width }} aria-label="文档大纲">
      <div className="panel-header">
        <span className="panel-title">文档大纲</span>
        <button type="button" className="panel-close-btn" onClick={onClose} title="隐藏大纲">
          <X size={14} />
        </button>
      </div>

      <div className="panel-body">
        {items.length === 0 ? (
          <div className="empty-panel-hint">
            <ListTree size={20} strokeWidth={1.5} />
            <p>暂无标题结构，输入 # 标题后将在此生成大纲。</p>
          </div>
        ) : (
          <OutlineTree
            nodes={tree}
            collapsedIds={collapsedIds}
            onToggle={handleToggle}
            onSelectHeading={onSelectHeading}
          />
        )}
      </div>
    </aside>
  );
}
