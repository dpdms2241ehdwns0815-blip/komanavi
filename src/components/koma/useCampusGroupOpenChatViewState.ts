'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type { ChatLightboxItem } from '@/components/chat/ChatPhotoLightbox';
import {
  resolveChatMediaDisplayUrl,
  useResolvedChatMediaState,
} from '@/hooks/useResolvedChatMediaUrls';
import { DEFAULT_GROUP_CHAT_BACKGROUND, getChatWallpaperSystemColors, loadChatWallpaper } from '@/lib/chatWallpaper';
import { prewarmPrivateChatThumbsFromDisk } from '@/lib/media/mediaUploadClient';
import { sortMessagesChronologically } from '@/lib/threadSort';
import { useChatFloatingDate } from '@/lib/useChatFloatingDate';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import { getChatMediaSignedUrl } from '@/lib/chatMediaService';
import { hapticLight } from '@/lib/haptics';
import { supabase } from '@/lib/supabase';
import {
  type CampusGroupRoom,
  type CampusOpenChatMessage,
  type ClubExtrasData,
} from '@/lib/campusGroups';
import type { KomaAvatarPeerHint } from '@/components/koma/komaShared';
import type { RemoteGroupMessagesSetter } from './useCampusGroupDataLifecycle';
import { useCampusGroupOpenChatTimeline } from './useCampusGroupOpenChatTimeline';
import type { UniversityName } from '@/types/komanavi';

interface UseCampusGroupOpenChatViewStateProps {
  activeRoomId: string | null;
  activeRoom: CampusGroupRoom | null;
  chatNowMs: number;
  chatSearchQuery: string;
  groups: CampusGroupRoom[];
  isClubManager: (room: CampusGroupRoom | null) => boolean;
  isRemoteGroupUuid: (groupId: string) => boolean;
  onRoomRead?: (groupId: string, latestIso?: string) => void;
  onToast?: (msg: string) => void;
  openChatViewerMedia: { items: ChatLightboxItem[]; initialIndex: number } | null;
  setOpenChatViewerMedia: Dispatch<SetStateAction<{ items: ChatLightboxItem[]; initialIndex: number } | null>>;
  pinnedOpenChatMsgIdsRef: MutableRefObject<Record<string, string>>;
  persistLocalOnly: (rooms: CampusGroupRoom[]) => void;
  practice: boolean;
  qaTypingGroupPeers: Record<string, string>;
  remoteTypingPeers: Record<string, string>;
  remoteUserId?: string | null;
  setOpenChatContextMenuMsgId: Dispatch<SetStateAction<string | null>>;
  setRemoteMessages: RemoteGroupMessagesSetter;
  uni: UniversityName;
  updateClubExtras: (
    groupId: string,
    updater: (prev: ClubExtrasData, room: CampusGroupRoom) => ClubExtrasData
  ) => void;
  userId?: string | null;
}
export const getOpenChatReplyPreview = (target?: CampusOpenChatMessage | null): string | undefined => {
    if (!target) return undefined;
    const cleanText = target.text?.trim();
    if (cleanText && cleanText !== 'メディアを送信しました') return cleanText;
    if (target.fileName) return `[ファイル] ${target.fileName}`;
    if (target.mediaType === 'image') return '写真への返信';
    if (target.mediaType === 'video') return '動画への返信';
    if (target.mediaType === 'voice' || target.mediaType === 'audio') return 'ボイスメッセージ';
    if (target.mediaType === 'file') return '添付ファイル';
    return undefined;
  };

