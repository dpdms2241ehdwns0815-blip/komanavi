'use client';

import React from 'react';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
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
  onClose: () => void;
}

const KIND_BADGE: Record<AppNotificationItem['kind'], { label: string; cls: string }> = {
  reply: { label: 'コメント', cls: 'bg-[#F4F4F5] text-[#52525B] border-[#E4E4E7]' },
  match: { label: 'グループチャット', cls: 'bg-[#F4F4F5] text-[#52525B] border-[#E4E4E7]' },
  like: { label: 'リクエスト', cls: 'bg-[#F4F4F5] text-[#52525B] border-[#E4E4E7]' },
  footprint: { label: 'フィード', cls: 'bg-[#F4F4F5] text-[#52525B] border-[#E4E4E7]' },
  koma_msg: { label: 'メッセージ', cls: 'bg-[#F4F4F5] text-[#52525B] border-[#E4E4E7]' },
  cancel: { label: '休講・授業', cls: 'bg-[#F4F4F5] text-[#52525B] border-[#E4E4E7]' },
  verify: { label: 'お知らせ', cls: 'bg-[#F4F4F5] text-[#52525B] border-[#E4E4E7]' },
  system: { label: 'お知らせ', cls: 'bg-[#F4F4F5] text-[#52525B] border-[#E4E4E7]' },
};

export function NotificationInboxModal({
  items,
  title = '通知ボックス',
  subtitle,
  onMarkAllRead,
  onSelectItem,
  onClose,
}: NotificationInboxModalProps) {
  const swipe = useExpandableSheet({ onClose });
  useOverlayLock(true, onClose);
  const unreadCount = items.filter((i) => !i.read).length;

  return (
    <ModalPortal>
      <div ref={swipe.overlayRef} className={getExpandableSheetOverlayClass(swipe.isFullscreen, 'z-[58]')}>
        <div onClick={onClose} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.bodyHandlers}
          className={getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'max-h-[82dvh] h-[82dvh] sm:h-[740px]')}
        >
          <div
            ref={swipe.headerDragZoneRef}
            {...swipe.headerHandlers}
            className="px-5 pt-2.5 pb-3 border-b border-black/[0.06] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[16px] font-bold tracking-[-0.015em] text-[#111111]">{title}</h3>
                <p className="text-[11px] text-[#71717A] mt-0.5">
                  未読 {unreadCount}件 · {subtitle ?? '返信・休講・お知らせ'}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={onMarkAllRead}
                    className="px-3 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold smooth-tap"
                  >
                    すべて既読
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="w-8 h-8 rounded-full bg-[#F4F4F5] text-[#52525B] text-[12px] flex items-center justify-center"
                >
                  ✕
                </button>
              </div>
            </div>
          </div>

          <div ref={swipe.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar">
            {items.length === 0 ? (
              <div className="m-5 py-14 text-center text-[12.5px] text-[#71717A] bg-[#FAF9F6] rounded-[20px]">
                新しい通知はありません
              </div>
            ) : (
              <div className="divide-y divide-[#F1F1F3]">
                {items.map((item) => {
                  const badge = KIND_BADGE[item.kind] ?? KIND_BADGE.system;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectItem(item)}
                      className={`w-full text-left px-5 py-3.5 transition space-y-1 ${
                        item.read ? 'bg-[#FFFFFF] hover:bg-[#FAFAFA]' : 'bg-[#FAF9F6]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${badge.cls}`}>
                          {badge.label}
                        </span>
                        <span className="font-num text-[10.5px] text-[#71717A] flex items-center gap-1.5">
                          {!item.read && <span className="w-1.5 h-1.5 rounded-full bg-[#111111]" />}
                          {item.time}
                        </span>
                      </div>
                      <div className="text-[13px] font-bold text-[#111111] flex items-center justify-between gap-2">
                        <span className="truncate">{item.title}</span>
                        {(item.targetPostId ||
                          item.targetThreadId ||
                          item.targetGroupId ||
                          typeof item.targetTab === 'number' ||
                          item.komaAction) && (
                          <span className="text-[12px] font-semibold text-[#A1A1AA] shrink-0">›</span>
                        )}
                      </div>
                      <p className="text-[11.5px] text-[#52525B] leading-relaxed line-clamp-2">{item.body}</p>
                    </button>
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
