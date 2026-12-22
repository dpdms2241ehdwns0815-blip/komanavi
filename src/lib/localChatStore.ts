/**
 * Commercial-app-grade Local Chat Persistence Store (IndexedDB + Sync Hot Cache)
 *
 * Mirrors LINE / KakaoTalk / Telegram local-first chat storage:
 * - Instant 0ms first-paint hydration from a compact synchronous hot cache (`localJsonCache` / localStorage)
 * - High-capacity deep message history (up to 300 messages/room) persisted in IndexedDB
 *   so large chat histories never collide with the ~5MB localStorage quota
 * - Account-scoped isolation (`scopeId`) with full wipe on logout / session expiry / account deletion
 */

import type { CampusGroupRoom, CampusOpenChatMessage } from '@/lib/campusGroups';
import {
  invalidateCachedStoragePrefix,
  readCachedJson,
  removeCachedStorageKey,
  writeCachedJson,
} from '@/lib/localJsonCache';
import type { DmThread, KomaThread } from '@/types/komanavi';
import { mergeCachedMessageList, mergeCachedThreadCollections } from '@/lib/localChatMerge';
export { mergeCachedMessageList, mergeCachedThreadCollections };

export const LOCAL_CHAT_DB_NAME = 'komanavi_local_chat_store_v1';
const LOCAL_CHAT_DB_VERSION = 1;
const HOT_CACHE_PREFIX = 'komanavi_chat_hot_v1_';

const STORE_DM_THREADS = 'dm_threads';
const STORE_KOMA_THREADS = 'koma_threads';
const STORE_GROUP_ROOMS = 'group_rooms';
const STORE_GROUP_MESSAGES = 'group_messages';

const MAX_IDB_MESSAGES_PER_ROOM = 2000;
const MAX_HOT_MESSAGES_PER_THREAD = 40;
const MAX_HOT_GROUP_MESSAGES = 60;
const MAX_HOT_GROUP_ROOMS = 80;

