'use client';

import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import type { HomeNoticeDeepLinkTarget } from '@/lib/pushNavigation';
import type { CafeteriaUserPrefs } from '@/lib/cafeteriaPayload';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { normalizeUniversityCatalogId } from '@/data/universities';
import { isOfficialGuidePostId, isOfficialProtectedPost } from '@/lib/campusGuidePosts';
import { fetchGuestPostDetail, isGuestReadableBoardName } from '@/lib/guestBoardService';
import { useChatClockTick } from '@/lib/useChatFloatingDate';
import { writeCachedJson } from '@/lib/localJsonCache';
import {
  recordRecentBoardVisit,
  removeRecentBoardEntry,
  togglePinnedRecentBoard,
} from '@/lib/recentBoardPrefs';
import { memoWithStableCallbacks } from '@/hooks/useStableCallback';
import { triggerLightHaptic } from '@/lib/native';
import { usePullToRefresh } from '@/lib/usePullToRefresh';
import { renderHomeBoardPostCard } from '@/components/HomeBoardPostCard';
import { formatInlineBodyPreviewText } from '@/lib/inlineBodyImages';
import {
  type MiniBoardApplicationRecord,
  type MiniBoardMetaRecord,
} from '@/lib/miniBoardSystem';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import type { AccountRoleMode, BoardDirectoryItem, BoardPostImage, NoticeItem, PostItem, TimetableCourse, UniversityName } from '@/types/komanavi';
import { useHomeBoardChapterOverlayState } from '@/components/home/useHomeBoardChapterOverlayState';
import { useHomeBoardFeedData } from '@/components/home/useHomeBoardFeedData';
import { HomeBoardChapterView } from '@/components/home/HomeBoardChapterView';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import type { ProvisionalStatus, VerificationTier } from '@/types/komanavi';

type HomeNoticeFilterTab =
  | 'all'
  | 'cafeteria'
  | 'academic_calendar'
  | 'shuttle_transit'
  | 'course_uni'
  | 'campus_life';

const HOME_NOTICE_FILTER_TABS: Array<{ id: HomeNoticeFilterTab; label: string; emoji: string }> = [
  { id: 'all', label: 'すべて', emoji: '' },
  { id: 'cafeteria', label: '学食', emoji: '🍽️' },
  { id: 'academic_calendar', label: '学年暦', emoji: '📅' },
  { id: 'shuttle_transit', label: 'バス・交通', emoji: '🚌' },
  { id: 'course_uni', label: '授業・大学', emoji: '📢' },
  { id: 'campus_life', label: '図書館・生活', emoji: '📚' },
];

function resolveNoticeSpotEmoji(tag?: string | null, title?: string | null): string {
  const text = `${tag ?? ''} ${title ?? ''}`;
  if (text.includes('学食') || text.includes('食堂') || text.includes('メニュー')) return '🍽️';
  if (text.includes('シャトル') || text.includes('連絡バス') || text.includes('学内バス') || text.includes('バス')) return '🚌';
  if (text.includes('学年暦') || text.includes('学事予定')) return '📅';
  if (text.includes('図書館') || text.includes('開館')) return '📚';
  if (text.includes('交通')) return '🚃';
  if (text.includes('休講') || text.includes('補講')) return '📢';
  if (text.includes('履修') || text.includes('試験') || text.includes('課題')) return '📝';
  return '🏫';
}

function isUrgentNoticeTag(notice: NoticeItem): boolean {
  const text = `${notice.tag ?? ''} ${notice.title ?? ''}`;
  if (text.includes('履修中') || text.includes('登録中の時間割')) {
    return false;
  }
  return Boolean(
    notice.important ||
      text.includes('交通') ||
      text.includes('休講') ||
      text.includes('出席注意') ||
      text.includes('運休')
  );
}

function matchesHomeNoticeFilterTab(notice: NoticeItem, tab: HomeNoticeFilterTab): boolean {
  if (tab === 'all') return true;
  const kind = notice.noticeKind;
  const text = `${notice.tag ?? ''} ${notice.title ?? ''}`;
  if (tab === 'cafeteria') return kind === 'cafeteria' || /学食|食堂/.test(text);
  if (tab === 'academic_calendar') return kind === 'academic_calendar' || /学年暦|学事予定/.test(text);
  if (tab === 'shuttle_transit') {
    return kind === 'shuttle' || kind === 'transit' || notice.category === 'transit' || /シャトル|バス|交通/.test(text);
  }
  if (tab === 'campus_life') return kind === 'campus_life' || /図書館|開館|学生生活|学内案内/.test(text);
  return (
    kind === 'course' ||
    kind === 'university' ||
    notice.category === 'course' ||
    (notice.category === 'university' && !/学食|食堂|学年暦|学事予定|シャトル|バス|図書館|開館|学生生活|学内案内/.test(text))
  );
}

