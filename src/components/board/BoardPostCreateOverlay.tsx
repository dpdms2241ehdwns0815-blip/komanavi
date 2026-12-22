'use client';

import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import type { HomeBoardChapter } from '@/components/HomeBoardChapter';
import type { BoardPostImage } from '@/types/komanavi';
import { AppIcon } from '@/components/AppIcon';
import { BOARD_MAX_EMBED_LINKS, sanitizeExternalMediaUrl } from '@/lib/boardMedia';
import { BoardExternalEmbedList } from '@/components/BoardMediaComponents';
import { FLEA_MEETUP_SPOTS, OFFICIAL_BOARDS } from '@/data/constants';
import { KomaNaviSpotPickerModal } from '@/components/map/KomaNaviSpotMapModals';
import { formatCoordsSummary, normalizeFleaPrice } from '@/lib/fleaMeetupSpot';
import { InlineBodyComposer } from '@/components/InlineBodyComposer';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { getExpandableSheetFrameClass, getExpandableSheetOverlayClass, useExpandableSheet } from '@/lib/useSwipeToClose';
import { formatDraftSavedAtLabel, type SavedBoardDraft } from '@/lib/boardDraftStore';
import { stripInlineImageMarkers } from '@/lib/inlineBodyImages';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';
import { useSystemBarOverride } from '@/lib/systemBarTheme';
import { UserAvatar } from '@/components/UserAvatar';

export type ComposeImageDraft = {
  localId: string;
  file: File;
  previewUrl: string;
  mode: 'standard' | 'hd';
  status: 'uploading' | 'ready' | 'error';
  progress?: number;
  uploadedBytes?: number;
  error?: string;
  result?: BoardPostImage;
};

type BoardPostCreateOverlayValues = {
  props: ComponentProps<typeof HomeBoardChapter>;
  composeImages: ComposeImageDraft[];
  myCourseTagOptions: string[];
  [key: string]: any;
};

export function BoardPostCreateSpotPicker({ values }: { values: BoardPostCreateOverlayValues }) {
  const {
    composeFleaCoords,
    composeFleaSpot,
    defaultMapCenter,
    fleaPickerOpen,
    setComposeFleaCoords,
    setComposeFleaSpot,
    setFleaPickerOpen,
  } = values;

  return (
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
  );
}

