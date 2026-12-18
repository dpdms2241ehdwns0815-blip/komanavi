'use client';

import { useDraftText } from '@/hooks/useDraftText';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CampusFollowListSheet } from '@/components/koma/CampusFollowListSheet';
import {
  fetchFollowSummaryRemote,
  toggleCampusFollowRemote,
  type CampusFollowSummary,
  type FollowListKind,
} from '@/lib/campusFollowService';
import Image from 'next/image';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { useDelayedLoading } from '@/hooks/useDelayedLoading';
import { useProgressiveList, useVirtualListWindow } from '@/hooks/useProgressiveList';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { cleanSearchInput } from '@/lib/searchInput';
import { useChatClockTick } from '@/lib/useChatFloatingDate';
import {
  FEED_FILTERS,
  type FeedFilter,
  resolveCurrentFreePeriodSlot,
  scoreRecommendedFeedPost,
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
  toggleLiveCampusFeedBookmark,
  toggleLiveCampusFeedLike,
  updateLiveCampusFeedPost,
  uploadCampusFeedImage,
} from '@/lib/campusFeedService';
import { fetchPublicUsersByIds } from '@/lib/komanaviService';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { InlineBodyComposer, type InlineBodyComposerHandle } from '@/components/InlineBodyComposer';
import { InlineRichBody } from '@/components/InlineRichBody';
import { useImageUploadPreview } from '@/hooks/useImageUploadPreview';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import {
  applyInlineImageInsertionToBody,
  formatInlineBodyPreviewText,
  hasInlineImageMarkers,
  parseInlineBodySegments,
  remapInlineBodyMarkers,
  stripInlineImageMarkers,
} from '@/lib/inlineBodyImages';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { hapticLight } from '@/lib/haptics';
import { useCommunitySwipe } from './useCommunitySwipe';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { useDismissOnOutside } from '@/lib/useDismissOnOutside';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { TossActionPopup } from '@/components/TossActionPopup';
import { KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { UserAvatar } from '@/components/UserAvatar';
import { KomaAvatarLightbox } from '@/components/koma/KomaAvatarLightbox';
import { PhotoLightbox } from '@/components/PhotoLightbox';
import { CachedNativeImg, CachedNextImage } from '@/components/CachedImage';
import { prefetchPublicImages } from '@/lib/media/publicImageCache';
import {
  resolveKomaMemberAvatar as resolveFeedAvatar,
  type KomaAvatarPeerHint,
} from '@/components/koma/komaShared';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { CampusInstagramFeedOverlays } from '@/components/koma/CampusInstagramFeedOverlays';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import type { KomaPhotoItem, KomaProfile, KomaPurposeBadge, TimetableCourse, UniversityName } from '@/types/komanavi';
import { getClassHours } from '@/data/classHours';
import type { CampusGroupRoom } from '@/lib/campusGroups';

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

function renderFeedPostText(caption: string) {
  const divider = caption.indexOf('\n\n');
  if (divider <= 0) return <>{caption}</>;
  const title = caption.slice(0, divider).trim();
  const body = caption.slice(divider + 2).trim();
  if (!title || title.length > 80 || !body) return <>{caption}</>;
  return <><strong className="block mb-1 text-[16px] font-bold leading-[1.5]">{title}</strong><span>{body}</span></>;
}

interface CampusInstagramFeedProps {
  onSwipeToTalk: () => void;
  catFilter: FeedFilter;
  setCatFilter: (filter: FeedFilter) => void;
  renderMyChrome: (close: () => void, part?: 'all' | 'header' | 'nav') => React.ReactNode;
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
  myCourses?: TimetableCourse[];
  myGroupRooms?: CampusGroupRoom[];
  blockedUserIds?: string[];
  onBlockUser?: (profileId: string, name: string) => Promise<void> | void;
  onUnblockUser?: (profileId: string) => Promise<boolean | void> | boolean | void;
  followingIds?: string[];
  onToggleFollow?: (targetUserId: string) => Promise<void> | void;
  onRequireAuthGate?: (reasonText: string, title?: string) => void;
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
  onMyProfileClosed?: () => void;
  onOpenLinkedGroup?: (groupId: string) => void;
  onToast?: (msg: string) => void;
  resetSignal?: number;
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
  peerHints,
  nowMs,
  onReply,
  onOpenAuthorProfile,
}: {
  post: CampusFeedPost;
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl: string | null;
  peerHints?: readonly KomaAvatarPeerHint[];
  nowMs?: number;
  onReply: (commentId: string, parentId: string, authorName: string) => void;
  onOpenAuthorProfile?: (comment: CampusFeedPost['comments'][number]) => void;
}) {
  if (post.comments.length === 0) {
    return (
      <div className="py-12 text-center">
        <div className="text-[13px] font-semibold text-[var(--kn-text-secondary)]">まだコメントがありません</div>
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
    const commentAv = resolveFeedAvatar(
      c.authorName,
      myName,
      myDoodleIdx,
      myAvatarUrl,
      peerHints,
      { id: c.authorId, doodleIdx: c.authorDoodleIdx, avatarUrl: c.authorAvatarUrl }
    );
    const canOpenProfile = Boolean(onOpenAuthorProfile && (c.authorId || c.authorName));
    return (
      <div key={c.id} className="flex items-start gap-2.5">
        {canOpenProfile ? (
          <button
            type="button"
            onClick={() => onOpenAuthorProfile?.(c)}
            aria-label={`${c.authorName}のプロフィールを開く`}
            className="shrink-0 mt-0.5 rounded-full smooth-tap"
          >
            <UserAvatar
              doodleIdx={commentAv.doodleIdx}
              customPhotoUrl={commentAv.photoUrl}
              sizeClass={isReply ? 'w-6 h-6 shrink-0' : 'w-7 h-7 shrink-0'}
            />
          </button>
        ) : (
          <UserAvatar
            doodleIdx={commentAv.doodleIdx}
            customPhotoUrl={commentAv.photoUrl}
            sizeClass={isReply ? 'w-6 h-6 shrink-0 mt-0.5' : 'w-7 h-7 shrink-0 mt-0.5'}
          />
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            {canOpenProfile ? (
              <button
                type="button"
                onClick={() => onOpenAuthorProfile?.(c)}
                className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate hover:underline text-left"
              >
                {c.authorName}
              </button>
            ) : (
              <span className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate">{c.authorName}</span>
            )}
            <span className="text-[11px] text-[var(--kn-text-secondary)] shrink-0">{c.authorMeta}</span>
            <span className="text-[11px] text-[var(--kn-text-muted)] ml-auto shrink-0">
              {formatNoticeRelativeDate(c.createdAtIso || c.time, { now: nowMs })}
            </span>
          </div>
          <p className="text-[13px] text-ink-primary leading-relaxed break-words mt-0.5">
            {c.replyToAuthorName && (
              <span className="font-semibold text-brand mr-1">@{c.replyToAuthorName}</span>
            )}
            {c.text}
          </p>
          <button
            type="button"
            onClick={() => onReply(c.id, rootId, c.authorName)}
            className="mt-1 text-[11px] font-semibold text-[var(--kn-text-muted)] hover:text-ink-primary transition-colors smooth-tap"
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
  const photos = React.useMemo(
    () => (post.photoUrls && post.photoUrls.length > 0 ? post.photoUrls : post.photoUrl ? [post.photoUrl] : []),
    [post.photoUrls, post.photoUrl]
  );
  const filterCls = FILTER_CSS[post.filterPreset ?? 'none'];
  React.useEffect(() => {
    if (photos.length > 0) {
      prefetchPublicImages(photos, 8);
    }
  }, [photos]);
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
        className={`relative w-full bg-surface-subtle overflow-hidden select-none cursor-zoom-in ${
          edgeToEdge ? '' : 'aspect-[4/3] rounded-xl'
        }`}
      >
        <div
          ref={trackRef}
          style={{
            width: `${total * 100}%`,
            transform: `translate3d(${-safeIdx * (100 / total)}%, 0, 0)`,
            transition: 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
            willChange: total > 1 ? 'transform' : undefined,
          }}
          className={`flex ${edgeToEdge ? 'items-center' : 'h-full'}`}
        >
          {photos.map((photoSrc, i) => (
            <div
              key={`${photoSrc}-${i}`}
              style={{ width: `${100 / total}%` }}
              className={`relative shrink-0 ${edgeToEdge ? 'flex items-center justify-center' : 'h-full'}`}
            >
              {edgeToEdge ? (
                <CachedNativeImg
                  src={photoSrc}
                  alt={post.caption.slice(0, 24) || 'キャンパス投稿'}
                  decoding="async"
                  className={`w-full h-auto max-h-[78dvh] object-contain pointer-events-none ${filterCls}`}
                />
              ) : (
                <CachedNextImage
                  src={photoSrc}
                  alt={post.caption.slice(0, 24) || 'キャンパス投稿'}
                  fill
                  sizes="(min-width: 640px) 430px, 100vw"
                  className={`object-cover transition-[filter,transform,opacity] pointer-events-none ${filterCls}`}
                />
              )}
            </div>
          ))}
        </div>
        {photos.length > 1 && (
          <>
            <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#191F28]/75 text-white font-num">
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
                className="absolute left-2.5 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-[#FFFFFF]/90 text-ink-primary flex items-center justify-center shadow"
              >
                <CampusIcon name="chevronLeft" className="w-4 h-4" />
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
                className="absolute right-2.5 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-[#FFFFFF]/90 text-ink-primary flex items-center justify-center shadow"
              >
                <CampusIcon name="chevronRight" className="w-4 h-4" />
              </button>
            )}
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
  catFilter,
  setCatFilter,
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
  myCourses = [],
  myGroupRooms = [],
  blockedUserIds = [],
  onBlockUser,
  onUnblockUser,
  followingIds: followingIdsProp,
  onToggleFollow: onToggleFollowProp,
  onRequireAuthGate,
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
  onMyProfileClosed,
  onOpenLinkedGroup,
  onToast,
  resetSignal = 0,
}: CampusInstagramFeedProps) {
  const feedNowMs = useChatClockTick();
  const prevFeedCatRef = useRef(catFilter);
  const [feedCatAnimClass, setFeedCatAnimClass] = useState<'koma-subtab-enter-right' | 'koma-subtab-enter-left' | ''>('');
  useEffect(() => {
    if (prevFeedCatRef.current !== catFilter) {
      const prevIdx = FEED_FILTERS.indexOf(prevFeedCatRef.current as typeof FEED_FILTERS[number]);
      const nextIdx = FEED_FILTERS.indexOf(catFilter as typeof FEED_FILTERS[number]);
      setFeedCatAnimClass(
        nextIdx !== -1 && prevIdx !== -1 && nextIdx < prevIdx
          ? 'koma-subtab-enter-left'
          : 'koma-subtab-enter-right'
      );
      prevFeedCatRef.current = catFilter;
    }
  }, [catFilter]);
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

  useEffect(() => {
    const selected = feedRef.current?.querySelector<HTMLElement>('.kn-topics [aria-pressed=true]');
    if (selected?.parentElement) {
      const strip = selected.parentElement;
      strip.scrollLeft += selected.getBoundingClientRect().left - strip.getBoundingClientRect().left - (strip.clientWidth - selected.offsetWidth) / 2;
    }
  }, [catFilter, isActive]);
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
    const onScroll = () => {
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
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, []);
  const [searchQuery, setSearchQuery] = useState('');
  useEffect(() => { if (!searchOpen) setSearchQuery(''); }, [searchOpen]);
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);
  const [activeSpotFilter, setActiveSpotFilter] = useState<string | null>(null);
  useEffect(() => {
    if (!resetSignal) return;
    setSearchQuery('');
    setActiveTagFilter(null);
    setActiveSpotFilter(null);
  }, [resetSignal]);
  const [slideIndices, setSlideIndices] = useState<Record<string, number>>({});
  const topicDrag = useHorizontalDragScroll();
  const [postMenuId, setPostMenuId] = useState<string | null>(null);
  useDismissOnOutside(Boolean(postMenuId), () => setPostMenuId(null), {
    ignoreSelectors: ['[data-feed-menu]'],
    dismissOnScroll: true,
  });
  const resetFeedPosition = () => {
    setPostMenuId(null);
    feedRef.current?.closest('[data-campus-feed-scroll]')?.scrollTo({ top: 0 });
  };
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);

  // Composer Modal (Backdrop close + top-right X button only; zero top-left Cancel / top-right Share)
  const [composerOpen, setComposerOpen] = useState(false);
  const newCategory: CampusFeedCategory = '日常・スナップ';
  const draftScope = 'komanavi.feed.' + (userId || 'local') + '.' + uni;
  const [newCaption, setNewCaption] = useDraftText(draftScope && draftScope + '.newCaption');
  const [newSpot, setNewSpot] = useDraftText(draftScope && draftScope + '.newSpot');
  const [newTagsText, setNewTagsText] = useDraftText(draftScope && draftScope + '.newTagsText');
  const [sharedGroupDraft, setSharedGroupDraft] = useState<{ id: string; title: string; category: string } | null>(null);
  const [shareFreePeriod, setShareFreePeriod] = useState(true);
  const [composeTool, setComposeTool] = useState<'spot' | 'tags' | 'group' | null>(null);
  const currentFreePeriod = useMemo(
    () =>
      resolveCurrentFreePeriodSlot({
        courses: myCourses,
        classHours: getClassHours(uni, myFaculty),
        nowMs: feedNowMs,
      }),
    [myCourses, uni, myFaculty, feedNowMs]
  );
  const eligibleGroupRooms = useMemo(
    () => myGroupRooms.filter((room) => !room.archived && (room.joined || room.isHost)),
    [myGroupRooms]
  );
  const photoInput = useRef<HTMLInputElement>(null);
  const spotInput = useRef<HTMLInputElement>(null);
  const tagsInput = useRef<HTMLInputElement>(null);
  const feedInlineComposerRef = useRef<InlineBodyComposerHandle | null>(null);
  const [newPhotos, setNewPhotos] = useState<string[]>([]);
  const newPhotosRef = useRef<string[]>(newPhotos);
  newPhotosRef.current = newPhotos;
  const [photosUploading, setPhotosUploading] = useState(false);
  const [newFilter, setNewFilter] = useState<PhotoFilterPreset>('none');
  const [composerError, setComposerError] = useState<string | null>(null);
  const {
    imagePreviewTask,
    openImagePreview,
    closeImagePreview,
    confirmImagePreview,
  } = useImageUploadPreview((msg) => {
    setComposerError(msg);
    onToast?.(msg);
  });

  // Post detail and photo viewer
  const [detailPostId, setDetailPostId] = useState<string | null>(null);
  const [fullscreenMedia, setFullscreenMedia] = useState<{ post: CampusFeedPost; index: number } | null>(null);

  // Comment sheet and nested replies
  const [commentSheetPostId, setCommentSheetPostId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [replyTargetComment, setReplyTargetComment] = useState<{
    postId: string;
    commentId: string;
    parentId: string;
    authorName: string;
  } | null>(null);
  useEffect(() => {
    setCommentDraft('');
    setReplyTargetComment(null);
  }, [commentSheetPostId]);
  const commentSheet = useExpandableSheet({
    onClose: () => {
      setReplyTargetComment(null);
      setCommentSheetPostId(null);
    },
  });
  const composerSheet = useExpandableSheet({ onClose: () => setComposerOpen(false) });
  const iceSheet = useExpandableSheet({ onClose: () => setIcebreakerTarget(null) });
  const blockedListSheet = useExpandableSheet({ onClose: () => setBlockedListOpen(false) });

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
      avatarUrl: myAvatarUrl ?? myPhotos.find((p) => Boolean(p.customUrl))?.customUrl ?? null,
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
  const handledSavedSignalRef = useRef(0);
  useEffect(() => {
    if (!savedSignal || handledSavedSignalRef.current === savedSignal) return;
    handledSavedSignalRef.current = savedSignal;
    setProfileTarget(null);
    setCatFilter('保存済み');
    setActiveTagFilter(null);
    setActiveSpotFilter(null);
  }, [savedSignal, setCatFilter]);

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

  const [icebreakerTarget, setIcebreakerTarget] = useState<{ authorId: string; authorName: string } | null>(null);
  const [iceMessage, setIceMessage] = useState('');
  const [iceError, setIceError] = useState<string | null>(null);

  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editCaption, setEditCaption] = useState('');
  const [editSpotLabel, setEditSpotLabel] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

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
    let refreshTimer: number | null = null;
    const scheduleRefresh = () => {
      if (controller.signal.aborted) return;
      if (refreshTimer !== null && typeof window !== 'undefined') {
        window.clearTimeout(refreshTimer);
      }
      if (typeof window !== 'undefined') {
        refreshTimer = window.setTimeout(() => {
          refreshTimer = null;
          if (!controller.signal.aborted) {
            void loadFeedPosts(controller.signal);
          }
        }, 350);
      } else {
        void loadFeedPosts(controller.signal);
      }
    };
    const channel = client
      .channel(`komanavi-campus-feed-${uni}-${userId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'campus_feed_posts' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'campus_feed_comments' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'campus_feed_likes' }, scheduleRefresh)
      .subscribe();
    return () => {
      controller.abort();
      if (refreshTimer !== null && typeof window !== 'undefined') {
        window.clearTimeout(refreshTimer);
      }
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
    tags: string[] = [],
    authorBio?: string
  ): KomaProfileTarget => {
    const matched = komaProfiles.find(
      (kp) => kp.id === peerId || kp.name.trim() === peerName.trim()
    );
    const peerPhotos = matched?.photos ?? [];
    const primaryPhoto = matched?.avatarUrl ?? peerPhotos.find((p) => Boolean(p.customUrl))?.customUrl ?? avatarUrl ?? null;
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
      bio: authorBio?.trim() || matched?.specs.bio || '',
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
      avatarUrl: myAvatarUrl ?? myPhotos.find((p) => Boolean(p.customUrl))?.customUrl ?? null,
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
      setComposerOpen(false); setComposeTool(null);
      setDetailPostId(null);
      setFullscreenMedia(null);
      setCommentSheetPostId(null);
      setProfileTarget(null);
      setProfileAvatarPreviewOpen(false);
      setIcebreakerTarget(null);
      setPendingConfirm(null);
    }
  }, [externalCloseModalsSignal]);

  const wasMyProfileOpenRef = useRef(false);
  const onMyProfileClosedRef = useRef(onMyProfileClosed);
  onMyProfileClosedRef.current = onMyProfileClosed;
  useEffect(() => {
    const isMyOpen = Boolean(profileTarget?.isMe);
    if (wasMyProfileOpenRef.current && !isMyOpen) {
      onMyProfileClosedRef.current?.();
    }
    wasMyProfileOpenRef.current = isMyOpen;
    if (!profileTarget) {
      setProfileAvatarPreviewOpen(false);
      stopProfileVoice();
    }
  }, [profileTarget]);

  useOverlayLock(composerOpen, () => setComposerOpen(false));
  useOverlayLock(Boolean(detailPostId), () => setDetailPostId(null));
  useOverlayLock(Boolean(fullscreenMedia), () => setFullscreenMedia(null));
  useSystemBarOverride(
    Boolean(fullscreenMedia),
    { topColor: '#000000', bottomColor: '#000000', dark: true },
    { topColor: '#000000', bottomColor: '#000000', dark: true }
  );
  useOverlayLock(Boolean(commentSheetPostId), () => setCommentSheetPostId(null));
  const [blockedListOpen, setBlockedListOpen] = useState(false);
  useOverlayLock(Boolean(postMenuId), () => setPostMenuId(null));
  useOverlayLock(blockedListOpen, () => setBlockedListOpen(false));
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
    setIceMessage('');
    setIceError(null);
    setIcebreakerTarget({ authorId, authorName });
  };

  const enrichPeerProfileTarget = (peerId: string) => {
    if (!isRemoteFeed || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(peerId)) return;
    void fetchPublicUsersByIds([peerId])
      .then((rows) => {
        const fetched = rows[0];
        if (!fetched) return;
        const nextDoodleIdx =
          typeof fetched.doodle_no === 'number' && Number.isFinite(fetched.doodle_no)
            ? Math.max(0, Math.min(34, Math.round(fetched.doodle_no) - 1))
            : undefined;
        setProfileTarget((prev) =>
          prev && prev.userId === peerId
            ? {
                ...prev,
                name: fetched.nickname || prev.name,
                faculty: fetched.faculty || prev.faculty,
                year: fetched.grade || prev.year,
                ...(typeof nextDoodleIdx === 'number' && !prev.avatarUrl ? { doodleIdx: nextDoodleIdx } : {}),
                avatarUrl: prev.avatarUrl || fetched.custom_photo_key || null,
              }
            : prev
        );
      })
      .catch(() => {
        // ignore optional profile enrichment failure
      });
  };

  const openPeerProfile = (post: CampusFeedPost) => {
    if (post.authorId === userId) {
      openMyProfile();
      return;
    }
    setProfileTab('grid');
    setProfileAvatarPhotoIdx(0);
    const target = buildPeerProfileTarget(
      post.authorId,
      post.authorName,
      post.authorFaculty,
      post.authorYear,
      post.authorDoodleIdx ?? 0,
      post.authorAvatarUrl ?? null,
      post.authorLifeStyle,
      post.tags,
      post.authorBio
    );
    setProfileTarget(target);
    if (!target.avatarUrl || target.faculty === '在学生') {
      enrichPeerProfileTarget(post.authorId);
    }
  };

  const openCommenterProfile = (comment: CampusFeedPost['comments'][number]) => {
    const peerId = comment.authorId?.trim();
    if (peerId && peerId === userId) {
      openMyProfile();
      return;
    }
    if (!peerId && comment.authorName.trim() === myName.trim()) {
      openMyProfile();
      return;
    }
    const existingPost = posts.find(
      (p) => (peerId && p.authorId === peerId) || p.authorName.trim() === comment.authorName.trim()
    );
    if (existingPost) {
      setCommentSheetPostId(null);
      setDetailPostId(null);
      openPeerProfile(existingPost);
      return;
    }
    const targetId = peerId || comment.authorName;
    setCommentSheetPostId(null);
    setDetailPostId(null);
    setProfileTab('grid');
    setProfileAvatarPhotoIdx(0);
    const target = buildPeerProfileTarget(
      targetId,
      comment.authorName,
      comment.authorMeta || '在学生',
      '',
      comment.authorDoodleIdx ?? 0,
      comment.authorAvatarUrl ?? null
    );
    setProfileTarget(target);
    enrichPeerProfileTarget(targetId);
  };

  const directoryPeople = useMemo<KomaProfileTarget[]>(() => {
    const map = new Map<string, KomaProfileTarget>();
    map.set(userId, {
      userId,
      name: myName.trim() || 'あなた',
      faculty: myFaculty || '在学生',
      year: myYear || '',
      doodleIdx: myDoodleIdx,
      avatarUrl: myAvatarUrl ?? myPhotos.find((p) => Boolean(p.customUrl))?.customUrl ?? null,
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
            p.tags,
            p.authorBio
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

  const blockedUserSet = useMemo(() => new Set(blockedUserIds), [blockedUserIds]);
  const blockedAuthorNames = useMemo(() => {
    const names = new Set<string>();
    for (const kp of komaProfiles) {
      if (blockedUserSet.has(kp.id) && kp.name.trim()) names.add(kp.name.trim());
    }
    for (const p of posts) {
      if (blockedUserSet.has(p.authorId) && p.authorName.trim()) names.add(p.authorName.trim());
    }
    return names;
  }, [blockedUserSet, komaProfiles, posts]);
  const [localFollowingIds, setLocalFollowingIds] = useState<string[]>([]);
  const activeFollowingIds = followingIdsProp ?? localFollowingIds;
  const followingSet = useMemo(() => new Set(activeFollowingIds), [activeFollowingIds]);
  const [followSheetState, setFollowSheetState] = useState<{
    open: boolean;
    targetUserId: string | null;
    targetName: string;
    kind: FollowListKind;
  }>({ open: false, targetUserId: null, targetName: '', kind: 'following' });
  const [profileFollowSummary, setProfileFollowSummary] = useState<CampusFollowSummary | null>(null);

  useEffect(() => {
    const targetId = profileTarget?.userId;
    if (!targetId) {
      setProfileFollowSummary(null);
      return;
    }
    let cancelled = false;
    void fetchFollowSummaryRemote(targetId, { isGuest, isSelf: Boolean(profileTarget?.isMe) }).then((summary) => {
      if (!cancelled) setProfileFollowSummary(summary);
    });
    return () => {
      cancelled = true;
    };
  }, [profileTarget?.userId, profileTarget?.isMe, isGuest, activeFollowingIds.length]);

  const knownFollowUsers = useMemo(() => {
    const byId = new Map<
      string,
      { id: string; nickname: string; avatarUrl?: string | null; doodleIdx?: number; faculty?: string; grade?: string }
    >();
    for (const kp of komaProfiles) {
      if (!kp.id) continue;
      byId.set(kp.id, {
        id: kp.id,
        nickname: kp.name,
        avatarUrl: kp.avatarUrl ?? null,
        doodleIdx: kp.doodleIdx,
        faculty: kp.faculty,
        grade: kp.ageOrYear,
      });
    }
    for (const p of posts) {
      if (!p.authorId || byId.has(p.authorId)) continue;
      byId.set(p.authorId, {
        id: p.authorId,
        nickname: p.authorName,
        avatarUrl: p.authorAvatarUrl ?? null,
        doodleIdx: p.authorDoodleIdx,
        faculty: p.authorFaculty,
        grade: p.authorYear,
      });
    }
    return Array.from(byId.values());
  }, [komaProfiles, posts]);

  const feedPeerHints = useMemo<KomaAvatarPeerHint[]>(() => {
    const hints: KomaAvatarPeerHint[] = [];
    for (const kp of komaProfiles) {
      hints.push({
        id: kp.id,
        name: kp.name,
        doodleIdx: kp.doodleIdx,
        avatarUrl: kp.avatarUrl ?? kp.photos.find((ph) => Boolean(ph.customUrl))?.customUrl ?? null,
      });
    }
    for (const p of posts) {
      if (p.authorAvatarUrl || typeof p.authorDoodleIdx === 'number') {
        hints.push({
          id: p.authorId,
          name: p.authorName,
          doodleIdx: p.authorDoodleIdx,
          avatarUrl: p.authorAvatarUrl ?? null,
        });
      }
      for (const c of p.comments) {
        if (c.authorAvatarUrl || typeof c.authorDoodleIdx === 'number') {
          hints.push({
            id: c.authorId,
            name: c.authorName,
            doodleIdx: c.authorDoodleIdx,
            avatarUrl: c.authorAvatarUrl ?? null,
          });
        }
      }
    }
    return hints;
  }, [komaProfiles, posts]);

  const handleToggleFollowUser = useCallback(
    async (targetUserId: string) => {
      if (!targetUserId || targetUserId === userId) return;
      if (isGuest) {
        onRequireAuthGate?.('フォローするには在学生認証が必要です', 'ログインしてフォロー');
        return;
      }
      if (onToggleFollowProp) {
        await onToggleFollowProp(targetUserId);
        return;
      }
      const wasFollowing = followingSet.has(targetUserId);
      setLocalFollowingIds((prev) =>
        wasFollowing ? prev.filter((id) => id !== targetUserId) : [...prev, targetUserId]
      );
      const res = await toggleCampusFollowRemote(targetUserId, { isGuest });
      if (!res.ok) {
        setLocalFollowingIds((prev) =>
          wasFollowing ? [...prev, targetUserId] : prev.filter((id) => id !== targetUserId)
        );
        onToast?.('フォローを更新できませんでした');
      }
    },
    [userId, isGuest, onRequireAuthGate, onToggleFollowProp, followingSet, onToast]
  );

  const visiblePosts = useMemo(() => {
    let base = posts.filter((p) => !p.hiddenByMe && (p.reportCount ?? 0) < 3 && !blockedUserSet.has(p.authorId));
    if (catFilter === 'フォロー中') {
      base = base.filter((p) => followingSet.has(p.authorId));
    } else if (catFilter === '保存済み') {
      base = base.filter((p) => p.bookmarked);
    } else if (catFilter === 'おすすめ') {
      base = [...base].sort(
        (a, b) =>
          scoreRecommendedFeedPost(b, followingSet, feedNowMs) -
          scoreRecommendedFeedPost(a, followingSet, feedNowMs)
      );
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
  }, [posts, catFilter, activeTagFilter, activeSpotFilter, searchQuery, blockedUserSet, followingSet, feedNowMs]);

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
    if (!isRemoteFeed || preserveQaDemoFeed) {
      saveCampusFeedPosts(
        uni,
        isRemoteFeed ? next.filter((p) => !/^[0-9a-f-]{36}$/i.test(p.id)) : next
      );
    }
  };

  const toggleLike = (postId: string) => {
    void hapticLight();
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    const prevLiked = Boolean(target.likedByMe);
    const prevCount = typeof target.likeCount === 'number' ? target.likeCount : 0;
    const nextLiked = !prevLiked;
    const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId ? { ...p, likedByMe: nextLiked, likeCount: nextCount } : p
      )
    );
    if (isRemoteFeed && /^[0-9a-f-]{36}$/i.test(postId)) {
      void toggleLiveCampusFeedLike(postId)
        .then((res) => {
          setPosts((prev) =>
            prev.map((p) =>
              p.id === postId
                ? { ...p, likedByMe: res.likedByMe, likeCount: res.likeCount }
                : p
            )
          );
        })
        .catch((err) => {
          setPosts((prev) =>
            prev.map((p) =>
              p.id === postId ? { ...p, likedByMe: prevLiked, likeCount: prevCount } : p
            )
          );
          onToast?.(campusFeedError(err));
        });
    }
  };

  const toggleBookmark = (postId: string, _silent = false) => {
    void hapticLight();
    const prevPost = posts.find((p) => p.id === postId);
    const prevSaved = Boolean(prevPost?.bookmarked);
    const nextSavedState = !prevSaved;
    const next = posts.map((p) => (p.id === postId ? { ...p, bookmarked: nextSavedState } : p));
    persistPosts(next);
    const syncPrefs = (saved: boolean) => {
      const prefs = loadPersonalFeedPrefs(userId);
      const bookmarkedIds = saved
        ? Array.from(new Set([...prefs.bookmarkedIds, postId]))
        : prefs.bookmarkedIds.filter((id) => id !== postId);
      savePersonalFeedPrefs(userId, { ...prefs, bookmarkedIds });
    };
    if (isRemoteFeed) {
      syncPrefs(nextSavedState);
      if (/^[0-9a-f-]{36}$/i.test(postId)) {
        void toggleLiveCampusFeedBookmark(postId)
          .then((confirmed) => {
            syncPrefs(confirmed);
            setPosts((prev) =>
              prev.map((p) => (p.id === postId ? { ...p, bookmarked: confirmed } : p))
            );
          })
          .catch((err) => {
            syncPrefs(prevSaved);
            setPosts((prev) =>
              prev.map((p) => (p.id === postId ? { ...p, bookmarked: prevSaved } : p))
            );
            onToast?.(campusFeedError(err));
          });
      }
    }
  };

  const openEditPostModal = (post: CampusFeedPost) => {
    setEditingPostId(post.id);
    setEditCaption(post.caption);
    setEditSpotLabel(post.spotLabel ?? '');
    setEditError(null);
  };

  const handleSaveEditPost = async () => {
    if (!editingPostId || editSaving) return;
    const trimmed = editCaption.trim();
    if (!trimmed || trimmed.length > 500) {
      setEditError('本文は1〜500文字で入力してください。');
      return;
    }
    const safety = checkCampusFeedSafety(trimmed);
    if (!safety.ok) {
      setEditError(safety.error);
      return;
    }
    const spot = editSpotLabel.trim().slice(0, 40) || undefined;
    if (isRemoteFeed && /^[0-9a-f-]{36}$/i.test(editingPostId)) {
      setEditSaving(true);
      setEditError(null);
      try {
        const updated = await updateLiveCampusFeedPost(editingPostId, {
          caption: trimmed,
          spotLabel: spot ?? '',
        });
        setPosts((prev) =>
          prev.map((p) =>
            p.id === editingPostId
              ? { ...p, caption: updated.caption, spotLabel: updated.spotLabel }
              : p
          )
        );
        setEditingPostId(null);
        onToast?.('投稿を更新しました');
      } catch (err) {
        setEditError(campusFeedError(err));
      } finally {
        setEditSaving(false);
      }
      return;
    }
    const updatedPosts = posts.map((p) =>
      p.id === editingPostId ? { ...p, caption: trimmed, spotLabel: spot } : p
    );
    persistPosts(updatedPosts);
    setEditingPostId(null);
    onToast?.('投稿を更新しました');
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
    if (detailPostId === postId) setDetailPostId(null);
  };

  const handleReportPost = (postId: string) => {
    persistPosts(
      posts.map((p) => {
        if (p.id !== postId) return p;
        const nextCount = (p.reportCount ?? 0) + 1;
        return { ...p, hiddenByMe: true, reportCount: nextCount };
      })
    );
    if (isRemoteFeed) {
      const prefs = loadPersonalFeedPrefs(userId);
      savePersonalFeedPrefs(userId, {
        ...prefs,
        hiddenIds: Array.from(new Set([...prefs.hiddenIds, postId])),
      });
      if (isUuid && /^[0-9a-f-]{36}$/i.test(postId)) {
        void reportLiveCampusFeedPost(postId)
          .then((res) => {
            persistPosts(
              posts.map((p) =>
                p.id === postId
                  ? { ...p, hiddenByMe: true, reportCount: res.reportCount }
                  : p
              )
            );
            onToast?.(
              res.isBlinded
                ? '通報が3件に達したため、この投稿を自動非表示にしました。'
                : '投稿を通報しました。運営が確認します。'
            );
          })
          .catch((error) => {
            onToast?.(campusFeedError(error));
          });
      }
    } else {
      onToast?.('投稿を通報しました。');
    }
    setPostMenuId(null);
    if (detailPostId === postId) setDetailPostId(null);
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
  };

  const handleComposerPhotos = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, Math.max(0, 4 - newPhotos.length));
    e.target.value = '';
    if (files.length === 0) return;
    setComposerError(null);
    const cursorSnapshot = feedInlineComposerRef.current?.getCursorSnapshot() ?? null;
    void openImagePreview(
      files,
      async (editedFiles) => {
        setPhotosUploading(true);
        setComposerError(null);
        try {
          const results = await Promise.all(
            editedFiles.map((file) =>
              uploadCampusFeedImage(file, userId, isRemoteFeed, {
                label: '写真',
                pathPrefix: 'feed_photo',
              })
            )
          );
          const loaded: string[] = [];
          let firstError: string | null = null;
          for (const res of results) {
            if (res.ok) loaded.push(res.url);
            else if (!firstError) firstError = res.error;
          }
          if (loaded.length > 0) {
            const prevPhotos = newPhotosRef.current;
            const nextPhotos = [...prevPhotos, ...loaded].slice(0, 4);
            const insertedKeys = nextPhotos.slice(prevPhotos.length);
            setNewPhotos(nextPhotos);
            if (insertedKeys.length > 0) {
              setNewCaption((prevCaption) =>
                applyInlineImageInsertionToBody({
                  currentBody: prevCaption,
                  prevKeys: prevPhotos,
                  nextKeys: nextPhotos,
                  insertedKeys,
                  cursorSnapshot,
                })
              );
            }
          }
          if (firstError) {
            setComposerError(firstError);
            onToast?.(firstError);
          }
        } finally {
          setPhotosUploading(false);
        }
      },
      {
        title: '写真の調整',
        defaultAspect: 'original',
        defaultMaxSide: 1600,
      }
    );
  };

  const handlePublishPost = async () => {
    if (publishingRef.current) return;
    const parsedTags = newTagsText
      .split(/[,、\s#]+/)
      .map((t) => t.trim())
      .filter((t, i, values) => t.length >= 2 && values.indexOf(t) === i)
      .slice(0, 6);

    const captionText = newCaption.trim();
    const check = validateCampusFeedPostDraft({
      caption: captionText,
      hasPhoto: newPhotos.length > 0,
      category: newCategory,
      tags: parsedTags,
      maxLength: 140,
    });
    if (!check.ok) {
      setComposerError(check.error);
      return;
    }

    const linkedRoom = sharedGroupDraft;
    const activeFreePeriodLabel = currentFreePeriod && shareFreePeriod ? currentFreePeriod.label : undefined;

    const resolvedScene: CampusFeedPost['photoScene'] = 'sunset_walk';

    const resolvedTags = Array.from(new Set(parsedTags));

    if (isRemoteFeed) {
      const draftCaption = newCaption;
      const draftSpot = newSpot;
      const draftTagsText = newTagsText;
      const draftPhotos = [...newPhotos];
      const draftFilter = newFilter;
      const draftShareFreePeriod = shareFreePeriod;
      const tempPostId = `feed_temp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const optimisticPost: CampusFeedPost = {
        id: tempPostId,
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
        caption: captionText,
        photoUrl: draftPhotos[0],
        photoUrls: draftPhotos.length > 0 ? draftPhotos : undefined,
        filterPreset: draftFilter,
        photoScene: resolvedScene,
        spotLabel: draftSpot.trim() || undefined,
        ...(activeFreePeriodLabel ? { freePeriodLabel: activeFreePeriodLabel } : {}),
        linkedGroupId: linkedRoom?.id,
        linkedGroupTitle: linkedRoom?.title,
        tags: resolvedTags,
        createdAt: 'たった今',
        createdAtIso: new Date().toISOString(),
        comments: [],
      };
      setPosts((prev) => [optimisticPost, ...prev]);
      setComposerOpen(false); setComposeTool(null);
      setNewCaption('');
      setNewSpot('');
      setNewTagsText('');
      setSharedGroupDraft(null);
      setShareFreePeriod(true);
      setNewPhotos([]);
      setNewFilter('none');
      setComposerError(null);
      publishingRef.current = true;
      setPublishing(true);
      void createLiveCampusFeedPost(uni, {
        category: newCategory,
        caption: captionText,
        photoUrls: draftPhotos,
        filterPreset: draftFilter,
        photoScene: resolvedScene,
        spotLabel: draftSpot.trim() || undefined,
        ...(activeFreePeriodLabel ? { freePeriodLabel: activeFreePeriodLabel } : {}),
        linkedGroupId: linkedRoom?.id,
        tags: resolvedTags,
      })
        .then((created) => {
          setPosts((prev) => {
            const withoutTempOrDup = prev.filter((p) => p.id !== tempPostId && p.id !== created.id);
            return [created, ...withoutTempOrDup];
          });
        })
        .catch((error) => {
          setPosts((prev) => prev.filter((p) => p.id !== tempPostId));
          setNewCaption(draftCaption);
          setNewSpot(draftSpot);
          setNewTagsText(draftTagsText);
          setSharedGroupDraft(linkedRoom);
          setShareFreePeriod(draftShareFreePeriod);
          setNewPhotos(draftPhotos);
          setNewFilter(draftFilter);
          setComposerError(campusFeedError(error));
          onToast?.(campusFeedError(error));
        })
        .finally(() => {
          publishingRef.current = false;
          setPublishing(false);
        });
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
      caption: captionText,
      photoUrl: newPhotos[0],
      photoUrls: newPhotos.length > 0 ? newPhotos : undefined,
      filterPreset: newFilter,
      photoScene: resolvedScene,
      spotLabel: newSpot.trim() || undefined,
      ...(activeFreePeriodLabel ? { freePeriodLabel: activeFreePeriodLabel } : {}),
      linkedGroupId: linkedRoom?.id,
      linkedGroupTitle: linkedRoom?.title,
      tags: resolvedTags,
      createdAt: 'たった今',
      createdAtIso: new Date().toISOString(),
      comments: [],
    };

    persistPosts([created, ...posts]);
    setComposerOpen(false); setComposeTool(null);
    setNewCaption('');
    setNewSpot('');
    setNewTagsText('');
    setSharedGroupDraft(null);
    setShareFreePeriod(true);
    setNewPhotos([]);
    setNewFilter('none');
    setComposerError(null);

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
        const comment = await addLiveCampusFeedComment(postId, text, activeReply?.parentId);
        if (activeReply && !comment.parentCommentId) {
          saveReplyLink(comment.id, activeReply.parentId, activeReply.authorName);
        }
        const enrichedComment =
          activeReply && !comment.parentCommentId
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
                authorId: userId,
                authorName: myName.trim() || 'あなた',
                authorMeta: `${myFaculty ? myFaculty.slice(0, 4) : '在学生'}${myYear ? myYear.slice(0, 2) : ''}`,
                authorDoodleIdx: myDoodleIdx,
                ...(myAvatarUrl ? { authorAvatarUrl: myAvatarUrl } : {}),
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
      message: iceMessage,
      existingRequests: requests,
      todayDateKey: todayKey,
      isMaster: isMasterUser,
    });
    if (!check.ok) {
      setIceError(check.error);
      return;
    }

    const recipient = icebreakerTarget;
    const body = iceMessage.trim();
    setPendingConfirm({
      title: `${recipient.authorName}さんにトークリクエストを送りますか？`,
      message: '承認されるまで相手には1通のリクエストとして届きます。',
      confirmLabel: 'リクエストを送信する',
      onConfirm: () => {
        setPendingConfirm(null);
        const req: CampusIcebreakerRequest = {
          id: `ice_${Date.now()}`,
          targetAuthorId: recipient.authorId,
          targetAuthorName: recipient.authorName,
          purpose: '趣味・サークル',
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
            message: body,
          });
        }
        setIcebreakerTarget(null);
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
    rowRef?: React.RefCallback<HTMLElement> | null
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
    const matchedCommentProfile = lastComment
      ? komaProfiles.find(
          (kp) =>
            (lastComment.authorId && kp.id === lastComment.authorId) ||
            kp.name.trim() === lastComment.authorName.trim()
        )
      : undefined;
    const lastCommentAv = lastComment
      ? resolveFeedAvatar(
          lastComment.authorName,
          myName,
          myDoodleIdx,
          myAvatarUrl,
          feedPeerHints,
          {
            id: lastComment.authorId,
            doodleIdx: matchedCommentProfile?.doodleIdx ?? lastComment.authorDoodleIdx,
            avatarUrl: matchedCommentProfile?.avatarUrl ?? lastComment.authorAvatarUrl,
          }
        )
      : null;

    const openPost = () => {
      setCommentDraft('');
      setReplyTargetComment(null);
      setDetailPostId(post.id);
    };
    const meta = [post.authorFaculty, post.authorYear].filter(Boolean).join(' ');
    const when = formatNoticeRelativeDate(post.createdAtIso || post.createdAt, { now: feedNowMs });

    return (
      <article
        key={post.id}
        ref={rowRef ?? undefined}
        className="komanavi-feed-item bg-[var(--kn-surface)] px-4 text-[var(--kn-text-primary)]"
      >
        <div className={absIdx > 0 ? 'border-t border-[var(--kn-border-subtle)] pt-3 pb-1' : 'pt-3 pb-1'}>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => openPeerProfile(post)}
              aria-label={post.authorName + 'のプロフィール'}
              className="kn-press flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-left">
              <UserAvatar doodleIdx={displayAuthorDoodle} customPhotoUrl={displayAuthorAvatar} sizeClass="h-10 w-10 shrink-0" />
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-bold leading-5">{post.authorName}</span>
                <span className="mt-0.5 flex items-center gap-1 text-xs leading-4 text-[var(--kn-text-muted)]">
                  {meta && <span className="truncate">{meta}</span>}
                  {meta && <span aria-hidden="true">·</span>}
                  <span className="shrink-0">{when}</span>
                  {post.freePeriodLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="shrink-0 font-semibold text-[var(--kn-brand)]">
                        {post.freePeriodLabel}
                      </span>
                    </>
                  )}
                </span>
              </span>
            </button>
            {!isMine && post.authorId && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleToggleFollowUser(post.authorId);
                }}
                className={`px-2.5 py-1 rounded-[12px] text-[11px] font-bold shrink-0 transition-colors smooth-tap ${
                  followingSet.has(post.authorId)
                    ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                    : 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                }`}
              >
                {followingSet.has(post.authorId) ? 'フォロー中' : 'フォロー'}
              </button>
            )}
            <button type="button" data-feed-menu aria-label="投稿メニュー" aria-expanded={postMenuId === post.id}
              onClick={() => setPostMenuId(postMenuId === post.id ? null : post.id)}
              className="kn-press -mx-2 flex h-11 w-10 shrink-0 items-center justify-center gap-[3px] text-[var(--kn-text-muted)]">
              {[0, 1, 2].map(i => <span key={i} className="h-[3px] w-[3px] rounded-full bg-current" />)}
            </button>
          </div>

          {hasPhotos && (
            <div className="mt-3">
              <KomaEditorialVisual
                post={post}
                slideIdx={curSlide}
                onChangeSlide={(next) => setSlideIndices((prev) => ({ ...prev, [post.id]: next }))}
                onOpenFullscreen={(idx) => setFullscreenMedia({ post, index: idx })}
                onDoubleTapSave={() => {
                  if (!post.bookmarked) toggleBookmark(post.id);
                }}
              />
            </div>
          )}
          <button type="button" onClick={() => { if (!window.getSelection()?.toString()) openPost(); }}
            className={`kn-readable block w-full text-left whitespace-pre-wrap [overflow-wrap:anywhere] active:opacity-70 ${
              hasPhotos
                ? 'mt-2.5 text-[15px] leading-[1.6]'
                : 'mt-1.5 py-2.5 text-[16px] leading-[1.8] tracking-[-0.01em] text-[var(--kn-text-primary)]'
            }`}>
            <span className={hasPhotos ? 'line-clamp-4' : 'line-clamp-6'}>{renderFeedPostText(formatInlineBodyPreviewText(post.caption))}</span>
          </button>
          {(post.spotLabel || post.tags.length > 0) && (
            <div className="mt-1 flex flex-wrap gap-x-3 text-[12px] font-medium">
              {post.spotLabel && (
                <button type="button" className="kn-press inline-flex min-h-8 max-w-full items-center gap-1 text-[var(--kn-text-secondary)]"
                  onClick={() => { setActiveSpotFilter(post.spotLabel!); resetFeedPosition(); }}>
                  <CampusIcon name="pin" className="h-4 w-4 shrink-0" />
                  <span className="truncate">{post.spotLabel}</span>
                </button>
              )}
              {post.tags.map(tag => (
                <button type="button" key={tag} className="kn-press min-h-8 max-w-full truncate text-[var(--kn-link)]"
                  onClick={() => { setActiveTagFilter(tag); resetFeedPosition(); }}>#{tag}</button>
              ))}
            </div>
          )}
          {post.linkedGroupId && post.linkedGroupTitle && (
            <button type="button" onClick={() => onOpenLinkedGroup?.(post.linkedGroupId!)}
              className="kn-press mt-2 flex min-h-12 w-full items-center gap-2.5 rounded-xl bg-[var(--kn-surface-subtle)] px-3 py-2 text-left">
              <CampusIcon name="users" className="h-5 w-5 shrink-0 text-[var(--kn-link)]" />
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] font-semibold text-[var(--kn-brand)]">募集 · タップで参加</span>
                <span className="block truncate text-[13px] font-semibold text-[var(--kn-text-primary)]">{post.linkedGroupTitle}</span>
              </span>
              <CampusIcon name="chevronRight" className="h-4 w-4 shrink-0 text-[var(--kn-text-muted)]" />
            </button>
          )}
          <div className="mt-1 flex items-center gap-5 text-[13px] font-medium text-[var(--kn-text-secondary)]">
            <button
              type="button"
              aria-label="いいね"
              aria-pressed={Boolean(post.likedByMe)}
              onClick={() => toggleLike(post.id)}
              className={`kn-press inline-flex h-11 items-center gap-1.5 ${
                post.likedByMe ? 'text-[var(--kn-link)] font-semibold' : ''
              }`}
            >
              <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none">
                <path
                  d="M7 10v11M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill={post.likedByMe ? 'currentColor' : 'none'}
                  fillOpacity={post.likedByMe ? 0.16 : 0}
                />
              </svg>
              <span>いいね</span>
              {(post.likeCount ?? 0) > 0 && <span className="font-num">{post.likeCount}</span>}
            </button>
            <button type="button" className="kn-press inline-flex h-11 items-center gap-1.5"
              onClick={() => {
                setCommentDraft('');
                setReplyTargetComment(null);
                setCommentSheetPostId(post.id);
              }}>
              <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none">
                <path d="M12 3.6c5.5 0 9.35 3.45 9.35 8.1S17.5 19.8 12 19.8c-1.2 0-2.32-.15-3.36-.48L4.7 20.7c-.62.22-1.1-.24-.93-.88l.94-3.57a7.38 7.38 0 0 1-2.06-4.55c0-4.65 3.85-8.1 9.35-8.1Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/>
                <circle cx="9.5" cy="11.8" r="1.18" fill="currentColor"/><circle cx="14.5" cy="11.8" r="1.18" fill="currentColor"/>
              </svg>
              コメント{post.comments.length > 0 && <span className="font-num">{post.comments.length}</span>}
            </button>
            {!isMine && FIRST_RELEASE_FEATURE_FLAGS.enableKomaPersonalRequests && (
              <button type="button" disabled={Boolean(pendingReq)}
                className="kn-press inline-flex h-11 items-center gap-1.5 disabled:text-[var(--kn-text-muted)]"
                onClick={() => openTalkRequestModal(post.authorId, post.authorName)}>
                <CampusIcon name={pendingReq ? 'check' : 'plane'} className="h-[18px] w-[18px]" />
                {pendingReq ? 'リクエスト済' : 'トーク'}
              </button>
            )}
            <button type="button" aria-label="保存" aria-pressed={Boolean(post.bookmarked)}
              onClick={() => toggleBookmark(post.id)}
              className="kn-press -mr-2 ml-auto grid h-11 w-10 place-items-center aria-pressed:text-[var(--kn-link)]">
              <CampusIcon name={post.bookmarked ? 'saved' : 'bookmark'} className="h-5 w-5" />
            </button>
          </div>
          {lastComment && lastCommentAv && (
            <button type="button" onClick={openPost}
              className="kn-press mb-1 flex min-h-9 w-full items-center gap-2 text-left text-[13px] text-[var(--kn-text-secondary)]">
              <UserAvatar doodleIdx={lastCommentAv.doodleIdx} customPhotoUrl={lastCommentAv.photoUrl} sizeClass="h-6 w-6 shrink-0" />
              <span className="max-w-[30%] truncate font-semibold">{lastComment.authorName}</span>
              <span className="min-w-0 flex-1 truncate">{lastComment.text}</span>
              <CampusIcon name="chevronRight" className="h-3.5 w-3.5 shrink-0 text-[var(--kn-text-muted)]" />
            </button>
          )}
        </div>
      </article>
    );
  };

  const overlayValues = {
        FILTER_CSS,
        FeedCommentsThread,
        KomaEditorialVisual,
        activeFollowingIds,
        blockedAuthorNames,
        blockedListOpen,
        blockedListSheet,
        blockedUserIds,
        blockedUserSet,
        closeImagePreview,
        commentDraft,
        commentSheet,
        commentSheetPost,
        composeTool,
        composerError,
        composerOpen,
        composerSheet,
        confirmImagePreview,
        currentFreePeriod,
        detailPost,
        detailPostId,
        editCaption,
        editError,
        editSaving,
        editSpotLabel,
        editingPostId,
        eligibleGroupRooms,
        feedInlineComposerRef,
        feedNowMs,
        feedPeerHints,
        followSheetState,
        followingSet,
        fullscreenMedia,
        handleAddComment,
        handleComposerPhotos,
        handleDeletePost,
        handleHidePost,
        handlePublishPost,
        handleReportPost,
        handleSaveEditPost,
        handleSendIcebreaker,
        handleToggleFollowUser,
        iceError,
        iceMessage,
        iceSheet,
        icebreakerTarget,
        imagePreviewTask,
        isGuest,
        isMasterUser,
        knownFollowUsers,
        komaProfiles,
        myAvatarUrl,
        myDoodleIdx,
        myName,
        myPageSwipe,
        newCaption,
        newFilter,
        newPhotos,
        newPhotosRef,
        newSpot,
        newTagsText,
        onBlockUser,
        onOpenLinkedGroup,
        onOpenProfileSettings,
        onToast,
        onUnblockUser,
        openCommenterProfile,
        openEditPostModal,
        openPeerProfile,
        openTalkRequestModal,
        pendingConfirm,
        photoInput,
        photosUploading,
        postMenuId,
        posts,
        profileAvatarPhotoIdx,
        profileAvatarPreviewOpen,
        profileFollowSummary,
        profileGridPosts,
        profileQuery,
        profileSearchOpen,
        profileTab,
        profileVoicePlaying,
        publishing,
        renderFeedPostText,
        renderFeedTimelinePost,
        renderMyChrome,
        replyTargetComment,
        requests,
        resolvedProfileTarget,
        sentTodayCount,
        setActiveTagFilter,
        setBlockedListOpen,
        setCommentDraft,
        setComposeTool,
        setComposerError,
        setComposerOpen,
        setDetailPostId,
        setEditCaption,
        setEditSpotLabel,
        setEditingPostId,
        setFollowSheetState,
        setFullscreenMedia,
        setIceError,
        setIceMessage,
        setNewCaption,
        setNewFilter,
        setNewPhotos,
        setNewSpot,
        setNewTagsText,
        setPendingConfirm,
        setPostMenuId,
        setProfileAvatarPhotoIdx,
        setProfileAvatarPreviewOpen,
        setProfileQuery,
        setProfileTab,
        setProfileTarget,
        setReplyTargetComment,
        setShareFreePeriod,
        setSharedGroupDraft,
        setSlideIndices,
        shareFreePeriod,
        sharedGroupDraft,
        slideIndices,
        spotInput,
        tagsInput,
        toggleBookmark,
        toggleLike,
        toggleProfileVoice,
        uni,
        userId
      };

  return (
    <div ref={feedRef} className="bg-[var(--kn-surface)] min-h-full">

      <div className={`sticky top-0 z-30 bg-white kn-feed-tools pl-4 pr-2 pb-1.5 space-y-2 border-b border-[var(--kn-border-subtle)] transition-transform duration-200 ease-out motion-reduce:transition-none focus-within:translate-y-0 ${toolsHidden && !searchOpen ? "-translate-y-full" : ""}`}>
        {searchOpen && (
          <div className="flex-1 min-w-0 relative flex items-center">
            <CampusIcon name="search" className="w-3.5 h-3.5 text-[var(--kn-text-muted)] absolute left-3 pointer-events-none" />
            <input
              autoFocus type="search"
              name="komanavi-feed-search"
              autoComplete="new-password"
              value={searchQuery}
              onFocus={(e) => { if (e.currentTarget.value.trim() && cleanSearchInput(e.currentTarget.value) === '') setSearchQuery(''); }}
              onChange={(e) => setSearchQuery(cleanSearchInput(e.target.value))}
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
                <CampusIcon name="close" className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
        <div className="flex items-center gap-1 min-w-0">
        <div
          {...topicDrag.handlers}
          onClickCapture={(e) => {
            if (topicDrag.didDrag()) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          style={{ WebkitOverflowScrolling: 'touch' }}
          className="kn-topics flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto pr-2 no-scrollbar touch-pan-x touch-pan-y select-none cursor-grab active:cursor-grabbing py-0.5"
        >
          {activeSpotFilter && (
            <button
              type="button"
              onClick={() => setActiveSpotFilter(null)}
              className="px-2.5 py-1 kn-control bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[11px] font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1"
            >
              <CampusIcon name="pin" className="w-3 h-3" />
              <span>{activeSpotFilter} ✕</span>
            </button>
          )}
          {activeTagFilter && (
            <button
              type="button"
              onClick={() => setActiveTagFilter(null)}
              className="px-2.5 py-1 kn-control bg-brand-soft text-[var(--kn-link)] text-[11px] font-bold whitespace-nowrap shrink-0"
            >
              #{activeTagFilter} ✕
            </button>
          )}
          {FEED_FILTERS.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => { setCatFilter(cat); resetFeedPosition(); }}
              aria-pressed={catFilter === cat}
              className={`px-3 min-h-[34px] rounded-[12px] text-[13px] whitespace-nowrap shrink-0 transition-colors smooth-tap ${
                catFilter === cat
                ? 'bg-brand-soft text-[var(--kn-link)] font-bold'
                : 'border-0 font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
          {blockedUserIds.length > 0 && onUnblockUser && (
            <button
              type="button"
              onClick={() => setBlockedListOpen(true)}
              className="px-2.5 min-h-[32px] rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-bold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] whitespace-nowrap shrink-0 smooth-tap"
            >
              ブロック解除 ({blockedUserIds.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => { setCatFilter(catFilter === '保存済み' ? 'すべて' : '保存済み'); resetFeedPosition(); }}
            aria-label="保存済み投稿"
            aria-pressed={catFilter === '保存済み'}
            className={`w-[40px] h-[40px] rounded-xl flex items-center justify-center shrink-0 transition-colors smooth-tap ${
              catFilter === '保存済み'
                ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                : 'text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-subtle)] hover:text-[var(--kn-text-primary)]'
            }`}
          >
            <CampusIcon name={catFilter === '保存済み' ? 'saved' : 'bookmark'} className="w-5 h-5" />
          </button>
        </div>
      </div>


      <div key={catFilter} className={`relative z-0 isolate px-0 pt-0 ${feedCatAnimClass}`}>
        {searchQuery.trim().length > 0 && matchedPeople.length > 0 && (
          <div className="mx-3.5 my-3 bg-[var(--kn-surface-subtle)] rounded-[18px] p-3.5 space-y-2 anim-fade">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-bold text-[var(--kn-text-primary)]">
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
                      <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">{person.name}</div>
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
          <div role="status" className="mx-3.5 my-3 rounded-[18px] bg-[var(--kn-surface-subtle)] px-4 py-3 flex items-center justify-between gap-2 text-xs text-[var(--kn-text-secondary)]">
            <p>{feedError}</p>
            <button
              type="button"
              onClick={() => {
                setFeedError(null);
                void loadFeedPosts();
              }}
              className="font-bold text-brand underline shrink-0"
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
              <CampusIcon name="camera" className="w-4 h-4" />
            </div>
            <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">
              {catFilter === 'フォロー中'
                ? 'フォロー中の投稿がありません'
                : !searchQuery.trim() && (catFilter === 'すべて' || catFilter === 'おすすめ') && !activeTagFilter && !activeSpotFilter
                  ? 'まだ投稿がありません'
                  : '一致する投稿がありません'}
            </div>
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
            renderFeedTimelinePost(post, feedStartIdx + idx, measureFeedRowRef(feedStartIdx + idx))
          )}
          {hasMoreFeedPosts && <div ref={feedSentinelRef} className="h-8" aria-hidden="true" />}
          </div>
        )}
      </div>


      <CampusInstagramFeedOverlays values={overlayValues} />
    </div>
  );
}
