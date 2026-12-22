import type { Dispatch, SetStateAction } from 'react';
import type { CampusGroupRoom, CircleBadgeConfig, ClubExtrasData, ClubMeetupSchedule, ClubMemberRole, ClubPoll } from '@/lib/campusGroups';
import { isGroupAutoArchived, saveClubExtrasMap } from '@/lib/campusGroups';
import type { UniversityName } from '@/types/komanavi';
import { campusGroupError, deleteCampusGroup, sendCampusGroupSystemEvent, updateCampusGroup } from '@/lib/campusGroupService';
import { removeCachedGroupRoom, saveCachedGroupRooms } from '@/lib/localChatStore';
import { createSystemChatEvent } from '@/lib/chatMessageEnvelope';
import { generateClientMessageUuid } from '@/lib/chatEngine';
import { dispatchSocialPushEvent } from '@/lib/liveLocationAndPush';
import { hapticLight } from '@/lib/haptics';

type PendingConfirm = {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
};

interface CampusGroupActivityContext {
  myName: string;
  myFaculty: string;
  myYear: string;
  remoteUserId?: string | null;
  readRemoteUserId?: string | null;
  uni: UniversityName;
  localGroups: CampusGroupRoom[];
  remoteGroups: CampusGroupRoom[];
  remoteMessages: { groupId: string } | null;
  setRemoteMessages: (value: null) => void;
  setRemoteGroups: Dispatch<SetStateAction<CampusGroupRoom[]>>;
  setClubExtrasMap: Dispatch<SetStateAction<Record<string, ClubExtrasData>>>;
  setRefreshKey: Dispatch<SetStateAction<number>>;
  setPendingConfirm: Dispatch<SetStateAction<PendingConfirm | null>>;
  setManagerRoomId: Dispatch<SetStateAction<string | null>>;
  setActiveRoomId: Dispatch<SetStateAction<string | null>>;
  setDetailRoomId: Dispatch<SetStateAction<string | null>>;
  updateClubExtras: (groupId: string, updater: (prev: ClubExtrasData, room: CampusGroupRoom) => ClubExtrasData) => void;
  persistLocalOnly: (rooms: CampusGroupRoom[]) => void;
  isClubManager: (room: CampusGroupRoom | null) => boolean;
  isRemoteGroupUuid: (groupId: string) => boolean;
  onToast?: (message: string) => void;
}

