'use client';

import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { hapticLight } from '@/lib/haptics';
import {
  insertImagesAtBlockCursor,
  normalizeComposerBlocks,
  parseComposerBlocks,
  removeInlineImageBlock,
  reorderComposerBlocks,
  serializeComposerBlocks,
  stripInlineImageMarkers,
  type InlineComposerBlock,
} from '@/lib/inlineBodyImages';
import { formatImageByteSize } from '@/lib/media/imageFileSupport';

export interface InlineComposerImageItem {
  key: string;
  url: string;
  status?: 'uploading' | 'ready' | 'error';
  progress?: number;
  mode?: 'standard' | 'hd';
  filterClassName?: string;
  width?: number;
  height?: number;
  sizeBytes?: number;
}

export interface InlineBodyCursorSnapshot {
  blockId: string;
  textBlockIndex: number;
  cursorOffset: number;
}

export interface InlineBodyComposerHandle {
  insertImagesAtCursor: (keys: string[]) => void;
  insertImageAtCursor: (key: string, target?: { blockId: string; cursorOffset: number } | null) => void;
  getCursorSnapshot: () => InlineBodyCursorSnapshot | null;
  focusLastTextBlock: () => void;
}

interface InlineBodyComposerProps {
  value: string;
  onChange: (nextValue: string) => void;
  images: InlineComposerImageItem[];
  maxImages?: number;
  ariaLabel?: string;
  placeholder?: string;
  textareaClassName?: string;
  containerClassName?: string;
  minRows?: number;
  maxVisibleChars?: number;
  disabled?: boolean;
  onPasteText?: () => void;
  onBlurText?: () => void;
  onRemoveImage?: (key: string) => void;
  onEditImage?: (key: string) => void;
  onRetryImage?: (key: string) => void;
  onToggleImageQuality?: (key: string) => void;
  onRequestPickInlineImage?: () => void;
  composerRef?: React.Ref<InlineBodyComposerHandle>;
}

function formatImageMetaCaption(item: InlineComposerImageItem, natural?: { w: number; h: number }): string {
  const w = item.width && item.width > 0 ? item.width : natural?.w ?? 0;
  const h = item.height && item.height > 0 ? item.height : natural?.h ?? 0;
  const dims = w > 0 && h > 0 ? `${w} × ${h}` : '';
  const size =
    typeof item.sizeBytes === 'number' && item.sizeBytes > 0
      ? item.sizeBytes >= 1024 * 1024
        ? `${(item.sizeBytes / (1024 * 1024)).toFixed(1)}MB`
        : `${(item.sizeBytes / 1024).toFixed(1)}KB`
      : '';
  if (dims && size) return `${dims} | ${size}`;
  if (dims) return dims;
  if (size) return formatImageByteSize(item.sizeBytes ?? 0);
  return '';
}

