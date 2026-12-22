'use client';

import type { ComponentProps } from 'react';
import type { HomeBoardChapter } from '@/components/HomeBoardChapter';
import type { PostItem } from '@/types/komanavi';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { ModalPortal } from '@/components/ModalPortal';
import { PullToRefreshIndicator } from '@/lib/usePullToRefresh';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { canPostFleaMarket } from '@/lib/freshmanAdmission';
import { canPostInMiniBoard, canReadMiniBoardPosts } from '@/lib/miniBoardSystem';
import { isGuestWritableBoardName } from '@/lib/guestBoardService';

type BoardSearchOverlayValues = {
  props: ComponentProps<typeof HomeBoardChapter>;
  renderedRoomPosts: PostItem[];
  [key: string]: any;
};

export function BoardSearchOverlay({
  values,
  inline = false,
}: {
  values: BoardSearchOverlayValues;
  inline?: boolean;
}) {
  const {
    activeBoardMeta,
    activeBoardRoom,
    activeCourseTagFilter,
    boardRoomScrollRef,
    boardSearch,
    boardSort,
    bq,
    hasMoreRoomPosts,
    measureRoomPostRowRef,
    miniActorId,
    miniMetaMap,
    props,
    renderPostCard,
    renderedRoomPosts,
    roomPosts,
    roomPostsBottomSpacerPx,
    roomPostsSentinelRef,
    roomPostsStartIdx,
    roomPostsTopSpacerPx,
    roomPostsWrapperRef,
    roomPull,
    setActiveBoardRoom,
    setActiveCourseTagFilter,
    setBoardSearch,
    setBoardSort,
    setComposeAnon,
    setComposeBoard,
    setComposeHdMode,
    setShowCompose,
    setShowMiniManager,
    setShowScrollTop,
    showRoomFeedSkeleton,
    showScrollTop,
    showScrollTopRef,
  } = values;

  return (
    <>
    {/* Dedicated Board Room Overlay (DCInside + Everytime Anonymity System) */}
      {activeBoardRoom && (() => {
        const roomContent = (
          <div
            ref={inline ? undefined : roomPull.containerRef}
            {...(inline ? {} : roomPull.handlers)}
            className={
              inline
                ? 'relative flex-1 min-h-0 h-full bg-[var(--kn-bg)] flex flex-col overflow-hidden kn-tablet-detail-enter'
                : 'absolute inset-0 lg:left-auto lg:inset-y-3 lg:right-3 lg:w-[min(820px,calc(100%-24px))] lg:rounded-[24px] bg-[var(--kn-bg)] lg:border lg:border-[#E5EAF2] lg:shadow-[0_20px_52px_rgba(25,31,40,0.12)] flex flex-col overflow-hidden anim-slide lg:animate-none kn-tablet-drawer-right-in'
            }
          >
            {!inline && (
              <PullToRefreshIndicator
                indicatorRef={roomPull.indicatorRef}
                pullPx={roomPull.pullPx}
                refreshing={roomPull.refreshing}
                armed={roomPull.armed}
                safeTop
              />
            )}
            <div
              ref={inline ? undefined : roomPull.contentRef}
              style={inline ? undefined : roomPull.contentStyle}
              className={`relative z-10 flex-1 min-h-0 flex flex-col ${inline ? '' : roomPull.contentClassName}`}
            >
            <header className="glass-bar min-h-[52px] px-4 py-2.5 border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  onClick={() => setActiveBoardRoom(null)}
                  aria-label="ホームへ戻る"
                  className="w-11 h-11 rounded-full hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center text-[var(--kn-text-primary)] shrink-0 smooth-tap"
                >
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="15 18 9 12 15 6" />
                  </svg>
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h2 className="kn-title truncate">{activeBoardRoom}</h2>
                    {miniMetaMap[activeBoardRoom]?.visibility === 'private' && (
                      <span className="px-1.5 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] shrink-0">
                        非公開
                      </span>
                    )}
                    {miniMetaMap[activeBoardRoom]?.memberOnly && (
                      <span className="px-1.5 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] shrink-0">
                        メンバー制
                      </span>
                    )}
                  </div>
                  {miniMetaMap[activeBoardRoom] && (
                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap text-[12px] text-[var(--kn-text-secondary)]">
                      <span className="font-medium truncate max-w-[130px]">
                        管理人 {miniMetaMap[activeBoardRoom].managerName}
                      </span>
                      {(miniMetaMap[activeBoardRoom].subManagerNames?.length ?? 0) > 0 && (
                        <span className="px-1.5 py-0.5 kn-tag kn-chat-sub-manager shrink-0">
                          副管理人 {miniMetaMap[activeBoardRoom].subManagerNames?.length}
                        </span>
                      )}
                      <span className="truncate">
                        · {miniMetaMap[activeBoardRoom].category}
                      </span>
                    </div>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {miniMetaMap[activeBoardRoom] && (
                  <button
                    type="button"
                    onClick={() => setShowMiniManager(true)}
                    className="px-2.5 py-1.5 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[11px] font-bold whitespace-nowrap transition-colors smooth-tap"
                  >
                    管理・情報
                  </button>
                )}
                {activeBoardMeta && (
                  <button
                    onClick={() => props.onToggleBoardFav(activeBoardMeta.id)}
                    aria-label="お気に入り切替"
                    className={`w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[15px] flex items-center justify-center transition-colors smooth-tap ${
                      activeBoardMeta.fav ? 'text-[#FE9800]' : 'text-[var(--kn-text-muted)]'
                    }`}
                  >
                    ★
                  </button>
                )}
                {canPostInMiniBoard(miniMetaMap[activeBoardRoom], miniActorId, props.isMasterUser, props.nickname) ? (
                  <button
                    onClick={() => {
                      const targetDir = props.boardDirectory.find((b) => b.name === activeBoardRoom);
                      if (props.isGuest && (!isGuestWritableBoardName(activeBoardRoom) || targetDir?.minor)) {
                        props.onRequireAuthGate?.(
                          `「${activeBoardRoom}」への投稿には在学生認証が必要です。`,
                          '在学生認証が必要です'
                        );
                        return;
                      }
                      if (!props.isGuest && props.provisionalReadOnly) {
                        props.onOpenAcJpUpgrade?.(
                          '仮登録の期限が過ぎたため閲覧専用となっています。大学メール（.ac.jp）を連携して本認証を完了してください。'
                        );
                        return;
                      }
                      if (!props.isGuest && activeBoardRoom === 'フリマ・譲ります' && !canPostFleaMarket(props.verificationTier)) {
                        props.onOpenAcJpUpgrade?.(
                          'フリマ・譲渡掲示板への出品は、大学メール（.ac.jp）の本認証完了後にご利用いただけます。'
                        );
                        return;
                      }
                      if (props.isGuest) {
                        setComposeAnon(true);
                        setComposeHdMode(false);
                      }
                      setComposeBoard(activeBoardRoom);
                      setShowCompose(true);
                    }}
                    className="px-3.5 py-1.5 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold whitespace-nowrap transition-colors smooth-tap"
                  >
                    {activeBoardRoom === 'フリマ・譲ります' ? '+ 出品' : '+ 投稿'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowMiniManager(true)}
                    className="px-3 py-1.5 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold whitespace-nowrap transition-colors smooth-tap"
                  >
                    {miniMetaMap[activeBoardRoom]?.bannedAuthorNames?.includes((props.nickname || '').trim())
                      ? '制限中'
                      : '参加申請'}
                  </button>
                )}
              </div>
            </header>

            <div className="px-4 py-2.5 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] flex items-center gap-2 shrink-0">
              <input
                type="text"
                value={boardSearch}
                onChange={(e) => setBoardSearch(e.target.value)}
                placeholder={activeBoardRoom === 'フリマ・譲ります' ? '商品名・キーワードで検索' : `${activeBoardRoom}内を検索`}
                className="kn-input flex-1 min-w-0 h-9 px-3 text-[13px]"
              />
              <div className="flex items-center gap-0.5 bg-[var(--kn-surface-subtle)] p-0.5 rounded-[var(--kn-radius-sm)] shrink-0">
                <button
                  onClick={() => setBoardSort('latest')}
                  className={`px-2.5 py-1 rounded-[var(--kn-radius-xs)] text-[11px] transition-colors ${
                    boardSort === 'latest'
                      ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] font-bold shadow-[var(--kn-shadow-xs)]'
                      : 'font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                  }`}
                >
                  新着
                </button>
                <button
                  data-tutorial-target="tutorial-board-sort"
                  onClick={() => setBoardSort('popular')}
                  className={`px-2.5 py-1 rounded-[var(--kn-radius-xs)] text-[11px] transition-colors smooth-tap ${
                    boardSort === 'popular'
                      ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] font-bold shadow-[var(--kn-shadow-xs)]'
                      : 'font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                  }`}
                >
                  人気
                </button>
              </div>
            </div>

            <div
              ref={boardRoomScrollRef}
              onScroll={(e) => {
                const next = e.currentTarget.scrollTop > 220;
                if (next !== showScrollTopRef.current) {
                  showScrollTopRef.current = next;
                  setShowScrollTop(next);
                }
              }}
              className={`relative flex-1 overflow-y-auto no-scrollbar ${
                activeBoardRoom === 'フリマ・譲ります'
                  ? 'bg-[var(--kn-surface)] px-0 pt-0 pb-6'
                  : 'bg-[var(--kn-bg)] px-3.5 pt-2.5 pb-3.5'
              }`}
            >
              <div
                className={
                  activeBoardRoom === 'フリマ・譲ります'
                    ? 'divide-y divide-[var(--kn-border-subtle)] min-h-full'
                    : 'space-y-3 min-h-full'
                }
              >
              {activeCourseTagFilter && (
                <div className="px-3 py-2 kn-section-card flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--kn-text-primary)] truncate">
                    <span className="text-[var(--kn-brand)] font-semibold">#{activeCourseTagFilter}</span> で絞り込み中
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveCourseTagFilter(null)}
                    className="text-[12px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] shrink-0 smooth-tap"
                  >
                    解除
                  </button>
                </div>
              )}
              {!canReadMiniBoardPosts(miniMetaMap[activeBoardRoom], miniActorId, props.isMasterUser) ? (
                <EmptyStateCard
                  borderless
                  emoji="🔒"
                  title="メンバー限定の非公開ミニ板です"
                  description="投稿を閲覧するには、マネージャーからのメンバー承認が必要です"
                  action={
                    <button
                      type="button"
                      onClick={() => setShowMiniManager(true)}
                      className="kn-btn-primary px-4 py-2 text-[12px] smooth-tap"
                    >
                      参加申請・詳細を開く
                    </button>
                  }
                />
              ) : roomPosts.length === 0 ? (
                props.isLoadingFeed || roomPull.refreshing ? (
                  showRoomFeedSkeleton ? <SkeletonLoader variant="board" /> : null
                ) : (
                <EmptyStateCard
                  borderless
                  emoji="📝"
                  title={bq ? `「${boardSearch}」に一致する投稿がありません` : boardSort === 'popular' ? '人気の投稿はまだありません' : 'まだ投稿がありません'}
                  action={
                    <div className="flex items-center justify-center gap-2">
                      {bq && (
                        <button
                          type="button"
                          onClick={() => setBoardSearch('')}
                          className="kn-btn-secondary px-3.5 py-2 text-[12px] smooth-tap"
                        >
                          検索クリア
                        </button>
                      )}
                      <button
                        onClick={() => {
                          const targetDir = props.boardDirectory.find((b) => b.name === activeBoardRoom);
                          if (props.isGuest && (!isGuestWritableBoardName(activeBoardRoom) || targetDir?.minor)) {
                            props.onRequireAuthGate?.(
                              `「${activeBoardRoom}」への投稿には在学生認証が必要です。`,
                              '在学生認証が必要です'
                            );
                            return;
                          }
                          if (!props.isGuest && props.provisionalReadOnly) {
                        props.onOpenAcJpUpgrade?.(
                          '仮登録の期限が過ぎたため閲覧専用となっています。大学メール（.ac.jp）を連携して本認証を完了してください。'
                        );
                        return;
                      }
                      if (!props.isGuest && activeBoardRoom === 'フリマ・譲ります' && !canPostFleaMarket(props.verificationTier)) {
                        props.onOpenAcJpUpgrade?.(
                          'フリマ・譲渡掲示板への出品は、大学メール（.ac.jp）の本認証完了後にご利用いただけます。'
                        );
                        return;
                      }
                      if (props.isGuest) {
                            setComposeAnon(true);
                            setComposeHdMode(false);
                          }
                          setComposeBoard(activeBoardRoom);
                          setShowCompose(true);
                        }}
                        className="kn-btn-primary px-4 py-2 text-[12px] smooth-tap"
                      >
                        最初の投稿を作成
                      </button>
                    </div>
                  }
                />
                )
              ) : (
                <div
                  ref={roomPostsWrapperRef}
                  className="space-y-3"
                  style={
                    roomPostsTopSpacerPx > 0 || roomPostsBottomSpacerPx > 0
                      ? { paddingTop: roomPostsTopSpacerPx, paddingBottom: roomPostsBottomSpacerPx }
                      : undefined
                  }
                >
                  {renderedRoomPosts.map((p: PostItem, idx: number) => (
                    <div key={p.id} ref={measureRoomPostRowRef(roomPostsStartIdx + idx)}>
                      {renderPostCard(p, roomPostsStartIdx + idx, false)}
                    </div>
                  ))}
                  {hasMoreRoomPosts && <div ref={roomPostsSentinelRef} className="h-6" aria-hidden="true" />}
                </div>
              )}
              {showScrollTop && (
                <button
                  type="button"
                  onClick={() => boardRoomScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
                  className="sticky bottom-2 ml-auto block px-3.5 py-1.5 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold shadow-[var(--kn-shadow-sm)] smooth-tap"
                >
                  ↑ トップへ
                </button>
              )}
              </div>
            </div>
            </div>
          </div>
        );
        if (inline) return roomContent;
        return (
          <ModalPortal>
            <div className="absolute inset-0 lg:left-[82px] xl:left-[238px] z-40 overflow-hidden">
              <div
                aria-hidden="true"
                onClick={() => setActiveBoardRoom(null)}
                className="hidden lg:block kn-tablet-scrim-in absolute inset-0 bg-[#191F28]/15"
              />
              {roomContent}
            </div>
          </ModalPortal>
        );
      })()}
    </>
  );
}
