'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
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
import { generateQaFeedComment } from '@/lib/qaLiveSimulation';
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
import { buildDefaultCampusGroups, loadCampusGroups, type CampusGroupRoom } from '@/lib/campusGroups';
import { fetchCampusGroups, uploadGroupCoverImage } from '@/lib/campusGroupService';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { hapticLight } from '@/lib/haptics';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { AppIcon, KOMA_PURPOSE_ICON_MAP, type AppIconName } from '@/components/AppIcon';
import { ConfirmDialog } from '@/components/ConfirmDialog';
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
import { ExpandableBioText } from '@/components/koma/ExpandableBioText';
import type { KomaPurposeBadge, UniversityName } from '@/types/komanavi';

interface CampusInstagramFeedProps {
  uni: UniversityName;
  userId: string;
  isMasterUser?: boolean;
  myName: string;
  myFaculty: string;
  myYear: string;
  myDoodleIdx?: number;
  myAvatarUrl?: string | null;
  myBio?: string;
  myLifeStyle?: string;
  myPurposeBadge?: KomaPurposeBadge;
  myFocusAreas?: string[];
  myInterestTags?: string[];
  externalOpenMyProfileSignal?: number;
  externalOpenComposerSignal?: number;
  externalCloseModalsSignal?: number;
  onConsumedExternalProfile?: () => void;
  onConsumedExternalComposer?: () => void;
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

