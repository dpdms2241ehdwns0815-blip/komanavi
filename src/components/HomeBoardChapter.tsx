'use client';

import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { TossActionPopup } from '@/components/TossActionPopup';
import { CafeteriaNoticeInteractivePanel } from '@/components/CafeteriaNoticeInteractivePanel';
import { ShuttleTimetablePanel } from '@/components/ShuttleTimetablePanel';
import { getNextShuttleDeparturesForUniversity } from '@/lib/campusShuttleTimetable';
import type { HomeNoticeDeepLinkTarget } from '@/lib/pushNavigation';
import {
  DEFAULT_CAFETERIA_USER_PREFS,
  normalizeCafeteriaNoticePayload,
  type CafeteriaUserPrefs,
} from '@/lib/cafeteriaPayload';
import { useDraftText } from '@/hooks/useDraftText';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import {
  FLEA_MEETUP_SPOTS,
  OFFICIAL_BOARDS,
  evaluateBoardHotPost,
  formatRankTopBadge,
  getEffectivePostViews,
  selectPopularComments,
} from '@/data/constants';
import { getCampusConvenienceSource } from '@/data/campusConvenienceSources';
import { getUniversityMeta, normalizeUniversityCatalogId } from '@/data/universities';
import {
  GUEST_BOARD_MAX_IMAGES,
  fetchGuestPostDetail,
  isGuestReadableBoardName,
  isGuestWritableBoardName,
} from '@/lib/guestBoardService';
import { hapticLight } from '@/lib/haptics';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import {
  formatHomeNoticeSummaryCard,
  resolveNoticeCardLineBudget,
} from '@/lib/noticeEngine';
import { useChatClockTick } from '@/lib/useChatFloatingDate';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { useProgressiveList, useVirtualListWindow } from '@/hooks/useProgressiveList';
import { readCachedJson, removeCachedStorageKey, writeCachedJson } from '@/lib/localJsonCache';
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
import { AdMobBannerPreview } from '@/components/AdMobBannerPreview';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { MiniBoardApplyModal, MiniBoardManagerModal } from '@/components/MiniBoardModals';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { InlineBodyComposer, type InlineBodyComposerHandle } from '@/components/InlineBodyComposer';
import { InlineRichBody } from '@/components/InlineRichBody';
import { useImageUploadPreview } from '@/hooks/useImageUploadPreview';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import {
  applyInlineImageInsertionToBody,
  formatInlineBodyPreviewText,
  parseInlineBodySegments,
  remapInlineBodyMarkers,
  stripInlineImageMarkers,
} from '@/lib/inlineBodyImages';
import {
  TransitFavoriteConfirmModal,
  type PendingTransitFavoriteDraft,
} from '@/components/TransitFavoriteConfirmModal';
import {
  MINI_BOARD_SYNC_EVENT,
  canPostInMiniBoard,
  canReadMiniBoardPosts,
  canViewMiniBoardInSearch,
  getMiniBoardRole,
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
  BoardExternalEmbedList,
  BoardFeedMediaStrip,
  BoardImageLightboxModal,
} from '@/components/BoardMediaComponents';
import {
  KomaNaviSpotPickerModal,
  KomaNaviSpotViewerModal,
} from '@/components/map/KomaNaviSpotMapModals';
import {
  formatCoordsSummary,
  formatFleaPriceLabel,
  normalizeFleaPrice,
  parseFleaSpotValue,
  resolveDefaultMapCenterFromCampuses,
  type FleaSpotCoords,
} from '@/lib/fleaMeetupSpot';
import { AppHeader } from '@/components/ui/AppHeader';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { UserAvatar } from '@/components/UserAvatar';
import {
  BOARD_MAX_EMBED_LINKS,
  BOARD_MAX_IMAGES,
  extractExternalMediaUrls,
  extractFirstExternalMediaUrl,
  resolveBoardPostEmbedUrls,
  sanitizeExternalMediaUrl,
  validateBoardImageFiles,
} from '@/lib/boardMedia';
import { enqueueImageTask, type MediaQualityMode } from '@/lib/media/imageProcessor';
import {
  blobToDataUrl,
  confirmUploadedMediaAsset,
  isMediaWorkerConfigured,
  markUploadedMediaAssetDeleted,
  uploadGuestBoardImage,
  uploadImageHybrid,
} from '@/lib/media/mediaUploadClient';
import type { AccountRoleMode, BoardDirectoryItem, BoardPostImage, NoticeItem, PostComment, PostItem, TimetableCourse, UniversityName } from '@/types/komanavi';
import {
  normalizeFleaPostStatus,
  sanitizeCourseTagLabel,
} from '@/lib/boardPostMeta';
import { HeaderPill } from '@/components/ui/AppHeader';
import { HomeSearchOverlay } from '@/components/HomeSearchOverlay';
import { ProvisionalUpgradeBanner } from '@/components/AcJpUpgradeModal';
import { canPostFleaMarket } from '@/lib/freshmanAdmission';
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

