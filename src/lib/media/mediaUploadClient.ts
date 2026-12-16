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

import { getOrCreateGuestDeviceId } from '@/lib/guestSession';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  clearChatThumbDiskCache,
  getCachedChatThumbBlob,
  getRecentCachedChatThumbs,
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
  nsfwBlocked?: boolean;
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

export const NSFW_BLOCKED_MESSAGE_JA =
  '不適切な画像（性的・露骨な表現）が検出されたためアップロードできません。';

let lastMediaBlockMessage: string | null = null;

export function setLastMediaBlockMessage(msg: string | null): void {
  lastMediaBlockMessage = msg;
}

export function consumeLastMediaBlockMessage(): string | null {
  const msg = lastMediaBlockMessage;
  lastMediaBlockMessage = null;
  return msg;
}

/** Returns true only for 3+ group open chat threads (`group_<id>`), excluding 1:1 personal DMs. */
export function isGroupOpenChatThread(threadId?: string | null): boolean {
  return typeof threadId === 'string' && threadId.trim().startsWith('group_');
}

export function shouldRunPublicImageModeration(
  purpose: MediaPurpose,
  threadId?: string | null
): boolean {
  if (purpose !== 'chat') return true;
  return isGroupOpenChatThread(threadId);
}

/**
 * Runs 1st-pass Gemini NSFW image moderation via `moderate-image` Edge Function
 * on public surfaces (`board`, `avatar`, `course_note`, and `group_` open chats).
 * Strictly skips 1:1 personal DM images.
 */
export async function moderatePublicImageUpload(params: {
  purpose: MediaPurpose;
  threadId?: string;
  blob: Blob;
  contentType?: string;
  assetId?: string;
  bucketKind?: 'public' | 'chat_private';
  objectKey?: string;
  thumbKey?: string;
  storageBucket?: string;
  storagePath?: string;
}): Promise<{ ok: boolean; isNsfw: boolean; skipped?: string; error?: string }> {
  if (!shouldRunPublicImageModeration(params.purpose, params.threadId)) {
    return { ok: true, isNsfw: false, skipped: 'private_dm' };
  }
  if (!isSupabaseConfigured || !supabase || typeof supabase.functions?.invoke !== 'function') {
    return { ok: true, isNsfw: false, skipped: 'supabase_unconfigured' };
  }
  let imageBase64 = '';
  try {
    const dataUrl = await blobToDataUrl(params.blob);
    imageBase64 = dataUrl.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '');
  } catch {
    return { ok: true, isNsfw: false, skipped: 'encode_failed' };
  }
  if (!imageBase64) {
    return { ok: true, isNsfw: false, skipped: 'empty' };
  }

  try {
    const { data, error } = await supabase.functions.invoke('moderate-image', {
      body: {
        purpose: params.purpose,
        threadId: params.threadId,
        assetId: params.assetId,
        bucketKind: params.bucketKind,
        objectKey: params.objectKey,
        thumbKey: params.thumbKey,
        storageBucket: params.storageBucket,
        storagePath: params.storagePath,
        mimeType: params.contentType || params.blob.type || 'image/webp',
        imageBase64,
      },
    });
    const rec = (data ?? {}) as { is_nsfw?: boolean; code?: string; error?: string };
    const errCtx = error as { context?: { status?: number }; message?: string } | null;
    const isNsfw =
      rec.is_nsfw === true ||
      rec.code === 'NSFW_IMAGE_BLOCKED' ||
      errCtx?.context?.status === 422;
    if (isNsfw) {
      const msg = rec.error || NSFW_BLOCKED_MESSAGE_JA;
      setLastMediaBlockMessage(msg);
      return { ok: false, isNsfw: true, error: msg };
    }
    return { ok: true, isNsfw: false };
  } catch {
    return { ok: true, isNsfw: false };
  }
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
  moderationChecked?: boolean;
  is_nsfw?: boolean;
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

