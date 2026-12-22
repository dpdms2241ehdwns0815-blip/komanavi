import type { Dispatch, RefObject, SetStateAction } from 'react';
import { groupSchedule } from '@/lib/groupSchedule';
import { generateClientMessageUuid } from '@/lib/chatEngine';
import { buildChatSystemEventText } from '@/lib/chatMessageEnvelope';
import { sendCampusGroupSystemEvent, updateCampusGroup } from '@/lib/campusGroupService';
import {
  MIN_MIXED_GENDER_GROUP_MEMBERS,
  validateCampusGroupDraft,
  type CampusGroupCategory,
  type CampusGroupGenderPolicy,
  type CampusGroupRoom,
  type CampusOpenChatMessage,
  type CircleBadgeConfig,
  type CircleBadgeTone,
  type ClubExtrasData,
} from '@/lib/campusGroups';
import type { UniversityName } from '@/types/komanavi';

export const GROUP_DEFAULT_COVER = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="#F2F4F6"/><g transform="translate(27 27) scale(1.75)" fill="none" stroke="#6B7684" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3"/><path d="M3 21v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 5"/></g></svg>'
);

interface CampusGroupCreationContext {
  createScrollElRef: RefObject<HTMLDivElement | null>;
  newCoverImageUrl: string | null;
  newTitle: string;
  newDesc: string;
  newCat: CampusGroupCategory;
  newSpot: string;
  newSchedule: string;
  newPolicy: CampusGroupGenderPolicy;
  newMaxMembers: number;
  newMaxMembersInput: string;
  newUnlimited: boolean;
  newCircleBadgeLabel: string;
  newCircleBadgeEnabled: boolean;
  newCircleBadgeTone: CircleBadgeTone;
  newTargetCondition: string;
  newApprovalRequired: boolean;
  practice: boolean;
  remoteUserId?: string | null;
  canUseLocalDemoGroups: boolean;
  myName: string;
  myFaculty: string;
  myYear: string;
  myDisplayTag: string;
  uni: UniversityName;
  groups: CampusGroupRoom[];
  setFormError: Dispatch<SetStateAction<string | null>>;
  setCreateStep: Dispatch<SetStateAction<1 | 2>>;
  setCreateOpen: Dispatch<SetStateAction<boolean>>;
  setNewTitle: Dispatch<SetStateAction<string>>;
  setNewDesc: Dispatch<SetStateAction<string>>;
  setNewSpot: Dispatch<SetStateAction<string>>;
  setNewSchedule: Dispatch<SetStateAction<string>>;
  setNewTargetCondition: Dispatch<SetStateAction<string>>;
  setNewMaxMembers: Dispatch<SetStateAction<number>>;
  setNewMaxMembersInput: Dispatch<SetStateAction<string>>;
  setNewUnlimited: Dispatch<SetStateAction<boolean>>;
  setNewApprovalRequired: Dispatch<SetStateAction<boolean>>;
  setNewCircleBadgeEnabled: Dispatch<SetStateAction<boolean>>;
  setNewCircleBadgeLabel: Dispatch<SetStateAction<string>>;
  setNewCircleBadgeTone: Dispatch<SetStateAction<CircleBadgeTone>>;
  setNewCoverImageUrl: Dispatch<SetStateAction<string | null>>;
  setDetailRoomId: Dispatch<SetStateAction<string | null>>;
  setRemoteOptimisticMsgs: Dispatch<SetStateAction<Record<string, CampusOpenChatMessage[]>>>;
  updateClubExtras: (groupId: string, updater: (prev: ClubExtrasData, room: CampusGroupRoom) => ClubExtrasData) => void;
  performRemoteAction: (
    action: Parameters<typeof updateCampusGroup>[0],
    groupId: string,
    input: Parameters<typeof updateCampusGroup>[2],
    onSuccess: () => void,
    initialExtras?: ClubExtrasData
  ) => Promise<void>;
  persistLocalOnly: (rooms: CampusGroupRoom[]) => void;
}

