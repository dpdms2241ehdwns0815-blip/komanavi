import type {
  CampusBuildingPoi,
  CampusPlaceResult,
  CampusQuickCategory,
  OverpassElement,
  ResolvedMapSpot,
} from './campusPlaceSearch';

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

export function calcDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const meanLat = (lat1 + lat2) / 2;
  const dy = (lat2 - lat1) * 111_320;
  const dx = (lng2 - lng1) * 111_320 * Math.max(0.25, Math.cos((meanLat * Math.PI) / 180));
  return Math.round(Math.hypot(dx, dy));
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

export const CATEGORY_SINGLE_FALLBACK_QUERY: Record<CampusQuickCategory, string> = {
  building: 'university',
  cafeteria: '食堂',
  convenience: 'コンビニ',
  library: '図書館',
  station: 'station',
};

export function filterPoisForCategory(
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
