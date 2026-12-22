'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

interface Offset {
  x: number;
  y: number;
}

/** Shared size preset matching KomaTomo Feed & Recruit (`募集` / `フィード`). */
export const TABLET_KOMA_WINDOW_WIDTH = 'lg:w-[min(920px,calc(100%-40px))]';
export const TABLET_KOMA_WINDOW_HEIGHT = 'lg:h-[min(90dvh,880px)]';

const DRAG_THRESHOLD_PX = 4;

// Shared offset across all KomaTomo floating windows so switching tabs never jumps position.
let sharedKomaWindowOffset: Offset = { x: 0, y: 0 };
const komaOffsetListeners = new Set<(offset: Offset) => void>();

function publishSharedOffset(next: Offset) {
  sharedKomaWindowOffset = next;
  komaOffsetListeners.forEach((fn) => fn(next));
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'button, input, textarea, select, a, label, [role="tab"], [contenteditable="true"], [data-no-window-drag]'
    )
  );
}

/**
 * Reusable tablet landscape (`lg:` >= 1024px) floating window wrapper:
 * - Centered beside the bright left `TabletNavRail`
 * - Pure `#FFFFFF` card surface with rounded corners and soft shadow
 * - Drag immediately from the top pill bar, OR press-and-drag (>= 4px) anywhere in the header strip
 * - Uses global `window` pointer listeners so fast drags never drop or stall
 * - Double-click the top pill handle to smoothly snap back to center
 * - Clamped inside viewport bounds so the window is never lost off-screen
 * - On `< 1024px` mobile/portrait, renders the exact full-screen layout unchanged
 */
