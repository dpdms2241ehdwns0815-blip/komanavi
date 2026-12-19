'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { applyRemoteOfficialAccount, getUniversityId } from '@/lib/komanaviService';
import { ensureNativePushChannel } from '@/lib/liveLocationAndPush';
import { fetchLiveBoardPosts } from '@/lib/liveSocialService';
import { closeAllOverlays } from '@/lib/overlayNavigation';
import {
  buildAdminExternalUrl,
  consumePendingPushNavigation,
  parsePushNavigatePayload,
  resolveHomeNoticeDeepLinkForPush,
  resolveTargetChapterForPush,
  type PushNavigatePayload,
} from '@/lib/pushNavigation';
import { useChatActions } from './useChatActions';
import { useKomaTomoActions } from './useKomaTomoActions';
import type { UseChatAndKomaActionsParams } from './useChatAndKomaActions.types';
export type { ExternalKomaTarget, UseChatAndKomaActionsParams } from './useChatAndKomaActions.types';

export function useChatAndKomaActions(params: UseChatAndKomaActionsParams) {
  const {
    hydrated,
    onboarded,
    dmThreads,
    setActiveDmId,
    markDmThreadRead,
  } = params;

  const latestRef = useRef(params);
  latestRef.current = params;

  const { scheduleQaTypingFlow, ...chatActions } = useChatActions(params);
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
    ...chatActions,
    ...komaTomoActions,
    applyPushNavigation,
    handleApplyOfficialAccount,
    handleApplyCancelNoticeToTimetable,
    handleClearExternalOpenGroupId,
  };
}
