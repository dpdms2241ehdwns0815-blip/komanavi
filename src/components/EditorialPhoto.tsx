'use client';

import React, { useLayoutEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { AppIcon, type AppIconName } from '@/components/AppIcon';
import { UserAvatar, isDefaultDoodleAssetUrl } from '@/components/UserAvatar';
import { resolveKomaMemberAvatar } from '@/components/koma/komaShared';
import { useCachedImageSrc } from '@/hooks/useCachedImageSrc';
import type { KomaPhotoItem } from '@/types/komanavi';

interface EditorialPhotoProps {
  scene: KomaPhotoItem['scene'];
  caption?: string;
  customUrl?: string;
}

const SCENE_STYLES: Record<
  KomaPhotoItem['scene'],
  { bgGradient: string; glow: string; ink: string; icon: AppIconName; label: string }
> = {
  matcha_film: {
    bgGradient: 'linear-gradient(135deg, var(--kn-badge-green-bg) 0%, var(--kn-surface) 52%, var(--kn-badge-green-bg) 100%)',
    glow: 'bg-[var(--kn-status-success)]',
    ink: 'text-[var(--kn-badge-green-ink)]',
    icon: 'camera',
    label: 'カフェ・フィルム',
  },
  kyoto_walk: {
    bgGradient: 'linear-gradient(135deg, var(--kn-badge-blue-bg) 0%, var(--kn-surface-subtle) 52%, var(--kn-surface-hover) 100%)',
    glow: 'bg-[var(--kn-brand)]',
    ink: 'text-[var(--kn-badge-blue-ink)]',
    icon: 'sunset',
    label: 'キャンパス散歩',
  },
  library_desk: {
    bgGradient: 'linear-gradient(135deg, var(--kn-badge-yellow-bg) 0%, var(--kn-surface) 52%, var(--kn-badge-yellow-bg) 100%)',
    glow: 'bg-[var(--kn-badge-yellow-ink)]',
    ink: 'text-[var(--kn-badge-yellow-ink)]',
    icon: 'book',
    label: '図書館・自習',
  },
  vinyl_corner: {
    bgGradient: 'linear-gradient(135deg, var(--kn-surface-hover) 0%, var(--kn-surface-subtle) 52%, var(--kn-surface-hover) 100%)',
    glow: 'bg-[var(--kn-text-muted)]',
    ink: 'text-[var(--kn-text-primary)]',
    icon: 'music',
    label: '音楽・レコード',
  },
  campus_coffee: {
    bgGradient: 'linear-gradient(135deg, var(--kn-badge-amber-bg) 0%, var(--kn-surface) 52%, var(--kn-badge-amber-bg) 100%)',
    glow: 'bg-[var(--kn-status-warning)]',
    ink: 'text-[var(--kn-badge-amber-ink)]',
    icon: 'coffee',
    label: 'コーヒーブレイク',
  },
  evening_sky: {
    bgGradient: 'linear-gradient(135deg, var(--kn-badge-blue-bg) 0%, var(--kn-badge-pink-bg) 55%, var(--kn-badge-purple-bg) 100%)',
    glow: 'bg-[var(--kn-status-danger)]',
    ink: 'text-[var(--kn-badge-pink-ink)]',
    icon: 'sunset',
    label: '放課後の空',
  },
};

export function EditorialPhoto({ scene, caption, customUrl }: EditorialPhotoProps) {
  const style = SCENE_STYLES[scene] ?? SCENE_STYLES.campus_coffee;
  const isDoodleCustom = isDefaultDoodleAssetUrl(customUrl);
  const cachedPhoto = useCachedImageSrc(customUrl && !isDoodleCustom ? customUrl : null);
  const resolvedCustomUrl = isDoodleCustom ? (customUrl ?? '') : (cachedPhoto.src || customUrl || '');
  const isInlineSrc =
    resolvedCustomUrl.startsWith('data:') || resolvedCustomUrl.startsWith('blob:');
  const isInstant = Boolean(resolvedCustomUrl) && (cachedPhoto.isCachedSync || isDoodleCustom);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const imgLoaded = Boolean(resolvedCustomUrl) && (isInstant || loadedSrc === resolvedCustomUrl);

  useLayoutEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0 && resolvedCustomUrl) {
      setLoadedSrc(resolvedCustomUrl);
    }
  }, [resolvedCustomUrl]);

  return (
    <div className={`komanavi-photo-frame relative w-full h-full aspect-[4/5] ${isDoodleCustom ? 'bg-[var(--kn-surface)]' : 'bg-[var(--kn-surface-subtle)]'} overflow-hidden`}>
      {resolvedCustomUrl ? (
        <>
          {!imgLoaded && (
            <span
              aria-hidden="true"
              className="kn-skeleton-block absolute inset-0 pointer-events-none"
            />
          )}
          <Image
            ref={imgRef}
            src={resolvedCustomUrl}
            alt={caption ?? 'プロフィール写真'}
            fill
            sizes="(min-width: 640px) 430px, 100vw"
            unoptimized={isInlineSrc || isDoodleCustom}
            loading={isInlineSrc || isInstant ? 'eager' : 'lazy'}
            decoding={isInlineSrc ? 'sync' : 'async'}
            onLoad={() => {
              if (!isDoodleCustom) cachedPhoto.onImageLoad();
              setLoadedSrc(resolvedCustomUrl);
            }}
            onError={() => {
              if (!isDoodleCustom) cachedPhoto.onImageError();
              setLoadedSrc(resolvedCustomUrl);
            }}
            className={`${isDoodleCustom ? 'object-contain p-6' : 'object-cover'} select-none ${
              isInstant ? '' : 'transition-opacity duration-150'
            } ${imgLoaded ? 'opacity-100' : 'opacity-0'}`}
          />
        </>
      ) : (
        <div
          className="relative w-full h-full flex flex-col items-center justify-center p-6 select-none"
          style={{ backgroundImage: style.bgGradient }}
        >
          <div className={`absolute -top-10 -right-10 w-44 h-44 rounded-full blur-2xl opacity-20 ${style.glow}`} />
          <div className={`absolute -bottom-12 -left-10 w-48 h-48 rounded-full blur-2xl opacity-20 ${style.glow}`} />
          <div className={`relative z-10 flex flex-col items-center gap-2.5 ${style.ink}`}>
            <div className="w-12 h-12 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] shadow-[var(--kn-shadow-xs)] flex items-center justify-center">
              <AppIcon name={style.icon} className="w-5 h-5" />
            </div>
            <span className="text-[12px] font-semibold tracking-tight opacity-85">{style.label}</span>
          </div>
        </div>
      )}
      {caption && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 max-w-[85%] truncate text-center px-3.5 py-1.5 kn-control bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] shadow-[var(--kn-shadow-sm)] text-[11px] font-semibold text-[var(--kn-text-primary)]">
          {caption}
        </div>
      )}
    </div>
  );
}

