'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { CampusFollowListSheet } from '@/components/koma/CampusFollowListSheet';
import { useCategorySwipe, useCommunitySwipe } from '@/components/koma/useCommunitySwipe';
import { EditorialPhoto, KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { KomaAvatarLightbox } from '@/components/koma/KomaAvatarLightbox';
import { StarConnectSvg } from '@/components/koma/komaShared';
import { ModalPortal } from '@/components/ModalPortal';
import { TabletFloatingWindow } from '@/components/layout/TabletFloatingWindow';
import { UserAvatar } from '@/components/UserAvatar';
import { fetchFollowSummaryRemote, type CampusFollowSummary, type FollowListKind } from '@/lib/campusFollowService';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import type { KomaPhotoItem, KomaPurposeBadge, UniversityName } from '@/types/komanavi';
import type { CampusFeedPost } from '@/lib/campusFeed';
import type { CampusGroupRoom } from '@/lib/campusGroups';
import { CachedNextImage } from '@/components/CachedImage';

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
  interests?: string;
  themes?: string;
  lifeStyle?: string;
  photos?: KomaPhotoItem[];
  commonCourses?: string[];
  freeSlots?: string[];
  voiceIntroUrl?: string;
  voiceIntroDurationSec?: number;
  liked?: boolean;
  matched?: boolean;
  showFollowStats?: boolean;
  showGroups?: boolean;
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
  joinedGroups?: CampusGroupRoom[];
  authoredFeeds?: CampusFeedPost[];
  activityLoading?: boolean;
  feedsError?: boolean;
  groupsError?: boolean;
  onRetryActivity?: () => void;
  initialTab?: 'feeds' | 'groups' | 'info';
  currentUserId?: string | null;
  followingIds?: string[];
  knownUsers?: Array<{ id: string; nickname: string; avatarUrl?: string | null; doodleIdx?: number; faculty?: string; grade?: string }>;
  onToggleFollowById?: (targetId: string) => Promise<void> | void;
  onOpenGroup?: (roomId: string) => void;
  onOpenFeedPost?: (postId: string) => void;
  bottomChrome?: React.ReactNode;
  onSwipeToTalk?: () => void;
  onCreatePost?: () => void;
  onExploreGroups?: () => void;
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
  | 'theme'
  | 'lifeStyle';

function CuteProfileRowIcon({ kind }: { kind: ProfileRowIconKey }) {
  const cls = 'w-[19px] h-[19px] shrink-0';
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
    case 'theme':
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden="true">
          <path
            d="M5.2 4.8a2.2 2.2 0 0 1 2.2-2.2h6.8c.6 0 1.2.2 1.6.7l4.2 4.2c.9.9.9 2.3 0 3.2l-6.1 6.1c-.9.9-2.3.9-3.2 0l-4.2-4.2c-.4-.4-.7-1-.7-1.6V4.8z"
            fill="#E8F3FF"
          />
          <path
            d="M7.4 2.6h6.8c.6 0 1.2.2 1.6.7l4.2 4.2c.9.9.9 2.3 0 3.2l-1.8 1.8-7.9-7.9 1.6-1.6c-.4-.3-1-.4-1.5-.4H7.4z"
            fill="#60A5FA"
          />
          <circle cx="9.6" cy="7.2" r="1.6" fill="#3182F6" />
          <path d="M5.6 14.5l4.2 4.2c.8.8 2 .8 2.8 0l2.2-2.2" stroke="#93C5FD" strokeWidth="1.8" strokeLinecap="round" fill="none" />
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
  joinedGroups,
  authoredFeeds,
  activityLoading = false,
  feedsError = false,
  groupsError = false,
  onRetryActivity,
  initialTab = 'feeds',
  currentUserId,
  followingIds = [],
  knownUsers = [],
  onToggleFollowById,
  onOpenGroup,
  onOpenFeedPost,
  bottomChrome,
  onSwipeToTalk,
  onCreatePost,
  onExploreGroups,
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
    topColor: '#EBF4FF',
    bottomColor: '#FFFFFF',
    dark: false,
  });

  const [followSummary, setFollowSummary] = useState<CampusFollowSummary | null>(null);
  const [lightboxState, setLightboxState] = useState<{ mode: 'avatar' | 'gallery'; index: number } | null>(null);
  const [kickConfirm, setKickConfirm] = useState(false);
  const [activeTab, setActiveTab] = useState<'feeds' | 'groups' | 'info'>(initialTab);
  const [tabAnimClass, setTabAnimClass] = useState('');
  const [followListKind, setFollowListKind] = useState<FollowListKind | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const tabBarRef = useRef<HTMLDivElement | null>(null);
  const indicatorRef = useRef<HTMLSpanElement | null>(null);
  useOverlayLock(Boolean(followListKind), () => setFollowListKind(null));

  useEffect(() => {
    setActiveTab(initialTab);
    setTabAnimClass('');
  }, [profile.id, initialTab]);

  const allowFollowStatsVisible = Boolean(profile.isSelf || profile.showFollowStats !== false);
  const allowGroupsVisible = Boolean(profile.isSelf || profile.showGroups !== false);
  const canOpenFollowList = Boolean(showFollowStats && allowFollowStatsVisible && UUID_RE.test(profile.id) && onToggleFollowById);
  const canFetchFollow = showFollowStats && allowFollowStatsVisible && UUID_RE.test(profile.id);
  const effectiveActiveTab: 'feeds' | 'groups' | 'info' =
    activeTab === 'groups' && !allowGroupsVisible ? 'feeds' : activeTab;
  const visibleTabIds = useMemo<Array<'feeds' | 'groups' | 'info'>>(
    () => (allowGroupsVisible ? ['feeds', 'groups', 'info'] : ['feeds', 'info']),
    [allowGroupsVisible]
  );
  const switchTab = useCallback(
    (nextTab: 'feeds' | 'groups' | 'info') => {
      if (nextTab === effectiveActiveTab) return;
      const fromIdx = visibleTabIds.indexOf(effectiveActiveTab);
      const toIdx = visibleTabIds.indexOf(nextTab);
      setTabAnimClass(toIdx > fromIdx ? 'koma-subtab-enter-right' : 'koma-subtab-enter-left');
      setActiveTab(nextTab);
      const scroller = scrollRef.current;
      const tabBar = tabBarRef.current;
      if (scroller && tabBar && scroller.scrollTop > tabBar.offsetTop) {
        scroller.scrollTo({ top: tabBar.offsetTop, behavior: 'auto' });
      }
    },
    [effectiveActiveTab, visibleTabIds]
  );
  const activeTabIdx = Math.max(0, visibleTabIds.indexOf(effectiveActiveTab));
  const applyPageDragOffset = useCallback((dx: number | null) => {
    const page = scrollRef.current;
    if (!page) return;
    if (dx === null) {
      page.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)';
      page.style.transform = '';
      return;
    }
    page.style.transition = 'none';
    page.style.transform = `translate3d(${dx}px, 0, 0)`;
  }, []);
  const handleTabDragOffset = useCallback(
    (dx: number | null) => {
      const indicator = indicatorRef.current;
      const isLeavingToTalk = dx !== null && dx > 0 && activeTabIdx === 0 && Boolean(onSwipeToTalk);
      if (isLeavingToTalk) {
        applyPageDragOffset(dx);
        if (indicator) {
          indicator.style.transition = 'none';
          indicator.style.transform = `translate3d(${-dx * 0.18}%, 0, 0)`;
        }
        return true;
      }
      if (dx === null) {
        applyPageDragOffset(null);
        if (indicator) {
          indicator.style.transition = '';
          indicator.style.transform = `translate3d(${activeTabIdx * 100}%, 0, 0)`;
        }
        return;
      }
      if (!indicator) return;
      const nextIdx = dx < 0 ? activeTabIdx + 1 : activeTabIdx - 1;
      if (nextIdx < 0 || nextIdx >= visibleTabIds.length) {
        indicator.style.transition = 'none';
        indicator.style.transform = `translate3d(${activeTabIdx * 100 - dx * 0.18}%, 0, 0)`;
        return;
      }
      const progress = Math.max(-0.85, Math.min(0.85, -dx / 120));
      indicator.style.transition = 'none';
      indicator.style.transform = `translate3d(${(activeTabIdx + progress) * 100}%, 0, 0)`;
    },
    [activeTabIdx, applyPageDragOffset, onSwipeToTalk, visibleTabIds.length]
  );
  const tabSwipeHandlers = useCategorySwipe(visibleTabIds, effectiveActiveTab, switchTab, {
    right: onSwipeToTalk,
    onDragOffset: handleTabDragOffset,
    disabled: Boolean(followListKind || lightboxState),
  });
  const headerSwipeHandlers = useCommunitySwipe({
    right: onSwipeToTalk,
    onDragOffset: applyPageDragOffset,
    disabled: !onSwipeToTalk || Boolean(followListKind || lightboxState),
  });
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
  const birthplaceSet = isMeaningfulText(profile.birthplace);
  const infoRows: Array<{ label: string; value: string; icon: ProfileRowIconKey; muted?: boolean }> = [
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
    {
      label: '出身地',
      value: birthplaceSet ? String(profile.birthplace).trim() : '未設定',
      icon: 'birthplace' as const,
      muted: !birthplaceSet,
    },
    ...(isMeaningfulText(profile.interests)
      ? [{ label: '興味', value: String(profile.interests), icon: 'focus' as const }]
      : []),
    ...(isMeaningfulText(profile.themes)
      ? [{ label: 'テーマ', value: String(profile.themes), icon: 'theme' as const }]
      : []),
    ...(!isMeaningfulText(profile.interests) && !isMeaningfulText(profile.themes) && isMeaningfulText(profile.focusAreas)
      ? [{ label: '興味', value: String(profile.focusAreas), icon: 'focus' as const }]
      : []),
    ...(isMeaningfulText(profile.lifeStyle)
      ? [{ label: '大学生活', value: String(profile.lifeStyle), icon: 'lifeStyle' as const }]
      : []),
  ];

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
        mobileBgClass="bg-[#EBF4FF]"
        widthClass="lg:w-[min(560px,calc(100%-48px))]"
        heightClass="lg:h-[min(88dvh,840px)]"
        onBackdropClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${profile.name}のプロフィール`}
          data-no-chapter-swipe="strict"
          className={`relative w-full h-full flex flex-col bg-[#FFFFFF] overflow-hidden ${
            bottomChrome ? 'lg:animate-none' : 'kn-post-page-in lg:animate-none'
          }`}
        >
          {/* Scrollable KomaTomo x Instagram x X Profile */}
          <div
            ref={scrollRef}
            className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar ${
              bottomChrome ? 'koma-subtab-enter-right pb-[calc(var(--sab)+88px)]' : 'pb-[max(20px,var(--sab))]'
            }`}
          >
            <div {...headerSwipeHandlers}>
            {/* 1. X / Twitter–Style Soft KomaTomo Sky Banner (Matches #EBF4FF Status Bar) */}
            <div className="relative h-[108px] pt-[max(10px,var(--sat))] px-3.5 bg-[linear-gradient(180deg,#EBF4FF_0%,#DCEBFF_100%)] overflow-hidden">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-8 -bottom-10 w-36 h-36 rounded-full bg-[#BFDBFE]/55"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-20 top-2 w-16 h-16 rounded-full bg-white/60"
              />
              <div className="relative z-10 flex items-center justify-between gap-2">
                <button
                  type="button"
                  aria-label="戻る"
                  onClick={onClose}
                  className="w-9 h-9 rounded-full bg-white text-[#191F28] shadow-[0_2px_10px_rgba(49,130,246,0.12)] flex items-center justify-center shrink-0 transition-colors kn-press smooth-tap"
                >
                  <AppIcon name="chevronLeft" className="w-[19px] h-[19px]" />
                </button>
                {!profile.isSelf && onBlockOrReport ? (
                  <button
                    type="button"
                    onClick={onBlockOrReport}
                    className="h-9 px-3 rounded-full bg-white text-[#4E5968] hover:text-[var(--kn-status-danger)] shadow-[0_2px_10px_rgba(49,130,246,0.10)] text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors kn-press smooth-tap"
                  >
                    通報
                  </button>
                ) : (
                  <span className="w-9 shrink-0" aria-hidden="true" />
                )}
              </div>
            </div>

            {/* 2. Overlapping Avatar (Left) + Inline Solid Action Buttons (Right) */}
            <div className="px-4 flex items-end justify-between gap-3">
              <button
                type="button"
                aria-label={`${profile.name}のプロフィール写真を見る`}
                onClick={() => setLightboxState({ mode: 'avatar', index: 0 })}
                className="relative -mt-[40px] rounded-full ring-[4px] ring-[#FFFFFF] shadow-[0_4px_14px_rgba(25,31,40,0.10)] bg-[#FFFFFF] shrink-0 cursor-pointer smooth-tap focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--kn-border-focus)]"
              >
                {avatarPhotoItem ? (
                  <KomaPhotoAvatar
                    photo={avatarPhotoItem}
                    doodleIdx={profile.doodleIdx}
                    name={profile.name}
                    sizeClass="w-[80px] h-[80px]"
                  />
                ) : (
                  <UserAvatar
                    doodleIdx={profile.doodleIdx}
                    customPhotoUrl={primaryPhotoUrl}
                    sizeClass="w-[80px] h-[80px]"
                  />
                )}
                {uploadedPhotos.length > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-[#3182F6] ring-2 ring-[#FFFFFF] text-white flex items-center justify-center"
                  >
                    <AppIcon name="camera" className="w-3 h-3" />
                  </span>
                )}
              </button>

              <div className="flex items-center gap-1.5 pt-2.5 flex-wrap justify-end min-w-0">
                {profile.isSelf ? (
                  onEditMyProfile ? (
                    <button
                      type="button"
                      onClick={onEditMyProfile}
                      className="h-[34px] px-4 rounded-full bg-[#FFFFFF] hover:bg-[#F2F4F6] border border-[#D8DFE8] text-[#191F28] text-[13px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors kn-press smooth-tap"
                    >
                      <AppIcon name="edit" className="w-3.5 h-3.5 shrink-0" />
                      <span>プロフィールを編集</span>
                    </button>
                  ) : null
                ) : (
                  <>
                    {profile.voiceIntroUrl && onToggleVoicePlay && (
                      <button
                        type="button"
                        aria-label={playingVoice ? '音声を停止' : '音声プロフィールを再生'}
                        onClick={onToggleVoicePlay}
                        className={`w-[34px] h-[34px] rounded-full inline-flex items-center justify-center shrink-0 transition-colors kn-press smooth-tap ${
                          playingVoice
                            ? 'bg-[#3182F6] text-white'
                            : 'bg-[#FFFFFF] border border-[#D8DFE8] hover:bg-[#F2F4F6] text-[#191F28]'
                        }`}
                      >
                        <AppIcon name={playingVoice ? 'pause' : 'mic'} className="w-4 h-4" />
                      </button>
                    )}

                    {onToggleFollow && (
                      <button
                        type="button"
                        aria-pressed={isFollowing}
                        onClick={onToggleFollow}
                        className={`h-[34px] px-3.5 rounded-full text-[12.5px] font-bold inline-flex items-center justify-center whitespace-nowrap shrink-0 transition-colors kn-press smooth-tap ${
                          isFollowing
                            ? 'bg-[#FFFFFF] border border-[#D8DFE8] hover:bg-[#F2F4F6] text-[#191F28]'
                            : 'bg-[#E8F3FF] hover:bg-[#DCEBFF] text-[#1B64DA]'
                        }`}
                      >
                        {isFollowing ? 'フォロー中' : 'フォローする'}
                      </button>
                    )}

                    {allowDirectChat && onStartDirectChat ? (
                      <button
                        type="button"
                        onClick={handleDirectChatTap}
                        className={`h-[34px] px-3.5 rounded-full text-[12.5px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors kn-press smooth-tap ${
                          isMessagingApproved
                            ? 'bg-[#3182F6] hover:bg-[#1B64DA] text-white'
                            : 'bg-[#F2F4F6] text-[#8B95A1]'
                        }`}
                      >
                        <AppIcon name={isMessagingApproved ? 'message' : 'lock'} className="w-3.5 h-3.5 shrink-0" />
                        <span>{isMessagingApproved ? '1:1トーク' : '承認待ち'}</span>
                      </button>
                    ) : showRequestFooter ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (!isMessagingApproved) {
                            onRequireVerifyToast?.('本人確認が完了するとトークリクエストを送れます');
                            return;
                          }
                          if (onOpenMsgLike) {
                            onOpenMsgLike();
                          } else {
                            onRequestLike?.();
                          }
                        }}
                        className={`h-[34px] px-3.5 rounded-full text-[12.5px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors kn-press smooth-tap ${
                          !isMessagingApproved || requestCooldownMessage
                            ? 'bg-[#F2F4F6] text-[#8B95A1]'
                            : profile.liked
                              ? 'bg-[#F2F4F6] border border-[#D1D6DB] text-[#191F28]'
                              : 'bg-[#3182F6] hover:bg-[#1B64DA] text-white'
                        }`}
                      >
                        {!isMessagingApproved ? (
                          <AppIcon name="lock" className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <StarConnectSvg filled={Boolean(profile.liked)} className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>
                          {!isMessagingApproved
                            ? '事務局承認待ち'
                            : requestCooldownMessage
                              ? '申請制限中'
                              : profile.liked
                                ? 'リクエスト済'
                                : 'トークリクエストを送る'}
                        </span>
                      </button>
                    ) : null}
                  </>
                )}
              </div>
            </div>

            {/* 3. Name, KomaTomo Badges, Bio & Twitter-Style Inline Metadata */}
            <div className="px-4 pt-3 space-y-2">
              <div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h1 className="text-[21px] font-extrabold tracking-[-0.03em] text-[#191F28] leading-tight [overflow-wrap:anywhere]">
                    {profile.name}
                  </h1>
                  {profile.isSelf && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#F2F4F6] text-[#4E5968] text-[11px] font-semibold leading-none shrink-0">
                      自分
                    </span>
                  )}
                  {profile.groupRole === 'manager' && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)] text-[11px] font-semibold leading-none shrink-0">
                      マネージャー
                    </span>
                  )}
                  {profile.groupRole === 'sub_manager' && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[var(--kn-badge-yellow-bg)] text-[var(--kn-badge-yellow-ink)] text-[11px] font-semibold leading-none shrink-0">
                      副マネージャー
                    </span>
                  )}
                  {profile.isObOg && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)] text-[11px] font-semibold leading-none shrink-0">
                      OB/OG
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[13px] font-medium text-[#6B7684] [overflow-wrap:anywhere]">
                  {profile.metaLine}
                </p>
              </div>

              {hasBio && (
                <p className="text-[14px] leading-[1.58] text-[#191F28] whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {profile.bio!.trim()}
                </p>
              )}

              {/* X / Twitter–Style Compact Metadata Row */}
              {(profile.universityName || birthplaceSet || profile.purposeBadge || profile.groupTitle) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] font-medium text-[#6B7684]">
                  {isMeaningfulText(profile.universityName) && (
                    <span className="inline-flex items-center gap-1 min-w-0">
                      <AppIcon name="school" className="w-3.5 h-3.5 text-[#8B95A1] shrink-0" />
                      <span className="truncate">{profile.universityName}</span>
                    </span>
                  )}
                  {birthplaceSet && (
                    <span className="inline-flex items-center gap-1 min-w-0">
                      <AppIcon name="pinOutline" className="w-3.5 h-3.5 text-[#8B95A1] shrink-0" />
                      <span className="truncate">{profile.birthplace}</span>
                    </span>
                  )}
                  {profile.purposeBadge && (
                    <span className="inline-flex items-center gap-1 min-w-0 text-[#1B64DA] font-semibold">
                      <AppIcon name="target" className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{profile.purposeBadge}</span>
                    </span>
                  )}
                  {profile.groupTitle && (
                    <span className="inline-flex items-center gap-1 min-w-0">
                      <AppIcon name="users" className="w-3.5 h-3.5 text-[#3182F6] shrink-0" />
                      <span className="truncate text-[#333D4B] font-semibold">{profile.groupTitle}</span>
                    </span>
                  )}
                </div>
              )}

              {/* Stats Row: 投稿 · 写真 · フォロー · フォロワー */}
              <div className="flex items-center flex-wrap gap-x-4 gap-y-1 pt-0.5 font-num tabular-nums text-[12.5px] text-[#6B7684]">
                <button
                  type="button"
                  onClick={() => switchTab('feeds')}
                  className="inline-flex items-center gap-1 hover:text-[#191F28] transition-colors smooth-tap"
                >
                  <strong className="font-extrabold text-[#191F28]">{authoredFeeds?.length ?? 0}</strong>
                  <span>投稿</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchTab('info')}
                  className="hover:text-[#191F28] transition-colors smooth-tap"
                >
                  <strong className="font-extrabold text-[#191F28]">{uploadedPhotos.length}</strong> 写真
                </button>
                {allowFollowStatsVisible && (
                  <>
                    <button
                      type="button"
                      disabled={!canOpenFollowList}
                      onClick={() => setFollowListKind('following')}
                      className="inline-flex items-center gap-1 enabled:hover:text-[#191F28] enabled:cursor-pointer disabled:cursor-default transition-colors smooth-tap"
                    >
                      <strong className="font-extrabold text-[#191F28]">{followSummary?.followingCount ?? 0}</strong>
                      <span>フォロー</span>
                      {profile.isSelf && profile.showFollowStats === false && (
                        <AppIcon name="lock" className="w-3 h-3 text-[#8B95A1]" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={!canOpenFollowList}
                      onClick={() => setFollowListKind('followers')}
                      className="inline-flex items-center gap-1 enabled:hover:text-[#191F28] enabled:cursor-pointer disabled:cursor-default transition-colors smooth-tap"
                    >
                      <strong className="font-extrabold text-[#191F28]">{followSummary?.followerCount ?? 0}</strong>
                      <span>フォロワー</span>
                    </button>
                  </>
                )}
              </div>
            </div>
            </div>

            {/* 4. Sticky Tab Bar (KomaNavi Brand Blue Sliding Indicator) */}
            {(() => {
              const visibleTabs = [
                { id: 'feeds' as const, label: 'フィード', icon: 'image' as const },
                ...(allowGroupsVisible ? [{ id: 'groups' as const, label: 'グループ', icon: 'users' as const }] : []),
                { id: 'info' as const, label: 'プロフィール', icon: 'user' as const },
              ];
              const gridCls = visibleTabs.length === 3 ? 'grid-cols-3' : 'grid-cols-2';
              const activeIdx = Math.max(0, visibleTabs.findIndex((t) => t.id === effectiveActiveTab));
              return (
                <div ref={tabBarRef} className={`mt-3.5 border-b border-[#E8EDF3] grid ${gridCls} bg-[#FFFFFF] sticky top-0 z-10`}>
                  {visibleTabs.map((tab) => {
                    const active = effectiveActiveTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => switchTab(tab.id)}
                        className={`relative h-[44px] flex items-center justify-center gap-1.5 text-[13px] font-bold transition-colors smooth-tap ${
                          active ? 'text-[#191F28]' : 'text-[#8B95A1] hover:text-[#4E5968]'
                        }`}
                      >
                        <AppIcon name={tab.icon} className="w-[15px] h-[15px] shrink-0" />
                        <span>{tab.label}</span>
                        {tab.id === 'groups' && profile.isSelf && profile.showGroups === false && (
                          <AppIcon name="lock" className="w-3 h-3 text-[#8B95A1] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                  <span
                    ref={indicatorRef}
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-0 left-0 flex justify-center transition-transform duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                    style={{
                      width: `${100 / visibleTabs.length}%`,
                      transform: `translate3d(${activeIdx * 100}%, 0, 0)`,
                    }}
                  >
                    <span className="w-12 h-[2.5px] rounded-full bg-[#3182F6]" />
                  </span>
                </div>
              );
            })()}

            {/* 5. Active Tab Content on Signature KomaNavi Soft #F2F4F6 Canvas (Swipeable) */}
            <div {...tabSwipeHandlers} className="bg-[#F2F4F6] min-h-[380px] overflow-x-hidden">
            <div key={effectiveActiveTab} data-community-panel className={tabAnimClass}>
            {effectiveActiveTab === 'feeds' && (
              <div>
                {activityLoading && (!authoredFeeds || authoredFeeds.length === 0) ? (
                  <div className="px-4 py-4 space-y-4" aria-busy="true" aria-label="フィードを読み込み中">
                    {Array.from({ length: 3 }).map((_, idx) => (
                      <div key={idx} className="space-y-2.5">
                        <div className="flex items-center gap-2.5">
                          <div className="kn-skeleton-block w-9 h-9 rounded-full shrink-0" />
                          <div className="flex-1 space-y-1.5">
                            <div className="kn-skeleton-block h-3.5 w-28 rounded" />
                            <div className="kn-skeleton-block h-3 w-20 rounded" />
                          </div>
                        </div>
                        <div className="kn-skeleton-block h-4 w-full rounded" />
                        <div className="kn-skeleton-block h-36 w-full rounded-[14px]" />
                      </div>
                    ))}
                  </div>
                ) : feedsError && (!authoredFeeds || authoredFeeds.length === 0) ? (
                  <div className="py-14 px-6 flex flex-col items-center text-center gap-2">
                    <span className="w-14 h-14 rounded-full bg-[#F2F6FB] flex items-center justify-center text-[#3182F6]">
                      <AppIcon name="alert" className="w-6 h-6" />
                    </span>
                    <p className="text-[14.5px] font-bold text-[#191F28] mt-1">フィードを読み込めませんでした</p>
                    <p className="text-[12.5px] text-[#8B95A1]">
                      通信状況を確認してもう一度お試しください
                    </p>
                    {onRetryActivity && (
                      <button
                        type="button"
                        onClick={onRetryActivity}
                        className="mt-2 h-9 px-4 rounded-full bg-[#3182F6] text-white text-[13px] font-bold kn-press smooth-tap"
                      >
                        再読み込み
                      </button>
                    )}
                  </div>
                ) : !authoredFeeds || authoredFeeds.length === 0 ? (
                  <div className="py-16 px-6 flex flex-col items-center text-center gap-2">
                    <span className="w-14 h-14 rounded-full bg-[#F2F6FB] flex items-center justify-center text-[#3182F6]">
                      <AppIcon name="camera" className="w-6 h-6" />
                    </span>
                    <p className="text-[14.5px] font-bold text-[#191F28] mt-1">まだ投稿がありません</p>
                    <p className="text-[12.5px] text-[#8B95A1]">
                      投稿したフィードがここに並びます
                    </p>
                    {profile.isSelf && onCreatePost && (
                      <button
                        type="button"
                        onClick={onCreatePost}
                        className="mt-2 h-9 px-4 rounded-full bg-[#3182F6] text-white text-[13px] font-bold kn-press smooth-tap"
                      >
                        投稿してみる
                      </button>
                    )}
                  </div>
                ) : (
                  <ul className="px-4 py-3 space-y-3">
                    {authoredFeeds.map((post) => {
                      const photos = (post.photoUrls && post.photoUrls.length > 0
                        ? post.photoUrls
                        : post.photoUrl
                          ? [post.photoUrl]
                          : []).slice(0, 6);
                      return (
                        <li key={post.id}>
                          <button
                            type="button"
                            disabled={!onOpenFeedPost}
                            onClick={() => onOpenFeedPost?.(post.id)}
                            className="w-full rounded-[20px] bg-[#FFFFFF] border border-[#E8EDF3] p-4 text-left hover:bg-[#FAFBFD] transition-colors space-y-2.5 kn-press smooth-tap"
                          >
                            {/* HelloTalk Moments Header */}
                            <div className="flex items-center justify-between gap-2.5">
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                {avatarPhotoItem ? (
                                  <KomaPhotoAvatar
                                    photo={avatarPhotoItem}
                                    doodleIdx={profile.doodleIdx}
                                    name={profile.name}
                                    sizeClass="w-9 h-9 shrink-0"
                                  />
                                ) : (
                                  <UserAvatar
                                    doodleIdx={profile.doodleIdx}
                                    customPhotoUrl={primaryPhotoUrl}
                                    sizeClass="w-9 h-9 shrink-0"
                                  />
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-[14px] font-bold text-[#191F28] truncate">
                                      {profile.name}
                                    </span>
                                    <span className="px-2 py-[1px] rounded-full bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)] text-[10.5px] font-semibold shrink-0">
                                      {post.category}
                                    </span>
                                  </div>
                                  <p className="text-[11.5px] text-[#8B95A1] truncate">
                                    {profile.metaLine}
                                  </p>
                                </div>
                              </div>
                              <span className="text-[11.5px] text-[#8B95A1] font-num shrink-0">
                                {post.createdAt}
                              </span>
                            </div>

                            {/* Body Text */}
                            {post.caption?.trim() && (
                              <p className="text-[14.5px] leading-[1.6] text-[#191F28] whitespace-pre-wrap [overflow-wrap:anywhere]">
                                {post.caption.trim()}
                              </p>
                            )}

                            {/* HelloTalk Moments Photo Layout */}
                            {photos.length === 1 && (
                              <div className="relative aspect-[16/10] w-full rounded-[16px] overflow-hidden border border-[#EEF2F7] bg-[#F2F4F6]">
                                <CachedNextImage
                                  src={photos[0]}
                                  alt=""
                                  fill
                                  sizes="(max-width: 560px) 92vw, 520px"
                                  className="object-cover"
                                />
                              </div>
                            )}
                            {photos.length === 2 && (
                              <div className="grid grid-cols-2 gap-1.5">
                                {photos.map((src, i) => (
                                  <div
                                    key={`${post.id}-p-${i}`}
                                    className="relative aspect-square rounded-[14px] overflow-hidden border border-[#EEF2F7] bg-[#F2F4F6]"
                                  >
                                    <CachedNextImage
                                      src={src}
                                      alt=""
                                      fill
                                      sizes="45vw"
                                      className="object-cover"
                                    />
                                  </div>
                                ))}
                              </div>
                            )}
                            {photos.length >= 3 && (
                              <div className="grid grid-cols-3 gap-1.5">
                                {photos.map((src, i) => (
                                  <div
                                    key={`${post.id}-p-${i}`}
                                    className="relative aspect-square rounded-[12px] overflow-hidden border border-[#EEF2F7] bg-[#F2F4F6]"
                                  >
                                    <CachedNextImage
                                      src={src}
                                      alt=""
                                      fill
                                      sizes="31vw"
                                      className="object-cover"
                                    />
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Action Counters Row */}
                            <div className="flex items-center gap-5 pt-0.5 text-[12.5px] text-[#6B7684] font-num tabular-nums">
                              <span className="inline-flex items-center gap-1.5">
                                <AppIcon name="heart" className="w-4 h-4" />
                                <span>{post.likeCount ?? 0}</span>
                              </span>
                              <span className="inline-flex items-center gap-1.5">
                                <AppIcon name="messageOutline" className="w-4 h-4" />
                                <span>{post.comments?.length ?? 0}</span>
                              </span>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {effectiveActiveTab === 'groups' && allowGroupsVisible && (
              <div className="px-4 py-3">
                {activityLoading && (!joinedGroups || joinedGroups.length === 0) ? (
                  <div className="space-y-2.5" aria-busy="true" aria-label="グループを読み込み中">
                    <div className="kn-skeleton-block h-14 w-full rounded-[14px]" />
                    <div className="kn-skeleton-block h-14 w-full rounded-[14px]" />
                  </div>
                ) : groupsError && (!joinedGroups || joinedGroups.length === 0) ? (
                  <div className="py-14 px-6 flex flex-col items-center text-center gap-2">
                    <span className="w-14 h-14 rounded-full bg-[#F2F6FB] flex items-center justify-center text-[#3182F6]">
                      <AppIcon name="alert" className="w-6 h-6" />
                    </span>
                    <p className="text-[14px] font-bold text-[#191F28] mt-1">グループを読み込めませんでした</p>
                    {onRetryActivity && (
                      <button
                        type="button"
                        onClick={onRetryActivity}
                        className="mt-2 h-9 px-4 rounded-full bg-[#3182F6] text-white text-[13px] font-bold kn-press smooth-tap"
                      >
                        再読み込み
                      </button>
                    )}
                  </div>
                ) : !joinedGroups || joinedGroups.length === 0 ? (
                  <div className="py-14 px-6 flex flex-col items-center text-center gap-2">
                    <span className="w-14 h-14 rounded-full bg-[#F2F6FB] flex items-center justify-center text-[#3182F6]">
                      <AppIcon name="users" className="w-6 h-6" />
                    </span>
                    <p className="text-[14px] font-bold text-[#191F28] mt-1">参加中のグループはありません</p>
                    {profile.isSelf && onExploreGroups && (
                      <button
                        type="button"
                        onClick={onExploreGroups}
                        className="mt-2 h-9 px-4 rounded-full bg-[#3182F6] text-white text-[13px] font-bold kn-press smooth-tap"
                      >
                        グループを探す
                      </button>
                    )}
                  </div>
                ) : (
                  <ul className="space-y-2.5">
                    {joinedGroups.map((room) => {
                      const memberCount = room.members?.length || room.memberNames.length;
                      const capacityText = room.isUnlimited || !room.maxMembers
                        ? `${memberCount}名`
                        : `${memberCount}/${room.maxMembers}名`;
                      return (
                        <li key={room.id}>
                          <button
                            type="button"
                            disabled={!onOpenGroup}
                            onClick={() => onOpenGroup?.(room.id)}
                            className="w-full p-3.5 rounded-[20px] bg-[#FFFFFF] border border-[#E8EDF3] hover:bg-[#F7FAFF] flex items-center gap-3 text-left transition-colors kn-press smooth-tap"
                          >
                            <div className="relative w-12 h-12 rounded-[12px] overflow-hidden bg-[#E8F3FF] shrink-0 flex items-center justify-center">
                              {room.coverImageUrl ? (
                                <CachedNextImage
                                  src={room.coverImageUrl}
                                  alt={room.title}
                                  fill
                                  sizes="48px"
                                  className="object-cover"
                                />
                              ) : (
                                <AppIcon name="users" className="w-5 h-5 text-[#3182F6]" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-[14px] font-bold text-[#191F28] truncate">
                                {room.title}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 min-w-0">
                                <span className="px-2 py-[1px] rounded-full bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)] text-[10.5px] font-semibold shrink-0">
                                  {room.category}
                                </span>
                                <span className="font-num tabular-nums text-[12px] text-[#6B7684] truncate">
                                  {capacityText}
                                </span>
                              </div>
                            </div>
                            {onOpenGroup && (
                              <AppIcon name="chevronRight" className="w-4 h-4 text-[#B0B8C1] shrink-0" />
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {effectiveActiveTab === 'info' && (
              <div className="px-4 py-3.5 space-y-3">
                {uploadedPhotos.length > 0 && (
                  <section className="rounded-[20px] bg-[#FFFFFF] border border-[#E8EDF3] p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-[12.5px] font-bold text-[#4E5968]">写真</h2>
                      <span className="font-num tabular-nums text-[11.5px] font-semibold text-[#8B95A1]">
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
                          className={`relative rounded-[14px] overflow-hidden border border-[#EEF2F7] bg-[#F2F4F6] kn-press smooth-tap ${
                            uploadedPhotos.length === 1 ? 'aspect-[16/10]' : 'aspect-square'
                          }`}
                        >
                          <EditorialPhoto scene={ph.scene} caption={ph.caption} customUrl={ph.customUrl} />
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {infoRows.length > 0 && (
                  <section className="rounded-[20px] bg-[#FFFFFF] border border-[#E8EDF3] overflow-hidden">
                    <div className="px-4 pt-3.5 pb-1">
                      <h2 className="text-[12.5px] font-bold text-[#4E5968]">基本プロフィール</h2>
                    </div>
                    <div className="divide-y divide-[#EEF2F7]">
                      {infoRows.map((row) => (
                        <div key={row.label} className="px-4 py-3 flex items-center justify-between gap-4">
                          <span className="inline-flex items-center gap-2.5 text-[13px] font-medium text-[#4E5968] shrink-0">
                            <CuteProfileRowIcon kind={row.icon} />
                            <span>{row.label}</span>
                          </span>
                          <span
                            className={`text-[13.5px] text-right min-w-0 [overflow-wrap:anywhere] ${
                              row.muted
                                ? 'font-medium text-[#8B95A1]'
                                : 'font-semibold text-[#191F28]'
                            }`}
                          >
                            {row.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {(profile.commonCourses?.length ?? 0) > 0 && (
                  <section className="rounded-[20px] bg-[#FFFFFF] border border-[#E8EDF3] p-4 space-y-2.5">
                    <h2 className="text-[12.5px] font-bold text-[#4E5968]">共通の履修授業</h2>
                    <div className="flex flex-wrap gap-1.5">
                      {profile.commonCourses!.map((course) => (
                        <span
                          key={course}
                          className="px-2.5 py-1 rounded-full bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)] text-[12px] font-semibold"
                        >
                          {course}
                        </span>
                      ))}
                    </div>
                  </section>
                )}

                {!profile.isSelf && canKickFromGroup && onKickFromGroup && (
                  <section className="rounded-[20px] bg-[#FFFFFF] border border-[#E8EDF3] p-3.5">
                    {kickConfirm ? (
                      <div className="space-y-2.5">
                        <p className="text-[12.5px] font-semibold text-[#191F28] px-1">
                          {profile.name}さんをこのグループから退出させますか？
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setKickConfirm(false)}
                            className="min-h-[40px] rounded-[12px] bg-[#FFFFFF] border border-[#E5E8EB] text-[13px] font-bold text-[#4E5968] kn-press smooth-tap"
                          >
                            キャンセル
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setKickConfirm(false);
                              onKickFromGroup();
                            }}
                            className="min-h-[40px] rounded-[12px] bg-[var(--kn-status-danger)] text-white text-[13px] font-bold kn-press smooth-tap"
                          >
                            退出させる
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setKickConfirm(true)}
                        className="w-full min-h-[40px] rounded-[12px] text-[13px] font-bold text-[var(--kn-status-danger)] hover:bg-[var(--kn-badge-pink-bg)] transition-colors kn-press smooth-tap"
                      >
                        このグループから退出させる
                      </button>
                    )}
                  </section>
                )}
              </div>
            )}
            </div>
            </div>
          </div>
          {bottomChrome}
        </div>
      </TabletFloatingWindow>

      <CampusFollowListSheet
        open={followListKind !== null}
        targetUserId={profile.id}
        targetName={profile.name}
        initialKind={followListKind ?? 'following'}
        currentUserId={currentUserId}
        isGuest={isGuest}
        followingIds={new Set(followingIds)}
        knownUsers={knownUsers}
        onToggleFollow={(tid) => onToggleFollowById?.(tid)}
        onClose={() => setFollowListKind(null)}
      />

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
