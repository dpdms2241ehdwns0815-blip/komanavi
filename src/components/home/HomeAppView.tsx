'use client';

import type { ComponentProps, ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { HomeChapterViewport } from '@/components/HomeChapterViewport';
import { OfflineStatusBanner } from '@/components/OfflineStatusBanner';

const OnboardingView = dynamic(
  () => import('@/components/OnboardingView').then((m) => m.OnboardingView),
  { ssr: false }
);

type HomeAppViewProps = {
  onboarded: boolean;
  notice: string;
  pendingSyncCount: number;
  onboardingProps: ComponentProps<typeof OnboardingView>;
  chapterProps: ComponentProps<typeof HomeChapterViewport>;
  overlays: ReactNode;
};

export function HomeAppView({
  onboarded,
  notice,
  pendingSyncCount,
  onboardingProps,
  chapterProps,
  overlays,
}: HomeAppViewProps) {
  return (
    <div className="komanavi-app-frame relative flex flex-col overflow-hidden text-[var(--kn-text-primary)]">
      {!onboarded ? (
        <div className="flex-1 h-full min-h-0 flex flex-col overflow-hidden bg-[var(--kn-bg)]">
          <OnboardingView {...onboardingProps} />
        </div>
      ) : (
        <>
          {notice && <div className="kn-feedback" role="status">{notice}</div>}
          <OfflineStatusBanner pendingSyncCount={pendingSyncCount} />
          <HomeChapterViewport {...chapterProps} />
        </>
      )}
      {overlays}
    </div>
  );
}
