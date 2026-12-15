'use client';

import React from 'react';
import { AppIcon, type AppIconName } from '@/components/AppIcon';

interface EmptyStateCardProps {
  icon?: AppIconName;
  emoji?: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
  borderless?: boolean;
  className?: string;
}

/** Consistent empty-state presentation without harsh placeholder boxes. */
export function EmptyStateCard({
  icon,
  emoji,
  title,
  description,
  action,
  borderless = false,
  className = '',
}: EmptyStateCardProps) {
  return (
    <div
      className={`py-10 px-4 text-center rounded-[var(--kn-radius-card)] bg-[var(--kn-surface)] ${
        borderless ? '' : 'border border-[var(--kn-border-subtle)]'
      } space-y-2 ${className}`}
    >
      {emoji ? (
        <div className="w-12 h-12 rounded-full bg-[var(--kn-surface-subtle)] mx-auto flex items-center justify-center">
          <span aria-hidden="true" className="native-emoji text-[22px] leading-none">
            {emoji}
          </span>
        </div>
      ) : icon ? (
        <div className="w-10 h-10 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] mx-auto flex items-center justify-center">
          <AppIcon name={icon} className="w-5 h-5" />
        </div>
      ) : null}
      <div className="text-[14px] font-semibold text-[var(--kn-text-primary)]">{title}</div>
      {description && <p className="text-[12px] text-[var(--kn-text-secondary)] leading-[1.55]">{description}</p>}
      {action && <div className="pt-1.5">{action}</div>}
    </div>
  );
}