function postFormWithUploadProgress(
  url: string,
  form: FormData,
  token: string,
  onFraction: (fraction: number) => void
): Promise<{ status: number; ok: boolean; json: PresignResponse }> {
  if (typeof XMLHttpRequest === 'undefined') {
    return fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    }).then(async (resp) => ({
      status: resp.status,
      ok: resp.ok,
      json: (await resp.json().catch(() => ({}))) as PresignResponse,
    }));
  }
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onFraction(Math.max(0, Math.min(1, ev.loaded / ev.total)));
      }
    };
    xhr.onload = () => {
      let json: PresignResponse = { ok: false };
      try {
        json = JSON.parse(xhr.responseText || '{}') as PresignResponse;
      } catch {
        json = { ok: false };
      }
      resolve({
        status: xhr.status,
        ok: xhr.status >= 200 && xhr.status < 300,
        json,
      });
    };
    xhr.onerror = () => reject(new Error('MEDIA_UPLOAD_NETWORK_ERROR'));
    xhr.onabort = () => reject(new Error('MEDIA_UPLOAD_ABORTED'));
    xhr.send(form);
  });
}

function putBlobWithUploadProgress(
  url: string,
  blob: Blob,
  contentType: string,
  onFraction: (fraction: number) => void
): Promise<{ status: number; ok: boolean }> {
  if (typeof XMLHttpRequest === 'undefined') {
    return fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: blob,
    }).then((resp) => ({ status: resp.status, ok: resp.ok }));
  }
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onFraction(Math.max(0, Math.min(1, ev.loaded / ev.total)));
      }
    };
    xhr.onload = () => {
      resolve({ status: xhr.status, ok: xhr.status >= 200 && xhr.status < 300 });
    };
    xhr.onerror = () => reject(new Error('R2_PUT_NETWORK_ERROR'));
    xhr.onabort = () => reject(new Error('R2_PUT_ABORTED'));
    xhr.send(blob);
  });
}

const GUEST_BOARD_MAIN_CAP_BYTES = 163_840;
const GUEST_BOARD_THUMB_CAP_BYTES = 32_768;

/**
 * Strictly capped guest board image upload (Standard only, <= 160 KB main, <= 32 KB thumb).
 * Routes exclusively to `POST /media/guest-upload` with `X-Guest-Device-Id`.
 */
