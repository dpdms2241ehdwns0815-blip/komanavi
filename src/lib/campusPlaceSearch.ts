export interface CampusPlaceResult {
  id: string;
  name: string;
  subtitle: string;
  categoryLabel?: string | null;
  lat: number;
  lng: number;
  distanceMeters: number;
  walkingMinutes?: number;
  withinRadius?: boolean;
}

export type CampusQuickCategory = 'building' | 'cafeteria' | 'convenience' | 'library' | 'station';

export const CAMPUS_QUICK_CATEGORIES: ReadonlyArray<{
  id: CampusQuickCategory;
  label: string;
  emoji: string;
  query: string;
}> = [
  { id: 'building', label: '校舎', emoji: '🏫', query: '大学 館 棟' },
  { id: 'cafeteria', label: '食堂・カフェ', emoji: '🍽️', query: '食堂 カフェ' },
  { id: 'convenience', label: 'コンビニ', emoji: '🏪', query: 'コンビニ' },
  { id: 'library', label: '図書館', emoji: '📚', query: '図書館' },
  { id: 'station', label: '駅・バス停', emoji: '🚉', query: '駅 バス停' },
];

/**
 * Normalizes a Google Maps PointOfInterest name (which may contain embedded newlines
 * such as "金閣寺\n鹿苑寺" or "スターバックス\n京都店") into a single crisp display title.
 */
export function normalizeGooglePoiName(rawName: string | null | undefined): string {
  const raw = (rawName ?? '').trim();
  if (!raw) return '';
  const parts = raw
    .split(/\r?\n+/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 60);
  // Keep compact multi-line labels joined cleanly without duplicating parent/branch noise
  const joined = parts.join(' ');
  return (joined.length <= 32 ? joined : parts[0]).slice(0, 60);
}

/**
 * Infers a lightweight Japanese category label from a directly tapped POI name.
 */
export function inferPoiCategoryFromName(name: string | null | undefined): string | null {
  const clean = (name ?? '').trim();
  if (!clean) return null;
  if (/(駅|ステーション|역)$/i.test(clean) || /駅\s/.test(clean)) return '駅';
  if (/バス停|のりば|バスターミナル/.test(clean)) return 'バス停';
  if (/図書館|ライブラリー|도서관/i.test(clean)) return '図書館';
  if (/セブン|ローソン|ファミリーマート|ファミマ|ミニストップ|コンビニ|Lawson|7-Eleven|FamilyMart/i.test(clean)) {
    return 'コンビニ';
  }
  if (/カフェ|コーヒー|スターバックス|スタバ|ドトール|タリーズ|食堂|カフェテリア|レストラン|ラーメン|うどん|寿司|マクドナルド|すき家|吉野家|松屋|サイゼリヤ|Cafe|Coffee/i.test(clean)) {
    return '食堂・カフェ';
  }
  if (/(寺|神社|大社|天満宮|神宮|寺院|城|御所|離宮|사|신사)$/i.test(clean) || /金閣寺|銀閣寺|龍安寺|仁和寺|清水寺|大徳寺|금각사|료안지/.test(clean)) {
    return '名所・寺社';
  }
  if (/公園|広場|植物園|庭園|공원/.test(clean)) return '公園・広場';
  if (/大学|キャンパス|校舎|館|棟|ホール|生協|대학교/.test(clean)) return '校舎・施設';
  if (/病院|クリニック|薬局|医院/.test(clean)) return '医療・薬局';
  return null;
}

export function estimateWalkingMinutes(distanceMeters: number): number {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) return 1;
  return Math.max(1, Math.ceil(distanceMeters / 80));
}

export interface CampusBuildingPoi {
  id: string;
  name: string;
  categoryLabel: string;
  priority: number;
  lat: number;
  lng: number;
  bounds?: {
    south: number;
    west: number;
    north: number;
    east: number;
  };
}

export interface ResolvedMapSpot {
  name: string;
  categoryLabel: string | null;
  address: string | null;
  lat: number;
  lng: number;
  snappedToBuilding: boolean;
  distanceFromTapMeters: number;
}

interface CampusBuildingCacheEntry {
  center: [number, number];
  radiusMeters: number;
  fetchedAtMs: number;
  pois: CampusBuildingPoi[];
}

interface OverpassElement {
  type?: string;
  id?: number;
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
  bounds?: { minlat?: number; minlon?: number; maxlat?: number; maxlon?: number };
  tags?: Record<string, string | undefined>;
}

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
] as const;

const CAMPUS_POI_CACHE_TTL_MS = 30 * 60 * 1000;
const STATIC_POI_BUNDLE_TTL_MS = 24 * 60 * 60 * 1000;
const STATIC_POI_STORAGE_PREFIX = 'komanavi_static_poi_v1_';
const OVERPASS_FAIL_COOLDOWN_MS = 2 * 60 * 1000;
const NOMINATIM_MIN_INTERVAL_MS = 1100;

export interface CampusStaticPoiCampusEntry {
  campusCode?: string;
  campusName?: string;
  center: [number, number];
  radiusMeters: number;
  pois: CampusBuildingPoi[];
}

export interface CampusStaticPoiBundleV1 {
  schemaVersion: 1;
  universityId: string;
  generatedAt: string;
  campuses?: Record<string, CampusStaticPoiCampusEntry>;
  pois?: CampusBuildingPoi[];
}

const campusPoiCache = new Map<string, CampusBuildingCacheEntry>();
const campusPoiInflight = new Map<string, Promise<CampusBuildingPoi[]>>();
const staticPoiBundleCache = new Map<string, { fetchedAtMs: number; loaded: boolean }>();
const staticPoiBundleInflight = new Map<string, Promise<boolean>>();
const categoryFallbackCache = new Map<string, { fetchedAtMs: number; items: CampusPlaceResult[] }>();
const categoryInflight = new Map<string, Promise<CampusPlaceResult[]>>();
let overpassCooldownUntilMs = 0;
let nominatimLastRequestAtMs = 0;
let nominatimQueueTail: Promise<void> = Promise.resolve();

