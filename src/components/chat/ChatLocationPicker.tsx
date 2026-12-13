'use client';

import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { CampusMapAdapter, type CampusMapAdapterHandle } from '@/components/map/CampusMapAdapter';
import { searchCampusNearbyPlaces, type CampusPlaceResult } from '@/lib/campusPlaceSearch';

type Point = [number, number];

export function ChatLocationPicker({ center, pin, label, setPin, setLabel, send }: {
  center: Point;
  pin: Point;
  label: string;
  setPin: (pin: Point) => void;
  setLabel: (label: string) => void;
  send: () => void;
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
      if (!rows.length) setHint('場所が見つかりませんでした');
    } catch {
      if (request.current === id) setHint('検索できませんでした。もう一度お試しください');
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
    <section className="kn-location" data-no-sheet-drag data-no-chapter-swipe="strict" data-no-chat-drawer-swipe>
      <form role="search" onSubmit={event => {
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.querySelector('input')?.blur();
        void search();
      }}>
        <input type="search" enterKeyHint="search" aria-label="場所を検索" placeholder="場所・スポットを検索"
          value={query} onChange={event => { clear(); setQuery(event.target.value); }}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.blur();
            void search();
          }} />
        <button disabled={busy || !query.trim()}>{busy ? '検索中' : '検索'}</button>
      </form>
      <div className="relative isolate min-h-0 flex-1 overflow-hidden">
        <CampusMapAdapter ref={map} center={effectiveCenter} totalRadiusMeters={0} campusEdgeRadiusMeters={0}
          radiusMeters={1000} locationSharing={false} pins={[]} activePinId={null} pickerPin={pin}
          freeZoom initialZoom={16} onMapClick={(lat, lng) => pick([lat, lng])} />
        <div className="kn-map-tools">
          <button type="button" aria-label="現在地・元の位置へ戻る" onClick={() => pick(effectiveCenter)}>◎</button>
          <button type="button" aria-label="拡大" onClick={() => map.current?.zoomIn()}>＋</button>
          <button type="button" aria-label="縮小" onClick={() => map.current?.zoomOut()}>−</button>
        </div>
        {(results.length > 0 || hint) && (
          <div className="kn-map-results">
            <button type="button" onClick={clear}>{hint || '検索結果'}　×</button>
            {results.map(row => (
              <button type="button" key={row.id} onClick={() => pick([row.lat, row.lng], row.name)}>
                {row.name}<small>{row.subtitle}</small>
              </button>
            ))}
          </div>
        )}
      </div>
      <footer>
        <input aria-label="場所名" maxLength={40} placeholder="場所名を入力" value={label}
          onChange={event => setLabel(event.target.value)} enterKeyHint="done"
          onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur(); }} />
        <button type="button" data-tutorial-target="tutorial-meetup-send-btn" onClick={send}>この位置を送信</button>
      </footer>
    </section>
  );
}
