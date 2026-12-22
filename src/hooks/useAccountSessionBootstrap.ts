'use client';

import { useEffect } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { Capacitor } from '@capacitor/core';
import { useAccountCleanup } from '@/hooks/useAccountCleanup';
import { useSupabaseSessionSync } from '@/hooks/useSupabaseSessionSync';
import { getSupportedUniversity } from '@/data/universities';
import { IS_DEMO_SEED_ENABLED, filterOutDemoDmThreads, filterOutDemoFriendNotes, filterOutDemoKomaProfiles, filterOutDemoKomaThreads, filterOutDemoPosts, stripDemoPinsFromCampusData } from '@/data/seedCore';
import { getUniversityId, loadPersistedState } from '@/lib/komanaviService';
import { loadGuestSessionState } from '@/lib/guestSession';
import { fetchGuestBoardList } from '@/lib/guestBoardService';
import { loadCachedDmThreads, loadCachedKomaThreads, mergeCachedThreadCollections, saveCachedDmThreads, saveCachedKomaThreads } from '@/lib/localChatStore';
import type { DmThread, KomaThread, UniversityName } from '@/types/komanavi';

type Params = Parameters<typeof useAccountCleanup>[0] & Parameters<typeof useSupabaseSessionSync>[0] & {
  hydrated: boolean;
  authBootSettled: boolean;
  onboarded: boolean;
  entryBootEvaluatedRef: MutableRefObject<boolean>;
  setGuestAdmissionYear: Dispatch<SetStateAction<number | undefined>>;
  applyUniversityContext: (nextUni: UniversityName, nextFaculty?: string, nextYear?: string) => void;
  isGuest: boolean;
  dmThreads: DmThread[];
  komaThreads: KomaThread[];
};

