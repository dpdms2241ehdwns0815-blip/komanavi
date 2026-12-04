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
  publicUrl?: string;
  thumbUrl?: string;
  objectKey?: string;
  thumbKey?: string;
  bucketKind?: 'public' | 'chat_private';
  processed?: ProcessedImageResult;
  error?: string;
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

async function getSupabaseAccessToken(): Promise<string | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

export function isMediaWorkerConfigured(): boolean {
  return Boolean(MEDIA_API_BASE && /^https?:\/\//i.test(MEDIA_API_BASE));
}

export async function uploadImageHybrid(params: {
  file: Blob;
  purpose: MediaPurpose;
  mode?: MediaQualityMode;
  threadId?: string;
}): Promise<HybridUploadOutcome> {
  const safeMode: MediaQualityMode = params.purpose === 'avatar' ? 'standard' : (params.mode ?? 'standard');
  const processed = await processImageForUpload(params.file, params.purpose, safeMode);

  if (!isMediaWorkerConfigured()) {
    return { ok: false, via: 'fallback-needed', processed };
  }

  const token = await getSupabaseAccessToken();
  if (!token) {
    return { ok: false, via: 'fallback-needed', processed };
  }

  try {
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

    // Direct R2 PUT (main + thumbnail) with strict Content-Type & retry
    await uploadWithExponentialBackoff(async () => {
      const putMain = await fetch(presign.uploadUrl!, {
        method: 'PUT',
        headers: { 'Content-Type': processed.contentType },
        body: processed.blob,
      });
      if (!putMain.ok) throw new Error(`R2_PUT_MAIN_${putMain.status}`);
    });

    if (presign.thumbUploadUrl) {
      await uploadWithExponentialBackoff(async () => {
        const putThumb = await fetch(presign.thumbUploadUrl!, {
          method: 'PUT',
          headers: { 'Content-Type': processed.thumbContentType },
          body: processed.thumbBlob,
        });
        if (!putThumb.ok) throw new Error(`R2_PUT_THUMB_${putThumb.status}`);
      });
    }

    // Confirm attachment (pending -> attached)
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

    const resolvedUrl =
      presign.bucketKind === 'chat_private'
        ? `${R2_CHAT_KEY_PREFIX}${presign.objectKey}`
        : presign.publicUrl || (R2_PUBLIC_MEDIA_BASE ? `${R2_PUBLIC_MEDIA_BASE}/${presign.objectKey}` : '');

    return {
      ok: true,
      via: 'r2-worker',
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

// In-memory Blob URL cache for authenticated private chat media proxy fetches
const privateChatBlobCache = new Map<string, string>();

/**
 * Resolves a private R2 chat media key (`r2chat:chat/{thread}/{uid}/{uuid}.webp`)
 * by streaming through `GET /media/chat/{key}` with the user's Supabase JWT.
 */
export async function resolvePrivateChatMediaUrl(keyOrRef: string): Promise<string | null> {
  if (!keyOrRef) return null;
  const isR2Ref = keyOrRef.startsWith(R2_CHAT_KEY_PREFIX) || keyOrRef.startsWith('chat/');
  if (!isR2Ref || !isMediaWorkerConfigured()) return null;

  const objectKey = keyOrRef.startsWith(R2_CHAT_KEY_PREFIX)
    ? keyOrRef.slice(R2_CHAT_KEY_PREFIX.length)
    : keyOrRef;

  const cached = privateChatBlobCache.get(objectKey);
  if (cached) return cached;

  const token = await getSupabaseAccessToken();
  if (!token) return null;

  try {
    const resp = await fetch(`${MEDIA_API_BASE}/media/chat/${encodeURIComponent(objectKey)}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!resp.ok) return null;
    const blob = await resp.blob();
    const objUrl = URL.createObjectURL(blob);
    privateChatBlobCache.set(objectKey, objUrl);
    return objUrl;
  } catch {
    return null;
  }
}
