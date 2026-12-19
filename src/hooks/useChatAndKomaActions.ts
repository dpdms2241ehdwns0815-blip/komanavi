'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  DEMO_DM_THREAD_IDS,
  IS_DEMO_SEED_ENABLED,
  isTutorialDemoDmThread,
  shouldPreserveQaDemoData,
} from '@/data/seedCore';
import { generateClientMessageUuid } from '@/lib/chatEngine';
import { buildChatSystemEventText } from '@/lib/chatMessageEnvelope';
import {
  applyRemoteOfficialAccount,
  createRemoteChatRoom,
  getUniversityId,
  inviteRemoteChatMembers,
  leaveRemoteChatRoom,
  openOrCreateFleaMarketDmRemote,
  renameRemoteChatRoom,
  sendRemoteDmMessage,
  sendRemoteDmSystemEvent,
  updateRemoteChatCircleBadge,
} from '@/lib/komanaviService';
import { ensureNativePushChannel } from '@/lib/liveLocationAndPush';
import { fetchLiveBoardPosts } from '@/lib/liveSocialService';
import { closeAllOverlays } from '@/lib/overlayNavigation';
import {
  buildAdminExternalUrl,
  consumePendingPushNavigation,
  parsePushNavigatePayload,
  resolveHomeNoticeDeepLinkForPush,
  resolveTargetChapterForPush,
  type HomeNoticeDeepLinkTarget,
  type PushNavigatePayload,
} from '@/lib/pushNavigation';
import { generateQaDmReply } from '@/lib/qaLiveSimulation';
import { isMandatoryUniversityNoticeThread } from '@/lib/universityNoticeService';
import {
  addDeletedThreadPref,
  removeDeletedThreadPrefs,
  saveDmThreadPrefs,
} from '@/lib/unreadState';
import type {
  ChatMessage,
  CircleBadgeConfig,
  DmThread,
  DmThreadMember,
  PostItem,
} from '@/types/komanavi';
import { useChatMessaging } from './useChatMessaging';
import { useKomaTomoActions } from './useKomaTomoActions';
import type { UseChatAndKomaActionsParams } from './useChatAndKomaActions.types';
export type { ExternalKomaTarget, UseChatAndKomaActionsParams } from './useChatAndKomaActions.types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function useChatAndKomaActions(params: UseChatAndKomaActionsParams) {
  const {
    hydrated,
    onboarded,
    dmThreads,
    activeDmId,
    setDmThreads,
    setActiveDmId,
    markDmThreadRead,
  } = params;

  const latestRef = useRef(params);
  latestRef.current = params;

  const { scheduleQaTypingFlow, ...messagingActions } = useChatMessaging(params);
  const komaTomoActions = useKomaTomoActions(params, scheduleQaTypingFlow);

  const [pendingColdPushPayload, setPendingColdPushPayload] = useState<PushNavigatePayload | null>(null);
  const [pendingColdDmRoomId, setPendingColdDmRoomId] = useState<string | null>(null);

  const applyPushNavigation = useCallback((payload: PushNavigatePayload) => {
    const p = latestRef.current;
    if (!p.hydrated || !p.onboarded) {
      setPendingColdPushPayload(payload);
      return;
    }

    p.setForegroundPushBanner(null);
    const eventKind = payload.type || payload.kind;

    if (eventKind === 'admin_alert') {
      if (!p.isAdminUser) return;
      const targetUrl = buildAdminExternalUrl(payload.adminTab ?? 'members');
      if (typeof window !== 'undefined') {
        if (Capacitor.isNativePlatform()) {
          window.open(targetUrl, '_blank', 'noopener,noreferrer');
        } else {
          const tabQuery = payload.adminTab ? `?tab=${encodeURIComponent(payload.adminTab)}` : '';
          window.location.href = `/admin${tabQuery}`;
        }
      }
      return;
    }

    closeAllOverlays();
    p.setShowNotificationInbox(false);
    p.setShowRankSheet(false);
    p.setLegalCenterState(null);
    p.setCourseSearchOpen(false);
    p.setShowAttModal(false);
    if (eventKind !== 'support_reply') {
      p.setShowMyPage(false);
    }

    const targetTab = resolveTargetChapterForPush(payload);
    if (targetTab !== null) {
      p.switchChapter(targetTab);
    }

    if (payload.postId && (eventKind === 'post_comment' || eventKind === 'post_like')) {
      p.setActiveDmId(null);
      p.setPendingBoardPostId(payload.postId);
      if (!p.posts.some((post) => post.id === payload.postId)) {
        if (p.sessionUserId) {
          void p.syncFromSupabase(p.sessionUserId, p.uni);
        } else {
          void fetchLiveBoardPosts(getUniversityId(p.uni)).then((live) => {
            if (live.length > 0) p.setPosts(live);
          });
        }
      }
      return;
    }

    if (
      payload.groupId &&
      (eventKind === 'group_chat' || eventKind === 'group_join' || eventKind === 'group_event')
    ) {
      p.setActiveDmId(null);
      p.setPendingGroupOpenMode(eventKind === 'group_chat' ? 'chat' : 'detail');
      p.setPendingGroupInviteId(payload.groupId);
      return;
    }

    if (
      eventKind === 'koma_dm' ||
      eventKind === 'koma_match' ||
      eventKind === 'talk_request' ||
      eventKind === 'feed_comment'
    ) {
      p.setActiveDmId(null);
      p.setExternalKomaTarget({
        seq: Date.now(),
        kind: eventKind,
        threadId: payload.threadId,
        profileId: payload.profileId,
        postId: payload.postId,
      });
      return;
    }

    if (eventKind === 'support_reply') {
      p.setActiveDmId(null);
      p.setFocusMyPageSection('support');
      p.setShowMyPage(true);
      return;
    }

    if (
      eventKind === 'cancel_notice' ||
      eventKind === 'first_period' ||
      (eventKind === 'schedule' && targetTab === 1)
    ) {
      p.setActiveDmId(null);
      const derivedCourseName =
        payload.courseName?.trim() ||
        (eventKind === 'cancel_notice' && payload.title?.includes('·')
          ? payload.title.split('·').slice(1).join('·').trim()
          : '');
      p.setPendingTimetableCourseTarget({
        courseName: derivedCourseName || undefined,
        token: String(Date.now()),
      });
      return;
    }

    const homeNoticeTarget = resolveHomeNoticeDeepLinkForPush(payload);
    if (homeNoticeTarget) {
      p.setActiveDmId(null);
      p.setPendingHomeNoticeTarget({
        ...homeNoticeTarget,
        token: String(Date.now()),
      });
      return;
    }

    const rawRoom = payload.roomId || payload.threadId;
    if (rawRoom && (!eventKind || eventKind === 'dm')) {
      const resolvedId = p.dmTempIdMapRef.current.get(rawRoom) ?? rawRoom;
      p.setActiveDmId(resolvedId);
      p.markDmThreadRead(resolvedId);
      if (!p.dmThreads.some((t) => t.id === resolvedId)) {
        setPendingColdDmRoomId(resolvedId);
        if (p.sessionUserId) {
          void p.syncFromSupabase(p.sessionUserId, p.uni);
        }
      } else {
        setPendingColdDmRoomId(null);
      }
    }
  }, []);

  useEffect(() => {
    if (!hydrated || !onboarded || !pendingColdPushPayload) return;
    const queued = pendingColdPushPayload;
    setPendingColdPushPayload(null);
    applyPushNavigation(queued);
  }, [hydrated, onboarded, pendingColdPushPayload, applyPushNavigation]);

  useEffect(() => {
    if (!pendingColdDmRoomId) return;
    const matched = dmThreads.find((t) => t.id === pendingColdDmRoomId);
    if (matched) {
      setActiveDmId(matched.id);
      markDmThreadRead(matched.id);
      setPendingColdDmRoomId(null);
      return;
    }
    const timer = window.setTimeout(() => setPendingColdDmRoomId(null), 6000);
    return () => window.clearTimeout(timer);
  }, [pendingColdDmRoomId, dmThreads, setActiveDmId, markDmThreadRead]);

  const applyPushNavigationRef = useRef(applyPushNavigation);
  applyPushNavigationRef.current = applyPushNavigation;

  useEffect(() => {
    ensureNativePushChannel();
    const initialQueued = consumePendingPushNavigation();
    if (initialQueued) {
      applyPushNavigationRef.current(initialQueued);
    }

    const onForegroundPush = (ev: Event) => {
      const custom = ev as CustomEvent<Partial<PushNavigatePayload>>;
      const detail = custom.detail ?? {};
      const payload = parsePushNavigatePayload(detail, detail.title, detail.body);
      if (payload.title || payload.body) {
        latestRef.current.setForegroundPushBanner(payload);
      }
    };
    const onPushNavigate = (ev: Event) => {
      consumePendingPushNavigation();
      const custom = ev as CustomEvent<Partial<PushNavigatePayload>>;
      const detail = custom.detail ?? {};
      const payload = parsePushNavigatePayload(detail, detail.title, detail.body);
      applyPushNavigationRef.current(payload);
    };
    window.addEventListener('komanavi-foreground-push', onForegroundPush);
    window.addEventListener('komanavi-push-navigate', onPushNavigate);
    return () => {
      window.removeEventListener('komanavi-foreground-push', onForegroundPush);
      window.removeEventListener('komanavi-push-navigate', onPushNavigate);
    };
  }, []);

  const handleMessageFleaSeller = useCallback(async (post: PostItem): Promise<boolean> => {
    const {
      isGuest: curIsGuest,
      sessionUserId: curSessionUserId,
      dmPrefsRef: curDmPrefsRef,
      requireAuthGate: curRequireAuthGate,
      showToast: curShowToast,
      setDmThreads: curSetDmThreads,
      markDmThreadRead: curMarkDmThreadRead,
      setActiveDmId: curSetActiveDmId,
      switchChapter: curSwitchChapter,
    } = latestRef.current;

    if (curIsGuest) {
      curRequireAuthGate(
        '出品者へのメッセージには在学生認証（.ac.jp）が必要です。',
        '在学生認証が必要です'
      );
      return false;
    }
    if (post.isMine) {
      curShowToast('自分の出品にはメッセージできません');
      return false;
    }
    if (curSessionUserId && UUID_RE.test(post.id)) {
      const res = await openOrCreateFleaMarketDmRemote(post.id);
      if (!res.ok || !res.roomId) {
        const errMap: Record<string, string> = {
          FLEA_SELF_POST: '自分の出品にはメッセージできません',
          FLEA_POST_COMPLETED: 'この出品は取引完了しています',
          FLEA_USER_BLOCKED: 'ブロック中のユーザーとはメッセージできません',
          FLEA_POST_NOT_FOUND: '出品が見つかりませんでした',
        };
        const errKey = Object.keys(errMap).find((k) => (res.error ?? '').includes(k));
        curShowToast(errKey ? errMap[errKey] : 'チャットを開始できませんでした');
        return false;
      }
      const roomId = res.roomId;
      if (curDmPrefsRef.current.deleted.includes(roomId)) {
        saveDmThreadPrefs(
          curSessionUserId,
          removeDeletedThreadPrefs(curDmPrefsRef.current, [roomId])
        );
      }
      const sellerName = res.sellerName || (post.anon ? 'フリマ出品者' : post.author);
      const sellerDoodle = res.sellerDoodle ?? 0;
      const nowIso = new Date().toISOString();
      curSetDmThreads((prev) => {
        if (prev.some((t) => t.id === roomId)) return prev;
        return [
          {
            id: roomId,
            ...(res.sellerId ? { profileId: res.sellerId } : {}),
            category: '友だち' as const,
            name: sellerName,
            sub: `フリマ: ${post.title}`,
            doodleIdx: sellerDoodle,
            unread: false,
            time: 'たった今',
            lastMessageAt: nowIso,
            ...(res.sellerId
              ? {
                  members: [
                    {
                      id: res.sellerId,
                      name: sellerName,
                      sub: `フリマ: ${post.title}`,
                      doodleIdx: sellerDoodle,
                      ...(res.sellerAvatarUrl ? { avatarUrl: res.sellerAvatarUrl } : {}),
                      role: 'member' as const,
                    },
                  ],
                }
              : {}),
            messages: res.created
              ? [
                  {
                    id: `flea_sys_${roomId}`,
                    from: 'system' as const,
                    systemKind: 'room_created' as const,
                    text: `フリマ「${post.title.slice(0, 32)}」についてトークを開始しました`,
                    time: 'たった今',
                    createdAtIso: nowIso,
                  },
                ]
              : [],
          },
          ...prev,
        ];
      });
      curMarkDmThreadRead(roomId);
      curSetActiveDmId(roomId);
      curSwitchChapter(2);
      window.setTimeout(() => curSetActiveDmId(roomId), 160);
      return true;
    }

    // Local / QA fallback for non-UUID Flea posts
    const localRoomId = `dm_flea_${post.id}`;
    const sellerName = post.anon ? 'フリマ出品者' : post.author;
    const nowIso = new Date().toISOString();
    curSetDmThreads((prev) => {
      if (prev.some((t) => t.id === localRoomId)) return prev;
      return [
        {
          id: localRoomId,
          category: '友だち' as const,
          name: sellerName,
          sub: `フリマ: ${post.title}`,
          doodleIdx: (sellerName.length * 5) % 35,
          unread: false,
          time: 'たった今',
          lastMessageAt: nowIso,
          messages: [
            {
              id: `flea_sys_${Date.now()}`,
              from: 'system' as const,
              systemKind: 'room_created' as const,
              text: `フリマ「${post.title.slice(0, 32)}」についてトークを開始しました`,
              time: 'たった今',
              createdAtIso: nowIso,
            },
          ],
        },
        ...prev,
      ];
    });
    curMarkDmThreadRead(localRoomId);
    curSetActiveDmId(localRoomId);
    curSwitchChapter(2);
    window.setTimeout(() => curSetActiveDmId(localRoomId), 160);
    return true;
  }, []);

  const handleSendMessageFromMap = useCallback((threadId: string, friendName: string, areaLabel?: string) => {
    const {
      dmTempIdMapRef: curDmTempIdMapRef,
      dmThreads: curDmThreads,
      komaProfiles: curKomaProfiles,
      setDmThreads: curSetDmThreads,
      markDmThreadRead: curMarkDmThreadRead,
      setActiveDmId: curSetActiveDmId,
      switchChapter: curSwitchChapter,
    } = latestRef.current;

    const cleanFriendName = (friendName || '').trim();
    const mappedThreadId = curDmTempIdMapRef.current.get(threadId) ?? threadId;
    const matchedThread = curDmThreads.find(
      (t) =>
        t.id === threadId ||
        t.id === mappedThreadId ||
        (UUID_RE.test(threadId) &&
          (t.profileId === threadId || t.members?.some((m) => m.id === threadId))) ||
        (cleanFriendName.length > 0 && t.name.trim() === cleanFriendName && t.category === '友だち')
    );

    let resolvedDmId = matchedThread?.id ?? '';
    if (!resolvedDmId && cleanFriendName) {
      const friendProfile = curKomaProfiles.find((p) => p.name.trim() === cleanFriendName);
      const isPeerUuid = UUID_RE.test(threadId);
      const fallbackId =
        !isPeerUuid &&
        threadId &&
        threadId.trim().length > 0 &&
        !DEMO_DM_THREAD_IDS.has(threadId)
          ? threadId
          : `dm_map_${Date.now()}`;
      const subLabel = friendProfile?.sub || areaLabel || '友だち';
      const safeDoodle = friendProfile?.doodleIdx ?? (cleanFriendName.length * 3) % 35;
      const newThread = {
        id: fallbackId,
        ...(isPeerUuid ? { profileId: threadId } : {}),
        category: '友だち' as const,
        name: cleanFriendName,
        sub: subLabel,
        doodleIdx: safeDoodle,
        unread: false,
        time: 'たった今',
        ...(isPeerUuid
          ? {
              members: [
                {
                  id: threadId,
                  name: cleanFriendName,
                  sub: subLabel,
                  doodleIdx: safeDoodle,
                  role: 'member' as const,
                },
              ],
            }
          : {}),
        messages: [],
      };
      curSetDmThreads((prev) =>
        prev.some((t) => t.id === fallbackId) ? prev : [newThread, ...prev]
      );
      resolvedDmId = fallbackId;
    }

    if (resolvedDmId) {
      curMarkDmThreadRead(resolvedDmId);
      curSetActiveDmId(resolvedDmId);
    }
    curSwitchChapter(2);
    if (resolvedDmId) {
      window.setTimeout(() => {
        curSetActiveDmId(resolvedDmId);
      }, 160);
    }
  }, []);

  const handleCreateDmThread = useCallback(
    (payload: {
      clientTempId?: string;
      category: '友だち' | 'サークル';
      name: string;
      sub?: string;
      doodleIdx?: number;
      circleBadge?: CircleBadgeConfig | null;
      members?: DmThreadMember[];
      initialMessage?: string;
      initialExtra?: Partial<ChatMessage>;
    }) => {
      const {
        tutorialLiveRef: curTutorialLiveRef,
        dmThreadsRef: curDmThreadsRef,
        dmTempIdMapRef: curDmTempIdMapRef,
        dmPrefsRef: curDmPrefsRef,
        pendingDmCreationRef: curPendingDmCreationRef,
        activeDmIdRef: curActiveDmIdRef,
        sessionUserId: curSessionUserId,
        isGuest: curIsGuest,
        allowQaLocalDemo: curAllowQaLocalDemo,
        nickname: curNickname,
        uni: curUni,
        setDmThreads: curSetDmThreads,
        setActiveDmId: curSetActiveDmId,
        markDmThreadRead: curMarkDmThreadRead,
        showToast: curShowToast,
      } = latestRef.current;

      const cleanName = payload.name.trim();
      const initText = payload.initialMessage?.trim() ?? '';
      const hasAttachment = Boolean(payload.initialExtra?.mediaUrl || payload.initialExtra?.fileName);
      const hasInitialMsg = Boolean(initText || hasAttachment);
      if (!cleanName) return Promise.resolve(null);
      const primaryMemberId = payload.members?.[0]?.id;
      if (
        curTutorialLiveRef.current ||
        isTutorialDemoDmThread({
          id: payload.clientTempId || '',
          name: cleanName,
          sub: payload.sub || '',
          profileId: primaryMemberId,
          members: payload.members,
        })
      ) {
        return Promise.resolve(null);
      }
      const existing =
        payload.category === '友だち'
          ? curDmThreadsRef.current.find(
              (t) =>
                t.category === '友だち' &&
                ((payload.clientTempId && t.clientTempId === payload.clientTempId) ||
                  t.name === cleanName ||
                  (primaryMemberId &&
                    (t.profileId === primaryMemberId ||
                      t.members?.some((m) => m.id === primaryMemberId))))
            )
          : undefined;
      if (existing) {
        curMarkDmThreadRead(existing.id);
        curSetActiveDmId(existing.id);
        if (hasInitialMsg) {
          const existingRoomId = curDmTempIdMapRef.current.get(existing.id) ?? existing.id;
          const sendText = initText || 'メディアを送信しました';
          const msgId =
            payload.initialExtra?.id && UUID_RE.test(payload.initialExtra.id)
              ? payload.initialExtra.id
              : generateClientMessageUuid();
          const sentIso = new Date().toISOString();
          const isRemote = Boolean(curSessionUserId && UUID_RE.test(existingRoomId));
          curSetDmThreads((prev) =>
            prev.map((t) =>
              t.id === existing.id || t.id === existingRoomId
                ? {
                    ...t,
                    unread: false,
                    time: 'たった今',
                    lastMessageAt: sentIso,
                    messages: [
                      ...t.messages,
                      {
                        id: msgId,
                        from: 'me',
                        text: sendText,
                        time: 'たった今',
                        createdAtIso: sentIso,
                        deliveryStatus: isRemote ? 'sending' : 'sent',
                        ...(payload.initialExtra ?? {}),
                      },
                    ],
                  }
                : t
            )
          );
          if (isRemote && curSessionUserId) {
            return sendRemoteDmMessage(existingRoomId, curSessionUserId, sendText, {
              ...(payload.initialExtra ?? {}),
              id: msgId,
            }).then((res) => {
              curSetDmThreads((prev) =>
                prev.map((t) =>
                  t.id === existing.id || t.id === existingRoomId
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
              if (!res.ok && res.error) curShowToast(`送信同期に失敗しました: ${res.error}`);
              return { threadId: existing.id, remoteRoomId: existingRoomId, messageSent: res.ok };
            });
          }
        }
        const resolvedExisting = curDmTempIdMapRef.current.get(existing.id) ?? existing.id;
        return Promise.resolve({
          threadId: existing.id,
          remoteRoomId: UUID_RE.test(resolvedExisting) ? resolvedExisting : null,
          messageSent: true,
        });
      }
      const stamp = Date.now();
      const tempId = payload.clientTempId || `dm_custom_${stamp}`;
      const sysIso = new Date(stamp - (hasInitialMsg ? 1 : 0)).toISOString();
      const msgIso = new Date(stamp).toISOString();
      const myNick = (curNickname || 'あなた').trim();
      // KakaoTalk parity: Group/Circle chats show a creation system banner from the start;
      // 1:1 DMs start cleanly without injecting a post-message "joined" banner.
      const sysMsg: ChatMessage | null =
        payload.category === 'サークル'
          ? {
              id: generateClientMessageUuid(),
              from: 'system',
              sysKind: 'create',
              actorName: myNick,
              text: buildChatSystemEventText('create', myNick, cleanName),
              time: 'たった今',
              createdAtIso: sysIso,
            }
          : null;
      const memberUuids = (payload.members ?? [])
        .map((m) => m.id)
        .filter((id) => UUID_RE.test(id));
      const useRemoteRoom = Boolean(
        curSessionUserId &&
          UUID_RE.test(curSessionUserId) &&
          (!IS_DEMO_SEED_ENABLED || memberUuids.length > 0)
      );
      const initMsgUuid =
        payload.initialExtra?.id && UUID_RE.test(payload.initialExtra.id)
          ? payload.initialExtra.id
          : generateClientMessageUuid();
      const initialMessages: ChatMessage[] = [
        ...(sysMsg ? [sysMsg] : []),
        ...(hasInitialMsg
          ? [
              {
                id: initMsgUuid,
                from: 'me' as const,
                text: initText || 'メディアを送信しました',
                time: 'たった今',
                createdAtIso: msgIso,
                deliveryStatus: (useRemoteRoom ? 'sending' : 'sent') as 'sending' | 'sent',
                ...(payload.initialExtra ?? {}),
              },
            ]
          : []),
      ];
      curSetDmThreads((prev) => [
        {
          id: tempId,
          clientTempId: tempId,
          ...(payload.category === '友だち' && payload.members?.length === 1 && payload.members[0]?.id
            ? { profileId: payload.members[0].id }
            : {}),
          category: payload.category,
          name: cleanName,
          sub:
            payload.sub?.trim() ||
            payload.circleBadge?.label ||
            (payload.category === 'サークル' ? 'グループチャット' : '友だち'),
          doodleIdx: payload.doodleIdx ?? (cleanName.length * 3) % 35,
          unread: false,
          time: 'たった今',
          lastMessageAt: msgIso,
          circleBadge: payload.circleBadge ?? null,
          members: payload.members,
          managerNames: payload.category === 'サークル' ? [myNick] : undefined,
          messages: initialMessages,
        },
        ...prev,
      ]);
      curSetActiveDmId(tempId);
      if (useRemoteRoom && curSessionUserId) {
        let msgSentOk = true;
        const roomPromise = createRemoteChatRoom({
          universityId: getUniversityId(curUni),
          creatorId: curSessionUserId,
          roomType: payload.category === 'サークル' ? 'circle' : 'friend',
          title: cleanName,
          circleBadge: payload.circleBadge,
          memberUserIds: memberUuids,
          ...(sysMsg ? { initialSystemId: sysMsg.id, initialSystemText: sysMsg.text } : {}),
          ...(hasInitialMsg
            ? {
                initialMessage: initText || 'メディアを送信しました',
                initialExtra: { ...(payload.initialExtra ?? {}), id: initMsgUuid },
              }
            : {}),
        }).then((res) => {
          if (!res.ok || !res.roomId) {
            msgSentOk = false;
            if (res.error) curShowToast(`リモート同期待機中: ${res.error}`);
            if (hasInitialMsg) {
              curSetDmThreads((prev) =>
                prev.map((t) =>
                  t.id === tempId
                    ? {
                        ...t,
                        messages: t.messages.map((m) =>
                          m.id === initMsgUuid ? { ...m, deliveryStatus: 'failed' as const } : m
                        ),
                      }
                    : t
                )
              );
            }
            return null;
          }
          const rid = res.roomId;
          msgSentOk = res.messageSent !== false;
          curDmTempIdMapRef.current.set(tempId, rid);
          if (curDmPrefsRef.current.deleted.includes(rid) || curDmPrefsRef.current.deleted.includes(tempId)) {
            saveDmThreadPrefs(
              curSessionUserId,
              removeDeletedThreadPrefs(curDmPrefsRef.current, [rid, tempId])
            );
          }
          curMarkDmThreadRead(rid);
          curSetDmThreads((prev) =>
            prev.map((t) =>
              t.id === tempId
                ? {
                    ...t,
                    id: rid,
                    clientTempId: t.clientTempId ?? tempId,
                    messages: hasInitialMsg
                      ? t.messages.map((m) =>
                          m.id === initMsgUuid
                            ? { ...m, deliveryStatus: msgSentOk ? ('sent' as const) : ('failed' as const) }
                            : m
                        )
                      : t.messages,
                  }
                : t
            )
          );
          curSetActiveDmId((cur) => (cur === tempId ? rid : cur));
          if (!msgSentOk && res.error) {
            curShowToast(`送信同期に失敗しました: ${res.error}`);
          }
          return rid;
        }).finally(() => {
          curPendingDmCreationRef.current.delete(tempId);
        });
        curPendingDmCreationRef.current.set(tempId, roomPromise);
        return roomPromise.then((rid) => ({
          threadId: rid ?? tempId,
          remoteRoomId: rid,
          messageSent: Boolean(rid && msgSentOk),
        }));
      } else if (
        shouldPreserveQaDemoData(curAllowQaLocalDemo, curIsGuest, curSessionUserId) &&
        !curTutorialLiveRef.current &&
        initText
      ) {
        const replyText = generateQaDmReply(cleanName, initText, payload.category);
        scheduleQaTypingFlow(tempId, initText, replyText, () => {
          const replyIso = new Date().toISOString();
          const isViewing = curActiveDmIdRef.current === tempId;
          curSetDmThreads((prev) =>
            prev.map((t) =>
              t.id === tempId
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
      return Promise.resolve({ threadId: tempId, remoteRoomId: null, messageSent: true });
    },
    [scheduleQaTypingFlow]
  );

  const handleDeleteDmThread = useCallback((threadId: string) => {
    const {
      dmTempIdMapRef: curDmTempIdMapRef,
      dmThreads: curDmThreads,
      dmPrefsRef: curDmPrefsRef,
      sessionUserId: curSessionUserId,
      activeDmId: curActiveDmId,
      showToast: curShowToast,
      markDmThreadRead: curMarkDmThreadRead,
      setDmThreads: curSetDmThreads,
      setActiveDmId: curSetActiveDmId,
    } = latestRef.current;

    const resolvedThreadId = curDmTempIdMapRef.current.get(threadId) ?? threadId;
    const target = curDmThreads.find((t) => t.id === threadId || t.id === resolvedThreadId);
    if (target && isMandatoryUniversityNoticeThread(target)) {
      curShowToast('大学の教務・学事通知は削除できません（長押しで通知オフ可能）');
      return;
    }
    const nextDeletedPrefs = addDeletedThreadPref(
      addDeletedThreadPref(curDmPrefsRef.current, resolvedThreadId),
      threadId
    );
    saveDmThreadPrefs(curSessionUserId, nextDeletedPrefs);
    curMarkDmThreadRead(threadId);
    curSetDmThreads((prev) => prev.filter((t) => t.id !== threadId && t.id !== resolvedThreadId));
    if (curActiveDmId === threadId || curActiveDmId === resolvedThreadId) curSetActiveDmId(null);
    if (curSessionUserId && UUID_RE.test(resolvedThreadId)) {
      void leaveRemoteChatRoom(resolvedThreadId, curSessionUserId);
    }
  }, []);

  const handleLeaveDmThread = useCallback((threadId: string) => {
    const {
      dmTempIdMapRef: curDmTempIdMapRef,
      dmThreads: curDmThreads,
      dmPrefsRef: curDmPrefsRef,
      nickname: curNickname,
      sessionUserId: curSessionUserId,
      activeDmId: curActiveDmId,
      showToast: curShowToast,
      markDmThreadRead: curMarkDmThreadRead,
      setDmThreads: curSetDmThreads,
      setActiveDmId: curSetActiveDmId,
    } = latestRef.current;

    const resolvedThreadId = curDmTempIdMapRef.current.get(threadId) ?? threadId;
    const target = curDmThreads.find((t) => t.id === threadId || t.id === resolvedThreadId);
    if (!target) return;
    if (isMandatoryUniversityNoticeThread(target)) {
      curShowToast('大学の教務・学事通知からは退出できません');
      return;
    }
    const isGroupCircle = target.category === 'サークル';
    const myNick = (curNickname || 'あなた').trim();
    const nowIso = new Date().toISOString();
    saveDmThreadPrefs(
      curSessionUserId,
      addDeletedThreadPref(
        addDeletedThreadPref(curDmPrefsRef.current, resolvedThreadId),
        threadId
      )
    );
    curMarkDmThreadRead(threadId);
    curSetDmThreads((prev) =>
      prev
        .map((t) =>
          t.id === threadId || t.id === resolvedThreadId
            ? {
                ...t,
                members: (t.members ?? []).filter((m) => m.name !== myNick),
                messages: isGroupCircle
                  ? [
                      ...t.messages,
                      {
                        id: generateClientMessageUuid(),
                        from: 'system' as const,
                        sysKind: 'leave' as const,
                        actorName: myNick,
                        text: buildChatSystemEventText('leave', myNick, 'dm'),
                        time: 'たった今',
                        createdAtIso: nowIso,
                      },
                    ]
                  : t.messages,
              }
            : t
        )
        .filter((t) => t.id !== threadId && t.id !== resolvedThreadId)
    );
    if (curActiveDmId === threadId || curActiveDmId === resolvedThreadId) curSetActiveDmId(null);
    if (curSessionUserId && UUID_RE.test(resolvedThreadId)) {
      if (isGroupCircle) {
        void sendRemoteDmSystemEvent({
          roomId: resolvedThreadId,
          senderId: curSessionUserId,
          kind: 'leave',
          actorName: myNick,
          detail: 'dm',
        }).finally(() => {
          void leaveRemoteChatRoom(resolvedThreadId, curSessionUserId);
        });
      } else {
        void leaveRemoteChatRoom(resolvedThreadId, curSessionUserId);
      }
    }
  }, []);

  const handleRenameDmThread = useCallback((threadId: string, nextName: string) => {
    const {
      dmTempIdMapRef: curDmTempIdMapRef,
      nickname: curNickname,
      sessionUserId: curSessionUserId,
      setDmThreads: curSetDmThreads,
    } = latestRef.current;

    const resolvedThreadId = curDmTempIdMapRef.current.get(threadId) ?? threadId;
    const clean = nextName.trim();
    if (!clean) return;
    const myNick = (curNickname || 'あなた').trim();
    const sysMsgId = generateClientMessageUuid();
    const renameText = buildChatSystemEventText('rename', myNick, clean);
    const nowIso = new Date().toISOString();
    curSetDmThreads((prev) =>
      prev.map((t) =>
        t.id === threadId || t.id === resolvedThreadId
          ? {
              ...t,
              name: clean,
              category: t.category === '公式・通知' ? '公式・通知' : 'サークル',
              messages: [
                ...t.messages,
                {
                  id: sysMsgId,
                  from: 'system' as const,
                  sysKind: 'rename' as const,
                  actorName: myNick,
                  text: renameText,
                  time: 'たった今',
                  createdAtIso: nowIso,
                },
              ],
            }
          : t
      )
    );
    if (curSessionUserId && UUID_RE.test(resolvedThreadId)) {
      void renameRemoteChatRoom(resolvedThreadId, clean);
      void sendRemoteDmSystemEvent({
        roomId: resolvedThreadId,
        senderId: curSessionUserId,
        kind: 'rename',
        actorName: myNick,
        detail: clean,
        messageId: sysMsgId,
      });
    }
  }, []);

  const handleUpdateDmThreadCircleBadge = useCallback((threadId: string, nextBadge: CircleBadgeConfig | null) => {
    const {
      dmTempIdMapRef: curDmTempIdMapRef,
      sessionUserId: curSessionUserId,
      setDmThreads: curSetDmThreads,
    } = latestRef.current;

    const resolvedThreadId = curDmTempIdMapRef.current.get(threadId) ?? threadId;
    curSetDmThreads((prev) =>
      prev.map((t) => {
        if (t.id !== threadId && t.id !== resolvedThreadId) return t;
        const memberSub =
          t.members && t.members.length > 0
            ? `メンバー: ${t.members.map((m) => m.name).join('・')}`
            : 'グループチャット';
        return {
          ...t,
          circleBadge: nextBadge,
          sub: nextBadge?.label ?? (t.category === 'サークル' ? memberSub : t.sub),
        };
      })
    );
    if (curSessionUserId && UUID_RE.test(resolvedThreadId)) {
      void updateRemoteChatCircleBadge(resolvedThreadId, nextBadge);
    }
  }, []);

  const handleInviteToDmThread = useCallback((threadId: string, members: Array<{ id: string; name: string; sub: string; doodleIdx: number }>) => {
    if (members.length === 0) return;
    const {
      dmTempIdMapRef: curDmTempIdMapRef,
      nickname: curNickname,
      faculty: curFaculty,
      year: curYear,
      doodleIdx: curDoodleIdx,
      sessionUserId: curSessionUserId,
      setDmThreads: curSetDmThreads,
    } = latestRef.current;

    const resolvedThreadId = curDmTempIdMapRef.current.get(threadId) ?? threadId;
    const names = members.map((m) => m.name).join('・');
    const nowIso = new Date().toISOString();
    const myNick = (curNickname || 'あなた').trim();
    const sysMsgId = generateClientMessageUuid();
    const inviteText = buildChatSystemEventText('invite', names);
    curSetDmThreads((prev) =>
      prev.map((t) => {
        if (t.id !== threadId && t.id !== resolvedThreadId) return t;
        const isExistingGroup = t.category === 'サークル';
        const existingMembers: DmThreadMember[] =
          t.members && t.members.length > 0
            ? t.members
            : isExistingGroup
              ? []
              : [
                  {
                    id: 'self',
                    name: myNick,
                    sub: [curFaculty, curYear].filter(Boolean).join(' ') || '管理者',
                    doodleIdx: curDoodleIdx,
                    role: 'manager',
                  },
                  {
                    id: `partner_${t.id}`,
                    name: t.name,
                    sub: t.sub || '友だち',
                    doodleIdx: t.doodleIdx,
                    role: 'member',
                  },
                ];
        const existingNames = new Set(existingMembers.map((m) => m.name));
        const addedMembers: DmThreadMember[] = members
          .filter((m) => !existingNames.has(m.name))
          .map((m) => ({ ...m, role: 'member' }));
        const nextMembers = [...existingMembers, ...addedMembers];
        const nextName = isExistingGroup ? t.name : `${t.name}・${names}`;
        const nextSub = `メンバー: ${nextMembers.map((m) => m.name).join('・')}`;
        return {
          ...t,
          category: t.category === '公式・通知' ? '公式・通知' : 'サークル',
          name: nextName,
          sub: nextSub,
          time: 'たった今',
          lastMessageAt: nowIso,
          members: nextMembers,
          managerNames: Array.from(
            new Set([...(t.managerNames ?? []), myNick])
          ),
          messages: [
            ...t.messages,
            {
              id: sysMsgId,
              from: 'system' as const,
              sysKind: 'invite' as const,
              actorName: names,
              text: inviteText,
              time: 'たった今',
              createdAtIso: nowIso,
            },
          ],
        };
      })
    );
    if (curSessionUserId && UUID_RE.test(resolvedThreadId)) {
      const invitedUuids = members.map((m) => m.id).filter((id) => UUID_RE.test(id));
      if (invitedUuids.length > 0) {
        void inviteRemoteChatMembers(resolvedThreadId, invitedUuids);
      }
      void sendRemoteDmSystemEvent({
        roomId: resolvedThreadId,
        senderId: curSessionUserId,
        kind: 'invite',
        actorName: names,
        text: inviteText,
        messageId: sysMsgId,
      });
    }
  }, []);

  const handleKickDmThreadMember = useCallback((threadId: string, memberId: string) => {
    const {
      dmTempIdMapRef: curDmTempIdMapRef,
      sessionUserId: curSessionUserId,
      setDmThreads: curSetDmThreads,
    } = latestRef.current;

    const resolvedThreadId = curDmTempIdMapRef.current.get(threadId) ?? threadId;
    let remoteKickPayload: { msgId: string; text: string; actorName: string } | null = null;
    curSetDmThreads((prev) =>
      prev.map((t) => {
        if ((t.id !== threadId && t.id !== resolvedThreadId) || !t.members) return t;
        const target = t.members.find((m) => m.id === memberId);
        if (!target) return t;
        const managerCount = t.members.filter((m) => m.role === 'manager').length;
        if (target.role === 'manager' && managerCount <= 1) return t;
        const nextMembers = t.members.filter((m) => m.id !== memberId);
        const kickText = buildChatSystemEventText('kick', target.name, 'dm');
        const sysMsgId = generateClientMessageUuid();
        remoteKickPayload = { msgId: sysMsgId, text: kickText, actorName: target.name };
        return {
          ...t,
          members: nextMembers,
          sub: `メンバー: ${nextMembers.map((m) => m.name).join('・')}`,
          messages: [
            ...t.messages,
            {
              id: sysMsgId,
              from: 'system' as const,
              sysKind: 'kick' as const,
              actorName: target.name,
              text: kickText,
              time: 'たった今',
              createdAtIso: new Date().toISOString(),
            },
          ],
        };
      })
    );
    if (remoteKickPayload && curSessionUserId && UUID_RE.test(resolvedThreadId)) {
      const ev = remoteKickPayload as { msgId: string; text: string; actorName: string };
      void sendRemoteDmSystemEvent({
        roomId: resolvedThreadId,
        senderId: curSessionUserId,
        kind: 'kick',
        actorName: ev.actorName,
        text: ev.text,
        messageId: ev.msgId,
      });
    }
  }, []);

  const handleApplyOfficialAccount = useCallback(
    async (payload: { organizationName: string; departmentRole: string; officialEmail: string }) => {
      const { sessionUserId: curSessionUserId, uni: curUni, showToast: curShowToast } = latestRef.current;
      try {
        await applyRemoteOfficialAccount({
          userId: curSessionUserId,
          uni: curUni,
          organizationName: payload.organizationName,
          departmentRole: payload.departmentRole,
          officialEmail: payload.officialEmail,
          badgeTier: 'official_verified',
        });
      } catch {
        curShowToast('申請できませんでした。時間をおいて試してください');
      }
    },
    []
  );

  const handleApplyCancelNoticeToTimetable = useCallback((noticeText: string) => {
    latestRef.current.setScheduleNoticeDraft({
      noticeText,
      closeDmOnApply: true,
    });
  }, []);

  const handleClearExternalOpenGroupId = useCallback(() => {
    const p = latestRef.current;
    p.setPendingGroupInviteId(null);
    p.setPendingGroupOpenMode('detail');
  }, []);

  return {
    ...messagingActions,
    ...komaTomoActions,
    applyPushNavigation,
    handleMessageFleaSeller,
    handleSendMessageFromMap,
    handleCreateDmThread,
    handleDeleteDmThread,
    handleLeaveDmThread,
    handleRenameDmThread,
    handleUpdateDmThreadCircleBadge,
    handleInviteToDmThread,
    handleKickDmThreadMember,
    handleApplyOfficialAccount,
    handleApplyCancelNoticeToTimetable,
    handleClearExternalOpenGroupId,
  };
}
