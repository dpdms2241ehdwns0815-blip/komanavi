'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useSwipeToClose } from '@/lib/useSwipeToClose';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { DOODLE_LIST, FONT_PRESETS, RANK_POINT_UNIT, UNIS, computeCampusRankProfile, getGradeLabelsForUni } from '@/data/constants';
import { getFacultiesForUniversity } from '@/data/universityFaculties';
import { GEMINI_FREE_KEY_URL, USER_BYOK_AI_CAPABILITIES } from '@/lib/aiClient';
import { loadLocalReviewRewardStatus } from '@/lib/iapService';
import { isMasterUniversityEmail } from '@/lib/komanaviService';
import type { LegalDocTab } from '@/data/legalDocuments';
import { ReviewBoostBanner } from '@/components/ReviewBoostBanner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { UserAvatar } from '@/components/UserAvatar';
import type { AccountRoleMode, ByokAiProvider, FontPresetId, ThemeMode, UniversityName } from '@/types/komanavi';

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
  const swipe = useSwipeToClose({ onClose });
  const rankData = computeCampusRankProfile(exp, uni, peerDriftPts);
  const curr = rankData.current;
  const next = rankData.next;
  const pct = next
    ? Math.min(100, Math.max(4, Math.round(((exp - curr.exp) / Math.max(1, next.exp - curr.exp)) * 100)))
    : 100;

  return (
    <div className="absolute inset-0 z-40">
      <div onClick={onClose} className="absolute inset-0 bg-[#111111]/25 backdrop-blur-[1px]" />
      <div ref={swipe.sheetRef} {...swipe.sheetHandlers} className="absolute bottom-0 left-0 right-0 bg-[#FFFFFF] rounded-t-3xl border-t border-[#E4E4E7] p-5 max-h-[85%] overflow-y-auto no-scrollbar anim-up will-change-transform">
        <div {...swipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-3 cursor-grab" />
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[15px] font-bold text-[#111111]">キャンパスランク · {uni}</h3>
            <p className="text-[11px] text-[#71717A] mt-0.5">
              
            </p>
          </div>
          <button onClick={onClose} className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px] shrink-0">
            ✕
          </button>
        </div>

        <div className="mt-3.5 p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-num text-[10px] font-semibold text-[#71717A]">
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
              <div className="text-[10px] text-[#71717A]">
                {next ? `次ランク 上位${next.topPct}% まで ${Math.max(1, next.exp - exp)}` : '上位1%圏到達'}
              </div>
            </div>
          </div>

          <div className="w-full h-1.5 bg-[#E4E4E7] rounded-full overflow-hidden">
            <div className="h-full bg-[#111111] rounded-full" style={{ width: `${pct}%` }} />
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 text-[10px] leading-[1.5]">
            <span className="text-[#71717A]">
              {lastRankDelta === 'promoted'
                ? '▲ コミュニティ貢献により自動昇格しました'
                : lastRankDelta === 'demoted'
                  ? '▼ 他学生の活動増・未活動により自動降格しました'
                  : rankData.demotionRisk
                    ? `⚠️ 降格ラインまで余裕 ${rankData.demotionMarginPct}%`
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
                  active ? 'border-[#111111] border-[1.5px] bg-[#FFFFFF]' : 'border-[#E4E4E7] bg-[#FAFAFA]'
                } ${unlocked ? '' : 'opacity-45'}`}
              >
                <div className="font-num text-[10.5px] font-bold text-[#111111]">
                  Lv.{r.lv} {r.label}
                </div>
                <div className="font-num text-[9px] text-[#71717A] mt-0.5">
                  {r.lv === 15 ? '上位1%確定' : `上位 ${r.topPct}%`}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface MyPageOverlayProps {
  uni: UniversityName;
  email: string;
  nickname: string;
  faculty: string;
  year: string;
  doodleIdx: number;
  customPhotoUrl: string | null;
  exp: number;
  peerDriftPts?: number;
  fontId: FontPresetId;
  customFontName: string | null;
  themeMode: ThemeMode;
  accountRoleMode: AccountRoleMode;
  byokAiProvider?: ByokAiProvider;
  byokGeminiKey: string;
  onChangeByokProvider?: (p: ByokAiProvider) => void;
  permLocation: boolean;
  permPush: boolean;
  permClipboard?: boolean;
  permCamera?: boolean;
  permCalendar?: boolean;
  firstPeriodReminder?: boolean;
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
  onSaveNickname: (nick: string) => void;
  onChangeFaculty?: (faculty: string) => void;
  onChangeYear?: (year: string) => void;
  focusSection?: 'byok' | null;
  onClearFocusSection?: () => void;
  onSelectFontPreset: (id: Exclude<FontPresetId, 'custom'>) => void;
  onLoadCustomFont: (file: File) => void;
  onToggleLocation: () => void;
  onTogglePush: () => void;
  onToggleClipboard?: () => void;
  onToggleCamera?: () => void;
  onToggleCalendar?: () => void;
  onToggleFirstPeriodReminder?: () => void;
  onOpenLegalCenter?: (tab?: LegalDocTab) => void;
  onOpenAdminModeration?: () => void;
  onExportBackup?: () => void;
  onImportBackup?: (jsonText: string) => void;
  pendingSyncCount?: number;
  tutorialCompletedCount?: number;
  tutorialTotalCount?: number;
  onClearBlockedAuthors?: () => void;
  onLogout: () => void;
  onDeleteAccount: () => void;
  onQrFriendAdded: (friendInfo?: { name: string; uni?: string; faculty?: string }) => void;
  onReplayTutorial?: () => void;
  onStartInteractiveTutorial?: () => void;
}

function buildQrMatrix(seedStr: string): boolean[][] {
  const size = 15;
  const grid = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const drawFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        const edge = r === 0 || r === 4 || c === 0 || c === 4;
        const center = r === 2 && c === 2;
        grid[r0 + r][c0 + c] = edge || center;
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 5);
  drawFinder(size - 5, 0);
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inFinder = (r < 6 && c < 6) || (r < 6 && c >= size - 6) || (r >= size - 6 && c < 6);
      if (!inFinder) {
        hash = Math.imul(hash ^ (r * 31 + c), 16777619);
        grid[r][c] = (hash >>> 0) % 2 === 0;
      }
    }
  }
  return grid;
}

export function MyPageOverlay(props: MyPageOverlayProps) {
  const [nickDraft, setNickDraft] = useState(props.nickname);
  const [byokDraft, setByokDraft] = useState(props.byokGeminiKey);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [qrCodeInput, setQrCodeInput] = useState('');
  const [qrScanStatus, setQrScanStatus] = useState<string | null>(null);
  const [highlightByok, setHighlightByok] = useState(false);
  const byokSectionRef = useRef<HTMLDivElement | null>(null);

  useOverlayLock(confirmLogout, () => setConfirmLogout(false));
  useOverlayLock(confirmDelete, () => setConfirmDelete(false));
  useOverlayLock(showQrModal, () => setShowQrModal(false));

  useEffect(() => {
    if (props.focusSection !== 'byok') return;
    const t = setTimeout(() => {
      byokSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightByok(true);
    }, 80);
    const t2 = setTimeout(() => {
      setHighlightByok(false);
      props.onClearFocusSection?.();
    }, 2400);
    return () => {
      clearTimeout(t);
      clearTimeout(t2);
    };
  }, [props.focusSection, props.onClearFocusSection]);

  const facultyOptions = Array.from(
    new Set([props.faculty, ...getFacultiesForUniversity(props.uni)].filter(Boolean))
  );
  const yearOptions = getGradeLabelsForUni(props.uni);

  const rankData = computeCampusRankProfile(props.exp, props.uni, props.peerDriftPts ?? 0);
  const rank = rankData.current;
  const info = UNIS[props.uni] ?? UNIS['立命館大学'];
  const verifiedEmail = props.email || `is0482kr${info.domain}`;
  const curDoodle = DOODLE_LIST[props.doodleIdx] ?? DOODLE_LIST[0];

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
    <div className="absolute inset-0 z-40 bg-[#FFFFFF] flex flex-col anim-slide">
      <header className="glass-bar px-4 py-3 border-b border-[#E4E4E7] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <button onClick={props.onClose} className="p-1.5 rounded-full hover:bg-[#F4F4F5]" aria-label="閉じる">
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          <h2 className="text-[15.5px] font-bold text-[#111111]">マイページ</h2>
        </div>
        <button
          onClick={props.onOpenRank}
          className="font-num text-[10.5px] font-semibold px-2.5 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] inline-flex items-center gap-1"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B]" />
          <span>
            Lv.{rank.lv} {rank.label} · 上位 {rankData.topPercent}%
          </span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-4">
        <div className="p-4 rounded-3xl bg-[#FAFAFA] border border-[#E4E4E7]">
          <div className="flex items-center gap-3.5">
            <UserAvatar doodleIdx={props.doodleIdx} customPhotoUrl={props.customPhotoUrl} sizeClass="w-16 h-16" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[15px] font-bold text-[#111111] truncate">{props.nickname || '未設定'}</span>
                <span className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] font-num text-[9.5px] font-semibold inline-flex items-center gap-1 shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
                  {props.accountRoleMode === 'obog' ? 'OB/OG卒業生' : '在学認証済'}
                </span>
                <span
                  title={isMasterUniversityEmail(verifiedEmail) ? 'マスターメール（全大学対応）' : '毎年4月に再認証'}
                  className="px-2 py-0.5 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[#71717A] font-num text-[9px] font-semibold shrink-0"
                >
                  {isMasterUniversityEmail(verifiedEmail) ? 'マスター全大学' : '年次.ac.jp更新'}
                </span>
              </div>
              <div className="text-[11.5px] text-[#71717A] mt-0.5">
                {props.uni} · {props.faculty} {props.year}
              </div>
              <div className="font-num text-[10px] text-[#71717A] truncate mt-0.5">{verifiedEmail}</div>
              {props.syncStatusLabel && (
                <div className="mt-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[9.5px] font-semibold text-[#111111]">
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
                      ? `未送信キュー ${props.pendingSyncCount}件（復帰時自動同期）`
                      : props.syncStatusLabel}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="mt-3.5 flex items-center gap-1.5">
            <button
              onClick={() => setShowQrModal(true)}
              className="px-3.5 py-2 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] text-[11px] font-semibold shrink-0 active:scale-95 transition"
            >
              マイQR
            </button>
            <button
              onClick={props.onRollRandomDoodle}
              className="px-3.5 py-2 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] text-[11px] font-semibold shrink-0 active:scale-95 transition"
            >
              ランダム
            </button>
            <label className="flex-1 py-2 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[11px] font-semibold text-center cursor-pointer">
              写真アップロード
              <input type="file" accept="image/*" className="hidden" onChange={handlePhotoFile} />
            </label>
            {props.customPhotoUrl && (
              <button
                onClick={props.onRemovePhoto}
                className="px-3 py-2 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] text-[#EF4444] text-[11px] font-semibold shrink-0"
              >
                写真削除
              </button>
            )}
          </div>

          <div className="mt-3 flex items-center gap-2">
            <input
              type="text"
              maxLength={12}
              value={nickDraft}
              onChange={(e) => setNickDraft(e.target.value)}
              className="flex-1 bg-[#FFFFFF] border border-[#E4E4E7] rounded-2xl px-3.5 py-2 text-[12.5px] font-semibold focus:outline-none focus:border-[#111111]"
            />
            <button
              onClick={() => {
                if (nickDraft.trim()) props.onSaveNickname(nickDraft.trim());
              }}
              className="px-3.5 py-2 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[11.5px] font-semibold shrink-0"
            >
              保存
            </button>
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-semibold text-[#71717A] mb-1">学部（{props.uni}）</label>
              <select
                value={props.faculty}
                onChange={(e) => props.onChangeFaculty?.(e.target.value)}
                className="w-full bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold focus:outline-none focus:border-[#111111]"
              >
                {facultyOptions.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-[#71717A] mb-1">学年</label>
              <select
                value={props.year}
                onChange={(e) => props.onChangeYear?.(e.target.value)}
                className="w-full bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold focus:outline-none focus:border-[#111111]"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* AI API Integration Card — User Registered API Priority */}
        <div
          ref={byokSectionRef}
          className={`p-3.5 rounded-3xl bg-[#FFFFFF] border space-y-2.5 transition-shadow ${
            highlightByok ? 'border-[#111111] ring-2 ring-[#111111]/25' : 'border-[#E4E4E7]'
          }`}
        >
          <div>
            <div className="text-[12.5px] font-bold text-[#111111]">マイAI API 連携 · Gemini / ChatGPT</div>
            <p className="text-[10.5px] text-[#71717A] mt-0.5">
              自分のAPIキーを登録するとマイAIチューターや画像解析が使えます
            </p>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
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
                  className={`py-2 px-3 rounded-2xl border text-[11px] font-bold transition ${
                    active ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] border-[#E4E4E7] text-[#111111]'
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
              className="w-full py-2 px-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-[#111111] text-[11px] font-bold flex items-center justify-between hover:border-[#111111] smooth-tap"
            >
              <span>Gemini APIキーを無料で取得する · Google AI Studio</span>
              <span>↗</span>
            </a>
          )}
          <div className="flex items-center gap-2">
            <input
              type="password"
              value={byokDraft}
              onChange={(e) => setByokDraft(e.target.value)}
              placeholder={(props.byokAiProvider ?? 'gemini') === 'openai' ? 'sk-... OpenAI APIキー' : 'AIza... Gemini APIキー'}
              className="flex-1 bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3 py-2 text-[11.5px] font-num"
            />
            <button
              type="button"
              onClick={() => props.onSaveByokGeminiKey(byokDraft.trim())}
              className="px-3.5 py-2 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[11px] font-bold shrink-0"
            >
              保存
            </button>
          </div>
          <div className="p-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
            <div className="text-[10.5px] font-bold text-[#111111]">自分のAI APIキーを入れるとできること</div>
            {USER_BYOK_AI_CAPABILITIES.map((cap) => (
              <div key={cap.id} className="text-[10px] leading-[1.6]">
                <span className="font-bold text-[#111111]">{cap.title}</span>
                <span className="text-[#71717A] block">{cap.summary}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="p-3.5 rounded-3xl bg-[#FFFFFF] border border-[#E4E4E7]">
          <div className="flex items-center justify-between mb-2.5">
            <div>
              <div className="text-[12.5px] font-bold text-[#111111]">落書きアバター · No.01〜No.35</div>
              <div className="text-[10.5px] text-[#71717A]">
                現在: {props.customPhotoUrl ? 'アップロード写真' : `No.${curDoodle.no} ${curDoodle.name}`}
              </div>
            </div>
            <button
              onClick={props.onRollRandomDoodle}
              className="px-2.5 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[10.5px] font-semibold text-[#111111]"
            >
              ランダム切替
            </button>
          </div>
          <div className="max-h-[210px] overflow-y-auto no-scrollbar pr-0.5">
            <div className="grid grid-cols-5 gap-1.5">
              {DOODLE_LIST.map((d, idx) => {
                const isSel = !props.customPhotoUrl && props.doodleIdx === idx;
                return (
                  <button
                    key={d.no}
                    type="button"
                    onClick={() => props.onSelectDoodle(idx)}
                    className={`p-1 rounded-xl border flex flex-col items-center transition ${
                      isSel ? 'border-[#111111] border-[1.5px] bg-[#FFFFFF]' : 'border-[#E4E4E7] bg-[#FAFAFA] hover:bg-[#FFFFFF]'
                    }`}
                  >
                    <UserAvatar doodleIdx={idx} sizeClass="w-9 h-9" />
                    <span className={`font-num text-[8px] mt-0.5 ${isSel ? 'font-bold text-[#111111]' : 'text-[#71717A]'}`}>
                      No.{d.no}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="p-3.5 rounded-3xl bg-[#FFFFFF] border border-[#E4E4E7]">
          <div className="flex items-center justify-between">
            <div className="text-[12.5px] font-bold text-[#111111]">フォント設定</div>
            {props.fontId === 'custom' && props.customFontName && (
              <span className="px-2 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] text-[9.5px] font-semibold truncate max-w-[160px]">
                {props.customFontName}
              </span>
            )}
          </div>
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {FONT_PRESETS.map((f) => {
              const active = props.fontId === f.id;
              return (
                <button
                  key={f.id}
                  onClick={() => props.onSelectFontPreset(f.id)}
                  style={{ fontFamily: f.stack }}
                  className={`py-2 px-2 rounded-2xl border text-center transition ${
                    active ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] border-[#E4E4E7] text-[#111111]'
                  }`}
                >
                  <div className="text-[11px] font-bold truncate">{f.label}</div>
                </button>
              );
            })}
          </div>
          <label
            className={`mt-2 w-full py-2.5 px-3 rounded-2xl border border-dashed text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer hover:border-[#111111] transition ${
              props.fontId === 'custom' ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#111111]'
            }`}
          >
            <span>マイフォントを読み込む · .ttf / .otf / .woff2</span>
            <input
              type="file"
              accept=".ttf,.otf,.woff,.woff2"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) props.onLoadCustomFont(file);
              }}
            />
          </label>
        </div>

        <button
          onClick={props.onOpenRank}
          className="w-full p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between text-left hover:bg-[#F4F4F5]/70 transition"
        >
          <div>
            <div className="text-[12.5px] font-bold text-[#111111]">
              キャンパスランク: Lv.{rank.lv} {rank.label} · 学内上位 {rankData.topPercent}%
            </div>
            <div className="font-num text-[10.5px] text-[#71717A] mt-0.5 leading-[1.5]">
              推定 {rankData.estimatedRank.toLocaleString()}位/{rankData.activeUsers.toLocaleString()}人 · コミュニティ{RANK_POINT_UNIT}で自動昇格/降格 ›
            </div>
          </div>
        </button>

        <ReviewBoostBanner status={loadLocalReviewRewardStatus()} />

        <div className="space-y-1.5">
          <div className="px-1 text-[11px] font-bold tracking-wide text-[#71717A]">設定</div>
          <div className="rounded-2xl border border-[#E4E4E7] divide-y divide-[#E4E4E7] bg-[#FFFFFF]">
            <div className="p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-[13px] font-semibold text-[#111111]">ダークモード</div>
                <div className="text-[10.5px] text-[#71717A]">夜間テーマに切り替え</div>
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
                  className={`block w-5 h-5 rounded-full shadow-sm transition-transform ${
                    props.themeMode === 'dark' ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>
            {/* #9 Promotion / Alumni Role Separation Preview */}
          <div className="p-3.5 flex items-center justify-between gap-3">
            <div>
              <div className="text-[13px] font-semibold text-[#111111]">在学生 / OB・OG 分離モード</div>
              <div className="text-[10.5px] text-[#71717A]">
                在学生 / OB・OG切替
              </div>
            </div>
            <button
              type="button"
              onClick={props.onToggleAccountRoleMode}
              className={`px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 smooth-tap ${
                props.accountRoleMode === 'obog'
                  ? 'bg-[#111111] text-[#FFFFFF]'
                  : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111]'
              }`}
            >
              {props.accountRoleMode === 'obog' ? 'OB/OG' : '在学生'}
            </button>
          </div>
          <div className="p-3.5 flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[#111111]">
                <span>キャンパス外周 位置共有</span>
                {props.permLocation && <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />}
              </div>
              <div className="text-[10.5px] text-[#71717A] leading-[1.55]">
                入域〜退出 自動公開
              </div>
            </div>
            <button
              onClick={props.onToggleLocation}
              className={`px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 smooth-tap ${
                props.permLocation ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A]'
              }`}
            >
              {props.permLocation ? 'ON' : 'OFF'}
            </button>
          </div>
          <div className="p-3.5 flex items-center justify-between gap-3">
            <div>
              <div className="text-[13px] font-semibold text-[#111111]">プッシュ通知</div>
              <div className="text-[10.5px] text-[#71717A]">休講・新着メッセージ通知</div>
            </div>
            <button
              onClick={props.onTogglePush}
              className={`px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 smooth-tap ${
                props.permPush ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A]'
              }`}
            >
              {props.permPush ? 'ON' : 'OFF'}
            </button>
          </div>
          {props.onToggleFirstPeriodReminder && (
            <div className="p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-[13px] font-semibold text-[#111111]">1限 15分前リマインド</div>
                <div className="text-[10.5px] text-[#71717A]">08:45 通知</div>
              </div>
              <button
                onClick={props.onToggleFirstPeriodReminder}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 smooth-tap ${
                  props.firstPeriodReminder ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A]'
                }`}
              >
                {props.firstPeriodReminder ? 'ON' : 'OFF'}
              </button>
            </div>
          )}
          {props.onToggleClipboard && (
            <div className="p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-[13px] font-semibold text-[#111111]">クリップボード自動貼付</div>
                <div className="text-[10.5px] text-[#71717A]">認証コード自動入力</div>
              </div>
              <button
                onClick={props.onToggleClipboard}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 smooth-tap ${
                  props.permClipboard ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A]'
                }`}
              >
                {props.permClipboard ? 'ON' : 'OFF'}
              </button>
            </div>
          )}
          {props.onToggleCamera && (
            <div className="p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-[13px] font-semibold text-[#111111]">カメラ・写真アクセス</div>
                <div className="text-[10.5px] text-[#71717A]">OCR・画像用</div>
              </div>
              <button
                onClick={props.onToggleCamera}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 smooth-tap ${
                  props.permCamera ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A]'
                }`}
              >
                {props.permCamera ? 'ON' : 'OFF'}
              </button>
            </div>
          )}
          {props.onToggleCalendar && (
            <div className="p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-[13px] font-semibold text-[#111111]">OSカレンダー連携</div>
                <div className="text-[10.5px] text-[#71717A]">.ics 同期</div>
              </div>
              <button
                onClick={props.onToggleCalendar}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 smooth-tap ${
                  props.permCalendar ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A]'
                }`}
              >
                {props.permCalendar ? 'ON' : 'OFF'}
              </button>
            </div>
          )}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E4E4E7] divide-y divide-[#E4E4E7] bg-[#FFFFFF] text-[13px]">
          {isMasterUniversityEmail(verifiedEmail) && props.onOpenAdminModeration && (
            <button
              type="button"
              onClick={props.onOpenAdminModeration}
              className="w-full px-4 py-3 flex items-center justify-between text-left bg-[#FAFAFA] hover:bg-[#F4F4F5]"
            >
              <div>
                <div className="font-bold text-[#111111]">🛡️ 運営モデレーション · 本人確認・商用化チェック</div>
                <div className="text-[10px] text-[#71717A]">
                  マスター管理者専用コンソール（AI審査通過キュー・規約フラグ確認）
                </div>
              </div>
              <span className="text-[#111111] font-bold">›</span>
            </button>
          )}
          {(props.onStartInteractiveTutorial || props.onReplayTutorial) && (
            <button
              type="button"
              onClick={() => (props.onStartInteractiveTutorial ?? props.onReplayTutorial)?.()}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#FAFAFA]"
            >
              <span className="font-semibold text-[#111111]">インタラクティブチュートリアルを見る</span>
              <span className="flex items-center gap-1.5">
                {typeof props.tutorialCompletedCount === 'number' && typeof props.tutorialTotalCount === 'number' && (
                  <span className="font-num text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111]">
                    {props.tutorialCompletedCount} / {props.tutorialTotalCount}
                  </span>
                )}
                <span className="text-[#71717A]">›</span>
              </span>
            </button>
          )}
          {props.onExportBackup && (
            <div className="px-4 py-3 flex items-center justify-between gap-2">
              <div>
                <div className="font-medium text-[#111111]">ローカルデータバックアップ</div>
                <div className="text-[10px] text-[#71717A]">時間割・メモ・設定をJSONで保存／復元</div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={props.onExportBackup}
                  className="px-2.5 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[10.5px] font-bold text-[#111111]"
                >
                  書き出し
                </button>
                {props.onImportBackup && (
                  <label className="px-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold cursor-pointer">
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
            <button onClick={props.onClearBlockedAuthors} className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#FAFAFA]">
              <span className="font-medium text-[#111111]">ブロック中の投稿者を解除 · {props.blockedAuthorsCount}名</span>
              <span className="text-[#71717A]">›</span>
            </button>
          )}
          <button onClick={() => props.onOpenLegalCenter?.('terms')} className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#FAFAFA]">
            <span className="font-medium text-[#111111]">利用規約</span>
            <span className="text-[#71717A]">›</span>
          </button>
          <button onClick={() => props.onOpenLegalCenter?.('privacy')} className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#FAFAFA]">
            <span className="font-medium text-[#111111]">プライバシーポリシー・個人情報保護</span>
            <span className="text-[#71717A]">›</span>
          </button>
          <button onClick={() => props.onOpenLegalCenter?.('copyright')} className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#FAFAFA]">
            <span className="font-medium text-[#111111]">著作権・商標・権利侵害申告窓口</span>
            <span className="text-[#71717A]">›</span>
          </button>
          <button onClick={() => props.onOpenLegalCenter?.('official')} className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#FAFAFA]">
            <span className="font-medium text-[#111111]">大学法人・公式アカウント案内</span>
            <span className="text-[#71717A]">›</span>
          </button>
          <button onClick={() => setConfirmLogout(true)} className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#FAFAFA]">
            <span className="font-semibold text-[#111111]">ログアウト</span>
            <span className="text-[#71717A]">›</span>
          </button>
          <button onClick={() => setConfirmDelete(true)} className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#FAFAFA]">
            <span className="font-semibold text-[#EF4444]">アカウント削除</span>
            <span className="text-[#EF4444]">›</span>
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmLogout}
        title="ログアウトしますか？"
        message="ログアウトすると、再度ログインするまで保存データにアクセスできなくなります。"
        confirmLabel="ログアウト"
        danger
        onCancel={() => setConfirmLogout(false)}
        onConfirm={() => {
          setConfirmLogout(false);
          props.onLogout();
        }}
      />

      {confirmDelete && (
        <div className="absolute inset-0 z-50">
          <div onClick={() => setConfirmDelete(false)} className="absolute inset-0 bg-[#111111]/30" />
          <div className="absolute inset-x-5 top-1/2 -translate-y-1/2 bg-[#FFFFFF] rounded-3xl p-5 border border-[#E4E4E7] shadow-lg">
            <h3 className="text-[15px] font-bold text-[#111111]">アカウントを削除しますか？</h3>
            <p className="text-[12px] text-[#71717A] mt-1.5 leading-relaxed">
              退会すると保存した時間割・ランク・貢献Pt・プロフィール設定がすべて削除されます。なお、退会後<strong className="text-[#EF4444]">30日間</strong>は同じ大学メールアドレスでの再登録ができません（30日間再登録不可）。
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button onClick={() => setConfirmDelete(false)} className="py-2.5 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[12px] font-semibold text-[#111111]">
                キャンセル
              </button>
              <button onClick={props.onDeleteAccount} className="py-2.5 rounded-2xl bg-[#EF4444] text-[#FFFFFF] text-[12px] font-semibold">
                完全削除する
              </button>
            </div>
          </div>
        </div>
      )}

      {showQrModal && (
        <div className="absolute inset-0 z-50">
          <div onClick={() => setShowQrModal(false)} className="absolute inset-0 bg-[#111111]/30" />
          <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 bg-[#FFFFFF] rounded-3xl p-5 border border-[#E4E4E7] shadow-lg text-center space-y-3 max-h-[86dvh] overflow-y-auto no-scrollbar">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-[#111111]">マイQRコード · 友だち交換</h3>
              <button onClick={() => setShowQrModal(false)} className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]">
                ✕
              </button>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] inline-block">
              <svg viewBox="0 0 15 15" className="w-32 h-32 mx-auto">
                {buildQrMatrix(`${props.uni}:${props.nickname}:${props.faculty}`).map((row, r) =>
                  row.map((on, c) =>
                    on ? <rect key={`${r}-${c}`} x={c} y={r} width={0.92} height={0.92} rx={0.18} fill="#111111" /> : null
                  )
                )}
              </svg>
            </div>
            <div>
              <div className="text-[13px] font-bold text-[#111111]">{props.nickname || 'ゲスト'}</div>
              <div className="text-[11px] text-[#71717A]">
                {props.uni} · {props.faculty} {props.year}
              </div>
            </div>

            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={async () => {
                  const friendCode = `KOMANAVI-FRIEND:${encodeURIComponent(props.nickname || 'コマナビ生')}:${encodeURIComponent(props.uni)}:${encodeURIComponent(props.faculty || '')}`;
                  try {
                    await navigator.clipboard.writeText(friendCode);
                    setQrScanStatus('自分の友だち追加コードをコピーしました');
                  } catch {
                    setQrScanStatus(friendCode);
                  }
                }}
                className="flex-1 py-2 rounded-xl bg-[#F4F4F5] border border-[#E4E4E7] text-[11px] font-bold text-[#111111]"
              >
                📋 コードをコピー
              </button>
              <label className="flex-1 py-2 rounded-xl bg-[#F4F4F5] border border-[#E4E4E7] text-[11px] font-bold text-[#111111] cursor-pointer">
                📷 QR画像読取
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    try {
                      const BD = (window as unknown as {
                        BarcodeDetector?: new (opts: { formats: string[] }) => {
                          detect: (bmp: ImageBitmap) => Promise<Array<{ rawValue?: string }>>;
                        };
                      }).BarcodeDetector;
                      if (BD) {
                        const bmp = await createImageBitmap(file);
                        const detector = new BD({ formats: ['qr_code'] });
                        const results = await detector.detect(bmp);
                        const rawVal = results[0]?.rawValue ?? '';
                        if (rawVal) {
                          setQrCodeInput(rawVal);
                          setQrScanStatus('QRコードを読み取りました。「コードで追加」を押してください');
                          return;
                        }
                      }
                      setQrScanStatus('画像を解析できませんでした。下のテキスト欄に直接コードを貼り付けて追加できます');
                    } catch {
                      setQrScanStatus('この環境では画像QR読取に非対応です。コードを直接貼り付けてください');
                    }
                  }}
                />
              </label>
            </div>

            <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-left space-y-2">
              <div className="text-[10.5px] font-bold text-[#111111]">受け取った友だちコードで追加</div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={qrCodeInput}
                  onChange={(e) => setQrCodeInput(e.target.value)}
                  placeholder="KOMANAVI-FRIEND:名前:大学:学部"
                  className="flex-1 min-w-0 bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[10.5px] font-num"
                />
                <button
                  type="button"
                  onClick={() => {
                    const m = qrCodeInput.trim().match(/^KOMANAVI-FRIEND:([^:]+)(?::([^:]*))?(?::(.*))?$/i);
                    if (!m) {
                      setQrScanStatus('有効な KOMANAVI-FRIEND:... コードを入力してください');
                      return;
                    }
                    const parsedName = decodeURIComponent(m[1] || 'QR友だち');
                    const parsedUni = m[2] ? decodeURIComponent(m[2]) : undefined;
                    const parsedFaculty = m[3] ? decodeURIComponent(m[3]) : undefined;
                    props.onQrFriendAdded({ name: parsedName, uni: parsedUni, faculty: parsedFaculty });
                    setQrCodeInput('');
                    setShowQrModal(false);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold shrink-0"
                >
                  追加
                </button>
              </div>
              {qrScanStatus && <p className="text-[10px] text-[#059669] font-semibold">{qrScanStatus}</p>}
            </div>

            <button
              onClick={() => {
                props.onQrFriendAdded();
                setShowQrModal(false);
              }}
              className="w-full py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12px] font-bold"
            >
              デモ友だちで体験追加 · +50 EXP
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
