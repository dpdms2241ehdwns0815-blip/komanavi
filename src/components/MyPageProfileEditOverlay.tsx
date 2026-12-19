'use client';

import React from 'react';
import { ProfileEditForm } from '@/components/mypage/ProfileEditForm';
import { UserAvatar } from '@/components/UserAvatar';
import { DOODLE_LIST } from '@/data/constants';
import type { AccountRoleMode, UniversityName, VerificationTier } from '@/types/komanavi';

interface MyPageProfileEditOverlayProps {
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
  onOpenRank: () => void;
  onRollRandomDoodle: () => void;
  onRemovePhoto: () => void;
  onOpenAvatar: () => void;
  onPhotoFile: (event: React.ChangeEvent<HTMLInputElement>) => void;
  photoUploadError: string | null;
  nicknameForm: React.ReactNode;
  onChangeFaculty?: (faculty: string) => void;
  onChangeYear?: (year: string) => void;
  onChangeGuestProfileMeta?: (uni: UniversityName, admissionYear: number, yearLabel: string) => void;
  onOpenQr: () => void;
}

export function MyPageProfileEditOverlay(props: MyPageProfileEditOverlayProps) {
  return (
    <>
        {/* Profile Student ID Hero Card (Toss Aurora + Crisp White Form Section) */}
        <ProfileEditForm
          uni={props.uni}
          email={props.email}
          isAdminUser={props.isAdminUser}
          nickname={props.nickname}
          faculty={props.faculty}
          year={props.year}
          doodleIdx={props.doodleIdx}
          customPhotoUrl={props.customPhotoUrl}
          exp={props.exp}
          peerDriftPts={props.peerDriftPts}
          accountRoleMode={props.accountRoleMode}
          verificationTier={props.verificationTier}
          isGuest={props.isGuest}
          syncStatusLabel={props.syncStatusLabel}
          pendingSyncCount={props.pendingSyncCount}
          isRemoteSynced={props.isRemoteSynced}
          guestAdmissionYear={props.guestAdmissionYear}
          onOpenRank={props.onOpenRank}
          onRollRandomDoodle={props.onRollRandomDoodle}
          onRemovePhoto={props.onRemovePhoto}
          onChangeFaculty={props.onChangeFaculty}
          onChangeYear={props.onChangeYear}
          onChangeGuestProfileMeta={props.onChangeGuestProfileMeta}
          onOpenAvatar={props.onOpenAvatar}
          onOpenQr={props.onOpenQr}
          onPhotoFile={props.onPhotoFile}
          photoUploadError={props.photoUploadError}
          nicknameForm={props.nicknameForm}
        />
    </>
  );
}

interface MyPageDoodlePickerProps {
  doodleIdx: number;
  customPhotoUrl: string | null;
  onRollRandomDoodle: () => void;
  onSelectDoodle: (idx: number) => void;
}

export function MyPageDoodlePicker(props: MyPageDoodlePickerProps) {
  const curDoodle = DOODLE_LIST[props.doodleIdx] ?? DOODLE_LIST[0];
  return (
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
  );
}
