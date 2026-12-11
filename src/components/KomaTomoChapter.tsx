'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { memoWithStableCallbacks } from '@/hooks/useStableCallback';
import {
  ALCOHOL_OPTIONS,
  BLOOD_TYPE_OPTIONS,
  HEIGHT_OPTIONS,
  HOLIDAY_OPTIONS,
  KOMA_PURPOSE_BADGES,
  KOMA_QA_PROMPTS,
  KONOMI_CARD_CATALOG,
  MBTI_OPTIONS,
  PREFECTURES_47,
  REPLY_PACE_OPTIONS,
  SMOKING_OPTIONS,
  getGradeLabelsForUni,
  normalizeGradeForUni,
} from '@/data/constants';
import { IS_DEMO_SEED_ENABLED } from '@/data/seed';
import { getFacultiesForUniversity } from '@/data/universityFaculties';
import { triggerLightHaptic } from '@/lib/native';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { compressImageFileToDataUrl } from '@/lib/timetableParser';
import { dispatchSocialPushEvent } from '@/lib/liveLocationAndPush';
import {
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
import {
  calcAgeFromIsoDate,
  isDuplicateKomaPhoto,
  loadKomaVerificationRecord,
  saveKomaVerificationRecord,
  verifyKomaIdDocument,
  type KomaAdminVerifyStatus,
  type KomaAiVerifyStatus,
} from '@/lib/komaVerification';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EditorialPhoto, KomaPhotoAvatar } from '@/components/EditorialPhoto';
import type { ViralCardInput } from '@/lib/viralCardRenderer';
import { formatLastConversationLabel, type CampusGroupRoom } from '@/lib/campusGroups';
import { KomaFeedCard } from '@/components/koma/KomaFeedCard';
import { KomaAgeWheelPicker } from '@/components/koma/KomaAgeWheelPicker';
import { KomaFilterDrawer } from '@/components/koma/KomaFilterDrawer';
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
  StarConnectSvg,
  KOMA_AGE_OPTIONS,
  KOMA_QA_LEGACY_KEY,
  formatKomaProfileMetaLine,
  getScopedKomaQaStorageKey,
  getKomaAccountAvatarPhoto,
  parseHeightCm,
} from '@/components/koma/komaShared';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { AppIcon } from '@/components/AppIcon';
import { AppHeader } from '@/components/ui/AppHeader';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import type { UnifiedChatMessage } from '@/components/RichChatThreadView';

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
const KomaReceivedLikesModal = dynamic(
  () => import('@/components/koma/KomaSecondaryModals').then((m) => m.KomaReceivedLikesModal),
  { ssr: false }
);
const RichChatThreadView = dynamic(
  () => import('@/components/RichChatThreadView').then((m) => m.RichChatThreadView),
  { ssr: false }
);
import { LIKE_PACK_CATALOG, SUPER_IINE_COST, getActiveDailyFreeLikeLimit, getJstResetCountdownLabel } from '@/lib/iapService';
import { isIapEnabled } from '@/config/appMode';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
  useSwipeToClose,
} from '@/lib/useSwipeToClose';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import { PullToRefreshIndicator, usePullToRefresh } from '@/lib/usePullToRefresh';
import { KOMA_POST_ONBOARDING_STEPS, TutorialLiveCoachHud } from '@/components/TutorialOverlay';
import { hapticLight, hapticSuccess } from '@/lib/haptics';
import { closeAllOverlays, useOverlayLock } from '@/lib/overlayNavigation';
import { derivePendingKomaRequests } from '@/lib/unreadState';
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
  UniversityName,
} from '@/types/komanavi';

const VOICE_INTRO_ERRORS: Record<VoiceIntroError, string> = {
  unsupported: 'この環境では音声を録音できません。',
  microphone: 'マイクを使用できませんでした。端末やブラウザのマイク権限を確認してください。',
  recording: '録音を完了できませんでした。もう一度お試しください。',
  empty: '音声が録音されませんでした。もう一度お試しください。',
};

interface KomaTomoChapterProps {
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
  myGender: '男性' | '女性' | '非公開';
  myShowGender: boolean;
  myShowFaculty: boolean;
  myShowGrade: boolean;
  myPurposeBadge: KomaPurposeBadge;
  myPrivateCustomCards: string[];
  myFreeSlotLabels?: string[];
  myCourseNames?: string[];
  mapCenter?: [number, number];
  blockedUserIds?: string[];
  onBlockProfile?: (profileId: string, name: string) => void;
  dailyLikesUsed: number;
  dailyLikeLimit?: number;
  purchasedLikes?: number;
  welcomePackPurchased?: boolean;
  onPurchaseLikePack?: (count: number, priceLabel: string, productId?: string) => void;
  onOpenLegalCenter?: (tab?: 'terms' | 'privacy' | 'copyright') => void;
  profiles: KomaProfile[];
  threads: KomaThread[];
  myKonomiCards: string[];
  mySpecs: KomaSpecs;
  myPhotos: KomaPhotoItem[];
  doodleIdx?: number;
  customPhotoUrl?: string | null;
  quickActionSignal?: number;
  externalOpenGroupId?: string | null;
  externalOpenGroupMode?: 'chat' | 'detail';
  onClearExternalOpenGroupId?: () => void;
  externalOpenKomaTarget?: {
    seq: number;
    kind: 'koma_dm' | 'koma_match' | 'talk_request' | 'feed_comment' | 'koma_id_result';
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
      onRemoteThreadReady?: (remoteThreadId: string) => void;
    }
  ) => string;
  onSendText: (kthId: string, text: string, extra?: Partial<KomaMessage>) => void;
  onSendOneTimePhoto?: (kthId: string, mediaUrl?: string) => void;
  onMarkOneTimeOpened?: (kthId: string, msgId: string) => void;
  onMarkThreadRead: (kthId: string) => void;
  onPromoteToMap: (kthId: string) => void;
  onCreatePrivateKonomiCard: (label: string) => void;
  onUpdateMyKomaProfile: (next: {
    konomiCards: string[];
    specs: KomaSpecs;
    photos: KomaPhotoItem[];
    gender: '男性' | '女性' | '非公開';
    purposeBadge: KomaPurposeBadge;
    showGender: boolean;
    showFaculty: boolean;
    showGrade: boolean;
  }) => void;
  onToast?: (msg: string) => void;
  onRefresh?: () => Promise<void>;
  typingThreadIds?: Record<string, boolean>;
  unreadPendingThreadIds?: Record<string, boolean>;
  isGuest?: boolean;
  onRequireAuthGate?: (reasonText: string, title?: string) => void;
}

type KomaTabMode = 'all' | 'konomi' | 'free';
type KomaSortMode = 'recommended' | 'active' | 'shared_konomi' | 'newest';

const OFFICIAL_CARD_SET = new Set<string>(KONOMI_CARD_CATALOG);

