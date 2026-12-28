'use client';

import React from 'react';
import { AdMobBannerPreview } from '@/components/AdMobBannerPreview';
import { AppIcon } from '@/components/AppIcon';
import { BoardExternalEmbedList, BoardFeedMediaStrip } from '@/components/BoardMediaComponents';
import { OfficialGuideCardHero } from '@/components/board/OfficialGuideRichContent';
import { getEffectivePostViews } from '@/data/constants';
import { getOfficialPostBadgeLabel } from '@/lib/campusGuideLogic';
import { formatFleaPriceLabel, parseFleaSpotValue, type FleaSpotCoords } from '@/lib/fleaMeetupSpot';
import { hapticLight } from '@/lib/haptics';
import { getMiniBoardRole, type MiniBoardMetaRecord } from '@/lib/miniBoardSystem';
import { triggerLightHaptic } from '@/lib/native';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { normalizeFleaPostStatus } from '@/lib/boardPostMeta';
import type { PostItem } from '@/types/komanavi';

type StateSetter<T> = React.Dispatch<React.SetStateAction<T>>;

export interface HomeBoardPostCardContext {
  canCycleFleaStatus: boolean;
  bodyPreviewText: string;
  activeCourseTagFilter: string | null;
  cardActionMenuId: string | null;
  liveNowMs: number;
  longPressFiredRef: React.RefObject<boolean>;
  longPressOriginRef: React.RefObject<{ x: number; y: number } | null>;
  longPressTimerRef: React.RefObject<ReturnType<typeof setTimeout> | null>;
  miniActorId: string;
  miniMetaMap: Record<string, MiniBoardMetaRecord>;
  openBoardRoom: (boardName: string) => void;
  openPostWithGuestMetering: (post: PostItem) => Promise<void>;
  props: {
    nickname: string;
    onCycleFleaStatus?: (postId: string) => void;
    onTogglePostLike: (id: string) => void;
  };
  requireAuthForGuest: (reasonText: string, title?: string) => boolean;
  setActiveCourseTagFilter: StateSetter<string | null>;
  setCardActionMenuId: StateSetter<string | null>;
  setHotPage: StateSetter<number>;
  setMyCommentsOnly: StateSetter<boolean>;
  setReplyToLabel: StateSetter<string | null>;
  setViewingFleaSpot: StateSetter<{ label: string; coords: FleaSpotCoords | null } | null>;
}

