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
