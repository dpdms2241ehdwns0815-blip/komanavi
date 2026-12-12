'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { useProgressiveList, useVirtualListWindow } from '@/hooks/useProgressiveList';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { useChatClockTick } from '@/lib/useChatFloatingDate';
import {
  CAMPUS_FEED_CATEGORIES,
  ICEBREAKER_PURPOSE_TAGS,
  MAX_DAILY_ICEBREAKERS,
  checkCampusFeedSafety,
  isDemoFeedEnabled,
  loadCampusFeedPosts,
  loadIcebreakerRequests,
  saveCampusFeedPosts,
  saveIcebreakerRequests,
  validateCampusFeedPostDraft,
  validateIcebreakerRequest,
  type CampusFeedCategory,
  type CampusFeedPost,
  type CampusIcebreakerRequest,
  type IcebreakerPurposeTag,
  type PhotoFilterPreset,
} from '@/lib/campusFeed';
import {
  QA_PULSE_FEED_TEMPLATES,
  computeBoardReplyDelayMs,
  generateQaFeedComment,
} from '@/lib/qaLiveSimulation';
import { mergeQaDemoById } from '@/data/seedCore';
import {
  addLiveCampusFeedComment,
  applyPersonalFeedPrefs,
  campusFeedError,
  createLiveCampusFeedPost,
  deleteLiveCampusFeedPost,
  fetchLiveCampusFeedPosts,
  fetchLiveIcebreakerRequests,
  loadPersonalFeedPrefs,
  reportLiveCampusFeedPost,
  savePersonalFeedPrefs,
  sendLiveIcebreakerRequest,
} from '@/lib/campusFeedService';
import { uploadGroupCoverImage } from '@/lib/campusGroupService';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { hapticLight } from '@/lib/haptics';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { useCommunitySwipe } from './useCommunitySwipe';
import { AppIcon, KOMA_PURPOSE_ICON_MAP, type AppIconName } from '@/components/AppIcon';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { UserAvatar } from '@/components/UserAvatar';
import { KomaAvatarLightbox } from '@/components/koma/KomaAvatarLightbox';
import { resolveKomaMemberAvatar as resolveFeedAvatar } from '@/components/koma/komaShared';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { useOverlayLock } from '@/lib/overlayNavigation';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import type { KomaPhotoItem, KomaProfile, KomaPurposeBadge, UniversityName } from '@/types/komanavi';

function matchesPostSearch(p: CampusFeedPost, q: string) {
  return (
    p.caption.toLowerCase().includes(q) ||
    p.authorName.toLowerCase().includes(q) ||
    p.authorFaculty.toLowerCase().includes(q) ||
    (p.spotLabel ?? '').toLowerCase().includes(q) ||
    p.category.toLowerCase().includes(q) ||
    p.tags.some((t) => t.toLowerCase().includes(q))
  );
}

interface CampusInstagramFeedProps {
  onSwipeToTalk: () => void;
  renderMyChrome: (close: () => void) => React.ReactNode;
  searchOpen: boolean;
  profileSearchOpen: boolean;
  savedSignal: number;
  isActive?: boolean;
  uni: UniversityName;
  userId: string;
  isGuest?: boolean;
  isMasterUser?: boolean;
  myName: string;
  myFaculty: string;
  myYear: string;
  myDoodleIdx?: number;
  myAvatarUrl?: string | null;
  myPhotos?: KomaPhotoItem[];
  myGender?: string;
  myShowFaculty?: boolean;
  myShowGrade?: boolean;
  myAge?: string;
  myBirthplace?: string;
  myBio?: string;
  myLifeStyle?: string;
  myPurposeBadge?: KomaPurposeBadge;
  myFocusAreas?: string[];
  myInterestTags?: string[];
  myVoiceIntro?: { url: string; duration: number } | null;
  komaProfiles?: KomaProfile[];
  externalOpenMyProfileSignal?: number;
  externalOpenComposerSignal?: number;
  externalCloseModalsSignal?: number;
  externalShareGroup?: { id: string; title: string; category: string } | null;
  externalOpenFeedPostId?: string | null;
  onConsumedExternalProfile?: () => void;
  onConsumedExternalComposer?: () => void;
  onConsumedExternalShareGroup?: () => void;
  onConsumedExternalFeedPost?: () => void;
  onRegisterRefresh?: (fn: (() => Promise<void>) | null) => void;
  onOpenProfileSettings?: () => void;
  onOpenLinkedGroup?: (groupId: string) => void;
  onStartPurposeChat?: (peerId: string, peerName: string, purpose: IcebreakerPurposeTag, introMessage: string) => void;
  onToast?: (msg: string) => void;
}

function getTodayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const FILTER_CSS: Record<PhotoFilterPreset, string> = {
  none: '',
  mono: 'grayscale contrast-110',
  film: 'sepia-[.22] contrast-[1.04] brightness-[1.02]',
  vivid: 'saturate-125 contrast-105',
};