export async function uploadGuestBoardImage(params: {
  file: Blob;
  onProgress?: (pct: number) => void;
}): Promise<HybridUploadOutcome> {
  params.onProgress?.(10);
  let processed = await processImageForUpload(params.file, 'board', 'standard');
  if (processed.bytes > GUEST_BOARD_MAIN_CAP_BYTES || processed.thumbBytes > GUEST_BOARD_THUMB_CAP_BYTES) {
    // Re-converge with stricter 120KB / 25KB cap profile to guarantee guest cap compliance
    processed = await processImageForUpload(params.file, 'avatar', 'standard');
  }
  params.onProgress?.(35);

  if (!isMediaWorkerConfigured()) {
    return { ok: false, via: 'fallback-needed', processed, error: 'MEDIA_WORKER_UNCONFIGURED' };
  }

  const deviceId = getOrCreateGuestDeviceId();
  try {
    const form = new FormData();
    form.append('main', processed.blob, `main.${processed.ext}`);
    if (processed.thumbBlob && processed.thumbBytes > 0 && processed.thumbBytes <= GUEST_BOARD_THUMB_CAP_BYTES) {
      form.append('thumb', processed.thumbBlob, `thumb.${processed.ext}`);
      form.append('thumbWidth', String(processed.thumbWidth));
      form.append('thumbHeight', String(processed.thumbHeight));
      form.append('thumbContentType', processed.thumbContentType);
    }
    form.append('purpose', 'board');
    form.append('mode', 'standard');
    form.append('contentType', processed.contentType);
    form.append('sha256', processed.sha256);
    form.append('width', String(processed.width));
    form.append('height', String(processed.height));

    const resp = await fetch(`${MEDIA_API_BASE}/media/guest-upload`, {
      method: 'POST',
      headers: {
        'X-Guest-Device-Id': deviceId,
      },
      body: form,
    });
    params.onProgress?.(90);
    const json = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      is_nsfw?: boolean;
      error?: string;
      assetId?: string;
      bucketKind?: 'public';
      objectKey?: string;
      thumbKey?: string;
      publicUrl?: string;
      thumbUrl?: string;
    };
    if (resp.status === 422 || json.is_nsfw) {
      const msg = json.error || NSFW_BLOCKED_MESSAGE_JA;
      setLastMediaBlockMessage(msg);
      return { ok: false, via: 'fallback-needed', nsfwBlocked: true, error: msg };
    }
    if (!resp.ok || !json.ok || !json.objectKey || !json.assetId) {
      const errMsg =
        resp.status === 429
          ? '画像アップロードの上限に達しました'
          : json.error || `GUEST_MEDIA_UPLOAD_HTTP_${resp.status}`;
      return { ok: false, via: 'fallback-needed', processed, error: errMsg };
    }
    params.onProgress?.(100);
    const resolvedUrl =
      json.publicUrl || (R2_PUBLIC_MEDIA_BASE ? `${R2_PUBLIC_MEDIA_BASE}/${json.objectKey}` : '');
    return {
      ok: true,
      via: 'r2-worker',
      assetId: json.assetId,
      deduplicated: false,
      publicUrl: resolvedUrl,
      thumbUrl:
        json.thumbUrl || (json.thumbKey && R2_PUBLIC_MEDIA_BASE ? `${R2_PUBLIC_MEDIA_BASE}/${json.thumbKey}` : undefined),
      objectKey: json.objectKey,
      thumbKey: json.thumbKey,
      bucketKind: 'public',
      processed,
    };
  } catch (err) {
    return {
      ok: false,
      via: 'fallback-needed',
      processed,
      error: err instanceof Error ? err.message : 'GUEST_MEDIA_UPLOAD_FAILED',
    };
  }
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
  /** Optional progress callback reporting integer percentage `0..100`. */
  onProgress?: (pct: number) => void;
}): Promise<HybridUploadOutcome> {
  let maxReportedPct = 0;
  const emitProgress = (pct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    if (clamped > maxReportedPct) {
      maxReportedPct = clamped;
      params.onProgress?.(clamped);
    }
  };

  const safeMode: MediaQualityMode = params.purpose === 'avatar' ? 'standard' : (params.mode ?? 'standard');
  emitProgress(params.preprocessed ? 15 : 8);
  const processed = params.preprocessed ?? (await processImageForUpload(params.file, params.purpose, safeMode));
  emitProgress(20);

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

      const resp = await postFormWithUploadProgress(
        `${MEDIA_API_BASE}/media/upload`,
        form,
        token,
        (fraction) => emitProgress(20 + fraction * 74)
      );
      emitProgress(96);
      if (resp.status === 404 || resp.status === 503) return 'fallback-presign';
      const json = resp.json;
      if (resp.status === 422 || json.is_nsfw) {
        const msg = json.error || NSFW_BLOCKED_MESSAGE_JA;
        setLastMediaBlockMessage(msg);
        const err = new Error(msg) as Error & { nonRetryable?: boolean; nsfwBlocked?: boolean };
        err.nonRetryable = true;
        err.nsfwBlocked = true;
        throw err;
      }
      if (!resp.ok || !json.ok || !json.objectKey || !json.assetId) {
        const err = new Error(json.error || `MEDIA_UPLOAD_HTTP_${resp.status}`) as Error & { nonRetryable?: boolean };
        if (resp.status >= 400 && resp.status < 500) err.nonRetryable = true;
        throw err;
      }
      if (!json.moderationChecked) {
        const mod = await moderatePublicImageUpload({
          purpose: processed.purpose,
          threadId: params.threadId,
          blob: processed.blob,
          contentType: processed.contentType,
          assetId: json.assetId,
          bucketKind: json.bucketKind,
          objectKey: json.objectKey,
          thumbKey: json.thumbKey,
        });
        if (mod.isNsfw) {
          void markUploadedMediaAssetDeleted(json.assetId);
          const err = new Error(mod.error || NSFW_BLOCKED_MESSAGE_JA) as Error & {
            nonRetryable?: boolean;
            nsfwBlocked?: boolean;
          };
          err.nonRetryable = true;
          err.nsfwBlocked = true;
          throw err;
        }
      }
      emitProgress(100);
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
    emitProgress(25);
    const putTasks: Array<Promise<void>> = [
      uploadWithExponentialBackoff(async () => {
        const putMain = await putBlobWithUploadProgress(
          presign.uploadUrl!,
          processed.blob,
          processed.contentType,
          (fraction) => emitProgress(25 + fraction * 67)
        );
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
    emitProgress(95);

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
        if (confirmResp.status === 422) {
          const cJson = (await confirmResp.json().catch(() => ({}))) as { error?: string };
          const msg = cJson.error || NSFW_BLOCKED_MESSAGE_JA;
          setLastMediaBlockMessage(msg);
          const err = new Error(msg) as Error & { nonRetryable?: boolean; nsfwBlocked?: boolean };
          err.nonRetryable = true;
          err.nsfwBlocked = true;
          throw err;
        }
        if (!confirmResp.ok) throw new Error(`MEDIA_CONFIRM_${confirmResp.status}`);
      }, {
        maxRetries: 2,
        shouldRetry: (err) => !(err as { nonRetryable?: boolean })?.nonRetryable,
      });
    } else {
      const mod = await moderatePublicImageUpload({
        purpose: processed.purpose,
        threadId: params.threadId,
        blob: processed.blob,
        contentType: processed.contentType,
        assetId: presign.assetId,
        bucketKind: presign.bucketKind,
        objectKey: presign.objectKey,
        thumbKey: presign.thumbKey,
      });
      if (mod.isNsfw) {
        void markUploadedMediaAssetDeleted(presign.assetId);
        return {
          ok: false,
          via: 'fallback-needed',
          nsfwBlocked: true,
          error: mod.error || NSFW_BLOCKED_MESSAGE_JA,
        };
      }
    }
    emitProgress(100);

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
    const nsfwBlocked = Boolean((err as { nsfwBlocked?: boolean })?.nsfwBlocked);
    return {
      ok: false,
      via: 'fallback-needed',
      ...(nsfwBlocked ? { nsfwBlocked: true } : { processed }),
      error: err instanceof Error ? err.message : 'MEDIA_UPLOAD_FAILED',
    };
  }
}

