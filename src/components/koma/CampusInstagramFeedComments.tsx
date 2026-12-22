'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import type { Dispatch, Ref, SetStateAction } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { CampusIcon } from '@/components/ui/CampusIcon';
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
import { showAppToast } from '@/lib/appToast';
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

const COMMENT_QUICK_EMOJIS = ['🔥', '👏', '❤️', '😂', '👍', '🙌', '✨'] as const;

export function CampusFeedCommentComposer({
  postId, inputRef, draft, reply, myDoodleIdx, myAvatarUrl, autoFocus = false, placeholderOverride, onChange, onCancelReply, onSend,
}: {
  postId: string;
  inputRef?: Ref<HTMLInputElement>;
  draft: string;
  reply: CampusFeedReplyTarget | null;
  myDoodleIdx: number;
  myAvatarUrl: string | null;
  autoFocus?: boolean;
  placeholderOverride?: string;
  onChange: (draft: string) => void;
  onCancelReply: () => void;
  onSend: (postId: string) => void;
}) {
  const internalInputRef = useRef<HTMLInputElement | null>(null);
  const assignInputRef = (node: HTMLInputElement | null) => {
    internalInputRef.current = node;
    if (typeof inputRef === 'function') {
      inputRef(node);
    } else if (inputRef && 'current' in inputRef) {
      (inputRef as { current: HTMLInputElement | null }).current = node;
    }
  };
  const replyTo = reply?.postId === postId ? reply : null;
  const placeholder = replyTo
    ? `${replyTo.authorName}さんへ返信...`
    : placeholderOverride || 'コメントで感想を残してみよう';
  return (
    <div className="koma-post-comment-composer">
      {replyTo && (
        <div className="koma-post-reply-target">
          <span className="min-w-0 truncate">↪ <strong className="text-[var(--kn-text-primary)]">{replyTo.authorName}</strong>さんへ返信中</span>
          <button type="button" onClick={onCancelReply} aria-label="返信をキャンセル" className="w-7 h-7 rounded-full flex items-center justify-center kn-press smooth-tap">
            <CampusIcon name="close" className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <div className="koma-post-emoji-bar" aria-label="リアクションスタンプ">
        {COMMENT_QUICK_EMOJIS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            aria-label={`${emoji}を入力`}
            onClick={() => {
              void hapticLight();
              onChange((draft + emoji).slice(0, 140));
              internalInputRef.current?.focus();
            }}
            className="koma-post-emoji-btn kn-press smooth-tap"
          >
            {emoji}
          </button>
        ))}
      </div>
      <div className="koma-post-comment-input-row">
        <div className="shrink-0">
          <UserAvatar doodleIdx={myDoodleIdx} customPhotoUrl={myAvatarUrl} sizeClass="w-8 h-8 shrink-0" />
        </div>
        <div className="koma-post-comment-input">
          <input
            ref={assignInputRef}
            autoFocus={autoFocus}
            aria-label={placeholder}
            placeholder={placeholder}
            type="text"
            maxLength={140}
            enterKeyHint="send"
            value={draft}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing || !draft.trim()) return;
              event.preventDefault();
              onSend(postId);
            }}
          />
          <button
            type="button"
            aria-label="コメントを送信"
            disabled={!draft.trim()}
            onClick={() => onSend(postId)}
            className="koma-post-send-btn kn-press smooth-tap"
          >
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none">
              <path d="M12 19V5m0 0-6 6m6-6 6 6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}

