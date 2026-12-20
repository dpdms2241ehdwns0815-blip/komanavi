'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import { ModalPortalThemeProvider } from '@/components/ModalPortal';
import { PullToRefreshIndicator, usePullToRefresh } from '@/lib/usePullToRefresh';
import { useCommunitySwipe } from '@/components/koma/useCommunitySwipe';
import type { OverlayValues } from '@/components/koma/KomaTomoProfileOverlay';
import { parseFocusAreaList } from '@/components/koma/KomaOnboardingWizard';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import type { FeedFilter } from '@/lib/campusFeed';
import type { CampusGroupRoom, GroupFilter } from '@/lib/campusGroups';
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
  openProfileSheet: (profile: KomaProfile) => void;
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
  return (
    <ModalPortalThemeProvider themeClassName="kn-koma-theme">
    <div
      ref={komaPull.containerRef}
      {...komaPull.handlers}
      className="kn-koma-theme relative h-full w-full max-w-full overflow-hidden bg-[var(--kn-surface)]"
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
        title="コマ友"
        className={`relative z-10 h-full w-full max-w-full flex flex-col overflow-hidden touch-pan-y bg-[var(--kn-surface)] ${komaPull.contentClassName}`}
      >
        {renderCommunityChrome(komaMainView, undefined, 'header')}
        <div
          ref={komaScrollRef}
          data-campus-feed-scroll
          data-community-panel
          className={`${inboxOpen ? '' : subtabAnimClass} relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar pb-[calc(148px+var(--sab))] overscroll-y-contain touch-pan-y bg-[var(--kn-surface)]`}
        >
        <div className="min-h-full">
        <div className={komaMainView === 'groups' ? 'min-h-full' : 'hidden'}>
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
            myDoodleIdx={props.doodleIdx ?? 0}
            myAvatarUrl={props.customPhotoUrl ?? props.myPhotos.find((photo) => Boolean(photo.customUrl))?.customUrl ?? null}
            myFreeSlotLabels={props.myFreeSlotLabels}
            myInterestTags={props.myKonomiCards}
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
            onJoinedRoomsChange={setJoinedGroupRooms}
            pinnedGroupRoomIds={pinnedGroupRoomIds}
            mutedGroupRoomIds={mutedGroupRoomIds}
            unreadGroupIds={unreadGroupIds}
            onRoomRead={markGroupRoomRead}
            onOpenMemberProfile={(memberId, memberName) => {
              const matched = props.profiles.find(
                (p) => p.id === memberId || p.name.trim() === memberName.trim()
              );
              if (matched) {
                openProfileSheet(matched);
              } else {
                props.onToast?.('このメンバーのコマ友プロフィールはまだ公開されていません');
              }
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
        {FIRST_RELEASE_FEATURE_FLAGS.enableCampusSocialFeed && <div className={komaMainView === 'feed' ? 'min-h-full' : 'hidden'}>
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
            myAvatarUrl={props.customPhotoUrl ?? props.myPhotos.find((photo) => Boolean(photo.customUrl))?.customUrl ?? null}
            myPhotos={props.myPhotos}
            myShowFaculty={props.myShowFaculty}
            myShowGrade={props.myShowGrade}
            myAge={props.mySpecs.age}
            myBirthplace={props.mySpecs.birthplace}
            myPurposeBadge={props.myPurposeBadge}
            myLifeStyle={props.mySpecs.meetPref}
            myFocusAreas={parseFocusAreaList(props.mySpecs.holiday)}
            myInterestTags={[...props.myKonomiCards, ...props.myPrivateCustomCards]}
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
            onOpenLinkedGroup={(gid) => {
              setKomaMainView('groups');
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

      {overlays}
    </div>
    </ModalPortalThemeProvider>
  );
}
