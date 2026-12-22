'use client';

import { BoardAllNoticesPane, BoardNoticeDetailPane } from '@/components/board/BoardNoticePanes';
import { BoardPostDetailOverlay } from '@/components/board/BoardPostDetailOverlay';
import { BoardSearchOverlay } from '@/components/board/BoardSearchOverlay';
import { BoardPostCreateOverlay, BoardPostCreateSpotPicker, type ComposeImageDraft } from '@/components/board/BoardPostCreateOverlay';
import { BoardMiniBoardOverlays } from '@/components/board/BoardMiniBoardOverlays';
import type { HomeBoardChapter } from '@/components/HomeBoardChapter';
import type { ComponentProps } from 'react';
import type { BoardPostImage, PostItem } from '@/types/komanavi';
import { isOfficialProtectedPost } from '@/lib/campusGuidePosts';
import type { MiniBoardApplicationRecord, MiniBoardMetaRecord } from '@/lib/miniBoardSystem';
import { AppIcon } from '@/components/AppIcon';
import { BoardImageLightboxModal } from '@/components/BoardMediaComponents';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { InlineRichBody } from '@/components/InlineRichBody';
import { KomaNaviSpotViewerModal } from '@/components/map/KomaNaviSpotMapModals';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { TossActionPopup } from '@/components/TossActionPopup';
import { TransitFavoriteConfirmModal } from '@/components/TransitFavoriteConfirmModal';
import { getMiniBoardRole, saveMiniBoardMetaMap } from '@/lib/miniBoardSystem';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass } from '@/lib/useSwipeToClose';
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

export function BoardOverlays({
  values,
  skipDetailModal = false,
  skipBoardRoomModal = false,
  skipNoticeModals = false,
}: {
  values: OverlayValues;
  skipDetailModal?: boolean;
  skipBoardRoomModal?: boolean;
  skipNoticeModals?: boolean;
}) {
  const {
    allStarterGuidePosts,
    blockedManagerOpen,
    blockedManagerSheet,
    cardActionMenuId,
    closeImagePreview,
    confirmImagePreview,
    defaultMapCenter,
    detailPostId,
    handleDeleteRecentBoard,
    handleHideAnyPost,
    handleTogglePinRecentBoard,
    imagePreviewTask,
    lightboxState,
    liveNowMs,
    longPressFiredRef,
    miniActorId,
    miniApps,
    miniMetaMap,
    pendingConfirm,
    pendingTransitAdd,
    pinnedRecentSet,
    props,
    recentBoardLongPressedRef,
    recentBoardMenuName,
    recentBoardNames,
    setCardActionMenuId,
    setCustomTransitInput,
    setDetailPostId,
    setLightboxState,
    setMiniMetaMap,
    setPendingConfirm,
    setPendingTransitAdd,
    setRecentBoardMenuName,
    setViewingFleaSpot,
    viewingFleaSpot
  } = values;
  return (
    <>
      {!skipBoardRoomModal && <BoardSearchOverlay values={values} />}

      <BoardMiniBoardOverlays values={values} />
      {!skipNoticeModals && <BoardAllNoticesPane values={values} />}
      {!skipNoticeModals && <BoardNoticeDetailPane values={values} />}

      <BoardPostCreateOverlay values={values} />

      {!skipDetailModal && <BoardPostDetailOverlay values={values} />}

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
        const p =
          props.posts.find((item) => item.id === cardActionMenuId) ??
          (allStarterGuidePosts as PostItem[] | undefined)?.find((item) => item.id === cardActionMenuId);
        if (!p) return null;
        const isOfficialGuide = isOfficialProtectedPost(p);
        const boardMiniMeta = miniMetaMap[p.board];
        const viewerStaffRole = boardMiniMeta
          ? getMiniBoardRole(boardMiniMeta, miniActorId, props.nickname)
          : null;
        const canStaffModerate = Boolean(!isOfficialGuide && boardMiniMeta && (viewerStaffRole !== null || props.isMasterUser));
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
          ...(p.isMine && !isOfficialGuide && p.board === 'フリマ・譲ります' && FIRST_RELEASE_FEATURE_FLAGS.enableFleaMarket && props.onCycleFleaStatus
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
          ...(p.isMine && !isOfficialGuide && props.onDeletePost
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
              if (typeof handleHideAnyPost === 'function') {
                handleHideAnyPost(p.id);
              } else {
                props.onHidePost(p.id);
              }
              setCardActionMenuId(null);
            },
          },
          ...(isOfficialGuide
            ? []
            : [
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
              ]),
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

      <BoardPostCreateSpotPicker values={values} />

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
            <div onClick={blockedManagerSheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
            <div
              ref={blockedManagerSheet.sheetRef}
              {...blockedManagerSheet.bodyHandlers}
              role="dialog"
              aria-modal="true"
              aria-label="ブロック中の投稿者"
              className={`${getExpandableSheetFrameClass(blockedManagerSheet.isFullscreen, blockedManagerSheet.hasSheetInteracted, 'h-[74dvh]')} sm:max-w-[430px] shadow-[var(--kn-shadow-sheet)]`}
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
                    className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center kn-press"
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
                          className="px-3 py-1.5 rounded-[12px] bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[12px] font-bold text-[var(--kn-text-primary)] shrink-0 kn-press"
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
