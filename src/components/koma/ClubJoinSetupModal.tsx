'use client';

import React, { useState } from 'react';
import type { CampusGroupRoom } from '@/lib/campusGroups';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import { UserAvatar } from '@/components/UserAvatar';
import { useOverlayLock } from '@/lib/overlayNavigation';

export interface ClubJoinProfileInput {
  nickname: string;
  intro: string;
  preferredTime: string;
  greetingAnswer: string;
}

interface ClubJoinSetupModalProps {
  room: CampusGroupRoom;
  defaultName: string;
  myFaculty: string;
  myYear: string;
  myDoodleIdx: number;
  myAvatarUrl?: string | null;
  saving?: boolean;
  onCancel: () => void;
  onConfirmJoin: (profile: ClubJoinProfileInput) => void;
}

const PREFERRED_TIMES = ['いつでも', '平日午前', '平日午後', '空きコマ', '週末'];

export function ClubJoinSetupModal({
  room,
  defaultName,
  myFaculty,
  myYear,
  myDoodleIdx,
  myAvatarUrl,
  saving = false,
  onCancel,
  onConfirmJoin,
}: ClubJoinSetupModalProps) {
  const [nickname, setNickname] = useState((defaultName || 'あなた').slice(0, 20));
  const [intro, setIntro] = useState('');
  const [preferredTime, setPreferredTime] = useState('いつでも');
  const [greetingAnswer, setGreetingAnswer] = useState('');
  const [confirmDrawerOpen, setConfirmDrawerOpen] = useState(false);
  useOverlayLock(true, onCancel);
  useOverlayLock(confirmDrawerOpen, () => setConfirmDrawerOpen(false));

  const cleanNick = nickname.trim() || defaultName || 'あなた';

  return (
    <ModalPortal>
      <div className="absolute inset-0 z-[55] bg-[#FFFFFF] flex flex-col anim-slide">
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#EFEFEF] flex items-center justify-between shrink-0 bg-[#FFFFFF]">
          <button
            type="button"
            onClick={onCancel}
            aria-label="戻る"
            className="w-8 h-8 rounded-full bg-[#F4F4F5] text-[#111111] flex items-center justify-center smooth-tap"
          >
            <AppIcon name="chevronLeft" className="w-4 h-4" />
          </button>
          <span className="text-[12px] font-bold text-[#71717A] truncate max-w-[220px]">
            {room.title}
          </span>
          <div className="w-8" />
        </div>

        <div className="flex-1 overflow-y-auto no-scrollbar p-5 space-y-5">
          <div>
            <p className="text-[11.5px] font-semibold text-[#71717A]">{room.title}</p>
            <h2 className="text-[19px] font-bold text-[#111111] leading-snug mt-1">
              グループで使用する
              <br />
              プロフィールを入力してください
            </h2>
          </div>

          <div className="flex justify-center py-1">
            <div className="relative">
              <UserAvatar
                doodleIdx={myDoodleIdx}
                customPhotoUrl={myAvatarUrl}
                sizeClass="w-20 h-20"
              />
              <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#111111] text-[#FFFFFF] flex items-center justify-center border-2 border-[#FFFFFF]">
                <AppIcon name="check" className="w-3 h-3" />
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[12px] font-bold text-[#111111]">ニックネーム</label>
              <span className="font-num text-[10.5px] text-[#71717A]">{nickname.length}/20</span>
            </div>
            <input
              type="text"
              maxLength={20}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="グループ内で表示する名前"
              className="w-full rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] focus:bg-[#FFFFFF] focus:border-[#111111] px-3.5 py-2.5 text-[13px] font-semibold text-[#111111] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[12px] font-bold text-[#111111]">自己紹介（任意）</label>
              <span className="font-num text-[10.5px] text-[#71717A]">{intro.length}/500</span>
            </div>
            <textarea
              rows={3}
              maxLength={500}
              value={intro}
              onChange={(e) => setIntro(e.target.value)}
              placeholder="例: 毎週水曜3限が空いています！よろしくお願いします。"
              className="w-full rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] focus:bg-[#FFFFFF] focus:border-[#111111] px-3.5 py-2.5 text-[12.5px] text-[#111111] outline-none resize-none"
            />
          </div>

          <div className="space-y-2">
            <label className="text-[12px] font-bold text-[#111111] block">日程参加しやすい時間帯</label>
            <div className="flex flex-wrap gap-1.5">
              {PREFERRED_TIMES.map((slot) => {
                const active = preferredTime === slot;
                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => setPreferredTime(slot)}
                    className={`px-3 py-1.5 rounded-full text-[11.5px] font-bold border smooth-tap ${
                      active
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#52525B]'
                    }`}
                  >
                    {slot}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[12px] font-bold text-[#111111] block">
              参加あいさつ・やってみたい活動（任意）
            </label>
            <input
              type="text"
              maxLength={140}
              value={greetingAnswer}
              onChange={(e) => setGreetingAnswer(e.target.value)}
              placeholder="入力すると掲示板に「参加あいさつ」として自動投稿されます"
              className="w-full rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] focus:bg-[#FFFFFF] focus:border-[#111111] px-3.5 py-2.5 text-[12px] text-[#111111] outline-none"
            />
          </div>
        </div>

        <div className="p-4 border-t border-[#E4E4E7] bg-[#FFFFFF] shrink-0 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
          <button
            type="button"
            disabled={!cleanNick || saving}
            onClick={() => setConfirmDrawerOpen(true)}
            className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13.5px] font-bold disabled:opacity-45 smooth-tap"
          >
            次へ
          </button>
        </div>

        {/* Step 2: Manager-Only Attribute Disclosure Confirmation (Karrot Moim Flow) */}
        {confirmDrawerOpen && (
          <div className="absolute inset-0 z-10 flex items-end justify-center">
            <div
              onClick={() => setConfirmDrawerOpen(false)}
              className="absolute inset-0 bg-[#111111]/45 anim-fade"
            />
            <div className="relative w-full max-w-full bg-[#FFFFFF] rounded-t-3xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] space-y-4 anim-up shadow-xl">
              <div className="text-center space-y-1.5 pt-1">
                <h3 className="text-[16.5px] font-bold text-[#111111] leading-snug">
                  マネージャーにのみ在学区分と
                  <br />
                  プロフィール属性が公開されます
                </h3>
                <p className="text-[11.5px] text-[#71717A] leading-relaxed">
                  安全な学内グループ運営のため、管理者（マネージャー）にのみ学部・学年・認証ステータスが表示されます。その他の個人情報は公開されません。
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center gap-3">
                <UserAvatar
                  doodleIdx={myDoodleIdx}
                  customPhotoUrl={myAvatarUrl}
                  sizeClass="w-11 h-11"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[13px] font-bold text-[#111111] truncate">{cleanNick}</span>
                    <span className="text-[10.5px] text-[#71717A]">
                      {room.universityName} 認証済
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                    <span className="px-2 py-0.5 rounded-md bg-[#FFFFFF] border border-[#E4E4E7] text-[10.5px] font-semibold text-[#111111]">
                      {[myFaculty || '在学生', myYear].filter(Boolean).join(' · ')}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-medium text-[#71717A]">
                      {preferredTime}
                    </span>
                  </div>
                </div>
              </div>

              <p className="text-center text-[10.5px] text-[#71717A]">
                <span className="px-1.5 py-0.5 rounded bg-[#F4F4F5] font-bold text-[#52525B] mr-1">
                  表示例
                </span>
                マネージャーが見るメンバー管理画面に表示されます
              </p>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    onConfirmJoin({
                      nickname: cleanNick,
                      intro: intro.trim(),
                      preferredTime,
                      greetingAnswer: greetingAnswer.trim(),
                    })
                  }
                  className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13.5px] font-bold disabled:opacity-45 smooth-tap"
                >
                  {saving
                    ? '処理中...'
                    : room.joinApprovalRequired
                      ? '参加申請を送信する'
                      : '参加してトークを開く'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDrawerOpen(false)}
                  className="w-full py-2 text-[12px] font-bold text-[#71717A] hover:text-[#111111]"
                >
                  あとにする
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </ModalPortal>
  );
}
