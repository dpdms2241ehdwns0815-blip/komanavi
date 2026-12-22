'use client';

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { campusGroupError, fetchCampusGroupMessages, sendCampusGroupMessage, subscribeCampusGroupRealtime, unsendCampusGroupMessage } from '@/lib/campusGroupService';
import { loadCachedGroupMessages, mergeCachedMessageList, readCachedGroupMessagesSync, saveCachedGroupMessages } from '@/lib/localChatStore';
import { getChatMediaSignedUrl, uploadChatMediaFile } from '@/lib/chatMediaService';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { hapticLight } from '@/lib/haptics';
import { detectCommunitySafetyViolation } from '@/lib/communitySafety';
import { generateClientMessageUuid } from '@/lib/chatEngine';
import { computeReadDelayMs, computeTypingDelayMs, generateQaGroupMemberReply } from '@/lib/qaLiveSimulation';
import { isGroupAutoArchived, saveCampusGroups, type CampusGroupRoom, type CampusOpenChatMessage } from '@/lib/campusGroups';
import type { TelegramChatAttachmentPayload } from '@/components/chat/TelegramAttachSheetModal';
import type { ChatLightboxItem } from '@/components/chat/ChatPhotoLightbox';
import type { UniversityName } from '@/types/komanavi';

type OpenChatUploadingPhoto = {
  id: string;
  roomId: string;
  previewUrl: string;
  previewUrls?: string[];
  progress: number;
  width?: number;
  height?: number;
  caption?: string;
  pendingMessageId?: string;
};

type OpenChatViewerMedia = { items: ChatLightboxItem[]; initialIndex: number };
type OpenChatAttachmentTab = 'gallery' | 'file' | 'location' | null;

type CampusGroupRoomContext = {
  activeRoom: CampusGroupRoom | null;
  myName: string;
  myFaculty: string;
  myYear: string;
  remoteUserId: string | null | undefined;
  isRemoteGroupUuid: (groupId: string) => boolean;
  onToast?: (message: string) => void;
  remoteGroups: CampusGroupRoom[];
  groups: CampusGroupRoom[];
  persistLocalOnly: (rooms: CampusGroupRoom[]) => void;
  isGroupAutoArchived: typeof isGroupAutoArchived;
  openChatReplyTarget: CampusOpenChatMessage | null;
  setOpenChatReplyTarget: Dispatch<SetStateAction<CampusOpenChatMessage | null>>;
  setTgAttachTab: Dispatch<SetStateAction<OpenChatAttachmentTab>>;
  canUseLocalDemoGroups: boolean;
  practice: boolean;
  generateQaGroupMemberReply: typeof generateQaGroupMemberReply;
  computeReadDelayMs: typeof computeReadDelayMs;
  computeTypingDelayMs: typeof computeTypingDelayMs;
  setQaTypingGroupPeers: Dispatch<SetStateAction<Record<string, string>>>;
  setLocalGroups: Dispatch<SetStateAction<CampusGroupRoom[]>>;
  uni: UniversityName;
  saveCampusGroups: typeof saveCampusGroups;
  getOpenChatReplyPreview: (target?: CampusOpenChatMessage | null) => string | undefined;
};

type UseCampusGroupRoomOptions = {
  activeRoomId: string | null;
  readRemoteUserId: string | null | undefined;
  currentRemoteRoomId: string | null;
  refreshKey: number;
  setRefreshKey: Dispatch<SetStateAction<number>>;
  setChatError: Dispatch<SetStateAction<string | null>>;
  setTgAttachTab: Dispatch<SetStateAction<OpenChatAttachmentTab>>;
  setOpenChatReplyTarget: Dispatch<SetStateAction<CampusOpenChatMessage | null>>;
  setOpenChatContextMenuMsgId: Dispatch<SetStateAction<string | null>>;
  setOpenChatViewerMedia: Dispatch<SetStateAction<OpenChatViewerMedia | null>>;
  setOpenChatMeetupPin: Dispatch<SetStateAction<{ label: string; lat: number; lng: number } | null>>;
  getRoomContext: () => CampusGroupRoomContext;
};

