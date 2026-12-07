'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import { hapticLight } from '@/lib/haptics';
import { calcAgeFromIsoDate, type KomaAdminVerifyStatus, type KomaAiVerifyStatus } from '@/lib/komaVerification';
import { formatMeetupPreview } from '@/lib/meetupMessage';
import { sortThreadsPinnedFirstNewest } from '@/lib/threadSort';
import { PullToRefreshIndicator, usePullToRefresh } from '@/lib/usePullToRefresh';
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
  onReportRequest?: (req: KomaIncomingTalkRequest) => void;
  onInspectProfile?: (profile: KomaProfile) => void;
  onChangeBirthDate: (val: string) => void;
  onResubmitIdDoc: (dataUrl: string) => void;
  onRefreshVerificationStatus: () => void;
  onRefresh?: () => Promise<void>;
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
  onReportRequest,
  onInspectProfile,
  onChangeBirthDate,
  onResubmitIdDoc,
  onRefreshVerificationStatus,
  onRefresh,
  onCloseInbox,
  onOpenThread,
  onRequestsViewed,
  onToast,
}: KomaInboxModalProps) {
  const [activeTab, setActiveTab] = useState<'threads' | 'requests'>(initialTab);
  const [tabAnimClass, setTabAnimClass] = useState<string>('');
  const [actionSheetThread, setActionSheetThread] = useState<KomaThread | null>(null);
  const [openMenuReqId, setOpenMenuReqId] = useState<string | null>(null);
  const [reportedRequestIds, setReportedRequestIds] = useState<string[]>([]);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const inboxTabPanelRef = useRef<HTMLDivElement | null>(null);
  const tabSwipeRef = useRef<{
    active: boolean;
    locked: boolean;
    sx: number;
    sy: number;
    dx: number;
    dy: number;
    t0: number;
    pointerId: number | null;
    source: 'touch' | 'pointer' | null;
  }>({
    active: false,
    locked: false,
    sx: 0,
    sy: 0,
    dx: 0,
    dy: 0,
    t0: 0,
    pointerId: null,
    source: null,
  });

  const switchInboxTab = (next: 'threads' | 'requests') => {
    if (next === activeTab) return;
    setTabAnimClass(next === 'requests' ? 'koma-subtab-enter-right' : 'koma-subtab-enter-left');
    if (inboxTabPanelRef.current) {
      inboxTabPanelRef.current.style.transition = '';
      inboxTabPanelRef.current.style.transform = '';
      inboxTabPanelRef.current.style.opacity = '';
      inboxTabPanelRef.current.style.willChange = '';
    }
    setActiveTab(next);
  };

  const inboxPull = usePullToRefresh({
    getScrollTop: () => scrollBodyRef.current?.scrollTop ?? 0,
    onRefresh: async () => {
      if (onRefresh) await onRefresh();
    },
    disabled: !isMessagingApproved || !onRefresh,
  });

  useEffect(() => {
    setOpenMenuReqId(null);
  }, [activeTab]);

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

  const sortedThreads = useMemo(
    () => sortThreadsPinnedFirstNewest(threads, pinnedThreadIds),
    [threads, pinnedThreadIds]
  );

  const applyInboxDragTransform = (dx: number, animate = false) => {
    const el = inboxTabPanelRef.current;
    if (!el) return;
    const reduced =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    el.style.willChange = animate && dx === 0 ? '' : 'transform, opacity';
    el.style.transition =
      animate && !reduced
        ? 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease'
        : 'none';
    el.style.transform = dx === 0 ? 'translate3d(0, 0, 0)' : `translate3d(${dx}px, 0, 0)`;
    el.style.opacity = dx === 0 ? '1' : String(Math.max(0.76, 1 - Math.abs(dx) / 520));
  };

  const buildTabSwipeHandlers = (targetTab: 'threads' | 'requests') => ({
    onTouchStart: (e: React.TouchEvent<HTMLDivElement>) => {
      inboxPull.handlers.onTouchStart(e);
      if (e.touches.length !== 1) return;
      tabSwipeRef.current = {
        active: true,
        locked: false,
        sx: e.touches[0].clientX,
        sy: e.touches[0].clientY,
        dx: 0,
        dy: 0,
        t0: Date.now(),
        pointerId: null,
        source: 'touch',
      };
    },
    onTouchMove: (e: React.TouchEvent<HTMLDivElement>) => {
      inboxPull.handlers.onTouchMove(e);
      const sw = tabSwipeRef.current;
      if (!sw.active || sw.source !== 'touch' || e.touches.length !== 1) return;
      sw.dx = e.touches[0].clientX - sw.sx;
      sw.dy = e.touches[0].clientY - sw.sy;
      if (!sw.locked) {
        if (Math.abs(sw.dx) < 10 && Math.abs(sw.dy) < 10) return;
        const rightWay = (targetTab === 'requests' && sw.dx < 0) || (targetTab === 'threads' && sw.dx > 0);
        if (rightWay && Math.abs(sw.dx) > Math.abs(sw.dy) * 1.25) {
          sw.locked = true;
          sw.t0 = Date.now();
        } else {
          sw.active = false;
          return;
        }
      }
      const damped = (targetTab === 'requests' ? Math.min(0, sw.dx) : Math.max(0, sw.dx)) * 0.82;
      applyInboxDragTransform(damped, false);
    },
    onTouchEnd: () => {
      inboxPull.handlers.onTouchEnd();
      const sw = tabSwipeRef.current;
      if (!sw.active || sw.source !== 'touch') return;
      const wasLocked = sw.locked;
      sw.active = false;
      sw.locked = false;
      sw.source = null;
      const velocity = Math.abs(sw.dx) / Math.max(1, Date.now() - sw.t0);
      const fastFlick = Math.abs(sw.dx) >= 24 && velocity >= 0.32;
      const matched =
        (targetTab === 'requests' && (sw.dx <= -48 || (sw.dx < 0 && fastFlick)) && Math.abs(sw.dx) > Math.abs(sw.dy) * 1.25) ||
        (targetTab === 'threads' && (sw.dx >= 48 || (sw.dx > 0 && fastFlick)) && Math.abs(sw.dx) > Math.abs(sw.dy) * 1.25);
      if (matched) {
        void hapticLight();
        switchInboxTab(targetTab);
      } else if (wasLocked) {
        applyInboxDragTransform(0, true);
      }
    },
    onTouchCancel: () => {
      inboxPull.handlers.onTouchCancel();
      const wasLocked = tabSwipeRef.current.locked;
      tabSwipeRef.current.active = false;
      tabSwipeRef.current.locked = false;
      tabSwipeRef.current.source = null;
      if (wasLocked) applyInboxDragTransform(0, true);
    },
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      inboxPull.handlers.onPointerDown?.(e);
      if (e.pointerType === 'touch' || e.button !== 0) return;
      tabSwipeRef.current = {
        active: true,
        locked: false,
        sx: e.clientX,
        sy: e.clientY,
        dx: 0,
        dy: 0,
        t0: Date.now(),
        pointerId: e.pointerId,
        source: 'pointer',
      };
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      inboxPull.handlers.onPointerMove?.(e);
      const sw = tabSwipeRef.current;
      if (!sw.active || sw.source !== 'pointer' || sw.pointerId !== e.pointerId) return;
      sw.dx = e.clientX - sw.sx;
      sw.dy = e.clientY - sw.sy;
      if (!sw.locked) {
        if (Math.abs(sw.dx) < 10 && Math.abs(sw.dy) < 10) return;
        const rightWay = (targetTab === 'requests' && sw.dx < 0) || (targetTab === 'threads' && sw.dx > 0);
        if (rightWay && Math.abs(sw.dx) > Math.abs(sw.dy) * 1.25) {
          sw.locked = true;
          sw.t0 = Date.now();
        } else {
          sw.active = false;
          return;
        }
      }
      const damped = (targetTab === 'requests' ? Math.min(0, sw.dx) : Math.max(0, sw.dx)) * 0.82;
      applyInboxDragTransform(damped, false);
    },
    onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => {
      inboxPull.handlers.onPointerUp?.();
      const sw = tabSwipeRef.current;
      if (!sw.active || sw.source !== 'pointer' || sw.pointerId !== e.pointerId) return;
      const wasLocked = sw.locked;
      sw.active = false;
      sw.locked = false;
      sw.source = null;
      sw.pointerId = null;
      const velocity = Math.abs(sw.dx) / Math.max(1, Date.now() - sw.t0);
      const fastFlick = Math.abs(sw.dx) >= 24 && velocity >= 0.32;
      const matched =
        (targetTab === 'requests' && (sw.dx <= -48 || (sw.dx < 0 && fastFlick)) && Math.abs(sw.dx) > Math.abs(sw.dy) * 1.25) ||
        (targetTab === 'threads' && (sw.dx >= 48 || (sw.dx > 0 && fastFlick)) && Math.abs(sw.dx) > Math.abs(sw.dy) * 1.25);
      if (matched) {
        void hapticLight();
        switchInboxTab(targetTab);
      } else if (wasLocked) {
        applyInboxDragTransform(0, true);
      }
    },
    onPointerCancel: (e: React.PointerEvent<HTMLDivElement>) => {
      inboxPull.handlers.onPointerCancel?.();
      const sw = tabSwipeRef.current;
      if (sw.source !== 'pointer' || sw.pointerId !== e.pointerId) return;
      const wasLocked = sw.locked;
      sw.active = false;
      sw.locked = false;
      sw.source = null;
      sw.pointerId = null;
      if (wasLocked) applyInboxDragTransform(0, true);
    },
  });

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
          className="relative w-full max-w-full h-full bg-[#FFFFFF] overflow-hidden flex flex-col anim-slide"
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
                  onClick={() => switchInboxTab('threads')}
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
                  onClick={() => switchInboxTab('requests')}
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
            <div
              ref={scrollBodyRef}
              {...buildTabSwipeHandlers('threads')}
              onClick={() => {
                if (openMenuReqId) setOpenMenuReqId(null);
              }}
              className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar bg-[#FAFAFA] overscroll-y-contain"
            >
              <PullToRefreshIndicator
                pullPx={inboxPull.pullPx}
                refreshing={inboxPull.refreshing}
                armed={inboxPull.armed}
              />
              <div
                ref={inboxTabPanelRef}
                key={`inbox-tab-${activeTab}`}
                style={inboxPull.contentStyle}
                className={`p-3.5 space-y-3 min-h-full ${tabAnimClass} ${inboxPull.contentClassName}`}
              >
              <div className="px-3.5 py-2.5 rounded-xl bg-[#F4F4F5] text-[#52525B] text-[11px] font-medium leading-snug flex items-center gap-2">
                <AppIcon name="shield" className="w-4 h-4 text-[#52525B] shrink-0" />
                <span>承認するまで返信できず、辞退しても相手には通知されません。</span>
              </div>

              {incomingRequests.length === 0 ? (
                <div className="py-14 px-6 text-center rounded-3xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-1.5">
                  <div className="text-[13px] font-bold text-[#111111]">新しいメッセージリクエストはありません</div>
                  <p className="text-[11px] text-[#71717A]">
                    届いたリクエストはここに表示され、承認・辞退を選択できます。
                  </p>
                </div>
              ) : (
                incomingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-3.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-2.5 shadow-[0_2px_10px_rgba(17,17,17,0.03)]"
                  >
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuReqId(null);
                          onInspectProfile?.(req.profile);
                        }}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left smooth-tap"
                      >
                        <KomaPhotoAvatar
                          photo={req.profile.photos.find((p) => Boolean(p?.customUrl)) ?? req.profile.photos[0]}
                          doodleIdx={req.profile.doodleIdx}
                          name={req.profile.name}
                          sizeClass="w-11 h-11 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[13px] font-bold text-[#111111] truncate">{req.profile.name}</span>
                            <span className="text-[10px] font-semibold text-[#52525B] shrink-0">
                              · {req.purposeTag}
                            </span>
                          </div>
                          <div className="text-[10.5px] text-[#71717A] truncate mt-0.5">
                            {req.profile.faculty || req.profile.sub} {req.profile.ageOrYear}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0 relative">
                        {reportedRequestIds.includes(req.id) && (
                          <span className="crayon-pink-badge px-2 py-0.5 rounded-full text-[10px] font-bold">
                            通報済
                          </span>
                        )}
                        <span className="crayon-amber-badge inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold">
                          <AppIcon name="clock" className="w-3 h-3" />
                          <span>{req.receivedAt}</span>
                        </span>
                        <button
                          type="button"
                          aria-label="その他メニュー"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuReqId((prev) => (prev === req.id ? null : req.id));
                          }}
                          className="w-7 h-7 rounded-full hover:bg-[#F4F4F5] flex items-center justify-center text-[#71717A] text-xs font-bold smooth-tap"
                        >
                          •••
                        </button>
                        {openMenuReqId === req.id && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-0 top-8 z-20 w-28 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] shadow-lg py-1 overflow-hidden"
                          >
                            {onBlockRequest && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuReqId(null);
                                  void hapticLight();
                                  onBlockRequest(req);
                                }}
                                className="w-full px-3 py-2 text-left text-[11.5px] font-semibold text-[#EF4444] hover:bg-[#FAFAFA]"
                              >
                                ブロック
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuReqId(null);
                                setReportedRequestIds((prev) => (prev.includes(req.id) ? prev : [...prev, req.id]));
                                void hapticLight();
                                onReportRequest?.(req);
                                onToast?.(`${req.profile.name}さんのリクエストを通報しました`);
                              }}
                              className="w-full px-3 py-2 text-left text-[11.5px] font-semibold text-[#52525B] hover:bg-[#FAFAFA]"
                            >
                              通報
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="bg-[#F4F4F5] rounded-xl px-3.5 py-2.5 text-[12px] text-[#111111] leading-relaxed break-words">
                      「{req.message}」
                    </div>

                    <div className="grid grid-cols-[auto_1fr_1fr] items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          void hapticLight();
                          onInspectProfile?.(req.profile);
                        }}
                        className="px-2.5 py-2 rounded-xl bg-[#F4F4F5] text-[11px] font-bold text-[#111111] whitespace-nowrap smooth-tap"
                      >
                        プロフィール
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void hapticLight();
                          onDeclineRequest?.(req);
                        }}
                        className="py-2 px-2 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] text-[11.5px] font-bold text-[#52525B] hover:border-[#111111] whitespace-nowrap smooth-tap"
                      >
                        辞退する
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void hapticLight();
                          onAcceptRequest?.(req);
                        }}
                        className="py-2 px-2 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold whitespace-nowrap smooth-tap"
                      >
                        承認してトーク
                      </button>
                    </div>
                  </div>
                ))
              )}
              </div>
            </div>
          ) : sortedThreads.length === 0 ? (
            <div
              ref={scrollBodyRef}
              {...buildTabSwipeHandlers('requests')}
              className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar overscroll-y-contain"
            >
              <PullToRefreshIndicator
                pullPx={inboxPull.pullPx}
                refreshing={inboxPull.refreshing}
                armed={inboxPull.armed}
              />
              <div style={inboxPull.contentStyle} className={`min-h-full flex flex-col items-center justify-center p-6 text-center space-y-2 text-[12px] text-[#71717A] ${inboxPull.contentClassName}`}>
                <span>まだ進行中のトークはありません</span>
                {incomingRequests.length > 0 && (
                  <button
                    type="button"
                    onClick={() => switchInboxTab('requests')}
                    className="px-4 py-2 rounded-full bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold smooth-tap"
                  >
                    受信リクエストを確認する
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div
              ref={scrollBodyRef}
              {...buildTabSwipeHandlers('requests')}
              className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar overscroll-y-contain"
            >
              <PullToRefreshIndicator
                pullPx={inboxPull.pullPx}
                refreshing={inboxPull.refreshing}
                armed={inboxPull.armed}
              />
              <div
                ref={inboxTabPanelRef}
                key={`inbox-tab-${activeTab}`}
                style={inboxPull.contentStyle}
                className={`divide-y divide-[#E4E4E7] min-h-full ${tabAnimClass} ${inboxPull.contentClassName}`}
              >
              {sortedThreads.map((kth) => {
                const profMatch = profiles.find((p) => p.id === kth.profileId);
                const last = kth.messages[kth.messages.length - 1];
                const isPinned = pinnedThreadIds.includes(kth.id);
                const isMuted = mutedThreadIds.includes(kth.id);
                const isUnread = Boolean(kth.unread && !isMuted);
                const mediaBadge = last
                  ? last.type === 'onetime'
                    ? { icon: 'camera' as const, label: last.opened ? '開封済み' : '未確認', text: '1回表示の写真' }
                    : last.mediaType === 'image'
                      ? { icon: 'camera' as const, label: '写真', text: '写真を送信しました' }
                      : last.mediaType === 'video'
                        ? { icon: 'video' as const, label: '動画', text: '動画を送信しました' }
                        : last.mediaType === 'audio'
                          ? { icon: 'mic' as const, label: '音声', text: '音声メッセージ' }
                          : last.mediaType === 'file'
                            ? { icon: 'paperclip' as const, label: 'ファイル', text: last.fileName || 'ファイル' }
                            : null
                  : null;
                const previewText = last ? formatMeetupPreview(last.text ?? '') : '';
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
                    className={`px-4 py-3.5 flex items-center gap-3 cursor-pointer hover:bg-[#FAFAFA] transition select-none ${
                      isUnread ? 'bg-[#F9FAFB]' : ''
                    }`}
                  >
                    <KomaPhotoAvatar
                      photo={profMatch?.photos.find((p) => Boolean(p?.customUrl)) ?? profMatch?.photos[0]}
                      doodleIdx={profMatch?.doodleIdx}
                      name={kth.name}
                      sizeClass="w-12 h-12 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <span className={`text-[13.5px] truncate ${isUnread ? 'font-extrabold text-[#111111]' : 'font-bold text-[#111111]'}`}>
                            {kth.name}
                          </span>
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
                        <span className={`font-num text-[10px] shrink-0 ${isUnread ? 'font-bold text-[#111111]' : 'text-[#71717A]'}`}>
                          {kth.time}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5 min-w-0">
                        {mediaBadge ? (
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                              isUnread ? 'bg-[#111111] text-[#FFFFFF]' : 'bg-[#F4F4F5] text-[#52525B]'
                            }`}>
                              <AppIcon name={mediaBadge.icon} className="w-3 h-3" />
                              <span>{mediaBadge.label}</span>
                            </span>
                            <span className={`text-[12px] truncate min-w-0 ${isUnread ? 'font-bold text-[#111111]' : 'text-[#71717A]'}`}>
                              {mediaBadge.text}
                            </span>
                          </div>
                        ) : (
                          <span className={`text-[12px] truncate min-w-0 flex-1 ${isUnread ? 'font-bold text-[#111111]' : 'text-[#71717A]'}`}>
                            {previewText}
                          </span>
                        )}
                        {isUnread && <span className="w-2 h-2 rounded-full bg-[#EF4444] shrink-0" aria-label="未読" />}
                      </div>
                    </div>
                  </div>
                );
              })}
              </div>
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