/** Resolves the public R2 static POI bundle URL (`{R2_PUBLIC_CATALOG_URL}/poi/{univId}.json`). */
export function buildStaticPoiBundleUrl(universityId: string, r2BaseUrl?: string): string | null {
  const cleanId = universityId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (!cleanId) return null;
  const base = (
    r2BaseUrl ??
    (typeof process !== 'undefined' ? process.env?.NEXT_PUBLIC_R2_PUBLIC_CATALOG_URL : '') ??
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  if (!base) return null;
  return `${base}/poi/${encodeURIComponent(cleanId)}.json`;
}

function hydrateStaticPoiBundleIntoCache(
  bundle: CampusStaticPoiBundleV1,
  fallbackCenter?: [number, number],
  fallbackRadiusMeters = 1800
): number {
  let insertedCount = 0;
  const now = Date.now();
  if (bundle.campuses && typeof bundle.campuses === 'object') {
    for (const entry of Object.values(bundle.campuses)) {
      if (!entry || !Array.isArray(entry.center) || entry.center.length < 2 || !Array.isArray(entry.pois)) {
        continue;
      }
      const lat = Number(entry.center[0]);
      const lng = Number(entry.center[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || entry.pois.length === 0) continue;
      const center: [number, number] = [lat, lng];
      const radiusMeters =
        typeof entry.radiusMeters === 'number' && Number.isFinite(entry.radiusMeters) && entry.radiusMeters > 0
          ? entry.radiusMeters
          : fallbackRadiusMeters;
      campusPoiCache.set(cacheKeyForCampus(center), {
        center,
        radiusMeters,
        fetchedAtMs: now,
        pois: entry.pois,
      });
      insertedCount += entry.pois.length;
    }
  }
  if (Array.isArray(bundle.pois) && bundle.pois.length > 0 && fallbackCenter) {
    campusPoiCache.set(cacheKeyForCampus(fallbackCenter), {
      center: fallbackCenter,
      radiusMeters: fallbackRadiusMeters,
      fetchedAtMs: now,
      pois: bundle.pois,
    });
    insertedCount += bundle.pois.length;
  }
  return insertedCount;
}

/**
 * Downloads the pre-built R2 static POI JSON bundle for a university at most once per 24h
 * (cached in memory + localStorage) so campus entry makes zero live OSM/Nominatim/Overpass calls.
 */
export async function fetchStaticCampusPoiBundle(
  universityId: string,
  options?: { r2BaseUrl?: string; fallbackCenter?: [number, number]; fetcher?: typeof fetch }
): Promise<boolean> {
  const cleanId = universityId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (!cleanId) return false;

  const mem = staticPoiBundleCache.get(cleanId);
  if (mem && Date.now() - mem.fetchedAtMs < STATIC_POI_BUNDLE_TTL_MS) {
    return mem.loaded;
  }

  // Check localStorage 24h cache first
  const storageKey = `${STATIC_POI_STORAGE_PREFIX}${cleanId}`;
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { savedAtMs?: number; bundle?: CampusStaticPoiBundleV1 };
        if (
          parsed?.bundle?.schemaVersion === 1 &&
          typeof parsed.savedAtMs === 'number' &&
          Date.now() - parsed.savedAtMs < STATIC_POI_BUNDLE_TTL_MS
        ) {
          const count = hydrateStaticPoiBundleIntoCache(parsed.bundle, options?.fallbackCenter);
          const loaded = count > 0;
          staticPoiBundleCache.set(cleanId, { fetchedAtMs: parsed.savedAtMs, loaded });
          if (loaded) return true;
        }
      }
    } catch {
      // Ignore corrupt local cache and fall through to network
    }
  }

  const url = buildStaticPoiBundleUrl(cleanId, options?.r2BaseUrl);
  if (!url) return false;

  const existingInflight = staticPoiBundleInflight.get(cleanId);
  if (existingInflight) return existingInflight;

  const fetchImpl = options?.fetcher ?? fetch;
  const task = (async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 5000) : null;
    try {
      const resp = await fetchImpl(url, {
        headers: { Accept: 'application/json' },
        signal: controller?.signal,
      });
      if (!resp.ok) {
        staticPoiBundleCache.set(cleanId, { fetchedAtMs: Date.now(), loaded: false });
        return false;
      }
      const bundle = (await resp.json()) as CampusStaticPoiBundleV1;
      if (!bundle || bundle.schemaVersion !== 1) {
        staticPoiBundleCache.set(cleanId, { fetchedAtMs: Date.now(), loaded: false });
        return false;
      }
      const count = hydrateStaticPoiBundleIntoCache(bundle, options?.fallbackCenter);
      const loaded = count > 0;
      const now = Date.now();
      staticPoiBundleCache.set(cleanId, { fetchedAtMs: now, loaded });
      if (loaded && typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
        try {
          window.localStorage.setItem(storageKey, JSON.stringify({ savedAtMs: now, bundle }));
        } catch {
          // Ignore storage quota errors
        }
      }
      return loaded;
    } catch {
      staticPoiBundleCache.set(cleanId, { fetchedAtMs: Date.now(), loaded: false });
      return false;
    } finally {
      if (timer) clearTimeout(timer);
      staticPoiBundleInflight.delete(cleanId);
    }
  })();

  staticPoiBundleInflight.set(cleanId, task);
  return task;
}

/** Enforces OSM Nominatim's 1 req/sec policy globally across all fallback calls. */
async function scheduleThrottledNominatim<T>(fn: () => Promise<T>): Promise<T> {
  const previous = nominatimQueueTail;
  let release!: () => void;
  nominatimQueueTail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    const waitMs = Math.max(0, nominatimLastRequestAtMs + NOMINATIM_MIN_INTERVAL_MS - Date.now());
    if (waitMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
    }
    nominatimLastRequestAtMs = Date.now();
    return await fn();
  } finally {
    release();
  }
}

function calcDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const meanLat = (lat1 + lat2) / 2;
  const dy = (lat2 - lat1) * 111_320;
  const dx = (lng2 - lng1) * 111_320 * Math.max(0.25, Math.cos((meanLat * Math.PI) / 180));
  return Math.round(Math.hypot(dx, dy));
}

