'use client';

import React, { type Dispatch, type SetStateAction } from 'react';
import dynamic from 'next/dynamic';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import { TabletFloatingWindow } from '@/components/layout/TabletFloatingWindow';
import { UserAvatar } from '@/components/UserAvatar';
import type { UnifiedChatMessage } from '@/components/RichChatThreadView';
import type { ChatInviteCandidate } from '@/lib/dmInviteCandidates';
import {
  addDeletedThreadPref,
  type DmThreadPrefs,
  type RoomReadWatermark,
} from '@/lib/unreadState';
import type { SameUniversityPublicProfile } from '@/lib/komanaviService';
import { normalizeOfficialNoticeMessages } from '@/lib/universityNoticeService';
import type {
  ChatMessage,
  CircleBadgeConfig,
  DmThread,
  DmThreadMember,
  KomaProfile,
  UniversityName,
} from '@/types/komanavi';

const RichChatThreadView = dynamic(
  () => import('@/components/RichChatThreadView').then((m) => m.RichChatThreadView),
  { ssr: false }
);

export interface MessagesDraftThread {
  draftKey?: string;
  isTutorialDemo?: boolean;
  category: '友だち' | 'サークル';
  name: string;
  sub: string;
  doodleIdx: number;
  avatarUrl?: string | null;
  circleBadge?: CircleBadgeConfig | null;
  members?: DmThreadMember[];
  messages?: ChatMessage[];
}

type PendingJumpMessage = { threadId: string; msgId: string; query: string };

interface MessagesThreadChapterProps {
  myName?: string;
  myFaculty?: string;
  myYear?: string;
  myDoodleIdx: number;
  myCustomPhotoUrl: string | null;
  userId?: string | null;
  mapCenter?: [number, number];
  uni: UniversityName;
  komaProfiles?: KomaProfile[];
  blockedAuthors?: string[];
  universityId?: string;
  tutorialActive?: boolean;
  typingThreadIds?: Record<string, boolean>;
  unreadPendingThreadIds?: Record<string, boolean>;
  readWatermarks?: Record<string, RoomReadWatermark>;
  onApplyCancelNoticeToTimetable?: (noticeText: string) => void;
  onBlockUser?: (userId: string, name: string) => Promise<void> | void;
  onCreateThread?: (payload: {
    clientTempId?: string;
    category: MessagesDraftThread['category'];
    name: string;
    sub?: string;
    doodleIdx?: number;
    circleBadge?: CircleBadgeConfig | null;
    members?: DmThreadMember[];
    initialMessage?: string;
    initialExtra?: Partial<ChatMessage>;
  }) => void | Promise<{ threadId: string; remoteRoomId: string | null; messageSent: boolean } | null>;
  onDeleteThread?: (id: string) => void;
  onEnsureDmRoomId?: (threadId: string) => Promise<string | null>;
  onInviteToThread?: (
    id: string,
    members: Array<{ id: string; name: string; sub: string; doodleIdx: number }>
  ) => void;
  onJumpToMap: () => void;
  onKickThreadMember?: (id: string, memberId: string) => void;
  onLeaveThread?: (id: string) => void;
  onMarkThreadRead?: (id: string) => void;
  onOpenThread: (id: string | null) => void;
  onRenameThread?: (id: string, nextName: string) => void;
  onRetryDmMessage?: (threadId: string, msg: ChatMessage) => void;
  onUnsendDmMessage?: (threadId: string, msgId: string) => Promise<boolean>;
  onSendDm: (threadId: string, text: string, extra?: Partial<ChatMessage>) => void | Promise<boolean>;
  onToast?: (msg: string) => void;
  onUpdateThreadCircleBadge?: (id: string, badge: CircleBadgeConfig | null) => void;
}

