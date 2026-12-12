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
import { SheetGrabberBar } from '@/components/ModalPortal';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import { DOODLE_LIST, RANK_POINT_UNIT, UNIS, computeCampusRankProfile, getGradeLabelsForUni } from '@/data/constants';
import { ADMISSION_YEAR_OPTIONS, UNIVERSITIES, deriveGradeFromAdmissionYear, getUniversitySchoolColor } from '@/data/universities';
import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import { getFacultiesForUniversity } from '@/data/universityFaculties';
import { GEMINI_FREE_KEY_URL } from '@/lib/aiClient';
import { loadLocalReviewRewardStatus } from '@/lib/iapService';
import {
  buildSupportMailtoHref,
  submitSupportTicket,
} from '@/lib/komanaviService';
import type { LegalDocTab } from '@/data/legalDocuments';
import { ReviewBoostBanner } from '@/components/ReviewBoostBanner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { UserAvatar } from '@/components/UserAvatar';
import { AppIcon } from '@/components/AppIcon';
import {
  buildFriendInviteUrl,
  parseFriendInvitePayload as parseSharedFriendInvitePayload,
} from '@/lib/appUrl';
import { isAndroidNativeApp, saveMediaUrlFile, shareDataUrlNative } from '@/lib/nativeFileSaver';
import type { AccountRoleMode, ByokAiProvider, ThemeMode, UniversityName } from '@/types/komanavi';
import { AppHeader, HeaderPill } from '@/components/ui/AppHeader';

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
      <div onClick={onClose} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
      <div
        ref={swipe.sheetRef}
        {...swipe.bodyHandlers}
        className={getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'max-h-[85dvh]')}
      >
        <div
          ref={swipe.headerDragZoneRef}
          {...swipe.headerHandlers}
          className="px-5 pt-3 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
        >
          <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-[#111111] [overflow-wrap:anywhere]">キャンパスランク · {uni}</h3>
            </div>
            <button type="button" aria-label="閉じる" onClick={onClose} className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-secondary)] text-[12px] shrink-0 smooth-tap">
              ✕
            </button>
          </div>
        </div>
        <div ref={swipe.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-5">

        <div className="mt-3.5 p-3.5 rounded-[22px] bg-[var(--kn-surface-subtle)] border-0 space-y-2.5">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-num text-[10px] font-semibold text-[var(--kn-text-secondary)]">
                学内推定 {rankData.estimatedRank.toLocaleString()}位 / {rankData.activeUsers.toLocaleString()}人中
              </div>
              <div className="text-[16px] font-bold text-[#111111] mt-0.5 flex items-center gap-1.5">
                <span>
                  Lv.{curr.lv} {curr.label} · 上位 {rankData.topPercent}%
                </span>
                <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B]" />
              </div>
            </div>
            <div className="text-right font-num">
              <div className="text-[12.5px] font-bold text-[#111111]">
                {exp} {RANK_POINT_UNIT}
              </div>
              <div className="text-[10px] text-[var(--kn-text-secondary)]">
                {next ? `次ランク 上位${next.topPct}% まで ${Math.max(1, next.exp - exp)}` : '上位1%圏到達'}
              </div>
            </div>
          </div>

          <div className="w-full h-1.5 bg-[var(--kn-border-subtle)] rounded-full overflow-hidden">
            <div className="h-full bg-[#111111] rounded-full" style={{ width: `${pct}%` }} />
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 text-[10px] leading-[1.5]">
            <span className="text-[var(--kn-text-secondary)]">
              {lastRankDelta === 'promoted'
                ? '▲ コミュニティ貢献により自動昇格しました'
                : lastRankDelta === 'demoted'
                  ? '▼ 他学生の活動増・未活動により自動降格しました'
                  : rankData.demotionRisk
                    ? `要注意: 降格ラインまで余裕 ${rankData.demotionMarginPct}%`
                    : `維持ライン余裕 +${rankData.demotionMarginPct}%`}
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
                <div className="font-num text-[10.5px] font-bold text-[#111111]">
                  Lv.{r.lv} {r.label}
                </div>
                <div className="font-num text-[9px] text-[var(--kn-text-secondary)] mt-0.5">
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
  themeMode: ThemeMode;
  accountRoleMode: AccountRoleMode;
  byokAiProvider?: ByokAiProvider;
  byokGeminiKey: string;
  onChangeByokProvider?: (p: ByokAiProvider) => void;
  permLocation: boolean;
  permPush: boolean;
  permStorage?: boolean;
  permClipboard?: boolean;
  permCamera?: boolean;
  permMicrophone?: boolean;
  permCalendar?: boolean;
  firstPeriodReminder?: boolean;
  academicNoticePush?: boolean;
  syncStatusLabel?: string;
  isRemoteSynced?: boolean;
  blockedAuthorsCount?: number;
  onClose: () => void;
  onOpenRank: () => void;
  onToggleTheme: () => void;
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
  label,
  onToggle,
}: {
  checked: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={`${label} ${checked ? 'ON' : 'OFF'}`}
      onClick={onToggle}
      className={`relative inline-flex h-[24px] w-[42px] shrink-0 items-center rounded-full p-[2px] transition-colors smooth-tap ${
        checked ? 'bg-[var(--kn-status-success)]' : 'bg-[#D4D4D8]'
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

const QR_CARD_THEMES = [
  { id: 'mono', label: 'モノクロ', bg: '#FBFBF8', cardBg: '#FFFFFF', border: '#E4E4E7', fg: '#111111', sub: '#71717A', qrDark: '#111111' },
  { id: 'obsidian', label: 'ノアール', bg: '#18181B', cardBg: '#FFFFFF', border: '#27272A', fg: '#111111', sub: '#71717A', qrDark: '#111111' },
  { id: 'sky', label: 'スカイ', bg: '#E8F3FF', cardBg: '#FFFFFF', border: '#E8F3FF', fg: '#111111', sub: '#64748B', qrDark: '#0F172A' },
  { id: 'sage', label: 'セージ', bg: '#ECFDF5', cardBg: '#FFFFFF', border: '#D1FAE5', fg: '#111111', sub: '#52525B', qrDark: '#111111' },
] as const;

async function buildMyQrCardPngDataUrl(params: {
  qrDataUrl: string;
  nickname: string;
  uni: string;
  faculty: string;
  year: string;
  themeBg: string;
  themeBorder: string;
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

  const W = 1800;
  const H = 2280;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(2, 2);

  ctx.fillStyle = params.themeBg;
  ctx.fillRect(0, 0, W, H);

  const cardX = 90;
  const cardY = 120;
  const cardW = W - 180;
  const cardH = 860;
  const r = 56;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, r);
  ctx.fillStyle = '#FFFFFF';
  ctx.shadowColor = 'rgba(17,17,17,0.08)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 14;
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = params.themeBorder;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, r);
  ctx.stroke();

  const qrSize = 540;
  const qrX = (W - qrSize) / 2;
  const qrY = 195;
  ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);

  if (logoImg) {
    const logoSize = 110;
    const lx = (W - logoSize) / 2;
    const ly = qrY + (qrSize - logoSize) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(lx - 8, ly - 8, logoSize + 16, logoSize + 16, 28);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(lx, ly, logoSize, logoSize, 22);
    ctx.clip();
    ctx.drawImage(logoImg, lx, ly, logoSize, logoSize);
    ctx.restore();
  }

  ctx.fillStyle = '#111111';
  ctx.textAlign = 'center';
  ctx.font = '700 48px system-ui, -apple-system, sans-serif';
  ctx.fillText(`@${(params.nickname || 'guest').replace(/^@/, '')}`, W / 2, 825);

  ctx.fillStyle = '#71717A';
  ctx.font = '600 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${params.uni} · ${params.faculty} ${params.year}`.trim(), W / 2, 882);

  ctx.fillStyle = '#A1A1AA';
  ctx.font = '900 24px system-ui, sans-serif';
  ctx.fillText('コマナビ · マイQR', W / 2, 1055);

  return canvas.toDataURL('image/png');
}

