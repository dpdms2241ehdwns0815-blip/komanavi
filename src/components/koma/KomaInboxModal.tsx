'use client';

import React from 'react';
import { KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { ModalPortal } from '@/components/ModalPortal';
import { calcAgeFromIsoDate, type KomaAdminVerifyStatus, type KomaAiVerifyStatus } from '@/lib/komaVerification';
import { formatMeetupPreview } from '@/lib/meetupMessage';
import type { KomaProfile, KomaThread } from '@/types/komanavi';

interface KomaInboxModalProps {
  isMessagingApproved: boolean;
  aiVerifyStatus: KomaAiVerifyStatus;
  adminVerifyStatus: KomaAdminVerifyStatus;
  aiVerifyReason: string | null;
  idBirthDate: string;
  checkingAdminStatus: boolean;
  threads: KomaThread[];
  profiles: KomaProfile[];
  onChangeBirthDate: (val: string) => void;
  onResubmitIdDoc: (dataUrl: string) => void;
  onRefreshVerificationStatus: () => void;
  onCloseInbox: () => void;
  onOpenThread: (kthId: string) => void;
  onToast?: (msg: string) => void;
}

export function KomaInboxModal({
  isMessagingApproved,
  aiVerifyStatus,
  adminVerifyStatus,
  aiVerifyReason,
  idBirthDate,
  checkingAdminStatus,
  threads,
  profiles,
  onChangeBirthDate,
  onResubmitIdDoc,
  onRefreshVerificationStatus,
  onCloseInbox,
  onOpenThread,
  onToast,
}: KomaInboxModalProps) {
  return (
    <ModalPortal>
      <div className="absolute inset-0 z-40 flex items-center justify-center">
        <div
          role="dialog"
          aria-modal="true"
          aria-label="コマ友メッセージ"
          className="relative w-full h-full bg-[#FFFFFF] overflow-hidden flex flex-col anim-slide"
        >
          <header className="glass-bar px-4 py-3 border-b border-[#E4E4E7] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <button onClick={onCloseInbox} className="p-1.5 rounded-full hover:bg-[#F4F4F5]">
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>
              <h2 className="text-[15.5px] font-bold text-[#111111]">コマ友メッセージ</h2>
            </div>
          </header>

          {!isMessagingApproved ? (
            <div className="flex-1 overflow-y-auto no-scrollbar p-5 flex flex-col justify-center">
              <div className="p-5 rounded-3xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-4 text-center">
                <div className="w-12 h-12 rounded-2xl bg-[#FEF9C3] border border-[#FDE047] mx-auto flex items-center justify-center text-[20px] komanavi-pastel-yellow">
                  🔒
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-[15.5px] font-bold text-[#111111]">
                    {adminVerifyStatus === 'rejected'
                      ? '本人確認書類の再提出が必要です'
                      : '事務局の本人確認承認をお待ちください'}
                  </h3>
                  <p className="text-[11.5px] text-[#71717A] leading-relaxed">
                    安全なキャンパス交流のため、AI一次審査に続いて運営事務局が提出書類の最終確認を行います。事務局の認証が完了するまで、メッセージの閲覧・送信およびメッセージ付きいいねはご利用いただけません。
                  </p>
                </div>

                <div className="p-3 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] text-left space-y-2 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[#71717A] font-medium">① AI一次審査</span>
                    <span
                      className={`font-bold ${
                        aiVerifyStatus === 'ai_passed'
                          ? 'text-[#059669]'
                          : aiVerifyStatus === 'rejected'
                            ? 'text-[#EF4444]'
                            : 'text-[#A16207]'
                      }`}
                    >
                      {aiVerifyStatus === 'ai_passed'
                        ? '通過'
                        : aiVerifyStatus === 'ai_reviewing'
                          ? '解析中...'
                          : aiVerifyStatus === 'rejected'
                            ? '要再提出'
                            : aiVerifyStatus === 'manual_review'
                              ? '目視確認キュー'
                              : '未提出'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#71717A] font-medium">② 事務局最終承認</span>
                    <span
                      className={`font-bold ${
                        adminVerifyStatus === 'rejected' ? 'text-[#EF4444]' : 'text-[#A16207]'
                      }`}
                    >
                      {adminVerifyStatus === 'rejected'
                        ? '差し戻し'
                        : adminVerifyStatus === 'pending_admin'
                          ? '確認中（通常24時間以内）'
                          : '未受付'}
                    </span>
                  </div>
                  {aiVerifyReason && (
                    <div className="pt-1.5 border-t border-[#E4E4E7] text-[10.5px] text-[#3F3F46] leading-snug">
                      {aiVerifyReason}
                    </div>
                  )}
                </div>

                <div className="p-3 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] text-left space-y-2">
                  <div className="text-[10.5px] font-bold text-[#111111]">書類の再提出・更新</div>
                  <input
                    type="date"
                    value={idBirthDate}
                    onChange={(e) => onChangeBirthDate(e.target.value)}
                    className="w-full bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl px-3 py-1.5 text-[11.5px] text-[#111111]"
                  />
                  <label className="block w-full py-2.5 rounded-xl bg-[#F4F4F5] border border-dashed border-[#D4D4D8] hover:border-[#111111] text-center text-[11px] font-bold text-[#111111] cursor-pointer">
                    {aiVerifyStatus === 'ai_reviewing' ? 'AI審査を実行中...' : '学生証・公的証明書を選択して再提出'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        const ageCheck = calcAgeFromIsoDate(idBirthDate);
                        if (ageCheck === null || ageCheck < 18) {
                          onToast?.('生年月日（満18歳以上）を先に入力してください');
                          return;
                        }
                        const reader = new FileReader();
                        reader.onload = (ev) => {
                          const dataUrl = ev.target?.result;
                          if (typeof dataUrl === 'string') {
                            onResubmitIdDoc(dataUrl);
                          }
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                  </label>
                </div>

                <button
                  type="button"
                  disabled={checkingAdminStatus}
                  onClick={onRefreshVerificationStatus}
                  className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12.5px] font-bold disabled:opacity-60 smooth-tap"
                >
                  {checkingAdminStatus ? '確認中...' : '最新の承認状況を確認する'}
                </button>
              </div>
            </div>
          ) : threads.length === 0 ? (
            <div className="flex-1 flex items-center justify-center p-6 text-center text-[12px] text-[#71717A]">
              まだマッチした相手のトークはありません
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto no-scrollbar divide-y divide-[#E4E4E7]">
              {threads.map((kth) => {
                const profMatch = profiles.find((p) => p.id === kth.profileId);
                const last = kth.messages[kth.messages.length - 1];
                const preview = last
                  ? last.type === 'onetime'
                    ? last.opened
                      ? '1回表示の写真 · 開封済み'
                      : '1回表示の写真 · 未確認'
                    : formatMeetupPreview(last.text ?? '')
                  : '';
                return (
                  <div
                    key={kth.id}
                    onClick={() => onOpenThread(kth.id)}
                    className="px-4 py-3.5 flex items-center gap-3 cursor-pointer hover:bg-[#FAFAFA] transition"
                  >
                    <KomaPhotoAvatar photo={profMatch?.photos[0]} sizeClass="w-12 h-12" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[13.5px] font-bold text-[#111111] truncate">{kth.name}</span>
                        <span className="font-num text-[10px] text-[#71717A]">{kth.time}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <span className={`text-[12px] truncate ${kth.unread ? 'font-bold text-[#111111]' : 'text-[#71717A]'}`}>
                          {preview}
                        </span>
                        {kth.unread && <span className="w-2 h-2 rounded-full bg-[#EF4444] shrink-0" />}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
