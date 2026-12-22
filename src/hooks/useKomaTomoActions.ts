'use client';

import { chatMapPinId, isChatMapPin, requestFocusChatMapPin } from '@/lib/chatMapPins';
import { useCallback, useEffect, useRef } from 'react';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { shouldPreserveQaDemoData } from '@/data/seedCore';
import { fetchIncomingIcebreakerRequests } from '@/lib/campusFeedService';
import { consumeTalkRequestAtomic } from '@/lib/iapService';
import { getUniversityId, saveRemoteIdentityProfile, toggleRemoteKomaLike } from '@/lib/komanaviService';
import {
  createOrGetLiveKomaThread,
  sendLiveKomaMessageRemote,
  syncKomaPhotosToStorage,
  upsertLiveKomaProfile,
} from '@/lib/liveSocialService';
import { generateQaKomaReply } from '@/lib/qaLiveSimulation';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { KomaPhotoItem, KomaPurposeBadge, KomaSpecs } from '@/types/komanavi';
import type { UseChatAndKomaActionsParams } from './useChatAndKomaActions.types';
import type { useChatMessaging } from './useChatMessaging';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function useKomaTomoActions(
  params: UseChatAndKomaActionsParams,
  scheduleQaTypingFlow: ReturnType<typeof useChatMessaging>['scheduleQaTypingFlow']
) {
  const { isGuest, onboarded, sessionUserId, setIncomingIcebreakerRequests } = params;
  const latestRef = useRef(params);
  latestRef.current = params;
  const komaProfileSaveSeqRef = useRef(0);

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

  const handleExitKomaChapter = useCallback(() => {
    const p = latestRef.current;
    p.switchChapter(p.previousMainChapter.current);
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
      } = latestRef.current;

      const saveSeq = ++komaProfileSaveSeqRef.current;
      const cleanNick = typeof next.nickname === 'string' ? next.nickname.trim().slice(0, 24) : '';
      const nicknameChanged = Boolean(cleanNick && cleanNick !== curNickname);
      const effectiveNickname = cleanNick || curNickname || '学生';
      if (nicknameChanged) {
        curSetNickname(cleanNick);
      }

      // Keep KomaTomo photos strictly separate from the account/MyPage avatar.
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
        if (komaProfileSaveSeqRef.current !== saveSeq) return;

        const finalPhotos = uploadedPhotos;
        const cur = latestRef.current;
        cur.setMyPhotos(finalPhotos);

        if (!UUID_RE.test(activeUid)) {
          cur.showToast('プロフィールを保存しました');
          return;
        }

        const photoUploadFailed = finalPhotos.some((item) => Boolean(item.customUrl?.startsWith('data:')));

        const identityPromise = nicknameChanged
          ? saveRemoteIdentityProfile({
              nickname: effectiveNickname,
              avatarType: cur.customPhotoUrl ? 'photo' : 'doodle',
              customPhotoUrl: cur.customPhotoUrl,
              doodleIdx: cur.doodleIdx,
            })
          : Promise.resolve({ ok: true as const });

        const [komaRes, identityRes] = await Promise.all([
          upsertLiveKomaProfile({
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
            photos: finalPhotos,
            freeSlots: (() => {
              const busy = new Set((curPlans[curActivePlan] ?? []).map((course) => `${course.day}-${course.period}`));
              const days = ['月曜', '火曜', '水曜', '木曜', '金曜'];
              const slots: string[] = [];
              for (let d = 0; d < 5; d += 1) for (let p = 1; p <= 5; p += 1) if (!busy.has(`${d}-${p}`)) slots.push(`${days[d]} ${p}限`);
              return slots;
            })(),
            qa: next.qa,
          }),
          identityPromise,
        ]);

        if (komaProfileSaveSeqRef.current !== saveSeq) return;
        if (!komaRes.ok) {
          cur.showToast('プロフィールを保存できませんでした');
          return;
        }
        if (photoUploadFailed) {
          cur.showToast('プロフィール写真のアップロードに失敗しました');
          return;
        }
        if (!identityRes.ok) {
          cur.showToast(identityRes.error || 'プロフィール写真を同期できませんでした');
          return;
        }
        cur.showToast('プロフィールを保存しました');
      }).catch((err: unknown) => {
        if (komaProfileSaveSeqRef.current === saveSeq) {
          const msg = err instanceof Error && err.message ? err.message : 'プロフィールを保存できませんでした';
          latestRef.current.showToast(msg);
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
        avatarUrl?: string | null;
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
        if (peerFallback?.avatarUrl && !existing.avatarUrl) {
          curSetKomaThreads((prev) =>
            prev.map((t) => (t.id === existing.id ? { ...t, avatarUrl: peerFallback.avatarUrl } : t))
          );
        }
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
      const resolvedAvatarUrl = prof?.avatarUrl ?? peerFallback?.avatarUrl ?? null;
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
          ...(resolvedAvatarUrl ? { avatarUrl: resolvedAvatarUrl } : {}),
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
        Boolean(initText) &&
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

  const handlePromoteKomaToMap = useCallback((kthId: string) => {
    const { komaThreads, selectedCampus, campusData, setDmThreads, setCampusData, switchChapter, showToast } =
      latestRef.current;
    const thread = komaThreads.find((candidate) => candidate.id === kthId);
    const campus = campusData[selectedCampus];
    if (!thread || !campus) {
      showToast('マップに追加できませんでした。キャンパスを確認してください');
      return;
    }

    const pinId = chatMapPinId(thread.profileId);
    const existingCampusEntry = Object.entries(campusData).find(([, entry]) =>
      entry.pins.some((pin) => pin.id === pinId)
    );
    if (existingCampusEntry) {
      requestFocusChatMapPin({ pinId, campus: existingCampusEntry[0] });
      switchChapter(3);
      return;
    }

    const dmId = `dm_promoted_${thread.profileId}`;
    setDmThreads((prev) => prev.some((dm) => dm.id === dmId) ? prev : [{
      id: dmId,
      category: '友だち',
      profileId: thread.profileId,
      name: thread.name,
      sub: thread.sub,
      avatarUrl: thread.avatarUrl,
      doodleIdx: thread.doodleIdx,
      unread: false,
      time: '',
      messages: [],
    }, ...prev]);
    setCampusData((prev) => {
      const currentCampus = prev[selectedCampus];
      if (!currentCampus || currentCampus.pins.some((pin) => pin.id === pinId)) return prev;

      // Keep saved chat shortcuts near campus without using a peer's location.
      const position = currentCampus.pins.filter(isChatMapPin).length;
      const angle = position * 2.4 + Math.PI / 4;
      const offset = Math.min(0.001, 0.0006 + position * 0.00005);
      return {
        ...prev,
        [selectedCampus]: {
          ...currentCampus,
          pins: [...currentCampus.pins, {
            id: pinId,
            threadId: dmId,
            name: thread.name,
            sub: thread.sub,
            avatarUrl: thread.avatarUrl,
            doodleIdx: thread.doodleIdx,
            lat: currentCampus.center[0] + Math.sin(angle) * offset,
            lng: currentCampus.center[1] + Math.cos(angle) * offset,
            zoneLabel: 'チャットから追加した目印',
          }],
        },
      };
    });
    showToast('マップに目印を追加しました');
    requestFocusChatMapPin({ pinId, campus: selectedCampus });
    switchChapter(3);
  }, []);

  return {
    handleExitKomaChapter,
    handleClearExternalOpenKomaTarget,
    handleRespondIcebreakerRequest,
    handleToggleKomaLike,
    handleCreatePrivateKonomiCard,
    handleUpdateMyKomaProfile,
    handleStartKomaChat,
    handlePromoteKomaToMap,
  };
}
