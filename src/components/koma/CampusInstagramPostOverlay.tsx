'use client';

import { useState } from 'react';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { InlineBodyComposer } from '@/components/InlineBodyComposer';
import { ModalPortal } from '@/components/ModalPortal';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import { UserAvatar } from '@/components/UserAvatar';
import { hapticLight } from '@/lib/haptics';
import { remapInlineBodyMarkers, stripInlineImageMarkers } from '@/lib/inlineBodyImages';

const QUICK_SPOT_PRESETS = ['図書館', '学食', 'カフェ', '教室', '中庭'] as const;
const QUICK_TAG_PRESETS = ['日常', 'カフェ', 'ランチ', '勉強', 'サークル', 'キャンパス'] as const;
const PHOTO_FILTER_OPTIONS = [
  { id: 'none', label: 'オリジナル' },
  { id: 'vivid', label: 'クリア' },
  { id: 'film', label: 'フィルム' },
  { id: 'mono', label: 'モノクロ' },
] as const;

export interface CampusInstagramPostOverlayProps {
  values: Record<
    'FILTER_CSS'
    | 'composerOpen'
    | 'composerSheet'
    | 'setComposerOpen'
    | 'setComposeTool'
    | 'myDoodleIdx'
    | 'myAvatarUrl'
    | 'myName'
    | 'uni'
    | 'sharedGroupDraft'
    | 'setSharedGroupDraft'
    | 'feedInlineComposerRef'
    | 'newTitle'
    | 'setNewTitle'
    | 'newCaption'
    | 'setComposerError'
    | 'setNewCaption'
    | 'newPhotos'
    | 'newPhotoMetaMap'
    | 'setNewPhotoMetaMap'
    | 'newFilter'
    | 'newPhotosRef'
    | 'setNewPhotos'
    | 'photoInput'
    | 'handleComposerPhotos'
    | 'handleComposerPhotoFiles'
    | 'handleReeditComposerPhoto'
    | 'handleRetryComposerPhoto'
    | 'handleRetryAllFailedFeedPhotos'
    | 'setNewFilter'
    | 'composeTool'
    | 'newSpot'
    | 'spotInput'
    | 'setNewSpot'
    | 'newTagsText'
    | 'tagsInput'
    | 'setNewTagsText'
    | 'eligibleGroupRooms'
    | 'composerError'
    | 'photosUploading'
    | 'publishing'
    | 'handlePublishPost',
    any
  >;
}

