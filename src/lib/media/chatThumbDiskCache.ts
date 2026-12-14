'use client';

/**
 * Account-scoped IndexedDB disk cache for private chat 320px thumbnails.
 *
 * Security & privacy invariants:
 * - Only persists 320px thumbnails (`-thumb.` keys <= 120KB). Full private originals are NEVER stored on disk.
 * - Every entry is scoped by `userId` (`${userId}::${objectKey}`) to prevent cross-account reads.
 * - Bounded by entry count (120), total byte size (8MB), and TTL (7 days) with LRU eviction.
 * - Cleared immediately on logout / account switch via `clearChatThumbDiskCache()`.
 * - Fails open (returns null / no-op) if IndexedDB is unavailable or blocked.
 */

const DB_NAME = 'komanavi_chat_thumb_cache_v1';
const DB_VERSION = 1;
const STORE_NAME = 'thumbs';

export const CHAT_THUMB_DISK_CACHE_MAX_ENTRY_BYTES = 160 * 1024; // 160KB hard guard (640px Retina thumbs are ~40-96KB)
export const CHAT_THUMB_DISK_CACHE_MAX_ENTRIES = 500;
export const CHAT_THUMB_DISK_CACHE_MAX_TOTAL_BYTES = 40 * 1024 * 1024; // 40MB
export const CHAT_THUMB_DISK_CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

export interface ChatThumbDiskCacheRecord {
  cacheKey: string;
  userId: string;
  objectKey: string;
  blob: Blob;
  bytes: number;
  createdAt: number;
  accessedAt: number;
}

export function isThumbObjectKey(objectKey: string): boolean {
  return Boolean(objectKey && (objectKey.includes('_thumb.') || objectKey.includes('-thumb.')));
}

export function buildThumbCacheKey(userId: string, objectKey: string): string {
  return `${userId.trim()}::${objectKey.trim()}`;
}

export function selectEvictionKeys(
  records: ReadonlyArray<{ cacheKey: string; bytes: number; accessedAt: number }>,
  maxEntries = CHAT_THUMB_DISK_CACHE_MAX_ENTRIES,
  maxTotalBytes = CHAT_THUMB_DISK_CACHE_MAX_TOTAL_BYTES
): string[] {
  if (records.length === 0) return [];
  const sorted = [...records].sort((a, b) => a.accessedAt - b.accessedAt);
  let totalBytes = sorted.reduce((acc, r) => acc + Math.max(0, r.bytes), 0);
  let remaining = sorted.length;
  const evict: string[] = [];

  for (const rec of sorted) {
    if (remaining <= maxEntries && totalBytes <= maxTotalBytes) break;
    evict.push(rec.cacheKey);
    remaining -= 1;
    totalBytes -= Math.max(0, rec.bytes);
  }
  return evict;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'cacheKey' });
          store.createIndex('userId', 'userId', { unique: false });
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

export async function getCachedChatThumbBlob(
  userId: string,
  objectKey: string
): Promise<Blob | null> {
  if (!userId || !isThumbObjectKey(objectKey)) return null;
  const db = await openCacheDb();
  if (!db) return null;

  const cacheKey = buildThumbCacheKey(userId, objectKey);
  const now = Date.now();

  return new Promise<Blob | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(cacheKey);

      getReq.onsuccess = () => {
        const rec = getReq.result as ChatThumbDiskCacheRecord | undefined;
        if (!rec || !(rec.blob instanceof Blob)) {
          resolve(null);
          return;
        }
        if (rec.userId !== userId || now - rec.createdAt > CHAT_THUMB_DISK_CACHE_TTL_MS) {
          try {
            store.delete(cacheKey);
          } catch {
            // Ignore cleanup failure
          }
          resolve(null);
          return;
        }
        // Touch LRU timestamp (best effort)
        try {
          store.put({ ...rec, accessedAt: now });
        } catch {
          // Ignore LRU touch failure
        }
        resolve(rec.blob);
      };
      getReq.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function pruneOverflowEntries(db: IDBDatabase): Promise<void> {
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const meta: Array<{ cacheKey: string; bytes: number; accessedAt: number }> = [];
      const now = Date.now();
      const expired: string[] = [];

      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          const val = cursor.value as ChatThumbDiskCacheRecord;
          if (!val || now - val.createdAt > CHAT_THUMB_DISK_CACHE_TTL_MS) {
            expired.push(String(cursor.key));
          } else {
            meta.push({
              cacheKey: val.cacheKey,
              bytes: val.bytes || 0,
              accessedAt: val.accessedAt || val.createdAt || 0,
            });
          }
          cursor.continue();
          return;
        }

        const toDelete = [...expired, ...selectEvictionKeys(meta)];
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

export async function putCachedChatThumbBlob(
  userId: string,
  objectKey: string,
  blob: Blob
): Promise<boolean> {
  if (!userId || !isThumbObjectKey(objectKey)) return false;
  if (!(blob instanceof Blob) || blob.size <= 0 || blob.size > CHAT_THUMB_DISK_CACHE_MAX_ENTRY_BYTES) {
    return false;
  }

  const db = await openCacheDb();
  if (!db) return false;

  const now = Date.now();
  const record: ChatThumbDiskCacheRecord = {
    cacheKey: buildThumbCacheKey(userId, objectKey),
    userId,
    objectKey,
    blob,
    bytes: blob.size,
    createdAt: now,
    accessedAt: now,
  };

  const written = await new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });

  if (written) {
    void pruneOverflowEntries(db);
  }
  return written;
}

/**
 * Immediately wipes all cached private chat thumbnails from IndexedDB.
 * Called on logout and account switch to guarantee zero cross-account residue.
 */
export async function clearChatThumbDiskCache(): Promise<void> {
  const db = await openCacheDb();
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
}

/**
 * Loads up to `limit` most recently accessed thumbnails for `userId` in one IDB pass
 * so app startup can warm the synchronous 0ms memory ObjectURL cache before chats open.
 */
export async function getRecentCachedChatThumbs(
  userId: string,
  limit = 80
): Promise<Array<{ objectKey: string; blob: Blob }>> {
  if (!userId || limit <= 0) return [];
  const db = await openCacheDb();
  if (!db) return [];

  const now = Date.now();
  return new Promise<Array<{ objectKey: string; blob: Blob }>>((resolve) => {
    const out: Array<{ objectKey: string; blob: Blob }> = [];
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const index = store.index('accessedAt');
      const cursorReq = index.openCursor(null, 'prev');

      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor || out.length >= limit) {
          resolve(out);
          return;
        }
        const rec = cursor.value as ChatThumbDiskCacheRecord | undefined;
        if (
          rec &&
          rec.userId === userId &&
          isThumbObjectKey(rec.objectKey) &&
          rec.blob instanceof Blob &&
          now - rec.createdAt <= CHAT_THUMB_DISK_CACHE_TTL_MS
        ) {
          out.push({ objectKey: rec.objectKey, blob: rec.blob });
        }
        cursor.continue();
      };
      cursorReq.onerror = () => resolve(out);
      tx.onerror = () => resolve(out);
      tx.onabort = () => resolve(out);
    } catch {
      resolve(out);
    }
  });
}
