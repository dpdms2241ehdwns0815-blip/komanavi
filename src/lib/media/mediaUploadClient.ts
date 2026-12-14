'use client';

/**
 * Hybrid R2 Media Upload Client (Phase A1)
 *
 * - Compresses client images via 2-Tier WebP Image Processor (OffscreenCanvas Worker + Canvas fallback)
 * - Calls Cloudflare Workers Media API (`POST /media/presign` -> direct R2 PUT -> `POST /media/confirm`)
 * - Enforces Capacitor offline retry (exponential backoff max 2 retries)
 * - Provides authenticated private chat media resolver (`GET /media/chat/{key}`)
 * - Safe non-destructive fallback when `NEXT_PUBLIC_MEDIA_API_BASE_URL` is unset or unreachable
 */

import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  clearChatThumbDiskCache,
  getCachedChatThumbBlob,
  isThumbObjectKey,
  putCachedChatThumbBlob,
} from '@/lib/media/chatThumbDiskCache';
import {
  processImageForUpload,
  uploadWithExponentialBackoff,
  type MediaPurpose,
  type MediaQualityMode,
  type ProcessedImageResult,
} from '@/lib/media/imageProcessor';

const MEDIA_API_BASE = (process.env.NEXT_PUBLIC_MEDIA_API_BASE_URL ?? '').replace(/\/+$/, '');
const R2_PUBLIC_MEDIA_BASE = (process.env.NEXT_PUBLIC_R2_PUBLIC_MEDIA_URL ?? '').replace(/\/+$/, '');

export const R2_CHAT_KEY_PREFIX = 'r2chat:';

export interface HybridUploadOutcome {
  ok: boolean;
  via: 'r2-worker' | 'fallback-needed';
  assetId?: string;
  deduplicated?: boolean;
  publicUrl?: string;
  thumbUrl?: string;
  objectKey?: string;
  thumbKey?: string;
  bucketKind?: 'public' | 'chat_private';
  processed?: ProcessedImageResult;
  error?: string;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('BLOB_READ_FAILED'));
    reader.readAsDataURL(blob);
  });
}

interface PresignResponse {
  ok: boolean;
  deduplicated?: boolean;
  assetId?: string;
  bucketKind?: 'public' | 'chat_private';
  objectKey?: string;
  thumbKey?: string;
  uploadUrl?: string;
  thumbUploadUrl?: string;
  publicUrl?: string;
  thumbUrl?: string;
  error?: string;
}

async function getSupabaseSessionInfo(): Promise<{ token: string; userId: string | null } | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token ?? null;
    if (!token) return null;
    const userId = data.session?.user?.id ?? null;
    return { token, userId };
  } catch {
    return null;
  }
}

async function getSupabaseAccessToken(): Promise<string | null> {
  const session = await getSupabaseSessionInfo();
  return session?.token ?? null;
}

