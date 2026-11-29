'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DOODLE_LIST } from '@/data/constants';
import { computeCampusOuterCircle } from '@/lib/geo';
import {
  fetchLiveV6CoursesByUniversity,
  fetchLiveV6DirectoryData,
  getUniversityId,
  type LiveCampusV6,
  type LiveCourseV6,
  type LiveUniversityV6,
} from '@/lib/komanaviService';
import { startCampusGeofenceWatch, type GeofenceWatchSnapshot } from '@/lib/native';
import { isSupabaseConfigured } from '@/lib/supabase';
import { ContextualTipBanner } from '@/components/ContextualTipBanner';
import { UserAvatar } from '@/components/UserAvatar';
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
  locationSharing: boolean;
  selectedCampus: CampusName;
  campusData: Record<CampusName, CampusMapData>;
  radiusMeters: MapRadiusMeters;
  friendNotes?: FriendNote[];
  doodleIdx?: number;
  customPhotoUrl?: string | null;
  showDelayedTip?: boolean;
  onDismissTip?: () => void;
  onChangeRadius: (r: MapRadiusMeters) => void;
  onToggleLocation: () => void;
  onSelectCampus: (c: CampusName) => void;
  onSendMessageFromMap: (threadId: string, friendName: string) => void;
  onOpenCourseSearchForUni?: (uniName: string, liveCourses: LiveCourseV6[]) => void;
}

const GOOGLE_MAPS_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? '';

const GOOGLE_MONO_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#f5f5f5' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#616161' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#f5f5f5' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#e9ecef' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#edf2ee' }] },
];

type GoogleMapsWin = Window & {
  google?: {
    maps?: {
      Map: new (el: HTMLElement, opts: Record<string, unknown>) => unknown;
      Circle: new (opts: Record<string, unknown>) => unknown;
      Marker: new (opts: Record<string, unknown>) => unknown;
    };
  };
};

function formatRadiusLabel(meters: MapRadiusMeters): string {
  return meters >= 1000 ? `${(meters / 1000).toString().replace(/\.0$/, '')}km` : `${meters}m`;
}

