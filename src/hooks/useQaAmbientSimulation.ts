'use client';

import type React from 'react';
import { useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import {
  AI_QA_PERSONAS,
  QA_PULSE_BOARD_POSTS,
  QA_PULSE_FEED_TEMPLATES,
  QA_PULSE_FRIEND_NOTES,
  computeAmbientNextDelayMs,
  generateQaBoardComment,
  generateQaDmReply,
} from '@/lib/qaLiveSimulation';
import { STATUS_NOTE_DURATION_MINUTES, createStatusNoteExpiresAt } from '@/lib/statusNoteTimer';
import {
  formatCompactPushPreview,
  parsePushNavigatePayload,
  type PushNavigatePayload,
} from '@/lib/pushNavigation';
import { isEngagementMilestone } from '@/lib/pushMilestones';
import type {
  AppNotificationItem,
  CampusMapData,
  DmThread,
  FriendNote,
  KomaProfile,
  PostItem,
} from '@/types/komanavi';

export interface QaFeedPulseDetail {
  type: 'new_post' | 'new_comment';
  templateIdx: number;
  commentText?: string;
  commentAuthor?: string;
  commentMeta?: string;
}

export interface QaGroupPulseDetail {
  stepSeed: number;
}

interface UseQaAmbientSimulationOptions {
  onboarded: boolean;
  sessionUserId: string | null;
  tutorialLiveActive: boolean;
  allowDemo?: boolean;
  aiLiveSimEnabled?: boolean;
  setFriendNotes: React.Dispatch<React.SetStateAction<FriendNote[]>>;
  setCampusData: React.Dispatch<React.SetStateAction<Record<string, CampusMapData>>>;
  setPosts: React.Dispatch<React.SetStateAction<PostItem[]>>;
  setKomaProfiles: React.Dispatch<React.SetStateAction<KomaProfile[]>>;
  setDmThreads?: React.Dispatch<React.SetStateAction<DmThread[]>>;
  setNotifications?: React.Dispatch<React.SetStateAction<AppNotificationItem[]>>;
}

function fireMockLivePushBanner(params: {
  title: string;
  body: string;
  kind: string;
  targetTab?: number;
  roomId?: string;
  threadId?: string;
  groupId?: string;
  postId?: string;
  profileId?: string;
}): void {
  if (typeof window === 'undefined') return;
  const compact = formatCompactPushPreview(params.title, params.body);
  const payload: PushNavigatePayload = parsePushNavigatePayload(
    {
      kind: params.kind,
      type: params.kind,
      targetTab: params.targetTab,
      roomId: params.roomId,
      threadId: params.threadId,
      groupId: params.groupId,
      postId: params.postId,
      profileId: params.profileId,
    },
    compact.title,
    compact.body
  );
  window.dispatchEvent(
    new CustomEvent<PushNavigatePayload>('komanavi-foreground-push', {
      detail: payload,
    })
  );

  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalNotifications')) {
    void LocalNotifications.checkPermissions()
      .then((perm) => {
        if (perm?.display !== 'granted') return;
        return LocalNotifications.schedule({
          notifications: [
            {
              id: 20_000 + Math.floor(Math.random() * 50_000),
              title: compact.title,
              body: compact.body || '新しい通知があります',
              channelId: 'komanavi_default',
              schedule: { at: new Date(Date.now() + 250), allowWhileIdle: true },
              extra: {
                kind: params.kind,
                type: params.kind,
                targetTab: params.targetTab !== undefined ? String(params.targetTab) : undefined,
                roomId: params.roomId,
                threadId: params.threadId,
                groupId: params.groupId,
                postId: params.postId,
                profileId: params.profileId,
              },
            },
          ],
        });
      })
      .catch(() => undefined);
  } else if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      new Notification(compact.title, { body: compact.body });
    } catch {
      // Ignore restricted notification context
    }
  }
}

const QA_DM_CONVERSATION_PROMPTS = [
  '今キャンパス着いた〜！このあと空きコマかぶってる？',
  'さっきの講義、小テスト範囲のプリント見つけたから送るね！',
  '生協の限定ドリンクもう飲んだ？3限前に行こうかなって☕',
  '今日図書館2Fけっこう空いてたよ〜、一緒にレポートやる？',
  '今週の木曜って午後ひま？サークル見に行こうかと思って！',
];

