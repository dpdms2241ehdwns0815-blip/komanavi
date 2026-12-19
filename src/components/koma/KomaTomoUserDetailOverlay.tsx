'use client';

import dynamic from 'next/dynamic';
import type { OverlayValues } from '@/components/koma/KomaTomoProfileOverlay';
import { getKomaRequestBlockStatus } from '@/lib/komaRequestCooldown';

const KomaProfileDetailModal = dynamic(
  () => import('@/components/koma/KomaProfileDetailModal').then((m) => m.KomaProfileDetailModal),
  { ssr: false }
);

export function KomaTomoUserDetailOverlay({ values }: { values: OverlayValues }) {
  const {
    followingIds,
    formatProfileMetaLine,
    getCommonCourseMatches,
    getSharedOfficialCards,
    handleToggleFollowUser,
    isMessagingApproved,
    komaCooldowns,
    menuOrigin,
    menuOriginTabRef,
    photoIndices,
    playingVoiceProfId,
    props,
    requestLikeWithConfirm,
    setActiveKthId,
    setFollowingIds,
    setInboxOpen,
    setInboxTab,
    setMsgLikeDraft,
    setMsgLikeTarget,
    setPendingConfirm,
    setPhotoIndices,
    setSheetProfileId,
    sheetProfile,
    toggleProfileVoicePlay,
  } = values;

  return sheetProfile ? (
    <KomaProfileDetailModal
      profile={sheetProfile}
      myKonomiCards={props.myKonomiCards}
      photoIndex={photoIndices[sheetProfile.id] ?? 0}
      isMessagingApproved={isMessagingApproved}
      playingVoiceProfId={playingVoiceProfId}
      commonCourses={getCommonCourseMatches(sheetProfile)}
      sharedOfficialCards={getSharedOfficialCards(sheetProfile)}
      metaLine={formatProfileMetaLine(sheetProfile)}
      hasBlockCallback={Boolean(props.onBlockProfile)}
      isFollowing={followingIds.includes(sheetProfile.id)}
      isGuest={Boolean(props.isGuest)}
      onToggleFollow={() => void handleToggleFollowUser(sheetProfile.id)}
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
              setSheetProfileId(null);
            } catch (error) {
              props.onToast?.(error instanceof Error ? error.message : '通報・ブロックできませんでした。もう一度試してください');
            }
          },
        })
      }
      onOpenChat={(prof) => {
        const kthId = props.onStartChat(prof.id);
        menuOrigin.current?.();
        menuOrigin.current = undefined;
        menuOriginTabRef.current = null;
        setSheetProfileId(null);
        setInboxTab('threads');
        setInboxOpen(true);
        setActiveKthId(kthId);
      }}
      onOpenMsgLike={(prof) => {
        setSheetProfileId(null);
        setMsgLikeTarget(prof);
        setMsgLikeDraft(prof.likeMessage ?? '');
      }}
      onRequireVerifyToast={(msg) => {
        props.onToast?.(msg);
        menuOrigin.current?.();
        menuOrigin.current = undefined;
        menuOriginTabRef.current = null;
        setSheetProfileId(null);
        setActiveKthId(null);
        setInboxOpen(true);
      }}
      onClose={() => setSheetProfileId(null)}
    />
  ) : null;
}
