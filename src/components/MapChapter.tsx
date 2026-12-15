'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { memoWithStableCallbacks } from '@/hooks/useStableCallback';
import { computeCampusOuterCircle } from '@/lib/geo';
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
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  TIMED_LOCATION_DURATION_OPTIONS,
  formatTimedLocationRemaining,
  getTimedLocationShareStatus,
  isTimedLocationActive,
  markTimedLocationDisclosureAccepted,
  startTimedLocationShare,
  stopTimedLocationShare,
  subscribeTimedLocationShareState,
  updateTimedLocationShareConfig,
  type TimedLocationDurationMinutes,
  type TimedLocationShareStatus,
} from '@/lib/timedLocationShare';
import { isDemoMapPinId } from '@/data/seed';
import { IS_DEMO_SEED_ENABLED, shouldPreserveQaDemoData } from '@/data/seedCore';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { TossActionPopup } from '@/components/TossActionPopup';
import {
  TransitFavoriteConfirmModal,
  type PendingTransitFavoriteDraft,
} from '@/components/TransitFavoriteConfirmModal';
import { UserAvatar } from '@/components/UserAvatar';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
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

function formatRadiusLabel(meters: MapRadiusMeters): string {
  return meters >= 1000 ? `${(meters / 1000).toString().replace(/\.0$/, '')}km` : `${meters}m`;
}

