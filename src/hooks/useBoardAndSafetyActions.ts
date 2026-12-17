'use client';

import type React from 'react';
import { useCallback, useRef } from 'react';
import { OFFICIAL_BOARDS, formatCommunityRankLabel } from '@/data/constants';
import { IS_DEMO_SEED_ENABLED, shouldPreserveQaDemoData } from '@/data/seedCore';
import { cycleFleaPostStatus } from '@/lib/boardPostMeta';
import { deleteGuestBoardComment, deleteGuestBoardPost } from '@/lib/guestBoardService';
import {
  addRemotePostComment,
  createRemoteMinorBoard,
  createRemotePost,
  deleteRemotePost,
  deleteRemotePostComment,
  getUniversityId,
  setRemoteBoardFavorite,
  setRemotePostLike,
  submitRemotePostReport,
  submitRemoteTakedownReport,
  submitSupportTicket,
} from '@/lib/komanaviService';
import {
  blockAuthorRemote,
  blockPostAuthorRemote,
  clearBlockedAuthorsRemote,
  fetchBlockedAuthorsRemote,
  saveHiddenPostIds,
  unblockUserRemote,
  updatePostFleaStatusRemote,
} from '@/lib/liveSocialService';
import { markUploadedMediaAssetDeleted } from '@/lib/media/mediaUploadClient';
import {
  encodeMiniBoardTicketDetail,
  type MiniBoardApplicationRecord,
  type MiniBoardMetaRecord,
} from '@/lib/miniBoardSystem';
import { enqueueOfflineMutation } from '@/lib/offlineSyncQueue';
import { computeBoardReplyDelayMs, generateQaBoardComment } from '@/lib/qaLiveSimulation';
import { isSupabaseConfigured } from '@/lib/supabase';
import type {
  AccountRoleMode,
  AppNotificationItem,
  BoardDirectoryItem,
  BoardPostImage,
  PostItem,
  UniversityName,
} from '@/types/komanavi';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type StateSetter<T> = (value: T | ((prev: T) => T)) => void;

export interface UseBoardAndSafetyActionsParams {
  // User / session context
  sessionUserId: string | null;
  isGuest: boolean;
  uni: UniversityName;
  email: string;
  nickname: string;
  exp: number;
  peerDriftPts: number;
  userStrikes: number;
  accountRoleMode: AccountRoleMode;
  allowQaLocalDemo: boolean;
  offlineQueueScope: string;
  hiddenPostsScope: string;

  // Board / safety state snapshots
  posts: PostItem[];
  boardDirectory: BoardDirectoryItem[];
  blockedAuthors: string[];

  // Refs
  sessionUserIdRef: React.MutableRefObject<string | null>;
  hiddenPostIdsRef: React.MutableRefObject<string[]>;
  tutorialLiveRef: React.MutableRefObject<boolean>;

  // Helpers
  requireAuthGate: (reasonText: string, title?: string) => void;
  showToast: (message: string) => void;

  // Setters
  setPosts: StateSetter<PostItem[]>;
  setBoardDirectory: StateSetter<BoardDirectoryItem[]>;
  setBlockedAuthors: StateSetter<string[]>;
  setBlockedAnonPostIds: StateSetter<string[]>;
  setHiddenPostIds: StateSetter<string[]>;
  setExp: StateSetter<number>;
  setNotifications: StateSetter<AppNotificationItem[]>;
}

