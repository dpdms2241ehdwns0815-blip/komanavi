'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DOODLE_LIST, FLEA_MEETUP_SPOTS } from '@/data/constants';
import { computeCampusOuterCircle } from '@/lib/geo';
import { startCampusGeofenceWatch, type GeofenceWatchSnapshot } from '@/lib/native';
import { ContextualTipBanner } from '@/components/ContextualTipBanner';
import { ModalPortal } from '@/components/ModalPortal';
import { UserAvatar } from '@/components/UserAvatar';
import type {
  CampusCrowdSpot,
  CampusMapData,
  CampusName,
  MapRadiusMeters,
  MiniGatherCard,
  UniversityName,
} from '@/types/komanavi';

export type { MapRadiusMeters };

interface MapChapterProps {
  uni: UniversityName;
  locationSharing: boolean;
  selectedCampus: CampusName;
  campusData: Record<CampusName, CampusMapData>;
  radiusMeters: MapRadiusMeters;
  crowdSpots: CampusCrowdSpot[];
  miniGathers: MiniGatherCard[];
  doodleIdx?: number;
  customPhotoUrl?: string | null;
  showDelayedTip?: boolean;
  onDismissTip?: () => void;
  onChangeRadius: (r: MapRadiusMeters) => void;
  onToggleLocation: () => void;
  onSelectCampus: (c: CampusName) => void;
  onVoteCrowdSpot: (spotId: string) => void;
  onJoinMiniGather: (gatherId: string) => void;
  onCreateMiniGather: (spot: string, title: string) => void;
  onSendMessageFromMap: (threadId: string, friendName: string) => void;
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
  const campusKeys = Object.keys(props.campusData);
  const activeKey = props.campusData[props.selectedCampus] ? props.selectedCampus : campusKeys[0] ?? '衣笠';
  const cInfo = props.campusData[activeKey];

  const [selectedPinId, setSelectedPinId] = useState<string | null>(cInfo?.pins[0]?.id ?? null);
  const [mapEngine, setMapEngine] = useState<'google' | 'osm'>(GOOGLE_MAPS_KEY ? 'google' : 'osm');
  const [gatherModalOpen, setGatherModalOpen] = useState(false);
  const [gatherSpotDraft, setGatherSpotDraft] = useState<string>(FLEA_MEETUP_SPOTS[2]);
  const [gatherTitleDraft, setGatherTitleDraft] = useState('');
  const [navConfirmTarget, setNavConfirmTarget] = useState<{ label: string; lat: number; lng: number } | null>(null);
  const [geofenceSnap, setGeofenceSnap] = useState<GeofenceWatchSnapshot>({
    insideSpace: true,
    distanceMeters: null,
    nativeBackgroundCapable: false,
    statusText: 'アプリ閉鎖中も公開スペース入域〜退出まで自動表示ON',
  });

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const leafletMapRef = useRef<import('leaflet').Map | null>(null);

  const activePin = props.locationSharing
    ? cInfo?.pins.find((p) => p.id === selectedPinId) ?? cInfo?.pins[0] ?? null
    : null;

  const radiusLabel = formatRadiusLabel(props.radiusMeters);

  // Compute concentric PERFECT CIRCLES: approximate green campus circle + outer perimeter ring (max 1km)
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

  const activeGathers = useMemo(
    () => props.miniGathers.filter((g) => g.campus === activeKey || !campusKeys.includes(g.campus)),
    [props.miniGathers, activeKey, campusKeys]
  );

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

      // Outer Perfect Circle boundary (+500m / +1km / +1.5km from campus edge)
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

      // Approximate Campus Core Rendered Strictly as a GREEN PERFECT CIRCLE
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
          gMarker.addListener?.('click', () => setSelectedPinId(pin.id));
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

      // Outer Perfect Geodesic Circle enclosing campus edge + bufferMeters
      const outerCircleLayer = L.circle(outerCircle.center, {
        radius: outerCircle.totalRadiusMeters,
        color: '#111111',
        weight: 1.8,
        dashArray: '6 5',
        fillColor: '#10B981',
        fillOpacity: 0.04,
      }).addTo(map);

