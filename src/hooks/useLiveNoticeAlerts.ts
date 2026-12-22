'use client';

import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IS_DEMO_SEED_ENABLED, shouldPreserveQaDemoData } from '@/data/seedCore';
import { isAcademicNoticePushWorthy } from '@/lib/academicNoticeFilter';
import {
  extractAcademicCalendarDdayAlert,
  shouldDispatchConveniencePush,
} from '@/lib/convenienceAlertPolicy';
import {
  formatAcademicPushCopy,
  formatTransitPushCopy,
  isRealTransitDisruption,
  truncatePushCopy,
} from '@/lib/pushCopyFormat';
import {
  getUniversityId,
  insertInAppNotification,
  subscribeInAppNotifications,
  updateRemoteUserSettings,
} from '@/lib/komanaviService';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import {
  classifyNoticeKindAndTag,
  composeEffectiveNotices,
  findMatchingEnrolledCourse,
  getJstDayKey,
  isActiveUniversityNotice,
  isSameJstDay,
} from '@/lib/noticeEngine';
import {
  buildAcademicNotificationSourceRef,
  buildCancelNotificationSourceRef,
  buildTransitNotificationSourceRef,
} from '@/lib/noticeSourceRef';
import { isSupabaseConfigured } from '@/lib/supabase';
import { syncTransitFavoritesToPushTokens } from '@/lib/liveLocationAndPush';
import { notifyAcademicOrCourseNotice, requestTransitNotificationPermission } from '@/lib/taskNotifications';
import {
  doesTransitMatchKeywordList,
  fetchLiveAreaTransitNotices,
  isCommuteWindowJst,
  loadTransitFollowPrefs,
  saveTransitFollowPrefs,
} from '@/lib/transitFollowService';
import { reconcileThreadReadState, type DmThreadPrefs, type RoomReadWatermark } from '@/lib/unreadState';
import {
  ensureMandatoryUniversityNoticeThread,
  getOrInitAppInstallAnchorIso,
  isMandatoryUniversityNoticeThread,
  isNoticeAtOrAfterAnchor,
  mergeOfficialNoticeMessages,
  normalizeOfficialNoticeMessages,
  subscribeUniversityAcademicNotices,
  type LiveUniversityNoticeRow,
} from '@/lib/universityNoticeService';
import type {
  AppNotificationItem,
  CampusConveniencePushPrefs,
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
  isGuest?: boolean;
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
  academicNoticePush?: boolean;
  conveniencePushPrefs?: CampusConveniencePushPrefs;
  remoteSynced?: boolean;
}

/** Returns true when a university academic notice directly impacts student academic affairs (excluding PR/events). */
export function isImportantAcademicNotice(title: string, detail?: string): boolean {
  return isAcademicNoticePushWorthy(title, detail);
}