function KomaTomoChapterInner(props: KomaTomoChapterProps) {
  const iapEnabled = isIapEnabled();
  const dailyLimit = props.dailyLikeLimit ?? getActiveDailyFreeLikeLimit();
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

  const [tabMode] = useState<KomaTabMode>('all');
  const [sortMode, setSortMode] = useState<KomaSortMode>('recommended');
  const [pinnedKthIds, setPinnedKthIds] = useState<string[]>([]);
  const [mutedKthIds, setMutedKthIds] = useState<string[]>([]);
  const [deletedKthIds, setDeletedKthIds] = useState<string[]>([]);

  useEffect(() => {
    const parsed = readCachedJson<{ pinned?: string[]; muted?: string[]; deleted?: string[] }>(
      'komanavi_koma_thread_prefs_v1',
      {}
    );
    if (Array.isArray(parsed?.pinned)) setPinnedKthIds(parsed.pinned);
    if (Array.isArray(parsed?.muted)) setMutedKthIds(parsed.muted);
    if (Array.isArray(parsed?.deleted)) setDeletedKthIds(parsed.deleted);
  }, []);

  const persistKomaThreadPrefs = (next: { pinned?: string[]; muted?: string[]; deleted?: string[] }) => {
    const p = next.pinned ?? pinnedKthIds;
    const m = next.muted ?? mutedKthIds;
    const d = next.deleted ?? deletedKthIds;
    setPinnedKthIds(p);
    setMutedKthIds(m);
    setDeletedKthIds(d);
    if (typeof window !== 'undefined') {
      const nextPrefs = { pinned: p, muted: m, deleted: d };
      writeCachedJson('komanavi_koma_thread_prefs_v1', nextPrefs);
      window.dispatchEvent(new CustomEvent('komanavi-koma-prefs-changed', { detail: nextPrefs }));
    }
  };
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [likeShopOpen, setLikeShopOpen] = useState(false);
  const [receivedLikesOpen, setReceivedLikesOpen] = useState(false);
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [matchCelebrateProf, setMatchCelebrateProf] = useState<KomaProfile | null>(null);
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
  const komaSubtabPanelRef = useRef<HTMLDivElement | null>(null);
  const switchKomaMainView = (next: 'groups' | 'feed') => {
    if (next === komaMainView) return;
    setSubtabAnimClass(next === 'feed' ? 'koma-subtab-enter-right' : 'koma-subtab-enter-left');
    if (komaSubtabPanelRef.current) {
      komaSubtabPanelRef.current.style.transition = '';
      komaSubtabPanelRef.current.style.transform = '';
      komaSubtabPanelRef.current.style.opacity = '';
      komaSubtabPanelRef.current.style.willChange = '';
    }
    if (next === 'feed') setOpenMyIgProfileSeq(0);
    setKomaMainView(next);
  };
  const [openMyIgProfileSeq, setOpenMyIgProfileSeq] = useState(0);
  const [openComposerSeq, setOpenComposerSeq] = useState(0);
  const [openCreateGroupSeq, setOpenCreateGroupSeq] = useState(0);
  const [openLinkedGroupId, setOpenLinkedGroupId] = useState<string | null>(null);
  const [feedExternalPostId, setFeedExternalPostId] = useState<string | null>(null);
  const [pendingShareFeedGroup, setPendingShareFeedGroup] = useState<{ id: string; title: string; category: string } | null>(null);
  const [quickActionOpen, setQuickActionOpen] = useState(false);
  const [quickActionExpanded, setQuickActionExpanded] = useState(false);
  const quickActionTouchStartY = useRef<number | null>(null);
  const quickActionDidSwipe = useRef(false);
  const [viralShareInput, setViralShareInput] = useState<ViralCardInput | null>(null);

  useEffect(() => {
    if ((props.quickActionSignal ?? 0) > 0) {
      setQuickActionOpen((v) => !v);
    }
  }, [props.quickActionSignal]);

  const { externalOpenGroupId, onClearExternalOpenGroupId } = props;
  useEffect(() => {
    if (externalOpenGroupId) {
      setKomaMainView('groups');
      setOpenLinkedGroupId(externalOpenGroupId);
      onClearExternalOpenGroupId?.();
    }
  }, [externalOpenGroupId, onClearExternalOpenGroupId]);

  // .ac.jp student email verification is base trust; optional student ID adds host badge
  const isMessagingApproved = true;

  const { externalOpenKomaTarget, onClearExternalOpenKomaTarget } = props;
  useEffect(() => {
    if (!externalOpenKomaTarget) return;
    const { kind, threadId, profileId, postId } = externalOpenKomaTarget;
    if (kind === 'feed_comment' && postId) {
      setInboxOpen(false);
      setActiveKthId(null);
      setKomaMainView('feed');
      setFeedExternalPostId(postId);
      onClearExternalOpenKomaTarget?.();
      return;
    }
    setKomaMainView('groups');
    if (kind === 'talk_request') {
      setActiveKthId(null);
      setInboxTab('requests');
      setInboxOpen(true);
      onClearExternalOpenKomaTarget?.();
      return;
    }
    if (kind === 'koma_id_result') {
      setActiveKthId(null);
      setInboxTab('threads');
      setInboxOpen(true);
      onClearExternalOpenKomaTarget?.();
      return;
    }
    if (kind === 'koma_dm' || kind === 'koma_match') {
      setInboxTab('threads');
      setInboxOpen(true);
      if (!isMessagingApproved) {
        const expireTimer = window.setTimeout(() => {
          onClearExternalOpenKomaTarget?.();
        }, 6000);
        return () => window.clearTimeout(expireTimer);
      }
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

  useOverlayLock(quickActionOpen, () => setQuickActionOpen(false));
  useEffect(() => {
    if (!quickActionOpen) setQuickActionExpanded(false);
  }, [quickActionOpen]);
  // Symmetric 10-condition campus-community filter grid (strictly NO opposite-sex matching filter)
  const [filterFaculty, setFilterFaculty] = useState('すべて');
  const [filterYearNum, setFilterYearNum] = useState('すべて');
  const [filterPurpose, setFilterPurpose] = useState<string>('すべて');
  const [filterAgeBand, setFilterAgeBand] = useState<'すべて' | '18to20' | '21to23' | '24plus'>('すべて');
  const [filterBloodType, setFilterBloodType] = useState('すべて');
  const [filterMbti, setFilterMbti] = useState('すべて');
  const [filterHeightBand, setFilterHeightBand] = useState<'すべて' | 'under160' | '160to175' | 'over175'>('すべて');
  const [filterAlcohol, setFilterAlcohol] = useState('すべて');
  const [filterSmoking, setFilterSmoking] = useState('すべて');
  const [filterBirthplace, setFilterBirthplace] = useState('すべて');
  const [excludeSameDeptAndYear, setExcludeSameDeptAndYear] = useState(false);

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
          height: '',
          birthplace: '',
          bloodType: '',
          mbti: '',
          alcohol: '',
          smoking: '',
          holiday: '',
          replyPace: '',
          meetPref: '',
          bio: '',
        }
  );
  const [draftKonomi, setDraftKonomi] = useState<string[]>(() =>
    hasInitialGatePhotos ? props.myKonomiCards.filter((c) => OFFICIAL_CARD_SET.has(c)) : []
  );
  const [draftPhotos, setDraftPhotos] = useState<KomaPhotoItem[]>(props.myPhotos);
  const [draftGender, setDraftGender] = useState<'男性' | '女性' | ''>(() =>
    hasInitialGatePhotos ? (props.myGender === '女性' ? '女性' : '男性') : ''
  );
  const [draftPurpose, setDraftPurpose] = useState<KomaPurposeBadge | ''>(() =>
    hasInitialGatePhotos ? props.myPurposeBadge : ''
  );
  const [draftShowFaculty, setDraftShowFaculty] = useState(props.myShowFaculty);
  const [draftShowGrade, setDraftShowGrade] = useState(props.myShowGrade);
  const [newPrivateCardDraft, setNewPrivateCardDraft] = useState('');
  const qaStorageKey = getScopedKomaQaStorageKey(props.userId);
  const [draftQa, setDraftQa] = useState<{ q: string; a: string }[]>(() => {
    const defaults = KOMA_QA_PROMPTS.map((q) => ({ q, a: '' }));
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
  const komaInnerSwipeRef = React.useRef<{
    sx: number;
    sy: number;
    dx: number;
    dy: number;
    t0: number;
    mode: 'idle' | 'pending' | 'horizontal' | 'vertical';
    pointerId: number | null;
    source: 'touch' | 'pointer' | null;
  }>({ sx: 0, sy: 0, dx: 0, dy: 0, t0: 0, mode: 'idle', pointerId: null, source: null });
  const didInnerDragRef = React.useRef(false);
  const [idDocPreview, setIdDocPreview] = useState<string | null>(null);
  const [idBirthDate, setIdBirthDate] = useState('');
  const [sufficiencyNote, setSufficiencyNote] = useState<string | null>(null);
  const [aiVerifyStatus, setAiVerifyStatus] = useState<KomaAiVerifyStatus>(() =>
    loadKomaVerificationRecord(props.userId).aiStatus
  );
  const [adminVerifyStatus, setAdminVerifyStatus] = useState<KomaAdminVerifyStatus>(() =>
    loadKomaVerificationRecord(props.userId).adminStatus
  );
  const [aiVerifyReason, setAiVerifyReason] = useState<string | null>(() =>
    loadKomaVerificationRecord(props.userId).reason ?? null
  );
  const [aiVerifyDocType, setAiVerifyDocType] = useState<string | null>(() =>
    loadKomaVerificationRecord(props.userId).documentType ?? null
  );
  const [checkingAdminStatus, setCheckingAdminStatus] = useState(false);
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
  const seenRequestStorageKey = `komanavi_koma_req_seen_v1_${props.userId ?? 'anon'}`;
  const loadStoredIds = (key: string): string[] => {
    const parsed = readCachedJson<unknown[]>(key, []);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  };
  const [readKomaNotifIds, setReadKomaNotifIdsRaw] = useState<string[]>(() => loadStoredIds(readNotifStorageKey));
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
  const markRequestsSeen = (ids: string[]) => {
    if (ids.length === 0) return;
    setSeenRequestIdsRaw((prev) => {
      if (ids.every((id) => prev.includes(id))) return prev;
      const next = Array.from(new Set([...prev, ...ids]));
      persistIds(seenRequestStorageKey, next);
      return next;
    });
  };
  const [activeKthId, setActiveKthId] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ kthId: string; scene: KomaPhotoItem['scene'] } | null>(null);

  const myEditSheet = useExpandableSheet({ onClose: closeMyEdit });
  const msgLikeSheet = useExpandableSheet({ onClose: () => setMsgLikeTarget(null) });
  const komaChipDrag = useHorizontalDragScroll();
  const komaScrollRef = useRef<HTMLDivElement>(null);
  const groupsRefreshRef = useRef<(() => Promise<void>) | null>(null);
  const feedRefreshRef = useRef<(() => Promise<void>) | null>(null);
  const komaPull = usePullToRefresh({
    getScrollTop: () => komaScrollRef.current?.scrollTop ?? 0,
    onRefresh: async () => {
      await Promise.all([
        props.onRefresh?.(),
        komaMainView === 'groups' ? groupsRefreshRef.current?.() : feedRefreshRef.current?.(),
      ]);
    },
  });

  useOverlayLock(filterDrawerOpen, () => setFilterDrawerOpen(false), { blockSwipe: false });
  useOverlayLock(komaNotifOpen, () => setKomaNotifOpen(false));
  useOverlayLock(inboxOpen && !activeKthId, () => setInboxOpen(false));
  useOverlayLock(Boolean(activeKthId), () => setActiveKthId(null));
  useOverlayLock(Boolean(sheetProfileId), () => setSheetProfileId(null));
  useOverlayLock(myEditOpen, closeMyEdit);
  useOverlayLock(receivedLikesOpen, () => setReceivedLikesOpen(false));
  useOverlayLock(Boolean(msgLikeTarget), () => setMsgLikeTarget(null));
  useOverlayLock(likeShopOpen, () => setLikeShopOpen(false));
  useOverlayLock(Boolean(matchCelebrateProf), () => setMatchCelebrateProf(null));
  useOverlayLock(Boolean(viewer), () => setViewer(null));

  const gradeLabels = getGradeLabelsForUni(props.uni);
  const myYearNum = Number(props.myYear.match(/^(\d)/)?.[1] ?? '3');
  const blockedSet = useMemo(() => new Set(props.blockedUserIds ?? []), [props.blockedUserIds]);
  const skippedSet = useMemo(() => new Set(skippedIds), [skippedIds]);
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
        deletedThreadIds: deletedKthIds,
        blockedIds: props.blockedUserIds,
        respondedRequestIds,
        allowDemoFallback: IS_DEMO_SEED_ENABLED,
      }),
    [props.profiles, props.threads, deletedKthIds, props.blockedUserIds, respondedRequestIds]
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
    const statusWritePromise = markRequestStatus(req.profile.id, 'accepted');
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
      initialMessage: `【${req.purposeTag}】${req.message}`,
      onRemoteThreadReady: (remoteThreadId) => {
        triggerMatchPush(remoteThreadId);
      },
    });
    props.onMarkThreadRead(kthId);
    setInboxTab('threads');
    setActiveKthId(kthId);
    if (/^[0-9a-f-]{36}$/i.test(kthId)) {
      triggerMatchPush(kthId);
    }
    void hapticSuccess();
    props.onToast?.(`${req.profile.name}さんのリクエストを承認しトークを開始しました`);
  };

  const handleDeclineIncomingRequest = (req: KomaIncomingTalkRequest) => {
    markRequestStatus(req.profile.id, 'declined');
    setKomaCooldowns(recordKomaRequestRejected(cooldownScope, req.profile.id));
    void hapticLight();
    props.onToast?.('メッセージリクエストを辞退しました');
  };

  const handleBlockFromRequest = (req: KomaIncomingTalkRequest) => {
    markRequestStatus(req.profile.id, 'declined');
    props.onBlockProfile?.(req.profile.id, req.profile.name);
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

  const uploadedKomaPhotos = useMemo(
    () => props.myPhotos.filter((p) => Boolean(p.customUrl)),
    [props.myPhotos]
  );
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

  const activeFilterCount =
    (filterFaculty !== 'すべて' ? 1 : 0) +
    (filterYearNum !== 'すべて' ? 1 : 0) +
    (filterPurpose !== 'すべて' ? 1 : 0) +
    (filterAgeBand !== 'すべて' ? 1 : 0) +
    (filterBloodType !== 'すべて' ? 1 : 0) +
    (filterMbti !== 'すべて' ? 1 : 0) +
    (filterHeightBand !== 'すべて' ? 1 : 0) +
    (filterAlcohol !== 'すべて' ? 1 : 0) +
    (filterSmoking !== 'すべて' ? 1 : 0) +
    (filterBirthplace !== 'すべて' ? 1 : 0) +
    (excludeSameDeptAndYear ? 1 : 0);

  const toggleKomaVoiceRecord = () => {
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
      if (blockedSet.has(p.id) || skippedSet.has(p.id)) return false;
      // Once connected, hide profile card from discovery feed (conversations live in Messages)
      if (p.matched) return false;
      // Strict Everytime-grade separation between 在学生 and OB・OG pools
      if (props.accountRoleMode === 'obog') {
        if (!p.isObOg) return false;
      } else {
        if (p.isObOg) return false;
      }
      if (tabMode === 'free' && p.freeMatch.length === 0) return false;
      if (tabMode === 'konomi' && getSharedOfficialCards(p).length === 0) return false;

      if (excludeSameDeptAndYear && p.faculty === props.myFaculty && p.yearNum === myYearNum) {
        return false;
      }
      if (filterFaculty !== 'すべて' && p.faculty !== filterFaculty) return false;
      if (filterYearNum !== 'すべて' && String(p.yearNum ?? '') !== filterYearNum) return false;
      if (filterPurpose !== 'すべて' && p.purposeBadge !== filterPurpose) return false;
      if (filterBloodType !== 'すべて' && p.specs.bloodType !== filterBloodType) return false;
      if (filterAgeBand !== 'すべて') {
        const ageNum = parseInt(p.specs.age ?? '', 10) || (18 + (p.yearNum ?? 2));
        if (filterAgeBand === '18to20' && ageNum > 20) return false;
        if (filterAgeBand === '21to23' && (ageNum < 21 || ageNum > 23)) return false;
        if (filterAgeBand === '24plus' && ageNum < 24) return false;
      }
      if (filterMbti !== 'すべて' && p.specs.mbti !== filterMbti) return false;
      if (filterAlcohol !== 'すべて' && p.specs.alcohol !== filterAlcohol) return false;
      if (filterSmoking !== 'すべて' && p.specs.smoking !== filterSmoking) return false;
      if (filterBirthplace !== 'すべて' && p.specs.birthplace !== filterBirthplace) return false;

      if (filterHeightBand !== 'すべて') {
        const cm = parseHeightCm(p.specs.height);
        if (!cm) return false;
        if (filterHeightBand === 'under160' && cm >= 160) return false;
        if (filterHeightBand === '160to175' && (cm < 160 || cm > 175)) return false;
        if (filterHeightBand === 'over175' && cm <= 175) return false;
      }

      return true;
    });

    const getSortKey = (profile: KomaProfile) => {
      if (sortMode === 'active') return profile.createdOrder ?? 99;
      if (sortMode === 'shared_konomi') return -getSharedOfficialCards(profile).length;
      if (sortMode === 'newest') return profile.createdOrder ?? 99;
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
    getCommonCourseMatches,
    blockedSet,
    skippedSet,
    props.accountRoleMode,
    myYearNum,
    tabMode,
    sortMode,
    filterFaculty,
    filterYearNum,
    filterPurpose,
    filterAgeBand,
    filterBloodType,
    filterMbti,
    filterHeightBand,
    filterAlcohol,
    filterSmoking,
    filterBirthplace,
    excludeSameDeptAndYear,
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

  const formatProfileMetaLine = (prof: KomaProfile) => formatKomaProfileMetaLine(prof, props.uni);

  const handleCardTap = (prof: KomaProfile, e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const total = prof.photos.length;
    const cur = photoIndices[prof.id] ?? 0;

    if (relX < 0.22 && total > 1) {
      setPhotoIndices((prev) => ({ ...prev, [prof.id]: (cur - 1 + total) % total }));
    } else if (relX > 0.78 && total > 1) {
      setPhotoIndices((prev) => ({ ...prev, [prof.id]: (cur + 1) % total }));
    } else {
      openProfileSheet(prof);
    }
  };

  const isMasterUser = Boolean(props.isAdminUser);

  const komaNotifItems = useMemo<AppNotificationItem[]>(() => {
    const items: AppNotificationItem[] = [];
    incomingRequests.forEach((req) => {
      const nid = `knotif_req_${req.id}`;
      items.push({
        id: nid,
        kind: 'like',
        title: `${req.profile.name}さんからメッセージリクエスト`,
        body: `【${req.purposeTag}】${req.message}`,
        time: req.receivedAt,
        read: readKomaNotifIds.includes(nid) || seenRequestIds.includes(req.id),
        komaAction: 'requests',
        komaProfileId: req.profile.id,
      });
    });
    props.threads.forEach((t) => {
      if (!t.unread) return;
      const last = t.messages[t.messages.length - 1];
      const nid = `knotif_msg_${t.id}`;
      items.push({
        id: nid,
        kind: 'koma_msg',
        title: `${t.name}さんから新しいメッセージ`,
        body: last?.text || '新しいトークが届いています。',
        time: t.time,
        read: readKomaNotifIds.includes(nid),
        komaAction: 'messages',
        komaProfileId: t.profileId,
      });
    });
    return items;
  }, [incomingRequests, props.threads, readKomaNotifIds, seenRequestIds]);

  const komaUnreadNotifCount = komaNotifItems.filter((n) => !n.read).length;

  const refreshVerificationStatus = React.useCallback(async () => {
    const uid = props.userId;
    if (!isSupabaseConfigured || !supabase || !uid || !/^[0-9a-f-]{36}$/i.test(uid)) {
      return;
    }
    setCheckingAdminStatus(true);
    try {
      const { data } = await supabase
        .from('koma_id_verifications')
        .select('ai_status, ai_reason, detected_university')
        .eq('user_id', uid)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data) {
        const st = data.ai_status as string;
        const nextAdmin: KomaAdminVerifyStatus =
          st === 'verified' ? 'approved' : st === 'rejected' ? 'rejected' : 'pending_admin';
        const nextAi: KomaAiVerifyStatus =
          st === 'verified'
            ? 'ai_passed'
            : st === 'ai_passed' || st === 'manual_review' || st === 'rejected'
              ? st
              : 'manual_review';
        setAdminVerifyStatus(nextAdmin);
        setAiVerifyStatus(nextAi);
        if (data.ai_reason) setAiVerifyReason(data.ai_reason);
        saveKomaVerificationRecord(uid, {
          aiStatus: nextAi,
          adminStatus: nextAdmin,
          reason: data.ai_reason ?? null,
          detectedUniversity: data.detected_university ?? null,
          documentType: aiVerifyDocType,
        });
      }
    } finally {
      setCheckingAdminStatus(false);
    }
  }, [props.userId, aiVerifyDocType]);

  useEffect(() => {
    void refreshVerificationStatus();
  }, [refreshVerificationStatus]);

  useEffect(() => {
    const onVerifyUpdated = () => {
      const rec = loadKomaVerificationRecord(props.userId);
      setAiVerifyStatus(rec.aiStatus);
      setAdminVerifyStatus(rec.adminStatus);
      setAiVerifyReason(rec.reason ?? null);
      void refreshVerificationStatus();
    };
    window.addEventListener('komanavi-verify-updated', onVerifyUpdated);
    return () => window.removeEventListener('komanavi-verify-updated', onVerifyUpdated);
  }, [props.userId, refreshVerificationStatus]);

  const handleRunIdVerification = async (dataUrl: string) => {
    const age = calcAgeFromIsoDate(idBirthDate);
    if (age === null || age < 18) {
      setAiVerifyStatus('rejected');
      setAiVerifyReason(
        age !== null && age < 18
          ? '18歳未満の方はコマ友をご利用いただけません。'
          : '先に生年月日を正しく入力してから証明書をアップロードしてください。'
      );
      return;
    }
    setIdDocPreview(dataUrl);
    setAiVerifyReason(null);
    setAiVerifyStatus('ai_reviewing');
    const res = await verifyKomaIdDocument({
      imageDataUrl: dataUrl,
      declaredBirthDate: idBirthDate,
      expectedUniversity: props.uni,
      userId: props.userId,
      byokProvider: props.byokAiProvider,
      byokApiKey: props.byokApiKey,
    });
    setAiVerifyStatus(res.status);
    setAiVerifyReason(res.reason);
    setAiVerifyDocType(res.documentType);
    setSufficiencyNote(res.sufficiencyNote ?? null);
    if (res.extractedBirthDate && /^\d{4}-\d{2}-\d{2}$/.test(res.extractedBirthDate)) {
      const extAge = calcAgeFromIsoDate(res.extractedBirthDate);
      if (extAge !== null && extAge >= 18) {
        setIdBirthDate(res.extractedBirthDate);
        props.onToast?.(`証明書から生年月日（${res.extractedBirthDate}）を自動適用しました`);
      }
    }
    const nextAdmin: KomaAdminVerifyStatus = res.status === 'rejected' ? 'rejected' : 'pending_admin';
    setAdminVerifyStatus(nextAdmin);
    saveKomaVerificationRecord(props.userId, {
      aiStatus: res.status,
      adminStatus: nextAdmin,
      reason: res.reason,
      documentType: res.documentType,
      detectedUniversity: res.detectedUniversity,
      extractedBirthDate: res.extractedBirthDate,
      submittedAt: new Date().toISOString(),
    });
  };

  const handleUploadKomaPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const dataUrl = await compressImageFileToDataUrl(file, 960);
    if (!dataUrl) return;
    const isDup = await isDuplicateKomaPhoto(
      dataUrl,
      draftPhotos.map((p) => p.customUrl)
    );
    if (isDup) {
      props.onToast?.('同じ写真（または類似画像）は複数枚登録できません。別の写真を選択してください。');
      return;
    }
    setDraftPhotos((prev) => [
      ...prev.slice(0, 4),
      { scene: 'campus_coffee', caption: 'マイフォト', customUrl: dataUrl },
    ]);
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

  const handleGatePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, Math.max(0, 4 - gatePhotos.length));
    e.target.value = '';
    if (files.length === 0) return;
    setWizardError(null);
    const knownUrls: Array<string | undefined | null> = gatePhotos.map((p) => p.customUrl);
    const knownFileSigs = new Set<string>();
    const added: KomaPhotoItem[] = [];
    let blockedDuplicate = false;

    for (const file of files) {
      const fileSig = `${file.name}:${file.size}:${file.lastModified}`;
      if (knownFileSigs.has(fileSig)) {
        blockedDuplicate = true;
        continue;
      }
      const dataUrl = await compressImageFileToDataUrl(file, 960);
      if (!dataUrl) continue;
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
      const msg = '同じ写真（または類似した画像）は登録できません。別の写真を選択してください。';
      setWizardError(msg);
      props.onToast?.(msg);
    }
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

    if (!isAvatarMode && uploaded.length < 2) {
      setWizardStep(1);
      setWizardError('写真を2枚以上登録するか、アバターから1つ選択してください');
      return;
    }

    if (!draftPurpose || !draftGender || !draftSpecs.age) {
      setWizardStep(2);
      setWizardError('主な利用目的・性別・年齢（18〜29歳）を選択してください');
      return;
    }
    if (draftSpecs.meetPref.trim().length < 2) {
      setWizardStep(3);
      setWizardError('大学生活スタイルを選択または2文字以上で入力してください');
      return;
    }
    if (!draftSpecs.birthplace) {
      setWizardStep(4);
      setWizardError('出身地（エリア・都道府県）を選択してください');
      return;
    }
    const focusList = parseFocusAreaList(draftSpecs.holiday);
    if (focusList.length < 2) {
      setWizardStep(5);
      setWizardError('キャンパス関心領域を2個以上選択してください');
      return;
    }

    const resolvedBio = draftSpecs.bio.trim();

    const cleanQa = draftQa.slice(0, 5);
    writeCachedJson(qaStorageKey, cleanQa);
    void saveQaToSupabase(cleanQa);

    const nextAdmin: KomaAdminVerifyStatus = 'approved';
    setAdminVerifyStatus(nextAdmin);
    saveKomaVerificationRecord(props.userId, {
      aiStatus: 'ai_passed',
      adminStatus: nextAdmin,
      reason: null,
      documentType: '大学メール(.ac.jp)在学認証',
      submittedAt: new Date().toISOString(),
    });
    props.onUpdateMyKomaProfile({
      konomiCards: draftKonomi.filter((c) => OFFICIAL_CARD_SET.has(c)),
      specs: {
        ...draftSpecs,
        bio: resolvedBio,
        height: draftSpecs.height || '非公開',
        bloodType: draftSpecs.bloodType || '非公開',
        mbti: draftSpecs.mbti || '未設定',
        alcohol: draftSpecs.alcohol || '非公開',
        smoking: draftSpecs.smoking || '非公開',
        replyPace: draftSpecs.replyPace || 'マイペース',
      },
      photos: uploaded,
      gender: draftGender,
      purposeBadge: draftPurpose,
      showGender: true,
      showFaculty: draftShowFaculty,
      showGrade: draftShowGrade,
    });
    requestFirstKomaTour();
    props.onToast?.('コマ友の初期登録が完了しました！');
  };

  const handleSaveMyCard = () => {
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
      konomiCards: draftKonomi.filter((c) => OFFICIAL_CARD_SET.has(c)),
      specs: draftSpecs,
      photos: finalPhotos,
      gender: draftGender === '女性' ? '女性' : draftGender === '男性' ? '男性' : '非公開',
      purposeBadge: (draftPurpose || props.myPurposeBadge) as KomaPurposeBadge,
      showGender: Boolean(draftGender),
      showFaculty: draftShowFaculty,
      showGrade: draftShowGrade,
    });
    closeMyEdit();
  };

  const attemptLike = (prof: KomaProfile, likeMsg?: string, isFreePick = false) => {
    const cleanMsg = likeMsg?.trim();
    if (prof.liked && !cleanMsg) {
      props.onToast?.('送信済みのつながりリクエストは取り消せません');
      return false;
    }
    const cooldownStatus = getKomaRequestBlockStatus(komaCooldowns, prof.id);
    if (cooldownStatus.blocked && !prof.matched) {
      props.onToast?.(cooldownStatus.message ?? '現在この相手へは再申請できません');
      return false;
    }
    const cost = isFreePick && !cleanMsg ? 0 : cleanMsg ? SUPER_IINE_COST : 1;
    if (!isMasterUser && !prof.liked && likesLeft < cost) {
      if (iapEnabled) {
        if (cost > 1) {
          props.onToast?.(`メッセージ付きリクエストには${cost}回分が必要です`);
        }
        setLikeShopOpen(true);
      } else {
        props.onToast?.(`本日のリクエスト上限（${dailyLimit}回）に達しました · ${resetCountdown}`);
      }
      return false;
    }
    void triggerLightHaptic();
    setKomaCooldowns(recordKomaRequestSent(cooldownScope, prof.id));
    props.onToggleLike(prof.id, cleanMsg, isFreePick && !cleanMsg);
    if (prof.receivedLike) {
      setReceivedLikesOpen(false);
      setSheetProfileId(null);
      setMatchCelebrateProf(prof);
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
    if (cleanMsg && !isMessagingApproved) {
      props.onToast?.('事務局による本人確認の最終承認が完了するまで、メッセージ付きリクエストは送信できません');
      setInboxOpen(true);
      return;
    }
    if (prof.liked && !cleanMsg) {
      props.onToast?.('送信済みのつながりリクエストは取り消せません');
      return;
    }
    const cooldownStatus = getKomaRequestBlockStatus(komaCooldowns, prof.id);
    if (cooldownStatus.blocked && !prof.matched) {
      props.onToast?.(cooldownStatus.message ?? '現在この相手へは再申請できません');
      return;
    }
    const cost = isFreePick && !cleanMsg ? 0 : cleanMsg ? SUPER_IINE_COST : 1;
    if (!isMasterUser && !prof.liked && likesLeft < cost) {
      if (iapEnabled) {
        if (cost > 1) {
          props.onToast?.(`メッセージ付きリクエストには${cost}回分が必要です`);
        }
        setLikeShopOpen(true);
      } else {
        props.onToast?.(`本日のリクエスト上限（${dailyLimit}回）に達しました · ${resetCountdown}`);
      }
      return;
    }
    setPendingConfirm({
      title: cleanMsg
        ? `${prof.name}さんにメッセージ付きリクエストを送りますか？`
        : `${prof.name}さんにつながりリクエストを送りますか？`,
      message: cleanMsg
        ? `本日の残りリクエストを${SUPER_IINE_COST}回分消費してメッセージ付きリクエストを送信します（有効期限3日間・辞退時1ヶ月再申請不可）。`
        : '本日の残りリクエストを1回分消費して送信します（有効期限3日間・送信後は3日間再申請不可）。',
      confirmLabel: cleanMsg ? 'メッセージ付き申請を送る' : 'つながり申請を送る',
      onConfirm: () => {
        setPendingConfirm(null);
        if (attemptLike(prof, likeMsg, isFreePick)) {
          onSent?.();
        }
      },
    });
  };

  if (props.isGuest) {
    const isGroupPreview = komaMainView === 'groups';
    return (
      <div
        ref={komaPull.containerRef}
        {...komaPull.handlers}
        className="relative h-full w-full max-w-full overflow-hidden bg-[var(--kn-bg)]"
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
          className={`relative z-10 h-full w-full max-w-full overflow-y-auto overflow-x-hidden no-scrollbar pb-20 ${komaPull.contentClassName}`}
        >
        <AppHeader variant="canvas" title="コマ友" />
        <div className="px-3.5 pb-2.5 bg-[var(--kn-bg)]">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-[14px] bg-[#E5E8EC]">
            <button
              type="button"
              data-tutorial-target="tutorial-koma-tab-groups"
              onClick={() => setKomaMainView('groups')}
              className={`py-1.5 px-2 rounded-[10px] text-[12.5px] transition-colors smooth-tap ${
                isGroupPreview
                  ? 'bg-[var(--kn-surface)] font-bold text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                  : 'font-medium text-[var(--kn-text-secondary)]'
              }`}
            >
              3名以上グループ募集
            </button>
            <button
              type="button"
              data-tutorial-target="tutorial-koma-tab-feed"
              onClick={() => setKomaMainView('feed')}
              className={`py-1.5 px-2 rounded-[10px] text-[12.5px] transition-colors smooth-tap ${
                !isGroupPreview
                  ? 'bg-[var(--kn-surface)] font-bold text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                  : 'font-medium text-[var(--kn-text-secondary)]'
              }`}
            >
              大学メイト
            </button>
          </div>
        </div>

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
                  3名以上の募集・参加は在学生認証後に利用できます。
                </p>
              </div>
              <button
                type="button"
                data-tutorial-target="tutorial-koma-create-group"
                onClick={() =>
                  props.onRequireAuthGate?.(
                    '3名以上の勉強会・カフェ募集の作成・参加は、在学生認証（.ac.jp）後に利用できます。',
                    '募集の作成・参加は在学生限定です'
                  )
                }
                className="w-full py-3 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[13px] font-bold kn-press"
              >
                在学生認証して参加する
              </button>
            </div>
          </div>
        ) : (
          <div className="px-4 py-8 flex justify-center">
            <div className="w-full max-w-[340px] kn-section-card p-6 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[var(--kn-surface-subtle)] mx-auto flex items-center justify-center text-[var(--kn-text-primary)]">
                <AppIcon name="lock" className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-[16px] font-bold text-[var(--kn-text-primary)]">
                  大学メイト・フィード
                </h2>
                <p className="text-[12.5px] text-[var(--kn-text-secondary)] leading-[1.6] break-words [word-break:normal]">
                  <span className="font-num font-semibold">.ac.jp</span>
                  の認証後、同じ大学の募集やキャンパスフィードを利用できます。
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
                className="w-full py-3.5 px-4 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13.5px] font-bold shadow-[var(--kn-shadow-sm)] kn-press"
              >
                会員登録する
              </button>
            </div>
          </div>
        )}
        </div>
      </div>
    );
  }

  if (!hasRequiredKomaPhotos) {
    return (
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
        draftGender={draftGender}
        setDraftGender={setDraftGender}
        draftShowFaculty={draftShowFaculty}
        setDraftShowFaculty={setDraftShowFaculty}
        draftShowGrade={draftShowGrade}
        setDraftShowGrade={setDraftShowGrade}
        excludeSameDeptAndYear={excludeSameDeptAndYear}
        setExcludeSameDeptAndYear={setExcludeSameDeptAndYear}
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
        idBirthDate={idBirthDate}
        setIdBirthDate={setIdBirthDate}
        idDocPreview={idDocPreview}
        aiVerifyStatus={aiVerifyStatus}
        aiVerifyReason={aiVerifyReason}
        aiVerifyDocType={aiVerifyDocType}
        sufficiencyNote={sufficiencyNote}
        onGatePhotoUpload={handleGatePhotoUpload}
        onCreatePrivateCard={handleCreatePrivateCard}
        onRunIdVerification={handleRunIdVerification}
        onCompletePhotoGate={handleCompletePhotoGate}
      />
    );
  }

  return (
    <div
      ref={komaPull.containerRef}
      {...komaPull.handlers}
      className="relative h-full w-full max-w-full overflow-hidden bg-[var(--kn-bg)]"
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
        className={`relative z-10 h-full w-full max-w-full flex flex-col overflow-hidden ${komaPull.contentClassName}`}
      >
      <div className="relative shrink-0 z-30 bg-[var(--kn-bg)]">
        <AppHeader
          variant="canvas"
          title="コマ友"
          right={
            <>
              <button
                type="button"
                onClick={() => setKomaNotifOpen(true)}
                aria-label="コマ友 通知ボックス"
                className="relative w-8 h-8 rounded-full bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap text-[var(--kn-text-primary)]"
              >
                <AppIcon name="bell" className="w-4 h-4" />
                {komaUnreadNotifCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-[7px] h-[7px] rounded-full bg-[#F04452] ring-[1.5px] ring-[var(--kn-surface)]" />
                )}
              </button>
              <button
                data-tutorial-target="tutorial-koma-profile-btn"
                onClick={() => {
                  setOpenMyIgProfileSeq((s) => s + 1);
                }}
                className="px-3 py-1.5 rounded-full text-[12px] font-semibold bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] whitespace-nowrap shrink-0 transition-colors smooth-tap"
              >
                プロフィール
              </button>
              <button
                type="button"
                onClick={() => {
                  setInboxTab('threads');
                  setInboxOpen(true);
                }}
                className="relative px-3 py-1.5 rounded-full bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[12px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors smooth-tap"
              >
                {!isMessagingApproved && <AppIcon name="lock" className="w-3 h-3 text-[var(--kn-text-secondary)]" />}
                <span>メッセージ</span>
                {isMessagingApproved && (unreadCount > 0 || incomingRequests.length > 0) && (
                  <span
                    className="w-2 h-2 rounded-full bg-[#EF4444] shrink-0"
                    aria-label="未読メッセージあり"
                  />
                )}
              </button>
            </>
          }
        />

        {!isMessagingApproved && (
          <button
            type="button"
            onClick={() => setInboxOpen(true)}
            className="mx-3.5 mb-2 w-[calc(100%-1.75rem)] px-3.5 py-2 rounded-2xl bg-[#FFFBEB] text-left flex items-center justify-between gap-2 text-[12px] text-[#854D0E] smooth-tap"
          >
            <span className="font-semibold truncate inline-flex items-center gap-1.5">
              <AppIcon name="lock" className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">本人確認の確認中（完了後にメッセージ利用可）</span>
            </span>
            <span className="font-bold inline-flex items-center gap-0.5 shrink-0">
              <span>確認</span>
              <AppIcon name="chevronRight" className="w-3.5 h-3.5" />
            </span>
          </button>
        )}

        {/* Campus community tabs */}
        <div className="px-3.5 pb-0 bg-[var(--kn-bg)]">
          <div className="grid grid-cols-2 border-b border-[var(--kn-border-subtle)]">
            <button
              type="button"
              data-tutorial-target="tutorial-koma-tab-groups"
              onClick={() => switchKomaMainView('groups')}
              className={`py-2.5 px-2 border-b-2 text-[12.5px] transition-colors smooth-tap ${
                komaMainView === 'groups'
                  ? 'border-[var(--kn-text-primary)] font-bold text-[var(--kn-text-primary)]'
                  : 'border-transparent font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              募集・グループチャット
            </button>
            <button
              type="button"
              data-tutorial-target="tutorial-koma-tab-feed"
              onClick={() => switchKomaMainView('feed')}
              className={`py-2.5 px-2 border-b-2 text-[12.5px] transition-colors smooth-tap ${
                komaMainView === 'feed'
                  ? 'border-[var(--kn-text-primary)] font-bold text-[var(--kn-text-primary)]'
                  : 'border-transparent font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              キャンパスフィード
            </button>
          </div>
        </div>
      </div>

      <div
        ref={komaScrollRef}
        data-campus-feed-scroll
        data-no-chapter-swipe={komaMainView === 'feed' ? 'strict' : undefined}
        onClickCapture={(e) => {
          if (didInnerDragRef.current) {
            e.preventDefault();
            e.stopPropagation();
            didInnerDragRef.current = false;
          }
        }}
        onTouchStart={(e) => {
          if (e.touches.length !== 1) return;
          const target = e.target as HTMLElement | null;
          if (target?.closest('input, textarea, select')) {
            komaInnerSwipeRef.current.mode = 'idle';
            return;
          }
          const hScroll = target?.closest('.touch-pan-x, .overflow-x-auto, [data-no-chapter-swipe]') as HTMLElement | null;
          if (hScroll && hScroll !== e.currentTarget && hScroll.scrollWidth > hScroll.clientWidth + 2) {
            komaInnerSwipeRef.current.mode = 'idle';
            return;
          }
          const applySubtabDrag = (dragDx: number, animate = false) => {
            const el = komaSubtabPanelRef.current;
            if (!el) return;
            const reduced =
              typeof window !== 'undefined' &&
              Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
            el.style.willChange = animate && dragDx === 0 ? '' : 'transform, opacity';
            el.style.transition =
              animate && !reduced
                ? 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease'
                : 'none';
            el.style.transform = dragDx === 0 ? 'translate3d(0, 0, 0)' : `translate3d(${dragDx}px, 0, 0)`;
            el.style.opacity = dragDx === 0 ? '1' : String(Math.max(0.76, 1 - Math.abs(dragDx) / 520));
          };
          void applySubtabDrag;
          komaInnerSwipeRef.current = {
            sx: e.touches[0].clientX,
            sy: e.touches[0].clientY,
            dx: 0,
            dy: 0,
            t0: Date.now(),
            mode: 'pending',
            pointerId: null,
            source: 'touch',
          };
        }}
        onTouchMove={(e) => {
          const st = komaInnerSwipeRef.current;
          if (st.source !== 'touch' || st.mode === 'idle' || st.mode === 'vertical' || e.touches.length !== 1) return;
          const dx = e.touches[0].clientX - st.sx;
          const dy = e.touches[0].clientY - st.sy;
          st.dx = dx;
          st.dy = dy;
          if (st.mode === 'pending') {
            if (Math.hypot(dx, dy) < 9) return;
            const isHorizontal = Math.abs(dx) >= Math.abs(dy) * 0.92;
            const wantsSubtab =
              isHorizontal &&
              ((komaMainView === 'groups' && dx < 0) || (komaMainView === 'feed' && dx > 0));
            if (wantsSubtab) {
              komaPull.cancelPull();
              st.mode = 'horizontal';
              st.sx = e.touches[0].clientX;
              st.t0 = Date.now();
              didInnerDragRef.current = true;
              e.stopPropagation();
            } else {
              st.mode = 'vertical';
            }
            return;
          }
          if (st.mode === 'horizontal') {
            e.stopPropagation();
            const dragDx = e.touches[0].clientX - st.sx;
            st.dx = dragDx;
            const el = komaSubtabPanelRef.current;
            if (el) {
              const damped = (komaMainView === 'groups' ? Math.min(0, dragDx) : Math.max(0, dragDx)) * 0.88;
              el.style.willChange = 'transform, opacity';
              el.style.transition = 'none';
              el.style.transform = `translate3d(${damped}px, 0, 0)`;
              el.style.opacity = String(Math.max(0.78, 1 - Math.abs(damped) / 520));
            }
          }
        }}
        onTouchEnd={(e) => {
          const st = komaInnerSwipeRef.current;
          if (st.source !== 'touch') return;
          const wasHorizontal = st.mode === 'horizontal';
          st.mode = 'idle';
          st.source = null;
          if (!wasHorizontal) return;
          e.stopPropagation();
          didInnerDragRef.current = false;
          const velocity = Math.abs(st.dx) / Math.max(1, Date.now() - st.t0);
          const fastFlick = Math.abs(st.dx) >= 20 && velocity >= 0.28;
          if (komaMainView === 'groups' && (st.dx <= -42 || (st.dx < 0 && fastFlick))) {
            switchKomaMainView('feed');
          } else if (komaMainView === 'feed' && (st.dx >= 42 || (st.dx > 0 && fastFlick))) {
            switchKomaMainView('groups');
          } else if (komaSubtabPanelRef.current) {
            const el = komaSubtabPanelRef.current;
            el.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease';
            el.style.transform = 'translate3d(0, 0, 0)';
            el.style.opacity = '1';
          }
        }}
        onTouchCancel={(e) => {
          const st = komaInnerSwipeRef.current;
          if (st.source !== 'touch') return;
          if (st.mode === 'horizontal') e.stopPropagation();
          st.mode = 'idle';
          st.source = null;
          didInnerDragRef.current = false;
          if (komaSubtabPanelRef.current) {
            const el = komaSubtabPanelRef.current;
            el.style.transition = 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease';
            el.style.transform = 'translate3d(0, 0, 0)';
            el.style.opacity = '1';
          }
        }}
        onPointerDown={(e) => {
          if (e.pointerType === 'touch' || e.button !== 0) return;
          const target = e.target as HTMLElement | null;
          if (target?.closest('input, textarea, select')) {
            komaInnerSwipeRef.current.mode = 'idle';
            return;
          }
          const hScroll = target?.closest('.touch-pan-x, .overflow-x-auto, [data-no-chapter-swipe]') as HTMLElement | null;
          if (hScroll && hScroll !== e.currentTarget && hScroll.scrollWidth > hScroll.clientWidth + 2) {
            komaInnerSwipeRef.current.mode = 'idle';
            return;
          }
          komaInnerSwipeRef.current = {
            sx: e.clientX,
            sy: e.clientY,
            dx: 0,
            dy: 0,
            t0: Date.now(),
            mode: 'pending',
            pointerId: e.pointerId,
            source: 'pointer',
          };
        }}
        onPointerMove={(e) => {
          const st = komaInnerSwipeRef.current;
          if (st.source !== 'pointer' || st.pointerId !== e.pointerId || st.mode === 'idle' || st.mode === 'vertical') {
            return;
          }
          const dx = e.clientX - st.sx;
          const dy = e.clientY - st.sy;
          st.dx = dx;
          st.dy = dy;
          if (st.mode === 'pending') {
            if (Math.hypot(dx, dy) < 9) return;
            const isHorizontal = Math.abs(dx) >= Math.abs(dy) * 0.92;
            const wantsSubtab =
              isHorizontal &&
              ((komaMainView === 'groups' && dx < 0) || (komaMainView === 'feed' && dx > 0));
            if (wantsSubtab) {
              komaPull.cancelPull();
              st.mode = 'horizontal';
              st.sx = e.clientX;
              st.t0 = Date.now();
              didInnerDragRef.current = true;
              e.stopPropagation();
            } else {
              st.mode = 'vertical';
            }
            return;
          }
          if (st.mode === 'horizontal') {
            e.stopPropagation();
            const dragDx = e.clientX - st.sx;
            st.dx = dragDx;
            const el = komaSubtabPanelRef.current;
            if (el) {
              const damped = (komaMainView === 'groups' ? Math.min(0, dragDx) : Math.max(0, dragDx)) * 0.88;
              el.style.willChange = 'transform, opacity';
              el.style.transition = 'none';
              el.style.transform = `translate3d(${damped}px, 0, 0)`;
              el.style.opacity = String(Math.max(0.78, 1 - Math.abs(damped) / 520));
            }
          }
        }}
        onPointerUp={(e) => {
          const st = komaInnerSwipeRef.current;
          if (st.source !== 'pointer' || st.pointerId !== e.pointerId) return;
          const wasHorizontal = st.mode === 'horizontal';
          st.mode = 'idle';
          st.pointerId = null;
          st.source = null;
          if (!wasHorizontal) {
            didInnerDragRef.current = false;
            return;
          }
          e.stopPropagation();
          window.setTimeout(() => {
            didInnerDragRef.current = false;
          }, 80);
          const velocity = Math.abs(st.dx) / Math.max(1, Date.now() - st.t0);
          const fastFlick = Math.abs(st.dx) >= 20 && velocity >= 0.28;
          if (komaMainView === 'groups' && (st.dx <= -42 || (st.dx < 0 && fastFlick))) {
            switchKomaMainView('feed');
          } else if (komaMainView === 'feed' && (st.dx >= 42 || (st.dx > 0 && fastFlick))) {
            switchKomaMainView('groups');
          } else if (komaSubtabPanelRef.current) {
            const el = komaSubtabPanelRef.current;
            el.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease';
            el.style.transform = 'translate3d(0, 0, 0)';
            el.style.opacity = '1';
          }
        }}
        onPointerCancel={(e) => {
          const st = komaInnerSwipeRef.current;
          if (st.source !== 'pointer' || st.pointerId !== e.pointerId) return;
          if (st.mode === 'horizontal') e.stopPropagation();
          st.mode = 'idle';
          st.pointerId = null;
          st.source = null;
          didInnerDragRef.current = false;
          if (komaSubtabPanelRef.current) {
            const el = komaSubtabPanelRef.current;
            el.style.transition = 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease';
            el.style.transform = 'translate3d(0, 0, 0)';
            el.style.opacity = '1';
          }
        }}
        className={`relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar pb-16 overscroll-y-contain ${
          komaMainView === 'groups' ? 'bg-[var(--kn-bg)]' : 'bg-[var(--kn-surface)]'
        }`}
      >
        <div ref={komaSubtabPanelRef} className="min-h-full">
        <div className={komaMainView === 'groups' ? `min-h-full ${subtabAnimClass}` : 'hidden'}>
          <CampusGroupsAndOpenChat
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
            externalOpenRoomId={openLinkedGroupId}
            externalOpenRoomMode={props.externalOpenGroupMode}
            externalCloseModalsSignal={komaTourCloseModalsSeq}
            onClearExternalRoomId={() => setOpenLinkedGroupId(null)}
            onRegisterRefresh={(fn) => {
              groupsRefreshRef.current = fn;
            }}
            onShareGroupCard={(room: CampusGroupRoom) => {
              setViralShareInput({
                loopId: 'campus_group_card',
                universityName: props.uni,
                title: room.title,
                subtitle: `${room.category} · ${room.campusSpot} (${room.scheduleLabel})`,
                metrics: [
                  { label: 'グループ種別', value: room.genderPolicy === 'mixed_3plus' ? '男女混合' : '同性限定' },
                  { label: '参加人数', value: room.maxMembers ? `${room.memberNames.length}/${room.maxMembers}名` : `${room.memberNames.length}名` },
                  { label: '最近の会話', value: formatLastConversationLabel(room) },
                ],
                highlights: [
                  room.description.slice(0, 30),
                  `集合・場所：${room.campusSpot}`,
                  `日時：${room.scheduleLabel}`,
                  '自動アーカイブ＆安全チェックイン対応',
                ],
                shareParams: { group: room.id, cat: room.category },
              });
            }}
            onShareToFeed={(room: CampusGroupRoom) => {
              if (!room.joined) return;
              setPendingShareFeedGroup({
                id: room.id,
                title: room.title,
                category: room.category,
              });
              setKomaMainView('feed');
            }}
            onToast={props.onToast}
          />
        </div>
        <div className={komaMainView === 'feed' ? `min-h-full ${subtabAnimClass}` : 'hidden'}>
          <CampusInstagramFeed
            isActive={komaMainView === 'feed'}
            uni={props.uni}
            userId={props.userId || 'local-student'}
            isGuest={Boolean(props.isGuest)}
            isMasterUser={isMasterUser}
            myName={props.myName || 'キャンパスメンバー'}
            myFaculty={props.myFaculty}
            myYear={props.myYear}
            myDoodleIdx={props.doodleIdx ?? 0}
            myAvatarUrl={props.myPhotos[0]?.customUrl ?? props.customPhotoUrl ?? null}
            myPhotos={props.myPhotos}
            myGender={props.myGender}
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
              setOpenLinkedGroupId(gid);
            }}
            onOpenProfileSettings={() => {
              setDraftSpecs(props.mySpecs);
              setDraftKonomi(props.myKonomiCards.filter((c) => OFFICIAL_CARD_SET.has(c)));
              setDraftPhotos(props.myPhotos);
              setDraftGender(props.myGender === '女性' ? '女性' : '男性');
              setDraftPurpose(props.myPurposeBadge);
              setDraftShowFaculty(props.myShowFaculty);
              setDraftShowGrade(props.myShowGrade);
              setMyEditOpen(true);
            }}
            onStartPurposeChat={(peerId, peerName, purpose, introMessage) => {
              props.onStartChat(peerId, {
                name: peerName,
                sub: `${props.uni} 在学生`,
                initialMessage: `【${purpose}】${introMessage}`,
              });
            }}
            onToast={props.onToast}
          />
        </div>
        </div>
        </div>
      </div>

      <ViralShareModal
        input={viralShareInput}
        onClose={() => setViralShareInput(null)}
        onToast={props.onToast}
      />

      {/* Message-with-Connection-Request Modal */}
      {msgLikeTarget && (
        <ModalPortal>
          <div ref={msgLikeSheet.overlayRef} className={getExpandableSheetOverlayClass(msgLikeSheet.isFullscreen, 'z-50')}>
            <div onClick={() => setMsgLikeTarget(null)} className="absolute inset-0 bg-black/35 anim-fade" />
            <div
              ref={msgLikeSheet.sheetRef}
              {...msgLikeSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(msgLikeSheet.isFullscreen, msgLikeSheet.hasSheetInteracted, 'max-h-[75dvh]')}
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
                      <h3 className="text-[14.5px] font-bold text-[var(--kn-text-primary)] truncate">
                        {msgLikeTarget.name}さんにメッセージ付き申請
                      </h3>
                      <p className="text-[11px] text-[var(--kn-text-secondary)] font-num truncate">
                        {isMasterUser
                          ? 'マスター権限 · リクエスト上限なし'
                          : `${SUPER_IINE_COST}回分消費 · 本日残り ${freeLeft}/${dailyLimit}回`}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={() => setMsgLikeTarget(null)}
                    className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div ref={msgLikeSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-4 safe-sheet-pb">
                <div className="flex flex-wrap gap-1.5 mb-2.5">
                  {[
                    '共通の関心領域・講義が気になりました！',
                    '同じ時間が空いていますね。よければ話しませんか？',
                    '勉強・サークル情報など交換できたら嬉しいです！',
                  ].map((tpl) => (
                    <button
                      key={tpl}
                      type="button"
                      onClick={() => setMsgLikeDraft(tpl)}
                      className="px-2.5 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[11px] text-[var(--kn-text-primary)] hover:border-[var(--kn-border-strong)] text-left smooth-tap"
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
                    const text = msgLikeDraft.trim() || 'はじめまして！同じ大学なのでよかったらつながりませんか？';
                    requestLikeWithConfirm(msgLikeTarget, text, false, () => setMsgLikeTarget(null));
                  }}
                  className="mt-3 w-full py-3 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[13px] font-bold smooth-tap"
                >
                  メッセージ付きリクエストを送る
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {myEditOpen && (
        <ModalPortal>
          <div ref={myEditSheet.overlayRef} className={getExpandableSheetOverlayClass(myEditSheet.isFullscreen, 'z-[60]')}>
            <div onClick={closeMyEdit} className="absolute inset-0 bg-black/35 anim-fade" />
            <div
              ref={myEditSheet.sheetRef}
              {...myEditSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(myEditSheet.isFullscreen, myEditSheet.hasSheetInteracted, 'h-[88dvh]')} !bg-[var(--kn-bg)]`}
            >
              <div
                ref={myEditSheet.headerDragZoneRef}
                {...myEditSheet.headerHandlers}
                className="pt-2.5 pb-2 px-4 bg-[var(--kn-bg)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={myEditSheet.grabberProps} isFullscreen={myEditSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[16px] font-bold tracking-tight text-[var(--kn-text-primary)]">マイコマ友プロフィール</h3>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={closeMyEdit}
                    className="w-8 h-8 rounded-full bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div ref={myEditSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar px-3.5 pt-1 pb-4 space-y-3.5 bg-[var(--kn-bg)]">
                {/* Identity Summary Hero */}
                <div className="kn-section-card p-4 flex items-center gap-3.5">
                  <KomaPhotoAvatar photo={draftPhotos[0]} sizeClass="w-14 h-14 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[16px] font-bold text-[var(--kn-text-primary)] truncate">
                        {props.myName?.trim() || 'あなた'}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)] shrink-0">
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
                      <span className="text-[13.5px] font-bold text-[var(--kn-text-primary)] block leading-tight">
                        写真 <span className="font-num text-[var(--kn-text-secondary)] font-semibold">{draftPhotos.length}/5</span>
                      </span>
                      <span className="text-[11px] text-[var(--kn-text-secondary)]">1枚目が代表プロフィール画像</span>
                    </div>
                    <label className="px-3.5 py-1.5 rounded-full bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[11.5px] font-bold cursor-pointer shrink-0 transition-colors smooth-tap">
                      + 写真追加
                      <input type="file" accept="image/*" className="hidden" onChange={handleUploadKomaPhoto} />
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    {draftPhotos.map((ph, i) => (
                      <div key={i} className="space-y-1.5">
                        <div className={`relative aspect-[4/5] rounded-2xl overflow-hidden bg-[var(--kn-surface-subtle)] ${i === 0 ? 'ring-2 ring-[var(--kn-brand)]' : ''}`}>
                          <EditorialPhoto scene={ph.scene} customUrl={ph.customUrl} />
                          {i === 0 ? (
                            <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[10px] font-bold">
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
                              className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-full bg-white/95 text-[var(--kn-text-primary)] text-[10px] font-bold shadow-xs"
                            >
                              代表に
                            </button>
                          )}
                          {draftPhotos.length > 2 && (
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
                  <div className="p-4 space-y-2.5">
                    <span className="block text-[12.5px] font-bold text-[var(--kn-text-primary)]">主な利用目的</span>
                    <div className="flex flex-wrap gap-1.5">
                      {KOMA_PURPOSE_BADGES.map((badge) => (
                        <button
                          key={badge}
                          type="button"
                          onClick={() => setDraftPurpose(badge)}
                          className={`px-3 py-1.5 rounded-full text-[11.5px] font-semibold smooth-tap transition-colors ${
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
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-bold text-[var(--kn-text-primary)]">性別</span>
                      <select
                        value={draftGender}
                        onChange={(e) => setDraftGender(e.target.value as '男性' | '女性')}
                        className="bg-[var(--kn-surface-subtle)] border border-transparent rounded-xl px-3 py-1.5 text-[12px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
                      >
                        <option value="男性">男性</option>
                        <option value="女性">女性</option>
                      </select>
                    </div>
                    <div className="flex items-center justify-between gap-3 pt-1">
                      <span className="text-[13px] font-medium text-[var(--kn-text-primary)]">学部を表示</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={draftShowFaculty}
                        onClick={() => setDraftShowFaculty((v) => !v)}
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                          draftShowFaculty ? 'bg-[var(--kn-brand)]' : 'bg-[var(--kn-border-strong)]'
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
                          draftShowGrade ? 'bg-[var(--kn-brand)]' : 'bg-[var(--kn-border-strong)]'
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
                        <label className="block text-[12.5px] font-bold text-[var(--kn-text-primary)]">年齢</label>
                        <span className="font-num text-[12.5px] font-bold text-[var(--kn-text-primary)]">{draftSpecs.age || '20歳'}</span>
                      </div>
                      <KomaAgeWheelPicker
                        value={draftSpecs.age || '20歳'}
                        onChange={(ageLabel) => setDraftSpecs((prev) => ({ ...prev, age: ageLabel }))}
                      />
                    </div>
                    <div>
                      <label className="block text-[12.5px] font-bold text-[var(--kn-text-primary)] mb-1.5">出身地</label>
                      <select
                        value={draftSpecs.birthplace}
                        onChange={(e) => setDraftSpecs((prev) => ({ ...prev, birthplace: e.target.value }))}
                        className="kn-input w-full px-3 py-2.5 text-[12.5px] font-semibold"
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
                      <label className="block text-[12.5px] font-bold text-[var(--kn-text-primary)]">
                        キャンパス関心領域
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowAllFocusAreas((v) => !v)}
                        className="text-[11.5px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]"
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
                              className={`px-3 py-1.5 rounded-full text-[11.5px] font-semibold transition-colors smooth-tap ${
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
                    <label className="block text-[12.5px] font-bold text-[var(--kn-text-primary)]">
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
                            className={`px-3 py-1.5 rounded-full text-[11.5px] font-semibold transition-colors smooth-tap ${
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
                      className="kn-input w-full px-3.5 py-2.5 text-[12.5px] font-medium"
                    />
                  </div>
                </section>

                {/* 15s Voice Self-Intro Recorder */}
                <section className="kn-section-card p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-bold text-[var(--kn-text-primary)]">ボイス自己紹介（最大{VOICE_INTRO_LIMIT_SECONDS}秒）</div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)]">音声を録音してプロフィールに添付</div>
                    </div>
                    <button
                      type="button"
                      onClick={toggleKomaVoiceRecord}
                      disabled={voiceCapture.phase === 'stopping'}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-bold shrink-0 smooth-tap disabled:opacity-60 ${
                        voiceCapture.phase === 'recording'
                          ? 'bg-[var(--kn-status-danger)] text-white animate-pulse'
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
                        className="px-2.5 py-1 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <AppIcon name={playingVoiceProfId === 'self' ? 'pause' : 'play'} className="w-3 h-3" />
                        <span>{playingVoiceProfId === 'self' ? '停止' : `再生 (${voiceIntro.duration}s)`}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingConfirm({
                            title: 'ボイス自己紹介を削除しますか？',
                            message: '録音したボイス自己紹介を削除します。',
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
                </section>
              </div>

              <div className="px-3.5 pt-2 bg-[var(--kn-bg)] safe-sheet-pb">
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
          requestCooldownMessage={getKomaRequestBlockStatus(komaCooldowns, sheetProfile.id).message}
          onChangePhotoIndex={(nextIdx) =>
            setPhotoIndices((prev) => ({ ...prev, [sheetProfile.id]: nextIdx }))
          }
          onToggleVoicePlay={toggleProfileVoicePlay}
          onRequestLike={(prof) => requestLikeWithConfirm(prof)}
          onRequestBlock={(prof) =>
            setPendingConfirm({
              title: `${prof.name}さんをブロック・通報しますか？`,
              message: '一覧・メッセージから非表示になり、運営チームへ安全報告が送信されます。',
              confirmLabel: 'ブロック・通報する',
              danger: true,
              onConfirm: () => {
                setPendingConfirm(null);
                props.onBlockProfile?.(prof.id, prof.name);
                setSheetProfileId(null);
              },
            })
          }
          onOpenChat={(prof) => {
            const kthId = props.onStartChat(prof.id);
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
            setSheetProfileId(null);
            setInboxOpen(true);
          }}
          onClose={() => setSheetProfileId(null)}
        />
      )}

      {/* Isolated KomaTomo Inbox (Locked until Admin Final Verification Approval) */}
      {inboxOpen && (!activeThread || !isMessagingApproved) && (
        <KomaInboxModal
          isMessagingApproved={isMessagingApproved}
          aiVerifyStatus={aiVerifyStatus}
          adminVerifyStatus={adminVerifyStatus}
          aiVerifyReason={aiVerifyReason}
          idBirthDate={idBirthDate}
          checkingAdminStatus={checkingAdminStatus}
          threads={props.threads.filter((t) => !deletedKthIds.includes(t.id))}
          profiles={props.profiles}
          incomingRequests={incomingRequests}
          initialTab={inboxTab}
          onTabChange={setInboxTab}
          pinnedThreadIds={pinnedKthIds}
          mutedThreadIds={mutedKthIds}
          onAcceptRequest={handleAcceptIncomingRequest}
          onDeclineRequest={handleDeclineIncomingRequest}
          onBlockRequest={handleBlockFromRequest}
          onInspectProfile={(prof) => {
            openProfileSheet(prof);
          }}
          onTogglePinThread={(kthId) => {
            const nextPinned = pinnedKthIds.includes(kthId)
              ? pinnedKthIds.filter((id) => id !== kthId)
              : [...pinnedKthIds, kthId];
            persistKomaThreadPrefs({ pinned: nextPinned });
            props.onToast?.(
              nextPinned.includes(kthId) ? 'トークを上部に固定しました' : '固定を解除しました'
            );
          }}
          onToggleMuteThread={(kthId) => {
            const nextMuted = mutedKthIds.includes(kthId)
              ? mutedKthIds.filter((id) => id !== kthId)
              : [...mutedKthIds, kthId];
            persistKomaThreadPrefs({ muted: nextMuted });
            if (nextMuted.includes(kthId)) props.onMarkThreadRead(kthId);
            props.onToast?.(
              nextMuted.includes(kthId) ? '通知をオフにしました' : '通知をオンにしました'
            );
          }}
          onDeleteThread={(kthId) => {
            const nextDeleted = deletedKthIds.includes(kthId)
              ? deletedKthIds
              : [...deletedKthIds, kthId];
            persistKomaThreadPrefs({ deleted: nextDeleted });
            props.onMarkThreadRead(kthId);
            props.onToast?.('トークを削除しました');
          }}
          onChangeBirthDate={setIdBirthDate}
          onResubmitIdDoc={(dataUrl) => void handleRunIdVerification(dataUrl)}
          onRefreshVerificationStatus={() => void refreshVerificationStatus()}
          onRefresh={props.onRefresh}
          onCloseInbox={() => {
            setActiveKthId(null);
            setInboxOpen(false);
          }}
          onOpenThread={(kthId) => {
            setInboxTab('threads');
            props.onMarkThreadRead(kthId);
            setActiveKthId(kthId);
          }}
          onRequestsViewed={() => markRequestsSeen(incomingRequests.map((r) => r.id))}
          onToast={props.onToast}
        />
      )}

      {/* Isolated Chat Thread with Instagram + Telegram Hybrid Pill Bar */}
      {activeThread && isMessagingApproved && (
        <ModalPortal>
          <div className="absolute inset-0 z-40 flex items-center justify-center">
            <div className="relative w-full h-full bg-[#FFFFFF] overflow-hidden flex flex-col anim-slide">
              {(() => {
                const prof = props.profiles.find((p) => p.id === activeThread.profileId);
                const isPromoted = prof?.promotedToMap ?? false;
                const unifiedMsgs: UnifiedChatMessage[] = activeThread.messages.map((m) => ({
                  id: m.id,
                  from: m.from,
                  text: m.text ?? '',
                  time: m.time,
                  createdAtIso: m.createdAtIso,
                  deliveryStatus: m.deliveryStatus,
                  mediaType: m.mediaType ?? (m.type === 'onetime' ? 'image' : 'text'),
                  mediaUrl: m.mediaUrl,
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

                return (
                  <RichChatThreadView
                    key={activeThread.clientTempId || activeThread.id}
                    threadId={activeThread.id}
                    userId={props.userId}
                    partnerName={activeThread.name}
                    partnerSub={activeThread.sub}
                    myMemberName={props.myName || 'あなた'}
                    myDoodleIdx={props.doodleIdx ?? 0}
                    myAvatarUrl={props.customPhotoUrl ?? props.myPhotos.find((photo) => Boolean(photo.customUrl))?.customUrl ?? null}
                    partnerAvatar={
                      <KomaPhotoAvatar
                        photo={prof ? getKomaAccountAvatarPhoto(prof) : (activeThread.avatarUrl ? { scene: 'campus_coffee', caption: '', customUrl: activeThread.avatarUrl } : undefined)}
                        doodleIdx={prof?.doodleIdx}
                        name={activeThread.name}
                        sizeClass="w-8 h-8"
                      />
                    }
                    mapCenter={props.mapCenter}
                    onBack={() => {
                      props.onMarkThreadRead(activeThread.id);
                      setActiveKthId(null);
                      setInboxOpen(true);
                    }}
                    onMarkThreadRead={props.onMarkThreadRead}
                    onOpenPartnerProfile={() => {
                      if (prof) openProfileSheet(prof);
                      else setSheetProfileId(activeThread.profileId);
                    }}
                    headerRight={
                      <button
                        onClick={() => props.onPromoteToMap(activeThread.id)}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-bold shrink-0 transition-colors smooth-tap inline-flex items-center gap-1 ${
                          isPromoted
                            ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'
                            : 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                        }`}
                      >
                        {isPromoted ? (
                          <>
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-status-success)]" />
                            <span>マップ追加済</span>
                          </>
                        ) : (
                          'マップ友だちに追加'
                        )}
                      </button>
                    }
                    messages={unifiedMsgs}
                    onSendMessage={(msg) => {
                      props.onSendText(activeThread.id, msg.text || 'メディアを送信しました', {
                        mediaType: msg.mediaType,
                        mediaUrl: msg.mediaUrl,
                        fileName: msg.fileName,
                        fileSize: msg.fileSize,
                        mimeType: msg.mimeType,
                        voiceDurationSec: msg.voiceDurationSec,
                        viewMode: 'keep',
                        maxViews: undefined,
                        viewCount: 0,
                        replyToId: msg.replyToId,
                        replyPreview: msg.replyPreview,
                      });
                    }}
                    externalPartnerTyping={Boolean(
                      props.typingThreadIds?.[activeThread.id] ||
                        (activeThread.clientTempId && props.typingThreadIds?.[activeThread.clientTempId])
                    )}
                    lastOutgoingRead={!(
                      props.unreadPendingThreadIds?.[activeThread.id] ||
                      (activeThread.clientTempId && props.unreadPendingThreadIds?.[activeThread.clientTempId])
                    )}
                    onToast={props.onToast}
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
              className="relative w-full h-full bg-[#09090B] text-[#FFFFFF] flex flex-col justify-between p-4 select-none"
            >
              <div className="flex items-center justify-between pt-1">
                <span className="text-[12px] font-semibold text-[#FFFFFF]/80">写真</span>
                <button
                  type="button"
                  onClick={() => setViewer(null)}
                  aria-label="閉じる"
                  className="w-8 h-8 rounded-full bg-[#FFFFFF]/15 text-[#FFFFFF] flex items-center justify-center smooth-tap"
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
          subtitle="グループチャット・フィード・メッセージ"
          onMarkAllRead={() => {
            setReadKomaNotifIds((prev) => Array.from(new Set([...prev, ...komaNotifItems.map((i) => i.id)])));
            markRequestsSeen(incomingRequests.map((r) => r.id));
            props.threads
              .filter((t) => t.unread && !blockedSet.has(t.profileId))
              .forEach((t) => props.onMarkThreadRead(t.id));
          }}
          onSelectItem={(item) => {
            setReadKomaNotifIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
            setKomaNotifOpen(false);
            if (item.komaAction === 'requests') {
              markRequestsSeen(incomingRequests.map((r) => r.id));
              setInboxTab('requests');
              setInboxOpen(true);
              return;
            }
            if (item.komaAction === 'messages') {
              if (item.komaProfileId && isMessagingApproved) {
                const matchedThread = props.threads.find((t) => t.profileId === item.komaProfileId);
                if (matchedThread) {
                  props.onMarkThreadRead(matchedThread.id);
                  setInboxOpen(true);
                  setActiveKthId(matchedThread.id);
                  return;
                }
                const kthId = props.onStartChat(item.komaProfileId);
                setInboxOpen(true);
                setActiveKthId(kthId);
                return;
              }
              setInboxOpen(true);
            }
          }}
          onClose={() => setKomaNotifOpen(false)}
        />
      )}

      {quickActionOpen && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-end justify-center p-0">
            <div
              onClick={() => setQuickActionOpen(false)}
              className="absolute inset-0 bg-[#111111]/35 anim-fade"
            />
            <div className={`relative w-full max-w-full bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] rounded-t-[var(--kn-radius-sheet)] shadow-[var(--kn-shadow-sheet)] p-4 safe-sheet-pb space-y-3 anim-up overflow-y-auto transition-[height,max-height] duration-200 ${quickActionExpanded ? 'h-[90dvh]' : 'max-h-[85dvh]'}`}>
              <button
                type="button"
                aria-label={quickActionExpanded ? '下にスワイプして閉じる' : '上にスワイプして開く'}
                onTouchStart={(event) => {
                  quickActionTouchStartY.current = event.touches[0]?.clientY ?? null;
                }}
                onTouchEnd={(event) => {
                  const startY = quickActionTouchStartY.current;
                  quickActionTouchStartY.current = null;
                  const endY = event.changedTouches[0]?.clientY;
                  if (startY === null || endY === undefined) return;
                  const deltaY = endY - startY;
                  if (Math.abs(deltaY) < 45) return;
                  quickActionDidSwipe.current = true;
                  if (deltaY <= -45) setQuickActionExpanded(true);
                  if (deltaY >= 55) {
                    if (quickActionExpanded) setQuickActionExpanded(false);
                    else setQuickActionOpen(false);
                  }
                }}
                onClick={() => {
                  if (quickActionDidSwipe.current) {
                    quickActionDidSwipe.current = false;
                    return;
                  }
                  setQuickActionExpanded((expanded) => !expanded);
                }}
                className="w-full h-5 -mt-1 flex items-center justify-center touch-pan-x cursor-grab"
              >
                <span className="w-10 h-1 bg-[var(--kn-border-strong)] rounded-full" />
              </button>
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--kn-border-subtle)]">
                <div className="min-w-0">
                  <h3 className="kn-title">コマ友 クイックアクション</h3>
                  <p className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5">下のコマ友アイコン再タップでいつでも開けます</p>
                </div>
                <button
                  type="button"
                  onClick={() => setQuickActionOpen(false)}
                  aria-label="閉じる"
                  className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setQuickActionOpen(false);
                    setKomaMainView('feed');
                    setOpenComposerSeq((s) => s + 1);
                  }}
                  className="w-full px-3.5 py-3 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-left flex items-center justify-between transition-colors smooth-tap"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-[var(--kn-radius-sm)] bg-white/15 flex items-center justify-center shrink-0">
                      <AppIcon name="camera" className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold truncate">キャンパスフィードに新規投稿</div>
                      <div className="text-[11px] opacity-80 truncate">写真・日常・空きコマ募集をシェア</div>
                    </div>
                  </div>
                  <AppIcon name="chevronRight" className="w-4 h-4 opacity-80 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuickActionOpen(false);
                    setKomaMainView('groups');
                    setOpenCreateGroupSeq((s) => s + 1);
                  }}
                  className="kn-card-subtle w-full px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between transition-colors smooth-tap"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] flex items-center justify-center shrink-0">
                      <AppIcon name="users" className="w-4 h-4 text-[var(--kn-text-primary)]" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">募集・グループチャットを作成</div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)] truncate">勉強・就活・趣味のグループを立ち上げる</div>
                    </div>
                  </div>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuickActionOpen(false);
                    setInboxTab('threads');
                    setInboxOpen(true);
                  }}
                  className="kn-card-subtle w-full px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-left flex items-center justify-between transition-colors smooth-tap"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] flex items-center justify-center shrink-0">
                      <AppIcon name="mail" className="w-4 h-4 text-[var(--kn-text-primary)]" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">メッセージ・トーク一覧</div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)] truncate">やり取り中のキャンパス仲間と話す</div>
                    </div>
                  </div>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setQuickActionOpen(false);
                      setOpenMyIgProfileSeq((s) => s + 1);
                    }}
                    className="kn-card-subtle px-3 py-2.5 hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[12px] font-bold flex items-center justify-center gap-1.5 transition-colors smooth-tap"
                  >
                    <AppIcon name="user" className="w-4 h-4" />
                    <span>マイプロフィール</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickActionOpen(false);
                      setKomaNotifOpen(true);
                    }}
                    className="kn-card-subtle px-3 py-2.5 hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[12px] font-bold flex items-center justify-center gap-1.5 transition-colors smooth-tap"
                  >
                    <AppIcon name="bell" className="w-4 h-4" />
                    <span>通知ボックス</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setQuickActionOpen(false);
                    setKomaTourStepIdx(0);
                    setKomaTourCompletedIds([]);
                    setKomaMainView('groups');
                    setKomaTourActive(true);
                  }}
                  className="kn-card-subtle w-full px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[12px] font-bold flex items-center justify-between transition-colors smooth-tap"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <AppIcon name="sparkles" className="w-4 h-4" />
                    <span>コマ友 機能ガイド</span>
                  </span>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)]" />
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {komaTourActive && (
        <TutorialLiveCoachHud
          steps={KOMA_POST_ONBOARDING_STEPS}
          stepIdx={komaTourStepIdx}
          completedIds={komaTourCompletedIds}
          doodleIdx={props.doodleIdx ?? 0}
          customPhotoUrl={props.customPhotoUrl ?? null}
          finishButtonLabel="コマ友を始める ✓"
          onPrev={() => {
            setKomaTourCloseModalsSeq((s) => s + 1);
            const prevIdx = Math.max(0, komaTourStepIdx - 1);
            const targetId = KOMA_POST_ONBOARDING_STEPS[prevIdx]?.targetId;
            if (targetId === 'tutorial-koma-tab-groups' || targetId === 'tutorial-koma-create-group') {
              setKomaMainView('groups');
            }
            setKomaTourStepIdx(prevIdx);
          }}
          onMarkStepCompleted={(id) =>
            setKomaTourCompletedIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
          }
          onCompleteStepAndNext={() => {
            setKomaTourCloseModalsSeq((s) => s + 1);
            const next = komaTourStepIdx + 1;
            if (next >= KOMA_POST_ONBOARDING_STEPS.length) {
              closeAllOverlays();
              setQuickActionOpen(false);
              setViralShareInput(null);
              setPendingConfirm(null);
              setKomaTourActive(false);
              setKomaMainView('groups');
              props.onToast?.('コマ友チュートリアルを完了しました！');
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
            setViralShareInput(null);
            setPendingConfirm(null);
            setKomaTourCloseModalsSeq((s) => s + 1);
            setKomaTourActive(false);
            props.onToast?.('コマ友ガイドを終了しました');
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
    </div>
  );
}

export const KomaTomoChapter = memoWithStableCallbacks(KomaTomoChapterInner);