      // Inner Green Perfect Circle approximating the campus boundary
      L.circle(outerCircle.center, {
        radius: outerCircle.campusEdgeRadiusMeters,
        color: '#16A34A',
        weight: 2.4,
        fillColor: '#22C55E',
        fillOpacity: 0.22,
      })
        .bindTooltip(`${props.uni} ${activeKey}キャンパス (緑円領域)`, { sticky: true })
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
                <img src="/assets/doodles/doodle_${doodle.no}.png" alt="${pin.name}" class="komanavi-cutout-white-dark" style="width:24px;height:24px;object-fit:contain;" />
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
          marker.on('click', () => setSelectedPinId(pin.id));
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
          text="緑のキャンパス円＋最大1km公開スペースへ入ると自動でピン表示、出ると自動非表示。気になる友だちのカードから行き先案内も可能です。"
          onDismiss={props.onDismissTip}
        />
      )}

      {/* Campus Switcher + Perimeter Distance Switcher (300m / 500m / 1km max) */}
      <div className="px-4 py-2 bg-[#FFFFFF] border-b border-[#E4E4E7] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 bg-[#F4F4F5] p-1 rounded-2xl border border-[#E4E4E7] overflow-x-auto no-scrollbar">
          {campusKeys.map((camp) => (
            <button
              key={camp}
              onClick={() => {
                props.onSelectCampus(camp);
                setSelectedPinId(props.campusData[camp]?.pins[0]?.id ?? null);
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

      {/* Campus Facility Real-Time Crowd Poll + Mini Gather Launch */}
      <div
        data-no-chapter-swipe
        className="px-4 py-1.5 bg-[#FAFAFA] border-b border-[#E4E4E7] flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0"
      >
        <span className="text-[9.5px] font-bold text-[#71717A] shrink-0">学内混雑:</span>
        {props.crowdSpots.map((sp) => (
          <button
            key={sp.id}
            type="button"
            onClick={() => props.onVoteCrowdSpot(sp.id)}
            title="タップで混雑状況を報告・更新"
            className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-semibold inline-flex items-center gap-1 shrink-0 hover:border-[#111111] smooth-tap"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                sp.level === '余裕'
                  ? 'bg-[#10B981]'
                  : sp.level === '普通'
                    ? 'bg-[#F59E0B]'
                    : 'bg-[#EF4444]'
              }`}
            />
            <span className="text-[#111111]">{sp.name}</span>
            <span className="font-num text-[9.5px] text-[#71717A]">{sp.level}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => setGatherModalOpen(true)}
          className="ml-auto px-2.5 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold shrink-0 smooth-tap"
        >
          + 即席募集
        </button>
      </div>

      {/* Interactive Map Canvas */}
      <div
        data-no-chapter-swipe="strict"
        style={{ touchAction: 'none' }}
        className="relative flex-1 min-h-[340px] bg-[#F4F4F5] overflow-hidden"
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
            <span>キャンパス(緑円)</span>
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
            <div className="text-[11px] text-[#71717A] mt-0.5">
              右上の「位置共有」をONにするとキャンパス外周+{radiusLabel}圏内の友だちが表示されます
            </div>
          </div>
        ) : (
          <div className="absolute bottom-3 left-3 right-3 z-[400] space-y-2">
            {/* Ephemeral 45-min Mini Gathering Banner */}
            {activeGathers[0] && (
              <div className="px-3 py-2 rounded-2xl bg-[#FFFFFF]/95 backdrop-blur-md border border-[#E4E4E7] shadow-sm flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <UserAvatar doodleIdx={activeGathers[0].doodleIdx} sizeClass="w-7 h-7" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 text-[10px] font-bold text-[#111111]">
                      <span className="px-1.5 py-0.2 rounded bg-[#10B981]/15 text-[#065F46]">即席</span>
                      <span className="truncate">{activeGathers[0].spot} · 残{activeGathers[0].remainingMin}分</span>
                    </div>
                    <div className="text-[11px] text-[#71717A] truncate">{activeGathers[0].title}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => props.onJoinMiniGather(activeGathers[0].id)}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0 smooth-tap ${
                    activeGathers[0].joined
                      ? 'bg-[#10B981] text-[#FFFFFF]'
                      : 'bg-[#111111] text-[#FFFFFF]'
                  }`}
                >
                  {activeGathers[0].joined ? '参加中 ✓' : `行く (残${activeGathers[0].spotsLeft})`}
                </button>
              </div>
            )}

            {cInfo && cInfo.pins.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {cInfo.pins.map((pin) => {
                  const isSel = activePin?.id === pin.id;
                  return (
                    <button
                      key={pin.id}
                      onClick={() => {
                        setSelectedPinId(pin.id);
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
              <div className="p-3.5 rounded-3xl bg-[#FFFFFF]/95 backdrop-blur-md border border-[#E4E4E7] shadow-[0_10px_28px_-10px_rgba(17,17,17,0.12)] flex items-center justify-between gap-2.5 anim-pop">
                <div className="flex items-center gap-3 min-w-0">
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
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setNavConfirmTarget({
                        label: `${activePin.name}の合流エリア (${activeKey})`,
                        lat: activePin.lat,
                        lng: activePin.lng,
                      })
                    }
                    className="px-3 py-2 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] text-[11px] font-bold shrink-0 smooth-tap"
                  >
                    行く
                  </button>
                  <button
                    onClick={() => props.onSendMessageFromMap(activePin.threadId, activePin.name)}
                    className="px-3.5 py-2 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold shrink-0 smooth-tap"
                  >
                    メッセージ
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Confirm Before Opening External Route Navigation */}
      {navConfirmTarget && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-center justify-center p-5">
            <div onClick={() => setNavConfirmTarget(null)} className="absolute inset-0 bg-[#111111]/40 backdrop-blur-[2px] anim-fade" />
            <div className="relative w-full max-w-[350px] bg-[#FFFFFF] rounded-3xl border border-[#E4E4E7] p-5 shadow-xl anim-pop space-y-3 text-center">
              <h3 className="text-[15.5px] font-bold text-[#111111] leading-snug">目的地へ向かいますか？</h3>
              <p className="text-[12px] text-[#71717A] whitespace-pre-line leading-[1.7] tracking-[0.015em]">
                {`「${navConfirmTarget.label}」までの\n経路案内（Google マップ）を開きます。\nよろしいですか？`}
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setNavConfirmTarget(null)}
                  className="py-2.5 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[12px] font-semibold text-[#71717A] smooth-tap"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const url = `https://www.google.com/maps/dir/?api=1&destination=${navConfirmTarget.lat},${navConfirmTarget.lng}`;
                    window.open(url, '_blank', 'noopener,noreferrer');
                    setNavConfirmTarget(null);
                  }}
                  className="py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12px] font-bold smooth-tap"
                >
                  マップを開く
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Create Ephemeral 45m Mini Gathering Modal */}
      {gatherModalOpen && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
            <div onClick={() => setGatherModalOpen(false)} className="absolute inset-0 bg-[#111111]/25 backdrop-blur-[1px] anim-fade" />
            <div className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 anim-up space-y-3">
              <div className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto" />
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-[15px] font-bold text-[#111111]">空きコマ即席ミニ募集 (45分で自動消滅)</h3>
                  <p className="text-[10.5px] text-[#71717A]">ご縁やごはん・勉強仲間をマップ上でライトに募集</p>
                </div>
                <button
                  type="button"
                  onClick={() => setGatherModalOpen(false)}
                  className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]"
                >
                  ✕
                </button>
              </div>
              <select
                value={gatherSpotDraft}
                onChange={(e) => setGatherSpotDraft(e.target.value)}
                className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2 text-[12px] font-semibold"
              >
                {FLEA_MEETUP_SPOTS.map((s) => (
                  <option key={s} value={s}>
                    合流スポット: {s}
                  </option>
                ))}
              </select>
              <input
                type="text"
                maxLength={40}
                value={gatherTitleDraft}
                onChange={(e) => setGatherTitleDraft(e.target.value)}
                placeholder="例: 3限空きコマ、生協カフェで作業しよ〜 (1〜2名)"
                className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2.5 text-[12.5px] font-semibold focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111]"
              />
              <button
                type="button"
                onClick={() => {
                  const t = gatherTitleDraft.trim() || 'いま空きコマ！軽くコーヒー飲みながら雑談しませんか';
                  props.onCreateMiniGather(gatherSpotDraft, t);
                  setGatherTitleDraft('');
                  setGatherModalOpen(false);
                }}
                className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold smooth-tap"
              >
                45分限定で募集を出す
              </button>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