const QA_KOMA_REQUEST_MESSAGES = [
  '同じキャンパスで空きコマが合ったので、よかったら話しませんか？☕',
  'プロフィール見て趣味合いそうだなって思いました！図書館でよく作業してます〜',
  '今週の空きコマ、生協カフェで少しおしゃべりしませんか？🙌',
  '写真スポットとか美味しいお店の話題合いそうでリクエストしました！',
];

/**
 * Runs realistic randomized AI live activity across boards, DMs, KomaTomo, Campus Groups,
 * Campus Feed, Status Notes, and Map pins when IS_DEMO_SEED_ENABLED && aiLiveSimEnabled === true.
 * Never activates in Release builds, Guest mode (`allowDemo=false`), or when switched OFF.
 */
export function useQaAmbientSimulation({
  onboarded,
  tutorialLiveActive,
  allowDemo = IS_DEMO_SEED_ENABLED,
  aiLiveSimEnabled = false,
  setFriendNotes,
  setCampusData,
  setPosts,
  setKomaProfiles,
  setDmThreads,
  setNotifications,
}: UseQaAmbientSimulationOptions): void {
  const qaPulseTickRef = useRef(0);

  useEffect(() => {
    if (!IS_DEMO_SEED_ENABLED || !allowDemo || !aiLiveSimEnabled || !onboarded || tutorialLiveActive) {
      return;
    }

    let cancelled = false;
    let nextTimer: number | null = null;
    const extraTimers: number[] = [];

    const pushNotifItem = (item: AppNotificationItem) => {
      setNotifications?.((prev) => [item, ...prev].slice(0, 60));
    };

    const pickWeightedChannel = (step: number): number => {
      if (step === 0) return 2; // Quick first activity: live AI board comment/post
      const roll = Math.random();
      if (roll < 0.22) return 0; // DM chat from friend/circle
      if (roll < 0.42) return 2; // AI-to-AI board comment
      if (roll < 0.56) return 8; // Fresh AI board post
      if (roll < 0.70) return 7; // Campus Group OpenChat live message
      if (roll < 0.80) return 9; // Campus Feed AI post/comment
      if (roll < 0.88) return 4; // Friend note & campus pin walk
      if (roll < 0.94) return 3; // Organic post likes
      if (roll < 0.98) return 1; // KomaTomo talk request
      return step % 2 === 0 ? 5 : 6; // Occasional class/room alerts
    };

    const runStep = () => {
      if (cancelled) return;
      const scheduleNext = (bursty = false) => {
        if (cancelled) return;
        nextTimer = window.setTimeout(runStep, computeAmbientNextDelayMs(bursty));
      };

      if (typeof document !== 'undefined' && document.hidden) {
        scheduleNext(false);
        return;
      }

      const step = qaPulseTickRef.current;
      qaPulseTickRef.current = step + 1;
      const nowIso = new Date().toISOString();
      const stamp = Date.now();
      const channelIdx = pickWeightedChannel(step);
      let triggerBurst = false;

      if (channelIdx === 0 && setDmThreads) {
        let targetThreadId = 'dm1';
        let targetPeerName = 'はるか';
        let sentBody = '';
        setDmThreads((prev) => {
          const candidates = prev.filter((t) => t.category !== '公式・通知');
          const peer =
            candidates.length > 0
              ? candidates[Math.floor(Math.random() * candidates.length)]
              : prev[0];
          if (!peer) {
            const promptText = QA_DM_CONVERSATION_PROMPTS[step % QA_DM_CONVERSATION_PROMPTS.length];
            const replyText = generateQaDmReply(targetPeerName, promptText, '友だち');
            sentBody = replyText;
            return [
              {
                id: `dm_ai_${stamp}`,
                category: '友だち',
                name: targetPeerName,
                sub: '法学部 3回生',
                doodleIdx: 26,
                unread: true,
                time: 'たった今',
                lastMessageAt: nowIso,
                messages: [
                  {
                    id: `dm_msg_${stamp}`,
                    from: 'them',
                    text: replyText,
                    time: 'たった今',
                    createdAtIso: nowIso,
                  },
                ],
              },
              ...prev,
            ];
          }
          targetThreadId = peer.id;
          targetPeerName = peer.name;
          const history = peer.messages.slice(-5).map((m) => ({ from: m.from, text: m.text }));
          const lastMsg = peer.messages[peer.messages.length - 1];
          const promptSeed = lastMsg?.text || QA_DM_CONVERSATION_PROMPTS[step % QA_DM_CONVERSATION_PROMPTS.length];
          const nextBody =
            lastMsg?.from === 'me'
              ? generateQaDmReply(peer.name, lastMsg.text, peer.category, history, peer.sub)
              : QA_DM_CONVERSATION_PROMPTS[(step + peer.name.length) % QA_DM_CONVERSATION_PROMPTS.length];
          sentBody = nextBody;
          return prev.map((t) =>
            t.id !== peer.id
              ? t
              : {
                  ...t,
                  unread: true,
                  time: 'たった今',
                  lastMessageAt: nowIso,
                  messages: [
                    ...t.messages,
                    {
                      id: `dm_msg_${stamp}`,
                      from: 'them',
                      text: nextBody,
                      time: 'たった今',
                      createdAtIso: nowIso,
                    },
                  ],
                }
          );
        });
        if (sentBody) {
          pushNotifItem({
            id: `mock_ai_dm_${stamp}`,
            kind: 'koma_msg',
            title: targetPeerName,
            body: sentBody,
            time: 'たった今',
            createdAtIso: nowIso,
            read: false,
            targetTab: 2,
            targetThreadId,
          });
          fireMockLivePushBanner({
            title: targetPeerName,
            body: sentBody,
            kind: 'dm',
            targetTab: 2,
            roomId: targetThreadId,
          });
        }
      } else if (channelIdx === 1) {
        const persona = AI_QA_PERSONAS[step % AI_QA_PERSONAS.length];
        const msgBody = QA_KOMA_REQUEST_MESSAGES[step % QA_KOMA_REQUEST_MESSAGES.length];
        let hitProfileId = 'kt1';
        setKomaProfiles((prev) =>
          prev.map((p, idx) => {
            if (idx === step % Math.max(1, prev.length)) {
              hitProfileId = p.id;
              return {
                ...p,
                footprintAt: 'たった今',
                receivedLike: 'super',
                receivedMessage: msgBody,
                superLikedAt: nowIso,
              };
            }
            return p;
          })
        );
        pushNotifItem({
          id: `mock_ai_koma_${stamp}`,
          kind: 'match',
          title: persona.name,
          body: `リクエスト: ${msgBody}`,
          time: 'たった今',
          createdAtIso: nowIso,
          read: false,
          targetTab: 4,
          komaAction: 'requests',
          komaProfileId: hitProfileId,
        });
        fireMockLivePushBanner({
          title: persona.name,
          body: `リクエスト: ${msgBody}`,
          kind: 'talk_request',
          targetTab: 4,
          profileId: hitProfileId,
        });
      } else if (channelIdx === 2) {
        let hitPostId = '';
        let hitPostTitle = '掲示板';
        let nextCommentCount = 0;
        let commentText = '';
        setPosts((prev) => {
          if (prev.length === 0) {
            const tpl = QA_PULSE_BOARD_POSTS[step % QA_PULSE_BOARD_POSTS.length];
            return [
              {
                ...tpl,
                id: `qa_pulse_post_${stamp}`,
                time: 'たった今',
                createdAtIso: nowIso,
                createdMinutesAgo: 0,
                liked: false,
                reports: 0,
                reportedByMe: false,
                blinded: false,
                hidden: false,
              },
              ...prev,
            ];
          }
          const pickRange = Math.min(prev.length, 10);
          const chosenIdx = Math.floor(Math.random() * pickRange);
          const target = prev[chosenIdx];
          hitPostId = target.id;
          hitPostTitle = target.title || '掲示板';
          nextCommentCount = target.comments.length + 1;
          const lastCommentText = target.comments[target.comments.length - 1]?.text ?? target.body;
          const sim = generateQaBoardComment(
            target.title,
            lastCommentText,
            Boolean(target.isMine),
            target.comments
          );
          commentText = sim.text;
          const nextNum = target.comments.length + 1;
          return prev.map((p, i) =>
            i === chosenIdx
              ? {
                  ...p,
                  likes: p.likes + (Math.random() < 0.45 ? 1 : 0),
                  comments: [
                    ...p.comments,
                    {
                      id: `c_ai_${stamp}`,
                      author: sim.isOp ? '主' : (sim.replyAuthor || `匿名${nextNum}`),
                      authorRankBadge: sim.isOp ? target.authorRankBadge : (sim.replyBadge || 'Lv.8 2回生'),
                      anonNum: sim.isOp ? undefined : nextNum,
                      text: sim.text,
                      time: 'たった今',
                      createdAtIso: nowIso,
                      isOp: sim.isOp,
                      upvotes: 1,
                      downvotes: 0,
                    },
                  ],
                }
              : p
          );
        });
        if (commentText && isEngagementMilestone(nextCommentCount)) {
          const milestoneBody = `コメントが${nextCommentCount}件に達しました`;
          pushNotifItem({
            id: `mock_ai_board_${stamp}`,
            kind: 'reply',
            title: hitPostTitle.slice(0, 24),
            body: milestoneBody,
            time: 'たった今',
            createdAtIso: nowIso,
            read: false,
            targetTab: 0,
            targetPostId: hitPostId || undefined,
          });
          fireMockLivePushBanner({
            title: hitPostTitle.slice(0, 24),
            body: milestoneBody,
            kind: 'post_comment',
            targetTab: 0,
            postId: hitPostId || undefined,
          });
        }
        triggerBurst = Math.random() < 0.3;
      } else if (channelIdx === 8) {
        // Fresh AI post created on board
        const tpl = QA_PULSE_BOARD_POSTS[step % QA_PULSE_BOARD_POSTS.length];
        const newPostId = `qa_pulse_post_${stamp}`;
        let inserted = false;
        setPosts((prev) => {
          const recentDup = prev.slice(0, 8).some((p) => p.title === tpl.title);
          if (recentDup) return prev;
          inserted = true;
          return [
            {
              ...tpl,
              id: newPostId,
              time: 'たった今',
              createdAtIso: nowIso,
              createdMinutesAgo: 0,
              liked: false,
              reports: 0,
              reportedByMe: false,
              blinded: false,
              hidden: false,
            },
            ...prev,
          ];
        });
        if (inserted) {
          // Schedule natural follow-up AI comment shortly after posting
          const followTimer = window.setTimeout(() => {
            if (cancelled) return;
            const followIso = new Date().toISOString();
            const sim = generateQaBoardComment(tpl.title, tpl.body, true, []);
            setPosts((prev) =>
              prev.map((p) =>
                p.id === newPostId
                  ? {
                      ...p,
                      likes: p.likes + 1,
                      comments: [
                        ...p.comments,
                        {
                          id: `c_ai_follow_${Date.now()}`,
                          author: sim.replyAuthor || '匿名1',
                          authorRankBadge: sim.replyBadge || 'Lv.8 3回生',
                          anonNum: 1,
                          text: sim.text,
                          time: 'たった今',
                          createdAtIso: followIso,
                          isOp: false,
                          upvotes: 1,
                          downvotes: 0,
                        },
                      ],
                    }
                  : p
              )
            );
          }, 3400 + Math.round(Math.random() * 2500));
          extraTimers.push(followTimer);
        }
      } else if (channelIdx === 7) {
        window.dispatchEvent(
          new CustomEvent<QaGroupPulseDetail>('komanavi-qa-group-pulse', {
            detail: { stepSeed: step },
          })
        );
      } else if (channelIdx === 9) {
        const tplIdx = step % QA_PULSE_FEED_TEMPLATES.length;
        const detail: QaFeedPulseDetail =
          step % 2 === 0
            ? { type: 'new_post', templateIdx: tplIdx }
            : { type: 'new_comment', templateIdx: tplIdx };
        window.dispatchEvent(
          new CustomEvent<QaFeedPulseDetail>('komanavi-qa-feed-pulse', {
            detail,
          })
        );
      } else if (channelIdx === 3) {
        let likedTitle = '投稿';
        let hitPostId = '';
        let nextLikeCount = 0;
        setPosts((prev) => {
          if (prev.length === 0) return prev;
          const idx = Math.floor(Math.random() * Math.min(prev.length, 8));
          return prev.map((p, i) => {
            if (i !== idx) return p;
            likedTitle = p.title;
            hitPostId = p.id;
            nextLikeCount = p.likes + 1;
            return { ...p, likes: nextLikeCount };
          });
        });
        if (isEngagementMilestone(nextLikeCount)) {
          const milestoneBody = `いいねが${nextLikeCount}件に達しました`;
          pushNotifItem({
            id: `mock_ai_like_${stamp}`,
            kind: 'like',
            title: likedTitle.slice(0, 24),
            body: milestoneBody,
            time: 'たった今',
            createdAtIso: nowIso,
            read: false,
            targetTab: 0,
            targetPostId: hitPostId || undefined,
          });
          fireMockLivePushBanner({
            title: likedTitle.slice(0, 24),
            body: milestoneBody,
            kind: 'post_like',
            targetTab: 0,
            postId: hitPostId || undefined,
          });
        }
      } else if (channelIdx === 4) {
        const noteDef = QA_PULSE_FRIEND_NOTES[step % QA_PULSE_FRIEND_NOTES.length];
        const nextText = noteDef.texts[(Math.floor(step / QA_PULSE_FRIEND_NOTES.length)) % noteDef.texts.length];
        const qaNoteMinutes = Math.max(1, STATUS_NOTE_DURATION_MINUTES - 1);
        const nextExpiresAt = createStatusNoteExpiresAt(stamp, qaNoteMinutes);
        setFriendNotes((prev) =>
          prev.map((n) =>
            n.threadId === noteDef.threadId
              ? { ...n, text: nextText, remaining: qaNoteMinutes, expiresAt: nextExpiresAt, unread: true }
              : n
          )
        );
        setCampusData((prev) => {
          const next: Record<string, CampusMapData> = {};
          const sign = step % 2 === 0 ? 1 : -1;
          for (const [k, val] of Object.entries(prev)) {
            next[k] = {
              ...val,
              pins: (val.pins ?? []).map((pin, idx) => ({
                ...pin,
                lat: pin.lat + sign * (idx % 2 === 0 ? 0.00018 : -0.00015),
                lng: pin.lng + sign * (idx % 2 === 0 ? -0.00016 : 0.00019),
              })),
            };
          }
          return next;
        });
      } else if (channelIdx === 5) {
        const cancelBody = '教養科目の教室が2号館204に変更されました';
        pushNotifItem({
          id: `mock_ai_cancel_${stamp}`,
          kind: 'cancel',
          title: '教室変更 · 教養科目',
          body: cancelBody,
          time: 'たった今',
          createdAtIso: nowIso,
          read: false,
          targetTab: 1,
        });
        fireMockLivePushBanner({
          title: '教室変更 · 教養科目',
          body: cancelBody,
          kind: 'cancel_notice',
          targetTab: 1,
        });
      } else {
        const firstPeriodBody = '09:00開始まであと15分です';
        pushNotifItem({
          id: `mock_ai_firstp_${stamp}`,
          kind: 'system',
          title: '1限 まもなく開始',
          body: firstPeriodBody,
          time: 'たった今',
          createdAtIso: nowIso,
          read: false,
          targetTab: 1,
        });
        fireMockLivePushBanner({
          title: '1限 まもなく開始',
          body: firstPeriodBody,
          kind: 'first_period',
          targetTab: 1,
        });
      }

      scheduleNext(triggerBurst);
    };

    const bootTimer = window.setTimeout(runStep, 1_800 + Math.round(Math.random() * 1_600));
    return () => {
      cancelled = true;
      window.clearTimeout(bootTimer);
      if (nextTimer) window.clearTimeout(nextTimer);
      extraTimers.forEach((t) => window.clearTimeout(t));
    };
  }, [
    allowDemo,
    aiLiveSimEnabled,
    onboarded,
    tutorialLiveActive,
    setFriendNotes,
    setCampusData,
    setPosts,
    setKomaProfiles,
    setDmThreads,
    setNotifications,
  ]);
}