export function CampusFeedCommentHeading({ count }: { count: number }) {
  return (
    <div className="koma-post-section-header koma-post-comment-heading">
      <h2>コメント</h2>
      {count > 0 && <span>{count}件</span>}
    </div>
  );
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
  sortMode = 'latest',
  onReply,
  onOpenAuthorProfile,
}: {
  post: CampusFeedPost;
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl: string | null;
  peerHints?: readonly KomaAvatarPeerHint[];
  nowMs?: number;
  sortMode?: 'latest' | 'popular';
  onReply: (commentId: string, parentId: string, authorName: string) => void;
  onOpenAuthorProfile?: (comment: CampusFeedPost['comments'][number]) => void;
}) {
  const [expandedRoots, setExpandedRoots] = useState<Record<string, boolean>>({});
  const [likedCommentIds, setLikedCommentIds] = useState<Record<string, boolean>>({});
  const [copiedCommentId, setCopiedCommentId] = useState<string | null>(null);

  const { roots, repliesByParent } = useMemo(() => {
    const ids = new Set(post.comments.map((c) => c.id));
    const rootList = post.comments.filter((c) => !c.parentCommentId || !ids.has(c.parentCommentId));
    const replyMap = new Map<string, CampusFeedPost['comments']>();
    for (const c of post.comments) {
      if (c.parentCommentId && ids.has(c.parentCommentId)) {
        const list = replyMap.get(c.parentCommentId) ?? [];
        list.push(c);
        replyMap.set(c.parentCommentId, list);
      }
    }
    const sortedRoots =
      sortMode === 'popular'
        ? [...rootList].sort((a, b) => {
            const scoreA = (likedCommentIds[a.id] ? 2 : 0) + (replyMap.get(a.id)?.length ?? 0);
            const scoreB = (likedCommentIds[b.id] ? 2 : 0) + (replyMap.get(b.id)?.length ?? 0);
            if (scoreB !== scoreA) return scoreB - scoreA;
            return Date.parse(b.createdAtIso ?? '') - Date.parse(a.createdAtIso ?? '');
          })
        : [...rootList].sort((a, b) => {
            const tsA = Date.parse(a.createdAtIso ?? '');
            const tsB = Date.parse(b.createdAtIso ?? '');
            if (Number.isFinite(tsA) && Number.isFinite(tsB) && tsA !== tsB) return tsB - tsA;
            return 0;
          });
    return { roots: sortedRoots, repliesByParent: replyMap };
  }, [post.comments, sortMode, likedCommentIds]);

  if (post.comments.length === 0) {
    return (
      <div className="koma-post-comments-empty">
        <p className="text-[15px] font-bold text-[#4E5968]">まだコメントがありません</p>
        <p className="mt-1 text-[13px] text-[#8B95A1]">最初のコメントを残してみよう</p>
      </div>
    );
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
    const isCommentLiked = Boolean(likedCommentIds[c.id]);
    return (
      <div key={c.id} className="koma-post-comment-row">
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
              sizeClass={isReply ? 'w-7 h-7 shrink-0' : 'w-8 h-8 shrink-0'}
            />
          </button>
        ) : (
          <div className="shrink-0 mt-0.5 rounded-full">
            <UserAvatar
              doodleIdx={commentAv.doodleIdx}
              customPhotoUrl={commentAv.photoUrl}
              sizeClass={isReply ? 'w-7 h-7 shrink-0' : 'w-8 h-8 shrink-0'}
            />
          </div>
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline gap-1.5 min-w-0">
            {canOpenProfile ? (
              <button
                type="button"
                onClick={() => onOpenAuthorProfile?.(c)}
                className="text-[13.5px] font-bold text-[#191F28] truncate hover:underline text-left"
              >
                {c.authorName}
              </button>
            ) : (
              <span className="text-[13.5px] font-bold text-[#191F28] truncate">{c.authorName}</span>
            )}
            <span className="text-[12px] text-[#8B95A1] shrink-0 font-num">
              · {formatNoticeRelativeDate(c.createdAtIso || c.time, { now: nowMs })}
            </span>
          </div>
          <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere] text-[14.5px] leading-[1.6] text-[#191F28]">
            {c.replyToAuthorName && (
              <span className="font-semibold text-[var(--kn-link)] mr-1">@{c.replyToAuthorName}</span>
            )}
            {c.text}
          </p>
          <div className="koma-post-comment-actions">
            <button
              type="button"
              aria-label="コメントにいいね"
              aria-pressed={isCommentLiked}
              onClick={() => {
                void hapticLight();
                setLikedCommentIds((prev) => ({ ...prev, [c.id]: !prev[c.id] }));
              }}
              className="koma-post-comment-like kn-press smooth-tap"
            >
              <AppIcon name={isCommentLiked ? 'heartFilled' : 'heart'} className="w-3.5 h-3.5 shrink-0" />
              {isCommentLiked && <span className="font-num tabular-nums">1</span>}
            </button>
            <button
              type="button"
              onClick={() => {
                void hapticLight();
                onReply(c.id, rootId, c.authorName);
              }}
              className="koma-post-comment-reply kn-press smooth-tap"
            >
              <svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" className="shrink-0">
                <path d="M3.5 3.5v4.75A2.25 2.25 0 0 0 5.75 10.5H12.5m0 0-2.75-2.75M12.5 10.5l-2.75 2.75" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              返信する
            </button>
            <button
              type="button"
              aria-label="コメントをコピー"
              onClick={() => {
                void hapticLight();
                if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                  void navigator.clipboard.writeText(c.text).then(
                    () => showAppToast('コメントをコピーしました'),
                    () => showAppToast('コメントをコピーできませんでした', 'error'),
                  );
                } else {
                  showAppToast('コメントをコピーしました');
                }
                setCopiedCommentId(c.id);
                window.setTimeout(() => {
                  setCopiedCommentId((cur) => (cur === c.id ? null : cur));
                }, 1400);
              }}
              className="ml-auto inline-flex items-center justify-center min-w-[28px] min-h-[28px] -mr-1 text-[11px] font-semibold text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] kn-press smooth-tap"
            >
              {copiedCommentId === c.id ? (
                <span className="text-[var(--kn-brand)]">コピー済</span>
              ) : (
                <span className="inline-flex items-center gap-[2.5px]">
                  {[0, 1, 2].map((i) => <span key={i} className="h-[3px] w-[3px] rounded-full bg-current" />)}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {roots.map((root) => {
        const children = repliesByParent.get(root.id) ?? [];
        const canCollapse = children.length > 2;
        const isExpanded = Boolean(expandedRoots[root.id]);
        const visibleChildren = canCollapse && !isExpanded ? children.slice(-1) : children;
        const hiddenCount = children.length - visibleChildren.length;
        return (
          <div key={root.id} className="space-y-2.5">
            {renderItem(root, root.id, false)}
            {children.length > 0 && (
              <div className="ml-4 pl-4 border-l-[1.5px] border-[var(--kn-border-subtle)] space-y-2.5">
                {canCollapse && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedRoots((prev) => ({ ...prev, [root.id]: !prev[root.id] }))
                    }
                    className="inline-flex items-center gap-2 text-[11.5px] font-semibold text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] transition-colors smooth-tap"
                  >
                    <span className="w-5 h-px bg-[var(--kn-border-strong)]" aria-hidden="true" />
                    <span>
                      {isExpanded ? '返信を非表示' : `他の返信${hiddenCount}件を表示`}
                    </span>
                  </button>
                )}
                {visibleChildren.map((rep) => renderItem(rep, root.id, true))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
