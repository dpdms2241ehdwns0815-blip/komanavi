/**
 * Lightweight in-memory read/write cache for JSON localStorage entries.
 * Eliminates redundant synchronous localStorage.getItem + JSON.parse calls during renders
 * while supporting optional debounced writes with pagehide/visibilitychange flush.
 */

interface PendingWrite {
  serialized: string;
  timer: ReturnType<typeof setTimeout> | null;
}

const MISSING_KEY_SENTINEL = Symbol('komanavi_missing_storage_key');
const memoryCache = new Map<string, unknown>();
const pendingWrites = new Map<string, PendingWrite>();
let lifecycleBound = false;

function flushAllPendingWrites(): void {
  if (typeof window === 'undefined') return;
  for (const [key, entry] of pendingWrites.entries()) {
    if (entry.timer !== null) {
      clearTimeout(entry.timer);
    }
    try {
      window.localStorage.setItem(key, entry.serialized);
    } catch {
      // Ignore storage quota errors
    }
  }
  pendingWrites.clear();
}

function ensureLifecycleListeners(): void {
  if (lifecycleBound || typeof window === 'undefined') return;
  lifecycleBound = true;
  window.addEventListener('pagehide', flushAllPendingWrites);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushAllPendingWrites();
    });
  }
  window.addEventListener('storage', (ev) => {
    if (ev.key === null) {
      memoryCache.clear();
    } else {
      memoryCache.delete(ev.key);
    }
  });
}

function scheduleSerializedWrite(
  key: string,
  serialized: string,
  debounceMs = 0
): void {
  if (typeof window === 'undefined') return;
  ensureLifecycleListeners();
  const existing = pendingWrites.get(key);
  if (existing?.timer) {
    clearTimeout(existing.timer);
  }

  if (debounceMs <= 0) {
    pendingWrites.delete(key);
    try {
      window.localStorage.setItem(key, serialized);
    } catch {
      // Ignore storage quota errors
    }
    return;
  }

  const timer = setTimeout(() => {
    pendingWrites.delete(key);
    try {
      window.localStorage.setItem(key, serialized);
    } catch {
      // Ignore storage quota errors
    }
  }, debounceMs);
  pendingWrites.set(key, { serialized, timer });
}

function resolveCompatibleCachedValue<T>(value: unknown, fallback: T): T {
  if (value === MISSING_KEY_SENTINEL) {
    return fallback;
  }
  if (fallback === null || fallback === undefined) {
    return value as T;
  }
  if (value === null || value === undefined) {
    return fallback;
  }
  if (Array.isArray(fallback)) {
    return (Array.isArray(value) ? value : fallback) as T;
  }
  if (typeof fallback === 'object') {
    return (typeof value === 'object' && !Array.isArray(value) ? value : fallback) as T;
  }
  return value as T;
}

export function readCachedJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  ensureLifecycleListeners();
  if (memoryCache.has(key)) {
    return resolveCompatibleCachedValue(memoryCache.get(key), fallback);
  }
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      memoryCache.set(key, MISSING_KEY_SENTINEL);
      return fallback;
    }
    const parsed = resolveCompatibleCachedValue(JSON.parse(raw), fallback);
    memoryCache.set(key, parsed === undefined ? MISSING_KEY_SENTINEL : parsed);
    return parsed;
  } catch {
    memoryCache.set(key, MISSING_KEY_SENTINEL);
    return fallback;
  }
}

export function writeCachedJson<T>(
  key: string,
  value: T,
  options?: { debounceMs?: number }
): void {
  if (typeof window === 'undefined') return;
  ensureLifecycleListeners();
  memoryCache.set(key, value);

  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return;
  }

  scheduleSerializedWrite(key, serialized, options?.debounceMs ?? 0);
}

/**
 * In-memory cached raw string read for drafts/tokens/flags without JSON parsing.
 */
export function readCachedString(key: string, fallback = ''): string {
  if (typeof window === 'undefined') return fallback;
  ensureLifecycleListeners();
  if (memoryCache.has(key)) {
    const cached = memoryCache.get(key);
    return typeof cached === 'string' ? cached : fallback;
  }
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) {
      memoryCache.set(key, MISSING_KEY_SENTINEL);
      return fallback;
    }
    memoryCache.set(key, raw);
    return raw;
  } catch {
    memoryCache.set(key, MISSING_KEY_SENTINEL);
    return fallback;
  }
}

/**
 * In-memory cached raw string write with optional debounce and pagehide/visibilitychange flush.
 */
export function writeCachedString(
  key: string,
  value: string,
  options?: { debounceMs?: number }
): void {
  if (typeof window === 'undefined') return;
  ensureLifecycleListeners();
  memoryCache.set(key, value);
  scheduleSerializedWrite(key, value, options?.debounceMs ?? 0);
}

export function removeCachedStorageKey(key: string): void {
  memoryCache.delete(key);
  const existing = pendingWrites.get(key);
  if (existing?.timer) clearTimeout(existing.timer);
  pendingWrites.delete(key);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage removal errors
  }
}

export function invalidateCachedStoragePrefix(prefix: string): void {
  for (const k of Array.from(memoryCache.keys())) {
    if (k.startsWith(prefix)) memoryCache.delete(k);
  }
  for (const [k, entry] of Array.from(pendingWrites.entries())) {
    if (k.startsWith(prefix)) {
      if (entry.timer) clearTimeout(entry.timer);
      pendingWrites.delete(k);
    }
  }
}

export function flushCachedStorageWrites(): void {
  flushAllPendingWrites();
}

export function resetLocalJsonCacheForTests(): void {
  for (const entry of pendingWrites.values()) {
    if (entry.timer) clearTimeout(entry.timer);
  }
  pendingWrites.clear();
  memoryCache.clear();
}
