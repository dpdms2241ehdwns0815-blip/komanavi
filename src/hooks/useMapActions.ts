'use client';

import type React from 'react';
import { useCallback, useRef, useState } from 'react';
import type { MapRadiusMeters } from '@/components/MapChapter';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import { getSupportedUniversity } from '@/data/universities';
import { mapLiveCoursesToCatalogItems, updateRemoteUserSettings, type LiveCourseV6 } from '@/lib/komanaviService';
import { clearCampusLocationPing } from '@/lib/liveLocationAndPush';
import { requestRealOsPermission } from '@/lib/native';
import { isNativeTimedLocationSupported, stopTimedLocationShare } from '@/lib/timedLocationShare';

type StateSetter<T> = (value: T | ((prev: T) => T)) => void;

export interface UseMapActionsParams {
  isGuest: boolean;
  sessionUserId: string | null;
  permLocation: boolean;
  sessionUserIdRef: React.MutableRefObject<string | null>;
  locationBusy: React.MutableRefObject<boolean>;
  tutorialLiveRef: React.MutableRefObject<boolean>;
  setPermLocation: StateSetter<boolean>;
  setSharingAccount: React.Dispatch<React.SetStateAction<string | null>>;
  setMapRadiusMeters: StateSetter<MapRadiusMeters>;
  setCourseCatalog: StateSetter<CourseCatalogItem[]>;
  setCourseSearchQuery: StateSetter<string>;
  setCourseSearchTargetCode: StateSetter<string | null>;
  setCourseSearchOpen: StateSetter<boolean>;
  showToast: (msg: string) => void;
}

export function useMapActions(params: UseMapActionsParams) {
  const { sessionUserId, permLocation } = params;

  const latestRef = useRef(params);
  latestRef.current = params;

  const [sharingIntent, setSharingIntent] = useState<{ uid: string; enabled: boolean } | null>(null);
  const sharingPending = !!sharingIntent && sharingIntent.uid === sessionUserId;
  const sharingDisplay = sharingPending ? sharingIntent.enabled : permLocation;

  const changeSharing = useCallback(async (next: boolean): Promise<boolean> => {
    const p = latestRef.current;
    const uid = p.sessionUserId;
    if (!uid || p.isGuest) {
      p.showToast('位置共有の利用にはログインが必要です');
      return false;
    }
    if (p.locationBusy.current || p.tutorialLiveRef.current || !FIRST_RELEASE_FEATURE_FLAGS.enableRealtimeLocation) {
      return false;
    }
    const prevLocation = p.permLocation;
    if (!next) {
      p.setPermLocation(false);
      p.setSharingAccount(null);
      setSharingIntent(null);
      void stopTimedLocationShare('user_stopped');
      void clearCampusLocationPing(uid);
      localStorage.removeItem('kn.location.optIn.' + uid);
      void updateRemoteUserSettings(uid, { location_sharing_enabled: false }).then((result) => {
        if (latestRef.current.sessionUserIdRef.current !== uid || result.ok) return;
        latestRef.current.setPermLocation(prevLocation);
        if (prevLocation) latestRef.current.setSharingAccount(uid);
        latestRef.current.showToast(result.error || '共有設定を保存できませんでした');
      }).catch(() => {
        if (latestRef.current.sessionUserIdRef.current !== uid) return;
        latestRef.current.setPermLocation(prevLocation);
        if (prevLocation) latestRef.current.setSharingAccount(uid);
        latestRef.current.showToast('共有設定を保存できませんでした');
      });
      return true;
    }

    p.locationBusy.current = true;
    setSharingIntent({ uid, enabled: true });
    try {
      const permission = await requestRealOsPermission('location');
      if (latestRef.current.sessionUserIdRef.current !== uid) return false;
      if (!permission.granted) {
        latestRef.current.showToast(permission.message || '設定から位置情報を許可してください');
        return false;
      }
      if (isNativeTimedLocationSupported()) {
        // Best-effort notification permission so Android 13+ displays the ongoing FGS stop control
        await requestRealOsPermission('push').catch(() => undefined);
      }
      localStorage.setItem('kn.location.optIn.' + uid, '1');
      latestRef.current.setSharingAccount(uid);
      latestRef.current.setPermLocation(true);
      setSharingIntent(null);
      latestRef.current.locationBusy.current = false;
      void updateRemoteUserSettings(uid, { location_sharing_enabled: true }).then((result) => {
        if (latestRef.current.sessionUserIdRef.current !== uid || result.ok) return;
        localStorage.removeItem('kn.location.optIn.' + uid);
        latestRef.current.setSharingAccount(null);
        latestRef.current.setPermLocation(false);
        void stopTimedLocationShare('settings_save_failed');
        latestRef.current.showToast(result.error || '共有設定を保存できませんでした');
      }).catch(() => {
        if (latestRef.current.sessionUserIdRef.current !== uid) return;
        localStorage.removeItem('kn.location.optIn.' + uid);
        latestRef.current.setSharingAccount(null);
        latestRef.current.setPermLocation(false);
        void stopTimedLocationShare('settings_save_failed');
        latestRef.current.showToast('共有設定を保存できませんでした');
      });
      return true;
    } finally {
      latestRef.current.locationBusy.current = false;
      setSharingIntent(null);
    }
  }, []);

  const handleChangeMapRadius = useCallback((r: MapRadiusMeters) => {
    latestRef.current.setMapRadiusMeters(r);
  }, []);

  const handleToggleLocationSharing = useCallback(() => {
    void changeSharing(!latestRef.current.permLocation);
  }, [changeSharing]);

  const handleOpenCourseSearchForUni = useCallback((uniName: string, liveCourses: LiveCourseV6[]) => {
    const p = latestRef.current;
    if (!getSupportedUniversity(uniName)) return;
    const mapped = mapLiveCoursesToCatalogItems(liveCourses, uniName);
    if (mapped.length > 0) {
      p.setCourseCatalog((prev) => {
        const byCode = new Map<string, CourseCatalogItem>();
        for (const item of prev) byCode.set(item.courseCode, item);
        for (const item of mapped) byCode.set(item.courseCode, item);
        return Array.from(byCode.values());
      });
    }
    p.setCourseSearchQuery(uniName);
    p.setCourseSearchTargetCode(null);
    p.setCourseSearchOpen(true);
  }, []);

  return {
    sharingPending,
    sharingDisplay,
    changeSharing,
    handleChangeMapRadius,
    handleToggleLocationSharing,
    handleOpenCourseSearchForUni,
  };
}
