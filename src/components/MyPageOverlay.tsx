'use client';

import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { showAppToast } from '@/lib/appToast';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { TabletFloatingWindow } from '@/components/layout/TabletFloatingWindow';
import { PhotoLightbox } from '@/components/PhotoLightbox';
import { compressImageFileToDataUrl } from '@/lib/timetableParser';
import { prepareEditedImageDataUrl } from '@/lib/media/mediaProcessing';
import { clearPrivateChatMediaUrlCache } from '@/lib/media/mediaUploadClient';
import { prepareBrowserRenderableImageFile } from '@/lib/media/imageFileSupport';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { useImageUploadPreview } from '@/hooks/useImageUploadPreview';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { prefersReducedMotion } from '@/lib/motionTokens';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import { DOODLE_LIST, RANK_POINT_UNIT, UNIS, computeCampusRankProfile } from '@/data/constants';
import { ProvisionalUpgradeBanner } from '@/components/AcJpUpgradeModal';
import { GEMINI_FREE_KEY_URL } from '@/lib/aiClient';
import { loadLocalReviewRewardStatus } from '@/lib/iapService';
import type { LegalDocTab } from '@/data/legalDocuments';
import { ReviewBoostBanner } from '@/components/ReviewBoostBanner';
import { isDefaultDoodleAssetUrl } from '@/components/UserAvatar';
import { MyPageDoodlePicker } from '@/components/MyPageProfileEditOverlay';
import { MyPageProfileHeader } from '@/components/MyPageProfileHeader';
import { AppIcon } from '@/components/AppIcon';
import {
  buildFriendInviteUrl,
  parseFriendInvitePayload as parseSharedFriendInvitePayload,
} from '@/lib/appUrl';
import {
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
import { MyPageSettingsOverlay } from '@/components/mypage/MyPageSettingsOverlay';
import { MyPageQrModal } from '@/components/mypage/MyPageQrModal';
import { MyPageSettingsSection } from '@/components/MyPageSettingsSection';
import { MyPageAccountSection } from '@/components/MyPageAccountSection';
import { MyPageSupportSection } from '@/components/mypage/MyPageSupportSection';
import {
  formatLocationRadiusLabel,
  useTimedLocationShareController,
} from '@/hooks/useTimedLocationShareController';
import {
  TimedLocationControlPopup,
  TimedLocationShareModal,
} from '@/components/map/TimedLocationShareModal';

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
    <ModalPortal>
    <div ref={swipe.overlayRef} className={getExpandableSheetOverlayClass(swipe.isFullscreen, 'z-[76]')}>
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
    </ModalPortal>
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
  onUploadPhoto: (dataUrl: string) => void | Promise<void>;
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
  const [byokDraft, setByokDraft] = useState(props.byokGeminiKey);
  useEffect(() => setByokDraft(props.byokGeminiKey), [props.byokGeminiKey]);
  const [showQrModal, setShowQrModal] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrCameraOn, setQrCameraOn] = useState(false);
  const [qrLinkBoxOpen, setQrLinkBoxOpen] = useState(false);
  const [qrLinkInput, setQrLinkInput] = useState('');
  const [qrScanStatus, setQrScanStatus] = useState<string | null>(null);
  const qrVideoRef = useRef<HTMLVideoElement | null>(null);
  const [avatarLightboxOpen, setAvatarLightboxOpen] = useState(false);
  const [highlightByok, setHighlightByok] = useState(false);
  const byokSectionRef = useRef<HTMLDivElement | null>(null);

  const [cacheClearedNotice, setCacheClearedNotice] = useState(false);
  const [showPushSettings, setShowPushSettings] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const exitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, []);

  const handleAnimatedClose = () => {
    if (isExiting) return;
    if (prefersReducedMotion()) {
      props.onClose();
      return;
    }
    setIsExiting(true);
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      props.onClose();
    }, 220);
  };

  useOverlayLock(showPushSettings, () => setShowPushSettings(false));
  useOverlayLock(showQrModal, () => {
    setQrCameraOn(false);
    setQrLinkBoxOpen(false);
    setShowQrModal(false);
  });
  useOverlayLock(showQrModal && qrCameraOn, () => setQrCameraOn(false));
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


  const verifiedEmail = props.email.trim();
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

  const {
    imagePreviewTask,
    openImagePreview,
    closeImagePreview,
    confirmImagePreview,
  } = useImageUploadPreview((msg) => showAppToast(msg, 'error'));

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
            showAppToast('画像を解析できませんでした', 'error');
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
          showAppToast('QRコードを検出できませんでした', 'error');
        } finally {
          URL.revokeObjectURL(bmpUrl);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(bmpUrl);
        setQrScanStatus('画像ファイルを読み込めませんでした');
        showAppToast('画像ファイルを読み込めませんでした', 'error');
      };
      img.src = bmpUrl;
    } catch {
      setQrScanStatus('画像の解析中にエラーが発生しました');
      showAppToast('画像の解析中にエラーが発生しました', 'error');
    }
  };


  const handlePhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const pickedFile = e.target.files?.[0];
    e.target.value = '';
    if (!pickedFile) return;
    void openImagePreview(
      pickedFile,
      async (edited) => {
        const file = edited[0] ?? pickedFile;
        const avatarDataUrl = await prepareEditedImageDataUrl(file, {
          purpose: 'avatar',
          maxDirectBytes: 122_880,
          fallback: () => compressImageFileToDataUrl(file, 800),
        });
        if (avatarDataUrl) {
          await props.onUploadPhoto(avatarDataUrl);
          return;
        }
        showAppToast('画像の読み込みに失敗しました。別の画像をお試しください', 'error');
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
    <ModalPortal>
    <TabletFloatingWindow
      zIndexClass="z-[74]"
      mobileBgClass="bg-[var(--kn-bg)]"
      onBackdropClick={handleAnimatedClose}
    >
      <div
        className={`relative w-full min-w-0 max-w-full h-full overflow-hidden box-border pt-[var(--sat)] lg:pt-0 bg-[var(--kn-bg)] lg:bg-[#FFFFFF] flex flex-col ${
          isExiting ? 'kn-detail-pop-out' : 'kn-post-page-in lg:animate-none'
        }`}
      >
      <AppHeader
        variant="canvas"
        title="マイページ"
        left={
          <button
            type="button"
            onClick={handleAnimatedClose}
            aria-label="閉じる"
            className="size-[44px] shrink-0 inline-flex items-center justify-center rounded-full text-[var(--kn-text-primary)] smooth-tap"
          >
            <AppIcon name="chevronLeft" className="w-4 h-4" />
          </button>
        }
      />

      <div className="flex-1 w-full min-w-0 max-w-full min-h-0 overflow-x-hidden overflow-y-auto box-border no-scrollbar px-4 pt-1 pb-5 safe-sheet-pb">
        <div className="w-full min-w-0 md:max-w-[820px] md:mx-auto space-y-4">
        {!props.isGuest && props.verificationTier === 'provisional_freshman' && props.onOpenAcJpUpgrade && (
          <ProvisionalUpgradeBanner
            provisionalStatus={props.provisionalStatus}
            readOnly={props.provisionalReadOnly}
            onClick={() => props.onOpenAcJpUpgrade?.()}
          />
        )}
        <MyPageProfileHeader
          userProfile={props}
          onEditProfile={props.onSaveNickname}
          onChangeFaculty={props.onChangeFaculty}
          onChangeYear={props.onChangeYear}
          onChangeGuestProfileMeta={props.onChangeGuestProfileMeta}
          onOpenRank={props.onOpenRank}
          onRollRandomDoodle={props.onRollRandomDoodle}
          onRemovePhoto={props.onRemovePhoto}
          onOpenAvatar={() => setAvatarLightboxOpen(true)}
          onOpenQr={() => {
            setQrScanStatus(null);
            setQrLinkBoxOpen(false);
            setShowQrModal(true);
          }}
          onPhotoFile={handlePhotoFile}
        />

        {/* Responsive 2-column settings grid on tablet portrait+ */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 md:gap-4 items-start">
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
                  className={`min-h-[44px] w-full min-w-0 max-w-full shrink-0 py-2 px-2 rounded-xl text-[12px] font-bold transition ${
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
              className="min-h-[44px] w-full min-w-0 max-w-full py-2 px-3 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] active:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[12px] font-semibold flex items-center justify-between smooth-tap"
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
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const next = byokDraft.trim();
                  props.onSaveByokGeminiKey(next);
                  showAppToast(next ? 'APIキーを保存しました' : 'APIキーを削除しました');
                }
              }}
              placeholder={(props.byokAiProvider ?? 'gemini') === 'openai' ? 'sk-... OpenAI APIキー' : 'AIza... / AQ.... Gemini APIキー'}
              className="min-h-[44px] flex-1 w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-xl px-3 py-2 text-[12px] font-num text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
            />
            <button
              type="button"
              onClick={() => {
                const next = byokDraft.trim();
                props.onSaveByokGeminiKey(next);
                showAppToast(next ? 'APIキーを保存しました' : 'APIキーを削除しました');
              }}
              className="min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 smooth-tap"
            >
              保存
            </button>
          </div>
        </div>

        <MyPageDoodlePicker
          doodleIdx={props.doodleIdx}
          customPhotoUrl={props.customPhotoUrl}
          onRollRandomDoodle={props.onRollRandomDoodle}
          onSelectDoodle={props.onSelectDoodle}
        />

        <ReviewBoostBanner status={loadLocalReviewRewardStatus()} />

        <MyPageSettingsSection
          settings={props}
          effectiveSharingDisplay={effectiveSharingDisplay}
          campusName={myPageCampusName}
          timed={timed}
          onLocationSwitchPress={timed.handleLocationSwitchPress}
          cacheClearedNotice={cacheClearedNotice}
          onClearCache={() => {
            clearPrivateChatMediaUrlCache();
            setCacheClearedNotice(true);
            window.setTimeout(() => setCacheClearedNotice(false), 2200);
          }}
          onOpenPushSettings={() => setShowPushSettings(true)}
        />

        <MyPageSupportSection
          {...props}
          focusSupport={focusSection === 'support'}
          onClearFocusSection={onClearFocusSection}
        />

        <MyPageAccountSection
          uni={props.uni}
          isGuest={props.isGuest}
          isAdminUser={props.isAdminUser}
          onAdminChangeUni={props.onAdminChangeUni}
          onExportBackup={props.onExportBackup}
          onImportBackup={props.onImportBackup}
          onClearBlockedAuthors={props.onClearBlockedAuthors}
          blockedAuthorsCount={props.blockedAuthorsCount}
          onLogout={props.onLogout}
          onDeleteAccount={props.onDeleteAccount}
        />
        </div>
        </div>
      </div>

      <MyPageQrModal
        open={showQrModal}
        qrCameraOn={qrCameraOn}
        setQrCameraOn={setQrCameraOn}
        qrVideoRef={qrVideoRef}
        qrDataUrl={qrDataUrl}
        qrScanStatus={qrScanStatus}
        setQrScanStatus={setQrScanStatus}
        qrLinkBoxOpen={qrLinkBoxOpen}
        setQrLinkBoxOpen={setQrLinkBoxOpen}
        qrLinkInput={qrLinkInput}
        setQrLinkInput={setQrLinkInput}
        setShowQrModal={setShowQrModal}
        inviteUrl={inviteUrl}
        profile={props}
        buildMyQrCardPngDataUrl={buildMyQrCardPngDataUrl}
        parseFriendInvitePayload={parseFriendInvitePayload}
        handleDecodeQrImageFile={handleDecodeQrImageFile}
      />

      <MyPageSettingsOverlay
        open={showPushSettings}
        onClose={() => setShowPushSettings(false)}
        academicNoticeTitle="大学からのお知らせ"
        conveniencePushTitles={{
          cafeteria: '学食メニュー通知',
          academicCalendar: '学年暦・学事日程通知',
          shuttle: 'シャトル・連絡バス通知',
          campusLife: '図書館・生活案内通知',
        }}
        permPush={props.permPush}
        onTogglePush={props.onTogglePush}
        academicNoticePush={props.academicNoticePush}
        onToggleAcademicNoticePush={props.onToggleAcademicNoticePush}
        conveniencePushPrefs={props.conveniencePushPrefs}
        onToggleConveniencePushKind={props.onToggleConveniencePushKind}
        firstPeriodReminder={props.firstPeriodReminder}
        onToggleFirstPeriodReminder={props.onToggleFirstPeriodReminder}
        aiLiveSimEnabled={props.aiLiveSimEnabled}
        onToggleAiLiveSim={props.onToggleAiLiveSim}
      />

      <PhotoLightbox
        open={avatarLightboxOpen}
        onClose={() => setAvatarLightboxOpen(false)}
        ariaLabel="プロフィール写真の拡大表示"
        chromeMode="bar"
        indicatorMode="none"
        stagePadding="md"
        backdropTone="translucent"
        imageClassName="rounded-2xl shadow-2xl"
        registerOverlayLock={false}
        items={[
          props.customPhotoUrl && !isDefaultDoodleAssetUrl(props.customPhotoUrl)
            ? {
                id: `mypage-avatar-${props.customPhotoUrl}`,
                url: props.customPhotoUrl,
                alt: 'プロフィール写真',
                title: props.nickname || 'プロフィール写真',
              }
            : {
                id: `mypage-doodle-${curDoodle.no}`,
                doodleSrc:
                  props.customPhotoUrl && isDefaultDoodleAssetUrl(props.customPhotoUrl)
                    ? props.customPhotoUrl
                    : `/assets/doodles/doodle_${curDoodle.no}.png`,
                doodleAlt: `No.${curDoodle.no} ${curDoodle.name}`,
                doodleBadge: `No.${curDoodle.no} ${curDoodle.name}`,
                alt: `No.${curDoodle.no} ${curDoodle.name}`,
                title: props.nickname || 'プロフィール写真',
              },
        ]}
      />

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

      {imagePreviewTask && (
        <ImageUploadPreviewModal
          files={imagePreviewTask.files}
          options={imagePreviewTask.options}
          onConfirm={confirmImagePreview}
          onCancel={closeImagePreview}
        />
      )}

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

      </div>
    </TabletFloatingWindow>
    </ModalPortal>
  );
}
