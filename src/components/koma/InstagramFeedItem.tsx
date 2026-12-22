'use client';

import React, { useState } from 'react';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { AppIcon } from '@/components/AppIcon';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { UserAvatar } from '@/components/UserAvatar';
import { hapticLight } from '@/lib/haptics';
import { resolveKomaMemberAvatar as resolveFeedAvatar, type KomaAvatarPeerHint } from '@/components/koma/komaShared';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { formatInlineBodyPreviewText } from '@/lib/inlineBodyImages';
import type { CampusFeedPost, CampusIcebreakerRequest } from '@/lib/campusFeed';
import type { KomaProfile } from '@/types/komanavi';
import { CampusFeedLikeIcon, CampusFeedPhotoGallery, KomaEditorialVisual, renderFeedPostText } from '@/components/koma/CampusInstagramPostItem';

export interface InstagramFeedItemProps {
  post: CampusFeedPost;
  absIdx: number;
  rowRef?: React.RefCallback<HTMLElement> | null;
  timeline?: boolean;
  userId: string;
  komaProfiles: KomaProfile[];
  myDoodleIdx: number;
  myAvatarUrl: string | null;
  myName: string;
  requests: CampusIcebreakerRequest[];
  slideIdx: number;
  feedPeerHints: readonly KomaAvatarPeerHint[];
  feedNowMs: number;
  followingSet: ReadonlySet<string>;
  postMenuId: string | null;
  onOpenPost: (post: CampusFeedPost) => void;
  onOpenPeerProfile: (post: CampusFeedPost) => void;
  onToggleFollowUser: (authorId: string) => Promise<void> | void;
  onTogglePostMenu: () => void;
  onChangeSlide: (postId: string, nextIdx: number) => void;
  onOpenFullscreen?: (post: CampusFeedPost, index: number) => void;
  onToggleBookmark: (postId: string) => void;
  onToggleLike: (postId: string) => void;
  onSharePost?: (post: CampusFeedPost) => void;
  onOpenComments: (postId: string) => void;
  onOpenTalkRequest: (authorId: string, authorName: string) => void;
  onSelectSpot: (spot: string) => void;
  onSelectTag: (tag: string) => void;
  onOpenLinkedGroup?: (groupId: string, sourcePostId?: string) => void;
}