function cacheKeyForCampus(center: [number, number]): string {
  return `${center[0].toFixed(3)},${center[1].toFixed(3)}`;
}

/**
 * Classifies OSM tags into a crisp Japanese badge label and snap priority.
 * Higher priority wins when a campus-wide polygon overlaps a specific building/facility.
 */
export function classifyOsmPoiTags(tags?: Record<string, string | undefined>): {
  categoryLabel: string;
  priority: number;
} | null {
  if (!tags) return null;
  const amenity = (tags.amenity ?? '').toLowerCase();
  const building = (tags.building ?? '').toLowerCase();
  const shop = (tags.shop ?? '').toLowerCase();
  const railway = (tags.railway ?? '').toLowerCase();
  const highway = (tags.highway ?? '').toLowerCase();
  const leisure = (tags.leisure ?? '').toLowerCase();
  const tourism = (tags.tourism ?? '').toLowerCase();
  const historic = (tags.historic ?? '').toLowerCase();
  const publicTransport = (tags.public_transport ?? '').toLowerCase();

  if (railway === 'station' || railway === 'halt' || publicTransport === 'station') {
    return { categoryLabel: '駅', priority: 95 };
  }
  if (amenity === 'library') {
    return { categoryLabel: '図書館', priority: 92 };
  }
  if (amenity === 'cafe' || amenity === 'restaurant' || amenity === 'fast_food' || amenity === 'food_court' || amenity === 'canteen') {
    return { categoryLabel: '食堂・カフェ', priority: 88 };
  }
  if (shop === 'convenience') {
    return { categoryLabel: 'コンビニ', priority: 90 };
  }
  if (shop === 'books' || shop === 'stationery') {
    return { categoryLabel: '書店・生協', priority: 86 };
  }
  if (shop) {
    return { categoryLabel: 'ショップ', priority: 82 };
  }
  if (building && building !== 'no') {
    if (building === 'university' || building === 'college' || building === 'school') {
      return { categoryLabel: '校舎・建物', priority: 90 };
    }
    if (building === 'dormitory') {
      return { categoryLabel: '寮・建物', priority: 84 };
    }
    return { categoryLabel: '建物', priority: 85 };
  }
  if (amenity === 'college' || amenity === 'faculty' || amenity === 'research_institute') {
    return { categoryLabel: '学部・施設', priority: 84 };
  }
  if (amenity === 'hospital' || amenity === 'clinic' || amenity === 'pharmacy') {
    return { categoryLabel: '医療・薬局', priority: 80 };
  }
  if (amenity === 'bank' || amenity === 'atm' || amenity === 'post_office') {
    return { categoryLabel: '施設', priority: 78 };
  }
  if (leisure === 'sports_centre' || leisure === 'stadium' || leisure === 'pitch' || leisure === 'fitness_centre') {
    return { categoryLabel: '体育施設', priority: 82 };
  }
  if (leisure === 'park' || leisure === 'garden') {
    return { categoryLabel: '公園・広場', priority: 68 };
  }
  if (amenity === 'place_of_worship' || historic) {
    return { categoryLabel: '名所・寺社', priority: 90 };
  }
  if (tourism === 'museum' || tourism === 'gallery' || tourism === 'attraction' || tourism === 'viewpoint') {
    return { categoryLabel: '名所・施設', priority: 88 };
  }
  if (highway === 'bus_stop' || publicTransport === 'platform' || publicTransport === 'stop_position') {
    return { categoryLabel: 'バス停', priority: 72 };
  }
  if (amenity === 'university') {
    // Low priority so individual campus buildings always win over the outer university campus polygon
    return { categoryLabel: 'キャンパス', priority: 20 };
  }
  if (amenity) {
    return { categoryLabel: '施設', priority: 74 };
  }
  return null;
}

export function parseOverpassBuildingPois(elements: OverpassElement[]): CampusBuildingPoi[] {
  const dedup = new Map<string, CampusBuildingPoi>();

  for (const el of elements) {
    const tags = el.tags;
    if (!tags) continue;
    const rawName = (tags['name:ja'] || tags.name || tags.short_name || tags.official_name || '').trim();
    if (!rawName || rawName.length > 60) continue;

    const classified = classifyOsmPoiTags(tags);
    if (!classified) continue;

    const lat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
    const lng = typeof el.lon === 'number' ? el.lon : el.center?.lon;
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      continue;
    }

    const bounds =
      el.bounds &&
      typeof el.bounds.minlat === 'number' &&
      typeof el.bounds.minlon === 'number' &&
      typeof el.bounds.maxlat === 'number' &&
      typeof el.bounds.maxlon === 'number'
        ? {
            south: el.bounds.minlat,
            west: el.bounds.minlon,
            north: el.bounds.maxlat,
            east: el.bounds.maxlon,
          }
        : undefined;

    // Filter out huge outer campus boundaries from bounds-hit snapping (> ~350m across)
    const cleanBounds =
      bounds &&
      Math.abs(bounds.north - bounds.south) * 111_320 <= 350 &&
      Math.abs(bounds.east - bounds.west) * 111_320 <= 350
        ? bounds
        : undefined;

    const key = `${rawName}_${lat.toFixed(4)}_${lng.toFixed(4)}`;
    const existing = dedup.get(key);
    const nextPoi: CampusBuildingPoi = {
      id: `${el.type ?? 'osm'}_${el.id ?? key}`,
      name: rawName.slice(0, 48),
      categoryLabel: classified.categoryLabel,
      priority: classified.priority,
      lat,
      lng,
      bounds: cleanBounds,
    };

    if (!existing || nextPoi.priority > existing.priority || (nextPoi.bounds && !existing.bounds)) {
      dedup.set(key, nextPoi);
    }
  }

  return Array.from(dedup.values());
}

/**
 * Matches a tapped coordinate against a list of campus buildings / POIs.
 * Prefers direct hits inside a building's footprint bounding box (smallest area first),
 * then falls back to the nearest building/facility within `maxSnapMeters`.
 */
