'use client';

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import { DOODLE_LIST } from '@/data/constants';
import { normalizeWorldCoordinates } from '@/lib/fleaMeetupSpot';
import { clampCoordinateToRadius, computeRadiusBoundingBox } from '@/lib/geo';
import { computeAllowedPanRadiusMeters, computeCampusFitZoom } from '@/lib/nativeGoogleMaps';
import type { MapRadiusMeters } from '@/types/komanavi';

interface LeafletMapPinItem {
  id: string;
  name: string;
  lat: number;
  lng: number;
  doodleIdx: number;
}

interface LeafletMapSurfaceProps {
  center: [number, number];
  radiusMeters: MapRadiusMeters | 0;
  pins: LeafletMapPinItem[];
  activePinId: string | null;
  pickerPin?: [number, number] | null;
  pickerLabel?: string | null;
  hidePickerMarker?: boolean;
  freeZoom?: boolean;
  initialZoom?: number;
  onMapClick?: (lat: number, lng: number) => void;
  onCenterChange?: (lat: number, lng: number) => void;
  onSelectPin?: (pinId: string) => void;
}

export interface LeafletMapSurfaceHandle {
  panTo: (lat: number, lng: number) => void;
  setView: (lat: number, lng: number, zoom?: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

function escapeHtmlAttr(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const LeafletMapSurface = forwardRef<LeafletMapSurfaceHandle, LeafletMapSurfaceProps>(
  function LeafletMapSurface(props, ref) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const leafletMapRef = useRef<import('leaflet').Map | null>(null);
    const leafletModuleRef = useRef<typeof import('leaflet') | null>(null);
    const circleLayerRef = useRef<import('leaflet').LayerGroup | null>(null);
    const pinsLayerRef = useRef<import('leaflet').LayerGroup | null>(null);
    const pickerLayerRef = useRef<import('leaflet').LayerGroup | null>(null);
    const minAllowedZoomRef = useRef<number>(16);
    const programmaticMoveRef = useRef(false);

    const latestPropsRef = useRef(props);
    latestPropsRef.current = props;
    const onMapClickRef = useRef(props.onMapClick);
    onMapClickRef.current = props.onMapClick;
    const onCenterChangeRef = useRef(props.onCenterChange);
    onCenterChangeRef.current = props.onCenterChange;
    const onSelectPinRef = useRef(props.onSelectPin);
    onSelectPinRef.current = props.onSelectPin;

    const syncPinsLayer = useCallback(() => {
      const L = leafletModuleRef.current;
      const pinsLayer = pinsLayerRef.current;
      if (!L || !pinsLayer) return;
      pinsLayer.clearLayers();
      const { pins, activePinId } = latestPropsRef.current;

      for (const pin of pins) {
        const isSel = pin.id === activePinId;
        const doodle = DOODLE_LIST[((pin.doodleIdx % 35) + 35) % 35] ?? DOODLE_LIST[0];
        const safeName = escapeHtmlAttr(pin.name);
        const icon = L.divIcon({
          className: 'komanavi-zone-marker',
          html: `<div style="display:flex;flex-direction:column;align-items:center;padding-top:6px;cursor:pointer;">
            <div style="width:32px;height:32px;border-radius:9999px;background:#ffffff;border:2px solid ${
              isSel ? '#191F28' : '#03B26C'
            };box-shadow:0 3px 8px rgba(0,0,0,0.22);display:flex;align-items:center;justify-content:center;overflow:hidden;">
              <img src="/assets/doodles/doodle_${doodle.no}.png" alt="${safeName}" loading="lazy" decoding="async" style="width:24px;height:24px;object-fit:contain;" />
            </div>
            <div style="margin-top:3px;max-width:140px;padding:1px 7px;border-radius:9999px;background:${
              isSel ? '#191F28' : '#ffffff'
            };border:1px solid ${
              isSel ? '#191F28' : '#D1D6DB'
            };font-size:10px;font-weight:700;color:${
              isSel ? '#ffffff' : '#191F28'
            };white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 2px 6px rgba(0,0,0,0.12);">${safeName}</div>
          </div>`,
          iconSize: [44, 44],
          iconAnchor: [22, 36],
        });

        const marker = L.marker([pin.lat, pin.lng], { icon });
        marker.on('click', (ev) => {
          L.DomEvent.stopPropagation(ev);
          onSelectPinRef.current?.(pin.id);
        });
        marker.addTo(pinsLayer);
      }
    }, []);

    const syncPickerLayer = useCallback(() => {
      const L = leafletModuleRef.current;
      const pickerLayer = pickerLayerRef.current;
      if (!L || !pickerLayer) return;
      pickerLayer.clearLayers();
      const { pickerPin, pickerLabel, hidePickerMarker } = latestPropsRef.current;
      if (!pickerPin || hidePickerMarker) return;

      const safePinLabel = escapeHtmlAttr((pickerLabel?.trim() || '選択地点').slice(0, 26));
      const pIcon = L.divIcon({
        className: 'komanavi-picker-marker',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);pointer-events:none;">
          <div style="max-width:190px;overflow:hidden;text-overflow:ellipsis;padding:3px 9px;border-radius:9999px;background:#191F28;color:#ffffff;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 4px 10px rgba(0,0,0,0.28);">${safePinLabel}</div>
          <svg width="28" height="30" viewBox="0 0 24 24" style="display:block;margin-top:2px;filter:drop-shadow(0 3px 6px rgba(0,0,0,0.28));overflow:visible;" aria-hidden="true">
            <path d="M12 21.4c-.45 0-.88-.2-1.18-.52C8.35 18.2 5.2 14.3 5.2 10.2a6.8 6.8 0 1 1 13.6 0c0 4.1-3.15 8-5.62 10.68-.3.32-.73.52-1.18.52Z" fill="#F04452" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            <circle cx="12" cy="10.2" r="2.5" fill="#ffffff" />
          </svg>
        </div>`,
        iconSize: [0, 0],
      });
      L.marker(pickerPin, { icon: pIcon, interactive: false }).addTo(pickerLayer);
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        panTo(lat, lng) {
          const snap = latestPropsRef.current;
          const clamped =
            !snap.freeZoom && snap.radiusMeters > 0
              ? clampCoordinateToRadius(snap.center, [lat, lng], snap.radiusMeters)
              : { lat, lng };
          if (!leafletMapRef.current) return;
          programmaticMoveRef.current = true;
          leafletMapRef.current.panTo([clamped.lat, clamped.lng]);
        },
        setView(lat, lng, zoom) {
          const snap = latestPropsRef.current;
          const clamped =
            !snap.freeZoom && snap.radiusMeters > 0
              ? clampCoordinateToRadius(snap.center, [lat, lng], snap.radiusMeters)
              : { lat, lng };
          const map = leafletMapRef.current;
          if (!map) return;
          programmaticMoveRef.current = true;
          if (typeof zoom === 'number' && Number.isFinite(zoom)) {
            const nextZoom = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), zoom));
            map.setView([clamped.lat, clamped.lng], nextZoom, { animate: true });
          } else {
            map.panTo([clamped.lat, clamped.lng]);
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

    const syncRadiusAndBounds = useCallback((animateView: boolean) => {
      const L = leafletModuleRef.current;
      const map = leafletMapRef.current;
      const circleLayer = circleLayerRef.current;
      if (!L || !map || !circleLayer) return;
      const snap = latestPropsRef.current;
      const [cLat, cLng] = snap.center;
      const isFreeZoom = Boolean(snap.freeZoom);

      circleLayer.clearLayers();
      if (!isFreeZoom && snap.radiusMeters > 0) {
        L.circle([cLat, cLng], {
          radius: snap.radiusMeters,
          color: '#191F28',
          weight: 1.8,
          dashArray: '6 5',
          fillColor: '#03B26C',
          fillOpacity: 0.05,
          interactive: false,
        }).addTo(circleLayer);
      }

      if (!isFreeZoom) {
        const viewW = containerRef.current?.clientWidth || 390;
        const viewH = containerRef.current?.clientHeight || 520;
        const fitZoom = computeCampusFitZoom(cLat, snap.radiusMeters, viewW, viewH);
        const bbox = computeRadiusBoundingBox(
          [cLat, cLng],
          Math.max(40, Math.round(snap.radiusMeters * 0.92))
        );
        const campusBounds = L.latLngBounds([bbox.south, bbox.west], [bbox.north, bbox.east]);
        const targetZoom = snap.initialZoom ?? fitZoom;
        minAllowedZoomRef.current = targetZoom;
        map.setMinZoom(targetZoom);
        map.setMaxBounds(campusBounds);
        programmaticMoveRef.current = true;
        map.setView([cLat, cLng], targetZoom, { animate: animateView });
      }
    }, []);

    const centerLat = props.center[0];
    const centerLng = props.center[1];

    useEffect(() => {
      if (!containerRef.current) return;
      let disposed = false;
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

          const initSnap = latestPropsRef.current;
          const isFreeZoom = Boolean(initSnap.freeZoom);
          const viewW = containerRef.current.clientWidth || 390;
          const viewH = containerRef.current.clientHeight || 520;
          let fitZoom = 16;
          let campusBounds: import('leaflet').LatLngBounds | undefined;
          if (!isFreeZoom) {
            fitZoom = computeCampusFitZoom(centerLat, initSnap.radiusMeters, viewW, viewH);
            const bbox = computeRadiusBoundingBox(
              [centerLat, centerLng],
              Math.max(40, Math.round(initSnap.radiusMeters * 0.92))
            );
            campusBounds = L.latLngBounds([bbox.south, bbox.west], [bbox.north, bbox.east]);
          }

          const startZoom = initSnap.initialZoom ?? (isFreeZoom ? 16 : fitZoom);
          // Allow wide global zooming when freeZoom is enabled (zero radius or bounds restriction)
          const minAllowedZoom = isFreeZoom ? 2 : startZoom;
          minAllowedZoomRef.current = minAllowedZoom;
          const startCenter: [number, number] =
            isFreeZoom && initSnap.pickerPin ? initSnap.pickerPin : [centerLat, centerLng];

          const map = L.map(containerRef.current, {
            center: startCenter,
            zoom: startZoom,
            minZoom: minAllowedZoom,
            maxZoom: 19,
            preferCanvas: true,
            zoomSnap: 0.05,
            zoomDelta: 0.5,
            maxBounds: isFreeZoom ? undefined : campusBounds,
            maxBoundsViscosity: isFreeZoom ? 0 : 1.0,
            worldCopyJump: isFreeZoom,
            scrollWheelZoom: true,
            wheelDebounceTime: 20,
            wheelPxPerZoomLevel: 90,
            touchZoom: true,
            bounceAtZoomLimits: !isFreeZoom,
            dragging: true,
            inertia: true,
            inertiaDeceleration: 2400,
            inertiaMaxSpeed: 1800,
            doubleClickZoom: true,
            zoomControl: false,
            attributionControl: true,
          });
          leafletMapRef.current = map;

          L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '© OpenStreetMap',
            maxZoom: 19,
            keepBuffer: 2,
            updateWhenIdle: true,
            updateWhenZooming: false,
          }).addTo(map);

          const circleLayer = L.layerGroup().addTo(map);
          const pinsLayer = L.layerGroup().addTo(map);
          const pickerLayer = L.layerGroup().addTo(map);
          circleLayerRef.current = circleLayer;
          pinsLayerRef.current = pinsLayer;
          pickerLayerRef.current = pickerLayer;

          // Single circular campus radius ring only when constrained (!freeZoom)
          if (!isFreeZoom && initSnap.radiusMeters > 0) {
            L.circle([centerLat, centerLng], {
              radius: initSnap.radiusMeters,
              color: '#191F28',
              weight: 1.8,
              dashArray: '6 5',
              fillColor: '#03B26C',
              fillOpacity: 0.05,
              interactive: false,
            }).addTo(circleLayer);
          }

          if (!isFreeZoom) {
            let userDragged = false;
            const centerLatLng = L.latLng(centerLat, centerLng);
            const clampLeafletCenterToRadius = () => {
              if (disposed) return;
              const activeMinZoom = minAllowedZoomRef.current;
              const activeRadius = latestPropsRef.current.radiusMeters;
              if (map.getZoom() < activeMinZoom) {
                map.setView(centerLatLng, activeMinZoom, { animate: true });
                return;
              }
              if (map.getZoom() <= activeMinZoom + 0.06) {
                if (map.getCenter().distanceTo(centerLatLng) > 3) {
                  map.panTo(centerLatLng, { animate: true, duration: 0.25, easeLinearity: 0.25 });
                }
                return;
              }
              if (activeRadius > 0) {
                const allowedPanMeters = computeAllowedPanRadiusMeters(
                  activeRadius,
                  map.getZoom(),
                  activeMinZoom
                );
                if (allowedPanMeters <= 1) {
                  if (map.getCenter().distanceTo(centerLatLng) > 3) {
                    map.panTo(centerLatLng, { animate: true, duration: 0.2, easeLinearity: 0.25 });
                  }
                  return;
                }
                const c = map.getCenter();
                const clamped = clampCoordinateToRadius([centerLat, centerLng], [c.lat, c.lng], allowedPanMeters);
                if (clamped.clamped) {
                  map.panTo([clamped.lat, clamped.lng], { animate: true, duration: 0.19, easeLinearity: 0.25 });
                }
              }
            };
            map.on('dragstart', () => {
              userDragged = true;
            });
            map.on('dragend', () => {
              userDragged = false;
              clampLeafletCenterToRadius();
            });
            map.on('moveend', () => {
              if (!userDragged) return;
              userDragged = false;
              clampLeafletCenterToRadius();
            });
            map.on('zoomend', () => {
              clampLeafletCenterToRadius();
            });
          } else {
            let userMovedFreeMap = false;
            map.on('dragstart', () => {
              userMovedFreeMap = true;
            });
            map.on('moveend', () => {
              if (programmaticMoveRef.current) {
                programmaticMoveRef.current = false;
                userMovedFreeMap = false;
                return;
              }
              if (!userMovedFreeMap || !onCenterChangeRef.current) return;
              userMovedFreeMap = false;
              const centerPoint = map.getCenter();
              const norm = normalizeWorldCoordinates(centerPoint.lat, centerPoint.lng);
              onCenterChangeRef.current(norm?.lat ?? centerPoint.lat, norm?.lng ?? centerPoint.lng);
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

          if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
            resizeObserver = new ResizeObserver(() => {
              if (!disposed && leafletMapRef.current === map && containerRef.current?.clientWidth && containerRef.current.clientHeight) {
                map.invalidateSize({ animate: false, debounceMoveend: true });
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
    }, [centerLat, centerLng, props.freeZoom]);

    const prevRadiusRef = useRef(props.radiusMeters);
    useEffect(() => {
      if (prevRadiusRef.current === props.radiusMeters) return;
      prevRadiusRef.current = props.radiusMeters;
      syncRadiusAndBounds(true);
    }, [props.radiusMeters, syncRadiusAndBounds]);

    useEffect(() => {
      syncPinsLayer();
    }, [props.pins, props.activePinId, syncPinsLayer]);

    const pickerLat = props.pickerPin?.[0];
    const pickerLng = props.pickerPin?.[1];
    useEffect(() => {
      syncPickerLayer();
    }, [pickerLat, pickerLng, props.pickerLabel, props.hidePickerMarker, syncPickerLayer]);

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

export default LeafletMapSurface;
