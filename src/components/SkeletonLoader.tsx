'use client';

import React from 'react';

export type SkeletonVariant =
  | 'appBoot'
  | 'timetable'
  | 'board'
  | 'noticeDetail'
  | 'search'
  | 'messages'
  | 'messagesRows'
  | 'map'
  | 'komatomo'
  | 'groups'
  | 'feed'
  | 'examTips'
  | 'reviewsSummary';

interface SkeletonLoaderProps {
  variant: SkeletonVariant;
}

function SkBar({ className }: { className: string }) {
  return <div aria-hidden="true" className={`kn-skeleton-block ${className}`} />;
}

export function SkeletonLoader({ variant }: SkeletonLoaderProps) {
  if (variant === 'appBoot') {
    return (
      <div className="flex-1 h-full w-full flex flex-col overflow-hidden bg-[var(--kn-bg)] pt-[var(--sat)]">
        {/* Top AppHeader Skeleton */}
        <div className="px-4 h-12 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <SkBar className="w-7 h-7 rounded-full shrink-0" />
            <SkBar className="h-4 w-28 rounded-full" />
          </div>
          <div className="flex items-center gap-2">
            <SkBar className="h-7 w-16 rounded-[var(--kn-radius-sm)]" />
            <SkBar className="w-8 h-8 rounded-full shrink-0" />
            <SkBar className="w-8 h-8 rounded-full shrink-0" />
          </div>
        </div>

        {/* Scrollable Home Shell Skeleton */}
        <div className="flex-1 overflow-hidden px-3.5 pt-1.5 space-y-3">
          {/* Unified Search + Course Lookup + Board Strip Card */}
          <div className="kn-section-card p-3.5 space-y-2.5">
            <SkBar className="h-10 w-full rounded-[var(--kn-radius-sm)]" />
            <SkBar className="h-10 w-full rounded-[var(--kn-radius-md)]" />
            <div className="flex items-center gap-1.5 pt-0.5 overflow-hidden">
              <SkBar className="h-7 w-12 rounded-[var(--kn-radius-sm)] shrink-0" />
              <SkBar className="h-7 w-20 rounded-[var(--kn-radius-sm)] shrink-0" />
              <SkBar className="h-7 w-24 rounded-[var(--kn-radius-sm)] shrink-0" />
              <SkBar className="h-7 w-20 rounded-[var(--kn-radius-sm)] shrink-0" />
            </div>
          </div>

          {/* Notices + Recent Drawer Strip */}
          <div className="kn-section-card p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 flex-1">
              <SkBar className="w-8 h-8 rounded-xl shrink-0" />
              <div className="space-y-1.5 flex-1">
                <SkBar className="h-3.5 w-4/5 rounded-full" />
                <SkBar className="h-2.5 w-1/2 rounded-full" />
              </div>
            </div>
            <SkBar className="h-6 w-12 rounded-full shrink-0" />
          </div>

          {/* HOT Feed Header */}
          <div className="flex items-center justify-between px-0.5 pt-0.5">
            <SkBar className="h-4 w-24 rounded-full" />
            <div className="flex items-center gap-1.5">
              <SkBar className="h-7 w-16 rounded-[var(--kn-radius-sm)]" />
              <SkBar className="h-7 w-20 rounded-[var(--kn-radius-sm)]" />
            </div>
          </div>

          {/* Feed Post Card Skeletons */}
          <SkeletonLoader variant="board" />
        </div>

        {/* Bottom 5-Tab Navigation Skeleton */}
        <div className="glass-bar w-full border-t border-[var(--kn-border-subtle)] px-3 pt-2 pb-[calc(0.5rem+var(--sab))] flex items-center justify-around shrink-0">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div key={idx} className="p-2.5">
              <SkBar className="w-[22px] h-[22px] rounded-md" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (variant === 'timetable') {
    return (
      <div role="status" className="space-y-3" aria-label="時間割を読み込み中">
        <div className="flex items-center justify-between gap-2">
          <SkBar className="h-7 w-32 rounded-full" />
          <div className="flex items-center gap-1.5">
            <SkBar className="h-7 w-16 rounded-full" />
            <SkBar className="h-7 w-16 rounded-full" />
          </div>
        </div>
        <div className="kn-section-card p-2.5 grid grid-cols-6 gap-1.5">
          {Array.from({ length: 30 }).map((_, idx) => (
            <SkBar key={idx} className="h-[58px] rounded-[var(--kn-radius-sm)]" />
          ))}
        </div>
      </div>
    );
  }

  if (variant === 'board') {
    return (
      <div role="status" className="space-y-3" aria-label="掲示板を読み込み中">
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="rounded-[var(--kn-radius-card)] bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] p-4 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SkBar className="w-7 h-7 rounded-full shrink-0" />
                <SkBar className="h-3 w-24 rounded-full" />
              </div>
              <SkBar className="h-3 w-14 rounded-full" />
            </div>
            <SkBar className="h-4 w-3/4 rounded-full" />
            <SkBar className="h-3 w-full rounded-full" />
            {idx === 0 && <SkBar className="h-36 w-full rounded-[var(--kn-radius-sm)]" />}
            <div className="flex items-center gap-4 pt-1">
              <SkBar className="h-3 w-12 rounded-full" />
              <SkBar className="h-3 w-12 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'noticeDetail') {
    return (
      <div role="status" className="mt-3 space-y-2" aria-label="概要を読み込み中">
        <SkBar className="h-3.5 w-full rounded-full" />
        <SkBar className="h-3.5 w-11/12 rounded-full" />
        <SkBar className="h-3.5 w-2/3 rounded-full" />
      </div>
    );
  }

  if (variant === 'messagesRows') {
    return (
      <div
        role="status"
        className="divide-y divide-[var(--kn-border-subtle)]"
        aria-label="メッセージを読み込み中"
      >
        {[0, 1, 2, 3, 4].map((idx) => (
          <div key={idx} className="px-4 py-3.5 flex items-center gap-3">
            <SkBar className="w-11 h-11 rounded-full shrink-0" />
            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <SkBar className="h-3.5 w-28 rounded-full" />
                <SkBar className="h-2.5 w-10 rounded-full" />
              </div>
              <SkBar className="h-3 w-4/5 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'messages') {
    return (
      <div role="status" className="space-y-3" aria-label="メッセージを読み込み中">
        <div className="flex items-center gap-2.5 overflow-hidden px-1">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div key={idx} className="flex flex-col items-center gap-1.5 shrink-0">
              <SkBar className="w-12 h-12 rounded-full" />
              <SkBar className="h-2.5 w-10 rounded-full" />
            </div>
          ))}
        </div>
        <div className="kn-section-card overflow-hidden">
          <SkeletonLoader variant="messagesRows" />
        </div>
      </div>
    );
  }

  if (variant === 'map') {
    return (
      <div role="status" className="space-y-3" aria-label="キャンパスマップを読み込み中">
        <div className="flex items-center gap-2">
          <SkBar className="h-8 w-24 rounded-full" />
          <SkBar className="h-8 w-24 rounded-full" />
          <SkBar className="h-8 w-20 rounded-full" />
        </div>
        <SkBar className="h-[340px] w-full rounded-[var(--kn-radius-card)]" />
        <div className="kn-section-card p-3.5 space-y-2">
          <SkBar className="h-4 w-40 rounded-full" />
          <SkBar className="h-3 w-full rounded-full" />
        </div>
      </div>
    );
  }

  if (variant === 'groups') {
    return (
      <div
        role="status"
        aria-label="グループを読み込み中"
        className="divide-y divide-[var(--kn-border-subtle)]"
      >
        {[0, 1, 2].map((idx) => (
          <div key={idx} className="px-4 py-4 flex items-start gap-3.5">
            <SkBar className="w-14 h-14 rounded-2xl shrink-0" />
            <div className="flex-1 space-y-2 py-0.5">
              <SkBar className="h-3.5 w-3/4 rounded-full" />
              <SkBar className="h-3 w-full rounded-full" />
              <SkBar className="h-2.5 w-1/2 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'feed') {
    return (
      <div role="status" aria-label="フィードを読み込み中" className="space-y-3">
        {[0, 1].map((idx) => (
          <div key={idx} className="kn-section-card p-4 space-y-3">
            <div className="flex items-center gap-3">
              <SkBar className="w-10 h-10 rounded-full shrink-0" />
              <div className="flex-1 space-y-1.5">
                <SkBar className="h-3.5 w-28 rounded-full" />
                <SkBar className="h-2.5 w-16 rounded-full" />
              </div>
            </div>
            <SkBar className="h-48 w-full rounded-[var(--kn-radius-sm)]" />
            <div className="space-y-1.5">
              <SkBar className="h-3 w-full rounded-full" />
              <SkBar className="h-3 w-2/3 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'komatomo') {
    return (
      <div role="status" className="space-y-3" aria-label="コマ友を読み込み中">
        <div className="flex items-center gap-2">
          <SkBar className="h-9 flex-1 rounded-full" />
          <SkBar className="h-9 flex-1 rounded-full" />
        </div>
        <div className="kn-section-card overflow-hidden">
          <SkeletonLoader variant="groups" />
        </div>
      </div>
    );
  }

  if (variant === 'examTips') {
    return (
      <div role="status" className="space-y-2 py-1" aria-label="過去問対策・評価傾向を生成中">
        {[0, 1, 2].map((idx) => (
          <div key={idx} className="p-3 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] space-y-2">
            <SkBar className="h-3.5 w-36 rounded-full" />
            <SkBar className="h-3 w-full rounded-full" />
            <SkBar className="h-3 w-4/5 rounded-full" />
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'reviewsSummary') {
    return (
      <div role="status" className="space-y-1.5" aria-label="レビュー要約を解析中">
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="p-2.5 rounded-xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] space-y-1.5"
          >
            <SkBar className="h-3 w-24 rounded-full" />
            <SkBar className="h-3 w-full rounded-full" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div role="status" className="space-y-2" aria-label="シラバスを検索中">
      {[0, 1, 2, 3].map((idx) => (
        <div
          key={idx}
          className="rounded-2xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] p-3.5 space-y-2"
        >
          <div className="flex items-center justify-between">
            <SkBar className="h-3 w-20 rounded-full" />
            <SkBar className="h-3 w-12 rounded-full" />
          </div>
          <SkBar className="h-4 w-2/3 rounded-full" />
        </div>
      ))}
    </div>
  );
}
