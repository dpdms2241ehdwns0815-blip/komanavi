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
      data-app-header
      className={`sticky top-0 z-20 box-border w-full min-w-0 max-w-full h-[52px] px-4 py-2.5 flex items-center justify-between gap-2 shrink-0 ${surfaceClass} ${className}`}
    >
      <div className="flex flex-1 items-center gap-2 min-w-0">
        {left}
        {title && (
          <h1 className="kn-chapter-title whitespace-nowrap truncate">
            {title}
          </h1>
        )}
      </div>
      {right && <div className="flex items-center gap-1.5 shrink-0">{right}</div>}
    </header>
  );
}

/** A 35px visible pill with a transparent 44px vertical touch target. */
export function HeaderPill({ className = '', ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={`relative h-[35px] min-h-0 max-w-full shrink-0 px-2.5 py-0 rounded-full inline-flex items-center justify-center gap-1 whitespace-nowrap text-[11px] font-bold leading-none bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] hover:bg-[var(--kn-brand-hover)] before:absolute before:inset-x-0 before:top-1/2 before:h-11 before:-translate-y-1/2 smooth-tap ${className}`}
    />
  );
}
