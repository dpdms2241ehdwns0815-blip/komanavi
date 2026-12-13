'use client';

import React from 'react';
import { getUniversityMeta } from '@/data/universities';
import type { UniversityName } from '@/types/komanavi';

interface UniversityLogoProps {
  uni: UniversityName;
  sizeClass?: string;
}

const UNIVERSITY_MONOGRAM_COLORS: Record<string, { bg: string; fg: string; ring: string }> = {
  ritsumei: { bg: '#8B1D24', fg: '#FFFFFF', ring: '#71161C' },
  doshisha: { bg: '#5B2B82', fg: '#FFFFFF', ring: '#482069' },
  kwangaku: { bg: 'var(--kn-brand)', fg: '#FFFFFF', ring: 'var(--kn-brand)' },
  kansai: { bg: 'var(--kn-brand)', fg: '#FFFFFF', ring: 'var(--kn-brand)' },
  utokyo: { bg: 'var(--kn-brand)', fg: '#FFFFFF', ring: 'var(--kn-brand)' },
  kyoto: { bg: 'var(--kn-brand)', fg: '#FFFFFF', ring: 'var(--kn-brand)' },
  osaka: { bg: 'var(--kn-brand)', fg: '#FFFFFF', ring: 'var(--kn-brand)' },
  waseda: { bg: '#7A1C1C', fg: '#FFFFFF', ring: '#5E1515' },
  keio: { bg: 'var(--kn-brand)', fg: '#FFFFFF', ring: 'var(--kn-brand)' },
  meiji: { bg: '#4C1D95', fg: '#FFFFFF', ring: '#3B0764' },
  aogaku: { bg: '#065F46', fg: '#FFFFFF', ring: '#064E3B' },
  rikkyo: { bg: '#6D28D9', fg: '#FFFFFF', ring: '#5B21B6' },
  chuo: { bg: 'var(--kn-brand)', fg: '#FFFFFF', ring: 'var(--kn-brand)' },
  hosei: { bg: '#C2410C', fg: '#FFFFFF', ring: '#9A3412' },
  kindai: { bg: 'var(--kn-brand)', fg: '#FFFFFF', ring: 'var(--kn-brand)' },
  sophia: { bg: '#7F1D1D', fg: '#FFFFFF', ring: '#631717' },
};

const FALLBACK_MONOGRAM_PALETTE = [
  { bg: 'var(--kn-brand)', fg: '#FFFFFF', ring: 'var(--kn-brand)' },
  { bg: '#374151', fg: '#FFFFFF', ring: '#1F2937' },
  { bg: '#0F766E', fg: '#FFFFFF', ring: '#115E59' },
  { bg: 'var(--kn-brand)', fg: '#FFFFFF', ring: 'var(--kn-brand)' },
  { bg: '#9F1239', fg: '#FFFFFF', ring: '#881337' },
  { bg: 'var(--kn-brand)', fg: '#FFFFFF', ring: 'var(--kn-brand)' },
] as const;

function pickMonogramColors(uniId: string) {
  if (UNIVERSITY_MONOGRAM_COLORS[uniId]) return UNIVERSITY_MONOGRAM_COLORS[uniId];
  let hash = 0;
  for (let i = 0; i < uniId.length; i += 1) {
    hash = (hash * 31 + uniId.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_MONOGRAM_PALETTE[hash % FALLBACK_MONOGRAM_PALETTE.length];
}

/**
 * Original geometric monogram badge per university (eliminates third-party university
 * emblem/trademark image usage while preserving instant campus color & initial recognition).
 */
export function UniversityLogo({ uni, sizeClass = 'w-7 h-7' }: UniversityLogoProps) {
  const info = getUniversityMeta(uni);
  const palette = pickMonogramColors(info.id);
  const monogram = (info.mono || info.shortName?.slice(0, 1) || 'U').slice(0, 2);

  return (
    <div
      role="img"
      aria-label={uni}
      style={{ backgroundColor: palette.bg, borderColor: palette.ring, color: palette.fg }}
      className={`${sizeClass} rounded-xl border flex items-center justify-center shrink-0 select-none font-bold tracking-tighter leading-none text-[11px]`}
    >
      <span>{monogram}</span>
    </div>
  );
}