export function useAccountSessionBootstrap(args: Params) {
  const { resetAllUserState, handleLogout, handleDeleteAccount } = useAccountCleanup(args);
  useSupabaseSessionSync({
    ...args,
    onSessionExpiredReset: () => resetAllUserState('session_expired'),
  });
  const {
    sessionUserId,
    email,
    suppressEntryPopupOnLogoutRef,
    setOnboarded,
    setIsGuest,
    setNickname,
    setDoodleIdx,
    setCustomPhotoUrl,
    setActivePlan,
    setSemesterArchives,
    setGraduationSettings,
    setPosts,
    setPlans,
    setKomaProfiles,
    setKomaThreads,
    setFriendNotes,
    setDmThreads,
    setGuestEntryPopup,
    setCampusData,
    isGuestRef,
    uni,
    isGuest,
    hydrated,
    authBootSettled,
    onboarded,
    entryBootEvaluatedRef,
    setGuestAdmissionYear,
    applyUniversityContext,
    dmThreads,
    komaThreads,
  } = args;

  useEffect(() => {
    if (!hydrated || !authBootSettled) return;
    if (sessionUserId) {
      setIsGuest(false);
      return;
    }
    if (entryBootEvaluatedRef.current) return;
    entryBootEvaluatedRef.current = true;
    const guestState = loadGuestSessionState();
    if (guestState.isGuest) {
      const targetUni = getSupportedUniversity(guestState.universityId)?.name ?? uni;
      const savedGuest = loadPersistedState('guest');
      isGuestRef.current = true;
      setIsGuest(true);
      setGuestAdmissionYear(guestState.admissionYear);
      if (savedGuest?.plans) setPlans(savedGuest.plans);
      if (savedGuest?.activePlan) setActivePlan(savedGuest.activePlan);
      if (savedGuest?.graduationSettings) setGraduationSettings(savedGuest.graduationSettings);
      if (Array.isArray(savedGuest?.semesterArchives)) setSemesterArchives(savedGuest.semesterArchives);
      setNickname(typeof savedGuest?.nickname === 'string' && savedGuest.nickname.trim() ? savedGuest.nickname : 'ゲストユーザー');
      if (typeof savedGuest?.doodleIdx === 'number') setDoodleIdx(savedGuest.doodleIdx);
      if (savedGuest?.customPhotoUrl !== undefined) setCustomPhotoUrl(savedGuest.customPhotoUrl);
      const restoredGuestFaculty =
        typeof savedGuest?.faculty === 'string' && savedGuest.faculty.trim() !== '未設定'
          ? savedGuest.faculty.trim()
          : '';
      const restoredGuestYear =
        typeof savedGuest?.year === 'string' && savedGuest.year.trim()
          ? savedGuest.year.trim()
          : guestState.grade;
      applyUniversityContext(targetUni, restoredGuestFaculty, restoredGuestYear);
      setOnboarded(true);
      setPosts(filterOutDemoPosts);
      setFriendNotes(filterOutDemoFriendNotes);
      setDmThreads((prev) => filterOutDemoDmThreads(prev));
      setKomaProfiles(filterOutDemoKomaProfiles);
      setKomaThreads(filterOutDemoKomaThreads);
      setCampusData(stripDemoPinsFromCampusData);
      void fetchGuestBoardList(getUniversityId(targetUni)).then((guestPosts) => {
        if (guestPosts.length > 0) setPosts(guestPosts);
      });
      return;
    }
    const isNativeApp = Capacitor.isNativePlatform();
    if (
      !onboarded &&
      !suppressEntryPopupOnLogoutRef.current &&
      (!isNativeApp || !guestState.entryPopupSeen)
    ) {
      setGuestEntryPopup({
        open: true,
        variant: 'entry',
        initialSubStep: 'prompt',
      });
    }
  }, [
    hydrated,
    authBootSettled,
    sessionUserId,
    onboarded,
    uni,
    applyUniversityContext,
    setPosts,
    setFriendNotes,
    setDmThreads,
    setKomaProfiles,
    setKomaThreads,
    setCampusData,
    setActivePlan,
    setCustomPhotoUrl,
    setDoodleIdx,
    setGraduationSettings,
    setSemesterArchives,
    setNickname,
    setPlans,
    entryBootEvaluatedRef,
    isGuestRef,
    setGuestAdmissionYear,
    setGuestEntryPopup,
    setIsGuest,
    setOnboarded,
    suppressEntryPopupOnLogoutRef,
  ]);

  // Commercial-app local-first chat persistence: hydrate deep IndexedDB chat history
  // per account scope and write-through immediately on DM / KomaTomo thread updates.
  const chatStoreScope = sessionUserId || (isGuest ? 'guest' : email || null);
  useEffect(() => {
    if (!hydrated || !chatStoreScope) return;
    let cancelled = false;
    const allowLocalDemo = IS_DEMO_SEED_ENABLED && !isGuest;
    void Promise.all([
      loadCachedDmThreads(chatStoreScope),
      loadCachedKomaThreads(chatStoreScope),
    ]).then(([cachedDms, cachedKoma]) => {
      if (cancelled) return;
      if (cachedDms.length > 0) {
        const sanitizedDms = filterOutDemoDmThreads(cachedDms);
        if (sanitizedDms.length > 0) {
          setDmThreads((prev) => mergeCachedThreadCollections(sanitizedDms, prev));
        }
      }
      if (cachedKoma.length > 0) {
        const sanitizedKoma = allowLocalDemo ? cachedKoma : filterOutDemoKomaThreads(cachedKoma);
        if (sanitizedKoma.length > 0) {
          setKomaThreads((prev) => mergeCachedThreadCollections(sanitizedKoma, prev));
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [chatStoreScope, hydrated, isGuest, setDmThreads, setKomaThreads]);

  useEffect(() => {
    if (!hydrated || !chatStoreScope) return;
    if (!onboarded && !isGuest && !sessionUserId && !email) return;
    saveCachedDmThreads(chatStoreScope, dmThreads);
  }, [chatStoreScope, dmThreads, email, hydrated, isGuest, onboarded, sessionUserId]);

  useEffect(() => {
    if (!hydrated || !chatStoreScope) return;
    if (!onboarded && !isGuest && !sessionUserId && !email) return;
    saveCachedKomaThreads(chatStoreScope, komaThreads);
  }, [chatStoreScope, email, hydrated, isGuest, komaThreads, onboarded, sessionUserId]);

  return { handleLogout, handleDeleteAccount };
}
