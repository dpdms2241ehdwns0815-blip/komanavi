'use client';

import React, { useEffect, useMemo, useState } from 'react';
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
import { applyPrivacyCaptureProtection, triggerLightHaptic } from '@/lib/native';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  calcAgeFromIsoDate,
  isDuplicateKomaPhoto,
  loadKomaVerificationRecord,
  saveKomaVerificationRecord,
  verifyKomaIdDocument,
  type KomaAdminVerifyStatus,
  type KomaAiVerifyStatus,
} from '@/lib/komaVerification';
import { ContextualTipBanner } from '@/components/ContextualTipBanner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EditorialPhoto, KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { KomaFeedCard } from '@/components/koma/KomaFeedCard';
import { KomaInboxModal } from '@/components/koma/KomaInboxModal';
import { KomaOnboardingWizard } from '@/components/koma/KomaOnboardingWizard';
import {
  FootprintSvg,
  HeartSvg,
  KOMA_AGE_OPTIONS,
  KOMA_QA_LEGACY_KEY,
  formatKomaProfileMetaLine,
  getScopedKomaQaStorageKey,
  parseFootprintMinutes,
  parseHeightCm,
} from '@/components/koma/komaShared';
import { ModalPortal } from '@/components/ModalPortal';
import { RichChatThreadView, type UnifiedChatMessage } from '@/components/RichChatThreadView';
import { LIKE_PACK_CATALOG, SUPER_IINE_COST, getActiveDailyFreeLikeLimit, getJstResetCountdownLabel } from '@/lib/iapService';
import { isIapEnabled } from '@/config/appMode';
import { useSwipeToClose } from '@/lib/useSwipeToClose';
import { generateKomaAiBio, type KomaBioTone } from '@/lib/komaBioGenerator';
import { useOverlayLock } from '@/lib/overlayNavigation';
import type {
  AccountRoleMode,
  ByokAiProvider,
  KomaPhotoItem,
  KomaProfile,
  KomaPurposeBadge,
  KomaSpecs,
  KomaThread,
  UniversityName,
} from '@/types/komanavi';

interface KomaTomoChapterProps {
  uni: UniversityName;
  userId?: string | null;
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
  showDelayedTip?: boolean;
  onDismissTip?: () => void;
  onToggleLike: (profileId: string, likeMessage?: string, isFreePick?: boolean) => void;
  onStartChat: (profileId: string) => string;
  onSendText: (kthId: string, text: string) => void;
  onSendOneTimePhoto: (kthId: string) => void;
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
}