export function useCampusGroupOpenChatViewState({
  activeRoomId,
  activeRoom,
  chatNowMs,
  chatSearchQuery,
  groups,
  isClubManager,
  isRemoteGroupUuid,
  onRoomRead,
  onToast,
  openChatViewerMedia,
  setOpenChatViewerMedia,
  pinnedOpenChatMsgIdsRef,
  persistLocalOnly,
  practice,
  qaTypingGroupPeers,
  remoteTypingPeers,
  remoteUserId,
  setOpenChatContextMenuMsgId,
  setRemoteMessages,
  uni,
  updateClubExtras,
  userId,
}: UseCampusGroupOpenChatViewStateProps) {
  const activeRoomPeerHints = useMemo<KomaAvatarPeerHint[]>(() => {
    if (!activeRoom) return [];
    const hints: KomaAvatarPeerHint[] = [];
    if (activeRoom.hostUserId || activeRoom.hostAvatarUrl || typeof activeRoom.hostDoodleIdx === 'number') {
      hints.push({
        id: activeRoom.hostUserId,
        name: activeRoom.hostName,
        doodleIdx: activeRoom.hostDoodleIdx,
        avatarUrl: activeRoom.hostAvatarUrl,
      });
    }
    for (const member of activeRoom.members ?? []) {
      hints.push({
        id: member.id,
        name: member.name,
        doodleIdx: member.doodleIdx,
        avatarUrl: member.avatarUrl,
      });
    }
    for (const msg of activeRoom.messages) {
      if (msg.msgType !== 'system' && (msg.senderAvatarUrl || typeof msg.senderDoodleIdx === 'number')) {
        hints.push({
          id: msg.senderId,
          name: msg.senderName,
          doodleIdx: msg.senderDoodleIdx,
          avatarUrl: msg.senderAvatarUrl,
        });
      }
    }
    return hints;
  }, [activeRoom]);

  const activeRoomKey = activeRoom?.id ?? null;
  const activeRoomSortedMessages = useMemo(
    () =>
      activeRoom
        ? sortMessagesChronologically(
            activeRoom.messages.filter((m) => m.msgType !== 'bot_welcome'),
            chatNowMs
          )
        : [],
    [activeRoom, chatNowMs]
  );
  const openChatMediaRefsKey = useMemo(() => {
    const refs: string[] = [];
    for (const m of activeRoomSortedMessages) {
      if (m.mediaUrl) refs.push(m.mediaUrl);
      if (m.mediaUrls) {
        for (const u of m.mediaUrls) {
          if (u) refs.push(u);
        }
      }
    }
    return refs.join('\0');
  }, [activeRoomSortedMessages]);
  const openChatMediaRefs = useMemo(
    () => (openChatMediaRefsKey ? openChatMediaRefsKey.split('\0') : []),
    [openChatMediaRefsKey]
  );
  const {
    resolvedMap: resolvedOpenChatMediaMap,
    progressMap: openChatMediaProgressMap,
    failedMap: openChatMediaFailedMap,
    retryRef: retryOpenChatMediaRef,
  } = useResolvedChatMediaState(openChatMediaRefs, { userId: remoteUserId });
  useEffect(() => {
    if (!remoteUserId || openChatMediaRefs.length === 0) return;
    void prewarmPrivateChatThumbsFromDisk(openChatMediaRefs, remoteUserId);
  }, [openChatMediaRefs, remoteUserId]);
  const activeRoomTailMsg = activeRoomSortedMessages[activeRoomSortedMessages.length - 1] ?? null;
  const activeRoomTailId = activeRoomTailMsg?.id ?? null;
  const activeRoomTailIsMe = Boolean(activeRoomTailMsg?.isMe);
  const activeRoomTailIsSystem =
    activeRoomTailMsg?.msgType === 'system' ||
    activeRoomTailMsg?.senderName === 'システム' ||
    activeRoomTailMsg?.senderName === '安全チェックイン';

  const openChatTypingPeer =
    (activeRoomKey ? qaTypingGroupPeers[activeRoomKey] || remoteTypingPeers[activeRoomKey] : undefined) || null;
  const {
    chatEndRef,
    chatScrollRef,
    isOpenChatNearBottom,
    isOpenChatNearBottomRef,
    jumpOpenChatSearchMatch,
    openChatEffectiveLimit,
    openChatEntryPinToBottomRef,
    openChatHighlightedMsgId,
    openChatLastUserScrollGestureAtRef,
    openChatMsgRefs,
    openChatNewCount,
    openChatPrependAnchorRef,
    openChatPrevTailMsgIdRef,
    openChatProgrammaticScrollUntilRef,
    openChatSearchIdx,
    openChatSearchMatchIds,
    openChatSearchMatchSet,
    openChatTouchStartYRef,
    openChatUserScrolledUpRef,
    openChatUserTouchActiveRef,
    openChatVisibleLimit,
    repinOpenChatBottomIfPinned,
    scrollOpenChatToBottom,
    scrollToOpenChatMessage,
    setIsOpenChatNearBottom,
    setOpenChatNewCount,
    setOpenChatVisibleLimit,
  } = useCampusGroupOpenChatTimeline({
    activeRoomId,
    activeRoomKey,
    activeRoomSortedMessages,
    activeRoomTailId,
    activeRoomTailIsMe,
    activeRoomTailIsSystem,
    chatSearchQuery,
    openChatTypingPeer,
  });
  const {
    floatingDateLabel,
    floatingDateVisible,
    handleChatScroll,
    handleChatTouchMove,
  } = useChatFloatingDate(chatScrollRef, `${activeRoomKey ?? ''}::${chatSearchQuery}`);
  const [activeRoomWallpaper, setActiveRoomWallpaper] = useState<string | null>(null);
  const roomWallpaperInputRef = useRef<HTMLInputElement | null>(null);
  const wallpaperScope = (userId || 'local').replace(/[^a-zA-Z0-9_-]/g, '_');

  useEffect(() => {
    if (!activeRoomKey) {
      setActiveRoomWallpaper(null);
      return;
    }
    setActiveRoomWallpaper(loadChatWallpaper(wallpaperScope, activeRoomKey));
  }, [activeRoomKey, wallpaperScope]);

  const roomWallpaperSystemColors = getChatWallpaperSystemColors(activeRoomWallpaper ?? DEFAULT_GROUP_CHAT_BACKGROUND);
  useSystemBarOverride(
    Boolean(activeRoomKey),
    roomWallpaperSystemColors,
    {
      topColor: activeRoomWallpaper ? '#1C202B' : '#181C26',
      bottomColor: activeRoomWallpaper ? '#1C202B' : '#181C26',
    }
  );
  useSystemBarOverride(
    Boolean(openChatViewerMedia),
    { topColor: '#191F28', bottomColor: '#191F28', dark: true }
  );

  const openOpenChatMediaBubble = async (msg: CampusOpenChatMessage, initialIndex = 0) => {
    void hapticLight();
    const refs =
      msg.mediaUrls && msg.mediaUrls.length >= 2
        ? msg.mediaUrls
        : msg.mediaUrl
          ? [msg.mediaUrl]
          : [];
    if (refs.length === 0) return;
    const items: ChatLightboxItem[] = await Promise.all(
      refs.map(async (ref, idx) => {
        const cached = resolveChatMediaDisplayUrl(ref, resolvedOpenChatMediaMap);
        const url = cached || (await getChatMediaSignedUrl(ref, { userId: remoteUserId }));
        return {
          url,
          fileName: refs.length > 1 ? `${msg.fileName || '写真'} (${idx + 1}/${refs.length})` : msg.fileName,
          senderName: msg.senderName,
          timestampLabel: msg.createdAtIso || msg.time,
        };
      })
    );
    setOpenChatViewerMedia({
      items,
      initialIndex: Math.max(0, Math.min(items.length - 1, initialIndex)),
    });
  };

  const toggleOpenChatReaction = (msgId: string, emoji: string) => {
    if (!activeRoom || !activeRoom.joined) return;
    void hapticLight();
    const target = activeRoom.messages.find((m) => m.id === msgId);
    if (!target) return;
    const prevMine = target.myReaction;
    const baseReactions = { ...(target.reactions ?? {}) };
    if (prevMine) {
      const dec = (baseReactions[prevMine] ?? 1) - 1;
      if (dec <= 0) delete baseReactions[prevMine];
      else baseReactions[prevMine] = dec;
    }
    let nextMine: string | undefined;
    if (prevMine !== emoji) {
      baseReactions[emoji] = (baseReactions[emoji] ?? 0) + 1;
      nextMine = emoji;
    }
    const patchMsg = (m: CampusOpenChatMessage): CampusOpenChatMessage =>
      m.id === msgId ? { ...m, reactions: baseReactions, myReaction: nextMine } : m;

    if (isRemoteGroupUuid(activeRoom.id)) {
      if (remoteUserId && supabase) {
        if (nextMine) {
          void supabase
            .from('message_reactions')
            .upsert({
              user_id: remoteUserId,
              thread_id: activeRoom.id,
              message_id: msgId,
              emoji: nextMine,
              updated_at: new Date().toISOString(),
            })
            .then(({ error }) => {
              if (error) onToast?.('リアクションの保存に失敗しました');
            });
        } else {
          void supabase
            .from('message_reactions')
            .delete()
            .eq('user_id', remoteUserId)
            .eq('thread_id', activeRoom.id)
            .eq('message_id', msgId)
            .then(({ error }) => {
              if (error) onToast?.('リアクションの削除に失敗しました');
            });
        }
      }
      updateClubExtras(activeRoom.id, (prev) => ({
        ...prev,
        extraMessages: (prev.extraMessages ?? []).map(patchMsg),
      }));
      setRemoteMessages((prev) =>
        prev && prev.groupId === activeRoom.id
          ? { ...prev, messages: prev.messages.map(patchMsg) }
          : prev
      );
    } else {
      const next = groups.map((g) =>
        g.id === activeRoom.id ? { ...g, messages: g.messages.map(patchMsg) } : g
      );
      persistLocalOnly(next);
    }
    setOpenChatContextMenuMsgId(null);
  };

  useEffect(() => {
    if (!activeRoom || !activeRoom.joined) return;
    const latestMsg = activeRoom.messages[activeRoom.messages.length - 1];
    onRoomRead?.(activeRoom.id, latestMsg?.createdAtIso || new Date().toISOString());
  }, [activeRoom, onRoomRead]);

  const pinOpenChatMessageAsAnnouncement = (msg: CampusOpenChatMessage) => {
    if (!activeRoom) return;
    if (!isClubManager(activeRoom)) {
      setOpenChatContextMenuMsgId(null);
      onToast?.('お知らせの固定はマネージャーのみ行えます');
      return;
    }
    const cleanNotice = (
      (msg.text && msg.text !== 'メディアを送信しました' ? msg.text : getOpenChatReplyPreview(msg)) ||
      'お知らせ'
    ).slice(0, 200);
    pinnedOpenChatMsgIdsRef.current = {
      ...pinnedOpenChatMsgIdsRef.current,
      [activeRoom.id]: msg.id,
    };
    try {
      window.localStorage.setItem(
        'komanavi_openchat_pin_msg_ids_v1',
        JSON.stringify(pinnedOpenChatMsgIdsRef.current)
      );
    } catch {
      // Ignore storage write errors
    }
    updateClubExtras(activeRoom.id, (prev) => ({
      ...prev,
      pinnedAnnouncement: cleanNotice,
      pinnedMessageId: msg.id,
    }));
    setOpenChatContextMenuMsgId(null);
  };
  return {
    activeRoomPeerHints,
    activeRoomSortedMessages,
    activeRoomWallpaper,
    chatEndRef,
    chatScrollRef,
    floatingDateLabel,
    floatingDateVisible,
    handleChatScroll,
    handleChatTouchMove,
    isOpenChatNearBottom,
    isOpenChatNearBottomRef,
    jumpOpenChatSearchMatch,
    openChatEffectiveLimit,
    openChatEntryPinToBottomRef,
    openChatHighlightedMsgId,
    openChatLastUserScrollGestureAtRef,
    openChatMediaFailedMap,
    openChatMediaProgressMap,
    openChatMsgRefs,
    openChatNewCount,
    openChatPrependAnchorRef,
    openChatPrevTailMsgIdRef,
    openChatProgrammaticScrollUntilRef,
    openChatSearchIdx,
    openChatSearchMatchIds,
    openChatSearchMatchSet,
    openChatTouchStartYRef,
    openChatTypingPeer,
    openChatUserScrolledUpRef,
    openChatUserTouchActiveRef,
    openChatVisibleLimit,
    openOpenChatMediaBubble,
    pinOpenChatMessageAsAnnouncement,
    pinnedOpenChatMsgIdsRef,
    repinOpenChatBottomIfPinned,
    resolvedOpenChatMediaMap,
    retryOpenChatMediaRef,
    roomWallpaperInputRef,
    scrollOpenChatToBottom,
    scrollToOpenChatMessage,
    setActiveRoomWallpaper,
    setIsOpenChatNearBottom,
    setOpenChatNewCount,
    setOpenChatVisibleLimit,
    toggleOpenChatReaction,
    wallpaperScope,
  };
}
