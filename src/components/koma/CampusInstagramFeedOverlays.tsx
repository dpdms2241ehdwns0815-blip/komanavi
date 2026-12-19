'use client';

import Image from 'next/image';
import { InstagramPostDetailOverlay } from '@/components/koma/InstagramPostDetailOverlay';
import { InstagramFeedSearchOverlay } from '@/components/koma/InstagramFeedSearchOverlay';
import { CampusFollowListSheet } from '@/components/koma/CampusFollowListSheet';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ImageUploadPreviewModal } from '@/components/ImageUploadPreviewModal';
import { InlineBodyComposer } from '@/components/InlineBodyComposer';
import { KomaAvatarLightbox } from '@/components/koma/KomaAvatarLightbox';
import { MAX_DAILY_ICEBREAKERS } from '@/lib/campusFeed';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { PhotoLightbox } from '@/components/PhotoLightbox';
import { TossActionPopup } from '@/components/TossActionPopup';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import { UserAvatar } from '@/components/UserAvatar';
import { formatInlineBodyPreviewText, remapInlineBodyMarkers, stripInlineImageMarkers } from '@/lib/inlineBodyImages';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass } from '@/lib/useSwipeToClose';
import { resolveKomaMemberAvatar as resolveFeedAvatar } from '@/components/koma/komaShared';

type OverlayValueKeys = Record<'FILTER_CSS' | 'FeedCommentsThread' | 'KomaEditorialVisual' | 'activeFollowingIds' | 'blockedAuthorNames' | 'blockedListOpen' | 'blockedListSheet' | 'blockedUserIds' | 'blockedUserSet' | 'closeImagePreview' | 'commentDraft' | 'commentSheet' | 'commentSheetPost' | 'composeTool' | 'composerError' | 'composerOpen' | 'composerSheet' | 'confirmImagePreview' | 'currentFreePeriod' | 'detailPost' | 'detailPostId' | 'editCaption' | 'editError' | 'editSaving' | 'editSpotLabel' | 'editingPostId' | 'eligibleGroupRooms' | 'feedInlineComposerRef' | 'feedNowMs' | 'feedPeerHints' | 'followSheetState' | 'followingSet' | 'fullscreenMedia' | 'handleAddComment' | 'handleComposerPhotos' | 'handleDeletePost' | 'handleHidePost' | 'handlePublishPost' | 'handleReportPost' | 'handleSaveEditPost' | 'handleSendIcebreaker' | 'handleToggleFollowUser' | 'iceError' | 'iceMessage' | 'iceSheet' | 'icebreakerTarget' | 'imagePreviewTask' | 'isGuest' | 'isMasterUser' | 'knownFollowUsers' | 'komaProfiles' | 'myAvatarUrl' | 'myDoodleIdx' | 'myName' | 'myPageSwipe' | 'newCaption' | 'newFilter' | 'newPhotos' | 'newPhotosRef' | 'newSpot' | 'newTagsText' | 'onBlockUser' | 'onOpenLinkedGroup' | 'onOpenProfileSettings' | 'onToast' | 'onUnblockUser' | 'openCommenterProfile' | 'openEditPostModal' | 'openPeerProfile' | 'openTalkRequestModal' | 'pendingConfirm' | 'photoInput' | 'photosUploading' | 'postMenuId' | 'posts' | 'profileAvatarPhotoIdx' | 'profileAvatarPreviewOpen' | 'profileFollowSummary' | 'profileGridPosts' | 'profileQuery' | 'profileSearchOpen' | 'profileTab' | 'profileVoicePlaying' | 'publishing' | 'renderFeedPostText' | 'renderFeedTimelinePost' | 'renderMyChrome' | 'replyTargetComment' | 'requests' | 'resolvedProfileTarget' | 'sentTodayCount' | 'setActiveTagFilter' | 'setBlockedListOpen' | 'setCommentDraft' | 'setComposeTool' | 'setComposerError' | 'setComposerOpen' | 'setDetailPostId' | 'setEditCaption' | 'setEditSpotLabel' | 'setEditingPostId' | 'setFollowSheetState' | 'setFullscreenMedia' | 'setIceError' | 'setIceMessage' | 'setNewCaption' | 'setNewFilter' | 'setNewPhotos' | 'setNewSpot' | 'setNewTagsText' | 'setPendingConfirm' | 'setPostMenuId' | 'setProfileAvatarPhotoIdx' | 'setProfileAvatarPreviewOpen' | 'setProfileQuery' | 'setProfileTab' | 'setProfileTarget' | 'setReplyTargetComment' | 'setShareFreePeriod' | 'setSharedGroupDraft' | 'setSlideIndices' | 'shareFreePeriod' | 'sharedGroupDraft' | 'slideIndices' | 'spotInput' | 'tagsInput' | 'toggleBookmark' | 'toggleLike' | 'toggleProfileVoice' | 'uni' | 'userId', any>;

