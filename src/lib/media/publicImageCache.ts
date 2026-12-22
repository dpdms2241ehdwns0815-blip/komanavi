'use client';

/**
 * Persistent local IndexedDB + 0ms synchronous ObjectURL cache for public/CDN images
 * (Feed photos, Board attachments, KomaTomo profiles, UserAvatars, Group covers).
 *
 * - L1: Synchronous LRU `Map<string, string>` (`ObjectURL`s) for 0ms frame-1 rendering.
 * - L2: Bounded IndexedDB (`komanavi_public_image_cache_v1`) surviving app restarts.
 * - Fails open cleanly if IndexedDB or CORS fetch is unavailable (falls back to raw URL).
 */

export const PUBLIC_IMAGE_CACHE_DB_NAME = 'komanavi_public_image_cache_v1';
const DB_VERSION = 1;
const STORE_NAME = 'images';

export const PUBLIC_IMAGE_CACHE_MAX_ENTRY_BYTES = 2_500_000; // 2.5MB per image
export const PUBLIC_IMAGE_CACHE_MAX_ENTRIES = 450;
export const PUBLIC_IMAGE_CACHE_MAX_TOTAL_BYTES = 75 * 1024 * 1024; // 75MB
export const PUBLIC_IMAGE_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const MAX_MEMORY_OBJECT_URLS = 240;
const TRANSIENT_FETCH_FAIL_COOLDOWN_MS = 15_000; // 15s backoff for offline / network blips
const CLIENT_ERROR_FETCH_COOLDOWN_MS = 5 * 60_000; // 5m backoff for 4xx / non-image responses

export interface PublicImageDiskRecord {
  url: string;
  blob: Blob;
  bytes: number;
  createdAt: number;
  accessedAt: number;
}

const memoryUrlMap = new Map<string, string>();
const inFlightTasks = new Map<string, Promise<{ url: string; fromDisk: boolean } | null>>();
const failedFetchCooldowns = new Map<string, number>();
let cacheEpoch = 0;
let dbPromise: Promise<IDBDatabase | null> | null = null;
let prewarmAllPromise: Promise<void> | null = null;

function markPublicImageFetchFailed(url: string, cooldownMs: number): void {
  failedFetchCooldowns.set(url, Date.now() + cooldownMs);
}

function isUrlInFetchCooldown(url: string): boolean {
  const until = failedFetchCooldowns.get(url);
  if (until === undefined) return false;
  if (Date.now() >= until) {
    failedFetchCooldowns.delete(url);
    return false;
  }
  return true;
}

export function selectPublicImageEvictionKeys(
  records: ReadonlyArray<{ url: string; bytes: number; accessedAt: number }>,
  maxEntries = PUBLIC_IMAGE_CACHE_MAX_ENTRIES,
  maxTotalBytes = PUBLIC_IMAGE_CACHE_MAX_TOTAL_BYTES
): string[] {
  if (records.length === 0) return [];
  const sorted = [...records].sort((a, b) => a.accessedAt - b.accessedAt);
  let totalBytes = sorted.reduce((acc, r) => acc + Math.max(0, r.bytes), 0);
  let remaining = sorted.length;
  const evict: string[] = [];

  for (const rec of sorted) {
    if (remaining <= maxEntries && totalBytes <= maxTotalBytes) break;
    evict.push(rec.url);
    remaining -= 1;
    totalBytes -= Math.max(0, rec.bytes);
  }
  return evict;
}

export function isCacheablePublicImageUrl(url?: string | null): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  if (isUrlInFetchCooldown(trimmed)) return false;
  return true;
}

function storeMemoryUrl(rawUrl: string, objectUrl: string): void {
  if (memoryUrlMap.has(rawUrl)) {
    const existing = memoryUrlMap.get(rawUrl);
    memoryUrlMap.delete(rawUrl);
    if (existing && existing !== objectUrl && existing.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(existing);
      } catch {
        // Ignore revoke failure
      }
    }
  } else if (memoryUrlMap.size >= MAX_MEMORY_OBJECT_URLS) {
    const oldest = memoryUrlMap.entries().next().value;
    if (oldest) {
      memoryUrlMap.delete(oldest[0]);
      if (oldest[1].startsWith('blob:')) {
        try {
          URL.revokeObjectURL(oldest[1]);
        } catch {
          // Ignore revoke failure
        }
      }
    }
  }
  memoryUrlMap.set(rawUrl, objectUrl);
}

/**
 * Synchronous 0ms L1 memory lookup so cached images render immediately on frame 1.
 */
export function getCachedPublicImageUrlSync(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  const hit = memoryUrlMap.get(trimmed);
  if (!hit) return null;
  // Touch LRU order
  memoryUrlMap.delete(trimmed);
  memoryUrlMap.set(trimmed, hit);
  return hit;
}