export function matchNearestBuildingPoi(
  lat: number,
  lng: number,
  pois: ReadonlyArray<CampusBuildingPoi>,
  maxSnapMeters = 55
): ResolvedMapSpot | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || pois.length === 0) return null;

  // 1. Direct footprint hit (with small 6m touch tolerance around building edges)
  const padLat = 6 / 111_320;
  const padLng = 6 / (111_320 * Math.max(0.25, Math.cos((lat * Math.PI) / 180)));

  let bestInside: { poi: CampusBuildingPoi; area: number; dist: number } | null = null;
  for (const poi of pois) {
    if (!poi.bounds || poi.priority < 50) continue;
    if (
      lat >= poi.bounds.south - padLat &&
      lat <= poi.bounds.north + padLat &&
      lng >= poi.bounds.west - padLng &&
      lng <= poi.bounds.east + padLng
    ) {
      const area = (poi.bounds.north - poi.bounds.south) * (poi.bounds.east - poi.bounds.west);
      const dist = calcDistanceMeters(lat, lng, poi.lat, poi.lng);
      if (
        !bestInside ||
        poi.priority > bestInside.poi.priority + 10 ||
        (Math.abs(poi.priority - bestInside.poi.priority) <= 10 && area < bestInside.area)
      ) {
        bestInside = { poi, area, dist };
      }
    }
  }

  if (bestInside) {
    return {
      name: bestInside.poi.name,
      categoryLabel: bestInside.poi.categoryLabel,
      address: null,
      lat: bestInside.poi.lat,
      lng: bestInside.poi.lng,
      snappedToBuilding: true,
      distanceFromTapMeters: Math.round(bestInside.dist),
    };
  }

  // 2. Nearest building/POI within snap radius (weighted slightly by priority)
  let bestNear: { poi: CampusBuildingPoi; dist: number; score: number } | null = null;
  for (const poi of pois) {
    if (poi.priority < 50) continue;
    const dist = calcDistanceMeters(lat, lng, poi.lat, poi.lng);
    if (dist > maxSnapMeters) continue;
    // Higher priority gets up to a 10m bonus over low-priority bus stops / generic nodes
    const score = dist - (poi.priority - 70) * 0.35;
    if (!bestNear || score < bestNear.score) {
      bestNear = { poi, dist, score };
    }
  }

  if (!bestNear) return null;
  return {
    name: bestNear.poi.name,
    categoryLabel: bestNear.poi.categoryLabel,
    address: null,
    lat: bestNear.poi.lat,
    lng: bestNear.poi.lng,
    snappedToBuilding: true,
    distanceFromTapMeters: Math.round(bestNear.dist),
  };
}

async function fetchOverpassSingle(
  endpoint: string,
  query: string,
  timeoutMs: number
): Promise<CampusBuildingPoi[]> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Accept: 'application/json, text/plain, */*',
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller?.signal,
    });
    if (!resp.ok) throw new Error(`Overpass HTTP ${resp.status}`);
    const payload = (await resp.json()) as { elements?: OverpassElement[] };
    if (!Array.isArray(payload.elements) || payload.elements.length === 0) {
      throw new Error('Overpass empty elements');
    }
    return parseOverpassBuildingPois(payload.elements);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Sequential single-endpoint Overpass fallback (never fires parallel multi-endpoint bursts).
 */
async function fetchOverpassPois(query: string, timeoutMs = 4000): Promise<CampusBuildingPoi[]> {
  if (Date.now() < overpassCooldownUntilMs) return [];
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const pois = await fetchOverpassSingle(endpoint, query, timeoutMs);
      if (pois.length > 0) return pois;
    } catch {
      // Try next fallback endpoint sequentially
    }
  }
  overpassCooldownUntilMs = Date.now() + OVERPASS_FAIL_COOLDOWN_MS;
  return [];
}

function findCachedCampusEntryNear(center: [number, number]): CampusBuildingCacheEntry | null {
  const direct = campusPoiCache.get(cacheKeyForCampus(center));
  if (direct && direct.pois.length > 0) return direct;
  for (const entry of campusPoiCache.values()) {
    if (entry.pois.length > 0 && calcDistanceMeters(entry.center[0], entry.center[1], center[0], center[1]) <= 260) {
      return entry;
    }
  }
  return null;
}

/**
 * Prefetches named buildings and facilities around a campus center.
 * 1) Serves immediately from memory cache or 1-shot R2 static POI bundle (`{R2_CATALOG}/poi/{univId}.json`) — 0 OSM calls.
 * 2) Only if no static bundle exists for that campus, runs a single sequential Overpass fallback.
 */
export function prefetchCampusBuildings(
  center: [number, number],
  radiusMeters: number,
  options?: { universityId?: string; r2BaseUrl?: string; skipRemoteFallback?: boolean }
): Promise<CampusBuildingPoi[]> {
  if (!Number.isFinite(center[0]) || !Number.isFinite(center[1])) {
    return Promise.resolve([]);
  }
  const effectiveRadius = Math.min(1800, Math.max(600, Math.round(radiusMeters)));
  const key = cacheKeyForCampus(center);
  const existing = findCachedCampusEntryNear(center);
  if (
    existing &&
    existing.radiusMeters >= effectiveRadius &&
    Date.now() - existing.fetchedAtMs < CAMPUS_POI_CACHE_TTL_MS
  ) {
    return Promise.resolve(existing.pois);
  }
  const inflight = campusPoiInflight.get(key);
  if (inflight) return inflight;

  const req = (async () => {
    // 1. Static R2 POI bundle (1 GET per university per 24h; avoids OSM rate limits completely)
    if (options?.universityId) {
      const loaded = await fetchStaticCampusPoiBundle(options.universityId, {
        r2BaseUrl: options.r2BaseUrl,
        fallbackCenter: center,
      });
      if (loaded) {
        const bundled = findCachedCampusEntryNear(center);
        if (bundled && bundled.pois.length > 0) {
          return bundled.pois;
        }
      }
    }

    if (options?.skipRemoteFallback) {
      return [];
    }

    // 2. Single sequential Overpass fallback only when static R2 bundle is absent
    const latStr = center[0].toFixed(5);
    const lngStr = center[1].toFixed(5);
    const ql = `[out:json][timeout:8];(
      way["building"]["name"](around:${effectiveRadius},${latStr},${lngStr});
      relation["building"]["name"](around:${effectiveRadius},${latStr},${lngStr});
      nwr["amenity"]["name"](around:${effectiveRadius},${latStr},${lngStr});
      nwr["shop"]["name"](around:${effectiveRadius},${latStr},${lngStr});
      nwr["tourism"]["name"](around:${effectiveRadius},${latStr},${lngStr});
      nwr["historic"]["name"](around:${effectiveRadius},${latStr},${lngStr});
      node["railway"="station"]["name"](around:${effectiveRadius},${latStr},${lngStr});
      node["highway"="bus_stop"]["name"](around:${effectiveRadius},${latStr},${lngStr});
      way["leisure"]["name"](around:${effectiveRadius},${latStr},${lngStr});
    );out bb center 450;`;

    const pois = await fetchOverpassPois(ql, 4000);
    if (pois.length > 0) {
      campusPoiCache.set(key, {
        center,
        radiusMeters: effectiveRadius,
        fetchedAtMs: Date.now(),
        pois,
      });
    }
    return pois;
  })().finally(() => {
    campusPoiInflight.delete(key);
  });

  campusPoiInflight.set(key, req);
  return req;
}