export function createCampusGroupActivityHandlers({
  myName, myFaculty, myYear, remoteUserId, readRemoteUserId, uni,
  localGroups, remoteGroups, remoteMessages, setRemoteMessages, setRemoteGroups,
  setClubExtrasMap, setRefreshKey, setPendingConfirm, setManagerRoomId,
  setActiveRoomId, setDetailRoomId, updateClubExtras, persistLocalOnly,
  isClubManager, isRemoteGroupUuid, onToast,
}: CampusGroupActivityContext) {
  const handleCreateScheduleOrLightning = (
    room: CampusGroupRoom,
    input: {
      title: string;
      dateMonth: string;
      dateDay: string;
      dateWeekday: string;
      timeLabel: string;
      location: string;
      maxParticipants: number;
      kind: 'schedule' | 'lightning';
    },
    announceInChat = true
  ) => {
    const creator = myName.trim() || room.myClubProfile?.nickname || 'あなた';
    const schId = `sch_${Date.now()}`;
    const newSch: ClubMeetupSchedule = {
      id: schId,
      title: input.title,
      dateMonth: input.dateMonth,
      dateDay: input.dateDay,
      dateWeekday: input.dateWeekday,
      timeLabel: input.timeLabel,
      location: input.location,
      maxParticipants: Math.max(3, input.maxParticipants),
      participants: [creator],
      creatorName: creator,
      kind: input.kind,
      status: 'open',
      createdAt: new Date().toISOString(),
    };
    const nowIso = new Date().toISOString();
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      schedules: [newSch, ...(prev.schedules ?? base.schedules ?? [])],
      extraMessages: announceInChat
        ? [
            ...(prev.extraMessages ?? []),
            {
              id: `msg_sch_${Date.now()}`,
              senderName: creator,
              senderMeta: `${myFaculty || '在学生'} ${myYear || ''}`.trim(),
              text:
                input.kind === 'lightning'
                  ? `突発集合「${input.title}」を作りました（${input.location} / ${input.timeLabel}）`
                  : `予定「${input.title}」を作成しました（${input.dateMonth}${input.dateDay}日(${input.dateWeekday}) ${input.timeLabel}）`,
              time: 'たった今',
              createdAtIso: nowIso,
              msgType: input.kind === 'lightning' ? 'lightning_card' : 'schedule_card',
              refId: schId,
            },
          ]
        : prev.extraMessages,
    }));
    if (announceInChat && remoteUserId && isRemoteGroupUuid(room.id)) {
      void sendCampusGroupSystemEvent({
        groupId: room.id,
        kind: 'schedule',
        actorName: creator,
        detail: input.title,
      });
      void dispatchSocialPushEvent({
        eventType: 'group_event',
        groupId: room.id,
        previewText:
          input.kind === 'lightning'
            ? `突発集合「${input.title}」（${input.location} / ${input.timeLabel}）`
            : `新しい予定「${input.title}」（${input.dateMonth}/${input.dateDay} ${input.timeLabel}）`,
      });
    }
  };

  const handleToggleJoinSchedule = (room: CampusGroupRoom, scheduleId: string) => {
    void hapticLight();
    const myNick = (myName.trim() || room.myClubProfile?.nickname || 'あなた').trim();
    updateClubExtras(room.id, (prev, base) => {
      const list = prev.schedules ?? base.schedules ?? [];
      return {
        ...prev,
        schedules: list.map((s) => {
          if (s.id !== scheduleId || s.status === 'ended') return s;
          const joined = s.participants.includes(myNick);
          if (!joined && s.participants.length >= s.maxParticipants) return s;
          return {
            ...s,
            participants: joined
              ? s.participants.filter((p) => p !== myNick)
              : [...s.participants, myNick],
          };
        }),
      };
    });
  };

  const handleToggleEndSchedule = (room: CampusGroupRoom, scheduleId: string) => {
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      schedules: (prev.schedules ?? base.schedules ?? []).map((s) =>
        s.id === scheduleId ? { ...s, status: s.status === 'ended' ? 'open' : 'ended' } : s
      ),
    }));
  };

  const handleCreatePoll = (room: CampusGroupRoom, question: string, optionLabels: string[]) => {
    const cleanQ = question.trim();
    const opts = optionLabels.map((o) => o.trim()).filter(Boolean).slice(0, 5);
    if (!cleanQ || opts.length < 2) return;
    const creator = myName.trim() || room.myClubProfile?.nickname || 'あなた';
    const pollId = `poll_${Date.now()}`;
    const poll: ClubPoll = {
      id: pollId,
      question: cleanQ,
      creatorName: creator,
      options: opts.map((label, idx) => ({ id: `opt_${idx}_${Date.now()}`, label, voters: [] })),
      createdAt: new Date().toISOString(),
    };
    const nowIso = new Date().toISOString();
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      polls: [poll, ...(prev.polls ?? base.polls ?? [])],
      extraMessages: [
        ...(prev.extraMessages ?? []),
        {
          id: `msg_poll_${Date.now()}`,
          senderName: creator,
          senderMeta: `${myFaculty || '在学生'} ${myYear || ''}`.trim(),
          text: `投票を作成しました：「${cleanQ}」`,
          time: 'たった今',
          createdAtIso: nowIso,
          msgType: 'poll_card',
          refId: pollId,
        },
      ],
    }));
    if (remoteUserId && isRemoteGroupUuid(room.id)) {
      void sendCampusGroupSystemEvent({
        groupId: room.id,
        kind: 'poll',
        actorName: creator,
        detail: cleanQ,
      });
    }
  };

  const handleVotePoll = (room: CampusGroupRoom, pollId: string, optionId: string) => {
    void hapticLight();
    const voter = (myName.trim() || room.myClubProfile?.nickname || 'あなた').trim();
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      polls: (prev.polls ?? base.polls ?? []).map((p) => {
        if (p.id !== pollId || p.closed) return p;
        return {
          ...p,
          options: p.options.map((opt) => {
            const withoutMe = opt.voters.filter((v) => v !== voter);
            if (opt.id === optionId && !opt.voters.includes(voter)) {
              return { ...opt, voters: [...withoutMe, voter] };
            }
            return { ...opt, voters: withoutMe };
          }),
        };
      }),
    }));
  };

  const handleSaveManagerSettings = (
    room: CampusGroupRoom,
    patch: {
      title: string;
      description: string;
      campusSpot: string;
      targetConditionLabel: string;
      maxMembers: number;
      isUnlimited: boolean;
      joinApprovalRequired: boolean;
      recruitmentClosed: boolean;
      pinnedAnnouncement: string | null;
      circleBadge: CircleBadgeConfig | null;
    }
  ) => {
    const prevNotice = room.pinnedAnnouncement ?? null;
    const nowIso = new Date().toISOString();
    updateClubExtras(room.id, (prev) => ({
      ...prev,
      titleOverride: patch.title,
      descriptionOverride: patch.description,
      campusSpotOverride: patch.campusSpot,
      targetConditionLabel: patch.targetConditionLabel,
      maxMembersOverride: patch.maxMembers,
      isUnlimitedOverride: patch.isUnlimited,
      joinApprovalRequired: patch.joinApprovalRequired,
      recruitmentClosed: patch.recruitmentClosed,
      pinnedAnnouncement: patch.pinnedAnnouncement,
      circleBadge: patch.circleBadge,
      extraMessages:
        patch.pinnedAnnouncement && patch.pinnedAnnouncement !== prevNotice
          ? [
              ...(prev.extraMessages ?? []),
              {
                id: `notice_${Date.now()}`,
                senderName: 'マネージャーお知らせ',
                senderMeta: room.hostName,
                text: patch.pinnedAnnouncement,
                time: 'たった今',
                createdAtIso: nowIso,
                msgType: 'notice_card',
              },
            ]
          : prev.extraMessages,
    }));
    if (remoteUserId && isRemoteGroupUuid(room.id) && patch.pinnedAnnouncement && patch.pinnedAnnouncement !== prevNotice) {
      const actor = (myName.trim() || room.myClubProfile?.nickname || room.hostName || 'マネージャー').trim();
      void sendCampusGroupSystemEvent({
        groupId: room.id,
        kind: 'notice',
        actorName: actor,
        detail: patch.pinnedAnnouncement.slice(0, 60),
      });
    }
  };

  const handleChangeMemberRole = (room: CampusGroupRoom, memberId: string, role: ClubMemberRole) => {
    if (!isClubManager(room)) return;
    const currentMembers = room.members ?? [];
    const target = currentMembers.find((m) => m.id === memberId);
    if (!target || target.role === role) return;
    const managerCount = currentMembers.filter((m) => m.role === 'manager').length;
    if (target.role === 'manager' && role !== 'manager' && managerCount <= 1) {
      onToast?.('最後のマネージャー権限は解除できません');
      return;
    }
    const roleMsg =
      role === 'manager'
        ? `${target.name}さんがマネージャーに任命されました。`
        : role === 'sub_manager'
          ? `${target.name}さんが副マネージャーに任命されました。`
          : `${target.name}さんのマネージャー権限が解除されました。`;
    const isRemote = Boolean(remoteUserId && isRemoteGroupUuid(room.id));
    const roleSys = createSystemChatEvent({
      id: isRemote ? generateClientMessageUuid() : `sys_role_${Date.now()}`,
      kind: 'role',
      actorName: target.name,
      text: roleMsg,
    });
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      members: (prev.members ?? base.members ?? []).map((m) =>
        m.id === memberId ? { ...m, role } : m
      ),
      extraMessages: isRemote
        ? prev.extraMessages
        : [
            ...(prev.extraMessages ?? []),
            {
              id: roleSys.id,
              senderName: 'システム',
              senderMeta: '権限変更',
              text: roleSys.text,
              time: roleSys.time,
              createdAtIso: roleSys.createdAtIso,
              msgType: 'system',
              sysKind: 'role',
              actorName: target.name,
            },
          ],
    }));
    if (isRemote) {
      void sendCampusGroupSystemEvent({
        groupId: room.id,
        messageId: roleSys.id,
        kind: 'role',
        actorName: target.name,
        text: roleSys.text,
      });
    }
  };

  const handleTransferManager = (room: CampusGroupRoom, targetMemberId: string) => {
    if (!isClubManager(room)) return;
    const currentMembers = room.members ?? [];
    const target = currentMembers.find((m) => m.id === targetMemberId);
    const myNick = (myName.trim() || room.myClubProfile?.nickname || 'あなた').trim();
    const isTargetSelf =
      Boolean(remoteUserId && target?.id === remoteUserId) || target?.name === myNick;
    if (!target || isTargetSelf) return;

    const transferText = `${target.name}さんがマネージャーを引き継ぎました。`;
    const isRemote = Boolean(remoteUserId && isRemoteGroupUuid(room.id));
    const roleSys = createSystemChatEvent({
      id: isRemote ? generateClientMessageUuid() : `sys_transfer_${Date.now()}`,
      kind: 'role',
      actorName: target.name,
      text: transferText,
    });
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      members: (prev.members ?? base.members ?? []).map((m) => {
        if (m.id === targetMemberId) return { ...m, role: 'manager' as ClubMemberRole };
        const isMe = Boolean(remoteUserId && m.id === remoteUserId) || m.name === myNick;
        if (isMe && m.role === 'manager') return { ...m, role: 'sub_manager' as ClubMemberRole };
        return m;
      }),
      extraMessages: isRemote
        ? prev.extraMessages
        : [
            ...(prev.extraMessages ?? []),
            {
              id: roleSys.id,
              senderName: 'システム',
              senderMeta: '権限変更',
              text: roleSys.text,
              time: roleSys.time,
              createdAtIso: roleSys.createdAtIso,
              msgType: 'system',
              sysKind: 'role',
              actorName: target.name,
            },
          ],
    }));
    if (isRemote) {
      void sendCampusGroupSystemEvent({
        groupId: room.id,
        messageId: roleSys.id,
        kind: 'role',
        actorName: target.name,
        text: roleSys.text,
      });
    }
    onToast?.(`${target.name}さんにマネージャーを引き継ぎました`);
  };

  const handleRemoveMember = (room: CampusGroupRoom, memberId: string) => {
    if (!isClubManager(room)) return;
    const myNick = (myName.trim() || room.myClubProfile?.nickname || '').trim();
    const membersList = room.members ?? [];
    const target = membersList.find((m) => m.id === memberId);
    const isSelf = Boolean(remoteUserId && target?.id === remoteUserId) || target?.name === myNick;
    if (!target || isSelf) return;
    const managerCount = membersList.filter((m) => m.role === 'manager').length;
    if (target.role === 'manager' && managerCount <= 1) return;
    setPendingConfirm({
      title: `${target.name}さんをグループから退出させますか？`,
      message: 'このメンバーをグループから退出させます。',
      confirmLabel: '退出させる',
      danger: true,
      onConfirm: () => {
        setPendingConfirm(null);
        const isRemote = Boolean(remoteUserId && isRemoteGroupUuid(room.id));
        const kickEv = createSystemChatEvent({
          id: isRemote ? generateClientMessageUuid() : `sys_rem_${Date.now()}`,
          kind: 'kick',
          actorName: target.name,
        });
        updateClubExtras(room.id, (prev, base) => ({
          ...prev,
          members: (prev.members ?? base.members ?? []).filter((m) => m.id !== memberId),
          removedMemberNames: Array.from(new Set([...(prev.removedMemberNames ?? []), target.name])),
          extraMessages: isRemote
            ? prev.extraMessages
            : [
                ...(prev.extraMessages ?? []),
                {
                  id: kickEv.id,
                  senderName: 'システム',
                  senderMeta: 'マネージャー管理',
                  text: kickEv.text,
                  time: kickEv.time,
                  createdAtIso: kickEv.createdAtIso,
                  msgType: 'system',
                  sysKind: 'kick',
                  actorName: target.name,
                },
              ],
        }));
        if (isRemote) {
          void (async () => {
            await sendCampusGroupSystemEvent({
              groupId: room.id,
              messageId: kickEv.id,
              kind: 'kick',
              actorName: target.name,
              text: kickEv.text,
            }).catch(() => false);
            await updateCampusGroup('kick_member', room.id, { target_user_id: memberId }).catch((err) => {
              onToast?.(campusGroupError(err));
            });
            setRefreshKey((k) => k + 1);
          })();
        }
      },
    });
  };

  const handleApproveJoinRequest = (room: CampusGroupRoom, reqId: string) => {
    const req = (room.pendingRequests ?? []).find((r) => r.id === reqId);
    if (!req) return;
    const isRemote = Boolean(remoteUserId && isRemoteGroupUuid(room.id));
    const appEv = createSystemChatEvent({
      id: isRemote ? generateClientMessageUuid() : `sys_app_${Date.now()}`,
      kind: 'approve',
      actorName: req.name,
    });
    if (isRemote) {
      void (async () => {
        try {
          await updateCampusGroup('approve_request', room.id, {
            request_id: reqId,
            ...(req.userId ? { target_user_id: req.userId } : {}),
          });
          setRemoteGroups((prev) =>
            prev.map((r) =>
              r.id === room.id
                ? {
                    ...r,
                    pendingRequests: (r.pendingRequests ?? []).filter((item) => item.id !== reqId),
                    members: [
                      ...(r.members ?? []).filter((m) => m.id !== (req.userId || '')),
                      {
                        id: req.userId || `mem_${Date.now()}`,
                        name: req.name,
                        doodleIdx: req.doodleIdx,
                        avatarUrl: req.avatarUrl ?? null,
                        campusMeta: req.campusMeta,
                        intro: req.intro || undefined,
                        preferredTime: req.preferredTime,
                        role: 'member',
                        verifiedLabel: '在学メール認証済',
                        attributeSummary: req.attributeSummary,
                        joinedAt: new Date().toISOString().slice(0, 10),
                      },
                    ],
                  }
                : r
            )
          );
          await sendCampusGroupSystemEvent({
            groupId: room.id,
            messageId: appEv.id,
            kind: 'approve',
            actorName: req.name,
            text: appEv.text,
          }).catch(() => false);
          setRefreshKey((k) => k + 1);
          onToast?.(`${req.name}さんの参加を承認しました`);
        } catch (err) {
          onToast?.(campusGroupError(err));
        }
      })();
      return;
    }
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      pendingRequests: (prev.pendingRequests ?? base.pendingRequests ?? []).filter((r) => r.id !== reqId),
      members: [
        ...(prev.members ?? base.members ?? []),
        {
          id: req.userId || `mem_${Date.now()}`,
          name: req.name,
          doodleIdx: req.doodleIdx,
          avatarUrl: req.avatarUrl ?? null,
          campusMeta: req.campusMeta,
          intro: req.intro || undefined,
          preferredTime: req.preferredTime,
          role: 'member',
          verifiedLabel: '在学メール認証済',
          attributeSummary: req.attributeSummary,
          joinedAt: new Date().toISOString().slice(0, 10),
        },
      ],
      extraMessages: [
        ...(prev.extraMessages ?? []),
        {
          id: appEv.id,
          senderName: 'システム',
          senderMeta: '承認完了',
          text: appEv.text,
          time: appEv.time,
          createdAtIso: appEv.createdAtIso,
          msgType: 'system',
          sysKind: 'approve',
          actorName: req.name,
        },
      ],
    }));
  };

  const handleRejectJoinRequest = (room: CampusGroupRoom, reqId: string) => {
    const req = (room.pendingRequests ?? []).find((r) => r.id === reqId);
    const isRemote = Boolean(remoteUserId && isRemoteGroupUuid(room.id));
    if (isRemote) {
      void (async () => {
        try {
          await updateCampusGroup('reject_request', room.id, {
            request_id: reqId,
            ...(req?.userId ? { target_user_id: req.userId } : {}),
          });
          setRemoteGroups((prev) =>
            prev.map((r) =>
              r.id === room.id
                ? { ...r, pendingRequests: (r.pendingRequests ?? []).filter((item) => item.id !== reqId) }
                : r
            )
          );
          setRefreshKey((k) => k + 1);
        } catch (err) {
          onToast?.(campusGroupError(err));
        }
      })();
      return;
    }
    updateClubExtras(room.id, (prev, base) => ({
      ...prev,
      pendingRequests: (prev.pendingRequests ?? base.pendingRequests ?? []).filter((r) => r.id !== reqId),
    }));
  };

  const handleArchiveClub = (room: CampusGroupRoom) => {
    if (isGroupAutoArchived(room)) {
      onToast?.('このグループはすでに終了しています');
      return;
    }
    setPendingConfirm({
      title: `「${room.title}」を終了しますか？`,
      message: '終了後は閲覧のみになり、メッセージや日程の作成ができなくなります。',
      confirmLabel: '終了する',
      danger: true,
      onConfirm: () => {
        setPendingConfirm(null);
        setManagerRoomId(null);
        setActiveRoomId(null);
        setDetailRoomId(null);
        const isRemoteUuid = Boolean(
          remoteUserId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(room.id)
        );
        if (isRemoteUuid) {
          setRemoteGroups((prev) => {
            const next = prev.map((g) => (g.id === room.id ? { ...g, archived: true, recruitmentClosed: true } : g));
            saveCachedGroupRooms(readRemoteUserId, uni, next);
            return next;
          });
          void updateCampusGroup('archive', room.id).catch((error) => {
            onToast?.(campusGroupError(error));
          });
        }
        if (localGroups.some((g) => g.id === room.id)) {
          persistLocalOnly(
            localGroups.map((g) => (g.id === room.id ? { ...g, archived: true, recruitmentClosed: true } : g))
          );
        }
        updateClubExtras(room.id, (prev) => ({
          ...prev,
          archivedOverride: true,
          recruitmentClosed: true,
        }));
        onToast?.(`「${room.title}」を終了しました`);
      },
    });
  };

  const handleDeleteClub = (room: CampusGroupRoom) => {
    setPendingConfirm({
      title: `「${room.title}」を完全に削除しますか？`,
      message: 'グループ情報・参加メンバー・日程・トーク履歴がすべて完全に削除され、元に戻せません。',
      confirmLabel: '完全に削除する',
      danger: true,
      onConfirm: () => {
        setPendingConfirm(null);
        setManagerRoomId(null);
        setActiveRoomId(null);
        setDetailRoomId(null);
        const isRemoteUuid = Boolean(
          remoteUserId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(room.id)
        );
        const prevRemote = remoteGroups;
        const prevLocal = localGroups;
        setRemoteGroups((prev) => {
          const next = prev.filter((g) => g.id !== room.id);
          saveCachedGroupRooms(readRemoteUserId, uni, next);
          return next;
        });
        removeCachedGroupRoom(readRemoteUserId, uni, room.id);
        if (localGroups.some((g) => g.id === room.id)) {
          persistLocalOnly(localGroups.filter((g) => g.id !== room.id));
        }
        setClubExtrasMap((prev) => {
          const next = {
            ...prev,
            [room.id]: {
              ...(prev[room.id] ?? {}),
              deletedOverride: true,
              archivedOverride: true,
              recruitmentClosed: true,
            },
          };
          saveClubExtrasMap(uni, next);
          return next;
        });
        if (remoteMessages?.groupId === room.id) {
          setRemoteMessages(null);
        }
        if (isRemoteUuid) {
          void deleteCampusGroup(room.id)
            .then(() => {
              onToast?.(`「${room.title}」を完全に削除しました`);
            })
            .catch((error) => {
              setRemoteGroups(prevRemote);
              if (prevLocal.some((g) => g.id === room.id)) {
                persistLocalOnly(prevLocal);
              }
              setClubExtrasMap((prev) => {
                const next = { ...prev };
                if (next[room.id]) {
                  const rest = { ...next[room.id] };
                  delete rest.deletedOverride;
                  next[room.id] = rest;
                }
                saveClubExtrasMap(uni, next);
                return next;
              });
              onToast?.(campusGroupError(error));
            });
        } else {
          onToast?.(`「${room.title}」を完全に削除しました`);
        }
      },
    });
  };
  return {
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
  };
}
