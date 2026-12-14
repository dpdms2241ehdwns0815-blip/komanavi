'use client';

import { useRef, useState, type TouchEvent } from 'react';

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

export function MessageCopy({ text, close, toast, rowMode }: {
  text: string; close: () => void; toast?: (message: string) => void; rowMode?: boolean;
}) {
  const [selecting, setSelecting] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  if (!text) return null;
  const copy = async () => {
    const box = field.current;
    const part = box && box.selectionStart !== box.selectionEnd ? text.slice(box.selectionStart, box.selectionEnd) : text;
    try {
      await navigator.clipboard.writeText(part);
      close();
    } catch {
      setSelecting(true);
      toast?.('テキストを選択してコピーしてください');
    }
  };
  if (rowMode) {
    return (
      <div className="divide-y divide-[var(--kn-border-subtle)]">
        <button
          type="button"
          onClick={() => void copy()}
          className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-3 text-left text-[14px] font-semibold text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] transition-colors smooth-tap"
        >
          <span>{selecting ? '選択範囲をコピー' : 'コピー'}</span>
        </button>
        <button
          type="button"
          onClick={() => setSelecting((value) => !value)}
          className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-3 text-left text-[14px] font-semibold text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] transition-colors smooth-tap"
        >
          <span>{selecting ? '選択を閉じる' : 'テキストを選択'}</span>
        </button>
        {selecting && (
          <div className="px-4 py-3 bg-[var(--kn-surface-subtle)]">
            <textarea
              ref={field}
              aria-label="コピーするテキスト"
              readOnly
              autoFocus
              rows={Math.min(6, Math.max(2, Math.ceil(text.length / 16)))}
              value={text}
              onFocus={(e) => e.currentTarget.select()}
              className="w-full rounded-xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] p-2.5 text-[12.5px] text-[var(--kn-text-primary)] outline-none resize-none"
            />
          </div>
        )}
      </div>
    );
  }
  return <>
    <button type="button" onClick={() => void copy()}>{selecting ? '選択範囲をコピー' : 'コピー'}</button>
    <button type="button" onClick={() => setSelecting(value => !value)}>{selecting ? '選択を閉じる' : 'テキストを選択'}</button>
    {selecting && <textarea ref={field} aria-label="コピーするテキスト" readOnly autoFocus
      rows={Math.min(6, Math.max(2, Math.ceil(text.length / 16)))} value={text} onFocus={e => e.currentTarget.select()} />}
  </>;
}
