'use client';

import React from 'react';

interface AppHeaderProps {
  title?: string;
  left?: React.ReactNode;
  right?: React.ReactNode;
  className?: string;
}

/** Shared sticky chapter header with unified spacing, typography, and surface tokens. */
export function AppHeader({ title, left, right, className = '' }: AppHeaderProps) {
  return (
    <header
      className={`sticky top-0 z-20 glass-bar px-4 pt-3 pb-2.5 border-b border-line-subtle flex items-center justify-between gap-2 shrink-0 ${className}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {left}
        {title && (
          <h1 className="text-base font-bold tracking-tight text-ink-primary whitespace-nowrap truncate">
            {title}
          </h1>
        )}
      </div>
      {right && <div className="flex items-center gap-1.5 shrink-0">{right}</div>}
    </header>
  );
}
