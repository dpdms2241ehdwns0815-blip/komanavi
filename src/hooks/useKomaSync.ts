'use client';

import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import { normalizeGradeForUni } from '@/data/constants';
import {
  INITIAL_BOARD_DIRECTORY,
  IS_DEMO_SEED_ENABLED,
  filterOutDemoDmThreads,
  filterOutDemoKomaThreads,
  filterOutDemoPosts,
  isTutorialDemoDmThread,
  mergeQaDemoById,
  shouldUseDemoSeeds,
} from '@/data/seedCore';
import { getSupportedUniversity } from '@/data/universities';
import { parseFriendInvitePayload } from '@/lib/appUrl';
import { normalizeCafeteriaUserPrefs } from '@/lib/cafeteriaPayload';
import { fetchIncomingIcebreakerRequests } from '@/lib/campusFeedService';
import { reconcileOptimisticChatMessages } from '@/lib/chatEngine';
import { loadGuestSessionState } from '@/lib/guestSession';
import { markInitialSetupDone } from '@/lib/initialSetupState';
import { loadLocalTalkRequestBalance } from '@/lib/iapService';
import type { WorkspaceMigrationOutcome } from '@/hooks/useWorkspaceConflictHandler';
import type { useWorkspaceConflictHandler } from '@/hooks/useWorkspaceConflictHandler';
import type { useProfileSync } from '@/hooks/useProfileSync';
import {
  fetchInAppNotifications,
  fetchRemoteWorkspace,
  leaveRemoteChatRoom,
  getUniversityId,
  loadPersistedState,
} from '@/lib/komanaviService';
import {
  applyHiddenPostIds,
  fetchBlockedAuthorsRemote,
  fetchMyStatusNoteRemote,
  loadHiddenPostIds,
  syncKomaPhotosToStorage,
  upsertLiveKomaProfile,
} from '@/lib/liveSocialService';
import { setAcademicNoticePushPreference, setConveniencePushPreferences } from '@/lib/liveLocationAndPush';
import { readCachedJson } from '@/lib/localJsonCache';
import { logSafeError } from '@/lib/safeLogger';
import {
  mergeBlockedAuthorsState,
  mergeKomaProfilesState,
  mergeBoardPostsState,
} from '@/lib/socialStateMerge';
import {
  createStatusNoteExpiresAt,
  ensureFriendNotesExpiresAt,
  resolveMyStatusNoteState,
} from '@/lib/statusNoteTimer';
import type { useTimetableSync } from '@/hooks/useTimetableSync';
import { preserveMandatoryOfficialThread } from '@/lib/universityNoticeService';
import { reconcileThreadReadState, removeDeletedThreadPrefs, saveDmThreadPrefs } from '@/lib/unreadState';
import { resolveEffectiveSyncSessionUid, createWorkspaceSyncGuard } from '@/lib/workspaceSyncGuard';
import { buildCampusDataForUniversity } from '@/stores/timetableCatalogStore';
import {
  normalizeConveniencePushPrefs,
  type UniversityName,
} from '@/types/komanavi';

import type { UseWorkspaceSyncParams } from '@/hooks/useWorkspaceSync';

