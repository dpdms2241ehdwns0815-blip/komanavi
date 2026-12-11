'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import { hapticLight } from '@/lib/haptics';
import { calcAgeFromIsoDate, type KomaAdminVerifyStatus, type KomaAiVerifyStatus } from '@/lib/komaVerification';
import { formatMeetupPreview, getChatListMediaPreview } from '@/lib/meetupMessage';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import { useDismissOnOutside } from '@/lib/useDismissOnOutside';
import { getLatestThreadMessage, sortThreadsPinnedFirstNewest } from '@/lib/threadSort';
import { useChatClockTick } from '@/lib/useChatFloatingDate';
import { PullToRefreshIndicator, usePullToRefresh } from '@/lib/usePullToRefresh';
import type { KomaProfile, KomaThread } from '@/types/komanavi';

export interface KomaIncomingTalkRequest {
  id: string;
  profile: KomaProfile;
  purposeTag: string;
  message: string;
  receivedAt: string;
  createdAtIso?: string;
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
  onTabChange?: (tab: 'threads' | 'requests') => void;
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
  onTabChange,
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
  const chatNowMs = useChatClockTick();
  const [activeTab, setActiveTab] = useState<'threads' | 'requests'>(initialTab);
  const [tabAnimClass, setTabAnimClass] = useState<string>('');
  const [actionSheetThread, setActionSheetThread] = useState<KomaThread | null>(null);
  useOverlayLock(Boolean(actionSheetThread), () => setActionSheetThread(null));
  const [openMenuReqId, setOpenMenuReqId] = useState<string | null>(null);
  useOverlayLock(Boolean(openMenuReqId), () => setOpenMenuReqId(null));
  useDismissOnOutside(Boolean(openMenuReqId), () => setOpenMenuReqId(null), {
    ignoreSelectors: ['[data-inbox-req-menu]', '[data-inbox-req-trigger]'],
    dismissOnScroll: true,
  });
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
    onTabChange?.(next);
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
    () => sortThreadsPinnedFirstNewest(threads, pinnedThreadIds, chatNowMs),
    [threads, pinnedThreadIds, chatNowMs]
  );

  useSystemBarOverride(
    true,
    { topColor: '#F2F4F6', bottomColor: '#F2F4F6' },
    { topColor: '#141720', bottomColor: '#141720' }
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
        if (Math.hypot(sw.dx, sw.dy) < 9) return;
        const rightWay = (targetTab === 'requests' && sw.dx < 0) || (targetTab === 'threads' && sw.dx > 0);
        if (rightWay && Math.abs(sw.dx) >= Math.abs(sw.dy) * 0.92) {
          inboxPull.cancelPull();
          sw.locked = true;
          sw.sx = e.touches[0].clientX;
          sw.dx = 0;
          sw.t0 = Date.now();
        } else {
          sw.active = false;
          return;
        }
      }
      sw.dx = e.touches[0].clientX - sw.sx;
      const damped = (targetTab === 'requests' ? Math.min(0, sw.dx) : Math.max(0, sw.dx)) * 0.88;
      applyInboxDragTransform(damped, false);
    },
    onTouchEnd: (e: React.TouchEvent<HTMLDivElement>) => {
      inboxPull.handlers.onTouchEnd();
      const sw = tabSwipeRef.current;
      if (!sw.active || sw.source !== 'touch') return;
      const wasLocked = sw.locked;
      sw.active = false;
      sw.locked = false;
      sw.source = null;
      const velocity = Math.abs(sw.dx) / Math.max(1, Date.now() - sw.t0);
      const fastFlick = Math.abs(sw.dx) >= 20 && velocity >= 0.28;
      const matched =
        (targetTab === 'requests' && (sw.dx <= -42 || (sw.dx < 0 && fastFlick))) ||
        (targetTab === 'threads' && (sw.dx >= 42 || (sw.dx > 0 && fastFlick)));
      if (matched) {
        void hapticLight();
        switchInboxTab(targetTab);
      } else if (wasLocked) {
        applyInboxDragTransform(0, true);
      }
      void e;
    },
    onTouchCancel: (e: React.TouchEvent<HTMLDivElement>) => {
      inboxPull.handlers.onTouchCancel();
      void e;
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
        if (Math.hypot(sw.dx, sw.dy) < 9) return;
        const rightWay = (targetTab === 'requests' && sw.dx < 0) || (targetTab === 'threads' && sw.dx > 0);
        if (rightWay && Math.abs(sw.dx) >= Math.abs(sw.dy) * 0.92) {
          inboxPull.cancelPull();
          sw.locked = true;
          sw.sx = e.clientX;
          sw.dx = 0;
          sw.t0 = Date.now();
        } else {
          sw.active = false;
          return;
        }
      }
      sw.dx = e.clientX - sw.sx;
      const damped = (targetTab === 'requests' ? Math.min(0, sw.dx) : Math.max(0, sw.dx)) * 0.88;
      applyInboxDragTransform(damped, false);
    },
    onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => {
      inboxPull.handlers.onPointerUp?.(e);
      const sw = tabSwipeRef.current;
      if (!sw.active || sw.source !== 'pointer' || sw.pointerId !== e.pointerId) return;
      const wasLocked = sw.locked;
      sw.active = false;
      sw.locked = false;
      sw.source = null;
      sw.pointerId = null;
      const velocity = Math.abs(sw.dx) / Math.max(1, Date.now() - sw.t0);
      const fastFlick = Math.abs(sw.dx) >= 20 && velocity >= 0.28;
      const matched =
        (targetTab === 'requests' && (sw.dx <= -42 || (sw.dx < 0 && fastFlick))) ||
        (targetTab === 'threads' && (sw.dx >= 42 || (sw.dx > 0 && fastFlick)));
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
          className="relative w-full max-w-full h-full bg-[var(--kn-bg)] overflow-hidden flex flex-col anim-slide"
        >
          <header className="bg-[var(--kn-bg)] px-4 pt-3 pb-2 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <button type="button" aria-label="戻る" onClick={onCloseInbox} className="w-8 h-8 -ml-1 rounded-full hover:bg-[var(--kn-surface)] flex items-center justify-center text-[var(--kn-text-primary)] transition-colors smooth-tap">
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>
              <h2 className="text-[17px] font-bold text-[var(--kn-text-primary)] tracking-tight">コマ友メッセージ</h2>
            </div>
            {isMessagingApproved && activeTab === 'threads' && sortedThreads.length > 0 && (
              <span className="text-[11px] text-[var(--kn-text-secondary)]">長押しで設定</span>
            )}
          </header>

          {isMessagingApproved && (
            <div className="px-3.5 pb-2.5 bg-[var(--kn-bg)] shrink-0">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-[14px] bg-[#E5E8EC]">
                <button
                  type="button"
                  onClick={() => switchInboxTab('threads')}
                  className={`py-2 px-2 rounded-[11px] text-[12px] font-bold transition-colors inline-flex items-center justify-center gap-1.5 smooth-tap ${
                    activeTab === 'threads'
                      ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                      : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                  }`}
                >
                  <span>トーク ({sortedThreads.length})</span>
                  {hasUnreadThreads && (
                    <span className="w-2 h-2 rounded-full bg-[#EF4444]" aria-label="未読トークあり" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => switchInboxTab('requests')}
                  className={`py-2 px-2 rounded-[11px] text-[12px] font-bold transition-colors inline-flex items-center justify-center gap-1.5 smooth-tap ${
                    activeTab === 'requests'
                      ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                      : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                  }`}
                >
                  <span>メッセージリクエスト</span>
                  {incomingRequests.length > 0 && (
                    <span className="w-2 h-2 rounded-full bg-[#EF4444]" aria-label="受信リクエストあり" />
                  )}
                </button>
              </div>
            </div>
          )}

          {!isMessagingApproved ? (
            <div className="flex-1 overflow-y-auto no-scrollbar px-4 py-5 flex flex-col justify-center bg-[var(--kn-bg)]">
              <div className="space-y-3.5 text-center">
                <div className="kn-section-card p-6 space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-[#FEF9C3] mx-auto flex items-center justify-center text-[#854D0E]">
                    <AppIcon name="lock" className="w-5 h-5" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-[17px] font-bold text-[var(--kn-text-primary)]">
                      {adminVerifyStatus === 'rejected'
                        ? '本人確認書類の再提出が必要です'
                        : '本人確認を確認しています'}
                    </h3>
                    <p className="text-[12.5px] text-[var(--kn-text-secondary)] leading-relaxed">
                      確認が完了するとメッセージの閲覧・送信ができるようになります
                    </p>
                  </div>
                </div>

                <div className="kn-section-card p-4 text-left space-y-2.5 text-[12.5px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--kn-text-secondary)] font-medium">AI一次審査</span>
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
                    <span className="text-[var(--kn-text-secondary)] font-medium">事務局確認</span>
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
                    <div className="pt-2 border-t border-[var(--kn-border-subtle)] text-[11.5px] text-[var(--kn-text-secondary)] leading-snug">
                      {aiVerifyReason}
                    </div>
                  )}
                </div>

                <div className="kn-section-card p-4 text-left space-y-2.5">
                  <div className="text-[12.5px] font-bold text-[var(--kn-text-primary)]">書類の再提出 · 更新</div>
                  <input
                    type="date"
                    value={idBirthDate}
                    onChange={(e) => onChangeBirthDate(e.target.value)}
                    className="w-full bg-[var(--kn-surface-subtle)] rounded-[12px] px-3.5 py-2.5 text-[12.5px] text-[var(--kn-text-primary)] outline-none"
                  />
                  <label className="block w-full py-3 rounded-[14px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-center text-[12.5px] font-bold text-[var(--kn-text-primary)] cursor-pointer transition-colors">
                    {aiVerifyStatus === 'ai_reviewing' ? 'AI審査を実行中...' : '学生証・公的証明書を選択'}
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
                  className="w-full h-[50px] rounded-[16px] bg-[#111111] text-[#FFFFFF] text-[14px] font-bold disabled:opacity-60 smooth-tap"
                >
                  {checkingAdminStatus ? '確認中...' : '承認状況を更新'}
                </button>
              </div>
            </div>
          ) : activeTab === 'requests' ? (
            <div
              ref={(el) => {
                scrollBodyRef.current = el;
                inboxPull.containerRef(el);
              }}
              {...buildTabSwipeHandlers('threads')}
              onClick={() => {
                if (openMenuReqId) setOpenMenuReqId(null);
              }}
              className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar bg-[var(--kn-bg)] overscroll-y-contain"
            >
              <PullToRefreshIndicator
                indicatorRef={inboxPull.indicatorRef}
                pullPx={inboxPull.pullPx}
                refreshing={inboxPull.refreshing}
                armed={inboxPull.armed}
              />
              <div ref={inboxPull.contentRef} className="min-h-full">
              <div
                ref={inboxTabPanelRef}
                key={`inbox-tab-${activeTab}`}
                className={`px-3.5 pt-1 pb-6 space-y-3 min-h-full ${tabAnimClass}`}
              >
              <div className="px-1 py-0.5 text-[var(--kn-text-secondary)] text-[12px] font-medium flex items-center gap-1.5">
                <AppIcon name="shield" className="w-3.5 h-3.5 text-[var(--kn-text-secondary)] shrink-0" />
                <span>承認するまで返信できず、辞退しても通知されません</span>
              </div>

              {incomingRequests.length === 0 ? (
                <div className="py-16 px-6 text-center kn-section-card space-y-1.5">
                  <div className="text-[14px] font-bold text-[var(--kn-text-primary)]">新しいリクエストはありません</div>
                  <p className="text-[12px] text-[var(--kn-text-secondary)]">
                    届いたリクエストはここに表示されます
                  </p>
                </div>
              ) : (
                incomingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="kn-section-card p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuReqId(null);
                          onInspectProfile?.(req.profile);
                        }}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left smooth-tap"
                      >
                        <KomaPhotoAvatar
                          photo={req.profile.photos.find((p) => Boolean(p?.customUrl)) ?? (req.profile.avatarUrl ? { scene: 'campus_coffee', caption: '', customUrl: req.profile.avatarUrl } : req.profile.photos[0])}
                          doodleIdx={req.profile.doodleIdx}
                          name={req.profile.name}
                          sizeClass="w-12 h-12 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span className="text-[15px] font-bold text-[var(--kn-text-primary)] tracking-tight truncate">{req.profile.name}</span>
                            <span className="px-2.5 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] text-[10.5px] font-semibold text-[var(--kn-text-secondary)] shrink-0">
                              {req.purposeTag}
                            </span>
                          </div>
                          <div className="text-[12px] text-[var(--kn-text-secondary)] truncate mt-0.5">
                            {req.profile.faculty || req.profile.sub} · {req.profile.ageOrYear}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0 relative pt-0.5">
                        {reportedRequestIds.includes(req.id) && (
                          <span className="px-2 py-0.5 rounded-full bg-[#FEF2F2] text-[#DC2626] text-[10px] font-semibold">
                            通報済
                          </span>
                        )}
                        <span className="font-num px-2 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] text-[10.5px] font-semibold">
                          {formatNoticeRelativeDate(req.createdAtIso || req.receivedAt, { now: chatNowMs })}
                        </span>
                        <button
                          type="button"
                          data-inbox-req-trigger="true"
                          aria-label="その他メニュー"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuReqId((prev) => (prev === req.id ? null : req.id));
                          }}
                          className="w-7 h-7 rounded-full hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center text-[#8E8E93] text-xs font-bold smooth-tap"
                        >
                          •••
                        </button>
                        {openMenuReqId === req.id && (
                          <div
                            data-inbox-req-menu="true"
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-0 top-8 z-20 w-28 rounded-[16px] bg-[var(--kn-surface)] shadow-[0_10px_28px_rgba(0,0,0,0.14)] ring-1 ring-black/[0.06] py-1 overflow-hidden"
                          >
                            {onBlockRequest && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuReqId(null);
                                  void hapticLight();
                                  onBlockRequest(req);
                                }}
                                className="w-full px-3.5 py-2.5 text-left text-[12px] font-semibold text-[#DC2626] hover:bg-[var(--kn-surface-subtle)]"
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
                              className="w-full px-3.5 py-2.5 text-left text-[12px] font-semibold text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)]"
                            >
                              通報
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="space-y-3">
                      <p className="px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] text-[13px] text-[var(--kn-text-primary)] leading-[1.6] break-words">
                        {req.message}
                      </p>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void hapticLight();
                            onDeclineRequest?.(req);
                          }}
                          className="px-4 h-10 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12.5px] font-semibold text-[var(--kn-text-secondary)] whitespace-nowrap transition-colors smooth-tap"
                        >
                          辞退
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void hapticLight();
                            onAcceptRequest?.(req);
                          }}
                          className="flex-1 h-10 px-4 rounded-full bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12.5px] font-bold whitespace-nowrap transition-colors smooth-tap"
                        >
                          承認してトーク
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
              </div>
              </div>
            </div>
          ) : sortedThreads.length === 0 ? (
            <div
              ref={(el) => {
                scrollBodyRef.current = el;
                inboxPull.containerRef(el);
              }}
              {...buildTabSwipeHandlers('requests')}
              className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar bg-[var(--kn-bg)] overscroll-y-contain"
            >
              <PullToRefreshIndicator
                indicatorRef={inboxPull.indicatorRef}
                pullPx={inboxPull.pullPx}
                refreshing={inboxPull.refreshing}
                armed={inboxPull.armed}
              />
              <div ref={inboxPull.contentRef} className="min-h-full px-3.5 pt-1 pb-6">
                <div className="kn-section-card py-16 px-6 text-center space-y-3 text-[13px] text-[var(--kn-text-secondary)]">
                  <div className="font-semibold text-[var(--kn-text-primary)]">まだ進行中のトークはありません</div>
                  {incomingRequests.length > 0 && (
                    <button
                      type="button"
                      onClick={() => switchInboxTab('requests')}
                      className="px-4 py-2.5 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12.5px] font-bold smooth-tap"
                    >
                      受信リクエストを確認
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div
              ref={(el) => {
                scrollBodyRef.current = el;
                inboxPull.containerRef(el);
              }}
              {...buildTabSwipeHandlers('requests')}
              className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar bg-[var(--kn-bg)] overscroll-y-contain"
            >
              <PullToRefreshIndicator
                indicatorRef={inboxPull.indicatorRef}
                pullPx={inboxPull.pullPx}
                refreshing={inboxPull.refreshing}
                armed={inboxPull.armed}
              />
              <div ref={inboxPull.contentRef} className="min-h-full px-3.5 pt-1 pb-6">
              <div
                ref={inboxTabPanelRef}
                key={`inbox-tab-${activeTab}`}
                className={`kn-section-card divide-y divide-[var(--kn-border-subtle)] overflow-hidden ${tabAnimClass}`}
              >
              {sortedThreads.map((kth) => {
                const profMatch = profiles.find((p) => p.id === kth.profileId);
                const last = getLatestThreadMessage(kth.messages, chatNowMs);
                const isPinned = pinnedThreadIds.includes(kth.id);
                const isMuted = mutedThreadIds.includes(kth.id);
                const isUnread = Boolean(kth.unread && !isMuted);
                const mediaBadge = getChatListMediaPreview(last);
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
                    className={`px-4 py-3.5 flex items-center gap-3 cursor-pointer hover:bg-[var(--kn-surface-subtle)] transition-colors select-none ${
                      isPinned ? 'bg-[#F8F9FB]' : ''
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
                          <span className={`text-[14px] truncate ${isUnread ? 'font-bold text-[var(--kn-text-primary)]' : 'font-semibold text-[var(--kn-text-primary)]'}`}>
                            {kth.name}
                          </span>
                          {isPinned && (
                            <span className="px-1.5 py-0.5 rounded-md bg-[var(--kn-surface-subtle)] text-[10px] font-bold text-[var(--kn-text-primary)] shrink-0">
                              固定
                            </span>
                          )}
                          {isMuted && (
                            <span className="px-1.5 py-0.5 rounded-md bg-[var(--kn-surface-subtle)] text-[10px] font-semibold text-[var(--kn-text-secondary)] shrink-0">
                              通知オフ
                            </span>
                          )}
                        </div>
                        <span className={`font-num text-[11px] shrink-0 ${isUnread ? 'font-bold text-[var(--kn-text-primary)]' : 'text-[var(--kn-text-muted)]'}`}>
                          {formatNoticeRelativeDate(last?.createdAtIso ?? last?.time ?? kth.time, { now: chatNowMs })}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5 min-w-0">
                        {mediaBadge ? (
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                              isUnread ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]' : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                            }`}>
                              <AppIcon name={mediaBadge.icon} className="w-3 h-3" />
                              <span>{mediaBadge.label}</span>
                            </span>
                            <span className={`text-[12.5px] truncate min-w-0 ${isUnread ? 'font-semibold text-[var(--kn-text-primary)]' : 'text-[var(--kn-text-secondary)]'}`}>
                              {mediaBadge.text}
                            </span>
                          </div>
                        ) : (
                          <span className={`text-[12.5px] truncate min-w-0 flex-1 ${isUnread ? 'font-semibold text-[var(--kn-text-primary)]' : 'text-[var(--kn-text-secondary)]'}`}>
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
            </div>
          )}

          {/* Apple iOS Action Sheet for Long-Press Thread Settings */}
          {actionSheetThread && (
            <div
              className="absolute inset-0 z-50 bg-black/35 flex items-end justify-center p-3 pb-[max(0.85rem,env(safe-area-inset-bottom))]"
              onClick={() => setActionSheetThread(null)}
            >
              <div
                className="w-full max-w-full space-y-2 anim-up"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="kn-section-card divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                  <div className="px-4 py-2.5 text-center text-[11.5px] font-semibold text-[var(--kn-text-secondary)] truncate">
                    {actionSheetThread.name}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onTogglePinThread?.(actionSheetThread.id);
                      setActionSheetThread(null);
                    }}
                    className="w-full px-4 py-3.5 text-center text-[14px] font-semibold text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] transition-colors"
                  >
                    {pinnedThreadIds.includes(actionSheetThread.id) ? '上部の固定を解除' : 'トークを上部に固定'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onToggleMuteThread?.(actionSheetThread.id);
                      setActionSheetThread(null);
                    }}
                    className="w-full px-4 py-3.5 text-center text-[14px] font-semibold text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] transition-colors"
                  >
                    {mutedThreadIds.includes(actionSheetThread.id) ? '通知をオンにする' : '通知をオフにする'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteThread?.(actionSheetThread.id);
                      setActionSheetThread(null);
                    }}
                    className="w-full px-4 py-3.5 text-center text-[14px] font-bold text-[#EF4444] hover:bg-[#FEF2F2] transition-colors"
                  >
                    トークを削除
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setActionSheetThread(null)}
                  className="kn-section-card w-full py-3.5 text-center text-[14px] font-bold text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] transition-colors"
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
