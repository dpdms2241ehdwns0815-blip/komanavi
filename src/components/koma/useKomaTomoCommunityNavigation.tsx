'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppHeader } from '@/components/ui/AppHeader';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { useCommunitySwipe, categorySwipeOptions } from '@/components/koma/useCommunitySwipe';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { IS_DEMO_SEED_ENABLED } from '@/data/seed';
import { supabase } from '@/lib/supabase';
import { FEED_FILTERS, type FeedFilter } from '@/lib/campusFeed';
import { GROUP_FILTERS, type GroupFilter } from '@/lib/campusGroups';
import { KONOMI_CARD_CATALOG } from '@/data/constants';
import type { KomaPhotoItem, KomaPurposeBadge, KomaSpecs } from '@/types/komanavi';
import type { KomaTomoChapterProps } from '@/components/KomaTomoChapter';

export type CommunityTab = 'groups' | 'feed' | 'talk' | 'my';

const communityTitles = { groups: '募集', feed: 'フィード', talk: 'トーク', my: 'マイページ' } as const;
const communityIcons = { groups: 'users', feed: 'note', talk: 'plane', my: 'user' } as const;
const OFFICIAL_CARD_SET = new Set<string>(KONOMI_CARD_CATALOG);

interface UseKomaTomoCommunityNavigationArgs {
  props: KomaTomoChapterProps;
  komaMainView: 'groups' | 'feed';
  setKomaMainView: React.Dispatch<React.SetStateAction<'groups' | 'feed'>>;
  switchKomaMainView: (next: 'groups' | 'feed') => void;
  inboxOpen: boolean;
  setInboxOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setInboxTab: React.Dispatch<React.SetStateAction<'threads' | 'requests'>>;
  setActiveKthId: React.Dispatch<React.SetStateAction<string | null>>;
  setSheetProfileId: React.Dispatch<React.SetStateAction<string | null>>;
  setOpenMyIgProfileSeq: React.Dispatch<React.SetStateAction<number>>;
  setOpenCreateGroupSeq: React.Dispatch<React.SetStateAction<number>>;
  setOpenComposerSeq: React.Dispatch<React.SetStateAction<number>>;
  searchTab: CommunityTab | null;
  setSearchTab: React.Dispatch<React.SetStateAction<CommunityTab | null>>;
  quickActionOpen: boolean;
  setQuickActionOpen: React.Dispatch<React.SetStateAction<boolean>>;
  komaScrollRef: React.RefObject<HTMLDivElement | null>;
  groupsRefreshRef: { current: (() => Promise<void>) | null };
  feedRefreshRef: { current: (() => Promise<void>) | null };
  cancelPull: () => void;
  unreadCount: number;
  hasUnreadGroups: boolean;
  hasUnseenRequests: boolean;
  komaUnreadNotifCount: number;
  komaTourActive: boolean;
  menuOrigin: { current: (() => void) | undefined };
  menuOriginTabRef: { current: CommunityTab | null };
  setMyEditOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setDraftNickname: React.Dispatch<React.SetStateAction<string>>;
  setDraftSpecs: React.Dispatch<React.SetStateAction<KomaSpecs>>;
  setDraftKonomi: React.Dispatch<React.SetStateAction<string[]>>;
  setDraftPhotos: React.Dispatch<React.SetStateAction<KomaPhotoItem[]>>;
  setDraftPurpose: React.Dispatch<React.SetStateAction<KomaPurposeBadge | ''>>;
  setDraftShowFaculty: React.Dispatch<React.SetStateAction<boolean>>;
  setDraftShowGrade: React.Dispatch<React.SetStateAction<boolean>>;
}