type KomaTabMode = 'all' | 'konomi' | 'free' | 'matched';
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

  const [tabMode, setTabMode] = useState<KomaTabMode>('all');
  const [sortMode, setSortMode] = useState<KomaSortMode>('recommended');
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
  const asiatoSwipe = useSwipeToClose({ onClose: () => setAsiatoOpen(false) });
  const receivedLikesSwipe = useSwipeToClose({ onClose: () => setReceivedLikesOpen(false) });

  // Symmetric 10-condition filter grid (5 rows x 2 columns)
  const [filterFaculty, setFilterFaculty] = useState('すべて');
  const [filterYearNum, setFilterYearNum] = useState('すべて');
  const [filterGender, setFilterGender] = useState<'すべて' | '女性' | '男性'>('すべて');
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

  const hasInitialGatePhotos = props.myPhotos.filter((p) => Boolean(p.customUrl)).length >= 2;
  const [draftSpecs, setDraftSpecs] = useState<KomaSpecs>(() =>
    hasInitialGatePhotos
      ? { ...props.mySpecs, age: props.mySpecs.age || '20歳' }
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
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10>(1);
  const [wizardError, setWizardError] = useState<string | null>(null);
  const [prefRegion, setPrefRegion] = useState<string>('');
  const [bioTone, setBioTone] = useState<KomaBioTone>('friendly');
  const [bioGenerating, setBioGenerating] = useState(false);
  const bioAutoGeneratedRef = React.useRef(false);
  const [idDocPreview, setIdDocPreview] = useState<string | null>(null);
  const [idBirthDate, setIdBirthDate] = useState('');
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
  const [myVoiceIntroUrl, setMyVoiceIntroUrl] = useState<string | null>(null);
  const [myVoiceDurationSec, setMyVoiceDurationSec] = useState<number>(0);
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [voiceRecordSec, setVoiceRecordSec] = useState(0);
  const [playingVoiceProfId, setPlayingVoiceProfId] = useState<string | null>(null);
  const komaVoiceTimerRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const komaVoiceRecRef = React.useRef<MediaRecorder | null>(null);
  const komaVoiceChunksRef = React.useRef<Blob[]>([]);
  const komaAudioElRef = React.useRef<HTMLAudioElement | null>(null);

  const [inboxOpen, setInboxOpen] = useState(false);
  const [activeKthId, setActiveKthId] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ kthId: string; scene: KomaPhotoItem['scene']; secLeft: number } | null>(null);

  const profileSwipe = useSwipeToClose({ onClose: () => setSheetProfileId(null) });
  const myEditSwipe = useSwipeToClose({ onClose: () => setMyEditOpen(false) });
  const msgLikeSwipe = useSwipeToClose({ onClose: () => setMsgLikeTarget(null) });
  const likeShopSwipe = useSwipeToClose({ onClose: () => setLikeShopOpen(false) });

  useOverlayLock(filterDrawerOpen, () => setFilterDrawerOpen(false), { blockSwipe: false });
  useOverlayLock(inboxOpen && !activeKthId, () => setInboxOpen(false));
  useOverlayLock(Boolean(activeKthId), () => setActiveKthId(null));
  useOverlayLock(Boolean(sheetProfileId), () => setSheetProfileId(null));
  useOverlayLock(myEditOpen, () => setMyEditOpen(false));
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
  const unreadCount = props.threads.filter((t) => t.unread && !blockedSet.has(t.profileId)).length;

  // Match strictly on Official Konomi Cards
  const getSharedOfficialCards = (prof: KomaProfile) =>
    prof.konomiCards.filter((c) => OFFICIAL_CARD_SET.has(c) && props.myKonomiCards.includes(c));

  const getCommonCourseMatches = (prof: KomaProfile): string[] => {
    const partnerCourses = prof.commonCourses ?? [];
    if (!props.myCourseNames || props.myCourseNames.length === 0) return [];
    return props.myCourseNames.filter((mc) =>
      partnerCourses.some((pc) => mc.includes(pc) || pc.includes(mc))
    );
  };

  const getMatchedFreeSlots = (prof: KomaProfile): string[] => {
    if (!props.myFreeSlotLabels || props.myFreeSlotLabels.length === 0) return prof.freeMatch;
    const overlap = prof.freeMatch.filter((slot) => props.myFreeSlotLabels?.includes(slot));
    return overlap.length > 0 ? overlap : prof.freeMatch;
  };

  const openProfileSheet = (prof: KomaProfile) => {
    setSheetProfileId(prof.id);
    if (!stealthAsiato && isSupabaseConfigured && supabase && props.userId) {
      void supabase.rpc('record_koma_footprint_v10', { p_target_user_id: prof.id });
    }
  };

  const uploadedKomaPhotos = useMemo(
    () => props.myPhotos.filter((p) => Boolean(p.customUrl)),
    [props.myPhotos]
  );
  const hasRequiredKomaPhotos = uploadedKomaPhotos.length >= 2;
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
    if (props.asiatoNotifEnabled && footprintProfiles.length > prevFootprintCountRef.current) {
      props.onToast?.('新しい足あとがつきました');
    }
    prevFootprintCountRef.current = footprintProfiles.length;
  }, [footprintProfiles.length, props.asiatoNotifEnabled]);

  const activeFilterCount =
    (filterFaculty !== 'すべて' ? 1 : 0) +
    (filterYearNum !== 'すべて' ? 1 : 0) +
    (filterGender !== 'すべて' ? 1 : 0) +
    (filterAgeBand !== 'すべて' ? 1 : 0) +
    (filterBloodType !== 'すべて' ? 1 : 0) +
    (filterMbti !== 'すべて' ? 1 : 0) +
    (filterHeightBand !== 'すべて' ? 1 : 0) +
    (filterAlcohol !== 'すべて' ? 1 : 0) +
    (filterSmoking !== 'すべて' ? 1 : 0) +
    (filterBirthplace !== 'すべて' ? 1 : 0) +
    (excludeSameDeptAndYear ? 1 : 0);

  const toggleKomaVoiceRecord = async () => {
    if (voiceRecording) {
      if (komaVoiceTimerRef.current) clearInterval(komaVoiceTimerRef.current);
      komaVoiceTimerRef.current = null;
      const dur = Math.max(1, voiceRecordSec);
      setVoiceRecording(false);
      setVoiceRecordSec(0);
      const rec = komaVoiceRecRef.current;
      komaVoiceRecRef.current = null;
      if (rec && rec.state !== 'inactive') {
        await new Promise<void>((resolve) => {
          rec.onstop = () => resolve();
          rec.stop();
          rec.stream.getTracks().forEach((t) => t.stop());
        });
      }
      const blob = komaVoiceChunksRef.current.length > 0 ? new Blob(komaVoiceChunksRef.current, { type: 'audio/webm' }) : null;
      const objUrl = blob ? URL.createObjectURL(blob) : 'sample-voice';
      setMyVoiceIntroUrl(objUrl);
      setMyVoiceDurationSec(dur);
      props.onToast?.(`ボイス自己紹介（${dur}秒）を保存しました`);
      return;
    }

    komaVoiceChunksRef.current = [];
    setVoiceRecording(true);
    setVoiceRecordSec(0);
    komaVoiceTimerRef.current = setInterval(() => {
      setVoiceRecordSec((s) => {
        if (s + 1 >= 15) {
          void toggleKomaVoiceRecord();
          return 15;
        }
        return s + 1;
      });
    }, 1000);

    try {
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const rec = new MediaRecorder(stream);
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) komaVoiceChunksRef.current.push(ev.data);
        };
        rec.start();
        komaVoiceRecRef.current = rec;
      }
    } catch {
      // Timer-only safe fallback when browser mic permission unavailable
    }
  };

  const toggleProfileVoicePlay = (profId: string, url?: string) => {
    if (playingVoiceProfId === profId) {
      komaAudioElRef.current?.pause();
      setPlayingVoiceProfId(null);
      return;
    }
    if (komaAudioElRef.current) {
      komaAudioElRef.current.pause();
      komaAudioElRef.current = null;
    }
    setPlayingVoiceProfId(profId);
    if (url && (url.startsWith('http') || url.startsWith('blob:'))) {
      const audio = new Audio(url);
      audio.onended = () => setPlayingVoiceProfId(null);
      komaAudioElRef.current = audio;
      void audio.play().catch(() => setPlayingVoiceProfId(null));
    } else {
      setTimeout(() => setPlayingVoiceProfId((cur) => (cur === profId ? null : cur)), 3200);
    }
  };

  const visibleProfiles = useMemo(() => {
    const list = props.profiles.filter((p) => {
      if (blockedSet.has(p.id) || skippedSet.has(p.id)) return false;
      if (tabMode === 'free' && p.freeMatch.length === 0) return false;
      if (tabMode === 'konomi' && getSharedOfficialCards(p).length === 0) return false;
      if (tabMode === 'matched' && !p.matched) return false;

      if (excludeSameDeptAndYear && p.faculty === props.myFaculty && p.yearNum === myYearNum) {
        return false;
      }
      if (filterFaculty !== 'すべて' && p.faculty !== filterFaculty) return false;
      if (filterYearNum !== 'すべて' && String(p.yearNum ?? '') !== filterYearNum) return false;
      if (filterGender !== 'すべて' && p.gender !== filterGender) return false;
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

    return [...list].sort((a, b) => {
      if (sortMode === 'active') {
        return parseFootprintMinutes(a.footprintAt) - parseFootprintMinutes(b.footprintAt);
      }
      if (sortMode === 'shared_konomi') {
        return getSharedOfficialCards(b).length - getSharedOfficialCards(a).length;
      }
      if (sortMode === 'newest') {
        return (a.createdOrder ?? 99) - (b.createdOrder ?? 99);
      }
      const scoreA =
        getCommonCourseMatches(a).length * 6 +
        getSharedOfficialCards(a).length * 3 -
        parseFootprintMinutes(a.footprintAt) / 60;
      const scoreB =
        getCommonCourseMatches(b).length * 6 +
        getSharedOfficialCards(b).length * 3 -
        parseFootprintMinutes(b.footprintAt) / 60;
      return scoreB - scoreA;
    });
  }, [
    props.profiles,
    props.myKonomiCards,
    props.myFaculty,
    props.myCourseNames,
    blockedSet,
    skippedSet,
    myYearNum,
    tabMode,
    sortMode,
    filterFaculty,
    filterYearNum,
    filterGender,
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
  const activeThread = activeKthId ? props.threads.find((t) => t.id === activeKthId) ?? null : null;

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

  const isMessagingApproved = adminVerifyStatus === 'approved';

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
    const nextAdmin: KomaAdminVerifyStatus = res.status === 'rejected' ? 'rejected' : 'pending_admin';
    setAdminVerifyStatus(nextAdmin);
    saveKomaVerificationRecord(props.userId, {
      aiStatus: res.status,
      adminStatus: nextAdmin,
      reason: res.reason,
      documentType: res.documentType,
      detectedUniversity: res.detectedUniversity,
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
    const files = Array.from(e.target.files ?? []).slice(0, Math.max(0, 5 - gatePhotos.length));
    e.target.value = '';
    if (files.length === 0) return;
    setWizardError(null);
    const knownUrls: Array<string | undefined | null> = gatePhotos.map((p) => p.customUrl);
    const added: KomaPhotoItem[] = [];
    let blockedDuplicate = false;

    for (const file of files) {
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
      knownUrls.push(dataUrl);
      added.push({ scene: 'campus_coffee', caption: '', customUrl: dataUrl });
    }

    if (added.length > 0) {
      setGatePhotos((prev) => [...prev, ...added].slice(0, 5));
    }
    if (blockedDuplicate) {
      const msg = '同じ写真（または類似した画像）は登録できません。別の写真を選択してください。';
      setWizardError(msg);
      props.onToast?.(msg);
    }
  };

  const handleRunAiBio = async (toneOverride?: KomaBioTone) => {
    const useTone = toneOverride ?? bioTone;
    if (toneOverride) setBioTone(toneOverride);
    setBioGenerating(true);
    setWizardError(null);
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
    if (wizardStep === 9 && !bioAutoGeneratedRef.current && draftSpecs.bio.trim().length < 30) {
      bioAutoGeneratedRef.current = true;
      void handleRunAiBio(bioTone);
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
    const valid = gatePhotos.filter((p) => Boolean(p.customUrl)).map((p) => ({ ...p, caption: (p.caption ?? '').trim().slice(0, 20) }));
    if (valid.length < 2) {
      setWizardStep(1);
      setWizardError('コマ友を利用するには異なる写真を2枚以上登録してください');
      return;
    }
    const missingCaptionIdx = valid.findIndex((p) => p.caption.length < 2);
    if (missingCaptionIdx !== -1) {
      setWizardStep(1);
      setWizardError(`写真${missingCaptionIdx + 1}枚目の「一言（2〜20文字）」を入力してください`);
      return;
    }
    if (!draftPurpose) {
      setWizardStep(2);
      setWizardError('目的バッジを1つ選択してください');
      return;
    }
    if (!draftSpecs.age || !draftGender) {
      setWizardStep(3);
      setWizardError('年齢と性別を選択してください');
      return;
    }
    if (!draftSpecs.height || !draftSpecs.bloodType || !draftSpecs.mbti) {
      setWizardStep(4);
      setWizardError('身長・血液型・MBTIをすべて設定してください');
      return;
    }
    if (!draftSpecs.birthplace) {
      setWizardStep(5);
      setWizardError('出身地（都道府県）を選択してください');
      return;
    }
    if (
      !draftSpecs.alcohol ||
      !draftSpecs.smoking ||
      !draftSpecs.holiday ||
      !draftSpecs.replyPace ||
      draftSpecs.meetPref.trim().length < 2
    ) {
      setWizardStep(6);
      setWizardError('ライフスタイル・会うまでの希望をすべて選択／入力してください');
      return;
    }
    if (draftKonomi.length < 3) {
      setWizardStep(7);
      setWizardError('好みカードを3枚以上選択してください');
      return;
    }
    const emptyQaIdx = draftQa.findIndex((q) => q.a.trim().length < 2);
    if (emptyQaIdx !== -1) {
      setWizardStep(8);
      setWizardError(`Q${emptyQaIdx + 1} の回答を入力してください（全5問必須）`);
      return;
    }
    const bioClean = draftSpecs.bio.trim();
    if (bioClean.length < 30 || /(.)\1{4,}/.test(bioClean) || new Set(bioClean.replace(/\s+/g, '').split('')).size < 8) {
      setWizardStep(9);
      setWizardError(`自己紹介文は自然な内容で30文字以上入力してください（現在 ${bioClean.length}文字）`);
      return;
    }
    const ageNum = calcAgeFromIsoDate(idBirthDate);
    if (ageNum === null || ageNum < 18) {
      setWizardStep(10);
      setWizardError('満18歳以上の正しい生年月日を入力してください');
      return;
    }
    if (!idDocPreview || aiVerifyStatus === 'unsubmitted' || aiVerifyStatus === 'rejected') {
      setWizardStep(10);
      setWizardError(aiVerifyReason || '有効な本人確認書類（学生証または公的証明書）を提出してください');
      return;
    }
    if (aiVerifyStatus === 'ai_reviewing') {
      setWizardStep(10);
      setWizardError('AI一次審査の解析完了まで数秒お待ちください');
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
    const nextAdmin: KomaAdminVerifyStatus = adminVerifyStatus === 'approved' ? 'approved' : 'pending_admin';
    setAdminVerifyStatus(nextAdmin);
    saveKomaVerificationRecord(props.userId, {
      aiStatus: aiVerifyStatus,
      adminStatus: nextAdmin,
      reason: aiVerifyReason,
      documentType: aiVerifyDocType,
      submittedAt: new Date().toISOString(),
    });
    props.onUpdateMyKomaProfile({
      konomiCards: draftKonomi.filter((c) => OFFICIAL_CARD_SET.has(c)),
      specs: draftSpecs,
      photos: valid,
      gender: draftGender,
      purposeBadge: draftPurpose,
      showGender: true,
      showFaculty: draftShowFaculty,
      showGrade: draftShowGrade,
    });
    props.onToast?.(
      aiVerifyStatus === 'ai_passed'
        ? 'AI一次審査を通過しました（事務局承認後にメッセージが解放されます）'
        : '本人確認書類を受け付けました（事務局の最終承認待ち）'
    );
  };

  const handleSaveMyCard = () => {
    const validPhotos = draftPhotos.filter((p) => Boolean(p.customUrl)).map((p) => ({
      ...p,
      caption: (p.caption ?? '').trim().slice(0, 20),
    }));
    if (validPhotos.length < 2) {
      props.onToast?.('コマ友用プロフィール写真は最低2枚必要です');
      return;
    }
    if (validPhotos.some((p) => p.caption.length === 0)) {
      props.onToast?.('すべての写真に一言（20文字以内）を入力してください');
      return;
    }
    if (draftSpecs.bio.trim().length < 30) {
      props.onToast?.(`自己紹介文は最低30文字以上入力してください · 現在 ${draftSpecs.bio.trim().length}文字`);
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
      photos: validPhotos,
      gender: draftGender === '女性' ? '女性' : '男性',
      purposeBadge: (draftPurpose || props.myPurposeBadge) as KomaPurposeBadge,
      showGender: true,
      showFaculty: draftShowFaculty,
      showGrade: draftShowGrade,
    });
    setMyEditOpen(false);
  };

  const attemptLike = (prof: KomaProfile, likeMsg?: string, isFreePick = false) => {
    const cleanMsg = likeMsg?.trim();
    if (prof.liked && !cleanMsg) {
      props.onToast?.('送信済みのいいねは取り消せません');
      return false;
    }
    const cost = isFreePick && !cleanMsg ? 0 : cleanMsg ? SUPER_IINE_COST : 1;
    if (!prof.liked && likesLeft < cost) {
      if (iapEnabled) {
        if (cost > 1) {
          props.onToast?.(`メッセージ付きいいね（スーパーいいね）には${cost}回分が必要です`);
        }
        setLikeShopOpen(true);
      } else {
        props.onToast?.(`本日の無料いいね枠（${dailyLimit}回）を使い切りました · ${resetCountdown}`);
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
      props.onToast?.('事務局による本人確認の最終承認が完了するまで、メッセージ付きいいねは送信できません');
      setInboxOpen(true);
      return;
    }
    if (prof.liked && !cleanMsg) {
      props.onToast?.('送信済みのいいねは取り消せません');
      return;
    }
    const cost = isFreePick && !cleanMsg ? 0 : cleanMsg ? SUPER_IINE_COST : 1;
    if (!prof.liked && likesLeft < cost) {
      if (iapEnabled) {
        if (cost > 1) {
          props.onToast?.(`メッセージ付きいいね（スーパーいいね）には${cost}回分が必要です`);
        }
        setLikeShopOpen(true);
      } else {
        props.onToast?.(`本日の無料いいね枠（${dailyLimit}回）を使い切りました · ${resetCountdown}`);
      }
      return;
    }
    setPendingConfirm({
      title: cleanMsg
        ? `${prof.name}さんにメッセージ付きいいねを送りますか？`
        : isFreePick
        ? `${prof.name}さんに無料いいねを送りますか？`
        : `${prof.name}さんにいいねを送りますか？`,
      message: cleanMsg
        ? `残いいねを${SUPER_IINE_COST}回分消費してスーパーいいねを送信します。`
        : isFreePick
        ? '本日のおすすめ無料枠（残いいね消費なし）で送信します。'
        : '残いいねを1回分消費して送信します。送信後の取り消しはできません。',
      confirmLabel: cleanMsg ? 'スーパーいいねを送る' : 'いいねを送る',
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
        myName={props.myName}
        myFaculty={props.myFaculty}
        myYear={props.myYear}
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
        myVoiceIntroUrl={myVoiceIntroUrl}
        myVoiceDurationSec={myVoiceDurationSec}
        voiceRecording={voiceRecording}
        voiceRecordSec={voiceRecordSec}
        playingVoiceProfId={playingVoiceProfId}
        bioTone={bioTone}
        bioGenerating={bioGenerating}
        idBirthDate={idBirthDate}
        setIdBirthDate={setIdBirthDate}
        idDocPreview={idDocPreview}
        aiVerifyStatus={aiVerifyStatus}
        aiVerifyReason={aiVerifyReason}
        aiVerifyDocType={aiVerifyDocType}
        onGatePhotoUpload={handleGatePhotoUpload}
        onCreatePrivateCard={handleCreatePrivateCard}
        onToggleVoiceRecord={toggleKomaVoiceRecord}
        onToggleVoicePlay={toggleProfileVoicePlay}
        onDeleteVoiceIntro={() => {
          setMyVoiceIntroUrl(null);
          setMyVoiceDurationSec(0);
        }}
        onRunAiBio={handleRunAiBio}
        onRunIdVerification={handleRunIdVerification}
        onCompletePhotoGate={handleCompletePhotoGate}
      />
    );
  }

  return (
    <div className="pb-16">
      <header className="sticky top-0 z-20 glass-bar px-3.5 pt-3 pb-2.5 border-b border-[#E4E4E7] flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <h1 className="text-[15.5px] font-bold tracking-tight text-[#111111] whitespace-nowrap shrink-0">コマ友</h1>
          <button
            type="button"
            onClick={() => {
              if (iapEnabled) {
                setLikeShopOpen(true);
              } else {
                props.onToast?.(`MVP公開中：毎日${dailyLimit}回まで無料でいいね可能 · ${resetCountdown}`);
              }
            }}
            title={resetCountdown}
            className="font-num text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[#111111] hover:border-[#111111] whitespace-nowrap shrink-0 smooth-tap"
          >
            ♥ 残{likesLeft}{iapEnabled ? ' +' : ''}
          </button>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => {
              setDraftSpecs(props.mySpecs);
              setDraftKonomi(props.myKonomiCards.filter((c) => OFFICIAL_CARD_SET.has(c)));
              setDraftPhotos(props.myPhotos);
              setDraftGender(props.myGender === '女性' ? '女性' : '男性');
              setDraftPurpose(props.myPurposeBadge);
              setDraftShowFaculty(props.myShowFaculty);
              setDraftShowGrade(props.myShowGrade);
              setMyEditOpen(true);
            }}
            className="px-2.5 py-1.5 rounded-full text-[11px] font-semibold bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] hover:border-[#111111] whitespace-nowrap shrink-0 smooth-tap"
          >
            プロフィール
          </button>
          <button
            onClick={() => setInboxOpen(true)}
            className="relative px-2.5 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 smooth-tap"
          >
            {!isMessagingApproved && <span aria-hidden="true">🔒</span>}
            <span>メッセージ</span>
            {isMessagingApproved && unreadCount > 0 && <span className="w-2 h-2 rounded-full bg-[#EF4444]" />}
          </button>
        </div>
      </header>

      {!isMessagingApproved && (
        <button
          type="button"
          onClick={() => setInboxOpen(true)}
          className="w-full px-4 py-2 bg-[#FEF9C3] border-b border-[#FDE047] text-left flex items-center justify-between gap-2 text-[10.5px] text-[#854D0E] smooth-tap komanavi-pastel-yellow"
        >
          <span className="font-bold truncate">
            🔒 事務局の本人確認承認待ち：承認完了までメッセージ機能は利用できません
          </span>
          <span className="font-bold underline shrink-0">状況確認 ›</span>
        </button>
      )}

      {props.showDelayedTip && props.onDismissTip && (
        <ContextualTipBanner
          doodleIdx={props.doodleIdx ?? 0}
          customPhotoUrl={props.customPhotoUrl ?? null}
          badge="コマ友"
          text="好みカードや条件から同じ大学の友だちを探せます。"
          onDismiss={props.onDismissTip}
        />
      )}

      {/* Sort + Balanced 10-Criteria Filter Drawer Toggle (No Search Bar) */}
      <div className="px-4 pt-2.5 pb-1 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setAsiatoOpen(true)}
              className="relative p-[2px] rounded-2xl note-ring-sparkle shrink-0 smooth-tap"
            >
              <span className="relative z-10 px-3 py-1 rounded-[14px] bg-[#FEF9C3] text-[#854D0E] text-[10.5px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap komanavi-pastel-yellow">
                <FootprintSvg className="w-3.5 h-3.5 text-[#A16207]" />
                <span>足あと</span>
                <span className="font-num">{footprintProfiles.length}</span>
              </span>
              <svg
                className="note-twinkle-1 absolute -top-1 -right-1 w-3.5 h-3.5 text-[#FFFFFF] drop-shadow-[0_1px_2px_rgba(17,17,17,0.5)] pointer-events-none z-20"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z" />
              </svg>
              <svg
                className="note-twinkle-2 absolute -bottom-1 -left-0.5 w-2.5 h-2.5 text-[#FFFFFF] drop-shadow-[0_1px_2px_rgba(17,17,17,0.5)] pointer-events-none z-20"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z" />
              </svg>
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as KomaSortMode)}
              aria-label="並び替え"
              className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-2xl px-2.5 py-1.5 text-[10.5px] font-bold text-[#111111] shrink-0"
            >
              <option value="recommended">おすすめ順</option>
              <option value="shared_konomi">好み一致順</option>
              <option value="active">ログイン順</option>
              <option value="newest">新着順</option>
            </select>
            <button
              type="button"
              onClick={() => setFilterDrawerOpen((v) => !v)}
              className={`px-3 py-1.5 rounded-2xl border text-[10.5px] font-bold whitespace-nowrap shrink-0 smooth-tap ${
                filterDrawerOpen || activeFilterCount > 0
                  ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                  : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
              }`}
            >
              絞り込み{activeFilterCount > 0 ? ` · ${activeFilterCount}` : ''}
            </button>
          </div>
        </div>

        {/* Symmetric 10-Criteria Spec Search Drawer (5 Rows x 2 Columns, Strictly Even) */}
        {filterDrawerOpen && (
          <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2 anim-pop">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#111111]">詳細検索条件 · 10項目</span>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterFaculty('すべて');
                    setFilterYearNum('すべて');
                    setFilterGender('すべて');
                    setFilterAgeBand('すべて');
                    setFilterBloodType('すべて');
                    setFilterMbti('すべて');
                    setFilterHeightBand('すべて');
                    setFilterAlcohol('すべて');
                    setFilterSmoking('すべて');
                    setFilterBirthplace('すべて');
                    setExcludeSameDeptAndYear(false);
                  }}
                  className="text-[10px] font-semibold text-[#EF4444]"
                >
                  条件リセット
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={filterFaculty}
                onChange={(e) => setFilterFaculty(e.target.value)}
                className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
              >
                <option value="すべて">学部: すべて</option>
                {getFacultiesForUniversity(props.uni).map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
              <select
                value={filterYearNum}
                onChange={(e) => setFilterYearNum(e.target.value)}
                className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
              >
                <option value="すべて">学年: すべて</option>
                {[1, 2, 3, 4].map((num, idx) => (
                  <option key={num} value={String(num)}>
                    {gradeLabels[idx] ?? `${num}年`}
                  </option>
                ))}
              </select>
              <select
                value={filterGender}
                onChange={(e) => setFilterGender(e.target.value as 'すべて' | '女性' | '男性')}
                className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
              >
                <option value="すべて">性別: すべて</option>
                <option value="女性">女性</option>
                <option value="男性">男性</option>
              </select>
              <select
                value={filterAgeBand}
                onChange={(e) => setFilterAgeBand(e.target.value as typeof filterAgeBand)}
                className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
              >
                <option value="すべて">年齢: すべて</option>
                <option value="18to20">18〜20歳</option>
                <option value="21to23">21〜23歳</option>
                <option value="24plus">24歳〜</option>
              </select>
              <select
                value={filterBloodType}
                onChange={(e) => setFilterBloodType(e.target.value)}
                className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
              >
                <option value="すべて">血液型: すべて</option>
                {BLOOD_TYPE_OPTIONS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
              <select
                value={filterMbti}
                onChange={(e) => setFilterMbti(e.target.value)}
                className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
              >
                <option value="すべて">MBTI: すべて</option>
                {MBTI_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <select
                value={filterHeightBand}
                onChange={(e) => setFilterHeightBand(e.target.value as typeof filterHeightBand)}
                className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
              >
                <option value="すべて">身長: 指定なし</option>
                <option value="under160">身長: 〜159cm</option>
                <option value="160to175">身長: 160〜175cm</option>
                <option value="over175">身長: 176cm〜</option>
              </select>
              <select
                value={filterBirthplace}
                onChange={(e) => setFilterBirthplace(e.target.value)}
                className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
              >
                <option value="すべて">出身地: すべて</option>
                {PREFECTURES_47.map((pref) => (
                  <option key={pref} value={pref}>
                    出身: {pref}
                  </option>
                ))}
              </select>
              <select
                value={filterAlcohol}
                onChange={(e) => setFilterAlcohol(e.target.value)}
                className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
              >
                <option value="すべて">お酒: すべて</option>
                {ALCOHOL_OPTIONS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
              <select
                value={filterSmoking}
                onChange={(e) => setFilterSmoking(e.target.value)}
                className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
              >
                <option value="すべて">タバコ: すべて</option>
                {SMOKING_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 pt-1 text-[10.5px] font-medium text-[#111111] cursor-pointer">
              <input
                type="checkbox"
                checked={excludeSameDeptAndYear}
                onChange={(e) => setExcludeSameDeptAndYear(e.target.checked)}
                className="w-3.5 h-3.5 accent-[#111111]"
              />
              <span>自分の同学部・同学年を一覧から隠す</span>
            </label>
          </div>
        )}

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar" data-no-chapter-swipe>
          {(
            [
              { id: 'すべて', label: 'すべて' },
              { id: '男性', label: '男性' },
              { id: '女性', label: '女性' },
            ] as const
          ).map((gOpt) => {
            const active = filterGender === gOpt.id;
            const dotColor =
              gOpt.id === '女性'
                ? 'bg-[#F9A8D4]'
                : gOpt.id === '男性'
                ? 'bg-[#93C5FD]'
                : null;
            return (
              <button
                key={gOpt.id}
                type="button"
                onClick={() => setFilterGender(gOpt.id)}
                className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border inline-flex items-center gap-1.5 shrink-0 smooth-tap ${
                  active
                    ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                    : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A] hover:text-[#111111]'
                }`}
              >
                {dotColor && <span className={`w-2 h-2 rounded-full ${dotColor}`} />}
                <span>{gOpt.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2">
          <div data-no-chapter-swipe className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {[
              { id: 'all' as const, label: 'すべて' },
              { id: 'konomi' as const, label: '好み一致' },
              { id: 'free' as const, label: '空きコマ合う' },
              { id: 'matched' as const, label: `マッチ (${props.profiles.filter((p) => p.matched).length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setTabMode(tab.id)}
                className={`px-3 py-1 rounded-full text-[10.5px] font-semibold border shrink-0 smooth-tap ${
                  tabMode === tab.id
                    ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                    : 'bg-[#F4F4F5] border-[#E4E4E7] text-[#71717A] hover:text-[#111111]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setReceivedLikesOpen(true)}
            className="px-2.5 py-1 rounded-full border border-[#E4E4E7] bg-[#FFFFFF] text-[#111111] text-[10.5px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 smooth-tap hover:border-[#111111]"
          >
            <HeartSvg filled className="w-3 h-3 text-[#F43F5E]" />
            <span>もらったいいね</span>
          </button>
        </div>
      </div>

      {/* Discovery Cards */}
      <div className="p-4 pt-2 space-y-5">
        {props.accountRoleMode === 'obog' && (
          <div className="px-3.5 py-2 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2 text-[10.5px]">
            <span className="font-bold text-[#111111]">🎓 OB・OGとして公開中</span>
            <span className="text-[#71717A] truncate">キャリア・院試・学内相談の相手探し向け</span>
          </div>
        )}
        {skippedIds.length > 0 && (
          <div className="px-3.5 py-2 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[#71717A]">{skippedIds.length}人を非表示中</span>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setSkippedIds((prev) => prev.slice(0, -1))}
                className="font-bold text-[#111111] underline smooth-tap"
              >
                直前を戻す
              </button>
              {skippedIds.length > 1 && (
                <button
                  type="button"
                  onClick={() => setSkippedIds([])}
                  className="font-bold text-[#059669] underline smooth-tap"
                >
                  すべて戻す
                </button>
              )}
            </div>
          </div>
        )}

        {(() => {
          const todayPick = visibleProfiles.find((p) => p.isTodayPick && !p.liked) ?? visibleProfiles.find((p) => !p.liked);
          if (!todayPick || tabMode !== 'all') return null;
          const pickCommon = getCommonCourseMatches(todayPick);
          return (
            <div className="p-3 rounded-3xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2.5">
              <div
                onClick={() => openProfileSheet(todayPick)}
                className="flex items-center gap-2.5 min-w-0 cursor-pointer flex-1"
              >
                <KomaPhotoAvatar photo={todayPick.photos[0]} sizeClass="w-10 h-10" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9px] font-bold shrink-0">
                      今日のおすすめ
                    </span>
                    <span className="text-[12.5px] font-bold text-[#111111] truncate">{todayPick.name}</span>
                  </div>
                  <div className="text-[10.5px] text-[#71717A] truncate mt-0.5">
                    {pickCommon.length > 0
                      ? `共通履修: ${pickCommon[0]}`
                      : '本日の無料ピックアップ · 回数消費なし'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => requestLikeWithConfirm(todayPick, undefined, true)}
                className="px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold whitespace-nowrap shrink-0 smooth-tap"
              >
                無料いいね
              </button>
            </div>
          );
        })()}

        {visibleProfiles.length === 0 ? (
          <div className="py-12 px-4 text-center rounded-3xl bg-[#FAFAFA] border border-[#E4E4E7] text-[12px] text-[#71717A]">
            条件に一致するユーザーが見つかりませんでした
          </div>
        ) : (
          visibleProfiles.map((prof) => (
            <KomaFeedCard
              key={prof.id}
              prof={prof}
              uni={props.uni}
              photoIdx={photoIndices[prof.id] ?? 0}
              sharedCards={getSharedOfficialCards(prof)}
              freeMatches={getMatchedFreeSlots(prof)}
              isMessagingApproved={isMessagingApproved}
              onOpenProfile={() => openProfileSheet(prof)}
              onCardPhotoTap={(e) => handleCardTap(prof, e)}
              onSkip={() => {
                setSkippedIds((prev) => (prev.includes(prof.id) ? prev : [...prev, prof.id]));
                props.onToast?.(`${prof.name}さんを非表示にしました`);
              }}
              onLike={() => requestLikeWithConfirm(prof)}
              onOpenMsgLike={() => {
                if (!isMessagingApproved) {
                  props.onToast?.('事務局による本人確認の最終承認が完了するまで、メッセージ付きいいねは送信できません');
                  setInboxOpen(true);
                  return;
                }
                setMsgLikeTarget(prof);
                setMsgLikeDraft(prof.likeMessage ?? '');
              }}
            />
          ))
        )}
      </div>

      {/* Message-with-Like Modal */}
      {msgLikeTarget && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
            <div onClick={() => setMsgLikeTarget(null)} className="absolute inset-0 bg-[#111111]/25 backdrop-blur-[1px] anim-fade" />
            <div ref={msgLikeSwipe.sheetRef} {...msgLikeSwipe.sheetHandlers} className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 anim-up will-change-transform">
              <div {...msgLikeSwipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-3 cursor-grab" />
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <KomaPhotoAvatar photo={msgLikeTarget.photos[0]} sizeClass="w-8 h-8" />
                  <div>
                    <h3 className="text-[14.5px] font-bold text-[#111111]">{msgLikeTarget.name}にスーパーいいね</h3>
                    <p className="text-[10.5px] text-[#71717A] font-num">
                      {SUPER_IINE_COST}回分消費 · 無料 {freeLeft}/{dailyLimit} + ストック {bonusLikes}回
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
              <div className="flex flex-wrap gap-1.5 mb-2.5">
                {[
                  '共通の好みカード気になりました！',
                  '空きコマが同じだったのでぜひお話ししたいです',
                  'プロフィール見て気になりました！',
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
                  const text = msgLikeDraft.trim() || 'はじめまして！よかったらお話ししましょう';
                  requestLikeWithConfirm(msgLikeTarget, text, false, () => setMsgLikeTarget(null));
                }}
                className="mt-3 w-full py-3 rounded-2xl bg-[#FFE4E6] border border-[#FECDD3] text-[#9F1239] text-[13px] font-bold smooth-tap"
              >
                メッセージ付きいいねを送る
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Standalone Pastel-Yellow Asiato (Footprints) Modal + Notification ON/OFF (Default OFF) */}
      {asiatoOpen && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
            <div onClick={() => setAsiatoOpen(false)} className="absolute inset-0 bg-[#111111]/25 backdrop-blur-[1px] anim-fade" />
            <div
              ref={asiatoSwipe.sheetRef}
              {...asiatoSwipe.sheetHandlers}
              className="relative w-full max-w-[430px] h-[82dvh] sm:h-[700px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] flex flex-col anim-up will-change-transform overflow-hidden"
            >
              <div
                {...asiatoSwipe.handleHandlers}
                className="pt-2.5 pb-3 px-4 border-b border-[#FDE68A] bg-[#FEFCE8] komanavi-pastel-yellow shrink-0 cursor-grab"
              >
                <div className="w-9 h-1 bg-[#FDE047] rounded-full mx-auto mb-2.5" />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FootprintSvg className="w-4 h-4 text-[#A16207]" />
                    <div>
                      <h3 className="text-[15px] font-bold text-[#854D0E] komanavi-pastel-yellow">足あと</h3>
                      <div className="font-num text-[10px] text-[#A16207]">
                        {footprintProfiles.length}人がプロフィールを閲覧
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAsiatoOpen(false)}
                    className="w-7 h-7 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#71717A] text-[12px]"
                  >
                    ✕
                  </button>
                </div>
                <div className="mt-2.5 space-y-1.5">
                  <div className="px-3 py-2 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#111111]">足あと通知</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(props.asiatoNotifEnabled)}
                      onClick={() => props.onToggleAsiatoNotif?.()}
                      style={{
                        backgroundColor: props.asiatoNotifEnabled ? '#EAB308' : '#D4D4D8',
                        borderColor: props.asiatoNotifEnabled ? '#EAB308' : '#D4D4D8',
                      }}
                      className="relative w-10 h-5 rounded-full border transition-colors shrink-0 smooth-tap"
                    >
                      <span
                        className={`block w-4 h-4 rounded-full bg-[#FFFFFF] shadow transition-transform ${
                          props.asiatoNotifEnabled ? 'translate-x-5' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>
                  <div className="px-3 py-2 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-bold text-[#111111]">足あとを残さない（ステルス）</div>
                      <div className="text-[9.5px] text-[#71717A]">ON時は閲覧しても相手に足あとを記録しません</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={stealthAsiato}
                      onClick={() => {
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
                      style={{
                        backgroundColor: stealthAsiato ? '#111111' : '#D4D4D8',
                        borderColor: stealthAsiato ? '#111111' : '#D4D4D8',
                      }}
                      className="relative w-10 h-5 rounded-full border transition-colors shrink-0 smooth-tap"
                    >
                      <span
                        className={`block w-4 h-4 rounded-full bg-[#FFFFFF] shadow transition-transform ${
                          stealthAsiato ? 'translate-x-5' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              <div ref={asiatoSwipe.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] space-y-2.5">
                {footprintProfiles.length === 0 ? (
                  <div className="py-12 text-center text-[12px] text-[#71717A]">
                    まだ足あとはありません
                  </div>
                ) : (
                  footprintProfiles.map((prof) => (
                    <div
                      key={prof.id}
                      onClick={() => {
                        setAsiatoOpen(false);
                        openProfileSheet(prof);
                      }}
                      className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-3 cursor-pointer hover:border-[#FDE047] transition smooth-tap"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <KomaPhotoAvatar photo={prof.photos[0]} sizeClass="w-12 h-12" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[13px] font-bold text-[#111111] truncate">{prof.name}</span>
                            <span className="font-num text-[10px] px-1.5 py-0.5 rounded-full bg-[#FEF9C3] border border-[#FDE047] text-[#854D0E] font-bold shrink-0 komanavi-pastel-yellow">
                              {prof.footprintAt}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#71717A] truncate mt-0.5">
                            {formatProfileMetaLine(prof)}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          requestLikeWithConfirm(prof);
                        }}
                        className={`px-3 py-1.5 rounded-full text-[11px] font-bold border shrink-0 smooth-tap ${
                          prof.liked
                            ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                            : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                        }`}
                      >
                        {prof.liked ? '♥ 済' : '♥ いいね'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {myEditOpen && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
            <div onClick={() => setMyEditOpen(false)} className="absolute inset-0 bg-[#111111]/25 backdrop-blur-[1px] anim-fade" />
            <div ref={myEditSwipe.sheetRef} {...myEditSwipe.sheetHandlers} className="relative w-full max-w-[430px] h-[88dvh] sm:h-[780px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] flex flex-col overflow-hidden anim-up will-change-transform">
              <div {...myEditSwipe.handleHandlers} className="pt-2.5 pb-2.5 px-4 border-b border-[#E4E4E7] flex items-center justify-between shrink-0 cursor-grab">
                <div>
                  <h3 className="text-[15px] font-bold text-[#111111]">マイコマ友プロフィール</h3>
                  
                </div>
                <button
                  onClick={() => setMyEditOpen(false)}
                  className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]"
                >
                  ✕
                </button>
              </div>

              <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-4">
                {/* Purpose Badge Picker + Visibility & Gender Controls */}
                <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
                  <div>
                    <span className="block text-[11px] font-bold text-[#111111] mb-1.5">目的バッジ · ミスマッチ防止</span>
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
                              className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-[#FFFFFF]/92 border border-[#E4E4E7] text-[#111111] text-[8.5px] font-bold shadow-sm"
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

                {/* Official 20 Konomi Cards (Strictly Official Displayed; Custom Creation Kept Private & Never Public) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-bold text-[#111111]">公式好みカード 全20種 · {draftKonomi.length}枚選択</span>
                    <span className="text-[9.5px] text-[#71717A]">共通マッチは公式カード基準</span>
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
                      オリジナル好みカード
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
                          <span key={pc} className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[9.5px] text-[#71717A]">
                            🔒 {pc}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Self Intro (>= 30 characters enforced + AI ~200-char generator) */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-[11px] font-semibold text-[#71717A]">自己紹介文 · 必須最低30文字</label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={bioGenerating}
                        onClick={() => void handleRunAiBio(bioTone)}
                        className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9.5px] font-bold smooth-tap"
                      >
                        {bioGenerating ? '生成中...' : '✨ AIで約200字作成'}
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
                    placeholder="趣味や普段の過ごし方、話してみたいことなど30文字以上で書いてみましょう"
                    className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2.5 text-[12px] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111] resize-none"
                  />
                </div>

                {/* Selectable Scroll Pickers for Specs; ONLY meetPref is Free Text */}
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
                  {[
                    { key: 'height' as const, label: '身長', opts: HEIGHT_OPTIONS },
                    { key: 'birthplace' as const, label: '出身地', opts: PREFECTURES_47 },
                    { key: 'mbti' as const, label: 'MBTI', opts: MBTI_OPTIONS },
                    { key: 'alcohol' as const, label: 'お酒', opts: ALCOHOL_OPTIONS },
                    { key: 'smoking' as const, label: 'タバコ', opts: SMOKING_OPTIONS },
                    { key: 'holiday' as const, label: '休日', opts: HOLIDAY_OPTIONS },
                  ].map((f) => (
                    <div key={f.key}>
                      <label className="block text-[10.5px] font-semibold text-[#71717A] mb-1">{f.label}</label>
                      <select
                        value={draftSpecs[f.key]}
                        onChange={(e) => setDraftSpecs((prev) => ({ ...prev, [f.key]: e.target.value }))}
                        className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11.5px] font-semibold"
                      >
                        {!f.opts.includes(draftSpecs[f.key] as never) && draftSpecs[f.key] && (
                          <option value={draftSpecs[f.key]}>{draftSpecs[f.key]}</option>
                        )}
                        {f.opts.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                  <div>
                    <label className="block text-[10.5px] font-semibold text-[#71717A] mb-1">血液型</label>
                    <select
                      value={draftSpecs.bloodType}
                      onChange={(e) => setDraftSpecs((prev) => ({ ...prev, bloodType: e.target.value }))}
                      className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11.5px] font-semibold"
                    >
                      {BLOOD_TYPE_OPTIONS.map((bt) => (
                        <option key={bt} value={bt}>
                          {bt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-semibold text-[#71717A] mb-1">連絡頻度</label>
                    <select
                      value={draftSpecs.replyPace}
                      onChange={(e) => setDraftSpecs((prev) => ({ ...prev, replyPace: e.target.value }))}
                      className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11.5px] font-semibold"
                    >
                      {REPLY_PACE_OPTIONS.map((rp) => (
                        <option key={rp} value={rp}>
                          {rp}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-2 space-y-1.5">
                    <label className="block text-[10.5px] font-semibold text-[#71717A]">
                      関係・会うまでの希望
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        'まず電話したい',
                        'すぐ会いたい',
                        '趣味を共有したい',
                        'ご飯・カフェに行きたい',
                        '勉強・就活を一緒にしたい',
                      ].map((opt) => {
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
                      <div className="text-[11.5px] font-bold text-[#111111]">ボイス自己紹介（最大15秒）</div>
                      <div className="text-[9.5px] text-[#71717A]">声の雰囲気で安心感・マッチ率アップ</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void toggleKomaVoiceRecord()}
                      className={`px-3 py-1.5 rounded-full text-[10.5px] font-bold shrink-0 smooth-tap ${
                        voiceRecording
                          ? 'bg-[#EF4444] text-[#FFFFFF] animate-pulse'
                          : 'bg-[#111111] text-[#FFFFFF]'
                      }`}
                    >
                      {voiceRecording ? `停止 (${voiceRecordSec}s/15s)` : myVoiceIntroUrl ? '録り直す' : '録音する'}
                    </button>
                  </div>
                  {myVoiceIntroUrl && !voiceRecording && (
                    <div className="px-3 py-2 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => toggleProfileVoicePlay('self', myVoiceIntroUrl)}
                        className="px-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold"
                      >
                        {playingVoiceProfId === 'self' ? '❚❚ 停止' : `▶ 再生 (${myVoiceDurationSec}s)`}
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
                              setMyVoiceIntroUrl(null);
                              setMyVoiceDurationSec(0);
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
                  className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold smooth-tap"
                >
                  保存
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Full Profile Detail Sheet */}
      {sheetProfile && (
        <ModalPortal>
          <div className="absolute inset-0 z-40 flex items-end justify-center sm:p-4">
            <div onClick={() => setSheetProfileId(null)} className="absolute inset-0 bg-[#111111]/25 backdrop-blur-[1px] anim-fade" />
            <div ref={profileSwipe.sheetRef} {...profileSwipe.sheetHandlers} className="relative w-full max-w-[430px] h-[88dvh] sm:h-[780px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] flex flex-col overflow-hidden anim-up will-change-transform">
              {/* Fixed Top Header (shrink-0) */}
              <div {...profileSwipe.handleHandlers} className="pt-2.5 pb-2.5 px-4 border-b border-[#E4E4E7] bg-[#FFFFFF] shrink-0 cursor-grab">
                <div className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-2" />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <KomaPhotoAvatar photo={sheetProfile.photos[0]} sizeClass="w-8 h-8" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <span className="text-[13.5px] font-bold text-[#111111] truncate">{sheetProfile.name}</span>
                        {sheetProfile.purposeBadge && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[9px] font-bold text-[#111111] whitespace-nowrap shrink-0">
                            {sheetProfile.purposeBadge}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-[#71717A] truncate">{formatProfileMetaLine(sheetProfile)}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {props.onBlockProfile && (
                      <button
                        type="button"
                        onClick={() =>
                          setPendingConfirm({
                            title: `${sheetProfile.name}さんをブロック・通報しますか？`,
                            message: '一覧・メッセージから非表示になり、運営チームへ安全報告が送信されます。',
                            confirmLabel: 'ブロック・通報する',
                            danger: true,
                            onConfirm: () => {
                              setPendingConfirm(null);
                              props.onBlockProfile?.(sheetProfile.id, sheetProfile.name);
                              setSheetProfileId(null);
                            },
                          })
                        }
                        className="px-2 py-1 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[10px] font-semibold text-[#71717A] hover:border-[#EF4444] hover:text-[#EF4444] whitespace-nowrap"
                      >
                        ブロック・通報
                      </button>
                    )}
                    <button
                      onClick={() => setSheetProfileId(null)}
                      className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px] whitespace-nowrap shrink-0"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              </div>

              {/* Scrollable Body (flex-1 min-h-0 overflow-y-auto pt-3) */}
              <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-3 pb-4 space-y-4">
                {(() => {
                  const idx = photoIndices[sheetProfile.id] ?? 0;
                  const total = sheetProfile.photos.length;
                  const curPhoto = sheetProfile.photos[idx] ?? sheetProfile.photos[0];
                  return (
                    <div
                      onClick={(e) => {
                        if (total <= 1) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const relX = (e.clientX - rect.left) / rect.width;
                        if (relX < 0.45) {
                          setPhotoIndices((prev) => ({ ...prev, [sheetProfile.id]: (idx - 1 + total) % total }));
                        } else {
                          setPhotoIndices((prev) => ({ ...prev, [sheetProfile.id]: (idx + 1) % total }));
                        }
                      }}
                      className="relative aspect-[4/5] w-full rounded-3xl overflow-hidden border border-[#E4E4E7] cursor-pointer select-none"
                    >
                      <EditorialPhoto scene={curPhoto.scene} caption={curPhoto.caption} customUrl={curPhoto.customUrl} />
                      {total > 1 && (
                        <>
                          <div className="absolute top-3 inset-x-3 flex gap-1.5 z-10 pointer-events-none">
                            {sheetProfile.photos.map((_, i) => (
                              <span
                                key={i}
                                className={`h-1 flex-1 rounded-full transition ${i === idx ? 'bg-[#111111]' : 'bg-[#FFFFFF]/75'}`}
                              />
                            ))}
                          </div>
                          <button
                            type="button"
                            aria-label="前の写真"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPhotoIndices((prev) => ({ ...prev, [sheetProfile.id]: (idx - 1 + total) % total }));
                            }}
                            className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#111111]/35 text-[#FFFFFF] flex items-center justify-center text-[13px] z-10"
                          >
                            ‹
                          </button>
                          <button
                            type="button"
                            aria-label="次の写真"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPhotoIndices((prev) => ({ ...prev, [sheetProfile.id]: (idx + 1) % total }));
                            }}
                            className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#111111]/35 text-[#FFFFFF] flex items-center justify-center text-[13px] z-10"
                          >
                            ›
                          </button>
                        </>
                      )}
                    </div>
                  );
                })()}

                {(() => {
                  const matchedCourses = getCommonCourseMatches(sheetProfile);
                  if (matchedCourses.length === 0) return null;
                  return (
                    <div className="p-3.5 rounded-2xl bg-[#EEF2FF] border border-[#C7D2FE]">
                      <div className="text-[11px] font-bold text-[#3730A3]">共通の履修授業 ({matchedCourses.length})</div>
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {matchedCourses.map((c) => (
                          <span key={c} className="px-2.5 py-0.5 rounded-full bg-[#FFFFFF] border border-[#C7D2FE] text-[10.5px] font-bold text-[#3730A3]">
                            {c}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7]">
                  <div className="text-[11px] font-bold text-[#71717A]">自己紹介</div>
                  <p className="text-[12.5px] text-[#111111] mt-1.5 leading-relaxed">{sheetProfile.specs.bio}</p>
                </div>

                <div className="p-3.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7]">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold text-[#71717A]">公式好みカード</span>
                    <span className="font-num text-[10px] font-bold text-[#111111]">
                      共通 {getSharedOfficialCards(sheetProfile).length}枚
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {sheetProfile.konomiCards
                      .filter((c) => OFFICIAL_CARD_SET.has(c))
                      .map((card) => {
                        const isShared = props.myKonomiCards.includes(card);
                        return (
                          <span
                            key={card}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                              isShared
                                ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                                : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#111111]'
                            }`}
                          >
                            {isShared ? `★ ${card}` : card}
                          </span>
                        );
                      })}
                  </div>
                </div>

                <div className="rounded-2xl border border-[#E4E4E7] overflow-hidden bg-[#FFFFFF]">
                  <div className="px-3.5 py-2 bg-[#FAFAFA] border-b border-[#E4E4E7] text-[11px] font-bold text-[#71717A]">
                    基本プロフィール
                  </div>
                  <div className="grid grid-cols-2 gap-[1px] bg-[#E4E4E7]">
                    {[
                      ['目的', sheetProfile.purposeBadge ?? '友だち探し'],
                      ['身長', sheetProfile.specs.height],
                      ['出身地', sheetProfile.specs.birthplace],
                      ['血液型', sheetProfile.specs.bloodType],
                      ['MBTI', sheetProfile.specs.mbti],
                      ['お酒', sheetProfile.specs.alcohol],
                      ['タバコ', sheetProfile.specs.smoking],
                      ['休日', sheetProfile.specs.holiday],
                      ['連絡頻度', sheetProfile.specs.replyPace],
                      ['会うまでの希望', sheetProfile.specs.meetPref],
                    ].map(([k, v]) => (
                      <div key={k} className="px-3 py-2 bg-[#FFFFFF]">
                        <div className="text-[9.5px] text-[#71717A]">{k}</div>
                        <div className="text-[11.5px] font-semibold text-[#111111] mt-0.5 truncate">{v}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5">
                  {sheetProfile.qa.map((item, i) => (
                    <div key={i} className="p-3.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7]">
                      <div className="text-[10.5px] font-bold text-[#71717A]">Q{i + 1}. {item.q}</div>
                      <div className="text-[12.5px] text-[#111111] mt-1 leading-relaxed">{item.a}</div>
                    </div>
                  ))}
                </div>

                {sheetProfile.voiceIntroDurationSec && (
                  <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-bold text-[#111111]">ボイス自己紹介</div>
                      <div className="font-num text-[9.5px] text-[#71717A]">{sheetProfile.voiceIntroDurationSec}秒クリップ</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleProfileVoicePlay(sheetProfile.id, sheetProfile.voiceIntroUrl)}
                      className="px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold smooth-tap"
                    >
                      {playingVoiceProfId === sheetProfile.id ? '❚❚ 停止' : '▶ 再生する'}
                    </button>
                  </div>
                )}
              </div>

              {/* Fixed Bottom Action Bar (Mutual Match Required before Messaging) */}
              <div className="px-4 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] sm:pb-3.5 border-t border-[#E4E4E7] bg-[#FFFFFF] flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => requestLikeWithConfirm(sheetProfile)}
                  className={`flex-1 py-3 px-3 rounded-2xl border text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap smooth-tap ${
                    sheetProfile.liked
                      ? 'bg-[#FFFFFF] border-[#111111] text-[#111111]'
                      : 'bg-[#F4F4F5] border-[#E4E4E7] text-[#111111]'
                  }`}
                >
                  <HeartSvg filled={sheetProfile.liked} className={`w-3.5 h-3.5 ${sheetProfile.liked ? 'text-[#F43F5E]' : ''}`} />
                  <span>{sheetProfile.liked ? 'いいね済み' : 'いいね'}</span>
                </button>
                {sheetProfile.matched ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (!isMessagingApproved) {
                        props.onToast?.('事務局による本人確認の承認完了後にメッセージを送信できます');
                        setSheetProfileId(null);
                        setInboxOpen(true);
                        return;
                      }
                      const kthId = props.onStartChat(sheetProfile.id);
                      setSheetProfileId(null);
                      setInboxOpen(true);
                      setActiveKthId(kthId);
                    }}
                    className={`flex-1 py-3 px-3 rounded-2xl text-[12.5px] font-bold whitespace-nowrap smooth-tap ${
                      isMessagingApproved
                        ? 'bg-[#111111] text-[#FFFFFF]'
                        : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A]'
                    }`}
                  >
                    {isMessagingApproved ? 'メッセージを送る' : '🔒 事務局承認待ち'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (!isMessagingApproved) {
                        props.onToast?.('事務局による本人確認の承認完了後にメッセージ付きいいねを送信できます');
                        setSheetProfileId(null);
                        setInboxOpen(true);
                        return;
                      }
                      const p = sheetProfile;
                      setSheetProfileId(null);
                      setMsgLikeTarget(p);
                      setMsgLikeDraft(p.likeMessage ?? '');
                    }}
                    className={`flex-[1.35] py-3 px-3 rounded-2xl border text-[12px] font-bold whitespace-nowrap smooth-tap ${
                      isMessagingApproved
                        ? 'bg-[#FFE4E6] border-[#FECDD3] text-[#9F1239]'
                        : 'bg-[#F4F4F5] border-[#E4E4E7] text-[#71717A]'
                    }`}
                  >
                    {isMessagingApproved ? 'メッセージ付きいいねを送る' : '🔒 メッセージ付きいいね'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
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
          threads={props.threads}
          profiles={props.profiles}
          onChangeBirthDate={setIdBirthDate}
          onResubmitIdDoc={(dataUrl) => void handleRunIdVerification(dataUrl)}
          onRefreshVerificationStatus={() => void refreshVerificationStatus()}
          onCloseInbox={() => {
            setActiveKthId(null);
            setInboxOpen(false);
          }}
          onOpenThread={(kthId) => {
            props.onMarkThreadRead(kthId);
            setActiveKthId(kthId);
          }}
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
                  mediaType: m.type === 'onetime' ? 'image' : 'text',
                  scene: m.scene,
                  viewMode: m.type === 'onetime' ? 'once' : undefined,
                  maxViews: m.type === 'onetime' ? 1 : undefined,
                  viewCount: m.opened ? 1 : 0,
                }));

                return (
                  <RichChatThreadView
                    threadId={activeThread.id}
                    userId={props.userId}
                    partnerName={activeThread.name}
                    partnerSub={activeThread.sub}
                    partnerAvatar={<KomaPhotoAvatar photo={prof?.photos[0]} sizeClass="w-8 h-8" />}
                    mapCenter={props.mapCenter}
                    onBack={() => {
                      setActiveKthId(null);
                      setInboxOpen(true);
                    }}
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
                        props.onSendOneTimePhoto(activeThread.id);
                      } else {
                        props.onSendText(activeThread.id, msg.text || 'メディアを送信しました');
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
                    className="h-full bg-[#FFFFFF] transition-all duration-1000 ease-linear"
                    style={{ width: `${Math.max(0, Math.min(100, viewer.secLeft * 10))}%` }}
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

      {/* Received Likes Modal (Super Iines pinned at top with message bubble) */}
      {receivedLikesOpen && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
            <div onClick={() => setReceivedLikesOpen(false)} className="absolute inset-0 bg-[#111111]/30 backdrop-blur-[1px] anim-fade" />
            <div
              ref={receivedLikesSwipe.sheetRef}
              {...receivedLikesSwipe.sheetHandlers}
              className="relative w-full max-w-[430px] h-[80dvh] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] flex flex-col overflow-hidden anim-up will-change-transform"
            >
              <div {...receivedLikesSwipe.handleHandlers} className="pt-2.5 pb-3 px-4 border-b border-[#E4E4E7] flex items-center justify-between shrink-0 cursor-grab">
                <div>
                  <h3 className="text-[15px] font-bold text-[#111111]">もらったいいね</h3>
                  <p className="text-[10.5px] text-[#71717A]">メッセージ付きスーパーいいねを最上部に表示</p>
                </div>
                <button
                  type="button"
                  onClick={() => setReceivedLikesOpen(false)}
                  className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]"
                >
                  ✕
                </button>
              </div>
              <div ref={receivedLikesSwipe.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-4">
                {(() => {
                  const unblocked = props.profiles.filter((p) => !blockedSet.has(p.id));
                  const receivedSuper = unblocked.filter(
                    (p) => p.receivedLike === 'super' || (p.receivedMessage && p.receivedMessage.trim().length > 0)
                  );
                  const fallbackSuper =
                    receivedSuper.length > 0
                      ? receivedSuper
                      : unblocked.slice(0, 1).map((p) => ({
                          ...p,
                          receivedLike: 'super' as const,
                          receivedMessage: '空きコマが同じだったので気になりました！よかったらお話ししませんか？',
                        }));
                  const receivedNormal = unblocked.filter(
                    (p) => p.receivedLike === 'normal' || (!fallbackSuper.some((s) => s.id === p.id) && p.footprintAt)
                  ).slice(0, 4);

                  return (
                    <>
                      <div className="space-y-2">
                        <div className="text-[11px] font-bold text-[#111111] flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9.5px]">スーパーいいね</span>
                          <span>メッセージ付き · 24時間優先表示</span>
                        </div>
                        {fallbackSuper.map((prof) => (
                          <div
                            key={prof.id}
                            onClick={() => {
                              setReceivedLikesOpen(false);
                              openProfileSheet(prof);
                            }}
                            className="p-3.5 rounded-2xl bg-[#FAFAFA] border-2 border-[#111111] space-y-2.5 cursor-pointer"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <KomaPhotoAvatar photo={prof.photos[0]} sizeClass="w-11 h-11" />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[13px] font-bold text-[#111111] truncate">{prof.name}</span>
                                    <span className="px-1.5 py-0.5 rounded-full bg-[#FEF9C3] border border-[#FDE047] text-[8.5px] font-bold text-[#854D0E] shrink-0">
                                      {prof.superLikedAt ?? '24時間限定'}
                                    </span>
                                  </div>
                                  <div className="text-[10.5px] text-[#71717A] truncate">{formatProfileMetaLine(prof)}</div>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  requestLikeWithConfirm(prof);
                                }}
                                className="px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold inline-flex items-center gap-1 shrink-0 smooth-tap"
                              >
                                <HeartSvg filled className="w-3 h-3 text-[#F43F5E]" />
                                <span>{prof.liked ? 'マッチ済' : 'いいねを返す'}</span>
                              </button>
                            </div>
                            <div className="px-3 py-2 rounded-2xl rounded-tl-sm bg-[#FFFFFF] border border-[#E4E4E7] text-[12px] text-[#111111] leading-relaxed">
                              「{prof.receivedMessage || 'はじめまして！'}」
                            </div>
                          </div>
                        ))}
                      </div>

                      {receivedNormal.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-[11px] font-bold text-[#71717A]">いいね</div>
                          {receivedNormal.map((prof) => (
                            <div
                              key={prof.id}
                              onClick={() => {
                                setReceivedLikesOpen(false);
                                openProfileSheet(prof);
                              }}
                              className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2 cursor-pointer"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <KomaPhotoAvatar photo={prof.photos[0]} sizeClass="w-10 h-10" />
                                <div className="min-w-0">
                                  <div className="text-[13px] font-bold text-[#111111] truncate">{prof.name}</div>
                                  <div className="text-[10.5px] text-[#71717A] truncate">{formatProfileMetaLine(prof)}</div>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  requestLikeWithConfirm(prof);
                                }}
                                className={`px-3 py-1.5 rounded-full text-[11px] font-bold border inline-flex items-center gap-1 shrink-0 smooth-tap ${
                                  prof.liked
                                    ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                                    : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                                }`}
                              >
                                <HeartSvg filled={prof.liked} className="w-3 h-3 text-[#F43F5E]" />
                                <span>{prof.liked ? 'マッチ済' : 'いいねを返す'}</span>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* KomaTomo BM Like Pack Purchase Shop (Hidden automatically in MVP mode) */}
      {likeShopOpen && iapEnabled && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
            <div onClick={() => setLikeShopOpen(false)} className="absolute inset-0 bg-[#111111]/35 backdrop-blur-[1px] anim-fade" />
            <div ref={likeShopSwipe.sheetRef} {...likeShopSwipe.sheetHandlers} className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 anim-up space-y-3.5 will-change-transform">
              <div {...likeShopSwipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto cursor-grab" />
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-[15.5px] font-bold text-[#111111]">追加いいねパック</h3>
                  <p className="text-[11px] text-[#71717A] mt-0.5">
                    通常いいねは1回・スーパーいいねは3回分消費します
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setLikeShopOpen(false)}
                  className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px] shrink-0"
                >
                  ✕
                </button>
              </div>
              <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1 text-[11.5px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#111111]">現在の残りいいね</span>
                  <span className="font-num font-bold text-[#111111]">
                    無料 {freeLeft}/{dailyLimit} + 購入ストック {bonusLikes}回
                  </span>
                </div>
                <div className="font-num text-[10px] text-[#71717A] text-right">{resetCountdown}</div>
              </div>
              <div className="space-y-2">
                {LIKE_PACK_CATALOG.filter((p) => !(p.welcomeOnly && props.welcomePackPurchased)).map((pack) => (
                  <button
                    key={pack.productId}
                    type="button"
                    onClick={() => {
                      props.onPurchaseLikePack?.(pack.count, pack.priceLabel, pack.productId);
                      setLikeShopOpen(false);
                    }}
                    className="w-full p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between hover:border-[#111111] smooth-tap"
                  >
                    <div className="text-left">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13px] font-bold text-[#111111]">♥ +{pack.count} いいね</span>
                        <span className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9px] font-bold">
                          {pack.tag}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-[#71717A] mt-0.5">翌日リセット対象外の永久ストック</div>
                    </div>
                    <span className="font-num text-[13px] font-bold text-[#111111] shrink-0">{pack.priceLabel}</span>
                  </button>
                ))}
              </div>
              <div className="pt-1 border-t border-[#E4E4E7] text-center space-y-1.5">
                <p className="text-[10px] text-[#71717A]">
                  ※買い切り型パックです（月額課金・自動更新はありません）
                </p>
                <div className="flex items-center justify-center gap-3 text-[10px] text-[#71717A] underline">
                  <button type="button" onClick={() => { setLikeShopOpen(false); props.onOpenLegalCenter?.('terms'); }}>
                    利用規約
                  </button>
                  <button type="button" onClick={() => { setLikeShopOpen(false); props.onOpenLegalCenter?.('privacy'); }}>
                    プライバシーポリシー
                  </button>
                  <button type="button" onClick={() => { setLikeShopOpen(false); props.onOpenLegalCenter?.('terms'); }}>
                    特定商取引法に基づく表記
                  </button>
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Celebratory Mutual Match Modal */}
      {matchCelebrateProf && (
        <ModalPortal>
          <div className="absolute inset-0 z-[65] flex items-center justify-center p-5">
            <div onClick={() => setMatchCelebrateProf(null)} className="absolute inset-0 bg-[#111111]/65 backdrop-blur-sm anim-fade" />
            <div className="relative w-full max-w-[360px] rounded-3xl bg-[#FFFFFF] border border-[#E4E4E7] p-6 text-center space-y-4 anim-up shadow-xl">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFE4E6] border border-[#FECDD3] text-[#9F1239] text-[10.5px] font-bold">
                <HeartSvg filled className="w-3.5 h-3.5 text-[#E11D48]" />
                <span>マッチング成立</span>
              </div>
              <div className="flex items-center justify-center gap-3 pt-1">
                <KomaPhotoAvatar photo={props.myPhotos[0]} sizeClass="w-16 h-16" />
                <span className="text-[18px] text-[#E11D48]">♥</span>
                <KomaPhotoAvatar photo={matchCelebrateProf.photos[0]} sizeClass="w-16 h-16" />
              </div>
              <div className="space-y-1">
                <h3 className="text-[17px] font-bold text-[#111111]">
                  {matchCelebrateProf.name}さんとマッチしました！
                </h3>
                <p className="text-[11.5px] text-[#71717A]">
                  早速トークを始めて空きコマや共通の話題で盛り上がりましょう。
                </p>
              </div>
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (!isMessagingApproved) {
                      props.onToast?.('事務局による本人確認の承認完了後にメッセージを送信できます');
                      setMatchCelebrateProf(null);
                      setInboxOpen(true);
                      return;
                    }
                    const kthId = props.onStartChat(matchCelebrateProf.id);
                    setMatchCelebrateProf(null);
                    setInboxOpen(true);
                    setActiveKthId(kthId);
                  }}
                  className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold smooth-tap"
                >
                  {isMessagingApproved ? 'メッセージを送る ›' : '🔒 事務局承認後にメッセージ可 ›'}
                </button>
                <button
                  type="button"
                  onClick={() => setMatchCelebrateProf(null)}
                  className="w-full py-2.5 rounded-2xl bg-[#F4F4F5] text-[#71717A] text-[12px] font-semibold"
                >
                  あとで送る
                </button>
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