/**
 * Synchronous 0ms lookup against cached campus buildings for instant UI feedback on tap.
 */
export function findCachedCampusBuildingAt(
  lat: number,
  lng: number,
  campusCenter?: [number, number],
  maxSnapMeters = 55
): ResolvedMapSpot | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (campusCenter) {
    const entry = campusPoiCache.get(cacheKeyForCampus(campusCenter));
    if (entry && entry.pois.length > 0) {
      const hit = matchNearestBuildingPoi(lat, lng, entry.pois, maxSnapMeters);
      if (hit) return hit;
    }
  }
  for (const entry of campusPoiCache.values()) {
    if (calcDistanceMeters(entry.center[0], entry.center[1], lat, lng) <= entry.radiusMeters + 120) {
      const hit = matchNearestBuildingPoi(lat, lng, entry.pois, maxSnapMeters);
      if (hit) return hit;
    }
  }
  return null;
}

export function clearCampusBuildingCacheForTests(): void {
  campusPoiCache.clear();
  campusPoiInflight.clear();
  staticPoiBundleCache.clear();
  staticPoiBundleInflight.clear();
  categoryFallbackCache.clear();
  categoryInflight.clear();
  overpassCooldownUntilMs = 0;
  nominatimLastRequestAtMs = 0;
}

export function seedCampusBuildingCacheForTests(
  center: [number, number],
  radiusMeters: number,
  pois: CampusBuildingPoi[]
): void {
  campusPoiCache.set(cacheKeyForCampus(center), {
    center,
    radiusMeters,
    fetchedAtMs: Date.now(),
    pois,
  });
}

async function queryNearbyBuildingOverpass(lat: number, lng: number, radiusMeters = 55): Promise<ResolvedMapSpot | null> {
  const latStr = lat.toFixed(6);
  const lngStr = lng.toFixed(6);
  const ql = `[out:json][timeout:5];(
    way["building"]["name"](around:${radiusMeters},${latStr},${lngStr});
    nwr["amenity"]["name"](around:${radiusMeters},${latStr},${lngStr});
    nwr["shop"]["name"](around:${radiusMeters},${latStr},${lngStr});
    nwr["tourism"]["name"](around:${Math.max(radiusMeters, 90)},${latStr},${lngStr});
    nwr["historic"]["name"](around:${Math.max(radiusMeters, 90)},${latStr},${lngStr});
    node["railway"="station"]["name"](around:${Math.max(radiusMeters, 70)},${latStr},${lngStr});
    node["highway"="bus_stop"]["name"](around:${radiusMeters},${latStr},${lngStr});
  );out bb center 15;`;
  const pois = await fetchOverpassPois(ql, 4500);
  return matchNearestBuildingPoi(lat, lng, pois, Math.max(radiusMeters, 60));
}

function formatJapaneseAddress(addr?: Record<string, string | undefined>): string | null {
  if (!addr) return null;
  const parts = [
    addr.city || addr.town || addr.village,
    addr.city_district || addr.suburb || addr.quarter || addr.neighbourhood,
    addr.road,
  ].filter((s): s is string => Boolean(s && s.trim()));
  if (parts.length === 0) return null;
  return Array.from(new Set(parts)).join(' ').trim().slice(0, 52);
}

/**
 * Resolves a tapped map coordinate into a concrete building / facility when available:
 * 1) Instant lookup from prefetched campus building cache
 * 2) Live Overpass building/POI snap + Nominatim JA reverse geocode in parallel
 * Falls back cleanly to a readable Japanese area/road label when tapping an open road/field.
 */
export async function resolveTappedMapSpot(
  lat: number,
  lng: number,
  options?: {
    campusCenter?: [number, number];
    maxSnapMeters?: number;
  }
): Promise<ResolvedMapSpot | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const maxSnapMeters = options?.maxSnapMeters ?? 55;

  // 1. Instant hit from prefetched campus building cache
  const cachedHit = findCachedCampusBuildingAt(lat, lng, options?.campusCenter, maxSnapMeters);
  if (cachedHit) return cachedHit;

  // 2. Single throttled Nominatim reverse geocode fallback (no parallel Overpass+Nominatim bursts)
  const nominatimRes = await fetchNominatimReverseDetailed(lat, lng).catch(() => null);
  if (nominatimRes && nominatimRes.snappedToBuilding) {
    return nominatimRes;
  }

  // Only query Overpass sequentially if Nominatim returned no specific building/facility
  const overpassHit = await queryNearbyBuildingOverpass(lat, lng, maxSnapMeters).catch(() => null);
  if (overpassHit) {
    return {
      ...overpassHit,
      address: overpassHit.address || nominatimRes?.address || null,
    };
  }

  if (nominatimRes) {
    return nominatimRes;
  }

  return null;
}

