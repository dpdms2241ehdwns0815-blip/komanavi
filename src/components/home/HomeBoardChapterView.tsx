'use client';

import type { ComponentProps, RefCallback } from 'react';
import { BoardOverlays } from '@/components/board/BoardOverlays';
import { HomeBoardChapterMainView } from '@/components/home/HomeBoardChapterMainView';
import { PullToRefreshIndicator, usePullToRefresh } from '@/lib/usePullToRefresh';

type HomeBoardChapterMainViewProps = ComponentProps<typeof HomeBoardChapterMainView>;
type HomeBoardChapterOverlayValues = ComponentProps<typeof BoardOverlays>['values'];
type HomePullState = ReturnType<typeof usePullToRefresh>;

interface HomeBoardChapterViewProps {
  rootRef: RefCallback<HTMLDivElement>;
  homePull: HomePullState;
  mainViewProps: HomeBoardChapterMainViewProps;
  overlayValues: HomeBoardChapterOverlayValues;
}

export function HomeBoardChapterView({
  rootRef,
  homePull,
  mainViewProps,
  overlayValues,
}: HomeBoardChapterViewProps) {
  return (
    <div
      ref={rootRef}
      {...homePull.handlers}
      className="relative h-full min-h-0 flex flex-col overflow-hidden bg-[var(--kn-bg)]"
    >
      <PullToRefreshIndicator
        indicatorRef={homePull.indicatorRef}
        pullPx={homePull.pullPx}
        refreshing={homePull.refreshing}
        armed={homePull.armed}
      />
      <div
        ref={homePull.contentRef}
        style={homePull.contentStyle}
        className={`relative z-10 flex-1 min-h-0 flex flex-col overflow-hidden ${homePull.contentClassName}`}
      >
        <HomeBoardChapterMainView {...mainViewProps} />
      </div>

      <BoardOverlays values={overlayValues} />
    </div>
  );
}
