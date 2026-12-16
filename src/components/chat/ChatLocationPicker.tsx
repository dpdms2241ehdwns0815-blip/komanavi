'use client';

import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { CampusMapAdapter, type CampusMapAdapterHandle } from '@/components/map/CampusMapAdapter';
import { AppIcon } from '@/components/AppIcon';
import {
  normalizeGooglePoiName,
  searchCampusNearbyPlaces,
  type CampusPlaceResult,
} from '@/lib/campusPlaceSearch';

type Point = [number, number];

export function ChatLocationPicker({ center, pin, label, setPin, setLabel, send, isFullscreen = false }: {
  center: Point;
  pin: Point;
  label: string;
  setPin: (pin: Point) => void;
  setLabel: (label: string) => void;
  send: () => void;
  isFullscreen?: boolean;
}) {
  const map = useRef<CampusMapAdapterHandle>(null);
  const request = useRef(0);
  const userMovedPinRef = useRef(false);
  const setPinRef = useRef(setPin);
  setPinRef.current = setPin;
  const [gpsCenter, setGpsCenter] = useState<Point | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CampusPlaceResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState('');
  const effectiveCenter = gpsCenter ?? center;

  useEffect(() => {
    let cancelled = false;
    const applyGps = (lat: number, lng: number) => {
      if (cancelled || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
      const point: Point = [lat, lng];
      setGpsCenter(point);
      if (!userMovedPinRef.current) {
        setPinRef.current(point);
        if (map.current?.setView) map.current.setView(lat, lng, 16);
        else map.current?.panTo(lat, lng);
      }
    };

    const locate = async () => {
      try {
        if (Capacitor.isNativePlatform()) {
          const perm = await Geolocation.checkPermissions().catch(() => null);
          if (perm && (perm.location === 'granted' || perm.coarseLocation === 'granted')) {
            const pos = await Geolocation.getCurrentPosition({
              enableHighAccuracy: true,
              timeout: 7000,
              maximumAge: 60_000,
            });
            applyGps(pos.coords.latitude, pos.coords.longitude);
            return;
          }
        }
      } catch {
        // Fallback to standard browser geolocation below
      }
      if (typeof navigator === 'undefined' || !navigator.geolocation) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => applyGps(pos.coords.latitude, pos.coords.longitude),
        () => { /* Keep default center when GPS is unavailable */ },
        { enableHighAccuracy: true, timeout: 7000, maximumAge: 60_000 }
      );
    };

    void locate();
    return () => {
      cancelled = true;
    };
  }, []);

  const clear = () => {
    ++request.current;
    setResults([]);
    setHint('');
    setBusy(false);
  };
  const search = async () => {
    if (busy || !query.trim()) return;
    clear();
    const id = request.current;
    setBusy(true);
    try {
      const rows = await searchCampusNearbyPlaces(query.trim(), pin);
      if (request.current !== id) return;
      setResults(rows);
      if (!rows.length) setHint('一致する場所がありません');
    } catch {
      if (request.current === id) setHint('検索できませんでした。もう一度試してください');
    } finally {
      if (request.current === id) setBusy(false);
    }
  };
  const pick = (point: Point, name = '') => {
    userMovedPinRef.current = true;
    clear();
    setPin(point);
    setLabel(name.slice(0, 40));
    if (name) setQuery(name);
    map.current?.panTo(...point);
  };
  return (
    <section
      data-native-map-modal="true"
      className="kn-location relative"
      data-no-sheet-drag
      data-no-chapter-swipe="strict"
      data-no-chat-drawer-swipe
    >
      <div className="relative isolate min-h-0 flex-1 overflow-hidden">
        <CampusMapAdapter
          ref={map}
          center={effectiveCenter}
          totalRadiusMeters={0}
          campusEdgeRadiusMeters={0}
          radiusMeters={1000}
          locationSharing={false}
          pins={[]}
          activePinId={null}
          pickerPin={pin}
          freeZoom
          initialZoom={16}
          transparencyMode="modal"
          touchDisabled={results.length > 0 || Boolean(hint)}
          onPoiClick={(poi) => pick([poi.lat, poi.lng], normalizeGooglePoiName(poi.name) || poi.name)}
          onMapClick={(lat, lng) => pick([lat, lng])}
        />

        <form
          role="search"
          onSubmit={event => {
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.querySelector('input')?.blur();
            void search();
          }}
          className={`!absolute left-3 right-3 z-[410] !p-0 transition-[top] duration-150 ${
            isFullscreen ? 'top-3.5' : 'top-3'
          }`}
        >
          <div className="w-full h-10 rounded-2xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] shadow-[0_2px_10px_rgba(25,31,40,0.08)] px-3 flex items-center gap-2">
            <AppIcon name="searchOutline" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
            <input
              type="search"
              enterKeyHint="search"
              aria-label="場所を検索"
              placeholder="場所・スポットを検索"
              value={query}
              onChange={event => { clear(); setQuery(event.target.value); }}
              onKeyDown={event => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.stopPropagation();
                event.currentTarget.blur();
                void search();
              }}
              className="!p-0 !bg-transparent !rounded-none flex-1 min-w-0 text-[13px] outline-none"
            />
            <button
              type="submit"
              disabled={busy || !query.trim()}
              className="!min-h-0 px-2 py-1 text-[12px] font-bold text-[#3182F6] disabled:opacity-40 shrink-0"
            >
              {busy ? '検索中' : '検索'}
            </button>
          </div>
        </form>

        <div className="kn-map-tools !top-16">
          <button type="button" aria-label="現在地・元の位置へ戻る" onClick={() => pick(effectiveCenter)}>◎</button>
          <button type="button" aria-label="拡大" onClick={() => map.current?.zoomIn()}>＋</button>
          <button type="button" aria-label="縮小" onClick={() => map.current?.zoomOut()}>−</button>
        </div>

        {(results.length > 0 || hint) && (
          <div className="kn-map-results !top-16">
            <button type="button" onClick={clear}>{hint || '検索結果'}　×</button>
            {results.map(row => (
              <button type="button" key={row.id} onClick={() => pick([row.lat, row.lng], row.name)}>
                {row.name}<small>{row.subtitle}</small>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="absolute left-3 right-3 bottom-[calc(70px+var(--sab))] z-[420] rounded-2xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] shadow-[0_4px_16px_rgba(25,31,40,0.12)] px-3 py-2.5 flex items-center gap-2.5 max-w-[420px] mx-auto">
        <span className="w-9 h-9 rounded-xl bg-[#E8F3FF] text-[#3182F6] flex items-center justify-center shrink-0">
          <AppIcon name="pin" className="w-4 h-4" />
        </span>
        <div className="flex-1 min-w-0">
          <div className="text-[13px] font-bold text-[var(--kn-text-primary)] leading-tight">
            選択した位置を送信
          </div>
          <input
            aria-label="場所名"
            maxLength={40}
            placeholder="場所名を入力"
            value={label}
            onChange={event => setLabel(event.target.value)}
            enterKeyHint="done"
            onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur(); }}
            className="w-full bg-transparent text-[12px] text-[var(--kn-text-secondary)] placeholder:text-[var(--kn-text-muted)] outline-none truncate mt-0.5"
          />
        </div>
        <button
          type="button"
          data-tutorial-target="tutorial-meetup-send-btn"
          onClick={send}
          className="px-3.5 h-8 rounded-xl bg-[#3182F6] text-white text-[12px] font-bold shrink-0 smooth-tap"
        >
          送信
        </button>
      </div>
    </section>
  );
}