// Bounded LRU Blob URL cache + in-flight request deduplication for private chat media proxy fetches
const MAX_PRIVATE_CHAT_BLOB_CACHE = 250;
const privateChatBlobCache = new Map<string, string>();
const privateChatInFlight = new Map<string, Promise<string | null>>();
const privateChatProgressListeners = new Map<string, Set<(pct: number) => void>>();
const missingPrivateThumbKeys = new Set<string>();
const expiredPrivateChatKeys = new Set<string>();
let lastKnownChatUserId: string | null = null;
let privateChatCacheEpoch = 0;

function notifyPrivateChatProgress(objectKey: string, pct: number): void {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const listeners = privateChatProgressListeners.get(objectKey);
  if (!listeners) return;
  listeners.forEach((cb) => {
    try {
      cb(clamped);
    } catch {
      // Ignore listener errors
    }
  });
}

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

export function isPrivateChatMediaExpired(rawRef?: string | null): boolean {
  if (!rawRef) return false;
  const key = normalizePrivateChatObjectKey(rawRef);
  return Boolean(key && expiredPrivateChatKeys.has(key));
}

export function clearPrivateChatMediaUrlCache(): void {
  privateChatCacheEpoch += 1;
  lastKnownChatUserId = null;
  missingPrivateThumbKeys.clear();
  expiredPrivateChatKeys.clear();
  for (const url of privateChatBlobCache.values()) {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url);
  }
  privateChatBlobCache.clear();
  privateChatInFlight.clear();
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem('komanavi_sb_signed_v1');
    } catch {
      // Ignore storage access errors
    }
  }
  void clearChatThumbDiskCache();
}

export function deriveChatThumbObjectKey(objectKey: string): string | null {
  if (!objectKey || objectKey.includes('_thumb.') || objectKey.includes('-thumb.')) return null;
  const dot = objectKey.lastIndexOf('.');
  if (dot <= 0) return null;
  return `${objectKey.slice(0, dot)}_thumb${objectKey.slice(dot)}`;
}

function normalizePrivateChatObjectKey(keyOrRef: string): string | null {
  if (!keyOrRef) return null;
  if (keyOrRef.startsWith(R2_CHAT_KEY_PREFIX)) {
    return keyOrRef.slice(R2_CHAT_KEY_PREFIX.length);
  }
  if (keyOrRef.startsWith('chat/')) return keyOrRef;
  return null;
}

export const SUPABASE_CHAT_KEY_PREFIX = 'sbchat:';
const SUPABASE_CHAT_DISK_PREFIX = 'sbchat/';

export function buildSupabaseChatThumbObjectKey(storagePath: string): string {
  return `${SUPABASE_CHAT_DISK_PREFIX}${storagePath}_thumb.webp`;
}

export function extractSupabaseChatPathFromThumbKey(objectKey: string): string | null {
  if (!objectKey.startsWith(SUPABASE_CHAT_DISK_PREFIX) || !objectKey.endsWith('_thumb.webp')) {
    return null;
  }
  return objectKey.slice(SUPABASE_CHAT_DISK_PREFIX.length, -'_thumb.webp'.length);
}

