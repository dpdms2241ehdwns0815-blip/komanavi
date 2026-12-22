'use client';

import React from 'react';
import { AppIcon } from '@/components/AppIcon';
import { HomeNoticeStrip } from '@/components/home/HomeNoticeStrip';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import type { BoardDirectoryItem, NoticeItem, PostItem, UniversityName } from '@/types/komanavi';

type NoticeFilterTab = 'all' | 'cafeteria' | 'academic_calendar' | 'shuttle_transit' | 'course_uni' | 'campus_life';

interface HomeBoardFeedSectionProps {
  props: {
    uni: UniversityName;
    notices: NoticeItem[];
    assignedCampus?: string;
    blockedAuthors?: string[];
    onUnblockAuthor?: (authorKey: string) => Promise<boolean | void> | boolean | void;
    onRestoreHiddenPosts: () => void;
    isLoadingFeed?: boolean;
  };
  drawerTab: 'official' | 'favorite';
  setDrawerTab: React.Dispatch<React.SetStateAction<'official' | 'favorite'>>;
  drawerOpen: boolean;
  setDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  favoriteDirectoryItems: BoardDirectoryItem[];
  officialDirectoryItems: BoardDirectoryItem[];
  openCreateMiniBoardModal: () => void;
  renderBoardDirectoryCell: (board: BoardDirectoryItem, allowPinHold: boolean) => React.ReactNode;
  liveNowMs: number;
  noticeScrollRef: React.RefObject<HTMLDivElement | null>;
  hStripDidDragRef: React.RefObject<boolean>;
  startHScrollDrag: (event: React.PointerEvent<HTMLDivElement>) => void;
  moveHScrollDrag: (event: React.PointerEvent<HTMLDivElement>) => void;
  endHScrollDrag: (event: React.PointerEvent<HTMLDivElement>) => void;
  setActiveNotice: React.Dispatch<React.SetStateAction<NoticeItem | null>>;
  setNoticeFilterTab: React.Dispatch<React.SetStateAction<NoticeFilterTab>>;
  setAllNoticesOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setBlockedManagerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  hotSectionTopRef: React.RefObject<HTMLDivElement | null>;
  hotCategory: '話題' | '最新';
  setHotCategory: React.Dispatch<React.SetStateAction<'話題' | '最新'>>;
  goToHotPage: (page: number) => void;
  activeCourseTagFilter: string | null;
  setActiveCourseTagFilter: React.Dispatch<React.SetStateAction<string | null>>;
  setHotPage: React.Dispatch<React.SetStateAction<number>>;
  pagedHotPosts: PostItem[];
  homeRefreshing: boolean;
  showHomeFeedSkeleton: boolean;
  renderPostCard: (post: PostItem, index: number, isHotFeed: boolean) => React.ReactNode;
  hotTotalPages: number;
  clampedHotPage: number;
  hiddenCount: number;
  getHomeNoticeDisplayRank: (notice: NoticeItem) => number;
  resolveNoticeSpotEmoji: (tag?: string | null, title?: string | null) => string;
}

