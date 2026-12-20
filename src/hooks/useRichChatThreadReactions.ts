'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, MouseEvent, SetStateAction } from 'react';
import { normalizeReactionEmoji } from '@/components/RichChatMessageItem';
import type { UnifiedChatMessage, RichChatThreadViewProps } from '@/components/RichChatThreadView';
import { triggerLightHaptic } from '@/lib/native';
import { readCachedJson, writeCachedJson } from '@/lib/localJsonCache';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export interface UseRichChatThreadReactionsOptions {
  threadId: string;
  userId?: string | null;
  storageKey: string;
  fallbackStorageKey: string;
  doubleTapReaction: string;
  contextMenuMsgId: string | null;
  setContextMenuMsgId: Dispatch<SetStateAction<string | null>>;
  setLocalMessages: Dispatch<SetStateAction<UnifiedChatMessage[]>>;
  onUpdateMessage?: RichChatThreadViewProps['onUpdateMessage'];
}

export interface RichChatThreadReactions {
  serverReactionCounts: Record<string, Record<string, number>>;
  myReactions: Record<string, string>;
  refreshThreadReactions: () => Promise<void>;
  toggleReaction: (msgId: string, emojiRaw: string) => void;
  handleBubblePointerDown: (msgId: string) => void;
  handleBubblePointerUp: () => void;
  handleBubbleTap: (msg: UnifiedChatMessage, event?: MouseEvent) => void;
}