export function useCampusGroupRoom({
  activeRoomId,
  readRemoteUserId,
  currentRemoteRoomId,
  refreshKey,
  setRefreshKey,
  setChatError,
  setTgAttachTab,
  setOpenChatReplyTarget,
  setOpenChatContextMenuMsgId,
  setOpenChatViewerMedia,
  setOpenChatMeetupPin,
  getRoomContext,
}: UseCampusGroupRoomOptions) {
  const [remoteTypingPeers, setRemoteTypingPeers] = useState<Record<string, string>>({});
  const openChatSendTypingRef = useRef<((senderName: string, isTyping: boolean) => void) | null>(null);
  const [remoteMessages, setRemoteMessages] = useState<{ groupId: string; messages: CampusOpenChatMessage[] } | null>(null);
  const [remoteOptimisticMsgs, setRemoteOptimisticMsgs] = useState<Record<string, CampusOpenChatMessage[]>>({});
  const [openChatRecording, setOpenChatRecording] = useState(false);
  const [openChatRecordSec, setOpenChatRecordSec] = useState(0);
  const [openChatPlayingVoiceId, setOpenChatPlayingVoiceId] = useState<string | null>(null);
  const [openChatVoiceSpeed, setOpenChatVoiceSpeed] = useState<1 | 1.5>(1);
  const openChatMediaRecorderRef = useRef<MediaRecorder | null>(null);
  const openChatAudioChunksRef = useRef<BlobPart[]>([]);
  const openChatRecordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const openChatAudioElRef = useRef<HTMLAudioElement | null>(null);
  const openChatLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openChatLongPressTriggeredRef = useRef(false);
  const clearOpenChatLongPressTimer = useCallback(() => {
    if (openChatLongPressTimerRef.current) clearTimeout(openChatLongPressTimerRef.current);
  }, []);
  const [openChatUploadingPhotos, setOpenChatUploadingPhotos] = useState<
    Array<{ id: string; roomId: string; previewUrl: string; previewUrls?: string[]; progress: number; width?: number; height?: number; caption?: string; pendingMessageId?: string }>
  >([]);
  const activeOpenChatBlobUrlsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    setChatError(null);
    setTgAttachTab(null);
    setOpenChatReplyTarget(null);
    setOpenChatContextMenuMsgId(null);
    setOpenChatViewerMedia(null);
    setOpenChatMeetupPin(null);
    openChatAudioElRef.current?.pause();
    setOpenChatPlayingVoiceId(null);
  }, [
    activeRoomId,
    setChatError,
    setTgAttachTab,
    setOpenChatReplyTarget,
    setOpenChatContextMenuMsgId,
    setOpenChatViewerMedia,
    setOpenChatMeetupPin,
    setOpenChatPlayingVoiceId,
  ]);

  useEffect(() => {
    return () => {
      if (openChatRecordTimerRef.current) clearInterval(openChatRecordTimerRef.current);
      clearOpenChatLongPressTimer();
      openChatAudioElRef.current?.pause();
      if (openChatMediaRecorderRef.current && openChatMediaRecorderRef.current.state !== 'inactive') {
        openChatMediaRecorderRef.current.stop();
        openChatMediaRecorderRef.current.stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [clearOpenChatLongPressTimer]);

  const refreshGroupMessagesRef = useRef<((force?: boolean) => Promise<void>) | null>(null);
  const lastHandledRefreshKeyRef = useRef(refreshKey);

  useEffect(() => {
    if (!readRemoteUserId || !currentRemoteRoomId) {
      openChatSendTypingRef.current = null;
      refreshGroupMessagesRef.current = null;
      return;
    }
    const controller = new AbortController();
    const syncCachedMsgs = readCachedGroupMessagesSync(readRemoteUserId, currentRemoteRoomId);
    if (syncCachedMsgs.length > 0) {
      setRemoteMessages((prev) =>
        prev?.groupId === currentRemoteRoomId && prev.messages.length >= syncCachedMsgs.length
          ? prev
          : { groupId: currentRemoteRoomId, messages: syncCachedMsgs }
      );
    }
    void loadCachedGroupMessages(readRemoteUserId, currentRemoteRoomId).then((cachedMsgs) => {
      if (controller.signal.aborted || cachedMsgs.length === 0) return;
      setRemoteMessages((prev) => {
        if (prev?.groupId === currentRemoteRoomId) {
          const merged = mergeCachedMessageList(cachedMsgs, prev.messages);
          return { groupId: currentRemoteRoomId, messages: merged };
        }
        return { groupId: currentRemoteRoomId, messages: cachedMsgs };
      });
    });
    let loading = false;
    let queuedRefresh = false;
    const refresh = async (force = false) => {
      if (document.hidden && !force) return;
      if (loading) {
        queuedRefresh = true;
        return;
      }
      loading = true;
      try {
        const messages = await fetchCampusGroupMessages(currentRemoteRoomId, readRemoteUserId, controller.signal);
        if (!controller.signal.aborted) {
          setRemoteMessages((prev) => {
            const base = prev?.groupId === currentRemoteRoomId ? prev.messages : syncCachedMsgs;
            const merged = mergeCachedMessageList(base, messages);
            saveCachedGroupMessages(readRemoteUserId, currentRemoteRoomId, merged);
            return { groupId: currentRemoteRoomId, messages: merged };
          });
          setRemoteOptimisticMsgs((prev) => {
            const pendingList = prev[currentRemoteRoomId];
            if (!pendingList || pendingList.length === 0) return prev;
            const remaining = pendingList.filter(
              (p) =>
                p.deliveryStatus === 'failed' ||
                !messages.some((m) => m.id === p.id)
            );
            if (remaining.length === pendingList.length) return prev;
            const next = { ...prev };
            if (remaining.length === 0) delete next[currentRemoteRoomId];
            else next[currentRemoteRoomId] = remaining;
            return next;
          });
          setChatError(null);
        }
      } catch (error) {
        if (!controller.signal.aborted) setChatError(campusGroupError(error));
      } finally {
        loading = false;
        if (queuedRefresh && !controller.signal.aborted) {
          queuedRefresh = false;
          void refresh(true);
        }
      }
    };
    refreshGroupMessagesRef.current = refresh;
    void refresh(true);

    const rt = subscribeCampusGroupRealtime({
      groupId: currentRemoteRoomId,
      userId: readRemoteUserId,
      onMessagesChanged: (senderId, insertedMsg) => {
        if (insertedMsg) {
          setRemoteMessages((prev) => {
            const base = prev?.groupId === currentRemoteRoomId ? prev.messages : syncCachedMsgs;
            const merged = mergeCachedMessageList(base, [insertedMsg]);
            saveCachedGroupMessages(readRemoteUserId, currentRemoteRoomId, merged);
            return { groupId: currentRemoteRoomId, messages: merged };
          });
          setRemoteOptimisticMsgs((prev) => {
            const pendingList = prev[currentRemoteRoomId];
            if (!pendingList || pendingList.length === 0) return prev;
            const remaining = pendingList.filter((p) => p.id !== insertedMsg.id);
            if (remaining.length === pendingList.length) return prev;
            const next = { ...prev };
            if (remaining.length === 0) delete next[currentRemoteRoomId];
            else next[currentRemoteRoomId] = remaining;
            return next;
          });
          return;
        }
        if (senderId && senderId === readRemoteUserId) return;
        void refresh(true);
      },
      onMessageDeleted: (deletedMessageId) => {
        setRemoteMessages((prev) => {
          if (!prev || prev.groupId !== currentRemoteRoomId) return prev;
          const next = prev.messages.filter((m) => m.id !== deletedMessageId);
          if (next.length === prev.messages.length) return prev;
          saveCachedGroupMessages(readRemoteUserId, currentRemoteRoomId, next);
          return { groupId: currentRemoteRoomId, messages: next };
        });
        setRemoteOptimisticMsgs((prev) => {
          const list = prev[currentRemoteRoomId];
          if (!list || list.length === 0) return prev;
          const remaining = list.filter((m) => m.id !== deletedMessageId);
          if (remaining.length === list.length) return prev;
          const next = { ...prev };
          if (remaining.length === 0) delete next[currentRemoteRoomId];
          else next[currentRemoteRoomId] = remaining;
          return next;
        });
      },
      onGroupChanged: () => setRefreshKey((key) => key + 1),
      onTypingChange: (peerName, isTyping) => {
        setRemoteTypingPeers((prev) => {
          if (isTyping) {
            return prev[currentRemoteRoomId] === peerName ? prev : { ...prev, [currentRemoteRoomId]: peerName };
          }
          if (!(currentRemoteRoomId in prev)) return prev;
          const next = { ...prev };
          delete next[currentRemoteRoomId];
          return next;
        });
      },
    });
    openChatSendTypingRef.current = rt.sendTyping;

    const timer = window.setInterval(() => void refresh(false), 30_000);
    const onVisibility = () => {
      if (!document.hidden) void refresh(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      controller.abort();
      rt.unsubscribe();
      openChatSendTypingRef.current = null;
      refreshGroupMessagesRef.current = null;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [currentRemoteRoomId, readRemoteUserId, setChatError, setRefreshKey]);

  useEffect(() => {
    if (lastHandledRefreshKeyRef.current === refreshKey) return;
    lastHandledRefreshKeyRef.current = refreshKey;
    if (currentRemoteRoomId && refreshGroupMessagesRef.current) {
      void refreshGroupMessagesRef.current(true);
    }
  }, [currentRemoteRoomId, refreshKey]);

  useEffect(() => {
    const nextUrls = new Set(openChatUploadingPhotos.flatMap((p) => [p.previewUrl, ...(p.previewUrls ?? [])]));
    activeOpenChatBlobUrlsRef.current.forEach((prevUrl) => {
      if (!nextUrls.has(prevUrl) && prevUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(prevUrl);
        } catch {
          // ignore
        }
      }
    });
    activeOpenChatBlobUrlsRef.current = nextUrls;
  }, [openChatUploadingPhotos]);
  useEffect(() => {
    return () => {
      activeOpenChatBlobUrlsRef.current.forEach((url) => {
        if (url.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(url);
          } catch {
            // ignore
          }
        }
      });
      activeOpenChatBlobUrlsRef.current.clear();
    };
  }, []);

  const appendRichOpenChatMessage = (
    room: CampusGroupRoom,
    msgFields: Omit<CampusOpenChatMessage, 'id' | 'senderName' | 'senderMeta' | 'time' | 'createdAtIso' | 'isMe'> & { id?: string }
  ): Promise<boolean> => {
    const { myName, myFaculty, myYear, remoteUserId, isRemoteGroupUuid, onToast, remoteGroups, groups, persistLocalOnly } = getRoomContext();
    const sender = myName.trim() || room.myClubProfile?.nickname || 'あなた';
    const nowIso = new Date().toISOString();
    const isRemote = Boolean(remoteUserId && isRemoteGroupUuid(room.id));
    const { id: clientId, ...restMsgFields } = msgFields;
    const msgId = clientId
      ? clientId
      : isRemote
        ? generateClientMessageUuid()
        : `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nextMessage: CampusOpenChatMessage = {
      id: msgId,
      senderName: sender,
      senderMeta: `${myFaculty || '在学生'} ${myYear || ''}`.trim(),
      time: 'たった今',
      createdAtIso: nowIso,
      isMe: true,
      deliveryStatus: isRemote ? 'sending' : 'sent',
      ...restMsgFields,
    };

    if (isRemote) {
      setRemoteOptimisticMsgs((prev) => ({
        ...prev,
        [room.id]: [...(prev[room.id] ?? []), nextMessage],
      }));
      return sendCampusGroupMessage({
        groupId: room.id,
        messageId: msgId,
        text: restMsgFields.text,
        extra: {
          mediaType: restMsgFields.mediaType,
          mediaUrl: restMsgFields.mediaUrl,
          ...(restMsgFields.mediaUrls ? { mediaUrls: restMsgFields.mediaUrls } : {}),
          mediaWidth: restMsgFields.mediaWidth,
          mediaHeight: restMsgFields.mediaHeight,
          fileName: restMsgFields.fileName,
          fileSize: restMsgFields.fileSize,
          mimeType: restMsgFields.mimeType,
          voiceDurationSec: restMsgFields.voiceDurationSec,
          replyToId: restMsgFields.replyToId,
          replyPreview: restMsgFields.replyPreview,
        },
      }).then((res) => {
        if (res.ok) {
          setChatError(null);
          const confirmedMsg: CampusOpenChatMessage = {
            ...nextMessage,
            senderId: remoteUserId ?? undefined,
            deliveryStatus: 'sent' as const,
          };
          setRemoteMessages((prev) => {
            const base =
              prev?.groupId === room.id
                ? prev.messages
                : readCachedGroupMessagesSync(readRemoteUserId, room.id);
            const merged = mergeCachedMessageList(base, [confirmedMsg]);
            saveCachedGroupMessages(readRemoteUserId, room.id, merged);
            return { groupId: room.id, messages: merged };
          });
          setRemoteOptimisticMsgs((prev) => {
            const list = prev[room.id];
            if (!list) return prev;
            const remaining = list.filter((m) => m.id !== msgId);
            if (remaining.length === list.length) return prev;
            const next = { ...prev };
            if (remaining.length === 0) delete next[room.id];
            else next[room.id] = remaining;
            return next;
          });
        } else {
          setRemoteOptimisticMsgs((prev) => {
            const list = prev[room.id];
            if (!list) return prev;
            return {
              ...prev,
              [room.id]: list.map((m) =>
                m.id === msgId ? { ...m, deliveryStatus: 'failed' as const } : m
              ),
            };
          });
          if (res.error) onToast?.(res.error);
        }
        return res.ok;
      });
    }

    if (remoteGroups.some((rg) => rg.id === room.id)) {
      setRemoteOptimisticMsgs((prev) => ({
        ...prev,
        [room.id]: [...(prev[room.id] ?? []), { ...nextMessage, deliveryStatus: 'sent' as const }],
      }));
      return Promise.resolve(true);
    }

    const next = groups.map((g) =>
      g.id === room.id
        ? {
            ...g,
            joined: true,
            messages: [...g.messages, nextMessage],
          }
        : g
    );
    persistLocalOnly(next);
    return Promise.resolve(true);
  };

  const handleUnsendOpenChatMessage = async (room: CampusGroupRoom, targetMsg: CampusOpenChatMessage): Promise<boolean> => {
    const { remoteUserId, isRemoteGroupUuid, onToast, groups, persistLocalOnly } = getRoomContext();
    if (!targetMsg.isMe || targetMsg.msgType === 'system' || targetMsg.deliveryStatus === 'sending') {
      return false;
    }
    if (remoteUserId && isRemoteGroupUuid(room.id)) {
      const prevRemote = remoteMessages?.groupId === room.id ? remoteMessages.messages : null;
      setRemoteMessages((prev) => {
        if (!prev || prev.groupId !== room.id) return prev;
        const next = prev.messages.filter((m) => m.id !== targetMsg.id);
        saveCachedGroupMessages(readRemoteUserId, room.id, next);
        return { groupId: room.id, messages: next };
      });
      setRemoteOptimisticMsgs((prev) => {
        const list = prev[room.id];
        if (!list || list.length === 0) return prev;
        const remaining = list.filter((m) => m.id !== targetMsg.id);
        const next = { ...prev };
        if (remaining.length === 0) delete next[room.id];
        else next[room.id] = remaining;
        return next;
      });
      if (targetMsg.deliveryStatus === 'failed') {
        onToast?.('メッセージの送信を取り消しました');
        return true;
      }
      const res = await unsendCampusGroupMessage({
        groupId: room.id,
        messageId: targetMsg.id,
        senderId: remoteUserId,
      });
      if (!res.ok) {
        if (prevRemote) {
          saveCachedGroupMessages(readRemoteUserId, room.id, prevRemote);
          setRemoteMessages({ groupId: room.id, messages: prevRemote });
        }
        onToast?.(res.error || 'メッセージの送信を取り消せませんでした');
        return false;
      }
      onToast?.('メッセージの送信を取り消しました');
      return true;
    }

    const next = groups.map((g) =>
      g.id === room.id
        ? { ...g, messages: g.messages.filter((m) => m.id !== targetMsg.id) }
        : g
    );
    persistLocalOnly(next);
    onToast?.('メッセージの送信を取り消しました');
    return true;
  };

  const handleRetryOpenChatMessage = (room: CampusGroupRoom, failedMsg: CampusOpenChatMessage) => {
    const { remoteUserId, isRemoteGroupUuid, onToast } = getRoomContext();
    if (!remoteUserId || !isRemoteGroupUuid(room.id)) return;
    setRemoteOptimisticMsgs((prev) => {
      const list = prev[room.id] ?? [];
      return {
        ...prev,
        [room.id]: list.map((m) =>
          m.id === failedMsg.id ? { ...m, deliveryStatus: 'sending' as const } : m
        ),
      };
    });
    void sendCampusGroupMessage({
      groupId: room.id,
      messageId: failedMsg.id,
      text: failedMsg.text,
      extra: {
        mediaType: failedMsg.mediaType,
        mediaUrl: failedMsg.mediaUrl,
        ...(failedMsg.mediaUrls ? { mediaUrls: failedMsg.mediaUrls } : {}),
        mediaWidth: failedMsg.mediaWidth,
        mediaHeight: failedMsg.mediaHeight,
        fileName: failedMsg.fileName,
        fileSize: failedMsg.fileSize,
        mimeType: failedMsg.mimeType,
        voiceDurationSec: failedMsg.voiceDurationSec,
        replyToId: failedMsg.replyToId,
        replyPreview: failedMsg.replyPreview,
      },
    }).then((res) => {
      if (res.ok) {
        setChatError(null);
        const confirmedMsg: CampusOpenChatMessage = {
          ...failedMsg,
          senderId: failedMsg.senderId ?? remoteUserId ?? undefined,
          deliveryStatus: 'sent' as const,
        };
        setRemoteMessages((prev) => {
          const base =
            prev?.groupId === room.id
              ? prev.messages
              : readCachedGroupMessagesSync(readRemoteUserId, room.id);
          const merged = mergeCachedMessageList(base, [confirmedMsg]);
          saveCachedGroupMessages(readRemoteUserId, room.id, merged);
          return { groupId: room.id, messages: merged };
        });
        setRemoteOptimisticMsgs((prev) => {
          const list = prev[room.id];
          if (!list) return prev;
          const remaining = list.filter((m) => m.id !== failedMsg.id);
          if (remaining.length === list.length) return prev;
          const next = { ...prev };
          if (remaining.length === 0) delete next[room.id];
          else next[room.id] = remaining;
          return next;
        });
      } else {
        setRemoteOptimisticMsgs((prev) => {
          const list = prev[room.id];
          if (!list) return prev;
          return {
            ...prev,
            [room.id]: list.map((m) =>
              m.id === failedMsg.id ? { ...m, deliveryStatus: 'failed' as const } : m
            ),
          };
        });
        if (res.error) onToast?.(res.error);
      }
    });
  };

  const handleSendOpenChat = (clean: string, clearIfUnchanged: () => void) => {
    const { activeRoom, isGroupAutoArchived, onToast, openChatReplyTarget, myName, setOpenChatReplyTarget, isRemoteGroupUuid, canUseLocalDemoGroups, practice, generateQaGroupMemberReply, computeReadDelayMs, computeTypingDelayMs, setQaTypingGroupPeers, setLocalGroups, uni, saveCampusGroups, getOpenChatReplyPreview } = getRoomContext();
    if (!activeRoom?.joined || isGroupAutoArchived(activeRoom) || !clean) return;
    const safety = detectCommunitySafetyViolation(clean);
    if (!safety.ok && safety.severity === 'block') {
      onToast?.(safety.message || '利用規約に反する表現のため送信できません');
      return;
    }
    const reply = openChatReplyTarget;
    const sender = myName.trim() || activeRoom.myClubProfile?.nickname || 'あなた';
    appendRichOpenChatMessage(activeRoom, {
      text: clean,
      replyToId: reply?.id,
      replyPreview: getOpenChatReplyPreview(reply),
    });
    setOpenChatReplyTarget(null);
    clearIfUnchanged();
    if (!isRemoteGroupUuid(activeRoom.id) && canUseLocalDemoGroups && !practice) {
      const targetRoomId = activeRoom.id;
      const roomMembers = activeRoom.members ?? activeRoom.memberNames.map((n) => ({ name: n.replace(/（.*$/, '').trim(), campusMeta: '在学生' }));
      const recentHistory = activeRoom.messages.slice(-5).map((m) => ({
        from: m.senderName,
        senderName: m.senderName,
        text: m.text,
      }));
      const sim1 = generateQaGroupMemberReply(roomMembers, sender, clean, recentHistory);
      const responder1 = sim1.senderName || 'はるか';
      const readMs = computeReadDelayMs(clean);
      const typingMs = computeTypingDelayMs(sim1.text);
      window.setTimeout(() => {
        setQaTypingGroupPeers((tPrev) => ({ ...tPrev, [targetRoomId]: responder1 }));
        window.setTimeout(() => {
          setQaTypingGroupPeers((tPrev) => {
            const next = { ...tPrev };
            delete next[targetRoomId];
            return next;
          });
          setLocalGroups((prev) => {
            const updated = prev.map((g) =>
              g.id === targetRoomId
                ? {
                    ...g,
                    messages: [
                      ...g.messages,
                      {
                        id: `msg_qa_${Date.now()}`,
                        senderName: responder1,
                        senderMeta: sim1.senderMeta || '在学生',
                        text: sim1.text,
                        time: 'たった今',
                        createdAtIso: new Date().toISOString(),
                      },
                    ],
                  }
                : g
            );
            if (!practice) saveCampusGroups(uni, updated, canUseLocalDemoGroups);
            return updated;
          });

          // ~35% chance a second AI member chimes in after reading responder1
          if (roomMembers.length >= 2 && Math.random() < 0.35) {
            const sim2 = generateQaGroupMemberReply(roomMembers, sender, sim1.text, [
              ...recentHistory,
              { from: responder1, senderName: responder1, text: sim1.text },
            ]);
            const responder2 = sim2.senderName || 'けんた';
            if (responder2 !== responder1) {
              const gap2 = 900 + Math.round(Math.random() * 1100);
              const typeMs2 = computeTypingDelayMs(sim2.text);
              window.setTimeout(() => {
                setQaTypingGroupPeers((tPrev) => ({ ...tPrev, [targetRoomId]: responder2 }));
                window.setTimeout(() => {
                  setQaTypingGroupPeers((tPrev) => {
                    const next = { ...tPrev };
                    delete next[targetRoomId];
                    return next;
                  });
                  setLocalGroups((prev) => {
                    const updated = prev.map((g) =>
                      g.id === targetRoomId
                        ? {
                            ...g,
                            messages: [
                              ...g.messages,
                              {
                                id: `msg_qa2_${Date.now()}`,
                                senderName: responder2,
                                senderMeta: sim2.senderMeta || '在学生',
                                text: sim2.text,
                                time: 'たった今',
                                createdAtIso: new Date().toISOString(),
                              },
                            ],
                          }
                        : g
                    );
                    if (!practice) saveCampusGroups(uni, updated, canUseLocalDemoGroups);
                    return updated;
                  });
                }, typeMs2);
              }, gap2);
            }
          }
        }, typingMs);
      }, readMs);
    }
  };

  const handleSendOpenChatAttachment = (payload: TelegramChatAttachmentPayload): Promise<boolean> => {
    const { activeRoom, isGroupAutoArchived, openChatReplyTarget, setOpenChatReplyTarget, setTgAttachTab, getOpenChatReplyPreview } = getRoomContext();
    if (!activeRoom?.joined || isGroupAutoArchived(activeRoom)) return Promise.resolve(false);
    const reply = openChatReplyTarget;
    const sendDone = appendRichOpenChatMessage(activeRoom, {
      ...(payload.clientMessageId ? { id: payload.clientMessageId } : {}),
      text: payload.text,
      mediaType: payload.mediaType,
      mediaUrl: payload.mediaUrl,
      ...(payload.mediaUrls ? { mediaUrls: payload.mediaUrls } : {}),
      mediaWidth: payload.mediaWidth,
      mediaHeight: payload.mediaHeight,
      fileName: payload.fileName,
      fileSize: payload.fileSize,
      mimeType: payload.mimeType,
      voiceDurationSec: payload.voiceDurationSec,
      replyToId: reply?.id,
      replyPreview: getOpenChatReplyPreview(reply),
    });
    setOpenChatReplyTarget(null);
    setTgAttachTab(null);
    return sendDone;
  };

  const startOpenChatVoiceRecording = async () => {
    if (!FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures) return;
    void hapticLight();
    setOpenChatRecording(true);
    setOpenChatRecordSec(0);
    openChatAudioChunksRef.current = [];
    if (openChatRecordTimerRef.current) clearInterval(openChatRecordTimerRef.current);
    openChatRecordTimerRef.current = setInterval(() => {
      setOpenChatRecordSec((s) => s + 1);
    }, 1000);
    try {
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const rec = new MediaRecorder(stream);
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) openChatAudioChunksRef.current.push(ev.data);
        };
        rec.start();
        openChatMediaRecorderRef.current = rec;
      }
    } catch {
      // Safe timer-only fallback if browser mic permission is unavailable
    }
  };

  const stopOpenChatVoiceRecording = async (send: boolean) => {
    const { activeRoom, remoteUserId, onToast } = getRoomContext();
    if (openChatRecordTimerRef.current) {
      clearInterval(openChatRecordTimerRef.current);
      openChatRecordTimerRef.current = null;
    }
    const dur = Math.max(1, openChatRecordSec);
    setOpenChatRecording(false);
    setOpenChatRecordSec(0);

    const rec = openChatMediaRecorderRef.current;
    openChatMediaRecorderRef.current = null;
    if (rec && rec.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        rec.onstop = () => resolve();
        rec.stop();
        rec.stream.getTracks().forEach((t) => t.stop());
      });
    }

    if (!send || !activeRoom) return;
    const blob =
      openChatAudioChunksRef.current.length > 0
        ? new Blob(openChatAudioChunksRef.current, { type: 'audio/webm' })
        : null;
    let mediaUrl: string | undefined;
    if (blob) {
      const up = await uploadChatMediaFile({
        threadId: `group_${activeRoom.id}`,
        userId: remoteUserId,
        file: blob,
        fileName: `voice_${Date.now()}.webm`,
        mimeType: 'audio/webm',
      });
      if (!up.ok || !up.path) {
        onToast?.(up.error ?? '音声アップロードに失敗しました');
        return;
      }
      mediaUrl = up.path;
    }
    handleSendOpenChatAttachment({
      text: `ボイスメッセージ (${dur}秒)`,
      mediaType: 'voice',
      mediaUrl,
      voiceDurationSec: dur,
    });
  };

  const toggleOpenChatVoicePlay = async (msg: CampusOpenChatMessage) => {
    const { remoteUserId } = getRoomContext();
    if (openChatPlayingVoiceId === msg.id) {
      openChatAudioElRef.current?.pause();
      setOpenChatPlayingVoiceId(null);
      return;
    }
    openChatAudioElRef.current?.pause();
    setOpenChatPlayingVoiceId(msg.id);
    if (msg.mediaUrl) {
      const url = await getChatMediaSignedUrl(msg.mediaUrl);
      const audio = new Audio(url);
      audio.playbackRate = openChatVoiceSpeed;
      audio.onended = () => setOpenChatPlayingVoiceId(null);
      openChatAudioElRef.current = audio;
      void audio.play().catch(() => setOpenChatPlayingVoiceId(null));
    } else {
      window.setTimeout(
        () => setOpenChatPlayingVoiceId((cur) => (cur === msg.id ? null : cur)),
        (msg.voiceDurationSec ?? 3) * 1000
      );
    }
  };

  return {
    remoteTypingPeers,
    remoteMessages,
    setRemoteMessages,
    remoteOptimisticMsgs,
    setRemoteOptimisticMsgs,
    openChatSendTypingRef,
    openChatRecording,
    openChatRecordSec,
    openChatPlayingVoiceId,
    setOpenChatPlayingVoiceId,
    openChatVoiceSpeed,
    setOpenChatVoiceSpeed,
    openChatAudioElRef,
    openChatLongPressTimerRef,
    openChatLongPressTriggeredRef,
    openChatUploadingPhotos,
    setOpenChatUploadingPhotos,
    appendRichOpenChatMessage,
    handleRetryOpenChatMessage,
    handleUnsendOpenChatMessage,
    handleSendOpenChat,
    handleSendOpenChatAttachment,
    startOpenChatVoiceRecording,
    stopOpenChatVoiceRecording,
    toggleOpenChatVoicePlay,
  };
}
