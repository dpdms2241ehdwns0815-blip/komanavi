/**
 * Pure Utilities for Inline Body Images ("text -> image -> text -> image").
 *
 * Uses compact `[[img:N]]` markers (1-based index into a post's ordered image list)
 * stored directly inside post body / caption strings so every existing database table,
 * RPC, and moderation pipeline works without breaking migrations or character limits.
 *
 * Zero external imports so Node 26 unit tests verify every invariant directly.
 */

export const INLINE_IMAGE_MARKER_RE = /\[\[img:(\d+)\]\]/g;
export interface InlineBodyTextSegment {
  type: 'text';
  text: string;
}

export interface InlineBodyImageSegment<T> {
  type: 'image';
  /** 0-based index into the original post images array. */
  imageIndex: number;
  item: T;
}

export type InlineBodySegment<T> = InlineBodyTextSegment | InlineBodyImageSegment<T>;

export type InlineComposerBlock =
  | {
      id: string;
      kind: 'text';
      value: string;
    }
  | {
      id: string;
      kind: 'image';
      imageKey: string;
    };

export function formatInlineMarker(oneBasedIndex: number): string {
  return `[[img:${Math.max(1, Math.floor(oneBasedIndex))}]]`;
}

export function hasInlineImageMarkers(text: string | null | undefined): boolean {
  if (typeof text !== 'string' || !text.includes('[[img:')) return false;
  INLINE_IMAGE_MARKER_RE.lastIndex = 0;
  return INLINE_IMAGE_MARKER_RE.test(text);
}

/**
 * Removes `[[img:N]]` markers for compact feed previews, search snippets, and visible length checks.
 */
