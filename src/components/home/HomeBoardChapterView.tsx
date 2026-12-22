'use client';

import { useEffect, useState, type ComponentProps, type RefCallback } from 'react';
import { BoardAllNoticesPane, BoardNoticeDetailPane } from '@/components/board/BoardNoticePanes';
import { BoardOverlays } from '@/components/board/BoardOverlays';
import { BoardPostDetailOverlay } from '@/components/board/BoardPostDetailOverlay';
import { BoardSearchOverlay } from '@/components/board/BoardSearchOverlay';
import { HomeBoardChapterMainView } from '@/components/home/HomeBoardChapterMainView';
import { TabletSplitPane } from '@/components/layout/TabletSplitPane';
import { useViewportMode } from '@/hooks/useViewportMode';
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
  const { isTabletLandscape } = useViewportMode();
  const hasSelectedPost = Boolean(overlayValues.activePost && !overlayValues.activePost.blinded);
  const hasActiveNotice = Boolean(overlayValues.activeNotice);
  const hasAllNotices = Boolean(overlayValues.allNoticesOpen);

  // Track which right-pane view the user tapped most recently on tablet landscape.
  const [rightPaneMode, setRightPaneMode] = useState<'post' | 'notice' | 'allNotices'>('post');
  const activePostId = overlayValues.activePost?.id ?? null;
  const activeNoticeId = overlayValues.activeNotice?.id ?? null;

  useEffect(() => {
    if (activePostId) setRightPaneMode('post');
  }, [activePostId]);

  useEffect(() => {
    if (activeNoticeId) setRightPaneMode('notice');
  }, [activeNoticeId]);

  useEffect(() => {
    if (hasAllNotices && !activeNoticeId) setRightPaneMode('allNotices');
  }, [hasAllNotices, activeNoticeId]);

  const resolvedRightPane: 'post' | 'notice' | 'allNotices' | null = (() => {
    if (rightPaneMode === 'post' && hasSelectedPost) return 'post';
    if (rightPaneMode === 'notice' && hasActiveNotice) return 'notice';
    if (rightPaneMode === 'allNotices' && hasAllNotices) return 'allNotices';
    if (hasSelectedPost) return 'post';
    if (hasActiveNotice) return 'notice';
    if (hasAllNotices) return 'allNotices';
    return null;
  })();

  const masterPane = isTabletLandscape && overlayValues.activeBoardRoom ? (
    <BoardSearchOverlay inline values={overlayValues} />
  ) : (
    <>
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
    </>
  );

  const detailContent = isTabletLandscape
    ? resolvedRightPane === 'post'
      ? <BoardPostDetailOverlay inline values={overlayValues} />
      : resolvedRightPane === 'notice'
        ? <BoardNoticeDetailPane inline values={overlayValues} />
        : resolvedRightPane === 'allNotices'
          ? <BoardAllNoticesPane inline values={overlayValues} />
          : undefined
    : undefined;

  const detailKey =
    resolvedRightPane === 'post'
      ? `post:${activePostId}`
      : resolvedRightPane === 'notice'
        ? `notice:${activeNoticeId}`
        : resolvedRightPane === 'allNotices'
          ? 'allNotices'
          : null;

  return (
    <div
      ref={rootRef}
      {...homePull.handlers}
      className="relative h-full min-h-0 flex flex-col overflow-hidden bg-[var(--kn-bg)]"
    >
      <TabletSplitPane
        master={masterPane}
        hasSelection={Boolean(resolvedRightPane)}
        detailKey={detailKey}
        masterWidthClass="lg:w-[42%] lg:min-w-[350px] lg:max-w-[540px]"
        detail={detailContent}
        emptyTitle="投稿やお知らせを選択"
        emptyDescription="左の一覧から投稿・学食・バス・学年暦などを選ぶと、ここに専用ビューが表示されます。"
      />

      <BoardOverlays
        values={overlayValues}
        skipDetailModal={isTabletLandscape}
        skipBoardRoomModal={isTabletLandscape}
        skipNoticeModals={isTabletLandscape}
      />
    </div>
  );
}
