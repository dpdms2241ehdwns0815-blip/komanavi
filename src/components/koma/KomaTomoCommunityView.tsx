'use client';

import React, { useEffect, useLayoutEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import { ModalPortalThemeProvider } from '@/components/ModalPortal';
import { TabletFloatingWindow } from '@/components/layout/TabletFloatingWindow';
import { PullToRefreshIndicator, usePullToRefresh } from '@/lib/usePullToRefresh';
import { useCommunitySwipe } from '@/components/koma/useCommunitySwipe';
import type { OverlayValues } from '@/components/koma/KomaTomoProfileOverlay';
import { parseFocusAreaList } from '@/components/koma/KomaOnboardingWizard';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import type { FeedFilter } from '@/lib/campusFeed';
import type { CampusGroupRoom, GroupFilter } from '@/lib/campusGroups';
import {
  buildGroupMemberKomaProfile,
  parseCampusMetaParts,
  type GroupMemberProfileHint,
} from '@/components/koma/komaShared';
import type { KomaProfile } from '@/types/komanavi';

const CampusGroupsAndOpenChat = dynamic(
  () => import('@/components/koma/CampusGroupsAndOpenChat').then((m) => m.CampusGroupsAndOpenChat),
  { ssr: false }
);
const CampusInstagramFeed = dynamic(
  () => import('@/components/koma/CampusInstagramFeed').then((m) => m.CampusInstagramFeed),
  { ssr: false }
);

export type KomaTomoCommunityViewValues = OverlayValues & {
  komaPull: ReturnType<typeof usePullToRefresh>;
  communitySwipe: ReturnType<typeof useCommunitySwipe>;
  komaScrollRef: React.RefObject<HTMLDivElement | null>;
  komaMainView: 'groups' | 'feed';
  subtabAnimClass: string;
  groupFilter: GroupFilter;
  chooseGroup: (filter: GroupFilter) => void;
  groupResetSeq: number;
  openCreateGroupSeq: number;
  openLinkedGroupId: string | null;
  openLinkedGroupMode: 'chat' | 'detail' | undefined;
  setJoinedGroupRooms: React.Dispatch<React.SetStateAction<CampusGroupRoom[]>>;
  pinnedGroupRoomIds: string[];
  setPendingShareFeedGroup: React.Dispatch<React.SetStateAction<{ id: string; title: string; category: string } | null>>;
  feedFilter: FeedFilter;
  chooseFeed: (filter: FeedFilter) => void;
  feedResetSeq: number;
  savedSignal: number;
  openMyIgProfileSeq: number;
  openComposerSeq: number;
  pendingShareFeedGroup: { id: string; title: string; category: string } | null;
  feedExternalPostId: string | null;
  feedRefreshRef: React.RefObject<(() => Promise<void>) | null>;
  handleToggleFollowUser: (targetUserId: string) => Promise<void>;
  voiceIntro: { url: string; duration: number } | null;
  openProfileSheet: (
    profile: KomaProfile,
    meta?: {
      fallbackProfile?: KomaProfile;
      directChat?: boolean;
      groupRole?: 'manager' | 'sub_manager' | 'member';
      groupTitle?: string;
      isSelf?: boolean;
    }
  ) => void;
  setSearchTab: React.Dispatch<React.SetStateAction<'groups' | 'feed' | 'talk' | 'my' | null>>;
};

export function KomaTomoCommunityView({ values, overlays }: { values: KomaTomoCommunityViewValues; overlays: React.ReactNode }) {
  const {
    komaPull, communitySwipe, komaScrollRef, komaMainView, subtabAnimClass,
    groupFilter, chooseGroup, groupResetSeq, searchTab, openCreateGroupSeq,
    openLinkedGroupId, openLinkedGroupMode, komaTourCloseModalsSeq,
    setOpenCreateGroupSeq, setOpenLinkedGroupId, setOpenLinkedGroupMode,
    setJoinedGroupRooms, pinnedGroupRoomIds, mutedGroupRoomIds, unreadGroupIds,
    markGroupRoomRead, openProfileSheet, toggleGroupRoomPin, toggleGroupRoomMute,
    groupsRefreshRef, setPendingShareFeedGroup, setKomaMainView, feedFilter,
    chooseFeed, feedResetSeq, savedSignal, selectCommunityTab,
    renderCommunityChrome, isMasterUser, komaTourActive, openMyIgProfileSeq,
    openComposerSeq, voiceIntro, followingIds, handleToggleFollowUser,
    pendingShareFeedGroup, feedExternalPostId, setOpenMyIgProfileSeq,
    setOpenComposerSeq, setFeedExternalPostId, feedRefreshRef,
    openProfileSettings, menuOriginTabRef, menuOrigin, setSearchTab, inboxOpen,
    props,
  } = values;
  const returnToFeedAfterGroupRef = useRef(false);
  const savedScrollByViewRef = useRef<{ groups: number; feed: number }>({ groups: 0, feed: 0 });
  const activeViewRef = useRef<'groups' | 'feed'>(komaMainView);
  const pendingRestoreViewRef = useRef<'groups' | 'feed' | null>(null);
  const returnFeedAnchorRef = useRef<{
    scrollTop: number;
    postId: string | null;
    relativeTop: number | null;
  } | null>(null);

  useEffect(() => {
    const el = komaScrollRef.current;
    if (!el) return;
    const onScroll = () => {
      if (pendingRestoreViewRef.current !== null) return;
      savedScrollByViewRef.current[activeViewRef.current] = el.scrollTop;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [komaScrollRef]);

  useLayoutEffect(() => {
    const prevView = activeViewRef.current;
    activeViewRef.current = komaMainView;
    const el = komaScrollRef.current;
    if (!el || prevView === komaMainView) {
      pendingRestoreViewRef.current = null;
      return;
    }

    const anchor = komaMainView === 'feed' ? returnFeedAnchorRef.current : null;
    const fallbackScrollTop = anchor ? anchor.scrollTop : savedScrollByViewRef.current[komaMainView];
    if (komaMainView === 'feed') {
      returnFeedAnchorRef.current = null;
    }

    const applyTargetScroll = () => {
      let target = fallbackScrollTop;
      if (anchor?.postId && anchor.relativeTop !== null) {
        const escapedId =
          typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
            ? CSS.escape(anchor.postId)
            : anchor.postId.replace(/"/g, '\\"');
        const postEl = el.querySelector<HTMLElement>(`[data-feed-post-id="${escapedId}"]`);
        if (postEl) {
          const elRect = el.getBoundingClientRect();
          const postRect = postEl.getBoundingClientRect();
          if (postRect.height > 0) {
            target = Math.max(0, el.scrollTop + (postRect.top - elRect.top) - anchor.relativeTop);
          }
        }
      }
      if (Math.abs(el.scrollTop - target) > 1) {
        el.scrollTop = target;
      }
      savedScrollByViewRef.current[komaMainView] = el.scrollTop;
    };

    pendingRestoreViewRef.current = komaMainView;
    applyTargetScroll();

    let cancelled = false;
    let raf2 = 0;
    let settleTimer = 0;
    const finishRestore = () => {
      if (pendingRestoreViewRef.current === komaMainView) {
        pendingRestoreViewRef.current = null;
      }
    };
    const cancelByUser = () => {
      cancelled = true;
      finishRestore();
    };
    el.addEventListener('touchstart', cancelByUser, { passive: true, once: true });
    el.addEventListener('wheel', cancelByUser, { passive: true, once: true });
    const raf1 = window.requestAnimationFrame(() => {
      if (cancelled) return;
      applyTargetScroll();
      raf2 = window.requestAnimationFrame(() => {
        if (cancelled) return;
        applyTargetScroll();
      });
    });
    settleTimer = window.setTimeout(() => {
      if (!cancelled) applyTargetScroll();
      finishRestore();
    }, 90);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      if (settleTimer) window.clearTimeout(settleTimer);
      el.removeEventListener('touchstart', cancelByUser);
      el.removeEventListener('wheel', cancelByUser);
      finishRestore();
    };
  }, [komaMainView, komaScrollRef]);

  useEffect(() => {
    if (komaMainView === 'feed') {
      returnToFeedAfterGroupRef.current = false;
    }
  }, [komaMainView]);
  return (
    <ModalPortalThemeProvider themeClassName="kn-koma-theme">
    <div className="kn-koma-theme relative h-full w-full max-w-full overflow-hidden bg-[#FFFFFF]">
    <TabletFloatingWindow contained>
    <div
      ref={komaPull.containerRef}
      {...komaPull.handlers}
      className="relative h-full w-full max-w-full overflow-hidden bg-[#FFFFFF]"
    >
      <PullToRefreshIndicator
        indicatorRef={komaPull.indicatorRef}
        pullPx={komaPull.pullPx}
        refreshing={komaPull.refreshing}
        armed={komaPull.armed}
      />
      <div
        ref={komaPull.contentRef}
        style={komaPull.contentStyle}
        {...communitySwipe}
        data-no-chapter-swipe="strict"
        className={`relative z-10 h-full w-full max-w-full flex flex-col overflow-hidden touch-pan-y bg-[#FFFFFF] ${komaPull.contentClassName}`}
      >
        {renderCommunityChrome(komaMainView, undefined, 'header')}
        <div
          ref={komaScrollRef}
          data-campus-feed-scroll
          data-community-panel
          className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar pb-[calc(148px+var(--sab))] lg:pb-12 overscroll-y-contain touch-pan-y bg-[#FFFFFF]"
        >
        <div className="min-h-full">
        <div className={komaMainView === 'groups' ? `min-h-full ${inboxOpen ? '' : subtabAnimClass}` : 'hidden'}>
          <CampusGroupsAndOpenChat
            catFilter={groupFilter}
            setCatFilter={chooseGroup}
            resetSignal={groupResetSeq}
            isActive={komaMainView === 'groups'}
            searchOpen={searchTab === 'groups'}
            key={`${props.uni}:${props.userId ?? ''}:${komaTourActive}:${isMasterUser}:${Boolean(props.isGuest)}`}
            uni={props.uni}
            userId={props.userId}
            isGuest={Boolean(props.isGuest)}
            isMasterUser={isMasterUser}
            practice={komaTourActive}
            myName={props.myName || 'キャンパスメンバー'}
            myFaculty={props.myFaculty}
            myYear={props.myYear}
            myGender={props.myGender}
            myCampus={props.myCampus}
            myDoodleIdx={props.doodleIdx ?? 0}
            myAvatarUrl={props.myPhotos.find((photo) => Boolean(photo.customUrl))?.customUrl ?? null}
            myFreeSlotLabels={props.myCourses?.length ? props.myFreeSlotLabels : undefined}
            myInterestTags={[...props.myKonomiCards, ...props.myPrivateCustomCards]}
            komaProfiles={props.profiles}
            externalOpenCreateSignal={openCreateGroupSeq}
            onConsumedCreate={() => setOpenCreateGroupSeq(0)}
            externalOpenRoomId={openLinkedGroupId}
            externalOpenRoomMode={openLinkedGroupMode ?? props.externalOpenGroupMode}
            externalCloseModalsSignal={komaTourCloseModalsSeq}
            onClearExternalRoomId={() => {
              setOpenLinkedGroupId(null);
              setOpenLinkedGroupMode(undefined);
            }}
            onCloseExternalRoom={() => {
              if (returnToFeedAfterGroupRef.current) {
                returnToFeedAfterGroupRef.current = false;
                pendingRestoreViewRef.current = 'feed';
                setKomaMainView('feed');
              }
            }}
            onJoinedRoomsChange={setJoinedGroupRooms}
            pinnedGroupRoomIds={pinnedGroupRoomIds}
            mutedGroupRoomIds={mutedGroupRoomIds}
            unreadGroupIds={unreadGroupIds}
            onRoomRead={markGroupRoomRead}
            onOpenMemberProfile={(memberId, memberName, hint?: GroupMemberProfileHint) => {
              if (hint?.isSelf) {
                const selfPhotoUrl =
                  props.myPhotos.find((photo) => Boolean(photo.customUrl))?.customUrl ??
                  null;
                const parsedYear = parseCampusMetaParts(props.myYear).yearNum;
                const selfProfile: KomaProfile = {
                  id: props.userId || memberId || 'self',
                  name: (props.myName || memberName || '自分').trim(),
                  avatarUrl: selfPhotoUrl,
                  ageOrYear: props.myYear || '在学生',
                  sub: [props.myFaculty, props.myYear].filter(Boolean).join(' · ') || '在学生',
                  faculty: props.myFaculty || undefined,
                  yearNum: parsedYear,
                  showFaculty: props.myShowFaculty,
                  showGrade: props.myShowGrade,
                  purposeBadge: props.myPurposeBadge,
                  doodleIdx: props.doodleIdx ?? hint.doodleIdx ?? 0,
                  liked: false,
                  matched: false,
                  promotedToMap: false,
                  voiceIntroUrl: voiceIntro?.url,
                  voiceIntroDurationSec: voiceIntro?.duration,
                  freeMatch: props.myFreeSlotLabels ?? [],
                  konomiCards: props.myKonomiCards,
                  specs: props.mySpecs,
                  photos: props.myPhotos.length > 0
                    ? props.myPhotos
                    : selfPhotoUrl
                      ? [{ scene: 'campus_coffee', caption: '', customUrl: selfPhotoUrl }]
                      : [],
                  qa: [],
                };
                openProfileSheet(selfProfile, {
                  fallbackProfile: selfProfile,
                  isSelf: true,
                  groupRole: hint.role,
                  groupTitle: hint.groupTitle,
                });
                return;
              }
              const matched = props.profiles.find(
                (p) => p.id === memberId || p.name.trim() === memberName.trim()
              );
              const resolved = buildGroupMemberKomaProfile(
                hint ?? { id: memberId, name: memberName },
                matched,
              );
              openProfileSheet(resolved, {
                fallbackProfile: resolved,
                directChat: true,
                groupRole: hint?.role,
                groupTitle: hint?.groupTitle,
              });
            }}
            onTogglePinGroupRoom={toggleGroupRoomPin}
            onToggleMuteGroupRoom={toggleGroupRoomMute}
            onRegisterRefresh={(fn) => {
              groupsRefreshRef.current = fn;
            }}
            onShareToFeed={FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed ? (room: CampusGroupRoom) => {
              if (!room.joined) return;
              setPendingShareFeedGroup({
                id: room.id,
                title: room.title,
                category: room.category,
              });
              setKomaMainView('feed');
            } : undefined}
            blockedUserIds={props.blockedUserIds}
            onBlockUser={props.onBlockProfile}
            onToast={props.onToast}
          />
        </div>
        {FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed && <div className={komaMainView === 'feed' ? `min-h-full ${inboxOpen ? '' : subtabAnimClass}` : 'hidden'}>
          <CampusInstagramFeed
              catFilter={feedFilter} setCatFilter={chooseFeed}
            resetSignal={feedResetSeq}
            searchOpen={searchTab === 'feed'}
            profileSearchOpen={searchTab === 'my'}
            savedSignal={savedSignal}
            onSwipeToTalk={() => selectCommunityTab('talk', 'requests')}
            renderMyChrome={(close, part) => renderCommunityChrome('my', close, part)}
            isActive={komaMainView === 'feed'}
            uni={props.uni}
            userId={props.userId || 'local-student'}
            isGuest={Boolean(props.isGuest)}
            isMasterUser={isMasterUser}
            myName={props.myName || 'キャンパスメンバー'}
            myFaculty={props.myFaculty}
            myYear={props.myYear}
            myDoodleIdx={props.doodleIdx ?? 0}
            myAvatarUrl={props.myPhotos.find((photo) => Boolean(photo.customUrl))?.customUrl ?? null}
            myPhotos={props.myPhotos}
            myShowFaculty={props.myShowFaculty}
            myShowGrade={props.myShowGrade}
            myBio={props.mySpecs.bio}
            myAge={props.mySpecs.age}
            myBirthplace={props.mySpecs.birthplace}
            myPurposeBadge={props.myPurposeBadge}
            myLifeStyle={props.mySpecs.meetPref}
            myFocusAreas={parseFocusAreaList(props.mySpecs.holiday)}
            myInterestTags={[...props.myKonomiCards, ...props.myPrivateCustomCards]}
            myFreeSlotLabels={props.myCourses?.length ? props.myFreeSlotLabels : undefined}
            myCourses={props.myCourses}
            myThreads={props.threads}
            myVoiceIntro={voiceIntro}
            komaProfiles={props.profiles}
            blockedUserIds={props.blockedUserIds}
            onBlockUser={props.onBlockProfile}
            onUnblockUser={props.onUnblockProfile}
            followingIds={followingIds}
            onToggleFollow={handleToggleFollowUser}
            onRequireAuthGate={props.onRequireAuthGate}
            externalOpenMyProfileSignal={openMyIgProfileSeq}
            externalOpenComposerSignal={openComposerSeq}
            externalCloseModalsSignal={komaTourCloseModalsSeq}
            externalShareGroup={pendingShareFeedGroup}
            externalOpenFeedPostId={feedExternalPostId}
            onConsumedExternalProfile={() => setOpenMyIgProfileSeq(0)}
            onConsumedExternalComposer={() => setOpenComposerSeq(0)}
            onConsumedExternalShareGroup={() => setPendingShareFeedGroup(null)}
            onConsumedExternalFeedPost={() => setFeedExternalPostId(null)}
            onRegisterRefresh={(fn) => {
              feedRefreshRef.current = fn;
            }}
            onOpenLinkedGroup={(gid, sourcePostId) => {
              const el = komaScrollRef.current;
              const currentScrollTop = el?.scrollTop ?? savedScrollByViewRef.current.feed;
              let relativeTop: number | null = null;
              if (el && sourcePostId) {
                const escapedId =
                  typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
                    ? CSS.escape(sourcePostId)
                    : sourcePostId.replace(/"/g, '\\"');
                const postEl = el.querySelector<HTMLElement>(`[data-feed-post-id="${escapedId}"]`);
                if (postEl) {
                  const elRect = el.getBoundingClientRect();
                  const postRect = postEl.getBoundingClientRect();
                  if (postRect.height > 0) {
                    relativeTop = postRect.top - elRect.top;
                  }
                }
              }
              savedScrollByViewRef.current.feed = currentScrollTop;
              returnFeedAnchorRef.current = {
                scrollTop: currentScrollTop,
                postId: sourcePostId ?? null,
                relativeTop,
              };
              // Keep Feed mounted and visible underneath the portaled ClubDetailView modal
              // so entering and exiting glides smoothly over the exact post without flashing Groups.
              returnToFeedAfterGroupRef.current = true;
              setOpenLinkedGroupMode('detail');
              setOpenLinkedGroupId(gid);
            }}
            onOpenProfileSettings={openProfileSettings}
            onMyProfileClosed={() => {
              if (menuOriginTabRef.current === 'my') {
                menuOrigin.current = undefined;
                menuOriginTabRef.current = null;
              }
              setSearchTab((prev) => (prev === 'my' ? null : prev));
            }}
            onToast={props.onToast}
          />
        </div>}
          </div>
        </div>
      </div>
      {renderCommunityChrome(komaMainView, undefined, 'nav')}
    </div>
    </TabletFloatingWindow>

      {overlays}
    </div>
    </ModalPortalThemeProvider>
  );
}
