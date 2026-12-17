'use client';

import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import type { ScheduleNoticeDraft } from '@/components/ScheduleNoticeApplyModal';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import {
  DEMO_DM_THREAD_IDS,
  IS_DEMO_SEED_ENABLED,
  isTutorialDemoDmThread,
  shouldPreserveQaDemoData,
} from '@/data/seedCore';
import { fetchIncomingIcebreakerRequests, type IncomingIcebreakerRequest } from '@/lib/campusFeedService';
import { generateClientMessageUuid } from '@/lib/chatEngine';
import { buildChatSystemEventText } from '@/lib/chatMessageEnvelope';
import { consumeTalkRequestAtomic } from '@/lib/iapService';
import {
  applyRemoteOfficialAccount,
  createRemoteChatRoom,
  fetchRemoteDmRoomMessages,
  fetchRemoteRoomPeerReadAtMs,
  getUniversityId,
  inviteRemoteChatMembers,
  leaveRemoteChatRoom,
  openOrCreateFleaMarketDmRemote,
  renameRemoteChatRoom,
  saveRemoteIdentityProfile,
  sendRemoteDmMessage,
  sendRemoteDmSystemEvent,
  subscribeRemoteDmRoomMessages,
  toggleRemoteKomaLike,
  updateRemoteChatCircleBadge,
} from '@/lib/komanaviService';
import { ensureNativePushChannel } from '@/lib/liveLocationAndPush';
import {
  createOrGetLiveKomaThread,
  fetchLiveBoardPosts,
  markLiveOneTimePhotoOpenedRemote,
  sendLiveKomaMessageRemote,
  syncKomaPhotosToStorage,
  upsertLiveKomaProfile,
} from '@/lib/liveSocialService';
import { dedupeOneTimeSystemMessages } from '@/lib/localChatMerge';
import { closeAllOverlays } from '@/lib/overlayNavigation';
import {
  buildAdminExternalUrl,
  consumePendingPushNavigation,
  parsePushNavigatePayload,
  resolveHomeNoticeDeepLinkForPush,
  resolveTargetChapterForPush,
  setActiveForegroundChatRoom,
  type HomeNoticeDeepLinkTarget,
  type PushNavigatePayload,
} from '@/lib/pushNavigation';
import {
  computeReadDelayMs,
  computeTypingDelayMs,
  generateQaDmReply,
  generateQaKomaReply,
} from '@/lib/qaLiveSimulation';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { sortMessagesChronologically } from '@/lib/threadSort';
import { isMandatoryUniversityNoticeThread } from '@/lib/universityNoticeService';
import {
  addDeletedThreadPref,
  removeDeletedThreadPrefs,
  saveDmThreadPrefs,
  type DmThreadPrefs,
} from '@/lib/unreadState';
import type {
  CampusMapData,
  CampusName,
  ChatMessage,
  CircleBadgeConfig,
  DmThread,
  DmThreadMember,
  KomaPhotoItem,
  KomaProfile,
  KomaPurposeBadge,
  KomaSpecs,
  KomaThread,
  PlanCode,
  PostItem,
  TimetableCourse,
  UniversityName,
} from '@/types/komanavi';
import type { LegalDocTab } from '@/data/legalDocuments';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type StateSetter<T> = (value: T | ((prev: T) => T)) => void;

export interface ExternalKomaTarget {
  seq: number;
  kind: 'koma_dm' | 'koma_match' | 'talk_request' | 'feed_comment';
  threadId?: string;
  profileId?: string;
  postId?: string;
}

