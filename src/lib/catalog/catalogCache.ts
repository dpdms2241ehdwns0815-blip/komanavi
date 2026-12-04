/**
 * Phase A2: R2 Static Catalog Manifest Sync + IndexedDB Offline Cache (`komanavi_catalog_v2`)
 *
 * - Manifest-first SHA-256 delta check against `NEXT_PUBLIC_R2_PUBLIC_CATALOG_URL/catalog/manifest.json`
 * - Zero-Egress static JSON / gzipped JSON (`.json.gz`) streaming with `DecompressionStream('gzip')`
 * - IndexedDB Stale-While-Revalidate (instant offline cold start + background delta sync)
 * - Automatic non-destructive fallback to local `/data/universities/{uniId}.json`
 * - Strictly isolates per-university records & NEVER touches `R2_BUCKET_RAW`
 */

export interface CatalogManifestUniEntry {
  id: string;
  name?: string;
  sha256: string;
  url: string;
  courseCount?: number;
  updatedAt?: string;
  gzipped?: boolean;
}

export interface CatalogManifest {
  schemaVersion?: string;
  updatedAt?: string;
  universities: Record<string, CatalogManifestUniEntry>;
}

export interface CachedUniversityCatalog<TCourse = Record<string, unknown>> {
  uniId: string;
  universityName: string;
  sha256: string;
  etag?: string;
  updatedAt: string;
  fetchedAt: number;
  source: 'r2-static' | 'local-static';
  courses: TCourse[];
  professors?: Array<{ name: string; faculty: string; specialty?: string }>;
  campuses?: Array<{ code?: string; name: string; station?: string; lat?: number; lng?: number }>;
  uniRule?: Record<string, unknown> | null;
}

export interface CatalogStoreBackend {
  get(uniId: string): Promise<CachedUniversityCatalog | null>;
  set(record: CachedUniversityCatalog): Promise<void>;
  delete(uniId: string): Promise<void>;
}

export type CatalogSyncDecision = 'skip-unchanged' | 'fetch-r2' | 'fallback-local';

export function decideCatalogSyncAction(params: {
  cached: Pick<CachedUniversityCatalog, 'sha256'> | null;
  manifestEntry: CatalogManifestUniEntry | null;
}): CatalogSyncDecision {
  if (!params.manifestEntry || !params.manifestEntry.url) {
    return 'fallback-local';
  }
  if (
    params.cached &&
    params.cached.sha256 &&
    params.manifestEntry.sha256 &&
    params.cached.sha256 === params.manifestEntry.sha256
  ) {
    return 'skip-unchanged';
  }
  return 'fetch-r2';
}

export function resolveCatalogUrl(baseUrl: string, entryUrl: string): string {
  if (/^https?:\/\//i.test(entryUrl)) return entryUrl;
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const cleanPath = entryUrl.replace(/^\/+/, '');
  return `${cleanBase}/${cleanPath}`;
}

/**
 * Decodes either plain JSON or gzip-compressed JSON (`.json.gz` or `Content-Encoding: gzip` / magic bytes `1f 8b`).
 */
export async function parseMaybeGzipJson<T>(resp: Response): Promise<T> {
  const buf = await resp.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const isGzipMagic = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

  if (isGzipMagic && typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('gzip');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    const text = await new Response(stream).text();
    return JSON.parse(text) as T;
  }

  const text = new TextDecoder('utf-8').decode(bytes);
  return JSON.parse(text) as T;
}

// =============================================================================
// IndexedDB Persistent Backend (`komanavi_catalog_v2`)
// =============================================================================
const IDB_NAME = 'komanavi_catalog_v2';
const IDB_VERSION = 1;
const IDB_STORE = 'universities';

function openCatalogIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'uniId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function createIndexedDbCatalogBackend(): CatalogStoreBackend {
  return {
    async get(uniId) {
      const db = await openCatalogIdb();
      if (!db) return null;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const req = tx.objectStore(IDB_STORE).get(uniId);
          req.onsuccess = () => resolve((req.result as CachedUniversityCatalog) ?? null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    },
    async set(record) {
      const db = await openCatalogIdb();
      if (!db) return;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).put(record);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
    },
    async delete(uniId) {
      const db = await openCatalogIdb();
      if (!db) return;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).delete(uniId);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
    },
  };
}

export interface SyncCatalogResult<TCourse = Record<string, unknown>> {
  status: 'cache-hit-unchanged' | 'r2-updated' | 'cache-offline-fallback' | 'not-configured';
  record: CachedUniversityCatalog<TCourse> | null;
}

