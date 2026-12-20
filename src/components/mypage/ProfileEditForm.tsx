'use client';
import type { ChangeEvent, ReactNode } from 'react';
import { UserAvatar } from '@/components/UserAvatar';
import { AppIcon } from '@/components/AppIcon';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import { computeCampusRankProfile } from '@/data/constants';
import type { AccountRoleMode, UniversityName, VerificationTier } from '@/types/komanavi';

interface ProfileEditFormProps {
  uni: UniversityName;
  email: string;
  isAdminUser?: boolean;
  nickname: string;
  faculty: string;
  year: string;
  doodleIdx: number;
  customPhotoUrl: string | null;
  exp: number;
  peerDriftPts?: number;
  accountRoleMode: AccountRoleMode;
  verificationTier?: VerificationTier;
  isGuest?: boolean;
  syncStatusLabel?: string;
  pendingSyncCount?: number;
  isRemoteSynced?: boolean;
  onOpenRank: () => void;
  onRollRandomDoodle: () => void;
  onRemovePhoto: () => void;
  onPhotoFile: (event: ChangeEvent<HTMLInputElement>) => void;
  photoUploadError: string | null;
  editForm: ReactNode;
  onOpenAvatar: () => void;
  onOpenQr: () => void;
}

export function ProfileEditForm(props: ProfileEditFormProps) {
  const verifiedEmail = props.email.trim();

  return (
    <>
      <div className="kn-section-card w-full min-w-0 max-w-full box-border overflow-hidden !p-0">
        <div className="kn-toss-credit-card p-4">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => props.onOpenAvatar()}
              aria-label="プロフィール写真を大きく表示"
              className="min-h-[44px] min-w-[44px] relative rounded-full shrink-0 cursor-pointer smooth-tap kn-press ring-2 ring-white/45 shadow-[var(--kn-shadow-sm)] focus-visible:outline-white"
            >
              <UserAvatar doodleIdx={props.doodleIdx} customPhotoUrl={props.customPhotoUrl} sizeClass="w-16 h-16 shrink-0" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[18px] font-extrabold tracking-[-0.02em] text-[var(--kn-brand-ink)] truncate">
                  {props.isGuest ? props.nickname || 'ゲストユーザー' : props.nickname || '未設定'}
                </span>
                {props.isGuest ? (
                  <span className="px-2 py-0.5 rounded-full bg-white/20 text-[11px] font-bold text-[var(--kn-brand-ink)] shrink-0">
                    端末に保存中
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-white/20 text-[11px] font-bold text-[var(--kn-brand-ink)] shrink-0">
                    {props.verificationTier === 'provisional_freshman'
                      ? '2027新入生(仮)'
                      : props.accountRoleMode === 'obog'
                        ? 'OB/OG'
                        : '在学認証済'}
                  </span>
                )}
                {!props.isGuest && Boolean(props.isAdminUser) && (
                  <span className="px-2 py-0.5 rounded-full bg-white/25 text-[11px] font-bold text-[var(--kn-brand-ink)] shrink-0">
                    マスター全大学
                  </span>
                )}
              </div>
              <div className="font-num text-[12px] font-medium text-white/90 mt-0.5 truncate">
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
                      className="min-h-[44px] min-w-[44px] inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/20 hover:bg-white/30 text-[11px] font-bold text-[var(--kn-brand-ink)] font-num shrink-0 transition-colors smooth-tap kn-press"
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
                        ? 'bg-[var(--kn-chat-highlight)] kn-live-breathe'
                        : props.isRemoteSynced
                          ? 'bg-[var(--accent-pastel-green)]'
                          : 'bg-[var(--kn-chat-highlight)]'
                    }`}
                  />
                  <span className="font-num">
                    {(props.pendingSyncCount ?? 0) > 0
                      ? `未送信キュー ${props.pendingSyncCount}件（自動同期）`
                      : props.syncStatusLabel}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 w-full min-w-0">
            <label className="min-w-[44px] h-[44px] px-2 rounded-xl bg-[var(--kn-surface)] text-[var(--kn-badge-blue-ink)] hover:bg-[var(--kn-surface-subtle)] text-[12px] font-bold flex items-center justify-center gap-1 cursor-pointer shadow-[var(--kn-shadow-xs)] transition-colors smooth-tap kn-press">
              <AppIcon name="camera" className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">写真変更</span>
              <input type="file" accept={UNIVERSAL_IMAGE_ACCEPT} className="hidden" onChange={props.onPhotoFile} />
            </label>
            <button
              type="button"
              onClick={props.onOpenQr}
              className="min-w-[44px] kn-toss-credit-subtile h-[44px] px-2 rounded-xl hover:bg-white/25 text-[var(--kn-brand-ink)] text-[12px] font-bold flex items-center justify-center gap-1 transition-colors smooth-tap kn-press"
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
              className="min-w-[44px] kn-toss-credit-subtile h-[44px] px-2 rounded-xl hover:bg-white/25 text-[var(--kn-brand-ink)] text-[12px] font-bold flex items-center justify-center gap-1 transition-colors smooth-tap kn-press"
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
              className="min-h-[44px] min-w-[44px] text-[12px] font-semibold text-[var(--kn-text-muted)] hover:text-[var(--kn-status-danger)] px-1.5 py-0.5 rounded-lg transition-colors smooth-tap kn-press"
            >
              プロフィール写真を削除
            </button>
          </div>
        )}
        {props.photoUploadError && (
          <p role="alert" className="text-[11px] font-semibold text-[var(--kn-status-danger)]">
            {props.photoUploadError}
          </p>
        )}

        {props.editForm}
        </div>
      </div>
    </>
  );
}
