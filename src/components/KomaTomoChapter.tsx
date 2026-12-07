'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { getFacultiesForUniversity } from '@/data/universityFaculties';
import { getDefaultHomeLocationForUniversity } from '@/data/universities';
import { applyPrivacyCaptureProtection, triggerLightHaptic } from '@/lib/native';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { dispatchSocialPushEvent } from '@/lib/liveLocationAndPush';
import { fetchKomaRequestStatuses, upsertKomaRequestStatus } from '@/lib/liveSocialService';
import { isMasterUniversityEmail } from '@/lib/komanaviService';
import { NotificationInboxModal } from '@/components/NotificationInboxModal';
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
import { CampusGroupsAndOpenChat } from '@/components/koma/CampusGroupsAndOpenChat';
import { CampusInstagramFeed } from '@/components/koma/CampusInstagramFeed';
import { ViralShareModal } from '@/components/ViralShareModal';
import type { ViralCardInput } from '@/lib/viralCardRenderer';
import { formatLastConversationLabel, type CampusGroupRoom } from '@/lib/campusGroups';
import { KomaFeedCard } from '@/components/koma/KomaFeedCard';
import { KomaFilterDrawer } from '@/components/koma/KomaFilterDrawer';
import { KomaInboxModal, type KomaIncomingTalkRequest } from '@/components/koma/KomaInboxModal';
import {
  DEFAULT_CAMPUS_FOCUS_AREAS,
  FOCUS_AREA_DELIMITER,
  KomaOnboardingWizard,
  UNIVERSITY_LIFE_STYLES,
  parseFocusAreaList,
  type KomaWizardStepNum,
} from '@/components/koma/KomaOnboardingWizard';
import { KomaProfileDetailModal } from '@/components/koma/KomaProfileDetailModal';
import { KomaAsiatoModal, KomaReceivedLikesModal } from '@/components/koma/KomaSecondaryModals';
import {
  FootprintSvg,
  StarConnectSvg,
  KOMA_AGE_OPTIONS,
  KOMA_QA_LEGACY_KEY,
  formatKomaProfileMetaLine,
  getScopedKomaQaStorageKey,
  parseFootprintMinutes,
  parseHeightCm,
} from '@/components/koma/komaShared';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { AppIcon } from '@/components/AppIcon';
import { AppHeader } from '@/components/ui/AppHeader';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { RichChatThreadView, type UnifiedChatMessage } from '@/components/RichChatThreadView';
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
import { generateKomaAiBio, pickPrebuiltKomaBio, type KomaBioTone } from '@/lib/komaBioGenerator';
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
  asiatoNotifEnabled?: boolean;
  onToggleAsiatoNotif?: () => void;
  doodleIdx?: number;
  customPhotoUrl?: string | null;
  quickActionSignal?: number;
  externalOpenGroupId?: string | null;
  onClearExternalOpenGroupId?: () => void;
  showDelayedTip?: boolean;
  onDismissTip?: () => void;
  onToggleLike: (profileId: string, likeMessage?: string, isFreePick?: boolean) => void;
  onStartChat: (
    profileId: string,
    peerFallback?: { name: string; sub?: string; doodleIdx?: number; initialMessage?: string }
  ) => string;
  onSendText: (kthId: string, text: string, extra?: Partial<KomaMessage>) => void;
  onSendOneTimePhoto: (kthId: string, mediaUrl?: string) => void;
  onMarkOneTimeOpened: (kthId: string, msgId: string) => void;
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
}

type KomaTabMode = 'all' | 'konomi' | 'free';
type KomaSortMode = 'recommended' | 'active' | 'shared_konomi' | 'newest';

const OFFICIAL_CARD_SET = new Set<string>(KONOMI_CARD_CATALOG);

