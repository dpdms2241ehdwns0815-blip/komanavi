'use client';

import type React from 'react';
import { useCallback, useRef } from 'react';
import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import { isOfficialProtectedPost } from '@/lib/campusGuidePosts';
import { getUniversityId, submitRemotePostReport, submitRemoteTakedownReport } from '@/lib/komanaviService';
import {
  blockAuthorRemote,
  blockPostAuthorRemote,
  clearBlockedAuthorsRemote,
  fetchBlockedAuthorsRemote,
  saveHiddenPostIds,
  unblockUserRemote,
} from '@/lib/liveSocialService';
import type { PostItem, UniversityName } from '@/types/komanavi';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type StateSetter<T> = (value: T | ((prev: T) => T)) => void;

export interface UseSafetyActionsParams {
  sessionUserId: string | null;
  isGuest: boolean;
  uni: UniversityName;
  hiddenPostsScope: string;
  posts: PostItem[];
  blockedAuthors: string[];
  sessionUserIdRef: React.MutableRefObject<string | null>;
  hiddenPostIdsRef: React.MutableRefObject<string[]>;
  showToast: (message: string) => void;
  setPosts: StateSetter<PostItem[]>;
  setBlockedAuthors: StateSetter<string[]>;
  setBlockedAnonPostIds: StateSetter<string[]>;
  setHiddenPostIds: StateSetter<string[]>;
}

export function useSafetyActions(params: UseSafetyActionsParams) {
  const latestRef = useRef(params);
  latestRef.current = params;

  const handleBlockAuthor = useCallback(
    (
      authorLabel: string,
      meta?: { postId?: string; authorId?: string | null; isAnon?: boolean }
    ) => {
      const p = latestRef.current;
      const targetPost = meta?.postId ? p.posts.find((post) => post.id === meta.postId) : undefined;
      if (isOfficialProtectedPost(targetPost) || authorLabel === 'コマナビ' || authorLabel === 'KomaNavi運営') {
        p.showToast('公式ガイド投稿の投稿者はブロックできません。必要な場合は「非表示」をご利用ください。');
        return;
      }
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

  const handleReportPost = useCallback((id: string) => {
    const p = latestRef.current;
    const previousPost = p.posts.find((post) => post.id === id);
    if (previousPost?.isMine) return;
    if (isOfficialProtectedPost(previousPost)) {
      p.showToast('公式ガイド投稿は通報対象外です。不要な場合は「非表示」をご利用ください。');
      return;
    }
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
    handleReportPost,
    handleHidePost,
    handleRestoreHiddenPosts,
  };
}
