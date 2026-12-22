import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { formatRankTopBadge, getHotThresholdForUni } from '@/data/constants';
import { buildUniversityStarterGuidePosts } from '@/lib/campusGuidePosts';
import { useChatClockTick } from '@/lib/useChatFloatingDate';
import {
  boardPostAge, countBoardActiveUsers, isBoardPostRankable, recordHotPromotions, sortBoardPopularPosts, sortGlobalHotPosts,
} from '@/lib/ranking/boardHotRanking';
import { getUniversityId } from '@/lib/komanavi/shared';
import { supabase } from '@/lib/supabase';
import { isGuestReadableBoardName } from '@/lib/guestBoardService';
import { useProgressiveList, useVirtualListWindow } from '@/hooks/useProgressiveList';
import { readCachedJson, writeCachedJson } from '@/lib/localJsonCache';
import {
  HIDDEN_OFFICIAL_DIRECTORY_BOARDS,
  resolveFavoriteBoardItems,
  resolveOfficialBoardDirectoryItems,
  resolveRecentBoardItems,
} from '@/lib/recentBoardPrefs';
import {
  canReadMiniBoardPosts,
  canViewMiniBoardInSearch,
  type MiniBoardMetaRecord,
} from '@/lib/miniBoardSystem';
import type { BoardDirectoryItem, PostItem } from '@/types/komanavi';
import type { HomeBoardChapterProps } from '../HomeBoardChapter';

type HomeBoardFeedProps = Pick<
  HomeBoardChapterProps,
  | 'userId'
  | 'assignedCampus'
  | 'blockedAuthors'
  | 'blockedPostIds'
  | 'exp'
  | 'uni'
  | 'peerDriftPts'
  | 'boardDirectory'
  | 'posts'
  | 'isGuest'
  | 'isMasterUser'
>;

interface UseHomeBoardFeedDataOptions {
  props: HomeBoardFeedProps;
  blockedSet: Set<string>;
  blockedPostIdSet: Set<string>;
  isPostAuthorBlocked: (post: PostItem) => boolean;
  miniMetaMap: Record<string, MiniBoardMetaRecord>;
  miniActorId: string;
  activeCourseTagFilter: string | null;
  hotCategory: string;
  hotPage: number;
  boardSearch: string;
  activeBoardRoom: string | null;
  boardSort: 'latest' | 'popular';
  boardRoomScrollRef: React.RefObject<HTMLElement | null>;
  detailPostId: string | null;
}

const HOT_PAGE_SIZE = 5;
const EMPTY_PROMOTION_TIMES: Readonly<Record<string, number>> = {};

