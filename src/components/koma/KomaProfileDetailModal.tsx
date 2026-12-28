'use client';

import React from 'react';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { normalizeGradeForUni } from '@/data/constants';
import { MemberProfilePage, type MemberProfilePageData } from '@/components/MemberProfilePage';
import { splitFocusAreasToInterestsAndThemes } from '@/components/koma/KomaOnboardingWizard';
import { getKomaAccountAvatarPhoto } from '@/components/koma/komaShared';
import type { KomaProfile, UniversityName } from '@/types/komanavi';
import type { CampusFeedPost } from '@/lib/campusFeed';
import type { CampusGroupRoom } from '@/lib/campusGroups';

interface KomaProfileDetailModalProps {
  profile: KomaProfile;
  myKonomiCards?: string[];
  photoIndex: number;
  isMessagingApproved: boolean;
  playingVoiceProfId: string | null;
  commonCourses: string[];
  sharedOfficialCards?: string[];
  metaLine: string;
  hasBlockCallback: boolean;
  isFollowing?: boolean;
  isGuest?: boolean;
  isSelf?: boolean;
  isBlocked?: boolean;
  allowDirectChat?: boolean;
  universityName?: UniversityName;
  groupRole?: 'manager' | 'sub_manager' | 'member';
  groupTitle?: string;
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
  onEditMyProfile?: () => void;
  onToggleFollow?: () => void;
  requestCooldownMessage?: string | null;
  onChangePhotoIndex: (nextIdx: number) => void;
  onToggleVoicePlay: (profId: string, url?: string) => void;
  onRequestLike: (prof: KomaProfile) => void;
  onRequestBlock: (prof: KomaProfile) => void;
  onOpenChat: (prof: KomaProfile) => void;
  onOpenMsgLike: (prof: KomaProfile) => void;
  onRequireVerifyToast: (msg: string) => void;
  onClose: () => void;
}

export function KomaProfileDetailModal({
  profile,
  isMessagingApproved,
  playingVoiceProfId,
  commonCourses,
  metaLine,
  hasBlockCallback,
  isFollowing = false,
  isGuest = false,
  isSelf = false,
  isBlocked = false,
  allowDirectChat = false,
  universityName,
  groupRole,
  groupTitle,
  joinedGroups,
  authoredFeeds,
  activityLoading,
  feedsError,
  groupsError,
  onRetryActivity,
  initialTab,
  currentUserId,
  followingIds,
  knownUsers,
  onToggleFollowById,
  onOpenGroup,
  onOpenFeedPost,
  bottomChrome,
  onSwipeToTalk,
  onCreatePost,
  onExploreGroups,
  onEditMyProfile,
  onToggleFollow,
  requestCooldownMessage,
  onToggleVoicePlay,
  onRequestLike,
  onRequestBlock,
  onOpenChat,
  onOpenMsgLike,
  onRequireVerifyToast,
  onClose,
}: KomaProfileDetailModalProps) {
  const avatarPhoto = getKomaAccountAvatarPhoto(profile);
  const { interests, themes } = splitFocusAreasToInterestsAndThemes(profile.specs.holiday);
  const formattedInterests = interests.join('、');
  const formattedThemes = themes.join('、');

  const rawGrade =
    profile.showGrade === false
      ? undefined
      : profile.yearNum
        ? `${profile.yearNum}年`
        : profile.ageOrYear;
  const normalizedYearLabel =
    rawGrade && universityName && /^[1-6](?:年|年生|回生)?$/.test(rawGrade.trim())
      ? normalizeGradeForUni(rawGrade.trim(), universityName)
      : rawGrade;

  const pageData: MemberProfilePageData = {
    id: profile.id,
    name: profile.name,
    avatarUrl: avatarPhoto?.customUrl ?? profile.avatarUrl ?? null,
    doodleIdx: profile.doodleIdx,
    metaLine,
    universityName,
    faculty: profile.showFaculty === false ? undefined : profile.faculty,
    yearLabel: normalizedYearLabel,
    purposeBadge: profile.purposeBadge,
    isObOg: profile.isObOg,
    isSelf,
    groupRole,
    groupTitle,
    bio: profile.specs.bio,
    birthplace: profile.specs.birthplace,
    interests: formattedInterests || undefined,
    themes: formattedThemes || undefined,
    lifeStyle: profile.specs.meetPref,
    photos: profile.photos,
    commonCourses,
    freeSlots: profile.freeMatch,
    voiceIntroUrl: profile.voiceIntroUrl,
    voiceIntroDurationSec: profile.voiceIntroDurationSec,
    liked: profile.liked,
    matched: profile.matched,
    showFollowStats: profile.specs.showFollowStats !== false,
    showGroups: profile.specs.showGroups !== false,
  };

  return (
    <MemberProfilePage
      profile={pageData}
      allowDirectChat={allowDirectChat}
      isMessagingApproved={isMessagingApproved}
      isFollowing={isFollowing}
      isGuest={isGuest}
      showRequestFooter={FIRST_RELEASE_FEATURE_FLAGS.enableKomaPersonalRequests && (!isSelf && !allowDirectChat && !isBlocked)}
      requestCooldownMessage={requestCooldownMessage}
      playingVoice={playingVoiceProfId === profile.id}
      joinedGroups={joinedGroups}
      authoredFeeds={authoredFeeds}
      activityLoading={activityLoading}
      feedsError={feedsError}
      groupsError={groupsError}
      onRetryActivity={onRetryActivity}
      initialTab={initialTab}
      currentUserId={currentUserId}
      followingIds={followingIds}
      knownUsers={knownUsers}
      onToggleFollowById={onToggleFollowById}
      onOpenGroup={onOpenGroup}
      onOpenFeedPost={onOpenFeedPost}
      bottomChrome={bottomChrome}
      onSwipeToTalk={onSwipeToTalk}
      onCreatePost={onCreatePost}
      onExploreGroups={onExploreGroups}
      onClose={onClose}
      onStartDirectChat={() => onOpenChat(profile)}
      onEditMyProfile={onEditMyProfile}
      onToggleFollow={isSelf ? undefined : onToggleFollow}
      onToggleVoicePlay={
        profile.voiceIntroUrl
          ? () => onToggleVoicePlay(profile.id, profile.voiceIntroUrl)
          : undefined
      }
      onRequestLike={() => onRequestLike(profile)}
      onOpenMsgLike={() => onOpenMsgLike(profile)}
      onRequireVerifyToast={onRequireVerifyToast}
      onBlockOrReport={!isSelf && hasBlockCallback ? () => onRequestBlock(profile) : undefined}
    />
  );
}
