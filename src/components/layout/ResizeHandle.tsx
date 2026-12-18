import { useRef } from 'react';
import type React from 'react';

interface ResizeHandleProps {
  direction: 'left' | 'right';
  onResize: (deltaX: number) => void;
}

export function ResizeHandle({ direction, onResize }: ResizeHandleProps) {
  const onResizeRef = useRef(onResize);
  onResizeRef.current = onResize;

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    let lastX = event.clientX;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onPointerMove = (moveEvent: PointerEvent) => {
      const delta = moveEvent.clientX - lastX;
      if (delta === 0) return;
      lastX = moveEvent.clientX;
      onResizeRef.current(direction === 'left' ? delta : -delta);
    };

    const onPointerUp = () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  };

  return (
    <div
      className="resize-handle"
      role="separator"
      aria-orientation="vertical"
      onPointerDown={handlePointerDown}
    />
  );
}
