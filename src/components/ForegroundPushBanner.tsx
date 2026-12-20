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
    return {
      icon: 'heart',
      bg: 'bg-[var(--kn-badge-pink-bg)]',
      fg: 'text-[var(--kn-badge-pink-ink)]',
    };
  }
  if (type === 'transit_notice') {
    return {
      icon: 'alert',
      bg: 'bg-[var(--kn-badge-pink-bg)]',
      fg: 'text-[var(--kn-badge-pink-ink)]',
    };
  }
  if (type === 'dm' || type === 'koma_dm') {
    return {
      icon: 'plane',
      bg: 'bg-[var(--kn-badge-blue-bg)]',
      fg: 'text-[var(--kn-badge-blue-ink)]',
    };
  }
  if (
    type === 'group_chat' ||
    type === 'koma_match' ||
    type === 'talk_request'
  ) {
    return {
      icon: 'message',
      bg: 'bg-[var(--kn-badge-blue-bg)]',
      fg: 'text-[var(--kn-badge-blue-ink)]',
    };
  }
  if (type === 'shuttle_notice') {
    return {
      icon: 'clock',
      bg: 'bg-[var(--kn-badge-blue-bg)]',
      fg: 'text-[var(--kn-badge-blue-ink)]',
    };
  }
  if (type === 'academic_notice' || type === 'campus_life_notice') {
    return {
      icon: 'school',
      bg: 'bg-[var(--kn-badge-blue-bg)]',
      fg: 'text-[var(--kn-badge-blue-ink)]',
    };
  }
  if (
    type === 'cancel_notice' ||
    type === 'first_period' ||
    type === 'attendance_warning' ||
    type === 'task_reminder' ||
    type === 'calendar_notice'
  ) {
    return {
      icon: 'calendar',
      bg: 'bg-[var(--kn-badge-amber-bg)]',
      fg: 'text-[var(--kn-badge-amber-ink)]',
    };
  }
  if (type === 'cafeteria_notice') {
    return {
      icon: 'utensils',
      bg: 'bg-[var(--kn-badge-amber-bg)]',
      fg: 'text-[var(--kn-badge-amber-ink)]',
    };
  }
  if (type === 'post_comment' || type === 'feed_comment') {
    return {
      icon: 'users',
      bg: 'bg-[var(--kn-surface-subtle)]',
      fg: 'text-[var(--kn-text-primary)]',
    };
  }
  return {
    icon: 'bell',
    bg: 'bg-[var(--kn-surface-subtle)]',
    fg: 'text-[var(--kn-text-primary)]',
  };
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
      className="fixed inset-x-0 top-[calc(var(--sat)+8px)] z-[85] px-4 pointer-events-none flex justify-center"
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
        className="pointer-events-auto w-full max-w-[410px] rounded-[var(--kn-radius-card)] bg-[var(--kn-surface)] shadow-[var(--kn-shadow-sm)] px-4 py-2.5 flex items-center gap-3 cursor-pointer kn-press anim-slide"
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
          className="w-9 h-9 -mr-1.5 flex items-center justify-center shrink-0 kn-press group"
        >
          <span className="w-8 h-8 rounded-full text-[var(--kn-text-muted)] group-hover:bg-[var(--kn-surface-subtle)] group-hover:text-[var(--kn-text-primary)] flex items-center justify-center transition-colors">
            <AppIcon name="close" className="w-4 h-4" />
          </span>
        </button>
      </div>
    </div>
  );
}