function FeedCommentsThread({
  post,
  myName,
  myDoodleIdx,
  myAvatarUrl,
  nowMs,
  onReply,
}: {
  post: CampusFeedPost;
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl: string | null;
  nowMs?: number;
  onReply: (commentId: string, parentId: string, authorName: string) => void;
}) {
  if (post.comments.length === 0) {
    return (
      <div className="py-12 text-center space-y-1.5">
        <div className="text-[13px] font-bold text-[#111111]">まだコメントはありません</div>
        <p className="text-[11.5px] text-[#71717A]">この投稿に最初のコメントを残してみましょう</p>
      </div>
    );
  }

  const ids = new Set(post.comments.map((c) => c.id));
  const roots = post.comments.filter((c) => !c.parentCommentId || !ids.has(c.parentCommentId));
  const repliesByParent = new Map<string, CampusFeedPost['comments']>();
  for (const c of post.comments) {
    if (c.parentCommentId && ids.has(c.parentCommentId)) {
      const list = repliesByParent.get(c.parentCommentId) ?? [];
      list.push(c);
      repliesByParent.set(c.parentCommentId, list);
    }
  }

  const renderItem = (c: CampusFeedPost['comments'][number], rootId: string, isReply: boolean) => {
    const commentAv = resolveFeedAvatar(c.authorName, myName, myDoodleIdx, myAvatarUrl);
    return (
      <div key={c.id} className="flex items-start gap-2.5">
        <UserAvatar
          doodleIdx={commentAv.doodleIdx}
          customPhotoUrl={commentAv.photoUrl}
          sizeClass={isReply ? 'w-6 h-6 shrink-0 mt-0.5' : 'w-7 h-7 shrink-0 mt-0.5'}
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate">{c.authorName}</span>
            <span className="text-[11px] text-[var(--kn-text-secondary)] shrink-0">{c.authorMeta}</span>
            <span className="text-[11px] text-[var(--kn-text-muted)] ml-auto shrink-0">
              {formatNoticeRelativeDate(c.createdAtIso || c.time, { now: nowMs })}
            </span>
          </div>
          <p className="text-[12.5px] text-[#27272A] leading-relaxed break-words mt-0.5">
            {c.replyToAuthorName && (
              <span className="font-semibold text-[#3182F6] mr-1">@{c.replyToAuthorName}</span>
            )}
            {c.text}
          </p>
          <button
            type="button"
            onClick={() => onReply(c.id, rootId, c.authorName)}
            className="mt-1 text-[11px] font-semibold text-[#71717A] hover:text-[#111111] transition-colors smooth-tap"
          >
            返信する
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {roots.map((root) => {
        const children = repliesByParent.get(root.id) ?? [];
        return (
          <div key={root.id} className="space-y-3">
            {renderItem(root, root.id, false)}
            {children.length > 0 && (
              <div className="ml-6 pl-3 border-l-[1.5px] border-black/[0.08] space-y-3">
                {children.map((rep) => renderItem(rep, root.id, true))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function KomaEditorialVisual({
  post,
  slideIdx,
  edgeToEdge = false,
  onChangeSlide,
  onOpenFullscreen,
  onDoubleTapSave,
}: {
  post: CampusFeedPost;
  slideIdx: number;
  edgeToEdge?: boolean;
  onChangeSlide: (nextIdx: number) => void;
  onOpenFullscreen?: (index: number) => void;
  onDoubleTapSave: () => void;
}) {
  const photos = post.photoUrls && post.photoUrls.length > 0 ? post.photoUrls : post.photoUrl ? [post.photoUrl] : [];
  const filterCls = FILTER_CSS[post.filterPreset ?? 'none'];
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const swipeRef = React.useRef<{
    active: boolean;
    locked: boolean;
    sx: number;
    sy: number;
    dx: number;
    t0: number;
    swiped: boolean;
    pointerId: number | null;
    source: 'touch' | 'pointer' | null;
  }>({ active: false, locked: false, sx: 0, sy: 0, dx: 0, t0: 0, swiped: false, pointerId: null, source: null });

  if (photos.length > 0) {
    const total = photos.length;
    const safeIdx = Math.max(0, Math.min(total - 1, slideIdx));

    const snapTrack = (targetIdx: number, animate = true, durationMs = 300) => {
      const track = trackRef.current;
      if (!track || total <= 1) return;
      const reduced = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
      track.style.transition = animate && !reduced ? `transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1)` : 'none';
      track.style.transform = `translate3d(${-targetIdx * (100 / total)}%, 0, 0)`;
    };

    const startSwipe = (x: number, y: number, pointerId: number | null, source: 'touch' | 'pointer') => {
      if (total <= 1) return;
      swipeRef.current = { active: true, locked: false, sx: x, sy: y, dx: 0, t0: Date.now(), swiped: false, pointerId, source };
    };

    const moveSwipe = (x: number, y: number, pointerId: number | null, source: 'touch' | 'pointer', stopProp: () => void) => {
      const st = swipeRef.current;
      if (!st.active || st.source !== source || (pointerId !== null && st.pointerId !== pointerId) || total <= 1) return;
      const rawDx = x - st.sx;
      const rawDy = y - st.sy;
      if (!st.locked) {
        if (Math.hypot(rawDx, rawDy) < 12) return;
        if (Math.abs(rawDx) > Math.abs(rawDy) * 1.5) {
          st.locked = true;
          st.swiped = true;
          st.sx = x;
          st.t0 = Date.now();
          stopProp();
        } else {
          st.active = false;
          return;
        }
      }
      stopProp();
      const dragDx = x - st.sx;
      const isEdge = (safeIdx === 0 && dragDx > 0) || (safeIdx === total - 1 && dragDx < 0);
      const damped = isEdge
        ? (dragDx < 0 ? -1 : 1) * Math.round(52 * (1 - Math.exp(-(Math.abs(dragDx) * 0.44) / 52)))
        : dragDx;
      st.dx = damped;
      const track = trackRef.current;
      if (track) {
        const boxW = track.parentElement?.clientWidth || 360;
        const pct = (damped / boxW) * (100 / total);
        track.style.transition = 'none';
        track.style.transform = `translate3d(${-safeIdx * (100 / total) + pct}%, 0, 0)`;
      }
    };

    const endSwipe = (pointerId: number | null, source: 'touch' | 'pointer') => {
      const st = swipeRef.current;
      if (!st.active || st.source !== source || (pointerId !== null && st.pointerId !== pointerId)) return;
      const wasLocked = st.locked;
      const dx = st.dx;
      const velocity = Math.abs(dx) / Math.max(1, Date.now() - st.t0);
      st.active = false;
      st.locked = false;
      st.pointerId = null;
      st.source = null;
      if (wasLocked) {
        const boxW = trackRef.current?.parentElement?.clientWidth || 360;
        const threshold = Math.max(40, boxW * 0.16);
        const fastFlick = Math.abs(dx) >= 20 && velocity >= 0.28;
        const snapMs = Math.round(Math.max(200, Math.min(320, 320 - Math.min(2.0, velocity) * 65)));
        if ((dx < -threshold || (dx < 0 && fastFlick)) && safeIdx < total - 1) {
          snapTrack(safeIdx + 1, true, snapMs);
          onChangeSlide(safeIdx + 1);
        } else if ((dx > threshold || (dx > 0 && fastFlick)) && safeIdx > 0) {
          snapTrack(safeIdx - 1, true, snapMs);
          onChangeSlide(safeIdx - 1);
        } else {
          snapTrack(safeIdx, true, snapMs);
        }
        window.setTimeout(() => {
          swipeRef.current.swiped = false;
        }, 70);
      } else {
        swipeRef.current.swiped = false;
      }
    };

    return (
      <div
        data-no-chapter-swipe={total > 1 ? 'strict' : undefined}
        style={total > 1 ? { touchAction: 'pan-y' } : undefined}
        onTouchStart={(e) => {
          if (e.touches.length === 1) startSwipe(e.touches[0].clientX, e.touches[0].clientY, null, 'touch');
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 1) {
            moveSwipe(e.touches[0].clientX, e.touches[0].clientY, null, 'touch', () => e.stopPropagation());
          }
        }}
        onTouchEnd={() => endSwipe(null, 'touch')}
        onTouchCancel={() => {
          swipeRef.current.active = false;
          swipeRef.current.locked = false;
          swipeRef.current.swiped = false;
          snapTrack(safeIdx, true);
        }}
        onPointerDown={(e) => {
          if (e.pointerType === 'touch' || e.button !== 0) return;
          startSwipe(e.clientX, e.clientY, e.pointerId, 'pointer');
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'touch') return;
          moveSwipe(e.clientX, e.clientY, e.pointerId, 'pointer', () => e.stopPropagation());
        }}
        onPointerUp={(e) => {
          if (e.pointerType === 'touch') return;
          endSwipe(e.pointerId, 'pointer');
        }}
        onPointerCancel={() => {
          swipeRef.current.active = false;
          swipeRef.current.locked = false;
          swipeRef.current.swiped = false;
          snapTrack(safeIdx, true);
        }}
        onClick={() => {
          if (swipeRef.current.swiped) {
            swipeRef.current.swiped = false;
            return;
          }
          onOpenFullscreen?.(safeIdx);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onDoubleTapSave();
        }}
        className={`relative w-full aspect-[4/5] bg-[#F4F4F5] overflow-hidden select-none cursor-zoom-in ${
          edgeToEdge ? 'border-y border-[#EFEFEF]' : 'rounded-2xl border border-[#E4E4E7]'
        }`}
      >
        <div
          ref={trackRef}
          style={{
            width: `${total * 100}%`,
            transform: `translate3d(${-safeIdx * (100 / total)}%, 0, 0)`,
            transition: 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)',
            willChange: total > 1 ? 'transform' : undefined,
          }}
          className="flex h-full"
        >
          {photos.map((photoSrc, i) => (
            <div key={`${photoSrc}-${i}`} style={{ width: `${100 / total}%` }} className="relative h-full shrink-0">
              <Image
                src={photoSrc}
                alt={post.caption.slice(0, 24) || 'キャンパス投稿'}
                fill
                sizes="(min-width: 640px) 430px, 100vw"
                className={`object-cover transition-[filter,transform,opacity] pointer-events-none ${filterCls}`}
              />
            </div>
          ))}
        </div>
        {photos.length > 1 && (
          <>
            <span className="absolute top-3 right-3 px-2.5 py-0.5 rounded-full bg-[#111111]/75 text-[#FFFFFF] font-num text-[11px] font-bold">
              {safeIdx + 1} / {photos.length}
            </span>
            {safeIdx > 0 && (
              <button
                type="button"
                aria-label="前の写真"
                onTouchStart={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeSlide(safeIdx - 1);
                }}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-[#FFFFFF]/90 text-[#111111] flex items-center justify-center shadow"
              >
                <AppIcon name="chevronLeft" className="w-4 h-4" />
              </button>
            )}
            {safeIdx < photos.length - 1 && (
              <button
                type="button"
                aria-label="次の写真"
                onTouchStart={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeSlide(safeIdx + 1);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-[#FFFFFF]/90 text-[#111111] flex items-center justify-center shadow"
              >
                <AppIcon name="chevronRight" className="w-4 h-4" />
              </button>
            )}
            <div className="absolute bottom-3 inset-x-0 flex justify-center gap-1.5">
              {photos.map((_, idx) => (
                <span
                  key={idx}
                  className={`h-1.5 rounded-full transition-[width,background-color] ${
                    idx === safeIdx ? 'w-3 bg-[#FFFFFF]' : 'w-1.5 bg-[#FFFFFF]/55'
                  }`}
                />
              ))}
            </div>
          </>
        )}
      </div>
    );
  }

  return null;
}

interface KomaProfileTarget {
  userId: string;
  name: string;
  faculty: string;
  year: string;
  doodleIdx: number;
  avatarUrl?: string | null;
  photos?: KomaPhotoItem[];
  gender?: string;
  showFaculty?: boolean;
  showGrade?: boolean;
  age?: string;
  birthplace?: string;
  bio: string;
  lifeStyle?: string;
  purposeBadge?: string;
  tags: string[];
  focusAreas?: string[];
  voiceIntroUrl?: string | null;
  voiceIntroDurationSec?: number;
  isMe: boolean;
}

export function CampusInstagramFeed({
  searchOpen, profileSearchOpen, savedSignal, renderMyChrome, onSwipeToTalk,
  isActive = true,
  uni,
  userId,
  isGuest = false,
  isMasterUser = false,
  myName,
  myFaculty,
  myYear,
  myDoodleIdx = 0,
  myAvatarUrl = null,
  myPhotos = [],
  myGender = '',
  myShowFaculty = true,
  myShowGrade = true,
  myAge = '',
  myBirthplace = '',
  myLifeStyle = '',
  myPurposeBadge,
  myFocusAreas = [],
  myVoiceIntro = null,
  komaProfiles = [],
  externalOpenMyProfileSignal = 0,
  externalOpenComposerSignal = 0,
  externalCloseModalsSignal = 0,
  externalShareGroup = null,
  externalOpenFeedPostId = null,
  onConsumedExternalProfile,
  onConsumedExternalComposer,
  onConsumedExternalShareGroup,
  onConsumedExternalFeedPost,
  onRegisterRefresh,
  onOpenProfileSettings,
  onOpenLinkedGroup,
  onStartPurposeChat,
  onToast,
}: CampusInstagramFeedProps) {
  const feedNowMs = useChatClockTick();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId);
  const isRemoteFeed = Boolean(isSupabaseConfigured && supabase && isUuid);
  const allowLocalDemoFeed = isDemoFeedEnabled();
  const preserveQaDemoFeed = allowLocalDemoFeed && !isGuest;
  const [posts, setPosts] = useState<CampusFeedPost[]>(() =>
    preserveQaDemoFeed ? loadCampusFeedPosts(uni, true) : isRemoteFeed ? [] : loadCampusFeedPosts(uni, false)
  );
  const [feedLoaded, setFeedLoaded] = useState<boolean>(() => !isRemoteFeed || preserveQaDemoFeed);
  const showFeedSkeleton = useDelayedLoading(Boolean(isRemoteFeed && !feedLoaded));
  const [feedError, setFeedError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const publishingRef = useRef(false);
  const [requests, setRequests] = useState<CampusIcebreakerRequest[]>(() => loadIcebreakerRequests(userId));
  const onRegisterRefreshRef = useRef(onRegisterRefresh);
  onRegisterRefreshRef.current = onRegisterRefresh;

  const replyMapKey = `komanavi_feed_reply_links_v1_${userId}`;
  const loadReplyMap = (): Record<string, { parentCommentId: string; replyToAuthorName: string }> => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = window.localStorage.getItem(replyMapKey);
      return raw ? (JSON.parse(raw) as Record<string, { parentCommentId: string; replyToAuthorName: string }>) : {};
    } catch {
      return {};
    }
  };
  const saveReplyLink = (commentId: string, parentCommentId: string, replyToAuthorName: string) => {
    if (typeof window === 'undefined') return;
    try {
      const cur = loadReplyMap();
      cur[commentId] = { parentCommentId, replyToAuthorName };
      window.localStorage.setItem(replyMapKey, JSON.stringify(cur));
    } catch {
      // ignore storage quota errors
    }
  };

  const hydrateCommentsWithReplies = (comments: CampusFeedPost['comments']): CampusFeedPost['comments'] => {
    const map = loadReplyMap();
    return comments.map((c) => {
      if (c.parentCommentId) return c;
      const saved = map[c.id];
      return saved ? { ...c, ...saved } : c;
    });
  };

  const loadFeedPosts = async (signal?: AbortSignal) => {
    if (!isRemoteFeed) {
      setPosts(loadCampusFeedPosts(uni, preserveQaDemoFeed));
      setFeedError(null);
      setFeedLoaded(true);
      return;
    }
    try {
      const remote = await fetchLiveCampusFeedPosts(uni, 60, signal);
      if (signal?.aborted) return;
      const prefs = loadPersonalFeedPrefs(userId);
      const merged = applyPersonalFeedPrefs(remote, prefs).map((p) => ({
        ...p,
        comments: hydrateCommentsWithReplies(p.comments),
      }));
      if (preserveQaDemoFeed) {
        const localDemo = loadCampusFeedPosts(uni, true);
        setPosts(mergeQaDemoById(merged, localDemo));
      } else {
        setPosts(merged);
      }
      setFeedError(null);
    } catch (error) {
      if (!signal?.aborted) {
        if (preserveQaDemoFeed) {
          setPosts((prev) => (prev.length > 0 ? prev : loadCampusFeedPosts(uni, true)));
        }
        setFeedError(campusFeedError(error));
      }
    } finally {
      if (!signal?.aborted) {
        setFeedLoaded(true);
      }
    }
  };

  useEffect(() => {
    if (!preserveQaDemoFeed || typeof window === 'undefined') return;
    const onFeedPulse = (ev: Event) => {
      const detail = (ev as CustomEvent<{ type?: 'new_post' | 'new_comment'; templateIdx?: number }>).detail;
      const idx = typeof detail?.templateIdx === 'number' ? detail.templateIdx : 0;
      const tpl = QA_PULSE_FEED_TEMPLATES[idx % QA_PULSE_FEED_TEMPLATES.length];
      if (!tpl) return;
      if (detail?.type === 'new_post') {
        setPosts((prev) => {
          if (prev.slice(0, 6).some((p) => p.caption === tpl.caption)) return prev;
          const nextPost: CampusFeedPost = {
            id: `feed_qa_${Date.now()}`,
            universityName: uni,
            authorId: tpl.author.id,
            authorName: tpl.author.name,
            authorFaculty: tpl.author.faculty,
            authorYear: tpl.author.grade,
            authorDoodleIdx: tpl.author.doodleIdx,
            authorBio: `${tpl.author.campusSpot}によくいます`,
            authorLifeStyle: '空きコマカフェ・もくもく派',
            authorTemp: 37.2,
            category: tpl.category,
            caption: tpl.caption,
            photoScene: tpl.photoScene,
            spotLabel: tpl.spotLabel,
            tags: tpl.tags,
            createdAt: 'たった今',
            createdAtIso: new Date().toISOString(),
            comments: [],
          };
          const updated = [nextPost, ...prev];
          saveCampusFeedPosts(uni, updated);
          return updated;
        });
      } else {
        setPosts((prev) => {
          if (prev.length === 0) return prev;
          const pickIdx = Math.floor(Math.random() * Math.min(prev.length, 6));
          const target = prev[pickIdx];
          if (!target) return prev;
          const sim = generateQaFeedComment(
            target.caption,
            target.authorId === userId,
            target.authorName,
            target.comments
          );
          const updated = prev.map((p, i) =>
            i === pickIdx
              ? {
                  ...p,
                  comments: [
                    ...p.comments,
                    {
                      id: `fc_qa_pulse_${Date.now()}`,
                      authorName: sim.authorName,
                      authorMeta: sim.authorMeta,
                      text: sim.text,
                      time: 'たった今',
                      createdAtIso: new Date().toISOString(),
                    },
                  ],
                }
              : p
          );
          saveCampusFeedPosts(uni, updated);
          return updated;
        });
      }
    };
    window.addEventListener('komanavi-qa-feed-pulse', onFeedPulse as EventListener);
    return () => window.removeEventListener('komanavi-qa-feed-pulse', onFeedPulse as EventListener);
  }, [preserveQaDemoFeed, uni, userId]);

  const manualRefreshRef = useRef<() => Promise<void>>(async () => {});
  manualRefreshRef.current = async () => {
    setRequests(loadIcebreakerRequests(userId));
    await loadFeedPosts();
  };
  useEffect(() => {
    onRegisterRefreshRef.current?.(() => manualRefreshRef.current());
    return () => {
      onRegisterRefreshRef.current?.(null);
    };
  }, []);

  const [catFilter, setCatFilter] = useState<'すべて' | '保存済み' | CampusFeedCategory>('すべて');
  const feedRef = useRef<HTMLDivElement>(null);
  const [toolsHidden, setToolsHidden] = useState(false);
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  useEffect(() => {
    const scroller = feedRef.current?.closest('[data-campus-feed-scroll]');
    if (!scroller) return;
    let anchor = scroller.scrollTop;
    let hidden = false;
    const updateHidden = (next: boolean) => {
      if (next === hidden) return;
      hidden = next;
      setToolsHidden(next);
    };
    let scrollFrame: number | null = null;
    const updateFromScroll = () => {
      scrollFrame = null;
      if (!isActiveRef.current) return;
      const position = scroller.scrollTop;
      if (position <= 8) {
        updateHidden(false);
        anchor = position;
      } else if (Math.abs(position - anchor) >= 20) {
        updateHidden(position > anchor);
        anchor = position;
      }
    };
    const onScroll = () => {
      if (scrollFrame === null) scrollFrame = requestAnimationFrame(updateFromScroll);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      if (scrollFrame !== null) cancelAnimationFrame(scrollFrame);
    };
  }, []);
  const [searchQuery, setSearchQuery] = useState('');
  useEffect(() => { if (!searchOpen) setSearchQuery(''); }, [searchOpen]);
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);
  const [activeSpotFilter, setActiveSpotFilter] = useState<string | null>(null);
  const [slideIndices, setSlideIndices] = useState<Record<string, number>>({});
  const [postMenuId, setPostMenuId] = useState<string | null>(null);
  const chipDrag = useHorizontalDragScroll();
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);

  // Composer Modal (Backdrop close + top-right X button only; zero top-left Cancel / top-right Share)
  const [composerOpen, setComposerOpen] = useState(false);
  const [newCategory, setNewCategory] = useState<CampusFeedCategory>('日常・スナップ');
  const [newCaption, setNewCaption] = useState('');
  const [newSpot, setNewSpot] = useState('');
  const [newTagsText, setNewTagsText] = useState('');
  const [sharedGroupDraft, setSharedGroupDraft] = useState<{ id: string; title: string; category: string } | null>(null);
  const [newPhotos, setNewPhotos] = useState<string[]>([]);
  const [photosUploading, setPhotosUploading] = useState(false);
  const [newFilter, setNewFilter] = useState<PhotoFilterPreset>('none');
  const [composerError, setComposerError] = useState<string | null>(null);

  // Dedicated Instagram Post Detail View + Fullscreen Image Lightbox
  const [detailPostId, setDetailPostId] = useState<string | null>(null);
  const [fullscreenMedia, setFullscreenMedia] = useState<{ post: CampusFeedPost; index: number } | null>(null);

  // Instagram-Style Comment Modal Sheet & Nested Replies
  const [commentSheetPostId, setCommentSheetPostId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [replyTargetComment, setReplyTargetComment] = useState<{
    postId: string;
    commentId: string;
    parentId: string;
    authorName: string;
  } | null>(null);
  const commentSheet = useExpandableSheet({ onClose: () => setCommentSheetPostId(null) });
  const composerSheet = useExpandableSheet({ onClose: () => setComposerOpen(false) });
  const iceSheet = useExpandableSheet({ onClose: () => setIcebreakerTarget(null) });

  // KomaTomo Editorial Profile Sheet
  const [profileTarget, setProfileTarget] = useState<KomaProfileTarget | null>(null);
  const [profileAvatarPhotoIdx, setProfileAvatarPhotoIdx] = useState(0);
  const [profileVoicePlaying, setProfileVoicePlaying] = useState(false);
  const profileAudioRef = useRef<HTMLAudioElement | null>(null);
  const stopProfileVoice = () => {
    if (profileAudioRef.current) {
      profileAudioRef.current.pause();
      profileAudioRef.current = null;
    }
    setProfileVoicePlaying(false);
  };
  useEffect(() => () => stopProfileVoice(), []);
  const toggleProfileVoice = (url?: string | null) => {
    if (!url) return;
    if (profileVoicePlaying && profileAudioRef.current) {
      stopProfileVoice();
      return;
    }
    stopProfileVoice();
    const audio = new Audio(url);
    profileAudioRef.current = audio;
    audio.onended = () => {
      profileAudioRef.current = null;
      setProfileVoicePlaying(false);
    };
    audio.onerror = () => {
      profileAudioRef.current = null;
      setProfileVoicePlaying(false);
    };
    setProfileVoicePlaying(true);
    void audio.play().catch(() => {
      stopProfileVoice();
    });
  };
  const resolvedProfileTarget = useMemo<KomaProfileTarget | null>(() => {
    if (!profileTarget) return null;
    if (!profileTarget.isMe) return profileTarget;
    return {
      ...profileTarget,
      name: myName.trim() || 'あなた',
      faculty: myFaculty || '在学生',
      year: myYear || '',
      doodleIdx: myDoodleIdx,
      avatarUrl: myPhotos[0]?.customUrl ?? myAvatarUrl,
      photos: myPhotos,
      gender: myGender,
      showFaculty: myShowFaculty,
      showGrade: myShowGrade,
      age: myAge,
      birthplace: myBirthplace,
      bio: '',
      lifeStyle: myLifeStyle,
      purposeBadge: myPurposeBadge,
      tags: myFocusAreas.slice(0, 3),
      focusAreas: myFocusAreas,
      voiceIntroUrl: myVoiceIntro?.url ?? null,
      voiceIntroDurationSec: myVoiceIntro?.duration,
    };
  }, [
    profileTarget,
    myName,
    myFaculty,
    myYear,
    myDoodleIdx,
    myAvatarUrl,
    myPhotos,
    myGender,
    myShowFaculty,
    myShowGrade,
    myAge,
    myBirthplace,
    myLifeStyle,
    myPurposeBadge,
    myFocusAreas,
    myVoiceIntro,
  ]);
  const [profileAvatarPreviewOpen, setProfileAvatarPreviewOpen] = useState(false);
  useEffect(() => {
    if (!savedSignal) return;
    setProfileTarget(null);
    setCatFilter('保存済み');
    setActiveTagFilter(null);
    setActiveSpotFilter(null);
  }, [savedSignal]);

  const myPageSwipe = useCommunitySwipe({
    disabled: !profileTarget?.isMe,
    right: () => {
      setProfileTarget(null);
      onSwipeToTalk();
    },
  });

  const [profileQuery, setProfileQuery] = useState('');
  useEffect(() => {
    if (!profileSearchOpen || !profileTarget) setProfileQuery('');
  }, [profileSearchOpen, profileTarget]);

  const [profileTab, setProfileTab] = useState<'grid' | 'saved'>('grid');

  // 1-Shot Purpose-Tagged Talk Request Modal — STRICTLY starts empty ('')!
  const [icebreakerTarget, setIcebreakerTarget] = useState<{ authorId: string; authorName: string } | null>(null);
  const [icePurpose, setIcePurpose] = useState<IcebreakerPurposeTag | ''>('');
  const [iceMessage, setIceMessage] = useState('');
  const [iceError, setIceError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    if (isRemoteFeed) {
      setFeedLoaded(false);
    }
    void loadFeedPosts(controller.signal);
    if (!isRemoteFeed || !supabase) {
      return () => controller.abort();
    }
    const client = supabase;
    const channel = client
      .channel(`komanavi-campus-feed-${uni}-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'campus_feed_posts' }, () => {
        if (!controller.signal.aborted) {
          void loadFeedPosts(controller.signal);
        }
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'campus_feed_comments' }, () => {
        if (!controller.signal.aborted) {
          void loadFeedPosts(controller.signal);
        }
      })
      .subscribe();
    return () => {
      controller.abort();
      void client.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uni, userId, isRemoteFeed]);

  useEffect(() => {
    const localReqs = loadIcebreakerRequests(userId);
    setRequests(localReqs);
    if (!isRemoteFeed) return;
    let cancelled = false;
    void fetchLiveIcebreakerRequests(userId).then((remoteReqs) => {
      if (cancelled || remoteReqs.length === 0) return;
      const merged = [
        ...remoteReqs,
        ...localReqs.filter((l) => !remoteReqs.some((r) => r.targetAuthorId === l.targetAuthorId)),
      ];
      setRequests(merged);
      saveIcebreakerRequests(userId, merged);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, isRemoteFeed]);

  const buildPeerProfileTarget = (
    peerId: string,
    peerName: string,
    faculty: string,
    year: string,
    doodleIdx: number,
    avatarUrl?: string | null,
    lifeStyle?: string,
    tags: string[] = []
  ): KomaProfileTarget => {
    const matched = komaProfiles.find(
      (kp) => kp.id === peerId || kp.name.trim() === peerName.trim()
    );
    const peerPhotos = matched?.photos ?? [];
    const primaryPhoto = peerPhotos[0]?.customUrl ?? avatarUrl ?? null;
    const focusAreas = (matched?.specs.holiday ?? '')
      .split(/\s*\|\|\s*/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2 && s !== '非公開' && s !== '土日休み');
    return {
      userId: peerId,
      name: peerName,
      faculty: faculty || matched?.faculty || '在学生',
      year: year || (matched?.yearNum ? `${matched.yearNum}年` : ''),
      doodleIdx: matched?.doodleIdx ?? doodleIdx,
      avatarUrl: primaryPhoto,
      photos: peerPhotos,
      gender: matched?.gender,
      showFaculty: matched?.showFaculty ?? true,
      showGrade: matched?.showGrade ?? true,
      age: matched?.specs.age,
      birthplace: matched?.specs.birthplace,
      bio: '',
      lifeStyle: matched?.specs.meetPref || lifeStyle,
      purposeBadge: matched?.purposeBadge,
      tags,
      focusAreas,
      voiceIntroUrl: matched?.voiceIntroUrl ?? null,
      voiceIntroDurationSec: matched?.voiceIntroDurationSec,
      isMe: false,
    };
  };

  const openMyProfile = () => {
    setProfileTab('grid');
    setProfileAvatarPhotoIdx(0);
    setProfileTarget({
      userId,
      name: myName.trim() || 'あなた',
      faculty: myFaculty || '在学生',
      year: myYear || '',
      doodleIdx: myDoodleIdx,
      avatarUrl: myPhotos[0]?.customUrl ?? myAvatarUrl,
      photos: myPhotos,
      gender: myGender,
      showFaculty: myShowFaculty,
      showGrade: myShowGrade,
      age: myAge,
      birthplace: myBirthplace,
      bio: '',
      lifeStyle: myLifeStyle,
      purposeBadge: myPurposeBadge,
      tags: myFocusAreas.slice(0, 3),
      focusAreas: myFocusAreas,
      voiceIntroUrl: myVoiceIntro?.url ?? null,
      voiceIntroDurationSec: myVoiceIntro?.duration,
      isMe: true,
    });
  };

  React.useLayoutEffect(() => {
    if (externalOpenMyProfileSignal > 0) {
      openMyProfile();
      onConsumedExternalProfile?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalOpenMyProfileSignal]);

  useEffect(() => {
    if (externalOpenComposerSignal > 0) {
      setComposerError(null);
      setSharedGroupDraft(null);
      setComposerOpen(true);
      onConsumedExternalComposer?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalOpenComposerSignal]);

  useEffect(() => {
    if (externalShareGroup) {
      setComposerError(null);
      setSharedGroupDraft(externalShareGroup);
      setComposerOpen(true);
      onConsumedExternalShareGroup?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalShareGroup]);

  useEffect(() => {
    if (!externalOpenFeedPostId) return;
    if (posts.some((p) => p.id === externalOpenFeedPostId)) {
      setDetailPostId(externalOpenFeedPostId);
      onConsumedExternalFeedPost?.();
      return;
    }
    if (isRemoteFeed && supabase) {
      let active = true;
      void fetchLiveCampusFeedPosts(uni)
        .then((fresh) => {
          if (!active) return;
          if (fresh.length > 0) setPosts(fresh);
          if (fresh.some((p) => p.id === externalOpenFeedPostId)) {
            setDetailPostId(externalOpenFeedPostId);
          }
          onConsumedExternalFeedPost?.();
        })
        .catch(() => {
          if (active) onConsumedExternalFeedPost?.();
        });
      return () => {
        active = false;
      };
    }
    onConsumedExternalFeedPost?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalOpenFeedPostId, posts.length, isRemoteFeed, uni, userId]);

  useEffect(() => {
    if (externalCloseModalsSignal > 0) {
      setComposerOpen(false);
      setDetailPostId(null);
      setFullscreenMedia(null);
      setCommentSheetPostId(null);
      setProfileTarget(null);
      setProfileAvatarPreviewOpen(false);
      setIcebreakerTarget(null);
      setPendingConfirm(null);
    }
  }, [externalCloseModalsSignal]);

  useEffect(() => {
    if (!profileTarget) {
      setProfileAvatarPreviewOpen(false);
      stopProfileVoice();
    }
  }, [profileTarget]);

  useOverlayLock(composerOpen, () => setComposerOpen(false));
  useOverlayLock(Boolean(detailPostId), () => setDetailPostId(null));
  useOverlayLock(Boolean(fullscreenMedia), () => setFullscreenMedia(null));
  useOverlayLock(Boolean(commentSheetPostId), () => setCommentSheetPostId(null));
  useOverlayLock(Boolean(profileTarget), () => setProfileTarget(null));
  useOverlayLock(Boolean(icebreakerTarget), () => setIcebreakerTarget(null));

  const detailPost = useMemo(
    () => (detailPostId ? posts.find((p) => p.id === detailPostId) ?? null : null),
    [posts, detailPostId]
  );

  const commentSheetPost = useMemo(
    () => (commentSheetPostId ? posts.find((p) => p.id === commentSheetPostId) ?? null : null),
    [posts, commentSheetPostId]
  );

  const todayKey = getTodayKey();
  const sentTodayCount = requests.filter((r) => r.createdDateKey === todayKey).length;

  const openTalkRequestModal = (authorId: string, authorName: string) => {
    setIcePurpose('');
    setIceMessage('');
    setIceError(null);
    setIcebreakerTarget({ authorId, authorName });
  };

  const openPeerProfile = (post: CampusFeedPost) => {
    if (post.authorId === userId) {
      openMyProfile();
      return;
    }
    setProfileTab('grid');
    setProfileAvatarPhotoIdx(0);
    setProfileTarget(
      buildPeerProfileTarget(
        post.authorId,
        post.authorName,
        post.authorFaculty,
        post.authorYear,
        post.authorDoodleIdx ?? 0,
        post.authorAvatarUrl ?? null,
        post.authorLifeStyle,
        post.tags
      )
    );
  };

  const directoryPeople = useMemo<KomaProfileTarget[]>(() => {
    const map = new Map<string, KomaProfileTarget>();
    map.set(userId, {
      userId,
      name: myName.trim() || 'あなた',
      faculty: myFaculty || '在学生',
      year: myYear || '',
      doodleIdx: myDoodleIdx,
      avatarUrl: myPhotos[0]?.customUrl ?? myAvatarUrl,
      photos: myPhotos,
      gender: myGender,
      showFaculty: myShowFaculty,
      showGrade: myShowGrade,
      age: myAge,
      birthplace: myBirthplace,
      bio: '',
      lifeStyle: myLifeStyle,
      purposeBadge: myPurposeBadge,
      tags: myFocusAreas.slice(0, 3),
      focusAreas: myFocusAreas,
      voiceIntroUrl: myVoiceIntro?.url ?? null,
      voiceIntroDurationSec: myVoiceIntro?.duration,
      isMe: true,
    });
    for (const p of posts) {
      if (!map.has(p.authorId)) {
        map.set(
          p.authorId,
          buildPeerProfileTarget(
            p.authorId,
            p.authorName,
            p.authorFaculty,
            p.authorYear,
            p.authorDoodleIdx ?? 0,
            p.authorAvatarUrl ?? null,
            p.authorLifeStyle,
            p.tags
          )
        );
      }
    }
    return Array.from(map.values());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    posts,
    userId,
    myName,
    myFaculty,
    myYear,
    myDoodleIdx,
    myAvatarUrl,
    myPhotos,
    myGender,
    myShowFaculty,
    myShowGrade,
    myAge,
    myBirthplace,
    myLifeStyle,
    myPurposeBadge,
    myFocusAreas,
    myVoiceIntro,
    komaProfiles,
  ]);

  const matchedPeople = useMemo(() => {
    const raw = searchQuery.trim().toLowerCase();
    if (!raw) return [];
    return directoryPeople.filter(
      (person) =>
        person.name.toLowerCase().includes(raw) ||
        person.faculty.toLowerCase().includes(raw) ||
        person.bio.toLowerCase().includes(raw)
    );
  }, [directoryPeople, searchQuery]);

  const visiblePosts = useMemo(() => {
    let base = posts.filter((p) => !p.hiddenByMe && (p.reportCount ?? 0) < 3);
    if (catFilter === '保存済み') {
      base = base.filter((p) => p.bookmarked);
    } else if (catFilter !== 'すべて') {
      base = base.filter((p) => p.category === catFilter);
    }
    if (activeTagFilter) {
      base = base.filter((p) => p.tags.includes(activeTagFilter));
    }
    if (activeSpotFilter) {
      base = base.filter((p) => p.spotLabel === activeSpotFilter);
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      base = base.filter((p) => matchesPostSearch(p, q));
    }
    return base;
  }, [posts, catFilter, activeTagFilter, activeSpotFilter, searchQuery]);

  const {
    visibleItems: progressivePosts,
    hasMore: hasMoreFeedPosts,
    sentinelRef: feedSentinelRef,
  } = useProgressiveList(visiblePosts, {
    initialCount: 20,
    step: 20,
    direction: 'forward',
    resetKey: `${catFilter}::${activeTagFilter ?? ''}::${activeSpotFilter ?? ''}::${searchQuery}`,
  });
  const {
    listWrapperRef: feedWrapperRef,
    virtualItems: renderedPosts,
    startIndex: feedStartIdx,
    topSpacerPx: feedTopSpacerPx,
    bottomSpacerPx: feedBottomSpacerPx,
    measureRowRef: measureFeedRowRef,
  } = useVirtualListWindow(progressivePosts, {
    estimatedHeight: 260,
    minItemsToVirtualize: 30,
    resetKey: `${catFilter}::${activeTagFilter ?? ''}::${activeSpotFilter ?? ''}::${searchQuery}`,
  });

  const persistPosts = (next: CampusFeedPost[]) => {
    setPosts(next);
    if (!isRemoteFeed) {
      saveCampusFeedPosts(uni, next);
    }
  };

  const toggleBookmark = (postId: string, silent = false) => {
    void hapticLight();
    let nextSavedState = false;
    const next = posts.map((p) => {
      if (p.id !== postId) return p;
      nextSavedState = !p.bookmarked;
      if (!silent) {
        onToast?.(nextSavedState ? 'コレクションに保存しました' : '保存を解除しました');
      }
      return { ...p, bookmarked: nextSavedState };
    });
    persistPosts(next);
    if (isRemoteFeed) {
      const prefs = loadPersonalFeedPrefs(userId);
      const bookmarkedIds = nextSavedState
        ? Array.from(new Set([...prefs.bookmarkedIds, postId]))
        : prefs.bookmarkedIds.filter((id) => id !== postId);
      savePersonalFeedPrefs(userId, { ...prefs, bookmarkedIds });
    }
  };

  const handleHidePost = (postId: string) => {
    persistPosts(posts.map((p) => (p.id === postId ? { ...p, hiddenByMe: true } : p)));
    if (isRemoteFeed) {
      const prefs = loadPersonalFeedPrefs(userId);
      savePersonalFeedPrefs(userId, {
        ...prefs,
        hiddenIds: Array.from(new Set([...prefs.hiddenIds, postId])),
      });
    }
    setPostMenuId(null);
    onToast?.('この投稿を非表示にしました');
  };

  const handleReportPost = (postId: string) => {
    persistPosts(
      posts.map((p) =>
        p.id === postId ? { ...p, hiddenByMe: true, reportCount: (p.reportCount ?? 0) + 1 } : p
      )
    );
    if (isRemoteFeed) {
      const prefs = loadPersonalFeedPrefs(userId);
      savePersonalFeedPrefs(userId, {
        ...prefs,
        hiddenIds: Array.from(new Set([...prefs.hiddenIds, postId])),
      });
      if (isUuid && /^[0-9a-f-]{36}$/i.test(postId)) {
        void reportLiveCampusFeedPost(postId).catch(() => {});
      }
    }
    setPostMenuId(null);
    onToast?.('通報を受け付けました（累計3件で自動非表示となります）');
  };

  const handleDeletePost = async (postId: string) => {
    setPostMenuId(null);
    if (isRemoteFeed && /^[0-9a-f-]{36}$/i.test(postId)) {
      try {
        await deleteLiveCampusFeedPost(postId);
      } catch (error) {
        onToast?.(campusFeedError(error));
        return;
      }
    }
    persistPosts(posts.filter((p) => p.id !== postId));
    if (detailPostId === postId) setDetailPostId(null);
    onToast?.('投稿を削除しました');
  };

  const handleComposerPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, Math.max(0, 4 - newPhotos.length));
    e.target.value = '';
    if (files.length === 0) return;
    setPhotosUploading(true);
    setComposerError(null);
    const loaded: string[] = [];
    let firstError: string | null = null;
    try {
      for (const file of files) {
        const res = await uploadGroupCoverImage(file, userId, isRemoteFeed);
        if (res.ok) {
          loaded.push(res.url);
        } else if (!firstError) {
          firstError = res.error;
        }
      }
      if (loaded.length > 0) {
        setNewPhotos((prev) => [...prev, ...loaded].slice(0, 4));
      }
      if (firstError) {
        setComposerError(firstError);
      }
    } finally {
      setPhotosUploading(false);
    }
  };

  const handlePublishPost = async () => {
    if (publishingRef.current) return;
    const parsedTags = newTagsText
      .split(/[,、\s#]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2)
      .slice(0, 6);

    const check = validateCampusFeedPostDraft({
      caption: newCaption,
      hasPhoto: newPhotos.length > 0,
      category: newCategory,
      tags: parsedTags,
    });
    if (!check.ok) {
      setComposerError(check.error);
      return;
    }

    const linkedRoom = sharedGroupDraft;

    const resolvedScene: CampusFeedPost['photoScene'] =
      newCategory === '勉強・ゼミ'
        ? 'library_desk'
        : newCategory === '就活・資格'
          ? 'studio_camera'
          : newCategory === 'サークル・趣味'
            ? 'circle_stage'
            : newCategory === '日常・スナップ'
              ? 'sunset_walk'
              : 'campus_coffee';

    const resolvedTags = parsedTags.length > 0 ? parsedTags : [newCategory];

    if (isRemoteFeed) {
      publishingRef.current = true;
      setPublishing(true);
      setComposerError(null);
      try {
        const created = await createLiveCampusFeedPost(uni, {
          category: newCategory,
          caption: newCaption.trim(),
          photoUrls: newPhotos,
          filterPreset: newFilter,
          photoScene: resolvedScene,
          spotLabel: newSpot.trim() || undefined,
          linkedGroupId: linkedRoom?.id,
          tags: resolvedTags,
        });
        setPosts((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
        setComposerOpen(false);
        setNewCaption('');
        setNewSpot('');
        setNewTagsText('');
        setSharedGroupDraft(null);
        setNewPhotos([]);
        setNewFilter('none');
        onToast?.('キャンパスフィードに投稿しました');
      } catch (error) {
        setComposerError(campusFeedError(error));
      } finally {
        publishingRef.current = false;
        setPublishing(false);
      }
      return;
    }

    const created: CampusFeedPost = {
      id: `feed_${Date.now()}`,
      universityName: uni,
      authorId: userId,
      authorName: myName.trim() || 'あなた',
      authorFaculty: myFaculty || '在学生',
      authorYear: myYear || '',
      authorDoodleIdx: myDoodleIdx,
      authorAvatarUrl: myAvatarUrl ?? undefined,
      authorBio: '',
      authorLifeStyle: myLifeStyle,
      authorTemp: 36.8,
      category: newCategory,
      caption: newCaption.trim(),
      photoUrl: newPhotos[0],
      photoUrls: newPhotos.length > 0 ? newPhotos : undefined,
      filterPreset: newFilter,
      photoScene: resolvedScene,
      spotLabel: newSpot.trim() || undefined,
      linkedGroupId: linkedRoom?.id,
      linkedGroupTitle: linkedRoom?.title,
      tags: resolvedTags,
      createdAt: 'たった今',
      createdAtIso: new Date().toISOString(),
      comments: [],
    };

    persistPosts([created, ...posts]);
    setComposerOpen(false);
    setNewCaption('');
    setNewSpot('');
    setNewTagsText('');
    setSharedGroupDraft(null);
    setNewPhotos([]);
    setNewFilter('none');
    setComposerError(null);
    onToast?.('キャンパスフィードに投稿しました');

    if (preserveQaDemoFeed) {
      window.setTimeout(() => {
        const sim = generateQaFeedComment(created.caption, true, created.authorName, created.comments);
        setPosts((prev) => {
          const updated = prev.map((p) =>
            p.id === created.id
              ? {
                  ...p,
                  comments: [
                    ...p.comments,
                    {
                      id: `fc_qa_${Date.now()}`,
                      authorName: sim.authorName,
                      authorMeta: sim.authorMeta,
                      text: sim.text,
                      time: 'たった今',
                      createdAtIso: new Date().toISOString(),
                    },
                  ],
                }
              : p
          );
          saveCampusFeedPosts(uni, updated);
          return updated;
        });
      }, computeBoardReplyDelayMs());
    }
  };

  const handleAddComment = async (postId: string) => {
    const text = commentDraft.trim();
    if (!text) return;
    const safety = checkCampusFeedSafety(text);
    if (!safety.ok) {
      onToast?.(safety.error);
      return;
    }
    void hapticLight();

    const activeReply =
      replyTargetComment && replyTargetComment.postId === postId ? replyTargetComment : null;

    if (isRemoteFeed && /^[0-9a-f-]{36}$/i.test(postId)) {
      setCommentDraft('');
      setReplyTargetComment(null);
      try {
        const comment = await addLiveCampusFeedComment(postId, text);
        if (activeReply) {
          saveReplyLink(comment.id, activeReply.parentId, activeReply.authorName);
        }
        const enrichedComment = activeReply
          ? {
              ...comment,
              parentCommentId: activeReply.parentId,
              replyToAuthorName: activeReply.authorName,
            }
          : comment;
        setPosts((prev) =>
          prev.map((p) =>
            p.id === postId
              ? {
                  ...p,
                  comments: p.comments.some((c) => c.id === enrichedComment.id)
                    ? p.comments
                    : [...p.comments, enrichedComment],
                }
              : p
          )
        );
      } catch (error) {
        setCommentDraft(text);
        if (activeReply) setReplyTargetComment(activeReply);
        onToast?.(campusFeedError(error));
      }
      return;
    }

    const targetPost = posts.find((p) => p.id === postId);
    const localCommentIso = new Date().toISOString();
    const next = posts.map((p) =>
      p.id === postId
        ? {
            ...p,
            comments: [
              ...p.comments,
              {
                id: `fc_${Date.now()}`,
                authorName: myName.trim() || 'あなた',
                authorMeta: `${myFaculty ? myFaculty.slice(0, 4) : '在学生'}${myYear ? myYear.slice(0, 2) : ''}`,
                text,
                time: 'たった今',
                createdAtIso: localCommentIso,
                ...(activeReply
                  ? {
                      parentCommentId: activeReply.parentId,
                      replyToAuthorName: activeReply.authorName,
                    }
                  : {}),
              },
            ],
          }
        : p
    );
    persistPosts(next);
    setCommentDraft('');
    setReplyTargetComment(null);

    if (preserveQaDemoFeed && targetPost && targetPost.authorId !== userId && !/^[0-9a-f-]{36}$/i.test(postId)) {
      window.setTimeout(() => {
        const sim = generateQaFeedComment(
          targetPost.caption,
          false,
          targetPost.authorName,
          targetPost.comments
        );
        setPosts((prev) => {
          const updated = prev.map((p) =>
            p.id === postId
              ? {
                  ...p,
                  comments: [
                    ...p.comments,
                    {
                      id: `fc_qa_${Date.now()}`,
                      authorName: sim.authorName,
                      authorMeta: sim.authorMeta,
                      text: sim.text,
                      time: 'たった今',
                      createdAtIso: new Date().toISOString(),
                    },
                  ],
                }
              : p
          );
          saveCampusFeedPosts(uni, updated);
          return updated;
        });
      }, computeBoardReplyDelayMs());
    }
  };

  const handleSendIcebreaker = () => {
    if (!icebreakerTarget) return;
    const check = validateIcebreakerRequest({
      targetAuthorId: icebreakerTarget.authorId,
      purpose: icePurpose,
      message: iceMessage,
      existingRequests: requests,
      todayDateKey: todayKey,
      isMaster: isMasterUser,
    });
    if (!check.ok) {
      setIceError(check.error);
      return;
    }

    const chosenPurpose = icePurpose as IcebreakerPurposeTag;
    const recipient = icebreakerTarget;
    const body = iceMessage.trim();
    setPendingConfirm({
      title: `${recipient.authorName}さんにトークリクエストを送りますか？`,
      message: `目的「${chosenPurpose}」として1通目のリクエストを送信します（承認まで追加送信不可）。`,
      confirmLabel: 'リクエストを送信する',
      onConfirm: () => {
        setPendingConfirm(null);
        const req: CampusIcebreakerRequest = {
          id: `ice_${Date.now()}`,
          targetAuthorId: recipient.authorId,
          targetAuthorName: recipient.authorName,
          purpose: chosenPurpose,
          message: body,
          status: 'pending',
          createdDateKey: todayKey,
          createdAt: new Date().toISOString(),
        };
        const nextReqs = [req, ...requests];
        setRequests(nextReqs);
        saveIcebreakerRequests(userId, nextReqs);
        if (isRemoteFeed && /^[0-9a-f-]{36}$/i.test(recipient.authorId)) {
          void sendLiveIcebreakerRequest({
            universityName: uni,
            senderId: userId,
            recipientId: recipient.authorId,
            purpose: chosenPurpose,
            message: body,
          });
        }
        onStartPurposeChat?.(recipient.authorId, recipient.authorName, chosenPurpose, body);
        onToast?.(`${recipient.authorName}さんへ「${chosenPurpose}」トークリクエストを送りました`);
        setIcebreakerTarget(null);
        setIcePurpose('');
        setIceMessage('');
        setIceError(null);
      },
    });
  };

  const profileGridPosts = useMemo(() => {
    if (!profileTarget) return [];
    const saved = profileTarget.isMe && profileTab === 'saved';
    const q = profileTarget.isMe && profileSearchOpen ? profileQuery.trim().toLowerCase() : '';
    return posts.filter((p) =>
      !p.hiddenByMe && (saved ? p.bookmarked : p.authorId === profileTarget.userId) &&
      (!q || matchesPostSearch(p, q))
    );
  }, [posts, profileTarget, profileTab, profileSearchOpen, profileQuery]);

  const renderFeedTimelinePost = (
    post: CampusFeedPost,
    absIdx: number,
    rowRef?: React.RefCallback<HTMLElement> | null,
    isIsland = false
  ) => {
    const isMine = post.authorId === userId;
    const matchedAuthorProfile = !isMine
      ? komaProfiles.find(
          (kp) => kp.id === post.authorId || kp.name.trim() === post.authorName.trim()
        )
      : undefined;
    const displayAuthorDoodle = isMine
      ? myDoodleIdx
      : (matchedAuthorProfile?.doodleIdx ?? post.authorDoodleIdx ?? 0);
    const displayAuthorAvatar = isMine
      ? myAvatarUrl
      : (matchedAuthorProfile?.avatarUrl ??
          matchedAuthorProfile?.photos.find((p) => Boolean(p.customUrl))?.customUrl ??
          post.authorAvatarUrl ??
          null);
    const pendingReq = requests.find(
      (r) => r.targetAuthorId === post.authorId && r.status === 'pending'
    );
    const curSlide = slideIndices[post.id] ?? 0;
    const hasPhotos = Boolean((post.photoUrls && post.photoUrls.length > 0) || post.photoUrl);
    const lastComment = post.comments.length > 0 ? post.comments[post.comments.length - 1] : null;
    const lastCommentBase = lastComment
      ? resolveFeedAvatar(lastComment.authorName, myName, myDoodleIdx, myAvatarUrl)
      : null;
    const matchedCommentProfile = lastCommentBase
      ? komaProfiles.find((kp) => kp.name.trim() === lastCommentBase.baseName.trim())
      : undefined;
    const lastCommentAv = lastCommentBase
      ? {
          ...lastCommentBase,
          doodleIdx: matchedCommentProfile?.doodleIdx ?? lastCommentBase.doodleIdx,
          photoUrl:
            matchedCommentProfile?.avatarUrl ??
            lastCommentBase.photoUrl ??
            matchedCommentProfile?.photos.find((p) => Boolean(p.customUrl))?.customUrl ??
            null,
        }
      : null;

    const safetyMenu = postMenuId === post.id && (
      <div
        onClick={(e) => e.stopPropagation()}
        className="mb-2 p-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-end gap-2 text-[11px] anim-fade"
      >
        {(isMine || isMasterUser) && (
          <button
            type="button"
            onClick={() =>
              setPendingConfirm({
                title: 'この投稿を削除しますか？',
                message: '削除すると他の学生のタイムラインからも完全に削除されます。',
                confirmLabel: '削除する',
                danger: true,
                onConfirm: () => {
                  setPendingConfirm(null);
                  void handleDeletePost(post.id);
                },
              })
            }
            className="px-2.5 py-1 rounded-lg bg-[#FEF2F2] border border-[#FECACA] font-bold text-[#B91C1C]"
          >
            削除する
          </button>
        )}
        <button
          type="button"
          onClick={() =>
            setPendingConfirm({
              title: 'この投稿を非表示にしますか？',
              message: 'あなたのキャンパスフィードからこの投稿を非表示にします。',
              confirmLabel: '非表示にする',
              onConfirm: () => {
                setPendingConfirm(null);
                handleHidePost(post.id);
              },
            })
          }
          className="px-2.5 py-1 rounded-lg bg-[#FFFFFF] border border-[#E4E4E7] font-semibold text-[#52525B]"
        >
          非表示にする
        </button>
        {!isMine && (
          <button
            type="button"
            onClick={() =>
              setPendingConfirm({
                title: 'この投稿を通報しますか？',
                message: '規約違反の報告を送信します（累計3件で自動非表示になります）。',
                confirmLabel: '通報する',
                danger: true,
                onConfirm: () => {
                  setPendingConfirm(null);
                  handleReportPost(post.id);
                },
              })
            }
            className="px-2.5 py-1 rounded-lg bg-[#FEF2F2] border border-[#FECACA] font-bold text-[#B91C1C]"
          >
            不適切な投稿を通報
          </button>
        )}
      </div>
    );

    /* ── Text-Only Post: Crisp X (Twitter) / Threads Timeline Layout ── */
    if (!hasPhotos) {
      return (
        <article
          key={post.id}
          ref={rowRef ?? undefined}
          onClick={() => {
            setCommentDraft('');
            setDetailPostId(post.id);
          }}
          className={`${
            isIsland ? 'kn-section-card overflow-hidden' : 'bg-[var(--kn-surface)]'
          } hover:bg-[#FAFAFA] transition-colors relative komanavi-feed-item cursor-pointer`}
        >
          {!isIsland && absIdx > 0 && <div className="kn-section-band" aria-hidden="true" />}
          <div className="px-4 py-3.5">
            <div className="flex items-start gap-3">
              {/* Left Avatar & Thread Line Rail */}
              <div className="flex flex-col items-center shrink-0 self-stretch">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openPeerProfile(post);
                  }}
                  aria-label={`${post.authorName}のプロフィール`}
                  className="rounded-full smooth-tap"
                >
                  <UserAvatar
                    doodleIdx={displayAuthorDoodle}
                    customPhotoUrl={displayAuthorAvatar}
                    sizeClass="w-10 h-10"
                  />
                </button>
                {lastComment && lastCommentAv && (
                  <>
                    <div className="w-[1.5px] flex-1 min-h-[14px] bg-[#E4E4E7] my-1.5 rounded-full" />
                    <UserAvatar
                      doodleIdx={lastCommentAv.doodleIdx}
                      customPhotoUrl={lastCommentAv.photoUrl}
                      sizeClass="w-5 h-5"
                    />
                  </>
                )}
              </div>

              {/* Right Content Column */}
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openPeerProfile(post);
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[14px] font-bold text-[#191F28] truncate">
                        {post.authorName}
                      </span>
                    </div>
                    <div className="text-xs text-[#71717A] truncate mt-0.5">
                      {post.authorFaculty} {post.authorYear} · {formatNoticeRelativeDate(post.createdAtIso || post.createdAt, { now: feedNowMs })}
                    </div>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="crayon-neutral-badge px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0">
                      {post.category}
                    </span>
                    <button
                      type="button"
                      aria-label="投稿メニュー"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPostMenuId(postMenuId === post.id ? null : post.id);
                      }}
                      className="w-7 h-7 rounded-full hover:bg-[#F4F4F5] text-[#71717A] text-xs font-bold flex items-center justify-center shrink-0"
                    >
                      •••
                    </button>
                  </div>
                </div>

                {safetyMenu}

                <p className="mt-1 text-[14px] text-[#191F28] leading-[1.65] tracking-[-0.005em] whitespace-pre-wrap break-words">
                  {post.caption}
                </p>

                {(post.spotLabel || post.tags.length > 0) && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {post.spotLabel && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveSpotFilter(post.spotLabel!);
                        }}
                        className="max-w-full [overflow-wrap:anywhere] px-2 py-0.5 rounded-full bg-[#F4F4F5] hover:bg-[#EAEAEF] text-[11px] font-semibold text-[#3F3F46] inline-flex items-center gap-1 transition-colors"
                      >
                        <AppIcon name="pin" className="w-2.5 h-2.5 text-[#71717A]" />
                        <span>{post.spotLabel}</span>
                      </button>
                    )}
                    {post.tags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveTagFilter(tag);
                        }}
                        className="max-w-full [overflow-wrap:anywhere] text-[11.5px] font-semibold text-[#3182F6] hover:underline transition-colors smooth-tap"
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>
                )}

                {post.linkedGroupId && post.linkedGroupTitle && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenLinkedGroup?.(post.linkedGroupId!);
                    }}
                    className="w-full mt-2.5 px-3 py-2.5 rounded-2xl bg-[#F2F4F6] hover:bg-[var(--kn-surface-hover)] flex items-center justify-between gap-2.5 text-left transition-colors smooth-tap"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-xl bg-[var(--kn-surface)] flex items-center justify-center shrink-0 text-[var(--kn-text-primary)]">
                        <AppIcon name="users" className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-[var(--kn-text-secondary)] tracking-tight inline-flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444] shrink-0" />
                          <span>関連グループチャット</span>
                        </div>
                        <div className="text-[12.5px] font-bold leading-snug text-[#191F28] line-clamp-2 [overflow-wrap:anywhere]">{post.linkedGroupTitle}</div>
                      </div>
                    </div>
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                  </button>
                )}

                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCommentDraft('');
                        setReplyTargetComment(null);
                        setDetailPostId(post.id);
                      }}
                      className="py-1 text-[12px] font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] inline-flex items-center gap-1.5 transition-colors smooth-tap"
                    >
                      <AppIcon name="message" className="w-[16px] h-[16px]" />
                      <span className="font-num">{post.comments.length > 0 ? post.comments.length : '返信'}</span>
                    </button>

                    {!isMine && (
                      <button
                        type="button"
                        disabled={Boolean(pendingReq)}
                        onClick={(e) => {
                          e.stopPropagation();
                          openTalkRequestModal(post.authorId, post.authorName);
                        }}
                        className={`px-3 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 transition-colors smooth-tap ${
                          pendingReq
                            ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)]'
                            : 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)] text-[var(--kn-text-primary)]'
                        }`}
                      >
                        {!pendingReq && <AppIcon name="mail" className="w-3 h-3" />}
                        <span>{pendingReq ? 'リクエスト済' : 'トーク'}</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleBookmark(post.id);
                    }}
                    aria-label="保存"
                    className={`p-1.5 rounded-full inline-flex items-center transition-colors smooth-tap ${
                      post.bookmarked
                        ? 'text-[var(--kn-text-primary)]'
                        : 'text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)]'
                    }`}
                  >
                    <svg className="w-[17px] h-[17px]" viewBox="0 0 24 24" fill={post.bookmarked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-4-6 4V4.5z" />
                    </svg>
                  </button>
                </div>

                {lastComment && lastCommentAv && (
                  <div className="mt-2 pt-0.5 text-[12px] text-[var(--kn-text-secondary)] flex items-center gap-1.5 min-w-0">
                    <span className="font-bold text-[var(--kn-text-primary)] max-w-[40%] truncate shrink-0">{lastComment.authorName}</span>
                    <span className="truncate">{lastComment.text}</span>
                    {post.comments.length > 1 && (
                      <span className="text-[11px] text-[var(--kn-text-muted)] shrink-0 ml-auto">
                        他{post.comments.length - 1}件
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </article>
      );
    }

    /* ── Photo Post: Full Instagram Editorial Layout ── */
    return (
      <article
        key={post.id}
        ref={rowRef ?? undefined}
        onClick={() => {
          setCommentDraft('');
          setDetailPostId(post.id);
        }}
        className={`pb-4 ${
          isIsland ? 'kn-section-card overflow-hidden' : 'bg-[var(--kn-surface)]'
        } relative komanavi-feed-item cursor-pointer`}
      >
        {!isIsland && absIdx > 0 && <div className="kn-section-band" aria-hidden="true" />}
        <div className="px-3.5 py-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openPeerProfile(post);
            }}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left smooth-tap"
          >
            <div className="p-[2px] rounded-full ring-[1.5px] ring-[#111111]/80 shrink-0">
              <UserAvatar
                doodleIdx={displayAuthorDoodle}
                customPhotoUrl={displayAuthorAvatar}
                sizeClass="w-8 h-8"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-bold text-[#191F28] truncate">
                {post.authorName}
              </div>
              <div className="text-xs text-[#71717A] truncate flex items-center gap-1 mt-0.5">
                {post.spotLabel ? (
                  <>
                    <AppIcon name="pin" className="w-3 h-3 shrink-0" />
                    <span className="truncate">{post.spotLabel} · {formatNoticeRelativeDate(post.createdAtIso || post.createdAt, { now: feedNowMs })}</span>
                  </>
                ) : (
                  <span className="truncate">{post.authorFaculty} {post.authorYear} · {formatNoticeRelativeDate(post.createdAtIso || post.createdAt, { now: feedNowMs })}</span>
                )}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <span className="crayon-neutral-badge px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0">
              {post.category}
            </span>
            <button
              type="button"
              aria-label="投稿メニュー"
              onClick={(e) => {
                e.stopPropagation();
                setPostMenuId(postMenuId === post.id ? null : post.id);
              }}
              className="w-7 h-7 rounded-full hover:bg-[#F4F4F5] text-[#71717A] text-xs font-bold shrink-0"
            >
              •••
            </button>
          </div>
        </div>

        {safetyMenu && <div className="mx-3.5">{safetyMenu}</div>}

        <div onClick={(e) => e.stopPropagation()}>
          <KomaEditorialVisual
            post={post}
            slideIdx={curSlide}
            edgeToEdge
            onChangeSlide={(next) => setSlideIndices((prev) => ({ ...prev, [post.id]: next }))}
            onOpenFullscreen={(idx) => setFullscreenMedia({ post, index: idx })}
            onDoubleTapSave={() => {
              if (!post.bookmarked) toggleBookmark(post.id);
            }}
          />
        </div>

        <div className="px-3.5 pt-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setCommentDraft('');
                setDetailPostId(post.id);
              }}
              className="py-1 text-xs font-semibold text-[#111111] inline-flex items-center gap-1.5 smooth-tap"
            >
              <AppIcon name="message" className="w-[18px] h-[18px]" />
              <span>{post.comments.length > 0 ? post.comments.length : 'コメント'}</span>
            </button>

            {!isMine && (
              <button
                type="button"
                disabled={Boolean(pendingReq)}
                onClick={(e) => {
                  e.stopPropagation();
                  openTalkRequestModal(post.authorId, post.authorName);
                }}
                className={`px-3 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-1 transition-colors smooth-tap ${
                  pendingReq
                    ? 'bg-[#F4F4F5] text-[#8E8E93]'
                    : 'bg-[#111111] text-[#FFFFFF] hover:bg-[#27272A]'
                }`}
              >
                {!pendingReq && <AppIcon name="mail" className="w-3 h-3" />}
                <span>{pendingReq ? 'リクエスト済' : 'トーク'}</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleBookmark(post.id);
            }}
            aria-label="保存"
            className={`p-1 rounded-full inline-flex items-center transition-colors smooth-tap ${
              post.bookmarked
                ? 'text-[#111111]'
                : 'text-[#71717A] hover:text-[#111111]'
            }`}
          >
            <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill={post.bookmarked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-4-6 4V4.5z" />
            </svg>
          </button>
        </div>

        <div className="px-3.5 pt-2 space-y-2">
          <p className="text-[13px] text-[#111111] leading-[1.6] whitespace-pre-wrap line-clamp-3">
            <span className="font-bold mr-1.5">{post.authorName}</span>
            {post.caption}
          </p>

          {post.tags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {post.tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveTagFilter(tag);
                  }}
                  className="max-w-full [overflow-wrap:anywhere] text-[11.5px] font-semibold text-[#3182F6] hover:underline transition-colors smooth-tap"
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}

          {post.linkedGroupId && post.linkedGroupTitle && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenLinkedGroup?.(post.linkedGroupId!);
              }}
              className="w-full px-3 py-2.5 rounded-2xl bg-[#F2F4F6] hover:bg-[var(--kn-surface-hover)] flex items-center justify-between gap-2.5 text-left transition-colors smooth-tap"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[var(--kn-surface)] flex items-center justify-center shrink-0 text-[var(--kn-text-primary)]">
                  <AppIcon name="users" className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[var(--kn-text-secondary)] tracking-tight inline-flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444] shrink-0" />
                    <span>関連グループチャット</span>
                  </div>
                  <div className="text-[12.5px] font-bold leading-snug text-[#191F28] line-clamp-2 [overflow-wrap:anywhere]">{post.linkedGroupTitle}</div>
                </div>
              </div>
              <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
            </button>
          )}

          {lastComment && lastCommentAv && (
            <div className="flex items-center gap-2 text-xs text-[#3F3F46] pt-0.5">
              <UserAvatar
                doodleIdx={lastCommentAv.doodleIdx}
                customPhotoUrl={lastCommentAv.photoUrl}
                sizeClass="w-5 h-5"
              />
              <p className="truncate flex-1 min-w-0">
                <span className="font-bold text-[#111111] mr-1">{lastComment.authorName}</span>
                {lastComment.text}
              </p>
            </div>
          )}

          <div className="pt-0.5 flex items-center justify-between text-[11px] text-[#71717A]">
            <span>
              {post.comments.length > 0
                ? `コメント ${post.comments.length}件・詳細を見る`
                : 'タップして投稿の詳細を開く'}
            </span>
            <span className="text-[11px] font-medium">{post.authorFaculty}</span>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div ref={feedRef} className="bg-[var(--kn-surface)] min-h-full">
      {/* Sticky KomaTomo Search, Post & Filter Bar (Opaque full-width layer strictly above feed) */}
      <div className={`sticky top-0 z-30 bg-white pl-4 pr-2 pb-1 space-y-2 border-b border-[var(--kn-border-subtle)] transition-transform duration-200 ease-out motion-reduce:transition-none focus-within:translate-y-0 ${toolsHidden && !searchOpen ? "-translate-y-full" : ""}`}>
        {searchOpen && (
          <div className="flex-1 min-w-0 relative flex items-center">
            <AppIcon name="search" className="w-3.5 h-3.5 text-[var(--kn-text-muted)] absolute left-3 pointer-events-none" />
            <input
              autoFocus type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="投稿・タグ検索"
              aria-label="投稿・タグ検索"
              className="w-full min-h-[44px] pl-8 pr-10 rounded-2xl bg-[var(--kn-surface-subtle)] border border-transparent focus:border-[var(--kn-border-focus)] text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="検索クリア"
                onClick={() => setSearchQuery('')}
                className="absolute right-0 w-[44px] h-[44px] rounded-full text-[var(--kn-text-secondary)] flex items-center justify-center"
              >
                <AppIcon name="close" className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
        <div className="flex items-center gap-1 min-w-0">
        <div
          {...chipDrag.handlers}
          className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto pr-2 no-scrollbar touch-manipulation select-none cursor-grab active:cursor-grabbing py-0.5"
        >
          {activeSpotFilter && (
            <button
              type="button"
              onClick={() => setActiveSpotFilter(null)}
              className="px-2.5 py-1 rounded-full bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[11px] font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1"
            >
              <AppIcon name="pin" className="w-3 h-3" />
              <span>{activeSpotFilter} ✕</span>
            </button>
          )}
          {activeTagFilter && (
            <button
              type="button"
              onClick={() => setActiveTagFilter(null)}
              className="px-2.5 py-1 rounded-full bg-[#E8F3FF] border border-[#E8F3FF] text-[#3182F6] text-[11px] font-bold whitespace-nowrap shrink-0"
            >
              #{activeTagFilter} ✕
            </button>
          )}
          {(['すべて', ...CAMPUS_FEED_CATEGORIES] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCatFilter(cat)}
              aria-pressed={catFilter === cat}
              className={`px-3 min-h-[32px] rounded-full text-[12px] whitespace-nowrap shrink-0 transition-colors smooth-tap ${
                catFilter === cat
                ? 'bg-[#191F28] text-white font-bold'
                : 'bg-[var(--kn-surface-subtle)] border-0 font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
          <button
            type="button"
            onClick={() => setCatFilter(catFilter === '保存済み' ? 'すべて' : '保存済み')}
            aria-label="保存済み投稿"
            aria-pressed={catFilter === '保存済み'}
            className={`w-[44px] h-[44px] rounded-full flex items-center justify-center shrink-0 transition-colors smooth-tap ${
              catFilter === '保存済み'
                ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                : 'text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-subtle)] hover:text-[var(--kn-text-primary)]'
            }`}
          >
            <AppIcon name="bookmark" className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Full-Width Pure-White Feed Stream with Thick #F2F4F6 Divider Bands */}
      <div className="relative z-0 isolate px-0 pt-0">
        {searchQuery.trim().length > 0 && matchedPeople.length > 0 && (
          <div className="mx-3.5 my-3 bg-[var(--kn-surface-subtle)] rounded-[22px] p-3.5 space-y-2 anim-fade">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-bold text-[var(--kn-text-primary)]">
                ユーザー検索結果 ({matchedPeople.length})
              </span>
              <span className="text-[11px] text-[var(--kn-text-secondary)]">タップでプロフィール</span>
            </div>
            <div className="divide-y divide-[var(--kn-border-subtle)] rounded-2xl bg-[var(--kn-surface-subtle)] overflow-hidden">
              {matchedPeople.slice(0, 5).map((person) => (
                <button
                  key={person.userId}
                  type="button"
                  onClick={() => {
                    setProfileTab('grid');
                    setProfileTarget(person);
                  }}
                  className="w-full px-3 py-2.5 hover:bg-[var(--kn-surface-hover)] flex items-center justify-between gap-2 text-left transition-colors smooth-tap"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar
                      doodleIdx={person.doodleIdx}
                      customPhotoUrl={person.avatarUrl}
                      sizeClass="w-8 h-8 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-bold text-[var(--kn-text-primary)] truncate">{person.name}</div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)] truncate">
                        {person.faculty} {person.year}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold text-[var(--kn-text-secondary)] shrink-0">表示 ›</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {feedError && (
          <div role="status" className="mx-3.5 my-3 rounded-[22px] bg-[var(--kn-surface-subtle)] px-4 py-3 flex items-center justify-between gap-2 text-xs text-[var(--kn-text-secondary)]">
            <p>{feedError}</p>
            <button
              type="button"
              onClick={() => {
                setFeedError(null);
                void loadFeedPosts();
              }}
              className="font-bold text-[#3182F6] underline shrink-0"
            >
              再試行
            </button>
          </div>
        )}

        {isRemoteFeed && !feedLoaded ? (
          showFeedSkeleton ? <SkeletonLoader variant="feed" /> : null
        ) : visiblePosts.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-2 bg-[var(--kn-surface)]">
            <div className="w-10 h-10 rounded-full bg-[var(--kn-surface-subtle)] mx-auto flex items-center justify-center text-[var(--kn-text-secondary)]">
              <AppIcon name="camera" className="w-4 h-4" />
            </div>
            <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">{!searchQuery.trim() && catFilter === 'すべて' && !activeTagFilter && !activeSpotFilter ? 'まだ投稿がありません' : '該当する投稿がありません'}</div>
            <p className="text-[12px] text-[var(--kn-text-secondary)]">
              {!searchQuery.trim() && catFilter === 'すべて' && !activeTagFilter && !activeSpotFilter
                ? '最初の投稿でキャンパスの近況をシェアしましょう。'
                : '条件を変えて、もう一度探してみてください。'}
            </p>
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
            renderFeedTimelinePost(post, feedStartIdx + idx, measureFeedRowRef(feedStartIdx + idx), false)
          )}
          {hasMoreFeedPosts && <div ref={feedSentinelRef} className="h-8" aria-hidden="true" />}
          </div>
        )}
      </div>

      {/* New Post Composer Modal: Backdrop Tap -> Close, Top-Right X Button ONLY (No Cancel/Share in Header) */}
      {composerOpen && (
        <ModalPortal>
          <div ref={composerSheet.overlayRef} className={getExpandableSheetOverlayClass(composerSheet.isFullscreen, 'z-50')}>
            <div onClick={() => setComposerOpen(false)} className="absolute inset-0 bg-[#111111]/45 anim-fade" />
            <div
              ref={composerSheet.sheetRef}
              {...composerSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(composerSheet.isFullscreen, composerSheet.hasSheetInteracted, 'max-h-[90dvh]')}
            >
              <div
                ref={composerSheet.headerDragZoneRef}
                {...composerSheet.headerHandlers}
                className="px-5 pt-3 pb-3 border-b border-black/[0.06] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={composerSheet.grabberProps} isFullscreen={composerSheet.isFullscreen} />
                <div className="flex items-center justify-between">
                  <div className="w-8" />
                  <h3 className="text-[16px] font-bold tracking-tight text-[#111111]">新規投稿</h3>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={() => setComposerOpen(false)}
                    className="w-8 h-8 rounded-full bg-[#F4F4F5] text-[#52525B] flex items-center justify-center smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div
                ref={composerSheet.scrollRef}
                className={`flex-1 min-h-0 overflow-y-auto no-scrollbar p-5 flex flex-col gap-4 ${
                  composerSheet.isFullscreen ? 'pb-5' : ''
                }`}
              >

              {/* Joined Group Card Badge (Only injected when sharing from joined Group Menu) */}
              {sharedGroupDraft && (
                <div className="px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] flex items-center justify-center shrink-0">
                      <AppIcon name="users" className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">参加中グループをシェア</div>
                      <div className="text-[12.5px] font-bold text-[var(--kn-text-primary)] truncate">{sharedGroupDraft.title}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="グループ紐づけを解除"
                    onClick={() => setSharedGroupDraft(null)}
                    className="w-7 h-7 rounded-full bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0"
                  >
                    <AppIcon name="close" className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Photo Stage */}
              <div className="space-y-2.5">
                {newPhotos.length > 0 ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-4 gap-2">
                      {newPhotos.map((src, i) => (
                        <div key={i} className="relative aspect-square rounded-2xl overflow-hidden border border-[var(--kn-border-subtle)]">
                          <Image src={src} alt="" fill sizes="100px" className={`object-cover ${FILTER_CSS[newFilter]}`} />
                          <button
                            type="button"
                            onClick={() => setNewPhotos((prev) => prev.filter((_, idx) => idx !== i))}
                            aria-label="写真を削除"
                            className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center"
                          >
                            <AppIcon name="close" className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                      {newPhotos.length < 4 && (
                        <label className="aspect-square rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] flex flex-col items-center justify-center text-[20px] text-[var(--kn-text-secondary)] cursor-pointer transition">
                          +
                          <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => void handleComposerPhotos(e)} />
                        </label>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {(
                        [
                          { id: 'none', label: 'オリジナル' },
                          { id: 'film', label: 'フィルム風' },
                          { id: 'mono', label: 'モノクロ' },
                          { id: 'vivid', label: '鮮やか' },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setNewFilter(f.id)}
                          className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition ${
                            newFilter === f.id
                              ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                              : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <label className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] cursor-pointer transition smooth-tap">
                    <div className="w-11 h-11 rounded-2xl bg-[var(--kn-surface)] flex items-center justify-center text-[var(--kn-text-primary)] shrink-0">
                      <AppIcon name="camera" className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">日常の写真を追加（最大4枚）</div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 inline-flex items-center gap-1">
                        <AppIcon name="lock" className="w-3 h-3 shrink-0" />
                        <span className="truncate">EXIF位置情報は自動削除</span>
                      </div>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[11px] font-semibold text-[var(--kn-text-primary)] shrink-0">
                      選択
                    </span>
                    <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => void handleComposerPhotos(e)} />
                  </label>
                )}
              </div>

              {/* Editorial Caption Canvas */}
              <div
                className={`rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] p-4 flex flex-col gap-2 focus-within:bg-[var(--kn-surface)] focus-within:border-[var(--kn-border-focus)] transition ${
                  composerSheet.isFullscreen ? 'flex-1 min-h-[200px]' : ''
                }`}
              >
                <textarea
                  rows={composerSheet.isFullscreen ? 8 : 4}
                  maxLength={500}
                  value={newCaption}
                  onChange={(e) => {
                    setComposerError(null);
                    setNewCaption(e.target.value);
                  }}
                  placeholder="今日のひとこと・授業メモ・カフェ記録を残そう..."
                  className={`w-full bg-transparent text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] leading-[1.7] outline-none resize-none ${
                    composerSheet.isFullscreen ? 'flex-1 min-h-[160px] text-[15px]' : 'text-[14px]'
                  }`}
                />
                <div className="flex items-center justify-between pt-1 shrink-0">
                  <span className="text-[11px] text-[var(--kn-text-secondary)] font-medium">
                    学内フィードにシェア
                  </span>
                  <span className="text-[11px] font-num font-semibold text-[var(--kn-text-muted)]">
                    {newCaption.length}/500
                  </span>
                </div>
              </div>

              {/* Balanced 3x2 Category Grid (Including 交流) */}
              <div className="space-y-2 shrink-0">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-semibold text-[var(--kn-text-secondary)]">カテゴリ</span>
                  <span className="text-[11.5px] font-bold text-[var(--kn-text-primary)]">{newCategory}</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {CAMPUS_FEED_CATEGORIES.map((cat) => {
                    const active = newCategory === cat;
                    const iconName: AppIconName =
                      cat === '日常・スナップ'
                        ? 'camera'
                        : cat === 'カフェ・学食'
                          ? 'coffee'
                          : cat === '勉強・ゼミ'
                            ? 'book'
                            : cat === '就活・資格'
                              ? 'briefcase'
                              : cat === 'サークル・趣味'
                                ? 'sparkles'
                                : 'users';
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setNewCategory(cat)}
                        className={`px-2 py-2.5 rounded-2xl text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition smooth-tap ${
                          active
                            ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                            : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] border border-[var(--kn-border-subtle)] hover:bg-[var(--kn-surface-hover)]'
                        }`}
                      >
                        <AppIcon name={iconName} className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{cat}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Grouped Spot & Hashtags Card */}
              <div className="rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] divide-y divide-[var(--kn-border-subtle)] overflow-hidden shrink-0">
                <div className="flex items-center gap-2.5 px-3.5 py-3 focus-within:bg-[var(--kn-surface)] transition-colors">
                  <AppIcon name="pin" className="w-4 h-4 text-[var(--kn-text-secondary)] shrink-0" />
                  <input
                    type="text"
                    maxLength={32}
                    value={newSpot}
                    onChange={(e) => setNewSpot(e.target.value)}
                    placeholder="場所を追加（例：生協カフェ・図書館3F）"
                    className="flex-1 bg-transparent text-[12.5px] font-medium text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none"
                  />
                </div>
                <div className="flex items-center gap-2.5 px-3.5 py-3 focus-within:bg-[var(--kn-surface)] transition-colors">
                  <span className="font-num text-[14px] font-bold text-[#3182F6] w-4 text-center shrink-0">#</span>
                  <input
                    type="text"
                    maxLength={60}
                    value={newTagsText}
                    onChange={(e) => setNewTagsText(e.target.value)}
                    placeholder="タグ（例：空きコマ 珈琲 交流）"
                    className="flex-1 bg-transparent text-[12.5px] font-medium text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none"
                  />
                </div>
              </div>

              {composerError && (
                <p role="alert" className="px-1 text-[11.5px] font-semibold text-[var(--kn-status-danger)] shrink-0">
                  {composerError}
                </p>
              )}

              <button
                type="button"
                disabled={photosUploading || publishing}
                onClick={() => void handlePublishPost()}
                className="mt-auto shrink-0 w-full h-[50px] rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold disabled:opacity-45 smooth-tap"
              >
                {photosUploading ? '画像を最適化中...' : publishing ? '投稿中...' : 'シェアする'}
              </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Editorial Minimalist Profile Sheet */}
      {resolvedProfileTarget && (
        <ModalPortal>
          <div
            {...(resolvedProfileTarget.isMe ? myPageSwipe : {})}
            className={`absolute inset-0 z-50 bg-[var(--kn-bg)] flex flex-col overflow-hidden ${resolvedProfileTarget.isMe ? '' : 'anim-slide'}`}
          >
            {resolvedProfileTarget.isMe ? renderMyChrome(() => setProfileTarget(null)) : (
            <header className="px-4 h-12 flex items-center justify-between gap-2 shrink-0 bg-[var(--kn-bg)]">
              <button
                type="button"
                aria-label="戻る"
                onClick={() => setProfileTarget(null)}
                className="w-8 h-8 -ml-1 rounded-full hover:bg-[var(--kn-surface)] text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[15.5px] font-bold tracking-tight text-[var(--kn-text-primary)] truncate">
                  {resolvedProfileTarget.name}
                </span>
                <svg
                  className="w-3.5 h-3.5 text-[var(--kn-text-muted)] shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-label=".ac.jp認証済み"
                >
                  <circle cx="12" cy="12" r="9" />
                  <path d="m9 12 2 2 4-4" />
                </svg>
              </div>
              <div className="w-8 shrink-0" aria-hidden="true" />
            </header>
            )}

            <div
              data-community-panel={resolvedProfileTarget.isMe || undefined}
              className={`flex-1 min-h-0 overflow-y-auto no-scrollbar px-3.5 pb-[calc(7rem+var(--sab))] ${resolvedProfileTarget.isMe ? 'space-y-[14px] koma-subtab-enter-right' : 'pt-1 space-y-3.5'}`}
            >
              {resolvedProfileTarget.isMe && profileSearchOpen ? (
                <input type="search" autoFocus value={profileQuery} onChange={(e) => setProfileQuery(e.target.value)}
                  aria-label="投稿を検索" placeholder="投稿・タグを検索"
                  className="block w-full min-w-0 min-h-[44px] rounded-2xl bg-white px-3 text-[16px] text-[#191F28]" />
              ) : (() => {
                const profilePhotos = resolvedProfileTarget.photos ?? [];
                const visibleFaculty =
                  resolvedProfileTarget.showFaculty === false
                    ? resolvedProfileTarget.isMe
                      ? `${resolvedProfileTarget.faculty}（非公開）`
                      : null
                    : resolvedProfileTarget.faculty;
                const visibleYear =
                  resolvedProfileTarget.showGrade === false
                    ? resolvedProfileTarget.isMe
                      ? `${resolvedProfileTarget.year}（非公開）`
                      : null
                    : resolvedProfileTarget.year;
                const cleanGender =
                  resolvedProfileTarget.gender &&
                  resolvedProfileTarget.gender !== '非公開' &&
                  resolvedProfileTarget.gender !== '未設定'
                    ? resolvedProfileTarget.gender
                    : null;
                const cleanAge =
                  resolvedProfileTarget.age &&
                  resolvedProfileTarget.age !== '非公開' &&
                  resolvedProfileTarget.age !== '未設定'
                    ? resolvedProfileTarget.age
                    : null;
                const cleanBirthplace =
                  resolvedProfileTarget.birthplace &&
                  resolvedProfileTarget.birthplace !== '非公開' &&
                  resolvedProfileTarget.birthplace !== '未設定'
                    ? resolvedProfileTarget.birthplace
                    : null;
                const subtitleParts = [
                  [visibleFaculty, visibleYear].filter(Boolean).join(' '),
                  uni,
                  cleanAge,
                ].filter(Boolean);
                const subtitleText = subtitleParts.join(' · ');
                const photoCaptions = profilePhotos
                  .map((p, i) => ({ idx: i + 1, caption: (p.caption ?? '').trim() }))
                  .filter((p) => p.caption.length > 0);
                const visibleFocusAreas =
                  resolvedProfileTarget.focusAreas && resolvedProfileTarget.focusAreas.length > 0
                    ? resolvedProfileTarget.focusAreas
                    : resolvedProfileTarget.tags;
                const hashtagItems = Array.from(
                  new Set(
                    [resolvedProfileTarget.lifeStyle, ...visibleFocusAreas]
                      .map((v) => (v ?? '').trim().replace(/^#+/, ''))
                      .filter(Boolean)
                  )
                );

                return (() => {
                  const hasLeadingRep =
                    profilePhotos.length > 0 &&
                    !profilePhotos[0]?.customUrl &&
                    !resolvedProfileTarget.avatarUrl;
                  const extraStartIdx = hasLeadingRep ? 0 : 1;
                  const extraCandidates = profilePhotos.slice(extraStartIdx);
                  const preferredOffset = extraCandidates.findIndex((p) => Boolean(p.customUrl));
                  const pickedPhotoIdx =
                    profilePhotos.length > 1
                      ? extraStartIdx + (preferredOffset >= 0 ? preferredOffset : 0)
                      : -1;
                  const badgePhoto = pickedPhotoIdx >= 0 ? profilePhotos[pickedPhotoIdx] : null;
                  const badgeSlideIdx =
                    pickedPhotoIdx >= 0 ? (hasLeadingRep ? pickedPhotoIdx + 1 : pickedPhotoIdx) : 0;
                  const remainingMoreCount = Math.max(0, profilePhotos.length - 2);

                  return (
                    <div className="bg-[#FFFFFF] rounded-[20px] p-4 space-y-4">
                      <div className="flex items-start gap-3">
                        <div className="relative shrink-0">
                          <button
                            type="button"
                            aria-label={`${resolvedProfileTarget.name}のプロフィール写真を見る`}
                            onClick={() => {
                              setProfileAvatarPhotoIdx(0);
                              setProfileAvatarPreviewOpen(true);
                            }}
                            className="rounded-full cursor-pointer ring-1 ring-black/[0.06] smooth-tap focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--kn-border-focus)] block"
                          >
                            <UserAvatar
                              doodleIdx={resolvedProfileTarget.doodleIdx}
                              customPhotoUrl={resolvedProfileTarget.avatarUrl}
                              sizeClass="w-[64px] h-[64px]"
                            />
                          </button>
                          {badgePhoto && (
                            <button
                              type="button"
                              aria-label={`登録写真（全${profilePhotos.length}枚）をスワイプして見る`}
                              onClick={() => {
                                setProfileAvatarPhotoIdx(badgeSlideIdx);
                                setProfileAvatarPreviewOpen(true);
                              }}
                              className="absolute -top-0.5 -right-1 z-10 w-7 h-7 rounded-full overflow-hidden ring-[2.5px] ring-[var(--kn-surface)] bg-[var(--kn-surface-subtle)] shadow-[var(--kn-shadow-xs)] smooth-tap"
                            >
                              <KomaPhotoAvatar photo={badgePhoto} sizeClass="w-7 h-7" />
                              {remainingMoreCount > 0 && (
                                <span className="absolute inset-0 bg-black/45 text-white text-[9.5px] font-bold font-num flex items-center justify-center">
                                  +{remainingMoreCount}
                                </span>
                              )}
                            </button>
                          )}
                        </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="text-[18px] font-bold text-[var(--kn-text-primary)] tracking-tight truncate">
                            {resolvedProfileTarget.name}
                          </div>
                          {profilePhotos.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                setProfileAvatarPhotoIdx(0);
                                setProfileAvatarPreviewOpen(true);
                              }}
                              className="px-2 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] text-[10.5px] font-semibold font-num text-[var(--kn-text-secondary)] shrink-0 smooth-tap"
                            >
                              写真 {profilePhotos.length}枚
                            </button>
                          )}
                        </div>
                        {subtitleText && (
                          <div className="text-[12px] text-[#6B7684] mt-1 leading-snug [overflow-wrap:anywhere]">
                            {subtitleText}
                          </div>
                        )}
                        {resolvedProfileTarget.isMe && (
                          <div className="flex flex-wrap gap-x-4 text-[12px] font-medium text-[#6B7684]">
                            {['フォロー', 'フォロワー'].map((label) => (
                              <button key={label} type="button" className="min-h-[44px] kn-press"
                                onClick={() => onToast?.(`${label}の情報はまだありません`)}>
                                <strong className="tabular-nums text-[16px] font-bold text-[#191F28]">0</strong> {label}
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="mt-1 flex items-center gap-1.5 flex-wrap text-[11.5px] text-[var(--kn-text-secondary)] min-w-0">
                          <span className="px-2.5 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] shrink-0">
                            <strong className="font-num font-bold text-[var(--kn-text-primary)] mr-1">
                              {posts.filter((p) => p.authorId === resolvedProfileTarget.userId && !p.hiddenByMe).length}
                            </strong>
                            投稿
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] font-semibold text-[var(--kn-text-primary)] truncate">
                            {resolvedProfileTarget.purposeBadge || '学内交流'}
                          </span>
                          {cleanGender && (
                            <span className="px-2.5 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] font-medium text-[var(--kn-text-primary)] shrink-0">
                              {cleanGender}
                            </span>
                          )}
                          {cleanBirthplace && (
                            <span className="px-2.5 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] font-medium text-[var(--kn-text-secondary)] truncate">
                              {cleanBirthplace}出身
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {photoCaptions.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {photoCaptions.map((item) => {
                          const hasLeadingRep =
                            profilePhotos.length > 0 &&
                            !profilePhotos[0]?.customUrl &&
                            !resolvedProfileTarget.avatarUrl;
                          return (
                            <button
                              key={item.idx}
                              type="button"
                              onClick={() => {
                                setProfileAvatarPhotoIdx(hasLeadingRep ? item.idx : item.idx - 1);
                                setProfileAvatarPreviewOpen(true);
                              }}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[var(--kn-surface-subtle)] text-[11.5px] text-[var(--kn-text-primary)] max-w-full smooth-tap"
                            >
                              <AppIcon name="camera" className="w-3 h-3 text-[var(--kn-text-secondary)] shrink-0" />
                              <span className="truncate">{item.caption}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {(hashtagItems.length > 0 || resolvedProfileTarget.voiceIntroUrl) && (
                      <div className="pt-2.5 border-t border-[var(--kn-border-subtle)] space-y-2.5">
                        {hashtagItems.length > 0 && (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            {hashtagItems.map((tag) => (
                              <span
                                key={tag}
                                className="max-w-full [overflow-wrap:anywhere] text-[12px] font-semibold text-[#3182F6] leading-relaxed"
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}

                        {resolvedProfileTarget.voiceIntroUrl && (
                          <button
                            type="button"
                            onClick={() => toggleProfileVoice(resolvedProfileTarget.voiceIntroUrl)}
                            className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-between gap-3 transition-colors smooth-tap"
                          >
                            <span className="inline-flex items-center gap-2.5 min-w-0">
                              <span className="w-7 h-7 rounded-full bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] flex items-center justify-center shrink-0">
                                {profileVoicePlaying ? (
                                  <svg className="w-3 h-3" viewBox="0 0 24 24" fill="currentColor">
                                    <rect x="6" y="5" width="4" height="14" rx="1" />
                                    <rect x="14" y="5" width="4" height="14" rx="1" />
                                  </svg>
                                ) : (
                                  <svg className="w-3 h-3 ml-0.5" viewBox="0 0 24 24" fill="currentColor">
                                    <polygon points="6,4 20,12 6,20" />
                                  </svg>
                                )}
                              </span>
                              <span className="text-[12.5px] font-semibold text-[var(--kn-text-primary)] truncate">
                                ボイス自己紹介を聴く
                              </span>
                            </span>
                            <span className="font-num text-[11.5px] font-semibold text-[var(--kn-text-secondary)] shrink-0">
                              {profileVoicePlaying
                                ? '再生中'
                                : resolvedProfileTarget.voiceIntroDurationSec
                                  ? `${resolvedProfileTarget.voiceIntroDurationSec}秒`
                                  : '再生'}
                            </span>
                          </button>
                        )}
                      </div>
                    )}

                    {/* Slim iOS Action Row */}
                    {resolvedProfileTarget.isMe ? (
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            onOpenProfileSettings?.();
                          }}
                          className="min-h-[44px] rounded-[13px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[13px] font-bold text-[var(--kn-text-primary)] transition-colors kn-press"
                        >
                          プロフィール編集
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setProfileTarget(null);
                            setComposerOpen(true);
                          }}
                          className="min-h-[44px] rounded-[13px] bg-[#3182F6] hover:bg-[var(--kn-brand-hover)] text-white text-[13px] font-bold transition-colors kn-press"
                        >
                          写真を投稿
                        </button>
                      </div>
                    ) : (() => {
                      const nowMs = Date.now();
                      const declReq = requests.find((r) => {
                        if (r.targetAuthorId !== resolvedProfileTarget.userId || r.status !== 'declined') return false;
                        const ts = Date.parse(r.declinedAt || r.createdAt || '');
                        return !Number.isFinite(ts) || nowMs - ts < 30 * 24 * 60 * 60 * 1000;
                      });
                      const hasPendingReq = requests.some((r) => {
                        if (r.targetAuthorId !== resolvedProfileTarget.userId || r.status !== 'pending') return false;
                        const ts = Date.parse(r.createdAt || '');
                        return !Number.isFinite(ts) || nowMs - ts < 3 * 24 * 60 * 60 * 1000;
                      });
                      const blocked = Boolean(declReq || hasPendingReq);
                      return (
                        <button
                          type="button"
                          disabled={blocked}
                          onClick={() => openTalkRequestModal(resolvedProfileTarget.userId, resolvedProfileTarget.name)}
                          className={`w-full h-11 rounded-2xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors smooth-tap ${
                            blocked
                              ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] cursor-not-allowed'
                              : 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
                          }`}
                        >
                          <AppIcon name="mail" className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            {declReq
                              ? '辞退済み（1ヶ月制限中）'
                              : hasPendingReq
                                ? 'リクエスト済み（3日間有効）'
                                : '目的タグ付きトークリクエストを送る'}
                          </span>
                        </button>
                      );
                    })()}
                  </div>
                  );
                })();
              })()}

              {/* Mixed X-Style & Instagram-Style Posts Island */}
              <div className="rounded-[20px] bg-[var(--kn-surface)] overflow-hidden">
                {resolvedProfileTarget.isMe ? (
                  <div className="p-2.5">
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-[12px] bg-[var(--kn-surface-subtle)]">
                      <button
                        type="button"
                        aria-pressed={profileTab === 'grid'}
                        onClick={() => setProfileTab('grid')}
                        className={`min-h-[36px] rounded-[9px] text-[12px] font-bold transition-colors smooth-tap ${
                          profileTab === 'grid'
                            ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                            : 'text-[var(--kn-text-secondary)]'
                        }`}
                      >
                        投稿一覧
                      </button>
                      <button
                        type="button"
                        aria-pressed={profileTab === 'saved'}
                        onClick={() => setProfileTab('saved')}
                        className={`min-h-[36px] rounded-[9px] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors smooth-tap ${
                          profileTab === 'saved'
                            ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                            : 'text-[var(--kn-text-secondary)]'
                        }`}
                      >
                        <AppIcon name="bookmark" className="w-3.5 h-3.5" />
                        <span>保存済み</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="px-4 py-3 flex items-center justify-between">
                    <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">投稿一覧</span>
                    <span className="font-num text-[11.5px] font-semibold text-[var(--kn-text-secondary)]">
                      {profileGridPosts.length}件
                    </span>
                  </div>
                )}

                {profileGridPosts.length === 0 ? (
                  <div className="py-12 px-4 border-t border-[var(--kn-border-subtle)] flex flex-col items-center justify-center gap-2 text-center">
                    <AppIcon name="camera" className="w-5 h-5 text-[var(--kn-text-muted)]" />
                    <span className="text-[12px] text-[var(--kn-text-secondary)]">{profileSearchOpen && profileQuery.trim() ? '該当する投稿がありません' : 'まだ投稿がありません'}</span>
                  </div>
                ) : (
                  <div className="border-t border-[var(--kn-border-subtle)]">
                    {profileGridPosts.map((gp, idx) => renderFeedTimelinePost(gp, idx))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* KomaTomo Profile Avatar & Gallery Swipe Lightbox */}
      {resolvedProfileTarget && (() => {
        const galleryPhotos = resolvedProfileTarget.photos ?? [];
        const hasLeadingRepAvatar =
          galleryPhotos.length > 0 && !galleryPhotos[0]?.customUrl && !resolvedProfileTarget.avatarUrl;
        const visibleFaculty =
          resolvedProfileTarget.showFaculty === false ? null : resolvedProfileTarget.faculty;
        const visibleYear =
          resolvedProfileTarget.showGrade === false ? null : resolvedProfileTarget.year;
        const lightboxAge =
          resolvedProfileTarget.age &&
          resolvedProfileTarget.age !== '非公開' &&
          resolvedProfileTarget.age !== '未設定'
            ? resolvedProfileTarget.age
            : null;
        const subtitle = [[visibleFaculty, visibleYear].filter(Boolean).join(' '), uni, lightboxAge]
          .filter(Boolean)
          .join(' · ');
        return (
          <KomaAvatarLightbox
            open={profileAvatarPreviewOpen}
            name={resolvedProfileTarget.name}
            subtitle={subtitle}
            customPhotoUrl={resolvedProfileTarget.avatarUrl}
            doodleIdx={resolvedProfileTarget.doodleIdx}
            photos={galleryPhotos.length > 0 ? galleryPhotos : undefined}
            leadingAvatar={hasLeadingRepAvatar}
            photoIndex={profileAvatarPhotoIdx}
            onChangePhotoIndex={setProfileAvatarPhotoIdx}
            onClose={() => setProfileAvatarPreviewOpen(false)}
          />
        );
      })()}

      {/* Instagram-Style Dedicated Post Detail View */}
      {detailPost && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 bg-[#FFFFFF] flex flex-col overflow-hidden anim-slide">
            <header className="px-4 h-12 border-b border-[#E4E4E7] flex items-center justify-between gap-2 shrink-0 bg-[#FFFFFF]">
              <button
                type="button"
                aria-label="フィードに戻る"
                onClick={() => setDetailPostId(null)}
                className="w-8 h-8 -ml-1.5 rounded-full hover:bg-[#F4F4F5] text-[#111111] flex items-center justify-center smooth-tap"
              >
                <AppIcon name="chevronLeft" className="w-5 h-5" />
              </button>
              <div className="text-center min-w-0">
                <div className="text-xs font-bold text-[#111111] truncate">{detailPost.authorName}</div>
                <div className="text-[11px] text-[#71717A] truncate">投稿</div>
              </div>
              <button
                type="button"
                onClick={() => toggleBookmark(detailPost.id)}
                aria-label="保存"
                className="w-8 h-8 -mr-1.5 rounded-full hover:bg-[#F4F4F5] text-[#111111] flex items-center justify-center smooth-tap"
              >
                <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill={detailPost.bookmarked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-4-6 4V4.5z" />
                </svg>
              </button>
            </header>

            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar pb-6">
              <div className="px-4 py-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDetailPostId(null);
                    openPeerProfile(detailPost);
                  }}
                  className="flex items-center gap-2.5 min-w-0 text-left smooth-tap"
                >
                  <div className="p-[1.5px] rounded-full ring-[1.5px] ring-[#111111]/25 shrink-0">
                    {(() => {
                      const isDetailMine = detailPost.authorId === userId;
                      const matchedDetailProf = !isDetailMine
                        ? komaProfiles.find(
                            (kp) => kp.id === detailPost.authorId || kp.name.trim() === detailPost.authorName.trim()
                          )
                        : undefined;
                      const detailDoodle = isDetailMine
                        ? myDoodleIdx
                        : (matchedDetailProf?.doodleIdx ?? detailPost.authorDoodleIdx ?? 0);
                      const detailAvatar = isDetailMine
                        ? myAvatarUrl
                        : (matchedDetailProf?.avatarUrl ??
                            matchedDetailProf?.photos.find((p) => Boolean(p.customUrl))?.customUrl ??
                            detailPost.authorAvatarUrl ??
                            null);
                      return (
                        <UserAvatar
                          doodleIdx={detailDoodle}
                          customPhotoUrl={detailAvatar}
                          sizeClass="w-9 h-9"
                        />
                      );
                    })()}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#111111] truncate">{detailPost.authorName}</div>
                    <div className="text-[11px] text-[#71717A] truncate">
                      {detailPost.authorFaculty} {detailPost.authorYear}
                      {detailPost.spotLabel ? ` · ${detailPost.spotLabel}` : ''}
                    </div>
                  </div>
                </button>
                {detailPost.authorId !== userId && (
                  <button
                    type="button"
                    disabled={Boolean(requests.find((r) => r.targetAuthorId === detailPost.authorId && r.status === 'pending'))}
                    onClick={() => openTalkRequestModal(detailPost.authorId, detailPost.authorName)}
                    className="px-3 py-1.5 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold shrink-0 disabled:opacity-40 smooth-tap"
                  >
                    {requests.find((r) => r.targetAuthorId === detailPost.authorId && r.status === 'pending')
                      ? 'リクエスト済'
                      : 'トークリクエスト'}
                  </button>
                )}
              </div>

              <KomaEditorialVisual
                post={detailPost}
                slideIdx={slideIndices[detailPost.id] ?? 0}
                edgeToEdge
                onChangeSlide={(next) => setSlideIndices((prev) => ({ ...prev, [detailPost.id]: next }))}
                onOpenFullscreen={(idx) => setFullscreenMedia({ post: detailPost, index: idx })}
                onDoubleTapSave={() => {
                  if (!detailPost.bookmarked) toggleBookmark(detailPost.id);
                }}
              />

              <div className="px-4 py-3 space-y-3 border-b border-[#EFEFEF]">
                <p
                  className={
                    (detailPost.photoUrls && detailPost.photoUrls.length > 0) || detailPost.photoUrl
                      ? 'text-[14px] text-[#111111] leading-[1.65] whitespace-pre-wrap'
                      : 'text-[15.5px] text-[#111111] leading-[1.68] tracking-[-0.005em] whitespace-pre-wrap'
                  }
                >
                  {detailPost.caption}
                </p>

                {(detailPost.spotLabel || detailPost.tags.length > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {detailPost.spotLabel && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#F4F4F5] text-[11px] font-semibold text-[#111111] inline-flex items-center gap-1">
                        <AppIcon name="pin" className="w-3 h-3 text-[#71717A]" />
                        <span>{detailPost.spotLabel}</span>
                      </span>
                    )}
                    {detailPost.tags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          setDetailPostId(null);
                          setActiveTagFilter(tag);
                        }}
                        className="text-[11.5px] font-semibold text-[#3182F6] hover:underline transition-colors smooth-tap"
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>
                )}

                {detailPost.linkedGroupId && detailPost.linkedGroupTitle && (
                  <button
                    type="button"
                    onClick={() => {
                      setDetailPostId(null);
                      onOpenLinkedGroup?.(detailPost.linkedGroupId!);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] flex items-center justify-between gap-2.5 text-left transition smooth-tap"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-xl bg-[var(--kn-surface)] flex items-center justify-center shrink-0 text-[var(--kn-text-primary)]">
                        <AppIcon name="users" className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-[var(--kn-text-secondary)] tracking-tight inline-flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444] shrink-0" />
                          <span>関連グループチャット</span>
                        </div>
                        <div className="text-[12.5px] font-bold text-[var(--kn-text-primary)] truncate">{detailPost.linkedGroupTitle}</div>
                      </div>
                    </div>
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                  </button>
                )}

                <div className="pt-1 flex items-center justify-between text-[11.5px] text-[#71717A] border-t border-black/[0.05]">
                  <span>{formatNoticeRelativeDate(detailPost.createdAtIso || detailPost.createdAt, { now: feedNowMs })} · {detailPost.category}</span>
                  <span className="font-num font-semibold text-[#52525B]">コメント {detailPost.comments.length}件</span>
                </div>
              </div>

              {/* Detail Comments Stream (with Nested Replies) */}
              <div className="px-4 py-3 space-y-3">
                <div className="text-xs font-bold text-[#111111]">
                  コメント {detailPost.comments.length > 0 ? `(${detailPost.comments.length})` : ''}
                </div>
                <FeedCommentsThread
                  post={detailPost}
                  myName={myName}
                  myDoodleIdx={myDoodleIdx}
                  myAvatarUrl={myAvatarUrl}
                  nowMs={feedNowMs}
                  onReply={(commentId, parentId, authorName) =>
                    setReplyTargetComment({ postId: detailPost.id, commentId, parentId, authorName })
                  }
                />
              </div>
            </div>

            <div className="border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shrink-0">
              {replyTargetComment?.postId === detailPost.id && (
                <div className="px-4 py-1.5 bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-2 text-[11px] text-[var(--kn-text-secondary)]">
                  <span className="truncate font-medium">
                    ↪ <strong className="text-[var(--kn-text-primary)]">{replyTargetComment.authorName}</strong>さんへ返信中
                  </span>
                  <button
                    type="button"
                    aria-label="返信をキャンセル"
                    onClick={() => setReplyTargetComment(null)}
                    className="text-[var(--kn-text-secondary)] font-bold px-1.5 py-0.5"
                  >
                    ✕
                  </button>
                </div>
              )}
              <div className="px-3.5 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] sm:pb-3 flex items-center gap-2">
                <UserAvatar doodleIdx={myDoodleIdx} customPhotoUrl={myAvatarUrl} sizeClass="w-8 h-8 shrink-0" />
                <div className="flex-1 flex items-center gap-1.5 bg-[#F4F4F5] focus-within:bg-[#FFFFFF] focus-within:ring-[1.5px] focus-within:ring-[#111111] rounded-full px-3.5 py-1.5 transition">
                  <input
                    type="text"
                    maxLength={140}
                    value={commentDraft}
                    onChange={(e) => setCommentDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && commentDraft.trim()) {
                        e.preventDefault();
                        handleAddComment(detailPost.id);
                      }
                    }}
                    placeholder={
                      replyTargetComment?.postId === detailPost.id
                        ? `${replyTargetComment.authorName}さんへ返信...`
                        : `${detailPost.authorName}さんへコメント...`
                    }
                    className="flex-1 min-w-0 bg-transparent text-xs text-[#111111] placeholder:text-[#71717A] outline-none"
                  />
                  <button
                    type="button"
                    disabled={!commentDraft.trim()}
                    onClick={() => handleAddComment(detailPost.id)}
                    className="px-3 py-1 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold shrink-0 disabled:opacity-35 smooth-tap"
                  >
                    投稿
                  </button>
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Fullscreen Image Lightbox */}
      {fullscreenMedia && (() => {
        const fsPhotos =
          fullscreenMedia.post.photoUrls && fullscreenMedia.post.photoUrls.length > 0
            ? fullscreenMedia.post.photoUrls
            : fullscreenMedia.post.photoUrl
              ? [fullscreenMedia.post.photoUrl]
              : [];
        if (fsPhotos.length === 0) return null;
        const safeIdx = Math.max(0, Math.min(fsPhotos.length - 1, fullscreenMedia.index));
        const fsFilter = FILTER_CSS[fullscreenMedia.post.filterPreset ?? 'none'];
        return (
          <ModalPortal>
            <div
              onClick={() => setFullscreenMedia(null)}
              className="absolute inset-0 z-[75] bg-black text-white flex flex-col justify-between anim-fade"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="px-4 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-2 flex items-center justify-between gap-2 shrink-0"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold truncate">{fullscreenMedia.post.authorName}</div>
                  {fsPhotos.length > 1 && (
                    <div className="font-num text-[11px] text-white/70">
                      {safeIdx + 1} / {fsPhotos.length}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  aria-label="全画面を閉じる"
                  onClick={() => setFullscreenMedia(null)}
                  className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center smooth-tap"
                >
                  <AppIcon name="close" className="w-5 h-5" />
                </button>
              </div>

              <div className="relative flex-1 min-h-0 w-full flex items-center justify-center select-none">
                <Image
                  src={fsPhotos[safeIdx]}
                  alt={fullscreenMedia.post.caption.slice(0, 32) || '投稿写真'}
                  fill
                  sizes="100vw"
                  className={`object-contain ${fsFilter}`}
                />
                {fsPhotos.length > 1 && safeIdx > 0 && (
                  <button
                    type="button"
                    aria-label="前の写真"
                    onTouchStart={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setFullscreenMedia({ ...fullscreenMedia, index: safeIdx - 1 });
                    }}
                    className="absolute left-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/55 text-white flex items-center justify-center"
                  >
                    <AppIcon name="chevronLeft" className="w-5 h-5" />
                  </button>
                )}
                {fsPhotos.length > 1 && safeIdx < fsPhotos.length - 1 && (
                  <button
                    type="button"
                    aria-label="次の写真"
                    onTouchStart={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setFullscreenMedia({ ...fullscreenMedia, index: safeIdx + 1 });
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/55 text-white flex items-center justify-center"
                  >
                    <AppIcon name="chevronRight" className="w-5 h-5" />
                  </button>
                )}
              </div>

              <div
                onClick={(e) => e.stopPropagation()}
                className="px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom,0px))] space-y-1 shrink-0 bg-gradient-to-t from-black/80 to-transparent"
              >
                {fullscreenMedia.post.caption && (
                  <p className="text-xs text-white/90 line-clamp-2 leading-relaxed">
                    {fullscreenMedia.post.caption}
                  </p>
                )}
                <div className="text-[11px] text-white/60">
                  {fullscreenMedia.post.spotLabel ? `${fullscreenMedia.post.spotLabel} · ` : ''}
                  {formatNoticeRelativeDate(fullscreenMedia.post.createdAtIso || fullscreenMedia.post.createdAt, { now: feedNowMs })}
                </div>
              </div>
            </div>
          </ModalPortal>
        );
      })()}

      {/* Purpose-Tagged 1-Shot Talk Request Modal */}
      {icebreakerTarget && (
        <ModalPortal>
          <div ref={iceSheet.overlayRef} className={getExpandableSheetOverlayClass(iceSheet.isFullscreen, 'z-[60]')}>
            <div onClick={() => setIcebreakerTarget(null)} className="absolute inset-0 bg-[#111111]/50 anim-fade" />
            <div
              ref={iceSheet.sheetRef}
              {...iceSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(iceSheet.isFullscreen, iceSheet.hasSheetInteracted, 'max-h-[84dvh]')}
            >
              <div
                ref={iceSheet.headerDragZoneRef}
                {...iceSheet.headerHandlers}
                className="px-5 pt-3 pb-3 border-b border-black/[0.06] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={iceSheet.grabberProps} isFullscreen={iceSheet.isFullscreen} />
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-[15.5px] font-bold tracking-tight text-[#111111]">
                      {icebreakerTarget.authorName}さんへトークリクエスト
                    </h3>
                    <p className="text-[11px] text-[#71717A] mt-0.5">
                      {isMasterUser
                        ? 'マスター権限 · リクエスト上限なし'
                        : `承認まで1通のみ送信可能 · 本日残り ${Math.max(0, MAX_DAILY_ICEBREAKERS - sentTodayCount)}/${MAX_DAILY_ICEBREAKERS}回`}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={() => setIcebreakerTarget(null)}
                    className="w-8 h-8 rounded-full bg-[#F4F4F5] text-[#52525B] flex items-center justify-center smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div
                ref={iceSheet.scrollRef}
                className={`flex-1 min-h-0 overflow-y-auto no-scrollbar p-5 flex flex-col gap-4 ${
                  iceSheet.isFullscreen ? 'pb-5' : ''
                }`}
              >

              <div className="space-y-2.5 shrink-0">
                <div className="flex items-center justify-between">
                  <span className={`${iceSheet.isFullscreen ? 'text-[13px]' : 'text-[12px]'} font-bold text-[var(--kn-text-primary)]`}>目的タグを選択</span>
                  <span className={`text-[11px] font-semibold ${icePurpose ? 'text-[var(--kn-text-primary)]' : 'text-[var(--kn-text-muted)]'}`}>
                    {icePurpose || '1つ選択'}
                  </span>
                </div>
                <div className={`grid grid-cols-2 ${iceSheet.isFullscreen ? 'gap-2' : 'gap-1.5'}`}>
                  {ICEBREAKER_PURPOSE_TAGS.map((tag) => {
                    const active = icePurpose === tag;
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          setIceError(null);
                          setIcePurpose(tag);
                        }}
                        className={`px-3 ${iceSheet.isFullscreen ? 'py-3 text-[13px]' : 'py-2.5 text-[12px]'} rounded-2xl font-semibold inline-flex items-center justify-between gap-2 border transition smooth-tap ${
                          active
                            ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] border-[var(--kn-brand)]'
                            : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] border-transparent hover:bg-[var(--kn-surface-hover)]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <AppIcon name={KOMA_PURPOSE_ICON_MAP[tag] ?? 'target'} className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{tag}</span>
                        </span>
                        <span
                          className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
                            active ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]' : 'bg-[var(--kn-border-subtle)] text-transparent'
                          }`}
                        >
                          ✓
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className={`rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] p-4 flex flex-col focus-within:bg-[var(--kn-surface)] focus-within:border-[var(--kn-border-focus)] transition ${
                  iceSheet.isFullscreen ? 'flex-1 min-h-[200px]' : ''
                }`}
              >
                <textarea
                  rows={iceSheet.isFullscreen ? 8 : 3}
                  maxLength={180}
                  value={iceMessage}
                  onChange={(e) => {
                    setIceError(null);
                    setIceMessage(e.target.value);
                  }}
                  placeholder="例：投稿見ました！同じく憲法のレポート進めているので情報交換しませんか？"
                  className={`w-full bg-transparent text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] leading-[1.7] outline-none resize-none ${
                    iceSheet.isFullscreen ? 'flex-1 min-h-[160px] text-[15px]' : 'text-[13px]'
                  }`}
                />
                <div className="flex justify-end text-[11px] font-num font-medium text-[var(--kn-text-muted)] shrink-0 pt-1">
                  {iceMessage.length}/180
                </div>
              </div>

              {iceError && (
                <p role="alert" className="px-1 text-[11.5px] font-semibold text-[var(--kn-status-danger)] shrink-0">
                  {iceError}
                </p>
              )}

              <button
                type="button"
                onClick={handleSendIcebreaker}
                className={`mt-auto shrink-0 w-full h-[50px] rounded-2xl text-[13.5px] font-bold transition smooth-tap ${
                  icePurpose && iceMessage.trim().length >= 4
                    ? 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
                    : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)]'
                }`}
              >
                目的タグ付きで1通リクエストを送る
              </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Instagram-Style Dedicated Comment Sheet Modal */}
      {commentSheetPost && (
        <ModalPortal>
          <div ref={commentSheet.overlayRef} className={getExpandableSheetOverlayClass(commentSheet.isFullscreen, 'z-50')}>
            <div
              onClick={() => {
                setReplyTargetComment(null);
                setCommentSheetPostId(null);
              }}
              className="absolute inset-0 bg-black/40 anim-fade"
            />
            <div
              ref={commentSheet.sheetRef}
              {...commentSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(commentSheet.isFullscreen, commentSheet.hasSheetInteracted, 'h-[74dvh]')} shadow-[var(--kn-shadow-sheet)]`}
            >
              <div
                ref={commentSheet.headerDragZoneRef}
                {...commentSheet.headerHandlers}
                className="px-4 pt-2.5 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none bg-[var(--kn-surface)]"
              >
                <SheetGrabberBar grabberProps={commentSheet.grabberProps} isFullscreen={commentSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div className="w-8" />
                  <h3 className="text-[14.5px] font-bold text-[var(--kn-text-primary)]">
                    コメント {commentSheetPost.comments.length > 0 ? `(${commentSheetPost.comments.length})` : ''}
                  </h3>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={() => {
                      setReplyTargetComment(null);
                      setCommentSheetPostId(null);
                    }}
                    className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] flex items-center justify-center smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Post Mini Context Header */}
              <div className="px-4 py-2.5 bg-[var(--kn-surface-subtle)] border-b border-[var(--kn-border-subtle)] flex items-center gap-2.5 shrink-0">
                <UserAvatar
                  doodleIdx={commentSheetPost.authorDoodleIdx}
                  customPhotoUrl={commentSheetPost.authorAvatarUrl}
                  sizeClass="w-8 h-8 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[11.5px] font-bold text-[var(--kn-text-primary)] truncate">
                    {commentSheetPost.authorName}
                    <span className="font-normal text-[var(--kn-text-secondary)] ml-1.5">
                      {formatNoticeRelativeDate(commentSheetPost.createdAtIso || commentSheetPost.createdAt, { now: feedNowMs })}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[var(--kn-text-secondary)] truncate">{commentSheetPost.caption}</p>
                </div>
              </div>

              {/* Scrollable Comment Stream with Nested Replies */}
              <div
                ref={commentSheet.scrollRef}
                className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-3.5 bg-[var(--kn-surface)]"
              >
                <FeedCommentsThread
                  post={commentSheetPost}
                  myName={myName}
                  myDoodleIdx={myDoodleIdx}
                  myAvatarUrl={myAvatarUrl}
                  nowMs={feedNowMs}
                  onReply={(commentId, parentId, authorName) =>
                    setReplyTargetComment({ postId: commentSheetPost.id, commentId, parentId, authorName })
                  }
                />
              </div>

              {/* Instagram-style Bottom Comment Composer */}
              <div className="border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shrink-0">
                {replyTargetComment?.postId === commentSheetPost.id && (
                  <div className="px-4 py-1.5 bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-2 text-[11px] text-[var(--kn-text-secondary)]">
                    <span className="truncate font-medium">
                      ↪ <strong className="text-[var(--kn-text-primary)]">{replyTargetComment.authorName}</strong>さんへ返信中
                    </span>
                    <button
                      type="button"
                      aria-label="返信をキャンセル"
                      onClick={() => setReplyTargetComment(null)}
                      className="text-[var(--kn-text-secondary)] font-bold px-1.5 py-0.5"
                    >
                      ✕
                    </button>
                  </div>
                )}
                <div className="px-3.5 pt-2.5 pb-[calc(0.625rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-3 flex items-center gap-2">
                  <UserAvatar doodleIdx={myDoodleIdx} customPhotoUrl={myAvatarUrl} sizeClass="w-8 h-8 shrink-0" />
                  <div className="flex-1 flex items-center gap-1.5 bg-[#F4F4F5] focus-within:bg-[#FFFFFF] focus-within:ring-[1.5px] focus-within:ring-[#111111] rounded-full px-3.5 py-1.5 transition">
                    <input
                      type="text"
                      maxLength={140}
                      autoFocus
                      value={commentDraft}
                      onChange={(e) => setCommentDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && commentDraft.trim()) {
                          e.preventDefault();
                          handleAddComment(commentSheetPost.id);
                        }
                      }}
                      placeholder={
                        replyTargetComment?.postId === commentSheetPost.id
                          ? `${replyTargetComment.authorName}さんへ返信...`
                          : `${commentSheetPost.authorName}さんへコメントを追加...`
                      }
                      className="flex-1 min-w-0 bg-transparent text-[12px] text-[#111111] placeholder:text-[#71717A] outline-none"
                    />
                    <button
                      type="button"
                      disabled={!commentDraft.trim()}
                      onClick={() => handleAddComment(commentSheetPost.id)}
                      className="px-3 py-1 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold shrink-0 disabled:opacity-35 smooth-tap"
                    >
                      投稿
                    </button>
                  </div>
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
