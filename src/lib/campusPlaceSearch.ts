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

function buildLocalFallbackPlaces(query: string, center: [number, number]): CampusPlaceResult[] {
  const q = query.trim();
  const presets = [
    { offset: [0.0005, -0.0004], name: '正門付近', subtitle: 'キャンパス正門周辺' },
    { offset: [-0.0007, 0.0008], name: '中央図書館前', subtitle: '学内ライブラリ前' },
    { offset: [0.0014, 0.0012], name: 'キャンパス前カフェスポット', subtitle: '大学周辺・待ち合わせエリア' },
    { offset: [-0.0016, -0.0011], name: '最寄りバス停・駅前ロータリー', subtitle: '大学アクセス周辺' },
  ];

  const matched = presets
    .filter((p) => !q || p.name.includes(q) || p.subtitle.includes(q))
    .map((p, idx) => {
      const lat = Number((center[0] + p.offset[0]).toFixed(5));
      const lng = Number((center[1] + p.offset[1]).toFixed(5));
      return {
        id: `local_${idx}`,
        name: p.name,
        subtitle: p.subtitle,
        lat,
        lng,
        distanceMeters: calcDistanceMeters(center[0], center[1], lat, lng),
      };
    });

  if (q && matched.length === 0) {
    const lat = Number((center[0] + 0.0011).toFixed(5));
    const lng = Number((center[1] + 0.0009).toFixed(5));
    return [
      {
        id: `custom_spot`,
        name: q,
        subtitle: '大学周辺・ピン位置を地図で微調整できます',
        lat,
        lng,
        distanceMeters: calcDistanceMeters(center[0], center[1], lat, lng),
      },
    ];
  }

  return matched;
}

/**
 * Free OpenStreetMap Nominatim search bounded to ~2.5km around campus center,
 * with instant campus landmark fallback if offline or zero remote hits.
 */
export async function searchCampusNearbyPlaces(
  query: string,
  center: [number, number]
): Promise<CampusPlaceResult[]> {
  const clean = query.trim();
  if (!clean) return buildLocalFallbackPlaces('', center);

  const deltaLat = 0.022; // ~2.4km
  const deltaLng = 0.028;
  const west = (center[1] - deltaLng).toFixed(5);
  const east = (center[1] + deltaLng).toFixed(5);
  const north = (center[0] + deltaLat).toFixed(5);
  const south = (center[0] - deltaLat).toFixed(5);

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
      clean
    )}&viewbox=${west},${north},${east},${south}&bounded=1&accept-language=ja&limit=8`;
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
      }[];
      const mapped = rows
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
            .slice(1, 3)
            .map((s) => s.trim())
            .filter(Boolean)
            .join(' · ');
          return {
            id: `osm_${r.place_id}`,
            name: shortName,
            subtitle: subtitle || '学内・周辺スポット',
            lat,
            lng,
            distanceMeters: calcDistanceMeters(center[0], center[1], lat, lng),
          } as CampusPlaceResult;
        })
        .filter((x): x is CampusPlaceResult => Boolean(x))
        .sort((a, b) => a.distanceMeters - b.distanceMeters);

      if (mapped.length > 0) return mapped;
    }
  } catch {
    // Offline or blocked network falls back cleanly below
  }

  return buildLocalFallbackPlaces(clean, center);
}