interface MessagesThreadModalProps {
  chapter: MessagesThreadChapterProps;
  activeThread: DmThread | null;
  draftThread: MessagesDraftThread | null;
  setDraftThread: Dispatch<SetStateAction<MessagesDraftThread | null>>;
  isTutorialDraftPreview: (draftThread: MessagesDraftThread) => boolean;
  isThreadVerified: (thread: DmThread) => boolean;
  remoteCampusProfiles: SameUniversityPublicProfile[];
  friendInviteCandidates: ChatInviteCandidate[];
  pendingJumpMsg: PendingJumpMessage | null;
  setPendingJumpMsg: Dispatch<SetStateAction<PendingJumpMessage | null>>;
  setPartnerProfileOpen: Dispatch<SetStateAction<boolean>>;
  onOpenMemberProfile?: (member: {
    id: string;
    name: string;
    sub?: string;
    doodleIdx?: number;
    avatarUrl?: string | null;
    role?: 'manager' | 'member';
    isSelf?: boolean;
    groupTitle?: string;
    canKick?: boolean;
    threadId?: string;
  }) => void;
  setOfficialPortalOpen: Dispatch<SetStateAction<boolean>>;
  threadPrefs: DmThreadPrefs;
  persistPrefs: (next: DmThreadPrefs) => void;
  toggleMuteThread: (threadId: string) => void;
  togglePinThread: (threadId: string) => void;
  inline?: boolean;
}