    const snapTrack = (targetIdx: number, animate = true) => {
      const track = trackRef.current;
      if (!track || total <= 1) return;
      const reduced = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
      track.style.transition = animate && !reduced ? 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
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
        if (Math.abs(rawDx) < 8 && Math.abs(rawDy) < 8) return;
        if (Math.abs(rawDx) > Math.abs(rawDy) * 1.15) {
          st.locked = true;
          st.swiped = true;
          st.t0 = Date.now();
          stopProp();
        } else {
          st.active = false;
          return;
        }
      }
      stopProp();
      const damped = (safeIdx === 0 && rawDx > 0) || (safeIdx === total - 1 && rawDx < 0) ? rawDx * 0.28 : rawDx;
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
        const threshold = Math.max(42, boxW * 0.16);
        const fastFlick = Math.abs(dx) >= 24 && velocity >= 0.34;
        if ((dx < -threshold || (dx < 0 && fastFlick)) && safeIdx < total - 1) {
          snapTrack(safeIdx + 1, true);
          onChangeSlide(safeIdx + 1);
        } else if ((dx > threshold || (dx > 0 && fastFlick)) && safeIdx > 0) {
          snapTrack(safeIdx - 1, true);
          onChangeSlide(safeIdx - 1);
        } else {
          snapTrack(safeIdx, true);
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
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeSlide(safeIdx - 1);
                }}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-[#FFFFFF]/90 text-[#111111] flex items-center justify-center shadow"
              >
                <AppIcon name="chevronLeft" className="w-4 h-4" />
              </button>
            )}
            {safeIdx < photos.length - 1 && (
              <button
                type="button"
                aria-label="次の写真"
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeSlide(safeIdx + 1);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-[#FFFFFF]/90 text-[#111111] flex items-center justify-center shadow"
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
  bio: string;
  lifeStyle?: string;
  purposeBadge?: string;
  tags: string[];
  isMe: boolean;
}

export function CampusInstagramFeed({
  uni,
  userId,
  isMasterUser = false,
  myName,
  myFaculty,
  myYear,
  myDoodleIdx = 0,
  myAvatarUrl = null,
  myBio = '',
  myLifeStyle = '',
  myPurposeBadge,
  myFocusAreas = [],
  myInterestTags = [],
  externalOpenMyProfileSignal = 0,
  externalOpenComposerSignal = 0,
  externalCloseModalsSignal = 0,
  onConsumedExternalProfile,
  onConsumedExternalComposer,
  onRegisterRefresh,
  onOpenProfileSettings,
  onOpenLinkedGroup,
  onStartPurposeChat,
  onToast,
}: CampusInstagramFeedProps) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId);
  const isRemoteFeed = Boolean(isSupabaseConfigured && supabase && isUuid);
  const allowLocalDemoFeed = Boolean(isMasterUser) || isDemoFeedEnabled();
  const [posts, setPosts] = useState<CampusFeedPost[]>(() => (isRemoteFeed ? [] : loadCampusFeedPosts(uni, allowLocalDemoFeed)));
  const [feedLoaded, setFeedLoaded] = useState<boolean>(() => !isRemoteFeed);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const publishingRef = useRef(false);
  const [groupsForLink, setGroupsForLink] = useState<CampusGroupRoom[]>(() => (isRemoteFeed ? [] : loadCampusGroups(uni)));
  const [requests, setRequests] = useState<CampusIcebreakerRequest[]>(() => loadIcebreakerRequests(userId));
  const onRegisterRefreshRef = useRef(onRegisterRefresh);
  onRegisterRefreshRef.current = onRegisterRefresh;

  const loadLinkableGroups = async (signal?: AbortSignal) => {
    if (isRemoteFeed) {
      try {
        const remote = await fetchCampusGroups(uni, userId, signal);
        setGroupsForLink(remote);
      } catch {
        // Keep previously loaded remote groups if refresh fails transiently
      }
      return;
    }
    const local = loadCampusGroups(uni);
    const demoDefaults = allowLocalDemoFeed ? buildDefaultCampusGroups(uni) : [];
    setGroupsForLink([...local, ...demoDefaults.filter((d) => !local.some((l) => l.id === d.id))]);
  };

  const loadFeedPosts = async (signal?: AbortSignal) => {
    if (!isRemoteFeed) {
      setPosts(loadCampusFeedPosts(uni, allowLocalDemoFeed));
      setFeedError(null);
      setFeedLoaded(true);
      return;
    }
    try {
      const remote = await fetchLiveCampusFeedPosts(uni, 60, signal);
      if (signal?.aborted) return;
      const prefs = loadPersonalFeedPrefs(userId);
      setPosts(applyPersonalFeedPrefs(remote, prefs));
      setFeedError(null);
    } catch (error) {
      if (!signal?.aborted) {
        setFeedError(campusFeedError(error));
      }
    } finally {
      if (!signal?.aborted) {
        setFeedLoaded(true);
      }
    }
  };

  const manualRefreshRef = useRef<() => Promise<void>>(async () => {});
  manualRefreshRef.current = async () => {
    setRequests(loadIcebreakerRequests(userId));
    await Promise.all([loadFeedPosts(), loadLinkableGroups()]);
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
  useEffect(() => {
    const scroller = feedRef.current?.closest('[data-campus-feed-scroll]');
    if (!scroller) return;
    let anchor = scroller.scrollTop;
    const onScroll = () => {
      const position = scroller.scrollTop;
      if (position <= 8) {
        setToolsHidden(false);
        anchor = position;
      } else if (Math.abs(position - anchor) >= 20) {
        setToolsHidden(position > anchor);
        anchor = position;
      }
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, []);
  const [searchQuery, setSearchQuery] = useState('');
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
  const [newLinkedGroupId, setNewLinkedGroupId] = useState('');
  const [newPhotos, setNewPhotos] = useState<string[]>([]);
  const [photosUploading, setPhotosUploading] = useState(false);
  const [newFilter, setNewFilter] = useState<PhotoFilterPreset>('none');
  const [composerError, setComposerError] = useState<string | null>(null);

  // Dedicated Instagram Post Detail View + Fullscreen Image Lightbox
  const [detailPostId, setDetailPostId] = useState<string | null>(null);
  const [fullscreenMedia, setFullscreenMedia] = useState<{ post: CampusFeedPost; index: number } | null>(null);

  // Instagram-Style Comment Modal Sheet
  const [commentSheetPostId, setCommentSheetPostId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const commentSheet = useExpandableSheet({ onClose: () => setCommentSheetPostId(null) });
  const composerSheet = useExpandableSheet({ onClose: () => setComposerOpen(false) });
  const iceSheet = useExpandableSheet({ onClose: () => setIcebreakerTarget(null) });

  // KomaTomo Editorial Profile Sheet
  const [profileTarget, setProfileTarget] = useState<KomaProfileTarget | null>(null);
  const [profileAvatarPreviewOpen, setProfileAvatarPreviewOpen] = useState(false);
  const [profileTab, setProfileTab] = useState<'grid' | 'saved'>('grid');
  const [focusedGridPost, setFocusedGridPost] = useState<CampusFeedPost | null>(null);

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
    void loadLinkableGroups(controller.signal);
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

  const openMyProfile = () => {
    setProfileTab('grid');
    setProfileTarget({
      userId,
      name: myName.trim() || 'あなた',
      faculty: myFaculty || '在学生',
      year: myYear || '',
      doodleIdx: myDoodleIdx,
      avatarUrl: myAvatarUrl,
      bio: myBio || 'キャンパスライフの日常や授業メモをシェアしています。',
      lifeStyle: myLifeStyle,
      purposeBadge: myPurposeBadge,
      tags: [...myFocusAreas.slice(0, 3), ...myInterestTags.slice(0, 5)],
      isMe: true,
    });
  };

  useEffect(() => {
    if (externalOpenMyProfileSignal > 0) {
      openMyProfile();
      onConsumedExternalProfile?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalOpenMyProfileSignal]);

  useEffect(() => {
    if (externalOpenComposerSignal > 0) {
      setComposerError(null);
      setComposerOpen(true);
      onConsumedExternalComposer?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalOpenComposerSignal]);

  useEffect(() => {
    if (externalCloseModalsSignal > 0) {
      setComposerOpen(false);
      setDetailPostId(null);
      setFullscreenMedia(null);
      setCommentSheetPostId(null);
      setProfileTarget(null);
      setProfileAvatarPreviewOpen(false);
      setFocusedGridPost(null);
      setIcebreakerTarget(null);
      setPendingConfirm(null);
    }
  }, [externalCloseModalsSignal]);

  useEffect(() => {
    if (!profileTarget) {
      setProfileAvatarPreviewOpen(false);
    }
  }, [profileTarget]);

  useOverlayLock(composerOpen, () => setComposerOpen(false));
  useOverlayLock(Boolean(detailPostId), () => setDetailPostId(null));
  useOverlayLock(Boolean(fullscreenMedia), () => setFullscreenMedia(null));
  useOverlayLock(Boolean(commentSheetPostId), () => setCommentSheetPostId(null));
  useOverlayLock(Boolean(profileTarget), () => setProfileTarget(null));
  useOverlayLock(Boolean(focusedGridPost), () => setFocusedGridPost(null));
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
    setProfileTarget({
      userId: post.authorId,
      name: post.authorName,
      faculty: post.authorFaculty,
      year: post.authorYear,
      doodleIdx: post.authorDoodleIdx ?? 0,
      avatarUrl: post.authorAvatarUrl ?? null,
      bio: post.authorBio || `${post.authorFaculty} ${post.authorYear} · キャンパスで気軽に交流しましょう！`,
      lifeStyle: post.authorLifeStyle,
      tags: post.tags,
      isMe: false,
    });
  };

  const directoryPeople = useMemo<KomaProfileTarget[]>(() => {
    const map = new Map<string, KomaProfileTarget>();
    map.set(userId, {
      userId,
      name: myName.trim() || 'あなた',
      faculty: myFaculty || '在学生',
      year: myYear || '',
      doodleIdx: myDoodleIdx,
      avatarUrl: myAvatarUrl,
      bio: myBio || 'キャンパスライフの日常や授業メモをシェアしています。',
      lifeStyle: myLifeStyle,
      purposeBadge: myPurposeBadge,
      tags: [...myFocusAreas.slice(0, 3), ...myInterestTags.slice(0, 5)],
      isMe: true,
    });
    for (const p of posts) {
      if (!map.has(p.authorId)) {
        map.set(p.authorId, {
          userId: p.authorId,
          name: p.authorName,
          faculty: p.authorFaculty,
          year: p.authorYear,
          doodleIdx: p.authorDoodleIdx ?? 0,
          avatarUrl: p.authorAvatarUrl ?? null,
          bio: p.authorBio || `${p.authorFaculty} ${p.authorYear} · キャンパスで気軽に交流しましょう！`,
          lifeStyle: p.authorLifeStyle,
          tags: p.tags,
          isMe: p.authorId === userId,
        });
      }
    }
    return Array.from(map.values());
  }, [posts, userId, myName, myFaculty, myYear, myDoodleIdx, myAvatarUrl, myBio, myLifeStyle, myPurposeBadge, myFocusAreas, myInterestTags]);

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
      base = base.filter(
        (p) =>
          p.caption.toLowerCase().includes(q) ||
          p.authorName.toLowerCase().includes(q) ||
          p.authorFaculty.toLowerCase().includes(q) ||
          (p.spotLabel ?? '').toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.tags.some((t) => t.toLowerCase().includes(q))
      );
    }
    return base;
  }, [posts, catFilter, activeTagFilter, activeSpotFilter, searchQuery]);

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

    const linkedRoom = newLinkedGroupId
      ? groupsForLink.find((g) => g.id === newLinkedGroupId) ?? null
      : null;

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
        setNewLinkedGroupId('');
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
      authorBio: myBio,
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
      comments: [],
    };

    persistPosts([created, ...posts]);
    setComposerOpen(false);
    setNewCaption('');
    setNewSpot('');
    setNewTagsText('');
    setNewLinkedGroupId('');
    setNewPhotos([]);
    setNewFilter('none');
    setComposerError(null);
    onToast?.('キャンパスフィードに投稿しました');

    if (allowLocalDemoFeed && !isUuid) {
      window.setTimeout(() => {
        const sim = generateQaFeedComment(created.caption, true, created.authorName);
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
                    },
                  ],
                }
              : p
          );
          saveCampusFeedPosts(uni, updated);
          return updated;
        });
      }, 2200);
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

    if (isRemoteFeed && /^[0-9a-f-]{36}$/i.test(postId)) {
      setCommentDraft('');
      try {
        const comment = await addLiveCampusFeedComment(postId, text);
        setPosts((prev) =>
          prev.map((p) =>
            p.id === postId
              ? {
                  ...p,
                  comments: p.comments.some((c) => c.id === comment.id) ? p.comments : [...p.comments, comment],
                }
              : p
          )
        );
      } catch (error) {
        setCommentDraft(text);
        onToast?.(campusFeedError(error));
      }
      return;
    }

    const targetPost = posts.find((p) => p.id === postId);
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
              },
            ],
          }
        : p
    );
    persistPosts(next);
    setCommentDraft('');

    if (allowLocalDemoFeed && !isUuid && targetPost && targetPost.authorId !== userId) {
      window.setTimeout(() => {
        const sim = generateQaFeedComment(targetPost.caption, false, targetPost.authorName);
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
                    },
                  ],
                }
              : p
          );
          saveCampusFeedPosts(uni, updated);
          return updated;
        });
      }, 1700);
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
    if (profileTarget.isMe && profileTab === 'saved') {
      return posts.filter((p) => p.bookmarked && !p.hiddenByMe);
    }
    return posts.filter((p) => p.authorId === profileTarget.userId && !p.hiddenByMe);
  }, [posts, profileTarget, profileTab]);

  return (
    <div ref={feedRef} className="pb-8 bg-[#FFFFFF] min-h-full">
      {/* Sticky KomaTomo Search, Post & Filter Bar (Opaque layer strictly above scrolled feed cards) */}
      <div className={`sticky top-0 z-30 bg-white border-b border-[#EFEFEF] px-4 py-2 space-y-1.5 transition-transform duration-200 ease-out motion-reduce:transition-none focus-within:translate-y-0 ${toolsHidden ? "-translate-y-full" : ""}`}>
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={openMyProfile}
            aria-label="マイプロフィール"
            className="rounded-full ring-1 ring-[#E4E4E7] shrink-0 smooth-tap"
          >
            <UserAvatar doodleIdx={myDoodleIdx} customPhotoUrl={myAvatarUrl} sizeClass="w-8 h-8" />
          </button>
          <div className="flex-1 min-w-0 relative flex items-center">
            <AppIcon name="search" className="w-3.5 h-3.5 text-[#8E8E93] absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="投稿・タグ検索"
              className="w-full pl-8 pr-7 py-1.5 rounded-full bg-[#F4F4F5] border border-transparent focus:bg-[#FFFFFF] focus:border-[#D4D4D8] text-[11.5px] text-[#111111] placeholder:text-[#8E8E93] outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="検索クリア"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 w-4 h-4 rounded-full bg-[#E4E4E7] text-[#111111] text-[9px] flex items-center justify-center"
              >
                ✕
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              void loadLinkableGroups();
              setComposerError(null);
              setComposerOpen(true);
            }}
            className="px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold whitespace-nowrap shrink-0 smooth-tap"
          >
            ＋ 投稿
          </button>
          <button
            type="button"
            onClick={() => setCatFilter(catFilter === '保存済み' ? 'すべて' : '保存済み')}
            aria-label="保存済み投稿"
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors smooth-tap ${
              catFilter === '保存済み'
                ? 'bg-[#111111]/[0.08] text-[#111111]'
                : 'text-[#71717A] hover:bg-[#F4F4F5] hover:text-[#111111]'
            }`}
          >
            <AppIcon name="bookmark" className="w-4 h-4" />
          </button>
        </div>

        {/* Category + Active Tag / Spot Filter Chips (Smooth horizontal swipe & drag scroll) */}
        <div
          {...chipDrag.handlers}
          className="w-full min-w-0 flex items-center gap-1 overflow-x-auto no-scrollbar touch-pan-x select-none cursor-grab active:cursor-grabbing py-0.5"
        >
          {activeSpotFilter && (
            <button
              type="button"
              onClick={() => setActiveSpotFilter(null)}
              className="px-2.5 py-1 rounded-full bg-[#111111]/[0.08] text-[#111111] text-[10.5px] font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1"
            >
              <AppIcon name="pin" className="w-2.5 h-2.5" />
              <span>{activeSpotFilter} ✕</span>
            </button>
          )}
          {activeTagFilter && (
            <button
              type="button"
              onClick={() => setActiveTagFilter(null)}
              className="px-2.5 py-1 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] text-[10.5px] font-bold whitespace-nowrap shrink-0"
            >
              #{activeTagFilter} ✕
            </button>
          )}
          {(['すべて', ...CAMPUS_FEED_CATEGORIES] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCatFilter(cat)}
              className={`px-2.5 py-1 rounded-full text-[11px] whitespace-nowrap shrink-0 transition-colors smooth-tap ${
                catFilter === cat
                  ? 'bg-[#111111]/[0.08] font-bold text-[#111111]'
                  : 'bg-transparent font-medium text-[#71717A] hover:text-[#111111]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Hairline-Divided Editorial Campus Feed (Isolated stacking context below sticky bar) */}
      <div className="relative z-0 isolate divide-y divide-[#F1F1F3]">
        {searchQuery.trim().length > 0 && matchedPeople.length > 0 && (
          <div className="px-4 py-3 bg-[#FAFAFA] space-y-2 anim-fade">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#111111]">
                ユーザー検索結果 ({matchedPeople.length})
              </span>
              <span className="text-[10px] text-[#71717A]">タップでプロフィールを開く</span>
            </div>
            <div className="divide-y divide-[#EFEFEF] rounded-2xl bg-[#FFFFFF] border border-[#EFEFEF] overflow-hidden">
              {matchedPeople.slice(0, 5).map((person) => (
                <button
                  key={person.userId}
                  type="button"
                  onClick={() => {
                    setProfileTab('grid');
                    setProfileTarget(person);
                  }}
                  className="w-full px-3 py-2.5 hover:bg-[#FAFAFA] flex items-center justify-between gap-2 text-left transition smooth-tap"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar
                      doodleIdx={person.doodleIdx}
                      customPhotoUrl={person.avatarUrl}
                      sizeClass="w-8 h-8 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-bold text-[#111111] truncate">{person.name}</div>
                      <div className="text-[10.5px] text-[#71717A] truncate">
                        {person.faculty} {person.year}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold text-[#71717A] shrink-0">表示 ›</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {feedError && (
          <div role="status" className="mx-4 my-2.5 px-3.5 py-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2 text-xs text-[#52525B]">
            <p>{feedError}</p>
            <button
              type="button"
              onClick={() => {
                setFeedError(null);
                void loadFeedPosts();
              }}
              className="font-bold text-[#2563EB] underline shrink-0"
            >
              再試行
            </button>
          </div>
        )}

        {isRemoteFeed && !feedLoaded ? (
          <div role="status" aria-label="フィードを読み込み中" className="divide-y divide-[#F1F1F3]">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="px-4 py-4 flex items-start gap-3 animate-pulse">
                <div className="w-10 h-10 rounded-full bg-[#F4F4F5] shrink-0" />
                <div className="flex-1 space-y-2 py-0.5">
                  <div className="h-3.5 w-1/3 rounded-full bg-[#F4F4F5]" />
                  <div className="h-3 w-full rounded-full bg-[#F4F4F5]" />
                  <div className="h-3 w-2/3 rounded-full bg-[#F4F4F5]" />
                </div>
              </div>
            ))}
          </div>
        ) : visiblePosts.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-2">
            <div className="w-10 h-10 rounded-full bg-[#F4F4F5] mx-auto flex items-center justify-center text-[#71717A]">
              <AppIcon name="camera" className="w-4 h-4" />
            </div>
            <div className="text-[13px] font-bold text-[#111111]">該当する投稿がありません</div>
            <p className="text-[11px] text-[#71717A]">
              右上の「＋ 投稿」からキャンパスの近況をシェアできます。
            </p>
          </div>
        ) : (
          visiblePosts.map((post) => {
            const isMine = post.authorId === userId;
            const pendingReq = requests.find(
              (r) => r.targetAuthorId === post.authorId && r.status === 'pending'
            );
            const curSlide = slideIndices[post.id] ?? 0;
            const hasPhotos = Boolean((post.photoUrls && post.photoUrls.length > 0) || post.photoUrl);
            const lastComment = post.comments.length > 0 ? post.comments[post.comments.length - 1] : null;
            const lastCommentAv = lastComment
              ? resolveFeedAvatar(lastComment.authorName, myName, myDoodleIdx, myAvatarUrl)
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
                  onClick={() => {
                    setCommentDraft('');
                    setDetailPostId(post.id);
                  }}
                  className="px-4 py-3.5 bg-[#FFFFFF] hover:bg-[#FAFAFA]/70 transition-colors relative komanavi-feed-item cursor-pointer"
                >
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
                          doodleIdx={post.authorDoodleIdx ?? 0}
                          customPhotoUrl={post.authorAvatarUrl ?? null}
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
                      {/* 2-Line Editorial Author Header (360px safe) */}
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
                            <span className="text-[13px] font-semibold text-[#111111] truncate">
                              {post.authorName}
                            </span>
                          </div>
                          <div className="text-xs text-[#71717A] truncate mt-0.5">
                            {post.authorFaculty} {post.authorYear} · {post.createdAt}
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

                      {/* Prominent X-Style Text Body */}
                      <p className="mt-1 text-[14.5px] text-[#111111] leading-[1.6] tracking-[-0.005em] whitespace-pre-wrap break-words">
                        {post.caption}
                      </p>

                      {/* Spot Chip + Hashtags */}
                      {(post.spotLabel || post.tags.length > 0) && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {post.spotLabel && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveSpotFilter(post.spotLabel!);
                              }}
                              className="px-2 py-0.5 rounded-full bg-[#F4F4F5] hover:bg-[#EAEAEF] text-[11px] font-semibold text-[#3F3F46] inline-flex items-center gap-1 transition-colors"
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
                              className="text-[11px] font-semibold text-[#2563EB] hover:underline transition-colors smooth-tap"
                            >
                              #{tag}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* X Quote-Card Style Linked Group Chat */}
                      {post.linkedGroupId && post.linkedGroupTitle && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenLinkedGroup?.(post.linkedGroupId!);
                          }}
                          className="w-full mt-2.5 px-3 py-2.5 rounded-2xl bg-[#F4F4F5] hover:bg-[#EAEBEF] active:scale-[0.99] border border-[#111111]/30 flex items-center justify-between gap-2.5 text-left transition-colors smooth-tap"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-7 h-7 rounded-xl bg-[#111111] flex items-center justify-center shrink-0">
                              <AppIcon name="users" className="w-3.5 h-3.5 text-[#FFFFFF]" />
                            </span>
                            <div className="min-w-0">
                              <div className="text-[10.5px] font-extrabold text-[#111111] tracking-tight inline-flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444] shrink-0" />
                                <span>関連グループチャット</span>
                              </div>
                              <div className="text-xs font-bold text-[#111111] truncate">{post.linkedGroupTitle}</div>
                            </div>
                          </div>
                          <AppIcon name="chevronRight" className="w-4 h-4 text-[#111111] shrink-0" />
                        </button>
                      )}

                      {/* X-Style Compact Action Bar */}
                      <div className="mt-2.5 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-4">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCommentDraft('');
                              setDetailPostId(post.id);
                            }}
                            className="py-0.5 text-[12px] font-medium text-[#52525B] hover:text-[#111111] inline-flex items-center gap-1.5 transition-colors smooth-tap"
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
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border inline-flex items-center gap-1 transition-colors smooth-tap ${
                                pendingReq
                                  ? 'bg-[#F4F4F5] border-[#E4E4E7] text-[#8E8E93]'
                                  : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111] hover:bg-[#111111] hover:border-[#111111] hover:text-[#FFFFFF]'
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
                          <svg className="w-[17px] h-[17px]" viewBox="0 0 24 24" fill={post.bookmarked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-4-6 4V4.5z" />
                          </svg>
                        </button>
                      </div>

                      {/* Threaded Reply Preview */}
                      {lastComment && (
                        <div className="mt-2 pt-0.5 text-[12px] text-[#52525B] flex items-center gap-1.5 min-w-0">
                          <span className="font-bold text-[#111111] shrink-0">{lastComment.authorName}</span>
                          <span className="truncate">{lastComment.text}</span>
                          {post.comments.length > 1 && (
                            <span className="text-[10.5px] text-[#71717A] shrink-0 ml-auto">
                              他{post.comments.length - 1}件
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            }

            /* ── Photo Post: Full Instagram Editorial Layout ── */
            return (
              <article
                key={post.id}
                onClick={() => {
                  setCommentDraft('');
                  setDetailPostId(post.id);
                }}
                className="pb-4 bg-[#FFFFFF] relative komanavi-feed-item cursor-pointer"
              >
                {/* Instagram-style 2-Line Author Header (360px safe) */}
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
                        doodleIdx={post.authorDoodleIdx ?? 0}
                        customPhotoUrl={post.authorAvatarUrl ?? null}
                        sizeClass="w-8 h-8"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-semibold text-[#111111] truncate">
                        {post.authorName}
                      </div>
                      <div className="text-xs text-[#71717A] truncate flex items-center gap-1 mt-0.5">
                        {post.spotLabel ? (
                          <>
                            <AppIcon name="pin" className="w-3 h-3 shrink-0" />
                            <span className="truncate">{post.spotLabel} · {post.createdAt}</span>
                          </>
                        ) : (
                          <span className="truncate">{post.authorFaculty} {post.authorYear} · {post.createdAt}</span>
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

                {/* Edge-to-Edge Instagram Media (Click -> Fullscreen Lightbox) */}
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

                {/* Instagram-style Action Row */}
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

                {/* Instagram Caption + Tags + Latest Comment Preview + Linked Group */}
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
                          className="text-[11px] font-semibold text-[#2563EB] hover:underline transition-colors smooth-tap"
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
                      className="w-full px-3 py-2 rounded-2xl bg-[#F4F4F5] hover:bg-[#EAEBEF] border border-[#111111]/30 flex items-center justify-between gap-2.5 text-left transition-colors smooth-tap"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-7 h-7 rounded-xl bg-[#111111] flex items-center justify-center shrink-0">
                          <AppIcon name="users" className="w-3.5 h-3.5 text-[#FFFFFF]" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-[10.5px] font-extrabold text-[#111111] tracking-tight inline-flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444] shrink-0" />
                            <span>関連グループチャット</span>
                          </div>
                          <div className="text-xs font-bold text-[#111111] truncate">{post.linkedGroupTitle}</div>
                        </div>
                      </div>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[#111111] shrink-0" />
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
          })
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
              className={getExpandableSheetFrameClass(composerSheet.isFullscreen, composerSheet.hasSheetInteracted, 'max-h-[88dvh]')}
            >
              <div
                ref={composerSheet.headerDragZoneRef}
                {...composerSheet.headerHandlers}
                className="px-4 pt-2.5 pb-2.5 border-b border-[#F4F4F5] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={composerSheet.grabberProps} isFullscreen={composerSheet.isFullscreen} />
                <div className="flex items-center justify-between">
                  <div className="w-7" />
                  <h3 className="text-[14.5px] font-bold text-[#111111]">新規投稿</h3>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={() => setComposerOpen(false)}
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] text-[12px] font-bold flex items-center justify-center smooth-tap"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div ref={composerSheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-4 space-y-3">

              {/* Photo Picker + EXIF Auto-Strip Notice (Roadmap #23) */}
              <div className="space-y-2">
                {newPhotos.length > 0 ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-4 gap-2">
                      {newPhotos.map((src, i) => (
                        <div key={i} className="relative aspect-square rounded-xl overflow-hidden border border-[#E4E4E7]">
                          <Image src={src} alt="" fill sizes="100px" className={`object-cover ${FILTER_CSS[newFilter]}`} />
                          <button
                            type="button"
                            onClick={() => setNewPhotos((prev) => prev.filter((_, idx) => idx !== i))}
                            className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#111111]/80 text-[#FFFFFF] text-[10px]"
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                      {newPhotos.length < 4 && (
                        <label className="aspect-square rounded-xl border border-dashed border-[#D4D4D8] bg-[#FAFAFA] flex flex-col items-center justify-center text-[18px] text-[#71717A] cursor-pointer">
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
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                            newFilter === f.id
                              ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                              : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B]'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <label className="block py-5 px-4 rounded-2xl border-[1.5px] border-dashed border-[#D4D4D8] bg-[#FAFAFA] text-center cursor-pointer hover:border-[#111111] transition">
                    <div className="w-10 h-10 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] mx-auto mb-1.5 flex items-center justify-center text-[#111111]">
                      <AppIcon name="camera" className="w-5 h-5" />
                    </div>
                    <div className="text-[12px] font-bold text-[#111111]">日常写真を選択（最大4枚）</div>
                    <div className="text-[10px] text-[#71717A] mt-0.5 inline-flex items-center justify-center gap-1">
                      <AppIcon name="lock" className="w-3 h-3" />
                      <span>EXIF位置情報（GPS）はアップロード時に自動削除されます</span>
                    </div>
                    <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => void handleComposerPhotos(e)} />
                  </label>
                )}
              </div>

              <textarea
                rows={3}
                maxLength={500}
                value={newCaption}
                onChange={(e) => {
                  setComposerError(null);
                  setNewCaption(e.target.value);
                }}
                placeholder="キャプションを入力...（ひとこと日常スナップでもOK！）"
                className="w-full bg-[#FAFAFA] border border-[#E4E4E7] focus:bg-[#FFFFFF] focus:border-[#111111] rounded-2xl p-3 text-[12px] outline-none resize-none"
              />

              <div className="flex flex-wrap gap-1.5">
                {CAMPUS_FEED_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setNewCategory(cat)}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                      newCategory === cat
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  maxLength={32}
                  value={newSpot}
                  onChange={(e) => setNewSpot(e.target.value)}
                  placeholder="場所（例：生協カフェ）"
                  className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] outline-none"
                />
                <input
                  type="text"
                  maxLength={60}
                  value={newTagsText}
                  onChange={(e) => setNewTagsText(e.target.value)}
                  placeholder="#タグ（例：日常 ランチ 軽音）"
                  className="bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] outline-none"
                />
              </div>

              {/* Optional 3+ Group Link (Roadmap #1) */}
              {groupsForLink.length > 0 && (
                <select
                  value={newLinkedGroupId}
                  onChange={(e) => setNewLinkedGroupId(e.target.value)}
                  className="w-full bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl px-3 py-2 text-[11px] font-semibold text-[#111111] outline-none"
                >
                  <option value="">募集・グループチャットを紐づける（選択なし）</option>
                  {groupsForLink.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.category} · {g.title}
                    </option>
                  ))}
                </select>
              )}

              {composerError && (
                <div className="p-2.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[11px] font-bold text-[#B91C1C]">
                  {composerError}
                </div>
              )}

              <button
                type="button"
                disabled={photosUploading || publishing}
                onClick={() => void handlePublishPost()}
                className="w-full py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold disabled:opacity-45 smooth-tap"
              >
                {photosUploading ? '画像を最適化中...' : publishing ? '投稿中...' : 'フィードに投稿する'}
              </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Editorial Minimalist Profile Sheet */}
      {profileTarget && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 bg-[#FFFFFF] flex flex-col overflow-hidden anim-slide">
            <header className="px-4 h-12 border-b border-[#E4E4E7]/80 flex items-center justify-between shrink-0 bg-[#FFFFFF]">
              <button
                type="button"
                aria-label="戻る"
                onClick={() => setProfileTarget(null)}
                className="w-8 h-8 -ml-1.5 rounded-full hover:bg-[#F4F4F5] text-[#111111] flex items-center justify-center smooth-tap"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>
              <div className="flex items-center gap-1 min-w-0">
                <span className="text-[14.5px] font-semibold tracking-tight text-[#111111] truncate">
                  {profileTarget.name}
                </span>
                <svg
                  className="w-3.5 h-3.5 text-[#111111]/60 shrink-0"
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
              {profileTarget.isMe ? (
                <button
                  type="button"
                  aria-label="新規投稿"
                  onClick={() => {
                    setProfileTarget(null);
                    setComposerOpen(true);
                  }}
                  className="w-8 h-8 -mr-1.5 rounded-full hover:bg-[#F4F4F5] text-[#111111] flex items-center justify-center smooth-tap"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </button>
              ) : (
                <div className="w-8 shrink-0" aria-hidden="true" />
              )}
            </header>

            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar">
              {/* Open White Canvas Profile Header */}
              <div className="px-5 pt-5 pb-4 space-y-4">
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    aria-label={`${profileTarget.name}のプロフィール写真を見る`}
                    onClick={() => setProfileAvatarPreviewOpen(true)}
                    className="rounded-full shrink-0 cursor-pointer smooth-tap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
                  >
                    <UserAvatar
                      doodleIdx={profileTarget.doodleIdx}
                      customPhotoUrl={profileTarget.avatarUrl}
                      sizeClass="w-[72px] h-[72px]"
                    />
                  </button>

                  <div className="flex-1 min-w-0">
                    <div className="text-[17px] font-bold text-[#111111] tracking-tight truncate">
                      {profileTarget.name}
                    </div>
                    <div className="text-[11.5px] text-[#52525B] mt-0.5 truncate">
                      {profileTarget.faculty} {profileTarget.year} · {uni}
                    </div>
                    <div className="mt-2.5 flex items-center gap-4 text-[11px] text-[#71717A]">
                      <span>
                        <strong className="font-num text-[13.5px] font-bold text-[#111111] mr-1">
                          {posts.filter((p) => p.authorId === profileTarget.userId && !p.hiddenByMe).length}
                        </strong>
                        投稿
                      </span>
                      <span>
                        <strong className="font-num text-[13.5px] font-bold text-[#111111] mr-1">
                          {profileTarget.tags.length}
                        </strong>
                        タグ
                      </span>
                      <span className="truncate font-medium text-[#111111]/80">
                        {profileTarget.purposeBadge || '学内交流'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Unboxed Editorial Bio */}
                <div className="space-y-2.5">
                  <ExpandableBioText
                    text={profileTarget.bio}
                    maxChars={150}
                    className="text-[12.5px] text-[#27272A] leading-[1.7] whitespace-pre-wrap"
                  />

                  <div className="flex items-center gap-1.5 text-[11px] text-[#71717A]">
                    <span>スタイル:</span>
                    <span className="font-medium text-[#3F3F46]">{profileTarget.lifeStyle || 'マイペース交流'}</span>
                  </div>

                  {profileTarget.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {profileTarget.tags.map((t) => (
                        <span
                          key={t}
                          className="px-2.5 py-1 rounded-md bg-[#EFF6FF] text-[10.5px] font-medium text-[#2563EB]"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Slim Action Row */}
                {profileTarget.isMe ? (
                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileTarget(null);
                        onOpenProfileSettings?.();
                      }}
                      className="h-9 rounded-xl bg-[#F4F4F5] hover:bg-[#E4E4E7]/70 text-[12px] font-semibold text-[#111111] smooth-tap"
                    >
                      プロフィール編集
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileTarget(null);
                        setComposerOpen(true);
                      }}
                      className="h-9 rounded-xl bg-[#111111] text-[#FFFFFF] text-[12px] font-semibold smooth-tap"
                    >
                      写真を投稿
                    </button>
                  </div>
                ) : (() => {
                  const hasPendingReq = requests.some(
                    (r) => r.targetAuthorId === profileTarget.userId && r.status === 'pending'
                  );
                  return (
                    <button
                      type="button"
                      disabled={hasPendingReq}
                      onClick={() => openTalkRequestModal(profileTarget.userId, profileTarget.name)}
                      className={`w-full h-10 rounded-xl text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 smooth-tap ${
                        hasPendingReq
                          ? 'bg-[#F4F4F5] text-[#71717A] cursor-not-allowed'
                          : 'bg-[#111111] text-[#FFFFFF]'
                      }`}
                    >
                      <AppIcon name="mail" className="w-3.5 h-3.5" />
                      <span>{hasPendingReq ? 'リクエスト済み' : '目的タグ付きトークリクエストを送る'}</span>
                    </button>
                  );
                })()}
              </div>

              {/* Crisp Minimal Tab Bar */}
              <div className="grid grid-cols-2 border-t border-b border-[#E4E4E7]/80 text-center bg-[#FFFFFF]">
                <button
                  type="button"
                  onClick={() => setProfileTab('grid')}
                  className={`h-10 text-[11.5px] font-semibold border-b-[1.5px] transition-colors ${
                    profileTab === 'grid'
                      ? 'border-[#111111] text-[#111111]'
                      : 'border-transparent text-[#71717A]'
                  }`}
                >
                  投稿一覧
                </button>
                {profileTarget.isMe ? (
                  <button
                    type="button"
                    onClick={() => setProfileTab('saved')}
                    className={`h-10 text-[11.5px] font-semibold border-b-[1.5px] inline-flex items-center justify-center gap-1 transition-colors ${
                      profileTab === 'saved'
                        ? 'border-[#111111] text-[#111111]'
                        : 'border-transparent text-[#71717A]'
                    }`}
                  >
                    <AppIcon name="bookmark" className="w-3 h-3" />
                    <span>保存済み</span>
                  </button>
                ) : (
                  <div className="h-10 flex items-center justify-center text-[11px] text-[#A1A1AA]">学内公開</div>
                )}
              </div>

              {/* KomaNavi Editorial 3x3 Photo Grid */}
              <div className="p-3">
                {profileGridPosts.length === 0 ? (
                  <div className="py-14 flex flex-col items-center justify-center gap-2 text-center">
                    <AppIcon name="camera" className="w-5 h-5 text-[#D4D4D8]" />
                    <span className="text-[11.5px] text-[#71717A]">まだ投稿がありません</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-1.5">
                    {profileGridPosts.map((gp) => {
                      const thumb = gp.photoUrls?.[0] ?? gp.photoUrl;
                      return (
                        <button
                          key={gp.id}
                          type="button"
                          onClick={() => setFocusedGridPost(gp)}
                          className="aspect-square rounded-xl border border-[#E4E4E7]/70 bg-[#FAFAFA] overflow-hidden relative"
                        >
                          {thumb ? (
                            <Image
                              src={thumb}
                              alt=""
                              fill
                              sizes="(min-width: 640px) 185px, 50vw"
                              className={`object-cover ${FILTER_CSS[gp.filterPreset ?? 'none']}`}
                            />
                          ) : (
                            <div className="w-full h-full p-2 flex flex-col items-center justify-center text-center bg-[#FAFAFA]">
                              <AppIcon name="camera" className="w-4 h-4 text-[#71717A] mb-1" />
                              <span className="text-[9px] font-bold text-[#27272A] line-clamp-3 leading-tight">
                                {gp.caption}
                              </span>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* KomaTomo Profile Avatar Lightbox */}
      {profileTarget && (
        <KomaAvatarLightbox
          open={profileAvatarPreviewOpen}
          name={profileTarget.name}
          subtitle={`${profileTarget.faculty} ${profileTarget.year} · ${uni}`.trim()}
          customPhotoUrl={profileTarget.avatarUrl}
          doodleIdx={profileTarget.doodleIdx}
          onClose={() => setProfileAvatarPreviewOpen(false)}
        />
      )}

      {/* Grid Post Quick Viewer */}
      {focusedGridPost && (
        <ModalPortal>
          <div
            onClick={() => setFocusedGridPost(null)}
            className="absolute inset-0 z-[55] bg-[#111111]/55 flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[380px] bg-[#FFFFFF] rounded-3xl overflow-hidden border border-[#E4E4E7] p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#111111]">{focusedGridPost.authorName}の投稿</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const id = focusedGridPost.id;
                      setFocusedGridPost(null);
                      setProfileTarget(null);
                      setCommentDraft('');
                      setDetailPostId(id);
                    }}
                    className="px-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold"
                  >
                    詳細を開く
                  </button>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={() => setFocusedGridPost(null)}
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[#111111] flex items-center justify-center"
                  >
                    <AppIcon name="close" className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <KomaEditorialVisual
                post={focusedGridPost}
                slideIdx={slideIndices[focusedGridPost.id] ?? 0}
                onChangeSlide={(next) => setSlideIndices((prev) => ({ ...prev, [focusedGridPost.id]: next }))}
                onOpenFullscreen={(idx) => setFullscreenMedia({ post: focusedGridPost, index: idx })}
                onDoubleTapSave={() => toggleBookmark(focusedGridPost.id)}
              />
              <p className="text-xs text-[#27272A] leading-relaxed">{focusedGridPost.caption}</p>
              <div className="text-[11px] text-[#71717A]">{focusedGridPost.createdAt}</div>
            </div>
          </div>
        </ModalPortal>
      )}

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
                    <UserAvatar
                      doodleIdx={detailPost.authorDoodleIdx ?? 0}
                      customPhotoUrl={detailPost.authorAvatarUrl ?? null}
                      sizeClass="w-9 h-9"
                    />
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
                    className="px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold shrink-0 disabled:opacity-40 smooth-tap"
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
                        className="text-[11.5px] font-semibold text-[#2563EB] hover:underline transition-colors smooth-tap"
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
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-[#F4F4F5] hover:bg-[#EAEBEF] border border-[#111111]/30 flex items-center justify-between gap-2.5 text-left transition-colors smooth-tap"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-xl bg-[#111111] flex items-center justify-center shrink-0">
                        <AppIcon name="users" className="w-4 h-4 text-[#FFFFFF]" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[10.5px] font-extrabold text-[#111111] tracking-tight inline-flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444] shrink-0" />
                          <span>関連グループチャット</span>
                        </div>
                        <div className="text-xs font-bold text-[#111111] truncate">{detailPost.linkedGroupTitle}</div>
                      </div>
                    </div>
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[#111111] shrink-0" />
                  </button>
                )}

                <div className="pt-1 flex items-center justify-between text-[11.5px] text-[#71717A] border-t border-[#F4F4F5]">
                  <span>{detailPost.createdAt} · {detailPost.category}</span>
                  <span className="font-num font-semibold text-[#52525B]">コメント {detailPost.comments.length}件</span>
                </div>
              </div>

              {/* Detail Comments Stream */}
              <div className="px-4 py-3 space-y-3">
                <div className="text-xs font-bold text-[#111111]">
                  コメント {detailPost.comments.length > 0 ? `(${detailPost.comments.length})` : ''}
                </div>
                {detailPost.comments.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#71717A]">
                    最初のコメントを残してみましょう
                  </p>
                ) : (
                  detailPost.comments.map((c) => {
                    const commentAv = resolveFeedAvatar(c.authorName, myName, myDoodleIdx, myAvatarUrl);
                    return (
                    <div key={c.id} className="flex items-start gap-2.5 p-2.5 rounded-2xl bg-[#FAFAFA] border border-[#F0F0F2]">
                      <UserAvatar doodleIdx={commentAv.doodleIdx} customPhotoUrl={commentAv.photoUrl} sizeClass="w-7 h-7 shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-[#111111] truncate">{c.authorName}</span>
                          <span className="text-[11px] text-[#71717A] shrink-0">{c.authorMeta}</span>
                          <span className="text-[11px] text-[#A1A1AA] ml-auto shrink-0">{c.time}</span>
                        </div>
                        <p className="text-xs text-[#27272A] leading-relaxed break-words mt-0.5">{c.text}</p>
                      </div>
                    </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="px-3.5 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] sm:pb-3 border-t border-[#E4E4E7] bg-[#FFFFFF] flex items-center gap-2 shrink-0">
              <UserAvatar doodleIdx={myDoodleIdx} customPhotoUrl={myAvatarUrl} sizeClass="w-8 h-8 shrink-0" />
              <div className="flex-1 flex items-center gap-1.5 bg-[#F4F4F5] border border-[#E4E4E7] focus-within:bg-[#FFFFFF] focus-within:border-[#111111] rounded-full px-3.5 py-1.5">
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
                  placeholder={`${detailPost.authorName}さんへコメント...`}
                  className="flex-1 min-w-0 bg-transparent text-xs text-[#111111] placeholder:text-[#71717A] outline-none"
                />
                <button
                  type="button"
                  disabled={!commentDraft.trim()}
                  onClick={() => handleAddComment(detailPost.id)}
                  className="px-3 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold shrink-0 disabled:opacity-35 smooth-tap"
                >
                  投稿
                </button>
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
                    onClick={(e) => {
                      e.stopPropagation();
                      setFullscreenMedia({ ...fullscreenMedia, index: safeIdx - 1 });
                    }}
                    className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/55 text-white flex items-center justify-center"
                  >
                    <AppIcon name="chevronLeft" className="w-5 h-5" />
                  </button>
                )}
                {fsPhotos.length > 1 && safeIdx < fsPhotos.length - 1 && (
                  <button
                    type="button"
                    aria-label="次の写真"
                    onClick={(e) => {
                      e.stopPropagation();
                      setFullscreenMedia({ ...fullscreenMedia, index: safeIdx + 1 });
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/55 text-white flex items-center justify-center"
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
                  {fullscreenMedia.post.createdAt}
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
                className="px-4 pt-2.5 pb-2.5 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={iceSheet.grabberProps} isFullscreen={iceSheet.isFullscreen} />
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-[14px] font-bold text-[#111111]">
                      {icebreakerTarget.authorName}さんへトークリクエスト
                    </h3>
                    <p className="text-[10px] text-[#71717A]">
                      {isMasterUser
                        ? 'マスター権限 · リクエスト上限なし'
                        : `承認まで1通のみ送信可能 · 本日残り ${Math.max(0, MAX_DAILY_ICEBREAKERS - sentTodayCount)}/${MAX_DAILY_ICEBREAKERS}回`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIcebreakerTarget(null)}
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[#111111] text-[12px] font-bold"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div ref={iceSheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-4 space-y-3">

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#111111]">目的タグを選択（必須）</span>
                  {!icePurpose && <span className="text-[10px] font-semibold text-[#71717A]">未選択</span>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ICEBREAKER_PURPOSE_TAGS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => {
                        setIceError(null);
                        setIcePurpose(tag);
                      }}
                      className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold border inline-flex items-center gap-1 smooth-tap ${
                        icePurpose === tag
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#52525B]'
                      }`}
                    >
                      <AppIcon name={KOMA_PURPOSE_ICON_MAP[tag] ?? 'target'} className="w-3 h-3" />
                      <span>{tag}</span>
                    </button>
                  ))}
                </div>
              </div>

              <textarea
                rows={3}
                maxLength={180}
                value={iceMessage}
                onChange={(e) => {
                  setIceError(null);
                  setIceMessage(e.target.value);
                }}
                placeholder="例：投稿見ました！同じく憲法のレポート進めているので情報交換しませんか？"
                className="w-full bg-[#FAFAFA] border border-[#E4E4E7] focus:bg-[#FFFFFF] focus:border-[#111111] rounded-2xl p-3 text-[12px] outline-none resize-none"
              />

              {iceError && (
                <div className="p-2.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[11px] font-bold text-[#B91C1C]">
                  {iceError}
                </div>
              )}

              <button
                type="button"
                onClick={handleSendIcebreaker}
                className={`w-full py-2.5 rounded-2xl text-[12.5px] font-bold smooth-tap ${
                  icePurpose && iceMessage.trim().length >= 4
                    ? 'bg-[#111111] text-[#FFFFFF]'
                    : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A]'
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
              onClick={() => setCommentSheetPostId(null)}
              className="absolute inset-0 bg-[#111111]/45 anim-fade"
            />
            <div
              ref={commentSheet.sheetRef}
              {...commentSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(commentSheet.isFullscreen, commentSheet.hasSheetInteracted, 'h-[74dvh] sm:h-[620px]')} shadow-2xl`}
            >
              <div
                ref={commentSheet.headerDragZoneRef}
                {...commentSheet.headerHandlers}
                className="px-4 pt-2.5 pb-3 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none bg-[#FFFFFF]"
              >
                <SheetGrabberBar grabberProps={commentSheet.grabberProps} isFullscreen={commentSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div className="w-7" />
                  <h3 className="text-[14px] font-bold text-[#111111]">
                    コメント {commentSheetPost.comments.length > 0 ? `(${commentSheetPost.comments.length})` : ''}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setCommentSheetPostId(null)}
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[#52525B] text-[12px] font-bold flex items-center justify-center smooth-tap"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* Post Mini Context Header */}
              <div className="px-4 py-2.5 bg-[#FAFAFA] border-b border-[#E4E4E7] flex items-center gap-2.5 shrink-0">
                <UserAvatar
                  doodleIdx={commentSheetPost.authorDoodleIdx}
                  customPhotoUrl={commentSheetPost.authorAvatarUrl}
                  sizeClass="w-8 h-8 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-bold text-[#111111] truncate">
                    {commentSheetPost.authorName}
                    <span className="font-normal text-[#71717A] ml-1.5">{commentSheetPost.createdAt}</span>
                  </div>
                  <p className="text-[11px] text-[#52525B] truncate">{commentSheetPost.caption}</p>
                </div>
              </div>

              {/* Scrollable Comment Stream */}
              <div
                ref={commentSheet.scrollRef}
                className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-3 space-y-3 bg-[#FFFFFF]"
              >
                {commentSheetPost.comments.length === 0 ? (
                  <div className="py-16 text-center space-y-1.5">
                    <div className="text-[13px] font-bold text-[#111111]">まだコメントはありません</div>
                    <p className="text-[11px] text-[#71717A]">この投稿に最初のコメントを残してみましょう。</p>
                  </div>
                ) : (
                  commentSheetPost.comments.map((c) => {
                    const commentAv = resolveFeedAvatar(c.authorName, myName, myDoodleIdx, myAvatarUrl);
                    return (
                    <div key={c.id} className="flex items-start gap-2.5 p-2.5 rounded-2xl bg-[#FAFAFA] border border-[#F0F0F2]">
                      <UserAvatar doodleIdx={commentAv.doodleIdx} customPhotoUrl={commentAv.photoUrl} sizeClass="w-7 h-7 shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11.5px] font-bold text-[#111111] truncate">{c.authorName}</span>
                          <span className="text-[9.5px] text-[#71717A] shrink-0">{c.authorMeta}</span>
                          <span className="text-[9.5px] text-[#A1A1AA] ml-auto shrink-0">{c.time}</span>
                        </div>
                        <p className="text-[12px] text-[#27272A] leading-relaxed break-words mt-0.5">{c.text}</p>
                      </div>
                    </div>
                    );
                  })
                )}
              </div>

              {/* Instagram-style Bottom Comment Composer */}
              <div className="px-3.5 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] sm:pb-3 border-t border-[#E4E4E7] bg-[#FFFFFF] flex items-center gap-2 shrink-0">
                <UserAvatar doodleIdx={myDoodleIdx} customPhotoUrl={myAvatarUrl} sizeClass="w-8 h-8 shrink-0" />
                <div className="flex-1 flex items-center gap-1.5 bg-[#F4F4F5] border border-[#E4E4E7] focus-within:bg-[#FFFFFF] focus-within:border-[#111111] rounded-full px-3 py-1.5">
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
                    placeholder={`${commentSheetPost.authorName}さんへコメントを追加...`}
                    className="flex-1 min-w-0 bg-transparent text-[12px] text-[#111111] placeholder:text-[#71717A] outline-none"
                  />
                  <button
                    type="button"
                    disabled={!commentDraft.trim()}
                    onClick={() => handleAddComment(commentSheetPost.id)}
                    className="px-3 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold shrink-0 disabled:opacity-35 smooth-tap"
                  >
                    投稿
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
