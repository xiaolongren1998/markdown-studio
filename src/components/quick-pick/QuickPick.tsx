import { Search } from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createCompositionTracker, isImeComposition } from '../../utils/keyboard';

export interface QuickPickSegment {
  text: string;
  matched: boolean;
}

export interface QuickPickItem {
  id: string;
  label: QuickPickSegment[];
  description?: QuickPickSegment[];
  descriptionTitle?: string;
  badges?: string[];
  icon?: ReactNode;
}

export interface QuickPickProps {
  ariaLabel: string;
  inputLabel: string;
  placeholder: string;
  query: string;
  onQueryChange: (query: string) => void;
  items: QuickPickItem[];
  onSelect: (item: QuickPickItem) => void;
  onClose: () => void;
  emptyMessage?: string;
  footer?: ReactNode;
}

const PAGE_SIZE = 8;

function renderSegments(segments: QuickPickSegment[]) {
  return segments.map((segment, index) =>
    segment.matched ? (
      <mark key={index} className="quick-pick-match">
        {segment.text}
      </mark>
    ) : (
      <span key={index}>{segment.text}</span>
    ),
  );
}

export function QuickPick({
  ariaLabel,
  inputLabel,
  placeholder,
  query,
  onQueryChange,
  items,
  onSelect,
  onClose,
  emptyMessage = '无匹配项',
  footer,
}: QuickPickProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const compositionTrackerRef = useRef(createCompositionTracker());
  const listboxId = useId();

  useEffect(() => {
    compositionTrackerRef.current.reset();
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    setActiveIndex((current) => {
      if (items.length === 0) return 0;
      return Math.min(current, items.length - 1);
    });
  }, [items.length]);

  const activeItem = items[activeIndex] ? items[activeIndex] : null;
  const activeItemId = activeItem ? `${listboxId}-option-${activeIndex}` : undefined;

  useEffect(() => {
    if (!activeItemId) return;
    const container = listRef.current;
    if (!container) return;
    const element = container.querySelector<HTMLElement>('[data-quick-pick-active="true"]');
    if (element && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'nearest' });
    }
  }, [activeItemId, items]);

  const moveActive = (delta: number) => {
    setActiveIndex((current) => {
      if (items.length === 0) return 0;
      return Math.max(0, Math.min(current + delta, items.length - 1));
    });
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (isImeComposition(event.nativeEvent) || compositionTrackerRef.current.isComposing()) {
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        moveActive(1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        moveActive(-1);
        break;
      case 'PageDown':
        event.preventDefault();
        moveActive(PAGE_SIZE);
        break;
      case 'PageUp':
        event.preventDefault();
        moveActive(-PAGE_SIZE);
        break;
      case 'Enter':
        event.preventDefault();
        if (activeItem) onSelect(activeItem);
        break;
      case 'Escape':
        event.preventDefault();
        onClose();
        break;
      default:
        break;
    }
  };

  const handleBackdropMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

  return (
    <div className="quick-pick-overlay" onMouseDown={handleBackdropMouseDown}>
      <div className="quick-pick-panel" role="dialog" aria-modal="true" aria-label={ariaLabel}>
        <div className="quick-pick-input-row">
          <Search size={15} aria-hidden="true" />
          <input
            ref={inputRef}
            className="quick-pick-input"
            type="text"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={handleKeyDown}
            onCompositionStart={() => compositionTrackerRef.current.handleStart()}
            onCompositionEnd={() => compositionTrackerRef.current.handleEnd()}
            placeholder={placeholder}
            aria-label={inputLabel}
            role="combobox"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={activeItemId}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <div
          ref={listRef}
          id={listboxId}
          className="quick-pick-list"
          role="listbox"
          aria-label={`${ariaLabel}结果`}
        >
          {items.length === 0 ? (
            <div className="quick-pick-empty" role="status">
              {emptyMessage}
            </div>
          ) : (
            items.map((item, index) => {
              const selected = index === activeIndex;
              return (
                <div
                  key={item.id}
                  id={`${listboxId}-option-${index}`}
                  role="option"
                  aria-selected={selected}
                  data-quick-pick-active={selected ? 'true' : undefined}
                  className={`quick-pick-item ${selected ? 'active' : ''}`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onSelect(item)}
                >
                  {item.icon && (
                    <span className="quick-pick-item-icon" aria-hidden="true">
                      {item.icon}
                    </span>
                  )}
                  <span className="quick-pick-item-main">
                    <span className="quick-pick-item-label">{renderSegments(item.label)}</span>
                    {item.description && item.description.length > 0 && (
                      <span
                        className="quick-pick-item-description"
                        title={item.descriptionTitle}
                      >
                        {renderSegments(item.description)}
                      </span>
                    )}
                  </span>
                  {item.badges && item.badges.length > 0 && (
                    <span className="quick-pick-item-badges">
                      {item.badges.map((badge) => (
                        <span key={badge} className="quick-pick-badge">
                          {badge}
                        </span>
                      ))}
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>
        {footer && <div className="quick-pick-footer">{footer}</div>}
      </div>
    </div>
  );
}
