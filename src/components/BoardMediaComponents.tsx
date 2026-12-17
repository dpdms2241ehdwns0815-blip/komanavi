'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { PhotoLightbox } from '@/components/PhotoLightbox';
import { useCachedImageSrc } from '@/hooks/useCachedImageSrc';
import { prefetchPublicImages } from '@/lib/media/publicImageCache';
import {
  BOARD_MAX_EMBED_LINKS,
  parseExternalMediaEmbed,
  resolveBoardPostEmbedUrls,
} from '@/lib/boardMedia';
import type { BoardPostImage } from '@/types/komanavi';

export function ShimmerBoardImg({
  src,
  alt,
  width,
  height,
  objectFit = 'cover',
}: {
  src: string;
  alt: string;
  width: number;
  height: number;
  objectFit?: 'cover' | 'contain';
}) {
  const cached = useCachedImageSrc(src);
  const resolvedSrc = cached.src || src;
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = useState(() => cached.isCachedSync);

  useEffect(() => {
    const el = imgRef.current;
    if (cached.isCachedSync || (el && el.complete && el.naturalWidth > 0)) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [resolvedSrc, cached.isCachedSync]);

  return (
    <>
      {!loaded && (
        <span aria-hidden="true" className="kn-skeleton-block absolute inset-0 pointer-events-none" />
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={resolvedSrc}
        alt={alt}
        width={width}
        height={height}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => {
          cached.onImageError();
          setLoaded(true);
        }}
        className={`relative z-10 w-full ${
          objectFit === 'contain' ? 'h-auto max-h-[75dvh] object-contain mx-auto' : 'h-full object-cover'
        } transition-opacity duration-150 ${loaded ? 'opacity-100' : 'opacity-0'}`}
      />
    </>
  );
}

/**
 * Compact feed-list thumbnail strip:
 * - Strictly loads 320px `thumbUrl` only (`loading="lazy" decoding="async"`)
 * - Uses fixed aspect ratio container + `width`/`height` attributes to prevent CLS
 * - Shows `+N` badge on multi-image posts
 */
export function BoardFeedMediaStrip({
  images,
  onSelectIndex,
}: {
  images?: BoardPostImage[];
  onSelectIndex?: (index: number) => void;
}) {
  if (!images || images.length === 0) return null;

  if (images.length === 1) {
    const img = images[0];
    return (
      <div className="mt-2">
        <button
          type="button"
          onClick={(e) => {
            if (!onSelectIndex) return;
            e.stopPropagation();
            onSelectIndex(0);
          }}
          className="relative block w-full max-w-full aspect-[16/10] rounded-xl overflow-hidden bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] smooth-tap"
        >
          <ShimmerBoardImg
            src={img.thumbUrl || img.url}
            alt="添付画像"
            width={img.width || 960}
            height={img.height || 600}
          />
          {img.mode === 'hd' && (
            <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-black/65 text-white text-[11px] font-bold tracking-wide">
              HD
            </span>
          )}
        </button>
      </div>
    );
  }

  const visible = images.slice(0, 3);
  const extraCount = images.length - visible.length;

  return (
    <div className="mt-2 grid grid-cols-3 gap-1.5 max-w-full">
      {visible.map((img, idx) => {
        const showMoreBadge = idx === visible.length - 1 && extraCount > 0;
        const showTotalBadge = idx === visible.length - 1 && extraCount === 0 && images.length > 1;
        return (
          <button
            key={`${img.assetId ?? img.thumbUrl}-${idx}`}
            type="button"
            onClick={(e) => {
              if (!onSelectIndex) return;
              e.stopPropagation();
              onSelectIndex(idx);
            }}
            className="relative aspect-square rounded-xl overflow-hidden bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] smooth-tap"
          >
            <ShimmerBoardImg
              src={img.thumbUrl || img.url}
              alt={`添付画像 ${idx + 1}`}
              width={640}
              height={640}
            />
            {showMoreBadge && (
              <span className="absolute inset-0 bg-black/50 text-white font-num text-[14px] font-bold flex items-center justify-center">
                +{extraCount}
              </span>
            )}
            {showTotalBadge && (
              <span className="absolute bottom-1 right-1 px-1.5 py-0.5 kn-tag bg-black/65 text-white font-num">
                {images.length}枚
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Post detail image gallery: displays crisp images with aspect-ratio lock
 * and opens full-resolution WebP in `BoardImageLightboxModal` on tap.
 */
export function BoardDetailImageGallery({
  images,
  onOpenLightbox,
}: {
  images?: BoardPostImage[];
  onOpenLightbox: (index: number) => void;
}) {
  useEffect(() => {
    if (!images || images.length === 0) return;
    prefetchPublicImages(
      images.map((img) => img.url || img.thumbUrl),
      12
    );
  }, [images]);

  if (!images || images.length === 0) return null;

  return (
    <div className="pt-2 space-y-2.5">
      {images.map((img, idx) => {
        const hasDims = Boolean(img.width && img.height && img.width > 0 && img.height > 0);
        return (
          <button
            key={`${img.assetId ?? img.url}-${idx}`}
            type="button"
            onClick={() => onOpenLightbox(idx)}
            className="relative block w-full rounded-2xl overflow-hidden bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] smooth-tap"
            style={hasDims ? { aspectRatio: `${img.width} / ${img.height}`, maxHeight: '75dvh' } : undefined}
          >
            <ShimmerBoardImg
              src={img.url || img.thumbUrl}
              alt={images.length === 1 ? '添付画像' : `添付画像 ${idx + 1}`}
              width={img.width || 1200}
              height={img.height || 900}
              objectFit="contain"
            />
            {img.mode === 'hd' && (
              <span className="absolute bottom-2 right-2 z-20 px-2 py-0.5 rounded-md bg-black/70 text-white text-[11px] font-bold">
                HD
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * External media embed card ($0 server cost):
 * - YouTube (standard / Shorts / youtu.be): Facade thumbnail + play button; mounts iframe ONLY on tap
 * - X / Twitter / Instagram / generic https:// link: minimal domain + icon preview card
 */
export function BoardExternalEmbedCard({
  url,
  compact = false,
}: {
  url?: string | null;
  compact?: boolean;
}) {
  const [iframeActive, setIframeActive] = useState(false);
  const parsed = parseExternalMediaEmbed(url);
  const parsedUrl = parsed?.url ?? '';

  useEffect(() => {
    setIframeActive(false);
  }, [parsedUrl]);

  if (!parsed) return null;

  if (parsed.provider === 'youtube' && parsed.thumbnailUrl && parsed.embedIframeUrl) {
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className="mt-2 w-full min-w-0 max-w-full rounded-2xl overflow-hidden bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)]"
      >
        <div className="relative w-full aspect-video bg-[#191F28]">
          {iframeActive && !compact ? (
            <iframe
              src={parsed.embedIframeUrl}
              title="YouTube 動画プレーヤー"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              className="absolute inset-0 w-full h-full border-0"
            />
          ) : (
            <button
              type="button"
              aria-label="YouTube動画を再生"
              onClick={(e) => {
                e.stopPropagation();
                if (compact) {
                  window.open(parsed.url, '_blank', 'noopener,noreferrer');
                } else {
                  setIframeActive(true);
                }
              }}
              className="relative block w-full h-full group"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={parsed.thumbnailUrl}
                alt="YouTube動画サムネイル"
                width={480}
                height={360}
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity"
              />
              <span className="absolute inset-0 flex items-center justify-center bg-black/20">
                <span className="w-12 h-12 rounded-full bg-black/75 text-white flex items-center justify-center shadow-[var(--kn-shadow-sm)] group-hover:scale-105 transition-transform">
                  <AppIcon name="play" className="w-5 h-5 translate-x-0.5" />
                </span>
              </span>
              <span className="absolute top-2 left-2 px-2 py-0.5 kn-tag bg-black/70 text-white">
                {parsed.label}
              </span>
            </button>
          )}
        </div>
        <a
          href={parsed.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="px-3 py-2 flex items-center justify-between gap-2 min-w-0 text-[12px] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] transition-colors"
        >
          <span className="min-w-0 flex-1 truncate font-medium text-[var(--kn-text-primary)]">
            {parsed.host}
            {parsed.displayPath}
          </span>
          <AppIcon name="chevronRight" className="w-3.5 h-3.5 text-[var(--kn-text-muted)] shrink-0" />
        </a>
      </div>
    );
  }

  const badgeLabel =
    parsed.provider === 'x'
      ? 'X'
      : parsed.provider === 'instagram'
        ? 'IG'
        : 'LINK';

  return (
    <a
      href={parsed.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="mt-2 w-full min-w-0 max-w-full overflow-hidden px-3 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] flex items-center justify-between gap-2.5 transition-colors smooth-tap"
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <span className="w-8 h-8 rounded-xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[11px] font-bold text-[var(--kn-text-primary)] flex items-center justify-center shrink-0">
          {parsed.provider === 'link' ? <AppIcon name="link" className="w-4 h-4" /> : badgeLabel}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold text-[var(--kn-text-secondary)] truncate">
            {parsed.label}
          </div>
          <div className="text-[12px] font-medium text-[var(--kn-text-primary)] truncate">
            {parsed.host}
            {parsed.displayPath}
          </div>
        </div>
      </div>
      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
    </a>
  );
}

/**
 * Renders deduplicated external media embed cards capped to `maxCount`
 * (defaults to `1` in compact feed mode, `BOARD_MAX_EMBED_LINKS` in detail/preview).
 */
export function BoardExternalEmbedList({
  embedUrl,
  body,
  urls,
  compact = false,
  maxCount,
}: {
  embedUrl?: string | null;
  body?: string | null;
  urls?: string[];
  compact?: boolean;
  maxCount?: number;
}) {
  const cap = maxCount ?? (compact ? 1 : BOARD_MAX_EMBED_LINKS);
  const resolved = urls
    ? resolveBoardPostEmbedUrls(urls[0], urls.slice(1).join(' '), BOARD_MAX_EMBED_LINKS)
    : resolveBoardPostEmbedUrls(embedUrl, body, BOARD_MAX_EMBED_LINKS);
  if (resolved.length === 0) return null;

  const visible = resolved.slice(0, cap);
  const extraCount = resolved.length - visible.length;

  return (
    <div className="w-full min-w-0 max-w-full space-y-1.5">
      {visible.map((itemUrl) => (
        <BoardExternalEmbedCard key={itemUrl} url={itemUrl} compact={compact} />
      ))}
      {compact && extraCount > 0 && (
        <div className="px-1 text-[11px] font-medium text-[var(--kn-text-muted)]">
          他 {extraCount} 件のリンク
        </div>
      )}
    </div>
  );
}

/**
 * Fullscreen Lightbox modal for inspecting full-resolution board images,
 * powered by the unified `PhotoLightbox`.
 */
export function BoardImageLightboxModal({
  images,
  index,
  onChangeIndex,
  onClose,
}: {
  images: BoardPostImage[];
  index: number;
  onChangeIndex: (nextIndex: number) => void;
  onClose: () => void;
}) {
  const items = images.map((img, idx) => ({
    id: img.assetId ?? `${img.url || img.thumbUrl}-${idx}`,
    url: img.url,
    fallbackUrl: img.thumbUrl,
    width: img.width || 1200,
    height: img.height || 900,
    alt: `拡大画像 ${idx + 1}`,
    subtitle: `${idx + 1} / ${images.length}`,
    badge: img.mode === 'hd' ? 'HD' : undefined,
    fileName: `komanavi-board-${idx + 1}.webp`,
  }));

  return (
    <PhotoLightbox
      open={images.length > 0}
      items={items}
      index={index}
      onChangeIndex={onChangeIndex}
      onClose={onClose}
      ariaLabel="掲示板画像の拡大表示"
      chromeMode="bar"
      allowSave
      indicatorMode="dots"
      stagePadding="md"
      imageClassName="rounded-lg"
    />
  );
}