export function stripInlineImageMarkers(text: string | null | undefined): string {
  if (typeof text !== 'string' || !text) return '';
  if (!text.includes('[[img:')) return text;
  return text
    .replace(/\r?\n?\[\[img:\d+\]\]\r?\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function formatInlineBodyPreviewText(text: string | null | undefined): string {
  const stripped = stripInlineImageMarkers(text);
  return stripped.trim();
}

/**
 * Splits a post body / caption and its associated image list into alternating inline
 * segments plus any trailing images not explicitly placed via `[[img:N]]`.
 */
export function parseInlineBodySegments<T>(
  text: string | null | undefined,
  images?: ReadonlyArray<T> | null
): {
  segments: Array<InlineBodySegment<T>>;
  trailingImages: Array<{ imageIndex: number; item: T }>;
  usedIndices: number[];
} {
  const raw = typeof text === 'string' ? text : '';
  const list = Array.isArray(images) ? images : [];
  if (list.length === 0) {
    const cleaned = stripInlineImageMarkers(raw);
    return {
      segments: cleaned ? [{ type: 'text', text: cleaned }] : [],
      trailingImages: [],
      usedIndices: [],
    };
  }

  const segments: Array<InlineBodySegment<T>> = [];
  const usedSet = new Set<number>();
  const usedIndices: number[] = [];

  INLINE_IMAGE_MARKER_RE.lastIndex = 0;
  let lastEnd = 0;
  let match: RegExpExecArray | null;

  const pushTextChunk = (chunk: string) => {
    const trimmed = chunk.replace(/^\r?\n+|\r?\n+$/g, '');
    if (!trimmed) return;
    const prev = segments[segments.length - 1];
    if (prev && prev.type === 'text') {
      prev.text = `${prev.text}\n${trimmed}`;
    } else {
      segments.push({ type: 'text', text: trimmed });
    }
  };

  while ((match = INLINE_IMAGE_MARKER_RE.exec(raw)) !== null) {
    const before = raw.slice(lastEnd, match.index);
    pushTextChunk(before);
    lastEnd = match.index + match[0].length;

    const oneBased = Number.parseInt(match[1], 10);
    const idx = oneBased - 1;
    if (Number.isInteger(idx) && idx >= 0 && idx < list.length && !usedSet.has(idx)) {
      usedSet.add(idx);
      usedIndices.push(idx);
      segments.push({
        type: 'image',
        imageIndex: idx,
        item: list[idx],
      });
    }
  }

  pushTextChunk(raw.slice(lastEnd));

  const trailingImages: Array<{ imageIndex: number; item: T }> = [];
  for (let i = 0; i < list.length; i += 1) {
    if (!usedSet.has(i)) {
      trailingImages.push({ imageIndex: i, item: list[i] });
    }
  }

  return { segments, trailingImages, usedIndices };
}

/**
 * Rewrites a serialized body string when an image list is reordered or removed,
 * keeping existing `[[img:N]]` markers pointing accurately to their moved/surviving images.
 */
export function remapInlineBodyMarkers(
  text: string,
  prevKeys: ReadonlyArray<string>,
  nextKeys: ReadonlyArray<string>
): string {
  if (!text || !text.includes('[[img:')) return text;
  const keyToNextOneBased = new Map<string, number>();
  nextKeys.forEach((key, idx) => {
    keyToNextOneBased.set(key, idx + 1);
  });

  const blocks = parseComposerBlocks(text, prevKeys);
  const filtered = blocks.filter((b) => b.kind === 'text' || keyToNextOneBased.has(b.imageKey));
  return serializeComposerBlocks(filtered, nextKeys);
}

let blockSeq = 1;
function nextBlockId(prefix: string): string {
  blockSeq += 1;
  return `${prefix}_${blockSeq}`;
}

/**
 * Converts serialized body text + ordered image keys into normalized visual editor blocks.
 * Guarantees at least one `'text'` block and clean text-block boundaries around images.
 */
export function parseComposerBlocks(
  text: string | null | undefined,
  orderedImageKeys: ReadonlyArray<string>
): InlineComposerBlock[] {
  const raw = typeof text === 'string' ? text : '';
  const blocks: InlineComposerBlock[] = [];
  const usedKeys = new Set<string>();

  const pushText = (value: string) => {
    const prev = blocks[blocks.length - 1];
    if (prev && prev.kind === 'text') {
      prev.value = prev.value && value ? `${prev.value}\n${value}` : prev.value || value;
    } else {
      blocks.push({ id: nextBlockId('txt'), kind: 'text', value });
    }
  };

  INLINE_IMAGE_MARKER_RE.lastIndex = 0;
  let lastEnd = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_IMAGE_MARKER_RE.exec(raw)) !== null) {
    const before = raw.slice(lastEnd, match.index).replace(/^\n/, '').replace(/\n$/, '');
    if (before || blocks.length === 0) {
      pushText(before);
    }
    lastEnd = match.index + match[0].length;
    const idx = Number.parseInt(match[1], 10) - 1;
    const key = idx >= 0 && idx < orderedImageKeys.length ? orderedImageKeys[idx] : undefined;
    if (key && !usedKeys.has(key)) {
      usedKeys.add(key);
      blocks.push({ id: nextBlockId('img'), kind: 'image', imageKey: key });
    }
  }

  const tail = raw.slice(lastEnd).replace(/^\n/, '');
  if (blocks.length === 0) {
    pushText(tail);
  } else if (tail || blocks[blocks.length - 1].kind === 'image') {
    pushText(tail);
  }

  if (blocks.length === 0) {
    blocks.push({ id: nextBlockId('txt'), kind: 'text', value: '' });
  }
  return blocks;
}

/**
 * Serializes visual composer blocks into canonical body string with 1-based `[[img:N]]` markers.
 */
export function serializeComposerBlocks(
  blocks: ReadonlyArray<InlineComposerBlock>,
  orderedImageKeys: ReadonlyArray<string>
): string {
  const keyToIndex = new Map<string, number>();
  orderedImageKeys.forEach((key, idx) => {
    keyToIndex.set(key, idx + 1);
  });

  const parts: string[] = [];
  for (const block of blocks) {
    if (block.kind === 'text') {
      const clean = block.value.replace(/^\r?\n+|\r?\n+$/g, (m) => (m === block.value ? '' : m));
      if (clean.length > 0) {
        parts.push(clean);
      }
      continue;
    }
    const oneBased = keyToIndex.get(block.imageKey);
    if (oneBased) {
      parts.push(formatInlineMarker(oneBased));
    }
  }
  return parts.join('\n');
}

