'use client';

import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { DOODLE_LIST } from '@/data/constants';
import type { MapRadiusMeters } from '@/types/komanavi';

export type MapProvider = 'google' | 'osm';

export interface CampusMapPinItem {
  id: string;
  name: string;
  lat: number;
  lng: number;
  doodleIdx: number;
}

export interface CampusMapAdapterHandle {
  panTo: (lat: number, lng: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

export interface CampusMapAdapterProps {
  center: [number, number];
  totalRadiusMeters: number;
  campusEdgeRadiusMeters: number;
  radiusMeters: MapRadiusMeters;
  locationSharing: boolean;
  pins: CampusMapPinItem[];
  activePinId: string | null;
  provider?: MapProvider;
  onSelectPin: (pinId: string) => void;
  onEngineChange?: (engine: MapProvider) => void;
}

const GOOGLE_MAPS_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? '';

export function resolveConfiguredMapProvider(raw = process.env.NEXT_PUBLIC_MAP_PROVIDER): MapProvider {
  const normalized = (raw ?? 'google').trim().toLowerCase();
  if (normalized === 'osm' || normalized === 'openstreetmap' || normalized === 'leaflet') {
    return 'osm';
  }
  return 'google';
}

const GOOGLE_MONO_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#f5f5f5' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#616161' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#f5f5f5' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#e9ecef' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#edf2ee' }] },
];

interface GoogleMapInstance {
  panTo?: (latLng: { lat: number; lng: number }) => void;
  getZoom?: () => number | undefined;
  setZoom?: (zoom: number) => void;
}

interface GoogleMapsApi {
  Map: new (el: HTMLElement, opts: Record<string, unknown>) => GoogleMapInstance;
  Circle: new (opts: Record<string, unknown>) => unknown;
  Marker: new (opts: Record<string, unknown>) => { addListener?: (ev: string, fn: () => void) => void };
}

type GoogleMapsWin = Window & {
  google?: {
    maps?: GoogleMapsApi;
  };
};

function escapeHtmlAttr(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const CampusMapAdapter = forwardRef<CampusMapAdapterHandle, CampusMapAdapterProps>(
  function CampusMapAdapter(props, ref) {
    const requestedProvider = props.provider ?? resolveConfiguredMapProvider();
    const initialEngine: MapProvider =
      requestedProvider === 'google' && Boolean(GOOGLE_MAPS_KEY) ? 'google' : 'osm';

    const [activeEngine, setActiveEngine] = useState<MapProvider>(initialEngine);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const leafletMapRef = useRef<import('leaflet').Map | null>(null);
    const googleMapRef = useRef<GoogleMapInstance | null>(null);

    const onSelectPinRef = useRef(props.onSelectPin);
    onSelectPinRef.current = props.onSelectPin;
    const onEngineChangeRef = useRef(props.onEngineChange);
    onEngineChangeRef.current = props.onEngineChange;

    useEffect(() => {
      const nextEngine: MapProvider =
        requestedProvider === 'google' && Boolean(GOOGLE_MAPS_KEY) ? 'google' : 'osm';
      setActiveEngine(nextEngine);
    }, [requestedProvider]);

    useEffect(() => {
      onEngineChangeRef.current?.(activeEngine);
    }, [activeEngine]);

    useImperativeHandle(
      ref,
      () => ({
        panTo(lat: number, lng: number) {
          if (activeEngine === 'google' && googleMapRef.current?.panTo) {
            googleMapRef.current.panTo({ lat, lng });
          } else if (leafletMapRef.current) {
            leafletMapRef.current.panTo([lat, lng]);
          }
        },
        zoomIn() {
          if (activeEngine === 'google' && googleMapRef.current?.getZoom && googleMapRef.current?.setZoom) {
            const z = googleMapRef.current.getZoom() ?? 15;
            googleMapRef.current.setZoom(Math.min(18, z + 1));
          } else if (leafletMapRef.current) {
            leafletMapRef.current.zoomIn();
          }
        },
        zoomOut() {
          if (activeEngine === 'google' && googleMapRef.current?.getZoom && googleMapRef.current?.setZoom) {
            const z = googleMapRef.current.getZoom() ?? 15;
            googleMapRef.current.setZoom(Math.max(12, z - 1));
          } else if (leafletMapRef.current) {
            leafletMapRef.current.zoomOut();
          }
        },
      }),
      [activeEngine]
    );

    const centerLat = props.center[0];
    const centerLng = props.center[1];

    // Google Maps Provider
    useEffect(() => {
      if (activeEngine !== 'google' || !GOOGLE_MAPS_KEY || !containerRef.current) return;
      let cancelled = false;

      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
      }

      const initGoogle = () => {
        if (cancelled || !containerRef.current) return;
        const g = (window as GoogleMapsWin).google?.maps;
        if (!g) {
          setActiveEngine('osm');
          return;
        }
        try {
          const map = new g.Map(containerRef.current, {
            center: { lat: centerLat, lng: centerLng },
            zoom: props.radiusMeters <= 500 ? 15 : 14,
            disableDefaultUI: true,
            zoomControl: true,
            styles: GOOGLE_MONO_STYLE,
          });
          googleMapRef.current = map;

          new g.Circle({
            map,
            center: { lat: centerLat, lng: centerLng },
            radius: props.totalRadiusMeters,
            strokeColor: '#111111',
            strokeOpacity: 0.72,
            strokeWeight: 2,
            fillColor: '#10B981',
            fillOpacity: 0.04,
          });

          new g.Circle({
            map,
            center: { lat: centerLat, lng: centerLng },
            radius: props.campusEdgeRadiusMeters,
            strokeColor: '#16A34A',
            strokeOpacity: 0.92,
            strokeWeight: 2.2,
            fillColor: '#22C55E',
            fillOpacity: 0.22,
          });

          if (props.locationSharing) {
            for (const pin of props.pins) {
              const doodle = DOODLE_LIST[((pin.doodleIdx % 35) + 35) % 35] ?? DOODLE_LIST[0];
              const gMarker = new g.Marker({
                map,
                position: { lat: pin.lat, lng: pin.lng },
                title: pin.name,
                label: {
                  text: pin.name,
                  color: '#111111',
                  fontSize: '10px',
                  fontWeight: '700',
                },
                icon: {
                  url: `/assets/doodles/doodle_${doodle.no}.png`,
                  scaledSize: { width: 32, height: 32 },
                },
              });
              gMarker.addListener?.('click', () => {
                onSelectPinRef.current(pin.id);
              });
            }
          }
        } catch {
          if (!cancelled) setActiveEngine('osm');
        }
      };

      const gWin = window as GoogleMapsWin;
      if (gWin.google?.maps) {
        initGoogle();
        return () => {
          cancelled = true;
        };
      }

      const existing = document.getElementById('komanavi-gmaps-sdk') as HTMLScriptElement | null;
      if (existing) {
        existing.addEventListener('load', initGoogle, { once: true });
        return () => {
          cancelled = true;
        };
      }

      const script = document.createElement('script');
      script.id = 'komanavi-gmaps-sdk';
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_MAPS_KEY)}`;
      script.async = true;
      script.onload = initGoogle;
      script.onerror = () => {
        if (!cancelled) setActiveEngine('osm');
      };
      document.head.appendChild(script);

      return () => {
        cancelled = true;
      };
    }, [
      activeEngine,
      centerLat,
      centerLng,
      props.totalRadiusMeters,
      props.campusEdgeRadiusMeters,
      props.radiusMeters,
      props.locationSharing,
      props.pins,
      props.activePinId,
    ]);

    // OpenStreetMap / Leaflet Free Provider
    useEffect(() => {
      if (activeEngine !== 'osm' || !containerRef.current) return;
      let disposed = false;
      let invalidateTimer: ReturnType<typeof setTimeout> | null = null;
      googleMapRef.current = null;

      const mountLeaflet = async () => {
        try {
          const L = (await import('leaflet')).default;
          if (disposed || !containerRef.current) return;

          if (leafletMapRef.current) {
            leafletMapRef.current.remove();
            leafletMapRef.current = null;
          }

          const padMeters = Math.round(props.radiusMeters * 1.35);
          const latDelta = padMeters / 111320;
          const lngDelta = padMeters / (111320 * Math.max(0.25, Math.cos((centerLat * Math.PI) / 180)));
          const campusBounds = L.latLngBounds(
            [centerLat - latDelta, centerLng - lngDelta],
            [centerLat + latDelta, centerLng + lngDelta]
          );
          const minAllowedZoom = props.radiusMeters <= 500 ? 15 : props.radiusMeters <= 1000 ? 14 : 13;

          const map = L.map(containerRef.current, {
            center: [centerLat, centerLng],
            zoom: minAllowedZoom,
            minZoom: minAllowedZoom,
            maxZoom: 18,
            maxBounds: campusBounds,
            maxBoundsViscosity: 1.0,
            zoomControl: false,
            attributionControl: true,
          });
          leafletMapRef.current = map;

          L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '© OpenStreetMap',
            maxZoom: 18,
          }).addTo(map);

          const outerCircleLayer = L.circle([centerLat, centerLng], {
            radius: props.radiusMeters,
            color: '#111111',
            weight: 1.8,
            dashArray: '6 5',
            fillColor: '#10B981',
            fillOpacity: 0.05,
          }).addTo(map);

          if (props.locationSharing) {
            for (const pin of props.pins) {
              const isSel = pin.id === props.activePinId;
              const doodle = DOODLE_LIST[((pin.doodleIdx % 35) + 35) % 35] ?? DOODLE_LIST[0];
              const safeName = escapeHtmlAttr(pin.name);
              const icon = L.divIcon({
                className: 'komanavi-zone-marker',
                html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-58%);cursor:pointer;">
                  <div style="width:32px;height:32px;border-radius:9999px;background:#ffffff;border:2px solid ${
                    isSel ? '#111111' : '#10B981'
                  };box-shadow:0 3px 8px rgba(0,0,0,0.22);display:flex;align-items:center;justify-content:center;overflow:hidden;">
                    <img src="/assets/doodles/doodle_${doodle.no}.png" alt="${safeName}" style="width:24px;height:24px;object-fit:contain;" />
                  </div>
                  <div style="margin-top:3px;padding:1px 7px;border-radius:9999px;background:${
                    isSel ? '#111111' : '#ffffff'
                  };border:1px solid ${
                    isSel ? '#111111' : '#d4d4d8'
                  };font-size:10px;font-weight:700;color:${
                    isSel ? '#ffffff' : '#111111'
                  };white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.12);">${safeName}</div>
                </div>`,
                iconSize: [0, 0],
              });

              const marker = L.marker([pin.lat, pin.lng], { icon }).addTo(map);
              marker.on('click', () => {
                onSelectPinRef.current(pin.id);
              });
            }
          }

          map.fitBounds(outerCircleLayer.getBounds(), { padding: [22, 22] });
          invalidateTimer = setTimeout(() => {
            if (!disposed && leafletMapRef.current === map) {
              map.invalidateSize();
            }
          }, 120);
        } catch {
          // Guard against non-DOM / SSR environments so switching providers never throws
        }
      };

      void mountLeaflet();

      return () => {
        disposed = true;
        if (invalidateTimer) clearTimeout(invalidateTimer);
        if (leafletMapRef.current) {
          leafletMapRef.current.remove();
          leafletMapRef.current = null;
        }
      };
    }, [
      activeEngine,
      centerLat,
      centerLng,
      props.radiusMeters,
      props.locationSharing,
      props.pins,
      props.activePinId,
    ]);

    return (
      <div
        ref={containerRef}
        data-map-provider={activeEngine}
        className="komanavi-leaflet w-full h-full z-0"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(228,228,231,0.5) 1px, transparent 1px), linear-gradient(to bottom, rgba(228,228,231,0.5) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
        }}
      />
    );
  }
);