function isDisruptionNotice(notice: NoticeItem): boolean {
  const tagAndTitle = `${notice.tag ?? ''} ${notice.title ?? ''}`;
  if (tagAndTitle.includes('履修中') || tagAndTitle.includes('登録中の時間割')) {
    return false;
  }
  const fullText = `${tagAndTitle} ${notice.detail ?? ''}`;
  return /遅延|運休|見合わせ|運転見合わせ|大幅遅れ|休講|教室変更|出席注意|緊急|臨時休校|台風|警報/.test(fullText);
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

interface HomeBoardChapterProps {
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
  const [showCompose, setShowCompose] = useState(false);
  const [composeBoard, setComposeBoard] = useState<string>(OFFICIAL_BOARDS[0]);
  const [composeAnon, setComposeAnon] = useState(true);
  const [composeCourseTag, setComposeCourseTag] = useState<string>('');
  const [composeFleaSpot, setComposeFleaSpot] = useState<string>(FLEA_MEETUP_SPOTS[0]);
  const [composeFleaCoords, setComposeFleaCoords] = useState<FleaSpotCoords | null>(null);
  const [composeFleaPriceInput, setComposeFleaPriceInput] = useState<string>('');
  const [fleaPickerOpen, setFleaPickerOpen] = useState(false);
  const [viewingFleaSpot, setViewingFleaSpot] = useState<{ label: string; coords: FleaSpotCoords | null } | null>(null);
  const fleaPresetDrag = useHorizontalDragScroll();
  const propMapLat = props.mapCenter?.[0];
  const propMapLng = props.mapCenter?.[1];
  const defaultMapCenter = useMemo<[number, number]>(
    () =>
      resolveDefaultMapCenterFromCampuses(
        getUniversityMeta(props.uni).campuses,
        props.assignedCampus,
        typeof propMapLat === 'number' && typeof propMapLng === 'number'
          ? [propMapLat, propMapLng]
          : undefined
      ),
    [props.uni, props.assignedCampus, propMapLat, propMapLng]
  );
  const draftKey = boardDraftScope + '.' + composeBoard;
  const [composeTitle, setComposeTitle] = useDraftText(draftKey + '.title');
  const [composeBody, setComposeBody] = useDraftText(draftKey + '.body');
  const [composeHdMode, setComposeHdMode] = useState(false);
  const myCourseTagOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const c of props.myCourses ?? []) {
      const label = sanitizeCourseTagLabel(c.name);
      if (!label || seen.has(label)) continue;
      seen.add(label);
      list.push(label);
    }
    return list;
  }, [props.myCourses]);
  const [composeEmbedUrl, setComposeEmbedUrl] = useDraftText(draftKey + '.link');
  const [composeBodyIncludeTrailing, setComposeBodyIncludeTrailing] = useState(false);
  const [committedDedicatedUrl, setCommittedDedicatedUrl] = useState('');
  const bodyPastePendingRef = useRef(false);
  const dedicatedPastePendingRef = useRef(false);
  const autoSyncedBodyUrlRef = useRef<string | null>(null);
  const suppressedBodyUrlRef = useRef<string | null>(null);
  const [composeMediaNotice, setComposeMediaNotice] = useState<string | null>(null);

  const detectedBodyUrls = useMemo(
    () =>
      extractExternalMediaUrls(composeBody, {
        onlyCompleted: !composeBodyIncludeTrailing,
        maxCount: BOARD_MAX_EMBED_LINKS,
      }),
    [composeBody, composeBodyIncludeTrailing]
  );
  const primaryBodyUrl = detectedBodyUrls[0] ?? null;

  useEffect(() => {
    if (!showCompose) return;
    setCommittedDedicatedUrl(sanitizeExternalMediaUrl(composeEmbedUrl) ?? '');
    if (composeBody.trim()) {
      setComposeBodyIncludeTrailing(true);
    }
    // Sync initial draft state once when composer opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCompose]);

  useEffect(() => {
    if (primaryBodyUrl && suppressedBodyUrlRef.current && suppressedBodyUrlRef.current !== primaryBodyUrl) {
      suppressedBodyUrlRef.current = null;
    }
    if (!primaryBodyUrl) {
      suppressedBodyUrlRef.current = null;
    }
    const currentEmbed = composeEmbedUrl.trim();
    const wasAutoSynced =
      Boolean(autoSyncedBodyUrlRef.current) && currentEmbed === autoSyncedBodyUrlRef.current;

    if (!currentEmbed || wasAutoSynced) {
      if (primaryBodyUrl && primaryBodyUrl !== suppressedBodyUrlRef.current) {
        if (currentEmbed !== primaryBodyUrl) {
          setComposeEmbedUrl(primaryBodyUrl);
          setCommittedDedicatedUrl(primaryBodyUrl);
        }
        autoSyncedBodyUrlRef.current = primaryBodyUrl;
      } else if (wasAutoSynced) {
        setComposeEmbedUrl('');
        setCommittedDedicatedUrl('');
        autoSyncedBodyUrlRef.current = null;
      }
    }
  }, [primaryBodyUrl, composeEmbedUrl, setComposeEmbedUrl]);

  useEffect(() => {
    const trimmed = composeEmbedUrl.trim();
    if (!trimmed) {
      setCommittedDedicatedUrl('');
      return;
    }
    const sanitized = sanitizeExternalMediaUrl(trimmed);
    if (!sanitized) {
      setCommittedDedicatedUrl('');
      return;
    }
    if (sanitized === committedDedicatedUrl) return;
    const timer = window.setTimeout(() => {
      setCommittedDedicatedUrl(sanitized);
    }, 380);
    return () => window.clearTimeout(timer);
  }, [composeEmbedUrl, committedDedicatedUrl]);

  const composePreviewUrls = useMemo(() => {
    const bodyList = detectedBodyUrls.filter((u) => u !== suppressedBodyUrlRef.current);
    return resolveBoardPostEmbedUrls(
      committedDedicatedUrl || null,
      bodyList.join(' '),
      BOARD_MAX_EMBED_LINKS
    );
  }, [committedDedicatedUrl, detectedBodyUrls]);
  const [composeSubmitting, setComposeSubmitting] = useState(false);
  const [composeImages, setComposeImages] = useState<
    Array<{
      localId: string;
      file: File;
      previewUrl: string;
      mode: MediaQualityMode;
      status: 'uploading' | 'ready' | 'error';
      error?: string;
      result?: BoardPostImage;
    }>
  >([]);
  const composeImagesRef = useRef(composeImages);
  composeImagesRef.current = composeImages;
  const composeImageInputRef = useRef<HTMLInputElement | null>(null);
  const composeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const composeEmbedInputRef = useRef<HTMLInputElement | null>(null);
  const boardInlineComposerRef = useRef<InlineBodyComposerHandle | null>(null);
  const fleaInlineComposerRef = useRef<InlineBodyComposerHandle | null>(null);
  const pendingInlineInsertTargetRef = useRef<'board' | 'flea' | null>(null);
  const {
    imagePreviewTask,
    openImagePreview,
    closeImagePreview,
    confirmImagePreview,
  } = useImageUploadPreview((msg) => {
    setComposeMediaNotice(msg);
    props.onToast(msg);
  });
  const [composeLinkOpen, setComposeLinkOpen] = useState(false);
  const [lightboxState, setLightboxState] = useState<{ images: BoardPostImage[]; index: number } | null>(null);

  const effectiveMaxBoardImages = props.isGuest ? GUEST_BOARD_MAX_IMAGES : BOARD_MAX_IMAGES;

  const runSingleBoardImageUpload = async (localId: string, file: File, mode: MediaQualityMode) => {
    const safeMode: MediaQualityMode = props.isGuest ? 'standard' : mode;
    setComposeImages((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, status: 'uploading', error: undefined } : item
      )
    );
    try {
      const outcome = await enqueueImageTask(() =>
        props.isGuest
          ? uploadGuestBoardImage({ file })
          : uploadImageHybrid({
              file,
              purpose: 'board',
              mode: safeMode,
              deferConfirm: true,
            })
      );

      // Guard if user already removed this thumbnail or closed compose during upload
      const stillPresent = composeImagesRef.current.some((item) => item.localId === localId);
      if (!stillPresent) {
        if (!props.isGuest && outcome.ok && outcome.assetId && !outcome.deduplicated) {
          void markUploadedMediaAssetDeleted(outcome.assetId);
        }
        return;
      }

      if (outcome.ok && outcome.publicUrl) {
        const uploaded: BoardPostImage = {
          ...(outcome.assetId ? { assetId: outcome.assetId } : {}),
          url: outcome.publicUrl,
          thumbUrl: outcome.thumbUrl || outcome.publicUrl,
          width: outcome.processed?.width || 1200,
          height: outcome.processed?.height || 900,
          mode: safeMode,
          ...(outcome.objectKey ? { objectKey: outcome.objectKey } : {}),
          ...(outcome.thumbKey ? { thumbKey: outcome.thumbKey } : {}),
        };
        setComposeImages((prev) =>
          prev.map((item) =>
            item.localId === localId ? { ...item, status: 'ready', result: uploaded, error: undefined } : item
          )
        );
        return;
      }

      // Safe fallback to compressed Data URL for authenticated members when R2 upload is unavailable
      // (NEVER fall back when NSFW moderation blocked the image)
      if (!props.isGuest && !outcome.nsfwBlocked && outcome.processed) {
        const [fullDataUrl, thumbDataUrl] = await Promise.all([
          blobToDataUrl(outcome.processed.blob),
          blobToDataUrl(outcome.processed.thumbBlob),
        ]);
        const fallbackImg: BoardPostImage = {
          url: fullDataUrl,
          thumbUrl: thumbDataUrl || fullDataUrl,
          width: outcome.processed.width || 1200,
          height: outcome.processed.height || 900,
          mode: safeMode,
        };
        setComposeImages((prev) =>
          prev.map((item) =>
            item.localId === localId ? { ...item, status: 'ready', result: fallbackImg, error: undefined } : item
          )
        );
        return;
      }

      if ((props.isGuest || outcome.nsfwBlocked) && outcome.error) {
        setComposeMediaNotice(outcome.error);
        props.onToast(outcome.error);
      }

      setComposeImages((prev) =>
        prev.map((item) =>
          item.localId === localId
            ? { ...item, status: 'error', error: outcome.error || '送信できませんでした' }
            : item
        )
      );
    } catch {
      setComposeImages((prev) =>
        prev.map((item) =>
          item.localId === localId ? { ...item, status: 'error', error: '送信できませんでした' } : item
        )
      );
    }
  };

  const handleSelectComposeImages = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) {
      pendingInlineInsertTargetRef.current = null;
      return;
    }
    const files = Array.from(fileList);
    const validation = validateBoardImageFiles(files, composeImagesRef.current.length, effectiveMaxBoardImages);
    if (validation.errorMessage) {
      setComposeMediaNotice(validation.errorMessage);
      props.onToast(validation.errorMessage);
    } else {
      setComposeMediaNotice(null);
    }
    if (validation.accepted.length === 0) {
      pendingInlineInsertTargetRef.current = null;
      return;
    }

    const insertTarget =
      pendingInlineInsertTargetRef.current ??
      (composeBoard === 'フリマ・譲ります' ? null : 'board');
    pendingInlineInsertTargetRef.current = null;
    const inlineCursorSnapshot =
      insertTarget === 'flea'
        ? fleaInlineComposerRef.current?.getCursorSnapshot()
        : insertTarget === 'board'
          ? boardInlineComposerRef.current?.getCursorSnapshot()
          : null;

    const qualityMode: MediaQualityMode = props.isGuest ? 'standard' : composeHdMode ? 'hd' : 'standard';
    void openImagePreview(
      validation.accepted,
      async (editedFiles) => {
        const queued = editedFiles.map((file, idx) => ({
          localId: `bimg_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          file,
          previewUrl: URL.createObjectURL(file),
          mode: qualityMode,
          status: 'uploading' as const,
        }));
        const prevKeys = composeImagesRef.current.map((item) => item.localId);
        const nextList = [...composeImagesRef.current, ...queued];
        const nextKeys = nextList.map((item) => item.localId);
        setComposeImages(nextList);

        const keys = queued.map((item) => item.localId);
        if (insertTarget === 'flea' || insertTarget === 'board') {
          setComposeBody((prevBody) =>
            applyInlineImageInsertionToBody({
              currentBody: prevBody,
              prevKeys,
              nextKeys,
              insertedKeys: keys,
              cursorSnapshot: inlineCursorSnapshot,
            })
          );
        }

        // Run concurrently; imageProcessor queue safely caps heavy Canvas/Worker encoding on low-RAM devices
        await Promise.all(queued.map((item) => runSingleBoardImageUpload(item.localId, item.file, item.mode)));
      },
      {
        title: '掲示板画像のサイズ・切り抜き設定',
        defaultAspect: 'original',
        defaultMaxSide: qualityMode === 'hd' ? 1920 : 1280,
        maxSideCap: props.isGuest ? 1280 : undefined,
      }
    );
  };

  const handleRemoveComposeImage = (localId: string) => {
    const current = composeImagesRef.current;
    const prevKeys = current.map((item) => item.localId);
    const nextList = current.filter((item) => item.localId !== localId);
    const nextKeys = nextList.map((item) => item.localId);
    const target = current.find((item) => item.localId === localId);
    if (target) {
      if (target.result?.assetId) {
        void markUploadedMediaAssetDeleted(target.result.assetId);
      }
      try {
        URL.revokeObjectURL(target.previewUrl);
      } catch {
        // Ignore revoke failures
      }
    }
    setComposeImages(nextList);
    setComposeBody((prevBody) => remapInlineBodyMarkers(prevBody, prevKeys, nextKeys));
  };

  const closeComposeWithCleanup = () => {
    if (composeSubmitting) return;
    const current = composeImagesRef.current;
    for (const item of current) {
      if (item.result?.assetId) {
        void markUploadedMediaAssetDeleted(item.result.assetId);
      }
      try {
        URL.revokeObjectURL(item.previewUrl);
      } catch {
        // Ignore revoke failures
      }
    }
    setComposeImages([]);
    setComposeMediaNotice(null);
    setComposeLinkOpen(false);
    setComposeSubmitting(false);
    setShowCompose(false);
  };

  const handlePublishComposePost = async () => {
    if (composeSubmitting) return;
    if (!composeTitle.trim() || !composeBody.trim()) {
      props.onToast('タイトルと本文を入力してください');
      return;
    }
    if (composeImages.some((item) => item.status === 'uploading')) {
      props.onToast('画像の読み込みが終わるまでお待ちください');
      return;
    }
    if (composeImages.some((item) => item.status === 'error')) {
      props.onToast('読み込めなかった画像を再試行するか削除してください');
      return;
    }

    const rawEmbed = composeEmbedUrl.trim();
    let finalEmbedUrl: string | null = null;
    if (rawEmbed) {
      const sanitized = sanitizeExternalMediaUrl(rawEmbed);
      if (!sanitized) {
        setComposeMediaNotice('https:// から始まるURLを入力してください');
        props.onToast('https:// から始まるURLを入力してください');
        return;
      }
      finalEmbedUrl = sanitized;
    } else {
      const bodyCandidate = extractFirstExternalMediaUrl(composeBody);
      finalEmbedUrl =
        bodyCandidate && bodyCandidate !== suppressedBodyUrlRef.current ? bodyCandidate : null;
    }

    const readyImages = composeImages
      .map((item) => item.result)
      .filter((img): img is BoardPostImage => Boolean(img));

    if (!props.isGuest && props.provisionalReadOnly) {
      props.onOpenAcJpUpgrade?.(
        '仮登録の期限が過ぎたため閲覧専用となっています。大学メール（.ac.jp）を連携して本認証を完了してください。'
      );
      return;
    }
    if (!props.isGuest && composeBoard === 'フリマ・譲ります' && !canPostFleaMarket(props.verificationTier)) {
      props.onOpenAcJpUpgrade?.(
        'フリマ・譲渡掲示板への出品は、大学メール（.ac.jp）の本認証完了後にご利用いただけます。'
      );
      return;
    }

    setComposeSubmitting(true);
    try {
      const cleanCourseTag = sanitizeCourseTagLabel(composeCourseTag);
      const effectiveAnon = props.isGuest ? true : composeAnon;
      const parsedFleaPrice =
        composeBoard === 'フリマ・譲ります' ? normalizeFleaPrice(composeFleaPriceInput) : null;
      const published = await props.onCreatePost(
        composeBoard,
        effectiveAnon,
        composeTitle.trim(),
        composeBody.trim(),
        composeBoard === 'フリマ・譲ります' ? (composeFleaSpot.trim() || '正門前') : undefined,
        readyImages.length > 0 || finalEmbedUrl || cleanCourseTag || parsedFleaPrice !== null
          ? {
              ...(readyImages.length > 0 ? { images: readyImages } : {}),
              ...(finalEmbedUrl ? { embedUrl: finalEmbedUrl } : {}),
              ...(cleanCourseTag ? { courseTag: cleanCourseTag } : {}),
              ...(parsedFleaPrice !== null ? { fleaPrice: parsedFleaPrice } : {}),
            }
          : undefined,
        composeBoard === 'フリマ・譲ります' ? composeFleaCoords : undefined
      );

      if (!published) {
        setComposeMediaNotice('投稿できませんでした。もう一度試してください');
        return;
      }

      // Transition R2 media_assets from pending -> attached strictly AFTER DB post save succeeds
      // (For guest posts, guest-board-action Edge Function confirms guest assets server-side.)
      const assetIds = readyImages
        .map((img) => img.assetId)
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
      if (!props.isGuest && assetIds.length > 0) {
        void Promise.allSettled(assetIds.map((assetId) => confirmUploadedMediaAsset(assetId)));
      }
      for (const item of composeImages) {
        try {
          URL.revokeObjectURL(item.previewUrl);
        } catch {
          // Ignore revoke failures
        }
      }
      setComposeImages([]);
      setComposeEmbedUrl('');
      setCommittedDedicatedUrl('');
      setComposeBodyIncludeTrailing(false);
      autoSyncedBodyUrlRef.current = null;
      suppressedBodyUrlRef.current = null;
      setComposeMediaNotice(null);
      setComposeLinkOpen(false);
      setComposeHdMode(false);
      setComposeTitle('');
      setComposeBody('');
      setComposeCourseTag('');
      setComposeFleaSpot(FLEA_MEETUP_SPOTS[0]);
      setComposeFleaCoords(null);
      setComposeFleaPriceInput('');

      setShowCompose(false);
    } catch {
      setComposeMediaNotice('投稿できませんでした。もう一度試してください');
    } finally {
      setComposeSubmitting(false);
    }
  };

  useEffect(() => {
    const legacyKey = 'komanavi_board_draft_v1_' + (props.userId || 'local').replace(/[^a-zA-Z0-9_-]/g, '_');
    const saved = readCachedJson<{ title?: string; body?: string; board?: string } | null>(legacyKey, null);
    if (!saved || saved.board !== composeBoard) return;
    if (saved.title) setComposeTitle(value => value || saved.title!);
    if (saved.body) setComposeBody(value => value || saved.body!);
    removeCachedStorageKey(legacyKey);
  }, [composeBoard, props.userId, setComposeTitle, setComposeBody]);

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
  }, [externalOpenPostId, onClearExternalOpenPostId]);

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
  }, [externalOpenNoticeTarget, props.notices, onClearExternalOpenNoticeTarget]);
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
  }, []);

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
  const officialBoardSet = useMemo(() => new Set<string>(OFFICIAL_BOARDS), []);
  const isMinorBoardName = (boardName: string): boolean => {
    const dirEntry = props.boardDirectory.find((b) => b.name === boardName);
    if (dirEntry) return Boolean(dirEntry.minor);
    return !officialBoardSet.has(boardName);
  };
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

  const renderPostCard = (p: PostItem, idx: number, isHotFeed: boolean) => (
    <React.Fragment key={p.id}>
      {p.blinded ? (
        <div className="kn-card-subtle px-4 py-3 text-[12px] text-[var(--kn-text-muted)]">
          非表示の投稿
        </div>
      ) : (
        <article
          onClick={() => {
            if (window.getSelection()?.toString()) return;
            if (longPressFiredRef.current) {
              longPressFiredRef.current = false;
              return;
            }
            if (cardActionMenuId !== null) {
              setCardActionMenuId(null);
              return;
            }
            setReplyToLabel(null);
            setMyCommentsOnly(false);
            void openPostWithGuestMetering(p);
          }}
          onPointerDown={(e) => {
            if (e.button !== 0 && e.pointerType !== 'touch') return;
            const t = e.target as HTMLElement;
            if (t.closest('button, .kn-readable, p')) return;
            longPressFiredRef.current = false;
            longPressOriginRef.current = { x: e.clientX, y: e.clientY };
            if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = setTimeout(() => {
              longPressFiredRef.current = true;
              void triggerLightHaptic();
              setCardActionMenuId(p.id);
            }, 460);
          }}
          onPointerMove={(e) => {
            const origin = longPressOriginRef.current;
            if (!origin || !longPressTimerRef.current) return;
            if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 10) {
              clearTimeout(longPressTimerRef.current);
              longPressTimerRef.current = null;
            }
          }}
          onPointerUp={() => {
            if (longPressTimerRef.current) {
              clearTimeout(longPressTimerRef.current);
              longPressTimerRef.current = null;
            }
          }}
          onPointerCancel={() => {
            if (longPressTimerRef.current) {
              clearTimeout(longPressTimerRef.current);
              longPressTimerRef.current = null;
            }
          }}
          className={`${
            p.board === 'フリマ・譲ります' && !isHotFeed
              ? 'relative bg-[var(--kn-surface)] px-4 py-3.5 cursor-pointer active:bg-[var(--kn-surface-subtle)] transition-colors komanavi-list-item'
              : 'kn-section-card kn-board-story relative px-4 py-3 cursor-pointer kn-press komanavi-list-item'
          } ${cardActionMenuId === p.id ? 'z-30' : ''}`}
        >
          {p.board === 'フリマ・譲ります' ? (() => {
            const displayFleaStatus = normalizeFleaPostStatus(p.fleaStatus);
            const parsedSpot = parseFleaSpotValue(
              p.fleaSpot,
              p.fleaSpotCoords?.lat,
              p.fleaSpotCoords?.lng,
              p.fleaPrice
            );
            const rawPrice = p.fleaPrice ?? parsedSpot.price;
            const priceLabel = formatFleaPriceLabel(rawPrice);
            const isCompleted = displayFleaStatus === '取引完了';
            const firstImage = p.images && p.images.length > 0 ? p.images[0] : null;
            const statusToneClass =
              isCompleted
                ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)]'
                : displayFleaStatus === '取引中'
                  ? 'bg-[#FFF3E8] text-[#E45600]'
                  : 'bg-[#E8F3FF] text-[#2563EB]';
            return (
              <div className="flex items-stretch gap-3.5 min-w-0">
                {firstImage && (
                  <div className="relative w-[96px] h-[96px] rounded-[12px] overflow-hidden bg-[var(--kn-surface-subtle)] shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={firstImage.thumbUrl || firstImage.url}
                      alt={p.title}
                      loading="lazy"
                      className={`w-full h-full object-cover ${isCompleted ? 'opacity-60' : ''}`}
                    />
                    {p.images && p.images.length > 1 && (
                      <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-black/60 text-white font-num text-[10px] font-semibold leading-none">
                        1/{p.images.length}
                      </span>
                    )}
                  </div>
                )}
                <div className="flex-1 min-w-0 flex flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <h3
                      className={`kn-readable flex-1 min-w-0 text-[15px] font-semibold leading-[1.38] line-clamp-2 ${
                        isCompleted ? 'text-[var(--kn-text-muted)]' : 'text-[var(--kn-text-primary)]'
                      }`}
                    >
                      {p.title}
                    </h3>
                    <button
                      type="button"
                      data-card-action-trigger="true"
                      aria-label="投稿メニュー"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCardActionMenuId((cur) => (cur === p.id ? null : p.id));
                      }}
                      className="group relative -mr-2 -mt-1 w-7 h-7 rounded-full flex items-center justify-center text-[var(--kn-text-muted)] shrink-0 after:absolute after:-inset-2 after:content-['']"
                    >
                      <span className="w-7 h-7 rounded-full group-hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center text-[15px] leading-none font-bold">
                        ⋮
                      </span>
                    </button>
                  </div>

                  <div className="mt-1 flex items-center gap-1 text-[12px] text-[var(--kn-text-muted)] min-w-0">
                    {isHotFeed && (
                      <>
                        <span className="font-medium text-[var(--kn-text-secondary)] shrink-0">フリマ</span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setViewingFleaSpot({ label: parsedSpot.label, coords: parsedSpot.coords });
                      }}
                      title="マップで手渡し場所を見る"
                      className="truncate hover:text-[var(--kn-text-primary)] hover:underline text-left min-w-0"
                    >
                      {parsedSpot.label}
                    </button>
                    <span aria-hidden="true" className="shrink-0">·</span>
                    <span className="font-num shrink-0">
                      {formatNoticeRelativeDate(p.createdAtIso || p.time, { now: liveNowMs })}
                    </span>
                    {p.isMine && (
                      <>
                        <span aria-hidden="true" className="shrink-0">·</span>
                        <span className="font-semibold text-[var(--kn-text-secondary)] shrink-0">自分</span>
                      </>
                    )}
                  </div>

                  <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                    {priceLabel && (
                      <span
                        className={`font-num text-[16px] font-extrabold tracking-[-0.02em] leading-none ${
                          isCompleted
                            ? 'text-[var(--kn-text-muted)] line-through'
                            : rawPrice === 0
                              ? 'text-[#027648]'
                              : 'text-[var(--kn-text-primary)]'
                        }`}
                      >
                        {priceLabel}
                      </span>
                    )}
                    {p.isMine && FIRST_RELEASE_FEATURE_FLAGS.enableFleaMarket ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onCycleFleaStatus?.(p.id);
                        }}
                        title="取引ステータスを切替"
                        className={`px-1.5 py-0.5 rounded-[6px] text-[11px] font-bold leading-tight shrink-0 smooth-tap ${statusToneClass}`}
                      >
                        {displayFleaStatus}
                      </button>
                    ) : (
                      <span
                        className={`px-1.5 py-0.5 rounded-[6px] text-[11px] font-bold leading-tight shrink-0 ${statusToneClass}`}
                      >
                        {displayFleaStatus}
                      </span>
                    )}
                  </div>

                  {!firstImage && p.body.trim() && (
                    <p className="mt-1.5 text-[13px] text-[var(--kn-text-secondary)] line-clamp-1 leading-[1.5]">
                      {p.body}
                    </p>
                  )}

                  <div className="mt-auto pt-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      {p.courseTag && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveCourseTagFilter((cur) => (cur === p.courseTag ? null : p.courseTag!));
                            setHotPage(1);
                          }}
                          className="text-[11px] font-medium text-[var(--kn-text-muted)] hover:text-[var(--kn-brand)] truncate max-w-[140px] block smooth-tap"
                        >
                          #{p.courseTag}
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (
                            requireAuthForGuest(
                              '投稿へのいいね・保存・コメントには、在学生認証が必要です。',
                              '在学生認証が必要です'
                            )
                          ) {
                            return;
                          }
                          void hapticLight();
                          props.onTogglePostLike(p.id);
                        }}
                        className={`inline-flex items-center gap-1 text-[12px] font-num smooth-tap ${
                          p.liked
                            ? 'font-bold text-[#F04452]'
                            : 'font-medium text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)]'
                        }`}
                      >
                        <AppIcon
                          name={p.liked ? 'heartFilled' : 'heart'}
                          className={`w-3.5 h-3.5 shrink-0 ${
                            p.liked ? 'text-[#F04452]' : 'text-[var(--kn-text-muted)]'
                          }`}
                        />
                        <span>{p.likes}</span>
                      </button>
                      <span className="inline-flex items-center gap-1 text-[12px] font-num text-[var(--kn-text-muted)]">
                        <AppIcon name="messageOutline" className="w-3.5 h-3.5 shrink-0" />
                        <span>{Math.max(p.comments.length, p.commentCount ?? 0)}</span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })() : (
            <>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <span
                onClick={(e) => {
                  if (!isHotFeed) return;
                  e.stopPropagation();
                  openBoardRoom(p.board);
                }}
                className="text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] truncate hover:underline"
              >
                {p.board}
              </span>
            </div>
            <div className="flex items-center gap-1.5 font-num text-[11px] text-[var(--kn-text-muted)] shrink-0">
              {miniMetaMap[p.board]?.pinnedNoticePostId === p.id && (
                <span className="px-1.5 py-0.5 rounded bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[11px] font-semibold shrink-0">
                  固定
                </span>
              )}
              {(() => {
                const boardMiniMeta = miniMetaMap[p.board];
                const authorStaffRole =
                  boardMiniMeta && !p.anon
                    ? getMiniBoardRole(
                        boardMiniMeta,
                        p.isMine ? miniActorId : undefined,
                        p.isMine ? props.nickname : p.author
                      )
                    : null;
                if (authorStaffRole === 'manager') {
                  return (
                    <span className="px-1.5 py-0.5 rounded bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[11px] font-semibold shrink-0">
                      管理人
                    </span>
                  );
                }
                if (authorStaffRole === 'sub_manager') {
                  return (
                    <span className="px-1.5 py-0.5 rounded kn-chat-sub-manager text-[11px] font-semibold shrink-0">
                      副管理人
                    </span>
                  );
                }
                return null;
              })()}
              <span className="truncate max-w-[78px]">{p.anon ? '匿名' : p.author}</span>
              {p.isObOg && (
                <span className="font-bold text-[var(--kn-text-primary)] shrink-0">
                  · OB/OG
                </span>
              )}
              {p.isMine && (
                <span className="font-bold text-[var(--kn-text-primary)] shrink-0">
                  · 自分
                </span>
              )}
              <span>· {formatNoticeRelativeDate(p.createdAtIso || p.time, { now: liveNowMs })}</span>
              <button
                type="button"
                data-card-action-trigger="true"
                aria-label="投稿メニュー"
                onClick={(e) => {
                  e.stopPropagation();
                  setCardActionMenuId((cur) => (cur === p.id ? null : p.id));
                }}
                className="group relative ml-0.5 mr-2 w-7 h-7 rounded-full flex items-center justify-center text-[var(--kn-text-secondary)] shrink-0 after:absolute after:-inset-2 after:content-['']"
              >
                <span className="w-7 h-7 rounded-full group-hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center text-[15px] leading-none font-bold">
                  ⋮
                </span>
              </button>
            </div>
          </div>

          <h3 className="kn-readable mt-1 text-[15px] font-bold leading-[1.45]">{p.title}</h3>
          {p.courseTag && (
            <div className="mt-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveCourseTagFilter((cur) => (cur === p.courseTag ? null : p.courseTag!));
                  setHotPage(1);
                }}
                className={`inline-flex items-center text-[12px] font-medium border-b leading-tight pb-[1px] transition-colors smooth-tap ${
                  activeCourseTagFilter === p.courseTag
                    ? 'text-[var(--kn-brand)] border-[var(--kn-brand)] font-semibold'
                    : 'text-[var(--kn-text-secondary)] border-[var(--kn-border-subtle)] hover:text-[var(--kn-brand)]'
                }`}
              >
                #{p.courseTag}
              </button>
            </div>
          )}
          <p className="text-[14px] text-[var(--kn-text-secondary)] mt-1.5 line-clamp-2 whitespace-pre-line leading-[1.6]">
            {formatInlineBodyPreviewText(p.body)}
          </p>
          {p.images && p.images.length > 0 ? (
            <BoardFeedMediaStrip
              images={p.images}
              onSelectIndex={() => {
                void openPostWithGuestMetering(p);
              }}
            />
          ) : p.guestPreviewOnly && p.guestHasImage ? (
            <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)]">
              <AppIcon name="image" className="w-3.5 h-3.5 shrink-0" />
              <span>写真あり</span>
            </div>
          ) : null}
          <BoardExternalEmbedList
            embedUrl={p.embedUrl}
            body={p.body}
            compact
            maxCount={1}
          />
          <div className="mt-3 pt-2.5 border-t border-[var(--kn-border-subtle)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-4">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (
                    requireAuthForGuest(
                      '投稿へのいいね・保存・コメントには、在学生認証が必要です。',
                      '在学生認証が必要です'
                    )
                  ) {
                    return;
                  }
                  void hapticLight();
                  props.onTogglePostLike(p.id);
                }}
                className={`py-0.5 text-[12px] font-num smooth-tap inline-flex items-center gap-1.5 transition-colors ${
                  p.liked
                    ? 'font-bold text-[#F04452]'
                    : 'font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                <AppIcon
                  name={p.liked ? 'heartFilled' : 'heart'}
                  className={`w-3.5 h-3.5 shrink-0 ${
                    p.liked ? 'text-[#F04452]' : 'text-[var(--kn-text-secondary)]'
                  }`}
                />
                <span>{p.likes}</span>
              </button>
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--kn-text-secondary)]">
                <AppIcon name="messageOutline" className="w-3.5 h-3.5 shrink-0 text-[var(--kn-text-secondary)]" />
                <span className="font-num">{Math.max(p.comments.length, p.commentCount ?? 0)}</span>
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--kn-text-muted)] font-num">
                <span>閲覧 {getEffectivePostViews(p)}</span>
              </span>
            </div>
          </div>
            </>
          )}
        </article>
      )}

      {idx === 1 && <AdMobBannerPreview />}
    </React.Fragment>
  );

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
              <AppIcon name="chevronDown" className={`w-5 h-5 transition-transform ${drawerOpen ? 'rotate-180' : ''}`} />
            </button>
          </div>
        </div>

        {drawerOpen && (
          drawerTab === 'official' ? (
            <div className="anim-fade">
              <div className="grid grid-cols-2 gap-[1px] bg-[var(--kn-border-subtle)]">
                {officialDirectoryItems.map((b) => renderBoardDirectoryCell(b, false))}
                {officialDirectoryItems.length % 2 === 1 && <div className="bg-[var(--kn-surface)]" />}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-[1px] bg-[var(--kn-border-subtle)] anim-fade">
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
          )
        )}
      </div>

      {/* Campus Notices Header & Horizontal Swipeable Notices (Free Momentum Scroll, Chapter-Swipe Guarded) */}
      {(() => {
        const convenienceNoticeKinds = new Set([
          'cafeteria',
          'academic_calendar',
          'shuttle',
          'campus_life',
        ]);
        const stripNotices = [...props.notices]
          .filter((n) => {
            if (n.important) return true;
            if (n.noticeKind && convenienceNoticeKinds.has(n.noticeKind)) return false;
            return !/^【(?:学食|生協食堂|学年暦|学事予定|シャトルバス|連絡バス|学内バス|図書館|開館時間|学生生活|キャンパス案内)】/.test(
              n.title ?? ''
            );
          })
          .sort((a, b) => getHomeNoticeDisplayRank(a) - getHomeNoticeDisplayRank(b));

        const convSource = getCampusConvenienceSource(props.uni);
        const findShortcutNotice = (
          kind: 'cafeteria' | 'academic_calendar' | 'shuttle' | 'campus_life',
          fallbackRe: RegExp
        ) =>
          props.notices.find(
            (n) => n.noticeKind === kind || fallbackRe.test(`${n.tag ?? ''} ${n.title ?? ''}`)
          );

        const cafeteriaNotice = findShortcutNotice('cafeteria', /学食|食堂/);
        const calendarNotice = findShortcutNotice('academic_calendar', /学年暦|学事予定/);
        const shuttleNotice = findShortcutNotice('shuttle', /シャトルバス|連絡バス|学内バス/);
        const libraryNotice = findShortcutNotice('campus_life', /図書館|開館|学生生活|学内案内/);

        const openShortcut = (
          matched: NoticeItem | undefined,
          fallbackItem: NoticeItem
        ) => {
          setActiveNotice(matched ?? fallbackItem);
        };

        const convenienceShortcuts = [
          {
            id: 'cafeteria',
            emoji: '🍽️',
            label: '学食',
            urgent: false,
            onClick: () =>
              openShortcut(cafeteriaNotice, {
                id: `shortcut_cafeteria_${convSource.universityId}`,
                important: false,
                category: 'university',
                noticeKind: 'cafeteria',
                campusCode: 'cafeteria',
                tag: '学食',
                title: convSource.cafeteriaLabel,
                time: '本日の食堂',
                detail: '',
                sourceUrl: convSource.cafeteriaUrl,
              }),
          },
          {
            id: 'calendar',
            emoji: '📅',
            label: '学年暦',
            urgent: false,
            onClick: () =>
              openShortcut(calendarNotice, {
                id: `shortcut_calendar_${convSource.universityId}`,
                important: false,
                category: 'university',
                noticeKind: 'academic_calendar',
                campusCode: 'academic_calendar',
                tag: '学年暦',
                title: `${props.uni} 学年暦・学事日程`,
                time: '年間予定',
                detail: '公式学年暦から授業開始日・定期試験・休業期間を確認できます。',
                sourceUrl: convSource.calendarUrl,
              }),
          },
          {
            id: 'shuttle',
            emoji: '🚌',
            label: 'バス',
            urgent: Boolean(shuttleNotice?.important),
            onClick: () =>
              openShortcut(shuttleNotice, {
                id: `shortcut_shuttle_${convSource.universityId}`,
                important: false,
                category: 'university',
                noticeKind: 'shuttle',
                campusCode: 'shuttle',
                tag: convSource.hasDedicatedShuttle ? 'シャトルバス' : '路線バス',
                title: convSource.shuttleLabel,
                time: 'アクセス案内',
                detail: convSource.shuttleSummary,
                sourceUrl: convSource.shuttleUrl,
              }),
          },
          {
            id: 'library',
            emoji: '📚',
            label: '図書館',
            urgent: false,
            onClick: () =>
              openShortcut(libraryNotice, {
                id: `shortcut_library_${convSource.universityId}`,
                important: false,
                category: 'university',
                noticeKind: 'campus_life',
                campusCode: 'campus_life',
                tag: '図書館',
                title: `${props.uni} 図書館・利用案内`,
                time: '施設案内',
                detail: '公式ページから開館時間・休館日を確認できます。',
                sourceUrl: convSource.libraryUrl || convSource.officialRootUrl,
              }),
          },
        ];

        return (
          <>
            <div className="px-4 pt-1 pb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[15px] font-extrabold text-[var(--kn-text-primary)] tracking-[-0.02em]">キャンパスお知らせ</span>
                <span className="font-num text-[11px] font-bold px-1.5 py-0.5 rounded-full bg-[#E8F3FF] text-[#1B64DA] leading-none">
                  {stripNotices.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setNoticeFilterTab('all');
                  setAllNoticesOpen(true);
                }}
                className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-[#3182F6] hover:opacity-80 px-1.5 py-1 rounded-[var(--kn-radius-xs)] transition-opacity smooth-tap shrink-0"
              >
                <span>すべて見る</span>
                <AppIcon name="chevronRight" className="w-3.5 h-3.5" />
              </button>
            </div>
            <div
              ref={noticeScrollRef}
              data-no-chapter-swipe="edge"
              data-no-sheet-drag="true"
              onTouchStart={() => { hStripDidDragRef.current = false; }}
              onPointerDown={startHScrollDrag}
              onPointerMove={moveHScrollDrag}
              onPointerUp={endHScrollDrag}
              onPointerCancel={endHScrollDrag}
              onPointerLeave={endHScrollDrag}
              onLostPointerCapture={endHScrollDrag}
              onClickCapture={(e) => {
                if (hStripDidDragRef.current) {
                  e.preventDefault();
                  e.stopPropagation();
                  hStripDidDragRef.current = false;
                }
              }}
              style={{ WebkitOverflowScrolling: 'touch' }}
              className="px-3.5 pb-2.5 flex items-stretch gap-2.5 overflow-x-auto no-scrollbar touch-pan-x touch-pan-y cursor-grab active:cursor-grabbing"
            >
              {stripNotices.map((n) => {
          const fallbackRight = formatNoticeRelativeDate(n.publishedAtIso || n.time, { now: liveNowMs });
          const card = formatHomeNoticeSummaryCard(n, fallbackRight);
          const isShuttleCard =
            n.noticeKind === 'shuttle' || (!n.tag.includes('交通') && /シャトル|連絡バス|学内バス/.test(`${n.tag} ${n.title}`));
          const nextShuttleDep = isShuttleCard
            ? getNextShuttleDeparturesForUniversity({
                uniOrId: props.uni,
                campusName: props.assignedCampus,
                nowMs: liveNowMs,
                limit: 1,
              })[0]
            : undefined;
          const liveShuttleSub =
            nextShuttleDep && !nextShuttleDep.isServiceEnded && nextShuttleDep.nextDepartures[0]
              ? `次の発車目安 ${nextShuttleDep.nextDepartures[0].timeStr}（あと${nextShuttleDep.nextDepartures[0].waitMinutes}分）`
              : nextShuttleDep?.isServiceEnded
                ? '本日の運行目安は終了'
                : null;
          const cardSubtitleLines = liveShuttleSub ? [liveShuttleSub] : card.subtitleLines;
          const lineBudget = resolveNoticeCardLineBudget(card, 'strip');
          const isAlertNotice = isDisruptionNotice(n);
          const cleanTag = card.tag.replace(/^[★☆]\s*/, '');
          const isRedTag = isAlertNotice || cleanTag.includes('交通フォロー') || n.tag.includes('交通');
          return (
            <div
              key={n.id}
              onClick={() => setActiveNotice(n)}
              className="kn-toss-notice-card snap-start w-[272px] sm:w-[300px] shrink-0 px-4 py-3.5 cursor-pointer transition-transform duration-150 active:scale-[0.985] flex flex-col justify-between"
            >
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold tracking-[-0.01em] leading-none shrink-0 whitespace-nowrap ${
                      isRedTag ? 'bg-[#FFF0F1] text-[#F04452]' : 'bg-[#EDF4FF] text-[#1B64DA]'
                    }`}
                  >
                    {isAlertNotice ? (
                      <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[#F04452] shrink-0" />
                    ) : (
                      <span aria-hidden="true" className="native-emoji text-[12px] leading-none">
                        {resolveNoticeSpotEmoji(n.tag, n.title)}
                      </span>
                    )}
                    <span>{cleanTag}</span>
                  </span>
                  <span className="font-num text-[11px] font-medium text-[#8B95A1] min-w-0 truncate text-right">
                    {card.headerRight}
                  </span>
                </div>
                <div
                  className={`mt-2.5 text-[14px] font-extrabold tracking-[-0.02em] text-[var(--kn-text-primary)] leading-[1.36] [word-break:normal] [overflow-wrap:break-word] ${
                    card.isSummaryLayout
                      ? ''
                      : lineBudget.titleMaxLines === 1
                        ? 'line-clamp-1'
                        : 'line-clamp-2'
                  }`}
                >
                  {card.titleLines.map((line, i) => (
                    <span key={i} className={card.isSummaryLayout ? 'block truncate' : 'block'}>
                      {line}
                    </span>
                  ))}
                </div>
                {cardSubtitleLines.length > 0 && (
                  <p
                    className={`mt-1 text-[12px] font-medium text-[var(--kn-text-secondary)] leading-[1.4] [word-break:normal] [overflow-wrap:break-word] ${
                      card.isSummaryLayout
                        ? lineBudget.bodyMaxLines === 1
                          ? 'line-clamp-1'
                          : 'line-clamp-2'
                        : lineBudget.bodyMaxLines === 1
                          ? 'line-clamp-1'
                          : 'line-clamp-2'
                    }`}
                  >
                    {cardSubtitleLines.map((line, i) => (
                      <span
                        key={i}
                        className={cardSubtitleLines.length === 1 && (card.isSummaryLayout || Boolean(liveShuttleSub)) ? 'block truncate' : 'block'}
                      >
                        {line}
                      </span>
                    ))}
                  </p>
                )}
              </div>
              <div className="mt-2.5 text-[11.5px] leading-none font-semibold text-[#6B7684] flex items-center justify-end gap-0.5 shrink-0">
                <span>もっと見る</span>
                <AppIcon name="chevronRight" className="w-3.5 h-3.5 opacity-75" />
              </div>
            </div>
          );
        })}
            </div>
            <div className="px-3.5 pb-3 grid grid-cols-4 gap-1.5">
              {convenienceShortcuts.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={sc.onClick}
                  className="rounded-[16px] bg-[var(--kn-surface)] shadow-[0_2px_10px_-4px_rgba(25,31,40,0.06),0_1px_2px_rgba(25,31,40,0.025)] py-2.5 px-1.5 flex items-center justify-center gap-1 text-[11.5px] font-semibold text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] transition-colors smooth-tap truncate"
                >
                  <span aria-hidden="true" className="native-emoji text-[13px] leading-none shrink-0">
                    {sc.emoji}
                  </span>
                  <span className="truncate">{sc.label}</span>
                  {sc.urgent && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-status-danger)] shrink-0" />
                  )}
                </button>
              ))}
            </div>
          </>
        );
      })()}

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
          props.isLoadingFeed || homePull.refreshing ? (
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
      </div>
    </div>

    {/* Dedicated Board Room Overlay (DCInside + Everytime Anonymity System) */}
      {activeBoardRoom && (
        <ModalPortal>
          <div
            ref={roomPull.containerRef}
            {...roomPull.handlers}
            className="absolute inset-0 z-40 bg-[var(--kn-bg)] flex flex-col overflow-hidden anim-slide"
          >
            <PullToRefreshIndicator
              indicatorRef={roomPull.indicatorRef}
              pullPx={roomPull.pullPx}
              refreshing={roomPull.refreshing}
              armed={roomPull.armed}
              safeTop
            />
            <div
              ref={roomPull.contentRef}
              style={roomPull.contentStyle}
              className={`relative z-10 flex-1 min-h-0 flex flex-col ${roomPull.contentClassName}`}
            >
            <header className="glass-bar min-h-[52px] px-4 py-2.5 border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  onClick={() => setActiveBoardRoom(null)}
                  aria-label="ホームへ戻る"
                  className="w-11 h-11 rounded-full hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center text-[var(--kn-text-primary)] shrink-0 smooth-tap"
                >
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="15 18 9 12 15 6" />
                  </svg>
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h2 className="kn-title truncate">{activeBoardRoom}</h2>
                    {miniMetaMap[activeBoardRoom]?.visibility === 'private' && (
                      <span className="px-1.5 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] shrink-0">
                        非公開
                      </span>
                    )}
                    {miniMetaMap[activeBoardRoom]?.memberOnly && (
                      <span className="px-1.5 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] shrink-0">
                        メンバー制
                      </span>
                    )}
                  </div>
                  {miniMetaMap[activeBoardRoom] && (
                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap text-[12px] text-[var(--kn-text-secondary)]">
                      <span className="font-medium truncate max-w-[130px]">
                        管理人 {miniMetaMap[activeBoardRoom].managerName}
                      </span>
                      {(miniMetaMap[activeBoardRoom].subManagerNames?.length ?? 0) > 0 && (
                        <span className="px-1.5 py-0.5 kn-tag kn-chat-sub-manager shrink-0">
                          副管理人 {miniMetaMap[activeBoardRoom].subManagerNames?.length}
                        </span>
                      )}
                      <span className="truncate">
                        · {miniMetaMap[activeBoardRoom].category}
                      </span>
                    </div>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {miniMetaMap[activeBoardRoom] && (
                  <button
                    type="button"
                    onClick={() => setShowMiniManager(true)}
                    className="px-2.5 py-1.5 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[11px] font-bold whitespace-nowrap transition-colors smooth-tap"
                  >
                    管理・情報
                  </button>
                )}
                {activeBoardMeta && (
                  <button
                    onClick={() => props.onToggleBoardFav(activeBoardMeta.id)}
                    aria-label="お気に入り切替"
                    className={`w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[15px] flex items-center justify-center transition-colors smooth-tap ${
                      activeBoardMeta.fav ? 'text-[#FE9800]' : 'text-[var(--kn-text-muted)]'
                    }`}
                  >
                    ★
                  </button>
                )}
                {canPostInMiniBoard(miniMetaMap[activeBoardRoom], miniActorId, props.isMasterUser, props.nickname) ? (
                  <button
                    onClick={() => {
                      const targetDir = props.boardDirectory.find((b) => b.name === activeBoardRoom);
                      if (props.isGuest && (!isGuestWritableBoardName(activeBoardRoom) || targetDir?.minor)) {
                        props.onRequireAuthGate?.(
                          `「${activeBoardRoom}」への投稿には在学生認証が必要です。`,
                          '在学生認証が必要です'
                        );
                        return;
                      }
                      if (!props.isGuest && props.provisionalReadOnly) {
                        props.onOpenAcJpUpgrade?.(
                          '仮登録の期限が過ぎたため閲覧専用となっています。大学メール（.ac.jp）を連携して本認証を完了してください。'
                        );
                        return;
                      }
                      if (!props.isGuest && activeBoardRoom === 'フリマ・譲ります' && !canPostFleaMarket(props.verificationTier)) {
                        props.onOpenAcJpUpgrade?.(
                          'フリマ・譲渡掲示板への出品は、大学メール（.ac.jp）の本認証完了後にご利用いただけます。'
                        );
                        return;
                      }
                      if (props.isGuest) {
                        setComposeAnon(true);
                        setComposeHdMode(false);
                      }
                      setComposeBoard(activeBoardRoom);
                      setShowCompose(true);
                    }}
                    className="px-3.5 py-1.5 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold whitespace-nowrap transition-colors smooth-tap"
                  >
                    {activeBoardRoom === 'フリマ・譲ります' ? '+ 出品' : '+ 投稿'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowMiniManager(true)}
                    className="px-3 py-1.5 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold whitespace-nowrap transition-colors smooth-tap"
                  >
                    {miniMetaMap[activeBoardRoom]?.bannedAuthorNames?.includes((props.nickname || '').trim())
                      ? '制限中'
                      : '参加申請'}
                  </button>
                )}
              </div>
            </header>

            <div className="px-4 py-2.5 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] flex items-center gap-2 shrink-0">
              <input
                type="text"
                value={boardSearch}
                onChange={(e) => setBoardSearch(e.target.value)}
                placeholder={activeBoardRoom === 'フリマ・譲ります' ? '商品名・キーワードで検索' : `${activeBoardRoom}内を検索`}
                className="kn-input flex-1 min-w-0 h-9 px-3 text-[13px]"
              />
              <div className="flex items-center gap-0.5 bg-[var(--kn-surface-subtle)] p-0.5 rounded-[var(--kn-radius-sm)] shrink-0">
                <button
                  onClick={() => setBoardSort('latest')}
                  className={`px-2.5 py-1 rounded-[var(--kn-radius-xs)] text-[11px] transition-colors ${
                    boardSort === 'latest'
                      ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] font-bold shadow-[var(--kn-shadow-xs)]'
                      : 'font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                  }`}
                >
                  新着
                </button>
                <button
                  data-tutorial-target="tutorial-board-sort"
                  onClick={() => setBoardSort('popular')}
                  className={`px-2.5 py-1 rounded-[var(--kn-radius-xs)] text-[11px] transition-colors smooth-tap ${
                    boardSort === 'popular'
                      ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] font-bold shadow-[var(--kn-shadow-xs)]'
                      : 'font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                  }`}
                >
                  人気
                </button>
              </div>
            </div>

            <div
              ref={boardRoomScrollRef}
              onScroll={(e) => {
                const next = e.currentTarget.scrollTop > 220;
                if (next !== showScrollTopRef.current) {
                  showScrollTopRef.current = next;
                  setShowScrollTop(next);
                }
              }}
              className={`relative flex-1 overflow-y-auto no-scrollbar ${
                activeBoardRoom === 'フリマ・譲ります'
                  ? 'bg-[var(--kn-surface)] px-0 pt-0 pb-6'
                  : 'bg-[var(--kn-bg)] px-3.5 pt-2.5 pb-3.5'
              }`}
            >
              <div
                className={
                  activeBoardRoom === 'フリマ・譲ります'
                    ? 'divide-y divide-[var(--kn-border-subtle)] min-h-full'
                    : 'space-y-3 min-h-full'
                }
              >
              {activeCourseTagFilter && (
                <div className="px-3 py-2 kn-section-card flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--kn-text-primary)] truncate">
                    <span className="text-[var(--kn-brand)] font-semibold">#{activeCourseTagFilter}</span> で絞り込み中
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveCourseTagFilter(null)}
                    className="text-[12px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] shrink-0 smooth-tap"
                  >
                    解除
                  </button>
                </div>
              )}
              {!canReadMiniBoardPosts(miniMetaMap[activeBoardRoom], miniActorId, props.isMasterUser) ? (
                <EmptyStateCard
                  borderless
                  emoji="🔒"
                  title="メンバー限定の非公開ミニ板です"
                  description="投稿を閲覧するには、マネージャーからのメンバー承認が必要です"
                  action={
                    <button
                      type="button"
                      onClick={() => setShowMiniManager(true)}
                      className="kn-btn-primary px-4 py-2 text-[12px] smooth-tap"
                    >
                      参加申請・詳細を開く
                    </button>
                  }
                />
              ) : roomPosts.length === 0 ? (
                props.isLoadingFeed || roomPull.refreshing ? (
                  showRoomFeedSkeleton ? <SkeletonLoader variant="board" /> : null
                ) : (
                <EmptyStateCard
                  borderless
                  emoji="📝"
                  title={bq ? `「${boardSearch}」に一致する投稿がありません` : 'まだ投稿がありません'}
                  action={
                    <div className="flex items-center justify-center gap-2">
                      {bq && (
                        <button
                          type="button"
                          onClick={() => setBoardSearch('')}
                          className="kn-btn-secondary px-3.5 py-2 text-[12px] smooth-tap"
                        >
                          検索クリア
                        </button>
                      )}
                      <button
                        onClick={() => {
                          const targetDir = props.boardDirectory.find((b) => b.name === activeBoardRoom);
                          if (props.isGuest && (!isGuestWritableBoardName(activeBoardRoom) || targetDir?.minor)) {
                            props.onRequireAuthGate?.(
                              `「${activeBoardRoom}」への投稿には在学生認証が必要です。`,
                              '在学生認証が必要です'
                            );
                            return;
                          }
                          if (!props.isGuest && props.provisionalReadOnly) {
                        props.onOpenAcJpUpgrade?.(
                          '仮登録の期限が過ぎたため閲覧専用となっています。大学メール（.ac.jp）を連携して本認証を完了してください。'
                        );
                        return;
                      }
                      if (!props.isGuest && activeBoardRoom === 'フリマ・譲ります' && !canPostFleaMarket(props.verificationTier)) {
                        props.onOpenAcJpUpgrade?.(
                          'フリマ・譲渡掲示板への出品は、大学メール（.ac.jp）の本認証完了後にご利用いただけます。'
                        );
                        return;
                      }
                      if (props.isGuest) {
                            setComposeAnon(true);
                            setComposeHdMode(false);
                          }
                          setComposeBoard(activeBoardRoom);
                          setShowCompose(true);
                        }}
                        className="kn-btn-primary px-4 py-2 text-[12px] smooth-tap"
                      >
                        最初の投稿を作成
                      </button>
                    </div>
                  }
                />
                )
              ) : (
                <div
                  ref={roomPostsWrapperRef}
                  className="space-y-3"
                  style={
                    roomPostsTopSpacerPx > 0 || roomPostsBottomSpacerPx > 0
                      ? { paddingTop: roomPostsTopSpacerPx, paddingBottom: roomPostsBottomSpacerPx }
                      : undefined
                  }
                >
                  {renderedRoomPosts.map((p, idx) => (
                    <div key={p.id} ref={measureRoomPostRowRef(roomPostsStartIdx + idx)}>
                      {renderPostCard(p, roomPostsStartIdx + idx, false)}
                    </div>
                  ))}
                  {hasMoreRoomPosts && <div ref={roomPostsSentinelRef} className="h-6" aria-hidden="true" />}
                </div>
              )}
              {showScrollTop && (
                <button
                  type="button"
                  onClick={() => boardRoomScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
                  className="sticky bottom-2 ml-auto block px-3.5 py-1.5 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold shadow-[var(--kn-shadow-sm)] smooth-tap"
                >
                  ↑ トップへ
                </button>
              )}
              </div>
            </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Create / Manage Minor Board Modal (DCInside-style 2-step system) */}
      {showMiniModal && (
        <MiniBoardApplyModal
          initialName={miniBoardInitialName}
          existingBoards={props.boardDirectory}
          applications={miniApps}
          actorId={miniActorId}
          actorName={props.nickname || '在学生'}
          isMasterUser={props.isMasterUser}
          onSubmitApplication={(draft: MiniBoardApplicationDraft, options?: { instantApprove?: boolean }) => {
            const cleanName = draft.name.trim();
            const cleanSlug = (draft.slug ?? '').trim().toLowerCase() || `mini-${Date.now().toString(36)}`;
            const nowIso = new Date().toISOString();
            // DCInside Mini-Gallery model: any student can open a mini-board immediately (no admin approval gate)
            const appId = `mb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            const record: MiniBoardApplicationRecord = {
              id: appId,
              universityName: props.uni,
              applicantId: miniActorId,
              applicantName: props.nickname || '在学生',
              visibility: draft.visibility ?? 'public',
              memberOnly: draft.memberOnly,
              privateMemberView: Boolean(draft.privateMemberView),
              name: cleanName,
              description: draft.description.trim(),
              slug: cleanSlug,
              category: draft.category,
              reason: draft.reason.trim(),
              status: 'approved',
              createdAt: nowIso,
              reviewedAt: nowIso,
              boardId: `bm_${Date.now()}`,
            };
            const nextApps = [record, ...miniApps];
            saveMiniBoardApplications(props.uni, nextApps);
            setMiniApps(nextApps);

            const meta: MiniBoardMetaRecord = {
              boardId: record.boardId,
              name: cleanName,
              slug: cleanSlug,
              description: record.description,
              category: record.category,
              visibility: record.visibility,
              memberOnly: record.memberOnly,
              privateMemberView: record.privateMemberView,
              managerId: miniActorId,
              managerName: props.nickname || '在学生',
              subManagerIds: [],
              memberIds: [miniActorId],
              pendingMemberRequests: [],
              createdAt: nowIso,
            };
            const nextMap = { ...miniMetaMap, [cleanName]: meta };
            saveMiniBoardMetaMap(props.uni, nextMap);
            setMiniMetaMap(nextMap);
            props.onCreateMiniBoard(cleanName, meta);
            setShowMiniModal(false);
            return { ok: true, openedImmediately: true };
          }}
          onOpenBoardRoom={openBoardRoom}
          onToast={props.onToast}
          onClose={() => setShowMiniModal(false)}
        />
      )}

      {showMiniManager && activeBoardRoom && miniMetaMap[activeBoardRoom] && (
        <MiniBoardManagerModal
          boardName={activeBoardRoom}
          meta={miniMetaMap[activeBoardRoom]}
          actorId={miniActorId}
          actorName={props.nickname || '在学生'}
          actorFaculty={props.faculty}
          isMasterUser={props.isMasterUser}
          onUpdateMeta={(nextMeta, renamedFrom) => {
            const nextMap = { ...miniMetaMap };
            if (renamedFrom && renamedFrom !== nextMeta.name) {
              delete nextMap[renamedFrom];
              nextMap[nextMeta.name] = nextMeta;
              saveMiniBoardMetaMap(props.uni, nextMap);
              setMiniMetaMap(nextMap);
              const nextApps = miniApps.map((a) =>
                a.slug === nextMeta.slug ? { ...a, name: nextMeta.name } : a
              );
              saveMiniBoardApplications(props.uni, nextApps);
              setMiniApps(nextApps);
              props.onRenameMiniBoard?.(renamedFrom, nextMeta.name);
              setActiveBoardRoom(nextMeta.name);
            } else {
              nextMap[activeBoardRoom] = nextMeta;
              saveMiniBoardMetaMap(props.uni, nextMap);
              setMiniMetaMap(nextMap);
            }
          }}
          onToast={props.onToast}
          onClose={() => setShowMiniManager(false)}
        />
      )}

      {/* All Campus Notices & Convenience Info Filter Sheet */}
      {allNoticesOpen && (
        <ModalPortal>
          <div ref={allNoticesSheet.overlayRef} className={getExpandableSheetOverlayClass(allNoticesSheet.isFullscreen, 'z-50')}>
            <div onClick={allNoticesSheet.animateClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
            <div
              ref={allNoticesSheet.sheetRef}
              {...allNoticesSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(allNoticesSheet.isFullscreen, allNoticesSheet.hasSheetInteracted, 'h-[78dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
                allNoticesSheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
              }`}
            >
              <div
                ref={allNoticesSheet.headerDragZoneRef}
                {...allNoticesSheet.headerHandlers}
                className="px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={allNoticesSheet.grabberProps} isFullscreen={allNoticesSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="kn-title">キャンパスお知らせ・学内ガイド</h3>
                  </div>
                  <button
                    type="button"
                    onClick={allNoticesSheet.animateClose}
                    aria-label="閉じる"
                    className="w-11 h-11 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
                <div
                  {...noticeFilterDrag.handlers}
                  className="-mx-4 px-4 mt-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar cursor-grab active:cursor-grabbing select-none"
                >
                  {HOME_NOTICE_FILTER_TABS.map((tab) => {
                    const count = props.notices.filter((n) => matchesHomeNoticeFilterTab(n, tab.id)).length;
                    const active = noticeFilterTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setNoticeFilterTab(tab.id)}
                        className={`px-3 py-1.5 rounded-full text-[12px] font-bold shrink-0 inline-flex items-center gap-1 transition-colors smooth-tap ${
                          active
                            ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                            : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                        }`}
                      >
                        {tab.emoji && <span aria-hidden="true" className="native-emoji text-[12px]">{tab.emoji}</span>}
                        <span>{tab.label}</span>
                        <span className="font-num text-[11px] opacity-80">{count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div ref={allNoticesSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-4 safe-sheet-pb space-y-2.5">
                {(() => {
                  const list = [...props.notices]
                    .filter((n) => matchesHomeNoticeFilterTab(n, noticeFilterTab))
                    .sort((a, b) => getHomeNoticeDisplayRank(a) - getHomeNoticeDisplayRank(b));
                  if (list.length === 0) {
                    return (
                      <div className="kn-card-subtle py-10 px-4 text-center text-[13px] text-[var(--kn-text-secondary)]">
                        お知らせはまだありません
                      </div>
                    );
                  }
                  return list.map((n) => {
                    const fallbackRight = formatNoticeRelativeDate(n.publishedAtIso || n.time, { now: liveNowMs });
                    const card = formatHomeNoticeSummaryCard(n, fallbackRight);
                    const lineBudget = resolveNoticeCardLineBudget(card, 'list');
                    const tagColorClass = isUrgentNoticeTag(n)
                      ? 'text-[var(--kn-status-danger)]'
                      : 'text-[var(--kn-brand)]';
                    return (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => setActiveNotice(n)}
                        className="kn-section-card w-full text-left px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] transition-colors smooth-tap space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold ${tagColorClass}`}>
                            <span aria-hidden="true" className="native-emoji text-[12px] leading-none">
                              {resolveNoticeSpotEmoji(n.tag, n.title)}
                            </span>
                            <span>{card.tag}</span>
                          </span>
                          <span className="font-num text-[11px] text-[var(--kn-text-muted)] truncate">
                            {card.headerRight}
                          </span>
                        </div>
                        <div
                          className={`text-[13.5px] font-bold text-[var(--kn-text-primary)] leading-[1.32] ${
                            lineBudget.titleMaxLines === 1 ? 'line-clamp-1' : 'line-clamp-2'
                          }`}
                        >
                          {card.titleLines.join(' ')}
                        </div>
                        {card.subtitleLines.length > 0 && (
                          <p
                            className={`text-[11.5px] text-[var(--kn-text-secondary)] leading-[1.35] ${
                              lineBudget.bodyMaxLines === 1 ? 'line-clamp-1' : 'line-clamp-2'
                            }`}
                          >
                            {card.subtitleLines.join(' ')}
                          </p>
                        )}
                      </button>
                    );
                  });
                })()}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Expandable Notice Detail Modal (Swipe up Fullscreen / Down Close) */}
      {activeNotice && (() => {
        const currentNotice = props.notices.find((n) => n.id === activeNotice.id) ?? activeNotice;
        return (
        <ModalPortal>
          <div ref={noticeSheet.overlayRef} className={getExpandableSheetOverlayClass(noticeSheet.isFullscreen, 'z-50')}>
            <div onClick={noticeSheet.animateClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
            <div
              ref={noticeSheet.sheetRef}
              {...noticeSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(noticeSheet.isFullscreen, noticeSheet.hasSheetInteracted, 'h-[76dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
                noticeSheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
              }`}
            >
              <div
                ref={noticeSheet.headerDragZoneRef}
                {...noticeSheet.headerHandlers}
                className="px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={noticeSheet.grabberProps} isFullscreen={noticeSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--kn-text-primary)] truncate">
                    <span aria-hidden="true" className="native-emoji text-[13px] leading-none shrink-0">
                      {resolveNoticeSpotEmoji(currentNotice.tag, currentNotice.title)}
                    </span>
                    <span className={`${isUrgentNoticeTag(currentNotice) ? 'text-[var(--kn-status-danger)]' : 'text-[var(--kn-brand)]'} shrink-0`}>{currentNotice.tag}</span>
                    <span className="text-[var(--kn-text-tertiary)] shrink-0">·</span>
                    <span className="truncate font-semibold text-[var(--kn-text-secondary)]">
                      {formatNoticeRelativeDate(currentNotice.publishedAtIso || currentNotice.time, { now: liveNowMs })}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={noticeSheet.animateClose}
                    aria-label="閉じる"
                    className="w-11 h-11 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div ref={noticeSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-4 safe-sheet-pb space-y-4">
                {(() => {
                  const enriched = currentNotice.sourceUrl ? enrichedNoticeMap[currentNotice.sourceUrl] : undefined;
                  const isCafeteriaNotice =
                    currentNotice.noticeKind === 'cafeteria' || currentNotice.tag === '学食';
                  const isShuttleNotice =
                    currentNotice.noticeKind === 'shuttle' ||
                    (!currentNotice.tag.includes('交通') &&
                      (currentNotice.tag.includes('バス') || /シャトル|連絡バス|学内バス/.test(currentNotice.title)));
                  const fullTitleRaw = enriched?.title || currentNotice.title;
                  const fullTitle = isCafeteriaNotice
                    ? fullTitleRaw.replace(/^【(?:学食|生協食堂)】\s*/, '').trim() || fullTitleRaw
                    : isShuttleNotice
                      ? fullTitleRaw
                          .replace(/^【(?:シャトルバス|連絡バス|学内バス)】\s*/, '')
                          .replace(/（(?:平日|土曜|日曜・祝日|休日)ダイヤ）/g, '')
                          .trim() || fullTitleRaw
                      : fullTitleRaw;
                  const rawDetail = (enriched?.detail || currentNotice.detail || '').replace(/\s+/g, ' ').trim();
                  const isGenericCafeteriaFallback =
                    isCafeteriaNotice && /公式生協ページで確認できます/.test(rawDetail);
                  const hasStructuredCafeteriaMenus =
                    isCafeteriaNotice &&
                    Boolean(
                      normalizeCafeteriaNoticePayload(currentNotice.metadata)?.halls.some(
                        (h) => h.items.length > 0
                      )
                    );
                  const isConvenienceNotice =
                    isCafeteriaNotice ||
                    currentNotice.noticeKind === 'academic_calendar' ||
                    currentNotice.noticeKind === 'shuttle' ||
                    currentNotice.noticeKind === 'campus_life';
                  const isUniversityOrAcademic =
                    !isConvenienceNotice &&
                    (currentNotice.category === 'university' ||
                      currentNotice.tag.includes('大学') ||
                      currentNotice.tag === '重要');
                  const hasDistinctBody = rawDetail.length > 0 && rawDetail !== fullTitle.trim();
                  const rawFullDetail = enriched?.detail || currentNotice.detail || '';
                  const cleanedShuttleDetail = isShuttleNotice
                    ? rawFullDetail
                        .split(/\r?\n/)
                        .filter((line) => !/^本日の運行区分目安\s*[:：]/.test(line.trim()))
                        .join('\n')
                        .trim()
                    : rawFullDetail;
                  const excerptDetail = hasStructuredCafeteriaMenus || isGenericCafeteriaFallback
                    ? ''
                    : isUniversityOrAcademic
                      ? hasDistinctBody
                        ? rawDetail.length > 100
                          ? `${rawDetail.slice(0, 100)}…`
                          : rawDetail
                        : ''
                      : cleanedShuttleDetail;
                  const isLoadingDetail = Boolean(
                    currentNotice.sourceUrl && noticeDetailLoadingUrl === currentNotice.sourceUrl
                  );
                  return (
                    <div>
                      <h3 className="kn-readable text-[16px] font-bold leading-[1.4]">{fullTitle}</h3>
                      {isLoadingDetail ? (
                        <SkeletonLoader variant="noticeDetail" />
                      ) : excerptDetail ? (
                        <p className="text-[13px] text-[var(--kn-text-secondary)] mt-2.5 leading-[1.65] whitespace-pre-line">
                          {excerptDetail}
                        </p>
                      ) : null}
                    </div>
                  );
                })()}

                {(currentNotice.noticeKind === 'cafeteria' || currentNotice.tag === '学食') && (
                  <CafeteriaNoticeInteractivePanel
                    uni={props.uni}
                    userId={props.userId}
                    assignedCampus={props.assignedCampus}
                    isGuest={props.isGuest}
                    notice={currentNotice}
                    cafeteriaPrefs={props.cafeteriaPrefs ?? DEFAULT_CAFETERIA_USER_PREFS}
                    onChangeCafeteriaPrefs={props.onChangeCafeteriaPrefs}
                    onRequireAuthGate={props.onRequireAuthGate}
                    onToast={props.onToast}
                  />
                )}

                {(currentNotice.noticeKind === 'shuttle' ||
                  currentNotice.tag.includes('バス') ||
                  /シャトル|連絡バス|学内バス/.test(currentNotice.title)) && (
                  <ShuttleTimetablePanel
                    uni={props.uni}
                    campusName={props.assignedCampus}
                  />
                )}

                {(currentNotice.category === 'transit' || currentNotice.tag.includes('交通')) && (
                  (() => {
                    const uniMeta = getUniversityMeta(props.uni);
                    const focusCamp =
                      (props.assignedCampus && uniMeta.campuses.find((c) => c.name === props.assignedCampus)) ??
                      uniMeta.campuses[0];
                    if (!focusCamp) return null;
                    const campStations = Array.from(
                      new Set([focusCamp.station, ...(focusCamp.nearbyStations ?? [])].filter(Boolean))
                    );
                    const campLines = Array.from(new Set((focusCamp.railLines ?? []).filter(Boolean)));
                    const favStations = props.favoriteStations ?? [];
                    const favLines = props.favoriteLines ?? [];
                    const totalFavs = favStations.length + favLines.length;
                    return (
                      <div className="kn-card-subtle p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                                お気に入り駅・路線
                              </span>
                              <span className="crayon-yellow-badge px-2 py-0.5 kn-tag">
                                {focusCamp.name}
                              </span>
                              {totalFavs > 0 && (
                                <span className="font-num px-2 py-0.5 kn-tag kn-transit-star">
                                  ★ {totalFavs}件
                                </span>
                              )}
                            </div>
                          </div>
                          {props.onRefreshTransit && (
                            <button
                              type="button"
                              disabled={transitRefreshing}
                              onClick={() => {
                                setTransitRefreshing(true);
                                Promise.resolve(props.onRefreshTransit?.()).finally(() => {
                                  setTransitRefreshing(false);
                                });
                              }}
                              className="px-3 py-1.5 kn-control bg-[var(--kn-surface)] text-[11px] font-bold text-[var(--kn-text-primary)] shrink-0 smooth-tap"
                            >
                              {transitRefreshing ? '更新中...' : '更新'}
                            </button>
                          )}
                        </div>

                        <div className="space-y-2 pt-2.5 border-t border-[var(--kn-border-subtle)]">
                          <div className="text-[11px] font-bold text-[var(--kn-text-secondary)] flex items-center gap-1">
                            <AppIcon name="pinOutline" className="w-3.5 h-3.5 text-[var(--kn-text-primary)]" />
                            <span>利用駅</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {campStations.map((st) => {
                              const activeFav = favStations.includes(st);
                              return (
                                <button
                                  key={`${focusCamp.code}_st_${st}`}
                                  type="button"
                                  onClick={() => {
                                    if (activeFav) {
                                      props.onToggleFavoriteStation?.(st);
                                    } else {
                                      setPendingTransitAdd({ kind: 'station', value: st });
                                    }
                                  }}
                                  className={`px-3 py-1 kn-control text-[11px] font-semibold smooth-tap inline-flex items-center gap-1 transition-colors ${
                                    activeFav
                                      ? 'kn-transit-star'
                                      : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                                  }`}
                                >
                                  <AppIcon name="star" className={`w-3 h-3 ${activeFav ? '' : 'text-[var(--kn-text-muted)]'}`} />
                                  <span>{st}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="space-y-2 pt-2.5 border-t border-[var(--kn-border-subtle)]">
                          <div className="text-[11px] font-bold text-[var(--kn-text-secondary)] flex items-center gap-1">
                            <AppIcon name="train" className="w-3.5 h-3.5 text-[var(--kn-text-primary)]" />
                            <span>対象路線</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {campLines.map((ln) => {
                              const activeFav = favLines.includes(ln);
                              return (
                                <button
                                  key={`${focusCamp.code}_ln_${ln}`}
                                  type="button"
                                  onClick={() => {
                                    if (activeFav) {
                                      props.onToggleFavoriteLine?.(ln);
                                    } else {
                                      setPendingTransitAdd({ kind: 'line', value: ln });
                                    }
                                  }}
                                  className={`px-3 py-1 kn-control text-[11px] font-semibold smooth-tap inline-flex items-center gap-1 transition-colors ${
                                    activeFav
                                      ? 'kn-transit-star'
                                      : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                                  }`}
                                >
                                  <AppIcon name="star" className={`w-3 h-3 ${activeFav ? '' : 'text-[var(--kn-text-muted)]'}`} />
                                  <span>{ln}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {props.onAddCustomTransitFavorite && (
                          <div className="pt-2.5 border-t border-[var(--kn-border-subtle)] flex items-center gap-2">
                            <input
                              type="text"
                              value={customTransitInput}
                              onChange={(e) => setCustomTransitInput(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key !== 'Enter') return;
                                e.preventDefault();
                                const clean = customTransitInput.trim();
                                if (!clean) return;
                                setPendingTransitAdd({
                                  kind: clean.endsWith('駅') ? 'station' : 'line',
                                  value: clean,
                                });
                              }}
                              placeholder="駅・路線を追加"
                              className="flex-1 min-w-0 bg-[var(--kn-surface)] kn-control px-3.5 py-2 text-[12px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--kn-border-focus)]"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const clean = customTransitInput.trim();
                                if (!clean) return;
                                setPendingTransitAdd({
                                  kind: clean.endsWith('駅') ? 'station' : 'line',
                                  value: clean,
                                });
                              }}
                              className="px-3.5 py-2 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 kn-press"
                            >
                              追加
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()
                )}

                {(() => {
                  const rawPortalUrl = currentNotice.sourceUrl?.trim();
                  const fallbackUniUrl =
                    currentNotice.category === 'university' || currentNotice.tag.includes('大学')
                      ? getUniversityMeta(props.uni).syllabusUrl
                      : null;
                  const targetUrl =
                    rawPortalUrl && /^https?:\/\//i.test(rawPortalUrl)
                      ? rawPortalUrl
                      : fallbackUniUrl && /^https?:\/\//i.test(fallbackUniUrl)
                        ? fallbackUniUrl
                        : null;
                  const hasCourseAction = Boolean(
                    props.onApplyNoticeCourseStatus &&
                      ((currentNotice.matchedCourseId && currentNotice.noticeAction) ||
                        (currentNotice.category === 'course' &&
                          !currentNotice.id.startsWith('fallback_course_summary_') &&
                          !currentNotice.id.startsWith('local_course_absence_')) ||
                        (currentNotice.category === 'university' &&
                          /(?:休講|補講|教室変更|講義室変更)/.test(`${currentNotice.title} ${currentNotice.detail}`)))
                  );
                  if (!targetUrl && !hasCourseAction) return null;
                  return (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {hasCourseAction && (
                        <button
                          type="button"
                          onClick={() => {
                            const target = currentNotice;
                            setActiveNotice(null);
                            props.onApplyNoticeCourseStatus?.(target);
                          }}
                          className="flex-1 min-w-[150px] h-11 px-4 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors smooth-tap"
                        >
                          {currentNotice.noticeAction === 'cancelled'
                            ? '時間割に休講を反映'
                            : currentNotice.noticeAction === 'makeup'
                              ? '時間割に補講を反映'
                              : currentNotice.noticeAction === 'room_change'
                                ? '教室変更を時間割に反映'
                                : '時間割に反映'}
                        </button>
                      )}
                      {targetUrl && (
                        <a
                          href={targetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`flex-1 min-w-[150px] h-11 px-4 rounded-[var(--kn-radius-md)] text-[13px] font-bold flex items-center justify-center transition-colors smooth-tap ${
                            hasCourseAction
                              ? 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)]'
                              : 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
                          }`}
                        >
                          {currentNotice.category === 'transit'
                            ? '運行情報サイトを見る ↗'
                            : currentNotice.noticeKind === 'cafeteria'
                              ? '生協・食堂ページを見る ↗'
                              : currentNotice.noticeKind === 'academic_calendar'
                                ? '公式学年暦を開く ↗'
                                : currentNotice.noticeKind === 'shuttle'
                                  ? 'バス・アクセス案内を開く ↗'
                                  : currentNotice.noticeKind === 'campus_life'
                                    ? '公式ページを開く ↗'
                                    : '大学サイトを開く ↗'}
                        </a>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        </ModalPortal>
        );
      })()}

      {/* Compose Post Modal — Dedicated Native Marketplace Form for Furima, Standard Board Editor Otherwise */}
      {showCompose && (
        <ModalPortal>
          <div ref={composeSheet.overlayRef} className="fixed inset-0 z-[100] bg-[var(--kn-surface)]">
            <input
              ref={composeImageInputRef}
              type="file"
              accept={UNIVERSAL_IMAGE_ACCEPT}
              multiple
              disabled={composeImages.length >= effectiveMaxBoardImages}
              onChange={(e) => {
                handleSelectComposeImages(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <input
              ref={composeCameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              disabled={composeImages.length >= effectiveMaxBoardImages}
              onChange={(e) => {
                handleSelectComposeImages(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            {composeBoard === 'フリマ・譲ります' ? (() => {
              const currentPrice = normalizeFleaPrice(composeFleaPriceInput);
              const isFreeSelected = currentPrice === 0;
              const formattedDisplayPrice =
                composeFleaPriceInput === ''
                  ? ''
                  : Number.parseInt(composeFleaPriceInput, 10).toLocaleString('ja-JP');
              return (
                <div
                  ref={composeSheet.sheetRef}
                  data-editor="flea"
                  {...composeSheet.bodyHandlers}
                  className="absolute inset-0 flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden bg-[var(--kn-surface)] text-[var(--kn-text-primary)]"
                >
                  {/* Native Centered Marketplace Header */}
                  <header
                    ref={composeSheet.headerDragZoneRef}
                    {...composeSheet.headerHandlers}
                    className="px-3 pt-[calc(var(--sat)+8px)] pb-2.5 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] grid grid-cols-[44px_1fr_44px] items-center shrink-0 select-none"
                  >
                    <button
                      type="button"
                      aria-label="投稿を閉じる"
                      onClick={closeComposeWithCleanup}
                      className="w-10 h-10 rounded-full text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center smooth-tap"
                    >
                      <AppIcon name="close" className="w-5 h-5" />
                    </button>
                    <h3 className="text-center text-[16px] font-bold tracking-[-0.015em] text-[var(--kn-text-primary)]">
                      出品
                    </h3>
                    <span aria-hidden="true" />
                  </header>

                  {/* Scrollable Native Hairline Form */}
                  <div
                    ref={composeSheet.scrollRef}
                    className="flex-1 min-h-0 overflow-y-auto no-scrollbar bg-[var(--kn-surface)] px-5 pb-6 divide-y divide-[var(--kn-border-subtle)]"
                  >
                    {/* 1. Top Photo Strip (Mercari / Karrot Standard) */}
                    <div className="py-4">
                      <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar">
                        {composeImages.length < effectiveMaxBoardImages && (
                          <button
                            type="button"
                            aria-label="写真を選択"
                            onClick={() => composeImageInputRef.current?.click()}
                            className="w-[72px] h-[72px] shrink-0 rounded-[12px] border border-[var(--kn-border-strong)] bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-subtle)] flex flex-col items-center justify-center gap-1 text-[var(--kn-text-secondary)] transition-colors smooth-tap"
                          >
                            <AppIcon name="camera" className="w-5 h-5" />
                            <span className="font-num text-[11px] font-semibold leading-none">
                              {composeImages.length}/{effectiveMaxBoardImages}
                            </span>
                          </button>
                        )}
                        {composeImages.map((item) => (
                          <div
                            key={item.localId}
                            className="relative w-[72px] h-[72px] shrink-0 rounded-[12px] overflow-hidden bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)]"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={item.result?.thumbUrl || item.previewUrl}
                              alt="出品写真"
                              className={`w-full h-full object-cover ${
                                item.status === 'uploading' ? 'opacity-60' : ''
                              }`}
                            />
                            {item.status === 'uploading' && (
                              <span className="absolute inset-0 bg-black/45 text-white text-[10px] font-bold flex items-center justify-center">
                                処理中…
                              </span>
                            )}
                            {item.status === 'error' && (
                              <div className="absolute inset-0 bg-black/70 text-white flex flex-col items-center justify-center gap-1 p-1 text-center">
                                <span className="text-[10px] font-bold leading-tight">失敗</span>
                                <button
                                  type="button"
                                  onClick={() => void runSingleBoardImageUpload(item.localId, item.file, item.mode)}
                                  className="px-1.5 py-0.5 rounded bg-white text-ink-primary text-[10px] font-bold smooth-tap"
                                >
                                  再試行
                                </button>
                              </div>
                            )}
                            <button
                              type="button"
                              aria-label="画像を削除"
                              onClick={() => handleRemoveComposeImage(item.localId)}
                              className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center smooth-tap"
                            >
                              <AppIcon name="close" className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* 2. Product Title */}
                    <div className="py-3.5">
                      <input
                        type="text"
                        maxLength={48}
                        aria-label="タイトル"
                        value={composeTitle}
                        onChange={(e) => setComposeTitle(e.target.value)}
                        placeholder="商品名"
                        className="w-full bg-transparent text-[16px] font-semibold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] placeholder:font-normal focus:outline-none"
                      />
                    </div>

                    {/* 3. Price Row (Single Clean Hairline Row + Free Checkbox) */}
                    <div className="py-3.5 flex items-center gap-2.5">
                      <span
                        className={`font-num text-[16px] font-bold shrink-0 ${
                          composeFleaPriceInput !== ''
                            ? 'text-[var(--kn-text-primary)]'
                            : 'text-[var(--kn-text-muted)]'
                        }`}
                      >
                        ¥
                      </span>
                      <input
                        id="flea-compose-price"
                        type="text"
                        inputMode="numeric"
                        aria-label="価格"
                        value={formattedDisplayPrice}
                        onChange={(e) => {
                          const digits = e.target.value
                            .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
                            .replace(/[^\d]/g, '')
                            .slice(0, 6);
                          if (!digits) {
                            setComposeFleaPriceInput('');
                            return;
                          }
                          const num = Math.min(999_999, Number.parseInt(digits, 10));
                          setComposeFleaPriceInput(String(num));
                        }}
                        placeholder="価格"
                        className="min-w-0 flex-1 bg-transparent font-num text-[16px] font-bold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] placeholder:font-normal focus:outline-none"
                      />
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isFreeSelected}
                        onClick={() => setComposeFleaPriceInput(isFreeSelected ? '' : '0')}
                        className="inline-flex items-center gap-1.5 py-1 pl-2 text-[13px] font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] shrink-0 smooth-tap"
                      >
                        <span
                          className={`w-[18px] h-[18px] rounded-full border flex items-center justify-center text-[11px] font-bold transition-colors ${
                            isFreeSelected
                              ? 'bg-[var(--kn-brand)] border-[var(--kn-brand)] text-white'
                              : 'border-[var(--kn-border-strong)] bg-transparent text-transparent'
                          }`}
                        >
                          ✓
                        </span>
                        <span className={isFreeSelected ? 'font-semibold text-[var(--kn-text-primary)]' : ''}>
                          無料
                        </span>
                      </button>
                    </div>

                    {/* 4. Description (Supports inline photos: text -> image -> text -> image) */}
                    <div className="py-3.5">
                      <InlineBodyComposer
                        composerRef={fleaInlineComposerRef}
                        value={composeBody}
                        onChange={(nextVal) => {
                          const fromPaste = bodyPastePendingRef.current;
                          bodyPastePendingRef.current = false;
                          setComposeBodyIncludeTrailing(fromPaste);
                          setComposeBody(nextVal);
                        }}
                        images={composeImages.map((item) => ({
                          key: item.localId,
                          url: item.result?.thumbUrl || item.previewUrl,
                          status: item.status,
                          mode: item.mode,
                        }))}
                        maxImages={effectiveMaxBoardImages}
                        ariaLabel="本文"
                        minRows={5}
                        textareaClassName="text-[15px] leading-[1.68]"
                        placeholder="商品の説明（状態・書き込みの有無・受け渡し希望日など）"
                        onPasteText={() => {
                          bodyPastePendingRef.current = true;
                        }}
                        onBlurText={() => {
                          setComposeBodyIncludeTrailing(true);
                        }}
                        onRemoveImage={(key) => handleRemoveComposeImage(key)}
                        onRequestPickInlineImage={() => {
                          pendingInlineInsertTargetRef.current = 'flea';
                          composeImageInputRef.current?.click();
                        }}
                      />
                    </div>

                    {/* 5. Handover Spot — Always Expanded */}
                    <div className="pt-3.5 pb-4 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[14px] font-medium text-[var(--kn-text-primary)] shrink-0">
                          手渡し場所
                        </span>
                        <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">
                          {composeFleaSpot.trim() || '選択する'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          maxLength={48}
                          value={composeFleaSpot}
                          onChange={(e) => setComposeFleaSpot(e.target.value)}
                          placeholder="場所名を入力（例: 正門前）"
                          className="min-w-0 flex-1 rounded-[10px] bg-[var(--kn-surface-subtle)] px-3 py-2 text-[14px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:ring-[1.5px] focus:ring-[var(--kn-border-focus)] focus:bg-[var(--kn-surface)]"
                        />
                        <button
                          type="button"
                          onClick={() => setFleaPickerOpen(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-2 text-[13px] font-semibold text-[var(--kn-brand)] hover:underline shrink-0 smooth-tap"
                        >
                          <AppIcon name="pinOutline" className="w-3.5 h-3.5 shrink-0" />
                          <span>地図</span>
                        </button>
                      </div>
                      <div
                        {...fleaPresetDrag.handlers}
                        className="flex items-center gap-3 overflow-x-auto no-scrollbar text-[12px] cursor-grab active:cursor-grabbing select-none"
                      >
                        {FLEA_MEETUP_SPOTS.map((spot) => {
                          const active = !composeFleaCoords && composeFleaSpot === spot;
                          return (
                            <button
                              key={spot}
                              type="button"
                              onClick={() => {
                                setComposeFleaSpot(spot);
                                setComposeFleaCoords(null);
                              }}
                              className={`shrink-0 py-0.5 transition-colors smooth-tap ${
                                active
                                  ? 'font-bold text-[var(--kn-text-primary)] underline underline-offset-4'
                                  : 'font-medium text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)]'
                              }`}
                            >
                              {spot}
                            </button>
                          );
                        })}
                      </div>
                      {composeFleaCoords && (
                        <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--kn-text-muted)]">
                          <span className="font-num truncate">
                            ピン位置: {formatCoordsSummary(composeFleaCoords)}
                          </span>
                          <button
                            type="button"
                            onClick={() => setComposeFleaCoords(null)}
                            className="font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] shrink-0 smooth-tap"
                          >
                            解除
                          </button>
                        </div>
                      )}
                    </div>

                    {/* 6. Anonymity Switch Row */}
                    {!props.isGuest && (
                      <div className="min-h-[54px] flex items-center justify-between gap-3">
                        <span className="text-[14px] font-medium text-[var(--kn-text-primary)]">
                          匿名で出品
                        </span>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="text-[13px] text-[var(--kn-text-muted)] truncate max-w-[110px]">
                            {composeAnon ? '匿名' : props.nickname || '在学生'}
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={composeAnon}
                            aria-label="匿名で出品"
                            onClick={() => setComposeAnon((v) => !v)}
                            className={`w-[44px] h-[26px] rounded-full p-[2px] flex items-center transition-colors smooth-tap ${
                              composeAnon ? 'bg-[#34C759]' : 'bg-[#D1D6DB]'
                            }`}
                          >
                            <span
                              className={`w-[22px] h-[22px] rounded-full bg-white shadow-sm transition-transform ${
                                composeAnon ? 'translate-x-[18px]' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* 7. Optional Course Select Row (No Chip Wall) */}
                    {myCourseTagOptions.length > 0 && (
                      <div className="min-h-[54px] flex items-center justify-between gap-3">
                        <label
                          htmlFor="flea-course-select"
                          className="text-[14px] font-medium text-[var(--kn-text-primary)] shrink-0"
                        >
                          関連する講義
                        </label>
                        <div className="relative flex items-center min-w-0">
                          <select
                            id="flea-course-select"
                            value={composeCourseTag}
                            onChange={(e) => setComposeCourseTag(e.target.value)}
                            className="appearance-none bg-transparent pr-5 py-1 text-right text-[14px] font-semibold text-[var(--kn-text-primary)] focus:outline-none max-w-[190px] truncate"
                          >
                            <option value="">なし</option>
                            {myCourseTagOptions.map((courseName) => (
                              <option key={courseName} value={courseName}>
                                #{courseName}
                              </option>
                            ))}
                          </select>
                          <AppIcon
                            name="chevronRight"
                            className="w-4 h-4 text-[var(--kn-text-muted)] absolute right-0 pointer-events-none"
                          />
                        </div>
                      </div>
                    )}

                    {composeMediaNotice && (
                      <div className="py-3">
                        <p role="alert" className="text-[12px] font-semibold text-[var(--kn-status-danger)]">
                          {composeMediaNotice}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Fixed Bottom Primary CTA (Mercari / Karrot Style) */}
                  <div className="shrink-0 border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] px-4 pt-3 pb-[max(14px,var(--sab))]">
                    <button
                      type="button"
                      aria-label="投稿する"
                      disabled={
                        composeSubmitting ||
                        !composeTitle.trim() ||
                        !composeBody.trim() ||
                        composeImages.some((item) => item.status === 'uploading')
                      }
                      onClick={() => void handlePublishComposePost()}
                      className="w-full h-[50px] rounded-[14px] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[15px] font-bold disabled:opacity-35 transition-colors smooth-tap"
                    >
                      {composeSubmitting ? '出品中…' : '出品する'}
                    </button>
                  </div>
                </div>
              );
            })() : (
            <div
              ref={composeSheet.sheetRef}
              data-editor="board"
              {...composeSheet.bodyHandlers}
              className="absolute inset-0 flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden rounded-none bg-[var(--kn-bg)] pb-[var(--sab)] text-[var(--kn-text-primary)] shadow-none"
            >
              <div
                ref={composeSheet.headerDragZoneRef}
                {...composeSheet.headerHandlers}
                className="px-4 pt-[calc(var(--sat)+10px)] pb-3 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shrink-0 select-none"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    <button
                      type="button"
                      aria-label="投稿を閉じる"
                      onClick={closeComposeWithCleanup}
                      className="w-9 h-9 rounded-full text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 smooth-tap"
                    >
                      <AppIcon name="close" className="w-5 h-5" />
                    </button>
                    <div className="min-w-0">
                    <h3 className="kn-title truncate">掲示板に投稿</h3>
                    <p className="kn-meta truncate mt-0.5">{composeBoard}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="投稿する"
                    disabled={composeSubmitting || composeImages.some((item) => item.status === 'uploading')}
                    onClick={() => void handlePublishComposePost()}
                    className="px-2 py-2 text-[14px] font-bold text-[var(--kn-brand)] disabled:opacity-40 smooth-tap"
                  >
                    {composeSubmitting ? '投稿中…' : '投稿する'}
                  </button>
                </div>
              </div>
              <div
                ref={composeSheet.scrollRef}
                className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-4 pb-6 flex flex-col gap-3.5"
              >
                <div className="flex flex-col gap-3.5">
                  {!props.isGuest && (
                    <div className="space-y-1.5 shrink-0">
                      <span className="block text-[12px] font-bold text-[var(--kn-text-secondary)]">投稿者名</span>
                      <SegmentedTabs
                        value={composeAnon ? 'anon' : 'named'}
                        onChange={(next) => setComposeAnon(next === 'anon')}
                        options={[
                          { value: 'anon', label: '匿名' },
                          { value: 'named', label: props.nickname || 'ゲスト' },
                        ]}
                      />
                    </div>
                  )}
                  {myCourseTagOptions.length > 0 && (
                    <div className="space-y-1.5 shrink-0">
                      <span className="block text-[12px] font-bold text-[var(--kn-text-secondary)]">
                        時間割の講義タグ
                      </span>
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                        <button
                          type="button"
                          onClick={() => setComposeCourseTag('')}
                          className={`px-2.5 py-1 kn-control text-[12px] font-medium border shrink-0 transition smooth-tap ${
                            !composeCourseTag
                              ? 'bg-[var(--kn-text-primary)] border-[var(--kn-text-primary)] text-[var(--kn-surface)] font-semibold'
                              : 'bg-[var(--kn-surface)] border-[var(--kn-border-subtle)] text-[var(--kn-text-secondary)]'
                          }`}
                        >
                          なし
                        </button>
                        {myCourseTagOptions.map((courseName) => {
                          const selected = composeCourseTag === courseName;
                          return (
                            <button
                              key={courseName}
                              type="button"
                              onClick={() => setComposeCourseTag(selected ? '' : courseName)}
                              className={`px-2.5 py-1 kn-control text-[12px] font-medium border shrink-0 max-w-[160px] truncate transition smooth-tap ${
                                selected
                                  ? 'bg-[var(--kn-brand)] border-[var(--kn-brand)] text-[var(--kn-brand-ink)] font-semibold'
                                  : 'bg-[var(--kn-surface)] border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)]'
                              }`}
                            >
                              #{courseName}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <div
                    className={`kn-writing-area overflow-hidden divide-y divide-[var(--kn-border-subtle)] focus-within:border-[var(--kn-border-focus)] focus-within:bg-[var(--kn-surface)] transition flex flex-col ${
                      composeSheet.isFullscreen ? 'flex-1 min-h-[240px]' : ''
                    }`}
                  >
                    <input
                      type="text"
                      maxLength={48}
                      aria-label="タイトル"
                      value={composeTitle}
                      onChange={(e) => setComposeTitle(e.target.value)}
                      placeholder="タイトルを入力"
                      className={`w-full bg-transparent font-bold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none shrink-0 ${
                        composeSheet.isFullscreen ? 'px-4 py-4 text-[17px]' : 'px-4 py-3.5 text-[15px]'
                      }`}
                    />
                    <InlineBodyComposer
                      composerRef={boardInlineComposerRef}
                      value={composeBody}
                      onChange={(nextVal) => {
                        const fromPaste = bodyPastePendingRef.current;
                        bodyPastePendingRef.current = false;
                        setComposeBodyIncludeTrailing(fromPaste);
                        setComposeBody(nextVal);
                      }}
                      images={composeImages.map((item) => ({
                        key: item.localId,
                        url: item.result?.thumbUrl || item.previewUrl,
                        status: item.status,
                        mode: item.mode,
                      }))}
                      maxImages={effectiveMaxBoardImages}
                      ariaLabel="本文"
                      minRows={composeSheet.isFullscreen ? 10 : 4}
                      containerClassName={composeSheet.isFullscreen ? 'flex-1 px-4 py-4' : 'px-4 py-3'}
                      textareaClassName={composeSheet.isFullscreen ? 'text-[14px] min-h-[140px]' : 'text-[14px]'}
                      placeholder="本文を入力（カーソル位置に画像を挿入できます）"
                      onPasteText={() => {
                        bodyPastePendingRef.current = true;
                      }}
                      onBlurText={() => {
                        setComposeBodyIncludeTrailing(true);
                      }}
                      onRemoveImage={(key) => handleRemoveComposeImage(key)}
                      onRequestPickInlineImage={() => {
                        pendingInlineInsertTargetRef.current = 'board';
                        composeImageInputRef.current?.click();
                      }}
                    />
                  </div>

                  <div className="kn-count">タイトル {composeTitle.length}/48　本文 {stripInlineImageMarkers(composeBody).length}文字</div>

                  {(composeImages.length > 0 || composeLinkOpen || composeEmbedUrl.trim().length > 0 || composePreviewUrls.length > 0 || composeMediaNotice) && (
                    <div className="space-y-2.5 shrink-0">
                      {composeImages.length > 0 && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[12px] font-semibold text-[var(--kn-text-primary)] font-num">
                              写真 {composeImages.length}枚選択中 ({composeImages.length}/{effectiveMaxBoardImages})
                            </span>
                            {!props.isGuest && (
                              <button
                                type="button"
                                role="switch"
                                aria-checked={composeHdMode}
                                onClick={() => setComposeHdMode((v) => !v)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold transition smooth-tap ${
                                  composeHdMode
                                    ? 'bg-[#2563EB] text-white'
                                    : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                                }`}
                              >
                                <span>{composeHdMode ? '高画質 1920px' : '標準画質 1200px'}</span>
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
                            {composeImages.length < effectiveMaxBoardImages && (
                              <button
                                type="button"
                                aria-label="写真を追加"
                                onClick={() => composeImageInputRef.current?.click()}
                                className="w-[72px] h-[72px] shrink-0 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] flex flex-col items-center justify-center gap-1 text-[var(--kn-text-secondary)] smooth-tap"
                              >
                                <span className="text-[18px] leading-none font-medium">+</span>
                                <span className="text-[11px] font-semibold font-num">{composeImages.length}/{effectiveMaxBoardImages}</span>
                              </button>
                            )}
                            {composeImages.map((item) => (
                              <div
                                key={item.localId}
                                className="relative w-[72px] h-[72px] shrink-0 rounded-xl overflow-hidden bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)]"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={item.result?.thumbUrl || item.previewUrl}
                                  alt="添付プレビュー"
                                  className={`w-full h-full object-cover ${
                                    item.status === 'uploading' ? 'opacity-60' : ''
                                  }`}
                                />
                                {item.mode === 'hd' && item.status === 'ready' && (
                                  <span className="absolute bottom-1 left-1 px-1 py-0.5 rounded bg-black/70 text-white text-[11px] font-bold">
                                    HD
                                  </span>
                                )}
                                {item.status === 'uploading' && (
                                  <span className="absolute inset-0 bg-black/45 text-white text-[11px] font-bold flex items-center justify-center">
                                    圧縮中…
                                  </span>
                                )}
                                {item.status === 'error' && (
                                  <div className="absolute inset-0 bg-black/70 text-white flex flex-col items-center justify-center gap-1 p-1 text-center">
                                    <span className="text-[11px] font-bold leading-tight">失敗</span>
                                    <button
                                      type="button"
                                      onClick={() => void runSingleBoardImageUpload(item.localId, item.file, item.mode)}
                                      className="px-2 py-0.5 kn-control bg-white text-ink-primary text-[11px] font-bold smooth-tap"
                                    >
                                      再試行
                                    </button>
                                  </div>
                                )}
                                <button
                                  type="button"
                                  aria-label="画像を削除"
                                  onClick={() => handleRemoveComposeImage(item.localId)}
                                  className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center smooth-tap"
                                >
                                  <AppIcon name="close" className="w-3 h-3" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {(composeLinkOpen || composeEmbedUrl.trim().length > 0 || composePreviewUrls.length > 0) && (
                        <div className="space-y-1.5 w-full min-w-0">
                          <div className="flex items-center gap-2 w-full min-w-0 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] focus-within:bg-[var(--kn-surface)] focus-within:border-[var(--kn-border-focus)] px-3 py-2 transition">
                            <AppIcon name="link" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                            <input
                              ref={composeEmbedInputRef}
                              type="url"
                              inputMode="url"
                              aria-label="外部メディアリンク"
                              maxLength={2048}
                              value={composeEmbedUrl}
                              onPaste={() => {
                                dedicatedPastePendingRef.current = true;
                              }}
                              onChange={(e) => {
                                const nextVal = e.target.value;
                                const fromPaste = dedicatedPastePendingRef.current;
                                dedicatedPastePendingRef.current = false;
                                autoSyncedBodyUrlRef.current = null;
                                setComposeEmbedUrl(nextVal);
                                setComposeMediaNotice(null);
                                if (!nextVal.trim()) {
                                  setCommittedDedicatedUrl('');
                                } else if (fromPaste || /\s$/.test(nextVal)) {
                                  setCommittedDedicatedUrl(sanitizeExternalMediaUrl(nextVal) ?? '');
                                }
                              }}
                              onBlur={() => {
                                setCommittedDedicatedUrl(sanitizeExternalMediaUrl(composeEmbedUrl) ?? '');
                              }}
                              placeholder="https:// YouTube / X / Instagram URL"
                              className="flex-1 min-w-0 bg-transparent text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none"
                            />
                            <button
                              type="button"
                              aria-label="リンク入力を閉じる"
                              onClick={() => {
                                if (primaryBodyUrl) {
                                  suppressedBodyUrlRef.current = primaryBodyUrl;
                                }
                                autoSyncedBodyUrlRef.current = null;
                                setComposeEmbedUrl('');
                                setCommittedDedicatedUrl('');
                                setComposeMediaNotice(null);
                                setComposeLinkOpen(false);
                              }}
                              className="w-6 h-6 rounded-full bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 smooth-tap"
                            >
                              <AppIcon name="close" className="w-3 h-3" />
                            </button>
                          </div>
                          {composePreviewUrls.length > 0 && (
                            <BoardExternalEmbedList
                              urls={composePreviewUrls}
                              compact
                              maxCount={BOARD_MAX_EMBED_LINKS}
                            />
                          )}
                        </div>
                      )}

                      {composeMediaNotice && (
                        <p role="alert" className="text-[11px] font-semibold text-[var(--kn-status-danger)] leading-[1.45]">
                          {composeMediaNotice}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Fixed Bottom Editor Toolbar */}
              <div className="shrink-0 border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] pb-[var(--sab)]">
                <div className="h-[46px] px-4 flex items-center gap-5">
                  <button
                    type="button"
                    aria-label="写真を選択"
                    disabled={composeImages.length >= BOARD_MAX_IMAGES}
                    onClick={() => composeImageInputRef.current?.click()}
                    className={`relative flex items-center justify-center smooth-tap disabled:opacity-35 ${
                      composeImages.length > 0 ? 'text-[#2563EB]' : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                    }`}
                  >
                    <AppIcon name="image" className="w-[21px] h-[21px]" />
                    {composeImages.length > 0 && (
                      <span className="ml-1 font-num text-[11px] font-bold text-[#2563EB]">
                        {composeImages.length}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label="カメラで撮影"
                    disabled={composeImages.length >= BOARD_MAX_IMAGES}
                    onClick={() => composeCameraInputRef.current?.click()}
                    className="flex items-center justify-center text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] smooth-tap disabled:opacity-35"
                  >
                    <AppIcon name="camera" className="w-[21px] h-[21px]" />
                  </button>
                  <button
                    type="button"
                    aria-label="外部メディアリンク"
                    aria-pressed={composeLinkOpen || composeEmbedUrl.trim().length > 0 || composePreviewUrls.length > 0}
                    onClick={() => {
                      const next = !composeLinkOpen;
                      setComposeLinkOpen(next);
                      if (next) {
                        requestAnimationFrame(() => composeEmbedInputRef.current?.focus());
                      }
                    }}
                    className={`flex items-center justify-center smooth-tap ${
                      composeLinkOpen || composeEmbedUrl.trim().length > 0 || composePreviewUrls.length > 0
                        ? 'text-[#2563EB]'
                        : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                    }`}
                  >
                    <AppIcon name="link" className="w-[21px] h-[21px]" />
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={composeHdMode}
                    aria-label="画質切替"
                    onClick={() => setComposeHdMode((v) => !v)}
                    className={`ml-auto px-2.5 py-1 rounded-full text-[12px] font-semibold transition-colors smooth-tap ${
                      composeHdMode
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                    }`}
                  >
                    {composeHdMode ? '高画質' : '標準'}
                  </button>
                </div>
              </div>
            </div>
            )}
          </div>
        </ModalPortal>
      )}

      {/* Post Detail Sheet — Clean Native Community Layout */}
      {activePost && !activePost.blinded && (
        <ModalPortal>
          <div ref={postSheet.overlayRef} className={getExpandableSheetOverlayClass(postSheet.isFullscreen, 'z-50')}>
            <div onClick={postSheet.animateClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
            <div
              ref={postSheet.sheetRef}
              {...postSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(postSheet.isFullscreen, postSheet.hasSheetInteracted, 'h-[78dvh]')} bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
                postSheet.isFullscreen ? '' : 'rounded-t-[24px]'
              }`}
            >
              {/* Clean Navigation Header */}
              <div
                ref={postSheet.headerDragZoneRef}
                {...postSheet.headerHandlers}
                className="pt-1.5 pb-2.5 px-4 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={postSheet.grabberProps} isFullscreen={postSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const target = activePost.board;
                      setDetailPostId(null);
                      openBoardRoom(target);
                    }}
                    className="inline-flex items-center gap-0.5 text-[14px] font-bold text-[var(--kn-text-primary)] hover:text-[var(--kn-brand)] transition-colors min-w-0 smooth-tap"
                  >
                    <span className="truncate">{activePost.board}</span>
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                  </button>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      aria-label="投稿メニュー"
                      onClick={() => setCardActionMenuId(activePost.id)}
                      className="w-9 h-9 rounded-full text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center transition-colors smooth-tap"
                    >
                      <span className="text-[18px] leading-none font-bold">⋮</span>
                    </button>
                    <button
                      type="button"
                      aria-label="閉じる"
                      onClick={postSheet.animateClose}
                      className="w-9 h-9 rounded-full text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center transition-colors smooth-tap"
                    >
                      <AppIcon name="close" className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div ref={postSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar">
                {/* Article Section */}
                <article className="px-5 pt-4 pb-3.5">
                  {/* Author Meta Row + Optional Flea Status Indicator */}
                  {(() => {
                    const cleanRank = (activePost.authorRankBadge || activePost.isMine)
                      ? (activePost.isMine ? rankBadge.communityLabel : (activePost.authorRankBadge ?? ''))
                          .replace(/\s*·?\s*学内上位\s*[\d.]+%/g, '')
                          .replace(/\s*·?\s*上位\s*[\d.]+%/g, '')
                          .trim()
                      : '';
                    const isFleaBoard = activePost.board === 'フリマ・譲ります';
                    const detailFleaStatus = isFleaBoard ? normalizeFleaPostStatus(activePost.fleaStatus) : null;
                    const statusDotClass =
                      detailFleaStatus === '取引完了'
                        ? 'bg-[#8B95A1]'
                        : detailFleaStatus === '取引中'
                          ? 'bg-[#E45600]'
                          : 'bg-[#2563EB]';
                    const statusBadgeClass =
                      detailFleaStatus === '取引完了'
                        ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)]'
                        : detailFleaStatus === '取引中'
                          ? 'bg-[#FFF3E8] text-[#E45600]'
                          : 'bg-[#E8F3FF] text-[#2563EB]';

                    return (
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] flex items-center justify-center shrink-0">
                            <AppIcon name="user" className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">
                                {activePost.anon ? '匿名' : activePost.author}
                              </span>
                              {activePost.isMine && (
                                <span className="text-[11px] font-bold text-[#2563EB] shrink-0">主</span>
                              )}
                              {cleanRank && (
                                <span className="text-[11px] font-medium text-[var(--kn-text-muted)] truncate">
                                  · {cleanRank}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-num text-[var(--kn-text-muted)] leading-tight mt-0.5">
                              {formatNoticeRelativeDate(activePost.createdAtIso || activePost.time, { now: liveNowMs })}
                            </div>
                          </div>
                        </div>

                        {detailFleaStatus && (
                          activePost.isMine && FIRST_RELEASE_FEATURE_FLAGS.enableFleaMarket ? (
                            <button
                              type="button"
                              onClick={() => props.onCycleFleaStatus?.(activePost.id)}
                              className={`inline-flex items-center gap-1.5 text-[12px] font-semibold shrink-0 py-1 px-2.5 rounded-full transition-colors smooth-tap ${statusBadgeClass}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotClass}`} />
                              <span>{detailFleaStatus}</span>
                              <AppIcon name="chevronRight" className="w-3 h-3 opacity-60" />
                            </button>
                          ) : (
                            <span className={`inline-flex items-center gap-1.5 text-[12px] font-semibold shrink-0 py-1 px-2.5 rounded-full ${statusBadgeClass}`}>
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotClass}`} />
                              <span>{detailFleaStatus}</span>
                            </span>
                          )
                        )}
                      </div>
                    );
                  })()}

                  {/* Post Title & Body — Uninterrupted Hierarchy */}
                  <h2 className="mt-4 text-[19px] font-bold leading-[1.38] tracking-[-0.015em] text-[var(--kn-text-primary)] break-words">
                    {activePost.title}
                  </h2>

                  {activePost.board === 'フリマ・譲ります' && (() => {
                    const detailMeta = parseFleaSpotValue(
                      activePost.fleaSpot,
                      activePost.fleaSpotCoords?.lat,
                      activePost.fleaSpotCoords?.lng,
                      activePost.fleaPrice
                    );
                    const detailPrice = activePost.fleaPrice ?? detailMeta.price;
                    const priceText = formatFleaPriceLabel(detailPrice, { detail: true });
                    if (!priceText) return null;
                    return (
                      <div
                        className={`mt-2 font-num text-[20px] font-extrabold tracking-[-0.02em] ${
                          detailPrice === 0 ? 'text-[#027648]' : 'text-[var(--kn-text-primary)]'
                        }`}
                      >
                        {priceText}
                      </div>
                    );
                  })()}

                  {(() => {
                    const { trailingImages } = parseInlineBodySegments(activePost.body, activePost.images);
                    return (
                      <>
                        <div className="mt-2.5">
                          <InlineRichBody
                            text={activePost.body}
                            images={activePost.images}
                            onSelectImage={(idx) =>
                              setLightboxState({ images: activePost.images ?? [], index: idx })
                            }
                          />
                        </div>

                        {activePost.courseTag && (
                          <div className="mt-3 flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => {
                                const tag = activePost.courseTag!;
                                setDetailPostId(null);
                                setActiveCourseTagFilter(tag);
                                setHotPage(1);
                              }}
                              className="inline-flex items-center text-[13px] font-medium text-[#2563EB] hover:underline leading-tight smooth-tap"
                            >
                              #{activePost.courseTag}
                            </button>
                          </div>
                        )}

                        {trailingImages.length > 0 && (
                          <BoardDetailImageGallery
                            images={trailingImages.map((entry) => entry.item)}
                            onOpenLightbox={(tIdx) =>
                              setLightboxState({
                                images: activePost.images ?? [],
                                index: trailingImages[tIdx]?.imageIndex ?? 0,
                              })
                            }
                          />
                        )}
                      </>
                    );
                  })()}
                  <BoardExternalEmbedList
                    embedUrl={activePost.embedUrl}
                    body={activePost.body}
                    maxCount={BOARD_MAX_EMBED_LINKS}
                  />

                  {/* Flea Meetup Location & Seller DM — Clean Interactive Row Below Content */}
                  {activePost.board === 'フリマ・譲ります' && (() => {
                    const detailFleaStatus = normalizeFleaPostStatus(activePost.fleaStatus);
                    const detailSpot = parseFleaSpotValue(
                      activePost.fleaSpot,
                      activePost.fleaSpotCoords?.lat,
                      activePost.fleaSpotCoords?.lng
                    );
                    const isFleaCompleted = detailFleaStatus === '取引完了';
                    return (
                      <div className="mt-4 space-y-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            setViewingFleaSpot({ label: detailSpot.label, coords: detailSpot.coords })
                          }
                          className="w-full py-3 px-3.5 rounded-[14px] border border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-3 text-left transition-colors smooth-tap"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-8 h-8 rounded-[10px] bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0">
                              <AppIcon name="pinOutline" className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-[11px] font-medium text-[var(--kn-text-muted)] leading-tight">
                                手渡し希望場所
                              </div>
                              <div className="mt-0.5 text-[14px] font-bold text-[var(--kn-text-primary)] truncate">
                                {detailSpot.label}
                              </div>
                              {detailSpot.coords && (
                                <div className="text-[11px] font-num text-[var(--kn-text-muted)] mt-0.5 truncate">
                                  {formatCoordsSummary(detailSpot.coords)}
                                </div>
                              )}
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-[var(--kn-text-secondary)] shrink-0">
                            <span>地図</span>
                            <AppIcon name="chevronRight" className="w-3.5 h-3.5 text-[var(--kn-text-muted)]" />
                          </span>
                        </button>
                        {!activePost.isMine && props.onMessageFleaSeller && (
                          <button
                            type="button"
                            disabled={isFleaCompleted || fleaDmOpeningId === activePost.id}
                            onClick={() => {
                              if (
                                requireAuthForGuest(
                                  '出品者へのメッセージには在学生認証が必要です。',
                                  '在学生認証が必要です'
                                )
                              ) {
                                return;
                              }
                              setFleaDmOpeningId(activePost.id);
                              void Promise.resolve(props.onMessageFleaSeller?.(activePost))
                                .then((opened) => {
                                  if (opened !== false) setDetailPostId(null);
                                })
                                .finally(() => {
                                  setFleaDmOpeningId((cur) => (cur === activePost.id ? null : cur));
                                });
                            }}
                            className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-[14px] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors smooth-tap ${
                              isFleaCompleted
                                ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] cursor-not-allowed'
                                : 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] disabled:opacity-60'
                            }`}
                          >
                            <AppIcon name="messageOutline" className="w-4 h-4 shrink-0" />
                            <span>
                              {isFleaCompleted
                                ? '取引完了済み'
                                : fleaDmOpeningId === activePost.id
                                  ? 'チャットを準備中...'
                                  : '出品者にメッセージする'}
                            </span>
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  {/* Balanced Engagement Bar (Destructive actions live in top-right ⋮ menu) */}
                  <div className="mt-5 pt-3 border-t border-[var(--kn-border-subtle)] flex items-center gap-5">
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          requireAuthForGuest(
                            'いいね・コメントには在学生認証が必要です。',
                            '在学生認証が必要です'
                          )
                        ) {
                          return;
                        }
                        props.onTogglePostLike(activePost.id);
                      }}
                      className={`inline-flex items-center gap-1.5 py-1 text-[13px] transition-colors smooth-tap ${
                        activePost.liked
                          ? 'text-[#F04452] font-bold'
                          : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] font-medium'
                      }`}
                    >
                      <AppIcon
                        name={activePost.liked ? 'heartFilled' : 'heart'}
                        className={`w-4 h-4 shrink-0 ${
                          activePost.liked ? 'text-[#F04452]' : 'text-[var(--kn-text-secondary)]'
                        }`}
                      />
                      <span>
                        共感{activePost.likes > 0 ? <span className="font-num ml-1">{activePost.likes}</span> : null}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => commentInputRef.current?.focus()}
                      className="inline-flex items-center gap-1.5 py-1 text-[13px] font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] transition-colors smooth-tap"
                    >
                      <AppIcon name="messageOutline" className="w-4 h-4 shrink-0 text-[var(--kn-text-secondary)]" />
                      <span>
                        コメント{(activePost.comments ?? []).length > 0 ? <span className="font-num ml-1">{(activePost.comments ?? []).length}</span> : null}
                      </span>
                    </button>
                  </div>
                </article>

                {/* Structural Section Divider */}
                <div className="h-2 bg-[var(--kn-bg)]" />

                {/* Comments: Upvote/Downvote, Top 4 Popular Comments Pinned, 30 Comments/Page Pagination */}
                {(() => {
                  const unblockedComments = (activePost.comments ?? []).filter((c) => {
                    if (!c.isMine && !c.anonNum && c.author && c.author !== '匿名' && blockedSet.has(c.author)) {
                      return false;
                    }
                    const cid = (c as { authorId?: string }).authorId;
                    if (!c.isMine && cid && blockedSet.has(cid)) {
                      return false;
                    }
                    return true;
                  });
                  return (
                    <section className="px-5 pt-4 pb-6">
                      <div className="flex items-center justify-between gap-2 pb-2">
                        <span className="text-[13px] font-bold text-[var(--kn-text-primary)] font-num">
                          コメント {unblockedComments.length}
                        </span>
                        {unblockedComments.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setMyCommentsOnly((v) => !v)}
                            className={`text-[12px] transition-colors smooth-tap ${
                              myCommentsOnly
                                ? 'text-[#2563EB] font-bold'
                                : 'text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] font-medium'
                            }`}
                          >
                            {myCommentsOnly ? 'すべて表示' : '自分のコメントのみ'}
                          </button>
                        )}
                      </div>

                      {unblockedComments.length === 0 ? (
                        <div className="py-12 flex flex-col items-center justify-center text-center gap-1.5">
                          <AppIcon name="messageOutline" className="w-5 h-5 text-[var(--kn-text-muted)] opacity-50 mb-0.5" />
                          <p className="text-[13px] font-medium text-[var(--kn-text-secondary)]">
                            まだコメントはありません
                          </p>
                        </div>
                      ) : (
                        (() => {
                          const filteredComments = unblockedComments.filter((c) => {
                            if (!myCommentsOnly) return true;
                            if (c.isMine) return true;
                            if (activePost.isMine && c.isOp) return true;
                            if (activePost.myAnonIndex && c.anonNum === activePost.myAnonIndex) return true;
                            return false;
                          });

                          const topPopularComments: PostComment[] = !myCommentsOnly
                            ? selectPopularComments({ ...activePost, comments: unblockedComments }, 4)
                            : [];

                          const totalPages = Math.max(1, Math.ceil(filteredComments.length / COMMENTS_PER_PAGE));
                          const safePage = Math.min(commentPage, totalPages);
                          const pagedComments = filteredComments.slice(
                            (safePage - 1) * COMMENTS_PER_PAGE,
                            safePage * COMMENTS_PER_PAGE
                          );

                          const renderCommentRow = (c: PostComment, isPinnedBest: boolean) => {
                            const displayAuthor = c.isOp ? '匿名' : c.anonNum ? `匿名${c.anonNum}` : c.author;
                            const canDeleteComment = Boolean(
                              props.onDeleteComment && (c.isMine || (activePost.isMine && c.isOp))
                            );
                            const upCnt = c.upvotes ?? 0;
                            const downCnt = c.downvotes ?? 0;
                            const isReply = !isPinnedBest && Boolean(c.replyToLabel);
                            return (
                              <div
                                key={`${isPinnedBest ? 'best_' : ''}${c.id}`}
                                className={`py-3.5 ${
                                  isReply ? 'pl-4 border-l-2 border-[var(--kn-border-subtle)] ml-2' : ''
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 flex-wrap min-w-0 text-[12px]">
                                    {isPinnedBest && (
                                      <span className="text-[11px] font-bold text-[#2563EB]">
                                        人気
                                      </span>
                                    )}
                                    <span className="font-bold text-[var(--kn-text-primary)]">{displayAuthor}</span>
                                    {c.isOp && (
                                      <span className="text-[11px] font-bold text-[#2563EB]">
                                        主
                                      </span>
                                    )}
                                    {c.authorRankBadge && (
                                      <span className="text-[11px] font-medium text-[var(--kn-text-muted)]">
                                        · {c.authorRankBadge}
                                      </span>
                                    )}
                                    <span className="text-[11px] font-num text-[var(--kn-text-muted)]">
                                      · {formatNoticeRelativeDate(c.createdAtIso || c.time, { now: liveNowMs })}
                                    </span>
                                  </div>
                                  {canDeleteComment && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPendingConfirm({
                                          title: 'このコメントを削除しますか？',
                                          message: 'あなたが投稿したコメントを削除します。',
                                          confirmLabel: '削除する',
                                          danger: true,
                                          onConfirm: () => {
                                            setPendingConfirm(null);
                                            props.onDeleteComment?.(activePost.id, c.id);
                                          },
                                        })
                                      }
                                      className="text-[11px] font-medium text-[var(--kn-text-muted)] hover:text-[#F04452] shrink-0 smooth-tap"
                                    >
                                      削除
                                    </button>
                                  )}
                                </div>
                                <p className="mt-1.5 text-[14px] text-[var(--kn-text-primary)] leading-[1.6] break-words">
                                  {c.replyToLabel && (
                                    <span className="font-semibold text-[#2563EB] mr-1.5">@{c.replyToLabel}</span>
                                  )}
                                  {c.text}
                                </p>
                                <div className="mt-2 flex items-center gap-4 text-[11px] font-num">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (
                                        requireAuthForGuest(
                                          'コメント機能には在学生認証が必要です。',
                                          '在学生認証が必要です'
                                        )
                                      ) {
                                        return;
                                      }
                                      props.onVoteComment?.(activePost.id, c.id, 'up');
                                    }}
                                    className={`inline-flex items-center gap-1 transition-colors smooth-tap ${
                                      c.myVote === 'up'
                                        ? 'text-[#2563EB] font-bold'
                                        : 'text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] font-medium'
                                    }`}
                                  >
                                    <AppIcon name="thumbsUp" className="w-3.5 h-3.5" />
                                    {upCnt > 0 && <span>{upCnt}</span>}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (
                                        requireAuthForGuest(
                                          'コメント機能には在学生認証が必要です。',
                                          '在学生認証が必要です'
                                        )
                                      ) {
                                        return;
                                      }
                                      props.onVoteComment?.(activePost.id, c.id, 'down');
                                    }}
                                    className={`inline-flex items-center gap-1 transition-colors smooth-tap ${
                                      c.myVote === 'down'
                                        ? 'text-[var(--kn-text-primary)] font-bold'
                                        : 'text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] font-medium'
                                    }`}
                                  >
                                    <AppIcon name="thumbsDown" className="w-3.5 h-3.5" />
                                    {downCnt > 0 && <span>{downCnt}</span>}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (
                                        requireAuthForGuest(
                                          'コメントするには在学生認証（.ac.jp）が必要です。',
                                          '在学生認証が必要です'
                                        )
                                      ) {
                                        return;
                                      }
                                      setReplyToLabel(c.isOp ? '主' : displayAuthor);
                                      commentInputRef.current?.focus();
                                    }}
                                    className="font-medium text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] transition-colors smooth-tap"
                                  >
                                    返信
                                  </button>
                                </div>
                              </div>
                            );
                          };

                          return (
                            <div>
                              {topPopularComments.length > 0 && (
                                <div className="mb-2 rounded-[14px] bg-[var(--kn-surface-subtle)] px-3.5 py-1 divide-y divide-[var(--kn-border-subtle)]">
                                  {topPopularComments.map((bc) => renderCommentRow(bc, true))}
                                </div>
                              )}

                              {filteredComments.length === 0 ? (
                                <div className="py-10 text-center text-[13px] text-[var(--kn-text-muted)]">
                                  自分のコメントはまだありません
                                </div>
                              ) : (
                                <div className="divide-y divide-[var(--kn-border-subtle)]">
                                  {pagedComments.map((c) => renderCommentRow(c, false))}
                                </div>
                              )}

                              {totalPages > 1 && (
                                <div className="pt-4 flex items-center justify-center gap-3 font-num text-[12px]">
                                  <button
                                    type="button"
                                    disabled={safePage <= 1}
                                    onClick={() => setCommentPage((p) => Math.max(1, p - 1))}
                                    className="px-3 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] font-semibold text-[var(--kn-text-primary)] disabled:opacity-35 smooth-tap"
                                  >
                                    ‹ 前へ
                                  </button>
                                  <span className="font-semibold text-[var(--kn-text-secondary)]">
                                    {safePage} / {totalPages}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={safePage >= totalPages}
                                    onClick={() => setCommentPage((p) => Math.min(totalPages, p + 1))}
                                    className="px-3 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] font-semibold text-[var(--kn-text-primary)] disabled:opacity-35 smooth-tap"
                                  >
                                    次へ ›
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })()
                      )}
                    </section>
                  );
                })()}
              </div>

              {/* Clean Native Comment Composer */}
              <div className="border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shrink-0 safe-sheet-pb">
                {replyToLabel && (
                  <div className="px-4 pt-2 flex items-center justify-between text-[12px] text-[var(--kn-text-secondary)] font-medium">
                    <span>@{replyToLabel} に返信中</span>
                    <button
                      type="button"
                      onClick={() => setReplyToLabel(null)}
                      className="text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)]"
                    >
                      解除
                    </button>
                  </div>
                )}
                <div className="px-4 pt-2.5 flex items-center gap-2">
                  <input
                    ref={commentInputRef}
                    type="text"
                    readOnly={Boolean(props.isGuest || props.provisionalReadOnly)}
                    value={props.isGuest ? '' : commentInput}
                    onClick={() => {
                      if (!props.isGuest && props.provisionalReadOnly) {
                        props.onOpenAcJpUpgrade?.(
                          '仮登録の期限が過ぎたため閲覧専用となっています。大学メール（.ac.jp）を連携して本認証を完了してください。'
                        );
                        return;
                      }
                      if (props.isGuest) {
                        requireAuthForGuest(
                          'コメントするには在学生認証（.ac.jp）が必要です。',
                          '在学生認証が必要です'
                        );
                      }
                    }}
                    onChange={(e) => {
                      if (props.isGuest) return;
                      setCommentInput(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && commentInput.trim()) {
                        if (props.isGuest && !isGuestWritableBoardName(activePost.board)) {
                          props.onRequireAuthGate?.(
                            'コメントするには在学生認証（.ac.jp）が必要です。',
                            '在学生認証が必要です'
                          );
                          return;
                        }
                        props.onAddComment(activePost.id, commentInput.trim(), replyToLabel ?? undefined);
                        setCommentInput('');
                        setReplyToLabel(null);
                      }
                    }}
                    placeholder={
                      props.isGuest
                        ? 'コメントには在学生認証が必要です'
                        : activePost.isMine
                          ? '返信を入力'
                          : 'コメントを入力'
                    }
                    className={`flex-1 min-w-0 rounded-full bg-[var(--kn-surface-subtle)] px-4 py-2.5 text-[14px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none focus:ring-1 focus:ring-[var(--kn-border-strong)] ${
                      props.isGuest ? 'cursor-pointer' : ''
                    }`}
                  />
                  <button
                    type="button"
                    disabled={!props.isGuest && !commentInput.trim()}
                    onClick={() => {
                      if (props.isGuest && !isGuestWritableBoardName(activePost.board)) {
                        props.onRequireAuthGate?.(
                          'コメントするには在学生認証（.ac.jp）が必要です。',
                          '在学生認証が必要です'
                        );
                        return;
                      }
                      if (!commentInput.trim()) return;
                      props.onAddComment(activePost.id, commentInput.trim(), replyToLabel ?? undefined);
                      setCommentInput('');
                      setReplyToLabel(null);
                    }}
                    className={`px-4 py-2.5 rounded-full text-[13px] font-bold shrink-0 transition-colors smooth-tap ${
                      !props.isGuest && commentInput.trim()
                        ? 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
                        : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] cursor-default'
                    }`}
                  >
                    送信
                  </button>
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      <TransitFavoriteConfirmModal
        draft={pendingTransitAdd}
        onCancel={() => setPendingTransitAdd(null)}
        onConfirm={() => {
          if (!pendingTransitAdd) return;
          props.onAddCustomTransitFavorite?.(pendingTransitAdd.kind, pendingTransitAdd.value);
          setCustomTransitInput('');
          setPendingTransitAdd(null);
        }}
      />

      {cardActionMenuId && (() => {
        const p = props.posts.find((item) => item.id === cardActionMenuId);
        if (!p) return null;
        const boardMiniMeta = miniMetaMap[p.board];
        const viewerStaffRole = boardMiniMeta
          ? getMiniBoardRole(boardMiniMeta, miniActorId, props.nickname)
          : null;
        const canStaffModerate = Boolean(boardMiniMeta && (viewerStaffRole !== null || props.isMasterUser));
        const isPinnedNotice = boardMiniMeta?.pinnedNoticePostId === p.id;
        const authorBanned = Boolean(boardMiniMeta?.bannedAuthorNames?.includes(p.author));
        const actions = [
          ...(canStaffModerate && boardMiniMeta
            ? [
                {
                  key: 'pinNotice',
                  label: isPinnedNotice ? '固定お知らせ解除' : '板内お知らせに固定',
                  tone: 'warning' as const,
                  onClick: () => {
                    const nextMeta: MiniBoardMetaRecord = {
                      ...boardMiniMeta,
                      pinnedNoticePostId: isPinnedNotice ? null : p.id,
                    };
                    const nextMap = { ...miniMetaMap, [p.board]: nextMeta };
                    saveMiniBoardMetaMap(props.uni, nextMap);
                    setMiniMetaMap(nextMap);
                    setCardActionMenuId(null);
                  },
                },
                ...(props.onDeletePost
                  ? [
                      {
                        key: 'staffDelete',
                        label: '管理者として削除',
                        tone: 'danger' as const,
                        onClick: () => {
                          setCardActionMenuId(null);
                          props.onDeletePost?.(p.id);
                        },
                      },
                    ]
                  : []),
                ...(!p.anon && !p.isMine
                  ? [
                      {
                        key: 'banAuthor',
                        label: authorBanned ? '書き込み制限を解除' : 'この板で書き込みを制限',
                        onClick: () => {
                          const prevBanned = boardMiniMeta.bannedAuthorNames ?? [];
                          const nextBanned = authorBanned
                            ? prevBanned.filter((n) => n !== p.author)
                            : [...prevBanned, p.author];
                          const nextMeta: MiniBoardMetaRecord = {
                            ...boardMiniMeta,
                            bannedAuthorNames: nextBanned,
                          };
                          const nextMap = { ...miniMetaMap, [p.board]: nextMeta };
                          saveMiniBoardMetaMap(props.uni, nextMap);
                          setMiniMetaMap(nextMap);
                          setCardActionMenuId(null);
                        },
                      },
                    ]
                  : []),
              ]
            : []),
          ...(p.isMine && p.board === 'フリマ・譲ります' && FIRST_RELEASE_FEATURE_FLAGS.enableFleaMarket && props.onCycleFleaStatus
            ? [
                {
                  key: 'fleaStatus',
                  label: '取引状況を切り替え',
                  badge: normalizeFleaPostStatus(p.fleaStatus),
                  onClick: () => {
                    props.onCycleFleaStatus?.(p.id);
                    setCardActionMenuId(null);
                  },
                },
              ]
            : []),
          ...(p.isMine && props.onDeletePost
            ? [
                {
                  key: 'delete',
                  label: 'この投稿を削除',
                  tone: 'danger' as const,
                  onClick: () => {
                    setCardActionMenuId(null);
                    setPendingConfirm({
                      title: 'この投稿を削除しますか？',
                      message: 'この投稿とコメントを完全に削除します。',
                      confirmLabel: '削除する',
                      danger: true,
                      onConfirm: () => {
                        setPendingConfirm(null);
                        if (detailPostId === p.id) setDetailPostId(null);
                        props.onDeletePost?.(p.id);
                      },
                    });
                  },
                },
              ]
            : []),
          {
            key: 'hide',
            label: 'この投稿を非表示にする',
            onClick: () => {
              if (detailPostId === p.id) setDetailPostId(null);
              props.onHidePost(p.id);
              setCardActionMenuId(null);
            },
          },
          ...(!p.isMine
            ? [
                {
                  key: 'report',
                  label: '通報する',
                  tone: 'danger' as const,
                  onClick: () => {
                    setCardActionMenuId(null);
                    setPendingConfirm({
                      title: 'この投稿を通報しますか？',
                      message: '不適切な投稿として運営に報告します。',
                      confirmLabel: '通報する',
                      danger: true,
                      onConfirm: () => {
                        setPendingConfirm(null);
                        const willBlind = p.reports + 1 >= 3 && !p.reportedByMe;
                        props.onReportPost(p.id);
                        if (willBlind && detailPostId === p.id) setDetailPostId(null);
                      },
                    });
                  },
                },
              ]
            : []),
          ...(!p.isMine && props.onBlockAuthor
            ? [
                {
                  key: 'block',
                  label: '投稿者をブロック',
                  tone: 'danger' as const,
                  onClick: () => {
                    setCardActionMenuId(null);
                    setPendingConfirm({
                      title:
                        p.anon || p.author === '匿名'
                          ? 'この投稿者をブロックしますか？'
                          : `${p.author}さんをブロックしますか？`,
                      message: '今後この投稿者の投稿は表示されなくなります。',
                      confirmLabel: 'ブロックする',
                      danger: true,
                      onConfirm: () => {
                        setPendingConfirm(null);
                        props.onBlockAuthor?.(p.author, {
                          postId: p.id,
                          authorId: p.authorId,
                          isAnon: p.anon,
                        });
                        if (detailPostId === p.id) setDetailPostId(null);
                      },
                    });
                  },
                },
              ]
            : []),
          ...(props.onOpenLegalReport
            ? [
                {
                  key: 'legal',
                  label: '権利・削除申告',
                  onClick: () => {
                    props.onOpenLegalReport?.(`投稿「${p.title}」`);
                    setCardActionMenuId(null);
                  },
                },
              ]
            : []),
        ];
        return (
          <TossActionPopup
            open
            title={p.title}
            subtitle={p.board}
            dataAttr={{ 'data-card-action-menu': 'true' }}
            actions={actions}
            onClose={() => {
              longPressFiredRef.current = false;
              setCardActionMenuId(null);
            }}
          />
        );
      })()}

      {recentBoardMenuName && (() => {
        const isPinned = pinnedRecentSet.has(recentBoardMenuName);
        return (
          <TossActionPopup
            open
            title={recentBoardMenuName}
            badge={isPinned ? '固定中' : undefined}
            actions={[
              {
                key: 'pin',
                label: isPinned ? 'ピン留めを解除する' : '最近訪問にピン留めする',
                badge: isPinned ? '解除' : '固定',
                onClick: () => handleTogglePinRecentBoard(recentBoardMenuName),
              },
              ...(recentBoardNames.includes(recentBoardMenuName) || isPinned
                ? [
                    {
                      key: 'delete',
                      label: '最近訪問の履歴から削除',
                      badge: '削除',
                      tone: 'danger' as const,
                      onClick: () => handleDeleteRecentBoard(recentBoardMenuName),
                    },
                  ]
                : []),
            ]}
            onClose={() => {
              recentBoardLongPressedRef.current = false;
              setRecentBoardMenuName(null);
            }}
          />
        );
      })()}

      <KomaNaviSpotPickerModal
        open={fleaPickerOpen}
        defaultCenter={defaultMapCenter}
        initialSpot={{
          label: composeFleaSpot,
          coords: composeFleaCoords,
        }}
        presets={FLEA_MEETUP_SPOTS}
        onClose={() => setFleaPickerOpen(false)}
        onConfirm={(selection) => {
          setComposeFleaSpot(selection.label);
          setComposeFleaCoords(selection.coords);
          setFleaPickerOpen(false);
        }}
      />

      <KomaNaviSpotViewerModal
        open={Boolean(viewingFleaSpot)}
        label={viewingFleaSpot?.label ?? '正門前'}
        coords={viewingFleaSpot?.coords ?? null}
        fallbackCenter={defaultMapCenter}
        onClose={() => setViewingFleaSpot(null)}
      />

      {lightboxState && (
        <BoardImageLightboxModal
          images={lightboxState.images}
          index={lightboxState.index}
          onChangeIndex={(nextIdx) =>
            setLightboxState((prev) => (prev ? { ...prev, index: nextIdx } : null))
          }
          onClose={() => setLightboxState(null)}
        />
      )}

      {blockedManagerOpen && props.onUnblockAuthor && (
        <ModalPortal>
          <div ref={blockedManagerSheet.overlayRef} className={getExpandableSheetOverlayClass(blockedManagerSheet.isFullscreen, 'z-[85]')}>
            <div onClick={blockedManagerSheet.animateClose} className="absolute inset-0 bg-[#191F28]/40 anim-fade" />
            <div
              ref={blockedManagerSheet.sheetRef}
              {...blockedManagerSheet.bodyHandlers}
              role="dialog"
              aria-modal="true"
              aria-label="ブロック中の投稿者"
              className={`${getExpandableSheetFrameClass(blockedManagerSheet.isFullscreen, blockedManagerSheet.hasSheetInteracted, 'h-[74dvh]')} sm:max-w-[430px] shadow-[var(--kn-shadow-lg)]`}
            >
              <div
                ref={blockedManagerSheet.headerDragZoneRef}
                {...blockedManagerSheet.headerHandlers}
                className="px-5 pt-2.5 pb-3.5 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={blockedManagerSheet.grabberProps} isFullscreen={blockedManagerSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[16px] font-bold text-[var(--kn-text-primary)]">ブロック中の投稿者</h3>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={blockedManagerSheet.animateClose}
                    className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div ref={blockedManagerSheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-4 space-y-2 pb-[calc(1rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))]">
                {(props.blockedAuthors?.length ?? 0) === 0 ? (
                  <p className="py-8 text-center text-[13px] text-[var(--kn-text-secondary)]">
                    ブロック中の投稿者はいません
                  </p>
                ) : (
                  (props.blockedAuthors ?? []).map((key) => {
                    const matchedPost = props.posts.find((item) => item.authorId === key || item.author === key);
                    const isUuidKey = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key);
                    const displayName =
                      matchedPost && !matchedPost.anon
                        ? matchedPost.author
                        : isUuidKey
                          ? 'ブロック中のユーザー'
                          : key;
                    return (
                      <div
                        key={key}
                        className="p-3 rounded-[16px] bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-3 min-w-0"
                      >
                        <span className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">
                          {displayName}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            void Promise.resolve(props.onUnblockAuthor?.(key)).then((ok) => {
                              if (ok !== false) {
                                props.onToast('ブロックを解除しました');
                              }
                            });
                          }}
                          className="px-3 py-1.5 rounded-[12px] bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[12px] font-bold text-[var(--kn-text-primary)] shrink-0 smooth-tap"
                        >
                          解除する
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {pendingConfirm && (
        <ConfirmDialog
          open
          title={pendingConfirm.title}
          message={pendingConfirm.message}
          confirmLabel={pendingConfirm.confirmLabel}
          danger={pendingConfirm.danger}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={pendingConfirm.onConfirm}
        />
      )}

      {imagePreviewTask && (
        <ImageUploadPreviewModal
          files={imagePreviewTask.files}
          options={imagePreviewTask.options}
          onConfirm={confirmImagePreview}
          onCancel={closeImagePreview}
        />
      )}
    </div>
  );
}

export const HomeBoardChapter = memoWithStableCallbacks(HomeBoardChapterInner);
