'use client';

import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { insertInAppNotification, subscribeInAppNotifications } from '@/lib/komanaviService';
import { composeEffectiveNotices, findMatchingEnrolledCourse } from '@/lib/noticeEngine';
import { isSupabaseConfigured } from '@/lib/supabase';
import {
  fetchLiveAreaTransitNotices,
  loadTransitFollowPrefs,
  saveTransitFollowPrefs,
} from '@/lib/transitFollowService';
import { reconcileThreadReadState, type DmThreadPrefs, type RoomReadWatermark } from '@/lib/unreadState';
import {
  ensureMandatoryUniversityNoticeThread,
  isMandatoryUniversityNoticeThread,
  subscribeUniversityAcademicNotices,
  type LiveUniversityNoticeRow,
} from '@/lib/universityNoticeService';
import type {
  AppNotificationItem,
  CampusName,
  DmThread,
  NoticeItem,
  PlanCode,
  TimetableCourse,
  UniversityName,
} from '@/types/komanavi';

interface UseLiveNoticeAlertsOptions {
  hydrated: boolean;
  onboarded: boolean;
  uni: UniversityName;
  faculty: string;
  year: string;
  assignedCampus: CampusName | undefined;
  selectedCampus: CampusName;
  plans: Record<PlanCode, TimetableCourse[]>;
  activePlan: PlanCode;
  sessionUserId: string | null;
  email: string;
  remoteNotices: NoticeItem[];
  setRemoteNotices: React.Dispatch<React.SetStateAction<NoticeItem[]>>;
  officialAccountVerified: boolean;
  setOfficialAccountVerified: React.Dispatch<React.SetStateAction<boolean>>;
  officialAccountVerifiedRef: React.MutableRefObject<boolean>;
  setDmThreads: React.Dispatch<React.SetStateAction<DmThread[]>>;
  setNotifications: React.Dispatch<React.SetStateAction<AppNotificationItem[]>>;
  dmWatermarksRef: React.MutableRefObject<Record<string, RoomReadWatermark>>;
  dmPrefsRef: React.MutableRefObject<DmThreadPrefs>;
  blockedAuthorsRef: React.MutableRefObject<string[]>;
  activeDmIdRef: React.MutableRefObject<string | null>;
  localAlertedRefsRef: React.MutableRefObject<Set<string>>;
  persistedAlertRefsRef: React.MutableRefObject<Set<string>>;
}

