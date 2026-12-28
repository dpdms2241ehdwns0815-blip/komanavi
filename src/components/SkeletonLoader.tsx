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
  | 'reviewsSummary'
  | 'followList'
  | 'qrCode'
  | 'videoBubble';

interface SkeletonLoaderProps {
  variant: SkeletonVariant;
}

function SkBar({
  className,
  delayMs = 0,
  brand = false,
}: {
  className: string;
  delayMs?: number;
  brand?: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      className={`${brand ? 'kn-skeleton-block-brand' : 'kn-skeleton-block'} ${className}`}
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

function TabletNavRailSkeleton({ activeIdx = 0 }: { activeIdx?: number }) {
  return (
    <aside
      aria-hidden="true"
      className="hidden lg:flex lg:flex-col lg:w-[82px] xl:w-[238px] shrink-0 h-full bg-[var(--kn-surface)] border-r border-[var(--kn-border-subtle)] pl-[env(safe-area-inset-left)] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="px-3 xl:px-4 pt-5 pb-4 flex flex-col items-center xl:items-start gap-2.5 shrink-0">
        <div className="flex items-center gap-2.5 w-auto xl:w-full px-1">
          <SkBar className="w-[38px] h-[38px] rounded-[12px] shrink-0" brand />
          <div className="hidden xl:flex flex-col gap-1.5 min-w-0 flex-1">
            <SkBar className="h-4 w-20 rounded-md" delayMs={40} />
            <SkBar className="h-2.5 w-16 rounded-full" delayMs={70} />
          </div>
        </div>
      </div>

      <div className="mx-3 xl:mx-4 h-px bg-[var(--kn-border-subtle)] shrink-0" />

      <div className="flex-1 min-h-0 px-2.5 xl:px-3 py-3 flex flex-col gap-1.5">
        {[0, 1, 2, 3, 4].map((idx) => {
          const active = idx === activeIdx;
          return (
            <div
              key={idx}
              className={`w-full min-h-[50px] xl:min-h-[46px] px-2 xl:px-3.5 rounded-[14px] flex flex-col xl:flex-row items-center justify-center xl:justify-start gap-1.5 xl:gap-3 ${
                active ? 'bg-[#EBF4FF]' : ''
              }`}
            >
              <SkBar
                brand={active}
                className="w-[21px] h-[21px] rounded-md shrink-0"
                delayMs={idx * 45}
              />
              <SkBar
                brand={active}
                className="h-3 w-10 xl:w-16 rounded-full"
                delayMs={idx * 45 + 25}
              />
            </div>
          );
        })}
      </div>

      <div className="px-2.5 xl:px-3 pt-2.5 pb-4 border-t border-[var(--kn-border-subtle)] flex flex-col gap-2 shrink-0">
        <div className="px-2 xl:px-3.5 py-2 flex flex-col xl:flex-row items-center justify-center xl:justify-start gap-1.5 xl:gap-3">
          <SkBar className="w-[21px] h-[21px] rounded-md shrink-0" delayMs={180} />
          <SkBar className="h-3 w-9 xl:w-12 rounded-full" delayMs={200} />
        </div>
        <div className="p-1.5 xl:p-2 rounded-[16px] flex flex-col xl:flex-row items-center justify-center xl:justify-start gap-1.5 xl:gap-2.5 bg-transparent xl:bg-[var(--kn-bg)]">
          <SkBar className="w-8 h-8 xl:w-9 xl:h-9 rounded-full shrink-0" delayMs={220} />
          <div className="hidden xl:flex flex-col gap-1.5 flex-1 min-w-0">
            <SkBar className="h-3 w-20 rounded-full" delayMs={240} />
            <SkBar className="h-2.5 w-14 rounded-full" delayMs={260} />
          </div>
        </div>
      </div>
    </aside>
  );
}

export function SkeletonLoader({ variant }: SkeletonLoaderProps) {
  if (variant === 'appBoot') {
    return (
      <div className="flex-1 h-full w-full min-h-0 flex flex-row overflow-hidden bg-[var(--kn-bg)]">
        <TabletNavRailSkeleton activeIdx={0} />

        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-[var(--kn-bg)] pt-[var(--sat)]">
          <div className="flex-1 min-h-0 flex overflow-hidden">
            {/* Master Column: Home & Boards (matches TabletSplitPane 42% on lg+) */}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden lg:w-[42%] lg:min-w-[360px] lg:max-w-[520px] lg:flex-none lg:shrink-0">
              <header className="min-h-[52px] px-4 py-2.5 flex items-center justify-between gap-2 shrink-0">
                <SkBar className="h-5 w-28 rounded-md" />
                <div className="flex items-center gap-1.5 shrink-0">
                  <SkBar className="h-[26px] w-[72px] rounded-full" brand delayMs={40} />
                  <SkBar className="w-8 h-8 rounded-full shrink-0" delayMs={60} />
                  <SkBar className="w-8 h-8 rounded-full shrink-0" delayMs={80} />
                </div>
              </header>

              <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
                {/* Search + Course CTA + Horizontal Topic Chips */}
                <div className="mx-3.5 mt-1 mb-3 kn-section-card kn-skeleton-card p-3.5 space-y-2.5 shrink-0">
                  <SkBar className="h-10 w-full rounded-[12px]" delayMs={50} />
                  <SkBar className="h-9 w-full rounded-[12px]" delayMs={85} />
                  <div className="-mx-3.5 px-3.5 pt-0.5 flex items-center gap-1.5 overflow-hidden">
                    {['w-12', 'w-16', 'w-20', 'w-20', 'w-16', 'w-20'].map((wCls, idx) => (
                      <SkBar
                        key={idx}
                        brand={idx === 0}
                        className={`h-[30px] ${wCls} rounded-full shrink-0`}
                        delayMs={100 + idx * 25}
                      />
                    ))}
                  </div>
                </div>

                {/* Official Board Directory (2x4 Grid matching updated UI) */}
                <div className="mx-3.5 mb-3 kn-section-card kn-skeleton-card overflow-hidden shrink-0">
                  <div className="px-3.5 py-2.5 border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <SkBar className="h-3.5 w-16 rounded-md" delayMs={120} />
                      <SkBar className="h-3.5 w-14 rounded-md" delayMs={135} />
                    </div>
                    <SkBar className="h-3.5 w-20 rounded-full" brand delayMs={150} />
                  </div>
                  <div className="grid grid-cols-2 divide-y divide-[var(--kn-border-subtle)]">
                    {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                      <div
                        key={idx}
                        className={`px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                          idx % 2 === 1 ? 'border-l border-[var(--kn-border-subtle)]' : ''
                        } ${idx < 2 ? '!border-t-0' : ''}`}
                      >
                        <SkBar className="h-3.5 w-20 rounded-full" delayMs={140 + idx * 20} />
                        <SkBar className="w-3.5 h-3.5 rounded shrink-0" delayMs={140 + idx * 20} />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Horizontal Campus Notice Strip + Quick Chips */}
                <div className="px-3.5 pb-2.5 flex items-stretch gap-2.5 overflow-hidden shrink-0">
                  {[0, 1, 2].map((idx) => (
                    <div
                      key={idx}
                      className="kn-section-card kn-skeleton-card w-[clamp(220px,68vw,280px)] shrink-0 p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <SkBar className="h-3.5 w-20 rounded-full" brand={idx === 0} delayMs={170 + idx * 35} />
                        <SkBar className="h-3 w-12 rounded-full" delayMs={170 + idx * 35} />
                      </div>
                      <SkBar className="h-3.5 w-11/12 rounded-full" delayMs={195 + idx * 35} />
                      <SkBar className="h-3 w-2/3 rounded-full" delayMs={220 + idx * 35} />
                    </div>
                  ))}
                </div>

                <div className="px-3.5 pb-3 grid grid-cols-4 gap-2 shrink-0">
                  {[0, 1, 2, 3].map((idx) => (
                    <SkBar key={idx} className="h-9 rounded-[12px]" delayMs={210 + idx * 25} />
                  ))}
                </div>

                {/* HOT Board Feed */}
                <div className="px-4 pb-2 flex items-center justify-between gap-2 shrink-0">
                  <SkBar className="h-4 w-24 rounded-md" delayMs={240} />
                  <SkBar className="h-7 w-24 rounded-full" delayMs={240} />
                </div>
                <div className="flex-1 min-h-0 overflow-hidden px-3.5">
                  <SkeletonLoader variant="board" />
                </div>
              </div>
            </div>

            {/* Tablet Landscape Right Detail Pane */}
            <div className="hidden lg:flex lg:flex-1 lg:min-w-0 lg:min-h-0 lg:flex-col lg:items-center lg:justify-center lg:p-10 lg:border-l lg:border-[var(--kn-border-subtle)] bg-[#FFFFFF]">
              <div className="flex flex-col items-center gap-4 kn-skeleton-card">
                <SkBar className="w-[68px] h-[68px] rounded-[22px]" brand delayMs={140} />
                <SkBar className="h-4 w-44 rounded-full" delayMs={180} />
                <SkBar className="h-3 w-64 rounded-full" delayMs={210} />
              </div>
            </div>
          </div>

          {/* Mobile Bottom 5-Tab Navigation (< lg only) */}
          <div className="lg:hidden glass-bar w-full border-t border-[var(--kn-border-subtle)] px-3 pt-2 pb-[calc(0.5rem+var(--sab))] flex items-center justify-around shrink-0">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div key={idx} className="p-2 flex flex-col items-center gap-1">
                <SkBar
                  brand={idx === 0}
                  className="w-[22px] h-[22px] rounded-md"
                  delayMs={240 + idx * 20}
                />
                <SkBar className="h-2 w-8 rounded-full" delayMs={260 + idx * 20} />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'timetable') {
    return (
      <div
        role="status"
        className="h-full w-full min-h-0 flex flex-row overflow-hidden bg-[var(--kn-surface)]"
        aria-label="時間割を読み込み中"
      >
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-[var(--kn-surface)]">
          {/* AppHeader matching TimetableChapter */}
          <header className="border-b border-[var(--kn-border-subtle)] min-h-[52px] px-4 py-2.5 flex items-center justify-between gap-2 shrink-0 bg-[var(--kn-surface)]">
            <SkBar className="h-5 w-28 rounded-md" />
            <div className="flex items-center gap-1.5 shrink-0">
              <SkBar className="h-9 w-9 rounded-full" delayMs={40} />
              <SkBar className="h-9 w-24 rounded-full" brand delayMs={55} />
              <SkBar className="h-9 w-14 rounded-full" delayMs={70} />
            </div>
          </header>

          {/* Next Class + Toss Blue GPA/CAP Banner */}
          <div className="bg-[var(--kn-surface)] px-3.5 pt-2.5 pb-3 space-y-2.5 shrink-0">
            <div className="pb-2 border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2">
              <div className="space-y-1.5 flex-1 min-w-0">
                <SkBar className="h-3 w-24 rounded-full" delayMs={60} />
                <SkBar className="h-4 w-40 rounded-md" delayMs={85} />
              </div>
              <SkBar className="h-3.5 w-24 rounded-full shrink-0" delayMs={100} />
            </div>
            <SkBar className="h-[52px] w-full rounded-[18px]" brand delayMs={120} />
          </div>

          <div className="h-2 bg-[var(--kn-bg)] shrink-0" aria-hidden="true" />

          {/* Adaptive 6-Period × 5-Day Grid */}
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[var(--kn-surface)]">
            <div className="grid grid-cols-[36px_repeat(5,minmax(0,1fr))] border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface-subtle)] shrink-0">
              <div className="py-2 flex justify-center">
                <SkBar className="h-3 w-3 rounded" delayMs={140} />
              </div>
              {[0, 1, 2, 3, 4].map((col) => (
                <div
                  key={col}
                  className="py-2 border-l border-[var(--kn-border-subtle)] flex justify-center"
                >
                  <SkBar className="h-3.5 w-4 rounded" delayMs={140 + col * 20} />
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
                    <SkBar className="h-2.5 w-2.5 rounded" delayMs={160 + rowIdx * 40} />
                    <SkBar className="h-2 w-5 rounded" delayMs={160 + rowIdx * 40} />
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
                          className="w-full flex-1 rounded-[12px]"
                          brand={(rowIdx + dayIdx) % 3 === 0}
                          delayMs={160 + rowIdx * 40 + dayIdx * 18}
                        />
                      )}
                    </div>
                  ))}
                </React.Fragment>
              ))}
            </div>
          </div>
        </div>

        {/* Tablet Landscape Right Routine Summary Panel */}
        <aside
          aria-hidden="true"
          className="hidden lg:flex lg:flex-col lg:w-[320px] xl:w-[340px] shrink-0 h-full border-l border-[var(--kn-border-subtle)] bg-[var(--kn-bg)] p-4 gap-3.5 overflow-hidden"
        >
          <div className="grid grid-cols-3 gap-2">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="rounded-[16px] bg-[var(--kn-surface)] p-3 flex flex-col items-center gap-1.5 kn-skeleton-card">
                <SkBar className="h-5 w-8 rounded-md" delayMs={80 + idx * 35} />
                <SkBar className="h-2.5 w-10 rounded-full" delayMs={100 + idx * 35} />
              </div>
            ))}
          </div>
          <div className="rounded-[20px] bg-[var(--kn-surface)] p-4 space-y-2.5 kn-skeleton-card">
            <div className="flex items-center justify-between">
              <SkBar className="h-3.5 w-28 rounded-full" delayMs={140} />
              <SkBar className="h-3 w-14 rounded-full" brand delayMs={140} />
            </div>
            <SkBar className="h-10 w-full rounded-[12px]" delayMs={170} />
          </div>
          <div className="flex-1 min-h-0 rounded-[20px] bg-[var(--kn-surface)] p-4 space-y-3 overflow-hidden kn-skeleton-card">
            <div className="flex items-center justify-between">
              <SkBar className="h-3.5 w-32 rounded-full" delayMs={180} />
              <SkBar className="h-5 w-12 rounded-full" delayMs={180} />
            </div>
            {[0, 1, 2, 3, 4].map((idx) => (
              <div key={idx} className="p-3 rounded-[14px] bg-[var(--kn-bg)] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <SkBar className="h-3.5 w-32 rounded-full" delayMs={200 + idx * 35} />
                  <SkBar className="h-4 w-10 rounded-full shrink-0" delayMs={200 + idx * 35} />
                </div>
                <SkBar className="h-2.5 w-24 rounded-full" delayMs={225 + idx * 35} />
              </div>
            ))}
          </div>
        </aside>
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
              <div className="flex items-center gap-1.5">
                <SkBar className="h-5 w-16 rounded-full" brand={idx === 0} delayMs={idx * 60} />
                <SkBar className="h-3.5 w-14 rounded-full" delayMs={idx * 60 + 20} />
              </div>
              <SkBar className="h-3 w-16 rounded-full" delayMs={idx * 60 + 20} />
            </div>
            <SkBar className="h-4 w-4/5 rounded-full" delayMs={idx * 60 + 35} />
            <SkBar className="h-3 w-full rounded-full" delayMs={idx * 60 + 55} />
            {idx === 0 && <SkBar className="h-36 w-full rounded-[14px]" delayMs={80} />}
            <div className="flex items-center gap-4 pt-1">
              <SkBar className="h-3 w-11 rounded-full" delayMs={idx * 60 + 80} />
              <SkBar className="h-3 w-11 rounded-full" delayMs={idx * 60 + 95} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'noticeDetail') {
    return (
      <div role="status" className="mt-3 space-y-2.5" aria-label="概要を読み込み中">
        <SkBar className="h-3.5 w-full rounded-full" />
        <SkBar className="h-3.5 w-11/12 rounded-full" delayMs={65} />
        <SkBar className="h-3.5 w-2/3 rounded-full" delayMs={130} />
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
              <SkBar className="h-3.5 w-36 rounded-full" brand delayMs={40} />
              <SkBar className="h-4 w-16 rounded-full shrink-0" delayMs={40} />
            </div>
            <SkBar className="h-3 w-10 rounded-full shrink-0" delayMs={40} />
          </div>
          <SkBar className="h-3.5 w-5/6 rounded-full" delayMs={75} />
        </div>

        {/* DM & Group Rows */}
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((idx) => (
          <div key={idx} className="px-4 py-3.5 flex items-center gap-3.5">
            <SkBar className="w-12 h-12 rounded-full shrink-0" delayMs={90 + idx * 45} />
            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <SkBar className="h-3.5 w-28 rounded-full" delayMs={90 + idx * 45} />
                <SkBar className="h-3 w-10 rounded-full shrink-0" delayMs={90 + idx * 45} />
              </div>
              <SkBar className="h-3 w-4/5 rounded-full" delayMs={125 + idx * 45} />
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
        className="h-full w-full min-h-0 flex flex-row overflow-hidden bg-[var(--kn-bg)]"
        aria-label="メッセージを読み込み中"
      >
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden lg:w-[36%] lg:min-w-[320px] lg:max-w-[440px] lg:flex-none lg:shrink-0">
          <header className="min-h-[52px] px-4 py-2.5 flex items-center justify-between gap-2 shrink-0">
            <SkBar className="h-5 w-24 rounded-md" />
            <SkBar className="h-8 w-24 rounded-full shrink-0" delayMs={40} />
          </header>

          <div className="flex-1 min-h-0 overflow-hidden px-3.5 pt-1.5 pb-4 flex flex-col gap-3">
            {/* Notes Tray */}
            <div className="kn-section-card kn-skeleton-card shrink-0 pl-4 pr-3.5 py-3.5 flex items-start gap-2.5 overflow-hidden">
              {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
                <div key={idx} className="w-[62px] shrink-0 flex flex-col items-center gap-1.5">
                  <SkBar className="w-14 h-14 rounded-full" delayMs={45 + idx * 25} />
                  <SkBar className="h-2.5 w-11 rounded-full" delayMs={70 + idx * 25} />
                </div>
              ))}
            </div>

            {/* Thread List */}
            <div className="kn-section-card kn-skeleton-card flex-1 min-h-0 overflow-hidden flex flex-col">
              <SkeletonLoader variant="messagesRows" />
            </div>
          </div>
        </div>

        {/* Tablet Landscape Right Chat Thread Preview */}
        <div className="hidden lg:flex lg:flex-1 lg:min-w-0 lg:min-h-0 lg:flex-col lg:border-l lg:border-[var(--kn-border-subtle)] bg-[#FFFFFF] overflow-hidden">
          <header className="h-[60px] px-5 border-b border-[var(--kn-border-subtle)] flex items-center gap-3 shrink-0">
            <SkBar className="w-9 h-9 rounded-full shrink-0" delayMs={60} />
            <div className="space-y-1.5">
              <SkBar className="h-3.5 w-28 rounded-full" delayMs={80} />
              <SkBar className="h-2.5 w-20 rounded-full" delayMs={100} />
            </div>
          </header>
          <div className="flex-1 min-h-0 p-6 flex flex-col justify-end gap-3.5 overflow-hidden">
            <div className="flex items-end gap-2">
              <SkBar className="w-7 h-7 rounded-full shrink-0" delayMs={120} />
              <SkBar className="h-10 w-56 rounded-[18px]" delayMs={135} />
            </div>
            <div className="flex justify-end">
              <SkBar className="h-10 w-44 rounded-[18px]" brand delayMs={170} />
            </div>
            <div className="flex items-end gap-2">
              <SkBar className="w-7 h-7 rounded-full shrink-0" delayMs={200} />
              <SkBar className="h-14 w-64 rounded-[18px]" delayMs={215} />
            </div>
          </div>
          <div className="px-5 py-3.5 border-t border-[var(--kn-border-subtle)] flex items-center gap-2 shrink-0">
            <SkBar className="w-9 h-9 rounded-full shrink-0" delayMs={230} />
            <SkBar className="h-10 flex-1 rounded-full" delayMs={245} />
            <SkBar className="w-10 h-10 rounded-full shrink-0" brand delayMs={260} />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'map') {
    return (
      <div
        role="status"
        className="h-full w-full min-h-0 flex flex-col lg:flex-row overflow-hidden bg-[var(--kn-surface)]"
        aria-label="キャンパスマップを読み込み中"
      >
        {/* Top chrome on mobile / Fixed Left Panel on lg+ */}
        <div className="flex flex-col shrink-0 lg:w-[360px] lg:h-full lg:border-r lg:border-[var(--kn-border-subtle)] bg-[var(--kn-surface)]">
          <header className="min-h-[52px] px-4 pt-3 pb-2.5 border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2 shrink-0">
            <SkBar className="h-5 w-16 rounded-md" />
            <div className="flex items-center gap-2 shrink-0">
              <SkBar className="h-3.5 w-16 rounded-full" delayMs={40} />
              <SkBar className="h-[22px] w-[38px] rounded-full" delayMs={55} />
            </div>
          </header>

          <div className="px-4 py-2.5 border-b border-[var(--kn-border-subtle)] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-3 overflow-hidden">
              <SkBar className="h-4 w-14 rounded-full" brand delayMs={80} />
              <SkBar className="h-4 w-16 rounded-full" delayMs={95} />
              <SkBar className="h-4 w-12 rounded-full" delayMs={110} />
            </div>
            <SkBar className="h-7 w-24 rounded-full shrink-0" delayMs={80} />
          </div>

          <div className="px-4 py-2 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface-subtle)] flex items-center gap-2 shrink-0">
            <SkBar className="h-3 w-14 rounded-full shrink-0" delayMs={120} />
            <SkBar className="h-3 w-3/5 rounded-full" delayMs={135} />
          </div>

          {/* Tablet Left Info List */}
          <div className="hidden lg:flex lg:flex-col lg:flex-1 lg:min-h-0 lg:p-4 lg:gap-3 overflow-hidden">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="rounded-[18px] bg-[var(--kn-bg)] p-3.5 flex items-center gap-3 kn-skeleton-card">
                <SkBar className="w-10 h-10 rounded-full shrink-0" delayMs={150 + idx * 45} />
                <div className="flex-1 min-w-0 space-y-1.5">
                  <SkBar className="h-3.5 w-28 rounded-full" delayMs={150 + idx * 45} />
                  <SkBar className="h-3 w-4/5 rounded-full" delayMs={175 + idx * 45} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Map Canvas */}
        <div className="relative flex-1 min-h-[220px] w-full overflow-hidden bg-[var(--kn-bg)]">
          <SkBar className="absolute top-[22%] left-[24%] w-10 h-10 rounded-full" brand delayMs={160} />
          <SkBar className="absolute top-[38%] right-[24%] w-11 h-11 rounded-full" delayMs={200} />
          <SkBar className="absolute top-[54%] left-[44%] w-9 h-9 rounded-full" brand delayMs={240} />

          <div className="lg:hidden absolute inset-x-3.5 bottom-3 kn-section-card kn-skeleton-card p-3.5 space-y-2">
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
        className="flex-1 min-h-0 overflow-hidden divide-y divide-[var(--kn-border-subtle)] bg-[#FFFFFF]"
      >
        {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
          <div key={idx} className="px-4 py-4 flex items-start gap-3.5 kn-skeleton-card">
            <SkBar className="w-14 h-14 rounded-[18px] shrink-0" delayMs={idx * 55} />
            <div className="flex-1 min-w-0 space-y-2 py-0.5">
              <div className="flex items-center justify-between gap-2">
                <SkBar className="h-4 w-16 rounded-full" brand={idx === 0} delayMs={idx * 55} />
                <SkBar className="h-3 w-12 rounded-full shrink-0" delayMs={idx * 55} />
              </div>
              <SkBar className="h-3.5 w-3/4 rounded-full" delayMs={idx * 55 + 30} />
              <SkBar className="h-3 w-1/2 rounded-full" delayMs={idx * 55 + 55} />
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
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <SkBar className="w-10 h-10 rounded-full shrink-0" delayMs={idx * 65} />
                <div className="flex-1 min-w-0 space-y-1.5">
                  <SkBar className="h-3.5 w-28 rounded-full" delayMs={idx * 65} />
                  <SkBar className="h-3 w-16 rounded-full" delayMs={idx * 65 + 25} />
                </div>
              </div>
              <SkBar className="h-7 w-16 rounded-full shrink-0" brand={idx === 0} delayMs={idx * 65 + 20} />
            </div>
            <SkBar className="h-48 w-full rounded-[16px]" delayMs={idx * 65 + 50} />
            <div className="space-y-1.5">
              <SkBar className="h-3 w-full rounded-full" delayMs={idx * 65 + 75} />
              <SkBar className="h-3 w-2/3 rounded-full" delayMs={idx * 65 + 95} />
            </div>
            <div className="flex items-center gap-4 pt-0.5">
              <SkBar className="h-3.5 w-10 rounded-full" delayMs={idx * 65 + 110} />
              <SkBar className="h-3.5 w-10 rounded-full" delayMs={idx * 65 + 125} />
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
        className="h-full w-full min-h-0 flex flex-col lg:items-center lg:justify-center lg:p-6 overflow-hidden bg-[#FFFFFF] lg:bg-[var(--kn-bg)]"
        aria-label="コマ友を読み込み中"
      >
        {/* Mirrors TabletFloatingWindow (920px × min(90dvh, 880px)) on lg+ */}
        <div className="flex-1 w-full min-h-0 flex flex-col overflow-hidden bg-[#FFFFFF] lg:flex-none lg:w-[min(920px,calc(100%-40px))] lg:h-[min(90dvh,880px)] lg:rounded-[26px] lg:border lg:border-[#E8ECF2] lg:shadow-[0_20px_56px_rgba(25,31,40,0.14)]">
          {/* Tablet top drag pill */}
          <div className="hidden lg:flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
            <SkBar className="h-1 w-10 rounded-full" />
          </div>

          <header className="min-h-[52px] px-4 py-2.5 flex items-center justify-between gap-2 shrink-0 border-b border-[var(--kn-border-subtle)] lg:border-b-0">
            <SkBar className="h-5 w-16 rounded-md" />
            <div className="flex items-center gap-2 shrink-0">
              <SkBar className="w-9 h-9 rounded-full shrink-0" delayMs={40} />
              <SkBar className="w-9 h-9 rounded-full shrink-0" delayMs={60} />
            </div>
          </header>

          <div className="px-4 py-2.5 flex items-center gap-2 overflow-hidden shrink-0">
            {['w-14', 'w-20', 'w-20', 'w-24', 'w-16'].map((wCls, idx) => (
              <SkBar
                key={idx}
                brand={idx === 0}
                className={`h-8 ${wCls} rounded-full shrink-0`}
                delayMs={70 + idx * 25}
              />
            ))}
          </div>

          <div className="flex-1 min-h-0 flex overflow-hidden">
            <div className="flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col lg:w-[48%] lg:flex-none lg:shrink-0">
              <SkeletonLoader variant="groups" />
            </div>
            <div className="hidden lg:flex lg:flex-1 lg:min-w-0 lg:min-h-0 lg:flex-col lg:items-center lg:justify-center lg:border-l lg:border-[var(--kn-border-subtle)] lg:p-8">
              <div className="flex flex-col items-center gap-3.5 kn-skeleton-card">
                <SkBar className="w-16 h-16 rounded-[20px]" brand delayMs={150} />
                <SkBar className="h-4 w-36 rounded-full" delayMs={185} />
                <SkBar className="h-3 w-52 rounded-full" delayMs={210} />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'examTips') {
    return (
      <div role="status" className="space-y-2.5 py-1" aria-label="過去問対策・評価傾向を生成中">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="kn-skeleton-card p-3.5 rounded-[14px] bg-[var(--kn-surface)] space-y-2"
          >
            <SkBar className="h-3.5 w-36 rounded-full" brand={idx === 0} delayMs={idx * 60} />
            <SkBar className="h-3 w-full rounded-full" delayMs={idx * 60 + 25} />
            <SkBar className="h-3 w-4/5 rounded-full" delayMs={idx * 60 + 50} />
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'reviewsSummary') {
    return (
      <div role="status" className="space-y-2" aria-label="レビュー要約を解析中">
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="kn-skeleton-card p-3 rounded-[14px] bg-[var(--kn-surface-subtle)] space-y-1.5"
          >
            <SkBar className="h-3 w-24 rounded-full" brand={idx === 0} delayMs={idx * 55} />
            <SkBar className="h-3 w-full rounded-full" delayMs={idx * 55 + 25} />
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'followList') {
    return (
      <div role="status" aria-label="一覧を読み込み中" className="divide-y divide-[var(--kn-border-subtle)]">
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <div key={idx} className="py-3 flex items-center justify-between gap-3 kn-skeleton-card">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <SkBar className="w-11 h-11 rounded-full shrink-0" delayMs={idx * 45} />
              <div className="flex-1 min-w-0 space-y-1.5">
                <SkBar className="h-3.5 w-28 rounded-full" delayMs={idx * 45} />
                <SkBar className="h-3 w-36 rounded-full" delayMs={idx * 45 + 25} />
              </div>
            </div>
            <SkBar className="h-8 w-20 rounded-full shrink-0" delayMs={idx * 45 + 20} />
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'qrCode') {
    return (
      <div
        role="status"
        aria-label="QRコードを生成中"
        className="w-full h-full p-2.5 grid grid-cols-5 grid-rows-5 gap-1.5 bg-[var(--kn-surface)]"
      >
        {Array.from({ length: 25 }).map((_, idx) => (
          <SkBar
            key={idx}
            brand={idx === 0 || idx === 4 || idx === 20 || idx === 12}
            className="w-full h-full rounded-[4px]"
            delayMs={(idx % 5) * 35}
          />
        ))}
      </div>
    );
  }

  if (variant === 'videoBubble') {
    return (
      <div
        role="status"
        aria-label="動画を読み込み中"
        className="relative w-full h-[148px] kn-skeleton-block flex items-center justify-center"
      >
        <div
          aria-hidden="true"
          className="w-11 h-11 rounded-full bg-[#FFFFFF]/80 shadow-[0_4px_14px_rgba(17,24,39,0.08)] flex items-center justify-center"
        >
          <span className="w-0 h-0 ml-0.5 border-y-[7px] border-y-transparent border-l-[11px] border-l-[var(--kn-text-muted)]" />
        </div>
      </div>
    );
  }

  return (
    <div role="status" className="space-y-2.5" aria-label="シラバスを検索中">
      {[0, 1, 2, 3, 4, 5].map((idx) => (
        <div
          key={idx}
          className="kn-section-card kn-skeleton-card p-4 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <SkBar className="h-5 w-28 rounded-full" brand={idx === 0} delayMs={idx * 45} />
            <SkBar className="h-3 w-14 rounded-full" delayMs={idx * 45} />
          </div>
          <SkBar className="h-4 w-3/4 rounded-full" delayMs={idx * 45 + 25} />
          <SkBar className="h-3 w-1/2 rounded-full" delayMs={idx * 45 + 50} />
        </div>
      ))}
    </div>
  );
}
