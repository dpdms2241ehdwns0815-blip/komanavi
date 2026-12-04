'use client';

import React from 'react';

interface SkeletonLoaderProps {
  variant: 'timetable' | 'board' | 'search' | 'komatomo';
}

export function SkeletonLoader({ variant }: SkeletonLoaderProps) {
  if (variant === 'timetable') {
    return (
      <div className="space-y-2 animate-pulse" aria-label="時間割を読み込み中">
        <div className="grid grid-cols-6 gap-1.5">
          {Array.from({ length: 30 }).map((_, idx) => (
            <div key={idx} className="h-[58px] rounded-xl bg-[#F4F4F5] border border-[#E4E4E7]" />
          ))}
        </div>
      </div>
    );
  }

  if (variant === 'board') {
    return (
      <div className="space-y-2.5 animate-pulse" aria-label="掲示板を読み込み中">
        {[1, 2, 3].map((k) => (
          <div key={k} className="rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] p-4 space-y-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-[#E4E4E7]" />
              <div className="h-3 w-28 rounded bg-[#E4E4E7]" />
            </div>
            <div className="h-4 w-3/4 rounded bg-[#E4E4E7]" />
            <div className="h-3 w-full rounded bg-[#F4F4F5]" />
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'komatomo') {
    return (
      <div className="rounded-3xl bg-[#FFFFFF] border border-[#E4E4E7] overflow-hidden animate-pulse" aria-label="プロフィールを読み込み中">
        <div className="h-[340px] bg-[#F4F4F5]" />
        <div className="p-4 space-y-2">
          <div className="h-5 w-44 rounded bg-[#E4E4E7]" />
          <div className="h-3.5 w-60 rounded bg-[#F4F4F5]" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2 animate-pulse" aria-label="シラバスを検索中">
      {[1, 2, 3, 4].map((k) => (
        <div key={k} className="rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <div className="h-3 w-20 rounded bg-[#E4E4E7]" />
            <div className="h-3 w-12 rounded bg-[#E4E4E7]" />
          </div>
          <div className="h-4 w-2/3 rounded bg-[#E4E4E7]" />
        </div>
      ))}
    </div>
  );
}
