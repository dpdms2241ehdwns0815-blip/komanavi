'use client';

import React from 'react';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { normalizeGradeForUni } from '@/data/constants';
import { MemberProfilePage, type MemberProfilePageData } from '@/components/MemberProfilePage';
import { getKomaAccountAvatarPhoto } from '@/components/koma/komaShared';
import type { KomaProfile, UniversityName } from '@/types/komanavi';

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
  allowDirectChat?: boolean;
  universityName?: UniversityName;
  groupRole?: 'manager' | 'sub_manager' | 'member';
  groupTitle?: string;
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
  allowDirectChat = false,
  universityName,
  groupRole,
  groupTitle,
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
  const formattedFocusAreas = (profile.specs.holiday ?? '')
    .split(/\s*\|\|\s*/)
    .map((s) => s.trim())
    .filter(Boolean)
    .join('・');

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
    focusAreas: formattedFocusAreas || undefined,
    lifeStyle: profile.specs.meetPref,
    photos: profile.photos,
    commonCourses,
    freeSlots: profile.freeMatch,
    voiceIntroUrl: profile.voiceIntroUrl,
    voiceIntroDurationSec: profile.voiceIntroDurationSec,
    liked: profile.liked,
    matched: profile.matched,
  };

  return (
    <MemberProfilePage
      profile={pageData}
      allowDirectChat={allowDirectChat}
      isMessagingApproved={isMessagingApproved}
      isFollowing={isFollowing}
      isGuest={isGuest}
      showRequestFooter={FIRST_RELEASE_FEATURE_FLAGS.enableKomaPersonalRequests && (!isSelf && !allowDirectChat)}
      requestCooldownMessage={requestCooldownMessage}
      playingVoice={playingVoiceProfId === profile.id}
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
