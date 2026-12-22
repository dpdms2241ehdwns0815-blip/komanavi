'use client';

import React, { useEffect, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { EditorialPhoto, KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { KomaAvatarLightbox } from '@/components/koma/KomaAvatarLightbox';
import { StarConnectSvg } from '@/components/koma/komaShared';
import { ModalPortal } from '@/components/ModalPortal';
import { TabletFloatingWindow } from '@/components/layout/TabletFloatingWindow';
import { UserAvatar } from '@/components/UserAvatar';
import { fetchFollowSummaryRemote, type CampusFollowSummary } from '@/lib/campusFollowService';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import type { KomaPhotoItem, KomaPurposeBadge, UniversityName } from '@/types/komanavi';

export interface MemberProfilePageData {
  id: string;
  name: string;
  avatarUrl?: string | null;
  doodleIdx: number;
  metaLine: string;
  universityName?: UniversityName | string;
  faculty?: string;
  yearLabel?: string;
  purposeBadge?: KomaPurposeBadge;
  isObOg?: boolean;
  isSelf?: boolean;
  groupRole?: 'manager' | 'sub_manager' | 'member';
  groupTitle?: string;
  bio?: string;
  birthplace?: string;
  focusAreas?: string;
  lifeStyle?: string;
  photos?: KomaPhotoItem[];
  commonCourses?: string[];
  freeSlots?: string[];
  voiceIntroUrl?: string;
  voiceIntroDurationSec?: number;
  liked?: boolean;
  matched?: boolean;
}

export interface MemberProfilePageProps {
  profile: MemberProfilePageData;
  allowDirectChat?: boolean;
  isMessagingApproved?: boolean;
  isFollowing?: boolean;
  isGuest?: boolean;
  showFollowStats?: boolean;
  showRequestFooter?: boolean;
  requestCooldownMessage?: string | null;
  playingVoice?: boolean;
  canKickFromGroup?: boolean;
  onClose: () => void;
  onStartDirectChat?: () => void;
  onEditMyProfile?: () => void;
  onToggleFollow?: () => void;
  onToggleVoicePlay?: () => void;
  onRequestLike?: () => void;
  onOpenMsgLike?: () => void;
  onRequireVerifyToast?: (msg: string) => void;
  onBlockOrReport?: () => void;
  onKickFromGroup?: () => void;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isMeaningfulText(val?: string | null): boolean {
  const t = (val ?? '').trim();
  return Boolean(t) && t !== '非公開' && t !== '未設定' && t !== '土日休み' && t !== '自分' && t !== '在学生';
}

type ProfileRowIconKey =
  | 'university'
  | 'faculty'
  | 'year'
  | 'purpose'
  | 'birthplace'
  | 'focus'
  | 'lifeStyle';

function CuteProfileRowIcon({ kind }: { kind: ProfileRowIconKey }) {
  const cls = 'w-[18px] h-[18px] shrink-0';
  switch (kind) {
    case 'university':
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <rect x="4" y="9.5" width="16" height="11" rx="3" fill="#E8F3FF" />
          <path
            d="M3.2 10.6c-.8 0-1.1-1-.5-1.5l8.1-6a2 2 0 0 1 2.4 0l8.1 6c.6.5.3 1.5-.5 1.5H3.2z"
            fill="#4B9BFF"
          />
          <circle cx="12" cy="7" r="1.4" fill="#FFF7D6" />
          <rect x="6.8" y="12.5" width="2.6" height="3" rx="1.1" fill="#93C5FD" />
          <rect x="14.6" y="12.5" width="2.6" height="3" rx="1.1" fill="#93C5FD" />
          <path d="M9.8 20.5v-4.2a2.2 2.2 0 0 1 4.4 0v4.2H9.8z" fill="#3182F6" />
          <rect x="3" y="19.5" width="18" height="2" rx="1" fill="#93C5FD" />
        </svg>
      );
    case 'faculty':
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <rect x="3" y="5" width="18" height="14.5" rx="3.2" fill="#4B9BFF" />
          <path
            d="M4.6 6.8a1.4 1.4 0 0 1 1.4-1.4h4.4c1 0 1.6.6 1.6 1.5v10.9c-.4-.7-1.1-1.1-2-1.1H6a1.4 1.4 0 0 1-1.4-1.4V6.8z"
            fill="#FFFFFF"
          />
          <path
            d="M19.4 6.8a1.4 1.4 0 0 0-1.4-1.4h-4.4c-1 0-1.6.6-1.6 1.5v10.9c.4-.7 1.1-1.1 2-1.1H18a1.4 1.4 0 0 0 1.4-1.4V6.8z"
            fill="#E8F3FF"
          />
          <path d="M6.8 9.2h3.1M6.8 12h2.7" stroke="#93C5FD" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M14.2 9.2h3.1M14.5 12h2.7" stroke="#93C5FD" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M15.6 16.5v3.4l1.1-.8 1.1.8v-3.4h-2.2z" fill="#FF8A94" />
        </svg>
      );
    case 'year':
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <path d="M6.3 11.4v4.4c0 1.6 2.6 3.2 5.7 3.2s5.7-1.6 5.7-3.2v-4.4L12 14.3l-5.7-2.9z" fill="#3182F6" />
          <path
            d="M11.1 4.6a2 2 0 0 1 1.8 0l8.3 4c.8.4.8 1.6 0 2l-8.3 4a2 2 0 0 1-1.8 0l-8.3-4c-.8-.4-.8-1.6 0-2l8.3-4z"
            fill="#60A5FA"
          />
          <circle cx="12" cy="9.6" r="1.2" fill="#FFF7D6" />
          <path d="M19.8 10.2v5.4" stroke="#FBBF24" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="19.8" cy="16.4" r="1.7" fill="#FBBF24" />
        </svg>
      );
    case 'purpose':
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="#FF8A94" />
          <circle cx="12" cy="12" r="5.9" fill="#FFFFFF" />
          <circle cx="12" cy="12" r="3" fill="#FF6B7B" />
          <circle cx="12" cy="12" r="1.2" fill="#FFF7D6" />
          <path d="M15.8 8.2 20 4" stroke="#3182F6" strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="20" cy="4" r="1.3" fill="#60A5FA" />
        </svg>
      );
    case 'birthplace':
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <ellipse cx="12" cy="20.4" rx="4.4" ry="1.6" fill="#DBEAFE" />
          <path
            d="M12 2.8c-4.1 0-7.3 3.1-7.3 7.1 0 4.8 5.2 9.4 6.7 10.6a1 1 0 0 0 1.2 0c1.5-1.2 6.7-5.8 6.7-10.6 0-4-3.2-7.1-7.3-7.1z"
            fill="#FF7E8B"
          />
          <circle cx="12" cy="9.9" r="3.1" fill="#FFFFFF" />
          <path d="M7.8 7.1a4.8 4.8 0 0 1 2.2-1.8" stroke="#FFD6DC" strokeWidth="1.4" strokeLinecap="round" fill="none" />
        </svg>
      );
    case 'focus':
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <path
            d="M10.5 3.6c.4-1 1.8-1 2.2 0l1.4 3.6c.3.7.8 1.2 1.5 1.5l3.6 1.4c1 .4 1 1.8 0 2.2l-3.6 1.4c-.7.3-1.2.8-1.5 1.5l-1.4 3.6c-.4 1-1.8 1-2.2 0l-1.4-3.6c-.3-.7-.8-1.2-1.5-1.5l-3.6-1.4c-1-.4-1-1.8 0-2.2l3.6-1.4c.7-.3 1.2-.8 1.5-1.5l1.4-3.6z"
            fill="#FBBF24"
          />
          <circle cx="18.6" cy="5.8" r="2.1" fill="#60A5FA" />
          <circle cx="5.4" cy="18.4" r="1.4" fill="#93C5FD" />
        </svg>
      );
    case 'lifeStyle':
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <path
            d="M8.6 6.2c0-.9.8-1.2.8-2.2M12.2 6.2c0-.9.8-1.2.8-2.2"
            stroke="#93C5FD"
            strokeWidth="1.6"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M17.2 10.2h1.6a2.6 2.6 0 0 1 0 5.2h-1.8"
            stroke="#60A5FA"
            strokeWidth="2.1"
            strokeLinecap="round"
            fill="none"
          />
          <path d="M5 9.2h12.2v5.3a5.8 5.8 0 0 1-5.8 5.8h-.6A5.8 5.8 0 0 1 5 14.5V9.2z" fill="#E8F3FF" />
          <rect x="5" y="12.1" width="12.2" height="3.2" rx="1" fill="#4B9BFF" />
          <ellipse cx="11.1" cy="9.2" rx="6.1" ry="1.8" fill="#C99A73" />
          <rect x="4" y="19.6" width="14.2" height="1.8" rx=".9" fill="#BFDBFE" />
        </svg>
      );
  }
}

