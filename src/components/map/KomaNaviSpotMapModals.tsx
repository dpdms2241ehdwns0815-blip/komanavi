'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import {
  CampusMapAdapter,
  type CampusMapAdapterHandle,
} from '@/components/map/CampusMapAdapter';
import {
  reverseGeocodeWorldwide,
  searchCampusNearbyPlaces,
  type CampusPlaceResult,
} from '@/lib/campusPlaceSearch';
import {
  buildExternalMapUrl,
  formatCoordsSummary,
  formatWorldwideDistanceLabel,
  normalizeWorldCoordinates,
  type FleaSpotCoords,
  type FleaSpotSelection,
} from '@/lib/fleaMeetupSpot';
import { buildGoogleMapsDirectionsUrl, openExternalMapUrl } from '@/lib/externalMapLinks';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';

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
  const sheet = useExpandableSheet({ onClose });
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
  const [resolvingLabel, setResolvingLabel] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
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
  }, [open, defaultCenter, initialSpot.coords, initialSpot.label]);

  const handleRunSearch = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    setStatusNote(null);
    try {
      const results = await searchCampusNearbyPlaces(q, defaultCenter);
      setSearchResults(results);
      if (results.length === 0) {
        setStatusNote('一致する場所がありません。別の地名で検索してください');
      }
    } finally {
      setSearching(false);
    }
  };

  const handleMapTap = (lat: number, lng: number) => {
    const norm = normalizeWorldCoordinates(lat, lng);
    const nextLat = norm?.lat ?? lat;
    const nextLng = norm?.lng ?? lng;
    setPickedPin([nextLat, nextLng]);
    setStatusNote(null);

    const reqId = ++reverseReqIdRef.current;
    if (!labelManuallyEdited || !spotLabel.trim()) {
      setResolvingLabel(true);
      void reverseGeocodeWorldwide(nextLat, nextLng)
        .then((resolved) => {
          if (reverseReqIdRef.current !== reqId) return;
          if (resolved) {
            setSpotLabel(resolved);
          }
        })
        .finally(() => {
          if (reverseReqIdRef.current === reqId) {
            setResolvingLabel(false);
          }
        });
    }
  };

  const applyCurrentLocation = (lat: number, lng: number) => {
    setLocatingGps(false);
    const norm = normalizeWorldCoordinates(lat, lng);
    if (!norm) return;
    setPickedPin([norm.lat, norm.lng]);
    mapRef.current?.setView(norm.lat, norm.lng, 16);
    const reqId = ++reverseReqIdRef.current;
    if (!labelManuallyEdited || !spotLabel.trim()) {
      setResolvingLabel(true);
      void reverseGeocodeWorldwide(norm.lat, norm.lng)
        .then((resolved) => {
          if (reverseReqIdRef.current !== reqId) return;
          if (resolved) setSpotLabel(resolved);
        })
        .finally(() => {
          if (reverseReqIdRef.current === reqId) setResolvingLabel(false);
        });
    }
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
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => applyCurrentLocation(pos.coords.latitude, pos.coords.longitude),
      () => {
        setLocatingGps(false);
        setStatusNote('現在地を取得できません');
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30_000 }
    );
  };

  if (!open) return null;

  const pickedCoordsObj: FleaSpotCoords | null = pickedPin
    ? normalizeWorldCoordinates(pickedPin[0], pickedPin[1])
    : null;

  return (
    <ModalPortal>
      <div ref={sheet.overlayRef} className={getExpandableSheetOverlayClass(sheet.isFullscreen, 'z-[110]')}>
        <div onClick={onClose} className="absolute inset-0 bg-[#191F28]/45 anim-fade" />
        <div
          ref={sheet.sheetRef}
          {...sheet.bodyHandlers}
          data-no-chapter-swipe="strict"
          className={`${getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, 'max-h-[92dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] p-4 space-y-2.5 shadow-2xl ${
            sheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
          }`}
        >
          <div
            ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h4 className="text-[14px] font-bold text-[var(--kn-text-primary)] flex items-center gap-1.5">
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
                className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 smooth-tap"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div ref={sheet.scrollRef} className="flex-1 min-h-0 flex flex-col gap-2.5 overflow-y-auto no-scrollbar">
            {/* Worldwide Place Search */}
            <div className="space-y-1.5 shrink-0">
              <div className="flex items-center gap-1.5">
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
                  className="flex-1 min-w-0 px-3.5 py-2 rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] focus:border-[var(--kn-border-focus)] text-[12px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none"
                />
                <button
                  type="button"
                  disabled={searching}
                  onClick={() => void handleRunSearch()}
                  className="px-3.5 py-2 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 disabled:opacity-50 smooth-tap"
                >
                  {searching ? '検索中' : '検索'}
                </button>
              </div>

              {presets.length > 0 && searchResults.length === 0 && (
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
                      className={`px-2.5 py-1 kn-control text-[11px] font-semibold border shrink-0 transition smooth-tap ${
                        spotLabel.trim() === preset
                          ? 'bg-[var(--kn-text-primary)] border-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                          : 'bg-[var(--kn-surface-subtle)] border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] hover:border-[var(--kn-border-strong)]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              )}

              {searchResults.length > 0 && (
                <div
                  className={`${
                    sheet.isFullscreen ? 'max-h-[34dvh]' : 'max-h-[124px]'
                  } overflow-y-auto no-scrollbar space-y-1 p-1 rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)]`}
                >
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
                        mapRef.current?.setView(nextLat, nextLng, 16);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--kn-surface-elevated)] border border-[var(--kn-border-subtle)] hover:border-[var(--kn-border-strong)] flex items-center justify-between gap-2 text-left smooth-tap"
                    >
                      <div className="min-w-0">
                        <div className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate inline-flex items-center gap-1">
                          <AppIcon name="pin" className="w-3 h-3 shrink-0" />
                          <span className="truncate">{res.name}</span>
                        </div>
                        <div className="text-[11px] text-[var(--kn-text-secondary)] truncate">{res.subtitle}</div>
                      </div>
                      <span className="font-num text-[11px] font-semibold text-[var(--kn-text-secondary)] shrink-0">
                        {formatWorldwideDistanceLabel(res.distanceMeters)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Interactive Worldwide KomaNavi Map */}
            <div
              data-no-sheet-drag="true"
              data-no-chapter-swipe="strict"
              style={{ touchAction: 'none' }}
              className={`relative w-full rounded-2xl overflow-hidden border border-[var(--kn-border-subtle)] ${
                sheet.isFullscreen ? 'flex-1 min-h-[260px]' : 'h-[248px] shrink-0'
              }`}
            >
              <CampusMapAdapter
                ref={mapRef}
                center={mapSeedCenter}
                totalRadiusMeters={0}
                campusEdgeRadiusMeters={0}
                radiusMeters={0}
                locationSharing={false}
                pins={[]}
                activePinId={null}
                pickerPin={pickedPin}
                freeZoom
                initialZoom={16}
                onMapClick={handleMapTap}
              />

              <div className="absolute right-2.5 bottom-2.5 z-[400] flex flex-col gap-1.5">
                <button
                  type="button"
                  aria-label="現在地へ移動"
                  title="現在地へ移動"
                  disabled={locatingGps}
                  onClick={() => void handleMoveToCurrentLocation()}
                  className="px-2.5 h-8 kn-control bg-[#FFFFFF]/95 border border-line-subtle text-ink-primary font-bold text-[11px] shadow-md flex items-center justify-center gap-1 disabled:opacity-50 smooth-tap"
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
                  className="w-8 h-8 self-end rounded-full bg-[#FFFFFF]/95 border border-line-subtle text-ink-primary shadow-md flex items-center justify-center smooth-tap"
                >
                  <AppIcon name="pin" className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="マップを拡大"
                  onClick={() => mapRef.current?.zoomIn()}
                  className="w-8 h-8 self-end rounded-full bg-[#FFFFFF]/95 border border-line-subtle text-ink-primary font-bold text-[15px] shadow-md flex items-center justify-center smooth-tap"
                >
                  +
                </button>
                <button
                  type="button"
                  aria-label="マップを縮小"
                  onClick={() => mapRef.current?.zoomOut()}
                  className="w-8 h-8 self-end rounded-full bg-[#FFFFFF]/95 border border-line-subtle text-ink-primary font-bold text-[15px] shadow-md flex items-center justify-center smooth-tap"
                >
                  −
                </button>
              </div>
            </div>

            {statusNote && (
              <p className="text-[11px] font-medium text-[var(--kn-text-secondary)] px-1">{statusNote}</p>
            )}

            {/* Spot Label + Coordinates + Confirm */}
            <div className="space-y-2 shrink-0 mt-auto">
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--kn-text-secondary)] px-0.5">
                <span className="font-semibold">
                  {resolvingLabel ? '場所名を取得中…' : 'スポット名'}
                </span>
                {pickedCoordsObj && (
                  <span className="font-num text-[11px] text-[var(--kn-text-muted)]">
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
                className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] focus:border-[var(--kn-border-focus)] text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none"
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
                className="w-full py-2.5 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold smooth-tap"
              >
                {confirmLabel}
              </button>
            </div>
          </div>
        </div>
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
  const sheet = useExpandableSheet({ onClose });
  const presetDrag = useHorizontalDragScroll();
  const mapRef = useRef<CampusMapAdapterHandle | null>(null);

  if (!open) return null;

  const targetCenter: [number, number] = coords ? [coords.lat, coords.lng] : fallbackCenter;
  const hasExactCoords = Boolean(coords);

  return (
    <ModalPortal>
      <div ref={sheet.overlayRef} className={getExpandableSheetOverlayClass(sheet.isFullscreen, 'z-[110]')}>
        <div onClick={onClose} className="absolute inset-0 bg-[#191F28]/45 anim-fade" />
        <div
          ref={sheet.sheetRef}
          {...sheet.bodyHandlers}
          data-no-chapter-swipe="strict"
          className={`${getExpandableSheetFrameClass(sheet.isFullscreen, sheet.hasSheetInteracted, 'max-h-[86dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] p-4 space-y-3 shadow-2xl ${
            sheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
          }`}
        >
          <div
            ref={sheet.headerDragZoneRef}
            {...sheet.headerHandlers}
            className="shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={sheet.grabberProps} isFullscreen={sheet.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-[var(--kn-text-secondary)] flex items-center gap-1">
                  <AppIcon name="pin" className="w-3 h-3 shrink-0" />
                  <span>{eyebrow}</span>
                </div>
                <h4 className="text-[15px] font-bold text-[var(--kn-text-primary)] truncate mt-0.5">{label}</h4>
                {hasExactCoords && coords && (
                  <p className="text-[11px] font-num text-[var(--kn-text-muted)]">
                    {formatCoordsSummary(coords)}
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="閉じる"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 smooth-tap"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div ref={sheet.scrollRef} className="flex-1 min-h-0 flex flex-col gap-3 overflow-y-auto no-scrollbar">
            <div
              data-no-sheet-drag="true"
              data-no-chapter-swipe="strict"
              style={{ touchAction: 'none' }}
              className={`relative w-full rounded-2xl overflow-hidden border border-[var(--kn-border-subtle)] ${
                sheet.isFullscreen ? 'flex-1 min-h-[260px]' : 'h-[280px] shrink-0'
              }`}
            >
              <CampusMapAdapter
                ref={mapRef}
                center={targetCenter}
                totalRadiusMeters={0}
                campusEdgeRadiusMeters={0}
                radiusMeters={0}
                locationSharing={false}
                pins={[]}
                activePinId={null}
                pickerPin={hasExactCoords ? targetCenter : null}
                freeZoom
                initialZoom={16}
              />
              <div className="absolute right-2.5 bottom-2.5 z-[400] flex flex-col gap-1">
                <button
                  type="button"
                  aria-label="スポット位置へ戻る"
                  onClick={() => mapRef.current?.setView(targetCenter[0], targetCenter[1], 16)}
                  className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 border border-line-subtle text-ink-primary shadow-md flex items-center justify-center smooth-tap"
                >
                  <AppIcon name="pin" className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="マップを拡大"
                  onClick={() => mapRef.current?.zoomIn()}
                  className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 border border-line-subtle text-ink-primary font-bold text-[15px] shadow-md flex items-center justify-center smooth-tap"
                >
                  +
                </button>
                <button
                  type="button"
                  aria-label="マップを縮小"
                  onClick={() => mapRef.current?.zoomOut()}
                  className="w-8 h-8 rounded-full bg-[#FFFFFF]/95 border border-line-subtle text-ink-primary font-bold text-[15px] shadow-md flex items-center justify-center smooth-tap"
                >
                  −
                </button>
              </div>
            </div>

            <div className="space-y-2 shrink-0 mt-auto">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const externalUrl = buildExternalMapUrl(targetCenter[0], targetCenter[1], label);
                    openExternalMapUrl(externalUrl);
                  }}
                  className="py-2.5 px-2 rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 smooth-tap"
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
                  className="py-2.5 px-2 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 smooth-tap"
                >
                  <AppIcon name="externalLink" className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">経路案内</span>
                </button>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-2 rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-secondary)] text-[12px] font-bold smooth-tap"
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
