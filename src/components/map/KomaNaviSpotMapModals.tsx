'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal } from '@/components/ModalPortal';
import {
  CampusMapAdapter,
  resolveConfiguredMapProvider,
  type CampusMapAdapterHandle,
  type MapProvider,
} from '@/components/map/CampusMapAdapter';
import {
  findCachedCampusBuildingAt,
  normalizeGooglePoiName,
  prefetchCampusBuildings,
  resolveTappedMapSpot,
  reverseGeocodeWorldwide,
  searchCampusNearbyPlaces,
  type CampusPlaceResult,
} from '@/lib/campusPlaceSearch';
import { computeUserSpotDistanceMeta, formatWalkingTimeLabel } from '@/lib/geo';
import {
  buildExternalMapUrl,
  formatCoordsSummary,
  formatWorldwideDistanceLabel,
  normalizeWorldCoordinates,
  type FleaSpotCoords,
  type FleaSpotSelection,
} from '@/lib/fleaMeetupSpot';
import { buildGoogleMapsDirectionsUrl, openExternalMapUrl } from '@/lib/externalMapLinks';
import { showAppToast } from '@/lib/appToast';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';

export interface KomaNaviSpotPickerModalProps {
  open: boolean;
  defaultCenter: [number, number];
  initialSpot: FleaSpotSelection;
  presets?: ReadonlyArray<string>;
  title?: string;
  subtitle?: string;
  confirmLabel?: string;
  onClose: () => void;
  onConfirm: (selection: FleaSpotSelection) => void;
}

