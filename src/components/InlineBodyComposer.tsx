'use client';

import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import {
  insertImagesAtBlockCursor,
  moveInlineImageBlock,
  normalizeComposerBlocks,
  parseComposerBlocks,
  removeInlineImageBlock,
  serializeComposerBlocks,
  stripInlineImageMarkers,
  type InlineComposerBlock,
} from '@/lib/inlineBodyImages';

export interface InlineComposerImageItem {
  key: string;
  url: string;
  status?: 'uploading' | 'ready' | 'error';
  mode?: 'standard' | 'hd';
  filterClassName?: string;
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
  onRequestPickInlineImage?: () => void;
  composerRef?: React.Ref<InlineBodyComposerHandle>;
}

export function InlineBodyComposer({
  value,
  onChange,
  images,
  maxImages = 4,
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
  onRequestPickInlineImage,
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
  const cursorSnapshotRef = useRef<{ blockId: string; cursorOffset: number } | null>(null);
  const pendingFocusBlockIdRef = useRef<string | null>(null);

  // Sync blocks when parent resets value (e.g. after publish) or image key ordering changes externally
  useEffect(() => {
    const currentSerialized = serializeComposerBlocks(blocksRef.current, imageKeys);
    if (value === currentSerialized) return;
    const parsed = normalizeComposerBlocks(parseComposerBlocks(value, imageKeys));
    setBlocks(parsed);
  }, [value, imageKeys, imageKeysSig]);

  // Move focus cleanly to the trailing text block right after inserting an inline image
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

  const inlineImageCount = placedImageKeys.size;
  const canAddMorePhotos = images.length < maxImages;

  const handleTextChange = (blockId: string, rawNext: string, cursorPos: number | null) => {
    let nextText = rawNext;
    if (typeof maxVisibleChars === 'number' && maxVisibleChars > 0) {
      const textBlocks = blocksRef.current.filter((b): b is Extract<InlineComposerBlock, { kind: 'text' }> => b.kind === 'text');
      const otherBlocks = textBlocks.filter((b) => b.id !== blockId);
      const otherVisibleLen = otherBlocks.reduce((sum, b) => sum + stripInlineImageMarkers(b.value).trim().length, 0);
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

  const hasMultipleBlocks = blocks.length > 1;
  let textBlockCounter = 0;

  return (
    <div className={`w-full min-w-0 flex flex-col gap-2 ${containerClassName}`}>
      {blocks.map((block, idx) => {
        if (block.kind === 'text') {
          const isFirstText = textBlockCounter === 0;
          textBlockCounter += 1;
          const lineCount = block.value.split('\n').length;
          const computedRows = hasMultipleBlocks
            ? Math.max(2, Math.min(8, lineCount))
            : Math.max(minRows, Math.min(12, lineCount));

          return (
            <textarea
              key={block.id}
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
                isFirstText
                  ? placeholder
                  : '画像の続きの文章を入力（このまま次の段落や画像も追加できます）'
              }
              className={`w-full resize-none border-0 bg-transparent p-0 text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] leading-[1.68] focus:outline-none ${textareaClassName}`}
            />
          );
        }

        const item = imageMap.get(block.imageKey);
        if (!item) return null;
        const orderNum = imageKeys.indexOf(block.imageKey) + 1;
        const canMoveUp = idx > 0;
        const canMoveDown = idx < blocks.length - 1;

        return (
          <div
            key={block.id}
            data-inline-image-block="true"
            className="relative rounded-2xl overflow-hidden bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)]"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.url}
              alt={`本文内画像 ${orderNum}`}
              className={`w-full max-h-[260px] object-contain bg-[var(--kn-surface-subtle)] ${
                item.filterClassName ?? ''
              } ${item.status === 'uploading' ? 'opacity-60' : ''}`}
            />

            {/* Top Left Index & Quality Badge */}
            <div className="absolute top-2 left-2 flex items-center gap-1.5">
              <span className="px-2 py-0.5 rounded-full bg-[#191F28]/80 text-[#FFFFFF] text-[11px] font-bold font-num">
                画像 #{orderNum}
              </span>
              {item.mode === 'hd' && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#2563EB] text-[#FFFFFF] text-[11px] font-bold">
                  HD
                </span>
              )}
              {item.status === 'uploading' && (
                <span className="px-2 py-0.5 rounded-full bg-[#191F28]/80 text-[#FFFFFF] text-[11px] font-bold">
                  準備中…
                </span>
              )}
              {item.status === 'error' && (
                <span className="px-2 py-0.5 rounded-full bg-[#BC1B2A] text-[#FFFFFF] text-[11px] font-bold">
                  エラー
                </span>
              )}
            </div>

            {/* Top Right Reorder / Remove Controls */}
            <div className="absolute top-2 right-2 flex items-center gap-1">
              <button
                type="button"
                disabled={!canMoveUp}
                onClick={() => commitBlocks(moveInlineImageBlock(blocksRef.current, block.imageKey, 'up'))}
                aria-label="画像を上へ移動"
                className="w-7 h-7 rounded-full bg-[#191F28]/80 text-[#FFFFFF] text-[12px] font-bold flex items-center justify-center disabled:opacity-35 smooth-tap"
              >
                ↑
              </button>
              <button
                type="button"
                disabled={!canMoveDown}
                onClick={() => commitBlocks(moveInlineImageBlock(blocksRef.current, block.imageKey, 'down'))}
                aria-label="画像を下へ移動"
                className="w-7 h-7 rounded-full bg-[#191F28]/80 text-[#FFFFFF] text-[12px] font-bold flex items-center justify-center disabled:opacity-35 smooth-tap"
              >
                ↓
              </button>
              <button
                type="button"
                onClick={() => {
                  commitBlocks(removeInlineImageBlock(blocksRef.current, block.imageKey));
                  onRemoveImage?.(block.imageKey);
                }}
                aria-label="本文から画像を削除"
                className="w-7 h-7 rounded-full bg-[#191F28]/80 text-[#FFFFFF] flex items-center justify-center smooth-tap"
              >
                <AppIcon name="close" className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        );
      })}

      {/* Inline Body Image Quick-Insert Bar */}
      {(onRequestPickInlineImage || unplacedImages.length > 0 || inlineImageCount > 0) && (
        <div className="pt-1.5 flex items-center gap-1.5 flex-wrap">
          {onRequestPickInlineImage && canAddMorePhotos && (
            <button
              type="button"
              disabled={disabled}
              onClick={onRequestPickInlineImage}
              aria-label="カーソル位置に画像を挿入"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[11.5px] font-bold text-[var(--kn-text-primary)] transition-colors smooth-tap disabled:opacity-45"
            >
              <AppIcon name="image" className="w-3.5 h-3.5 text-[var(--kn-brand)] shrink-0" />
              <span>カーソル位置に画像挿入</span>
            </button>
          )}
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
          {inlineImageCount > 0 && (
            <span className="text-[11px] font-medium text-[var(--kn-text-muted)] ml-auto font-num">
              本文内画像 {inlineImageCount}枚（↑↓で順番変更可）
            </span>
          )}
        </div>
      )}
    </div>
  );
}
