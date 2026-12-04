'use client';

import { useRef } from 'react';

/**
 * Enables desktop pointer drag-to-scroll and vertical-wheel -> horizontal-scroll
 * on compact horizontal chip/avatar strips, while suppressing accidental click
 * events immediately after a drag gesture.
 */
export function useHorizontalDragScroll() {
  const dragRef = useRef<{ active: boolean; startX: number; scrollLeft: number; moved: boolean }>({
    active: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
  });
  const didDragRef = useRef(false);

  return {
    didDrag: () => didDragRef.current,
    handlers: {
      'data-no-chapter-swipe': 'strict' as const,
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        if (e.pointerType === 'touch' || e.button !== 0) return;
        dragRef.current = {
          active: true,
          startX: e.clientX,
          scrollLeft: e.currentTarget.scrollLeft,
          moved: false,
        };
        didDragRef.current = false;
      },
      onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
        const st = dragRef.current;
        if (!st.active) return;
        const dx = e.clientX - st.startX;
        if (Math.abs(dx) > 5) {
          st.moved = true;
          didDragRef.current = true;
        }
        e.currentTarget.scrollLeft = st.scrollLeft - dx;
      },
      onPointerUp: () => {
        dragRef.current.active = false;
        setTimeout(() => {
          didDragRef.current = false;
        }, 50);
      },
      onPointerCancel: () => {
        dragRef.current.active = false;
        didDragRef.current = false;
      },
      onWheel: (e: React.WheelEvent<HTMLElement>) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.currentTarget.scrollWidth > e.currentTarget.clientWidth) {
          e.currentTarget.scrollLeft += e.deltaY * 0.85;
        }
      },
      onClickCapture: (e: React.MouseEvent<HTMLElement>) => {
        if (didDragRef.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
    },
  };
}
