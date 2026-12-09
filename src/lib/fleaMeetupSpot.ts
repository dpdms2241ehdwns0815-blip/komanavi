export interface FleaSpotCoords {
  lat: number;
  lng: number;
}

export interface FleaSpotSelection {
  label: string;
  coords: FleaSpotCoords | null;
}

export interface CampusCenterCandidate {
  code?: string;
  name: string;
  center: [number, number];
}

const ENCODED_SPOT_PREFIX = '[FLEA_SPOT|';

/**
 * Normalizes WGS84 coordinates worldwide:
 * - Clamps latitude to WebMercator bounds [-85.0511, 85.0511]
 * - Wraps longitude into [-180, 180] (handles Leaflet world-copy panning)
 */
export function normalizeWorldCoordinates(lat: number, lng: number): FleaSpotCoords | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  let wrappedLng = ((((lng + 180) % 360) + 360) % 360) - 180;
  if (wrappedLng === -180 && lng > 0) wrappedLng = 180;
  return {
    lat: Number(clampedLat.toFixed(6)),
    lng: Number(wrappedLng.toFixed(6)),
  };
}

export function formatWorldwideDistanceLabel(distanceMeters: number): string {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) return '';
  if (distanceMeters < 1000) return `約${Math.round(distanceMeters)}m`;
  const km = distanceMeters / 1000;
  if (km < 100) return `約${km.toFixed(1)}km`;
  return `約${Math.round(km).toLocaleString('en-US')}km`;
}

export function formatCoordsSummary(coords: FleaSpotCoords | null | undefined): string {
  if (!coords || !Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) return '';
  return `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`;
}

/**
 * Serializes spot label + coordinates into an encoded fallback string when DB numeric columns
 * (`flea_lat`, `flea_lng`) are not yet available.
 */
export function encodeFleaSpotFallback(label: string, coords?: FleaSpotCoords | null): string {
  const cleanLabel = label.trim().replace(/[|\[\]]/g, ' ').trim() || 'マップ指定の場所';
  if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng)) {
    const norm = normalizeWorldCoordinates(coords.lat, coords.lng);
    if (norm) {
      return `${ENCODED_SPOT_PREFIX}${cleanLabel}|${norm.lat.toFixed(6)}|${norm.lng.toFixed(6)}]`;
    }
  }
  return cleanLabel;
}

/**
 * Parses a Flea spot from either dedicated DB columns (`flea_lat`, `flea_lng`),
 * an encoded fallback string (`[FLEA_SPOT|label|lat|lng]`), or legacy plain text (`正門前`).
 */
export function parseFleaSpotValue(
  rawSpot?: string | null,
  rawLat?: number | null,
  rawLng?: number | null
): FleaSpotSelection {
  const raw = (rawSpot ?? '').trim();
  let label = raw;
  let coords: FleaSpotCoords | null = null;

  if (typeof rawLat === 'number' && typeof rawLng === 'number') {
    coords = normalizeWorldCoordinates(rawLat, rawLng);
  }

  if (raw.startsWith(ENCODED_SPOT_PREFIX) && raw.endsWith(']')) {
    const parts = raw.slice(ENCODED_SPOT_PREFIX.length, -1).split('|');
    const parsedLabel = (parts[0] ?? '').trim();
    if (parsedLabel) label = parsedLabel;
    if (!coords && parts[1] !== undefined && parts[2] !== undefined) {
      coords = normalizeWorldCoordinates(Number(parts[1]), Number(parts[2]));
    }
  }

  return {
    label: label || '正門前',
    coords,
  };
}

export function resolveDefaultMapCenterFromCampuses(
  campuses: ReadonlyArray<CampusCenterCandidate>,
  assignedCampus?: string,
  explicitCenter?: [number, number] | null
): [number, number] {
  if (
    explicitCenter &&
    Number.isFinite(explicitCenter[0]) &&
    Number.isFinite(explicitCenter[1]) &&
    (Math.abs(explicitCenter[0]) > 0.01 || Math.abs(explicitCenter[1]) > 0.01)
  ) {
    return [explicitCenter[0], explicitCenter[1]];
  }
  const matched =
    (assignedCampus
      ? campuses.find((c) => c.name === assignedCampus || c.code === assignedCampus)
      : undefined) ?? campuses[0];
  if (matched && Number.isFinite(matched.center[0]) && Number.isFinite(matched.center[1])) {
    return [matched.center[0], matched.center[1]];
  }
  return [35.681236, 139.767125];
}

export function buildExternalMapUrl(lat: number, lng: number, label?: string): string {
  const isApple = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const queryText = encodeURIComponent((label ?? '').trim() || `${lat},${lng}`);
  return isApple
    ? `https://maps.apple.com/?ll=${lat},${lng}&q=${queryText}`
    : `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}
