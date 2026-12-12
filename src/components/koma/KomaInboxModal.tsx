'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KomaPhotoAvatar } from '@/components/EditorialPhoto';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import { useCommunitySwipe } from './useCommunitySwipe';
import { hapticLight } from '@/lib/haptics';
import { formatMeetupPreview, getChatListMediaPreview } from '@/lib/meetupMessage';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import { useDismissOnOutside } from '@/lib/useDismissOnOutside';
import { getLatestThreadMessage, sortThreadsPinnedFirstNewest } from '@/lib/threadSort';
import { useChatClockTick } from '@/lib/useChatFloatingDate';
import { PullToRefreshIndicator, usePullToRefresh } from '@/lib/usePullToRefresh';
import { getKomaAccountAvatarPhoto } from '@/components/koma/komaShared';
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
  searchOpen: boolean;
  onCloseSearch: () => void;
  onSwipeTab: (tab: 'feed' | 'my') => void;
  renderChrome: (close: () => void) => React.ReactNode;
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
  onRefresh?: () => Promise<void>;
  onCloseInbox: () => void;
  onOpenThread: (kthId: string) => void;
  onRequestsViewed?: () => void;
  onToast?: (msg: string) => void;
}

export function KomaInboxModal({
  searchOpen,
  onCloseSearch,
  onSwipeTab,
  renderChrome,
  threads: allThreads,
  profiles,
  incomingRequests: allRequests = [],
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
  onRefresh,
  onCloseInbox,
  onOpenThread,
  onRequestsViewed,
  onToast,
}: KomaInboxModalProps) {
  const [query, setQuery] = useState('');
  const term = searchOpen ? query.trim().toLowerCase() : '';
  const threads = useMemo(() => term ? allThreads.filter((thread) =>
    [thread.name, profiles.find((p) => p.id === thread.profileId)?.name, ...thread.messages.map((m) => m.text)]
      .some((text) => text?.toLowerCase().includes(term))) : allThreads, [allThreads, profiles, term]);
  const incomingRequests = term ? allRequests.filter((r) =>
    [r.profile.name, r.message].some((text) => text.toLowerCase().includes(term))) : allRequests;
  const chatNowMs = useChatClockTick();
  const [activeTab, setActiveTab] = useState<'threads' | 'requests'>(initialTab);
  const [tabAnimClass, setTabAnimClass] = useState(
    initialTab === 'requests' ? 'koma-subtab-enter-left' : 'koma-subtab-enter-right'
  );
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
  const switchInboxTab = (next: 'threads' | 'requests') => {
    if (next === activeTab) return;
    setTabAnimClass(next === 'requests' ? 'koma-subtab-enter-right' : 'koma-subtab-enter-left');
    setActiveTab(next);
    onTabChange?.(next);
  };

  const inboxPull = usePullToRefresh({
    getScrollTop: () => scrollBodyRef.current?.scrollTop ?? 0,
    onRefresh: async () => {
      if (onRefresh) await onRefresh();
    },
    disabled: !onRefresh,
  });

  useEffect(() => {
    setOpenMenuReqId(null);
  }, [activeTab]);

  // Viewing the request list counts as "seen" so the red unread dot clears
  useEffect(() => {
    if (activeTab === 'requests' && incomingRequests.length > 0) {
      onRequestsViewed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, incomingRequests.length]);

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

  // Feed ↔ threads ↔ requests ↔ My, including swipes across the header and segments.
  const swipeToRequests = activeTab === 'threads' ? () => {
    void hapticLight();
    switchInboxTab('requests');
  } : undefined;
  const swipeToThreads = activeTab === 'requests' ? () => {
    void hapticLight();
    switchInboxTab('threads');
  } : undefined;
  const switchCommunityTab = (tab: 'feed' | 'my') => {
    onCloseInbox();
    onSwipeTab(tab);
  };
  const inboxSwipe = useCommunitySwipe({
    disabled: Boolean(actionSheetThread || openMenuReqId),
    left: swipeToRequests ?? (() => switchCommunityTab('my')),
    right: swipeToThreads ?? (() => switchCommunityTab('feed')),
    onLock: () => {
      clearLongPress();
      inboxPull.cancelPull();
    },
  });
  useEffect(() => clearLongPress, []);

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
          {...inboxSwipe}
          className="relative w-full max-w-full h-full bg-[var(--kn-bg)] overflow-hidden flex flex-col"
        >
          {renderChrome(onCloseInbox)}
          {searchOpen && (
            <div className="mx-4 flex items-center gap-1 pb-2">
              <button type="button" aria-label="戻る" title="検索を閉じる" onClick={onCloseSearch} className="kn-press w-[44px] h-[44px]">←</button>
              <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} aria-label="トーク検索"
                placeholder="名前・メッセージを検索" className="min-w-0 flex-1 bg-white rounded-2xl px-3 min-h-[44px] text-base" />
            </div>
          )}
          {(
            <div className="px-3.5 pb-2.5 bg-[var(--kn-bg)] shrink-0">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-[14px] bg-[#E5E8EC]">
                <button
                  type="button"
                  aria-pressed={activeTab === 'threads'}
                  onClick={() => switchInboxTab('threads')}
                  className={`min-h-[36px] px-1 rounded-[11px] text-[12px] tracking-tight font-bold transition-colors inline-flex items-center justify-center gap-1 smooth-tap ${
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
                  aria-pressed={activeTab === 'requests'}
                  onClick={() => switchInboxTab('requests')}
                  className={`min-h-[36px] px-1 rounded-[11px] text-[12px] tracking-tight font-bold transition-colors inline-flex items-center justify-center gap-1 smooth-tap ${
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

          <div key={activeTab} data-community-panel className={`flex flex-col flex-1 min-h-0 ${tabAnimClass}`}>
          {activeTab === 'requests' ? (
            <div
              ref={(el) => {
                scrollBodyRef.current = el;
                inboxPull.containerRef(el);
              }}
              {...inboxPull.handlers}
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
                className="px-3.5 pt-1 pb-[calc(7rem+var(--sab))] space-y-3 min-h-full"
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
                          photo={getKomaAccountAvatarPhoto(req.profile)}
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
              {...inboxPull.handlers}
              className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar bg-[var(--kn-bg)] overscroll-y-contain"
            >
              <PullToRefreshIndicator
                indicatorRef={inboxPull.indicatorRef}
                pullPx={inboxPull.pullPx}
                refreshing={inboxPull.refreshing}
                armed={inboxPull.armed}
              />
              <div ref={inboxPull.contentRef} className="min-h-full px-3.5 pt-1 pb-[calc(7rem+var(--sab))]">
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
              {...inboxPull.handlers}
              className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar bg-[var(--kn-bg)] overscroll-y-contain"
            >
              <PullToRefreshIndicator
                indicatorRef={inboxPull.indicatorRef}
                pullPx={inboxPull.pullPx}
                refreshing={inboxPull.refreshing}
                armed={inboxPull.armed}
              />
              <div ref={inboxPull.contentRef} className="min-h-full px-3.5 pt-1 pb-[calc(7rem+var(--sab))]">
              <div
                className="rounded-[20px] bg-[#FFFFFF] divide-y divide-[var(--kn-border-subtle)] overflow-hidden"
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
                    className="px-3.5 py-3 flex items-center gap-3 cursor-pointer hover:bg-[var(--kn-surface-subtle)] transition-colors select-none"
                  >
                    <KomaPhotoAvatar
                      photo={profMatch ? getKomaAccountAvatarPhoto(profMatch) : undefined}
                      doodleIdx={profMatch?.doodleIdx}
                      name={kth.name}
                      sizeClass="w-[44px] h-[44px] shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <span className={`text-[14px] font-bold text-[#191F28] truncate`}>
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
                      <div className="flex items-center justify-between gap-2 mt-1 min-w-0">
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

          </div>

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
                <div className="rounded-[20px] bg-[#FFFFFF] divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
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
