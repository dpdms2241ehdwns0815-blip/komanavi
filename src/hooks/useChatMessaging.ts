'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { shouldPreserveQaDemoData } from '@/data/seedCore';
import { generateClientMessageUuid } from '@/lib/chatEngine';
import { createRemoteChatRoom, fetchRemoteDmRoomMessages, fetchRemoteRoomPeerReadAtMs, getUniversityId, sendRemoteDmMessage, subscribeRemoteDmRoomMessages } from '@/lib/komanaviService';
import { markLiveOneTimePhotoOpenedRemote, sendLiveKomaMessageRemote } from '@/lib/liveSocialService';
import { dedupeOneTimeSystemMessages } from '@/lib/localChatMerge';
import { setActiveForegroundChatRoom } from '@/lib/pushNavigation';
import { computeReadDelayMs, computeTypingDelayMs, generateQaDmReply, generateQaKomaReply } from '@/lib/qaLiveSimulation';
import { sortMessagesChronologically } from '@/lib/threadSort';
import { isMandatoryUniversityNoticeThread } from '@/lib/universityNoticeService';
import type { ChatMessage } from '@/types/komanavi';
import type { UseChatAndKomaActionsParams } from './useChatAndKomaActions.types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function useChatMessaging(params: UseChatAndKomaActionsParams) {
  const { onboarded, isGuest, sessionUserId, activeDmId, dmThreadsRef, setDmThreads, markDmThreadRead } = params;
  const latestRef = useRef(params);
  latestRef.current = params;

  const [qaTypingThreadIds, setQaTypingThreadIds] = useState<Record<string, boolean>>({});
  const [qaUnreadPendingThreadIds, setQaUnreadPendingThreadIds] = useState<Record<string, boolean>>({});
  const qaChatTimersRef = useRef<Map<string, number[]>>(new Map());

  const scheduleQaTypingFlow = useCallback(
    (threadKey: string, incomingText: string, replyText: string, onDeliver: () => void) => {
      if (typeof window === 'undefined') return;
      const prevTimers = qaChatTimersRef.current.get(threadKey);
      if (prevTimers) {
        prevTimers.forEach((id) => window.clearTimeout(id));
      }
      setQaUnreadPendingThreadIds((prev) => ({ ...prev, [threadKey]: true }));
      const readMs = computeReadDelayMs(incomingText);
      const typingPauseMs = 260 + Math.round(Math.random() * 240);
      const typingMs = computeTypingDelayMs(replyText);

      const tRead = window.setTimeout(() => {
        setQaUnreadPendingThreadIds((prev) => {
          if (!prev[threadKey]) return prev;
          const next = { ...prev };
          delete next[threadKey];
          return next;
        });
      }, readMs);

      const tStartTyping = window.setTimeout(() => {
        setQaTypingThreadIds((prev) => ({ ...prev, [threadKey]: true }));
      }, readMs + typingPauseMs);

      const tDeliver = window.setTimeout(() => {
        setQaTypingThreadIds((prev) => {
          if (!prev[threadKey]) return prev;
          const next = { ...prev };
          delete next[threadKey];
          return next;
        });
        qaChatTimersRef.current.delete(threadKey);
        onDeliver();
      }, readMs + typingPauseMs + typingMs);

      qaChatTimersRef.current.set(threadKey, [tRead, tStartTyping, tDeliver]);
    },
    []
  );

  useEffect(() => {
    const timersMap = qaChatTimersRef.current;
    return () => {
      timersMap.forEach((list) => list.forEach((id) => window.clearTimeout(id)));
      timersMap.clear();
    };
  }, []);

  useEffect(() => {
    setActiveForegroundChatRoom(activeDmId);
  }, [activeDmId]);

  useEffect(() => {
    if (!onboarded || isGuest || !sessionUserId || !activeDmId || !UUID_RE.test(activeDmId)) return;
    let cancelled = false;
    let fetching = false;
    let refreshQueued = false;
    const activeThread = dmThreadsRef.current.find((thread) => thread.id === activeDmId);
    let cursorIso = activeThread?.messages.reduce<string | null>((latest, message) => {
      const candidate = message.createdAtIso ?? null;
      return candidate && (!latest || candidate > latest) ? candidate : latest;
    }, null) ?? null;

    const refreshRoomDelta = async () => {
      if (fetching) {
        refreshQueued = true;
        return;
      }
      fetching = true;
      try {
        const [messages, peerReadAtMs] = await Promise.all([
          fetchRemoteDmRoomMessages(activeDmId, sessionUserId, cursorIso),
          fetchRemoteRoomPeerReadAtMs(activeDmId, sessionUserId),
        ]);
        if (cancelled) return;
        if (peerReadAtMs > 0) {
          setDmThreads((previous) =>
            previous.map((thread) =>
              thread.id === activeDmId && peerReadAtMs > (thread.peerLastReadAtMs ?? 0)
                ? { ...thread, peerLastReadAtMs: peerReadAtMs }
                : thread
            )
          );
        }
        if (messages.length === 0) return;
        for (const message of messages) {
          if (message.createdAtIso && (!cursorIso || message.createdAtIso > cursorIso)) {
            cursorIso = message.createdAtIso;
          }
        }
        setDmThreads((previous) => previous.map((thread) => {
          if (thread.id !== activeDmId) return thread;
          const byId = new Map(thread.messages.map((m) => [m.id, m]));
          for (const incoming of messages) {
            const existing = incoming.id ? byId.get(incoming.id) : undefined;
            if (existing) {
              byId.set(incoming.id, { ...existing, ...incoming });
            } else if (incoming.id) {
              byId.set(incoming.id, incoming);
            }
          }
          const merged = dedupeOneTimeSystemMessages(
            sortMessagesChronologically(Array.from(byId.values()))
          );
          const latest = merged[merged.length - 1];
          return { ...thread, messages: merged, unread: false, ...(latest ? { time: latest.time } : {}) };
        }));
        if (messages.some((message) => message.from === 'them')) {
          markDmThreadRead(activeDmId);
        }
      } finally {
        fetching = false;
        if (refreshQueued && !cancelled) {
          refreshQueued = false;
          void refreshRoomDelta();
        }
      }
    };

    const unsubscribe = subscribeRemoteDmRoomMessages(activeDmId, (insertedMsg) => {
        if (cancelled) return;
        if (!insertedMsg) {
          void refreshRoomDelta();
          return;
        }
        if (insertedMsg.createdAtIso && (!cursorIso || insertedMsg.createdAtIso > cursorIso)) {
          cursorIso = insertedMsg.createdAtIso;
        }
        setDmThreads((previous) => {
          let changed = false;
          const next = previous.map((thread) => {
            if (thread.id !== activeDmId) return thread;
            const existingIdx = thread.messages.findIndex((m) => m.id === insertedMsg.id);
            if (
              existingIdx >= 0 &&
              insertedMsg.from === 'me' &&
              thread.messages[existingIdx].deliveryStatus === 'sent'
            ) {
              return thread;
            }
            changed = true;
            const nextList =
              existingIdx >= 0
                ? thread.messages.map((m, i) => (i === existingIdx ? { ...m, ...insertedMsg } : m))
                : [...thread.messages, insertedMsg];
            const merged = dedupeOneTimeSystemMessages(sortMessagesChronologically(nextList));
            const latest = merged[merged.length - 1];
            return { ...thread, messages: merged, unread: false, ...(latest ? { time: latest.time } : {}) };
          });
          return changed ? next : previous;
        });
        if (insertedMsg.from === 'them') {
          markDmThreadRead(activeDmId);
        }
      },
      (readerId, readAtMs) => {
        if (cancelled || readerId === sessionUserId) return;
        setDmThreads((previous) =>
          previous.map((thread) =>
            thread.id === activeDmId && readAtMs > (thread.peerLastReadAtMs ?? 0)
              ? { ...thread, peerLastReadAtMs: readAtMs }
              : thread
          )
        );
      },
      sessionUserId
    );
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void refreshRoomDelta();
    };
    document.addEventListener('visibilitychange', onVisibility);
    void refreshRoomDelta();
    return () => {
      cancelled = true;
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [activeDmId, dmThreadsRef, isGuest, markDmThreadRead, onboarded, sessionUserId, setDmThreads]);

  const handleOpenDmThread = useCallback((id: string | null) => {
    if (id) {
      latestRef.current.markDmThreadRead(id);
    }
    latestRef.current.setActiveDmId(id);
  }, []);

  const handleMarkDmThreadRead = useCallback((id: string) => {
    latestRef.current.markDmThreadRead(id);
  }, []);

  const handleEnsureDmRoomId = useCallback(async (threadId: string) => {
    const {
      dmTempIdMapRef: curDmTempIdMapRef,
      pendingDmCreationRef: curPendingDmCreationRef,
      dmThreadsRef: curDmThreadsRef,
      sessionUserId: curSessionUserId,
      uni: curUni,
      markDmThreadRead: curMarkDmThreadRead,
      setDmThreads: curSetDmThreads,
      setActiveDmId: curSetActiveDmId,
    } = latestRef.current;

    const mapped = curDmTempIdMapRef.current.get(threadId) ?? threadId;
    if (UUID_RE.test(mapped)) return mapped;
    const pending = curPendingDmCreationRef.current.get(threadId);
    if (pending) {
      const createdId = await pending;
      if (createdId && UUID_RE.test(createdId)) return createdId;
    }
    if (!curSessionUserId || !UUID_RE.test(curSessionUserId)) return null;
    const targetThread = curDmThreadsRef.current.find(
      (t) => t.id === threadId || t.id === mapped || t.clientTempId === threadId
    );
    if (!targetThread || targetThread.category === '公式・通知') return null;
    const peerIds = Array.from(
      new Set(
        [
          targetThread.profileId,
          ...(targetThread.members?.map((m) => m.id) ?? []),
        ].filter((id): id is string => Boolean(id && UUID_RE.test(id) && id !== curSessionUserId))
      )
    );
    const promoPromise = createRemoteChatRoom({
      universityId: getUniversityId(curUni),
      creatorId: curSessionUserId,
      roomType: targetThread.category === 'サークル' ? 'circle' : 'friend',
      title: targetThread.name,
      circleBadge: targetThread.circleBadge,
      memberUserIds: peerIds,
    }).then((res) => {
      if (!res.ok || !res.roomId) return null;
      const rid = res.roomId;
      curDmTempIdMapRef.current.set(threadId, rid);
      curMarkDmThreadRead(rid);
      curSetDmThreads((prev) =>
        prev.map((t) =>
          t.id === threadId || t.clientTempId === threadId
            ? { ...t, id: rid, clientTempId: t.clientTempId ?? threadId }
            : t
        )
      );
      curSetActiveDmId((cur) => (cur === threadId ? rid : cur));
      return rid;
    }).finally(() => {
      curPendingDmCreationRef.current.delete(threadId);
    });
    curPendingDmCreationRef.current.set(threadId, promoPromise);
    return promoPromise;
  }, []);

  const handleRetryDmMessage = useCallback((threadId: string, failedMsg: ChatMessage) => {
    const {
      dmTempIdMapRef: curDmTempIdMapRef,
      pendingDmCreationRef: curPendingDmCreationRef,
      dmThreadsRef: curDmThreadsRef,
      sessionUserId: curSessionUserId,
      uni: curUni,
      setDmThreads: curSetDmThreads,
      markDmThreadRead: curMarkDmThreadRead,
      setActiveDmId: curSetActiveDmId,
      showToast: curShowToast,
    } = latestRef.current;

    const resolvedThreadId = curDmTempIdMapRef.current.get(threadId) ?? threadId;
    const msgId = failedMsg.id;
    if (!msgId || !curSessionUserId || !UUID_RE.test(curSessionUserId)) return;
    curSetDmThreads((prev) =>
      prev.map((t) =>
        t.id === threadId || t.id === resolvedThreadId
          ? {
              ...t,
              messages: t.messages.map((m) =>
                m.id === msgId ? { ...m, deliveryStatus: 'sending' as const } : m
              ),
            }
          : t
      )
    );
    const runRetry = async () => {
      let targetRoomId = resolvedThreadId;
      if (!UUID_RE.test(targetRoomId)) {
        const pending = curPendingDmCreationRef.current.get(threadId);
        if (pending) {
          const created = await pending;
          if (created) targetRoomId = created;
        }
      }
      if (!UUID_RE.test(targetRoomId)) {
        const targetThread = curDmThreadsRef.current.find(
          (t) => t.id === threadId || t.clientTempId === threadId
        );
        if (targetThread && targetThread.category !== '公式・通知') {
          const peerIds = Array.from(
            new Set(
              [
                targetThread.profileId,
                ...(targetThread.members?.map((m) => m.id) ?? []),
              ].filter((id): id is string => Boolean(id && UUID_RE.test(id) && id !== curSessionUserId))
            )
          );
          const createdRes = await createRemoteChatRoom({
            universityId: getUniversityId(curUni),
            creatorId: curSessionUserId,
            roomType: targetThread.category === 'サークル' ? 'circle' : 'friend',
            title: targetThread.name,
            circleBadge: targetThread.circleBadge,
            memberUserIds: peerIds,
            initialMessage: failedMsg.text,
            initialExtra: failedMsg,
          });
          if (createdRes.ok && createdRes.roomId) {
            const rid = createdRes.roomId;
            curDmTempIdMapRef.current.set(threadId, rid);
            curMarkDmThreadRead(rid);
            curSetDmThreads((prev) =>
              prev.map((t) =>
                t.id === threadId || t.clientTempId === threadId
                  ? {
                      ...t,
                      id: rid,
                      clientTempId: t.clientTempId ?? threadId,
                      messages: t.messages.map((m) =>
                        m.id === msgId
                          ? { ...m, deliveryStatus: createdRes.messageSent !== false ? ('sent' as const) : ('failed' as const) }
                          : m
                      ),
                    }
                  : t
              )
            );
            curSetActiveDmId((cur) => (cur === threadId ? rid : cur));
            if (createdRes.messageSent === false && createdRes.error) {
              curShowToast(`再送信に失敗しました: ${createdRes.error}`);
            }
            return;
          }
          curSetDmThreads((prev) =>
            prev.map((t) =>
              t.id === threadId
                ? {
                    ...t,
                    messages: t.messages.map((m) =>
                      m.id === msgId ? { ...m, deliveryStatus: 'failed' as const } : m
                    ),
                  }
                : t
            )
          );
          if (createdRes.error) curShowToast(`再送信に失敗しました: ${createdRes.error}`);
          return;
        }
        return;
      }
      const res = await sendRemoteDmMessage(targetRoomId, curSessionUserId, failedMsg.text, failedMsg);
      curSetDmThreads((prev) =>
        prev.map((t) =>
          t.id === threadId || t.id === targetRoomId
            ? {
                ...t,
                messages: t.messages.map((m) =>
                  m.id === msgId
                    ? { ...m, deliveryStatus: res.ok ? ('sent' as const) : ('failed' as const) }
                    : m
                ),
              }
            : t
        )
      );
      if (!res.ok && res.error) {
        curShowToast(`再送信に失敗しました: ${res.error}`);
      }
    };
    void runRetry();
  }, []);

  const handleSendDm = useCallback(
    (threadId: string, text: string, extra?: Partial<ChatMessage>) => {
      const {
        tutorialLiveRef: curTutorialLiveRef,
        dmTempIdMapRef: curDmTempIdMapRef,
        dmThreadsRef: curDmThreadsRef,
        pendingDmCreationRef: curPendingDmCreationRef,
        activeDmIdRef: curActiveDmIdRef,
        sessionUserId: curSessionUserId,
        isGuest: curIsGuest,
        allowQaLocalDemo: curAllowQaLocalDemo,
        komaProfiles: curKomaProfiles,
        dmThreads: curDmThreads,
        uni: curUni,
        markDmThreadRead: curMarkDmThreadRead,
        setDmThreads: curSetDmThreads,
        setActiveDmId: curSetActiveDmId,
        showToast: curShowToast,
      } = latestRef.current;

      if (curTutorialLiveRef.current) {
        return Promise.resolve(false);
      }
      const resolvedThreadId = curDmTempIdMapRef.current.get(threadId) ?? threadId;
      const targetCheck = curDmThreadsRef.current.find(
        (t) => t.id === threadId || t.id === resolvedThreadId || t.clientTempId === threadId
      );
      if (targetCheck && (isMandatoryUniversityNoticeThread(targetCheck) || targetCheck.peerWithdrawn)) {
        return Promise.resolve(false);
      }
      const sentIso = new Date().toISOString();
      const needsRemotePromotion = Boolean(
        curSessionUserId &&
          UUID_RE.test(curSessionUserId) &&
          !UUID_RE.test(resolvedThreadId) &&
          !curPendingDmCreationRef.current.has(threadId) &&
          targetCheck &&
          targetCheck.category !== '公式・通知' &&
          !targetCheck.id.startsWith('dm_1') &&
          !targetCheck.id.startsWith('dm_2') &&
          !targetCheck.id.startsWith('dm_3')
      );
      const promotionPeerIds = needsRemotePromotion && targetCheck
        ? Array.from(
            new Set(
              [
                targetCheck.profileId,
                ...(targetCheck.members?.map((m) => m.id) ?? []),
                curKomaProfiles.find(
                  (p) => p.name.trim() === targetCheck.name.trim() && UUID_RE.test(p.id)
                )?.id,
              ].filter((id): id is string => Boolean(id && UUID_RE.test(id) && id !== curSessionUserId))
            )
          )
        : [];
      const canPromoteRemote = needsRemotePromotion && promotionPeerIds.length > 0;
      const isRemoteTarget = Boolean(
        curSessionUserId &&
          (UUID_RE.test(resolvedThreadId) ||
            curPendingDmCreationRef.current.has(threadId) ||
            canPromoteRemote)
      );
      const optimisticId =
        extra?.id && UUID_RE.test(extra.id) ? extra.id : generateClientMessageUuid();
      curMarkDmThreadRead(threadId);
      if (resolvedThreadId !== threadId) curMarkDmThreadRead(resolvedThreadId);
      curSetDmThreads((prev) =>
        prev.map((t) =>
          t.id === threadId || t.id === resolvedThreadId
            ? {
                ...t,
                unread: false,
                time: 'たった今',
                lastMessageAt: sentIso,
                messages: [
                  ...t.messages,
                  {
                    id: optimisticId,
                    from: 'me',
                    text,
                    time: 'たった今',
                    createdAtIso: sentIso,
                    deliveryStatus: isRemoteTarget ? 'sending' : 'sent',
                    ...(extra ?? {}),
                  },
                ],
              }
            : t
        )
      );
      if (canPromoteRemote && curSessionUserId && targetCheck) {
        const promoRoomPromise = createRemoteChatRoom({
          universityId: getUniversityId(curUni),
          creatorId: curSessionUserId,
          roomType: targetCheck.category === 'サークル' ? 'circle' : 'friend',
          title: targetCheck.name,
          circleBadge: targetCheck.circleBadge,
          memberUserIds: promotionPeerIds,
          initialMessage: text,
          initialExtra: { ...(extra ?? {}), id: optimisticId },
        }).then((res) => {
          if (!res.ok || !res.roomId) {
            curSetDmThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? {
                      ...t,
                      messages: t.messages.map((m) =>
                        m.id === optimisticId ? { ...m, deliveryStatus: 'failed' as const } : m
                      ),
                    }
                  : t
              )
            );
            if (res.error) curShowToast(`送信同期に失敗しました: ${res.error}`);
            return null;
          }
          const rid = res.roomId;
          curDmTempIdMapRef.current.set(threadId, rid);
          curMarkDmThreadRead(rid);
          curSetDmThreads((prev) =>
            prev.map((t) =>
              t.id === threadId
                ? {
                    ...t,
                    id: rid,
                    clientTempId: t.clientTempId ?? threadId,
                    messages: t.messages.map((m) =>
                      m.id === optimisticId
                        ? { ...m, deliveryStatus: res.messageSent !== false ? ('sent' as const) : ('failed' as const) }
                        : m
                    ),
                  }
                : t
            )
          );
          curSetActiveDmId((cur) => (cur === threadId ? rid : cur));
          return res.messageSent !== false ? rid : null;
        }).finally(() => {
          curPendingDmCreationRef.current.delete(threadId);
        });
        curPendingDmCreationRef.current.set(threadId, promoRoomPromise);
        return promoRoomPromise.then(Boolean);
      } else if (isRemoteTarget && curSessionUserId) {
        const dispatchRemote = async (): Promise<boolean> => {
          let targetRoomId = curDmTempIdMapRef.current.get(threadId) ?? resolvedThreadId;
          if (!UUID_RE.test(targetRoomId)) {
            const pending = curPendingDmCreationRef.current.get(threadId);
            if (pending) {
              const createdId = await pending;
              if (createdId) targetRoomId = createdId;
            }
          }
          if (!UUID_RE.test(targetRoomId)) {
            curSetDmThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? {
                      ...t,
                      messages: t.messages.map((m) =>
                        m.id === optimisticId ? { ...m, deliveryStatus: 'failed' as const } : m
                      ),
                    }
                  : t
              )
            );
            return false;
          }
          const res = await sendRemoteDmMessage(targetRoomId, curSessionUserId, text, {
            ...(extra ?? {}),
            id: optimisticId,
          });
          curSetDmThreads((prev) =>
            prev.map((t) =>
              t.id === threadId || t.id === targetRoomId
                ? {
                    ...t,
                    messages: t.messages.map((m) =>
                      m.id === optimisticId
                        ? { ...m, deliveryStatus: res.ok ? ('sent' as const) : ('failed' as const) }
                        : m
                    ),
                  }
                : t
            )
          );
          if (!res.ok && res.error) {
            curShowToast(`送信同期に失敗しました: ${res.error}`);
          }
          return res.ok;
        };
        return dispatchRemote();
      } else if (
        shouldPreserveQaDemoData(curAllowQaLocalDemo, curIsGuest, curSessionUserId) &&
        !UUID_RE.test(resolvedThreadId) &&
        !curTutorialLiveRef.current
      ) {
        const targetThread = curDmThreads.find((t) => t.id === threadId || t.id === resolvedThreadId);
        if (targetThread && targetThread.category !== '公式・通知') {
          const history = targetThread.messages.slice(-5).map((m) => ({
            from: m.from,
            text: m.text,
          }));
          const replyText = generateQaDmReply(
            targetThread.name,
            text,
            targetThread.category,
            history,
            targetThread.sub
          );
          scheduleQaTypingFlow(targetThread.id, text, replyText, () => {
            const replyIso = new Date().toISOString();
            const isViewing = curActiveDmIdRef.current === targetThread.id;
            curSetDmThreads((prev) =>
              prev.map((t) =>
                t.id === targetThread.id
                  ? {
                      ...t,
                      unread: !isViewing,
                      time: 'たった今',
                      lastMessageAt: replyIso,
                      messages: [
                        ...t.messages,
                        {
                          id: `dm_qa_${Date.now()}`,
                          from: 'them',
                          text: replyText,
                          time: 'たった今',
                          createdAtIso: replyIso,
                        },
                      ],
                    }
                  : t
              )
            );
          });
        }
      }
      return Promise.resolve(true);
    },
    [scheduleQaTypingFlow]
  );

  const handleEnsureKomaThreadId = useCallback(async (kthId: string) => {
    const { komaTempIdMapRef: curKomaTempIdMapRef, pendingKomaCreationRef: curPendingKomaCreationRef } = latestRef.current;
    const mapped = curKomaTempIdMapRef.current.get(kthId) ?? kthId;
    if (UUID_RE.test(mapped)) return mapped;
    const pending = curPendingKomaCreationRef.current.get(kthId);
    if (pending) {
      const createdId = await pending;
      if (createdId && UUID_RE.test(createdId)) return createdId;
    }
    return null;
  }, []);

  const handleSendKomaText = useCallback(
    (kthId: string, text: string, extra?: Partial<ChatMessage>) => {
      const {
        komaTempIdMapRef: curKomaTempIdMapRef,
        pendingKomaCreationRef: curPendingKomaCreationRef,
        komaThreads: curKomaThreads,
        sessionUserId: curSessionUserId,
        allowQaLocalDemo: curAllowQaLocalDemo,
        isGuest: curIsGuest,
        tutorialLiveRef: curTutorialLiveRef,
        markKomaThreadRead: curMarkKomaThreadRead,
        setKomaThreads: curSetKomaThreads,
      } = latestRef.current;

      const resolvedKthId = curKomaTempIdMapRef.current.get(kthId) ?? kthId;
      const isRemoteKoma = Boolean(
        curSessionUserId &&
          (UUID_RE.test(resolvedKthId) || curPendingKomaCreationRef.current.has(kthId))
      );
      const tempMsgId =
        extra?.id && UUID_RE.test(extra.id) ? extra.id : generateClientMessageUuid();
      const sentIso = new Date().toISOString();
      curMarkKomaThreadRead(kthId);
      if (resolvedKthId !== kthId) curMarkKomaThreadRead(resolvedKthId);
      curSetKomaThreads((prev) =>
        prev.map((t) =>
          t.id === kthId || t.id === resolvedKthId || t.clientTempId === kthId
            ? {
                ...t,
                unread: false,
                time: 'たった今',
                lastMessageAt: sentIso,
                messages: [
                  ...t.messages,
                  {
                    id: tempMsgId,
                    from: 'me',
                    type: 'text',
                    text,
                    time: 'たった今',
                    createdAtIso: sentIso,
                    deliveryStatus: isRemoteKoma ? 'sending' : 'sent',
                    ...(extra ?? {}),
                  },
                ],
              }
            : t
        )
      );
      if (isRemoteKoma && curSessionUserId) {
        const dispatchKomaMsg = async (): Promise<boolean> => {
          let targetThreadId = curKomaTempIdMapRef.current.get(kthId) ?? resolvedKthId;
          if (!UUID_RE.test(targetThreadId)) {
            const pending = curPendingKomaCreationRef.current.get(kthId);
            if (pending) {
              const createdThreadId = await pending;
              if (createdThreadId) targetThreadId = createdThreadId;
            }
          }
          if (!UUID_RE.test(targetThreadId)) {
            curSetKomaThreads((prev) =>
              prev.map((t) =>
                t.id === kthId || t.clientTempId === kthId
                  ? {
                      ...t,
                      messages: t.messages.map((m) =>
                        m.id === tempMsgId ? { ...m, deliveryStatus: 'failed' as const } : m
                      ),
                    }
                  : t
              )
            );
            return false;
          }
          const createdId = await sendLiveKomaMessageRemote({
            threadId: targetThreadId,
            senderId: curSessionUserId,
            msgType: 'text',
            clientMessageId: tempMsgId,
            body: text,
            scene: extra?.scene,
            photoUrl: extra?.mediaUrl,
            extra,
          });
          curSetKomaThreads((prev) =>
            prev.map((t) =>
              t.id === targetThreadId || t.clientTempId === kthId
                ? {
                    ...t,
                    messages: t.messages.map((m) =>
                      m.id === tempMsgId
                        ? {
                            ...m,
                            id: createdId || m.id,
                            deliveryStatus: createdId ? ('sent' as const) : ('failed' as const),
                          }
                        : m
                    ),
                  }
                : t
            )
          );
          return Boolean(createdId);
        };
        return dispatchKomaMsg();
      } else if (
        shouldPreserveQaDemoData(curAllowQaLocalDemo, curIsGuest, curSessionUserId) &&
        !UUID_RE.test(resolvedKthId) &&
        !curTutorialLiveRef.current
      ) {
        const targetThread = curKomaThreads.find((t) => t.id === kthId || t.id === resolvedKthId);
        if (targetThread) {
          const history = targetThread.messages.slice(-5).map((m) => ({
            from: m.from,
            text: m.text || '',
          }));
          const replyText = generateQaKomaReply(
            targetThread.name,
            text,
            false,
            history,
            targetThread.sub
          );
          scheduleQaTypingFlow(targetThread.id, text, replyText, () => {
            const replyIso = new Date().toISOString();
            curSetKomaThreads((prev) =>
              prev.map((t) =>
                t.id === targetThread.id || t.id === resolvedKthId
                  ? {
                      ...t,
                      unread: true,
                      time: 'たった今',
                      lastMessageAt: replyIso,
                      messages: [
                        ...t.messages,
                        {
                          id: `km_qa_${Date.now()}`,
                          from: 'them',
                          type: 'text',
                          text: replyText,
                          time: 'たった今',
                          createdAtIso: replyIso,
                        },
                      ],
                    }
                  : t
              )
            );
          });
        }
      }
      return Promise.resolve(true);
    },
    [scheduleQaTypingFlow]
  );

  const handleSendKomaOneTimePhoto = useCallback(
    (kthId: string, mediaUrl?: string) => {
      const {
        komaTempIdMapRef: curKomaTempIdMapRef,
        pendingKomaCreationRef: curPendingKomaCreationRef,
        komaThreads: curKomaThreads,
        sessionUserId: curSessionUserId,
        allowQaLocalDemo: curAllowQaLocalDemo,
        isGuest: curIsGuest,
        tutorialLiveRef: curTutorialLiveRef,
        markKomaThreadRead: curMarkKomaThreadRead,
        setKomaThreads: curSetKomaThreads,
      } = latestRef.current;

      const resolvedKthId = curKomaTempIdMapRef.current.get(kthId) ?? kthId;
      const tempMsgId = `km_ot_${Date.now()}`;
      const sentIso = new Date().toISOString();
      curMarkKomaThreadRead(kthId);
      if (resolvedKthId !== kthId) curMarkKomaThreadRead(resolvedKthId);
      curSetKomaThreads((prev) =>
        prev.map((t) =>
          t.id === kthId || t.id === resolvedKthId || t.clientTempId === kthId
            ? {
                ...t,
                unread: false,
                time: 'たった今',
                lastMessageAt: sentIso,
                messages: [
                  ...t.messages,
                  {
                    id: tempMsgId,
                    from: 'me',
                    type: 'onetime',
                    scene: 'campus_coffee',
                    mediaUrl,
                    label: '1回表示の写真 · 10秒',
                    opened: false,
                    time: 'たった今',
                    createdAtIso: sentIso,
                  },
                ],
              }
            : t
        )
      );
      if (curSessionUserId && UUID_RE.test(resolvedKthId)) {
        const persistPhotoUrl =
          mediaUrl && (/^https?:\/\//i.test(mediaUrl) || mediaUrl.startsWith('r2-chat://'))
            ? mediaUrl
            : undefined;
        const dispatchOneTime = async () => {
          let targetThreadId = curKomaTempIdMapRef.current.get(kthId) ?? resolvedKthId;
          if (!UUID_RE.test(targetThreadId)) {
            const pending = curPendingKomaCreationRef.current.get(kthId);
            if (pending) {
              const createdThreadId = await pending;
              if (createdThreadId) targetThreadId = createdThreadId;
            }
          }
          if (!UUID_RE.test(targetThreadId)) return;
          const createdId = await sendLiveKomaMessageRemote({
            threadId: targetThreadId,
            senderId: curSessionUserId,
            msgType: 'onetime',
            scene: 'campus_coffee',
            photoUrl: persistPhotoUrl,
          });
          if (!createdId) return;
          curSetKomaThreads((prev) =>
            prev.map((t) =>
              t.id === targetThreadId || t.clientTempId === kthId
                ? { ...t, messages: t.messages.map((m) => (m.id === tempMsgId ? { ...m, id: createdId } : m)) }
                : t
            )
          );
        };
        void dispatchOneTime();
      } else if (
        shouldPreserveQaDemoData(curAllowQaLocalDemo, curIsGuest, curSessionUserId) &&
        !UUID_RE.test(resolvedKthId) &&
        !curTutorialLiveRef.current
      ) {
        const targetThread = curKomaThreads.find((t) => t.id === kthId || t.id === resolvedKthId);
        if (targetThread) {
          const history = targetThread.messages.slice(-5).map((m) => ({
            from: m.from,
            text: m.text || '',
          }));
          const replyText = generateQaKomaReply(targetThread.name, '[写真]', true, history, targetThread.sub);
          scheduleQaTypingFlow(targetThread.id, '写真を見ましたか？', replyText, () => {
            const replyIso = new Date().toISOString();
            curSetKomaThreads((prev) =>
              prev.map((t) =>
                t.id === targetThread.id || t.id === resolvedKthId
                  ? {
                      ...t,
                      unread: true,
                      time: 'たった今',
                      lastMessageAt: replyIso,
                      messages: [
                        ...t.messages,
                        {
                          id: `km_qa_${Date.now()}`,
                          from: 'them',
                          type: 'text',
                          text: replyText,
                          time: 'たった今',
                          createdAtIso: replyIso,
                        },
                      ],
                    }
                  : t
              )
            );
          });
        }
      }
    },
    [scheduleQaTypingFlow]
  );

  const handleMarkKomaOneTimeOpened = useCallback((kthId: string, msgId: string) => {
    latestRef.current.setKomaThreads((prev) =>
      prev.map((t) =>
        t.id === kthId
          ? { ...t, messages: t.messages.map((m) => (m.id === msgId ? { ...m, opened: true } : m)) }
          : t
      )
    );
    void markLiveOneTimePhotoOpenedRemote(msgId);
  }, []);

  const handleMarkKomaThreadRead = useCallback((kthId: string) => {
    latestRef.current.markKomaThreadRead(kthId);
  }, []);

  return {
    qaTypingThreadIds,
    qaUnreadPendingThreadIds,
    scheduleQaTypingFlow,
    handleOpenDmThread,
    handleMarkDmThreadRead,
    handleEnsureDmRoomId,
    handleRetryDmMessage,
    handleSendDm,
    handleEnsureKomaThreadId,
    handleSendKomaText,
    handleSendKomaOneTimePhoto,
    handleMarkKomaOneTimeOpened,
    handleMarkKomaThreadRead,
  };
}
