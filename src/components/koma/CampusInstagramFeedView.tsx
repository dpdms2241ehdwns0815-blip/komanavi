'use client';

import type React from 'react';
import { FEED_FILTERS, type CampusFeedPost, type FeedFilter } from '@/lib/campusFeed';
import { cleanSearchInput } from '@/lib/searchInput';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { UserAvatar } from '@/components/UserAvatar';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';

interface FeedSearchPerson {
  userId: string;
  name: string;
  faculty: string;
  year: string;
  doodleIdx: number;
  avatarUrl?: string | null;
}

interface CampusInstagramFeedViewProps {
  searchOpen: boolean;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  catFilter: FeedFilter;
  setCatFilter: (filter: FeedFilter) => void;
  activeSpotFilter: string | null;
  setActiveSpotFilter: (spot: string | null) => void;
  activeTagFilter: string | null;
  setActiveTagFilter: (tag: string | null) => void;
  resetFeedPosition: () => void;
  topicDrag: ReturnType<typeof useHorizontalDragScroll>;
  toolsHidden: boolean;
  blockedUserIds: string[];
  canUnblockUsers: boolean;
  setBlockedListOpen: (open: boolean) => void;
  feedCatAnimClass: string;
  matchedPeople: FeedSearchPerson[];
  onOpenProfile: (person: FeedSearchPerson) => void;
  feedError: string | null;
  onRetryFeed: () => void;
  isRemoteFeed: boolean;
  feedLoaded: boolean;
  showFeedSkeleton: boolean;
  visiblePosts: CampusFeedPost[];
  renderedPosts: CampusFeedPost[];
  feedWrapperRef: React.RefObject<HTMLDivElement | null>;
  feedTopSpacerPx: number;
  feedBottomSpacerPx: number;
  feedStartIdx: number;
  measureFeedRowRef: (index: number) => React.RefCallback<HTMLElement>;
  renderFeedTimelinePost: (post: CampusFeedPost, index: number, rowRef?: React.RefCallback<HTMLElement> | null) => React.ReactNode;
  hasMoreFeedPosts: boolean;
  feedSentinelRef: React.RefObject<HTMLDivElement | null>;
}

