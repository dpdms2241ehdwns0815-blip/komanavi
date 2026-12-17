'use client';

import React, { useEffect, useRef, useState } from 'react';
import NextImage from 'next/image';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { CachedNativeImg } from '@/components/CachedImage';
import { ZoomablePhotoStage } from '@/components/ZoomablePhotoStage';
import { compressImageFileToDataUrl } from '@/lib/timetableParser';
import { processImageForUpload } from '@/lib/media/imageProcessor';
import { blobToDataUrl, clearPrivateChatMediaUrlCache } from '@/lib/media/mediaUploadClient';
import { prepareBrowserRenderableImageFile, UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { useImageUploadPreview } from '@/hooks/useImageUploadPreview';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import { DOODLE_LIST, RANK_POINT_UNIT, UNIS, computeCampusRankProfile, getGradeLabelsForUni } from '@/data/constants';
import { ADMISSION_YEAR_OPTIONS, UNIVERSITIES, deriveGradeFromAdmissionYear, getUniversitySchoolColor } from '@/data/universities';
import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import { getFacultiesForUniversity } from '@/data/universityFaculties';
import { Capacitor } from '@capacitor/core';
import { ProvisionalUpgradeBanner } from '@/components/AcJpUpgradeModal';
import { buildAdminExternalUrl } from '@/lib/pushNavigation';
import { GEMINI_FREE_KEY_URL } from '@/lib/aiClient';
import { loadLocalReviewRewardStatus } from '@/lib/iapService';
import {
  buildSupportMailtoHref,
  submitSupportTicket,
} from '@/lib/komanaviService';
import type { LegalDocTab } from '@/data/legalDocuments';
import { ReviewBoostBanner } from '@/components/ReviewBoostBanner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { UserAvatar, isDefaultDoodleAssetUrl } from '@/components/UserAvatar';
import { AppIcon } from '@/components/AppIcon';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import {
  buildFriendInviteUrl,
  parseFriendInvitePayload as parseSharedFriendInvitePayload,
} from '@/lib/appUrl';
import { isAndroidNativeApp, saveMediaUrlFile, shareDataUrlNative } from '@/lib/nativeFileSaver';
import {
  DEFAULT_CAMPUS_CONVENIENCE_PUSH_PREFS,
  type AccountRoleMode,
  type ByokAiProvider,
  type CampusConveniencePushKind,
  type CampusConveniencePushPrefs,
  type CampusName,
  type MapRadiusMeters,
  type ProvisionalStatus,
  type UniversityName,
  type VerificationTier,
} from '@/types/komanavi';
import { AppHeader } from '@/components/ui/AppHeader';
import {
  formatLocationRadiusLabel,
  useTimedLocationShareController,
} from '@/hooks/useTimedLocationShareController';
import {
  TimedLocationControlPopup,
  TimedLocationShareModal,
} from '@/components/map/TimedLocationShareModal';
import { formatTimedLocationRemaining } from '@/lib/timedLocationShare';

interface RankSheetProps {
  uni: UniversityName;
  exp: number;
  peerDriftPts?: number;
  lastRankDelta?: 'promoted' | 'demoted' | 'steady';
  onClose: () => void;
}

export function RankSheet({
  uni,
  exp,
  peerDriftPts = 0,
  lastRankDelta = 'steady',
  onClose,
}: RankSheetProps) {
  const swipe = useExpandableSheet({ onClose });
  const rankData = computeCampusRankProfile(exp, uni, peerDriftPts);
  const curr = rankData.current;
  const next = rankData.next;
  const pct = next
    ? Math.min(100, Math.max(4, Math.round(((exp - curr.exp) / Math.max(1, next.exp - curr.exp)) * 100)))
    : 100;

  return (
    <div ref={swipe.overlayRef} className={getExpandableSheetOverlayClass(swipe.isFullscreen, 'z-40')}>
      <div onClick={swipe.animateClose} className="absolute inset-0 bg-[#191F28]/30 anim-fade" />
      <div
        ref={swipe.sheetRef}
        {...swipe.bodyHandlers}
        className={getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'h-[80dvh]')}
      >
        <div
          ref={swipe.headerDragZoneRef}
          {...swipe.headerHandlers}
          className="px-5 pt-3 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
        >
          <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-ink-primary [overflow-wrap:anywhere]">キャンパスランク · {uni}</h3>
            </div>
            <button type="button" aria-label="閉じる" onClick={swipe.animateClose} className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-secondary)] text-[12px] shrink-0 smooth-tap">
              ✕
            </button>
          </div>
        </div>
        <div ref={swipe.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-5">

        <div className="kn-toss-credit-card mt-3.5 p-4 rounded-[22px] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-num text-[11px] font-semibold text-white/80">
                学内推定 {rankData.estimatedRank.toLocaleString()}位 / {rankData.activeUsers.toLocaleString()}人中
              </div>
              <div className="text-[18px] font-extrabold tracking-[-0.02em] text-white mt-0.5 flex items-center gap-1.5 flex-wrap">
                <span>
                  Lv.{curr.lv} {curr.label}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white/20 text-[11px] font-bold text-white">
                  上位 {rankData.topPercent}%
                </span>
              </div>
            </div>
            <div className="text-right font-num shrink-0">
              <div className="text-[16px] font-extrabold text-white tabular-nums">
                {exp} <span className="text-[11px] font-semibold text-white/80">{RANK_POINT_UNIT}</span>
              </div>
              <div className="text-[11px] text-white/80">
                {next ? `次ランクまで ${Math.max(1, next.exp - exp)}` : '上位1%圏到達'}
              </div>
            </div>
          </div>

          <div className="w-full h-2 bg-white/20 rounded-full overflow-hidden">
            <div
              className="h-full w-full origin-left bg-white rounded-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ transform: `scaleX(${Math.max(0.04, Math.min(1, pct / 100))})` }}
            />
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] leading-[1.5]">
            <span className="font-medium text-white/90">
              {lastRankDelta === 'promoted'
                ? '▲ 活動に応じてランクが上がりました'
                : lastRankDelta === 'demoted'
                  ? '▼ 最近の活動状況によりランクが下がりました'
                  : rankData.demotionRisk
                    ? `ランク維持まであと ${rankData.demotionMarginPct}%`
                    : `ランク維持 +${rankData.demotionMarginPct}%`}
            </span>
          </div>
        </div>

        <div className="mt-3.5 grid grid-cols-3 gap-1.5">
          {rankData.tierTable.map((r) => {
            const active = r.lv === curr.lv;
            const unlocked = rankData.topPercent <= r.topPct;
            return (
              <div
                key={r.lv}
                className={`p-2 rounded-xl border text-center ${
                  active ? 'border-[var(--kn-brand)] border-[1.5px] bg-[var(--kn-surface)]' : 'border-[var(--kn-border-subtle)] bg-[var(--kn-surface-subtle)]'
                } ${unlocked ? '' : 'opacity-45'}`}
              >
                <div className="font-num text-[11px] font-bold text-ink-primary">
                  Lv.{r.lv} {r.label}
                </div>
                <div className="font-num text-[11px] text-[var(--kn-text-secondary)] mt-0.5">
                  {r.lv === 15 ? '上位1%確定' : `上位 ${r.topPct}%`}
                </div>
              </div>
            );
          })}
        </div>
        </div>
      </div>
    </div>
  );
}

interface MyPageOverlayProps {
  uni: UniversityName;
  email: string;
  isAdminUser?: boolean;
  onAdminChangeUni?: (uni: UniversityName) => void;
  nickname: string;
  faculty: string;
  year: string;
  doodleIdx: number;
  customPhotoUrl: string | null;
  exp: number;
  peerDriftPts?: number;
  accountRoleMode: AccountRoleMode;
  byokAiProvider?: ByokAiProvider;
  byokGeminiKey: string;
  onChangeByokProvider?: (p: ByokAiProvider) => void;
  permLocation: boolean;
  sharingDisplay?: boolean;
  sharingPending?: boolean;
  userId?: string;
  campusName?: CampusName;
  campusCenter?: [number, number] | null;
  radiusMeters?: MapRadiusMeters;
  onSetLocationSharing?: (next: boolean) => Promise<boolean> | boolean | void;
  onRequireAuthGate?: (reason: string, title?: string) => void;
  permPush: boolean;
  permStorage?: boolean;
  permClipboard?: boolean;
  permCamera?: boolean;
  permMicrophone?: boolean;
  permCalendar?: boolean;
  firstPeriodReminder?: boolean;
  academicNoticePush?: boolean;
  conveniencePushPrefs?: CampusConveniencePushPrefs;
  syncStatusLabel?: string;
  isRemoteSynced?: boolean;
  blockedAuthorsCount?: number;
  onClose: () => void;
  onOpenRank: () => void;
  onToggleAccountRoleMode: () => void;
  onSaveByokGeminiKey: (key: string) => void;
  onRollRandomDoodle: () => void;
  onSelectDoodle: (idx: number) => void;
  onUploadPhoto: (dataUrl: string) => void;
  onRemovePhoto: () => void;
  onSaveNickname: (nick: string) => void | Promise<void>;
  onChangeFaculty?: (faculty: string) => void;
  onChangeYear?: (year: string) => void;
  focusSection?: 'byok' | 'support' | null;
  onClearFocusSection?: () => void;
  onToggleLocation: () => void;
  onTogglePush: () => void;
  onToggleStorage?: () => void;
  onToggleClipboard?: () => void;
  onToggleCamera?: () => void;
  onToggleMicrophone?: () => void;
  onToggleCalendar?: () => void;
  onToggleFirstPeriodReminder?: () => void;
  onToggleAcademicNoticePush?: () => void;
  onToggleConveniencePushKind?: (kind: CampusConveniencePushKind) => void;
  aiLiveSimEnabled?: boolean;
  onToggleAiLiveSim?: () => void;
  onOpenLegalCenter?: (tab?: LegalDocTab) => void;
  onOpenAdminModeration?: () => void;
  onExportBackup?: () => void;
  onImportBackup?: (jsonText: string) => void;
  pendingSyncCount?: number;
  tutorialCompletedCount?: number;
  tutorialTotalCount?: number;
  onClearBlockedAuthors?: () => void;
  onLogout: () => void;
  onDeleteAccount: () => void | Promise<void>;
  onQrFriendAdded: (friendInfo?: { name: string; doodleIdx?: number; uni?: string; faculty?: string; uid?: string }) => void;
  onReplayTutorial?: () => void;
  onStartInteractiveTutorial?: () => void;
  isGuest?: boolean;
  verificationTier?: VerificationTier;
  provisionalStatus?: ProvisionalStatus;
  provisionalReadOnly?: boolean;
  onOpenAcJpUpgrade?: (reason?: string) => void;
  guestAdmissionYear?: number;
  onChangeGuestProfileMeta?: (uni: UniversityName, admissionYear: number, yearLabel: string) => void;
  onRequestRegisterFromGuest?: () => void;
}