export function useKomaTomoCommunityNavigation({
  props,
  komaMainView,
  setKomaMainView,
  switchKomaMainView,
  inboxOpen,
  setInboxOpen,
  setInboxTab,
  setActiveKthId,
  setSheetProfileId,
  setOpenMyIgProfileSeq,
  setOpenCreateGroupSeq,
  setOpenComposerSeq,
  searchTab,
  setSearchTab,
  quickActionOpen,
  setQuickActionOpen,
  komaScrollRef,
  groupsRefreshRef,
  feedRefreshRef,
  cancelPull,
  unreadCount,
  hasUnreadGroups,
  hasUnseenRequests,
  komaUnreadNotifCount,
  komaTourActive,
  menuOrigin,
  menuOriginTabRef,
  setMyEditOpen,
  setDraftNickname,
  setDraftSpecs,
  setDraftKonomi,
  setDraftPhotos,
  setDraftPurpose,
  setDraftShowFaculty,
  setDraftShowGrade,
}: UseKomaTomoCommunityNavigationArgs) {
  useEffect(() => {
    if (!inboxOpen && searchTab === 'talk') setSearchTab(null);
  }, [inboxOpen, searchTab, setSearchTab]);

  const selectCommunityTab = (tab: CommunityTab, talkTab: 'threads' | 'requests' = 'threads') => {
    setSearchTab(null);
    if (tab === 'talk' || tab === 'my') {
      if (props.isGuest) {
        props.onRequireAuthGate?.('在学生認証後に利用できます。', 'コマ友');
        return;
      }
      if (tab === 'talk') {
        setActiveKthId(null);
        setSheetProfileId(null);
        setInboxTab(talkTab);
        setInboxOpen(true);
      } else {
        setInboxOpen(false);
        setActiveKthId(null);
        setSheetProfileId(null);
        if (FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed) setOpenMyIgProfileSeq((s) => s + 1);
        else openProfileSettings();
      }
    } else {
      setInboxOpen(false);
      setActiveKthId(null);
      switchKomaMainView(tab);
    }
  };

  // One gesture owner covers the header, topic strip, results and empty space.
  // When crossing sections, enter on the adjacent topic so a reverse swipe undoes it.
  const [groupFilter, setGroupFilter] = useState<GroupFilter>('すべて');
  const [feedFilter, setFeedFilter] = useState<FeedFilter>('すべて');
  const [groupResetSeq, setGroupResetSeq] = useState(0);
  const [feedResetSeq, setFeedResetSeq] = useState(0);
  const onKomaRefreshRef = useRef(props.onRefresh);
  onKomaRefreshRef.current = props.onRefresh;
  const scrollToTop = useCallback(() => komaScrollRef.current?.scrollTo({ top: 0 }), [komaScrollRef]);
  const chooseGroup = (filter: GroupFilter) => { setGroupFilter(filter); scrollToTop(); };
  const chooseFeed = (filter: FeedFilter) => { setFeedFilter(filter); scrollToTop(); };
  const resetCurrentTab = (id: CommunityTab) => {
    setSearchTab(null);
    if (id === 'groups') {
      setGroupFilter('すべて');
      setGroupResetSeq((s) => s + 1);
      scrollToTop();
      void groupsRefreshRef.current?.();
    } else if (id === 'feed') {
      setFeedFilter('すべて');
      setFeedResetSeq((s) => s + 1);
      scrollToTop();
      void feedRefreshRef.current?.();
    }
  };
  const externalOpenKomaTargetRef = useRef(props.externalOpenKomaTarget);
  externalOpenKomaTargetRef.current = props.externalOpenKomaTarget;
  useEffect(() => {
    if (!props.resetSignal) return;
    if (!externalOpenKomaTargetRef.current) {
      setKomaMainView('groups');
      setInboxOpen(false);
      setActiveKthId(null);
      setSheetProfileId(null);
      setQuickActionOpen(false);
      setOpenMyIgProfileSeq(0);
    }
    setSearchTab(null);
    setGroupFilter('すべて');
    setFeedFilter('すべて');
    setGroupResetSeq((s) => s + 1);
    setFeedResetSeq((s) => s + 1);
    scrollToTop();
    void onKomaRefreshRef.current?.();
    void groupsRefreshRef.current?.();
    void feedRefreshRef.current?.();
  }, [
    props.resetSignal,
    groupsRefreshRef,
    feedRefreshRef,
    scrollToTop,
    setActiveKthId,
    setInboxOpen,
    setKomaMainView,
    setOpenMyIgProfileSeq,
    setQuickActionOpen,
    setSearchTab,
    setSheetProfileId,
  ]);
  const swipeOptions = { onLock: cancelPull, disabled: inboxOpen || quickActionOpen };
  const groupsSwipe = categorySwipeOptions(props.isGuest ? ['すべて'] : GROUP_FILTERS, groupFilter, chooseGroup, {
    ...swipeOptions,
    right: props.onSwipeToMap,
    left: () => {
      if (!FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed) return selectCommunityTab('talk');
      chooseFeed('すべて');
      selectCommunityTab('feed');
    },
  });
  const feedSwipe = categorySwipeOptions(props.isGuest ? ['すべて'] : FEED_FILTERS, feedFilter, chooseFeed, {
    ...swipeOptions,
    right: () => {
      chooseGroup(props.isGuest ? 'すべて' : GROUP_FILTERS[GROUP_FILTERS.length - 1]);
      selectCommunityTab('groups');
    },
    left: () => selectCommunityTab('talk'),
  });
  const communitySwipe = useCommunitySwipe(komaMainView === 'groups' ? groupsSwipe : feedSwipe);

  const openProfileSettings = () => {
    setDraftNickname(props.myName ?? '');
    setDraftSpecs(props.mySpecs);
    setDraftKonomi(props.myKonomiCards.filter((c) => OFFICIAL_CARD_SET.has(c)));
    setDraftPhotos(props.myPhotos);
    setDraftPurpose(props.myPurposeBadge);
    setDraftShowFaculty(props.myShowFaculty);
    setDraftShowGrade(props.myShowGrade);
    setMyEditOpen(true);
  };

  const closeMenuDrawerOnly = () => {
    setQuickActionOpen(false);
    setSearchTab(null);
  };

  const navigateFromMenu = () => {
    menuOrigin.current?.();
    menuOrigin.current = undefined;
    menuOriginTabRef.current = null;
    setSheetProfileId(null);
    setQuickActionOpen(false);
    setSearchTab(null);
  };

  const renderCommunityChrome = (tab: CommunityTab, close?: () => void, part: 'all' | 'header' | 'nav' = 'all') => {
    const showTutorialTargets = !close;
    const openMenu = () => {
      menuOrigin.current = close;
      menuOriginTabRef.current = tab;
      setQuickActionOpen(true);
    };
    const tabProps = (id: CommunityTab) => ({
      'aria-current': tab === id ? 'page' as const : undefined,
      onClick: () => {
        if (tab === id && typeof resetCurrentTab === 'function') resetCurrentTab(id);
        if (tab === id) return;
        close?.();
        selectCommunityTab(id);
      },
      className: 'kn-press flex min-w-0 flex-1 flex-col gap-0.5 items-center justify-center min-h-[48px] whitespace-nowrap text-[11px] leading-[15px] ' +
        (tab === id ? 'font-bold text-[var(--kn-link)]' : 'font-medium text-[var(--kn-text-muted)]'),
      children: (
        <>
          <span className="relative inline-flex items-center justify-center">
            <CampusIcon name={communityIcons[id]} className={tab === id ? 'w-6 h-6 text-[var(--kn-brand)]' : 'w-6 h-6'} />
            {id === 'talk' && (unreadCount > 0 || hasUnreadGroups || hasUnseenRequests) && (
              <span
                aria-label="未読メッセージあり"
                className="absolute left-[94%] top-[6%] -translate-x-1/2 -translate-y-1/2 w-[6px] h-[6px] rounded-full bg-[#F04452] ring-[1.5px] ring-[var(--kn-surface)]"
              />
            )}
          </span>
          {id === 'my' ? 'マイ' : communityTitles[id]}
        </>
      ),
    });

    return (
    <>
      {part !== 'nav' && (
      <div className={`shrink-0 bg-[var(--kn-surface)] ${tab === 'feed' ? 'pb-1' : tab === 'talk' || tab === 'my' ? 'pb-[14px]' : ''} ${close ? 'pt-[var(--sat)]' : ''}`}>
        <AppHeader variant="canvas" title={communityTitles[tab]}
          className="!bg-[var(--kn-surface)]" right={
          <div className="flex gap-1">
            <button type="button" aria-label="検索" aria-expanded={searchTab === tab}
              className={`grid place-items-center w-[40px] h-[40px] rounded-full kn-press transition-colors outline-none focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--kn-border-focus)] focus-visible:outline-offset-2 ${
                searchTab === tab
                  ? 'bg-[var(--kn-badge-blue-bg)] text-[var(--kn-brand)]'
                  : 'text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)]'
              }`}
              onClick={() => {
                if (props.isGuest) return props.onRequireAuthGate?.('検索には在学生認証が必要です。', 'コマ友');
                if (!close) komaScrollRef.current?.scrollTo({ top: 0 });
                setSearchTab(searchTab === tab ? null : tab);
              }}>
              <CampusIcon name="search" className="w-[22px] h-[22px]" />
            </button>
            <button type="button" aria-label="メニュー" className="relative grid place-items-center w-[40px] h-[40px] text-ink-primary rounded-full kn-press outline-none focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--kn-border-focus)]"
              onClick={() => props.isGuest ? props.onRequireAuthGate?.('在学生認証後に利用できます。', 'コマ友') : openMenu()}>
              <CampusIcon name="menu" className="w-[23px] h-[23px]" />
              {komaUnreadNotifCount > 0 && <span aria-label="未読通知あり" className="absolute top-1 right-1 w-2 h-2 rounded-full bg-[#F04452]" />}
            </button>
          </div>
        } />
      </div>
      )}
      {part !== 'header' && (
      <>
      {!props.isGuest && (tab === 'groups' || tab === 'feed') && (
        <button
          type="button"
          aria-label={tab === 'groups' ? 'グループを作成' : '投稿を作成'}
          data-tutorial-target={showTutorialTargets && tab === 'groups' ? 'tutorial-koma-create-group' : undefined}
          data-no-chapter-swipe="strict"
          data-community-control
          disabled={tab === 'groups' && !komaTourActive && !(supabase && props.userId) && !IS_DEMO_SEED_ENABLED}
          onClick={() => {
            if (tab === 'groups') setOpenCreateGroupSeq((s) => s + 1);
            else setOpenComposerSeq((s) => s + 1);
          }}
          className="absolute z-40 right-5 bottom-[calc(env(safe-area-inset-bottom)+82px)] grid place-items-center w-[54px] h-[54px] rounded-full bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-white shadow-[0_6px_20px_rgba(49,130,246,0.34)] disabled:opacity-40 kn-press smooth-tap"
        >
          {tab === 'groups' ? (
            <CampusIcon name="plus" className="w-[26px] h-[26px]" />
          ) : (
            <CampusIcon name="edit" className="w-[23px] h-[23px]" />
          )}
        </button>
      )}
      <nav aria-label="コマ友" data-community-control data-no-chapter-swipe="strict" data-no-pull-refresh="true"
         className="absolute inset-x-3 bottom-[calc(var(--sab)+10px)] z-40 mx-auto max-w-lg flex flex-nowrap items-center rounded-full bg-[var(--kn-surface)] shadow-[0_4px_20px_rgba(25,31,40,0.12)] px-2 py-1.5">
        <button type="button" aria-label="コマナビに戻る" onClick={() => { close?.(); setKomaMainView('groups'); setInboxOpen(false); setActiveKthId(null); setSheetProfileId(null); setQuickActionOpen(false); setSearchTab(null); props.onExit(); }}
          className="grid w-12 shrink-0 place-items-center min-h-[48px] kn-press">
          <span className="grid place-items-center w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]">
            <CampusIcon name="back" className="w-[24px] h-[24px]" />
          </span>
        </button>
        {showTutorialTargets ? (
          <>
            <button type="button" data-tutorial-target="tutorial-koma-tab-groups" {...tabProps('groups')} />
            {FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed && <button type="button" data-tutorial-target="tutorial-koma-tab-feed" {...tabProps('feed')} />}
            <button type="button" {...tabProps('talk')} />
            <button type="button" data-tutorial-target="tutorial-koma-profile-btn" {...tabProps('my')} />
          </>
        ) : (
          <>
            <button type="button" {...tabProps('groups')} />
            {FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed && <button type="button" {...tabProps('feed')} />}
            <button type="button" {...tabProps('talk')} />
            <button type="button" {...tabProps('my')} />
          </>
        )}
      </nav>
      </>
      )}
    </>
    );
  };

  return {
    closeMenuDrawerOnly,
    communitySwipe,
    chooseFeed,
    chooseGroup,
    feedFilter,
    feedResetSeq,
    groupFilter,
    groupResetSeq,
    navigateFromMenu,
    openProfileSettings,
    renderCommunityChrome,
    selectCommunityTab,
  };
}
