import type { LucideIcon } from 'lucide-react';

export interface ContextMenuAction {
  kind: 'action';
  id: string;
  label: string;
  icon?: LucideIcon;
  shortcut?: string;
  disabled?: boolean;
  danger?: boolean;
  checked?: boolean;
  onSelect: () => void;
}

export interface ContextMenuSeparator {
  kind: 'separator';
  id: string;
}

export interface ContextMenuHeading {
  kind: 'heading';
  id: string;
  label: string;
}

export type ContextMenuItem = ContextMenuAction | ContextMenuSeparator | ContextMenuHeading;

export interface ContextMenuState {
  x: number;
  y: number;
  items: ContextMenuItem[];
}

export interface ContextMenuBounds {
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  margin?: number;
}

export function clampContextMenuPosition(
  x: number,
  y: number,
  { width, height, viewportWidth, viewportHeight, margin = 8 }: ContextMenuBounds,
): { left: number; top: number } {
  const maxLeft = Math.max(margin, viewportWidth - width - margin);
  const maxTop = Math.max(margin, viewportHeight - height - margin);
  return {
    left: Math.min(Math.max(margin, x), maxLeft),
    top: Math.min(Math.max(margin, y), maxTop),
  };
}

export function getEnabledActionIndices(items: ContextMenuItem[]): number[] {
  return items.reduce<number[]>((indices, item, index) => {
    if (item.kind === 'action' && !item.disabled) indices.push(index);
    return indices;
  }, []);
}