/** Manages transit follow filters, mandatory academic notices, realtime notice alerts, and effective notices. */
export function useLiveNoticeAlerts({
  hydrated,
  onboarded,
  uni,
  faculty,
  year,
  assignedCampus,
  selectedCampus,
  plans,
  activePlan,
  sessionUserId,
  email,
  remoteNotices,
  setRemoteNotices,
  officialAccountVerified,
  setOfficialAccountVerified,
  officialAccountVerifiedRef,
  setDmThreads,
  setNotifications,
  dmWatermarksRef,
  dmPrefsRef,
  blockedAuthorsRef,
  activeDmIdRef,
  localAlertedRefsRef,
  persistedAlertRefsRef,
}: UseLiveNoticeAlertsOptions) {
  const [liveTransitNotices, setLiveTransitNotices] = useState<NoticeItem[]>([]);
  const [favoriteStations, setFavoriteStations] = useState<string[]>([]);
  const [favoriteLines, setFavoriteLines] = useState<string[]>([]);
  const [liveCancelNoticeRows, setLiveCancelNoticeRows] = useState<LiveUniversityNoticeRow[]>([]);

  useEffect(() => {
    officialAccountVerifiedRef.current = officialAccountVerified;
  }, [officialAccountVerified, officialAccountVerifiedRef]);

  useEffect(() => {
    const scope = sessionUserId || email || 'local';
    const prefs = loadTransitFollowPrefs(scope);
    setFavoriteStations(prefs.favoriteStations);
    setFavoriteLines(prefs.favoriteLines);
  }, [sessionUserId, email]);

  const handleToggleFavoriteStation = useCallback(
    (station: string) => {
      const clean = station.trim();
      if (!clean) return;
      const scope = sessionUserId || email || 'local';
      setFavoriteStations((prev) => {
        const next = prev.includes(clean) ? prev.filter((x) => x !== clean) : [...prev, clean];
        saveTransitFollowPrefs({ favoriteStations: next, favoriteLines }, scope);
        return next;
      });
    },
    [sessionUserId, email, favoriteLines]
  );

  const handleToggleFavoriteLine = useCallback(
    (line: string) => {
      const clean = line.trim();
      if (!clean) return;
      const scope = sessionUserId || email || 'local';
      setFavoriteLines((prev) => {
        const next = prev.includes(clean) ? prev.filter((x) => x !== clean) : [...prev, clean];
        saveTransitFollowPrefs({ favoriteStations, favoriteLines: next }, scope);
        return next;
      });
    },
    [sessionUserId, email, favoriteStations]
  );

  const handleAddCustomTransitFavorite = useCallback(
    (kind: 'station' | 'line', value: string) => {
      const clean = value.trim();
      if (!clean) return;
      const scope = sessionUserId || email || 'local';
      if (kind === 'station') {
        setFavoriteStations((prev) => {
          const next = prev.includes(clean) ? prev : [...prev, clean];
          saveTransitFollowPrefs({ favoriteStations: next, favoriteLines }, scope);
          return next;
        });
      } else {
        setFavoriteLines((prev) => {
          const next = prev.includes(clean) ? prev : [...prev, clean];
          saveTransitFollowPrefs({ favoriteStations, favoriteLines: next }, scope);
          return next;
        });
      }
    },
    [sessionUserId, email, favoriteStations, favoriteLines]
  );

  const refreshLiveTransit = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    const liveItems = await fetchLiveAreaTransitNotices({
      uni,
      campusName: assignedCampus || selectedCampus,
      favoriteLines,
      favoriteStations,
    });
    setLiveTransitNotices(liveItems);
  }, [uni, assignedCampus, selectedCampus, favoriteLines, favoriteStations]);

  useEffect(() => {
    if (!hydrated || !onboarded || !isSupabaseConfigured) return;
    void refreshLiveTransit();
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void refreshLiveTransit();
    }, 90_000);
    return () => clearInterval(timer);
  }, [hydrated, onboarded, refreshLiveTransit]);

  const notices = useMemo(
    () =>
      composeEffectiveNotices({
        uni,
        remoteNotices,
        liveTransitNotices,
        cancelNotices: liveCancelNoticeRows,
        enrolledCourses: plans[activePlan] ?? [],
        faculty,
        grade: year,
        campusName: assignedCampus || selectedCampus,
        favoriteStations,
        favoriteLines,
      }),
    [
      uni,
      remoteNotices,
      liveTransitNotices,
      liveCancelNoticeRows,
      plans,
      activePlan,
      faculty,
      year,
      assignedCampus,
      selectedCampus,
      favoriteStations,
      favoriteLines,
    ]
  );

  const prevUniForNoticesRef = useRef<UniversityName>(uni);
  useEffect(() => {
    if (prevUniForNoticesRef.current !== uni) {
      prevUniForNoticesRef.current = uni;
      setRemoteNotices([]);
      setOfficialAccountVerified(false);
      officialAccountVerifiedRef.current = false;
    }
    setLiveCancelNoticeRows([]);
    setDmThreads((prev) => ensureMandatoryUniversityNoticeThread(prev, uni, officialAccountVerifiedRef.current));

    return subscribeUniversityAcademicNotices({
      uni,
      onCancelRowsLoaded: (incomingRows) => {
        if (incomingRows.length === 0) return;
        setLiveCancelNoticeRows((prev) => {
          const byId = new Map<string, LiveUniversityNoticeRow>();
          for (const r of incomingRows) byId.set(r.id, r);
          for (const r of prev) if (!byId.has(r.id)) byId.set(r.id, r);
          return Array.from(byId.values()).slice(0, 30);
        });
      },
      onNoticesBatch: (incomingMsgs) => {
        if (incomingMsgs.length === 0) return;
        setDmThreads((prev) => {
          const ensured = ensureMandatoryUniversityNoticeThread(prev, uni, officialAccountVerifiedRef.current);
          const updated = ensured.map((t) => {
            if (!isMandatoryUniversityNoticeThread(t)) return t;
            const existingIds = new Set(t.messages.map((m) => m.id).filter(Boolean));
            const existingTexts = new Set(t.messages.map((m) => m.text));
            const fresh = incomingMsgs.filter((m) => (!m.id || !existingIds.has(m.id)) && !existingTexts.has(m.text));
            if (fresh.length === 0) return t;
            return {
              ...t,
              unread: true,
              time: fresh[fresh.length - 1]?.time || '最新',
              messages: [...t.messages, ...fresh],
            };
          });
          return reconcileThreadReadState({
            threads: updated,
            watermarks: dmWatermarksRef.current,
            deletedIds: dmPrefsRef.current.deleted,
            mutedIds: dmPrefsRef.current.muted,
            blockedIds: blockedAuthorsRef.current,
            activeThreadId: activeDmIdRef.current,
            protectedIds: updated.filter((t) => t.category === '公式・通知').map((t) => t.id),
          });
        });
      },
      onOfficialVerifiedDetected: (orgName, deptRole) => {
        officialAccountVerifiedRef.current = true;
        setOfficialAccountVerified(true);
        setDmThreads((prev) => {
          const ensured = ensureMandatoryUniversityNoticeThread(prev, uni, true);
          return ensured.map((t) => {
            if (!isMandatoryUniversityNoticeThread(t)) return t;
            const switchNotice = `【公式移行完了】ここから「${orgName}（${deptRole}）」公式認証アカウントによる直接配信に切り替わりました。`;
            const alreadyAdded = t.messages.some((m) => m.text === switchNotice);
            return {
              ...t,
              officialTier: 'official_verified',
              sub: `${orgName} · ${deptRole} · 公式認証済`,
              messages: alreadyAdded
                ? t.messages
                : [
                    ...t.messages,
                    { id: `uni_official_upgrade_${Date.now()}`, from: 'them', text: switchNotice, time: '公式移行' },
                  ],
            };
          });
        });
      },
    });
  }, [
    uni,
    setRemoteNotices,
    setOfficialAccountVerified,
    officialAccountVerifiedRef,
    setDmThreads,
    dmWatermarksRef,
    dmPrefsRef,
    blockedAuthorsRef,
    activeDmIdRef,
  ]);

  useEffect(() => {
    if (!sessionUserId || !isSupabaseConfigured) return;
    return subscribeInAppNotifications(sessionUserId, (incoming) => {
      setNotifications((prev) => {
        if (prev.some((n) => n.id === incoming.id)) return prev;
        return [incoming, ...prev].slice(0, 30);
      });
    });
  }, [sessionUserId, setNotifications]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onAttendanceRisk = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        sourceRef?: string;
        title?: string;
        body?: string;
      }>).detail;
      const sourceRef = detail?.sourceRef?.trim();
      const title = detail?.title?.trim();
      const body = detail?.body?.trim();
      if (!sourceRef || !title || !body) return;

      if (!localAlertedRefsRef.current.has(sourceRef)) {
        localAlertedRefsRef.current.add(sourceRef);
        setNotifications((prev) => {
          if (prev.some((n) => n.id === sourceRef || (n.title === title && n.body === body))) return prev;
          const item: AppNotificationItem = {
            id: sourceRef,
            kind: 'cancel',
            title,
            body,
            time: 'たった今',
            read: false,
            targetTab: 1,
          };
          return [item, ...prev].slice(0, 30);
        });
      }
      if (sessionUserId && !persistedAlertRefsRef.current.has(`${sessionUserId}:${sourceRef}`)) {
        persistedAlertRefsRef.current.add(`${sessionUserId}:${sourceRef}`);
        void insertInAppNotification({
          userId: sessionUserId,
          kind: 'cancel',
          title,
          body,
          targetTab: 1,
          sourceRef,
        });
      }
    };
    window.addEventListener('komanavi-attendance-risk', onAttendanceRisk);
    return () => window.removeEventListener('komanavi-attendance-risk', onAttendanceRisk);
  }, [sessionUserId, setNotifications, localAlertedRefsRef, persistedAlertRefsRef]);

  useEffect(() => {
    if (!hydrated) return;
    const enrolledCourses = plans[activePlan] ?? [];

    for (const row of liveCancelNoticeRows) {
      if (row.notice_type === 'academic') continue;
      const matched = findMatchingEnrolledCourse(enrolledCourses, row.course_title, row.detail);
      if (!matched) continue;
      const sourceRef = `cancel_notice_${row.id}`;
      const actionLabel =
        row.notice_type === 'cancelled' ? '休講' : row.notice_type === 'makeup' ? '補講' : '教室変更';
      const title = `【履修中・${actionLabel}】${matched.name}`;
      const body = row.detail?.trim() || `${row.target_date} ${row.course_title}`;

      if (!localAlertedRefsRef.current.has(sourceRef)) {
        localAlertedRefsRef.current.add(sourceRef);
        setNotifications((prev) => {
          if (prev.some((n) => n.id === sourceRef || n.title === title)) return prev;
          const item: AppNotificationItem = {
            id: sourceRef,
            kind: 'cancel',
            title,
            body,
            time: '最新',
            read: false,
            targetTab: 1,
          };
          return [item, ...prev].slice(0, 30);
        });
      }
      if (sessionUserId && !persistedAlertRefsRef.current.has(`${sessionUserId}:${sourceRef}`)) {
        persistedAlertRefsRef.current.add(`${sessionUserId}:${sourceRef}`);
        void insertInAppNotification({
          userId: sessionUserId,
          kind: 'cancel',
          title,
          body,
          targetTab: 1,
          sourceRef,
        });
      }
    }

    for (const n of [...liveTransitNotices, ...remoteNotices]) {
      if (n.category !== 'transit' || !n.important) continue;
      const sourceRef = `transit_notice_${n.id}`;
      const title = `【交通異常】${n.title}`;

      if (!localAlertedRefsRef.current.has(sourceRef)) {
        localAlertedRefsRef.current.add(sourceRef);
        setNotifications((prev) => {
          if (prev.some((x) => x.id === sourceRef || x.title === title)) return prev;
          const item: AppNotificationItem = {
            id: sourceRef,
            kind: 'system',
            title,
            body: n.detail,
            time: n.time,
            read: false,
            targetTab: 0,
          };
          return [item, ...prev].slice(0, 30);
        });
      }
      if (sessionUserId && !persistedAlertRefsRef.current.has(`${sessionUserId}:${sourceRef}`)) {
        persistedAlertRefsRef.current.add(`${sessionUserId}:${sourceRef}`);
        void insertInAppNotification({
          userId: sessionUserId,
          kind: 'system',
          title,
          body: n.detail,
          targetTab: 0,
          sourceRef,
        });
      }
    }
  }, [hydrated, liveCancelNoticeRows, remoteNotices, liveTransitNotices, plans, activePlan, sessionUserId, setNotifications, localAlertedRefsRef, persistedAlertRefsRef]);

  return {
    favoriteStations,
    favoriteLines,
    liveTransitNotices,
    setLiveCancelNoticeRows,
    notices,
    refreshLiveTransit,
    handleToggleFavoriteStation,
    handleToggleFavoriteLine,
    handleAddCustomTransitFavorite,
  };
}
