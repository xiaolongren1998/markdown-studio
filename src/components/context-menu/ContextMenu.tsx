import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import {
  clampContextMenuPosition,
  getEnabledActionIndices,
  type ContextMenuState,
} from './contextMenuModel';
import { useI18n } from '../../i18n/useI18n';

interface ContextMenuProps {
  menu: ContextMenuState | null;
  onClose: () => void;
}

export function ContextMenu({ menu, onClose }: ContextMenuProps) {
  const { t } = useI18n();
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const restoreFocusRef = useRef(false);
  const enabledIndices = useMemo(
    () => getEnabledActionIndices(menu?.items ?? []),
    [menu],
  );

  useLayoutEffect(() => {
    if (!menu) {
      setPosition(null);
      setActiveIndex(-1);
      if (restoreFocusRef.current) {
        restoreFocusRef.current = false;
        const previous = previousFocusRef.current;
        if (previous?.isConnected) previous.focus({ preventScroll: true });
      }
      previousFocusRef.current = null;
      return;
    }
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const element = menuRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    setPosition(
      clampContextMenuPosition(menu.x, menu.y, {
        width: rect.width,
        height: rect.height,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      }),
    );
    setActiveIndex(-1);
    element.focus({ preventScroll: true });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        restoreFocusRef.current = true;
        onClose();
        return;
      }
      if (event.key === 'Tab') {
        onClose();
        return;
      }
      if (enabledIndices.length === 0) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        const current = enabledIndices.indexOf(activeIndex);
        const next = current === -1
          ? (direction > 0 ? 0 : enabledIndices.length - 1)
          : (current + direction + enabledIndices.length) % enabledIndices.length;
        setActiveIndex(enabledIndices[next]);
        return;
      }
      if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        setActiveIndex(
          event.key === 'Home'
            ? enabledIndices[0]
            : enabledIndices[enabledIndices.length - 1],
        );
        return;
      }
      if ((event.key === 'Enter' || event.key === ' ') && activeIndex >= 0) {
        event.preventDefault();
        const item = menu.items[activeIndex];
        if (item?.kind === 'action' && !item.disabled) {
          const previous = previousFocusRef.current;
          restoreFocusRef.current = false;
          if (previous?.isConnected) previous.focus({ preventScroll: true });
          onClose();
          item.onSelect();
        }
      }
    };

    window.addEventListener('mousedown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', onClose);
    window.addEventListener('blur', onClose);
    window.addEventListener('scroll', onClose, true);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('blur', onClose);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [menu, activeIndex, enabledIndices, onClose]);

  if (!menu) return null;

  return (
    <div
      ref={menuRef}
      className="context-menu"
      role="menu"
      aria-label={t('contextMenu.aria')}
      aria-activedescendant={
        activeIndex >= 0 ? `context-menu-item-${activeIndex}` : undefined
      }
      tabIndex={-1}
      style={{ left: position?.left ?? menu.x, top: position?.top ?? menu.y }}
    >
      {menu.items.map((item, index) => {
        if (item.kind === 'separator') {
          return <div key={item.id} className="context-menu-separator" role="separator" />;
        }
        if (item.kind === 'heading') {
          return (
            <div key={item.id} className="context-menu-heading" role="presentation">
              {item.label}
            </div>
          );
        }
        const Icon = item.checked ? Check : item.icon;
        return (
          <button
            key={item.id}
            id={`context-menu-item-${index}`}
            type="button"
            role="menuitem"
            aria-disabled={item.disabled ? 'true' : undefined}
            className={`context-menu-item ${index === activeIndex ? 'active' : ''} ${item.danger ? 'danger' : ''}`}
            disabled={item.disabled}
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => setActiveIndex(item.disabled ? -1 : index)}
            onClick={() => {
              const previous = previousFocusRef.current;
              restoreFocusRef.current = false;
              if (previous?.isConnected) previous.focus({ preventScroll: true });
              onClose();
              item.onSelect();
            }}
          >
            <span className="context-menu-item-icon" aria-hidden="true">
              {Icon ? <Icon size={14} /> : null}
            </span>
            <span className="context-menu-item-label">{item.label}</span>
            {item.shortcut && <kbd className="context-menu-item-shortcut">{item.shortcut}</kbd>}
          </button>
        );
      })}
    </div>
  );
}
