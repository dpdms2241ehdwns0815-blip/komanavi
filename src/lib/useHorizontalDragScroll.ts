'use client';

import type React from 'react';
import { useEffect, useRef } from 'react';

/**
 * Enables desktop mouse drag-to-scroll (via window listeners so vertical drift never drops drag),
 * vertical-wheel -> horizontal-scroll, and native touch swiping in either axis
 * on compact horizontal pill/chip/avatar strips inside sheets and chapters.
 */
export function useHorizontalDragScroll() {
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    scrollLeft: number;
    moved: boolean;
    container: HTMLElement | null;
  }>({
    active: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
    container: null,
  });
  const didDragRef = useRef(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, []);

  return {
    didDrag: () => didDragRef.current,
    handlers: {
      'data-no-chapter-swipe': 'strict' as const,
      'data-no-sheet-drag': 'true' as const,
      style: { touchAction: 'manipulation', WebkitOverflowScrolling: 'touch' } as React.CSSProperties,
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        if (e.pointerType === 'touch' || e.button !== 0) return;
        const container = e.currentTarget;
        cleanupRef.current?.();

        dragRef.current = {
          active: true,
          startX: e.clientX,
          scrollLeft: container.scrollLeft,
          moved: false,
          container,
        };
        didDragRef.current = false;

        const onPointerMove = (moveEvent: PointerEvent) => {
          const st = dragRef.current;
          if (!st.active || !st.container) return;
          const dx = moveEvent.clientX - st.startX;
          if (Math.abs(dx) > 4) {
            st.moved = true;
            didDragRef.current = true;
          }
          if (st.moved) {
            st.container.scrollLeft = st.scrollLeft - dx;
          }
        };

        const cleanup = () => {
          dragRef.current.active = false;
          dragRef.current.container = null;
          window.removeEventListener('pointermove', onPointerMove);
          window.removeEventListener('pointerup', onPointerEnd);
          window.removeEventListener('pointercancel', onPointerEnd);
          cleanupRef.current = null;
        };

        const onPointerEnd = () => {
          cleanup();
          setTimeout(() => {
            didDragRef.current = false;
          }, 50);
        };

        cleanupRef.current = cleanup;
        window.addEventListener('pointermove', onPointerMove, { passive: true });
        window.addEventListener('pointerup', onPointerEnd);
        window.addEventListener('pointercancel', onPointerEnd);
      },
      onWheel: (e: React.WheelEvent<HTMLElement>) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.currentTarget.scrollWidth > e.currentTarget.clientWidth) {
          e.currentTarget.scrollLeft += e.deltaY * 0.85;
        }
      },
      onDragStart: (e: React.DragEvent<HTMLElement>) => {
        e.preventDefault();
      },
      onTouchStart: (e: React.TouchEvent<HTMLElement>) => {
        e.stopPropagation();
      },
      onTouchMove: (e: React.TouchEvent<HTMLElement>) => {
        e.stopPropagation();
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