export const renderHomeBoardPostCard = (p: PostItem, idx: number, isHotFeed: boolean, context: HomeBoardPostCardContext) => {
  const {
    canCycleFleaStatus, bodyPreviewText,
    activeCourseTagFilter, cardActionMenuId, liveNowMs, longPressFiredRef, longPressOriginRef,
    longPressTimerRef, miniActorId, miniMetaMap, openBoardRoom, openPostWithGuestMetering,
    props, requireAuthForGuest, setActiveCourseTagFilter, setCardActionMenuId, setHotPage,
    setMyCommentsOnly, setReplyToLabel, setViewingFleaSpot,
  } = context;
  return (
    <React.Fragment key={p.id}>
      {p.blinded ? (
        <div className="kn-card-subtle px-4 py-3 text-[12px] text-[var(--kn-text-muted)]">
          非表示の投稿
        </div>
      ) : (
        <article
          onClick={() => {
            if (window.getSelection()?.toString()) return;
            if (longPressFiredRef.current) {
              longPressFiredRef.current = false;
              return;
            }
            if (cardActionMenuId !== null) {
              setCardActionMenuId(null);
              return;
            }
            setReplyToLabel(null);
            setMyCommentsOnly(false);
            void openPostWithGuestMetering(p);
          }}
          onPointerDown={(e) => {
            if (e.button !== 0 && e.pointerType !== 'touch') return;
            const t = e.target as HTMLElement;
            if (t.closest('button, .kn-readable, p')) return;
            longPressFiredRef.current = false;
            longPressOriginRef.current = { x: e.clientX, y: e.clientY };
            if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = setTimeout(() => {
              longPressFiredRef.current = true;
              void triggerLightHaptic();
              setCardActionMenuId(p.id);
            }, 460);
          }}
          onPointerMove={(e) => {
            const origin = longPressOriginRef.current;
            if (!origin || !longPressTimerRef.current) return;
            if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 10) {
              clearTimeout(longPressTimerRef.current);
              longPressTimerRef.current = null;
            }
          }}
          onPointerUp={() => {
            if (longPressTimerRef.current) {
              clearTimeout(longPressTimerRef.current);
              longPressTimerRef.current = null;
            }
          }}
          onPointerCancel={() => {
            if (longPressTimerRef.current) {
              clearTimeout(longPressTimerRef.current);
              longPressTimerRef.current = null;
            }
          }}
          className={`${
            p.board === 'フリマ・譲ります' && !isHotFeed
              ? 'relative bg-[var(--kn-surface)] px-4 py-3.5 cursor-pointer active:bg-[var(--kn-surface-subtle)] transition-colors komanavi-list-item'
              : 'kn-section-card kn-board-story relative px-4 py-3 cursor-pointer kn-press komanavi-list-item'
          } ${cardActionMenuId === p.id ? 'z-30' : ''}`}
        >
          {p.board === 'フリマ・譲ります' ? (() => {
            const displayFleaStatus = normalizeFleaPostStatus(p.fleaStatus);
            const parsedSpot = parseFleaSpotValue(
              p.fleaSpot,
              p.fleaSpotCoords?.lat,
              p.fleaSpotCoords?.lng,
              p.fleaPrice
            );
            const rawPrice = p.fleaPrice ?? parsedSpot.price;
            const priceLabel = formatFleaPriceLabel(rawPrice);
            const isCompleted = displayFleaStatus === '取引完了';
            const firstImage = p.images && p.images.length > 0 ? p.images[0] : null;
            const statusToneClass =
              isCompleted
                ? 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)]'
                : displayFleaStatus === '取引中'
                  ? 'bg-[#FFF3E8] text-[#E45600]'
                  : 'bg-[#E8F3FF] text-[#2563EB]';
            return (
              <div className="flex items-stretch gap-3.5 min-w-0">
                {firstImage && (
                  <div className="relative w-[96px] h-[96px] rounded-[12px] overflow-hidden bg-[var(--kn-surface-subtle)] shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={firstImage.thumbUrl || firstImage.url}
                      alt={p.title}
                      loading="lazy"
                      className={`w-full h-full object-cover ${isCompleted ? 'opacity-60' : ''}`}
                    />
                    {p.images && p.images.length > 1 && (
                      <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-black/60 text-white font-num text-[11px] font-semibold leading-none">
                        1/{p.images.length}
                      </span>
                    )}
                  </div>
                )}
                <div className="flex-1 min-w-0 flex flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <h3
                      className={`kn-readable flex-1 min-w-0 text-[15px] font-semibold leading-[1.38] line-clamp-2 ${
                        isCompleted ? 'text-[var(--kn-text-muted)]' : 'text-[var(--kn-text-primary)]'
                      }`}
                    >
                      {p.title}
                    </h3>
                    <button
                      type="button"
                      data-card-action-trigger="true"
                      aria-label="投稿メニュー"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCardActionMenuId((cur) => (cur === p.id ? null : p.id));
                      }}
                      className="group relative -mr-2 -mt-1 w-7 h-7 rounded-full flex items-center justify-center text-[var(--kn-text-muted)] shrink-0 after:absolute after:-inset-2 after:content-['']"
                    >
                      <span className="w-7 h-7 rounded-full group-hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center text-[15px] leading-none font-bold">
                        ⋮
                      </span>
                    </button>
                  </div>

                  <div className="mt-1 flex items-center gap-1 text-[12px] text-[var(--kn-text-muted)] min-w-0">
                    {isHotFeed && (
                      <>
                        <span className="font-medium text-[var(--kn-text-secondary)] shrink-0">フリマ</span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setViewingFleaSpot({ label: parsedSpot.label, coords: parsedSpot.coords });
                      }}
                      title="マップで手渡し場所を見る"
                      className="truncate hover:text-[var(--kn-text-primary)] hover:underline text-left min-w-0"
                    >
                      {parsedSpot.label}
                    </button>
                    <span aria-hidden="true" className="shrink-0">·</span>
                    <span className="font-num shrink-0">
                      {formatNoticeRelativeDate(p.createdAtIso || p.time, { now: liveNowMs })}
                    </span>
                    {p.isMine && (
                      <>
                        <span aria-hidden="true" className="shrink-0">·</span>
                        <span className="font-semibold text-[var(--kn-text-secondary)] shrink-0">自分</span>
                      </>
                    )}
                  </div>

                  <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                    {priceLabel && (
                      <span
                        className={`font-num text-[16px] font-extrabold tracking-[-0.02em] leading-none ${
                          isCompleted
                            ? 'text-[var(--kn-text-muted)] line-through'
                            : rawPrice === 0
                              ? 'text-[#027648]'
                              : 'text-[var(--kn-text-primary)]'
                        }`}
                      >
                        {priceLabel}
                      </span>
                    )}
                    {canCycleFleaStatus ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onCycleFleaStatus?.(p.id);
                        }}
                        title="取引ステータスを切替"
                        className={`px-1.5 py-0.5 rounded-[6px] text-[11px] font-bold leading-tight shrink-0 smooth-tap ${statusToneClass}`}
                      >
                        {displayFleaStatus}
                      </button>
                    ) : (
                      <span
                        className={`px-1.5 py-0.5 rounded-[6px] text-[11px] font-bold leading-tight shrink-0 ${statusToneClass}`}
                      >
                        {displayFleaStatus}
                      </span>
                    )}
                  </div>

                  {!firstImage && p.body.trim() && (
                    <p className="mt-1.5 text-[13px] text-[var(--kn-text-secondary)] line-clamp-1 leading-[1.5]">
                      {p.body}
                    </p>
                  )}

                  <div className="mt-auto pt-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      {p.courseTag && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveCourseTagFilter((cur) => (cur === p.courseTag ? null : p.courseTag!));
                            setHotPage(1);
                          }}
                          className="text-[11px] font-medium text-[var(--kn-text-muted)] hover:text-[var(--kn-brand)] truncate max-w-[140px] block smooth-tap"
                        >
                          #{p.courseTag}
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (
                            requireAuthForGuest(
                              '投稿へのいいね・保存・コメントには、在学生認証が必要です。',
                              '在学生認証が必要です'
                            )
                          ) {
                            return;
                          }
                          void hapticLight();
                          props.onTogglePostLike(p.id);
                        }}
                        className={`inline-flex items-center gap-1 text-[12px] font-num smooth-tap ${
                          p.liked
                            ? 'font-bold text-[#F04452]'
                            : 'font-medium text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)]'
                        }`}
                      >
                        <AppIcon
                          name={p.liked ? 'heartFilled' : 'heart'}
                          className={`w-3.5 h-3.5 shrink-0 ${
                            p.liked ? 'text-[#F04452]' : 'text-[var(--kn-text-muted)]'
                          }`}
                        />
                        <span>{p.likes}</span>
                      </button>
                      <span className="inline-flex items-center gap-1 text-[12px] font-num text-[var(--kn-text-muted)]">
                        <AppIcon name="messageOutline" className="w-3.5 h-3.5 shrink-0" />
                        <span>{Math.max(p.comments.length, p.commentCount ?? 0)}</span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })() : (
            <>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              {(() => {
                const officialBadge = getOfficialPostBadgeLabel(p);
                if (!officialBadge) return null;
                const badgeClass =
                  officialBadge === '学校紹介'
                    ? 'bg-[#E8F8F0] text-[#027648]'
                    : officialBadge === '運営お知らせ'
                      ? 'bg-[#FFF3E8] text-[#C2410C]'
                      : 'bg-[#E8F3FF] text-[#1D4ED8]';
                return (
                  <span
                    data-official-badge={officialBadge}
                    className={`px-1.5 py-0.5 rounded-[6px] text-[10px] font-bold leading-tight shrink-0 ${badgeClass}`}
                  >
                    {officialBadge}
                  </span>
                );
              })()}
              <span
                onClick={(e) => {
                  if (!isHotFeed) return;
                  e.stopPropagation();
                  openBoardRoom(p.board);
                }}
                className="text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] truncate hover:underline"
              >
                {p.board}
              </span>
            </div>
            <div className="flex items-center gap-1.5 font-num text-[11px] text-[var(--kn-text-muted)] shrink-0">
              {miniMetaMap[p.board]?.pinnedNoticePostId === p.id && (
                <span className="px-1.5 py-0.5 rounded bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[11px] font-semibold shrink-0">
                  固定
                </span>
              )}
              {(() => {
                const boardMiniMeta = miniMetaMap[p.board];
                const authorStaffRole =
                  boardMiniMeta && !p.anon
                    ? getMiniBoardRole(
                        boardMiniMeta,
                        p.isMine ? miniActorId : undefined,
                        p.isMine ? props.nickname : p.author
                      )
                    : null;
                if (authorStaffRole === 'manager') {
                  return (
                    <span className="px-1.5 py-0.5 rounded bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[11px] font-semibold shrink-0">
                      管理人
                    </span>
                  );
                }
                if (authorStaffRole === 'sub_manager') {
                  return (
                    <span className="px-1.5 py-0.5 rounded kn-chat-sub-manager text-[11px] font-semibold shrink-0">
                      副管理人
                    </span>
                  );
                }
                return null;
              })()}
              <span className="truncate max-w-[78px]">{p.anon ? '匿名' : p.author}</span>
              {p.isObOg && (
                <span className="font-bold text-[var(--kn-text-primary)] shrink-0">
                  · OB/OG
                </span>
              )}
              {p.isMine && (
                <span className="font-bold text-[var(--kn-text-primary)] shrink-0">
                  · 自分
                </span>
              )}
              <span>
                · {p.isAutoGuide ? 'ガイド' : formatNoticeRelativeDate(p.createdAtIso || p.time, { now: liveNowMs })}
              </span>
              <button
                type="button"
                data-card-action-trigger="true"
                aria-label="投稿メニュー"
                onClick={(e) => {
                  e.stopPropagation();
                  setCardActionMenuId((cur) => (cur === p.id ? null : p.id));
                }}
                className="group relative ml-0.5 mr-2 w-7 h-7 rounded-full flex items-center justify-center text-[var(--kn-text-secondary)] shrink-0 after:absolute after:-inset-2 after:content-['']"
              >
                <span className="w-7 h-7 rounded-full group-hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center text-[15px] leading-none font-bold">
                  ⋮
                </span>
              </button>
            </div>
          </div>

          <h3 className={`kn-readable mt-1.5 font-bold leading-[1.5] tracking-[-0.01em] ${p.guideRich ? 'text-[17px] [overflow-wrap:anywhere]' : 'text-[15.5px]'}`}>
            {p.title}
          </h3>
          {p.guideRich && <OfficialGuideCardHero guideRich={p.guideRich} />}
          {p.courseTag && (
            <div className="mt-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveCourseTagFilter((cur) => (cur === p.courseTag ? null : p.courseTag!));
                  setHotPage(1);
                }}
                className={`inline-flex items-center text-[12px] font-medium border-b leading-tight pb-[1px] transition-colors smooth-tap ${
                  activeCourseTagFilter === p.courseTag
                    ? 'text-[var(--kn-brand)] border-[var(--kn-brand)] font-semibold'
                    : 'text-[var(--kn-text-secondary)] border-[var(--kn-border-subtle)] hover:text-[var(--kn-brand)]'
                }`}
              >
                #{p.courseTag}
              </button>
            </div>
          )}
          <p className={`mt-2.5 whitespace-pre-line leading-[1.75] text-[var(--kn-text-secondary)] line-clamp-2 ${p.guideRich ? 'text-[14px] [overflow-wrap:anywhere]' : 'text-[13.5px]'}`}>
            {p.guideRich?.subtitle || bodyPreviewText}
          </p>
          {p.images && p.images.length > 0 ? (
            <BoardFeedMediaStrip
              images={p.images}
              onSelectIndex={() => {
                void openPostWithGuestMetering(p);
              }}
            />
          ) : p.guestPreviewOnly && p.guestHasImage ? (
            <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)]">
              <AppIcon name="image" className="w-3.5 h-3.5 shrink-0" />
              <span>写真あり</span>
            </div>
          ) : null}
          <BoardExternalEmbedList
            embedUrl={p.embedUrl}
            body={p.body}
            compact
            maxCount={1}
          />
          <div className="mt-3 pt-2.5 border-t border-[var(--kn-border-subtle)] flex items-center justify-between gap-2">
            {p.isAutoGuide ? (
              <div className="w-full flex items-center justify-between gap-2 text-[12px]">
                <span className="font-medium text-[var(--kn-text-muted)] truncate">
                  {[p.guideRich?.categoryLabel, p.guideRich?.readingTimeLabel].filter(Boolean).join(' ・ ') || 'キャンパス基礎情報・使い方ガイド'}
                </span>
                <span className="inline-flex items-center gap-0.5 font-semibold text-[var(--kn-brand)] shrink-0">
                  <span>詳細を見る</span>
                  <AppIcon name="chevronRight" className="w-3.5 h-3.5" />
                </span>
              </div>
            ) : (
            <div className="flex items-center gap-4">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (
                    requireAuthForGuest(
                      '投稿へのいいね・保存・コメントには、在学生認証が必要です。',
                      '在学生認証が必要です'
                    )
                  ) {
                    return;
                  }
                  void hapticLight();
                  props.onTogglePostLike(p.id);
                }}
                className={`py-0.5 text-[12px] font-num smooth-tap inline-flex items-center gap-1.5 transition-colors ${
                  p.liked
                    ? 'font-bold text-[#F04452]'
                    : 'font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                <AppIcon
                  name={p.liked ? 'heartFilled' : 'heart'}
                  className={`w-3.5 h-3.5 shrink-0 ${
                    p.liked ? 'text-[#F04452]' : 'text-[var(--kn-text-secondary)]'
                  }`}
                />
                <span>{p.likes}</span>
              </button>
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--kn-text-secondary)]">
                <AppIcon name="messageOutline" className="w-3.5 h-3.5 shrink-0 text-[var(--kn-text-secondary)]" />
                <span className="font-num">{Math.max(p.comments.length, p.commentCount ?? 0)}</span>
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--kn-text-muted)] font-num">
                <span>閲覧 {getEffectivePostViews(p)}</span>
              </span>
            </div>
            )}
          </div>
            </>
          )}
        </article>
      )}

      {idx === 1 && <AdMobBannerPreview />}
    </React.Fragment>
  );
};