export function HomeBoardFeedSection({
  props,
  drawerTab,
  setDrawerTab,
  drawerOpen,
  setDrawerOpen,
  favoriteDirectoryItems,
  officialDirectoryItems,
  openCreateMiniBoardModal,
  renderBoardDirectoryCell,
  liveNowMs,
  noticeScrollRef,
  hStripDidDragRef,
  startHScrollDrag,
  moveHScrollDrag,
  endHScrollDrag,
  setActiveNotice,
  setNoticeFilterTab,
  setAllNoticesOpen,
  setBlockedManagerOpen,
  hotSectionTopRef,
  hotCategory,
  setHotCategory,
  goToHotPage,
  activeCourseTagFilter,
  setActiveCourseTagFilter,
  setHotPage,
  pagedHotPosts,
  homeRefreshing,
  showHomeFeedSkeleton,
  renderPostCard,
  hotTotalPages,
  clampedHotPage,
  hiddenCount,
  getHomeNoticeDisplayRank,
  resolveNoticeSpotEmoji,
}: HomeBoardFeedSectionProps) {
  return (
    <>
      {/* Collapsible Official Boards / Favorite 2-Column Directory Card */}
      <div className="mx-3.5 mb-3.5 kn-section-card overflow-hidden">
        <div className="px-3.5 pt-2 pb-1.5 flex items-center justify-between gap-2 border-b border-[var(--kn-border-subtle)]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                setDrawerTab('official');
                setDrawerOpen(true);
              }}
              className={`px-1 py-1 border-b-2 text-[13px] whitespace-nowrap transition-colors smooth-tap ${
                drawerTab === 'official'
                  ? 'border-[var(--kn-text-primary)] font-bold text-[var(--kn-text-primary)]'
                  : 'border-transparent font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              公式ボード
            </button>
            <button
              type="button"
              onClick={() => {
                setDrawerTab('favorite');
                setDrawerOpen(true);
              }}
              className={`px-1 py-1 border-b-2 text-[13px] whitespace-nowrap transition-colors smooth-tap ${
                drawerTab === 'favorite'
                  ? 'border-[var(--kn-text-primary)] font-bold text-[var(--kn-text-primary)]'
                  : 'border-transparent font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              お気に入り
            </button>
          </div>
          <div className="flex items-center gap-1 min-w-0 shrink-0">
            {drawerTab === 'official' ? (
              <button
                type="button"
                onClick={openCreateMiniBoardModal}
                className="px-2 py-1.5 rounded-[var(--kn-radius-xs)] text-[12px] font-semibold text-[var(--kn-brand)] hover:bg-[var(--kn-surface-subtle)] whitespace-nowrap shrink-0 smooth-tap"
              >
                + ミニ板を作る
              </button>
            ) : (
              drawerOpen && favoriteDirectoryItems.length > 0 && (
                <span className="text-[11px] text-[var(--kn-text-muted)] truncate">長押しで固定</span>
              )
            )}
            <button
              type="button"
              onClick={() => setDrawerOpen(!drawerOpen)}
              aria-label={drawerOpen ? '閉じる' : '開く'}
              className="min-w-[36px] min-h-[36px] rounded-[var(--kn-radius-xs)] hover:bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 smooth-tap"
            >
              <AppIcon name="chevronDown" className={`w-5 h-5 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${drawerOpen ? 'rotate-180' : ''}`} />
            </button>
          </div>
        </div>

        {drawerOpen && (
          <div className="kn-tablet-drawer-expand">
            {drawerTab === 'official' ? (
              <div className="grid grid-cols-2 gap-[1px] bg-[var(--kn-border-subtle)]">
                {officialDirectoryItems.map((b) => renderBoardDirectoryCell(b, false))}
                {officialDirectoryItems.length % 2 === 1 && <div className="bg-[var(--kn-surface)]" />}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-[1px] bg-[var(--kn-border-subtle)]">
                {favoriteDirectoryItems.length === 0 ? (
                  <div className="col-span-2 py-5 text-center text-[12px] text-[var(--kn-text-secondary)] bg-[var(--kn-surface)]">
                    お気に入り登録された掲示板はありません
                  </div>
                ) : (
                  <>
                    {favoriteDirectoryItems.map((b) => renderBoardDirectoryCell(b, true))}
                    {favoriteDirectoryItems.length % 2 === 1 && <div className="bg-[var(--kn-surface)]" />}
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Campus Notices Header & Horizontal Swipeable Notices (Free Momentum Scroll, Chapter-Swipe Guarded) */}
      <HomeNoticeStrip
        uni={props.uni}
        notices={props.notices}
        assignedCampus={props.assignedCampus}
        liveNowMs={liveNowMs}
        noticeScrollRef={noticeScrollRef}
        hStripDidDragRef={hStripDidDragRef}
        startHScrollDrag={startHScrollDrag}
        moveHScrollDrag={moveHScrollDrag}
        endHScrollDrag={endHScrollDrag}
        setActiveNotice={setActiveNotice}
        setNoticeFilterTab={setNoticeFilterTab}
        setAllNoticesOpen={setAllNoticesOpen}
        getHomeNoticeDisplayRank={getHomeNoticeDisplayRank}
        resolveNoticeSpotEmoji={resolveNoticeSpotEmoji}
      />

      {/* FMKorea Poten-Style HOT Board Header: Categories ('話題' / '最新') + Auto Scroll Anchor */}
      <div ref={hotSectionTopRef} className="scroll-mt-2 px-4 pb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="kn-h2 truncate">HOT 掲示板</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {(props.blockedAuthors?.length ?? 0) > 0 && props.onUnblockAuthor && (
            <button
              type="button"
              onClick={() => setBlockedManagerOpen(true)}
              className="px-2.5 py-1 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface)] text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] whitespace-nowrap smooth-tap"
            >
              ブロック解除 ({props.blockedAuthors!.length})
            </button>
          )}
          <div className="flex items-center gap-0.5 bg-[var(--kn-surface-hover)] p-0.5 rounded-full">
            {(['話題', '最新'] as const).map((cat) => (
              <button
                key={cat}
                aria-pressed={hotCategory === cat}
                type="button"
                onClick={() => {
                  setHotCategory(cat);
                  goToHotPage(1);
                }}
                className={`px-3 py-1.5 kn-control text-[12px] whitespace-nowrap transition-colors smooth-tap ${
                  hotCategory === cat
                    ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] font-bold shadow-[var(--kn-shadow-xs)]'
                    : 'font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* HOT Feed List + FMKorea-style Pagination */}
      <div className="mx-3.5 space-y-3">
        {activeCourseTagFilter && (
          <div className="px-3 py-2 kn-section-card flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--kn-text-primary)] truncate">
              <span className="text-[var(--kn-brand)] font-semibold">#{activeCourseTagFilter}</span> の投稿を表示中
            </span>
            <button
              type="button"
              onClick={() => {
                setActiveCourseTagFilter(null);
                setHotPage(1);
              }}
              className="text-[12px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] shrink-0 smooth-tap"
            >
              解除
            </button>
          </div>
        )}
        {pagedHotPosts.length === 0 ? (
          props.isLoadingFeed || homeRefreshing ? (
            showHomeFeedSkeleton ? <SkeletonLoader variant="board" /> : null
          ) : (
            <EmptyStateCard emoji="📝" title="該当する投稿がありません" borderless />
          )
        ) : (
          pagedHotPosts.map((p, idx) => renderPostCard(p, idx, true))
        )}

        {/* HOT Pagination Bar (Scrolls back to HOT header top cleanly on page switch) */}
        {hotTotalPages > 1 && (
          <div className="pt-1.5 pb-1 flex items-center justify-center gap-1.5">
            <button
              type="button"
              disabled={clampedHotPage <= 1}
              onClick={() => goToHotPage(Math.max(1, clampedHotPage - 1))}
              className="px-3 py-1.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] text-[12px] font-semibold text-[var(--kn-text-primary)] disabled:opacity-40 inline-flex items-center gap-0.5 kn-press"
            >
              <AppIcon name="chevronLeft" className="w-3.5 h-3.5" />
              <span>前へ</span>
            </button>
            {Array.from({ length: hotTotalPages }, (_, i) => i + 1).map((pg) => (
              <button
                key={pg}
                type="button"
                onClick={() => goToHotPage(pg)}
                className={`w-8 h-8 rounded-[var(--kn-radius-sm)] font-num text-[12px] font-bold transition-colors kn-press ${
                  clampedHotPage === pg
                    ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                    : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                {pg}
              </button>
            ))}
            <button
              type="button"
              disabled={clampedHotPage >= hotTotalPages}
              onClick={() => goToHotPage(Math.min(hotTotalPages, clampedHotPage + 1))}
              className="px-3 py-1.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] text-[12px] font-semibold text-[var(--kn-text-primary)] disabled:opacity-40 inline-flex items-center gap-0.5 kn-press"
            >
              <span>次へ</span>
              <AppIcon name="chevronRight" className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {(hiddenCount > 0 || ((props.blockedAuthors?.length ?? 0) > 0 && Boolean(props.onUnblockAuthor))) && (
          <div className="space-y-2">
            {hiddenCount > 0 && (
              <button
                type="button"
                onClick={props.onRestoreHiddenPosts}
                className="kn-btn-secondary w-full py-2.5 text-[12px]"
              >
                非表示にした投稿 {hiddenCount}件を戻す
              </button>
            )}
            {(props.blockedAuthors?.length ?? 0) > 0 && props.onUnblockAuthor && (
              <button
                type="button"
                onClick={() => setBlockedManagerOpen(true)}
                className="kn-btn-secondary w-full py-2.5 text-[12px]"
              >
                ブロック中の投稿者 {props.blockedAuthors!.length}件を管理・解除
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}