/**
 * Ensures there is never two adjacent `'text'` blocks and always ends cleanly with a `'text'` block
 * when the final block is an `'image'`, so users can always tap to type below the last image.
 */
export function normalizeComposerBlocks(blocks: ReadonlyArray<InlineComposerBlock>): InlineComposerBlock[] {
  const merged: InlineComposerBlock[] = [];
  for (const block of blocks) {
    if (block.kind === 'text') {
      const prev = merged[merged.length - 1];
      if (prev && prev.kind === 'text') {
        const joined =
          prev.value && block.value
            ? `${prev.value}\n${block.value}`
            : prev.value || block.value;
        merged[merged.length - 1] = { ...prev, value: joined };
      } else {
        merged.push({ ...block });
      }
    } else {
      merged.push({ ...block });
    }
  }
  if (merged.length === 0 || merged[0].kind !== 'text') {
    merged.unshift({ id: nextBlockId('txt'), kind: 'text', value: '' });
  }
  if (merged[merged.length - 1].kind === 'image') {
    merged.push({ id: nextBlockId('txt'), kind: 'text', value: '' });
  }
  return merged;
}

/**
 * Splits a text block at `cursorOffset` and inserts inline image block(s) right at the cursor,
 * returning the updated blocks and the ID of the trailing text block to focus next.
 */
export function insertImagesAtBlockCursor(params: {
  blocks: ReadonlyArray<InlineComposerBlock>;
  targetBlockId?: string | null;
  cursorOffset?: number | null;
  insertedImageKeys: ReadonlyArray<string>;
}): {
  blocks: InlineComposerBlock[];
  focusTextBlockId: string;
} {
  const keysToInsert = params.insertedImageKeys.filter(Boolean);
  const current = normalizeComposerBlocks(params.blocks);
  if (keysToInsert.length === 0) {
    const fallbackText = current.find((b) => b.kind === 'text');
    return {
      blocks: current,
      focusTextBlockId: fallbackText?.id ?? '',
    };
  }

  let targetIdx = params.targetBlockId
    ? current.findIndex((b) => b.kind === 'text' && b.id === params.targetBlockId)
    : -1;
  if (targetIdx < 0) {
    // Fallback to last text block
    for (let i = current.length - 1; i >= 0; i -= 1) {
      if (current[i].kind === 'text') {
        targetIdx = i;
        break;
      }
    }
  }

  const targetBlock = current[targetIdx];
  const rawValue = targetBlock && targetBlock.kind === 'text' ? targetBlock.value : '';
  const safeCursor =
    typeof params.cursorOffset === 'number' && Number.isFinite(params.cursorOffset)
      ? Math.max(0, Math.min(rawValue.length, Math.floor(params.cursorOffset)))
      : rawValue.length;

  const beforeText = rawValue.slice(0, safeCursor).replace(/\n+$/, '');
  const afterText = rawValue.slice(safeCursor).replace(/^\n+/, '');

  const trailingTextId = nextBlockId('txt');
  const insertedBlocks: InlineComposerBlock[] = [
    ...(beforeText.length > 0 || targetIdx === 0
      ? [{ id: targetBlock?.id ?? nextBlockId('txt'), kind: 'text' as const, value: beforeText }]
      : []),
    ...keysToInsert.map((key) => ({
      id: nextBlockId('img'),
      kind: 'image' as const,
      imageKey: key,
    })),
    {
      id: trailingTextId,
      kind: 'text' as const,
      value: afterText,
    },
  ];

  const nextBlocks = [
    ...current.slice(0, targetIdx),
    ...insertedBlocks,
    ...current.slice(targetIdx + 1),
  ];

  const normalized = normalizeComposerBlocks(nextBlocks);
  let lastTextBlockId: string | undefined;
  for (let i = normalized.length - 1; i >= 0; i -= 1) {
    if (normalized[i].kind === 'text') {
      lastTextBlockId = normalized[i].id;
      break;
    }
  }
  const resolvedFocus =
    normalized.find((b) => b.kind === 'text' && b.id === trailingTextId)?.id ??
    lastTextBlockId ??
    trailingTextId;

  return {
    blocks: normalized,
    focusTextBlockId: resolvedFocus,
  };
}

