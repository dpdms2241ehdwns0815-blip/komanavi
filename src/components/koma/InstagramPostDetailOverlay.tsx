'use client';

import { useEffect, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { CampusFeedAuthorPosts } from '@/components/koma/CampusFeedAuthorPosts';
import { CampusFeedCommentComposer } from '@/components/koma/CampusInstagramFeedComments';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { hapticLight } from '@/lib/haptics';
import { InlineRichBody } from '@/components/InlineRichBody';
import { ModalPortal } from '@/components/ModalPortal';
import { TabletFloatingWindow } from '@/components/layout/TabletFloatingWindow';
import { UserAvatar } from '@/components/UserAvatar';
import { hasInlineImageMarkers, parseInlineBodySegments } from '@/lib/inlineBodyImages';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { CampusFeedLikeIcon, CampusFeedPhotoGallery, FILTER_CSS, renderFeedPostText } from '@/components/koma/CampusInstagramPostItem';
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
  sortMode?: 'latest' | 'popular';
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
  onOpenLinkedGroup?: (groupId: string, sourcePostId?: string) => void;
  onSharePost?: (post: CampusFeedPost) => void;
  openCommenterProfile: (comment: CampusFeedPost['comments'][number]) => void;
  openFeedAuthorProfile?: (post: CampusFeedPost, initialTab?: 'feeds' | 'groups' | 'info') => void;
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
  toggleBookmark: (postId: string) => void;
  toggleLike: (postId: string) => void;
  userId: string;
}