export function InstagramFeedItem({
  post, absIdx, rowRef, timeline = false, userId, komaProfiles, myDoodleIdx, myAvatarUrl, myName,
  requests, slideIdx, feedPeerHints, feedNowMs, followingSet, postMenuId,
  onOpenPost, onOpenPeerProfile, onToggleFollowUser, onTogglePostMenu,
  onChangeSlide, onOpenFullscreen, onToggleBookmark, onToggleLike, onSharePost,
  onOpenComments, onOpenTalkRequest, onSelectSpot, onSelectTag, onOpenLinkedGroup,
}: InstagramFeedItemProps) {
  const isMine = post.authorId === userId;
  const matchedAuthorProfile = !isMine
    ? komaProfiles.find(
        (kp) => kp.id === post.authorId || kp.name.trim() === post.authorName.trim()
      )
    : undefined;
  const displayAuthorDoodle = isMine
    ? myDoodleIdx
    : (matchedAuthorProfile?.doodleIdx ?? post.authorDoodleIdx ?? 0);
  const displayAuthorAvatar = isMine
    ? myAvatarUrl
    : (matchedAuthorProfile?.avatarUrl ??
        matchedAuthorProfile?.photos.find((p) => Boolean(p.customUrl))?.customUrl ??
        post.authorAvatarUrl ??
        null);
  const pendingReq = requests.find(
    (r) => r.targetAuthorId === post.authorId && r.status === 'pending'
  );
  const photoList = post.photoUrls && post.photoUrls.length > 0
    ? post.photoUrls
    : post.photoUrl
      ? [post.photoUrl]
      : [];
  const hasPhotos = photoList.length > 0;
  const safeSlideIdx = Math.max(0, Math.min(Math.max(0, photoList.length - 1), slideIdx));
  const likeCount = post.likeCount ?? 0;
  const commentCount = post.comments.length;
  const lastComment = !timeline && commentCount > 0 ? post.comments[commentCount - 1] : null;
  const matchedCommentProfile = lastComment
    ? komaProfiles.find(
        (kp) =>
          (lastComment.authorId && kp.id === lastComment.authorId) ||
          kp.name.trim() === lastComment.authorName.trim()
      )
    : undefined;
  const lastCommentAv = lastComment
    ? resolveFeedAvatar(
        lastComment.authorName,
        myName,
        myDoodleIdx,
        myAvatarUrl,
        feedPeerHints,
        {
          id: lastComment.authorId,
          doodleIdx: matchedCommentProfile?.doodleIdx ?? lastComment.authorDoodleIdx,
          avatarUrl: matchedCommentProfile?.avatarUrl ?? lastComment.authorAvatarUrl,
        }
      )
    : null;

  const openPost = () => onOpenPost(post);
  const handleCardClick = () => {
    if (window.getSelection()?.toString()) return;
    openPost();
  };
  const openComments = (event: React.MouseEvent<HTMLElement>) => {
    event.stopPropagation();
    onOpenComments(post.id);
  };
  const meta = [post.authorFaculty, post.authorYear].filter(Boolean).join(' ');
  const when = formatNoticeRelativeDate(post.createdAtIso || post.createdAt, { now: feedNowMs });
  const [expandedInline, setExpandedInline] = useState(false);
  const previewCaption = formatInlineBodyPreviewText(post.caption);
  const captionLines = previewCaption.split(/\r?\n/);
  const captionExcerpt = timeline && !expandedInline
    ? Array.from(captionLines.slice(0, 5).join('\n')).slice(0, 104).join('').trimEnd()
    : previewCaption;
  const captionTruncated = !expandedInline && captionExcerpt !== previewCaption.trimEnd();
  const showReadMore = timeline
    ? captionTruncated
    : !expandedInline && (previewCaption.length > (hasPhotos ? 110 : 180) || captionLines.length > (hasPhotos ? 4 : 6));

  const actionRow = (
    <div className={timeline ? 'koma-feed-actions' : 'relative flex items-center gap-4 text-[13px] font-medium text-[var(--kn-text-primary)]'}>
      <button
        type="button"
        aria-label="いいね"
        aria-pressed={Boolean(post.likedByMe)}
        onClick={(e) => {
          e.stopPropagation();
          void hapticLight();
          onToggleLike(post.id);
        }}
        className={`kn-press inline-flex h-10 items-center gap-1.5 transition-colors ${timeline ? 'koma-feed-action-slot' : ''} ${
          post.likedByMe ? 'text-[#F04452] font-bold' : 'text-[var(--kn-text-muted)]'
        }`}
      >
        <CampusFeedLikeIcon liked={Boolean(post.likedByMe)} />
        {likeCount > 0 && (
          <span className="font-num tabular-nums text-[13.5px] font-semibold">{likeCount}</span>
        )}
      </button>
      <button
        type="button"
        aria-label="コメント"
        className={`kn-press inline-flex h-10 items-center gap-1.5 text-[var(--kn-text-muted)] ${timeline ? 'koma-feed-action-slot' : ''}`}
        onClick={openComments}
      >
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path
            d="M12 3.6c5.5 0 9.35 3.45 9.35 8.1S17.5 19.8 12 19.8c-1.2 0-2.32-.15-3.36-.48L4.7 20.7c-.62.22-1.1-.24-.93-.88l.94-3.57a7.38 7.38 0 0 1-2.06-4.55c0-4.65 3.85-8.1 9.35-8.1Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
        </svg>
        {commentCount > 0 && (
          <span className="font-num tabular-nums text-[13.5px] font-semibold">{commentCount}</span>
        )}
      </button>
      {!isMine && FIRST_RELEASE_FEATURE_FLAGS.enableKomaPersonalRequests && (
        <button
          type="button"
          disabled={Boolean(pendingReq)}
          aria-label={timeline ? (pendingReq ? 'トークリクエスト済み' : 'トーク') : undefined}
          className={`kn-press inline-flex h-10 items-center gap-1 text-[var(--kn-text-muted)] disabled:opacity-45 ${timeline ? 'koma-feed-action-slot' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            onOpenTalkRequest(post.authorId, post.authorName);
          }}
        >
          <CampusIcon name={pendingReq ? 'check' : 'plane'} className="h-[19px] w-[19px]" />
          {!timeline && <span className="text-[12px] font-semibold">{pendingReq ? 'リクエスト済' : 'トーク'}</span>}
        </button>
      )}
      {onSharePost && (
        <button
          type="button"
          aria-label="シェア"
          onClick={(e) => {
            e.stopPropagation();
            onSharePost(post);
          }}
          className="kn-press inline-flex h-10 items-center justify-center text-[var(--kn-text-muted)]"
        >
          <AppIcon name="share" className="h-[19px] w-[19px]" />
        </button>
      )}
      {!timeline && photoList.length > 1 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center gap-1"
        >
          {photoList.map((_, idx) => (
            <span
              key={idx}
              className={`rounded-full transition-[width,background-color] duration-200 ${
                idx === safeSlideIdx
                  ? 'h-1.5 w-3 bg-[var(--kn-brand)]'
                  : 'h-1.5 w-1.5 bg-[var(--kn-border-strong)]'
              }`}
            />
          ))}
        </div>
      )}
      <button
        type="button"
        aria-label="保存"
        aria-pressed={Boolean(post.bookmarked)}
        onClick={(e) => {
          e.stopPropagation();
          void hapticLight();
          onToggleBookmark(post.id);
        }}
        className={`kn-press h-10 ${timeline ? 'ml-auto inline-flex items-center' : '-mr-2 ml-auto grid w-10 place-items-center text-[var(--kn-text-primary)] aria-pressed:text-[var(--kn-link)]'}`}
      >
        <CampusIcon name={post.bookmarked ? 'saved' : 'bookmark'} className="h-[20px] w-[20px]" />
      </button>
      {timeline && (
        <button
          type="button"
          data-feed-menu
          aria-label="投稿メニュー"
          aria-expanded={postMenuId === post.id}
          onClick={(e) => {
            e.stopPropagation();
            onTogglePostMenu();
          }}
          className="koma-feed-menu kn-press -mr-1.5 flex shrink-0 items-center justify-center gap-[3px] text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)]"
        >
          {[0, 1, 2].map((i) => <span key={i} className="h-[3.5px] w-[3.5px] rounded-full bg-current" />)}
        </button>
      )}
    </div>
  );

  const captionBlock = (
    <div
      className={`kn-readable block w-full text-left whitespace-pre-wrap [overflow-wrap:anywhere] ${
        timeline
          ? 'koma-feed-caption'
          : hasPhotos
          ? 'text-[14.5px] leading-[1.58] tracking-[-0.005em]'
          : 'py-1.5 text-[15.5px] leading-[1.72] tracking-[-0.01em] text-[var(--kn-text-primary)]'
      }`}
    >
      <span className={timeline || expandedInline ? 'block' : hasPhotos ? 'line-clamp-4' : 'line-clamp-6'}>
        {renderFeedPostText(timeline && captionTruncated ? `${captionExcerpt}…` : captionExcerpt)}
      </span>
      {showReadMore && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void hapticLight();
            setExpandedInline(true);
          }}
          className={`inline-block text-[13.5px] font-semibold kn-press smooth-tap ${timeline ? 'mt-1.5 text-[var(--kn-badge-blue-ink)]' : 'mt-0.5 text-[var(--kn-text-muted)]'}`}
        >
          もっと見る
        </button>
      )}
    </div>
  );

  return (
    <article
      key={post.id}
      data-feed-post-id={post.id}
      ref={rowRef ?? undefined}
      onClick={handleCardClick}
      className={`komanavi-feed-item ${timeline ? 'koma-feed-card' : 'kn-feed-tap bg-[var(--kn-surface)] px-4 text-[var(--kn-text-primary)] cursor-pointer'}`}
    >
      <div className={timeline ? 'koma-feed-card-inner' : absIdx > 0 ? 'border-t border-[var(--kn-border-subtle)] pt-3.5 pb-3' : 'pt-3 pb-3'}>
        {/* Header: ONLY avatar opens profile; name/meta/whitespace open post */}
        <div className={`flex items-center ${timeline ? 'koma-feed-identity' : 'gap-2.5'}`}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenPeerProfile(post);
            }}
            aria-label={`${post.authorName}のプロフィール`}
            className="kn-press shrink-0 rounded-full smooth-tap"
          >
            <UserAvatar doodleIdx={displayAuthorDoodle} customPhotoUrl={displayAuthorAvatar} sizeClass={timeline ? 'h-10 w-10 shrink-0' : 'h-9 w-9 shrink-0'} />
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span title={timeline ? post.authorName : undefined} className={timeline ? 'koma-feed-author' : 'truncate text-[14px] font-bold leading-5 tracking-[-0.01em] text-[var(--kn-text-primary)]'}>
                {post.authorName}
              </span>
              {!timeline && (
                <>
                  <span className="text-[11px] text-[var(--kn-text-muted)] shrink-0">·</span>
                  <span className="text-[12px] text-[var(--kn-text-muted)] shrink-0">{when}</span>
                </>
              )}
            </div>
            {timeline ? (
              <div className="koma-feed-byline">
                <span className="shrink-0">{when}</span>
              </div>
            ) : (meta || post.spotLabel) && (
              <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] leading-4 text-[var(--kn-text-secondary)] min-w-0">
                {meta && <span className="truncate">{meta}</span>}
                {post.spotLabel && (
                  <>
                    {meta && <span aria-hidden="true" className="text-[var(--kn-text-muted)]">·</span>}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectSpot(post.spotLabel!);
                      }}
                      className="inline-flex min-w-0 max-w-full items-center gap-0.5 text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] smooth-tap"
                    >
                      <CampusIcon name="pin" className="h-3 w-3 shrink-0" />
                      <span className="truncate">{post.spotLabel}</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {!isMine && post.authorId && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void hapticLight();
                void onToggleFollowUser(post.authorId);
              }}
              aria-pressed={timeline ? followingSet.has(post.authorId) : undefined}
              className={`font-bold shrink-0 transition-colors smooth-tap ${timeline ? 'koma-feed-follow' : `px-3 py-1 rounded-full text-[11.5px] ${
                followingSet.has(post.authorId)
                  ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                  : 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
              }`}`}
            >
              {followingSet.has(post.authorId) ? 'フォロー中' : 'フォロー'}
            </button>
          )}
          {!timeline && (
          <button
            type="button"
            data-feed-menu
            aria-label="投稿メニュー"
            aria-expanded={postMenuId === post.id}
            onClick={(e) => {
              e.stopPropagation();
              onTogglePostMenu();
            }}
            className="kn-press flex shrink-0 items-center justify-center gap-[3px] text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] -mr-2 h-10 w-9"
          >
            {[0, 1, 2].map((i) => <span key={i} className="h-[3.5px] w-[3.5px] rounded-full bg-current" />)}
          </button>
          )}
        </div>
        {timeline && post.spotLabel && (
          <div className="koma-feed-context">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onSelectSpot(post.spotLabel!);
              }}
              className="koma-feed-context-item"
            >
              <CampusIcon name="pin" className="size-3.5 shrink-0" />
              <span className="min-w-0">{post.spotLabel}</span>
            </button>
          </div>
        )}

        {timeline ? (
          <>
            {previewCaption.trim().length > 0 && <div className="mt-3">{captionBlock}</div>}
            <CampusFeedPhotoGallery photos={photoList} filterPreset={post.filterPreset} onOpen={(index) => {
              if (onOpenFullscreen) onOpenFullscreen(post, index);
              else openPost();
            }} />
          </>
        ) : hasPhotos ? (
          <>
            <div className="mt-2.5 -mx-4 sm:mx-0">
              <KomaEditorialVisual
                post={post}
                slideIdx={safeSlideIdx}
                feedBleed
                onChangeSlide={(next) => onChangeSlide(post.id, next)}
                onTapMedia={() => openPost()}
                onDoubleTapSave={() => {
                  if (!post.bookmarked) onToggleBookmark(post.id);
                }}
              />
            </div>
            <div className="mt-1">{actionRow}</div>
            {previewCaption.trim().length > 0 && <div className="mt-0.5">{captionBlock}</div>}
          </>
        ) : (
          <>
            <div className="mt-2">{captionBlock}</div>
            <div className="mt-0.5">{actionRow}</div>
          </>
        )}

        {/* Hashtags */}
        {post.tags.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[12.5px] font-medium">
            {post.tags.map((tag) => (
              <button
                type="button"
                key={tag}
                className={`kn-press hover:underline ${timeline ? 'koma-feed-tag' : 'min-h-6 max-w-full truncate text-[var(--kn-link)]'}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectTag(tag);
                }}
              >
                #{tag}
              </button>
            ))}
          </div>
        )}

        {/* Linked Group Card */}
        {post.linkedGroupId && post.linkedGroupTitle && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenLinkedGroup?.(post.linkedGroupId!, post.id);
            }}
            className="kn-press mt-3 flex min-h-12 w-full items-center gap-3 rounded-[14px] bg-[#F2F4F6] hover:bg-[#E5E8EB] px-3.5 py-2.5 text-left transition-colors smooth-tap"
          >
            <span className="w-8 h-8 rounded-[10px] bg-[var(--kn-surface)] flex items-center justify-center shrink-0 text-[var(--kn-brand)]">
              <CampusIcon name="users" className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#6B7684]">
                {!timeline && <span className="w-1.5 h-1.5 rounded-full bg-[#F04452] shrink-0" />}
                <span>{timeline ? '募集' : '募集 · タップで参加'}</span>
              </span>
              <span className="block truncate text-[13.5px] font-bold text-[#191F28]">{post.linkedGroupTitle}</span>
            </span>
            <CampusIcon name="chevronRight" className="h-4 w-4 shrink-0 text-[#8B95A1]" />
          </button>
        )}

        {timeline && actionRow}

        {lastComment && lastCommentAv && (
          <div className="mt-2 pt-2 border-t border-[var(--kn-border-subtle)] space-y-1.5">
            {commentCount > 1 && (
              <div className="text-[12px] font-medium text-[var(--kn-text-muted)]">
                コメント{post.comments.length}件をすべて表示
              </div>
            )}
            <div className="flex items-center gap-2 text-[13px] text-[var(--kn-text-primary)] min-w-0">
              <UserAvatar doodleIdx={lastCommentAv.doodleIdx} customPhotoUrl={lastCommentAv.photoUrl} sizeClass="h-5 w-5 shrink-0" />
              <span className="max-w-[32%] truncate font-bold text-[12.5px]">{lastComment.authorName}</span>
              <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--kn-text-secondary)]">{lastComment.text}</span>
              <CampusIcon name="chevronRight" className="h-3.5 w-3.5 shrink-0 text-[var(--kn-text-muted)]" />
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