/**
 * Synchronous 0ms memory-cache lookup for private chat media so React renders
 * cached thumbnails on frame 1 without waiting for an async effect.
 */
export function getCachedPrivateChatMediaUrlSync(
  keyOrRef: string,
  options?: { preferThumb?: boolean }
): string | null {
  if (!keyOrRef) return null;
  if (keyOrRef.startsWith(SUPABASE_CHAT_KEY_PREFIX)) {
    return privateChatBlobCache.get(keyOrRef) ?? null;
  }
  const objectKey = normalizePrivateChatObjectKey(keyOrRef);
  if (!objectKey) {
    return privateChatBlobCache.get(`${SUPABASE_CHAT_KEY_PREFIX}${keyOrRef}`) ?? null;
  }
  if (options?.preferThumb) {
    const thumbKey = deriveChatThumbObjectKey(objectKey);
    if (thumbKey) {
      const thumbHit = privateChatBlobCache.get(thumbKey);
      if (thumbHit) return thumbHit;
    }
  }
  return privateChatBlobCache.get(objectKey) ?? null;
}

export async function getCachedSupabaseChatMediaUrlDisk(
  storagePath: string,
  explicitUserId?: string | null
): Promise<string | null> {
  if (!storagePath || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }
  const memKey = `${SUPABASE_CHAT_KEY_PREFIX}${storagePath}`;
  const memHit = privateChatBlobCache.get(memKey);
  if (memHit) return memHit;

  const epoch = privateChatCacheEpoch;
  const userId = explicitUserId || lastKnownChatUserId || (await getSupabaseSessionInfo())?.userId || null;
  if (!userId || epoch !== privateChatCacheEpoch) return null;
  lastKnownChatUserId = userId;

  const diskBlob = await getCachedChatThumbBlob(userId, buildSupabaseChatThumbObjectKey(storagePath));
  if (!diskBlob || epoch !== privateChatCacheEpoch) return null;

  const existing = privateChatBlobCache.get(memKey);
  if (existing) return existing;
  const objUrl = URL.createObjectURL(diskBlob);
  storeInPrivateChatMemoryCache(memKey, objUrl);
  return objUrl;
}

export async function seedSupabaseChatMediaCache(params: {
  storagePath: string;
  userId?: string | null;
  blob?: Blob | null;
  thumbBlob?: Blob | null;
}): Promise<string | null> {
  const { storagePath, userId } = params;
  if (!storagePath || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }
  if (userId) lastKnownChatUserId = userId;
  const memKey = `${SUPABASE_CHAT_KEY_PREFIX}${storagePath}`;

  let thumbToPersist: Blob | null = params.thumbBlob instanceof Blob && params.thumbBlob.size > 0 ? params.thumbBlob : null;
  const sourceBlob = params.blob instanceof Blob && params.blob.size > 0 ? params.blob : null;

  if (sourceBlob && !privateChatBlobCache.has(memKey)) {
    storeInPrivateChatMemoryCache(memKey, URL.createObjectURL(sourceBlob));
  } else if (thumbToPersist && !privateChatBlobCache.has(memKey)) {
    storeInPrivateChatMemoryCache(memKey, URL.createObjectURL(thumbToPersist));
  }

  if (!thumbToPersist && sourceBlob) {
    if (sourceBlob.size <= 160 * 1024) {
      thumbToPersist = sourceBlob;
    } else if (sourceBlob.type.startsWith('image/')) {
      const processed = await processImageForUpload(sourceBlob, 'chat', 'standard').catch(() => null);
      if (processed?.thumbBlob && processed.thumbBlob.size > 0) {
        thumbToPersist = processed.thumbBlob;
      }
    }
  }

  if (userId && thumbToPersist) {
    void putCachedChatThumbBlob(userId, buildSupabaseChatThumbObjectKey(storagePath), thumbToPersist);
  }
  return privateChatBlobCache.get(memKey) ?? null;
}

/**
 * Seeds memory (and account-scoped IndexedDB for 320px thumbs) right after a
 * local upload succeeds so reopening the chat never re-downloads the user's own photo.
 */
