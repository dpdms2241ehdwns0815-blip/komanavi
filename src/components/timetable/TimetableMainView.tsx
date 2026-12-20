'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { AdMobBannerPreview } from '@/components/AdMobBannerPreview';
import { ModalPortal } from '@/components/ModalPortal';
import { AppHeader, HeaderPill } from '@/components/ui/AppHeader';
import { CampusIcon } from '@/components/ui/CampusIcon';
import { DAYS } from '@/data/constants';
import { getClassHours } from '@/data/classHours';
import { cleanRoomLabel } from '@/lib/cleanRoomLabel';
import type { CourseAttendanceRecord, CourseTaskItem } from '@/lib/courseRoutine';
import type { LiveTimetableStatus } from '@/lib/timetableLiveStatus';
import { formatCoursePeriodLabel } from '@/lib/timetableSpan';
import type { AccountRoleMode, PlanCode, TimetableCourse, UniversityName } from '@/types/komanavi';

export interface TimetableMainViewProps {
  activePlan: PlanCode;
  accountRoleMode?: AccountRoleMode;
  uni: UniversityName;
  planMenuOpen: boolean;
  enabledPlans: PlanCode[];
  onTogglePlanMenu: () => void;
  onSelectPlan: (plan: PlanCode) => void;
  onAddPlan: () => void;
  incompleteTaskCount: number;
  onOpenTasks: () => void;
  onOpenCourseSearch: () => void;
  onOpenTools: () => void;
  campusTravelConflicts: ReadonlyArray<{ fromCampus: string; toCampus: string }>;
  nextHudCourse: TimetableCourse | null;
  nextHudSchedule: string | null;
  liveTimetableStatus: LiveTimetableStatus;
  onOpenCourse: (course: TimetableCourse) => void;
  gpa: string;
  gpaScaleMax: number;
  totalCredits: number;
  effectiveCapLimit: number;
  capOverflowCredits: number;
  onOpenGpa: () => void;
  onOpenCapOverflow: () => void;
  ttGridRef: React.RefObject<HTMLDivElement | null>;
  ttTrashRef: React.RefObject<HTMLDivElement | null>;
  ttDragState: {
    course: TimetableCourse;
    clientX: number;
    clientY: number;
    offsetX: number;
    offsetY: number;
    cardW: number;
    cardH: number;
    hoverDay: number | null;
    hoverPeriod: number | null;
    overTrash: boolean;
  } | null;
  courses: TimetableCourse[];
  displayPeriods: ReadonlyArray<{ num: number; time: string }>;
  tasks: CourseTaskItem[];
  liveNowDate: Date;
  getAttendanceRecord: (course: TimetableCourse) => CourseAttendanceRecord;
  resolveCourseColorIdx: (course: TimetableCourse) => number;
  courseTone: (index: number) => string;
  firstTutorialCourseId: string | null;
  ttPressCourseId: string | null;
  ttDropBounceId: string | null;
  handleEmptySlotClick: (day: number, period: number, isEmptyTutorialSlot: boolean) => void;
  handleGridCourseClick: (course: TimetableCourse) => void;
  handleCoursePointerDown: (event: React.PointerEvent<HTMLButtonElement>, course: TimetableCourse) => void;
  classHours: ReturnType<typeof getClassHours>;
  children: React.ReactNode;
  grid: React.ReactNode;
  trashZone: React.ReactNode;
}