export function createCampusGroupCreationHandlers({
  createScrollElRef, newCoverImageUrl, newTitle, newDesc, newCat, newSpot,
  newSchedule, newPolicy, newMaxMembers, newMaxMembersInput, newUnlimited,
  newCircleBadgeLabel, newCircleBadgeEnabled, newCircleBadgeTone,
  newTargetCondition, newApprovalRequired, practice, remoteUserId,
  canUseLocalDemoGroups, myName, myFaculty, myYear, myDisplayTag, uni, groups,
  setFormError, setCreateStep, setCreateOpen, setNewTitle, setNewDesc,
  setNewSpot, setNewSchedule, setNewTargetCondition, setNewMaxMembers,
  setNewMaxMembersInput, setNewUnlimited, setNewApprovalRequired,
  setNewCircleBadgeEnabled, setNewCircleBadgeLabel, setNewCircleBadgeTone,
  setNewCoverImageUrl, setDetailRoomId, setRemoteOptimisticMsgs,
  updateClubExtras, performRemoteAction, persistLocalOnly,
}: CampusGroupCreationContext) {
  const handleNextCreateStep = () => {
    setFormError(null);
    if (!newCoverImageUrl || newCoverImageUrl === GROUP_DEFAULT_COVER) {
      setFormError('グループの代表画像を設定してください。');
      return;
    }
    const stepOneCheck = validateCampusGroupDraft({
      title: newTitle,
      description: newDesc,
      category: newCat,
      campusSpot: 'キャンパス内',
      scheduleLabel: '随時',
      genderPolicy: 'mixed_3plus',
      maxMembers: 6,
      isUnlimited: false,
    });
    if (!stepOneCheck.ok) {
      setFormError(stepOneCheck.error);
      return;
    }
    setCreateStep(2);
    createScrollElRef.current?.scrollTo({ top: 0 });
  };

  const handleCreateGroup = () => {
    setFormError(null);
    if (!newCoverImageUrl || newCoverImageUrl === GROUP_DEFAULT_COVER) {
      setFormError('グループの代表画像を設定してください。');
      return;
    }
    const schedule = groupSchedule(newSchedule);
    if (!schedule.label) { setFormError(schedule.error || '活動日時を確認してください。'); return; }
    const parsedMax = Number.parseInt(newMaxMembersInput, 10);
    const effectiveMax = newUnlimited ? 0 : (Number.isFinite(parsedMax) ? parsedMax : 0);
    const check = validateCampusGroupDraft({
      title: newTitle,
      description: newDesc,
      category: newCat,
      campusSpot: newSpot.trim() || 'キャンパス内',
      scheduleLabel: schedule.label,
      genderPolicy: newPolicy,
      maxMembers: effectiveMax,
      isUnlimited: newUnlimited,
    });
    if (!check.ok) {
      setFormError(check.error);
      return;
    }

    if (!practice && !remoteUserId && !canUseLocalDemoGroups) {
      setFormError('グループを作成するには大学アカウントでログインしてください。');
      return;
    }
    const cleanBadgeLabel = (newCircleBadgeLabel.trim() || 'サークル').slice(0, 14);
    const nextCircleBadge: CircleBadgeConfig | null =
      newCircleBadgeEnabled
        ? { label: cleanBadgeLabel, tone: newCircleBadgeTone }
        : null;
    const initialExtras: ClubExtrasData = {
      isPersistentClub: true,
      targetConditionLabel: newTargetCondition.trim() || '全学部 · 1〜4回生歓迎',
      joinApprovalRequired: newApprovalRequired,
      circleBadge: nextCircleBadge,
      establishedLabel: `${new Date().getFullYear()}年${new Date().getMonth() + 1}月 開設`,
    };
    const finishCreate = (groupId: string, skipRemoteExtras = false) => {
      if (!skipRemoteExtras) {
        updateClubExtras(groupId, (prev) => ({
          ...prev,
          joinedOverride: true,
          ...initialExtras,
        }));
      }
      setCreateOpen(false);
      setNewTitle('');
      setNewDesc('');
      setNewSpot('');
      setNewSchedule('');
      setNewTargetCondition('');
      setNewMaxMembers(6);
      setNewMaxMembersInput('6');
      setNewUnlimited(false);
      setNewApprovalRequired(false);
      setNewCircleBadgeEnabled(false);
      setNewCircleBadgeLabel('新歓中');
      setNewCircleBadgeTone('neutral');
      setNewCoverImageUrl(null);
      setDetailRoomId(groupId);
    };
    if (remoteUserId) {
      const id = crypto.randomUUID();
      const isRemoteHttpCover = /^https?:\/\//i.test(newCoverImageUrl);
      const payload: Record<string, string | number | boolean> = {
        category: newCat,
        title: newTitle.trim(),
        description: newDesc.trim(),
        campus_spot: newSpot.trim() || 'キャンパス内',
        schedule_label: schedule.label,
        gender_policy: newPolicy,
        max_members: effectiveMax,
        is_persistent: Boolean(initialExtras.isPersistentClub),
        isPersistentClub: Boolean(initialExtras.isPersistentClub),
      };
      if (isRemoteHttpCover) {
        payload.cover_image_url = newCoverImageUrl;
      } else if (newCoverImageUrl && newCoverImageUrl !== GROUP_DEFAULT_COVER) {
        initialExtras.coverImageUrlOverride = newCoverImageUrl;
      }
      const createdTitle = newTitle.trim();
      const actorName = myName.trim() || 'あなた';
      const createSysId = generateClientMessageUuid();
      const createSysIso = new Date().toISOString();
      const createSysText = buildChatSystemEventText('create', actorName, createdTitle);
      void performRemoteAction(
        'create',
        id,
        payload,
        () => {
          setRemoteOptimisticMsgs((prev) => ({
            ...prev,
            [id]: [
              {
                id: createSysId,
                senderName: 'システム',
                senderMeta: 'グループチャット',
                text: createSysText,
                time: 'たった今',
                createdAtIso: createSysIso,
                isMe: false,
                msgType: 'system',
                sysKind: 'create',
                actorName,
                deliveryStatus: 'sent',
              },
              ...(prev[id] ?? []),
            ],
          }));
          finishCreate(id, true);
          void sendCampusGroupSystemEvent({
            groupId: id,
            messageId: createSysId,
            kind: 'create',
            actorName,
            detail: createdTitle,
            text: createSysText,
          });
        },
        initialExtras
      );
      return;
    }

    const hostNick = myName.trim() || 'あなた';
    const created: CampusGroupRoom = {
      id: `cg_${Date.now()}`,
      universityName: uni,
      category: newCat,
      title: newTitle.trim(),
      description: newDesc.trim(),
      campusSpot: newSpot.trim() || 'キャンパス内',
      scheduleLabel: schedule.label,
      genderPolicy: newPolicy,
      minMembers: MIN_MIXED_GENDER_GROUP_MEMBERS,
      maxMembers: newUnlimited
        ? 0
        : Math.max(MIN_MIXED_GENDER_GROUP_MEMBERS, newMaxMembers),
      isUnlimited: newUnlimited,
      coverImageUrl: newCoverImageUrl === GROUP_DEFAULT_COVER ? null : newCoverImageUrl,
      memberNames: [myDisplayTag],
      hostName: hostNick,
      hostTrustTemp: 75,
      joined: true,
      autoArchiveHours: 0,
      isPersistentClub: true,
      targetConditionLabel: newTargetCondition.trim() || '全学部 · 1〜4回生歓迎',
      joinApprovalRequired: newApprovalRequired,
      circleBadge: nextCircleBadge,
      isHost: true,
      members: [
        {
          id: `mem_host_${Date.now()}`,
          name: hostNick,
          campusMeta: `${myFaculty || '在学生'} ${myYear || ''}`.trim() || '在学生',
          role: 'manager',
          verifiedLabel: '在学メール認証済',
          joinedAt: new Date().toISOString().slice(0, 10),
        },
      ],
      schedules: [],
      boardPosts: [],
      polls: [],
      messages: [
        {
          id: `init_${Date.now()}`,
          senderName: hostNick,
          senderMeta: `マネージャー · ${myFaculty || '在学生'} ${myYear || ''}`.trim(),
          text: `「${newTitle.trim()}」を作成しました。日程や掲示板で集合予定を立てましょう。`,
          time: 'たった今',
          createdAtIso: new Date().toISOString(),
          isMe: true,
        },
      ],
      createdAt: new Date().toISOString(),
    };
    persistLocalOnly([created, ...groups]);
    finishCreate(created.id);
  };

  return { handleNextCreateStep, handleCreateGroup };
}
