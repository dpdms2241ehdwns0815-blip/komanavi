'use client';

import { AppIcon } from '@/components/AppIcon';
import { SettingsToggleSwitch } from '@/components/mypage/MyPageSettingsOverlay';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { formatTimedLocationRemaining } from '@/lib/timedLocationShare';
import type { useTimedLocationShareController } from '@/hooks/useTimedLocationShareController';

interface MyPageSettingsSectionProps {
  settings: {
    isGuest?: boolean;
    sharingPending?: boolean;
    permPush: boolean;
    permStorage?: boolean;
    permCamera?: boolean;
    permMicrophone?: boolean;
    permCalendar?: boolean;
    onToggleStorage?: () => void;
    onToggleCamera?: () => void;
    onToggleMicrophone?: () => void;
    onToggleCalendar?: () => void;
  };
  effectiveSharingDisplay: boolean;
  campusName: string;
  timed: Pick<ReturnType<typeof useTimedLocationShareController>,
    'timedShareActive' | 'timedStatus' | 'timedTickNow' | 'timedStarting' |
    'setTimedControlOpen'>;
  onLocationSwitchPress: ReturnType<typeof useTimedLocationShareController>['handleLocationSwitchPress'];
  cacheClearedNotice: boolean;
  onClearCache: () => void;
  onOpenPushSettings: () => void;
}

export function MyPageSettingsSection({
  settings,
  effectiveSharingDisplay,
  campusName,
  timed,
  onLocationSwitchPress,
  cacheClearedNotice,
  onClearCache,
  onOpenPushSettings,
}: MyPageSettingsSectionProps) {
  return (
    <div className="space-y-2">
      <div className="px-1 text-[12px] font-bold tracking-wide text-[var(--kn-text-secondary)]">設定</div>
      <div className="kn-section-card w-full min-w-0 max-w-full box-border divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
        {FIRST_RELEASE_FEATURE_FLAGS.enableRealtimeLocation && <div className="px-4 py-3.5 flex items-center justify-between gap-3 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--kn-text-primary)] min-w-0">
              <span className="truncate">近くの友だちへの位置共有</span>
              {!settings.isGuest && effectiveSharingDisplay && <span className="w-1.5 h-1.5 rounded-full bg-[#03B26C] shrink-0" />}
              {!settings.isGuest && effectiveSharingDisplay && timed.timedShareActive && timed.timedStatus && (
                <button
                  type="button"
                  onClick={() => timed.setTimedControlOpen(true)}
                  className="min-h-[44px] min-w-[44px] px-2 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-primary)] inline-flex items-center gap-1 shrink-0 smooth-tap"
                >
                  <span className="font-num">
                    {formatTimedLocationRemaining(timed.timedStatus.expiresAtMs, timed.timedTickNow)}
                  </span>
                </button>
              )}
            </div>
            {!settings.isGuest && effectiveSharingDisplay && timed.timedShareActive && timed.timedStatus && (
              <div className="text-[11px] text-[var(--kn-text-secondary)] leading-snug break-words">
                {campusName}周辺 · {formatTimedLocationRemaining(timed.timedStatus.expiresAtMs, timed.timedTickNow)}
              </div>
            )}
          </div>
          <SettingsToggleSwitch
            checked={settings.isGuest ? false : effectiveSharingDisplay}
            disabled={Boolean(settings.sharingPending) || timed.timedStarting}
            label="近くの友だちへの位置共有"
            onToggle={onLocationSwitchPress}
          />
        </div>}
        <div className="px-4 py-3.5 flex items-center justify-between gap-3">
          <div>
            <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">画像キャッシュ</div>
          </div>
          <button
            type="button"
            onClick={onClearCache}
            className="min-h-[44px] min-w-[44px] px-3 py-1.5 rounded-xl bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] shrink-0 smooth-tap"
          >
            {cacheClearedNotice ? '削除済' : '削除'}
          </button>
        </div>
        <button
          type="button"
          onClick={onOpenPushSettings}
          className="min-h-[44px] w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--kn-surface-subtle)] active:bg-[var(--kn-surface-subtle)] transition-colors"
        >
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">プッシュ通知</div>
            <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
              学事・学食・バス・図書館・1限リマインド
            </div>
          </div>
          <span className="flex items-center gap-1.5 shrink-0">
            <span
              className={`text-[12px] font-semibold ${
                settings.permPush ? 'text-[var(--kn-status-success)]' : 'text-[var(--kn-text-secondary)]'
              }`}
            >
              {settings.permPush ? 'ON' : 'OFF'}
            </span>
            <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
          </span>
        </button>
        {settings.onToggleStorage && (
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">写真・ファイルアクセス</div>
            <SettingsToggleSwitch
              checked={Boolean(settings.permStorage)}
              label="写真・ファイルアクセス"
              onToggle={settings.onToggleStorage}
            />
          </div>
        )}
        {settings.onToggleCamera && (
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">カメラアクセス</div>
            <SettingsToggleSwitch
              checked={Boolean(settings.permCamera)}
              label="カメラアクセス"
              onToggle={settings.onToggleCamera}
            />
          </div>
        )}
        {FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures && settings.onToggleMicrophone && (
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">マイクアクセス</div>
            <SettingsToggleSwitch
              checked={Boolean(settings.permMicrophone)}
              label="マイクアクセス"
              onToggle={settings.onToggleMicrophone}
            />
          </div>
        )}
        {settings.onToggleCalendar && (
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="text-[13px] font-semibold text-[var(--kn-text-primary)]">OSカレンダー連携</div>
            <SettingsToggleSwitch
              checked={Boolean(settings.permCalendar)}
              label="OSカレンダー連携"
              onToggle={settings.onToggleCalendar}
            />
          </div>
        )}
      </div>
    </div>
  );
}