async function fetchNominatimReverseDetailed(lat: number, lng: number): Promise<ResolvedMapSpot | null> {
  return scheduleThrottledNominatim(async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 5000) : null;
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        lat.toFixed(6)
      )}&lon=${encodeURIComponent(lng.toFixed(6))}&zoom=18&addressdetails=1&accept-language=ja`;
      const resp = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: controller?.signal,
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        name?: string;
        category?: string;
        type?: string;
        lat?: string;
        lon?: string;
        display_name?: string;
        address?: Record<string, string | undefined>;
      };
      const addr = data.address ?? {};
      const addressLine = formatJapaneseAddress(addr);
      const named = (
        data.name?.trim() ||
        addr.building?.trim() ||
        addr.amenity?.trim() ||
        addr.shop?.trim() ||
        addr.tourism?.trim() ||
        addr.leisure?.trim() ||
        ''
      ).slice(0, 48);

      const parsedLat = Number(data.lat);
      const parsedLng = Number(data.lon);
      const hasExactPoint =
        Number.isFinite(parsedLat) &&
        Number.isFinite(parsedLng) &&
        calcDistanceMeters(lat, lng, parsedLat, parsedLng) <= 65;

      const category = (data.category ?? '').toLowerCase();
      const type = (data.type ?? '').toLowerCase();
      const isBuildingOrPoi = Boolean(
        named &&
          (category === 'building' ||
            category === 'amenity' ||
            category === 'shop' ||
            category === 'railway' ||
            category === 'leisure' ||
            category === 'tourism' ||
            addr.building ||
            addr.amenity ||
            addr.shop)
      );

      const categoryLabel =
        type === 'library'
          ? '図書館'
          : type === 'cafe' || type === 'restaurant' || type === 'fast_food'
            ? '食堂・カフェ'
            : type === 'convenience'
              ? 'コンビニ'
              : type === 'station'
                ? '駅'
                : category === 'building' || addr.building
                  ? '建物'
                  : isBuildingOrPoi
                    ? '施設'
                    : null;

      if (named) {
        const targetLat = isBuildingOrPoi && hasExactPoint ? parsedLat : lat;
        const targetLng = isBuildingOrPoi && hasExactPoint ? parsedLng : lng;
        return {
          name: named,
          categoryLabel,
          address: addressLine && addressLine !== named ? addressLine : null,
          lat: targetLat,
          lng: targetLng,
          snappedToBuilding: isBuildingOrPoi,
          distanceFromTapMeters: calcDistanceMeters(lat, lng, targetLat, targetLng),
        };
      }

      const fallbackLabel =
        addr.road?.trim() ||
        addressLine ||
        (data.display_name ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 2)
          .join(' ')
          .slice(0, 48);

      if (!fallbackLabel) return null;
      return {
        name: fallbackLabel,
        categoryLabel: null,
        address: addressLine && addressLine !== fallbackLabel ? addressLine : null,
        lat,
        lng,
        snappedToBuilding: false,
        distanceFromTapMeters: 0,
      };
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  });
}

export function searchCachedCampusPois(
  query: string,
  center: [number, number],
  options?: { maxRadiusMeters?: number; limit?: number }
): CampusPlaceResult[] {
  const clean = query.trim().toLowerCase();
  if (!clean) return [];
  const limit = options?.limit ?? 8;
  const maxRadius = options?.maxRadiusMeters;
  const tokens = clean.split(/\s+/).filter(Boolean);

  const collected: CampusBuildingPoi[] = [];
  const direct = campusPoiCache.get(cacheKeyForCampus(center));
  if (direct) {
    collected.push(...direct.pois);
  } else {
    for (const entry of campusPoiCache.values()) {
      if (calcDistanceMeters(entry.center[0], entry.center[1], center[0], center[1]) <= entry.radiusMeters + 500) {
        collected.push(...entry.pois);
      }
    }
  }
  if (collected.length === 0) return [];

  const matched: Array<{ item: CampusPlaceResult; score: number }> = [];
  const seen = new Set<string>();
  for (const poi of collected) {
    if (poi.priority < 50) continue;
    const nameLower = poi.name.toLowerCase();
    const catLower = poi.categoryLabel.toLowerCase();
    const haystack = `${nameLower} ${catLower}`;
    if (!tokens.every((tk) => haystack.includes(tk))) continue;

    const dist = calcDistanceMeters(center[0], center[1], poi.lat, poi.lng);
    if (typeof maxRadius === 'number' && maxRadius > 0 && dist > maxRadius) continue;

    const dedupKey = `${poi.name}_${poi.lat.toFixed(4)}_${poi.lng.toFixed(4)}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const exactBonus = nameLower === clean ? -500 : nameLower.startsWith(clean) ? -200 : 0;
    const score = dist + exactBonus - poi.priority;
    matched.push({
      score,
      item: {
        id: `campus_${poi.id}`,
        name: poi.name,
        subtitle: poi.categoryLabel,
        categoryLabel: poi.categoryLabel,
        lat: poi.lat,
        lng: poi.lng,
        distanceMeters: dist,
        walkingMinutes: estimateWalkingMinutes(dist),
        withinRadius: typeof maxRadius === 'number' && maxRadius > 0 ? dist <= maxRadius : true,
      },
    });
  }

  matched.sort((a, b) => a.score - b.score || a.item.distanceMeters - b.item.distanceMeters);
  return matched.slice(0, limit).map((m) => m.item);
}

const CATEGORY_SINGLE_FALLBACK_QUERY: Record<CampusQuickCategory, string> = {
  building: 'university',
  cafeteria: '食堂',
  convenience: 'コンビニ',
  library: '図書館',
  station: 'station',
};

