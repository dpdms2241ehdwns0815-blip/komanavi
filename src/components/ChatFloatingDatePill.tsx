'use client';

import React from 'react';

interface ChatFloatingDatePillProps {
  label: string;
  visible: boolean;
}

/**
 * LINE-style top-center floating date pill rendered over the message viewport on scroll.
 * Uses GPU-composited `translate3d` and `opacity` with `pointer-events-none`.
 */
export function ChatFloatingDatePill({ label, visible }: ChatFloatingDatePillProps) {
  if (!label) return null;
  return (
    <div
      aria-hidden={!visible}
      style={{
        transform: visible ? 'translate3d(-50%, 0px, 0)' : 'translate3d(-50%, -6px, 0)',
        opacity: visible ? 1 : 0,
        willChange: 'transform, opacity',
        backgroundColor: 'rgba(25, 31, 40, 0.88)',
      }}
      className="pointer-events-none select-none absolute top-2.5 left-1/2 z-20 px-3 py-1 kn-control text-[#FFFFFF] text-[11px] font-semibold tracking-tight shadow-[0_4px_14px_rgba(25,31,40,0.16)] transition-[opacity,transform] duration-150 ease-out"
    >
      {label}
    </div>
  );
}

interface ChatInlineDateDividerProps {
  label: string;
}

/** Centered inline pill divider displayed before the first message of a calendar day. */
export function ChatInlineDateDivider({ label }: ChatInlineDateDividerProps) {
  return (
    <div className="w-full self-stretch flex justify-center my-2 select-none" data-chat-date-divider="true">
      <span
        style={{ backgroundColor: 'rgba(25, 31, 40, 0.56)' }}
        className="px-3 py-0.5 kn-tag text-[#FFFFFF] tracking-tight shadow-[0_1px_2px_rgba(25,31,40,0.06)]"
      >
        {label}
      </span>
    </div>
  );
}
