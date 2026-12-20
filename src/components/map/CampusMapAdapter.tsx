'use client';

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { canUseNativeGoogleMaps } from '@/lib/nativeGoogleMaps';
import LeafletMapSurface, { type LeafletMapSurfaceHandle } from './LeafletMapSurface';
import NativeGoogleMapSurface, { type NativeGoogleMapSurfaceHandle } from './NativeGoogleMapSurface';
import type {
  CampusMapAdapterHandle,
  CampusMapAdapterProps,
  MapProvider,
} from './CampusMapAdapter.types';

export type {
  CampusMapAdapterHandle,
  CampusMapAdapterProps,
  CampusMapPinItem,
  CampusMapPoiClickEvent,
  MapProvider,
} from './CampusMapAdapter.types';

export function resolveConfiguredMapProvider(): MapProvider {
  return canUseNativeGoogleMaps() ? 'google-native' : 'osm';
}

export const CampusMapAdapter = forwardRef<CampusMapAdapterHandle, CampusMapAdapterProps>(
  function CampusMapAdapter(props, ref) {
    const leafletSurfaceRef = useRef<LeafletMapSurfaceHandle | null>(null);
    const nativeSurfaceRef = useRef<NativeGoogleMapSurfaceHandle | null>(null);
    const [nativeFallbackToOsm, setNativeFallbackToOsm] = useState(false);

    const onEngineChangeRef = useRef(props.onEngineChange);
    onEngineChangeRef.current = props.onEngineChange;

    const requestedProvider = props.provider ?? resolveConfiguredMapProvider();
    const activeEngine: MapProvider =
      requestedProvider === 'google-native' && !nativeFallbackToOsm && canUseNativeGoogleMaps()
        ? 'google-native'
        : 'osm';

    const fallbackToOsm = useCallback(() => {
      setNativeFallbackToOsm(true);
    }, []);

    useEffect(() => {
      onEngineChangeRef.current?.(activeEngine);
    }, [activeEngine]);

    useImperativeHandle(
      ref,
      () => ({
        panTo(lat: number, lng: number) {
          if (nativeSurfaceRef.current) {
            nativeSurfaceRef.current.panTo(lat, lng);
            return;
          }
          leafletSurfaceRef.current?.panTo(lat, lng);
        },
        setView(lat: number, lng: number, zoom?: number) {
          if (nativeSurfaceRef.current) {
            nativeSurfaceRef.current.setView(lat, lng, zoom);
            return;
          }
          leafletSurfaceRef.current?.setView(lat, lng, zoom);
        },
        zoomIn() {
          if (nativeSurfaceRef.current) {
            nativeSurfaceRef.current.zoomIn();
            return;
          }
          leafletSurfaceRef.current?.zoomIn();
        },
        zoomOut() {
          if (nativeSurfaceRef.current) {
            nativeSurfaceRef.current.zoomOut();
            return;
          }
          leafletSurfaceRef.current?.zoomOut();
        },
      }),
      []
    );

    if (activeEngine === 'google-native') {
      return <NativeGoogleMapSurface ref={nativeSurfaceRef} {...props} onFallbackToOsm={fallbackToOsm} />;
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
      />
    );
  }
);