/** Owns message reaction state, persistence, server sync, and bubble reaction gestures. */
export function useRichChatThreadReactions({
  threadId,
  userId,
  storageKey,
  fallbackStorageKey,
  doubleTapReaction,
  contextMenuMsgId,
  setContextMenuMsgId,
  setLocalMessages,
  onUpdateMessage,
}: UseRichChatThreadReactionsOptions): RichChatThreadReactions {
  const [serverReactionCounts, setServerReactionCounts] = useState<Record<string, Record<string, number>>>({});
  const [myReactions, setMyReactions] = useState<Record<string, string>>(() => {
    const scoped = readCachedJson<Record<string, string> | null>(storageKey, null);
    if (scoped && Object.keys(scoped).length > 0) return scoped;
    return readCachedJson<Record<string, string>>(fallbackStorageKey, {});
  });

  const refreshThreadReactions = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase || !userId || !/^[0-9a-f-]{36}$/i.test(userId) || !threadId) return;
    const { data, error } = await supabase
      .from('message_reactions')
      .select('user_id, message_id, emoji')
      .eq('thread_id', threadId);
    if (error || !data) return;

    const countsByMsg: Record<string, Record<string, number>> = {};
    const mine: Record<string, string> = {};
    for (const reaction of data as Array<{
      user_id?: string | null;
      message_id?: string | null;
      emoji?: string | null;
    }>) {
      const messageId = reaction.message_id ? String(reaction.message_id) : '';
      const emoji = reaction.emoji ? String(reaction.emoji) : '';
      if (!messageId || !emoji) continue;
      if (!countsByMsg[messageId]) countsByMsg[messageId] = {};
      countsByMsg[messageId][emoji] = (countsByMsg[messageId][emoji] ?? 0) + 1;
      if (reaction.user_id === userId) mine[messageId] = emoji;
    }

    setServerReactionCounts(countsByMsg);
    setMyReactions((previous) => {
      const merged = { ...previous, ...mine };
      writeCachedJson(storageKey, merged, { debounceMs: 250 });
      return merged;
    });
  }, [threadId, userId, storageKey]);

  useEffect(() => {
    setServerReactionCounts({});
    void refreshThreadReactions();
  }, [refreshThreadReactions]);

  useEffect(() => {
    const scoped = readCachedJson<Record<string, string> | null>(storageKey, null);
    if (scoped && Object.keys(scoped).length > 0) {
      setMyReactions(scoped);
      return;
    }
    setMyReactions(readCachedJson<Record<string, string>>(fallbackStorageKey, {}));
  }, [threadId, storageKey, fallbackStorageKey]);

  const toggleReaction = (msgId: string, emojiRaw: string) => {
    const emoji = normalizeReactionEmoji(emojiRaw);
    void triggerLightHaptic();
    const previousMineRaw = myReactions[msgId];
    const previousMine = previousMineRaw ? normalizeReactionEmoji(previousMineRaw) : undefined;
    const nextMineMap = { ...myReactions };
    if (previousMine === emoji) {
      delete nextMineMap[msgId];
    } else {
      nextMineMap[msgId] = emoji;
    }
    setMyReactions(nextMineMap);
    writeCachedJson(storageKey, nextMineMap, { debounceMs: 250 });

    if (isSupabaseConfigured && supabase && userId && /^[0-9a-f-]{36}$/i.test(userId) && threadId) {
      if (previousMine === emoji) {
        void supabase
          .from('message_reactions')
          .delete()
          .eq('user_id', userId)
          .eq('thread_id', threadId)
          .eq('message_id', msgId);
      } else {
        void supabase.from('message_reactions').upsert({
          user_id: userId,
          thread_id: threadId,
          message_id: msgId,
          emoji,
          updated_at: new Date().toISOString(),
        });
      }
    }

    setServerReactionCounts((previous) => {
      const next = { ...previous };
      const messageReactions = { ...(next[msgId] ?? {}) };
      if (previousMineRaw && messageReactions[previousMineRaw]) {
        const decremented = messageReactions[previousMineRaw] - 1;
        if (decremented <= 0) delete messageReactions[previousMineRaw];
        else messageReactions[previousMineRaw] = decremented;
      } else if (previousMine && messageReactions[previousMine]) {
        const decremented = messageReactions[previousMine] - 1;
        if (decremented <= 0) delete messageReactions[previousMine];
        else messageReactions[previousMine] = decremented;
      }
      if (previousMine !== emoji) {
        messageReactions[emoji] = (messageReactions[emoji] ?? 0) + 1;
      }
      next[msgId] = messageReactions;
      return next;
    });

    setLocalMessages((previous) =>
      previous.map((message) => {
        if (message.id !== msgId) return message;
        const nextReactions = { ...(message.reactions ?? {}) };
        if (previousMineRaw && nextReactions[previousMineRaw]) {
          const decremented = nextReactions[previousMineRaw] - 1;
          if (decremented <= 0) delete nextReactions[previousMineRaw];
          else nextReactions[previousMineRaw] = decremented;
        } else if (previousMine && nextReactions[previousMine]) {
          const decremented = nextReactions[previousMine] - 1;
          if (decremented <= 0) delete nextReactions[previousMine];
          else nextReactions[previousMine] = decremented;
        }
        if (previousMine !== emoji) {
          nextReactions[emoji] = (nextReactions[emoji] ?? 0) + 1;
        }
        const nextMyReaction = previousMine === emoji ? undefined : emoji;
        onUpdateMessage?.(msgId, { reactions: nextReactions, myReaction: nextMyReaction });
        return { ...message, reactions: nextReactions, myReaction: nextMyReaction };
      })
    );
    setContextMenuMsgId(null);
  };

  const lastTapRef = useRef<{ id: string; at: number } | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);

  const handleBubblePointerDown = (msgId: string) => {
    longPressTriggeredRef.current = false;
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = setTimeout(() => {
      longPressTriggeredRef.current = true;
      void triggerLightHaptic();
      setContextMenuMsgId(msgId);
    }, 450);
  };

  const handleBubblePointerUp = () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const handleBubbleTap = (message: UnifiedChatMessage, event?: MouseEvent) => {
    if (longPressTriggeredRef.current) {
      event?.stopPropagation();
      longPressTriggeredRef.current = false;
      return;
    }
    if (contextMenuMsgId) {
      event?.stopPropagation();
      setContextMenuMsgId(null);
      return;
    }
    const now = Date.now();
    if (lastTapRef.current && lastTapRef.current.id === message.id && now - lastTapRef.current.at < 280) {
      toggleReaction(message.id, doubleTapReaction);
      lastTapRef.current = null;
      return;
    }
    lastTapRef.current = { id: message.id, at: now };
  };

  return {
    serverReactionCounts,
    myReactions,
    refreshThreadReactions,
    toggleReaction,
    handleBubblePointerDown,
    handleBubblePointerUp,
    handleBubbleTap,
  };
}
