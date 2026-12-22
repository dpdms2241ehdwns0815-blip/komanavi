'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { useCachedImageSrc } from '@/hooks/useCachedImageSrc';

const RING_RADIUS = 16;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function getChatPhotoAspectSize(
  width?: number,
  height?: number,
  maxW = 260,
  maxH = 320
): { width: number; height: number } {
  if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: Math.min(220, maxW), height: Math.min(165, maxH) };
  }
  const scale = Math.min(maxW / width, maxH / height, 1);
  const scaledW = Math.max(96, Math.round(width * scale));
  const scaledH = Math.max(72, Math.round(height * scale));
  return { width: scaledW, height: scaledH };
}

export function ChatPhotoProgressBadge({ progress = 0 }: { progress?: number }) {
  const pct = Math.max(0, Math.min(100, Math.round(progress)));
  const dashOffset = RING_CIRCUMFERENCE * (1 - pct / 100);

  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-label={`読み込み ${pct}%`}
      className="px-3 py-2.5 rounded-2xl bg-[var(--kn-text-primary)] text-[var(--kn-brand-ink)] flex flex-col items-center justify-center gap-1 shadow-[var(--kn-shadow-sm)]"
    >
      <svg className="w-9 h-9 -rotate-90" viewBox="0 0 40 40" aria-hidden="true">
        <circle
          cx="20"
          cy="20"
          r={RING_RADIUS}
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.28"
          strokeWidth="3.5"
        />
        <circle
          cx="20"
          cy="20"
          r={RING_RADIUS}
          fill="none"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
          style={{ transition: 'stroke-dashoffset 160ms linear' }}
        />
      </svg>
      <span className="font-num tabular-nums text-[11px] font-bold leading-none">
        {pct}%
      </span>
    </div>
  );
}

interface ChatUploadingPhotoBubbleProps {
  previewUrl: string;
  /** When bundled (2..6 photos), renders a single album grid matching the final sent album bubble. */
  previewUrls?: string[];
  progress?: number;
  width?: number;
  height?: number;
  caption?: string;
}

/**
 * Optimistic uploading photo (or bundled album) bubble that preserves the final
 * bubble geometry from frame 0 and overlays a circular progress ring with percentage.
 */
