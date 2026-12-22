'use client';

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import {
  MINI_BOARD_SYNC_EVENT,
  loadMiniBoardApplications,
  loadMiniBoardMetaMap,
  type MiniBoardApplicationRecord,
  type MiniBoardMetaRecord,
} from '@/lib/miniBoardSystem';
import { useExpandableSheet } from '@/lib/useSwipeToClose';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import { useHomeBoardComposer } from '@/components/home/useHomeBoardComposer';
import type { PendingTransitFavoriteDraft } from '@/components/TransitFavoriteConfirmModal';
import type { NoticeItem } from '@/types/komanavi';
import type { HomeBoardChapterProps } from '../HomeBoardChapter';

type HomeNoticeFilterTab =
  | 'all'
  | 'cafeteria'
  | 'academic_calendar'
  | 'shuttle_transit'
  | 'course_uni'
  | 'campus_life';

export function useHomeBoardChapterOverlayState(
  props: HomeBoardChapterProps,
  setSearchOpen: Dispatch<SetStateAction<boolean>>
) {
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
  const composer = useHomeBoardComposer(props, boardDraftScope);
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
    handlePublishComposePost,
  } = composer;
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
  }, [externalOpenNoticeTarget, props.notices, onClearExternalOpenNoticeTarget, setSearchOpen, setShowCompose]);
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
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeoutId =
      controller && typeof setTimeout === 'function'
        ? setTimeout(() => controller.abort(), 8_000)
        : undefined;
    setNoticeDetailLoadingUrl(srcUrl);
    void fetch(
      `${supabaseUrl}/functions/v1/sync-cancel-notices?url=${encodeURIComponent(srcUrl)}&fallback=${encodeURIComponent(cleanTitle)}`,
      {
        ...(anonKey ? { headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` } } : {}),
        ...(controller ? { signal: controller.signal } : {}),
      }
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
        if (timeoutId !== undefined) clearTimeout(timeoutId);
        if (!cancelled) {
          setNoticeDetailLoadingUrl((cur) => (cur === srcUrl ? null : cur));
        }
      });

    return () => {
      cancelled = true;
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      controller?.abort();
    };
  }, [activeNotice, enrichedNoticeMap]);

  useEffect(() => {
    setCommentPage(1);
  }, [detailPostId, myCommentsOnly]);

  const noticeSheet = useExpandableSheet({ onClose: () => setActiveNotice(null) });
  const allNoticesSheet = useExpandableSheet({ onClose: () => setAllNoticesOpen(false) });
  const postSheet = useExpandableSheet({
    onClose: () => setDetailPostId(null),
    initialState: 'fullscreen',
  });
  const blockedManagerSheet = useExpandableSheet({ onClose: () => setBlockedManagerOpen(false) });

  useOverlayLock(Boolean(activeBoardRoom), () => setActiveBoardRoom(null));
  useOverlayLock(allNoticesOpen, () => setAllNoticesOpen(false));
  useOverlayLock(Boolean(activeNotice), () => setActiveNotice(null));
  // The compose header owns dismissal so native/browser back cannot drop a draft.
  useOverlayLock(showCompose, () => {});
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
  }, [setSearchOpen, setShowCompose]);

  return {
    ...composer,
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
  };
}
