import type { Dispatch, SetStateAction } from 'react';
import type {
  CampusGroupRoom,
  CampusOpenChatMessage,
  ClubExtrasData,
  ClubMemberRole,
} from '@/lib/campusGroups';
import { campusGroupError, sendCampusGroupSystemEvent, updateCampusGroup } from '@/lib/campusGroupService';
import { generateClientMessageUuid, hasRecentSystemNotice } from '@/lib/chatEngine';
import { createSystemChatEvent } from '@/lib/chatMessageEnvelope';
import { hapticLight } from '@/lib/haptics';

interface CampusGroupMembershipContext {
  myName: string;
  myFaculty: string;
  myYear: string;
  myDoodleIdx: number;
  myAvatarUrl: string | null;
  remoteUserId?: string | null;
  groups: CampusGroupRoom[];
  setRemoteOptimisticMsgs: Dispatch<SetStateAction<Record<string, CampusOpenChatMessage[]>>>;
  setRemoteGroups: Dispatch<SetStateAction<CampusGroupRoom[]>>;
  setRefreshKey: Dispatch<SetStateAction<number>>;
  setActiveRoomId: Dispatch<SetStateAction<string | null>>;
  setDetailRoomId: Dispatch<SetStateAction<string | null>>;
  updateClubExtras: (
    groupId: string,
    updater: (prev: ClubExtrasData, room: CampusGroupRoom) => ClubExtrasData
  ) => void;
  persistLocalOnly: (rooms: CampusGroupRoom[]) => void;
  isClubManager: (room: CampusGroupRoom | null) => boolean;
  isMasterUser?: boolean;
  isRemoteGroupUuid: (groupId: string) => boolean;
  performRemoteAction: (
    action: Parameters<typeof updateCampusGroup>[0],
    groupId: string,
    input: Parameters<typeof updateCampusGroup>[2],
    onSuccess: () => void,
    initialExtras?: ClubExtrasData
  ) => Promise<void>;
  openRoomChat: (room: CampusGroupRoom) => void;
  onToast?: (message: string) => void;
}