export function seedPrivateChatMediaCache(params: {
  objectKey: string;
  thumbKey?: string;
  blob?: Blob;
  thumbBlob?: Blob;
  userId?: string | null;
}): void {
  const cleanKey = normalizePrivateChatObjectKey(params.objectKey) ?? params.objectKey;
  if (!cleanKey || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  if (params.userId) lastKnownChatUserId = params.userId;

  const resolvedThumbKey = params.thumbKey || deriveChatThumbObjectKey(cleanKey);
  if (params.thumbBlob instanceof Blob && resolvedThumbKey && isThumbObjectKey(resolvedThumbKey)) {
    missingPrivateThumbKeys.delete(resolvedThumbKey);
    if (!privateChatBlobCache.has(resolvedThumbKey)) {
      storeInPrivateChatMemoryCache(resolvedThumbKey, URL.createObjectURL(params.thumbBlob));
    }
    if (params.userId) {
      void putCachedChatThumbBlob(params.userId, resolvedThumbKey, params.thumbBlob);
    }
  }

  if (params.blob instanceof Blob) {
    if (!privateChatBlobCache.has(cleanKey)) {
      storeInPrivateChatMemoryCache(cleanKey, URL.createObjectURL(params.blob));
    }
    if (
      params.userId &&
      !(params.thumbBlob instanceof Blob) &&
      resolvedThumbKey &&
      isThumbObjectKey(resolvedThumbKey) &&
      params.blob.size <= 160 * 1024
    ) {
      void putCachedChatThumbBlob(params.userId, resolvedThumbKey, params.blob);
    }
  }
}

/**
 * Pre-warms memory `ObjectURL` cache strictly from local IndexedDB (0 network calls)
 * while the user is browsing the chat list so entering a room paints photos at 0ms.
 */
export async function prewarmPrivateChatThumbsFromDisk(
  refs: ReadonlyArray<string | null | undefined>,
  explicitUserId?: string | null
): Promise<void> {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  const epoch = privateChatCacheEpoch;
  const userId = explicitUserId || lastKnownChatUserId || (await getSupabaseSessionInfo())?.userId || null;
  if (!userId || epoch !== privateChatCacheEpoch) return;
  lastKnownChatUserId = userId;

  const uniqueKeys: Array<{ diskKey: string; memKey: string }> = [];
  const seen = new Set<string>();
  for (const ref of refs) {
    if (!ref || uniqueKeys.length >= 160) continue;
    const objectKey = normalizePrivateChatObjectKey(ref);
    if (!objectKey) {
      if (!ref.startsWith('http') && !ref.startsWith('blob:') && !ref.startsWith('data:')) {
        const sbDiskKey = buildSupabaseChatThumbObjectKey(ref);
        const sbMemKey = `${SUPABASE_CHAT_KEY_PREFIX}${ref}`;
        if (!seen.has(sbDiskKey) && !privateChatBlobCache.has(sbMemKey)) {
          seen.add(sbDiskKey);
          uniqueKeys.push({ diskKey: sbDiskKey, memKey: sbMemKey });
        }
      }
      continue;
    }
    const thumbKey = deriveChatThumbObjectKey(objectKey);
    if (thumbKey && !seen.has(thumbKey) && !privateChatBlobCache.has(thumbKey)) {
      seen.add(thumbKey);
      uniqueKeys.push({ diskKey: thumbKey, memKey: thumbKey });
    }
    if (!seen.has(objectKey) && !privateChatBlobCache.has(objectKey)) {
      seen.add(objectKey);
      uniqueKeys.push({ diskKey: objectKey, memKey: objectKey });
    }
  }
  if (uniqueKeys.length === 0) return;

  await Promise.all(
    uniqueKeys.map(async ({ diskKey, memKey }) => {
      const diskBlob = await getCachedChatThumbBlob(userId, diskKey);
      if (!diskBlob || epoch !== privateChatCacheEpoch || privateChatBlobCache.has(memKey)) return;
      storeInPrivateChatMemoryCache(memKey, URL.createObjectURL(diskBlob));
    })
  );
}

/**
 * Pre-warms up to `limit` most recently accessed private chat thumbnails from IndexedDB
 * immediately on app startup / session hydration so entering any room renders photos at 0ms.
 */
export async function prewarmRecentPrivateChatThumbsFromDisk(
  explicitUserId?: string | null,
  limit = 200
): Promise<void> {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  const epoch = privateChatCacheEpoch;
  const userId = explicitUserId || lastKnownChatUserId || (await getSupabaseSessionInfo())?.userId || null;
  if (!userId || epoch !== privateChatCacheEpoch) return;
  lastKnownChatUserId = userId;

  const entries = await getRecentCachedChatThumbs(userId, limit);
  if (epoch !== privateChatCacheEpoch || entries.length === 0) return;

  for (const entry of entries) {
    const sbPath = extractSupabaseChatPathFromThumbKey(entry.objectKey);
    const memKey = sbPath ? `${SUPABASE_CHAT_KEY_PREFIX}${sbPath}` : entry.objectKey;
    if (!privateChatBlobCache.has(memKey)) {
      try {
        storeInPrivateChatMemoryCache(memKey, URL.createObjectURL(entry.blob));
      } catch {
        // Ignore ObjectURL errors
      }
    }
  }
}

const pendingBackfillBlobs = new Map<string, Blob>();

function isCapacitorNativeRuntime(): boolean {
  if (typeof globalThis === 'undefined') return false;
  const cap = (globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
}

async function fetchPrivateChatObjectKey(
  objectKey: string,
  options?: { persistThumb?: boolean; userId?: string | null; onProgress?: (pct: number) => void }
): Promise<string | null> {
  if (options?.userId) lastKnownChatUserId = options.userId;
  const cached = privateChatBlobCache.get(objectKey);
  if (cached) {
    privateChatBlobCache.delete(objectKey);
    privateChatBlobCache.set(objectKey, cached);
    options?.onProgress?.(100);
    return cached;
  }

  let listenerSet = privateChatProgressListeners.get(objectKey);
  if (!listenerSet) {
    listenerSet = new Set();
    privateChatProgressListeners.set(objectKey, listenerSet);
  }
  if (options?.onProgress) {
    listenerSet.add(options.onProgress);
  }

  const existing = privateChatInFlight.get(objectKey);
  if (existing) {
    try {
      return await existing;
    } finally {
      if (options?.onProgress) {
        privateChatProgressListeners.get(objectKey)?.delete(options.onProgress);
      }
    }
  }

  const epoch = privateChatCacheEpoch;
  const allowDiskCache =
    Boolean(options?.persistThumb && isThumbObjectKey(objectKey)) ||
    /\.(webp|jpe?g|png|avif)$/i.test(objectKey);

  const task = (async (): Promise<string | null> => {
    const knownUid = options?.userId || lastKnownChatUserId;
    if (allowDiskCache && knownUid && isThumbObjectKey(objectKey)) {
      const fastDiskBlob = await getCachedChatThumbBlob(knownUid, objectKey);
      if (epoch !== privateChatCacheEpoch) return null;
      if (fastDiskBlob) {
        notifyPrivateChatProgress(objectKey, 100);
        const diskUrl = URL.createObjectURL(fastDiskBlob);
        storeInPrivateChatMemoryCache(objectKey, diskUrl);
        return diskUrl;
      }
    }

    const session = await getSupabaseSessionInfo();
    if (!session || epoch !== privateChatCacheEpoch) return null;
    if (session.userId) lastKnownChatUserId = session.userId;

    if (allowDiskCache && session.userId && isThumbObjectKey(objectKey) && session.userId !== knownUid) {
      const diskBlob = await getCachedChatThumbBlob(session.userId, objectKey);
      if (epoch !== privateChatCacheEpoch) return null;
      if (diskBlob) {
        notifyPrivateChatProgress(objectKey, 100);
        const diskUrl = URL.createObjectURL(diskBlob);
        storeInPrivateChatMemoryCache(objectKey, diskUrl);
        return diskUrl;
      }
    }

    try {
      notifyPrivateChatProgress(objectKey, 18);
      const resp = await fetch(`${MEDIA_API_BASE}/media/chat/${encodeURIComponent(objectKey)}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${session.token}` },
        cache: 'no-store',
      });
      if (!resp.ok || epoch !== privateChatCacheEpoch) {
        if (resp.status === 404) {
          if (isThumbObjectKey(objectKey)) {
            missingPrivateThumbKeys.add(objectKey);
          } else {
            expiredPrivateChatKeys.add(objectKey);
          }
        }
        return null;
      }

      let blob: Blob;
      const contentLen = Number(resp.headers?.get?.('content-length') ?? 0);
      if (
        !isCapacitorNativeRuntime() &&
        resp.body &&
        typeof resp.body.getReader === 'function' &&
        Number.isFinite(contentLen) &&
        contentLen > 0
      ) {
        const reader = resp.body.getReader();
        const chunks: BlobPart[] = [];
        let received = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (epoch !== privateChatCacheEpoch) {
            try {
              await reader.cancel();
            } catch {
              // ignore
            }
            return null;
          }
          if (value) {
            chunks.push(value);
            received += value.byteLength;
            notifyPrivateChatProgress(objectKey, 20 + Math.min(1, received / contentLen) * 76);
          }
        }
        const mime = resp.headers.get('content-type') || 'image/webp';
        blob = new Blob(chunks, { type: mime });
      } else {
        notifyPrivateChatProgress(objectKey, 55);
        blob = await resp.blob();
      }
      if (epoch !== privateChatCacheEpoch || !(blob instanceof Blob) || blob.size <= 0) return null;

      notifyPrivateChatProgress(objectKey, 100);
      if (allowDiskCache && session.userId && blob.size <= 1_200_000) {
        void putCachedChatThumbBlob(session.userId, objectKey, blob);
      }
      if (!isThumbObjectKey(objectKey)) {
        pendingBackfillBlobs.set(objectKey, blob);
        if (pendingBackfillBlobs.size > 16) {
          const first = pendingBackfillBlobs.keys().next().value;
          if (first) pendingBackfillBlobs.delete(first);
        }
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
    if (options?.onProgress) {
      privateChatProgressListeners.get(objectKey)?.delete(options.onProgress);
    }
    if ((privateChatProgressListeners.get(objectKey)?.size ?? 0) === 0) {
      privateChatProgressListeners.delete(objectKey);
    }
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
  options?: { preferThumb?: boolean; userId?: string | null; onProgress?: (pct: number) => void }
): Promise<string | null> {
  if (!keyOrRef) return null;
  if (options?.userId) lastKnownChatUserId = options.userId;
  const isR2Ref = keyOrRef.startsWith(R2_CHAT_KEY_PREFIX) || keyOrRef.startsWith('chat/');
  if (!isR2Ref || !isMediaWorkerConfigured()) return null;

  const objectKey = keyOrRef.startsWith(R2_CHAT_KEY_PREFIX)
    ? keyOrRef.slice(R2_CHAT_KEY_PREFIX.length)
    : keyOrRef;

  if (options?.preferThumb) {
    const thumbKey = deriveChatThumbObjectKey(objectKey);
    if (thumbKey && !missingPrivateThumbKeys.has(thumbKey)) {
      const thumbUrl = await fetchPrivateChatObjectKey(thumbKey, {
        persistThumb: true,
        userId: options.userId,
        onProgress: options.onProgress,
      });
      if (thumbUrl) return thumbUrl;
    }
    const fallbackUrl = await fetchPrivateChatObjectKey(objectKey, {
      persistThumb: false,
      userId: options.userId,
      onProgress: options.onProgress,
    });
    // Backfill thumb disk + RAM cache directly from downloaded Blob when legacy photo lacks `_thumb` on R2
    const targetUserId = options.userId || lastKnownChatUserId;
    const rawBlob = pendingBackfillBlobs.get(objectKey);
    if (rawBlob) pendingBackfillBlobs.delete(objectKey);
    if (fallbackUrl && thumbKey && targetUserId && rawBlob) {
      void (async () => {
        if (rawBlob.size > 0 && rawBlob.size <= 160 * 1024) {
          if (!privateChatBlobCache.has(thumbKey)) {
            storeInPrivateChatMemoryCache(thumbKey, URL.createObjectURL(rawBlob));
          }
          await putCachedChatThumbBlob(targetUserId, thumbKey, rawBlob);
          return;
        }
        if (rawBlob.type.startsWith('image/')) {
          const processed = await processImageForUpload(rawBlob, 'chat', 'standard').catch(() => null);
          const thumbBlob = processed?.thumbBlob;
          if (thumbBlob && thumbBlob.size > 0) {
            if (!privateChatBlobCache.has(thumbKey)) {
              storeInPrivateChatMemoryCache(thumbKey, URL.createObjectURL(thumbBlob));
            }
            await putCachedChatThumbBlob(targetUserId, thumbKey, thumbBlob);
          }
        }
      })().catch(() => {});
    }
    return fallbackUrl;
  }

  return fetchPrivateChatObjectKey(objectKey, {
    persistThumb: false,
    userId: options?.userId,
    onProgress: options?.onProgress,
  });
}
