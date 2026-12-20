'use client';

import React from 'react';
import { KomaTomoCommunityView, type KomaTomoCommunityViewValues } from '@/components/koma/KomaTomoCommunityView';

export interface KomaTomoChapterCommunitySectionProps {
  values: KomaTomoCommunityViewValues;
  overlays: React.ReactNode;
}

export function KomaTomoChapterCommunitySection({
  values,
  overlays,
}: KomaTomoChapterCommunitySectionProps) {
  return <KomaTomoCommunityView values={values} overlays={overlays} />;
}
