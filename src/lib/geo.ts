/**
 * Geodesic Campus Perimeter Circle Utilities
 * Computes the minimum enclosing radius from campus centroid to farthest boundary edge vertex,
 * then adds `bufferMeters` (e.g. 500 / 1000 / 1500m) to form a PERFECT CIRCLE beyond the campus edge.
 */

const METERS_PER_DEG_LAT = 111_320;

function metersPerDegLng(lat: number): number {
  return 111_320 * Math.cos((lat * Math.PI) / 180);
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

/** Legacy polygon export retained for backwards compatibility */
export function computeCampusBufferPolygon(
  boundary: [number, number][],
  bufferMeters = 500,
  _arcSteps = 5
): [number, number][] {
  return computeCampusOuterCircle(boundary, bufferMeters, 72).ringPolygon;
}

/**
 * Returns minimum distance in meters from a point to a polygon's perimeter
 * (0 if inside the campus polygon).
 */
export function distanceToCampusPerimeterMeters(
  lat: number,
  lng: number,
  boundary: [number, number][]
): number {
  if (boundary.length < 3) return Infinity;

  let inside = false;
  for (let i = 0, j = boundary.length - 1; i < boundary.length; j = i++) {
    const [yi, xi] = boundary[i];
    const [yj, xj] = boundary[j];
    const intersect = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  if (inside) return 0;

  const mLng = metersPerDegLng(lat);
  const px = lng * mLng;
  const py = lat * METERS_PER_DEG_LAT;

  let minDist = Infinity;
  for (let i = 0; i < boundary.length; i++) {
    const [latA, lngA] = boundary[i];
    const [latB, lngB] = boundary[(i + 1) % boundary.length];
    const ax = lngA * mLng;
    const ay = latA * METERS_PER_DEG_LAT;
    const bx = lngB * mLng;
    const by = latB * METERS_PER_DEG_LAT;

    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    const cx = ax + t * dx;
    const cy = ay + t * dy;
    const dist = Math.hypot(px - cx, py - cy);
    if (dist < minDist) minDist = dist;
  }

  return minDist;
}
