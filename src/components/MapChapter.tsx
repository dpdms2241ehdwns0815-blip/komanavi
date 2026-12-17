'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { memoWithStableCallbacks } from '@/hooks/useStableCallback';
import { computeCampusOuterCircle, distanceMetersBetween } from '@/lib/geo';
import {
  CAMPUS_QUICK_CATEGORIES,
  estimateWalkingMinutes,
  findCachedCampusBuildingAt,
  inferPoiCategoryFromName,
  listCampusPlacesByCategory,
  normalizeGooglePoiName,
  prefetchCampusBuildings,
  prefetchCampusQuickCategories,
  resolveTappedMapSpot,
  searchCampusNearbyPlaces,
  type CampusPlaceResult,
  type CampusQuickCategory,
} from '@/lib/campusPlaceSearch';
import { formatWorldwideDistanceLabel } from '@/lib/fleaMeetupSpot';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { getUniversityMeta } from '@/data/universities';
import {
  fetchLiveV6DirectoryData,
  getUniversityId,
  type LiveCampusV6,
  type LiveCourseV6,
} from '@/lib/komanaviService';
import { startCampusGeofenceWatch, type GeofenceWatchSnapshot } from '@/lib/native';
import {
  clearCampusLocationPing,
  fetchLiveCampusPings,
  subscribeCampusLocationPings,
  upsertCampusLocationPing,
  type LiveLocationPingRow,
} from '@/lib/liveLocationAndPush';
import { isSupabaseConfigured } from '@/lib/supabase';
import {
  formatTimedLocationRemaining,
  type TimedLocationDurationMinutes,
} from '@/lib/timedLocationShare';
import {
  formatLocationRadiusLabel as formatRadiusLabel,
  useTimedLocationShareController,
} from '@/hooks/useTimedLocationShareController';
import { isDemoMapPinId } from '@/data/seed';
import { IS_DEMO_SEED_ENABLED, shouldPreserveQaDemoData } from '@/data/seedCore';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import {
  TimedLocationControlPopup,
  TimedLocationShareModal,
} from '@/components/map/TimedLocationShareModal';
import {
  TransitFavoriteConfirmModal,
  type PendingTransitFavoriteDraft,
} from '@/components/TransitFavoriteConfirmModal';
import { UserAvatar } from '@/components/UserAvatar';
import {
  getActiveOverlayCount,
  isOverlaySwipeBlocked,
  subscribeOverlayChange,
  useOverlayLock,
} from '@/lib/overlayNavigation';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import {
  CampusMapAdapter,
  resolveConfiguredMapProvider,
  type CampusMapAdapterHandle,
  type MapProvider,
} from '@/components/map/CampusMapAdapter';
import {
  buildGoogleMapsDirectionsUrl,
  openExternalMapUrl,
  type ExternalTravelMode,
} from '@/lib/externalMapLinks';
import { getYahooAreaCodeForUni } from '@/lib/transitFollowService';
import {
  fetchTransitDelaySummaries,
  normalizeTransitLineKey,
  openOfficialYahooTransitUrl,
  submitTransitDelayReport,
  type TransitDelayReportStatus,
  type TransitLineDelaySummary,
} from '@/lib/transitDelayReport';
import type {
  CampusMapData,
  CampusName,
  FriendNote,
  MapRadiusMeters,
  UniversityName,
} from '@/types/komanavi';

export type { MapRadiusMeters };

interface MapChapterProps {
  uni: UniversityName;
  isActive?: boolean;
  userId?: string;
  isAuthenticatedUser?: boolean;
  isGuest?: boolean;
  isMasterUser?: boolean;
  onRequireAuthGate?: (reasonText: string, title?: string) => void;
  nickname?: string;
  locationSharing: boolean;
  sharingPending?: boolean;
  sharingDisplay?: boolean;
  faculty?: string;
  assignedCampus?: CampusName;
  selectedCampus: CampusName;
  campusData: Record<CampusName, CampusMapData>;
  friendNotes?: FriendNote[];
  radiusMeters: MapRadiusMeters;
  doodleIdx?: number;
  customPhotoUrl?: string | null;
  favoriteStations?: string[];
  favoriteLines?: string[];
  onToggleFavoriteStation?: (station: string) => void;
  onToggleFavoriteLine?: (line: string) => void;
  onAddCustomTransitFavorite?: (kind: 'station' | 'line', value: string) => void;
  showDelayedTip?: boolean;
  onDismissTip?: () => void;
  onChangeRadius: (r: MapRadiusMeters) => void;
  onToggleLocation: () => void;
  onSetLocationSharing?: (next: boolean) => Promise<boolean> | boolean | void;
  onSelectCampus: (c: CampusName) => void;
  onSendMessageFromMap: (threadId: string, friendName: string, areaLabel?: string) => void;
  onOpenCourseSearchForUni?: (uniName: string, liveCourses: LiveCourseV6[]) => void;
}

