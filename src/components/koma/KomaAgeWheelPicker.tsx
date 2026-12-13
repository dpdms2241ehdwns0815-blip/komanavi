'use client';

import React, { useEffect, useRef, useState } from 'react';
import { KOMA_AGE_OPTIONS } from '@/components/koma/komaShared';
import { hapticLight } from '@/lib/haptics';

interface KomaAgeWheelPickerProps {
  value: string;
  onChange: (ageLabel: string) => void;
  placeholderLabel?: string;
}

const ITEM_WIDTH_PX = 58;

export function KomaAgeWheelPicker({ value, onChange, placeholderLabel }: KomaAgeWheelPickerProps) {
  const options = React.useMemo(
    () =>
      placeholderLabel
        ? [
            { value: '', label: placeholderLabel, isPlaceholder: true },
            ...KOMA_AGE_OPTIONS.map((opt) => ({ value: opt, label: opt, isPlaceholder: false })),
          ]
        : KOMA_AGE_OPTIONS.map((opt) => ({ value: opt, label: opt, isPlaceholder: false })),
    [placeholderLabel]
  );

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ active: boolean; startX: number; scrollLeft: number; moved: boolean }>({
    active: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
  });
  const scrollSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const programmaticTargetRef = useRef<number | null>(null);
  const programmaticClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const effectiveIdx = Math.max(
    0,
    options.findIndex((opt) => opt.value === value)
  );
  const [scrollPx, setScrollPx] = useState<number>(() => effectiveIdx * ITEM_WIDTH_PX);
  const lastHapticIdxRef = useRef<number>(effectiveIdx);
  const scrollFrameRef = useRef<number | null>(null);

  const scrollToIndexSmooth = (idx: number) => {
    const el = scrollerRef.current;
    if (!el) return;
    const targetLeft = idx * ITEM_WIDTH_PX;
    programmaticTargetRef.current = targetLeft;
    if (programmaticClearTimerRef.current) clearTimeout(programmaticClearTimerRef.current);
    programmaticClearTimerRef.current = setTimeout(() => {
      programmaticTargetRef.current = null;
    }, 450);
    el.scrollTo({ left: targetLeft, behavior: 'smooth' });
  };

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const targetLeft = effectiveIdx * ITEM_WIDTH_PX;
    if (Math.abs(el.scrollLeft - targetLeft) > 4) {
      programmaticTargetRef.current = targetLeft;
      if (programmaticClearTimerRef.current) clearTimeout(programmaticClearTimerRef.current);
      programmaticClearTimerRef.current = setTimeout(() => {
        programmaticTargetRef.current = null;
      }, 450);
      el.scrollTo({ left: targetLeft, behavior: 'smooth' });
    }
    setScrollPx(targetLeft);
    lastHapticIdxRef.current = effectiveIdx;
  }, [effectiveIdx]);

  useEffect(() => {
    return () => {
      if (scrollSyncTimerRef.current) clearTimeout(scrollSyncTimerRef.current);
      if (scrollFrameRef.current !== null) cancelAnimationFrame(scrollFrameRef.current);
      if (programmaticClearTimerRef.current) clearTimeout(programmaticClearTimerRef.current);
    };
  }, []);

  const syncNearestFromScroll = () => {
    const el = scrollerRef.current;
    if (!el || programmaticTargetRef.current !== null) return;
    const idx = Math.max(
      0,
      Math.min(options.length - 1, Math.round(el.scrollLeft / ITEM_WIDTH_PX))
    );
    const picked = options[idx];
    if (picked && picked.value !== value) {
      onChange(picked.value);
    }
  };

  const measureLiveScroll = () => {
    const el = scrollerRef.current;
    if (!el) return;
    const cur = el.scrollLeft;
    setScrollPx(cur);
    if (programmaticTargetRef.current !== null && Math.abs(cur - programmaticTargetRef.current) <= 2) {
      programmaticTargetRef.current = null;
      if (programmaticClearTimerRef.current) clearTimeout(programmaticClearTimerRef.current);
    }
    const nearestIdx = Math.max(
      0,
      Math.min(options.length - 1, Math.round(cur / ITEM_WIDTH_PX))
    );
    if (nearestIdx !== lastHapticIdxRef.current) {
      lastHapticIdxRef.current = nearestIdx;
      void hapticLight('age-wheel-scroll');
    }
    if (scrollSyncTimerRef.current) clearTimeout(scrollSyncTimerRef.current);
    scrollSyncTimerRef.current = setTimeout(syncNearestFromScroll, 65);
  };

  const handleLiveScroll = () => {
    if (scrollFrameRef.current !== null) return;
    scrollFrameRef.current = requestAnimationFrame(() => {
      scrollFrameRef.current = null;
      measureLiveScroll();
    });
  };

  const floatIdx = scrollPx / ITEM_WIDTH_PX;
  const centeredIdx = Math.max(
    0,
    Math.min(options.length - 1, Math.round(floatIdx))
  );

  return (
    <div
      data-no-chapter-swipe="strict"
      data-no-sheet-drag="true"
      className="relative rounded-[18px] bg-surface-subtle py-2.5 overflow-hidden select-none"
      style={{ perspective: '420px' }}
    >
      {/* Center Apple iOS Elevated White Selection Loupe */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[64px] h-[44px] rounded-[14px] bg-[#FFFFFF] shadow-[0_2px_10px_rgba(25,31,40,0.08)] ring-1 ring-inset ring-black/[0.05] z-0 transition-transform duration-150"
      />
      {/* Soft Cool-Gray Edge Fades */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-12 bg-gradient-to-r from-[#F2F4F6] via-[#F2F4F6]/85 to-transparent z-20"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-[#F2F4F6] via-[#F2F4F6]/85 to-transparent z-20"
      />

      <div
        ref={scrollerRef}
        role="listbox"
        aria-label="年齢を選択（18歳から29歳）"
        data-no-chapter-swipe="strict"
        onTouchStart={(e) => {
          programmaticTargetRef.current = null;
          e.stopPropagation();
        }}
        onTouchMove={(e) => e.stopPropagation()}
        onScroll={handleLiveScroll}
        onPointerDown={(e) => {
          if (e.pointerType === 'touch') return;
          const el = scrollerRef.current;
          if (!el) return;
          dragRef.current = {
            active: true,
            startX: e.clientX,
            scrollLeft: el.scrollLeft,
            moved: false,
          };
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          const el = scrollerRef.current;
          if (!d.active || !el) return;
          const dx = e.clientX - d.startX;
          if (Math.abs(dx) > 4) {
            d.moved = true;
            programmaticTargetRef.current = null;
          }
          el.scrollLeft = d.scrollLeft - dx;
        }}
        onPointerUp={() => {
          if (dragRef.current.active) {
            const wasMoved = dragRef.current.moved;
            dragRef.current.active = false;
            if (wasMoved) syncNearestFromScroll();
          }
        }}
        onPointerCancel={() => {
          dragRef.current.active = false;
        }}
        className="relative z-10 flex items-center overflow-x-auto no-scrollbar snap-x snap-mandatory cursor-grab active:cursor-grabbing touch-manipulation"
        style={{
          paddingLeft: `calc(50% - ${ITEM_WIDTH_PX / 2}px)`,
          paddingRight: `calc(50% - ${ITEM_WIDTH_PX / 2}px)`,
        }}
      >
        {options.map((item, idx) => {
          const delta = idx - floatIdx;
          const absDist = Math.abs(delta);
          const isCentered = centeredIdx === idx;
          const itemScale = Math.max(0.76, 1.22 - 0.19 * Math.min(absDist, 2.4));
          const itemOpacity = Math.max(0.32, 1 - 0.28 * Math.min(absDist, 2.4));
          const rotateYDeg = Math.max(-26, Math.min(26, delta * 9));
          return (
            <button
              key={item.value || '__placeholder__'}
              type="button"
              role="option"
              aria-selected={value === item.value || (!value && idx === 0)}
              data-age-opt={item.value}
              onClick={() => {
                if (dragRef.current.moved) {
                  dragRef.current.moved = false;
                  return;
                }
                void hapticLight();
                onChange(item.value);
                scrollToIndexSmooth(idx);
              }}
              style={{
                width: ITEM_WIDTH_PX,
                transform: `scale(${itemScale.toFixed(3)}) rotateY(${rotateYDeg.toFixed(1)}deg)`,
                opacity: Number(itemOpacity.toFixed(2)),
              }}
              className={`shrink-0 snap-center h-[44px] flex items-center justify-center font-num transition-colors duration-100 will-change-transform ${
                item.isPlaceholder
                  ? isCentered
                    ? 'text-[13.5px] font-bold text-[var(--kn-text-muted)]'
                    : 'text-[12px] font-medium text-[#B0B8C1] hover:text-[var(--kn-text-muted)]'
                  : isCentered
                    ? 'text-[16px] font-bold text-ink-primary'
                    : 'text-[13.5px] font-medium text-[#8B95A1] hover:text-ink-primary'
              }`}
            >
              {item.isPlaceholder ? (
                <span>{item.label}</span>
              ) : (
                <>
                  {item.label.replace('歳', '')}
                  <span className={`text-[10.5px] ml-0.5 ${isCentered ? 'font-semibold text-[var(--kn-text-muted)]' : 'text-[#B0B8C1]'}`}>歳</span>
                </>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
