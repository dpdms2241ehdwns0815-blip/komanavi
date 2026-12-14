'use client';

import React from 'react';
import Image from 'next/image';
import { AppIcon } from '@/components/AppIcon';
import { CachedNextImage } from '@/components/CachedImage';
import { EditorialPhoto } from '@/components/EditorialPhoto';
import { isDefaultDoodleAssetUrl } from '@/components/UserAvatar';
import { ModalPortal } from '@/components/ModalPortal';
import { DOODLE_LIST } from '@/data/constants';
import { usePhotoZoom } from '@/hooks/usePhotoZoom';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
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
  leadingAvatar?: boolean;
  photoIndex?: number;
  onChangePhotoIndex?: (nextIdx: number) => void;
  onClose: () => void;
}

type LightboxSlide =
  | { kind: 'avatar'; customPhotoUrl?: string | null; doodleIdx?: number; caption?: string }
  | { kind: 'photo'; photo: KomaPhotoItem };

function DoodleLightboxCircle({
  src,
  alt,
  badge,
  stopProp,
  pointerNone,
}: {
  src: string;
  alt: string;
  badge?: string;
  stopProp?: boolean;
  pointerNone?: boolean;
}) {
  return (
    <div
      onClick={stopProp ? (e) => e.stopPropagation() : undefined}
      className={`flex flex-col items-center gap-3${pointerNone ? ' pointer-events-none' : ''}`}
    >
      <div className="w-[240px] h-[240px] sm:w-[280px] sm:h-[280px] rounded-full bg-[#FFFFFF] border-4 border-white/20 shadow-2xl flex items-center justify-center overflow-hidden p-5">
        <Image
          src={src}
          alt={alt}
          width={260}
          height={260}
          className="w-full h-full object-contain select-none"
        />
      </div>
      {badge && (
        <span className="px-3 py-1 kn-tag bg-white/15 text-white/90 text-[11.5px]">
          {badge}
        </span>
      )}
    </div>
  );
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
  leadingAvatar = false,
  photoIndex = 0,
  onChangePhotoIndex,
  onClose,
}: KomaAvatarLightboxProps) {
  useOverlayLock(open, onClose);
  useSystemBarOverride(
    open,
    { topColor: '#000000', bottomColor: '#000000', dark: true },
    { topColor: '#000000', bottomColor: '#000000', dark: true }
  );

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
    suppressClick: boolean;
  }>({ active: false, mode: null, sx: 0, sy: 0, dx: 0, dy: 0, t0: 0, pointerId: null, suppressClick: false });

  const basePhotos = photos ?? [];
  const slides: LightboxSlide[] =
    basePhotos.length > 0
      ? [
          ...(leadingAvatar ? [{ kind: 'avatar' as const, customPhotoUrl, doodleIdx, caption }] : []),
          ...basePhotos.map((photo) => ({ kind: 'photo' as const, photo })),
        ]
      : [];
  const hasGallery = slides.length > 0;
  const total = hasGallery ? slides.length : 1;
  const safeIdx = hasGallery ? ((photoIndex % total) + total) % total : 0;
  const activeSlide = hasGallery ? slides[safeIdx] : undefined;

  const resolvedCustomUrl =
    activeSlide?.kind === 'photo'
      ? (activeSlide.photo.customUrl ?? undefined)
      : activeSlide?.kind === 'avatar'
        ? (activeSlide.customPhotoUrl ?? undefined)
        : (customPhotoUrl ?? undefined);
  const resolvedScene =
    activeSlide?.kind === 'photo'
      ? activeSlide.photo.scene
      : activeSlide?.kind === 'avatar'
        ? undefined
        : scene;
  const resolvedCaption =
    activeSlide?.kind === 'photo'
      ? activeSlide.photo.caption
      : activeSlide?.kind === 'avatar'
        ? activeSlide.caption
        : caption;

  const zoom = usePhotoZoom({
    resetKey: `${open ? '1' : '0'}:${safeIdx}:${resolvedCustomUrl ?? resolvedScene ?? ''}`,
    disabled: !open,
  });

  if (!open) return null;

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
    swipeStateRef.current = {
      active: true,
      mode: 'pending',
      sx: x,
      sy: y,
      dx: 0,
      dy: 0,
      t0: Date.now(),
      pointerId,
      suppressClick: false,
    };
  };

  const moveSwipe = (x: number, y: number, pointerId: number | null) => {
    const st = swipeStateRef.current;
    if (!st.active || (pointerId !== null && st.pointerId !== pointerId)) return;
    const rawDx = x - st.sx;
    const rawDy = y - st.sy;
    if (st.mode === 'pending') {
      if (Math.hypot(rawDx, rawDy) < 12) return;
      if (hasGallery && total > 1 && onChangePhotoIndex && Math.abs(rawDx) > Math.abs(rawDy) * 1.5) {
        st.mode = 'horizontal';
        st.suppressClick = true;
        st.sx = x;
        st.t0 = Date.now();
      } else if (rawDy > 0 && rawDy >= Math.abs(rawDx) * 0.85) {
        st.mode = 'vertical';
        st.suppressClick = true;
        st.sy = y;
        st.t0 = Date.now();
      } else {
        st.active = false;
        st.mode = null;
        return;
      }
    }
    if (st.mode === 'horizontal' && swipeTrackRef.current) {
      const dragDx = x - st.sx;
      const isEdge = (safeIdx === 0 && dragDx > 0) || (safeIdx === total - 1 && dragDx < 0);
      const damped = isEdge
        ? (dragDx < 0 ? -1 : 1) * Math.round(56 * (1 - Math.exp(-(Math.abs(dragDx) * 0.42) / 56)))
        : dragDx;
      st.dx = damped;
      const boxW = swipeTrackRef.current.parentElement?.clientWidth || 360;
      const slidePct = (damped / boxW) * (100 / total);
      swipeTrackRef.current.style.transition = 'none';
      swipeTrackRef.current.style.transform = `translate3d(${-safeIdx * (100 / total) + slidePct}%, 0, 0)`;
    } else if (st.mode === 'vertical' && lightboxWrapRef.current) {
      st.dy = Math.max(0, y - st.sy);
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
      window.setTimeout(() => {
        swipeStateRef.current.suppressClick = false;
      }, 240);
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
      window.setTimeout(() => {
        swipeStateRef.current.suppressClick = false;
      }, 240);
    }
  };

  const stopNavGesture = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const stepPhoto = (e: React.MouseEvent, delta: number) => {
    e.preventDefault();
    e.stopPropagation();
    if (!onChangePhotoIndex || total <= 1) return;
    swipeStateRef.current.active = false;
    swipeStateRef.current.mode = null;
    swipeStateRef.current.suppressClick = true;
    window.setTimeout(() => {
      swipeStateRef.current.suppressClick = false;
    }, 260);
    onChangePhotoIndex((safeIdx + delta + total) % total);
  };

  const zoomLayerStyle: React.CSSProperties = {
    transform: `translate3d(${zoom.offset.x}px, ${zoom.offset.y}px, 0) scale(${zoom.scale})`,
    transition: zoom.isAnimating
      ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
      : 'none',
    willChange: 'transform',
  };

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${name}のプロフィール写真`}
        onClick={(e) => {
          if (zoom.consumeSuppressedClick() || zoom.isZoomed) return;
          if (swipeStateRef.current.suppressClick) {
            swipeStateRef.current.suppressClick = false;
            return;
          }
          if (e.target !== e.currentTarget && e.target !== lightboxWrapRef.current) return;
          onClose();
        }}
        className="absolute inset-0 z-[80] bg-black/95 text-white flex flex-col justify-between anim-fade"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="px-4 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-2 flex items-center justify-between gap-2 shrink-0"
        >
          <div className="min-w-0 flex items-center gap-2">
            <div className="min-w-0">
              <div className="text-sm font-bold truncate">{name}</div>
              {(subtitle || (hasGallery && total > 1)) && (
                <div className="text-[11px] text-white/70 truncate font-num">
                  {[hasGallery && total > 1 ? `${safeIdx + 1} / ${total}` : null, subtitle].filter(Boolean).join(' · ')}
                </div>
              )}
            </div>
            {zoom.isZoomed && (
              <button
                type="button"
                onClick={() => zoom.resetZoom(true)}
                aria-label="拡大率をリセット"
                className="px-2 py-0.5 rounded-full bg-white/15 text-[11px] font-num font-bold text-white/90 shrink-0 smooth-tap"
              >
                {Math.round(zoom.scale * 100)}%
              </button>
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
          ref={(el) => {
            lightboxWrapRef.current = el;
            zoom.stageRef.current = el;
          }}
          onTouchStart={(e) => {
            zoom.handlers.onTouchStart(e);
            if (e.touches.length >= 2 || zoom.isZoomed) {
              swipeStateRef.current.active = false;
              swipeStateRef.current.mode = null;
              return;
            }
            if (e.touches.length === 1) beginSwipe(e.touches[0].clientX, e.touches[0].clientY, null);
          }}
          onTouchMove={(e) => {
            zoom.handlers.onTouchMove(e);
            if (e.touches.length >= 2 || zoom.isZoomed) return;
            if (e.touches.length === 1) moveSwipe(e.touches[0].clientX, e.touches[0].clientY, null);
          }}
          onTouchEnd={(e) => {
            zoom.handlers.onTouchEnd(e);
            if (zoom.isZoomed || e.touches.length > 0) {
              swipeStateRef.current.active = false;
              swipeStateRef.current.mode = null;
              return;
            }
            endSwipe();
          }}
          onTouchCancel={() => {
            zoom.handlers.onTouchCancel();
            swipeStateRef.current.active = false;
            resetLightboxGesture(true);
          }}
          onPointerDown={(e) => {
            if (e.pointerType === 'touch' || e.button !== 0 || zoom.isZoomed) return;
            beginSwipe(e.clientX, e.clientY, e.pointerId);
          }}
          onPointerMove={(e) => {
            if (e.pointerType === 'touch' || zoom.isZoomed) return;
            moveSwipe(e.clientX, e.clientY, e.pointerId);
          }}
          onPointerUp={() => {
            if (zoom.isZoomed) return;
            endSwipe();
          }}
          onPointerCancel={() => {
            swipeStateRef.current.active = false;
            resetLightboxGesture(true);
          }}
          onMouseDown={zoom.handlers.onMouseDown}
          onMouseMove={zoom.handlers.onMouseMove}
          onMouseUp={zoom.handlers.onMouseUp}
          onMouseLeave={zoom.handlers.onMouseLeave}
          onDoubleClick={zoom.handlers.onDoubleClick}
          style={{ touchAction: 'none' }}
          className={`relative flex-1 min-h-0 w-full flex items-center justify-center p-4 select-none overflow-hidden touch-none ${
            zoom.isZoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
          }`}
        >
          {hasGallery && total > 1 ? (
            <div onClick={(e) => e.stopPropagation()} className="relative w-full h-full max-w-full max-h-[75dvh] overflow-hidden">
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
                {slides.map((sl, i) => (
                  <div
                    key={i}
                    style={{ width: `${100 / total}%` }}
                    className="relative h-full shrink-0 flex items-center justify-center px-1 overflow-hidden"
                  >
                    <div
                      style={i === safeIdx ? zoomLayerStyle : undefined}
                      className="w-full h-full flex items-center justify-center"
                    >
                      {sl.kind === 'avatar' ? (
                        sl.customPhotoUrl && !isDefaultDoodleAssetUrl(sl.customPhotoUrl) ? (
                          <div className="relative w-full h-full">
                            <CachedNextImage
                              src={sl.customPhotoUrl}
                              alt={sl.caption || `${name}のプロフィール写真`}
                              fill
                              sizes="100vw"
                              className="object-contain pointer-events-none"
                            />
                          </div>
                        ) : (
                          <DoodleLightboxCircle
                            src={sl.customPhotoUrl && isDefaultDoodleAssetUrl(sl.customPhotoUrl) ? sl.customPhotoUrl : `/assets/doodles/doodle_${doodle.no}.png`}
                            alt={`No.${doodle.no} ${doodle.name}`}
                            badge={`代表プロフィール画像 · No.${doodle.no} ${doodle.name}`}
                            pointerNone
                          />
                        )
                      ) : sl.photo.customUrl ? (
                        isDefaultDoodleAssetUrl(sl.photo.customUrl) ? (
                          <DoodleLightboxCircle
                            src={sl.photo.customUrl}
                            alt={sl.photo.caption || `${name}のプロフィール写真 ${i + 1}`}
                            pointerNone
                          />
                        ) : (
                          <div className="relative w-full h-full">
                            <CachedNextImage
                              src={sl.photo.customUrl}
                              alt={sl.photo.caption || `${name}のプロフィール写真 ${i + 1}`}
                              fill
                              sizes="100vw"
                              className="object-contain pointer-events-none"
                            />
                          </div>
                        )
                      ) : (
                        <div className="relative aspect-[4/5] w-full max-w-[min(100%,440px)] rounded-3xl overflow-hidden border border-white/15 shadow-2xl">
                          <EditorialPhoto scene={sl.photo.scene} caption={sl.photo.caption} />
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : resolvedCustomUrl ? (
            <div style={zoomLayerStyle} className="w-full h-full max-w-full max-h-[75dvh] flex items-center justify-center">
              {isDefaultDoodleAssetUrl(resolvedCustomUrl) ? (
                <DoodleLightboxCircle
                  src={resolvedCustomUrl}
                  alt={resolvedCaption || `${name}のプロフィール写真`}
                  stopProp
                />
              ) : (
                <div onClick={(e) => e.stopPropagation()} className="relative w-full h-full">
                  <CachedNextImage
                    src={resolvedCustomUrl}
                    alt={resolvedCaption || `${name}のプロフィール写真`}
                    fill
                    sizes="100vw"
                    className="object-contain pointer-events-none"
                  />
                </div>
              )}
            </div>
          ) : resolvedScene ? (
            <div style={zoomLayerStyle} className="w-full h-full flex items-center justify-center">
              <div
                onClick={(e) => e.stopPropagation()}
                className="relative aspect-[4/5] w-full max-w-[min(100%,440px)] rounded-3xl overflow-hidden border border-white/15 shadow-2xl"
              >
                <EditorialPhoto scene={resolvedScene} caption={resolvedCaption} />
              </div>
            </div>
          ) : (
            <div style={zoomLayerStyle} className="flex items-center justify-center">
              <DoodleLightboxCircle
                src={`/assets/doodles/doodle_${doodle.no}.png`}
                alt={`No.${doodle.no} ${doodle.name}`}
                badge={`キャラクターアイコン · No.${doodle.no} ${doodle.name}`}
                stopProp
              />
            </div>
          )}

          {hasGallery && total > 1 && onChangePhotoIndex && !zoom.isZoomed && (
            <>
              {(
                [
                  { delta: -1, label: '前の写真', icon: 'chevronLeft' as const, sideClass: 'left-2' },
                  { delta: 1, label: '次の写真', icon: 'chevronRight' as const, sideClass: 'right-2' },
                ] as const
              ).map(({ delta, label, icon, sideClass }) => (
                <div
                  key={icon}
                  onTouchStart={stopNavGesture}
                  onTouchMove={stopNavGesture}
                  onTouchEnd={stopNavGesture}
                  onTouchCancel={stopNavGesture}
                  onPointerDown={stopNavGesture}
                  onPointerMove={stopNavGesture}
                  onPointerUp={stopNavGesture}
                  onPointerCancel={stopNavGesture}
                  onClick={(e) => e.stopPropagation()}
                  className={`absolute ${sideClass} top-1/2 -translate-y-1/2 z-30 p-1`}
                >
                  <button
                    type="button"
                    aria-label={label}
                    onClick={(e) => stepPhoto(e, delta)}
                    className="w-10 h-10 rounded-full bg-black/65 hover:bg-black/80 ring-1 ring-white/15 text-white flex items-center justify-center smooth-tap"
                  >
                    <AppIcon name={icon} className="w-5 h-5 pointer-events-none" />
                  </button>
                </div>
              ))}
            </>
          )}
        </div>

        <div
          onClick={(e) => e.stopPropagation()}
          className="px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom,0px))] text-center shrink-0 space-y-2"
        >
          {hasGallery && total > 1 && onChangePhotoIndex && (
            <div className="flex items-center justify-center gap-1.5">
              {slides.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={`${i + 1}枚目の写真`}
                  onClick={() => onChangePhotoIndex(i)}
                  className={`h-1.5 rounded-full transition-[width,background-color] ${
                    i === safeIdx ? 'w-5 bg-white' : 'w-1.5 bg-white/40 hover:bg-white/70'
                  }`}
                />
              ))}
            </div>
          )}
          {resolvedCaption && (
            <p className="text-xs text-white/90">{resolvedCaption}</p>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
