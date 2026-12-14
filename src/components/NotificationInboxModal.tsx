'use client';

import React from 'react';
import { ChatInvitationInbox } from '@/components/ChatInvitationInbox';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { useChatClockTick } from '@/lib/useChatFloatingDate';
import { useOverlayLock } from '@/lib/overlayNavigation';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import type { AppNotificationItem } from '@/types/komanavi';

interface NotificationInboxModalProps {
  items: AppNotificationItem[];
  title?: string;
  subtitle?: string;
  onMarkAllRead: () => void;
  onSelectItem: (item: AppNotificationItem) => void;
  onDeleteItem?: (item: AppNotificationItem) => void;
  onClearAll?: () => void;
  onGroupInviteAccepted?: () => void;
  onClose: () => void;
}

const KIND_BADGE: Record<AppNotificationItem['kind'], { label: string; cls: string }> = {
  reply: { label: 'コメント', cls: 'bg-surface-subtle text-ink-secondary border-line-subtle' },
  match: { label: 'グループチャット', cls: 'bg-surface-subtle text-ink-secondary border-line-subtle' },
  like: { label: 'リクエスト', cls: 'bg-surface-subtle text-ink-secondary border-line-subtle' },
  footprint: { label: 'フィード', cls: 'bg-surface-subtle text-ink-secondary border-line-subtle' },
  koma_msg: { label: 'メッセージ', cls: 'bg-surface-subtle text-ink-secondary border-line-subtle' },
  cancel: { label: '休講・授業', cls: 'bg-surface-subtle text-ink-secondary border-line-subtle' },
  verify: { label: 'お知らせ', cls: 'bg-surface-subtle text-ink-secondary border-line-subtle' },
  system: { label: 'お知らせ', cls: 'bg-surface-subtle text-ink-secondary border-line-subtle' },
};

export function NotificationInboxModal({
  items,
  title = '通知ボックス',
  subtitle,
  onMarkAllRead,
  onSelectItem,
  onDeleteItem,
  onClearAll,
  onGroupInviteAccepted,
  onClose,
}: NotificationInboxModalProps) {
  const swipe = useExpandableSheet({ onClose });
  useOverlayLock(true, onClose);
  const liveNowMs = useChatClockTick();
  const unreadCount = items.filter((i) => !i.read).length;

  return (
    <ModalPortal>
      <div ref={swipe.overlayRef} className={getExpandableSheetOverlayClass(swipe.isFullscreen, 'z-[58]')}>
        <div onClick={onClose} className="absolute inset-0 bg-[#191F28]/30 anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.bodyHandlers}
          className={`${getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'max-h-[82dvh] h-[82dvh]')} !bg-[var(--kn-bg)]`}
        >
          <div
            ref={swipe.headerDragZoneRef}
            {...swipe.headerHandlers}
            className="px-4 pt-2.5 pb-2.5 bg-[var(--kn-bg)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[16px] font-bold tracking-[-0.015em] text-[var(--kn-text-primary)] truncate">{title}</h3>
                <p className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                  未読 {unreadCount}件 · {subtitle ?? '返信・休講・お知らせ'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="閉じる"
                className="w-8 h-8 rounded-full bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] text-[12px] flex items-center justify-center transition-colors smooth-tap shrink-0"
              >
                ✕
              </button>
            </div>
            {items.length > 0 && (unreadCount > 0 || onClearAll) && (
              <div className="mt-2.5 flex items-center justify-between gap-2">
                <span className="font-num text-[11px] font-medium text-[var(--kn-text-muted)]">
                  全 {items.length}件
                </span>
                <div className="flex items-center gap-1.5">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={onMarkAllRead}
                      className="px-2.5 py-1 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold smooth-tap"
                    >
                      すべて既読
                    </button>
                  )}
                  {onClearAll && (
                    <button
                      type="button"
                      onClick={onClearAll}
                      className="px-2.5 py-1 kn-control bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] border border-[var(--kn-border-subtle)] text-[11px] font-semibold transition-colors smooth-tap"
                    >
                      すべて削除
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div ref={swipe.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-3.5 pt-1 pb-6 bg-[var(--kn-bg)]">
            <ChatInvitationInbox onAccepted={onGroupInviteAccepted} />
            {items.length === 0 ? (
              <div className="kn-section-card py-14 text-center text-[12.5px] text-[var(--kn-text-secondary)]">
                新しい通知はありません
              </div>
            ) : (
              <div className="kn-section-card divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                {items.map((item) => {
                  const badge = KIND_BADGE[item.kind] ?? KIND_BADGE.system;
                  return (
                    <div
                      key={item.id}
                      className={`flex items-stretch transition-colors ${
                        item.read ? 'bg-[var(--kn-surface)] hover:bg-[#F9FAFB]' : 'bg-[#F9FAFB]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectItem(item)}
                        className="flex-1 min-w-0 text-left px-4 py-3.5 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${badge.cls}`}>
                            {badge.label}
                          </span>
                          <span className="font-num text-[10.5px] text-[var(--kn-text-secondary)] flex items-center gap-1.5">
                            {!item.read && <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-brand)]" />}
                            {formatNoticeRelativeDate(item.createdAtIso || item.time, { now: liveNowMs })}
                          </span>
                        </div>
                        <div className="text-[13px] font-bold text-[var(--kn-text-primary)] flex items-center justify-between gap-2">
                          <span className="truncate">{item.title}</span>
                          {(item.targetPostId ||
                            item.targetThreadId ||
                            item.targetGroupId ||
                            typeof item.targetTab === 'number' ||
                            item.komaAction) && (
                            <span className="text-[12px] font-semibold text-[var(--kn-text-muted)] shrink-0">›</span>
                          )}
                        </div>
                        <p className="text-[11.5px] text-[var(--kn-text-secondary)] leading-relaxed line-clamp-2">{item.body}</p>
                      </button>
                      {onDeleteItem && (
                        <button
                          type="button"
                          onClick={() => onDeleteItem(item)}
                          aria-label="通知を削除"
                          className="shrink-0 self-start mt-2.5 mr-2.5 w-7 h-7 rounded-full text-[var(--kn-text-muted)] hover:text-[#191F28] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center transition-colors smooth-tap"
                        >
                          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <line x1="18" y1="6" x2="6" y2="18" />
                            <line x1="6" y1="6" x2="18" y2="18" />
                          </svg>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
