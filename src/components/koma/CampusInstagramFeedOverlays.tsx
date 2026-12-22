'use client';

import { useState, type ReactNode } from 'react';
import { CampusFeedAuthorPosts } from '@/components/koma/CampusFeedAuthorPosts';
import { CampusFeedCommentComposer } from '@/components/koma/CampusInstagramFeedComments';
import { CampusInstagramPostOverlay } from '@/components/koma/CampusInstagramPostOverlay';
import { InstagramFeedSearchOverlay } from '@/components/koma/InstagramFeedSearchOverlay';
import { CampusFollowListSheet } from '@/components/koma/CampusFollowListSheet';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { KomaAvatarLightbox } from '@/components/koma/KomaAvatarLightbox';
import { MAX_DAILY_ICEBREAKERS, type CampusFeedPost } from '@/lib/campusFeed';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { PhotoLightbox } from '@/components/PhotoLightbox';
import { TossActionPopup } from '@/components/TossActionPopup';
import { UserAvatar } from '@/components/UserAvatar';
import { formatInlineBodyPreviewText } from '@/lib/inlineBodyImages';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass, useExpandableSheet } from '@/lib/useSwipeToClose';
import { resolveKomaMemberAvatar as resolveFeedAvatar } from '@/components/koma/komaShared';