export function createCampusGroupMembershipHandlers({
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
  isMasterUser = false,
  isRemoteGroupUuid,
  performRemoteAction,
  openRoomChat,
  onToast,
}: CampusGroupMembershipContext) {
  const applyJoinClubUpdates = (room: CampusGroupRoom) => {
    const nick = myName.trim() || 'あなた';
    const memberTag = `${nick}（${myFaculty ? myFaculty.slice(0, 3) : '在学生'}${myYear ? myYear.slice(0, 1) : ''}）`;
    const attrSummary = [myFaculty || '在学生', myYear].filter(Boolean).join(' · ');
    const isRemote = Boolean(remoteUserId && isRemoteGroupUuid(room.id));
    const sysEvent = createSystemChatEvent({
      id: isRemote ? generateClientMessageUuid() : `sys_${Date.now()}`,
      kind: 'join',
      actorName: nick,
    });

    if (isRemote) {
      setRemoteOptimisticMsgs((prev) => {
        const list = prev[room.id] ?? [];
        if (hasRecentSystemNotice(list.map((m) => ({ ...m, from: 'system' as const })), sysEvent.text)) {
          return prev;
        }
        return {
          ...prev,
          [room.id]: [
            ...list,
            {
              id: sysEvent.id,
              senderName: 'システム',
              senderMeta: 'グループチャット',
              text: sysEvent.text,
              time: sysEvent.time,
              createdAtIso: sysEvent.createdAtIso,
              msgType: 'system',
              sysKind: 'join',
              actorName: nick,
              deliveryStatus: 'sending',
            },
          ],
        };
      });
      void sendCampusGroupSystemEvent({
        groupId: room.id,
        messageId: sysEvent.id,
        kind: 'join',
        actorName: nick,
        text: sysEvent.text,
      }).then((ok) => {
        setRemoteOptimisticMsgs((prev) => {
          const list = prev[room.id];
          if (!list) return prev;
          return {
            ...prev,
            [room.id]: list.map((m) =>
              m.id === sysEvent.id ? { ...m, deliveryStatus: ok ? ('sent' as const) : ('sent' as const) } : m
            ),
          };
        });
      });
    }

    updateClubExtras(room.id, (prev, base) => {
      const existingMembers = prev.members ?? base.members ?? [];
      const alreadyMem = existingMembers.some(
        (m) => (isRemote && remoteUserId && m.id === remoteUserId) || m.name === nick
      );
      const nextMembers = alreadyMem
        ? existingMembers.map((m) =>
            (isRemote && remoteUserId && m.id === remoteUserId) || m.name === nick
              ? { ...m, doodleIdx: myDoodleIdx, avatarUrl: myAvatarUrl ?? m.avatarUrl ?? null }
              : m
          )
        : [
            ...existingMembers,
            {
              id: isRemote && remoteUserId ? remoteUserId : `mem_me_${Date.now()}`,
              name: nick,
              doodleIdx: myDoodleIdx,
              avatarUrl: myAvatarUrl ?? null,
              campusMeta: attrSummary || '在学生',
              preferredTime: 'いつでも',
              role: (room.isHost ? 'manager' : 'member') as ClubMemberRole,
              verifiedLabel: '在学メール認証済',
              attributeSummary: attrSummary,
              joinedAt: new Date().toISOString().slice(0, 10),
            },
          ];

      const existingExtra = prev.extraMessages ?? [];
      const allMsgs = [...base.messages, ...existingExtra].map((m) => ({
        ...m,
        from: (m.msgType === 'system' ? 'system' : m.isMe ? 'me' : 'them') as 'me' | 'them' | 'system',
      }));
      const alreadyJoinedNotice = hasRecentSystemNotice(allMsgs, sysEvent.text);
      const welcomeMsgs: CampusOpenChatMessage[] =
        isRemote || alreadyMem || alreadyJoinedNotice
          ? existingExtra
          : [
              ...existingExtra,
              {
                id: sysEvent.id,
                senderName: 'システム',
                senderMeta: 'グループチャット',
                text: sysEvent.text,
                time: sysEvent.time,
                createdAtIso: sysEvent.createdAtIso,
                msgType: 'system',
                sysKind: 'join',
                actorName: nick,
              },
            ];

      const nextJoinedEntry: ClubExtrasData = {
        ...prev,
        members: nextMembers,
        extraMessages: welcomeMsgs,
        removedMemberNames: (prev.removedMemberNames ?? []).filter((n) => n !== memberTag && n !== nick),
        myClubProfile: {
          nickname: nick,
          intro: '',
          preferredTime: 'いつでも',
        },
      };
      if (isRemote) {
        delete nextJoinedEntry.joinedOverride;
      } else {
        nextJoinedEntry.joinedOverride = true;
      }
      return nextJoinedEntry;
    });

    if (!isRemote) {
      const existsInGroups = groups.some((g) => g.id === room.id);
      const source = existsInGroups ? groups : [room, ...groups];
      const next = source.map((g) =>
        g.id === room.id
          ? {
              ...g,
              joined: true,
              archived: false,
              memberNames: g.memberNames.includes(memberTag)
                ? g.memberNames
                : [...g.memberNames, memberTag],
            }
          : g
      );
      persistLocalOnly(next);
    }
  };

  const handleDirectJoin = (room: CampusGroupRoom) => {
    if (room.joined) {
      openRoomChat(room);
      return;
    }
    if (!isMasterUser && room.recruitmentClosed) {
      onToast?.('現在新規メンバーの募集を停止しています');
      return;
    }
    const unlimited = Boolean(room.isUnlimited || room.maxMembers === 0);
    if (!isMasterUser && !unlimited && room.memberNames.length >= room.maxMembers) {
      onToast?.('このグループは定員に達しています');
      return;
    }

    const nick = myName.trim() || 'あなた';
    if (!isMasterUser && room.joinApprovalRequired && !isClubManager(room)) {
      const alreadyPending = (room.pendingRequests ?? []).some(
        (req) => (remoteUserId && req.userId === remoteUserId) || req.name === nick
      );
      if (alreadyPending) {
        onToast?.('すでに参加申請を送信済みです（承認待ち）');
        return;
      }
      const attrSummary = [myFaculty || '在学生', myYear].filter(Boolean).join(' · ');
      const newReq = {
        id: `req_${Date.now()}`,
        ...(remoteUserId ? { userId: remoteUserId } : {}),
        name: nick,
        doodleIdx: myDoodleIdx,
        avatarUrl: myAvatarUrl ?? null,
        campusMeta: attrSummary || '在学生',
        intro: 'よろしくお願いします！',
        preferredTime: 'いつでも',
        attributeSummary: attrSummary,
        requestedAt: 'たった今',
      };
      if (remoteUserId && isRemoteGroupUuid(room.id)) {
        void (async () => {
          try {
            await updateCampusGroup('request_join', room.id, newReq);
          } catch (err) {
            const raw = String((err as { message?: string } | null)?.message ?? err ?? '');
            if (raw.includes('GROUP_INVALID_ACTION')) {
              await updateCampusGroup('update_extras', room.id, {
                pendingRequests: [...(room.pendingRequests ?? []), newReq],
              });
            } else {
              onToast?.(campusGroupError(err));
              return;
            }
          }
          setRemoteGroups((prev) =>
            prev.map((r) =>
              r.id === room.id
                ? { ...r, pendingRequests: [newReq, ...(r.pendingRequests ?? []).filter((x) => x.userId !== newReq.userId && x.name !== newReq.name)] }
                : r
            )
          );
          setRefreshKey((k) => k + 1);
          onToast?.('参加申請を送信しました（承認後にチャットへ入れます）');
        })();
        return;
      }
      updateClubExtras(room.id, (prev, base) => ({
        ...prev,
        pendingRequests: [...(prev.pendingRequests ?? base.pendingRequests ?? []), newReq],
      }));
      onToast?.('参加申請を送信しました（承認後にチャットへ入れます）');
      return;
    }

    if (remoteUserId && isRemoteGroupUuid(room.id)) {
      void performRemoteAction('join', room.id, undefined, () => {
        applyJoinClubUpdates(room);
        setDetailRoomId(null);
        setActiveRoomId(room.id);
      });
      return;
    }

    applyJoinClubUpdates(room);
    setDetailRoomId(null);
    setActiveRoomId(room.id);
  };

  const handleJoinAndOpen = (room: CampusGroupRoom) => {
    setDetailRoomId(room.id);
  };

  const handleToggleClubInterest = (room: CampusGroupRoom) => {
    void hapticLight();
    updateClubExtras(room.id, (prev, base) => {
      const curInterested = prev.interestedByMe ?? base.interestedByMe ?? false;
      const curCount = prev.interestCount ?? base.interestCount ?? 0;
      return {
        ...prev,
        interestedByMe: !curInterested,
        interestCount: Math.max(0, curCount + (curInterested ? -1 : 1)),
      };
    });
  };


  return { applyJoinClubUpdates, handleDirectJoin, handleJoinAndOpen, handleToggleClubInterest };
}