'use client';

import { CampusIcon } from '@/components/ui/CampusIcon';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  fetchMyFollowingIdsRemote,
  removeLocalFollowingIds,
  toggleCampusFollowRemote,
} from '@/lib/campusFollowService';
import { memoWithStableCallbacks } from '@/hooks/useStableCallback';
import {
  KOMA_PURPOSE_BADGES,
  KOMA_QA_PROMPTS,
  KONOMI_CARD_CATALOG,
  PREFECTURES_47,
} from '@/data/constants';
import { normalizeUniversityCatalogId } from '@/data/universities';
import {
  buildKomatomoUnlockFallback,
  fetchKomatomoUnlockStatus,
  getCachedKomatomoUnlockStatus,
  resolveKomatomoUnlockAliases,
  type KomatomoUnlockStatus,
} from '@/lib/komatomoUnlockService';
import { KomaTomoUnlockGate } from '@/components/koma/KomaTomoUnlockGate';
import { IS_DEMO_SEED_ENABLED } from '@/data/seed';
import { triggerLightHaptic } from '@/lib/native';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { compressImageFileToDataUrl } from '@/lib/timetableParser';
import { dispatchSocialPushEvent } from '@/lib/liveLocationAndPush';
import { setActiveForegroundKomaThread } from '@/lib/pushNavigation';
import {
  deleteRemoteKomaThread,
  fetchKomaRequestCooldownTimestamps,
  fetchKomaRequestStatuses,
  upsertKomaRequestStatus,
} from '@/lib/liveSocialService';
import {
  getKomaRequestBlockStatus,
  loadKomaRequestCooldowns,
  recordKomaRequestRejected,
  recordKomaRequestSent,
  saveKomaRequestCooldowns,
  type KomaRequestCooldownMap,
} from '@/lib/komaRequestCooldown';
import { readCachedJson, readCachedString, writeCachedJson, writeCachedString } from '@/lib/localJsonCache';
import { isDuplicateKomaPhoto } from '@/lib/komaPhotoDedup';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EditorialPhoto, KomaPhotoAvatar } from '@/components/EditorialPhoto';
import type { ViralCardInput } from '@/lib/viralCardRenderer';
import { FEED_FILTERS, type FeedFilter } from '@/lib/campusFeed';
import type { CampusGroupRoom } from '@/lib/campusGroups';
import { GROUP_FILTERS, type GroupFilter } from '@/lib/campusGroups';
import { KomaAgeWheelPicker } from '@/components/koma/KomaAgeWheelPicker';
import { categorySwipeOptions, useCommunitySwipe } from '@/components/koma/useCommunitySwipe';
import type { KomaIncomingTalkRequest } from '@/components/koma/KomaInboxModal';
import {
  DEFAULT_CAMPUS_FOCUS_AREAS,
  FOCUS_AREA_DELIMITER,
  KomaOnboardingWizard,
  UNIVERSITY_LIFE_STYLES,
  parseFocusAreaList,
  type KomaWizardStepNum,
} from '@/components/koma/KomaOnboardingWizard';
import {
  KOMA_QA_LEGACY_KEY,
  formatKomaProfileMetaLine,
  getScopedKomaQaStorageKey,
  getKomaAccountAvatarPhoto,
} from '@/components/koma/komaShared';
import { ModalPortal, ModalPortalThemeProvider, SheetGrabberBar } from '@/components/ModalPortal';
import { AppIcon } from '@/components/AppIcon';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { useImageUploadPreview } from '@/hooks/useImageUploadPreview';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import { prewarmPrivateChatThumbsFromDisk } from '@/lib/media/mediaUploadClient';
import type { UnifiedChatMessage } from '@/components/RichChatThreadView';
import { AppHeader } from '@/components/ui/AppHeader';

