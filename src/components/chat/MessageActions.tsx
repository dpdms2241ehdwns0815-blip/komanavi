'use client';

import { useRef, type TouchEvent } from 'react';

export function useReplySwipe() {
  const start = useRef<{ x: number; y: number; bubble: HTMLElement } | null>(null);
  function reset() {
    if (start.current) {
      start.current.bubble.style.translate = '';
      start.current.bubble.removeAttribute('data-reply-ready');
    }
    start.current = null;
  }
  return (reply: () => void, cancelHold: () => void, enabled = true) => ({
    'data-reply-bubble': true,
    onTouchStart(event: TouchEvent<HTMLDivElement>) {
      reset();
      const point = event.touches[0];
      if (!enabled || event.touches.length !== 1 || !point || point.clientX >= window.innerWidth - 30) return;
      if ((event.target as Element).closest('input, video, a, [data-map-provider]')) return;
      event.stopPropagation();
      start.current = { x: point.clientX, y: point.clientY, bubble: event.currentTarget };
    },
    onTouchMove(event: TouchEvent<HTMLDivElement>) {
      const origin = start.current;
      if (!origin) return;
      const point = event.touches[0];
      if (!point || event.touches.length !== 1) return reset();
      const dx = origin.x - point.clientX;
      const dy = Math.abs(origin.y - point.clientY);
      if (Math.max(Math.abs(dx), dy) < 8) return;
      cancelHold();
      if (dx < dy * 1.45) return reset();
      event.stopPropagation();
      origin.bubble.style.translate = -Math.min(68, dx * .72) + 'px 0';
      origin.bubble.toggleAttribute('data-reply-ready', dx >= 56);
    },
    onTouchEnd(event: TouchEvent<HTMLDivElement>) {
      const origin = start.current;
      if (!origin) return;
      const point = event.changedTouches[0];
      reset();
      if (point && origin.x - point.clientX >= 56 && Math.abs(origin.y - point.clientY) < (origin.x - point.clientX) / 1.45) {
        event.stopPropagation();
        cancelHold();
        reply();
      }
    },
    onTouchCancel: reset,
  });
}

