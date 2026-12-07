'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import { hapticLight } from '@/lib/haptics';
import { calcAgeFromIsoDate, type KomaAdminVerifyStatus, type KomaAiVerifyStatus } from '@/lib/komaVerification';
import { formatMeetupPreview } from '@/lib/meetupMessage';
import type { KomaProfile, KomaThread } from '@/types/komanavi';

export interface KomaIncomingTalkRequest {
  id: string;
  profile: KomaProfile;
  purposeTag: string;
  message: string;
  receivedAt: string;
}

interface KomaInboxModalProps {
  isMessagingApproved: boolean;
  aiVerifyStatus: KomaAiVerifyStatus;
  adminVerifyStatus: KomaAdminVerifyStatus;
  aiVerifyReason: string | null;
  idBirthDate: string;
  checkingAdminStatus: boolean;
  threads: KomaThread[];
  profiles: KomaProfile[];
  incomingRequests?: KomaIncomingTalkRequest[];
  initialTab?: 'threads' | 'requests';
  pinnedThreadIds?: string[];
  mutedThreadIds?: string[];
  onTogglePinThread?: (kthId: string) => void;
  onToggleMuteThread?: (kthId: string) => void;
  onDeleteThread?: (kthId: string) => void;
  onAcceptRequest?: (req: KomaIncomingTalkRequest) => void;
  onDeclineRequest?: (req: KomaIncomingTalkRequest) => void;
  onBlockRequest?: (req: KomaIncomingTalkRequest) => void;
  onInspectProfile?: (profile: KomaProfile) => void;
  onChangeBirthDate: (val: string) => void;
  onResubmitIdDoc: (dataUrl: string) => void;
  onRefreshVerificationStatus: () => void;
  onCloseInbox: () => void;
  onOpenThread: (kthId: string) => void;
  onRequestsViewed?: () => void;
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
  incomingRequests = [],
  initialTab = 'threads',
  pinnedThreadIds = [],
  mutedThreadIds = [],
  onTogglePinThread,
  onToggleMuteThread,
  onDeleteThread,
  onAcceptRequest,
  onDeclineRequest,
  onBlockRequest,
  onInspectProfile,
  onChangeBirthDate,
  onResubmitIdDoc,
  onRefreshVerificationStatus,
  onCloseInbox,
  onOpenThread,
  onRequestsViewed,
  onToast,
}: KomaInboxModalProps) {
  const [activeTab, setActiveTab] = useState<'threads' | 'requests'>(initialTab);
  const [actionSheetThread, setActionSheetThread] = useState<KomaThread | null>(null);

  // Viewing the request list counts as "seen" so the red unread dot clears
  useEffect(() => {
    if (isMessagingApproved && activeTab === 'requests' && incomingRequests.length > 0) {
      onRequestsViewed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, incomingRequests.length, isMessagingApproved]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);
  const pressStartPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const sortedThreads = useMemo(() => {
    const pinSet = new Set(pinnedThreadIds);
    return [...threads].sort((a, b) => {
      const ap = pinSet.has(a.id) ? 1 : 0;
      const bp = pinSet.has(b.id) ? 1 : 0;
      return bp - ap;
    });
  }, [threads, pinnedThreadIds]);

  const hasUnreadThreads = useMemo(
    () => sortedThreads.some((t) => t.unread && !mutedThreadIds.includes(t.id)),
    [sortedThreads, mutedThreadIds]
  );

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
            {isMessagingApproved && activeTab === 'threads' && sortedThreads.length > 0 && (
              <span className="text-[10px] text-[#71717A]">長押しで固定・通知設定</span>
            )}
          </header>

          {isMessagingApproved && (
            <div className="px-4 py-2 border-b border-[#E4E4E7] bg-[#FFFFFF] shrink-0">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7]">
                <button
                  type="button"
                  onClick={() => setActiveTab('threads')}
                  className={`py-1.5 px-2 rounded-xl text-[11px] font-bold transition inline-flex items-center justify-center gap-1.5 smooth-tap ${
                    activeTab === 'threads'
                      ? 'bg-[#111111] text-[#FFFFFF] shadow-sm'
                      : 'text-[#52525B] hover:text-[#111111]'
                  }`}
                >
                  <span>トーク ({sortedThreads.length})</span>
                  {hasUnreadThreads && (
                    <span className="size-2 rounded-full bg-[#EF4444]" aria-label="未読トークあり" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('requests')}
                  className={`py-1.5 px-2 rounded-xl text-[11px] font-bold transition inline-flex items-center justify-center gap-1.5 smooth-tap ${
                    activeTab === 'requests'
                      ? 'bg-[#111111] text-[#FFFFFF] shadow-sm'
                      : 'text-[#52525B] hover:text-[#111111]'
                  }`}
                >
                  <span>メッセージリクエスト</span>
                  {incomingRequests.length > 0 && (
                    <span className="size-2 rounded-full bg-[#EF4444]" aria-label="受信リクエストあり" />
                  )}
                </button>
              </div>
            </div>
          )}

          {!isMessagingApproved ? (
            <div className="flex-1 overflow-y-auto no-scrollbar p-5 flex flex-col justify-center">
              <div className="p-5 rounded-3xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-4 text-center">
                <div className="w-12 h-12 rounded-2xl bg-[#FEF9C3] border border-[#FDE047] mx-auto flex items-center justify-center text-[#854D0E] komanavi-pastel-yellow">
                  <AppIcon name="lock" className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-[15.5px] font-bold text-[#111111]">
                    {adminVerifyStatus === 'rejected'
                      ? '本人確認書類の再提出が必要です'
                      : '事務局の本人確認承認をお待ちください'}
                  </h3>
                  <p className="text-[11.5px] text-[#71717A] leading-relaxed">
                    AI一次審査に続いて運営事務局が提出書類の最終確認を行います。承認完了までメッセージの閲覧・送信は利用できません。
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
          ) : activeTab === 'requests' ? (
            <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-3 bg-[#FAFAFA]">
              <div className="px-3.5 py-2.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] text-[10.5px] font-medium leading-relaxed">
                承認するまで相手には返信できず、あなたが辞退しても相手には通知されません。プロフィールを確認してから選べます。
              </div>

              {incomingRequests.length === 0 ? (
                <div className="py-14 px-6 text-center rounded-3xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-1.5">
                  <div className="text-[13px] font-bold text-[#111111]">新しいメッセージリクエストはありません</div>
                  <p className="text-[11px] text-[#71717A]">
                    届いたリクエストはここに表示され、承認・辞退・ブロックを選択できます。
                  </p>
                </div>
              ) : (
                incomingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-3.5 rounded-3xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-2.5 shadow-[0_2px_10px_rgba(17,17,17,0.03)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onInspectProfile?.(req.profile)}
                        className="flex items-center gap-2.5 min-w-0 text-left smooth-tap"
                      >
                        <KomaPhotoAvatar
                          photo={req.profile.photos.find((p) => Boolean(p?.customUrl)) ?? req.profile.photos[0]}
                          doodleIdx={req.profile.doodleIdx}
                          name={req.profile.name}
                          sizeClass="w-11 h-11"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[13px] font-bold text-[#111111] truncate">{req.profile.name}</span>
                            <span className="text-[10px] font-semibold text-[#111111] shrink-0">
                              · {req.purposeTag}
                            </span>
                          </div>
                          <div className="text-[10.5px] text-[#71717A] truncate mt-0.5">
                            {req.profile.faculty || req.profile.sub} {req.profile.ageOrYear} · {req.receivedAt}
                          </div>
                        </div>
                      </button>
                      {onBlockRequest && (
                        <button
                          type="button"
                          onClick={() => {
                            void hapticLight();
                            onBlockRequest(req);
                          }}
                          className="px-2 py-1 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[9.5px] font-semibold text-[#71717A] hover:text-[#EF4444] shrink-0 smooth-tap"
                        >
                          ブロック
                        </button>
                      )}
                    </div>

                    <div className="px-3 py-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-[12px] text-[#111111] leading-relaxed">
                      「{req.message}」
                    </div>

                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          void hapticLight();
                          onInspectProfile?.(req.profile);
                        }}
                        className="px-3 py-2 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] font-bold text-[#111111] shrink-0 smooth-tap"
                      >
                        プロフィール
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void hapticLight();
                          onDeclineRequest?.(req);
                        }}
                        className="flex-1 py-2 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] text-[11.5px] font-bold text-[#52525B] hover:border-[#111111] smooth-tap"
                      >
                        辞退する
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void hapticLight();
                          onAcceptRequest?.(req);
                        }}
                        className="flex-1 py-2 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold smooth-tap"
                      >
                        承認してトーク
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : sortedThreads.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2 text-[12px] text-[#71717A]">
              <span>まだ進行中のトークはありません</span>
              {incomingRequests.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('requests')}
                  className="px-4 py-2 rounded-full bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold smooth-tap"
                >
                  受信リクエストを確認する
                </button>
              )}
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto no-scrollbar divide-y divide-[#E4E4E7]">
              {sortedThreads.map((kth) => {
                const profMatch = profiles.find((p) => p.id === kth.profileId);
                const last = kth.messages[kth.messages.length - 1];
                const isPinned = pinnedThreadIds.includes(kth.id);
                const isMuted = mutedThreadIds.includes(kth.id);
                const preview = last
                  ? last.type === 'onetime'
                    ? last.opened
                      ? '1回表示の写真 · 開封済み'
                      : '1回表示の写真 · 未確認'
                    : last.mediaType === 'image'
                      ? '[写真] 写真を送信しました'
                      : last.mediaType === 'video'
                        ? '[動画] 動画を送信しました'
                        : last.mediaType === 'audio'
                          ? '[音声] 音声メッセージを送信しました'
                          : last.mediaType === 'file'
                            ? `[ファイル] ${last.fileName || 'ファイル'}`
                            : formatMeetupPreview(last.text ?? '')
                  : '';
                return (
                  <div
                    key={kth.id}
                    onPointerDown={(e) => {
                      longPressFiredRef.current = false;
                      pressStartPosRef.current = { x: e.clientX, y: e.clientY };
                      clearLongPress();
                      longPressTimerRef.current = window.setTimeout(() => {
                        longPressFiredRef.current = true;
                        setActionSheetThread(kth);
                      }, 480);
                    }}
                    onPointerMove={(e) => {
                      const dx = Math.abs(e.clientX - pressStartPosRef.current.x);
                      const dy = Math.abs(e.clientY - pressStartPosRef.current.y);
                      if (dx > 10 || dy > 10) clearLongPress();
                    }}
                    onPointerUp={clearLongPress}
                    onPointerCancel={clearLongPress}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      clearLongPress();
                      setActionSheetThread(kth);
                    }}
                    onClick={() => {
                      if (longPressFiredRef.current) {
                        longPressFiredRef.current = false;
                        return;
                      }
                      onOpenThread(kth.id);
                    }}
                    className="px-4 py-3.5 flex items-center gap-3 cursor-pointer hover:bg-[#FAFAFA] transition select-none"
                  >
                    <KomaPhotoAvatar
                      photo={profMatch?.photos.find((p) => Boolean(p?.customUrl)) ?? profMatch?.photos[0]}
                      doodleIdx={profMatch?.doodleIdx}
                      name={kth.name}
                      sizeClass="w-12 h-12"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[13.5px] font-bold text-[#111111] truncate">{kth.name}</span>
                          {isPinned && (
                            <span className="px-1.5 py-0.5 rounded bg-[#F4F4F5] text-[9px] font-bold text-[#111111] shrink-0">
                              固定
                            </span>
                          )}
                          {isMuted && (
                            <span className="px-1.5 py-0.5 rounded bg-[#F4F4F5] text-[9px] font-semibold text-[#71717A] shrink-0">
                              通知オフ
                            </span>
                          )}
                        </div>
                        <span className="font-num text-[10px] text-[#71717A] shrink-0">{kth.time}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <span className={`text-[12px] truncate ${kth.unread && !isMuted ? 'font-bold text-[#111111]' : 'text-[#71717A]'}`}>
                          {preview}
                        </span>
                        {kth.unread && !isMuted && <span className="w-2 h-2 rounded-full bg-[#EF4444] shrink-0" aria-label="未読" />}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Long-Press Thread Action Sheet */}
          {actionSheetThread && (
            <div
              className="absolute inset-0 z-50 bg-black/35 flex items-end justify-center p-3"
              onClick={() => setActionSheetThread(null)}
            >
              <div
                className="w-full max-w-[400px] rounded-3xl bg-[#FFFFFF] border border-[#E4E4E7] p-3 space-y-1.5 anim-up"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-2 py-1.5 text-[12px] font-bold text-[#111111] border-b border-[#F4F4F5] truncate">
                  {actionSheetThread.name}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onTogglePinThread?.(actionSheetThread.id);
                    setActionSheetThread(null);
                  }}
                  className="w-full px-3 py-2.5 rounded-2xl text-left text-[12.5px] font-semibold text-[#111111] hover:bg-[#FAFAFA]"
                >
                  {pinnedThreadIds.includes(actionSheetThread.id) ? '上部の固定を解除' : 'トークを上部に固定'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onToggleMuteThread?.(actionSheetThread.id);
                    setActionSheetThread(null);
                  }}
                  className="w-full px-3 py-2.5 rounded-2xl text-left text-[12.5px] font-semibold text-[#111111] hover:bg-[#FAFAFA]"
                >
                  {mutedThreadIds.includes(actionSheetThread.id) ? '通知をオンにする' : '通知をオフにする'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteThread?.(actionSheetThread.id);
                    setActionSheetThread(null);
                  }}
                  className="w-full px-3 py-2.5 rounded-2xl text-left text-[12.5px] font-bold text-[#EF4444] hover:bg-[#FEF2F2]"
                >
                  トークを削除
                </button>
                <button
                  type="button"
                  onClick={() => setActionSheetThread(null)}
                  className="w-full py-2.5 rounded-2xl bg-[#F4F4F5] text-center text-[12px] font-bold text-[#52525B]"
                >
                  キャンセル
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
