'use client';

import type { HomeBoardChapter } from '@/components/HomeBoardChapter';
import type { ComponentProps } from 'react';
import type { BoardPostImage, PostComment, PostGuideCta, PostItem } from '@/types/komanavi';
import { AppIcon } from '@/components/AppIcon';
import { OfficialGuideRichContent } from '@/components/board/OfficialGuideRichContent';
import { trackGuideEvent } from '@/lib/guide/guideAnalytics';
import { selectRelatedGuides } from '@/lib/guide/guideLocalState';
import {
  getDefaultOfficialGuideCtas,
  getOfficialPostBadgeLabel,
  isOfficialProtectedPost,
} from '@/lib/campusGuidePosts';
import { BOARD_MAX_EMBED_LINKS } from '@/lib/boardMedia';
import { BoardDetailImageGallery, BoardExternalEmbedList } from '@/components/BoardMediaComponents';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { selectPopularComments } from '@/data/constants';
import { InlineRichBody } from '@/components/InlineRichBody';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { formatCoordsSummary, formatFleaPriceLabel, parseFleaSpotValue } from '@/lib/fleaMeetupSpot';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass } from '@/lib/useSwipeToClose';
import { isGuestWritableBoardName } from '@/lib/guestBoardService';
import { normalizeFleaPostStatus } from '@/lib/boardPostMeta';
import { parseInlineBodySegments } from '@/lib/inlineBodyImages';

type BoardPostDetailOverlayValues = {
  activePost: PostItem | null;
  props: ComponentProps<typeof HomeBoardChapter>;
  [key: string]: any;
};

