'use client';

import React from 'react';
import { AppIcon } from '@/components/AppIcon';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { CachedNativeImg, CachedNextImage } from '@/components/CachedImage';
import { prefetchPublicImages } from '@/lib/media/publicImageCache';
import type { CampusFeedPost, PhotoFilterPreset } from '@/lib/campusFeed';

export function renderFeedPostText(caption: string) {
  const divider = caption.indexOf('\n\n');
  if (divider <= 0) return <>{caption}</>;
  const title = caption.slice(0, divider).trim();
  const body = caption.slice(divider + 2).trim();
  if (!title || title.length > 80 || !body) return <>{caption}</>;
  return <><strong className="block mb-1 text-[16px] font-bold leading-[1.5]">{title}</strong><span>{body}</span></>;
}

export const FILTER_CSS: Record<PhotoFilterPreset, string> = {
  none: '',
  mono: 'grayscale contrast-110',
  film: 'sepia-[.22] contrast-[1.04] brightness-[1.02]',
  vivid: 'saturate-125 contrast-105',
};

export function CampusFeedLikeIcon({ liked }: { liked: boolean }) {
  const previousLiked = React.useRef(liked);
  const [burst, setBurst] = React.useState(0);

  React.useEffect(() => {
    if (liked && !previousLiked.current) setBurst((count) => count + 1);
    previousLiked.current = liked;
  }, [liked]);

  return (
    <span key={burst} aria-hidden="true" className={`koma-feed-heart ${liked && burst > 0 ? 'koma-feed-heart-celebrate' : ''}`}>
      <AppIcon name={liked ? 'heartFilled' : 'heart'} className="size-5 shrink-0" />
      {liked && burst > 0 && (
        <span className="koma-feed-heart-sparks">
          <span /><span /><span /><span /><span />
        </span>
      )}
    </span>
  );
}

