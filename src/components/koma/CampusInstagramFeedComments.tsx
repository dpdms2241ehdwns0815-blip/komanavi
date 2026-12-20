'use client';

import { useCallback } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { UserAvatar } from '@/components/UserAvatar';
import { campusFeedError } from '@/lib/campusFeedService';
import {
  checkCampusFeedSafety,
  saveCampusFeedPosts,
  type CampusFeedComment,
  type CampusFeedPost,
} from '@/lib/campusFeed';
import { computeBoardReplyDelayMs, generateQaFeedComment } from '@/lib/qaLiveSimulation';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { hapticLight } from '@/lib/haptics';
import {
  resolveKomaMemberAvatar as resolveFeedAvatar,
  type KomaAvatarPeerHint,
} from '@/components/koma/komaShared';
import type { UniversityName } from '@/types/komanavi';

export interface CampusFeedReplyTarget {
  postId: string;
  commentId: string;
  parentId: string;
  authorName: string;
}

interface CampusInstagramFeedCommentHandlerOptions {
  commentDraft: string;
  setCommentDraft: Dispatch<SetStateAction<string>>;
  replyTargetComment: CampusFeedReplyTarget | null;
  setReplyTargetComment: Dispatch<SetStateAction<CampusFeedReplyTarget | null>>;
  isRemoteFeed: boolean;
  posts: CampusFeedPost[];
  setPosts: Dispatch<SetStateAction<CampusFeedPost[]>>;
  persistPosts: (posts: CampusFeedPost[]) => void;
  userId: string;
  myName: string;
  myFaculty: string;
  myYear: string;
  myDoodleIdx: number;
  myAvatarUrl: string | null;
  preserveQaDemoFeed: boolean;
  uni: UniversityName;
  onToast?: (msg: string) => void;
  saveReplyLink: (commentId: string, parentCommentId: string, replyToAuthorName: string) => void;
  addLiveComment: (
    postId: string,
    text: string,
    activeReply: CampusFeedReplyTarget | null
  ) => Promise<CampusFeedComment>;
}

export function useCampusInstagramFeedCommentHandler({
  commentDraft,
  setCommentDraft,
  replyTargetComment,
  setReplyTargetComment,
  isRemoteFeed,
  posts,
  setPosts,
  persistPosts,
  userId,
  myName,
  myFaculty,
  myYear,
  myDoodleIdx,
  myAvatarUrl,
  preserveQaDemoFeed,
  uni,
  onToast,
  saveReplyLink,
  addLiveComment,
}: CampusInstagramFeedCommentHandlerOptions) {
  return useCallback(async (postId: string) => {
    const text = commentDraft.trim();
    if (!text) return;
    const safety = checkCampusFeedSafety(text);
    if (!safety.ok) {
      onToast?.(safety.error);
      return;
    }
    void hapticLight();

    const activeReply =
      replyTargetComment && replyTargetComment.postId === postId ? replyTargetComment : null;

    if (isRemoteFeed && /^[0-9a-f-]{36}$/i.test(postId)) {
      setCommentDraft('');
      setReplyTargetComment(null);
      try {
        const comment = await addLiveComment(postId, text, activeReply);
        if (activeReply && !comment.parentCommentId) {
          saveReplyLink(comment.id, activeReply.parentId, activeReply.authorName);
        }
        const enrichedComment =
          activeReply && !comment.parentCommentId
            ? {
                ...comment,
                parentCommentId: activeReply.parentId,
                replyToAuthorName: activeReply.authorName,
              }
            : comment;
        setPosts((prev) =>
          prev.map((p) =>
            p.id === postId
              ? {
                  ...p,
                  comments: p.comments.some((c) => c.id === enrichedComment.id)
                    ? p.comments
                    : [...p.comments, enrichedComment],
                }
              : p
          )
        );
      } catch (error) {
        setCommentDraft(text);
        if (activeReply) setReplyTargetComment(activeReply);
        onToast?.(campusFeedError(error));
      }
      return;
    }

    const targetPost = posts.find((p) => p.id === postId);
    const localCommentIso = new Date().toISOString();
    const next = posts.map((p) =>
      p.id === postId
        ? {
            ...p,
            comments: [
              ...p.comments,
              {
                id: `fc_${Date.now()}`,
                authorId: userId,
                authorName: myName.trim() || 'あなた',
                authorMeta: `${myFaculty ? myFaculty.slice(0, 4) : '在学生'}${myYear ? myYear.slice(0, 2) : ''}`,
                authorDoodleIdx: myDoodleIdx,
                ...(myAvatarUrl ? { authorAvatarUrl: myAvatarUrl } : {}),
                text,
                time: 'たった今',
                createdAtIso: localCommentIso,
                ...(activeReply
                  ? {
                      parentCommentId: activeReply.parentId,
                      replyToAuthorName: activeReply.authorName,
                    }
                  : {}),
              },
            ],
          }
        : p
    );
    persistPosts(next);
    setCommentDraft('');
    setReplyTargetComment(null);

    if (preserveQaDemoFeed && targetPost && targetPost.authorId !== userId && !/^[0-9a-f-]{36}$/i.test(postId)) {
      window.setTimeout(() => {
        const sim = generateQaFeedComment(
          targetPost.caption,
          false,
          targetPost.authorName,
          targetPost.comments
        );
        setPosts((prev) => {
          const updated = prev.map((p) =>
            p.id === postId
              ? {
                  ...p,
                  comments: [
                    ...p.comments,
                    {
                      id: `fc_qa_${Date.now()}`,
                      authorName: sim.authorName,
                      authorMeta: sim.authorMeta,
                      text: sim.text,
                      time: 'たった今',
                      createdAtIso: new Date().toISOString(),
                    },
                  ],
                }
              : p
          );
          saveCampusFeedPosts(uni, updated);
          return updated;
        });
      }, computeBoardReplyDelayMs());
    }
  }, [
    commentDraft,
    onToast,
    replyTargetComment,
    isRemoteFeed,
    setCommentDraft,
    setReplyTargetComment,
    saveReplyLink,
    addLiveComment,
    setPosts,
    posts,
    userId,
    myName,
    myFaculty,
    myYear,
    myDoodleIdx,
    myAvatarUrl,
    persistPosts,
    preserveQaDemoFeed,
    uni,
  ]);
}