export function CampusInstagramFeedOverlays({ values }: { values: OverlayValueKeys }) {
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
    composeTool,
    composerError,
    composerOpen,
    composerSheet,
    confirmImagePreview,
    currentFreePeriod,
    detailPost,
    detailPostId,
    editCaption,
    editError,
    editSaving,
    editSpotLabel,
    editingPostId,
    eligibleGroupRooms,
    feedInlineComposerRef,
    feedNowMs,
    feedPeerHints,
    followSheetState,
    followingSet,
    fullscreenMedia,
    handleAddComment,
    handleComposerPhotos,
    handleDeletePost,
    handleHidePost,
    handlePublishPost,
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
    newCaption,
    newFilter,
    newPhotos,
    newPhotosRef,
    newSpot,
    newTagsText,
    onBlockUser,
    onOpenLinkedGroup,
    onToast,
    onUnblockUser,
    openCommenterProfile,
    openEditPostModal,
    openPeerProfile,
    pendingConfirm,
    photoInput,
    photosUploading,
    postMenuId,
    posts,
    profileAvatarPhotoIdx,
    profileAvatarPreviewOpen,
    publishing,
    renderFeedPostText,
    replyTargetComment,
    resolvedProfileTarget,
    sentTodayCount,
    setActiveTagFilter,
    setCommentDraft,
    setComposeTool,
    setComposerError,
    setComposerOpen,
    setDetailPostId,
    setEditCaption,
    setEditSpotLabel,
    setEditingPostId,
    setFollowSheetState,
    setFullscreenMedia,
    setIceError,
    setIceMessage,
    setNewCaption,
    setNewFilter,
    setNewPhotos,
    setNewSpot,
    setNewTagsText,
    setPendingConfirm,
    setPostMenuId,
    setProfileAvatarPhotoIdx,
    setProfileAvatarPreviewOpen,
    setReplyTargetComment,
    setShareFreePeriod,
    setSharedGroupDraft,
    setSlideIndices,
    shareFreePeriod,
    sharedGroupDraft,
    slideIndices,
    spotInput,
    tagsInput,
    toggleBookmark,
    toggleLike,
    uni,
    userId
  } = values;
  return (
    <>
      {composerOpen && (
        <ModalPortal>
          <div ref={composerSheet.overlayRef} className="fixed inset-0 z-[100] bg-[var(--kn-surface)]">
            <div
              ref={composerSheet.sheetRef}
              data-editor="feed"
              {...composerSheet.bodyHandlers}
              className="absolute inset-0 flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden rounded-none bg-[var(--kn-surface)] pb-[var(--sab)]"
            >
              <div
                ref={composerSheet.headerDragZoneRef}
                {...composerSheet.headerHandlers}
                className="shrink-0 select-none"
              >
                <div className="kn-compose-head">
                  <button type="button" aria-label="投稿を閉じる" onClick={() => { setComposerOpen(false); setComposeTool(null); }}>
                    <CampusIcon name="back" className="w-6 h-6" />
                  </button>
                  <span />
                  <span />
                </div>
              </div>
              <div ref={composerSheet.scrollRef} className="kn-feed-paper flex flex-col flex-1 min-h-0 overflow-y-auto no-scrollbar">
                <div className="kn-byline">
                  <UserAvatar doodleIdx={myDoodleIdx} customPhotoUrl={myAvatarUrl} sizeClass="h-8 w-8 shrink-0" />
                  <span className="truncate">{myName || 'あなた'}</span>
                  {currentFreePeriod && (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={shareFreePeriod}
                      onClick={() => setShareFreePeriod((v: any) => !v)}
                      className={`ml-auto inline-flex items-center gap-1.5 px-2.5 py-1 kn-control text-[11px] font-bold shrink-0 transition-colors smooth-tap ${
                        shareFreePeriod
                          ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                      }`}
                    >
                      <span>{currentFreePeriod.label}</span>
                      <span className="text-[11px] opacity-85">{shareFreePeriod ? 'ON' : 'OFF'}</span>
                    </button>
                  )}
                </div>
              {/* Attached Group Recruitment Card Badge */}
              {sharedGroupDraft && (
                <div className="px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] flex items-center justify-center shrink-0">
                      <CampusIcon name="users" className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">募集を添付中</div>
                      <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">{sharedGroupDraft.title}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="グループの添付を外す"
                    onClick={() => setSharedGroupDraft(null)}
                    className="w-7 h-7 rounded-full bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0"
                  >
                    <CampusIcon name="close" className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
                <div className="kn-feed-writing">
                  <InlineBodyComposer
                    composerRef={feedInlineComposerRef}
                    value={newCaption}
                    onChange={(nextVal: any) => {
                      setComposerError(null);
                      setNewCaption(nextVal);
                    }}
                    images={newPhotos.map((src: any) => ({
                      key: src,
                      url: src,
                      filterClassName: FILTER_CSS[newFilter],
                    }))}
                    maxImages={4}
                    ariaLabel="投稿本文"
                    minRows={4}
                    maxVisibleChars={140}
                    textareaClassName="text-[16px] leading-[1.7]"
                    placeholder="本文を入力（カーソル位置に画像を挿入できます）"
                    onRemoveImage={(key: any) => {
                      const prevPhotos = newPhotosRef.current;
                      const nextPhotos = prevPhotos.filter((p: any) => p !== key);
                      setNewPhotos(nextPhotos);
                      setNewCaption((cap: any) => remapInlineBodyMarkers(cap, prevPhotos, nextPhotos));
                    }}
                    onRequestPickInlineImage={() => photoInput.current?.click()}
                  />
                </div>
                {newPhotos.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-4 gap-2">
                      {newPhotos.map((src: any,i: any) => (
                        <div key={i} className="relative aspect-square rounded-2xl overflow-hidden border border-[var(--kn-border-subtle)]">
                          <Image src={src} alt="" fill sizes="100px" className={`object-cover ${FILTER_CSS[newFilter]}`} />
                          <button
                            type="button"
                            onClick={() => {
                              const prevPhotos = newPhotosRef.current;
                              const nextPhotos = prevPhotos.filter((_: any,idx: any) => idx !== i);
                              setNewPhotos(nextPhotos);
                              setNewCaption((cap: any) => remapInlineBodyMarkers(cap, prevPhotos, nextPhotos));
                            }}
                            aria-label="写真を削除"
                            className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center"
                          >
                            <CampusIcon name="close" className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                      {newPhotos.length < 4 && (
                        <label className="aspect-square rounded-2xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] flex flex-col items-center justify-center text-[20px] text-[var(--kn-text-secondary)] cursor-pointer transition">
                          +
                          <input type="file" accept={UNIVERSAL_IMAGE_ACCEPT} multiple className="hidden" onChange={(e: any) => handleComposerPhotos(e)} />
                        </label>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {(
                        [
                          { id: 'none', label: 'オリジナル' },
                          { id: 'film', label: 'フィルム風' },
                          { id: 'mono', label: 'モノクロ' },
                          { id: 'vivid', label: '鮮やか' },
                        ] as const
                      ).map((f: any) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setNewFilter(f.id)}
                          className={`px-3 py-1.5 kn-control text-[11px] font-semibold transition ${
                            newFilter === f.id
                              ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                              : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <div className="kn-write-tools">
                {composerError && <p role="alert" className="px-5 text-[13px] text-[var(--kn-status-danger)]">{composerError}</p>}
                {(composeTool === 'spot' || newSpot) && <label>
                  <CampusIcon name="pin" className="w-4 h-4" />
                  <input ref={spotInput} type="text" maxLength={32} value={newSpot} aria-label="場所" placeholder="場所を入力"
                    onChange={e => setNewSpot(e.target.value)} />
                  <button type="button" aria-label="場所を削除" onClick={() => { setNewSpot(''); setComposeTool(null); }}>×</button>
                </label>}
                {(composeTool === 'tags' || newTagsText) && <label>
                  <span className="text-[var(--kn-brand)]">#</span>
                  <input ref={tagsInput} type="text" maxLength={60} value={newTagsText} aria-label="タグ" placeholder="スペースで区切って入力"
                    onChange={e => setNewTagsText(e.target.value)} />
                  <button type="button" aria-label="タグを削除" onClick={() => { setNewTagsText(''); setComposeTool(null); }}>×</button>
                </label>}
                <div className="kn-write-meta">
                  <span>{newPhotos.length ? '写真 ' + newPhotos.length + '/4 · 位置情報は自動削除' : ''}</span>
                  <span className="kn-count">{Math.max(0, 140 - stripInlineImageMarkers(newCaption).length)}</span>
                </div>
                {composeTool === 'group' && eligibleGroupRooms.length > 0 && (
                  <div className="px-4 pb-2 space-y-1.5">
                    <div className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                      参加中・作成した募集を添付（1件）
                    </div>
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                      {eligibleGroupRooms.map((room: any) => {
                        const selected = sharedGroupDraft?.id === room.id;
                        return (
                          <button
                            key={room.id}
                            type="button"
                            onClick={() => {
                              setSharedGroupDraft(
                                selected ? null : { id: room.id, title: room.title, category: room.category }
                              );
                              setComposeTool(null);
                            }}
                            className={`px-3 py-1.5 kn-control text-[12px] font-semibold shrink-0 max-w-[200px] truncate transition-colors smooth-tap ${
                              selected
                                ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                                : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)]'
                            }`}
                          >
                            {room.title}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="kn-tool-row">
                  <input ref={photoInput} type="file" accept={UNIVERSAL_IMAGE_ACCEPT} multiple hidden onChange={e => handleComposerPhotos(e)} />
                  <button type="button" disabled={newPhotos.length >= 4 || photosUploading} onClick={() => photoInput.current?.click()}>
                    <CampusIcon name="camera" className="w-5 h-5" />写真
                  </button>
                  <button type="button" aria-pressed={!!newSpot || composeTool === 'spot'} onClick={() => {
                    setComposeTool('spot'); requestAnimationFrame(() => spotInput.current?.focus());
                  }}><CampusIcon name="pin" className="w-5 h-5" />場所</button>
                  <button type="button" aria-pressed={!!newTagsText || composeTool === 'tags'} onClick={() => {
                    setComposeTool('tags'); requestAnimationFrame(() => tagsInput.current?.focus());
                  }}><b className="text-[19px]">#</b>タグ</button>
                  {eligibleGroupRooms.length > 0 && (
                    <button
                      type="button"
                      aria-pressed={Boolean(sharedGroupDraft) || composeTool === 'group'}
                      onClick={() => setComposeTool((cur: any) => (cur === 'group' ? null : 'group'))}
                    >
                      <CampusIcon name="users" className="w-5 h-5" />募集
                    </button>
                  )}
                  <button type="button" aria-label="キーボードを閉じる" className="ml-auto" onClick={e => {
                    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
                    e.currentTarget.blur(); setComposeTool(null);
                  }}><CampusIcon name="chevronDown" className="w-5 h-5" /></button>
                </div>
                <div className="px-5 pt-2 pb-[max(14px,var(--sab))]">
                  <button
                    type="button"
                    aria-label="投稿する"
                    disabled={photosUploading || publishing}
                    onClick={() => void handlePublishPost()}
                    className="w-full h-12 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[15px] font-bold disabled:opacity-45 transition-colors smooth-tap"
                  >
                    {photosUploading ? '準備中…' : publishing ? '投稿中…' : '投稿する'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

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


      <InstagramPostDetailOverlay values={values} />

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
            <div onClick={iceSheet.animateClose} className="absolute inset-0 bg-[#191F28]/50 anim-fade" />
            <div
              ref={iceSheet.sheetRef}
              {...iceSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(iceSheet.isFullscreen, iceSheet.hasSheetInteracted, 'h-[74dvh]')}
            >
              <div
                ref={iceSheet.headerDragZoneRef}
                {...iceSheet.headerHandlers}
                className="px-5 pt-3 pb-3 border-b border-black/[0.06] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={iceSheet.grabberProps} isFullscreen={iceSheet.isFullscreen} />
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-[16px] font-bold tracking-tight text-ink-primary">
                      {icebreakerTarget.authorName}さんへトークリクエスト
                    </h3>
                    <p className="text-[11px] text-[var(--kn-text-muted)] mt-0.5">
                      {isMasterUser
                        ? 'マスター権限 · リクエスト上限なし'
                        : `承認まで1通のみ送信可能 · 本日残り ${Math.max(0, MAX_DAILY_ICEBREAKERS - sentTodayCount)}/${MAX_DAILY_ICEBREAKERS}回`}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={iceSheet.animateClose}
                    className="w-8 h-8 rounded-full bg-surface-subtle text-ink-secondary flex items-center justify-center smooth-tap"
                  >
                    <CampusIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div
                ref={iceSheet.scrollRef}
                className={`flex-1 min-h-0 overflow-y-auto no-scrollbar p-5 flex flex-col gap-4 ${
                  iceSheet.isFullscreen ? 'pb-5' : ''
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
                  placeholder="ひとことメッセージ（任意）"
                  className={`w-full bg-transparent text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] leading-[1.7] outline-none resize-none ${
                    iceSheet.isFullscreen ? 'flex-1 min-h-[160px] text-[15px]' : 'text-[13px]'
                  }`}
                />
                <div className="flex justify-end text-[11px] font-num font-medium text-[var(--kn-text-muted)] shrink-0 pt-1">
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
                className="mt-auto shrink-0 w-full h-[50px] rounded-2xl text-[14px] font-bold transition smooth-tap bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)]"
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
              className="absolute inset-0 bg-black/40 anim-fade"
            />
            <div
              ref={commentSheet.sheetRef}
              {...commentSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(commentSheet.isFullscreen, commentSheet.hasSheetInteracted, 'h-[74dvh]')} shadow-[var(--kn-shadow-sheet)]`}
            >
              <div
                ref={commentSheet.headerDragZoneRef}
                {...commentSheet.headerHandlers}
                className="px-4 pt-2.5 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none bg-[var(--kn-surface)]"
              >
                <SheetGrabberBar grabberProps={commentSheet.grabberProps} isFullscreen={commentSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div className="w-8" />
                  <h3 className="text-[15px] font-bold text-[var(--kn-text-primary)]">
                    コメント {commentSheetPost.comments.length > 0 ? `(${commentSheetPost.comments.length})` : ''}
                  </h3>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={commentSheet.animateClose}
                    className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] flex items-center justify-center smooth-tap"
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
                  <div className="px-4 py-2.5 bg-[var(--kn-surface-subtle)] border-b border-[var(--kn-border-subtle)] flex items-center gap-2.5 shrink-0">
                    <UserAvatar
                      doodleIdx={sheetAv.doodleIdx}
                      customPhotoUrl={sheetAv.photoUrl}
                      sizeClass="w-8 h-8 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate">
                        {commentSheetPost.authorName}
                        <span className="font-normal text-[var(--kn-text-secondary)] ml-1.5">
                          {formatNoticeRelativeDate(commentSheetPost.createdAtIso || commentSheetPost.createdAt, { now: feedNowMs })}
                        </span>
                      </div>
                      <p className="text-[12px] text-[var(--kn-text-secondary)] truncate">{commentSheetPost.caption}</p>
                    </div>
                  </div>
                );
              })()}

              {/* Scrollable Comment Stream with Nested Replies */}
              <div
                ref={commentSheet.scrollRef}
                className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-3.5 bg-[var(--kn-surface)]"
              >
                <FeedCommentsThread
                  post={commentSheetPost}
                  myName={myName}
                  myDoodleIdx={myDoodleIdx}
                  myAvatarUrl={myAvatarUrl}
                  peerHints={feedPeerHints}
                  nowMs={feedNowMs}
                  onReply={(commentId: any,parentId: any,authorName: any) =>
                    setReplyTargetComment({ postId: commentSheetPost.id, commentId, parentId, authorName })
                  }
                  onOpenAuthorProfile={openCommenterProfile}
                />
              </div>


              <div className="border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] shrink-0">
                {replyTargetComment?.postId === commentSheetPost.id && (
                  <div className="px-4 py-1.5 bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-2 text-[11px] text-[var(--kn-text-secondary)]">
                    <span className="truncate font-medium">
                      ↪ <strong className="text-[var(--kn-text-primary)]">{replyTargetComment.authorName}</strong>さんへ返信中
                    </span>
                    <button
                      type="button"
                      aria-label="返信をキャンセル"
                      onClick={() => setReplyTargetComment(null)}
                      className="text-[var(--kn-text-secondary)] font-bold px-1.5 py-0.5"
                    >
                      ✕
                    </button>
                  </div>
                )}
                <div className="px-3.5 pt-2.5 pb-[calc(0.625rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-3 flex items-center gap-2">
                  <UserAvatar doodleIdx={myDoodleIdx} customPhotoUrl={myAvatarUrl} sizeClass="w-8 h-8 shrink-0" />
                  <div className="flex-1 flex items-center gap-1.5 bg-[var(--kn-surface-subtle)] focus-within:bg-[#FFFFFF] focus-within:ring-[1.5px] focus-within:ring-[#191F28] kn-control px-3.5 py-1.5 transition">
                    <input
                      type="text"
                      maxLength={140}
                      autoFocus
                      value={commentDraft}
                      onChange={(e: any) => setCommentDraft(e.target.value)}
                      onKeyDown={(e: any) => {
                        if (e.key === 'Enter' && commentDraft.trim()) {
                          e.preventDefault();
                          handleAddComment(commentSheetPost.id);
                        }
                      }}
                      placeholder={
                        replyTargetComment?.postId === commentSheetPost.id
                          ? `${replyTargetComment.authorName}さんへ返信`
                          : 'コメントを入力'
                      }
                      className="flex-1 min-w-0 bg-transparent text-[12px] text-ink-primary placeholder:text-[var(--kn-text-muted)] outline-none"
                    />
                    <button
                      type="button"
                      disabled={!commentDraft.trim()}
                      onClick={() => handleAddComment(commentSheetPost.id)}
                      className="px-3 py-1 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold shrink-0 disabled:opacity-35 smooth-tap"
                    >
                      投稿
                    </button>
                  </div>
                </div>
              </div>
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
              ...(isMineMenu || isMasterUser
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
        <ModalPortal>
          <div className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div
              onClick={() => {
                if (!editSaving) setEditingPostId(null);
              }}
              className="absolute inset-0 bg-[#191F28]/40 anim-fade"
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="投稿を編集"
              className="relative w-full sm:max-w-[420px] bg-[var(--kn-surface)] rounded-t-3xl sm:rounded-3xl p-5 space-y-4 shadow-[var(--kn-shadow-lg)] anim-fade-up pb-[calc(1.25rem+var(--kn-sheet-content-safe-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-5"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[16px] font-bold text-[var(--kn-text-primary)]">投稿を編集</h3>
                <button
                  type="button"
                  aria-label="閉じる"
                  disabled={editSaving}
                  onClick={() => setEditingPostId(null)}
                  className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center smooth-tap"
                >
                  <CampusIcon name="close" className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-3">
                <div>
                  <label className="block text-[12px] font-semibold text-[var(--kn-text-secondary)] mb-1">
                    本文
                  </label>
                  <textarea
                    value={editCaption}
                    onChange={(e: any) => setEditCaption(e.target.value)}
                    rows={5}
                    maxLength={500}
                    placeholder="いまのキャンパスでの出来事を書こう..."
                    className="w-full rounded-2xl bg-[var(--kn-surface-subtle)] px-3.5 py-2.5 text-[14px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none focus:ring-[1.5px] focus:ring-[#3182F6] resize-none"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[var(--kn-text-secondary)] mb-1">
                    場所・スポット（任意）
                  </label>
                  <input
                    type="text"
                    value={editSpotLabel}
                    onChange={(e: any) => setEditSpotLabel(e.target.value)}
                    maxLength={40}
                    placeholder="例: 安田講堂前・図書館"
                    className="w-full rounded-xl bg-[var(--kn-surface-subtle)] px-3.5 py-2 text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none focus:ring-[1.5px] focus:ring-[#3182F6]"
                  />
                </div>
                {editError && (
                  <p className="text-[12px] font-medium text-[#F04452]">{editError}</p>
                )}
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={editSaving}
                  onClick={() => setEditingPostId(null)}
                  className="flex-1 h-11 rounded-2xl bg-[var(--kn-surface-subtle)] text-[14px] font-semibold text-[var(--kn-text-secondary)] smooth-tap"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  disabled={editSaving || !editCaption.trim()}
                  onClick={() => void handleSaveEditPost()}
                  className="flex-1 h-11 rounded-2xl bg-[#3182F6] text-white text-[14px] font-bold disabled:opacity-40 smooth-tap"
                >
                  {editSaving ? '保存中...' : '保存する'}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {blockedListOpen && onUnblockUser && (
        <ModalPortal>
          <div ref={blockedListSheet.overlayRef} className={getExpandableSheetOverlayClass(blockedListSheet.isFullscreen, 'z-[85]')}>
            <div onClick={blockedListSheet.animateClose} className="absolute inset-0 bg-[#191F28]/40 anim-fade" />
            <div
              ref={blockedListSheet.sheetRef}
              {...blockedListSheet.bodyHandlers}
              role="dialog"
              aria-modal="true"
              aria-label="ブロック中のユーザー"
              className={`${getExpandableSheetFrameClass(blockedListSheet.isFullscreen, blockedListSheet.hasSheetInteracted, 'h-[74dvh]')} sm:max-w-[430px] shadow-[var(--kn-shadow-lg)]`}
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
                    className="w-9 h-9 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center smooth-tap"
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
                        className="p-3 rounded-[16px] bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-3 min-w-0"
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
