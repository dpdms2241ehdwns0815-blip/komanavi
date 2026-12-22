'use client';

import { getOrCreateGuestDeviceId } from '@/lib/guestSession';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  processImageForUpload,
  uploadWithExponentialBackoff,
  type MediaPurpose,
  type MediaQualityMode,
  type ProcessedImageResult,
} from '@/lib/media/imageProcessor';
import {
  GUEST_BOARD_THUMB_CAP_BYTES,
  MEDIA_API_BASE,
  MODERATION_UNAVAILABLE_MESSAGE_JA,
  NSFW_BLOCKED_MESSAGE_JA,
  R2_CHAT_KEY_PREFIX,
  R2_PUBLIC_MEDIA_BASE,
  type HybridUploadOutcome,
  type PresignResponse,
} from '@/lib/media/mediaUploadTypes';
import { processGuestBoardImage } from '@/lib/media/mediaProcessing';

let lastMediaBlockMessage: string | null = null;
let workerAuthRejectedToken: string | null = null;
let workerAuthRejectedUntil = 0;

const MEDIA_UPLOAD_TIMEOUT_MS = 12_000;
const MEDIA_PRESIGN_TIMEOUT_MS = 6_000;
const MEDIA_CONFIRM_TIMEOUT_MS = 8_000;
const MODERATION_TIMEOUT_MS = 14_000;
const MODERATION_RETRY_DELAY_MS = 450;
const BLOCKED_HASH_TTL_MS = 30 * 60_000;
const MAX_BLOCKED_HASH_ENTRIES = 200;

const blockedImageHashCache = new Map<string, { message: string; expiresAt: number }>();

async function computeBlobSha256Hex(blob: Blob): Promise<string | null> {
  try {
    if (typeof crypto === 'undefined' || !crypto.subtle?.digest) return null;
    const buf = await blob.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

function getCachedBlockedImageMessage(sha256: string | null): string | null {
  if (!sha256) return null;
  const hit = blockedImageHashCache.get(sha256);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    blockedImageHashCache.delete(sha256);
    return null;
  }
  return hit.message;
}

function rememberBlockedImageHash(sha256: string | null, message: string): void {
  if (!sha256) return;
  if (blockedImageHashCache.size >= MAX_BLOCKED_HASH_ENTRIES) {
    const oldestKey = blockedImageHashCache.keys().next().value;
    if (oldestKey) blockedImageHashCache.delete(oldestKey);
  }
  blockedImageHashCache.set(sha256, {
    message,
    expiresAt: Date.now() + BLOCKED_HASH_TTL_MS,
  });
}

function fetchWithTimeout(
  input: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  if (typeof AbortController === 'undefined') {
    return fetch(input, init);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(input, { ...init, signal: controller.signal }).finally(() => {
    clearTimeout(timer);
  });
}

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
    setLastMediaBlockMessage(MODERATION_UNAVAILABLE_MESSAGE_JA);
    return { ok: false, isNsfw: false, skipped: 'supabase_unconfigured', error: MODERATION_UNAVAILABLE_MESSAGE_JA };
  }
  const sha256 = await computeBlobSha256Hex(params.blob);
  const cachedBlockMsg = getCachedBlockedImageMessage(sha256);
  if (cachedBlockMsg) {
    setLastMediaBlockMessage(cachedBlockMsg);
    return { ok: false, isNsfw: true, error: cachedBlockMsg };
  }

  let imageBase64 = '';
  try {
    const dataUrl = await blobToDataUrl(params.blob);
    imageBase64 = dataUrl.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '');
  } catch {
    setLastMediaBlockMessage(MODERATION_UNAVAILABLE_MESSAGE_JA);
    return { ok: false, isNsfw: false, skipped: 'encode_failed', error: MODERATION_UNAVAILABLE_MESSAGE_JA };
  }
  if (!imageBase64) {
    setLastMediaBlockMessage(MODERATION_UNAVAILABLE_MESSAGE_JA);
    return { ok: false, isNsfw: false, skipped: 'empty', error: MODERATION_UNAVAILABLE_MESSAGE_JA };
  }

  const maxAttempts = 2;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, MODERATION_RETRY_DELAY_MS));
    }
    try {
      const invokePromise = supabase.functions.invoke('moderate-image', {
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
      let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<null>((resolve) => {
        timeoutHandle = setTimeout(() => resolve(null), MODERATION_TIMEOUT_MS);
      });
      const settled = await Promise.race([invokePromise, timeoutPromise]).finally(() => {
        if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
      });
      if (!settled) {
        if (attempt + 1 < maxAttempts) continue;
        setLastMediaBlockMessage(MODERATION_UNAVAILABLE_MESSAGE_JA);
        return {
          ok: false,
          isNsfw: false,
          skipped: 'moderation_timeout',
          error: MODERATION_UNAVAILABLE_MESSAGE_JA,
        };
      }
      const { data, error } = settled;
      const rec = (data ?? {}) as { ok?: boolean; is_nsfw?: boolean; code?: string; error?: string };
      const errCtx = error as { context?: { status?: number }; message?: string } | null;
      const status = errCtx?.context?.status;
      const isNsfw =
        rec.is_nsfw === true ||
        rec.code === 'NSFW_IMAGE_BLOCKED' ||
        status === 422;
      if (isNsfw) {
        const msg = rec.error || NSFW_BLOCKED_MESSAGE_JA;
        rememberBlockedImageHash(sha256, msg);
        setLastMediaBlockMessage(msg);
        return { ok: false, isNsfw: true, error: msg };
      }
      if (!error && rec.ok !== false) {
        return { ok: true, isNsfw: false };
      }
      const isTransient = !status || status >= 500 || status === 429;
      if (isTransient && attempt + 1 < maxAttempts) {
        continue;
      }
      const msg = rec.error || MODERATION_UNAVAILABLE_MESSAGE_JA;
      setLastMediaBlockMessage(msg);
      return { ok: false, isNsfw: false, error: msg };
    } catch {
      if (attempt + 1 < maxAttempts) continue;
      setLastMediaBlockMessage(MODERATION_UNAVAILABLE_MESSAGE_JA);
      return { ok: false, isNsfw: false, error: MODERATION_UNAVAILABLE_MESSAGE_JA };
    }
  }
  setLastMediaBlockMessage(MODERATION_UNAVAILABLE_MESSAGE_JA);
  return { ok: false, isNsfw: false, error: MODERATION_UNAVAILABLE_MESSAGE_JA };
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('BLOB_READ_FAILED'));
    reader.readAsDataURL(blob);
  });
}

