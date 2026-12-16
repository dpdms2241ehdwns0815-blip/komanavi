'use client';

import React from 'react';

export interface SegmentedTabOption<T extends string> {
  value: T;
  label: string;
  tutorialTarget?: string;
}

interface SegmentedTabsProps<T extends string> {
  options: readonly SegmentedTabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  variant?: 'card' | 'brand';
  className?: string;
}

/** Unified segmented control with calm elevated or brand-tinted active state. */
export function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  variant = 'card',
  className = '',
}: SegmentedTabsProps<T>) {
  return (
    <div
      className={`grid gap-1 p-1 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        const activeCls =
          variant === 'brand'
            ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)] shadow-[var(--kn-shadow-xs)]'
            : 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]';
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            data-tutorial-target={opt.tutorialTarget || undefined}
            onClick={() => onChange(opt.value)}
            className={`min-h-[44px] py-1.5 px-2.5 rounded-[var(--kn-radius-sm)] text-[12px] leading-[1.35] font-bold min-w-0 truncate whitespace-nowrap text-center transition-colors smooth-tap ${
              active ? activeCls : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
