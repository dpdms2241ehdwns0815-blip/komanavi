'use client';

import { PostDetailOverlay } from '@/components/board/PostDetailOverlay';
import { PostCreateOverlay } from '@/components/board/PostCreateOverlay';
import type { ComposeImageDraft } from '@/components/board/PostCreateOverlay';
import type { HomeBoardChapter } from '@/components/HomeBoardChapter';
import type { ComponentProps } from 'react';
import type { BoardPostImage, PostItem } from '@/types/komanavi';
import type { MiniBoardApplicationDraft, MiniBoardApplicationRecord, MiniBoardMetaRecord } from '@/lib/miniBoardSystem';
import { AppIcon } from '@/components/AppIcon';
import { BoardImageLightboxModal } from '@/components/BoardMediaComponents';
import { CafeteriaNoticeInteractivePanel } from '@/components/CafeteriaNoticeInteractivePanel';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DEFAULT_CAFETERIA_USER_PREFS, normalizeCafeteriaNoticePayload } from '@/lib/cafeteriaPayload';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { FLEA_MEETUP_SPOTS } from '@/data/constants';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { InlineRichBody } from '@/components/InlineRichBody';
import { KomaNaviSpotPickerModal, KomaNaviSpotViewerModal } from '@/components/map/KomaNaviSpotMapModals';
import { MiniBoardApplyModal, MiniBoardManagerModal } from '@/components/MiniBoardModals';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { PullToRefreshIndicator } from '@/lib/usePullToRefresh';
import { ShuttleTimetablePanel } from '@/components/ShuttleTimetablePanel';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { TossActionPopup } from '@/components/TossActionPopup';
import { TransitFavoriteConfirmModal } from '@/components/TransitFavoriteConfirmModal';
import { canPostFleaMarket } from '@/lib/freshmanAdmission';
import { canPostInMiniBoard, canReadMiniBoardPosts, getMiniBoardRole, saveMiniBoardApplications, saveMiniBoardMetaMap } from '@/lib/miniBoardSystem';
import { formatHomeNoticeSummaryCard, resolveNoticeCardLineBudget } from '@/lib/noticeEngine';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass } from '@/lib/useSwipeToClose';
import { getUniversityMeta } from '@/data/universities';
import { isGuestWritableBoardName } from '@/lib/guestBoardService';
import { normalizeFleaPostStatus } from '@/lib/boardPostMeta';

type HomeBoardChapterProps = ComponentProps<typeof HomeBoardChapter>;

type OverlayValues = {
  props: HomeBoardChapterProps;
  activePost: PostItem | null;
  renderedRoomPosts: PostItem[];
  miniApps: MiniBoardApplicationRecord[];
  HOME_NOTICE_FILTER_TABS: Array<{ id: string; label: string; emoji: string }>;
  myCourseTagOptions: string[];
  composeImages: ComposeImageDraft[];
  setLightboxState: React.Dispatch<React.SetStateAction<{ images: BoardPostImage[]; index: number } | null>>;
  [key: string]: any;
};

