'use client';

import React from 'react';
import { ShimmerBoardImg } from '@/components/BoardMediaComponents';
import { parseInlineBodySegments } from '@/lib/inlineBodyImages';

export interface InlineRenderableImage {
  url: string;
  thumbUrl?: string;
  width?: number;
  height?: number;
  mode?: 'standard' | 'hd';
  alt?: string;
  filterClassName?: string;
}

interface InlineRichBodyProps {
  text: string;
  images?: ReadonlyArray<InlineRenderableImage> | null;
  textClassName?: string;
  onSelectImage?: (imageIndex: number) => void;
  renderTextSegment?: (segmentText: string, segmentIndex: number) => React.ReactNode;
}

/**
 * Renders alternating text and inline-inserted image blocks in exact authoring order
 * (`text -> image -> text -> image`). Trailing unplaced images are handled by callers.
 */
export function InlineRichBody({
  text,
  images,
  textClassName = 'text-[15px] leading-[1.72] text-[var(--kn-text-primary)] whitespace-pre-line break-words',
  onSelectImage,
  renderTextSegment,
}: InlineRichBodyProps) {
  const { segments } = parseInlineBodySegments(text, images);
  if (segments.length === 0) return null;

  return (
    <div className="space-y-3">
      {segments.map((seg, idx) => {
        if (seg.type === 'text') {
          return (
            <div key={`txt_${idx}`} className={textClassName}>
              {renderTextSegment ? renderTextSegment(seg.text, idx) : seg.text}
            </div>
          );
        }

        const img = seg.item;
        const hasDims = Boolean(img.width && img.height && img.width > 0 && img.height > 0);
        return (
          <button
            key={`img_${seg.imageIndex}_${idx}`}
            type="button"
            onClick={() => onSelectImage?.(seg.imageIndex)}
            className="relative block w-full rounded-2xl overflow-hidden bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] smooth-tap"
            style={hasDims ? { aspectRatio: `${img.width} / ${img.height}`, maxHeight: '75dvh' } : undefined}
          >
            <div className={`w-full h-full ${img.filterClassName ?? ''}`}>
              <ShimmerBoardImg
                src={img.url || img.thumbUrl || ''}
                alt={img.alt || `本文内画像 ${seg.imageIndex + 1}`}
                width={img.width || 1200}
                height={img.height || 900}
                objectFit="contain"
              />
            </div>
            {img.mode === 'hd' && (
              <span className="absolute bottom-2 right-2 z-20 px-2 py-0.5 rounded-md bg-black/70 text-white text-[11px] font-bold">
                HD
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