export function BoardPostDetailOverlay({
  values,
  inline = false,
}: {
  values: BoardPostDetailOverlayValues;
  inline?: boolean;
}) {
  const {
    COMMENTS_PER_PAGE,
    activePost,
    allStarterGuidePosts,
    blockedSet,
    commentInput,
    commentInputRef,
    commentPage,
    fleaDmOpeningId,
    liveNowMs,
    myCommentsOnly,
    openBoardRoom,
    openGuideComposeBoard,
    postSheet,
    props,
    rankBadge,
    replyToLabel,
    requireAuthForGuest,
    setActiveCourseTagFilter,
    setCardActionMenuId,
    setCommentInput,
    setCommentPage,
    setDetailPostId,
    setFleaDmOpeningId,
    setHotPage,
    setLightboxState,
    setMyCommentsOnly,
    setPendingConfirm,
    setReplyToLabel,
    setViewingFleaSpot,
  } = values;
  return (
    <>
      {/* Post Detail Sheet — Clean Native Community Layout */}
      {activePost && !activePost.blinded && (() => {
        const detailPanel = (
          <div
            ref={inline ? undefined : postSheet.sheetRef}
            {...(inline ? {} : postSheet.bodyHandlers)}
            className={
              inline
                ? 'relative flex flex-col w-full h-full min-h-0 bg-[var(--kn-surface)] text-[var(--kn-text-primary)] overflow-hidden'
                : `${getExpandableSheetFrameClass(postSheet.isFullscreen, postSheet.hasSheetInteracted, 'h-[78dvh]')}${
                    postSheet.hasSheetInteracted ? '' : ' kn-post-sheet-in'
                  } bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
                    postSheet.isFullscreen ? '' : 'rounded-t-[24px]'
                  }`
            }
          >
            {/* Clean Navigation Header */}
            <div
              ref={inline ? undefined : postSheet.headerDragZoneRef}
              {...(inline ? {} : postSheet.headerHandlers)}
              className={
                inline
                  ? 'pt-3 pb-2.5 px-5 border-b border-[var(--kn-border-subtle)] shrink-0 select-none bg-[var(--kn-surface)]'
                  : 'pt-1.5 pb-2.5 px-4 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none'
              }
            >
              {!inline && <SheetGrabberBar grabberProps={postSheet.grabberProps} isFullscreen={postSheet.isFullscreen} />}
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = activePost.board;
                    setDetailPostId(null);
                    openBoardRoom(target);
                  }}
                  className="inline-flex items-center gap-0.5 text-[14px] font-bold text-[var(--kn-text-primary)] hover:text-[var(--kn-brand)] transition-colors min-w-0 smooth-tap"
                >
                  <span className="truncate">{activePost.board}</span>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                </button>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    aria-label="投稿メニュー"
                    onClick={() => setCardActionMenuId(activePost.id)}
                    className="w-9 h-9 rounded-full text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center transition-colors smooth-tap"
                  >
                    <span className="text-[18px] leading-none font-bold">⋮</span>
                  </button>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={() => (inline ? setDetailPostId(null) : postSheet.animateClose())}
                    className="w-9 h-9 rounded-full text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center transition-colors smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            <div ref={inline ? undefined : postSheet.scrollRef} data-board-detail-scroll="true" className="flex-1 overflow-y-auto no-scrollbar">
                {/* Article Section */}
                <article
                  className={
                    `${inline
                      ? 'mx-auto w-full min-w-0 max-w-[760px] px-6 lg:px-8 pb-8 pt-6'
                      : activePost.guideRich
                        ? 'w-full min-w-0 px-4 pb-8 pt-5 sm:px-6'
                        : 'px-5 pt-4 pb-3.5'} kn-post-stagger-1`
                  }
                >
                  {/* Author Meta Row + Optional Flea Status Indicator */}
                  {(() => {
                    const isOfficial = isOfficialProtectedPost(activePost);
                    const officialBadge = getOfficialPostBadgeLabel(activePost);
                    const officialBadgeClass =
                      officialBadge === '学校紹介'
                        ? 'bg-[#E8F8F0] text-[#027648]'
                        : officialBadge === '運営お知らせ'
                          ? 'bg-[#FFF3E8] text-[#C2410C]'
                          : 'bg-[#E8F3FF] text-[#1D4ED8]';
                    const cleanRank = !isOfficial && (activePost.authorRankBadge || activePost.isMine)
                      ? (activePost.isMine ? rankBadge.communityLabel : (activePost.authorRankBadge ?? ''))
                          .replace(/\s*·?\s*学内上位\s*[\d.]+%/g, '')
                          .replace(/\s*·?\s*上位\s*[\d.]+%/g, '')
                          .trim()
                      : '';
                    const isFleaBoard = activePost.board === 'フリマ・譲ります';
                    const detailFleaStatus = isFleaBoard ? normalizeFleaPostStatus(activePost.fleaStatus) : null;
                    const statusDotClass =
                      detailFleaStatus === '取引完了'
                        ? 'bg-[#8B95A1]'
                        : detailFleaStatus === '取引中'
                          ? 'bg-[#E45600]'
                          : 'bg-[#2563EB]';
                    const statusBadgeClass =
                      detailFleaStatus === '取引完了'
                        ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)]'
                        : detailFleaStatus === '取引中'
                          ? 'bg-[#FFF3E8] text-[#E45600]'
                          : 'bg-[#E8F3FF] text-[#2563EB]';

                    return (
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {isOfficial ? (
                            <div className="w-8 h-8 rounded-full overflow-hidden border border-[var(--kn-border-subtle)] bg-white flex items-center justify-center shrink-0">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src="/assets/icons/icon-192.webp"
                                alt="コマナビ"
                                width={32}
                                height={32}
                                className="w-full h-full object-cover"
                              />
                            </div>
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] flex items-center justify-center shrink-0">
                              <AppIcon name="user" className="w-4 h-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                              <span className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">
                                {activePost.anon ? '匿名' : activePost.author}
                              </span>
                              {officialBadge && (
                                <span
                                  data-official-badge={officialBadge}
                                  className={`px-1.5 py-0.5 rounded-[6px] text-[10px] font-bold leading-tight shrink-0 ${officialBadgeClass}`}
                                >
                                  {officialBadge}
                                </span>
                              )}
                              {activePost.isMine && (
                                <span className="text-[11px] font-bold text-[#2563EB] shrink-0">主</span>
                              )}
                              {cleanRank && (
                                <span className="text-[11px] font-medium text-[var(--kn-text-muted)] truncate">
                                  · {cleanRank}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-num text-[var(--kn-text-muted)] leading-tight mt-0.5">
                              {activePost.isAutoGuide
                                ? 'キャンパス公式ガイド'
                                : formatNoticeRelativeDate(activePost.createdAtIso || activePost.time, { now: liveNowMs })}
                            </div>
                          </div>
                        </div>

                        {detailFleaStatus && (
                          activePost.isMine && FIRST_RELEASE_FEATURE_FLAGS.enableFleaMarket ? (
                            <button
                              type="button"
                              onClick={() => props.onCycleFleaStatus?.(activePost.id)}
                              className={`inline-flex items-center gap-1.5 text-[12px] font-semibold shrink-0 py-1 px-2.5 rounded-full transition-colors smooth-tap ${statusBadgeClass}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotClass}`} />
                              <span>{detailFleaStatus}</span>
                              <AppIcon name="chevronRight" className="w-3 h-3 opacity-60" />
                            </button>
                          ) : (
                            <span className={`inline-flex items-center gap-1.5 text-[12px] font-semibold shrink-0 py-1 px-2.5 rounded-full ${statusBadgeClass}`}>
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotClass}`} />
                              <span>{detailFleaStatus}</span>
                            </span>
                          )
                        )}
                      </div>
                    );
                  })()}

                  {/* Post Title & Body — Uninterrupted Hierarchy */}
                  {!activePost.guideRich && (
                    <h2 className="mt-4 break-words text-[19px] font-bold leading-[1.38] tracking-[-0.015em] text-[var(--kn-text-primary)]">
                      {activePost.title}
                    </h2>
                  )}

                  {activePost.board === 'フリマ・譲ります' && (() => {
                    const detailMeta = parseFleaSpotValue(
                      activePost.fleaSpot,
                      activePost.fleaSpotCoords?.lat,
                      activePost.fleaSpotCoords?.lng,
                      activePost.fleaPrice
                    );
                    const detailPrice = activePost.fleaPrice ?? detailMeta.price;
                    const priceText = formatFleaPriceLabel(detailPrice, { detail: true });
                    if (!priceText) return null;
                    return (
                      <div
                        className={`mt-2 font-num text-[20px] font-extrabold tracking-[-0.02em] ${
                          detailPrice === 0 ? 'text-[#027648]' : 'text-[var(--kn-text-primary)]'
                        }`}
                      >
                        {priceText}
                      </div>
                    );
                  })()}

                  {activePost.guideRich ? (
                    <OfficialGuideRichContent
                      key={activePost.id}
                      postId={activePost.id}
                      title={activePost.title}
                      guideRich={activePost.guideRich}
                      relatedGuides={selectRelatedGuides<PostItem>(
                        Array.isArray(allStarterGuidePosts) ? allStarterGuidePosts : [],
                        activePost.id,
                        2
                      ).map((guide) => ({
                        id: guide.id,
                        title: guide.title,
                        categoryLabel: guide.guideRich?.categoryLabel,
                        readingTimeLabel: guide.guideRich?.readingTimeLabel,
                      }))}
                      onSelectRelatedGuide={(nextGuideId) => {
                        setDetailPostId(nextGuideId);
                        if (!inline && postSheet?.scrollRef?.current) {
                          postSheet.scrollRef.current.scrollTop = 0;
                        } else if (typeof document !== 'undefined') {
                          const scroller = document.querySelector<HTMLElement>('[data-board-detail-scroll="true"]');
                          if (scroller) scroller.scrollTop = 0;
                        }
                      }}
                      onOpenLightbox={(imgs, idx) =>
                        setLightboxState({ images: imgs, index: idx })
                      }
                    />
                  ) : (() => {
                    const { trailingImages } = parseInlineBodySegments(activePost.body, activePost.images);
                    return (
                      <>
                        <div className="mt-2.5">
                          <InlineRichBody
                            text={activePost.body}
                            images={activePost.images}
                            onSelectImage={(idx) =>
                              setLightboxState({ images: activePost.images ?? [], index: idx })
                            }
                          />
                        </div>

                        {activePost.courseTag && (
                          <div className="mt-3 flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => {
                                const tag = activePost.courseTag!;
                                setDetailPostId(null);
                                setActiveCourseTagFilter(tag);
                                setHotPage(1);
                              }}
                              className="inline-flex items-center text-[13px] font-medium text-[#2563EB] hover:underline leading-tight smooth-tap"
                            >
                              #{activePost.courseTag}
                            </button>
                          </div>
                        )}

                        {trailingImages.length > 0 && (
                          <BoardDetailImageGallery
                            images={trailingImages.map((entry: { item: BoardPostImage }) => entry.item)}
                            onOpenLightbox={(tIdx) =>
                              setLightboxState({
                                images: activePost.images ?? [],
                                index: trailingImages[tIdx]?.imageIndex ?? 0,
                              })
                            }
                          />
                        )}
                      </>
                    );
                  })()}
                  {!activePost.guideRich && (
                    <BoardExternalEmbedList
                      embedUrl={activePost.embedUrl}
                      body={activePost.body}
                      maxCount={BOARD_MAX_EMBED_LINKS}
                    />
                  )}

                  {/* Official Guide Internal Action CTAs (Timetable Search / First Post / Board / Official Links) */}
                  {isOfficialProtectedPost(activePost) && (() => {
                    const ctas: PostGuideCta[] =
                      activePost.guideCtas && activePost.guideCtas.length > 0
                        ? activePost.guideCtas
                        : getDefaultOfficialGuideCtas(props.uni);
                    if (ctas.length === 0) return null;
                    const handleGuideCtaClick = (cta: PostGuideCta) => {
                      trackGuideEvent('guide_cta_click', {
                        category: activePost.guideRich?.categoryLabel,
                        actionId: cta.id,
                      });
                      if (cta.kind === 'course_search') {
                        setDetailPostId(null);
                        props.onOpenCourseSearch?.(cta.searchQuery);
                        return;
                      }
                      if (cta.kind === 'compose_board') {
                        setDetailPostId(null);
                        openGuideComposeBoard?.(cta.targetBoard || '新入生板');
                        return;
                      }
                      if (cta.kind === 'open_board') {
                        setDetailPostId(null);
                        openBoardRoom(cta.targetBoard || '何でも板');
                        return;
                      }
                      if (cta.kind === 'external_url' && cta.url && /^https?:\/\//i.test(cta.url)) {
                        window.open(cta.url, '_blank', 'noopener,noreferrer');
                      }
                    };
                    return (
                      <div
                        data-official-guide-ctas="true"
                        className="mt-8 space-y-3 rounded-[16px] border border-[var(--kn-border-subtle)] bg-[var(--kn-surface-subtle)] p-3.5 sm:p-5"
                      >
                        <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                          関連機能
                        </div>
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          {ctas.map((cta) => (
                            <button
                              key={cta.id}
                              type="button"
                              onClick={() => handleGuideCtaClick(cta)}
                              className={`kn-press flex min-h-[44px] min-w-0 items-center justify-between gap-2 rounded-[12px] px-3 py-2.5 text-left text-[13px] font-bold leading-relaxed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--kn-brand)] ${
                                cta.primary
                                  ? 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
                                  : 'bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] border border-[var(--kn-border-subtle)]'
                              }`}
                            >
                              <span className="min-w-0 [overflow-wrap:anywhere]">{cta.label}</span>
                              <AppIcon name="chevronRight" className="w-3.5 h-3.5 opacity-80 shrink-0" />
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Flea Meetup Location & Seller DM — Clean Interactive Row Below Content */}
                  {activePost.board === 'フリマ・譲ります' && (() => {
                    const detailFleaStatus = normalizeFleaPostStatus(activePost.fleaStatus);
                    const detailSpot = parseFleaSpotValue(
                      activePost.fleaSpot,
                      activePost.fleaSpotCoords?.lat,
                      activePost.fleaSpotCoords?.lng
                    );
                    const isFleaCompleted = detailFleaStatus === '取引完了';
                    return (
                      <div className="mt-4 space-y-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            setViewingFleaSpot({ label: detailSpot.label, coords: detailSpot.coords })
                          }
                          className="w-full py-3 px-3.5 rounded-[14px] border border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-3 text-left transition-colors smooth-tap"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-8 h-8 rounded-[10px] bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0">
                              <AppIcon name="pinOutline" className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-[11px] font-medium text-[var(--kn-text-muted)] leading-tight">
                                手渡し希望場所
                              </div>
                              <div className="mt-0.5 text-[14px] font-bold text-[var(--kn-text-primary)] truncate">
                                {detailSpot.label}
                              </div>
                              {detailSpot.coords && (
                                <div className="text-[11px] font-num text-[var(--kn-text-muted)] mt-0.5 truncate">
                                  {formatCoordsSummary(detailSpot.coords)}
                                </div>
                              )}
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-[var(--kn-text-secondary)] shrink-0">
                            <span>地図</span>
                            <AppIcon name="chevronRight" className="w-3.5 h-3.5 text-[var(--kn-text-muted)]" />
                          </span>
                        </button>
                        {!activePost.isMine && props.onMessageFleaSeller && (
                          <button
                            type="button"
                            disabled={isFleaCompleted || fleaDmOpeningId === activePost.id}
                            onClick={() => {
                              if (
                                requireAuthForGuest(
                                  '出品者へのメッセージには在学生認証が必要です。',
                                  '在学生認証が必要です'
                                )
                              ) {
                                return;
                              }
                              setFleaDmOpeningId(activePost.id);
                              void Promise.resolve(props.onMessageFleaSeller?.(activePost))
                                .then((opened) => {
                                  if (opened !== false) setDetailPostId(null);
                                })
                                .finally(() => {
                                  setFleaDmOpeningId((cur: string | null) => (cur === activePost.id ? null : cur));
                                });
                            }}
                            className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-[14px] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors smooth-tap ${
                              isFleaCompleted
                                ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] cursor-not-allowed'
                                : 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] disabled:opacity-60'
                            }`}
                          >
                            <AppIcon name="messageOutline" className="w-4 h-4 shrink-0" />
                            <span>
                              {isFleaCompleted
                                ? '取引完了済み'
                                : fleaDmOpeningId === activePost.id
                                  ? 'チャットを準備中...'
                                  : '出品者にメッセージする'}
                            </span>
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  {/* Balanced Engagement Bar (Destructive actions live in top-right ⋮ menu) */}
                  {!activePost.isAutoGuide && (
                  <div className="mt-5 pt-3 border-t border-[var(--kn-border-subtle)] flex items-center gap-5">
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          requireAuthForGuest(
                            'いいね・コメントには在学生認証が必要です。',
                            '在学生認証が必要です'
                          )
                        ) {
                          return;
                        }
                        props.onTogglePostLike(activePost.id);
                      }}
                      className={`inline-flex items-center gap-1.5 py-1 text-[13px] transition-colors smooth-tap ${
                        activePost.liked
                          ? 'text-[#F04452] font-bold'
                          : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] font-medium'
                      }`}
                    >
                      <AppIcon
                        name={activePost.liked ? 'heartFilled' : 'heart'}
                        className={`w-4 h-4 shrink-0 ${
                          activePost.liked ? 'text-[#F04452]' : 'text-[var(--kn-text-secondary)]'
                        }`}
                      />
                      <span>
                        共感{activePost.likes > 0 ? <span className="font-num ml-1">{activePost.likes}</span> : null}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => commentInputRef.current?.focus()}
                      className="inline-flex items-center gap-1.5 py-1 text-[13px] font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] transition-colors smooth-tap"
                    >
                      <AppIcon name="messageOutline" className="w-4 h-4 shrink-0 text-[var(--kn-text-secondary)]" />
                      <span>
                        コメント{(activePost.comments ?? []).length > 0 ? <span className="font-num ml-1">{(activePost.comments ?? []).length}</span> : null}
                      </span>
                    </button>
                  </div>
                  )}
                </article>

                {/* Structural Section Divider */}
                {!activePost.isAutoGuide && <div className="h-2 bg-[var(--kn-bg)]" />}

                {/* Comments: Upvote/Downvote, Top 4 Popular Comments Pinned, 30 Comments/Page Pagination */}
                {activePost.isAutoGuide ? null : (() => {
                  const unblockedComments = (activePost.comments ?? []).filter((c) => {
                    if (!c.isMine && !c.anonNum && c.author && c.author !== '匿名' && blockedSet.has(c.author)) {
                      return false;
                    }
                    const cid = (c as { authorId?: string }).authorId;
                    if (!c.isMine && cid && blockedSet.has(cid)) {
                      return false;
                    }
                    return true;
                  });
                  return (
                    <section className={inline ? 'mx-auto w-full max-w-[760px] px-6 lg:px-8 pt-5 pb-8' : 'px-5 pt-4 pb-6'}>
                      <div className="flex items-center justify-between gap-2 pb-2">
                        <span className="text-[13px] font-bold text-[var(--kn-text-primary)] font-num">
                          コメント {unblockedComments.length}
                        </span>
                        {unblockedComments.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setMyCommentsOnly((v: boolean) => !v)}
                            className={`text-[12px] transition-colors smooth-tap ${
                              myCommentsOnly
                                ? 'text-[#2563EB] font-bold'
                                : 'text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] font-medium'
                            }`}
                          >
                            {myCommentsOnly ? 'すべて表示' : '自分のコメントのみ'}
                          </button>
                        )}
                      </div>

                      {unblockedComments.length === 0 ? (
                        <div className="py-12 flex flex-col items-center justify-center text-center gap-1.5">
                          <AppIcon name="messageOutline" className="w-5 h-5 text-[var(--kn-text-muted)] opacity-50 mb-0.5" />
                          <p className="text-[13px] font-medium text-[var(--kn-text-secondary)]">
                            まだコメントはありません
                          </p>
                        </div>
                      ) : (
                        (() => {
                          const filteredComments = unblockedComments.filter((c: PostComment) => {
                            if (!myCommentsOnly) return true;
                            if (c.isMine) return true;
                            if (activePost.isMine && c.isOp) return true;
                            if (activePost.myAnonIndex && c.anonNum === activePost.myAnonIndex) return true;
                            return false;
                          });

                          const topPopularComments: PostComment[] = !myCommentsOnly
                            ? selectPopularComments({ ...activePost, comments: unblockedComments }, 4)
                            : [];

                          const totalPages = Math.max(1, Math.ceil(filteredComments.length / COMMENTS_PER_PAGE));
                          const safePage = Math.min(commentPage, totalPages);
                          const pagedComments = filteredComments.slice(
                            (safePage - 1) * COMMENTS_PER_PAGE,
                            safePage * COMMENTS_PER_PAGE
                          );

                          const renderCommentRow = (c: PostComment, isPinnedBest: boolean) => {
                            const displayAuthor = c.isOp ? '匿名' : c.anonNum ? `匿名${c.anonNum}` : c.author;
                            const canDeleteComment = Boolean(
                              props.onDeleteComment && (c.isMine || (activePost.isMine && c.isOp))
                            );
                            const upCnt = c.upvotes ?? 0;
                            const downCnt = c.downvotes ?? 0;
                            const isReply = !isPinnedBest && Boolean(c.replyToLabel);
                            return (
                              <div
                                key={`${isPinnedBest ? 'best_' : ''}${c.id}`}
                                className={`py-3.5 ${
                                  isReply ? 'pl-4 border-l-2 border-[var(--kn-border-subtle)] ml-2' : ''
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 flex-wrap min-w-0 text-[12px]">
                                    {isPinnedBest && (
                                      <span className="text-[11px] font-bold text-[#2563EB]">
                                        人気
                                      </span>
                                    )}
                                    <span className="font-bold text-[var(--kn-text-primary)]">{displayAuthor}</span>
                                    {c.isOp && (
                                      <span className="text-[11px] font-bold text-[#2563EB]">
                                        主
                                      </span>
                                    )}
                                    {c.authorRankBadge && (
                                      <span className="text-[11px] font-medium text-[var(--kn-text-muted)]">
                                        · {c.authorRankBadge}
                                      </span>
                                    )}
                                    <span className="text-[11px] font-num text-[var(--kn-text-muted)]">
                                      · {formatNoticeRelativeDate(c.createdAtIso || c.time, { now: liveNowMs })}
                                    </span>
                                  </div>
                                  {canDeleteComment && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPendingConfirm({
                                          title: 'このコメントを削除しますか？',
                                          message: 'あなたが投稿したコメントを削除します。',
                                          confirmLabel: '削除する',
                                          danger: true,
                                          onConfirm: () => {
                                            setPendingConfirm(null);
                                            props.onDeleteComment?.(activePost.id, c.id);
                                          },
                                        })
                                      }
                                      className="text-[11px] font-medium text-[var(--kn-text-muted)] hover:text-[#F04452] shrink-0 smooth-tap"
                                    >
                                      削除
                                    </button>
                                  )}
                                </div>
                                <p className="mt-1.5 text-[14px] text-[var(--kn-text-primary)] leading-[1.6] break-words">
                                  {c.replyToLabel && (
                                    <span className="font-semibold text-[#2563EB] mr-1.5">@{c.replyToLabel}</span>
                                  )}
                                  {c.text}
                                </p>
                                <div className="mt-2 flex items-center gap-4 text-[11px] font-num">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (
                                        requireAuthForGuest(
                                          'コメント機能には在学生認証が必要です。',
                                          '在学生認証が必要です'
                                        )
                                      ) {
                                        return;
                                      }
                                      props.onVoteComment?.(activePost.id, c.id, 'up');
                                    }}
                                    className={`inline-flex items-center gap-1 transition-colors smooth-tap ${
                                      c.myVote === 'up'
                                        ? 'text-[#2563EB] font-bold'
                                        : 'text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] font-medium'
                                    }`}
                                  >
                                    <AppIcon name="thumbsUp" className="w-3.5 h-3.5" />
                                    {upCnt > 0 && <span>{upCnt}</span>}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (
                                        requireAuthForGuest(
                                          'コメント機能には在学生認証が必要です。',
                                          '在学生認証が必要です'
                                        )
                                      ) {
                                        return;
                                      }
                                      props.onVoteComment?.(activePost.id, c.id, 'down');
                                    }}
                                    className={`inline-flex items-center gap-1 transition-colors smooth-tap ${
                                      c.myVote === 'down'
                                        ? 'text-[var(--kn-text-primary)] font-bold'
                                        : 'text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] font-medium'
                                    }`}
                                  >
                                    <AppIcon name="thumbsDown" className="w-3.5 h-3.5" />
                                    {downCnt > 0 && <span>{downCnt}</span>}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (
                                        requireAuthForGuest(
                                          'コメントするには在学生認証（.ac.jp）が必要です。',
                                          '在学生認証が必要です'
                                        )
                                      ) {
                                        return;
                                      }
                                      setReplyToLabel(c.isOp ? '主' : displayAuthor);
                                      commentInputRef.current?.focus();
                                    }}
                                    className="font-medium text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] transition-colors smooth-tap"
                                  >
                                    返信
                                  </button>
                                </div>
                              </div>
                            );
                          };

                          return (
                            <div>
                              {topPopularComments.length > 0 && (
                                <div className="mb-2 rounded-[14px] bg-[var(--kn-surface-subtle)] px-3.5 py-1 divide-y divide-[var(--kn-border-subtle)]">
                                  {topPopularComments.map((bc) => renderCommentRow(bc, true))}
                                </div>
                              )}

                              {filteredComments.length === 0 ? (
                                <div className="py-10 text-center text-[13px] text-[var(--kn-text-muted)]">
                                  自分のコメントはまだありません
                                </div>
                              ) : (
                                <div className="divide-y divide-[var(--kn-border-subtle)]">
                                  {pagedComments.map((c: PostComment) => renderCommentRow(c, false))}
                                </div>
                              )}

                              {totalPages > 1 && (
                                <div className="pt-4 flex items-center justify-center gap-3 font-num text-[12px]">
                                  <button
                                    type="button"
                                    disabled={safePage <= 1}
                                    onClick={() => setCommentPage((p: number) => Math.max(1, p - 1))}
                                    className="px-3 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] font-semibold text-[var(--kn-text-primary)] disabled:opacity-35 smooth-tap"
                                  >
                                    ‹ 前へ
                                  </button>
                                  <span className="font-semibold text-[var(--kn-text-secondary)]">
                                    {safePage} / {totalPages}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={safePage >= totalPages}
                                    onClick={() => setCommentPage((p: number) => Math.min(totalPages, p + 1))}
                                    className="px-3 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] font-semibold text-[var(--kn-text-primary)] disabled:opacity-35 smooth-tap"
                                  >
                                    次へ ›
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })()
                      )}
                    </section>
                  );
                })()}
              </div>

              {/* Clean Native Comment Composer */}
              {!activePost.isAutoGuide && (
              <div className="border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shrink-0 safe-sheet-pb">
                {replyToLabel && (
                  <div className="px-4 pt-2 flex items-center justify-between text-[12px] text-[var(--kn-text-secondary)] font-medium">
                    <span>@{replyToLabel} に返信中</span>
                    <button
                      type="button"
                      onClick={() => setReplyToLabel(null)}
                      className="text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)]"
                    >
                      解除
                    </button>
                  </div>
                )}
                <div className="px-4 pt-2.5 flex items-center gap-2">
                  <input
                    ref={commentInputRef}
                    type="text"
                    readOnly={Boolean(props.isGuest || props.provisionalReadOnly)}
                    value={props.isGuest ? '' : commentInput}
                    onClick={() => {
                      if (!props.isGuest && props.provisionalReadOnly) {
                        props.onOpenAcJpUpgrade?.(
                          '仮登録の期限が過ぎたため閲覧専用となっています。大学メール（.ac.jp）を連携して本認証を完了してください。'
                        );
                        return;
                      }
                      if (props.isGuest) {
                        requireAuthForGuest(
                          'コメントするには在学生認証（.ac.jp）が必要です。',
                          '在学生認証が必要です'
                        );
                      }
                    }}
                    onChange={(e) => {
                      if (props.isGuest) return;
                      setCommentInput(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && commentInput.trim()) {
                        if (props.isGuest && !isGuestWritableBoardName(activePost.board)) {
                          props.onRequireAuthGate?.(
                            'コメントするには在学生認証（.ac.jp）が必要です。',
                            '在学生認証が必要です'
                          );
                          return;
                        }
                        props.onAddComment(activePost.id, commentInput.trim(), replyToLabel ?? undefined);
                        setCommentInput('');
                        setReplyToLabel(null);
                      }
                    }}
                    placeholder={
                      props.isGuest
                        ? 'コメントには在学生認証が必要です'
                        : activePost.isMine
                          ? '返信を入力'
                          : 'コメントを入力'
                    }
                    className={`flex-1 min-w-0 rounded-full bg-[var(--kn-surface-subtle)] px-4 py-2.5 text-[14px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none focus:ring-1 focus:ring-[var(--kn-border-strong)] ${
                      props.isGuest ? 'cursor-pointer' : ''
                    }`}
                  />
                  <button
                    type="button"
                    disabled={!props.isGuest && !commentInput.trim()}
                    onClick={() => {
                      if (props.isGuest && !isGuestWritableBoardName(activePost.board)) {
                        props.onRequireAuthGate?.(
                          'コメントするには在学生認証（.ac.jp）が必要です。',
                          '在学生認証が必要です'
                        );
                        return;
                      }
                      if (!commentInput.trim()) return;
                      props.onAddComment(activePost.id, commentInput.trim(), replyToLabel ?? undefined);
                      setCommentInput('');
                      setReplyToLabel(null);
                    }}
                    className={`px-4 py-2.5 rounded-full text-[13px] font-bold shrink-0 transition-colors smooth-tap ${
                      !props.isGuest && commentInput.trim()
                        ? 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
                        : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] cursor-default'
                    }`}
                  >
                    送信
                  </button>
                </div>
              </div>
              )}
            </div>
        );
        if (inline) return detailPanel;
        return (
          <ModalPortal>
            <div ref={postSheet.overlayRef} className={getExpandableSheetOverlayClass(postSheet.isFullscreen, 'z-50')}>
              <div onClick={postSheet.animateClose} className="absolute inset-0 bg-[#191F28]/35 kn-post-scrim-in" />
              {detailPanel}
            </div>
          </ModalPortal>
        );
      })()}
    </>
  );
}