export function isMediaWorkerConfigured(): boolean {
  return Boolean(MEDIA_API_BASE && /^https?:\/\//i.test(MEDIA_API_BASE));
}

/**
 * Transitions a presigned `media_assets` record from `pending` -> `attached`
 * when the parent post is actually published.
 */
export async function confirmUploadedMediaAsset(assetId: string): Promise<boolean> {
  const cleanId = assetId.trim();
  if (!cleanId) return false;
  if (isMediaWorkerConfigured()) {
    const token = await getSupabaseAccessToken();
    if (!token) return false;
    try {
      await uploadWithExponentialBackoff(async () => {
        const resp = await fetch(`${MEDIA_API_BASE}/media/confirm`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ assetId: cleanId }),
        });
        if (!resp.ok) throw new Error(`MEDIA_CONFIRM_${resp.status}`);
      });
      return true;
    } catch {
      return false;
    }
  }
  if (isSupabaseConfigured && supabase) {
    try {
      const { error } = await supabase
        .from('media_assets')
        .update({ status: 'attached' })
        .eq('id', cleanId);
      return !error;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Marks an uploaded `media_assets` record as `deleted` (on compose cancel,
 * thumbnail removal, or post deletion) so the weekly R2 cron reclaims orphans.
 */
export async function markUploadedMediaAssetDeleted(assetId: string): Promise<boolean> {
  const cleanId = assetId.trim();
  if (!cleanId) return false;
  if (isMediaWorkerConfigured()) {
    const token = await getSupabaseAccessToken();
    if (!token) return false;
    try {
      const resp = await fetch(`${MEDIA_API_BASE}/media/delete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ assetId: cleanId }),
      });
      return resp.ok;
    } catch {
      return false;
    }
  }
  if (isSupabaseConfigured && supabase) {
    try {
      const { error } = await supabase
        .from('media_assets')
        .update({ status: 'deleted' })
        .eq('id', cleanId);
      return !error;
    } catch {
      return false;
    }
  }
  return false;
}

export async function uploadImageHybrid(params: {
  file: Blob;
  purpose: MediaPurpose;
  mode?: MediaQualityMode;
  threadId?: string;
  /** Optional already-processed result to skip duplicate compression/hashing. */
  preprocessed?: ProcessedImageResult;
  /** When true, leaves `media_assets.status = 'pending'` until `confirmUploadedMediaAsset` is called on publish. */
  deferConfirm?: boolean;
}): Promise<HybridUploadOutcome> {
  const safeMode: MediaQualityMode = params.purpose === 'avatar' ? 'standard' : (params.mode ?? 'standard');
  const processed = params.preprocessed ?? (await processImageForUpload(params.file, params.purpose, safeMode));

  if (!isMediaWorkerConfigured()) {
    return { ok: false, via: 'fallback-needed', processed };
  }

  const token = await getSupabaseAccessToken();
  if (!token) {
    return { ok: false, via: 'fallback-needed', processed };
  }

  try {
    // Prefer Worker-proxied direct R2 upload (single round-trip, avoids R2 PUT CORS preflight failures)
    const tryDirectWorkerUpload = async (): Promise<HybridUploadOutcome | 'fallback-presign'> => {
      if (typeof FormData === 'undefined') return 'fallback-presign';
      const form = new FormData();
      form.append('main', processed.blob, `main.${processed.ext}`);
      if (processed.thumbBlob && processed.thumbBytes > 0) {
        form.append('thumb', processed.thumbBlob, `thumb.${processed.ext}`);
      }
      form.append('purpose', processed.purpose);
      form.append('mode', processed.mode);
      form.append('contentType', processed.contentType);
      form.append('sha256', processed.sha256);
      form.append('width', String(processed.width));
      form.append('height', String(processed.height));
      if (processed.thumbBytes > 0) {
        form.append('thumbWidth', String(processed.thumbWidth));
        form.append('thumbHeight', String(processed.thumbHeight));
        form.append('thumbContentType', processed.thumbContentType);
      }
      if (params.threadId) form.append('threadId', params.threadId);
      if (params.deferConfirm) form.append('deferConfirm', 'true');

      const resp = await fetch(`${MEDIA_API_BASE}/media/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      if (resp.status === 404 || resp.status === 503) return 'fallback-presign';
      const json = (await resp.json().catch(() => ({}))) as PresignResponse;
      if (!resp.ok || !json.ok || !json.objectKey || !json.assetId) {
        const err = new Error(json.error || `MEDIA_UPLOAD_HTTP_${resp.status}`) as Error & { nonRetryable?: boolean };
        if (resp.status >= 400 && resp.status < 500) err.nonRetryable = true;
        throw err;
      }
      const resolvedUrl =
        json.bucketKind === 'chat_private'
          ? `${R2_CHAT_KEY_PREFIX}${json.objectKey}`
          : json.publicUrl || (R2_PUBLIC_MEDIA_BASE ? `${R2_PUBLIC_MEDIA_BASE}/${json.objectKey}` : '');
      return {
        ok: true,
        via: 'r2-worker',
        assetId: json.assetId,
        deduplicated: Boolean(json.deduplicated),
        publicUrl: resolvedUrl,
        thumbUrl: json.thumbUrl,
        objectKey: json.objectKey,
        thumbKey: json.thumbKey,
        bucketKind: json.bucketKind,
        processed,
      };
    };

    const directResult = await tryDirectWorkerUpload().catch((err) => {
      if ((err as { nonRetryable?: boolean })?.nonRetryable) throw err;
      return 'fallback-presign' as const;
    });
    if (directResult !== 'fallback-presign') {
      return directResult;
    }

    const presign = await uploadWithExponentialBackoff<PresignResponse>(async () => {
      const resp = await fetch(`${MEDIA_API_BASE}/media/presign`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          purpose: processed.purpose,
          mode: processed.mode,
          contentType: processed.contentType,
          bytes: processed.bytes,
          sha256: processed.sha256,
          width: processed.width,
          height: processed.height,
          thumbBytes: processed.thumbBytes,
          thumbWidth: processed.thumbWidth,
          thumbHeight: processed.thumbHeight,
          thumbContentType: processed.thumbContentType,
          threadId: params.threadId,
        }),
      });
      const json = (await resp.json().catch(() => ({}))) as PresignResponse;
      if (resp.status === 400 || resp.status === 401 || resp.status === 403 || resp.status === 429) {
        const err = new Error(json.error || `MEDIA_PRESIGN_HTTP_${resp.status}`) as Error & { nonRetryable?: boolean };
        err.nonRetryable = true;
        throw err;
      }
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || `MEDIA_PRESIGN_HTTP_${resp.status}`);
      }
      return json;
    }, {
      maxRetries: 2,
      shouldRetry: (err) => !(err as { nonRetryable?: boolean })?.nonRetryable,
    });

    if (presign.deduplicated && presign.objectKey) {
      const finalUrl =
        presign.bucketKind === 'chat_private'
          ? `${R2_CHAT_KEY_PREFIX}${presign.objectKey}`
          : presign.publicUrl || (R2_PUBLIC_MEDIA_BASE ? `${R2_PUBLIC_MEDIA_BASE}/${presign.objectKey}` : '');
      return {
        ok: true,
        via: 'r2-worker',
        assetId: presign.assetId,
        deduplicated: true,
        publicUrl: finalUrl,
        thumbUrl: presign.thumbUrl,
        objectKey: presign.objectKey,
        thumbKey: presign.thumbKey,
        bucketKind: presign.bucketKind,
        processed,
      };
    }

    if (!presign.uploadUrl || !presign.objectKey || !presign.assetId) {
      return { ok: false, via: 'fallback-needed', processed, error: 'PRESIGN_INCOMPLETE' };
    }

    // Direct R2 PUT (main + thumbnail in parallel) with strict Content-Type & retry
    const putTasks: Array<Promise<void>> = [
      uploadWithExponentialBackoff(async () => {
        const putMain = await fetch(presign.uploadUrl!, {
          method: 'PUT',
          headers: { 'Content-Type': processed.contentType },
          body: processed.blob,
        });
        if (!putMain.ok) throw new Error(`R2_PUT_MAIN_${putMain.status}`);
      }),
    ];
    if (presign.thumbUploadUrl) {
      putTasks.push(
        uploadWithExponentialBackoff(async () => {
          const putThumb = await fetch(presign.thumbUploadUrl!, {
            method: 'PUT',
            headers: { 'Content-Type': processed.thumbContentType },
            body: processed.thumbBlob,
          });
          if (!putThumb.ok) throw new Error(`R2_PUT_THUMB_${putThumb.status}`);
        })
      );
    }
    await Promise.all(putTasks);

    // Confirm attachment (pending -> attached) unless caller explicitly defers confirm until post publish
    if (!params.deferConfirm) {
      await uploadWithExponentialBackoff(async () => {
        const confirmResp = await fetch(`${MEDIA_API_BASE}/media/confirm`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ assetId: presign.assetId }),
        });
        if (!confirmResp.ok) throw new Error(`MEDIA_CONFIRM_${confirmResp.status}`);
      });
    }

    const resolvedUrl =
      presign.bucketKind === 'chat_private'
        ? `${R2_CHAT_KEY_PREFIX}${presign.objectKey}`
        : presign.publicUrl || (R2_PUBLIC_MEDIA_BASE ? `${R2_PUBLIC_MEDIA_BASE}/${presign.objectKey}` : '');

    return {
      ok: true,
      via: 'r2-worker',
      assetId: presign.assetId,
      deduplicated: false,
      publicUrl: resolvedUrl,
      thumbUrl: presign.thumbUrl,
      objectKey: presign.objectKey,
      thumbKey: presign.thumbKey,
      bucketKind: presign.bucketKind,
      processed,
    };
  } catch (err) {
    return {
      ok: false,
      via: 'fallback-needed',
      processed,
      error: err instanceof Error ? err.message : 'MEDIA_UPLOAD_FAILED',
    };
  }
}

