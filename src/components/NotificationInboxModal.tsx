'use client';

import React from 'react';
import { AppIcon } from '@/components/AppIcon';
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

const KIND_BADGE: Record<AppNotificationItem['kind'], { label: string }> = {
  reply: { label: 'コメント' },
  match: { label: 'グループチャット' },
  like: { label: 'リクエスト' },
  footprint: { label: 'フィード' },
  koma_msg: { label: 'メッセージ' },
  cancel: { label: '休講・授業' },
  verify: { label: 'お知らせ' },
  system: { label: 'お知らせ' },
};

export function NotificationInboxModal({
  items,
  title = '通知ボックス',
  subtitle,
  onMarkAllRead,
  onSelectItem,
  onDeleteItem,
  onClearAll,
  onClose,
}: NotificationInboxModalProps) {
  const swipe = useExpandableSheet({ onClose });
  useOverlayLock(true, onClose);
  const liveNowMs = useChatClockTick();
  const unreadCount = items.filter((i) => !i.read).length;

  return (
    <ModalPortal>
      <div ref={swipe.overlayRef} className={getExpandableSheetOverlayClass(swipe.isFullscreen, 'z-[58]')}>
        <div onClick={swipe.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.bodyHandlers}
          className={`${getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'h-[78dvh]')} !bg-[var(--kn-bg)]`}
        >
          <div
            ref={swipe.headerDragZoneRef}
            {...swipe.headerHandlers}
            className="px-4 pt-2.5 pb-2.5 bg-[var(--kn-bg)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[15px] font-bold tracking-[-0.01em] text-[var(--kn-text-primary)] truncate">{title}</h3>
                <p className="font-num tabular-nums text-[12px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                  未読 {unreadCount}件 · {subtitle ?? '返信・休講・お知らせ'}
                </p>
              </div>
              <button
                type="button"
                onClick={swipe.animateClose}
                aria-label="閉じる"
                className="w-9 h-9 -mr-1 flex items-center justify-center shrink-0 kn-press group"
              >
                <span className="w-8 h-8 rounded-full bg-[var(--kn-surface)] group-hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center transition-colors">
                  <AppIcon name="close" className="w-4 h-4" />
                </span>
              </button>
            </div>
            {items.length > 0 && (unreadCount > 0 || onClearAll) && (
              <div className="mt-2.5 flex items-center justify-between gap-2">
                <span className="font-num tabular-nums text-[12px] font-medium text-[var(--kn-text-muted)]">
                  全 {items.length}件
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={onMarkAllRead}
                      className="min-h-[36px] px-3 py-1.5 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold whitespace-nowrap shrink-0 transition-colors kn-press"
                    >
                      すべて既読
                    </button>
                  )}
                  {onClearAll && (
                    <button
                      type="button"
                      onClick={onClearAll}
                      className="min-h-[36px] px-3 py-1.5 kn-control bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors kn-press"
                    >
                      すべて削除
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div
            ref={swipe.scrollRef}
            className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-1 pb-[calc(1.5rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] bg-[var(--kn-bg)]"
          >
            {items.length === 0 ? (
              <div className="kn-section-card py-14 px-4 text-center space-y-2">
                <div className="w-10 h-10 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] mx-auto flex items-center justify-center">
                  <AppIcon name="bell" className="w-5 h-5" />
                </div>
                <p className="text-[13px] font-medium text-[var(--kn-text-secondary)]">
                  新しい通知はありません
                </p>
              </div>
            ) : (
              <div className="kn-section-card divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                {items.map((item) => {
                  const badge = KIND_BADGE[item.kind] ?? KIND_BADGE.system;
                  return (
                    <div
                      key={item.id}
                      className="flex items-stretch bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-subtle)] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectItem(item)}
                        className={`flex-1 min-w-0 text-left py-3.5 space-y-1 kn-press ${
                          onDeleteItem ? 'pl-4 pr-2' : 'px-4'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-[11px] leading-[1.35] font-semibold px-2 py-0.5 rounded-full ${
                              item.read
                                ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                                : 'bg-[var(--kn-badge-blue-bg)] text-[var(--kn-badge-blue-ink)]'
                            }`}
                          >
                            {badge.label}
                          </span>
                          <span className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)] flex items-center gap-1.5 shrink-0">
                            {!item.read && <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-brand)]" />}
                            {formatNoticeRelativeDate(item.createdAtIso || item.time, { now: liveNowMs })}
                          </span>
                        </div>
                        <div className="text-[13px] font-bold text-[var(--kn-text-primary)] flex items-center justify-between gap-2">
                          <span className="min-w-0 truncate">{item.title}</span>
                          {(item.targetPostId ||
                            item.targetThreadId ||
                            item.targetGroupId ||
                            typeof item.targetTab === 'number' ||
                            item.komaAction) && (
                            <span className="text-[12px] font-semibold text-[var(--kn-text-muted)] shrink-0">›</span>
                          )}
                        </div>
                        <p className="text-[12px] text-[var(--kn-text-secondary)] leading-relaxed line-clamp-2">{item.body}</p>
                      </button>
                      {onDeleteItem && (
                        <button
                          type="button"
                          onClick={() => onDeleteItem(item)}
                          aria-label="通知を削除"
                          className="shrink-0 self-start mt-2 mr-1.5 w-9 h-9 flex items-center justify-center kn-press group"
                        >
                          <span className="w-8 h-8 rounded-full text-[var(--kn-text-muted)] group-hover:text-[var(--kn-text-primary)] group-hover:bg-[var(--kn-surface-hover)] flex items-center justify-center transition-colors">
                            <AppIcon name="close" className="w-3.5 h-3.5" />
                          </span>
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