export function CampusInstagramDetailModal({
  values,
  relatedPosts = [],
  onOpenRelatedPost,
  onBack,
  initialFocusComments = false,
  focusCommentsSeq = 0,
}: {
  values: CampusInstagramDetailModalProps;
  relatedPosts?: readonly CampusFeedPost[];
  onOpenRelatedPost?: (postId: string) => void;
  onBack?: () => void;
  initialFocusComments?: boolean;
  focusCommentsSeq?: number;
}) {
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
    onSharePost,
    openCommenterProfile,
    openFeedAuthorProfile,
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
    toggleBookmark,
    toggleLike,
    userId,
  } = values;

  const detailContainerRef = useRef<HTMLDivElement | null>(null);
  const detailScrollRef = useRef<HTMLDivElement | null>(null);
  const commentsSectionRef = useRef<HTMLDivElement | null>(null);
  const commentInputRef = useRef<HTMLInputElement | null>(null);
  const edgeSwipeRef = useRef<{ active: boolean; locked: boolean; sx: number; sy: number; dx: number; t0: number }>({
    active: false,
    locked: false,
    sx: 0,
    sy: 0,
    dx: 0,
    t0: 0,
  });
  const [commentSort, setCommentSort] = useState<'popular' | 'latest'>('popular');
  const [headerCompact, setHeaderCompact] = useState(false);

  const dismissDetail = () => {
    if (onBack) onBack();
    else setDetailPostId(null);
  };

  const scrollToComments = (behavior: ScrollBehavior = 'smooth', focusInput = false) => {
    const scroller = detailScrollRef.current;
    const target = commentsSectionRef.current;
    if (scroller && target) {
      const top = Math.max(0, target.offsetTop - 4);
      scroller.scrollTo({ top, behavior });
    }
    if (focusInput) {
      window.setTimeout(() => commentInputRef.current?.focus(), behavior === 'smooth' ? 220 : 60);
    }
  };

  useEffect(() => {
    if (!detailPost) return;
    setHeaderCompact(false);
    const scroller = detailScrollRef.current;
    if (!scroller) return;
    if (!initialFocusComments) {
      scroller.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        const target = commentsSectionRef.current;
        if (target && detailScrollRef.current) {
          detailScrollRef.current.scrollTo({
            top: Math.max(0, target.offsetTop - 4),
            behavior: 'smooth',
          });
        }
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [detailPost?.id, initialFocusComments, focusCommentsSeq, detailPost]);

  const detailAuthorVisual = (() => {
    if (!detailPost) return { doodle: 0, avatar: null as string | null };
    const isDetailMine = detailPost.authorId === userId;
    const matchedDetailProf = !isDetailMine
      ? komaProfiles.find(
          (kp) => kp.id === detailPost.authorId || kp.name.trim() === detailPost.authorName.trim()
        )
      : undefined;
    return {
      doodle: isDetailMine ? myDoodleIdx : (matchedDetailProf?.doodleIdx ?? detailPost.authorDoodleIdx ?? 0),
      avatar: isDetailMine
        ? myAvatarUrl
        : (matchedDetailProf?.avatarUrl ??
            matchedDetailProf?.photos.find((p) => Boolean(p.customUrl))?.customUrl ??
            detailPost.authorAvatarUrl ??
            null),
    };
  })();

  return (
    <>
      {detailPost && (
        <ModalPortal>
          <TabletFloatingWindow
            zIndexClass="z-50"
            solidBackdrop
            enterDirection="north"
            onBackdropClick={dismissDetail}
          >
            <div
              ref={detailContainerRef}
              onTouchStart={(e) => {
                if (e.touches.length !== 1 || (typeof window !== 'undefined' && window.innerWidth >= 768)) return;
                const t = e.touches[0];
                if (t && t.clientX <= 42) {
                  edgeSwipeRef.current = { active: true, locked: false, sx: t.clientX, sy: t.clientY, dx: 0, t0: Date.now() };
                }
              }}
            onTouchMove={(e) => {
              const sw = edgeSwipeRef.current;
              if (!sw.active || e.touches.length !== 1) return;
              const t = e.touches[0];
              if (!t) return;
              const dx = t.clientX - sw.sx;
              const dy = t.clientY - sw.sy;
              if (!sw.locked) {
                if (Math.hypot(dx, dy) < 12) return;
                if (dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.4) {
                  sw.locked = true;
                  sw.t0 = Date.now();
                } else {
                  sw.active = false;
                  return;
                }
              }
              sw.dx = Math.max(0, dx);
              const el = detailContainerRef.current;
              if (el) {
                el.style.transition = 'none';
                el.style.transform = `translate3d(${sw.dx}px, 0, 0)`;
              }
            }}
            onTouchEnd={() => {
              const sw = edgeSwipeRef.current;
              if (!sw.active) return;
              const wasLocked = sw.locked;
              const dx = sw.dx;
              const velocity = dx / Math.max(1, Date.now() - sw.t0);
              sw.active = false;
              sw.locked = false;
              const el = detailContainerRef.current;
              if (!wasLocked || !el) return;
              if (dx > 92 || (dx > 36 && velocity >= 0.45)) {
                el.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
                el.style.transform = 'translate3d(100%, 0, 0)';
                window.setTimeout(dismissDetail, 165);
              } else {
                el.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
                el.style.transform = 'translate3d(0, 0, 0)';
              }
            }}
            onTouchCancel={() => {
              edgeSwipeRef.current.active = false;
              edgeSwipeRef.current.locked = false;
              const el = detailContainerRef.current;
              if (el) {
                el.style.transition = 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)';
                el.style.transform = 'translate3d(0, 0, 0)';
              }
            }}
            className="relative w-full h-full bg-[#FFFFFF] flex flex-col overflow-hidden kn-post-page-in lg:animate-none"
          >
            <header
              className={`px-4 min-h-[52px] pt-[var(--sat)] flex items-center justify-between gap-2 shrink-0 bg-[var(--kn-surface)] transition-[border-color] duration-150 border-b ${
                headerCompact ? 'border-[var(--kn-border-subtle)]' : 'border-transparent'
              }`}
            >
              <button
                type="button"
                aria-label="フィードに戻る"
                onClick={dismissDetail}
                className="w-10 h-10 -ml-2 rounded-full hover:bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] flex items-center justify-center kn-press smooth-tap shrink-0"
              >
                <CampusIcon name="back" className="w-6 h-6" />
              </button>

              {headerCompact ? (
                <button
                  type="button"
                  onClick={() => {
                    if (openFeedAuthorProfile) {
                      openFeedAuthorProfile(detailPost, 'feeds');
                    } else {
                      setDetailPostId(null);
                      openPeerProfile(detailPost);
                    }
                  }}
                  className="flex-1 min-w-0 flex items-center gap-2 text-left anim-fade smooth-tap"
                >
                  <UserAvatar
                    doodleIdx={detailAuthorVisual.doodle}
                    customPhotoUrl={detailAuthorVisual.avatar}
                    sizeClass="w-7 h-7 shrink-0"
                  />
                  <span className="text-[14.5px] font-bold tracking-tight text-[var(--kn-text-primary)] truncate">
                    {detailPost.authorName}
                  </span>
                </button>
              ) : (
                <div className="flex-1 min-w-0" />
              )}

              <div className="flex items-center gap-1 -mr-1.5 shrink-0">
                {headerCompact && detailPost.authorId && detailPost.authorId !== userId && (
                  <button
                    type="button"
                    onClick={() => {
                      void hapticLight();
                      void handleToggleFollowUser(detailPost.authorId);
                    }}
                    className={`px-2.5 py-1 rounded-[8px] text-[12px] font-bold shrink-0 transition-colors kn-press smooth-tap ${
                      followingSet.has(detailPost.authorId)
                        ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                        : 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                    }`}
                  >
                    {followingSet.has(detailPost.authorId) ? 'フォロー中' : 'フォロー'}
                  </button>
                )}
                <button
                  type="button"
                  data-feed-menu
                  aria-label="投稿メニュー"
                  onClick={() => setPostMenuId(postMenuId === detailPost.id ? null : detailPost.id)}
                  className="w-10 h-10 rounded-full hover:bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] flex items-center justify-center gap-[3px] kn-press smooth-tap"
                >
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="h-[3.5px] w-[3.5px] rounded-full bg-current" />
                  ))}
                </button>
              </div>
            </header>

            <div
              ref={detailScrollRef}
              onScroll={(e) => {
                const nextCompact = e.currentTarget.scrollTop >= 60;
                if (nextCompact !== headerCompact) setHeaderCompact(nextCompact);
              }}
              className="relative flex-1 min-h-0 overflow-y-auto no-scrollbar pb-8"
            >
              {/* Toss-style Author Header */}
              <div className="px-5 pt-1.5 pb-3.5 flex items-center justify-between gap-3 kn-post-stagger-1">
                <button
                  type="button"
                  onClick={() => {
                    if (openFeedAuthorProfile) {
                      openFeedAuthorProfile(detailPost, 'feeds');
                    } else {
                      setDetailPostId(null);
                      openPeerProfile(detailPost);
                    }
                  }}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left smooth-tap"
                >
                  <UserAvatar
                    doodleIdx={detailAuthorVisual.doodle}
                    customPhotoUrl={detailAuthorVisual.avatar}
                    sizeClass="w-11 h-11 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[16px] font-bold tracking-[-0.015em] text-[#191F28] truncate">
                        {detailPost.authorName}
                      </span>
                    </div>
                    <div className="text-[13px] text-[#8B95A1] truncate mt-0.5">
                      {formatNoticeRelativeDate(detailPost.createdAtIso || detailPost.createdAt, { now: feedNowMs })}
                      {[detailPost.authorFaculty, detailPost.authorYear].filter(Boolean).length > 0
                        ? ` · ${[detailPost.authorFaculty, detailPost.authorYear].filter(Boolean).join(' ')}`
                        : ''}
                    </div>
                  </div>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  {detailPost.authorId && detailPost.authorId !== userId && (
                    <button
                      type="button"
                      onClick={() => {
                        void hapticLight();
                        void handleToggleFollowUser(detailPost.authorId);
                      }}
                      className={`h-[34px] px-3.5 rounded-[10px] text-[13.5px] font-bold shrink-0 transition-colors kn-press smooth-tap ${
                        followingSet.has(detailPost.authorId)
                          ? 'bg-[#F2F4F6] text-[#6B7684]'
                          : 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                      }`}
                    >
                      {followingSet.has(detailPost.authorId) ? 'フォロー中' : 'フォロー'}
                    </button>
                  )}
                </div>
              </div>

              <div className="px-5 pt-1 pb-4 space-y-3.5">
                {(() => {
                  const detailPhotos = detailPost.photoUrls && detailPost.photoUrls.length > 0
                    ? detailPost.photoUrls
                    : detailPost.photoUrl
                      ? [detailPost.photoUrl]
                      : [];
                  const filterCls = FILTER_CSS[detailPost.filterPreset ?? 'none'];
                  const detailImageItems = detailPhotos.map((url, index) => ({
                    url,
                    thumbUrl: url,
                    alt: `写真 ${index + 1}`,
                    filterClassName: filterCls,
                  }));
                  const hasInline = detailImageItems.length > 0 && hasInlineImageMarkers(detailPost.caption);
                  const galleryImages = hasInline
                    ? parseInlineBodySegments(detailPost.caption, detailImageItems).trailingImages
                        .map(({ item, imageIndex }) => ({ url: item.url, imageIndex }))
                    : detailPhotos.map((url, imageIndex) => ({ url, imageIndex }));
                  const bodyBlock = (() => {
                    if (hasInline) {
                      return (
                        <InlineRichBody
                          text={detailPost.caption}
                          images={detailImageItems}
                          textClassName="text-[15px] text-[var(--kn-text-primary)] leading-[1.7] whitespace-pre-wrap"
                          renderTextSegment={(seg) => renderFeedPostText(seg)}
                          onSelectImage={(idx) => setFullscreenMedia({ post: detailPost, index: idx })}
                        />
                      );
                    }
                    return detailPost.caption.trim() && (
                      <div className="koma-feed-caption text-[var(--kn-text-primary)] whitespace-pre-wrap [overflow-wrap:anywhere]">
                        {renderFeedPostText(detailPost.caption)}
                      </div>
                    );
                  })();

                  const pendingDetailReq = requests.find(
                    (r) => r.targetAuthorId === detailPost.authorId && r.status === 'pending'
                  );
                  const actions = (
                    <div className="koma-feed-actions">
                      <button
                        type="button"
                        aria-label="いいね"
                        aria-pressed={Boolean(detailPost.likedByMe)}
                        onClick={() => toggleLike(detailPost.id)}
                        className={`koma-feed-action-slot kn-press inline-flex h-10 items-center gap-1.5 transition-colors ${
                          detailPost.likedByMe ? 'text-[#F04452] font-bold' : 'text-[var(--kn-text-muted)]'
                        }`}
                      >
                        <CampusFeedLikeIcon key={detailPost.id} liked={Boolean(detailPost.likedByMe)} />
                        {(detailPost.likeCount ?? 0) > 0 && (
                          <span className="font-num tabular-nums text-[13.5px] font-semibold">{detailPost.likeCount}</span>
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label="コメントを入力"
                        onClick={() => scrollToComments('smooth', true)}
                        className="koma-feed-action-slot kn-press inline-flex h-10 items-center gap-1.5 text-[var(--kn-text-muted)]"
                      >
                        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none">
                          <path
                            d="M12 3.6c5.5 0 9.35 3.45 9.35 8.1S17.5 19.8 12 19.8c-1.2 0-2.32-.15-3.36-.48L4.7 20.7c-.62.22-1.1-.24-.93-.88l.94-3.57a7.38 7.38 0 0 1-2.06-4.55c0-4.65 3.85-8.1 9.35-8.1Z"
                            stroke="currentColor"
                            strokeWidth="1.75"
                            strokeLinejoin="round"
                          />
                        </svg>
                        {detailPost.comments.length > 0 && (
                          <span className="font-num tabular-nums text-[13.5px] font-semibold">{detailPost.comments.length}</span>
                        )}
                      </button>
                      {detailPost.authorId !== userId && FIRST_RELEASE_FEATURE_FLAGS.enableKomaPersonalRequests && (
                        <button
                          type="button"
                          disabled={Boolean(pendingDetailReq)}
                          aria-label={pendingDetailReq ? 'トークリクエスト済み' : 'トーク'}
                          onClick={() => openTalkRequestModal(detailPost.authorId, detailPost.authorName)}
                          className="koma-feed-action-slot kn-press inline-flex h-10 items-center gap-1 text-[var(--kn-text-muted)] disabled:opacity-45 smooth-tap"
                        >
                          <CampusIcon name={pendingDetailReq ? 'check' : 'plane'} className="h-[19px] w-[19px]" />
                        </button>
                      )}
                      {onSharePost && (
                        <button
                          type="button"
                          aria-label="シェア"
                          onClick={() => onSharePost(detailPost)}
                          className="kn-press inline-flex h-10 items-center justify-center text-[var(--kn-text-muted)]"
                        >
                          <AppIcon name="share" className="h-[19px] w-[19px]" />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label="保存"
                        aria-pressed={Boolean(detailPost.bookmarked)}
                        onClick={() => toggleBookmark(detailPost.id)}
                        className="kn-press ml-auto grid h-10 w-10 place-items-center text-[var(--kn-text-muted)] aria-pressed:text-[var(--kn-link)]"
                      >
                        <CampusIcon name={detailPost.bookmarked ? 'saved' : 'bookmark'} className="h-[21px] w-[21px]" />
                      </button>
                    </div>
                  );

                  return (
                    <>
                      {bodyBlock}
                      <CampusFeedPhotoGallery
                        photos={galleryImages.map(({ url }) => url)}
                        filterPreset={detailPost.filterPreset}
                        onOpen={(index) => setFullscreenMedia({ post: detailPost, index: galleryImages[index].imageIndex })}
                      />
                      {actions}
                    </>
                  );
                })()}

                {(detailPost.spotLabel || detailPost.tags.length > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {detailPost.spotLabel && (
                      <span className="px-2.5 py-1 rounded-full bg-[var(--kn-surface-subtle)] text-[12px] font-semibold text-[var(--kn-text-secondary)] inline-flex items-center gap-1">
                        <CampusIcon name="pin" className="w-3.5 h-3.5 text-[var(--kn-text-muted)]" />
                        <span>{detailPost.spotLabel}</span>
                      </span>
                    )}
                    {detailPost.tags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          setDetailPostId(null);
                          setActiveTagFilter(tag);
                        }}
                        className="px-2.5 py-1 rounded-full bg-[var(--kn-badge-blue-bg)] text-[12px] font-semibold text-[var(--kn-badge-blue-ink)] transition-colors kn-press smooth-tap"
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
                      onOpenLinkedGroup?.(detailPost.linkedGroupId!, detailPost.id);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-[14px] bg-[#F2F4F6] hover:bg-[#E5E8EB] flex items-center justify-between gap-2.5 text-left transition-colors kn-press smooth-tap"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-[10px] bg-white flex items-center justify-center shrink-0 text-[var(--kn-link)]">
                        <CampusIcon name="users" className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-[#8B95A1] tracking-tight inline-flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#F04452] shrink-0" />
                          <span>関連グループ募集</span>
                        </div>
                        <div className="text-[13.5px] font-bold text-[#191F28] truncate">{detailPost.linkedGroupTitle}</div>
                      </div>
                    </div>
                    <CampusIcon name="chevronRight" className="w-4 h-4 text-[#8B95A1] shrink-0" />
                  </button>
                )}
              </div>

              {relatedPosts.length > 0 && onOpenRelatedPost && (
                <>
                  <div className="koma-post-divider" aria-hidden="true" />
                  <CampusFeedAuthorPosts
                    posts={relatedPosts}
                    nowMs={feedNowMs}
                    onOpenPost={onOpenRelatedPost}
                    onOpenAuthor={() => {
                      if (openFeedAuthorProfile) {
                        openFeedAuthorProfile(detailPost, 'feeds');
                      } else {
                        setDetailPostId(null);
                        openPeerProfile(detailPost);
                      }
                    }}
                  />
                </>
              )}

              <div className="koma-post-divider" aria-hidden="true" />

              {/* Detail Comments Stream (Toss-style Sort + Nested Replies) */}
              <div ref={commentsSectionRef} className="px-5 pt-4 pb-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setCommentSort((prev) => (prev === 'popular' ? 'latest' : 'popular'))}
                    aria-label="コメントの並び替え"
                    className="koma-feed-sort-btn kn-press smooth-tap"
                  >
                    <span>{commentSort === 'popular' ? '人気順' : '新着順'}</span>
                    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" className="text-[var(--kn-text-muted)]">
                      <path d="M5.5 3v10m0-10L3.25 5.25M5.5 3l2.25 2.25M10.5 13V3m0 10l2.25-2.25M10.5 13l-2.25-2.25" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                  {detailPost.comments.length > 0 && (
                    <span className="text-[12px] font-semibold font-num tabular-nums text-[var(--kn-text-muted)]">
                      コメント {detailPost.comments.length}件
                    </span>
                  )}
                </div>
                <FeedCommentsThread
                  post={
                    blockedAuthorNames.size > 0
                      ? {
                          ...detailPost,
                          comments: detailPost.comments.filter((c) => !blockedAuthorNames.has(c.authorName.trim())),
                        }
                      : detailPost
                  }
                  myName={myName}
                  myDoodleIdx={myDoodleIdx}
                  myAvatarUrl={myAvatarUrl}
                  peerHints={feedPeerHints}
                  nowMs={feedNowMs}
                  sortMode={commentSort}
                  onReply={(commentId, parentId, authorName) => {
                    setReplyTargetComment({ postId: detailPost.id, commentId, parentId, authorName });
                    commentInputRef.current?.focus();
                  }}
                  onOpenAuthorProfile={openCommenterProfile}
                />
              </div>
            </div>

              {/* Toss-style bottom emoji strip + pill comment composer */}
            <CampusFeedCommentComposer
              postId={detailPost.id}
              inputRef={commentInputRef}
              draft={commentDraft}
              reply={replyTargetComment}
              myDoodleIdx={myDoodleIdx}
              myAvatarUrl={myAvatarUrl}
              onChange={setCommentDraft}
              onCancelReply={() => setReplyTargetComment(null)}
              onSend={(pid) => {
                handleAddComment(pid);
                window.setTimeout(() => scrollToComments('smooth', false), 140);
              }}
            />
          </div>
          </TabletFloatingWindow>
        </ModalPortal>
      )}
    </>
  );
}