// Bounded LRU Blob URL cache + in-flight request deduplication for private chat media proxy fetches
const MAX_PRIVATE_CHAT_BLOB_CACHE = 48;
const privateChatBlobCache = new Map<string, string>();
const privateChatInFlight = new Map<string, Promise<string | null>>();
let privateChatCacheEpoch = 0;

function storeInPrivateChatMemoryCache(objectKey: string, objUrl: string): void {
  if (privateChatBlobCache.size >= MAX_PRIVATE_CHAT_BLOB_CACHE) {
    const oldest = privateChatBlobCache.entries().next().value;
    if (oldest) {
      privateChatBlobCache.delete(oldest[0]);
      if (oldest[1].startsWith('blob:')) {
        try {
          URL.revokeObjectURL(oldest[1]);
        } catch {
          // Ignore revoke failures
        }
      }
    }
  }
  privateChatBlobCache.set(objectKey, objUrl);
}

export function clearPrivateChatMediaUrlCache(): void {
  privateChatCacheEpoch += 1;
  for (const url of privateChatBlobCache.values()) {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url);
  }
  privateChatBlobCache.clear();
  privateChatInFlight.clear();
  void clearChatThumbDiskCache();
}

export function deriveChatThumbObjectKey(objectKey: string): string | null {
  if (!objectKey || objectKey.includes('-thumb.')) return null;
  const dot = objectKey.lastIndexOf('.');
  if (dot <= 0) return null;
  return `${objectKey.slice(0, dot)}-thumb${objectKey.slice(dot)}`;
}

