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

        <div className="relative flex-1 min-h-0 w-full flex items-center justify-center p-4 select-none">
          {resolvedCustomUrl ? (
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
