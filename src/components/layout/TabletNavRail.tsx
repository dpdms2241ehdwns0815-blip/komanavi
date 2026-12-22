'use client';

import React from 'react';
import { AppIcon } from '@/components/AppIcon';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { UserAvatar } from '@/components/UserAvatar';

export interface TabletNavRailProps {
  uni: string;
  activeChapter: number;
  messageUnreadCount: number;
  komaUnreadCount: number;
  notificationUnreadCount: number;
  doodleIdx: number;
  customPhotoUrl: string | null;
  onSelectChapter: (idx: number) => void;
  onOpenNotifications: () => void;
  onOpenMyPage: () => void;
}

export function TabletNavRail({
  uni,
  activeChapter,
  messageUnreadCount,
  komaUnreadCount,
  notificationUnreadCount,
  doodleIdx,
  customPhotoUrl,
  onSelectChapter,
  onOpenNotifications,
  onOpenMyPage,
}: TabletNavRailProps) {
  const navItems = [
    { idx: 0, label: 'ホーム', ariaLabel: 'ホーム・掲示板', unreadCount: 0, icon: 'home' as const },
    { idx: 1, label: '時間割', ariaLabel: '時間割', unreadCount: 0, icon: 'timetable' as const },
    { idx: 2, label: 'トーク', ariaLabel: 'トーク', unreadCount: messageUnreadCount, icon: 'plane' as const },
    { idx: 3, label: 'マップ', ariaLabel: 'マップ', unreadCount: 0, icon: 'pin' as const },
    { idx: 4, label: 'コマ友', ariaLabel: 'コマ友', unreadCount: komaUnreadCount, icon: 'koma' as const },
  ];

  return (
    <aside
      aria-label="メインナビゲーション"
      className="hidden lg:flex lg:flex-col lg:w-[88px] xl:w-[220px] shrink-0 h-full bg-[var(--kn-surface)] border-r border-[var(--kn-border-subtle)] pl-[env(safe-area-inset-left)] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] z-30 select-none"
    >
      {/* Top: Brand logo & university */}
      <div className="px-3 xl:px-5 pt-5 pb-4 flex flex-col items-center xl:items-start gap-1 shrink-0">
        <button
          type="button"
          onClick={() => onSelectChapter(0)}
          aria-label="ホームへ戻る"
          className="kn-press flex items-center gap-2.5 min-h-[40px] rounded-[var(--kn-radius-sm)] text-left"
        >
          <span
            aria-hidden="true"
            className="w-9 h-9 rounded-[12px] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] flex items-center justify-center text-[17px] font-bold shrink-0"
          >
            コ
          </span>
          <span className="kn-logo-title hidden xl:inline text-[19px] tracking-[-0.02em] text-[var(--kn-text-primary)] whitespace-nowrap">
            コマナビ
          </span>
        </button>
        {uni && (
          <p className="hidden xl:block w-full truncate text-[12px] font-medium text-[var(--kn-text-secondary)] pl-0.5 pt-0.5">
            {uni}
          </p>
        )}
      </div>

      {/* Center: 5 primary chapters */}
      <nav aria-label="チャプター切替" className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-2.5 xl:px-3 py-2 flex flex-col gap-1.5">
        {navItems.map((nav) => {
          const active = activeChapter === nav.idx;
          return (
            <button
              key={nav.idx}
              type="button"
              onClick={() => onSelectChapter(nav.idx)}
              aria-label={nav.unreadCount > 0 ? `${nav.ariaLabel}（未読${nav.unreadCount}件）` : nav.ariaLabel}
              aria-current={active ? 'page' : undefined}
              className={`relative w-full min-h-[48px] px-2 xl:px-3.5 rounded-[var(--kn-radius-md)] flex flex-col xl:flex-row items-center justify-center xl:justify-start gap-1 xl:gap-3 text-[11px] xl:text-[14px] leading-tight transition-colors kn-press ${
                active
                  ? 'bg-[var(--kn-badge-blue-bg)] font-bold text-[var(--kn-link)]'
                  : 'font-medium text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              <span className="relative inline-flex items-center justify-center shrink-0">
                <CampusIcon name={nav.icon} className="w-[22px] h-[22px]" />
                {nav.unreadCount > 0 && (
                  <span
                    className="absolute -top-0.5 -right-1 w-[7px] h-[7px] rounded-full bg-[#F04452] ring-[1.5px] ring-[var(--kn-surface)]"
                    aria-label={`未読${nav.unreadCount}件`}
                  />
                )}
              </span>
              <span className="whitespace-nowrap truncate">{nav.label}</span>
              {nav.unreadCount > 0 && (
                <span className="hidden xl:inline-flex ml-auto min-w-[20px] h-[20px] px-1.5 rounded-full bg-[#F04452] text-white font-num tabular-nums text-[11px] font-bold items-center justify-center shrink-0">
                  {nav.unreadCount > 99 ? '99+' : nav.unreadCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom: Notifications & MyPage */}
      <div className="px-2.5 xl:px-3 pt-2 pb-4 border-t border-[var(--kn-border-subtle)] flex flex-col gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenNotifications}
          aria-label={notificationUnreadCount > 0 ? `通知（未読${notificationUnreadCount}件）` : '通知'}
          className="relative w-full min-h-[46px] px-2 xl:px-3.5 rounded-[var(--kn-radius-md)] flex flex-col xl:flex-row items-center justify-center xl:justify-start gap-1 xl:gap-3 text-[11px] xl:text-[14px] font-medium text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)] transition-colors kn-press"
        >
          <span className="relative inline-flex items-center justify-center shrink-0">
            <AppIcon name="bellOutline" className="w-[21px] h-[21px]" />
            {notificationUnreadCount > 0 && (
              <span
                className="absolute -top-0.5 -right-1 w-[7px] h-[7px] rounded-full bg-[#F04452] ring-[1.5px] ring-[var(--kn-surface)]"
                aria-label={`未読${notificationUnreadCount}件`}
              />
            )}
          </span>
          <span className="whitespace-nowrap truncate">通知</span>
          {notificationUnreadCount > 0 && (
            <span className="hidden xl:inline-flex ml-auto min-w-[20px] h-[20px] px-1.5 rounded-full bg-[#F04452] text-white font-num tabular-nums text-[11px] font-bold items-center justify-center shrink-0">
              {notificationUnreadCount > 99 ? '99+' : notificationUnreadCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenMyPage}
          aria-label="マイページ"
          className="w-full min-h-[46px] px-2 xl:px-3 rounded-[var(--kn-radius-md)] flex flex-col xl:flex-row items-center justify-center xl:justify-start gap-1 xl:gap-2.5 text-[11px] xl:text-[14px] font-medium text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)] transition-colors kn-press"
        >
          <UserAvatar
            doodleIdx={doodleIdx}
            customPhotoUrl={customPhotoUrl}
            sizeClass="w-8 h-8 rounded-full shrink-0"
          />
          <span className="hidden xl:inline whitespace-nowrap truncate">マイページ</span>
        </button>
      </div>
    </aside>
  );
}
