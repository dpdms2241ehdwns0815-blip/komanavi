'use client';

import React, { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { DOODLE_LIST } from '@/data/constants';
import { normalizeWorldCoordinates } from '@/lib/fleaMeetupSpot';
import { clampCoordinateToRadius, computeRadiusBoundingBox, distanceMetersBetween } from '@/lib/geo';
import {
  acquireNativeMapTransparency,
  animateNativeMapCameraSnappy,
  applyNativeMapCameraConstraints,
  buildNativeGoogleMapCreateConfig,
  buildNativeMapSnapshotKey,
  canUseNativeGoogleMaps,
  captureNativeMapSnapshot,
  computeAllowedPanRadiusMeters,
  computeCampusFitZoom,
  computeNormalizedChapterMapRect,
  getCachedNativeMapSnapshot,
  getNativeMapChapterSliding,
  hasRectChangedSignificantly,
  isNativeMapModalActive,
  isRectSettledOnScreen,
  releaseNativeMapTransparency,
  renderFriendPinPngDataUrl,
  renderSpotPinPngDataUrl,
  resolveNativeGoogleMapsApiKey,
  setCachedNativeMapSnapshot,
  setNativeMapObstacleRects,
  setNativeMapVisible,
  subscribeNativeMapChapterSliding,
  subscribeNativeMapModalActive,
  waitForNativeChapterSlideIdle,
  waitForNativeMapLoaded,
  waitForStableOnScreenBounds,
  zoomNativeMapBySnappy,
  type NativeMapObstacleRect,
  type NativeMapTransparencyMode,
  type NormalizedMapRect,
} from '@/lib/nativeGoogleMaps';
import type { CampusMapAdapterProps } from './CampusMapAdapter.types';

export interface NativeGoogleMapSurfaceHandle {
  panTo: (lat: number, lng: number) => void;
  setView: (lat: number, lng: number, zoom?: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

export type NativeGoogleMapSurfaceProps = Omit<
  CampusMapAdapterProps,
  'provider' | 'onEngineChange' | 'totalRadiusMeters' | 'campusEdgeRadiusMeters'
> & {
  onFallbackToOsm: () => void;
};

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

const MapPoiTap = registerPlugin<MapPoiTapPluginBridge>('MapPoiTap');

// Preload @capacitor/google-maps JS module eagerly on native platforms so opening the Map tab has 0ms chunk latency.
let preloadedGoogleMapsModule: Promise<typeof import('@capacitor/google-maps')> | null = null;
async function loadGoogleMapsModule(): Promise<typeof import('@capacitor/google-maps')> {
  if (!preloadedGoogleMapsModule) {
    preloadedGoogleMapsModule = (async () => await import('@capacitor/google-maps'))();
  }
  return preloadedGoogleMapsModule;
}
if (typeof window !== 'undefined' && canUseNativeGoogleMaps()) {
  void loadGoogleMapsModule().catch(() => {
    preloadedGoogleMapsModule = null;
  });
}

const MAX_CAMPUS_ZOOM = 19.5;
const ELASTIC_MIN_ZOOM_GIVE = 0.18;
const HARD_BOUNDS_RADIUS_RATIO = 0.85;
const CHAPTER_MAP_PREWARM_DELAY_MS = 1400;
const NATIVE_MAP_STARTUP_TIMEOUT_MS = 4500;

/**
 * Collects interactive WebView overlay rects sitting above a native map container so
 * Android NativeMapTouchGuard can route open-map touches synchronously at 0ms without
 * waiting for a 15-45ms Chromium evaluateJavascript IPC round-trip on every pan/pinch.
 */
function collectMapObstacleRects(slotEl: HTMLElement | null): NativeMapObstacleRect[] {
  if (!slotEl || typeof window === 'undefined') return [];
  const scope =
    slotEl.closest<HTMLElement>('[data-native-map-scope="true"]') ??
    slotEl.closest<HTMLElement>('[data-native-map-modal="true"]') ??
    slotEl.parentElement;
  if (!scope) return [];
  const slotRect = slotEl.getBoundingClientRect();
  if (slotRect.width < 20 || slotRect.height < 20) return [];

  const rects: NativeMapObstacleRect[] = [];
  const candidates = scope.querySelectorAll<HTMLElement>(
    'button, input, textarea, select, a, form, [role="dialog"], [role="status"], [data-allow-chapter-swipe="true"], [data-attach-dock]'
  );
  for (let i = 0; i < candidates.length; i += 1) {
    const el = candidates[i];
    if (slotEl.contains(el)) continue;
    if (el.hasAttribute('data-map-edge-swipe') || el.closest('[data-map-edge-swipe]')) continue;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') continue;
    if (parseFloat(style.opacity || '1') <= 0.01) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    if (
      r.right <= slotRect.left ||
      r.left >= slotRect.right ||
      r.bottom <= slotRect.top ||
      r.top >= slotRect.bottom
    ) {
      continue;
    }
    rects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  }
  return rects;
}

const NativeGoogleMapSurface = forwardRef<NativeGoogleMapSurfaceHandle, NativeGoogleMapSurfaceProps>(
  function NativeGoogleMapSurface(props, ref) {
    const reactId = useId();
    const mapInstanceId = `kn_gmap_${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const transparencyOwnerId = `${mapInstanceId}_transparency`;

    const nativeHostRef = useRef<HTMLDivElement | null>(null);
    const nativeSlotRef = useRef<HTMLDivElement | null>(null);
    const nativeMapRef = useRef<NativeGoogleMapHandle | null>(null);
    const lastSyncedBoundsRef = useRef<NormalizedMapRect | null>(null);
    const lastObstacleSignatureRef = useRef<string>('');
    const didSetSheetHoleRef = useRef(false);
    const clearSheetHoleVars = useCallback(() => {
      if (!didSetSheetHoleRef.current) return;
      didSetSheetHoleRef.current = false;
      if (typeof document !== 'undefined') {
        document.documentElement.removeAttribute('data-native-map-sheet');
        document.documentElement.style.removeProperty('--kn-native-map-hole-top');
      }
    }, []);
    const nativeFriendMarkerIdsRef = useRef<string[]>([]);
    const nativeMarkerToPinIdRef = useRef<Map<string, string>>(new Map());
    const nativePickerMarkerIdsRef = useRef<string[]>([]);
    const nativeCircleIdsRef = useRef<string[]>([]);
    const nativeCameraZoomRef = useRef<number>(props.initialZoom ?? 16);
    const nativeMinZoomRef = useRef<number>(props.freeZoom ? 2 : 14.5);
    const nativeCameraCenterRef = useRef<[number, number]>(props.center);
    const nativeGestureActiveRef = useRef<boolean>(false);
    const nativePinsSyncSeqRef = useRef<number>(0);
    const nativePickerSyncSeqRef = useRef<number>(0);
    const programmaticMoveRef = useRef<boolean>(false);
    const lastAppliedCameraKeyRef = useRef<string>('');

    const onSelectPinRef = useRef(props.onSelectPin);
    onSelectPinRef.current = props.onSelectPin;
    const onMapClickRef = useRef(props.onMapClick);
    onMapClickRef.current = props.onMapClick;
    const onPoiClickRef = useRef(props.onPoiClick);
    onPoiClickRef.current = props.onPoiClick;
    const onCenterChangeRef = useRef(props.onCenterChange);
    onCenterChangeRef.current = props.onCenterChange;

    const latestPropsRef = useRef(props);
    latestPropsRef.current = props;

    const isActive = props.active !== false;
    const onFallbackToOsm = props.onFallbackToOsm;
    const centerLat = props.center[0];
    const centerLng = props.center[1];
    const pickerLat = props.pickerPin?.[0];
    const pickerLng = props.pickerPin?.[1];
    const transparencyMode: NativeMapTransparencyMode = props.transparencyMode ?? 'chapter';
    const snapshotKey = buildNativeMapSnapshotKey(props.center, props.radiusMeters);
    const snapshotKeyRef = useRef(snapshotKey);
    snapshotKeyRef.current = snapshotKey;

    // Keep chapter MapView alive after first visit — and silently pre-warm it after app idle
    // (hidden & paused, zero transparency) so even the VERY FIRST visit opens in <30ms instead of ~1s.
    const [hasMountedOnce, setHasMountedOnce] = useState<boolean>(() => isActive);
    useEffect(() => {
      if (isActive && !hasMountedOnce) {
        setHasMountedOnce(true);
      }
    }, [isActive, hasMountedOnce]);
    useEffect(() => {
      if (transparencyMode !== 'chapter' || hasMountedOnce || !canUseNativeGoogleMaps()) return;
      let cancelled = false;
      let idleId: number | null = null;
      const timerId = window.setTimeout(() => {
        if (cancelled) return;
        const win = window as Window & {
          requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
          cancelIdleCallback?: (id: number) => void;
        };
        if (typeof win.requestIdleCallback === 'function') {
          idleId = win.requestIdleCallback(() => {
            if (!cancelled) setHasMountedOnce(true);
          }, { timeout: 600 });
        } else {
          setHasMountedOnce(true);
        }
      }, CHAPTER_MAP_PREWARM_DELAY_MS);
      return () => {
        cancelled = true;
        window.clearTimeout(timerId);
        const win = window as Window & { cancelIdleCallback?: (id: number) => void };
        if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
          win.cancelIdleCallback(idleId);
        }
      };
    }, [transparencyMode, hasMountedOnce]);
    const shouldKeepNativeMapMounted = transparencyMode === 'chapter' ? hasMountedOnce : isActive;

    const [chapterSliding, setChapterSliding] = useState<boolean>(
      () => transparencyMode === 'chapter' && getNativeMapChapterSliding()
    );
    const [modalMapActive, setModalMapActive] = useState<boolean>(
      () => transparencyMode === 'chapter' && isNativeMapModalActive()
    );
    const effectiveChapterSliding = transparencyMode === 'chapter' && (chapterSliding || modalMapActive);
    const [snapshotUrl, setSnapshotUrl] = useState<string>(() =>
      transparencyMode === 'chapter' ? getCachedNativeMapSnapshot(snapshotKey, true) : ''
    );
    const [liveMapReadyToReveal, setLiveMapReadyToReveal] = useState<boolean>(false);
    const firstTileCheckRef = useRef<{ map: NativeGoogleMapHandle; check: Promise<boolean | null> } | null>(null);

    const checkFirstTiles = useCallback((map: NativeGoogleMapHandle) => {
      if (firstTileCheckRef.current?.map === map) return firstTileCheckRef.current.check;
      const check = waitForNativeMapLoaded(mapInstanceId, 2000);
      firstTileCheckRef.current = { map, check };
      void check.then((loaded) => {
        if (loaded === false && firstTileCheckRef.current?.map === map) firstTileCheckRef.current = null;
      });
      return check;
    }, [mapInstanceId]);

    useLayoutEffect(() => {
      if (transparencyMode !== 'chapter' || !isActive || effectiveChapterSliding || !liveMapReadyToReveal) return;
      acquireNativeMapTransparency(transparencyOwnerId, 'chapter');
      return () => releaseNativeMapTransparency(transparencyOwnerId);
    }, [transparencyMode, isActive, effectiveChapterSliding, liveMapReadyToReveal, transparencyOwnerId]);

    useEffect(() => {
      if (!isActive || effectiveChapterSliding || liveMapReadyToReveal) return;
      const timeout = window.setTimeout(onFallbackToOsm, NATIVE_MAP_STARTUP_TIMEOUT_MS);
      return () => window.clearTimeout(timeout);
    }, [isActive, effectiveChapterSliding, liveMapReadyToReveal, onFallbackToOsm]);

    const snapshotTimerRef = useRef<number | null>(null);
    const lastSnapshotMetaRef = useRef<{ key: string; capturedAt: number }>({ key: '', capturedAt: 0 });
    const effectiveChapterSlidingRef = useRef(effectiveChapterSliding);
    effectiveChapterSlidingRef.current = effectiveChapterSliding;
    const liveMapReadyToRevealRef = useRef(liveMapReadyToReveal);
    liveMapReadyToRevealRef.current = liveMapReadyToReveal;

    useEffect(() => {
      if (transparencyMode !== 'chapter') {
        setChapterSliding(false);
        setModalMapActive(false);
        return;
      }
      setChapterSliding(getNativeMapChapterSliding());
      setModalMapActive(isNativeMapModalActive());
      const unsubSlide = subscribeNativeMapChapterSliding((sliding) => {
        setChapterSliding(sliding);
      });
      const unsubModal = subscribeNativeMapModalActive((active) => {
        setModalMapActive(active);
      });
      return () => {
        unsubSlide();
        unsubModal();
      };
    }, [transparencyMode]);

    useEffect(() => {
      if (transparencyMode !== 'chapter') {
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
    }, [transparencyMode, snapshotKey]);

    const scheduleSnapshotCapture = useCallback(
      (delayMs = 420, force = false) => {
        if (transparencyMode !== 'chapter') return;
        const now = Date.now();
        const keyAtSchedule = snapshotKeyRef.current;
        if (
          !force &&
          lastSnapshotMetaRef.current.key === keyAtSchedule &&
          now - lastSnapshotMetaRef.current.capturedAt < 18_000
        ) {
          return;
        }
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
            !nativeMapRef.current ||
            nativeGestureActiveRef.current
          ) {
            return;
          }
          const keyAtStart = snapshotKeyRef.current;
          void captureNativeMapSnapshot(mapInstanceId, { maxWidthPx: 540, quality: 78 }).then((dataUrl) => {
            if (!dataUrl) return;
            lastSnapshotMetaRef.current = { key: keyAtStart, capturedAt: Date.now() };
            setCachedNativeMapSnapshot(keyAtStart, dataUrl);
            if (snapshotKeyRef.current === keyAtStart) {
              setSnapshotUrl(dataUrl);
            }
          });
        }, delayMs);
      },
      [transparencyMode, mapInstanceId]
    );

    useEffect(() => {
      return () => {
        if (snapshotTimerRef.current !== null) {
          window.clearTimeout(snapshotTimerRef.current);
          snapshotTimerRef.current = null;
        }
      };
    }, []);

    const moveCameraSnappy = useCallback(
      (
        map: NativeGoogleMapHandle,
        target: { lat: number; lng: number; zoom?: number; durationMs?: number }
      ) => {
        programmaticMoveRef.current = true;
        void animateNativeMapCameraSnappy({
          mapId: mapInstanceId,
          lat: target.lat,
          lng: target.lng,
          zoom: target.zoom,
          durationMs: target.durationMs ?? 195,
        }).then((animated) => {
          if (!animated && nativeMapRef.current === map) {
            void map.setCamera({
              coordinate: { lat: target.lat, lng: target.lng },
              ...(typeof target.zoom === 'number' ? { zoom: target.zoom } : {}),
              animate: true,
            });
          }
        });
      },
      [mapInstanceId]
    );

    const applyConstraintsForProps = useCallback(
      (
        center: [number, number],
        radiusMeters: number,
        isFreeZoom: boolean,
        fitZoom: number
      ) => {
        if (!isFreeZoom && radiusMeters > 0) {
          const elasticBounds = computeRadiusBoundingBox(
            center,
            Math.max(40, Math.round(radiusMeters * HARD_BOUNDS_RADIUS_RATIO))
          );
          return applyNativeMapCameraConstraints({
            mapId: mapInstanceId,
            bounds: elasticBounds,
            minZoom: Math.max(12, fitZoom - ELASTIC_MIN_ZOOM_GIVE),
            maxZoom: MAX_CAMPUS_ZOOM,
            centerLat: center[0],
            centerLng: center[1],
            radiusMeters,
            fitZoom,
            edgeSwipeInsetDp: transparencyMode === 'chapter' ? 44 : 0,
          });
        }
        return applyNativeMapCameraConstraints({
          mapId: mapInstanceId,
          clear: true,
          edgeSwipeInsetDp: transparencyMode === 'chapter' ? 44 : 0,
        });
      },
      [mapInstanceId, transparencyMode]
    );

    useImperativeHandle(
      ref,
      () => ({
        panTo(lat: number, lng: number) {
          const snap = latestPropsRef.current;
          const map = nativeMapRef.current;
          if (!map) return;
          const clamped =
            !snap.freeZoom && snap.radiusMeters > 0
              ? clampCoordinateToRadius(snap.center, [lat, lng], snap.radiusMeters)
              : { lat, lng };
          nativeCameraCenterRef.current = [clamped.lat, clamped.lng];
          moveCameraSnappy(map, { lat: clamped.lat, lng: clamped.lng, durationMs: 195 });
        },
        setView(lat: number, lng: number, zoom?: number) {
          const snap = latestPropsRef.current;
          const map = nativeMapRef.current;
          if (!map) return;
          const clamped =
            !snap.freeZoom && snap.radiusMeters > 0
              ? clampCoordinateToRadius(snap.center, [lat, lng], snap.radiusMeters)
              : { lat, lng };
          const minZoom = snap.freeZoom ? 2 : nativeMinZoomRef.current;
          nativeCameraCenterRef.current = [clamped.lat, clamped.lng];
          const rawZoom = typeof zoom === 'number' && Number.isFinite(zoom) ? zoom : nativeCameraZoomRef.current;
          const nextZoom = Math.min(MAX_CAMPUS_ZOOM, Math.max(minZoom, rawZoom));
          nativeCameraZoomRef.current = nextZoom;
          moveCameraSnappy(map, { lat: clamped.lat, lng: clamped.lng, zoom: nextZoom, durationMs: 210 });
        },
        zoomIn() {
          const map = nativeMapRef.current;
          if (!map) return;
          const snap = latestPropsRef.current;
          const minZoom = snap.freeZoom ? 2 : nativeMinZoomRef.current;
          programmaticMoveRef.current = true;
          void zoomNativeMapBySnappy({
            mapId: mapInstanceId,
            delta: 0.9,
            minZoom,
            maxZoom: MAX_CAMPUS_ZOOM,
            durationMs: 165,
          }).then((res) => {
            if (res.animated) {
              if (typeof res.zoom === 'number') nativeCameraZoomRef.current = res.zoom;
              return;
            }
            if (nativeMapRef.current === map) {
              const nextZoom = Math.min(MAX_CAMPUS_ZOOM, nativeCameraZoomRef.current + 0.9);
              nativeCameraZoomRef.current = nextZoom;
              void map.setCamera({ zoom: nextZoom, animate: true });
            }
          });
        },
        zoomOut() {
          const map = nativeMapRef.current;
          if (!map) return;
          const snap = latestPropsRef.current;
          const minZoom = snap.freeZoom ? 2 : nativeMinZoomRef.current;
          programmaticMoveRef.current = true;
          void zoomNativeMapBySnappy({
            mapId: mapInstanceId,
            delta: -0.9,
            minZoom,
            maxZoom: MAX_CAMPUS_ZOOM,
            recenterLat: !snap.freeZoom ? snap.center[0] : undefined,
            recenterLng: !snap.freeZoom ? snap.center[1] : undefined,
            durationMs: 165,
          }).then((res) => {
            if (res.animated) {
              if (typeof res.zoom === 'number') {
                nativeCameraZoomRef.current = res.zoom;
                if (!snap.freeZoom && res.zoom <= minZoom + 0.06) {
                  nativeCameraCenterRef.current = snap.center;
                }
              }
              return;
            }
            if (nativeMapRef.current === map) {
              const nextZoom = Math.max(minZoom, nativeCameraZoomRef.current - 0.9);
              nativeCameraZoomRef.current = nextZoom;
              const recenter = !snap.freeZoom && nextZoom <= minZoom + 0.06;
              if (recenter) {
                nativeCameraCenterRef.current = snap.center;
              }
              void map.setCamera({
                ...(recenter ? { coordinate: { lat: snap.center[0], lng: snap.center[1] } } : {}),
                zoom: nextZoom,
                animate: true,
              });
            }
          });
        },
      }),
      [mapInstanceId, moveCameraSnappy]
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

      const { pins, activePinId } = latestPropsRef.current;
      if (pins.length === 0) return;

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

    const syncObstacleRectsNow = useCallback(() => {
      if (!Capacitor.isNativePlatform()) return;
      if (!nativeMapRef.current || latestPropsRef.current.active === false || latestPropsRef.current.touchDisabled || effectiveChapterSlidingRef.current) {
        if (lastObstacleSignatureRef.current !== '') {
          lastObstacleSignatureRef.current = '';
          void setNativeMapObstacleRects(mapInstanceId, null);
        }
        return;
      }
      const rects = collectMapObstacleRects(nativeSlotRef.current);
      const signature = rects
        .map((r) => `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}`)
        .join('|');
      if (signature === lastObstacleSignatureRef.current) return;
      lastObstacleSignatureRef.current = signature;
      void setNativeMapObstacleRects(mapInstanceId, rects);
    }, [mapInstanceId]);

    const mountNativeGoogleMapSyncBounds = useCallback(
      (map: NativeGoogleMapHandle, force = false) => {
        if (!nativeHostRef.current || latestPropsRef.current.active === false) return;
        const currentRect = nativeHostRef.current.getBoundingClientRect();
        const viewportW = window.innerWidth || document.documentElement.clientWidth || 0;
        const viewportH = window.innerHeight || document.documentElement.clientHeight || 0;
        if (!isRectSettledOnScreen(currentRect, viewportW, viewportH)) return;
        const normalized: NormalizedMapRect = {
          left: Math.round(currentRect.left),
          top: Math.round(currentRect.top),
          width: Math.round(currentRect.width),
          height: Math.round(currentRect.height),
        };
        if (!force && !hasRectChangedSignificantly(lastSyncedBoundsRef.current, normalized, 2)) {
          return;
        }
        lastSyncedBoundsRef.current = normalized;
        if (
          transparencyMode === 'modal' &&
          nativeHostRef.current.closest('[data-native-map-sheet="true"]')
        ) {
          didSetSheetHoleRef.current = true;
          document.documentElement.setAttribute('data-native-map-sheet', 'true');
          document.documentElement.style.setProperty('--kn-native-map-hole-top', `${normalized.top}px`);
        }
        void Promise.resolve(map.updateMapBounds?.()).catch(() => {});
      },
      [transparencyMode]
    );

    // Native Google Maps lifecycle: mount once when first activated (or pre-warmed on idle),
    // keep chapter MapView warm across tab switches (pause/hide on inactive), and destroy cleanly on unmount.
    useEffect(() => {
      if (!shouldKeepNativeMapMounted) {
        setLiveMapReadyToReveal(false);
        clearSheetHoleVars();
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
      let obstacleMutationObserver: MutationObserver | null = null;
      let obstacleRafId = 0;
      let poiListenerHandle: PluginListenerHandle | null = null;

      lastSyncedBoundsRef.current = null;
      lastObstacleSignatureRef.current = '';
      setLiveMapReadyToReveal(false);
      if (transparencyMode === 'modal' && latestPropsRef.current.active !== false) {
        acquireNativeMapTransparency(transparencyOwnerId, transparencyMode);
        if (hostEl.closest('[data-native-map-sheet="true"]')) {
          const initialTop = Math.round(hostEl.getBoundingClientRect().top);
          didSetSheetHoleRef.current = true;
          document.documentElement.setAttribute('data-native-map-sheet', 'true');
          if (initialTop > 0) {
            document.documentElement.style.setProperty('--kn-native-map-hole-top', `${initialTop}px`);
          }
        }
      }

      const mountNativeGoogleMap = async () => {
        try {
          const apiKey = resolveNativeGoogleMapsApiKey();
          if (!apiKey) {
            clearSheetHoleVars();
        releaseNativeMapTransparency(transparencyOwnerId);
            onFallbackToOsm();
            return;
          }

          const { GoogleMap } = await loadGoogleMapsModule();
          if (disposed || !nativeHostRef.current) return;

          const viewportW = window.innerWidth || document.documentElement.clientWidth || 360;
          const viewportH = window.innerHeight || document.documentElement.clientHeight || 640;
          const initialRect = nativeHostRef.current.getBoundingClientRect();

          let resolvedRect: NormalizedMapRect | null = null;
          if (transparencyMode === 'chapter') {
            // Compute settled on-screen coordinates directly so GoogleMap.create() runs in parallel
            // with chapter sliding or background pre-warming instead of blocking 240-360ms upfront.
            resolvedRect = computeNormalizedChapterMapRect(initialRect, viewportW, viewportH);
          }

          if (!resolvedRect) {
            const hasImmediateValidRect =
              initialRect.width >= 20 &&
              initialRect.height >= 20 &&
              isRectSettledOnScreen(initialRect, viewportW, viewportH);
            const settledRect = hasImmediateValidRect
              ? initialRect
              : await waitForStableOnScreenBounds(nativeHostRef.current, {
                  maxWaitMs: transparencyMode === 'modal' ? 90 : 180,
                  stableFrames: 1,
                  isCancelled: () => disposed,
                });
            if (disposed || !nativeHostRef.current) return;
            const rect = settledRect ?? nativeHostRef.current.getBoundingClientRect();
            if (rect.width < 20 || rect.height < 20) {
              throw new Error('Native map host has no usable layout');
            }
            resolvedRect = {
              left: Math.round(rect.left),
              top: Math.round(rect.top),
              width: Math.round(rect.width),
              height: Math.round(rect.height),
            };
          }

          const fixedWidth = Math.max(1, resolvedRect.width);
          const fixedHeight = Math.max(1, resolvedRect.height);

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
          lastAppliedCameraKeyRef.current = `${snap.center[0]}:${snap.center[1]}:${snap.radiusMeters}:${isFreeZoom ? '1' : '0'}`;

          const createConfig = buildNativeGoogleMapCreateConfig({
            center: startCenter,
            zoom: startZoom,
            width: fixedWidth,
            height: fixedHeight,
            x: resolvedRect.left,
            y: resolvedRect.top,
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
          // GoogleMap.create reads the live element rect and overwrites config.x/y.
          // A prewarmed or sliding chapter must sync again when its real rect settles.
          lastSyncedBoundsRef.current = null;

          // Keep native bounds fixed on mount to disable scroll/drag coordinate chasing and prevent 1-frame lag.
          map.disableScrolling();

          const syncSettledBounds = () => {
            if (disposed) return;
            mountNativeGoogleMapSyncBounds(map, false);
            syncObstacleRectsNow();
          };

          syncSettledBounds();
          boundsSyncTimer = window.setTimeout(syncSettledBounds, 220);

          if (typeof ResizeObserver !== 'undefined' && nativeHostRef.current) {
            hostResizeObserver = new ResizeObserver(() => {
              syncSettledBounds();
            });
            hostResizeObserver.observe(nativeHostRef.current);
          }

          const scheduleObstacleSync = () => {
            if (disposed || obstacleRafId) return;
            obstacleRafId = window.requestAnimationFrame(() => {
              obstacleRafId = 0;
              if (!disposed) syncObstacleRectsNow();
            });
          };
          if (typeof MutationObserver !== 'undefined' && nativeSlotRef.current?.parentElement) {
            obstacleMutationObserver = new MutationObserver(scheduleObstacleSync);
            obstacleMutationObserver.observe(nativeSlotRef.current.parentElement, {
              childList: true,
              subtree: true,
              attributes: true,
              attributeFilter: ['class', 'style', 'hidden'],
            });
          }

          const currentlyActive = latestPropsRef.current.active !== false;
          const shouldHideInitially = !currentlyActive || effectiveChapterSlidingRef.current;
          if (shouldHideInitially) {
            void setNativeMapVisible(mapInstanceId, false, { pause: !currentlyActive });
          }

          // Run camera constraints, touch mode, and core listeners in parallel so the map is interactive immediately.
          const setupTasks: Array<Promise<unknown>> = [
            applyConstraintsForProps(snap.center, snap.radiusMeters, isFreeZoom, fitZoom),
            (async () => {
              if (shouldHideInitially || latestPropsRef.current.touchDisabled) {
                await map.disableTouch().catch(() => {});
              } else {
                await map.enableTouch().catch(() => {});
              }
            })(),
            map.setOnMapClickListener((ev) => {
              if (!onMapClickRef.current) return;
              const norm = normalizeWorldCoordinates(ev.latitude, ev.longitude);
              if (norm) {
                onMapClickRef.current(norm.lat, norm.lng);
              } else {
                onMapClickRef.current(ev.latitude, ev.longitude);
              }
            }),
            map.setOnMarkerClickListener((ev) => {
              const matchedPinId = nativeMarkerToPinIdRef.current.get(ev.markerId);
              if (matchedPinId) {
                onSelectPinRef.current?.(matchedPinId);
              }
            }),
            map.setOnCameraMoveStartedListener((ev) => {
              nativeGestureActiveRef.current = Boolean(ev.isGesture);
            }),
            map.setOnCameraIdleListener((ev) => {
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

              const currentSnap = latestPropsRef.current;
              if (!currentSnap.freeZoom && currentSnap.radiusMeters > 0) {
                const minZoom = nativeMinZoomRef.current;
                const zoomTooLow = observedZoom < minZoom - 0.03;
                const zoomTooHigh = observedZoom > MAX_CAMPUS_ZOOM + 0.05;
                const targetZoom = zoomTooLow
                  ? minZoom
                  : zoomTooHigh
                    ? MAX_CAMPUS_ZOOM
                    : observedZoom;
                const allowedPanMeters = computeAllowedPanRadiusMeters(
                  currentSnap.radiusMeters,
                  targetZoom,
                  minZoom
                );
                const currCenter: [number, number] = hasCoords
                  ? [ev.latitude, ev.longitude]
                  : nativeCameraCenterRef.current;

                const clampedCenter =
                  allowedPanMeters <= 1
                    ? {
                        lat: currentSnap.center[0],
                        lng: currentSnap.center[1],
                        clamped: distanceMetersBetween(currentSnap.center, currCenter) > 4,
                      }
                    : clampCoordinateToRadius(currentSnap.center, currCenter, allowedPanMeters);

                if (zoomTooLow || zoomTooHigh || clampedCenter.clamped) {
                  nativeCameraZoomRef.current = targetZoom;
                  nativeCameraCenterRef.current = [clampedCenter.lat, clampedCenter.lng];
                  nativeGestureActiveRef.current = false;
                  moveCameraSnappy(map, {
                    lat: clampedCenter.lat,
                    lng: clampedCenter.lng,
                    zoom: targetZoom,
                    durationMs: 185,
                  });
                  return;
                }
              }

              if (hasCoords && nativeGestureActiveRef.current && onCenterChangeRef.current) {
                nativeGestureActiveRef.current = false;
                const norm = normalizeWorldCoordinates(ev.latitude, ev.longitude);
                onCenterChangeRef.current(norm?.lat ?? ev.latitude, norm?.lng ?? ev.longitude);
              } else {
                nativeGestureActiveRef.current = false;
              }
            }),
          ];

          // Attach built-in POI tap listener non-blocking so retry loops never delay map reveal.
          if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('MapPoiTap')) {
            void (async () => {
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
                if (!disposed) {
                  await MapPoiTap.attachPoiListener({ mapId: mapInstanceId });
                }
              } catch {
                // Non-fatal: generic map click still works if native POI bridge is unavailable
              }
            })();
          }

          // Fire decorative overlays in parallel without blocking initial map reveal.
          void Promise.all([
            syncNativeCircle(map),
            syncNativePins(map),
            syncNativePickerMarker(map),
          ]);

          await Promise.all(setupTasks);
          if (disposed) return;

          // If chapter was still sliding while GoogleMap.create() ran in parallel, wait for slide end before revealing.
          if (transparencyMode === 'chapter' && latestPropsRef.current.active !== false && getNativeMapChapterSliding()) {
            await waitForNativeChapterSlideIdle(320, () => disposed);
            if (disposed) return;
          }

          const nowActive = latestPropsRef.current.active !== false && !effectiveChapterSlidingRef.current;
          if (nowActive) {
            const liveRect = nativeHostRef.current?.getBoundingClientRect();
            const liveViewportW = window.innerWidth || document.documentElement.clientWidth || 0;
            const liveViewportH = window.innerHeight || document.documentElement.clientHeight || 0;
            const revealBounds =
              (transparencyMode === 'chapter' && liveRect
                ? computeNormalizedChapterMapRect(liveRect, liveViewportW, liveViewportH)
                : null) ?? resolvedRect;
            // Always reconcile native FrameLayout margins on reveal because @capacitor/google-maps
            // GoogleMap.create() overwrites config.x/y with the live (possibly off-screen) rect.
            await setNativeMapVisible(mapInstanceId, true, { bounds: revealBounds });
            if (disposed) return;
            window.requestAnimationFrame(() => {
              if (!disposed) {
                window.requestAnimationFrame(() => {
                  if (!disposed) mountNativeGoogleMapSyncBounds(map, true);
                });
              }
            });
            if (shouldHideInitially && !latestPropsRef.current.touchDisabled) {
              void map.enableTouch().catch(() => {});
            }
            syncObstacleRectsNow();
            const loaded = transparencyMode === 'chapter' ? await checkFirstTiles(map) : null;
            if (!disposed && latestPropsRef.current.active !== false && !effectiveChapterSlidingRef.current) {
              if (loaded === false) {
                onFallbackToOsm();
                return;
              }
              setLiveMapReadyToReveal(true);
              scheduleSnapshotCapture(1800, true);
            }
          }
        } catch {
          if (!disposed) {
            clearSheetHoleVars();
        releaseNativeMapTransparency(transparencyOwnerId);
            onFallbackToOsm();
          }
        }
      };

      const startRect = hostEl.getBoundingClientRect();
      if (startRect.width >= 20 && startRect.height >= 20) {
        void mountNativeGoogleMap();
      } else {
        rafId = window.requestAnimationFrame(() => {
          if (!disposed) {
            void mountNativeGoogleMap();
          }
        });
      }

      return () => {
        disposed = true;
        setLiveMapReadyToReveal(false);
        if (rafId) window.cancelAnimationFrame(rafId);
        if (obstacleRafId) window.cancelAnimationFrame(obstacleRafId);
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
        if (obstacleMutationObserver) {
          obstacleMutationObserver.disconnect();
          obstacleMutationObserver = null;
        }
        if (poiListenerHandle) {
          void poiListenerHandle.remove().catch(() => {});
          poiListenerHandle = null;
        }
        if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('MapPoiTap')) {
          void MapPoiTap.detachPoiListener({ mapId: mapInstanceId }).catch(() => {});
        }
        clearSheetHoleVars();
        releaseNativeMapTransparency(transparencyOwnerId);
        nativeFriendMarkerIdsRef.current = [];
        nativeMarkerToPinIdRef.current.clear();
        nativePickerMarkerIdsRef.current = [];
        nativeCircleIdsRef.current = [];
        lastSyncedBoundsRef.current = null;
        lastObstacleSignatureRef.current = '';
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
      shouldKeepNativeMapMounted,
      mapInstanceId,
      transparencyMode,
      transparencyOwnerId,
      applyConstraintsForProps,
      checkFirstTiles,
      moveCameraSnappy,
      mountNativeGoogleMapSyncBounds,
      syncObstacleRectsNow,
      syncNativeCircle,
      syncNativePins,
      syncNativePickerMarker,
      scheduleSnapshotCapture,
      clearSheetHoleVars,
      onFallbackToOsm,
    ]);

    // Warm chapter reuse: pause & hide MapView cleanly when switching away to another tab,
    // and resume & reveal instantaneously (<30ms) when returning to the Map tab.
    useEffect(() => {
      if (transparencyMode !== 'chapter') return;
      const map = nativeMapRef.current;

      if (!isActive) {
        setLiveMapReadyToReveal(false);
        clearSheetHoleVars();
        releaseNativeMapTransparency(transparencyOwnerId);
        if (map) {
          void map.disableTouch().catch(() => {});
          void setNativeMapVisible(mapInstanceId, false, { pause: true });
        }
        return;
      }

      if (!map) return;

      let cancelled = false;
      let innerRaf = 0;
      let boundsRaf1 = 0;
      let boundsRaf2 = 0;
      const outerRaf = window.requestAnimationFrame(() => {
        if (cancelled) return;
        if (effectiveChapterSliding) {
          setLiveMapReadyToReveal(false);
          void map.disableTouch().catch(() => {});
          // Keep MapView warm (do not call onPause) during a short horizontal chapter swipe.
          void setNativeMapVisible(mapInstanceId, false, { pause: false });
        } else {
          void (async () => {
            if (getNativeMapChapterSliding()) {
              await waitForNativeChapterSlideIdle(320, () => cancelled);
            }
            if (cancelled || latestPropsRef.current.active === false) return;
            const liveRect = nativeHostRef.current?.getBoundingClientRect();
            const liveViewportW = window.innerWidth || document.documentElement.clientWidth || 0;
            const liveViewportH = window.innerHeight || document.documentElement.clientHeight || 0;
            const revealBounds = liveRect
              ? computeNormalizedChapterMapRect(liveRect, liveViewportW, liveViewportH)
              : null;
            await setNativeMapVisible(mapInstanceId, true, { bounds: revealBounds });
            if (cancelled) return;
            boundsRaf1 = window.requestAnimationFrame(() => {
              if (cancelled) return;
              boundsRaf2 = window.requestAnimationFrame(() => {
                if (!cancelled) mountNativeGoogleMapSyncBounds(map, true);
              });
            });
            syncObstacleRectsNow();
            const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
            if (!latestPropsRef.current.touchDisabled && !hidden) {
              void map.enableTouch().catch(() => {});
            }
            const loaded = await checkFirstTiles(map);
            if (cancelled || effectiveChapterSlidingRef.current) return;
            if (loaded === false) {
              onFallbackToOsm();
              return;
            }
            innerRaf = window.requestAnimationFrame(() => {
              if (!cancelled) {
                setLiveMapReadyToReveal(true);
                scheduleSnapshotCapture(1800);
              }
            });
          })();
        }
      });

      return () => {
        cancelled = true;
        window.cancelAnimationFrame(outerRaf);
        if (innerRaf) {
          window.cancelAnimationFrame(innerRaf);
        }
        if (boundsRaf1) {
          window.cancelAnimationFrame(boundsRaf1);
        }
        if (boundsRaf2) {
          window.cancelAnimationFrame(boundsRaf2);
        }
      };
    }, [
      transparencyMode,
      transparencyOwnerId,
      isActive,
      effectiveChapterSliding,
      checkFirstTiles,
      onFallbackToOsm,
      mapInstanceId,
      mountNativeGoogleMapSyncBounds,
      syncObstacleRectsNow,
      scheduleSnapshotCapture,
      clearSheetHoleVars,
    ]);

    // Toggle native map touch handling cleanly when web overlays/sheets open, sliding, or app hides, without resizing the map.
    useEffect(() => {
      if (!isActive) return;
      const syncTouch = () => {
        const map = nativeMapRef.current;
        if (!map) return;
        const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
        if (props.touchDisabled || effectiveChapterSliding || hidden) {
          void map.disableTouch().catch(() => {});
        } else {
          void map.enableTouch().catch(() => {});
        }
        syncObstacleRectsNow();
      };
      syncTouch();
      if (typeof document === 'undefined') return;
      document.addEventListener('visibilitychange', syncTouch);
      return () => {
        document.removeEventListener('visibilitychange', syncTouch);
      };
    }, [isActive, props.touchDisabled, effectiveChapterSliding, syncObstacleRectsNow]);

    // Smooth camera + radius ring update on campus/radius change without tearing down native map.
    useEffect(() => {
      if (!isActive) return;
      const map = nativeMapRef.current;
      if (!map) return;
      const cameraKey = `${centerLat}:${centerLng}:${props.radiusMeters}:${props.freeZoom ? '1' : '0'}`;
      if (lastAppliedCameraKeyRef.current === cameraKey) return;
      lastAppliedCameraKeyRef.current = cameraKey;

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
      moveCameraSnappy(map, { lat: centerLat, lng: centerLng, zoom: nextZoom, durationMs: 220 });
      void syncNativeCircle(map).then(() => {
        scheduleSnapshotCapture(1800, true);
      });
      void applyConstraintsForProps([centerLat, centerLng], props.radiusMeters, Boolean(props.freeZoom), fitZoom);
    }, [
      isActive,
      centerLat,
      centerLng,
      props.radiusMeters,
      props.freeZoom,
      props.initialZoom,
      applyConstraintsForProps,
      moveCameraSnappy,
      syncNativeCircle,
      scheduleSnapshotCapture,
    ]);

    // Sync friend avatar markers on native Google Map without triggering per-selection GPU snapshot stalls.
    useEffect(() => {
      if (!isActive) return;
      const map = nativeMapRef.current;
      if (!map) return;
      void syncNativePins(map);
    }, [isActive, props.pins, props.activePinId, syncNativePins]);

    // Sync picker spot marker on native Google Map without triggering per-tap GPU snapshot stalls.
    useEffect(() => {
      if (!isActive) return;
      const map = nativeMapRef.current;
      if (!map) return;
      void syncNativePickerMarker(map);
    }, [
      isActive,
      pickerLat,
      pickerLng,
      props.pickerLabel,
      props.hidePickerMarker,
      syncNativePickerMarker,
    ]);

    const showSnapshotCover =
      transparencyMode === 'chapter' &&
      Boolean(snapshotUrl) &&
      (effectiveChapterSliding || !liveMapReadyToReveal);

    return (
      <div
        ref={nativeSlotRef}
        data-map-provider="google-native"
        data-native-map-slot="true"
        data-no-chat-drawer-swipe="true"
        data-no-chapter-swipe="strict"
        data-no-sheet-drag="true"
        className="kn-native-google-map-slot relative w-full h-full z-0"
        style={{
          touchAction: 'none',
          backgroundColor: transparencyMode === 'chapter' && !liveMapReadyToReveal
            ? 'var(--kn-surface-subtle)'
            : 'transparent',
          pointerEvents: props.touchDisabled || effectiveChapterSliding ? 'none' : 'auto',
        }}
      >
        <div ref={nativeHostRef} className="w-full h-full" style={{ background: 'transparent' }} />
        {transparencyMode === 'chapter' && isActive && !liveMapReadyToReveal && !showSnapshotCover && (
          <div role="status" className="absolute inset-0 grid place-items-center text-[13px] text-[var(--kn-text-secondary)]">
            地図を読み込み中…
          </div>
        )}
        {showSnapshotCover && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={snapshotUrl}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover"
          />
        )}
      </div>
    );
  }
);

export default NativeGoogleMapSurface;
