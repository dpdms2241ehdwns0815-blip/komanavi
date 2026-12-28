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

import {
  getSupabaseSessionInfo,
  isMediaWorkerConfigured,
  uploadGuestBoardImage as uploadGuestBoardImageCore,
  uploadImageHybrid as uploadImageHybridCore,
} from '@/lib/media/mediaUploadCore';
import {
  clearChatThumbDiskCache,
  getCachedChatThumbBlob,
  getRecentCachedChatThumbs,
  isThumbObjectKey,
  putCachedChatThumbBlob,
} from '@/lib/media/chatThumbDiskCache';
import type { MediaPurpose, MediaQualityMode, ProcessedImageResult } from '@/lib/media/imageProcessor';
import {
  MAX_PRIVATE_CHAT_BLOB_CACHE,
  MEDIA_API_BASE,
  R2_CHAT_KEY_PREFIX,
  SUPABASE_CHAT_DISK_PREFIX,
  SUPABASE_CHAT_KEY_PREFIX,
  type HybridUploadOutcome,
} from '@/lib/media/mediaUploadTypes';
import { createChatThumbBlob } from '@/lib/media/mediaProcessing';
import { resolveUploadTaskLabel, startUploadTask } from '@/lib/uploadProgress';
export { NSFW_BLOCKED_MESSAGE_JA, R2_CHAT_KEY_PREFIX, SUPABASE_CHAT_KEY_PREFIX } from '@/lib/media/mediaUploadTypes';
export type { HybridUploadOutcome } from '@/lib/media/mediaUploadTypes';
export {
  setLastMediaBlockMessage,
  consumeLastMediaBlockMessage,
  isGroupOpenChatThread,
  shouldRunPublicImageModeration,
  moderatePublicImageUpload,
  blobToDataUrl,
  confirmUploadedMediaAsset,
  markUploadedMediaAssetDeleted,
} from '@/lib/media/mediaUploadCore';
export { isMediaWorkerConfigured };

export async function uploadGuestBoardImage(params: {
  file: Blob;
  onProgress?: (pct: number) => void;
}): Promise<HybridUploadOutcome> {
  const task = startUploadTask('画像をアップロード中...', 10);
  try {
    const res = await uploadGuestBoardImageCore({
      ...params,
      onProgress: (pct) => {
        task.update(pct);
        params.onProgress?.(pct);
      },
    });
    if (res.ok) task.done('アップロードしました');
    else task.fail();
    return res;
  } catch (err) {
    task.fail();
    throw err;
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
  /** When true, cancels the progress task silently on non-NSFW failure so a caller fallback never flashes a premature error toast. */
  hasFallback?: boolean;
  /** Optional progress callback reporting integer percentage `0..100`. */
  onProgress?: (pct: number) => void;
}): Promise<HybridUploadOutcome> {
  const task = startUploadTask(
    resolveUploadTaskLabel(params.purpose),
    10,
    params.purpose === 'avatar' ? { dedupeKey: 'profile-upload' } : undefined
  );
  try {
    const res = await uploadImageHybridCore({
      ...params,
      onProgress: (pct) => {
        task.update(pct);
        params.onProgress?.(pct);
      },
    });
    if (res.ok) task.done(params.purpose === 'chat' ? '送信しました' : 'アップロードしました');
    else if (params.hasFallback || res.nsfwBlocked) task.cancel();
    else task.fail();
    return res;
  } catch (err) {
    if (params.hasFallback) task.cancel();
    else task.fail();
    throw err;
  }
}

// Bounded LRU Blob URL cache + in-flight request deduplication for private chat media proxy fetches
const privateChatBlobCache = new Map<string, string>();
const privateChatInFlight = new Map<string, Promise<string | null>>();
const privateChatProgressListeners = new Map<string, Set<(pct: number) => void>>();
const missingPrivateThumbKeys = new Set<string>();
const expiredPrivateChatKeys = new Set<string>();
const CHAT_MEDIA_STATUS_SESSION_KEY = 'komanavi_chat_media_status_v1';
const MAX_PERSISTED_STATUS_KEYS = 300;
let statusHydratedForUser: string | null = null;
const MAX_CONCURRENT_PRIVATE_FETCHES = 4;
let activePrivateFetches = 0;
const privateFetchQueue: Array<() => void> = [];
let cachedSessionPromise: Promise<{ token: string; userId: string | null } | null> | null = null;
let cachedSessionResolvedAt = 0;
let lastKnownChatUserId: string | null = null;
let privateChatCacheEpoch = 0;

