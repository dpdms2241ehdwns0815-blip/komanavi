'use client';

import React, { useEffect, useRef } from 'react';
import { AppIcon } from '@/components/AppIcon';
import type { PushNavigatePayload } from '@/lib/pushNavigation';

interface ForegroundPushBannerProps {
  banner: PushNavigatePayload | null;
  onPress: (payload: PushNavigatePayload) => void;
  onDismiss: () => void;
}

function getPushBannerIcon(type: string): {
  icon: React.ComponentProps<typeof AppIcon>['name'];
  bg: string;
  fg: string;
} {
  if (type === 'post_like') {
    return { icon: 'heart', bg: 'bg-[#FFEEEE]', fg: 'text-[#D22030]' };
  }
  if (
    type === 'dm' ||
    type === 'koma_dm'
  ) {
    return { icon: 'plane', bg: 'bg-[#191F28]', fg: 'text-[#FFFFFF]' };
  }
  if (
    type === 'group_chat' ||
    type === 'koma_match' ||
    type === 'talk_request'
  ) {
    return { icon: 'message', bg: 'bg-[#191F28]', fg: 'text-[#FFFFFF]' };
  }
  if (type === 'post_comment' || type === 'feed_comment') {
    return { icon: 'users', bg: 'bg-surface-subtle', fg: 'text-ink-primary' };
  }
  if (
    type === 'cancel_notice' ||
    type === 'first_period' ||
    type === 'attendance_warning' ||
    type === 'task_reminder' ||
    type === 'calendar_notice'
  ) {
    return { icon: 'calendar', bg: 'bg-[#FFF9E7]', fg: 'text-[#E45600]' };
  }
  if (type === 'cafeteria_notice') {
    return { icon: 'utensils', bg: 'bg-[#FFF7ED]', fg: 'text-[#EA580C]' };
  }
  if (type === 'shuttle_notice') {
    return { icon: 'clock', bg: 'bg-[#EFF6FF]', fg: 'text-[#2563EB]' };
  }
  if (type === 'transit_notice') {
    return { icon: 'alert', bg: 'bg-[#FEF2F2]', fg: 'text-[#DC2626]' };
  }
  if (type === 'academic_notice' || type === 'campus_life_notice') {
    return { icon: 'school', bg: 'bg-[#EFF6FF]', fg: 'text-[#1D4ED8]' };
  }
  return { icon: 'bell', bg: 'bg-surface-subtle', fg: 'text-ink-primary' };
}

export function ForegroundPushBanner({
  banner,
  onPress,
  onDismiss,
}: ForegroundPushBannerProps) {
  const dragStartYRef = useRef<number | null>(null);

  useEffect(() => {
    if (!banner) return;
    const timer = window.setTimeout(onDismiss, 4500);
    return () => window.clearTimeout(timer);
  }, [banner, onDismiss]);

  if (!banner) return null;
  const badge = getPushBannerIcon(banner.type || banner.kind);

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 top-[calc(var(--sat)+8px)] z-[85] px-3 pointer-events-none flex justify-center"
    >
      <div
        onPointerDown={(e) => {
          dragStartYRef.current = e.clientY;
        }}
        onPointerUp={(e) => {
          const startY = dragStartYRef.current;
          dragStartYRef.current = null;
          if (startY !== null && startY - e.clientY > 18) {
            onDismiss();
          }
        }}
        onClick={() => onPress(banner)}
        className="pointer-events-auto w-full max-w-[410px] rounded-2xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] shadow-[var(--kn-shadow-sm)] px-3.5 py-2.5 flex items-center gap-3 cursor-pointer active:scale-[0.985] transition-transform duration-150 anim-slide"
      >
        <div
          className={`w-9 h-9 rounded-full ${badge.bg} ${badge.fg} flex items-center justify-center shrink-0`}
        >
          <AppIcon name={badge.icon} className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[13px] font-bold text-[var(--kn-text-primary)] truncate">
            {banner.title || 'コマナビ'}
          </div>
          {banner.body && (
            <div className="text-[12px] text-[var(--kn-text-secondary)] truncate mt-0.5">
              {banner.body}
            </div>
          )}
        </div>
        <button
          type="button"
          aria-label="通知を閉じる"
          onClick={(e) => {
            e.stopPropagation();
            onDismiss();
          }}
          className="w-7 h-7 rounded-full text-[var(--kn-text-muted)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center shrink-0"
        >
          <AppIcon name="close" className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