export function InlineBodyComposer({
  value,
  onChange,
  images,
  ariaLabel = '本文',
  placeholder = '本文を入力',
  textareaClassName = 'text-[14px]',
  containerClassName = '',
  minRows = 4,
  maxVisibleChars,
  disabled = false,
  onPasteText,
  onBlurText,
  onRemoveImage,
  onEditImage,
  onRetryImage,
  onToggleImageQuality,
  composerRef,
}: InlineBodyComposerProps) {
  const imageKeys = useMemo(() => images.map((img) => img.key), [images]);
  const imageMap = useMemo(() => new Map(images.map((img) => [img.key, img])), [images]);
  const imageKeysSig = imageKeys.join('|');

  const [blocks, setBlocks] = useState<InlineComposerBlock[]>(() =>
    normalizeComposerBlocks(parseComposerBlocks(value, imageKeys))
  );
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;

  const valueRef = useRef(value);
  valueRef.current = value;

  const textareaMapRef = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const composerElementRef = useRef<HTMLDivElement>(null);
  const blockElMapRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const cursorSnapshotRef = useRef<{ blockId: string; cursorOffset: number } | null>(null);
  const pendingFocusBlockIdRef = useRef<string | null>(null);
  const [draggingBlockId, setDraggingBlockId] = useState<string | null>(null);
  const [naturalDimsMap, setNaturalDimsMap] = useState<Record<string, { w: number; h: number }>>({});
  const dragSessionRef = useRef<{
    pointerId: number;
    blockId: string;
    lastY: number;
    moved: boolean;
  } | null>(null);

  // Sync blocks when parent resets value or image keys change externally (skip while actively dragging)
  useEffect(() => {
    if (dragSessionRef.current) return;
    const currentSerialized = serializeComposerBlocks(blocksRef.current, imageKeys);
    if (value === currentSerialized) return;
    const parsed = normalizeComposerBlocks(parseComposerBlocks(value, imageKeys));
    setBlocks(parsed);
  }, [value, imageKeys, imageKeysSig]);

  // Auto-size every textarea to fit its content cleanly without inner scrollbars
  useLayoutEffect(() => {
    textareaMapRef.current.forEach((el) => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    });
  }, [blocks, value]);

  // Focus trailing text block cleanly after inserting an inline image
  useEffect(() => {
    const focusId = pendingFocusBlockIdRef.current;
    if (!focusId) return;
    pendingFocusBlockIdRef.current = null;
    requestAnimationFrame(() => {
      const el = textareaMapRef.current.get(focusId);
      if (el) {
        el.focus();
        el.setSelectionRange(0, 0);
        cursorSnapshotRef.current = { blockId: focusId, cursorOffset: 0 };
      }
    });
  }, [blocks]);

  const commitBlocks = useCallback(
    (nextRawBlocks: InlineComposerBlock[]) => {
      const normalized = normalizeComposerBlocks(nextRawBlocks);
      blocksRef.current = normalized;
      setBlocks(normalized);
      const serialized = serializeComposerBlocks(normalized, imageKeys);
      valueRef.current = serialized;
      onChange(serialized);
    },
    [imageKeys, onChange]
  );

  const insertAtCursor = useCallback(
    (keysToInsert: string[], explicitTarget?: { blockId: string; cursorOffset: number } | null) => {
      const cleanKeys = keysToInsert.filter(Boolean);
      if (cleanKeys.length === 0) return;
      const target = explicitTarget ?? cursorSnapshotRef.current;
      const res = insertImagesAtBlockCursor({
        blocks: blocksRef.current,
        targetBlockId: target?.blockId ?? null,
        cursorOffset: target?.cursorOffset ?? null,
        insertedImageKeys: cleanKeys,
      });
      pendingFocusBlockIdRef.current = res.focusTextBlockId;
      commitBlocks(res.blocks);
    },
    [commitBlocks]
  );

  useImperativeHandle(
    composerRef,
    () => ({
      insertImagesAtCursor: (keys: string[]) => insertAtCursor(keys),
      insertImageAtCursor: (key: string, target) => insertAtCursor([key], target),
      getCursorSnapshot: () => {
        const snap = cursorSnapshotRef.current;
        if (!snap) return null;
        let textIdx = 0;
        for (const block of blocksRef.current) {
          if (block.kind === 'text') {
            if (block.id === snap.blockId) {
              return { blockId: snap.blockId, textBlockIndex: textIdx, cursorOffset: snap.cursorOffset };
            }
            textIdx += 1;
          }
        }
        return null;
      },
      focusLastTextBlock: () => {
        for (let i = blocksRef.current.length - 1; i >= 0; i -= 1) {
          const b = blocksRef.current[i];
          if (b.kind === 'text') {
            const el = textareaMapRef.current.get(b.id);
            if (el) {
              el.focus();
              const end = el.value.length;
              el.setSelectionRange(end, end);
              cursorSnapshotRef.current = { blockId: b.id, cursorOffset: end };
            }
            return;
          }
        }
      },
    }),
    [insertAtCursor]
  );

  const placedImageKeys = useMemo(() => {
    const set = new Set<string>();
    for (const block of blocks) {
      if (block.kind === 'image') set.add(block.imageKey);
    }
    return set;
  }, [blocks]);

  const unplacedImages = useMemo(
    () => images.filter((img) => !placedImageKeys.has(img.key)),
    [images, placedImageKeys]
  );

  const handleTextChange = (blockId: string, rawNext: string, cursorPos: number | null) => {
    let nextText = rawNext;
    if (typeof maxVisibleChars === 'number' && maxVisibleChars > 0) {
      const textBlocks = blocksRef.current.filter(
        (b): b is Extract<InlineComposerBlock, { kind: 'text' }> => b.kind === 'text'
      );
      const otherBlocks = textBlocks.filter((b) => b.id !== blockId);
      const otherVisibleLen = otherBlocks.reduce(
        (sum, b) => sum + stripInlineImageMarkers(b.value).trim().length,
        0
      );
      const joinNewlines = Math.max(0, otherBlocks.filter((b) => b.value.trim().length > 0).length);
      const allowedForThisBlock = Math.max(0, maxVisibleChars - otherVisibleLen - joinNewlines);
      if (nextText.length > allowedForThisBlock) {
        nextText = nextText.slice(0, allowedForThisBlock);
      }
    }

    if (typeof cursorPos === 'number') {
      cursorSnapshotRef.current = { blockId, cursorOffset: Math.min(cursorPos, nextText.length) };
    }
    const nextBlocks = blocksRef.current.map((b) =>
      b.kind === 'text' && b.id === blockId ? { ...b, value: nextText } : b
    );
    commitBlocks(nextBlocks);
  };

  const trackSelection = (blockId: string, el: HTMLTextAreaElement) => {
    cursorSnapshotRef.current = {
      blockId,
      cursorOffset: el.selectionStart ?? el.value.length,
    };
  };

  // Drag handle pointer flow (DCInside style: grab `=` on text or photo block, highlight gray, live swap on midpoint crossing)
  const startBlockDrag = (blockId: string, e: React.PointerEvent<HTMLButtonElement>) => {
    const composer = composerElementRef.current;
    if (!composer || disabled || e.button !== 0 || dragSessionRef.current || blocksRef.current.length <= 1) return;
    e.preventDefault();
    e.stopPropagation();
    // The keyed handle moves in the DOM during a reorder. Keep capture on the stable editor.
    composer.setPointerCapture(e.pointerId);
    dragSessionRef.current = {
      pointerId: e.pointerId,
      blockId,
      lastY: e.clientY,
      moved: false,
    };
    setDraggingBlockId(blockId);
    void hapticLight();
  };

  const moveBlockDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const sess = dragSessionRef.current;
    if (!sess || sess.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();

    const list = blocksRef.current;
    const currIdx = list.findIndex((b) => b.id === sess.blockId);
    if (currIdx < 0) return;

    const pointerY = e.clientY;
    const movement = pointerY - sess.lastY;
    sess.lastY = pointerY;
    // Check upward swap across previous sibling midpoint
    if (movement < 0 && currIdx > 0) {
      const prevBlock = list[currIdx - 1];
      const prevEl = blockElMapRef.current.get(prevBlock.id);
      if (prevEl) {
        const rect = prevEl.getBoundingClientRect();
        if (pointerY < rect.top + rect.height * 0.52) {
          const swapped = reorderComposerBlocks(list, currIdx, currIdx - 1, { normalize: false });
          blocksRef.current = swapped;
          setBlocks(swapped);
          sess.moved = true;
          void hapticLight();
          return;
        }
      }
    }
    // Check downward swap across next sibling midpoint
    if (movement > 0 && currIdx < list.length - 1) {
      const nextBlock = list[currIdx + 1];
      const nextEl = blockElMapRef.current.get(nextBlock.id);
      if (nextEl) {
        const rect = nextEl.getBoundingClientRect();
        if (pointerY > rect.top + rect.height * 0.48) {
          const swapped = reorderComposerBlocks(list, currIdx, currIdx + 1, { normalize: false });
          blocksRef.current = swapped;
          setBlocks(swapped);
          sess.moved = true;
          void hapticLight();
        }
      }
    }
  };

  const endBlockDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const sess = dragSessionRef.current;
    if (!sess || sess.pointerId !== e.pointerId) return;
    e.stopPropagation();
    dragSessionRef.current = null;
    setDraggingBlockId(null);
    if (sess.moved) {
      commitBlocks(blocksRef.current);
    }
  };

  const handleDragKeyDown = (blockId: string, e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    const list = blocksRef.current;
    const currIdx = list.findIndex((b) => b.id === blockId);
    if (currIdx < 0) return;
    if (e.key === 'ArrowUp' && currIdx > 0) {
      e.preventDefault();
      commitBlocks(reorderComposerBlocks(list, currIdx, currIdx - 1));
    } else if (e.key === 'ArrowDown' && currIdx < list.length - 1) {
      e.preventDefault();
      commitBlocks(reorderComposerBlocks(list, currIdx, currIdx + 1));
    }
  };

  const hasImagesInBody = blocks.some((b) => b.kind === 'image');
  const hasMultipleBlocks = blocks.length > 1;
  let textBlockCounter = 0;

  return (
    <div
      ref={composerElementRef}
      className={`w-full min-w-0 flex flex-col gap-1 ${containerClassName}`}
      onPointerMove={moveBlockDrag}
      onPointerUp={endBlockDrag}
      onPointerCancel={endBlockDrag}
      onLostPointerCapture={endBlockDrag}
    >
      {blocks.map((block, idx) => {
        const isDragging = draggingBlockId === block.id;

        if (block.kind === 'text') {
          const isFirstText = textBlockCounter === 0;
          textBlockCounter += 1;
          const isEmpty = block.value.trim().length === 0;
          const isLeadingEmptyBeforeImage =
            isFirstText && isEmpty && hasImagesInBody && blocks[idx + 1]?.kind === 'image';
          const isEmptyAroundImage = isEmpty && hasImagesInBody;
          const lineCount = block.value.split('\n').length;
          const computedRows = isEmptyAroundImage
            ? 1
            : hasMultipleBlocks
              ? Math.max(1, Math.min(10, lineCount))
              : Math.max(minRows, Math.min(14, lineCount));

          // Show the `=` drag handle on text blocks when images exist and the block has content (or is dragging)
          const showTextDragHandle = (hasMultipleBlocks && !isEmpty) || isDragging;

          return (
            <div
              key={block.id}
              ref={(el) => {
                if (el) blockElMapRef.current.set(block.id, el);
                else blockElMapRef.current.delete(block.id);
              }}
              data-inline-text-block="true"
              className={`flex items-start gap-1.5 transition-colors ${
                isDragging
                  ? 'rounded-lg bg-[#FFFFFF] -mx-2 px-2 py-2 shadow-[0_8px_24px_rgba(24,24,27,0.12)] ring-1 ring-[#E4E4E7]'
                  : isLeadingEmptyBeforeImage
                    ? 'py-0 -mb-0.5'
                    : isEmptyAroundImage
                      ? 'py-0.5'
                      : 'py-0.5'
              }`}
            >
              <textarea
                ref={(el) => {
                  if (el) textareaMapRef.current.set(block.id, el);
                  else textareaMapRef.current.delete(block.id);
                }}
                rows={computedRows}
                disabled={disabled}
                aria-label={isFirstText ? ariaLabel : `${ariaLabel}の続き`}
                value={block.value}
                onPaste={() => onPasteText?.()}
                onFocus={(e) => trackSelection(block.id, e.currentTarget)}
                onClick={(e) => trackSelection(block.id, e.currentTarget)}
                onKeyUp={(e) => trackSelection(block.id, e.currentTarget)}
                onSelect={(e) => trackSelection(block.id, e.currentTarget)}
                onBlur={() => onBlurText?.()}
                onChange={(e) => handleTextChange(block.id, e.currentTarget.value, e.currentTarget.selectionStart)}
                placeholder={
                  isLeadingEmptyBeforeImage
                    ? ''
                    : isFirstText
                      ? placeholder
                      : '本文を入力'
                }
                className={`flex-1 min-w-0 resize-none overflow-hidden border-0 bg-transparent p-0 text-[#18181B] placeholder:text-[#A1A1AA] focus:outline-none ${
                  isLeadingEmptyBeforeImage
                    ? 'min-h-0 leading-[1.25]'
                    : isEmptyAroundImage
                      ? 'min-h-0 leading-[1.6]'
                      : hasMultipleBlocks
                        ? 'min-h-0 leading-[1.7]'
                        : 'leading-[1.7]'
                } ${textareaClassName}`}
              />
              {showTextDragHandle && (
                <button
                  type="button"
                  aria-label="文章の位置を変更"
                  onPointerDown={(e) => startBlockDrag(block.id, e)}
                  data-no-sheet-drag
                  onKeyDown={(e) => handleDragKeyDown(block.id, e)}
                  className="w-7 h-7 -mr-1 shrink-0 flex items-center justify-center rounded-lg text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] touch-none select-none cursor-grab active:cursor-grabbing"
                >
                  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true">
                    <path d="M5 9.5h14M5 14.5h14" />
                  </svg>
                </button>
              )}
            </div>
          );
        }

        const item = imageMap.get(block.imageKey);
        if (!item) return null;
        const orderNum = imageKeys.indexOf(block.imageKey) + 1;
        const metaCaption = formatImageMetaCaption(item, naturalDimsMap[item.key]);
        const showImageDragHandle = hasMultipleBlocks || isDragging;
        const isPendingOrError = item.status === 'uploading' || item.status === 'error';

        return (
          <div
            key={block.id}
            ref={(el) => {
              if (el) blockElMapRef.current.set(block.id, el);
              else blockElMapRef.current.delete(block.id);
            }}
            data-inline-image-block="true"
            className={`transition-colors ${
              isDragging
                ? 'rounded-lg bg-[#FFFFFF] -mx-2 px-2 py-2 shadow-[0_8px_24px_rgba(24,24,27,0.12)] ring-1 ring-[#E4E4E7]'
                : 'py-1'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex-1 min-w-0 flex justify-center">
                <div
                  className={`relative inline-block max-w-full overflow-hidden rounded-[6px] ${
                    isPendingOrError ? 'min-w-[180px] min-h-[120px] bg-[var(--kn-surface-subtle)]' : ''
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.url}
                    alt={`本文内画像 ${orderNum}`}
                    draggable={false}
                    onLoad={(e) => {
                      const nw = e.currentTarget.naturalWidth;
                      const nh = e.currentTarget.naturalHeight;
                      if (nw > 0 && nh > 0 && !naturalDimsMap[item.key]) {
                        setNaturalDimsMap((prev) => ({ ...prev, [item.key]: { w: nw, h: nh } }));
                      }
                    }}
                    className={`block max-w-full w-auto max-h-[460px] h-auto select-none ${
                      item.filterClassName ?? ''
                    } ${item.status === 'uploading' ? 'opacity-60' : ''}`}
                  />

                  {/* Top Left Rotate/Edit Button hugging the actual image corner */}
                  {onEditImage && item.status !== 'uploading' && (
                    <button
                      type="button"
                      aria-label="画像を編集"
                      onClick={() => onEditImage(block.imageKey)}
                      className="absolute top-2 left-2 w-8 h-8 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center transition-colors smooth-tap"
                    >
                      <svg viewBox="0 0 24 24" className="w-[18px] h-[18px]" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                        <path d="M21 3v6h-6" />
                      </svg>
                    </button>
                  )}

                  {/* Top Right Delete `×` Button hugging the actual image corner */}
                  <button
                    type="button"
                    onClick={() => {
                      commitBlocks(removeInlineImageBlock(blocksRef.current, block.imageKey));
                      onRemoveImage?.(block.imageKey);
                    }}
                    aria-label="本文から画像を削除"
                    className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center transition-colors smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>

                  {/* Uploading / Error Status Overlay */}
                  {item.status === 'uploading' && (
                    <div className="absolute inset-0 bg-black/45 flex flex-col items-center justify-center gap-2.5 px-4">
                      <span className="font-num tabular-nums inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#191F28]/85 text-white text-[12px] font-bold shadow-sm">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#3182F6] animate-pulse" />
                        {typeof item.progress === 'number' && item.progress > 0
                          ? `アップロード中 ${item.progress}%`
                          : '画像を最適化中…'}
                      </span>
                      <div className="w-full max-w-[168px] h-1.5 rounded-full bg-white/30 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#3182F6] transition-[width] duration-150"
                          style={{ width: `${Math.max(10, Math.min(100, item.progress ?? 12))}%` }}
                        />
                      </div>
                    </div>
                  )}
                  {item.status === 'error' && (
                    <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center gap-2 p-3 text-center">
                      <span className="text-[12px] font-bold text-white">読み込みに失敗しました</span>
                      {onRetryImage && (
                        <button
                          type="button"
                          onClick={() => onRetryImage(block.imageKey)}
                          className="px-3 py-1.5 rounded-full bg-white text-[var(--kn-text-primary)] text-[12px] font-bold smooth-tap"
                        >
                          再試行
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Right-side `=` Drag Handle for Photo Block (only when reorderable) */}
              {showImageDragHandle && (
                <button
                  type="button"
                  aria-label="写真の位置を変更"
                  onPointerDown={(e) => startBlockDrag(block.id, e)}
                  data-no-sheet-drag
                  onKeyDown={(e) => handleDragKeyDown(block.id, e)}
                  className="w-8 h-12 -mr-1.5 shrink-0 flex items-center justify-center rounded-lg text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] touch-none select-none cursor-grab active:cursor-grabbing"
                >
                  <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true">
                    <path d="M5 9.5h14M5 14.5h14" />
                  </svg>
                </button>
              )}
            </div>

            {/* Bottom-right Dimensions, File Size & Per-Image Quality Toggle */}
            {(metaCaption || item.mode === 'hd' || (onToggleImageQuality && item.status === 'ready')) && (
              <div className={`mt-1 flex items-center justify-end gap-1.5 font-num text-[11px] text-[#71717A] ${showImageDragHandle ? 'pr-8' : ''}`}>
                {onToggleImageQuality && item.status === 'ready' ? (
                  <button
                    type="button"
                    aria-label="画像の画質を切り替え"
                    onClick={() => onToggleImageQuality(block.imageKey)}
                    className={`px-1.5 py-0.5 rounded-[4px] text-[11px] font-semibold leading-none transition-colors ${
                      item.mode === 'hd'
                        ? 'bg-[#18181B] text-white'
                        : 'border border-[#E4E4E7] bg-white text-[#71717A] active:bg-[#F4F4F5]'
                    }`}
                  >
                    {item.mode === 'hd' ? 'HD' : '標準'}
                  </button>
                ) : (
                  item.mode === 'hd' && (
                    <span className="px-1.5 py-0.5 rounded-[4px] bg-[#18181B] text-white text-[11px] font-semibold leading-none">
                      HD
                    </span>
                  )
                )}
                {metaCaption && <span>{metaCaption}</span>}
              </div>
            )}
          </div>
        );
      })}

      {/* Unplaced attached images quick-insert */}
      {unplacedImages.length > 0 && (
        <div className="pt-1.5 flex items-center gap-1.5 flex-wrap">
          {unplacedImages.map((img) => {
            const idxNum = imageKeys.indexOf(img.key) + 1;
            return (
              <button
                key={`place_${img.key}`}
                type="button"
                disabled={disabled}
                onClick={() => insertAtCursor([img.key])}
                className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[11px] font-semibold text-[var(--kn-text-primary)] smooth-tap"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={img.url} alt="" className="w-4 h-4 rounded-full object-cover shrink-0" />
                <span>写真#{idxNum}を本文に挿入</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
