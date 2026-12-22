'use client';

import type React from 'react';
import { FEED_FILTERS, type CampusFeedPost, type FeedFilter } from '@/lib/campusFeed';
import { cleanSearchInput } from '@/lib/searchInput';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { UserAvatar } from '@/components/UserAvatar';
import { hapticLight } from '@/lib/haptics';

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
  feedSort: 'latest' | 'popular';
  setFeedSort: (sort: 'latest' | 'popular') => void;
  onOpenMyProfile: () => void;
  activeSpotFilter: string | null;
  setActiveSpotFilter: (spot: string | null) => void;
  activeTagFilter: string | null;
  setActiveTagFilter: (tag: string | null) => void;
  resetFeedPosition: () => void;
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
  feedSort, setFeedSort, onOpenMyProfile,
  activeSpotFilter, setActiveSpotFilter, activeTagFilter, setActiveTagFilter,
  resetFeedPosition, toolsHidden, blockedUserIds,
  canUnblockUsers, setBlockedListOpen, feedCatAnimClass, matchedPeople,
  onOpenProfile, feedError, onRetryFeed, isRemoteFeed, feedLoaded,
  showFeedSkeleton, visiblePosts, renderedPosts, feedWrapperRef,
  feedTopSpacerPx, feedBottomSpacerPx, feedStartIdx, measureFeedRowRef,
  renderFeedTimelinePost, hasMoreFeedPosts, feedSentinelRef,
}: CampusInstagramFeedViewProps) {
  const canManageBlocked = blockedUserIds.length > 0 && canUnblockUsers;
  const isFiltered = Boolean(searchQuery.trim() || activeSpotFilter || activeTagFilter);
  return (
    <>
      <div className={`sticky top-0 z-30 bg-white koma-feed-tools transition-transform duration-200 ease-out motion-reduce:transition-none focus-within:translate-y-0 ${toolsHidden && !searchOpen ? "-translate-y-full" : ""}`}>
        <div className="koma-feed-tools-inner">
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
                className="w-full min-h-[44px] pl-8 pr-11 rounded-xl kifv-bg-surface-subtle border border-transparent kifv-focus-border text-[16px] kifv-text-primary kifv-placeholder-text-muted outline-none transition-colors [&::-webkit-search-cancel-button]:appearance-none"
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
          <div className="koma-feed-filters">
            <div role="group" aria-label="投稿の表示" className="koma-feed-categories">
              {FEED_FILTERS.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => { setCatFilter(cat); resetFeedPosition(); }}
                  aria-pressed={catFilter === cat}
                  className="koma-feed-category"
                >
                  {cat}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => { setCatFilter(catFilter === '保存済み' ? 'すべて' : '保存済み'); resetFeedPosition(); }}
              aria-label="保存済み投稿"
              aria-pressed={catFilter === '保存済み'}
              className="koma-feed-saved"
            >
              <CampusIcon name={catFilter === '保存済み' ? 'saved' : 'bookmark'} className="size-[18px] shrink-0" />
            </button>
          </div>
          {(activeSpotFilter || activeTagFilter || canManageBlocked) && (
            <div className="koma-feed-applied-filters">
              {activeSpotFilter && (
                <button
                  type="button"
                  onClick={() => { setActiveSpotFilter(null); resetFeedPosition(); }}
                  aria-label={`${activeSpotFilter}の絞り込みを解除`}
                  className="koma-feed-applied-filter"
                >
                  <CampusIcon name="pin" className="size-3.5 shrink-0" />
                  <span className="min-w-0 truncate">{activeSpotFilter}</span>
                  <CampusIcon name="close" className="size-3.5 shrink-0" />
                </button>
              )}
              {activeTagFilter && (
                <button
                  type="button"
                  onClick={() => { setActiveTagFilter(null); resetFeedPosition(); }}
                  aria-label={`#${activeTagFilter}の絞り込みを解除`}
                  className="koma-feed-applied-filter"
                >
                  <span className="min-w-0 truncate">#{activeTagFilter}</span>
                  <CampusIcon name="close" className="size-3.5 shrink-0" />
                </button>
              )}
              {canManageBlocked && (
                <button
                  type="button"
                  onClick={() => setBlockedListOpen(true)}
                  className="px-2.5 min-h-[32px] rounded-xl kifv-bg-surface-subtle kifv-hover-bg-surface-hover text-[11px] font-bold kifv-text-secondary kifv-hover-text-primary whitespace-nowrap shrink-0 smooth-tap"
                >
                  ブロック中 ({blockedUserIds.length})
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <div key={catFilter} className={`koma-feed-list relative z-0 isolate ${feedCatAnimClass}`}>
        {!searchQuery.trim() && (
          <div className="koma-feed-utility-row">
            <button
              type="button"
              onClick={() => {
                void hapticLight();
                if (catFilter === 'おすすめ') {
                  setCatFilter('すべて');
                  setFeedSort('popular');
                } else {
                  setFeedSort(feedSort === 'popular' ? 'latest' : 'popular');
                }
                resetFeedPosition();
              }}
              aria-label={catFilter === 'おすすめ' || feedSort === 'latest' ? '人気順に切り替え' : '新着順に切り替え'}
              className="koma-feed-sort-btn kn-press smooth-tap"
            >
              <span>{catFilter === 'おすすめ' ? 'おすすめ順' : feedSort === 'popular' ? '人気順' : '新着順'}</span>
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" className="text-[var(--kn-text-muted)]">
                <path d="M5.5 3v10m0-10L3.25 5.25M5.5 3l2.25 2.25M10.5 13V3m0 10l2.25-2.25M10.5 13l-2.25-2.25" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <button
              type="button"
              onClick={onOpenMyProfile}
              className="koma-feed-profile-btn kn-press smooth-tap"
            >
              マイプロフィール
            </button>
          </div>
        )}

        {searchQuery.trim().length > 0 && matchedPeople.length > 0 && (
          <div className="mb-2.5 kifv-bg-surface rounded-[18px] p-3.5 space-y-2 anim-fade">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-bold kifv-text-primary">
                ユーザー検索結果 ({matchedPeople.length})
              </span>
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
                  <CampusIcon name="chevronRight" className="size-4 shrink-0 kifv-text-secondary" />
                </button>
              ))}
            </div>
          </div>
        )}

        {feedError && (
          <div role="status" className="mb-2.5 rounded-[18px] kifv-bg-surface px-4 py-3 flex items-center justify-between gap-2 text-xs kifv-text-secondary">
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
          <div className="koma-feed-empty">
            <div className="w-10 h-10 rounded-full kifv-bg-surface-subtle mx-auto flex items-center justify-center kifv-text-secondary">
              <CampusIcon name="camera" className="w-4 h-4" />
            </div>
            <div className="text-[14px] font-bold kifv-text-primary">
              {isFiltered ? '一致する投稿がありません' :
                catFilter === 'フォロー中' ? 'フォロー中の投稿がありません' :
                catFilter === '保存済み' ? '保存した投稿がありません' : 'まだ投稿がありません'}
            </div>
            {!isFiltered && (catFilter === '保存済み' || catFilter === 'フォロー中') && (
                <button
                  type="button"
                  className="koma-feed-empty-action"
                  onClick={() => {
                    setCatFilter(catFilter === 'フォロー中' ? 'おすすめ' : 'すべて');
                    resetFeedPosition();
                  }}
                >
                  {catFilter === 'フォロー中' ? 'おすすめを見る' : 'すべての投稿を見る'}
                </button>
              )}
          </div>
        ) : (
          <div
            ref={feedWrapperRef}
            className="kn-koma-assemble"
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
