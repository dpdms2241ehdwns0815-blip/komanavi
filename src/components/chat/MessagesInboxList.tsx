'use client';

import { useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { getUniversitySchoolColor } from '@/data/universities';
import { AppIcon } from '@/components/AppIcon';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { ChatInvitationInbox } from '@/components/ChatInvitationInbox';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { UserAvatar } from '@/components/UserAvatar';
import { formatMeetupPreview } from '@/lib/meetupMessage';
import { ChatListMessagePreview } from '@/components/chat/ChatListMessagePreview';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import type { GlobalChatMessageHit } from '@/lib/chatEngine';
import { getCircleBadgeClass } from '@/lib/campusGroups';
import { getLatestThreadMessage } from '@/lib/threadSort';
import type { DmThread, UniversityName } from '@/types/komanavi';

type PendingJumpMessage = { threadId: string; msgId: string; query: string };

interface MessagesInboxListProps {
  uni: UniversityName;
  onRefresh?: () => Promise<void>;
  isLoadingThreads?: boolean;
  isRefreshing: boolean;
  activeThreadId: string | null;
  onOpenThread: (id: string | null) => void;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  threadFilter: 'all' | 'unread';
  toggleThreadFilter: () => void;
  selectThreadFilter: (filter: 'all' | 'unread') => void;
  unreadCount: number;
  filterAnimClass: string;
  normalizedInboxSearch: string;
  filtered: DmThread[];
  globalMessageHits: GlobalChatMessageHit<DmThread>[];
  showThreadsSkeleton: boolean;
  msgScrollRef: RefObject<HTMLDivElement | null>;
  threadsWrapperRef: RefObject<HTMLDivElement | null>;
  renderedThreads: DmThread[];
  threadsStartIdx: number;
  threadsTopSpacerPx: number;
  threadsBottomSpacerPx: number;
  measureThreadRowRef: (absoluteIndex: number) => (node: HTMLElement | null) => void;
  threadsSentinelRef: RefObject<HTMLDivElement | null>;
  hasMoreThreads: boolean;
  chatNowMs: number;
  isThreadVerified: (thread: DmThread) => boolean;
  pinnedThreadIds: string[];
  mutedThreadIds: string[];
  hasReadableUnread: (thread: DmThread) => boolean;
  onOpenThreadMenu: (threadId: string) => void;
  onSetPendingJumpMsg: Dispatch<SetStateAction<PendingJumpMessage | null>>;
}

export function MessagesInboxList({
  uni,
  onRefresh,
  isLoadingThreads,
  isRefreshing,
  activeThreadId,
  onOpenThread,
  searchQuery,
  onSearchQueryChange,
  threadFilter,
  toggleThreadFilter,
  selectThreadFilter,
  unreadCount,
  filterAnimClass,
  normalizedInboxSearch,
  filtered,
  globalMessageHits,
  showThreadsSkeleton,
  msgScrollRef,
  threadsWrapperRef,
  renderedThreads,
  threadsStartIdx,
  threadsTopSpacerPx,
  threadsBottomSpacerPx,
  measureThreadRowRef,
  threadsSentinelRef,
  hasMoreThreads,
  chatNowMs,
  isThreadVerified,
  pinnedThreadIds,
  mutedThreadIds,
  hasReadableUnread,
  onOpenThreadMenu,
  onSetPendingJumpMsg,
}: MessagesInboxListProps) {
  const threadHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const threadLongPressedRef = useRef(false);

  return (
      <div
        ref={msgScrollRef}
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain no-scrollbar pb-16"
      >
        <div data-no-filter-toggle="true" className="px-4 pt-2.5 pb-1" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-2 h-10 px-3 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)]">
            <AppIcon name="search" className="w-3.5 h-3.5 text-[var(--kn-text-muted)] shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="トーク・メッセージを検索"
              aria-label="トーク・メッセージを検索"
              className="flex-1 min-w-0 bg-transparent text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="検索をクリア"
                onClick={() => onSearchQueryChange('')}
                className="w-6 h-6 rounded-full bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 smooth-tap"
              >
                <AppIcon name="close" className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
        <div
          className="flex items-center gap-2 px-4 pt-1.5 pb-2"
          role="group"
          aria-label="トークの絞り込み"
        >
          {(['all', 'unread'] as const).map((filter) => (
            <button
              type="button"
              key={filter}
              aria-pressed={threadFilter === filter}
              onClick={(e) => {
                e.stopPropagation();
                if (threadFilter === filter) toggleThreadFilter();
                else selectThreadFilter(filter);
              }}
              className="kn-control kn-press inline-flex min-h-[40px] items-center gap-1.5 px-4 text-[14px] font-bold bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] aria-pressed:bg-[var(--kn-text-primary)] aria-pressed:text-[var(--kn-surface)]"
            >
              {filter === 'all' ? 'すべて' : '未読'}
              {filter === 'unread' && unreadCount > 0 && (
                <span className="font-num inline-flex min-w-5 h-5 px-1 items-center justify-center rounded-full bg-[var(--kn-status-danger)] text-[12px] text-[var(--kn-brand-ink)]">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>
          ))}
        </div>
      <div key={threadFilter} data-community-panel className={`overflow-hidden ${filterAnimClass}`}>
        {!normalizedInboxSearch && (
          <div className="px-4">
            <ChatInvitationInbox onAccepted={() => { void onRefresh?.(); }} />
          </div>
        )}
        {normalizedInboxSearch && filtered.length > 0 && (
          <div className="px-4 pt-1 pb-1 text-[11px] font-bold text-[var(--kn-text-muted)]">
            トーク ({filtered.length}件)
          </div>
        )}
        {filtered.length === 0 && globalMessageHits.length === 0 ? (
          isLoadingThreads || isRefreshing ? (
            showThreadsSkeleton ? <SkeletonLoader variant="messagesRows" /> : null
          ) : (
            <div className="px-4 py-6 cursor-pointer">
              <EmptyStateCard
                borderless
                emoji="💬"
                title={
                  normalizedInboxSearch
                    ? '一致するトーク・メッセージはありません'
                    : threadFilter === 'unread'
                      ? '未読のトークはありません'
                      : 'メッセージはありません'
                }
              />
            </div>
          )
        ) : (
        <>
        {filtered.length > 0 && (
        <div
          ref={threadsWrapperRef}
          className="kn-inbox-list"
          style={
            threadsTopSpacerPx > 0 || threadsBottomSpacerPx > 0
              ? { paddingTop: threadsTopSpacerPx, paddingBottom: threadsBottomSpacerPx }
              : undefined
          }
        >
        {renderedThreads.map((th, idx) => {
          const absIdx = threadsStartIdx + idx;
          const lastMsg = getLatestThreadMessage(th.messages, chatNowMs);
          const isUniOfficial = th.category === '公式・通知';
          const isWithdrawnPeer = !isUniOfficial && Boolean(th.peerWithdrawn);
          const verified = isThreadVerified(th);
          const displayName = isUniOfficial
            ? `${uni} 学事お知らせ`
            : isWithdrawnPeer
              ? '退会済みユーザー'
              : th.name;
          const isPinned = pinnedThreadIds.includes(th.id);
          const isMuted = mutedThreadIds.includes(th.id);
          const showUnreadDot = hasReadableUnread(th);
          return (
            <div
              key={th.id}
              ref={measureThreadRowRef(absIdx)}
              data-thread-row="true"
              data-tutorial-target={absIdx === 0 ? 'tutorial-dm-first-thread' : undefined}
              onPointerDown={() => {
                threadLongPressedRef.current = false;
                if (threadHoldTimerRef.current) clearTimeout(threadHoldTimerRef.current);
                threadHoldTimerRef.current = setTimeout(() => {
                  threadLongPressedRef.current = true;
                  onOpenThreadMenu(th.id);
                }, 480);
              }}
              onPointerUp={() => {
                if (threadHoldTimerRef.current) {
                  clearTimeout(threadHoldTimerRef.current);
                  threadHoldTimerRef.current = null;
                }
              }}
              onPointerLeave={() => {
                if (threadHoldTimerRef.current) {
                  clearTimeout(threadHoldTimerRef.current);
                  threadHoldTimerRef.current = null;
                }
              }}
              onPointerCancel={() => {
                if (threadHoldTimerRef.current) {
                  clearTimeout(threadHoldTimerRef.current);
                  threadHoldTimerRef.current = null;
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                onOpenThreadMenu(th.id);
              }}
              onClick={() => {
                if (threadLongPressedRef.current) {
                  threadLongPressedRef.current = false;
                  return;
                }
                onSetPendingJumpMsg(null);
                onOpenThread(th.id);
              }}
              className={`kn-inbox-row px-4 py-3.5 cursor-pointer transition-colors select-none kn-press active:bg-[var(--kn-surface-subtle)] [@media(hover:hover)and(pointer:fine)]:hover:bg-[var(--kn-surface-subtle)] ${
                isUniOfficial ? 'block space-y-1.5' : 'flex items-center gap-3.5'
              } ${
                activeThreadId === th.id
                  ? 'bg-[var(--kn-surface-subtle)]'
                  : 'bg-[var(--kn-surface)]'
              }`}
            >
              {isUniOfficial ? (
                <>
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isPinned && (
                        <span className="text-[var(--kn-text-primary)] shrink-0 inline-flex" title="固定表示中">
                          <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M12 17v5" />
                            <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
                          </svg>
                        </span>
                      )}
                      <span
                        aria-hidden="true"
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: getUniversitySchoolColor(uni) }}
                      />
                      <span className="text-[13px] font-semibold text-[var(--kn-text-primary)] truncate">
                        {displayName}
                      </span>
                      <span className="text-[11px] px-1.5 py-0.5 rounded bg-[var(--kn-bg)] text-[var(--kn-text-secondary)] shrink-0">
                        {verified ? '公式認証 ✓' : '非公式・参考要約'}
                      </span>
                      {isMuted && (
                        <span className="text-[var(--kn-text-muted)] shrink-0 inline-flex" title="通知オフ">
                          <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5" />
                            <path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7" />
                            <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                            <path d="m2 2 20 20" />
                          </svg>
                        </span>
                      )}
                    </div>
                    <span className="font-num text-[11px] text-[var(--kn-text-muted)] shrink-0">
                      {formatNoticeRelativeDate(
                        lastMsg?.createdAtIso ?? th.lastMessageAt ?? lastMsg?.time ?? th.time,
                        { now: chatNowMs }
                      )}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2.5 min-w-0">
                    <p
                      className={`text-[13px] text-[var(--kn-text-primary)] truncate flex-1 ${
                        showUnreadDot ? 'font-semibold' : 'font-medium'
                      }`}
                    >
                      {lastMsg ? formatMeetupPreview(lastMsg.text) : ''}
                    </p>
                    {showUnreadDot && <span className="w-[7px] h-[7px] rounded-full bg-[var(--kn-brand)] shrink-0" aria-label="未読" />}
                  </div>
                </>
              ) : (
                <>
              {isWithdrawnPeer ? (
                <div className="w-12 h-12 rounded-full bg-[var(--kn-surface-hover)] text-[var(--kn-text-muted)] flex items-center justify-center shrink-0">
                  <AppIcon name="user" className="w-6 h-6" />
                </div>
              ) : (
                <UserAvatar doodleIdx={th.doodleIdx} customPhotoUrl={th.avatarUrl} sizeClass="w-12 h-12 shrink-0" />
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-start justify-between gap-2.5 min-w-0">
                  <div className="flex items-center gap-x-1.5 gap-y-1 flex-wrap min-w-0 flex-1">
                    <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                      {isPinned && (
                        <span className="text-[var(--kn-text-primary)] shrink-0 inline-flex" title="固定表示中">
                          <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M12 17v5" />
                            <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
                          </svg>
                        </span>
                      )}
                      <span
                        className={`text-[15px] leading-[1.35] truncate font-semibold ${
                          isWithdrawnPeer ? 'text-[var(--kn-text-secondary)]' : 'text-[var(--kn-text-primary)]'
                        }`}
                      >
                        {displayName}
                      </span>
                      {isWithdrawnPeer && (
                        <span className="px-1.5 py-0.5 rounded-md bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-muted)] shrink-0">
                          退会済み
                        </span>
                      )}
                      {isMuted && (
                        <span className="text-[var(--kn-text-muted)] shrink-0 inline-flex" title="通知オフ">
                          <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5" />
                            <path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7" />
                            <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                            <path d="m2 2 20 20" />
                          </svg>
                        </span>
                      )}
                    </span>
                    {th.circleBadge?.label && (
                      <span
                        className={`${getCircleBadgeClass(th.circleBadge.tone)} px-2 py-0.5 kn-tag shrink-0 whitespace-nowrap`}
                      >
                        {th.circleBadge.label}
                      </span>
                    )}
                  </div>
                  <span className="font-num text-[11px] font-normal shrink-0 pt-0.5 text-[var(--kn-text-muted)]">
                    {formatNoticeRelativeDate(
                      lastMsg?.createdAtIso ?? th.lastMessageAt ?? lastMsg?.time ?? th.time,
                      { now: chatNowMs }
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2.5 min-w-0">
                  <ChatListMessagePreview message={lastMsg} />
                  {showUnreadDot && <span className="w-[7px] h-[7px] rounded-full bg-[var(--kn-brand)] shrink-0" aria-label="未読" />}
                </div>
              </div>
                </>
              )}
            </div>
          );
        })}
        {hasMoreThreads && <div ref={threadsSentinelRef} className="h-6" aria-hidden="true" />}
        </div>
        )}
        {normalizedInboxSearch && globalMessageHits.length > 0 && (
          <div data-no-filter-toggle="true" className="pt-2">
            <div className="px-4 py-1 text-[11px] font-bold text-[var(--kn-text-muted)]">
              メッセージ ({globalMessageHits.length}件)
            </div>
            <div className="kn-inbox-list">
              {globalMessageHits.map((hit) => {
                const th = hit.thread;
                const isUniOfficial = th.category === '公式・通知';
                const isWithdrawnPeer = !isUniOfficial && Boolean(th.peerWithdrawn);
                const roomName = isUniOfficial
                  ? `${uni} 学事お知らせ`
                  : isWithdrawnPeer
                    ? '退会済みユーザー'
                    : th.name;
                return (
                  <button
                    key={`${th.id}:${hit.messageId}`}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSetPendingJumpMsg({
                        threadId: th.id,
                        msgId: hit.messageId,
                        query: searchQuery.trim(),
                      });
                      onOpenThread(th.id);
                    }}
                    className="kn-inbox-row w-full text-left px-4 py-3 flex items-center gap-3 bg-[var(--kn-surface)] [@media(hover:hover)and(pointer:fine)]:hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors"
                  >
                    {isUniOfficial ? (
                      <div
                        className="w-10 h-10 rounded-full bg-[var(--kn-surface-subtle)] flex items-center justify-center shrink-0"
                        aria-hidden="true"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: getUniversitySchoolColor(uni) }}
                        />
                      </div>
                    ) : (
                      <UserAvatar doodleIdx={th.doodleIdx} customPhotoUrl={th.avatarUrl} sizeClass="w-10 h-10 shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">
                          {roomName}
                        </span>
                        <span className="font-num text-[11px] text-[var(--kn-text-muted)] shrink-0">
                          {formatNoticeRelativeDate(hit.createdAtIso ?? hit.time, { now: chatNowMs })}
                        </span>
                      </div>
                      <p className="text-[12px] text-[var(--kn-text-secondary)] line-clamp-2 break-words mt-0.5">
                        {hit.senderName ? <span className="font-semibold text-[var(--kn-text-primary)]">{hit.senderName}: </span> : null}
                        {hit.text}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        </>
        )}
      </div>
      </div>
  );
}
