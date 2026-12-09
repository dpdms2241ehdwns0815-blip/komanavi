/**
 * Board Media Attachment & External Media Link Embed Utilities
 *
 * - Enforces max 4 images per board post
 * - Blocks video/* and non-image files (PDF, documents, archives) with clear guidance
 * - Strictly sanitizes external URLs (https:// only; blocks javascript:, data:, http:, XSS)
 * - Parses YouTube (watch / Shorts / youtu.be), X/Twitter, Instagram, and generic https links
 *   for zero-cost client-side Facade rendering (zero server video downloading/proxying)
 */

import type { BoardPostImage } from '@/types/komanavi';

export const BOARD_MAX_IMAGES = 4;
export const BOARD_MAX_EMBED_URL_LEN = 2048;

const VIDEO_EXT_RE = /\.(mp4|mov|m4v|webm|mkv|avi|wmv|flv|3gp|ogv)$/i;
const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|heic|heif|avif|bmp)$/i;
const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export interface BoardFileLike {
  name?: string;
  type?: string;
  size?: number;
}

export interface BoardImageValidationResult<T extends BoardFileLike = File> {
  accepted: T[];
  rejectedVideoCount: number;
  rejectedNonImageCount: number;
  truncatedByLimit: boolean;
  errorMessage: string | null;
}

export function isVideoLikeFile(file: BoardFileLike): boolean {
  const mime = (file.type ?? '').trim().toLowerCase();
  const name = (file.name ?? '').trim();
  return mime.startsWith('video/') || VIDEO_EXT_RE.test(name);
}

export function isSupportedImageLikeFile(file: BoardFileLike): boolean {
  if (isVideoLikeFile(file)) return false;
  const mime = (file.type ?? '').trim().toLowerCase();
  const name = (file.name ?? '').trim();
  if (mime.startsWith('image/')) {
    // Disallow SVG uploads on public board posts for XSS hygiene
    if (mime === 'image/svg+xml') return false;
    return true;
  }
  if (!mime && IMAGE_EXT_RE.test(name)) {
    return true;
  }
  return false;
}

export function validateBoardImageFiles<T extends BoardFileLike>(
  files: ReadonlyArray<T>,
  currentCount: number,
  maxImages = BOARD_MAX_IMAGES
): BoardImageValidationResult<T> {
  const remaining = Math.max(0, maxImages - Math.max(0, currentCount));
  const accepted: T[] = [];
  let rejectedVideoCount = 0;
  let rejectedNonImageCount = 0;
  let truncatedByLimit = false;

  for (const file of files) {
    if (isVideoLikeFile(file)) {
      rejectedVideoCount += 1;
      continue;
    }
    if (!isSupportedImageLikeFile(file)) {
      rejectedNonImageCount += 1;
      continue;
    }
    if (accepted.length >= remaining) {
      truncatedByLimit = true;
      continue;
    }
    accepted.push(file);
  }

  let errorMessage: string | null = null;
  if (rejectedVideoCount > 0) {
    errorMessage =
      '動画ファイルの直接アップロードには対応していません。YouTubeやX等の外部リンクを添付してください。';
  } else if (rejectedNonImageCount > 0) {
    errorMessage = '画像ファイル（JPG・PNG・WebP等）のみ添付できます。PDFやその他ファイルは添付できません。';
  } else if (truncatedByLimit || (files.length > 0 && remaining === 0)) {
    errorMessage = `画像は1投稿につき最大${maxImages}枚まで添付できます。`;
  }

  return {
    accepted,
    rejectedVideoCount,
    rejectedNonImageCount,
    truncatedByLimit: truncatedByLimit || (files.length > 0 && remaining === 0),
    errorMessage,
  };
}

export type ExternalEmbedProvider = 'youtube' | 'x' | 'instagram' | 'link';

export interface ExternalMediaEmbed {
  provider: ExternalEmbedProvider;
  url: string;
  host: string;
  displayPath: string;
  label: string;
  videoId?: string;
  thumbnailUrl?: string;
  embedIframeUrl?: string;
  isShorts?: boolean;
}

/**
 * Strictly validates an external URL for safe board embedding.
 * - Accepts ONLY `https://` URLs with a valid public-looking hostname
 * - Rejects `javascript:`, `data:`, `vbscript:`, `file:`, `http:`, credentials, and control chars
 */
export function sanitizeExternalMediaUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > BOARD_MAX_EMBED_URL_LEN) return null;
  if (/[\u0000-\u001F\u007F\s]/.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (!host || !host.includes('.') || host === 'localhost' || host.endsWith('.local')) {
    return null;
  }

  return parsed.toString();
}

