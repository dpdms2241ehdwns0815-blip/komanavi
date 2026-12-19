'use client';

import type { ChangeEvent } from 'react';
import { MyPageProfileEditOverlay } from '@/components/MyPageProfileEditOverlay';
import { MyPageProfileEditForm } from '@/components/MyPageProfileEditForm';
import type { AccountRoleMode, UniversityName, VerificationTier } from '@/types/komanavi';

interface UserProfile {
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
  guestAdmissionYear?: number;
}

interface MyPageProfileHeaderProps {
  userProfile: UserProfile;
  onEditProfile: (nickname: string) => void | Promise<void>;
  onChangeFaculty?: (faculty: string) => void;
  onChangeYear?: (year: string) => void;
  onChangeGuestProfileMeta?: (uni: UniversityName, admissionYear: number, yearLabel: string) => void;
  onOpenRank: () => void;
  onRollRandomDoodle: () => void;
  onRemovePhoto: () => void;
  onOpenAvatar: () => void;
  onOpenQr: () => void;
  onPhotoFile: (event: ChangeEvent<HTMLInputElement>) => void;
  photoUploadError: string | null;
}

export function MyPageProfileHeader({ userProfile, onEditProfile, ...actions }: MyPageProfileHeaderProps) {
  return (
    <MyPageProfileEditOverlay
      uni={userProfile.uni}
      email={userProfile.email}
      isAdminUser={userProfile.isAdminUser}
      nickname={userProfile.nickname}
      faculty={userProfile.faculty}
      year={userProfile.year}
      doodleIdx={userProfile.doodleIdx}
      customPhotoUrl={userProfile.customPhotoUrl}
      exp={userProfile.exp}
      peerDriftPts={userProfile.peerDriftPts}
      accountRoleMode={userProfile.accountRoleMode}
      verificationTier={userProfile.verificationTier}
      isGuest={userProfile.isGuest}
      syncStatusLabel={userProfile.syncStatusLabel}
      pendingSyncCount={userProfile.pendingSyncCount}
      isRemoteSynced={userProfile.isRemoteSynced}
      onOpenRank={actions.onOpenRank}
      onRollRandomDoodle={actions.onRollRandomDoodle}
      onRemovePhoto={actions.onRemovePhoto}
      onOpenAvatar={actions.onOpenAvatar}
      onOpenQr={actions.onOpenQr}
      onPhotoFile={actions.onPhotoFile}
      photoUploadError={actions.photoUploadError}
      editForm={
        <MyPageProfileEditForm
          uni={userProfile.uni}
          nickname={userProfile.nickname}
          faculty={userProfile.faculty}
          year={userProfile.year}
          isGuest={userProfile.isGuest}
          guestAdmissionYear={userProfile.guestAdmissionYear}
          onSaveNickname={onEditProfile}
          onChangeFaculty={actions.onChangeFaculty}
          onChangeYear={actions.onChangeYear}
          onChangeGuestProfileMeta={actions.onChangeGuestProfileMeta}
        />
      }
    />
  );
}
