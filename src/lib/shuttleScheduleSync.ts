import {
  applyRemoteShuttleOverrides,
  type ShuttleRemoteCatalogV1,
} from '@/lib/campusShuttleTimetable';
import { resolveCatalogUrl } from '@/lib/catalog/catalogCache';

const SHUTTLE_CACHE_STORAGE_KEY = 'kn.shuttleCatalog.v1';
const SHUTTLE_CATALOG_RELATIVE_PATH = 'catalog/shuttle_schedules_v1.json';
const SHUTTLE_CACHE_TTL_MS = 12 * 60 * 60 * 1000;

interface CachedShuttlePayload {
  fetchedAt: number;
  updatedAt: string;
  catalog: ShuttleRemoteCatalogV1;
}

let inFlightSync: Promise<number> | null = null;

function readCachedCatalogFromStorage(): CachedShuttlePayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SHUTTLE_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedShuttlePayload;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !parsed.catalog ||
      parsed.catalog.schemaVersion !== 1 ||
      typeof parsed.fetchedAt !== 'number'
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedCatalogToStorage(catalog: ShuttleRemoteCatalogV1): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: CachedShuttlePayload = {
      fetchedAt: Date.now(),
      updatedAt: catalog.updatedAt,
      catalog,
    };
    window.localStorage.setItem(SHUTTLE_CACHE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota / privacy mode errors
  }
}

/**
 * Hydrates cached monthly bus/shuttle timetable overrides synchronously, then refreshes
 * `catalog/shuttle_schedules_v1.json` from the public R2 CDN when the 12h TTL expires.
 */
export async function syncRemoteShuttleSchedules(options?: {
  force?: boolean;
  r2BaseUrl?: string;
}): Promise<number> {
  const cached = readCachedCatalogFromStorage();
  let appliedCount = 0;
  if (cached?.catalog) {
    appliedCount = applyRemoteShuttleOverrides(cached.catalog);
    if (!options?.force && Date.now() - cached.fetchedAt < SHUTTLE_CACHE_TTL_MS) {
      return appliedCount;
    }
  }

  const baseUrl = (
    options?.r2BaseUrl ??
    (typeof process !== 'undefined' ? process.env?.NEXT_PUBLIC_R2_PUBLIC_CATALOG_URL : '') ??
    ''
  ).trim();
  if (!baseUrl) return appliedCount;

  if (inFlightSync && !options?.force) return inFlightSync;

  const task = (async () => {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer =
      controller && typeof setTimeout === 'function'
        ? setTimeout(() => controller.abort(), 10_000)
        : undefined;
    try {
      const targetUrl = resolveCatalogUrl(baseUrl, SHUTTLE_CATALOG_RELATIVE_PATH);
      const res = await fetch(targetUrl, {
        cache: 'no-cache',
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!res.ok) return appliedCount;
      const data = (await res.json()) as ShuttleRemoteCatalogV1;
      if (!data || data.schemaVersion !== 1 || typeof data.routes !== 'object') {
        return appliedCount;
      }
      const nextCount = applyRemoteShuttleOverrides(data);
      writeCachedCatalogToStorage(data);
      return nextCount;
    } catch {
      return appliedCount;
    } finally {
      if (timer !== undefined && typeof clearTimeout === 'function') clearTimeout(timer);
      inFlightSync = null;
    }
  })();

  inFlightSync = task;
  return task;
}