export function ChatUploadingPhotoBubble({
  previewUrl,
  previewUrls,
  progress = 0,
  width,
  height,
  caption,
}: ChatUploadingPhotoBubbleProps) {
  const [measured, setMeasured] = useState<{ w: number; h: number } | null>(null);
  const albumUrls = previewUrls && previewUrls.length >= 2 ? previewUrls.slice(0, 6) : null;
  const effW = width || measured?.w;
  const effH = height || measured?.h;
  const aspectStyle: React.CSSProperties | undefined =
    effW && effH ? { aspectRatio: `${effW} / ${effH}` } : undefined;
  const box = effW && effH ? getChatPhotoAspectSize(effW, effH, 280, 320) : null;

  if (albumUrls) {
    return (
      <div className="flex flex-col items-end mt-1.5">
        <div className="rounded-2xl rounded-tr-sm overflow-hidden w-[min(68vw,272px)] bg-[var(--kn-chat-accent)] text-[var(--kn-brand-ink)] shadow-[var(--kn-shadow-xs)]">
          <div className="relative">
            <div
              className={`grid gap-[2px] bg-[var(--kn-surface-hover)] ${
                albumUrls.length >= 5 ? 'grid-cols-3' : 'grid-cols-2'
              }`}
            >
              {albumUrls.map((url, idx) => {
                const spanFull = albumUrls.length === 3 && idx === 0;
                return (
                  <div
                    key={`${url}-${idx}`}
                    className={`relative overflow-hidden bg-[var(--kn-surface-subtle)] ${
                      spanFull ? 'col-span-2 aspect-[2/1]' : 'aspect-square'
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={url}
                      alt={`アップロード中の写真 (${idx + 1})`}
                      className="w-full h-full object-cover opacity-90"
                    />
                  </div>
                );
              })}
            </div>
            <div className="absolute inset-0 bg-[var(--kn-chat-media-scrim)] flex items-center justify-center pointer-events-none">
              <ChatPhotoProgressBadge progress={progress} />
            </div>
          </div>
          {caption && (
            <div className="px-3 py-2 text-[13px] leading-snug break-words whitespace-pre-wrap">
              {caption}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-end mt-1.5">
      <div className="w-fit max-w-[min(66vw,280px)] rounded-2xl rounded-tr-sm overflow-hidden bg-[var(--kn-chat-accent)] text-[var(--kn-brand-ink)] shadow-[var(--kn-shadow-xs)]">
        <div
          style={
            box
              ? { width: `min(66vw, ${box.width}px)`, maxHeight: 320, ...aspectStyle }
              : { minWidth: 140, minHeight: 105 }
          }
          className="relative flex items-center justify-center bg-[var(--kn-surface-subtle)]"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewUrl}
            alt="アップロード中の写真"
            decoding="sync"
            onLoad={(e) => {
              if (!effW || !effH) {
                const nw = e.currentTarget.naturalWidth;
                const nh = e.currentTarget.naturalHeight;
                if (nw > 0 && nh > 0) setMeasured({ w: nw, h: nh });
              }
            }}
            className="block w-auto max-w-[min(66vw,280px)] max-h-[320px] h-auto object-contain opacity-90"
          />
          <div className="absolute inset-0 bg-[var(--kn-chat-media-scrim)] flex items-center justify-center pointer-events-none">
            <ChatPhotoProgressBadge progress={progress} />
          </div>
        </div>
        {caption && (
          <div className="px-3 py-1.5 text-[13px] whitespace-pre-wrap max-w-[min(66vw,280px)]">
            {caption}
          </div>
        )}
      </div>
    </div>
  );
}

interface ChatSentPhotoThumbProps {
  src?: string;
  alt: string;
  mediaWidth?: number;
  mediaHeight?: number;
  downloadProgress?: number;
  failed?: boolean;
  expired?: boolean;
  maxW?: number;
  maxH?: number;
  onErrorRetry?: () => void;
}

const decodedPhotoUrlSet = new Set<string>();

function rememberDecodedPhotoUrl(url: string): void {
  if (!url) return;
  if (decodedPhotoUrlSet.size >= 400) {
    const oldest = decodedPhotoUrlSet.values().next().value;
    if (oldest) decodedPhotoUrlSet.delete(oldest);
  }
  decodedPhotoUrlSet.add(url);
}

/**
 * Sent chat photo renderer: maintains exact aspect ratio and displays the circular
 * progress ring + percentage while resolving private R2 refs or decoding remote URLs.
 */
export function ChatSentPhotoThumb({
  src,
  alt,
  mediaWidth,
  mediaHeight,
  downloadProgress = 0,
  failed = false,
  expired = false,
  maxW = 280,
  maxH = 320,
  onErrorRetry,
}: ChatSentPhotoThumbProps) {
  const cachedHttp = useCachedImageSrc(src && /^https?:\/\//i.test(src) ? src : null);
  const displaySrc = src && /^https?:\/\//i.test(src) ? (cachedHttp.src || src) : src;
  const [decodedSrc, setDecodedSrc] = useState<string | null>(null);
  const [measuredNatural, setMeasuredNatural] = useState<{ w: number; h: number } | null>(null);
  const retriedBlobRef = React.useRef<string | null>(null);
  const imgElRef = React.useRef<HTMLImageElement | null>(null);
  const effWidth = mediaWidth && mediaWidth > 0 ? mediaWidth : measuredNatural?.w;
  const effHeight = mediaHeight && mediaHeight > 0 ? mediaHeight : measuredNatural?.h;
  const box = getChatPhotoAspectSize(effWidth, effHeight, maxW, maxH);
  const hasKnownDims = Boolean(effWidth && effHeight && effWidth > 0 && effHeight > 0);
  const isInstantLocal = Boolean(
    displaySrc &&
      (displaySrc.startsWith('blob:') ||
        displaySrc.startsWith('data:') ||
        decodedPhotoUrlSet.has(displaySrc))
  );
  const isImageReady = Boolean(displaySrc && (isInstantLocal || decodedSrc === displaySrc));

  React.useLayoutEffect(() => {
    const el = imgElRef.current;
    if (displaySrc && el && el.complete && el.naturalWidth > 0) {
      rememberDecodedPhotoUrl(displaySrc);
      setDecodedSrc(displaySrc);
    }
  }, [displaySrc]);

  if (!displaySrc) {
    return (
      <div
        style={{
          width: `min(66vw, ${box.width}px)`,
          ...(hasKnownDims ? { aspectRatio: `${effWidth} / ${effHeight}`, maxHeight: maxH } : { height: box.height }),
        }}
        className="relative flex items-center justify-center bg-[var(--kn-surface-subtle)]"
      >
        {expired ? (
          <div className="px-3 py-2 text-center space-y-1">
            <div className="text-[12px] font-semibold text-[var(--kn-text-muted)]">保存期間が終了しました</div>
          </div>
        ) : failed ? (
          <div className="px-3 py-2 text-center space-y-1">
            <div className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">画像を読み込めません</div>
            <div className="text-[11px] font-bold text-[var(--kn-chat-accent)]">タップで再試行</div>
          </div>
        ) : downloadProgress > 0 ? (
          <ChatPhotoProgressBadge progress={downloadProgress} />
        ) : null}
      </div>
    );
  }

  return (
    <div
      style={
        hasKnownDims
          ? { width: `min(66vw, ${box.width}px)`, aspectRatio: `${effWidth} / ${effHeight}`, maxHeight: maxH }
          : { minWidth: 140, minHeight: 105 }
      }
      className="relative flex items-center justify-center bg-[var(--kn-surface-subtle)]"
    >
      <Image
        ref={imgElRef}
        src={displaySrc}
        alt={alt}
        width={box.width}
        height={box.height}
        unoptimized
        loading="eager"
        decoding={isInstantLocal ? 'sync' : 'async'}
        onLoad={(e) => {
          rememberDecodedPhotoUrl(displaySrc);
          cachedHttp.onImageLoad();
          if ((!mediaWidth || !mediaHeight) && e.currentTarget.naturalWidth > 0 && e.currentTarget.naturalHeight > 0) {
            setMeasuredNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight });
          }
          setDecodedSrc(displaySrc);
        }}
        onError={() => {
          cachedHttp.onImageError();
          if (displaySrc.startsWith('blob:') && onErrorRetry && retriedBlobRef.current !== displaySrc) {
            retriedBlobRef.current = displaySrc;
            onErrorRetry();
          }
        }}
        className={
          hasKnownDims
            ? `block w-full h-full object-contain ${isImageReady ? 'opacity-100' : 'opacity-0'}`
            : `block w-auto max-w-full max-h-[320px] h-auto object-contain ${isImageReady ? 'opacity-100' : 'opacity-0'}`
        }
      />
      {!isImageReady && !failed && !expired && downloadProgress > 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <ChatPhotoProgressBadge progress={downloadProgress} />
        </div>
      )}
    </div>
  );
}
