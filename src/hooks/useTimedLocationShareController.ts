'use client';

import { useEffect, useRef, useState } from 'react';
import { getUniversityId } from '@/lib/komanaviService';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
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
import { useOverlayLock } from '@/lib/overlayNavigation';
import type { MapRadiusMeters, UniversityName } from '@/types/komanavi';

export function formatLocationRadiusLabel(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toString().replace(/\.0$/, '')}km` : `${meters}m`;
}

export interface UseTimedLocationShareControllerParams {
  uni: UniversityName;
  userId?: string;
  isGuest?: boolean;
  nickname?: string;
  doodleIdx?: number;
  campusName?: string;
  centerLat: number | null;
  centerLng: number | null;
  radiusMeters: MapRadiusMeters;
  locationSharing: boolean;
  sharingDisplay: boolean;
  onToggleLocation: () => void;
  onSetLocationSharing?: (next: boolean) => Promise<boolean> | boolean | void;
  onRequireAuthGate?: (reason: string, title?: string) => void;
  /** Sync campus/radius/nickname/JWT changes into an active native foreground service. */
  syncNativeConfig?: boolean;
}

/**
 * Shared controller for the Prominent Disclosure + timed location sharing workflow
 * across both MapChapter and MyPageOverlay.
 */
export function useTimedLocationShareController(params: UseTimedLocationShareControllerParams) {
  const ownUniId = getUniversityId(params.uni);
  const [timedStatus, setTimedStatus] = useState<TimedLocationShareStatus | null>(null);
  const [timedPickerOpen, setTimedPickerOpen] = useState(false);
  const [selectedDuration, setSelectedDuration] = useState<TimedLocationDurationMinutes>(60);
  const [timedControlOpen, setTimedControlOpen] = useState(false);
  const [timedStarting, setTimedStarting] = useState(false);
  const [timedTickNow, setTimedTickNow] = useState<number>(() => Date.now());
  const timedShareActive = isTimedLocationActive(timedStatus, timedTickNow);

  useOverlayLock(timedPickerOpen, () => setTimedPickerOpen(false));
  useOverlayLock(timedControlOpen, () => setTimedControlOpen(false));

  const timedShareActiveRef = useRef(timedShareActive);
  timedShareActiveRef.current = timedShareActive;
  const setLocationSharingRef = useRef(params.onSetLocationSharing);
  setLocationSharingRef.current = params.onSetLocationSharing;
  const locationSharingRef = useRef(params.locationSharing);
  locationSharingRef.current = params.locationSharing;

  // Hydrate timed sharing status & listen for notification Stop / expiry
  useEffect(() => {
    if (params.isGuest || !params.userId) {
      setTimedStatus(null);
      return;
    }
    let cancelled = false;
    const syncStatus = async () => {
      const next = await getTimedLocationShareStatus(params.userId);
      if (cancelled) return;
      setTimedTickNow(Date.now());
      setTimedStatus(next.active ? next : null);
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
  }, [params.isGuest, params.userId]);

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

  // Stop timed foreground service immediately if locationSharing is turned OFF externally
  useEffect(() => {
    if (!params.locationSharing && timedStatus?.active) {
      setTimedStatus(null);
      void stopTimedLocationShare('user_stopped');
    }
  }, [params.locationSharing, timedStatus?.active]);

  // Sync campus/radius/nickname and refreshed JWT into running Android foreground service
  useEffect(() => {
    if (!params.syncNativeConfig || !timedShareActive || params.centerLat === null || params.centerLng === null || !params.campusName) {
      return;
    }
    void updateTimedLocationShareConfig({
      campusName: params.campusName,
      centerLat: params.centerLat,
      centerLng: params.centerLng,
      radiusMeters: params.radiusMeters,
      nickname: params.nickname || '学生',
      doodleIdx: params.doodleIdx ?? 0,
    });
  }, [
    params.syncNativeConfig,
    timedShareActive,
    params.campusName,
    params.centerLat,
    params.centerLng,
    params.radiusMeters,
    params.nickname,
    params.doodleIdx,
  ]);

  useEffect(() => {
    if (!params.syncNativeConfig || !timedShareActive || !isSupabaseConfigured || !supabase) return;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.access_token) {
        void updateTimedLocationShareConfig({ accessToken: session.access_token });
      }
    });
    return () => {
      data.subscription.unsubscribe();
    };
  }, [params.syncNativeConfig, timedShareActive]);

  const campusName = params.campusName ?? '';
  const handleConfirmTimedShareStart = async (durationMinutes: TimedLocationDurationMinutes) => {
    if (timedStarting || params.isGuest) return;
    setTimedStarting(true);
    try {
      markTimedLocationDisclosureAccepted(params.userId);
      const allowed = params.onSetLocationSharing
        ? await params.onSetLocationSharing(true)
        : (params.onToggleLocation(), true);
      if (allowed === false) {
        return;
      }
      if (params.userId && campusName && params.centerLat !== null && params.centerLng !== null) {
        const started = await startTimedLocationShare({
          userId: params.userId,
          universityId: ownUniId,
          campusName,
          nickname: params.nickname || '学生',
          doodleIdx: params.doodleIdx ?? 0,
          centerLat: params.centerLat,
          centerLng: params.centerLng,
          radiusMeters: params.radiusMeters,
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
    if (!params.userId || !params.campusName || params.centerLat === null || params.centerLng === null) return;
    if (timedShareActive) {
      const updated = await updateTimedLocationShareConfig({
        campusName: params.campusName,
        centerLat: params.centerLat,
        centerLng: params.centerLng,
        radiusMeters: params.radiusMeters,
        nickname: params.nickname || '学生',
        doodleIdx: params.doodleIdx ?? 0,
        durationMinutes,
      });
      if (updated) {
        setTimedTickNow(Date.now());
        setTimedStatus(updated);
        return;
      }
    }
    const started = await startTimedLocationShare({
      userId: params.userId,
      universityId: ownUniId,
      campusName: params.campusName,
      nickname: params.nickname || '学生',
      doodleIdx: params.doodleIdx ?? 0,
      centerLat: params.centerLat,
      centerLng: params.centerLng,
      radiusMeters: params.radiusMeters,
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
    if (params.onSetLocationSharing) {
      await params.onSetLocationSharing(false);
    } else if (params.locationSharing) {
      params.onToggleLocation();
    }
  };

  const handleLocationSwitchPress = () => {
    if (params.isGuest) {
      params.onRequireAuthGate?.(
        '近くの友だち表示と時間指定の位置共有には、在学生認証（.ac.jp）が必要です。',
        '近くの友だち表示は在学生限定です'
      );
      return;
    }
    if (params.sharingDisplay) {
      void handleStopTimedShare();
      return;
    }
    setTimedPickerOpen(true);
  };

  return {
    timedStatus,
    timedTickNow,
    timedShareActive,
    timedShareActiveRef,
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
  };
}