type RemoteWorkspace = NonNullable<Awaited<ReturnType<typeof fetchRemoteWorkspace>>>;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function useKomaSync(
  latestRef: React.MutableRefObject<UseWorkspaceSyncParams>,
  restoreLocalTimetable: ReturnType<typeof useTimetableSync>['restoreLocalTimetable'],
  { syncGuardRef, syncProfile, handleSyncConflict, applyRemotePlanIds, applyRemoteTimetable }: {
    syncGuardRef: React.MutableRefObject<ReturnType<typeof createWorkspaceSyncGuard>>;
    syncProfile: ReturnType<typeof useProfileSync>;
    handleSyncConflict: ReturnType<typeof useWorkspaceConflictHandler>['handleSyncConflict'];
    applyRemotePlanIds: ReturnType<typeof useTimetableSync>['applyRemotePlanIds'];
    applyRemoteTimetable: ReturnType<typeof useTimetableSync>['applyRemoteTimetable'];
  }
) {
  const applyRemoteKoma = useCallback((
    uid: string,
    fallbackUni: UniversityName,
    remote: RemoteWorkspace,
    afterMig: UseWorkspaceSyncParams,
    normalizedBlocked: string[],
    isCurrentSync: () => boolean
  ) => {
      if (remote.profile || remote.komaProfiles.length > 0) {
        afterMig.setKomaProfiles((prev) =>
          mergeKomaProfilesState({
            incoming: remote.komaProfiles,
            previous: prev,
            source: 'remote',
            hasSession: true,
            allowDemoSeed: false,
            blockedAuthors: normalizedBlocked,
          })
        );
      }

      if (remote.myKomaProfile) {
        const mk = remote.myKomaProfile;
        afterMig.setMyPhotos(mk.photos);
        afterMig.setMyKonomiCards(mk.konomiCards);
        afterMig.setMySpecs(mk.specs);
        afterMig.setKomaGenderSelf('非公開');
        afterMig.setKomaPurposeBadge(mk.purposeBadge);
        afterMig.setKomaShowGender(false);
        afterMig.setKomaShowFaculty(mk.showFaculty);
        afterMig.setKomaShowGrade(mk.showGrade);
        if (mk.qa.length > 0) afterMig.setMyQaAnswers(mk.qa);
      } else if (remote.profile && afterMig.myLocalKomaRef.current.myPhotos.length >= 1) {
        const snap = afterMig.myLocalKomaRef.current;
        const backfillYear = Number(remote.profile.year.match(/^(\d)/)?.[1] ?? snap.year.match(/^(\d)/)?.[1] ?? '2');
        const busy = new Set((snap.plans[snap.activePlan] ?? []).map((course) => `${course.day}-${course.period}`));
        const days = ['月曜', '火曜', '水曜', '木曜', '金曜'];
        const freeSlots: string[] = [];
        for (let d = 0; d < 5; d += 1) for (let period = 1; period <= 5; period += 1) if (!busy.has(`${d}-${period}`)) freeSlots.push(`${days[d]} ${period}限`);
        void syncKomaPhotosToStorage(uid, snap.myPhotos).then((uploadedPhotos) => {
          if (!isCurrentSync()) return;
          latestRef.current.setMyPhotos(uploadedPhotos);
          void upsertLiveKomaProfile({
            userId: uid,
            universityId: getUniversityId(remote.profile?.uni ?? fallbackUni),
            nickname: remote.profile?.nickname || snap.nickname || '学生',
            faculty: remote.profile?.faculty || snap.faculty,
            yearNum: backfillYear,
            gender: snap.komaGenderSelf,
            showGender: snap.komaShowGender,
            showFaculty: snap.komaShowFaculty,
            showGrade: snap.komaShowGrade,
            purposeBadge: snap.komaPurposeBadge,
            konomiCards: snap.myKonomiCards,
            specs: snap.mySpecs,
            photos: uploadedPhotos,
            freeSlots,
            qa: snap.myQaAnswers,
          });
        });
      }
  }, [latestRef]);

  // Stable reference via latestRef prevents spurious effect resubscriptions across auth/profile updates.
  const syncFromSupabase = useCallback(async (uid: string, fallbackUni: UniversityName) => {
    const p = latestRef.current;
    if (!uid.trim()) return;
    if (p.tutorialLiveRef.current) {
      p.tutorialDeferredSyncRef.current = true;
      return;
    }
    const wasCommittedAtEntry = p.sessionUserIdRef.current === uid;
    const reqSeq = syncGuardRef.current.begin(uid);
    p.remoteSyncGenerationRef.current = reqSeq;
    const isCurrentSync = () => {
      const effectiveActiveUid = resolveEffectiveSyncSessionUid({
        activeRefUid: latestRef.current.sessionUserIdRef.current,
        wasCommittedAtEntry,
        guardTargetUid: syncGuardRef.current.getTargetUid(),
      });
      return syncGuardRef.current.isCurrent(reqSeq, uid, effectiveActiveUid);
    };
    const adminPreviewUni = p.isAdminUser ? p.adminPreviewUniRef.current : null;
    p.setRemoteSyncInFlight(true);
    try {
      const [remote, remoteBlockedIds, remoteIncomingIce, remoteInAppNotifs, remoteMyNote] = await Promise.all([
        fetchRemoteWorkspace(uid, fallbackUni, adminPreviewUni),
        fetchBlockedAuthorsRemote(uid),
        fetchIncomingIcebreakerRequests(uid),
        fetchInAppNotifications(uid),
        fetchMyStatusNoteRemote(uid),
      ]);
      if (!isCurrentSync()) return;
      const cur = latestRef.current;
      if (cur.tutorialLiveRef.current) {
        cur.tutorialDeferredSyncRef.current = true;
        return;
      }
      cur.setIncomingIcebreakerRequests(remoteIncomingIce);
      if (!remote) return;
      const normalizedBlocked = mergeBlockedAuthorsState({
        incoming: remoteBlockedIds,
        source: 'remote',
        authoritative: true,
      });
      cur.setBlockedAuthors(normalizedBlocked);

      syncProfile(cur, uid, remote.profile);
      if (remote.profile?.initialSetupDone) {
        markInitialSetupDone(uid, cur.email ? [cur.email, cur.email.trim().toLowerCase()] : []);
      }

      const qaSeedMod = IS_DEMO_SEED_ENABLED ? await import('@/data/seed') : null;
      if (!isCurrentSync()) return;
      if (remote.boardDirectory.length > 0) cur.setBoardDirectory(remote.boardDirectory);
      const currentAdminPreviewUni = cur.isAdminUser ? cur.adminPreviewUniRef.current : null;
      if (currentAdminPreviewUni === adminPreviewUni) {
        cur.setRemoteNotices(remote.notices);
      }
      const persistedHiddenIds = loadHiddenPostIds(uid);
      cur.hiddenPostIdsRef.current = persistedHiddenIds;
      cur.setHiddenPostIds(persistedHiddenIds);
      cur.setPosts((prev) =>
        applyHiddenPostIds(
          mergeBoardPostsState({
            incoming: remote.posts,
            previous: prev,
            source: 'remote',
            hasSession: true,
            allowDemoSeed: false,
            blockedAuthors: normalizedBlocked,
          }),
          persistedHiddenIds
        )
      );
      if (IS_DEMO_SEED_ENABLED && qaSeedMod) {
        cur.setFriendNotes((prev) => mergeQaDemoById(prev, qaSeedMod.INITIAL_FRIEND_NOTES));
        cur.setKomaThreads((prev) => mergeQaDemoById(prev, qaSeedMod.INITIAL_KOMA_THREADS));
      }
      if (remote.syllabusCourses.length > 0) cur.setSyllabusCourses(remote.syllabusCourses);

      const postNotif = latestRef.current;
      if (remoteMyNote) {
        postNotif.setMyNote(remoteMyNote.body);
        postNotif.setMyNoteRemaining(remoteMyNote.remaining);
        postNotif.setMyNoteExpiresAt(remoteMyNote.expiresAt);
      }
      if (remoteInAppNotifs.length > 0) {
        postNotif.setNotifications((prev) => {
          const remoteTitles = new Set(remoteInAppNotifs.map((r) => r.title));
          const pendingLocal = prev.filter(
            (n) =>
              (n.id.startsWith('cancel_notice_') ||
                n.id.startsWith('transit_notice_') ||
                n.id.startsWith('academic_')) &&
              !remoteTitles.has(n.title)
          );
          return [...pendingLocal, ...remoteInAppNotifs].slice(0, 30);
        });
      } else if (remote.profile) {
        postNotif.setNotifications((prev) => prev.filter((n) => n.id !== 'notif_cancel_demo_1'));
      }

      applyRemotePlanIds(remote.planIds);

      postNotif.setIsGuest(false);
      const migrationArgs = handleSyncConflict(uid, fallbackUni, remote);
      let migrationOutcome: WorkspaceMigrationOutcome = 'pass_through';
      if (migrationArgs) {
        migrationOutcome = await postNotif.handleAuthenticatedSync(migrationArgs);
        if (!isCurrentSync()) return;
        latestRef.current.guestPlansBeforeAuthRef.current.wasGuest = false;
      }

      const afterMig = latestRef.current;
      if (migrationOutcome === 'pass_through') {
        applyRemoteTimetable(uid, remote, afterMig.tutorialLiveRef, afterMig.tutorialDeferredSyncRef);
      }
      for (const staleTutorialRoom of remote.dmThreads) {
        if (isTutorialDemoDmThread(staleTutorialRoom) && UUID_RE.test(staleTutorialRoom.id)) {
          void leaveRemoteChatRoom(staleTutorialRoom.id, uid);
        }
      }
      afterMig.setDmThreads((prev) => {
        const targetUni = remote.profile?.uni ?? fallbackUni;
        const prevById = new Map(prev.map((t) => [t.id, t]));
        const reconciledRemoteThreads = remote.dmThreads.map((r) => {
          const localMatch = prevById.get(r.id);
          if (!localMatch) return r;
          const mergedPeerReadAtMs = Math.max(
            r.peerLastReadAtMs ?? 0,
            localMatch.peerLastReadAtMs ?? 0
          );
          return {
            ...r,
            clientTempId: localMatch.clientTempId,
            ...(mergedPeerReadAtMs > 0 ? { peerLastReadAtMs: mergedPeerReadAtMs } : {}),
            members: r.members && r.members.length > 0 ? r.members : localMatch.members,
            managerNames:
              r.managerNames && r.managerNames.length > 0 ? r.managerNames : localMatch.managerNames,
            messages: reconcileOptimisticChatMessages(r.messages, localMatch.messages),
          };
        });
        const pendingLocalThreads = prev.filter(
          (t) =>
            !reconciledRemoteThreads.some((r) => r.id === t.id) && (
              t.messages.some((message) => message.deliveryStatus === 'sending') ||
              ((t.id.startsWith('dm_qr_') || t.id.startsWith('dm_custom_')) &&
                !reconciledRemoteThreads.some((r) => r.name === t.name))
            )
        );
        const mergedRemote =
          reconciledRemoteThreads.length > 0 || pendingLocalThreads.length > 0
            ? [...pendingLocalThreads, ...reconciledRemoteThreads]
            : [];
        const merged =
          remote.profile || mergedRemote.length > 0
            ? preserveMandatoryOfficialThread({
                filteredThreads: filterOutDemoDmThreads(mergedRemote),
                previousThreads: prev,
                uni: targetUni,
                officialVerified: afterMig.officialAccountVerifiedRef.current,
              })
            : prev;
        const nextThreads = reconcileThreadReadState({
          threads: merged,
          watermarks: afterMig.dmWatermarksRef.current,
          deletedIds: afterMig.dmPrefsRef.current.deleted,
          deletedAtMap: afterMig.dmPrefsRef.current.deletedAt,
          mutedIds: afterMig.dmPrefsRef.current.muted,
          blockedIds: afterMig.blockedAuthorsRef.current,
          activeThreadId: afterMig.activeDmIdRef.current,
          protectedIds: merged.filter((t) => t.category === '公式・通知').map((t) => t.id),
        });
        const surfacedIds = nextThreads
          .map((t) => t.id)
          .filter((id) => afterMig.dmPrefsRef.current.deleted.includes(id));
        if (surfacedIds.length > 0) {
          const cleanedPrefs = removeDeletedThreadPrefs(afterMig.dmPrefsRef.current, surfacedIds);
          queueMicrotask(() => saveDmThreadPrefs(uid, cleanedPrefs));
        }
        return nextThreads;
      });

      applyRemoteKoma(uid, fallbackUni, remote, afterMig, normalizedBlocked, isCurrentSync);
      afterMig.setRemoteSynced(true);
    } finally {
      if (
        syncGuardRef.current.getSeq() === reqSeq ||
        syncGuardRef.current.getTargetUid() === null
      ) {
        latestRef.current.setRemoteSyncInFlight(false);
      }
    }
  }, [applyRemoteKoma, applyRemotePlanIds, applyRemoteTimetable, handleSyncConflict, latestRef, syncGuardRef, syncProfile]);


  const didHydrateRef = useRef(false);
  // Local snapshot initial load (runs once on mount)
  useEffect(() => {
    if (didHydrateRef.current) return;
    didHydrateRef.current = true;
    const p = latestRef.current;
    const bootGuest = loadGuestSessionState();
    const saved = bootGuest.isGuest
      ? loadPersistedState('guest') ?? loadPersistedState()
      : loadPersistedState();
    if (saved) {
      try {
        if (typeof saved.onboarded === 'boolean') p.setOnboarded(saved.onboarded);
        if (saved.uni) p.setUni(getSupportedUniversity(saved.uni)?.name ?? saved.uni);
        if (typeof saved.email === 'string') p.setEmail(saved.email);
        if (typeof saved.doodleIdx === 'number') p.setDoodleIdx(saved.doodleIdx);
        else p.setDoodleIdx(Math.floor(Math.random() * 35));
        if (saved.customPhotoUrl !== undefined) p.setCustomPhotoUrl(saved.customPhotoUrl);
        if (bootGuest.isGuest) {
          p.setNickname(typeof saved.nickname === 'string' && saved.nickname.trim() ? saved.nickname : 'ゲストユーザー');
        } else if (typeof saved.nickname === 'string') {
          p.setNickname(saved.nickname);
        }
        if (saved.onboarded && saved.faculty && saved.faculty !== '未設定') p.setFaculty(saved.faculty);
        if (saved.onboarded && saved.year) p.setYear(normalizeGradeForUni(saved.year, saved.uni ?? '立命館大学'));
        if (typeof saved.permPush === 'boolean') p.setPermPush(saved.permPush);
        // Sharing is restored only after the signed-in account is confirmed.
        if (typeof saved.permStorage === 'boolean') p.setPermStorage(saved.permStorage);
        if (typeof saved.permClipboard === 'boolean') p.setPermClipboard(saved.permClipboard);
        if (typeof saved.permCamera === 'boolean') p.setPermCamera(saved.permCamera);
        if (typeof saved.permMicrophone === 'boolean') p.setPermMicrophone(saved.permMicrophone);
        if (typeof saved.permCalendar === 'boolean') p.setPermCalendar(saved.permCalendar);
        if (typeof saved.firstPeriodReminder === 'boolean') p.setFirstPeriodReminder(saved.firstPeriodReminder);
        if (typeof saved.academicNoticePush === 'boolean') {
          p.setAcademicNoticePush(saved.academicNoticePush);
          setAcademicNoticePushPreference(saved.academicNoticePush);
        }
        if (saved.convenienceNoticePush) {
          const restoredConv = normalizeConveniencePushPrefs(saved.convenienceNoticePush);
          p.setConveniencePushPrefs(restoredConv);
          setConveniencePushPreferences(restoredConv);
        }
        if (saved.cafeteriaPrefs) {
          p.setCafeteriaPrefs(normalizeCafeteriaUserPrefs(saved.cafeteriaPrefs));
        }
        if (saved.mapRadiusMeters === 500 || saved.mapRadiusMeters === 1000 || saved.mapRadiusMeters === 1500) {
          p.setMapRadiusMeters(saved.mapRadiusMeters);
        } else if (saved.mapRadiusMeters) {
          p.setMapRadiusMeters(500);
        }
        if (typeof saved.purchasedLikes === 'number') p.setPurchasedLikes(saved.purchasedLikes);
        if (typeof saved.peerDriftPts === 'number') p.setPeerDriftPts(saved.peerDriftPts);
        if (saved.byokAiProvider === 'gemini' || saved.byokAiProvider === 'openai') {
          p.setByokAiProvider(saved.byokAiProvider);
        }
        if (Array.isArray(saved.dismissedTips)) p.setDismissedTips(saved.dismissedTips.filter((x): x is string => typeof x === 'string'));
        const restoredBlocked = Array.isArray(saved.blockedAuthors)
          ? mergeBlockedAuthorsState({ incoming: saved.blockedAuthors, source: 'local' })
          : [];
        if (Array.isArray(saved.blockedAuthors)) {
          p.setBlockedAuthors((prev) =>
            mergeBlockedAuthorsState({ incoming: restoredBlocked, previous: prev, source: 'local' })
          );
        }
        if (typeof saved.officialAccountVerified === 'boolean') p.setOfficialAccountVerified(saved.officialAccountVerified);
        const allowLocalDemo = shouldUseDemoSeeds(null, saved.email);
        if (typeof saved.exp === 'number') {
          const isLegacyDefaultExp = !allowLocalDemo && saved.exp === 650 && !saved.onboarded;
          p.setExp(isLegacyDefaultExp ? 0 : saved.exp);
        }
        const localBal = loadLocalTalkRequestBalance();
        if (localBal.bonusRequestStock > (saved.purchasedLikes ?? 0)) {
          p.setPurchasedLikes(localBal.bonusRequestStock);
        }
        if (Array.isArray(saved.boardDirectory)) {
          if (allowLocalDemo) {
            p.setBoardDirectory(saved.boardDirectory);
          } else {
            const officialDefaults = INITIAL_BOARD_DIRECTORY.map((b) => ({ ...b, minor: false, fav: false }));
            const defaultByName = new Map(officialDefaults.map((b) => [b.name, b]));
            const favTouched =
              typeof window !== 'undefined' &&
              window.localStorage.getItem('komanavi_board_fav_touched_v1') === '1';
            const customMinorBoards = saved.boardDirectory.filter(
              (b) => b.minor && b.id !== 'b9' && b.id !== 'b10'
            );
            const mergedOfficial = officialDefaults.map((b) => {
              const match = saved.boardDirectory?.find((s) => s.name === b.name);
              return match && favTouched ? { ...b, fav: Boolean(match.fav) } : b;
            });
            p.setBoardDirectory([
              ...customMinorBoards,
              ...mergedOfficial.filter((b) => defaultByName.has(b.name)),
            ]);
          }
        }
        const cleanCommunityBadge = (b?: string) =>
          b ? b.replace(/\s*·?\s*学内上位\s*[\d.]+%/g, '').replace(/\s*·?\s*上位\s*[\d.]+%/g, '').trim() : b;
        if (Array.isArray(saved.posts)) {
          const validSavedPosts = saved.posts.filter((item): item is NonNullable<typeof item> => Boolean(item && typeof item === 'object' && typeof item.id === 'string'));
          const upgraded = validSavedPosts.map((item) => {
            const safeComments = Array.isArray(item.comments) ? item.comments.filter((c) => Boolean(c && typeof c === 'object')) : [];
            return {
              ...item,
              authorRankBadge: cleanCommunityBadge(item.authorRankBadge),
              comments: safeComments.map((c) => ({
                ...c,
                authorRankBadge: cleanCommunityBadge(c.authorRankBadge),
              })),
            };
          });
          p.setPosts(allowLocalDemo ? upgraded : filterOutDemoPosts(upgraded));
        }
        restoreLocalTimetable(saved, allowLocalDemo);
        if (Array.isArray(saved.semesterArchives)) {
          p.setSemesterArchives(saved.semesterArchives);
        }
        if (saved.graduationSettings && typeof saved.graduationSettings === 'object') {
          const gs = saved.graduationSettings;
          const isLegacyMockGrad =
            !allowLocalDemo &&
            gs.priorGpa === 3.95 &&
            gs.earnedByCategory?.教養 === 18 &&
            gs.earnedByCategory?.専門必修 === 16;
          p.setGraduationSettings(
            isLegacyMockGrad
              ? {
                  ...gs,
                  targetGpa: 0,
                  priorGpa: 0,
                  earnedByCategory: { 教養: 0, 外国語: 0, 専門必修: 0, 専門選択: 0, 自由: 0 },
                }
              : gs
          );
        }
        const savedMyNote = typeof saved.myNote === 'string' ? saved.myNote : '';
        const savedMyNoteRemaining = typeof saved.myNoteRemaining === 'number' ? saved.myNoteRemaining : 0;
        const savedMyNoteExpiresAt = typeof saved.myNoteExpiresAt === 'string' ? saved.myNoteExpiresAt : null;
        const isLegacyMockNote =
          !allowLocalDemo && savedMyNote === '3限空きコマ' && savedMyNoteRemaining === 54 && !savedMyNoteExpiresAt;
        if (isLegacyMockNote) {
          p.setMyNote('');
          p.setMyNoteRemaining(0);
          p.setMyNoteExpiresAt(null);
        } else {
          const resolvedNote = resolveMyStatusNoteState({
            myNote: savedMyNote,
            myNoteRemaining: savedMyNoteRemaining,
            myNoteExpiresAt: savedMyNoteExpiresAt,
          });
          p.setMyNote(resolvedNote.myNote);
          p.setMyNoteRemaining(resolvedNote.myNoteRemaining);
          p.setMyNoteExpiresAt(resolvedNote.myNoteExpiresAt);
        }
        if (Array.isArray(saved.readNoteIds)) {
          const cleanReadIds = saved.readNoteIds.filter((id): id is string => typeof id === 'string');
          p.setReadNoteIds(cleanReadIds);
          if (!allowLocalDemo) p.setFriendNotes([]);
        }
        if (Array.isArray(saved.dmThreads)) {
          const validDms = saved.dmThreads.filter((t): t is NonNullable<typeof t> => Boolean(t && typeof t === 'object' && typeof t.id === 'string'));
          const hydratedDms = validDms.map((t) => ({
            ...t,
            messages: Array.isArray(t.messages) ? t.messages : [],
          }));
          const sanitizedPersistedDms = preserveMandatoryOfficialThread({
            filteredThreads: filterOutDemoDmThreads(hydratedDms),
            previousThreads: hydratedDms,
            uni: saved.uni ? (getSupportedUniversity(saved.uni)?.name ?? saved.uni) : p.uniRef.current,
            officialVerified: p.officialAccountVerifiedRef.current,
          });
          p.setDmThreads(sanitizedPersistedDms);
        } else {
          p.setDmThreads((prev) =>
            preserveMandatoryOfficialThread({
              filteredThreads: filterOutDemoDmThreads(prev),
              previousThreads: prev,
              uni: saved.uni ? (getSupportedUniversity(saved.uni)?.name ?? saved.uni) : p.uniRef.current,
              officialVerified: p.officialAccountVerifiedRef.current,
            })
          );
        }
        if (allowLocalDemo) {
          void import('@/data/seed').then((seedMod) => {
            const cur = latestRef.current;
            cur.setNotifications(seedMod.getInitialDemoNotifications(true));
            if (Array.isArray(saved.posts)) {
              const seedById = new Map(seedMod.INITIAL_POSTS.map((sp) => [sp.id, sp]));
              const validSavedPosts = saved.posts.filter((item): item is NonNullable<typeof item> => Boolean(item && typeof item === 'object' && typeof item.id === 'string'));
              const savedIds = new Set(validSavedPosts.map((item) => item.id));
              const upgraded = validSavedPosts.map((item) => {
                const safeComments = Array.isArray(item.comments) ? item.comments.filter((c) => Boolean(c && typeof c === 'object')) : [];
                const seedMatch = seedById.get(item.id);
                if (!seedMatch) return item;
                const seedCommentIds = new Set(seedMatch.comments.map((c) => c.id));
                const extraComments = safeComments
                  .filter((c) => !seedCommentIds.has(c.id))
                  .map((c) => ({ ...c, authorRankBadge: cleanCommunityBadge(c.authorRankBadge) }));
                return {
                  ...item,
                  title: seedMatch.title,
                  body: seedMatch.body,
                  author: seedMatch.author,
                  authorRankBadge: seedMatch.authorRankBadge,
                  createdMinutesAgo: item.createdMinutesAgo ?? seedMatch.createdMinutesAgo,
                  comments: [...seedMatch.comments, ...extraComments],
                };
              });
              cur.setPosts([...upgraded, ...seedMod.INITIAL_POSTS.filter((sp) => !savedIds.has(sp.id))]);
            } else {
              cur.setPosts(seedMod.getInitialDemoPosts(true));
            }
            const readSet = new Set(Array.isArray(saved.readNoteIds) ? saved.readNoteIds.filter((id): id is string => typeof id === 'string') : []);
            cur.setFriendNotes(
              ensureFriendNotesExpiresAt(
                seedMod.INITIAL_FRIEND_NOTES.map((n) => (readSet.has(n.id) ? { ...n, unread: false } : n))
              )
            );
            if (!Array.isArray(saved.komaProfiles) || saved.komaProfiles.length === 0) {
              cur.setKomaProfiles((prev) =>
                mergeKomaProfilesState({
                  incoming: seedMod.getInitialDemoKomaProfiles(true),
                  previous: prev,
                  source: 'demo',
                  hasSession: false,
                  allowDemoSeed: allowLocalDemo,
                  blockedAuthors: restoredBlocked,
                })
              );
            } else {
              cur.setKomaProfiles((prev) =>
                mergeKomaProfilesState({
                  incoming: prev,
                  previous: prev,
                  source: 'local',
                  hasSession: false,
                  allowDemoSeed: allowLocalDemo,
                  blockedAuthors: restoredBlocked,
                  demoSeed: seedMod.INITIAL_KOMA_PROFILES,
                })
              );
            }
            if (!Array.isArray(saved.komaThreads) || saved.komaThreads.length === 0) {
              cur.setKomaThreads(seedMod.getInitialDemoKomaThreads(true));
            } else {
              cur.setKomaThreads((prev) => mergeQaDemoById(prev, seedMod.INITIAL_KOMA_THREADS));
            }
          });
        }
        if (saved.selectedCampus) p.setSelectedCampus(saved.selectedCampus);
        if (saved.uni || (saved.campusData && typeof saved.campusData === 'object')) {
          const restoredUni = saved.uni ? (getSupportedUniversity(saved.uni)?.name ?? saved.uni) : p.uniRef.current;
          const freshCampuses = buildCampusDataForUniversity(restoredUni, allowLocalDemo);
          if (saved.campusData && typeof saved.campusData === 'object') {
            for (const [k, val] of Object.entries(freshCampuses)) {
              const savedEntry = saved.campusData[k];
              const promotedPins = (savedEntry?.pins ?? []).filter((pin) => pin.id.startsWith('mp_promoted_'));
              if (promotedPins.length > 0) {
                const existingIds = new Set(val.pins.map((pin) => pin.id));
                val.pins = [...val.pins, ...promotedPins.filter((pin) => !existingIds.has(pin.id))];
              }
            }
          }
          p.setCampusData(freshCampuses);
        }
        if (Array.isArray(saved.komaProfiles)) {
          const validKoma = saved.komaProfiles.filter((item): item is NonNullable<typeof item> => Boolean(item && typeof item === 'object' && item.specs && item.konomiCards));
          if (validKoma.length === saved.komaProfiles.length && validKoma.length > 0) {
            p.setKomaProfiles((prev) =>
              mergeKomaProfilesState({
                incoming: validKoma,
                previous: prev,
                source: 'local',
                hasSession: false,
                allowDemoSeed: allowLocalDemo,
                blockedAuthors: restoredBlocked,
              })
            );
          }
        }
        if (Array.isArray(saved.komaThreads)) {
          p.setKomaThreads(allowLocalDemo ? saved.komaThreads : filterOutDemoKomaThreads(saved.komaThreads));
        }
        if (saved.accountRoleMode === 'student' || saved.accountRoleMode === 'obog') {
          p.setAccountRoleMode(saved.accountRoleMode);
        }
        if (saved.komaPurposeBadge) p.setKomaPurposeBadge(saved.komaPurposeBadge);
        if (Array.isArray(saved.myPrivateCustomCards)) p.setMyPrivateCustomCards(saved.myPrivateCustomCards);
        if (typeof saved.dailyLikesUsed === 'number') p.setDailyLikesUsed(saved.dailyLikesUsed);
        if (saved.komaGenderSelf === '男性' || saved.komaGenderSelf === '女性' || saved.komaGenderSelf === '非公開') {
          p.setKomaGenderSelf(saved.komaGenderSelf);
        }
        if (typeof saved.komaShowGender === 'boolean') p.setKomaShowGender(saved.komaShowGender);
        if (typeof saved.komaShowFaculty === 'boolean') p.setKomaShowFaculty(saved.komaShowFaculty);
        if (typeof saved.komaShowGrade === 'boolean') p.setKomaShowGrade(saved.komaShowGrade);
        if (Array.isArray(saved.myKonomiCards)) p.setMyKonomiCards(saved.myKonomiCards);
        if (saved.mySpecs && typeof saved.mySpecs === 'object') p.setMySpecs(saved.mySpecs);
        if (Array.isArray(saved.myPhotos)) p.setMyPhotos(saved.myPhotos);
        if (typeof saved.tutorialSeen === 'boolean') p.setTutorialSeen(saved.tutorialSeen);
      } catch (error) {
        // A single incompatible field must never erase the user's entire local profile.
        logSafeError('saved_app_state_restore_failed', error);
      }
    } else {
      p.setDoodleIdx(Math.floor(Math.random() * 35));
      if (IS_DEMO_SEED_ENABLED) {
        void import('@/data/seed').then((seedMod) => {
          const cur = latestRef.current;
          cur.setNotifications(seedMod.getInitialDemoNotifications(true));
          cur.setPosts(seedMod.getInitialDemoPosts(true));
          cur.setFriendNotes(ensureFriendNotesExpiresAt(seedMod.getInitialDemoFriendNotes(true)));
          cur.setDmThreads((prev) =>
            preserveMandatoryOfficialThread({
              filteredThreads: filterOutDemoDmThreads(prev),
              previousThreads: prev,
              uni: cur.uniRef.current,
              officialVerified: cur.officialAccountVerifiedRef.current,
            })
          );
          cur.setKomaProfiles(seedMod.getInitialDemoKomaProfiles(true));
          cur.setKomaThreads(seedMod.getInitialDemoKomaThreads(true));
        });
      }
    }
    p.hydrateByokFromCache();
    if (typeof window !== 'undefined') {
      try {
        const tutScope = (saved?.email || 'local-student').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
        const parsedTut = readCachedJson<unknown[]>(`komanavi_tutorial_done_v1_${tutScope}`, []);
        if (Array.isArray(parsedTut) && parsedTut.length > 0) {
          p.setTutorialCompletedSteps(parsedTut.filter((x): x is string => typeof x === 'string'));
        }
        const searchParams = new URLSearchParams(window.location.search);
        const friendParam = searchParams.get('add_friend');
        if (friendParam) {
          const parsedFriend = parseFriendInvitePayload(`?add_friend=${friendParam}`);
          if (parsedFriend?.name) {
            const cleanFriend = parsedFriend.name;
            const safeDoodle =
              typeof parsedFriend.doodleIdx === 'number'
                ? parsedFriend.doodleIdx
                : cleanFriend.length % 6;
            const cleanFac = parsedFriend.faculty || '';
            const stamp = Date.now();
            const newId = `qr_link_${stamp}`;
            const qrThreadId = `dm_qr_${stamp}`;
            p.setFriendNotes((prev) => {
              if (prev.some((n) => n.name === cleanFriend && n.id.startsWith('qr_'))) return prev;
              return [
                {
                  id: newId,
                  threadId: qrThreadId,
                  name: cleanFriend,
                  doodleIdx: safeDoodle,
                  text: cleanFac ? `${cleanFac} · QR招待で友だち追加！` : 'QR招待で友だちになりました！',
                  remaining: 86400,
                  expiresAt: createStatusNoteExpiresAt(stamp, 86400),
                  unread: false,
                  friendsOnly: true,
                },
                ...prev,
              ];
            });
            p.setDmThreads((prev) => {
              const existing = prev.find((t) => t.name === cleanFriend && t.category === '友だち');
              if (existing) return prev;
              return [
                {
                  id: qrThreadId,
                  category: '友だち',
                  name: cleanFriend,
                  sub: parsedFriend.uni
                    ? `${parsedFriend.uni}${cleanFac ? ` · ${cleanFac}` : ''}`
                    : cleanFac || 'QR招待から追加した友だち',
                  doodleIdx: safeDoodle,
                  unread: false,
                  time: 'たった今',
                  messages: [],
                },
                ...prev,
              ];
            });
          }
          try {
            const cleaned = new URL(window.location.href);
            cleaned.searchParams.delete('add_friend');
            window.history.replaceState({}, '', `${cleaned.pathname}${cleaned.search}${cleaned.hash}`);
          } catch {
            // ignore URL cleanup failures
          }
        }
        const groupParam = searchParams.get('group');
        if (groupParam && groupParam.trim()) {
          p.setPendingGroupInviteId(groupParam.trim());
          p.setActiveChapter(4);
        }
        const miniParam = searchParams.get('mini');
        if (miniParam && miniParam.trim()) {
          p.setPendingMiniSlug(miniParam.trim().toLowerCase());
          p.setActiveChapter(0);
        }
      } catch {
        // Ignore query / tutorial restore error
      }
    }
    p.setHydrated(true);
  }, [latestRef, restoreLocalTimetable]);

  return { syncFromSupabase };
}
