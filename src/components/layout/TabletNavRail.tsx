'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import { AppIcon } from '@/components/AppIcon';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { UserAvatar } from '@/components/UserAvatar';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import {
  dispatchKomaCloseOverlay,
  dispatchKomaRailTab,
  getKomaRailActiveTab,
  subscribeKomaActiveTab,
  type KomaRailSubTab,
} from '@/lib/komaRailBridge';

export interface TabletNavRailProps {
  uni: string;
  nickname?: string;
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

const KOMA_SUB_TABS: Array<{ id: KomaRailSubTab; label: string; icon: 'users' | 'note' | 'plane' | 'user' }> = [
  { id: 'groups', label: '募集', icon: 'users' },
  ...(FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed
    ? [{ id: 'feed' as const, label: 'フィード', icon: 'note' as const }]
    : []),
  { id: 'talk', label: 'トーク', icon: 'plane' },
  { id: 'my', label: 'マイ', icon: 'user' },
];

export function TabletNavRail({
  uni,
  nickname,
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
  const [komaSubTab, setKomaSubTab] = useState<KomaRailSubTab>(() => getKomaRailActiveTab());
  const [komaExpanded, setKomaExpanded] = useState<boolean>(activeChapter === 4);

  useEffect(() => {
    return subscribeKomaActiveTab(setKomaSubTab);
  }, []);

  useEffect(() => {
    if (activeChapter === 4) setKomaExpanded(true);
  }, [activeChapter]);

  useEffect(() => {
    const onTutorialEvent = (ev: Event) => {
      const stepId = (ev as CustomEvent<{ stepId?: string }>).detail?.stepId;
      if (stepId && stepId.startsWith('koma_tour_')) {
        setKomaExpanded(true);
      }
    };
    window.addEventListener('komanavi-tutorial-subaction', onTutorialEvent);
    window.addEventListener('komanavi-tutorial-recover', onTutorialEvent);
    return () => {
      window.removeEventListener('komanavi-tutorial-subaction', onTutorialEvent);
      window.removeEventListener('komanavi-tutorial-recover', onTutorialEvent);
    };
  }, []);

  const navItems = [
    { idx: 0, label: 'ホーム', ariaLabel: 'ホーム・掲示板', unreadCount: 0, icon: 'home' as const },
    { idx: 1, label: '時間割', ariaLabel: '時間割', unreadCount: 0, icon: 'timetable' as const },
    { idx: 2, label: 'トーク', ariaLabel: 'トーク', unreadCount: messageUnreadCount, icon: 'plane' as const },
    { idx: 3, label: 'マップ', ariaLabel: 'マップ', unreadCount: 0, icon: 'pin' as const },
    { idx: 4, label: 'コマ友', ariaLabel: 'コマ友', unreadCount: komaUnreadCount, icon: 'koma' as const },
  ];

  const displayName = (nickname ?? '').trim() || 'マイページ';

  return (
    <aside
      aria-label="メインナビゲーション"
      className="hidden lg:flex lg:flex-col lg:w-[82px] xl:w-[238px] shrink-0 h-full bg-[var(--kn-surface)] border-r border-[var(--kn-border-subtle)] pl-[env(safe-area-inset-left)] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] z-30 select-none"
    >
      {/* Top: Official KomaNavi Logo Mark & University Badge */}
      <div className="px-3 xl:px-4 pt-5 pb-4 flex flex-col items-center xl:items-start gap-2.5 shrink-0">
        <button
          type="button"
          onClick={() => onSelectChapter(0)}
          aria-label="ホームへ戻る"
          className="kn-press flex items-center gap-2.5 min-h-[42px] px-1 rounded-[14px] hover:bg-[var(--kn-bg)] transition-colors text-left w-auto xl:w-full"
        >
          <span className="w-[38px] h-[38px] rounded-[12px] bg-[#FFFFFF] border border-[var(--kn-border-subtle)] shadow-[0_2px_8px_rgba(17,24,39,0.06)] flex items-center justify-center overflow-hidden p-[3px] shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:scale-110 hover:-rotate-3">
            <Image
              src="/assets/brand/komanavi-logo.png"
              alt="コマナビ"
              width={32}
              height={32}
              unoptimized
              priority
              className="w-full h-full object-contain"
            />
          </span>
          <span className="hidden xl:flex flex-col min-w-0 leading-tight">
            <span className="kn-logo-title text-[18px] tracking-[-0.03em] text-[var(--kn-text-primary)] whitespace-nowrap">
              コマナビ
            </span>
            {uni && (
              <span className="text-[11px] font-medium text-[var(--kn-text-secondary)] truncate mt-0.5">
                {uni}
              </span>
            )}
          </span>
        </button>
      </div>

      {/* Subtle Divider */}
      <div className="mx-3 xl:mx-4 h-px bg-[var(--kn-border-subtle)] shrink-0" aria-hidden="true" />

      {/* Center: 5 Primary Chapters + Expandable KomaTomo Sub-Navigation */}
      <nav
        aria-label="チャプター切替"
        className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-2.5 xl:px-3 py-3 flex flex-col gap-1"
      >
        {navItems.map((nav) => {
          const active = activeChapter === nav.idx;
          const isKoma = nav.idx === 4;
          const showKomaSub = isKoma && komaExpanded && activeChapter === 4;
          return (
            <div key={nav.idx} className="flex flex-col">
              <button
                type="button"
                data-tutorial-target={isKoma ? 'tutorial-komatomo-entry' : undefined}
                onClick={() => {
                  if (isKoma && activeChapter === 4) {
                    setKomaExpanded((prev) => !prev);
                    return;
                  }
                  if (isKoma) setKomaExpanded(true);
                  else dispatchKomaCloseOverlay();
                  onSelectChapter(nav.idx);
                }}
                aria-expanded={isKoma ? showKomaSub : undefined}
                aria-label={nav.unreadCount > 0 ? `${nav.ariaLabel}（未読${nav.unreadCount}件）` : nav.ariaLabel}
                aria-current={active ? 'page' : undefined}
                className={`group relative w-full min-h-[52px] xl:min-h-[46px] px-2 xl:px-3.5 rounded-[14px] flex flex-col xl:flex-row items-center justify-center xl:justify-start gap-1 xl:gap-3 text-[11px] xl:text-[14px] leading-tight transition-[transform,background-color,color,box-shadow] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] kn-press ${
                  active
                    ? 'bg-[#EBF4FF] font-bold text-[var(--kn-brand)] shadow-[0_2px_10px_rgba(49,130,246,0.12)]'
                    : 'font-medium text-[var(--kn-text-secondary)] hover:bg-[var(--kn-bg)] hover:text-[var(--kn-text-primary)] hover:translate-x-[2px]'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="kn-tablet-nav-pill hidden xl:block absolute left-1 top-1/2 -translate-y-1/2 w-[3.5px] h-5 rounded-full bg-[var(--kn-brand)]"
                  />
                )}
                <span
                  key={active ? `active-${nav.idx}` : `idle-${nav.idx}`}
                  className={`relative inline-flex items-center justify-center shrink-0 transition-transform duration-200 ${
                    active ? 'kn-tablet-icon-pop' : 'group-hover:scale-110'
                  }`}
                >
                  <CampusIcon name={nav.icon} className="w-[21px] h-[21px]" />
                  {nav.unreadCount > 0 && (
                    <span
                      className="xl:hidden absolute -top-0.5 -right-1 w-[7px] h-[7px] rounded-full bg-[#F04452] ring-[1.5px] ring-[var(--kn-surface)]"
                      aria-label={`未読${nav.unreadCount}件`}
                    />
                  )}
                </span>
                <span className="whitespace-nowrap truncate">{nav.label}</span>
                {nav.unreadCount > 0 && (
                  <span className="hidden xl:inline-flex ml-auto min-w-[20px] h-[20px] px-1.5 rounded-full bg-[#F04452] text-white font-num tabular-nums text-[11px] font-bold items-center justify-center shrink-0 shadow-[0_2px_6px_rgba(240,68,82,0.3)]">
                    {nav.unreadCount > 99 ? '99+' : nav.unreadCount}
                  </span>
                )}
                {isKoma && activeChapter === 4 && (
                  <AppIcon
                    name="chevronDown"
                    className={`hidden xl:block w-3.5 h-3.5 ${nav.unreadCount > 0 ? 'ml-1' : 'ml-auto'} text-[var(--kn-brand)] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                      showKomaSub ? 'rotate-180' : ''
                    }`}
                  />
                )}
              </button>

              {/* Expandable KomaTomo Sub-Navigation (replaces floating bottom bar on tablet) */}
              {showKomaSub && (
                <div
                  role="group"
                  aria-label="コマ友メニュー"
                  className="kn-tablet-submenu-enter mt-1.5 flex flex-col gap-1 xl:ml-4 xl:pl-3 xl:border-l-2 xl:border-[#D6E6FF]"
                >
                  {KOMA_SUB_TABS.map((sub) => {
                    const subActive = komaSubTab === sub.id;
                    const subTutorialTarget =
                      sub.id === 'groups'
                        ? 'tutorial-koma-tab-groups'
                        : sub.id === 'feed'
                          ? 'tutorial-koma-tab-feed'
                          : sub.id === 'my'
                            ? 'tutorial-koma-profile-btn'
                            : undefined;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        data-tutorial-target={subTutorialTarget}
                        aria-current={subActive ? 'page' : undefined}
                        onClick={() => {
                          dispatchKomaRailTab(sub.id);
                        }}
                        className={`kn-tablet-submenu-item relative w-full min-h-[42px] xl:min-h-[38px] px-1.5 xl:px-3 rounded-[12px] flex flex-col xl:flex-row items-center justify-center xl:justify-start gap-0.5 xl:gap-2.5 text-[11px] xl:text-[13px] transition-[transform,background-color,color,box-shadow] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] kn-press ${
                          subActive
                            ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] font-bold shadow-[0_3px_10px_rgba(49,130,246,0.28)]'
                            : 'text-[var(--kn-text-secondary)] font-medium hover:bg-[var(--kn-bg)] hover:text-[var(--kn-text-primary)] hover:translate-x-[2px]'
                        }`}
                      >
                        <span className="relative inline-flex items-center justify-center shrink-0">
                          <CampusIcon name={sub.icon} className="w-[17px] h-[17px]" />
                          {sub.id === 'talk' && komaUnreadCount > 0 && !subActive && (
                            <span
                              className="absolute -top-0.5 -right-1 w-[6px] h-[6px] rounded-full bg-[#F04452] ring-[1.5px] ring-[var(--kn-surface)]"
                              aria-label={`未読${komaUnreadCount}件`}
                            />
                          )}
                        </span>
                        <span className="whitespace-nowrap truncate">{sub.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Bottom: Notifications & Profile Card */}
      <div className="px-2.5 xl:px-3 pt-2.5 pb-4 border-t border-[var(--kn-border-subtle)] flex flex-col gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenNotifications}
          aria-label={notificationUnreadCount > 0 ? `通知（未読${notificationUnreadCount}件）` : '通知'}
          className="relative w-full min-h-[46px] xl:min-h-[44px] px-2 xl:px-3.5 rounded-[14px] flex flex-col xl:flex-row items-center justify-center xl:justify-start gap-1 xl:gap-3 text-[11px] xl:text-[14px] font-medium text-[var(--kn-text-secondary)] hover:bg-[var(--kn-bg)] hover:text-[var(--kn-text-primary)] transition-[transform,background-color,color] duration-200 kn-press"
        >
          <span className="relative inline-flex items-center justify-center shrink-0">
            <AppIcon name="bellOutline" className="w-[21px] h-[21px]" />
            {notificationUnreadCount > 0 && (
              <span
                className="xl:hidden absolute -top-0.5 -right-1 w-[7px] h-[7px] rounded-full bg-[#F04452] ring-[1.5px] ring-[var(--kn-surface)]"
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
          className="kn-tablet-card-hover w-full min-h-[50px] p-1.5 xl:p-2 rounded-[16px] flex flex-col xl:flex-row items-center justify-center xl:justify-start gap-1 xl:gap-2.5 bg-transparent xl:bg-[var(--kn-bg)] hover:bg-[var(--kn-surface-hover)] border border-transparent xl:border-[var(--kn-border-subtle)] kn-press"
        >
          <span className="rounded-full ring-1 ring-[var(--kn-border-subtle)] shrink-0 overflow-hidden bg-[var(--kn-surface)]">
            <UserAvatar
              doodleIdx={doodleIdx}
              customPhotoUrl={customPhotoUrl}
              sizeClass="w-8 h-8 xl:w-9 xl:h-9 rounded-full shrink-0"
            />
          </span>
          <span className="hidden xl:flex flex-col min-w-0 flex-1 text-left leading-tight">
            <span className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">
              {displayName}
            </span>
            <span className="text-[11px] font-medium text-[var(--kn-text-secondary)] truncate mt-0.5">
              マイページ
            </span>
          </span>
          <AppIcon name="chevronRight" className="hidden xl:block w-3.5 h-3.5 text-[var(--kn-text-muted)] shrink-0" />
        </button>
      </div>
    </aside>
  );
}
