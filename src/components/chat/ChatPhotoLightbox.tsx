'use client';

import React, { useMemo } from 'react';
import { PhotoLightbox, type PhotoLightboxItem } from '@/components/PhotoLightbox';
import type { KomaPhotoItem } from '@/types/komanavi';

export interface ChatLightboxItem {
  url?: string;
  scene?: KomaPhotoItem['scene'];
  fileName?: string;
  senderName?: string;
  timestampLabel?: string;
}

interface ChatPhotoLightboxProps {
  items: ChatLightboxItem[];
  initialIndex?: number;
  onClose: () => void;
}

function formatLightboxTimestamp(raw?: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime()) || !/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed;
  }
  const yyyy = parsed.getFullYear();
  const m = parsed.getMonth() + 1;
  const d = parsed.getDate();
  const hh = String(parsed.getHours()).padStart(2, '0');
  const mm = String(parsed.getMinutes()).padStart(2, '0');
  return `${yyyy}. ${m}. ${d}. ${hh}:${mm}`;
}

/**
 * Chat photo & album lightbox adapter built on the shared `PhotoLightbox`.
 * Parents (`RichChatThreadView`, `CampusGroupsAndOpenChat`) supply `<ModalPortal>` + `useOverlayLock`.
 */
export function ChatPhotoLightbox({
  items,
  initialIndex = 0,
  onClose,
}: ChatPhotoLightboxProps) {
  const lightboxItems = useMemo<PhotoLightboxItem[]>(
    () =>
      items.map((item, idx) => {
        const formattedTime = formatLightboxTimestamp(item.timestampLabel);
        const title = item.senderName || (items.length > 1 ? `写真 ${idx + 1} / ${items.length}` : '写真');
        const subtitle = [
          formattedTime,
          items.length > 1 && item.senderName ? `${idx + 1} / ${items.length}` : '',
        ]
          .filter(Boolean)
          .join(' · ');
        return {
          id: `${item.url ?? item.scene ?? 'chat'}-${idx}`,
          url: item.url,
          scene: item.scene ?? 'vinyl_corner',
          alt: item.fileName || '表示画像',
          fileName: item.fileName,
          title,
          subtitle: subtitle || undefined,
        };
      }),
    [items]
  );

  return (
    <PhotoLightbox
      open={lightboxItems.length > 0}
      items={lightboxItems}
      initialIndex={initialIndex}
      onClose={onClose}
      ariaLabel="チャット画像の拡大表示"
      chromeMode="floating"
      closeButtonStyle="back-arrow"
      allowSave
      allowShare
      showZoomControl
      indicatorMode="thumbnails"
      portal={false}
      registerOverlayLock={false}
      stagePadding="none"
    />
  );
}
