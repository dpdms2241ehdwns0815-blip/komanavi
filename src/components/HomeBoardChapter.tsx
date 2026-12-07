'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
  useSwipeToClose,
} from '@/lib/useSwipeToClose';
import { FLEA_MEETUP_SPOTS, OFFICIAL_BOARDS, computeHotScore, formatRankTopBadge, getHotThresholdForUni, selectPopularComments } from '@/data/constants';
import { getUniversityMeta } from '@/data/universities';
import { hapticLight } from '@/lib/haptics';
import { triggerLightHaptic } from '@/lib/native';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { AdMobBannerPreview } from '@/components/AdMobBannerPreview';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { AppIcon } from '@/components/AppIcon';
import { AppHeader } from '@/components/ui/AppHeader';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { UniversityLogo } from '@/components/UniversityLogo';
import { UserAvatar } from '@/components/UserAvatar';
import type { AccountRoleMode, BoardDirectoryItem, NoticeItem, PostComment, PostItem, ThemeMode, UniversityName } from '@/types/komanavi';

interface HomeBoardChapterProps {
  uni: UniversityName;
  userId?: string | null;
  nickname: string;
  doodleIdx: number;
  customPhotoUrl: string | null;
  exp: number;
  peerDriftPts?: number;
  themeMode?: ThemeMode;
  accountRoleMode?: AccountRoleMode;
  boardDirectory: BoardDirectoryItem[];
  notices: NoticeItem[];
  posts: PostItem[];
  blockedAuthors?: string[];
  showDelayedTip?: boolean;
  onDismissTip?: () => void;
  onToggleTheme?: () => void;
  onOpenRank: () => void;
  onOpenMyPage: () => void;
  onSelectBoardFromDrawer: (name: string) => void;
  onToggleBoardFav: (id: string) => void;
  onCreateMiniBoard: (name: string) => void;
  onTogglePostLike: (id: string) => void;
  onCycleFleaStatus?: (postId: string) => void;
  onReportPost: (id: string) => void;
  onBlockAuthor?: (authorLabel: string) => void;
  onDeletePost?: (postId: string) => void;
  onDeleteComment?: (postId: string, commentId: string) => void;
  onVoteComment?: (postId: string, commentId: string, dir: 'up' | 'down') => void;
  onOpenPostView?: (postId: string) => void;
  onAddComment: (postId: string, text: string, replyToLabel?: string) => void;
  onCreatePost: (board: string, anon: boolean, title: string, body: string, fleaSpot?: string) => void;
  onHidePost: (id: string) => void;
  onRestoreHiddenPosts: () => void;
  onOpenCourseSearch?: (query?: string) => void;
  onOpenLegalReport?: (target: string) => void;
  unreadNotificationsCount?: number;
  onOpenNotifications?: () => void;
  externalOpenPostId?: string | null;
  onClearExternalOpenPostId?: () => void;
  onApplyNoticeCourseStatus?: (notice: NoticeItem) => void;
  assignedCampus?: string;
  favoriteStations?: string[];
  favoriteLines?: string[];
  onToggleFavoriteStation?: (station: string) => void;
  onToggleFavoriteLine?: (line: string) => void;
  onAddCustomTransitFavorite?: (kind: 'station' | 'line', value: string) => void;
  onRefreshTransit?: () => Promise<void> | void;
  onRefresh?: () => Promise<void> | void;
  onToast: (msg: string) => void;
}

const HOT_PAGE_SIZE = 4;
const COMMENTS_PER_PAGE = 30;
const PULL_REFRESH_THRESHOLD = 56;
const PULL_REFRESH_MAX = 84;

function usePullToRefresh(opts: {
  getScrollTop: () => number;
  onRefresh: () => Promise<void>;
}) {
  const [pullPx, setPullPx] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    armed: boolean;
    pointerId: number | null;
  }>({ active: false, startX: 0, startY: 0, armed: false, pointerId: null });

  const finishPull = async () => {
    const st = dragRef.current;
    if (!st.active) return;
    const shouldRefresh = st.armed && !refreshing;
    st.active = false;
    st.armed = false;
    st.pointerId = null;
    if (shouldRefresh) {
      setRefreshing(true);
      setPullPx(44);
      try {
        await opts.onRefresh();
      } finally {
        setRefreshing(false);
        setPullPx(0);
      }
    } else {
      setPullPx(0);
    }
  };

  const begin = (x: number, y: number, target: EventTarget | null, pointerId: number | null) => {
    if (refreshing || opts.getScrollTop() > 2) return;
    const el = target as HTMLElement | null;
    if (el?.closest('input, textarea, select, .leaflet-container, [data-no-pull-refresh="true"]')) return;
    dragRef.current = { active: true, startX: x, startY: y, armed: false, pointerId };
  };

  const move = (x: number, y: number, pointerId: number | null) => {
    const st = dragRef.current;
    if (!st.active || (pointerId !== null && st.pointerId !== pointerId)) return;
    const dx = x - st.startX;
    const dy = y - st.startY;
    if (Math.abs(dx) > Math.abs(dy) * 1.15 && Math.abs(dx) > 10) {
      st.active = false;
      st.armed = false;
      setPullPx(0);
      return;
    }
    if (dy <= 0 || opts.getScrollTop() > 2) {
      if (pullPx > 0) setPullPx(0);
      st.armed = false;
      return;
    }
    const damped = Math.min(PULL_REFRESH_MAX, Math.round(dy * 0.48));
    if (damped >= PULL_REFRESH_THRESHOLD && !st.armed) {
      st.armed = true;
      void triggerLightHaptic();
    } else if (damped < PULL_REFRESH_THRESHOLD) {
      st.armed = false;
    }
    setPullPx(damped);
  };

  return {
    pullPx,
    refreshing,
    armed: pullPx >= PULL_REFRESH_THRESHOLD,
    handlers: {
      onTouchStart: (e: React.TouchEvent) => {
        if (e.touches.length === 1) begin(e.touches[0].clientX, e.touches[0].clientY, e.target, null);
      },
      onTouchMove: (e: React.TouchEvent) => {
        if (e.touches.length === 1) move(e.touches[0].clientX, e.touches[0].clientY, null);
      },
      onTouchEnd: () => {
        void finishPull();
      },
      onTouchCancel: () => {
        void finishPull();
      },
      onPointerDown: (e: React.PointerEvent) => {
        if (e.pointerType === 'touch' || e.button !== 0) return;
        begin(e.clientX, e.clientY, e.target, e.pointerId);
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (e.pointerType === 'touch') return;
        move(e.clientX, e.clientY, e.pointerId);
      },
      onPointerUp: () => {
        void finishPull();
      },
      onPointerCancel: () => {
        void finishPull();
      },
      onPointerLeave: () => {
        void finishPull();
      },
    },
  };
}

function PullToRefreshIndicator({ pullPx, refreshing, armed }: { pullPx: number; refreshing: boolean; armed: boolean }) {
  if (!refreshing && pullPx <= 6) return null;
  const height = refreshing ? 44 : pullPx;
  const progress = Math.min(1, pullPx / PULL_REFRESH_THRESHOLD);
  return (
    <div
      aria-live="polite"
      style={{
        height: `${height}px`,
        transition: refreshing || pullPx === 0 ? 'height 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
      }}
      className="w-full flex items-center justify-center overflow-hidden text-[10.5px] font-semibold text-[#71717A] select-none"
    >
      <div className="inline-flex items-center gap-2">
        <span
          className={`w-4 h-4 rounded-full border-2 border-[#D4D4D8] border-t-[#111111] ${refreshing ? 'animate-spin' : ''}`}
          style={refreshing ? undefined : { transform: `rotate(${Math.round(progress * 270)}deg)` }}
        />
        <span>{refreshing ? '更新中...' : armed ? '離して更新' : '引いて更新'}</span>
      </div>
    </div>
  );
}