export function useBoardAndSafetyActions(params: UseBoardAndSafetyActionsParams) {
  const latestRef = useRef(params);
  latestRef.current = params;

  const handleBlockAuthor = useCallback(
    (
      authorLabel: string,
      meta?: { postId?: string; authorId?: string | null; isAnon?: boolean }
    ) => {
      const p = latestRef.current;
      if (!p.sessionUserId) {
        if (IS_DEMO_SEED_ENABLED && !p.isGuest) {
          if (meta?.isAnon || authorLabel === '匿名') {
            if (meta?.postId) {
              const targetId = meta.postId;
              p.setBlockedAnonPostIds((prev) => (prev.includes(targetId) ? prev : [...prev, targetId]));
            }
            return;
          }
          const localKey = meta?.authorId || authorLabel;
          p.setBlockedAuthors((prev) => (prev.includes(localKey) ? prev : [...prev, localKey]));
          return;
        }
        p.showToast('ログイン状態を確認できません。再ログインしてからブロックしてください。');
        return;
      }
      if (meta?.isAnon || authorLabel === '匿名') {
        const targetPostId = meta?.postId;
        if (!targetPostId) return;
        const captureUid = p.sessionUserId;
        p.setBlockedAnonPostIds((prev) => (prev.includes(targetPostId) ? prev : [...prev, targetPostId]));
        if (UUID_RE.test(targetPostId)) {
          void blockPostAuthorRemote(targetPostId)
            .then(async () => {
              const cur = latestRef.current;
              if (cur.sessionUserIdRef.current !== captureUid) return;
              const latestBlocked = await fetchBlockedAuthorsRemote(captureUid);
              if (cur.sessionUserIdRef.current === captureUid && latestBlocked.length > 0) {
                cur.setBlockedAuthors((prev) => Array.from(new Set([...prev, ...latestBlocked])));
              }
            })
            .catch((error) => {
              const cur = latestRef.current;
              cur.setBlockedAnonPostIds((prev) => prev.filter((id) => id !== targetPostId));
              cur.showToast(error instanceof Error ? error.message : 'ブロックを保存できませんでした');
            });
        }
        return;
      }
      const blockKey = meta?.authorId && UUID_RE.test(meta.authorId) ? meta.authorId : authorLabel;
      p.setBlockedAuthors((prev) => (prev.includes(blockKey) ? prev : [...prev, blockKey]));
      void blockAuthorRemote(
        p.sessionUserId,
        getUniversityId(p.uni),
        authorLabel,
        meta?.authorId ?? undefined
      ).catch((error) => {
        const cur = latestRef.current;
        cur.setBlockedAuthors((prev) => prev.filter((label) => label !== blockKey));
        cur.showToast(error instanceof Error ? error.message : 'ブロックを保存できませんでした');
      });
    },
    []
  );

  const handleUnblockAuthor = useCallback(async (authorKey: string) => {
    const p = latestRef.current;
    let removed = false;
    p.setBlockedAuthors((prev) => {
      removed = prev.includes(authorKey);
      return prev.filter((id) => id !== authorKey);
    });
    if (!p.sessionUserId) return true;
    const ok = await unblockUserRemote(authorKey, p.sessionUserId);
    if (!ok) {
      const cur = latestRef.current;
      if (removed) {
        cur.setBlockedAuthors((prev) => (prev.includes(authorKey) ? prev : [...prev, authorKey]));
      }
      cur.showToast('ブロック解除に失敗しました。もう一度試してください');
      return false;
    }
    return true;
  }, []);

  const handleBlockDmUser = useCallback(async (blockedId: string, blockedName: string) => {
    const p = latestRef.current;
    if (!p.sessionUserId) throw new Error('ログイン状態を確認できません。再ログインしてください。');
    await blockAuthorRemote(p.sessionUserId, getUniversityId(p.uni), blockedName, blockedId);
    latestRef.current.setBlockedAuthors((prev) => (prev.includes(blockedId) ? prev : [...prev, blockedId]));
  }, []);

  const handleBlockKomaProfile = useCallback((profileId: string, name: string) => {
    const p = latestRef.current;
    p.setBlockedAuthors((prev) => (prev.includes(profileId) ? prev : [...prev, profileId]));
    if (!p.sessionUserId) {
      if (IS_DEMO_SEED_ENABLED && !p.isGuest) {
        return;
      }
      p.setBlockedAuthors((prev) => prev.filter((id) => id !== profileId));
      p.showToast('ログイン状態を確認できません。再ログインしてからブロックしてください。');
      return;
    }
    return blockAuthorRemote(p.sessionUserId, getUniversityId(p.uni), name, profileId).catch((error) => {
      latestRef.current.setBlockedAuthors((prev) => prev.filter((id) => id !== profileId));
      throw error;
    });
  }, []);

  const handleUnblockKomaProfile = useCallback(async (profileId: string) => {
    const p = latestRef.current;
    let removed = false;
    p.setBlockedAuthors((prev) => {
      removed = prev.includes(profileId);
      return prev.filter((id) => id !== profileId);
    });
    if (!p.sessionUserId) return true;
    const ok = await unblockUserRemote(profileId, p.sessionUserId);
    if (!ok) {
      const cur = latestRef.current;
      if (removed) {
        cur.setBlockedAuthors((prev) => (prev.includes(profileId) ? prev : [...prev, profileId]));
      }
      cur.showToast('ブロック解除に失敗しました。もう一度試してください');
      return false;
    }
    return true;
  }, []);

  const handleKomaSafetyReport = useCallback(async (profileId: string, name: string) => {
    const p = latestRef.current;
    if (!p.sessionUserId) throw new Error('ログイン状態を確認できません。再ログインしてください。');
    await submitRemoteTakedownReport({
      userId: p.sessionUserId,
      uni: p.uni,
      category: 'コマ友ユーザー安全報告',
      target: profileId,
      detail: `${name}さんについてユーザーから安全報告が送信されました。`,
    });
  }, []);

  const handleClearBlockedAuthors = useCallback(() => {
    const p = latestRef.current;
    const prevBlocked = p.blockedAuthors;
    p.setBlockedAuthors([]);
    if (p.sessionUserId) {
      void clearBlockedAuthorsRemote(p.sessionUserId).then((ok) => {
        if (!ok) {
          const cur = latestRef.current;
          cur.setBlockedAuthors(prevBlocked);
          cur.showToast('ブロック解除を保存できませんでした');
        }
      });
    }
  }, []);

  const handleSubmitTakedownReport = useCallback(
    async (payload: {
      category: string;
      target: string;
      detail: string;
      contactEmail?: string;
    }) => {
      const p = latestRef.current;
      const id = await submitRemoteTakedownReport({
        userId: p.sessionUserId,
        uni: p.uni,
        category: payload.category,
        target: payload.target,
        detail: payload.detail,
        contactEmail: payload.contactEmail,
      });
      return id;
    },
    []
  );

  const handleSelectBoardFromDrawer = useCallback((name: string) => {
    latestRef.current.setBoardDirectory((prev) => {
      const idx = prev.findIndex((b) => b.name === name);
      if (idx <= 0) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.unshift(moved);
      return copy;
    });
  }, []);

  const handleToggleBoardFav = useCallback((id: string) => {
    const p = latestRef.current;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('komanavi_board_fav_touched_v1', '1');
      } catch {}
    }
    const target = p.boardDirectory.find((b) => b.id === id);
    const nextFav = target ? !target.fav : true;
    p.setBoardDirectory((prev) => {
      if (prev.some((b) => b.id === id)) {
        return prev.map((b) => (b.id === id ? { ...b, fav: nextFav } : b));
      }
      const fallbackName = id.startsWith('official_')
        ? id.slice('official_'.length)
        : id.startsWith('board_')
          ? id.slice('board_'.length)
          : '';
      if (!fallbackName) return prev;
      return [
        ...prev,
        {
          id,
          name: fallbackName,
          minor: !(OFFICIAL_BOARDS as readonly string[]).includes(fallbackName),
          fav: nextFav,
        },
      ];
    });
    if (p.sessionUserId && UUID_RE.test(id)) {
      void setRemoteBoardFavorite(p.sessionUserId, id, nextFav);
    }
  }, []);

  const handleCreateMiniBoard = useCallback((name: string, meta?: MiniBoardMetaRecord) => {
    const p = latestRef.current;
    const tempId = meta?.boardId || `bm_${Date.now()}`;
    p.setBoardDirectory((prev) => [
      {
        id: tempId,
        name,
        minor: true,
        fav: true,
        ...(meta
          ? {
              slug: meta.slug,
              description: meta.description,
              category: meta.category,
              visibility: meta.visibility,
              memberOnly: meta.memberOnly,
              privateMemberView: meta.privateMemberView,
              managerId: meta.managerId,
              managerName: meta.managerName,
              createdAt: meta.createdAt,
            }
          : {}),
      },
      ...prev.filter((b) => b.name !== name),
    ]);
    p.setExp((v) => v + 15);
    if (p.sessionUserId) {
      void createRemoteMinorBoard(p.uni, p.sessionUserId, name, meta?.slug).then((created) => {
        if (!created) return;
        latestRef.current.setBoardDirectory((prev) => prev.map((b) => (b.id === tempId ? { ...b, ...created } : b)));
      });
    }
  }, []);

  const handleSubmitMiniBoardRequest = useCallback((appRecord: MiniBoardApplicationRecord) => {
    const p = latestRef.current;
    void submitSupportTicket({
      userId: p.sessionUserId,
      uni: p.uni,
      email: p.email || null,
      category: 'feature',
      subject: `[ミニ板開設] ${appRecord.name} (/mini/${appRecord.slug})`,
      detail: encodeMiniBoardTicketDetail(appRecord),
    });
  }, []);

  const handleRenameMiniBoard = useCallback((oldName: string, newName: string) => {
    const p = latestRef.current;
    p.setBoardDirectory((prev) =>
      prev.map((b) => (b.name === oldName ? { ...b, name: newName } : b))
    );
    p.setPosts((prev) =>
      prev.map((post) => (post.board === oldName ? { ...post, board: newName } : post))
    );
  }, []);

  const handleTogglePostLike = useCallback((id: string) => {
    const p = latestRef.current;
    const existing = p.posts.find((post) => post.id === id);
    const nextLiked = existing ? !existing.liked : true;
    p.setPosts((prev) =>
      prev.map((post) => {
        if (post.id !== id) return post;
        if (nextLiked) p.setExp((v) => v + 2);
        return { ...post, liked: nextLiked, likes: Math.max(0, post.likes + (nextLiked ? 1 : -1)) };
      })
    );
    if (p.sessionUserId && UUID_RE.test(id)) {
      void setRemotePostLike(id, p.sessionUserId, nextLiked);
    }
  }, []);

  const handleCycleFleaStatus = useCallback((postId: string) => {
    const p = latestRef.current;
    const target = p.posts.find((post) => post.id === postId);
    if (!target || !target.isMine) return;
    const prevStatus = target.fleaStatus ?? '募集中';
    const nextFlea = cycleFleaPostStatus(prevStatus);
    p.setPosts((prev) =>
      prev.map((post) => (post.id === postId ? { ...post, fleaStatus: nextFlea } : post))
    );
    if (p.sessionUserId && UUID_RE.test(postId)) {
      void updatePostFleaStatusRemote(postId, nextFlea).then((ok) => {
        if (ok) return;
        const cur = latestRef.current;
        cur.setPosts((prev) =>
          prev.map((post) => (post.id === postId ? { ...post, fleaStatus: prevStatus } : post))
        );
        cur.showToast('ステータスを更新できませんでした');
      });
    }
  }, []);

  const handleReportPost = useCallback((id: string) => {
    const p = latestRef.current;
    const previousPost = p.posts.find((post) => post.id === id);
    if (previousPost?.isMine) return;
    if (!p.sessionUserId) {
      p.showToast('ログイン状態を確認できません。再ログインしてから通報してください。');
      return;
    }
    p.setPosts((prev) =>
      prev.map((post) => {
        if (post.id !== id || post.reportedByMe || post.isMine) return post;
        const nextRep = post.reports + 1;
        const blinded = nextRep >= 3;
        return { ...post, reportedByMe: true, reports: nextRep, blinded };
      })
    );
    if (UUID_RE.test(id)) {
      void submitRemotePostReport(id, p.sessionUserId)
        .then((res) => {
          if (!res) throw new Error('通報を保存できませんでした。再試行してください。');
          latestRef.current.setPosts((prev) =>
            prev.map((post) =>
              post.id === id ? { ...post, reports: res.reportCount, blinded: res.blinded } : post
            )
          );
        })
        .catch((error) => {
          const cur = latestRef.current;
          cur.setPosts((prev) =>
            prev.map((post) =>
              post.id === id
                ? {
                    ...post,
                    reportedByMe: previousPost?.reportedByMe ?? false,
                    reports: previousPost?.reports ?? Math.max(0, post.reports - 1),
                    blinded: previousPost?.blinded ?? false,
                  }
                : post
            )
          );
          cur.showToast(
            error instanceof Error ? error.message : '通報を保存できませんでした。もう一度試してください'
          );
        });
    }
  }, []);

  const handleOpenPostView = useCallback((postId: string) => {
    latestRef.current.setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? { ...p, views: (p.views ?? p.likes * 10 + p.comments.length * 14) + 1 }
          : p
      )
    );
  }, []);

  const handleVoteComment = useCallback((postId: string, commentId: string, dir: 'up' | 'down') => {
    latestRef.current.setPosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId) return p;
        return {
          ...p,
          comments: p.comments.map((c) => {
            if (c.id !== commentId) return c;
            const prevVote = c.myVote ?? null;
            let up = c.upvotes ?? 0;
            let down = c.downvotes ?? 0;
            if (prevVote === 'up') up = Math.max(0, up - 1);
            if (prevVote === 'down') down = Math.max(0, down - 1);
            const nextVote = prevVote === dir ? null : dir;
            if (nextVote === 'up') up += 1;
            if (nextVote === 'down') down += 1;
            return { ...c, upvotes: up, downvotes: down, myVote: nextVote };
          }),
        };
      })
    );
  }, []);

  const handleAddComment = useCallback((postId: string, text: string, replyToLabel?: string) => {
    const p = latestRef.current;
    if (!p.sessionUserId && p.isGuest) {
      p.requireAuthGate(
        '掲示板へのコメントには在学生認証（.ac.jp）が必要です。',
        '在学生認証が必要です'
      );
      return;
    }
    const tempId = `c_${Date.now()}`;
    const formattedBody = replyToLabel ? `@${replyToLabel} ${text}` : text;
    const myRankLabel = formatCommunityRankLabel(p.exp, p.uni, p.peerDriftPts);
    const targetPost = p.posts.find((x) => x.id === postId);
    const nowIso = new Date().toISOString();
    // Compute OP/anonymous index synchronously from current posts snapshot
    // before calling setPosts (avoids React 19 batched updater mutation race).
    const computedIsOp = Boolean(targetPost?.isMine);
    const prevMyAnonIndex = targetPost?.myAnonIndex;
    const maxAnon = (targetPost?.comments ?? []).reduce(
      (mx, c) => Math.max(mx, c.anonNum ?? 0),
      0
    );
    const computedAnonNum = computedIsOp ? undefined : (prevMyAnonIndex ?? maxAnon + 1);
    const computedLabel = computedIsOp ? '匿名 · 主' : `匿名${computedAnonNum}`;
    const remoteAnonLabel = computedIsOp ? '主' : computedLabel;
    const captureUserId = p.sessionUserId;
    if (targetPost && !targetPost.isMine) {
      p.setNotifications((prev) => [
        {
          id: `notif_comment_${Date.now()}`,
          kind: 'reply',
          title: `「${targetPost.board}」の投稿にコメントしました`,
          body: text.slice(0, 60),
          time: 'たった今',
          createdAtIso: nowIso,
          read: true,
          targetTab: 0,
          targetPostId: postId,
        },
        ...prev.slice(0, 29),
      ]);
    }
    p.setPosts((prev) =>
      prev.map((post) => {
        if (post.id !== postId) return post;
        if (computedIsOp) {
          return {
            ...post,
            comments: [
              ...post.comments,
              {
                id: tempId,
                author: '匿名 · 主',
                authorRankBadge: myRankLabel,
                isOp: true,
                isMine: true,
                ...(replyToLabel ? { replyToLabel } : {}),
                text,
                time: 'たった今',
                createdAtIso: nowIso,
              },
            ],
          };
        }
        return {
          ...post,
          myAnonIndex: computedAnonNum,
          comments: [
            ...post.comments,
            {
              id: tempId,
              author: computedLabel,
              authorRankBadge: myRankLabel,
              anonNum: computedAnonNum,
              isMine: true,
              ...(replyToLabel ? { replyToLabel } : {}),
              text,
              time: 'たった今',
              createdAtIso: nowIso,
            },
          ],
        };
      })
    );
    p.setExp((v) => v + 5);
    if (captureUserId && UUID_RE.test(postId)) {
      const rollbackOptimisticComment = () => {
        const cur = latestRef.current;
        cur.setPosts((prev) =>
          prev.map((post) =>
            post.id === postId
              ? {
                  ...post,
                  myAnonIndex: prevMyAnonIndex,
                  comments: post.comments.filter((c) => c.id !== tempId),
                }
              : post
          )
        );
        cur.setExp((v) => Math.max(0, v - 5));
        if (cur.sessionUserIdRef.current === captureUserId) {
          cur.showToast('コメントを送信できませんでした。もう一度試してください');
        }
      };
      void addRemotePostComment({
        postId,
        userId: captureUserId,
        isAnonymous: true,
        anonLabel: remoteAnonLabel,
        body: formattedBody,
      })
        .then((created) => {
          const cur = latestRef.current;
          if (!created || cur.sessionUserIdRef.current !== captureUserId) {
            rollbackOptimisticComment();
            return;
          }
          cur.setPosts((prev) =>
            prev.map((post) =>
              post.id === postId
                ? {
                    ...post,
                    comments: post.comments.map((c) =>
                      c.id === tempId ? { ...c, id: created.id } : c
                    ),
                  }
                : post
            )
          );
        })
        .catch(() => {
          rollbackOptimisticComment();
        });
    } else if (
      shouldPreserveQaDemoData(p.allowQaLocalDemo, p.isGuest, p.sessionUserId) &&
      !UUID_RE.test(postId) &&
      !p.tutorialLiveRef.current &&
      targetPost &&
      !targetPost.isMine
    ) {
      window.setTimeout(() => {
        const sim = generateQaBoardComment(
          targetPost.title,
          text,
          false,
          targetPost.comments
        );
        const cur = latestRef.current;
        cur.setPosts((prev) =>
          prev.map((post) =>
            post.id === postId
              ? {
                  ...post,
                  comments: [
                    ...post.comments,
                    {
                      id: `c_qa_${Date.now()}`,
                      author: sim.isOp ? '主' : (sim.replyAuthor || `匿名${post.comments.length + 1}`),
                      authorRankBadge: sim.isOp ? targetPost.authorRankBadge : (sim.replyBadge || 'Lv.8 3回生'),
                      isOp: sim.isOp,
                      text: sim.text,
                      time: 'たった今',
                      createdAtIso: new Date().toISOString(),
                      upvotes: 1,
                      downvotes: 0,
                    },
                  ],
                }
              : post
          )
        );
        cur.setNotifications((prev) => [
          {
            id: `notif_qa_c_${Date.now()}`,
            kind: 'reply',
            title: `「${targetPost.title.slice(0, 18)}…」に${sim.isOp ? '主' : (sim.replyAuthor || '学内メンバー')}から返信`,
            body: sim.text.slice(0, 60),
            time: 'たった今',
            createdAtIso: new Date().toISOString(),
            read: false,
            targetTab: 0,
            targetPostId: postId,
          },
          ...prev.slice(0, 29),
        ]);
      }, computeBoardReplyDelayMs());
    }
  }, []);

  const handleCreatePost = useCallback(
    async (
      board: string,
      anon: boolean,
      title: string,
      body: string,
      fleaSpot?: string,
      media?: {
        images?: BoardPostImage[];
        embedUrl?: string | null;
        courseTag?: string;
        fleaPrice?: number | null;
      },
      fleaSpotCoords?: { lat: number; lng: number } | null
    ): Promise<boolean> => {
      const p = latestRef.current;
      if (p.userStrikes >= 3) {
        p.showToast('規約違反の警告が3回に達したため、一時的に投稿できません');
        return false;
      }
      const rankLabel = formatCommunityRankLabel(p.exp, p.uni, p.peerDriftPts);
      const tempId = `p_${Date.now()}`;
      const postCreatedIso = new Date().toISOString();
      const cleanImages = media?.images && media.images.length > 0 ? media.images : undefined;
      const cleanEmbedUrl = media?.embedUrl ?? null;
      const cleanCourseTag = media?.courseTag?.trim() || undefined;
      const isFleaBoard = board === 'フリマ・譲ります';
      const resolvedFleaSpot = isFleaBoard ? (fleaSpot?.trim() || '正門前') : undefined;
      const resolvedFleaCoords = isFleaBoard ? (fleaSpotCoords ?? null) : null;
      const resolvedFleaPrice =
        isFleaBoard && typeof media?.fleaPrice === 'number' && Number.isFinite(media.fleaPrice) && media.fleaPrice >= 0
          ? Math.floor(media.fleaPrice)
          : null;
      const effectiveAnon = !p.sessionUserId && p.isGuest ? true : anon;
      if (!p.sessionUserId && p.isGuest) {
        p.requireAuthGate(
          isFleaBoard
            ? 'フリマ・譲りますの利用には在学生認証（.ac.jp）が必要です。'
            : '掲示板への投稿には在学生認証（.ac.jp）が必要です。',
          '在学生認証が必要です'
        );
        return false;
      }
      const targetBoard = p.boardDirectory.find((b) => b.name === board);
      if (p.sessionUserId && isSupabaseConfigured && !p.allowQaLocalDemo && (!targetBoard || !UUID_RE.test(targetBoard.id))) {
        return false;
      }
      const shouldPersistRemote = Boolean(p.sessionUserId && targetBoard && UUID_RE.test(targetBoard.id));
      const captureUserId = p.sessionUserId;
      p.setPosts((prev) => [
        {
          id: tempId,
          board,
          author: effectiveAnon ? '匿名' : `${p.nickname || (p.isGuest ? 'ゲストユーザー' : 'ゲスト')}`,
          authorRankBadge: rankLabel,
          isObOg: p.accountRoleMode === 'obog',
          anon: effectiveAnon,
          isMine: true,
          time: 'たった今',
          createdAtIso: postCreatedIso,
          createdMinutesAgo: 0,
          title,
          body,
          ...(cleanCourseTag ? { courseTag: cleanCourseTag } : {}),
          ...(cleanImages ? { images: cleanImages } : {}),
          ...(cleanEmbedUrl ? { embedUrl: cleanEmbedUrl } : {}),
          likes: 0,
          liked: false,
          reports: 0,
          reportedByMe: false,
          blinded: false,
          hidden: false,
          ...(isFleaBoard
            ? {
                fleaStatus: '募集中' as const,
                fleaSpot: resolvedFleaSpot ?? '正門前',
                ...(resolvedFleaCoords ? { fleaSpotCoords: resolvedFleaCoords } : {}),
                ...(resolvedFleaPrice !== null ? { fleaPrice: resolvedFleaPrice } : {}),
              }
            : {}),
          comments: [],
        },
        ...prev.filter((post) => post.id !== tempId),
      ]);
      let resolvedQaPostId = tempId;
      p.setExp((v) => v + 20);
      if (shouldPersistRemote && captureUserId && targetBoard) {
        let created: { id: string } | null = null;
        try {
          created = await createRemotePost({
            uni: p.uni,
            userId: captureUserId,
            boardId: targetBoard.id,
            isAnonymous: anon,
            title,
            body,
            ...(cleanCourseTag ? { courseTag: cleanCourseTag } : {}),
            images: cleanImages,
            embedUrl: cleanEmbedUrl,
            ...(isFleaBoard
              ? {
                  fleaStatus: '募集中' as const,
                  fleaSpot: resolvedFleaSpot ?? '正門前',
                  fleaSpotCoords: resolvedFleaCoords,
                  fleaPrice: resolvedFleaPrice,
                }
              : {}),
          });
        } catch {
          created = null;
        }
        const cur = latestRef.current;
        if (!created || cur.sessionUserIdRef.current !== captureUserId) {
          cur.setPosts((prev) => prev.filter((post) => post.id !== tempId));
          cur.setExp((v) => Math.max(0, v - 20));
          if (cur.sessionUserIdRef.current === captureUserId) {
            cur.showToast('投稿を保存できませんでした。もう一度試してください');
          }
          return false;
        }
        const createdId = created.id;
        resolvedQaPostId = createdId;
        cur.setPosts((prev) => {
          const hasDup = prev.some((post) => post.id === createdId);
          if (hasDup) return prev.filter((post) => post.id !== tempId);
          return prev.map((post) => (post.id === tempId ? { ...post, id: createdId } : post));
        });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('komanavi-post-id-resolved', {
              detail: { tempId, realId: createdId },
            })
          );
        }
      }

      const postCheck = latestRef.current;
      if (shouldPreserveQaDemoData(postCheck.allowQaLocalDemo, postCheck.isGuest, postCheck.sessionUserId) && !postCheck.tutorialLiveRef.current) {
        window.setTimeout(() => {
          latestRef.current.setPosts((prev) =>
            prev.map((post) => (post.id === resolvedQaPostId || post.id === tempId ? { ...post, likes: post.likes + 1 } : post))
          );
        }, 1800 + Math.round(Math.random() * 900));
        const delay1 = computeBoardReplyDelayMs();
        window.setTimeout(() => {
          const sim = generateQaBoardComment(title, body, true, []);
          const c1 = {
            id: `c_qa_${Date.now()}`,
            author: '匿名1',
            authorRankBadge: sim.replyBadge || 'Lv.9 4回生',
            anonNum: 1,
            text: sim.text,
            time: 'たった今',
            createdAtIso: new Date().toISOString(),
            upvotes: 1,
            downvotes: 0,
          };
          const cur = latestRef.current;
          cur.setPosts((prev) =>
            prev.map((post) =>
              post.id === resolvedQaPostId || post.id === tempId
                ? {
                    ...post,
                    likes: post.likes + 1,
                    comments: [...post.comments, c1],
                  }
                : post
            )
          );
          cur.setNotifications((prev) => [
            {
              id: `notif_qa_post_${Date.now()}`,
              kind: 'reply',
              title: `投稿「${title.slice(0, 18)}」にコメントがつきました`,
              body: sim.text.slice(0, 60),
              time: 'たった今',
              createdAtIso: new Date().toISOString(),
              read: false,
              targetTab: 0,
              targetPostId: resolvedQaPostId,
            },
            ...prev.slice(0, 29),
          ]);
          // Second peer joins the thread naturally a few seconds later
          window.setTimeout(() => {
            const sim2 = generateQaBoardComment(title, sim.text, true, [c1]);
            latestRef.current.setPosts((prev) =>
              prev.map((post) =>
                post.id === resolvedQaPostId || post.id === tempId
                  ? {
                      ...post,
                      likes: post.likes + 1,
                      comments: [
                        ...post.comments,
                        {
                          id: `c_qa2_${Date.now()}`,
                          author: '匿名2',
                          authorRankBadge: sim2.replyBadge || 'Lv.8 3回生',
                          anonNum: 2,
                          text: sim2.text,
                          time: 'たった今',
                          createdAtIso: new Date().toISOString(),
                          upvotes: 1,
                          downvotes: 0,
                        },
                      ],
                    }
                  : post
              )
            );
          }, computeBoardReplyDelayMs() + 1200);
        }, delay1);
      }
      return true;
    },
    []
  );

  const handleHidePost = useCallback((id: string) => {
    const p = latestRef.current;
    const nextHidden = p.hiddenPostIdsRef.current.includes(id)
      ? p.hiddenPostIdsRef.current
      : [...p.hiddenPostIdsRef.current, id];
    p.hiddenPostIdsRef.current = nextHidden;
    p.setHiddenPostIds(nextHidden);
    saveHiddenPostIds(p.hiddenPostsScope, nextHidden);
    p.setPosts((prev) => prev.map((post) => (post.id === id ? { ...post, hidden: true } : post)));
  }, []);

  const handleDeletePost = useCallback((postId: string) => {
    const p = latestRef.current;
    const targetPost = p.posts.find((post) => post.id === postId);
    const orphanAssetIds = (targetPost?.images ?? [])
      .map((img) => img.assetId)
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
    p.setPosts((prev) => prev.filter((post) => post.id !== postId));
    if (p.sessionUserId && UUID_RE.test(postId)) {
      const captureOfflineScope = p.offlineQueueScope;
      void deleteRemotePost(postId, p.sessionUserId).then((ok) => {
        if (ok) {
          for (const assetId of orphanAssetIds) {
            void markUploadedMediaAssetDeleted(assetId);
          }
          return;
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          enqueueOfflineMutation(captureOfflineScope, 'delete_post', {
            postId,
            assetIds: orphanAssetIds,
          });
          return;
        }
        const cur = latestRef.current;
        if (targetPost) {
          cur.setPosts((prev) => (prev.some((post) => post.id === postId) ? prev : [targetPost, ...prev]));
        }
        cur.showToast('投稿を削除できませんでした');
      });
    } else if (!p.sessionUserId && p.isGuest && UUID_RE.test(postId)) {
      void deleteGuestBoardPost(postId).then((ok) => {
        if (!ok) {
          const cur = latestRef.current;
          if (targetPost) {
            cur.setPosts((prev) => (prev.some((post) => post.id === postId) ? prev : [targetPost, ...prev]));
          }
          cur.showToast('投稿を削除できませんでした');
        }
      });
    } else {
      for (const assetId of orphanAssetIds) {
        void markUploadedMediaAssetDeleted(assetId);
      }
    }
  }, []);

  const handleDeleteComment = useCallback((postId: string, commentId: string) => {
    const p = latestRef.current;
    const targetPost = p.posts.find((post) => post.id === postId);
    const targetComment = targetPost?.comments.find((c) => c.id === commentId);
    p.setPosts((prev) =>
      prev.map((post) =>
        post.id === postId
          ? { ...post, comments: post.comments.filter((c) => c.id !== commentId) }
          : post
      )
    );
    if (p.sessionUserId && UUID_RE.test(commentId)) {
      const captureOfflineScope = p.offlineQueueScope;
      void deleteRemotePostComment(commentId, p.sessionUserId).then((ok) => {
        if (ok) {
          return;
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          enqueueOfflineMutation(captureOfflineScope, 'delete_comment', { commentId });
          return;
        }
        const cur = latestRef.current;
        if (targetComment) {
          cur.setPosts((prev) =>
            prev.map((post) =>
              post.id === postId && !post.comments.some((c) => c.id === commentId)
                ? { ...post, comments: [...post.comments, targetComment] }
                : post
            )
          );
        }
        cur.showToast('コメントを削除できませんでした');
      });
    } else if (!p.sessionUserId && p.isGuest && UUID_RE.test(commentId)) {
      void deleteGuestBoardComment(postId, commentId).then((ok) => {
        if (!ok && targetComment) {
          const cur = latestRef.current;
          cur.setPosts((prev) =>
            prev.map((post) =>
              post.id === postId && !post.comments.some((c) => c.id === commentId)
                ? { ...post, comments: [...post.comments, targetComment] }
                : post
            )
          );
          cur.showToast('コメントを削除できませんでした');
        }
      });
    }
  }, []);

  const handleRestoreHiddenPosts = useCallback(() => {
    const p = latestRef.current;
    p.hiddenPostIdsRef.current = [];
    p.setHiddenPostIds([]);
    saveHiddenPostIds(p.hiddenPostsScope, []);
    p.setPosts((prev) => prev.map((post) => ({ ...post, hidden: false })));
  }, []);

  return {
    handleBlockAuthor,
    handleUnblockAuthor,
    handleBlockDmUser,
    handleBlockKomaProfile,
    handleUnblockKomaProfile,
    handleKomaSafetyReport,
    handleClearBlockedAuthors,
    handleSubmitTakedownReport,
    handleSelectBoardFromDrawer,
    handleToggleBoardFav,
    handleCreateMiniBoard,
    handleSubmitMiniBoardRequest,
    handleRenameMiniBoard,
    handleTogglePostLike,
    handleCycleFleaStatus,
    handleReportPost,
    handleOpenPostView,
    handleVoteComment,
    handleAddComment,
    handleCreatePost,
    handleHidePost,
    handleDeletePost,
    handleDeleteComment,
    handleRestoreHiddenPosts,
  };
}
