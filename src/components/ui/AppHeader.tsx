'use client';

import React from 'react';

interface AppHeaderProps {
  title?: string;
  left?: React.ReactNode;
  right?: React.ReactNode;
  variant?: 'default' | 'canvas';
  className?: string;
}

/** Shared sticky chapter header with unified spacing, typography, and --kn-* surface tokens. */
export function AppHeader({ title, left, right, variant = 'default', className = '' }: AppHeaderProps) {
  const surfaceClass =
    variant === 'canvas'
      ? 'bg-[var(--kn-bg)] border-b-0'
      : 'glass-bar border-b border-[var(--kn-border-subtle)]';
  return (
    <header
      className={`sticky top-0 z-20 min-h-[52px] px-4 py-2.5 flex items-center justify-between gap-2 shrink-0 ${surfaceClass} ${className}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {left}
        {title && (
          <h1 className="kn-h2 whitespace-nowrap truncate">
            {title}
          </h1>
        )}
      </div>
      {right && <div className="flex items-center gap-1.5 shrink-0">{right}</div>}
    </header>
  );
}
