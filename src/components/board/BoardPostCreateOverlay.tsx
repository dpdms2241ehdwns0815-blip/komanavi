'use client';

import type { ComponentProps } from 'react';
import type { HomeBoardChapter } from '@/components/HomeBoardChapter';
import type { BoardPostImage } from '@/types/komanavi';
import { AppIcon } from '@/components/AppIcon';
import { BOARD_MAX_EMBED_LINKS, BOARD_MAX_IMAGES, sanitizeExternalMediaUrl } from '@/lib/boardMedia';
import { BoardExternalEmbedList } from '@/components/BoardMediaComponents';
import { FLEA_MEETUP_SPOTS } from '@/data/constants';
import { KomaNaviSpotPickerModal } from '@/components/map/KomaNaviSpotMapModals';
import { formatCoordsSummary, normalizeFleaPrice } from '@/lib/fleaMeetupSpot';
import { InlineBodyComposer } from '@/components/InlineBodyComposer';
import { ModalPortal } from '@/components/ModalPortal';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { stripInlineImageMarkers } from '@/lib/inlineBodyImages';
import { UNIVERSAL_IMAGE_ACCEPT } from '@/lib/media/imageFileSupport';

export type ComposeImageDraft = {
  localId: string;
  file: File;
  previewUrl: string;
  mode: 'standard' | 'hd';
  status: 'uploading' | 'ready' | 'error';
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
    composeSheet,
    composeSubmitting,
    composeTitle,
    dedicatedPastePendingRef,
    effectiveMaxBoardImages,
    fleaInlineComposerRef,
    fleaPresetDrag,
    handlePublishComposePost,
    handleRemoveComposeImage,
    handleSelectComposeImages,
    myCourseTagOptions,
    pendingInlineInsertTargetRef,
    primaryBodyUrl,
    props,
    runSingleBoardImageUpload,
    setCommittedDedicatedUrl,
    setComposeAnon,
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

  return (
    <>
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
                                    ? 'bg-[var(--kn-brand)] text-white'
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
                      composeImages.length > 0 ? 'text-[var(--kn-link)]' : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                    }`}
                  >
                    <AppIcon name="image" className="w-[21px] h-[21px]" />
                    {composeImages.length > 0 && (
                      <span className="ml-1 font-num text-[11px] font-bold text-[var(--kn-link)]">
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
                        ? 'text-[var(--kn-link)]'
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
                        ? 'bg-[var(--kn-brand)] text-white'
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

    </>
  );
}