export function CampusInstagramPostOverlay({ values }: CampusInstagramPostOverlayProps) {
  const {
    FILTER_CSS,
    composerOpen,
    composerSheet,
    setComposerOpen,
    setComposeTool,
    myDoodleIdx,
    myAvatarUrl,
    myName,
    uni,
    sharedGroupDraft,
    setSharedGroupDraft,
    feedInlineComposerRef,
    newTitle = '',
    setNewTitle,
    newCaption,
    setComposerError,
    setNewCaption,
    newPhotos,
    newPhotoMetaMap,
    setNewPhotoMetaMap,
    newFilter,
    setNewFilter,
    newPhotosRef,
    setNewPhotos,
    photoInput,
    handleComposerPhotos,
    handleComposerPhotoFiles,
    handleReeditComposerPhoto,
    handleRetryComposerPhoto,
    handleRetryAllFailedFeedPhotos,
    composeTool,
    newSpot,
    spotInput,
    setNewSpot,
    newTagsText,
    tagsInput,
    setNewTagsText,
    eligibleGroupRooms,
    composerError,
    photosUploading,
    publishing,
    handlePublishPost,
  } = values;

  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const [isDragOverCanvas, setIsDragOverCanvas] = useState(false);

  const visibleTitleLen = newTitle.trim().length;
  const visibleBodyLen = stripInlineImageMarkers(newCaption).trim().length;
  const totalVisibleLen = visibleTitleLen + visibleBodyLen;
  const remainingChars = Math.max(0, 140 - totalVisibleLen);
  const progressRatio = Math.min(1, totalVisibleLen / 140);
  const ringCircumference = 2 * Math.PI * 7;
  const ringStrokeDashoffset = ringCircumference * (1 - progressRatio);
  const ringColor =
    remainingChars === 0
      ? '#F04452'
      : remainingChars <= 20
        ? '#FE9800'
        : 'var(--kn-brand)';

  const uploadingPhotoKeys = newPhotos.filter(
    (key: string) => newPhotoMetaMap?.[key]?.status === 'uploading'
  );
  const errorPhotoKeys = newPhotos.filter(
    (key: string) => newPhotoMetaMap?.[key]?.status === 'error'
  );
  const isUploadingAnyPhoto = Boolean(photosUploading || uploadingPhotoKeys.length > 0);
  const avgUploadPct =
    uploadingPhotoKeys.length > 0
      ? Math.round(
          uploadingPhotoKeys.reduce(
            (sum: number, key: string) => sum + (newPhotoMetaMap?.[key]?.progress ?? 10),
            0
          ) / uploadingPhotoKeys.length
        )
      : photosUploading
        ? 18
        : 0;
  const completedPhotoCount = Math.max(0, newPhotos.length - uploadingPhotoKeys.length - errorPhotoKeys.length);

  const parsedTagList: string[] = newTagsText
    .split(/[,、\s#]+/)
    .map((t: string) => t.trim())
    .filter((t: string, idx: number, arr: string[]) => t.length > 0 && arr.indexOf(t) === idx);

  const canPublish =
    !isUploadingAnyPhoto &&
    errorPhotoKeys.length === 0 &&
    !publishing &&
    (totalVisibleLen > 0 || newPhotos.length > 0);
  const hasUnsavedContent =
    visibleTitleLen > 0 ||
    visibleBodyLen > 0 ||
    newPhotos.length > 0 ||
    newSpot.trim().length > 0 ||
    newTagsText.trim().length > 0 ||
    Boolean(sharedGroupDraft);

  const revokePhotoMetaPreview = (key: string) => {
    const localUrl = newPhotoMetaMap?.[key]?.localPreviewUrl;
    if (localUrl && typeof localUrl === 'string' && localUrl.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(localUrl);
      } catch {
        // Ignore revoke failure
      }
    }
  };

  const handleRequestClose = () => {
    if (hasUnsavedContent && !publishing) {
      setDiscardDialogOpen(true);
      return;
    }
    setComposerOpen(false);
    setComposeTool(null);
  };

  const handleConfirmDiscard = () => {
    setDiscardDialogOpen(false);
    for (const key of newPhotosRef.current) {
      revokePhotoMetaPreview(key);
    }
    setNewTitle?.('');
    setNewCaption('');
    setNewSpot('');
    setNewTagsText('');
    setNewPhotos([]);
    setNewPhotoMetaMap?.({});
    setNewFilter?.('none');
    setSharedGroupDraft(null);
    setComposerError(null);
    setComposeTool(null);
    setComposerOpen(false);
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && canPublish) {
      e.preventDefault();
      void handlePublishPost();
    }
  };

  const handleCanvasPaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items || items.length === 0 || !handleComposerPhotoFiles) return;
    const pastedFiles: File[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) pastedFiles.push(f);
      }
    }
    if (pastedFiles.length > 0) {
      e.preventDefault();
      handleComposerPhotoFiles(pastedFiles);
    }
  };

  const handleCanvasDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOverCanvas(false);
    if (!handleComposerPhotoFiles) return;
    const dropped = Array.from(e.dataTransfer?.files ?? []).filter((f) => f.type.startsWith('image/') || /\.(heic|heif|avif|webp|png|jpe?g)$/i.test(f.name));
    if (dropped.length > 0) {
      handleComposerPhotoFiles(dropped);
    }
  };

  return (
    <>
      {composerOpen && (
        <ModalPortal>
          <div ref={composerSheet.overlayRef} className="fixed inset-0 z-[100] bg-[var(--kn-surface)] lg:left-[82px] xl:left-[238px] md:bg-[#191F28]/5 lg:bg-[#FFFFFF] md:flex md:items-center md:justify-center md:p-6">
            <div
              ref={composerSheet.sheetRef}
              data-editor="feed"
              onKeyDown={handleComposerKeyDown}
              {...composerSheet.bodyHandlers}
              className="absolute inset-0 md:relative md:inset-auto flex h-[100dvh] md:h-[min(86dvh,820px)] lg:h-[min(90dvh,880px)] max-h-[100dvh] md:max-h-[90dvh] w-full md:max-w-[680px] lg:max-w-[920px] flex-col overflow-hidden rounded-none md:rounded-[26px] md:border md:border-[#E8ECF2] md:shadow-[0_20px_56px_rgba(25,31,40,0.14)] bg-[#FFFFFF] pb-[var(--sab)] md:pb-0 kn-tablet-modal-pop"
            >
              {/* Toss-style minimal top bar: Back arrow left, clean blue text CTA right */}
              <header
                data-app-header
                ref={composerSheet.headerDragZoneRef}
                {...composerSheet.headerHandlers}
                className="relative flex shrink-0 items-center justify-between gap-2 px-5 pb-2.5 pt-[calc(var(--sat)+10px)] select-none bg-[var(--kn-surface)]"
              >
                <button
                  type="button"
                  aria-label="投稿を閉じる"
                  onClick={handleRequestClose}
                  className="flex h-10 w-10 -ml-2.5 items-center justify-center rounded-full text-[#191F28] hover:bg-[#F2F4F6] kn-press smooth-tap"
                >
                  <CampusIcon name="back" className="w-6 h-6" />
                </button>
                <button
                  type="button"
                  disabled={!canPublish}
                  onClick={() => void handlePublishPost()}
                  className="min-h-[40px] px-2 -mr-2 whitespace-nowrap text-[16px] font-bold text-[#3182F6] disabled:text-[#B0B8C1] disabled:opacity-100 kn-press smooth-tap"
                >
                  {isUploadingAnyPhoto
                    ? `アップロード中 ${avgUploadPct}%`
                    : publishing
                      ? '投稿中…'
                      : '投稿する'}
                </button>

                {/* Crisp Toss-blue Top Loading Bar (Photo Upload & Publishing) */}
                {(isUploadingAnyPhoto || publishing) && (
                  <div
                    role="progressbar"
                    aria-label={publishing ? '投稿を送信中' : '写真をアップロード中'}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={publishing ? undefined : avgUploadPct}
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-[#E8F3FF] overflow-hidden"
                  >
                    {publishing ? (
                      <div className="h-full rounded-full bg-[#3182F6] kn-progress-indeterminate" />
                    ) : (
                      <div
                        className="h-full rounded-r-full bg-[#3182F6] transition-[width] duration-150"
                        style={{ width: `${Math.max(12, Math.min(100, avgUploadPct))}%` }}
                      />
                    )}
                  </div>
                )}
              </header>

              <div
                ref={composerSheet.scrollRef}
                onPaste={handleCanvasPaste}
                onDragOver={(e) => {
                  if (Array.from(e.dataTransfer?.types ?? []).includes('Files')) {
                    e.preventDefault();
                    if (!isDragOverCanvas) setIsDragOverCanvas(true);
                  }
                }}
                onDragLeave={(e) => {
                  if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setIsDragOverCanvas(false);
                  }
                }}
                onDrop={handleCanvasDrop}
                onClick={(e) => {
                  if (e.target === e.currentTarget) {
                    feedInlineComposerRef.current?.focusLastTextBlock();
                  }
                }}
                className="kn-feed-paper relative flex flex-col flex-1 min-h-0 overflow-y-auto no-scrollbar cursor-text !px-5"
              >
                {isDragOverCanvas && (
                  <div className="pointer-events-none sticky top-2 z-20 mb-2 rounded-xl border border-dashed border-[#3182F6] bg-[#F2F7FF] px-4 py-3 text-center text-[13px] font-bold text-[#3182F6]">
                    ここにドロップして写真を追加
                  </div>
                )}

                {/* Toss-style author > destination breadcrumb row */}
                <div className="flex items-center gap-2.5 pt-1 pb-3">
                  <UserAvatar doodleIdx={myDoodleIdx} customPhotoUrl={myAvatarUrl} sizeClass="h-8 w-8 shrink-0" />
                  <div className="flex items-center gap-1 min-w-0 text-[15px]">
                    <span className="font-bold text-[#191F28] truncate">{myName || 'あなた'}</span>
                    <CampusIcon name="chevronRight" className="w-3.5 h-3.5 text-[#8B95A1] shrink-0" />
                    <span className="font-medium text-[#6B7684] truncate">{uni || 'キャンパスフィード'}</span>
                  </div>
                </div>

                {/* Optional headline field separated by ultra-light hairline */}
                <div className="border-b border-[#F2F4F6] pb-2.5 mb-2">
                  <input
                    type="text"
                    maxLength={48}
                    aria-label="タイトル"
                    value={newTitle}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.metaKey && !e.ctrlKey) {
                        e.preventDefault();
                        feedInlineComposerRef.current?.focusLastTextBlock();
                      }
                    }}
                    onChange={(e) => {
                      setComposerError(null);
                      setNewTitle?.(e.target.value);
                    }}
                    placeholder="タイトルを入力（なくてもOK）"
                    className="w-full min-w-0 border-0 bg-transparent py-0.5 text-[18px] font-bold tracking-[-0.02em] text-[#191F28] placeholder:text-[#B0B8C1] placeholder:font-medium focus:outline-none"
                  />
                </div>

                {/* Attached Group Recruitment Card Badge */}
                {sharedGroupDraft && (
                  <div className="mb-3 px-3.5 py-2.5 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface)] text-[var(--kn-text-primary)] flex items-center justify-center shrink-0">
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
                      className="w-9 h-9 -mr-1 rounded-full flex items-center justify-center shrink-0 kn-press smooth-tap"
                    >
                      <span className="w-8 h-8 rounded-full bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] flex items-center justify-center">
                        <CampusIcon name="close" className="w-3.5 h-3.5" />
                      </span>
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
                    images={newPhotos.map((src: string) => {
                      const meta = newPhotoMetaMap?.[src];
                      return {
                        key: src,
                        url: meta?.localPreviewUrl || src,
                        filterClassName: FILTER_CSS[newFilter],
                        status: meta?.status,
                        progress: meta?.progress,
                        sizeBytes: meta?.sizeBytes,
                      };
                    })}
                    maxImages={4}
                    ariaLabel="投稿本文"
                    minRows={5}
                    maxVisibleChars={Math.max(1, 140 - visibleTitleLen)}
                    textareaClassName="text-[16px] leading-[1.72]"
                    placeholder="いま何してる？"
                    onEditImage={(key: string) => {
                      if (newPhotoMetaMap?.[key]?.file) {
                        handleReeditComposerPhoto?.(key);
                      }
                    }}
                    onRetryImage={(key: string) => {
                      handleRetryComposerPhoto?.(key);
                    }}
                    onRemoveImage={(key: string) => {
                      revokePhotoMetaPreview(key);
                      const prevPhotos = newPhotosRef.current;
                      const nextPhotos = prevPhotos.filter((p: string) => p !== key);
                      newPhotosRef.current = nextPhotos;
                      setNewPhotos(nextPhotos);
                      setNewPhotoMetaMap?.((prev: Record<string, any>) => {
                        const next = { ...prev };
                        delete next[key];
                        return next;
                      });
                      setNewCaption((cap: string) => remapInlineBodyMarkers(cap, prevPhotos, nextPhotos));
                    }}
                  />
                </div>
              </div>

              <div className="kn-write-tools bg-[var(--kn-surface)]">
                {/* Sticky Upload / Publish / Error Progress Bar */}
                {(isUploadingAnyPhoto || publishing || errorPhotoKeys.length > 0) && (
                  <div className="border-t border-[#F2F4F6] bg-[#F9FAFB]">
                    {isUploadingAnyPhoto && (
                      <div className="relative px-5 py-2.5 flex items-center justify-between gap-2 text-[12.5px] text-[#4E5968]">
                        <span className="inline-flex items-center gap-2 truncate font-semibold">
                          <span className="w-2 h-2 rounded-full bg-[#3182F6] animate-pulse shrink-0" />
                          <span className="truncate">
                            写真をアップロード中…（{completedPhotoCount}/{newPhotos.length || 1}）
                          </span>
                        </span>
                        <span className="font-num tabular-nums text-[12px] font-bold text-[#3182F6] shrink-0">
                          {avgUploadPct}%
                        </span>
                        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] bg-[#E8F3FF] overflow-hidden">
                          <div
                            className="h-full bg-[#3182F6] transition-[width] duration-150"
                            style={{ width: `${Math.max(12, Math.min(100, avgUploadPct))}%` }}
                          />
                        </div>
                      </div>
                    )}
                    {!isUploadingAnyPhoto && publishing && (
                      <div className="relative px-5 py-2.5 flex items-center justify-between gap-2 text-[12.5px] text-[#3182F6]">
                        <span className="inline-flex items-center gap-2 font-semibold">
                          <span className="w-2 h-2 rounded-full bg-[#3182F6] animate-pulse shrink-0" />
                          投稿を送信中…
                        </span>
                        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] bg-[#E8F3FF] overflow-hidden">
                          <div className="h-full rounded-full bg-[#3182F6] kn-progress-indeterminate" />
                        </div>
                      </div>
                    )}
                    {!isUploadingAnyPhoto && !publishing && errorPhotoKeys.length > 0 && (
                      <div className="px-5 py-2.5 flex items-center justify-between gap-2 text-[12.5px] text-[#F04452]">
                        <span className="truncate font-semibold">
                          {errorPhotoKeys.length}枚の写真が読み込めませんでした
                        </span>
                        {handleRetryAllFailedFeedPhotos && (
                          <button
                            type="button"
                            onClick={handleRetryAllFailedFeedPhotos}
                            className="px-3 py-1 rounded-[8px] bg-[#3182F6] text-white text-[11.5px] font-bold whitespace-nowrap shrink-0 kn-press smooth-tap"
                          >
                            すべて再試行
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {composerError && errorPhotoKeys.length === 0 && (
                  <div className="px-5 pt-2 pb-1 flex items-center justify-between gap-2">
                    <p role="alert" className="text-[12.5px] font-semibold text-[#F04452] leading-[1.45]">
                      {composerError}
                    </p>
                    <button
                      type="button"
                      aria-label="エラーを閉じる"
                      onClick={() => setComposerError(null)}
                      className="w-6 h-6 rounded-full text-[#8B95A1] hover:bg-[#F2F4F6] flex items-center justify-center shrink-0"
                    >
                      <CampusIcon name="close" className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Compact Photo Filter Pill Strip (only shown when photos are attached) */}
                {newPhotos.length > 0 && setNewFilter && (
                  <div className="px-5 pt-2 pb-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    <span className="text-[11px] font-semibold text-[#8B95A1] shrink-0 mr-1">色味</span>
                    {PHOTO_FILTER_OPTIONS.map((opt) => {
                      const active = newFilter === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            void hapticLight();
                            setNewFilter(opt.id);
                          }}
                          className={`px-2.5 py-1 rounded-full text-[11.5px] font-semibold shrink-0 transition-colors kn-press smooth-tap ${
                            active
                              ? 'bg-[#191F28] text-white'
                              : 'bg-[#F2F4F6] text-[#4E5968] hover:bg-[#E5E8EB]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Compact Active Metadata Summary Chips when Spot/Tag drawers are collapsed */}
                {composeTool !== 'spot' && composeTool !== 'tags' && (newSpot.trim() || parsedTagList.length > 0) && (
                  <div className="px-5 pt-1.5 pb-0.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {newSpot.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          setComposeTool('spot');
                          requestAnimationFrame(() => spotInput.current?.focus());
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#E8F3FF] text-[#1B64DA] text-[12px] font-semibold shrink-0 kn-press smooth-tap"
                      >
                        <CampusIcon name="pin" className="w-3.5 h-3.5" />
                        <span className="max-w-[140px] truncate">{newSpot.trim()}</span>
                      </button>
                    )}
                    {parsedTagList.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          setComposeTool('tags');
                          requestAnimationFrame(() => tagsInput.current?.focus());
                        }}
                        className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#F2F4F6] text-[#333D4B] text-[12px] font-semibold shrink-0 kn-press smooth-tap"
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>
                )}
                {composeTool === 'spot' && (
                  <div className="space-y-1.5 pt-1">
                    <label>
                      <CampusIcon name="pin" className="w-4 h-4 text-[var(--kn-brand)]" />
                      <input
                        ref={spotInput}
                        type="text"
                        maxLength={32}
                        value={newSpot}
                        aria-label="場所"
                        placeholder="場所を入力"
                        onChange={(e) => setNewSpot(e.target.value)}
                      />
                      <button
                        type="button"
                        aria-label="場所を削除"
                        className="kn-press"
                        onClick={() => {
                          setNewSpot('');
                          setComposeTool(null);
                        }}
                      >
                        ×
                      </button>
                    </label>
                    <div className="px-5 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                      {QUICK_SPOT_PRESETS.map((spot) => {
                        const active = newSpot.trim() === spot;
                        return (
                          <button
                            key={spot}
                            type="button"
                            onClick={() => {
                              void hapticLight();
                              setNewSpot(active ? '' : spot);
                            }}
                            className={`px-2.5 py-1 rounded-full text-[12px] font-semibold shrink-0 transition-colors kn-press smooth-tap ${
                              active
                                ? 'bg-[#3182F6] text-white'
                                : 'bg-[#F2F4F6] text-[#4E5968]'
                            }`}
                          >
                            {spot}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                {composeTool === 'tags' && (
                  <div className="space-y-1.5 pt-1">
                    <label>
                      <span className="font-bold text-[var(--kn-brand)]">#</span>
                      <input
                        ref={tagsInput}
                        type="text"
                        maxLength={60}
                        value={newTagsText}
                        aria-label="タグ"
                        placeholder="スペースで区切って入力"
                        onChange={(e) => setNewTagsText(e.target.value)}
                      />
                      <button
                        type="button"
                        aria-label="タグを削除"
                        className="kn-press"
                        onClick={() => {
                          setNewTagsText('');
                          setComposeTool(null);
                        }}
                      >
                        ×
                      </button>
                    </label>
                    <div className="px-5 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                      {QUICK_TAG_PRESETS.map((tag) => {
                        const existing = newTagsText
                          .split(/[,、\s#]+/)
                          .map((t: string) => t.trim())
                          .filter(Boolean);
                        const active = existing.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => {
                              void hapticLight();
                              const next = active
                                ? existing.filter((t: string) => t !== tag)
                                : [...existing, tag].slice(0, 6);
                              setNewTagsText(next.join(' '));
                            }}
                            className={`px-2.5 py-1 rounded-full text-[12px] font-semibold shrink-0 transition-colors kn-press smooth-tap ${
                              active
                                ? 'bg-[#3182F6] text-white'
                                : 'bg-[#F2F4F6] text-[#4E5968]'
                            }`}
                          >
                            #{tag}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="kn-write-meta">
                  <span className="text-[12.5px] font-medium text-[var(--kn-text-secondary)]">
                    学内メンバーに公開
                  </span>
                  <div className="inline-flex items-center gap-1.5">
                    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" className="-rotate-90 shrink-0">
                      <circle cx="9" cy="9" r="7" fill="none" stroke="var(--kn-border-subtle)" strokeWidth="2" />
                      <circle
                        cx="9"
                        cy="9"
                        r="7"
                        fill="none"
                        stroke={ringColor}
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={ringStrokeDashoffset}
                        className="transition-[stroke-dashoffset,stroke] duration-150"
                      />
                    </svg>
                    <span
                      className={`font-num tabular-nums text-[12px] font-semibold ${
                        remainingChars === 0
                          ? 'text-[#F04452]'
                          : remainingChars <= 20
                            ? 'text-[#FE9800]'
                            : 'text-[var(--kn-text-muted)]'
                      }`}
                    >
                      {remainingChars}
                    </span>
                  </div>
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
                            className={`px-3 py-1.5 kn-control text-[12px] font-semibold shrink-0 max-w-[200px] truncate transition-colors kn-press smooth-tap ${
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
                  <input
                    ref={photoInput}
                    type="file"
                    accept={UNIVERSAL_IMAGE_ACCEPT}
                    multiple
                    hidden
                    onChange={(e) => handleComposerPhotos(e)}
                  />
                  <button
                    type="button"
                    className="kn-press"
                    disabled={newPhotos.length >= 6}
                    onClick={() => photoInput.current?.click()}
                  >
                    <CampusIcon name="camera" className="w-5 h-5" />
                    <span>写真</span>
                    {newPhotos.length > 0 && (
                      <span className="font-num tabular-nums text-[11px] font-bold text-[#3182F6]">
                        {newPhotos.length}/6
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    className="kn-press"
                    aria-pressed={!!newSpot || composeTool === 'spot'}
                    onClick={() => {
                      if (composeTool === 'spot') {
                        setComposeTool(null);
                        return;
                      }
                      setComposeTool('spot');
                      requestAnimationFrame(() => spotInput.current?.focus());
                    }}
                  >
                    <CampusIcon name="pin" className="w-5 h-5" />
                    <span>場所</span>
                  </button>
                  <button
                    type="button"
                    className="kn-press"
                    aria-pressed={!!newTagsText || composeTool === 'tags'}
                    onClick={() => {
                      if (composeTool === 'tags') {
                        setComposeTool(null);
                        return;
                      }
                      setComposeTool('tags');
                      requestAnimationFrame(() => tagsInput.current?.focus());
                    }}
                  >
                    <b className="text-[18px] leading-none">#</b>
                    <span>タグ</span>
                  </button>
                  {eligibleGroupRooms.length > 0 && (
                    <button
                      type="button"
                      className="kn-press"
                      aria-pressed={Boolean(sharedGroupDraft) || composeTool === 'group'}
                      onClick={() => setComposeTool((cur: any) => (cur === 'group' ? null : 'group'))}
                    >
                      <CampusIcon name="users" className="w-5 h-5" />
                      <span>募集</span>
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="キーボードを閉じる"
                    className="ml-auto kn-press"
                    onClick={(e) => {
                      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
                      e.currentTarget.blur();
                      setComposeTool(null);
                    }}
                  >
                    <CampusIcon name="chevronDown" className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Toss-exact Exit Confirmation Modal */}
              {discardDialogOpen && (
                <div className="fixed inset-0 z-[120] flex items-center justify-center p-6">
                  <div
                    onClick={() => setDiscardDialogOpen(false)}
                    className="absolute inset-0 bg-black/45 anim-fade"
                  />
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="feed-discard-title"
                    className="relative w-full max-w-[336px] rounded-[24px] bg-[#FFFFFF] px-6 pt-7 pb-6 shadow-[0_18px_44px_rgba(25,31,40,0.2)] anim-pop-burst"
                  >
                    <h4
                      id="feed-discard-title"
                      className="text-[19px] font-bold tracking-[-0.025em] leading-[1.35] text-[#191F28]"
                    >
                      あとで投稿しますか？
                    </h4>
                    <p className="mt-2.5 text-[14.5px] leading-[1.55] text-[#4E5968]">
                      これまで入力した内容は保存されません。
                    </p>
                    <div className="mt-6 grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setDiscardDialogOpen(false)}
                        className="h-[50px] rounded-[16px] bg-[#F2F4F6] hover:bg-[#E5E8EB] active:bg-[#D1D6DB] text-[15px] font-bold text-[#4E5968] transition-colors kn-press smooth-tap"
                      >
                        キャンセル
                      </button>
                      <button
                        type="button"
                        onClick={handleConfirmDiscard}
                        className="h-[50px] rounded-[16px] bg-[#3182F6] hover:bg-[#1B64DA] active:bg-[#1957C2] text-[15px] font-bold text-[#FFFFFF] transition-colors kn-press smooth-tap"
                      >
                        閉じる
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
}
