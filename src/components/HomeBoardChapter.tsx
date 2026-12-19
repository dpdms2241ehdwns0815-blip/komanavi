'use client';

import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { TossActionPopup } from '@/components/TossActionPopup';
import { CafeteriaNoticeInteractivePanel } from '@/components/CafeteriaNoticeInteractivePanel';
import { ShuttleTimetablePanel } from '@/components/ShuttleTimetablePanel';
import type { HomeNoticeDeepLinkTarget } from '@/lib/pushNavigation';
import {
  DEFAULT_CAFETERIA_USER_PREFS,
  normalizeCafeteriaNoticePayload,
  type CafeteriaUserPrefs,
} from '@/lib/cafeteriaPayload';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import {
  evaluateBoardHotPost,
  formatRankTopBadge,
  selectPopularComments,
} from '@/data/constants';
import { normalizeUniversityCatalogId } from '@/data/universities';
import {
  fetchGuestPostDetail,
  isGuestReadableBoardName,
  isGuestWritableBoardName,
} from '@/lib/guestBoardService';
import { useChatClockTick } from '@/lib/useChatFloatingDate';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { useProgressiveList, useVirtualListWindow } from '@/hooks/useProgressiveList';
import { readCachedJson, writeCachedJson } from '@/lib/localJsonCache';
import {
  DEFAULT_RECENT_FALLBACK_BOARDS,
  HIDDEN_OFFICIAL_DIRECTORY_BOARDS,
  recordRecentBoardVisit,
  removeRecentBoardEntry,
  resolveFavoriteBoardItems,
  resolveOfficialBoardDirectoryItems,
  resolveRecentBoardItems,
  togglePinnedRecentBoard,
} from '@/lib/recentBoardPrefs';
import { memoWithStableCallbacks } from '@/hooks/useStableCallback';
import { triggerLightHaptic } from '@/lib/native';
import { PullToRefreshIndicator, usePullToRefresh } from '@/lib/usePullToRefresh';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { MiniBoardApplyModal, MiniBoardManagerModal } from '@/components/MiniBoardModals';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { BoardOverlays } from '@/components/board/BoardOverlays';
import { InlineBodyComposer } from '@/components/InlineBodyComposer';
import { renderHomeBoardPostCard } from '@/components/HomeBoardPostCard';
import { InlineRichBody } from '@/components/InlineRichBody';
import { formatInlineBodyPreviewText } from '@/lib/inlineBodyImages';
import {
  TransitFavoriteConfirmModal,
  type PendingTransitFavoriteDraft,
} from '@/components/TransitFavoriteConfirmModal';
import {
  MINI_BOARD_SYNC_EVENT,
  canPostInMiniBoard,
  canReadMiniBoardPosts,
  canViewMiniBoardInSearch,
  loadMiniBoardApplications,
  loadMiniBoardMetaMap,
  saveMiniBoardApplications,
  saveMiniBoardMetaMap,
  type MiniBoardApplicationDraft,
  type MiniBoardApplicationRecord,
  type MiniBoardMetaRecord,
} from '@/lib/miniBoardSystem';
import { AppIcon } from '@/components/AppIcon';
import {
  BoardDetailImageGallery,
  BoardImageLightboxModal,
} from '@/components/BoardMediaComponents';
import { AppHeader } from '@/components/ui/AppHeader';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { UserAvatar } from '@/components/UserAvatar';
import type { AccountRoleMode, BoardDirectoryItem, BoardPostImage, NoticeItem, PostComment, PostItem, TimetableCourse, UniversityName } from '@/types/komanavi';
import { HeaderPill } from '@/components/ui/AppHeader';
import { HomeSearchOverlay } from '@/components/HomeSearchOverlay';
import { HomeBoardFeedSection } from '@/components/HomeBoardFeedSection';
import { useHomeBoardComposer } from '@/components/home/useHomeBoardComposer';
import { ProvisionalUpgradeBanner } from '@/components/AcJpUpgradeModal';
import { cleanSearchInput } from '@/lib/searchInput';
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
  if (n.important) return 0;
  const t = `${n.tag ?? ''} ${n.title ?? ''}`;
  if (t.includes('交通')) return 1;
  if (t.includes('履修') || t.includes('休講')) return 2;
  if (n.noticeKind === 'cafeteria' || t.includes('学食')) return 3;
  if (n.noticeKind === 'shuttle' || t.includes('バス')) return 4;
  if (n.noticeKind === 'academic_calendar' || t.includes('学年暦') || t.includes('試験') || t.includes('課題')) return 5;
  return 6;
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