export function TabletFloatingWindow({
  onBackdropClick,
  widthClass = TABLET_KOMA_WINDOW_WIDTH,
  heightClass = TABLET_KOMA_WINDOW_HEIGHT,
  zIndexClass = 'z-50',
  panelClassName = '',
  mobileBgClass = 'bg-[#FFFFFF]',
  contained = false,
  solidBackdrop = false,
  enterDirection,
  children,
}: {
  onBackdropClick?: () => void;
  widthClass?: string;
  heightClass?: string;
  zIndexClass?: string;
  panelClassName?: string;
  mobileBgClass?: string;
  contained?: boolean;
  solidBackdrop?: boolean;
  enterDirection?: 'north' | 'south' | 'east' | 'west' | 'none';
  children: ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const useSharedPos = contained || solidBackdrop;
  const offsetRef = useRef<Offset>(useSharedPos ? { ...sharedKomaWindowOffset } : { x: 0, y: 0 });
  const dragRef = useRef<{
    armed: boolean;
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({
    armed: false,
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
  });
  const [isDragging, setIsDragging] = useState(false);
  const [hasMoved, setHasMoved] = useState(
    () => useSharedPos && (sharedKomaWindowOffset.x !== 0 || sharedKomaWindowOffset.y !== 0)
  );

  const applyTransform = useCallback((x: number, y: number, dragging: boolean) => {
    const el = panelRef.current;
    if (!el) return;
    if (dragging) {
      el.style.transition = 'none';
      el.style.transform = `translate3d(${x}px, ${y}px, 0) scale(1.012)`;
    } else if (x === 0 && y === 0) {
      el.style.transform = '';
    } else {
      el.style.transition = '';
      el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }
  }, []);

  const clampOffset = useCallback((nextX: number, nextY: number): Offset => {
    const container = containerRef.current;
    const panel = panelRef.current;
    if (!container || !panel) return { x: nextX, y: nextY };
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    const pw = panel.offsetWidth;
    const ph = panel.offsetHeight;
    const maxX = Math.max(220, cw - pw * 0.25);
    const maxY = Math.max(160, ch - ph * 0.25);
    const minY = -Math.max(40, (ch - ph) / 2 + 24);
    return {
      x: Math.max(-maxX, Math.min(maxX, nextX)),
      y: Math.max(minY, Math.min(maxY, nextY)),
    };
  }, []);

  // Keep all KomaTomo floating windows locked to the exact same position.
  useEffect(() => {
    if (!useSharedPos) return;
    if (sharedKomaWindowOffset.x !== 0 || sharedKomaWindowOffset.y !== 0) {
      offsetRef.current = { ...sharedKomaWindowOffset };
      applyTransform(sharedKomaWindowOffset.x, sharedKomaWindowOffset.y, false);
    }
    const listener = (next: Offset) => {
      if (dragRef.current.active) return;
      offsetRef.current = { ...next };
      if (next.x !== 0 || next.y !== 0) setHasMoved(true);
      applyTransform(next.x, next.y, false);
    };
    komaOffsetListeners.add(listener);
    return () => {
      komaOffsetListeners.delete(listener);
    };
  }, [applyTransform, useSharedPos]);

  const finishDrag = useCallback(() => {
    const st = dragRef.current;
    const wasActive = st.active;
    st.armed = false;
    st.active = false;
    st.pointerId = null;
    if (wasActive) {
      setIsDragging(false);
      applyTransform(offsetRef.current.x, offsetRef.current.y, false);
      if (useSharedPos) publishSharedOffset({ ...offsetRef.current });
    }
  }, [applyTransform, useSharedPos]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const st = dragRef.current;
      if (!st.armed || st.pointerId !== e.pointerId) return;
      const dx = e.clientX - st.startX;
      const dy = e.clientY - st.startY;
      if (!st.active) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
        st.active = true;
        setIsDragging(true);
        setHasMoved(true);
        window.getSelection?.()?.removeAllRanges();
      }
      e.preventDefault();
      const clamped = clampOffset(st.originX + dx, st.originY + dy);
      offsetRef.current = clamped;
      applyTransform(clamped.x, clamped.y, true);
    };

    const onUp = (e: PointerEvent) => {
      const st = dragRef.current;
      if (!st.armed || (st.pointerId !== null && st.pointerId !== e.pointerId)) return;
      finishDrag();
    };

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [applyTransform, clampOffset, finishDrag]);

  const beginDrag = useCallback(
    (e: React.PointerEvent<HTMLElement>, immediate: boolean) => {
      if (typeof window === 'undefined' || window.innerWidth < 1024) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!immediate && isInteractiveTarget(e.target)) return;

      dragRef.current = {
        armed: true,
        active: immediate,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originX: offsetRef.current.x,
        originY: offsetRef.current.y,
      };
      if (immediate) {
        e.preventDefault();
        setIsDragging(true);
        setHasMoved(true);
        window.getSelection?.()?.removeAllRanges();
        applyTransform(offsetRef.current.x, offsetRef.current.y, true);
      }
    },
    [applyTransform]
  );

  const resetPosition = useCallback(() => {
    offsetRef.current = { x: 0, y: 0 };
    if (useSharedPos) publishSharedOffset({ x: 0, y: 0 });
    const el = panelRef.current;
    if (!el) return;
    el.style.transition = 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)';
    el.style.transform = 'translate3d(0, 0, 0)';
    window.setTimeout(() => {
      if (panelRef.current) panelRef.current.style.transition = '';
    }, 280);
  }, [useSharedPos]);

  return (
    <div
      ref={containerRef}
      className={
        contained
          ? 'relative w-full h-full flex items-center justify-center lg:p-5 overflow-hidden bg-[#FFFFFF]'
          : `absolute inset-0 lg:left-[82px] xl:left-[238px] ${zIndexClass} flex items-center justify-center lg:p-5 lg:pt-[calc(var(--sat)+20px)] overflow-hidden`
      }
    >
      {onBackdropClick && (
        <div
          aria-hidden="true"
          onClick={onBackdropClick}
          className={`hidden lg:block absolute inset-0 ${
            solidBackdrop ? 'bg-[#FFFFFF]' : 'kn-tablet-scrim-in bg-[#191F28]/5'
          }`}
        />
      )}
      <div
        ref={panelRef}
        style={{ willChange: isDragging ? 'transform' : undefined }}
        className={`relative w-full h-full ${widthClass} ${heightClass} ${mobileBgClass} lg:bg-[#FFFFFF] lg:rounded-[26px] lg:border lg:border-[#E8ECF2] ${
          isDragging
            ? 'lg:shadow-[0_28px_72px_rgba(25,31,40,0.22)] select-none'
            : hasMoved || solidBackdrop
              ? 'lg:shadow-[0_20px_56px_rgba(25,31,40,0.14)]'
              : 'lg:shadow-[0_20px_56px_rgba(25,31,40,0.14)] kn-tablet-modal-pop'
        } overflow-hidden flex flex-col ${panelClassName}`}
      >
        {/* Top pill handle: drag immediately, double-click to recenter */}
        <div
          title="ドラッグして移動（ダブルクリックで中央に戻す）"
          onPointerDown={(e) => beginDrag(e, true)}
          onDoubleClick={resetPosition}
          className={`hidden lg:flex items-center justify-center w-full h-6 pt-1 shrink-0 bg-[#FFFFFF] touch-none select-none ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-[4px] rounded-full transition-[width,background-color] duration-150 ${
              isDragging ? 'w-14 bg-[var(--kn-brand)]' : 'w-12 bg-[#D1D6DB] hover:bg-[#9CA3AF]'
            }`}
          />
        </div>
        {/* Also allow smooth drag from anywhere on the top 76px header bar (ignoring buttons/inputs) */}
        <div
          onPointerDown={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            if (e.clientY - rect.top <= 76) {
              beginDrag(e, false);
            }
          }}
          className={`relative flex-1 min-h-0 flex flex-col overflow-hidden ${mobileBgClass} lg:bg-[#FFFFFF] ${
            enterDirection === 'east'
              ? 'kn-koma-dir-east'
              : enterDirection === 'west'
                ? 'kn-koma-dir-west'
                : enterDirection === 'south'
                  ? 'kn-koma-dir-south'
                  : enterDirection === 'north'
                    ? 'kn-koma-dir-north'
                    : enterDirection === 'none'
                      ? ''
                      : solidBackdrop
                        ? 'kn-tablet-scrim-in'
                        : ''
          }`}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