function getHomeNoticeDisplayRank(n: NoticeItem): number {
  const t = `${n.tag ?? ''} ${n.title ?? ''}`;
  if (t.includes('交通フォロー')) return 0;
  if (n.category === 'transit' || t.includes('交通')) return 1;
  if (n.important) return 2;
  if (t.includes('履修') || t.includes('休講')) return 3;
  if (n.noticeKind === 'cafeteria' || t.includes('学食')) return 4;
  if (n.noticeKind === 'shuttle' || t.includes('バス')) return 5;
  if (n.noticeKind === 'academic_calendar' || t.includes('学年暦') || t.includes('試験') || t.includes('課題')) return 6;
  return 7;
}

export interface HomeBoardChapterProps {
  uni: UniversityName;
  userId?: string | null;
  nickname: string;
  faculty?: string;
  isMasterUser?: boolean;
  doodleIdx: number;
  customPhotoUrl: string | null;
  exp: number;
  peerDriftPts?: number;
  accountRoleMode?: AccountRoleMode;
  boardDirectory: BoardDirectoryItem[];
  myCourses?: TimetableCourse[];
  notices: NoticeItem[];
  posts: PostItem[];
  isLoadingFeed?: boolean;
  blockedAuthors?: string[];
  showDelayedTip?: boolean;
  onDismissTip?: () => void;
  onOpenRank: () => void;
  onOpenMyPage: () => void;
  onSearchOpenChange?: (open: boolean) => void;
  isActive?: boolean;
  onSelectBoardFromDrawer: (name: string) => void;
  onToggleBoardFav: (id: string) => void;
  onCreateMiniBoard: (name: string, meta?: MiniBoardMetaRecord) => void;
  onSubmitMiniBoardRequest?: (app: MiniBoardApplicationRecord) => void;
  onRenameMiniBoard?: (oldName: string, newName: string) => void;
  externalOpenMiniSlug?: string | null;
  onClearExternalOpenMiniSlug?: () => void;
  onTogglePostLike: (id: string) => void;
  onCycleFleaStatus?: (postId: string) => void;
  onMessageFleaSeller?: (post: PostItem) => Promise<boolean> | boolean | void;
  onReportPost: (id: string) => void;
  onBlockAuthor?: (
    authorLabel: string,
    meta?: { postId?: string; authorId?: string | null; isAnon?: boolean }
  ) => void;
  blockedPostIds?: string[];
  onUnblockAuthor?: (authorKey: string) => Promise<boolean | void> | boolean | void;
  onDeletePost?: (postId: string) => void;
  onDeleteComment?: (postId: string, commentId: string) => void;
  onVoteComment?: (postId: string, commentId: string, dir: 'up' | 'down') => void;
  onOpenPostView?: (postId: string) => void;
  onAddComment: (postId: string, text: string, replyToLabel?: string) => void;
  onCreatePost: (
    board: string,
    anon: boolean,
    title: string,
    body: string,
    fleaSpot?: string,
    media?: {
      images?: BoardPostImage[];
      embedUrl?: string | null;
      courseTag?: string;
      fleaPrice?: number | null;
    },
    fleaSpotCoords?: { lat: number; lng: number } | null
  ) => Promise<boolean>;
  onHidePost: (id: string) => void;
  onRestoreHiddenPosts: () => void;
  onOpenCourseSearch?: (query?: string) => void;
  courseCatalog?: CourseCatalogItem[];
  onOpenCourseDetailFromSearch?: (course: CourseCatalogItem) => void;
  onOpenProfessorFromSearch?: (professorName: string) => void;
  onOpenLegalReport?: (target: string) => void;
  unreadNotificationsCount?: number;
  onOpenNotifications?: () => void;
  externalOpenPostId?: string | null;
  onClearExternalOpenPostId?: () => void;
  externalOpenNoticeTarget?: (HomeNoticeDeepLinkTarget & { token: string }) | null;
  onClearExternalOpenNoticeTarget?: () => void;
  onApplyNoticeCourseStatus?: (notice: NoticeItem) => void;
  assignedCampus?: string;
  mapCenter?: [number, number];
  favoriteStations?: string[];
  favoriteLines?: string[];
  onToggleFavoriteStation?: (station: string) => void;
  onToggleFavoriteLine?: (line: string) => void;
  onAddCustomTransitFavorite?: (kind: 'station' | 'line', value: string) => void;
  onRefreshTransit?: () => Promise<void> | void;
  cafeteriaPrefs?: CafeteriaUserPrefs;
  onChangeCafeteriaPrefs?: (next: CafeteriaUserPrefs) => void;
  onRefresh?: () => Promise<void> | void;
  onToast: (msg: string) => void;
  isGuest?: boolean;
  verificationTier?: VerificationTier;
  provisionalStatus?: ProvisionalStatus;
  provisionalReadOnly?: boolean;
  onOpenAcJpUpgrade?: (reason?: string) => void;
  onRequireAuthGate?: (reasonText: string, title?: string) => void;
  onMergeGuestPostDetail?: (post: PostItem) => void;
  resetSignal?: number;
}

