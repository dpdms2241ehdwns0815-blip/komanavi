'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSwipeToClose } from '@/lib/useSwipeToClose';
import { FLEA_MEETUP_SPOTS, OFFICIAL_BOARDS, computeHotScore, formatRankTopBadge, getHotThresholdForUni } from '@/data/constants';
import { hapticLight } from '@/lib/haptics';
import { triggerLightHaptic } from '@/lib/native';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { AdMobBannerPreview } from '@/components/AdMobBannerPreview';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ContextualTipBanner } from '@/components/ContextualTipBanner';
import { ModalPortal } from '@/components/ModalPortal';
import { AppIcon } from '@/components/AppIcon';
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
  onAddComment: (postId: string, text: string, replyToLabel?: string) => void;
  onCreatePost: (board: string, anon: boolean, title: string, body: string, fleaSpot?: string) => void;
  onHidePost: (id: string) => void;
  onRestoreHiddenPosts: () => void;
  onOpenCourseSearch?: (query?: string) => void;
  onOpenLegalReport?: (target: string) => void;
  unreadNotificationsCount?: number;
  onOpenNotifications?: () => void;
  onToast: (msg: string) => void;
}

const HOT_PAGE_SIZE = 4;
const COMMENTS_PER_PAGE = 30;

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
  const [commentInput, setCommentInput] = useState('');
  const [replyToLabel, setReplyToLabel] = useState<string | null>(null);
  const [myCommentsOnly, setMyCommentsOnly] = useState(false);
  const [commentPage, setCommentPage] = useState(1);

  useEffect(() => {
    setCommentPage(1);
  }, [detailPostId, myCommentsOnly]);

  const miniSwipe = useSwipeToClose({ onClose: () => setShowMiniModal(false) });
  const noticeSwipe = useSwipeToClose({ onClose: () => setActiveNotice(null) });
  const composeSwipe = useSwipeToClose({ onClose: () => setShowCompose(false) });

  useOverlayLock(Boolean(activeBoardRoom), () => setActiveBoardRoom(null));
  useOverlayLock(showMiniModal, () => setShowMiniModal(false));
  useOverlayLock(Boolean(activeNotice), () => setActiveNotice(null));
  useOverlayLock(showCompose, () => setShowCompose(false));
  useOverlayLock(Boolean(detailPostId), () => setDetailPostId(null));
  useOverlayLock(Boolean(cardActionMenuId), () => setCardActionMenuId(null));

  useEffect(() => {
    const onRecover = (ev: Event) => {
      const stepId = (ev as CustomEvent<{ stepId?: string }>).detail?.stepId;
      if (stepId === 'home_board_sort') {
        setActiveBoardRoom('履修・過去問');
      }
    };
    window.addEventListener('komanavi-tutorial-recover', onRecover);
    return () => window.removeEventListener('komanavi-tutorial-recover', onRecover);
  }, []);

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

  const sheetRef = useRef<HTMLDivElement | null>(null);
  const sheetScrollRef = useRef<HTMLDivElement | null>(null);
  const sheetDrag = useRef<{
    mode: 'pulldown' | 'edgeswipe' | null;
    locked: boolean;
    sx: number;
    sy: number;
    dx: number;
    dy: number;
  }>({
    mode: null,
    locked: false,
    sx: 0,
    sy: 0,
    dx: 0,
    dy: 0,
  });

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

  const handleSheetStart = (x: number, y: number, fromHandle: boolean) => {
    const el = sheetRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const relX = x - rect.left;
    const atTop = (sheetScrollRef.current?.scrollTop ?? 0) <= 2;
    if (fromHandle) {
      sheetDrag.current = { mode: 'pulldown', locked: true, sx: x, sy: y, dx: 0, dy: 0 };
      el.style.animation = 'none';
      el.style.transition = 'none';
    } else if (atTop) {
      sheetDrag.current = { mode: 'pulldown', locked: false, sx: x, sy: y, dx: 0, dy: 0 };
    } else if (relX >= 0 && relX < 40) {
      sheetDrag.current = { mode: 'edgeswipe', locked: false, sx: x, sy: y, dx: 0, dy: 0 };
    } else {
      sheetDrag.current.mode = null;
      sheetDrag.current.locked = false;
    }
  };

  const handleSheetMove = (x: number, y: number) => {
    const el = sheetRef.current;
    const d = sheetDrag.current;
    if (!el || !d.mode) return;
    const rawDx = x - d.sx;
    const rawDy = y - d.sy;
    if (!d.locked) {
      if (Math.abs(rawDx) < 8 && Math.abs(rawDy) < 8) return;
      const atTop = (sheetScrollRef.current?.scrollTop ?? 0) <= 2;
      if (atTop && rawDy > 0 && rawDy > Math.abs(rawDx) * 1.15) {
        d.mode = 'pulldown';
        d.locked = true;
        el.style.animation = 'none';
        el.style.transition = 'none';
      } else if (rawDx > Math.abs(rawDy) * 1.25 && rawDx > 0 && d.sx - el.getBoundingClientRect().left < 40) {
        d.mode = 'edgeswipe';
        d.locked = true;
        el.style.animation = 'none';
        el.style.transition = 'none';
      } else {
        d.mode = null;
        return;
      }
    }
    if (d.mode === 'pulldown') {
      d.dy = Math.max(0, rawDy);
      el.style.transform = `translate3d(0, ${d.dy}px, 0)`;
    } else {
      d.dx = Math.max(0, rawDx);
      el.style.transform = `translate3d(${d.dx}px, 0, 0)`;
    }
  };

  const handleSheetEnd = () => {
    const el = sheetRef.current;
    const d = sheetDrag.current;
    if (!el || !d.mode) return;
    const mode = d.mode;
    const wasLocked = d.locked;
    d.mode = null;
    d.locked = false;
    if (wasLocked && ((mode === 'pulldown' && d.dy > 90) || (mode === 'edgeswipe' && d.dx > 90))) {
      el.style.transition = 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = mode === 'pulldown' ? 'translate3d(0, 100%, 0)' : 'translate3d(100%, 0, 0)';
      setTimeout(() => setDetailPostId(null), 190);
    } else {
      el.style.transition = 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = 'translate3d(0, 0, 0)';
    }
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
              {isHotFeed && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] font-num text-[9px] font-bold shrink-0">
                  HOT
                </span>
              )}
              <span
                onClick={(e) => {
                  if (!isHotFeed) return;
                  e.stopPropagation();
                  openBoardRoom(p.board);
                }}
                className="px-2 py-0.5 rounded-full bg-[#F4F4F5] text-[#111111] text-[10px] font-semibold truncate hover:underline"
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
                  className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border shrink-0 smooth-tap ${
                    p.fleaStatus === '手渡し完了'
                      ? 'bg-[#F4F4F5] border-[#E4E4E7] text-[#71717A]'
                      : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                  }`}
                >
                  {p.fleaStatus ?? '募集中'} · {p.fleaSpot ?? '正門前'}
                </button>
              )}
            </div>
            <div className="flex items-center gap-1 font-num text-[10px] text-[#71717A] shrink-0">
              <span className="truncate max-w-[78px]">{p.anon ? '匿名' : p.author}</span>
              {p.isObOg && (
                <span className="px-1.5 py-0.2 rounded-full bg-[#111111] text-[#FFFFFF] text-[8.5px] font-bold shrink-0">
                  OB/OG
                </span>
              )}
              {p.isMine && (
                <span className="px-1 py-0.2 rounded bg-[#111111] text-[#FFFFFF] text-[8.5px] font-bold">
                  主
                </span>
              )}
              {(p.authorRankBadge || p.isMine) && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[#111111] text-[9px] font-bold shrink-0">
                  {(p.isMine ? rankBadge.communityLabel : (p.authorRankBadge ?? ''))
                    .replace(/\s*·?\s*学内上位\s*[\d.]+%/g, '')
                    .replace(/\s*·?\s*上位\s*[\d.]+%/g, '')
                    .trim()}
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
                className="ml-0.5 w-6 h-6 rounded-full hover:bg-[#F4F4F5] flex items-center justify-center text-[13px] font-bold text-[#111111] shrink-0"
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
    <div className="pb-16 relative">
      {/* Home Header */}
      <header className="sticky top-0 z-20 glass-bar px-4 pt-3 pb-2.5 border-b border-[#E4E4E7] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <UniversityLogo uni={props.uni} sizeClass="w-7 h-7" />
          <span className="text-[14.5px] font-bold tracking-tight text-[#111111] truncate">{props.uni}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={props.onOpenRank}
            className="font-num text-[10.5px] font-semibold px-2.5 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] hover:border-[#111111] smooth-tap inline-flex items-center gap-1"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B]" />
            <span>{rankBadge.communityLabel}</span>
          </button>
          {props.onOpenNotifications && (
            <button
              type="button"
              onClick={props.onOpenNotifications}
              aria-label="通知ボックス"
              className="relative w-8 h-8 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] flex items-center justify-center text-[#111111] hover:border-[#111111] smooth-tap"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              {(props.unreadNotificationsCount ?? 0) > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-[#111111] text-[#FFFFFF] font-num text-[9px] font-bold flex items-center justify-center">
                  {props.unreadNotificationsCount}
                </span>
              )}
            </button>
          )}
          <button onClick={props.onOpenMyPage} aria-label="マイページ" className="rounded-full smooth-tap">
            <UserAvatar doodleIdx={props.doodleIdx} customPhotoUrl={props.customPhotoUrl} sizeClass="w-8 h-8" />
          </button>
        </div>
      </header>

      {props.showDelayedTip && props.onDismissTip && (
        <ContextualTipBanner
          doodleIdx={props.doodleIdx}
          customPhotoUrl={props.customPhotoUrl}
          badge="掲示板ガイド"
          text="話題の投稿や各掲示板を閲覧できます。投稿は長押し・⋮から管理できます。"
          onDismiss={props.onDismissTip}
        />
      )}

      {props.accountRoleMode === 'obog' && (
        <div className="mx-4 mt-2.5 px-3 py-1.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2 text-[10.5px]">
          <span className="font-bold text-[#111111] inline-flex items-center gap-1.5">
            <AppIcon name="gradCap" className="w-3.5 h-3.5" />
            <span>OB・OG キャリア相談モード中</span>
          </span>
          <span className="text-[#71717A] truncate">在学生板の一般書き込みは保護分離中</span>
        </div>
      )}

      {/* Unified Search Bar + Course/Professor Search Entry */}
      <div className="px-4 pt-3 pb-2.5 space-y-1.5">
        <div className="relative">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setHotPage(1);
            }}
            placeholder="掲示板・投稿を検索"
            className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl pl-3.5 pr-8 py-2 text-[12.5px] text-[#111111] placeholder:text-[#71717A] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111] transition"
          />
          {searchQuery && (
            <button
              onClick={() => {
                setSearchQuery('');
                setHotPage(1);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-[#71717A]"
            >
              ✕
            </button>
          )}
        </div>
        {props.onOpenCourseSearch && (
          <button
            type="button"
            data-tutorial-target="tutorial-course-search"
            onClick={() => props.onOpenCourseSearch?.('')}
            className="w-full px-3 py-1.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between text-[11px] hover:border-[#111111] smooth-tap"
          >
            <span className="font-semibold text-[#111111] truncate">
              '講義・教授・試験対策・授業評価を検索'
            </span>
            <span className="font-num text-[10px] font-bold text-[#71717A] shrink-0">開く ›</span>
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
        <span className="px-3 py-1.5 rounded-full text-[11.5px] font-bold shrink-0 bg-[#111111] text-[#FFFFFF]">
          HOT · 話題
        </span>
        {OFFICIAL_BOARDS.map((boardName) => (
          <button
            key={boardName}
            data-tutorial-target={boardName === '履修・過去問' ? 'tutorial-board-chip' : undefined}
            onClick={() => openBoardRoom(boardName)}
            className="px-3 py-1.5 rounded-full text-[11.5px] font-semibold shrink-0 bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] hover:border-[#111111] smooth-tap"
          >
            {boardName}
          </button>
        ))}
        <button
          onClick={() => setShowMiniModal(true)}
          className="px-3 py-1.5 rounded-full text-[11.5px] font-semibold shrink-0 bg-[#FFFFFF] border border-dashed border-[#E4E4E7] text-[#111111] hover:border-[#111111] smooth-tap"
        >
          + ミニ板作成
        </button>
      </div>

      {/* Collapsible Recent / Favorite 10-Slot 2-Column Grid */}
      <div className="mx-4 mb-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] overflow-hidden">
        <div className="px-3 py-2 flex items-center justify-between border-b border-[#E4E4E7]">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                setDrawerTab('recent');
                setDrawerOpen(true);
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold smooth-tap ${
                drawerTab === 'recent' ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A]'
              }`}
            >
              最近訪問
            </button>
            <button
              onClick={() => {
                setDrawerTab('favorite');
                setDrawerOpen(true);
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold smooth-tap ${
                drawerTab === 'favorite' ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A]'
              }`}
            >
              お気に入り
            </button>
          </div>
          <button
            onClick={() => setDrawerOpen(!drawerOpen)}
            className="w-7 h-7 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[11px] font-bold text-[#71717A] smooth-tap"
          >
            {drawerOpen ? '∧' : '∨'}
          </button>
        </div>

        {drawerOpen && (
          <div className="grid grid-cols-2 gap-[1px] bg-[#E4E4E7] anim-fade">
            {drawerItems.length === 0 ? (
              <div className="col-span-2 py-4 text-center text-[11px] text-[#71717A] bg-[#FFFFFF]">
                お気に入り登録された掲示板はありません
              </div>
            ) : (
              <>
                {drawerItems.map((b) => (
                  <div
                    key={b.id}
                    onClick={() => openBoardRoom(b.name)}
                    className="px-3 py-2 flex items-center justify-between gap-1 cursor-pointer bg-[#FFFFFF] hover:bg-[#FAFAFA] transition"
                  >
                    <div className="min-w-0 flex items-center gap-1">
                      <span className="text-[11.5px] font-medium text-[#111111] truncate">{b.name}</span>
                      {b.minor && (
                        <span className="font-num text-[9px] px-1 py-0.5 rounded bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] font-semibold inline-flex items-center shrink-0">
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
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-[#EF4444]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444]" />
                お知らせ · {n.tag}
              </span>
              <span className="font-num text-[9.5px] text-[#71717A]">{n.time}</span>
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
            <span className="px-2 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[9.5px] font-semibold text-[#71717A]">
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
          <div className="py-10 text-center rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-[12px] text-[#71717A]">
            該当するHOT投稿がありません
          </div>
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
              className="px-2.5 py-1.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] font-semibold text-[#111111] disabled:opacity-40 smooth-tap"
            >
              ‹ 前へ
            </button>
            {Array.from({ length: hotTotalPages }, (_, i) => i + 1).map((pg) => (
              <button
                key={pg}
                type="button"
                onClick={() => goToHotPage(pg)}
                className={`w-8 h-8 rounded-xl font-num text-[11.5px] font-bold border smooth-tap ${
                  clampedHotPage === pg
                    ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                    : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A] hover:text-[#111111]'
                }`}
              >
                {pg}
              </button>
            ))}
            <button
              type="button"
              disabled={clampedHotPage >= hotTotalPages}
              onClick={() => goToHotPage(Math.min(hotTotalPages, clampedHotPage + 1))}
              className="px-2.5 py-1.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] font-semibold text-[#111111] disabled:opacity-40 smooth-tap"
            >
              次へ ›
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
                      <span className="font-num text-[9.5px] px-1.5 py-0.5 rounded bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] font-semibold inline-flex items-center shrink-0">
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
              onScroll={(e) => setShowScrollTop(e.currentTarget.scrollTop > 220)}
              className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-2.5"
            >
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
          <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
            <div onClick={() => setShowMiniModal(false)} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
            <div ref={miniSwipe.sheetRef} {...miniSwipe.sheetHandlers} className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 anim-up">
              <div {...miniSwipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-3 cursor-grab" />
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-[15px] font-bold text-[#111111] inline-flex items-center gap-1.5">
                  <AppIcon name="boardM" className="w-4 h-4" />
                  <span>ミニ掲示板を作成</span>
                </h3>
                <button onClick={() => setShowMiniModal(false)} className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]">
                  ✕
                </button>
              </div>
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
        </ModalPortal>
      )}

      {/* Notice Detail Modal */}
      {activeNotice && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
            <div onClick={() => setActiveNotice(null)} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
            <div ref={noticeSwipe.sheetRef} {...noticeSwipe.sheetHandlers} className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 anim-up">
              <div {...noticeSwipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-3 cursor-grab" />
              <div className="flex items-center justify-between mb-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#111111]">
                  <span className={`w-1.5 h-1.5 rounded-full ${activeNotice.important ? 'bg-[#EF4444]' : 'bg-[#111111]'}`} />
                  {activeNotice.tag} · {activeNotice.time}
                </span>
                <button onClick={() => setActiveNotice(null)} className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]">
                  ✕
                </button>
              </div>
              <h3 className="text-[15.5px] font-bold text-[#111111] leading-snug">{activeNotice.title}</h3>
              <p className="text-[12.5px] text-[#71717A] mt-2.5 leading-relaxed">{activeNotice.detail}</p>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Compose Post Modal (Locked to Board Room — Everytime Style Anonymity) */}
      {showCompose && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
            <div onClick={() => setShowCompose(false)} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
            <div ref={composeSwipe.sheetRef} {...composeSwipe.sheetHandlers} className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 anim-up">
              <div {...composeSwipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-3 cursor-grab" />
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-[15px] font-bold text-[#111111]">新規投稿</h3>
                  <p className="text-[10.5px] text-[#71717A]">投稿先: {composeBoard}</p>
                </div>
                <button onClick={() => setShowCompose(false)} className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]">
                  ✕
                </button>
              </div>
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
        </ModalPortal>
      )}

      {/* Everytime-Style Post Detail Sheet (主 / 匿名1, 匿名2 Consistent Thread IDs + Legal Block) */}
      {activePost && !activePost.blinded && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
            <div onClick={() => setDetailPostId(null)} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
            <div
              ref={sheetRef}
              onTouchStart={(e) => {
                if (e.touches.length === 1 && !sheetDrag.current.mode) {
                  handleSheetStart(e.touches[0].clientX, e.touches[0].clientY, false);
                }
              }}
              onTouchMove={(e) => {
                if (e.touches.length === 1) handleSheetMove(e.touches[0].clientX, e.touches[0].clientY);
              }}
              onTouchEnd={handleSheetEnd}
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                const t = e.target as HTMLElement;
                if (t.closest('button, input, textarea, select, a')) return;
                if (!sheetDrag.current.mode) handleSheetStart(e.clientX, e.clientY, false);
              }}
              onMouseMove={(e) => {
                if (sheetDrag.current.mode) handleSheetMove(e.clientX, e.clientY);
              }}
              onMouseUp={handleSheetEnd}
              onMouseLeave={handleSheetEnd}
              className="relative w-full max-w-[430px] h-[88dvh] sm:h-[780px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] flex flex-col anim-up"
            >
              <div
                onTouchStart={(e) => {
                  if (e.touches.length === 1) {
                    e.stopPropagation();
                    handleSheetStart(e.touches[0].clientX, e.touches[0].clientY, true);
                  }
                }}
                onMouseDown={(e) => {
                  if (e.button !== 0) return;
                  const t = e.target as HTMLElement;
                  if (t.closest('button, input, textarea, select, a')) return;
                  e.stopPropagation();
                  handleSheetStart(e.clientX, e.clientY, true);
                }}
                className="pt-2.5 pb-2 px-4 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing"
              >
                <div className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-2.5" />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      onClick={() => {
                        const target = activePost.board;
                        setDetailPostId(null);
                        openBoardRoom(target);
                      }}
                      className="px-2.5 py-0.5 rounded-full bg-[#F4F4F5] text-[#111111] text-[10.5px] font-semibold shrink-0 hover:underline"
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

              <div ref={sheetScrollRef} className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-4">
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
                        ? [...activePost.comments]
                            .filter((c) => (c.upvotes ?? 0) - (c.downvotes ?? 0) >= 1)
                            .sort((a, b) => {
                              const sa = (a.upvotes ?? 0) - (a.downvotes ?? 0);
                              const sb = (b.upvotes ?? 0) - (b.downvotes ?? 0);
                              return sb - sa || (b.upvotes ?? 0) - (a.upvotes ?? 0);
                            })
                            .slice(0, 4)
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
                              isPinnedBest
                                ? 'bg-[#FEFCE8]/55 border-[#FDE047]'
                                : c.isOp
                                  ? 'bg-[#FFFFFF] border-[#111111]/30'
                                  : 'bg-[#FAFAFA] border-[#E4E4E7]'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[10px] text-[#71717A] font-num gap-1.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {isPinnedBest && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#111111] text-[#FFFFFF] text-[8.5px] font-bold">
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
                              <div className="text-[10px] font-bold text-[#854D0E]">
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
