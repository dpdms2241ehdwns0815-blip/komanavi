'use client';

import React, { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useRef, useState } from 'react';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { DOODLE_LIST } from '@/data/constants';
import { normalizeWorldCoordinates } from '@/lib/fleaMeetupSpot';
import { clampCoordinateToRadius, computeRadiusBoundingBox, distanceMetersBetween } from '@/lib/geo';
import LeafletMapSurface, { type LeafletMapSurfaceHandle } from './LeafletMapSurface';
import {
  acquireNativeMapTransparency,
  applyNativeMapCameraConstraints,
  buildNativeGoogleMapCreateConfig,
  buildNativeMapSnapshotKey,
  canUseNativeGoogleMaps,
  captureNativeMapSnapshot,
  getCachedNativeMapSnapshot,
  getNativeMapChapterSliding,
  isRectSettledOnScreen,
  releaseNativeMapTransparency,
  renderFriendPinPngDataUrl,
  renderSpotPinPngDataUrl,
  resolveNativeGoogleMapsApiKey,
  setCachedNativeMapSnapshot,
  setNativeMapVisible,
  subscribeNativeMapChapterSliding,
  waitForNativeChapterSlideIdle,
  waitForNativeMapLoaded,
  waitForStableOnScreenBounds,
  type NativeMapTransparencyMode,
} from '@/lib/nativeGoogleMaps';
import type { MapRadiusMeters } from '@/types/komanavi';

export type MapProvider = 'osm' | 'google-native';

export interface CampusMapPoiClickEvent {
  name: string;
  placeId?: string;
  lat: number;
  lng: number;
}

interface MapPoiTapPluginBridge {
  attachPoiListener(options: { mapId: string }): Promise<{ attached: boolean }>;
  detachPoiListener(options: { mapId: string }): Promise<void>;
  addListener(
    eventName: 'onPoiClick',
    listenerFunc: (data: {
      mapId: string;
      placeId?: string;
      name?: string;
      latitude: number;
      longitude: number;
    }) => void
  ): Promise<PluginListenerHandle>;
}

const MapPoiTap = registerPlugin<MapPoiTapPluginBridge>('MapPoiTap');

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
  pickerLabel?: string | null;
  hidePickerMarker?: boolean;
  freeZoom?: boolean;
  initialZoom?: number;
  /** When false on native Google Maps, unmounts the native surface & restores opaque background. */
  active?: boolean;
  /** Disables native map touch input while keeping the map viewport size 100% fixed. */
  touchDisabled?: boolean;
  /** Controls which DOM shell path becomes transparent when native Google Maps is active. */
  transparencyMode?: NativeMapTransparencyMode;
  onMapClick?: (lat: number, lng: number) => void;
  onPoiClick?: (poi: CampusMapPoiClickEvent) => void;
  onCenterChange?: (lat: number, lng: number) => void;
  onSelectPin?: (pinId: string) => void;
  onEngineChange?: (engine: MapProvider) => void;
}

interface NativeGoogleMapHandle {
  enableTouch: () => Promise<void>;
  disableTouch: () => Promise<void>;
  disableScrolling: () => void;
  updateMapBounds?: () => Promise<void> | void;
  addMarkers: (markers: Array<Record<string, unknown>>) => Promise<string[]>;
  removeMarkers: (ids: string[]) => Promise<void>;
  addCircles: (circles: Array<Record<string, unknown>>) => Promise<string[]>;
  removeCircles: (ids: string[]) => Promise<void>;
  setCamera: (config: {
    coordinate?: { lat: number; lng: number };
    zoom?: number;
    animate?: boolean;
  }) => Promise<void>;
  setOnMapClickListener: (cb?: (data: { latitude: number; longitude: number }) => void) => Promise<void>;
  setOnMarkerClickListener: (cb?: (data: { markerId: string }) => void) => Promise<void>;
  setOnBoundsChangedListener?: (
    cb?: (data: { latitude: number; longitude: number; zoom?: number }) => void
  ) => Promise<void>;
  setOnCameraMoveStartedListener: (cb?: (data: { isGesture?: boolean }) => void) => Promise<void>;
  setOnCameraIdleListener: (
    cb?: (data: { latitude: number; longitude: number; zoom?: number }) => void
  ) => Promise<void>;
  destroy: () => Promise<void>;
}

export function resolveConfiguredMapProvider(): MapProvider {
  return canUseNativeGoogleMaps() ? 'google-native' : 'osm';
}

function computeCampusFitZoom(
  centerLat: number,
  radiusMeters: number,
  viewW: number,
  viewH: number
): number {
  const minSide = Math.max(220, Math.min(viewW || 390, viewH || 520));
  const targetDiameterPx = minSide * 0.76;
  const metersAtZoom0 = 156543.03392 * Math.max(0.25, Math.cos((centerLat * Math.PI) / 180));
  const fitZoomRaw = Math.log2((metersAtZoom0 * targetDiameterPx) / Math.max(100, radiusMeters * 2));
  return Math.min(18.5, Math.max(11, Math.round(fitZoomRaw * 20) / 20));
}