export function CampusFeedPhotoGallery({
  photos,
  filterPreset = 'none',
  onOpen,
}: {
  photos: readonly string[];
  filterPreset?: PhotoFilterPreset;
  onOpen: (index: number) => void;
}) {
  const visibleCount = Math.min(photos.length, 4);
  if (!visibleCount) return null;

  return (
    <div role="group" aria-label={`投稿写真（全${photos.length}枚）`} data-count={visibleCount} className="koma-feed-photos">
      {photos.slice(0, visibleCount).map((url, index) => {
        const more = index === visibleCount - 1 ? photos.length - visibleCount : 0;
        return (
          <button
            type="button"
            key={`${url}-${index}`}
            className={`koma-feed-photo ${index === 0 ? 'koma-feed-photo-lead' : ''}`}
            aria-label={`写真 ${index + 1}を開く${more > 0 ? `（ほか${more}枚）` : ''}`}
            onClick={(event) => {
              event.stopPropagation();
              onOpen(index);
            }}
          >
            <CachedNativeImg
              src={url}
              alt=""
              loading="lazy"
              decoding="async"
              draggable={false}
              className={`${visibleCount === 1 ? 'block max-w-full max-h-[clamp(14rem,72vw,23rem)] object-contain' : ''} ${FILTER_CSS[filterPreset]}`}
            />
            {index === 0 && photos.length > 2 && (
              <span className="koma-feed-photo-badge" aria-hidden="true">
                <CampusIcon name="camera" className="size-3 shrink-0" />
                {photos.length}枚
              </span>
            )}
            {more > 0 && <span className="koma-feed-photo-badge" aria-hidden="true">+{more}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function KomaEditorialVisual({
  post,
  slideIdx,
  edgeToEdge = false,
  feedBleed = false,
  showDots = false,
  onChangeSlide,
  onTapMedia,
  onOpenFullscreen,
  onDoubleTapSave,
}: {
  post: CampusFeedPost;
  slideIdx: number;
  edgeToEdge?: boolean;
  feedBleed?: boolean;
  showDots?: boolean;
  onChangeSlide: (nextIdx: number) => void;
  onTapMedia?: (index: number) => void;
  onOpenFullscreen?: (index: number) => void;
  onDoubleTapSave: () => void;
}) {
  const photos = React.useMemo(
    () => (post.photoUrls && post.photoUrls.length > 0 ? post.photoUrls : post.photoUrl ? [post.photoUrl] : []),
    [post.photoUrls, post.photoUrl]
  );
  const filterCls = FILTER_CSS[post.filterPreset ?? 'none'];
  const [saveFlash, setSaveFlash] = React.useState(0);
  React.useEffect(() => {
    if (photos.length > 0) {
      prefetchPublicImages(photos, 8);
    }
  }, [photos]);
  React.useEffect(() => {
    if (!saveFlash) return;
    const t = window.setTimeout(() => setSaveFlash(0), 650);
    return () => window.clearTimeout(t);
  }, [saveFlash]);
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const swipeRef = React.useRef<{
    active: boolean;
    locked: boolean;
    sx: number;
    sy: number;
    dx: number;
    t0: number;
    swiped: boolean;
    pointerId: number | null;
    source: 'touch' | 'pointer' | null;
  }>({ active: false, locked: false, sx: 0, sy: 0, dx: 0, t0: 0, swiped: false, pointerId: null, source: null });

  if (photos.length > 0) {
    const total = photos.length;
    const safeIdx = Math.max(0, Math.min(total - 1, slideIdx));

    const snapTrack = (targetIdx: number, animate = true, durationMs = 300) => {
      const track = trackRef.current;
      if (!track || total <= 1) return;
      const reduced = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
      track.style.transition = animate && !reduced ? `transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1)` : 'none';
      track.style.transform = `translate3d(${-targetIdx * (100 / total)}%, 0, 0)`;
    };

    const startSwipe = (x: number, y: number, pointerId: number | null, source: 'touch' | 'pointer') => {
      if (total <= 1) return;
      swipeRef.current = { active: true, locked: false, sx: x, sy: y, dx: 0, t0: Date.now(), swiped: false, pointerId, source };
    };

    const moveSwipe = (x: number, y: number, pointerId: number | null, source: 'touch' | 'pointer', stopProp: () => void) => {
      const st = swipeRef.current;
      if (!st.active || st.source !== source || (pointerId !== null && st.pointerId !== pointerId) || total <= 1) return;
      const rawDx = x - st.sx;
      const rawDy = y - st.sy;
      if (!st.locked) {
        if (Math.hypot(rawDx, rawDy) < 12) return;
        if (Math.abs(rawDx) > Math.abs(rawDy) * 1.5) {
          st.locked = true;
          st.swiped = true;
          st.sx = x;
          st.t0 = Date.now();
          stopProp();
        } else {
          st.active = false;
          return;
        }
      }
      stopProp();
      const dragDx = x - st.sx;
      const isEdge = (safeIdx === 0 && dragDx > 0) || (safeIdx === total - 1 && dragDx < 0);
      const damped = isEdge
        ? (dragDx < 0 ? -1 : 1) * Math.round(52 * (1 - Math.exp(-(Math.abs(dragDx) * 0.44) / 52)))
        : dragDx;
      st.dx = damped;
      const track = trackRef.current;
      if (track) {
        const boxW = track.parentElement?.clientWidth || 360;
        const pct = (damped / boxW) * (100 / total);
        track.style.transition = 'none';
        track.style.transform = `translate3d(${-safeIdx * (100 / total) + pct}%, 0, 0)`;
      }
    };

    const endSwipe = (pointerId: number | null, source: 'touch' | 'pointer') => {
      const st = swipeRef.current;
      if (!st.active || st.source !== source || (pointerId !== null && st.pointerId !== pointerId)) return;
      const wasLocked = st.locked;
      const dx = st.dx;
      const velocity = Math.abs(dx) / Math.max(1, Date.now() - st.t0);
      st.active = false;
      st.locked = false;
      st.pointerId = null;
      st.source = null;
      if (wasLocked) {
        const boxW = trackRef.current?.parentElement?.clientWidth || 360;
        const threshold = Math.max(40, boxW * 0.16);
        const fastFlick = Math.abs(dx) >= 20 && velocity >= 0.28;
        const snapMs = Math.round(Math.max(200, Math.min(320, 320 - Math.min(2.0, velocity) * 65)));
        if ((dx < -threshold || (dx < 0 && fastFlick)) && safeIdx < total - 1) {
          snapTrack(safeIdx + 1, true, snapMs);
          onChangeSlide(safeIdx + 1);
        } else if ((dx > threshold || (dx > 0 && fastFlick)) && safeIdx > 0) {
          snapTrack(safeIdx - 1, true, snapMs);
          onChangeSlide(safeIdx - 1);
        } else {
          snapTrack(safeIdx, true, snapMs);
        }
        window.setTimeout(() => {
          swipeRef.current.swiped = false;
        }, 70);
      } else {
        swipeRef.current.swiped = false;
      }
    };

    return (
      <div
        data-no-chapter-swipe={total > 1 ? 'strict' : undefined}
        style={total > 1 ? { touchAction: 'pan-y' } : undefined}
        onTouchStart={(e) => {
          if (e.touches.length === 1) startSwipe(e.touches[0].clientX, e.touches[0].clientY, null, 'touch');
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 1) {
            moveSwipe(e.touches[0].clientX, e.touches[0].clientY, null, 'touch', () => e.stopPropagation());
          }
        }}
        onTouchEnd={() => endSwipe(null, 'touch')}
        onTouchCancel={() => {
          swipeRef.current.active = false;
          swipeRef.current.locked = false;
          swipeRef.current.swiped = false;
          snapTrack(safeIdx, true);
        }}
        onPointerDown={(e) => {
          if (e.pointerType === 'touch' || e.button !== 0) return;
          startSwipe(e.clientX, e.clientY, e.pointerId, 'pointer');
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'touch') return;
          moveSwipe(e.clientX, e.clientY, e.pointerId, 'pointer', () => e.stopPropagation());
        }}
        onPointerUp={(e) => {
          if (e.pointerType === 'touch') return;
          endSwipe(e.pointerId, 'pointer');
        }}
        onPointerCancel={() => {
          swipeRef.current.active = false;
          swipeRef.current.locked = false;
          swipeRef.current.swiped = false;
          snapTrack(safeIdx, true);
        }}
        onClick={(e) => {
          if (swipeRef.current.swiped) {
            e.stopPropagation();
            swipeRef.current.swiped = false;
            return;
          }
          if (onTapMedia) {
            e.stopPropagation();
            onTapMedia(safeIdx);
            return;
          }
          if (onOpenFullscreen) {
            e.stopPropagation();
            onOpenFullscreen(safeIdx);
          }
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onDoubleTapSave();
          setSaveFlash((k) => k + 1);
        }}
        className={`relative w-full bg-[var(--kn-surface-subtle)] overflow-hidden select-none ${
          onTapMedia ? 'cursor-pointer' : 'cursor-zoom-in'
        } ${
          edgeToEdge
            ? ''
            : feedBleed
              ? 'aspect-[4/3] sm:rounded-2xl sm:ring-1 sm:ring-inset sm:ring-black/[0.05]'
              : 'aspect-[4/3] rounded-2xl ring-1 ring-inset ring-black/[0.05]'
        }`}
      >
        <div
          ref={trackRef}
          style={{
            width: `${total * 100}%`,
            transform: `translate3d(${-safeIdx * (100 / total)}%, 0, 0)`,
            transition: 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
            willChange: total > 1 ? 'transform' : undefined,
          }}
          className={`flex ${edgeToEdge ? 'items-center' : 'h-full'}`}
        >
          {photos.map((photoSrc, i) => (
            <div
              key={`${photoSrc}-${i}`}
              style={{ width: `${100 / total}%` }}
              className={`relative shrink-0 ${edgeToEdge ? 'flex items-center justify-center' : 'h-full'}`}
            >
              {edgeToEdge ? (
                <CachedNativeImg
                  src={photoSrc}
                  alt={post.caption.slice(0, 24) || 'キャンパス投稿'}
                  decoding="async"
                  className={`w-full h-auto max-h-[78dvh] object-contain pointer-events-none ${filterCls}`}
                />
              ) : (
                <CachedNextImage
                  src={photoSrc}
                  alt={post.caption.slice(0, 24) || 'キャンパス投稿'}
                  fill
                  sizes="(min-width: 640px) 430px, 100vw"
                  className={`object-cover transition-[filter,transform,opacity] pointer-events-none ${filterCls}`}
                />
              )}
            </div>
          ))}
        </div>
        {saveFlash > 0 && (
          <div
            key={saveFlash}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
          >
            <span className="kn-save-flash flex h-14 w-14 items-center justify-center rounded-full bg-[#191F28]/65 text-white shadow-lg">
              <CampusIcon name="saved" className="h-7 w-7" />
            </span>
          </div>
        )}
        {photos.length > 1 && (
          <>
            <span className="pointer-events-none absolute top-3 right-3 rounded-full bg-[#191F28]/70 px-2.5 py-0.5 text-[11px] font-semibold tracking-tight text-white font-num tabular-nums">
              {safeIdx + 1}/{photos.length}
            </span>
            {safeIdx > 0 && (
              <button
                type="button"
                aria-label="前の写真"
                onTouchStart={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeSlide(safeIdx - 1);
                }}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-[#FFFFFF]/90 text-[var(--kn-text-primary)] flex items-center justify-center shadow-sm smooth-tap"
              >
                <CampusIcon name="chevronLeft" className="w-4 h-4" />
              </button>
            )}
            {safeIdx < photos.length - 1 && (
              <button
                type="button"
                aria-label="次の写真"
                onTouchStart={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeSlide(safeIdx + 1);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-[#FFFFFF]/90 text-[var(--kn-text-primary)] flex items-center justify-center shadow-sm smooth-tap"
              >
                <CampusIcon name="chevronRight" className="w-4 h-4" />
              </button>
            )}
            {showDots && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute bottom-2.5 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 rounded-full bg-[#191F28]/45 px-2 py-1"
              >
                {photos.map((_, idx) => (
                  <span
                    key={idx}
                    className={`rounded-full transition-[width,background-color] duration-200 ${
                      idx === safeIdx ? 'h-1.5 w-3.5 bg-white' : 'h-1.5 w-1.5 bg-white/55'
                    }`}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  return null;
}
