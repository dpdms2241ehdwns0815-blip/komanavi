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
const campusPoiCache = new Map<string, CampusBuildingCacheEntry>();
const campusPoiInflight = new Map<string, Promise<CampusBuildingPoi[]>>();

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
  if (tourism === 'museum' || tourism === 'gallery' || tourism === 'attraction') {
    return { categoryLabel: '施設', priority: 76 };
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

async function fetchOverpassPois(query: string, timeoutMs = 8000): Promise<CampusBuildingPoi[]> {
  for (const endpoint of OVERPASS_ENDPOINTS) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Accept: 'application/json',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller?.signal,
      });
      if (!resp.ok) continue;
      const payload = (await resp.json()) as { elements?: OverpassElement[] };
      if (Array.isArray(payload.elements)) {
        return parseOverpassBuildingPois(payload.elements);
      }
    } catch {
      // Try secondary mirror or degrade gracefully to Nominatim
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return [];
}

/**
 * Prefetches named buildings and facilities around a campus center once per 30 min
 * so tapping any building on the map resolves instantaneously (0ms).
 */
export function prefetchCampusBuildings(
  center: [number, number],
  radiusMeters: number
): Promise<CampusBuildingPoi[]> {
  if (!Number.isFinite(center[0]) || !Number.isFinite(center[1])) {
    return Promise.resolve([]);
  }
  const effectiveRadius = Math.min(1800, Math.max(600, Math.round(radiusMeters)));
  const key = cacheKeyForCampus(center);
  const existing = campusPoiCache.get(key);
  if (
    existing &&
    existing.radiusMeters >= effectiveRadius &&
    Date.now() - existing.fetchedAtMs < CAMPUS_POI_CACHE_TTL_MS
  ) {
    return Promise.resolve(existing.pois);
  }
  const inflight = campusPoiInflight.get(key);
  if (inflight) return inflight;

  const latStr = center[0].toFixed(5);
  const lngStr = center[1].toFixed(5);
  const ql = `[out:json][timeout:8];(
    way["building"]["name"](around:${effectiveRadius},${latStr},${lngStr});
    relation["building"]["name"](around:${effectiveRadius},${latStr},${lngStr});
    nwr["amenity"]["name"](around:${effectiveRadius},${latStr},${lngStr});
    nwr["shop"]["name"](around:${effectiveRadius},${latStr},${lngStr});
    node["railway"="station"]["name"](around:${effectiveRadius},${latStr},${lngStr});
    node["highway"="bus_stop"]["name"](around:${effectiveRadius},${latStr},${lngStr});
    way["leisure"]["name"](around:${effectiveRadius},${latStr},${lngStr});
  );out bb center 450;`;

  const req = fetchOverpassPois(ql, 9000)
    .then((pois) => {
      if (pois.length > 0) {
        campusPoiCache.set(key, {
          center,
          radiusMeters: effectiveRadius,
          fetchedAtMs: Date.now(),
          pois,
        });
      }
      return pois;
    })
    .finally(() => {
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

  // 2. Live Overpass building query + Nominatim reverse geocode in parallel
  const [overpassHit, nominatimRes] = await Promise.all([
    queryNearbyBuildingOverpass(lat, lng, maxSnapMeters).catch(() => null),
    fetchNominatimReverseDetailed(lat, lng).catch(() => null),
  ]);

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

/**
 * Lists nearby buildings/facilities by quick category (校舎, 食堂・カフェ, コンビニ, 図書館, 駅・バス停),
 * sorted strictly closest-first from `center`.
 */
export async function listCampusPlacesByCategory(
  category: CampusQuickCategory,
  center: [number, number],
  radiusMeters: number
): Promise<CampusPlaceResult[]> {
  const pois = await prefetchCampusBuildings(center, Math.max(radiusMeters, 800));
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
 * Proximity-prioritized worldwide place search.
 * 1) Instantly merges matching cached campus buildings/POIs around `center`.
 * 2) Passes a soft OSM Nominatim `viewbox` bias (WITHOUT `bounded=1`, so worldwide queries still work!).
 * 3) Deduplicates and sorts nearest places first when close to `center` (or closest overall).
 */
export async function searchCampusNearbyPlaces(
  query: string,
  center: [number, number],
  options?: {
    maxRadiusMeters?: number;
    preferCampusCache?: boolean;
  }
): Promise<CampusPlaceResult[]> {
  const clean = query.trim();
  if (!clean) return [];

  const maxRadius = options?.maxRadiusMeters;
  const cachedHits =
    options?.preferCampusCache !== false
      ? searchCachedCampusPois(clean, center, {
          maxRadiusMeters: maxRadius,
          limit: 6,
        })
      : [];

  let remoteHits: CampusPlaceResult[] = [];
  try {
    // Soft proximity bias (~4km viewbox, NO bounded=1 so worldwide queries like "서울숲" or "東京駅" still return cleanly)
    const biasMeters = Math.max(2500, (maxRadius ?? 1500) * 2.5);
    const dLat = biasMeters / 111_320;
    const dLng = biasMeters / (111_320 * Math.max(0.25, Math.cos((center[0] * Math.PI) / 180)));
    const left = (center[1] - dLng).toFixed(5);
    const right = (center[1] + dLng).toFixed(5);
    const top = (center[0] + dLat).toFixed(5);
    const bottom = (center[0] - dLat).toFixed(5);

    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
      clean
    )}&viewbox=${left},${top},${right},${bottom}&addressdetails=1&accept-language=ja&limit=10`;
    const resp = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (resp.ok) {
      const rows = (await resp.json()) as {
        place_id: number;
        display_name?: string;
        name?: string;
        category?: string;
        type?: string;
        lat: string;
        lon: string;
        importance?: number;
      }[];
      remoteHits = rows
        .map((r) => {
          const lat = Number(r.lat);
          const lng = Number(r.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
          const dist = calcDistanceMeters(center[0], center[1], lat, lng);
          if (typeof maxRadius === 'number' && maxRadius > 0 && dist > maxRadius) return null;
          const shortName =
            r.name?.trim() ||
            (r.display_name ?? '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)[0] ||
            clean;
          const subtitle = (r.display_name ?? '')
            .split(',')
            .slice(1, 4)
            .map((s) => s.trim())
            .filter(Boolean)
            .join(' · ');
          const categoryLabel =
            r.type === 'station' || r.category === 'railway'
              ? '駅'
              : r.type === 'library'
                ? '図書館'
                : r.type === 'convenience'
                  ? 'コンビニ'
                  : r.type === 'cafe' || r.type === 'restaurant' || r.type === 'fast_food'
                    ? '食堂・カフェ'
                    : r.category === 'building'
                      ? '建物'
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
            withinRadius: typeof maxRadius === 'number' && maxRadius > 0 ? dist <= maxRadius : dist <= 2000,
          } as CampusPlaceResult;
        })
        .filter((x): x is CampusPlaceResult => Boolean(x));
    }
  } catch {
    // Offline fallback returns cached campus hits (or empty list when none)
  }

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
