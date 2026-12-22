'use client';

import dynamic from 'next/dynamic';
import type { OverlayValues } from '@/components/koma/KomaTomoProfileOverlay';
import { getKomaAccountAvatarPhoto } from '@/components/koma/komaShared';
import { getKomaRequestBlockStatus } from '@/lib/komaRequestCooldown';

const KomaProfileDetailModal = dynamic(
  () => import('@/components/koma/KomaProfileDetailModal').then((m) => m.KomaProfileDetailModal),
  { ssr: false }
);

export function KomaTomoUserDetailOverlay({ values }: { values: OverlayValues }) {
  const {
    closeProfileSheet,
    followingIds,
    formatProfileMetaLine,
    getCommonCourseMatches,
    getSharedOfficialCards,
    handleToggleFollowUser,
    isMessagingApproved,
    komaCooldowns,
    menuOrigin,
    menuOriginTabRef,
    openProfileSettings,
    photoIndices,
    playingVoiceProfId,
    props,
    requestLikeWithConfirm,
    returnFromDirectChatRef,
    setActiveKthId,
    setFollowingIds,
    setInboxOpen,
    setInboxTab,
    setMsgLikeDraft,
    setMsgLikeTarget,
    setPendingConfirm,
    setPhotoIndices,
    sheetProfile,
    sheetProfileMeta,
    toggleProfileVoicePlay,
  } = values;

  const isSelf = Boolean(sheetProfileMeta?.isSelf);
  const allowDirectChat = Boolean(sheetProfileMeta?.directChat);

  return sheetProfile ? (
    <KomaProfileDetailModal
      profile={sheetProfile}
      myKonomiCards={props.myKonomiCards}
      photoIndex={photoIndices[sheetProfile.id] ?? 0}
      isMessagingApproved={isMessagingApproved}
      playingVoiceProfId={playingVoiceProfId}
      commonCourses={isSelf ? [] : getCommonCourseMatches(sheetProfile)}
      sharedOfficialCards={isSelf ? [] : getSharedOfficialCards(sheetProfile)}
      metaLine={formatProfileMetaLine(sheetProfile)}
      hasBlockCallback={!isSelf && Boolean(props.onBlockProfile)}
      isFollowing={followingIds.includes(sheetProfile.id)}
      isGuest={Boolean(props.isGuest)}
      isSelf={isSelf}
      allowDirectChat={allowDirectChat}
      universityName={props.uni}
      groupRole={sheetProfileMeta?.groupRole}
      groupTitle={sheetProfileMeta?.groupTitle}
      onEditMyProfile={() => {
        closeProfileSheet();
        openProfileSettings();
      }}
      onToggleFollow={isSelf ? undefined : () => void handleToggleFollowUser(sheetProfile.id)}
      requestCooldownMessage={getKomaRequestBlockStatus(komaCooldowns, sheetProfile.id).message}
      onChangePhotoIndex={(nextIdx) =>
        setPhotoIndices((prev) => ({ ...prev, [sheetProfile.id]: nextIdx }))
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
              closeProfileSheet();
            } catch (error) {
              props.onToast?.(error instanceof Error ? error.message : '通報・ブロックできませんでした。もう一度試してください');
            }
          },
        })
      }
      onOpenChat={(prof) => {
        if (props.isGuest) {
          closeProfileSheet();
          props.onRequireAuthGate?.('1:1トークを送るには在学生認証が必要です。', '1:1トーク');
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
        menuOrigin.current?.();
        menuOrigin.current = undefined;
        menuOriginTabRef.current = null;
        closeProfileSheet();
        if (allowDirectChat) {
          returnFromDirectChatRef.current = true;
        } else {
          returnFromDirectChatRef.current = false;
          setInboxTab('threads');
          setInboxOpen(true);
        }
        setActiveKthId(kthId);
      }}
      onOpenMsgLike={(prof) => {
        closeProfileSheet();
        setMsgLikeTarget(prof);
        setMsgLikeDraft(prof.likeMessage ?? '');
      }}
      onRequireVerifyToast={(msg) => {
        props.onToast?.(msg);
        menuOrigin.current?.();
        menuOrigin.current = undefined;
        menuOriginTabRef.current = null;
        closeProfileSheet();
        setActiveKthId(null);
        setInboxOpen(true);
      }}
      onClose={closeProfileSheet}
    />
  ) : null;
}