function FeedEditPostSheet({
  editCaption,
  editError,
  editSaving,
  editSpotLabel,
  setEditCaption,
  setEditSpotLabel,
  onClose,
  onSave,
}: {
  editCaption: string;
  editError: string | null;
  editSaving: boolean;
  editSpotLabel: string;
  setEditCaption: (val: string) => void;
  setEditSpotLabel: (val: string) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  const editSheet = useExpandableSheet({
    onClose: () => {
      if (!editSaving) onClose();
    },
  });

  return (
    <ModalPortal>
      <div ref={editSheet.overlayRef} className={getExpandableSheetOverlayClass(editSheet.isFullscreen, 'z-[95]')}>
        <div
          onClick={() => {
            if (!editSaving) editSheet.animateClose();
          }}
          className="absolute inset-0 kn-overlay-scrim anim-fade"
        />
        <div
          ref={editSheet.sheetRef}
          {...editSheet.bodyHandlers}
          role="dialog"
          aria-modal="true"
          aria-label="投稿を編集"
          className={`${getExpandableSheetFrameClass(editSheet.isFullscreen, editSheet.hasSheetInteracted, 'h-[62dvh] sm:max-w-[430px]')} shadow-[var(--kn-shadow-sheet)]`}
        >
          <div
            ref={editSheet.headerDragZoneRef}
            {...editSheet.headerHandlers}
            className="px-5 pt-2.5 pb-3.5 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={editSheet.grabberProps} isFullscreen={editSheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[16px] font-bold text-[var(--kn-text-primary)]">投稿を編集</h3>
              <button
                type="button"
                aria-label="閉じる"
                disabled={editSaving}
                onClick={editSheet.animateClose}
                className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 kn-press smooth-tap"
              >
                <CampusIcon name="close" className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div
            ref={editSheet.scrollRef}
            className={`flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 pt-4 flex flex-col gap-4 ${
              editSheet.isFullscreen ? 'pb-5' : 'pb-[calc(1.25rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))]'
            }`}
          >
            <div className={`space-y-3 flex flex-col ${editSheet.isFullscreen ? 'flex-1 min-h-0' : ''}`}>
              <div className={editSheet.isFullscreen ? 'flex-1 flex flex-col min-h-0' : ''}>
                <label className="block text-[12px] font-semibold text-[var(--kn-text-secondary)] mb-1 shrink-0">
                  本文
                </label>
                <textarea
                  value={editCaption}
                  onChange={(e) => setEditCaption(e.target.value)}
                  rows={editSheet.isFullscreen ? 10 : 5}
                  maxLength={500}
                  placeholder="本文"
                  className={`w-full rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] focus:bg-[var(--kn-surface)] px-3.5 py-2.5 text-[14px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none focus:ring-[1.5px] focus:ring-[var(--kn-border-focus)] resize-none transition-colors ${
                    editSheet.isFullscreen ? 'flex-1 min-h-[180px]' : ''
                  }`}
                />
              </div>
              <div className="shrink-0">
                <label className="block text-[12px] font-semibold text-[var(--kn-text-secondary)] mb-1">
                  場所
                </label>
                <input
                  type="text"
                  value={editSpotLabel}
                  onChange={(e) => setEditSpotLabel(e.target.value)}
                  maxLength={40}
                  placeholder="場所"
                  className="w-full min-h-[40px] rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] focus:bg-[var(--kn-surface)] px-3.5 py-2 text-[14px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none focus:ring-[1.5px] focus:ring-[var(--kn-border-focus)] transition-colors"
                />
              </div>
              {editError && (
                <p className="text-[12px] font-medium text-[var(--kn-status-danger)] shrink-0">{editError}</p>
              )}
            </div>
            <div className="mt-auto flex items-center gap-2 pt-1 shrink-0">
              <button
                type="button"
                disabled={editSaving}
                onClick={editSheet.animateClose}
                className="flex-1 h-11 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[14px] font-semibold text-[var(--kn-text-secondary)] transition-colors kn-press smooth-tap"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={editSaving || !editCaption.trim()}
                onClick={onSave}
                className="flex-1 h-11 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold disabled:opacity-40 transition-colors kn-press smooth-tap"
              >
                {editSaving ? '保存中...' : '保存する'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}

type OverlayValueKeys = Record<'FILTER_CSS' | 'FeedCommentsThread' | 'KomaEditorialVisual' | 'activeFollowingIds' | 'blockedAuthorNames' | 'blockedListOpen' | 'blockedListSheet' | 'blockedUserIds' | 'blockedUserSet' | 'closeImagePreview' | 'commentDraft' | 'commentSheet' | 'commentSheetPost' | 'composeTool' | 'composerError' | 'composerOpen' | 'composerSheet' | 'confirmImagePreview' | 'currentFreePeriod' | 'detailPost' | 'detailPostId' | 'editCaption' | 'editError' | 'editSaving' | 'editSpotLabel' | 'editingPostId' | 'eligibleGroupRooms' | 'feedInlineComposerRef' | 'feedNowMs' | 'feedPeerHints' | 'followSheetState' | 'followingSet' | 'fullscreenMedia' | 'handleAddComment' | 'handleComposerPhotoFiles' | 'handleComposerPhotos' | 'handleDeletePost' | 'handleHidePost' | 'handlePublishPost' | 'handleReeditComposerPhoto' | 'handleRetryAllFailedFeedPhotos' | 'handleRetryComposerPhoto' | 'handleReportPost' | 'handleSaveEditPost' | 'handleSendIcebreaker' | 'handleToggleFollowUser' | 'iceError' | 'iceMessage' | 'iceSheet' | 'icebreakerTarget' | 'imagePreviewTask' | 'isGuest' | 'isMasterUser' | 'knownFollowUsers' | 'komaProfiles' | 'myAvatarUrl' | 'myDoodleIdx' | 'myName' | 'myPageSwipe' | 'newCaption' | 'newFilter' | 'newPhotoMetaMap' | 'newPhotos' | 'newPhotosRef' | 'newSpot' | 'newTagsText' | 'newTitle' | 'onBlockUser' | 'onOpenLinkedGroup' | 'onOpenProfileSettings' | 'onSharePost' | 'onToast' | 'onUnblockUser' | 'openCommenterProfile' | 'openEditPostModal' | 'openPeerProfile' | 'openTalkRequestModal' | 'pendingConfirm' | 'photoInput' | 'photosUploading' | 'postMenuId' | 'posts' | 'profileAvatarPhotoIdx' | 'profileAvatarPreviewOpen' | 'profileFollowSummary' | 'profileGridPosts' | 'profileQuery' | 'profileSearchOpen' | 'profileTab' | 'profileVoicePlaying' | 'publishing' | 'renderFeedPostText' | 'renderFeedTimelinePost' | 'renderMyChrome' | 'replyTargetComment' | 'requests' | 'resolvedProfileTarget' | 'sentTodayCount' | 'setActiveTagFilter' | 'setBlockedListOpen' | 'setCommentDraft' | 'setComposeTool' | 'setComposerError' | 'setComposerOpen' | 'setDetailPostId' | 'setEditCaption' | 'setEditSpotLabel' | 'setEditingPostId' | 'setFollowSheetState' | 'setFullscreenMedia' | 'setIceError' | 'setIceMessage' | 'setNewCaption' | 'setNewFilter' | 'setNewPhotoMetaMap' | 'setNewPhotos' | 'setNewSpot' | 'setNewTagsText' | 'setNewTitle' | 'setPendingConfirm' | 'setPostMenuId' | 'setProfileAvatarPhotoIdx' | 'setProfileAvatarPreviewOpen' | 'setProfileQuery' | 'setProfileTab' | 'setProfileTarget' | 'setReplyTargetComment' | 'setShareFreePeriod' | 'setSharedGroupDraft' | 'setSlideIndices' | 'shareFreePeriod' | 'sharedGroupDraft' | 'slideIndices' | 'spotInput' | 'tagsInput' | 'toggleBookmark' | 'toggleLike' | 'toggleProfileVoice' | 'uni' | 'userId', any>;

export function CampusInstagramFeedOverlays({
  values,
  detailModal,
  commentAuthorPosts = [],
  onOpenCommentPost,
  onOpenCommentAuthor,
}: {
  values: OverlayValueKeys;
  detailModal: ReactNode;
  commentAuthorPosts?: readonly CampusFeedPost[];
  onOpenCommentPost?: (postId: string) => void;
  onOpenCommentAuthor?: (post: CampusFeedPost) => void;
}) {
  const [sheetCommentSort, setSheetCommentSort] = useState<'popular' | 'latest'>('popular');
  const {
    FILTER_CSS,
    FeedCommentsThread,
    KomaEditorialVisual,
    blockedAuthorNames,
    blockedListOpen,
    blockedListSheet,
    blockedUserIds,
    closeImagePreview,
    commentDraft,
    commentSheet,
    commentSheetPost,
    confirmImagePreview,
    detailPost,
    detailPostId,
    editCaption,
    editError,
    editSaving,
    editSpotLabel,
    editingPostId,
    feedNowMs,
    feedPeerHints,
    followSheetState,
    followingSet,
    fullscreenMedia,
    handleAddComment,
    handleDeletePost,
    handleHidePost,
    handleReportPost,
    handleSaveEditPost,
    handleSendIcebreaker,
    handleToggleFollowUser,
    iceError,
    iceMessage,
    iceSheet,
    icebreakerTarget,
    imagePreviewTask,
    isGuest,
    isMasterUser,
    knownFollowUsers,
    komaProfiles,
    myAvatarUrl,
    myDoodleIdx,
    myName,
    onBlockUser,
    onOpenLinkedGroup,
    onToast,
    onUnblockUser,
    openCommenterProfile,
    openEditPostModal,
    openPeerProfile,
    pendingConfirm,
    postMenuId,
    posts,
    profileAvatarPhotoIdx,
    profileAvatarPreviewOpen,
    renderFeedPostText,
    replyTargetComment,
    resolvedProfileTarget,
    sentTodayCount,
    setActiveTagFilter,
    setCommentDraft,
    setDetailPostId,
    setEditCaption,
    setEditSpotLabel,
    setEditingPostId,
    setFollowSheetState,
    setFullscreenMedia,
    setIceError,
    setIceMessage,
    setPendingConfirm,
    setPostMenuId,
    setProfileAvatarPhotoIdx,
    setProfileAvatarPreviewOpen,
    setReplyTargetComment,
    setSlideIndices,
    slideIndices,
    toggleBookmark,
    toggleLike,
    uni,
    userId
  } = values;
  return (
    <>
      <CampusInstagramPostOverlay values={values} />

      <InstagramFeedSearchOverlay values={values} />

      {/* KomaTomo Profile Avatar & Gallery Swipe Lightbox */}
      {resolvedProfileTarget && (() => {
        const galleryPhotos = resolvedProfileTarget.photos ?? [];
        const hasLeadingRepAvatar =
          galleryPhotos.length > 0 && !galleryPhotos[0]?.customUrl && !resolvedProfileTarget.avatarUrl;
        const visibleFaculty =
          resolvedProfileTarget.showFaculty === false ? null : resolvedProfileTarget.faculty;
        const visibleYear =
          resolvedProfileTarget.showGrade === false ? null : resolvedProfileTarget.year;
        const lightboxAge =
          resolvedProfileTarget.age &&
          resolvedProfileTarget.age !== '非公開' &&
          resolvedProfileTarget.age !== '未設定'
            ? resolvedProfileTarget.age
            : null;
        const subtitle = [[visibleFaculty, visibleYear].filter(Boolean).join(' '), uni, lightboxAge]
          .filter(Boolean)
          .join(' · ');
        return (
          <KomaAvatarLightbox
            open={profileAvatarPreviewOpen}
            name={resolvedProfileTarget.name}
            subtitle={subtitle}
            customPhotoUrl={resolvedProfileTarget.avatarUrl}
            doodleIdx={resolvedProfileTarget.doodleIdx}
            photos={galleryPhotos.length > 0 ? galleryPhotos : undefined}
            leadingAvatar={hasLeadingRepAvatar}
            photoIndex={profileAvatarPhotoIdx}
            onChangePhotoIndex={setProfileAvatarPhotoIdx}
            onClose={() => setProfileAvatarPreviewOpen(false)}
          />
        );
      })()}


      {detailModal}

      {/* Fullscreen Image Lightbox */}
      {fullscreenMedia && (() => {
        const fsPhotos =
          fullscreenMedia.post.photoUrls && fullscreenMedia.post.photoUrls.length > 0
            ? fullscreenMedia.post.photoUrls
            : fullscreenMedia.post.photoUrl
              ? [fullscreenMedia.post.photoUrl]
              : [];
        if (fsPhotos.length === 0) return null;
        const safeIdx = Math.max(0, Math.min(fsPhotos.length - 1, fullscreenMedia.index));
        const fsFilter = FILTER_CSS[fullscreenMedia.post.filterPreset ?? 'none'];
        const captionNode = fullscreenMedia.post.caption
          ? renderFeedPostText(formatInlineBodyPreviewText(fullscreenMedia.post.caption))
          : undefined;
        const metaText = [
          fullscreenMedia.post.spotLabel || '',
          formatNoticeRelativeDate(fullscreenMedia.post.createdAtIso || fullscreenMedia.post.createdAt, { now: feedNowMs }),
        ]
          .filter(Boolean)
          .join(' · ');
        return (
          <PhotoLightbox
            open
            items={fsPhotos.map((photoUrl: any,idx: any) => ({
              id: `${fullscreenMedia.post.id}:${idx}:${photoUrl}`,
              url: photoUrl,
              alt: fullscreenMedia.post.caption.slice(0, 32) || '投稿写真',
              title: fullscreenMedia.post.authorName,
              subtitle: fsPhotos.length > 1 ? `${idx + 1} / ${fsPhotos.length}` : undefined,
              caption: captionNode,
              metaText: metaText || undefined,
              filterClassName: fsFilter,
              fileName: `komanavi-feed-${idx + 1}.webp`,
            }))}
            index={safeIdx}
            onChangeIndex={(nextIdx: any) =>
              setFullscreenMedia({ ...fullscreenMedia, index: nextIdx })
            }
            onClose={() => setFullscreenMedia(null)}
            ariaLabel={`${fullscreenMedia.post.authorName}の投稿写真`}
            chromeMode="bar"
            allowSave
            indicatorMode="dots"
            stagePadding="none"
          />
        );
      })()}

      {/* Purpose-Tagged 1-Shot Talk Request Modal */}
      {icebreakerTarget && (
        <ModalPortal>
          <div ref={iceSheet.overlayRef} className={getExpandableSheetOverlayClass(iceSheet.isFullscreen, 'z-[60]')}>
            <div onClick={iceSheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
            <div
              ref={iceSheet.sheetRef}
              {...iceSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(iceSheet.isFullscreen, iceSheet.hasSheetInteracted, 'h-[74dvh]')}
            >
              <div
                ref={iceSheet.headerDragZoneRef}
                {...iceSheet.headerHandlers}
                className="px-5 pt-3 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={iceSheet.grabberProps} isFullscreen={iceSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-[16px] font-bold tracking-tight text-[var(--kn-text-primary)] truncate">
                      {icebreakerTarget.authorName}さんへトークリクエスト
                    </h3>
                    <p className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)] mt-0.5">
                      {isMasterUser
                        ? 'マスター権限 · リクエスト上限なし'
                        : `承認まで1通のみ送信可能 · 本日残り ${Math.max(0, MAX_DAILY_ICEBREAKERS - sentTodayCount)}/${MAX_DAILY_ICEBREAKERS}回`}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={iceSheet.animateClose}
                    className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 kn-press smooth-tap"
                  >
                    <CampusIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div
                ref={iceSheet.scrollRef}
                className={`flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 pt-5 flex flex-col gap-4 ${
                  iceSheet.isFullscreen ? 'pb-5' : 'safe-sheet-pb'
                }`}
              >
              <div
                className={`rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] p-4 flex flex-col focus-within:bg-[var(--kn-surface)] focus-within:border-[var(--kn-border-focus)] transition ${
                  iceSheet.isFullscreen ? 'flex-1 min-h-[200px]' : ''
                }`}
              >
                <textarea
                  rows={iceSheet.isFullscreen ? 8 : 3}
                  maxLength={180}
                  value={iceMessage}
                  onChange={(e: any) => {
                    setIceError(null);
                    setIceMessage(e.target.value);
                  }}
                  placeholder="メッセージ"
                  className={`w-full bg-transparent text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] leading-[1.7] outline-none resize-none ${
                    iceSheet.isFullscreen ? 'flex-1 min-h-[160px] text-[15px]' : 'text-[14px]'
                  }`}
                />
                <div className="flex justify-end text-[11px] font-num tabular-nums font-medium text-[var(--kn-text-muted)] shrink-0 pt-1">
                  {iceMessage.length}/180
                </div>
              </div>

              {iceError && (
                <p role="alert" className="px-1 text-[12px] font-semibold text-[var(--kn-status-danger)] shrink-0">
                  {iceError}
                </p>
              )}

              <button
                type="button"
                onClick={handleSendIcebreaker}
                className="mt-auto shrink-0 w-full h-[50px] rounded-[var(--kn-radius-md)] text-[14px] font-bold transition kn-press smooth-tap bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]"
              >
                リクエストを送る
              </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}


      {commentSheetPost && (
        <ModalPortal>
          <div ref={commentSheet.overlayRef} className={getExpandableSheetOverlayClass(commentSheet.isFullscreen, 'z-50')}>
            <div
              onClick={commentSheet.animateClose}
              className="absolute inset-0 kn-overlay-scrim kn-post-scrim-in"
            />
            <div
              ref={commentSheet.sheetRef}
              {...commentSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(commentSheet.isFullscreen, commentSheet.hasSheetInteracted, 'h-[74dvh]')}${
                commentSheet.hasSheetInteracted ? '' : ' kn-post-sheet-in'
              } shadow-[var(--kn-shadow-sheet)]`}
            >
              <div
                ref={commentSheet.headerDragZoneRef}
                {...commentSheet.headerHandlers}
                className="px-4 pt-2.5 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none bg-[var(--kn-surface)]"
              >
                <SheetGrabberBar grabberProps={commentSheet.grabberProps} isFullscreen={commentSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div className="w-9 shrink-0" />
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-[15px] font-bold text-[var(--kn-text-primary)]">コメント</h3>
                    {commentSheetPost.comments.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] text-[11px] font-bold font-num tabular-nums text-[var(--kn-text-secondary)]">
                        {commentSheetPost.comments.length}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={commentSheet.animateClose}
                    className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 kn-press smooth-tap"
                  >
                    <CampusIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Post Mini Context Header */}
              {(() => {
                const isSheetMine = commentSheetPost.authorId === userId;
                const sheetAv = isSheetMine
                  ? { doodleIdx: myDoodleIdx, photoUrl: myAvatarUrl }
                  : resolveFeedAvatar(
                      commentSheetPost.authorName,
                      myName,
                      myDoodleIdx,
                      myAvatarUrl,
                      feedPeerHints,
                      {
                        id: commentSheetPost.authorId,
                        doodleIdx: commentSheetPost.authorDoodleIdx,
                        avatarUrl: commentSheetPost.authorAvatarUrl,
                      }
                    );
                return (
                  <div className="px-4 py-2.5 bg-[var(--kn-surface)] border-b border-[var(--kn-border-subtle)] flex items-center gap-2.5 shrink-0 kn-post-stagger-1">
                    <div className="shrink-0 rounded-full ring-1 ring-[var(--kn-border-subtle)]">
                      <UserAvatar
                        doodleIdx={sheetAv.doodleIdx}
                        customPhotoUrl={sheetAv.photoUrl}
                        sizeClass="w-8 h-8 shrink-0"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-1.5 text-[12.5px] font-bold text-[var(--kn-text-primary)] truncate">
                        <span className="truncate">{commentSheetPost.authorName}</span>
                        <span className="font-normal font-num tabular-nums text-[11px] text-[var(--kn-text-muted)] shrink-0">
                          {formatNoticeRelativeDate(commentSheetPost.createdAtIso || commentSheetPost.createdAt, { now: feedNowMs })}
                        </span>
                      </div>
                      <p className="text-[12.5px] text-[var(--kn-text-secondary)] truncate mt-0.5">{formatInlineBodyPreviewText(commentSheetPost.caption)}</p>
                    </div>
                  </div>
                );
              })()}

              {/* Scrollable Comment Stream with Sort & Author Posts */}
              <div
                ref={commentSheet.scrollRef}
                className="flex-1 min-h-0 overflow-y-auto no-scrollbar bg-[var(--kn-surface)]"
              >
                <div className="px-4 pt-3 pb-4 space-y-3.5 kn-post-stagger-2">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setSheetCommentSort((prev) => (prev === 'popular' ? 'latest' : 'popular'))}
                      aria-label="コメントの並び替え"
                      className="koma-feed-sort-btn kn-press smooth-tap"
                    >
                      <span>{sheetCommentSort === 'popular' ? '人気順' : '新着順'}</span>
                      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" className="text-[var(--kn-text-muted)]">
                        <path d="M5.5 3v10m0-10L3.25 5.25M5.5 3l2.25 2.25M10.5 13V3m0 10l2.25-2.25M10.5 13l-2.25-2.25" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  </div>
                  <FeedCommentsThread
                    post={commentSheetPost}
                    myName={myName}
                    myDoodleIdx={myDoodleIdx}
                    myAvatarUrl={myAvatarUrl}
                    peerHints={feedPeerHints}
                    nowMs={feedNowMs}
                    sortMode={sheetCommentSort}
                    onReply={(commentId: any, parentId: any, authorName: any) =>
                      setReplyTargetComment({ postId: commentSheetPost.id, commentId, parentId, authorName })
                    }
                    onOpenAuthorProfile={openCommenterProfile}
                  />
                </div>
                {commentAuthorPosts.length > 0 && onOpenCommentPost && onOpenCommentAuthor && (
                  <>
                    <div className="koma-post-divider" aria-hidden="true" />
                    <CampusFeedAuthorPosts
                      posts={commentAuthorPosts}
                      nowMs={feedNowMs}
                      onOpenPost={onOpenCommentPost}
                      onOpenAuthor={() => onOpenCommentAuthor(commentSheetPost)}
                    />
                  </>
                )}
              </div>

              <CampusFeedCommentComposer
                postId={commentSheetPost.id}
                draft={commentDraft}
                reply={replyTargetComment}
                myDoodleIdx={myDoodleIdx}
                myAvatarUrl={myAvatarUrl}
                autoFocus
                onChange={setCommentDraft}
                onCancelReply={() => setReplyTargetComment(null)}
                onSend={handleAddComment}
              />
            </div>
          </div>
        </ModalPortal>
      )}

      {postMenuId && (() => {
        const menuPost = posts.find((item: any) => item.id === postMenuId);
        if (!menuPost) return null;
        const isMineMenu = menuPost.authorId === userId;
        const subtitle = formatInlineBodyPreviewText(menuPost.caption).split(/\r?\n/)[0]?.slice(0, 60) || undefined;
        return (
          <TossActionPopup
            open
            title={menuPost.authorName}
            subtitle={subtitle}
            dataAttr={{ 'data-feed-menu': 'true' }}
            actions={[
              ...(isMineMenu
                ? [
                    {
                      key: 'edit',
                      label: '投稿を編集',
                      onClick: () => {
                        setPostMenuId(null);
                        openEditPostModal(menuPost);
                      },
                    },
                  ]
                : []),
              ...(isMineMenu
                ? [
                    {
                      key: 'delete',
                      label: 'この投稿を削除',
                      tone: 'danger' as const,
                      onClick: () => {
                        setPostMenuId(null);
                        setPendingConfirm({
                          title: 'この投稿を削除しますか？',
                          message: '削除すると他の学生の画面からも消えます。',
                          confirmLabel: '削除する',
                          danger: true,
                          onConfirm: () => {
                            setPendingConfirm(null);
                            void handleDeletePost(menuPost.id);
                          },
                        });
                      },
                    },
                  ]
                : []),
              {
                key: 'hide',
                label: 'この投稿を非表示',
                onClick: () => {
                  setPostMenuId(null);
                  setPendingConfirm({
                    title: 'この投稿を非表示にしますか？',
                    message: 'この投稿をフィードから非表示にします。',
                    confirmLabel: '非表示にする',
                    onConfirm: () => {
                      setPendingConfirm(null);
                      handleHidePost(menuPost.id);
                    },
                  });
                },
              },
              ...(!isMineMenu
                ? [
                    ...(onBlockUser && menuPost.authorId
                      ? [
                          {
                            key: 'block',
                            label: 'この投稿者をブロック',
                            tone: 'danger' as const,
                            onClick: () => {
                              setPostMenuId(null);
                              setPendingConfirm({
                                title: `${menuPost.authorName}さんをブロックしますか？`,
                                message: '今後このユーザーの投稿がフィードに表示されなくなります。',
                                confirmLabel: 'ブロックする',
                                danger: true,
                                onConfirm: () => {
                                  setPendingConfirm(null);
                                  if (detailPostId === menuPost.id) setDetailPostId(null);
                                  void Promise.resolve(onBlockUser(menuPost.authorId, menuPost.authorName))
                                    .then(() => {
                                      onToast?.(`${menuPost.authorName}さんをブロックしました`);
                                    })
                                    .catch((error: any) => {
                                      onToast?.(error instanceof Error ? error.message : 'ブロックを保存できませんでした');
                                    });
                                },
                              });
                            },
                          },
                        ]
                      : []),
                    {
                      key: 'report',
                      label: '不適切な投稿を通報',
                      tone: 'danger' as const,
                      onClick: () => {
                        setPostMenuId(null);
                        setPendingConfirm({
                          title: 'この投稿を通報しますか？',
                          message: '規約違反として報告します（3件集まると自動で非表示になります）。',
                          confirmLabel: '通報する',
                          danger: true,
                          onConfirm: () => {
                            setPendingConfirm(null);
                            handleReportPost(menuPost.id);
                          },
                        });
                      },
                    },
                  ]
                : []),
            ]}
            onClose={() => setPostMenuId(null)}
          />
        );
      })()}

      {editingPostId && (
        <FeedEditPostSheet
          editCaption={editCaption}
          editError={editError}
          editSaving={editSaving}
          editSpotLabel={editSpotLabel}
          setEditCaption={setEditCaption}
          setEditSpotLabel={setEditSpotLabel}
          onClose={() => setEditingPostId(null)}
          onSave={() => void handleSaveEditPost()}
        />
      )}

      {blockedListOpen && onUnblockUser && (
        <ModalPortal>
          <div ref={blockedListSheet.overlayRef} className={getExpandableSheetOverlayClass(blockedListSheet.isFullscreen, 'z-[85]')}>
            <div onClick={blockedListSheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
            <div
              ref={blockedListSheet.sheetRef}
              {...blockedListSheet.bodyHandlers}
              role="dialog"
              aria-modal="true"
              aria-label="ブロック中のユーザー"
              className={`${getExpandableSheetFrameClass(blockedListSheet.isFullscreen, blockedListSheet.hasSheetInteracted, 'h-[74dvh]')} sm:max-w-[430px] shadow-[var(--kn-shadow-sheet)]`}
            >
              <div
                ref={blockedListSheet.headerDragZoneRef}
                {...blockedListSheet.headerHandlers}
                className="px-5 pt-2.5 pb-3.5 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={blockedListSheet.grabberProps} isFullscreen={blockedListSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[16px] font-bold text-[var(--kn-text-primary)]">ブロック中のユーザー</h3>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={blockedListSheet.animateClose}
                    className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 kn-press smooth-tap"
                  >
                    <CampusIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div ref={blockedListSheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-4 space-y-2 pb-[calc(1rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))]">
                {blockedUserIds.length === 0 ? (
                  <p className="py-8 text-center text-[13px] text-[var(--kn-text-secondary)]">
                    ブロック中のユーザーはいません
                  </p>
                ) : (
                  blockedUserIds.map((id: any) => {
                    const matchedProf = komaProfiles.find((kp: any) => kp.id === id);
                    const matchedPost = posts.find((p: any) => p.authorId === id);
                    const isUuidKey = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
                    const label =
                      matchedProf?.name ??
                      matchedPost?.authorName ??
                      (isUuidKey ? 'ブロック中のユーザー' : id);
                    return (
                      <div
                        key={id}
                        className="p-3 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-3 min-w-0"
                      >
                        <span className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">
                          {label}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            void Promise.resolve(onUnblockUser(id)).then((ok: any) => {
                              if (ok !== false) {
                                onToast?.('ブロックを解除しました');
                              }
                            });
                          }}
                          className="px-3 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[12px] font-bold text-[var(--kn-text-primary)] whitespace-nowrap shrink-0 kn-press smooth-tap"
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

      <CampusFollowListSheet
        open={followSheetState.open}
        targetUserId={followSheetState.targetUserId}
        targetName={followSheetState.targetName}
        initialKind={followSheetState.kind}
        currentUserId={userId}
        isGuest={isGuest}
        followingIds={followingSet}
        knownUsers={knownFollowUsers}
        onToggleFollow={handleToggleFollowUser}
        onClose={() => setFollowSheetState((prev: any) => ({ ...prev, open: false }))}
      />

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