export function MemberProfilePage({
  profile,
  allowDirectChat = true,
  isMessagingApproved = true,
  isFollowing = false,
  isGuest = false,
  showFollowStats = true,
  showRequestFooter = false,
  requestCooldownMessage,
  playingVoice = false,
  canKickFromGroup = false,
  onClose,
  onStartDirectChat,
  onEditMyProfile,
  onToggleFollow,
  onToggleVoicePlay,
  onRequestLike,
  onOpenMsgLike,
  onRequireVerifyToast,
  onBlockOrReport,
  onKickFromGroup,
}: MemberProfilePageProps) {
  useOverlayLock(true, onClose);
  useSystemBarOverride(true, {
    topColor: '#3182F6',
    bottomColor: '#FFFFFF',
    dark: true,
  });

  const [followSummary, setFollowSummary] = useState<CampusFollowSummary | null>(null);
  const [lightboxState, setLightboxState] = useState<{ mode: 'avatar' | 'gallery'; index: number } | null>(null);
  const [kickConfirm, setKickConfirm] = useState(false);

  const canFetchFollow = showFollowStats && !profile.isSelf && UUID_RE.test(profile.id);
  useEffect(() => {
    if (!canFetchFollow) {
      setFollowSummary(null);
      return;
    }
    let cancelled = false;
    void fetchFollowSummaryRemote(profile.id, { isGuest }).then((summary) => {
      if (!cancelled) setFollowSummary(summary);
    });
    return () => {
      cancelled = true;
    };
  }, [canFetchFollow, isFollowing, isGuest, profile.id]);

  const uploadedPhotos = (profile.photos ?? []).filter(
    (p) => Boolean(p?.customUrl) && !p.customUrl?.startsWith('/assets/doodles/')
  );
  const primaryPhotoUrl = profile.avatarUrl ?? uploadedPhotos[0]?.customUrl ?? null;
  const avatarPhotoItem: KomaPhotoItem | undefined = primaryPhotoUrl
    ? { scene: 'campus_coffee', caption: uploadedPhotos[0]?.caption ?? '', customUrl: primaryPhotoUrl }
    : undefined;

  const hasBio = isMeaningfulText(profile.bio);
  const infoRows: Array<{ label: string; value: string; icon: ProfileRowIconKey }> = [
    ...(isMeaningfulText(profile.universityName)
      ? [{ label: '所属大学', value: String(profile.universityName), icon: 'university' as const }]
      : []),
    ...(isMeaningfulText(profile.faculty)
      ? [{ label: '学部', value: String(profile.faculty), icon: 'faculty' as const }]
      : []),
    ...(isMeaningfulText(profile.yearLabel)
      ? [{ label: '学年', value: String(profile.yearLabel), icon: 'year' as const }]
      : []),
    ...(isMeaningfulText(profile.purposeBadge)
      ? [{ label: '目的', value: String(profile.purposeBadge), icon: 'purpose' as const }]
      : []),
    ...(isMeaningfulText(profile.birthplace)
      ? [{ label: '出身地', value: String(profile.birthplace), icon: 'birthplace' as const }]
      : []),
    ...(isMeaningfulText(profile.focusAreas)
      ? [{ label: '興味・テーマ', value: String(profile.focusAreas), icon: 'focus' as const }]
      : []),
    ...(isMeaningfulText(profile.lifeStyle)
      ? [{ label: '大学生活', value: String(profile.lifeStyle), icon: 'lifeStyle' as const }]
      : []),
  ];

  const hasSecondaryActions =
    !profile.isSelf && Boolean(onToggleFollow || (profile.voiceIntroUrl && onToggleVoicePlay));

  const handleDirectChatTap = () => {
    if (!onStartDirectChat) return;
    if (!isMessagingApproved) {
      onRequireVerifyToast?.('本人確認が完了すると1:1トークを送れます');
      return;
    }
    onStartDirectChat();
  };

  return (
    <ModalPortal>
      <TabletFloatingWindow
        zIndexClass="z-[65]"
        mobileBgClass="bg-[var(--kn-bg)]"
        widthClass="lg:w-[min(560px,calc(100%-48px))]"
        heightClass="lg:h-[min(88dvh,840px)]"
        onBackdropClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${profile.name}のプロフィール`}
          data-no-chapter-swipe="strict"
          className="relative w-full h-full flex flex-col bg-[var(--kn-bg)] overflow-hidden anim-slide lg:animate-none"
        >
          {/* Scrollable Full-Screen Single Page */}
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar">
            {/* Clean Toss Blue Aurora Banner (No Center Title — Spacious Back/Report Only) */}
            <div className="kn-toss-credit-card rounded-b-[28px] pt-[max(12px,var(--sat))] lg:pt-4 pb-[108px] px-4">
            <div className="flex items-center justify-between gap-2 min-h-[40px]">
              <button
                type="button"
                aria-label="戻る"
                onClick={onClose}
                className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center shrink-0 transition-colors kn-press smooth-tap"
              >
                <AppIcon name="chevronLeft" className="w-5 h-5" />
              </button>
              {!profile.isSelf && onBlockOrReport ? (
                <button
                  type="button"
                  onClick={onBlockOrReport}
                  className="h-9 px-3.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-[12px] font-bold whitespace-nowrap shrink-0 transition-colors kn-press smooth-tap"
                >
                  通報
                </button>
              ) : (
                <span className="w-9 shrink-0" aria-hidden="true" />
              )}
            </div>
          </div>

          {/* Overlapping Pure-White Identity Card & Centered 92px Avatar */}
          <div className="px-4 -mt-[52px] relative z-10">
            <section className="rounded-[24px] bg-[var(--kn-surface)] shadow-[0_10px_30px_-10px_rgba(25,31,40,0.08)] px-5 pt-0 pb-5 flex flex-col items-center text-center">
              <button
                type="button"
                aria-label={`${profile.name}のプロフィール写真を見る`}
                onClick={() => setLightboxState({ mode: 'avatar', index: 0 })}
                className="relative -mt-[46px] rounded-full ring-[4px] ring-[var(--kn-surface)] shadow-[0_8px_22px_rgba(25,31,40,0.14)] bg-[var(--kn-surface)] shrink-0 cursor-pointer smooth-tap focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--kn-border-focus)]"
              >
                {avatarPhotoItem ? (
                  <KomaPhotoAvatar
                    photo={avatarPhotoItem}
                    doodleIdx={profile.doodleIdx}
                    name={profile.name}
                    sizeClass="w-[92px] h-[92px]"
                  />
                ) : (
                  <UserAvatar
                    doodleIdx={profile.doodleIdx}
                    customPhotoUrl={primaryPhotoUrl}
                    sizeClass="w-[92px] h-[92px]"
                  />
                )}
                {uploadedPhotos.length > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-[var(--kn-surface)] ring-2 ring-[var(--kn-surface)] shadow-[0_3px_10px_rgba(25,31,40,0.16)] text-[var(--kn-brand)] flex items-center justify-center"
                  >
                    <AppIcon name="camera" className="w-3.5 h-3.5" />
                  </span>
                )}
              </button>

              <div className="mt-3 flex items-center justify-center gap-1.5 flex-wrap max-w-full">
                <h1 className="text-[21px] font-extrabold tracking-[-0.025em] text-[var(--kn-text-primary)] leading-tight [overflow-wrap:anywhere]">
                  {profile.name}
                </h1>
                {profile.isSelf && (
                  <span className="px-2 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] shrink-0">
                    自分
                  </span>
                )}
                {profile.groupRole === 'manager' && (
                  <span className="px-2 py-0.5 kn-tag bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] shrink-0">
                    マネージャー
                  </span>
                )}
                {profile.groupRole === 'sub_manager' && (
                  <span className="px-2 py-0.5 kn-tag kn-chat-sub-manager shrink-0">
                    副マネージャー
                  </span>
                )}
                {profile.isObOg && (
                  <span className="px-2 py-0.5 kn-tag bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] shrink-0">
                    OB/OG
                  </span>
                )}
              </div>

              <p className="mt-1 text-[13px] font-medium text-[var(--kn-text-secondary)] [overflow-wrap:anywhere]">
                {profile.metaLine}
              </p>

              {followSummary && !profile.isSelf && (
                <p className="mt-1.5 font-num tabular-nums text-[12px] font-semibold text-[var(--kn-text-muted)]">
                  {followSummary.followingCount} フォロー · {followSummary.followerCount} フォロワー
                </p>
              )}

              {(profile.groupTitle || profile.purposeBadge) && (
                <div className="mt-2.5 flex items-center justify-center gap-1.5 flex-wrap max-w-full">
                  {profile.groupTitle && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 kn-tag bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)] max-w-full">
                      <AppIcon name="users" className="w-3 h-3 shrink-0" />
                      <span className="truncate">{profile.groupTitle}</span>
                    </span>
                  )}
                  {profile.purposeBadge && (
                    <span className="px-2.5 py-1 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]">
                      {profile.purposeBadge}
                    </span>
                  )}
                </div>
              )}

              {/* Compact Secondary Actions Only (Primary 1:1 Chat Lives Exclusively in Sticky Footer) */}
              {hasSecondaryActions && (
                <div className="mt-3.5 pt-3.5 border-t border-[var(--kn-border-subtle)] w-full flex items-center justify-center gap-2">
                  {onToggleFollow && (
                    <button
                      type="button"
                      aria-pressed={isFollowing}
                      onClick={onToggleFollow}
                      className={`flex-1 min-h-[44px] px-4 rounded-[14px] text-[13.5px] font-bold inline-flex items-center justify-center gap-2 transition-colors duration-150 kn-press smooth-tap ${
                        isFollowing
                          ? 'bg-[#F2F4F6] hover:bg-[#E7EBEF] text-[#333D4B]'
                          : 'kn-toss-credit-bar-fill text-white shadow-[0_8px_18px_-8px_rgba(49,130,246,0.42)]'
                      }`}
                    >
                      {isFollowing ? (
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.1"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="w-[16px] h-[16px] shrink-0"
                          aria-hidden="true"
                        >
                          <circle cx="9.5" cy="8" r="3.5" />
                          <path d="M3.5 19c0-3 2.7-5.2 6-5.2s6 2.2 6 5.2" />
                          <path d="M16.5 11.5l2 2 3.5-4" />
                        </svg>
                      ) : (
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.1"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="w-[16px] h-[16px] shrink-0"
                          aria-hidden="true"
                        >
                          <circle cx="9.5" cy="8" r="3.5" />
                          <path d="M3.5 19c0-3 2.7-5.2 6-5.2s6 2.2 6 5.2" />
                          <path d="M19 8v6M16 11h6" />
                        </svg>
                      )}
                      <span>{isFollowing ? 'フォロー中' : 'フォローする'}</span>
                    </button>
                  )}
                  {profile.voiceIntroUrl && onToggleVoicePlay && (
                    <button
                      type="button"
                      onClick={onToggleVoicePlay}
                      aria-label={playingVoice ? '音声を停止' : '音声プロフィールを再生'}
                      className={`${onToggleFollow ? 'px-4 shrink-0' : 'flex-1 px-4'} min-h-[42px] rounded-[14px] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors kn-press smooth-tap ${
                        playingVoice
                          ? 'bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)]'
                          : 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)]'
                      }`}
                    >
                      <AppIcon name={playingVoice ? 'pause' : 'mic'} className="w-4 h-4 shrink-0 text-[var(--kn-brand)]" />
                      <span>{playingVoice ? '停止' : '音声を聴く'}</span>
                    </button>
                  )}
                </div>
              )}
            </section>
          </div>

          {/* Pure-White Unified Shadow Info Cards Stack */}
          <div className={`px-4 pb-6 space-y-3 ${hasBio ? 'pt-3.5' : 'pt-3'}`}>
            {/* Uploaded Photo Gallery */}
            {uploadedPhotos.length > 0 && (
              <section className="rounded-[22px] bg-[var(--kn-surface)] shadow-[0_2px_12px_-2px_rgba(25,31,40,0.05)] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[12px] font-bold text-[var(--kn-text-secondary)]">写真</h2>
                  <span className="font-num tabular-nums text-[11px] font-semibold text-[var(--kn-text-muted)]">
                    {uploadedPhotos.length}枚
                  </span>
                </div>
                <div className={`grid gap-2 ${uploadedPhotos.length === 1 ? 'grid-cols-1' : uploadedPhotos.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                  {uploadedPhotos.map((ph, idx) => (
                    <button
                      key={`${ph.customUrl}-${idx}`}
                      type="button"
                      aria-label={`写真 ${idx + 1}枚目を拡大`}
                      onClick={() => setLightboxState({ mode: 'gallery', index: idx })}
                      className={`relative rounded-[16px] overflow-hidden bg-[var(--kn-surface-subtle)] kn-press smooth-tap ${
                        uploadedPhotos.length === 1 ? 'aspect-[4/3]' : 'aspect-square'
                      }`}
                    >
                      <EditorialPhoto scene={ph.scene} caption={ph.caption} customUrl={ph.customUrl} />
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Self Introduction / Bio */}
            {hasBio && (
              <section className="rounded-[22px] bg-[var(--kn-surface)] shadow-[0_2px_12px_-2px_rgba(25,31,40,0.05)] p-4 space-y-1.5">
                <h2 className="text-[12px] font-bold text-[var(--kn-text-secondary)]">自己紹介</h2>
                <p className="text-[14px] leading-[1.68] text-[var(--kn-text-primary)] whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {profile.bio!.trim()}
                </p>
              </section>
            )}

            {/* Campus Profile Rows (Light-Blue Icon Badges, No Duplicate Group Row) */}
            {infoRows.length > 0 && (
              <section className="rounded-[22px] bg-[var(--kn-surface)] shadow-[0_2px_12px_-2px_rgba(25,31,40,0.05)] overflow-hidden">
                <div className="px-4 pt-3.5 pb-1">
                  <h2 className="text-[12px] font-bold text-[var(--kn-text-secondary)]">基本プロフィール</h2>
                </div>
                <div className="divide-y divide-[var(--kn-border-subtle)]">
                  {infoRows.map((row) => (
                    <div key={row.label} className="px-4 py-3.5 flex items-center justify-between gap-4">
                      <span className="inline-flex items-center gap-2.5 text-[13px] font-medium text-[var(--kn-text-secondary)] shrink-0">
                        <CuteProfileRowIcon kind={row.icon} />
                        <span>{row.label}</span>
                      </span>
                      <span className="text-[13.5px] font-semibold text-[var(--kn-text-primary)] text-right min-w-0 [overflow-wrap:anywhere]">
                        {row.value}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Common Courses */}
            {(profile.commonCourses?.length ?? 0) > 0 && (
              <section className="rounded-[22px] bg-[var(--kn-surface)] shadow-[0_2px_12px_-2px_rgba(25,31,40,0.05)] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[12px] font-bold text-[var(--kn-text-secondary)]">共通の履修授業</h2>
                  <span className="font-num tabular-nums text-[11px] font-semibold text-[var(--kn-text-muted)]">
                    {profile.commonCourses!.length}科目
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {profile.commonCourses!.map((course) => (
                    <span
                      key={course}
                      className="px-3 py-1 rounded-full bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)] text-[12px] font-bold"
                    >
                      {course}
                    </span>
                  ))}
                </div>
              </section>
            )}

            {/* Common Free Slots */}
            {(profile.freeSlots?.length ?? 0) > 0 && (
              <section className="rounded-[22px] bg-[var(--kn-surface)] shadow-[0_2px_12px_-2px_rgba(25,31,40,0.05)] p-4 space-y-2.5">
                <h2 className="text-[12px] font-bold text-[var(--kn-text-secondary)]">共通の空きコマ</h2>
                <div className="flex flex-wrap gap-1.5">
                  {profile.freeSlots!.map((slot) => (
                    <span
                      key={slot}
                      className="px-3 py-1 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[12px] font-semibold"
                    >
                      {slot}
                    </span>
                  ))}
                </div>
              </section>
            )}

            {/* Voice Profile Card (Toss Blue Gradient Play Button) */}
            {profile.voiceIntroUrl && onToggleVoicePlay && (
              <section className="rounded-[22px] bg-[var(--kn-surface)] shadow-[0_2px_12px_-2px_rgba(25,31,40,0.05)] p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-[14px] bg-[var(--kn-badge-blue-bg)] text-[var(--kn-brand)] flex items-center justify-center shrink-0">
                    <AppIcon name="mic" className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-bold text-[var(--kn-text-primary)]">音声プロフィール</div>
                    <div className="font-num text-[11.5px] text-[var(--kn-text-secondary)] mt-0.5">
                      {profile.voiceIntroDurationSec ? `${profile.voiceIntroDurationSec}秒クリップ` : 'タップして聴く'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onToggleVoicePlay}
                  className="kn-toss-credit-card px-4 h-9 rounded-full text-white text-[12px] font-bold inline-flex items-center gap-1.5 shrink-0 kn-press smooth-tap"
                >
                  <AppIcon name={playingVoice ? 'pause' : 'play'} className="w-3 h-3" />
                  <span>{playingVoice ? '停止' : '再生'}</span>
                </button>
              </section>
            )}

            {/* Group Manager Kick Action */}
            {!profile.isSelf && canKickFromGroup && onKickFromGroup && (
              <section className="rounded-[22px] bg-[var(--kn-surface)] shadow-[0_2px_12px_-2px_rgba(25,31,40,0.05)] p-3.5">
                {kickConfirm ? (
                  <div className="space-y-2.5">
                    <p className="text-[12.5px] font-semibold text-[var(--kn-text-primary)] px-1">
                      {profile.name}さんをこのグループから退出させますか？
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setKickConfirm(false)}
                        className="min-h-[42px] rounded-[14px] bg-[var(--kn-surface-subtle)] text-[13px] font-bold text-[var(--kn-text-secondary)] kn-press smooth-tap"
                      >
                        キャンセル
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setKickConfirm(false);
                          onKickFromGroup();
                        }}
                        className="min-h-[42px] rounded-[14px] bg-[var(--kn-status-danger)] text-[var(--kn-brand-ink)] text-[13px] font-bold kn-press smooth-tap"
                      >
                        退出させる
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setKickConfirm(true)}
                    className="w-full min-h-[44px] rounded-[14px] text-[13px] font-bold text-[var(--kn-status-danger)] hover:bg-[var(--kn-badge-pink-bg)] transition-colors kn-press smooth-tap"
                  >
                    このグループから退出させる
                  </button>
                )}
              </section>
            )}
          </div>
        </div>

        {/* Sticky Safe-Area Primary Action Footer (Single Toss Blue Gradient CTA) */}
        <footer className="shrink-0 bg-[var(--kn-surface)] border-t border-[var(--kn-border-subtle)] px-4 pt-3 pb-[max(14px,var(--sab))]">
          {profile.isSelf ? (
            onEditMyProfile ? (
              <button
                type="button"
                onClick={onEditMyProfile}
                className="kn-toss-credit-card w-full min-h-[50px] px-4 rounded-[18px] text-white text-[15px] font-bold inline-flex items-center justify-center gap-2 kn-press smooth-tap"
              >
                <AppIcon name="edit" className="w-4 h-4 shrink-0" />
                <span>プロフィールを編集</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[50px] px-4 rounded-[18px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[15px] font-bold transition-colors kn-press smooth-tap"
              >
                閉じる
              </button>
            )
          ) : allowDirectChat && onStartDirectChat ? (
            <button
              type="button"
              onClick={handleDirectChatTap}
              className={`w-full min-h-[50px] px-4 rounded-[18px] text-[15px] font-bold inline-flex items-center justify-center gap-2 kn-press smooth-tap ${
                isMessagingApproved
                  ? 'kn-toss-credit-card text-white'
                  : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)]'
              }`}
            >
              <AppIcon name={isMessagingApproved ? 'message' : 'lock'} className="w-[18px] h-[18px] shrink-0" />
              <span>{isMessagingApproved ? '1:1トークを送る' : '事務局承認待ち'}</span>
            </button>
          ) : showRequestFooter ? (
            <div className="flex items-center gap-2.5">
              {onRequestLike && (
                <button
                  type="button"
                  onClick={onRequestLike}
                  className={`flex-1 min-w-0 h-12 px-3 rounded-[18px] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors smooth-tap ${
                    requestCooldownMessage
                      ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] opacity-70'
                      : profile.liked
                        ? 'bg-[var(--kn-surface)] ring-1 ring-inset ring-[var(--kn-text-primary)] text-[var(--kn-text-primary)]'
                        : 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)]'
                  }`}
                >
                  <StarConnectSvg filled={Boolean(profile.liked)} className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {requestCooldownMessage ? '申請制限中' : profile.liked ? 'リクエスト済' : 'トーク申請'}
                  </span>
                </button>
              )}
              {profile.matched && onStartDirectChat ? (
                <button
                  type="button"
                  onClick={handleDirectChatTap}
                  className={`flex-1 min-w-0 h-12 px-3 rounded-[18px] text-[13px] font-bold whitespace-nowrap inline-flex items-center justify-center gap-1.5 kn-press smooth-tap ${
                    isMessagingApproved
                      ? 'kn-toss-credit-card text-white'
                      : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)]'
                  }`}
                >
                  <AppIcon name={isMessagingApproved ? 'message' : 'lock'} className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{isMessagingApproved ? 'メッセージを送る' : '事務局承認待ち'}</span>
                </button>
              ) : onOpenMsgLike ? (
                <button
                  type="button"
                  onClick={() => {
                    if (!isMessagingApproved) {
                      onRequireVerifyToast?.('本人確認が完了するとトーク申請できます');
                      return;
                    }
                    onOpenMsgLike();
                  }}
                  className={`flex-[1.25] min-w-0 h-12 px-3 rounded-[18px] text-[13px] font-bold whitespace-nowrap inline-flex items-center justify-center gap-1.5 kn-press smooth-tap ${
                    isMessagingApproved
                      ? 'kn-toss-credit-card text-white'
                      : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)]'
                  }`}
                >
                  {!isMessagingApproved && <AppIcon name="lock" className="w-3.5 h-3.5 shrink-0" />}
                  <span className="truncate">{isMessagingApproved ? 'トーク申請' : '事務局承認待ち'}</span>
                </button>
              ) : null}
            </div>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[50px] px-4 rounded-[18px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[14.5px] font-bold transition-colors kn-press smooth-tap"
            >
              トークに戻る
            </button>
          )}
        </footer>
      </div>
      </TabletFloatingWindow>

      <KomaAvatarLightbox
        open={lightboxState !== null}
        name={profile.name}
        subtitle={profile.metaLine}
        customPhotoUrl={lightboxState?.mode === 'avatar' ? primaryPhotoUrl ?? undefined : undefined}
        doodleIdx={lightboxState?.mode === 'avatar' && !primaryPhotoUrl ? profile.doodleIdx : undefined}
        photos={lightboxState?.mode === 'gallery' ? uploadedPhotos : undefined}
        photoIndex={lightboxState?.index ?? 0}
        onChangePhotoIndex={(nextIdx) =>
          setLightboxState((prev) => (prev ? { ...prev, index: nextIdx } : null))
        }
        onClose={() => setLightboxState(null)}
      />
    </ModalPortal>
  );
}
