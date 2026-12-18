'use client';

import type { HomeBoardChapter } from '@/components/HomeBoardChapter';
import type { ComponentProps } from 'react';
import type { BoardPostImage, PostItem, PostComment } from '@/types/komanavi';
import type { MiniBoardApplicationDraft, MiniBoardApplicationRecord, MiniBoardMetaRecord } from '@/lib/miniBoardSystem';
import { AppIcon } from '@/components/AppIcon';
import { BOARD_MAX_EMBED_LINKS, BOARD_MAX_IMAGES, sanitizeExternalMediaUrl } from '@/lib/boardMedia';
import { BoardDetailImageGallery, BoardExternalEmbedList, BoardImageLightboxModal } from '@/components/BoardMediaComponents';
import { CafeteriaNoticeInteractivePanel } from '@/components/CafeteriaNoticeInteractivePanel';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DEFAULT_CAFETERIA_USER_PREFS, normalizeCafeteriaNoticePayload } from '@/lib/cafeteriaPayload';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { FLEA_MEETUP_SPOTS, selectPopularComments } from '@/data/constants';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { InlineBodyComposer } from '@/components/InlineBodyComposer';
import { InlineRichBody } from '@/components/InlineRichBody';
import { KomaNaviSpotPickerModal, KomaNaviSpotViewerModal } from '@/components/map/KomaNaviSpotMapModals';
import { MiniBoardApplyModal, MiniBoardManagerModal } from '@/components/MiniBoardModals';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { PullToRefreshIndicator } from '@/lib/usePullToRefresh';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { ShuttleTimetablePanel } from '@/components/ShuttleTimetablePanel';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { TossActionPopup } from '@/components/TossActionPopup';
import { TransitFavoriteConfirmModal } from '@/components/TransitFavoriteConfirmModal';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import { canPostFleaMarket } from '@/lib/freshmanAdmission';
import { canPostInMiniBoard, canReadMiniBoardPosts, getMiniBoardRole, saveMiniBoardApplications, saveMiniBoardMetaMap } from '@/lib/miniBoardSystem';
import { formatCoordsSummary, formatFleaPriceLabel, normalizeFleaPrice, parseFleaSpotValue } from '@/lib/fleaMeetupSpot';
import { formatHomeNoticeSummaryCard, resolveNoticeCardLineBudget } from '@/lib/noticeEngine';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass } from '@/lib/useSwipeToClose';
import { getUniversityMeta } from '@/data/universities';
import { isGuestWritableBoardName } from '@/lib/guestBoardService';
import { normalizeFleaPostStatus } from '@/lib/boardPostMeta';
import { parseInlineBodySegments, stripInlineImageMarkers } from '@/lib/inlineBodyImages';

type HomeBoardChapterProps = ComponentProps<typeof HomeBoardChapter>;