export function BoardPostCreateOverlay({ values }: { values: BoardPostCreateOverlayValues }) {
  const {
    autoSyncedBodyUrlRef,
    boardInlineComposerRef,
    bodyPastePendingRef,
    closeComposeWithCleanup,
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
    composeSubmitting,
    composeTitle,
    dedicatedPastePendingRef,
    effectiveMaxBoardImages,
    fleaInlineComposerRef,
    fleaPresetDrag,
    handleDeleteNamedDraft,
    handleLoadNamedDraft,
    handlePublishComposePost,
    handleReeditComposeImage,
    handleRemoveComposeImage,
    handleRetryAllFailedImages,
    handleSaveNamedDraft,
    handleSelectComposeImageFiles,
    handleSelectComposeImages,
    handleToggleComposeImageQuality,
    myCourseTagOptions,
    primaryBodyUrl,
    props,
    runSingleBoardImageUpload,
    savedDrafts = [],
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
    setFleaPickerOpen,
    showCompose,
    suppressedBodyUrlRef,
  } = values;

  const [courseTagTrayOpen, setCourseTagTrayOpen] = useState(false);
  const [draftsSheetOpen, setDraftsSheetOpen] = useState(false);
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const [titleFocused, setTitleFocused] = useState(false);
  const [isDragOverCanvas, setIsDragOverCanvas] = useState(false);
  const [boardStripOverflow, setBoardStripOverflow] = useState({ left: false, right: false });
  const activeBoardTabRef = useRef<HTMLButtonElement | null>(null);
  const boardStripRef = useRef<HTMLDivElement | null>(null);
  const hasUnsavedBoardDraft = Boolean(
    composeTitle.trim() ||
    stripInlineImageMarkers(composeBody).trim() ||
    composeImages.length > 0 ||
    composeEmbedUrl.trim()
  );
  const handleRequestCloseBoardCompose = () => {
    if (hasUnsavedBoardDraft && !composeSubmitting) {
      setDiscardDialogOpen(true);
      return;
    }
    closeComposeWithCleanup();
  };
  const isStandardBoardCompose = Boolean(showCompose && composeBoard !== 'フリマ・譲ります');
  useSystemBarOverride(isStandardBoardCompose, {
    topColor: '#FFFFFF',
    bottomColor: '#FFFFFF',
    dark: false,
  });

  useEffect(() => {
    if (!showCompose) {
      setDiscardDialogOpen(false);
    }
    if (!isStandardBoardCompose) {
      setDraftsSheetOpen(false);
      return;
    }
    activeBoardTabRef.current?.scrollIntoView({ inline: 'center', block: 'nearest' });
    const el = boardStripRef.current;
    if (!el) return;
    const updateOverflow = () => {
      const maxScroll = el.scrollWidth - el.clientWidth;
      setBoardStripOverflow({
        left: el.scrollLeft > 4,
        right: maxScroll - el.scrollLeft > 4,
      });
    };
    const raf = requestAnimationFrame(updateOverflow);
    el.addEventListener('scroll', updateOverflow, { passive: true });
    window.addEventListener('resize', updateOverflow);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('scroll', updateOverflow);
      window.removeEventListener('resize', updateOverflow);
    };
  }, [showCompose, isStandardBoardCompose, composeBoard]);

  const boardCategoryTabs = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const name of OFFICIAL_BOARDS) {
      if (name === 'フリマ・譲ります' || seen.has(name)) continue;
      seen.add(name);
      list.push(name);
    }
    for (const dir of props.boardDirectory ?? []) {
      const name = dir?.name;
      if (!name || name === 'フリマ・譲ります' || seen.has(name)) continue;
      seen.add(name);
      list.push(name);
    }
    if (composeBoard && composeBoard !== 'フリマ・譲ります' && !seen.has(composeBoard)) {
      list.unshift(composeBoard);
    }
    return list;
  }, [props.boardDirectory, composeBoard]);

  const draftsSheet = useExpandableSheet({ onClose: () => setDraftsSheetOpen(false) });

  return (
    <>
      {/* Compose Post Modal — Dedicated Native Marketplace Form for Furima, Standard Board Editor Otherwise */}
      {showCompose && (
        <ModalPortal>
          <div data-no-chapter-swipe="strict" className="fixed inset-0 lg:left-[82px] xl:left-[238px] z-[100] bg-[var(--kn-surface)] md:bg-[#191F28]/5 md:flex md:items-center md:justify-center md:p-6">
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
              const parsedDisplayPrice = Number.parseInt(composeFleaPriceInput, 10);
              const formattedDisplayPrice =
                composeFleaPriceInput === '' || !Number.isFinite(parsedDisplayPrice)
                  ? ''
                  : parsedDisplayPrice.toLocaleString('ja-JP');
              const fleaUploadingImages = composeImages.filter((item: ComposeImageDraft) => item.status === 'uploading');
              const fleaAvgUploadPct =
                fleaUploadingImages.length > 0
                  ? Math.round(
                      fleaUploadingImages.reduce(
                        (sum: number, item: ComposeImageDraft) => sum + (item.progress ?? 10),
                        0
                      ) / fleaUploadingImages.length
                    )
                  : 0;
              return (
                <div
                  data-editor="flea"
                  className="absolute inset-0 md:relative md:inset-auto flex h-[100dvh] md:h-[min(88dvh,860px)] max-h-[100dvh] md:max-h-[90dvh] w-full md:max-w-[720px] flex-col overflow-hidden bg-[var(--kn-surface)] md:rounded-[24px] md:border md:border-[var(--kn-border-subtle)] md:shadow-[0_24px_64px_rgba(17,24,39,0.22)] pb-[var(--sab)] md:pb-0 text-[var(--kn-text-primary)] kn-tablet-modal-pop"
                >
                  <header
                    data-app-header
                    className="relative grid shrink-0 grid-cols-[5.5rem_minmax(0,1fr)_5.5rem] items-center gap-2 border-b border-gray-200 px-4 pb-2 pt-[calc(var(--sat)+6px)] select-none"
                  >
                    <button
                      type="button"
                      aria-label="投稿を閉じる"
                      onClick={handleRequestCloseBoardCompose}
                      className="flex h-11 w-11 items-center justify-center justify-self-start rounded-full text-[var(--kn-text-primary)] hover:bg-gray-100 smooth-tap"
                    >
                      <AppIcon name="close" className="w-5 h-5" />
                    </button>
                    <h3 className="text-center text-base font-semibold">出品</h3>
                    <button
                      type="button"
                      disabled={
                        composeSubmitting ||
                        !composeTitle.trim() ||
                        !composeBody.trim() ||
                        fleaUploadingImages.length > 0
                      }
                      onClick={() => void handlePublishComposePost()}
                      className="justify-self-end whitespace-nowrap rounded-full bg-blue-600 px-4 py-1.5 text-sm font-medium text-white enabled:hover:bg-blue-700 disabled:opacity-45 smooth-tap"
                    >
                      {composeSubmitting ? '出品中…' : '出品する'}
                    </button>
                    {(fleaUploadingImages.length > 0 || composeSubmitting) && (
                      <div
                        role="progressbar"
                        aria-label={composeSubmitting ? '出品を送信中' : '写真をアップロード中'}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={composeSubmitting ? undefined : fleaAvgUploadPct}
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-[#E8F3FF] overflow-hidden"
                      >
                        {composeSubmitting ? (
                          <div className="h-full rounded-full bg-[#3182F6] kn-progress-indeterminate" />
                        ) : (
                          <div
                            className="h-full rounded-r-full bg-[#3182F6] transition-[width] duration-150"
                            style={{ width: `${Math.max(12, Math.min(100, fleaAvgUploadPct))}%` }}
                          />
                        )}
                      </div>
                    )}
                  </header>

                  {/* Scrollable Native Hairline Form */}
                  <div
                    className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar bg-[var(--kn-surface)] px-5 pb-6 divide-y divide-[var(--kn-border-subtle)]"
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
                              <span className="absolute inset-0 bg-black/45 text-white text-[11px] font-bold flex items-center justify-center">
                                処理中…
                              </span>
                            )}
                            {item.status === 'error' && (
                              <div className="absolute inset-0 bg-black/70 text-white flex flex-col items-center justify-center gap-1 p-1 text-center">
                                <span className="text-[11px] font-bold leading-tight">失敗</span>
                                <button
                                  type="button"
                                  onClick={() => void runSingleBoardImageUpload(item.localId, item.file, item.mode)}
                                  className="px-1.5 py-0.5 rounded bg-white text-ink-primary text-[11px] font-bold smooth-tap"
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
                        placeholder="商品の説明"
                        onPasteText={() => {
                          bodyPastePendingRef.current = true;
                        }}
                        onBlurText={() => {
                          setComposeBodyIncludeTrailing(true);
                        }}
                        onRemoveImage={(key) => handleRemoveComposeImage(key)}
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
                          placeholder="場所"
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
                              composeAnon ? 'bg-[var(--kn-switch-on)]' : 'bg-line-strong'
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
                        <p role="alert" className="text-[12px] font-semibold text-[var(--kn-status-danger)] leading-[1.45] break-words [overflow-wrap:anywhere]">
                          {composeMediaNotice}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              );
            })() : (() => {
              const bodyCharCount = stripInlineImageMarkers(composeBody).length;
              const uploadingImages = composeImages.filter((item: ComposeImageDraft) => item.status === 'uploading');
              const errorImages = composeImages.filter((item: ComposeImageDraft) => item.status === 'error');
              const avgUploadPct =
                uploadingImages.length > 0
                  ? Math.round(
                      uploadingImages.reduce(
                        (sum: number, item: ComposeImageDraft) => sum + (item.progress ?? 0),
                        0
                      ) / uploadingImages.length
                    )
                  : 0;
              const canPublish = Boolean(
                !composeSubmitting &&
                composeTitle.trim() &&
                composeBody.trim() &&
                uploadingImages.length === 0 &&
                errorImages.length === 0
              );
              const linkActive = composeLinkOpen || composeEmbedUrl.trim().length > 0 || composePreviewUrls.length > 0;
              const handleBoardKeyDown = (e: React.KeyboardEvent) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && canPublish) {
                  e.preventDefault();
                  void handlePublishComposePost();
                  return;
                }
                if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
                  e.preventDefault();
                  if (!composeSubmitting) handleSaveNamedDraft?.();
                }
              };
              const handleCanvasPaste = (e: React.ClipboardEvent) => {
                const items = e.clipboardData?.items;
                if (!items || items.length === 0) return;
                const pastedFiles: File[] = [];
                for (let i = 0; i < items.length; i += 1) {
                  const item = items[i];
                  if (item.kind === 'file' && item.type.startsWith('image/')) {
                    const f = item.getAsFile();
                    if (f) pastedFiles.push(f);
                  }
                }
                if (pastedFiles.length > 0 && handleSelectComposeImageFiles) {
                  e.preventDefault();
                  handleSelectComposeImageFiles(pastedFiles);
                }
              };
              const handleCanvasDrop = (e: React.DragEvent) => {
                e.preventDefault();
                setIsDragOverCanvas(false);
                const dropped = Array.from(e.dataTransfer?.files ?? []);
                if (dropped.length > 0 && handleSelectComposeImageFiles) {
                  handleSelectComposeImageFiles(dropped);
                }
              };
              return (
            <div
              data-editor="board"
              onKeyDown={handleBoardKeyDown}
              className="absolute inset-0 md:relative md:inset-auto flex h-[100dvh] md:h-[min(88dvh,860px)] max-h-[100dvh] md:max-h-[90dvh] w-full md:max-w-[720px] flex-col overflow-hidden bg-[var(--kn-surface)] md:rounded-[24px] md:border md:border-[var(--kn-border-subtle)] md:shadow-[0_24px_64px_rgba(17,24,39,0.22)] text-[var(--kn-text-primary)] kn-tablet-modal-pop"
            >
              {/* Clean Editorial Header — Real Avatar / Crisp Incognito Icon */}
              <header
                data-app-header
                className="relative flex shrink-0 items-center justify-between gap-2 bg-[#FFFFFF] px-4 h-[calc(var(--sat)+56px)] pt-[var(--sat)] text-[#18181B] select-none"
              >
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <button
                    type="button"
                    aria-label="投稿を閉じる"
                    onClick={handleRequestCloseBoardCompose}
                    className="flex h-9 w-9 -ml-2.5 shrink-0 items-center justify-center rounded-lg text-[#18181B] active:bg-[#F4F4F5] transition-colors"
                  >
                    <AppIcon name="chevronLeft" className="w-[22px] h-[22px]" />
                  </button>
                  {props.isGuest ? (
                    <span className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[#52525B] truncate max-w-[148px]">
                      <span className="w-7 h-7 rounded-full bg-[#F2F3F5] border border-[#E5E7EB] text-[#52525B] flex items-center justify-center shrink-0">
                        <svg viewBox="0 0 24 24" className="w-[15px] h-[15px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M3 11.5h18" />
                          <path d="M5.5 11.5l1.6-5.2A2 2 0 0 1 9 5h6a2 2 0 0 1 1.9 1.3l1.6 5.2" />
                          <circle cx="8.5" cy="16.2" r="2.6" />
                          <circle cx="15.5" cy="16.2" r="2.6" />
                          <path d="M11.1 16.2h1.8" />
                        </svg>
                      </span>
                      <span>匿名</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setComposeAnon((v: boolean) => !v)}
                      aria-label="投稿者名を切り替え"
                      aria-pressed={composeAnon}
                      className="inline-flex items-center gap-2 h-10 px-1.5 -ml-1 rounded-xl active:bg-[#F4F4F5] text-[13.5px] font-semibold text-[#18181B] min-w-0 max-w-[164px] transition-colors"
                    >
                      {composeAnon ? (
                        <span className="w-7 h-7 rounded-full bg-[#F2F3F5] border border-[#E5E7EB] text-[#52525B] flex items-center justify-center shrink-0">
                          <svg viewBox="0 0 24 24" className="w-[15px] h-[15px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M3 11.5h18" />
                            <path d="M5.5 11.5l1.6-5.2A2 2 0 0 1 9 5h6a2 2 0 0 1 1.9 1.3l1.6 5.2" />
                            <circle cx="8.5" cy="16.2" r="2.6" />
                            <circle cx="15.5" cy="16.2" r="2.6" />
                            <path d="M11.1 16.2h1.8" />
                          </svg>
                        </span>
                      ) : (
                        <span className="rounded-full ring-1 ring-[#E4E4E7] shrink-0">
                          <UserAvatar
                            doodleIdx={props.doodleIdx ?? 0}
                            customPhotoUrl={props.customPhotoUrl ?? null}
                            sizeClass="w-7 h-7"
                          />
                        </span>
                      )}
                      <span className="truncate">{composeAnon ? '匿名' : props.nickname || '在学生'}</span>
                      <AppIcon name="chevronDown" className="w-3.5 h-3.5 shrink-0 text-[#A1A1AA] -ml-0.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    disabled={composeSubmitting}
                    onClick={() => {
                      const hasContent = Boolean(composeTitle.trim() || composeBody.trim());
                      if (savedDrafts.length === 0 && hasContent) {
                        handleSaveNamedDraft?.();
                        return;
                      }
                      setDraftsSheetOpen(true);
                    }}
                    className="h-8 px-1 text-[13.5px] font-medium text-[#71717A] active:text-[#18181B] whitespace-nowrap shrink-0 inline-flex items-center gap-1 disabled:opacity-40 transition-colors"
                  >
                    <span>下書き</span>
                    {savedDrafts.length > 0 && (
                      <span className="font-num text-[11px] font-semibold text-[#18181B]">
                        ({savedDrafts.length})
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={!canPublish}
                    onClick={() => void handlePublishComposePost()}
                    className={`h-[34px] px-4 rounded-[8px] text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      canPublish
                        ? 'bg-[#18181B] text-[#FFFFFF] active:bg-[#27272A]'
                        : 'bg-[#F2F3F5] text-[#A1A1AA] cursor-not-allowed'
                    }`}
                  >
                    {composeSubmitting ? '投稿中…' : '投稿'}
                  </button>
                </div>

                {/* Crisp Toss-blue Top Loading Bar (Photo Upload & Publishing) */}
                {(uploadingImages.length > 0 || composeSubmitting) && (
                  <div
                    role="progressbar"
                    aria-label={composeSubmitting ? '投稿を送信中' : '写真をアップロード中'}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={composeSubmitting ? undefined : avgUploadPct}
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-[#E8F3FF] overflow-hidden"
                  >
                    {composeSubmitting ? (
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

              {/* Editorial Text Tabs — Strict 16px Rail + Crisp Bottom Underline */}
              <div className="relative shrink-0 border-b border-[#EFEFEF] bg-[#FFFFFF]">
                <div
                  ref={boardStripRef}
                  className="flex items-center gap-5 overflow-x-auto no-scrollbar px-4"
                >
                  {boardCategoryTabs.map((boardName) => {
                    const selected = composeBoard === boardName;
                    return (
                      <button
                        key={boardName}
                        ref={selected ? activeBoardTabRef : undefined}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setComposeBoard(boardName)}
                        className={`relative py-2.5 text-[13.5px] whitespace-nowrap shrink-0 transition-colors ${
                          selected
                            ? 'text-[#18181B] font-semibold'
                            : 'text-[#A1A1AA] active:text-[#52525B] font-medium'
                        }`}
                      >
                        {boardName}
                        {selected && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-x-0 bottom-0 h-[2px] bg-[#18181B]"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
                {boardStripOverflow.left && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 w-6"
                    style={{ background: 'linear-gradient(to right, #FFFFFF 30%, rgba(255, 255, 255, 0))' }}
                  />
                )}
                {boardStripOverflow.right && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 right-0 w-10"
                    style={{ background: 'linear-gradient(to left, #FFFFFF 30%, rgba(255, 255, 255, 0))' }}
                  />
                )}
              </div>

              {/* Optional Course Tag Picker (expanded via bottom toolbar `#` or when active) */}
              {myCourseTagOptions.length > 0 && (courseTagTrayOpen || composeCourseTag) && (
                <div className="shrink-0 border-b border-[#EFEFEF] bg-[#FFFFFF] px-4 py-2 flex items-center gap-3 overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setComposeCourseTag('')}
                    className={`text-[12px] shrink-0 whitespace-nowrap transition-colors ${
                      !composeCourseTag
                        ? 'text-[#18181B] font-semibold underline underline-offset-4'
                        : 'text-[#A1A1AA] font-medium'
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
                        className={`text-[12px] shrink-0 max-w-[160px] truncate transition-colors ${
                          selected
                            ? 'text-[#18181B] font-semibold underline underline-offset-4'
                            : 'text-[#71717A] font-medium'
                        }`}
                      >
                        #{courseName}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Seamless Pure-White Writing Canvas (Drop Zone + Image Paste) */}
              <div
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
                    boardInlineComposerRef.current?.focusLastTextBlock();
                  }
                }}
                className="relative flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar bg-[#FFFFFF] px-4 pt-2 pb-10 flex flex-col gap-2 cursor-text"
              >
                {isDragOverCanvas && (
                  <div className="pointer-events-none sticky top-2 z-20 rounded-xl border border-dashed border-[#18181B] bg-[#FAFAFA] px-4 py-3 text-center text-[13px] font-semibold text-[#18181B]">
                    ここにドロップして写真を追加
                  </div>
                )}
                <div className="shrink-0 border-b border-[#F2F2F2] py-2 flex items-baseline gap-2">
                  <input
                    type="text"
                    data-modal-autofocus="true"
                    maxLength={48}
                    aria-label="タイトル"
                    value={composeTitle}
                    onFocus={() => setTitleFocused(true)}
                    onBlur={() => setTitleFocused(false)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.metaKey && !e.ctrlKey) {
                        e.preventDefault();
                        boardInlineComposerRef.current?.focusLastTextBlock();
                      }
                    }}
                    onChange={(e) => setComposeTitle(e.target.value)}
                    placeholder="タイトル"
                    className="flex-1 min-w-0 border-0 bg-transparent text-[18px] font-bold leading-[1.4] tracking-[-0.015em] text-[#18181B] placeholder:text-[#A1A1AA] placeholder:font-semibold focus:outline-none"
                  />
                  {(titleFocused || composeTitle.length > 0) && (
                    <span className="font-num text-[11px] font-normal text-[#A1A1AA] shrink-0 whitespace-nowrap">
                      {composeTitle.length}/48
                    </span>
                  )}
                </div>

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
                    url: item.result?.url || item.previewUrl,
                    status: item.status,
                    progress: item.progress,
                    mode: item.mode,
                    width: item.result?.width,
                    height: item.result?.height,
                    sizeBytes: item.uploadedBytes ?? item.file?.size,
                  }))}
                  maxImages={effectiveMaxBoardImages}
                  ariaLabel="本文"
                  minRows={6}
                  textareaClassName="text-[15.5px] leading-[1.75]"
                  placeholder="本文を入力"
                  onPasteText={() => {
                    bodyPastePendingRef.current = true;
                  }}
                  onBlurText={() => {
                    setComposeBodyIncludeTrailing(true);
                  }}
                  onRemoveImage={(key) => handleRemoveComposeImage(key)}
                  onEditImage={(key) => handleReeditComposeImage?.(key)}
                  onRetryImage={(key) => {
                    const target = composeImages.find((item: ComposeImageDraft) => item.localId === key);
                    if (target) void runSingleBoardImageUpload(target.localId, target.file, target.mode);
                  }}
                  onToggleImageQuality={
                    !props.isGuest && handleToggleComposeImageQuality
                      ? (key) => handleToggleComposeImageQuality(key)
                      : undefined
                  }
                />

                {(composeLinkOpen || composeEmbedUrl.trim().length > 0 || composePreviewUrls.length > 0) && (
                  <div className="space-y-1.5 w-full min-w-0 pt-1">
                    <div className="flex items-center gap-2 w-full min-w-0 rounded-xl bg-[var(--kn-surface-subtle)] border border-transparent focus-within:bg-[var(--kn-surface)] focus-within:border-[var(--kn-border-focus)] px-3 py-2 transition-colors">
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
                        placeholder="YouTube・X・InstagramのURL"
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

              </div>

              {/* Sticky Upload / Publishing Progress / Error / Retry-All / Validation Notice Bar */}
              {(uploadingImages.length > 0 || composeSubmitting || errorImages.length > 0 || composeMediaNotice) && (
                <div className="shrink-0 border-t border-[#F2F4F6] bg-[#F9FAFB]">
                  {uploadingImages.length > 0 && (
                    <div className="relative px-4 py-2.5 flex items-center justify-between gap-2 text-[12.5px] text-[#4E5968]">
                      <span className="inline-flex items-center gap-2 truncate font-semibold">
                        <span className="w-2 h-2 rounded-full bg-[#3182F6] animate-pulse shrink-0" />
                        <span className="truncate">
                          写真をアップロード中…（{composeImages.length - uploadingImages.length}/{composeImages.length}）
                        </span>
                      </span>
                      <span className="font-num tabular-nums text-[12px] font-bold text-[#3182F6] shrink-0">
                        {avgUploadPct}%
                      </span>
                      <div
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-[3px] bg-[#E8F3FF] overflow-hidden"
                      >
                        <div
                          className="h-full bg-[#3182F6] transition-[width] duration-150"
                          style={{ width: `${Math.max(12, Math.min(100, avgUploadPct))}%` }}
                        />
                      </div>
                    </div>
                  )}
                  {uploadingImages.length === 0 && composeSubmitting && (
                    <div className="relative px-4 py-2.5 flex items-center justify-between gap-2 text-[12.5px] text-[#3182F6]">
                      <span className="inline-flex items-center gap-2 font-semibold">
                        <span className="w-2 h-2 rounded-full bg-[#3182F6] animate-pulse shrink-0" />
                        投稿を送信中…
                      </span>
                      <div
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-[3px] bg-[#E8F3FF] overflow-hidden"
                      >
                        <div className="h-full rounded-full bg-[#3182F6] kn-progress-indeterminate" />
                      </div>
                    </div>
                  )}
                  {uploadingImages.length === 0 && !composeSubmitting && errorImages.length > 0 && (
                    <div className="px-4 py-2.5 flex items-center justify-between gap-2 text-[12.5px] text-[var(--kn-status-danger)]">
                      <span className="truncate font-semibold">
                        {errorImages.length}枚の画像が読み込めませんでした
                      </span>
                      {handleRetryAllFailedImages && (
                        <button
                          type="button"
                          onClick={handleRetryAllFailedImages}
                          className="px-3 py-1 rounded-[8px] bg-[#3182F6] text-white text-[11.5px] font-bold whitespace-nowrap shrink-0"
                        >
                          すべて再試行
                        </button>
                      )}
                    </div>
                  )}
                  {composeMediaNotice && (
                    <div className="px-4 py-2 flex items-start justify-between gap-2">
                      <p role="alert" className="text-[12px] font-medium text-[var(--kn-status-danger)] leading-[1.45] flex-1 min-w-0 break-words [overflow-wrap:anywhere]">
                        {composeMediaNotice}
                      </p>
                      <button
                        type="button"
                        aria-label="通知を閉じる"
                        onClick={() => setComposeMediaNotice(null)}
                        className="w-5 h-5 rounded-full text-[#71717A] active:bg-[#E4E4E7] flex items-center justify-center shrink-0 mt-0.5"
                      >
                        <AppIcon name="close" className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Seamless Pure-White Editorial Toolbar (Aligned to 16px Rail) */}
              <div className="shrink-0 border-t border-[#EFEFEF] bg-[#FFFFFF] pb-[var(--sab)]">
                <div className="h-[48px] px-4 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 -ml-2 min-w-0">
                    <button
                      type="button"
                      aria-label="写真を選択"
                      disabled={composeImages.length >= effectiveMaxBoardImages}
                      onClick={() => composeImageInputRef.current?.click()}
                      className={`h-9 px-2 rounded-lg inline-flex items-center justify-center gap-1 transition-colors disabled:opacity-30 ${
                        composeImages.length > 0
                          ? 'text-[#18181B] font-semibold'
                          : 'text-[#52525B] active:bg-[#F4F4F5]'
                      }`}
                    >
                      <AppIcon name="image" className="w-[20px] h-[20px]" />
                      {composeImages.length > 0 && (
                        <span className="font-num text-[11px] font-semibold leading-none">
                          {composeImages.length}/{effectiveMaxBoardImages}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      aria-label="カメラで撮影"
                      disabled={composeImages.length >= effectiveMaxBoardImages}
                      onClick={() => composeCameraInputRef.current?.click()}
                      className="w-9 h-9 rounded-lg inline-flex items-center justify-center text-[#52525B] active:bg-[#F4F4F5] transition-colors disabled:opacity-30"
                    >
                      <AppIcon name="camera" className="w-[20px] h-[20px]" />
                    </button>

                    <button
                      type="button"
                      aria-label="外部メディアリンク"
                      aria-pressed={linkActive}
                      onClick={() => {
                        const next = !composeLinkOpen;
                        setComposeLinkOpen(next);
                        if (next) {
                          requestAnimationFrame(() => composeEmbedInputRef.current?.focus());
                        }
                      }}
                      className={`w-9 h-9 rounded-lg inline-flex items-center justify-center transition-colors ${
                        linkActive
                          ? 'text-[#18181B] bg-[#F4F4F5]'
                          : 'text-[#52525B] active:bg-[#F4F4F5]'
                      }`}
                    >
                      <AppIcon name="link" className="w-[19px] h-[19px]" />
                    </button>

                    {myCourseTagOptions.length > 0 && (
                      <button
                        type="button"
                        aria-label="講義タグ"
                        aria-pressed={courseTagTrayOpen || Boolean(composeCourseTag)}
                        onClick={() => setCourseTagTrayOpen((v) => !v)}
                        className={`w-9 h-9 rounded-lg inline-flex items-center justify-center text-[15px] font-semibold transition-colors ${
                          courseTagTrayOpen || composeCourseTag
                            ? 'text-[#18181B] bg-[#F4F4F5]'
                            : 'text-[#52525B] active:bg-[#F4F4F5]'
                        }`}
                      >
                        #
                      </button>
                    )}

                    {composeImages.length > 0 && composeImages.length < effectiveMaxBoardImages && (
                      <button
                        type="button"
                        aria-label="写真を追加"
                        onClick={() => composeImageInputRef.current?.click()}
                        className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-[18px] font-normal text-[#52525B] active:bg-[#F4F4F5] transition-colors shrink-0"
                      >
                        +
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {bodyCharCount > 0 && (
                      <span className="font-num text-[11px] font-normal text-[#A1A1AA] whitespace-nowrap">
                        {bodyCharCount}文字
                      </span>
                    )}
                    {!props.isGuest && (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={composeHdMode}
                        aria-label="画質切替"
                        onClick={() => setComposeHdMode((v: boolean) => !v)}
                        className={`h-[26px] px-2 rounded-[5px] text-[11px] font-semibold tracking-[0.01em] whitespace-nowrap shrink-0 transition-colors ${
                          composeHdMode
                            ? 'bg-[#18181B] text-[#FFFFFF]'
                            : 'border border-[#E4E4E7] bg-[#FFFFFF] text-[#71717A] active:bg-[#F4F4F5]'
                        }`}
                      >
                        {composeHdMode ? 'HD' : '標準'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Multi-Draft Bottom Sheet (`下書き一覧`) */}
              {draftsSheetOpen && (
                <div
                  ref={draftsSheet.overlayRef}
                  role="dialog"
                  aria-modal="true"
                  aria-label="下書き"
                  className={getExpandableSheetOverlayClass(draftsSheet.isFullscreen, 'z-[120]')}
                >
                  <div
                    onClick={draftsSheet.animateClose}
                    className="absolute inset-0 kn-overlay-scrim anim-fade"
                  />
                  <div
                    ref={draftsSheet.sheetRef}
                    {...draftsSheet.bodyHandlers}
                    className={getExpandableSheetFrameClass(draftsSheet.isFullscreen, draftsSheet.hasSheetInteracted, 'h-[66dvh]')}
                  >
                    <div
                      ref={draftsSheet.headerDragZoneRef}
                      {...draftsSheet.headerHandlers}
                      className="px-4 pt-2.5 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
                    >
                      <SheetGrabberBar grabberProps={draftsSheet.grabberProps} isFullscreen={draftsSheet.isFullscreen} />
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-[15px] font-bold text-[var(--kn-text-primary)]">
                          下書き {savedDrafts.length > 0 ? `(${savedDrafts.length})` : ''}
                        </h4>
                        <button
                          type="button"
                          aria-label="閉じる"
                          onClick={draftsSheet.animateClose}
                          className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] flex items-center justify-center smooth-tap"
                        >
                          <AppIcon name="close" className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div
                      ref={draftsSheet.scrollRef}
                      className={`flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-3 flex flex-col gap-3 ${
                        draftsSheet.isFullscreen ? 'pb-4' : 'pb-[max(1rem,var(--sab))]'
                      }`}
                    >
                    {(composeTitle.trim() || composeBody.trim()) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (handleSaveNamedDraft?.()) {
                            draftsSheet.animateClose();
                          }
                        }}
                        className="w-full h-11 rounded-[14px] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-white text-[13px] font-bold transition-colors smooth-tap shrink-0"
                      >
                        現在の内容を保存
                      </button>
                    )}

                    <div className="flex-1 min-h-0 divide-y divide-[var(--kn-border-subtle)]">
                      {savedDrafts.length === 0 ? (
                        <div className="py-8 text-center text-[13px] text-[var(--kn-text-muted)]">
                          保存された下書きはありません
                        </div>
                      ) : (
                        savedDrafts.map((draft: SavedBoardDraft) => (
                          <div key={draft.id} className="py-3 flex items-center gap-3 min-w-0">
                            <button
                              type="button"
                              onClick={() => {
                                handleLoadNamedDraft?.(draft);
                                setDraftsSheetOpen(false);
                              }}
                              className="flex-1 min-w-0 text-left smooth-tap"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="px-2 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)] shrink-0">
                                  {draft.board}
                                </span>
                                <span className="font-num text-[11px] text-[var(--kn-text-muted)] shrink-0">
                                  {formatDraftSavedAtLabel(draft.updatedAtMs)}
                                </span>
                              </div>
                              <div className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate mt-1">
                                {draft.title.trim() || '無題の下書き'}
                              </div>
                              {stripInlineImageMarkers(draft.body).trim() && (
                                <div className="text-[12px] text-[var(--kn-text-muted)] truncate mt-0.5">
                                  {stripInlineImageMarkers(draft.body)}
                                </div>
                              )}
                            </button>
                            <button
                              type="button"
                              aria-label="下書きを削除"
                              onClick={() => handleDeleteNamedDraft?.(draft.id)}
                              className="w-8 h-8 rounded-full hover:bg-[var(--kn-surface-subtle)] text-[var(--kn-text-muted)] flex items-center justify-center shrink-0 smooth-tap"
                            >
                              <AppIcon name="close" className="w-4 h-4" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
              );
            })()}
            {discardDialogOpen && (
              <div className="fixed inset-0 z-[120] flex items-center justify-center p-6">
                <div
                  onClick={() => setDiscardDialogOpen(false)}
                  className="absolute inset-0 kn-overlay-scrim anim-fade"
                />
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="board-discard-title"
                  className="relative w-full max-w-[320px] rounded-[24px] bg-[var(--kn-surface)] px-6 pt-7 pb-6 shadow-[0_16px_40px_rgba(25,31,40,0.16)] anim-pop-burst"
                >
                  <h4
                    id="board-discard-title"
                    className="text-[19px] font-bold leading-[1.35] tracking-[-0.025em] text-[var(--kn-text-primary)]"
                  >
                    あとで投稿しますか？
                  </h4>
                  <p className="mt-2 text-[14.5px] leading-[1.55] text-[var(--kn-text-secondary)]">
                    これまで入力した内容は保存されません。
                  </p>
                  <div className="mt-6 grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setDiscardDialogOpen(false)}
                      className="h-[50px] rounded-[16px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[15px] font-semibold text-[var(--kn-text-primary)] transition-colors kn-press smooth-tap"
                    >
                      キャンセル
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDiscardDialogOpen(false);
                        closeComposeWithCleanup();
                      }}
                      className="h-[50px] rounded-[16px] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[15px] font-semibold text-[var(--kn-brand-ink)] transition-colors kn-press smooth-tap"
                    >
                      閉じる
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </ModalPortal>
      )}

    </>
  );
}
