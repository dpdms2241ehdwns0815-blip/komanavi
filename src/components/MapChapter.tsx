'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { computeCampusOuterCircle } from '@/lib/geo';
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
import { isDemoMapPinId, shouldUseDemoSeeds } from '@/data/seed';
import { UserAvatar } from '@/components/UserAvatar';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import {
  CampusMapAdapter,
  resolveConfiguredMapProvider,
  type CampusMapAdapterHandle,
  type MapProvider,
} from '@/components/map/CampusMapAdapter';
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
  nickname?: string;
  myStatusText?: string;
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
  onSendMessageFromMap: (threadId: string, friendName: string, areaLabel?: string) => void;
  onOpenCourseSearchForUni?: (uniName: string, liveCourses: LiveCourseV6[]) => void;
}

function formatRadiusLabel(meters: MapRadiusMeters): string {
  return meters >= 1000 ? `${(meters / 1000).toString().replace(/\.0$/, '')}km` : `${meters}m`;
}

export function MapChapter(props: MapChapterProps) {
  const [liveCampuses, setLiveCampuses] = useState<LiveCampusV6[]>([]);
  const [livePings, setLivePings] = useState<LiveLocationPingRow[]>([]);
  const campusChipDrag = useHorizontalDragScroll();
  const ownUniId = getUniversityId(props.uni);

  useEffect(() => {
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

  const allowDemoPins = !props.isAuthenticatedUser && shouldUseDemoSeeds();

  const mergedCampusData = useMemo<Record<CampusName, CampusMapData>>(() => {
    const matchingDbCampuses = liveCampuses.filter((c) => c.university_id === ownUniId);
    if (matchingDbCampuses.length === 0) {
      if (allowDemoPins) return props.campusData;
      const sanitized: Record<CampusName, CampusMapData> = {};
      for (const [k, v] of Object.entries(props.campusData)) {
        sanitized[k] = { ...v, pins: (v.pins ?? []).filter((p) => !isDemoMapPinId(p.id)) };
      }
      return sanitized;
    }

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
      const fallbackPins = existingFallback?.pins ?? [];
      result[c.name] = {
        campusCode: c.code,
        station: c.station || existingFallback?.station || '最寄り駅',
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
  }, [liveCampuses, ownUniId, props.campusData, allowDemoPins]);

  const campusKeys = Object.keys(mergedCampusData);
  const activeKey = mergedCampusData[props.selectedCampus] ? props.selectedCampus : campusKeys[0] ?? 'メイン';
  const baseCampusInfo = mergedCampusData[activeKey];
  const cInfo = useMemo(() => {
    if (!baseCampusInfo) return baseCampusInfo;
    const livePins = livePings
      .filter((p) => p.user_id !== props.userId)
      .map((p) => ({
        id: `live_${p.user_id}`,
        threadId: p.user_id,
        name: p.nickname || '学生',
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
  const [locationNoticeDismissed, setLocationNoticeDismissed] = useState(false);
  useEffect(() => {
    if (props.locationSharing) setLocationNoticeDismissed(false);
    else setSelectedPinId(null);
  }, [props.locationSharing]);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [friendSearch, setFriendSearch] = useState('');
  const [mapEngine, setMapEngine] = useState<MapProvider>(configuredProvider);
  const [, setGeofenceSnap] = useState<GeofenceWatchSnapshot>({
    insideSpace: true,
    distanceMeters: null,
    nativeBackgroundCapable: false,
    statusText: '公開範囲内のみ自動で位置表示',
  });

  const mapAdapterRef = useRef<CampusMapAdapterHandle | null>(null);

  const visiblePins = useMemo(() => {
    const list = cInfo?.pins ?? [];
    const q = friendSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((p) => `${p.name} ${p.sub}`.toLowerCase().includes(q));
  }, [cInfo?.pins, friendSearch]);

  const activePin =
    props.locationSharing && selectedPinId
      ? (cInfo?.pins ?? []).find((p) => p.id === selectedPinId) ?? null
      : null;

  const findFriendMemoText = (threadId: string, name: string, fallbackSub: string) => {
    const fn = (props.friendNotes ?? []).find((x) => x.threadId === threadId || x.name === name);
    if (fn?.text) return { text: fn.text, remaining: fn.remaining };
    return { text: fallbackSub || `${activeKey}周辺にいます`, remaining: null };
  };

  const radiusLabel = formatRadiusLabel(props.radiusMeters);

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
    if (!isSupabaseConfigured || !props.locationSharing || !activeKey) return;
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
  }, [ownUniId, activeKey, props.locationSharing]);

  const lastGeofenceSnapRef = useRef<{ inside: boolean; dist: number | null }>({ inside: true, dist: null });
  const lastRemotePingAtRef = useRef<number>(0);
  const sentClearPingRef = useRef<boolean>(false);

  const watchCenterLat = outerCircle?.center[0] ?? null;
  const watchCenterLng = outerCircle?.center[1] ?? null;

  useEffect(() => {
    if (!props.locationSharing || watchCenterLat === null || watchCenterLng === null) return;
    const activeUid = props.userId || '';
    return startCampusGeofenceWatch({
      enabled: props.locationSharing,
      centerLat: watchCenterLat,
      centerLng: watchCenterLng,
      totalRadiusMeters: props.radiusMeters,
      onUpdate: (snap) => {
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
          if (now - lastRemotePingAtRef.current >= 20_000) {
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
              statusText: props.myStatusText,
            });
          }
        } else if (!snap.insideSpace && !sentClearPingRef.current) {
          sentClearPingRef.current = true;
          void clearCampusLocationPing(activeUid);
        }
      },
    });
  }, [
    props.locationSharing,
    watchCenterLat,
    watchCenterLng,
    props.radiusMeters,
    props.userId,
    props.nickname,
    props.doodleIdx,
    props.myStatusText,
    ownUniId,
    activeKey,
  ]);

  return (
    <div className="h-full flex flex-col">
      <header className="sticky top-0 z-20 glass-bar px-4 pt-3 pb-2.5 border-b border-[#E4E4E7] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <h1 className="text-[16px] font-bold tracking-tight text-[#111111]">マップ</h1>
        </div>
        <div className="flex items-center gap-1.5">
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

      {/* Campus Switcher + Perimeter Distance Switcher (500m / 1km / 1.5km) */}
      <div className="px-4 py-2 bg-[#FFFFFF] border-b border-[#E4E4E7] flex items-center justify-between gap-2 shrink-0">
        <div
          {...campusChipDrag.handlers}
          className="flex items-center gap-1 bg-[#F4F4F5] p-1 rounded-full border border-[#E4E4E7] overflow-x-auto no-scrollbar cursor-grab active:cursor-grabbing select-none"
        >
          {campusKeys.map((camp) => (
            <button
              key={camp}
              onClick={() => {
                props.onSelectCampus(camp);
                setSelectedPinId(null);
              }}
              className={`px-3 py-1 rounded-full text-[11px] font-bold smooth-tap shrink-0 ${
                activeKey === camp ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A] hover:text-[#111111]'
              }`}
            >
              {camp}
            </button>
          ))}
        </div>

        <div
          data-tutorial-target="tutorial-map-radius"
          className="flex items-center gap-0.5 bg-[#F4F4F5] p-1 rounded-full border border-[#E4E4E7] shrink-0"
        >
          {([500, 1000, 1500] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => props.onChangeRadius(r)}
              className={`px-2.5 py-1 rounded-full font-num text-[10.5px] font-bold smooth-tap ${
                props.radiusMeters === r ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A] hover:text-[#111111]'
              }`}
            >
              {formatRadiusLabel(r)}
            </button>
          ))}
        </div>
      </div>

      {/* Friend Search Bar */}
      <div className="px-4 py-2 bg-[#FFFFFF] border-b border-[#E4E4E7] flex items-center gap-1.5 shrink-0">
        <input
          type="text"
          value={friendSearch}
          onChange={(e) => setFriendSearch(e.target.value)}
          placeholder="友だち名で検索"
          className="flex-1 min-w-0 bg-[#F4F4F5] border border-[#E4E4E7] rounded-xl px-3 py-1.5 text-[11.5px] text-[#111111] placeholder:text-[#71717A] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111]"
        />
        {friendSearch.trim() && (
          <button
            type="button"
            onClick={() => setFriendSearch('')}
            className="px-2.5 py-1.5 rounded-xl bg-[#F4F4F5] text-[#52525B] text-[11px] font-bold shrink-0"
          >
            クリア
          </button>
        )}
      </div>

      {/* Interactive Map Canvas */}
      <div
        data-no-chapter-swipe="strict"
        style={{ touchAction: 'none' }}
        className="relative flex-1 min-h-[360px] bg-[#F4F4F5] overflow-hidden"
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
            pickerPin={null}
            onSelectPin={(pinId) => {
              setSelectedPinId(pinId);
              const found = cInfo.pins.find((p) => p.id === pinId);
              if (found) {
                mapAdapterRef.current?.panTo(found.lat, found.lng);
              }
            }}
            onEngineChange={setMapEngine}
          />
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

        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-[400] px-3.5 py-1.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] inline-flex items-center justify-center gap-1.5 text-[10.5px] font-semibold text-[#111111] shadow-sm whitespace-nowrap">
          <span className="w-2 h-2 rounded-full bg-[#10B981] shrink-0" />
          <span>
            {activeKey} · 半径{radiusLabel}
          </span>
        </div>

        {mapEngine === 'osm' && (
          <div className="absolute top-12 right-3 z-[400] flex flex-col gap-1">
            <button
              type="button"
              onClick={() => mapAdapterRef.current?.zoomIn()}
              aria-label="拡大"
              className="w-8 h-8 rounded-xl bg-[#FFFFFF]/95 border border-[#E4E4E7] text-[14px] font-bold text-[#111111] shadow-sm smooth-tap"
            >
              +
            </button>
            <button
              type="button"
              onClick={() => mapAdapterRef.current?.zoomOut()}
              aria-label="縮小"
              className="w-8 h-8 rounded-xl bg-[#FFFFFF]/95 border border-[#E4E4E7] text-[14px] font-bold text-[#111111] shadow-sm smooth-tap"
            >
              −
            </button>
          </div>
        )}

        {!props.locationSharing && !locationNoticeDismissed ? (
          <div className="absolute inset-x-6 top-1/2 -translate-y-1/2 z-[420] p-4 pr-12 rounded-2xl bg-white border border-[#E4E4E7] text-center shadow-sm anim-pop">
            <button type="button" aria-label="閉じる" onClick={() => setLocationNoticeDismissed(true)}
              className="absolute right-1 top-1 grid size-10 place-items-center rounded-full text-[#52525B]">
              ✕
            </button>
            <div className="text-[12.5px] font-bold text-[#111111]">位置共有がOFFになっています</div>
            <div className="text-[11px] text-[#71717A] mt-0.5 leading-[1.6]">
              位置共有をONにするとキャンパス中心から半径{radiusLabel}圏内の友だちが表示されます
            </div>
          </div>
        ) : activePin ? (
          <div className="absolute bottom-3 left-3 right-3 z-[420]">
            {(() => {
              const memoInfo = findFriendMemoText(activePin.threadId, activePin.name, activePin.sub);
              return (
                <div
                  data-allow-chapter-swipe="true"
                  style={{ touchAction: 'pan-y' }}
                  className="relative p-3 rounded-2xl bg-white border border-[#E4E4E7] shadow-[0_10px_24px_-10px_rgba(17,17,17,0.16)] space-y-2 anim-pop"
                >
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={() => setSelectedPinId(null)}
                    className="absolute top-1 right-1 w-10 h-10 rounded-full bg-[#F4F4F5] hover:bg-[#E4E4E7] text-[#52525B] text-[11px] font-bold flex items-center justify-center smooth-tap"
                  >
                    ✕
                  </button>

                  <div className="flex items-center justify-between gap-2 pr-10">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <UserAvatar doodleIdx={activePin.doodleIdx} sizeClass="w-9 h-9" />
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-bold text-[#111111] truncate">{activePin.name}</div>
                        <div className="text-[10px] text-[#71717A] truncate">
                          {activePin.sub} · {activeKey}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => props.onSendMessageFromMap(activePin.threadId, activePin.name)}
                      className="px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold shrink-0 smooth-tap"
                    >
                      メッセージを送る
                    </button>
                  </div>

                  <div className="px-2.5 py-1.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2 text-[11px]">
                    <div className="min-w-0 flex items-center gap-1.5">
                      <span className="text-[9.5px] font-bold text-[#71717A] shrink-0">メモ</span>
                      <span className="font-semibold text-[#111111] truncate">
                        {memoInfo.text}
                      </span>
                    </div>
                    {memoInfo.remaining !== null && (
                      <span className="font-num text-[9.5px] font-semibold text-[#71717A] shrink-0">
                        残{memoInfo.remaining}m
                      </span>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        ) : visiblePins.length === 0 ? (
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-[410] flex justify-center">
            <div className="px-4 py-2.5 rounded-2xl bg-[#FFFFFF]/95 border border-[#E4E4E7] shadow-sm text-center">
              <div className="text-[11.5px] font-bold text-[#111111]">
                {friendSearch.trim()
                  ? `「${friendSearch.trim()}」に一致する学友は見つかりませんでした`
                  : `${activeKey}（半径${radiusLabel}）で共有中の学友はまだいません`}
              </div>
              <div className="text-[10px] text-[#71717A] mt-0.5">
                同じ大学の友だちが位置共有をONにするとここに表示されます
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