export const CampusMapAdapter = forwardRef<CampusMapAdapterHandle, CampusMapAdapterProps>(
  function CampusMapAdapter(props, ref) {
    const reactId = useId();
    const mapInstanceId = `kn_gmap_${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const transparencyOwnerId = `${mapInstanceId}_transparency`;

    const leafletSurfaceRef = useRef<LeafletMapSurfaceHandle | null>(null);
    const nativeHostRef = useRef<HTMLDivElement | null>(null);

    const nativeMapRef = useRef<NativeGoogleMapHandle | null>(null);
    const nativeFriendMarkerIdsRef = useRef<string[]>([]);
    const nativeMarkerToPinIdRef = useRef<Map<string, string>>(new Map());
    const nativePickerMarkerIdsRef = useRef<string[]>([]);
    const nativeCircleIdsRef = useRef<string[]>([]);
    const nativeCameraZoomRef = useRef<number>(props.initialZoom ?? 16);
    const nativeMinZoomRef = useRef<number>(props.freeZoom ? 2 : 14);
    const nativeCameraCenterRef = useRef<[number, number]>(props.center);
    const nativeGestureActiveRef = useRef<boolean>(false);
    const nativePinsSyncSeqRef = useRef<number>(0);
    const nativePickerSyncSeqRef = useRef<number>(0);
    const programmaticMoveRef = useRef<boolean>(false);

    const [nativeFallbackToOsm, setNativeFallbackToOsm] = useState(false);

    const onSelectPinRef = useRef(props.onSelectPin);
    onSelectPinRef.current = props.onSelectPin;
    const onMapClickRef = useRef(props.onMapClick);
    onMapClickRef.current = props.onMapClick;
    const onPoiClickRef = useRef(props.onPoiClick);
    onPoiClickRef.current = props.onPoiClick;
    const onCenterChangeRef = useRef(props.onCenterChange);
    onCenterChangeRef.current = props.onCenterChange;
    const onEngineChangeRef = useRef(props.onEngineChange);
    onEngineChangeRef.current = props.onEngineChange;

    const latestPropsRef = useRef(props);
    latestPropsRef.current = props;

    const requestedProvider = props.provider ?? resolveConfiguredMapProvider();
    const isActive = props.active !== false;
    const activeEngine: MapProvider =
      requestedProvider === 'google-native' && !nativeFallbackToOsm && canUseNativeGoogleMaps()
        ? 'google-native'
        : 'osm';
    const transparencyMode: NativeMapTransparencyMode = props.transparencyMode ?? 'chapter';

    const snapshotKey = buildNativeMapSnapshotKey(props.center, props.radiusMeters);
    const snapshotKeyRef = useRef(snapshotKey);
    snapshotKeyRef.current = snapshotKey;

    const [chapterSliding, setChapterSliding] = useState<boolean>(
      () => transparencyMode === 'chapter' && getNativeMapChapterSliding()
    );
    const effectiveChapterSliding = transparencyMode === 'chapter' && chapterSliding;
    const [snapshotUrl, setSnapshotUrl] = useState<string>(() =>
      transparencyMode === 'chapter' ? getCachedNativeMapSnapshot(snapshotKey, true) : ''
    );
    const [liveMapReadyToReveal, setLiveMapReadyToReveal] = useState<boolean>(false);

    const snapshotTimerRef = useRef<number | null>(null);
    const effectiveChapterSlidingRef = useRef(effectiveChapterSliding);
    effectiveChapterSlidingRef.current = effectiveChapterSliding;
    const liveMapReadyToRevealRef = useRef(liveMapReadyToReveal);
    liveMapReadyToRevealRef.current = liveMapReadyToReveal;

    useEffect(() => {
      if (activeEngine !== 'google-native' || transparencyMode !== 'chapter') {
        setChapterSliding(false);
        return;
      }
      setChapterSliding(getNativeMapChapterSliding());
      return subscribeNativeMapChapterSliding((sliding) => {
        setChapterSliding(sliding);
      });
    }, [activeEngine, transparencyMode]);

    useEffect(() => {
      if (activeEngine !== 'google-native' || transparencyMode !== 'chapter') {
        setSnapshotUrl('');
        return;
      }
      const cached = getCachedNativeMapSnapshot(snapshotKey, false);
      if (cached) {
        setSnapshotUrl(cached);
      } else {
        const fallback = getCachedNativeMapSnapshot(snapshotKey, true);
        if (fallback) {
          setSnapshotUrl((prev) => prev || fallback);
        }
      }
    }, [activeEngine, transparencyMode, snapshotKey]);

    const scheduleSnapshotCapture = useCallback(
      (delayMs = 200) => {
        if (activeEngine !== 'google-native' || transparencyMode !== 'chapter') return;
        if (snapshotTimerRef.current !== null) {
          window.clearTimeout(snapshotTimerRef.current);
          snapshotTimerRef.current = null;
        }
        snapshotTimerRef.current = window.setTimeout(() => {
          snapshotTimerRef.current = null;
          if (
            latestPropsRef.current.active === false ||
            effectiveChapterSlidingRef.current ||
            !liveMapReadyToRevealRef.current ||
            !nativeMapRef.current
          ) {
            return;
          }
          const keyAtStart = snapshotKeyRef.current;
          void captureNativeMapSnapshot(mapInstanceId, { maxWidthPx: 540, quality: 78 }).then((dataUrl) => {
            if (!dataUrl) return;
            setCachedNativeMapSnapshot(keyAtStart, dataUrl);
            if (snapshotKeyRef.current === keyAtStart) {
              setSnapshotUrl(dataUrl);
            }
          });
        }, delayMs);
      },
      [activeEngine, transparencyMode, mapInstanceId]
    );

    useEffect(() => {
      return () => {
        if (snapshotTimerRef.current !== null) {
          window.clearTimeout(snapshotTimerRef.current);
          snapshotTimerRef.current = null;
        }
      };
    }, []);

    useEffect(() => {
      onEngineChangeRef.current?.(activeEngine);
    }, [activeEngine]);

    useImperativeHandle(
      ref,
      () => ({
        panTo(lat: number, lng: number) {
          const snap = latestPropsRef.current;
          const clamped =
            !snap.freeZoom && snap.radiusMeters > 0
              ? clampCoordinateToRadius(snap.center, [lat, lng], snap.radiusMeters)
              : { lat, lng };
          if (nativeMapRef.current) {
            nativeCameraCenterRef.current = [clamped.lat, clamped.lng];
            programmaticMoveRef.current = true;
            void nativeMapRef.current.setCamera({
              coordinate: { lat: clamped.lat, lng: clamped.lng },
              animate: true,
            });
            return;
          }
          leafletSurfaceRef.current?.panTo(lat, lng);
        },
        setView(lat: number, lng: number, zoom?: number) {
          const snap = latestPropsRef.current;
          const clamped =
            !snap.freeZoom && snap.radiusMeters > 0
              ? clampCoordinateToRadius(snap.center, [lat, lng], snap.radiusMeters)
              : { lat, lng };
          if (nativeMapRef.current) {
            const minZoom = snap.freeZoom ? 2 : nativeMinZoomRef.current;
            nativeCameraCenterRef.current = [clamped.lat, clamped.lng];
            const rawZoom = typeof zoom === 'number' && Number.isFinite(zoom) ? zoom : nativeCameraZoomRef.current;
            const nextZoom = Math.min(20, Math.max(minZoom, rawZoom));
            nativeCameraZoomRef.current = nextZoom;
            programmaticMoveRef.current = true;
            void nativeMapRef.current.setCamera({
              coordinate: { lat: clamped.lat, lng: clamped.lng },
              zoom: nextZoom,
              animate: true,
            });
            return;
          }
          leafletSurfaceRef.current?.setView(lat, lng, zoom);
        },
        zoomIn() {
          if (nativeMapRef.current) {
            const nextZoom = Math.min(20, nativeCameraZoomRef.current + 1);
            nativeCameraZoomRef.current = nextZoom;
            programmaticMoveRef.current = true;
            void nativeMapRef.current.setCamera({ zoom: nextZoom, animate: true });
            return;
          }
          leafletSurfaceRef.current?.zoomIn();
        },
        zoomOut() {
          if (nativeMapRef.current) {
            const minZoom = latestPropsRef.current.freeZoom ? 2 : nativeMinZoomRef.current;
            const nextZoom = Math.max(minZoom, nativeCameraZoomRef.current - 1);
            nativeCameraZoomRef.current = nextZoom;
            programmaticMoveRef.current = true;
            const snap = latestPropsRef.current;
            const recenter = !snap.freeZoom && nextZoom <= minZoom + 0.05;
            if (recenter) {
              nativeCameraCenterRef.current = snap.center;
            }
            void nativeMapRef.current.setCamera({
              ...(recenter ? { coordinate: { lat: snap.center[0], lng: snap.center[1] } } : {}),
              zoom: nextZoom,
              animate: true,
            });
            return;
          }
          leafletSurfaceRef.current?.zoomOut();
        },
      }),
      []
    );

    const syncNativeCircle = useCallback(async (map: NativeGoogleMapHandle) => {
      if (nativeCircleIdsRef.current.length > 0) {
        const prevIds = [...nativeCircleIdsRef.current];
        nativeCircleIdsRef.current = [];
        await map.removeCircles(prevIds).catch(() => {});
      }
      const { freeZoom, radiusMeters, center } = latestPropsRef.current;
      if (freeZoom || radiusMeters <= 0) return;
      try {
        const ids = await map.addCircles([
          {
            center: { lat: center[0], lng: center[1] },
            radius: radiusMeters,
            strokeColor: '#191F28',
            strokeWidth: 2,
            strokeWeight: 2,
            fillColor: '#03B26C',
            fillOpacity: 0.08,
            clickable: false,
            tappable: false,
          },
        ]);
        nativeCircleIdsRef.current = ids;
      } catch {
        // Circle overlay is decorative; never block map rendering
      }
    }, []);

    const syncNativePins = useCallback(async (map: NativeGoogleMapHandle) => {
      const seq = ++nativePinsSyncSeqRef.current;
      if (nativeFriendMarkerIdsRef.current.length > 0) {
        const prevIds = [...nativeFriendMarkerIdsRef.current];
        nativeFriendMarkerIdsRef.current = [];
        nativeMarkerToPinIdRef.current.clear();
        await map.removeMarkers(prevIds).catch(() => {});
      }
      if (seq !== nativePinsSyncSeqRef.current) return;

      const { locationSharing, pins, activePinId } = latestPropsRef.current;
      if (!locationSharing || pins.length === 0) return;

      const renderedIcons = await Promise.all(
        pins.map((pin) => {
          const doodle = DOODLE_LIST[((pin.doodleIdx % 35) + 35) % 35] ?? DOODLE_LIST[0];
          return renderFriendPinPngDataUrl({
            doodleNo: doodle.no,
            name: pin.name,
            selected: pin.id === activePinId,
          });
        })
      );
      if (seq !== nativePinsSyncSeqRef.current || nativeMapRef.current !== map) return;

      const markerPayload = pins.map((pin, idx) => {
        const icon = renderedIcons[idx];
        return {
          coordinate: { lat: pin.lat, lng: pin.lng },
          title: pin.name,
          iconUrl: icon.dataUrl || icon.assetFallbackUrl,
          iconSize: { width: icon.width, height: icon.height },
          iconAnchor: icon.anchor,
          zIndex: pin.id === activePinId ? 20 : 10,
        };
      });

      try {
        const createdIds = await map.addMarkers(markerPayload);
        if (seq !== nativePinsSyncSeqRef.current || nativeMapRef.current !== map) {
          await map.removeMarkers(createdIds).catch(() => {});
          return;
        }
        nativeFriendMarkerIdsRef.current = createdIds;
        const nextMap = new Map<string, string>();
        createdIds.forEach((markerId, idx) => {
          const pin = pins[idx];
          if (pin) nextMap.set(markerId, pin.id);
        });
        nativeMarkerToPinIdRef.current = nextMap;
      } catch {
        // Ignore transient marker bridge errors during unmount
      }
    }, []);

    const syncNativePickerMarker = useCallback(async (map: NativeGoogleMapHandle) => {
      const seq = ++nativePickerSyncSeqRef.current;
      if (nativePickerMarkerIdsRef.current.length > 0) {
        const prevIds = [...nativePickerMarkerIdsRef.current];
        nativePickerMarkerIdsRef.current = [];
        await map.removeMarkers(prevIds).catch(() => {});
      }
      if (seq !== nativePickerSyncSeqRef.current) return;

      const { pickerPin, pickerLabel, hidePickerMarker } = latestPropsRef.current;
      if (!pickerPin || hidePickerMarker) return;

      const resolvedTitle = (pickerLabel?.trim() || '選択地点').slice(0, 26);
      const spotIcon = renderSpotPinPngDataUrl(resolvedTitle);
      const markerConfig: Record<string, unknown> = {
        coordinate: { lat: pickerPin[0], lng: pickerPin[1] },
        title: resolvedTitle,
        zIndex: 30,
      };
      if (spotIcon.dataUrl) {
        markerConfig.iconUrl = spotIcon.dataUrl;
        markerConfig.iconSize = { width: spotIcon.width, height: spotIcon.height };
        markerConfig.iconAnchor = spotIcon.anchor;
      } else {
        markerConfig.tintColor = { r: 240, g: 68, b: 82, a: 1 };
      }

      try {
        const ids = await map.addMarkers([markerConfig]);
        if (seq !== nativePickerSyncSeqRef.current || nativeMapRef.current !== map) {
          await map.removeMarkers(ids).catch(() => {});
          return;
        }
        nativePickerMarkerIdsRef.current = ids;
      } catch {
        // Ignore transient marker bridge errors during unmount
      }
    }, []);

    const centerLat = props.center[0];
    const centerLng = props.center[1];

    // Native Google Maps lifecycle: fixed viewport size on mount, zero drag-resize sync,
    // strict transparency acquisition only while active.
    useEffect(() => {
      if (activeEngine !== 'google-native' || !isActive) {
        setLiveMapReadyToReveal(false);
        releaseNativeMapTransparency(transparencyOwnerId);
        return;
      }

      const hostEl = nativeHostRef.current;
      if (!hostEl) return;

      let disposed = false;
      let rafId = 0;
      let createdMap: NativeGoogleMapHandle | null = null;
      let customMapEl: HTMLElement | null = null;
      let boundsSyncTimer: number | null = null;
      let hostResizeObserver: ResizeObserver | null = null;
      let poiListenerHandle: PluginListenerHandle | null = null;

      setLiveMapReadyToReveal(false);
      acquireNativeMapTransparency(transparencyOwnerId, transparencyMode);

      const mountNativeGoogleMap = async () => {
        try {
          const apiKey = resolveNativeGoogleMapsApiKey();
          if (!apiKey) {
            releaseNativeMapTransparency(transparencyOwnerId);
            setNativeFallbackToOsm(true);
            return;
          }

          const { GoogleMap } = await import('@capacitor/google-maps');
          if (disposed || !nativeHostRef.current) return;

          if (transparencyMode === 'chapter') {
            await waitForNativeChapterSlideIdle(520, () => disposed);
            if (disposed || !nativeHostRef.current) return;
          }

          // Wait until horizontal chapter slide / modal entrance settles on-screen so
          // @capacitor/google-maps never locks native MapView margins to an off-screen x/y.
          const settledRect = await waitForStableOnScreenBounds(nativeHostRef.current, {
            maxWaitMs: 650,
            stableFrames: 2,
            isCancelled: () => disposed,
          });
          if (disposed || !nativeHostRef.current) return;

          const rect = settledRect ?? nativeHostRef.current.getBoundingClientRect();
          const fixedWidth = Math.max(1, Math.round(rect.width || nativeHostRef.current.clientWidth || 360));
          const fixedHeight = Math.max(1, Math.round(rect.height || nativeHostRef.current.clientHeight || 480));

          customMapEl = document.createElement('capacitor-google-map');
          customMapEl.style.display = 'block';
          customMapEl.style.width = '100%';
          customMapEl.style.height = '100%';
          customMapEl.style.background = 'transparent';
          nativeHostRef.current.innerHTML = '';
          nativeHostRef.current.appendChild(customMapEl);

          const snap = latestPropsRef.current;
          const isFreeZoom = Boolean(snap.freeZoom);
          const fitZoom = computeCampusFitZoom(snap.center[0], snap.radiusMeters, fixedWidth, fixedHeight);
          const startZoom = snap.initialZoom ?? (isFreeZoom ? 16 : fitZoom);
          const startCenter: [number, number] =
            isFreeZoom && snap.pickerPin ? snap.pickerPin : snap.center;

          nativeMinZoomRef.current = isFreeZoom ? 2 : fitZoom;
          nativeCameraZoomRef.current = startZoom;
          nativeCameraCenterRef.current = startCenter;

          const createConfig = buildNativeGoogleMapCreateConfig({
            center: startCenter,
            zoom: startZoom,
            width: fixedWidth,
            height: fixedHeight,
            x: rect.left,
            y: rect.top,
          });

          const rawMap = await GoogleMap.create({
            id: mapInstanceId,
            element: customMapEl,
            apiKey,
            config: createConfig,
          });

          const map = rawMap as unknown as NativeGoogleMapHandle;
          if (disposed) {
            await map.disableTouch().catch(() => {});
            await map.destroy().catch(() => {});
            return;
          }

          createdMap = map;
          nativeMapRef.current = map;

          // Keep native bounds fixed on mount — disable scroll/drag coordinate chasing to prevent 1-frame lag.
          map.disableScrolling();

          const syncSettledBounds = () => {
            if (disposed || !nativeHostRef.current) return;
            const currentRect = nativeHostRef.current.getBoundingClientRect();
            const viewportW = window.innerWidth || document.documentElement.clientWidth || 0;
            const viewportH = window.innerHeight || document.documentElement.clientHeight || 0;
            if (isRectSettledOnScreen(currentRect, viewportW, viewportH)) {
              void Promise.resolve(map.updateMapBounds?.()).catch(() => {});
            }
          };

          syncSettledBounds();
          boundsSyncTimer = window.setTimeout(syncSettledBounds, 180);

          if (typeof ResizeObserver !== 'undefined' && nativeHostRef.current) {
            hostResizeObserver = new ResizeObserver(() => {
              syncSettledBounds();
            });
            hostResizeObserver.observe(nativeHostRef.current);
          }

          if (effectiveChapterSlidingRef.current) {
            void setNativeMapVisible(mapInstanceId, false);
          }

          if (latestPropsRef.current.touchDisabled || effectiveChapterSlidingRef.current) {
            await map.disableTouch().catch(() => {});
          } else {
            await map.enableTouch().catch(() => {});
          }

          await map.setOnMapClickListener((ev) => {
            if (!onMapClickRef.current) return;
            const norm = normalizeWorldCoordinates(ev.latitude, ev.longitude);
            if (norm) {
              onMapClickRef.current(norm.lat, norm.lng);
            } else {
              onMapClickRef.current(ev.latitude, ev.longitude);
            }
          });

          if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('MapPoiTap')) {
            try {
              poiListenerHandle = await MapPoiTap.addListener('onPoiClick', (ev) => {
                if (disposed || ev.mapId !== mapInstanceId) return;
                const norm = normalizeWorldCoordinates(ev.latitude, ev.longitude);
                const lat = norm ? norm.lat : ev.latitude;
                const lng = norm ? norm.lng : ev.longitude;
                const name = (ev.name ?? '').trim();
                const placeId = (ev.placeId ?? '').trim() || undefined;
                if (name && onPoiClickRef.current) {
                  onPoiClickRef.current({ name, placeId, lat, lng });
                } else if (onMapClickRef.current) {
                  onMapClickRef.current(lat, lng);
                }
              });
              await MapPoiTap.attachPoiListener({ mapId: mapInstanceId });
            } catch {
              // Non-fatal: generic map click still works if native POI bridge is unavailable
            }
          }

          await map.setOnMarkerClickListener((ev) => {
            const matchedPinId = nativeMarkerToPinIdRef.current.get(ev.markerId);
            if (matchedPinId) {
              onSelectPinRef.current?.(matchedPinId);
            }
          });

          await map.setOnCameraMoveStartedListener((ev) => {
            nativeGestureActiveRef.current = Boolean(ev.isGesture);
          });

          await map.setOnCameraIdleListener((ev) => {
            const observedZoom =
              typeof ev.zoom === 'number' && Number.isFinite(ev.zoom)
                ? ev.zoom
                : nativeCameraZoomRef.current;
            nativeCameraZoomRef.current = observedZoom;

            const hasCoords = Number.isFinite(ev.latitude) && Number.isFinite(ev.longitude);
            if (hasCoords) {
              nativeCameraCenterRef.current = [ev.latitude, ev.longitude];
            }

            if (programmaticMoveRef.current) {
              programmaticMoveRef.current = false;
              nativeGestureActiveRef.current = false;
              return;
            }

            const snap = latestPropsRef.current;
            if (!snap.freeZoom && snap.radiusMeters > 0) {
              const minZoom = nativeMinZoomRef.current;
              const zoomTooLow = observedZoom < minZoom - 0.04;
              const targetZoom = zoomTooLow ? minZoom : observedZoom;
              const atMinZoom = targetZoom <= minZoom + 0.06;
              const currCenter: [number, number] = hasCoords
                ? [ev.latitude, ev.longitude]
                : nativeCameraCenterRef.current;

              // Allow brief elastic overshoot during gestures, then firmly pull back on release.
              const clampedCenter = atMinZoom
                ? {
                    lat: snap.center[0],
                    lng: snap.center[1],
                    clamped: distanceMetersBetween(snap.center, currCenter) > 4,
                  }
                : clampCoordinateToRadius(snap.center, currCenter, snap.radiusMeters);

              if (zoomTooLow || clampedCenter.clamped) {
                nativeCameraZoomRef.current = targetZoom;
                nativeCameraCenterRef.current = [clampedCenter.lat, clampedCenter.lng];
                nativeGestureActiveRef.current = false;
                programmaticMoveRef.current = true;
                void map.setCamera({
                  coordinate: { lat: clampedCenter.lat, lng: clampedCenter.lng },
                  zoom: targetZoom,
                  animate: true,
                });
                return;
              }
            }

            if (hasCoords && nativeGestureActiveRef.current && onCenterChangeRef.current) {
              nativeGestureActiveRef.current = false;
              const norm = normalizeWorldCoordinates(ev.latitude, ev.longitude);
              onCenterChangeRef.current(norm?.lat ?? ev.latitude, norm?.lng ?? ev.longitude);
            }
            scheduleSnapshotCapture(180);
          });

          await syncNativeCircle(map);
          await syncNativePins(map);
          await syncNativePickerMarker(map);

          if (!isFreeZoom && snap.radiusMeters > 0) {
            // Soft outer guardrails allow slight elastic pinch-out/pan give before onCameraIdle snaps back firmly.
            const elasticBounds = computeRadiusBoundingBox(
              snap.center,
              Math.max(150, Math.round(snap.radiusMeters * 1.45))
            );
            void applyNativeMapCameraConstraints({
              mapId: mapInstanceId,
              bounds: elasticBounds,
              minZoom: Math.max(11, fitZoom - 1.15),
              maxZoom: 20,
              edgeSwipeInsetDp: transparencyMode === 'chapter' ? 44 : 0,
            });
          } else {
            void applyNativeMapCameraConstraints({
              mapId: mapInstanceId,
              clear: true,
              edgeSwipeInsetDp: transparencyMode === 'chapter' ? 44 : 0,
            });
          }

          if (transparencyMode === 'chapter') {
            await waitForNativeMapLoaded(mapInstanceId, 450);
          }
          if (!disposed && !effectiveChapterSlidingRef.current) {
            setLiveMapReadyToReveal(true);
            scheduleSnapshotCapture(220);
          }
        } catch {
          if (!disposed) {
            releaseNativeMapTransparency(transparencyOwnerId);
            setNativeFallbackToOsm(true);
          }
        }
      };

      rafId = window.requestAnimationFrame(() => {
        if (!disposed) {
          void mountNativeGoogleMap();
        }
      });

      return () => {
        disposed = true;
        setLiveMapReadyToReveal(false);
        window.cancelAnimationFrame(rafId);
        if (snapshotTimerRef.current !== null) {
          window.clearTimeout(snapshotTimerRef.current);
          snapshotTimerRef.current = null;
        }
        if (boundsSyncTimer !== null) {
          window.clearTimeout(boundsSyncTimer);
          boundsSyncTimer = null;
        }
        if (hostResizeObserver) {
          hostResizeObserver.disconnect();
          hostResizeObserver = null;
        }
        if (poiListenerHandle) {
          void poiListenerHandle.remove().catch(() => {});
          poiListenerHandle = null;
        }
        if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('MapPoiTap')) {
          void MapPoiTap.detachPoiListener({ mapId: mapInstanceId }).catch(() => {});
        }
        releaseNativeMapTransparency(transparencyOwnerId);
        nativeFriendMarkerIdsRef.current = [];
        nativeMarkerToPinIdRef.current.clear();
        nativePickerMarkerIdsRef.current = [];
        nativeCircleIdsRef.current = [];
        const mapToDestroy = createdMap ?? nativeMapRef.current;
        if (nativeMapRef.current === mapToDestroy) {
          nativeMapRef.current = null;
        }
        void applyNativeMapCameraConstraints({ mapId: mapInstanceId, clear: true });
        if (mapToDestroy) {
          void mapToDestroy.disableTouch().catch(() => {});
          void mapToDestroy.destroy().catch(() => {});
        }
        if (customMapEl && customMapEl.parentNode) {
          customMapEl.parentNode.removeChild(customMapEl);
        }
      };
    }, [
      activeEngine,
      isActive,
      mapInstanceId,
      transparencyMode,
      transparencyOwnerId,
      syncNativeCircle,
      syncNativePins,
      syncNativePickerMarker,
      scheduleSnapshotCapture,
    ]);

    // Keep WebView snapshot opaque above the native MapView while sliding chapters,
    // hiding the fixed-position native MapView only after the snapshot paints.
    useEffect(() => {
      if (activeEngine !== 'google-native' || transparencyMode !== 'chapter') return;
      if (!isActive) return;

      const map = nativeMapRef.current;
      if (!map) return;

      let cancelled = false;
      let innerRaf = 0;
      const outerRaf = window.requestAnimationFrame(() => {
        if (cancelled) return;
        if (effectiveChapterSliding) {
          setLiveMapReadyToReveal(false);
          void map.disableTouch().catch(() => {});
          void setNativeMapVisible(mapInstanceId, false);
        } else {
          void setNativeMapVisible(mapInstanceId, true);
          const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
          if (!latestPropsRef.current.touchDisabled && !hidden) {
            void map.enableTouch().catch(() => {});
          }
          innerRaf = window.requestAnimationFrame(() => {
            if (!cancelled) {
              setLiveMapReadyToReveal(true);
              scheduleSnapshotCapture(200);
            }
          });
        }
      });

      return () => {
        cancelled = true;
        window.cancelAnimationFrame(outerRaf);
        if (innerRaf) {
          window.cancelAnimationFrame(innerRaf);
        }
      };
    }, [activeEngine, transparencyMode, isActive, effectiveChapterSliding, mapInstanceId, scheduleSnapshotCapture]);

    // Toggle native map touch handling cleanly when web overlays/sheets open, sliding, or app hides, without resizing the map.
    useEffect(() => {
      if (activeEngine !== 'google-native' || !isActive) return;
      const syncTouch = () => {
        const map = nativeMapRef.current;
        if (!map) return;
        const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
        if (props.touchDisabled || effectiveChapterSliding || hidden) {
          void map.disableTouch().catch(() => {});
        } else {
          void map.enableTouch().catch(() => {});
        }
      };
      syncTouch();
      if (typeof document === 'undefined') return;
      document.addEventListener('visibilitychange', syncTouch);
      return () => {
        document.removeEventListener('visibilitychange', syncTouch);
      };
    }, [activeEngine, isActive, props.touchDisabled, effectiveChapterSliding]);

    // Smooth camera + radius ring update on campus/radius change without tearing down native map.
    useEffect(() => {
      if (activeEngine !== 'google-native' || !isActive) return;
      const map = nativeMapRef.current;
      if (!map) return;
      const host = nativeHostRef.current;
      const fitZoom = computeCampusFitZoom(
        centerLat,
        props.radiusMeters,
        host?.clientWidth || 360,
        host?.clientHeight || 480
      );
      nativeMinZoomRef.current = props.freeZoom ? 2 : fitZoom;
      const nextZoom = props.freeZoom
        ? props.initialZoom ?? nativeCameraZoomRef.current
        : fitZoom;
      nativeCameraZoomRef.current = nextZoom;
      nativeCameraCenterRef.current = [centerLat, centerLng];
      programmaticMoveRef.current = true;
      void map.setCamera({
        coordinate: { lat: centerLat, lng: centerLng },
        zoom: nextZoom,
        animate: true,
      });
      void syncNativeCircle(map).then(() => {
        scheduleSnapshotCapture(280);
      });
      if (!props.freeZoom && props.radiusMeters > 0) {
        const elasticBounds = computeRadiusBoundingBox(
          [centerLat, centerLng],
          Math.max(150, Math.round(props.radiusMeters * 1.45))
        );
        void applyNativeMapCameraConstraints({
          mapId: mapInstanceId,
          bounds: elasticBounds,
          minZoom: Math.max(11, fitZoom - 1.15),
          maxZoom: 20,
          edgeSwipeInsetDp: transparencyMode === 'chapter' ? 44 : 0,
        });
      } else {
        void applyNativeMapCameraConstraints({
          mapId: mapInstanceId,
          clear: true,
          edgeSwipeInsetDp: transparencyMode === 'chapter' ? 44 : 0,
        });
      }
    }, [activeEngine, isActive, centerLat, centerLng, props.radiusMeters, props.freeZoom, props.initialZoom, mapInstanceId, transparencyMode, syncNativeCircle, scheduleSnapshotCapture]);

    // Sync friend avatar markers on native Google Map.
    useEffect(() => {
      if (activeEngine !== 'google-native' || !isActive) return;
      const map = nativeMapRef.current;
      if (!map) return;
      void syncNativePins(map).then(() => {
        scheduleSnapshotCapture(240);
      });
    }, [activeEngine, isActive, props.locationSharing, props.pins, props.activePinId, syncNativePins, scheduleSnapshotCapture]);

    const pickerLat = props.pickerPin?.[0];
    const pickerLng = props.pickerPin?.[1];

    // Sync picker spot marker on native Google Map.
    useEffect(() => {
      if (activeEngine !== 'google-native' || !isActive) return;
      const map = nativeMapRef.current;
      if (!map) return;
      void syncNativePickerMarker(map).then(() => {
        scheduleSnapshotCapture(240);
      });
    }, [activeEngine, isActive, pickerLat, pickerLng, props.pickerLabel, props.hidePickerMarker, syncNativePickerMarker, scheduleSnapshotCapture]);

    if (activeEngine === 'google-native') {
      const showSnapshotCover =
        transparencyMode === 'chapter' &&
        Boolean(snapshotUrl) &&
        (effectiveChapterSliding || !liveMapReadyToReveal);
      return (
        <div
          data-map-provider="google-native"
          data-native-map-slot="true"
          data-no-chat-drawer-swipe="true"
          data-no-chapter-swipe="strict"
          data-no-sheet-drag="true"
          className="kn-native-google-map-slot relative w-full h-full z-0"
          style={{
            touchAction: 'none',
            backgroundColor: showSnapshotCover ? '#EEF2F6' : 'transparent',
            pointerEvents: props.touchDisabled || effectiveChapterSliding ? 'none' : 'auto',
          }}
        >
          <div
            ref={nativeHostRef}
            className="w-full h-full"
            style={{ background: 'transparent' }}
          />
          {transparencyMode === 'chapter' && snapshotUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={snapshotUrl}
              alt=""
              aria-hidden="true"
              draggable={false}
              className={`pointer-events-none select-none absolute inset-0 w-full h-full object-cover transition-opacity duration-150 ${
                showSnapshotCover ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}
        </div>
      );
    }

    return (
      <LeafletMapSurface
        ref={leafletSurfaceRef}
        center={props.center}
        radiusMeters={props.radiusMeters}
        locationSharing={props.locationSharing}
        pins={props.pins}
        activePinId={props.activePinId}
        pickerPin={props.pickerPin}
        pickerLabel={props.pickerLabel}
        hidePickerMarker={props.hidePickerMarker}
        freeZoom={props.freeZoom}
        initialZoom={props.initialZoom}
        onMapClick={props.onMapClick}
        onCenterChange={props.onCenterChange}
        onSelectPin={props.onSelectPin}
      />    );
  }
);