const HOT_PAGE_SIZE = 4;
const COMMENTS_PER_PAGE = 30;

function HomeBoardChapterInner(props: HomeBoardChapterProps) {
  const liveNowMs = useChatClockTick();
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
  }, [props.resetSignal]);

  const boardDraftScope = `komanavi_board_draft_v2_${props.userId || 'local'}_${props.uni}`;
  const [drawerTab, setDrawerTab] = useState<'official' | 'favorite'>('official');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [recentBoardMenuName, setRecentBoardMenuName] = useState<string | null>(null);
  const [cardActionMenuId, setCardActionMenuId] = useState<string | null>(null);
  const [fleaDmOpeningId, setFleaDmOpeningId] = useState<string | null>(null);
  const [blockedManagerOpen, setBlockedManagerOpen] = useState(false);
  useOverlayLock(blockedManagerOpen, () => setBlockedManagerOpen(false));
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);

  useEffect(() => {
    if (!cardActionMenuId) return;
    if (!props.posts.some((item) => item.id === cardActionMenuId)) {
      setCardActionMenuId(null);
      return;
    }

    // Capture-phase click blocker so tapping ANY other post ONLY closes the open menu
    const handleOutsideClickCapture = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-card-action-menu]') || target?.closest('[data-card-action-trigger]')) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      setCardActionMenuId(null);
    };
    document.addEventListener('click', handleOutsideClickCapture, true);

    return () => {
      document.removeEventListener('click', handleOutsideClickCapture, true);
    };
  }, [cardActionMenuId, props.posts]);

  // FMKorea Poten-style HOT Board category ('話題' trending vs '最新' fresh poten) + pagination
  const [hotCategory, setHotCategory] = useState<'話題' | '最新'>('話題');
  const [hotPage, setHotPage] = useState(1);
  const [activeCourseTagFilter, setActiveCourseTagFilter] = useState<string | null>(null);

  // DC-Inside / Everytime-style dedicated Board Room state
  const [activeBoardRoom, setActiveBoardRoom] = useState<string | null>(null);
  const [boardSearch, setBoardSearch] = useState('');
  const [boardSort, setBoardSort] = useState<'latest' | 'popular'>('latest');

  useSystemBarOverride(
    Boolean(activeBoardRoom),
    { topColor: '#FFFFFF', bottomColor: '#F2F4F6' },
    { topColor: '#181C26', bottomColor: '#141720' }
  );

  const [showMiniModal, setShowMiniModal] = useState(false);
  const [showMiniManager, setShowMiniManager] = useState(false);
  const [miniApps, setMiniApps] = useState<MiniBoardApplicationRecord[]>(() =>
    loadMiniBoardApplications(props.uni)
  );
  const [miniMetaMap, setMiniMetaMap] = useState<Record<string, MiniBoardMetaRecord>>(() =>
    loadMiniBoardMetaMap(props.uni)
  );
  const miniActorId = (props.userId || props.nickname || 'local-student').trim() || 'local-student';

  useEffect(() => {
    setMiniApps(loadMiniBoardApplications(props.uni));
    setMiniMetaMap(loadMiniBoardMetaMap(props.uni));
    const onSync = () => {
      setMiniApps(loadMiniBoardApplications(props.uni));
      setMiniMetaMap(loadMiniBoardMetaMap(props.uni));
    };
    window.addEventListener(MINI_BOARD_SYNC_EVENT, onSync);
    window.addEventListener('storage', onSync);
    return () => {
      window.removeEventListener(MINI_BOARD_SYNC_EVENT, onSync);
      window.removeEventListener('storage', onSync);
    };
  }, [props.uni]);

  useEffect(() => {
    const slug = props.externalOpenMiniSlug?.trim().toLowerCase();
    if (!slug) return;
    const matchedApp = miniApps.find((a) => a.status === 'approved' && a.slug.toLowerCase() === slug);
    const matchedMeta = Object.values(miniMetaMap).find((m) => m.slug.toLowerCase() === slug);
    const matchedDir = props.boardDirectory.find((b) => b.slug?.toLowerCase() === slug);
    const targetName = matchedMeta?.name || matchedApp?.name || matchedDir?.name;
    if (targetName) {
      setActiveBoardRoom(targetName);
      setShowMiniManager(false);
      setBoardSearch('');
      setBoardSort('latest');
      props.onClearExternalOpenMiniSlug?.();
    } else if (miniApps.some((a) => a.status === 'pending' && a.slug.toLowerCase() === slug)) {
      props.onToast('このミニ板は現在準備中です');
      props.onClearExternalOpenMiniSlug?.();
    }
  }, [miniApps, miniMetaMap, props]);
  const [activeNotice, setActiveNotice] = useState<NoticeItem | null>(null);
  const [allNoticesOpen, setAllNoticesOpen] = useState(false);
  const [noticeFilterTab, setNoticeFilterTab] = useState<HomeNoticeFilterTab>('all');
  const noticeFilterDrag = useHorizontalDragScroll();
  const {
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
    composeBodyIncludeTrailing,
    setComposeBodyIncludeTrailing,
    committedDedicatedUrl,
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
    handleRemoveComposeImage,
    closeComposeWithCleanup,
    handlePublishComposePost,
  } = useHomeBoardComposer(props, boardDraftScope);
  const [detailPostId, setDetailPostId] = useState<string | null>(null);
  const { externalOpenPostId, onClearExternalOpenPostId, externalOpenNoticeTarget, onClearExternalOpenNoticeTarget } = props;

  useEffect(() => {
    const onPostIdResolved = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tempId?: string; realId?: string }>).detail;
      if (!detail?.tempId || !detail?.realId) return;
      setDetailPostId((cur) => (cur === detail.tempId ? detail.realId! : cur));
    };
    window.addEventListener('komanavi-post-id-resolved', onPostIdResolved);
    return () => window.removeEventListener('komanavi-post-id-resolved', onPostIdResolved);
  }, []);

  useEffect(() => {
    if (!externalOpenPostId) return;
    setActiveNotice(null);
    setShowCompose(false);
    setDetailPostId(externalOpenPostId);
    onClearExternalOpenPostId?.();
  }, [externalOpenPostId, onClearExternalOpenPostId, setShowCompose]);

  useEffect(() => {
    if (!externalOpenNoticeTarget) return;
    setShowCompose(false);
    setDetailPostId(null);
    setSearchOpen(false);
    const targetKind = externalOpenNoticeTarget.noticeKind;
    const targetLine = (externalOpenNoticeTarget.lineName ?? '').trim();
    const targetTitle = (externalOpenNoticeTarget.title ?? '').trim();
    const pool = props.notices;
    const matched =
      (targetLine
        ? pool.find(
            (n) =>
              (n.category === 'transit' || n.tag.includes('交通')) &&
              (n.title.includes(targetLine) || n.detail.includes(targetLine))
          )
        : undefined) ??
      (targetTitle
        ? pool.find((n) => n.title === targetTitle || n.title.includes(targetTitle) || targetTitle.includes(n.title))
        : undefined) ??
      (targetKind ? pool.find((n) => n.noticeKind === targetKind) : undefined) ??
      (targetKind === 'transit' ? pool.find((n) => n.category === 'transit') : undefined) ??
      (targetKind === 'shuttle'
        ? pool.find((n) => /シャトル|連絡バス|学内バス/.test(`${n.title} ${n.tag}`))
        : undefined) ??
      (targetKind === 'cafeteria'
        ? pool.find((n) => n.tag === '学食' || /学食|食堂/.test(n.title))
        : undefined) ??
      (targetKind === 'academic_calendar'
        ? pool.find((n) => /学年暦|学事予定/.test(`${n.tag} ${n.title}`))
        : undefined) ??
      (targetKind === 'campus_life'
        ? pool.find((n) => /図書館|開館|学生生活/.test(`${n.tag} ${n.title}`))
        : undefined) ??
      (externalOpenNoticeTarget.category
        ? pool.find((n) => n.category === externalOpenNoticeTarget.category)
        : undefined);

    if (matched) {
      setAllNoticesOpen(false);
      setActiveNotice(matched);
    } else if (targetTitle || targetKind === 'shuttle' || targetKind === 'cafeteria') {
      const synthesizedTag =
        targetKind === 'cafeteria'
          ? '学食'
          : targetKind === 'shuttle'
            ? 'シャトルバス'
            : targetKind === 'academic_calendar'
              ? '学年暦'
              : targetKind === 'campus_life'
                ? '学生生活'
                : targetKind === 'transit'
                  ? '重要 · 交通'
                  : '大学公式';
      setAllNoticesOpen(false);
      setActiveNotice({
        id: `push_notice_${Date.now()}`,
        important: targetKind === 'transit' || targetKind === 'shuttle',
        category: targetKind === 'transit' ? 'transit' : 'university',
        noticeKind: targetKind && targetKind !== 'transit' ? targetKind : undefined,
        tag: synthesizedTag,
        title: targetTitle || (targetKind === 'shuttle' ? 'シャトルバス運行情報・時刻表' : '大学お知らせ'),
        time: '通知',
        detail:
          (externalOpenNoticeTarget.body ?? '').trim() ||
          '最新のキャンパス案内・時刻情報をご確認ください。',
      });
    } else {
      setActiveNotice(null);
      setNoticeFilterTab(targetKind === 'transit' ? 'shuttle_transit' : 'all');
      setAllNoticesOpen(true);
    }
    onClearExternalOpenNoticeTarget?.();
  }, [externalOpenNoticeTarget, props.notices, onClearExternalOpenNoticeTarget, setShowCompose]);
  const [commentInput, setCommentInput] = useState('');
  const commentInputRef = useRef<HTMLInputElement | null>(null);
  const [replyToLabel, setReplyToLabel] = useState<string | null>(null);
  const [myCommentsOnly, setMyCommentsOnly] = useState(false);
  const [commentPage, setCommentPage] = useState(1);
  const [customTransitInput, setCustomTransitInput] = useState('');
  const [pendingTransitAdd, setPendingTransitAdd] = useState<PendingTransitFavoriteDraft | null>(null);
  const [transitRefreshing, setTransitRefreshing] = useState(false);
  const [enrichedNoticeMap, setEnrichedNoticeMap] = useState<Record<string, { title: string; detail: string }>>({});
  const [noticeDetailLoadingUrl, setNoticeDetailLoadingUrl] = useState<string | null>(null);

  useEffect(() => {
    const srcUrl = activeNotice?.sourceUrl?.trim() ?? '';
    if (
      !activeNotice ||
      !srcUrl ||
      activeNotice.category === 'transit' ||
      activeNotice.noticeKind === 'cafeteria' ||
      activeNotice.noticeKind === 'shuttle' ||
      activeNotice.noticeKind === 'academic_calendar' ||
      activeNotice.noticeKind === 'campus_life' ||
      activeNotice.tag === '学食'
    ) {
      return;
    }
    if (enrichedNoticeMap[srcUrl]) return;

    const cleanTitle = activeNotice.title.trim();
    const cleanDetail = (activeNotice.detail ?? '').trim();
    const isTruncatedTitle = /(?:…|\.{2,3})$/.test(cleanTitle);
    const needsBody =
      !cleanDetail ||
      cleanDetail === cleanTitle ||
      /(?:…|\.{2,3})$/.test(cleanDetail) ||
      cleanDetail.includes('公式サイトから自動取得した学事・大学ニュースです');

    if (!isTruncatedTitle && !needsBody) return;

    const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '');
    const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '').trim();
    if (!supabaseUrl) return;

    let cancelled = false;
    setNoticeDetailLoadingUrl(srcUrl);
    void fetch(
      `${supabaseUrl}/functions/v1/sync-cancel-notices?url=${encodeURIComponent(srcUrl)}&fallback=${encodeURIComponent(cleanTitle)}`,
      anonKey
        ? { headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` } }
        : undefined
    )
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as { ok?: boolean; title?: string; detail?: string };
      })
      .then((json) => {
        if (cancelled || !json?.ok || (!json.title && !json.detail)) return;
        setEnrichedNoticeMap((prev) => ({
          ...prev,
          [srcUrl]: {
            title: (json.title ?? '').trim() || cleanTitle,
            detail: (json.detail ?? '').trim() || cleanDetail || cleanTitle,
          },
        }));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) {
          setNoticeDetailLoadingUrl((cur) => (cur === srcUrl ? null : cur));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeNotice, enrichedNoticeMap]);

  useEffect(() => {
    setCommentPage(1);
  }, [detailPostId, myCommentsOnly]);

  const noticeSheet = useExpandableSheet({ onClose: () => setActiveNotice(null) });
  const allNoticesSheet = useExpandableSheet({ onClose: () => setAllNoticesOpen(false) });
  const composeSheet = useExpandableSheet({ onClose: closeComposeWithCleanup });
  const postSheet = useExpandableSheet({ onClose: () => setDetailPostId(null) });
  const blockedManagerSheet = useExpandableSheet({ onClose: () => setBlockedManagerOpen(false) });

  useOverlayLock(Boolean(activeBoardRoom), () => setActiveBoardRoom(null));
  useOverlayLock(allNoticesOpen, () => setAllNoticesOpen(false));
  useOverlayLock(Boolean(activeNotice), () => setActiveNotice(null));
  useOverlayLock(showCompose, closeComposeWithCleanup);
  useOverlayLock(Boolean(detailPostId), () => setDetailPostId(null));
  useOverlayLock(Boolean(cardActionMenuId), () => setCardActionMenuId(null));
  useOverlayLock(Boolean(recentBoardMenuName), () => setRecentBoardMenuName(null));

  useEffect(() => {
    const onRecover = (ev: Event) => {
      const stepId = (ev as CustomEvent<{ stepId?: string }>).detail?.stepId;
      if (stepId === '__tutorial_end__') {
        setActiveBoardRoom(null);
        setShowMiniModal(false);
        setAllNoticesOpen(false);
        setActiveNotice(null);
        setShowCompose(false);
        setDetailPostId(null);
        setCardActionMenuId(null);
        setRecentBoardMenuName(null);
        return;
      }
      if (stepId === 'home_board_sort') {
        setSearchOpen(false);
        setShowCompose(false);
        setDetailPostId(null);
        setAllNoticesOpen(false);
        setActiveNotice(null);
        setCardActionMenuId(null);
        setRecentBoardMenuName(null);
        setActiveBoardRoom('履修・過去問');
      }
    };
    window.addEventListener('komanavi-tutorial-recover', onRecover);
    return () => window.removeEventListener('komanavi-tutorial-recover', onRecover);
  }, [setShowCompose]);

  const homeRootRef = useRef<HTMLDivElement | null>(null);
  const homeScrollRef = useRef<HTMLDivElement | null>(null);
  const boardRoomScrollRef = useRef<HTMLDivElement | null>(null);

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

  const blockedSet = useMemo(
    () => new Set((props.blockedAuthors ?? []).filter((b) => b && b !== '匿名')),
    [props.blockedAuthors]
  );
  const blockedPostIdSet = useMemo(
    () => new Set((props.blockedPostIds ?? []).filter(Boolean)),
    [props.blockedPostIds]
  );
  const isPostAuthorBlocked = useCallback(
    (p: PostItem) =>
      blockedPostIdSet.has(p.id) ||
      blockedSet.has(p.author) ||
      Boolean(p.authorId && blockedSet.has(p.authorId)),
    [blockedPostIdSet, blockedSet]
  );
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
      props.onOpenPostView?.(p.id);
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
    <div
      ref={setHomeRootRef}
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
      <AppHeader
        variant="canvas"
        className="!static shrink-0"
        left={<span className="kn-chapter-title min-w-0 truncate">{props.uni}</span>}
        right={
          <>
            <HeaderPill
              onClick={props.onOpenRank}
            >
              <span>{rankBadge.communityLabel}</span>
            </HeaderPill>
            {props.onOpenNotifications && (
              <button
                type="button"
                onClick={props.onOpenNotifications}
                aria-label="通知ボックス"
                className="kn-home-disc relative w-[38px] h-[38px] rounded-full before:absolute before:inset-x-0 before:top-1/2 before:h-11 before:-translate-y-1/2 hover:bg-[var(--kn-surface-hover)] flex items-center justify-center text-[var(--kn-text-primary)] transition-colors smooth-tap"
              >
                <AppIcon name="bellOutline" className="w-5 h-5" />
                {(props.unreadNotificationsCount ?? 0) > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#F04452] text-white ring-2 ring-white font-num text-[11px] leading-none font-bold flex items-center justify-center">
                    {props.unreadNotificationsCount}
                  </span>
                )}
              </button>
            )}
            <button onClick={props.onOpenMyPage} aria-label="マイページ" className="w-[38px] h-[38px] rounded-full overflow-hidden smooth-tap flex items-center justify-center shrink-0">
              <UserAvatar doodleIdx={props.doodleIdx} customPhotoUrl={props.customPhotoUrl} sizeClass="w-full h-full" />
            </button>
          </>
        }
      />
      {searchOpen && <HomeSearchOverlay
        query={searchQuery}
        uni={props.uni}
        boards={searchableBoards}
        posts={searchablePosts}
        courses={props.courseCatalog}
        now={liveNowMs}
        onQueryChange={setSearchQuery}
        onClose={closeHomeSearch}
        onOpenBoard={(name) => { closeHomeSearch(); openBoardRoom(name); }}
        onOpenPost={(post) => { closeHomeSearch(); void openPostWithGuestMetering(post); }}
        onOpenCourse={(course) => {
          closeHomeSearch();
          if (props.onOpenCourseDetailFromSearch) props.onOpenCourseDetailFromSearch(course);
          else props.onOpenCourseSearch?.(course.title);
        }}
        onOpenProfessor={(profName) => {
          closeHomeSearch();
          if (props.onOpenProfessorFromSearch) props.onOpenProfessorFromSearch(profName);
          else props.onOpenCourseSearch?.(profName);
        }}
        onCreateBoard={(name) => {
          if (requireAuthForGuest('ミニ板の作成には在学生認証が必要です。', '在学生認証が必要です')) return;
          setMiniBoardInitialName(name);
          closeHomeSearch();
          setShowMiniModal(true);
        }}
      />}

      <div
        ref={homeScrollRef}
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain no-scrollbar pb-4"
      >
      {props.accountRoleMode === 'obog' && (
        <div className="mx-3.5 mt-2 px-4 py-2.5 kn-section-card flex items-center justify-between gap-2 text-[12px]">
          <span className="font-bold text-[var(--kn-text-primary)] inline-flex items-center gap-1.5">
            <AppIcon name="gradCap" className="w-3.5 h-3.5 text-[var(--kn-text-primary)]" />
            <span>OB・OG モード</span>
          </span>
          <span className="text-[var(--kn-text-secondary)] truncate">キャリア相談専用</span>
        </div>
      )}

      {/* Unified Search + Course/Professor Entry + Horizontal Board Launcher */}
      <div className="mx-3.5 mt-2 mb-3.5 kn-section-card p-3.5 space-y-1">
        <div className="relative">
          <AppIcon
            name="searchOutline"
            className="w-4 h-4 text-[var(--kn-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            type="search"
            name="komanavi-board-search"
            autoComplete="new-password"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={searchQuery}
            onClick={() => setSearchOpen(true)}
            onFocus={(e) => {
              if (e.currentTarget.value.trim() && cleanSearchInput(e.currentTarget.value) === '') setSearchQuery('');
              e.currentTarget.blur();
              if (Date.now() < searchCloseCooldownUntilRef.current) return;
              setSearchOpen(true);
            }}
            onChange={(e) => {
              setSearchQuery(cleanSearchInput(e.target.value));
              setHotPage(1);
            }}
            placeholder="掲示板・投稿・講義・先生を検索"
            className="kn-input w-full h-[46px] pl-10 pr-9"
          />
          {searchQuery && (
            <button
              aria-label="検索をクリア"
              onClick={() => {
                setSearchQuery('');
                setHotPage(1);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center"
            >
              <AppIcon name="close" className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {!props.isGuest && props.verificationTier === 'provisional_freshman' && props.onOpenAcJpUpgrade && (
          <ProvisionalUpgradeBanner
            provisionalStatus={props.provisionalStatus}
            readOnly={props.provisionalReadOnly}
            onClick={() => props.onOpenAcJpUpgrade?.()}
          />
        )}
        {props.onOpenCourseSearch && (
          <button
            type="button"
            data-tutorial-target="tutorial-course-search"
            onClick={() => props.onOpenCourseSearch?.('')}
            className="w-full px-1 py-3 rounded-[var(--kn-radius-xs)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-between text-[13px] transition-colors smooth-tap"
          >
            <span className="font-semibold text-[var(--kn-text-primary)] truncate inline-flex items-center gap-2">
              <span aria-hidden="true" className="text-[15px] leading-none shrink-0 native-emoji">📖</span>
              <span className="truncate">講義・先生・授業評価を探す</span>
            </span>
            <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
          </button>
        )}

        {/* Horizontal Recent Board Launcher ('最近訪問', fallback to default primary boards when empty) */}
        <div
          ref={boardChipScrollRef}
          data-no-chapter-swipe="strict"
          onTouchStart={() => { hStripDidDragRef.current = false; }}
          onPointerDown={startHScrollDrag}
          onPointerMove={moveHScrollDrag}
          onPointerUp={endHScrollDrag}
          onPointerCancel={endHScrollDrag}
          onPointerLeave={endHScrollDrag}
          onLostPointerCapture={endHScrollDrag}
          data-no-sheet-drag="true"
          onClickCapture={(e) => {
            if (hStripDidDragRef.current) {
              e.preventDefault();
              e.stopPropagation();
              hStripDidDragRef.current = false;
            }
          }}
          style={{ WebkitOverflowScrolling: 'touch' }}
          className="-mx-3.5 px-3.5 flex items-center gap-2 overflow-x-auto overscroll-x-contain no-scrollbar touch-pan-x touch-pan-y cursor-grab active:cursor-grabbing"
        >
          <button
            type="button"
            onClick={() => {
              setHotCategory('話題');
              goToHotPage(1);
            }}
            className="kn-control px-4 py-2 bg-[var(--kn-brand)] text-[13px] font-bold shrink-0 text-[var(--kn-brand-ink)] whitespace-nowrap smooth-tap"
          >
            話題
          </button>
          {topRecentBoardItems.length === 0 ? (
            DEFAULT_RECENT_FALLBACK_BOARDS.filter((boardName) => boardName !== '話題').map((boardName) => (
              <button
                key={boardName}
                type="button"
                data-tutorial-target={boardName === '履修・過去問' ? 'tutorial-board-chip' : undefined}
                onClick={() => openBoardRoom(boardName)}
                className="kn-control px-3.5 py-2 text-[13px] font-medium shrink-0 bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] transition-colors smooth-tap whitespace-nowrap"
              >
                {boardName}
              </button>
            ))
          ) : (
            topRecentBoardItems.filter((b) => b.name !== '話題').map((b) => {
              const isPinned = pinnedRecentSet.has(b.name);
              const pinHandlers = getRecentPinHandlers(b.name, true);
              return (
                <button
                  key={b.id}
                  type="button"
                  data-tutorial-target={b.name === '履修・過去問' ? 'tutorial-board-chip' : undefined}
                  {...pinHandlers}
                  onClick={() => {
                    if (recentBoardLongPressedRef.current) {
                      recentBoardLongPressedRef.current = false;
                      return;
                    }
                    openBoardRoom(b.name);
                  }}
                  className={`kn-control px-3.5 py-2 text-[13px] shrink-0 inline-flex items-center gap-1.5 transition-colors smooth-tap whitespace-nowrap ${
                    isPinned
                      ? 'bg-[var(--kn-surface)] font-bold text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                      : 'bg-[var(--kn-surface-subtle)] font-medium text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)]'
                  }`}
                >
                  {isPinned && (
                    <svg className="w-3 h-3 text-[var(--kn-brand)] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 17v5" />
                      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
                    </svg>
                  )}
                  <span>{b.name}</span>
                </button>
              );
            })
          )}
        </div>
      </div>

      <HomeBoardFeedSection
        props={props}
        drawerTab={drawerTab}
        setDrawerTab={setDrawerTab}
        drawerOpen={drawerOpen}
        setDrawerOpen={setDrawerOpen}
        favoriteDirectoryItems={favoriteDirectoryItems}
        officialDirectoryItems={officialDirectoryItems}
        openCreateMiniBoardModal={openCreateMiniBoardModal}
        renderBoardDirectoryCell={renderBoardDirectoryCell}
        liveNowMs={liveNowMs}
        noticeScrollRef={noticeScrollRef}
        hStripDidDragRef={hStripDidDragRef}
        startHScrollDrag={startHScrollDrag}
        moveHScrollDrag={moveHScrollDrag}
        endHScrollDrag={endHScrollDrag}
        setActiveNotice={setActiveNotice}
        setNoticeFilterTab={setNoticeFilterTab}
        setAllNoticesOpen={setAllNoticesOpen}
        setBlockedManagerOpen={setBlockedManagerOpen}
        hotSectionTopRef={hotSectionTopRef}
        hotCategory={hotCategory}
        setHotCategory={setHotCategory}
        goToHotPage={goToHotPage}
        activeCourseTagFilter={activeCourseTagFilter}
        setActiveCourseTagFilter={setActiveCourseTagFilter}
        setHotPage={setHotPage}
        pagedHotPosts={pagedHotPosts}
        homeRefreshing={homePull.refreshing}
        showHomeFeedSkeleton={showHomeFeedSkeleton}
        renderPostCard={renderPostCard}
        hotTotalPages={hotTotalPages}
        clampedHotPage={clampedHotPage}
        hiddenCount={hiddenCount}
        getHomeNoticeDisplayRank={getHomeNoticeDisplayRank}
        resolveNoticeSpotEmoji={resolveNoticeSpotEmoji}
      />
      </div>
    </div>

    <BoardOverlays values={{
      COMMENTS_PER_PAGE,
      HOME_NOTICE_FILTER_TABS,
      activeBoardMeta,
      activeBoardRoom,
      activeCourseTagFilter,
      activeNotice,
      activePost,
      allNoticesOpen,
      allNoticesSheet,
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
      composeSheet,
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
      handlePublishComposePost,
      handleRemoveComposeImage,
      handleSelectComposeImages,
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
      viewingFleaSpot
    }} />
    </div>
  );
}

export const HomeBoardChapter = memoWithStableCallbacks(HomeBoardChapterInner);
