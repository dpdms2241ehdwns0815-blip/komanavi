'use client';

import React from 'react';
import { isChatMapPin } from '@/lib/chatMapPins';
import { AppIcon } from '@/components/AppIcon';
import { CampusMapAdapter, type CampusMapAdapterHandle, type MapProvider } from '@/components/map/CampusMapAdapter';
import { UserAvatar } from '@/components/UserAvatar';
import { distanceMetersBetween, formatWalkingTimeLabel } from '@/lib/geo';
import {
  CAMPUS_QUICK_CATEGORIES,
  findCachedCampusBuildingAt,
  inferPoiCategoryFromName,
  normalizeGooglePoiName,
  resolveTappedMapSpot,
  type CampusPlaceResult,
  type CampusQuickCategory,
} from '@/lib/campusPlaceSearch';
import { formatWorldwideDistanceLabel } from '@/lib/fleaMeetupSpot';
import { formatTimedLocationRemaining, type TimedLocationShareStatus } from '@/lib/timedLocationShare';
import { formatLocationRadiusLabel as formatRadiusLabel } from '@/hooks/useTimedLocationShareController';
import type { ExternalTravelMode } from '@/lib/externalMapLinks';
import type { LiveLocationPingRow } from '@/lib/liveLocationAndPush';
import type { CampusMapData } from '@/types/komanavi';
import type { MapChapterProps } from '@/components/MapChapter';

export interface SelectedMapPoint {
  lat: number;
  lng: number;
  placeName?: string | null;
  placeId?: string | null;
  categoryLabel?: string | null;
  address?: string | null;
  distanceMeters?: number | null;
  walkingMinutes?: number | null;
  snappedToBuilding?: boolean;
  resolving?: boolean;
}

interface MapCanvasProps {
  props: MapChapterProps;
  cInfo: CampusMapData | undefined;
  outerCircle: {
    center: [number, number];
    totalRadiusMeters: number;
    campusEdgeRadiusMeters: number;
  } | null;
  mapEngine: MapProvider;
  configuredProvider: MapProvider;
  mapAdapterRef: React.RefObject<CampusMapAdapterHandle | null>;
  visiblePins: CampusMapData['pins'];
  activePin: CampusMapData['pins'][number] | null;
  selectedMapPoint: SelectedMapPoint | null;
  isMapOverlayOpen: boolean;
  setSelectedPinId: React.Dispatch<React.SetStateAction<string | null>>;
  spotResolveSeqRef: React.RefObject<number>;
  setSelectedMapPoint: React.Dispatch<React.SetStateAction<SelectedMapPoint | null>>;
  setOutOfRadiusNotice: React.Dispatch<React.SetStateAction<boolean>>;
  computeSpotDistanceMeta: (lat: number, lng: number) => { distanceMeters: number | null; walkingMinutes: number | null };
  mapSearchQuery: string;
  setMapSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  mapSearchOpen: boolean;
  handleRunCampusSearch: () => Promise<void>;
  handleSelectQuickCategory: (category: CampusQuickCategory) => Promise<void>;
  hasMapSearchDropdown: boolean;
  mapSearching: boolean;
  activeQuickCategory: CampusQuickCategory | null;
  radiusLabel: string;
  mapSearchResults: CampusPlaceResult[];
  mapSearchEmpty: boolean;
  setMapSearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setActiveQuickCategory: React.Dispatch<React.SetStateAction<CampusQuickCategory | null>>;
  setMapSearchResults: React.Dispatch<React.SetStateAction<CampusPlaceResult[]>>;
  setMapSearchEmpty: React.Dispatch<React.SetStateAction<boolean>>;
  selectMapPlaceResult: (place: CampusPlaceResult) => void;
  outOfRadiusNotice: boolean;
  locatingMyPos: boolean;
  handleLocateMeOrCampus: () => Promise<void>;
  livePings: LiveLocationPingRow[];
  activeKey: string;
  setExternalTravelMode: React.Dispatch<React.SetStateAction<ExternalTravelMode>>;
  externalTravelMode: ExternalTravelMode;
  openGoogleMapsDirections: (target: {
    lat?: number | null;
    lng?: number | null;
    label?: string | null;
    placeId?: string | null;
    travelMode?: ExternalTravelMode;
  }) => void;
  handleLocationSwitchPress: () => void;
  timedShareActive: boolean;
  timedStatus: TimedLocationShareStatus | null;
  timedTickNow: number;
  setTimedControlOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setMapEngine: React.Dispatch<React.SetStateAction<MapProvider>>;
}

