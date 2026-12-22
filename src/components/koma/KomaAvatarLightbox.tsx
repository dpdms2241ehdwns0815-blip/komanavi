'use client';

import React, { useMemo } from 'react';
import { PhotoLightbox, type PhotoLightboxItem } from '@/components/PhotoLightbox';
import { isDefaultDoodleAssetUrl } from '@/components/UserAvatar';
import { DOODLE_LIST } from '@/data/constants';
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

/**
 * Fullscreen lightbox for inspecting a KomaTomo profile photo, gallery photo, or character avatar,
 * powered by the unified `PhotoLightbox`.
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
  const safeDoodleIdx =
    typeof doodleIdx === 'number'
      ? ((doodleIdx % DOODLE_LIST.length) + DOODLE_LIST.length) % DOODLE_LIST.length
      : 0;
  const doodle = DOODLE_LIST[safeDoodleIdx];

  const items = useMemo<PhotoLightboxItem[]>(() => {
    const basePhotos = photos ?? [];
    if (basePhotos.length > 0) {
      const slides: PhotoLightboxItem[] = [];
      const total = basePhotos.length + (leadingAvatar ? 1 : 0);
      const pushCounter = (idx: number) =>
        [total > 1 ? `${idx + 1} / ${total}` : null, subtitle].filter(Boolean).join(' · ') || undefined;

      if (leadingAvatar) {
        const idx = slides.length;
        const isDoodleAvatar = !customPhotoUrl || isDefaultDoodleAssetUrl(customPhotoUrl);
        slides.push({
          id: `avatar-${idx}`,
          url: !isDoodleAvatar ? customPhotoUrl ?? undefined : undefined,
          doodleSrc: isDoodleAvatar
            ? customPhotoUrl && isDefaultDoodleAssetUrl(customPhotoUrl)
              ? customPhotoUrl
              : `/assets/doodles/doodle_${doodle.no}.png`
            : undefined,
          doodleAlt: `No.${doodle.no} ${doodle.name}`,
          doodleBadge: `代表プロフィール画像 · No.${doodle.no} ${doodle.name}`,
          alt: caption || `${name}のプロフィール写真`,
          title: name,
          subtitle: pushCounter(idx),
          caption,
        });
      }

      basePhotos.forEach((photo, pIdx) => {
        const idx = slides.length;
        const isDoodle = Boolean(photo.customUrl && isDefaultDoodleAssetUrl(photo.customUrl));
        const cleanCaption =
          photo.caption?.trim() && photo.caption.trim() !== 'マイフォト' ? photo.caption.trim() : undefined;
        slides.push({
          id: `photo-${pIdx}-${photo.customUrl ?? photo.scene ?? ''}`,
          url: photo.customUrl && !isDoodle ? photo.customUrl : undefined,
          doodleSrc: isDoodle ? photo.customUrl : undefined,
          doodleAlt: cleanCaption || `${name}のプロフィール写真 ${idx + 1}`,
          scene: !photo.customUrl ? photo.scene : undefined,
          alt: cleanCaption || `${name}のプロフィール写真 ${idx + 1}`,
          title: name,
          subtitle: pushCounter(idx),
          caption: cleanCaption,
        });
      });
      return slides;
    }

    if (customPhotoUrl) {
      const isDoodle = isDefaultDoodleAssetUrl(customPhotoUrl);
      return [
        {
          id: 'single-custom',
          url: !isDoodle ? customPhotoUrl : undefined,
          doodleSrc: isDoodle ? customPhotoUrl : undefined,
          doodleAlt: caption || `${name}のプロフィール写真`,
          alt: caption || `${name}のプロフィール写真`,
          title: name,
          subtitle,
          caption,
        },
      ];
    }

    if (scene) {
      return [
        {
          id: `single-scene-${scene}`,
          scene,
          alt: caption || `${name}のプロフィール写真`,
          title: name,
          subtitle,
          caption,
        },
      ];
    }

    return [
      {
        id: `doodle-${doodle.no}`,
        doodleSrc: `/assets/doodles/doodle_${doodle.no}.png`,
        doodleAlt: `No.${doodle.no} ${doodle.name}`,
        doodleBadge: `キャラクターアイコン · No.${doodle.no} ${doodle.name}`,
        alt: `No.${doodle.no} ${doodle.name}`,
        title: name,
        subtitle,
        caption,
      },
    ];
  }, [caption, customPhotoUrl, doodle.name, doodle.no, leadingAvatar, name, photos, scene, subtitle]);

  return (
    <PhotoLightbox
      open={open}
      items={items}
      index={onChangePhotoIndex ? photoIndex : undefined}
      initialIndex={photoIndex}
      onChangeIndex={onChangePhotoIndex}
      onClose={onClose}
      ariaLabel={`${name}のプロフィール写真`}
      chromeMode="bar"
      indicatorMode="dots"
      stagePadding="md"
      backdropTone="translucent"
      loopNavigation
    />
  );
}