/** Manages transit follow filters, mandatory academic notices, realtime notice alerts, and effective notices. */
export function useLiveNoticeAlerts({
  hydrated,
  onboarded,
  isGuest = false,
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
  academicNoticePush = true,
  conveniencePushPrefs,
  remoteSynced = true,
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

  useEffect(() => {
    if (!hydrated || !onboarded || isGuest || !sessionUserId) return;
    if (!remoteSynced && favoriteStations.length === 0 && favoriteLines.length === 0) return;
    void syncTransitFavoritesToPushTokens({
      userId: sessionUserId,
      favoriteStations,
      favoriteLines,
    });
  }, [hydrated, onboarded, isGuest, sessionUserId, remoteSynced, favoriteStations, favoriteLines]);

  const persistTransitPrefs = useCallback(
    (nextStations: string[], nextLines: string[]) => {
      const scope = sessionUserId || email || 'local';
      saveTransitFollowPrefs({ favoriteStations: nextStations, favoriteLines: nextLines }, scope);
      if (!isGuest && sessionUserId) {
        void updateRemoteUserSettings(sessionUserId, {
          favorite_stations: nextStations,
          favorite_lines: nextLines,
        });
      }
    },
    [isGuest, sessionUserId, email]
  );

  const hydrateRemoteTransitFavorites = useCallback(
    (stations: string[], lines: string[]) => {
      const nextStations = Array.from(new Set(stations.map((s) => s.trim()).filter(Boolean)));
      const nextLines = Array.from(new Set(lines.map((l) => l.trim()).filter(Boolean)));
      const scope = sessionUserId || email || 'local';
      if (nextStations.length === 0 && nextLines.length === 0) {
        const local = loadTransitFollowPrefs(scope);
        if (local.favoriteStations.length > 0 || local.favoriteLines.length > 0) {
          setFavoriteStations(local.favoriteStations);
          setFavoriteLines(local.favoriteLines);
          return;
        }
      }
      setFavoriteStations(nextStations);
      setFavoriteLines(nextLines);
      saveTransitFollowPrefs({ favoriteStations: nextStations, favoriteLines: nextLines }, scope);
    },
    [sessionUserId, email]
  );

  const handleToggleFavoriteStation = useCallback(
    (station: string) => {
      const clean = station.trim();
      if (!clean) return;
      const adding = !favoriteStations.includes(clean);
      const next = adding ? [...favoriteStations, clean] : favoriteStations.filter((x) => x !== clean);
      setFavoriteStations(next);
      persistTransitPrefs(next, favoriteLines);
      if (adding) void requestTransitNotificationPermission();
    },
    [favoriteStations, favoriteLines, persistTransitPrefs]
  );

  const handleToggleFavoriteLine = useCallback(
    (line: string) => {
      const clean = line.trim();
      if (!clean) return;
      const adding = !favoriteLines.includes(clean);
      const next = adding ? [...favoriteLines, clean] : favoriteLines.filter((x) => x !== clean);
      setFavoriteLines(next);
      persistTransitPrefs(favoriteStations, next);
      if (adding) void requestTransitNotificationPermission();
    },
    [favoriteStations, favoriteLines, persistTransitPrefs]
  );

  const handleAddCustomTransitFavorite = useCallback(
    (kind: 'station' | 'line', value: string) => {
      const clean = value.trim();
      if (!clean) return;
      void requestTransitNotificationPermission();
      if (kind === 'station') {
        const next = favoriteStations.includes(clean) ? favoriteStations : [...favoriteStations, clean];
        setFavoriteStations(next);
        persistTransitPrefs(next, favoriteLines);
      } else {
        const next = favoriteLines.includes(clean) ? favoriteLines : [...favoriteLines, clean];
        setFavoriteLines(next);
        persistTransitPrefs(favoriteStations, next);
      }
    },
    [favoriteStations, favoriteLines, persistTransitPrefs]
  );

  const handleReplaceTransitFavorites = useCallback(
    (stations: string[], lines: string[]) => {
      const nextStations = Array.from(new Set(stations.map((s) => s.trim()).filter(Boolean)));
      const nextLines = Array.from(new Set(lines.map((l) => l.trim()).filter(Boolean)));
      setFavoriteStations(nextStations);
      setFavoriteLines(nextLines);
      persistTransitPrefs(nextStations, nextLines);
      if (nextStations.length > 0 || nextLines.length > 0) {
        void requestTransitNotificationPermission();
      }
    },
    [persistTransitPrefs]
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

  const [jstDayKey, setJstDayKey] = useState(() => getJstDayKey());
  const [commuteWindowActive, setCommuteWindowActive] = useState(() => isCommuteWindowJst());

  useEffect(() => {
    const checkDayRollover = () => {
      setCommuteWindowActive(isCommuteWindowJst());
      const nextDay = getJstDayKey();
      setJstDayKey((prev) => {
        if (prev === nextDay) return prev;
        setLiveCancelNoticeRows((rows) =>
          rows.filter((r) => isSameJstDay(r.created_at || r.target_date))
        );
        setRemoteNotices((prevNotices) =>
          prevNotices.filter((n) => n.category !== 'university' || isActiveUniversityNotice(n))
        );
        return nextDay;
      });
    };
    const timer = setInterval(checkDayRollover, 60_000);
    document.addEventListener('visibilitychange', checkDayRollover);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', checkDayRollover);
    };
  }, [setRemoteNotices]);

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
        commuteHoursOnly: false,
        nowMs: jstDayKey || commuteWindowActive ? Date.now() : Date.now(),
      }),
    [
      jstDayKey,
      commuteWindowActive,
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
  const realtimeNoticeRowIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!hydrated || !onboarded) return;
    const uniChanged = prevUniForNoticesRef.current !== uni;
    if (uniChanged) {
      prevUniForNoticesRef.current = uni;
      setRemoteNotices([]);
      setOfficialAccountVerified(false);
      officialAccountVerifiedRef.current = false;
    }
    setLiveCancelNoticeRows([]);
    const allowDemo = shouldPreserveQaDemoData(IS_DEMO_SEED_ENABLED, Boolean(isGuest), sessionUserId);
    const installAnchorIso = !allowDemo ? getOrInitAppInstallAnchorIso() : null;

    setDmThreads((prev) => {
      const ensured = ensureMandatoryUniversityNoticeThread(prev, uni, officialAccountVerifiedRef.current, {
        installAnchorIso,
      });
      return ensured.map((t) => {
        if (!isMandatoryUniversityNoticeThread(t)) return t;
        const filteredMsgs = t.messages.filter((m) => {
          if (uniChanged && m.id?.startsWith('uni_notice_') && !m.id.startsWith('uni_notice_init_')) {
            return false;
          }
          if (!installAnchorIso) return true;
          return (
            !m.id?.startsWith('uni_notice_') ||
            m.id.startsWith('uni_notice_init_') ||
            isNoticeAtOrAfterAnchor(m.createdAtIso, installAnchorIso)
          );
        });
        return filteredMsgs.length === t.messages.length ? t : { ...t, messages: filteredMsgs };
      });
    });

    return subscribeUniversityAcademicNotices({
      uni,
      sinceIso: installAnchorIso,
      enableRealtime: Boolean(sessionUserId && !isGuest),
      onUniversityNoticesLoaded: (rows) => {
        const mapped: NoticeItem[] = rows.map((row) => {
          const rawCat = String(row.category ?? 'university');
          const category: NoticeItem['category'] =
            rawCat === 'transit' || rawCat === 'university' || rawCat === 'course' || rawCat === 'circle'
              ? rawCat
              : 'university';
          const important = Boolean(row.is_important);
          const classified = classifyNoticeKindAndTag({
            category,
            campusCode: row.campus_code ?? null,
            title: row.title,
            important,
          });
          return {
            id: row.id,
            important,
            category,
            noticeKind: classified.noticeKind,
            campusCode: row.campus_code ?? null,
            expiresAtIso: row.expires_at ?? null,
            courseId: row.course_id ?? null,
            courseTitle: row.course_title ?? null,
            tag: classified.tag,
            title: row.title,
            time: formatNoticeRelativeDate(row.published_at),
            detail: row.body || row.title,
            sourceUrl: row.source_url ?? null,
            publishedAtIso: row.published_at ?? null,
            metadata: row.metadata ?? null,
          };
        });
        setRemoteNotices(mapped);
      },
      onCancelRowsLoaded: (incomingRows, meta) => {
        if (incomingRows.length === 0) return;
        if (meta?.isRealtimeInsert) {
          for (const r of incomingRows) realtimeNoticeRowIdsRef.current.add(r.id);
        }
        setLiveCancelNoticeRows((prev) => {
          const byId = new Map<string, LiveUniversityNoticeRow>();
          for (const r of incomingRows) byId.set(r.id, r);
          for (const r of prev) if (!byId.has(r.id)) byId.set(r.id, r);
          return Array.from(byId.values()).slice(0, 30);
        });
      },
      onUniversityNoticeInserted: (notice) => {
        const pushWorthy = isImportantAcademicNotice(notice.title, notice.body);
        const classified = classifyNoticeKindAndTag({
          category: 'university',
          campusCode: notice.campusCode,
          title: notice.title,
          important: pushWorthy,
          tag: pushWorthy ? '重要' : undefined,
        });
        const isConvenienceInsert =
          classified.noticeKind === 'cafeteria' ||
          classified.noticeKind === 'academic_calendar' ||
          classified.noticeKind === 'shuttle' ||
          classified.noticeKind === 'campus_life';
        if (pushWorthy || isConvenienceInsert) {
          realtimeNoticeRowIdsRef.current.add(`uni_${notice.id}`);
        }
        const publishedAtIso = notice.publishedAtIso ?? new Date().toISOString();
        setRemoteNotices((prev) => {
          const item: NoticeItem = {
            id: notice.id,
            category: 'university',
            noticeKind: classified.noticeKind,
            campusCode: notice.campusCode ?? null,
            expiresAtIso: notice.expiresAtIso ?? null,
            important: pushWorthy,
            tag: classified.tag,
            title: notice.title,
            detail: notice.body || notice.title,
            time: formatNoticeRelativeDate(publishedAtIso),
            sourceUrl: notice.sourceUrl ?? null,
            publishedAtIso,
            metadata: notice.metadata ?? null,
          };
          if (classified.noticeKind === 'cafeteria') {
            const withoutOldCaf = prev.filter(
              (x) => x.id !== notice.id && x.noticeKind !== 'cafeteria' && x.campusCode !== 'cafeteria'
            );
            return [item, ...withoutOldCaf].slice(0, 40);
          }
          if (prev.some((x) => x.id === notice.id || x.title === notice.title)) return prev;
          return [item, ...prev].slice(0, 40);
        });
      },
      onNoticesBatch: (incomingMsgs) => {
        const cleanIncoming = normalizeOfficialNoticeMessages(incomingMsgs);
        if (cleanIncoming.length === 0) return;
        setDmThreads((prev) => {
          const ensured = ensureMandatoryUniversityNoticeThread(prev, uni, officialAccountVerifiedRef.current);
          const updated = ensured.map((t) => {
            if (!isMandatoryUniversityNoticeThread(t)) return t;
            const mergedMessages = mergeOfficialNoticeMessages(t.messages, cleanIncoming);
            const messagesChanged =
              mergedMessages.length !== t.messages.length ||
              mergedMessages.some((message, index) => message.id !== t.messages[index]?.id || message.text !== t.messages[index]?.text);
            if (!messagesChanged) return t;
            const latestMsg = cleanIncoming[cleanIncoming.length - 1];
            return {
              ...t,
              unread: true,
              time: latestMsg?.time || '最新',
              ...(latestMsg?.createdAtIso ? { lastMessageAt: latestMsg.createdAtIso } : {}),
              messages: mergedMessages,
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
                    {
                      id: `uni_official_upgrade_${Date.now()}`,
                      from: 'them',
                      text: switchNotice,
                      time: 'たった今',
                      createdAtIso: new Date().toISOString(),
                    },
                  ],
            };
          });
        });
      },
    });
  }, [
    hydrated,
    onboarded,
    isGuest,
    uni,
    sessionUserId,
    email,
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
    if (!sessionUserId || isGuest || !isSupabaseConfigured) return;
    return subscribeInAppNotifications(sessionUserId, (incoming) => {
      setNotifications((prev) => {
        if (prev.some((n) => n.id === incoming.id)) return prev;
        return [incoming, ...prev].slice(0, 30);
      });
    });
  }, [sessionUserId, isGuest, setNotifications]);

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
            createdAtIso: new Date().toISOString(),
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
        }).then((inserted) => {
          if (!inserted) return;
          setNotifications((prev) => prev.map((n) => (n.id === sourceRef ? inserted : n)));
        });
      }
    };
    window.addEventListener('komanavi-attendance-risk', onAttendanceRisk);
    return () => window.removeEventListener('komanavi-attendance-risk', onAttendanceRisk);
  }, [sessionUserId, setNotifications, localAlertedRefsRef, persistedAlertRefsRef]);

  useEffect(() => {
    if (!hydrated || !onboarded) return;
    const enrolledCourses = plans[activePlan] ?? [];
    const allowDemo = shouldPreserveQaDemoData(IS_DEMO_SEED_ENABLED, Boolean(isGuest), sessionUserId);
    const installAnchorIso = !allowDemo ? getOrInitAppInstallAnchorIso() : null;

    const recordNoticeAlert = (params: {
      sourceRef: string;
      inAppKind: AppNotificationItem['kind'];
      title: string;
      body: string;
      time: string;
      createdAtIso?: string | null;
      targetTab: number;
      nativeKind?:
        | 'academic_notice'
        | 'cancel_notice'
        | 'transit_notice'
        | 'cafeteria_notice'
        | 'calendar_notice'
        | 'shuttle_notice'
        | 'campus_life_notice';
      realtimeKey?: string;
    }) => {
      if (!localAlertedRefsRef.current.has(params.sourceRef)) {
        localAlertedRefsRef.current.add(params.sourceRef);
        setNotifications((prev) => {
          if (
            prev.some(
              (n) =>
                n.id === params.sourceRef ||
                (n.sourceRef && n.sourceRef === params.sourceRef) ||
                n.title === params.title
            )
          ) {
            return prev;
          }
          const item: AppNotificationItem = {
            id: params.sourceRef,
            sourceRef: params.sourceRef,
            kind: params.inAppKind,
            title: params.title,
            body: params.body,
            time: params.time,
            createdAtIso: params.createdAtIso ?? null,
            read: false,
            targetTab: params.targetTab,
          };
          return [item, ...prev].slice(0, 30);
        });
      }
      if (sessionUserId && !persistedAlertRefsRef.current.has(`${sessionUserId}:${params.sourceRef}`)) {
        persistedAlertRefsRef.current.add(`${sessionUserId}:${params.sourceRef}`);
        void insertInAppNotification({
          userId: sessionUserId,
          kind: params.inAppKind,
          title: params.title,
          body: params.body,
          targetTab: params.targetTab,
          sourceRef: params.sourceRef,
        }).then((inserted) => {
          if (!inserted) return;
          setNotifications((prev) => {
            const existsRemote = prev.some((n) => n.id === inserted.id);
            if (existsRemote) {
              return prev.filter((n) => n.id !== params.sourceRef);
            }
            return prev.map((n) => (n.id === params.sourceRef ? inserted : n));
          });
        });
      }
      const isAcademicNativePush =
        params.nativeKind === 'academic_notice' || params.nativeKind === 'cancel_notice';
      const isTransitPush = params.nativeKind === 'transit_notice';
      if (isTransitPush) {
        const pushStorageKey = `komanavi_pushed_transit_${getJstDayKey()}`;
        let alreadyPushed = false;
        if (typeof window !== 'undefined') {
          try {
            const raw = window.localStorage.getItem(pushStorageKey);
            const list = raw ? (JSON.parse(raw) as string[]) : [];
            if (Array.isArray(list) && list.includes(params.sourceRef)) {
              alreadyPushed = true;
            } else {
              const next = Array.isArray(list) ? [...list.slice(-39), params.sourceRef] : [params.sourceRef];
              window.localStorage.setItem(pushStorageKey, JSON.stringify(next));
            }
          } catch {
            // Ignore localStorage failures
          }
        }
        if (!alreadyPushed) {
          void notifyAcademicOrCourseNotice({
            sourceRef: params.sourceRef,
            title: params.title,
            body: params.body,
            kind: 'transit_notice',
            targetTab: params.targetTab,
          });
        }
      } else if (
        params.nativeKind &&
        params.realtimeKey &&
        realtimeNoticeRowIdsRef.current.has(params.realtimeKey)
      ) {
        realtimeNoticeRowIdsRef.current.delete(params.realtimeKey);
        if (!isAcademicNativePush || academicNoticePush) {
          void notifyAcademicOrCourseNotice({
            sourceRef: params.sourceRef,
            title: params.title,
            body: params.body,
            kind: params.nativeKind,
            targetTab: params.targetTab,
          });
        }
      }
    };

    const uniId = getUniversityId(uni);
    const resolveDayKey = (isoOrDate?: string | null): string => {
      if (isoOrDate && /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate.trim())) return isoOrDate.trim();
      const parsedMs = isoOrDate ? Date.parse(isoOrDate) : Number.NaN;
      return getJstDayKey(Number.isFinite(parsedMs) ? parsedMs : undefined);
    };

    for (const row of liveCancelNoticeRows) {
      const dateSource = row.created_at || row.target_date || null;
      const isTodayRow =
        (row.target_date ? isSameJstDay(row.target_date) : false) ||
        isSameJstDay(row.created_at);
      if (!isTodayRow) continue;
      const displayTime = formatNoticeRelativeDate(dateSource);
      if (row.notice_type === 'academic') {
        if (!isImportantAcademicNotice(row.course_title, row.detail)) continue;
        if (installAnchorIso && !isNoticeAtOrAfterAnchor(row.created_at || row.target_date, installAnchorIso)) {
          continue;
        }
        const academicCopy = formatAcademicPushCopy(row.course_title, row.detail);
        recordNoticeAlert({
          sourceRef: buildAcademicNotificationSourceRef(resolveDayKey(dateSource), uniId, row.course_title),
          inAppKind: 'system',
          title: academicCopy.title,
          body: academicCopy.body,
          time: displayTime,
          createdAtIso: dateSource,
          targetTab: 0,
          nativeKind: 'academic_notice',
          realtimeKey: row.id,
        });
        continue;
      }
      const matched = findMatchingEnrolledCourse(enrolledCourses, row.course_title, row.detail);
      if (!matched) continue;
      const actionLabel =
        row.notice_type === 'cancelled' ? '休講' : row.notice_type === 'makeup' ? '補講' : '教室変更';
      const cancelIcon = row.notice_type === 'room_change' ? '🏫' : '🎓';
      recordNoticeAlert({
        sourceRef: buildCancelNotificationSourceRef(row.id),
        inAppKind: 'cancel',
        title: `${cancelIcon} ${actionLabel} · ${matched.name}`,
        body: truncatePushCopy(row.detail?.trim() || `${row.target_date} ${row.course_title}`, 90),
        time: displayTime,
        createdAtIso: dateSource,
        targetTab: 1,
        nativeKind: 'cancel_notice',
        realtimeKey: row.id,
      });
    }

    const watchFavKeywords = [...favoriteLines, ...favoriteStations].filter(Boolean);
    const inCommuteHours = isCommuteWindowJst();
    for (const n of notices) {
      const isTransitAlert =
        n.category === 'transit' &&
        n.important &&
        isRealTransitDisruption(n.title, n.detail);
      const isAcademicAlert =
        n.category === 'university' && isImportantAcademicNotice(n.title, n.detail);
      const isConvenienceRealtimeAlert =
        n.category === 'university' &&
        realtimeNoticeRowIdsRef.current.has(`uni_${n.id}`) &&
        (n.noticeKind === 'cafeteria' ||
          n.noticeKind === 'academic_calendar' ||
          n.noticeKind === 'shuttle' ||
          n.noticeKind === 'campus_life');
      if (!isTransitAlert && !isAcademicAlert && !isConvenienceRealtimeAlert) continue;
      if ((isAcademicAlert || isConvenienceRealtimeAlert) && installAnchorIso && !isNoticeAtOrAfterAnchor(n.publishedAtIso, installAnchorIso)) {
        continue;
      }

      const isFavoriteTransit =
        isTransitAlert &&
        watchFavKeywords.length > 0 &&
        doesTransitMatchKeywordList(n.title, n.detail, watchFavKeywords);
      if (isTransitAlert && (!isFavoriteTransit || !inCommuteHours)) {
        continue;
      }

      if (isConvenienceRealtimeAlert) {
        const prefEnabled =
          n.noticeKind === 'cafeteria'
            ? conveniencePushPrefs?.cafeteria !== false
            : n.noticeKind === 'academic_calendar'
              ? conveniencePushPrefs?.academicCalendar !== false
              : n.noticeKind === 'shuttle'
                ? conveniencePushPrefs?.shuttle !== false
                : conveniencePushPrefs?.campusLife !== false;
        if (!prefEnabled) {
          realtimeNoticeRowIdsRef.current.delete(`uni_${n.id}`);
          continue;
        }
        const convPrefixKey =
          n.noticeKind === 'cafeteria'
            ? ('【学食】' as const)
            : n.noticeKind === 'academic_calendar'
              ? ('【学年暦】' as const)
              : n.noticeKind === 'shuttle'
                ? ('【シャトルバス】' as const)
                : n.title.startsWith('【図書館】')
                  ? ('【図書館】' as const)
                  : ('【学生生活】' as const);
        const ddayAlert =
          convPrefixKey === '【学年暦】'
            ? extractAcademicCalendarDdayAlert(n.detail.split('\n'))
            : null;
        const policyDecision = shouldDispatchConveniencePush({
          prefixKey: convPrefixKey,
          title: n.title,
          body: n.detail,
          isImportant: n.important,
          hasDdayCalendarAlert: Boolean(ddayAlert),
        });
        if (!policyDecision.shouldPush) {
          realtimeNoticeRowIdsRef.current.delete(`uni_${n.id}`);
          continue;
        }
        const convNativeKind =
          n.noticeKind === 'cafeteria'
            ? ('cafeteria_notice' as const)
            : n.noticeKind === 'academic_calendar'
              ? ('calendar_notice' as const)
              : n.noticeKind === 'shuttle'
                ? ('shuttle_notice' as const)
                : ('campus_life_notice' as const);
        const cleanConvTitle =
          convPrefixKey === '【学食】'
            ? '🍽️ 今日の学食メニュー'
            : convPrefixKey === '【学年暦】'
              ? ddayAlert?.pushTitle ?? '📅 学事予定のお知らせ'
              : convPrefixKey === '【シャトルバス】'
                ? '🚌 シャトルバス臨時・運休情報'
                : convPrefixKey === '【図書館】'
                  ? '📚 図書館のお知らせ'
                  : '🏫 キャンパス重要案内';
        const cleanConvBody = truncatePushCopy(
          ddayAlert?.summaryLine || n.detail || n.title,
          90
        );
        const dateSource = n.publishedAtIso ?? null;
        const displayTime = formatNoticeRelativeDate(dateSource || n.time);
        const dayKey = resolveDayKey(dateSource);
        recordNoticeAlert({
          sourceRef: buildAcademicNotificationSourceRef(dayKey, uniId, n.title),
          inAppKind: 'system',
          title: cleanConvTitle,
          body: cleanConvBody,
          time: displayTime,
          createdAtIso: dateSource,
          targetTab: 0,
          nativeKind: convNativeKind,
          realtimeKey: `uni_${n.id}`,
        });
        continue;
      }

      const dateSource = n.publishedAtIso ?? null;
      const displayTime = formatNoticeRelativeDate(dateSource || n.time);
      const dayKey = resolveDayKey(dateSource);
      const transitCopy = isTransitAlert
        ? formatTransitPushCopy({
            lineName: n.title.split(/[：:・]/)[0] || n.title,
            status: n.title.includes('運転見合わせ') ? '運転見合わせ' : '運行情報',
            detail: n.detail,
          })
        : null;
      const academicCopy = !isTransitAlert ? formatAcademicPushCopy(n.title, n.detail) : null;
      recordNoticeAlert(
        isTransitAlert
          ? {
              sourceRef: buildTransitNotificationSourceRef(dayKey, n.title),
              inAppKind: 'system',
              title: transitCopy?.title || n.title,
              body: transitCopy?.body || truncatePushCopy(n.detail, 90),
              time: displayTime,
              createdAtIso: dateSource,
              targetTab: 0,
              ...(isFavoriteTransit ? { nativeKind: 'transit_notice' as const } : {}),
            }
          : {
              sourceRef: buildAcademicNotificationSourceRef(dayKey, uniId, n.title),
              inAppKind: 'system',
              title: academicCopy?.title || '📢 大学からの重要なお知らせ',
              body: academicCopy?.body || truncatePushCopy(n.title, 84),
              time: displayTime,
              createdAtIso: dateSource,
              targetTab: 0,
              nativeKind: 'academic_notice',
              realtimeKey: `uni_${n.id}`,
            }
      );
    }
  }, [hydrated, onboarded, isGuest, uni, liveCancelNoticeRows, notices, favoriteLines, favoriteStations, plans, activePlan, sessionUserId, email, academicNoticePush, conveniencePushPrefs, setNotifications, localAlertedRefsRef, persistedAlertRefsRef]);

  return {
    favoriteStations,
    favoriteLines,
    liveTransitNotices,
    setLiveCancelNoticeRows,
    notices,
    refreshLiveTransit,
    hydrateRemoteTransitFavorites,
    handleToggleFavoriteStation,
    handleToggleFavoriteLine,
    handleAddCustomTransitFavorite,
    handleReplaceTransitFavorites,
  };
}
