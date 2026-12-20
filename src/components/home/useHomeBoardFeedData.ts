import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { evaluateBoardHotPost, formatRankTopBadge } from '@/data/constants';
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

const HOT_PAGE_SIZE = 4;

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
  const [recentBoardNames, setRecentBoardNames] = useState<string[]>(() => {
    const saved = readCachedJson<string[] | null>(recentStorageKey, null);
    return Array.isArray(saved) ? saved : [];
  });
  const [pinnedRecentBoards, setPinnedRecentBoards] = useState<string[]>(() => {
    const saved = readCachedJson<string[]>(pinnedRecentStorageKey, []);
    return Array.isArray(saved) ? saved : [];
  });
  const recentBoardNamesRef = useRef<string[]>(recentBoardNames);
  recentBoardNamesRef.current = recentBoardNames;
  const pinnedRecentBoardsRef = useRef<string[]>(pinnedRecentBoards);
  pinnedRecentBoardsRef.current = pinnedRecentBoards;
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

  const hotSorted = useMemo(() => {
    const postsByBoard = new Map<string, PostItem[]>();
    for (const post of props.posts) {
      if (post.hidden) continue;
      const list = postsByBoard.get(post.board) ?? [];
      list.push(post);
      postsByBoard.set(post.board, list);
    }

    const hotBase = props.posts.filter((p) => {
      if (p.hidden || isPostAuthorBlocked(p)) return false;
      if (props.isGuest && !isGuestReadableBoardName(p.board)) return false;
      const miniMeta = miniMetaMap[p.board];
      if (miniMeta && !canViewMiniBoardInSearch(miniMeta, miniActorId, props.isMasterUser)) return false;
      if (activeCourseTagFilter && p.courseTag !== activeCourseTagFilter) return false;
      return true;
    });

    const evalMap = new Map<string, ReturnType<typeof evaluateBoardHotPost>>();
    for (const p of hotBase) {
      const miniMeta = miniMetaMap[p.board];
      evalMap.set(
        p.id,
        evaluateBoardHotPost({
          post: p,
          boardPosts: postsByBoard.get(p.board) ?? [p],
          uniName: props.uni,
          explicitBoardMemberCount: miniMeta?.memberIds.length,
        })
      );
    }

    const hotQualified = hotBase.filter((p) => evalMap.get(p.id)?.isHot);
    const hotPool = hotCategory === '話題' ? hotQualified : hotBase;
    return [...hotPool].sort((a, b) => {
      if (hotCategory === '話題') {
        return (evalMap.get(b.id)?.score ?? 0) - (evalMap.get(a.id)?.score ?? 0);
      }
      return (a.createdMinutesAgo ?? 0) - (b.createdMinutesAgo ?? 0);
    });
  }, [activeCourseTagFilter, isPostAuthorBlocked, hotCategory, miniActorId, miniMetaMap, props.isGuest, props.isMasterUser, props.posts, props.uni]);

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
    const pinnedId = miniMetaMap[activeBoardRoom]?.pinnedNoticePostId;
    const raw = props.posts.filter((p) => {
      if (p.hidden || p.board !== activeBoardRoom || isPostAuthorBlocked(p)) return false;
      if (activeCourseTagFilter && p.courseTag !== activeCourseTagFilter) return false;
      return (
        !bq ||
        p.title.toLowerCase().includes(bq) ||
        p.body.toLowerCase().includes(bq) ||
        (p.courseTag ?? '').toLowerCase().includes(bq)
      );
    });
    const sorted = boardSort === 'popular' ? [...raw].sort((a, b) => b.likes - a.likes) : [...raw];
    if (pinnedId) {
      sorted.sort((a, b) => (a.id === pinnedId ? -1 : b.id === pinnedId ? 1 : 0));
    }
    return sorted;
  }, [activeBoardRoom, activeCourseTagFilter, isPostAuthorBlocked, boardSort, bq, miniMetaMap, props.isGuest, props.posts]);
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

  const hiddenCount = useMemo(() => props.posts.filter((p) => p.hidden).length, [props.posts]);
  const activePost = useMemo(
    () => (detailPostId ? props.posts.find((p) => p.id === detailPostId) ?? null : null),
    [detailPostId, props.posts]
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