const NotificationInboxModal = dynamic(
  () => import('@/components/NotificationInboxModal').then((m) => m.NotificationInboxModal),
  { ssr: false }
);
const CampusGroupsAndOpenChat = dynamic(
  () => import('@/components/koma/CampusGroupsAndOpenChat').then((m) => m.CampusGroupsAndOpenChat),
  { ssr: false }
);
const CampusInstagramFeed = dynamic(
  () => import('@/components/koma/CampusInstagramFeed').then((m) => m.CampusInstagramFeed),
  { ssr: false }
);
const ViralShareModal = dynamic(
  () => import('@/components/ViralShareModal').then((m) => m.ViralShareModal),
  { ssr: false }
);
const KomaInboxModal = dynamic(
  () => import('@/components/koma/KomaInboxModal').then((m) => m.KomaInboxModal),
  { ssr: false }
);
const KomaProfileDetailModal = dynamic(
  () => import('@/components/koma/KomaProfileDetailModal').then((m) => m.KomaProfileDetailModal),
  { ssr: false }
);
const RichChatThreadView = dynamic(
  () => import('@/components/RichChatThreadView').then((m) => m.RichChatThreadView),
  { ssr: false }
);
import { TALK_REQUEST_COST, getActiveDailyFreeRequestLimit, getJstResetCountdownLabel } from '@/lib/iapService';
import { FIRST_RELEASE_FEATURE_FLAGS, isIapEnabled } from '@/config/appMode';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import { PullToRefreshIndicator, usePullToRefresh } from '@/lib/usePullToRefresh';
import { KOMA_POST_ONBOARDING_STEPS, TutorialLiveCoachHud } from '@/components/TutorialOverlay';
import { hapticLight, hapticSuccess } from '@/lib/haptics';
import { closeAllOverlays, useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import { derivePendingKomaRequests, type IncomingIcebreakerLike } from '@/lib/unreadState';
import { updateIcebreakerRequestStatus } from '@/lib/campusFeedService';
import { createVoiceIntroRecorder, VOICE_INTRO_LIMIT_SECONDS, type VoiceIntroError, type VoiceIntroState } from '@/lib/media/voiceIntroRecorder';
import type {
  AccountRoleMode,
  AppNotificationItem,
  ByokAiProvider,
  KomaMessage,
  KomaPhotoItem,
  KomaProfile,
  KomaPurposeBadge,
  KomaSpecs,
  KomaThread,
  TimetableCourse,
  UniversityName,
} from '@/types/komanavi';

type CommunityTab = 'groups' | 'feed' | 'talk' | 'my';
const communityTitles = { groups: '募集', feed: 'フィード', talk: 'トーク', my: 'マイページ' } as const;

const communityIcons = { groups: 'users', feed: 'note', talk: 'plane', my: 'user' } as const;

const VOICE_INTRO_ERRORS: Record<VoiceIntroError, string> = {
  unsupported: 'この端末では音声を録音できません',
  microphone: 'マイクを使えません。設定からマイクの許可をオンにしてください',
  recording: '録音できませんでした。もう一度試してください',
  empty: '音声が入っていませんでした。もう一度試してください',
};

interface KomaTomoChapterProps {
  onExit: () => void;
  onSwipeToMap?: () => void;
  uni: UniversityName;
  userId?: string | null;
  userEmail?: string;
  isAdminUser?: boolean;
  accountRoleMode?: AccountRoleMode;
  myName?: string;
  myFaculty: string;
  byokAiProvider?: ByokAiProvider;
  byokApiKey?: string;
  myYear: string;
  myGender?: '男性' | '女性' | '非公開';
  myShowGender?: boolean;
  myShowFaculty: boolean;
  myShowGrade: boolean;
  myPurposeBadge: KomaPurposeBadge;
  myPrivateCustomCards: string[];
  myFreeSlotLabels?: string[];
  myCourseNames?: string[];
  myCourses?: TimetableCourse[];
  mapCenter?: [number, number];
  blockedUserIds?: string[];
  onBlockProfile?: (profileId: string, name: string) => Promise<void> | void;
  onUnblockProfile?: (profileId: string) => Promise<boolean | void> | boolean | void;
  onSafetyReport?: (profileId: string, name: string) => Promise<void>;
  dailyLikesUsed: number;
  dailyLikeLimit?: number;
  purchasedLikes?: number;
  welcomePackPurchased?: boolean;
  onOpenLegalCenter?: (tab?: 'terms' | 'privacy' | 'copyright') => void;
  profiles: KomaProfile[];
  threads: KomaThread[];
  incomingIcebreakerRequests?: IncomingIcebreakerLike[];
  onRespondIcebreakerRequest?: (requestId: string, decision: 'accepted' | 'declined') => void;
  myKonomiCards: string[];
  mySpecs: KomaSpecs;
  myPhotos: KomaPhotoItem[];
  myQaAnswers?: Array<{ q: string; a: string }>;
  doodleIdx?: number;
  customPhotoUrl?: string | null;
  externalOpenGroupId?: string | null;
  externalOpenGroupMode?: 'chat' | 'detail';
  onClearExternalOpenGroupId?: () => void;
  externalOpenKomaTarget?: {
    seq: number;
    kind: 'koma_dm' | 'koma_match' | 'talk_request' | 'feed_comment';
    threadId?: string;
    profileId?: string;
    postId?: string;
  } | null;
  onClearExternalOpenKomaTarget?: () => void;
  showDelayedTip?: boolean;
  onDismissTip?: () => void;
  onToggleLike: (profileId: string, likeMessage?: string, isFreePick?: boolean) => void;
  onStartChat: (
    profileId: string,
    peerFallback?: {
      name: string;
      sub?: string;
      doodleIdx?: number;
      initialMessage?: string;
      receivedRequest?: string;
      onRemoteThreadReady?: (remoteThreadId: string) => void;
    }
  ) => string;
  onEnsureThreadId?: (kthId: string) => Promise<string | null>;
  onSendText: (kthId: string, text: string, extra?: Partial<KomaMessage>) => void | Promise<boolean>;
  onSendOneTimePhoto?: (kthId: string, mediaUrl?: string) => void;
  onMarkOneTimeOpened?: (kthId: string, msgId: string) => void;
  onMarkThreadRead: (kthId: string) => void;
  onPromoteToMap: (kthId: string) => void;
  onCreatePrivateKonomiCard: (label: string) => void;
  onUpdateMyKomaProfile: (next: {
    nickname?: string;
    konomiCards: string[];
    specs: KomaSpecs;
    photos: KomaPhotoItem[];
    gender?: '男性' | '女性' | '非公開';
    purposeBadge: KomaPurposeBadge;
    showGender?: boolean;
    showFaculty: boolean;
    showGrade: boolean;
    qa?: Array<{ q: string; a: string }>;
  }) => void;
  onToast?: (msg: string) => void;
  onRefresh?: () => Promise<void>;
  typingThreadIds?: Record<string, boolean>;
  unreadPendingThreadIds?: Record<string, boolean>;
  isGuest?: boolean;
  onRequireAuthGate?: (reasonText: string, title?: string) => void;
  resetSignal?: number;
}

type KomaTabMode = 'all' | 'same_course' | 'same_faculty' | 'same_free';

const KOMA_DISCOVERY_FILTERS: ReadonlyArray<{ id: KomaTabMode; label: string }> = [
  { id: 'all', label: 'すべて' },
  { id: 'same_course', label: '同じ授業' },
  { id: 'same_faculty', label: '同じ学部' },
  { id: 'same_free', label: '同じ空きコマ' },
];

const OFFICIAL_CARD_SET = new Set<string>(KONOMI_CARD_CATALOG);

function KomaTomoChapterInner(props: KomaTomoChapterProps) {
  const iapEnabled = isIapEnabled();
  const [unlockStatus, setUnlockStatus] = useState<KomatomoUnlockStatus>(() => {
    return getCachedKomatomoUnlockStatus(props.uni) ?? buildKomatomoUnlockFallback(props.uni);
  });
  const [unlockLoaded, setUnlockLoaded] = useState<boolean>(() => {
    const cached = getCachedKomatomoUnlockStatus(props.uni);
    if (cached) return true;
    return resolveKomatomoUnlockAliases(props.uni).canonicalId === 'ritsumei';
  });

  useEffect(() => {
    let active = true;
    const cached = getCachedKomatomoUnlockStatus(props.uni);
    if (cached) {
      setUnlockStatus(cached);
      setUnlockLoaded(true);
    } else if (resolveKomatomoUnlockAliases(props.uni).canonicalId === 'ritsumei') {
      setUnlockStatus(buildKomatomoUnlockFallback(props.uni));
      setUnlockLoaded(true);
    } else {
      setUnlockLoaded(false);
    }

    void fetchKomatomoUnlockStatus(props.uni, {
      forceRefresh: Boolean(props.userId && !props.isGuest),
    }).then((next) => {
      if (!active) return;
      setUnlockStatus(next);
      setUnlockLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [props.uni, props.userId, props.isGuest]);
  const dailyLimit = props.dailyLikeLimit ?? getActiveDailyFreeRequestLimit();
  const freeLeft = Math.max(0, dailyLimit - props.dailyLikesUsed);
  const bonusLikes = iapEnabled ? Math.max(0, props.purchasedLikes ?? 0) : 0;
  const likesLeft = freeLeft + bonusLikes;

  const [resetCountdown, setResetCountdown] = useState<string>(() => getJstResetCountdownLabel());
  useEffect(() => {
    const sync = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setResetCountdown(getJstResetCountdownLabel());
    };
    const t = setInterval(sync, 60000);
    document.addEventListener('visibilitychange', sync);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  const [tabMode, setTabMode] = useState<KomaTabMode>('all');
  const [pinnedKthIds, setPinnedKthIds] = useState<string[]>([]);
  const [mutedKthIds, setMutedKthIds] = useState<string[]>([]);
  const [deletedKthIds, setDeletedKthIds] = useState<string[]>([]);

  const threadPrefsKey = 'komanavi_koma_thread_prefs_v2_' + (props.userId ?? 'anon');
  useEffect(() => {
    const parsed = readCachedJson<{ pinned?: string[]; muted?: string[]; deleted?: string[] }>(
      threadPrefsKey,
      readCachedJson('komanavi_koma_thread_prefs_v1', {})
    );
    setPinnedKthIds(Array.isArray(parsed?.pinned) ? parsed.pinned : []);
    setMutedKthIds(Array.isArray(parsed?.muted) ? parsed.muted : []);
    setDeletedKthIds(Array.isArray(parsed?.deleted) ? parsed.deleted : []);
  }, [threadPrefsKey]);

  const persistKomaThreadPrefs = (next: { pinned?: string[]; muted?: string[]; deleted?: string[] }) => {
    const p = next.pinned ?? pinnedKthIds;
    const m = next.muted ?? mutedKthIds;
    const d = next.deleted ?? deletedKthIds;
    setPinnedKthIds(p);
    setMutedKthIds(m);
    setDeletedKthIds(d);
    if (typeof window !== 'undefined') {
      const nextPrefs = { pinned: p, muted: m, deleted: d };
      writeCachedJson(threadPrefsKey, nextPrefs);
      window.dispatchEvent(new CustomEvent('komanavi-koma-prefs-changed', { detail: nextPrefs }));
    }
  };

  const toggleKomaPin = (kthId: string) => {
    const nextPinned = pinnedKthIds.includes(kthId)
      ? pinnedKthIds.filter((id) => id !== kthId)
      : [...pinnedKthIds, kthId];
    persistKomaThreadPrefs({ pinned: nextPinned });
  };

  const toggleKomaMute = (kthId: string) => {
    const nextMuted = mutedKthIds.includes(kthId)
      ? mutedKthIds.filter((id) => id !== kthId)
      : [...mutedKthIds, kthId];
    persistKomaThreadPrefs({ muted: nextMuted });
    if (nextMuted.includes(kthId)) props.onMarkThreadRead(kthId);
  };
  const [followingIds, setFollowingIds] = useState<string[]>([]);

  useEffect(() => {
    if (props.isGuest || !props.userId) {
      setFollowingIds([]);
      return;
    }
    let cancelled = false;
    void fetchMyFollowingIdsRemote({ isGuest: Boolean(props.isGuest) }).then((ids) => {
      if (!cancelled) setFollowingIds(ids);
    });
    return () => {
      cancelled = true;
    };
  }, [props.isGuest, props.userId]);

  useEffect(() => {
    if (!props.blockedUserIds || props.blockedUserIds.length === 0) return;
    const blockedSet = new Set(props.blockedUserIds);
    setFollowingIds((prev) => {
      const next = prev.filter((id) => !blockedSet.has(id));
      return next.length === prev.length ? prev : next;
    });
    removeLocalFollowingIds(props.blockedUserIds, props.userId);
  }, [props.blockedUserIds, props.userId]);

  const handleToggleFollowUser = useCallback(
    async (targetUserId: string) => {
      if (!targetUserId || targetUserId === props.userId) return;
      if (props.isGuest) {
        props.onRequireAuthGate?.('学生をフォローするには、大学のメールアドレスでのログインが必要です。', 'ログインしてフォロー');
        return;
      }
      const wasFollowing = followingIds.includes(targetUserId);
      setFollowingIds((prev) =>
        wasFollowing ? prev.filter((id) => id !== targetUserId) : [...prev, targetUserId]
      );
      const res = await toggleCampusFollowRemote(targetUserId, { isGuest: Boolean(props.isGuest) });
      if (!res.ok) {
        setFollowingIds((prev) =>
          wasFollowing ? [...prev, targetUserId] : prev.filter((id) => id !== targetUserId)
        );
        props.onToast?.('フォロー状態の更新に失敗しました');
      }
    },
    [props, followingIds]
  );
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);
  const [gatePhotos, setGatePhotos] = useState<KomaPhotoItem[]>(() => props.myPhotos.filter((p) => Boolean(p.customUrl)));

  const [komaMainView, setKomaMainView] = useState<'groups' | 'feed'>('groups');
  const [subtabAnimClass, setSubtabAnimClass] = useState<string>('');
  const switchKomaMainView = (next: 'groups' | 'feed') => {
    if (next === 'feed' && !FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed) return;
    if (next === komaMainView && !inboxOpen) return;
    setSubtabAnimClass(next === 'feed' && !inboxOpen ? 'koma-subtab-enter-right' : 'koma-subtab-enter-left');
    if (next === 'feed') setOpenMyIgProfileSeq(0);
    setKomaMainView(next);
  };
  const [openMyIgProfileSeq, setOpenMyIgProfileSeq] = useState(0);
  const [openComposerSeq, setOpenComposerSeq] = useState(0);
  const [openCreateGroupSeq, setOpenCreateGroupSeq] = useState(0);
  const [openLinkedGroupId, setOpenLinkedGroupId] = useState<string | null>(null);
  const [openLinkedGroupMode, setOpenLinkedGroupMode] = useState<'chat' | 'detail' | undefined>(undefined);
  const [joinedGroupRooms, setJoinedGroupRooms] = useState<CampusGroupRoom[]>([]);
  const groupMuteStorageKey = `komanavi_group_chat_mutes_v1_${props.uni}_${props.userId || 'guest'}`;
  const groupPinStorageKey = `komanavi_group_chat_pins_v1_${props.uni}_${props.userId || 'guest'}`;
  const groupReadStorageKey = `komanavi_group_chat_reads_v1_${props.uni}_${props.userId || 'guest'}`;
  const [mutedGroupRoomIds, setMutedGroupRoomIds] = useState<string[]>(() =>
    readCachedJson<string[]>(groupMuteStorageKey, [])
  );
  const [pinnedGroupRoomIds, setPinnedGroupRoomIds] = useState<string[]>(() =>
    readCachedJson<string[]>(groupPinStorageKey, [])
  );
  const [groupReadAtMap, setGroupReadAtMap] = useState<Record<string, string>>(() =>
    readCachedJson<Record<string, string>>(groupReadStorageKey, {})
  );
  useEffect(() => {
    setMutedGroupRoomIds(readCachedJson<string[]>(groupMuteStorageKey, []));
  }, [groupMuteStorageKey]);
  useEffect(() => {
    setPinnedGroupRoomIds(readCachedJson<string[]>(groupPinStorageKey, []));
  }, [groupPinStorageKey]);
  useEffect(() => {
    setGroupReadAtMap(readCachedJson<Record<string, string>>(groupReadStorageKey, {}));
  }, [groupReadStorageKey]);
  const markGroupRoomRead = React.useCallback(
    (roomId: string, latestIso?: string) => {
      const nextIso = latestIso || new Date().toISOString();
      setGroupReadAtMap((prev) => {
        const curMs = prev[roomId] ? Date.parse(prev[roomId]) : 0;
        const nextMs = Date.parse(nextIso);
        if (!Number.isFinite(nextMs) || (Number.isFinite(curMs) && curMs >= nextMs)) return prev;
        const next = { ...prev, [roomId]: nextIso };
        writeCachedJson(groupReadStorageKey, next);
        return next;
      });
    },
    [groupReadStorageKey]
  );
  const unreadGroupIds = React.useMemo(() => {
    const set = new Set<string>();
    for (const room of joinedGroupRooms) {
      if (!room.joined) continue;
      const last = room.messages[room.messages.length - 1];
      if (!last || last.isMe || last.msgType === 'system' || !last.createdAtIso) continue;
      const msgMs = Date.parse(last.createdAtIso);
      if (!Number.isFinite(msgMs)) continue;
      const readMs = groupReadAtMap[room.id] ? Date.parse(groupReadAtMap[room.id]) : 0;
      if (!Number.isFinite(readMs) || msgMs > readMs) {
        set.add(room.id);
      }
    }
    return set;
  }, [groupReadAtMap, joinedGroupRooms]);
  const hasUnreadGroups = React.useMemo(
    () => Array.from(unreadGroupIds).some((id) => !mutedGroupRoomIds.includes(id)),
    [mutedGroupRoomIds, unreadGroupIds]
  );
  const toggleGroupRoomPin = (roomId: string) => {
    const nextPinned = pinnedGroupRoomIds.includes(roomId)
      ? pinnedGroupRoomIds.filter((id) => id !== roomId)
      : [...pinnedGroupRoomIds, roomId];
    setPinnedGroupRoomIds(nextPinned);
    writeCachedJson(groupPinStorageKey, nextPinned);
  };
  const toggleGroupRoomMute = (roomId: string) => {
    const nextMuted = mutedGroupRoomIds.includes(roomId)
      ? mutedGroupRoomIds.filter((id) => id !== roomId)
      : [...mutedGroupRoomIds, roomId];
    setMutedGroupRoomIds(nextMuted);
    writeCachedJson(groupMuteStorageKey, nextMuted);
  };
  const [feedExternalPostId, setFeedExternalPostId] = useState<string | null>(null);
  const [pendingShareFeedGroup, setPendingShareFeedGroup] = useState<{ id: string; title: string; category: string } | null>(null);
  const [searchTab, setSearchTab] = useState<CommunityTab | null>(null);
  const [menuPage, setMenuPage] = useState<'mates' | 'blocked' | null>(null);
  const [savedSignal, setSavedSignal] = useState(0);
  const menuOrigin = useRef<(() => void) | undefined>(undefined);
  const menuOriginTabRef = useRef<CommunityTab | null>(null);
  const [quickActionOpen, setQuickActionOpen] = useState(false);
  const [quickDrawerMounted, setQuickDrawerMounted] = useState(false);
  const [quickDrawerVisible, setQuickDrawerVisible] = useState(false);
  const [quickDrawerDragX, setQuickDrawerDragX] = useState(0);
  const [quickDrawerDragging, setQuickDrawerDragging] = useState(false);
  const quickDrawerDragRef = useRef<{ x: number; y: number; t: number; locked: 'x' | 'y' | null } | null>(null);
  const [viralShareInput, setViralShareInput] = useState<ViralCardInput | null>(null);

  const { externalOpenGroupId, onClearExternalOpenGroupId } = props;
  useEffect(() => {
    if (externalOpenGroupId) {
      setKomaMainView('groups');
      setOpenLinkedGroupMode(props.externalOpenGroupMode);
      setOpenLinkedGroupId(externalOpenGroupId);
      onClearExternalOpenGroupId?.();
    }
  }, [externalOpenGroupId, onClearExternalOpenGroupId, props.externalOpenGroupMode]);

  // Eligibility uses verified .ac.jp email and admission year.
  const isMessagingApproved = true;

  const { externalOpenKomaTarget, onClearExternalOpenKomaTarget } = props;
  useEffect(() => {
    if (!externalOpenKomaTarget) return;
    const { kind, threadId, profileId, postId } = externalOpenKomaTarget;
    if (kind === 'feed_comment' && postId && FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed) {
      setInboxOpen(false);
      setActiveKthId(null);
      setKomaMainView(FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed ? 'feed' : 'groups');
      setFeedExternalPostId(postId);
      onClearExternalOpenKomaTarget?.();
      return;
    }
    setKomaMainView('groups');
    if (kind === 'talk_request') {
      setSearchTab(null);
      setActiveKthId(null);
      setInboxTab('requests');
      setInboxOpen(true);
      onClearExternalOpenKomaTarget?.();
      return;
    }
    if (kind === 'koma_dm' || kind === 'koma_match') {
      setInboxTab('threads');
      setInboxOpen(true);
      const matched =
        (threadId ? props.threads.find((t) => t.id === threadId || t.clientTempId === threadId) : undefined) ??
        (profileId ? props.threads.find((t) => t.profileId === profileId) : undefined);
      if (matched) {
        props.onMarkThreadRead(matched.id);
        setActiveKthId(matched.id);
        onClearExternalOpenKomaTarget?.();
        return;
      }
      if (kind === 'koma_match' && profileId) {
        const createdKthId = props.onStartChat(profileId);
        props.onMarkThreadRead(createdKthId);
        setActiveKthId(createdKthId);
        onClearExternalOpenKomaTarget?.();
        return;
      }
      if (threadId) {
        setActiveKthId(threadId);
        onClearExternalOpenKomaTarget?.();
        return;
      }
      const expireTimer = window.setTimeout(() => {
        onClearExternalOpenKomaTarget?.();
      }, 6000);
      return () => window.clearTimeout(expireTimer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalOpenKomaTarget, isMessagingApproved, props.threads]);

  useOverlayLock(quickActionOpen, () => {
    if (menuPage) setMenuPage(null);
    else setQuickActionOpen(false);
  });
  useEffect(() => {
    if (quickActionOpen) {
      setQuickDrawerMounted(true);
      setQuickDrawerDragX(0);
      setQuickDrawerDragging(false);
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setQuickDrawerVisible(true);
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        if (raf2) window.cancelAnimationFrame(raf2);
      };
    }
    setQuickDrawerVisible(false);
    setQuickDrawerDragging(false);
    setQuickDrawerDragX(0);
    const closeTimer = window.setTimeout(() => {
      setQuickDrawerMounted(false);
      setMenuPage(null);
    }, 270);
    return () => window.clearTimeout(closeTimer);
  }, [quickActionOpen]);

  const [photoIndices, setPhotoIndices] = useState<Record<string, number>>({});
  const [sheetProfileId, setSheetProfileId] = useState<string | null>(null);
  const [msgLikeTarget, setMsgLikeTarget] = useState<KomaProfile | null>(null);
  const [msgLikeDraft, setMsgLikeDraft] = useState('');
  const [myEditOpen, setMyEditOpen] = useState(false);
  const [showAllFocusAreas, setShowAllFocusAreas] = useState(false);

  const hasInitialGatePhotos = props.myPhotos.length >= 1;
  const birthplaceCustomizedRef = React.useRef(false);
  const [draftSpecs, setDraftSpecs] = useState<KomaSpecs>(() =>
    hasInitialGatePhotos
      ? {
          ...props.mySpecs,
          age: props.mySpecs.age || '20歳',
          birthplace: props.mySpecs.birthplace || '',
        }
      : {
          age: '',
          birthplace: '',
          mbti: '',
          holiday: '',
          meetPref: '',
          bio: '',
        }
  );
  const [draftKonomi, setDraftKonomi] = useState<string[]>(() =>
    hasInitialGatePhotos ? props.myKonomiCards.filter((c) => OFFICIAL_CARD_SET.has(c)) : []
  );
  const [draftPhotos, setDraftPhotos] = useState<KomaPhotoItem[]>(props.myPhotos);
  const [draftPurpose, setDraftPurpose] = useState<KomaPurposeBadge | ''>(() =>
    hasInitialGatePhotos ? props.myPurposeBadge : ''
  );
  const [draftShowFaculty, setDraftShowFaculty] = useState(props.myShowFaculty);
  const [draftShowGrade, setDraftShowGrade] = useState(props.myShowGrade);
  const [draftNickname, setDraftNickname] = useState(props.myName ?? '');
  const [newPrivateCardDraft, setNewPrivateCardDraft] = useState('');
  const qaStorageKey = getScopedKomaQaStorageKey(props.userId);
  const [draftQa, setDraftQa] = useState<{ q: string; a: string }[]>(() => {
    const defaults = KOMA_QA_PROMPTS.map((q) => ({ q, a: '' }));
    const remoteQa = props.myQaAnswers;
    if (Array.isArray(remoteQa) && remoteQa.some((item) => item.a?.trim())) {
      return KOMA_QA_PROMPTS.map((q, idx) => ({ q, a: remoteQa[idx]?.a ?? '' }));
    }
    const parsed =
      readCachedJson<{ q: string; a: string }[] | null>(qaStorageKey, null) ??
      readCachedJson<{ q: string; a: string }[] | null>(KOMA_QA_LEGACY_KEY, null);
    if (!Array.isArray(parsed)) return defaults;
    return KOMA_QA_PROMPTS.map((q, idx) => ({ q, a: parsed[idx]?.a ?? '' }));
  });
  const [wizardStep, setWizardStep] = useState<KomaWizardStepNum>(1);
  const [wizardError, setWizardError] = useState<string | null>(null);
  const [prefRegion, setPrefRegion] = useState<string>('');
  const [komaTourActive, setKomaTourActive] = useState(false);
  const [komaTourStepIdx, setKomaTourStepIdx] = useState(0);
  const [komaTourCompletedIds, setKomaTourCompletedIds] = useState<string[]>([]);
  const [komaTourCloseModalsSeq, setKomaTourCloseModalsSeq] = useState(0);
  const [komaTourPending, setKomaTourPending] = useState(false);
  const komaTourStartedRef = React.useRef(false);
  useEffect(() => {
    if (myEditOpen || komaTourActive) return;
    if (props.myPhotos.length >= 1) {
      setGatePhotos(props.myPhotos.filter((p) => Boolean(p.customUrl)));
      setDraftPhotos(props.myPhotos);
      setDraftSpecs({
        ...props.mySpecs,
        age: props.mySpecs.age || '20歳',
        birthplace: props.mySpecs.birthplace || '',
      });
      setDraftKonomi(props.myKonomiCards.filter((c) => OFFICIAL_CARD_SET.has(c)));
      setDraftPurpose(props.myPurposeBadge);
      setDraftShowFaculty(props.myShowFaculty);
      setDraftShowGrade(props.myShowGrade);
    }
    setDraftNickname(props.myName ?? '');
    if (Array.isArray(props.myQaAnswers) && props.myQaAnswers.some((item) => item.a?.trim())) {
      setDraftQa(KOMA_QA_PROMPTS.map((q, idx) => ({ q, a: props.myQaAnswers?.[idx]?.a ?? '' })));
    }
  }, [
    myEditOpen,
    komaTourActive,
    props.myPhotos,
    props.mySpecs,
    props.myKonomiCards,
    props.myPurposeBadge,
    props.myShowFaculty,
    props.myShowGrade,
    props.myQaAnswers,
    props.myName,
  ]);
  const [voiceIntro, setVoiceIntro] = useState<{ url: string; duration: number } | null>(null);
  const [voiceCapture, setVoiceCapture] = useState<VoiceIntroState>({ phase: 'idle', elapsedSeconds: 0 });
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [playingVoiceProfId, setPlayingVoiceProfId] = useState<string | null>(null);
  const voicePlayerRef = React.useRef<{ profileId: string; audio: HTMLAudioElement } | null>(null);
  const [voiceRecorder] = useState(() => createVoiceIntroRecorder({
    onState: setVoiceCapture,
    onClip: (blob, duration) => setVoiceIntro({ url: URL.createObjectURL(blob), duration }),
    onError: (error) => setVoiceError(VOICE_INTRO_ERRORS[error]),
  }));
  const voiceIntroUrl = voiceIntro?.url;

  const stopVoicePlayback = React.useCallback((notify = true) => {
    const player = voicePlayerRef.current;
    voicePlayerRef.current = null;
    player?.audio.pause();
    if (notify) setPlayingVoiceProfId(null);
  }, []);

  useEffect(() => {
    if (voiceIntroUrl) return () => URL.revokeObjectURL(voiceIntroUrl);
  }, [voiceIntroUrl]);

  useEffect(() => {
    setVoiceIntro(null);
    setVoiceError(null);
    setVoiceCapture({ phase: 'idle', elapsedSeconds: 0 });
    setPlayingVoiceProfId(null);
    const releaseVoice = () => {
      voiceRecorder.cancel();
      stopVoicePlayback();
    };
    const handleVisibilityChange = () => {
      if (document.hidden) releaseVoice();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', releaseVoice);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', releaseVoice);
      voiceRecorder.cancel(false);
      stopVoicePlayback(false);
    };
  }, [props.userId, voiceRecorder, stopVoicePlayback]);

  const closeMyEdit = () => {
    voiceRecorder.cancel();
    if (voicePlayerRef.current?.profileId === 'self') stopVoicePlayback();
    setVoiceError(null);
    setMyEditOpen(false);
  };

  const [inboxOpen, setInboxOpen] = useState(false);
  const [inboxTab, setInboxTab] = useState<'threads' | 'requests'>('threads');
  const [komaNotifOpen, setKomaNotifOpen] = useState(false);
  const [respondedRequestIds, setRespondedRequestIds] = useState<Record<string, 'accepted' | 'declined'>>(() =>
    readCachedJson<Record<string, 'accepted' | 'declined'>>(`komanavi_koma_req_status_${props.userId ?? 'anon'}`, {})
  );
  const readNotifStorageKey = `komanavi_koma_notif_read_v1_${props.userId ?? 'anon'}`;
  const deletedNotifStorageKey = `komanavi_koma_notif_deleted_v1_${props.userId ?? 'anon'}`;
  const seenRequestStorageKey = `komanavi_koma_req_seen_v1_${props.userId ?? 'anon'}`;
  const loadStoredIds = (key: string): string[] => {
    const parsed = readCachedJson<unknown[]>(key, []);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  };
  const [readKomaNotifIds, setReadKomaNotifIdsRaw] = useState<string[]>(() => loadStoredIds(readNotifStorageKey));
  const [deletedKomaNotifIds, setDeletedKomaNotifIdsRaw] = useState<string[]>(() => loadStoredIds(deletedNotifStorageKey));
  const [seenRequestIds, setSeenRequestIdsRaw] = useState<string[]>(() => loadStoredIds(seenRequestStorageKey));
  const persistIds = (key: string, ids: string[]) => {
    writeCachedJson(key, ids.slice(-200));
  };
  const setReadKomaNotifIds = (updater: string[] | ((prev: string[]) => string[])) => {
    setReadKomaNotifIdsRaw((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      persistIds(readNotifStorageKey, next);
      return next;
    });
  };
  const setDeletedKomaNotifIds = (updater: string[] | ((prev: string[]) => string[])) => {
    setDeletedKomaNotifIdsRaw((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      persistIds(deletedNotifStorageKey, next);
      return next;
    });
  };
  const markRequestsSeen = (ids: string[]) => {
    if (ids.every((id) => seenRequestIds.includes(id))) return;
    const next = Array.from(new Set([...seenRequestIds, ...ids]));
    setSeenRequestIdsRaw(next);
    persistIds(seenRequestStorageKey, next);
    window.dispatchEvent(new CustomEvent('komanavi-koma-prefs-changed'));
  };
  const [activeKthId, setActiveKthId] = useState<string | null>(null);
  useEffect(() => {
    setActiveForegroundKomaThread(activeKthId);
    return () => setActiveForegroundKomaThread(null);
  }, [activeKthId]);
  const [viewer, setViewer] = useState<{ kthId: string; scene: KomaPhotoItem['scene'] } | null>(null);

  const myEditSheet = useExpandableSheet({ onClose: closeMyEdit });
  const msgLikeSheet = useExpandableSheet({ onClose: () => setMsgLikeTarget(null) });
  const komaScrollRef = useRef<HTMLDivElement>(null);
  const groupsRefreshRef = useRef<(() => Promise<void>) | null>(null);
  const feedRefreshRef = useRef<(() => Promise<void>) | null>(null);
  const komaPull = usePullToRefresh({
    getScrollTop: () => komaScrollRef.current?.scrollTop ?? 0,
    onRefresh: async () => {
      const unlockTask = fetchKomatomoUnlockStatus(props.uni, { forceRefresh: true }).then((next) => {
        setUnlockStatus(next);
        setUnlockLoaded(true);
      });
      await Promise.all([
        unlockTask,
        props.onRefresh?.(),
        komaMainView === 'groups' ? groupsRefreshRef.current?.() : feedRefreshRef.current?.(),
      ]);
    },
  });

  useOverlayLock(inboxOpen && !activeKthId, () => setInboxOpen(false));
  useOverlayLock(Boolean(searchTab) && !quickActionOpen && !inboxOpen, () => setSearchTab(null));
  useOverlayLock(Boolean(activeKthId), () => setActiveKthId(null));
  useOverlayLock(Boolean(sheetProfileId), () => setSheetProfileId(null));
  useOverlayLock(myEditOpen, closeMyEdit);
  useOverlayLock(Boolean(msgLikeTarget), () => setMsgLikeTarget(null));
  useOverlayLock(Boolean(viewer), () => setViewer(null));
  useSystemBarOverride(
    Boolean(viewer),
    { topColor: '#191F28', bottomColor: '#191F28', dark: true },
    { topColor: '#191F28', bottomColor: '#191F28', dark: true }
  );
  const myYearNum = Number(props.myYear.match(/^(\d)/)?.[1] ?? '3');
  const blockedSet = useMemo(() => new Set(props.blockedUserIds ?? []), [props.blockedUserIds]);
  const unreadCount = props.threads.filter(
    (t) => t.unread && !blockedSet.has(t.profileId) && !mutedKthIds.includes(t.id) && !deletedKthIds.includes(t.id)
  ).length;

  const cooldownScope = props.userId ?? 'local';
  const [komaCooldowns, setKomaCooldowns] = useState<KomaRequestCooldownMap>(() =>
    loadKomaRequestCooldowns(cooldownScope)
  );
  useEffect(() => {
    setKomaCooldowns(loadKomaRequestCooldowns(cooldownScope));
  }, [cooldownScope]);

  const incomingRequests = useMemo<KomaIncomingTalkRequest[]>(
    () =>
      derivePendingKomaRequests({
        profiles: props.profiles,
        threads: props.threads,
        incomingIcebreakers: props.incomingIcebreakerRequests,
        deletedThreadIds: deletedKthIds,
        blockedIds: props.blockedUserIds,
        respondedRequestIds,
        allowDemoFallback: IS_DEMO_SEED_ENABLED,
      }),
    [props.profiles, props.threads, props.incomingIcebreakerRequests, deletedKthIds, props.blockedUserIds, respondedRequestIds]
  );

  useEffect(() => {
    const uid = props.userId;
    if (!uid || !/^[0-9a-f-]{36}$/i.test(uid)) return;
    let cancelled = false;
    void fetchKomaRequestStatuses(uid).then((remote) => {
      if (cancelled || Object.keys(remote).length === 0) return;
      setRespondedRequestIds((prev) => {
        const next = { ...remote, ...prev };
        if (typeof window !== 'undefined') {
          writeCachedJson(`komanavi_koma_req_status_${uid}`, next);
          window.dispatchEvent(new CustomEvent('komanavi-koma-prefs-changed'));
        }
        return next;
      });
    });
    void fetchKomaRequestCooldownTimestamps(uid).then((remoteTimes) => {
      if (cancelled || Object.keys(remoteTimes).length === 0) return;
      setKomaCooldowns((prev) => {
        let changed = false;
        const next: KomaRequestCooldownMap = { ...prev };
        for (const [peerId, info] of Object.entries(remoteTimes)) {
          if (info.declinedAtMs && !next[peerId]?.rejectedAtMs) {
            next[peerId] = { ...(next[peerId] ?? {}), rejectedAtMs: info.declinedAtMs };
            changed = true;
          }
        }
        if (!changed) return prev;
        saveKomaRequestCooldowns(cooldownScope, next);
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [props.userId, cooldownScope]);

  const markRequestStatus = (profileId: string, decision: 'accepted' | 'declined'): Promise<void> => {
    const remotePromise =
      props.userId && /^[0-9a-f-]{36}$/i.test(props.userId)
        ? upsertKomaRequestStatus(props.userId, profileId, decision)
        : Promise.resolve();
    setRespondedRequestIds((prev) => {
      const next = { ...prev, [profileId]: decision };
      if (typeof window !== 'undefined') {
        writeCachedJson(`komanavi_koma_req_status_${props.userId ?? 'anon'}`, next);
        window.dispatchEvent(new CustomEvent('komanavi-koma-prefs-changed'));
      }
      return next;
    });
    return remotePromise;
  };

  const handleAcceptIncomingRequest = (req: KomaIncomingTalkRequest) => {
    const icePromise = req.icebreakerId
      ? updateIcebreakerRequestStatus(req.icebreakerId, 'accepted')
      : Promise.resolve(true);
    if (req.icebreakerId) {
      props.onRespondIcebreakerRequest?.(req.icebreakerId, 'accepted');
    }
    const statusWritePromise = Promise.all([
      markRequestStatus(req.profile.id, 'accepted'),
      icePromise,
    ]).then(() => undefined);
    let matchPushSent = false;
    const triggerMatchPush = (remoteThreadId?: string) => {
      if (matchPushSent) return;
      if (!props.userId || !/^[0-9a-f-]{36}$/i.test(req.profile.id)) return;
      matchPushSent = true;
      void statusWritePromise.finally(() => {
        void dispatchSocialPushEvent({
          eventType: 'koma_match',
          targetUserId: req.profile.id,
          threadId: remoteThreadId && /^[0-9a-f-]{36}$/i.test(remoteThreadId) ? remoteThreadId : undefined,
        });
      });
    };
    const kthId = props.onStartChat(req.profile.id, {
      name: req.profile.name,
      sub: `${props.uni} ${req.profile.faculty}`,
      doodleIdx: 0,
      receivedRequest: req.message.trim(),
      onRemoteThreadReady: (remoteThreadId) => {
        triggerMatchPush(remoteThreadId);
      },
    });
    if (deletedKthIds.includes(kthId)) {
      persistKomaThreadPrefs({ deleted: deletedKthIds.filter((id) => id !== kthId) });
    }
    props.onMarkThreadRead(kthId);
    setInboxTab('threads');
    setActiveKthId(kthId);
    if (/^[0-9a-f-]{36}$/i.test(kthId)) {
      triggerMatchPush(kthId);
    }
    void hapticSuccess();
  };

  const handleDeclineIncomingRequest = (req: KomaIncomingTalkRequest) => {
    if (req.icebreakerId) {
      void updateIcebreakerRequestStatus(req.icebreakerId, 'declined');
      props.onRespondIcebreakerRequest?.(req.icebreakerId, 'declined');
    }
    markRequestStatus(req.profile.id, 'declined');
    setKomaCooldowns(recordKomaRequestRejected(cooldownScope, req.profile.id));
    void hapticLight();
  };

  const handleBlockFromRequest = async (req: KomaIncomingTalkRequest) => {
    if (!props.onBlockProfile || !props.userId) {
      props.onToast?.('ログイン状態を確認できません。再ログインしてください');
      return;
    }
    try {
      await props.onBlockProfile(req.profile.id, req.profile.name);
      if (req.icebreakerId) {
        await updateIcebreakerRequestStatus(req.icebreakerId, 'declined');
        props.onRespondIcebreakerRequest?.(req.icebreakerId, 'declined');
      }
      await markRequestStatus(req.profile.id, 'declined');
    } catch {
      props.onToast?.('ブロックできませんでした。もう一度試してください');
    }
  };

  // Match strictly on Official Konomi Cards
  const { myKonomiCards, myCourseNames } = props;
  const myOfficialCards = useMemo(() => new Set(myKonomiCards.filter((card) => OFFICIAL_CARD_SET.has(card))), [myKonomiCards]);
  const getSharedOfficialCards = React.useCallback((prof: KomaProfile) =>
    prof.konomiCards.filter((card) => myOfficialCards.has(card)), [myOfficialCards]);

  const getCommonCourseMatches = React.useCallback((prof: KomaProfile): string[] => {
    const partnerCourses = prof.commonCourses ?? [];
    if (!myCourseNames || myCourseNames.length === 0) return [];
    return myCourseNames.filter((mc) =>
      partnerCourses.some((pc) => mc.includes(pc) || pc.includes(mc))
    );
  }, [myCourseNames]);

  const getMatchedFreeSlots = (prof: KomaProfile): string[] => {
    if (!props.myFreeSlotLabels || props.myFreeSlotLabels.length === 0) return prof.freeMatch;
    const overlap = prof.freeMatch.filter((slot) => props.myFreeSlotLabels?.includes(slot));
    return overlap.length > 0 ? overlap : prof.freeMatch;
  };

  const openProfileSheet = (prof: KomaProfile) => {
    setSheetProfileId(prof.id);
  };
  const hasRequiredKomaPhotos = props.myPhotos.length >= 1;
  const komaTourSeenKey = `komanavi_koma_tour_seen_v1_${props.userId || 'local'}`;

  const requestFirstKomaTour = () => {
    if (komaTourStartedRef.current) return;
    if (readCachedString(komaTourSeenKey, '')) return;
    setKomaTourPending(true);
  };

  useEffect(() => {
    if (!hasRequiredKomaPhotos || !komaTourPending) return;
    const id = requestAnimationFrame(() => {
      komaTourStartedRef.current = true;
      setKomaTourPending(false);
      setKomaTourStepIdx(0);
      setKomaTourCompletedIds([]);
      setKomaMainView('groups');
      setQuickActionOpen(false);
      setInboxOpen(false);
      setKomaNotifOpen(false);
      setKomaTourActive(true);
      writeCachedString(komaTourSeenKey, '1');
    });
    return () => cancelAnimationFrame(id);
  }, [hasRequiredKomaPhotos, komaTourPending, komaTourSeenKey]);

  // Keep KomaTomo tutorial tab in sync with step requirements so spotlight target is always mounted
  useEffect(() => {
    if (!komaTourActive) return;
    const step = KOMA_POST_ONBOARDING_STEPS[komaTourStepIdx];
    if (step?.id === 'koma_tour_create' && komaMainView !== 'groups') {
      setKomaMainView('groups');
    }
  }, [komaMainView, komaTourActive, komaTourStepIdx]);

  const toggleKomaVoiceRecord = () => {
    if (!FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures) return;
    if (voiceCapture.phase === 'requesting') voiceRecorder.cancel();
    else if (voiceCapture.phase === 'recording') voiceRecorder.stop();
    else if (voiceCapture.phase === 'idle') {
      stopVoicePlayback();
      setVoiceError(null);
      void voiceRecorder.start();
    }
  };

  const toggleProfileVoicePlay = (profId: string, url?: string) => {
    const wasPlaying = voicePlayerRef.current?.profileId === profId;
    stopVoicePlayback();
    if (wasPlaying || !url || !/^(?:https?:\/\/|blob:)/i.test(url)) return;
    const audio = new Audio(url);
    const player = { profileId: profId, audio };
    voicePlayerRef.current = player;
    setPlayingVoiceProfId(profId);
    if (profId === 'self') setVoiceError(null);
    const handlePlaybackError = () => {
      if (voicePlayerRef.current !== player) return;
      stopVoicePlayback();
      if (profId === 'self') setVoiceError('録音を再生できませんでした。');
    };
    audio.onended = () => {
      if (voicePlayerRef.current === player) stopVoicePlayback();
    };
    audio.onerror = handlePlaybackError;
    void audio.play().catch(handlePlaybackError);
  };

  const recordButtonLabel = {
    idle: voiceIntro ? '録り直す' : '録音する',
    requesting: 'キャンセル',
    recording: `停止 (${voiceCapture.elapsedSeconds}s/${VOICE_INTRO_LIMIT_SECONDS}s)`,
    stopping: '処理中…',
  }[voiceCapture.phase];

  const visibleProfiles = useMemo(() => {
    const list = props.profiles.filter((p) => {
      if (blockedSet.has(p.id)) return false;
      // Once connected, hide profile card from discovery feed (conversations live in Messages)
      if (p.matched) return false;
      // Strict Everytime-grade separation between 在学生 and OB・OG pools
      if (props.accountRoleMode === 'obog') {
        if (!p.isObOg) return false;
      } else {
        if (p.isObOg) return false;
      }
      if (tabMode === 'same_course' && getCommonCourseMatches(p).length === 0) return false;
      if (tabMode === 'same_faculty') {
        const myFac = (props.myFaculty ?? '').trim();
        if (!myFac || (p.faculty ?? '').trim() !== myFac) return false;
      }
      if (tabMode === 'same_free') {
        if (!p.freeMatch.some((slot) => !props.myFreeSlotLabels || props.myFreeSlotLabels.includes(slot))) {
          return false;
        }
      }
      return true;
    });

    const getSortKey = (profile: KomaProfile) => {
      return (profile.createdOrder ?? 99) / 60 -
        (getCommonCourseMatches(profile).length * 6 + getSharedOfficialCards(profile).length * 3);
    };
    return list.map((profile) => ({ profile, sortKey: getSortKey(profile) }))
      .sort((a, b) => a.sortKey - b.sortKey)
      .map(({ profile }) => profile);
  }, [
    props.profiles,
    getSharedOfficialCards,
    props.myFaculty,
    props.myFreeSlotLabels,
    getCommonCourseMatches,
    blockedSet,
    props.accountRoleMode,
    tabMode,
  ]);

  const sheetProfile = sheetProfileId ? props.profiles.find((p) => p.id === sheetProfileId) ?? null : null;
  const activeThread = activeKthId
    ? props.threads.find((t) => t.id === activeKthId || t.clientTempId === activeKthId) ?? null
    : null;
  useEffect(() => {
    if (activeThread && activeKthId && activeThread.id !== activeKthId) {
      setActiveKthId(activeThread.id);
    }
  }, [activeThread, activeKthId]);
  const markThreadReadRef = React.useRef(props.onMarkThreadRead);
  markThreadReadRef.current = props.onMarkThreadRead;
  useEffect(() => {
    if (activeThread?.unread) {
      markThreadReadRef.current(activeThread.id);
    }
  }, [activeThread?.id, activeThread?.unread]);

  useEffect(() => {
    if (activeKthId || !props.userId || props.threads.length === 0) return;
    const refs: string[] = [];
    for (const thread of props.threads.slice(0, 12)) {
      const msgs = thread.messages ?? [];
      let picked = 0;
      for (let i = msgs.length - 1; i >= 0 && picked < 3; i -= 1) {
        const m = msgs[i];
        if (m?.mediaType === 'image' && m.mediaUrl) {
          refs.push(m.mediaUrl);
          picked += 1;
        }
      }
      if (refs.length >= 30) break;
    }
    if (refs.length > 0) {
      void prewarmPrivateChatThumbsFromDisk(refs, props.userId);
    }
  }, [activeKthId, props.threads, props.userId]);

  const formatProfileMetaLine = (prof: KomaProfile) => formatKomaProfileMetaLine(prof, props.uni);

  const isMasterUser = Boolean(props.isAdminUser);

  const komaNotifItems = useMemo<AppNotificationItem[]>(() => {
    const items: AppNotificationItem[] = [];
    const deletedSet = new Set(deletedKomaNotifIds);
    incomingRequests.forEach((req) => {
      const nid = `knotif_req_${req.id}`;
      if (deletedSet.has(nid)) return;
      items.push({
        id: nid,
        kind: 'like',
        title: `${req.profile.name}さんからトークリクエスト`,
        body: req.message.trim() || '新しいトークリクエストが届いています。',
        time: req.receivedAt,
        read: readKomaNotifIds.includes(nid) || seenRequestIds.includes(req.id),
        komaAction: 'requests',
        komaProfileId: req.profile.id,
      });
    });
    return items;
  }, [incomingRequests, readKomaNotifIds, deletedKomaNotifIds, seenRequestIds]);

  const komaUnreadNotifCount = komaNotifItems.filter((n) => !n.read).length;

  const {
    imagePreviewTask,
    openImagePreview,
    closeImagePreview,
    confirmImagePreview,
  } = useImageUploadPreview((msg) => {
    setWizardError(msg);
    props.onToast?.(msg);
  });

  const handleUploadKomaPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void openImagePreview(
      file,
      async (edited) => {
        const targetFile = edited[0] ?? file;
        const dataUrl = await compressImageFileToDataUrl(targetFile, 1280);
        if (!dataUrl) {
          props.onToast?.('画像を読み込めませんでした。別の写真をお試しください');
          return;
        }
        const isDup = await isDuplicateKomaPhoto(
          dataUrl,
          draftPhotos.map((p) => p.customUrl)
        );
        if (isDup) {
          props.onToast?.('同じ写真は登録できません');
          return;
        }
        setDraftPhotos((prev) => [
          ...prev.slice(0, 4),
          { scene: 'campus_coffee', caption: 'マイフォト', customUrl: dataUrl },
        ]);
      },
      {
        title: 'コマ友写真のサイズ・切り抜き',
        defaultAspect: '4:5',
        allowAspectPresets: ['4:5', '1:1', 'original'],
        defaultMaxSide: 1280,
      }
    );
  };

  const handleCreatePrivateCard = () => {
    const clean = newPrivateCardDraft.trim().replace(/^#/, '');
    if (clean.length < 2) {
      props.onToast?.('2文字以上で入力してください');
      return;
    }
    props.onCreatePrivateKonomiCard(clean);
    setNewPrivateCardDraft('');
  };

  const handleGatePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const files = Array.from(e.target.files ?? []).slice(0, Math.max(0, 4 - gatePhotos.length));
    e.target.value = '';
    if (files.length === 0) return Promise.resolve();
    setWizardError(null);
    return openImagePreview(
      files,
      async (editedFiles) => {
        const knownUrls: Array<string | undefined | null> = gatePhotos.map((p) => p.customUrl);
        const knownFileSigs = new Set<string>();
        const added: KomaPhotoItem[] = [];
        let blockedDuplicate = false;
        let failedCount = 0;

        for (const file of editedFiles) {
          const fileSig = `${file.name}:${file.size}:${file.lastModified}`;
          if (knownFileSigs.has(fileSig)) {
            blockedDuplicate = true;
            continue;
          }
          const dataUrl = await compressImageFileToDataUrl(file, 1280);
          if (!dataUrl) {
            failedCount += 1;
            continue;
          }
          const isDup = await isDuplicateKomaPhoto(dataUrl, knownUrls);
          if (isDup) {
            blockedDuplicate = true;
            continue;
          }
          knownFileSigs.add(fileSig);
          knownUrls.push(dataUrl);
          added.push({ scene: 'campus_coffee', caption: '', customUrl: dataUrl });
        }

        if (added.length > 0) {
          setGatePhotos((prev) => {
            const existingSet = new Set(prev.map((p) => p.customUrl).filter(Boolean));
            const fresh = added.filter((item) => !item.customUrl || !existingSet.has(item.customUrl));
            return [...prev, ...fresh].slice(0, 4);
          });
        }
        if (blockedDuplicate) {
          const msg = '同じ写真は登録できません';
          setWizardError(msg);
          props.onToast?.(msg);
        } else if (failedCount > 0 && added.length === 0) {
          const msg = '画像を読み込めませんでした。別の写真をお試しください';
          setWizardError(msg);
          props.onToast?.(msg);
        }
      },
      {
        title: 'コマ友写真のサイズ・切り抜き',
        defaultAspect: '4:5',
        allowAspectPresets: ['4:5', '1:1', 'original'],
        defaultMaxSide: 1280,
      }
    );
  };

  const saveQaToSupabase = async (qaItems: { q: string; a: string }[]) => {
    if (!isSupabaseConfigured || !supabase || !props.userId) return;
    try {
      await supabase.rpc('save_koma_profile_extras_v10', {
        p_qa: qaItems.slice(0, 5),
        p_stealth_asiato: true,
      });
    } catch {
      // ignore offline
    }
  };

  const handleCompletePhotoGate = () => {
    setWizardError(null);
    const uploaded = gatePhotos
      .filter((p) => Boolean(p.customUrl))
      .map((p) => ({ ...p, caption: (p.caption ?? '').trim().slice(0, 20) }));

    const isAvatarMode =
      uploaded.length === 1 && Boolean(uploaded[0]?.customUrl?.startsWith('/assets/doodles/doodle_'));

    if (!isAvatarMode && uploaded.length < 1) {
      setWizardStep(1);
      setWizardError('写真を1枚以上登録するか、アバターから1つ選択してください');
      return;
    }

    if (!draftPurpose || !draftSpecs.age) {
      setWizardStep(2);
      setWizardError('主な利用目的・年齢（18〜29歳）を選択してください');
      return;
    }
    if (draftSpecs.meetPref.trim().length < 2) {
      setWizardStep(3);
      setWizardError('大学生活スタイルを選択または2文字以上で入力してください');
      return;
    }
    if (!draftSpecs.birthplace) {
      setWizardStep(4);
      setWizardError('出身地を選択してください');
      return;
    }
    const focusList = parseFocusAreaList(draftSpecs.holiday);
    if (focusList.length < 2) {
      setWizardStep(5);
      setWizardError('興味のあるテーマを2つ以上選んでください');
      return;
    }

    const resolvedBio = draftSpecs.bio.trim();

    const cleanQa = draftQa.slice(0, 5);
    writeCachedJson(qaStorageKey, cleanQa);
    void saveQaToSupabase(cleanQa);

    props.onUpdateMyKomaProfile({
      konomiCards: draftKonomi.filter((c) => OFFICIAL_CARD_SET.has(c)),
      specs: {
        ...draftSpecs,
        bio: resolvedBio,
        mbti: draftSpecs.mbti || '未設定',
      },
      photos: uploaded,
      purposeBadge: draftPurpose,
      showFaculty: draftShowFaculty,
      showGrade: draftShowGrade,
      qa: cleanQa,
    });
    requestFirstKomaTour();
  };

  const handleSaveMyCard = () => {
    const cleanNick = draftNickname.trim().slice(0, 24);
    if (!cleanNick) {
      props.onToast?.('ニックネームを入力してください');
      return;
    }
    const validPhotos = draftPhotos.filter((p) => Boolean(p.customUrl)).map((p) => ({
      ...p,
      caption: (p.caption ?? '').trim().slice(0, 20),
    }));
    const finalPhotos: KomaPhotoItem[] =
      validPhotos.length > 0 ? validPhotos : [{ scene: 'campus_coffee', caption: 'キャンパスアバター' }];
    const cleanQa = draftQa.slice(0, 5);
    writeCachedJson(qaStorageKey, cleanQa);
    void saveQaToSupabase(cleanQa);
    props.onUpdateMyKomaProfile({
      nickname: cleanNick,
      konomiCards: draftKonomi.filter((c) => OFFICIAL_CARD_SET.has(c)),
      specs: draftSpecs,
      photos: finalPhotos,
      purposeBadge: (draftPurpose || props.myPurposeBadge) as KomaPurposeBadge,
      showFaculty: draftShowFaculty,
      showGrade: draftShowGrade,
      qa: cleanQa,
    });
    closeMyEdit();
  };

  const attemptLike = (prof: KomaProfile, likeMsg?: string, isFreePick = false) => {
    const cleanMsg = likeMsg?.trim();
    if (prof.liked && !cleanMsg) {
      props.onToast?.('送信済みのトークリクエストは取り消せません');
      return false;
    }
    const cooldownStatus = getKomaRequestBlockStatus(komaCooldowns, prof.id);
    if (cooldownStatus.blocked && !prof.matched) {
      props.onToast?.(cooldownStatus.message ?? '現在この相手へは再申請できません');
      return false;
    }
    const cost = isFreePick && !cleanMsg ? 0 : TALK_REQUEST_COST;
    if (!isMasterUser && !prof.liked && likesLeft < cost) {
      if (!iapEnabled) {
        props.onToast?.(`本日のリクエスト上限（${dailyLimit}回）に達しました · ${resetCountdown}`);
      }
      return false;
    }
    void triggerLightHaptic();
    setKomaCooldowns(recordKomaRequestSent(cooldownScope, prof.id));
    props.onToggleLike(prof.id, cleanMsg, isFreePick && !cleanMsg);
    if (prof.receivedLike) {
      setSheetProfileId(null);
    }
    return true;
  };

  const requestLikeWithConfirm = (
    prof: KomaProfile,
    likeMsg?: string,
    isFreePick = false,
    onSent?: () => void
  ) => {
    const cleanMsg = likeMsg?.trim();
    if (prof.liked && !cleanMsg) {
      props.onToast?.('送信済みのトークリクエストは取り消せません');
      return;
    }
    const cooldownStatus = getKomaRequestBlockStatus(komaCooldowns, prof.id);
    if (cooldownStatus.blocked && !prof.matched) {
      props.onToast?.(cooldownStatus.message ?? '現在この相手へは再申請できません');
      return;
    }
    const cost = isFreePick && !cleanMsg ? 0 : TALK_REQUEST_COST;
    if (!isMasterUser && !prof.liked && likesLeft < cost) {
      if (!iapEnabled) {
        props.onToast?.(`本日のリクエスト上限（${dailyLimit}回）に達しました · ${resetCountdown}`);
      }
      return;
    }
    setPendingConfirm({
      title: `${prof.name}さんにトークリクエストを送りますか？`,
      message: cleanMsg
        ? 'ひとことメッセージを添えてトークリクエストを送信します（有効期限3日間・辞退時1ヶ月再申請不可）。'
        : '本日の残りリクエストから1件として送信します（有効期限3日間・送信後は3日間再申請不可）。',
      confirmLabel: 'トークリクエストを送る',
      onConfirm: () => {
        setPendingConfirm(null);
        if (attemptLike(prof, likeMsg, isFreePick)) {
          onSent?.();
        }
      },
    });
  };

  useEffect(() => {
    if (!inboxOpen && searchTab === 'talk') setSearchTab(null);
  }, [inboxOpen, searchTab]);

  const selectCommunityTab = (tab: CommunityTab, talkTab: 'threads' | 'requests' = 'threads') => {
    setSearchTab(null);
    if (tab === 'talk' || tab === 'my') {
      if (props.isGuest) {
        props.onRequireAuthGate?.('在学生認証後に利用できます。', 'コマ友');
        return;
      }
      if (tab === 'talk') {
        setActiveKthId(null);
        setSheetProfileId(null);
        setInboxTab(talkTab);
        setInboxOpen(true);
      } else {
        setInboxOpen(false);
        setActiveKthId(null);
        setSheetProfileId(null);
        if (FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed) setOpenMyIgProfileSeq((s) => s + 1);
        else openProfileSettings();
      }
    } else {
      setInboxOpen(false);
      setActiveKthId(null);
      switchKomaMainView(tab);
    }
  };

  // One gesture owner covers the header, topic strip, results and empty space.
  // When crossing sections, enter on the adjacent topic so a reverse swipe undoes it.
  const [groupFilter, setGroupFilter] = useState<GroupFilter>('すべて');
  const [feedFilter, setFeedFilter] = useState<FeedFilter>('すべて');
  const [groupResetSeq, setGroupResetSeq] = useState(0);
  const [feedResetSeq, setFeedResetSeq] = useState(0);
  const onKomaRefreshRef = useRef(props.onRefresh);
  onKomaRefreshRef.current = props.onRefresh;
  const scrollToTop = () => komaScrollRef.current?.scrollTo({ top: 0 });
  const chooseGroup = (filter: GroupFilter) => { setGroupFilter(filter); scrollToTop(); };
  const chooseFeed = (filter: FeedFilter) => { setFeedFilter(filter); scrollToTop(); };
  const resetCurrentTab = (id: CommunityTab) => {
    setSearchTab(null);
    if (id === 'groups') {
      setGroupFilter('すべて');
      setGroupResetSeq((s) => s + 1);
      scrollToTop();
      void groupsRefreshRef.current?.();
    } else if (id === 'feed') {
      setFeedFilter('すべて');
      setFeedResetSeq((s) => s + 1);
      scrollToTop();
      void feedRefreshRef.current?.();
    }
  };
  useEffect(() => {
    if (!props.resetSignal) return;
    setSearchTab(null);
    setGroupFilter('すべて');
    setFeedFilter('すべて');
    setGroupResetSeq((s) => s + 1);
    setFeedResetSeq((s) => s + 1);
    scrollToTop();
    void onKomaRefreshRef.current?.();
    void groupsRefreshRef.current?.();
    void feedRefreshRef.current?.();
  }, [props.resetSignal]);
  const swipeOptions = { onLock: komaPull.cancelPull, disabled: inboxOpen || quickActionOpen };
  const groupsSwipe = categorySwipeOptions(props.isGuest ? ['すべて'] : GROUP_FILTERS, groupFilter, chooseGroup, {
    ...swipeOptions,
    right: props.onSwipeToMap,
    left: () => {
      if (!FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed) return selectCommunityTab('talk');
      chooseFeed('すべて');
      selectCommunityTab('feed');
    },
  });
  const feedSwipe = categorySwipeOptions(props.isGuest ? ['すべて'] : FEED_FILTERS, feedFilter, chooseFeed, {
    ...swipeOptions,
    right: () => {
      chooseGroup(props.isGuest ? 'すべて' : GROUP_FILTERS[GROUP_FILTERS.length - 1]);
      selectCommunityTab('groups');
    },
    left: () => selectCommunityTab('talk'),
  });
  const communitySwipe = useCommunitySwipe(komaMainView === 'groups' ? groupsSwipe : feedSwipe);

  const openProfileSettings = () => {
    setDraftNickname(props.myName ?? '');
    setDraftSpecs(props.mySpecs);
    setDraftKonomi(props.myKonomiCards.filter((c) => OFFICIAL_CARD_SET.has(c)));
    setDraftPhotos(props.myPhotos);
    setDraftPurpose(props.myPurposeBadge);
    setDraftShowFaculty(props.myShowFaculty);
    setDraftShowGrade(props.myShowGrade);
    setMyEditOpen(true);
  };

  const closeMenuDrawerOnly = () => {
    setQuickActionOpen(false);
    setSearchTab(null);
  };

  const navigateFromMenu = () => {
    menuOrigin.current?.();
    menuOrigin.current = undefined;
    menuOriginTabRef.current = null;
    setSheetProfileId(null);
    setQuickActionOpen(false);
    setSearchTab(null);
  };

  const renderCommunityChrome = (tab: CommunityTab, close?: () => void, part: 'all' | 'header' | 'nav' = 'all') => {
    const showTutorialTargets = !close;
    const openMenu = () => {
      menuOrigin.current = close;
      menuOriginTabRef.current = tab;
      setQuickActionOpen(true);
    };
    const tabProps = (id: CommunityTab) => ({
      'aria-current': tab === id ? 'page' as const : undefined,
      onClick: () => {
        if (tab === id && typeof resetCurrentTab === 'function') resetCurrentTab(id);
        if (tab === id) return;
        close?.();
        selectCommunityTab(id);
      },
      className: 'kn-press flex min-w-0 flex-1 flex-col gap-0.5 items-center justify-center min-h-[48px] whitespace-nowrap text-[11px] leading-[15px] ' +
        (tab === id ? 'font-bold text-[var(--kn-link)]' : 'font-medium text-[var(--kn-text-muted)]'),
      children: (
        <>
          <span className="relative">
            <CampusIcon name={communityIcons[id]} className={tab === id ? 'w-6 h-6 text-[var(--kn-brand)]' : 'w-6 h-6'} />
            {id === 'talk' && (unreadCount > 0 || hasUnreadGroups || incomingRequests.some((r) => !seenRequestIds.includes(r.id))) && (
              <span aria-label="未読メッセージあり" className="absolute -right-1 top-0 w-2 h-2 rounded-full bg-[#F04452]" />
            )}
          </span>
          {id === 'my' ? 'マイ' : communityTitles[id]}
        </>
      ),
    });

    return (
    <>
      {part !== 'nav' && (
      <div className={`shrink-0 bg-[var(--kn-surface)] ${tab === 'feed' ? 'pb-1' : tab === 'talk' || tab === 'my' ? 'pb-[14px]' : ''} ${close ? 'pt-[var(--sat)]' : ''}`}>
        <AppHeader variant="canvas" title={communityTitles[tab]}
          className="!bg-[var(--kn-surface)]" right={
          <div className="flex gap-1">
            <button type="button" aria-label="検索" aria-expanded={searchTab === tab}
              className="grid place-items-center w-[40px] h-[40px] bg-brand text-white rounded-full kn-press outline-none focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--kn-border-focus)] focus-visible:outline-offset-2"
              onClick={() => {
                if (props.isGuest) return props.onRequireAuthGate?.('検索には在学生認証が必要です。', 'コマ友');
                if (!close) komaScrollRef.current?.scrollTo({ top: 0 });
                setSearchTab(searchTab === tab ? null : tab);
              }}>
              <CampusIcon name="search" className="w-[24px] h-[24px]" />
            </button>
            <button type="button" aria-label="メニュー" className="relative grid place-items-center w-[40px] h-[40px] text-ink-primary rounded-full kn-press outline-none focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--kn-border-focus)]"
              onClick={() => props.isGuest ? props.onRequireAuthGate?.('在学生認証後に利用できます。', 'コマ友') : openMenu()}>
              <CampusIcon name="menu" className="w-[23px] h-[23px]" />
              {komaUnreadNotifCount > 0 && <span aria-label="未読通知あり" className="absolute top-1 right-1 w-2 h-2 rounded-full bg-[#F04452]" />}
            </button>
          </div>
        } />
      </div>
      )}
      {part !== 'header' && (
      <>
      {!props.isGuest && (tab === 'groups' || tab === 'feed') && (
        <button
          type="button"
          aria-label={tab === 'groups' ? 'グループを作成' : '投稿を作成'}
          data-tutorial-target={showTutorialTargets && tab === 'groups' ? 'tutorial-koma-create-group' : undefined}
          data-no-chapter-swipe="strict"
          data-community-control
          disabled={tab === 'groups' && !komaTourActive && !(supabase && props.userId) && !IS_DEMO_SEED_ENABLED}
          onClick={() => {
            if (tab === 'groups') setOpenCreateGroupSeq((s) => s + 1);
            else setOpenComposerSeq((s) => s + 1);
          }}
          className="absolute z-40 right-5 bottom-[calc(env(safe-area-inset-bottom)+82px)] grid place-items-center w-[52px] h-[52px] rounded-full bg-[var(--kn-brand)] text-white shadow-[var(--kn-shadow-sm)] disabled:opacity-40 kn-press"
        >
          {tab === 'groups' ? (
            <CampusIcon name="plus" className="w-[26px] h-[26px]" />
          ) : (
            <CampusIcon name="edit" className="w-[23px] h-[23px]" />
          )}
        </button>
      )}
      <nav aria-label="コマ友" data-community-control data-no-chapter-swipe="strict" data-no-pull-refresh="true"
         className="absolute inset-x-3 bottom-[calc(var(--sab)+10px)] z-40 mx-auto max-w-lg flex flex-nowrap items-center rounded-full bg-[var(--kn-surface)] shadow-[0_4px_20px_rgba(25,31,40,0.12)] px-2 py-1.5">
        <button type="button" aria-label="コマナビに戻る" onClick={() => { close?.(); setInboxOpen(false); setActiveKthId(null); setQuickActionOpen(false); setSearchTab(null); props.onExit(); }}
          className="grid w-12 shrink-0 place-items-center min-h-[48px] kn-press">
          <span className="grid place-items-center w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]">
            <CampusIcon name="back" className="w-[24px] h-[24px]" />
          </span>
        </button>
        {showTutorialTargets ? (
          <>
            <button type="button" data-tutorial-target="tutorial-koma-tab-groups" {...tabProps('groups')} />
            {FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed && <button type="button" data-tutorial-target="tutorial-koma-tab-feed" {...tabProps('feed')} />}
            <button type="button" {...tabProps('talk')} />
            <button type="button" data-tutorial-target="tutorial-koma-profile-btn" {...tabProps('my')} />
          </>
        ) : (
          <>
            <button type="button" {...tabProps('groups')} />
            {FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed && <button type="button" {...tabProps('feed')} />}
            <button type="button" {...tabProps('talk')} />
            <button type="button" {...tabProps('my')} />
          </>
        )}
      </nav>
      </>
      )}
    </>
    );
  };

  if (!komaTourActive && (!unlockLoaded || !unlockStatus.isUnlocked)) {
    return (
      <ModalPortalThemeProvider themeClassName="kn-koma-theme">
        <div
          ref={komaPull.containerRef}
          {...komaPull.handlers}
          className="kn-koma-theme relative h-full w-full max-w-full overflow-hidden flex flex-col bg-[var(--kn-bg)]"
        >
          <PullToRefreshIndicator
            indicatorRef={komaPull.indicatorRef}
            pullPx={komaPull.pullPx}
            refreshing={komaPull.refreshing}
            armed={komaPull.armed}
          />
          <div
            ref={komaPull.contentRef}
            style={komaPull.contentStyle}
            {...communitySwipe}
            data-no-chapter-swipe="strict"
            className={`relative z-10 flex flex-col flex-1 min-h-0 touch-pan-y bg-[var(--kn-bg)] ${komaPull.contentClassName}`}
          >
            <div className="shrink-0 bg-[var(--kn-surface)]">
              <AppHeader
                variant="canvas"
                title={`${props.uni} のコマ友`}
                className="!bg-[var(--kn-surface)]"
                right={
                  <button
                    type="button"
                    aria-label="コマナビに戻る"
                    onClick={props.onExit}
                    className="grid place-items-center w-[40px] h-[40px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] kn-press"
                  >
                    <CampusIcon name="back" className="w-[22px] h-[22px]" />
                  </button>
                }
              />
            </div>
            <div
              ref={komaScrollRef}
              className="relative min-h-0 flex-1 w-full max-w-full overflow-y-auto overflow-x-hidden no-scrollbar pb-[calc(24px+var(--sab))] touch-pan-y bg-[var(--kn-bg)]"
            >
              {!unlockLoaded ? (
                <div className="px-4 py-8 flex justify-center">
                  <div className="w-full max-w-[344px] bg-[var(--kn-surface)] rounded-[20px] p-6 shadow-[var(--kn-shadow-sm)] space-y-4">
                    <div className="h-5 w-32 mx-auto rounded-full bg-[var(--kn-surface-subtle)] animate-pulse" />
                    <div className="h-2.5 w-full rounded-full bg-[var(--kn-surface-subtle)] animate-pulse" />
                    <div className="h-12 w-full rounded-[14px] bg-[var(--kn-surface-subtle)] animate-pulse" />
                  </div>
                </div>
              ) : (
                <KomaTomoUnlockGate
                  universityName={props.uni}
                  status={unlockStatus}
                  isGuest={Boolean(props.isGuest)}
                  onRequireAuthGate={props.onRequireAuthGate}
                  onToast={props.onToast}
                />
              )}
            </div>
          </div>
        </div>
      </ModalPortalThemeProvider>
    );
  }

  if (props.isGuest) {
    const isGroupPreview = komaMainView === 'groups';
    return (
      <ModalPortalThemeProvider themeClassName="kn-koma-theme">
      <div
        ref={komaPull.containerRef}
        {...komaPull.handlers}
        className="kn-koma-theme relative h-full w-full max-w-full overflow-hidden flex flex-col bg-[var(--kn-surface)]"
      >
        <PullToRefreshIndicator
          indicatorRef={komaPull.indicatorRef}
          pullPx={komaPull.pullPx}
          refreshing={komaPull.refreshing}
          armed={komaPull.armed}
        />
        <div
          ref={komaPull.contentRef}
          style={komaPull.contentStyle}
          {...communitySwipe}
          data-no-chapter-swipe="strict"
          className={`relative z-10 flex flex-col flex-1 min-h-0 touch-pan-y bg-[var(--kn-surface)] ${komaPull.contentClassName}`}
        >
        {renderCommunityChrome(komaMainView, undefined, 'header')}
        <div
          ref={komaScrollRef}
          className="relative min-h-0 flex-1 w-full max-w-full overflow-y-auto overflow-x-hidden no-scrollbar pb-28 touch-pan-y bg-[var(--kn-surface)]"
        >

        <div data-community-panel className={subtabAnimClass}>
        {isGroupPreview ? (
          <div className="px-4 py-8 flex justify-center">
            <div className="w-full max-w-[340px] kn-section-card p-6 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[var(--kn-surface-subtle)] mx-auto flex items-center justify-center text-[var(--kn-text-primary)]">
                <AppIcon name="users" className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <div className="text-[15px] font-bold text-[var(--kn-text-primary)]">
                  {props.uni} のグループ募集
                </div>
                <p className="text-[12px] text-[var(--kn-text-secondary)] leading-relaxed">
                  在学生認証すると3名以上の募集・参加ができます
                </p>
              </div>
              <button
                type="button"
                data-tutorial-target="tutorial-koma-create-group"
                onClick={() =>
                  props.onRequireAuthGate?.(
                    '在学生認証すると3名以上の募集・参加ができます',
                    '募集の作成・参加は在学生限定です'
                  )
                }
                className="w-full py-3 rounded-xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[13px] font-bold kn-press"
              >
                在学生認証して参加する
              </button>
            </div>
          </div>
        ) : (
          <div className="px-4 py-8 flex justify-center">
            <div className="w-full max-w-[340px] kn-section-card p-6 text-center space-y-4">
              <div className="w-12 h-12 rounded-[18px] bg-[var(--kn-surface-subtle)] mx-auto flex items-center justify-center">
                <span aria-hidden="true" className="native-emoji text-[22px] leading-none">🎓</span>
              </div>
              <div className="space-y-1.5">
                <h2 className="text-[16px] font-bold text-[var(--kn-text-primary)]">
                  大学メイト・フィード
                </h2>
                <p className="text-[13px] text-[var(--kn-text-secondary)] leading-[1.6] break-words [word-break:normal]">
                  <span className="font-num font-semibold">.ac.jp</span>
                  認証すると、同じ大学の募集やフィードが使えます
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  props.onRequireAuthGate?.(
                    'コマ友の利用には.ac.jp認証が必要です。',
                    '在学生認証が必要です'
                  )
                }
                className="w-full py-3.5 px-4 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold shadow-[var(--kn-shadow-sm)] kn-press"
              >
                会員登録する
              </button>
            </div>
          </div>
        )}
        </div>
        </div>
        </div>
        {renderCommunityChrome(komaMainView, undefined, 'nav')}
      </div>
      </ModalPortalThemeProvider>
    );
  }

  if (!hasRequiredKomaPhotos) {
    return (
      <ModalPortalThemeProvider themeClassName="kn-koma-theme">
      <div className="kn-koma-theme flex flex-col h-full bg-[var(--kn-surface)]">
      <KomaOnboardingWizard
        uniName={props.uni}
        myName={props.myName}
        myFaculty={props.myFaculty}
        myYear={props.myYear}
        onBirthplaceManualSelect={() => {
          birthplaceCustomizedRef.current = true;
        }}
        myPrivateCustomCards={props.myPrivateCustomCards}
        wizardStep={wizardStep}
        setWizardStep={setWizardStep}
        wizardError={wizardError}
        setWizardError={setWizardError}
        gatePhotos={gatePhotos}
        setGatePhotos={setGatePhotos}
        draftPurpose={draftPurpose}
        setDraftPurpose={setDraftPurpose}
        draftShowFaculty={draftShowFaculty}
        setDraftShowFaculty={setDraftShowFaculty}
        draftShowGrade={draftShowGrade}
        setDraftShowGrade={setDraftShowGrade}
        draftSpecs={draftSpecs}
        setDraftSpecs={setDraftSpecs}
        prefRegion={prefRegion}
        setPrefRegion={setPrefRegion}
        draftKonomi={draftKonomi}
        setDraftKonomi={setDraftKonomi}
        newPrivateCardDraft={newPrivateCardDraft}
        setNewPrivateCardDraft={setNewPrivateCardDraft}
        draftQa={draftQa}
        setDraftQa={setDraftQa}
        onGatePhotoUpload={handleGatePhotoUpload}
        onCreatePrivateCard={handleCreatePrivateCard}
        onCompletePhotoGate={handleCompletePhotoGate}
      />
      </div>
      </ModalPortalThemeProvider>
    );
  }

  return (
    <ModalPortalThemeProvider themeClassName="kn-koma-theme">
    <div
      ref={komaPull.containerRef}
      {...komaPull.handlers}
      className="kn-koma-theme relative h-full w-full max-w-full overflow-hidden bg-[var(--kn-surface)]"
    >
      <PullToRefreshIndicator
        indicatorRef={komaPull.indicatorRef}
        pullPx={komaPull.pullPx}
        refreshing={komaPull.refreshing}
        armed={komaPull.armed}
      />
      <div
        ref={komaPull.contentRef}
        style={komaPull.contentStyle}
        {...communitySwipe}
        data-no-chapter-swipe="strict"
        title="コマ友"
        className={`relative z-10 h-full w-full max-w-full flex flex-col overflow-hidden touch-pan-y bg-[var(--kn-surface)] ${komaPull.contentClassName}`}
      >
        {renderCommunityChrome(komaMainView, undefined, 'header')}
        <div
          ref={komaScrollRef}
          data-campus-feed-scroll
          data-community-panel
          className={`${inboxOpen ? '' : subtabAnimClass} relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar pb-[calc(148px+var(--sab))] overscroll-y-contain touch-pan-y bg-[var(--kn-surface)]`}
        >
        <div className="min-h-full">
        <div className={komaMainView === 'groups' ? 'min-h-full' : 'hidden'}>
          <CampusGroupsAndOpenChat
            catFilter={groupFilter}
            setCatFilter={chooseGroup}
            resetSignal={groupResetSeq}
            isActive={komaMainView === 'groups'}
            searchOpen={searchTab === 'groups'}
            key={`${props.uni}:${props.userId ?? ''}:${komaTourActive}:${isMasterUser}:${Boolean(props.isGuest)}`}
            uni={props.uni}
            userId={props.userId}
            isGuest={Boolean(props.isGuest)}
            isMasterUser={isMasterUser}
            practice={komaTourActive}
            myName={props.myName || 'キャンパスメンバー'}
            myFaculty={props.myFaculty}
            myYear={props.myYear}
            myDoodleIdx={props.doodleIdx ?? 0}
            myAvatarUrl={props.customPhotoUrl ?? props.myPhotos.find((photo) => Boolean(photo.customUrl))?.customUrl ?? null}
            myFreeSlotLabels={props.myFreeSlotLabels}
            myInterestTags={props.myKonomiCards}
            komaProfiles={props.profiles}
            externalOpenCreateSignal={openCreateGroupSeq}
            onConsumedCreate={() => setOpenCreateGroupSeq(0)}
            externalOpenRoomId={openLinkedGroupId}
            externalOpenRoomMode={openLinkedGroupMode ?? props.externalOpenGroupMode}
            externalCloseModalsSignal={komaTourCloseModalsSeq}
            onClearExternalRoomId={() => {
              setOpenLinkedGroupId(null);
              setOpenLinkedGroupMode(undefined);
            }}
            onJoinedRoomsChange={setJoinedGroupRooms}
            pinnedGroupRoomIds={pinnedGroupRoomIds}
            mutedGroupRoomIds={mutedGroupRoomIds}
            unreadGroupIds={unreadGroupIds}
            onRoomRead={markGroupRoomRead}
            onOpenMemberProfile={(memberId, memberName) => {
              const matched = props.profiles.find(
                (p) => p.id === memberId || p.name.trim() === memberName.trim()
              );
              if (matched) {
                openProfileSheet(matched);
              } else {
                props.onToast?.('このメンバーのコマ友プロフィールはまだ公開されていません');
              }
            }}
            onTogglePinGroupRoom={toggleGroupRoomPin}
            onToggleMuteGroupRoom={toggleGroupRoomMute}
            onRegisterRefresh={(fn) => {
              groupsRefreshRef.current = fn;
            }}
            onShareToFeed={FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed ? (room: CampusGroupRoom) => {
              if (!room.joined) return;
              setPendingShareFeedGroup({
                id: room.id,
                title: room.title,
                category: room.category,
              });
              setKomaMainView('feed');
            } : undefined}
            blockedUserIds={props.blockedUserIds}
            onBlockUser={props.onBlockProfile}
            onToast={props.onToast}
          />
        </div>
        {FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed && <div className={komaMainView === 'feed' ? 'min-h-full' : 'hidden'}>
          <CampusInstagramFeed
              catFilter={feedFilter} setCatFilter={chooseFeed}
            resetSignal={feedResetSeq}
            searchOpen={searchTab === 'feed'}
            profileSearchOpen={searchTab === 'my'}
            savedSignal={savedSignal}
            onSwipeToTalk={() => selectCommunityTab('talk', 'requests')}
            renderMyChrome={(close, part) => renderCommunityChrome('my', close, part)}
            isActive={komaMainView === 'feed'}
            uni={props.uni}
            userId={props.userId || 'local-student'}
            isGuest={Boolean(props.isGuest)}
            isMasterUser={isMasterUser}
            myName={props.myName || 'キャンパスメンバー'}
            myFaculty={props.myFaculty}
            myYear={props.myYear}
            myDoodleIdx={props.doodleIdx ?? 0}
            myAvatarUrl={props.customPhotoUrl ?? props.myPhotos.find((photo) => Boolean(photo.customUrl))?.customUrl ?? null}
            myPhotos={props.myPhotos}
            myShowFaculty={props.myShowFaculty}
            myShowGrade={props.myShowGrade}
            myAge={props.mySpecs.age}
            myBirthplace={props.mySpecs.birthplace}
            myPurposeBadge={props.myPurposeBadge}
            myLifeStyle={props.mySpecs.meetPref}
            myFocusAreas={parseFocusAreaList(props.mySpecs.holiday)}
            myInterestTags={[...props.myKonomiCards, ...props.myPrivateCustomCards]}
            myVoiceIntro={voiceIntro}
            komaProfiles={props.profiles}
            blockedUserIds={props.blockedUserIds}
            onBlockUser={props.onBlockProfile}
            onUnblockUser={props.onUnblockProfile}
            followingIds={followingIds}
            onToggleFollow={handleToggleFollowUser}
            onRequireAuthGate={props.onRequireAuthGate}
            externalOpenMyProfileSignal={openMyIgProfileSeq}
            externalOpenComposerSignal={openComposerSeq}
            externalCloseModalsSignal={komaTourCloseModalsSeq}
            externalShareGroup={pendingShareFeedGroup}
            externalOpenFeedPostId={feedExternalPostId}
            onConsumedExternalProfile={() => setOpenMyIgProfileSeq(0)}
            onConsumedExternalComposer={() => setOpenComposerSeq(0)}
            onConsumedExternalShareGroup={() => setPendingShareFeedGroup(null)}
            onConsumedExternalFeedPost={() => setFeedExternalPostId(null)}
            onRegisterRefresh={(fn) => {
              feedRefreshRef.current = fn;
            }}
            onOpenLinkedGroup={(gid) => {
              setKomaMainView('groups');
              setOpenLinkedGroupMode('detail');
              setOpenLinkedGroupId(gid);
            }}
            onOpenProfileSettings={openProfileSettings}
            onMyProfileClosed={() => {
              if (menuOriginTabRef.current === 'my') {
                menuOrigin.current = undefined;
                menuOriginTabRef.current = null;
              }
              setSearchTab((prev) => (prev === 'my' ? null : prev));
            }}
            onToast={props.onToast}
          />
        </div>}
          </div>
        </div>
      </div>
      {renderCommunityChrome(komaMainView, undefined, 'nav')}

      <ViralShareModal
        input={viralShareInput}
        onClose={() => setViralShareInput(null)}
        onToast={props.onToast}
      />

      {/* Message-with-Connection-Request Modal */}
      {msgLikeTarget && (
        <ModalPortal>
          <div ref={msgLikeSheet.overlayRef} className={getExpandableSheetOverlayClass(msgLikeSheet.isFullscreen, 'z-[58]')}>
            <div onClick={msgLikeSheet.animateClose} className="absolute inset-0 bg-black/35 anim-fade" />
            <div
              ref={msgLikeSheet.sheetRef}
              {...msgLikeSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(msgLikeSheet.isFullscreen, msgLikeSheet.hasSheetInteracted, 'h-[74dvh]')}
            >
              <div
                ref={msgLikeSheet.headerDragZoneRef}
                {...msgLikeSheet.headerHandlers}
                className="px-4 pt-3 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={msgLikeSheet.grabberProps} isFullscreen={msgLikeSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <KomaPhotoAvatar
                      photo={getKomaAccountAvatarPhoto(msgLikeTarget)}
                      doodleIdx={msgLikeTarget.doodleIdx}
                      name={msgLikeTarget.name}
                      sizeClass="w-8 h-8 shrink-0"
                    />
                    <div className="min-w-0">
                      <h3 className="text-[15px] font-bold text-[var(--kn-text-primary)] truncate">
                        {msgLikeTarget.name}さんにトークリクエスト
                      </h3>
                      <p className="text-[11px] text-[var(--kn-text-secondary)] font-num truncate">
                        {isMasterUser
                          ? 'マスター権限 · リクエスト上限なし'
                          : `本日残り ${freeLeft}/${dailyLimit}回`}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={msgLikeSheet.animateClose}
                    className="w-11 h-11 rounded-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div ref={msgLikeSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-4 safe-sheet-pb">
                <div className="flex flex-wrap gap-1.5 mb-2.5">
                  {[
                    '共通の興味・授業が気になりました',
                    '同じ時間が空いていますね。よければ話しませんか？',
                    '勉強やサークルの情報交換ができたら嬉しいです',
                  ].map((tpl) => (
                    <button
                      key={tpl}
                      type="button"
                      onClick={() => setMsgLikeDraft(tpl)}
                      className="px-2.5 py-1.5 kn-control bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[11px] text-[var(--kn-text-primary)] hover:border-[var(--kn-border-strong)] text-left smooth-tap"
                    >
                      {tpl}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  maxLength={140}
                  value={msgLikeDraft}
                  onChange={(e) => setMsgLikeDraft(e.target.value)}
                  placeholder="ひとことメッセージを添える..."
                  className="kn-input w-full px-3.5 py-2.5 text-[13px] resize-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    const text = msgLikeDraft.trim() || 'はじめまして。同じ大学なのでよかったらつながりませんか？';
                    requestLikeWithConfirm(msgLikeTarget, text, false, () => setMsgLikeTarget(null));
                  }}
                  className="mt-3 w-full py-3 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[13px] font-bold smooth-tap"
                >
                  トークリクエストを送る
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {myEditOpen && (
        <ModalPortal>
          <div ref={myEditSheet.overlayRef} className={getExpandableSheetOverlayClass(myEditSheet.isFullscreen, 'z-[60]')}>
            <div onClick={myEditSheet.animateClose} className="absolute inset-0 bg-black/35 anim-fade" />
            <div
              ref={myEditSheet.sheetRef}
              {...myEditSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(myEditSheet.isFullscreen, myEditSheet.hasSheetInteracted, 'h-[80dvh]')} !bg-[var(--kn-surface)]`}
            >
              <div
                ref={myEditSheet.headerDragZoneRef}
                {...myEditSheet.headerHandlers}
                className="pt-2.5 pb-2 px-4 bg-[var(--kn-surface)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={myEditSheet.grabberProps} isFullscreen={myEditSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[16px] font-bold tracking-tight text-[var(--kn-text-primary)]">マイコマ友プロフィール</h3>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={myEditSheet.animateClose}
                    className="w-11 h-11 rounded-full bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div ref={myEditSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar px-3.5 pt-1 pb-4 space-y-3.5 bg-[var(--kn-surface)]">
                {/* Identity Summary Hero */}
                <div className="kn-section-card p-4 flex items-center gap-3.5">
                  <KomaPhotoAvatar photo={draftPhotos[0]} sizeClass="w-14 h-14 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[16px] font-bold text-[var(--kn-text-primary)] truncate">
                        {draftNickname.trim() || props.myName?.trim() || 'あなた'}
                      </span>
                      <span className="px-2.5 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] shrink-0">
                        {draftPurpose}
                      </span>
                    </div>
                    <div className="text-[12px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                      {props.uni} · {props.myFaculty} {props.myYear}
                    </div>
                  </div>
                </div>

                {/* Photos (1st Photo = Representative Profile Picture) */}
                <section className="kn-section-card p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[14px] font-bold text-[var(--kn-text-primary)] block leading-tight">
                        写真 <span className="font-num text-[var(--kn-text-secondary)] font-semibold">{draftPhotos.length}/5</span>
                      </span>
                      <span className="text-[11px] text-[var(--kn-text-secondary)]">1枚目が代表プロフィール画像</span>
                    </div>
                    <label className="px-3.5 py-1.5 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold cursor-pointer shrink-0 transition-colors smooth-tap">
                      + 写真追加
                      <input type="file" accept={UNIVERSAL_IMAGE_ACCEPT} className="hidden" onChange={handleUploadKomaPhoto} />
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    {draftPhotos.map((ph, i) => (
                      <div key={i} className="space-y-1.5">
                        <div className={`relative aspect-[4/5] rounded-2xl overflow-hidden bg-[var(--kn-surface-subtle)] ${i === 0 ? 'ring-2 ring-[var(--kn-brand)]' : ''}`}>
                          <EditorialPhoto scene={ph.scene} customUrl={ph.customUrl} />
                          {i === 0 ? (
                            <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 kn-tag bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]">
                              ★ 代表
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setDraftPhotos((prev) => {
                                  const picked = prev[i];
                                  if (!picked) return prev;
                                  return [picked, ...prev.filter((_, idx) => idx !== i)];
                                })
                              }
                              className="absolute bottom-1.5 left-1.5 px-2 py-0.5 kn-tag bg-white/95 text-[var(--kn-text-primary)] shadow-xs"
                            >
                              代表に
                            </button>
                          )}
                          {draftPhotos.length > 1 && (
                            <button
                              type="button"
                              aria-label="写真を削除"
                              onClick={() =>
                                setPendingConfirm({
                                  title: 'この写真を削除しますか？',
                                  message: '削除するとこの写真はプロフィールから外れます。',
                                  confirmLabel: '削除する',
                                  danger: true,
                                  onConfirm: () => {
                                    setPendingConfirm(null);
                                    setDraftPhotos((prev) => prev.filter((_, idx) => idx !== i));
                                  },
                                })
                              }
                              className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center"
                            >
                              <AppIcon name="close" className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          maxLength={20}
                          value={ph.caption ?? ''}
                          onChange={(e) =>
                            setDraftPhotos((prev) =>
                              prev.map((item, idx) =>
                                idx === i ? { ...item, caption: e.target.value.slice(0, 20) } : item
                              )
                            )
                          }
                          placeholder={`一言 (${(ph.caption ?? '').length}/20)`}
                          className="w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-xl px-2 py-1.5 text-[11px] text-center text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
                        />
                      </div>
                    ))}
                  </div>
                </section>

                {/* Purpose, Visibility & Basic Campus Specs (Single iOS Grouped Card) */}
                <section className="kn-section-card divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                  <div className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="koma-profile-nickname"
                        className="block text-[13px] font-bold text-[var(--kn-text-primary)]"
                      >
                        ニックネーム
                      </label>
                      <span className="text-[11px] font-num text-[var(--kn-text-muted)]">
                        {draftNickname.length}/24
                      </span>
                    </div>
                    <input
                      id="koma-profile-nickname"
                      type="text"
                      maxLength={24}
                      value={draftNickname}
                      onChange={(e) => setDraftNickname(e.target.value.slice(0, 24))}
                      placeholder="ニックネームを入力"
                      className="w-full h-10 px-3.5 rounded-xl bg-[var(--kn-surface-subtle)] border border-transparent text-[13px] font-semibold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
                    />
                  </div>
                  <div className="p-4 space-y-2.5">
                    <span className="block text-[13px] font-bold text-[var(--kn-text-primary)]">主な利用目的</span>
                    <div className="flex flex-wrap gap-1.5">
                      {KOMA_PURPOSE_BADGES.map((badge) => (
                        <button
                          key={badge}
                          type="button"
                          onClick={() => setDraftPurpose(badge)}
                          className={`px-3 py-1.5 kn-control text-[12px] font-semibold smooth-tap transition-colors ${
                            draftPurpose === badge
                              ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                              : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                          }`}
                        >
                          {badge}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="p-4 space-y-3">
                    <div className="flex items-center justify-between gap-3 pt-1">
                      <span className="text-[13px] font-medium text-[var(--kn-text-primary)]">学部を表示</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={draftShowFaculty}
                        onClick={() => setDraftShowFaculty((v) => !v)}
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                          draftShowFaculty ? 'bg-[var(--kn-status-success)]' : 'bg-[var(--kn-border-strong)]'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] transition-transform ${
                            draftShowFaculty ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[13px] font-medium text-[var(--kn-text-primary)]">学年を表示</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={draftShowGrade}
                        onClick={() => setDraftShowGrade((v) => !v)}
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                          draftShowGrade ? 'bg-[var(--kn-status-success)]' : 'bg-[var(--kn-border-strong)]'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)] transition-transform ${
                            draftShowGrade ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  <div className="p-4 space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-[13px] font-bold text-[var(--kn-text-primary)]">年齢</label>
                        <span className="font-num text-[13px] font-bold text-[var(--kn-text-primary)]">{draftSpecs.age || '20歳'}</span>
                      </div>
                      <KomaAgeWheelPicker
                        value={draftSpecs.age || '20歳'}
                        onChange={(ageLabel) => setDraftSpecs((prev) => ({ ...prev, age: ageLabel }))}
                      />
                    </div>
                    <div>
                      <label className="block text-[13px] font-bold text-[var(--kn-text-primary)] mb-1.5">出身地</label>
                      <select
                        value={draftSpecs.birthplace}
                        onChange={(e) => setDraftSpecs((prev) => ({ ...prev, birthplace: e.target.value }))}
                        className="kn-input w-full px-3 py-2.5 text-[13px] font-semibold"
                      >
                        {PREFECTURES_47.map((pref) => (
                          <option key={pref} value={pref}>
                            {pref}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-[13px] font-bold text-[var(--kn-text-primary)]">
                        キャンパス関心領域
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowAllFocusAreas((v) => !v)}
                        className="text-[12px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]"
                      >
                        {showAllFocusAreas ? '折りたたむ' : `すべて表示 (${DEFAULT_CAMPUS_FOCUS_AREAS.length})`}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(() => {
                        const curFocus = parseFocusAreaList(draftSpecs.holiday);
                        const displayedAreas = showAllFocusAreas
                          ? DEFAULT_CAMPUS_FOCUS_AREAS
                          : Array.from(
                              new Set([
                                ...DEFAULT_CAMPUS_FOCUS_AREAS.filter((a) => curFocus.includes(a)),
                                ...DEFAULT_CAMPUS_FOCUS_AREAS.slice(0, 6),
                              ])
                            );
                        return displayedAreas.map((area) => {
                          const active = curFocus.includes(area);
                          return (
                            <button
                              key={area}
                              type="button"
                              onClick={() => {
                                const next = active
                                  ? curFocus.filter((x) => x !== area)
                                  : [...curFocus, area];
                                setDraftSpecs((prev) => ({ ...prev, holiday: next.join(FOCUS_AREA_DELIMITER) }));
                              }}
                              className={`px-3 py-1.5 kn-control text-[12px] font-semibold transition-colors smooth-tap ${
                                active
                                  ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                                  : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                              }`}
                            >
                              {active ? `✓ ${area}` : `+ ${area}`}
                            </button>
                          );
                        });
                      })()}
                    </div>
                  </div>

                  <div className="p-4 space-y-2.5">
                    <label className="block text-[13px] font-bold text-[var(--kn-text-primary)]">
                      大学生活スタイル
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {UNIVERSITY_LIFE_STYLES.map((opt) => {
                        const active = draftSpecs.meetPref === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setDraftSpecs((prev) => ({ ...prev, meetPref: opt }))}
                            className={`px-3 py-1.5 kn-control text-[12px] font-semibold transition-colors smooth-tap ${
                              active
                                ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                                : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                    <input
                      type="text"
                      maxLength={24}
                      value={draftSpecs.meetPref}
                      onChange={(e) => setDraftSpecs((prev) => ({ ...prev, meetPref: e.target.value }))}
                      placeholder="自由記入（24文字以内）"
                      className="kn-input w-full px-3.5 py-2.5 text-[13px] font-medium"
                    />
                  </div>
                </section>

                {/* 15s Voice Self-Intro Recorder */}
                {FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures && <section className="kn-section-card p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">音声プロフィール · 最大{VOICE_INTRO_LIMIT_SECONDS}秒</div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)]">音声を録音してプロフィールに添付</div>
                    </div>
                    <button
                      type="button"
                      onClick={toggleKomaVoiceRecord}
                      disabled={voiceCapture.phase === 'stopping'}
                      className={`px-3 py-1.5 kn-control text-[11px] font-bold shrink-0 smooth-tap disabled:opacity-60 ${
                        voiceCapture.phase === 'recording'
                          ? 'bg-[var(--kn-status-danger)] text-white kn-live-breathe'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'
                      }`}
                    >
                      {recordButtonLabel}
                    </button>
                  </div>
                  {voiceCapture.phase === 'requesting' && (
                    <p role="status" className="text-[11px] text-[var(--kn-text-secondary)]">マイクの使用許可を待っています。</p>
                  )}
                  {voiceError && <p role="alert" className="text-[11px] text-[var(--kn-status-danger)]">{voiceError}</p>}
                  {voiceIntro && voiceCapture.phase === 'idle' && (
                    <div className="px-3 py-2 rounded-xl bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => toggleProfileVoicePlay('self', voiceIntro.url)}
                        className="px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <AppIcon name={playingVoiceProfId === 'self' ? 'pause' : 'play'} className="w-3 h-3" />
                        <span>{playingVoiceProfId === 'self' ? '停止' : `再生 (${voiceIntro.duration}s)`}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingConfirm({
                            title: '音声プロフィールを削除しますか？',
                            message: '録音した音声プロフィールを削除します。',
                            confirmLabel: '削除する',
                            danger: true,
                            onConfirm: () => {
                              setPendingConfirm(null);
                              stopVoicePlayback();
                              setVoiceIntro(null);
                              setVoiceError(null);
                            },
                          })
                        }
                        className="text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-status-danger)]"
                      >
                        削除
                      </button>
                    </div>
                  )}
                </section>}
              </div>

              <div className="px-3.5 pt-2 bg-[var(--kn-surface)] safe-sheet-pb">
                <button
                  type="button"
                  onClick={handleSaveMyCard}
                  disabled={voiceCapture.phase !== 'idle'}
                  className="w-full h-12 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold transition-colors smooth-tap disabled:opacity-60"
                >
                  保存
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {sheetProfile && (
        <KomaProfileDetailModal
          profile={sheetProfile}
          myKonomiCards={props.myKonomiCards}
          photoIndex={photoIndices[sheetProfile.id] ?? 0}
          isMessagingApproved={isMessagingApproved}
          playingVoiceProfId={playingVoiceProfId}
          commonCourses={getCommonCourseMatches(sheetProfile)}
          sharedOfficialCards={getSharedOfficialCards(sheetProfile)}
          metaLine={formatProfileMetaLine(sheetProfile)}
          hasBlockCallback={Boolean(props.onBlockProfile)}
          isFollowing={followingIds.includes(sheetProfile.id)}
          isGuest={Boolean(props.isGuest)}
          onToggleFollow={() => void handleToggleFollowUser(sheetProfile.id)}
          requestCooldownMessage={getKomaRequestBlockStatus(komaCooldowns, sheetProfile.id).message}
          onChangePhotoIndex={(nextIdx) =>
            setPhotoIndices((prev) => ({ ...prev, [sheetProfile.id]: nextIdx }))
          }
          onToggleVoicePlay={toggleProfileVoicePlay}
          onRequestLike={(prof) => requestLikeWithConfirm(prof)}
          onRequestBlock={(prof) =>
            setPendingConfirm({
              title: `${prof.name}さんをブロック・通報しますか？`,
              message: '一覧やトークから非表示になり、運営に報告されます。',
              confirmLabel: 'ブロック・通報する',
              danger: true,
              onConfirm: async () => {
                try {
                  if (!props.userId || !props.onSafetyReport || !props.onBlockProfile) throw new Error('ログインし直してからもう一度試してください');
                  await props.onSafetyReport(prof.id, prof.name);
                  await props.onBlockProfile(prof.id, prof.name);
                  setFollowingIds((prev) => prev.filter((id) => id !== prof.id));
                  setPendingConfirm(null);
                  setSheetProfileId(null);
                } catch (error) {
                  props.onToast?.(error instanceof Error ? error.message : '通報・ブロックできませんでした。もう一度試してください');
                }
              },
            })
          }
          onOpenChat={(prof) => {
            const kthId = props.onStartChat(prof.id);
            menuOrigin.current?.();
            menuOrigin.current = undefined;
            menuOriginTabRef.current = null;
            setSheetProfileId(null);
            setInboxTab('threads');
            setInboxOpen(true);
            setActiveKthId(kthId);
          }}
          onOpenMsgLike={(prof) => {
            setSheetProfileId(null);
            setMsgLikeTarget(prof);
            setMsgLikeDraft(prof.likeMessage ?? '');
          }}
          onRequireVerifyToast={(msg) => {
            props.onToast?.(msg);
            menuOrigin.current?.();
            menuOrigin.current = undefined;
            menuOriginTabRef.current = null;
            setSheetProfileId(null);
            setActiveKthId(null);
            setInboxOpen(true);
          }}
          onClose={() => setSheetProfileId(null)}
        />
      )}

      {/* KomaTomo Inbox */}
      {inboxOpen && !activeThread && (
        <KomaInboxModal
          searchOpen={searchTab === 'talk'}
          onCloseSearch={() => setSearchTab(null)}
          onSwipeTab={selectCommunityTab}
          renderChrome={(close, part) => renderCommunityChrome('talk', close, part)}
          threads={props.threads.filter((t) => !deletedKthIds.includes(t.id) && !blockedSet.has(t.profileId))}
          groupRooms={joinedGroupRooms}
          groupUnreadIds={unreadGroupIds}
          myName={props.myName || 'キャンパスメンバー'}
          myDoodleIdx={props.doodleIdx ?? 0}
          myAvatarUrl={props.customPhotoUrl ?? props.myPhotos.find((photo) => Boolean(photo.customUrl))?.customUrl ?? null}
          pinnedGroupRoomIds={pinnedGroupRoomIds}
          mutedGroupRoomIds={mutedGroupRoomIds}
          onTogglePinGroupRoom={toggleGroupRoomPin}
          onToggleMuteGroupRoom={toggleGroupRoomMute}
          onOpenGroupRoom={(roomId) => {
            const targetRoom = joinedGroupRooms.find((r) => r.id === roomId);
            const last = targetRoom?.messages[targetRoom.messages.length - 1];
            markGroupRoomRead(roomId, last?.createdAtIso);
            setInboxOpen(false);
            setActiveKthId(null);
            setKomaMainView('groups');
            setOpenLinkedGroupMode('chat');
            setOpenLinkedGroupId(roomId);
          }}
          profiles={props.profiles}
          incomingRequests={incomingRequests}
          initialTab={inboxTab}
          onTabChange={setInboxTab}
          pinnedThreadIds={pinnedKthIds}
          mutedThreadIds={mutedKthIds}
          onAcceptRequest={handleAcceptIncomingRequest}
          onDeclineRequest={handleDeclineIncomingRequest}
          onBlockRequest={handleBlockFromRequest}
          onReportRequest={props.onSafetyReport
            ? (req) => props.onSafetyReport!(req.profile.id, req.profile.name)
            : undefined}
          onInspectProfile={(prof) => {
            openProfileSheet(prof);
          }}
          onTogglePinThread={toggleKomaPin}
          onToggleMuteThread={toggleKomaMute}
          onDeleteThread={(kthId) => {
            const nextDeleted = deletedKthIds.includes(kthId)
              ? deletedKthIds
              : [...deletedKthIds, kthId];
            persistKomaThreadPrefs({ deleted: nextDeleted });
            props.onMarkThreadRead(kthId);
            if (props.userId) {
              void deleteRemoteKomaThread(kthId, props.userId);
            }
          }}
          onRefresh={props.onRefresh}
          onCloseInbox={() => {
            if (menuOriginTabRef.current === 'talk') {
              menuOrigin.current = undefined;
              menuOriginTabRef.current = null;
            }
            setActiveKthId(null);
            setInboxOpen(false);
          }}
          onOpenThread={(kthId) => {
            setInboxTab('threads');
            props.onMarkThreadRead(kthId);
            setActiveKthId(kthId);
          }}
          seenRequestIds={seenRequestIds}
          onRequestsViewed={markRequestsSeen}
          onToast={props.onToast}
        />
      )}

      {/* Isolated Chat Thread with Instagram + Telegram Hybrid Pill Bar */}
      {activeThread && (
        <ModalPortal>
          <div className="absolute inset-0 z-40 flex items-center justify-center">
            <div data-chat-drawer="dm" className="kn-thread-drawer relative w-full h-full bg-[#FFFFFF] overflow-hidden flex flex-col anim-slide">
              {(() => {
                const prof = props.profiles.find((p) => p.id === activeThread.profileId);
                const isPromoted = prof?.promotedToMap ?? false;
                const unifiedMsgs: UnifiedChatMessage[] = activeThread.messages.map((m) => ({
                  id: m.id,
                  senderId: m.from === 'them' ? activeThread.profileId : props.userId ?? undefined,
                  from: m.from,
                  text: m.text ?? '',
                  time: m.time,
                  createdAtIso: m.createdAtIso,
                  deliveryStatus: m.deliveryStatus,
                  mediaType: m.mediaType ?? (m.type === 'onetime' ? 'image' : 'text'),
                  mediaUrl: m.mediaUrl,
                  mediaUrls: m.mediaUrls,
                  mediaWidth: m.mediaWidth,
                  mediaHeight: m.mediaHeight,
                  fileName: m.fileName,
                  fileSize: m.fileSize,
                  mimeType: m.mimeType,
                  voiceDurationSec: m.voiceDurationSec,
                  scene: m.scene,
                  viewMode: 'keep',
                  maxViews: undefined,
                  viewCount: 0,
                  replyToId: m.replyToId,
                  replyPreview: m.replyPreview,
                }));

                const isWithdrawnPeer = Boolean(activeThread.peerWithdrawn);
                return (
                  <RichChatThreadView
                    key={activeThread.clientTempId || activeThread.id}
                    threadId={activeThread.id}
                    userId={props.userId}
                    partnerName={isWithdrawnPeer ? '退会済みユーザー' : activeThread.name}
                    partnerSub={isWithdrawnPeer ? '退会したユーザー' : activeThread.sub}
                    myMemberName={props.myName || 'あなた'}
                    myDoodleIdx={props.doodleIdx ?? 0}
                    myAvatarUrl={props.customPhotoUrl ?? props.myPhotos.find((photo) => Boolean(photo.customUrl))?.customUrl ?? null}
                    partnerAvatar={
                      isWithdrawnPeer ? (
                        <div className="w-8 h-8 rounded-full bg-[#E5E8EB] text-[#8B95A1] flex items-center justify-center shrink-0">
                          <AppIcon name="user" className="w-4 h-4" />
                        </div>
                      ) : (
                        <KomaPhotoAvatar
                          photo={prof ? getKomaAccountAvatarPhoto(prof) : (activeThread.avatarUrl ? { scene: 'campus_coffee', caption: '', customUrl: activeThread.avatarUrl } : undefined)}
                          doodleIdx={prof?.doodleIdx}
                          name={activeThread.name}
                          sizeClass="w-8 h-8"
                        />
                      )
                    }
                    isReadOnlyChannel={isWithdrawnPeer}
                    readOnlyNoticeText="退会したユーザーとはメッセージのやり取りができません"
                    mapCenter={props.mapCenter}
                    onBack={() => {
                      props.onMarkThreadRead(activeThread.id);
                      setActiveKthId(null);
                      setInboxOpen(true);
                    }}
                    onMarkThreadRead={props.onMarkThreadRead}
                    isMuted={mutedKthIds.includes(activeThread.id)}
                    onToggleMute={() => toggleKomaMute(activeThread.id)}
                    isPinned={pinnedKthIds.includes(activeThread.id)}
                    onTogglePin={() => toggleKomaPin(activeThread.id)}
                      onDeleteThread={() => {
                        persistKomaThreadPrefs({ deleted: Array.from(new Set([...deletedKthIds, activeThread.id])) });
                        props.onMarkThreadRead(activeThread.id);
                        if (props.userId) {
                          void deleteRemoteKomaThread(activeThread.id, props.userId);
                        }
                        setActiveKthId(null);
                        setInboxOpen(true);
                      }}
                    onOpenPartnerProfile={
                      isWithdrawnPeer
                        ? undefined
                        : () => {
                            if (prof) openProfileSheet(prof);
                            else setSheetProfileId(activeThread.profileId);
                          }
                    }
                    headerRight={
                      isWithdrawnPeer ? undefined : (
                        <button
                          onClick={() => props.onPromoteToMap(activeThread.id)}
                          className={`px-3 py-1.5 kn-control text-[11px] font-bold shrink-0 transition-colors smooth-tap inline-flex items-center gap-1 ${
                            isPromoted
                              ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'
                              : 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                          }`}
                        >
                          {isPromoted ? (
                            <>
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-status-success)] shrink-0" />
                              <span className="truncate">マップに表示済</span>
                            </>
                          ) : (
                            <span className="truncate">マップに表示</span>
                          )}
                        </button>
                      )
                    }
                    messages={unifiedMsgs}
                    onEnsureThreadId={
                      props.onEnsureThreadId
                        ? () => props.onEnsureThreadId!(activeThread.id)
                        : undefined
                    }
                    onSendMessage={(msg) =>
                      props.onSendText(activeThread.id, msg.text || 'メディアを送信しました', {
                        ...(msg.id ? { id: msg.id } : {}),
                        mediaType: msg.mediaType,
                        mediaUrl: msg.mediaUrl,
                        ...(msg.mediaUrls ? { mediaUrls: msg.mediaUrls } : {}),
                        ...(msg.mediaWidth ? { mediaWidth: msg.mediaWidth } : {}),
                        ...(msg.mediaHeight ? { mediaHeight: msg.mediaHeight } : {}),
                        fileName: msg.fileName,
                        fileSize: msg.fileSize,
                        mimeType: msg.mimeType,
                        voiceDurationSec: msg.voiceDurationSec,
                        viewMode: 'keep',
                        maxViews: undefined,
                        viewCount: 0,
                        replyToId: msg.replyToId,
                        replyPreview: msg.replyPreview,
                      })
                    }
                    externalPartnerTyping={Boolean(
                      props.typingThreadIds?.[activeThread.id] ||
                        (activeThread.clientTempId && props.typingThreadIds?.[activeThread.clientTempId])
                    )}
                    lastOutgoingRead={!(
                      props.unreadPendingThreadIds?.[activeThread.id] ||
                      (activeThread.clientTempId && props.unreadPendingThreadIds?.[activeThread.clientTempId])
                    )}
                    onToast={props.onToast}
                    blockedUserIds={props.blockedUserIds}
                    universityId={normalizeUniversityCatalogId(props.uni)}
                    onBlockUser={props.onBlockProfile}
                  />
                );
              })()}
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Clean Minimalist Photo Viewer */}
      {viewer && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-center justify-center">
            <div
              className="relative w-full h-full bg-[#191F28] text-[#FFFFFF] flex flex-col justify-between p-4 select-none"
            >
              <div className="flex items-center justify-between pt-1">
                <span className="text-[12px] font-semibold text-[#FFFFFF]/80">写真</span>
                <button
                  type="button"
                  onClick={() => setViewer(null)}
                  aria-label="閉じる"
                  className="w-11 h-11 rounded-full bg-[#FFFFFF]/15 text-[#FFFFFF] flex items-center justify-center smooth-tap"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 my-3 rounded-3xl overflow-hidden">
                <EditorialPhoto scene={viewer.scene} caption="" />
              </div>
              <div className="pb-1" />
            </div>
          </div>
        </ModalPortal>
      )}

      {komaNotifOpen && (
        <NotificationInboxModal
          items={komaNotifItems}
          title="コマ友 通知ボックス"
          subtitle="リクエスト・グループ・フィード"
          onGroupInviteAccepted={() => {
            void props.onRefresh?.();
            void groupsRefreshRef.current?.();
          }}
          onMarkAllRead={() => {
            setReadKomaNotifIds((prev) => Array.from(new Set([...prev, ...komaNotifItems.map((i) => i.id)])));
            markRequestsSeen(incomingRequests.map((r) => r.id));
          }}
          onDeleteItem={(item) => {
            setDeletedKomaNotifIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
          }}
          onClearAll={() => {
            const ids = komaNotifItems.map((i) => i.id);
            if (ids.length > 0) {
              setDeletedKomaNotifIds((prev) => Array.from(new Set([...prev, ...ids])));
            }
          }}
          onSelectItem={(item) => {
            setReadKomaNotifIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
            setKomaNotifOpen(false);
            const closeOriginForNav = () => {
              menuOrigin.current?.();
              menuOrigin.current = undefined;
              menuOriginTabRef.current = null;
              setSheetProfileId(null);
            };
            if (item.targetGroupId) {
              closeOriginForNav();
              setInboxOpen(false);
              setActiveKthId(null);
              switchKomaMainView('groups');
              setOpenLinkedGroupMode('chat');
              setOpenLinkedGroupId(item.targetGroupId);
              return;
            }
            if (item.targetFeedId) {
              closeOriginForNav();
              setInboxOpen(false);
              setActiveKthId(null);
              switchKomaMainView('feed');
              setFeedExternalPostId(item.targetFeedId);
              return;
            }
            if (item.komaAction === 'profile') {
              closeOriginForNav();
              setInboxOpen(false);
              setActiveKthId(null);
              if (FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed) setOpenMyIgProfileSeq((s) => s + 1);
              else openProfileSettings();
              return;
            }
            if (item.komaAction === 'requests') {
              if (menuOriginTabRef.current !== 'talk') closeOriginForNav();
              setActiveKthId(null);
              setSearchTab(null);
              setInboxTab('requests');
              setInboxOpen(true);
              return;
            }
            if (item.komaAction === 'messages' || item.targetThreadId) {
              if (menuOriginTabRef.current !== 'talk') closeOriginForNav();
              const targetThread =
                (item.targetThreadId
                  ? props.threads.find((t) => t.id === item.targetThreadId || t.clientTempId === item.targetThreadId)
                  : undefined) ??
                (item.komaProfileId ? props.threads.find((t) => t.profileId === item.komaProfileId) : undefined);
              if (targetThread && isMessagingApproved) {
                props.onMarkThreadRead(targetThread.id);
                setInboxTab('threads');
                setInboxOpen(true);
                setActiveKthId(targetThread.id);
                return;
              }
              if (item.komaProfileId && isMessagingApproved) {
                const kthId = props.onStartChat(item.komaProfileId);
                setInboxTab('threads');
                setInboxOpen(true);
                setActiveKthId(kthId);
                return;
              }
              setInboxTab('threads');
              setInboxOpen(true);
            }
          }}
          onClose={() => setKomaNotifOpen(false)}
        />
      )}

      {quickDrawerMounted && (
        <ModalPortal>
          <div className={`absolute inset-0 z-[55] flex justify-end p-0 ${quickDrawerVisible ? 'pointer-events-auto' : 'pointer-events-none'}`}>
            <div
              onClick={() => setQuickActionOpen(false)}
              data-open={quickDrawerVisible ? 'true' : 'false'}
              style={
                quickDrawerDragging
                  ? {
                      transition: 'none',
                      opacity: Math.max(0, 1 - quickDrawerDragX / 320),
                    }
                  : undefined
              }
              className="kn-koma-menu-backdrop absolute inset-0"
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="コマ友メニュー"
              data-open={quickDrawerVisible ? 'true' : 'false'}
              style={
                quickDrawerDragging
                  ? {
                      transition: 'none',
                      transform: `translate3d(${quickDrawerDragX}px, 0, 0)`,
                    }
                  : undefined
              }
              onTouchStart={(e) => {
                if (e.touches.length !== 1) return;
                const t = e.touches[0];
                quickDrawerDragRef.current = { x: t.clientX, y: t.clientY, t: Date.now(), locked: null };
              }}
              onTouchMove={(e) => {
                const drag = quickDrawerDragRef.current;
                if (!drag || e.touches.length !== 1) return;
                const t = e.touches[0];
                const dx = t.clientX - drag.x;
                const dy = t.clientY - drag.y;
                if (!drag.locked) {
                  if (dx > 8 && dx > Math.abs(dy) * 1.15) {
                    drag.locked = 'x';
                    setQuickDrawerDragging(true);
                  } else if (Math.abs(dy) > 10) {
                    drag.locked = 'y';
                    return;
                  } else {
                    return;
                  }
                }
                if (drag.locked === 'x') {
                  setQuickDrawerDragX(Math.max(0, dx));
                }
              }}
              onTouchEnd={() => {
                const drag = quickDrawerDragRef.current;
                quickDrawerDragRef.current = null;
                if (!drag || drag.locked !== 'x') return;
                const elapsed = Math.max(1, Date.now() - drag.t);
                const velocity = quickDrawerDragX / elapsed;
                setQuickDrawerDragging(false);
                if (quickDrawerDragX > 78 || (quickDrawerDragX > 28 && velocity > 0.35)) {
                  setQuickActionOpen(false);
                } else {
                  setQuickDrawerDragX(0);
                }
              }}
              onTouchCancel={() => {
                quickDrawerDragRef.current = null;
                setQuickDrawerDragging(false);
                setQuickDrawerDragX(0);
              }}
              className="kn-koma-menu relative overflow-y-auto touch-pan-y space-y-3"
            >
              <div className="flex items-center justify-between gap-2 px-1 pb-1">
                <div className="min-w-0">
                  <h3 className="kn-title">コマ友</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setQuickActionOpen(false)}
                  aria-label="閉じる"
                  className="w-9 h-9 rounded-full bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
              {menuPage ? (
                <div className="space-y-2">
                  <button type="button" className="min-h-[44px] px-1 text-sm font-bold kn-press" onClick={() => setMenuPage(null)}>
                    ← {menuPage === 'mates' ? 'コマメイト' : 'ブロック一覧'}
                  </button>
                  {menuPage === 'blocked' ? (
                    blockedSet.size ? (
                      <div className="space-y-2">
                        {Array.from(blockedSet).map((id) => (
                          <div key={id} className="kn-section-card p-3 flex items-center justify-between gap-2 min-w-0">
                            <span className="text-[13px] font-semibold text-[var(--kn-text-primary)] truncate">
                              {props.profiles.find((p) => p.id === id)?.name ?? 'ブロック中のユーザー'}
                            </span>
                            {props.onUnblockProfile && (
                              <button
                                type="button"
                                onClick={() => void props.onUnblockProfile?.(id)}
                                className="px-3 py-1.5 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-bold text-[var(--kn-text-primary)] shrink-0 transition-colors smooth-tap"
                              >
                                解除
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="kn-section-card py-8 text-center text-[13px] text-[var(--kn-text-secondary)]">ブロック中のユーザーはいません</div>
                    )
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                        {KOMA_DISCOVERY_FILTERS.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setTabMode(f.id)}
                            className={`px-3 py-1.5 kn-control text-[12px] font-bold shrink-0 whitespace-nowrap transition-colors smooth-tap ${
                              tabMode === f.id
                                ? 'bg-[#191F28] text-[#FFFFFF]'
                                : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                      {visibleProfiles.length ? visibleProfiles.map((p) => (
                        <button type="button" key={p.id} className="w-full text-left kn-section-card p-3.5 hover:bg-[#F9FAFB] transition-colors kn-press [overflow-wrap:anywhere]"
                          onClick={() => { closeMenuDrawerOnly(); openProfileSheet(p); }}>
                          <strong>{p.name}</strong>
                          <span className="ml-2 text-xs text-[var(--kn-text-secondary)]">{formatProfileMetaLine(p)}</span>
                          {getMatchedFreeSlots(p).length > 0 && (
                            <span className="ml-2 text-xs">{getMatchedFreeSlots(p).join(' · ')}</span>
                          )}
                        </button>
                      )) : <div className="kn-section-card py-6 text-center text-sm text-[var(--kn-text-secondary)]">条件に合う学生はまだいません</div>}
                    </div>
                  )}
                </div>
              ) : (
              <div className="space-y-4 pb-4">
                {FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed && (
                  <button
                    type="button"
                    onClick={() => {
                      navigateFromMenu();
                      setInboxOpen(false);
                      setActiveKthId(null);
                      switchKomaMainView('feed');
                      setOpenComposerSeq((s) => s + 1);
                    }}
                    className="w-full px-4 py-3 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-left flex items-center justify-between transition-colors smooth-tap"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <AppIcon name="camera" className="w-5 h-5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[14px] font-bold truncate">キャンパスフィードに投稿</div>
                        <div className="text-[11px] opacity-85 truncate">写真やキャンパスの近況をシェア</div>
                      </div>
                    </div>
                    <AppIcon name="chevronRight" className="w-4 h-4 opacity-85 shrink-0" />
                  </button>
                )}

                <section aria-label="作成・コミュニケーション" className="space-y-1.5">
                  <div className="px-1.5 text-[11px] font-bold text-[var(--kn-text-muted)]">コミュニティ</div>
                  <div className="kn-section-card divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => {
                        if (!komaTourActive && !(supabase && props.userId) && !IS_DEMO_SEED_ENABLED) {
                          closeMenuDrawerOnly();
                          props.onToast?.('在学生ログイン後にグループを作成できます');
                          return;
                        }
                        navigateFromMenu();
                        setInboxOpen(false);
                        setActiveKthId(null);
                        switchKomaMainView('groups');
                        setOpenCreateGroupSeq((s) => s + 1);
                      }}
                      className="w-full min-h-[48px] px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <AppIcon name="users" className="w-[18px] h-[18px] text-[var(--kn-text-secondary)] shrink-0" />
                        <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">募集・グループチャットを作成</span>
                      </span>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (menuOriginTabRef.current === 'talk') {
                          closeMenuDrawerOnly();
                          setActiveKthId(null);
                          setInboxTab('requests');
                          setInboxOpen(true);
                          return;
                        }
                        navigateFromMenu();
                        setActiveKthId(null);
                        setInboxTab('requests');
                        setInboxOpen(true);
                      }}
                      className="w-full min-h-[48px] px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <AppIcon name="mail" className="w-[18px] h-[18px] text-[var(--kn-text-secondary)] shrink-0" />
                        <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">トークリクエスト</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {incomingRequests.some((r) => !seenRequestIds.includes(r.id)) && (
                          <span className="w-2 h-2 rounded-full bg-[#F04452]" />
                        )}
                        <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMenuPage('mates')}
                      className="w-full min-h-[48px] px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <AppIcon name="sparkles" className="w-[18px] h-[18px] text-[var(--kn-text-secondary)] shrink-0" />
                        <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">コマメイト</span>
                      </span>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        closeMenuDrawerOnly();
                        setKomaNotifOpen(true);
                      }}
                      className="w-full min-h-[48px] px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <AppIcon name="bell" className="w-[18px] h-[18px] text-[var(--kn-text-secondary)] shrink-0" />
                        <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">通知ボックス</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {komaUnreadNotifCount > 0 && <span className="w-2 h-2 rounded-full bg-[#F04452]" />}
                        <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                      </span>
                    </button>
                  </div>
                </section>

                <section aria-label="プロフィール・管理" className="space-y-1.5">
                  <div className="px-1.5 text-[11px] font-bold text-[var(--kn-text-muted)]">アカウント・管理</div>
                  <div className="kn-section-card divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => {
                        if (menuOriginTabRef.current === 'my') {
                          closeMenuDrawerOnly();
                          return;
                        }
                        navigateFromMenu();
                        setInboxOpen(false);
                        setActiveKthId(null);
                        if (FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed) {
                          setOpenMyIgProfileSeq((s) => s + 1);
                        } else {
                          openProfileSettings();
                        }
                      }}
                      className="w-full min-h-[48px] px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <AppIcon name="user" className="w-[18px] h-[18px] text-[var(--kn-text-secondary)] shrink-0" />
                        <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate"><span>マイプロフィール</span></span>
                      </span>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        closeMenuDrawerOnly();
                        openProfileSettings();
                      }}
                      className="w-full min-h-[48px] px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <AppIcon name="edit" className="w-[18px] h-[18px] text-[var(--kn-text-secondary)] shrink-0" />
                        <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">プロフィール設定</span>
                      </span>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                    </button>
                    {FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed && (
                      <button
                        type="button"
                        onClick={() => {
                          navigateFromMenu();
                          setInboxOpen(false);
                          setActiveKthId(null);
                          switchKomaMainView('feed');
                          setSavedSignal((n) => n + 1);
                        }}
                        className="w-full min-h-[48px] px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <AppIcon name="bookmark" className="w-[18px] h-[18px] text-[var(--kn-text-secondary)] shrink-0" />
                          <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">保存済みの投稿</span>
                        </span>
                        <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setMenuPage('blocked')}
                      className="w-full min-h-[48px] px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <AppIcon name="shield" className="w-[18px] h-[18px] text-[var(--kn-text-secondary)] shrink-0" />
                        <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">ブロック一覧</span>
                      </span>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigateFromMenu();
                        setInboxOpen(false);
                        setActiveKthId(null);
                        setMyEditOpen(false);
                        setKomaTourStepIdx(0);
                        setKomaTourCompletedIds([]);
                        switchKomaMainView('groups');
                        setKomaTourActive(true);
                      }}
                      className="w-full min-h-[48px] px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <AppIcon name="book" className="w-[18px] h-[18px] text-[var(--kn-text-secondary)] shrink-0" />
                        <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">コマ友 機能ガイド</span>
                      </span>
                      <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                    </button>
                  </div>
                </section>
              </div>
              )}
            </div>
          </div>
        </ModalPortal>
      )}

      {komaTourActive && (
        <TutorialLiveCoachHud
          steps={KOMA_POST_ONBOARDING_STEPS}
          stepIdx={komaTourStepIdx}
          chapterIdx={4}
          completedIds={komaTourCompletedIds}
          doodleIdx={props.doodleIdx ?? 0}
          customPhotoUrl={props.customPhotoUrl ?? null}
          finishButtonLabel="コマ友を始める ✓"
          onPrev={() => {
            setKomaTourCloseModalsSeq((s) => s + 1);
            setQuickActionOpen(false);
            setInboxOpen(false);
            setMyEditOpen(false);
            setSearchTab(null);
            setActiveKthId(null);
            setSheetProfileId(null);
            setOpenLinkedGroupId(null);
            const prevIdx = Math.max(0, komaTourStepIdx - 1);
            const targetId = KOMA_POST_ONBOARDING_STEPS[prevIdx]?.targetId;
            if (
              targetId === 'tutorial-koma-tab-groups' ||
              targetId === 'tutorial-koma-create-group' ||
              targetId === 'tutorial-koma-tab-feed'
            ) {
              setKomaMainView('groups');
            }
            setKomaTourStepIdx(prevIdx);
          }}
          onRecoverStepContext={(stepId) => {
            setKomaTourCloseModalsSeq((s) => s + 1);
            setQuickActionOpen(false);
            setInboxOpen(false);
            setMyEditOpen(false);
            setSearchTab(null);
            setActiveKthId(null);
            setSheetProfileId(null);
            setOpenLinkedGroupId(null);
            if (stepId === 'koma_tour_groups' || stepId === 'koma_tour_create') {
              setKomaMainView('groups');
            } else if (stepId === 'koma_tour_feed') {
              setKomaMainView('groups');
            }
          }}
          onMarkStepCompleted={(id) =>
            setKomaTourCompletedIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
          }
          onCompleteStepAndNext={() => {
            setKomaTourCloseModalsSeq((s) => s + 1);
            setQuickActionOpen(false);
            setInboxOpen(false);
            setMyEditOpen(false);
            setSearchTab(null);
            setActiveKthId(null);
            setSheetProfileId(null);
            setOpenLinkedGroupId(null);
            const next = komaTourStepIdx + 1;
            if (next >= KOMA_POST_ONBOARDING_STEPS.length) {
              closeAllOverlays();
              setViralShareInput(null);
              setPendingConfirm(null);
              setKomaTourActive(false);
              setKomaMainView('groups');
            } else {
              const targetId = KOMA_POST_ONBOARDING_STEPS[next]?.targetId;
              if (targetId === 'tutorial-koma-tab-groups' || targetId === 'tutorial-koma-create-group') {
                setKomaMainView('groups');
              }
              setKomaTourStepIdx(next);
            }
          }}
          onSkip={() => {
            closeAllOverlays();
            setQuickActionOpen(false);
            setInboxOpen(false);
            setMyEditOpen(false);
            setSearchTab(null);
            setActiveKthId(null);
            setSheetProfileId(null);
            setOpenLinkedGroupId(null);
            setViralShareInput(null);
            setPendingConfirm(null);
            setKomaTourCloseModalsSeq((s) => s + 1);
            setKomaTourActive(false);
          }}
        />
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
    </ModalPortalThemeProvider>
  );
}

export const KomaTomoChapter = memoWithStableCallbacks(KomaTomoChapterInner);