export interface UseChatAndKomaActionsParams {
  hydrated: boolean;
  onboarded: boolean;
  isGuest: boolean;
  isAdminUser: boolean;
  allowQaLocalDemo: boolean;
  sessionUserId: string | null;
  uni: UniversityName;
  email: string;
  nickname: string;
  faculty: string;
  year: string;
  doodleIdx: number;
  customPhotoUrl: string | null;
  selectedCampus: CampusName;
  activePlan: PlanCode;
  plans: Record<PlanCode, TimetableCourse[]>;
  posts: PostItem[];
  dmThreads: DmThread[];
  activeDmId: string | null;
  komaProfiles: KomaProfile[];
  komaThreads: KomaThread[];
  dailyLikesUsed: number;
  purchasedLikes: number;
  dmThreadsRef: React.MutableRefObject<DmThread[]>;
  dmPrefsRef: React.MutableRefObject<DmThreadPrefs>;
  activeDmIdRef: React.MutableRefObject<string | null>;
  dmTempIdMapRef: React.MutableRefObject<Map<string, string>>;
  pendingDmCreationRef: React.MutableRefObject<Map<string, Promise<string | null>>>;
  komaTempIdMapRef: React.MutableRefObject<Map<string, string>>;
  pendingKomaCreationRef: React.MutableRefObject<Map<string, Promise<string | null>>>;
  tutorialLiveRef: React.MutableRefObject<boolean>;
  previousMainChapter: React.MutableRefObject<number>;
  setPosts: StateSetter<PostItem[]>;
  setDmThreads: StateSetter<DmThread[]>;
  setActiveDmId: StateSetter<string | null>;
  setKomaProfiles: StateSetter<KomaProfile[]>;
  setKomaThreads: StateSetter<KomaThread[]>;
  setNickname: StateSetter<string>;
  setDailyLikesUsed: StateSetter<number>;
  setPurchasedLikes: StateSetter<number>;
  setMyKonomiCards: StateSetter<string[]>;
  setMySpecs: StateSetter<KomaSpecs>;
  setMyPhotos: StateSetter<KomaPhotoItem[]>;
  setKomaGenderSelf: StateSetter<'男性' | '女性' | '非公開'>;
  setKomaPurposeBadge: StateSetter<KomaPurposeBadge>;
  setKomaShowGender: StateSetter<boolean>;
  setKomaShowFaculty: StateSetter<boolean>;
  setKomaShowGrade: StateSetter<boolean>;
  setMyQaAnswers: StateSetter<Array<{ q: string; a: string }>>;
  setMyPrivateCustomCards: StateSetter<string[]>;
  setCampusData: StateSetter<Record<CampusName, CampusMapData>>;
  setIncomingIcebreakerRequests: React.Dispatch<React.SetStateAction<IncomingIcebreakerRequest[]>>;
  setForegroundPushBanner: React.Dispatch<React.SetStateAction<PushNavigatePayload | null>>;
  setPendingBoardPostId: StateSetter<string | null>;
  setPendingGroupInviteId: StateSetter<string | null>;
  setPendingGroupOpenMode: React.Dispatch<React.SetStateAction<'chat' | 'detail'>>;
  setExternalKomaTarget: React.Dispatch<React.SetStateAction<ExternalKomaTarget | null>>;
  setPendingTimetableCourseTarget: React.Dispatch<React.SetStateAction<{ courseName?: string; token: string } | null>>;
  setPendingHomeNoticeTarget: React.Dispatch<React.SetStateAction<(HomeNoticeDeepLinkTarget & { token: string }) | null>>;
  setShowNotificationInbox: React.Dispatch<React.SetStateAction<boolean>>;
  setShowRankSheet: React.Dispatch<React.SetStateAction<boolean>>;
  setLegalCenterState: React.Dispatch<React.SetStateAction<{ tab: LegalDocTab; reportTarget?: string | null } | null>>;
  setCourseSearchOpen: StateSetter<boolean>;
  setShowAttModal: React.Dispatch<React.SetStateAction<boolean>>;
  setShowMyPage: React.Dispatch<React.SetStateAction<boolean>>;
  setFocusMyPageSection: React.Dispatch<React.SetStateAction<'byok' | 'support' | null>>;
  setScheduleNoticeDraft: React.Dispatch<React.SetStateAction<ScheduleNoticeDraft | null>>;
  markDmThreadRead: (threadId: string) => void;
  markKomaThreadRead: (threadId: string) => void;
  switchChapter: (targetIdx: number, durationMs?: number) => void;
  syncFromSupabase: (uid: string, fallbackUni: UniversityName) => Promise<void>;
  requireAuthGate: (reasonText: string, title?: string) => void;
  showToast: (msg: string) => void;
}