export function MyPageOverlay(props: MyPageOverlayProps) {
  const { focusSection, onClearFocusSection } = props;
  const clearFocusSectionRef = useRef(onClearFocusSection);
  clearFocusSectionRef.current = onClearFocusSection;
  const [nickDraft, setNickDraft] = useState(props.nickname);
  const [nicknameSaving, setNicknameSaving] = useState(false);
  const [nicknameSaveResult, setNicknameSaveResult] = useState('');
  useEffect(() => setNickDraft(props.nickname), [props.nickname]);
  const [byokDraft, setByokDraft] = useState(props.byokGeminiKey);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteAccountBusy, setDeleteAccountBusy] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);
  const [showQrModal, setShowQrModal] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrCameraOn, setQrCameraOn] = useState(false);
  const [qrThemeIdx, setQrThemeIdx] = useState(0);
  const [qrLinkInput, setQrLinkInput] = useState('');
  const [qrScanStatus, setQrScanStatus] = useState<string | null>(null);
  const qrVideoRef = useRef<HTMLVideoElement | null>(null);
  const [showRoleReverifyModal, setShowRoleReverifyModal] = useState(false);
  const [roleReverifyNote, setRoleReverifyNote] = useState('');
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [supportCategory, setSupportCategory] = useState<'bug' | 'feature' | 'account' | 'other'>('bug');
  const [supportSubject, setSupportSubject] = useState('');
  const [supportDetail, setSupportDetail] = useState('');
  const [supportDone, setSupportDone] = useState<string | null>(null);
  const [highlightByok, setHighlightByok] = useState(false);
  const byokSectionRef = useRef<HTMLDivElement | null>(null);

  useOverlayLock(confirmLogout, () => setConfirmLogout(false));
  useOverlayLock(confirmDelete, () => setConfirmDelete(false));
  useOverlayLock(showQrModal, () => {
    setQrCameraOn(false);
    setShowQrModal(false);
  });
  useOverlayLock(showQrModal && qrCameraOn, () => setQrCameraOn(false));
  useOverlayLock(showRoleReverifyModal, () => setShowRoleReverifyModal(false));
  useOverlayLock(showSupportModal, () => setShowSupportModal(false));

  const qrTheme = QR_CARD_THEMES[qrThemeIdx] ?? QR_CARD_THEMES[0];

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
      margin: 2,
      errorCorrectionLevel: 'H',
      color: { dark: qrTheme.qrDark, light: '#FFFFFF' },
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
  }, [showQrModal, inviteUrl, qrTheme.qrDark]);

  useEffect(() => {
    if (!qrCameraOn || !showQrModal) return;
    let disposed = false;
    let stream: MediaStream | null = null;
    let rafId = 0;

    const startScan = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setQrScanStatus('この環境ではライブカメラQRスキャンに非対応です。「QR画像読取」をご利用ください。');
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
        setQrScanStatus('カメラを起動できませんでした。権限を確認するか「QR画像読取」をご利用ください。');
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
  const yearOptions = getGradeLabelsForUni(props.uni);

  const rankData = computeCampusRankProfile(props.exp, props.uni, props.peerDriftPts ?? 0);
  const rank = rankData.current;
  const info = UNIS[props.uni] ?? UNIS['立命館大学'];
  const verifiedEmail = props.email || `is0482kr${info.domain}`;
  const curDoodle = DOODLE_LIST[props.doodleIdx] ?? DOODLE_LIST[0];

  useSystemBarOverride(
    true,
    { topColor: '#F2F4F6', bottomColor: '#F2F4F6' },
    { topColor: '#141720', bottomColor: '#141720' }
  );

  const handlePhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') props.onUploadPhoto(ev.target.result);
    };
    reader.readAsDataURL(file);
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
        right={
          <HeaderPill onClick={props.onOpenRank} className="gap-1 text-[10px] px-2">
            <span className="w-1 h-1 shrink-0 rounded-full bg-[var(--kn-brand-ink)]" />
            <span>Lv.{rank.lv} {rank.label}・上位 {rankData.topPercent}%</span>
          </HeaderPill>
        }
      />

      <div className="flex-1 w-full min-w-0 max-w-full min-h-0 overflow-x-hidden overflow-y-auto box-border no-scrollbar px-4 pt-1 pb-5 space-y-3.5 safe-sheet-pb">
        {/* Profile Card */}
        <div className="kn-section-card w-full min-w-0 max-w-full box-border p-4">
          <div className="flex items-center gap-3.5">
            <UserAvatar doodleIdx={props.doodleIdx} customPhotoUrl={props.customPhotoUrl} sizeClass="w-16 h-16 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[15px] font-bold text-[var(--kn-text-primary)] truncate">
                  {props.isGuest ? props.nickname || 'ゲストユーザー' : props.nickname || '未設定'}
                </span>
                {props.isGuest ? (
                  <span className="font-num text-[11px] font-semibold text-[#059669] shrink-0">
                    端末に保存中
                  </span>
                ) : (
                  <span className="font-num text-[11px] font-semibold text-[#047857] inline-flex items-center gap-1 shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
                    {props.accountRoleMode === 'obog' ? 'OB/OG' : '在学認証済'}
                  </span>
                )}
                {!props.isGuest && Boolean(props.isAdminUser) && (
                  <span className="font-num text-[11px] font-semibold text-[var(--kn-text-secondary)] inline-flex items-center gap-1 shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#3182F6]" />
                    マスター全大学
                  </span>
                )}
              </div>
              <div className="text-[12px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                {props.uni} · {props.faculty || '全学部'} {props.year}
              </div>
              <div className="font-num text-[11px] text-[var(--kn-text-muted)] truncate mt-0.5">
                {props.isGuest ? 'ゲストモード' : verifiedEmail}
              </div>
              {!props.isGuest && props.syncStatusLabel && (
                <div className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--kn-text-secondary)]">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      (props.pendingSyncCount ?? 0) > 0
                        ? 'bg-[#F59E0B] animate-pulse'
                        : props.isRemoteSynced
                          ? 'bg-[#10B981]'
                          : 'bg-[#F59E0B]'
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

          <div className="mt-3.5 flex w-full min-w-0 max-w-full flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              className="px-3.5 py-2 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] active:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[11.5px] font-semibold shrink-0 smooth-tap"
            >
              マイQR
            </button>
            <button
              type="button"
              onClick={props.onRollRandomDoodle}
              className="px-3.5 py-2 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] active:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[11.5px] font-semibold shrink-0 smooth-tap"
            >
              ランダム
            </button>
            <label className="flex-1 min-w-0 max-w-full basis-[112px] px-2 py-2 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11.5px] font-semibold text-center cursor-pointer smooth-tap">
              写真アップロード
              <input type="file" accept="image/*" className="hidden" onChange={handlePhotoFile} />
            </label>
            {props.customPhotoUrl && (
              <button
                type="button"
                onClick={props.onRemovePhoto}
                className="px-3 py-2 rounded-2xl bg-[var(--kn-surface-subtle)] text-[var(--kn-status-danger)] text-[11.5px] font-semibold shrink-0 smooth-tap"
              >
                削除
              </button>
            )}
          </div>

          <div className="mt-3 pt-3 border-t border-[var(--kn-border-subtle)] space-y-2.5">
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
                  className="flex-1 w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-2xl px-3.5 py-2 text-[12.5px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]" />
                <button type="submit" disabled={!nickDraft.trim() || nicknameSaving} aria-busy={nicknameSaving}
                  className="px-3.5 py-2 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11.5px] font-semibold shrink-0 disabled:opacity-40 smooth-tap">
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
                  className="w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-xl px-2.5 py-1.5 text-[11.5px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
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
                  onChange={(e) => props.onChangeYear?.(e.target.value)}
                  className="w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-xl px-2.5 py-1.5 text-[11.5px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
                >
                  <option value="">選択</option>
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
                    ゲスト所属設定（いつでも変更可）
                  </span>
                  <span className="text-[10px] font-semibold text-[var(--kn-text-muted)]">
                    登録後に自動引き継ぎ
                  </span>
                </div>
                <div className="grid w-full min-w-0 max-w-full grid-cols-2 gap-2">
                  <select
                    aria-label="ゲスト所属大学"
                    value={props.uni}
                    onChange={(e) => {
                      const nextUni = e.target.value as UniversityName;
                      const yrNum = props.guestAdmissionYear ?? 2026;
                      props.onChangeGuestProfileMeta?.(
                        nextUni,
                        yrNum,
                        deriveGradeFromAdmissionYear(yrNum, nextUni)
                      );
                    }}
                    className="w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-xl px-2.5 py-1.5 text-[11.5px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
                  >
                    {UNIVERSITIES.map((u) => (
                      <option key={u.id} value={u.name}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="ゲスト入学年度"
                    value={String(props.guestAdmissionYear ?? 2026)}
                    onChange={(e) => {
                      const yrNum = Number(e.target.value) || 2026;
                      props.onChangeGuestProfileMeta?.(
                        props.uni,
                        yrNum,
                        deriveGradeFromAdmissionYear(yrNum, props.uni)
                      );
                    }}
                    className="w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-xl px-2.5 py-1.5 text-[11.5px] font-semibold text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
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

        {/* AI API Integration Card */}
        <div
          ref={byokSectionRef}
          className={`kn-section-card w-full min-w-0 max-w-full box-border p-4 space-y-2.5 transition-shadow ${
            highlightByok ? 'ring-2 ring-[#111111]/20' : ''
          }`}
        >
          <div>
            <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">マイAI API 連携</div>
            <p className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5">
              APIキーを登録すると、マイAIと画像解析を利用できます。
            </p>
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
                  className={`w-full min-w-0 max-w-full shrink-0 py-2 px-2 rounded-xl text-[11.5px] font-bold transition ${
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
              className="w-full min-w-0 max-w-full py-2 px-3 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] active:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[11.5px] font-semibold flex items-center justify-between smooth-tap"
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">Gemini APIキーを無料で取得（Google AI Studio）</span>
              <span className="shrink-0">↗</span>
            </a>
          )}
          <div className="flex w-full min-w-0 max-w-full items-center gap-2">
            <input
              type="password"
              value={byokDraft}
              onChange={(e) => setByokDraft(e.target.value)}
              placeholder={(props.byokAiProvider ?? 'gemini') === 'openai' ? 'sk-... OpenAI APIキー' : 'AIza... / AQ.... Gemini APIキー'}
              className="flex-1 w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-transparent rounded-xl px-3 py-2 text-[11.5px] font-num text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
            />
            <button
              type="button"
              onClick={() => props.onSaveByokGeminiKey(byokDraft.trim())}
              className="px-3.5 py-2 rounded-xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11.5px] font-bold shrink-0 smooth-tap"
            >
              保存
            </button>
          </div>
        </div>

        {/* Doodle Avatars */}
        <div className="kn-section-card w-full min-w-0 max-w-full box-border p-4">
          <div className="flex w-full min-w-0 max-w-full items-center justify-between gap-2 mb-2.5">
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">落書きアバター · No.01〜No.35</div>
              <div className="text-[11px] text-[var(--kn-text-secondary)]">
                現在: {props.customPhotoUrl ? 'アップロード写真' : `No.${curDoodle.no} ${curDoodle.name}`}
              </div>
            </div>
            <button
              type="button"
              onClick={props.onRollRandomDoodle}
              className="shrink-0 px-2 py-1 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] active:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-primary)] smooth-tap"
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
                    <span className={`font-num text-[10px] mt-0.5 ${isSel ? 'font-bold text-[var(--kn-text-primary)]' : 'text-[var(--kn-text-secondary)]'}`}>
                      No.{d.no}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={props.onOpenRank}
          className="kn-section-card w-full min-w-0 max-w-full box-border w-full p-4 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors kn-press"
        >
          <div className="min-w-0">
            <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">
              キャンパスランク: Lv.{rank.lv} {rank.label} · 上位 {rankData.topPercent}%
            </div>
            <div className="font-num text-[11px] text-[var(--kn-text-secondary)] mt-0.5">
              推定 {rankData.estimatedRank.toLocaleString()}位/{rankData.activeUsers.toLocaleString()}人 · {RANK_POINT_UNIT}で自動更新
            </div>
          </div>
          <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
        </button>

        <ReviewBoostBanner status={loadLocalReviewRewardStatus()} />

        {/* Settings Grouped List */}
        <div className="space-y-2">
          <div className="px-1 text-[11.5px] font-bold tracking-wide text-[var(--kn-text-secondary)]">設定</div>
          <div className="kn-section-card w-full min-w-0 max-w-full box-border divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">ダークモード</div>
                <div className="text-[11px] text-[var(--kn-text-secondary)]">夜間テーマに切り替え</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={props.themeMode === 'dark'}
                aria-label="ダークモード"
                onClick={props.onToggleTheme}
                style={{
                  backgroundColor: props.themeMode === 'dark' ? '#10B981' : '#D4D4D8',
                  borderColor: props.themeMode === 'dark' ? '#10B981' : '#D4D4D8',
                }}
                className="relative w-11 h-6 rounded-full border transition-colors shrink-0 smooth-tap"
              >
                <span
                  style={{ backgroundColor: '#FFFFFF' }}
                  className={`block w-5 h-5 rounded-full shadow-[var(--kn-shadow-xs)] transition-transform ${
                    props.themeMode === 'dark' ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>
            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">利用区分（在学生・卒業生）</div>
                <div className="text-[11px] text-[var(--kn-text-secondary)]">
                  現在: <span className="font-semibold text-[var(--kn-text-primary)]">{props.accountRoleMode === 'obog' ? 'OB・OG（卒業生）' : '在学生'}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (props.isAdminUser) {
                    props.onToggleAccountRoleMode();
                  } else {
                    setShowRoleReverifyModal(true);
                  }
                }}
                className="px-3 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] active:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[11px] font-semibold shrink-0 smooth-tap"
              >
                {props.isAdminUser ? '切替' : '再認証で変更'}
              </button>
            </div>
            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--kn-text-primary)]">
                  <span>キャンパス外周 位置共有</span>
                  {props.permLocation && <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />}
                </div>
                <div className="text-[11px] text-[var(--kn-text-secondary)]">入域〜退出 自動公開</div>
              </div>
              <SettingsToggleSwitch
                checked={props.permLocation}
                label="キャンパス位置共有"
                onToggle={props.onToggleLocation}
              />
            </div>
            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">プッシュ通知</div>
              <SettingsToggleSwitch
                checked={props.permPush}
                label="プッシュ通知"
                onToggle={props.onTogglePush}
              />
            </div>
            {props.onToggleAcademicNoticePush && (
              <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div>
                  <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">大学学事お知らせ通知</div>
                  <div className="text-[11px] text-[var(--kn-text-secondary)]">休講・教室変更・履修・試験</div>
                </div>
                <SettingsToggleSwitch
                  checked={props.academicNoticePush !== false}
                  label="大学学事お知らせ通知"
                  onToggle={props.onToggleAcademicNoticePush}
                />
              </div>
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
              <div className="px-4 py-3.5 flex items-center justify-between gap-3 bg-[#FFFBEB]/60">
                <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--kn-text-primary)]">
                  <span>AIリアルタイム通知テスト</span>
                  <span className="px-1.5 py-0.5 rounded-full bg-[#FEF3C7] text-[#92400E] text-[11px] font-bold">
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
            {props.onToggleStorage && (
              <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">ストレージ・写真アクセス</div>
                <SettingsToggleSwitch
                  checked={Boolean(props.permStorage)}
                  label="ストレージ・写真アクセス"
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
            {props.onToggleMicrophone && (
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
          <div className="px-1 text-[11.5px] font-bold tracking-wide text-[var(--kn-text-secondary)]">サポート・アカウント</div>
          <div className="kn-section-card w-full min-w-0 max-w-full box-border divide-y divide-[var(--kn-border-subtle)] text-[13px] overflow-hidden">
            {Boolean(props.isAdminUser) && (
              <>
                <a
                  href="/admin"
                  className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors"
                >
                  <div>
                    <div className="font-semibold text-[var(--kn-text-primary)]">運営マスターコンソール</div>
                    <div className="text-[11px] text-[var(--kn-text-secondary)]">本人確認・通報・OCR承認・全55大学管理（/admin）</div>
                  </div>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                </a>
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
                <span className="font-semibold text-[var(--kn-text-primary)]">インタラクティブチュートリアル</span>
                <span className="flex items-center gap-1.5">
                  {typeof props.tutorialCompletedCount === 'number' && typeof props.tutorialTotalCount === 'number' && (
                    <span className="font-num text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]">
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
                  <div className="font-medium text-[var(--kn-text-primary)]">ローカルデータバックアップ</div>
                  <div className="text-[11px] text-[var(--kn-text-secondary)]">JSONで保存・復元</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={props.onExportBackup}
                    className="shrink-0 px-2 py-1 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] active:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-primary)] transition-colors smooth-tap"
                  >
                    書き出し
                  </button>
                  {props.onImportBackup && (
                    <label className="shrink-0 px-2 py-1 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-semibold cursor-pointer">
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
            <button type="button" onClick={() => setConfirmDelete(true)} className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors">
              <span className="font-semibold text-[var(--kn-status-danger)]">アカウント削除</span>
              <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-status-danger)] shrink-0" />
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmLogout}
        title="ログアウトしますか？"
        message="時間割やプロフィールデータはそのまま保持されます。次回ログイン時にすぐ復元できます。"
        confirmLabel="ログアウト"
        onCancel={() => setConfirmLogout(false)}
        onConfirm={() => {
          setConfirmLogout(false);
          props.onLogout();
        }}
      />

      {confirmDelete && (
        <div className="absolute inset-0 z-50">
          <div onClick={() => setConfirmDelete(false)} className="absolute inset-0 bg-[#111111]/30" />
          <div className="absolute inset-x-5 top-1/2 -translate-y-1/2 bg-[var(--kn-surface)] rounded-[22px] p-5 border-0 shadow-[var(--kn-shadow-sheet)]">
            <h3 className="text-[15px] font-bold text-[#111111]">アカウントを削除しますか？</h3>
            <p className="text-[12px] text-[var(--kn-text-secondary)] mt-1.5 leading-relaxed">
              退会するとプロフィール・時間割などのアカウントデータを削除し、画像・音声は削除キューから外部ストレージへ削除依頼します。メディア削除は定期処理で行われ、失敗時は再試行されるため完了まで時間がかかる場合があります。再登録はメールアドレスのハッシュによる制限のため、退会後<strong className="text-[#EF4444] font-num">30日間</strong>できません。
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button onClick={() => setConfirmDelete(false)} className="py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] border-0 text-[12px] font-semibold text-[#111111] kn-press">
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
                    setDeleteAccountError('アカウント削除に失敗しました。通信状態を確認して再度お試しください。');
                  } finally {
                    setDeleteAccountBusy(false);
                  }
                }}
                className="py-2.5 rounded-2xl bg-[#EF4444] text-[#FFFFFF] text-[12px] font-semibold kn-press disabled:opacity-60"
              >
                {deleteAccountBusy ? '削除中…' : '完全削除する'}
              </button>
            </div>
            {deleteAccountError && <p role="alert" className="mt-2 text-[12px] text-[#EF4444]">{deleteAccountError}</p>}
          </div>
        </div>
      )}

      {showQrModal && (
        <div
          className="absolute inset-0 z-50 flex flex-col anim-fade"
          style={{ backgroundColor: qrCameraOn ? '#09090B' : qrTheme.bg }}
        >
          {qrCameraOn ? (
            <div className="relative flex-1 flex flex-col overflow-hidden bg-[#09090B]">
              <video ref={qrVideoRef} playsInline muted className="absolute inset-0 w-full h-full object-cover" />
              <div className="relative z-10 px-4 pt-[calc(0.85rem+env(safe-area-inset-top,0px))] flex items-center justify-between">
                <button
                  type="button"
                  aria-label="マイQRへ戻る"
                  onClick={() => setQrCameraOn(false)}
                  className="w-9 h-9 rounded-full bg-[#111111]/75 text-[#FFFFFF] flex items-center justify-center smooth-tap"
                >
                  <AppIcon name="chevronLeft" className="w-5 h-5" />
                </button>
                <span className="shrink-0 px-2 py-1 rounded-full bg-[#111111]/75 text-[#FFFFFF] text-[12px] font-bold">
                  QRスキャン
                </span>
                <button
                  type="button"
                  aria-label="マイQRを表示"
                  onClick={() => setQrCameraOn(false)}
                  className="w-9 h-9 rounded-xl bg-[#FFFFFF] p-1 shadow-md flex items-center justify-center smooth-tap"
                >
                  {qrDataUrl ? (
                    <NextImage src={qrDataUrl} alt="マイQR" width={28} height={28} className="w-full h-full object-contain" />
                  ) : (
                    <AppIcon name="link" className="w-4 h-4 text-[#111111]" />
                  )}
                </button>
              </div>

              <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-8 pointer-events-none">
                <div className="relative w-56 h-56">
                  <span className="absolute top-0 left-0 w-9 h-9 border-t-[3.5px] border-l-[3.5px] border-[#FFFFFF] rounded-tl-[16px]" />
                  <span className="absolute top-0 right-0 w-9 h-9 border-t-[3.5px] border-r-[3.5px] border-[#FFFFFF] rounded-tr-[16px]" />
                  <span className="absolute bottom-0 left-0 w-9 h-9 border-b-[3.5px] border-l-[3.5px] border-[#FFFFFF] rounded-bl-[16px]" />
                  <span className="absolute bottom-0 right-0 w-9 h-9 border-b-[3.5px] border-r-[3.5px] border-[#FFFFFF] rounded-br-[16px]" />
                </div>
                {qrScanStatus && (
                  <div className="mt-5 px-3.5 py-1.5 rounded-full bg-[#111111]/75 text-[#FFFFFF] text-[11px] font-semibold text-center max-w-[260px]">
                    {qrScanStatus}
                  </div>
                )}
              </div>

              <div className="relative z-10 px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] flex items-center justify-center gap-3">
                <label className="px-4 py-2.5 rounded-full bg-[#FFFFFF]/92 text-[#111111] text-[12px] font-bold shadow-lg cursor-pointer inline-flex items-center gap-1.5 smooth-tap">
                  <AppIcon name="image" className="w-4 h-4" />
                  <span>画像から読み取る</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      try {
                        const bmpUrl = URL.createObjectURL(file);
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
                                setQrCameraOn(false);
                                props.onQrFriendAdded(parsed);
                                setShowQrModal(false);
                                return;
                              }
                              setQrCameraOn(false);
                              setQrLinkInput(decoded.data);
                              setQrScanStatus('QRリンクを確認してください');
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
                    }}
                  />
                </label>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col overflow-y-auto no-scrollbar">
              {/* Top Minimal Bar (Image 3 style aligned to KomaNavi UI) */}
              <div className="px-4 pt-[calc(0.9rem+env(safe-area-inset-top,0px))] pb-2 flex items-center justify-between shrink-0">
                <button
                  type="button"
                  aria-label="閉じる"
                  onClick={() => {
                    setQrCameraOn(false);
                    setShowQrModal(false);
                  }}
                  className={`w-11 h-11 rounded-full flex items-center justify-center smooth-tap ${
                    qrTheme.id === 'obsidian'
                      ? 'bg-[#FFFFFF]/12 text-[#FFFFFF]'
                      : 'bg-[#FFFFFF] border border-[var(--kn-border-subtle)] text-[#111111]'
                  }`}
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => setQrThemeIdx((i) => (i + 1) % QR_CARD_THEMES.length)}
                  className={`px-3.5 py-1.5 rounded-full text-[12px] font-bold transition smooth-tap ${
                    qrTheme.id === 'obsidian'
                      ? 'bg-[#FFFFFF]/12 text-[#FFFFFF] border border-[#FFFFFF]/25'
                      : 'bg-[#FFFFFF] text-[#111111] border border-[var(--kn-border-subtle)] shadow-2xs'
                  }`}
                >
                  マイQR · {qrTheme.label}
                </button>

                <button
                  type="button"
                  aria-label="QRコードをスキャン"
                  onClick={() => {
                    setQrScanStatus(null);
                    setQrCameraOn(true);
                  }}
                  className={`w-9 h-9 rounded-full flex items-center justify-center smooth-tap ${
                    qrTheme.id === 'obsidian'
                      ? 'bg-[#FFFFFF]/12 text-[#FFFFFF]'
                      : 'bg-[#FFFFFF] border border-[var(--kn-border-subtle)] text-[#111111]'
                  }`}
                >
                  <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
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

              <div className="flex-1 flex flex-col items-center justify-center px-5 py-4 space-y-3.5">
                {/* Main QR Identity Card */}
                <div
                  className="w-full max-w-[320px] rounded-[28px] p-6 shadow-[0_14px_34px_-14px_rgba(17,17,17,0.16)] flex flex-col items-center text-center"
                  style={{
                    backgroundColor: qrTheme.cardBg,
                    border: `1px solid ${qrTheme.border}`,
                  }}
                >
                  <div className="relative w-52 h-52 p-2 rounded-[22px] bg-[#FFFFFF] flex items-center justify-center">
                    {qrDataUrl ? (
                      <NextImage
                        src={qrDataUrl}
                        alt="マイQR"
                        width={200}
                        height={200}
                        unoptimized
                        className="w-full h-full object-contain block"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[11px] text-[var(--kn-text-secondary)]">
                        生成中...
                      </div>
                    )}
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <div className="w-11 h-11 rounded-[14px] bg-[#FFFFFF] p-0.5 shadow-md ring-2 ring-[#FFFFFF] overflow-hidden flex items-center justify-center">
                        <NextImage
                          src="/assets/brand/komanavi-logo.png"
                          alt="コマナビ"
                          width={40}
                          height={40}
                          className="w-full h-full rounded-[11px] object-cover"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 space-y-0.5">
                    <div className="text-[19px] font-bold tracking-tight text-[#111111]">
                      @{(props.nickname || 'guest').replace(/^@/, '')}
                    </div>
                    <div className="text-[11px] font-medium text-[var(--kn-text-secondary)]">
                      {props.uni} · {props.faculty} {props.year}
                    </div>
                  </div>
                </div>

                {/* 3-Action Dock Card (共有 · リンクコピー · 画像保存) */}
                <div
                  className="w-full max-w-[320px] rounded-[24px] px-3 py-3.5 shadow-[0_8px_24px_-12px_rgba(17,17,17,0.14)] grid grid-cols-3 gap-2"
                  style={{
                    backgroundColor: qrTheme.cardBg,
                    border: `1px solid ${qrTheme.border}`,
                  }}
                >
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
                            themeBg: qrTheme.bg,
                            themeBorder: qrTheme.border,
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
                    className="flex flex-col items-center gap-1.5 smooth-tap"
                  >
                    <span className="w-11 h-11 rounded-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[#111111] flex items-center justify-center">
                      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="18" cy="5" r="3" />
                        <circle cx="6" cy="12" r="3" />
                        <circle cx="18" cy="19" r="3" />
                        <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                        <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                      </svg>
                    </span>
                    <span className="text-[11px] font-bold text-[#111111]">共有</span>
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
                    className="flex flex-col items-center gap-1.5 smooth-tap"
                  >
                    <span className="w-11 h-11 rounded-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[#111111] flex items-center justify-center">
                      <AppIcon name="link" className="w-[18px] h-[18px]" />
                    </span>
                    <span className="text-[11px] font-bold text-[#111111]">リンクコピー</span>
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
                        themeBg: qrTheme.bg,
                        themeBorder: qrTheme.border,
                      });
                      const outUrl = pngUrl || qrDataUrl;
                      await saveMediaUrlFile({
                        url: outUrl,
                        filename: `komanavi_my_qr_${Date.now()}.png`,
                        mimeType: 'image/png',
                        showNativeToast: true,
                      });
                      setQrScanStatus('マイQR画像を保存しました');
                    }}
                    className="flex flex-col items-center gap-1.5 smooth-tap"
                  >
                    <span className="w-11 h-11 rounded-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[#111111] flex items-center justify-center">
                      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                        <polyline points="7 10 12 15 17 10" />
                        <line x1="12" y1="15" x2="12" y2="3" />
                      </svg>
                    </span>
                    <span className="text-[11px] font-bold text-[#111111]">画像保存</span>
                  </button>
                </div>

                {/* Compact Image Scan + Invite Link Fallback */}
                <div
                  className="w-full max-w-[320px] rounded-[20px] px-3.5 py-2.5 space-y-2"
                  style={{
                    backgroundColor: qrTheme.cardBg,
                    border: `1px solid ${qrTheme.border}`,
                  }}
                >
                  <div className="flex items-center gap-1.5">
                    <input
                      type="url"
                      value={qrLinkInput}
                      onChange={(e) => setQrLinkInput(e.target.value)}
                      placeholder="https://komanavi.app/?add_friend=..."
                      className="flex-1 min-w-0 bg-[var(--kn-surface-subtle)] rounded-xl px-2.5 py-1.5 text-[11px] font-num text-[#111111] outline-none focus:bg-[#FFFFFF] focus:ring-1 focus:ring-[#111111]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const parsed = parseFriendInvitePayload(qrLinkInput);
                        if (!parsed) {
                          setQrScanStatus('有効な招待リンクを確認してください');
                          return;
                        }
                        props.onQrFriendAdded(parsed);
                        setQrLinkInput('');
                        setShowQrModal(false);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold shrink-0 smooth-tap"
                    >
                      追加
                    </button>
                    <label className="px-2.5 py-1.5 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[11px] font-bold text-[#111111] cursor-pointer shrink-0 inline-flex items-center gap-1 smooth-tap">
                      <AppIcon name="image" className="w-3.5 h-3.5" />
                      <span>画像</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          try {
                            const bmpUrl = URL.createObjectURL(file);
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
                                    props.onQrFriendAdded(parsed);
                                    setQrScanStatus(`✓ ${parsed.name}さんを友だち追加しました`);
                                    setShowQrModal(false);
                                    return;
                                  }
                                  setQrLinkInput(decoded.data);
                                  setQrScanStatus('招待リンクを確認してください');
                                  return;
                                }
                                setQrScanStatus('画像内のQRコードを検出できませんでした');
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
                        }}
                      />
                    </label>
                  </div>
                  {qrScanStatus && (
                    <p className="text-[10.5px] text-[#059669] font-semibold text-center">{qrScanStatus}</p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {showRoleReverifyModal && (
        <div className="absolute inset-0 z-50 flex items-center justify-center p-5">
          <div onClick={() => setShowRoleReverifyModal(false)} className="absolute inset-0 bg-black/35" />
          <div className="relative w-full max-w-[360px] bg-[var(--kn-surface)] rounded-[22px] border-0 p-5 space-y-3 shadow-[var(--kn-shadow-sheet)] anim-pop">
            <h3 className="text-[15px] font-bold text-[var(--kn-text-primary)]">卒業・在学 再認証手続き</h3>
            <p className="text-[12px] text-[var(--kn-text-secondary)] leading-relaxed">
              在学生とOB・OGのコミュニティ区分は分離されています。「{props.accountRoleMode === 'obog' ? '在学生' : 'OB・OG（卒業生）'}」へ変更すると公開設定が自動更新されます。
            </p>
            <input
              type="text"
              value={roleReverifyNote}
              onChange={(e) => setRoleReverifyNote(e.target.value)}
              placeholder={props.accountRoleMode === 'obog' ? '確認: 在学生と入力' : '卒業年度（例: 2026年卒）'}
              className="w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] rounded-xl px-3 py-2 text-[12px] text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowRoleReverifyModal(false)}
                className="flex-1 py-2.5 rounded-xl bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] text-[12px] font-bold"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={!roleReverifyNote.trim()}
                onClick={() => {
                  props.onToggleAccountRoleMode();
                  setRoleReverifyNote('');
                  setShowRoleReverifyModal(false);
                }}
                className="flex-1 py-2.5 rounded-xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold disabled:opacity-40"
              >
                再認証して切替
              </button>
            </div>
          </div>
        </div>
      )}

      {showSupportModal && (
        <div className="absolute inset-0 z-50 flex items-center justify-center p-5">
          <div onClick={() => setShowSupportModal(false)} className="absolute inset-0 bg-black/35" />
          <div className="relative w-full max-w-[360px] bg-[var(--kn-surface)] rounded-[22px] border-0 p-5 space-y-3 shadow-[var(--kn-shadow-sheet)] anim-pop">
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
            <input
              type="text"
              value={supportSubject}
              onChange={(e) => setSupportSubject(e.target.value)}
              placeholder="件名（例: 時間割の登録画面について）"
              className="w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] rounded-xl px-3 py-2 text-[12px] text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)]"
            />
            <textarea
              rows={4}
              value={supportDetail}
              onChange={(e) => setSupportDetail(e.target.value)}
              placeholder="詳しい状況やご要望をご記入ください..."
              className="w-full min-w-0 max-w-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] rounded-xl px-3 py-2 text-[12px] text-[var(--kn-text-primary)] focus:outline-none focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] resize-none"
            />
            {supportDone && (
              <div className="p-2.5 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-[#047857] text-[11px] font-bold">
                {supportDone}
              </div>
            )}
            <button
              type="button"
              disabled={!supportSubject.trim() || !supportDetail.trim()}
              onClick={async () => {
                const sub = supportSubject;
                const det = supportDetail;
                const res = await submitSupportTicket({
                  uni: props.uni,
                  email: verifiedEmail,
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
              className="w-full py-2.5 rounded-xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12.5px] font-bold disabled:opacity-40 smooth-tap"
            >
              運営へ送信する
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
