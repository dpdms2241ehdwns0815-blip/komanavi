'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import { DOODLE_LIST } from '@/data/constants';
import { useCachedImageSrc } from '@/hooks/useCachedImageSrc';

interface UserAvatarProps {
  doodleIdx: number;
  customPhotoUrl?: string | null;
  sizeClass?: string;
  framed?: boolean;
}

export function isDefaultDoodleAssetUrl(url?: string | null): boolean {
  return Boolean(url && url.trim().startsWith('/assets/doodles/doodle_'));
}

export function UserAvatar({ doodleIdx, customPhotoUrl, sizeClass = 'w-10 h-10', framed = false }: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [customFailed, setCustomFailed] = useState(false);
  const safeIdx = ((doodleIdx % 35) + 35) % 35;
  const doodle = DOODLE_LIST[safeIdx];
  const isDoodleCustom = isDefaultDoodleAssetUrl(customPhotoUrl);
  const cachedAvatar = useCachedImageSrc(customPhotoUrl && !isDoodleCustom ? customPhotoUrl : null);
  const isDefaultIcon = !customPhotoUrl || customFailed || isDoodleCustom;
  const backgroundClass = isDefaultIcon || framed
    ? 'bg-[#FFFFFF]'
    : 'bg-[var(--kn-surface-subtle)]';

  useEffect(() => {
    setImgFailed(false);
    setCustomFailed(false);
  }, [doodle.no, customPhotoUrl]);

  if (customPhotoUrl && !customFailed) {
    const resolvedSrc = isDoodleCustom ? customPhotoUrl : (cachedAvatar.src || customPhotoUrl);
    return (
      <div className={`${sizeClass} aspect-square rounded-full overflow-hidden ${backgroundClass} shrink-0 transition-transform duration-200`}>
        <Image
          key={resolvedSrc}
          src={resolvedSrc}
          alt="プロフィール写真"
          width={96}
          height={96}
          loading="lazy"
          decoding="async"
          className={`w-full h-full kn-avatar-swap ${isDoodleCustom ? 'object-contain select-none' : 'object-cover'}`}
          onError={() => {
            if (!isDoodleCustom) cachedAvatar.onImageError();
            setCustomFailed(true);
          }}
        />
      </div>
    );
  }

  return (
    <div className={`${sizeClass} aspect-square rounded-full overflow-hidden ${backgroundClass} flex items-center justify-center shrink-0 transition-transform duration-200`}>
      {!imgFailed ? (
        <Image
          key={`doodle-${doodle.no}`}
          src={`/assets/doodles/doodle_${doodle.no}.png`}
          alt={`No.${doodle.no} ${doodle.name}`}
          width={96}
          height={96}
          loading="lazy"
          decoding="async"
          className="w-full h-full object-contain select-none kn-avatar-swap"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <span className="font-num text-[11px] font-bold text-[var(--kn-text-muted)]">{doodle.no}</span>
      )}
    </div>
  );
}