export function useChatAndKomaActions(params: UseChatAndKomaActionsParams) {
  const {
    hydrated,
    onboarded,
    isGuest,
    sessionUserId,
    dmThreads,
    activeDmId,
    dmThreadsRef,
    setDmThreads,
    setActiveDmId,
    setIncomingIcebreakerRequests,
    markDmThreadRead,
  } = params;

  const latestRef = useRef(params);
  latestRef.current = params;

  const [pendingColdPushPayload, setPendingColdPushPayload] = useState<PushNavigatePayload | null>(null);
  const [pendingColdDmRoomId, setPendingColdDmRoomId] = useState<string | null>(null);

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

  useEffect(() => {
    if (isGuest || !onboarded || !sessionUserId || !UUID_RE.test(sessionUserId) || !isSupabaseConfigured || !supabase) {
      return;
    }
    const client = supabase;
    let active = true;
    const refreshIncoming = () => {
      void fetchIncomingIcebreakerRequests(sessionUserId).then((items) => {
        if (active) setIncomingIcebreakerRequests(items);
      });
    };
    refreshIncoming();
    const channel = client
      .channel(`komanavi-icebreakers-${sessionUserId}-${Date.now()}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'campus_icebreaker_requests',
          filter: `recipient_id=eq.${sessionUserId}`,
        },
        refreshIncoming
      )
      .subscribe();
    return () => {
      active = false;
      void client.removeChannel(channel);
    };
  }, [isGuest, onboarded, sessionUserId, setIncomingIcebreakerRequests]);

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

  const handleApplyCancelNoticeToTimetable = useCallback((noticeText: string) => {
    latestRef.current.setScheduleNoticeDraft({
      noticeText,
      closeDmOnApply: true,
    });
  }, []);

  const handleExitKomaChapter = useCallback(() => {
    const p = latestRef.current;
    p.switchChapter(p.previousMainChapter.current);
  }, []);

  const handleClearExternalOpenGroupId = useCallback(() => {
    const p = latestRef.current;
    p.setPendingGroupInviteId(null);
    p.setPendingGroupOpenMode('detail');
  }, []);

  const handleClearExternalOpenKomaTarget = useCallback(() => {
    latestRef.current.setExternalKomaTarget(null);
  }, []);

  const handleRespondIcebreakerRequest = useCallback((reqId: string) => {
    latestRef.current.setIncomingIcebreakerRequests((prev) => prev.filter((r) => r.id !== reqId));
  }, []);

  const handleToggleKomaLike = useCallback((profileId: string, likeMessage?: string, isFreePick?: boolean) => {
    if (!FIRST_RELEASE_FEATURE_FLAGS.enableKomaPersonalRequests) return;
    const {
      komaProfiles: curKomaProfiles,
      komaThreads: curKomaThreads,
      dailyLikesUsed: curDailyLikesUsed,
      purchasedLikes: curPurchasedLikes,
      sessionUserId: curSessionUserId,
      showToast: curShowToast,
      setDailyLikesUsed: curSetDailyLikesUsed,
      setPurchasedLikes: curSetPurchasedLikes,
      setKomaProfiles: curSetKomaProfiles,
      setKomaThreads: curSetKomaThreads,
    } = latestRef.current;

    const target = curKomaProfiles.find((p) => p.id === profileId);
    if (target?.liked && !likeMessage) {
      curShowToast('送信済みのリクエストは取り消せません');
      return;
    }
    const nextLiked = true;
    const consumesQuota = Boolean(target && !target.liked && (!isFreePick || likeMessage));
    const isMutualMatch = Boolean(target?.receivedLike);
    if (consumesQuota) {
      void consumeTalkRequestAtomic({
        targetUserId: profileId,
        message: likeMessage,
        currentFreeUsed: curDailyLikesUsed,
        currentBonusStock: curPurchasedLikes,
      }).then((res) => {
        if (res.ok) {
          curSetDailyLikesUsed(res.dailyFreeUsed);
          curSetPurchasedLikes(res.bonusRequestStock);
        }
      });
    }
    curSetKomaProfiles((prev) =>
      prev.map((p) => {
        if (p.id !== profileId) return p;
        return {
          ...p,
          liked: nextLiked,
          matched: isMutualMatch ? true : p.matched,
          likeMessage: likeMessage ?? p.likeMessage,
        };
      })
    );
    if (isMutualMatch && target && !curKomaThreads.some((t) => t.profileId === target.id)) {
      curSetKomaThreads((prev) => [
        {
          id: `kth_match_${target.id}`,
          profileId: target.id,
          name: target.name,
          sub: target.sub,
          doodleIdx: target.doodleIdx,
          unread: true,
          time: 'たった今',
          messages: [
            {
              id: `km_match_${Date.now()}`,
              from: 'them',
              type: 'text',
              text: likeMessage
                ? `トークリクエストありがとうございます！「${likeMessage}」よろしくお願いします！`
                : target.receivedMessage || 'よろしくお願いします！',
              time: 'たった今',
            },
          ],
        },
        ...prev,
      ]);
    }
    if (curSessionUserId && UUID_RE.test(profileId)) {
      void toggleRemoteKomaLike(curSessionUserId, profileId, nextLiked, likeMessage, isMutualMatch);
    }
  }, []);

  const handleCreatePrivateKonomiCard = useCallback((label: string) => {
    latestRef.current.setMyPrivateCustomCards((prev) => (prev.includes(label) ? prev : [label, ...prev]));
  }, []);

  const handleUpdateMyKomaProfile = useCallback(
    (next: {
      nickname?: string;
      konomiCards: string[];
      specs: KomaSpecs;
      photos: KomaPhotoItem[];
      gender?: '男性' | '女性' | '非公開';
      purposeBadge: KomaPurposeBadge;
      showGender?: boolean;
      showFaculty: boolean;
      showGrade: boolean;
      qa?: Array<{ q: string; a: string }>;
    }) => {
      const {
        nickname: curNickname,
        sessionUserId: curSessionUserId,
        customPhotoUrl: curCustomPhotoUrl,
        doodleIdx: curDoodleIdx,
        email: curEmail,
        uni: curUni,
        faculty: curFaculty,
        year: curYear,
        plans: curPlans,
        activePlan: curActivePlan,
        setNickname: curSetNickname,
        setMyKonomiCards: curSetMyKonomiCards,
        setMySpecs: curSetMySpecs,
        setMyPhotos: curSetMyPhotos,
        setKomaGenderSelf: curSetKomaGenderSelf,
        setKomaPurposeBadge: curSetKomaPurposeBadge,
        setKomaShowGender: curSetKomaShowGender,
        setKomaShowFaculty: curSetKomaShowFaculty,
        setKomaShowGrade: curSetKomaShowGrade,
        setMyQaAnswers: curSetMyQaAnswers,
        showToast: curShowToast,
      } = latestRef.current;

      const cleanNick = typeof next.nickname === 'string' ? next.nickname.trim().slice(0, 24) : '';
      const effectiveNickname = cleanNick || curNickname || '学生';
      if (cleanNick && cleanNick !== curNickname) {
        curSetNickname(cleanNick);
        if (curSessionUserId) {
          void saveRemoteIdentityProfile({
            nickname: cleanNick,
            avatarType: curCustomPhotoUrl ? 'photo' : 'doodle',
            customPhotoUrl: curCustomPhotoUrl,
            doodleIdx: curDoodleIdx,
          }).then((result) => {
            if (!result.ok) curShowToast(result.error || 'ニックネームを同期できませんでした');
          });
        }
      }
      curSetMyKonomiCards(next.konomiCards);
      curSetMySpecs(next.specs);
      curSetMyPhotos(next.photos);
      curSetKomaGenderSelf('非公開');
      curSetKomaPurposeBadge(next.purposeBadge);
      curSetKomaShowGender(false);
      curSetKomaShowFaculty(next.showFaculty);
      curSetKomaShowGrade(next.showGrade);
      if (Array.isArray(next.qa)) curSetMyQaAnswers(next.qa);

      const activeUid = curSessionUserId || curEmail || 'local-student';
      const activeUniId = getUniversityId(curUni);
      const yearNum = Number(curYear.match(/^(\d)/)?.[1] ?? '2');
      void syncKomaPhotosToStorage(activeUid, next.photos).then(async (uploadedPhotos) => {
        curSetMyPhotos(uploadedPhotos);
        if (!UUID_RE.test(activeUid)) return;
        const res = await upsertLiveKomaProfile({
          userId: activeUid,
          universityId: activeUniId,
          nickname: effectiveNickname,
          faculty: curFaculty,
          yearNum,
          showFaculty: next.showFaculty,
          showGrade: next.showGrade,
          purposeBadge: next.purposeBadge,
          konomiCards: next.konomiCards,
          specs: next.specs,
          photos: uploadedPhotos,
          freeSlots: (() => {
            const busy = new Set((curPlans[curActivePlan] ?? []).map((course) => `${course.day}-${course.period}`));
            const days = ['月曜', '火曜', '水曜', '木曜', '金曜'];
            const slots: string[] = [];
            for (let d = 0; d < 5; d += 1) for (let p = 1; p <= 5; p += 1) if (!busy.has(`${d}-${p}`)) slots.push(`${days[d]} ${p}限`);
            return slots;
          })(),
          qa: next.qa,
        });
        if (!res.ok) {
          curShowToast('プロフィールを保存できませんでした');
        }
      });
    },
    []
  );

  const handleStartKomaChat = useCallback(
    (
      profileId: string,
      peerFallback?: {
        name?: string;
        sub?: string;
        doodleIdx?: number;
        receivedRequest?: string;
        initialMessage?: string;
        onRemoteThreadReady?: (remoteThreadId: string) => void;
      }
    ) => {
      const {
        komaThreads: curKomaThreads,
        komaProfiles: curKomaProfiles,
        komaTempIdMapRef: curKomaTempIdMapRef,
        pendingKomaCreationRef: curPendingKomaCreationRef,
        sessionUserId: curSessionUserId,
        uni: curUni,
        allowQaLocalDemo: curAllowQaLocalDemo,
        isGuest: curIsGuest,
        tutorialLiveRef: curTutorialLiveRef,
        setKomaThreads: curSetKomaThreads,
      } = latestRef.current;

      const existing = curKomaThreads.find((t) => t.profileId === profileId);
      if (existing) {
        if (peerFallback?.receivedRequest) {
          const resolvedId = curKomaTempIdMapRef.current.get(existing.id) ?? existing.id;
          if (UUID_RE.test(resolvedId)) peerFallback.onRemoteThreadReady?.(resolvedId);
          return existing.id;
        }
        if (peerFallback?.initialMessage) {
          const initMsg = peerFallback.initialMessage;
          curSetKomaThreads((prev) =>
            prev.map((t) =>
              t.id === existing.id
                ? {
                    ...t,
                    time: 'たった今',
                    messages: [
                      ...t.messages,
                      {
                        id: `km_${Date.now()}`,
                        from: 'me',
                        type: 'text',
                        text: initMsg,
                        time: 'たった今',
                      },
                    ],
                  }
                : t
            )
          );
          if (curSessionUserId) {
            const resolvedExistingId = curKomaTempIdMapRef.current.get(existing.id) ?? existing.id;
            if (UUID_RE.test(resolvedExistingId)) {
              peerFallback?.onRemoteThreadReady?.(resolvedExistingId);
              void sendLiveKomaMessageRemote({
                threadId: resolvedExistingId,
                senderId: curSessionUserId,
                msgType: 'text',
                body: initMsg,
              });
            }
          }
        }
        return existing.id;
      }
      const prof = curKomaProfiles.find((p) => p.id === profileId);
      const newId = `kth_${Date.now()}`;
      const resolvedName = prof?.name ?? peerFallback?.name ?? 'キャンパスメンバー';
      const resolvedSub = prof?.sub ?? peerFallback?.sub ?? '在学生';
      const resolvedDoodle = prof?.doodleIdx ?? peerFallback?.doodleIdx ?? 0;
      // A received request belongs to the peer. Never echo it back as a new message.
      const fromRequest = peerFallback?.receivedRequest !== undefined;
      const initText = peerFallback?.receivedRequest ?? peerFallback?.initialMessage ??
        'フィード投稿を見ました！よかったらお話ししましょう';

      curSetKomaThreads((prev) => [
        {
          id: newId,
          clientTempId: newId,
          profileId,
          name: resolvedName,
          sub: resolvedSub,
          doodleIdx: resolvedDoodle,
          unread: false,
          time: 'たった今',
          messages: initText
            ? [
                {
                  id: `km_init_${Date.now()}`,
                  from: fromRequest ? 'them' : 'me',
                  type: 'text',
                  text: initText,
                  time: 'たった今',
                },
              ]
            : [],
        },
        ...prev,
      ]);
      if (curSessionUserId && UUID_RE.test(profileId)) {
        const creationPromise = createOrGetLiveKomaThread({
          universityId: getUniversityId(curUni),
          myUserId: curSessionUserId,
          peerUserId: profileId,
        }).then(async (remoteId) => {
          if (!remoteId) return null;
          curKomaTempIdMapRef.current.set(newId, remoteId);
          curSetKomaThreads((prev) =>
            prev.map((t) =>
              t.id === newId || t.clientTempId === newId
                ? { ...t, id: remoteId, clientTempId: newId }
                : t
            )
          );
          if (!fromRequest && initText) {
            await sendLiveKomaMessageRemote({
              threadId: remoteId,
              senderId: curSessionUserId,
              msgType: 'text',
              body: initText,
            });
          }
          peerFallback?.onRemoteThreadReady?.(remoteId);
          return remoteId;
        });
        curPendingKomaCreationRef.current.set(newId, creationPromise);
      } else if (
        !fromRequest &&
        shouldPreserveQaDemoData(curAllowQaLocalDemo, curIsGuest, curSessionUserId) &&
        !UUID_RE.test(profileId) &&
        !curTutorialLiveRef.current
      ) {
        const replyText = generateQaKomaReply(resolvedName, initText, false, [], resolvedSub);
        scheduleQaTypingFlow(newId, initText, replyText, () => {
          const replyIso = new Date().toISOString();
          curSetKomaThreads((prev) =>
            prev.map((t) =>
              t.id === newId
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
      return newId;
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

  const handlePromoteKomaToMap = useCallback((kthId: string) => {
    const {
      komaThreads: curKomaThreads,
      komaProfiles: curKomaProfiles,
      selectedCampus: curSelectedCampus,
      setKomaProfiles: curSetKomaProfiles,
      setDmThreads: curSetDmThreads,
      setCampusData: curSetCampusData,
    } = latestRef.current;

    const kth = curKomaThreads.find((t) => t.id === kthId);
    const prof = kth ? curKomaProfiles.find((p) => p.id === kth.profileId) : null;
    if (!prof) return;
    if (prof.promotedToMap) {
      return;
    }
    const newDmId = `dm_promoted_${prof.id}`;
    curSetKomaProfiles((prev) => prev.map((p) => (p.id === prof.id ? { ...p, promotedToMap: true } : p)));
    curSetDmThreads((prev) =>
      prev.some((t) => t.id === newDmId)
        ? prev
        : [
            {
              id: newDmId,
              category: '友だち',
              name: prof.name,
              sub: prof.sub,
              doodleIdx: prof.doodleIdx,
              unread: true,
              time: 'たった今',
              messages: [{ from: 'them', text: '追加ありがとう！アプリを開いているときにキャンパス周辺で合流しよう〜', time: 'たった今' }],
            },
            ...prev,
          ]
    );
    curSetCampusData((prev) => {
      const cur = prev[curSelectedCampus];
      if (!cur || cur.pins.some((p) => p.threadId === newDmId)) return prev;
      return {
        ...prev,
        [curSelectedCampus]: {
          ...cur,
          pins: [
            ...cur.pins,
            {
              id: `mp_promoted_${prof.id}`,
              threadId: newDmId,
              name: prof.name,
              sub: prof.sub,
              doodleIdx: prof.doodleIdx,
              lat: cur.center[0] + 0.0014,
              lng: cur.center[1] + 0.0016,
              zoneLabel: 'キャンパス外周 1km圏内',
            },
          ],
        },
      };
    });
  }, []);

  return {
    qaTypingThreadIds,
    qaUnreadPendingThreadIds,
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
    handleOpenDmThread,
    handleMarkDmThreadRead,
    handleEnsureDmRoomId,
    handleRetryDmMessage,
    handleSendDm,
    handleApplyCancelNoticeToTimetable,
    handleExitKomaChapter,
    handleClearExternalOpenGroupId,
    handleClearExternalOpenKomaTarget,
    handleRespondIcebreakerRequest,
    handleToggleKomaLike,
    handleCreatePrivateKonomiCard,
    handleUpdateMyKomaProfile,
    handleStartKomaChat,
    handleEnsureKomaThreadId,
    handleSendKomaText,
    handleSendKomaOneTimePhoto,
    handleMarkKomaOneTimeOpened,
    handleMarkKomaThreadRead,
    handlePromoteKomaToMap,
  };
}