export async function getSupabaseSessionInfo(): Promise<{ token: string; userId: string | null } | null> {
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
        const resp = await fetchWithTimeout(
          `${MEDIA_API_BASE}/media/confirm`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ assetId: cleanId }),
          },
          MEDIA_CONFIRM_TIMEOUT_MS
        );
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
      const resp = await fetchWithTimeout(
        `${MEDIA_API_BASE}/media/delete`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ assetId: cleanId }),
        },
        MEDIA_PRESIGN_TIMEOUT_MS
      );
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
    return fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      },
      MEDIA_UPLOAD_TIMEOUT_MS
    ).then(async (resp) => ({
      status: resp.status,
      ok: resp.ok,
      json: (await resp.json().catch(() => ({}))) as PresignResponse,
    }));
  }
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.timeout = MEDIA_UPLOAD_TIMEOUT_MS;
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
    xhr.ontimeout = () => reject(new Error('MEDIA_UPLOAD_TIMEOUT'));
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
    return fetchWithTimeout(
      url,
      {
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        body: blob,
      },
      MEDIA_UPLOAD_TIMEOUT_MS
    ).then((resp) => ({ status: resp.status, ok: resp.ok }));
  }
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.timeout = MEDIA_UPLOAD_TIMEOUT_MS;
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onFraction(Math.max(0, Math.min(1, ev.loaded / ev.total)));
      }
    };
    xhr.onload = () => {
      resolve({ status: xhr.status, ok: xhr.status >= 200 && xhr.status < 300 });
    };
    xhr.ontimeout = () => reject(new Error('R2_PUT_TIMEOUT'));
    xhr.onerror = () => reject(new Error('R2_PUT_NETWORK_ERROR'));
    xhr.onabort = () => reject(new Error('R2_PUT_ABORTED'));
    xhr.send(blob);
  });
}

