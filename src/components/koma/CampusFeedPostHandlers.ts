import type React from 'react';
import {
  checkCampusFeedSafety,
  saveCampusFeedPosts,
  type CampusFeedPost,
} from '@/lib/campusFeed';
import {
  campusFeedError,
  deleteLiveCampusFeedPost,
  loadPersonalFeedPrefs,
  reportLiveCampusFeedPost,
  savePersonalFeedPrefs,
  toggleLiveCampusFeedBookmark,
  toggleLiveCampusFeedLike,
  updateLiveCampusFeedPost,
} from '@/lib/campusFeedService';
import { hapticLight } from '@/lib/haptics';
import type { UniversityName } from '@/types/komanavi';

type Setter<T> = React.Dispatch<React.SetStateAction<T>>;

interface CampusFeedPostHandlersProps {
  posts: CampusFeedPost[];
  setPosts: Setter<CampusFeedPost[]>;
  isRemoteFeed: boolean;
  preserveQaDemoFeed: boolean;
  uni: UniversityName;
  userId: string;
  isUuid: boolean;
  onToast?: (msg: string) => void;
  editingPostId: string | null;
  setEditingPostId: Setter<string | null>;
  editSaving: boolean;
  setEditSaving: Setter<boolean>;
  editCaption: string;
  setEditCaption: Setter<string>;
  editSpotLabel: string;
  setEditSpotLabel: Setter<string>;
  setEditError: Setter<string | null>;
  setPostMenuId: Setter<string | null>;
  detailPostId: string | null;
  setDetailPostId: Setter<string | null>;
}