function deriveOriginalFromThumbKey(thumbKey: string): string | null {
  if (!isThumbObjectKey(thumbKey)) return null;
  const replaced = thumbKey.replace(/(_thumb|-thumb)(\.[a-z0-9]+)$/i, '$2');
  return replaced !== thumbKey ? replaced : null;
}

function hydrateChatMediaStatusOnce(userId?: string | null): void {
  if (!userId || typeof window === 'undefined' || statusHydratedForUser === userId) return;
  statusHydratedForUser = userId;
  try {
    const raw = window.sessionStorage.getItem(CHAT_MEDIA_STATUS_SESSION_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as {
      userId?: string;
      expired?: string[];
      missingThumbs?: string[];
    };
    if (parsed?.userId !== userId) return;
    if (Array.isArray(parsed.expired)) {
      for (const k of parsed.expired.slice(-MAX_PERSISTED_STATUS_KEYS)) {
        if (typeof k === 'string' && k) expiredPrivateChatKeys.add(k);
      }
    }
    if (Array.isArray(parsed.missingThumbs)) {
      for (const k of parsed.missingThumbs.slice(-MAX_PERSISTED_STATUS_KEYS)) {
        if (typeof k === 'string' && k) missingPrivateThumbKeys.add(k);
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

function persistChatMediaStatus(userId?: string | null): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    const payload = {
      userId,
      expired: Array.from(expiredPrivateChatKeys).slice(-MAX_PERSISTED_STATUS_KEYS),
      missingThumbs: Array.from(missingPrivateThumbKeys).slice(-MAX_PERSISTED_STATUS_KEYS),
    };
    window.sessionStorage.setItem(CHAT_MEDIA_STATUS_SESSION_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota errors
  }
}

function runWithPrivateFetchSlot<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      activePrivateFetches += 1;
      void fn().then(resolve, reject).finally(() => {
        activePrivateFetches = Math.max(0, activePrivateFetches - 1);
        const next = privateFetchQueue.shift();
        if (next) next();
      });
    };
    if (activePrivateFetches < MAX_CONCURRENT_PRIVATE_FETCHES) {
      start();
    } else {
      privateFetchQueue.push(start);
    }
  });
}

function getSharedSupabaseSessionInfo(): Promise<{ token: string; userId: string | null } | null> {
  const now = Date.now();
  if (cachedSessionPromise && now - cachedSessionResolvedAt < 4_000) {
    return cachedSessionPromise;
  }
  cachedSessionResolvedAt = now;
  const p = getSupabaseSessionInfo().then((info) => {
    if (!info && cachedSessionPromise === p) {
      cachedSessionPromise = null;
      cachedSessionResolvedAt = 0;
    }
    return info;
  }).catch(() => {
    if (cachedSessionPromise === p) {
      cachedSessionPromise = null;
      cachedSessionResolvedAt = 0;
    }
    return null;
  });
  cachedSessionPromise = p;
  return p;
}

function touchPrivateChatMemoryCache(key: string): string | null {
  const hit = privateChatBlobCache.get(key);
  if (!hit) return null;
  privateChatBlobCache.delete(key);
  privateChatBlobCache.set(key, hit);
  return hit;
}