export function useHomeBoardFeedData({
  props,
  blockedSet,
  blockedPostIdSet,
  isPostAuthorBlocked,
  miniMetaMap,
  miniActorId,
  activeCourseTagFilter,
  hotCategory,
  hotPage,
  boardSearch,
  activeBoardRoom,
  boardSort,
  boardRoomScrollRef,
  detailPostId,
}: UseHomeBoardFeedDataOptions) {
  const recentScope = (props.userId || 'local').replace(/[^a-zA-Z0-9_-]/g, '_');
  const recentStorageKey = `komanavi_recent_boards_v1_${recentScope}`;
  const pinnedRecentStorageKey = `komanavi_recent_pinned_boards_v1_${recentScope}`;
  const hiddenGuidesStorageKey = `komanavi_hidden_guide_posts_v1_${recentScope}`;
  const [recentBoardNames, setRecentBoardNames] = useState<string[]>(() => {
    const saved = readCachedJson<string[] | null>(recentStorageKey, null);
    return Array.isArray(saved) ? saved : [];
  });
  const [pinnedRecentBoards, setPinnedRecentBoards] = useState<string[]>(() => {
    const saved = readCachedJson<string[]>(pinnedRecentStorageKey, []);
    return Array.isArray(saved) ? saved : [];
  });
  const [hiddenGuidePostIds, setHiddenGuidePostIds] = useState<string[]>(() => {
    const saved = readCachedJson<string[]>(hiddenGuidesStorageKey, []);
    return Array.isArray(saved) ? saved : [];
  });
  const recentBoardNamesRef = useRef<string[]>(recentBoardNames);
  recentBoardNamesRef.current = recentBoardNames;
  const pinnedRecentBoardsRef = useRef<string[]>(pinnedRecentBoards);
  pinnedRecentBoardsRef.current = pinnedRecentBoards;
  useEffect(() => {
    const savedHiddenGuides = readCachedJson<string[]>(hiddenGuidesStorageKey, []);
    setHiddenGuidePostIds(Array.isArray(savedHiddenGuides) ? savedHiddenGuides : []);
  }, [hiddenGuidesStorageKey]);
  const hideGuidePost = useCallback(
    (guideId: string) => {
      setHiddenGuidePostIds((prev) => {
        if (prev.includes(guideId)) return prev;
        const next = [...prev, guideId];
        writeCachedJson(hiddenGuidesStorageKey, next);
        return next;
      });
    },
    [hiddenGuidesStorageKey]
  );
  const restoreHiddenGuidePosts = useCallback(() => {
    setHiddenGuidePostIds([]);
    writeCachedJson(hiddenGuidesStorageKey, []);
  }, [hiddenGuidesStorageKey]);
  useEffect(() => {
    let saved = readCachedJson<string[] | null>(recentStorageKey, null);
    if (saved === null && recentScope !== 'local-student' && recentScope !== 'local') {
      for (const fallbackKey of ['komanavi_recent_boards_v1_local-student', 'komanavi_recent_boards_v1_local']) {
        const inherited = readCachedJson<string[] | null>(fallbackKey, null);
        if (Array.isArray(inherited) && inherited.length > 0) {
          saved = inherited;
          writeCachedJson(recentStorageKey, inherited);
          break;
        }
      }
    }
    const nextRecent = Array.isArray(saved) ? saved : [];
    recentBoardNamesRef.current = nextRecent;
    setRecentBoardNames(nextRecent);

    let savedPinned = readCachedJson<string[] | null>(pinnedRecentStorageKey, null);
    if (savedPinned === null && recentScope !== 'local-student' && recentScope !== 'local') {
      for (const fallbackKey of ['komanavi_recent_pinned_boards_v1_local-student', 'komanavi_recent_pinned_boards_v1_local']) {
        const inherited = readCachedJson<string[] | null>(fallbackKey, null);
        if (Array.isArray(inherited) && inherited.length > 0) {
          savedPinned = inherited;
          writeCachedJson(pinnedRecentStorageKey, inherited);
          break;
        }
      }
    }
    const nextPinned = Array.isArray(savedPinned) ? savedPinned : [];
    pinnedRecentBoardsRef.current = nextPinned;
    setPinnedRecentBoards(nextPinned);
  }, [recentScope, recentStorageKey, pinnedRecentStorageKey]);

  const rankBadge = formatRankTopBadge(props.exp, props.uni, props.peerDriftPts ?? 0);
  const searchableBoards = useMemo(() => {
    const directory = new Map(props.boardDirectory.map((board) => [board.name, board]));
    for (const meta of Object.values(miniMetaMap)) {
      if (!directory.has(meta.name)) directory.set(meta.name, {
        ...meta, id: meta.boardId || `board_${meta.name}`, minor: true, fav: false,
      });
    }
    return [...directory.values()].filter((board) => canViewMiniBoardInSearch(
      miniMetaMap[board.name] ?? {
        visibility: board.visibility ?? 'public', managerId: board.managerId ?? '',
        subManagerIds: board.subManagerIds ?? [], memberIds: board.memberIds ?? [],
      }, miniActorId, props.isMasterUser
    )).map((board) => ({
      ...board,
      description: miniMetaMap[board.name]?.description ?? board.description,
      category: miniMetaMap[board.name]?.category ?? board.category,
      slug: miniMetaMap[board.name]?.slug ?? board.slug,
    }));
  }, [props.boardDirectory, props.isMasterUser, miniActorId, miniMetaMap]);
  const searchablePosts = useMemo(() => {
    const visibleNames = new Set(searchableBoards.map((board) => board.name));
    return props.posts.filter((post) => !post.hidden && !post.blinded && !isPostAuthorBlocked(post)
      && visibleNames.has(post.board)
      && canReadMiniBoardPosts(miniMetaMap[post.board], miniActorId, props.isMasterUser));
  }, [props.posts, props.isMasterUser, isPostAuthorBlocked, searchableBoards, miniActorId, miniMetaMap]);
  const pinnedRecentSet = useMemo(() => new Set(pinnedRecentBoards), [pinnedRecentBoards]);
  const canDisplayDirectoryBoard = useCallback((board: BoardDirectoryItem) => {
    if (HIDDEN_OFFICIAL_DIRECTORY_BOARDS.has(board.name.trim())) return false;
    if (!FIRST_RELEASE_FEATURE_FLAGS.enableFleaMarket && board.name === 'フリマ・譲ります') return false;
    if (!board.minor) return true;
    return canViewMiniBoardInSearch(
      miniMetaMap[board.name] ?? {
        visibility: board.visibility ?? 'public',
        managerId: board.managerId ?? '',
        subManagerIds: board.subManagerIds ?? [],
        memberIds: board.memberIds ?? [],
      },
      miniActorId,
      props.isMasterUser
    );
  }, [miniMetaMap, miniActorId, props.isMasterUser]);
  const topRecentBoardItems = useMemo(
    () => resolveRecentBoardItems(recentBoardNames, pinnedRecentBoards, props.boardDirectory, 10).filter(canDisplayDirectoryBoard),
    [recentBoardNames, pinnedRecentBoards, props.boardDirectory, canDisplayDirectoryBoard]
  );
  const officialDirectoryItems = useMemo(
    () => resolveOfficialBoardDirectoryItems(props.boardDirectory, FIRST_RELEASE_FEATURE_FLAGS.enableFleaMarket),
    [props.boardDirectory]
  );
  const favoriteDirectoryItems = useMemo(
    () =>
      resolveFavoriteBoardItems(
        props.boardDirectory.filter(canDisplayDirectoryBoard),
        pinnedRecentBoards,
        FIRST_RELEASE_FEATURE_FLAGS.enableFleaMarket,
        8
      ),
    [props.boardDirectory, pinnedRecentBoards, canDisplayDirectoryBoard]
  );

  const allStarterGuidePosts = useMemo(
    () => buildUniversityStarterGuidePosts(props.uni, props.assignedCampus),
    [props.uni, props.assignedCampus]
  );
  const hiddenGuideSet = useMemo(() => new Set(hiddenGuidePostIds), [hiddenGuidePostIds]);
  const visibleStarterGuidePosts = useMemo(
    () => allStarterGuidePosts.filter((guide) => !hiddenGuideSet.has(guide.id)),
    [allStarterGuidePosts, hiddenGuideSet]
  );
  const rankingNowMs = useChatClockTick(60_000);
  const activityScope = !props.isGuest && props.userId ? `${props.uni}:${props.userId}` : '';
  const universityId = getUniversityId(props.uni);
  const activityRefresh = Math.floor(rankingNowMs / 300_000);
  const [officialActivity, setOfficialActivity] = useState<{ scope: string; counts: Map<string, number> }>();
  useEffect(() => {
    if (!activityScope || !supabase) return;
    const controller = new AbortController();
    void supabase.rpc('get_official_board_activity', { p_university_id: universityId })
      .abortSignal(controller.signal).then(({ data, error }) => {
        if (error || controller.signal.aborted || !Array.isArray(data)) return;
        setOfficialActivity({ scope: activityScope, counts: new Map(data.map((row) => [row.board_name, row.active_users])) });
      });
    return () => controller.abort();
  }, [activityRefresh, activityScope, universityId]);

  const rankingSafety = useMemo(() => ({ blockedUserIds: blockedSet, excludedIds: blockedPostIdSet }), [blockedSet, blockedPostIdSet]);
  const rankablePosts = useMemo(() => props.posts.filter((post) =>
    isBoardPostRankable(post, rankingSafety) && !isPostAuthorBlocked(post)
    && (!props.isGuest || isGuestReadableBoardName(post.board))
  ), [isPostAuthorBlocked, props.isGuest, props.posts, rankingSafety]);
  const boardActivity = useMemo(() => countBoardActiveUsers(rankablePosts, rankingNowMs, rankingSafety),
    [rankablePosts, rankingNowMs, rankingSafety]);
  const getRankingOptions = useCallback((board: string) => ({
    ...rankingSafety,
    boardActiveUsers: (officialActivity?.scope === activityScope ? officialActivity.counts.get(board) : undefined)
      ?? boardActivity.get(board),
    universityBaseLikes: getHotThresholdForUni(props.uni),
  }), [activityScope, boardActivity, officialActivity, props.uni, rankingSafety]);

  const privateBoardNames = useMemo(() => new Set(props.boardDirectory.filter((board) =>
    (miniMetaMap[board.name]?.visibility ?? board.visibility) === 'private'
  ).map((board) => board.name)), [miniMetaMap, props.boardDirectory]);
  const publicCandidates = useMemo(() => rankablePosts.filter((post) =>
    !privateBoardNames.has(post.board) && miniMetaMap[post.board]?.visibility !== 'private'
  ), [miniMetaMap, privateBoardNames, rankablePosts]);
  const hotOptions = useCallback((post: PostItem) => ({
    ...getRankingOptions(post.board),
    excludePost: (entry: Pick<PostItem, 'id' | 'board' | 'isAutoGuide' | 'officialBadge' | 'fleaStatus'>) =>
      Boolean(entry.isAutoGuide || entry.officialBadge === '運営お知らせ' || miniMetaMap[entry.board]?.pinnedNoticePostId === entry.id
        || (entry.board === 'フリマ・譲ります' && (entry.fleaStatus === '取引完了' || entry.fleaStatus === '手渡し完了'))),
  }), [getRankingOptions, miniMetaMap]);

  const promotionKey = activityScope ? `komanavi_hot_promotions_v1_${activityScope}` : '';
  const [promotionHistory, setPromotionHistory] = useState<{ key: string; times: Readonly<Record<string, number>> }>();
  useEffect(() => {
    if (!promotionKey) return;
    const previous = readCachedJson(promotionKey, EMPTY_PROMOTION_TIMES);
    const next = recordHotPromotions(publicCandidates, previous, rankingNowMs, hotOptions);
    if (next !== previous) writeCachedJson(promotionKey, next);
    setPromotionHistory((current) => current?.key === promotionKey && current.times === next ? current : { key: promotionKey, times: next });
  }, [hotOptions, promotionKey, publicCandidates, rankingNowMs]);
  const promotionTimes = promotionHistory?.key === promotionKey ? promotionHistory.times : EMPTY_PROMOTION_TIMES;

  const hotSorted = useMemo(() => {
    const candidates = publicCandidates.filter((post) =>
      !activeCourseTagFilter || post.courseTag === activeCourseTagFilter
    );
    const pinnedGuides = activeCourseTagFilter ? [] : visibleStarterGuidePosts;
    if (hotCategory !== '話題') {
      const sortedLatest = candidates.sort((a, b) => boardPostAge(a, rankingNowMs) - boardPostAge(b, rankingNowMs));
      return [...pinnedGuides, ...sortedLatest];
    }
    const sortedHot = sortGlobalHotPosts(candidates, rankingNowMs, (post) => ({
      ...hotOptions(post),
      firstPromotedAtMs: promotionTimes[post.id] || undefined,
    }));
    return [...pinnedGuides, ...sortedHot];
  }, [activeCourseTagFilter, hotCategory, hotOptions, promotionTimes, publicCandidates, rankingNowMs, visibleStarterGuidePosts]);

  const hotTotalPages = Math.max(1, Math.ceil(hotSorted.length / HOT_PAGE_SIZE));
  const clampedHotPage = Math.min(hotPage, hotTotalPages);
  const pagedHotPosts = useMemo(
    () => hotSorted.slice((clampedHotPage - 1) * HOT_PAGE_SIZE, clampedHotPage * HOT_PAGE_SIZE),
    [clampedHotPage, hotSorted]
  );

  // Active Board Room posts (filtered to that board only; pinned notice floats to top)
  const bq = boardSearch.trim().toLowerCase();
  const roomPosts = useMemo(() => {
    if (!activeBoardRoom) return [];
    if (props.isGuest && !isGuestReadableBoardName(activeBoardRoom)) return [];
    if (!canReadMiniBoardPosts(miniMetaMap[activeBoardRoom], miniActorId, props.isMasterUser)) return [];
    const pinnedId = miniMetaMap[activeBoardRoom]?.pinnedNoticePostId;
    const rawGuides = activeCourseTagFilter
      ? []
      : visibleStarterGuidePosts.filter((guide) => {
          if (guide.board !== activeBoardRoom) return false;
          return (
            !bq ||
            guide.title.toLowerCase().includes(bq) ||
            guide.body.toLowerCase().includes(bq)
          );
        });
    const raw = [...rawGuides, ...props.posts.filter((p) => {
      if (p.hidden || p.board !== activeBoardRoom || isPostAuthorBlocked(p)) return false;
      if (activeCourseTagFilter && p.courseTag !== activeCourseTagFilter) return false;
      return (
        !bq ||
        p.title.toLowerCase().includes(bq) ||
        p.body.toLowerCase().includes(bq) ||
        (p.courseTag ?? '').toLowerCase().includes(bq)
      );
    })];
    const sorted = boardSort === 'popular'
      ? sortBoardPopularPosts(raw, rankingNowMs, getRankingOptions(activeBoardRoom))
      : raw;
    if (pinnedId) {
      sorted.sort((a, b) => (a.id === pinnedId ? -1 : b.id === pinnedId ? 1 : 0));
    }
    return sorted;
  }, [activeBoardRoom, activeCourseTagFilter, isPostAuthorBlocked, boardSort, bq, getRankingOptions, miniActorId, miniMetaMap,
    props.isGuest, props.isMasterUser, props.posts, rankingNowMs, visibleStarterGuidePosts]);
  const {
    visibleItems: progressiveRoomPosts,
    hasMore: hasMoreRoomPosts,
    sentinelRef: roomPostsSentinelRef,
  } = useProgressiveList(roomPosts, {
    initialCount: 25,
    step: 25,
    direction: 'forward',
    resetKey: `${activeBoardRoom ?? ''}::${boardSort}::${bq}::${activeCourseTagFilter ?? ''}`,
  });
  const {
    listWrapperRef: roomPostsWrapperRef,
    virtualItems: renderedRoomPosts,
    startIndex: roomPostsStartIdx,
    topSpacerPx: roomPostsTopSpacerPx,
    bottomSpacerPx: roomPostsBottomSpacerPx,
    measureRowRef: measureRoomPostRowRef,
  } = useVirtualListWindow(progressiveRoomPosts, {
    scrollContainerRef: boardRoomScrollRef,
    estimatedHeight: 148,
    minItemsToVirtualize: 35,
    resetKey: `${activeBoardRoom ?? ''}::${boardSort}::${bq}::${activeCourseTagFilter ?? ''}`,
  });

  const activeBoardMeta = activeBoardRoom
    ? props.boardDirectory.find((b) => b.name === activeBoardRoom)
    : undefined;

  const hiddenCount = useMemo(() => {
    const hiddenPostsCount = props.posts.filter((p) => p.hidden).length;
    const hiddenGuidesCount = allStarterGuidePosts.filter((g) => hiddenGuideSet.has(g.id)).length;
    return hiddenPostsCount + hiddenGuidesCount;
  }, [props.posts, allStarterGuidePosts, hiddenGuideSet]);
  const activePost = useMemo(
    () =>
      detailPostId
        ? props.posts.find((p) => p.id === detailPostId) ??
          allStarterGuidePosts.find((g) => g.id === detailPostId) ??
          null
        : null,
    [detailPostId, props.posts, allStarterGuidePosts]
  );


  return {
    recentStorageKey,
    pinnedRecentStorageKey,
    recentBoardNames,
    setRecentBoardNames,
    recentBoardNamesRef,
    pinnedRecentBoards,
    setPinnedRecentBoards,
    pinnedRecentBoardsRef,
    allStarterGuidePosts,
    hideGuidePost,
    restoreHiddenGuidePosts,
    rankBadge,
    searchableBoards,
    searchablePosts,
    pinnedRecentSet,
    topRecentBoardItems,
    officialDirectoryItems,
    favoriteDirectoryItems,
    hotTotalPages,
    clampedHotPage,
    pagedHotPosts,
    bq,
    roomPosts,
    hasMoreRoomPosts,
    roomPostsSentinelRef,
    roomPostsWrapperRef,
    renderedRoomPosts,
    roomPostsStartIdx,
    roomPostsTopSpacerPx,
    roomPostsBottomSpacerPx,
    measureRoomPostRowRef,
    activeBoardMeta,
    hiddenCount,
    activePost,
  };
}
