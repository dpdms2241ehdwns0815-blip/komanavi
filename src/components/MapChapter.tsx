'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { memoWithStableCallbacks } from '@/hooks/useStableCallback';
import {
  computeCampusOuterCircle,
  computeUserSpotDistanceMeta,
  distanceMetersBetween,
} from '@/lib/geo';
import {
  listCampusPlacesByCategory,
  prefetchCampusBuildings,
  prefetchCampusQuickCategories,
  searchCampusNearbyPlaces,
  type CampusPlaceResult,
  type CampusQuickCategory,
} from '@/lib/campusPlaceSearch';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { getUniversityMeta } from '@/data/universities';
import {
  fetchLiveV6DirectoryData,
  getUniversityId,
  type LiveCampusV6,
  type LiveCourseV6,
} from '@/lib/komanaviService';
import { startCampusGeofenceWatch } from '@/lib/native';
import {
  clearCampusLocationPing,
  fetchLiveCampusPings,
  subscribeCampusLocationPings,
  upsertCampusLocationPing,
  type LiveLocationPingRow,
} from '@/lib/liveLocationAndPush';
import { isSupabaseConfigured } from '@/lib/supabase';
import {
  formatLocationRadiusLabel as formatRadiusLabel,
  useTimedLocationShareController,
} from '@/hooks/useTimedLocationShareController';
import { isDemoMapPinId } from '@/data/seed';
import { showAppToast } from '@/lib/appToast';
import {
  CHAT_MAP_PIN_FOCUS_EVENT,
  consumePendingChatMapPinFocus,
  getVisibleCampusPins,
  peekPendingChatMapPinFocus,
} from '@/lib/chatMapPins';
import { IS_DEMO_SEED_ENABLED, shouldPreserveQaDemoData } from '@/data/seedCore';
import type { SelectedMapPoint } from '@/components/map/MapCanvas';
import { MapChapterView } from '@/components/map/MapChapterView';
import type { PendingTransitFavoriteDraft } from '@/components/TransitFavoriteConfirmModal';
import {
  getActiveOverlayCount,
  isOverlaySwipeBlocked,
  subscribeOverlayChange,
  useOverlayLock,
} from '@/lib/overlayNavigation';
import {
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import {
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
  retainTransitDelaySummaries,
  submitTransitDelayReport,
  type TransitDelayReportStatus,
  type TransitDelaySummaryResult,
} from '@/lib/transitDelayReport';
import type {
  CampusMapData,
  CampusName,
  FriendNote,
  MapRadiusMeters,
  UniversityName,
} from '@/types/komanavi';

export type { MapRadiusMeters };

export interface MapChapterProps {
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
  const [delayRefresh, setDelayRefresh] = useState(0);
  const [delaySnapshot, setDelaySnapshot] = useState<(TransitDelaySummaryResult & {
    universityId: string;
    refresh: number;
  }) | null>(null);
  const [reportingLineKey, setReportingLineKey] = useState<string | null>(null);
  const stationViewportRef = useRef<HTMLDivElement | null>(null);
  const stationMeasureRef = useRef<HTMLDivElement | null>(null);
  const [stationOverflowPx, setStationOverflowPx] = useState(0);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const ownUniId = getUniversityId(props.uni);
  const yahooAreaCode = useMemo(() => getYahooAreaCodeForUni(props.uni), [props.uni]);
  const currentDelaySnapshot = delaySnapshot?.universityId === ownUniId ? delaySnapshot : null;
  const delaySummaries = currentDelaySnapshot?.summaries ?? {};
  const delaySummaryStatus = currentDelaySnapshot?.refresh === delayRefresh
    ? currentDelaySnapshot.status
    : 'loading';

  useEffect(() => {
    const controller = new AbortController();
    void fetchTransitDelaySummaries(ownUniId, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      setDelaySnapshot((previous) => ({
        universityId: ownUniId,
        refresh: delayRefresh,
        status: result.status,
        summaries: result.status === 'ready'
          ? result.summaries
          : retainTransitDelaySummaries(
            previous?.universityId === ownUniId ? previous.summaries : {},
            result.summaries
          ),
      }));
    });
    return () => controller.abort();
  }, [ownUniId, delayRefresh]);

  const refreshDelaySummaries = () => setDelayRefresh((refresh) => refresh + 1);
  const openTransitSheet = () => {
    setStationModalOpen(true);
    if (delaySummaryStatus !== 'loading') refreshDelaySummaries();
  };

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
    try {
      const res = await submitTransitDelayReport({
        universityId: ownUniId,
        userId: props.userId || 'local-student',
        lineName,
        status,
      });
      if (!res.ok) {
        showAppToast(res.error ?? '報告できませんでした', 'error');
        return;
      }
      showAppToast(status === 'delayed' ? `${lineName}の遅延を報告しました` : `${lineName}の運転再開を報告しました`);
      refreshDelaySummaries();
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
    const pins = getVisibleCampusPins(
      baseCampusInfo.pins,
      livePins,
      Boolean(props.isGuest),
      props.locationSharing,
    );
    return { ...baseCampusInfo, pins };
  }, [baseCampusInfo, livePings, props.userId, props.isGuest, props.locationSharing]);

  const configuredProvider = resolveConfiguredMapProvider();
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [selectedMapPoint, setSelectedMapPoint] = useState<SelectedMapPoint | null>(null);
  const spotResolveSeqRef = useRef(0);
  const [mapSearchOpen, setMapSearchOpen] = useState(false);
  const [mapSearchQuery, setMapSearchQuery] = useState('');
  const [mapSearchResults, setMapSearchResults] = useState<CampusPlaceResult[]>([]);
  const [mapSearching, setMapSearching] = useState(false);
  const [mapSearchEmpty, setMapSearchEmpty] = useState(false);
  const [activeQuickCategory, setActiveQuickCategory] = useState<CampusQuickCategory | null>(null);
  const [locatingMyPos, setLocatingMyPos] = useState(false);
  const [myPosition, setMyPosition] = useState<[number, number] | null>(null);
  const autoLocationPermissionPromptedRef = useRef(false);
  const updateMyPosition = (lat: number, lng: number) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return;
    setMyPosition((prev) => {
      if (prev && distanceMetersBetween(prev, [lat, lng]) < 5) return prev;
      return [lat, lng];
    });
  };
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

  const mapAdapterRef = useRef<CampusMapAdapterHandle | null>(null);

  const visiblePins = useMemo(() => cInfo?.pins ?? [], [cInfo]);
  const activePin = selectedPinId
    ? visiblePins.find((pin) => pin.id === selectedPinId) ?? null
    : null;

  const isMapChapterActive = props.isActive !== false;
  const selectCampus = props.onSelectCampus;
  const [focusSignal, setFocusSignal] = useState(0);
  useEffect(() => {
    const onFocusPin = () => setFocusSignal((v) => v + 1);
    window.addEventListener(CHAT_MAP_PIN_FOCUS_EVENT, onFocusPin);
    return () => window.removeEventListener(CHAT_MAP_PIN_FOCUS_EVENT, onFocusPin);
  }, []);

  useEffect(() => {
    if (!isMapChapterActive) return;
    const pending = peekPendingChatMapPinFocus();
    if (!pending) return;
    if (pending.campus && pending.campus !== activeKey && mergedCampusData[pending.campus]) {
      selectCampus(pending.campus);
      return;
    }
    const found = visiblePins.find((pin) => pin.id === pending.pinId);
    if (!found) return;
    consumePendingChatMapPinFocus(found.id);
    setSelectedMapPoint(null);
    setSelectedPinId(found.id);
    mapAdapterRef.current?.panTo(found.lat, found.lng);
    const retryTimer = window.setTimeout(() => {
      mapAdapterRef.current?.panTo(found.lat, found.lng);
    }, 350);
    return () => window.clearTimeout(retryTimer);
  }, [activeKey, focusSignal, isMapChapterActive, mergedCampusData, selectCampus, visiblePins]);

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

  const lastRemotePingAtRef = useRef<number>(0);
  const sentClearPingRef = useRef<boolean>(false);

  const watchCenterLat = outerCircle?.center[0] ?? null;
  const watchCenterLng = outerCircle?.center[1] ?? null;

  // Give the initial tile requests a head start before speculative place searches.
  useEffect(() => {
    if (props.isActive === false || watchCenterLat === null || watchCenterLng === null) return;
    const center: [number, number] = [watchCenterLat, watchCenterLng];
    const timer = window.setTimeout(() => {
      void prefetchCampusBuildings(center, Math.max(props.radiusMeters, 1000), { universityId: ownUniId });
      prefetchCampusQuickCategories(center, props.radiusMeters, { universityId: ownUniId });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [props.isActive, watchCenterLat, watchCenterLng, props.radiusMeters, ownUniId]);

  // Keep the user's real GPS location fresh while the Map tab is active so distances & walking times reflect their position.
  useEffect(() => {
    if (props.isActive === false) return;
    let cancelled = false;
    let nativeWatchId: string | null = null;
    let browserWatchId: number | null = null;

    const startBrowserWatch = () => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (!cancelled) updateMyPosition(pos.coords.latitude, pos.coords.longitude);
        },
        () => undefined,
        { enableHighAccuracy: false, timeout: 6000, maximumAge: 60_000 }
      );
      browserWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (!cancelled) updateMyPosition(pos.coords.latitude, pos.coords.longitude);
        },
        () => undefined,
        { enableHighAccuracy: true, timeout: 10_000, maximumAge: 15_000 }
      );
    };

    const startTracking = async () => {
      if (Capacitor.isNativePlatform()) {
        try {
          let perm = await Geolocation.checkPermissions().catch(() => null);
          const isGranted = (p: typeof perm) =>
            Boolean(p && (p.location === 'granted' || p.coarseLocation === 'granted'));
          if (
            perm &&
            !isGranted(perm) &&
            perm.location !== 'denied' &&
            perm.coarseLocation !== 'denied' &&
            !autoLocationPermissionPromptedRef.current
          ) {
            autoLocationPermissionPromptedRef.current = true;
            perm = await Geolocation.requestPermissions().catch(() => perm);
          }
          if (cancelled || !isGranted(perm)) return;

          // Fast initial position (cached/network) so meters & minutes appear immediately
          void Geolocation.getCurrentPosition({
            enableHighAccuracy: false,
            timeout: 5000,
            maximumAge: 60_000,
          })
            .then((pos) => {
              if (!cancelled) updateMyPosition(pos.coords.latitude, pos.coords.longitude);
            })
            .catch(() => undefined);

          const watchId = await Geolocation.watchPosition(
            { enableHighAccuracy: true, timeout: 10_000, maximumAge: 15_000 },
            (pos) => {
              if (!cancelled && pos?.coords) {
                updateMyPosition(pos.coords.latitude, pos.coords.longitude);
              }
            }
          );
          if (cancelled) {
            void Geolocation.clearWatch({ id: watchId }).catch(() => undefined);
          } else {
            nativeWatchId = watchId;
          }
          return;
        } catch {
          // Fall through to browser geolocation
        }
      }
      if (!cancelled) startBrowserWatch();
    };

    const gpsStartTimer = window.setTimeout(() => {
      if (!cancelled) void startTracking();
    }, 380);

    return () => {
      cancelled = true;
      window.clearTimeout(gpsStartTimer);
      if (nativeWatchId !== null) {
        void Geolocation.clearWatch({ id: nativeWatchId }).catch(() => undefined);
      }
      if (browserWatchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(browserWatchId);
      }
    };
  }, [props.isActive]);

  const computeSpotDistanceMeta = (lat: number, lng: number) =>
    computeUserSpotDistanceMeta(myPosition, lat, lng);

  const displayedMapSearchResults = useMemo<CampusPlaceResult[]>(() => {
    if (!myPosition || mapSearchResults.length === 0) return mapSearchResults;
    return mapSearchResults
      .map((item) => {
        const meta = computeUserSpotDistanceMeta(myPosition, item.lat, item.lng);
        return {
          ...item,
          distanceMeters: meta.distanceMeters ?? item.distanceMeters,
          walkingMinutes: meta.walkingMinutes ?? item.walkingMinutes,
        };
      })
      .sort((a, b) => a.distanceMeters - b.distanceMeters);
  }, [mapSearchResults, myPosition]);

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
    setMapSearching(true);
    setMapSearchEmpty(false);
    setActiveQuickCategory(null);
    setMapSearchOpen(true);
    try {
      const results = await searchCampusNearbyPlaces(q, outerCircle.center, {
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
    setActiveQuickCategory(category);
    setMapSearchOpen(true);
    setMapSearching(true);
    setMapSearchEmpty(false);
    try {
      const list = await listCampusPlacesByCategory(category, outerCircle.center, props.radiusMeters, {
        universityId: ownUniId,
      });
      // Filter strictly within campus radius around campus center; user-based distance sorting runs in displayedMapSearchResults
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
      updateMyPosition(lat, lng);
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
        if (typeof snap.lat === 'number' && typeof snap.lng === 'number') {
          updateMyPosition(snap.lat, snap.lng);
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
    <MapChapterView
      {...{
        props,
        sharingDisplay,
        timedShareActive,
        timedStatus,
        timedTickNow,
        timedStarting,
        setTimedControlOpen,
        handleLocationSwitchPress,
        visibleCampusKeys,
        activeKey,
        setSelectedPinId,
        selectedMapPoint,
        setSelectedMapPoint,
        cInfo,
        stationModalOpen,
        openTransitSheet,
        stationSheet,
        cInfoStations,
        cInfoLines,
        stationViewportRef,
        stationMeasureRef,
        isMarqueeActive,
        renderStationLineCopy,
        delaySummaries,
        delaySummaryStatus,
        refreshDelaySummaries,
        outerCircle,
        mapSearchQuery,
        setMapSearchQuery,
        activeQuickCategory,
        mapSearchOpen,
        setMapSearchResults,
        setMapSearchEmpty,
        setActiveQuickCategory,
        handleRunCampusSearch,
        mapSearching,
        handleSelectQuickCategory,
        mapEngine,
        configuredProvider,
        mapAdapterRef,
        visiblePins,
        activePin,
        isMapOverlayOpen,
        spotResolveSeqRef,
        setOutOfRadiusNotice,
        computeSpotDistanceMeta,
        hasMapSearchDropdown,
        radiusLabel,
        mapSearchResults: displayedMapSearchResults,
        mapSearchEmpty,
        setMapSearchOpen,
        selectMapPlaceResult,
        outOfRadiusNotice,
        locatingMyPos,
        handleLocateMeOrCampus,
        livePings,
        setExternalTravelMode,
        externalTravelMode,
        openGoogleMapsDirections,
        setMapEngine,
        yahooAreaCode,
        reportingLineKey,
        handleReportLineStatus,
        customLineInput,
        setCustomLineInput,
        setPendingTransitAdd,
        pendingTransitAdd,
        timedControlOpen,
        timedPickerOpen,
        setTimedPickerOpen,
        selectedDuration,
        setSelectedDuration,
        handleConfirmTimedShareStart,
        handleExtendTimedShare,
        handleStopTimedShare,
      }}
    />
  );
}

export const MapChapter = memoWithStableCallbacks(MapChapterInner);