interface StoredRecord<T> {
  key: string;
  updatedAt: number;
  payload: T;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function sanitizeScope(scopeId?: string | null): string {
  const clean = String(scopeId ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return clean || 'guest';
}

function sanitizePart(value?: string | null): string {
  return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_') || 'default';
}

function dmHotKey(scopeId?: string | null): string {
  return `${HOT_CACHE_PREFIX}dm_${sanitizeScope(scopeId)}`;
}

function komaHotKey(scopeId?: string | null): string {
  return `${HOT_CACHE_PREFIX}koma_${sanitizeScope(scopeId)}`;
}

function groupRoomsHotKey(scopeId: string | null | undefined, uni: string): string {
  return `${HOT_CACHE_PREFIX}groups_${sanitizeScope(scopeId)}_${sanitizePart(uni)}`;
}

function groupMsgsHotKey(scopeId: string | null | undefined, groupId: string): string {
  return `${HOT_CACHE_PREFIX}gmsg_${sanitizeScope(scopeId)}_${sanitizePart(groupId)}`;
}

function groupRoomsIdbKey(scopeId: string | null | undefined, uni: string): string {
  return `${sanitizeScope(scopeId)}::${sanitizePart(uni)}`;
}

function groupMsgsIdbKey(scopeId: string | null | undefined, groupId: string): string {
  return `${sanitizeScope(scopeId)}::${groupId.trim()}`;
}

export function openLocalChatDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(LOCAL_CHAT_DB_NAME, LOCAL_CHAT_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_DM_THREADS)) {
          db.createObjectStore(STORE_DM_THREADS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_KOMA_THREADS)) {
          db.createObjectStore(STORE_KOMA_THREADS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_GROUP_ROOMS)) {
          db.createObjectStore(STORE_GROUP_ROOMS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_GROUP_MESSAGES)) {
          db.createObjectStore(STORE_GROUP_MESSAGES, { keyPath: 'key' });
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
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  const db = await openLocalChatDb();
  if (!db) return null;
  return new Promise<T | null>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => {
        const rec = req.result as StoredRecord<T> | undefined;
        resolve(rec ? rec.payload : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut<T>(storeName: string, key: string, payload: T): Promise<void> {
  const db = await openLocalChatDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put({
        key,
        updatedAt: Date.now(),
        payload,
      } satisfies StoredRecord<T>);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

const pendingIdbPuts = new Map<string, { storeName: string; key: string; payload: unknown; timer: ReturnType<typeof setTimeout> | null }>();
let idbLifecycleBound = false;

function flushPendingIdbPuts(): void {
  if (pendingIdbPuts.size === 0) return;
  const entries = Array.from(pendingIdbPuts.values());
  pendingIdbPuts.clear();
  for (const entry of entries) {
    if (entry.timer !== null) clearTimeout(entry.timer);
    void idbPut(entry.storeName, entry.key, entry.payload);
  }
}

function scheduleIdbPut<T>(storeName: string, key: string, payload: T, debounceMs = 450): void {
  if (typeof window === 'undefined') {
    void idbPut(storeName, key, payload);
    return;
  }
  if (!idbLifecycleBound) {
    idbLifecycleBound = true;
    window.addEventListener('pagehide', flushPendingIdbPuts);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flushPendingIdbPuts();
      });
    }
  }
  const compositeKey = `${storeName}::${key}`;
  const existing = pendingIdbPuts.get(compositeKey);
  if (existing?.timer !== null && existing?.timer !== undefined) {
    clearTimeout(existing.timer);
  }
  const timer = setTimeout(() => {
    pendingIdbPuts.delete(compositeKey);
    void idbPut(storeName, key, payload);
  }, debounceMs);
  pendingIdbPuts.set(compositeKey, { storeName, key, payload, timer });
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openLocalChatDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

function compactDmThreadsForHotCache(threads: readonly DmThread[]): DmThread[] {
  return threads.map((t) => ({
    ...t,
    messages:
      t.messages.length > MAX_HOT_MESSAGES_PER_THREAD
        ? t.messages.slice(-MAX_HOT_MESSAGES_PER_THREAD)
        : t.messages,
  }));
}

function compactKomaThreadsForHotCache(threads: readonly KomaThread[]): KomaThread[] {
  return threads.map((t) => ({
    ...t,
    messages:
      t.messages.length > MAX_HOT_MESSAGES_PER_THREAD
        ? t.messages.slice(-MAX_HOT_MESSAGES_PER_THREAD)
        : t.messages,
  }));
}

function compactGroupRoomsForHotCache(rooms: readonly CampusGroupRoom[]): CampusGroupRoom[] {
  return rooms.slice(0, MAX_HOT_GROUP_ROOMS).map((r) => ({
    ...r,
    messages: r.messages.length > 3 ? r.messages.slice(-3) : r.messages,
  }));
}

// ── DM Threads ─────────────────────────────────────────────────────────────

export function readCachedDmThreadsSync(scopeId?: string | null): DmThread[] {
  const raw = readCachedJson<DmThread[]>(dmHotKey(scopeId), []);
  return Array.isArray(raw) ? raw : [];
}

export async function loadCachedDmThreads(scopeId?: string | null): Promise<DmThread[]> {
  const idb = await idbGet<DmThread[]>(STORE_DM_THREADS, sanitizeScope(scopeId));
  if (Array.isArray(idb) && idb.length > 0) return idb;
  return readCachedDmThreadsSync(scopeId);
}

export function saveCachedDmThreads(scopeId: string | null | undefined, threads: readonly DmThread[]): void {
  const trimmed = threads.map((t) => ({
    ...t,
    messages:
      t.messages.length > MAX_IDB_MESSAGES_PER_ROOM
        ? t.messages.slice(-MAX_IDB_MESSAGES_PER_ROOM)
        : t.messages,
  }));
  writeCachedJson(dmHotKey(scopeId), compactDmThreadsForHotCache(trimmed), { debounceMs: 250 });
  scheduleIdbPut(STORE_DM_THREADS, sanitizeScope(scopeId), trimmed, 500);
}

// ── KomaTomo 1:1 Threads ───────────────────────────────────────────────────

export function readCachedKomaThreadsSync(scopeId?: string | null): KomaThread[] {
  const raw = readCachedJson<KomaThread[]>(komaHotKey(scopeId), []);
  return Array.isArray(raw) ? raw : [];
}

export async function loadCachedKomaThreads(scopeId?: string | null): Promise<KomaThread[]> {
  const idb = await idbGet<KomaThread[]>(STORE_KOMA_THREADS, sanitizeScope(scopeId));
  if (Array.isArray(idb) && idb.length > 0) return idb;
  return readCachedKomaThreadsSync(scopeId);
}

export function saveCachedKomaThreads(scopeId: string | null | undefined, threads: readonly KomaThread[]): void {
  const trimmed = threads.map((t) => ({
    ...t,
    messages:
      t.messages.length > MAX_IDB_MESSAGES_PER_ROOM
        ? t.messages.slice(-MAX_IDB_MESSAGES_PER_ROOM)
        : t.messages,
  }));
  writeCachedJson(komaHotKey(scopeId), compactKomaThreadsForHotCache(trimmed), { debounceMs: 250 });
  scheduleIdbPut(STORE_KOMA_THREADS, sanitizeScope(scopeId), trimmed, 500);
}

// ── Group OpenChat Rooms & Per-Room Messages ──────────────────────────────

export function readCachedGroupRoomsSync(scopeId: string | null | undefined, uni: string): CampusGroupRoom[] {
  const raw = readCachedJson<CampusGroupRoom[]>(groupRoomsHotKey(scopeId, uni), []);
  return Array.isArray(raw) ? raw : [];
}

export async function loadCachedGroupRooms(
  scopeId: string | null | undefined,
  uni: string
): Promise<CampusGroupRoom[]> {
  const idb = await idbGet<CampusGroupRoom[]>(STORE_GROUP_ROOMS, groupRoomsIdbKey(scopeId, uni));
  if (Array.isArray(idb) && idb.length > 0) return idb;
  return readCachedGroupRoomsSync(scopeId, uni);
}

export function saveCachedGroupRooms(
  scopeId: string | null | undefined,
  uni: string,
  rooms: readonly CampusGroupRoom[]
): void {
  const safe = rooms.slice(0, MAX_HOT_GROUP_ROOMS);
  writeCachedJson(groupRoomsHotKey(scopeId, uni), compactGroupRoomsForHotCache(safe), { debounceMs: 120 });
  void idbPut(STORE_GROUP_ROOMS, groupRoomsIdbKey(scopeId, uni), safe);
}

export function readCachedGroupMessagesSync(
  scopeId: string | null | undefined,
  groupId: string
): CampusOpenChatMessage[] {
  if (!groupId) return [];
  const raw = readCachedJson<CampusOpenChatMessage[]>(groupMsgsHotKey(scopeId, groupId), []);
  return Array.isArray(raw) ? raw : [];
}

export async function loadCachedGroupMessages(
  scopeId: string | null | undefined,
  groupId: string
): Promise<CampusOpenChatMessage[]> {
  if (!groupId) return [];
  const idb = await idbGet<CampusOpenChatMessage[]>(STORE_GROUP_MESSAGES, groupMsgsIdbKey(scopeId, groupId));
  if (Array.isArray(idb) && idb.length > 0) return idb;
  return readCachedGroupMessagesSync(scopeId, groupId);
}

export function saveCachedGroupMessages(
  scopeId: string | null | undefined,
  groupId: string,
  messages: readonly CampusOpenChatMessage[]
): void {
  if (!groupId) return;
  const trimmed =
    messages.length > MAX_IDB_MESSAGES_PER_ROOM
      ? messages.slice(-MAX_IDB_MESSAGES_PER_ROOM)
      : [...messages];
  const hot =
    trimmed.length > MAX_HOT_GROUP_MESSAGES
      ? trimmed.slice(-MAX_HOT_GROUP_MESSAGES)
      : trimmed;
  writeCachedJson(groupMsgsHotKey(scopeId, groupId), hot, { debounceMs: 200 });
  scheduleIdbPut(STORE_GROUP_MESSAGES, groupMsgsIdbKey(scopeId, groupId), trimmed, 450);
}

export function removeCachedGroupRoom(
  scopeId: string | null | undefined,
  uni: string,
  groupId: string
): void {
  if (!groupId) return;
  removeCachedStorageKey(groupMsgsHotKey(scopeId, groupId));
  void idbDelete(STORE_GROUP_MESSAGES, groupMsgsIdbKey(scopeId, groupId));
  const currentRooms = readCachedGroupRoomsSync(scopeId, uni);
  if (currentRooms.some((r) => r.id === groupId)) {
    saveCachedGroupRooms(
      scopeId,
      uni,
      currentRooms.filter((r) => r.id !== groupId)
    );
  }
}

// ── Account Exit Cleanup ───────────────────────────────────────────────────

export interface LocalChatBackupPayload {
  version: 1;
  exportedAt: string;
  dmThreads: DmThread[];
  komaThreads: KomaThread[];
}

export async function exportLocalChatBackup(scopeId?: string | null): Promise<LocalChatBackupPayload> {
  const [dmThreads, komaThreads] = await Promise.all([
    loadCachedDmThreads(scopeId),
    loadCachedKomaThreads(scopeId),
  ]);
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    dmThreads,
    komaThreads,
  };
}

export async function importLocalChatBackup(
  scopeId: string | null | undefined,
  raw: LocalChatBackupPayload | string
): Promise<{ dmCount: number; komaCount: number }> {
  let parsed: unknown;
  try {
    parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return { dmCount: 0, komaCount: 0 };
  }
  if (!parsed || typeof parsed !== 'object') return { dmCount: 0, komaCount: 0 };
  const record = parsed as Partial<LocalChatBackupPayload>;
  const incomingDms = Array.isArray(record.dmThreads) ? record.dmThreads : [];
  const incomingKoma = Array.isArray(record.komaThreads) ? record.komaThreads : [];
  const [existingDms, existingKoma] = await Promise.all([
    loadCachedDmThreads(scopeId),
    loadCachedKomaThreads(scopeId),
  ]);
  const mergedDms = mergeCachedThreadCollections(incomingDms, existingDms);
  const mergedKoma = mergeCachedThreadCollections(incomingKoma, existingKoma);
  if (mergedDms.length > 0) saveCachedDmThreads(scopeId, mergedDms);
  if (mergedKoma.length > 0) saveCachedKomaThreads(scopeId, mergedKoma);
  return { dmCount: mergedDms.length, komaCount: mergedKoma.length };
}

export function clearLocalChatHotCache(): void {
  invalidateCachedStoragePrefix(HOT_CACHE_PREFIX);
  if (typeof window === 'undefined') return;
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(HOT_CACHE_PREFIX)) {
        window.localStorage.removeItem(k);
      }
    }
  } catch {
    // Ignore storage cleanup errors
  }
}

export async function clearLocalChatStore(): Promise<void> {
  clearLocalChatHotCache();
  if (dbPromise) {
    try {
      const db = await dbPromise;
      db?.close();
    } catch {
      // Ignore close errors
    }
    dbPromise = null;
  }
  if (typeof indexedDB === 'undefined') return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = typeof setTimeout !== 'undefined' ? setTimeout(finish, 500) : null;
    try {
      const req = indexedDB.deleteDatabase(LOCAL_CHAT_DB_NAME);
      req.onsuccess = () => {
        if (timer) clearTimeout(timer);
        finish();
      };
      req.onerror = () => {
        if (timer) clearTimeout(timer);
        finish();
      };
      req.onblocked = () => {
        if (timer) clearTimeout(timer);
        finish();
      };
    } catch {
      if (timer) clearTimeout(timer);
      finish();
    }
  });
}
