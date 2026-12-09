'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import { AppIcon, type AppIconName } from '@/components/AppIcon';
import { UserAvatar } from '@/components/UserAvatar';
import { resolveKomaMemberAvatar } from '@/components/koma/komaShared';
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
    bg: 'from-[#ECEFE8] via-[#E3E9DF] to-[#D6DFD1]',
    glow: 'bg-[#7DA17E]/20',
    ink: 'text-[#2D4732]',
    icon: 'camera',
    label: 'カフェ・フィルム',
  },
  kyoto_walk: {
    bg: 'from-[#E8EEF3] via-[#EEF2F5] to-[#DFDFDF]',
    glow: 'bg-[#7A9BB8]/20',
    ink: 'text-[#2E465C]',
    icon: 'sunset',
    label: 'キャンパス散歩',
  },
  library_desk: {
    bg: 'from-[#F1EFEA] via-[#EBE8E1] to-[#E0DCD3]',
    glow: 'bg-[#A68B6B]/20',
    ink: 'text-[#4B3F33]',
    icon: 'book',
    label: '図書館・自習',
  },
  vinyl_corner: {
    bg: 'from-[#EAECEF] via-[#E2E5EC] to-[#D8DBE3]',
    glow: 'bg-[#6A759B]/20',
    ink: 'text-[#313850]',
    icon: 'music',
    label: '音楽・レコード',
  },
  campus_coffee: {
    bg: 'from-[#F2ECE6] via-[#EBE2D8] to-[#E1D4C6]',
    glow: 'bg-[#B38867]/20',
    ink: 'text-[#523925]',
    icon: 'coffee',
    label: 'コーヒーブレイク',
  },
  evening_sky: {
    bg: 'from-[#E5EAF4] via-[#F2E9EA] to-[#EAE5EB]',
    glow: 'bg-[#B5838D]/20',
    ink: 'text-[#44384E]',
    icon: 'sunset',
    label: '放課後の空',
  },
};

export function EditorialPhoto({ scene, caption, customUrl }: EditorialPhotoProps) {
  const style = SCENE_STYLES[scene] ?? SCENE_STYLES.campus_coffee;
  const [imgLoaded, setImgLoaded] = useState(false);

  useEffect(() => {
    setImgLoaded(false);
  }, [customUrl]);

  return (
    <div className="komanavi-photo-frame relative w-full h-full aspect-[4/5] bg-surface-subtle overflow-hidden">
      {customUrl ? (
        <>
          {!imgLoaded && (
            <span aria-hidden="true" className="kn-skeleton-block absolute inset-0 pointer-events-none" />
          )}
          <Image
            src={customUrl}
            alt={caption ?? 'プロフィール写真'}
            fill
            sizes="(min-width: 640px) 430px, 100vw"
            loading="lazy"
            decoding="async"
            onLoad={() => setImgLoaded(true)}
            onError={() => setImgLoaded(true)}
            className={`object-cover select-none transition-opacity duration-200 ${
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
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 max-w-[85%] truncate text-center px-3.5 py-1.5 rounded-full bg-surface-card border border-line-subtle shadow-sm text-[11px] font-semibold text-ink-primary">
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
  React.useEffect(() => {
    setCustomFailed(false);
  }, [photo?.customUrl]);
  const style = SCENE_STYLES[photo?.scene ?? 'campus_coffee'] ?? SCENE_STYLES.campus_coffee;

  if (photo?.customUrl && !customFailed) {
    return (
      <div className={`${sizeClass} relative rounded-full overflow-hidden ring-1 ring-[#E4E4E7] shrink-0 bg-surface-card komanavi-white-surface-dark`}>
        <Image
          src={photo.customUrl}
          alt={name ? `${name}のプロフィール写真` : 'プロフィール写真'}
          fill
          sizes="48px"
          className="object-cover select-none"
          onError={() => setCustomFailed(true)}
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
