'use client';

import React from 'react';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { UserAvatar } from '@/components/UserAvatar';
import { CachedNativeImg, CachedNextImage } from '@/components/CachedImage';
import { prefetchPublicImages } from '@/lib/media/publicImageCache';
import { resolveKomaMemberAvatar as resolveFeedAvatar, type KomaAvatarPeerHint } from '@/components/koma/komaShared';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { formatInlineBodyPreviewText } from '@/lib/inlineBodyImages';
import type { CampusFeedPost, CampusIcebreakerRequest, PhotoFilterPreset } from '@/lib/campusFeed';
import type { KomaProfile } from '@/types/komanavi';

export function renderFeedPostText(caption: string) {
  const divider = caption.indexOf('\n\n');
  if (divider <= 0) return <>{caption}</>;
  const title = caption.slice(0, divider).trim();
  const body = caption.slice(divider + 2).trim();
  if (!title || title.length > 80 || !body) return <>{caption}</>;
  return <><strong className="block mb-1 text-[16px] font-bold leading-[1.5]">{title}</strong><span>{body}</span></>;
}

export const FILTER_CSS: Record<PhotoFilterPreset, string> = {
  none: '',
  mono: 'grayscale contrast-110',
  film: 'sepia-[.22] contrast-[1.04] brightness-[1.02]',
  vivid: 'saturate-125 contrast-105',
};


