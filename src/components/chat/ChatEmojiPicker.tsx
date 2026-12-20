'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CHAT_EMOJI_PAGES } from '@/lib/chatEmoji';
import { hapticLight } from '@/lib/haptics';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useDismissOnOutside } from '@/lib/useDismissOnOutside';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';

interface ChatEmojiPickerProps {
  open: boolean;
  onClose: () => void;
  onSelectEmoji: (emoji: string) => void;
  triggerRef?: React.RefObject<HTMLElement | null>;
  enableOverlayLock?: boolean;
  className?: string;
}

/**
 * Swipeable multi-category emoji picker with tap-to-send and
 * automatic outside-tap / Escape / overlay dismissal.
 */
export function ChatEmojiPicker({
  open,
  onClose,
  onSelectEmoji,
  triggerRef,
  enableOverlayLock = true,
  className = 'mx-3 mb-1.5',
}: ChatEmojiPickerProps) {
  const [activePage, setActivePage] = useState(0);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startScrollLeft: number;
    moved: boolean;
  }>({ active: false, startX: 0, startScrollLeft: 0, moved: false });
  const suppressNextClickRef = useRef(false);
  const categoryTabsDrag = useHorizontalDragScroll();

  useOverlayLock(enableOverlayLock && open, onClose);
  useDismissOnOutside(open, onClose, {
    ignoreRefs: triggerRef ? [pickerRef, triggerRef] : [pickerRef],
    dismissOnEscape: true,
    dismissOnScroll: true,
  });

  useEffect(() => {
    if (!open) {
      setActivePage(0);
      if (carouselRef.current) {
        carouselRef.current.scrollLeft = 0;
      }
    }
  }, [open]);

  if (!open) return null;

  const goToPage = (pageIndex: number) => {
    const clamped = Math.max(0, Math.min(CHAT_EMOJI_PAGES.length - 1, pageIndex));
    setActivePage(clamped);
    const el = carouselRef.current;
    if (el) {
      el.scrollTo({
        left: clamped * el.clientWidth,
        behavior: 'smooth',
      });
    }
  };

  const handleScroll = () => {
    const el = carouselRef.current;
    if (!el || el.clientWidth <= 0) return;
    const next = Math.round(el.scrollLeft / el.clientWidth);
    const clamped = Math.max(0, Math.min(CHAT_EMOJI_PAGES.length - 1, next));
    if (clamped !== activePage) {
      setActivePage(clamped);
    }
  };

  return (
    <div
      ref={pickerRef}
      data-chat-emoji-picker="true"
      className={`${className} px-3 pt-2 pb-2.5 rounded-2xl bg-[var(--kn-surface-elevated)] shadow-[var(--kn-shadow-sm)] ring-1 ring-[var(--kn-border-subtle)] shrink-0 anim-fade select-none`}
    >
      {/* Category Tabs */}
      <div
        {...categoryTabsDrag.handlers}
        className="flex items-center gap-1 pb-1.5 mb-1.5 border-b border-[var(--kn-border-subtle)] overflow-x-auto no-scrollbar touch-manipulation select-none cursor-grab active:cursor-grabbing"
      >
        {CHAT_EMOJI_PAGES.map((page, idx) => {
          const active = idx === activePage;
          return (
            <button
              key={page.id}
              type="button"
              onClick={() => {
                void hapticLight();
                goToPage(idx);
              }}
              className={`px-2.5 py-1 kn-control text-[11px] font-bold inline-flex items-center gap-1 shrink-0 transition-colors smooth-tap ${
                active
                  ? 'bg-[var(--kn-text-primary)] text-[var(--kn-brand-ink)]'
                  : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              <span className="native-emoji text-[12px] leading-none">{page.icon}</span>
              <span>{page.label}</span>
            </button>
          );
        })}
      </div>

      {/* Horizontally Swipeable Emoji Pages */}
      <div
        ref={carouselRef}
        data-no-chapter-swipe="strict"
        data-no-sheet-drag="true"
        onScroll={handleScroll}
        onPointerDown={(e) => {
          if (e.pointerType !== 'mouse') return;
          const el = carouselRef.current;
          if (!el) return;
          dragStateRef.current = {
            active: true,
            startX: e.clientX,
            startScrollLeft: el.scrollLeft,
            moved: false,
          };
        }}
        onPointerMove={(e) => {
          const drag = dragStateRef.current;
          const el = carouselRef.current;
          if (!drag.active || !el) return;
          const dx = e.clientX - drag.startX;
          if (Math.abs(dx) > 6) {
            drag.moved = true;
          }
          if (drag.moved) {
            el.scrollLeft = drag.startScrollLeft - dx;
          }
        }}
        onPointerUp={() => {
          const drag = dragStateRef.current;
          if (!drag.active) return;
          const moved = drag.moved;
          drag.active = false;
          drag.moved = false;
          if (moved) {
            suppressNextClickRef.current = true;
            const el = carouselRef.current;
            if (el && el.clientWidth > 0) {
              const target = Math.round(el.scrollLeft / el.clientWidth);
              goToPage(target);
            }
          }
        }}
        onPointerCancel={() => {
          dragStateRef.current.active = false;
          dragStateRef.current.moved = false;
        }}
        className="flex overflow-x-auto snap-x snap-mandatory no-scrollbar touch-manipulation"
      >
        {CHAT_EMOJI_PAGES.map((page) => (
          <div
            key={page.id}
            className="w-full shrink-0 snap-center grid grid-cols-8 gap-1"
          >
            {page.emojis.map((em) => (
              <button
                key={`${page.id}_${em}`}
                type="button"
                aria-label={`絵文字 ${em} を送信`}
                onClick={() => {
                  if (suppressNextClickRef.current) {
                    suppressNextClickRef.current = false;
                    return;
                  }
                  void hapticLight();
                  onSelectEmoji(em);
                  onClose();
                }}
                className="native-emoji h-9 rounded-xl hover:bg-[var(--kn-surface-subtle)] active:scale-90 text-[22px] leading-none flex items-center justify-center transition-transform"
              >
                {em}
              </button>
            ))}
          </div>
        ))}
      </div>

      {/* Page Indicator Dots */}
      <div className="flex items-center justify-center gap-1.5 pt-2">
        {CHAT_EMOJI_PAGES.map((page, idx) => (
          <button
            key={page.id}
            type="button"
            aria-label={`${page.label} ページ`}
            onClick={() => goToPage(idx)}
            className={`h-1.5 rounded-full transition-[width,background-color] duration-150 ${
              idx === activePage ? 'w-4 bg-[var(--kn-text-primary)]' : 'w-1.5 bg-[var(--kn-border-strong)]'
            }`}
          />
        ))}
      </div>
    </div>
  );
}
