'use client';

import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { DOODLE_LIST } from '@/data/constants';
import { normalizeWorldCoordinates } from '@/lib/fleaMeetupSpot';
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
  setView: (lat: number, lng: number, zoom?: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

export interface CampusMapAdapterProps {
  center: [number, number];
  totalRadiusMeters: number;
  campusEdgeRadiusMeters: number;
  radiusMeters: MapRadiusMeters | 0;
  locationSharing: boolean;
  pins: CampusMapPinItem[];
  activePinId: string | null;
  provider?: MapProvider;
  pickerPin?: [number, number] | null;
  freeZoom?: boolean;
  initialZoom?: number;
  onMapClick?: (lat: number, lng: number) => void;
  onSelectPin?: (pinId: string) => void;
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
    const leafletModuleRef = useRef<typeof import('leaflet') | null>(null);
    const circleLayerRef = useRef<import('leaflet').LayerGroup | null>(null);
    const pinsLayerRef = useRef<import('leaflet').LayerGroup | null>(null);
    const pickerLayerRef = useRef<import('leaflet').LayerGroup | null>(null);

    const onSelectPinRef = useRef(props.onSelectPin);
    onSelectPinRef.current = props.onSelectPin;
    const onMapClickRef = useRef(props.onMapClick);
    onMapClickRef.current = props.onMapClick;
    const onEngineChangeRef = useRef(props.onEngineChange);
    onEngineChangeRef.current = props.onEngineChange;

    const latestPropsRef = useRef(props);
    latestPropsRef.current = props;

    useEffect(() => {
      onEngineChangeRef.current?.('osm');
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        panTo(lat: number, lng: number) {
          leafletMapRef.current?.panTo([lat, lng]);
        },
        setView(lat: number, lng: number, zoom?: number) {
          const map = leafletMapRef.current;
          if (!map) return;
          if (typeof zoom === 'number' && Number.isFinite(zoom)) {
            map.setView([lat, lng], zoom, { animate: true });
          } else {
            map.panTo([lat, lng]);
          }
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

    const syncPinsLayer = () => {
      const L = leafletModuleRef.current;
      const pinsLayer = pinsLayerRef.current;
      if (!L || !pinsLayer) return;
      pinsLayer.clearLayers();
      const { locationSharing, pins, activePinId } = latestPropsRef.current;
      if (!locationSharing) return;

      for (const pin of pins) {
        const isSel = pin.id === activePinId;
        const doodle = DOODLE_LIST[((pin.doodleIdx % 35) + 35) % 35] ?? DOODLE_LIST[0];
        const safeName = escapeHtmlAttr(pin.name);
        const icon = L.divIcon({
          className: 'komanavi-zone-marker',
          html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-58%);cursor:pointer;">
            <div style="width:32px;height:32px;border-radius:9999px;background:#ffffff;border:2px solid ${
              isSel ? '#191F28' : '#03B26C'
            };box-shadow:0 3px 8px rgba(0,0,0,0.22);display:flex;align-items:center;justify-content:center;overflow:hidden;">
              <img src="/assets/doodles/doodle_${doodle.no}.png" alt="${safeName}" loading="lazy" decoding="async" style="width:24px;height:24px;object-fit:contain;" />
            </div>
            <div style="margin-top:3px;padding:1px 7px;border-radius:9999px;background:${
              isSel ? '#191F28' : '#ffffff'
            };border:1px solid ${
              isSel ? '#191F28' : '#D1D6DB'
            };font-size:10px;font-weight:700;color:${
              isSel ? '#ffffff' : '#191F28'
            };white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.12);">${safeName}</div>
          </div>`,
          iconSize: [0, 0],
        });

        const marker = L.marker([pin.lat, pin.lng], { icon });
        marker.on('click', (ev) => {
          L.DomEvent.stopPropagation(ev);
          onSelectPinRef.current?.(pin.id);
        });
        marker.addTo(pinsLayer);
      }
    };

    const syncPickerLayer = () => {
      const L = leafletModuleRef.current;
      const pickerLayer = pickerLayerRef.current;
      if (!L || !pickerLayer) return;
      pickerLayer.clearLayers();
      const { pickerPin } = latestPropsRef.current;
      if (!pickerPin) return;

      const pIcon = L.divIcon({
        className: 'komanavi-picker-marker',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);pointer-events:none;">
          <div style="padding:3px 9px;border-radius:9999px;background:#191F28;color:#ffffff;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 4px 10px rgba(0,0,0,0.28);">待ち合わせピン</div>
          <svg width="28" height="30" viewBox="0 0 24 24" style="display:block;margin-top:2px;filter:drop-shadow(0 3px 6px rgba(0,0,0,0.28));overflow:visible;" aria-hidden="true">
            <path d="M12 21.4c-.45 0-.88-.2-1.18-.52C8.35 18.2 5.2 14.3 5.2 10.2a6.8 6.8 0 1 1 13.6 0c0 4.1-3.15 8-5.62 10.68-.3.32-.73.52-1.18.52Z" fill="#F04452" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            <circle cx="12" cy="10.2" r="2.5" fill="#ffffff" />
          </svg>
        </div>`,
        iconSize: [0, 0],
      });
      L.marker(pickerPin, { icon: pIcon, interactive: false }).addTo(pickerLayer);
    };

    const centerLat = props.center[0];
    const centerLng = props.center[1];

    // Mount Leaflet once per center/radius change; overlay updates NEVER reset zoom!
    useEffect(() => {
      if (!containerRef.current) return;
      let disposed = false;
      let invalidateTimer: ReturnType<typeof setTimeout> | null = null;
      let resizeObserver: ResizeObserver | null = null;

      const mountLeaflet = async () => {
        try {
          const L = (await import('leaflet')).default;
          if (disposed || !containerRef.current) return;
          leafletModuleRef.current = L;

          if (leafletMapRef.current) {
            leafletMapRef.current.remove();
            leafletMapRef.current = null;
          }

          const isFreeZoom = Boolean(props.freeZoom);
          const viewW = containerRef.current.clientWidth || 390;
          const viewH = containerRef.current.clientHeight || 520;
          let fitZoom = 16;
          let campusBounds: import('leaflet').LatLngBounds | undefined;
          if (!isFreeZoom) {
            // Fit zoom fractionally so the dashed radius ring keeps the exact same comfortable screen proportion (~70%) across 500m / 1km / 1.5km
            const minSide = Math.max(220, Math.min(viewW, viewH));
            const targetDiameterPx = minSide * 0.7;
            const metersAtZoom0 = 156543.03392 * Math.max(0.25, Math.cos((centerLat * Math.PI) / 180));
            const fitZoomRaw = Math.log2((metersAtZoom0 * targetDiameterPx) / Math.max(100, props.radiusMeters * 2));
            fitZoom = Math.min(18.5, Math.max(11, Math.round(fitZoomRaw * 20) / 20));

            const padLatMeters = Math.round(props.radiusMeters * Math.max(1.45, (viewH / targetDiameterPx) * 1.05));
            const padLngMeters = Math.round(props.radiusMeters * Math.max(1.45, (viewW / targetDiameterPx) * 1.05));
            const latDelta = padLatMeters / 111320;
            const lngDelta = padLngMeters / (111320 * Math.max(0.25, Math.cos((centerLat * Math.PI) / 180)));
            campusBounds = L.latLngBounds(
              [centerLat - latDelta, centerLng - lngDelta],
              [centerLat + latDelta, centerLng + lngDelta]
            );
          }

          const startZoom = props.initialZoom ?? (isFreeZoom ? 16 : fitZoom);
          // Allow wide global zooming when freeZoom is enabled (zero radius or bounds restriction)
          const minAllowedZoom = isFreeZoom ? 2 : startZoom;
          const startCenter: [number, number] =
            isFreeZoom && props.pickerPin ? props.pickerPin : [centerLat, centerLng];

          const map = L.map(containerRef.current, {
            center: startCenter,
            zoom: startZoom,
            minZoom: minAllowedZoom,
            maxZoom: 19,
            zoomSnap: 0.05,
            zoomDelta: 0.5,
            maxBounds: isFreeZoom ? undefined : campusBounds,
            maxBoundsViscosity: isFreeZoom ? 0 : 0.85,
            worldCopyJump: isFreeZoom,
            scrollWheelZoom: true,
            touchZoom: true,
            bounceAtZoomLimits: false,
            dragging: true,
            doubleClickZoom: true,
            zoomControl: false,
            attributionControl: true,
          });
          leafletMapRef.current = map;

          L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '© OpenStreetMap',
            maxZoom: 19,
          }).addTo(map);

          const circleLayer = L.layerGroup().addTo(map);
          const pinsLayer = L.layerGroup().addTo(map);
          const pickerLayer = L.layerGroup().addTo(map);
          circleLayerRef.current = circleLayer;
          pinsLayerRef.current = pinsLayer;
          pickerLayerRef.current = pickerLayer;

          // Single circular campus radius ring only when constrained (!freeZoom)
          if (!props.freeZoom && props.radiusMeters > 0) {
            L.circle([centerLat, centerLng], {
              radius: props.radiusMeters,
              color: '#191F28',
              weight: 1.8,
              dashArray: '6 5',
              fillColor: '#03B26C',
              fillOpacity: 0.05,
              interactive: false,
            }).addTo(circleLayer);
          }

          // At minimum campus zoom, swiping in any direction smoothly snaps back to campus center
          if (!props.freeZoom) {
            let userDragged = false;
            const centerLatLng = L.latLng(centerLat, centerLng);
            const recenterIfAtMinZoom = () => {
              if (disposed || map.getZoom() > minAllowedZoom + 0.05) return;
              if (map.getCenter().distanceTo(centerLatLng) > 3) {
                map.panTo(centerLatLng, { animate: true, duration: 0.28, easeLinearity: 0.25 });
              }
            };
            map.on('dragstart', () => {
              userDragged = true;
            });
            map.on('dragend', () => {
              if (map.getZoom() <= minAllowedZoom + 0.05) {
                userDragged = false;
                map.stop();
                recenterIfAtMinZoom();
              }
            });
            map.on('moveend', () => {
              if (!userDragged) return;
              userDragged = false;
              recenterIfAtMinZoom();
            });
            map.on('zoomend', () => {
              recenterIfAtMinZoom();
            });
          }

          map.on('click', (ev) => {
            if (!onMapClickRef.current) return;
            const norm = normalizeWorldCoordinates(ev.latlng.lat, ev.latlng.lng);
            if (norm) {
              onMapClickRef.current(norm.lat, norm.lng);
            } else {
              onMapClickRef.current(ev.latlng.lat, ev.latlng.lng);
            }
          });

          syncPinsLayer();
          syncPickerLayer();

          map.setView(startCenter, startZoom);
          invalidateTimer = setTimeout(() => {
            if (!disposed && leafletMapRef.current === map) {
              map.invalidateSize({ animate: false });
            }
          }, 120);
          if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
            resizeObserver = new ResizeObserver(() => {
              if (!disposed && leafletMapRef.current === map) {
                map.invalidateSize({ animate: false });
              }
            });
            resizeObserver.observe(containerRef.current);
          }
        } catch {
          // Guard against non-DOM / SSR environments
        }
      };

      void mountLeaflet();

      return () => {
        disposed = true;
        if (invalidateTimer) clearTimeout(invalidateTimer);
        if (resizeObserver) {
          resizeObserver.disconnect();
          resizeObserver = null;
        }
        circleLayerRef.current = null;
        pinsLayerRef.current = null;
        pickerLayerRef.current = null;
        if (leafletMapRef.current) {
          leafletMapRef.current.remove();
          leafletMapRef.current = null;
        }
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [centerLat, centerLng, props.radiusMeters]);

    useEffect(() => {
      syncPinsLayer();
    }, [props.locationSharing, props.pins, props.activePinId]);

    const pickerLat = props.pickerPin?.[0];
    const pickerLng = props.pickerPin?.[1];
    useEffect(() => {
      syncPickerLayer();
    }, [pickerLat, pickerLng]);

    return (
      <div
        ref={containerRef}
        data-map-provider="osm"
        data-no-chat-drawer-swipe="true"
        data-no-chapter-swipe="strict"
        data-no-sheet-drag="true"
        className="komanavi-leaflet w-full h-full z-0"
        style={{
          touchAction: 'none',
          backgroundImage:
            'linear-gradient(to right, rgba(229,232,235,0.5) 1px, transparent 1px), linear-gradient(to bottom, rgba(229,232,235,0.5) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
        }}
      />
    );
  }
);
