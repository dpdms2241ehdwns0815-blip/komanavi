/**
 * Phase A2: R2 Static Catalog Manifest Sync + IndexedDB Offline Cache (`komanavi_catalog_v2`)
 *
 * - Manifest-first SHA-256 delta check against `NEXT_PUBLIC_R2_PUBLIC_CATALOG_URL/catalog/manifest.json`
 * - Zero-Egress static JSON / gzipped JSON (`.json.gz`) streaming with `DecompressionStream('gzip')`
 * - IndexedDB Stale-While-Revalidate (instant offline cold start + background delta sync)
 * - Automatic non-destructive fallback to local `/data/universities/{uniId}.json`
 * - Strictly isolates per-university records & NEVER touches `R2_BUCKET_RAW`
 */

import universityManifest from '../../../data/univ_v2_55_manifest.json' with { type: 'json' };
import type { CourseCatalogItem } from '../../data/courseCatalog';

const blockedIds = new Set(universityManifest.permanently_excluded_univs);
const catalogUniversities = universityManifest.universities.filter(
  (u) => !blockedIds.has(u.id) && !blockedIds.has(u.db_id)
);

export interface CatalogManifestUniEntry {
  id: string;
  name?: string;
  sha256: string;
  url?: string;
  file?: string;
  courseCount?: number;
  count?: number;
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
  academicYear?: number;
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
  get(uniId: string, academicYear?: number): Promise<CachedUniversityCatalog | null>;
  set(record: CachedUniversityCatalog): Promise<void>;
  delete(uniId: string, academicYear?: number): Promise<void>;
}

export type CatalogSyncDecision = 'skip-unchanged' | 'fetch-r2' | 'fallback-local';

export function decideCatalogSyncAction(params: {
  cached: Pick<CachedUniversityCatalog, 'sha256'> | null;
  manifestEntry: CatalogManifestUniEntry | null;
}): CatalogSyncDecision {
  if (!params.manifestEntry || !(params.manifestEntry.file || params.manifestEntry.url)) {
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

/** The academic year changes for the March catalogue release in Japan (or follows NEXT_PUBLIC_CURRENT_SEMESTER). */
export function getCatalogAcademicYear(now?: Date): number {
  if (!now) {
    const envRaw = (typeof process !== 'undefined' ? process.env?.NEXT_PUBLIC_CURRENT_SEMESTER : '') ?? '';
    const match = /^(\d{4})\b/.exec(envRaw.trim());
    if (match) return Number(match[1]);
  }
  const ref = now ?? new Date();
  const jst = new Date(ref.getTime() + 9 * 60 * 60 * 1000);
  return jst.getUTCFullYear() - (jst.getUTCMonth() < 2 ? 1 : 0);
}

function toPublicCatalogCourse(
  value: unknown,
  university: (typeof catalogUniversities)[number],
  academicYear?: number
): CourseCatalogItem | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const rowYear = row.academicYear ?? row.academic_year;
  if (academicYear !== undefined && rowYear != null && !String(rowYear).startsWith(String(academicYear))) return null;
  const code = row.code ?? row.courseCode;
  if (typeof code !== 'string' || !code.trim() || typeof row.title !== 'string' || !row.title.trim()) return null;
  if (row.university_id != null && row.university_id !== university.db_id && row.university_id !== university.id) return null;
  if (row.universityId != null && row.universityId !== university.db_id && row.universityId !== university.id) return null;
  if (row.universityName != null && row.universityName !== university.name) return null;

  const schedule = /^([月火水木金土])\s*([1-7])(?:限)?$/.exec(String(row.day_period ?? ''));
  const day = schedule ? '月火水木金土'.indexOf(schedule[1]) : row.day;
  const period = schedule ? Number(schedule[2]) : row.period;
  const professor = typeof row.professor === 'string' ? row.professor : '担当教員未設定';
  const syllabus = row.syllabus_url ?? row.syllabusUrl;
  const tags = row.ai_summary_tags ?? row.tags;
  const rawFaculty = row.faculty_name ?? row.facultyName ?? row.faculty ?? row.department ?? row.school;
  const facultyName = typeof rawFaculty === 'string' && rawFaculty.trim() ? rawFaculty.trim() : undefined;
  const rawEval = row.eval_breakdown ?? row.evalBreakdown;
  const rawExam = row.exam_info ?? row.examInfo;
  const rawAttendance = row.attendance_policy ?? row.attendancePolicy;
  const rawSummaryJp =
    typeof row.summary_jp === 'string'
      ? row.summary_jp
      : row.summary && typeof row.summary === 'object' && typeof (row.summary as { jp?: unknown }).jp === 'string'
        ? ((row.summary as { jp: string }).jp)
        : '';
  return {
    id: typeof row.id === 'string' ? row.id : undefined,
    universityId: university.db_id,
    universityName: university.name,
    facultyName,
    academicYear: academicYear === undefined ? undefined : String(academicYear),
    courseCode: code,
    title: row.title,
    professor,
    day: typeof day === 'number' && Number.isInteger(day) && day >= 0 && day <= 5 ? day : -1,
    period: typeof period === 'number' && Number.isInteger(period) && period >= 1 && period <= 7 ? period : 0,
    credits: typeof row.credits === 'number' && Number.isFinite(row.credits) ? row.credits : 0,
    campus: typeof row.campus === 'string' ? row.campus : '',
    room: typeof row.room === 'string' ? row.room : '',
    syllabusUrl: typeof syllabus === 'string' && /^https?:\/\//i.test(syllabus) ? syllabus : university.url,
    category: typeof row.category === 'string' && row.category.trim() ? (row.category.trim() as CourseCatalogItem['category']) : '専門選択',
    evalBreakdown: typeof rawEval === 'string' ? rawEval : '',
    examInfo: typeof rawExam === 'string' ? rawExam : '',
    tags: Array.isArray(tags) ? tags.filter((tag): tag is string => typeof tag === 'string') : [],
    summary: { jp: rawSummaryJp, en: '' },
    sampleReview: '',
    overallRating: typeof row.overall_rating === 'number' ? row.overall_rating : 0,
    easinessRating: typeof row.easiness_rating === 'number' ? row.easiness_rating : 0,
    fulfillmentRating: typeof row.fulfillment_rating === 'number' ? row.fulfillment_rating : 0,
    workloadRating: 0,
    attendancePolicy: typeof rawAttendance === 'string' ? rawAttendance : '',
    aiStudyTips: [],
    lastAiSyncedAt: '',
    copyrightSafeNotice: '公開シラバスの科目情報',
    userReviews: [],
  };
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
const IDB_NAME = 'komanavi_catalog_v3';
export function catalogCacheKey(uniId: string, academicYear = getCatalogAcademicYear()): string {
  return `${uniId}:${academicYear}`;
}
const IDB_VERSION = 1;
const IDB_STORE = 'universities';

let catalogDbPromise: Promise<IDBDatabase | null> | null = null;

function openCatalogIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (catalogDbPromise) return catalogDbPromise;
  catalogDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'cacheKey' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          catalogDbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        catalogDbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        catalogDbPromise = null;
        resolve(null);
      };
    } catch {
      catalogDbPromise = null;
      resolve(null);
    }
  });
  return catalogDbPromise;
}

