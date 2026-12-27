import { useCallback, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';

export const LEFT_DEFAULT_WIDTH = 380;
export const RIGHT_DEFAULT_WIDTH = 380;
export const PANEL_MIN_WIDTH = 280;
export const FEED_MIN_WIDTH = 360;
export const HANDLE_WIDTH = 6;
export const RIGHT_COLLAPSED_WIDTH = 56;

export function clampPanelWidths(
  leftDesired: number,
  rightDesired: number,
  viewportWidth: number,
  rightCollapsed: boolean
): { left: number; right: number; maxPanel: number } {
  const maxPanel = Math.max(PANEL_MIN_WIDTH, Math.floor(viewportWidth * 0.4));
  const handlesTotal = HANDLE_WIDTH * (rightCollapsed ? 1 : 2);
  const availableForPanels = Math.max(
    PANEL_MIN_WIDTH + (rightCollapsed ? RIGHT_COLLAPSED_WIDTH : PANEL_MIN_WIDTH),
    viewportWidth - handlesTotal - FEED_MIN_WIDTH
  );

  let left = Math.min(maxPanel, Math.max(PANEL_MIN_WIDTH, Math.round(leftDesired)));
  let right = rightCollapsed
    ? RIGHT_COLLAPSED_WIDTH
    : Math.min(maxPanel, Math.max(PANEL_MIN_WIDTH, Math.round(rightDesired)));

  if (rightCollapsed) {
    left = Math.min(left, Math.max(PANEL_MIN_WIDTH, availableForPanels - RIGHT_COLLAPSED_WIDTH));
    return { left, right: RIGHT_COLLAPSED_WIDTH, maxPanel };
  }

  if (left + right > availableForPanels) {
    const overflow = left + right - availableForPanels;
    // Shrink both proportionally to keep feed >= 360px
    const leftRoom = Math.max(0, left - PANEL_MIN_WIDTH);
    const rightRoom = Math.max(0, right - PANEL_MIN_WIDTH);
    const totalRoom = leftRoom + rightRoom;
    if (totalRoom > 0) {
      const shrinkLeft = Math.min(leftRoom, Math.round((overflow * leftRoom) / totalRoom));
      const shrinkRight = Math.min(rightRoom, overflow - shrinkLeft);
      left -= shrinkLeft;
      right -= shrinkRight;
      const remaining = left + right - availableForPanels;
      if (remaining > 0) {
        if (left - PANEL_MIN_WIDTH >= remaining) left -= remaining;
        else right = Math.max(PANEL_MIN_WIDTH, right - remaining);
      }
    }
  }

  return { left, right, maxPanel };
}

interface ResizeHandleProps {
  label: string;
  value: number;
  min: number;
  max: number;
  side: 'left' | 'right';
  onResize: (nextWidth: number) => void;
  onReset: () => void;
}

export function ResizeHandle({
  label,
  value,
  min,
  max,
  side,
  onResize,
  onReset,
}: ResizeHandleProps) {
  const handlePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const target = e.currentTarget;
      target.setPointerCapture(e.pointerId);
      const startX = e.clientX;
      const startWidth = value;

      const onMove = (moveEvent: PointerEvent) => {
        const delta = moveEvent.clientX - startX;
        const next = side === 'left' ? startWidth + delta : startWidth - delta;
        onResize(next);
      };

      const onUp = () => {
        target.removeEventListener('pointermove', onMove);
        target.removeEventListener('pointerup', onUp);
        target.removeEventListener('pointercancel', onUp);
      };

      target.addEventListener('pointermove', onMove);
      target.addEventListener('pointerup', onUp);
      target.addEventListener('pointercancel', onUp);
    },
    [side, value, onResize]
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      const step = e.shiftKey ? 48 : 16;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onResize(side === 'left' ? value - step : value + step);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onResize(side === 'left' ? value + step : value - step);
      } else if (e.key === 'Home') {
        e.preventDefault();
        onResize(min);
      } else if (e.key === 'End') {
        e.preventDefault();
        onResize(max);
      }
    },
    [side, value, min, max, onResize]
  );

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      title={`${label} (drag, arrow keys, or double-click to reset)`}
      onPointerDown={handlePointerDown}
      onDoubleClick={onReset}
      onKeyDown={handleKeyDown}
      className="hidden md:flex items-center justify-center w-[6px] shrink-0 cursor-col-resize bg-[#EDEFEC] hover:bg-[#0F4C3A]/30 focus-visible:bg-[#0F4C3A] focus-visible:outline-none border-x border-[#17201C]/15 transition-colors select-none touch-none"
    >
      <span className="w-[2px] h-8 bg-[#17201C]/35" aria-hidden="true" />
    </div>
  );
}