export function removeInlineImageBlock(
  blocks: ReadonlyArray<InlineComposerBlock>,
  imageKey: string
): InlineComposerBlock[] {
  const withoutTarget = blocks.filter((b) => !(b.kind === 'image' && b.imageKey === imageKey));
  return normalizeComposerBlocks(withoutTarget);
}

export function moveInlineImageBlock(
  blocks: ReadonlyArray<InlineComposerBlock>,
  imageKey: string,
  direction: 'up' | 'down'
): InlineComposerBlock[] {
  const list = blocks.map((b) => ({ ...b }));
  const idx = list.findIndex((b) => b.kind === 'image' && b.imageKey === imageKey);
  if (idx < 0) return normalizeComposerBlocks(list);

  if (direction === 'up') {
    for (let i = idx - 1; i >= 0; i -= 1) {
      const candidate = list[i];
      if (candidate.kind === 'image') {
        const tmp = list[idx];
        list[idx] = candidate;
        list[i] = tmp;
        return normalizeComposerBlocks(list);
      }
      if (candidate.kind === 'text' && (candidate.value.trim().length > 0 || i > 0)) {
        const tmp = list[idx];
        list[idx] = candidate;
        list[i] = tmp;
        return normalizeComposerBlocks(list);
      }
    }
    return normalizeComposerBlocks(list);
  }

  for (let i = idx + 1; i < list.length; i += 1) {
    const candidate = list[i];
    if (candidate.kind === 'image') {
      const tmp = list[idx];
      list[idx] = candidate;
      list[i] = tmp;
      return normalizeComposerBlocks(list);
    }
    if (candidate.kind === 'text' && (candidate.value.trim().length > 0 || i < list.length - 1)) {
      const tmp = list[idx];
      list[idx] = candidate;
      list[i] = tmp;
      return normalizeComposerBlocks(list);
    }
  }
  return normalizeComposerBlocks(list);
}

/**
 * Moves any composer block (text or image) from `fromIndex` to `toIndex`.
 * Pass `{ normalize: false }` during live pointer dragging so block IDs remain stable until drop.
 */
export function reorderComposerBlocks(
  blocks: ReadonlyArray<InlineComposerBlock>,
  fromIndex: number,
  toIndex: number,
  options?: { normalize?: boolean }
): InlineComposerBlock[] {
  const list = blocks.map((b) => ({ ...b }));
  if (
    fromIndex < 0 ||
    fromIndex >= list.length ||
    toIndex < 0 ||
    toIndex >= list.length ||
    fromIndex === toIndex
  ) {
    return options?.normalize === false ? list : normalizeComposerBlocks(list);
  }
  const [moved] = list.splice(fromIndex, 1);
  list.splice(toIndex, 0, moved);
  return options?.normalize === false ? list : normalizeComposerBlocks(list);
}

/**
 * Pure synchronous helper for parent composers that append images to `nextKeys`
 * and insert their `[[img:N]]` markers at the user's current text cursor in the same batch.
 */
export function applyInlineImageInsertionToBody(params: {
  currentBody: string;
  prevKeys: ReadonlyArray<string>;
  nextKeys: ReadonlyArray<string>;
  insertedKeys: ReadonlyArray<string>;
  cursorSnapshot?: { textBlockIndex: number; cursorOffset: number } | null;
}): string {
  const prevBlocks = normalizeComposerBlocks(parseComposerBlocks(params.currentBody, params.prevKeys));
  let targetBlockId: string | null = null;
  if (params.cursorSnapshot && params.cursorSnapshot.textBlockIndex >= 0) {
    let seenText = 0;
    for (const block of prevBlocks) {
      if (block.kind === 'text') {
        if (seenText === params.cursorSnapshot.textBlockIndex) {
          targetBlockId = block.id;
          break;
        }
        seenText += 1;
      }
    }
  }
  const inserted = insertImagesAtBlockCursor({
    blocks: prevBlocks,
    targetBlockId,
    cursorOffset: params.cursorSnapshot?.cursorOffset ?? null,
    insertedImageKeys: params.insertedKeys,
  });
  return serializeComposerBlocks(inserted.blocks, params.nextKeys);
}