/**
 * Closes any open `komanavi_catalog_v3` IndexedDB handle before logout/account-deletion
 * `indexedDB.deleteDatabase(...)` so database deletion never stalls in `onblocked`.
 */
export async function closeCatalogDb(): Promise<void> {
  const pending = catalogDbPromise;
  catalogDbPromise = null;
  if (!pending) return;
  try {
    const db = await pending;
    db?.close();
  } catch {
    // Ignore close errors during teardown
  }
}

export function createIndexedDbCatalogBackend(): CatalogStoreBackend {
  return {
    async get(uniId, academicYear) {
      const db = await openCatalogIdb();
      if (!db) return null;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const req = tx.objectStore(IDB_STORE).get(catalogCacheKey(uniId, academicYear));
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
          tx.objectStore(IDB_STORE).put({ ...record, cacheKey: catalogCacheKey(record.uniId, record.academicYear) });
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
    },
    async delete(uniId, academicYear) {
      const db = await openCatalogIdb();
      if (!db) return;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).delete(catalogCacheKey(uniId, academicYear));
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
  academicYear?: number;
  universityName: string;
  r2CatalogBaseUrl?: string;
  backend?: CatalogStoreBackend;
  fetcher?: typeof fetch;
}): Promise<SyncCatalogResult<TCourse>> {
  const university = catalogUniversities.find((u) => u.db_id === params.uniId || u.id === params.uniId);
  if (!university || university.name !== params.universityName) return { status: 'not-configured', record: null };
  const baseUrl = (
    params.r2CatalogBaseUrl ??
    (typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_R2_PUBLIC_CATALOG_URL : '') ??
    ''
  ).replace(/\/+$/, '');
  const backend = params.backend ?? createIndexedDbCatalogBackend();
  const baseFetcher = params.fetcher ?? fetch;
  const fetcher: typeof fetch = params.fetcher
    ? baseFetcher
    : async (input, init) => {
        if (typeof AbortController !== 'function' || typeof setTimeout !== 'function' || init?.signal) {
          return baseFetcher(input, init);
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12_000);
        try {
          return await baseFetcher(input, { ...(init ?? {}), signal: controller.signal });
        } finally {
          clearTimeout(timer);
        }
      };

  const academicYear = params.academicYear ?? getCatalogAcademicYear();
  const stored = (await backend.get(university.db_id, academicYear)) as CachedUniversityCatalog<TCourse> | null;
  const cached = stored?.universityName === university.name && stored.academicYear === academicYear ? stored : null;

  if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
    return cached
      ? { status: 'cache-offline-fallback', record: cached }
      : { status: 'not-configured', record: null };
  }

  try {
    const fetchManifest = (path: string) => fetcher(`${baseUrl}/catalog/${path}`, { method: 'GET', cache: 'no-cache' });
    let manifestResp = await fetchManifest(params.academicYear ? `${params.academicYear}/manifest.json` : 'manifest.json');
    const versioned = Boolean(params.academicYear && manifestResp.ok);
    if (params.academicYear && [403, 404].includes(manifestResp.status)) {
      manifestResp = await fetchManifest('manifest.json');
    }
    if (!manifestResp.ok) {
      return { status: 'cache-offline-fallback', record: cached };
    }
    const manifest = (await manifestResp.json()) as CatalogManifest;
    const entry =
      manifest.universities?.[university.db_id] ??
      manifest.universities?.[university.id] ??
      manifest.universities?.[params.universityName] ??
      null;

    const entryPath = entry?.file || entry?.url || '';
    if (params.academicYear && !versioned && !entryPath.includes(`/catalog/${academicYear}/`) && !entryPath.startsWith(`catalog/${academicYear}/`)) {
      return { status: 'cache-offline-fallback', record: cached };
    }
    const decision = decideCatalogSyncAction({ cached, manifestEntry: entry });
    if (decision === 'skip-unchanged' && cached) {
      return { status: 'cache-hit-unchanged', record: cached };
    }
    if (decision === 'fallback-local' || !entry) {
      return { status: 'cache-offline-fallback', record: cached };
    }

    const catalogUrl = resolveCatalogUrl(baseUrl, (entry.file || entry.url)!);
    if (new URL(catalogUrl).origin !== new URL(baseUrl).origin) {
      return { status: 'cache-offline-fallback', record: cached };
    }
    const headers: Record<string, string> = {};
    if (cached?.etag) headers['If-None-Match'] = cached.etag;

    const dataResp = await fetcher(catalogUrl, { method: 'GET', headers });
    if (dataResp.status === 304 && cached) {
      return { status: 'cache-hit-unchanged', record: cached };
    }
    if (!dataResp.ok) {
      return { status: 'cache-offline-fallback', record: cached };
    }

    const payload = await parseMaybeGzipJson<unknown[] | {
      updatedAt?: string;
      courses?: unknown[];
      professors?: CachedUniversityCatalog['professors'];
      campuses?: CachedUniversityCatalog['campuses'];
      universityRules?: Record<string, Record<string, unknown>>;
    }>(dataResp);

    const details = Array.isArray(payload) ? undefined : payload;
    const records = Array.isArray(payload) ? payload : details?.courses;
    const courses = (Array.isArray(records) ? records : [])
      .map((row) => toPublicCatalogCourse(row, university, params.academicYear !== undefined ? academicYear : undefined))
      .filter((row) => row !== null) as TCourse[];
    if (!courses.length) return { status: 'cache-offline-fallback', record: cached };
    const nextRecord: CachedUniversityCatalog<TCourse> = {
      uniId: university.db_id,
      academicYear,
      universityName: params.universityName,
      sha256: entry.sha256,
      etag: dataResp.headers.get('ETag') ?? undefined,
      updatedAt: details?.updatedAt ?? entry.updatedAt ?? new Date().toISOString(),
      fetchedAt: Date.now(),
      source: 'r2-static',
      courses,
      professors: Array.isArray(details?.professors) ? details.professors : undefined,
      campuses: Array.isArray(details?.campuses) ? details.campuses : undefined,
      uniRule: details?.universityRules?.[params.universityName] ?? null,
    };

    await backend.set(nextRecord as CachedUniversityCatalog);
    return { status: 'r2-updated', record: nextRecord };
  } catch {
    return { status: 'cache-offline-fallback', record: cached };
  }
}

