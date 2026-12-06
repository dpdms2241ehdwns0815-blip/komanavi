'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import { getUniversityMeta } from '@/data/universities';
import type { UniversityName } from '@/types/komanavi';

interface UniversityLogoProps {
  uni: UniversityName;
  sizeClass?: string;
}

export function UniversityLogo({ uni, sizeClass = 'w-7 h-7' }: UniversityLogoProps) {
  const [failed, setFailed] = useState(false);
  const info = getUniversityMeta(uni);

  useEffect(() => {
    setFailed(false);
  }, [info.logoPath]);

  return (
    <div className={`${sizeClass} rounded-xl bg-[#FFFFFF] komanavi-white-surface-dark border border-[#E4E4E7] flex items-center justify-center shrink-0 overflow-hidden p-0.5`}>
      {info.logoPath && !failed ? (
        <Image
          src={info.logoPath}
          alt={uni}
          width={40}
          height={40}
          className="w-full h-full object-contain select-none"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="text-[11px] font-bold tracking-tighter text-[#111111] leading-none">{info.mono}</span>
      )}
    </div>
  );
}