export function HomeBoardChapter(props: HomeBoardChapterProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [obogFilterOnly, setObogFilterOnly] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchQuery), 150);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const draftKey = `komanavi_board_draft_v1_${(props.userId || 'local').replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const [drawerTab, setDrawerTab] = useState<'recent' | 'favorite'>('recent');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [cardActionMenuId, setCardActionMenuId] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);

  useEffect(() => {
    if (!cardActionMenuId) return;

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
  }, [cardActionMenuId]);

  // FMKorea Poten-style HOT Board category ('話題' trending vs '最新' fresh poten) + pagination
  const [hotCategory, setHotCategory] = useState<'話題' | '最新'>('話題');
  const [hotPage, setHotPage] = useState(1);

  // DC-Inside / Everytime-style dedicated Board Room state
  const [activeBoardRoom, setActiveBoardRoom] = useState<string | null>(null);
  const [boardSearch, setBoardSearch] = useState('');
  const [boardSort, setBoardSort] = useState<'latest' | 'popular'>('latest');

  const [showMiniModal, setShowMiniModal] = useState(false);
  const [miniName, setMiniName] = useState('');
  const [activeNotice, setActiveNotice] = useState<NoticeItem | null>(null);
  const [showCompose, setShowCompose] = useState(false);
  const [composeBoard, setComposeBoard] = useState<string>(OFFICIAL_BOARDS[0]);
  const [composeAnon, setComposeAnon] = useState(true);
  const [composeFleaSpot, setComposeFleaSpot] = useState<string>(FLEA_MEETUP_SPOTS[0]);
  const [composeTitle, setComposeTitle] = useState('');
  const [composeBody, setComposeBody] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(draftKey);
      if (raw) {
        const saved = JSON.parse(raw) as { title?: string; body?: string; board?: string };
        if (saved.title) setComposeTitle(saved.title);
        if (saved.body) setComposeBody(saved.body);
        if (saved.board) setComposeBoard(saved.board);
      }
    } catch {
      // Ignore draft restore error
    }
  }, [draftKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (!composeTitle.trim() && !composeBody.trim()) {
        window.localStorage.removeItem(draftKey);
      } else {
        window.localStorage.setItem(
          draftKey,
          JSON.stringify({ title: composeTitle, body: composeBody, board: composeBoard })
        );
      }
    } catch {
      // Ignore draft save error
    }
  }, [composeTitle, composeBody, composeBoard, draftKey]);

  const [detailPostId, setDetailPostId] = useState<string | null>(null);
  const { externalOpenPostId, onClearExternalOpenPostId } = props;

  useEffect(() => {
    if (!externalOpenPostId) return;
    setDetailPostId(externalOpenPostId);
    onClearExternalOpenPostId?.();
  }, [externalOpenPostId, onClearExternalOpenPostId]);
  const [commentInput, setCommentInput] = useState('');
  const [replyToLabel, setReplyToLabel] = useState<string | null>(null);
  const [myCommentsOnly, setMyCommentsOnly] = useState(false);
  const [commentPage, setCommentPage] = useState(1);
  const [customTransitInput, setCustomTransitInput] = useState('');
  const [transitRefreshing, setTransitRefreshing] = useState(false);
  const [enrichedNoticeMap, setEnrichedNoticeMap] = useState<Record<string, { title: string; detail: string }>>({});
  const [noticeDetailLoadingUrl, setNoticeDetailLoadingUrl] = useState<string | null>(null);

  useEffect(() => {
    const srcUrl = activeNotice?.sourceUrl?.trim() ?? '';
    if (!activeNotice || !srcUrl || activeNotice.category === 'transit') return;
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

  const miniSheet = useExpandableSheet({ onClose: () => setShowMiniModal(false) });
  const noticeSheet = useExpandableSheet({ onClose: () => setActiveNotice(null) });
  const composeSheet = useExpandableSheet({ onClose: () => setShowCompose(false) });
  const postSheet = useExpandableSheet({ onClose: () => setDetailPostId(null) });

  useOverlayLock(Boolean(activeBoardRoom), () => setActiveBoardRoom(null));
  useOverlayLock(showMiniModal, () => setShowMiniModal(false));
  useOverlayLock(Boolean(activeNotice), () => setActiveNotice(null));
  useOverlayLock(showCompose, () => setShowCompose(false));
  useOverlayLock(Boolean(detailPostId), () => setDetailPostId(null));
  useOverlayLock(Boolean(cardActionMenuId), () => setCardActionMenuId(null));

  useEffect(() => {
    const onRecover = (ev: Event) => {
      const stepId = (ev as CustomEvent<{ stepId?: string }>).detail?.stepId;
      if (stepId === '__tutorial_end__') {
        setActiveBoardRoom(null);
        setShowMiniModal(false);
        setActiveNotice(null);
        setShowCompose(false);
        setDetailPostId(null);
        setCardActionMenuId(null);
        return;
      }
      if (stepId === 'home_board_sort') {
        setActiveBoardRoom('履修・過去問');
      }
    };
    window.addEventListener('komanavi-tutorial-recover', onRecover);
    return () => window.removeEventListener('komanavi-tutorial-recover', onRecover);
  }, []);

  const homeRootRef = useRef<HTMLDivElement | null>(null);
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
      props.onToast('最新の情報に更新しました');
    }
  };

  const homePull = usePullToRefresh({
    getScrollTop: () => homeRootRef.current?.parentElement?.scrollTop ?? 0,
    onRefresh: runBoardRefresh,
  });

  const roomPull = usePullToRefresh({
    getScrollTop: () => boardRoomScrollRef.current?.scrollTop ?? 0,
    onRefresh: runBoardRefresh,
  });

  const hotSectionTopRef = useRef<HTMLDivElement | null>(null);
  const boardChipScrollRef = useRef<HTMLDivElement | null>(null);
  const noticeScrollRef = useRef<HTMLDivElement | null>(null);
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

  const startHScrollDrag = (e: React.PointerEvent<HTMLDivElement>) => {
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
    }
  };

  const goToHotPage = (nextPage: number) => {
    setHotPage(nextPage);
    requestAnimationFrame(() => {
      hotSectionTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const blockedSet = useMemo(() => new Set(props.blockedAuthors ?? []), [props.blockedAuthors]);
  const officialBoardSet = useMemo(() => new Set<string>(OFFICIAL_BOARDS), []);
  const isMinorBoardName = (boardName: string): boolean => {
    const dirEntry = props.boardDirectory.find((b) => b.name === boardName);
    if (dirEntry) return Boolean(dirEntry.minor);
    return !officialBoardSet.has(boardName);
  };
  const rankBadge = formatRankTopBadge(props.exp, props.uni, props.peerDriftPts ?? 0);
  const q = debouncedQuery.trim().toLowerCase();
  const drawerItems =
    drawerTab === 'favorite' ? props.boardDirectory.filter((b) => b.fav) : props.boardDirectory.slice(0, 10);

  const isPostObOg = (p: PostItem) =>
    Boolean(p.isObOg || /ob[・/]og|キャリア|内定|先輩/i.test(`${p.authorRankBadge ?? ''} ${p.board} ${p.title}`));

  // Home feed is strictly HOT Board (read-only popular posts across university)
  const hotBase = props.posts.filter((p) => {
    if (p.hidden || blockedSet.has(p.author)) return false;
    if (obogFilterOnly && !isPostObOg(p)) return false;
    return !q || p.title.toLowerCase().includes(q) || p.body.toLowerCase().includes(q) || p.board.toLowerCase().includes(q);
  });
  const hotThreshold = getHotThresholdForUni(props.uni);
  const hotFiltered = hotBase.filter((p) => p.likes >= hotThreshold || p.blinded);
  const hotPool = hotFiltered.length > 0 ? hotFiltered : hotBase;
  const hotSorted = [...hotPool].sort((a, b) => {
    if (hotCategory === '話題') {
      return (
        computeHotScore(b.likes, b.comments.length, b.createdMinutesAgo ?? 60) -
        computeHotScore(a.likes, a.comments.length, a.createdMinutesAgo ?? 60)
      );
    }
    return (a.createdMinutesAgo ?? 0) - (b.createdMinutesAgo ?? 0);
  });

  const hotTotalPages = Math.max(1, Math.ceil(hotSorted.length / HOT_PAGE_SIZE));
  const clampedHotPage = Math.min(hotPage, hotTotalPages);
  const pagedHotPosts = hotSorted.slice(
    (clampedHotPage - 1) * HOT_PAGE_SIZE,
    clampedHotPage * HOT_PAGE_SIZE
  );

  // Active Board Room posts (filtered to that board only)
  const bq = boardSearch.trim().toLowerCase();
  const roomPostsRaw = activeBoardRoom
    ? props.posts.filter((p) => {
        if (p.hidden || p.board !== activeBoardRoom || blockedSet.has(p.author)) return false;
        if (obogFilterOnly && !isPostObOg(p)) return false;
        return !bq || p.title.toLowerCase().includes(bq) || p.body.toLowerCase().includes(bq);
      })
    : [];
  const roomPosts =
    boardSort === 'popular' ? [...roomPostsRaw].sort((a, b) => b.likes - a.likes) : roomPostsRaw;

  const activeBoardMeta = activeBoardRoom
    ? props.boardDirectory.find((b) => b.name === activeBoardRoom)
    : undefined;

  const hiddenCount = props.posts.filter((p) => p.hidden).length;
  const activePost = detailPostId ? props.posts.find((p) => p.id === detailPostId) ?? null : null;

  const openBoardRoom = (boardName: string) => {
    props.onSelectBoardFromDrawer(boardName);
    setBoardSearch('');
    setBoardSort('latest');
    setActiveBoardRoom(boardName);
  };

  const renderPostCard = (p: PostItem, idx: number, isHotFeed: boolean) => (
    <React.Fragment key={p.id}>
      {p.blinded ? (
        <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[11.5px] text-[#71717A] leading-[1.6]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444] shrink-0" />
            <span>通報3件到達のため自動非表示になりました · {p.board}</span>
          </div>
          <span className="font-num text-[10px] font-semibold text-[#EF4444] shrink-0">{Math.max(3, p.reports)}件</span>
        </div>
      ) : (
        <article
          onClick={() => {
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
            props.onOpenPostView?.(p.id);
            setDetailPostId(p.id);
          }}
          onPointerDown={(e) => {
            if (e.button !== 0 && e.pointerType !== 'touch') return;
            const t = e.target as HTMLElement;
            if (t.closest('button')) return;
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
          className="relative p-3.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] cursor-pointer hover:bg-[#FAFAFA]/70 smooth-tap komanavi-list-item"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <span
                onClick={(e) => {
                  if (!isHotFeed) return;
                  e.stopPropagation();
                  openBoardRoom(p.board);
                }}
                className={`${isMinorBoardName(p.board) ? 'crayon-blue-badge' : 'crayon-yellow-badge'} px-2.5 py-0.5 rounded-full text-[11px] font-semibold truncate hover:underline`}
              >
                {p.board}
              </span>
              {p.board === 'フリマ・譲ります' && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    props.onCycleFleaStatus?.(p.id);
                  }}
                  title="手渡しステータスを切替"
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 smooth-tap ${
                    p.fleaStatus === '手渡し完了'
                      ? 'bg-surface-subtle border-line-subtle text-ink-secondary'
                      : 'bg-brand-soft border-brand/30 text-brand-ink'
                  }`}
                >
                  {p.fleaStatus ?? '募集中'}（{p.fleaSpot ?? '正門前'}）
                </button>
              )}
            </div>
            <div className="flex items-center gap-1 font-num text-[11px] text-ink-secondary shrink-0">
              <span className="truncate max-w-[78px]">{p.anon ? '匿名' : p.author}</span>
              {p.isObOg && (
                <span className="px-1.5 py-0.5 rounded-full bg-brand text-white text-[11px] font-bold shrink-0">
                  OB/OG
                </span>
              )}
              {p.isMine && (
                <span className="px-1.5 py-0.5 rounded-full bg-brand-soft text-brand-ink text-[11px] font-bold shrink-0">
                  自分
                </span>
              )}
              <span>· {p.time}</span>
              <button
                type="button"
                data-card-action-trigger="true"
                aria-label="投稿メニュー"
                onClick={(e) => {
                  e.stopPropagation();
                  setCardActionMenuId((cur) => (cur === p.id ? null : p.id));
                }}
                className="ml-0.5 w-6 h-6 rounded-full hover:bg-surface-subtle flex items-center justify-center text-xs font-bold text-ink-secondary shrink-0"
              >
                ⋮
              </button>
            </div>
          </div>

          {cardActionMenuId === p.id && (
            <div
              data-card-action-menu="true"
              onClick={(e) => e.stopPropagation()}
              className="absolute right-3 top-11 z-30 w-44 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] shadow-xl py-1 anim-pop divide-y divide-[#E4E4E7] text-[11px]"
            >
              {p.isMine && props.onDeletePost && (
                <button
                  type="button"
                  onClick={() => {
                    setCardActionMenuId(null);
                    setPendingConfirm({
                      title: 'この投稿を削除しますか？',
                      message: 'あなたが投稿したスレッドとコメントを完全に削除します。',
                      confirmLabel: '削除する',
                      danger: true,
                      onConfirm: () => {
                        setPendingConfirm(null);
                        props.onDeletePost?.(p.id);
                      },
                    });
                  }}
                  className="w-full px-3.5 py-2 text-left font-bold text-[#EF4444] hover:bg-[#FAFAFA]"
                >
                  この投稿を削除
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  props.onHidePost(p.id);
                  setCardActionMenuId(null);
                }}
                className="w-full px-3.5 py-2 text-left font-semibold text-[#111111] hover:bg-[#FAFAFA]"
              >
                この投稿を非表示
              </button>
              <button
                type="button"
                onClick={() => {
                  setCardActionMenuId(null);
                  setPendingConfirm({
                    title: 'この投稿を通報しますか？',
                    message: '不適切な投稿としてコミュニティ運営・モデレーションへ報告します。',
                    confirmLabel: '通報する',
                    danger: true,
                    onConfirm: () => {
                      setPendingConfirm(null);
                      props.onReportPost(p.id);
                    },
                  });
                }}
                className="w-full px-3.5 py-2 text-left font-semibold text-[#EF4444] hover:bg-[#FAFAFA]"
              >
                通報する {p.reports}/30
              </button>
              {!p.isMine && props.onBlockAuthor && (
                <button
                  type="button"
                  onClick={() => {
                    setCardActionMenuId(null);
                    setPendingConfirm({
                      title: `${p.author}さんをブロックしますか？`,
                      message: '今後この投稿者の投稿がタイムラインに表示されなくなります。',
                      confirmLabel: 'ブロックする',
                      danger: true,
                      onConfirm: () => {
                        setPendingConfirm(null);
                        props.onBlockAuthor?.(p.author);
                      },
                    });
                  }}
                  className="w-full px-3.5 py-2 text-left font-semibold text-[#EF4444] hover:bg-[#FAFAFA]"
                >
                  投稿者をブロック
                </button>
              )}
              {props.onOpenLegalReport && (
                <button
                  type="button"
                  onClick={() => {
                    props.onOpenLegalReport?.(`投稿「${p.title}」`);
                    setCardActionMenuId(null);
                  }}
                  className="w-full px-3.5 py-2 text-left font-medium text-[#71717A] hover:bg-[#FAFAFA]"
                >
                  権利・削除申告
                </button>
              )}
            </div>
          )}

          <h3 className="text-[13.5px] font-bold text-[#111111] mt-2 leading-[1.55] tracking-[0.015em]">{p.title}</h3>
          <p className="text-[12px] text-[#71717A] mt-1.5 line-clamp-2 whitespace-pre-line leading-[1.68] tracking-[0.015em]">
            {p.body}
          </p>
          <div className="mt-2.5 pt-2 border-t border-[#E4E4E7] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  void hapticLight();
                  props.onTogglePostLike(p.id);
                }}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border smooth-tap inline-flex items-center gap-1 ${
                  p.liked ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                }`}
              >
                <span className={p.liked ? 'text-[#EF4444]' : ''}>♥</span>
                <span className="font-num">{p.likes}</span>
              </button>
              <span className="px-2.5 py-1 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] font-medium text-[#71717A]">
                コメント <span className="font-num">{p.comments.length}</span>
              </span>
            </div>

          </div>
        </article>
      )}

      {idx === 1 && <AdMobBannerPreview />}
    </React.Fragment>
  );

  return (
    <div ref={homeRootRef} {...homePull.handlers} className="pb-16 relative">
      {/* Home Header */}
      <AppHeader
        left={
          <>
            <UniversityLogo uni={props.uni} sizeClass="w-7 h-7" />
            <span className="text-base font-bold tracking-tight text-ink-primary truncate">{props.uni}</span>
          </>
        }
        right={
          <>
            <button
              onClick={props.onOpenRank}
              className="bg-[#111111] text-[#FFFFFF] border border-[#111111] font-num text-[11px] font-semibold px-2.5 py-1 rounded-full smooth-tap inline-flex items-center gap-1"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#FFFFFF]" />
              <span>{rankBadge.communityLabel}</span>
            </button>
            {props.onOpenNotifications && (
              <button
                type="button"
                onClick={props.onOpenNotifications}
                aria-label="通知ボックス"
                className="relative w-8 h-8 rounded-full bg-surface-subtle border border-line-subtle flex items-center justify-center text-ink-primary hover:border-line-strong smooth-tap"
              >
                <AppIcon name="bell" className="w-4 h-4" />
                {(props.unreadNotificationsCount ?? 0) > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-brand text-white font-num text-[10px] font-bold flex items-center justify-center">
                    {props.unreadNotificationsCount}
                  </span>
                )}
              </button>
            )}
            <button onClick={props.onOpenMyPage} aria-label="マイページ" className="rounded-full smooth-tap">
              <UserAvatar doodleIdx={props.doodleIdx} customPhotoUrl={props.customPhotoUrl} sizeClass="w-8 h-8" />
            </button>
          </>
        }
      />

      <PullToRefreshIndicator pullPx={homePull.pullPx} refreshing={homePull.refreshing} armed={homePull.armed} />

      {props.accountRoleMode === 'obog' && (
        <div className="mx-4 mt-2.5 px-3 py-1.5 rounded-2xl bg-surface-card border border-line-subtle flex items-center justify-between gap-2 text-[11px]">
          <span className="font-bold text-ink-primary inline-flex items-center gap-1.5">
            <AppIcon name="gradCap" className="w-3.5 h-3.5 text-brand" />
            <span>OB・OG モード</span>
          </span>
          <span className="text-ink-secondary truncate">キャリア相談専用</span>
        </div>
      )}

      {/* Unified Search Bar + Course/Professor Search Entry */}
      <div className="px-4 pt-3 pb-2.5 space-y-2">
        <div className="relative">
          <AppIcon name="search" className="w-3.5 h-3.5 text-ink-secondary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setHotPage(1);
            }}
            placeholder="掲示板・投稿を検索"
            className="w-full bg-surface-subtle border border-line-subtle rounded-2xl pl-9 pr-9 py-2 text-sm text-ink-primary placeholder:text-ink-secondary focus:outline-none focus:bg-surface-card focus:border-brand transition-colors"
          />
          {searchQuery && (
            <button
              aria-label="検索をクリア"
              onClick={() => {
                setSearchQuery('');
                setHotPage(1);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full text-ink-secondary hover:text-ink-primary flex items-center justify-center"
            >
              <AppIcon name="close" className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {props.onOpenCourseSearch && (
          <button
            type="button"
            data-tutorial-target="tutorial-course-search"
            onClick={() => props.onOpenCourseSearch?.('')}
            className="w-full px-3.5 py-2 rounded-2xl bg-surface-card border border-line-subtle flex items-center justify-between text-xs hover:border-line-strong smooth-tap"
          >
            <span className="font-semibold text-ink-primary truncate inline-flex items-center gap-1.5">
              <AppIcon name="book" className="w-3.5 h-3.5 text-brand" />
              <span>講義・先生・授業評価を探す</span>
            </span>
            <AppIcon name="chevronRight" className="w-4 h-4 text-ink-secondary shrink-0" />
          </button>
        )}
      </div>

      {/* Horizontal Board Launcher: HOT (Home) + 10 Official Boards (Drag & Scroll Guarded) */}
      <div
        ref={boardChipScrollRef}
        data-no-chapter-swipe="strict"
        onPointerDown={startHScrollDrag}
        onPointerMove={moveHScrollDrag}
        onPointerUp={endHScrollDrag}
        onPointerCancel={endHScrollDrag}
        onClickCapture={(e) => {
          if (hStripDidDragRef.current) {
            e.preventDefault();
            e.stopPropagation();
            hStripDidDragRef.current = false;
          }
        }}
        className="px-4 pb-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar cursor-grab active:cursor-grabbing"
      >
        <span className="px-3 py-1.5 rounded-full text-xs font-bold shrink-0 bg-brand text-white">
          話題
        </span>
        {OFFICIAL_BOARDS.map((boardName) => (
          <button
            key={boardName}
            data-tutorial-target={boardName === '履修・過去問' ? 'tutorial-board-chip' : undefined}
            onClick={() => openBoardRoom(boardName)}
            className="px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 bg-surface-subtle border border-line-subtle text-ink-primary hover:border-line-strong smooth-tap"
          >
            {boardName}
          </button>
        ))}
        <button
          onClick={() => setShowMiniModal(true)}
          className="px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 bg-surface-card border border-dashed border-line-strong text-ink-primary hover:border-brand smooth-tap"
        >
          + ミニ板
        </button>
      </div>

      {/* Collapsible Recent / Favorite 10-Slot 2-Column Grid */}
      <div className="mx-4 mb-2.5 rounded-2xl bg-surface-card border border-line-subtle overflow-hidden">
        <div className="px-3 py-2 flex items-center justify-between border-b border-line-subtle">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                setDrawerTab('recent');
                setDrawerOpen(true);
              }}
              className={`px-2.5 py-1 rounded-full text-xs font-bold smooth-tap ${
                drawerTab === 'recent' ? 'bg-brand text-white' : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              最近訪問
            </button>
            <button
              onClick={() => {
                setDrawerTab('favorite');
                setDrawerOpen(true);
              }}
              className={`px-2.5 py-1 rounded-full text-xs font-bold smooth-tap ${
                drawerTab === 'favorite' ? 'bg-brand text-white' : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              お気に入り
            </button>
          </div>
          <button
            onClick={() => setDrawerOpen(!drawerOpen)}
            aria-label={drawerOpen ? '閉じる' : '開く'}
            className="w-7 h-7 rounded-full bg-surface-subtle border border-line-subtle text-ink-secondary flex items-center justify-center smooth-tap"
          >
            <AppIcon name="chevronDown" className={`w-3.5 h-3.5 transition-transform ${drawerOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>

        {drawerOpen && (
          <div className="grid grid-cols-2 gap-[1px] bg-line-subtle anim-fade">
            {drawerItems.length === 0 ? (
              <div className="col-span-2 py-4 text-center text-xs text-ink-secondary bg-surface-card">
                お気に入り登録された掲示板はありません
              </div>
            ) : (
              <>
                {drawerItems.map((b) => (
                  <div
                    key={b.id}
                    onClick={() => openBoardRoom(b.name)}
                    className="px-3 py-2 flex items-center justify-between gap-1 cursor-pointer bg-surface-card hover:bg-surface-subtle/60 transition-colors"
                  >
                    <div className="min-w-0 flex items-center gap-1">
                      <span className="text-xs font-medium text-ink-primary truncate">{b.name}</span>
                      {b.minor && (
                        <span className="crayon-blue-badge font-num text-[11px] px-1 py-0.5 rounded font-semibold inline-flex items-center shrink-0">
                          <AppIcon name="boardM" className="w-2.5 h-2.5" />
                        </span>
                      )}
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        props.onToggleBoardFav(b.id);
                      }}
                      aria-label="お気に入り切替"
                      className={`text-[13px] leading-none shrink-0 smooth-tap ${b.fav ? 'text-[#F59E0B]' : 'text-[#D4D4D8]'}`}
                    >
                      ★
                    </button>
                  </div>
                ))}
                {drawerItems.length % 2 === 1 && <div className="bg-[#FAFAFA]" />}
              </>
            )}
          </div>
        )}
      </div>

      {/* Horizontal Swipeable Notices (Drag & Scroll Guarded) */}
      <div
        ref={noticeScrollRef}
        data-no-chapter-swipe="strict"
        onPointerDown={startHScrollDrag}
        onPointerMove={moveHScrollDrag}
        onPointerUp={endHScrollDrag}
        onPointerCancel={endHScrollDrag}
        onClickCapture={(e) => {
          if (hStripDidDragRef.current) {
            e.preventDefault();
            e.stopPropagation();
            hStripDidDragRef.current = false;
          }
        }}
        className="px-4 pb-3 flex items-stretch gap-2.5 overflow-x-auto no-scrollbar cursor-grab active:cursor-grabbing"
      >
        {props.notices.map((n) => (
          <div
            key={n.id}
            onClick={() => setActiveNotice(n)}
            className="w-[264px] shrink-0 p-3 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] cursor-pointer hover:bg-[#FAFAFA] smooth-tap"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-bold truncate text-[#111111]">
                <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-[#EF4444]" />
                {n.tag}
              </span>
              <span className="font-num text-[9.5px] text-[#71717A] shrink-0">{n.time}</span>
            </div>
            <div className="text-[12px] font-bold text-[#111111] mt-1.5 truncate">{n.title}</div>
          </div>
        ))}
      </div>

      {/* FMKorea Poten-Style HOT Board Header: Categories ('話題' / '最新') + Auto Scroll Anchor */}
      <div ref={hotSectionTopRef} className="scroll-mt-14 px-4 pb-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[12.5px] font-bold text-[#111111]">HOT 掲示板</span>
            <span className="crayon-neutral-badge px-2 py-0.5 rounded-full text-[9.5px] font-semibold">
              閲覧専用
            </span>
          </div>
          <div className="text-[10px] text-[#71717A] mt-0.5 leading-[1.5]">
            
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              setObogFilterOnly((v) => !v);
              goToHotPage(1);
            }}
            className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border inline-flex items-center gap-1 smooth-tap ${
              obogFilterOnly
                ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A]'
            }`}
          >
            <AppIcon name="gradCap" className="w-3 h-3" />
            <span>OB/OG</span>
          </button>
          <div className="flex items-center gap-0.5 bg-[#F4F4F5] p-0.5 rounded-full border border-[#E4E4E7]">
            {(['話題', '最新'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setHotCategory(cat);
                  goToHotPage(1);
                }}
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold smooth-tap ${
                  hotCategory === cat ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* HOT Feed List + FMKorea-style Pagination */}
      <div className="px-4 space-y-2.5">
        {pagedHotPosts.length === 0 ? (
          <EmptyStateCard icon="note" title="該当する投稿がありません" />
        ) : (
          pagedHotPosts.map((p, idx) => renderPostCard(p, idx, true))
        )}

        {/* HOT Pagination Bar (Scrolls back to HOT header top cleanly on page switch) */}
        {hotTotalPages > 1 && (
          <div className="pt-1 pb-1 flex items-center justify-center gap-1.5">
            <button
              type="button"
              disabled={clampedHotPage <= 1}
              onClick={() => goToHotPage(Math.max(1, clampedHotPage - 1))}
              className="px-2.5 py-1.5 rounded-xl bg-surface-card border border-line-subtle text-[11px] font-semibold text-ink-primary disabled:opacity-40 inline-flex items-center gap-0.5 smooth-tap"
            >
              <AppIcon name="chevronLeft" className="w-3.5 h-3.5" />
              <span>前へ</span>
            </button>
            {Array.from({ length: hotTotalPages }, (_, i) => i + 1).map((pg) => (
              <button
                key={pg}
                type="button"
                onClick={() => goToHotPage(pg)}
                className={`w-8 h-8 rounded-xl font-num text-xs font-bold border smooth-tap ${
                  clampedHotPage === pg
                    ? 'bg-brand border-brand text-white'
                    : 'bg-surface-card border-line-subtle text-ink-secondary hover:text-ink-primary'
                }`}
              >
                {pg}
              </button>
            ))}
            <button
              type="button"
              disabled={clampedHotPage >= hotTotalPages}
              onClick={() => goToHotPage(Math.min(hotTotalPages, clampedHotPage + 1))}
              className="px-2.5 py-1.5 rounded-xl bg-surface-card border border-line-subtle text-[11px] font-semibold text-ink-primary disabled:opacity-40 inline-flex items-center gap-0.5 smooth-tap"
            >
              <span>次へ</span>
              <AppIcon name="chevronRight" className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {hiddenCount > 0 && (
          <button
            onClick={props.onRestoreHiddenPosts}
            className="w-full py-2 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] font-semibold text-[#71717A]"
          >
            非表示にした投稿 {hiddenCount}件を戻す
          </button>
        )}
      </div>

      {/* Dedicated Board Room Overlay (DCInside + Everytime Anonymity System) */}
      {activeBoardRoom && (
        <ModalPortal>
          <div className="absolute inset-0 z-40 bg-[#FFFFFF] flex flex-col anim-slide">
            <header className="glass-bar px-4 py-3 border-b border-[#E4E4E7] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  onClick={() => setActiveBoardRoom(null)}
                  aria-label="ホームへ戻る"
                  className="p-1.5 rounded-full hover:bg-[#F4F4F5] shrink-0 smooth-tap"
                >
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="15 18 9 12 15 6" />
                  </svg>
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-[15px] font-bold text-[#111111] truncate">{activeBoardRoom}</h2>
                    {activeBoardMeta?.minor && (
                      <span className="crayon-blue-badge font-num text-[9.5px] px-1.5 py-0.5 rounded font-semibold inline-flex items-center shrink-0">
                        <AppIcon name="boardM" className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                  <div className="text-[9.5px] text-[#71717A]"></div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {activeBoardMeta && (
                  <button
                    onClick={() => props.onToggleBoardFav(activeBoardMeta.id)}
                    aria-label="お気に入り切替"
                    className={`w-8 h-8 rounded-full border bg-[#FAFAFA] border-[#E4E4E7] text-[14px] smooth-tap ${
                      activeBoardMeta.fav ? 'text-[#F59E0B]' : 'text-[#D4D4D8]'
                    }`}
                  >
                    ★
                  </button>
                )}
                <button
                  onClick={() => {
                    setComposeBoard(activeBoardRoom);
                    setShowCompose(true);
                  }}
                  className="px-3.5 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold smooth-tap"
                >
                  + 投稿
                </button>
              </div>
            </header>

            <div className="px-4 py-2.5 border-b border-[#E4E4E7] bg-[#FAFAFA] flex items-center gap-2 shrink-0">
              <input
                type="text"
                value={boardSearch}
                onChange={(e) => setBoardSearch(e.target.value)}
                placeholder={`${activeBoardRoom}内を検索`}
                className="flex-1 bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-3 py-1.5 text-[12px] focus:outline-none focus:border-[#111111]"
              />
              <div className="flex items-center gap-1 bg-[#FFFFFF] p-0.5 rounded-xl border border-[#E4E4E7] shrink-0">
                <button
                  onClick={() => setBoardSort('latest')}
                  className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold ${
                    boardSort === 'latest' ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A]'
                  }`}
                >
                  新着
                </button>
                <button
                  data-tutorial-target="tutorial-board-sort"
                  onClick={() => setBoardSort('popular')}
                  className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold ${
                    boardSort === 'popular' ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A]'
                  }`}
                >
                  人気
                </button>
              </div>
            </div>

            <div
              ref={boardRoomScrollRef}
              {...roomPull.handlers}
              onScroll={(e) => setShowScrollTop(e.currentTarget.scrollTop > 220)}
              className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-2.5"
            >
              <PullToRefreshIndicator pullPx={roomPull.pullPx} refreshing={roomPull.refreshing} armed={roomPull.armed} />
              {roomPosts.length === 0 ? (
                <div className="py-12 px-4 text-center rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-3">
                  <div className="text-[12.5px] text-[#71717A]">
                    {bq ? `「${boardSearch}」に一致する投稿がありません` : 'この掲示板にはまだ投稿がありません'}
                  </div>
                  <div className="flex items-center justify-center gap-2">
                    {bq && (
                      <button
                        type="button"
                        onClick={() => setBoardSearch('')}
                        className="px-3.5 py-2 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[11px] font-bold text-[#111111]"
                      >
                        検索クリア
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setComposeBoard(activeBoardRoom);
                        setShowCompose(true);
                      }}
                      className="px-4 py-2 rounded-full bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold smooth-tap"
                    >
                      最初の投稿を作成する
                    </button>
                  </div>
                </div>
              ) : (
                roomPosts.map((p, idx) => renderPostCard(p, idx, false))
              )}
              {showScrollTop && (
                <button
                  type="button"
                  onClick={(e) => e.currentTarget.parentElement?.scrollTo({ top: 0, behavior: 'smooth' })}
                  className="sticky bottom-2 ml-auto block px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold shadow-lg smooth-tap"
                >
                  ↑ トップへ
                </button>
              )}
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Create Minor Board Modal */}
      {showMiniModal && (
        <ModalPortal>
          <div ref={miniSheet.overlayRef} className={getExpandableSheetOverlayClass(miniSheet.isFullscreen, 'z-50')}>
            <div onClick={() => setShowMiniModal(false)} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
            <div
              ref={miniSheet.sheetRef}
              {...miniSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(miniSheet.isFullscreen, miniSheet.hasSheetInteracted, 'max-h-[75dvh]')}
            >
              <div
                ref={miniSheet.headerDragZoneRef}
                {...miniSheet.headerHandlers}
                className="px-5 pt-3 pb-3 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={miniSheet.grabberProps} isFullscreen={miniSheet.isFullscreen} />
                <div className="flex items-center justify-between">
                  <h3 className="text-[15px] font-bold text-[#111111] inline-flex items-center gap-1.5">
                    <AppIcon name="boardM" className="w-4 h-4" />
                    <span>ミニ掲示板を作成</span>
                  </h3>
                  <button onClick={() => setShowMiniModal(false)} className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]">
                    ✕
                  </button>
                </div>
              </div>
              <div ref={miniSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-5">
                <p className="text-[11.5px] text-[#71717A] mb-3">学部・ゼミ・趣味などのサブ掲示板を作成してそのまま専用ページへ入ります。</p>
                <input
                  type="text"
                  maxLength={16}
                  value={miniName}
                  onChange={(e) => setMiniName(e.target.value)}
                  placeholder="例: 経営学部2年 / カフェ巡り部"
                  className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2.5 text-[13px] font-semibold focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111]"
                />
                <button
                  onClick={() => {
                    const name = miniName.trim();
                    if (!name) {
                      props.onToast('掲示板名を入力してください');
                      return;
                    }
                    props.onCreateMiniBoard(name);
                    setMiniName('');
                    setShowMiniModal(false);
                    openBoardRoom(name);
                  }}
                  className="mt-3.5 w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold smooth-tap"
                >
                  作成して掲示板へ入る
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Expandable Notice Detail Modal (Swipe up Fullscreen / Down Close) */}
      {activeNotice && (
        <ModalPortal>
          <div ref={noticeSheet.overlayRef} className={getExpandableSheetOverlayClass(noticeSheet.isFullscreen, 'z-50')}>
            <div onClick={() => setActiveNotice(null)} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
            <div
              ref={noticeSheet.sheetRef}
              {...noticeSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(noticeSheet.isFullscreen, noticeSheet.hasSheetInteracted, 'max-h-[84dvh]')}
            >
              <div
                ref={noticeSheet.headerDragZoneRef}
                {...noticeSheet.headerHandlers}
                className="px-5 pt-3 pb-2.5 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={noticeSheet.grabberProps} isFullscreen={noticeSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#111111]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444]" />
                    {activeNotice.tag} · {activeNotice.time}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveNotice(null)}
                    aria-label="閉じる"
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px] shrink-0"
                  >
                    ✕
                  </button>
                </div>
              </div>

              <div ref={noticeSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-5 space-y-4">
                {(() => {
                  const enriched = activeNotice.sourceUrl ? enrichedNoticeMap[activeNotice.sourceUrl] : undefined;
                  const fullTitle = enriched?.title || activeNotice.title;
                  const fullDetail = enriched?.detail || activeNotice.detail;
                  const isLoadingDetail = Boolean(
                    activeNotice.sourceUrl && noticeDetailLoadingUrl === activeNotice.sourceUrl
                  );
                  return (
                    <div>
                      <h3 className="text-[15.5px] font-bold text-[#111111] leading-snug">{fullTitle}</h3>
                      {isLoadingDetail ? (
                        <p className="text-[12px] text-[#71717A] mt-2 leading-relaxed">
                          公式ページの全文を取得しています...
                        </p>
                      ) : (
                        <p className="text-[12.5px] text-[#52525B] mt-2.5 leading-relaxed whitespace-pre-line">
                          {fullDetail}
                        </p>
                      )}
                    </div>
                  );
                })()}

                {(activeNotice.category === 'transit' || activeNotice.tag.includes('交通')) && (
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
                      <div className="rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] p-3.5 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[12px] font-bold text-[#111111]">お気に入り駅・路線フォロー</span>
                              <span className="crayon-yellow-badge px-2 py-0.5 rounded-full text-[9.5px] font-bold">
                                {focusCamp.name}
                              </span>
                              {totalFavs > 0 && (
                                <span className="font-num px-1.5 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9px] font-bold">
                                  ★ {totalFavs}件
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-[#71717A] mt-0.5 leading-snug">
                              登録した駅・路線に遅延や運転見合わせが出ると自動で最上部に通知します
                            </p>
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
                              className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] text-[10px] font-bold text-[#111111] shrink-0 smooth-tap"
                            >
                              {transitRefreshing ? '更新中...' : '最新に更新'}
                            </button>
                          )}
                        </div>

                        <div className="space-y-1.5 pt-2 border-t border-[#E4E4E7]">
                          <div className="text-[10px] font-bold text-[#71717A] flex items-center gap-1">
                            <AppIcon name="pin" className="w-3 h-3 text-[#111111]" />
                            <span>利用駅</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {campStations.map((st) => {
                              const activeFav = favStations.includes(st);
                              return (
                                <button
                                  key={`${focusCamp.code}_st_${st}`}
                                  type="button"
                                  onClick={() => props.onToggleFavoriteStation?.(st)}
                                  className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border smooth-tap inline-flex items-center gap-1 ${
                                    activeFav
                                      ? 'crayon-yellow-badge'
                                      : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#3F3F46] hover:border-[#111111]'
                                  }`}
                                >
                                  <AppIcon name="star" className={`w-2.5 h-2.5 ${activeFav ? 'text-[#D97706]' : 'text-[#D4D4D8]'}`} />
                                  <span>{st}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="space-y-1.5 pt-2 border-t border-[#E4E4E7]">
                          <div className="text-[10px] font-bold text-[#71717A] flex items-center gap-1">
                            <AppIcon name="train" className="w-3 h-3 text-[#111111]" />
                            <span>対象路線</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {campLines.map((ln) => {
                              const activeFav = favLines.includes(ln);
                              return (
                                <button
                                  key={`${focusCamp.code}_ln_${ln}`}
                                  type="button"
                                  onClick={() => props.onToggleFavoriteLine?.(ln)}
                                  className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border smooth-tap inline-flex items-center gap-1 ${
                                    activeFav
                                      ? 'crayon-yellow-badge'
                                      : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B] hover:border-[#111111]'
                                  }`}
                                >
                                  <AppIcon name="star" className={`w-2.5 h-2.5 ${activeFav ? 'text-[#D97706]' : 'text-[#D4D4D8]'}`} />
                                  <span>{ln}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {props.onAddCustomTransitFavorite && (
                          <div className="pt-2 border-t border-[#E4E4E7] flex items-center gap-1.5">
                            <input
                              type="text"
                              value={customTransitInput}
                              onChange={(e) => setCustomTransitInput(e.target.value)}
                              placeholder="お気に入りの駅・路線を追加（例: 阪急京都線）"
                              className="flex-1 bg-[#FFFFFF] border border-[#E4E4E7] rounded-full px-3 py-1.5 text-[11px] focus:border-[#111111] outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const clean = customTransitInput.trim();
                                if (!clean) return;
                                const isStation = clean.endsWith('駅');
                                props.onAddCustomTransitFavorite?.(isStation ? 'station' : 'line', clean);
                                setCustomTransitInput('');
                              }}
                              className="px-3.5 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold shrink-0 smooth-tap"
                            >
                              追加
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()
                )}

                {(activeNotice.sourceUrl || (activeNotice.matchedCourseId && activeNotice.noticeAction && props.onApplyNoticeCourseStatus)) && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {activeNotice.matchedCourseId && activeNotice.noticeAction && props.onApplyNoticeCourseStatus && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = activeNotice;
                          setActiveNotice(null);
                          props.onApplyNoticeCourseStatus?.(target);
                        }}
                        className="flex-1 min-w-[160px] py-2.5 px-3.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12px] font-bold smooth-tap"
                      >
                        {activeNotice.noticeAction === 'cancelled'
                          ? '時間割に休講を反映'
                          : activeNotice.noticeAction === 'makeup'
                            ? '時間割に補講を反映'
                            : '時間割で確認'}
                      </button>
                    )}
                    {activeNotice.sourceUrl && /^https?:\/\//i.test(activeNotice.sourceUrl) && (
                      <a
                        href={activeNotice.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-w-[140px] py-2.5 px-3.5 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] text-[12px] font-bold text-center hover:border-[#111111] smooth-tap"
                      >
                        出典・運行詳細を見る ↗
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Compose Post Modal (Locked to Board Room — Everytime Style Anonymity) */}
      {showCompose && (
        <ModalPortal>
          <div ref={composeSheet.overlayRef} className={getExpandableSheetOverlayClass(composeSheet.isFullscreen, 'z-50')}>
            <div onClick={() => setShowCompose(false)} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
            <div
              ref={composeSheet.sheetRef}
              {...composeSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(composeSheet.isFullscreen, composeSheet.hasSheetInteracted, 'max-h-[86dvh]')}
            >
              <div
                ref={composeSheet.headerDragZoneRef}
                {...composeSheet.headerHandlers}
                className="px-5 pt-3 pb-3 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={composeSheet.grabberProps} isFullscreen={composeSheet.isFullscreen} />
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-[15px] font-bold text-[#111111]">新規投稿</h3>
                    <p className="text-[10.5px] text-[#71717A]">投稿先: {composeBoard}</p>
                  </div>
                  <button onClick={() => setShowCompose(false)} className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]">
                    ✕
                  </button>
                </div>
              </div>
              <div ref={composeSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-5 space-y-3">
              <div className="space-y-3">
                <div>
                  <label className="block text-[10.5px] font-semibold text-[#71717A] mb-1">投稿者表示</label>
                  <select
                    value={composeAnon ? 'anon' : 'nick'}
                    onChange={(e) => setComposeAnon(e.target.value === 'anon')}
                    className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3 py-2 text-[12px] font-semibold"
                  >
                    <option value="anon">匿名 · エタ式コメント時は主</option>
                    <option value="nick">{props.nickname || 'ゲスト'}</option>
                  </select>
                </div>
                {composeBoard === 'フリマ・譲ります' && (
                  <div>
                    <label className="block text-[10.5px] font-semibold text-[#71717A] mb-1">
                      キャンパス内手渡し指定スポット
                    </label>
                    <select
                      value={composeFleaSpot}
                      onChange={(e) => setComposeFleaSpot(e.target.value)}
                      className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3 py-2 text-[12px] font-semibold"
                    >
                      {FLEA_MEETUP_SPOTS.map((spot) => (
                        <option key={spot} value={spot}>
                          場所: {spot}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <input
                  type="text"
                  maxLength={48}
                  value={composeTitle}
                  onChange={(e) => setComposeTitle(e.target.value)}
                  placeholder="タイトル"
                  className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2.5 text-[13px] font-bold focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111]"
                />
                <textarea
                  rows={4}
                  value={composeBody}
                  onChange={(e) => setComposeBody(e.target.value)}
                  placeholder={`${composeBoard}への質問・情報・募集を共有...`}
                  className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2.5 text-[12.5px] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111] resize-none"
                />
                <button
                  onClick={() => {
                    if (!composeTitle.trim() || !composeBody.trim()) {
                      props.onToast('タイトルと本文を入力してください');
                      return;
                    }
                    props.onCreatePost(
                      composeBoard,
                      composeAnon,
                      composeTitle.trim(),
                      composeBody.trim(),
                      composeBoard === 'フリマ・譲ります' ? composeFleaSpot : undefined
                    );
                    setComposeTitle('');
                    setComposeBody('');
                    if (typeof window !== 'undefined') window.localStorage.removeItem(draftKey);
                    setShowCompose(false);
                  }}
                  className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold smooth-tap"
                >
                  投稿する
                </button>
              </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Everytime-Style Post Detail Sheet (主 / 匿名1, 匿名2 Consistent Thread IDs + Legal Block) */}
      {activePost && !activePost.blinded && (
        <ModalPortal>
          <div ref={postSheet.overlayRef} className={getExpandableSheetOverlayClass(postSheet.isFullscreen, 'z-50')}>
            <div onClick={() => setDetailPostId(null)} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
            <div
              ref={postSheet.sheetRef}
              {...postSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(postSheet.isFullscreen, postSheet.hasSheetInteracted, 'h-[88dvh] sm:h-[780px]')}
            >
              <div
                ref={postSheet.headerDragZoneRef}
                {...postSheet.headerHandlers}
                className="pt-2.5 pb-2 px-4 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={postSheet.grabberProps} isFullscreen={postSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      onClick={() => {
                        const target = activePost.board;
                        setDetailPostId(null);
                        openBoardRoom(target);
                      }}
                      className={`${isMinorBoardName(activePost.board) ? 'crayon-blue-badge' : 'crayon-yellow-badge'} px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold shrink-0 hover:underline`}
                    >
                      {activePost.board} ›
                    </button>
                    <span className="font-num text-[10.5px] text-[#71717A] truncate">
                      {activePost.anon ? '匿名' : activePost.author}
                      {activePost.isMine ? ' 主' : ''}
                      {(activePost.authorRankBadge || activePost.isMine) &&
                        ` · ${(activePost.isMine ? rankBadge.communityLabel : (activePost.authorRankBadge ?? '')).replace(/\s*·?\s*学内上位\s*[\d.]+%/g, '').replace(/\s*·?\s*上位\s*[\d.]+%/g, '').trim()}`}{' '}
                      · {activePost.time}
                    </span>
                  </div>
                  <button
                    onClick={() => setDetailPostId(null)}
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px] shrink-0"
                  >
                    ✕
                  </button>
                </div>
              </div>

              <div ref={postSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-4">
                <div>
                  <h2 className="text-[16.5px] font-bold text-[#111111] leading-snug">{activePost.title}</h2>
                  <p className="text-[13px] text-[#111111]/85 mt-2.5 leading-relaxed whitespace-pre-line">{activePost.body}</p>
                  <div className="mt-4 pt-3 border-t border-[#E4E4E7] flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => props.onTogglePostLike(activePost.id)}
                        className={`px-3 py-1.5 rounded-full text-[11.5px] font-semibold border smooth-tap inline-flex items-center gap-1.5 ${
                          activePost.liked
                            ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                            : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                        }`}
                      >
                        <span className={activePost.liked ? 'text-[#EF4444]' : ''}>♥</span>
                        <span>
                          共感 <span className="font-num">{activePost.likes}</span>
                        </span>
                      </button>
                      <span className="px-3 py-1.5 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[11.5px] font-medium text-[#71717A]">
                        コメント <span className="font-num">{activePost.comments.length}</span>
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {activePost.isMine && props.onDeletePost && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingConfirm({
                              title: 'この投稿を削除しますか？',
                              message: 'あなたが投稿したスレッドとコメントを完全に削除します。',
                              confirmLabel: '削除する',
                              danger: true,
                              onConfirm: () => {
                                setPendingConfirm(null);
                                const targetId = activePost.id;
                                setDetailPostId(null);
                                props.onDeletePost?.(targetId);
                              },
                            })
                          }
                          className="px-2.5 py-1 rounded-full border border-[#FECACA] bg-[#FEF2F2] text-[10px] font-bold text-[#EF4444]"
                        >
                          削除
                        </button>
                      )}
                      {props.onOpenLegalReport && (
                        <button
                          type="button"
                          onClick={() => props.onOpenLegalReport?.(`投稿「${activePost.title}」`)}
                          className="px-2.5 py-1 rounded-full border border-[#E4E4E7] bg-[#FAFAFA] text-[10px] font-semibold text-[#71717A] hover:text-[#111111]"
                        >
                          権利・削除依頼
                        </button>
                      )}
                      {props.onBlockAuthor && !activePost.isMine && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingConfirm({
                              title: `${activePost.author}さんをブロックしますか？`,
                              message: '今後この投稿者の投稿がタイムラインに表示されなくなります。',
                              confirmLabel: 'ブロックする',
                              danger: true,
                              onConfirm: () => {
                                setPendingConfirm(null);
                                props.onBlockAuthor?.(activePost.author);
                                setDetailPostId(null);
                              },
                            })
                          }
                          className="px-2.5 py-1 rounded-full border border-[#E4E4E7] bg-[#FAFAFA] text-[10px] font-semibold text-[#71717A] hover:text-[#EF4444]"
                        >
                          ブロック
                        </button>
                      )}
                      <button
                        onClick={() =>
                          setPendingConfirm({
                            title: 'この投稿を通報しますか？',
                            message: '不適切な投稿としてコミュニティ運営・モデレーションへ報告します。',
                            confirmLabel: '通報する',
                            danger: true,
                            onConfirm: () => {
                              setPendingConfirm(null);
                              const willBlind = activePost.reports + 1 >= 30 && !activePost.reportedByMe;
                              props.onReportPost(activePost.id);
                              if (willBlind) setDetailPostId(null);
                            },
                          })
                        }
                        className={`px-2.5 py-1 rounded-full border text-[10.5px] font-num font-semibold ${
                          activePost.reports >= 25
                            ? 'border-[#EF4444]/40 text-[#EF4444] bg-[#EF4444]/5'
                            : 'border-[#E4E4E7] text-[#71717A] bg-[#FAFAFA]'
                        }`}
                      >
                        通報 {activePost.reports}/30
                      </button>
                    </div>
                  </div>
                </div>

                {/* Comments: Upvote/Downvote, Top 4 Popular Comments Pinned, 30 Comments/Page Pagination */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#71717A]">コメント {activePost.comments.length}件</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setMyCommentsOnly((v) => !v)}
                        className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border smooth-tap ${
                          myCommentsOnly
                            ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                            : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                        }`}
                      >
                        自分のコメント
                      </button>
                    </div>
                  </div>
                  {activePost.comments.length === 0 ? (
                    <div className="py-6 text-center text-[11.5px] text-[#71717A] bg-[#FAFAFA] rounded-2xl border border-[#E4E4E7]">
                      最初のコメントを残してみましょう
                    </div>
                  ) : (
                    (() => {
                      const filteredComments = activePost.comments.filter((c) => {
                        if (!myCommentsOnly) return true;
                        if (c.isMine) return true;
                        if (activePost.isMine && c.isOp) return true;
                        if (activePost.myAnonIndex && c.anonNum === activePost.myAnonIndex) return true;
                        return false;
                      });

                      const topPopularComments: PostComment[] = !myCommentsOnly
                        ? selectPopularComments(activePost, 4)
                        : [];

                      const totalPages = Math.max(1, Math.ceil(filteredComments.length / COMMENTS_PER_PAGE));
                      const safePage = Math.min(commentPage, totalPages);
                      const pagedComments = filteredComments.slice(
                        (safePage - 1) * COMMENTS_PER_PAGE,
                        safePage * COMMENTS_PER_PAGE
                      );

                      const renderCommentRow = (c: PostComment, isPinnedBest: boolean) => {
                        const displayAuthor = c.isOp ? '匿名 · 主' : c.anonNum ? `匿名${c.anonNum}` : c.author;
                        const canDeleteComment = Boolean(
                          props.onDeleteComment && (c.isMine || (activePost.isMine && c.isOp))
                        );
                        const upCnt = c.upvotes ?? 0;
                        const downCnt = c.downvotes ?? 0;
                        return (
                          <div
                            key={`${isPinnedBest ? 'best_' : ''}${c.id}`}
                            className={`p-3 rounded-2xl border ${
                              !isPinnedBest && c.replyToLabel ? 'ml-4 ' : ''
                            }${
                              c.isOp
                                ? 'bg-[#FFFFFF] border-[#111111]/30'
                                : 'bg-[#FAFAFA] border-[#E4E4E7]'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[10px] text-[#71717A] font-num gap-1.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {isPinnedBest && (
                                  <span className="crayon-yellow-badge px-1.5 py-0.5 rounded text-[8.5px] font-bold">
                                    人気
                                  </span>
                                )}
                                <span className="font-bold text-[#111111]">{displayAuthor}</span>
                                {c.isOp && (
                                  <span className="px-1.5 py-0.2 rounded-full bg-[#111111] text-[#FFFFFF] text-[8.5px] font-bold">
                                    投稿者
                                  </span>
                                )}
                                {c.authorRankBadge && (
                                  <span className="px-1.5 py-0.2 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] text-[8.5px] font-bold">
                                    {c.authorRankBadge}
                                  </span>
                                )}
                                <span className="text-[9.5px]">{c.time}</span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => props.onVoteComment?.(activePost.id, c.id, 'up')}
                                  className={`px-1.5 py-0.5 rounded-full border text-[9.5px] font-bold inline-flex items-center gap-0.5 smooth-tap ${
                                    c.myVote === 'up'
                                      ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                                      : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#3F3F46]'
                                  }`}
                                >
                                  <span>
                                    <AppIcon name="thumbsUp" className="w-2.5 h-2.5" />
                                  </span>
                                  <span>{upCnt}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => props.onVoteComment?.(activePost.id, c.id, 'down')}
                                  className={`px-1.5 py-0.5 rounded-full border text-[9.5px] font-bold inline-flex items-center gap-0.5 smooth-tap ${
                                    c.myVote === 'down'
                                      ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                                      : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A]'
                                  }`}
                                >
                                  <span>
                                    <AppIcon name="thumbsDown" className="w-2.5 h-2.5" />
                                  </span>
                                  <span>{downCnt}</span>
                                </button>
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
                                    className="px-2 py-0.5 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[9.5px] font-bold text-[#111111]"
                                  >
                                    削除
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setReplyToLabel(displayAuthor)}
                                  className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[9.5px] font-semibold text-[#111111] hover:border-[#111111]"
                                >
                                  返信
                                </button>
                              </div>
                            </div>
                            <p className="text-[12px] text-[#111111] mt-1 leading-relaxed">
                              {c.replyToLabel && (
                                <span className="font-bold text-[#111111] mr-1.5">@{c.replyToLabel}</span>
                              )}
                              {c.text}
                            </p>
                          </div>
                        );
                      };

                      return (
                        <div className="space-y-2">
                          {topPopularComments.length > 0 && (
                            <div className="space-y-1.5 pb-2 border-b border-[#E4E4E7]">
                              <div className="text-[10px] font-bold text-[#71717A]">
                                人気コメント（上位{topPopularComments.length}件）
                              </div>
                              {topPopularComments.map((bc) => renderCommentRow(bc, true))}
                            </div>
                          )}

                          <div className="space-y-2">
                            {pagedComments.map((c) => renderCommentRow(c, false))}
                          </div>

                          {totalPages > 1 && (
                            <div className="pt-2 flex items-center justify-center gap-2 font-num text-[11px]">
                              <button
                                type="button"
                                disabled={safePage <= 1}
                                onClick={() => setCommentPage((p) => Math.max(1, p - 1))}
                                className="px-3 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] font-bold text-[#111111] disabled:opacity-40"
                              >
                                ‹ 前へ
                              </button>
                              <span className="font-bold text-[#52525B]">
                                {safePage} / {totalPages}ページ（30件表示）
                              </span>
                              <button
                                type="button"
                                disabled={safePage >= totalPages}
                                onClick={() => setCommentPage((p) => Math.min(totalPages, p + 1))}
                                className="px-3 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] font-bold text-[#111111] disabled:opacity-40"
                              >
                                次へ ›
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })()
                  )}
                </div>
              </div>

              <div className="border-t border-[#E4E4E7] bg-[#FFFFFF] shrink-0">
                {replyToLabel && (
                  <div className="px-4 pt-2 flex items-center justify-between text-[10.5px] text-[#111111] font-semibold">
                    <span>↳ @{replyToLabel} に返信中</span>
                    <button
                      type="button"
                      onClick={() => setReplyToLabel(null)}
                      className="text-[#71717A] hover:text-[#111111]"
                    >
                      解除 ✕
                    </button>
                  </div>
                )}
                <div className="p-3 flex items-center gap-2">
                  <input
                    type="text"
                    value={commentInput}
                    onChange={(e) => setCommentInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && commentInput.trim()) {
                        props.onAddComment(activePost.id, commentInput.trim(), replyToLabel ?? undefined);
                        setCommentInput('');
                        setReplyToLabel(null);
                      }
                    }}
                    placeholder={activePost.isMine ? '主として返信...' : 'スレッド固定の匿名IDでコメント...'}
                    className="flex-1 bg-[#F4F4F5] border border-[#E4E4E7] rounded-full px-3.5 py-2 text-[12px] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111]"
                  />
                  <button
                    onClick={() => {
                      if (!commentInput.trim()) return;
                      props.onAddComment(activePost.id, commentInput.trim(), replyToLabel ?? undefined);
                      setCommentInput('');
                      setReplyToLabel(null);
                    }}
                    className="px-4 py-2 rounded-full bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold shrink-0 smooth-tap"
                  >
                    送信
                  </button>
                </div>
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
    </div>
  );
}
