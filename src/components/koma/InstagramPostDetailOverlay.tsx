'use client';

import { CampusIcon } from '@/components/ui/CampusIcon';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { InlineRichBody } from '@/components/InlineRichBody';
import { ModalPortal } from '@/components/ModalPortal';
import { UserAvatar } from '@/components/UserAvatar';
import { hasInlineImageMarkers, parseInlineBodySegments } from '@/lib/inlineBodyImages';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { FILTER_CSS, KomaEditorialVisual, renderFeedPostText } from '@/components/koma/CampusInstagramPostItem';
import type { CampusFeedPost, CampusIcebreakerRequest } from '@/lib/campusFeed';
import type { KomaAvatarPeerHint } from '@/components/koma/komaShared';
import type { KomaProfile } from '@/types/komanavi';
import type { ComponentType, Dispatch, SetStateAction } from 'react';

interface ReplyTargetComment {
  postId: string;
  commentId: string;
  parentId: string;
  authorName: string;
}

interface FeedCommentsThreadProps {
  post: CampusFeedPost;
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl: string | null;
  peerHints?: readonly KomaAvatarPeerHint[];
  nowMs?: number;
  onReply: (commentId: string, parentId: string, authorName: string) => void;
  onOpenAuthorProfile?: (comment: CampusFeedPost['comments'][number]) => void;
}

export interface CampusInstagramDetailModalProps {
  FeedCommentsThread: ComponentType<FeedCommentsThreadProps>;
  blockedAuthorNames: Set<string>;
  commentDraft: string;
  detailPost: CampusFeedPost | null;
  feedNowMs: number;
  feedPeerHints: readonly KomaAvatarPeerHint[];
  followingSet: Set<string>;
  handleAddComment: (postId: string) => void;
  handleToggleFollowUser: (userId: string) => void | Promise<void>;
  komaProfiles: KomaProfile[];
  myAvatarUrl: string | null;
  myDoodleIdx: number;
  myName: string;
  onOpenLinkedGroup?: (groupId: string) => void;
  openCommenterProfile: (comment: CampusFeedPost['comments'][number]) => void;
  openPeerProfile: (post: CampusFeedPost) => void;
  openTalkRequestModal: (authorId: string, authorName: string) => void;
  postMenuId: string | null;
  replyTargetComment: ReplyTargetComment | null;
  requests: CampusIcebreakerRequest[];
  setActiveTagFilter: Dispatch<SetStateAction<string | null>>;
  setCommentDraft: Dispatch<SetStateAction<string>>;
  setDetailPostId: Dispatch<SetStateAction<string | null>>;
  setFullscreenMedia: Dispatch<SetStateAction<{ post: CampusFeedPost; index: number } | null>>;
  setPostMenuId: Dispatch<SetStateAction<string | null>>;
  setReplyTargetComment: Dispatch<SetStateAction<ReplyTargetComment | null>>;
  setSlideIndices: Dispatch<SetStateAction<Record<string, number>>>;
  slideIndices: Record<string, number>;
  toggleBookmark: (postId: string) => void;
  toggleLike: (postId: string) => void;
  userId: string;
}