export function invalidatePrivateChatMediaUrl(keyOrRef?: string | null): void {
  if (!keyOrRef) return;
  const objectKey = normalizePrivateChatObjectKey(keyOrRef);
  const candidates = objectKey
    ? [objectKey, deriveChatThumbObjectKey(objectKey)].filter((k): k is string => Boolean(k))
    : [keyOrRef, `${SUPABASE_CHAT_KEY_PREFIX}${keyOrRef}`];
  for (const key of candidates) {
    const existing = privateChatBlobCache.get(key);
    if (existing) {
      privateChatBlobCache.delete(key);
      if (existing.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(existing);
        } catch {
          // Ignore revoke failure
        }
      }
    }
  }
}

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
  const existing = privateChatBlobCache.get(objectKey);
  if (existing) {
    privateChatBlobCache.delete(objectKey);
    if (existing !== objUrl && existing.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(existing);
      } catch {
        // Ignore revoke failures
      }
    }
  } else if (privateChatBlobCache.size >= MAX_PRIVATE_CHAT_BLOB_CACHE) {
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
  statusHydratedForUser = null;
  cachedSessionPromise = null;
  cachedSessionResolvedAt = 0;
  privateFetchQueue.length = 0;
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
      window.sessionStorage.removeItem(CHAT_MEDIA_STATUS_SESSION_KEY);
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
    return touchPrivateChatMemoryCache(keyOrRef);
  }
  const objectKey = normalizePrivateChatObjectKey(keyOrRef);
  if (!objectKey) {
    return touchPrivateChatMemoryCache(`${SUPABASE_CHAT_KEY_PREFIX}${keyOrRef}`);
  }
  if (options?.preferThumb) {
    const thumbKey = deriveChatThumbObjectKey(objectKey);
    if (thumbKey) {
      const thumbHit = touchPrivateChatMemoryCache(thumbKey);
      if (thumbHit) return thumbHit;
    }
  }
  return touchPrivateChatMemoryCache(objectKey);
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
      thumbToPersist = await createChatThumbBlob(sourceBlob);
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

    const session = await getSharedSupabaseSessionInfo();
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

    const fetchController = typeof AbortController === 'function' ? new AbortController() : null;
    const fetchTimer =
      fetchController && typeof setTimeout === 'function'
        ? setTimeout(() => fetchController.abort(), 12_000)
        : undefined;
    try {
      const usePostProxy = process.env.NEXT_PUBLIC_MEDIA_CHAT_POST_PROXY === '1';
      const resp = await runWithPrivateFetchSlot(async () => {
        if (epoch !== privateChatCacheEpoch) return null;
        notifyPrivateChatProgress(objectKey, 18);
        if (usePostProxy) {
          return fetch(`${MEDIA_API_BASE}/media/chat`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${session.token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ key: objectKey }),
            cache: 'no-store',
            ...(fetchController ? { signal: fetchController.signal } : {}),
          });
        }
        return fetch(`${MEDIA_API_BASE}/media/chat/${encodeURIComponent(objectKey)}`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${session.token}` },
          cache: 'no-store',
          ...(fetchController ? { signal: fetchController.signal } : {}),
        });
      });
      if (!resp) return null;
      if (!resp.ok || epoch !== privateChatCacheEpoch) {
        if (resp.status === 404) {
          if (isThumbObjectKey(objectKey)) {
            missingPrivateThumbKeys.add(objectKey);
            const origMissing = resp.headers?.get?.('x-media-original-missing') === '1';
            if (origMissing) {
              const origKey = deriveOriginalFromThumbKey(objectKey);
              if (origKey) expiredPrivateChatKeys.add(origKey);
            }
          } else {
            expiredPrivateChatKeys.add(objectKey);
          }
          persistChatMediaStatus(session.userId);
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
    } finally {
      if (fetchTimer !== undefined && typeof clearTimeout === 'function') clearTimeout(fetchTimer);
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
  if (options?.userId) {
    lastKnownChatUserId = options.userId;
    hydrateChatMediaStatusOnce(options.userId);
  } else if (lastKnownChatUserId) {
    hydrateChatMediaStatusOnce(lastKnownChatUserId);
  }
  const isR2Ref = keyOrRef.startsWith(R2_CHAT_KEY_PREFIX) || keyOrRef.startsWith('chat/');
  if (!isR2Ref || !isMediaWorkerConfigured()) return null;

  const objectKey = keyOrRef.startsWith(R2_CHAT_KEY_PREFIX)
    ? keyOrRef.slice(R2_CHAT_KEY_PREFIX.length)
    : keyOrRef;

  if (expiredPrivateChatKeys.has(objectKey)) {
    return null;
  }

  if (options?.preferThumb) {
    const thumbKey = deriveChatThumbObjectKey(objectKey);
    if (thumbKey) {
      const cachedThumb = touchPrivateChatMemoryCache(thumbKey);
      if (cachedThumb) return cachedThumb;
    }
    const cachedOriginal = touchPrivateChatMemoryCache(objectKey);
    if (cachedOriginal) return cachedOriginal;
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
          const thumbBlob = await createChatThumbBlob(rawBlob);
          if (thumbBlob) {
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
