import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Plus, X } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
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
  const { t } = useI18n();
  const handleTabListKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (tabs.length === 0) return;
    const currentIndex = Math.max(
      0,
      tabs.findIndex((tab) => tab.id === activeTabId),
    );
    let nextIndex = -1;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = tabs.length - 1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    onSelectTab(nextTab.id);
    const elements = event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]');
    elements[nextIndex]?.focus({ preventScroll: true });
  };
  return (
    <div
      className="tab-bar"
      role="tablist"
      aria-label={t('tabs.aria')}
      data-context-menu="tab-blank"
      onKeyDown={handleTabListKeyDown}
    >
      <div className="tab-list">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              tabIndex={isActive ? 0 : -1}
              className={`tab-item ${isActive ? 'active' : ''}`}
              title={`${tab.filePath ?? tab.fileName}${tab.externalModified ? t('tabs.externalModified') : ''}`}
              data-context-menu="tab"
              data-tab-id={tab.id}
              onClick={() => onSelectTab(tab.id)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onSelectTab(tab.id);
                }
              }}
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
                title={t('tabs.closeTitle')}
                aria-label={t('tabs.closeTitle')}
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
        title={t('tabs.newTitle')}
        aria-label={t('tabs.newTitle')}
        onClick={onNewTab}
      >
        <Plus size={14} />
      </button>
    </div>
  );
}