async function fetchNominatimPlaces(params: {
  query: string;
  center: [number, number];
  biasMeters: number;
  bounded: boolean;
  maxRadiusMeters?: number;
  limit?: number;
  timeoutMs?: number;
}): Promise<CampusPlaceResult[]> {
  return scheduleThrottledNominatim(async () => {
    const dLat = params.biasMeters / 111_320;
    const dLng = params.biasMeters / (111_320 * Math.max(0.25, Math.cos((params.center[0] * Math.PI) / 180)));
    const left = (params.center[1] - dLng).toFixed(5);
    const right = (params.center[1] + dLng).toFixed(5);
    const top = (params.center[0] + dLat).toFixed(5);
    const bottom = (params.center[0] - dLat).toFixed(5);

    const boundedParam = params.bounded ? '&bounded=1' : '';
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
      params.query
    )}&viewbox=${left},${top},${right},${bottom}${boundedParam}&addressdetails=1&accept-language=ja&limit=${params.limit ?? 10}`;

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), params.timeoutMs ?? 6000) : null;
    try {
      const resp = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: controller?.signal,
      });
      if (!resp.ok) return [];
      const rows = (await resp.json()) as {
        place_id: number;
        display_name?: string;
        name?: string;
        category?: string;
        type?: string;
        lat: string;
        lon: string;
      }[];
      if (!Array.isArray(rows)) return [];
      return rows
        .map((r) => {
          const lat = Number(r.lat);
          const lng = Number(r.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
          const dist = calcDistanceMeters(params.center[0], params.center[1], lat, lng);
          if (typeof params.maxRadiusMeters === 'number' && params.maxRadiusMeters > 0 && dist > params.maxRadiusMeters) {
            return null;
          }
          const shortName =
            r.name?.trim() ||
            (r.display_name ?? '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)[0] ||
            params.query;
          const subtitle = (r.display_name ?? '')
            .split(',')
            .slice(1, 4)
            .map((s) => s.trim())
            .filter(Boolean)
            .join(' · ');
          const categoryLabel =
            r.type === 'station' || r.category === 'railway'
              ? '駅'
              : r.type === 'bus_stop' || r.category === 'highway'
                ? 'バス停'
                : r.type === 'library'
                  ? '図書館'
                  : r.type === 'convenience'
                    ? 'コンビニ'
                    : r.type === 'cafe' || r.type === 'restaurant' || r.type === 'fast_food'
                      ? '食堂・カフェ'
                      : r.category === 'building' || r.type === 'university' || r.category === 'amenity'
                        ? '校舎・施設'
                        : null;
          return {
            id: `osm_${r.place_id}`,
            name: shortName,
            subtitle: subtitle || shortName,
            categoryLabel,
            lat,
            lng,
            distanceMeters: dist,
            walkingMinutes: estimateWalkingMinutes(dist),
            withinRadius:
              typeof params.maxRadiusMeters === 'number' && params.maxRadiusMeters > 0
                ? dist <= params.maxRadiusMeters
                : dist <= 2000,
          } as CampusPlaceResult;
        })
        .filter((x): x is CampusPlaceResult => Boolean(x));
    } catch {
      return [];
    } finally {
      if (timer) clearTimeout(timer);
    }
  });
}

function filterPoisForCategory(
  pois: ReadonlyArray<CampusBuildingPoi>,
  category: CampusQuickCategory,
  center: [number, number],
  radiusMeters: number
): CampusPlaceResult[] {
  const matchesCategory = (poi: CampusBuildingPoi): boolean => {
    if (poi.priority < 50) return false;
    const cat = poi.categoryLabel;
    const name = poi.name;
    switch (category) {
      case 'building':
        return cat === '校舎・建物' || cat === '建物' || cat === '学部・施設' || /館|棟|号館|キャンパス|講堂|ホール/.test(name);
      case 'cafeteria':
        return cat === '食堂・カフェ' || /食堂|カフェ|Cafe|CAFE|スターバックス|タリーズ|ドトール|レストラン|生協/.test(name);
      case 'convenience':
        return cat === 'コンビニ' || /セブン|ローソン|ファミリーマート|ファミマ|ミニストップ|デイリー/.test(name);
      case 'library':
        return cat === '図書館' || /図書館|ライブラリー|メディアセンター/.test(name);
      case 'station':
        return cat === '駅' || cat === 'バス停';
      default:
        return false;
    }
  };

  const results: CampusPlaceResult[] = [];
  const seen = new Set<string>();
  for (const poi of pois) {
    if (!matchesCategory(poi)) continue;
    const dist = calcDistanceMeters(center[0], center[1], poi.lat, poi.lng);
    if (radiusMeters > 0 && dist > radiusMeters) continue;
    const key = `${poi.name}_${poi.lat.toFixed(4)}_${poi.lng.toFixed(4)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({
      id: `cat_${poi.id}`,
      name: poi.name,
      subtitle: poi.categoryLabel,
      categoryLabel: poi.categoryLabel,
      lat: poi.lat,
      lng: poi.lng,
      distanceMeters: dist,
      walkingMinutes: estimateWalkingMinutes(dist),
      withinRadius: true,
    });
  }
  results.sort((a, b) => a.distanceMeters - b.distanceMeters);
  return results.slice(0, 12);
}

/**
 * Lists nearby buildings/facilities by quick category (校舎, 食堂・カフェ, コンビニ, 図書館, 駅・バス停),
 * sorted strictly closest-first from `center`.
 * Serves from the pre-bundled R2 static POI JSON (0 OSM requests). Only when the static bundle is
 * absent/empty does it run a single rate-limited Nominatim fallback query (never 12+ parallel bursts).
 */