/**
 * Removes an invalidated ObjectURL (e.g. if an <img> failed to decode it).
 */
export function invalidateCachedPublicImage(url?: string | null): void {
  if (!url) return;
  const trimmed = url.trim();
  const existing = memoryUrlMap.get(trimmed);
  if (existing) {
    memoryUrlMap.delete(trimmed);
    if (existing.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(existing);
      } catch {
        // Ignore
      }
    }
  }
}

function openPublicImageDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined' || indexedDB === null) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(PUBLIC_IMAGE_CACHE_DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'url' });
          store.createIndex('accessedAt', 'accessedAt', { unique: false });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

async function getCachedBlobFromDisk(url: string): Promise<Blob | null> {
  const db = await openPublicImageDb();
  if (!db) return null;
  const now = Date.now();

  return new Promise<Blob | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(url);
      getReq.onsuccess = () => {
        const rec = getReq.result as PublicImageDiskRecord | undefined;
        if (!rec || !(rec.blob instanceof Blob)) {
          resolve(null);
          return;
        }
        if (now - rec.createdAt > PUBLIC_IMAGE_CACHE_TTL_MS) {
          try {
            store.delete(url);
          } catch {
            // Ignore cleanup failure
          }
          resolve(null);
          return;
        }
        try {
          store.put({ ...rec, accessedAt: now });
        } catch {
          // Ignore LRU touch error
        }
        resolve(rec.blob);
      };
      getReq.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function pruneOverflowDiskEntries(db: IDBDatabase): Promise<void> {
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const meta: Array<{ url: string; bytes: number; accessedAt: number }> = [];
      const expired: string[] = [];
      const now = Date.now();

      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          const val = cursor.value as PublicImageDiskRecord;
          if (!val || now - val.createdAt > PUBLIC_IMAGE_CACHE_TTL_MS) {
            expired.push(String(cursor.key));
          } else {
            meta.push({
              url: val.url,
              bytes: val.bytes || 0,
              accessedAt: val.accessedAt || val.createdAt || 0,
            });
          }
          cursor.continue();
          return;
        }

        const toDelete = [...expired, ...selectPublicImageEvictionKeys(meta)];
        for (const key of toDelete) {
          try {
            store.delete(key);
          } catch {
            // Ignore individual delete failure
          }
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function putBlobToDisk(url: string, blob: Blob): Promise<boolean> {
  if (!(blob instanceof Blob) || blob.size <= 0 || blob.size > PUBLIC_IMAGE_CACHE_MAX_ENTRY_BYTES) {
    return false;
  }
  const db = await openPublicImageDb();
  if (!db) return false;

  const now = Date.now();
  const record: PublicImageDiskRecord = {
    url,
    blob,
    bytes: blob.size,
    createdAt: now,
    accessedAt: now,
  };

  const ok = await new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });

  if (ok) {
    void pruneOverflowDiskEntries(db);
  }
  return ok;
}

/**
 * Warms L1 ObjectURL memory cache from IndexedDB on app boot (0 network requests)
 * so previously viewed feed, board, profile, and avatar images paint instantly at 0ms.
 */
export async function prewarmPublicImagesFromDisk(limit = 140): Promise<void> {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  if (prewarmAllPromise) return prewarmAllPromise;

  const epoch = cacheEpoch;
  prewarmAllPromise = (async () => {
    const db = await openPublicImageDb();
    if (!db || epoch !== cacheEpoch) return;

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const index = store.index('accessedAt');
        const now = Date.now();
        let loaded = 0;

        const cursorReq = index.openCursor(null, 'prev');
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor || loaded >= limit || epoch !== cacheEpoch) {
            resolve();
            return;
          }
          const rec = cursor.value as PublicImageDiskRecord | undefined;
          if (
            rec &&
            rec.url &&
            rec.blob instanceof Blob &&
            now - rec.createdAt <= PUBLIC_IMAGE_CACHE_TTL_MS &&
            !memoryUrlMap.has(rec.url)
          ) {
            try {
              storeMemoryUrl(rec.url, URL.createObjectURL(rec.blob));
              loaded += 1;
            } catch {
              // Ignore ObjectURL errors
            }
          }
          cursor.continue();
        };
        cursorReq.onerror = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  })().finally(() => {
    prewarmAllPromise = null;
  });

  return prewarmAllPromise;
}

/**
 * Resolves a public image URL into a local `blob:` ObjectURL via L1 -> IndexedDB -> network fetch.
 * Returns `{ url, fromDisk }`, or `null` if unavailable / blocked by CORS.
 */
