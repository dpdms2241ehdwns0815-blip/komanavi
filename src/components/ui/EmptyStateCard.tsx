'use client';

import React from 'react';
import { AppIcon, type AppIconName } from '@/components/AppIcon';

interface EmptyStateCardProps {
  icon?: AppIconName;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

/** Consistent empty-state presentation without harsh placeholder boxes. */
export function EmptyStateCard({
  icon,
  title,
  description,
  action,
  className = '',
}: EmptyStateCardProps) {
  return (
    <div
      className={`py-10 px-4 text-center rounded-2xl bg-surface-card border border-line-subtle space-y-2 ${className}`}
    >
      {icon && (
        <div className="w-9 h-9 rounded-full bg-surface-subtle text-ink-secondary mx-auto flex items-center justify-center">
          <AppIcon name={icon} className="w-4 h-4" />
        </div>
      )}
      <div className="text-sm font-semibold text-ink-primary">{title}</div>
      {description && <p className="text-xs text-ink-secondary leading-relaxed">{description}</p>}
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}