export async function listCampusPlacesByCategory(
  category: CampusQuickCategory,
  center: [number, number],
  radiusMeters: number,
  options?: { universityId?: string; r2BaseUrl?: string }
): Promise<CampusPlaceResult[]> {
  if (!Number.isFinite(center[0]) || !Number.isFinite(center[1])) return [];

  // 1. Instant 0ms synchronous cache hit (R2 static POI bundle or warm category cache)
  const campusEntry = findCachedCampusEntryNear(center);
  if (campusEntry && campusEntry.pois.length > 0 && Date.now() - campusEntry.fetchedAtMs < CAMPUS_POI_CACHE_TTL_MS) {
    const cachedHits = filterPoisForCategory(campusEntry.pois, category, center, radiusMeters);
    if (cachedHits.length > 0) return cachedHits;
  }

  const catCacheKey = `${cacheKeyForCampus(center)}_${category}_${Math.round(radiusMeters)}`;
  const cachedFallback = categoryFallbackCache.get(catCacheKey);
  if (cachedFallback && Date.now() - cachedFallback.fetchedAtMs < CAMPUS_POI_CACHE_TTL_MS) {
    return cachedFallback.items.slice(0, 12);
  }

  const inflight = categoryInflight.get(catCacheKey);
  if (inflight) return inflight;

  const task = (async () => {
    const fallbackCategoryLabel =
      CAMPUS_QUICK_CATEGORIES.find((c) => c.id === category)?.label ?? null;

    // 2. Load 1-shot static R2 POI bundle (or single sequential Overpass fallback) and filter locally
    const pois = await prefetchCampusBuildings(center, Math.max(radiusMeters, 1000), options);
    const localMatches = filterPoisForCategory(pois, category, center, radiusMeters);
    if (localMatches.length > 0) {
      categoryFallbackCache.set(catCacheKey, {
        fetchedAtMs: Date.now(),
        items: localMatches,
      });
      return localMatches;
    }

    // 3. Single throttled Nominatim fallback ONLY if static bundle & building cache returned 0 matches
    const singleQuery = CATEGORY_SINGLE_FALLBACK_QUERY[category];
    if (!singleQuery) return [];
    const effectiveBias = Math.max(radiusMeters > 0 ? radiusMeters : 1000, 700);
    const nominatimHits = await fetchNominatimPlaces({
      query: singleQuery,
      center,
      biasMeters: effectiveBias,
      bounded: true,
      maxRadiusMeters: radiusMeters > 0 ? radiusMeters : undefined,
      limit: 10,
      timeoutMs: 4000,
    });

    const seen = new Set<string>();
    const merged: CampusPlaceResult[] = [];
    for (const item of nominatimHits) {
      const key = `${item.name}_${item.lat.toFixed(4)}_${item.lng.toFixed(4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({
        ...item,
        categoryLabel: item.categoryLabel || fallbackCategoryLabel,
      });
    }
    merged.sort((a, b) => a.distanceMeters - b.distanceMeters);
    const finalItems = merged.slice(0, 12);
    if (finalItems.length > 0) {
      categoryFallbackCache.set(catCacheKey, {
        fetchedAtMs: Date.now(),
        items: finalItems,
      });
    }
    return finalItems;
  })().finally(() => {
    categoryInflight.delete(catCacheKey);
  });

  categoryInflight.set(catCacheKey, task);
  return task;
}

/**
 * Policy-safe warm-up for all 5 quick categories: downloads at most 1 static R2 POI bundle
 * (never fires 12+ parallel Nominatim/Overpass queries) and pre-indexes categories locally in memory.
 */
export function prefetchCampusQuickCategories(
  center: [number, number],
  radiusMeters: number,
  options?: { universityId?: string; r2BaseUrl?: string }
): void {
  if (!Number.isFinite(center[0]) || !Number.isFinite(center[1])) return;
  void prefetchCampusBuildings(center, Math.max(radiusMeters, 1000), {
    ...options,
    skipRemoteFallback: Boolean(options?.universityId),
  })
    .then((pois) => {
      if (pois.length === 0) return;
      const now = Date.now();
      for (const cat of CAMPUS_QUICK_CATEGORIES) {
        const items = filterPoisForCategory(pois, cat.id, center, radiusMeters);
        if (items.length > 0) {
          const catCacheKey = `${cacheKeyForCampus(center)}_${cat.id}_${Math.round(radiusMeters)}`;
          categoryFallbackCache.set(catCacheKey, { fetchedAtMs: now, items });
        }
      }
    })
    .catch(() => undefined);
}

/**
 * Proximity-prioritized worldwide place search.
 * 1) Instantly searches cached / R2 static campus buildings/POIs around `center`.
 * 2) When campus-scoped search already finds >= 5 strong local matches, skips live Nominatim calls.
 * 3) Otherwise runs a single rate-limited Nominatim fallback query and merges nearest-first.
 */
export async function searchCampusNearbyPlaces(
  query: string,
  center: [number, number],
  options?: {
    maxRadiusMeters?: number;
    preferCampusCache?: boolean;
    universityId?: string;
  }
): Promise<CampusPlaceResult[]> {
  const clean = query.trim();
  if (!clean) return [];

  if (options?.universityId && !findCachedCampusEntryNear(center)) {
    await fetchStaticCampusPoiBundle(options.universityId, { fallbackCenter: center });
  }

  const maxRadius = options?.maxRadiusMeters;
  const cachedHits =
    options?.preferCampusCache !== false
      ? searchCachedCampusPois(clean, center, {
          maxRadiusMeters: maxRadius,
          limit: 8,
        })
      : [];

  const isCampusScoped = typeof maxRadius === 'number' && maxRadius > 0;
  if (isCampusScoped && cachedHits.length >= 5) {
    return cachedHits;
  }

  const biasMeters = isCampusScoped ? Math.max(maxRadius, 600) : 2500;
  const remoteHits = await fetchNominatimPlaces({
    query: clean,
    center,
    biasMeters,
    bounded: isCampusScoped,
    maxRadiusMeters: maxRadius,
    limit: 10,
  });

  // Merge cached campus buildings + remote hits, deduplicating close duplicates by name/coords, then sort nearest-first
  const merged: CampusPlaceResult[] = [];
  for (const item of [...cachedHits, ...remoteHits]) {
    const duplicate = merged.some(
      (existing) =>
        existing.name.toLowerCase() === item.name.toLowerCase() &&
        calcDistanceMeters(existing.lat, existing.lng, item.lat, item.lng) <= 80
    );
    if (!duplicate) {
      merged.push(item);
    }
  }

  merged.sort((a, b) => a.distanceMeters - b.distanceMeters);
  return merged.slice(0, 10);
}

/**
 * Worldwide OpenStreetMap Nominatim reverse geocoding for tapped map coordinates.
 * Returns a concise human-readable spot label or null when offline / unavailable.
 */
export async function reverseGeocodeWorldwide(lat: number, lng: number): Promise<string | null> {
  const resolved = await resolveTappedMapSpot(lat, lng);
  return resolved?.name ?? null;
}