export function BoardOverlays({ values }: { values: OverlayValues }) {
  const {
    HOME_NOTICE_FILTER_TABS,
    activeBoardMeta,
    activeBoardRoom,
    activeCourseTagFilter,
    activeNotice,
    allNoticesOpen,
    allNoticesSheet,
    blockedManagerOpen,
    blockedManagerSheet,
    boardRoomScrollRef,
    boardSearch,
    boardSort,
    bq,
    cardActionMenuId,
    closeImagePreview,
    composeFleaCoords,
    composeFleaSpot,
    confirmImagePreview,
    customTransitInput,
    defaultMapCenter,
    detailPostId,
    enrichedNoticeMap,
    fleaPickerOpen,
    getHomeNoticeDisplayRank,
    handleDeleteRecentBoard,
    handleTogglePinRecentBoard,
    hasMoreRoomPosts,
    imagePreviewTask,
    isUrgentNoticeTag,
    lightboxState,
    liveNowMs,
    longPressFiredRef,
    matchesHomeNoticeFilterTab,
    measureRoomPostRowRef,
    miniActorId,
    miniApps,
    miniBoardInitialName,
    miniMetaMap,
    noticeDetailLoadingUrl,
    noticeFilterDrag,
    noticeFilterTab,
    noticeSheet,
    openBoardRoom,
    pendingConfirm,
    pendingTransitAdd,
    pinnedRecentSet,
    props,
    recentBoardLongPressedRef,
    recentBoardMenuName,
    recentBoardNames,
    renderPostCard,
    renderedRoomPosts,
    resolveNoticeSpotEmoji,
    roomPosts,
    roomPostsBottomSpacerPx,
    roomPostsSentinelRef,
    roomPostsStartIdx,
    roomPostsTopSpacerPx,
    roomPostsWrapperRef,
    roomPull,
    setActiveBoardRoom,
    setActiveCourseTagFilter,
    setActiveNotice,
    setBoardSearch,
    setBoardSort,
    setCardActionMenuId,
    setComposeAnon,
    setComposeBoard,
    setComposeFleaCoords,
    setComposeFleaSpot,
    setComposeHdMode,
    setCustomTransitInput,
    setDetailPostId,
    setFleaPickerOpen,
    setLightboxState,
    setMiniApps,
    setMiniMetaMap,
    setNoticeFilterTab,
    setPendingConfirm,
    setPendingTransitAdd,
    setRecentBoardMenuName,
    setShowCompose,
    setShowMiniManager,
    setShowMiniModal,
    setShowScrollTop,
    setTransitRefreshing,
    setViewingFleaSpot,
    showMiniManager,
    showMiniModal,
    showRoomFeedSkeleton,
    showScrollTop,
    showScrollTopRef,
    transitRefreshing,
    viewingFleaSpot
  } = values;
  return (
    <>
    {/* Dedicated Board Room Overlay (DCInside + Everytime Anonymity System) */}
      {activeBoardRoom && (
        <ModalPortal>
          <div
            ref={roomPull.containerRef}
            {...roomPull.handlers}
            className="absolute inset-0 z-40 bg-[var(--kn-bg)] flex flex-col overflow-hidden anim-slide"
          >
            <PullToRefreshIndicator
              indicatorRef={roomPull.indicatorRef}
              pullPx={roomPull.pullPx}
              refreshing={roomPull.refreshing}
              armed={roomPull.armed}
              safeTop
            />
            <div
              ref={roomPull.contentRef}
              style={roomPull.contentStyle}
              className={`relative z-10 flex-1 min-h-0 flex flex-col ${roomPull.contentClassName}`}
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
                  title={bq ? `「${boardSearch}」に一致する投稿がありません` : 'まだ投稿がありません'}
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
        </ModalPortal>
      )}

      {/* Create / Manage Minor Board Modal (DCInside-style 2-step system) */}
      {showMiniModal && (
        <MiniBoardApplyModal
          initialName={miniBoardInitialName}
          existingBoards={props.boardDirectory}
          applications={miniApps}
          actorId={miniActorId}
          actorName={props.nickname || '在学生'}
          isMasterUser={props.isMasterUser}
          onSubmitApplication={(draft: MiniBoardApplicationDraft, options?: { instantApprove?: boolean }) => {
            const cleanName = draft.name.trim();
            const cleanSlug = (draft.slug ?? '').trim().toLowerCase() || `mini-${Date.now().toString(36)}`;
            const nowIso = new Date().toISOString();
            // DCInside Mini-Gallery model: any student can open a mini-board immediately (no admin approval gate)
            const appId = `mb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            const record: MiniBoardApplicationRecord = {
              id: appId,
              universityName: props.uni,
              applicantId: miniActorId,
              applicantName: props.nickname || '在学生',
              visibility: draft.visibility ?? 'public',
              memberOnly: draft.memberOnly,
              privateMemberView: Boolean(draft.privateMemberView),
              name: cleanName,
              description: draft.description.trim(),
              slug: cleanSlug,
              category: draft.category,
              reason: draft.reason.trim(),
              status: 'approved',
              createdAt: nowIso,
              reviewedAt: nowIso,
              boardId: `bm_${Date.now()}`,
            };
            const nextApps = [record, ...miniApps];
            saveMiniBoardApplications(props.uni, nextApps);
            setMiniApps(nextApps);

            const meta: MiniBoardMetaRecord = {
              boardId: record.boardId,
              name: cleanName,
              slug: cleanSlug,
              description: record.description,
              category: record.category,
              visibility: record.visibility,
              memberOnly: record.memberOnly,
              privateMemberView: record.privateMemberView,
              managerId: miniActorId,
              managerName: props.nickname || '在学生',
              subManagerIds: [],
              memberIds: [miniActorId],
              pendingMemberRequests: [],
              createdAt: nowIso,
            };
            const nextMap = { ...miniMetaMap, [cleanName]: meta };
            saveMiniBoardMetaMap(props.uni, nextMap);
            setMiniMetaMap(nextMap);
            props.onCreateMiniBoard(cleanName, meta);
            setShowMiniModal(false);
            return { ok: true, openedImmediately: true };
          }}
          onOpenBoardRoom={openBoardRoom}
          onToast={props.onToast}
          onClose={() => setShowMiniModal(false)}
        />
      )}

      {showMiniManager && activeBoardRoom && miniMetaMap[activeBoardRoom] && (
        <MiniBoardManagerModal
          boardName={activeBoardRoom}
          meta={miniMetaMap[activeBoardRoom]}
          actorId={miniActorId}
          actorName={props.nickname || '在学生'}
          actorFaculty={props.faculty}
          isMasterUser={props.isMasterUser}
          onUpdateMeta={(nextMeta, renamedFrom) => {
            const nextMap = { ...miniMetaMap };
            if (renamedFrom && renamedFrom !== nextMeta.name) {
              delete nextMap[renamedFrom];
              nextMap[nextMeta.name] = nextMeta;
              saveMiniBoardMetaMap(props.uni, nextMap);
              setMiniMetaMap(nextMap);
              const nextApps = miniApps.map((a: MiniBoardApplicationRecord) =>
                a.slug === nextMeta.slug ? { ...a, name: nextMeta.name } : a
              );
              saveMiniBoardApplications(props.uni, nextApps);
              setMiniApps(nextApps);
              props.onRenameMiniBoard?.(renamedFrom, nextMeta.name);
              setActiveBoardRoom(nextMeta.name);
            } else {
              nextMap[activeBoardRoom] = nextMeta;
              saveMiniBoardMetaMap(props.uni, nextMap);
              setMiniMetaMap(nextMap);
            }
          }}
          onToast={props.onToast}
          onClose={() => setShowMiniManager(false)}
        />
      )}

      {/* All Campus Notices & Convenience Info Filter Sheet */}
      {allNoticesOpen && (
        <ModalPortal>
          <div ref={allNoticesSheet.overlayRef} className={getExpandableSheetOverlayClass(allNoticesSheet.isFullscreen, 'z-50')}>
            <div onClick={allNoticesSheet.animateClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
            <div
              ref={allNoticesSheet.sheetRef}
              {...allNoticesSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(allNoticesSheet.isFullscreen, allNoticesSheet.hasSheetInteracted, 'h-[78dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
                allNoticesSheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
              }`}
            >
              <div
                ref={allNoticesSheet.headerDragZoneRef}
                {...allNoticesSheet.headerHandlers}
                className="px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={allNoticesSheet.grabberProps} isFullscreen={allNoticesSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="kn-title">キャンパスお知らせ・学内ガイド</h3>
                  </div>
                  <button
                    type="button"
                    onClick={allNoticesSheet.animateClose}
                    aria-label="閉じる"
                    className="w-11 h-11 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
                <div
                  {...noticeFilterDrag.handlers}
                  className="-mx-4 px-4 mt-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar cursor-grab active:cursor-grabbing select-none"
                >
                  {HOME_NOTICE_FILTER_TABS.map((tab: { id: string; label: string; emoji: string }) => {
                    const count = props.notices.filter((n) => matchesHomeNoticeFilterTab(n, tab.id)).length;
                    const active = noticeFilterTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setNoticeFilterTab(tab.id)}
                        className={`px-3 py-1.5 rounded-full text-[12px] font-bold shrink-0 inline-flex items-center gap-1 transition-colors smooth-tap ${
                          active
                            ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                            : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                        }`}
                      >
                        {tab.emoji && <span aria-hidden="true" className="native-emoji text-[12px]">{tab.emoji}</span>}
                        <span>{tab.label}</span>
                        <span className="font-num text-[11px] opacity-80">{count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div ref={allNoticesSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-4 safe-sheet-pb space-y-2.5">
                {(() => {
                  const list = [...props.notices]
                    .filter((n) => matchesHomeNoticeFilterTab(n, noticeFilterTab))
                    .sort((a, b) => getHomeNoticeDisplayRank(a) - getHomeNoticeDisplayRank(b));
                  if (list.length === 0) {
                    return (
                      <div className="kn-card-subtle py-10 px-4 text-center text-[13px] text-[var(--kn-text-secondary)]">
                        お知らせはまだありません
                      </div>
                    );
                  }
                  return list.map((n) => {
                    const fallbackRight = formatNoticeRelativeDate(n.publishedAtIso || n.time, { now: liveNowMs });
                    const card = formatHomeNoticeSummaryCard(n, fallbackRight);
                    const lineBudget = resolveNoticeCardLineBudget(card, 'list');
                    const tagColorClass = isUrgentNoticeTag(n)
                      ? 'text-[var(--kn-status-danger)]'
                      : 'text-[var(--kn-brand)]';
                    return (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => setActiveNotice(n)}
                        className="kn-section-card w-full text-left px-3.5 py-2.5 hover:bg-[var(--kn-surface-hover)] transition-colors smooth-tap space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold ${tagColorClass}`}>
                            <span aria-hidden="true" className="native-emoji text-[12px] leading-none">
                              {resolveNoticeSpotEmoji(n.tag, n.title)}
                            </span>
                            <span>{card.tag}</span>
                          </span>
                          <span className="font-num text-[11px] text-[var(--kn-text-muted)] truncate">
                            {card.headerRight}
                          </span>
                        </div>
                        <div
                          className={`text-[13.5px] font-bold text-[var(--kn-text-primary)] leading-[1.32] ${
                            lineBudget.titleMaxLines === 1 ? 'line-clamp-1' : 'line-clamp-2'
                          }`}
                        >
                          {card.titleLines.join(' ')}
                        </div>
                        {card.subtitleLines.length > 0 && (
                          <p
                            className={`text-[11.5px] text-[var(--kn-text-secondary)] leading-[1.35] ${
                              lineBudget.bodyMaxLines === 1 ? 'line-clamp-1' : 'line-clamp-2'
                            }`}
                          >
                            {card.subtitleLines.join(' ')}
                          </p>
                        )}
                      </button>
                    );
                  });
                })()}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Expandable Notice Detail Modal (Swipe up Fullscreen / Down Close) */}
      {activeNotice && (() => {
        const currentNotice = props.notices.find((n) => n.id === activeNotice.id) ?? activeNotice;
        return (
        <ModalPortal>
          <div ref={noticeSheet.overlayRef} className={getExpandableSheetOverlayClass(noticeSheet.isFullscreen, 'z-50')}>
            <div onClick={noticeSheet.animateClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
            <div
              ref={noticeSheet.sheetRef}
              {...noticeSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(noticeSheet.isFullscreen, noticeSheet.hasSheetInteracted, 'h-[76dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
                noticeSheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
              }`}
            >
              <div
                ref={noticeSheet.headerDragZoneRef}
                {...noticeSheet.headerHandlers}
                className="px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={noticeSheet.grabberProps} isFullscreen={noticeSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--kn-text-primary)] truncate">
                    <span aria-hidden="true" className="native-emoji text-[13px] leading-none shrink-0">
                      {resolveNoticeSpotEmoji(currentNotice.tag, currentNotice.title)}
                    </span>
                    <span className={`${isUrgentNoticeTag(currentNotice) ? 'text-[var(--kn-status-danger)]' : 'text-[var(--kn-brand)]'} shrink-0`}>{currentNotice.tag}</span>
                    <span className="text-[var(--kn-text-tertiary)] shrink-0">·</span>
                    <span className="truncate font-semibold text-[var(--kn-text-secondary)]">
                      {formatNoticeRelativeDate(currentNotice.publishedAtIso || currentNotice.time, { now: liveNowMs })}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={noticeSheet.animateClose}
                    aria-label="閉じる"
                    className="w-11 h-11 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div ref={noticeSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-4 safe-sheet-pb space-y-4">
                {(() => {
                  const enriched = currentNotice.sourceUrl ? enrichedNoticeMap[currentNotice.sourceUrl] : undefined;
                  const isCafeteriaNotice =
                    currentNotice.noticeKind === 'cafeteria' || currentNotice.tag === '学食';
                  const isShuttleNotice =
                    currentNotice.noticeKind === 'shuttle' ||
                    (!currentNotice.tag.includes('交通') &&
                      (currentNotice.tag.includes('バス') || /シャトル|連絡バス|学内バス/.test(currentNotice.title)));
                  const fullTitleRaw = enriched?.title || currentNotice.title;
                  const fullTitle = isCafeteriaNotice
                    ? fullTitleRaw.replace(/^【(?:学食|生協食堂)】\s*/, '').trim() || fullTitleRaw
                    : isShuttleNotice
                      ? fullTitleRaw
                          .replace(/^【(?:シャトルバス|連絡バス|学内バス)】\s*/, '')
                          .replace(/（(?:平日|土曜|日曜・祝日|休日)ダイヤ）/g, '')
                          .trim() || fullTitleRaw
                      : fullTitleRaw;
                  const rawDetail = (enriched?.detail || currentNotice.detail || '').replace(/\s+/g, ' ').trim();
                  const isGenericCafeteriaFallback =
                    isCafeteriaNotice && /公式生協ページで確認できます/.test(rawDetail);
                  const hasStructuredCafeteriaMenus =
                    isCafeteriaNotice &&
                    Boolean(
                      normalizeCafeteriaNoticePayload(currentNotice.metadata)?.halls.some(
                        (h) => h.items.length > 0
                      )
                    );
                  const isConvenienceNotice =
                    isCafeteriaNotice ||
                    currentNotice.noticeKind === 'academic_calendar' ||
                    currentNotice.noticeKind === 'shuttle' ||
                    currentNotice.noticeKind === 'campus_life';
                  const isUniversityOrAcademic =
                    !isConvenienceNotice &&
                    (currentNotice.category === 'university' ||
                      currentNotice.tag.includes('大学') ||
                      currentNotice.tag === '重要');
                  const hasDistinctBody = rawDetail.length > 0 && rawDetail !== fullTitle.trim();
                  const rawFullDetail = enriched?.detail || currentNotice.detail || '';
                  const cleanedShuttleDetail = isShuttleNotice
                    ? rawFullDetail
                        .split(/\r?\n/)
                        .filter((line: string) => !/^本日の運行区分目安\s*[:：]/.test(line.trim()))
                        .join('\n')
                        .trim()
                    : rawFullDetail;
                  const excerptDetail = hasStructuredCafeteriaMenus || isGenericCafeteriaFallback
                    ? ''
                    : isUniversityOrAcademic
                      ? hasDistinctBody
                        ? rawDetail.length > 100
                          ? `${rawDetail.slice(0, 100)}…`
                          : rawDetail
                        : ''
                      : cleanedShuttleDetail;
                  const isLoadingDetail = Boolean(
                    currentNotice.sourceUrl && noticeDetailLoadingUrl === currentNotice.sourceUrl
                  );
                  return (
                    <div>
                      <h3 className="kn-readable text-[16px] font-bold leading-[1.4]">{fullTitle}</h3>
                      {isLoadingDetail ? (
                        <SkeletonLoader variant="noticeDetail" />
                      ) : excerptDetail ? (
                        <p className="text-[13px] text-[var(--kn-text-secondary)] mt-2.5 leading-[1.65] whitespace-pre-line">
                          {excerptDetail}
                        </p>
                      ) : null}
                    </div>
                  );
                })()}

                {(currentNotice.noticeKind === 'cafeteria' || currentNotice.tag === '学食') && (
                  <CafeteriaNoticeInteractivePanel
                    uni={props.uni}
                    userId={props.userId}
                    assignedCampus={props.assignedCampus}
                    isGuest={props.isGuest}
                    notice={currentNotice}
                    cafeteriaPrefs={props.cafeteriaPrefs ?? DEFAULT_CAFETERIA_USER_PREFS}
                    onChangeCafeteriaPrefs={props.onChangeCafeteriaPrefs}
                    onRequireAuthGate={props.onRequireAuthGate}
                    onToast={props.onToast}
                  />
                )}

                {(currentNotice.noticeKind === 'shuttle' ||
                  currentNotice.tag.includes('バス') ||
                  /シャトル|連絡バス|学内バス/.test(currentNotice.title)) && (
                  <ShuttleTimetablePanel
                    uni={props.uni}
                    campusName={props.assignedCampus}
                  />
                )}

                {(currentNotice.category === 'transit' || currentNotice.tag.includes('交通')) && (
                  (() => {
                    const uniMeta = getUniversityMeta(props.uni);
                    const focusCamp =
                      (props.assignedCampus && uniMeta.campuses.find((c) => c.name === props.assignedCampus)) ??
                      uniMeta.campuses[0];
                    if (!focusCamp) return null;
                    const campStations = Array.from(
                      new Set([focusCamp.station, ...(focusCamp.nearbyStations ?? [])].filter(Boolean))
                    );
                    const campLines = Array.from(new Set((focusCamp.railLines ?? []).filter(Boolean)));
                    const favStations = props.favoriteStations ?? [];
                    const favLines = props.favoriteLines ?? [];
                    const totalFavs = favStations.length + favLines.length;
                    return (
                      <div className="kn-card-subtle p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                                お気に入り駅・路線
                              </span>
                              <span className="crayon-yellow-badge px-2 py-0.5 kn-tag">
                                {focusCamp.name}
                              </span>
                              {totalFavs > 0 && (
                                <span className="font-num px-2 py-0.5 kn-tag kn-transit-star">
                                  ★ {totalFavs}件
                                </span>
                              )}
                            </div>
                          </div>
                          {props.onRefreshTransit && (
                            <button
                              type="button"
                              disabled={transitRefreshing}
                              onClick={() => {
                                setTransitRefreshing(true);
                                Promise.resolve(props.onRefreshTransit?.()).finally(() => {
                                  setTransitRefreshing(false);
                                });
                              }}
                              className="px-3 py-1.5 kn-control bg-[var(--kn-surface)] text-[11px] font-bold text-[var(--kn-text-primary)] shrink-0 smooth-tap"
                            >
                              {transitRefreshing ? '更新中...' : '更新'}
                            </button>
                          )}
                        </div>

                        <div className="space-y-2 pt-2.5 border-t border-[var(--kn-border-subtle)]">
                          <div className="text-[11px] font-bold text-[var(--kn-text-secondary)] flex items-center gap-1">
                            <AppIcon name="pinOutline" className="w-3.5 h-3.5 text-[var(--kn-text-primary)]" />
                            <span>利用駅</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {campStations.map((st) => {
                              const activeFav = favStations.includes(st);
                              return (
                                <button
                                  key={`${focusCamp.code}_st_${st}`}
                                  type="button"
                                  onClick={() => {
                                    if (activeFav) {
                                      props.onToggleFavoriteStation?.(st);
                                    } else {
                                      setPendingTransitAdd({ kind: 'station', value: st });
                                    }
                                  }}
                                  className={`px-3 py-1 kn-control text-[11px] font-semibold smooth-tap inline-flex items-center gap-1 transition-colors ${
                                    activeFav
                                      ? 'kn-transit-star'
                                      : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                                  }`}
                                >
                                  <AppIcon name="star" className={`w-3 h-3 ${activeFav ? '' : 'text-[var(--kn-text-muted)]'}`} />
                                  <span>{st}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="space-y-2 pt-2.5 border-t border-[var(--kn-border-subtle)]">
                          <div className="text-[11px] font-bold text-[var(--kn-text-secondary)] flex items-center gap-1">
                            <AppIcon name="train" className="w-3.5 h-3.5 text-[var(--kn-text-primary)]" />
                            <span>対象路線</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {campLines.map((ln) => {
                              const activeFav = favLines.includes(ln);
                              return (
                                <button
                                  key={`${focusCamp.code}_ln_${ln}`}
                                  type="button"
                                  onClick={() => {
                                    if (activeFav) {
                                      props.onToggleFavoriteLine?.(ln);
                                    } else {
                                      setPendingTransitAdd({ kind: 'line', value: ln });
                                    }
                                  }}
                                  className={`px-3 py-1 kn-control text-[11px] font-semibold smooth-tap inline-flex items-center gap-1 transition-colors ${
                                    activeFav
                                      ? 'kn-transit-star'
                                      : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                                  }`}
                                >
                                  <AppIcon name="star" className={`w-3 h-3 ${activeFav ? '' : 'text-[var(--kn-text-muted)]'}`} />
                                  <span>{ln}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {props.onAddCustomTransitFavorite && (
                          <div className="pt-2.5 border-t border-[var(--kn-border-subtle)] flex items-center gap-2">
                            <input
                              type="text"
                              value={customTransitInput}
                              onChange={(e) => setCustomTransitInput(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key !== 'Enter') return;
                                e.preventDefault();
                                const clean = customTransitInput.trim();
                                if (!clean) return;
                                setPendingTransitAdd({
                                  kind: clean.endsWith('駅') ? 'station' : 'line',
                                  value: clean,
                                });
                              }}
                              placeholder="駅・路線を追加"
                              className="flex-1 min-w-0 bg-[var(--kn-surface)] kn-control px-3.5 py-2 text-[12px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--kn-border-focus)]"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const clean = customTransitInput.trim();
                                if (!clean) return;
                                setPendingTransitAdd({
                                  kind: clean.endsWith('駅') ? 'station' : 'line',
                                  value: clean,
                                });
                              }}
                              className="px-3.5 py-2 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 kn-press"
                            >
                              追加
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()
                )}

                {(() => {
                  const rawPortalUrl = currentNotice.sourceUrl?.trim();
                  const fallbackUniUrl =
                    currentNotice.category === 'university' || currentNotice.tag.includes('大学')
                      ? getUniversityMeta(props.uni).syllabusUrl
                      : null;
                  const targetUrl =
                    rawPortalUrl && /^https?:\/\//i.test(rawPortalUrl)
                      ? rawPortalUrl
                      : fallbackUniUrl && /^https?:\/\//i.test(fallbackUniUrl)
                        ? fallbackUniUrl
                        : null;
                  const hasCourseAction = Boolean(
                    props.onApplyNoticeCourseStatus &&
                      ((currentNotice.matchedCourseId && currentNotice.noticeAction) ||
                        (currentNotice.category === 'course' &&
                          !currentNotice.id.startsWith('fallback_course_summary_') &&
                          !currentNotice.id.startsWith('local_course_absence_')) ||
                        (currentNotice.category === 'university' &&
                          /(?:休講|補講|教室変更|講義室変更)/.test(`${currentNotice.title} ${currentNotice.detail}`)))
                  );
                  if (!targetUrl && !hasCourseAction) return null;
                  return (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {hasCourseAction && (
                        <button
                          type="button"
                          onClick={() => {
                            const target = currentNotice;
                            setActiveNotice(null);
                            props.onApplyNoticeCourseStatus?.(target);
                          }}
                          className="flex-1 min-w-[150px] h-11 px-4 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors smooth-tap"
                        >
                          {currentNotice.noticeAction === 'cancelled'
                            ? '時間割に休講を反映'
                            : currentNotice.noticeAction === 'makeup'
                              ? '時間割に補講を反映'
                              : currentNotice.noticeAction === 'room_change'
                                ? '教室変更を時間割に反映'
                                : '時間割に反映'}
                        </button>
                      )}
                      {targetUrl && (
                        <a
                          href={targetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`flex-1 min-w-[150px] h-11 px-4 rounded-[var(--kn-radius-md)] text-[13px] font-bold flex items-center justify-center transition-colors smooth-tap ${
                            hasCourseAction
                              ? 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)]'
                              : 'bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]'
                          }`}
                        >
                          {currentNotice.category === 'transit'
                            ? '運行情報サイトを見る ↗'
                            : currentNotice.noticeKind === 'cafeteria'
                              ? '生協・食堂ページを見る ↗'
                              : currentNotice.noticeKind === 'academic_calendar'
                                ? '公式学年暦を開く ↗'
                                : currentNotice.noticeKind === 'shuttle'
                                  ? 'バス・アクセス案内を開く ↗'
                                  : currentNotice.noticeKind === 'campus_life'
                                    ? '公式ページを開く ↗'
                                    : '大学サイトを開く ↗'}
                        </a>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        </ModalPortal>
        );
      })()}

      <PostCreateOverlay values={values} />

      <PostDetailOverlay values={values} />

      <TransitFavoriteConfirmModal
        draft={pendingTransitAdd}
        onCancel={() => setPendingTransitAdd(null)}
        onConfirm={() => {
          if (!pendingTransitAdd) return;
          props.onAddCustomTransitFavorite?.(pendingTransitAdd.kind, pendingTransitAdd.value);
          setCustomTransitInput('');
          setPendingTransitAdd(null);
        }}
      />

      {cardActionMenuId && (() => {
        const p = props.posts.find((item) => item.id === cardActionMenuId);
        if (!p) return null;
        const boardMiniMeta = miniMetaMap[p.board];
        const viewerStaffRole = boardMiniMeta
          ? getMiniBoardRole(boardMiniMeta, miniActorId, props.nickname)
          : null;
        const canStaffModerate = Boolean(boardMiniMeta && (viewerStaffRole !== null || props.isMasterUser));
        const isPinnedNotice = boardMiniMeta?.pinnedNoticePostId === p.id;
        const authorBanned = Boolean(boardMiniMeta?.bannedAuthorNames?.includes(p.author));
        const actions = [
          ...(canStaffModerate && boardMiniMeta
            ? [
                {
                  key: 'pinNotice',
                  label: isPinnedNotice ? '固定お知らせ解除' : '板内お知らせに固定',
                  tone: 'warning' as const,
                  onClick: () => {
                    const nextMeta: MiniBoardMetaRecord = {
                      ...boardMiniMeta,
                      pinnedNoticePostId: isPinnedNotice ? null : p.id,
                    };
                    const nextMap = { ...miniMetaMap, [p.board]: nextMeta };
                    saveMiniBoardMetaMap(props.uni, nextMap);
                    setMiniMetaMap(nextMap);
                    setCardActionMenuId(null);
                  },
                },
                ...(props.onDeletePost
                  ? [
                      {
                        key: 'staffDelete',
                        label: '管理者として削除',
                        tone: 'danger' as const,
                        onClick: () => {
                          setCardActionMenuId(null);
                          props.onDeletePost?.(p.id);
                        },
                      },
                    ]
                  : []),
                ...(!p.anon && !p.isMine
                  ? [
                      {
                        key: 'banAuthor',
                        label: authorBanned ? '書き込み制限を解除' : 'この板で書き込みを制限',
                        onClick: () => {
                          const prevBanned = boardMiniMeta.bannedAuthorNames ?? [];
                          const nextBanned = authorBanned
                            ? prevBanned.filter((n: string) => n !== p.author)
                            : [...prevBanned, p.author];
                          const nextMeta: MiniBoardMetaRecord = {
                            ...boardMiniMeta,
                            bannedAuthorNames: nextBanned,
                          };
                          const nextMap = { ...miniMetaMap, [p.board]: nextMeta };
                          saveMiniBoardMetaMap(props.uni, nextMap);
                          setMiniMetaMap(nextMap);
                          setCardActionMenuId(null);
                        },
                      },
                    ]
                  : []),
              ]
            : []),
          ...(p.isMine && p.board === 'フリマ・譲ります' && FIRST_RELEASE_FEATURE_FLAGS.enableFleaMarket && props.onCycleFleaStatus
            ? [
                {
                  key: 'fleaStatus',
                  label: '取引状況を切り替え',
                  badge: normalizeFleaPostStatus(p.fleaStatus),
                  onClick: () => {
                    props.onCycleFleaStatus?.(p.id);
                    setCardActionMenuId(null);
                  },
                },
              ]
            : []),
          ...(p.isMine && props.onDeletePost
            ? [
                {
                  key: 'delete',
                  label: 'この投稿を削除',
                  tone: 'danger' as const,
                  onClick: () => {
                    setCardActionMenuId(null);
                    setPendingConfirm({
                      title: 'この投稿を削除しますか？',
                      message: 'この投稿とコメントを完全に削除します。',
                      confirmLabel: '削除する',
                      danger: true,
                      onConfirm: () => {
                        setPendingConfirm(null);
                        if (detailPostId === p.id) setDetailPostId(null);
                        props.onDeletePost?.(p.id);
                      },
                    });
                  },
                },
              ]
            : []),
          {
            key: 'hide',
            label: 'この投稿を非表示にする',
            onClick: () => {
              if (detailPostId === p.id) setDetailPostId(null);
              props.onHidePost(p.id);
              setCardActionMenuId(null);
            },
          },
          ...(!p.isMine
            ? [
                {
                  key: 'report',
                  label: '通報する',
                  tone: 'danger' as const,
                  onClick: () => {
                    setCardActionMenuId(null);
                    setPendingConfirm({
                      title: 'この投稿を通報しますか？',
                      message: '不適切な投稿として運営に報告します。',
                      confirmLabel: '通報する',
                      danger: true,
                      onConfirm: () => {
                        setPendingConfirm(null);
                        const willBlind = p.reports + 1 >= 3 && !p.reportedByMe;
                        props.onReportPost(p.id);
                        if (willBlind && detailPostId === p.id) setDetailPostId(null);
                      },
                    });
                  },
                },
              ]
            : []),
          ...(!p.isMine && props.onBlockAuthor
            ? [
                {
                  key: 'block',
                  label: '投稿者をブロック',
                  tone: 'danger' as const,
                  onClick: () => {
                    setCardActionMenuId(null);
                    setPendingConfirm({
                      title:
                        p.anon || p.author === '匿名'
                          ? 'この投稿者をブロックしますか？'
                          : `${p.author}さんをブロックしますか？`,
                      message: '今後この投稿者の投稿は表示されなくなります。',
                      confirmLabel: 'ブロックする',
                      danger: true,
                      onConfirm: () => {
                        setPendingConfirm(null);
                        props.onBlockAuthor?.(p.author, {
                          postId: p.id,
                          authorId: p.authorId,
                          isAnon: p.anon,
                        });
                        if (detailPostId === p.id) setDetailPostId(null);
                      },
                    });
                  },
                },
              ]
            : []),
          ...(props.onOpenLegalReport
            ? [
                {
                  key: 'legal',
                  label: '権利・削除申告',
                  onClick: () => {
                    props.onOpenLegalReport?.(`投稿「${p.title}」`);
                    setCardActionMenuId(null);
                  },
                },
              ]
            : []),
        ];
        return (
          <TossActionPopup
            open
            title={p.title}
            subtitle={p.board}
            dataAttr={{ 'data-card-action-menu': 'true' }}
            actions={actions}
            onClose={() => {
              longPressFiredRef.current = false;
              setCardActionMenuId(null);
            }}
          />
        );
      })()}

      {recentBoardMenuName && (() => {
        const isPinned = pinnedRecentSet.has(recentBoardMenuName);
        return (
          <TossActionPopup
            open
            title={recentBoardMenuName}
            badge={isPinned ? '固定中' : undefined}
            actions={[
              {
                key: 'pin',
                label: isPinned ? 'ピン留めを解除する' : '最近訪問にピン留めする',
                badge: isPinned ? '解除' : '固定',
                onClick: () => handleTogglePinRecentBoard(recentBoardMenuName),
              },
              ...(recentBoardNames.includes(recentBoardMenuName) || isPinned
                ? [
                    {
                      key: 'delete',
                      label: '最近訪問の履歴から削除',
                      badge: '削除',
                      tone: 'danger' as const,
                      onClick: () => handleDeleteRecentBoard(recentBoardMenuName),
                    },
                  ]
                : []),
            ]}
            onClose={() => {
              recentBoardLongPressedRef.current = false;
              setRecentBoardMenuName(null);
            }}
          />
        );
      })()}

      <KomaNaviSpotPickerModal
        open={fleaPickerOpen}
        defaultCenter={defaultMapCenter}
        initialSpot={{
          label: composeFleaSpot,
          coords: composeFleaCoords,
        }}
        presets={FLEA_MEETUP_SPOTS}
        onClose={() => setFleaPickerOpen(false)}
        onConfirm={(selection) => {
          setComposeFleaSpot(selection.label);
          setComposeFleaCoords(selection.coords);
          setFleaPickerOpen(false);
        }}
      />

      <KomaNaviSpotViewerModal
        open={Boolean(viewingFleaSpot)}
        label={viewingFleaSpot?.label ?? '正門前'}
        coords={viewingFleaSpot?.coords ?? null}
        fallbackCenter={defaultMapCenter}
        onClose={() => setViewingFleaSpot(null)}
      />

      {lightboxState && (
        <BoardImageLightboxModal
          images={lightboxState.images}
          index={lightboxState.index}
          onChangeIndex={(nextIdx) =>
            setLightboxState((prev: { images: BoardPostImage[]; index: number } | null) => (prev ? { ...prev, index: nextIdx } : null))
          }
          onClose={() => setLightboxState(null)}
        />
      )}

      {blockedManagerOpen && props.onUnblockAuthor && (
        <ModalPortal>
          <div ref={blockedManagerSheet.overlayRef} className={getExpandableSheetOverlayClass(blockedManagerSheet.isFullscreen, 'z-[85]')}>
            <div onClick={blockedManagerSheet.animateClose} className="absolute inset-0 bg-[#191F28]/40 anim-fade" />
            <div
              ref={blockedManagerSheet.sheetRef}
              {...blockedManagerSheet.bodyHandlers}
              role="dialog"
              aria-modal="true"
              aria-label="ブロック中の投稿者"
              className={`${getExpandableSheetFrameClass(blockedManagerSheet.isFullscreen, blockedManagerSheet.hasSheetInteracted, 'h-[74dvh]')} sm:max-w-[430px] shadow-[var(--kn-shadow-lg)]`}
            >
              <div
                ref={blockedManagerSheet.headerDragZoneRef}
                {...blockedManagerSheet.headerHandlers}
                className="px-5 pt-2.5 pb-3.5 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={blockedManagerSheet.grabberProps} isFullscreen={blockedManagerSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[16px] font-bold text-[var(--kn-text-primary)]">ブロック中の投稿者</h3>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={blockedManagerSheet.animateClose}
                    className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div ref={blockedManagerSheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-4 space-y-2 pb-[calc(1rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))]">
                {(props.blockedAuthors?.length ?? 0) === 0 ? (
                  <p className="py-8 text-center text-[13px] text-[var(--kn-text-secondary)]">
                    ブロック中の投稿者はいません
                  </p>
                ) : (
                  (props.blockedAuthors ?? []).map((key) => {
                    const matchedPost = props.posts.find((item) => item.authorId === key || item.author === key);
                    const isUuidKey = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key);
                    const displayName =
                      matchedPost && !matchedPost.anon
                        ? matchedPost.author
                        : isUuidKey
                          ? 'ブロック中のユーザー'
                          : key;
                    return (
                      <div
                        key={key}
                        className="p-3 rounded-[16px] bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-3 min-w-0"
                      >
                        <span className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">
                          {displayName}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            void Promise.resolve(props.onUnblockAuthor?.(key)).then((ok) => {
                              if (ok !== false) {
                                props.onToast('ブロックを解除しました');
                              }
                            });
                          }}
                          className="px-3 py-1.5 rounded-[12px] bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[12px] font-bold text-[var(--kn-text-primary)] shrink-0 smooth-tap"
                        >
                          解除する
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {pendingConfirm && (
        <ConfirmDialog
          open
          title={pendingConfirm.title}
          message={pendingConfirm.message}
          confirmLabel={pendingConfirm.confirmLabel}
          danger={pendingConfirm.danger}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={pendingConfirm.onConfirm}
        />
      )}

      {imagePreviewTask && (
        <ImageUploadPreviewModal
          files={imagePreviewTask.files}
          options={imagePreviewTask.options}
          onConfirm={confirmImagePreview}
          onCancel={closeImagePreview}
        />
      )}
    </>
  );
}