/**
 * Performs SHA-256 delta sync against R2 public catalog (`NEXT_PUBLIC_R2_PUBLIC_CATALOG_URL`).
 * - Immediately checks IndexedDB cache
 * - Fetches `catalog/manifest.json` -> skips download if `sha256` matches!
 * - Downloads & decompresses updated `.json` / `.json.gz` into IndexedDB if changed
 * - Gracefully returns cached IndexedDB data when offline or R2 unreachable
 */
export async function syncUniversityCatalogFromR2<TCourse = Record<string, unknown>>(params: {
  uniId: string;
  universityName: string;
  r2CatalogBaseUrl?: string;
  backend?: CatalogStoreBackend;
  fetcher?: typeof fetch;
}): Promise<SyncCatalogResult<TCourse>> {
  const baseUrl = (
    params.r2CatalogBaseUrl ??
    (typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_R2_PUBLIC_CATALOG_URL : '') ??
    ''
  ).replace(/\/+$/, '');
  const backend = params.backend ?? createIndexedDbCatalogBackend();
  const fetcher = params.fetcher ?? fetch;

  const cached = (await backend.get(params.uniId)) as CachedUniversityCatalog<TCourse> | null;

  if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
    return cached
      ? { status: 'cache-offline-fallback', record: cached }
      : { status: 'not-configured', record: null };
  }

  try {
    const manifestResp = await fetcher(`${baseUrl}/catalog/manifest.json`, {
      method: 'GET',
      cache: 'no-cache',
    });
    if (!manifestResp.ok) {
      return { status: 'cache-offline-fallback', record: cached };
    }
    const manifest = (await manifestResp.json()) as CatalogManifest;
    const entry =
      manifest.universities?.[params.uniId] ??
      manifest.universities?.[params.universityName] ??
      null;

    const decision = decideCatalogSyncAction({ cached, manifestEntry: entry });
    if (decision === 'skip-unchanged' && cached) {
      return { status: 'cache-hit-unchanged', record: cached };
    }
    if (decision === 'fallback-local' || !entry) {
      return { status: 'cache-offline-fallback', record: cached };
    }

    const catalogUrl = resolveCatalogUrl(baseUrl, entry.url);
    const headers: Record<string, string> = {};
    if (cached?.etag) headers['If-None-Match'] = cached.etag;

    const dataResp = await fetcher(catalogUrl, { method: 'GET', headers });
    if (dataResp.status === 304 && cached) {
      return { status: 'cache-hit-unchanged', record: cached };
    }
    if (!dataResp.ok) {
      return { status: 'cache-offline-fallback', record: cached };
    }

    const payload = await parseMaybeGzipJson<{
      updatedAt?: string;
      courses?: TCourse[];
      professors?: CachedUniversityCatalog['professors'];
      campuses?: CachedUniversityCatalog['campuses'];
      universityRules?: Record<string, Record<string, unknown>>;
    }>(dataResp);

    const courses = Array.isArray(payload.courses) ? payload.courses : [];
    const nextRecord: CachedUniversityCatalog<TCourse> = {
      uniId: params.uniId,
      universityName: params.universityName,
      sha256: entry.sha256,
      etag: dataResp.headers.get('ETag') ?? undefined,
      updatedAt: payload.updatedAt ?? entry.updatedAt ?? new Date().toISOString(),
      fetchedAt: Date.now(),
      source: 'r2-static',
      courses,
      professors: Array.isArray(payload.professors) ? payload.professors : undefined,
      campuses: Array.isArray(payload.campuses) ? payload.campuses : undefined,
      uniRule: payload.universityRules?.[params.universityName] ?? null,
    };

    await backend.set(nextRecord as CachedUniversityCatalog);
    return { status: 'r2-updated', record: nextRecord };
  } catch {
    return { status: 'cache-offline-fallback', record: cached };
  }
}

export async function saveLocalCatalogSnapshotToCache<TCourse = Record<string, unknown>>(params: {
  uniId: string;
  universityName: string;
  updatedAt: string;
  courses: TCourse[];
  professors?: CachedUniversityCatalog['professors'];
  campuses?: CachedUniversityCatalog['campuses'];
  uniRule?: Record<string, unknown> | null;
  backend?: CatalogStoreBackend;
}): Promise<void> {
  const backend = params.backend ?? createIndexedDbCatalogBackend();
  const sha = `local:${params.updatedAt}:${params.courses.length}`;
  await backend.set({
    uniId: params.uniId,
    universityName: params.universityName,
    sha256: sha,
    updatedAt: params.updatedAt,
    fetchedAt: Date.now(),
    source: 'local-static',
    courses: params.courses as Record<string, unknown>[],
    professors: params.professors,
    campuses: params.campuses,
    uniRule: params.uniRule ?? null,
  });
}