/**
 * Strictly capped guest board image upload (Standard only, <= 160 KB main, <= 32 KB thumb).
 * Routes exclusively to `POST /media/guest-upload` with `X-Guest-Device-Id`.
 */
export async function uploadGuestBoardImage(params: {
  file: Blob;
  onProgress?: (pct: number) => void;
}): Promise<HybridUploadOutcome> {
  params.onProgress?.(10);
  const processed = await processGuestBoardImage(params.file);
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

    const resp = await fetchWithTimeout(
      `${MEDIA_API_BASE}/media/guest-upload`,
      {
        method: 'POST',
        headers: {
          'X-Guest-Device-Id': deviceId,
        },
        body: form,
      },
      MEDIA_UPLOAD_TIMEOUT_MS
    );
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
  // If this session token was just rejected (401/403) by the media worker (e.g. dev/QA Supabase
  // project pointing at prod worker), skip straight to Supabase Storage fallback for 60s.
  if (workerAuthRejectedToken === token && Date.now() < workerAuthRejectedUntil) {
    return { ok: false, via: 'fallback-needed', processed, error: 'MEDIA_WORKER_AUTH_MISMATCH' };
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
      if (resp.status === 401 || resp.status === 403) {
        workerAuthRejectedToken = token;
        workerAuthRejectedUntil = Date.now() + 60_000;
        const err = new Error(json.error || `MEDIA_UPLOAD_HTTP_${resp.status}`) as Error & { nonRetryable?: boolean };
        err.nonRetryable = true;
        throw err;
      }
      if (!resp.ok || !json.ok || !json.objectKey || !json.assetId) {
        // Do NOT fall through to presign + CORS-prone direct R2 PUT on server 5xx/4xx errors;
        // fail fast to Supabase Storage fallback instead of burning 15-20s on retries.
        const err = new Error(json.error || `MEDIA_UPLOAD_HTTP_${resp.status}`) as Error & { nonRetryable?: boolean };
        err.nonRetryable = true;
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
        if (!mod.ok) {
          void markUploadedMediaAssetDeleted(json.assetId);
          const err = new Error(mod.error || (mod.isNsfw ? NSFW_BLOCKED_MESSAGE_JA : MODERATION_UNAVAILABLE_MESSAGE_JA)) as Error & {
            nonRetryable?: boolean;
            nsfwBlocked?: boolean;
          };
          err.nonRetryable = true;
          err.nsfwBlocked = mod.isNsfw;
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
      // Network error or timeout contacting worker: fail fast to fallback rather than retrying presign + R2 PUT.
      throw err;
    });
    if (directResult !== 'fallback-presign') {
      return directResult;
    }

    const presign = await uploadWithExponentialBackoff<PresignResponse>(async () => {
      const resp = await fetchWithTimeout(
        `${MEDIA_API_BASE}/media/presign`,
        {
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
        },
        MEDIA_PRESIGN_TIMEOUT_MS
      );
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
          const putThumb = await fetchWithTimeout(
            presign.thumbUploadUrl!,
            {
              method: 'PUT',
              headers: { 'Content-Type': processed.thumbContentType },
              body: processed.thumbBlob,
            },
            MEDIA_UPLOAD_TIMEOUT_MS
          );
          if (!putThumb.ok) throw new Error(`R2_PUT_THUMB_${putThumb.status}`);
        })
      );
    }
    await Promise.all(putTasks);
    emitProgress(95);

    // Confirm attachment (pending -> attached) unless caller explicitly defers confirm until post publish
    if (!params.deferConfirm) {
      await uploadWithExponentialBackoff(async () => {
        const confirmResp = await fetchWithTimeout(
          `${MEDIA_API_BASE}/media/confirm`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ assetId: presign.assetId }),
          },
          MEDIA_CONFIRM_TIMEOUT_MS
        );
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
      if (!mod.ok) {
        void markUploadedMediaAssetDeleted(presign.assetId);
        return {
          ok: false,
          via: 'fallback-needed',
          nsfwBlocked: mod.isNsfw,
          error: mod.error || (mod.isNsfw ? NSFW_BLOCKED_MESSAGE_JA : MODERATION_UNAVAILABLE_MESSAGE_JA),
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