function AutoMarqueeText({
  text,
  className,
  staticTextClassName = 'block truncate',
  overflowThresholdPx = 2,
}: {
  text: string;
  className: string;
  staticTextClassName?: string;
  overflowThresholdPx?: number;
}) {
  const viewportRef = useRef<HTMLSpanElement | null>(null);
  const measureRef = useRef<HTMLSpanElement | null>(null);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReducedMotion(media.matches);
    sync();
    media.addEventListener?.('change', sync);
    return () => media.removeEventListener?.('change', sync);
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    const measure = measureRef.current;
    if (!viewport || !measure) return;

    const recalc = () => {
      const next = measure.scrollWidth > viewport.clientWidth + overflowThresholdPx;
      setIsOverflowing((current) => (current === next ? current : next));
    };
    recalc();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(recalc);
    observer.observe(viewport);
    observer.observe(measure);
    return () => observer.disconnect();
  }, [text, overflowThresholdPx]);

  const shouldAnimate = isOverflowing && !prefersReducedMotion;

  return (
    <span
      ref={viewportRef}
      title={text}
      className={`relative block min-w-0 overflow-hidden ${className} ${
        shouldAnimate ? 'komanavi-marquee-mask' : ''
      }`}
    >
      <span ref={measureRef} aria-hidden="true" className="pointer-events-none absolute w-max whitespace-nowrap opacity-0">
        {text}
      </span>
      {shouldAnimate ? (
        <span className="komanavi-marquee-loop align-top text-left" aria-hidden="true">
          <span className="pr-8 whitespace-nowrap">{text}</span>
          <span className="pr-8 whitespace-nowrap">{text}</span>
        </span>
      ) : (
        <span className={staticTextClassName}>{text}</span>
      )}
      {shouldAnimate && <span className="sr-only">{text}</span>}
    </span>
  );
}

export function TimetableRoomMarquee({ room }: { room: string }) {
  return (
    <AutoMarqueeText
      text={room}
      overflowThresholdPx={2}
      className="w-full text-left text-[11px] kn-course-room tracking-tight font-medium leading-tight"
    />
  );
}

function NextClassTicker({ text }: { text: string }) {
  return (
    <AutoMarqueeText
      text={text}
      overflowThresholdPx={4}
      className="flex-1 text-[16px] leading-snug font-bold tracking-tight text-[var(--kn-text-primary)]"
    />
  );
}

/** Prevents closing brackets like ）or 」from orphaning onto a new line. */
export function formatCourseNameForDisplay(name: string): string {
  return name
    .replace(/ +(?=[】）\)」』〕］｝〉》])/g, '\u00A0')
    .replace(/([^\u2060])([】）\)」』〕］｝〉》])/g, '$1\u2060$2');
}

