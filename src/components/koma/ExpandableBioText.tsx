'use client';

import React, { useState } from 'react';

interface ExpandableBioTextProps {
  text: string;
  maxChars?: number;
  className?: string;
}

export function ExpandableBioText({
  text,
  maxChars = 150,
  className = 'text-[11.5px] text-[#27272A] leading-relaxed whitespace-pre-wrap',
}: ExpandableBioTextProps) {
  const [expanded, setExpanded] = useState(false);
  const clean = (text ?? '').trim();
  if (!clean) return null;
  const needsTruncate = clean.length > maxChars;
  const displayed = expanded || !needsTruncate ? clean : `${clean.slice(0, maxChars)}…`;

  return (
    <div className="space-y-1">
      <p className={className}>{displayed}</p>
      {needsTruncate && (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="text-[10.5px] font-bold text-[#111111] hover:underline inline-flex items-center gap-0.5"
        >
          <span>{expanded ? '閉じる ∧' : '続きを読む ∨'}</span>
        </button>
      )}
    </div>
  );
}