export function MapCanvas({
  props, cInfo, outerCircle, mapEngine, configuredProvider, mapAdapterRef,
  visiblePins, activePin, selectedMapPoint, isMapOverlayOpen, setSelectedPinId,
  spotResolveSeqRef, setSelectedMapPoint, setOutOfRadiusNotice, computeSpotDistanceMeta,
  mapSearchQuery, setMapSearchQuery, mapSearchOpen, handleRunCampusSearch, handleSelectQuickCategory,
  hasMapSearchDropdown, mapSearching, activeQuickCategory, radiusLabel, mapSearchResults,
  mapSearchEmpty, setMapSearchOpen, setActiveQuickCategory, setMapSearchResults,
  setMapSearchEmpty, selectMapPlaceResult, outOfRadiusNotice, locatingMyPos,
  handleLocateMeOrCampus, livePings, activeKey, setExternalTravelMode, externalTravelMode,
  openGoogleMapsDirections, handleLocationSwitchPress, timedShareActive, timedStatus,
  timedTickNow, setTimedControlOpen, setMapEngine,
}: MapCanvasProps) {
  // Interactive map canvas
  return (
      <div
        data-no-chapter-swipe="strict"
        style={{ touchAction: 'none' }}
        className={`relative isolate flex-1 min-h-[200px] overflow-hidden ${
          mapEngine === 'google-native' ? 'bg-transparent' : 'bg-surface-subtle'
        }`}
      >
        {cInfo && outerCircle && (
          <CampusMapAdapter
            ref={mapAdapterRef}
            provider={configuredProvider}
            center={outerCircle.center}
            totalRadiusMeters={outerCircle.totalRadiusMeters}
            campusEdgeRadiusMeters={outerCircle.campusEdgeRadiusMeters}
            radiusMeters={props.radiusMeters}
            pins={visiblePins}
            activePinId={activePin?.id ?? null}
            pickerPin={selectedMapPoint ? [selectedMapPoint.lat, selectedMapPoint.lng] : null}
            pickerLabel={selectedMapPoint?.placeName || null}
            active={props.isActive !== false}
            touchDisabled={isMapOverlayOpen}
            transparencyMode="chapter"
            onSelectPin={(pinId) => {
              spotResolveSeqRef.current += 1;
              setSelectedMapPoint(null);
              setSelectedPinId(pinId);
              const found = cInfo.pins.find((p) => p.id === pinId);
              if (found) {
                mapAdapterRef.current?.panTo(found.lat, found.lng);
              }
            }}
            onPoiClick={(poi) => {
              setSelectedPinId(null);
              setOutOfRadiusNotice(false);
              const reqSeq = ++spotResolveSeqRef.current;
              const poiName = normalizeGooglePoiName(poi.name) || poi.name.trim();
              const inferredCategory = inferPoiCategoryFromName(poiName);
              const meta = computeSpotDistanceMeta(poi.lat, poi.lng);
              setSelectedMapPoint({
                lat: poi.lat,
                lng: poi.lng,
                placeName: poiName,
                placeId: poi.placeId ?? null,
                categoryLabel: inferredCategory,
                address: null,
                distanceMeters: meta.distanceMeters,
                walkingMinutes: meta.walkingMinutes,
                snappedToBuilding: true,
                resolving: false,
              });
              // Silently enrich address line in background without overwriting the exact Google POI name/coords
              void resolveTappedMapSpot(poi.lat, poi.lng, {
                campusCenter: outerCircle.center,
                maxSnapMeters: 55,
              }).then((resolved) => {
                if (spotResolveSeqRef.current !== reqSeq || !resolved) return;
                setSelectedMapPoint((prev) =>
                  prev
                    ? {
                        ...prev,
                        categoryLabel: prev.categoryLabel || resolved.categoryLabel,
                        address: prev.address || resolved.address,
                      }
                    : null
                );
              });
            }}
            onMapClick={(lat, lng) => {
              setSelectedPinId(null);
              if (distanceMetersBetween(outerCircle.center, [lat, lng]) > props.radiusMeters) {
                spotResolveSeqRef.current += 1;
                setSelectedMapPoint(null);
                setOutOfRadiusNotice(true);
                return;
              }
              setOutOfRadiusNotice(false);
              const reqSeq = ++spotResolveSeqRef.current;

              // Instant 0ms snap when the tapped point hits a prefetched campus building / facility.
              const instantHit = findCachedCampusBuildingAt(lat, lng, outerCircle.center, 55);
              if (
                instantHit &&
                distanceMetersBetween(outerCircle.center, [instantHit.lat, instantHit.lng]) <= props.radiusMeters
              ) {
                const meta = computeSpotDistanceMeta(instantHit.lat, instantHit.lng);
                setSelectedMapPoint({
                  lat: instantHit.lat,
                  lng: instantHit.lng,
                  placeName: instantHit.name,
                  categoryLabel: instantHit.categoryLabel,
                  address: instantHit.address,
                  distanceMeters: meta.distanceMeters,
                  walkingMinutes: meta.walkingMinutes,
                  snappedToBuilding: instantHit.snappedToBuilding,
                  resolving: false,
                });
                return;
              }

              const initialMeta = computeSpotDistanceMeta(lat, lng);
              setSelectedMapPoint({
                lat,
                lng,
                distanceMeters: initialMeta.distanceMeters,
                walkingMinutes: initialMeta.walkingMinutes,
                resolving: true,
              });
              void resolveTappedMapSpot(lat, lng, {
                campusCenter: outerCircle.center,
                maxSnapMeters: 55,
              }).then((resolved) => {
                if (spotResolveSeqRef.current !== reqSeq) return;
                if (!resolved) {
                  setSelectedMapPoint((prev) => (prev ? { ...prev, resolving: false } : null));
                  return;
                }
                const snappedWithinRadius =
                  distanceMetersBetween(outerCircle.center, [resolved.lat, resolved.lng]) <= props.radiusMeters;
                const finalLat = snappedWithinRadius ? resolved.lat : lat;
                const finalLng = snappedWithinRadius ? resolved.lng : lng;
                const finalMeta = computeSpotDistanceMeta(finalLat, finalLng);
                setSelectedMapPoint({
                  lat: finalLat,
                  lng: finalLng,
                  placeName: resolved.name,
                  categoryLabel: resolved.categoryLabel,
                  address: resolved.address,
                  distanceMeters: finalMeta.distanceMeters,
                  walkingMinutes: finalMeta.walkingMinutes,
                  snappedToBuilding: resolved.snappedToBuilding && snappedWithinRadius,
                  resolving: false,
                });
              });
            }}
            onEngineChange={setMapEngine}
          />
        )}

        {/* Full-Bleed Floating Search Pill + Quick Category Chips */}
        {cInfo && outerCircle && (
          <div
            data-no-chapter-swipe="strict"
            className="pointer-events-none absolute top-3 inset-x-3 z-[425] space-y-2"
          >
            <div className="pointer-events-auto flex items-center gap-1.5 min-w-0">
              <div className="relative flex-1 min-w-0">
                <AppIcon
                  name="search"
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8B95A1]"
                />
                <input
                  name="campus-map-search"
                  type="text"
                  autoComplete="off"
                  value={mapSearchQuery}
                  onChange={(e) => {
                    const v = e.target.value;
                    setMapSearchQuery(v);
                    if (!v.trim()) {
                      setMapSearchResults([]);
                      setMapSearchEmpty(false);
                      if (!activeQuickCategory) setMapSearchOpen(false);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void handleRunCampusSearch();
                    }
                  }}
                  placeholder={`${activeKey}周辺を検索`}
                  className="w-full h-[42px] pl-10 pr-10 rounded-full bg-white shadow-[0_4px_16px_rgba(25,31,40,0.12)] border border-black/[0.05] text-[13px] font-medium text-[#191F28] placeholder:text-[#8B95A1] outline-none focus:ring-2 focus:ring-[#3182F6]/35"
                />
                {mapSearchQuery ? (
                  <button
                    type="button"
                    aria-label="検索クリア"
                    onClick={() => {
                      setMapSearchQuery('');
                      setMapSearchResults([]);
                      setMapSearchEmpty(false);
                      setActiveQuickCategory(null);
                      setMapSearchOpen(false);
                    }}
                    className="absolute right-0.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full text-[#8B95A1] hover:text-[#191F28] flex items-center justify-center smooth-tap"
                  >
                    <AppIcon name="close" className="w-3.5 h-3.5" />
                  </button>
                ) : null}
              </div>
              {mapSearchQuery.trim() && (
                <button
                  type="button"
                  disabled={mapSearching}
                  onClick={() => void handleRunCampusSearch()}
                  className="h-[42px] px-4 rounded-full bg-[#191F28] text-white text-[12px] font-bold shadow-[0_4px_14px_rgba(25,31,40,0.18)] shrink-0 disabled:opacity-50 smooth-tap"
                >
                  {mapSearching && !activeQuickCategory ? '検索中' : '検索'}
                </button>
              )}
            </div>

            {!hasMapSearchDropdown && (
              <div className="pointer-events-auto flex min-w-0 items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {CAMPUS_QUICK_CATEGORIES.map((cat) => {
                  const active = activeQuickCategory === cat.id && mapSearchOpen;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => void handleSelectQuickCategory(cat.id)}
                      aria-pressed={active}
                      className={`shrink-0 h-8 px-3 rounded-full text-[12px] font-semibold transition-colors smooth-tap ${
                        active
                          ? 'bg-[#191F28] text-white shadow-[0_2px_8px_rgba(25,31,40,0.2)]'
                          : 'bg-white text-[#333D4B] border border-black/[0.05] shadow-[0_2px_8px_rgba(25,31,40,0.09)] hover:bg-[#F7F8FA]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {hasMapSearchDropdown && (
          <div
            data-no-chapter-swipe="strict"
            className="absolute inset-x-3 top-[60px] z-[435] max-h-[58%] overflow-y-auto no-scrollbar p-2 rounded-[20px] bg-[var(--kn-surface)] shadow-[0_10px_30px_rgba(25,31,40,0.16),0_1px_3px_rgba(25,31,40,0.06)] divide-y divide-[var(--kn-border-subtle)] anim-pop"
          >
            <div className="flex items-center justify-between px-2 pb-1.5">
              <span className="text-[11px] font-semibold text-[var(--kn-text-muted)]">
                {mapSearching
                  ? '検索中...'
                  : `${activeQuickCategory ? (CAMPUS_QUICK_CATEGORIES.find((c) => c.id === activeQuickCategory)?.label ?? '周辺') : `半径${radiusLabel}`} · ${mapSearchResults.length}件`}
              </span>
              <button
                type="button"
                onClick={() => {
                  setMapSearchOpen(false);
                  setActiveQuickCategory(null);
                  setMapSearchResults([]);
                  setMapSearchEmpty(false);
                }}
                className="text-[11px] font-semibold text-[var(--kn-text-secondary)] px-1.5 py-0.5 rounded-lg hover:bg-[var(--kn-surface-subtle)] smooth-tap"
              >
                閉じる
              </button>
            </div>
            {mapSearching ? (
              <div className="px-3 py-5 text-center text-[12px] text-[var(--kn-text-muted)]">
                読み込み中...
              </div>
            ) : mapSearchEmpty ? (
              <div className="px-3 py-5 text-center text-[12px] text-[var(--kn-text-secondary)]">
                該当する場所がありません
              </div>
            ) : (
              mapSearchResults.map((place) => (
                <button
                  key={place.id}
                  type="button"
                  onClick={() => selectMapPlaceResult(place)}
                  className="min-h-[44px] w-full px-2.5 py-2.5 hover:bg-[var(--kn-surface-subtle)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">
                      {place.name}
                    </div>
                    <div className="text-[11px] text-[var(--kn-text-muted)] truncate mt-0.5">
                      {place.categoryLabel
                        ? place.subtitle && place.subtitle !== place.name && place.subtitle !== place.categoryLabel
                          ? `${place.categoryLabel} · ${place.subtitle}`
                          : place.categoryLabel
                        : place.subtitle}
                    </div>
                  </div>
                  {(() => {
                    const liveMeta = computeSpotDistanceMeta(place.lat, place.lng);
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
              ))
            )}
          </div>
        )}

        {outOfRadiusNotice && (
          <div
            role="status"
            className="pointer-events-none absolute top-[102px] left-3 right-[62px] z-[430] px-3.5 py-2 rounded-full bg-[#191F28] text-white text-[12px] font-semibold shadow-md anim-pop"
          >
            半径{formatRadiusLabel(props.radiusMeters)}以内にピンを置けます
          </div>
        )}

        {/* Transparent Left/Right Edge Rails for Reliable Chapter Swiping (Matched with Native 44dp Inset) */}
        <div
          data-map-edge-swipe="left"
          aria-hidden="true"
          style={{ touchAction: 'pan-y' }}
          className="pointer-events-auto absolute left-0 top-0 bottom-0 w-11 z-[415] bg-black/[0.001]"
        />
        <div
          data-map-edge-swipe="right"
          aria-hidden="true"
          style={{ touchAction: 'pan-y' }}
          className="pointer-events-auto absolute right-0 top-0 bottom-0 w-11 z-[415] bg-black/[0.001]"
        />

        {(mapEngine === 'osm' || mapEngine === 'google-native') && (
          <div className="absolute top-[104px] right-3 z-[420] flex flex-col gap-2" data-no-chapter-swipe="strict">
            <div className="flex flex-col rounded-2xl bg-white shadow-[0_4px_14px_rgba(25,31,40,0.12)] border border-black/[0.05] divide-y divide-[#F2F4F6]">
              <button
                type="button"
                onClick={() => mapAdapterRef.current?.zoomIn()}
                aria-label="拡大"
                className="w-10 h-10 rounded-t-2xl text-[19px] font-medium text-[#191F28] hover:bg-[#F7F8FA] smooth-tap"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => mapAdapterRef.current?.zoomOut()}
                aria-label="縮小"
                className="w-10 h-10 rounded-b-2xl text-[19px] font-medium text-[#191F28] hover:bg-[#F7F8FA] smooth-tap"
              >
                −
              </button>
            </div>
            <button
              type="button"
              disabled={locatingMyPos}
              onClick={() => void handleLocateMeOrCampus()}
              aria-label="現在地またはキャンパス中心へ移動"
              title="現在地 / キャンパス中心"
              className="w-10 h-10 rounded-full bg-white shadow-[0_4px_14px_rgba(25,31,40,0.12)] border border-black/[0.05] text-[#191F28] hover:bg-[#F7F8FA] flex items-center justify-center disabled:opacity-50 smooth-tap"
            >
              <AppIcon name="target" className="w-4 h-4" />
            </button>
          </div>
        )}

        {activePin ? (
          <div
            data-allow-chapter-swipe="true"
            style={{ touchAction: 'pan-y' }}
            className="absolute bottom-3 left-3 right-3 z-[420]"
          >
            {(() => {
              const matchedNote = (props.friendNotes ?? []).find(
                (n) =>
                  n.threadId === activePin.threadId ||
                  n.name.trim() === activePin.name.trim()
              );
              const matchedPing = livePings.find((p) => p.user_id === activePin.threadId);
              const pinStatusMessage =
                matchedNote?.text?.trim() ||
                matchedPing?.status_text?.trim() ||
                (matchedPing ? '' : activePin.sub && activePin.sub !== 'キャンパス周辺' ? activePin.sub : '');
              const headerMeta =
                isChatMapPin(activePin)
                  ? `チャットから追加 · ${activeKey}`
                  : matchedPing?.status_text?.trim() && activePin.zoneLabel
                  ? `${activePin.zoneLabel} · ${activeKey}`
                  : `${activePin.sub} · ${activeKey}`;
              return (
                <div
                  data-allow-chapter-swipe="true"
                  style={{ touchAction: 'pan-y' }}
                  className="relative p-4 rounded-[var(--kn-radius-card)] bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sm)] space-y-2.5 anim-pop"
                >
                  <button
                    type="button"
                    aria-label="閉じる"
                    data-allow-chapter-swipe="true"
                    style={{ touchAction: 'pan-y' }}
                    onClick={() => setSelectedPinId(null)}
                    className="absolute top-1.5 right-1.5 w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>

                  <div className="flex items-center justify-between gap-2 pr-[44px]">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <UserAvatar doodleIdx={activePin.doodleIdx} customPhotoUrl={activePin.avatarUrl} sizeClass="w-9 h-9 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">{activePin.name}</div>
                        <div className="text-[11px] text-[var(--kn-text-secondary)] truncate">
                          {headerMeta}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      data-allow-chapter-swipe="true"
                      style={{ touchAction: 'pan-y' }}
                      onClick={() => props.onSendMessageFromMap(activePin.threadId, activePin.name, activeKey)}
                      className="px-3.5 py-2 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 smooth-tap"
                    >
                      メッセージ
                    </button>
                  </div>

                  {pinStatusMessage && (
                    <div className="px-3 py-2 rounded-[12px] bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] flex items-center gap-2 min-w-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-status-success)] shrink-0" />
                      <span className="text-[12px] font-medium text-[var(--kn-text-primary)] break-words">
                        {pinStatusMessage}
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        ) : selectedMapPoint ? (
          <div
            data-allow-chapter-swipe="true"
            style={{ touchAction: 'pan-y' }}
            className="absolute bottom-3 left-3 right-3 z-[420]"
          >
            <div
              data-allow-chapter-swipe="true"
              style={{ touchAction: 'pan-y' }}
              className="relative p-4 rounded-[var(--kn-radius-card)] bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sm)] space-y-2.5 anim-pop"
            >
              <button
                type="button"
                aria-label="閉じる"
                onClick={() => setSelectedMapPoint(null)}
                className="absolute top-1.5 right-1.5 w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] flex items-center justify-center smooth-tap"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>

              <div className="flex items-center justify-between gap-2 pr-[44px]">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[15px] font-bold text-[var(--kn-text-primary)] truncate">
                      {selectedMapPoint.placeName
                        ? selectedMapPoint.placeName
                        : selectedMapPoint.resolving
                          ? '場所を確認中...'
                          : `${activeKey}周辺`}
                    </span>
                    {selectedMapPoint.categoryLabel && (
                      <span className="text-[11px] font-semibold text-[var(--kn-text-muted)] shrink-0">
                        {selectedMapPoint.categoryLabel}
                      </span>
                    )}
                  </div>
                  {(() => {
                    const liveMeta = computeSpotDistanceMeta(selectedMapPoint.lat, selectedMapPoint.lng);
                    const walkLabel = formatWalkingTimeLabel(liveMeta.walkingMinutes);
                    return (
                      <div className="text-[12px] text-[var(--kn-text-secondary)] truncate mt-0.5 flex items-center gap-1.5">
                        {typeof liveMeta.distanceMeters === 'number' && (
                          <span className="font-num tabular-nums font-semibold text-[var(--kn-brand)] shrink-0">
                            {formatWorldwideDistanceLabel(liveMeta.distanceMeters)}
                            {walkLabel ? ` · ${walkLabel}` : ''}
                          </span>
                        )}
                        <span className="truncate">
                          {selectedMapPoint.address || `${activeKey}周辺`}
                        </span>
                      </div>
                    );
                  })()}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-0.5 bg-[var(--kn-surface-subtle)] p-0.5 rounded-full shrink-0">
                  {(['walking', 'transit'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setExternalTravelMode(mode)}
                      aria-pressed={externalTravelMode === mode}
                      className={`px-2.5 py-1 kn-control text-[12px] font-bold smooth-tap ${
                        externalTravelMode === mode
                          ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                          : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                      }`}
                    >
                      {mode === 'walking' ? '徒歩' : '電車'}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    openGoogleMapsDirections({
                      lat: selectedMapPoint.lat,
                      lng: selectedMapPoint.lng,
                      label: selectedMapPoint.placeName || `${activeKey}周辺`,
                      placeId: selectedMapPoint.placeId,
                      travelMode: externalTravelMode,
                    })
                  }
                  className="min-w-[44px] flex-1 min-h-[44px] px-3 rounded-xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 smooth-tap"
                >
                  <AppIcon name="externalLink" className="w-3.5 h-3.5 shrink-0" />
                  <span>Google マップで経路案内</span>
                </button>
              </div>
            </div>
          </div>
        ) : props.isGuest ? (
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-[410] flex flex-col items-center gap-2">
            <button
              type="button"
              data-allow-chapter-swipe="true"
              style={{ touchAction: 'pan-y' }}
              onClick={() =>
                props.onRequireAuthGate?.(
                  '近くの友だち表示と時間指定の位置共有には、在学生認証（.ac.jp）が必要です。',
                  '近くの友だち表示は在学生限定です'
                )
              }
              className="min-h-[44px] pointer-events-auto max-w-full min-w-0 px-4 py-2.5 rounded-[var(--kn-radius-card)] bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sm)] text-center smooth-tap"
            >
              <div className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate">
                近くの友だちを見る（在学生認証） ›
              </div>
            </button>
          </div>
        ) : !props.locationSharing ? (
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-[410] flex justify-center">
            <div
              data-allow-chapter-swipe="true"
              style={{ touchAction: 'pan-y' }}
              className="pointer-events-auto p-1.5 rounded-full bg-white shadow-[0_6px_22px_rgba(25,31,40,0.14)] border border-black/[0.05] inline-flex items-center gap-1.5 max-w-full min-w-0"
            >
              <button
                type="button"
                data-allow-chapter-swipe="true"
                style={{ touchAction: 'pan-y' }}
                onClick={handleLocationSwitchPress}
                className="h-9 px-3.5 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold whitespace-nowrap smooth-tap"
              >
                共有をON
              </button>
              {cInfo && (
                <button
                  type="button"
                  data-allow-chapter-swipe="true"
                  style={{ touchAction: 'pan-y' }}
                  onClick={() =>
                    openGoogleMapsDirections({
                      lat: cInfo.center[0],
                      lng: cInfo.center[1],
                      label: `${props.uni} ${activeKey}`,
                      travelMode: externalTravelMode,
                    })
                  }
                  className="h-9 px-3.5 rounded-full bg-[#F2F4F6] hover:bg-[#E7EBEF] text-[#191F28] text-[12px] font-bold inline-flex items-center gap-1 min-w-0 max-w-full smooth-tap"
                >
                  <AppIcon name="externalLink" className="w-3.5 h-3.5 shrink-0 text-[#4E5968]" />
                  <span className="truncate">{activeKey}へ経路案内</span>
                </button>
              )}
            </div>
          </div>
        ) : visiblePins.length === 0 ? (
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-[410] flex justify-center">
            <div
              data-allow-chapter-swipe="true"
              style={{ touchAction: 'pan-y' }}
              className="pointer-events-auto p-1.5 rounded-full bg-white shadow-[0_6px_22px_rgba(25,31,40,0.14)] border border-black/[0.05] inline-flex items-center gap-1.5 max-w-full min-w-0"
            >
              <button
                type="button"
                data-allow-chapter-swipe="true"
                style={{ touchAction: 'pan-y' }}
                onClick={() => setTimedControlOpen(true)}
                className="h-9 px-3.5 rounded-full bg-[#F2F4F6] hover:bg-[#E7EBEF] text-[#191F28] text-[12px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap smooth-tap"
              >
                <span className="w-2 h-2 rounded-full bg-[var(--kn-status-success)] shrink-0" />
                <span>
                  {timedShareActive && timedStatus
                    ? `共有中 · ${formatTimedLocationRemaining(timedStatus.expiresAtMs, timedTickNow)}`
                    : `周辺に友だち0人`}
                </span>
              </button>
              {cInfo && (
                <button
                  type="button"
                  data-allow-chapter-swipe="true"
                  style={{ touchAction: 'pan-y' }}
                  onClick={() =>
                    openGoogleMapsDirections({
                      lat: cInfo.center[0],
                      lng: cInfo.center[1],
                      label: `${props.uni} ${activeKey}`,
                      travelMode: externalTravelMode,
                    })
                  }
                  className="h-9 px-3.5 rounded-full bg-[#191F28] text-white text-[12px] font-bold inline-flex items-center gap-1 min-w-0 max-w-full smooth-tap"
                >
                  <AppIcon name="externalLink" className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{activeKey}へ経路案内</span>
                </button>
              )}
            </div>
          </div>
        ) : cInfo ? (
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-[410] flex justify-center">
            <div
              data-allow-chapter-swipe="true"
              style={{ touchAction: 'pan-y' }}
              className="pointer-events-auto p-1.5 rounded-full bg-white shadow-[0_6px_22px_rgba(25,31,40,0.14)] border border-black/[0.05] inline-flex items-center gap-1.5 max-w-full min-w-0"
            >
              <button
                type="button"
                data-allow-chapter-swipe="true"
                style={{ touchAction: 'pan-y' }}
                onClick={() => setTimedControlOpen(true)}
                className="h-9 px-3.5 rounded-full bg-[#F2F4F6] hover:bg-[#E7EBEF] text-[#191F28] text-[12px] font-bold inline-flex items-center gap-1.5 max-w-full smooth-tap"
              >
                <span className="w-2 h-2 rounded-full bg-[var(--kn-status-success)] shrink-0" />
                <span className="truncate">
                  近くの友だち {visiblePins.length}人
                  {timedShareActive && timedStatus
                    ? ` · ${formatTimedLocationRemaining(timedStatus.expiresAtMs, timedTickNow)}`
                    : ''}
                </span>
              </button>
              <button
                type="button"
                data-allow-chapter-swipe="true"
                style={{ touchAction: 'pan-y' }}
                onClick={() =>
                  openGoogleMapsDirections({
                    lat: cInfo.center[0],
                    lng: cInfo.center[1],
                    label: `${props.uni} ${activeKey}`,
                    travelMode: externalTravelMode,
                  })
                }
                className="h-9 px-3.5 rounded-full bg-[#191F28] text-white text-[12px] font-bold inline-flex items-center gap-1 min-w-0 max-w-full smooth-tap"
              >
                <AppIcon name="externalLink" className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{activeKey}へ経路案内</span>
              </button>
            </div>
          </div>
        ) : null}
      </div>
  );
}