export function KomaTomoChapter(props: KomaTomoChapterProps) {
  const iapEnabled = isIapEnabled();
  const dailyLimit = props.dailyLikeLimit ?? getActiveDailyFreeLikeLimit();
  const freeLeft = Math.max(0, dailyLimit - props.dailyLikesUsed);
  const bonusLikes = iapEnabled ? Math.max(0, props.purchasedLikes ?? 0) : 0;
  const likesLeft = freeLeft + bonusLikes;

  const [resetCountdown, setResetCountdown] = useState<string>(() => getJstResetCountdownLabel());
  useEffect(() => {
    const t = setInterval(() => setResetCountdown(getJstResetCountdownLabel()), 60000);
    return () => clearInterval(t);
  }, []);

  const [tabMode] = useState<KomaTabMode>('all');
  const [sortMode, setSortMode] = useState<KomaSortMode>('recommended');
  const [pinnedKthIds, setPinnedKthIds] = useState<string[]>([]);
  const [mutedKthIds, setMutedKthIds] = useState<string[]>([]);
  const [deletedKthIds, setDeletedKthIds] = useState<string[]>([]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem('komanavi_koma_thread_prefs_v1');
      if (!raw) return;
      const parsed = JSON.parse(raw) as { pinned?: string[]; muted?: string[]; deleted?: string[] };
      if (Array.isArray(parsed.pinned)) setPinnedKthIds(parsed.pinned);
      if (Array.isArray(parsed.muted)) setMutedKthIds(parsed.muted);
      if (Array.isArray(parsed.deleted)) setDeletedKthIds(parsed.deleted);
    } catch {
      // ignore
    }
  }, []);

  const persistKomaThreadPrefs = (next: { pinned?: string[]; muted?: string[]; deleted?: string[] }) => {
    const p = next.pinned ?? pinnedKthIds;
    const m = next.muted ?? mutedKthIds;
    const d = next.deleted ?? deletedKthIds;
    setPinnedKthIds(p);
    setMutedKthIds(m);
    setDeletedKthIds(d);
    if (typeof window !== 'undefined') {
      try {
        const nextPrefs = { pinned: p, muted: m, deleted: d };
        window.localStorage.setItem(
          'komanavi_koma_thread_prefs_v1',
          JSON.stringify(nextPrefs)
        );
        window.dispatchEvent(new CustomEvent('komanavi-koma-prefs-changed', { detail: nextPrefs }));
      } catch {
        // ignore
      }
    }
  };
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [likeShopOpen, setLikeShopOpen] = useState(false);
  const [asiatoOpen, setAsiatoOpen] = useState(false);
  const [stealthAsiato, setStealthAsiato] = useState(false);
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
  const [quickActionOpen, setQuickActionOpen] = useState(false);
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

  useOverlayLock(quickActionOpen, () => setQuickActionOpen(false));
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

  const hasInitialGatePhotos = props.myPhotos.length >= 1;
  const defaultHomeLocation = useMemo(
    () => getDefaultHomeLocationForUniversity(props.uni),
    [props.uni]
  );
  const birthplaceCustomizedRef = React.useRef(false);
  const [draftSpecs, setDraftSpecs] = useState<KomaSpecs>(() =>
    hasInitialGatePhotos
      ? {
          ...props.mySpecs,
          age: props.mySpecs.age || '20歳',
          birthplace: props.mySpecs.birthplace || defaultHomeLocation.prefecture,
        }
      : {
          age: '',
          height: '',
          birthplace: defaultHomeLocation.prefecture,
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
    if (typeof window === 'undefined') return defaults;
    try {
      const raw = window.localStorage.getItem(qaStorageKey) ?? window.localStorage.getItem(KOMA_QA_LEGACY_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw) as { q: string; a: string }[];
      return KOMA_QA_PROMPTS.map((q, idx) => ({ q, a: parsed[idx]?.a ?? '' }));
    } catch {
      return defaults;
    }
  });
  const [wizardStep, setWizardStep] = useState<KomaWizardStepNum>(1);
  const [wizardError, setWizardError] = useState<string | null>(null);
  const [prefRegion, setPrefRegion] = useState<string>(() => defaultHomeLocation.region);
  useEffect(() => {
    if (hasInitialGatePhotos || birthplaceCustomizedRef.current) return;
    setPrefRegion(defaultHomeLocation.region);
    setDraftSpecs((prev) =>
      prev.birthplace === defaultHomeLocation.prefecture
        ? prev
        : { ...prev, birthplace: defaultHomeLocation.prefecture }
    );
  }, [defaultHomeLocation, hasInitialGatePhotos]);
  const [bioTone, setBioTone] = useState<KomaBioTone>('friendly');
  const [bioGenerating, setBioGenerating] = useState(false);
  const bioAutoGeneratedRef = React.useRef(false);
  const bioVariantIdxRef = React.useRef(0);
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
  const [respondedRequestIds, setRespondedRequestIds] = useState<Record<string, 'accepted' | 'declined'>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = window.localStorage.getItem(`komanavi_koma_req_status_${props.userId ?? 'anon'}`);
      return raw ? (JSON.parse(raw) as Record<string, 'accepted' | 'declined'>) : {};
    } catch {
      return {};
    }
  });
  const readNotifStorageKey = `komanavi_koma_notif_read_v1_${props.userId ?? 'anon'}`;
  const seenRequestStorageKey = `komanavi_koma_req_seen_v1_${props.userId ?? 'anon'}`;
  const loadStoredIds = (key: string): string[] => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(key);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  };
  const [readKomaNotifIds, setReadKomaNotifIdsRaw] = useState<string[]>(() => loadStoredIds(readNotifStorageKey));
  const [seenRequestIds, setSeenRequestIdsRaw] = useState<string[]>(() => loadStoredIds(seenRequestStorageKey));
  const persistIds = (key: string, ids: string[]) => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(key, JSON.stringify(ids.slice(-200)));
    } catch {
      // ignore storage quota errors
    }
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
  const [viewer, setViewer] = useState<{ kthId: string; scene: KomaPhotoItem['scene']; secLeft: number } | null>(null);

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
  useOverlayLock(asiatoOpen, () => setAsiatoOpen(false));
  useOverlayLock(receivedLikesOpen, () => setReceivedLikesOpen(false));
  useOverlayLock(Boolean(msgLikeTarget), () => setMsgLikeTarget(null));
  useOverlayLock(likeShopOpen, () => setLikeShopOpen(false));
  useOverlayLock(Boolean(matchCelebrateProf), () => setMatchCelebrateProf(null));
  useOverlayLock(Boolean(viewer), () => setViewer(null));
  const [viewerPaused, setViewerPaused] = useState(false);

  useEffect(() => {
    applyPrivacyCaptureProtection(Boolean(viewer));
    if (!viewer || viewerPaused) return;
    if (viewer.secLeft <= 0) {
      setViewer(null);
      return;
    }
    const timer = setTimeout(() => {
      setViewer((prev) => (prev ? { ...prev, secLeft: prev.secLeft - 1 } : null));
    }, 1000);
    return () => {
      clearTimeout(timer);
      applyPrivacyCaptureProtection(false);
    };
  }, [viewer, viewerPaused]);

  const gradeLabels = getGradeLabelsForUni(props.uni);
  const myYearNum = Number(props.myYear.match(/^(\d)/)?.[1] ?? '3');
  const blockedSet = useMemo(() => new Set(props.blockedUserIds ?? []), [props.blockedUserIds]);
  const skippedSet = useMemo(() => new Set(skippedIds), [skippedIds]);
  const unreadCount = props.threads.filter(
    (t) => t.unread && !blockedSet.has(t.profileId) && !mutedKthIds.includes(t.id) && !deletedKthIds.includes(t.id)
  ).length;

  const incomingRequests = useMemo<KomaIncomingTalkRequest[]>(
    () =>
      derivePendingKomaRequests({
        profiles: props.profiles,
        threads: props.threads,
        deletedThreadIds: deletedKthIds,
        blockedIds: props.blockedUserIds,
        respondedRequestIds,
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
          try {
            window.localStorage.setItem(`komanavi_koma_req_status_${uid}`, JSON.stringify(next));
            window.dispatchEvent(new CustomEvent('komanavi-koma-prefs-changed'));
          } catch {
            // ignore
          }
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [props.userId]);

  const markRequestStatus = (profileId: string, decision: 'accepted' | 'declined') => {
    if (props.userId && /^[0-9a-f-]{36}$/i.test(props.userId)) {
      void upsertKomaRequestStatus(props.userId, profileId, decision);
    }
    setRespondedRequestIds((prev) => {
      const next = { ...prev, [profileId]: decision };
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(`komanavi_koma_req_status_${props.userId ?? 'anon'}`, JSON.stringify(next));
          window.dispatchEvent(new CustomEvent('komanavi-koma-prefs-changed'));
        } catch {
          // ignore
        }
      }
      return next;
    });
  };

  const handleAcceptIncomingRequest = (req: KomaIncomingTalkRequest) => {
    markRequestStatus(req.profile.id, 'accepted');
    const kthId = props.onStartChat(req.profile.id, {
      name: req.profile.name,
      sub: `${props.uni} ${req.profile.faculty}`,
      doodleIdx: 0,
      initialMessage: `【${req.purposeTag}】${req.message}`,
    });
    props.onMarkThreadRead(kthId);
    setInboxTab('threads');
    setActiveKthId(kthId);
    if (props.userId && /^[0-9a-f-]{36}$/i.test(req.profile.id)) {
      void dispatchSocialPushEvent({
        eventType: 'koma_match',
        targetUserId: req.profile.id,
        threadId: /^[0-9a-f-]{36}$/i.test(kthId) ? kthId : undefined,
      });
    }
    void hapticSuccess();
    props.onToast?.(`${req.profile.name}さんのリクエストを承認しトークを開始しました`);
  };

  const handleDeclineIncomingRequest = (req: KomaIncomingTalkRequest) => {
    markRequestStatus(req.profile.id, 'declined');
    void hapticLight();
    props.onToast?.('メッセージリクエストを辞退しました');
  };

  const handleBlockFromRequest = (req: KomaIncomingTalkRequest) => {
    markRequestStatus(req.profile.id, 'declined');
    props.onBlockProfile?.(req.profile.id, req.profile.name);
  };

  // Match strictly on Official Konomi Cards
  const { myKonomiCards, myCourseNames, asiatoNotifEnabled, onToast } = props;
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
    if (!stealthAsiato && isSupabaseConfigured && supabase && props.userId) {
      void supabase.rpc('record_koma_footprint_v10', { p_target_user_id: prof.id }).then(({ data }) => {
        const res = data as { ok?: boolean; stealth?: boolean; skipped?: boolean } | null;
        if (res?.ok && !res.stealth && !res.skipped && /^[0-9a-f-]{36}$/i.test(prof.id)) {
          void dispatchSocialPushEvent({ eventType: 'asiato', targetUserId: prof.id });
        }
      });
    }
  };

  const uploadedKomaPhotos = useMemo(
    () => props.myPhotos.filter((p) => Boolean(p.customUrl)),
    [props.myPhotos]
  );
  const hasRequiredKomaPhotos = props.myPhotos.length >= 1;
  const komaTourSeenKey = `komanavi_koma_tour_seen_v1_${props.userId || 'local'}`;

  const requestFirstKomaTour = () => {
    if (komaTourStartedRef.current) return;
    try {
      if (window.localStorage.getItem(komaTourSeenKey)) return;
    } catch (error) {
      console.warn('Unable to read the Koma friend tutorial preference', error instanceof Error ? error.name : 'StorageError');
    }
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
      try {
        window.localStorage.setItem(komaTourSeenKey, '1');
      } catch (error) {
        console.warn('Unable to save the Koma friend tutorial preference', error instanceof Error ? error.name : 'StorageError');
      }
    });
    return () => cancelAnimationFrame(id);
  }, [hasRequiredKomaPhotos, komaTourPending, komaTourSeenKey]);
  const footprintProfiles = useMemo(
    () =>
      props.profiles
        .filter((p) => Boolean(p.footprintAt) && !blockedSet.has(p.id))
        .sort((a, b) => parseFootprintMinutes(a.footprintAt) - parseFootprintMinutes(b.footprintAt)),
    [props.profiles, blockedSet]
  );

  // Notify when new footprints arrive and user explicitly turned ON asiato notifications (default OFF)
  const prevFootprintCountRef = React.useRef<number>(footprintProfiles.length);
  useEffect(() => {
    if (asiatoNotifEnabled && footprintProfiles.length > prevFootprintCountRef.current) {
      onToast?.('新しいプロフィール閲覧履歴がつきました');
    }
    prevFootprintCountRef.current = footprintProfiles.length;
  }, [footprintProfiles.length, asiatoNotifEnabled, onToast]);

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
      if (sortMode === 'active') return parseFootprintMinutes(profile.footprintAt);
      if (sortMode === 'shared_konomi') return -getSharedOfficialCards(profile).length;
      if (sortMode === 'newest') return profile.createdOrder ?? 99;
      return parseFootprintMinutes(profile.footprintAt) / 60 -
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

  const isMasterUser = isMasterUniversityEmail(props.userEmail ?? '');
  // .ac.jp student email verification is base trust; optional student ID adds host badge
  const isMessagingApproved = true;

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
    items.push({
      id: 'knotif_openchat_welcome',
      kind: 'system',
      title: '募集・グループチャット＆フィード公開中',
      body: '空きコマが合うグループチャットやキャンパスフィードの投稿をチェックしてみましょう。',
      time: '今日',
      read: readKomaNotifIds.includes('knotif_openchat_welcome'),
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
    const dataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = (ev) => resolve(typeof ev.target?.result === 'string' ? ev.target.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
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
      const dataUrl = await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = (ev) => resolve(typeof ev.target?.result === 'string' ? ev.target.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      });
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

  const handleRunAiBio = async (toneOverride?: KomaBioTone, forceRealAi = false) => {
    const useTone = toneOverride ?? bioTone;
    if (toneOverride) setBioTone(toneOverride);
    setWizardError(null);

    if (!forceRealAi) {
      bioVariantIdxRef.current = (bioVariantIdxRef.current + 1) % 40;
      const prebuilt = pickPrebuiltKomaBio(
        {
          uni: props.uni,
          faculty: props.myFaculty,
          year: props.myYear,
          purposeBadge: (draftPurpose || '友だち探し') as KomaPurposeBadge,
          specs: draftSpecs,
          konomiCards: draftKonomi,
          qa: draftQa,
          freeSlotLabels: props.myFreeSlotLabels,
          tone: useTone,
        },
        bioVariantIdxRef.current
      );
      setDraftSpecs((prev) => ({ ...prev, bio: prebuilt }));
      return;
    }

    setBioGenerating(true);
    try {
      const res = await generateKomaAiBio({
        uni: props.uni,
        faculty: props.myFaculty,
        year: props.myYear,
        purposeBadge: (draftPurpose || '友だち探し') as KomaPurposeBadge,
        specs: draftSpecs,
        konomiCards: draftKonomi,
        qa: draftQa,
        freeSlotLabels: props.myFreeSlotLabels,
        tone: useTone,
        byokProvider: props.byokAiProvider,
        byokApiKey: props.byokApiKey,
      });
      setDraftSpecs((prev) => ({ ...prev, bio: res.bio }));
    } finally {
      setBioGenerating(false);
    }
  };

  useEffect(() => {
    if (wizardStep === 6 && !bioAutoGeneratedRef.current && draftSpecs.bio.trim().length < 20) {
      bioAutoGeneratedRef.current = true;
      void handleRunAiBio(bioTone, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wizardStep]);

  const saveQaToSupabase = async (qaItems: { q: string; a: string }[]) => {
    if (!isSupabaseConfigured || !supabase || !props.userId) return;
    try {
      await supabase.rpc('save_koma_profile_extras_v10', {
        p_qa: qaItems.slice(0, 5),
        p_stealth_asiato: stealthAsiato,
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

    if (isAvatarMode) {
      if (uploaded[0].caption.length < 2) {
        setWizardStep(1);
        setWizardError('一言ステータス（2〜20文字）を入力してください');
        return;
      }
    } else {
      if (uploaded.length < 2) {
        setWizardStep(1);
        setWizardError('写真を2枚以上登録するか、アバターから1つ選択してください');
        return;
      }
      const missingCapIdx = uploaded.findIndex((p) => p.caption.length < 2);
      if (missingCapIdx !== -1) {
        setWizardStep(1);
        setWizardError(`写真${missingCapIdx + 1}枚目の「一言（2〜20文字）」を入力してください`);
        return;
      }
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
    const bioClean = draftSpecs.bio.trim();
    if (bioClean.length < 30 || /(.)\1{4,}/.test(bioClean) || new Set(bioClean.replace(/\s+/g, '').split('')).size < 8) {
      setWizardStep(6);
      setWizardError(`自己紹介文は自然な内容で30文字以上入力してください（現在 ${bioClean.length}文字）`);
      return;
    }

    const cleanQa = draftQa.slice(0, 5);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(qaStorageKey, JSON.stringify(cleanQa));
      } catch {
        // ignore
      }
    }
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
    if (draftSpecs.bio.trim().length < 20) {
      props.onToast?.(`自己紹介文は最低20文字以上入力してください · 現在 ${draftSpecs.bio.trim().length}文字`);
      return;
    }
    const cleanQa = draftQa.slice(0, 5);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(qaStorageKey, JSON.stringify(cleanQa));
      } catch {
        // ignore
      }
    }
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
    requestFirstKomaTour();
    closeMyEdit();
  };

  const attemptLike = (prof: KomaProfile, likeMsg?: string, isFreePick = false) => {
    const cleanMsg = likeMsg?.trim();
    if (prof.liked && !cleanMsg) {
      props.onToast?.('送信済みのつながりリクエストは取り消せません');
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
        ? `本日の残りリクエストを${SUPER_IINE_COST}回分消費してメッセージ付きリクエストを送信します。`
        : '本日の残りリクエストを1回分消費して送信します。送信後の取り消しはできません。',
      confirmLabel: cleanMsg ? 'メッセージ付き申請を送る' : 'つながり申請を送る',
      onConfirm: () => {
        setPendingConfirm(null);
        if (attemptLike(prof, likeMsg, isFreePick)) {
          onSent?.();
        }
      },
    });
  };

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
        bioTone={bioTone}
        bioGenerating={bioGenerating}
        idBirthDate={idBirthDate}
        setIdBirthDate={setIdBirthDate}
        idDocPreview={idDocPreview}
        aiVerifyStatus={aiVerifyStatus}
        aiVerifyReason={aiVerifyReason}
        aiVerifyDocType={aiVerifyDocType}
        sufficiencyNote={sufficiencyNote}
        onGatePhotoUpload={handleGatePhotoUpload}
        onCreatePrivateCard={handleCreatePrivateCard}
        onRunAiBio={handleRunAiBio}
        onRunIdVerification={handleRunIdVerification}
        onCompletePhotoGate={handleCompletePhotoGate}
      />
    );
  }

  return (
    <div className="h-full w-full max-w-full flex flex-col overflow-hidden bg-[#FFFFFF]">
      <div className="relative shrink-0 z-30 bg-[#FFFFFF]">
        <AppHeader
          title="コマ友"
          className="border-b-0"
          right={
            <>
              <button
                type="button"
                onClick={() => setKomaNotifOpen(true)}
                aria-label="コマ友 通知ボックス"
                className="relative w-8 h-8 rounded-full hover:bg-surface-subtle flex items-center justify-center shrink-0 transition-colors smooth-tap text-ink-primary"
              >
                <AppIcon name="bell" className="w-4 h-4" />
                {komaUnreadNotifCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-[7px] h-[7px] rounded-full bg-[#EF4444] ring-[1.5px] ring-[#FFFFFF]" />
                )}
              </button>
              <button
                data-tutorial-target="tutorial-koma-profile-btn"
                onClick={() => {
                  setKomaMainView('feed');
                  setOpenMyIgProfileSeq((s) => s + 1);
                }}
                className="px-2.5 py-1.5 rounded-full text-[11px] font-semibold bg-surface-subtle hover:bg-surface-muted text-ink-primary whitespace-nowrap shrink-0 transition-colors smooth-tap"
              >
                プロフィール
              </button>
              <button
                type="button"
                onClick={() => {
                  setInboxTab(incomingRequests.length > 0 && unreadCount === 0 ? 'requests' : 'threads');
                  setInboxOpen(true);
                }}
                className="relative px-2.5 py-1.5 rounded-full bg-surface-card border border-line-subtle hover:border-line-strong text-ink-primary text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors smooth-tap"
              >
                {!isMessagingApproved && <AppIcon name="lock" className="w-3 h-3 text-ink-secondary" />}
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
            className="w-full px-4 py-1.5 bg-[#FEFCE8] border-t border-b border-[#FEF08A] text-left flex items-center justify-between gap-2 text-[11px] text-[#854D0E] smooth-tap komanavi-pastel-yellow"
          >
            <span className="font-semibold truncate inline-flex items-center gap-1.5">
              <AppIcon name="lock" className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">本人確認の確認中（完了後にメッセージが有効になります）</span>
            </span>
            <span className="font-bold inline-flex items-center gap-0.5 shrink-0">
              <span>確認</span>
              <AppIcon name="chevronRight" className="w-3.5 h-3.5" />
            </span>
          </button>
        )}

        {/* Editorial Underline 2-Track Main Switch: 3+ Campus Groups & Group Chat / Campus Feed */}
        <div className="grid grid-cols-2 border-b border-[#EFEFEF] bg-[#FFFFFF]">
          <button
            type="button"
            data-tutorial-target="tutorial-koma-tab-groups"
            onClick={() => switchKomaMainView('groups')}
            className={`relative py-2.5 text-[12px] transition-colors smooth-tap ${
              komaMainView === 'groups'
                ? 'font-bold text-[#111111]'
                : 'font-medium text-[#71717A] hover:text-[#111111]'
            }`}
          >
            募集・グループチャット
            {komaMainView === 'groups' && (
              <span className="absolute bottom-0 inset-x-7 h-[2px] rounded-full bg-[#111111]" />
            )}
          </button>
          <button
            type="button"
            data-tutorial-target="tutorial-koma-tab-feed"
            onClick={() => switchKomaMainView('feed')}
            className={`relative py-2.5 text-[12px] transition-colors smooth-tap ${
              komaMainView === 'feed'
                ? 'font-bold text-[#111111]'
                : 'font-medium text-[#71717A] hover:text-[#11117A]'
            }`}
          >
            キャンパスフィード
            {komaMainView === 'feed' && (
              <span className="absolute bottom-0 inset-x-7 h-[2px] rounded-full bg-[#111111]" />
            )}
          </button>
        </div>
      </div>

      <div
        ref={komaScrollRef}
        data-campus-feed-scroll
        data-no-chapter-swipe={komaMainView === 'feed' ? 'strict' : undefined}
        {...komaPull.handlers}
        onClickCapture={(e) => {
          if (didInnerDragRef.current) {
            e.preventDefault();
            e.stopPropagation();
            didInnerDragRef.current = false;
          }
        }}
        onTouchStart={(e) => {
          komaPull.handlers.onTouchStart(e);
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
          komaPull.handlers.onTouchMove(e);
          const st = komaInnerSwipeRef.current;
          if (st.source !== 'touch' || st.mode === 'idle' || st.mode === 'vertical' || e.touches.length !== 1) return;
          const dx = e.touches[0].clientX - st.sx;
          const dy = e.touches[0].clientY - st.sy;
          st.dx = dx;
          st.dy = dy;
          if (st.mode === 'pending') {
            if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
            const wantsSubtab =
              Math.abs(dx) > Math.abs(dy) * 1.25 &&
              ((komaMainView === 'groups' && dx < 0) || (komaMainView === 'feed' && dx > 0));
            if (wantsSubtab) {
              st.mode = 'horizontal';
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
            const el = komaSubtabPanelRef.current;
            if (el) {
              const damped = (komaMainView === 'groups' ? Math.min(0, dx) : Math.max(0, dx)) * 0.82;
              el.style.willChange = 'transform, opacity';
              el.style.transition = 'none';
              el.style.transform = `translate3d(${damped}px, 0, 0)`;
              el.style.opacity = String(Math.max(0.76, 1 - Math.abs(damped) / 520));
            }
          }
        }}
        onTouchEnd={(e) => {
          komaPull.handlers.onTouchEnd();
          const st = komaInnerSwipeRef.current;
          if (st.source !== 'touch') return;
          const wasHorizontal = st.mode === 'horizontal';
          st.mode = 'idle';
          st.source = null;
          if (!wasHorizontal) return;
          e.stopPropagation();
          didInnerDragRef.current = false;
          const velocity = Math.abs(st.dx) / Math.max(1, Date.now() - st.t0);
          const fastFlick = Math.abs(st.dx) >= 24 && velocity >= 0.32;
          if (komaMainView === 'groups' && (st.dx <= -44 || (st.dx < 0 && fastFlick)) && Math.abs(st.dx) > Math.abs(st.dy) * 1.25) {
            switchKomaMainView('feed');
            void hapticLight();
          } else if (komaMainView === 'feed' && (st.dx >= 44 || (st.dx > 0 && fastFlick)) && Math.abs(st.dx) > Math.abs(st.dy) * 1.25) {
            switchKomaMainView('groups');
            void hapticLight();
          } else if (komaSubtabPanelRef.current) {
            const el = komaSubtabPanelRef.current;
            el.style.transition = 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease';
            el.style.transform = 'translate3d(0, 0, 0)';
            el.style.opacity = '1';
          }
        }}
        onTouchCancel={(e) => {
          komaPull.handlers.onTouchCancel();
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
          komaPull.handlers.onPointerDown?.(e);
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
          komaPull.handlers.onPointerMove?.(e);
          const st = komaInnerSwipeRef.current;
          if (st.source !== 'pointer' || st.pointerId !== e.pointerId || st.mode === 'idle' || st.mode === 'vertical') {
            return;
          }
          const dx = e.clientX - st.sx;
          const dy = e.clientY - st.sy;
          st.dx = dx;
          st.dy = dy;
          if (st.mode === 'pending') {
            if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
            const wantsSubtab =
              Math.abs(dx) > Math.abs(dy) * 1.25 &&
              ((komaMainView === 'groups' && dx < 0) || (komaMainView === 'feed' && dx > 0));
            if (wantsSubtab) {
              st.mode = 'horizontal';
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
            const el = komaSubtabPanelRef.current;
            if (el) {
              const damped = (komaMainView === 'groups' ? Math.min(0, dx) : Math.max(0, dx)) * 0.82;
              el.style.willChange = 'transform, opacity';
              el.style.transition = 'none';
              el.style.transform = `translate3d(${damped}px, 0, 0)`;
              el.style.opacity = String(Math.max(0.76, 1 - Math.abs(damped) / 520));
            }
          }
        }}
        onPointerUp={(e) => {
          komaPull.handlers.onPointerUp?.();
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
          const fastFlick = Math.abs(st.dx) >= 24 && velocity >= 0.32;
          if (komaMainView === 'groups' && (st.dx <= -44 || (st.dx < 0 && fastFlick)) && Math.abs(st.dx) > Math.abs(st.dy) * 1.25) {
            switchKomaMainView('feed');
            void hapticLight();
          } else if (komaMainView === 'feed' && (st.dx >= 44 || (st.dx > 0 && fastFlick)) && Math.abs(st.dx) > Math.abs(st.dy) * 1.25) {
            switchKomaMainView('groups');
            void hapticLight();
          } else if (komaSubtabPanelRef.current) {
            const el = komaSubtabPanelRef.current;
            el.style.transition = 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease';
            el.style.transform = 'translate3d(0, 0, 0)';
            el.style.opacity = '1';
          }
        }}
        onPointerCancel={(e) => {
          komaPull.handlers.onPointerCancel?.();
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
        className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar pb-16 overscroll-y-contain"
      >
        <PullToRefreshIndicator
          pullPx={komaPull.pullPx}
          refreshing={komaPull.refreshing}
          armed={komaPull.armed}
        />
        <div style={komaPull.contentStyle} className={`min-h-full ${komaPull.contentClassName}`}>
        <div ref={komaSubtabPanelRef} key={`koma-subtab-${komaMainView}`} className={`min-h-full ${subtabAnimClass}`}>
        {komaMainView === 'groups' ? (
          <CampusGroupsAndOpenChat
            key={`${props.uni}:${props.userId ?? ''}:${komaTourActive}:${isMasterUser}`}
            uni={props.uni}
            userId={props.userId}
            isMasterUser={isMasterUser}
            practice={komaTourActive}
            myName={props.myName || 'キャンパスメンバー'}
            myFaculty={props.myFaculty}
            myYear={props.myYear}
            myDoodleIdx={props.doodleIdx ?? 0}
            myAvatarUrl={props.myPhotos[0]?.customUrl ?? props.customPhotoUrl ?? null}
            myFreeSlotLabels={props.myFreeSlotLabels}
            myInterestTags={props.myKonomiCards}
            komaProfiles={props.profiles}
            externalOpenCreateSignal={openCreateGroupSeq}
            externalOpenRoomId={openLinkedGroupId}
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
            onToast={props.onToast}
          />
        ) : (
          <CampusInstagramFeed
            uni={props.uni}
            userId={props.userId || 'local-student'}
            isMasterUser={isMasterUser}
            myName={props.myName || 'キャンパスメンバー'}
            myFaculty={props.myFaculty}
            myYear={props.myYear}
            myDoodleIdx={props.doodleIdx ?? 0}
            myAvatarUrl={props.myPhotos[0]?.customUrl ?? props.customPhotoUrl ?? null}
            myBio={props.mySpecs.bio}
            myPurposeBadge={props.myPurposeBadge}
            myLifeStyle={props.mySpecs.meetPref}
            myFocusAreas={parseFocusAreaList(props.mySpecs.holiday)}
            myInterestTags={[...props.myKonomiCards, ...props.myPrivateCustomCards]}
            externalOpenMyProfileSignal={openMyIgProfileSeq}
            externalOpenComposerSignal={openComposerSeq}
            externalCloseModalsSignal={komaTourCloseModalsSeq}
            onConsumedExternalProfile={() => setOpenMyIgProfileSeq(0)}
            onConsumedExternalComposer={() => setOpenComposerSeq(0)}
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
        )}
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
            <div onClick={() => setMsgLikeTarget(null)} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
            <div
              ref={msgLikeSheet.sheetRef}
              {...msgLikeSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(msgLikeSheet.isFullscreen, msgLikeSheet.hasSheetInteracted, 'max-h-[75dvh]')}
            >
              <div
                ref={msgLikeSheet.headerDragZoneRef}
                {...msgLikeSheet.headerHandlers}
                className="px-5 pt-3 pb-3 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={msgLikeSheet.grabberProps} isFullscreen={msgLikeSheet.isFullscreen} />
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <KomaPhotoAvatar
                      photo={msgLikeTarget.photos.find((p) => Boolean(p?.customUrl)) ?? msgLikeTarget.photos[0]}
                      doodleIdx={msgLikeTarget.doodleIdx}
                      name={msgLikeTarget.name}
                      sizeClass="w-8 h-8"
                    />
                    <div>
                      <h3 className="text-[14.5px] font-bold text-[#111111]">{msgLikeTarget.name}さんにメッセージ付き申請</h3>
                      <p className="text-[10.5px] text-[#71717A] font-num">
                        {isMasterUser
                          ? 'マスター権限 · リクエスト上限なし'
                          : `${SUPER_IINE_COST}回分消費 · 本日残り ${freeLeft}/${dailyLimit}回`}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setMsgLikeTarget(null)}
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div ref={msgLikeSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-5">
                <div className="flex flex-wrap gap-1.5 mb-2.5">
                  {[
                    '共通の関心領域・講義が気になりました！',
                    '空きコマが同じだったのでぜひお話ししたいです',
                    '勉強・サークル情報など交換できたら嬉しいです！',
                  ].map((tpl) => (
                    <button
                      key={tpl}
                      type="button"
                      onClick={() => setMsgLikeDraft(tpl)}
                      className="px-2.5 py-1 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[10.5px] text-[#111111] hover:border-[#111111] text-left"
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
                  className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2.5 text-[12.5px] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111] resize-none"
                />
                <button
                  onClick={() => {
                    const text = msgLikeDraft.trim() || 'はじめまして！同じ大学なのでよかったらつながりませんか？';
                    requestLikeWithConfirm(msgLikeTarget, text, false, () => setMsgLikeTarget(null));
                  }}
                  className="mt-3 w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold smooth-tap"
                >
                  メッセージ付きリクエストを送る
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {asiatoOpen && (
        <KomaAsiatoModal
          profiles={footprintProfiles}
          asiatoNotifEnabled={props.asiatoNotifEnabled}
          stealthAsiato={stealthAsiato}
          formatMetaLine={formatProfileMetaLine}
          onToggleAsiatoNotif={props.onToggleAsiatoNotif}
          onToggleStealth={() => {
            const next = !stealthAsiato;
            setStealthAsiato(next);
            if (isSupabaseConfigured && supabase && props.userId) {
              void supabase.rpc('save_koma_profile_extras_v10', {
                p_qa: draftQa.slice(0, 5),
                p_stealth_asiato: next,
              });
            }
            props.onToast?.(next ? 'ステルス閲覧をONにしました' : 'ステルス閲覧をOFFにしました');
          }}
          onOpenProfile={openProfileSheet}
          onRequestLike={(prof) => requestLikeWithConfirm(prof)}
          onClose={() => setAsiatoOpen(false)}
        />
      )}

      {myEditOpen && (
        <ModalPortal>
          <div ref={myEditSheet.overlayRef} className={getExpandableSheetOverlayClass(myEditSheet.isFullscreen, 'z-50')}>
            <div onClick={closeMyEdit} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
            <div
              ref={myEditSheet.sheetRef}
              {...myEditSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(myEditSheet.isFullscreen, myEditSheet.hasSheetInteracted, 'h-[88dvh] sm:h-[780px]')}
            >
              <div
                ref={myEditSheet.headerDragZoneRef}
                {...myEditSheet.headerHandlers}
                className="pt-2.5 pb-2.5 px-4 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={myEditSheet.grabberProps} isFullscreen={myEditSheet.isFullscreen} />
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-[15px] font-bold text-[#111111]">マイコマ友プロフィール</h3>
                  </div>
                  <button
                    onClick={closeMyEdit}
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]"
                  >
                    ✕
                  </button>
                </div>
              </div>

              <div ref={myEditSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-4">
                {/* Purpose Badge Picker + Visibility & Gender Controls */}
                <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
                  <div>
                    <span className="block text-[11px] font-bold text-[#111111] mb-1.5">主な利用目的</span>
                    <div className="flex flex-wrap gap-1.5">
                      {KOMA_PURPOSE_BADGES.map((badge) => (
                        <button
                          key={badge}
                          type="button"
                          onClick={() => setDraftPurpose(badge)}
                          className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border smooth-tap ${
                            draftPurpose === badge
                              ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                              : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A]'
                          }`}
                        >
                          {badge}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#E4E4E7]">
                    <span className="text-[11px] font-bold text-[#111111]">表示範囲</span>
                    <select
                      value={draftGender}
                      onChange={(e) => setDraftGender(e.target.value as '男性' | '女性')}
                      className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1 text-[11px] font-semibold"
                    >
                      <option value="男性">性別: 男性</option>
                      <option value="女性">性別: 女性</option>
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-2 text-[10.5px]">
                    <label className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] cursor-pointer">
                      <input type="checkbox" checked={draftShowFaculty} onChange={(e) => setDraftShowFaculty(e.target.checked)} className="accent-[#111111]" />
                      <span>学部を表示</span>
                    </label>
                    <label className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] cursor-pointer">
                      <input type="checkbox" checked={draftShowGrade} onChange={(e) => setDraftShowGrade(e.target.checked)} className="accent-[#111111]" />
                      <span>学年を表示</span>
                    </label>
                  </div>
                </div>

                {/* Photos (1st Photo = Representative Profile Picture) */}
                <div>
                  <div className="flex items-center justify-between mb-1.5 gap-2">
                    <div className="flex items-center gap-2">
                      <KomaPhotoAvatar photo={draftPhotos[0]} sizeClass="w-7 h-7" />
                      <div>
                        <span className="text-[12px] font-bold text-[#111111] block leading-tight">写真 · {draftPhotos.length}/5</span>
                        <span className="text-[9.5px] text-[#71717A]">1枚目が代表プロフィール画像になります</span>
                      </div>
                    </div>
                    <label className="px-3 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-semibold cursor-pointer shrink-0">
                      + 写真追加
                      <input type="file" accept="image/*" className="hidden" onChange={handleUploadKomaPhoto} />
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {draftPhotos.map((ph, i) => (
                      <div key={i} className="space-y-1">
                        <div className={`relative aspect-[4/5] rounded-2xl overflow-hidden border ${i === 0 ? 'border-[#111111] border-[1.5px]' : 'border-[#E4E4E7]'}`}>
                          <EditorialPhoto scene={ph.scene} customUrl={ph.customUrl} />
                          {i === 0 ? (
                            <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[8.5px] font-bold">
                              ★ 代表画像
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
                              className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-[#FFFFFF]/95 border border-[#E4E4E7] text-[#111111] text-[8.5px] font-bold shadow-sm"
                            >
                              代表にする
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
                              className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#111111]/80 text-[#FFFFFF] text-[10px]"
                            >
                              ✕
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
                          className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-lg px-2 py-1 text-[9.5px] text-center focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111]"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Interest & Club Tags */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-bold text-[#111111]">興味・部活タグ · {draftKonomi.length}個選択中</span>
                    <span className="text-[9.5px] text-[#71717A]">3個以上必須</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {KONOMI_CARD_CATALOG.map((card) => {
                      const active = draftKonomi.includes(card);
                      return (
                        <button
                          key={card}
                          type="button"
                          onClick={() =>
                            setDraftKonomi((prev) =>
                              prev.includes(card) ? prev.filter((x) => x !== card) : [...prev, card]
                            )
                          }
                          className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border smooth-tap ${
                            active
                              ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                              : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                          }`}
                        >
                          {active ? `✓ ${card}` : `+ ${card}`}
                        </button>
                      );
                    })}
                  </div>

                  {/* Private User-Created Konomi Note (Strictly Non-Public) */}
                  <div className="p-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
                    <div className="text-[10.5px] font-bold text-[#111111]">
                      カスタム趣味タグ
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        maxLength={24}
                        value={newPrivateCardDraft}
                        onChange={(e) => setNewPrivateCardDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleCreatePrivateCard();
                          }
                        }}
                        placeholder="例: 深夜ドライブ"
                        className="flex-1 bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-3 py-1.5 text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={handleCreatePrivateCard}
                        className="px-3 py-1.5 rounded-xl bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold shrink-0 smooth-tap"
                      >
                        追加
                      </button>
                    </div>
                    {props.myPrivateCustomCards.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {props.myPrivateCustomCards.map((pc) => (
                          <span key={pc} className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[9.5px] text-[#71717A] inline-flex items-center gap-1">
                            <AppIcon name="lock" className="w-2.5 h-2.5" />
                            <span>{pc}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Self Intro (>= 30 characters enforced + AI ~500-char generator) */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-[11px] font-semibold text-[#71717A]">自己紹介文 · 必須最低30文字</label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={bioGenerating}
                        onClick={() => void handleRunAiBio(bioTone)}
                        className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9.5px] font-bold inline-flex items-center gap-1 smooth-tap"
                      >
                        <AppIcon name="sparkles" className="w-3 h-3" />
                        <span>{bioGenerating ? '生成中...' : 'AIで自己紹介文を作成'}</span>
                      </button>
                      <span
                        className={`font-num text-[10px] font-bold ${
                          draftSpecs.bio.trim().length >= 30 ? 'text-[#10B981]' : 'text-[#EF4444]'
                        }`}
                      >
                        {draftSpecs.bio.trim().length} / 30文字〜
                      </span>
                    </div>
                  </div>
                  <textarea
                    rows={4}
                    value={draftSpecs.bio}
                    onChange={(e) => setDraftSpecs((prev) => ({ ...prev, bio: e.target.value }))}
                    placeholder="授業・空きコマ・サークル・趣味など30文字以上で書いてみましょう"
                    className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2.5 text-[12px] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111] resize-none"
                  />
                </div>

                {/* Campus-Only Profile Specs (Zero Dating Fields) */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10.5px] font-semibold text-[#71717A] mb-1">年齢</label>
                    <select
                      value={draftSpecs.age || '20歳'}
                      onChange={(e) => setDraftSpecs((prev) => ({ ...prev, age: e.target.value }))}
                      className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11.5px] font-semibold"
                    >
                      {KOMA_AGE_OPTIONS.map((aOpt) => (
                        <option key={aOpt} value={aOpt}>
                          {aOpt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-semibold text-[#71717A] mb-1">出身地</label>
                    <select
                      value={draftSpecs.birthplace}
                      onChange={(e) => setDraftSpecs((prev) => ({ ...prev, birthplace: e.target.value }))}
                      className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11.5px] font-semibold"
                    >
                      {PREFECTURES_47.map((pref) => (
                        <option key={pref} value={pref}>
                          {pref}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="col-span-2 space-y-1.5 pt-1">
                    <label className="block text-[10.5px] font-bold text-[#111111]">
                      キャンパス関心領域（2個以上）
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {DEFAULT_CAMPUS_FOCUS_AREAS.map((area) => {
                        const curFocus = parseFocusAreaList(draftSpecs.holiday);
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
                            className={`px-2.5 py-1 rounded-full text-[10px] font-semibold border smooth-tap ${
                              active
                                ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                                : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B]'
                            }`}
                          >
                            {active ? `✓ ${area}` : `+ ${area}`}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="col-span-2 space-y-1.5 pt-1">
                    <label className="block text-[10.5px] font-bold text-[#111111]">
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
                            className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border smooth-tap ${
                              active
                                ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                                : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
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
                      placeholder="短く自由記入（24文字以内）"
                      className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-xl px-3 py-2 text-[11.5px] font-semibold focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111]"
                    />
                  </div>
                </div>

                {/* Editable Q&A 5 Questions */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-bold text-[#111111]">プロフィール Q&A · 全5問</span>
                    <span className="text-[9.5px] text-[#71717A]">入力した回答が詳細画面に表示されます</span>
                  </div>
                  {draftQa.map((item, idx) => (
                    <div key={item.q} className="p-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1">
                      <div className="text-[10.5px] font-bold text-[#71717A]">Q{idx + 1}. {item.q}</div>
                      <input
                        type="text"
                        maxLength={80}
                        value={item.a}
                        onChange={(e) =>
                          setDraftQa((prev) =>
                            prev.map((row, rIdx) => (rIdx === idx ? { ...row, a: e.target.value } : row))
                          )
                        }
                        placeholder="回答を入力（80文字以内）..."
                        className="w-full bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11.5px] focus:outline-none focus:border-[#111111]"
                      />
                    </div>
                  ))}
                </div>

                {/* 15s Voice Self-Intro Recorder (#4) */}
                <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11.5px] font-bold text-[#111111]">ボイス自己紹介（最大{VOICE_INTRO_LIMIT_SECONDS}秒）</div>
                      <div className="text-[9.5px] text-[#71717A]">録音した音声をこの画面で再生できます</div>
                    </div>
                    <button
                      type="button"
                      onClick={toggleKomaVoiceRecord}
                      disabled={voiceCapture.phase === 'stopping'}
                      className={`px-3 py-1.5 rounded-full text-[10.5px] font-bold shrink-0 smooth-tap disabled:opacity-60 ${
                        voiceCapture.phase === 'recording'
                          ? 'bg-[#EF4444] text-[#FFFFFF] animate-pulse'
                          : 'bg-[#111111] text-[#FFFFFF]'
                      }`}
                    >
                      {recordButtonLabel}
                    </button>
                  </div>
                  {voiceCapture.phase === 'requesting' && (
                    <p role="status" className="text-[10.5px] text-[#52525B]">マイクの使用許可を待っています。</p>
                  )}
                  {voiceError && <p role="alert" className="text-[10.5px] text-[#B91C1C]">{voiceError}</p>}
                  {voiceIntro && voiceCapture.phase === 'idle' && (
                    <div className="px-3 py-2 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => toggleProfileVoicePlay('self', voiceIntro.url)}
                        className="px-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold inline-flex items-center gap-1"
                      >
                        <AppIcon name={playingVoiceProfId === 'self' ? 'pause' : 'play'} className="w-2.5 h-2.5" />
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
                        className="text-[10px] font-semibold text-[#71717A] hover:text-[#EF4444]"
                      >
                        削除
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="p-3.5 border-t border-[#E4E4E7] bg-[#FFFFFF]">
                <button
                  onClick={handleSaveMyCard}
                  disabled={voiceCapture.phase !== 'idle'}
                  className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold smooth-tap disabled:opacity-60"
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
                  mediaType: m.mediaType ?? (m.type === 'onetime' ? 'image' : 'text'),
                  mediaUrl: m.mediaUrl,
                  fileName: m.fileName,
                  fileSize: m.fileSize,
                  mimeType: m.mimeType,
                  voiceDurationSec: m.voiceDurationSec,
                  scene: m.scene,
                  viewMode: m.viewMode ?? (m.type === 'onetime' ? 'once' : undefined),
                  maxViews: m.maxViews ?? (m.type === 'onetime' ? 1 : undefined),
                  viewCount: m.viewCount ?? (m.opened ? 1 : 0),
                  replyToId: m.replyToId,
                  replyPreview: m.replyPreview,
                }));

                return (
                  <RichChatThreadView
                    threadId={activeThread.id}
                    userId={props.userId}
                    partnerName={activeThread.name}
                    partnerSub={activeThread.sub}
                    partnerAvatar={
                      <KomaPhotoAvatar
                        photo={prof?.photos.find((p) => Boolean(p?.customUrl)) ?? prof?.photos[0]}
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
                        className={`px-2.5 py-1.5 rounded-full text-[10.5px] font-bold border shrink-0 smooth-tap inline-flex items-center gap-1 ${
                          isPromoted ? 'bg-[#F4F4F5] border-[#E4E4E7] text-[#111111]' : 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        }`}
                      >
                        {isPromoted ? (
                          <>
                            <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
                            <span>マップ追加済</span>
                          </>
                        ) : (
                          'マップ友だちに追加'
                        )}
                      </button>
                    }
                    messages={unifiedMsgs}
                    onSendMessage={(msg) => {
                      if (msg.mediaType === 'image' && msg.viewMode === 'once') {
                        props.onSendOneTimePhoto(activeThread.id, msg.mediaUrl);
                      } else {
                        props.onSendText(activeThread.id, msg.text || 'メディアを送信しました', {
                          mediaType: msg.mediaType,
                          mediaUrl: msg.mediaUrl,
                          fileName: msg.fileName,
                          fileSize: msg.fileSize,
                          mimeType: msg.mimeType,
                          voiceDurationSec: msg.voiceDurationSec,
                          viewMode: msg.viewMode,
                          maxViews: msg.maxViews,
                          viewCount: msg.viewCount,
                          replyToId: msg.replyToId,
                          replyPreview: msg.replyPreview,
                        });
                      }
                    }}
                    onUpdateMessage={(msgId, patch) => {
                      if ((patch.viewCount ?? 0) > 0) {
                        props.onMarkOneTimeOpened(activeThread.id, msgId);
                      }
                    }}
                    onToast={props.onToast}
                  />
                );
              })()}
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Pure White Minimalist Media Viewer */}
      {viewer && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-center justify-center">
            <div
              onPointerDown={() => setViewerPaused(true)}
              onPointerUp={() => setViewerPaused(false)}
              onPointerLeave={() => setViewerPaused(false)}
              onPointerCancel={() => setViewerPaused(false)}
              className="relative w-full h-full bg-[#09090B] text-[#FFFFFF] flex flex-col justify-between p-4 select-none"
            >
              <div className="space-y-2 pt-1">
                <div className="w-full h-[2px] rounded-full overflow-hidden" style={{ backgroundColor: 'rgba(255,255,255,0.28)' }}>
                  <div
                    className="h-full w-full origin-left bg-[#FFFFFF] transition-transform duration-1000 ease-linear"
                    style={{ transform: `scaleX(${Math.max(0, Math.min(1, (viewer.secLeft * 10) / 100))})` }}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-num text-[11px] font-semibold text-[#FFFFFF]/85">
                    1回表示{viewerPaused ? ' · 一時停止中' : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => setViewer(null)}
                    className="w-8 h-8 rounded-full bg-[#FFFFFF]/15 text-[#FFFFFF] text-[13px] font-bold flex items-center justify-center"
                  >
                    ✕
                  </button>
                </div>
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
          <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
            <div
              onClick={() => setQuickActionOpen(false)}
              className="absolute inset-0 bg-[#111111]/35 anim-fade"
            />
            <div className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-4 pb-5 space-y-2.5 anim-up shadow-xl">
              <div className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-1" />
              <div className="flex items-center justify-between px-1">
                <div>
                  <h3 className="text-[14px] font-bold text-[#111111]">コマ友 クイックアクション</h3>
                  <p className="text-[10px] text-[#71717A]">下のコマ友アイコン再タップでいつでも開けます</p>
                </div>
                <button
                  type="button"
                  onClick={() => setQuickActionOpen(false)}
                  aria-label="閉じる"
                  className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#52525B] text-[12px] font-bold flex items-center justify-center smooth-tap"
                >
                  ✕
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setQuickActionOpen(false);
                    setKomaMainView('feed');
                    setOpenComposerSeq((s) => s + 1);
                  }}
                  className="w-full px-3.5 py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-left flex items-center justify-between smooth-tap"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-xl bg-[#FFFFFF]/15 flex items-center justify-center shrink-0">
                      <AppIcon name="camera" className="w-4 h-4 text-[#FFFFFF]" />
                    </span>
                    <div>
                      <div className="text-[12px] font-bold">キャンパスフィードに新規投稿</div>
                      <div className="text-[10px] text-[#D4D4D8]">写真・日常・空きコマ募集をすぐシェア</div>
                    </div>
                  </div>
                  <span className="text-[13px] opacity-75">›</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuickActionOpen(false);
                    setKomaMainView('groups');
                    setOpenCreateGroupSeq((s) => s + 1);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111] text-[#111111] text-left flex items-center justify-between smooth-tap"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] flex items-center justify-center shrink-0">
                      <AppIcon name="users" className="w-4 h-4 text-[#111111]" />
                    </span>
                    <div>
                      <div className="text-[12px] font-bold">募集・グループチャットを作成</div>
                      <div className="text-[10px] text-[#71717A]">勉強・就活・趣味のグループを立ち上げる</div>
                    </div>
                  </div>
                  <span className="text-[13px] text-[#71717A]">›</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuickActionOpen(false);
                    setInboxOpen(true);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111] text-[#111111] text-left flex items-center justify-between smooth-tap"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] flex items-center justify-center shrink-0">
                      <AppIcon name="mail" className="w-4 h-4 text-[#111111]" />
                    </span>
                    <div>
                      <div className="text-[12px] font-bold">メッセージ・トーク一覧を開く</div>
                      <div className="text-[10px] text-[#71717A]">やり取り中のキャンパス仲間と話す</div>
                    </div>
                  </div>
                  <span className="text-[13px] text-[#71717A]">›</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setQuickActionOpen(false);
                      setKomaMainView('feed');
                      setOpenMyIgProfileSeq((s) => s + 1);
                    }}
                    className="px-3 py-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111] text-[#111111] text-[11.5px] font-bold flex items-center justify-center gap-1.5 smooth-tap"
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
                    className="px-3 py-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111] text-[#111111] text-[11.5px] font-bold flex items-center justify-center gap-1.5 smooth-tap"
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
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111] text-[#111111] text-[11.5px] font-bold flex items-center justify-between smooth-tap"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <AppIcon name="sparkles" className="w-3.5 h-3.5" />
                    <span>コマ友 機能ガイド（チュートリアル）</span>
                  </span>
                  <span>›</span>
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