function MapChapterInner(props: MapChapterProps) {
  const sharingDisplay = props.sharingDisplay ?? props.locationSharing;
  const [liveCampuses, setLiveCampuses] = useState<LiveCampusV6[]>([]);
  const [livePings, setLivePings] = useState<LiveLocationPingRow[]>([]);
  const [stationModalOpen, setStationModalOpen] = useState(false);
  useOverlayLock(stationModalOpen, () => setStationModalOpen(false));
  const stationSheet = useExpandableSheet({ onClose: () => setStationModalOpen(false) });
  const [customLineInput, setCustomLineInput] = useState('');
  const [pendingTransitAdd, setPendingTransitAdd] = useState<PendingTransitFavoriteDraft | null>(null);
  const [delaySummaries, setDelaySummaries] = useState<Record<string, TransitLineDelaySummary>>({});
  const [reportingLineKey, setReportingLineKey] = useState<string | null>(null);
  const [delayFeedback, setDelayFeedback] = useState<string | null>(null);
  const stationViewportRef = useRef<HTMLDivElement | null>(null);
  const stationMeasureRef = useRef<HTMLDivElement | null>(null);
  const [stationOverflowPx, setStationOverflowPx] = useState(0);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const ownUniId = getUniversityId(props.uni);
  const yahooAreaCode = useMemo(() => getYahooAreaCodeForUni(props.uni), [props.uni]);

  useEffect(() => {
    let active = true;
    void fetchTransitDelaySummaries(ownUniId).then((next) => {
      if (active) setDelaySummaries(next);
    });
    return () => {
      active = false;
    };
  }, [ownUniId, stationModalOpen]);

  const handleReportLineStatus = async (lineName: string, status: TransitDelayReportStatus) => {
    if (props.isGuest || !props.isAuthenticatedUser) {
      props.onRequireAuthGate?.(
        '在学生認証（.ac.jp）すると遅延・運転再開を報告できます',
        '在学生認証が必要です'
      );
      return;
    }
    const lineKey = normalizeTransitLineKey(lineName);
    if (!lineKey || reportingLineKey) return;
    setReportingLineKey(lineKey);
    setDelayFeedback(null);
    try {
      const res = await submitTransitDelayReport({
        universityId: ownUniId,
        userId: props.userId || 'local-student',
        lineName,
        status,
      });
      if (!res.ok) {
        setDelayFeedback(res.error ?? '報告できませんでした');
        return;
      }
      setDelayFeedback(status === 'delayed' ? `${lineName}の遅延を報告しました` : `${lineName}の運転再開を報告しました`);
      const next = await fetchTransitDelaySummaries(ownUniId);
      setDelaySummaries(next);
    } finally {
      setReportingLineKey(null);
    }
  };

  useEffect(() => {
    setSelectedPinId(null);
    setSelectedMapPoint(null);
  }, [ownUniId, props.assignedCampus]);

  useEffect(() => {
    setLiveCampuses([]);
    if (!isSupabaseConfigured) return;
    let cancelled = false;
    void fetchLiveV6DirectoryData(ownUniId).then((snap) => {
      if (cancelled) return;
      setLiveCampuses(snap.campuses.filter((c) => c.university_id === ownUniId));
    });
    return () => {
      cancelled = true;
    };
  }, [ownUniId]);

  const allowDemoPins =
    !props.isGuest &&
    !props.isAuthenticatedUser &&
    shouldPreserveQaDemoData(IS_DEMO_SEED_ENABLED, Boolean(props.isGuest), null);

  const mergedCampusData = useMemo<Record<CampusName, CampusMapData>>(() => {
    const sanitized: Record<CampusName, CampusMapData> = {};
    for (const [k, v] of Object.entries(props.campusData)) {
      sanitized[k] = {
        ...v,
        pins: allowDemoPins ? (v.pins ?? []) : (v.pins ?? []).filter((p) => !isDemoMapPinId(p.id)),
      };
    }

    for (const campus of getUniversityMeta(props.uni).campuses) {
      if (sanitized[campus.name]) continue;
      sanitized[campus.name] = { ...campus, campusCode: campus.code, pins: [] };
    }

    const matchingDbCampuses = liveCampuses.filter((c) => c.university_id === ownUniId);
    if (matchingDbCampuses.length === 0) {
      return sanitized;
    }

    const result: Record<CampusName, CampusMapData> = { ...sanitized };
    matchingDbCampuses.forEach((c) => {
      const existingEntry = Object.entries(sanitized).find(
        ([k, v]) => k === c.name || v.campusCode.toLowerCase() === c.code.toLowerCase()
      );
      const targetKey = existingEntry?.[0] ?? c.name;
      const existingFallback = existingEntry?.[1];
      const rawLat = Number(c.center_lat);
      const rawLng = Number(c.center_lng);
      const hasValidDbCenter =
        Number.isFinite(rawLat) &&
        Number.isFinite(rawLng) &&
        Math.abs(rawLat) > 1 &&
        Math.abs(rawLng) > 1;
      const center: [number, number] = hasValidDbCenter
        ? [rawLat, rawLng]
        : existingFallback?.center ?? [35.0324, 135.7243];
      const boundary: [number, number][] =
        Array.isArray(c.boundary) && c.boundary.length >= 3
          ? c.boundary
          : existingFallback?.boundary && existingFallback.boundary.length >= 3
            ? existingFallback.boundary
            : [
                [center[0] + 0.0022, center[1] - 0.0028],
                [center[0] + 0.0022, center[1] + 0.0028],
                [center[0] - 0.0022, center[1] + 0.0028],
                [center[0] - 0.0022, center[1] - 0.0028],
              ];
      const fallbackPins = existingFallback?.pins ?? [];
      result[targetKey] = {
        campusCode: c.code || existingFallback?.campusCode || targetKey,
        station: c.station || existingFallback?.station || '最寄り駅',
        nearbyStations: existingFallback?.nearbyStations,
        railLines: existingFallback?.railLines,
        roadMain: c.road_main || existingFallback?.roadMain || 'メイン通り',
        roadSub: c.road_sub || existingFallback?.roadSub || '駅前通り',
        riverName: c.river_name || existingFallback?.riverName || 'キャンパス周辺',
        center,
        boundary,
        pins: allowDemoPins
          ? fallbackPins.length > 0
            ? fallbackPins
            : [
                {
                  id: `mp_${c.code}_1`,
                  threadId: 'dm1',
                  name: 'はるか',
                  sub: '3年',
                  doodleIdx: 26,
                  lat: center[0] + 0.0014,
                  lng: center[1] - 0.0016,
                  zoneLabel: 'キャンパス外周 500m圏内',
                },
                {
                  id: `mp_${c.code}_2`,
                  threadId: 'dm2',
                  name: 'けんじ',
                  sub: '3年',
                  doodleIdx: 27,
                  lat: center[0] - 0.0016,
                  lng: center[1] + 0.0018,
                  zoneLabel: 'キャンパス外周 500m圏内',
                },
              ]
          : fallbackPins.filter((p) => !isDemoMapPinId(p.id)),
      };
    });
    return result;
  }, [liveCampuses, ownUniId, props.uni, props.campusData, allowDemoPins]);

  const campusKeys = Object.keys(mergedCampusData);
  const activeKey = mergedCampusData[props.selectedCampus] ? props.selectedCampus : campusKeys[0] ?? 'メイン';
  const visibleCampusKeys = campusKeys;
  const baseCampusInfo = mergedCampusData[activeKey];
  const cInfo = useMemo(() => {
    if (!baseCampusInfo) return baseCampusInfo;
    const livePins = livePings
      .filter((p) => p.user_id !== props.userId)
      .map((p) => ({
        id: `live_${p.user_id}`,
        threadId: p.user_id,
        name: p.nickname || '学生',
        avatarUrl: p.avatar_url ?? null,
        sub: p.status_text || 'キャンパス周辺',
        doodleIdx: p.doodle_idx ?? 0,
        lat: Number(p.lat),
        lng: Number(p.lng),
        zoneLabel: `${formatRadiusLabel((p.radius_meters as MapRadiusMeters) || 500)}圏内`,
      }));
    if (livePins.length > 0) {
      return { ...baseCampusInfo, pins: livePins };
    }
    if (!allowDemoPins) {
      return {
        ...baseCampusInfo,
        pins: (baseCampusInfo.pins ?? []).filter((p) => !isDemoMapPinId(p.id)),
      };
    }
    return baseCampusInfo;
  }, [baseCampusInfo, livePings, props.userId, allowDemoPins]);

  const configuredProvider = resolveConfiguredMapProvider();
  // On initial entry, show the Friends List first; tapping a friend opens their Memo card
  useEffect(() => {
    if (!props.locationSharing) setSelectedPinId(null);
  }, [props.locationSharing]);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [selectedMapPoint, setSelectedMapPoint] = useState<{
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
  } | null>(null);
  const spotResolveSeqRef = useRef(0);
  const [mapSearchOpen, setMapSearchOpen] = useState(false);
  const [mapSearchQuery, setMapSearchQuery] = useState('');
  const [mapSearchResults, setMapSearchResults] = useState<CampusPlaceResult[]>([]);
  const [mapSearching, setMapSearching] = useState(false);
  const [mapSearchEmpty, setMapSearchEmpty] = useState(false);
  const [activeQuickCategory, setActiveQuickCategory] = useState<CampusQuickCategory | null>(null);
  const [locatingMyPos, setLocatingMyPos] = useState(false);
  const [myPosition, setMyPosition] = useState<[number, number] | null>(null);
  const [externalTravelMode, setExternalTravelMode] = useState<ExternalTravelMode>('walking');
  const [outOfRadiusNotice, setOutOfRadiusNotice] = useState(false);
  useEffect(() => {
    spotResolveSeqRef.current += 1;
    setSelectedMapPoint(null);
    setActiveQuickCategory(null);
    setMapSearchResults([]);
    setMapSearchEmpty(false);
  }, [props.radiusMeters, activeKey]);
  useEffect(() => {
    if (!outOfRadiusNotice) return;
    const t = setTimeout(() => setOutOfRadiusNotice(false), 2600);
    return () => clearTimeout(t);
  }, [outOfRadiusNotice]);

  const openGoogleMapsDirections = (target: {
    lat?: number | null;
    lng?: number | null;
    label?: string | null;
    placeId?: string | null;
    travelMode?: ExternalTravelMode;
  }) => {
    const url = buildGoogleMapsDirectionsUrl({
      lat: target.lat,
      lng: target.lng,
      label: target.label,
      placeId: target.placeId,
      travelMode: target.travelMode ?? externalTravelMode,
    });
    openExternalMapUrl(url);
  };
  const [mapEngine, setMapEngine] = useState<MapProvider>(configuredProvider);
  const [, setGeofenceSnap] = useState<GeofenceWatchSnapshot>({
    insideSpace: true,
    distanceMeters: null,
    nativeBackgroundCapable: false,
    statusText: '公開範囲内のみ自動で位置表示',
  });

  const mapAdapterRef = useRef<CampusMapAdapterHandle | null>(null);

  const visiblePins = useMemo(
    () => (props.isGuest || !props.locationSharing ? [] : cInfo?.pins ?? []),
    [props.isGuest, props.locationSharing, cInfo?.pins]
  );

  const activePin =
    props.locationSharing && selectedPinId
      ? (cInfo?.pins ?? []).find((p) => p.id === selectedPinId) ?? null
      : null;

  const radiusLabel = formatRadiusLabel(props.radiusMeters);

  const cInfoStations = useMemo(() => {
    if (!cInfo) return [] as string[];
    return Array.from(new Set([cInfo.station, ...(cInfo.nearbyStations ?? [])].filter(Boolean)));
  }, [cInfo]);

  const cInfoLines = useMemo(() => {
    if (!cInfo) return [] as string[];
    return Array.from(new Set((cInfo.railLines ?? []).filter(Boolean)));
  }, [cInfo]);

  const stationSummaryText = useMemo(() => {
    if (cInfoStations.length === 0) return '';
    const headStations = cInfoStations.slice(0, 3).join(' · ');
    const extraStationCnt = Math.max(0, cInfoStations.length - 3);
    const stationsPart = extraStationCnt > 0 ? `${headStations} 他${extraStationCnt}駅` : headStations;
    const headLines = cInfoLines.slice(0, 3).join(' / ');
    const extraLineCnt = Math.max(0, cInfoLines.length - 3);
    const linesPart =
      cInfoLines.length > 0
        ? `（${headLines}${extraLineCnt > 0 ? ` 他${extraLineCnt}路線` : ''}）`
        : '';
    return `${stationsPart}${linesPart}`;
  }, [cInfoStations, cInfoLines]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  useEffect(() => {
    const viewport = stationViewportRef.current;
    const content = stationMeasureRef.current;
    if (!viewport || !content) {
      setStationOverflowPx(0);
      return;
    }
    const recalc = () => {
      const overflow = Math.max(0, content.scrollWidth - viewport.clientWidth);
      setStationOverflowPx(overflow > 4 ? overflow : 0);
    };
    recalc();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(recalc);
    ro.observe(viewport);
    ro.observe(content);
    return () => ro.disconnect();
  }, [stationSummaryText, activeKey]);

  const outerCircle = useMemo(() => {
    if (!cInfo) return null;
    const base = computeCampusOuterCircle(cInfo.boundary, props.radiusMeters, 72);
    return {
      ...base,
      center: cInfo.center,
      totalRadiusMeters: props.radiusMeters,
    };
  }, [cInfo, props.radiusMeters]);

  useEffect(() => {
    if (!isSupabaseConfigured || props.isGuest || !props.userId || !props.locationSharing || !activeKey) return;
    let cancelled = false;
    const loadPings = async () => {
      const rows = await fetchLiveCampusPings(ownUniId, activeKey);
      if (!cancelled) setLivePings(rows);
    };
    void loadPings();
    const unsub = subscribeCampusLocationPings(ownUniId, activeKey, () => {
      void loadPings();
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [ownUniId, activeKey, props.locationSharing, props.isGuest, props.userId]);

  const lastGeofenceSnapRef = useRef<{ inside: boolean; dist: number | null }>({ inside: true, dist: null });
  const lastRemotePingAtRef = useRef<number>(0);
  const sentClearPingRef = useRef<boolean>(false);

  const watchCenterLat = outerCircle?.center[0] ?? null;
  const watchCenterLng = outerCircle?.center[1] ?? null;

  // Prefetch named buildings & quick categories around the active campus from 1-shot R2 static POI bundle.
  useEffect(() => {
    if (props.isActive === false || watchCenterLat === null || watchCenterLng === null) return;
    const center: [number, number] = [watchCenterLat, watchCenterLng];
    void prefetchCampusBuildings(center, Math.max(props.radiusMeters, 1000), { universityId: ownUniId });
    prefetchCampusQuickCategories(center, props.radiusMeters, { universityId: ownUniId });
  }, [props.isActive, watchCenterLat, watchCenterLng, props.radiusMeters, ownUniId]);

  const mapSearchOrigin = useMemo<[number, number] | null>(() => {
    if (!outerCircle) return null;
    if (myPosition && distanceMetersBetween(outerCircle.center, myPosition) <= props.radiusMeters) {
      return myPosition;
    }
    return outerCircle.center;
  }, [outerCircle, myPosition, props.radiusMeters]);

  const computeSpotDistanceMeta = (lat: number, lng: number) => {
    const origin = mapSearchOrigin ?? outerCircle?.center ?? null;
    if (!origin) return { distanceMeters: null, walkingMinutes: null };
    const dist = Math.round(distanceMetersBetween(origin, [lat, lng]));
    return { distanceMeters: dist, walkingMinutes: estimateWalkingMinutes(dist) };
  };

  const selectMapPlaceResult = (place: CampusPlaceResult) => {
    if (!outerCircle) return;
    const distFromCampus = distanceMetersBetween(outerCircle.center, [place.lat, place.lng]);
    if (distFromCampus > props.radiusMeters) {
      setOutOfRadiusNotice(true);
      return;
    }
    spotResolveSeqRef.current += 1;
    setSelectedPinId(null);
    setOutOfRadiusNotice(false);
    const meta = computeSpotDistanceMeta(place.lat, place.lng);
    setSelectedMapPoint({
      lat: place.lat,
      lng: place.lng,
      placeName: place.name,
      categoryLabel: place.categoryLabel ?? null,
      address: place.subtitle && place.subtitle !== place.name && place.subtitle !== place.categoryLabel ? place.subtitle : null,
      distanceMeters: meta.distanceMeters,
      walkingMinutes: meta.walkingMinutes,
      snappedToBuilding: true,
      resolving: false,
    });
    setMapSearchOpen(false);
    setMapSearchResults([]);
    setMapSearchEmpty(false);
    mapAdapterRef.current?.setView(place.lat, place.lng, 18);
  };

  const handleRunCampusSearch = async () => {
    const q = mapSearchQuery.trim();
    if (!q || !outerCircle) return;
    const origin = mapSearchOrigin ?? outerCircle.center;
    setMapSearching(true);
    setMapSearchEmpty(false);
    setActiveQuickCategory(null);
    setMapSearchOpen(true);
    try {
      const results = await searchCampusNearbyPlaces(q, origin, {
        maxRadiusMeters: props.radiusMeters,
        preferCampusCache: true,
        universityId: ownUniId,
      });
      setMapSearchResults(results);
      setMapSearchEmpty(results.length === 0);
    } finally {
      setMapSearching(false);
    }
  };

  const handleSelectQuickCategory = async (category: CampusQuickCategory) => {
    if (!outerCircle) return;
    if (activeQuickCategory === category && mapSearchOpen) {
      setActiveQuickCategory(null);
      setMapSearchOpen(false);
      setMapSearchResults([]);
      setMapSearchEmpty(false);
      return;
    }
    const origin = mapSearchOrigin ?? outerCircle.center;
    setActiveQuickCategory(category);
    setMapSearchOpen(true);
    setMapSearching(true);
    setMapSearchEmpty(false);
    try {
      const list = await listCampusPlacesByCategory(category, origin, props.radiusMeters, {
        universityId: ownUniId,
      });
      // Filter strictly within campus radius around campus center, sorted closest to user/campus
      const insideCampus = list
        .filter((p) => distanceMetersBetween(outerCircle.center, [p.lat, p.lng]) <= props.radiusMeters)
        .sort((a, b) => a.distanceMeters - b.distanceMeters);
      setMapSearchResults(insideCampus);
      setMapSearchEmpty(insideCampus.length === 0);
    } finally {
      setMapSearching(false);
    }
  };

  const handleLocateMeOrCampus = async () => {
    if (!outerCircle || locatingMyPos) return;
    setLocatingMyPos(true);
    const applyPos = (lat: number, lng: number) => {
      setLocatingMyPos(false);
      setMyPosition([lat, lng]);
      if (distanceMetersBetween(outerCircle.center, [lat, lng]) <= props.radiusMeters) {
        setOutOfRadiusNotice(false);
        mapAdapterRef.current?.setView(lat, lng, 17.5);
      } else {
        setOutOfRadiusNotice(false);
        mapAdapterRef.current?.setView(outerCircle.center[0], outerCircle.center[1]);
      }
    };
    try {
      if (Capacitor.isNativePlatform()) {
        let perm = await Geolocation.checkPermissions().catch(() => null);
        if (perm && perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
          perm = await Geolocation.requestPermissions().catch(() => null);
        }
        if (perm && (perm.location === 'granted' || perm.coarseLocation === 'granted')) {
          const pos = await Geolocation.getCurrentPosition({
            enableHighAccuracy: true,
            timeout: 7000,
            maximumAge: 20_000,
          });
          applyPos(pos.coords.latitude, pos.coords.longitude);
          return;
        }
      }
    } catch {
      // Fall back to browser geolocation or campus center
    }
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => applyPos(pos.coords.latitude, pos.coords.longitude),
        () => {
          setLocatingMyPos(false);
          mapAdapterRef.current?.setView(outerCircle.center[0], outerCircle.center[1]);
        },
        { enableHighAccuracy: true, timeout: 7000, maximumAge: 20_000 }
      );
      return;
    }
    setLocatingMyPos(false);
    mapAdapterRef.current?.setView(outerCircle.center[0], outerCircle.center[1]);
  };

  const {
    timedStatus,
    timedTickNow,
    timedShareActive,
    timedPickerOpen,
    setTimedPickerOpen,
    selectedDuration,
    setSelectedDuration,
    timedControlOpen,
    setTimedControlOpen,
    timedStarting,
    handleLocationSwitchPress,
    handleConfirmTimedShareStart,
    handleExtendTimedShare,
    handleStopTimedShare,
  } = useTimedLocationShareController({
    uni: props.uni,
    userId: props.userId,
    isGuest: props.isGuest,
    nickname: props.nickname,
    doodleIdx: props.doodleIdx,
    campusName: activeKey,
    centerLat: watchCenterLat,
    centerLng: watchCenterLng,
    radiusMeters: props.radiusMeters,
    locationSharing: props.locationSharing,
    sharingDisplay,
    onToggleLocation: props.onToggleLocation,
    onSetLocationSharing: props.onSetLocationSharing,
    onRequireAuthGate: props.onRequireAuthGate,
    syncNativeConfig: true,
  });
  const timedShareActiveRef = useRef(timedShareActive);
  timedShareActiveRef.current = timedShareActive;

  useEffect(() => {
    if (!props.locationSharing || watchCenterLat === null || watchCenterLng === null) return;
    const activeUid = props.userId || '';
    let stopped = false;
    lastRemotePingAtRef.current = 0;
    sentClearPingRef.current = false;
    const clear = () => {
      if (!activeUid) return;
      lastRemotePingAtRef.current = 0;
      void clearCampusLocationPing(activeUid);
    };
    const clearIfHidden = () => {
      // When the Android timed foreground service is running, do NOT clear presence on screen-off/background.
      if (document.hidden && !timedShareActiveRef.current) clear();
    };
    document.addEventListener('visibilitychange', clearIfHidden);
    const stop = startCampusGeofenceWatch({
      enabled: props.locationSharing,
      centerLat: watchCenterLat,
      centerLng: watchCenterLng,
      totalRadiusMeters: props.radiusMeters,
      onUpdate: (snap) => {
        if (stopped || document.hidden) return;
        const prev = lastGeofenceSnapRef.current;
        const distChanged =
          snap.distanceMeters === null
            ? prev.dist !== null
            : prev.dist === null || Math.abs(snap.distanceMeters - prev.dist) >= 35;
        if (snap.insideSpace !== prev.inside || distChanged) {
          lastGeofenceSnapRef.current = { inside: snap.insideSpace, dist: snap.distanceMeters };
          setGeofenceSnap(snap);
        }
        if (!activeUid || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(activeUid)) {
          return;
        }
        const now = Date.now();
        if (snap.insideSpace && typeof snap.lat === 'number' && typeof snap.lng === 'number') {
          sentClearPingRef.current = false;
          if (now - lastRemotePingAtRef.current >= 5_000) {
            lastRemotePingAtRef.current = now;
            void upsertCampusLocationPing({
              userId: activeUid,
              universityId: ownUniId,
              campusName: activeKey,
              nickname: props.nickname || '学生',
              doodleIdx: props.doodleIdx ?? 0,
              lat: snap.lat,
              lng: snap.lng,
              radiusMeters: props.radiusMeters,
            }).then(() => {
              if ((stopped || document.hidden) && !timedShareActiveRef.current) clear();
            });
          }
        } else if (!snap.insideSpace && !sentClearPingRef.current) {
          sentClearPingRef.current = true;
          void clearCampusLocationPing(activeUid);
        }
      },
    });
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', clearIfHidden);
      stop();
      if (!timedShareActiveRef.current) clear();
    };
  }, [
    props.locationSharing,
    watchCenterLat,
    watchCenterLng,
    props.radiusMeters,
    props.userId,
    props.nickname,
    props.doodleIdx,
    ownUniId,
    activeKey,
  ]);

  const isMarqueeActive = stationOverflowPx > 0 && !prefersReducedMotion;
  const renderStationLineCopy = (ariaHidden = false) => (
    <span aria-hidden={ariaHidden || undefined} className="inline-flex items-center whitespace-nowrap pr-8">
      <span>{cInfoStations.slice(0, 3).join(' · ')}</span>
      {cInfoStations.length > 3 && (
        <span className="ml-1 font-bold text-ink-primary">他{cInfoStations.length - 3}駅</span>
      )}
      {cInfoLines.length > 0 && (
        <span className="text-[var(--kn-text-muted)] ml-1">
          （{cInfoLines.slice(0, 3).join(' / ')}
          {cInfoLines.length > 3 && (
            <span className="ml-1 font-bold text-ink-primary">他{cInfoLines.length - 3}路線</span>
          )}
          ）
        </span>
      )}
    </span>
  );

  const [globalOverlayActive, setGlobalOverlayActive] = useState(false);

  useEffect(() => {
    const syncOverlay = () => {
      setGlobalOverlayActive(getActiveOverlayCount() > 0 || isOverlaySwipeBlocked());
    };
    syncOverlay();
    return subscribeOverlayChange(syncOverlay);
  }, []);

  const hasMapSearchDropdown = mapSearchOpen && (mapSearching || mapSearchResults.length > 0 || mapSearchEmpty);
  const isMapOverlayOpen =
    stationModalOpen ||
    timedPickerOpen ||
    timedControlOpen ||
    Boolean(pendingTransitAdd) ||
    hasMapSearchDropdown ||
    globalOverlayActive;

  return (
    <div
      className={`h-full w-full max-w-full overflow-x-hidden flex flex-col ${
        mapEngine === 'google-native' ? 'bg-transparent' : 'bg-[var(--kn-surface)]'
      }`}
    >
      <header
        data-allow-chapter-swipe="true"
        style={{ touchAction: 'pan-y' }}
        className="px-4 pt-2 pb-1 bg-[var(--kn-surface)] flex items-center justify-between gap-2 min-w-0 shrink-0"
      >
        <div className="min-w-0 flex items-center gap-2">
          <h1 className="kn-chapter-title truncate">マップ</h1>
          {!props.isGuest && sharingDisplay && timedShareActive && timedStatus && (
            <button
              type="button"
              onClick={() => setTimedControlOpen(true)}
              className="px-2 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-primary)] inline-flex items-center gap-1 shrink-0 smooth-tap"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-status-success)] shrink-0" />
              <span className="font-num">{formatTimedLocationRemaining(timedStatus.expiresAtMs, timedTickNow)}</span>
            </button>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-busy={props.sharingPending || timedStarting}
          disabled={props.sharingPending || timedStarting}
          aria-checked={props.isGuest ? false : sharingDisplay}
          aria-label={`近くの友だち表示 ${props.isGuest ? 'OFF' : sharingDisplay ? 'ON' : 'OFF'}`}
          onClick={handleLocationSwitchPress}
          className="min-h-[44px] min-w-0 max-w-full inline-flex items-center gap-2 kn-press shrink-0"
        >
          <span
            className={`text-[12px] font-semibold truncate ${
              !props.isGuest && sharingDisplay
                ? 'text-[var(--kn-text-primary)]'
                : 'text-[var(--kn-text-secondary)]'
            }`}
          >
            近くの友だち {!props.isGuest && sharingDisplay ? 'ON' : 'OFF'}
          </span>
          <span
            className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full p-[2px] transition-colors duration-150 ${
              !props.isGuest && sharingDisplay ? 'bg-[var(--kn-status-success)]' : 'bg-[var(--kn-border-strong)]'
            }`}
          >
            <span
              className={`inline-block h-[18px] w-[18px] rounded-full bg-[#FFFFFF] shadow transition-transform duration-150 ease-out ${
                !props.isGuest && sharingDisplay ? 'translate-x-[16px]' : 'translate-x-0'
              }`}
            />
          </span>
        </button>
      </header>

      {/* Compact Campus Tabs + Radius Segment (Flat single-layer chrome) */}
      <div
        data-allow-chapter-swipe="true"
        style={{ touchAction: 'pan-y' }}
        className="px-4 bg-[var(--kn-surface)] border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2 min-w-0 shrink-0"
      >
        <div className="min-w-0 flex-1 inline-flex items-center gap-1 overflow-x-auto no-scrollbar whitespace-nowrap select-none">
          {visibleCampusKeys.map((camp) => {
            const isSelected = activeKey === camp;
            return (
              <button
                key={camp}
                type="button"
                onClick={() => {
                  props.onSelectCampus(camp);
                  setSelectedPinId(null);
                  setSelectedMapPoint(null);
                }}
                title={camp}
                aria-pressed={isSelected}
                className={`shrink-0 min-h-[44px] px-2 text-[13px] kn-press inline-flex items-center justify-center border-b-2 transition-colors ${
                  isSelected
                    ? 'border-[var(--kn-text-primary)] font-bold text-[var(--kn-text-primary)]'
                    : 'border-transparent font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                }`}
              >
                {camp}
              </button>
            );
          })}
        </div>

        <div
          data-tutorial-target="tutorial-map-radius"
          className="flex items-center gap-0.5 bg-[var(--kn-surface-subtle)] p-0.5 rounded-full shrink-0 my-1.5"
        >
          {([500, 1000, 1500] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => props.onChangeRadius(r)}
              aria-pressed={props.radiusMeters === r}
              aria-label={`半径${formatRadiusLabel(r)}`}
              className={`min-h-[36px] px-2 kn-control font-num text-[11px] text-center whitespace-nowrap kn-press transition-colors ${
                props.radiusMeters === r
                  ? 'bg-[var(--kn-surface)] font-bold text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                  : 'font-medium text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              {formatRadiusLabel(r)}
            </button>
          ))}
        </div>
      </div>

      {/* Compact Campus Station (Max 3 + 他N駅) & Seamless GPU Marquee */}
      {cInfo && (
        <button
          type="button"
          data-allow-chapter-swipe="true"
          style={{ touchAction: 'pan-y' }}
          onClick={() => setStationModalOpen(true)}
          className="w-full px-4 min-h-[36px] bg-[var(--kn-bg)] hover:bg-[var(--kn-surface-hover)] flex items-center gap-2 text-left shrink-0 smooth-tap"
          title="タップして利用駅・お気に入り路線を管理"
        >
          <span className="text-[11px] font-bold text-[var(--kn-text-primary)] shrink-0">
            利用駅・路線
          </span>
          <div
            ref={stationViewportRef}
            className={`flex-1 min-w-0 overflow-hidden relative ${isMarqueeActive ? 'komanavi-marquee-mask' : ''}`}
          >
            {/* Hidden single-copy measurer so overflow check is exact */}
            <div
              ref={stationMeasureRef}
              aria-hidden="true"
              className="pointer-events-none absolute opacity-0 whitespace-nowrap text-[11px]"
            >
              {renderStationLineCopy(true)}
            </div>
            {isMarqueeActive ? (
              <div className="komanavi-marquee-loop text-[11px] text-ink-secondary">
                {renderStationLineCopy(false)}
                {renderStationLineCopy(true)}
              </div>
            ) : (
              <div className="truncate text-[11px] text-ink-secondary">
                <span>{cInfoStations.slice(0, 3).join(' · ')}</span>
                {cInfoStations.length > 3 && (
                  <span className="ml-1 font-bold text-ink-primary">他{cInfoStations.length - 3}駅</span>
                )}
                {cInfoLines.length > 0 && (
                  <span className="text-[var(--kn-text-muted)] ml-1">
                    （{cInfoLines.slice(0, 3).join(' / ')}
                    {cInfoLines.length > 3 && (
                      <span className="ml-1 font-bold text-ink-primary">他{cInfoLines.length - 3}路線</span>
                    )}
                    ）
                  </span>
                )}
              </div>
            )}
          </div>
          {(() => {
            const activeDelayedCount = Object.values(delaySummaries).filter((s) => s.isDelayed).length;
            if (activeDelayedCount <= 0) return null;
            return (
              <span className="px-2 py-0.5 kn-tag bg-[#F04452] text-[#FFFFFF] shrink-0 font-num">
                遅延報告 {activeDelayedCount}路線
              </span>
            );
          })()}
          {((props.favoriteStations?.length ?? 0) + (props.favoriteLines?.length ?? 0)) > 0 && (
            <span className="kn-transit-star px-2 py-0.5 kn-tag shrink-0">
              ★ {(props.favoriteStations?.length ?? 0) + (props.favoriteLines?.length ?? 0)}
            </span>
          )}
          <AppIcon name="chevronRight" className="w-3.5 h-3.5 shrink-0 text-[var(--kn-text-secondary)]" />
        </button>
      )}

      {/* Clean Single-Row Search Bar + Quick Category Pills (Toss-style, Swipe-friendly) */}
      {cInfo && outerCircle && (
        <div
          data-allow-chapter-swipe="true"
          style={{ touchAction: 'pan-y' }}
          className="px-4 py-2 bg-[var(--kn-surface)] border-b border-[var(--kn-border-subtle)] space-y-2 shrink-0"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="relative flex-1 min-w-0">
              <AppIcon
                name="search"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--kn-text-muted)]"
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
                className="w-full h-10 pl-9 pr-9 rounded-2xl bg-[var(--kn-surface-subtle)] border-0 text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] outline-none focus:ring-2 focus:ring-[#3182F6]/30"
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
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-[var(--kn-border-strong)] text-[#FFFFFF] flex items-center justify-center smooth-tap"
                >
                  <AppIcon name="close" className="w-3 h-3" />
                </button>
              ) : null}
            </div>
            {mapSearchQuery.trim() && (
              <button
                type="button"
                disabled={mapSearching}
                onClick={() => void handleRunCampusSearch()}
                className="h-10 px-3.5 rounded-2xl bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 disabled:opacity-50 smooth-tap"
              >
                {mapSearching && !activeQuickCategory ? '検索中' : '検索'}
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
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
                      ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                      : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)] hover:text-[var(--kn-text-primary)]'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Interactive Map Canvas */}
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
            locationSharing={props.locationSharing}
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

        {hasMapSearchDropdown && (
          <div
            data-no-chapter-swipe="strict"
            className="absolute inset-x-3 top-2.5 z-[435] max-h-[58%] overflow-y-auto no-scrollbar p-2 rounded-[20px] bg-[var(--kn-surface)] shadow-[0_8px_28px_-8px_rgba(25,31,40,0.16),0_1px_3px_rgba(25,31,40,0.06)] divide-y divide-[var(--kn-border-subtle)] anim-pop"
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
                  className="w-full px-2.5 py-2.5 hover:bg-[var(--kn-surface-subtle)] text-left flex items-center justify-between gap-3 transition-colors smooth-tap"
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
                  <div className="shrink-0 text-right font-num">
                    <div className="text-[12px] font-bold text-[var(--kn-text-primary)]">
                      {formatWorldwideDistanceLabel(place.distanceMeters)}
                    </div>
                    <div className="text-[11px] text-[var(--kn-text-muted)]">
                      徒歩{place.walkingMinutes ?? estimateWalkingMinutes(place.distanceMeters)}分
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        )}

        {outOfRadiusNotice && (
          <div
            role="status"
            className="pointer-events-none absolute top-3 left-3 right-[68px] z-[430] px-3 py-2 rounded-xl bg-[var(--kn-text-primary)] text-[var(--kn-surface)] text-[12px] font-semibold anim-pop"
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
          <div className="absolute top-3 right-3 z-[420] flex flex-col gap-2" data-no-chapter-swipe="strict">
            <div className="flex flex-col rounded-2xl bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sm)] border border-[var(--kn-border-subtle)] divide-y divide-[var(--kn-border-subtle)]">
              <button
                type="button"
                onClick={() => mapAdapterRef.current?.zoomIn()}
                aria-label="拡大"
                className="w-[44px] h-[44px] rounded-t-2xl text-[20px] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] smooth-tap"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => mapAdapterRef.current?.zoomOut()}
                aria-label="縮小"
                className="w-[44px] h-[44px] rounded-b-2xl text-[20px] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] smooth-tap"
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
              className="w-[44px] h-[44px] rounded-2xl bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sm)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center disabled:opacity-50 smooth-tap"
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
                matchedPing?.status_text?.trim() && activePin.zoneLabel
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
                  <div className="text-[12px] text-[var(--kn-text-secondary)] truncate mt-0.5 flex items-center gap-1.5">
                    {typeof selectedMapPoint.distanceMeters === 'number' && (
                      <span className="font-num font-semibold text-[var(--kn-brand)] shrink-0">
                        {formatWorldwideDistanceLabel(selectedMapPoint.distanceMeters)} · 徒歩{selectedMapPoint.walkingMinutes ?? estimateWalkingMinutes(selectedMapPoint.distanceMeters)}分
                      </span>
                    )}
                    <span className="truncate">
                      {selectedMapPoint.address || `${activeKey}周辺`}
                    </span>
                  </div>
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
                      className={`min-h-[44px] min-w-[44px] px-2 kn-control text-[12px] font-bold smooth-tap ${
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
                  className="flex-1 min-h-[44px] px-3 rounded-xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 smooth-tap"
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
              className="pointer-events-auto max-w-full min-w-0 px-4 py-2.5 rounded-[var(--kn-radius-card)] bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sm)] text-center smooth-tap"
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
              className="pointer-events-auto px-4 py-3 rounded-[var(--kn-radius-card)] bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sm)] text-center space-y-2 min-w-0 max-w-full"
            >
              <div className="text-[12px] font-bold text-[var(--kn-text-primary)] break-words">
                位置共有がOFFになっています
              </div>
              <div className="text-[11px] text-[var(--kn-text-secondary)] leading-relaxed break-words">
                設定時間中のみキャンパス周辺で共有されます
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 min-w-0">
                <button
                  type="button"
                  data-allow-chapter-swipe="true"
                  style={{ touchAction: 'pan-y' }}
                  onClick={handleLocationSwitchPress}
                  className="px-3.5 py-1.5 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold whitespace-nowrap smooth-tap"
                >
                  時間を選んで共有をON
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
                    className="px-3 py-1.5 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] text-[12px] font-bold inline-flex items-center gap-1 min-w-0 max-w-full smooth-tap"
                  >
                    <AppIcon name="externalLink" className="w-3 h-3 shrink-0" />
                    <span className="truncate">{activeKey}へ経路案内</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : visiblePins.length === 0 ? (
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-[410] flex justify-center">
            <div
              data-allow-chapter-swipe="true"
              style={{ touchAction: 'pan-y' }}
              className="pointer-events-auto px-4 py-2.5 rounded-[var(--kn-radius-card)] bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sm)] text-center space-y-1.5 min-w-0 max-w-full"
            >
              <div className="text-[12px] font-bold text-[var(--kn-text-primary)] break-words">
                現在、{activeKey}周辺（半径{radiusLabel}）にいる友だちはいません
              </div>
              <div className="text-[11px] text-[var(--kn-text-secondary)] break-words">
                {timedShareActive && timedStatus
                  ? `時間指定で共有中（${formatTimedLocationRemaining(timedStatus.expiresAtMs, timedTickNow)}）· 通知から停止可`
                  : '時間指定またはアプリ使用中のみエリアが共有されます'}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 min-w-0">
                <button
                  type="button"
                  data-allow-chapter-swipe="true"
                  style={{ touchAction: 'pan-y' }}
                  onClick={() => setTimedControlOpen(true)}
                  className="px-3 py-1 rounded-lg bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] text-[11px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap smooth-tap"
                >
                  <span>{timedShareActive ? '時間変更・停止' : '時間指定で共有'}</span>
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
                    className="px-3 py-1 rounded-lg bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] text-[11px] font-bold inline-flex items-center justify-center gap-1 min-w-0 max-w-full smooth-tap"
                  >
                    <AppIcon name="externalLink" className="w-3 h-3 shrink-0" />
                    <span className="truncate">{activeKey}へ経路案内</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : cInfo ? (
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-[410] flex flex-wrap items-center justify-center gap-2 min-w-0">
            <button
              type="button"
              data-allow-chapter-swipe="true"
              style={{ touchAction: 'pan-y' }}
              onClick={() => setTimedControlOpen(true)}
              className="pointer-events-auto px-3 py-2 kn-control bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] text-[12px] font-bold shadow-[var(--kn-shadow-xs)] inline-flex items-center gap-1.5 max-w-full smooth-tap"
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
              className="pointer-events-auto px-3.5 py-2 kn-control bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] text-[12px] font-bold shadow-[var(--kn-shadow-xs)] inline-flex items-center gap-1.5 min-w-0 max-w-full smooth-tap"
            >
              <AppIcon name="externalLink" className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{activeKey}へ経路案内</span>
            </button>
          </div>
        ) : null}
      </div>

      {/* Campus Stations & Favorite Lines Expandable Sheet */}
      {stationModalOpen && cInfo && (
        <ModalPortal>
          <div ref={stationSheet.overlayRef} className={getExpandableSheetOverlayClass(stationSheet.isFullscreen, 'z-50')}>
            <div onClick={stationSheet.animateClose} className="absolute inset-0 bg-black/35 anim-fade" />
            <div
              ref={stationSheet.sheetRef}
              {...stationSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(stationSheet.isFullscreen, stationSheet.hasSheetInteracted, 'h-[76dvh]')}
            >
              <div
                ref={stationSheet.headerDragZoneRef}
                {...stationSheet.headerHandlers}
                className="px-4 pt-3 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={stationSheet.grabberProps} isFullscreen={stationSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-bold text-[var(--kn-text-primary)] truncate">
                      {activeKey}の利用駅・路線
                    </h3>
                    <p className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5">
                      ★登録で遅延時に通知
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={stationSheet.animateClose}
                    aria-label="閉じる"
                    className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-secondary)] flex items-center justify-center shrink-0 smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div ref={stationSheet.scrollRef} className="flex-1 overflow-y-auto no-scrollbar p-4 safe-sheet-pb space-y-4">
                <div className="p-3 rounded-2xl bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate">
                        {props.uni} {activeKey}
                      </div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)] truncate">
                        最寄り: {cInfo.station}
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 bg-[var(--kn-surface)] p-0.5 rounded-lg border border-[var(--kn-border-subtle)] shrink-0">
                      {(['walking', 'transit'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setExternalTravelMode(mode)}
                          className={`px-2 py-1 rounded-md text-[11px] font-bold smooth-tap ${
                            externalTravelMode === mode
                              ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                              : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                          }`}
                        >
                          {mode === 'walking' ? '徒歩' : '電車'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        openGoogleMapsDirections({
                          lat: cInfo.center[0],
                          lng: cInfo.center[1],
                          label: `${props.uni} ${activeKey}`,
                          travelMode: externalTravelMode,
                        })
                      }
                      className="py-2 px-2.5 rounded-xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 smooth-tap"
                    >
                      <AppIcon name="externalLink" className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">キャンパス経路案内</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openGoogleMapsDirections({
                          label: cInfo.station.endsWith('駅') ? cInfo.station : `${cInfo.station}駅`,
                          travelMode: externalTravelMode,
                        })
                      }
                      className="py-2 px-2.5 rounded-xl bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] text-[12px] font-bold inline-flex items-center justify-center gap-1.5 smooth-tap"
                    >
                      <AppIcon name="train" className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">駅へ経路案内</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[12px] font-bold text-[var(--kn-text-primary)] flex items-center gap-1">
                    <AppIcon name="pin" className="w-3.5 h-3.5 text-[var(--kn-text-primary)]" />
                    <span>利用駅（全{cInfoStations.length}駅）</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {cInfoStations.map((st) => {
                      const isFav = props.favoriteStations?.includes(st) ?? false;
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => {
                            if (isFav) {
                              props.onToggleFavoriteStation?.(st);
                            } else {
                              setPendingTransitAdd({ kind: 'station', value: st });
                            }
                          }}
                          className={`px-2.5 py-1 kn-control text-[12px] font-semibold smooth-tap inline-flex items-center gap-1 ${
                            isFav
                              ? 'kn-transit-star'
                              : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:bg-[var(--kn-surface-hover)]'
                          }`}
                        >
                          <AppIcon name="star" className={`w-3 h-3 ${isFav ? 'text-current' : 'text-[var(--kn-text-muted)]'}`} />
                          <span>{st}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[12px] font-bold text-[var(--kn-text-primary)] flex items-center gap-1 min-w-0">
                      <AppIcon name="train" className="w-3.5 h-3.5 text-[var(--kn-text-primary)] shrink-0" />
                      <span className="truncate">対象路線 · 遅延報告</span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        openOfficialYahooTransitUrl(
                          props.favoriteLines?.[0] ?? cInfoLines[0] ?? null,
                          yahooAreaCode
                        )
                      }
                      className="px-2.5 py-1 kn-control bg-[#191F28] text-[#FFFFFF] text-[11px] font-bold shrink-0 kn-press whitespace-nowrap"
                    >
                      運行状況を見る ↗
                    </button>
                  </div>

                  {delayFeedback && (
                    <div
                      role="status"
                      className="px-3 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] text-[12px] font-semibold text-[var(--kn-text-primary)]"
                    >
                      {delayFeedback}
                    </div>
                  )}

                  <div className="space-y-2">
                    {Array.from(new Set([...(props.favoriteLines ?? []), ...cInfoLines])).map((line) => {
                      const isFav = props.favoriteLines?.includes(line) ?? false;
                      const lineKey = normalizeTransitLineKey(line);
                      const summary = delaySummaries[lineKey];
                      const isDelayed = Boolean(summary?.isDelayed);
                      const isBusy = reportingLineKey === lineKey;
                      return (
                        <div
                          key={line}
                          className="p-2.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] space-y-2 min-w-0"
                        >
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => {
                                if (isFav) {
                                  props.onToggleFavoriteLine?.(line);
                                } else {
                                  setPendingTransitAdd({ kind: 'line', value: line });
                                }
                              }}
                              className="min-w-0 flex items-center gap-1.5 text-left smooth-tap"
                            >
                              <AppIcon
                                name="star"
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isFav ? 'text-[#F59E0B]' : 'text-[var(--kn-text-muted)]'
                                }`}
                              />
                              <span className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">
                                {line}
                              </span>
                            </button>
                            {isDelayed && summary?.badgeLabel && (
                              <span className="px-2 py-0.5 kn-tag bg-[#F04452] text-[#FFFFFF] font-num shrink-0 whitespace-nowrap">
                                {summary.badgeLabel}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openOfficialYahooTransitUrl(line, yahooAreaCode)}
                              className="px-2.5 py-1.5 kn-control bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[11px] font-semibold text-[var(--kn-text-primary)] kn-press whitespace-nowrap"
                            >
                              運行状況を見る ↗
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleReportLineStatus(line, 'delayed')}
                              className="px-2.5 py-1.5 kn-control bg-[#191F28] text-[#FFFFFF] text-[11px] font-bold disabled:opacity-50 kn-press whitespace-nowrap"
                            >
                              {isBusy ? '送信中...' : '遅延を報告'}
                            </button>
                            {isDelayed && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleReportLineStatus(line, 'resumed')}
                                className="px-2.5 py-1.5 kn-control bg-[var(--kn-surface)] border border-[var(--kn-border-strong)] text-[11px] font-bold text-[var(--kn-text-primary)] disabled:opacity-50 kn-press whitespace-nowrap"
                              >
                                運転再開を報告
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {props.onAddCustomTransitFavorite && (
                  <div className="pt-2.5 border-t border-[var(--kn-border-subtle)] space-y-1.5">
                    <div className="text-[12px] font-bold text-[var(--kn-text-primary)]">お気に入りの駅・路線を追加</div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={customLineInput}
                        onChange={(e) => setCustomLineInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter') return;
                          e.preventDefault();
                          const clean = customLineInput.trim();
                          if (!clean) return;
                          setPendingTransitAdd({
                            kind: clean.endsWith('駅') ? 'station' : 'line',
                            value: clean,
                          });
                        }}
                        placeholder="駅・路線名"
                        className="flex-1 bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] kn-control px-3.5 py-2 text-[12px] text-[var(--kn-text-primary)] focus:bg-[var(--kn-surface)] focus:border-[var(--kn-border-focus)] outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const clean = customLineInput.trim();
                          if (!clean) return;
                          setPendingTransitAdd({
                            kind: clean.endsWith('駅') ? 'station' : 'line',
                            value: clean,
                          });
                        }}
                        className="px-3.5 py-2 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 kn-press"
                      >
                        追加
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Prominent Disclosure & Timed Foreground Location Share Popup (Google Play FGS compliant) */}
      <TimedLocationShareModal
        open={timedPickerOpen}
        campusLabel={activeKey || 'キャンパス'}
        radiusLabel={radiusLabel}
        selectedDuration={selectedDuration}
        onSelectDuration={setSelectedDuration}
        starting={timedStarting}
        onConfirm={(dur: TimedLocationDurationMinutes) => void handleConfirmTimedShareStart(dur)}
        onClose={() => setTimedPickerOpen(false)}
      />

      <TimedLocationControlPopup
        open={timedControlOpen}
        campusLabel={activeKey || 'キャンパス'}
        timedShareActive={timedShareActive}
        timedStatus={timedStatus}
        tickNow={timedTickNow}
        onExtend={(dur: TimedLocationDurationMinutes) => void handleExtendTimedShare(dur)}
        onStop={() => void handleStopTimedShare()}
        onClose={() => setTimedControlOpen(false)}
      />

      <TransitFavoriteConfirmModal
        draft={pendingTransitAdd}
        onCancel={() => setPendingTransitAdd(null)}
        onConfirm={() => {
          if (!pendingTransitAdd) return;
          props.onAddCustomTransitFavorite?.(pendingTransitAdd.kind, pendingTransitAdd.value);
          setCustomLineInput('');
          setPendingTransitAdd(null);
        }}
      />
    </div>
  );
}

export const MapChapter = memoWithStableCallbacks(MapChapterInner);
