'use client';

import React from 'react';
import Image from 'next/image';
import type { KomaPhotoItem } from '@/types/komanavi';

interface EditorialPhotoProps {
  scene: KomaPhotoItem['scene'];
  caption?: string;
  customUrl?: string;
}

export function EditorialPhoto({ scene, caption, customUrl }: EditorialPhotoProps) {
  return (
    <div className="komanavi-photo-frame relative w-full h-full aspect-[4/5] bg-[#F4F4F5] overflow-hidden">
      {customUrl ? (
        <Image
          src={customUrl}
          alt={caption ?? 'プロフィール写真'}
          fill
          sizes="(min-width: 640px) 430px, 100vw"
          loading="lazy"
          decoding="async"
          className="object-cover select-none"
        />
      ) : null}
      {!customUrl && scene === 'matcha_film' && (
        <svg viewBox="0 0 400 500" preserveAspectRatio="xMidYMid slice" className="w-full h-full">
          <defs>
            <linearGradient id="g-mf" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#ECEBE6" />
              <stop offset="100%" stopColor="#DCD9D0" />
            </linearGradient>
          </defs>
          <rect width="400" height="500" fill="url(#g-mf)" />
          <polygon points="0,0 260,0 400,260 400,500 120,500 0,240" fill="#FFFFFF" opacity="0.34" />
          <ellipse cx="165" cy="315" rx="88" ry="30" fill="#F8F8F6" stroke="#D4D4D8" strokeWidth="2" />
          <ellipse cx="165" cy="296" rx="58" ry="22" fill="#FFFFFF" stroke="#D4D4D8" strokeWidth="2" />
          <ellipse cx="165" cy="296" rx="48" ry="17" fill="#C9D8C5" />
          <path d="M148 295 Q165 286 182 295 Q165 304 148 295" fill="#F4F6F0" opacity="0.85" />
          <rect x="218" y="210" width="118" height="74" rx="14" fill="#27272A" />
          <rect x="218" y="210" width="118" height="22" rx="8" fill="#E4E4E7" />
          <circle cx="277" cy="252" r="24" fill="#18181B" stroke="#A1A1AA" strokeWidth="4" />
          <circle cx="277" cy="252" r="12" fill="#3F3F46" />
          <circle cx="272" cy="247" r="3.5" fill="#FFFFFF" opacity="0.5" />
          <rect x="304" y="216" width="18" height="10" rx="3" fill="#71717A" />
          <rect x="64" y="138" width="115" height="92" rx="8" transform="rotate(-8 64 138)" fill="#FAFAFA" stroke="#E4E4E7" strokeWidth="2" />
          <line x1="82" y1="164" x2="154" y2="154" stroke="#A1A1AA" strokeWidth="2" strokeLinecap="round" />
          <line x1="85" y1="182" x2="142" y2="174" stroke="#D4D4D8" strokeWidth="2" strokeLinecap="round" />
        </svg>
      )}
      {!customUrl && scene === 'kyoto_walk' && (
        <svg viewBox="0 0 400 500" preserveAspectRatio="xMidYMid slice" className="w-full h-full">
          <defs>
            <linearGradient id="g-kw" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#E7ECF2" />
              <stop offset="58%" stopColor="#F5EFEA" />
              <stop offset="100%" stopColor="#E3E6E8" />
            </linearGradient>
          </defs>
          <rect width="400" height="500" fill="url(#g-kw)" />
          <circle cx="290" cy="145" r="46" fill="#FEF3C7" opacity="0.8" />
          <path d="M0 265 Q110 215 215 255 T400 245 V330 H0 Z" fill="#CBD5E1" opacity="0.55" />
          <path d="M0 315 Q190 295 400 325 V500 H0 Z" fill="#DDE5ED" />
          <path d="M40 355 Q180 345 340 365" fill="none" stroke="#FFFFFF" strokeWidth="2.5" opacity="0.65" strokeLinecap="round" />
          <ellipse cx="120" cy="395" rx="26" ry="10" fill="#F4F4F5" stroke="#D4D4D8" strokeWidth="1.5" />
          <ellipse cx="205" cy="410" rx="28" ry="11" fill="#F4F4F5" stroke="#D4D4D8" strokeWidth="1.5" />
          <ellipse cx="290" cy="398" rx="25" ry="9.5" fill="#F4F4F5" stroke="#D4D4D8" strokeWidth="1.5" />
        </svg>
      )}
      {!customUrl && scene === 'library_desk' && (
        <svg viewBox="0 0 400 500" preserveAspectRatio="xMidYMid slice" className="w-full h-full">
          <rect width="400" height="500" fill="#F3F2EE" />
          <rect x="48" y="54" width="304" height="230" rx="18" fill="#FFFFFF" opacity="0.72" />
          <line x1="200" y1="54" x2="200" y2="284" stroke="#E4E4E7" strokeWidth="3" />
          <line x1="48" y1="168" x2="352" y2="168" stroke="#E4E4E7" strokeWidth="3" />
          <path d="M88 340 Q144 328 200 344 Q256 328 312 340 L304 422 Q252 410 200 426 Q148 410 96 422 Z" fill="#FFFFFF" stroke="#D4D4D8" strokeWidth="2" />
          <line x1="200" y1="344" x2="200" y2="426" stroke="#E4E4E7" strokeWidth="2" />
          <path d="M150 265 A50 48 0 0 1 250 265" fill="none" stroke="#27272A" strokeWidth="8" strokeLinecap="round" />
          <rect x="136" y="255" width="22" height="38" rx="11" fill="#18181B" />
          <rect x="242" y="255" width="22" height="38" rx="11" fill="#18181B" />
        </svg>
      )}
      {!customUrl && scene === 'vinyl_corner' && (
        <svg viewBox="0 0 400 500" preserveAspectRatio="xMidYMid slice" className="w-full h-full">
          <rect width="400" height="500" fill="#EAE8E3" />
          <rect x="74" y="135" width="190" height="190" rx="12" fill="#FAFAFA" stroke="#D4D4D8" strokeWidth="2" />
          <circle cx="135" cy="195" r="28" fill="#FDE68A" opacity="0.8" />
          <line x1="96" y1="275" x2="195" y2="275" stroke="#18181B" strokeWidth="3" strokeLinecap="round" />
          <line x1="96" y1="292" x2="162" y2="292" stroke="#A1A1AA" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="265" cy="245" r="88" fill="#18181B" />
          <circle cx="265" cy="245" r="64" fill="none" stroke="#3F3F46" strokeWidth="1.2" />
          <circle cx="265" cy="245" r="44" fill="none" stroke="#3F3F46" strokeWidth="1.2" />
          <circle cx="265" cy="245" r="26" fill="#E0F2FE" />
          <circle cx="265" cy="245" r="5" fill="#18181B" />
        </svg>
      )}
      {!customUrl && scene === 'campus_coffee' && (
        <svg viewBox="0 0 400 500" preserveAspectRatio="xMidYMid slice" className="w-full h-full">
          <rect width="400" height="500" fill="#EFECE6" />
          <polygon points="155,180 245,180 232,360 168,360" fill="#FFFFFF" opacity="0.7" stroke="#D4D4D8" strokeWidth="2" />
          <polygon points="161,235 239,235 230,356 170,356" fill="#C29B70" opacity="0.75" />
          <rect x="176" y="218" width="24" height="24" rx="5" transform="rotate(14 176 218)" fill="#FFFFFF" opacity="0.75" />
          <rect x="202" y="226" width="22" height="22" rx="5" transform="rotate(-10 202 226)" fill="#FFFFFF" opacity="0.7" />
          <path d="M90 500 Q110 340 140 320" fill="none" stroke="#D6D3CB" strokeWidth="18" strokeLinecap="round" />
        </svg>
      )}
      {!customUrl && scene === 'evening_sky' && (
        <svg viewBox="0 0 400 500" preserveAspectRatio="xMidYMid slice" className="w-full h-full">
          <defs>
            <linearGradient id="g-es" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#D8E2EE" />
              <stop offset="65%" stopColor="#F6E8E5" />
              <stop offset="100%" stopColor="#E5E5E7" />
            </linearGradient>
          </defs>
          <rect width="400" height="500" fill="url(#g-es)" />
          <path d="M75 185 Q130 165 185 182 Q235 172 285 190" fill="none" stroke="#FFFFFF" strokeWidth="14" strokeLinecap="round" opacity="0.65" />
          <path d="M0 375 L400 355 V500 H0 Z" fill="#27272A" opacity="0.82" />
          <line x1="0" y1="342" x2="400" y2="326" stroke="#52525B" strokeWidth="1.5" />
          <line x1="0" y1="352" x2="400" y2="336" stroke="#52525B" strokeWidth="1.2" />
        </svg>
      )}
      {caption && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 max-w-[85%] truncate text-center px-3.5 py-1.5 rounded-full bg-[#FFFFFF] border border-[#D4D4D8] shadow-md text-[11px] font-bold text-[#111111]">
          {caption}
        </div>
      )}
    </div>
  );
}

/**
 * Circular representative avatar rendered from a KomaTomo profile's 1st photo.
 */
export function KomaPhotoAvatar({
  photo,
  sizeClass = 'w-9 h-9',
}: {
  photo?: KomaPhotoItem;
  sizeClass?: string;
}) {
  return (
    <div className={`${sizeClass} rounded-full overflow-hidden border border-[#E4E4E7] shrink-0 bg-[#FFFFFF] komanavi-white-surface-dark`}>
      <EditorialPhoto scene={photo?.scene ?? 'campus_coffee'} customUrl={photo?.customUrl} />
    </div>
  );
}
