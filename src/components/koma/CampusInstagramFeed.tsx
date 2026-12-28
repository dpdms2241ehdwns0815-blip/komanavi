'use client';

import { useDraftText } from '@/hooks/useDraftText';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CampusFollowListSheet } from '@/components/koma/CampusFollowListSheet';
import {
  fetchFollowSummaryRemote,
  toggleCampusFollowRemote,
  type CampusFollowSummary,
  type FollowListKind,
} from '@/lib/campusFollowService';
import Image from 'next/image';
import { useProgressiveList, useVirtualListWindow } from '@/hooks/useProgressiveList';
import {
  type FeedFilter,
  resolveCurrentFreePeriodSlot,
  loadIcebreakerRequests,
  saveIcebreakerRequests,
  validateIcebreakerRequest,
  type CampusFeedCategory,
  type CampusFeedPost,
  type CampusIcebreakerRequest,
  type PhotoFilterPreset,
} from '@/lib/campusFeed';
import {
  addLiveCampusFeedComment,
  createLiveCampusFeedPost,
  fetchLiveCampusFeedPosts,
  fetchLiveIcebreakerRequests,
  sendLiveIcebreakerRequest,
  uploadCampusFeedImage,
} from '@/lib/campusFeedService';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { InlineBodyComposer, type InlineBodyComposerHandle } from '@/components/InlineBodyComposer';
import { InlineRichBody } from '@/components/InlineRichBody';
import { useImageUploadPreview } from '@/hooks/useImageUploadPreview';
import { useChatClockTick } from '@/lib/useChatFloatingDate';
import { readCachedJson, writeCachedJson } from '@/lib/localJsonCache';
import { isFeedPostRankable, sortFeedByPopular, sortFeedByRecommended } from '@/lib/ranking/feedRanking';
import { HOUR_MS, timestamp } from '@/lib/ranking/scoringUtils';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import {
  hasInlineImageMarkers,
  parseInlineBodySegments,
  remapInlineBodyMarkers,
  stripInlineImageMarkers,
} from '@/lib/inlineBodyImages';
import { supabase } from '@/lib/supabase';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { TossActionPopup } from '@/components/TossActionPopup';
import { KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { KomaAvatarLightbox } from '@/components/koma/KomaAvatarLightbox';
import { PhotoLightbox } from '@/components/PhotoLightbox';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { CampusInstagramFeedOverlays } from '@/components/koma/CampusInstagramFeedOverlays';
import { createCampusFeedComposerHandlers } from '@/components/koma/CampusFeedComposerHandlers';
import { createCampusFeedPostHandlers } from '@/components/koma/CampusFeedPostHandlers';
import { CampusInstagramFeedView } from '@/components/koma/CampusInstagramFeedView';
import { useCampusInstagramFeedState } from '@/components/koma/useCampusInstagramFeedState';
import { useCampusFeedProfile } from '@/components/koma/useCampusFeedProfile';
import { CampusInstagramDetailModal } from '@/components/koma/InstagramPostDetailOverlay';
import {
  FeedCommentsThread,
  useCampusInstagramFeedCommentHandler,
  type CampusFeedReplyTarget,
} from '@/components/koma/CampusInstagramFeedComments';
import type { GroupMemberProfileHint } from '@/components/koma/komaShared';
import { FILTER_CSS, KomaEditorialVisual, renderFeedPostText } from '@/components/koma/CampusInstagramPostItem';
import { InstagramFeedItem } from '@/components/koma/InstagramFeedItem';
import { consumeOverlayReturnAction, useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import type { KomaPhotoItem, KomaProfile, KomaPurposeBadge, KomaThread, TimetableCourse, UniversityName } from '@/types/komanavi';
import { getClassHours } from '@/data/classHours';
import { dispatchKomaMyProfileOpen, subscribeKomaCloseOverlay } from '@/lib/komaRailBridge';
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

interface CampusInstagramFeedProps {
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
  myFreeSlotLabels?: string[];
  myThreads?: KomaThread[];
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
  externalOpenComposerSignal?: number;
  externalCloseModalsSignal?: number;
  externalShareGroup?: { id: string; title: string; category: string } | null;
  externalOpenFeedPostId?: string | null;
  onConsumedExternalComposer?: () => void;
  onConsumedExternalShareGroup?: () => void;
  onConsumedExternalFeedPost?: () => void;
  onRegisterRefresh?: (fn: (() => Promise<void>) | null) => void;
  onOpenProfileSettings?: () => void;
  onOpenMemberProfile?: (memberId: string, memberName: string, hint?: GroupMemberProfileHint) => void;
  onMyProfileClosed?: () => void;
  onOpenLinkedGroup?: (groupId: string, sourcePostId?: string) => void;
  onToast?: (msg: string) => void;
  resetSignal?: number;
}

function getTodayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function CampusInstagramFeed({
  searchOpen, profileSearchOpen, savedSignal, renderMyChrome,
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
  myBio = '',
  myLifeStyle = '',
  myPurposeBadge,
  myFocusAreas = [],
  myInterestTags,
  myFreeSlotLabels,
  myThreads,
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
  externalOpenComposerSignal = 0,
  externalCloseModalsSignal = 0,
  externalShareGroup = null,
  externalOpenFeedPostId = null,
  onConsumedExternalComposer,
  onConsumedExternalShareGroup,
  onConsumedExternalFeedPost,
  onRegisterRefresh,
  onOpenProfileSettings,
  onOpenMemberProfile,
  onMyProfileClosed,
  onOpenLinkedGroup,
  onToast,
  resetSignal = 0,
}: CampusInstagramFeedProps) {
  const feedNowMs = useChatClockTick(15_000, isActive);
  const [feedSort, setFeedSort] = useState<'latest' | 'popular'>('latest');
  const {
    feedCatAnimClass, isUuid, isRemoteFeed, preserveQaDemoFeed,
    posts, setPosts, feedLoaded, setFeedLoaded, showFeedSkeleton, feedError, setFeedError,
    publishing, setPublishing, publishingRef, requests, setRequests, saveReplyLink, loadFeedPosts,
    feedRef, toolsHidden, searchQuery, setSearchQuery,
    buildPeerProfileTarget, directoryPeople, matchedPeople, blockedUserSet, blockedAuthorNames, knownFollowUsers, feedPeerHints,
    activeTagFilter, setActiveTagFilter, activeSpotFilter, setActiveSpotFilter,
    slideIndices, setSlideIndices, postMenuId, setPostMenuId, resetFeedPosition, pendingConfirm, setPendingConfirm,
  } = useCampusInstagramFeedState({
    catFilter, setCatFilter, isActive, uni, userId, isGuest, onRegisterRefresh, searchOpen, resetSignal,
    komaProfiles, blockedUserIds, myName, myFaculty, myYear, myDoodleIdx, myAvatarUrl, myPhotos, myGender,
    myShowFaculty, myShowGrade, myAge, myBirthplace, myLifeStyle, myPurposeBadge, myFocusAreas, myVoiceIntro,
  });
  // Composer Modal (Backdrop close + top-right X button only; zero top-left Cancel / top-right Share)
  const [composerOpen, setComposerOpen] = useState(false);
  const newCategory: CampusFeedCategory = '日常・スナップ';
  const draftScope = 'komanavi.feed.' + (userId || 'local') + '.' + uni;
  const [newTitle, setNewTitle] = useDraftText(draftScope && draftScope + '.newTitle');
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
  const [newPhotoMetaMap, setNewPhotoMetaMap] = useState<
    Record<
      string,
      {
        sizeBytes?: number;
        file?: File;
        status?: 'uploading' | 'ready' | 'error';
        progress?: number;
        error?: string;
        localPreviewUrl?: string;
      }
    >
  >({});
  const newPhotosRef = useRef<string[]>(newPhotos);
  newPhotosRef.current = newPhotos;
  const newPhotoMetaMapRef = useRef(newPhotoMetaMap);
  newPhotoMetaMapRef.current = newPhotoMetaMap;
  const activeFeedUploadsRef = useRef(0);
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
  const [detailFocusComments, setDetailFocusComments] = useState(false);
  const [detailFocusCommentsSeq, setDetailFocusCommentsSeq] = useState(0);
  const postReturnStack = useRef<Array<{
    source: 'detail' | 'comments';
    postId: string;
    draft: string;
    reply: CampusFeedReplyTarget | null;
  }>>([]);
  const [fullscreenMedia, setFullscreenMedia] = useState<{ post: CampusFeedPost; index: number } | null>(null);

  // Comment sheet and nested replies
  const [commentSheetPostId, setCommentSheetPostId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [replyTargetComment, setReplyTargetComment] = useState<CampusFeedReplyTarget | null>(null);
  const clearCommentDraft = () => {
    setCommentDraft('');
    setReplyTargetComment(null);
  };
  const closeComments = () => {
    setCommentSheetPostId(null);
    clearCommentDraft();
  };
  const commentSheet = useExpandableSheet({
    onClose: closeComments,
    initialState: 'fullscreen',
  });
  const openRelatedPost = (postId: string, source: 'detail' | 'comments') => {
    const currentId = source === 'detail' ? detailPostId : commentSheetPostId;
    if (!currentId || (source === 'detail' && currentId === postId)) return;
    postReturnStack.current.push({ source, postId: currentId, draft: commentDraft, reply: replyTargetComment });
    setCommentSheetPostId(null);
    setPostMenuId(null);
    clearCommentDraft();
    setDetailFocusComments(false);
    setDetailPostId(postId);
  };
  const goBackFromPost = () => {
    const previous = postReturnStack.current.pop();
    setDetailFocusComments(false);
    setDetailPostId(previous?.source === 'detail' ? previous.postId : null);
    if (previous?.source === 'comments') setCommentSheetPostId(previous.postId);
    setCommentDraft(previous?.draft ?? '');
    setReplyTargetComment(previous?.reply ?? null);
    if (!previous) consumeOverlayReturnAction('koma-feed');
  };
  useEffect(() => {
    if (!detailPostId) {
      postReturnStack.current = [];
      setDetailFocusComments(false);
    }
  }, [detailPostId]);
  const composerSheet = useExpandableSheet({ onClose: () => setComposerOpen(false) });
  const iceSheet = useExpandableSheet({ onClose: () => setIcebreakerTarget(null) });
  const blockedListSheet = useExpandableSheet({ onClose: () => setBlockedListOpen(false) });

  // KomaTomo Editorial Profile Sheet
  const {
    profileTarget,
    setProfileTarget,
    profileAvatarPhotoIdx,
    setProfileAvatarPhotoIdx,
    profileVoicePlaying,
    stopProfileVoice,
    toggleProfileVoice,
    resolvedProfileTarget,
    profileAvatarPreviewOpen,
    setProfileAvatarPreviewOpen,
    profileQuery,
    setProfileQuery,
    profileTab,
    setProfileTab,
    openMyProfile,
    openPeerProfile,
    openCommenterProfile,
  } = useCampusFeedProfile({
    savedSignal,
    profileSearchOpen,
    userId,
    isRemoteFeed,
    posts,
    komaProfiles,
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
    myBio,
    myLifeStyle,
    myPurposeBadge,
    myFocusAreas,
    myVoiceIntro,
    setCatFilter,
    setActiveTagFilter,
    setActiveSpotFilter,
    setCommentSheetPostId,
    setDetailPostId,
    buildPeerProfileTarget,
  });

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
  }, [userId, isRemoteFeed, setRequests]);

  useEffect(() => {
    if (!resetSignal) return;
    setProfileTarget(null);
  }, [resetSignal, setProfileTarget]);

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
      postReturnStack.current = [];
      clearCommentDraft();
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
            postReturnStack.current = [];
            clearCommentDraft();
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
  }, [externalCloseModalsSignal, setPendingConfirm, setProfileAvatarPreviewOpen, setProfileTarget]);

  useEffect(() => {
    return subscribeKomaCloseOverlay(() => {
      setDetailPostId(null);
      setFullscreenMedia(null);
      setCommentSheetPostId(null);
      setProfileTarget(null);
      setProfileAvatarPreviewOpen(false);
    });
  }, [setProfileAvatarPreviewOpen, setProfileTarget]);

  const wasMyProfileOpenRef = useRef(false);
  const onMyProfileClosedRef = useRef(onMyProfileClosed);
  onMyProfileClosedRef.current = onMyProfileClosed;
  useEffect(() => {
    const isMyOpen = Boolean(profileTarget?.isMe);
    dispatchKomaMyProfileOpen(isMyOpen);
    if (wasMyProfileOpenRef.current && !isMyOpen) {
      onMyProfileClosedRef.current?.();
    }
    wasMyProfileOpenRef.current = isMyOpen;
    if (!profileTarget) {
      setProfileAvatarPreviewOpen(false);
      stopProfileVoice();
    }
  }, [profileTarget, setProfileAvatarPreviewOpen, stopProfileVoice]);

  useOverlayLock(composerOpen, () => setComposerOpen(false));
  useOverlayLock(Boolean(detailPostId), goBackFromPost);
  useOverlayLock(Boolean(fullscreenMedia), () => setFullscreenMedia(null));
  useSystemBarOverride(
    Boolean(fullscreenMedia),
    { topColor: '#000000', bottomColor: '#000000', dark: true },
    { topColor: '#000000', bottomColor: '#000000', dark: true }
  );
  useOverlayLock(Boolean(commentSheetPostId), closeComments);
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
  const [detailAuthorPosts, commentAuthorPosts] = useMemo(
    () => [detailPost, commentSheetPost].map((current) =>
      current?.authorId && !blockedUserSet.has(current.authorId)
        ? posts.filter((post) =>
            post.id !== current.id && post.authorId === current.authorId &&
            post.universityName === current.universityName && !post.hiddenByMe && (post.reportCount ?? 0) < 3
          ).slice(0, 4)
        : []
    ),
    [posts, detailPost, commentSheetPost, blockedUserSet]
  );

  const todayKey = getTodayKey();
  const sentTodayCount = requests.filter((r) => r.createdDateKey === todayKey).length;

  const openTalkRequestModal = (authorId: string, authorName: string) => {
    setIceMessage('');
    setIceError(null);
    setIcebreakerTarget({ authorId, authorName });
  };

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

  const openedPostId = detailPost?.id ?? commentSheetPost?.id;
  const seenKey = !isGuest && userId ? `komanavi_feed_seen_v1_${uni}_${userId}` : '';
  const [seen, setSeen] = useState<{ key: string; ids: ReadonlySet<string> }>();
  useEffect(() => {
    if (!seenKey) return;
    const stored = readCachedJson<string[]>(seenKey, []);
    const ids = new Set(Array.isArray(stored) ? stored.filter((id) => typeof id === 'string') : []);
    if (openedPostId && !ids.has(openedPostId)) {
      ids.add(openedPostId);
      writeCachedJson(seenKey, [...ids].slice(-300));
    }
    setSeen({ key: seenKey, ids });
  }, [openedPostId, seenKey]);

  const authorInterests = useMemo(() => new Map(komaProfiles.map((profile) => [profile.id, profile.konomiCards])), [komaProfiles]);
  const recentInteractions = useMemo(() => {
    const after = feedNowMs - 7 * 24 * HOUR_MS;
    const recent = (date?: string) => {
      const ms = timestamp(date) ?? -Infinity;
      return ms >= after && ms <= feedNowMs;
    };
    const authorIds = new Set(myThreads?.filter((thread) => !thread.isAnonymousPeer && !thread.peerWithdrawn
      && thread.messages.some((message) => message.from !== 'system' && recent(message.createdAtIso)))
      .map((thread) => thread.profileId));
    for (const post of posts) {
      if (post.authorId === userId) continue;
      if ((post.likedByMe && recent(post.createdAtIso))
        || post.comments.some((comment) => comment.authorId === userId && recent(comment.createdAtIso))) {
        authorIds.add(post.authorId);
      }
    }
    return authorIds;
  }, [feedNowMs, myThreads, posts, userId]);

  const visiblePosts = useMemo(() => {
    const safety = { blockedUserIds: blockedUserSet };
    let base = posts.filter((p) => isFeedPostRankable(p, safety));
    if (catFilter === 'フォロー中') {
      base = base.filter((p) => followingSet.has(p.authorId));
    } else if (catFilter === '保存済み') {
      base = base.filter((p) => p.bookmarked);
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
    if (catFilter === 'おすすめ') {
      return sortFeedByRecommended(base, feedNowMs, {
        ...safety, isGuest, followingIds: followingSet, recentInteractionAuthorIds: recentInteractions,
        faculty: myFaculty, year: myYear, currentFreePeriodLabel: myCourses.length ? currentFreePeriod?.label : undefined,
        weeklyFreeSlotLabels: myFreeSlotLabels, interestTags: myInterestTags, authorInterests,
        seenPostIds: seen?.key === seenKey ? seen.ids : undefined,
      });
    }
    if (feedSort === 'popular') return sortFeedByPopular(base, feedNowMs, safety);
    return base;
  }, [posts, catFilter, feedSort, activeTagFilter, activeSpotFilter, searchQuery, blockedUserSet, followingSet,
    feedNowMs, isGuest, recentInteractions, myFaculty, myYear, myCourses.length, currentFreePeriod?.label,
    myFreeSlotLabels, myInterestTags, authorInterests, seen, seenKey]);

  const {
    visibleItems: progressivePosts,
    hasMore: hasMoreFeedPosts,
    sentinelRef: feedSentinelRef,
  } = useProgressiveList(visiblePosts, {
    initialCount: 20,
    step: 20,
    direction: 'forward',
    resetKey: `${catFilter}::${feedSort}::${activeTagFilter ?? ''}::${activeSpotFilter ?? ''}::${searchQuery}`,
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
    resetKey: `${catFilter}::${feedSort}::${activeTagFilter ?? ''}::${activeSpotFilter ?? ''}::${searchQuery}`,
  });

  const {
    persistPosts,
    toggleLike,
    toggleBookmark,
    openEditPostModal,
    handleSaveEditPost,
    handleHidePost,
    handleReportPost,
    handleDeletePost,
  } = createCampusFeedPostHandlers({
    posts,
    setPosts,
    isRemoteFeed,
    preserveQaDemoFeed,
    uni,
    userId,
    isUuid,
    onToast,
    editingPostId,
    setEditingPostId,
    editSaving,
    setEditSaving,
    editCaption,
    setEditCaption,
    editSpotLabel,
    setEditSpotLabel,
    setEditError,
    setPostMenuId,
    detailPostId,
    setDetailPostId,
  });
  const {
    handleComposerPhotos,
    handleComposerPhotoFiles,
    handleReeditComposerPhoto,
    handleRetryComposerPhoto,
    handleRetryAllFailedFeedPhotos,
    handlePublishPost,
  } = createCampusFeedComposerHandlers({
    createLiveCampusFeedPost,
    uploadCampusFeedImage,
    newPhotos,
    newPhotoMetaMap,
    newPhotoMetaMapRef,
    setNewPhotoMetaMap,
    setComposerError,
    feedInlineComposerRef,
    openImagePreview,
    setPhotosUploading,
    activeFeedUploadsRef,
    userId,
    isRemoteFeed,
    newPhotosRef,
    setNewPhotos,
    setNewCaption,
    onToast,
    publishingRef,
    newTagsText,
    newTitle,
    setNewTitle,
    newCaption,
    newCategory,
    sharedGroupDraft,
    currentFreePeriod,
    shareFreePeriod,
    newSpot,
    newFilter,
    uni,
    myName,
    myFaculty,
    myYear,
    myDoodleIdx,
    myAvatarUrl,
    myLifeStyle,
    setPosts,
    setComposerOpen,
    setComposeTool,
    setNewSpot,
    setNewTagsText,
    setSharedGroupDraft,
    setShareFreePeriod,
    setNewFilter,
    setPublishing,
    persistPosts,
    posts,
    preserveQaDemoFeed,
  });
  const handleAddComment = useCampusInstagramFeedCommentHandler({
    commentDraft,
    setCommentDraft,
    replyTargetComment,
    setReplyTargetComment,
    isRemoteFeed,
    posts,
    setPosts,
    persistPosts,
    userId,
    myName,
    myFaculty,
    myYear,
    myDoodleIdx,
    myAvatarUrl,
    preserveQaDemoFeed,
    uni,
    onToast,
    saveReplyLink,
    addLiveComment: (postId, text, activeReply) =>
      addLiveCampusFeedComment(postId, text, activeReply?.parentId),
  });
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

  const handleSharePost = useCallback(
    async (post: CampusFeedPost) => {
      const preview = stripInlineImageMarkers(post.caption).trim().slice(0, 80);
      const shareText = `${post.authorName}の投稿${preview ? `「${preview}」` : ''}`;
      const shareUrl = typeof window !== 'undefined' ? window.location.href : '';
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
          await navigator.share({ title: `${uni} · コマナビ`, text: shareText, url: shareUrl });
          return;
        }
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(shareUrl ? `${shareText}\n${shareUrl}` : shareText);
          onToast?.('投稿内容をコピーしました');
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        onToast?.('シェアできませんでした');
      }
    },
    [uni, onToast]
  );

  const handleOpenMyProfileFromFeed = useCallback(() => {
    if (isGuest) {
      onRequireAuthGate?.('プロフィールを見るには在学生認証が必要です', 'コマ友');
      return;
    }
    if (onOpenMemberProfile) {
      onOpenMemberProfile(userId, myName, {
        id: userId,
        name: myName,
        avatarUrl: myAvatarUrl,
        doodleIdx: myDoodleIdx,
        campusMeta: [myFaculty, myYear].filter(Boolean).join(' ') || undefined,
        isSelf: true,
        initialTab: 'feeds',
        openedFromMyTab: true,
      });
      return;
    }
    onOpenProfileSettings?.();
  }, [isGuest, onRequireAuthGate, onOpenMemberProfile, userId, myName, myAvatarUrl, myDoodleIdx, myFaculty, myYear, onOpenProfileSettings]);

  const openFeedAuthorProfile = useCallback(
    (selectedPost: CampusFeedPost, initialTab?: 'feeds' | 'groups' | 'info') => {
      if (onOpenMemberProfile) {
        const isSelfPost = selectedPost.authorId === userId;
        const campusMeta = [selectedPost.authorFaculty, selectedPost.authorYear].filter(Boolean).join(' ');
        onOpenMemberProfile(selectedPost.authorId, selectedPost.authorName, {
          id: selectedPost.authorId,
          name: selectedPost.authorName,
          avatarUrl: isSelfPost ? myAvatarUrl : (selectedPost.authorAvatarUrl ?? null),
          doodleIdx: isSelfPost ? myDoodleIdx : selectedPost.authorDoodleIdx,
          campusMeta: campusMeta || undefined,
          intro: selectedPost.authorBio,
          isSelf: isSelfPost,
          initialTab,
        });
        return;
      }
      openPeerProfile(selectedPost);
    },
    [onOpenMemberProfile, userId, myAvatarUrl, myDoodleIdx, openPeerProfile]
  );

  const openFeedCommenterProfile = useCallback(
    (comment: CampusFeedPost['comments'][number]) => {
      if (onOpenMemberProfile) {
        const rawAuthorId = comment.authorId?.trim();
        const peerId = rawAuthorId || comment.authorName;
        const isSelfComment =
          (Boolean(rawAuthorId) && rawAuthorId === userId) ||
          (!rawAuthorId && comment.authorName.trim() === myName.trim());
        onOpenMemberProfile(peerId, comment.authorName, {
          id: peerId,
          name: comment.authorName,
          avatarUrl: isSelfComment ? myAvatarUrl : (comment.authorAvatarUrl ?? null),
          doodleIdx: isSelfComment ? myDoodleIdx : (comment.authorDoodleIdx ?? 0),
          campusMeta: isSelfComment
            ? ([myFaculty, myYear].filter(Boolean).join(' ') || undefined)
            : (comment.authorMeta || undefined),
          isSelf: isSelfComment,
          initialTab: 'feeds',
        });
        return;
      }
      openCommenterProfile(comment);
    },
    [onOpenMemberProfile, userId, myName, myAvatarUrl, myDoodleIdx, myFaculty, myYear, openCommenterProfile]
  );

  const renderFeedTimelinePost = (
    post: CampusFeedPost, absIdx: number, rowRef?: React.RefCallback<HTMLElement> | null, timeline = false
  ) => (
    <InstagramFeedItem
      key={post.id}
      post={post}
      absIdx={absIdx}
      rowRef={rowRef}
      timeline={timeline}
      userId={userId}
      komaProfiles={komaProfiles}
      myDoodleIdx={myDoodleIdx}
      myAvatarUrl={myAvatarUrl}
      myName={myName}
      requests={requests}
      slideIdx={slideIndices[post.id] ?? 0}
      feedPeerHints={feedPeerHints}
      feedNowMs={feedNowMs}
      followingSet={followingSet}
      postMenuId={postMenuId}
      onOpenPost={(selectedPost) => {
        postReturnStack.current = [];
        clearCommentDraft();
        setDetailFocusComments(false);
        setDetailPostId(selectedPost.id);
      }}
      onOpenPeerProfile={openFeedAuthorProfile}
      onToggleFollowUser={handleToggleFollowUser}
      onTogglePostMenu={() => setPostMenuId(postMenuId === post.id ? null : post.id)}
      onChangeSlide={(postId, next) => setSlideIndices((prev) => ({ ...prev, [postId]: next }))}
      onOpenFullscreen={(selectedPost, index) => setFullscreenMedia({ post: selectedPost, index })}
      onToggleBookmark={toggleBookmark}
      onToggleLike={toggleLike}
      onSharePost={(selectedPost) => void handleSharePost(selectedPost)}
      onOpenComments={(postId) => {
        postReturnStack.current = [];
        clearCommentDraft();
        setDetailFocusComments(true);
        setDetailFocusCommentsSeq((s) => s + 1);
        setDetailPostId(postId);
      }}
      onOpenTalkRequest={openTalkRequestModal}
      onSelectSpot={(spot) => { setActiveSpotFilter(spot); resetFeedPosition(); }}
      onSelectTag={(tag) => { setActiveTagFilter(tag); resetFeedPosition(); }}
      onOpenLinkedGroup={onOpenLinkedGroup}
    />
  );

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
        handleComposerPhotoFiles,
        handleDeletePost,
        handleHidePost,
        handlePublishPost,
        handleReeditComposerPhoto,
        handleRetryComposerPhoto,
        handleRetryAllFailedFeedPhotos,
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
        newCaption,
        newFilter,
        newPhotoMetaMap,
        newPhotos,
        newPhotosRef,
        newSpot,
        newTagsText,
        newTitle,
        onBlockUser,
        onOpenLinkedGroup,
        onOpenProfileSettings,
        onSharePost: (selectedPost: CampusFeedPost) => void handleSharePost(selectedPost),
        onToast,
        onUnblockUser,
        openCommenterProfile: openFeedCommenterProfile,
        openEditPostModal,
        openFeedAuthorProfile,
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
        setNewPhotoMetaMap,
        setNewPhotos,
        setNewSpot,
        setNewTagsText,
        setNewTitle,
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
    <div ref={feedRef} className="koma-feed-timeline">

      <CampusInstagramFeedView
        searchOpen={searchOpen}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        catFilter={catFilter}
        setCatFilter={setCatFilter}
        feedSort={feedSort}
        setFeedSort={setFeedSort}
        onOpenMyProfile={handleOpenMyProfileFromFeed}
        activeSpotFilter={activeSpotFilter}
        setActiveSpotFilter={setActiveSpotFilter}
        activeTagFilter={activeTagFilter}
        setActiveTagFilter={setActiveTagFilter}
        resetFeedPosition={resetFeedPosition}
        toolsHidden={toolsHidden}
        blockedUserIds={blockedUserIds}
        canUnblockUsers={Boolean(onUnblockUser)}
        setBlockedListOpen={setBlockedListOpen}
        feedCatAnimClass={feedCatAnimClass}
        matchedPeople={matchedPeople}
        onOpenProfile={(person) => {
          const target = directoryPeople.find((candidate) => candidate.userId === person.userId);
          if (!target) return;
          if (onOpenMemberProfile) {
            const isSelfTarget = target.isMe || target.userId === userId;
            onOpenMemberProfile(target.userId, target.name, {
              id: target.userId,
              name: target.name,
              avatarUrl: isSelfTarget ? myAvatarUrl : (target.avatarUrl ?? null),
              doodleIdx: isSelfTarget ? myDoodleIdx : target.doodleIdx,
              campusMeta: [target.faculty, target.year].filter(Boolean).join(' ') || undefined,
              intro: target.bio || undefined,
              isSelf: isSelfTarget,
              initialTab: 'feeds',
            });
            return;
          }
          setProfileTab('grid');
          setProfileTarget(target);
        }}
        feedError={feedError}
        onRetryFeed={() => { setFeedError(null); void loadFeedPosts(); }}
        isRemoteFeed={isRemoteFeed}
        feedLoaded={feedLoaded}
        showFeedSkeleton={showFeedSkeleton}
        visiblePosts={visiblePosts}
        renderedPosts={renderedPosts}
        feedWrapperRef={feedWrapperRef}
        feedTopSpacerPx={feedTopSpacerPx}
        feedBottomSpacerPx={feedBottomSpacerPx}
        feedStartIdx={feedStartIdx}
        measureFeedRowRef={measureFeedRowRef}
        renderFeedTimelinePost={(post, index, rowRef) => renderFeedTimelinePost(post, index, rowRef, true)}
        hasMoreFeedPosts={hasMoreFeedPosts}
        feedSentinelRef={feedSentinelRef}
      />
      <CampusInstagramFeedOverlays
        values={overlayValues}
        commentAuthorPosts={commentAuthorPosts}
        onOpenCommentPost={(postId) => openRelatedPost(postId, 'comments')}
        onOpenCommentAuthor={(post) => { closeComments(); openFeedAuthorProfile(post); }}
        detailModal={
          <CampusInstagramDetailModal
            values={overlayValues}
            relatedPosts={detailAuthorPosts}
            onOpenRelatedPost={(postId) => openRelatedPost(postId, 'detail')}
            onBack={goBackFromPost}
            initialFocusComments={detailFocusComments}
            focusCommentsSeq={detailFocusCommentsSeq}
          />
        }
      />
    </div>
  );
}