function MapChapterInner(props: MapChapterProps) {
  const sharingDisplay = props.sharingDisplay ?? props.locationSharing;
  const [liveCampuses, setLiveCampuses] = useState<LiveCampusV6[]>([]);
  const [livePings, setLivePings] = useState<LiveLocationPingRow[]>([]);
  const [timedStatus, setTimedStatus] = useState<TimedLocationShareStatus | null>(null);
  const [timedPickerOpen, setTimedPickerOpen] = useState(false);
  const [selectedDuration, setSelectedDuration] = useState<TimedLocationDurationMinutes>(60);
  const [timedControlOpen, setTimedControlOpen] = useState(false);
  const [timedStarting, setTimedStarting] = useState(false);
  const [timedTickNow, setTimedTickNow] = useState<number>(() => Date.now());
  const timedShareActive = isTimedLocationActive(timedStatus, timedTickNow);
  const timedShareActiveRef = useRef(timedShareActive);
  timedShareActiveRef.current = timedShareActive;
  const [stationModalOpen, setStationModalOpen] = useState(false);
  useOverlayLock(stationModalOpen, () => setStationModalOpen(false));
  useOverlayLock(timedPickerOpen, () => setTimedPickerOpen(false));
  useOverlayLock(timedControlOpen, () => setTimedControlOpen(false));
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
  const campusChipDrag = useHorizontalDragScroll();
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
  const [selectedMapPoint, setSelectedMapPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [externalTravelMode, setExternalTravelMode] = useState<ExternalTravelMode>('walking');
  const [outOfRadiusNotice, setOutOfRadiusNotice] = useState(false);
  useEffect(() => {
    setSelectedMapPoint(null);
  }, [props.radiusMeters]);
  useEffect(() => {
    if (!outOfRadiusNotice) return;
    const t = setTimeout(() => setOutOfRadiusNotice(false), 2600);
    return () => clearTimeout(t);
  }, [outOfRadiusNotice]);

  const openGoogleMapsDirections = (target: {
    lat?: number | null;
    lng?: number | null;
    label?: string | null;
    travelMode?: ExternalTravelMode;
  }) => {
    const url = buildGoogleMapsDirectionsUrl({
      lat: target.lat,
      lng: target.lng,
      label: target.label,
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

  const setLocationSharingRef = useRef(props.onSetLocationSharing);
  setLocationSharingRef.current = props.onSetLocationSharing;
  const locationSharingRef = useRef(props.locationSharing);
  locationSharingRef.current = props.locationSharing;

  // Hydrate Android Foreground Service (or web fallback) timed sharing status & listen for notification Stop / expiry
  useEffect(() => {
    if (props.isGuest || !props.userId) {
      setTimedStatus(null);
      return;
    }
    let cancelled = false;
    const syncStatus = async () => {
      const next = await getTimedLocationShareStatus(props.userId);
      if (cancelled) return;
      setTimedTickNow(Date.now());
      setTimedStatus(next.active ? next : null);
      // If a timed session expired or was stopped from notification bar while backgrounded, sync switch OFF
      if (!next.active && timedShareActiveRef.current && locationSharingRef.current) {
        void setLocationSharingRef.current?.(false);
      }
    };
    void syncStatus();
    const unsub = subscribeTimedLocationShareState((next) => {
      if (cancelled) return;
      setTimedTickNow(Date.now());
      setTimedStatus(next.active ? next : null);
      if (
        !next.active &&
        (next.reason === 'notification_stop' || next.reason === 'expired' || next.reason === 'auth_expired') &&
        locationSharingRef.current
      ) {
        void setLocationSharingRef.current?.(false);
      }
    });
    const onVis = () => {
      if (!document.hidden) void syncStatus();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      unsub();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [props.isGuest, props.userId]);

  // Keep remaining-time label fresh and auto-stop when timer hits 0
  useEffect(() => {
    if (!timedStatus?.active || !timedStatus.expiresAtMs) return;
    const remaining = timedStatus.expiresAtMs - Date.now();
    if (remaining <= 0) {
      setTimedStatus(null);
      void stopTimedLocationShare('expired');
      if (locationSharingRef.current) {
        void setLocationSharingRef.current?.(false);
      }
      return;
    }
    const tickId = window.setInterval(() => {
      setTimedTickNow(Date.now());
    }, 15_000);
    const expireId = window.setTimeout(() => {
      setTimedStatus(null);
      void stopTimedLocationShare('expired');
      if (locationSharingRef.current) {
        void setLocationSharingRef.current?.(false);
      }
    }, remaining + 500);
    return () => {
      window.clearInterval(tickId);
      window.clearTimeout(expireId);
    };
  }, [timedStatus]);

  // Stop timed foreground service immediately if locationSharing is turned OFF externally (e.g. Settings)
  useEffect(() => {
    if (!props.locationSharing && timedStatus?.active) {
      setTimedStatus(null);
      void stopTimedLocationShare('user_stopped');
    }
  }, [props.locationSharing, timedStatus?.active]);

  // Keep running Android foreground service synced with campus, radius, nickname, and refreshed JWT
  useEffect(() => {
    if (!timedShareActive || watchCenterLat === null || watchCenterLng === null || !activeKey) return;
    void updateTimedLocationShareConfig({
      campusName: activeKey,
      centerLat: watchCenterLat,
      centerLng: watchCenterLng,
      radiusMeters: props.radiusMeters,
      nickname: props.nickname || '学生',
      doodleIdx: props.doodleIdx ?? 0,
    });
  }, [timedShareActive, activeKey, watchCenterLat, watchCenterLng, props.radiusMeters, props.nickname, props.doodleIdx]);

  useEffect(() => {
    if (!timedShareActive || !isSupabaseConfigured || !supabase) return;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.access_token) {
        void updateTimedLocationShareConfig({ accessToken: session.access_token });
      }
    });
    return () => {
      data.subscription.unsubscribe();
    };
  }, [timedShareActive]);

  const handleConfirmTimedShareStart = async (durationMinutes: TimedLocationDurationMinutes) => {
    if (timedStarting || props.isGuest) return;
    setTimedStarting(true);
    try {
      markTimedLocationDisclosureAccepted(props.userId);
      const allowed = props.onSetLocationSharing
        ? await props.onSetLocationSharing(true)
        : (props.onToggleLocation(), true);
      if (allowed === false) {
        return;
      }
      if (props.userId && activeKey && watchCenterLat !== null && watchCenterLng !== null) {
        const started = await startTimedLocationShare({
          userId: props.userId,
          universityId: ownUniId,
          campusName: activeKey,
          nickname: props.nickname || '学生',
          doodleIdx: props.doodleIdx ?? 0,
          centerLat: watchCenterLat,
          centerLng: watchCenterLng,
          radiusMeters: props.radiusMeters,
          durationMinutes,
        });
        if (started.ok) {
          setTimedTickNow(Date.now());
          setTimedStatus(started.status);
        }
      }
      setTimedPickerOpen(false);
    } finally {
      setTimedStarting(false);
    }
  };

  const handleExtendTimedShare = async (durationMinutes: TimedLocationDurationMinutes) => {
    setTimedControlOpen(false);
    if (!props.userId || !activeKey || watchCenterLat === null || watchCenterLng === null) return;
    if (timedShareActive) {
      const updated = await updateTimedLocationShareConfig({
        campusName: activeKey,
        centerLat: watchCenterLat,
        centerLng: watchCenterLng,
        radiusMeters: props.radiusMeters,
        nickname: props.nickname || '学生',
        doodleIdx: props.doodleIdx ?? 0,
        durationMinutes,
      });
      if (updated) {
        setTimedTickNow(Date.now());
        setTimedStatus(updated);
        return;
      }
    }
    const started = await startTimedLocationShare({
      userId: props.userId,
      universityId: ownUniId,
      campusName: activeKey,
      nickname: props.nickname || '学生',
      doodleIdx: props.doodleIdx ?? 0,
      centerLat: watchCenterLat,
      centerLng: watchCenterLng,
      radiusMeters: props.radiusMeters,
      durationMinutes,
    });
    if (started.ok) {
      setTimedTickNow(Date.now());
      setTimedStatus(started.status);
    }
  };

  const handleStopTimedShare = async () => {
    setTimedControlOpen(false);
    setTimedStatus(null);
    await stopTimedLocationShare('user_stopped');
    if (props.onSetLocationSharing) {
      await props.onSetLocationSharing(false);
    } else if (props.locationSharing) {
      props.onToggleLocation();
    }
  };

  const handleLocationSwitchPress = () => {
    if (props.isGuest) {
      props.onRequireAuthGate?.(
        '近くの友だち表示と時間指定の位置共有には、在学生認証（.ac.jp）が必要です。',
        '近くの友だち表示は在学生限定です'
      );
      return;
    }
    if (sharingDisplay) {
      void handleStopTimedShare();
      return;
    }
    setTimedPickerOpen(true);
  };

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

  return (
    <div className="h-full w-full max-w-full overflow-x-hidden flex flex-col bg-[var(--kn-surface)]">
      <header className="px-4 pt-2 pb-1 bg-[var(--kn-surface)] flex items-center justify-between gap-2 min-w-0 shrink-0">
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
      <div className="px-4 bg-[var(--kn-surface)] border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2 min-w-0 shrink-0">
        <div
          {...campusChipDrag.handlers}
          className="min-w-0 flex-1 inline-flex items-center gap-1 overflow-x-auto no-scrollbar whitespace-nowrap select-none"
        >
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

      {/* Interactive Map Canvas */}
      <div
        data-no-chapter-swipe="strict"
        style={{ touchAction: 'none' }}
        className="relative isolate flex-1 min-h-[200px] bg-surface-subtle overflow-hidden"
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
            onSelectPin={(pinId) => {
              setSelectedMapPoint(null);
              setSelectedPinId(pinId);
              const found = cInfo.pins.find((p) => p.id === pinId);
              if (found) {
                mapAdapterRef.current?.panTo(found.lat, found.lng);
              }
            }}
            onMapClick={(lat, lng) => {
              setSelectedPinId(null);
              const dLat = (lat - outerCircle.center[0]) * 111_320;
              const dLng =
                (lng - outerCircle.center[1]) * 111_320 * Math.cos((outerCircle.center[0] * Math.PI) / 180);
              if (Math.hypot(dLat, dLng) > props.radiusMeters) {
                setSelectedMapPoint(null);
                setOutOfRadiusNotice(true);
                return;
              }
              setOutOfRadiusNotice(false);
              setSelectedMapPoint({ lat, lng });
            }}
            onEngineChange={setMapEngine}
          />
        )}

        {outOfRadiusNotice && (
          <div
            role="status"
            className="pointer-events-none absolute top-3 left-3 right-[68px] z-[430] px-3 py-2 rounded-xl bg-[var(--kn-text-primary)] text-[var(--kn-surface)] text-[12px] font-semibold anim-pop"
          >
            半径{formatRadiusLabel(props.radiusMeters)}以内にピンを置けます
          </div>
        )}

        {/* Transparent Left/Right Edge Rails for Deliberate Edge-to-Edge Chapter Swiping */}
        <div
          data-map-edge-swipe="left"
          aria-hidden="true"
          style={{ touchAction: 'pan-y' }}
          className="absolute left-0 top-0 bottom-0 w-9 z-[415]"
        />
        <div
          data-map-edge-swipe="right"
          aria-hidden="true"
          style={{ touchAction: 'pan-y' }}
          className="absolute right-0 top-0 bottom-0 w-9 z-[415]"
        />

        {mapEngine === 'osm' && (
          <div className="absolute top-3 right-3 z-[420] flex flex-col rounded-2xl bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sm)] border border-[var(--kn-border-subtle)] divide-y divide-[var(--kn-border-subtle)]" data-no-chapter-swipe="strict">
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
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] border border-[var(--kn-border-subtle)] text-[var(--kn-text-primary)] flex items-center justify-center shrink-0">
                    <AppIcon name="pin" className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[15px] font-bold text-[var(--kn-text-primary)] break-words">
                      選択した地点（{activeKey}周辺）
                    </div>
                    <div className="font-num text-[11px] text-[var(--kn-text-secondary)] truncate">
                      {selectedMapPoint.lat.toFixed(5)}, {selectedMapPoint.lng.toFixed(5)}
                    </div>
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
                      label: `${activeKey}周辺`,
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
                時間を選んでONにすると、画面を閉じている間もキャンパス周辺の現在地が自動更新されます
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
                  ? `時間指定で共有中（${formatTimedLocationRemaining(timedStatus.expiresAtMs, timedTickNow)}）· 通知からいつでも停止できます`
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
            <div onClick={() => setStationModalOpen(false)} className="absolute inset-0 bg-black/35 anim-fade" />
            <div
              ref={stationSheet.sheetRef}
              {...stationSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(stationSheet.isFullscreen, stationSheet.hasSheetInteracted, 'max-h-[82dvh]')}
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
                      ★登録すると遅延時に優先通知されます
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStationModalOpen(false)}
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
      {timedPickerOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-[88] flex items-center justify-center p-5"
            onClick={() => {
              if (!timedStarting) setTimedPickerOpen(false);
            }}
          >
            <div className="absolute inset-0 bg-[#191F28]/45 anim-fade" />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="時間指定で位置を共有"
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-[336px] rounded-[24px] bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] shadow-[0_20px_50px_rgba(25,31,40,0.24)] p-5 overflow-hidden anim-pop"
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-[18px] font-bold tracking-[-0.015em] text-[var(--kn-text-primary)] leading-snug">
                    時間指定で位置を共有
                  </h2>
                  <p className="mt-1 inline-flex items-center gap-1 text-[12px] font-medium text-[var(--kn-text-muted)] max-w-full">
                    <AppIcon name="pinOutline" className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{activeKey || 'キャンパス'}周辺 · 半径{radiusLabel}</span>
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="閉じる"
                  disabled={timedStarting}
                  onClick={() => setTimedPickerOpen(false)}
                  className="w-8 h-8 -mr-1 -mt-1 rounded-full text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>

              {/* Clean Segmented Duration Control */}
              <div className="mt-4">
                <div className="p-1 rounded-2xl bg-[var(--kn-surface-subtle)] grid grid-cols-3 gap-1">
                  {TIMED_LOCATION_DURATION_OPTIONS.map((opt) => {
                    const active = selectedDuration === opt.minutes;
                    return (
                      <button
                        key={opt.minutes}
                        type="button"
                        onClick={() => setSelectedDuration(opt.minutes)}
                        aria-pressed={active}
                        className={`h-10 py-2 px-2 rounded-xl text-[13px] flex items-center justify-center transition-colors smooth-tap ${
                          active
                            ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] font-bold shadow-[0_2px_8px_rgba(25,31,40,0.08)]'
                            : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] font-semibold'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Scannable Prominent Disclosure Items (No bulky gray box) */}
              <ul className="mt-4 space-y-2.5 border-t border-[var(--kn-border-subtle)] pt-3.5 text-[12px] leading-[1.55] text-[var(--kn-text-secondary)]">
                <li className="flex items-start gap-2 min-w-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-brand)] mt-[7px] shrink-0" />
                  <div className="min-w-0 flex-1 break-words [word-break:normal] [overflow-wrap:anywhere]">
                    <div className="font-semibold text-[var(--kn-text-primary)]">画面を閉じても自動更新</div>
                    <div>設定時間までキャンパス周辺の現在地を更新します。</div>
                  </div>
                </li>
                <li className="flex items-start gap-2 min-w-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-brand)] mt-[7px] shrink-0" />
                  <div className="min-w-0 flex-1 break-words [word-break:normal] [overflow-wrap:anywhere]">
                    <div className="font-semibold text-[var(--kn-text-primary)]">通知から1タップ停止</div>
                    <div>共有中はステータスバーに通知が表示され、いつでも終了できます。</div>
                  </div>
                </li>
                <li className="flex items-start gap-2 min-w-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--kn-brand)] mt-[7px] shrink-0" />
                  <div className="min-w-0 flex-1 break-words [word-break:normal] [overflow-wrap:anywhere]">
                    <div className="font-semibold text-[var(--kn-text-primary)]">自動終了で安心</div>
                    <div>時間終了またはキャンパス外へ移動すると自動で停止します。</div>
                  </div>
                </li>
              </ul>

              {/* Single Clear Brand CTA */}
              <div className="mt-5 space-y-2">
                <button
                  type="button"
                  disabled={timedStarting}
                  onClick={() => void handleConfirmTimedShareStart(selectedDuration)}
                  className="w-full h-12 py-3 rounded-2xl bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold flex items-center justify-center disabled:opacity-50 transition-colors smooth-tap"
                >
                  {timedStarting
                    ? '開始中...'
                    : `${TIMED_LOCATION_DURATION_OPTIONS.find((o) => o.minutes === selectedDuration)?.label ?? '1時間'}、位置を共有する`}
                </button>
                <p className="text-center text-[11px] text-[var(--kn-text-muted)]">
                  開始すると位置情報の取得・時間指定共有に同意したことになります
                </p>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      <TossActionPopup
        open={timedControlOpen}
        title="時間指定の位置共有"
        subtitle={
          timedShareActive && timedStatus
            ? `${activeKey}周辺 · ${formatTimedLocationRemaining(timedStatus.expiresAtMs, timedTickNow)}（通知バーからも停止可能）`
            : `${activeKey}周辺で共有中`
        }
        actions={[
          ...TIMED_LOCATION_DURATION_OPTIONS.map((opt) => ({
            key: `dur_${opt.minutes}`,
            label: `今から${opt.label}共有する`,
            onClick: () => void handleExtendTimedShare(opt.minutes),
          })),
          {
            key: 'stop',
            label: '位置共有を停止する',
            tone: 'danger' as const,
            onClick: () => void handleStopTimedShare(),
          },
        ]}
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
