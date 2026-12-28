'use client';

import { useEffect, useMemo, useState } from 'react';
import { KomaProfileDetailModal } from '@/components/koma/KomaProfileDetailModal';
import type { OverlayValues } from '@/components/koma/KomaTomoProfileOverlay';
import { getKomaAccountAvatarPhoto, parseCampusMetaParts } from '@/components/koma/komaShared';
import type { CampusFeedPost } from '@/lib/campusFeed';
import { fetchLiveCampusFeedPosts } from '@/lib/campusFeedService';
import type { CampusGroupRoom } from '@/lib/campusGroups';
import { fetchCampusGroups } from '@/lib/campusGroupService';
import { getKomaRequestBlockStatus } from '@/lib/komaRequestCooldown';
import { pushOverlayReturnAction } from '@/lib/overlayNavigation';
import type { KomaProfile } from '@/types/komanavi';

export function KomaTomoUserDetailOverlay({ values }: { values: OverlayValues }) {
  const {
    blockedSet,
    closeProfileSheet,
    deletedKthIds,
    followingIds,
    formatProfileMetaLine,
    getCommonCourseMatches,
    getSharedOfficialCards,
    handleAcceptIncomingRequest,
    handleToggleFollowUser,
    incomingRequests,
    respondedRequestIds,
    isMessagingApproved,
    joinedGroupRooms,
    komaCooldowns,
    myProfileOpen,
    setMyProfileOpen,
    openMyIgProfileSeq,
    openProfileSettings,
    openProfileSheet,
    photoIndices,
    playingVoiceProfId,
    props,
    renderCommunityChrome,
    requestLikeWithConfirm,
    returnFromDirectChatRef,
    selectCommunityTab,
    setActiveKthId,
    setFeedExternalPostId,
    setFollowingIds,
    setMsgLikeDraft,
    setMsgLikeTarget,
    setOpenComposerSeq,
    setOpenLinkedGroupId,
    setOpenLinkedGroupMode,
    setOpenMyIgProfileSeq,
    setPendingConfirm,
    setPhotoIndices,
    sheetProfile,
    sheetProfileMeta,
    switchKomaMainView,
    toggleProfileVoicePlay,
    voiceIntro,
  } = values;

  // Render the unified My Profile synchronously when `myProfileOpen` flips true
  // so transitioning from Talk never flashes the underlying Recruit (`募集`) view.
  const instantSelfOpen = Boolean(myProfileOpen || (openMyIgProfileSeq && openMyIgProfileSeq > 0));
  const isSelf = Boolean(sheetProfileMeta?.isSelf || instantSelfOpen);
  const isMyTabProfile = Boolean(
    instantSelfOpen || (sheetProfileMeta?.isSelf && sheetProfileMeta?.openedFromMyTab)
  );
  const handleCloseProfile = () => {
    setMyProfileOpen?.(false);
    closeProfileSheet();
  };
  const liveSelfProfile = useMemo<KomaProfile>(() => {
    const selfPhotoUrl =
      props.myPhotos.find((photo) => Boolean(photo.customUrl))?.customUrl ??
      props.customPhotoUrl ??
      null;
    const parsedYear = parseCampusMetaParts(props.myYear).yearNum;
    return {
      id: props.userId || 'self',
      name: (props.myName || '自分').trim(),
      avatarUrl: selfPhotoUrl,
      ageOrYear: props.myYear || '在学生',
      sub: [props.myFaculty, props.myYear].filter(Boolean).join(' · ') || '在学生',
      faculty: props.myFaculty || undefined,
      yearNum: parsedYear,
      showFaculty: props.myShowFaculty,
      showGrade: props.myShowGrade,
      purposeBadge: props.myPurposeBadge,
      doodleIdx: props.doodleIdx ?? 0,
      liked: false,
      matched: false,
      promotedToMap: false,
      voiceIntroUrl: voiceIntro?.url,
      voiceIntroDurationSec: voiceIntro?.duration,
      freeMatch: props.myFreeSlotLabels ?? [],
      konomiCards: props.myKonomiCards,
      specs: props.mySpecs,
      photos:
        props.myPhotos.length > 0
          ? props.myPhotos
          : selfPhotoUrl
            ? [{ scene: 'campus_coffee', caption: '', customUrl: selfPhotoUrl }]
            : [],
      qa: [],
    };
  }, [
    props.customPhotoUrl,
    props.doodleIdx,
    props.myFaculty,
    props.myFreeSlotLabels,
    props.myKonomiCards,
    props.myName,
    props.myPhotos,
    props.myPurposeBadge,
    props.myShowFaculty,
    props.myShowGrade,
    props.mySpecs,
    props.myYear,
    props.userId,
    voiceIntro?.duration,
    voiceIntro?.url,
  ]);

  // Route KomaTomo `マイ` tab / profile triggers directly to the unified MemberProfilePage.
  useEffect(() => {
    if (!openMyIgProfileSeq || openMyIgProfileSeq <= 0) return;
    setOpenMyIgProfileSeq(0);
    openProfileSheet(liveSelfProfile, {
      fallbackProfile: liveSelfProfile,
      isSelf: true,
      openedFromMyTab: true,
    });
  }, [liveSelfProfile, openMyIgProfileSeq, openProfileSheet, setOpenMyIgProfileSeq]);

  const effectiveProfile = isSelf ? liveSelfProfile : sheetProfile;
  const targetProfileId = effectiveProfile?.id;
  const targetProfileName = effectiveProfile?.name?.trim() ?? '';
  const [activityRetrySeq, setActivityRetrySeq] = useState(0);
  const [activityState, setActivityState] = useState<{
    profileId: string;
    groups: CampusGroupRoom[];
    feeds: CampusFeedPost[];
    loading: boolean;
    feedsError: boolean;
    groupsError: boolean;
  } | null>(null);

  useEffect(() => {
    const targetId = targetProfileId;
    const targetName = targetProfileName;
    if (!targetId || props.isGuest) {
      setActivityState(null);
      return;
    }
    const seedGroups = isSelf
      ? (joinedGroupRooms ?? []).filter((r: CampusGroupRoom) => r.joined && !r.deleted)
      : [];
    setActivityState({
      profileId: targetId,
      groups: seedGroups,
      feeds: [],
      loading: true,
      feedsError: false,
      groupsError: false,
    });
    const controller = new AbortController();
    let cancelled = false;
    const viewerId = props.userId || targetId;
    void Promise.allSettled([
      fetchCampusGroups(props.uni, viewerId, controller.signal),
      fetchLiveCampusFeedPosts(props.uni, 80, controller.signal),
    ]).then(([groupsRes, feedsRes]) => {
      if (cancelled) return;
      const allGroups = groupsRes.status === 'fulfilled' ? groupsRes.value : seedGroups;
      const filteredGroups = allGroups.filter((room) => {
        if (room.deleted || room.isBlinded) return false;
        if (isSelf && room.joined) return true;
        if (room.hostUserId === targetId) return true;
        return (room.members ?? []).some(
          (m) => m.id === targetId || (Boolean(targetName) && m.name?.trim() === targetName)
        );
      });
      const dedupedGroups: CampusGroupRoom[] = [];
      const seenGroupIds = new Set<string>();
      for (const g of filteredGroups) {
        if (seenGroupIds.has(g.id)) continue;
        seenGroupIds.add(g.id);
        dedupedGroups.push(g);
      }
      const allFeeds = feedsRes.status === 'fulfilled' ? feedsRes.value : [];
      const filteredFeeds = allFeeds.filter((post) => {
        if (post.deleted || post.blinded || post.hiddenByMe) return false;
        if (post.authorId === targetId) return true;
        if (isSelf && Boolean(targetName) && post.authorName?.trim() === targetName) return true;
        return false;
      });
      setActivityState({
        profileId: targetId,
        groups: dedupedGroups,
        feeds: filteredFeeds,
        loading: false,
        feedsError: feedsRes.status === 'rejected',
        groupsError: groupsRes.status === 'rejected',
      });
    });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activityRetrySeq, isSelf, joinedGroupRooms, props.isGuest, props.uni, props.userId, targetProfileId, targetProfileName]);

  const activeActivity =
    effectiveProfile && activityState?.profileId === effectiveProfile.id ? activityState : null;
  const isBlocked = Boolean(effectiveProfile && blockedSet?.has(effectiveProfile.id));
  const incomingReq =
    effectiveProfile && !isSelf && !isBlocked
      ? incomingRequests?.find((r) => r.profile.id === effectiveProfile.id)
      : undefined;
  const hasExistingThread =
    effectiveProfile && !isSelf && !isBlocked
      ? props.threads.some(
          (t) =>
            (t.profileId === effectiveProfile.id ||
              (effectiveProfile.name.trim() && t.name.trim() === effectiveProfile.name.trim())) &&
            !deletedKthIds?.includes(t.id) &&
            !t.peerWithdrawn
        )
      : false;
  const hasAcceptedRequest =
    effectiveProfile && !isSelf && !isBlocked
      ? respondedRequestIds?.[effectiveProfile.id] === 'accepted'
      : false;
  const allowDirectChat =
    !isSelf &&
    !isBlocked &&
    Boolean(
      sheetProfileMeta?.directChat ||
        effectiveProfile?.matched ||
        hasExistingThread ||
        hasAcceptedRequest ||
        incomingReq
    );

  return effectiveProfile ? (
    <KomaProfileDetailModal
      profile={effectiveProfile}
      myKonomiCards={props.myKonomiCards}
      photoIndex={photoIndices[effectiveProfile.id] ?? 0}
      isMessagingApproved={isMessagingApproved}
      playingVoiceProfId={playingVoiceProfId}
      commonCourses={isSelf ? [] : getCommonCourseMatches(effectiveProfile)}
      sharedOfficialCards={isSelf ? [] : getSharedOfficialCards(effectiveProfile)}
      metaLine={formatProfileMetaLine(effectiveProfile)}
      hasBlockCallback={!isSelf && Boolean(props.onBlockProfile)}
      isFollowing={followingIds.includes(effectiveProfile.id)}
      isGuest={Boolean(props.isGuest)}
      isSelf={isSelf}
      isBlocked={isBlocked}
      allowDirectChat={allowDirectChat}
      universityName={props.uni}
      groupRole={sheetProfileMeta?.groupRole}
      groupTitle={sheetProfileMeta?.groupTitle}
      joinedGroups={props.isGuest ? undefined : (activeActivity?.groups ?? [])}
      authoredFeeds={props.isGuest ? undefined : (activeActivity?.feeds ?? [])}
      activityLoading={Boolean(!props.isGuest && (!activeActivity || activeActivity.loading))}
      feedsError={Boolean(activeActivity?.feedsError)}
      groupsError={Boolean(activeActivity?.groupsError)}
      onRetryActivity={() => setActivityRetrySeq((s) => s + 1)}
      initialTab={sheetProfileMeta?.initialTab}
      currentUserId={props.userId}
      followingIds={followingIds}
      knownUsers={props.profiles.map((p) => ({
        id: p.id,
        nickname: p.name,
        avatarUrl: getKomaAccountAvatarPhoto(p)?.customUrl ?? p.avatarUrl ?? null,
        doodleIdx: p.doodleIdx,
        faculty: p.faculty,
        grade: p.ageOrYear,
      }))}
      onToggleFollowById={handleToggleFollowUser}
      onOpenGroup={(roomId) => {
        const savedProfile = effectiveProfile;
        const savedMeta = {
          ...(sheetProfileMeta ?? {}),
          ...(isSelf ? { isSelf: true } : {}),
          ...(isMyTabProfile ? { openedFromMyTab: true } : {}),
          initialTab: 'groups' as const,
        };
        pushOverlayReturnAction(() => {
          openProfileSheet(savedProfile, savedMeta);
        }, 'koma-group');
        handleCloseProfile();
        switchKomaMainView('groups');
        setOpenLinkedGroupMode('detail');
        setOpenLinkedGroupId(roomId);
      }}
      onOpenFeedPost={(postId) => {
        const savedProfile = effectiveProfile;
        const savedMeta = {
          ...(sheetProfileMeta ?? {}),
          ...(isSelf ? { isSelf: true } : {}),
          ...(isMyTabProfile ? { openedFromMyTab: true } : {}),
          initialTab: 'feeds' as const,
        };
        pushOverlayReturnAction(() => {
          openProfileSheet(savedProfile, savedMeta);
        }, 'koma-feed');
        handleCloseProfile();
        switchKomaMainView('feed');
        setFeedExternalPostId(postId);
      }}
      bottomChrome={isMyTabProfile && renderCommunityChrome ? renderCommunityChrome('my', handleCloseProfile, 'nav') : undefined}
      onSwipeToTalk={
        isMyTabProfile
          ? () => {
              handleCloseProfile();
              selectCommunityTab('talk', 'requests');
            }
          : undefined
      }
      onCreatePost={
        isSelf
          ? () => {
              handleCloseProfile();
              switchKomaMainView('feed');
              setOpenComposerSeq((s) => s + 1);
            }
          : undefined
      }
      onExploreGroups={
        isSelf
          ? () => {
              handleCloseProfile();
              switchKomaMainView('groups');
            }
          : undefined
      }
      onEditMyProfile={() => {
        // Keep the origin profile view mounted underneath z-[68] editor so Back/Save returns here.
        openProfileSettings();
      }}
      onToggleFollow={isSelf ? undefined : () => void handleToggleFollowUser(effectiveProfile.id)}
      requestCooldownMessage={getKomaRequestBlockStatus(komaCooldowns, effectiveProfile.id).message}
      onChangePhotoIndex={(nextIdx) =>
        setPhotoIndices((prev) => ({ ...prev, [effectiveProfile.id]: nextIdx }))
      }
      onToggleVoicePlay={toggleProfileVoicePlay}
      onRequestLike={(prof) => requestLikeWithConfirm(prof)}
      onRequestBlock={(prof) =>
        setPendingConfirm({
          title: `${prof.name}さんをブロック・通報しますか？`,
          message: '一覧やトークから非表示になり、運営に報告されます。',
          confirmLabel: 'ブロック・通報する',
          danger: true,
          onConfirm: async () => {
            try {
              if (!props.userId || !props.onSafetyReport || !props.onBlockProfile) throw new Error('ログインし直してからもう一度試してください');
              await props.onSafetyReport(prof.id, prof.name);
              await props.onBlockProfile(prof.id, prof.name);
              setFollowingIds((prev) => prev.filter((id) => id !== prof.id));
              setPendingConfirm(null);
              handleCloseProfile();
            } catch (error) {
              props.onToast?.(error instanceof Error ? error.message : '通報・ブロックできませんでした。もう一度試してください');
            }
          },
        })
      }
      onOpenChat={(prof) => {
        if (props.isGuest) {
          // Keep the origin profile mounted beneath AuthGateSheet (z-[80]).
          props.onRequireAuthGate?.('1:1トークを送るには在学生認証が必要です。', '1:1トーク');
          return;
        }
        const savedProfile = sheetProfile ?? prof;
        const savedMeta = sheetProfileMeta ?? undefined;
        pushOverlayReturnAction(() => {
          openProfileSheet(savedProfile, savedMeta);
        }, 'koma-dm');
        if (incomingReq && !hasExistingThread) {
          handleCloseProfile();
          returnFromDirectChatRef.current = true;
          handleAcceptIncomingRequest(incomingReq);
          return;
        }
        const avatarPhoto = getKomaAccountAvatarPhoto(prof);
        const kthId = props.onStartChat(prof.id, {
          name: prof.name,
          sub: formatProfileMetaLine(prof),
          doodleIdx: prof.doodleIdx,
          avatarUrl: avatarPhoto?.customUrl ?? null,
          initialMessage: '',
        });
        handleCloseProfile();
        returnFromDirectChatRef.current = true;
        setActiveKthId(kthId);
      }}
      onOpenMsgLike={(prof) => {
        // Stack the Talk Request sheet (z-[70]) above the profile (z-[65]) without destroying origin.
        setMsgLikeTarget(prof);
        setMsgLikeDraft(prof.likeMessage ?? '');
      }}
      onRequireVerifyToast={(msg) => {
        // Stay on the exact profile where the user tapped the action.
        props.onToast?.(msg);
      }}
      onClose={handleCloseProfile}
    />
  ) : null;
}
