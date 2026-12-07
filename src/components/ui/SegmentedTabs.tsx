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
      className={`grid gap-1 p-1 rounded-2xl bg-surface-subtle border border-line-subtle ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        const activeCls =
          variant === 'brand'
            ? 'bg-brand text-white shadow-sm'
            : 'bg-surface-card text-ink-primary shadow-sm';
        return (
          <button
            key={opt.value}
            type="button"
            data-tutorial-target={opt.tutorialTarget}
            onClick={() => onChange(opt.value)}
            className={`py-1.5 px-2.5 rounded-xl text-xs font-semibold whitespace-nowrap text-center transition-colors smooth-tap ${
              active ? activeCls : 'text-ink-secondary hover:text-ink-primary'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
