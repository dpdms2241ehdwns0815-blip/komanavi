'use client';

import React from 'react';
import Image from 'next/image';
import { AppIcon } from '@/components/AppIcon';
import { EditorialPhoto } from '@/components/EditorialPhoto';
import { ModalPortal } from '@/components/ModalPortal';
import { DOODLE_LIST } from '@/data/constants';
import { useOverlayLock } from '@/lib/overlayNavigation';
import type { KomaPhotoItem } from '@/types/komanavi';

export interface KomaAvatarLightboxProps {
  open: boolean;
  name: string;
  subtitle?: string;
  customPhotoUrl?: string | null;
  doodleIdx?: number;
  scene?: KomaPhotoItem['scene'];
  caption?: string;
  photos?: KomaPhotoItem[];
  photoIndex?: number;
  onChangePhotoIndex?: (nextIdx: number) => void;
  onClose: () => void;
}

/**
 * Fullscreen lightbox for inspecting a KomaTomo profile photo, gallery photo, or character avatar.
 */
export function KomaAvatarLightbox({
  open,
  name,
  subtitle,
  customPhotoUrl,
  doodleIdx,
  scene,
  caption,
  photos,
  photoIndex = 0,
  onChangePhotoIndex,
  onClose,
}: KomaAvatarLightboxProps) {
  useOverlayLock(open, onClose);

  const swipeTrackRef = React.useRef<HTMLDivElement | null>(null);
  const lightboxWrapRef = React.useRef<HTMLDivElement | null>(null);
  const swipeStateRef = React.useRef<{
    active: boolean;
    mode: 'pending' | 'horizontal' | 'vertical' | null;
    sx: number;
    sy: number;
    dx: number;
    dy: number;
    t0: number;
    pointerId: number | null;
  }>({ active: false, mode: null, sx: 0, sy: 0, dx: 0, dy: 0, t0: 0, pointerId: null });

  if (!open) return null;

  const hasGallery = Boolean(photos && photos.length > 0);
  const total = hasGallery ? photos!.length : 1;
  const safeIdx = hasGallery ? ((photoIndex % total) + total) % total : 0;
  const activeGalleryPhoto = hasGallery ? photos![safeIdx] : undefined;

  const resolvedCustomUrl = activeGalleryPhoto?.customUrl ?? customPhotoUrl ?? undefined;
  const resolvedScene = activeGalleryPhoto?.scene ?? scene;
  const resolvedCaption = activeGalleryPhoto?.caption ?? caption;

  const safeDoodleIdx =
    typeof doodleIdx === 'number' ? ((doodleIdx % DOODLE_LIST.length) + DOODLE_LIST.length) % DOODLE_LIST.length : 0;
  const doodle = DOODLE_LIST[safeDoodleIdx];

  const resetLightboxGesture = (animate = true) => {
    const reduced = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const wrap = lightboxWrapRef.current;
    if (wrap) {
      wrap.style.transition = animate && !reduced ? 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease' : 'none';
      wrap.style.transform = 'translate3d(0, 0, 0)';
      wrap.style.opacity = '1';
    }
    const track = swipeTrackRef.current;
    if (track && hasGallery && total > 1) {
      track.style.transition = animate && !reduced ? 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
      track.style.transform = `translate3d(${-safeIdx * (100 / total)}%, 0, 0)`;
    }
  };

  const beginSwipe = (x: number, y: number, pointerId: number | null) => {
    swipeStateRef.current = { active: true, mode: 'pending', sx: x, sy: y, dx: 0, dy: 0, t0: Date.now(), pointerId };
  };

  const moveSwipe = (x: number, y: number, pointerId: number | null) => {
    const st = swipeStateRef.current;
    if (!st.active || (pointerId !== null && st.pointerId !== pointerId)) return;
    const rawDx = x - st.sx;
    const rawDy = y - st.sy;
    if (st.mode === 'pending') {
      if (Math.abs(rawDx) < 8 && Math.abs(rawDy) < 8) return;
      if (hasGallery && total > 1 && onChangePhotoIndex && Math.abs(rawDx) > Math.abs(rawDy) * 1.15) {
        st.mode = 'horizontal';
        st.t0 = Date.now();
      } else if (rawDy > 0 && rawDy > Math.abs(rawDx) * 1.15) {
        st.mode = 'vertical';
        st.t0 = Date.now();
      } else {
        st.active = false;
        st.mode = null;
        return;
      }
    }
    if (st.mode === 'horizontal' && swipeTrackRef.current) {
      const damped =
        (safeIdx === 0 && rawDx > 0) || (safeIdx === total - 1 && rawDx < 0) ? rawDx * 0.3 : rawDx;
      st.dx = damped;
      const boxW = swipeTrackRef.current.parentElement?.clientWidth || 360;
      const slidePct = (damped / boxW) * (100 / total);
      swipeTrackRef.current.style.transition = 'none';
      swipeTrackRef.current.style.transform = `translate3d(${-safeIdx * (100 / total) + slidePct}%, 0, 0)`;
    } else if (st.mode === 'vertical' && lightboxWrapRef.current) {
      st.dy = Math.max(0, rawDy);
      lightboxWrapRef.current.style.transition = 'none';
      lightboxWrapRef.current.style.transform = `translate3d(0, ${st.dy}px, 0)`;
      lightboxWrapRef.current.style.opacity = String(Math.max(0.35, 1 - st.dy / 380));
    }
  };

  const endSwipe = () => {
    const st = swipeStateRef.current;
    if (!st.active) return;
    const mode = st.mode;
    const dx = st.dx;
    const dy = st.dy;
    const velocity = Math.max(Math.abs(dx), dy) / Math.max(1, Date.now() - st.t0);
    st.active = false;
    st.mode = null;
    st.pointerId = null;

    if (mode === 'vertical') {
      if (dy > 84 || (dy > 38 && velocity > 0.4)) {
        onClose();
      } else {
        resetLightboxGesture(true);
      }
      return;
    }
    if (mode === 'horizontal' && hasGallery && total > 1 && onChangePhotoIndex) {
      const boxW = swipeTrackRef.current?.parentElement?.clientWidth || 360;
      const threshold = Math.max(44, boxW * 0.18);
      const fastFlick = Math.abs(dx) >= 24 && velocity >= 0.34;
      if ((dx < -threshold || (dx < 0 && fastFlick)) && safeIdx < total - 1) {
        onChangePhotoIndex(safeIdx + 1);
      } else if ((dx > threshold || (dx > 0 && fastFlick)) && safeIdx > 0) {
        onChangePhotoIndex(safeIdx - 1);
      } else {
        resetLightboxGesture(true);
      }
    }
  };

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${name}のプロフィール写真`}
        onClick={onClose}
        className="absolute inset-0 z-[80] bg-black/95 text-white flex flex-col justify-between anim-fade"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="px-4 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-2 flex items-center justify-between gap-2 shrink-0"
        >
          <div className="min-w-0">
            <div className="text-sm font-bold truncate">{name}</div>
            {(subtitle || (hasGallery && total > 1)) && (
              <div className="text-[11px] text-white/70 truncate font-num">
                {[hasGallery && total > 1 ? `${safeIdx + 1} / ${total}` : null, subtitle].filter(Boolean).join(' · ')}
              </div>
            )}
          </div>
          <button
            type="button"
            aria-label="プロフィール写真を閉じる"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center shrink-0 smooth-tap"
          >
            <AppIcon name="close" className="w-5 h-5" />
          </button>
        </div>

        <div
          ref={lightboxWrapRef}
          onTouchStart={(e) => {
            if (e.touches.length === 1) beginSwipe(e.touches[0].clientX, e.touches[0].clientY, null);
          }}
          onTouchMove={(e) => {
            if (e.touches.length === 1) moveSwipe(e.touches[0].clientX, e.touches[0].clientY, null);
          }}
          onTouchEnd={endSwipe}
          onTouchCancel={() => {
            swipeStateRef.current.active = false;
            resetLightboxGesture(true);
          }}
          onPointerDown={(e) => {
            if (e.pointerType === 'touch' || e.button !== 0) return;
            beginSwipe(e.clientX, e.clientY, e.pointerId);
          }}
          onPointerMove={(e) => {
            if (e.pointerType === 'touch') return;
            moveSwipe(e.clientX, e.clientY, e.pointerId);
          }}
          onPointerUp={endSwipe}
          onPointerCancel={() => {
            swipeStateRef.current.active = false;
            resetLightboxGesture(true);
          }}
          className="relative flex-1 min-h-0 w-full flex items-center justify-center p-4 select-none overflow-hidden touch-none"
        >
          {hasGallery && total > 1 ? (
            <div onClick={(e) => e.stopPropagation()} className="relative w-full h-full max-w-[430px] max-h-[75dvh] overflow-hidden">
              <div
                ref={swipeTrackRef}
                style={{
                  width: `${total * 100}%`,
                  transform: `translate3d(${-safeIdx * (100 / total)}%, 0, 0)`,
                  transition: 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)',
                  willChange: 'transform',
                }}
                className="flex h-full"
              >
                {photos!.map((ph, i) => (
                  <div
                    key={i}
                    style={{ width: `${100 / total}%` }}
                    className="relative h-full shrink-0 flex items-center justify-center px-1"
                  >
                    {ph.customUrl ? (
                      <div className="relative w-full h-full">
                        <Image
                          src={ph.customUrl}
                          alt={ph.caption || `${name}のプロフィール写真 ${i + 1}`}
                          fill
                          sizes="100vw"
                          className="object-contain pointer-events-none"
                        />
                      </div>
                    ) : (
                      <div className="relative aspect-[4/5] w-full max-w-[380px] rounded-3xl overflow-hidden border border-white/15 shadow-2xl">
                        <EditorialPhoto scene={ph.scene} caption={ph.caption} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : resolvedCustomUrl ? (
            <div onClick={(e) => e.stopPropagation()} className="relative w-full h-full max-w-[430px] max-h-[75dvh]">
              <Image
                src={resolvedCustomUrl}
                alt={resolvedCaption || `${name}のプロフィール写真`}
                fill
                sizes="100vw"
                className="object-contain"
              />
            </div>
          ) : resolvedScene ? (
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative aspect-[4/5] w-full max-w-[380px] rounded-3xl overflow-hidden border border-white/15 shadow-2xl"
            >
              <EditorialPhoto scene={resolvedScene} caption={resolvedCaption} />
            </div>
          ) : (
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex flex-col items-center gap-3"
            >
              <div className="w-[240px] h-[240px] sm:w-[280px] sm:h-[280px] rounded-full bg-[#FFFFFF] border-4 border-white/20 shadow-2xl flex items-center justify-center overflow-hidden p-5">
                <Image
                  src={`/assets/doodles/doodle_${doodle.no}.png`}
                  alt={`No.${doodle.no} ${doodle.name}`}
                  width={260}
                  height={260}
                  className="w-full h-full object-contain select-none"
                />
              </div>
              <span className="px-3 py-1 rounded-full bg-white/15 text-white/90 text-[11.5px] font-semibold">
                キャラクターアイコン · No.{doodle.no} {doodle.name}
              </span>
            </div>
          )}

          {hasGallery && total > 1 && onChangePhotoIndex && (
            <>
              <button
                type="button"
                aria-label="前の写真"
                onClick={(e) => {
                  e.stopPropagation();
                  onChangePhotoIndex((safeIdx - 1 + total) % total);
                }}
                className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center smooth-tap"
              >
                <AppIcon name="chevronLeft" className="w-5 h-5" />
              </button>
              <button
                type="button"
                aria-label="次の写真"
                onClick={(e) => {
                  e.stopPropagation();
                  onChangePhotoIndex((safeIdx + 1) % total);
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center smooth-tap"
              >
                <AppIcon name="chevronRight" className="w-5 h-5" />
              </button>
            </>
          )}
        </div>

        <div
          onClick={(e) => e.stopPropagation()}
          className="px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom,0px))] text-center shrink-0"
        >
          {resolvedCaption ? (
            <p className="text-xs text-white/90">{resolvedCaption}</p>
          ) : (
            <p className="text-[11px] text-white/55">背景をタップすると閉じます</p>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