export function createCampusFeedPostHandlers({
  posts,
  setPosts,
  isRemoteFeed,
  preserveQaDemoFeed,
  uni,
  userId,
  isUuid,
  onToast,
  editingPostId,
  setEditingPostId,
  editSaving,
  setEditSaving,
  editCaption,
  setEditCaption,
  editSpotLabel,
  setEditSpotLabel,
  setEditError,
  setPostMenuId,
  detailPostId,
  setDetailPostId,
}: CampusFeedPostHandlersProps) {
  const persistPosts = (next: CampusFeedPost[]) => {
    setPosts(next);
    if (!isRemoteFeed || preserveQaDemoFeed) {
      saveCampusFeedPosts(
        uni,
        isRemoteFeed ? next.filter((p) => !/^[0-9a-f-]{36}$/i.test(p.id)) : next
      );
    }
  };

  const toggleLike = (postId: string) => {
    void hapticLight();
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    const prevLiked = Boolean(target.likedByMe);
    const prevCount = typeof target.likeCount === 'number' ? target.likeCount : 0;
    const nextLiked = !prevLiked;
    const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId ? { ...p, likedByMe: nextLiked, likeCount: nextCount } : p
      )
    );
    if (isRemoteFeed && /^[0-9a-f-]{36}$/i.test(postId)) {
      void toggleLiveCampusFeedLike(postId)
        .then((res) => {
          setPosts((prev) =>
            prev.map((p) =>
              p.id === postId
                ? { ...p, likedByMe: res.likedByMe, likeCount: res.likeCount }
                : p
            )
          );
        })
        .catch((err) => {
          setPosts((prev) =>
            prev.map((p) =>
              p.id === postId ? { ...p, likedByMe: prevLiked, likeCount: prevCount } : p
            )
          );
          onToast?.(campusFeedError(err));
        });
    }
  };

  const toggleBookmark = (postId: string, _silent = false) => {
    void hapticLight();
    const prevPost = posts.find((p) => p.id === postId);
    const prevSaved = Boolean(prevPost?.bookmarked);
    const nextSavedState = !prevSaved;
    const next = posts.map((p) => (p.id === postId ? { ...p, bookmarked: nextSavedState } : p));
    persistPosts(next);
    const syncPrefs = (saved: boolean) => {
      const prefs = loadPersonalFeedPrefs(userId);
      const bookmarkedIds = saved
        ? Array.from(new Set([...prefs.bookmarkedIds, postId]))
        : prefs.bookmarkedIds.filter((id) => id !== postId);
      savePersonalFeedPrefs(userId, { ...prefs, bookmarkedIds });
    };
    if (isRemoteFeed) {
      syncPrefs(nextSavedState);
      if (/^[0-9a-f-]{36}$/i.test(postId)) {
        void toggleLiveCampusFeedBookmark(postId)
          .then((confirmed) => {
            syncPrefs(confirmed);
            setPosts((prev) =>
              prev.map((p) => (p.id === postId ? { ...p, bookmarked: confirmed } : p))
            );
          })
          .catch((err) => {
            syncPrefs(prevSaved);
            setPosts((prev) =>
              prev.map((p) => (p.id === postId ? { ...p, bookmarked: prevSaved } : p))
            );
            onToast?.(campusFeedError(err));
          });
      }
    }
  };

  const openEditPostModal = (post: CampusFeedPost) => {
    setEditingPostId(post.id);
    setEditCaption(post.caption);
    setEditSpotLabel(post.spotLabel ?? '');
    setEditError(null);
  };

  const handleSaveEditPost = async () => {
    if (!editingPostId || editSaving) return;
    const trimmed = editCaption.trim();
    if (!trimmed || trimmed.length > 500) {
      setEditError('本文は1〜500文字で入力してください。');
      return;
    }
    const safety = checkCampusFeedSafety(trimmed);
    if (!safety.ok) {
      setEditError(safety.error);
      return;
    }
    const spot = editSpotLabel.trim().slice(0, 40) || undefined;
    if (isRemoteFeed && /^[0-9a-f-]{36}$/i.test(editingPostId)) {
      setEditSaving(true);
      setEditError(null);
      try {
        const updated = await updateLiveCampusFeedPost(editingPostId, {
          caption: trimmed,
          spotLabel: spot ?? '',
        });
        setPosts((prev) =>
          prev.map((p) =>
            p.id === editingPostId
              ? { ...p, caption: updated.caption, spotLabel: updated.spotLabel }
              : p
          )
        );
        setEditingPostId(null);
        onToast?.('投稿を更新しました');
      } catch (err) {
        setEditError(campusFeedError(err));
      } finally {
        setEditSaving(false);
      }
      return;
    }
    const updatedPosts = posts.map((p) =>
      p.id === editingPostId ? { ...p, caption: trimmed, spotLabel: spot } : p
    );
    persistPosts(updatedPosts);
    setEditingPostId(null);
    onToast?.('投稿を更新しました');
  };

  const handleHidePost = (postId: string) => {
    persistPosts(posts.map((p) => (p.id === postId ? { ...p, hiddenByMe: true } : p)));
    if (isRemoteFeed) {
      const prefs = loadPersonalFeedPrefs(userId);
      savePersonalFeedPrefs(userId, {
        ...prefs,
        hiddenIds: Array.from(new Set([...prefs.hiddenIds, postId])),
      });
    }
    setPostMenuId(null);
    if (detailPostId === postId) setDetailPostId(null);
  };

  const handleReportPost = (postId: string) => {
    persistPosts(
      posts.map((p) => {
        if (p.id !== postId) return p;
        const nextCount = (p.reportCount ?? 0) + 1;
        return { ...p, hiddenByMe: true, reportCount: nextCount };
      })
    );
    if (isRemoteFeed) {
      const prefs = loadPersonalFeedPrefs(userId);
      savePersonalFeedPrefs(userId, {
        ...prefs,
        hiddenIds: Array.from(new Set([...prefs.hiddenIds, postId])),
      });
      if (isUuid && /^[0-9a-f-]{36}$/i.test(postId)) {
        void reportLiveCampusFeedPost(postId)
          .then((res) => {
            persistPosts(
              posts.map((p) =>
                p.id === postId
                  ? { ...p, hiddenByMe: true, reportCount: res.reportCount }
                  : p
              )
            );
            onToast?.(
              res.isBlinded
                ? '通報が3件に達したため、この投稿を自動非表示にしました。'
                : '投稿を通報しました。運営が確認します。'
            );
          })
          .catch((error) => {
            onToast?.(campusFeedError(error));
          });
      }
    } else {
      onToast?.('投稿を通報しました。');
    }
    setPostMenuId(null);
    if (detailPostId === postId) setDetailPostId(null);
  };

  const handleDeletePost = async (postId: string) => {
    setPostMenuId(null);
    const targetPost = posts.find((p) => p.id === postId);
    if (!targetPost || targetPost.authorId !== userId) {
      onToast?.('自分の投稿のみ削除できます');
      return;
    }
    if (isRemoteFeed && /^[0-9a-f-]{36}$/i.test(postId)) {
      try {
        await deleteLiveCampusFeedPost(postId);
      } catch (error) {
        onToast?.(campusFeedError(error));
        return;
      }
    }
    persistPosts(posts.filter((p) => p.id !== postId));
    if (detailPostId === postId) setDetailPostId(null);
  };
  return {
    persistPosts,
    toggleLike,
    toggleBookmark,
    openEditPostModal,
    handleSaveEditPost,
    handleHidePost,
    handleReportPost,
    handleDeletePost,
  };
}
