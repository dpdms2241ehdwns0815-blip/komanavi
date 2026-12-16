/**
 * Official Google Maps URLs (`api=1`) helper utilities ($0 cost, no API keys or SDKs required).
 * Spec: https://developers.google.com/maps/documentation/urls/get-started
 */

export type ExternalTravelMode = 'walking' | 'transit' | 'driving' | 'bicycling';

export interface ExternalMapDestinationInput {
  /** Destination latitude in decimal degrees (-90..90). Takes priority over `label` for pin accuracy. */
  lat?: number | null;
  /** Destination longitude in decimal degrees (-180..180). Takes priority over `label` for pin accuracy. */
  lng?: number | null;
  /** Human-readable place name used when exact coordinates are not provided. */
  label?: string | null;
  /** Optional Google Maps Place ID (from native Google Maps POI tap) for exact destination lock. */
  placeId?: string | null;
}

export interface GoogleMapsDirectionsOptions extends ExternalMapDestinationInput {
  /** Travel mode for directions (`walking` default for Japanese campus/station access). */
  travelMode?: ExternalTravelMode;
}

export interface GoogleMapsSearchOptions extends ExternalMapDestinationInput {
  /** Optional explicit search query string (used when coordinates are not provided). */
  query?: string | null;
}

const VALID_TRAVEL_MODES: ReadonlySet<ExternalTravelMode> = new Set([
  'walking',
  'transit',
  'driving',
  'bicycling',
]);

function normalizeCoordinates(lat?: number | null, lng?: number | null): { lat: number; lng: number } | null {
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  const roundedLat = Math.round(lat * 1_000_000) / 1_000_000;
  const roundedLng = Math.round(lng * 1_000_000) / 1_000_000;
  return { lat: roundedLat, lng: roundedLng };
}

function resolveDestinationString(input: ExternalMapDestinationInput & { query?: string | null }): string {
  const coords = normalizeCoordinates(input.lat, input.lng);
  if (coords) {
    return `${coords.lat},${coords.lng}`;
  }
  const fallbackText = (input.query ?? input.label ?? '').trim();
  return fallbackText;
}

/**
 * Builds a $0 official Google Maps URLs directions link (`api=1`).
 * Prioritizes exact `lat,lng` coordinates when valid and falls back to `label`.
 */
export function buildGoogleMapsDirectionsUrl(options: GoogleMapsDirectionsOptions): string {
  const destination = resolveDestinationString(options);
  if (!destination) return '';
  const mode: ExternalTravelMode =
    options.travelMode && VALID_TRAVEL_MODES.has(options.travelMode) ? options.travelMode : 'walking';
  const cleanPlaceId = (options.placeId ?? '').trim();
  const placeIdPart = cleanPlaceId ? `&destination_place_id=${encodeURIComponent(cleanPlaceId)}` : '';
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}${placeIdPart}&travelmode=${encodeURIComponent(mode)}`;
}

/**
 * Builds a $0 official Google Maps URLs search/pin link (`api=1`).
 * Prioritizes exact `lat,lng` coordinates when valid and falls back to `query` / `label`.
 */
export function buildGoogleMapsSearchUrl(options: GoogleMapsSearchOptions): string {
  const query = resolveDestinationString(options);
  if (!query) return '';
  const cleanPlaceId = (options.placeId ?? '').trim();
  const placeIdPart = cleanPlaceId ? `&query_place_id=${encodeURIComponent(cleanPlaceId)}` : '';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}${placeIdPart}`;
}

/**
 * Safely opens an external map URL outside the Capacitor / Next.js WebView.
 * Never mutates `window.location.href` so Android/iOS back navigation inside the app stays intact.
 */
export function openExternalMapUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || !/^https:\/\//i.test(trimmed)) {
    return false;
  }
  if (typeof window === 'undefined' || typeof window.open !== 'function') {
    return false;
  }
  window.open(trimmed, '_blank', 'noopener,noreferrer');
  return true;
}