function buildInviteLinkUrl(params: { nickname: string; doodleIdx?: number; uni: string; faculty: string }): string {
  return buildFriendInviteUrl({
    name: params.nickname || 'コマナビ生',
    doodleIdx: params.doodleIdx,
    uni: params.uni,
    faculty: params.faculty || '',
  });
}

function parseFriendInvitePayload(rawText: string): { name: string; doodleIdx?: number; uni?: string; faculty?: string; uid?: string } | null {
  return parseSharedFriendInvitePayload(rawText);
}

function SettingsToggleSwitch({
  checked,
  disabled = false,
  label,
  onToggle,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      disabled={disabled}
      aria-busy={disabled}
      aria-checked={checked}
      aria-label={`${label} ${checked ? 'ON' : 'OFF'}`}
      onClick={onToggle}
      className={`relative inline-flex h-[24px] w-[42px] shrink-0 items-center rounded-full p-[2px] transition-colors disabled:opacity-50 smooth-tap ${
        checked ? 'bg-[var(--kn-status-success)]' : 'bg-[#D1D6DB]'
      }`}
    >
      <span
        className={`inline-block h-[20px] w-[20px] rounded-full bg-[#FFFFFF] shadow transition-transform duration-200 ${
          checked ? 'translate-x-[18px]' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

async function buildMyQrCardPngDataUrl(params: {
  qrDataUrl: string;
  nickname: string;
  uni: string;
  faculty: string;
  year: string;
}): Promise<string | null> {
  if (typeof document === 'undefined') return null;
  const loadImg = (src: string) =>
    new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  const [qrImg, logoImg] = await Promise.all([
    loadImg(params.qrDataUrl),
    loadImg('/assets/brand/komanavi-logo.png'),
  ]);
  if (!qrImg) return null;

  const W = 900;
  const H = 1140;
  const canvas = document.createElement('canvas');
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(2, 2);

  // Flat solid canvas background (no gradients)
  ctx.fillStyle = '#F2F4F6';
  ctx.fillRect(0, 0, W, H);

  const cardX = 72;
  const cardY = 104;
  const cardW = W - 144;
  const cardH = 884;
  const r = 44;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, r);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();

  const qrSize = 520;
  const qrX = (W - qrSize) / 2;
  const qrY = 188;
  ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);

  if (logoImg) {
    const logoSize = 96;
    const lx = (W - logoSize) / 2;
    const ly = qrY + (qrSize - logoSize) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(lx - 8, ly - 8, logoSize + 16, logoSize + 16, 24);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(lx, ly, logoSize, logoSize, 18);
    ctx.clip();
    ctx.drawImage(logoImg, lx, ly, logoSize, logoSize);
    ctx.restore();
  }

  ctx.fillStyle = '#191F28';
  ctx.textAlign = 'center';
  ctx.font = '700 44px system-ui, -apple-system, sans-serif';
  ctx.fillText(`@${(params.nickname || 'guest').replace(/^@/, '')}`, W / 2, 810);

  ctx.fillStyle = '#6B7684';
  ctx.font = '500 26px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${params.uni} · ${params.faculty} ${params.year}`.trim(), W / 2, 864);

  ctx.fillStyle = '#8B95A1';
  ctx.font = '700 24px system-ui, -apple-system, sans-serif';
  ctx.fillText('コマナビ', W / 2, 1060);

  return canvas.toDataURL('image/png');
}

export function MyPageOverlay(props: MyPageOverlayProps) {
  const { focusSection, onClearFocusSection } = props;
  const clearFocusSectionRef = useRef(onClearFocusSection);
  clearFocusSectionRef.current = onClearFocusSection;
  const [nickDraft, setNickDraft] = useState(props.nickname);
  const [nicknameSaving, setNicknameSaving] = useState(false);
  const [nicknameSaveResult, setNicknameSaveResult] = useState('');
  const [photoUploadError, setPhotoUploadError] = useState<string | null>(null);
  useEffect(() => setNickDraft(props.nickname), [props.nickname]);
  const [byokDraft, setByokDraft] = useState(props.byokGeminiKey);
  useEffect(() => setByokDraft(props.byokGeminiKey), [props.byokGeminiKey]);
  const [byokSavedMsg, setByokSavedMsg] = useState<string | null>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteAccountBusy, setDeleteAccountBusy] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);
  const [showQrModal, setShowQrModal] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrCameraOn, setQrCameraOn] = useState(false);
  const [qrLinkBoxOpen, setQrLinkBoxOpen] = useState(false);
  const [qrLinkInput, setQrLinkInput] = useState('');
  const [qrScanStatus, setQrScanStatus] = useState<string | null>(null);
  const qrVideoRef = useRef<HTMLVideoElement | null>(null);
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [avatarLightboxOpen, setAvatarLightboxOpen] = useState(false);
  const [supportCategory, setSupportCategory] = useState<'bug' | 'feature' | 'account' | 'other'>('bug');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportSubject, setSupportSubject] = useState('');
  const [supportDetail, setSupportDetail] = useState('');
  const [supportDone, setSupportDone] = useState<string | null>(null);
  const [highlightByok, setHighlightByok] = useState(false);
  const byokSectionRef = useRef<HTMLDivElement | null>(null);

  const [cacheClearedNotice, setCacheClearedNotice] = useState(false);
  const [showPushSettings, setShowPushSettings] = useState(false);

  useOverlayLock(confirmLogout, () => setConfirmLogout(false));
  useOverlayLock(confirmDelete, () => setConfirmDelete(false));
  useOverlayLock(showPushSettings, () => setShowPushSettings(false));
  useOverlayLock(showQrModal, () => {
    setQrCameraOn(false);
    setQrLinkBoxOpen(false);
    setShowQrModal(false);
  });
  useOverlayLock(showQrModal && qrCameraOn, () => setQrCameraOn(false));
  useOverlayLock(showSupportModal, () => setShowSupportModal(false));
  useOverlayLock(avatarLightboxOpen, () => setAvatarLightboxOpen(false));

  const inviteUrl = buildInviteLinkUrl({
    nickname: props.nickname || 'コマナビ生',
    doodleIdx: props.doodleIdx,
    uni: props.uni,
    faculty: props.faculty || '',
  });

  useEffect(() => {
    if (!showQrModal) return;
    let cancelled = false;
    void QRCode.toDataURL(inviteUrl, {
      width: 1080,
      margin: 1,
      errorCorrectionLevel: 'H',
      color: { dark: '#191F28', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [showQrModal, inviteUrl]);

  useEffect(() => {
    if (!qrCameraOn || !showQrModal) return;
    let disposed = false;
    let stream: MediaStream | null = null;
    let rafId = 0;

    const startScan = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setQrScanStatus('カメラでスキャンできません。「画像から読み取る」を使ってください');
          setQrCameraOn(false);
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (disposed || !qrVideoRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        qrVideoRef.current.srcObject = stream;
        await qrVideoRef.current.play();
        if (disposed) return;

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });

        const tick = () => {
          if (disposed) return;
          const v = qrVideoRef.current;
          if (v && v.readyState >= 2 && v.videoWidth > 0 && ctx) {
            canvas.width = v.videoWidth;
            canvas.height = v.videoHeight;
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const decoded = jsQR(imgData.data, imgData.width, imgData.height);
            if (decoded?.data) {
              const parsed = parseFriendInvitePayload(decoded.data);
              if (parsed) {
                setQrCameraOn(false);
                props.onQrFriendAdded(parsed);
                setQrScanStatus(`✓ ${parsed.name}さんを友だち追加しました`);
                setShowQrModal(false);
                return;
              }
            }
          }
          rafId = window.requestAnimationFrame(tick);
        };
        rafId = window.requestAnimationFrame(tick);
      } catch {
        if (disposed) return;
        setQrScanStatus('カメラを起動できません。権限を確認するか「画像から読み取る」を使ってください');
        setQrCameraOn(false);
      }
    };

    void startScan();
    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qrCameraOn, showQrModal]);

  useEffect(() => {
    if (focusSection === 'support') {
      setHighlightByok(false);
      setSupportDone(null);
      const t = setTimeout(() => {
        setShowSupportModal(true);
        clearFocusSectionRef.current?.();
      }, 120);
      return () => clearTimeout(t);
    }
    if (focusSection !== 'byok') {
      setHighlightByok(false);
      return;
    }
    const t = setTimeout(() => {
      byokSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setHighlightByok(true);
    }, 120);
    const t2 = setTimeout(() => {
      setHighlightByok(false);
      clearFocusSectionRef.current?.();
    }, 3000);
    return () => {
      clearTimeout(t);
      clearTimeout(t2);
    };
  }, [focusSection]);

  const facultyOptions = Array.from(
    new Set([props.faculty, ...getFacultiesForUniversity(props.uni)].filter(Boolean))
  );
  const baseYearOptions = getGradeLabelsForUni(props.uni, props.faculty);
  const yearOptions =
    props.year && !baseYearOptions.includes(props.year)
      ? [...baseYearOptions, props.year]
      : baseYearOptions;

  const info = UNIS[props.uni] ?? UNIS['立命館大学'];
  const verifiedEmail = props.email.trim();
  const effectiveSupportEmail = verifiedEmail || supportEmail.trim();
  const curDoodle = DOODLE_LIST[props.doodleIdx] ?? DOODLE_LIST[0];

  const myPageCampusName = props.campusName || '';
  const myPageRadiusMeters: MapRadiusMeters = props.radiusMeters ?? 500;
  const myPageRadiusLabel = formatLocationRadiusLabel(myPageRadiusMeters);
  const effectiveSharingDisplay = props.sharingDisplay ?? props.permLocation;
  const timed = useTimedLocationShareController({
    uni: props.uni,
    userId: props.userId || verifiedEmail || 'local-student',
    isGuest: props.isGuest,
    nickname: props.nickname,
    doodleIdx: props.doodleIdx,
    campusName: myPageCampusName,
    centerLat: props.campusCenter?.[0] ?? null,
    centerLng: props.campusCenter?.[1] ?? null,
    radiusMeters: myPageRadiusMeters,
    locationSharing: props.permLocation,
    sharingDisplay: effectiveSharingDisplay,
    onToggleLocation: props.onToggleLocation,
    onSetLocationSharing: props.onSetLocationSharing,
    onRequireAuthGate: props.onRequireAuthGate,
  });

  useSystemBarOverride(
    true,
    { topColor: '#F2F4F6', bottomColor: '#F2F4F6' },
    { topColor: '#141720', bottomColor: '#141720' }
  );

  useSystemBarOverride(
    showQrModal,
    qrCameraOn
      ? { topColor: '#191F28', bottomColor: '#191F28', dark: true }
      : { topColor: '#F2F4F6', bottomColor: '#F2F4F6', dark: false },
    qrCameraOn
      ? { topColor: '#191F28', bottomColor: '#191F28', dark: true }
      : { topColor: '#F2F4F6', bottomColor: '#F2F4F6', dark: false }
  );

  const {
    imagePreviewTask,
    openImagePreview,
    closeImagePreview,
    confirmImagePreview,
  } = useImageUploadPreview((msg) => setPhotoUploadError(msg));

  const handleDecodeQrImageFile = async (file: File, fromCamera: boolean) => {
    try {
      const renderable = await prepareBrowserRenderableImageFile(file);
      const bmpUrl = URL.createObjectURL(renderable);
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 960;
          const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
          const w = Math.max(1, Math.round(img.naturalWidth * scale));
          const h = Math.max(1, Math.round(img.naturalHeight * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            setQrScanStatus('画像を解析できませんでした');
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          const data = ctx.getImageData(0, 0, w, h);
          const decoded = jsQR(data.data, w, h);
          if (decoded?.data) {
            const parsed = parseFriendInvitePayload(decoded.data);
            if (parsed) {
              if (fromCamera) setQrCameraOn(false);
              props.onQrFriendAdded(parsed);
              setQrScanStatus(`${parsed.name}さんを友だち追加しました`);
              setShowQrModal(false);
              return;
            }
            if (fromCamera) setQrCameraOn(false);
            setQrLinkBoxOpen(true);
            setQrLinkInput(decoded.data);
            setQrScanStatus('招待リンクを確認してください');
            return;
          }
          setQrScanStatus('QRコードを検出できませんでした');
        } finally {
          URL.revokeObjectURL(bmpUrl);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(bmpUrl);
        setQrScanStatus('画像ファイルを読み込めませんでした');
      };
      img.src = bmpUrl;
    } catch {
      setQrScanStatus('画像の解析中にエラーが発生しました');
    }
  };

  const handlePhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const pickedFile = e.target.files?.[0];
    e.target.value = '';
    if (!pickedFile) return;
    setPhotoUploadError(null);
    void openImagePreview(
      pickedFile,
      async (edited) => {
        const file = edited[0] ?? pickedFile;
        const avatarDataUrl = await processImageForUpload(file, 'avatar', 'standard')
          .then((res) => blobToDataUrl(res.blob))
          .catch(() => compressImageFileToDataUrl(file, 800).catch(() => ''));
        if (avatarDataUrl) {
          props.onUploadPhoto(avatarDataUrl);
          return;
        }
        setPhotoUploadError('画像の読み込みに失敗しました。別の画像をお試しください');
      },
      {
        title: 'プロフィール写真の調整',
        defaultAspect: '1:1',
        allowAspectPresets: ['1:1', 'original'],
        defaultMaxSide: 800,
        maxSideCap: 800,
        circleMask: true,
      }
    );
  };

  return (
    <div className="absolute inset-0 z-40 w-full min-w-0 max-w-full overflow-x-hidden box-border pt-[var(--sat)] bg-[var(--kn-bg)] flex flex-col anim-slide">
      <AppHeader
        variant="canvas"
        title="マイページ"
        left={
          <button
            type="button"
            onClick={props.onClose}
            aria-label="閉じる"
            className="relative w-[22px] h-[22px] shrink-0 inline-flex items-center justify-center rounded-full text-[var(--kn-text-primary)] before:absolute before:inset-x-0 before:top-1/2 before:h-11 before:-translate-y-1/2 smooth-tap"
          >
            <AppIcon name="chevronLeft" className="w-4 h-4" />
          </button>
        }
      />

      <div className="flex-1 w-full min-w-0 max-w-full min-h-0 overflow-x-hidden overflow-y-auto box-border no-scrollbar px-4 pt-1 pb-5 space-y-3.5 safe-sheet-pb">
        {!props.isGuest && props.verificationTier === 'provisional_freshman' && props.onOpenAcJpUpgrade && (
          <ProvisionalUpgradeBanner
            provisionalStatus={props.provisionalStatus}
            readOnly={props.provisionalReadOnly}
            onClick={() => props.onOpenAcJpUpgrade?.()}
          />
        )}
        {/* Profile Student ID Hero Card (Toss Aurora + Crisp White Form Section) */}
        <div className="kn-section-card w-full min-w-0 max-w-full box-border overflow-hidden !p-0">
          <div className="kn-toss-credit-card p-4">
            <div className="flex items-center gap-3.5">
              <button
                type="button"
                onClick={() => setAvatarLightboxOpen(true)}
                aria-label="プロフィール写真を大きく表示"
                className="relative rounded-full shrink-0 cursor-pointer smooth-tap ring-2 ring-white/45 shadow-[0_6px_16px_rgba(25,31,40,0.18)] focus-visible:outline-white"
              >
                <UserAvatar doodleIdx={props.doodleIdx} customPhotoUrl={props.customPhotoUrl} sizeClass="w-16 h-16 shrink-0" />
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[18px] font-extrabold tracking-[-0.02em] text-white truncate">
                    {props.isGuest ? props.nickname || 'ゲストユーザー' : props.nickname || '未設定'}
                  </span>
                  {props.isGuest ? (
                    <span className="px-2 py-0.5 rounded-full bg-white/20 text-[11px] font-bold text-white shrink-0">
                      端末に保存中
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-white/20 text-[11px] font-bold text-white shrink-0">
                      {props.verificationTier === 'provisional_freshman'
                        ? '2027新入生(仮)'
                        : props.accountRoleMode === 'obog'
                          ? 'OB/OG'
                          : '在学認証済'}
                    </span>
                  )}
                  {!props.isGuest && Boolean(props.isAdminUser) && (
                    <span className="px-2 py-0.5 rounded-full bg-white/25 text-[11px] font-bold text-white shrink-0">
                      マスター全大学
                    </span>
                  )}
                </div>
                <div className="text-[12px] font-medium text-white/90 mt-0.5 truncate">
                  {props.uni} · {props.faculty || '全学部'} {props.year}
                </div>
                <div className="mt-1 flex items-center gap-2 flex-wrap">
                  <span className="font-num text-[11px] text-white/80 truncate">
                    {props.isGuest ? 'ゲストモード' : (verifiedEmail || '未設定')}
                  </span>
                  {!props.isGuest && (() => {
                    const rp = computeCampusRankProfile(props.exp, props.uni, props.peerDriftPts ?? 0);
                    return (
                      <button
                        type="button"
                        onClick={props.onOpenRank}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/20 hover:bg-white/30 text-[11px] font-bold text-white font-num shrink-0 smooth-tap"
                      >
                        <span>Lv.{rp.current.lv} {rp.current.label}</span>
                        <span>›</span>
                      </button>
                    );
                  })()}
                </div>
                {!props.isGuest && props.syncStatusLabel && (
                  <div className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-white/85">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        (props.pendingSyncCount ?? 0) > 0
                          ? 'bg-[#FDE047] kn-live-breathe'
                          : props.isRemoteSynced
                            ? 'bg-[#6EE7B7]'
                            : 'bg-[#FDE047]'
                      }`}
                    />
                    <span>
                      {(props.pendingSyncCount ?? 0) > 0
                        ? `未送信キュー ${props.pendingSyncCount}件（自動同期）`
                        : props.syncStatusLabel}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 w-full min-w-0">
              <label className="h-9 px-2 rounded-xl bg-white text-[#1B64DA] hover:bg-white/90 text-[12px] font-bold flex items-center justify-center gap-1 cursor-pointer shadow-xs smooth-tap">
                <AppIcon name="camera" className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">写真変更</span>
                <input type="file" accept={UNIVERSAL_IMAGE_ACCEPT} className="hidden" onChange={handlePhotoFile} />
              </label>
              <button
                type="button"
                onClick={() => {
                  setQrScanStatus(null);
                  setQrLinkBoxOpen(false);
                  setShowQrModal(true);
                }}
                className="kn-toss-credit-subtile h-9 px-2 rounded-xl hover:bg-white/25 text-white text-[12px] font-bold flex items-center justify-center gap-1 smooth-tap"
              >
                <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="3" width="7" height="7" rx="1" />
                  <rect x="14" y="3" width="7" height="7" rx="1" />
                  <rect x="3" y="14" width="7" height="7" rx="1" />
                  <path d="M14 14h3v3h-3zM20 14v3M14 20h6" />
                </svg>
                <span className="truncate">マイQR</span>
              </button>
              <button
                type="button"
                onClick={props.onRollRandomDoodle}
                className="kn-toss-credit-subtile h-9 px-2 rounded-xl hover:bg-white/25 text-white text-[12px] font-bold flex items-center justify-center gap-1 smooth-tap"
              >
                <AppIcon name="sparkles" className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">ランダム</span>
              </button>
            </div>
          </div>

          <div className="p-4 space-y-2.5 bg-[var(--kn-surface)]">
          {props.customPhotoUrl && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={props.onRemovePhoto}
                className="text-[12px] font-semibold text-[var(--kn-text-muted)] hover:text-[var(--kn-status-danger)] px-1.5 py-0.5 rounded-lg transition-colors smooth-tap"
              >
                プロフィール写真を削除
              </button>
            </div>
          )}
          {photoUploadError && (
            <p role="alert" className="text-[11px] font-semibold text-[var(--kn-status-danger)]">
              {photoUploadError}
            </p>
          )}

          <div className="space-y-2.5">
            <form onSubmit={async (event) => {
              event.preventDefault();
              const cleanName = nickDraft.trim();
              if (!cleanName || nicknameSaving) return;
              setNicknameSaving(true);
              setNicknameSaveResult('');
              try {
                await props.onSaveNickname(cleanName);
                setNickDraft(cleanName);
                setNicknameSaveResult('ニックネームを保存しました');
              } catch (error) {
                setNicknameSaveResult(error instanceof Error ? error.message : '保存できませんでした。もう一度お試しください');
              } finally {
                setNicknameSaving(false);
              }
            }} className="w-full min-w-0 max-w-full space-y-1.5">
              <label htmlFor="my-page-nickname" className="block text-[11px] font-semibold text-[var(--kn-text-secondary)]">ニックネーム</label>
              <div className="flex w-full min-w-0 max-w-full items-center gap-2">
                <input id="my-page-nickname" type="text" maxLength={12} autoComplete="nickname" enterKeyHint="done"
                  value={nickDraft} disabled={nicknameSaving}
                  onChange={(event) => { setNickDraft(event.target.value); setNicknameSaveResult(''); }}
                  className="flex-1 w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-2xl px-3.5 py-2 text-[13px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]" />
                <button type="submit" disabled={!nickDraft.trim() || nicknameSaving} aria-busy={nicknameSaving}
                  className="px-3.5 py-2 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-semibold shrink-0 disabled:opacity-40 smooth-tap">
                  {nicknameSaving ? '保存中' : '保存'}
                </button>
              </div>
              {nicknameSaveResult && <p role="status" className="text-[11px] text-[var(--kn-text-secondary)] [overflow-wrap:anywhere]">{nicknameSaveResult}</p>}
            </form>

            <div className="grid w-full min-w-0 max-w-full grid-cols-2 gap-2">
              <div className="min-w-0 max-w-full">
                <label className="block text-[11px] font-semibold text-[var(--kn-text-secondary)] mb-1">学部</label>
                <select
                  value={props.faculty}
                  onChange={(e) => props.onChangeFaculty?.(e.target.value)}
                  className="w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-xl px-2.5 py-1.5 text-[12px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
                >
                  <option value="">選択</option>
                  {facultyOptions.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0 max-w-full">
                <label className="block text-[11px] font-semibold text-[var(--kn-text-secondary)] mb-1">学年</label>
                <select
                  value={props.year}
                  onChange={(e) => {
                    if (!e.target.value.trim()) return;
                    props.onChangeYear?.(e.target.value);
                  }}
                  className="w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-xl px-2.5 py-1.5 text-[12px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
                >
                  <option value="" disabled={Boolean(props.year)}>選択</option>
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {props.isGuest && props.onChangeGuestProfileMeta && (
              <div className="pt-2 border-t border-[var(--kn-border-subtle)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[var(--kn-text-primary)]">
                    所属大学・入学年度
                  </span>
                </div>
                <div className="grid w-full min-w-0 max-w-full grid-cols-2 gap-2">
                  <select
                    aria-label="所属大学"
                    value={props.uni}
                    onChange={(e) => {
                      const nextUni = e.target.value as UniversityName;
                      const yrNum = props.guestAdmissionYear ?? 2026;
                      props.onChangeGuestProfileMeta?.(
                        nextUni,
                        yrNum,
                        deriveGradeFromAdmissionYear(yrNum, nextUni, undefined, props.faculty)
                      );
                    }}
                    className="w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-xl px-2.5 py-1.5 text-[12px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
                  >
                    {UNIVERSITIES.map((u) => (
                      <option key={u.id} value={u.name}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="入学年度"
                    value={String(props.guestAdmissionYear ?? 2026)}
                    onChange={(e) => {
                      const yrNum = Number(e.target.value) || 2026;
                      props.onChangeGuestProfileMeta?.(
                        props.uni,
                        yrNum,
                        deriveGradeFromAdmissionYear(yrNum, props.uni, undefined, props.faculty)
                      );
                    }}
                    className="w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-xl px-2.5 py-1.5 text-[12px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
                  >
                    {ADMISSION_YEAR_OPTIONS.map((yr) => (
                      <option key={yr} value={String(yr)}>
                        {yr}年度入学
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>
          </div>
        </div>

        {/* AI API Integration Card */}
        <div
          ref={byokSectionRef}
          className={`kn-section-card w-full min-w-0 max-w-full box-border p-4 space-y-2.5 transition-shadow ${
            highlightByok ? 'ring-2 ring-[#191F28]/20' : ''
          }`}
        >
          <div>
            <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">マイAI API 連携</div>
          </div>
          <div className="grid w-full min-w-0 max-w-full grid-cols-2 gap-1.5">
            {([
              { id: 'gemini' as const, label: 'Google Gemini' },
              { id: 'openai' as const, label: 'ChatGPT · OpenAI' },
            ]).map((prov) => {
              const active = (props.byokAiProvider ?? 'gemini') === prov.id;
              return (
                <button
                  key={prov.id}
                  type="button"
                  onClick={() => props.onChangeByokProvider?.(prov.id)}
                  className={`w-full min-w-0 max-w-full shrink-0 py-2 px-2 rounded-xl text-[12px] font-bold transition ${
                    active
                      ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                      : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                  }`}
                >
                  {prov.label}
                </button>
              );
            })}
          </div>
          {(props.byokAiProvider ?? 'gemini') === 'gemini' && (
            <a
              href={GEMINI_FREE_KEY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-w-0 max-w-full py-2 px-3 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] active:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[12px] font-semibold flex items-center justify-between smooth-tap"
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">Gemini APIキーを取得（Google AI Studio）</span>
              <span className="shrink-0">↗</span>
            </a>
          )}
          <div className="flex w-full min-w-0 max-w-full items-center gap-2">
            <input
              type="password"
              value={byokDraft}
              onChange={(e) => {
                setByokDraft(e.target.value);
                if (byokSavedMsg) setByokSavedMsg(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const next = byokDraft.trim();
                  props.onSaveByokGeminiKey(next);
                  setByokSavedMsg(next ? 'APIキーを保存しました' : 'APIキーを削除しました');
                }
              }}
              placeholder={(props.byokAiProvider ?? 'gemini') === 'openai' ? 'sk-... OpenAI APIキー' : 'AIza... / AQ.... Gemini APIキー'}
              className="flex-1 w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-xl px-3 py-2 text-[12px] font-num text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
            />
            <button
              type="button"
              onClick={() => {
                const next = byokDraft.trim();
                props.onSaveByokGeminiKey(next);
                setByokSavedMsg(next ? 'APIキーを保存しました' : 'APIキーを削除しました');
              }}
              className="px-3.5 py-2 rounded-xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 smooth-tap"
            >
              保存
            </button>
          </div>
          {byokSavedMsg && (
            <div className="text-[11px] font-semibold text-[#03B26C]">
              {byokSavedMsg}
            </div>
          )}
        </div>

        {/* Doodle Avatars */}
        <div className="kn-section-card w-full min-w-0 max-w-full box-border p-4">
          <div className="flex w-full min-w-0 max-w-full items-center justify-between gap-2 mb-2.5">
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">イラストアイコン · No.01〜No.35</div>
              <div className="text-[11px] text-[var(--kn-text-secondary)]">
                現在: {props.customPhotoUrl ? 'アップロード写真' : `No.${curDoodle.no} ${curDoodle.name}`}
              </div>
            </div>
            <button
              type="button"
              onClick={props.onRollRandomDoodle}
              className="shrink-0 px-2 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] active:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-primary)] smooth-tap"
            >
              ランダム切替
            </button>
          </div>
          <div className="w-full min-w-0 max-w-full max-h-[210px] overflow-x-hidden overflow-y-auto no-scrollbar pr-0.5">
            <div className="grid w-full min-w-0 max-w-full grid-cols-5 gap-1.5">
              {DOODLE_LIST.map((d, idx) => {
                const isSel = !props.customPhotoUrl && props.doodleIdx === idx;
                return (
                  <button
                    key={d.no}
                    type="button"
                    onClick={() => props.onSelectDoodle(idx)}
                    className={`w-full min-w-0 max-w-full p-1 rounded-xl border flex flex-col items-center transition-colors ${
                      isSel
                        ? 'border-[var(--kn-brand)] border-[1.5px] bg-[var(--kn-surface)]'
                        : 'border-transparent bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] active:bg-[var(--kn-surface-hover)]'
                    }`}
                  >
                    <UserAvatar doodleIdx={idx} sizeClass="w-9 h-9" />
                    <span className={`font-num text-[11px] mt-0.5 ${isSel ? 'font-bold text-[var(--kn-text-primary)]' : 'text-[var(--kn-text-secondary)]'}`}>
                      No.{d.no}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <ReviewBoostBanner status={loadLocalReviewRewardStatus()} />

        {/* Settings Grouped List */}
        <div className="space-y-2">
          <div className="px-1 text-[12px] font-bold tracking-wide text-[var(--kn-text-secondary)]">設定</div>
          <div className="kn-section-card w-full min-w-0 max-w-full box-border divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
            {FIRST_RELEASE_FEATURE_FLAGS.enableRealtimeLocation && <div className="px-4 py-3.5 flex items-center justify-between gap-3 min-w-0">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--kn-text-primary)] min-w-0">
                  <span className="truncate">近くの友だちへの位置共有</span>
                  {!props.isGuest && effectiveSharingDisplay && <span className="w-1.5 h-1.5 rounded-full bg-[#03B26C] shrink-0" />}
                  {!props.isGuest && effectiveSharingDisplay && timed.timedShareActive && timed.timedStatus && (
                    <button
                      type="button"
                      onClick={() => timed.setTimedControlOpen(true)}
                      className="px-2 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-primary)] inline-flex items-center gap-1 shrink-0 smooth-tap"
                    >
                      <span className="font-num">
                        {formatTimedLocationRemaining(timed.timedStatus.expiresAtMs, timed.timedTickNow)}
                      </span>
                    </button>
                  )}
                </div>
                {!props.isGuest && effectiveSharingDisplay && timed.timedShareActive && timed.timedStatus && (
                  <div className="text-[11px] text-[var(--kn-text-secondary)] leading-snug break-words">
                    {myPageCampusName}周辺 · {formatTimedLocationRemaining(timed.timedStatus.expiresAtMs, timed.timedTickNow)}
                  </div>
                )}
              </div>
              <SettingsToggleSwitch
                checked={props.isGuest ? false : effectiveSharingDisplay}
                disabled={Boolean(props.sharingPending) || timed.timedStarting}
                label="近くの友だちへの位置共有"
                onToggle={timed.handleLocationSwitchPress}
              />
            </div>}
            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">画像キャッシュ</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  clearPrivateChatMediaUrlCache();
                  setCacheClearedNotice(true);
                  window.setTimeout(() => setCacheClearedNotice(false), 2200);
                }}
                className="px-3 py-1.5 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] shrink-0 smooth-tap"
              >
                {cacheClearedNotice ? '削除済' : '削除'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowPushSettings(true)}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors"
            >
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">プッシュ通知</div>
                <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                  学事・学食・バス・図書館・1限リマインド
                </div>
              </div>
              <span className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`text-[12px] font-semibold ${
                    props.permPush ? 'text-[var(--kn-status-success)]' : 'text-[var(--kn-text-secondary)]'
                  }`}
                >
                  {props.permPush ? 'ON' : 'OFF'}
                </span>
                <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
              </span>
            </button>
            {props.onToggleStorage && (
              <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">写真・ファイルアクセス</div>
                <SettingsToggleSwitch
                  checked={Boolean(props.permStorage)}
                  label="写真・ファイルアクセス"
                  onToggle={props.onToggleStorage}
                />
              </div>
            )}
            {props.onToggleCamera && (
              <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">カメラアクセス</div>
                <SettingsToggleSwitch
                  checked={Boolean(props.permCamera)}
                  label="カメラアクセス"
                  onToggle={props.onToggleCamera}
                />
              </div>
            )}
            {FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures && props.onToggleMicrophone && (
              <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">マイクアクセス</div>
                <SettingsToggleSwitch
                  checked={Boolean(props.permMicrophone)}
                  label="マイクアクセス"
                  onToggle={props.onToggleMicrophone}
                />
              </div>
            )}
            {props.onToggleCalendar && (
              <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">OSカレンダー連携</div>
                <SettingsToggleSwitch
                  checked={Boolean(props.permCalendar)}
                  label="OSカレンダー連携"
                  onToggle={props.onToggleCalendar}
                />
              </div>
            )}
          </div>
        </div>

        {/* Support & Account Section */}
        <div className="space-y-2">
          <div className="px-1 text-[12px] font-bold tracking-wide text-[var(--kn-text-secondary)]">サポート・アカウント</div>
          <div className="kn-section-card w-full min-w-0 max-w-full box-border divide-y divide-[var(--kn-border-subtle)] text-[13px] overflow-hidden">
            {!props.isGuest && Boolean(props.isAdminUser) && (
              <>
                {Capacitor.isNativePlatform() ? (
                  <button
                    type="button"
                    onClick={() => {
                      const adminUrl = buildAdminExternalUrl();
                      if (typeof window !== 'undefined') {
                        window.open(adminUrl, '_blank', 'noopener,noreferrer');
                      }
                    }}
                    className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors"
                  >
                    <div>
                      <div className="font-semibold text-[var(--kn-text-primary)]">管理コンソールを開く (Web)</div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)]">合格通知書検収・通報・お問い合わせ・全55大学管理（外部ブラウザ）</div>
                    </div>
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                  </button>
                ) : (
                  <a
                    href="/admin"
                    className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors"
                  >
                    <div>
                      <div className="font-semibold text-[var(--kn-text-primary)]">管理コンソールを開く (Web)</div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)]">合格通知書検収・通報・お問い合わせ・全55大学管理（/admin）</div>
                    </div>
                    <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                  </a>
                )}
                {props.onAdminChangeUni && (
                  <div className="px-4 py-3 flex items-center justify-between gap-3 bg-[var(--kn-surface-subtle)]">
                    <div className="min-w-0">
                      <div className="font-semibold text-[var(--kn-text-primary)] flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: getUniversitySchoolColor(props.uni) }}
                        />
                        <span>管理者プレビュー大学</span>
                      </div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)] truncate">全55大学を即時切替</div>
                    </div>
                    <select
                      aria-label="管理者プレビュー大学切替"
                      value={props.uni}
                      onChange={(e) => props.onAdminChangeUni?.(e.target.value as UniversityName)}
                      className="kn-input max-w-[165px] px-2.5 py-1.5 text-[12px] font-semibold rounded-xl"
                    >
                      {UNIVERSITIES.map((u) => (
                        <option key={u.id} value={u.name}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setSupportDone(null);
                setShowSupportModal(true);
              }}
              className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors"
            >
              <div>
                <div className="font-semibold text-[var(--kn-text-primary)]">お問い合わせ・バグ報告</div>
                <div className="text-[11px] text-[var(--kn-text-secondary)]">不具合報告・改善要望</div>
              </div>
              <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
            </button>
            {(props.onStartInteractiveTutorial || props.onReplayTutorial) && (
              <button
                type="button"
                onClick={() => (props.onStartInteractiveTutorial ?? props.onReplayTutorial)?.()}
                className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors"
              >
                <span className="font-semibold text-[var(--kn-text-primary)]">使い方ガイド</span>
                <span className="flex items-center gap-1.5">
                  {typeof props.tutorialCompletedCount === 'number' && typeof props.tutorialTotalCount === 'number' && (
                    <span className="font-num px-2 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]">
                      {props.tutorialCompletedCount} / {props.tutorialTotalCount}
                    </span>
                  )}
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                </span>
              </button>
            )}
            {props.onExportBackup && (
              <div className="px-4 py-3.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-[var(--kn-text-primary)]">データバックアップ</div>
                  <div className="text-[11px] text-[var(--kn-text-secondary)]">JSONで保存・復元</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={props.onExportBackup}
                    className="shrink-0 px-2 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] active:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-primary)] transition-colors smooth-tap"
                  >
                    書き出し
                  </button>
                  {props.onImportBackup && (
                    <label className="shrink-0 px-2 py-1 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-semibold cursor-pointer">
                      復元
                      <input
                        type="file"
                        accept=".json,application/json"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          const r = new FileReader();
                          r.onload = (ev) => {
                            if (typeof ev.target?.result === 'string') {
                              props.onImportBackup?.(ev.target.result);
                            }
                          };
                          r.readAsText(file);
                        }}
                      />
                    </label>
                  )}
                </div>
              </div>
            )}
            {props.onClearBlockedAuthors && (props.blockedAuthorsCount ?? 0) > 0 && (
              <button type="button" onClick={props.onClearBlockedAuthors} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors">
                <span className="font-medium text-[var(--kn-text-primary)]">ブロック中の投稿者を解除 · {props.blockedAuthorsCount}名</span>
                <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
              </button>
            )}
            <button type="button" onClick={() => props.onOpenLegalCenter?.('terms')} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors">
              <span className="font-medium text-[var(--kn-text-primary)]">利用規約</span>
              <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
            </button>
            <button type="button" onClick={() => props.onOpenLegalCenter?.('privacy')} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors">
              <span className="font-medium text-[var(--kn-text-primary)]">プライバシーポリシー</span>
              <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
            </button>
            <button type="button" onClick={() => props.onOpenLegalCenter?.('copyright')} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors">
              <span className="font-medium text-[var(--kn-text-primary)]">著作権・権利侵害申告</span>
              <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
            </button>
            <button type="button" onClick={() => props.onOpenLegalCenter?.('official')} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors">
              <span className="font-medium text-[var(--kn-text-primary)]">大学法人・公式アカウント案内</span>
              <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
            </button>
            <button type="button" onClick={() => setConfirmLogout(true)} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors">
              <span className="font-semibold text-[var(--kn-text-primary)]">ログアウト</span>
              <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
            </button>
            {!props.isGuest && (
              <button type="button" onClick={() => setConfirmDelete(true)} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors">
                <span className="font-semibold text-[var(--kn-status-danger)]">アカウント削除</span>
                <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-status-danger)] shrink-0" />
              </button>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmLogout}
        title="ログアウトしますか？"
        message="時間割やプロフィールは保持されます。"
        confirmLabel="ログアウトする"
        onCancel={() => setConfirmLogout(false)}
        onConfirm={() => {
          setConfirmLogout(false);
          props.onLogout();
        }}
      />

      {!props.isGuest && confirmDelete && (
        <div className="absolute inset-0 z-50">
          <div onClick={() => setConfirmDelete(false)} className="absolute inset-0 bg-[#191F28]/30" />
          <div className="absolute inset-x-5 top-1/2 -translate-y-1/2 bg-[var(--kn-surface)] rounded-[18px] p-5 border-0 shadow-[var(--kn-shadow-sheet)]">
            <h3 className="text-[15px] font-bold text-ink-primary">アカウントを削除しますか？</h3>
            <p className="text-[12px] text-[var(--kn-text-secondary)] mt-1.5 leading-relaxed">
              退会するとアカウントデータを削除し、画像・音声も順次削除されます。再登録は退会後<strong className="text-[#F04452] font-num">30日間</strong>できません。
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button onClick={() => setConfirmDelete(false)} className="py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] border-0 text-[12px] font-semibold text-ink-primary kn-press">
                キャンセル
              </button>
              <button
                disabled={deleteAccountBusy}
                onClick={async () => {
                  if (deleteAccountBusy) return;
                  setDeleteAccountBusy(true);
                  setDeleteAccountError(null);
                  try {
                    await props.onDeleteAccount();
                  } catch {
                    setDeleteAccountError('削除できませんでした。もう一度試してください');
                  } finally {
                    setDeleteAccountBusy(false);
                  }
                }}
                className="py-2.5 rounded-2xl bg-[#F04452] text-[#FFFFFF] text-[12px] font-semibold kn-press disabled:opacity-60"
              >
                {deleteAccountBusy ? '削除中…' : '完全削除する'}
              </button>
            </div>
            {deleteAccountError && <p role="alert" className="mt-2 text-[12px] text-[#F04452]">{deleteAccountError}</p>}
          </div>
        </div>
      )}

      {showQrModal && (
        <ModalPortal>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="マイQR"
            className={`absolute inset-0 z-[80] w-full h-full flex flex-col overflow-hidden anim-fade ${
              qrCameraOn ? 'bg-[#191F28] text-white' : 'bg-[#F2F4F6] text-[#191F28]'
            }`}
          >
            {qrCameraOn ? (
              <div className="relative flex-1 flex flex-col overflow-hidden bg-[#191F28]">
                <video ref={qrVideoRef} playsInline muted className="absolute inset-0 w-full h-full object-cover" />
                <div className="relative z-10 px-4 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pb-2 flex items-center justify-between">
                  <button
                    type="button"
                    aria-label="マイQRへ戻る"
                    onClick={() => setQrCameraOn(false)}
                    className="w-11 h-11 rounded-full bg-[#191F28]/70 text-white flex items-center justify-center smooth-tap"
                  >
                    <AppIcon name="chevronLeft" className="w-5 h-5" />
                  </button>
                  <span className="text-[15px] font-bold text-white">
                    QRスキャン
                  </span>
                  <button
                    type="button"
                    aria-label="マイQRを表示"
                    onClick={() => setQrCameraOn(false)}
                    className="w-11 h-11 rounded-full bg-white p-2 flex items-center justify-center smooth-tap"
                  >
                    {qrDataUrl ? (
                      <NextImage src={qrDataUrl} alt="マイQR" width={26} height={26} className="w-full h-full object-contain" />
                    ) : (
                      <AppIcon name="link" className="w-4 h-4 text-[#191F28]" />
                    )}
                  </button>
                </div>

                <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-8 pointer-events-none">
                  <div className="relative w-60 h-60">
                    <span className="absolute top-0 left-0 w-8 h-8 border-t-[3px] border-l-[3px] border-white rounded-tl-[12px]" />
                    <span className="absolute top-0 right-0 w-8 h-8 border-t-[3px] border-r-[3px] border-white rounded-tr-[12px]" />
                    <span className="absolute bottom-0 left-0 w-8 h-8 border-b-[3px] border-l-[3px] border-white rounded-bl-[12px]" />
                    <span className="absolute bottom-0 right-0 w-8 h-8 border-b-[3px] border-r-[3px] border-white rounded-br-[12px]" />
                  </div>
                  {qrScanStatus && (
                    <div className="mt-5 px-3.5 py-2 rounded-[12px] bg-[#191F28]/80 text-white text-[12px] font-medium text-center max-w-[260px]">
                      {qrScanStatus}
                    </div>
                  )}
                </div>

                <div className="relative z-10 px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] flex items-center justify-center">
                  <label className="h-11 px-5 rounded-[12px] bg-white text-[#191F28] text-[13px] font-bold cursor-pointer inline-flex items-center gap-2 smooth-tap">
                    <AppIcon name="image" className="w-4 h-4" />
                    <span>画像から読み取る</span>
                    <input
                      type="file"
                      accept={UNIVERSAL_IMAGE_ACCEPT}
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) void handleDecodeQrImageFile(file, true);
                      }}
                    />
                  </label>
                </div>
              </div>
            ) : (
              <div className="flex-1 min-h-0 flex flex-col">
                {/* Clean Fullscreen Native Header */}
                <div className="px-4 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pb-2 flex items-center justify-between shrink-0">
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={() => {
                      setQrCameraOn(false);
                      setQrLinkBoxOpen(false);
                      setShowQrModal(false);
                    }}
                    className="w-11 h-11 rounded-full bg-white text-[#191F28] flex items-center justify-center smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>

                  <h2 className="text-[16px] font-bold tracking-[-0.02em] text-[#191F28]">
                    マイQR
                  </h2>

                  <button
                    type="button"
                    aria-label="QRコードをスキャン"
                    onClick={() => {
                      setQrScanStatus(null);
                      setQrCameraOn(true);
                    }}
                    className="w-11 h-11 rounded-full bg-white text-[#191F28] flex items-center justify-center smooth-tap"
                  >
                    <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 7V5a2 2 0 0 1 2-2h2" />
                      <path d="M17 3h2a2 2 0 0 1 2 2v2" />
                      <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
                      <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
                      <rect x="7" y="7" width="4" height="4" rx="0.5" />
                      <rect x="13" y="7" width="4" height="4" rx="0.5" />
                      <rect x="7" y="13" width="4" height="4" rx="0.5" />
                      <path d="M13 13h4v4h-4z" />
                    </svg>
                  </button>
                </div>

                {/* Centered Clean Flat QR Stage */}
                <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 py-4 flex flex-col items-center justify-center">
                  <div className="w-full max-w-[336px] space-y-3">
                    <div className="rounded-[24px] bg-white px-6 pt-6 pb-7 flex flex-col items-center text-center">
                      <div className="flex items-center gap-2.5 mb-5 max-w-full">
                        <UserAvatar
                          doodleIdx={props.doodleIdx}
                          customPhotoUrl={props.customPhotoUrl}
                          sizeClass="w-10 h-10 shrink-0"
                        />
                        <div className="min-w-0 text-left">
                          <div className="text-[16px] font-bold tracking-[-0.02em] text-[#191F28] truncate">
                            {(props.nickname || 'guest').replace(/^@/, '')}
                          </div>
                          <div className="text-[12px] text-[#6B7684] truncate">
                            {props.uni}
                            {props.faculty ? ` · ${props.faculty}` : ''}
                            {props.year ? ` ${props.year}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="relative w-[224px] h-[224px] bg-white flex items-center justify-center">
                        {qrDataUrl ? (
                          <NextImage
                            src={qrDataUrl}
                            alt="マイQR"
                            width={224}
                            height={224}
                            unoptimized
                            className="w-full h-full object-contain block"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[12px] text-[#6B7684]">
                            読み込み中...
                          </div>
                        )}
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                          <div className="w-11 h-11 rounded-[12px] bg-white p-1 overflow-hidden flex items-center justify-center">
                            <NextImage
                              src="/assets/brand/komanavi-logo.png"
                              alt="コマナビ"
                              width={36}
                              height={36}
                              className="w-full h-full rounded-[8px] object-cover"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Flat 3-Action Row */}
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const pngUrl = qrDataUrl
                            ? await buildMyQrCardPngDataUrl({
                                qrDataUrl,
                                nickname: props.nickname || 'コマナビ生',
                                uni: props.uni,
                                faculty: props.faculty,
                                year: props.year,
                              })
                            : null;
                          if (pngUrl && isAndroidNativeApp()) {
                            await shareDataUrlNative({
                              dataUrl: pngUrl,
                              filename: 'komanavi_my_qr.png',
                              title: 'コマナビ マイQR',
                              text: inviteUrl,
                            });
                            setQrScanStatus('共有メニューを開きました');
                            return;
                          }
                          if (typeof navigator !== 'undefined' && navigator.share) {
                            try {
                              await navigator.share({
                                title: 'コマナビ マイQR',
                                text: `${props.nickname || 'コマナビ生'}さんと友だちになろう`,
                                url: inviteUrl,
                              });
                              return;
                            } catch {
                              // fallback to clipboard below
                            }
                          }
                          await navigator.clipboard?.writeText(inviteUrl).catch(() => undefined);
                          setQrScanStatus('招待リンクをコピーしました');
                        }}
                        className="rounded-[16px] bg-white py-3.5 px-2 flex flex-col items-center gap-1.5 text-[#191F28] smooth-tap"
                      >
                        <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <circle cx="18" cy="5" r="3" />
                          <circle cx="6" cy="12" r="3" />
                          <circle cx="18" cy="19" r="3" />
                          <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                          <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                        </svg>
                        <span className="text-[12px] font-semibold">共有</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(inviteUrl);
                            setQrScanStatus('招待リンクをコピーしました');
                          } catch {
                            setQrScanStatus('リンクのコピーに失敗しました');
                          }
                        }}
                        className="rounded-[16px] bg-white py-3.5 px-2 flex flex-col items-center gap-1.5 text-[#191F28] smooth-tap"
                      >
                        <AppIcon name="link" className="w-[18px] h-[18px]" />
                        <span className="text-[12px] font-semibold">リンクコピー</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          if (!qrDataUrl) return;
                          const pngUrl = await buildMyQrCardPngDataUrl({
                            qrDataUrl,
                            nickname: props.nickname || 'コマナビ生',
                            uni: props.uni,
                            faculty: props.faculty,
                            year: props.year,
                          });
                          const outUrl = pngUrl || qrDataUrl;
                          const saved = await saveMediaUrlFile({
                            url: outUrl,
                            filename: `komanavi_my_qr_${Date.now()}.png`,
                            mimeType: 'image/png',
                            showNativeToast: true,
                          });
                          setQrScanStatus(saved ? '画像を保存しました' : '画像を保存できませんでした');
                        }}
                        className="rounded-[16px] bg-white py-3.5 px-2 flex flex-col items-center gap-1.5 text-[#191F28] smooth-tap"
                      >
                        <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                          <polyline points="7 10 12 15 17 10" />
                          <line x1="12" y1="15" x2="12" y2="3" />
                        </svg>
                        <span className="text-[12px] font-semibold">保存</span>
                      </button>
                    </div>

                    {qrLinkBoxOpen && (
                      <div className="rounded-[16px] bg-white p-2.5 flex items-center gap-2 anim-fade">
                        <input
                          type="url"
                          value={qrLinkInput}
                          onChange={(e) => setQrLinkInput(e.target.value)}
                          placeholder="招待リンクを貼り付け"
                          className="flex-1 min-w-0 h-10 bg-[#F2F4F6] rounded-[12px] px-3 text-[13px] text-[#191F28] placeholder:text-[#8B95A1] outline-none focus:ring-1 focus:ring-[#191F28]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const parsed = parseFriendInvitePayload(qrLinkInput);
                            if (!parsed) {
                              setQrScanStatus('有効な招待リンクではありません');
                              return;
                            }
                            props.onQrFriendAdded(parsed);
                            setQrLinkInput('');
                            setQrLinkBoxOpen(false);
                            setShowQrModal(false);
                          }}
                          className="h-10 px-4 rounded-[12px] bg-[#191F28] text-white text-[13px] font-bold shrink-0 smooth-tap"
                        >
                          追加
                        </button>
                      </div>
                    )}

                    {qrScanStatus && (
                      <p role="status" aria-live="polite" className="text-[12px] font-medium text-[#4E5968] text-center pt-0.5">
                        {qrScanStatus}
                      </p>
                    )}
                  </div>
                </div>

                {/* Bottom Anchored Primary Scan CTA + Subtle Secondary Actions */}
                <div className="shrink-0 px-5 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] flex flex-col items-center">
                  <div className="w-full max-w-[336px] space-y-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setQrScanStatus(null);
                        setQrCameraOn(true);
                      }}
                      className="w-full h-12 rounded-[16px] bg-[#191F28] text-white text-[15px] font-bold flex items-center justify-center gap-2 smooth-tap"
                    >
                      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M3 7V5a2 2 0 0 1 2-2h2" />
                        <path d="M17 3h2a2 2 0 0 1 2 2v2" />
                        <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
                        <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
                        <rect x="7" y="7" width="4" height="4" rx="0.5" />
                        <rect x="13" y="7" width="4" height="4" rx="0.5" />
                        <rect x="7" y="13" width="4" height="4" rx="0.5" />
                        <path d="M13 13h4v4h-4z" />
                      </svg>
                      <span>QRコードをスキャン</span>
                    </button>

                    <div className="flex items-center justify-center gap-5 text-[12px] font-medium text-[#6B7684]">
                      <label className="cursor-pointer py-1 hover:text-[#191F28] transition-colors smooth-tap">
                        <span>画像から読み取る</span>
                        <input
                          type="file"
                          accept={UNIVERSAL_IMAGE_ACCEPT}
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (file) void handleDecodeQrImageFile(file, false);
                          }}
                        />
                      </label>
                      <span className="text-[#D1D6DB]">|</span>
                      <button
                        type="button"
                        onClick={() => {
                          setQrScanStatus(null);
                          setQrLinkBoxOpen((prev) => !prev);
                        }}
                        className="py-1 hover:text-[#191F28] transition-colors smooth-tap"
                      >
                        {qrLinkBoxOpen ? 'リンク入力を閉じる' : '招待リンクを入力'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </ModalPortal>
      )}

      {showSupportModal && (
        <div className="absolute inset-0 z-50 flex items-center justify-center p-5">
          <div onClick={() => setShowSupportModal(false)} className="absolute inset-0 bg-black/35" />
          <div className="relative w-full max-w-[360px] bg-[var(--kn-surface)] rounded-[18px] border-0 p-5 space-y-3 shadow-[var(--kn-shadow-sheet)] anim-pop">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-bold text-[var(--kn-text-primary)]">お問い合わせ・バグ報告</h3>
              <button
                type="button"
                aria-label="閉じる"
                onClick={() => setShowSupportModal(false)}
                className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 smooth-tap"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { id: 'bug' as const, label: '不具合' },
                { id: 'feature' as const, label: '要望' },
                { id: 'account' as const, label: '認証' },
                { id: 'other' as const, label: 'その他' },
              ].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSupportCategory(cat.id)}
                  className={`py-1.5 rounded-xl text-[11px] font-bold transition ${
                    supportCategory === cat.id
                      ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                      : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            {!verifiedEmail && (
              <input
                type="email"
                value={supportEmail}
                onChange={(e) => setSupportEmail(e.target.value)}
                placeholder="返信先メールアドレス"
                className="w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] rounded-xl px-3 py-2 text-[12px] text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
              />
            )}
            <input
              type="text"
              value={supportSubject}
              onChange={(e) => setSupportSubject(e.target.value)}
              placeholder="件名"
              className="w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] rounded-xl px-3 py-2 text-[12px] text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
            />
            <textarea
              rows={4}
              value={supportDetail}
              onChange={(e) => setSupportDetail(e.target.value)}
              placeholder="内容を入力"
              className="w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] rounded-xl px-3 py-2 text-[12px] text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] resize-none"
            />
            {supportDone && (
              <div className="p-2.5 rounded-xl bg-[#F0FAF6] border border-[#AEEFD5] text-[#027648] text-[11px] font-bold">
                {supportDone}
              </div>
            )}
            <button
              type="button"
              disabled={!supportSubject.trim() || !supportDetail.trim() || !effectiveSupportEmail}
              onClick={async () => {
                const sub = supportSubject;
                const det = supportDetail;
                const res = await submitSupportTicket({
                  uni: props.uni,
                  email: effectiveSupportEmail,
                  category: supportCategory,
                  subject: sub,
                  detail: det,
                });
                setSupportSubject('');
                setSupportDetail('');
                if (res.emailDispatched) {
                  setSupportDone('送信しました（support@komanavi.app へ転送済み）。');
                } else {
                  if (typeof window !== 'undefined') {
                    window.location.href = buildSupportMailtoHref(sub, det);
                  }
                  setSupportDone('保存しました。メールアプリから support@komanavi.app へそのまま送信できます。');
                }
              }}
              className="w-full py-2.5 rounded-xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[13px] font-bold disabled:opacity-40 smooth-tap"
            >
              運営へ送信する
            </button>
          </div>
        </div>
      )}

      {showPushSettings && (
        <div className="absolute inset-0 z-50 w-full min-w-0 max-w-full overflow-x-hidden box-border pt-[var(--sat)] bg-[var(--kn-bg)] flex flex-col anim-slide">
          <AppHeader
            variant="canvas"
            title="プッシュ通知"
            left={
              <button
                type="button"
                onClick={() => setShowPushSettings(false)}
                aria-label="戻る"
                className="relative w-[22px] h-[22px] shrink-0 inline-flex items-center justify-center rounded-full text-[var(--kn-text-primary)] before:absolute before:inset-x-0 before:top-1/2 before:h-11 before:-translate-y-1/2 smooth-tap"
              >
                <AppIcon name="chevronLeft" className="w-4 h-4" />
              </button>
            }
          />
          <div className="flex-1 w-full min-w-0 max-w-full min-h-0 overflow-x-hidden overflow-y-auto box-border no-scrollbar px-4 pt-1 pb-5 space-y-3.5 safe-sheet-pb">
            <div className="kn-section-card w-full min-w-0 max-w-full box-border overflow-hidden">
              <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">プッシュ通知</div>
                <SettingsToggleSwitch
                  checked={props.permPush}
                  label="プッシュ通知"
                  onToggle={props.onTogglePush}
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="px-1 text-[12px] font-bold tracking-wide text-[var(--kn-text-secondary)]">通知の種類</div>
              <div className="kn-section-card w-full min-w-0 max-w-full box-border divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                {props.onToggleAcademicNoticePush && (
                  <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">大学からのお知らせ</div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)]">休講・教室変更・履修・試験</div>
                    </div>
                    <SettingsToggleSwitch
                      checked={props.academicNoticePush !== false}
                      label="大学からのお知らせ"
                      onToggle={props.onToggleAcademicNoticePush}
                    />
                  </div>
                )}
                {props.onToggleConveniencePushKind && (
                  <>
                    {(
                      [
                        {
                          kind: 'cafeteria' as const,
                          emoji: '🍽️',
                          title: '学食メニュー通知',
                          desc: '生協食堂の日替わり・営業時間',
                        },
                        {
                          kind: 'academicCalendar' as const,
                          emoji: '📅',
                          title: '学年暦・学事日程通知',
                          desc: '授業開始・定期試験・休業予定',
                        },
                        {
                          kind: 'shuttle' as const,
                          emoji: '🚌',
                          title: 'シャトル・連絡バス通知',
                          desc: '運行区分・臨時ダイヤ・運休',
                        },
                        {
                          kind: 'campusLife' as const,
                          emoji: '📚',
                          title: '図書館・生活案内通知',
                          desc: '開館時間・休館・学内案内',
                        },
                      ] as const
                    ).map((item) => {
                      const convPrefs = props.conveniencePushPrefs ?? DEFAULT_CAMPUS_CONVENIENCE_PUSH_PREFS;
                      const checked = convPrefs[item.kind] !== false;
                      return (
                        <div key={item.kind} className="px-4 py-3.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-[13px] font-semibold text-[var(--kn-text-primary)] flex items-center gap-1.5">
                              <span aria-hidden="true" className="native-emoji text-[13px] leading-none">{item.emoji}</span>
                              <span>{item.title}</span>
                            </div>
                            <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5">{item.desc}</div>
                          </div>
                          <SettingsToggleSwitch
                            checked={checked}
                            label={item.title}
                            onToggle={() => props.onToggleConveniencePushKind?.(item.kind)}
                          />
                        </div>
                      );
                    })}
                  </>
                )}
                {props.onToggleFirstPeriodReminder && (
                  <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                    <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">1限 15分前リマインド</div>
                    <SettingsToggleSwitch
                      checked={Boolean(props.firstPeriodReminder)}
                      label="1限 15分前リマインド"
                      onToggle={props.onToggleFirstPeriodReminder}
                    />
                  </div>
                )}
                {IS_DEMO_SEED_ENABLED && props.onToggleAiLiveSim && (
                  <div className="px-4 py-3.5 flex items-center justify-between gap-3 bg-[#FFF9E7]/60">
                    <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--kn-text-primary)]">
                      <span>AIリアルタイム通知テスト</span>
                      <span className="px-1.5 py-0.5 kn-tag crayon-yellow-badge">
                        モック専用
                      </span>
                    </div>
                    <SettingsToggleSwitch
                      checked={Boolean(props.aiLiveSimEnabled)}
                      label="AIリアルタイム通知テスト"
                      onToggle={props.onToggleAiLiveSim}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {avatarLightboxOpen && (
        <ModalPortal>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="プロフィール写真の拡大表示"
            onClick={() => setAvatarLightboxOpen(false)}
            className="absolute inset-0 z-[80] bg-black/95 text-white flex flex-col justify-between anim-fade"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="px-4 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-2 flex items-center justify-between gap-2 shrink-0"
            >
              <span className="text-[13px] font-bold truncate">
                {props.nickname || 'プロフィール写真'}
              </span>
              <button
                type="button"
                aria-label="閉じる"
                onClick={() => setAvatarLightboxOpen(false)}
                className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center smooth-tap"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 flex items-center justify-center p-4">
              <ZoomablePhotoStage
                resetKey={props.customPhotoUrl ?? curDoodle.no}
                onVerticalDismissEnd={() => setAvatarLightboxOpen(false)}
              >
                {props.customPhotoUrl && !isDefaultDoodleAssetUrl(props.customPhotoUrl) ? (
                  <div className="relative max-w-[92vw] max-h-[82dvh] flex items-center justify-center pointer-events-none">
                    <CachedNativeImg
                      src={props.customPhotoUrl}
                      alt="プロフィール写真"
                      draggable={false}
                      className="max-w-full max-h-[82dvh] w-auto h-auto object-contain rounded-2xl shadow-2xl select-none"
                    />
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3 pointer-events-none">
                    <div className="w-[240px] h-[240px] sm:w-[280px] sm:h-[280px] rounded-full bg-[#FFFFFF] border-4 border-white/20 shadow-2xl flex items-center justify-center overflow-hidden p-5">
                      <NextImage
                        src={props.customPhotoUrl && isDefaultDoodleAssetUrl(props.customPhotoUrl) ? props.customPhotoUrl : `/assets/doodles/doodle_${curDoodle.no}.png`}
                        alt={`No.${curDoodle.no} ${curDoodle.name}`}
                        width={260}
                        height={260}
                        className="w-full h-full object-contain select-none"
                      />
                    </div>
                    <span className="px-3 py-1 kn-tag bg-white/15 text-white/90 text-[12px]">
                      No.{curDoodle.no} {curDoodle.name}
                    </span>
                  </div>
                )}
              </ZoomablePhotoStage>
            </div>
            <div className="pb-[max(1rem,env(safe-area-inset-bottom,0px))]" />
          </div>
        </ModalPortal>
      )}

      <TimedLocationShareModal
        open={timed.timedPickerOpen}
        campusLabel={myPageCampusName || 'キャンパス'}
        radiusLabel={myPageRadiusLabel}
        selectedDuration={timed.selectedDuration}
        onSelectDuration={timed.setSelectedDuration}
        starting={timed.timedStarting}
        onConfirm={(dur) => void timed.handleConfirmTimedShareStart(dur)}
        onClose={() => timed.setTimedPickerOpen(false)}
      />

      <TimedLocationControlPopup
        open={timed.timedControlOpen}
        campusLabel={myPageCampusName || 'キャンパス'}
        timedShareActive={timed.timedShareActive}
        timedStatus={timed.timedStatus}
        tickNow={timed.timedTickNow}
        onExtend={(dur) => void timed.handleExtendTimedShare(dur)}
        onStop={() => void timed.handleStopTimedShare()}
        onClose={() => timed.setTimedControlOpen(false)}
      />

      {imagePreviewTask && (
        <ImageUploadPreviewModal
          files={imagePreviewTask.files}
          options={imagePreviewTask.options}
          onConfirm={confirmImagePreview}
          onCancel={closeImagePreview}
        />
      )}
    </div>
  );
}
