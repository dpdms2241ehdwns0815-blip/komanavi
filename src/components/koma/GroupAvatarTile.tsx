'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import { UserAvatar } from '@/components/UserAvatar';
import {
  resolveKomaMemberAvatar as resolveCampusMemberAvatar,
  type KomaAvatarPeerHint,
} from '@/components/koma/komaShared';
import { useCachedImageSrc } from '@/hooks/useCachedImageSrc';
import type { CampusGroupCategory } from '@/lib/campusGroups';

export function GroupAvatarTile({
  memberNames,
  members,
  category,
  coverImageUrl,
  myName,
  myDoodleIdx,
  myAvatarUrl,
  compact = false,
  sizeClass,
}: {
  memberNames: string[];
  members?: readonly KomaAvatarPeerHint[];
  category: CampusGroupCategory;
  coverImageUrl?: string | null;
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl?: string | null;
  compact?: boolean;
  showBadge?: boolean;
  sizeClass?: string;
}) {
  const [coverFailed, setCoverFailed] = useState(false);
  const cachedCover = useCachedImageSrc(coverImageUrl);
  useEffect(() => {
    setCoverFailed(false);
  }, [coverImageUrl]);

  const avatars = memberNames
    .slice(0, 4)
    .map((m) => resolveCampusMemberAvatar(m, myName, myDoodleIdx, myAvatarUrl, members));
  const hasCover = Boolean(coverImageUrl && !coverFailed);

  const frameCls = compact
    ? 'relative w-8 h-8 aspect-square rounded-[11px] bg-[var(--kn-surface-subtle)] ring-1 ring-inset ring-black/[0.05] overflow-hidden shrink-0 flex items-center justify-center'
    : 'relative w-14 h-14 aspect-square rounded-[18px] bg-[var(--kn-surface-subtle)] ring-1 ring-inset ring-black/[0.05] overflow-hidden shrink-0 flex items-center justify-center';

  return (
    <div className={sizeClass ? `relative aspect-square overflow-hidden shrink-0 flex items-center justify-center ${sizeClass}` : frameCls}>
      {hasCover && coverImageUrl ? (
        <Image
          src={cachedCover.src || coverImageUrl}
          alt={`${category} グループ代表画像`}
          fill
          sizes={compact ? '32px' : '56px'}
          className="object-cover"
          onError={() => {
            const wasBlobCache = cachedCover.src.startsWith('blob:');
            cachedCover.onImageError();
            if (!wasBlobCache) {
              setCoverFailed(true);
            }
          }}
        />
      ) : (
        <div className={`w-full h-full flex items-center justify-center ${compact ? 'p-0.5' : 'p-1.5'}`}>
          {avatars.length <= 1 ? (
            <UserAvatar
              doodleIdx={avatars[0]?.doodleIdx ?? myDoodleIdx}
              sizeClass={compact ? 'w-6 h-6' : 'w-10 h-10'}
            />
          ) : avatars.length === 2 ? (
            <div className="relative w-full h-full">
              <div className="absolute top-0.5 left-0.5 rounded-full ring-2 ring-[var(--kn-surface-subtle)]">
                <UserAvatar
                  doodleIdx={avatars[0].doodleIdx}
                  sizeClass={compact ? 'w-4 h-4' : 'w-7 h-7'}
                />
              </div>
              <div className="absolute bottom-0.5 right-0.5 rounded-full ring-2 ring-[var(--kn-surface-subtle)]">
                <UserAvatar
                  doodleIdx={avatars[1].doodleIdx}
                  sizeClass={compact ? 'w-4 h-4' : 'w-7 h-7'}
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-0.5 place-items-center w-full h-full">
              {avatars.slice(0, 4).map((av, idx) => (
                <UserAvatar
                  key={idx}
                  doodleIdx={av.doodleIdx}
                  sizeClass={compact ? 'w-3 h-3' : 'w-[21px] h-[21px]'}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