export function KomaNaviSpotPickerModal({
  open,
  defaultCenter,
  initialSpot,
  presets = [],
  title = 'コマナビマップで手渡しスポットを指定',
  subtitle,
  confirmLabel = 'この手渡しスポットを決定',
  onClose,
  onConfirm,
}: KomaNaviSpotPickerModalProps) {
  useOverlayLock(open, onClose);
  const presetDrag = useHorizontalDragScroll();
  const mapRef = useRef<CampusMapAdapterHandle | null>(null);

  const [pickedPin, setPickedPin] = useState<[number, number] | null>(() =>
    initialSpot.coords ? [initialSpot.coords.lat, initialSpot.coords.lng] : defaultCenter
  );
  const [spotLabel, setSpotLabel] = useState(initialSpot.label || '');
  const [labelManuallyEdited, setLabelManuallyEdited] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<CampusPlaceResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [userPosition, setUserPosition] = useState<[number, number] | null>(null);
  const [resolvingLabel, setResolvingLabel] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [mapEngine, setMapEngine] = useState<MapProvider>(() => resolveConfiguredMapProvider());
  const [mapSeedCenter, setMapSeedCenter] = useState<[number, number]>(() =>
    initialSpot.coords ? [initialSpot.coords.lat, initialSpot.coords.lng] : defaultCenter
  );
  const reverseReqIdRef = useRef(0);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened) return;
    const initCenter: [number, number] = initialSpot.coords
      ? [initialSpot.coords.lat, initialSpot.coords.lng]
      : defaultCenter;
    setMapSeedCenter(initCenter);
    setPickedPin(initCenter);
    setSpotLabel(initialSpot.label || '');
    setLabelManuallyEdited(Boolean(initialSpot.label && !initialSpot.coords));
    setSearchQuery('');
    setSearchResults([]);
    setStatusNote(null);
    setResolvingLabel(false);
    reverseReqIdRef.current += 1;
    void prefetchCampusBuildings(initCenter, 1200);
  }, [open, defaultCenter, initialSpot.coords, initialSpot.label]);

  // Quietly acquire user's live position while the picker is open so search distances reflect user location.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const acquireUserPos = async () => {
      if (Capacitor.isNativePlatform()) {
        try {
          const perm = await Geolocation.checkPermissions().catch(() => null);
          if (perm && (perm.location === 'granted' || perm.coarseLocation === 'granted')) {
            const pos = await Geolocation.getCurrentPosition({
              enableHighAccuracy: false,
              timeout: 5000,
              maximumAge: 60_000,
            });
            if (!cancelled) setUserPosition([pos.coords.latitude, pos.coords.longitude]);
            return;
          }
        } catch {
          // Fall through to browser geolocation
        }
      }
      if (!cancelled && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (!cancelled) setUserPosition([pos.coords.latitude, pos.coords.longitude]);
          },
          () => undefined,
          { enableHighAccuracy: false, timeout: 6000, maximumAge: 60_000 }
        );
      }
    };
    void acquireUserPos();
    return () => {
      cancelled = true;
    };
  }, [open]);

  const resolveLabelForCoords = (lat: number, lng: number, snapOnBuilding = false) => {
    const reqId = ++reverseReqIdRef.current;
    const instant = findCachedCampusBuildingAt(lat, lng, defaultCenter, 55);
    if (instant) {
      if (snapOnBuilding && instant.snappedToBuilding) {
        setPickedPin([instant.lat, instant.lng]);
        mapRef.current?.panTo(instant.lat, instant.lng);
      }
      if (!labelManuallyEdited || !spotLabel.trim()) {
        setSpotLabel(instant.name);
      }
      setResolvingLabel(false);
      return;
    }
    if (!labelManuallyEdited || !spotLabel.trim() || snapOnBuilding) {
      setResolvingLabel(true);
      void resolveTappedMapSpot(lat, lng, { campusCenter: defaultCenter, maxSnapMeters: 55 })
        .then(async (resolved) => {
          if (reverseReqIdRef.current !== reqId) return;
          if (resolved) {
            if (snapOnBuilding && resolved.snappedToBuilding) {
              setPickedPin([resolved.lat, resolved.lng]);
              mapRef.current?.panTo(resolved.lat, resolved.lng);
            }
            if (!labelManuallyEdited || !spotLabel.trim()) {
              setSpotLabel(resolved.name);
            }
            return;
          }
          const fallbackLabel = await reverseGeocodeWorldwide(lat, lng);
          if (reverseReqIdRef.current === reqId && fallbackLabel && (!labelManuallyEdited || !spotLabel.trim())) {
            setSpotLabel(fallbackLabel);
          }
        })
        .finally(() => {
          if (reverseReqIdRef.current === reqId) {
            setResolvingLabel(false);
          }
        });
    }
  };

  const handleRunSearch = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    setStatusNote(null);
    try {
      const origin: [number, number] = pickedPin ?? defaultCenter;
      const results = await searchCampusNearbyPlaces(q, origin);
      setSearchResults(results);
      if (results.length === 0) {
        const msg = '一致する場所がありません。別の地名で検索してください';
        setStatusNote(msg);
        showAppToast(msg, 'info');
      }
    } finally {
      setSearching(false);
    }
  };

  const handleCenterChanged = (lat: number, lng: number) => {
    const norm = normalizeWorldCoordinates(lat, lng);
    const nextLat = norm?.lat ?? lat;
    const nextLng = norm?.lng ?? lng;
    setPickedPin([nextLat, nextLng]);
    setStatusNote(null);
    resolveLabelForCoords(nextLat, nextLng);
  };

  const handleMapTap = (lat: number, lng: number) => {
    const norm = normalizeWorldCoordinates(lat, lng);
    const nextLat = norm?.lat ?? lat;
    const nextLng = norm?.lng ?? lng;
    setPickedPin([nextLat, nextLng]);
    setStatusNote(null);
    mapRef.current?.panTo(nextLat, nextLng);
    resolveLabelForCoords(nextLat, nextLng, true);
  };

  const applyCurrentLocation = (lat: number, lng: number) => {
    setLocatingGps(false);
    const norm = normalizeWorldCoordinates(lat, lng);
    if (!norm) return;
    setUserPosition([norm.lat, norm.lng]);
    setPickedPin([norm.lat, norm.lng]);
    mapRef.current?.setView(norm.lat, norm.lng, 16);
    resolveLabelForCoords(norm.lat, norm.lng);
  };

  const handleMoveToCurrentLocation = async () => {
    setLocatingGps(true);
    setStatusNote(null);
    try {
      if (Capacitor.isNativePlatform()) {
        let perm = await Geolocation.checkPermissions().catch(() => null);
        if (perm && perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
          perm = await Geolocation.requestPermissions().catch(() => null);
        }
        if (perm && (perm.location === 'granted' || perm.coarseLocation === 'granted')) {
          const pos = await Geolocation.getCurrentPosition({
            enableHighAccuracy: true,
            timeout: 8000,
            maximumAge: 30_000,
          });
          applyCurrentLocation(pos.coords.latitude, pos.coords.longitude);
          return;
        }
      }
    } catch {
      // Fall through to browser geolocation
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocatingGps(false);
      setStatusNote('現在地を取得できません');
      showAppToast('現在地を取得できません', 'error');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => applyCurrentLocation(pos.coords.latitude, pos.coords.longitude),
      () => {
        setLocatingGps(false);
        setStatusNote('現在地を取得できません');
        showAppToast('現在地を取得できません', 'error');
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30_000 }
    );
  };

  if (!open) return null;

  const pickedCoordsObj: FleaSpotCoords | null = pickedPin
    ? normalizeWorldCoordinates(pickedPin[0], pickedPin[1])
    : null;

  const hasSearchOverlay = searchResults.length > 0;

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        data-native-map-modal="true"
        data-no-chapter-swipe="strict"
        className={`fixed inset-0 z-[110] flex flex-col text-[var(--kn-text-primary)] ${
          mapEngine === 'google-native' ? 'bg-transparent' : 'bg-[var(--kn-surface)]'
        }`}
      >
        {/* Fixed Top Header + Search Bar (Opaque so map never bleeds behind controls) */}
        <header className="shrink-0 bg-[var(--kn-surface)] border-b border-[var(--kn-border-subtle)] px-4 pt-[max(12px,var(--sat))] pb-2.5 space-y-2 z-[430]">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="min-w-0">
              <h4 className="kn-title flex items-center gap-1.5">
                <AppIcon name="pin" className="w-4 h-4 shrink-0" />
                <span className="truncate">{title}</span>
              </h4>
              {subtitle && (
                <p className="text-[11px] text-[var(--kn-text-secondary)] truncate mt-0.5">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              aria-label="閉じる"
              onClick={onClose}
              className="w-10 h-10 min-w-[36px] min-h-[36px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 transition-colors kn-press"
            >
              <AppIcon name="close" className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <input
              name="komanavi-map-search"
              autoComplete="off"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void handleRunSearch();
                }
              }}
              placeholder="場所・駅・施設・住所を検索..."
              className="kn-input min-h-[44px] flex-1 min-w-0 px-3.5 py-2 text-[13px]"
            />
            <button
              type="button"
              disabled={searching}
              onClick={() => void handleRunSearch()}
              className="min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold shrink-0 disabled:opacity-50 transition-colors kn-press"
            >
              {searching ? '検索中' : '検索'}
            </button>
          </div>

          {presets.length > 0 && !hasSearchOverlay && (
            <div
              {...presetDrag.handlers}
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 cursor-grab active:cursor-grabbing select-none"
            >
              <span className="text-[11px] font-bold text-[var(--kn-text-muted)] shrink-0">学内スポット:</span>
              {presets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setSpotLabel(preset);
                    setLabelManuallyEdited(true);
                    setStatusNote(null);
                  }}
                  className={`px-2.5 py-1 kn-control text-[11px] font-semibold shrink-0 transition-colors kn-press ${
                    spotLabel.trim() === preset
                      ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                      : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)]'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          )}
        </header>

        {/* Fixed Fullscreen 100% Map Viewport (Zero Drag-Sheet Resizing / Zero 1-Frame Lag) */}
        <div
          data-no-sheet-drag="true"
          data-no-chapter-swipe="strict"
          style={{ touchAction: 'none' }}
          className={`relative flex-1 min-h-0 w-full overflow-hidden ${
            mapEngine === 'google-native' ? 'bg-transparent' : 'bg-[var(--kn-surface-subtle)]'
          }`}
        >
          <CampusMapAdapter
            ref={mapRef}
            center={mapSeedCenter}
            totalRadiusMeters={0}
            campusEdgeRadiusMeters={0}
            radiusMeters={0}
            pins={[]}
            activePinId={null}
            pickerPin={pickedPin}
            hidePickerMarker
            freeZoom
            initialZoom={16}
            active={open}
            touchDisabled={hasSearchOverlay}
            transparencyMode="modal"
            onPoiClick={(poi) => {
              reverseReqIdRef.current += 1;
              const poiName = normalizeGooglePoiName(poi.name) || poi.name.trim();
              setPickedPin([poi.lat, poi.lng]);
              setSpotLabel(poiName);
              setLabelManuallyEdited(false);
              setResolvingLabel(false);
              setStatusNote(null);
              mapRef.current?.panTo(poi.lat, poi.lng);
            }}
            onMapClick={handleMapTap}
            onCenterChange={handleCenterChanged}
            onEngineChange={setMapEngine}
          />

          {/* Fixed Center Crosshair Pin (Zero Coordinate Lag While Panning) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[390] flex items-center justify-center"
          >
            <div className="flex flex-col items-center -translate-y-1/2">
              <div className="px-2.5 py-0.5 rounded-full bg-[var(--kn-text-primary)] text-[var(--kn-surface)] text-[11px] font-bold whitespace-nowrap shadow-md">
                待ち合わせピン
              </div>
              <svg
                width="30"
                height="32"
                viewBox="0 0 24 24"
                className="block mt-0.5 drop-shadow-md"
                aria-hidden="true"
              >
                <path
                  d="M12 21.4c-.45 0-.88-.2-1.18-.52C8.35 18.2 5.2 14.3 5.2 10.2a6.8 6.8 0 1 1 13.6 0c0 4.1-3.15 8-5.62 10.68-.3.32-.73.52-1.18.52Z"
                  fill="var(--kn-status-danger)"
                  stroke="var(--kn-surface)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="12" cy="10.2" r="2.5" fill="var(--kn-surface)" />
              </svg>
              <span className="w-2 h-1 rounded-full bg-[var(--kn-scrim)] -mt-0.5" />
            </div>
          </div>

          {/* Search Results Dropdown Overlay (Map Stays Fixed Size; Touch Disabled Underneath) */}
          {hasSearchOverlay && (
            <div className="absolute inset-x-3 top-2.5 z-[420] max-h-[52%] overflow-y-auto no-scrollbar space-y-1 p-1.5 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-elevated)] border border-[var(--kn-border-subtle)] shadow-xl">
              <div className="flex items-center justify-between px-2 py-1">
                <span className="font-num tabular-nums text-[11px] font-bold text-[var(--kn-text-secondary)]">
                  近い順の検索結果 ({searchResults.length}件)
                </span>
                <button
                  type="button"
                  onClick={() => setSearchResults([])}
                  className="text-[11px] font-bold text-[var(--kn-text-secondary)] px-1.5 py-0.5 rounded-[var(--kn-radius-xs)] hover:bg-[var(--kn-surface-subtle)] transition-colors kn-press"
                >
                  閉じる
                </button>
              </div>
              {searchResults.map((res) => (
                <button
                  key={res.id}
                  type="button"
                  onClick={() => {
                    const norm = normalizeWorldCoordinates(res.lat, res.lng);
                    const nextLat = norm?.lat ?? res.lat;
                    const nextLng = norm?.lng ?? res.lng;
                    setPickedPin([nextLat, nextLng]);
                    setSpotLabel(res.name.slice(0, 48));
                    setLabelManuallyEdited(true);
                    setSearchResults([]);
                    setStatusNote(null);
                    mapRef.current?.setView(nextLat, nextLng, 17);
                  }}
                  className="min-h-[44px] w-full px-3 py-2.5 rounded-[var(--kn-radius-sm)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-2.5 text-left transition-colors kn-press"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">
                      {res.name}
                    </div>
                    <div className="text-[11px] text-[var(--kn-text-muted)] truncate mt-0.5">
                      {res.categoryLabel && res.subtitle && res.subtitle !== res.categoryLabel
                        ? `${res.categoryLabel} · ${res.subtitle}`
                        : res.subtitle || res.categoryLabel || ''}
                    </div>
                  </div>
                  {(() => {
                    const liveMeta = computeUserSpotDistanceMeta(userPosition, res.lat, res.lng);
                    if (typeof liveMeta.distanceMeters !== 'number') return null;
                    const walkLabel = formatWalkingTimeLabel(liveMeta.walkingMinutes);
                    return (
                      <div className="shrink-0 text-right font-num tabular-nums">
                        <div className="text-[12px] font-bold text-[var(--kn-text-primary)]">
                          {formatWorldwideDistanceLabel(liveMeta.distanceMeters)}
                        </div>
                        {walkLabel && (
                          <div className="text-[11px] text-[var(--kn-text-muted)]">
                            {walkLabel}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </button>
              ))}
            </div>
          )}

          {/* Floating Map Controls */}
          <div className="absolute right-3 bottom-3 z-[400] flex flex-col gap-1.5">
            <button
              type="button"
              aria-label="現在地へ移動"
              title="現在地へ移動"
              disabled={locatingGps}
              onClick={() => void handleMoveToCurrentLocation()}
              className="px-2.5 h-8 kn-control bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] font-bold text-[11px] shadow-md flex items-center justify-center gap-1 disabled:opacity-50 transition-colors kn-press"
            >
              <AppIcon name="target" className="w-3.5 h-3.5 shrink-0" />
              <span>{locatingGps ? '取得中' : '現在地'}</span>
            </button>
            <button
              type="button"
              aria-label="キャンパスへ戻る"
              title="キャンパスへ戻る"
              onClick={() => {
                setPickedPin(defaultCenter);
                mapRef.current?.setView(defaultCenter[0], defaultCenter[1], 16);
              }}
              className="w-[44px] h-[44px] self-end rounded-full bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] shadow-md flex items-center justify-center transition-colors kn-press"
            >
              <AppIcon name="pin" className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="マップを拡大"
              onClick={() => mapRef.current?.zoomIn()}
              className="w-[44px] h-[44px] self-end rounded-full bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] font-bold text-[16px] shadow-md flex items-center justify-center transition-colors kn-press"
            >
              +
            </button>
            <button
              type="button"
              aria-label="マップを縮小"
              onClick={() => mapRef.current?.zoomOut()}
              className="w-[44px] h-[44px] self-end rounded-full bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] font-bold text-[16px] shadow-md flex items-center justify-center transition-colors kn-press"
            >
              −
            </button>
          </div>
        </div>

        {/* Fixed Bottom Address Confirmation Card (Opaque) */}
        <footer className="shrink-0 bg-[var(--kn-surface)] border-t border-[var(--kn-border-subtle)] px-4 pt-3 pb-[max(14px,var(--sab))] space-y-2 z-[430] shadow-[var(--kn-shadow-sheet)]">
          {statusNote && (
            <p className="text-[11px] font-medium text-[var(--kn-text-secondary)] px-0.5">{statusNote}</p>
          )}
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--kn-text-secondary)] px-0.5">
            <span className="font-semibold">
              {resolvingLabel ? '場所名を取得中…' : 'スポット名'}
            </span>
            {pickedCoordsObj && (
              <span className="font-num tabular-nums text-[11px] text-[var(--kn-text-muted)]">
                {formatCoordsSummary(pickedCoordsObj)}
              </span>
            )}
          </div>
          <input
            type="text"
            value={spotLabel}
            onChange={(e) => {
              setSpotLabel(e.target.value);
              setLabelManuallyEdited(true);
            }}
            maxLength={48}
            placeholder="場所名を入力"
            className="kn-input min-h-[44px] w-full px-3.5 py-2.5 text-[14px]"
          />
          <button
            type="button"
            onClick={() => {
              const cleanLabel = spotLabel.trim() || 'マップ指定の手渡し場所';
              onConfirm({
                label: cleanLabel,
                coords: pickedCoordsObj,
              });
            }}
            className="min-h-[44px] w-full py-2.5 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold transition-colors kn-press"
          >
            {confirmLabel}
          </button>
        </footer>
      </div>
    </ModalPortal>
  );
}

export interface KomaNaviSpotViewerModalProps {
  open: boolean;
  label: string;
  coords: FleaSpotCoords | null;
  fallbackCenter: [number, number];
  eyebrow?: string;
  onClose: () => void;
}

export function KomaNaviSpotViewerModal({
  open,
  label,
  coords,
  fallbackCenter,
  eyebrow = '手渡しスポット · コマナビマップ',
  onClose,
}: KomaNaviSpotViewerModalProps) {
  useOverlayLock(open, onClose);
  const mapRef = useRef<CampusMapAdapterHandle | null>(null);
  const [mapEngine, setMapEngine] = useState<MapProvider>(() => resolveConfiguredMapProvider());

  if (!open) return null;

  const targetCenter: [number, number] = coords ? [coords.lat, coords.lng] : fallbackCenter;
  const hasExactCoords = Boolean(coords);

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        data-native-map-modal="true"
        data-no-chapter-swipe="strict"
        className={`fixed inset-0 z-[110] flex flex-col text-[var(--kn-text-primary)] ${
          mapEngine === 'google-native' ? 'bg-transparent' : 'bg-[var(--kn-surface)]'
        }`}
      >
        {/* Fixed Top Header (Opaque) */}
        <header className="shrink-0 bg-[var(--kn-surface)] border-b border-[var(--kn-border-subtle)] px-4 pt-[max(12px,var(--sat))] pb-3 z-[430]">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-[var(--kn-text-secondary)] flex items-center gap-1">
                <AppIcon name="pin" className="w-3 h-3 shrink-0" />
                <span className="truncate">{eyebrow}</span>
              </div>
              <h4 className="kn-title truncate mt-0.5">{label}</h4>
              {hasExactCoords && coords && (
                <p className="text-[11px] font-num tabular-nums text-[var(--kn-text-muted)]">
                  {formatCoordsSummary(coords)}
                </p>
              )}
            </div>
            <button
              type="button"
              aria-label="閉じる"
              onClick={onClose}
              className="w-10 h-10 min-w-[36px] min-h-[36px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 transition-colors kn-press"
            >
              <AppIcon name="close" className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Fixed Fullscreen Map Canvas */}
        <div
          data-no-sheet-drag="true"
          data-no-chapter-swipe="strict"
          style={{ touchAction: 'none' }}
          className={`relative flex-1 min-h-0 w-full overflow-hidden ${
            mapEngine === 'google-native' ? 'bg-transparent' : 'bg-[var(--kn-surface-subtle)]'
          }`}
        >
          <CampusMapAdapter
            ref={mapRef}
            center={targetCenter}
            totalRadiusMeters={0}
            campusEdgeRadiusMeters={0}
            radiusMeters={0}
            pins={[]}
            activePinId={null}
            pickerPin={hasExactCoords ? targetCenter : null}
            freeZoom
            initialZoom={16}
            active={open}
            transparencyMode="modal"
            onEngineChange={setMapEngine}
          />
          <div className="absolute right-3 bottom-3 z-[400] flex flex-col gap-1.5">
            <button
              type="button"
              aria-label="スポット位置へ戻る"
              onClick={() => mapRef.current?.setView(targetCenter[0], targetCenter[1], 16)}
              className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] shadow-md flex items-center justify-center transition-colors kn-press"
            >
              <AppIcon name="pin" className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="マップを拡大"
              onClick={() => mapRef.current?.zoomIn()}
              className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] font-bold text-[16px] shadow-md flex items-center justify-center transition-colors kn-press"
            >
              +
            </button>
            <button
              type="button"
              aria-label="マップを縮小"
              onClick={() => mapRef.current?.zoomOut()}
              className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] font-bold text-[16px] shadow-md flex items-center justify-center transition-colors kn-press"
            >
              −
            </button>
          </div>
        </div>

        {/* Fixed Bottom External Navigation Card (Opaque, Free Official Google Maps URL Scheme) */}
        <footer className="shrink-0 bg-[var(--kn-surface)] border-t border-[var(--kn-border-subtle)] px-4 pt-3 pb-[max(14px,var(--sab))] space-y-2 z-[430] shadow-[var(--kn-shadow-sheet)]">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                const externalUrl = buildExternalMapUrl(targetCenter[0], targetCenter[1], label);
                openExternalMapUrl(externalUrl);
              }}
              className="min-h-[44px] min-w-[44px] py-2.5 px-2 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors kn-press"
            >
              <AppIcon name="map" className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">地図アプリで開く</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const directionsUrl = buildGoogleMapsDirectionsUrl({
                  lat: hasExactCoords ? targetCenter[0] : null,
                  lng: hasExactCoords ? targetCenter[1] : null,
                  label,
                  travelMode: 'walking',
                });
                openExternalMapUrl(directionsUrl);
              }}
              className="min-h-[44px] min-w-[44px] py-2.5 px-2 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors kn-press"
            >
              <AppIcon name="externalLink" className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">経路案内</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] w-full py-2 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] text-[13px] font-bold transition-colors kn-press"
          >
            閉じる
          </button>
        </footer>
      </div>
    </ModalPortal>
  );
}
