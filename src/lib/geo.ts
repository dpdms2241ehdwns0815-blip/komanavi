/**
 * Geodesic Campus Perimeter Circle Utilities
 * Computes the minimum enclosing radius from campus centroid to farthest boundary edge vertex,
 * then adds `bufferMeters` (e.g. 500 / 1000 / 1500m) to form a PERFECT CIRCLE beyond the campus edge.
 */

const METERS_PER_DEG_LAT = 111_320;

function metersPerDegLng(lat: number): number {
  return 111_320 * Math.max(0.25, Math.cos((lat * Math.PI) / 180));
}

export function distanceMetersBetween(a: [number, number], b: [number, number]): number {
  const meanLat = (a[0] + b[0]) / 2;
  const dy = (b[0] - a[0]) * METERS_PER_DEG_LAT;
  const dx = (b[1] - a[1]) * metersPerDegLng(meanLat);
  return Math.hypot(dx, dy);
}

/**
 * Great-circle (Haversine) distance in meters — accurate both on campus (10m) and inter-city (500km+).
 */
export function haversineMetersBetween(a: [number, number], b: [number, number]): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6_371_000;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

/**
 * Computes distance (m) and estimated walking time (min, 80m/min) strictly from the user's real position.
 * Returns nulls when user location is unavailable so campus-center fallback distances are never shown as user distance.
 */
export function computeUserSpotDistanceMeta(
  userPosition: [number, number] | null | undefined,
  targetLat: number,
  targetLng: number
): { distanceMeters: number | null; walkingMinutes: number | null } {
  if (
    !userPosition ||
    !Number.isFinite(userPosition[0]) ||
    !Number.isFinite(userPosition[1]) ||
    !Number.isFinite(targetLat) ||
    !Number.isFinite(targetLng)
  ) {
    return { distanceMeters: null, walkingMinutes: null };
  }
  const distanceMeters = Math.round(haversineMetersBetween(userPosition, [targetLat, targetLng]));
  const walkingMinutes = Math.max(1, Math.ceil(distanceMeters / 80));
  return { distanceMeters, walkingMinutes };
}

/**
 * Formats walking minutes cleanly for map labels (`徒歩4分`, `徒歩1時間15分`),
 * omitting impractical walking estimates beyond 3 hours (~14.4km).
 */
export function formatWalkingTimeLabel(walkingMinutes: number | null | undefined): string {
  if (typeof walkingMinutes !== 'number' || !Number.isFinite(walkingMinutes) || walkingMinutes <= 0) {
    return '';
  }
  const mins = Math.max(1, Math.round(walkingMinutes));
  if (mins >= 180) return '';
  if (mins < 60) return `徒歩${mins}分`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `徒歩${hours}時間${rem}分` : `徒歩${hours}時間`;
}

/**
 * Clamps a coordinate to stay within `maxRadiusMeters` of `center`.
 * Returns the original point when already inside, or the nearest point on the circle perimeter.
 */
export function clampCoordinateToRadius(
  center: [number, number],
  point: [number, number],
  maxRadiusMeters: number
): {
  lat: number;
  lng: number;
  clamped: boolean;
  distanceMeters: number;
} {
  if (!Number.isFinite(maxRadiusMeters) || maxRadiusMeters <= 0) {
    return {
      lat: point[0],
      lng: point[1],
      clamped: false,
      distanceMeters: distanceMetersBetween(center, point),
    };
  }
  const mLng = metersPerDegLng(center[0]);
  const dy = (point[0] - center[0]) * METERS_PER_DEG_LAT;
  const dx = (point[1] - center[1]) * mLng;
  const dist = Math.hypot(dx, dy);
  if (dist <= maxRadiusMeters || dist === 0) {
    return {
      lat: point[0],
      lng: point[1],
      clamped: false,
      distanceMeters: Math.round(dist),
    };
  }
  const scale = maxRadiusMeters / dist;
  return {
    lat: center[0] + (dy * scale) / METERS_PER_DEG_LAT,
    lng: center[1] + (dx * scale) / mLng,
    clamped: true,
    distanceMeters: Math.round(dist),
  };
}

export function computeRadiusBoundingBox(
  center: [number, number],
  radiusMeters: number
): { south: number; west: number; north: number; east: number } {
  const safeRadius = Math.max(50, radiusMeters);
  const latDelta = safeRadius / METERS_PER_DEG_LAT;
  const lngDelta = safeRadius / metersPerDegLng(center[0]);
  return {
    south: center[0] - latDelta,
    west: center[1] - lngDelta,
    north: center[0] + latDelta,
    east: center[1] + lngDelta,
  };
}

/**
 * Computes a perfect geodesic circle measured outward from the campus's outermost edge.
 */
export function computeCampusOuterCircle(
  boundary: [number, number][],
  bufferMeters = 500,
  circleSegments = 72
): {
  center: [number, number];
  campusEdgeRadiusMeters: number;
  totalRadiusMeters: number;
  ringPolygon: [number, number][];
} {
  if (boundary.length === 0) {
    return {
      center: [35.0324, 135.7243],
      campusEdgeRadiusMeters: 250,
      totalRadiusMeters: 250 + bufferMeters,
      ringPolygon: [],
    };
  }

  const cLat = boundary.reduce((s, p) => s + p[0], 0) / boundary.length;
  const cLng = boundary.reduce((s, p) => s + p[1], 0) / boundary.length;
  const mLng = metersPerDegLng(cLat);

  // Measure farthest boundary vertex distance from campus center -> ensures entire campus fits inside
  let maxVertexDist = 180;
  for (const [lat, lng] of boundary) {
    const dx = (lng - cLng) * mLng;
    const dy = (lat - cLat) * METERS_PER_DEG_LAT;
    const dist = Math.hypot(dx, dy);
    if (dist > maxVertexDist) maxVertexDist = dist;
  }

  const totalRadiusMeters = Math.round(maxVertexDist + bufferMeters);
  const ringPolygon: [number, number][] = [];
  for (let i = 0; i < circleSegments; i++) {
    const theta = (2 * Math.PI * i) / circleSegments;
    const dx = Math.cos(theta) * totalRadiusMeters;
    const dy = Math.sin(theta) * totalRadiusMeters;
    ringPolygon.push([cLat + dy / METERS_PER_DEG_LAT, cLng + dx / mLng]);
  }

  return {
    center: [cLat, cLng],
    campusEdgeRadiusMeters: Math.round(maxVertexDist),
    totalRadiusMeters,
    ringPolygon,
  };
}