export function CampusInstagramFeedView({
  searchOpen, searchQuery, setSearchQuery, catFilter, setCatFilter,
  activeSpotFilter, setActiveSpotFilter, activeTagFilter, setActiveTagFilter,
  resetFeedPosition, topicDrag, toolsHidden, blockedUserIds,
  canUnblockUsers, setBlockedListOpen, feedCatAnimClass, matchedPeople,
  onOpenProfile, feedError, onRetryFeed, isRemoteFeed, feedLoaded,
  showFeedSkeleton, visiblePosts, renderedPosts, feedWrapperRef,
  feedTopSpacerPx, feedBottomSpacerPx, feedStartIdx, measureFeedRowRef,
  renderFeedTimelinePost, hasMoreFeedPosts, feedSentinelRef,
}: CampusInstagramFeedViewProps) {
  return (
    <>
      <div className={`sticky top-0 z-30 bg-white kn-feed-tools pl-4 pr-2 pb-1.5 space-y-2 border-b kifv-border-subtle transition-transform duration-200 ease-out motion-reduce:transition-none focus-within:translate-y-0 ${toolsHidden && !searchOpen ? "-translate-y-full" : ""}`}>
        {searchOpen && (
          <div className="flex-1 min-w-0 relative flex items-center">
            <CampusIcon name="search" className="w-3.5 h-3.5 kifv-text-muted absolute left-3 pointer-events-none" />
            <input
              autoFocus type="search"
              name="komanavi-feed-search"
              autoComplete="new-password"
              value={searchQuery}
              onFocus={(e) => { if (e.currentTarget.value.trim() && cleanSearchInput(e.currentTarget.value) === '') setSearchQuery(''); }}
              onChange={(e) => setSearchQuery(cleanSearchInput(e.target.value))}
              placeholder="投稿・タグ検索"
              aria-label="投稿・タグ検索"
              className="w-full min-h-[44px] pl-8 pr-10 rounded-2xl kifv-bg-surface-subtle border border-transparent kifv-focus-border text-[13px] kifv-text-primary kifv-placeholder-text-muted outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="検索クリア"
                onClick={() => setSearchQuery('')}
                className="absolute right-0 w-[44px] h-[44px] rounded-full kifv-text-secondary flex items-center justify-center"
              >
                <CampusIcon name="close" className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
        <div className="flex items-center gap-1 min-w-0">
        <div
          {...topicDrag.handlers}
          onClickCapture={(e) => {
            if (topicDrag.didDrag()) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          style={{ WebkitOverflowScrolling: 'touch' }}
          className="kn-topics flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto pr-2 no-scrollbar touch-pan-x touch-pan-y select-none cursor-grab active:cursor-grabbing py-0.5"
        >
          {activeSpotFilter && (
            <button
              type="button"
              onClick={() => setActiveSpotFilter(null)}
              className="px-2.5 py-1 kn-control kifv-bg-surface-hover kifv-text-primary text-[11px] font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1"
            >
              <CampusIcon name="pin" className="w-3 h-3" />
              <span>{activeSpotFilter} ✕</span>
            </button>
          )}
          {activeTagFilter && (
            <button
              type="button"
              onClick={() => setActiveTagFilter(null)}
              className="px-2.5 py-1 kn-control bg-brand-soft kifv-text-link text-[11px] font-bold whitespace-nowrap shrink-0"
            >
              #{activeTagFilter} ✕
            </button>
          )}
          {FEED_FILTERS.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => { setCatFilter(cat); resetFeedPosition(); }}
              aria-pressed={catFilter === cat}
              className={`px-3 min-h-[34px] rounded-[12px] text-[13px] whitespace-nowrap shrink-0 transition-colors smooth-tap ${
                catFilter === cat
                ? 'bg-brand-soft kifv-text-link font-bold'
                : 'border-0 font-medium kifv-text-secondary kifv-hover-text-primary'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
          {blockedUserIds.length > 0 && canUnblockUsers && (
            <button
              type="button"
              onClick={() => setBlockedListOpen(true)}
              className="px-2.5 min-h-[32px] rounded-xl kifv-bg-surface-subtle kifv-hover-bg-surface-hover text-[11px] font-bold kifv-text-secondary kifv-hover-text-primary whitespace-nowrap shrink-0 smooth-tap"
            >
              ブロック解除 ({blockedUserIds.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => { setCatFilter(catFilter === '保存済み' ? 'すべて' : '保存済み'); resetFeedPosition(); }}
            aria-label="保存済み投稿"
            aria-pressed={catFilter === '保存済み'}
            className={`w-[40px] h-[40px] rounded-xl flex items-center justify-center shrink-0 transition-colors smooth-tap ${
              catFilter === '保存済み'
                ? 'kifv-bg-brand kifv-text-brand-ink'
                : 'kifv-text-secondary kifv-hover-bg-surface-subtle kifv-hover-text-primary'
            }`}
          >
            <CampusIcon name={catFilter === '保存済み' ? 'saved' : 'bookmark'} className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div key={catFilter} className={`relative z-0 isolate px-0 pt-0 ${feedCatAnimClass}`}>
        {searchQuery.trim().length > 0 && matchedPeople.length > 0 && (
          <div className="mx-3.5 my-3 kifv-bg-surface-subtle rounded-[18px] p-3.5 space-y-2 anim-fade">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-bold kifv-text-primary">
                ユーザー検索結果 ({matchedPeople.length})
              </span>
              <span className="text-[11px] kifv-text-secondary">タップでプロフィール</span>
            </div>
            <div className="divide-y kifv-divide-subtle rounded-2xl kifv-bg-surface-subtle overflow-hidden">
              {matchedPeople.slice(0, 5).map((person) => (
                <button
                  key={person.userId}
                  type="button"
                  onClick={() => onOpenProfile(person)}
                  className="w-full px-3 py-2.5 kifv-hover-bg-surface-hover flex items-center justify-between gap-2 text-left transition-colors smooth-tap"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar
                      doodleIdx={person.doodleIdx}
                      customPhotoUrl={person.avatarUrl}
                      sizeClass="w-8 h-8 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold kifv-text-primary truncate">{person.name}</div>
                      <div className="text-[11px] kifv-text-secondary truncate">
                        {person.faculty} {person.year}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold kifv-text-secondary shrink-0">表示 ›</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {feedError && (
          <div role="status" className="mx-3.5 my-3 rounded-[18px] kifv-bg-surface-subtle px-4 py-3 flex items-center justify-between gap-2 text-xs kifv-text-secondary">
            <p>{feedError}</p>
            <button
              type="button"
              onClick={onRetryFeed}
              className="font-bold text-brand underline shrink-0"
            >
              再試行
            </button>
          </div>
        )}

        {isRemoteFeed && !feedLoaded ? (
          showFeedSkeleton ? <SkeletonLoader variant="feed" /> : null
        ) : visiblePosts.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-2 kifv-bg-surface">
            <div className="w-10 h-10 rounded-full kifv-bg-surface-subtle mx-auto flex items-center justify-center kifv-text-secondary">
              <CampusIcon name="camera" className="w-4 h-4" />
            </div>
            <div className="text-[13px] font-bold kifv-text-primary">
              {catFilter === 'フォロー中'
                ? 'フォロー中の投稿がありません'
                : !searchQuery.trim() && (catFilter === 'すべて' || catFilter === 'おすすめ') && !activeTagFilter && !activeSpotFilter
                  ? 'まだ投稿がありません'
                  : '一致する投稿がありません'}
            </div>
          </div>
        ) : (
          <div
            ref={feedWrapperRef}
            style={
              feedTopSpacerPx > 0 || feedBottomSpacerPx > 0
                ? { paddingTop: feedTopSpacerPx, paddingBottom: feedBottomSpacerPx }
                : undefined
            }
          >
          {renderedPosts.map((post, idx) =>
            renderFeedTimelinePost(post, feedStartIdx + idx, measureFeedRowRef(feedStartIdx + idx))
          )}
          {hasMoreFeedPosts && <div ref={feedSentinelRef} className="h-8" aria-hidden="true" />}
          </div>
        )}
      </div>
    </>
  );
}