export async function resolveCachedPublicImageUrl(
  rawUrl?: string | null
): Promise<{ url: string; fromDisk: boolean } | null> {
  if (!isCacheablePublicImageUrl(rawUrl)) return null;
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;

  const trimmed = rawUrl.trim();
  const memHit = getCachedPublicImageUrlSync(trimmed);
  if (memHit) return { url: memHit, fromDisk: true };

  const existing = inFlightTasks.get(trimmed);
  if (existing) return existing;

  const epoch = cacheEpoch;
  const task = (async (): Promise<{ url: string; fromDisk: boolean } | null> => {
    const diskBlob = await getCachedBlobFromDisk(trimmed);
    if (epoch !== cacheEpoch) return null;
    if (diskBlob) {
      const objUrl = URL.createObjectURL(diskBlob);
      storeMemoryUrl(trimmed, objUrl);
      return { url: objUrl, fromDisk: true };
    }

    if (typeof fetch !== 'function') return null;
    const fetchController = typeof AbortController === 'function' ? new AbortController() : null;
    const fetchTimer =
      fetchController && typeof setTimeout === 'function'
        ? setTimeout(() => fetchController.abort(), 12_000)
        : undefined;
    try {
      const resp = await fetch(trimmed, {
        method: 'GET',
        mode: 'cors',
        cache: 'force-cache',
        ...(fetchController ? { signal: fetchController.signal } : {}),
      });
      if (!resp.ok || epoch !== cacheEpoch) {
        if (resp.status >= 400 && resp.status < 500) {
          markPublicImageFetchFailed(trimmed, CLIENT_ERROR_FETCH_COOLDOWN_MS);
        } else if (resp.status >= 500) {
          markPublicImageFetchFailed(trimmed, TRANSIENT_FETCH_FAIL_COOLDOWN_MS);
        }
        return null;
      }
      const ctype = (resp.headers?.get?.('content-type') || '').toLowerCase();
      if (ctype && !ctype.startsWith('image/') && !ctype.includes('octet-stream')) {
        markPublicImageFetchFailed(trimmed, CLIENT_ERROR_FETCH_COOLDOWN_MS);
        return null;
      }
      const blob = await resp.blob();
      if (epoch !== cacheEpoch || !(blob instanceof Blob) || blob.size <= 0) return null;
      failedFetchCooldowns.delete(trimmed);
      const objUrl = URL.createObjectURL(blob);
      storeMemoryUrl(trimmed, objUrl);
      void putBlobToDisk(trimmed, blob);
      return { url: objUrl, fromDisk: false };
    } catch {
      // Transient offline / network errors use a short cooldown so reconnection recovers caching cleanly.
      markPublicImageFetchFailed(trimmed, TRANSIENT_FETCH_FAIL_COOLDOWN_MS);
      return null;
    } finally {
      if (fetchTimer !== undefined && typeof clearTimeout === 'function') clearTimeout(fetchTimer);
    }
  })();

  inFlightTasks.set(trimmed, task);
  try {
    return await task;
  } finally {
    if (inFlightTasks.get(trimmed) === task) {
      inFlightTasks.delete(trimmed);
    }
  }
}

/**
 * Background pre-fetches a list of upcoming image URLs (with bounded concurrency)
 * into local IndexedDB + memory so scrolling or opening detail/lightbox paints at 0ms.
 */
export function prefetchPublicImages(
  urls: ReadonlyArray<string | null | undefined>,
  limit = 24
): void {
  if (typeof window === 'undefined') return;
  const queue: string[] = [];
  const seen = new Set<string>();

  for (const raw of urls) {
    if (queue.length >= limit) break;
    if (!isCacheablePublicImageUrl(raw)) continue;
    const clean = raw.trim();
    if (seen.has(clean) || memoryUrlMap.has(clean) || inFlightTasks.has(clean)) continue;
    seen.add(clean);
    queue.push(clean);
  }
  if (queue.length === 0) return;

  const CONCURRENCY = 4;
  let cursor = 0;
  const runWorker = async () => {
    while (cursor < queue.length) {
      const idx = cursor;
      cursor += 1;
      await resolveCachedPublicImageUrl(queue[idx]).catch(() => null);
    }
  };

  for (let i = 0; i < Math.min(CONCURRENCY, queue.length); i += 1) {
    void runWorker();
  }
}

export async function clearPublicImageCache(): Promise<void> {
  cacheEpoch += 1;
  inFlightTasks.clear();
  failedFetchCooldowns.clear();
  for (const objUrl of memoryUrlMap.values()) {
    if (objUrl.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(objUrl);
      } catch {
        // Ignore revoke failure
      }
    }
  }
  memoryUrlMap.clear();

  const db = await openPublicImageDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
  try {
    db.close();
  } catch {
    // Ignore close errors
  }
  dbPromise = null;
}
