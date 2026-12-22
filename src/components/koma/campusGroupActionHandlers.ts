'use client';

import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { createCampusGroupActivityHandlers } from './campusGroupActivityHandlers';
import { createCampusGroupMembershipHandlers } from './campusGroupMembershipHandlers';
import { useImageUploadPreview } from '@/hooks/useImageUploadPreview';
import {
  applyMannerFeedback,
  isGroupAutoArchived,
  saveClubExtrasMap,
  type CampusGroupRoom,
  type CampusOpenChatMessage,
  type ClubExtrasData,
  mergeClubExtras,
  type MannerFeedbackId,
} from '@/lib/campusGroups';
import {
  campusGroupError,
  fetchCampusGroupMessages,
  fetchCampusGroups,
  sendCampusGroupSystemEvent,
  updateCampusGroup,
  uploadGroupCoverImage,
} from '@/lib/campusGroupService';
import { generateClientMessageUuid } from '@/lib/chatEngine';
import { createSystemChatEvent } from '@/lib/chatMessageEnvelope';
import { hapticLight } from '@/lib/haptics';
import { resolvePublicAppOrigin } from '@/lib/appUrl';

type MembershipContext = Parameters<typeof createCampusGroupMembershipHandlers>[0];
type ActivityContext = Parameters<typeof createCampusGroupActivityHandlers>[0];
type RemoteMessages = { groupId: string; messages: CampusOpenChatMessage[] } | null;
type CampusGroupActionHandlerOptions =
  Omit<MembershipContext, 'performRemoteAction'> &
  Omit<ActivityContext, 'remoteMessages' | 'setRemoteMessages'> & {
    remoteMessages: RemoteMessages;
    setRemoteMessages: Dispatch<SetStateAction<RemoteMessages>>;
    savingRef: MutableRefObject<boolean>;
    setSaving: Dispatch<SetStateAction<boolean>>;
    setActionError: Dispatch<SetStateAction<string | null>>;
    setGroupError: Dispatch<SetStateAction<string | null>>;
    setChatError: Dispatch<SetStateAction<string | null>>;
    setFormError: Dispatch<SetStateAction<string | null>>;
    setRoomCoverError: Dispatch<SetStateAction<string | null>>;
    setCoverUploading: Dispatch<SetStateAction<boolean>>;
    setRoomCoverUploading: Dispatch<SetStateAction<boolean>>;
    setNewCoverImageUrl: Dispatch<SetStateAction<string | null>>;
    setShowCoverSettings: Dispatch<SetStateAction<boolean>>;
    setShowMannerPicker: Dispatch<SetStateAction<boolean>>;
    openImagePreview: ReturnType<typeof useImageUploadPreview>['openImagePreview'];
    myDisplayTag: string;
    practice: boolean;
  };