export async function saveLocalCatalogSnapshotToCache<TCourse = Record<string, unknown>>(params: {
  uniId: string;
  academicYear?: number;
  universityName: string;
  updatedAt: string;
  courses: TCourse[];
  professors?: CachedUniversityCatalog['professors'];
  campuses?: CachedUniversityCatalog['campuses'];
  uniRule?: Record<string, unknown> | null;
  backend?: CatalogStoreBackend;
}): Promise<void> {
  const backend = params.backend ?? createIndexedDbCatalogBackend();
  const academicYear = params.academicYear ?? getCatalogAcademicYear();
  const courses = params.courses.filter((value) => {
    if (!value || typeof value !== 'object') return false;
    const row = value as Record<string, unknown>;
    const year = row.academicYear ?? row.academic_year;
    return year == null || String(year).startsWith(String(academicYear));
  });
  if (!courses.length) return;
  const sha = `local:${params.updatedAt}:${courses.length}`;
  await backend.set({
    uniId: params.uniId,
    academicYear,
    universityName: params.universityName,
    sha256: sha,
    updatedAt: params.updatedAt,
    fetchedAt: Date.now(),
    source: 'local-static',
    courses: courses as Record<string, unknown>[],
    professors: params.professors,
    campuses: params.campuses,
    uniRule: params.uniRule ?? null,
  });
}
