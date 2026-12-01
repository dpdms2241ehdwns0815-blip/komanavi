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
import { DEFAULT_KOMA_CARD_OVERLAY_STYLE } from '@/data/komaOverlayConfig';
import { getFacultiesForUniversity } from '@/data/universityFaculties';
import { applyPrivacyCaptureProtection, triggerLightHaptic } from '@/lib/native';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { ContextualTipBanner } from '@/components/ContextualTipBanner';
import { EditorialPhoto, KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { ModalPortal } from '@/components/ModalPortal';
import { RichChatThreadView, type UnifiedChatMessage } from '@/components/RichChatThreadView';
import { LIKE_PACK_CATALOG, SUPER_IINE_COST, getJstResetCountdownLabel } from '@/lib/iapService';
import { useSwipeToClose } from '@/lib/useSwipeToClose';
import { useOverlayLock } from '@/lib/overlayNavigation';
import type {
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
  myFaculty: string;
  myYear: string;
  myGender: '男性' | '女性' | '非公開';
  myShowGender: boolean;
  myShowFaculty: boolean;
  myShowGrade: boolean;
  myPurposeBadge: KomaPurposeBadge;
  myPrivateCustomCards: string[];
  myFreeSlotLabels?: string[];
  myCourseNames?: string[];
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

type KomaTabMode = 'all' | 'konomi' | 'free' | 'study';
type KomaSortMode = 'recommended' | 'active' | 'shared_konomi' | 'newest';

const OFFICIAL_CARD_SET = new Set<string>(KONOMI_CARD_CATALOG);

function parseFootprintMinutes(txt?: string): number {
  if (!txt) return 9999;
  const m = txt.match(/(\d+)/);
  if (!m) return 9999;
  const n = Number(m[1]);
  return txt.includes('時間') ? n * 60 : n;
}

function parseHeightCm(h: string): number | null {
  const m = h.match(/(\d{3})/);
  return m ? Number(m[1]) : null;
}

function FootprintSvg({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      {/* Left cute rounded footprint */}
      <g transform="rotate(-14 8 13)">
        <ellipse cx="7.5" cy="14.5" rx="2.3" ry="3.2" fill="#FEF08A" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="5.7" cy="9.7" r="0.9" fill="currentColor" />
        <circle cx="7.6" cy="9.2" r="0.95" fill="currentColor" />
        <circle cx="9.4" cy="9.9" r="0.85" fill="currentColor" />
      </g>
      {/* Right cute rounded footprint */}
      <g transform="rotate(14 16 11)">
        <ellipse cx="16.2" cy="12.2" rx="2.3" ry="3.2" fill="#FEF08A" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="14.4" cy="7.4" r="0.85" fill="currentColor" />
        <circle cx="16.3" cy="6.9" r="0.95" fill="currentColor" />
        <circle cx="18.1" cy="7.6" r="0.9" fill="currentColor" />
      </g>
    </svg>
  );
}

function HeartSvg({ filled = false, className = 'w-3.5 h-3.5' }: { filled?: boolean; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78Z" />
    </svg>
  );
}

const KOMA_QA_STORAGE_KEY = 'komanavi_my_koma_qa_v1';
const KOMA_OVERLAY_STYLE = DEFAULT_KOMA_CARD_OVERLAY_STYLE;

export function KomaTomoChapter(props: KomaTomoChapterProps) {
  const dailyLimit = props.dailyLikeLimit ?? 10;
  const freeLeft = Math.max(0, dailyLimit - props.dailyLikesUsed);
  const bonusLikes = Math.max(0, props.purchasedLikes ?? 0);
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
  const [gatePhotos, setGatePhotos] = useState<KomaPhotoItem[]>(() => props.myPhotos.filter((p) => Boolean(p.customUrl)));
  const asiatoSwipe = useSwipeToClose({ onClose: () => setAsiatoOpen(false) });
  const receivedLikesSwipe = useSwipeToClose({ onClose: () => setReceivedLikesOpen(false) });

  // Symmetric 8-condition filter grid (4 rows x 2 columns)
  const [filterFaculty, setFilterFaculty] = useState('すべて');
  const [filterYearNum, setFilterYearNum] = useState('すべて');
  const [filterGender, setFilterGender] = useState<'すべて' | '女性' | '男性'>('すべて');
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

  const [draftSpecs, setDraftSpecs] = useState<KomaSpecs>(props.mySpecs);
  const [draftKonomi, setDraftKonomi] = useState<string[]>(
    props.myKonomiCards.filter((c) => OFFICIAL_CARD_SET.has(c))
  );
  const [draftPhotos, setDraftPhotos] = useState<KomaPhotoItem[]>(props.myPhotos);
  const [draftGender, setDraftGender] = useState<'男性' | '女性' | '非公開'>(props.myGender);
  const [draftPurpose, setDraftPurpose] = useState<KomaPurposeBadge>(props.myPurposeBadge);
  const [draftShowGender, setDraftShowGender] = useState(props.myShowGender);
  const [draftShowFaculty, setDraftShowFaculty] = useState(props.myShowFaculty);
  const [draftShowGrade, setDraftShowGrade] = useState(props.myShowGrade);
  const [newPrivateCardDraft, setNewPrivateCardDraft] = useState('');
  const [draftQa, setDraftQa] = useState<{ q: string; a: string }[]>(() => {
    const defaults = KOMA_QA_PROMPTS.map((q) => ({ q, a: '' }));
    if (typeof window === 'undefined') return defaults;
    try {
      const raw = window.localStorage.getItem(KOMA_QA_STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw) as { q: string; a: string }[];
      return KOMA_QA_PROMPTS.map((q, idx) => ({ q, a: parsed[idx]?.a ?? '' }));
    } catch {
      return defaults;
    }
  });
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4>(1);
  const [idDocPreview, setIdDocPreview] = useState<string | null>(null);
  const [idBirthDate, setIdBirthDate] = useState('');
  const [aiVerifyStatus, setAiVerifyStatus] = useState<'unsubmitted' | 'ai_reviewing' | 'verified' | 'manual_review' | 'rejected'>('unsubmitted');
  const [aiVerifyReason, setAiVerifyReason] = useState<string | null>(null);
  const [myNowSpot, setMyNowSpot] = useState<string | null>(null);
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

  const handleSetNowCampusSpot = (spot: string | null) => {
    const next = myNowSpot === spot ? null : spot;
    setMyNowSpot(next);
    if (isSupabaseConfigured && supabase && props.userId) {
      void supabase.rpc('set_koma_now_status_v10', { p_spot: next });
    }
    props.onToast?.(next ? `「今すぐ${next}（2時間限定）」を公開しました` : '今すぐ合流ステータスを解除しました');
  };

  const visibleProfiles = useMemo(() => {
    const list = props.profiles.filter((p) => {
      if (blockedSet.has(p.id) || skippedSet.has(p.id)) return false;
      if (tabMode === 'free' && p.freeMatch.length === 0) return false;
      if (tabMode === 'konomi' && getSharedOfficialCards(p).length === 0) return false;
      if (tabMode === 'study' && getCommonCourseMatches(p).length === 0 && p.purposeBadge !== 'テスト勉強仲間') {
        return false;
      }

      if (excludeSameDeptAndYear && p.faculty === props.myFaculty && p.yearNum === myYearNum) {
        return false;
      }
      if (filterFaculty !== 'すべて' && p.faculty !== filterFaculty) return false;
      if (filterYearNum !== 'すべて' && String(p.yearNum ?? '') !== filterYearNum) return false;
      if (filterGender !== 'すべて' && p.gender !== filterGender) return false;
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
    filterMbti,
    filterHeightBand,
    filterAlcohol,
    filterSmoking,
    filterBirthplace,
    excludeSameDeptAndYear,
  ]);

  const sheetProfile = sheetProfileId ? props.profiles.find((p) => p.id === sheetProfileId) ?? null : null;
  const activeThread = activeKthId ? props.threads.find((t) => t.id === activeKthId) ?? null : null;

  const formatProfileMetaLine = (prof: KomaProfile) => {
    const parts: string[] = [];
    if (prof.showFaculty !== false && prof.faculty) parts.push(prof.faculty);
    if (prof.showGrade !== false && prof.yearNum) {
      parts.push(normalizeGradeForUni(`${prof.yearNum}年`, props.uni));
    }
    if (prof.showGender !== false && prof.gender && prof.gender !== '非公開') parts.push(prof.gender);
    if (parts.length === 0) return prof.specs.mbti;
    return `${parts.join(' · ')} · ${prof.specs.mbti}`;
  };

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

  const handleUploadKomaPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') {
        setDraftPhotos((prev) => [
          ...prev.slice(0, 4),
          { scene: 'campus_coffee', caption: 'マイフォト', customUrl: ev.target?.result as string },
        ]);
      }
    };
    reader.readAsDataURL(file);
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

  const handleGatePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, Math.max(0, 5 - gatePhotos.length));
    if (files.length === 0) return;
    files.forEach((file) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        if (typeof ev.target?.result === 'string') {
          setGatePhotos((prev) => [
            ...prev.slice(0, 4),
            { scene: 'campus_coffee', caption: 'マイフォト', customUrl: ev.target?.result as string },
          ]);
        }
      };
      reader.readAsDataURL(file);
    });
    e.target.value = '';
  };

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
    const valid = gatePhotos.filter((p) => Boolean(p.customUrl)).map((p) => ({ ...p, caption: (p.caption ?? '').slice(0, 20) }));
    if (valid.length < 2) {
      props.onToast?.('コマ友を利用するには写真を2枚以上登録してください');
      return;
    }
    if (draftSpecs.bio.trim().length < 30) {
      props.onToast?.(`自己紹介文は最低30文字以上入力してください · 現在 ${draftSpecs.bio.trim().length}文字`);
      return;
    }
    const cleanQa = draftQa.slice(0, 5);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(KOMA_QA_STORAGE_KEY, JSON.stringify(cleanQa));
      } catch {
        // ignore
      }
    }
    void saveQaToSupabase(cleanQa);
    props.onUpdateMyKomaProfile({
      konomiCards: draftKonomi.filter((c) => OFFICIAL_CARD_SET.has(c)),
      specs: draftSpecs,
      photos: valid,
      gender: draftGender,
      purposeBadge: draftPurpose,
      showGender: draftShowGender,
      showFaculty: draftShowFaculty,
      showGrade: draftShowGrade,
    });
    props.onToast?.(
      aiVerifyStatus === 'verified'
        ? 'AI一次審査を通過し、コマ友に登録されました'
        : 'コマ友プロフィールを登録しました（審査受付済）'
    );
  };

  const handleSaveMyCard = () => {
    const validPhotos = draftPhotos.filter((p) => Boolean(p.customUrl)).map((p) => ({
      ...p,
      caption: (p.caption ?? '').slice(0, 20),
    }));
    if (validPhotos.length < 2) {
      props.onToast?.('コマ友用プロフィール写真は最低2枚必要です');
      return;
    }
    if (draftSpecs.bio.trim().length < 30) {
      props.onToast?.(`自己紹介文は最低30文字以上入力してください · 現在 ${draftSpecs.bio.trim().length}文字`);
      return;
    }
    const cleanQa = draftQa.slice(0, 5);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(KOMA_QA_STORAGE_KEY, JSON.stringify(cleanQa));
      } catch {
        // ignore
      }
    }
    void saveQaToSupabase(cleanQa);
    props.onUpdateMyKomaProfile({
      konomiCards: draftKonomi.filter((c) => OFFICIAL_CARD_SET.has(c)),
      specs: draftSpecs,
      photos: validPhotos,
      gender: draftGender,
      purposeBadge: draftPurpose,
      showGender: draftShowGender,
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
      if (cost > 1) {
        props.onToast?.(`メッセージ付きいいね（スーパーいいね）には${cost}回分が必要です`);
      }
      setLikeShopOpen(true);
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

  if (!hasRequiredKomaPhotos) {
    const photosReady = gatePhotos.length >= 2;
    const bioReady = draftSpecs.bio.trim().length >= 30;
    return (
      <div className="min-h-full pb-20 flex flex-col">
        <header className="sticky top-0 z-20 glass-bar px-4 pt-3 pb-2.5 border-b border-[#E4E4E7] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h1 className="text-[16px] font-bold tracking-tight text-[#111111]">コマ友 初期登録</h1>
            <span className="font-num text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A]">
              STEP {wizardStep} / 4
            </span>
          </div>
          {wizardStep > 1 && (
            <button
              type="button"
              onClick={() => setWizardStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : 1))}
              className="px-2.5 py-1 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[10.5px] font-semibold text-[#111111]"
            >
              ‹ 戻る
            </button>
          )}
        </header>

        <div className="px-4 pt-2.5">
          <div className="grid grid-cols-4 gap-1.5">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className={`h-1 rounded-full ${n <= wizardStep ? 'bg-[#111111]' : 'bg-[#E4E4E7]'}`} />
            ))}
          </div>
        </div>

        <div className="flex-1 px-5 py-5 flex flex-col justify-between gap-5">
          {wizardStep === 1 && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h2 className="text-[18.5px] font-bold tracking-tight text-[#111111]">写真を2枚以上登録</h2>
                <p className="text-[11.5px] text-[#71717A]">1枚目がカードに表示されます。一言キャプションは20文字以内。</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {[0, 1, 2, 3].map((slotIdx) => {
                  const photo = gatePhotos[slotIdx];
                  if (photo) {
                    return (
                      <div key={slotIdx} className="space-y-1">
                        <div
                          className={`relative aspect-[4/5] rounded-3xl overflow-hidden border ${
                            slotIdx === 0 ? 'border-[#111111] border-[1.5px]' : 'border-[#E4E4E7]'
                          }`}
                        >
                          <EditorialPhoto scene={photo.scene} customUrl={photo.customUrl} />
                          {slotIdx === 0 && (
                            <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9px] font-bold">
                              代表
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => setGatePhotos((prev) => prev.filter((_, idx) => idx !== slotIdx))}
                            className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#111111]/80 text-[#FFFFFF] text-[10px] font-bold"
                            aria-label="写真を削除"
                          >
                            ✕
                          </button>
                        </div>
                        <input
                          type="text"
                          maxLength={20}
                          value={photo.caption}
                          onChange={(e) =>
                            setGatePhotos((prev) =>
                              prev.map((p, idx) => (idx === slotIdx ? { ...p, caption: e.target.value.slice(0, 20) } : p))
                            )
                          }
                          placeholder="一言 (20文字以内)"
                          className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-xl px-2.5 py-1 text-[10.5px] text-center"
                        />
                      </div>
                    );
                  }
                  if (slotIdx > Math.max(1, gatePhotos.length)) return null;
                  return (
                    <label
                      key={slotIdx}
                      className="aspect-[4/5] rounded-3xl border-[1.5px] border-dashed border-[#D4D4D8] bg-[#FAFAFA] hover:border-[#111111] flex flex-col items-center justify-center gap-2 cursor-pointer transition smooth-tap"
                    >
                      <div className="w-9 h-9 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] flex items-center justify-center text-[18px] font-light text-[#111111]">
                        +
                      </div>
                      <div className="text-center text-[11px] font-bold text-[#111111]">
                        {slotIdx === 0 ? '1枚目 · 代表' : slotIdx === 1 ? '2枚目 · 必須' : `${slotIdx + 1}枚目`}
                      </div>
                      <input type="file" accept="image/*" multiple className="hidden" onChange={handleGatePhotoUpload} />
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {wizardStep === 2 && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h2 className="text-[18.5px] font-bold tracking-tight text-[#111111]">基本プロフィール・自己紹介</h2>
                <p className="text-[11.5px] text-[#71717A]">ミスマッチを防ぐため基本項目と30文字以上の自己紹介を設定します。</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {KOMA_PURPOSE_BADGES.map((badge) => (
                  <button
                    key={badge}
                    type="button"
                    onClick={() => setDraftPurpose(badge)}
                    className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border ${
                      draftPurpose === badge ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                    }`}
                  >
                    {badge}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10.5px] font-semibold text-[#71717A] mb-1">性別</label>
                  <select
                    value={draftGender}
                    onChange={(e) => setDraftGender(e.target.value as typeof draftGender)}
                    className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-xl px-2.5 py-2 text-[11.5px] font-semibold"
                  >
                    <option value="男性">男性</option>
                    <option value="女性">女性</option>
                    <option value="非公開">非公開</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10.5px] font-semibold text-[#71717A] mb-1">連絡頻度</label>
                  <select
                    value={draftSpecs.replyPace}
                    onChange={(e) => setDraftSpecs((p) => ({ ...p, replyPace: e.target.value }))}
                    className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-xl px-2.5 py-2 text-[11.5px] font-semibold"
                  >
                    {REPLY_PACE_OPTIONS.map((rp) => (
                      <option key={rp} value={rp}>{rp}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-semibold text-[#71717A]">自己紹介 · 30文字以上</label>
                  <span className={`font-num text-[10px] font-bold ${bioReady ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
                    {draftSpecs.bio.trim().length} / 30文字〜
                  </span>
                </div>
                <textarea
                  rows={4}
                  value={draftSpecs.bio}
                  onChange={(e) => setDraftSpecs((p) => ({ ...p, bio: e.target.value }))}
                  placeholder="学部・趣味・空きコマの過ごし方など30文字以上でご記入ください"
                  className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2.5 text-[12px] resize-none"
                />
              </div>
            </div>
          )}

          {wizardStep === 3 && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h2 className="text-[18.5px] font-bold tracking-tight text-[#111111]">好みカード & Q&A（全5問）</h2>
                <p className="text-[11.5px] text-[#71717A]">共通の話題が見つかりやすくなります（任意回答可）。</p>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-[120px] overflow-y-auto no-scrollbar">
                {KONOMI_CARD_CATALOG.slice(0, 14).map((card) => {
                  const active = draftKonomi.includes(card);
                  return (
                    <button
                      key={card}
                      type="button"
                      onClick={() =>
                        setDraftKonomi((prev) => (prev.includes(card) ? prev.filter((x) => x !== card) : [...prev, card]))
                      }
                      className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border ${
                        active ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                      }`}
                    >
                      {active ? `✓ ${card}` : `+ ${card}`}
                    </button>
                  );
                })}
              </div>
              <div className="space-y-2 max-h-[250px] overflow-y-auto no-scrollbar">
                {draftQa.map((item, idx) => (
                  <div key={item.q} className="p-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1">
                    <div className="text-[10.5px] font-bold text-[#71717A]">Q{idx + 1}. {item.q}</div>
                    <input
                      type="text"
                      maxLength={80}
                      value={item.a}
                      onChange={(e) =>
                        setDraftQa((prev) => prev.map((row, i) => (i === idx ? { ...row, a: e.target.value } : row)))
                      }
                      placeholder="回答を入力..."
                      className="w-full bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11.5px]"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {wizardStep === 4 && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h2 className="text-[18.5px] font-bold tracking-tight text-[#111111]">本人確認（学生証 / 公的証明書）</h2>
                <p className="text-[11.5px] text-[#71717A]">
                  安全な出会い機能のため、1次AI画像確認＋事務局審査で在籍・年齢確認を行います。確認画像は不正防止のため30日間非公開暗号化保管のうえ自動完全削除されます。
                </p>
              </div>
              <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
                <label className="block text-[11px] font-bold text-[#111111]">生年月日（証明書の記載と一致）</label>
                <input
                  type="date"
                  value={idBirthDate}
                  onChange={(e) => setIdBirthDate(e.target.value)}
                  className="w-full bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-3 py-2 text-[12px] text-[#111111]"
                />
              </div>
              <label className="block p-5 rounded-3xl border-[1.5px] border-dashed border-[#D4D4D8] bg-[#FAFAFA] hover:border-[#111111] text-center cursor-pointer space-y-2">
                {idDocPreview ? (
                  <img src={idDocPreview} alt="提出証明書" className="h-36 mx-auto rounded-2xl object-cover border border-[#E4E4E7]" />
                ) : (
                  <div className="text-[12.5px] font-bold text-[#111111]">学生証または公的身分証を選択</div>
                )}
                <div className={`text-[10.5px] ${aiVerifyStatus === 'rejected' ? 'text-[#E11D48] font-bold' : 'text-[#71717A]'}`}>
                  {aiVerifyStatus === 'verified'
                    ? '✓ AI一次審査 通過（顔写真・生年月日・学生証確認済）'
                    : aiVerifyStatus === 'manual_review'
                      ? '事務局の目視確認キューに登録しました'
                      : aiVerifyStatus === 'rejected'
                        ? aiVerifyReason || '画像が不鮮明または一致しません。再撮影してください'
                        : aiVerifyStatus === 'ai_reviewing'
                          ? 'AI一次審査を実行中...'
                          : 'タップしてアップロード'}
                </div>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = (ev) => {
                      const dataUrl = ev.target?.result;
                      if (typeof dataUrl !== 'string') return;
                      setIdDocPreview(dataUrl);
                      setAiVerifyReason(null);
                      setAiVerifyStatus('ai_reviewing');
                      if (!isSupabaseConfigured || !supabase || !props.userId) {
                        setTimeout(() => setAiVerifyStatus('verified'), 500);
                        return;
                      }
                      void supabase.functions
                        .invoke('verify-koma-id', {
                          body: {
                            imageDataUrl: dataUrl,
                            declaredBirthDate: idBirthDate || null,
                            expectedUniversity: props.uni,
                          },
                        })
                        .then(({ data, error }) => {
                          if (error || !data) {
                            setAiVerifyStatus('manual_review');
                            return;
                          }
                          const st = (data as { status?: string; reason?: string }).status;
                          const reason = (data as { reason?: string }).reason ?? null;
                          setAiVerifyReason(reason);
                          if (st === 'ai_passed') setAiVerifyStatus('verified');
                          else if (st === 'rejected') setAiVerifyStatus('rejected');
                          else setAiVerifyStatus('manual_review');
                        })
                        .catch(() => {
                          setAiVerifyStatus('manual_review');
                        });
                    };
                    reader.readAsDataURL(file);
                  }}
                />
              </label>
            </div>
          )}

          <div className="space-y-2">
            {wizardStep < 4 ? (
              <button
                type="button"
                disabled={(wizardStep === 1 && !photosReady) || (wizardStep === 2 && !bioReady)}
                onClick={() => setWizardStep((s) => (s < 4 ? ((s + 1) as 1 | 2 | 3 | 4) : 4))}
                className={`w-full py-3.5 rounded-2xl text-[13.5px] font-bold transition smooth-tap ${
                  (wizardStep === 1 && !photosReady) || (wizardStep === 2 && !bioReady)
                    ? 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] cursor-not-allowed'
                    : 'bg-[#111111] text-[#FFFFFF]'
                }`}
              >
                次へ ›
              </button>
            ) : (
              <button
                type="button"
                disabled={!photosReady || !bioReady || aiVerifyStatus === 'ai_reviewing'}
                onClick={handleCompletePhotoGate}
                className={`w-full py-3.5 rounded-2xl text-[13.5px] font-bold transition smooth-tap ${
                  photosReady && bioReady
                    ? 'bg-[#111111] text-[#FFFFFF]'
                    : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] cursor-not-allowed'
                }`}
              >
                {aiVerifyStatus === 'verified' ? '認証完了 · コマ友をはじめる ›' : '審査受付でコマ友をはじめる ›'}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="pb-16">
      <header className="sticky top-0 z-20 glass-bar px-3.5 pt-3 pb-2.5 border-b border-[#E4E4E7] flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <h1 className="text-[15.5px] font-bold tracking-tight text-[#111111] whitespace-nowrap shrink-0">コマ友</h1>
          <button
            type="button"
            onClick={() => setLikeShopOpen(true)}
            title={resetCountdown}
            className="font-num text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[#111111] hover:border-[#111111] whitespace-nowrap shrink-0 smooth-tap"
          >
            ♥ 残{likesLeft} +
          </button>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => {
              setDraftSpecs(props.mySpecs);
              setDraftKonomi(props.myKonomiCards.filter((c) => OFFICIAL_CARD_SET.has(c)));
              setDraftPhotos(props.myPhotos);
              setDraftGender(props.myGender);
              setDraftPurpose(props.myPurposeBadge);
              setDraftShowGender(props.myShowGender);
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
            <span>メッセージ</span>
            {unreadCount > 0 && <span className="w-2 h-2 rounded-full bg-[#EF4444]" />}
          </button>
        </div>
      </header>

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
              className="px-3 py-1.5 rounded-2xl border border-[#FDE047] bg-[#FEF9C3] text-[#854D0E] text-[10.5px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 smooth-tap komanavi-pastel-yellow"
            >
              <FootprintSvg className="w-3.5 h-3.5 text-[#A16207]" />
              <span>足あと</span>
              <span className="font-num">{footprintProfiles.length}</span>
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
              <span className="text-[11px] font-bold text-[#111111]">詳細検索条件 · 8項目</span>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterFaculty('すべて');
                    setFilterYearNum('すべて');
                    setFilterGender('すべて');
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

        {/* 2-Hour Live Campus Spot Quick Meetup Bar (#1) */}
        <div data-no-chapter-swipe className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <span className="text-[9.5px] font-bold text-[#71717A] whitespace-nowrap shrink-0">今すぐ合流 (2h):</span>
          {['図書館', '生協カフェ', '学食'].map((spot) => {
            const active = myNowSpot === spot;
            return (
              <button
                key={spot}
                type="button"
                onClick={() => handleSetNowCampusSpot(spot)}
                className={`px-2.5 py-0.5 rounded-full text-[9.5px] font-bold border inline-flex items-center gap-1 whitespace-nowrap shrink-0 smooth-tap ${
                  active
                    ? 'bg-[#10B981] border-[#10B981] text-[#FFFFFF]'
                    : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111] hover:border-[#111111]'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-[#FFFFFF]' : 'bg-[#10B981]'}`} />
                <span>{spot}</span>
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
              { id: 'study' as const, label: '履修・勉強仲間' },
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
        {skippedIds.length > 0 && (
          <div className="px-3.5 py-2 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[#71717A]">{skippedIds.length}人を非表示中</span>
            <button
              type="button"
              onClick={() => setSkippedIds((prev) => prev.slice(0, -1))}
              className="font-bold text-[#111111] underline smooth-tap"
            >
              直前のスキップを戻す
            </button>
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
                onClick={() => attemptLike(todayPick, undefined, true)}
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
          visibleProfiles.map((prof) => {
            const pIdx = photoIndices[prof.id] ?? 0;
            const activePhoto = prof.photos[pIdx] ?? prof.photos[0];
            const officialProfileCards = prof.konomiCards.filter((c) => OFFICIAL_CARD_SET.has(c));
            const sharedCards = getSharedOfficialCards(prof);
            const freeMatches = getMatchedFreeSlots(prof);
            const commonCourses = getCommonCourseMatches(prof);
            return (
              <article key={prof.id} className="rounded-3xl bg-[#FFFFFF] border border-[#E4E4E7] overflow-hidden anim-fade">
                <div onClick={() => openProfileSheet(prof)} className="px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <KomaPhotoAvatar photo={prof.photos[0]} sizeClass="w-8 h-8" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[13.5px] font-bold text-[#111111] truncate">{prof.name}</span>
                        {prof.idVerified && (
                          <span
                            title="本人確認済"
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[#047857] text-[9px] font-bold shrink-0"
                          >
                            ✓ 本人確認済
                          </span>
                        )}
                        {prof.nowCampusSpot && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#ECFDF5] border border-[#6EE7B7] text-[#065F46] text-[9px] font-bold shrink-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] animate-pulse" />
                            <span>今すぐ{prof.nowCampusSpot}</span>
                          </span>
                        )}
                        {prof.footprintAt && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEF9C3] border border-[#FDE047] font-num text-[9.5px] font-bold text-[#854D0E] shrink-0 komanavi-pastel-yellow">
                            <FootprintSvg className="w-3 h-3 text-[#A16207]" />
                            <span>足あと {prof.footprintAt}</span>
                          </span>
                        )}
                      </div>
                      <div className="text-[10.5px] text-[#71717A] truncate mt-0.5">{formatProfileMetaLine(prof)}</div>
                    </div>
                  </div>
                  <div className="flex items-start gap-1.5 shrink-0">
                    <div className="flex flex-col items-end gap-1">
                      {commonCourses.length > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-[#EEF2FF] border border-[#C7D2FE] text-[9.5px] font-bold text-[#3730A3] max-w-[130px] truncate">
                          同じ講義: {commonCourses[0]}
                        </span>
                      )}
                      {sharedCards.length > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] font-num text-[9.5px] font-bold">
                          共通好み {sharedCards.length}個
                        </span>
                      )}
                      {freeMatches.length > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] font-num text-[9.5px] font-semibold text-[#111111]">
                          空き合致: {freeMatches[0]}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label="スキップ"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSkippedIds((prev) => (prev.includes(prof.id) ? prev : [...prev, prof.id]));
                        props.onToast?.(`${prof.name}さんを非表示にしました`);
                      }}
                      className="w-6 h-6 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[#71717A] text-[10px] hover:border-[#111111] shrink-0 smooth-tap"
                    >
                      ✕
                    </button>
                  </div>
                </div>

                <div onClick={(e) => handleCardTap(prof, e)} className="relative aspect-[4/5] w-full bg-[#F4F4F5] cursor-pointer overflow-hidden">
                  <EditorialPhoto scene={activePhoto.scene} caption="" customUrl={activePhoto.customUrl} />
                  {prof.photos.length > 1 && (
                    <div className="absolute top-3 inset-x-3 flex items-center gap-1.5 pointer-events-none z-10">
                      {prof.photos.map((_, idx) => (
                        <div key={idx} className={`h-1 flex-1 rounded-full transition-all ${idx === pIdx ? 'bg-[#111111]' : 'bg-[#FFFFFF]/75'}`} />
                      ))}
                    </div>
                  )}
                  {/* Expanded Progressive Blur + Subtle Dark Scrim matching fixed bottom/right typography */}
                  <div
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[54%] backdrop-blur-[7px]"
                    style={{
                      WebkitMaskImage: 'linear-gradient(to top, black 0%, rgba(0,0,0,0.65) 55%, transparent 100%)',
                      maskImage: 'linear-gradient(to top, black 0%, rgba(0,0,0,0.65) 55%, transparent 100%)',
                    }}
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/62 via-black/26 to-transparent" />
                  <div
                    className="absolute pointer-events-none select-none z-10"
                    style={{
                      bottom: `${KOMA_OVERLAY_STYLE.bottomPx}px`,
                      right: `${KOMA_OVERLAY_STYLE.horizontalPx}px`,
                      textAlign: KOMA_OVERLAY_STYLE.align,
                    }}
                  >
                    <div
                      className="text-white leading-tight drop-shadow-sm whitespace-nowrap"
                      style={{ fontSize: `${KOMA_OVERLAY_STYLE.nameSizePx}px`, fontWeight: KOMA_OVERLAY_STYLE.fontWeight }}
                    >
                      {prof.name}  {18 + (prof.yearNum ?? 2)}歳
                    </div>
                    {prof.showFaculty !== false && prof.faculty && (
                      <div
                        className="text-white/95 mt-0.5 drop-shadow-sm whitespace-nowrap"
                        style={{ fontSize: `${KOMA_OVERLAY_STYLE.facultySizePx}px`, fontWeight: KOMA_OVERLAY_STYLE.fontWeight }}
                      >
                        {prof.faculty}
                      </div>
                    )}
                  </div>
                </div>

                <div className="p-3.5 space-y-2.5">
                  <p onClick={() => openProfileSheet(prof)} className="text-[12px] text-[#111111]/90 leading-relaxed line-clamp-2 cursor-pointer">
                    {prof.specs.bio}
                  </p>

                  <div className="flex flex-wrap gap-1">
                    {officialProfileCards.slice(0, 3).map((card) => {
                      const isShared = props.myKonomiCards.includes(card);
                      return (
                        <span
                          key={card}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            isShared
                              ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                              : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                          }`}
                        >
                          {isShared ? `★ ${card}` : card}
                        </span>
                      );
                    })}
                  </div>

                  {prof.likeMessage && (
                    <div className="px-2.5 py-1.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[10.5px] text-[#111111]">
                      送信済みメッセージ: 「{prof.likeMessage}」
                    </div>
                  )}

                  <div className="pt-1 flex items-center gap-1.5">
                    <button
                      onClick={() => attemptLike(prof)}
                      aria-label="いいね"
                      className={`w-10 h-9 rounded-full border flex items-center justify-center smooth-tap shrink-0 ${
                        prof.liked ? 'bg-[#FFFFFF] border-[#111111] text-[#EF4444]' : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                      }`}
                    >
                      <span className="text-[14px]">♥</span>
                    </button>
                    <button
                      onClick={() => {
                        setMsgLikeTarget(prof);
                        setMsgLikeDraft(prof.likeMessage ?? '');
                      }}
                      className="flex-1 py-2 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold smooth-tap"
                    >
                      メッセージ付きいいね
                    </button>
                    <button
                      onClick={() => openProfileSheet(prof)}
                      className="px-3 py-2 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[11px] font-bold text-[#111111] shrink-0 smooth-tap"
                    >
                      詳細
                    </button>
                  </div>
                </div>
              </article>
            );
          })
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
                  if (attemptLike(msgLikeTarget, text)) {
                    setMsgLikeTarget(null);
                  }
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
                          attemptLike(prof);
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
                      onChange={(e) => setDraftGender(e.target.value as typeof draftGender)}
                      className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1 text-[11px] font-semibold"
                    >
                      <option value="男性">性別: 男性</option>
                      <option value="女性">性別: 女性</option>
                      <option value="非公開">性別: 非公開</option>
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
                    <label className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] cursor-pointer">
                      <input type="checkbox" checked={draftShowGender} onChange={(e) => setDraftShowGender(e.target.checked)} className="accent-[#111111]" />
                      <span>性別を表示</span>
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
                              onClick={() => setDraftPhotos((prev) => prev.filter((_, idx) => idx !== i))}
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

                {/* Self Intro (>= 30 characters enforced) */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-semibold text-[#71717A]">自己紹介文 · 必須最低30文字</label>
                    <span
                      className={`font-num text-[10px] font-bold ${
                        draftSpecs.bio.trim().length >= 30 ? 'text-[#10B981]' : 'text-[#EF4444]'
                      }`}
                    >
                      {draftSpecs.bio.trim().length} / 30文字〜
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    value={draftSpecs.bio}
                    onChange={(e) => setDraftSpecs((prev) => ({ ...prev, bio: e.target.value }))}
                    placeholder="趣味や普段の過ごし方、話してみたいことなど30文字以上で書いてみましょう"
                    className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2.5 text-[12px] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111] resize-none"
                  />
                </div>

                {/* Selectable Scroll Pickers for Specs; ONLY meetPref is Free Text */}
                <div className="grid grid-cols-2 gap-2">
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
                        onClick={() => {
                          setMyVoiceIntroUrl(null);
                          setMyVoiceDurationSec(0);
                        }}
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
                        {sheetProfile.idVerified && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[#047857] text-[8.5px] font-bold whitespace-nowrap shrink-0">
                            ✓ 本人確認済
                          </span>
                        )}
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
                        onClick={() => {
                          props.onBlockProfile?.(sheetProfile.id, sheetProfile.name);
                          setSheetProfileId(null);
                        }}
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

                {(sheetProfile.nowCampusSpot || sheetProfile.voiceIntroDurationSec || sheetProfile.icebreakerAnswer) && (
                  <div className="space-y-2.5">
                    {sheetProfile.nowCampusSpot && (
                      <div className="p-3 rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-2 h-2 rounded-full bg-[#10B981] animate-pulse shrink-0" />
                          <span className="text-[11.5px] font-bold text-[#065F46] truncate">
                            今すぐ合流可: {sheetProfile.nowCampusSpot}
                          </span>
                        </div>
                        <span className="font-num text-[10px] font-bold text-[#047857] shrink-0">
                          {sheetProfile.nowSpotExpiresLabel ?? '2時間限定'}
                        </span>
                      </div>
                    )}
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
                    {sheetProfile.icebreakerAnswer && (
                      <div className="p-3 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7]">
                        <div className="text-[10px] font-bold text-[#71717A]">2択アイスブレイク</div>
                        <div className="text-[12px] font-semibold text-[#111111] mt-0.5">{sheetProfile.icebreakerAnswer}</div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Fixed Bottom Action Bar (Mutual Match Required before Messaging) */}
              <div className="px-4 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] sm:pb-3.5 border-t border-[#E4E4E7] bg-[#FFFFFF] flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => attemptLike(sheetProfile)}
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
                      const kthId = props.onStartChat(sheetProfile.id);
                      setSheetProfileId(null);
                      setInboxOpen(true);
                      setActiveKthId(kthId);
                    }}
                    className="flex-1 py-3 px-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold whitespace-nowrap smooth-tap"
                  >
                    メッセージを送る
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const p = sheetProfile;
                      setSheetProfileId(null);
                      setMsgLikeTarget(p);
                      setMsgLikeDraft(p.likeMessage ?? '');
                    }}
                    className="flex-[1.35] py-3 px-3 rounded-2xl bg-[#FFE4E6] border border-[#FECDD3] text-[#9F1239] text-[12px] font-bold whitespace-nowrap smooth-tap"
                  >
                    メッセージ付きいいねを送る
                  </button>
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Isolated KomaTomo Inbox */}
      {inboxOpen && !activeThread && (
        <ModalPortal>
          <div className="absolute inset-0 z-40 flex items-center justify-center">
            <div className="relative w-full h-full bg-[#FFFFFF] overflow-hidden flex flex-col anim-slide">
              <header className="glass-bar px-4 py-3 border-b border-[#E4E4E7] flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <button onClick={() => setInboxOpen(false)} className="p-1.5 rounded-full hover:bg-[#F4F4F5]">
                    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="15 18 9 12 15 6" />
                    </svg>
                  </button>
                  <h2 className="text-[15.5px] font-bold text-[#111111]">コマ友メッセージ</h2>
                </div>
              </header>

              <div className="flex-1 overflow-y-auto no-scrollbar divide-y divide-[#E4E4E7]">
                {props.threads.map((kth) => {
                  const profMatch = props.profiles.find((p) => p.id === kth.profileId);
                  const last = kth.messages[kth.messages.length - 1];
                  const preview = last
                    ? last.type === 'onetime'
                      ? last.opened
                        ? '1回表示の写真 · 開封済み'
                        : '1回表示の写真 · 未確認'
                      : last.text ?? ''
                    : '';
                  return (
                    <div
                      key={kth.id}
                      onClick={() => {
                        props.onMarkThreadRead(kth.id);
                        setActiveKthId(kth.id);
                      }}
                      className="px-4 py-3.5 flex items-center gap-3 cursor-pointer hover:bg-[#FAFAFA] transition"
                    >
                      <KomaPhotoAvatar photo={profMatch?.photos[0]} sizeClass="w-12 h-12" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[13.5px] font-bold text-[#111111] truncate">{kth.name}</span>
                          <span className="font-num text-[10px] text-[#71717A]">{kth.time}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <span className={`text-[12px] truncate ${kth.unread ? 'font-bold text-[#111111]' : 'text-[#71717A]'}`}>
                            {preview}
                          </span>
                          {kth.unread && <span className="w-2 h-2 rounded-full bg-[#EF4444] shrink-0" />}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Isolated Chat Thread with Instagram + Telegram Hybrid Pill Bar */}
      {activeThread && (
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
                                  attemptLike(prof);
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
                                  attemptLike(prof);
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

      {/* KomaTomo BM Like Pack Purchase Shop */}
      {likeShopOpen && (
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
                    const kthId = props.onStartChat(matchCelebrateProf.id);
                    setMatchCelebrateProf(null);
                    setInboxOpen(true);
                    setActiveKthId(kthId);
                  }}
                  className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold smooth-tap"
                >
                  メッセージを送る ›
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
    </div>
  );
}
