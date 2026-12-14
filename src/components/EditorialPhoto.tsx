'use client';

import React, { useEffect, useState } from 'react';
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
  { bg: string; glow: string; ink: string; icon: AppIconName; label: string }
> = {
  matcha_film: {
    bg: 'from-[#F0FAF6] via-[#F0FAF6] to-[#AEEFD5]',
    glow: 'bg-[#03B26C]/20',
    ink: 'text-[#027648]',
    icon: 'camera',
    label: 'カフェ・フィルム',
  },
  kyoto_walk: {
    bg: 'from-[#E8F3FF] via-[#F2F4F6] to-[#D1D6DB]',
    glow: 'bg-brand/20',
    ink: 'text-[#194AA6]',
    icon: 'sunset',
    label: 'キャンパス散歩',
  },
  library_desk: {
    bg: 'from-[#FFF9E7] via-[#FFF9E7] to-[#FFE69B]',
    glow: 'bg-[#FFC342]/20',
    ink: 'text-[#333D4B]',
    icon: 'book',
    label: '図書館・自習',
  },
  vinyl_corner: {
    bg: 'from-[#E5E8EB] via-[#E5E8EB] to-[#D1D6DB]',
    glow: 'bg-[#6B7684]/20',
    ink: 'text-ink-primary',
    icon: 'music',
    label: '音楽・レコード',
  },
  campus_coffee: {
    bg: 'from-[#FFF3E0] via-[#FFF3E0] to-[#FFE0B0]',
    glow: 'bg-[#FE9800]/20',
    ink: 'text-[#333D4B]',
    icon: 'coffee',
    label: 'コーヒーブレイク',
  },
  evening_sky: {
    bg: 'from-[#E8F3FF] via-[#FFEEEE] to-[#FFD4D6]',
    glow: 'bg-[#F04452]/20',
    ink: 'text-[#333D4B]',
    icon: 'sunset',
    label: '放課後の空',
  },
};

export function EditorialPhoto({ scene, caption, customUrl }: EditorialPhotoProps) {
  const style = SCENE_STYLES[scene] ?? SCENE_STYLES.campus_coffee;
  const isDoodleCustom = isDefaultDoodleAssetUrl(customUrl);
  const cachedPhoto = useCachedImageSrc(customUrl && !isDoodleCustom ? customUrl : null);
  const [imgLoaded, setImgLoaded] = useState(() => cachedPhoto.isCachedSync);

  useEffect(() => {
    setImgLoaded(cachedPhoto.isCachedSync);
  }, [customUrl, cachedPhoto.isCachedSync]);

  const resolvedCustomUrl = isDoodleCustom ? customUrl : (cachedPhoto.src || customUrl);

  return (
    <div className={`komanavi-photo-frame relative w-full h-full aspect-[4/5] ${isDoodleCustom ? 'bg-[#FFFFFF]' : 'bg-surface-subtle'} overflow-hidden`}>
      {resolvedCustomUrl ? (
        <>
          {!imgLoaded && (
            <span aria-hidden="true" className="kn-skeleton-block absolute inset-0 pointer-events-none" />
          )}
          <Image
            src={resolvedCustomUrl}
            alt={caption ?? 'プロフィール写真'}
            fill
            sizes="(min-width: 640px) 430px, 100vw"
            loading="lazy"
            decoding="async"
            onLoad={() => setImgLoaded(true)}
            onError={() => {
              if (!isDoodleCustom) cachedPhoto.onImageError();
              setImgLoaded(true);
            }}
            className={`${isDoodleCustom ? 'object-contain p-6' : 'object-cover'} select-none transition-opacity duration-200 ${
              imgLoaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
        </>
      ) : (
        <div
          className={`relative w-full h-full bg-gradient-to-br ${style.bg} flex flex-col items-center justify-center p-6 select-none`}
        >
          <div className={`absolute -top-10 -right-10 w-44 h-44 rounded-full blur-2xl ${style.glow}`} />
          <div className={`absolute -bottom-12 -left-10 w-48 h-48 rounded-full blur-2xl ${style.glow}`} />
          <div className={`relative z-10 flex flex-col items-center gap-2.5 ${style.ink}`}>
            <div className="w-12 h-12 rounded-2xl bg-white/75 border border-white/80 shadow-sm flex items-center justify-center">
              <AppIcon name={style.icon} className="w-5 h-5" />
            </div>
            <span className="text-[12px] font-semibold tracking-tight opacity-85">{style.label}</span>
          </div>
        </div>
      )}
      {caption && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 max-w-[85%] truncate text-center px-3.5 py-1.5 kn-control bg-surface-card border border-line-subtle shadow-sm text-[11px] font-semibold text-ink-primary">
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
  const [customFailed, setCustomFailed] = React.useState(false);
  const isDoodleCustom = isDefaultDoodleAssetUrl(photo?.customUrl);
  const cachedAvatar = useCachedImageSrc(photo?.customUrl && !isDoodleCustom ? photo.customUrl : null);
  React.useEffect(() => {
    setCustomFailed(false);
  }, [photo?.customUrl]);
  const style = SCENE_STYLES[photo?.scene ?? 'campus_coffee'] ?? SCENE_STYLES.campus_coffee;

  if (photo?.customUrl && !customFailed) {
    const resolvedSrc = isDoodleCustom ? photo.customUrl : (cachedAvatar.src || photo.customUrl);
    return (
      <div className={`${sizeClass} relative rounded-full overflow-hidden shrink-0 ${isDoodleCustom ? 'bg-[#FFFFFF]' : 'bg-surface-subtle'}`}>
        <Image
          src={resolvedSrc}
          alt={name ? `${name}のプロフィール写真` : 'プロフィール写真'}
          fill
          sizes="48px"
          className={`${isDoodleCustom ? 'object-contain' : 'object-cover'} select-none`}
          onError={() => {
            if (!isDoodleCustom) cachedAvatar.onImageError();
            setCustomFailed(true);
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
      className={`${sizeClass} rounded-full overflow-hidden border border-line-subtle shrink-0 bg-gradient-to-br ${style.bg} ${style.ink} flex items-center justify-center`}
    >
      <AppIcon name={style.icon} className="w-4 h-4" />
    </div>
  );
}