async function fetchPrivateChatObjectKey(
  objectKey: string,
  options?: { persistThumb?: boolean }
): Promise<string | null> {
  const cached = privateChatBlobCache.get(objectKey);
  if (cached) {
    privateChatBlobCache.delete(objectKey);
    privateChatBlobCache.set(objectKey, cached);
    return cached;
  }

  const existing = privateChatInFlight.get(objectKey);
  if (existing) return existing;

  const epoch = privateChatCacheEpoch;
  const allowDiskThumb = Boolean(options?.persistThumb && isThumbObjectKey(objectKey));

  const task = (async (): Promise<string | null> => {
    const session = await getSupabaseSessionInfo();
    if (!session || epoch !== privateChatCacheEpoch) return null;

    if (allowDiskThumb && session.userId) {
      const diskBlob = await getCachedChatThumbBlob(session.userId, objectKey);
      if (epoch !== privateChatCacheEpoch) return null;
      if (diskBlob) {
        const diskUrl = URL.createObjectURL(diskBlob);
        storeInPrivateChatMemoryCache(objectKey, diskUrl);
        return diskUrl;
      }
    }

    try {
      const resp = await fetch(`${MEDIA_API_BASE}/media/chat/${encodeURIComponent(objectKey)}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${session.token}` },
        cache: 'no-store',
      });
      if (!resp.ok || epoch !== privateChatCacheEpoch) return null;
      const blob = await resp.blob();
      if (epoch !== privateChatCacheEpoch) return null;

      if (allowDiskThumb && session.userId) {
        void putCachedChatThumbBlob(session.userId, objectKey, blob);
      }

      const objUrl = URL.createObjectURL(blob);
      storeInPrivateChatMemoryCache(objectKey, objUrl);
      return objUrl;
    } catch {
      return null;
    }
  })();

  privateChatInFlight.set(objectKey, task);
  try {
    return await task;
  } finally {
    if (privateChatInFlight.get(objectKey) === task) {
      privateChatInFlight.delete(objectKey);
    }
  }
}

/**
 * Resolves a private R2 chat media key (`r2chat:chat/{thread}/{uid}/{uuid}.webp`)
 * by streaming through `GET /media/chat/{key}` with the user's Supabase JWT.
 * When `preferThumb` is true, checks the account-scoped IndexedDB 320px thumb cache first,
 * then fetches `-thumb` for fast feed rendering (full originals are never stored on disk).
 */
export async function resolvePrivateChatMediaUrl(
  keyOrRef: string,
  options?: { preferThumb?: boolean }
): Promise<string | null> {
  if (!keyOrRef) return null;
  const isR2Ref = keyOrRef.startsWith(R2_CHAT_KEY_PREFIX) || keyOrRef.startsWith('chat/');
  if (!isR2Ref || !isMediaWorkerConfigured()) return null;

  const objectKey = keyOrRef.startsWith(R2_CHAT_KEY_PREFIX)
    ? keyOrRef.slice(R2_CHAT_KEY_PREFIX.length)
    : keyOrRef;

  if (options?.preferThumb) {
    const thumbKey = deriveChatThumbObjectKey(objectKey);
    if (thumbKey) {
      const thumbUrl = await fetchPrivateChatObjectKey(thumbKey, { persistThumb: true });
      if (thumbUrl) return thumbUrl;
    }
  }

  return fetchPrivateChatObjectKey(objectKey, { persistThumb: false });
}
