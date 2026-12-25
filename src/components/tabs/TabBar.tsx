import { Plus, X } from 'lucide-react';
import type { TabDocument } from '../../stores/documentStore';

interface TabBarProps {
  tabs: TabDocument[];
  activeTabId: string;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onNewTab: () => void;
}

export function TabBar({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onNewTab,
}: TabBarProps) {
  return (
    <div className="tab-bar" role="tablist" aria-label="文档标签页" data-context-menu="tab-blank">
      <div className="tab-list">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              className={`tab-item ${isActive ? 'active' : ''}`}
              title={`${tab.filePath ?? tab.fileName}${tab.externalModified ? '（磁盘文件已在外部修改）' : ''}`}
              data-context-menu="tab"
              data-tab-id={tab.id}
              onClick={() => onSelectTab(tab.id)}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  onCloseTab(tab.id);
                }
              }}
            >
              <span className="tab-title">
                {tab.fileName}
                {tab.dirty ? ' •' : ''}
                {tab.externalModified ? ' !' : ''}
              </span>
              <button
                type="button"
                className="tab-close-btn"
                title="关闭标签页 (Ctrl+W)"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseTab(tab.id);
                }}
              >
                <X size={12} />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="tab-new-btn"
        title="新建标签页 (Ctrl+N)"
        onClick={onNewTab}
      >
        <Plus size={14} />
      </button>
    </div>
  );
}
