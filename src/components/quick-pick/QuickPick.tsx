import { Search } from 'lucide-react';
import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createCompositionTracker, isImeComposition } from '../../utils/keyboard';
import { useI18n } from '../../i18n/useI18n';
import { useDialogFocusTrap } from '../../utils/focusTrap';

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
  shortcut?: string;
  disabled?: boolean;
  disabledHint?: string;
  group?: string;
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

function firstEnabledIndex(items: QuickPickItem[], from = 0): number {
  for (let index = from; index < items.length; index += 1) {
    if (!items[index].disabled) return index;
  }
  return -1;
}

function lastEnabledIndex(items: QuickPickItem[], from = items.length - 1): number {
  for (let index = Math.min(from, items.length - 1); index >= 0; index -= 1) {
    if (!items[index].disabled) return index;
  }
  return -1;
}

function nearestEnabledIndex(items: QuickPickItem[], current: number): number {
  if (items.length === 0) return 0;
  const clamped = Math.max(0, Math.min(current, items.length - 1));
  if (!items[clamped].disabled) return clamped;
  const forward = firstEnabledIndex(items, clamped);
  if (forward !== -1) return forward;
  const backward = lastEnabledIndex(items, clamped);
  return backward === -1 ? 0 : backward;
}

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
  emptyMessage,
  footer,
}: QuickPickProps) {
  const { t } = useI18n();
  const resolvedEmptyMessage = emptyMessage ?? t('quickPick.empty');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const compositionTrackerRef = useRef(createCompositionTracker());
  const listboxId = useId();
  const dialogRef = useDialogFocusTrap(true, onClose, { closeOnEscape: false });

  useEffect(() => {
    compositionTrackerRef.current.reset();
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setActiveIndex(() => {
      if (items.length === 0) return 0;
      const first = firstEnabledIndex(items);
      return first === -1 ? 0 : first;
    });
    // Only reset when the query changes; background item updates keep the selection.
  }, [query]);

  useEffect(() => {
    setActiveIndex((current) => nearestEnabledIndex(items, current));
  }, [items.length]);

  const resolvedActiveIndex =
    items[activeIndex] && !items[activeIndex].disabled ? activeIndex : -1;
  const activeItem = resolvedActiveIndex >= 0 ? items[resolvedActiveIndex] : null;
  const activeItemId = activeItem ? `${listboxId}-option-${resolvedActiveIndex}` : undefined;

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
      let index = Math.max(0, Math.min(current, items.length - 1));
      const direction = delta >= 0 ? 1 : -1;
      let remaining = Math.abs(delta);
      while (remaining > 0) {
        let next = index + direction;
        while (next >= 0 && next < items.length && items[next].disabled) next += direction;
        if (next < 0 || next >= items.length) break;
        index = next;
        remaining -= 1;
      }
      return index;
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
      <div
        ref={dialogRef}
        className="quick-pick-panel"
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        tabIndex={-1}
      >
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
          aria-label={t('quickPick.resultsAria', { label: ariaLabel })}
        >
          {items.length === 0 ? (
            <div className="quick-pick-empty" role="status">
              {resolvedEmptyMessage}
            </div>
          ) : (
            items.map((item, index) => {
              const selected = index === resolvedActiveIndex;
              const showGroup = Boolean(item.group && item.group !== items[index - 1]?.group);
              const showRightSide = Boolean(
                item.disabled || item.shortcut || (item.badges && item.badges.length > 0),
              );
              return (
                <Fragment key={item.id}>
                  {showGroup && (
                    <div className="quick-pick-group" role="presentation">
                      {item.group}
                    </div>
                  )}
                  <div
                    id={`${listboxId}-option-${index}`}
                    role="option"
                    aria-selected={selected}
                    aria-disabled={item.disabled ? 'true' : undefined}
                    data-quick-pick-active={selected ? 'true' : undefined}
                    className={`quick-pick-item ${selected ? 'active' : ''}${
                      item.disabled ? ' disabled' : ''
                    }`}
                    onMouseEnter={() => {
                      if (!item.disabled) setActiveIndex(index);
                    }}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      if (!item.disabled) onSelect(item);
                    }}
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
                    {showRightSide && (
                      <span className="quick-pick-item-badges">
                        {item.badges?.map((badge) => (
                          <span key={badge} className="quick-pick-badge">
                            {badge}
                          </span>
                        ))}
                        {item.disabled && (
                          <span className="quick-pick-badge quick-pick-badge-disabled">
                            {item.disabledHint ?? t('quickPick.disabled')}
                          </span>
                        )}
                        {item.shortcut && <kbd className="quick-pick-shortcut">{item.shortcut}</kbd>}
                      </span>
                    )}
                  </div>
                </Fragment>
              );
            })
          )}
        </div>
        {footer && <div className="quick-pick-footer">{footer}</div>}
      </div>
    </div>
  );
}
