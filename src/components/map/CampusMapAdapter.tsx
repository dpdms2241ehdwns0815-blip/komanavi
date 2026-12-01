'use client';

import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { DOODLE_LIST } from '@/data/constants';
import type { MapRadiusMeters } from '@/types/komanavi';

export type MapProvider = 'osm';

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
  pickerPin?: [number, number] | null;
  onMapClick?: (lat: number, lng: number) => void;
  onSelectPin: (pinId: string) => void;
  onEngineChange?: (engine: MapProvider) => void;
}

export function resolveConfiguredMapProvider(): MapProvider {
  return 'osm';
}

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
    const containerRef = useRef<HTMLDivElement | null>(null);
    const leafletMapRef = useRef<import('leaflet').Map | null>(null);

    const onSelectPinRef = useRef(props.onSelectPin);
    onSelectPinRef.current = props.onSelectPin;
    const onMapClickRef = useRef(props.onMapClick);
    onMapClickRef.current = props.onMapClick;
    const onEngineChangeRef = useRef(props.onEngineChange);
    onEngineChangeRef.current = props.onEngineChange;

    useEffect(() => {
      onEngineChangeRef.current?.('osm');
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        panTo(lat: number, lng: number) {
          leafletMapRef.current?.panTo([lat, lng]);
        },
        zoomIn() {
          leafletMapRef.current?.zoomIn();
        },
        zoomOut() {
          leafletMapRef.current?.zoomOut();
        },
      }),
      []
    );

    const centerLat = props.center[0];
    const centerLng = props.center[1];

    useEffect(() => {
      if (!containerRef.current) return;
      let disposed = false;
      let invalidateTimer: ReturnType<typeof setTimeout> | null = null;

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

          if (props.pickerPin) {
            const pIcon = L.divIcon({
              className: 'komanavi-picker-marker',
              html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);pointer-events:none;">
                <div style="padding:3px 9px;border-radius:9999px;background:#111111;color:#ffffff;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 4px 10px rgba(0,0,0,0.28);">待ち合わせピン</div>
                <div style="width:16px;height:16px;margin-top:3px;border-radius:9999px;background:#10B981;border:3px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.35);"></div>
              </div>`,
              iconSize: [0, 0],
            });
            L.marker(props.pickerPin, { icon: pIcon }).addTo(map);
          }

          if (props.onMapClick) {
            map.on('click', (ev) => {
              onMapClickRef.current?.(ev.latlng.lat, ev.latlng.lng);
            });
          }

          map.fitBounds(outerCircleLayer.getBounds(), { padding: [22, 22] });
          invalidateTimer = setTimeout(() => {
            if (!disposed && leafletMapRef.current === map) {
              map.invalidateSize();
            }
          }, 120);
        } catch {
          // Guard against non-DOM / SSR environments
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
      centerLat,
      centerLng,
      props.radiusMeters,
      props.locationSharing,
      props.pins,
      props.activePinId,
      props.pickerPin?.[0],
      props.pickerPin?.[1],
    ]);

    return (
      <div
        ref={containerRef}
        data-map-provider="osm"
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
