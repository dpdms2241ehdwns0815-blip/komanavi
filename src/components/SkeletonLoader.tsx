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

function SkBar({ className, delayMs = 0 }: { className: string; delayMs?: number }) {
  return (
    <div
      aria-hidden="true"
      className={`kn-skeleton-block ${className}`}
      style={delayMs > 0 ? ({ '--kn-sk-delay': `${delayMs}ms` } as React.CSSProperties) : undefined}
    />
  );
}

const TIMETABLE_PREVIEW_SLOTS = new Set([
  '0-0',
  '0-1',
  '0-3',
  '1-1',
  '1-2',
  '1-4',
  '2-0',
  '2-3',
  '3-1',
  '3-2',
  '3-4',
  '4-0',
  '4-2',
]);

export function SkeletonLoader({ variant }: SkeletonLoaderProps) {
  if (variant === 'appBoot') {
    return (
      <div className="flex-1 h-full w-full min-h-0 flex flex-col overflow-hidden bg-[var(--kn-bg)] pt-[var(--sat)]">
        {/* Top AppHeader (Canvas) matching HomeBoardChapter */}
        <header className="min-h-[52px] px-4 py-2.5 flex items-center justify-between gap-2 shrink-0">
          <SkBar className="h-5 w-28 rounded-md" />
          <div className="flex items-center gap-1.5 shrink-0">
            <SkBar className="h-[26px] w-[72px] rounded-[var(--kn-radius-sm)]" delayMs={40} />
            <SkBar className="w-8 h-8 rounded-full shrink-0" delayMs={60} />
            <SkBar className="w-8 h-8 rounded-full shrink-0" delayMs={80} />
          </div>
        </header>

        {/* Adaptive Home Viewport: flex-1 min-h-0 scales seamlessly across screen heights */}
        <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
          {/* Island 1: Search + Course Search CTA + Edge-to-Edge Board Chip Strip */}
          <div className="mx-3.5 mt-2 mb-3.5 kn-section-card kn-skeleton-card p-3.5 space-y-2.5 shrink-0">
            <SkBar className="h-10 w-full rounded-[var(--kn-radius-sm)]" delayMs={50} />
            <SkBar className="h-10 w-full rounded-[var(--kn-radius-md)]" delayMs={90} />
            <div className="-mx-3.5 px-3.5 pt-0.5 flex items-center gap-1.5 overflow-hidden">
              {['w-11', 'w-16', 'w-20', 'w-20', 'w-16', 'w-16', 'w-20', 'w-14', 'w-20', 'w-16', 'w-20', 'w-16', 'w-14', 'w-20'].map((wCls, idx) => (
                <SkBar key={idx} className={`h-[30px] ${wCls} rounded-[var(--kn-radius-sm)] shrink-0`} delayMs={120} />
              ))}
            </div>
          </div>

          {/* Island 2: Collapsed Recent / Favorite Tabs Bar */}
          <div className="mx-3.5 mb-3.5 kn-section-card kn-skeleton-card px-3.5 py-2.5 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-3">
              <SkBar className="h-4 w-14 rounded-md" delayMs={150} />
              <SkBar className="h-4 w-16 rounded-md" delayMs={150} />
            </div>
            <SkBar className="w-6 h-6 rounded-md shrink-0" delayMs={150} />
          </div>

          {/* Horizontal Swipeable Notices Strip (fills full viewport width cleanly) */}
          <div className="px-3.5 pb-3.5 flex items-stretch gap-2.5 overflow-hidden shrink-0">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="kn-section-card kn-skeleton-card w-[clamp(248px,74vw,340px)] shrink-0 p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <SkBar className="h-3 w-20 rounded-full" delayMs={180 + idx * 40} />
                  <SkBar className="h-3 w-10 rounded-full" delayMs={180 + idx * 40} />
                </div>
                <SkBar className="h-3.5 w-11/12 rounded-full" delayMs={210 + idx * 40} />
                <SkBar className="h-3.5 w-2/3 rounded-full" delayMs={240 + idx * 40} />
              </div>
            ))}
          </div>

          {/* HOT Feed Subheader */}
          <div className="px-4 pb-2.5 flex items-center justify-between gap-2 shrink-0">
            <SkBar className="h-4 w-24 rounded-md" delayMs={240} />
            <div className="flex items-center gap-2 shrink-0">
              <SkBar className="h-6 w-14 rounded-[var(--kn-radius-xs)]" delayMs={240} />
              <SkBar className="h-7 w-24 rounded-[var(--kn-radius-sm)]" delayMs={240} />
            </div>
          </div>

          {/* Remaining Screen Height: Feed Cards automatically fill or clip at BottomNav */}
          <div className="flex-1 min-h-0 overflow-hidden px-3.5">
            <SkeletonLoader variant="board" />
          </div>
        </div>

        {/* Bottom 5-Tab Navigation matching page.tsx */}
        <div className="glass-bar w-full border-t border-[var(--kn-border-subtle)] px-3 pt-2 pb-[calc(0.5rem+var(--sab))] flex items-center justify-around shrink-0">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div key={idx} className="p-2.5">
              <SkBar className="w-[22px] h-[22px] rounded-md" delayMs={280} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (variant === 'timetable') {
    return (
      <div
        role="status"
        className="h-full w-full min-h-0 flex flex-col overflow-hidden bg-[var(--kn-surface)]"
        aria-label="時間割を読み込み中"
      >
        {/* Full-bleed AppHeader matching TimetableChapter */}
        <header className="glass-bar border-b border-[var(--kn-border-subtle)] min-h-[52px] px-4 py-2.5 flex items-center justify-between gap-2 shrink-0">
          <SkBar className="h-5 w-14 rounded-md" />
          <div className="flex items-center gap-1.5 shrink-0">
            <SkBar className="h-9 w-10 rounded-full" delayMs={40} />
            <SkBar className="h-9 w-24 rounded-full" delayMs={40} />
            <SkBar className="h-9 w-14 rounded-full" delayMs={40} />
          </div>
        </header>

        {/* Full-bleed White Control Strip (Next Class hairline + Plan A/B + GPA/CAP) */}
        <div className="bg-[var(--kn-surface)] px-3.5 pt-2 pb-3 space-y-2.5 shrink-0">
          <div className="pb-2 border-b border-[var(--kn-border-subtle)] flex items-center gap-2">
            <SkBar className="h-3.5 w-14 rounded-full shrink-0" delayMs={80} />
            <SkBar className="h-3.5 w-3/5 rounded-full" delayMs={80} />
          </div>
          <div className="flex items-center gap-1 bg-[var(--kn-surface-subtle)] p-1 rounded-[var(--kn-radius-sm)]">
            <SkBar className="h-7 flex-1 rounded-[10px]" delayMs={120} />
            <SkBar className="h-7 flex-1 rounded-[10px]" delayMs={120} />
            <SkBar className="h-7 w-20 rounded-[10px] shrink-0" delayMs={120} />
          </div>
          <div className="flex items-center gap-2">
            <SkBar className="h-[34px] flex-1 rounded-[var(--kn-radius-sm)]" delayMs={160} />
            <SkBar className="h-[34px] flex-1 rounded-[var(--kn-radius-sm)]" delayMs={160} />
          </div>
        </div>

        <div className="h-2.5 bg-[var(--kn-bg)] shrink-0" aria-hidden="true" />

        {/* Adaptive 6-Period Grid (36px time rail + 5 weekday cols filling exact remaining height) */}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[var(--kn-surface)]">
          <div className="grid grid-cols-[36px_repeat(5,minmax(0,1fr))] border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface-subtle)] shrink-0">
            <div className="py-2 flex justify-center">
              <SkBar className="h-3 w-3 rounded" delayMs={180} />
            </div>
            {[0, 1, 2, 3, 4].map((col) => (
              <div
                key={col}
                className="py-2 border-l border-[var(--kn-border-subtle)] flex justify-center"
              >
                <SkBar className="h-3.5 w-4 rounded" delayMs={180} />
              </div>
            ))}
          </div>

          <div className="flex-1 min-h-0 grid grid-cols-[36px_repeat(5,minmax(0,1fr))] grid-rows-6">
            {Array.from({ length: 6 }).map((_, rowIdx) => (
              <React.Fragment key={rowIdx}>
                <div
                  className={`bg-[var(--kn-surface-subtle)] flex flex-col items-center justify-center gap-1 ${
                    rowIdx > 0 ? 'border-t border-[var(--kn-border-subtle)]' : ''
                  }`}
                >
                  <SkBar className="h-2.5 w-2.5 rounded" delayMs={200 + rowIdx * 45} />
                  <SkBar className="h-2 w-5 rounded" delayMs={200 + rowIdx * 45} />
                </div>
                {[0, 1, 2, 3, 4].map((dayIdx) => (
                  <div
                    key={`${rowIdx}-${dayIdx}`}
                    className={`p-1 border-l border-[var(--kn-border-subtle)] flex flex-col ${
                      rowIdx > 0 ? 'border-t border-[var(--kn-border-subtle)]' : ''
                    }`}
                  >
                    {TIMETABLE_PREVIEW_SLOTS.has(`${rowIdx}-${dayIdx}`) && (
                      <SkBar
                        className="w-full flex-1 rounded-[var(--kn-radius-xs)]"
                        delayMs={200 + rowIdx * 45}
                      />
                    )}
                  </div>
                ))}
              </React.Fragment>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'board') {
    return (
      <div role="status" className="space-y-3" aria-label="掲示板を読み込み中">
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <div
            key={idx}
            className="kn-section-card kn-skeleton-card p-4 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <SkBar className="h-3 w-16 rounded-full" delayMs={idx * 70} />
              <SkBar className="h-3 w-20 rounded-full" delayMs={idx * 70} />
            </div>
            <SkBar className="h-4 w-3/4 rounded-full" delayMs={idx * 70 + 35} />
            <SkBar className="h-3 w-full rounded-full" delayMs={idx * 70 + 70} />
            {idx === 0 && <SkBar className="h-32 w-full rounded-[var(--kn-radius-sm)]" delayMs={90} />}
            <div className="flex items-center gap-4 pt-1">
              <SkBar className="h-3 w-12 rounded-full" delayMs={idx * 70 + 100} />
              <SkBar className="h-3 w-12 rounded-full" delayMs={idx * 70 + 100} />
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
        <SkBar className="h-3.5 w-11/12 rounded-full" delayMs={70} />
        <SkBar className="h-3.5 w-2/3 rounded-full" delayMs={140} />
      </div>
    );
  }

  if (variant === 'messagesRows') {
    return (
      <div
        role="status"
        className="flex-1 min-h-0 overflow-hidden divide-y divide-[var(--kn-border-subtle)]"
        aria-label="メッセージを読み込み中"
      >
        {/* Row 0: Avatar-free Full-Width Official University Notice Row */}
        <div className="px-4 py-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full bg-[var(--kn-skeleton-base)] shrink-0"
              />
              <SkBar className="h-3.5 w-36 rounded-full" delayMs={40} />
              <SkBar className="h-4 w-16 rounded shrink-0" delayMs={40} />
            </div>
            <SkBar className="h-3 w-10 rounded-full shrink-0" delayMs={40} />
          </div>
          <SkBar className="h-3.5 w-5/6 rounded-full" delayMs={80} />
        </div>

        {/* Rows 1..14: DM & Group Rows fill remaining card height smoothly */}
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((idx) => (
          <div key={idx} className="px-4 py-3.5 flex items-center gap-3.5">
            <SkBar className="w-12 h-12 rounded-full shrink-0" delayMs={100 + idx * 55} />
            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <SkBar className="h-3.5 w-28 rounded-full" delayMs={100 + idx * 55} />
                <SkBar className="h-3 w-10 rounded-full shrink-0" delayMs={100 + idx * 55} />
              </div>
              <SkBar className="h-3 w-4/5 rounded-full" delayMs={135 + idx * 55} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'messages') {
    return (
      <div
        role="status"
        className="h-full w-full min-h-0 flex flex-col overflow-hidden bg-[var(--kn-bg)]"
        aria-label="メッセージを読み込み中"
      >
        {/* Canvas AppHeader matching MessagesChapter */}
        <header className="min-h-[52px] px-4 py-2.5 flex items-center justify-between gap-2 shrink-0">
          <SkBar className="h-5 w-24 rounded-md" />
          <SkBar className="h-8 w-24 rounded-full shrink-0" delayMs={40} />
        </header>

        <div className="flex-1 min-h-0 overflow-hidden px-3.5 pt-1.5 pb-4 flex flex-col gap-3">
          {/* Toss Island 1: 60m Notes Tray (horizontally clips cleanly at any screen width) */}
          <div className="kn-section-card kn-skeleton-card shrink-0 pl-4 pr-3.5 py-3.5 flex items-start gap-2.5 overflow-hidden">
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((idx) => (
              <div key={idx} className="w-[64px] shrink-0 flex flex-col items-center gap-1.5">
                <SkBar className="w-14 h-14 rounded-full" delayMs={50} />
                <SkBar className="h-2.5 w-11 rounded-full" delayMs={80} />
              </div>
            ))}
          </div>

          {/* Toss Island 2: Official Notice + DM Thread List stretching to viewport bottom */}
          <div className="kn-section-card kn-skeleton-card flex-1 min-h-0 overflow-hidden flex flex-col">
            <SkeletonLoader variant="messagesRows" />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'map') {
    return (
      <div
        role="status"
        className="h-full w-full min-h-0 flex flex-col overflow-hidden bg-[var(--kn-surface)]"
        aria-label="キャンパスマップを読み込み中"
      >
        {/* Sticky Map Header */}
        <header className="glass-bar min-h-[52px] px-4 pt-3 pb-2.5 border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2 shrink-0">
          <SkBar className="h-5 w-14 rounded-md" />
          <div className="flex items-center gap-2 shrink-0">
            <SkBar className="h-3.5 w-16 rounded-full" delayMs={40} />
            <SkBar className="h-[22px] w-[38px] rounded-full" delayMs={40} />
          </div>
        </header>

        {/* Flat Campus Tabs + Radius Segment */}
        <div className="px-4 py-2 border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3 overflow-hidden">
            <SkBar className="h-4 w-14 rounded" delayMs={80} />
            <SkBar className="h-4 w-16 rounded" delayMs={80} />
            <SkBar className="h-4 w-12 rounded" delayMs={80} />
          </div>
          <SkBar className="h-7 w-28 rounded-lg shrink-0" delayMs={80} />
        </div>

        {/* Station Marquee Strip */}
        <div className="px-4 py-2 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface-subtle)] flex items-center gap-2 shrink-0">
          <SkBar className="h-3 w-16 rounded-full shrink-0" delayMs={120} />
          <SkBar className="h-3 w-3/5 rounded-full" delayMs={120} />
        </div>

        {/* Full-Bleed Map Canvas (adapts dynamically to remaining device height) */}
        <div className="relative flex-1 min-h-[200px] w-full overflow-hidden bg-[var(--kn-bg)]">
          <SkBar className="absolute top-[22%] left-[24%] w-9 h-9 rounded-full" delayMs={160} />
          <SkBar className="absolute top-[38%] right-[22%] w-10 h-10 rounded-full" delayMs={200} />
          <SkBar className="absolute top-[52%] left-[44%] w-8 h-8 rounded-full" delayMs={240} />

          {/* Floating Campus/Station Summary Card */}
          <div className="absolute inset-x-3.5 bottom-3 kn-section-card kn-skeleton-card p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <SkBar className="h-4 w-36 rounded-full" delayMs={220} />
              <SkBar className="h-4 w-12 rounded-full shrink-0" delayMs={220} />
            </div>
            <SkBar className="h-3 w-full rounded-full" delayMs={260} />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'groups') {
    return (
      <div
        role="status"
        aria-label="グループを読み込み中"
        className="flex-1 min-h-0 overflow-hidden divide-y divide-[var(--kn-border-subtle)]"
      >
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((idx) => (
          <div key={idx} className="px-4 py-4 flex items-start gap-3.5">
            <SkBar className="w-14 h-14 rounded-2xl shrink-0" delayMs={idx * 65} />
            <div className="flex-1 min-w-0 space-y-2 py-0.5">
              <SkBar className="h-3.5 w-3/4 rounded-full" delayMs={idx * 65} />
              <SkBar className="h-3 w-full rounded-full" delayMs={idx * 65 + 35} />
              <SkBar className="h-3 w-1/2 rounded-full" delayMs={idx * 65 + 70} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'feed') {
    return (
      <div role="status" aria-label="フィードを読み込み中" className="space-y-3">
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="kn-section-card kn-skeleton-card p-4 space-y-3"
          >
            <div className="flex items-center gap-3">
              <SkBar className="w-10 h-10 rounded-full shrink-0" delayMs={idx * 75} />
              <div className="flex-1 min-w-0 space-y-1.5">
                <SkBar className="h-3.5 w-28 rounded-full" delayMs={idx * 75} />
                <SkBar className="h-3 w-16 rounded-full" delayMs={idx * 75 + 35} />
              </div>
            </div>
            <SkBar className="h-44 w-full rounded-[var(--kn-radius-sm)]" delayMs={idx * 75 + 65} />
            <div className="space-y-1.5">
              <SkBar className="h-3 w-full rounded-full" delayMs={idx * 75 + 100} />
              <SkBar className="h-3 w-2/3 rounded-full" delayMs={idx * 75 + 100} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'komatomo') {
    return (
      <div
        role="status"
        className="h-full w-full min-h-0 flex flex-col overflow-hidden bg-[var(--kn-bg)]"
        aria-label="コマ友を読み込み中"
      >
        {/* Canvas AppHeader matching KomaTomoChapter */}
        <header className="min-h-[52px] px-4 py-2.5 flex items-center justify-between gap-2 shrink-0">
          <SkBar className="h-5 w-16 rounded-md" />
          <div className="flex items-center gap-1.5 shrink-0">
            <SkBar className="w-8 h-8 rounded-full shrink-0" delayMs={40} />
            <SkBar className="h-8 w-20 rounded-full shrink-0" delayMs={40} />
            <SkBar className="h-8 w-20 rounded-full shrink-0" delayMs={40} />
          </div>
        </header>

        {/* Segmented Tab Switcher */}
        <div className="px-3.5 pb-2.5 shrink-0">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-[14px] bg-[var(--kn-surface-subtle)]">
            <SkBar className="h-8 rounded-[10px]" delayMs={80} />
            <SkBar className="h-8 rounded-[10px]" delayMs={80} />
          </div>
        </div>

        {/* Toss Island Body stretching to viewport bottom */}
        <div className="flex-1 min-h-0 overflow-hidden px-3.5 pb-4 flex flex-col">
          <div className="kn-section-card kn-skeleton-card flex-1 min-h-0 overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2 shrink-0">
              <SkBar className="h-4 w-24 rounded-full" delayMs={120} />
              <SkBar className="h-7 w-20 rounded-full shrink-0" delayMs={120} />
            </div>
            <SkeletonLoader variant="groups" />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'examTips') {
    return (
      <div role="status" className="space-y-2 py-1" aria-label="過去問対策・評価傾向を生成中">
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="kn-skeleton-card p-3 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] space-y-2"
          >
            <SkBar className="h-3.5 w-36 rounded-full" delayMs={idx * 70} />
            <SkBar className="h-3 w-full rounded-full" delayMs={idx * 70 + 35} />
            <SkBar className="h-3 w-4/5 rounded-full" delayMs={idx * 70 + 70} />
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
            className="kn-skeleton-card p-2.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] space-y-1.5"
          >
            <SkBar className="h-3 w-24 rounded-full" delayMs={idx * 65} />
            <SkBar className="h-3 w-full rounded-full" delayMs={idx * 65 + 35} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div role="status" className="space-y-2" aria-label="シラバスを検索中">
      {[0, 1, 2, 3, 4, 5].map((idx) => (
        <div
          key={idx}
          className="kn-section-card kn-skeleton-card p-3.5 space-y-2"
        >
          <div className="flex items-center justify-between">
            <SkBar className="h-3 w-20 rounded-full" delayMs={idx * 55} />
            <SkBar className="h-3 w-12 rounded-full" delayMs={idx * 55} />
          </div>
          <SkBar className="h-4 w-2/3 rounded-full" delayMs={idx * 55 + 35} />
        </div>
      ))}
    </div>
  );
}
