export interface CampusPlaceResult {
  id: string;
  name: string;
  subtitle: string;
  lat: number;
  lng: number;
  distanceMeters: number;
}

function calcDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

/**
 * Worldwide OpenStreetMap Nominatim search with optional campus center distance labels.
 * Never restricts results to a bounded local box and never fabricates Kyoto coordinates for global queries.
 */
export async function searchCampusNearbyPlaces(
  query: string,
  center: [number, number]
): Promise<CampusPlaceResult[]> {
  const clean = query.trim();
  if (!clean) return [];

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
      clean
    )}&addressdetails=1&accept-language=ja&limit=8`;
    const resp = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (resp.ok) {
      const rows = (await resp.json()) as {
        place_id: number;
        display_name?: string;
        name?: string;
        lat: string;
        lon: string;
        importance?: number;
      }[];
      return rows
        .map((r) => {
          const lat = Number(r.lat);
          const lng = Number(r.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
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
          return {
            id: `osm_${r.place_id}`,
            name: shortName,
            subtitle: subtitle || shortName,
            lat,
            lng,
            distanceMeters: calcDistanceMeters(center[0], center[1], lat, lng),
          } as CampusPlaceResult;
        })
        .filter((x): x is CampusPlaceResult => Boolean(x));
    }
  } catch {
    // Offline fallback returns empty list cleanly
  }

  return [];
}

/**
 * Worldwide OpenStreetMap Nominatim reverse geocoding for tapped map coordinates.
 * Returns a concise human-readable spot label or null when offline / unavailable.
 */
export async function reverseGeocodeWorldwide(lat: number, lng: number): Promise<string | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat.toFixed(6)
    )}&lon=${encodeURIComponent(lng.toFixed(6))}&zoom=18&addressdetails=1`;
    const resp = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      name?: string;
      display_name?: string;
      address?: Record<string, string | undefined>;
    };
    const named = data.name?.trim();
    if (named) return named.slice(0, 48);
    const addr = data.address ?? {};
    const parts = [
      addr.amenity || addr.building || addr.shop || addr.tourism || addr.leisure || addr.road,
      addr.neighbourhood || addr.suburb || addr.city_district || addr.city || addr.town || addr.village,
    ].filter((s): s is string => Boolean(s && s.trim()));
    if (parts.length > 0) {
      return parts.join(' ').trim().slice(0, 48);
    }
    const first = (data.display_name ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 2)
      .join(' ');
    return first ? first.slice(0, 48) : null;
  } catch {
    return null;
  }
}