function extractYouTubeInfo(parsed: URL): { videoId: string; isShorts: boolean } | null {
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  let videoId = '';
  let isShorts = false;

  if (host === 'youtu.be') {
    videoId = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments[0] === 'watch') {
      videoId = parsed.searchParams.get('v') ?? '';
    } else if (segments[0] === 'shorts' && segments[1]) {
      videoId = segments[1];
      isShorts = true;
    } else if ((segments[0] === 'embed' || segments[0] === 'live') && segments[1]) {
      videoId = segments[1];
    }
  } else {
    return null;
  }

  if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) return null;
  return { videoId, isShorts };
}

export function parseExternalMediaEmbed(raw: string | null | undefined): ExternalMediaEmbed | null {
  const safeUrl = sanitizeExternalMediaUrl(raw);
  if (!safeUrl) return null;

  let parsed: URL;
  try {
    parsed = new URL(safeUrl);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const pathPart = `${parsed.pathname}${parsed.search}`.replace(/\/$/, '');
  const displayPath =
    pathPart && pathPart !== '/'
      ? pathPart.length > 44
        ? `${pathPart.slice(0, 44)}…`
        : pathPart
      : '';

  const yt = extractYouTubeInfo(parsed);
  if (yt) {
    return {
      provider: 'youtube',
      url: safeUrl,
      host: 'youtube.com',
      displayPath: yt.isShorts ? `/shorts/${yt.videoId}` : `/watch?v=${yt.videoId}`,
      label: yt.isShorts ? 'YouTube Shorts' : 'YouTube',
      videoId: yt.videoId,
      thumbnailUrl: `https://i.ytimg.com/vi/${yt.videoId}/hqdefault.jpg`,
      embedIframeUrl: `https://www.youtube-nocookie.com/embed/${yt.videoId}?autoplay=1&rel=0`,
      isShorts: yt.isShorts,
    };
  }

  if (host === 'x.com' || host === 'twitter.com' || host === 'mobile.twitter.com') {
    return {
      provider: 'x',
      url: safeUrl,
      host: 'x.com',
      displayPath,
      label: 'X (Twitter)',
    };
  }

  if (host === 'instagram.com' || host.endsWith('.instagram.com')) {
    return {
      provider: 'instagram',
      url: safeUrl,
      host: 'instagram.com',
      displayPath,
      label: 'Instagram',
    };
  }

  return {
    provider: 'link',
    url: safeUrl,
    host,
    displayPath,
    label: host,
  };
}

/**
 * Extracts the first valid https:// URL from post body text (auto-detect fallback).
 */
export function extractFirstExternalMediaUrl(text: string | null | undefined): string | null {
  if (typeof text !== 'string' || !text.includes('https://')) return null;
  const matches = text.match(/https:\/\/[^\s<>"'「」『』（）()【】、。]+/g);
  if (!matches) return null;
  for (const candidate of matches) {
    const cleaned = candidate.replace(/[.,!?;:]+$/, '');
    const safe = sanitizeExternalMediaUrl(cleaned);
    if (safe) return safe;
  }
  return null;
}

function isSafeBoardImageSrc(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2_000_000) return false;
  if (trimmed.startsWith('https://')) return true;
  if (trimmed.startsWith('data:image/webp;base64,') || trimmed.startsWith('data:image/jpeg;base64,') || trimmed.startsWith('data:image/png;base64,')) {
    return true;
  }
  return false;
}

export function normalizeBoardPostImages(raw: unknown): BoardPostImage[] {
  if (!Array.isArray(raw)) return [];
  const out: BoardPostImage[] = [];
  for (const item of raw) {
    if (out.length >= BOARD_MAX_IMAGES) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const url = isSafeBoardImageSrc(rec.url) ? rec.url.trim() : '';
    const thumbUrl = isSafeBoardImageSrc(rec.thumbUrl) ? rec.thumbUrl.trim() : url;
    if (!url || !thumbUrl) continue;
    const width =
      typeof rec.width === 'number' && Number.isFinite(rec.width) && rec.width > 0
        ? Math.round(rec.width)
        : 1200;
    const height =
      typeof rec.height === 'number' && Number.isFinite(rec.height) && rec.height > 0
        ? Math.round(rec.height)
        : 900;
    out.push({
      ...(typeof rec.assetId === 'string' && rec.assetId.trim() ? { assetId: rec.assetId.trim() } : {}),
      url,
      thumbUrl,
      width,
      height,
      ...(rec.mode === 'hd' || rec.mode === 'standard' ? { mode: rec.mode } : {}),
      ...(typeof rec.objectKey === 'string' && rec.objectKey.trim() ? { objectKey: rec.objectKey.trim() } : {}),
      ...(typeof rec.thumbKey === 'string' && rec.thumbKey.trim() ? { thumbKey: rec.thumbKey.trim() } : {}),
    });
  }
  return out;
}