export function FeedCommentsThread({
  post,
  myName,
  myDoodleIdx,
  myAvatarUrl,
  peerHints,
  nowMs,
  onReply,
  onOpenAuthorProfile,
}: {
  post: CampusFeedPost;
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl: string | null;
  peerHints?: readonly KomaAvatarPeerHint[];
  nowMs?: number;
  onReply: (commentId: string, parentId: string, authorName: string) => void;
  onOpenAuthorProfile?: (comment: CampusFeedPost['comments'][number]) => void;
}) {
  if (post.comments.length === 0) {
    return (
      <div className="py-12 text-center">
        <div className="text-[13px] font-semibold text-[var(--kn-text-secondary)]">まだコメントがありません</div>
      </div>
    );
  }

  const ids = new Set(post.comments.map((c) => c.id));
  const roots = post.comments.filter((c) => !c.parentCommentId || !ids.has(c.parentCommentId));
  const repliesByParent = new Map<string, CampusFeedPost['comments']>();
  for (const c of post.comments) {
    if (c.parentCommentId && ids.has(c.parentCommentId)) {
      const list = repliesByParent.get(c.parentCommentId) ?? [];
      list.push(c);
      repliesByParent.set(c.parentCommentId, list);
    }
  }

  const renderItem = (c: CampusFeedPost['comments'][number], rootId: string, isReply: boolean) => {
    const commentAv = resolveFeedAvatar(
      c.authorName,
      myName,
      myDoodleIdx,
      myAvatarUrl,
      peerHints,
      { id: c.authorId, doodleIdx: c.authorDoodleIdx, avatarUrl: c.authorAvatarUrl }
    );
    const canOpenProfile = Boolean(onOpenAuthorProfile && (c.authorId || c.authorName));
    return (
      <div key={c.id} className="flex items-start gap-2.5">
        {canOpenProfile ? (
          <button
            type="button"
            onClick={() => onOpenAuthorProfile?.(c)}
            aria-label={`${c.authorName}のプロフィールを開く`}
            className="shrink-0 mt-0.5 rounded-full smooth-tap"
          >
            <UserAvatar
              doodleIdx={commentAv.doodleIdx}
              customPhotoUrl={commentAv.photoUrl}
              sizeClass={isReply ? 'w-6 h-6 shrink-0' : 'w-7 h-7 shrink-0'}
            />
          </button>
        ) : (
          <UserAvatar
            doodleIdx={commentAv.doodleIdx}
            customPhotoUrl={commentAv.photoUrl}
            sizeClass={isReply ? 'w-6 h-6 shrink-0 mt-0.5' : 'w-7 h-7 shrink-0 mt-0.5'}
          />
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            {canOpenProfile ? (
              <button
                type="button"
                onClick={() => onOpenAuthorProfile?.(c)}
                className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate hover:underline text-left"
              >
                {c.authorName}
              </button>
            ) : (
              <span className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate">{c.authorName}</span>
            )}
            <span className="text-[11px] text-[var(--kn-text-secondary)] shrink-0">{c.authorMeta}</span>
            <span className="text-[11px] text-[var(--kn-text-muted)] ml-auto shrink-0">
              {formatNoticeRelativeDate(c.createdAtIso || c.time, { now: nowMs })}
            </span>
          </div>
          <p className="text-[13px] text-ink-primary leading-relaxed break-words mt-0.5">
            {c.replyToAuthorName && (
              <span className="font-semibold text-brand mr-1">@{c.replyToAuthorName}</span>
            )}
            {c.text}
          </p>
          <button
            type="button"
            onClick={() => onReply(c.id, rootId, c.authorName)}
            className="mt-1 text-[11px] font-semibold text-[var(--kn-text-muted)] hover:text-ink-primary transition-colors smooth-tap"
          >
            返信する
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {roots.map((root) => {
        const children = repliesByParent.get(root.id) ?? [];
        return (
          <div key={root.id} className="space-y-3">
            {renderItem(root, root.id, false)}
            {children.length > 0 && (
              <div className="ml-6 pl-3 border-l-[1.5px] border-black/[0.08] space-y-3">
                {children.map((rep) => renderItem(rep, root.id, true))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