type ComposeImageDraft = {
  localId: string;
  file: File;
  previewUrl: string;
  mode: 'standard' | 'hd';
  status: 'uploading' | 'ready' | 'error';
  error?: string;
  result?: BoardPostImage;
};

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
    COMMENTS_PER_PAGE,
    HOME_NOTICE_FILTER_TABS,
    activeBoardMeta,
    activeBoardRoom,
    activeCourseTagFilter,
    activeNotice,
    activePost,
    allNoticesOpen,
    allNoticesSheet,
    autoSyncedBodyUrlRef,
    blockedManagerOpen,
    blockedManagerSheet,
    blockedSet,
    boardInlineComposerRef,
    boardRoomScrollRef,
    boardSearch,
    boardSort,
    bodyPastePendingRef,
    bq,
    cardActionMenuId,
    closeComposeWithCleanup,
    closeImagePreview,
    commentInput,
    commentInputRef,
    commentPage,
    composeAnon,
    composeBoard,
    composeBody,
    composeCameraInputRef,
    composeCourseTag,
    composeEmbedInputRef,
    composeEmbedUrl,
    composeFleaCoords,
    composeFleaPriceInput,
    composeFleaSpot,
    composeHdMode,
    composeImageInputRef,
    composeImages,
    composeLinkOpen,
    composeMediaNotice,
    composePreviewUrls,
    composeSheet,
    composeSubmitting,
    composeTitle,
    confirmImagePreview,
    customTransitInput,
    dedicatedPastePendingRef,
    defaultMapCenter,
    detailPostId,
    effectiveMaxBoardImages,
    enrichedNoticeMap,
    fleaDmOpeningId,
    fleaInlineComposerRef,
    fleaPickerOpen,
    fleaPresetDrag,
    getHomeNoticeDisplayRank,
    handleDeleteRecentBoard,
    handlePublishComposePost,
    handleRemoveComposeImage,
    handleSelectComposeImages,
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
    myCommentsOnly,
    myCourseTagOptions,
    noticeDetailLoadingUrl,
    noticeFilterDrag,
    noticeFilterTab,
    noticeSheet,
    openBoardRoom,
    pendingConfirm,
    pendingInlineInsertTargetRef,
    pendingTransitAdd,
    pinnedRecentSet,
    postSheet,
    primaryBodyUrl,
    props,
    rankBadge,
    recentBoardLongPressedRef,
    recentBoardMenuName,
    recentBoardNames,
    renderPostCard,
    renderedRoomPosts,
    replyToLabel,
    requireAuthForGuest,
    resolveNoticeSpotEmoji,
    roomPosts,
    roomPostsBottomSpacerPx,
    roomPostsSentinelRef,
    roomPostsStartIdx,
    roomPostsTopSpacerPx,
    roomPostsWrapperRef,
    roomPull,
    runSingleBoardImageUpload,
    setActiveBoardRoom,
    setActiveCourseTagFilter,
    setActiveNotice,
    setBoardSearch,
    setBoardSort,
    setCardActionMenuId,
    setCommentInput,
    setCommentPage,
    setCommittedDedicatedUrl,
    setComposeAnon,
    setComposeBoard,
    setComposeBody,
    setComposeBodyIncludeTrailing,
    setComposeCourseTag,
    setComposeEmbedUrl,
    setComposeFleaCoords,
    setComposeFleaPriceInput,
    setComposeFleaSpot,
    setComposeHdMode,
    setComposeLinkOpen,
    setComposeMediaNotice,
    setComposeTitle,
    setCustomTransitInput,
    setDetailPostId,
    setFleaDmOpeningId,
    setFleaPickerOpen,
    setHotPage,
    setLightboxState,
    setMiniApps,
    setMiniMetaMap,
    setMyCommentsOnly,
    setNoticeFilterTab,
    setPendingConfirm,
    setPendingTransitAdd,
    setRecentBoardMenuName,
    setReplyToLabel,
    setShowCompose,
    setShowMiniManager,
    setShowMiniModal,
    setShowScrollTop,
    setTransitRefreshing,
    setViewingFleaSpot,
    showCompose,
    showMiniManager,
    showMiniModal,
    showRoomFeedSkeleton,
    showScrollTop,
    showScrollTopRef,
    suppressedBodyUrlRef,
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

      {/* Compose Post Modal — Dedicated Native Marketplace Form for Furima, Standard Board Editor Otherwise */}
      {showCompose && (
        <ModalPortal>
          <div ref={composeSheet.overlayRef} className="fixed inset-0 z-[100] bg-[var(--kn-surface)]">
            <input
              ref={composeImageInputRef}
              type="file"
              accept={UNIVERSAL_IMAGE_ACCEPT}
              multiple
              disabled={composeImages.length >= effectiveMaxBoardImages}
              onChange={(e) => {
                handleSelectComposeImages(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <input
              ref={composeCameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              disabled={composeImages.length >= effectiveMaxBoardImages}
              onChange={(e) => {
                handleSelectComposeImages(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            {composeBoard === 'フリマ・譲ります' ? (() => {
              const currentPrice = normalizeFleaPrice(composeFleaPriceInput);
              const isFreeSelected = currentPrice === 0;
              const formattedDisplayPrice =
                composeFleaPriceInput === ''
                  ? ''
                  : Number.parseInt(composeFleaPriceInput, 10).toLocaleString('ja-JP');
              return (
                <div
                  ref={composeSheet.sheetRef}
                  data-editor="flea"
                  {...composeSheet.bodyHandlers}
                  className="absolute inset-0 flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden bg-[var(--kn-surface)] text-[var(--kn-text-primary)]"
                >
                  {/* Native Centered Marketplace Header */}
                  <header
                    ref={composeSheet.headerDragZoneRef}
                    {...composeSheet.headerHandlers}
                    className="px-3 pt-[calc(var(--sat)+8px)] pb-2.5 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] grid grid-cols-[44px_1fr_44px] items-center shrink-0 select-none"
                  >
                    <button
                      type="button"
                      aria-label="投稿を閉じる"
                      onClick={closeComposeWithCleanup}
                      className="w-10 h-10 rounded-full text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center smooth-tap"
                    >
                      <AppIcon name="close" className="w-5 h-5" />
                    </button>
                    <h3 className="text-center text-[16px] font-bold tracking-[-0.015em] text-[var(--kn-text-primary)]">
                      出品
                    </h3>
                    <span aria-hidden="true" />
                  </header>

                  {/* Scrollable Native Hairline Form */}
                  <div
                    ref={composeSheet.scrollRef}
                    className="flex-1 min-h-0 overflow-y-auto no-scrollbar bg-[var(--kn-surface)] px-5 pb-6 divide-y divide-[var(--kn-border-subtle)]"
                  >
                    {/* 1. Top Photo Strip (Mercari / Karrot Standard) */}
                    <div className="py-4">
                      <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar">
                        {composeImages.length < effectiveMaxBoardImages && (
                          <button
                            type="button"
                            aria-label="写真を選択"
                            onClick={() => composeImageInputRef.current?.click()}
                            className="w-[72px] h-[72px] shrink-0 rounded-[12px] border border-[var(--kn-border-strong)] bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-subtle)] flex flex-col items-center justify-center gap-1 text-[var(--kn-text-secondary)] transition-colors smooth-tap"
                          >
                            <AppIcon name="camera" className="w-5 h-5" />
                            <span className="font-num text-[11px] font-semibold leading-none">
                              {composeImages.length}/{effectiveMaxBoardImages}
                            </span>
                          </button>
                        )}
                        {composeImages.map((item: ComposeImageDraft) => (
                          <div
                            key={item.localId}
                            className="relative w-[72px] h-[72px] shrink-0 rounded-[12px] overflow-hidden bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)]"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={item.result?.thumbUrl || item.previewUrl}
                              alt="出品写真"
                              className={`w-full h-full object-cover ${
                                item.status === 'uploading' ? 'opacity-60' : ''
                              }`}
                            />
                            {item.status === 'uploading' && (
                              <span className="absolute inset-0 bg-black/45 text-white text-[10px] font-bold flex items-center justify-center">
                                処理中…
                              </span>
                            )}
                            {item.status === 'error' && (
                              <div className="absolute inset-0 bg-black/70 text-white flex flex-col items-center justify-center gap-1 p-1 text-center">
                                <span className="text-[10px] font-bold leading-tight">失敗</span>
                                <button
                                  type="button"
                                  onClick={() => void runSingleBoardImageUpload(item.localId, item.file, item.mode)}
                                  className="px-1.5 py-0.5 rounded bg-white text-ink-primary text-[10px] font-bold smooth-tap"
                                >
                                  再試行
                                </button>
                              </div>
                            )}
                            <button
                              type="button"
                              aria-label="画像を削除"
                              onClick={() => handleRemoveComposeImage(item.localId)}
                              className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center smooth-tap"
                            >
                              <AppIcon name="close" className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* 2. Product Title */}
                    <div className="py-3.5">
                      <input
                        type="text"
                        maxLength={48}
                        aria-label="タイトル"
                        value={composeTitle}
                        onChange={(e) => setComposeTitle(e.target.value)}
                        placeholder="商品名"
                        className="w-full bg-transparent text-[16px] font-semibold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] placeholder:font-normal focus:outline-none"
                      />
                    </div>

                    {/* 3. Price Row (Single Clean Hairline Row + Free Checkbox) */}
                    <div className="py-3.5 flex items-center gap-2.5">
                      <span
                        className={`font-num text-[16px] font-bold shrink-0 ${
                          composeFleaPriceInput !== ''
                            ? 'text-[var(--kn-text-primary)]'
                            : 'text-[var(--kn-text-muted)]'
                        }`}
                      >
                        ¥
                      </span>
                      <input
                        id="flea-compose-price"
                        type="text"
                        inputMode="numeric"
                        aria-label="価格"
                        value={formattedDisplayPrice}
                        onChange={(e) => {
                          const digits = e.target.value
                            .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
                            .replace(/[^\d]/g, '')
                            .slice(0, 6);
                          if (!digits) {
                            setComposeFleaPriceInput('');
                            return;
                          }
                          const num = Math.min(999_999, Number.parseInt(digits, 10));
                          setComposeFleaPriceInput(String(num));
                        }}
                        placeholder="価格"
                        className="min-w-0 flex-1 bg-transparent font-num text-[16px] font-bold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] placeholder:font-normal focus:outline-none"
                      />
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isFreeSelected}
                        onClick={() => setComposeFleaPriceInput(isFreeSelected ? '' : '0')}
                        className="inline-flex items-center gap-1.5 py-1 pl-2 text-[13px] font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] shrink-0 smooth-tap"
                      >
                        <span
                          className={`w-[18px] h-[18px] rounded-full border flex items-center justify-center text-[11px] font-bold transition-colors ${
                            isFreeSelected
                              ? 'bg-[var(--kn-brand)] border-[var(--kn-brand)] text-white'
                              : 'border-[var(--kn-border-strong)] bg-transparent text-transparent'
                          }`}
                        >
                          ✓
                        </span>
                        <span className={isFreeSelected ? 'font-semibold text-[var(--kn-text-primary)]' : ''}>
                          無料
                        </span>
                      </button>
                    </div>

                    {/* 4. Description (Supports inline photos: text -> image -> text -> image) */}
                    <div className="py-3.5">
                      <InlineBodyComposer
                        composerRef={fleaInlineComposerRef}
                        value={composeBody}
                        onChange={(nextVal) => {
                          const fromPaste = bodyPastePendingRef.current;
                          bodyPastePendingRef.current = false;
                          setComposeBodyIncludeTrailing(fromPaste);
                          setComposeBody(nextVal);
                        }}
                        images={composeImages.map((item: ComposeImageDraft) => ({
                          key: item.localId,
                          url: item.result?.thumbUrl || item.previewUrl,
                          status: item.status,
                          mode: item.mode,
                        }))}
                        maxImages={effectiveMaxBoardImages}
                        ariaLabel="本文"
                        minRows={5}
                        textareaClassName="text-[15px] leading-[1.68]"
                        placeholder="商品の説明（状態・書き込みの有無・受け渡し希望日など）"
                        onPasteText={() => {
                          bodyPastePendingRef.current = true;
                        }}
                        onBlurText={() => {
                          setComposeBodyIncludeTrailing(true);
                        }}
                        onRemoveImage={(key) => handleRemoveComposeImage(key)}
                        onRequestPickInlineImage={() => {
                          pendingInlineInsertTargetRef.current = 'flea';
                          composeImageInputRef.current?.click();
                        }}
                      />
                    </div>

                    {/* 5. Handover Spot — Always Expanded */}
                    <div className="pt-3.5 pb-4 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[14px] font-medium text-[var(--kn-text-primary)] shrink-0">
                          手渡し場所
                        </span>
                        <span className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">
                          {composeFleaSpot.trim() || '選択する'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          maxLength={48}
                          value={composeFleaSpot}
                          onChange={(e) => setComposeFleaSpot(e.target.value)}
                          placeholder="場所名を入力（例: 正門前）"
                          className="min-w-0 flex-1 rounded-[10px] bg-[var(--kn-surface-subtle)] px-3 py-2 text-[14px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:ring-[1.5px] focus:ring-[var(--kn-border-focus)] focus:bg-[var(--kn-surface)]"
                        />
                        <button
                          type="button"
                          onClick={() => setFleaPickerOpen(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-2 text-[13px] font-semibold text-[var(--kn-brand)] hover:underline shrink-0 smooth-tap"
                        >
                          <AppIcon name="pinOutline" className="w-3.5 h-3.5 shrink-0" />
                          <span>地図</span>
                        </button>
                      </div>
                      <div
                        {...fleaPresetDrag.handlers}
                        className="flex items-center gap-3 overflow-x-auto no-scrollbar text-[12px] cursor-grab active:cursor-grabbing select-none"
                      >
                        {FLEA_MEETUP_SPOTS.map((spot) => {
                          const active = !composeFleaCoords && composeFleaSpot === spot;
                          return (
                            <button
                              key={spot}
                              type="button"
                              onClick={() => {
                                setComposeFleaSpot(spot);
                                setComposeFleaCoords(null);
                              }}
                              className={`shrink-0 py-0.5 transition-colors smooth-tap ${
                                active
                                  ? 'font-bold text-[var(--kn-text-primary)] underline underline-offset-4'
                                  : 'font-medium text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)]'
                              }`}
                            >
                              {spot}
                            </button>
                          );
                        })}
                      </div>
                      {composeFleaCoords && (
                        <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--kn-text-muted)]">
                          <span className="font-num truncate">
                            ピン位置: {formatCoordsSummary(composeFleaCoords)}
                          </span>
                          <button
                            type="button"
                            onClick={() => setComposeFleaCoords(null)}
                            className="font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] shrink-0 smooth-tap"
                          >
                            解除
                          </button>
                        </div>
                      )}
                    </div>

                    {/* 6. Anonymity Switch Row */}
                    {!props.isGuest && (
                      <div className="min-h-[54px] flex items-center justify-between gap-3">
                        <span className="text-[14px] font-medium text-[var(--kn-text-primary)]">
                          匿名で出品
                        </span>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="text-[13px] text-[var(--kn-text-muted)] truncate max-w-[110px]">
                            {composeAnon ? '匿名' : props.nickname || '在学生'}
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={composeAnon}
                            aria-label="匿名で出品"
                            onClick={() => setComposeAnon((v: boolean) => !v)}
                            className={`w-[44px] h-[26px] rounded-full p-[2px] flex items-center transition-colors smooth-tap ${
                              composeAnon ? 'bg-[#34C759]' : 'bg-[#D1D6DB]'
                            }`}
                          >
                            <span
                              className={`w-[22px] h-[22px] rounded-full bg-white shadow-sm transition-transform ${
                                composeAnon ? 'translate-x-[18px]' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* 7. Optional Course Select Row (No Chip Wall) */}
                    {myCourseTagOptions.length > 0 && (
                      <div className="min-h-[54px] flex items-center justify-between gap-3">
                        <label
                          htmlFor="flea-course-select"
                          className="text-[14px] font-medium text-[var(--kn-text-primary)] shrink-0"
                        >
                          関連する講義
                        </label>
                        <div className="relative flex items-center min-w-0">
                          <select
                            id="flea-course-select"
                            value={composeCourseTag}
                            onChange={(e) => setComposeCourseTag(e.target.value)}
                            className="appearance-none bg-transparent pr-5 py-1 text-right text-[14px] font-semibold text-[var(--kn-text-primary)] focus:outline-none max-w-[190px] truncate"
                          >
                            <option value="">なし</option>
                            {myCourseTagOptions.map((courseName: string) => (
                              <option key={courseName} value={courseName}>
                                #{courseName}
                              </option>
                            ))}
                          </select>
                          <AppIcon
                            name="chevronRight"
                            className="w-4 h-4 text-[var(--kn-text-muted)] absolute right-0 pointer-events-none"
                          />
                        </div>
                      </div>
                    )}

                    {composeMediaNotice && (
                      <div className="py-3">
                        <p role="alert" className="text-[12px] font-semibold text-[var(--kn-status-danger)]">
                          {composeMediaNotice}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Fixed Bottom Primary CTA (Mercari / Karrot Style) */}
                  <div className="shrink-0 border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] px-4 pt-3 pb-[max(14px,var(--sab))]">
                    <button
                      type="button"
                      aria-label="投稿する"
                      disabled={
                        composeSubmitting ||
                        !composeTitle.trim() ||
                        !composeBody.trim() ||
                        composeImages.some((item: ComposeImageDraft) => item.status === 'uploading')
                      }
                      onClick={() => void handlePublishComposePost()}
                      className="w-full h-[50px] rounded-[14px] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[15px] font-bold disabled:opacity-35 transition-colors smooth-tap"
                    >
                      {composeSubmitting ? '出品中…' : '出品する'}
                    </button>
                  </div>
                </div>
              );
            })() : (
            <div
              ref={composeSheet.sheetRef}
              data-editor="board"
              {...composeSheet.bodyHandlers}
              className="absolute inset-0 flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden rounded-none bg-[var(--kn-bg)] pb-[var(--sab)] text-[var(--kn-text-primary)] shadow-none"
            >
              <div
                ref={composeSheet.headerDragZoneRef}
                {...composeSheet.headerHandlers}
                className="px-4 pt-[calc(var(--sat)+10px)] pb-3 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shrink-0 select-none"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    <button
                      type="button"
                      aria-label="投稿を閉じる"
                      onClick={closeComposeWithCleanup}
                      className="w-9 h-9 rounded-full text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 smooth-tap"
                    >
                      <AppIcon name="close" className="w-5 h-5" />
                    </button>
                    <div className="min-w-0">
                    <h3 className="kn-title truncate">掲示板に投稿</h3>
                    <p className="kn-meta truncate mt-0.5">{composeBoard}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="投稿する"
                    disabled={composeSubmitting || composeImages.some((item: ComposeImageDraft) => item.status === 'uploading')}
                    onClick={() => void handlePublishComposePost()}
                    className="px-2 py-2 text-[14px] font-bold text-[var(--kn-brand)] disabled:opacity-40 smooth-tap"
                  >
                    {composeSubmitting ? '投稿中…' : '投稿する'}
                  </button>
                </div>
              </div>
              <div
                ref={composeSheet.scrollRef}
                className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-4 pb-6 flex flex-col gap-3.5"
              >
                <div className="flex flex-col gap-3.5">
                  {!props.isGuest && (
                    <div className="space-y-1.5 shrink-0">
                      <span className="block text-[12px] font-bold text-[var(--kn-text-secondary)]">投稿者名</span>
                      <SegmentedTabs
                        value={composeAnon ? 'anon' : 'named'}
                        onChange={(next) => setComposeAnon(next === 'anon')}
                        options={[
                          { value: 'anon', label: '匿名' },
                          { value: 'named', label: props.nickname || 'ゲスト' },
                        ]}
                      />
                    </div>
                  )}
                  {myCourseTagOptions.length > 0 && (
                    <div className="space-y-1.5 shrink-0">
                      <span className="block text-[12px] font-bold text-[var(--kn-text-secondary)]">
                        時間割の講義タグ
                      </span>
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                        <button
                          type="button"
                          onClick={() => setComposeCourseTag('')}
                          className={`px-2.5 py-1 kn-control text-[12px] font-medium border shrink-0 transition smooth-tap ${
                            !composeCourseTag
                              ? 'bg-[var(--kn-text-primary)] border-[var(--kn-text-primary)] text-[var(--kn-surface)] font-semibold'
                              : 'bg-[var(--kn-surface)] border-[var(--kn-border-subtle)] text-[var(--kn-text-secondary)]'
                          }`}
                        >
                          なし
                        </button>
                        {myCourseTagOptions.map((courseName: string) => {
                          const selected = composeCourseTag === courseName;
                          return (
                            <button
                              key={courseName}
                              type="button"
                              onClick={() => setComposeCourseTag(selected ? '' : courseName)}
                              className={`px-2.5 py-1 kn-control text-[12px] font-medium border shrink-0 max-w-[160px] truncate transition smooth-tap ${
                                selected
                                  ? 'bg-[var(--kn-brand)] border-[var(--kn-brand)] text-[var(--kn-brand-ink)] font-semibold'
                                  : 'bg-[var(--kn-surface)] border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)]'
                              }`}
                            >
                              #{courseName}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <div
                    className={`kn-writing-area overflow-hidden divide-y divide-[var(--kn-border-subtle)] focus-within:border-[var(--kn-border-focus)] focus-within:bg-[var(--kn-surface)] transition flex flex-col ${
                      composeSheet.isFullscreen ? 'flex-1 min-h-[240px]' : ''
                    }`}
                  >
                    <input
                      type="text"
                      maxLength={48}
                      aria-label="タイトル"
                      value={composeTitle}
                      onChange={(e) => setComposeTitle(e.target.value)}
                      placeholder="タイトルを入力"
                      className={`w-full bg-transparent font-bold text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none shrink-0 ${
                        composeSheet.isFullscreen ? 'px-4 py-4 text-[17px]' : 'px-4 py-3.5 text-[15px]'
                      }`}
                    />
                    <InlineBodyComposer
                      composerRef={boardInlineComposerRef}
                      value={composeBody}
                      onChange={(nextVal) => {
                        const fromPaste = bodyPastePendingRef.current;
                        bodyPastePendingRef.current = false;
                        setComposeBodyIncludeTrailing(fromPaste);
                        setComposeBody(nextVal);
                      }}
                      images={composeImages.map((item: ComposeImageDraft) => ({
                        key: item.localId,
                        url: item.result?.thumbUrl || item.previewUrl,
                        status: item.status,
                        mode: item.mode,
                      }))}
                      maxImages={effectiveMaxBoardImages}
                      ariaLabel="本文"
                      minRows={composeSheet.isFullscreen ? 10 : 4}
                      containerClassName={composeSheet.isFullscreen ? 'flex-1 px-4 py-4' : 'px-4 py-3'}
                      textareaClassName={composeSheet.isFullscreen ? 'text-[14px] min-h-[140px]' : 'text-[14px]'}
                      placeholder="本文を入力（カーソル位置に画像を挿入できます）"
                      onPasteText={() => {
                        bodyPastePendingRef.current = true;
                      }}
                      onBlurText={() => {
                        setComposeBodyIncludeTrailing(true);
                      }}
                      onRemoveImage={(key) => handleRemoveComposeImage(key)}
                      onRequestPickInlineImage={() => {
                        pendingInlineInsertTargetRef.current = 'board';
                        composeImageInputRef.current?.click();
                      }}
                    />
                  </div>

                  <div className="kn-count">タイトル {composeTitle.length}/48　本文 {stripInlineImageMarkers(composeBody).length}文字</div>

                  {(composeImages.length > 0 || composeLinkOpen || composeEmbedUrl.trim().length > 0 || composePreviewUrls.length > 0 || composeMediaNotice) && (
                    <div className="space-y-2.5 shrink-0">
                      {composeImages.length > 0 && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[12px] font-semibold text-[var(--kn-text-primary)] font-num">
                              写真 {composeImages.length}枚選択中 ({composeImages.length}/{effectiveMaxBoardImages})
                            </span>
                            {!props.isGuest && (
                              <button
                                type="button"
                                role="switch"
                                aria-checked={composeHdMode}
                                onClick={() => setComposeHdMode((v: boolean) => !v)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold transition smooth-tap ${
                                  composeHdMode
                                    ? 'bg-[#2563EB] text-white'
                                    : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                                }`}
                              >
                                <span>{composeHdMode ? '高画質 1920px' : '標準画質 1200px'}</span>
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
                            {composeImages.length < effectiveMaxBoardImages && (
                              <button
                                type="button"
                                aria-label="写真を追加"
                                onClick={() => composeImageInputRef.current?.click()}
                                className="w-[72px] h-[72px] shrink-0 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] flex flex-col items-center justify-center gap-1 text-[var(--kn-text-secondary)] smooth-tap"
                              >
                                <span className="text-[18px] leading-none font-medium">+</span>
                                <span className="text-[11px] font-semibold font-num">{composeImages.length}/{effectiveMaxBoardImages}</span>
                              </button>
                            )}
                            {composeImages.map((item: ComposeImageDraft) => (
                              <div
                                key={item.localId}
                                className="relative w-[72px] h-[72px] shrink-0 rounded-xl overflow-hidden bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)]"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={item.result?.thumbUrl || item.previewUrl}
                                  alt="添付プレビュー"
                                  className={`w-full h-full object-cover ${
                                    item.status === 'uploading' ? 'opacity-60' : ''
                                  }`}
                                />
                                {item.mode === 'hd' && item.status === 'ready' && (
                                  <span className="absolute bottom-1 left-1 px-1 py-0.5 rounded bg-black/70 text-white text-[11px] font-bold">
                                    HD
                                  </span>
                                )}
                                {item.status === 'uploading' && (
                                  <span className="absolute inset-0 bg-black/45 text-white text-[11px] font-bold flex items-center justify-center">
                                    圧縮中…
                                  </span>
                                )}
                                {item.status === 'error' && (
                                  <div className="absolute inset-0 bg-black/70 text-white flex flex-col items-center justify-center gap-1 p-1 text-center">
                                    <span className="text-[11px] font-bold leading-tight">失敗</span>
                                    <button
                                      type="button"
                                      onClick={() => void runSingleBoardImageUpload(item.localId, item.file, item.mode)}
                                      className="px-2 py-0.5 kn-control bg-white text-ink-primary text-[11px] font-bold smooth-tap"
                                    >
                                      再試行
                                    </button>
                                  </div>
                                )}
                                <button
                                  type="button"
                                  aria-label="画像を削除"
                                  onClick={() => handleRemoveComposeImage(item.localId)}
                                  className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center smooth-tap"
                                >
                                  <AppIcon name="close" className="w-3 h-3" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {(composeLinkOpen || composeEmbedUrl.trim().length > 0 || composePreviewUrls.length > 0) && (
                        <div className="space-y-1.5 w-full min-w-0">
                          <div className="flex items-center gap-2 w-full min-w-0 rounded-xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] focus-within:bg-[var(--kn-surface)] focus-within:border-[var(--kn-border-focus)] px-3 py-2 transition">
                            <AppIcon name="link" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                            <input
                              ref={composeEmbedInputRef}
                              type="url"
                              inputMode="url"
                              aria-label="外部メディアリンク"
                              maxLength={2048}
                              value={composeEmbedUrl}
                              onPaste={() => {
                                dedicatedPastePendingRef.current = true;
                              }}
                              onChange={(e) => {
                                const nextVal = e.target.value;
                                const fromPaste = dedicatedPastePendingRef.current;
                                dedicatedPastePendingRef.current = false;
                                autoSyncedBodyUrlRef.current = null;
                                setComposeEmbedUrl(nextVal);
                                setComposeMediaNotice(null);
                                if (!nextVal.trim()) {
                                  setCommittedDedicatedUrl('');
                                } else if (fromPaste || /\s$/.test(nextVal)) {
                                  setCommittedDedicatedUrl(sanitizeExternalMediaUrl(nextVal) ?? '');
                                }
                              }}
                              onBlur={() => {
                                setCommittedDedicatedUrl(sanitizeExternalMediaUrl(composeEmbedUrl) ?? '');
                              }}
                              placeholder="https:// YouTube / X / Instagram URL"
                              className="flex-1 min-w-0 bg-transparent text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none"
                            />
                            <button
                              type="button"
                              aria-label="リンク入力を閉じる"
                              onClick={() => {
                                if (primaryBodyUrl) {
                                  suppressedBodyUrlRef.current = primaryBodyUrl;
                                }
                                autoSyncedBodyUrlRef.current = null;
                                setComposeEmbedUrl('');
                                setCommittedDedicatedUrl('');
                                setComposeMediaNotice(null);
                                setComposeLinkOpen(false);
                              }}
                              className="w-6 h-6 rounded-full bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 smooth-tap"
                            >
                              <AppIcon name="close" className="w-3 h-3" />
                            </button>
                          </div>
                          {composePreviewUrls.length > 0 && (
                            <BoardExternalEmbedList
                              urls={composePreviewUrls}
                              compact
                              maxCount={BOARD_MAX_EMBED_LINKS}
                            />
                          )}
                        </div>
                      )}

                      {composeMediaNotice && (
                        <p role="alert" className="text-[11px] font-semibold text-[var(--kn-status-danger)] leading-[1.45]">
                          {composeMediaNotice}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Fixed Bottom Editor Toolbar */}
              <div className="shrink-0 border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] pb-[var(--sab)]">
                <div className="h-[46px] px-4 flex items-center gap-5">
                  <button
                    type="button"
                    aria-label="写真を選択"
                    disabled={composeImages.length >= BOARD_MAX_IMAGES}
                    onClick={() => composeImageInputRef.current?.click()}
                    className={`relative flex items-center justify-center smooth-tap disabled:opacity-35 ${
                      composeImages.length > 0 ? 'text-[#2563EB]' : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                    }`}
                  >
                    <AppIcon name="image" className="w-[21px] h-[21px]" />
                    {composeImages.length > 0 && (
                      <span className="ml-1 font-num text-[11px] font-bold text-[#2563EB]">
                        {composeImages.length}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label="カメラで撮影"
                    disabled={composeImages.length >= BOARD_MAX_IMAGES}
                    onClick={() => composeCameraInputRef.current?.click()}
                    className="flex items-center justify-center text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] smooth-tap disabled:opacity-35"
                  >
                    <AppIcon name="camera" className="w-[21px] h-[21px]" />
                  </button>
                  <button
                    type="button"
                    aria-label="外部メディアリンク"
                    aria-pressed={composeLinkOpen || composeEmbedUrl.trim().length > 0 || composePreviewUrls.length > 0}
                    onClick={() => {
                      const next = !composeLinkOpen;
                      setComposeLinkOpen(next);
                      if (next) {
                        requestAnimationFrame(() => composeEmbedInputRef.current?.focus());
                      }
                    }}
                    className={`flex items-center justify-center smooth-tap ${
                      composeLinkOpen || composeEmbedUrl.trim().length > 0 || composePreviewUrls.length > 0
                        ? 'text-[#2563EB]'
                        : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                    }`}
                  >
                    <AppIcon name="link" className="w-[21px] h-[21px]" />
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={composeHdMode}
                    aria-label="画質切替"
                    onClick={() => setComposeHdMode((v: boolean) => !v)}
                    className={`ml-auto px-2.5 py-1 rounded-full text-[12px] font-semibold transition-colors smooth-tap ${
                      composeHdMode
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                    }`}
                  >
                    {composeHdMode ? '高画質' : '標準'}
                  </button>
                </div>
              </div>
            </div>
            )}
          </div>
        </ModalPortal>
      )}

      {/* Post Detail Sheet — Clean Native Community Layout */}
      {activePost && !activePost.blinded && (
        <ModalPortal>
          <div ref={postSheet.overlayRef} className={getExpandableSheetOverlayClass(postSheet.isFullscreen, 'z-50')}>
            <div onClick={postSheet.animateClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
            <div
              ref={postSheet.sheetRef}
              {...postSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(postSheet.isFullscreen, postSheet.hasSheetInteracted, 'h-[78dvh]')} bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
                postSheet.isFullscreen ? '' : 'rounded-t-[24px]'
              }`}
            >
              {/* Clean Navigation Header */}
              <div
                ref={postSheet.headerDragZoneRef}
                {...postSheet.headerHandlers}
                className="pt-1.5 pb-2.5 px-4 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={postSheet.grabberProps} isFullscreen={postSheet.isFullscreen} />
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
                      onClick={postSheet.animateClose}
                      className="w-9 h-9 rounded-full text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center transition-colors smooth-tap"
                    >
                      <AppIcon name="close" className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div ref={postSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar">
                {/* Article Section */}
                <article className="px-5 pt-4 pb-3.5">
                  {/* Author Meta Row + Optional Flea Status Indicator */}
                  {(() => {
                    const cleanRank = (activePost.authorRankBadge || activePost.isMine)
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
                          <div className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] flex items-center justify-center shrink-0">
                            <AppIcon name="user" className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">
                                {activePost.anon ? '匿名' : activePost.author}
                              </span>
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
                              {formatNoticeRelativeDate(activePost.createdAtIso || activePost.time, { now: liveNowMs })}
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
                  <h2 className="mt-4 text-[19px] font-bold leading-[1.38] tracking-[-0.015em] text-[var(--kn-text-primary)] break-words">
                    {activePost.title}
                  </h2>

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

                  {(() => {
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
                  <BoardExternalEmbedList
                    embedUrl={activePost.embedUrl}
                    body={activePost.body}
                    maxCount={BOARD_MAX_EMBED_LINKS}
                  />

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
                </article>

                {/* Structural Section Divider */}
                <div className="h-2 bg-[var(--kn-bg)]" />

                {/* Comments: Upvote/Downvote, Top 4 Popular Comments Pinned, 30 Comments/Page Pagination */}
                {(() => {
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
                    <section className="px-5 pt-4 pb-6">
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
            </div>
          </div>
        </ModalPortal>
      )}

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