export function MessagesThreadModal({
  chapter: props,
  activeThread,
  draftThread,
  setDraftThread,
  isTutorialDraftPreview,
  isThreadVerified,
  remoteCampusProfiles,
  friendInviteCandidates,
  pendingJumpMsg,
  setPendingJumpMsg,
  setPartnerProfileOpen,
  onOpenMemberProfile,
  setOfficialPortalOpen,
  threadPrefs,
  persistPrefs,
  toggleMuteThread,
  togglePinThread,
  inline = false,
}: MessagesThreadModalProps) {
  if (!activeThread && !draftThread) return null;

  return (
    <>
      {/* Fullscreen DM Thread Modal (Real Thread OR Unsaved Draft Thread) */}
      {(activeThread || draftThread) && (() => {
        const isDraft = !activeThread && Boolean(draftThread);
        const myNick = (props.myName || 'あなた').trim();
        const currentView = activeThread
          ? {
              id: activeThread.id,
              category: activeThread.category,
              name: activeThread.name,
              avatarUrl: activeThread.avatarUrl,
              sub: activeThread.sub,
              doodleIdx: activeThread.doodleIdx,
              peerWithdrawn: Boolean(activeThread.peerWithdrawn),
              officialVerified: isThreadVerified(activeThread),
              circleBadge: activeThread.circleBadge,
              members: activeThread.members,
              managerNames: activeThread.managerNames,
              messages: activeThread.messages,
            }
          : {
              id: `draft_pending_${draftThread!.category === 'サークル' ? 'circle' : 'dm'}_${encodeURIComponent((draftThread!.name || 'chat').trim())}`,
              category: draftThread!.category,
              name: draftThread!.name,
              avatarUrl: draftThread!.avatarUrl ?? null,
              sub: draftThread!.sub,
              doodleIdx: draftThread!.doodleIdx,
              peerWithdrawn: false,
              officialVerified: false,
              circleBadge: draftThread!.circleBadge,
              members: draftThread!.members,
              managerNames: draftThread!.category === 'サークル' ? [myNick] : undefined,
              messages: draftThread!.messages ?? ([] as ChatMessage[]),
            };

        const isGroupRoom = currentView.category === 'サークル';
        const resolvedMembers: DmThreadMember[] = (() => {
          if (!isGroupRoom) return [];
          if (currentView.members && currentView.members.length > 0) {
            const currentSelfSub = [props.myFaculty, props.myYear].filter(Boolean).join(' ') || '在学生';
            const selfMemberIndex = currentView.members.findIndex(
              (member) => member.id === 'self' || member.id === props.userId || member.name === myNick
            );
            if (selfMemberIndex < 0) {
              return [
                {
                  id: 'self',
                  name: myNick,
                  sub: currentSelfSub,
                  doodleIdx: props.myDoodleIdx,
                  avatarUrl: props.myCustomPhotoUrl,
                  role: currentView.managerNames?.includes(myNick) ? 'manager' : 'member',
                },
                ...currentView.members,
              ];
            }
            return currentView.members.map((member, index) =>
              index === selfMemberIndex
                ? {
                    ...member,
                    name: myNick,
                    sub: currentSelfSub,
                    doodleIdx: props.myDoodleIdx,
                    avatarUrl: props.myCustomPhotoUrl ?? null,
                  }
                : member
            );
          }
          if (currentView.id === 'dm8') {
            return [
              { id: 'dm8_host', name: 'サークル代表', sub: 'メンバー', doodleIdx: 12, role: 'member' },
              {
                id: 'self',
                name: myNick,
                sub: [props.myFaculty, props.myYear].filter(Boolean).join(' ') || '在学生',
                doodleIdx: props.myDoodleIdx,
                role: 'member',
              },
            ];
          }
          const rawNames = currentView.sub.startsWith('メンバー:')
            ? currentView.sub.replace(/^メンバー:\s*/, '').split('・').map((s) => s.trim()).filter(Boolean)
            : [];
          const baseList: DmThreadMember[] = rawNames.map((nm, idx) => {
            const cleanNm = nm.replace(/（.*$/, '').trim() || nm;
            const profMatch = remoteCampusProfiles.find((p) => (p.nickname || '').trim() === cleanNm);
            const komaMatch = props.komaProfiles?.find((p) => p.name.trim() === cleanNm);
            const subFromProf = profMatch
              ? [profMatch.faculty, profMatch.grade].filter(Boolean).join(' ')
              : komaMatch?.sub;
            return {
              id: profMatch?.id || komaMatch?.id || `mem_${idx}_${nm}`,
              name: nm,
              sub: subFromProf || 'メンバー',
              doodleIdx: profMatch?.doodle_no
                ? Math.max(0, Math.min(34, profMatch.doodle_no - 1))
                : (komaMatch?.doodleIdx ?? (nm.length * 5 + idx) % 35),
              avatarUrl: profMatch?.custom_photo_key ?? komaMatch?.avatarUrl ?? null,
              role: 'member',
            };
          });
          if (!baseList.some((m) => m.name === myNick || (props.userId && m.id === props.userId))) {
            baseList.unshift({
              id: 'self',
              name: myNick,
              sub: [props.myFaculty, props.myYear].filter(Boolean).join(' ') || '在学生',
              doodleIdx: props.myDoodleIdx,
              avatarUrl: props.myCustomPhotoUrl ?? null,
              role: 'member',
            });
          }
          return baseList;
        })();

        const drawerNode = (
              <div
                data-chat-drawer={currentView.category === '公式・通知' ? 'official' : isGroupRoom ? 'group' : 'dm'}
                className={
                  inline
                    ? 'kn-thread-drawer relative w-full h-full min-h-0 bg-[var(--kn-surface)] overflow-hidden flex flex-col'
                    : 'kn-thread-drawer relative w-full h-full bg-[var(--kn-surface)] overflow-hidden flex flex-col anim-slide'
                }
              >
                <RichChatThreadView
                  key={activeThread?.clientTempId || draftThread?.draftKey || currentView.id}
                  threadId={currentView.id}
                  userId={props.userId}
                  mapCenter={props.mapCenter}
                  partnerName={
                    currentView.category === '公式・通知'
                      ? `${props.uni} 教務・学事通知`
                      : currentView.peerWithdrawn
                        ? '退会済みユーザー'
                        : currentView.name
                  }
                  partnerSub={
                    currentView.category === '公式・通知'
                      ? currentView.officialVerified
                        ? '公式認証アカウント · 大学教務課直接連携'
                        : '参考要約'
                      : currentView.peerWithdrawn
                        ? '退会したユーザー'
                        : currentView.sub
                  }
                  partnerAvatar={
                    currentView.category === '公式・通知' ? null : currentView.peerWithdrawn ? (
                      <div className="w-8 h-8 rounded-full bg-[var(--kn-surface-hover)] text-[var(--kn-text-muted)] flex items-center justify-center shrink-0">
                        <AppIcon name="user" className="w-4 h-4" />
                      </div>
                    ) : (
                      <UserAvatar doodleIdx={currentView.doodleIdx} customPhotoUrl={currentView.avatarUrl} sizeClass="w-8 h-8" />
                    )
                  }
                  onBack={() => {
                    if (activeThread) {
                      props.onMarkThreadRead?.(activeThread.id);
                    }
                    setPendingJumpMsg(null);
                    setDraftThread(null);
                    setPartnerProfileOpen(false);
                    props.onOpenThread(null);
                  }}
                  initialJumpMessageId={
                    pendingJumpMsg?.threadId === currentView.id ? pendingJumpMsg.msgId : null
                  }
                  initialSearchQuery={
                    pendingJumpMsg?.threadId === currentView.id ? pendingJumpMsg.query : null
                  }
                  onMarkThreadRead={isDraft ? undefined : props.onMarkThreadRead}
                  onOpenPartnerProfile={
                    !isDraft && currentView.category !== '公式・通知' && !currentView.peerWithdrawn
                      ? () => setPartnerProfileOpen(true)
                      : undefined
                  }
                  onOpenMemberProfile={
                    currentView.category !== '公式・通知' && !currentView.peerWithdrawn && onOpenMemberProfile
                      ? (member) =>
                          onOpenMemberProfile({
                            ...member,
                            role: undefined,
                            groupTitle: isGroupRoom ? currentView.name : undefined,
                            canKick: false,
                            threadId: currentView.id,
                          })
                      : undefined
                  }
                  isGroupRoom={isGroupRoom}
                  isRoomManager={false}
                  isReadOnlyChannel={currentView.category === '公式・通知' || Boolean(currentView.peerWithdrawn)}
                  readOnlyNoticeText={
                    currentView.peerWithdrawn
                      ? '退会したユーザーとはメッセージのやり取りができません'
                      : '配信専用チャンネルです'
                  }
                  myMemberName={myNick}
                  myDoodleIdx={props.myDoodleIdx}
                  myAvatarUrl={props.myCustomPhotoUrl}
                  members={resolvedMembers}
                  isOfficialNoticeChannel={currentView.category === '公式・通知'}
                  canRename={
                    currentView.category !== '公式・通知' &&
                    !currentView.peerWithdrawn
                  }
                  onRenameThread={(nextName) => {
                    if (isDraft && draftThread) {
                      setDraftThread({ ...draftThread, category: 'サークル', name: nextName });
                    } else if (activeThread) {
                      props.onRenameThread?.(activeThread.id, nextName);
                    }
                  }}
                  circleBadge={currentView.circleBadge ?? null}
                  canEditCircleBadge={isGroupRoom}
                  onUpdateCircleBadge={(nextBadge) => {
                    if (isDraft && draftThread) {
                      const memberSub =
                        draftThread.members && draftThread.members.length > 0
                          ? `メンバー: ${draftThread.members.map((m) => m.name).join('・')}`
                          : 'グループチャット';
                      setDraftThread({
                        ...draftThread,
                        circleBadge: nextBadge,
                        sub: nextBadge?.label ?? memberSub,
                      });
                    } else if (activeThread) {
                      props.onUpdateThreadCircleBadge?.(activeThread.id, nextBadge);
                    }
                  }}
                  isMuted={activeThread ? threadPrefs.muted.includes(activeThread.id) : false}
                  onToggleMute={activeThread ? () => toggleMuteThread(activeThread.id) : undefined}
                  isPinned={activeThread ? threadPrefs.pinned.includes(activeThread.id) : false}
                  onTogglePin={activeThread ? () => togglePinThread(activeThread.id) : undefined}
                  inviteCandidates={
                    currentView.category !== '公式・通知' && !currentView.peerWithdrawn
                      ? friendInviteCandidates.filter(
                          (c) =>
                            !currentView.name.includes(c.name) &&
                            !currentView.sub.includes(c.name) &&
                            !resolvedMembers.some((m) => m.name === c.name)
                        )
                      : []
                  }
                  onInviteFriends={(friends) => {
                    if (friends.length === 0) return;
                    const names = friends.map((f) => f.name).join('・');
                    if (isDraft && draftThread) {
                      const baseMembers: DmThreadMember[] =
                        draftThread.members && draftThread.members.length > 0
                          ? draftThread.members
                          : [
                              {
                                id: 'self',
                                name: myNick,
                                sub: [props.myFaculty, props.myYear].filter(Boolean).join(' ') || 'メンバー',
                                doodleIdx: props.myDoodleIdx,
                                role: 'member',
                              },
                              {
                                id: 'draft_partner',
                                name: draftThread.name,
                                sub: draftThread.sub || '友だち',
                                doodleIdx: draftThread.doodleIdx,
                                role: 'member',
                              },
                            ];
                      const nextMembers: DmThreadMember[] = [
                        ...baseMembers,
                        ...friends.map((f) => ({ ...f, role: 'member' as const })),
                      ];
                      setDraftThread({
                        ...draftThread,
                        category: 'サークル',
                        name: draftThread.category === '友だち' ? `${draftThread.name}・${names}` : draftThread.name,
                        sub: `メンバー: ${nextMembers.map((m) => m.name).join('・')}`,
                        members: nextMembers,
                      });
                    } else if (activeThread) {
                      props.onInviteToThread?.(activeThread.id, friends);
                    }
                  }}
                  onKickMember={(memberId) => {
                    if (isDraft && draftThread?.members) {
                      const nextMembers = draftThread.members.filter((m) => m.id !== memberId);
                      setDraftThread({
                        ...draftThread,
                        members: nextMembers,
                        sub: `メンバー: ${nextMembers.map((m) => m.name).join('・')}`,
                      });
                    } else if (activeThread) {
                      props.onKickThreadMember?.(activeThread.id, memberId);
                    }
                  }}
                  onJumpToMap={() => {
                    setDraftThread(null);
                    props.onOpenThread(null);
                    props.onJumpToMap();
                  }}
                  onLeaveThread={
                    isDraft
                      ? () => {
                          setDraftThread(null);
                        }
                      : activeThread && activeThread.category === 'サークル'
                        ? () => {
                            persistPrefs({
                              ...addDeletedThreadPref(threadPrefs, activeThread.id),
                              pinned: threadPrefs.pinned.filter((id) => id !== activeThread.id),
                              muted: threadPrefs.muted.filter((id) => id !== activeThread.id),
                            });
                            if (props.onLeaveThread) {
                              props.onLeaveThread(activeThread.id);
                            } else {
                              props.onDeleteThread?.(activeThread.id);
                            }
                          }
                        : undefined
                  }
                  onDeleteThread={
                    activeThread && activeThread.category !== '公式・通知'
                      ? () => {
                          persistPrefs({
                            ...addDeletedThreadPref(threadPrefs, activeThread.id),
                            pinned: threadPrefs.pinned.filter((id) => id !== activeThread.id),
                            muted: threadPrefs.muted.filter((id) => id !== activeThread.id),
                          });
                          props.onDeleteThread?.(activeThread.id);
                        }
                      : undefined
                  }
                  subBanner={
                    currentView.category === '公式・通知' ? (
                      <div className="px-4 py-2 bg-[var(--kn-surface-subtle)] border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2 shrink-0">
                        <span className="text-[11px] text-[var(--kn-text-secondary)] truncate">
                          {currentView.officialVerified
                            ? `✓ ${props.uni} 公式組織として認証・直接運用中`
                            : '自動要約'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setOfficialPortalOpen(true)}
                          className="px-2.5 py-1 kn-control bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[11px] font-bold text-[var(--kn-text-primary)] hover:border-[var(--kn-border-strong)] shrink-0 smooth-tap"
                        >
                          {currentView.officialVerified ? '公式管理' : '大学公式認証 ›'}
                        </button>
                      </div>
                    ) : isDraft ? (
                      <div className="px-4 py-1.5 bg-[var(--kn-surface-subtle)] border-b border-[var(--kn-border-subtle)] text-[11px] text-[var(--kn-text-secondary)] text-center shrink-0">
                        最初のメッセージを送るとトークが始まります
                      </div>
                    ) : undefined
                  }
                  messages={(currentView.category === '公式・通知'
                    ? normalizeOfficialNoticeMessages(currentView.messages)
                    : currentView.messages).map((m, idx): UnifiedChatMessage => ({
                    id: m.id ?? `${currentView.id}_${idx}`,
                    clientMessageId: m.clientMessageId,
                    senderId: m.senderId,
                    from: m.from,
                    text: m.text,
                    time: m.time,
                    createdAtIso: m.createdAtIso,
                    deliveryStatus: m.deliveryStatus,
                    sysKind: m.sysKind,
                    actorName: m.actorName,
                    mediaType: m.mediaType,
                    mediaUrl: m.mediaUrl,
                    mediaUrls: m.mediaUrls,
                    mediaWidth: m.mediaWidth,
                    mediaHeight: m.mediaHeight,
                    scene: m.scene,
                    fileName: m.fileName,
                    fileSize: m.fileSize,
                    mimeType: m.mimeType,
                    voiceDurationSec: m.voiceDurationSec,
                    viewMode: m.viewMode,
                    maxViews: m.maxViews,
                    viewCount: m.viewCount,
                    replyToId: m.replyToId,
                    replyPreview: m.replyPreview,
                    reactions: m.reactions,
                  }))}
                  readWatermark={props.readWatermarks?.[currentView.id] ?? null}
                  onUnsendMessage={
                    activeThread && props.onUnsendDmMessage
                      ? (msgId) => props.onUnsendDmMessage!(activeThread.id, msgId)
                      : undefined
                  }
                  onRetryMessage={
                    activeThread && props.onRetryDmMessage
                      ? (msg) =>
                          props.onRetryDmMessage?.(activeThread.id, {
                            id: msg.id,
                            clientMessageId: msg.clientMessageId,
                            from: msg.from,
                            text: msg.text,
                            time: msg.time,
                            createdAtIso: msg.createdAtIso ?? undefined,
                            deliveryStatus: msg.deliveryStatus,
                            mediaType: msg.mediaType,
                            mediaUrl: msg.mediaUrl,
                            mediaUrls: msg.mediaUrls,
                            mediaWidth: msg.mediaWidth,
                            mediaHeight: msg.mediaHeight,
                            scene: msg.scene,
                            fileName: msg.fileName,
                            fileSize: msg.fileSize,
                            mimeType: msg.mimeType,
                            voiceDurationSec: msg.voiceDurationSec,
                            viewMode: msg.viewMode,
                            maxViews: msg.maxViews,
                            viewCount: msg.viewCount,
                            replyToId: msg.replyToId,
                            replyPreview: msg.replyPreview,
                          })
                      : undefined
                  }
                  onEnsureThreadId={async () => {
                    if (isDraft && draftThread) {
                      if (isTutorialDraftPreview(draftThread)) {
                        return null;
                      }
                      const created = await props.onCreateThread?.({
                        clientTempId: draftThread.draftKey,
                        category: draftThread.category,
                        name: draftThread.name,
                        sub: draftThread.sub,
                        doodleIdx: draftThread.doodleIdx,
                        circleBadge: draftThread.circleBadge,
                        members: draftThread.members,
                      });
                      setDraftThread(null);
                      return created?.remoteRoomId ?? created?.threadId ?? null;
                    }
                    if (activeThread) {
                      return (await props.onEnsureDmRoomId?.(activeThread.id)) ?? activeThread.id;
                    }
                    return null;
                  }}
                  onSendMessage={async (msg) => {
                    if (currentView.category === '公式・通知') return false;
                    const cleanText = (msg.text || '').trim();
                    const hasAttachment = Boolean(msg.mediaUrl || msg.fileName);
                    const sendText = cleanText || (hasAttachment ? 'メディアを送信しました' : '');
                    if (!sendText) return false;
                    const extraPayload: Partial<ChatMessage> = {
                      ...(msg.id ? { id: msg.id } : {}),
                      ...(msg.clientMessageId ? { clientMessageId: msg.clientMessageId } : {}),
                      mediaType: msg.mediaType,
                      mediaUrl: msg.mediaUrl,
                      ...(msg.mediaUrls ? { mediaUrls: msg.mediaUrls } : {}),
                      ...(msg.mediaWidth ? { mediaWidth: msg.mediaWidth } : {}),
                      ...(msg.mediaHeight ? { mediaHeight: msg.mediaHeight } : {}),
                      scene: msg.scene,
                      fileName: msg.fileName,
                      fileSize: msg.fileSize,
                      mimeType: msg.mimeType,
                      voiceDurationSec: msg.voiceDurationSec,
                      viewMode: msg.viewMode,
                      maxViews: msg.maxViews,
                      viewCount: msg.viewCount,
                      replyToId: msg.replyToId,
                      replyPreview: msg.replyPreview,
                    };
                    if (isDraft && draftThread) {
                      if (isTutorialDraftPreview(draftThread)) {
                        const previewMsg: ChatMessage = {
                          id: msg.id || `tutorial_msg_${Date.now()}`,
                          from: 'me',
                          text: sendText,
                          time: 'たった今',
                          createdAtIso: new Date().toISOString(),
                          deliveryStatus: 'sent',
                          ...extraPayload,
                        };
                        setDraftThread((prev) =>
                          prev ? { ...prev, messages: [...(prev.messages ?? []), previewMsg] } : prev
                        );
                        return true;
                      }
                      const createPromise = props.onCreateThread?.({
                        clientTempId: draftThread.draftKey,
                        category: draftThread.category,
                        name: draftThread.name,
                        sub: draftThread.sub,
                        doodleIdx: draftThread.doodleIdx,
                        circleBadge: draftThread.circleBadge,
                        members: draftThread.members,
                        initialMessage: sendText,
                        initialExtra: extraPayload,
                      });
                      setDraftThread(null);
                      const created = await createPromise;
                      return created ? created.messageSent : true;
                    }
                    if (activeThread) {
                      if (props.tutorialActive) return true;
                      const res = await props.onSendDm(activeThread.id, sendText, extraPayload);
                      return res !== false;
                    }
                    return false;
                  }}
                  blockedUserIds={props.blockedAuthors}
                  universityId={props.universityId}
                  onBlockUser={props.onBlockUser}
                  onToast={props.onToast}
                  onApplyNoticeToTimetable={
                    currentView.category === '公式・通知' ? props.onApplyCancelNoticeToTimetable : undefined
                  }
                  externalPartnerTyping={Boolean(props.typingThreadIds?.[currentView.id])}
                  lastOutgoingRead={(() => {
                    if (props.unreadPendingThreadIds?.[currentView.id]) return false;
                    if (currentView.category === '公式・通知') return true;
                    const lastOutgoing = [...currentView.messages].reverse().find((m) => m.from === 'me');
                    const isRemoteId = /^[0-9a-f-]{36}$/i.test(currentView.id);
                    const isRemoteSession = Boolean(props.userId && /^[0-9a-f-]{36}$/i.test(props.userId));
                    if (!isRemoteId) {
                      if (currentView.id.startsWith('dm_custom_') && isRemoteSession) return false;
                      return true;
                    }
                    if (!lastOutgoing) return true;
                    const lastMeMs = lastOutgoing.createdAtIso ? Date.parse(lastOutgoing.createdAtIso) : 0;
                    if (!Number.isFinite(lastMeMs) || lastMeMs <= 0) return false;
                    return (activeThread?.peerLastReadAtMs ?? 0) >= lastMeMs;
                  })()}
                />
              </div>
        );
        if (inline) return drawerNode;
        return (
          <ModalPortal>
            <TabletFloatingWindow
              zIndexClass="z-40"
              mobileBgClass="bg-[var(--kn-surface)]"
              onBackdropClick={() => props.onOpenThread(null)}
            >
              {drawerNode}
            </TabletFloatingWindow>
          </ModalPortal>
        );
      })()}

    </>
  );
}