const COMMENTS_PER_PAGE = 30;

function HomeBoardChapterInner(props: HomeBoardChapterProps) {
  const liveNowMs = useChatClockTick(5_000, props.isActive !== false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchCloseCooldownUntilRef = useRef(0);
  const closeHomeSearch = useCallback(() => {
    searchCloseCooldownUntilRef.current = Date.now() + 450;
    setSearchOpen(false);
  }, []);
  const [miniBoardInitialName, setMiniBoardInitialName] = useState('');
  const [showScrollTop, setShowScrollTop] = useState(false);
  const showScrollTopRef = useRef(false);

  const { onSearchOpenChange } = props;
  useEffect(() => {
    onSearchOpenChange?.(searchOpen);
    return () => onSearchOpenChange?.(false);
  }, [searchOpen, onSearchOpenChange]);

  useEffect(() => {
    if (!props.isActive) {
      setSearchQuery('');
      setSearchOpen(false);
    }
  }, [props.isActive]);

  const onHomeRefreshRef = useRef(props.onRefresh);
  onHomeRefreshRef.current = props.onRefresh;

  const {
    drawerTab,
    setDrawerTab,
    drawerOpen,
    setDrawerOpen,
    recentBoardMenuName,
    setRecentBoardMenuName,
    cardActionMenuId,
    setCardActionMenuId,
    fleaDmOpeningId,
    setFleaDmOpeningId,
    blockedManagerOpen,
    setBlockedManagerOpen,
    pendingConfirm,
    setPendingConfirm,
    hotCategory,
    setHotCategory,
    hotPage,
    setHotPage,
    activeCourseTagFilter,
    setActiveCourseTagFilter,
    activeBoardRoom,
    setActiveBoardRoom,
    boardSearch,
    setBoardSearch,
    boardSort,
    setBoardSort,
    showMiniModal,
    setShowMiniModal,
    showMiniManager,
    setShowMiniManager,
    miniApps,
    setMiniApps,
    miniMetaMap,
    setMiniMetaMap,
    miniActorId,
    activeNotice,
    setActiveNotice,
    allNoticesOpen,
    setAllNoticesOpen,
    noticeFilterTab,
    setNoticeFilterTab,
    noticeFilterDrag,
    showCompose,
    setShowCompose,
    composeBoard,
    setComposeBoard,
    composeAnon,
    setComposeAnon,
    composeCourseTag,
    setComposeCourseTag,
    composeFleaSpot,
    setComposeFleaSpot,
    composeFleaCoords,
    setComposeFleaCoords,
    composeFleaPriceInput,
    setComposeFleaPriceInput,
    fleaPickerOpen,
    setFleaPickerOpen,
    viewingFleaSpot,
    setViewingFleaSpot,
    fleaPresetDrag,
    defaultMapCenter,
    composeTitle,
    setComposeTitle,
    composeBody,
    setComposeBody,
    composeHdMode,
    setComposeHdMode,
    myCourseTagOptions,
    composeEmbedUrl,
    setComposeEmbedUrl,
    setComposeBodyIncludeTrailing,
    setCommittedDedicatedUrl,
    bodyPastePendingRef,
    dedicatedPastePendingRef,
    autoSyncedBodyUrlRef,
    suppressedBodyUrlRef,
    composeMediaNotice,
    setComposeMediaNotice,
    primaryBodyUrl,
    composePreviewUrls,
    composeSubmitting,
    composeImages,
    composeImageInputRef,
    composeCameraInputRef,
    composeEmbedInputRef,
    boardInlineComposerRef,
    fleaInlineComposerRef,
    pendingInlineInsertTargetRef,
    imagePreviewTask,
    closeImagePreview,
    confirmImagePreview,
    composeLinkOpen,
    setComposeLinkOpen,
    lightboxState,
    setLightboxState,
    effectiveMaxBoardImages,
    runSingleBoardImageUpload,
    handleSelectComposeImages,
    handleSelectComposeImageFiles,
    handleToggleComposeImageQuality,
    handleRetryAllFailedImages,
    handleRemoveComposeImage, handleReeditComposeImage,
    savedDrafts, activeDraftId, handleSaveNamedDraft, handleLoadNamedDraft, handleDeleteNamedDraft,
    closeComposeWithCleanup,
    handlePublishComposePost,
    detailPostId,
    setDetailPostId,
    commentInput,
    setCommentInput,
    commentInputRef,
    replyToLabel,
    setReplyToLabel,
    myCommentsOnly,
    setMyCommentsOnly,
    commentPage,
    setCommentPage,
    customTransitInput,
    setCustomTransitInput,
    pendingTransitAdd,
    setPendingTransitAdd,
    transitRefreshing,
    setTransitRefreshing,
    enrichedNoticeMap,
    noticeDetailLoadingUrl,
    noticeSheet,
    allNoticesSheet,
    postSheet,
    blockedManagerSheet,
  } = useHomeBoardChapterOverlayState(props, setSearchOpen);

  const homeRootRef = useRef<HTMLDivElement | null>(null);
  const homeScrollRef = useRef<HTMLDivElement | null>(null);
  const boardRoomScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!props.resetSignal) return;
    setActiveBoardRoom(null);
    setSearchQuery('');
    setSearchOpen(false);
    setHotCategory('話題');
    setHotPage(1);
    setActiveCourseTagFilter(null);
    homeScrollRef.current?.scrollTo({ top: 0 });
    void onHomeRefreshRef.current?.();
  }, [props.resetSignal, setActiveBoardRoom, setActiveCourseTagFilter, setHotCategory, setHotPage]);

  const runBoardRefresh = async () => {
    const started = Date.now();
    try {
      await props.onRefresh?.();
    } finally {
      const elapsed = Date.now() - started;
      if (elapsed < 320) {
        await new Promise((r) => setTimeout(r, 320 - elapsed));
      }
    }
  };

  const homePull = usePullToRefresh({
    getScrollTop: () => homeScrollRef.current?.scrollTop ?? 0,
    disabled: Boolean(activeBoardRoom || allNoticesOpen || activeNotice || showCompose || detailPostId || searchOpen),
    onRefresh: async () => {
      noticeScrollRef.current?.scrollTo({ left: 0, behavior: 'smooth' });
      await runBoardRefresh();
    },
  });
  const homePullContainerRef = homePull.containerRef;
  const setHomeRootRef = useCallback(
    (el: HTMLDivElement | null) => {
      homeRootRef.current = el;
      homePullContainerRef(el);
    },
    [homePullContainerRef]
  );

  const roomPull = usePullToRefresh({
    getScrollTop: () => boardRoomScrollRef.current?.scrollTop ?? 0,
    onRefresh: runBoardRefresh,
  });
  const showHomeFeedSkeleton = useDelayedLoading(Boolean(props.isLoadingFeed || homePull.refreshing));
  const showRoomFeedSkeleton = useDelayedLoading(Boolean(props.isLoadingFeed || roomPull.refreshing));

  const hotSectionTopRef = useRef<HTMLDivElement | null>(null);
  const boardChipScrollRef = useRef<HTMLDivElement | null>(null);
  const noticeScrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    noticeScrollRef.current?.scrollTo({ left: 0, behavior: 'auto' });
  }, [props.notices.length, props.uni]);
  const hStripDrag = useRef<{
    el: HTMLDivElement | null;
    startX: number;
    startScroll: number;
    pointerId: number | null;
    moved: boolean;
  }>({ el: null, startX: 0, startScroll: 0, pointerId: null, moved: false });
  const hStripDidDragRef = useRef(false);

  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const longPressFiredRef = useRef(false);

  const recentBoardHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recentBoardHoldOriginRef = useRef<{ x: number; y: number } | null>(null);
  const recentBoardLongPressedRef = useRef(false);

  useEffect(() => {
    return () => {
      if (recentBoardHoldTimerRef.current) {
        clearTimeout(recentBoardHoldTimerRef.current);
        recentBoardHoldTimerRef.current = null;
      }
    };
  }, []);

  const startHScrollDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    hStripDidDragRef.current = false;
    if (e.pointerType === 'touch' || e.button !== 0) return;
    hStripDrag.current = {
      el: e.currentTarget,
      startX: e.clientX,
      startScroll: e.currentTarget.scrollLeft,
      pointerId: e.pointerId,
      moved: false,
    };
  };

  const moveHScrollDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = hStripDrag.current;
    if (!st.el || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startX;
    const maxScroll = Math.max(0, st.el.scrollWidth - st.el.clientWidth);
    if (
      !st.moved &&
      dx < -6 &&
      st.el.getAttribute('data-no-chapter-swipe') !== 'strict' &&
      st.startScroll >= maxScroll - 6
    ) {
      hStripDrag.current = { el: null, startX: 0, startScroll: 0, pointerId: null, moved: false };
      return;
    }
    if (Math.abs(dx) > 6) {
      st.moved = true;
      hStripDidDragRef.current = true;
    }
    if (st.moved) {
      st.el.scrollLeft = st.startScroll - dx;
    }
  };

  const endHScrollDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = hStripDrag.current;
    if (st.pointerId !== e.pointerId) return;
    const wasMoved = st.moved;
    hStripDrag.current = { el: null, startX: 0, startScroll: 0, pointerId: null, moved: false };
    if (wasMoved) {
      setTimeout(() => {
        hStripDidDragRef.current = false;
      }, 80);
    } else {
      hStripDidDragRef.current = false;
    }
  };

  const goToHotPage = (nextPage: number) => {
    setHotPage(nextPage);
    requestAnimationFrame(() => {
      hotSectionTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const blockedSet = useMemo(
    () => new Set((props.blockedAuthors ?? []).filter((b) => b && b !== '匿名')),
    [props.blockedAuthors]
  );
  const blockedPostIdSet = useMemo(
    () => new Set((props.blockedPostIds ?? []).filter(Boolean)),
    [props.blockedPostIds]
  );
  const isPostAuthorBlocked = useCallback(
    (p: PostItem) => {
      if (isOfficialProtectedPost(p)) return false;
      return (
        blockedPostIdSet.has(p.id) ||
        blockedSet.has(p.author) ||
        Boolean(p.authorId && blockedSet.has(p.authorId))
      );
    },
    [blockedPostIdSet, blockedSet]
  );

  const feedData = useHomeBoardFeedData({
    props, blockedSet, blockedPostIdSet, isPostAuthorBlocked,
    miniMetaMap, miniActorId, activeCourseTagFilter, hotCategory, hotPage,
    boardSearch, activeBoardRoom, boardSort, boardRoomScrollRef, detailPostId,
  });
  const {
    recentStorageKey, pinnedRecentStorageKey, recentBoardNames, setRecentBoardNames,
    recentBoardNamesRef, pinnedRecentBoards, setPinnedRecentBoards, pinnedRecentBoardsRef,
    allStarterGuidePosts, hideGuidePost, restoreHiddenGuidePosts,
    rankBadge, searchableBoards, searchablePosts, pinnedRecentSet, topRecentBoardItems,
    officialDirectoryItems, favoriteDirectoryItems, hotTotalPages, clampedHotPage, pagedHotPosts,
    bq, roomPosts, hasMoreRoomPosts, roomPostsSentinelRef, roomPostsWrapperRef,
    renderedRoomPosts, roomPostsStartIdx, roomPostsTopSpacerPx, roomPostsBottomSpacerPx,
    measureRoomPostRowRef, activeBoardMeta, hiddenCount, activePost,
  } = feedData;
  const {
    onHidePost,
    onRestoreHiddenPosts,
    isGuest,
    provisionalReadOnly,
    onRequireAuthGate,
    onOpenAcJpUpgrade,
  } = props;
  const handleHideAnyPost = useCallback(
    (postId: string) => {
      if (isOfficialGuidePostId(postId)) {
        hideGuidePost(postId);
        return;
      }
      onHidePost(postId);
    },
    [hideGuidePost, onHidePost]
  );
  const handleRestoreAllHiddenPosts = useCallback(() => {
    restoreHiddenGuidePosts();
    onRestoreHiddenPosts();
  }, [restoreHiddenGuidePosts, onRestoreHiddenPosts]);
  const openGuideComposeBoard = useCallback(
    (targetBoard: string) => {
      if (isGuest) {
        onRequireAuthGate?.(
          '掲示板への投稿には在学生認証（.ac.jp）が必要です。',
          '在学生認証が必要です'
        );
        return;
      }
      if (provisionalReadOnly) {
        onOpenAcJpUpgrade?.(
          '仮登録の期限が過ぎたため閲覧専用となっています。大学メール（.ac.jp）を連携して本認証を完了してください。'
        );
        return;
      }
      setComposeBoard(targetBoard || '新入生板');
      setShowCompose(true);
    },
    [isGuest, provisionalReadOnly, onRequireAuthGate, onOpenAcJpUpgrade, setComposeBoard, setShowCompose]
  );
  const requireAuthForGuest = (reasonText: string, title?: string): boolean => {
    if (!props.isGuest) return false;
    props.onRequireAuthGate?.(reasonText, title);
    return true;
  };

  const openPostWithGuestMetering = async (p: PostItem) => {
    if (props.isGuest && !isGuestReadableBoardName(p.board)) {
      requireAuthForGuest(
        `「${p.board}」の閲覧には、在学生認証が必要です。`,
        '在学生認証が必要です'
      );
      return;
    }
    setReplyToLabel(null);
    setMyCommentsOnly(false);

    if (!props.isGuest) {
      if (!isOfficialGuidePostId(p.id)) {
        props.onOpenPostView?.(p.id);
      }
      setDetailPostId(p.id);
      return;
    }

    // Open immediately so QA demo posts (non-UUID / guestPreviewOnly undefined),
    // local posts, and guest board posts (whose body/media are already loaded) never stall or fail to open.
    setDetailPostId(p.id);

    const isUuidPost = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.id);
    if (p.guestPreviewOnly !== true || !isUuidPost) {
      return;
    }

    const uniId = normalizeUniversityCatalogId(props.uni);
    const res = await fetchGuestPostDetail(p.id, uniId);
    if (!res.ok) {
      return;
    }

    props.onMergeGuestPostDetail?.(res.post);
  };

  const openBoardRoom = (boardName: string) => {
    const dirMeta = props.boardDirectory.find((b) => b.name === boardName);
    if (props.isGuest && (dirMeta?.minor || !isGuestReadableBoardName(boardName))) {
      props.onRequireAuthGate?.(
        `「${boardName}」の閲覧には、在学生認証が必要です。`,
        '在学生認証が必要です'
      );
      return;
    }
    const nextRecent = recordRecentBoardVisit(recentBoardNamesRef.current, boardName, 10);
    recentBoardNamesRef.current = nextRecent;
    writeCachedJson(recentStorageKey, nextRecent);
    setRecentBoardNames(nextRecent);
    props.onSelectBoardFromDrawer(boardName);
    setBoardSearch('');
    setBoardSort('latest');
    setActiveBoardRoom(boardName);
  };

  const handleTogglePinRecentBoard = (boardName: string) => {
    const { nextPinned, nextRecent, pinnedNow } = togglePinnedRecentBoard(
      pinnedRecentBoardsRef.current,
      recentBoardNamesRef.current,
      boardName
    );
    pinnedRecentBoardsRef.current = nextPinned;
    setPinnedRecentBoards(nextPinned);
    writeCachedJson(pinnedRecentStorageKey, nextPinned);
    if (nextRecent !== recentBoardNamesRef.current) {
      recentBoardNamesRef.current = nextRecent;
      setRecentBoardNames(nextRecent);
      writeCachedJson(recentStorageKey, nextRecent);
    }
    setRecentBoardMenuName(null);
  };

  const handleDeleteRecentBoard = (boardName: string) => {
    const { nextRecent, nextPinned } = removeRecentBoardEntry(
      recentBoardNamesRef.current,
      pinnedRecentBoardsRef.current,
      boardName
    );
    recentBoardNamesRef.current = nextRecent;
    pinnedRecentBoardsRef.current = nextPinned;
    setRecentBoardNames(nextRecent);
    setPinnedRecentBoards(nextPinned);
    writeCachedJson(recentStorageKey, nextRecent);
    writeCachedJson(pinnedRecentStorageKey, nextPinned);
    setRecentBoardMenuName(null);
  };

  const clearRecentHoldTimer = () => {
    if (recentBoardHoldTimerRef.current) {
      clearTimeout(recentBoardHoldTimerRef.current);
      recentBoardHoldTimerRef.current = null;
    }
    recentBoardHoldOriginRef.current = null;
  };

  const getRecentPinHandlers = (boardName: string, enabled: boolean) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (!enabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const t = e.target as HTMLElement;
      if (t.closest('button[aria-label="お気に入り切替"]')) return;
      recentBoardLongPressedRef.current = false;
      clearRecentHoldTimer();
      recentBoardHoldOriginRef.current = { x: e.clientX, y: e.clientY };
      recentBoardHoldTimerRef.current = setTimeout(() => {
        recentBoardLongPressedRef.current = true;
        recentBoardHoldTimerRef.current = null;
        void triggerLightHaptic();
        setRecentBoardMenuName(boardName);
      }, 450);
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const origin = recentBoardHoldOriginRef.current;
      if (!origin || !recentBoardHoldTimerRef.current) return;
      if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 10) {
        clearRecentHoldTimer();
      }
    },
    onPointerUp: clearRecentHoldTimer,
    onPointerLeave: clearRecentHoldTimer,
    onPointerCancel: clearRecentHoldTimer,
    onContextMenu: (e: React.MouseEvent<HTMLElement>) => {
      if (!enabled) return;
      e.preventDefault();
      clearRecentHoldTimer();
      setRecentBoardMenuName(boardName);
    },
  });

  const openCreateMiniBoardModal = () => {
    if (
      requireAuthForGuest(
        'ミニ板の開設・利用には、在学生認証が必要です。',
        'ミニ板開設は在学生限定です'
      )
    ) {
      return;
    }
    setMiniBoardInitialName('');
    setShowMiniModal(true);
  };

  const topRowHasRishuChip =
    topRecentBoardItems.length === 0 || topRecentBoardItems.some((b) => b.name === '履修・過去問');

  const renderBoardDirectoryCell = (b: BoardDirectoryItem, allowPinHold: boolean) => {
    const isPinnedRecent = allowPinHold && pinnedRecentSet.has(b.name);
    const pinHandlers = getRecentPinHandlers(b.name, allowPinHold);
    return (
      <div
        key={b.id}
        data-tutorial-target={!topRowHasRishuChip && b.name === '履修・過去問' ? 'tutorial-board-chip' : undefined}
        {...pinHandlers}
        onClick={() => {
          if (recentBoardLongPressedRef.current) {
            recentBoardLongPressedRef.current = false;
            return;
          }
          openBoardRoom(b.name);
        }}
        className={`px-3.5 py-2.5 flex items-center justify-between gap-1.5 cursor-pointer select-none transition-colors ${
          isPinnedRecent
            ? 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)]'
            : 'bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-subtle)]'
        }`}
      >
        <div className="min-w-0 flex items-center gap-1.5">
          {isPinnedRecent && (
            <span className="text-[var(--kn-text-primary)] shrink-0 inline-flex" title="固定表示中">
              <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 17v5" />
                <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
              </svg>
            </span>
          )}
          <span className={`text-[12px] truncate ${isPinnedRecent ? 'font-bold text-[var(--kn-text-primary)]' : 'font-medium text-[var(--kn-text-primary)]'}`}>
            {b.name}
          </span>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (
              requireAuthForGuest(
                'お気に入り掲示板の同期と管理には、在学生認証が必要です。',
                'お気に入り設定は在学生認証が必要です'
              )
            ) {
              return;
            }
            props.onToggleBoardFav(b.id);
          }}
          aria-label="お気に入り切替"
          className={`text-[14px] leading-none shrink-0 smooth-tap ${
            b.fav ? 'text-[#FE9800]' : 'text-[var(--kn-text-muted)]'
          }`}
        >
          ★
        </button>
      </div>
    );
  };

  const renderPostCard = (p: PostItem, idx: number, isHotFeed: boolean) =>
    renderHomeBoardPostCard(p, idx, isHotFeed, {
      canCycleFleaStatus: Boolean(p.isMine && FIRST_RELEASE_FEATURE_FLAGS.enableFleaMarket),
      bodyPreviewText: formatInlineBodyPreviewText(p.body),
      activeCourseTagFilter,
      cardActionMenuId,
      liveNowMs,
      longPressFiredRef,
      longPressOriginRef,
      longPressTimerRef,
      miniActorId,
      miniMetaMap,
      openBoardRoom,
      openPostWithGuestMetering,
      props,
      requireAuthForGuest,
      setActiveCourseTagFilter,
      setCardActionMenuId,
      setHotPage,
      setMyCommentsOnly,
      setReplyToLabel,
      setViewingFleaSpot,
    });

  return (
    <HomeBoardChapterView
      rootRef={setHomeRootRef}
      homePull={homePull}
      mainViewProps={{
        props,
        searchQuery,
        setSearchQuery,
        searchOpen,
        setSearchOpen,
        searchCloseCooldownUntilRef,
        closeHomeSearch,
        searchableBoards,
        searchablePosts,
        rankBadge,
        liveNowMs,
        openBoardRoom,
        openPostWithGuestMetering,
        requireAuthForGuest,
        setMiniBoardInitialName,
        setShowMiniModal,
        homeScrollRef,
        boardChipScrollRef,
        hStripDidDragRef,
        startHScrollDrag,
        moveHScrollDrag,
        endHScrollDrag,
        topRecentBoardItems,
        pinnedRecentSet,
        recentBoardLongPressedRef,
        getRecentPinHandlers,
        setHotCategory,
        goToHotPage,
        setHotPage,
        feedProps: {
          props: {
            ...props,
            onRestoreHiddenPosts: handleRestoreAllHiddenPosts,
          },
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
          homeRefreshing: homePull.refreshing,
          showHomeFeedSkeleton,
          renderPostCard,
          hotTotalPages,
          clampedHotPage,
          hiddenCount,
          getHomeNoticeDisplayRank,
          resolveNoticeSpotEmoji,
        },
      }}
      overlayValues={{
        COMMENTS_PER_PAGE,
        HOME_NOTICE_FILTER_TABS,
        activeBoardMeta,
        activeBoardRoom,
        activeCourseTagFilter,
        activeNotice,
        activePost,
        allNoticesOpen,
        setAllNoticesOpen,
        allNoticesSheet,
        allStarterGuidePosts,
        autoSyncedBodyUrlRef,
        blockedManagerOpen,
        blockedManagerSheet,
        blockedSet,
        boardInlineComposerRef,
        boardRoomScrollRef,
        boardSearch,
        boardSort,
        bodyPastePendingRef,
        bq,
        cardActionMenuId,
        closeComposeWithCleanup,
        closeImagePreview,
        commentInput,
        commentInputRef,
        commentPage,
        composeAnon,
        composeBoard,
        composeBody,
        composeCameraInputRef,
        composeCourseTag,
        composeEmbedInputRef,
        composeEmbedUrl,
        composeFleaCoords,
        composeFleaPriceInput,
        composeFleaSpot,
        composeHdMode,
        composeImageInputRef,
        composeImages,
        composeLinkOpen,
        composeMediaNotice,
        composePreviewUrls,
        composeSubmitting,
        composeTitle,
        confirmImagePreview,
        customTransitInput,
        dedicatedPastePendingRef,
        defaultMapCenter,
        detailPostId,
        effectiveMaxBoardImages,
        enrichedNoticeMap,
        fleaDmOpeningId,
        fleaInlineComposerRef,
        fleaPickerOpen,
        fleaPresetDrag,
        getHomeNoticeDisplayRank,
        handleDeleteRecentBoard,
        handleHideAnyPost,
        handlePublishComposePost,
        handleRemoveComposeImage, handleReeditComposeImage,
        savedDrafts, activeDraftId, handleSaveNamedDraft, handleLoadNamedDraft, handleDeleteNamedDraft,
        handleSelectComposeImages,
        handleSelectComposeImageFiles,
        handleToggleComposeImageQuality,
        handleRetryAllFailedImages,
        handleTogglePinRecentBoard,
        hasMoreRoomPosts,
        imagePreviewTask,
        isUrgentNoticeTag,
        lightboxState,
        liveNowMs,
        longPressFiredRef,
        matchesHomeNoticeFilterTab,
        measureRoomPostRowRef,
        miniActorId,
        miniApps,
        miniBoardInitialName,
        miniMetaMap,
        myCommentsOnly,
        myCourseTagOptions,
        noticeDetailLoadingUrl,
        noticeFilterDrag,
        noticeFilterTab,
        noticeSheet,
        openBoardRoom,
        openGuideComposeBoard,
        pendingConfirm,
        pendingInlineInsertTargetRef,
        pendingTransitAdd,
        pinnedRecentSet,
        postSheet,
        primaryBodyUrl,
        props,
        rankBadge,
        recentBoardLongPressedRef,
        recentBoardMenuName,
        recentBoardNames,
        renderPostCard,
        renderedRoomPosts,
        replyToLabel,
        requireAuthForGuest,
        resolveNoticeSpotEmoji,
        roomPosts,
        roomPostsBottomSpacerPx,
        roomPostsSentinelRef,
        roomPostsStartIdx,
        roomPostsTopSpacerPx,
        roomPostsWrapperRef,
        roomPull,
        runSingleBoardImageUpload,
        setActiveBoardRoom,
        setActiveCourseTagFilter,
        setActiveNotice,
        setBoardSearch,
        setBoardSort,
        setCardActionMenuId,
        setCommentInput,
        setCommentPage,
        setCommittedDedicatedUrl,
        setComposeAnon,
        setComposeBoard,
        setComposeBody,
        setComposeBodyIncludeTrailing,
        setComposeCourseTag,
        setComposeEmbedUrl,
        setComposeFleaCoords,
        setComposeFleaPriceInput,
        setComposeFleaSpot,
        setComposeHdMode,
        setComposeLinkOpen,
        setComposeMediaNotice,
        setComposeTitle,
        setCustomTransitInput,
        setDetailPostId,
        setFleaDmOpeningId,
        setFleaPickerOpen,
        setHotPage,
        setLightboxState,
        setMiniApps,
        setMiniMetaMap,
        setMyCommentsOnly,
        setNoticeFilterTab,
        setPendingConfirm,
        setPendingTransitAdd,
        setRecentBoardMenuName,
        setReplyToLabel,
        setShowCompose,
        setShowMiniManager,
        setShowMiniModal,
        setShowScrollTop,
        setTransitRefreshing,
        setViewingFleaSpot,
        showCompose,
        showMiniManager,
        showMiniModal,
        showRoomFeedSkeleton,
        showScrollTop,
        showScrollTopRef,
        suppressedBodyUrlRef,
        transitRefreshing,
        viewingFleaSpot,
      }}
    />
  );
}

export const HomeBoardChapter = memoWithStableCallbacks(HomeBoardChapterInner);