export function KomaEditorialVisual({
  post,
  slideIdx,
  edgeToEdge = false,
  onChangeSlide,
  onOpenFullscreen,
  onDoubleTapSave,
}: {
  post: CampusFeedPost;
  slideIdx: number;
  edgeToEdge?: boolean;
  onChangeSlide: (nextIdx: number) => void;
  onOpenFullscreen?: (index: number) => void;
  onDoubleTapSave: () => void;
}) {
  const photos = React.useMemo(
    () => (post.photoUrls && post.photoUrls.length > 0 ? post.photoUrls : post.photoUrl ? [post.photoUrl] : []),
    [post.photoUrls, post.photoUrl]
  );
  const filterCls = FILTER_CSS[post.filterPreset ?? 'none'];
  React.useEffect(() => {
    if (photos.length > 0) {
      prefetchPublicImages(photos, 8);
    }
  }, [photos]);
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const swipeRef = React.useRef<{
    active: boolean;
    locked: boolean;
    sx: number;
    sy: number;
    dx: number;
    t0: number;
    swiped: boolean;
    pointerId: number | null;
    source: 'touch' | 'pointer' | null;
  }>({ active: false, locked: false, sx: 0, sy: 0, dx: 0, t0: 0, swiped: false, pointerId: null, source: null });

  if (photos.length > 0) {
    const total = photos.length;
    const safeIdx = Math.max(0, Math.min(total - 1, slideIdx));

    const snapTrack = (targetIdx: number, animate = true, durationMs = 300) => {
      const track = trackRef.current;
      if (!track || total <= 1) return;
      const reduced = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
      track.style.transition = animate && !reduced ? `transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1)` : 'none';
      track.style.transform = `translate3d(${-targetIdx * (100 / total)}%, 0, 0)`;
    };

    const startSwipe = (x: number, y: number, pointerId: number | null, source: 'touch' | 'pointer') => {
      if (total <= 1) return;
      swipeRef.current = { active: true, locked: false, sx: x, sy: y, dx: 0, t0: Date.now(), swiped: false, pointerId, source };
    };

    const moveSwipe = (x: number, y: number, pointerId: number | null, source: 'touch' | 'pointer', stopProp: () => void) => {
      const st = swipeRef.current;
      if (!st.active || st.source !== source || (pointerId !== null && st.pointerId !== pointerId) || total <= 1) return;
      const rawDx = x - st.sx;
      const rawDy = y - st.sy;
      if (!st.locked) {
        if (Math.hypot(rawDx, rawDy) < 12) return;
        if (Math.abs(rawDx) > Math.abs(rawDy) * 1.5) {
          st.locked = true;
          st.swiped = true;
          st.sx = x;
          st.t0 = Date.now();
          stopProp();
        } else {
          st.active = false;
          return;
        }
      }
      stopProp();
      const dragDx = x - st.sx;
      const isEdge = (safeIdx === 0 && dragDx > 0) || (safeIdx === total - 1 && dragDx < 0);
      const damped = isEdge
        ? (dragDx < 0 ? -1 : 1) * Math.round(52 * (1 - Math.exp(-(Math.abs(dragDx) * 0.44) / 52)))
        : dragDx;
      st.dx = damped;
      const track = trackRef.current;
      if (track) {
        const boxW = track.parentElement?.clientWidth || 360;
        const pct = (damped / boxW) * (100 / total);
        track.style.transition = 'none';
        track.style.transform = `translate3d(${-safeIdx * (100 / total) + pct}%, 0, 0)`;
      }
    };

    const endSwipe = (pointerId: number | null, source: 'touch' | 'pointer') => {
      const st = swipeRef.current;
      if (!st.active || st.source !== source || (pointerId !== null && st.pointerId !== pointerId)) return;
      const wasLocked = st.locked;
      const dx = st.dx;
      const velocity = Math.abs(dx) / Math.max(1, Date.now() - st.t0);
      st.active = false;
      st.locked = false;
      st.pointerId = null;
      st.source = null;
      if (wasLocked) {
        const boxW = trackRef.current?.parentElement?.clientWidth || 360;
        const threshold = Math.max(40, boxW * 0.16);
        const fastFlick = Math.abs(dx) >= 20 && velocity >= 0.28;
        const snapMs = Math.round(Math.max(200, Math.min(320, 320 - Math.min(2.0, velocity) * 65)));
        if ((dx < -threshold || (dx < 0 && fastFlick)) && safeIdx < total - 1) {
          snapTrack(safeIdx + 1, true, snapMs);
          onChangeSlide(safeIdx + 1);
        } else if ((dx > threshold || (dx > 0 && fastFlick)) && safeIdx > 0) {
          snapTrack(safeIdx - 1, true, snapMs);
          onChangeSlide(safeIdx - 1);
        } else {
          snapTrack(safeIdx, true, snapMs);
        }
        window.setTimeout(() => {
          swipeRef.current.swiped = false;
        }, 70);
      } else {
        swipeRef.current.swiped = false;
      }
    };

    return (
      <div
        data-no-chapter-swipe={total > 1 ? 'strict' : undefined}
        style={total > 1 ? { touchAction: 'pan-y' } : undefined}
        onTouchStart={(e) => {
          if (e.touches.length === 1) startSwipe(e.touches[0].clientX, e.touches[0].clientY, null, 'touch');
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 1) {
            moveSwipe(e.touches[0].clientX, e.touches[0].clientY, null, 'touch', () => e.stopPropagation());
          }
        }}
        onTouchEnd={() => endSwipe(null, 'touch')}
        onTouchCancel={() => {
          swipeRef.current.active = false;
          swipeRef.current.locked = false;
          swipeRef.current.swiped = false;
          snapTrack(safeIdx, true);
        }}
        onPointerDown={(e) => {
          if (e.pointerType === 'touch' || e.button !== 0) return;
          startSwipe(e.clientX, e.clientY, e.pointerId, 'pointer');
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'touch') return;
          moveSwipe(e.clientX, e.clientY, e.pointerId, 'pointer', () => e.stopPropagation());
        }}
        onPointerUp={(e) => {
          if (e.pointerType === 'touch') return;
          endSwipe(e.pointerId, 'pointer');
        }}
        onPointerCancel={() => {
          swipeRef.current.active = false;
          swipeRef.current.locked = false;
          swipeRef.current.swiped = false;
          snapTrack(safeIdx, true);
        }}
        onClick={() => {
          if (swipeRef.current.swiped) {
            swipeRef.current.swiped = false;
            return;
          }
          onOpenFullscreen?.(safeIdx);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onDoubleTapSave();
        }}
        className={`relative w-full bg-surface-subtle overflow-hidden select-none cursor-zoom-in ${
          edgeToEdge ? '' : 'aspect-[4/3] rounded-xl'
        }`}
      >
        <div
          ref={trackRef}
          style={{
            width: `${total * 100}%`,
            transform: `translate3d(${-safeIdx * (100 / total)}%, 0, 0)`,
            transition: 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
            willChange: total > 1 ? 'transform' : undefined,
          }}
          className={`flex ${edgeToEdge ? 'items-center' : 'h-full'}`}
        >
          {photos.map((photoSrc, i) => (
            <div
              key={`${photoSrc}-${i}`}
              style={{ width: `${100 / total}%` }}
              className={`relative shrink-0 ${edgeToEdge ? 'flex items-center justify-center' : 'h-full'}`}
            >
              {edgeToEdge ? (
                <CachedNativeImg
                  src={photoSrc}
                  alt={post.caption.slice(0, 24) || 'キャンパス投稿'}
                  decoding="async"
                  className={`w-full h-auto max-h-[78dvh] object-contain pointer-events-none ${filterCls}`}
                />
              ) : (
                <CachedNextImage
                  src={photoSrc}
                  alt={post.caption.slice(0, 24) || 'キャンパス投稿'}
                  fill
                  sizes="(min-width: 640px) 430px, 100vw"
                  className={`object-cover transition-[filter,transform,opacity] pointer-events-none ${filterCls}`}
                />
              )}
            </div>
          ))}
        </div>
        {photos.length > 1 && (
          <>
            <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#191F28]/75 text-white font-num">
              {safeIdx + 1} / {photos.length}
            </span>
            {safeIdx > 0 && (
              <button
                type="button"
                aria-label="前の写真"
                onTouchStart={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeSlide(safeIdx - 1);
                }}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-[#FFFFFF]/90 text-ink-primary flex items-center justify-center shadow"
              >
                <CampusIcon name="chevronLeft" className="w-4 h-4" />
              </button>
            )}
            {safeIdx < photos.length - 1 && (
              <button
                type="button"
                aria-label="次の写真"
                onTouchStart={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeSlide(safeIdx + 1);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-[#FFFFFF]/90 text-ink-primary flex items-center justify-center shadow"
              >
                <CampusIcon name="chevronRight" className="w-4 h-4" />
              </button>
            )}
          </>
        )}
      </div>
    );
  }

  return null;
}