export function TimetableMainView({
  activePlan, accountRoleMode, uni, planMenuOpen, enabledPlans, onTogglePlanMenu,
  onSelectPlan, onAddPlan, incompleteTaskCount, onOpenTasks, onOpenCourseSearch,
  onOpenTools, campusTravelConflicts, nextHudCourse, nextHudSchedule,
  liveTimetableStatus, onOpenCourse, gpa, gpaScaleMax, totalCredits,
  effectiveCapLimit, capOverflowCredits, onOpenGpa, onOpenCapOverflow,
  ttGridRef, ttDragState, courses, resolveCourseColorIdx, courseTone,
  classHours, children, grid, trashZone,
}: TimetableMainViewProps) {
  return (
    <div className="h-full min-w-0 overflow-x-hidden overflow-y-auto no-scrollbar flex flex-col bg-[var(--kn-surface)]">
      <AppHeader
        variant="canvas"
        className="max-[359px]:!px-2.5 max-[359px]:!gap-1"
        left={
          <div data-plan-picker className="relative min-w-0">
            <button type="button" aria-expanded={planMenuOpen}
              className="min-w-[44px] kn-press min-h-[44px] max-w-full flex items-center gap-1 whitespace-nowrap text-[14px] font-bold tracking-tight"
              onClick={onTogglePlanMenu}>
              <span className="kn-chapter-title shrink-0 inline-flex h-7 items-center !leading-none">時間割</span>
              <span className="inline-flex h-7 min-w-0 items-center leading-none">
                <span className="hidden min-[380px]:inline mr-1">·</span>
                <span className="truncate">Plan {activePlan}</span>
              </span>
              <CampusIcon name="chevronDown" className="w-3.5 h-3.5 shrink-0" />
            </button>
            {planMenuOpen && (
                <div className="absolute top-full left-0 w-44 rounded-2xl bg-[var(--kn-surface)] p-1.5 shadow-lg">
                  {enabledPlans.map((plan) => (
                    <button key={plan} type="button" aria-pressed={activePlan === plan}
                      className="kn-press w-full text-left rounded-xl px-3 min-h-[44px] text-[14px] font-bold aria-pressed:bg-brand-soft aria-pressed:text-ink-primary"
                      onClick={() => onSelectPlan(plan)}>
                      Plan {plan}
                    </button>
                  ))}
                  {enabledPlans.length < 3 && (
                    <button type="button" className="kn-press w-full text-left px-3 min-h-[44px] text-[13px] font-bold text-[var(--kn-brand)]"
                      onClick={onAddPlan}>
                      + プラン追加
                    </button>
                  )}
                </div>
            )}
          </div>
        }
        right={
          <>
            <button
              type="button"
              aria-label={`課題一覧${incompleteTaskCount > 0 ? `（未完了${incompleteTaskCount}件）` : ''}`}
              onClick={() => onOpenTasks()}
              className="min-h-[44px] min-w-[44px] px-1 min-[380px]:px-2.5 py-1.5 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1 transition-colors kn-press"
            >
              <CampusIcon name="note" className="w-3.5 h-3.5 text-[var(--kn-text-secondary)]" />
              {incompleteTaskCount > 0 && (
                <span className="font-num text-[11px] font-bold text-[var(--kn-text-primary)] leading-none">
                  {incompleteTaskCount > 99 ? '99+' : incompleteTaskCount}
                </span>
              )}
            </button>
            <HeaderPill
              type="button"
              data-tutorial-target="tutorial-course-search-btn"
              className="!h-[44px] min-w-[44px] before:hidden"
              aria-label="講義検索"
              onClick={() => onOpenCourseSearch()}
            >
              <CampusIcon name="search" className="w-3.5 h-3.5" />
              <span>講義検索</span>
            </HeaderPill>
            <button
              type="button"
              data-tutorial-target="tutorial-timetable-import"
              aria-label="時間割の管理・取込メニュー"
              onClick={() => onOpenTools()}
              className="min-w-[44px] min-h-[44px] px-1 kn-control text-[var(--kn-text-primary)] text-[12px] font-semibold whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-0.5 transition-colors kn-press"
            >
              <span className="hidden min-[360px]:inline">管理</span>
              <CampusIcon name="chevronDown" className="w-3.5 h-3.5 text-[var(--kn-text-secondary)] max-[359px]:!hidden" />
              <span aria-hidden="true" className="text-[17px] min-[360px]:hidden">•••</span>
            </button>
          </>
        }
      />

      {accountRoleMode === 'obog' && (
        <div className="mx-3.5 mt-1.5 px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-2 text-[12px]">
          <span className="font-bold text-[var(--kn-text-primary)] inline-flex items-center gap-1.5">
            <AppIcon name="gradCap" className="w-3.5 h-3.5 text-[var(--kn-text-primary)]" />
            <span>OB/OG 履歴ビュー</span>
          </span>
          <span className="text-[var(--kn-text-secondary)] truncate">過去の履修一覧</span>
        </div>
      )}

      {campusTravelConflicts.length > 0 && (
        <div className="mx-3.5 mt-1.5 rounded-xl bg-[#FFF9E7] px-3 py-2 [overflow-wrap:anywhere] text-[11px] font-semibold text-[#333D4B]">
          キャンパス間の移動時間に注意（例: {campusTravelConflicts[0].fromCampus} → {campusTravelConflicts[0].toCampus}）
        </div>
      )}

      <div className="bg-[var(--kn-bg)] px-3.5 pb-2 space-y-1.5 shrink-0">
        <button
          type="button"
          disabled={!nextHudCourse}
          onClick={() => {
            if (!nextHudCourse) return;
            onOpenCourse(nextHudCourse);
          }}
          className={`min-h-[44px] ${
            liveTimetableStatus.mode === 'in_progress'
              ? 'kn-toss-soft-mint-surface rounded-[18px]'
              : 'kn-toss-soft-card'
          } w-full px-3.5 py-2 text-left disabled:cursor-default kn-press`}
        >
          <span className="flex flex-nowrap items-center gap-2 min-w-0">
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-bold shrink-0 whitespace-nowrap ${
                liveTimetableStatus.mode === 'in_progress'
                  ? 'text-[#029359]'
                  : 'text-[var(--kn-text-muted)]'
              }`}
            >
              {liveTimetableStatus.mode === 'in_progress' && (
                <span className="w-1.5 h-1.5 rounded-full bg-[#029359] kn-live-breathe" aria-hidden="true" />
              )}
              <span>{liveTimetableStatus.badgeText}</span>
            </span>
            {liveTimetableStatus.countdownText && (
              <span className="font-num text-[11px] font-bold text-[var(--kn-brand)] shrink-0 whitespace-nowrap">
                {liveTimetableStatus.countdownText}
              </span>
            )}
            {nextHudSchedule && (
              <AutoMarqueeText
                text={nextHudSchedule}
                overflowThresholdPx={2}
                className="flex-1 text-[11px] leading-snug text-[var(--kn-text-secondary)]"
                staticTextClassName="block truncate text-right"
              />
            )}
          </span>
          <span className="mt-0.5 flex items-center gap-2">
            <NextClassTicker text={nextHudCourse?.name || '＋から講義を追加'} />
            {nextHudCourse && <AppIcon name="chevronRight" className="w-4 h-4 shrink-0 text-[var(--kn-text-muted)]" />}
          </span>
        </button>

        <div className="w-full flex items-center gap-2 font-num text-[12px]">
          <div
            role="button"
            tabIndex={0}
            onClick={() => onOpenGpa()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onOpenGpa();
              }
            }}
            className={`kn-toss-credit-card ${capOverflowCredits > 0 ? 'kn-toss-credit-card-warn' : ''} min-h-[54px] flex-1 min-w-0 rounded-[20px] px-4 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer kn-press`}
          >
            <div className="flex-1 min-w-0 flex items-center gap-3.5">
              <div className="flex-1 min-w-0">
                <div className="text-[11px] font-semibold text-white/80 leading-none">予想GPA</div>
                <div className="mt-1 flex items-baseline gap-1 whitespace-nowrap">
                  <span className="font-extrabold text-[18px] leading-none tracking-[-0.02em] tabular-nums text-white">{gpa}</span>
                  <span className="text-[11px] font-medium text-white/75">/{gpaScaleMax.toFixed(1)}</span>
                </div>
              </div>
              <span className="h-7 w-px bg-white/25 shrink-0" aria-hidden="true" />
              <div className="flex-[1.2] min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5 whitespace-nowrap">
                  <div className="flex items-baseline gap-1">
                    <span className="text-[11px] font-semibold text-white/85">CAP</span>
                    <span className="font-extrabold text-[17px] leading-none tracking-[-0.02em] tabular-nums text-white">
                      {totalCredits}
                    </span>
                    <span className="text-[11px] font-medium text-white/80">/{effectiveCapLimit}</span>
                  </div>
                  {capOverflowCredits > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenCapOverflow();
                      }}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-white/20 hover:bg-white/30 text-[11px] font-bold text-white whitespace-nowrap smooth-tap"
                    >
                      +{capOverflowCredits}超過
                    </button>
                  )}
                </div>
                <div className="w-full h-1.5 rounded-full bg-white/25 overflow-hidden">
                  <div
                    className="h-full w-full origin-left rounded-full bg-white transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    style={{
                      transform: `scaleX(${Math.max(0.05, Math.min(1, totalCredits / Math.max(1, effectiveCapLimit)))})`,
                    }}
                  />
                </div>
              </div>
            </div>
            <AppIcon name="chevronRight" className="w-4 h-4 shrink-0 text-white/85" />
          </div>
        </div>
      </div>

      <div
        ref={ttGridRef}
        data-no-chapter-swipe={ttDragState ? 'strict' : undefined}
        className={`grow shrink-0 flex flex-col w-full max-w-full bg-[#FFFFFF] ${ttDragState ? 'select-none' : ''}`}
        style={{ touchAction: ttDragState ? 'none' : 'pan-y pinch-zoom' }}
      >
        {grid}

        {courses.some((c) => c.day > 4) && (
          <div className="bg-[var(--kn-surface)] px-3.5 pt-3 pb-1 space-y-2">
            <div className="text-[11px] font-bold text-[var(--kn-text-secondary)]">土曜の授業</div>
            <div className="flex flex-wrap gap-1.5">
              {courses
                .filter((c) => c.day > 4)
                .map((c) => {
                  const dayCh = ['月', '火', '水', '木', '金', '土'][c.day] ?? '土';
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        onOpenCourse(c);
                      }}
                      className="min-h-[44px] min-w-[44px] max-w-full [overflow-wrap:anywhere] px-3 py-1.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] font-num text-[11px] font-bold text-[var(--kn-text-primary)] transition-colors kn-press"
                    >
                      {dayCh}{formatCoursePeriodLabel(c)} · {classHours?.[c.period - 1]?.[0] ? `${classHours[c.period - 1][0]} · ` : ''}{c.name}
                    </button>
                  );
                })}
            </div>
          </div>
        )}

        <AdMobBannerPreview className="px-3.5" />
      </div>

      {/* Floating Drag Ghost + Slide-Up Bottom Trash Zone during Long-Press Drag */}
      {ttDragState && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 pointer-events-none select-none overflow-hidden">
            {/* Floating Course Tile Ghost */}
            {(() => {
              const dragTone = courseTone(resolveCourseColorIdx(ttDragState.course));
              return (
                <div
                  className={`fixed pointer-events-none z-50 rounded-[12px] border-0 px-1.5 py-1.5 flex flex-col justify-between transition-transform duration-100 ${
                    ttDragState.overTrash
                      ? 'scale-90 opacity-85 ring-2 ring-[#F04452]'
                      : `crayon-timetable-cell scale-[1.08] rotate-[1.5deg] ${dragTone}`
                  }`}
                  style={{
                    left: ttDragState.clientX - ttDragState.offsetX,
                    top: ttDragState.clientY - ttDragState.offsetY,
                    width: Math.max(64, ttDragState.cardW),
                    height: Math.max(58, ttDragState.cardH),
                    backgroundColor: ttDragState.overTrash ? '#FFEEEE' : undefined,
                    color: ttDragState.overTrash ? '#BC1B2A' : undefined,
                    boxShadow: '0 20px 36px -8px rgba(25, 31, 40, 0.28)',
                  }}
                >
                  <div className={`text-[11px] font-semibold leading-[1.3] tracking-[-0.02em] line-clamp-2 ${ttDragState.overTrash ? '' : 'kn-course-title text-[#191F28]'}`}>
                    {formatCourseNameForDisplay(ttDragState.course.name)}
                  </div>
                  <div className={`text-[11px] font-medium truncate ${ttDragState.overTrash ? '' : 'kn-course-room'}`}>
                    {ttDragState.overTrash
                      ? '離して削除'
                      : ttDragState.hoverDay !== null && ttDragState.hoverPeriod !== null
                        ? `${DAYS[ttDragState.hoverDay]}${ttDragState.hoverPeriod}限`
                        : cleanRoomLabel(ttDragState.course.room)}
                  </div>
                </div>
              );
            })()}

            {/* Bottom Trash Drop Zone */}
            {trashZone}
          </div>
        </ModalPortal>
      )}
      {children}
    </div>
  );
}