/**
 * Circular representative avatar rendered from a KomaTomo profile's photo or character avatar.
 */
export function KomaPhotoAvatar({
  photo,
  doodleIdx,
  name,
  sizeClass = 'w-9 h-9',
}: {
  photo?: KomaPhotoItem;
  doodleIdx?: number;
  name?: string;
  sizeClass?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const isDoodleCustom = isDefaultDoodleAssetUrl(photo?.customUrl);
  const cachedAvatar = useCachedImageSrc(photo?.customUrl && !isDoodleCustom ? photo.customUrl : null);
  const resolvedSrc = photo?.customUrl
    ? (isDoodleCustom ? photo.customUrl : (cachedAvatar.src || photo.customUrl))
    : '';
  const isInlineSrc = resolvedSrc.startsWith('data:') || resolvedSrc.startsWith('blob:');
  const isInstant = Boolean(resolvedSrc) && (cachedAvatar.isCachedSync || isDoodleCustom);
  const imgLoaded = Boolean(resolvedSrc) && (isInstant || loadedSrc === resolvedSrc);
  const customFailed = Boolean(photo?.customUrl) && failedSrc === photo?.customUrl;

  useLayoutEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0 && resolvedSrc) {
      setLoadedSrc(resolvedSrc);
    }
  }, [resolvedSrc]);

  const style = SCENE_STYLES[photo?.scene ?? 'campus_coffee'] ?? SCENE_STYLES.campus_coffee;

  if (photo?.customUrl && resolvedSrc && !customFailed) {
    return (
      <div className={`${sizeClass} relative rounded-full overflow-hidden shrink-0 ${isDoodleCustom ? 'bg-[var(--kn-surface)]' : 'bg-[var(--kn-surface-subtle)]'}`}>
        {!imgLoaded && (
          <span aria-hidden="true" className="kn-skeleton-block absolute inset-0 pointer-events-none" />
        )}
        <Image
          ref={imgRef}
          src={resolvedSrc}
          alt={name ? `${name}のプロフィール写真` : 'プロフィール写真'}
          fill
          sizes="96px"
          unoptimized={isInlineSrc || isDoodleCustom}
          loading="eager"
          decoding={isInlineSrc ? 'sync' : 'async'}
          className={`${isDoodleCustom ? 'object-contain' : 'object-cover'} select-none ${
            isInstant ? '' : 'transition-opacity duration-150'
          } ${imgLoaded ? 'opacity-100' : 'opacity-0'}`}
          onLoad={() => {
            if (!isDoodleCustom) cachedAvatar.onImageLoad();
            setLoadedSrc(resolvedSrc);
          }}
          onError={() => {
            if (!isDoodleCustom) cachedAvatar.onImageError();
            setFailedSrc(photo.customUrl ?? null);
          }}
        />
      </div>
    );
  }

  if (typeof doodleIdx === 'number' || name) {
    const resolvedDoodleIdx =
      typeof doodleIdx === 'number' ? doodleIdx : resolveKomaMemberAvatar(name ?? '', '', 0).doodleIdx;
    return <UserAvatar doodleIdx={resolvedDoodleIdx} sizeClass={sizeClass} />;
  }

  return (
    <div
      className={`${sizeClass} rounded-full overflow-hidden border border-[var(--kn-border-subtle)] shrink-0 ${style.ink} flex items-center justify-center`}
      style={{ backgroundImage: style.bgGradient }}
    >
      <AppIcon name={style.icon} className="w-4 h-4" />
    </div>
  );
}