interface CampusInstagramPostItemProps {
  post: CampusFeedPost;
  absIdx: number;
  rowRef?: React.RefCallback<HTMLElement> | null;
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
  onOpenFullscreen: (post: CampusFeedPost, index: number) => void;
  onToggleBookmark: (postId: string) => void;
  onToggleLike: (postId: string) => void;
  onOpenComments: (postId: string) => void;
  onOpenTalkRequest: (authorId: string, authorName: string) => void;
  onSelectSpot: (spot: string) => void;
  onSelectTag: (tag: string) => void;
  onOpenLinkedGroup?: (groupId: string) => void;
}

export function CampusInstagramPostItem({
  post, absIdx, rowRef, userId, komaProfiles, myDoodleIdx, myAvatarUrl, myName,
  requests, slideIdx, feedPeerHints, feedNowMs, followingSet, postMenuId,
  onOpenPost, onOpenPeerProfile, onToggleFollowUser, onTogglePostMenu,
  onChangeSlide, onOpenFullscreen, onToggleBookmark, onToggleLike,
  onOpenComments, onOpenTalkRequest, onSelectSpot, onSelectTag, onOpenLinkedGroup,
}: CampusInstagramPostItemProps) {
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
    const curSlide = slideIdx;
    const hasPhotos = Boolean((post.photoUrls && post.photoUrls.length > 0) || post.photoUrl);
    const lastComment = post.comments.length > 0 ? post.comments[post.comments.length - 1] : null;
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
    const meta = [post.authorFaculty, post.authorYear].filter(Boolean).join(' ');
    const when = formatNoticeRelativeDate(post.createdAtIso || post.createdAt, { now: feedNowMs });

    return (
      <article
        key={post.id}
        ref={rowRef ?? undefined}
        className="komanavi-feed-item bg-[var(--kn-surface)] px-4 text-[var(--kn-text-primary)]"
      >
        <div className={absIdx > 0 ? 'border-t border-[var(--kn-border-subtle)] pt-3 pb-1' : 'pt-3 pb-1'}>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => onOpenPeerProfile(post)}
              aria-label={post.authorName + 'のプロフィール'}
              className="kn-press flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-left">
              <UserAvatar doodleIdx={displayAuthorDoodle} customPhotoUrl={displayAuthorAvatar} sizeClass="h-10 w-10 shrink-0" />
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-bold leading-5">{post.authorName}</span>
                <span className="mt-0.5 flex items-center gap-1 text-xs leading-4 text-[var(--kn-text-muted)]">
                  {meta && <span className="truncate">{meta}</span>}
                  {meta && <span aria-hidden="true">·</span>}
                  <span className="shrink-0">{when}</span>
                  {post.freePeriodLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="shrink-0 font-semibold text-[var(--kn-brand)]">
                        {post.freePeriodLabel}
                      </span>
                    </>
                  )}
                </span>
              </span>
            </button>
            {!isMine && post.authorId && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void onToggleFollowUser(post.authorId);
                }}
                className={`px-2.5 py-1 rounded-[12px] text-[11px] font-bold shrink-0 transition-colors smooth-tap ${
                  followingSet.has(post.authorId)
                    ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                    : 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                }`}
              >
                {followingSet.has(post.authorId) ? 'フォロー中' : 'フォロー'}
              </button>
            )}
            <button type="button" data-feed-menu aria-label="投稿メニュー" aria-expanded={postMenuId === post.id}
              onClick={onTogglePostMenu}
              className="kn-press -mx-2 flex h-11 w-10 shrink-0 items-center justify-center gap-[3px] text-[var(--kn-text-muted)]">
              {[0, 1, 2].map(i => <span key={i} className="h-[3px] w-[3px] rounded-full bg-current" />)}
            </button>
          </div>

          {hasPhotos && (
            <div className="mt-3">
              <KomaEditorialVisual
                post={post}
                slideIdx={curSlide}
                onChangeSlide={(next) => onChangeSlide(post.id, next)}
                onOpenFullscreen={(idx) => onOpenFullscreen(post, idx)}
                onDoubleTapSave={() => {
                  if (!post.bookmarked) onToggleBookmark(post.id);
                }}
              />
            </div>
          )}
          <button type="button" onClick={() => { if (!window.getSelection()?.toString()) openPost(); }}
            className={`kn-readable block w-full text-left whitespace-pre-wrap [overflow-wrap:anywhere] active:opacity-70 ${
              hasPhotos
                ? 'mt-2.5 text-[15px] leading-[1.6]'
                : 'mt-1.5 py-2.5 text-[16px] leading-[1.8] tracking-[-0.01em] text-[var(--kn-text-primary)]'
            }`}>
            <span className={hasPhotos ? 'line-clamp-4' : 'line-clamp-6'}>{renderFeedPostText(formatInlineBodyPreviewText(post.caption))}</span>
          </button>
          {(post.spotLabel || post.tags.length > 0) && (
            <div className="mt-1 flex flex-wrap gap-x-3 text-[12px] font-medium">
              {post.spotLabel && (
                <button type="button" className="kn-press inline-flex min-h-8 max-w-full items-center gap-1 text-[var(--kn-text-secondary)]"
                  onClick={() => { onSelectSpot(post.spotLabel!); }}>
                  <CampusIcon name="pin" className="h-4 w-4 shrink-0" />
                  <span className="truncate">{post.spotLabel}</span>
                </button>
              )}
              {post.tags.map(tag => (
                <button type="button" key={tag} className="kn-press min-h-8 max-w-full truncate text-[var(--kn-link)]"
                  onClick={() => { onSelectTag(tag); }}>#{tag}</button>
              ))}
            </div>
          )}
          {post.linkedGroupId && post.linkedGroupTitle && (
            <button type="button" onClick={() => onOpenLinkedGroup?.(post.linkedGroupId!)}
              className="kn-press mt-2 flex min-h-12 w-full items-center gap-2.5 rounded-xl bg-[var(--kn-surface-subtle)] px-3 py-2 text-left">
              <CampusIcon name="users" className="h-5 w-5 shrink-0 text-[var(--kn-link)]" />
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] font-semibold text-[var(--kn-brand)]">募集 · タップで参加</span>
                <span className="block truncate text-[13px] font-semibold text-[var(--kn-text-primary)]">{post.linkedGroupTitle}</span>
              </span>
              <CampusIcon name="chevronRight" className="h-4 w-4 shrink-0 text-[var(--kn-text-muted)]" />
            </button>
          )}
          <div className="mt-1 flex items-center gap-5 text-[13px] font-medium text-[var(--kn-text-secondary)]">
            <button
              type="button"
              aria-label="いいね"
              aria-pressed={Boolean(post.likedByMe)}
              onClick={() => onToggleLike(post.id)}
              className={`kn-press inline-flex h-11 items-center gap-1.5 ${
                post.likedByMe ? 'text-[var(--kn-link)] font-semibold' : ''
              }`}
            >
              <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none">
                <path
                  d="M7 10v11M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill={post.likedByMe ? 'currentColor' : 'none'}
                  fillOpacity={post.likedByMe ? 0.16 : 0}
                />
              </svg>
              <span>いいね</span>
              {(post.likeCount ?? 0) > 0 && <span className="font-num">{post.likeCount}</span>}
            </button>
            <button type="button" className="kn-press inline-flex h-11 items-center gap-1.5"
              onClick={() => onOpenComments(post.id)}>
              <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none">
                <path d="M12 3.6c5.5 0 9.35 3.45 9.35 8.1S17.5 19.8 12 19.8c-1.2 0-2.32-.15-3.36-.48L4.7 20.7c-.62.22-1.1-.24-.93-.88l.94-3.57a7.38 7.38 0 0 1-2.06-4.55c0-4.65 3.85-8.1 9.35-8.1Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/>
                <circle cx="9.5" cy="11.8" r="1.18" fill="currentColor"/><circle cx="14.5" cy="11.8" r="1.18" fill="currentColor"/>
              </svg>
              コメント{post.comments.length > 0 && <span className="font-num">{post.comments.length}</span>}
            </button>
            {!isMine && FIRST_RELEASE_FEATURE_FLAGS.enableKomaPersonalRequests && (
              <button type="button" disabled={Boolean(pendingReq)}
                className="kn-press inline-flex h-11 items-center gap-1.5 disabled:text-[var(--kn-text-muted)]"
                onClick={() => onOpenTalkRequest(post.authorId, post.authorName)}>
                <CampusIcon name={pendingReq ? 'check' : 'plane'} className="h-[18px] w-[18px]" />
                {pendingReq ? 'リクエスト済' : 'トーク'}
              </button>
            )}
            <button type="button" aria-label="保存" aria-pressed={Boolean(post.bookmarked)}
              onClick={() => onToggleBookmark(post.id)}
              className="kn-press -mr-2 ml-auto grid h-11 w-10 place-items-center aria-pressed:text-[var(--kn-link)]">
              <CampusIcon name={post.bookmarked ? 'saved' : 'bookmark'} className="h-5 w-5" />
            </button>
          </div>
          {lastComment && lastCommentAv && (
            <button type="button" onClick={openPost}
              className="kn-press mb-1 flex min-h-9 w-full items-center gap-2 text-left text-[13px] text-[var(--kn-text-secondary)]">
              <UserAvatar doodleIdx={lastCommentAv.doodleIdx} customPhotoUrl={lastCommentAv.photoUrl} sizeClass="h-6 w-6 shrink-0" />
              <span className="max-w-[30%] truncate font-semibold">{lastComment.authorName}</span>
              <span className="min-w-0 flex-1 truncate">{lastComment.text}</span>
              <CampusIcon name="chevronRight" className="h-3.5 w-3.5 shrink-0 text-[var(--kn-text-muted)]" />
            </button>
          )}
        </div>
      </article>
    );
}