export function CampusInstagramDetailModal({ values }: { values: CampusInstagramDetailModalProps }) {
  const {
    FeedCommentsThread,
    blockedAuthorNames,
    commentDraft,
    detailPost,
    feedNowMs,
    feedPeerHints,
    followingSet,
    handleAddComment,
    handleToggleFollowUser,
    komaProfiles,
    myAvatarUrl,
    myDoodleIdx,
    myName,
    onOpenLinkedGroup,
    openCommenterProfile,
    openPeerProfile,
    openTalkRequestModal,
    postMenuId,
    replyTargetComment,
    requests,
    setActiveTagFilter,
    setCommentDraft,
    setDetailPostId,
    setFullscreenMedia,
    setPostMenuId,
    setReplyTargetComment,
    setSlideIndices,
    slideIndices,
    toggleBookmark,
    toggleLike,
    userId,
  } = values;

  return (
    <>
      {detailPost && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 bg-[#FFFFFF] flex flex-col overflow-hidden anim-slide">
            <header className="px-4 h-12 border-b border-line-subtle flex items-center justify-between gap-2 shrink-0 bg-[#FFFFFF]">
              <button
                type="button"
                aria-label="フィードに戻る"
                onClick={() => setDetailPostId(null)}
                className="w-8 h-8 -ml-1.5 rounded-full hover:bg-surface-subtle text-ink-primary flex items-center justify-center smooth-tap"
              >
                <CampusIcon name="chevronLeft" className="w-5 h-5" />
              </button>
              <div className="text-center min-w-0">
                <div className="text-xs font-bold text-ink-primary truncate">{detailPost.authorName}</div>
                <div className="text-[11px] text-[var(--kn-text-muted)] truncate">投稿</div>
              </div>
              <div className="flex items-center gap-1 -mr-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleBookmark(detailPost.id)}
                  aria-label="保存"
                  className="w-8 h-8 rounded-full hover:bg-surface-subtle text-ink-primary flex items-center justify-center smooth-tap"
                >
                  <CampusIcon name={detailPost.bookmarked ? 'saved' : 'bookmark'} className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  data-feed-menu
                  aria-label="投稿メニュー"
                  onClick={() => setPostMenuId(postMenuId === detailPost.id ? null : detailPost.id)}
                  className="w-8 h-8 rounded-full hover:bg-surface-subtle text-ink-primary flex items-center justify-center gap-[3px] smooth-tap"
                >
                  {[0, 1, 2].map((i: any) => (
                    <span key={i} className="h-[3px] w-[3px] rounded-full bg-current" />
                  ))}
                </button>
              </div>
            </header>

            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar pb-6">
              <div className="px-4 py-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDetailPostId(null);
                    openPeerProfile(detailPost);
                  }}
                  className="flex items-center gap-2.5 min-w-0 text-left smooth-tap"
                >
                  <div className="shrink-0">
                    {(() => {
                      const isDetailMine = detailPost.authorId === userId;
                      const matchedDetailProf = !isDetailMine
                        ? komaProfiles.find(
                            (kp: any) => kp.id === detailPost.authorId || kp.name.trim() === detailPost.authorName.trim()
                          )
                        : undefined;
                      const detailDoodle = isDetailMine
                        ? myDoodleIdx
                        : (matchedDetailProf?.doodleIdx ?? detailPost.authorDoodleIdx ?? 0);
                      const detailAvatar = isDetailMine
                        ? myAvatarUrl
                        : (matchedDetailProf?.avatarUrl ??
                            matchedDetailProf?.photos.find((p: any) => Boolean(p.customUrl))?.customUrl ??
                            detailPost.authorAvatarUrl ??
                            null);
                      return (
                        <UserAvatar
                          doodleIdx={detailDoodle}
                          customPhotoUrl={detailAvatar}
                          sizeClass="w-9 h-9"
                        />
                      );
                    })()}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-ink-primary truncate">{detailPost.authorName}</div>
                    <div className="text-[11px] text-[var(--kn-text-muted)] truncate">
                      {detailPost.authorFaculty} {detailPost.authorYear}
                      {detailPost.freePeriodLabel ? ` · ${detailPost.freePeriodLabel}` : ''}
                      {detailPost.spotLabel ? ` · ${detailPost.spotLabel}` : ''}
                    </div>
                  </div>
                </button>
                {detailPost.authorId && detailPost.authorId !== userId && (
                  <button
                    type="button"
                    onClick={() => void handleToggleFollowUser(detailPost.authorId)}
                    className={`px-3 py-1.5 rounded-[12px] text-[11px] font-bold shrink-0 transition-colors smooth-tap ${
                      followingSet.has(detailPost.authorId)
                        ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                        : 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                    }`}
                  >
                    {followingSet.has(detailPost.authorId) ? 'フォロー中' : 'フォロー'}
                  </button>
                )}
                {detailPost.authorId !== userId && FIRST_RELEASE_FEATURE_FLAGS.enableKomaPersonalRequests && (
                  <button
                    type="button"
                    disabled={Boolean(requests.find((r: any) => r.targetAuthorId === detailPost.authorId && r.status === 'pending'))}
                    onClick={() => openTalkRequestModal(detailPost.authorId, detailPost.authorName)}
                    className="px-3 py-1.5 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold shrink-0 disabled:opacity-40 smooth-tap"
                  >
                    {requests.find((r: any) => r.targetAuthorId === detailPost.authorId && r.status === 'pending')
                      ? 'リクエスト済'
                      : 'トークリクエスト'}
                  </button>
                )}
              </div>

              {(() => {
                const detailPhotos = detailPost.photoUrls && detailPost.photoUrls.length > 0
                  ? detailPost.photoUrls
                  : detailPost.photoUrl
                    ? [detailPost.photoUrl]
                    : [];
                const filterCls = FILTER_CSS[detailPost.filterPreset ?? 'none'];
                const detailImageItems = detailPhotos.map((url: any,idx: any) => ({
                  url,
                  thumbUrl: url,
                  alt: `写真 ${idx + 1}`,
                  filterClassName: filterCls,
                }));
                const hasInline = hasInlineImageMarkers(detailPost.caption) && detailImageItems.length > 0;
                const { trailingImages } = parseInlineBodySegments(detailPost.caption, detailImageItems);

                return (
                  <>
                    {(!hasInline || trailingImages.length > 0) && (
                      <KomaEditorialVisual
                        post={
                          hasInline && trailingImages.length > 0
                            ? {
                                ...detailPost,
                                photoUrl: (trailingImages[0] as any).item.url,
                                photoUrls: trailingImages.map((t: any) => t.item.url),
                              }
                            : detailPost
                        }
                        slideIdx={slideIndices[detailPost.id] ?? 0}
                        edgeToEdge
                        onChangeSlide={(next: any) => setSlideIndices((prev: any) => ({ ...prev, [detailPost.id]: next }))}
                        onOpenFullscreen={(idx: any) =>
                          setFullscreenMedia({
                            post: detailPost,
                            index: hasInline && trailingImages.length > 0
                              ? (trailingImages[idx]?.imageIndex ?? 0)
                              : idx,
                          })
                        }
                        onDoubleTapSave={() => {
                          if (!detailPost.bookmarked) toggleBookmark(detailPost.id);
                        }}
                      />
                    )}
                  </>
                );
              })()}

              <div className="px-4 py-3 space-y-3 border-b border-[#F2F4F6]">
                {(() => {
                  const detailPhotos = detailPost.photoUrls && detailPost.photoUrls.length > 0
                    ? detailPost.photoUrls
                    : detailPost.photoUrl
                      ? [detailPost.photoUrl]
                      : [];
                  const filterCls = FILTER_CSS[detailPost.filterPreset ?? 'none'];
                  const detailImageItems = detailPhotos.map((url: any,idx: any) => ({
                    url,
                    thumbUrl: url,
                    alt: `写真 ${idx + 1}`,
                    filterClassName: filterCls,
                  }));
                  const hasInline = hasInlineImageMarkers(detailPost.caption) && detailImageItems.length > 0;
                  if (hasInline) {
                    return (
                      <InlineRichBody
                        text={detailPost.caption}
                        images={detailImageItems}
                        textClassName="text-[15px] text-ink-primary leading-[1.7] whitespace-pre-wrap"
                        renderTextSegment={(seg: any) => renderFeedPostText(seg)}
                        onSelectImage={(idx: any) => setFullscreenMedia({ post: detailPost, index: idx })}
                      />
                    );
                  }
                  return (
                    <p
                      className={
                        detailPhotos.length > 0
                          ? 'text-[14px] text-ink-primary leading-[1.65] whitespace-pre-wrap'
                          : 'text-[16px] text-ink-primary leading-[1.68] tracking-[-0.005em] whitespace-pre-wrap'
                      }
                    >
                      {renderFeedPostText(detailPost.caption)}
                    </p>
                  );
                })()}

                {(detailPost.spotLabel || detailPost.tags.length > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {detailPost.spotLabel && (
                      <span className="text-[12px] font-medium text-[var(--kn-text-secondary)] inline-flex items-center gap-1">
                        <CampusIcon name="pin" className="w-3 h-3 text-[var(--kn-text-muted)]" />
                        <span>{detailPost.spotLabel}</span>
                      </span>
                    )}
                    {detailPost.tags.map((tag: any) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          setDetailPostId(null);
                          setActiveTagFilter(tag);
                        }}
                        className="text-[12px] font-semibold text-brand hover:underline transition-colors smooth-tap"
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>
                )}

                {detailPost.linkedGroupId && detailPost.linkedGroupTitle && (
                  <button
                    type="button"
                    onClick={() => {
                      setDetailPostId(null);
                      onOpenLinkedGroup?.(detailPost.linkedGroupId!);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] flex items-center justify-between gap-2.5 text-left transition smooth-tap"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-xl bg-[var(--kn-surface)] flex items-center justify-center shrink-0 text-[var(--kn-text-primary)]">
                        <CampusIcon name="users" className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-[var(--kn-text-secondary)] tracking-tight inline-flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#F04452] shrink-0" />
                          <span>関連グループチャット</span>
                        </div>
                        <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">{detailPost.linkedGroupTitle}</div>
                      </div>
                    </div>
                    <CampusIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                  </button>
                )}

                <div className="pt-1 flex items-center justify-between gap-2 text-[12px] text-[var(--kn-text-muted)] border-t border-black/[0.05]">
                  <span>{formatNoticeRelativeDate(detailPost.createdAtIso || detailPost.createdAt, { now: feedNowMs })} · {detailPost.category}</span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      aria-label="いいね"
                      aria-pressed={Boolean(detailPost.likedByMe)}
                      onClick={() => toggleLike(detailPost.id)}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-full smooth-tap ${
                        detailPost.likedByMe
                          ? 'text-[var(--kn-link)] bg-[var(--kn-surface-subtle)] font-semibold'
                          : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                      }`}
                    >
                      <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none">
                        <path
                          d="M7 10v11M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"
                          stroke="currentColor"
                          strokeWidth="1.9"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          fill={detailPost.likedByMe ? 'currentColor' : 'none'}
                          fillOpacity={detailPost.likedByMe ? 0.16 : 0}
                        />
                      </svg>
                      <span>いいね</span>
                      {(detailPost.likeCount ?? 0) > 0 && <span className="font-num">{detailPost.likeCount}</span>}
                    </button>
                    <span className="font-num font-semibold text-ink-secondary">コメント {detailPost.comments.length}件</span>
                  </div>
                </div>
              </div>

              {/* Detail Comments Stream (with Nested Replies) */}
              <div className="px-4 py-3 space-y-3">
                <div className="text-xs font-bold text-ink-primary">
                  コメント {detailPost.comments.length > 0 ? `(${detailPost.comments.length})` : ''}
                </div>
                <FeedCommentsThread
                  post={
                    blockedAuthorNames.size > 0
                      ? {
                          ...detailPost,
                          comments: detailPost.comments.filter((c: any) => !blockedAuthorNames.has(c.authorName.trim())),
                        }
                      : detailPost
                  }
                  myName={myName}
                  myDoodleIdx={myDoodleIdx}
                  myAvatarUrl={myAvatarUrl}
                  peerHints={feedPeerHints}
                  nowMs={feedNowMs}
                  onReply={(commentId: any,parentId: any,authorName: any) =>
                    setReplyTargetComment({ postId: detailPost.id, commentId, parentId, authorName })
                  }
                  onOpenAuthorProfile={openCommenterProfile}
                />
              </div>
            </div>

            <div className="border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shrink-0">
              {replyTargetComment?.postId === detailPost.id && (
                <div className="px-4 py-1.5 bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-2 text-[11px] text-[var(--kn-text-secondary)]">
                  <span className="truncate font-medium">
                    ↪ <strong className="text-[var(--kn-text-primary)]">{replyTargetComment.authorName}</strong>さんへ返信中
                  </span>
                  <button
                    type="button"
                    aria-label="返信をキャンセル"
                    onClick={() => setReplyTargetComment(null)}
                    className="text-[var(--kn-text-secondary)] font-bold px-1.5 py-0.5"
                  >
                    ✕
                  </button>
                </div>
              )}
              <div className="px-3.5 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] sm:pb-3 flex items-center gap-2">
                <UserAvatar doodleIdx={myDoodleIdx} customPhotoUrl={myAvatarUrl} sizeClass="w-8 h-8 shrink-0" />
                <div className="flex-1 flex items-center gap-1.5 bg-[var(--kn-surface-subtle)] focus-within:bg-[#FFFFFF] focus-within:ring-[1.5px] focus-within:ring-[#191F28] kn-control px-3.5 py-1.5 transition">
                  <input
                    type="text"
                    maxLength={140}
                    value={commentDraft}
                    onChange={(e: any) => setCommentDraft(e.target.value)}
                    onKeyDown={(e: any) => {
                      if (e.key === 'Enter' && commentDraft.trim()) {
                        e.preventDefault();
                        handleAddComment(detailPost.id);
                      }
                    }}
                    placeholder={
                      replyTargetComment?.postId === detailPost.id
                        ? `${replyTargetComment.authorName}さんへ返信...`
                        : `${detailPost.authorName}さんへコメント...`
                    }
                    className="flex-1 min-w-0 bg-transparent text-xs text-ink-primary placeholder:text-[var(--kn-text-muted)] outline-none"
                  />
                  <button
                    type="button"
                    disabled={!commentDraft.trim()}
                    onClick={() => handleAddComment(detailPost.id)}
                    className="px-3 py-1 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold shrink-0 disabled:opacity-35 smooth-tap"
                  >
                    投稿
                  </button>
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
}