export function createCampusGroupActionHandlers({
  myName,
  myFaculty,
  myYear,
  myDoodleIdx,
  myAvatarUrl,
  myDisplayTag,
  remoteUserId,
  readRemoteUserId,
  uni,
  groups,
  localGroups,
  remoteGroups,
  remoteMessages,
  setRemoteMessages,
  setRemoteOptimisticMsgs,
  setRemoteGroups,
  setClubExtrasMap,
  setRefreshKey,
  setSaving,
  savingRef,
  setActionError,
  setGroupError,
  setChatError,
  setFormError,
  setRoomCoverError,
  setCoverUploading,
  setRoomCoverUploading,
  setNewCoverImageUrl,
  setShowCoverSettings,
  setShowMannerPicker,
  setPendingConfirm,
  setManagerRoomId,
  setActiveRoomId,
  setDetailRoomId,
  updateClubExtras,
  persistLocalOnly,
  isClubManager,
  isMasterUser = false,
  isRemoteGroupUuid,
  openRoomChat,
  onToast,
  practice,
  openImagePreview,
}: CampusGroupActionHandlerOptions) {
  const performRemoteAction = async (
    action: Parameters<typeof updateCampusGroup>[0],
    groupId: string,
    input: Parameters<typeof updateCampusGroup>[2],
    onSuccess: () => void,
    initialExtras?: ClubExtrasData
  ) => {
    if (!remoteUserId || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setActionError(null);
    try {
      await updateCampusGroup(action, groupId, input);
      if (action === 'create' && initialExtras && Object.keys(initialExtras).length > 0) {
        const {
          joinedOverride: _joinedOverride,
          deletedOverride: _deletedOverride,
          myClubProfile: _myClubProfile,
          ...shareableInitialExtras
        } = initialExtras;
        void _joinedOverride;
        void _deletedOverride;
        void _myClubProfile;
        if (Object.keys(shareableInitialExtras).length > 0) {
          try {
            await updateCampusGroup('update_extras', groupId, shareableInitialExtras as Record<string, unknown>);
          } catch {
            // Non-fatal fallback: client also mirrors shared extras locally below
          }
        }
      }
      try {
        const [room] = await fetchCampusGroups(uni, remoteUserId, undefined, groupId);
        if (room) {
          const hydratedRoom = initialExtras ? mergeClubExtras(room, initialExtras) : room;
          setRemoteGroups((previous) => {
            const exists = previous.some((item) => item.id === groupId);
            if (action === 'create' || !exists) {
              return [hydratedRoom, ...previous.filter((item) => item.id !== groupId)];
            }
            return previous.map((item) => (item.id === groupId ? hydratedRoom : item));
          });
        }
        if (action === 'send' || action === 'check_in' || action === 'join') {
          const controller = new AbortController();
          const freshMessages = await fetchCampusGroupMessages(groupId, remoteUserId, controller.signal);
          setRemoteMessages({ groupId, messages: freshMessages });
          setChatError(null);
        }
      } catch (error) {
        setGroupError(campusGroupError(error));
      }
      onSuccess();
      setRefreshKey((key) => key + 1);
    } catch (error) {
      const message = campusGroupError(error);
      if (action === 'create') setFormError(message);
      else {
        if (action === 'update_cover') setRoomCoverError(message);
        setActionError(message);
        onToast?.(message);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const applyCreateCoverFile = async (file: File) => {
    setFormError(null);
    setCoverUploading(true);
    let optimisticBlobUrl: string | null = null;
    let previousUrl: string | null = null;
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        optimisticBlobUrl = URL.createObjectURL(file);
        setNewCoverImageUrl((prev) => {
          previousUrl = prev;
          return optimisticBlobUrl;
        });
      } catch {
        optimisticBlobUrl = null;
      }
    }
    try {
      const result = await uploadGroupCoverImage(file, remoteUserId, Boolean(remoteUserId));
      if (!result.ok) {
        if (optimisticBlobUrl) {
          setNewCoverImageUrl((curr) => (curr === optimisticBlobUrl ? previousUrl : curr));
        }
        setFormError(result.error);
        onToast?.(result.error);
        return;
      }
      setNewCoverImageUrl(result.url);
    } finally {
      if (optimisticBlobUrl) {
        const toRevoke = optimisticBlobUrl;
        setTimeout(() => {
          try {
            URL.revokeObjectURL(toRevoke);
          } catch {
            // Ignore revoke failures
          }
        }, 2_000);
      }
      setCoverUploading(false);
    }
  };

  const handleSelectCreateCover = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void openImagePreview(
      file,
      (edited) => applyCreateCoverFile(edited[0]),
      {
        title: 'グループ代表画像の調整',
        defaultAspect: '1:1',
        allowAspectPresets: ['1:1', '4:3', '16:9', 'original'],
        defaultMaxSide: 1280,
      }
    );
  };

  const clearLocalCoverOverride = (groupId: string) => {
    setClubExtrasMap((prev) => {
      const entry = prev[groupId];
      if (!entry || entry.coverImageUrlOverride === undefined) return prev;
      const nextEntry = { ...entry };
      delete nextEntry.coverImageUrlOverride;
      const nextMap = { ...prev, [groupId]: nextEntry };
      if (!practice) saveClubExtrasMap(uni, nextMap);
      return nextMap;
    });
  };

  const commitRoomCoverFile = async (room: CampusGroupRoom, file: File | null) => {
    if (!isClubManager(room) || isGroupAutoArchived(room)) {
      const msg = '代表画像の変更はマネージャーのみ行えます';
      setRoomCoverError(msg);
      onToast?.(msg);
      return;
    }
    if (!file) {
      const msg = 'グループの代表画像は必須です。別の写真を選択してください。';
      setRoomCoverError(msg);
      setActionError(msg);
      onToast?.(msg);
      return;
    }
    setRoomCoverError(null);
    setRoomCoverUploading(true);
    const isRemote = Boolean(remoteUserId && isRemoteGroupUuid(room.id));
    const previousCoverUrl = room.coverImageUrl ?? null;
    let optimisticBlobUrl: string | null = null;
    if (file && isRemote && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        optimisticBlobUrl = URL.createObjectURL(file);
        clearLocalCoverOverride(room.id);
        setRemoteGroups((previous) =>
          previous.map((item) =>
            item.id === room.id ? { ...item, coverImageUrl: optimisticBlobUrl } : item
          )
        );
      } catch {
        optimisticBlobUrl = null;
      }
    }
    try {
      let nextCoverUrl = '';
      if (file) {
        const uploaded = await uploadGroupCoverImage(file, remoteUserId, Boolean(remoteUserId));
        if (!uploaded.ok) {
          if (optimisticBlobUrl) {
            setRemoteGroups((previous) =>
              previous.map((item) =>
                item.id === room.id && item.coverImageUrl === optimisticBlobUrl
                  ? { ...item, coverImageUrl: previousCoverUrl }
                  : item
              )
            );
          }
          setRoomCoverError(uploaded.error);
          setActionError(uploaded.error);
          onToast?.(uploaded.error);
          return;
        }
        nextCoverUrl = uploaded.url;
      }

      if (isRemote) {
        clearLocalCoverOverride(room.id);
        setRemoteGroups((previous) =>
          previous.map((item) =>
            item.id === room.id ? { ...item, coverImageUrl: nextCoverUrl || null } : item
          )
        );
        if (!nextCoverUrl) {
          // Ensure any legacy creation-time coverImageUrlOverride stored in remote extras is also cleared.
          try {
            await updateCampusGroup('update_extras', room.id, { coverImageUrlOverride: '' });
          } catch {
            // Non-fatal; update_cover below still clears cover_image_url
          }
        }
        let remoteSucceeded = false;
        await performRemoteAction(
          'update_cover',
          room.id,
          { cover_image_url: nextCoverUrl },
          () => {
            remoteSucceeded = true;
            setShowCoverSettings(false);
            onToast?.(nextCoverUrl ? '代表画像を更新しました' : '代表画像を削除しました');
          }
        );
        if (!remoteSucceeded) {
          setRemoteGroups((previous) =>
            previous.map((item) =>
              item.id === room.id ? { ...item, coverImageUrl: previousCoverUrl } : item
            )
          );
        }
        return;
      }

      clearLocalCoverOverride(room.id);
      const next = groups.map((g) =>
        g.id === room.id ? { ...g, coverImageUrl: nextCoverUrl || null } : g
      );
      persistLocalOnly(next);
      setShowCoverSettings(false);
      onToast?.(nextCoverUrl ? '代表画像を更新しました' : '代表画像を削除しました');
    } finally {
      if (optimisticBlobUrl) {
        const toRevoke = optimisticBlobUrl;
        setTimeout(() => {
          try {
            URL.revokeObjectURL(toRevoke);
          } catch {
            // Ignore revoke failures
          }
        }, 2_000);
      }
      setRoomCoverUploading(false);
    }
  };

  const handleUpdateRoomCover = (room: CampusGroupRoom, file: File | null) => {
    if (!file) {
      void commitRoomCoverFile(room, null);
      return;
    }
    void openImagePreview(
      file,
      (edited) => commitRoomCoverFile(room, edited[0]),
      {
        title: 'グループ代表画像の調整',
        defaultAspect: '1:1',
        allowAspectPresets: ['1:1', '4:3', '16:9', 'original'],
        defaultMaxSide: 1280,
      }
    );
  };

  const handleRateManner = (roomId: string, feedbackId: MannerFeedbackId) => {
    void hapticLight();
    if (remoteUserId && isRemoteGroupUuid(roomId)) {
      void performRemoteAction('rate', roomId, { feedback_code: feedbackId }, () => {
        setShowMannerPicker(false);
      });
      return;
    }
    const next = groups.map((g) =>
      g.id === roomId
        ? {
            ...g,
            ratedByMe: true,
            hostTrustTemp: applyMannerFeedback(g.hostTrustTemp, feedbackId),
          }
        : g
    );
    persistLocalOnly(next);
    setShowMannerPicker(false);
  };

  const {
    applyJoinClubUpdates,
    handleDirectJoin,
    handleJoinAndOpen,
    handleToggleClubInterest,
  } = createCampusGroupMembershipHandlers({
    myName,
    myFaculty,
    myYear,
    myDoodleIdx,
    myAvatarUrl,
    remoteUserId,
    groups,
    setRemoteOptimisticMsgs,
    setRemoteGroups,
    setRefreshKey,
    setActiveRoomId,
    setDetailRoomId,
    updateClubExtras,
    persistLocalOnly,
    isClubManager,
    isMasterUser,
    isRemoteGroupUuid,
    performRemoteAction,
    openRoomChat,
    onToast,
  });
  const {
    handleCreateScheduleOrLightning, handleToggleJoinSchedule, handleToggleEndSchedule,
    handleCreatePoll, handleVotePoll, handleSaveManagerSettings, handleChangeMemberRole,
    handleTransferManager,
    handleRemoveMember, handleApproveJoinRequest, handleRejectJoinRequest,
    handleArchiveClub, handleDeleteClub,
  } = createCampusGroupActivityHandlers({
    myName, myFaculty, myYear, remoteUserId, readRemoteUserId, uni,
    localGroups, remoteGroups, remoteMessages, setRemoteMessages, setRemoteGroups,
    setClubExtrasMap, setRefreshKey, setPendingConfirm, setManagerRoomId,
    setActiveRoomId, setDetailRoomId, updateClubExtras, persistLocalOnly,
    isClubManager, isRemoteGroupUuid, onToast,
  });

  const shareGroupInviteLink = async (room: CampusGroupRoom) => {
    const shareUrl = `${resolvePublicAppOrigin()}/?group=${encodeURIComponent(room.id)}`;
    const shareTitle = `「${room.title}」の招待リンク`;
    const shareText = `「${room.title}」に参加しませんか？`;
    if (Capacitor.isNativePlatform()) {
      try {
        await Share.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
          dialogTitle: '共有先を選択',
        });
        return;
      } catch {
        // Fall through to the Web Share API or clipboard if native sharing fails.
      }
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: shareTitle, text: shareText, url: shareUrl });
        return;
      } catch (error) {
        // Canceling the native share sheet is an expected user action.
        if (error instanceof Error && error.name === 'AbortError') return;
      }
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        return;
      }
    } catch {
      // Fallback below
    }
    onToast?.(`招待URL: ${shareUrl}`);
  };

  const requestShareGroupInvite = (room: CampusGroupRoom) => void shareGroupInviteLink(room);

  const handleLeaveRoom = async (roomId: string) => {
    const targetRoom = groups.find((g) => g.id === roomId);
    const nick = myName.trim() || targetRoom?.myClubProfile?.nickname || 'あなた';
    const isRemote = Boolean(remoteUserId && isRemoteGroupUuid(roomId));
    const leaveEv = createSystemChatEvent({
      id: isRemote ? generateClientMessageUuid() : `sys_leave_${Date.now()}`,
      kind: 'leave',
      actorName: nick,
    });
    updateClubExtras(roomId, (prev, base) => ({
      ...prev,
      joinedOverride: false,
      members: (prev.members ?? base.members ?? []).filter((m) => m.name !== nick),
      extraMessages: isRemote
        ? prev.extraMessages
        : [
            ...(prev.extraMessages ?? []),
            {
              id: leaveEv.id,
              senderName: 'システム',
              senderMeta: 'グループチャット',
              text: leaveEv.text,
              time: leaveEv.time,
              createdAtIso: leaveEv.createdAtIso,
              msgType: 'system',
              sysKind: 'leave',
              actorName: nick,
            },
          ],
    }));
    if (isRemote) {
      // Send the system notice BEFORE leaving while membership check still permits `send`
      await sendCampusGroupSystemEvent({
        groupId: roomId,
        messageId: leaveEv.id,
        kind: 'leave',
        actorName: nick,
        text: leaveEv.text,
      }).catch(() => false);
      void performRemoteAction('leave', roomId, undefined, () => {
        setClubExtrasMap((prev) => {
          const entry = prev[roomId];
          if (!entry || entry.joinedOverride === undefined) return prev;
          const nextEntry = { ...entry };
          delete nextEntry.joinedOverride;
          const nextMap = { ...prev, [roomId]: nextEntry };
          if (!practice) saveClubExtrasMap(uni, nextMap);
          return nextMap;
        });
        setActiveRoomId(null);
        setDetailRoomId(null);
      });
      return;
    }
    const next = groups.map((g) =>
      g.id === roomId
        ? {
            ...g,
            joined: false,
            memberNames: g.memberNames.filter((m) => m !== myDisplayTag && !m.startsWith(`${nick}（`)),
          }
        : g
    );
    persistLocalOnly(next);
    setActiveRoomId(null);
    setDetailRoomId(null);
  };
  return {
    performRemoteAction,
    handleSelectCreateCover,
    handleUpdateRoomCover,
    handleRateManner,
    applyJoinClubUpdates,
    handleDirectJoin,
    handleJoinAndOpen,
    handleToggleClubInterest,
    handleCreateScheduleOrLightning,
    handleToggleJoinSchedule,
    handleToggleEndSchedule,
    handleCreatePoll,
    handleVotePoll,
    handleSaveManagerSettings,
    handleChangeMemberRole,
    handleTransferManager,
    handleRemoveMember,
    handleApproveJoinRequest,
    handleRejectJoinRequest,
    handleArchiveClub,
    handleDeleteClub,
    shareGroupInviteLink,
    requestShareGroupInvite,
    handleLeaveRoom,
  };
}