export function MapChapter(props: MapChapterProps) {
  const [liveUniversities, setLiveUniversities] = useState<LiveUniversityV6[]>([]);
  const [liveCampuses, setLiveCampuses] = useState<LiveCampusV6[]>([]);
  const [liveUniId, setLiveUniId] = useState<string>(() => getUniversityId(props.uni));
  const [liveCourses, setLiveCourses] = useState<LiveCourseV6[]>([]);
  const [liveCoursesCount, setLiveCoursesCount] = useState<number>(0);
  const [utokyoCourses, setUtokyoCourses] = useState<LiveCourseV6[]>([]);
  const [utokyoCoursesCount, setUtokyoCoursesCount] = useState<number>(0);
  const [liveDbError, setLiveDbError] = useState<string | null>(null);
  const [liveDbLoading, setLiveDbLoading] = useState<boolean>(false);

  useEffect(() => {
    setLiveUniId(getUniversityId(props.uni));
  }, [props.uni]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let cancelled = false;
    setLiveDbLoading(true);
    const initialUniId = getUniversityId(props.uni);
    void fetchLiveV6DirectoryData('utokyo').then(async (snap) => {
      if (cancelled) return;
      if (snap.error) setLiveDbError(snap.error);
      else setLiveDbError(null);
      setLiveUniversities(snap.universities);
      setLiveCampuses(snap.campuses);
      setUtokyoCourses(snap.courses);
      setUtokyoCoursesCount(snap.coursesCount);

      if (initialUniId === 'utokyo') {
        setLiveCourses(snap.courses);
        setLiveCoursesCount(snap.coursesCount);
      } else {
        const currentRes = await fetchLiveV6CoursesByUniversity(initialUniId);
        if (!cancelled) {
          setLiveCourses(currentRes.courses);
          setLiveCoursesCount(currentRes.count);
        }
      }
      if (!cancelled) setLiveDbLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [props.uni]);

  const handleSelectLiveUni = async (nextUniId: string) => {
    setLiveUniId(nextUniId);
    if (nextUniId === 'utokyo' && utokyoCourses.length > 0) {
      setLiveCourses(utokyoCourses);
      setLiveCoursesCount(utokyoCoursesCount);
      return;
    }
    const res = await fetchLiveV6CoursesByUniversity(nextUniId);
    setLiveCourses(res.courses);
    setLiveCoursesCount(res.count);
    if (res.error) setLiveDbError(res.error);
  };

  const mergedCampusData = useMemo<Record<CampusName, CampusMapData>>(() => {
    const matchingDbCampuses = liveCampuses.filter((c) => c.university_id === liveUniId);
    if (matchingDbCampuses.length === 0) return props.campusData;

    const result: Record<CampusName, CampusMapData> = {};
    matchingDbCampuses.forEach((c) => {
      const existingFallback =
        props.campusData[c.name] ??
        Object.values(props.campusData).find((x) => x.campusCode.toLowerCase() === c.code.toLowerCase());
      const center: [number, number] = [Number(c.center_lat), Number(c.center_lng)];
      const boundary: [number, number][] =
        Array.isArray(c.boundary) && c.boundary.length >= 3
          ? c.boundary
          : [
              [center[0] + 0.0022, center[1] - 0.0028],
              [center[0] + 0.0022, center[1] + 0.0028],
              [center[0] - 0.0022, center[1] + 0.0028],
              [center[0] - 0.0022, center[1] - 0.0028],
            ];
      result[c.name] = {
        campusCode: c.code,
        station: c.station || existingFallback?.station || '最寄り駅',
        roadMain: c.road_main || existingFallback?.roadMain || 'メイン通り',
        roadSub: c.road_sub || existingFallback?.roadSub || '駅前通り',
        riverName: c.river_name || existingFallback?.riverName || 'キャンパス周辺',
        center,
        boundary,
        pins: existingFallback?.pins ?? [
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
        ],
      };
    });
    return result;
  }, [liveCampuses, liveUniId, props.campusData]);

  const campusKeys = Object.keys(mergedCampusData);
  const activeKey = mergedCampusData[props.selectedCampus] ? props.selectedCampus : campusKeys[0] ?? '衣笠';
  const cInfo = mergedCampusData[activeKey];
  const activeLiveUni = liveUniversities.find((u) => u.id === liveUniId) ?? null;

  const [selectedPinId, setSelectedPinId] = useState<string | null>(cInfo?.pins[0]?.id ?? null);
  const [statusCardExpanded, setStatusCardExpanded] = useState(true);
  const [mapEngine, setMapEngine] = useState<'google' | 'osm'>(GOOGLE_MAPS_KEY ? 'google' : 'osm');
  const [geofenceSnap, setGeofenceSnap] = useState<GeofenceWatchSnapshot>({
    insideSpace: true,
    distanceMeters: null,
    nativeBackgroundCapable: false,
    statusText: '公開スペース入域中のみ自動で位置表示',
  });

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const leafletMapRef = useRef<import('leaflet').Map | null>(null);

  const activePin = props.locationSharing
    ? cInfo?.pins.find((p) => p.id === selectedPinId) ?? cInfo?.pins[0] ?? null
    : null;

  const matchedFriendNote = activePin
    ? (props.friendNotes ?? []).find(
        (fn) => fn.threadId === activePin.threadId || fn.name === activePin.name
      ) ?? null
    : null;

  const radiusLabel = formatRadiusLabel(props.radiusMeters);

  // Compute concentric PERFECT CIRCLES: green campus circle + outer perimeter ring max 1km
  const outerCircle = useMemo(
    () => (cInfo ? computeCampusOuterCircle(cInfo.boundary, props.radiusMeters, 72) : null),
    [cInfo, props.radiusMeters]
  );

  useEffect(() => {
    if (!props.locationSharing || !outerCircle) return;
    return startCampusGeofenceWatch({
      enabled: props.locationSharing,
      centerLat: outerCircle.center[0],
      centerLng: outerCircle.center[1],
      totalRadiusMeters: outerCircle.totalRadiusMeters,
      onUpdate: (snap) => setGeofenceSnap(snap),
    });
  }, [props.locationSharing, outerCircle]);

  // Google Maps JS API mode when NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is configured
  useEffect(() => {
    if (!GOOGLE_MAPS_KEY || !cInfo || !outerCircle || !mapContainerRef.current) return;
    let cancelled = false;

    const initGoogle = () => {
      if (cancelled || !mapContainerRef.current) return;
      const g = (window as GoogleMapsWin).google?.maps;
      if (!g) {
        setMapEngine('osm');
        return;
      }
      setMapEngine('google');
      const [lat, lng] = outerCircle.center;
      const map = new g.Map(mapContainerRef.current, {
        center: { lat, lng },
        zoom: props.radiusMeters <= 500 ? 15 : 14,
        disableDefaultUI: true,
        zoomControl: true,
        styles: GOOGLE_MONO_STYLE,
      });

      new g.Circle({
        map,
        center: { lat, lng },
        radius: outerCircle.totalRadiusMeters,
        strokeColor: '#111111',
        strokeOpacity: 0.72,
        strokeWeight: 2,
        fillColor: '#10B981',
        fillOpacity: 0.04,
      });

      new g.Circle({
        map,
        center: { lat, lng },
        radius: outerCircle.campusEdgeRadiusMeters,
        strokeColor: '#16A34A',
        strokeOpacity: 0.92,
        strokeWeight: 2.2,
        fillColor: '#22C55E',
        fillOpacity: 0.22,
      });

      if (props.locationSharing) {
        for (const pin of cInfo.pins) {
          const doodle = DOODLE_LIST[((pin.doodleIdx % 35) + 35) % 35] ?? DOODLE_LIST[0];
          const gMarker = new g.Marker({
            map,
            position: { lat: pin.lat, lng: pin.lng },
            title: pin.name,
            label: {
              text: pin.name,
              color: '#111111',
              fontSize: '10px',
              fontWeight: '700',
            },
            icon: {
              url: `/assets/doodles/doodle_${doodle.no}.png`,
              scaledSize: { width: 32, height: 32 },
            },
          }) as { addListener?: (ev: string, fn: () => void) => void };
          gMarker.addListener?.('click', () => {
            setSelectedPinId(pin.id);
            setStatusCardExpanded(true);
          });
        }
      }
    };

    const gWin = window as GoogleMapsWin;
    if (gWin.google?.maps) {
      initGoogle();
      return () => {
        cancelled = true;
      };
    }

    const existing = document.getElementById('komanavi-gmaps-sdk');
    if (existing) {
      existing.addEventListener('load', initGoogle, { once: true });
      return () => {
        cancelled = true;
      };
    }

    const script = document.createElement('script');
    script.id = 'komanavi-gmaps-sdk';
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_MAPS_KEY)}`;
    script.async = true;
    script.onload = initGoogle;
    script.onerror = () => {
      if (!cancelled) setMapEngine('osm');
    };
    document.head.appendChild(script);

    return () => {
      cancelled = true;
    };
  }, [cInfo, outerCircle, props.locationSharing, activePin?.id, props.radiusMeters]);

  // Interactive OpenStreetMap / Leaflet fallback
  useEffect(() => {
    if (mapEngine !== 'osm' || !cInfo || !outerCircle || !mapContainerRef.current) return;
    let disposed = false;

    const mountLeaflet = async () => {
      const L = (await import('leaflet')).default;
      if (disposed || !mapContainerRef.current) return;

      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
      }

      const map = L.map(mapContainerRef.current, {
        center: outerCircle.center,
        zoom: props.radiusMeters <= 500 ? 15 : 14,
        zoomControl: false,
        attributionControl: true,
      });
      leafletMapRef.current = map;

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap',
        maxZoom: 18,
      }).addTo(map);

      const outerCircleLayer = L.circle(outerCircle.center, {
        radius: outerCircle.totalRadiusMeters,
        color: '#111111',
        weight: 1.8,
        dashArray: '6 5',
        fillColor: '#10B981',
        fillOpacity: 0.04,
      }).addTo(map);

      L.circle(outerCircle.center, {
        radius: outerCircle.campusEdgeRadiusMeters,
        color: '#16A34A',
        weight: 2.4,
        fillColor: '#22C55E',
        fillOpacity: 0.22,
      })
        .bindTooltip(`${props.uni} ${activeKey}キャンパス`, { sticky: true })
        .addTo(map);

      if (props.locationSharing) {
        for (const pin of cInfo.pins) {
          const isSel = pin.id === activePin?.id;
          const doodle = DOODLE_LIST[((pin.doodleIdx % 35) + 35) % 35] ?? DOODLE_LIST[0];
          const icon = L.divIcon({
            className: 'komanavi-zone-marker',
            html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-58%);cursor:pointer;">
              <div style="width:32px;height:32px;border-radius:9999px;background:#ffffff;border:2px solid ${
                isSel ? '#111111' : '#10B981'
              };box-shadow:0 3px 8px rgba(0,0,0,0.22);display:flex;align-items:center;justify-content:center;overflow:hidden;">
                <img src="/assets/doodles/doodle_${doodle.no}.png" alt="${pin.name}" style="width:24px;height:24px;object-fit:contain;" />
              </div>
              <div style="margin-top:3px;padding:1px 7px;border-radius:9999px;background:${
                isSel ? '#111111' : '#ffffff'
              };border:1px solid ${
                isSel ? '#111111' : '#d4d4d8'
              };font-size:10px;font-weight:700;color:${
                isSel ? '#ffffff' : '#111111'
              };white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.12);">${
                pin.name
              }</div>
            </div>`,
            iconSize: [0, 0],
          });

          const marker = L.marker([pin.lat, pin.lng], { icon }).addTo(map);
          marker.on('click', () => {
            setSelectedPinId(pin.id);
            setStatusCardExpanded(true);
          });
        }
      }

      map.fitBounds(outerCircleLayer.getBounds(), { padding: [22, 22] });
      setTimeout(() => map.invalidateSize(), 120);
    };

    void mountLeaflet();

    return () => {
      disposed = true;
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
      }
    };
  }, [mapEngine, cInfo, outerCircle, props.locationSharing, activePin?.id, props.uni, activeKey, props.radiusMeters]);

  return (
    <div className="h-full flex flex-col">
      <header className="sticky top-0 z-20 glass-bar px-4 pt-3 pb-2.5 border-b border-[#E4E4E7] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <h1 className="text-[16px] font-bold tracking-tight text-[#111111]">マップ</h1>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="font-num text-[9.5px] font-semibold px-2 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A]">
            {mapEngine === 'google' ? 'Google Maps' : 'Map · OSM'}
          </span>
          <button
            onClick={props.onToggleLocation}
            className={`px-3 py-1 rounded-full text-[11px] font-semibold border smooth-tap inline-flex items-center gap-1.5 ${
              props.locationSharing
                ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                : 'bg-[#F4F4F5] border-[#E4E4E7] text-[#71717A]'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${props.locationSharing ? 'bg-[#10B981]' : 'bg-[#71717A]'}`} />
            <span>位置共有 {props.locationSharing ? 'ON' : 'OFF'}</span>
          </button>
        </div>
      </header>

      {props.showDelayedTip && props.onDismissTip && (
        <ContextualTipBanner
          doodleIdx={props.doodleIdx ?? 0}
          customPhotoUrl={props.customPhotoUrl ?? null}
          badge="マップ"
          text="緑のキャンパス円と最大1kmの公開スペース設定により、入った瞬間から出るまで自動で位置を表示します。友だちのアイコンをタップすると状態メッセージも確認できます。"
          onDismiss={props.onDismissTip}
        />
      )}

      {/* Campus Switcher + Perimeter Distance Switcher */}
      <div className="px-4 py-2 bg-[#FFFFFF] border-b border-[#E4E4E7] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 bg-[#F4F4F5] p-1 rounded-2xl border border-[#E4E4E7] overflow-x-auto no-scrollbar">
          {campusKeys.map((camp) => (
            <button
              key={camp}
              onClick={() => {
                props.onSelectCampus(camp);
                setSelectedPinId(mergedCampusData[camp]?.pins[0]?.id ?? null);
                setStatusCardExpanded(true);
              }}
              className={`px-2.5 py-1 rounded-xl text-[11px] font-bold smooth-tap shrink-0 ${
                activeKey === camp ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A] hover:text-[#111111]'
              }`}
            >
              {camp}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-0.5 bg-[#F4F4F5] p-1 rounded-2xl border border-[#E4E4E7] shrink-0">
          {([300, 500, 1000] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => props.onChangeRadius(r)}
              className={`px-2 py-0.5 rounded-xl font-num text-[10px] font-bold smooth-tap ${
                props.radiusMeters === r ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A]'
              }`}
            >
              +{formatRadiusLabel(r)}
            </button>
          ))}
        </div>
      </div>

      {isSupabaseConfigured && (
        <div
          data-testid="live-v6-db-bar"
          className="px-4 py-1.5 bg-[#FAFAFA] border-b border-[#E4E4E7] flex items-center justify-between gap-2 text-[10px] shrink-0"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${liveDbError ? 'bg-[#EF4444]' : 'bg-[#10B981]'}`} />
            <span className="font-num font-semibold text-[#111111] truncate">
              {liveDbError
                ? `DBエラー: ${liveDbError}`
                : liveDbLoading
                  ? 'Supabase 読込中...'
                  : `Live DB: ${liveUniversities.length}大学 · ${liveCampuses.length}キャンパス · 講義${
                      liveCoursesCount > 0 ? liveCoursesCount : utokyoCoursesCount
                    }件`}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {liveUniversities.length > 0 && (
              <select
                aria-label="大学DB切替"
                value={liveUniId}
                onChange={(e) => void handleSelectLiveUni(e.target.value)}
                className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-lg px-1.5 py-0.5 text-[10px] font-semibold text-[#111111] max-w-[115px]"
              >
                {liveUniversities.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            )}
            {props.onOpenCourseSearchForUni && (utokyoCourses.length > 0 || liveCourses.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  const targetCourses = liveCourses.length > 0 ? liveCourses : utokyoCourses;
                  const targetUniName =
                    liveCourses.length > 0 ? activeLiveUni?.name ?? props.uni : '東京大学';
                  props.onOpenCourseSearchForUni?.(targetUniName, targetCourses);
                }}
                className="px-2 py-0.5 rounded-lg bg-[#111111] text-[#FFFFFF] text-[9.5px] font-bold smooth-tap"
              >
                {liveCourses.length > 0 ? `${activeLiveUni?.short_name ?? '講義'}(${liveCoursesCount})` : `東大(${utokyoCoursesCount})`}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Interactive Map Canvas */}
      <div
        data-no-chapter-swipe="strict"
        style={{ touchAction: 'none' }}
        className="relative flex-1 min-h-[360px] bg-[#F4F4F5] overflow-hidden"
      >
        <div
          ref={mapContainerRef}
          className="komanavi-leaflet w-full h-full z-0"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(228,228,231,0.5) 1px, transparent 1px), linear-gradient(to bottom, rgba(228,228,231,0.5) 1px, transparent 1px)',
            backgroundSize: '28px 28px',
          }}
        />

        <div className="pointer-events-none absolute top-3 left-3 right-3 z-[400] px-3 py-1.5 rounded-full bg-[#FFFFFF]/92 backdrop-blur-md border border-[#E4E4E7] flex items-center justify-center gap-2 text-[10px] font-medium text-[#111111] shadow-sm">
          <span className="inline-flex items-center gap-1 shrink-0">
            <span className="w-2 h-2 rounded-full bg-[#22C55E]" />
            <span>緑円キャンパス</span>
          </span>
          <span className="text-[#71717A]">·</span>
          <span className="truncate">
            {props.locationSharing ? geofenceSnap.statusText : `外周+${radiusLabel} · 入域〜退出自動公開停止中`}
          </span>
        </div>

        {mapEngine === 'osm' && (
          <div className="absolute top-12 right-3 z-[400] flex flex-col gap-1">
            <button
              type="button"
              onClick={() => leafletMapRef.current?.zoomIn()}
              aria-label="拡大"
              className="w-8 h-8 rounded-xl bg-[#FFFFFF]/95 border border-[#E4E4E7] text-[14px] font-bold text-[#111111] shadow-sm smooth-tap"
            >
              +
            </button>
            <button
              type="button"
              onClick={() => leafletMapRef.current?.zoomOut()}
              aria-label="縮小"
              className="w-8 h-8 rounded-xl bg-[#FFFFFF]/95 border border-[#E4E4E7] text-[14px] font-bold text-[#111111] shadow-sm smooth-tap"
            >
              −
            </button>
          </div>
        )}

        {!props.locationSharing ? (
          <div className="absolute inset-x-6 top-1/2 -translate-y-1/2 z-[400] p-4 rounded-2xl bg-[#FFFFFF]/94 backdrop-blur-md border border-[#E4E4E7] text-center shadow-sm anim-pop">
            <div className="text-[12.5px] font-bold text-[#111111]">位置共有がOFFになっています</div>
            <div className="text-[11px] text-[#71717A] mt-0.5 leading-[1.6]">
              右上の「位置共有」をONにするとキャンパス外周+{radiusLabel}圏内の友だちが表示されます
            </div>
          </div>
        ) : (
          <div className="absolute bottom-3 left-3 right-3 z-[400] space-y-2">
            {cInfo && cInfo.pins.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {cInfo.pins.map((pin) => {
                  const isSel = activePin?.id === pin.id;
                  return (
                    <button
                      key={pin.id}
                      onClick={() => {
                        setSelectedPinId(pin.id);
                        setStatusCardExpanded(true);
                        leafletMapRef.current?.panTo([pin.lat, pin.lng]);
                      }}
                      className={`px-2.5 py-1 rounded-full border text-[10.5px] font-semibold shrink-0 inline-flex items-center gap-1.5 shadow-sm smooth-tap ${
                        isSel
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FFFFFF]/95 border-[#E4E4E7] text-[#111111]'
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
                      <span>{pin.name}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {activePin && (
              <div className="p-3.5 rounded-3xl bg-[#FFFFFF]/95 backdrop-blur-md border border-[#E4E4E7] shadow-[0_10px_28px_-10px_rgba(17,17,17,0.14)] space-y-2.5 anim-pop">
                <div className="flex items-center justify-between gap-2.5">
                  <button
                    type="button"
                    onClick={() => setStatusCardExpanded((v) => !v)}
                    className="flex items-center gap-3 min-w-0 text-left flex-1 smooth-tap"
                  >
                    <UserAvatar doodleIdx={activePin.doodleIdx} sizeClass="w-11 h-11" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13.5px] font-bold text-[#111111] truncate">{activePin.name}</span>
                        <span className="text-[9.5px] font-semibold px-2 py-0.5 rounded-full bg-[#F4F4F5] text-[#111111] shrink-0">
                          現在地ピン
                        </span>
                      </div>
                      <div className="text-[11px] text-[#71717A] truncate mt-0.5">
                        {activePin.sub} · {activeKey}エリア
                      </div>
                    </div>
                  </button>
                  <button
                    onClick={() => props.onSendMessageFromMap(activePin.threadId, activePin.name)}
                    className="px-3.5 py-2 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold shrink-0 smooth-tap"
                  >
                    メッセージ
                  </button>
                </div>

                {statusCardExpanded && (
                  <div className="px-3 py-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2 text-[11.5px] anim-fade">
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[9.5px] font-bold text-[#71717A]">状態メッセージ</div>
                      <div className="font-semibold text-[#111111] leading-[1.5]">
                        {matchedFriendNote ? matchedFriendNote.text : `${activeKey}エリア周辺にいます`}
                      </div>
                    </div>
                    {matchedFriendNote && (
                      <span className="font-num text-[10px] font-semibold text-[#71717A] shrink-0">
                        残{matchedFriendNote.remaining}m
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
