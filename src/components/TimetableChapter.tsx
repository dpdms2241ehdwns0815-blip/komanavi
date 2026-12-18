'use client';

import { CampusIcon } from '@/components/ui/CampusIcon';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import {
  COURSE_CATEGORIES,
  DAYS,
  FALLBACK_PERIOD_START_TIMES,
  GPA_SCALES,
  PERIODS,
  TT_COLORS,
  getEffectiveCourseGrade,
  getGradePoints,
  getTimetableColorSpec,
  normalizeTimetableColorIdx,
  pickDistinctDayColor,
  resolveDisplayColorMap,
} from '@/data/constants';
import {
  computeVisiblePeriodCount,
  courseSlotsOverlap,
  findCourseCoveringSlot,
  formatCoursePeriodLabel,
  getCourseSpanPeriods,
} from '@/lib/timetableSpan';
import { findCatalogEntryForCourse, type CourseCatalogItem } from '@/data/courseCatalog';
import { getCurrentSemester } from '@/config/appMode';
import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import { RITSUMEI_SYLLABUS, type SyllabusCourseEntry } from '@/data/syllabus';
import { getDefaultCapForUniversity, getSemesterCapForStudent, getUniversityMeta } from '@/data/universities';
import { resolveCampusForFaculty } from '@/data/universityFaculties';
import { cleanRoomLabel } from '@/lib/cleanRoomLabel';
import {
  formatFacultyBadgeLabel,
  isStudentFacultyFilterable,
  matchesStudentFaculty,
  resolveCourseFacultyName,
} from '@/lib/catalog/courseSearchEngine';
import { courseMatchesSearchQuery, inferCourseMaxAbsences } from '@/lib/textNormalize';
import {
  buildCourseAiCacheKey,
  generateAndPublishCourseTips,
  loadSavedCourseAiTipsCache,
  splitAiTipHeading,
} from '@/lib/aiClient';
import {
  classifyQualityTier,
  isGeminiByokKeyLike,
  readLocalByokGeminiKey,
  type BillingSource,
  type QualityTier,
} from '@/lib/aiModelPolicy';
import { AppIcon } from '@/components/AppIcon';
import { getUniversityId } from '@/lib/komanaviService';
import { getClassHours } from '@/data/classHours';
import { resolveLiveTimetableStatus } from '@/lib/timetableLiveStatus';
import {
  fetchCourseCancelCrowdSummaries,
  formatCourseReportLabel,
  normalizeCourseCrowdTitle,
  submitCourseCancelReport,
  type CourseCancelCrowdSummaryRow,
  type CourseCancelReportType,
} from '@/lib/courseCancelReportService';
import { findCampusTravelConflicts } from '@/lib/timetableMatcherCore';
import { useChatClockTick } from '@/lib/useChatFloatingDate';
import { buildGoogleCalendarCourseUrl, isNativeRuntime } from '@/lib/native';
import {
  formatCalendarSyncBadgeLabel,
  readLastCalendarSyncState,
  syncTimetableToDeviceCalendar,
  type CalendarSyncLastState,
  type CalendarSyncResult,
} from '@/lib/calendarSync';
import { hapticLight, hapticMedium } from '@/lib/haptics';
import { useDismissOnOutside } from '@/lib/useDismissOnOutside';
import { useOverlayLock } from '@/lib/overlayNavigation';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import { AdMobBannerPreview } from '@/components/AdMobBannerPreview';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { AppHeader } from '@/components/ui/AppHeader';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { CourseRoutinePanel } from '@/components/timetable/CourseRoutinePanel';
import { useCategorySwipe } from '@/components/koma/useCommunitySwipe';
import { useCourseRoutine } from '@/hooks/useCourseRoutine';
import { memoWithStableCallbacks } from '@/hooks/useStableCallback';
import {
  buildCourseRoutineKey,
  countUpcomingTasksWithin7Days,
  evaluateAttendanceState,
} from '@/lib/courseRoutine';
import { HeaderPill } from '@/components/ui/AppHeader';
import { TimetableOverlays } from '@/components/timetable/TimetableOverlays';

import {
  buildViralCardSpec,
  VIRAL_CARD_IMAGE_SIZE,
  drawEditorialPhoneHeader,
  drawEditorialScreenGrain,
  drawRoundedRect,
  ensureUiFontsReady,
  fillEditorialText,
  fitTextWithEllipsis,
  isIosDevice,
  loadBrandLogoImage,
  loadSketchTemplateImage,
  measureEditorialTextWidth,
  prewarmViralCardAssets,
  renderEditorialIphoneScene,
  saveCanvasAsPngSync,
  saveDataUrlPngSync,
  saveOrShareViralCardSync,
  wrapSmartCanvasLines,
  type ViralCardInput,
} from '@/lib/viralCardRenderer';
import { loadLocalReviewRewardStatus, type ReviewRewardStatus } from '@/lib/iapService';
import {
  fetchRemoteCourseExamSignals,
  getAggregatedCourseExamSignals,
  type CourseExamSignalAggregate,
} from '@/lib/myAiTutorService';
import {
  generateInlineStudentReviewSummary,
  type InlineReviewAiSummary,
} from '@/lib/reviewGuard';
import type {
  AccountRoleMode,
  ByokAiProvider,
  CourseCategory,
  GradeLabel,
  GraduationSettings,
  PlanCode,
  SemesterArchiveRecord,
  TimetableCourse,
  UniversityName,
} from '@/types/komanavi';

const COURSE_DETAIL_TABS = ['manage', 'ai', 'reviews'] as const;
type CourseDetailTab = (typeof COURSE_DETAIL_TABS)[number];

export interface FriendTimetableOption {
  id: string;
  name: string;
  sub?: string;
  busyKeys: string[];
}

export interface TimetableChapterProps {
  uni: UniversityName;
  faculty?: string;
  year?: string;
  activePlan: PlanCode;
  plans: Record<PlanCode, TimetableCourse[]>;
  syllabusCourses?: SyllabusCourseEntry[];
  courseCatalog: CourseCatalogItem[];
  graduationSettings: GraduationSettings;
  accountRoleMode?: AccountRoleMode;
  permCalendar?: boolean;
  onOpenCalendarSettings?: () => void;
  byokAiProvider?: ByokAiProvider;
  byokGeminiKey?: string;
  userId?: string | null;
  userEmail?: string;
  isAdminUser?: boolean;
  authorLabel?: string;
  doodleIdx?: number;
  customPhotoUrl?: string | null;
  showDelayedTip?: boolean;
  onDismissTip?: () => void;
  externalOpenCourseTarget?: { courseName?: string; token: string } | null;
  onClearExternalOpenCourseTarget?: () => void;
  onSelectPlan: (p: PlanCode) => void;
  onImportCourses: (
    courses: Omit<TimetableCourse, 'id'>[],
    matchedCatalogItems?: CourseCatalogItem[]
  ) => Promise<boolean>;
  remoteSynced?: boolean;
  onUpdateCourse: (courseId: string, patch: Partial<TimetableCourse>) => void;
  onSwapCourses?: (
    firstId: string,
    firstPatch: Partial<TimetableCourse>,
    secondId: string,
    secondPatch: Partial<TimetableCourse>
  ) => void;
  onAddReview: (courseId: string, text: string) => void;
  onAddCourseReview?: (
    courseCode: string,
    review: {
      overall: number;
      easiness: number;
      fulfillment: number;
      workload: number;
      attendance: string;
      examFormat: string;
      comment: string;
    },
    options?: { persistedRemotely?: boolean }
  ) => void;
  onDeleteCourseReview?: (courseCode: string, reviewId: string) => void;
  onDeleteCourse: (courseId: string) => void;
  onAddCourse: (course: Omit<TimetableCourse, 'id'>) => string;
  onUpdateGraduationSettings: (patch: Partial<GraduationSettings>) => void;
  onOpenCourseSearch: (initialQuery?: string, courseCode?: string | null) => void;
  onNavigateToAiSettings?: () => void;
  onUpdateCourseTips?: (
    courseCode: string,
    aiStudyTips: string[],
    attribution?: string,
    extra?: {
      summaryJp?: string;
      tags?: string[];
      sampleReview?: string;
      modelName?: string;
      qualityTier?: QualityTier;
      billingSource?: BillingSource;
    }
  ) => void;
  onOpenLegalReport?: (target: string) => void;
  onToast?: (msg: string) => void;
  tutorialActive?: boolean;
  semesterArchives?: SemesterArchiveRecord[];
  onSaveSemesterArchive?: (semesterLabel?: string) => void;
  onDeleteSemesterArchive?: (archiveId: string) => void;
  isGuest?: boolean;
  verificationTier?: import('@/types/komanavi').VerificationTier;
  onOpenAcJpUpgrade?: (reason?: string) => void;
  onRequireAuthGate?: (reasonText: string, title?: string) => void;
}

const EMPTY_TIMETABLE: readonly TimetableCourse[] = [];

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

function TimetableRoomMarquee({ room }: { room: string }) {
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

const palette = TT_COLORS.map(({ id }) => 'kn-course-' + id);
const courseTone = (index: number) => palette[normalizeTimetableColorIdx(index)] ?? palette[0];

/** Prevents closing brackets like 】 or ） from orphaning onto a new line. */
function formatCourseNameForDisplay(name: string): string {
  return name
    .replace(/ +(?=[】）\)」』〕］｝〉》])/g, '\u00A0')
    .replace(/([^\u2060])([】）\)」』〕］｝〉》])/g, '$1\u2060$2');
}

function TimetableChapterInner(props: TimetableChapterProps) {
  const isMasterUser = Boolean(props.isAdminUser);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [inlineReviewSummary, setInlineReviewSummary] = useState<InlineReviewAiSummary | null>(null);
  const [collectiveSignal, setCollectiveSignal] = useState<CourseExamSignalAggregate | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [gpaModalOpen, setGpaModalOpen] = useState(false);
  const [isNativeApp, setIsNativeApp] = useState(false);
  const [isCalendarSyncing, setIsCalendarSyncing] = useState(false);
  const [lastCalendarSync, setLastCalendarSync] = useState<CalendarSyncLastState | null>(null);
  const [calendarSyncPopupResult, setCalendarSyncPopupResult] = useState<CalendarSyncResult | null>(null);
  const [enabledPlans, setEnabledPlans] = useState<PlanCode[]>(() =>
    (props.plans.C ?? []).length > 0 || props.activePlan === 'C' ? ['A', 'B', 'C'] : ['A', 'B']
  );
  useEffect(() => {
    if ((props.plans.C ?? []).length > 0 || props.activePlan === 'C') {
      setEnabledPlans((prev) => (prev.includes('C') ? prev : ['A', 'B', 'C']));
    }
  }, [props.plans.C, props.activePlan]);
  const [detailCourseId, setDetailCourseId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<CourseDetailTab>('manage');
  const pendingTutorialTabRef = useRef<CourseDetailTab | null>(null);
  const detailScrollBodyRef = useRef<HTMLDivElement | null>(null);
  const selectDetailTab = useCallback((nextTab: CourseDetailTab) => {
    setDetailTab(nextTab);
    detailScrollBodyRef.current?.scrollTo({ top: 0 });
  }, []);
  const detailTabSwipe = useCategorySwipe(
    COURSE_DETAIL_TABS,
    detailTab,
    (nextTab) => {
      void hapticLight();
      selectDetailTab(nextTab);
    }
  );
  const [taskOverviewOpen, setTaskOverviewOpen] = useState(false);
  const {
    routineStore,
    activePlanTasks,
    activeCourseByKey,
    incompleteTaskCount,
    getAttendanceRecord,
    updateCourseAttendance,
    addTask,
    toggleTaskCompleted,
    deleteTask,
  } = useCourseRoutine({
    userScope: props.isGuest ? 'guest' : props.userId || props.userEmail || 'local',
    uni: props.uni,
    plans: props.plans,
    activePlan: props.activePlan,
    tutorialActive: props.tutorialActive,
    remoteSynced: props.isGuest ? true : props.remoteSynced !== false,
    onSyncCourseAbsence: props.onUpdateCourse,
  });
  const [reviewWriteOpen, setReviewWriteOpen] = useState(false);
  const [allReviewsOpen, setAllReviewsOpen] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [proStatus, setProStatus] = useState<ReviewRewardStatus>(() => loadLocalReviewRewardStatus(props.userId));

  useEffect(() => {
    setProStatus(loadLocalReviewRewardStatus(props.userId));
  }, [props.userId]);
  const [, setAiPrompt] = useState('');
  const [, setAiOutput] = useState<string | null>(null);
  const [examTipsRefreshing, setExamTipsRefreshing] = useState(false);
  const [examTipsError, setExamTipsError] = useState<{ code?: string; message: string } | null>(null);
  const [localCourseTipsMap, setLocalCourseTipsMap] = useState<
    Record<string, { tips: string[]; notice: string; qualityTier?: QualityTier; modelName?: string }>
  >({});
  const [gradeTab, setGradeTab] = useState<'goal' | 'actual'>('goal');
  const [profProfileName, setProfProfileName] = useState<string | null>(null);
  const studentFaculty = isStudentFacultyFilterable(props.faculty) ? (props.faculty ?? '').trim() : '';
  const [addSlot, setAddSlot] = useState<{ day: number; period: number } | null>(null);
  const [addSlotQuery, setAddSlotQuery] = useState('');
  const [addSlotFacultyScope, setAddSlotFacultyScope] = useState<'my_faculty' | 'all'>(() =>
    studentFaculty ? 'my_faculty' : 'all'
  );
  const [addMode, setAddMode] = useState<'syllabus' | 'manual'>('syllabus');
  const [summaryLang, setSummaryLang] = useState<'jp' | 'en'>('jp');
  const [examTipsShowAll, setExamTipsShowAll] = useState(false);
  const [apiKeyRequiredOpen, setApiKeyRequiredOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRoom, setNewRoom] = useState('');
  const [newProf, setNewProf] = useState('');
  const [newCredits, setNewCredits] = useState(2);
  const [newSpanPeriods, setNewSpanPeriods] = useState(1);
  const [newColorIdx, setNewColorIdx] = useState(0);
  const [newColorLocked, setNewColorLocked] = useState(false);

  const [shareOpen, setShareOpen] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [viralShareInput, setViralShareInput] = useState<ViralCardInput | null>(null);
  const [shareCanvasEl, setShareCanvasEl] = useState<HTMLCanvasElement | null>(null);
  const [sharePreviewUrl, setSharePreviewUrl] = useState<string | null>(null);

  // Long-press drag & drop state for reordering / swapping / trashing timetable slots
  const [ttPressCourseId, setTtPressCourseId] = useState<string | null>(null);
  const [ttDropBounceId, setTtDropBounceId] = useState<string | null>(null);
  const [ttDragState, setTtDragState] = useState<{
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
  } | null>(null);

  const ttGridRef = useRef<HTMLDivElement | null>(null);
  const ttTrashRef = useRef<HTMLDivElement | null>(null);
  const ttCellRectsRef = useRef<Array<{ day: number; period: number; rect: DOMRect }>>([]);
  const ttPendingTimerRef = useRef<number | null>(null);
  const ttPendingOriginRef = useRef<{
    course: TimetableCourse;
    startX: number;
    startY: number;
    offsetX: number;
    offsetY: number;
    cardW: number;
    cardH: number;
  } | null>(null);
  const ttDragRef = useRef<typeof ttDragState>(null);
  const ttSuppressClickUntilRef = useRef(0);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    ttDragRef.current = ttDragState;
  }, [ttDragState]);

  useEffect(() => {
    const cancelPending = () => {
      if (ttPendingTimerRef.current !== null) {
        window.clearTimeout(ttPendingTimerRef.current);
        ttPendingTimerRef.current = null;
      }
      ttPendingOriginRef.current = null;
      setTtPressCourseId(null);
    };

    const resolveDropTarget = (x: number, y: number) => {
      const trashRect = ttTrashRef.current?.getBoundingClientRect();
      const overTrash = trashRect
        ? x >= trashRect.left - 24 &&
          x <= trashRect.right + 24 &&
          y >= trashRect.top - 22 &&
          y <= trashRect.bottom + 40
        : y >= window.innerHeight - 108;

      if (overTrash) {
        return { hoverDay: null, hoverPeriod: null, overTrash: true };
      }

      for (const item of ttCellRectsRef.current) {
        if (x >= item.rect.left && x <= item.rect.right && y >= item.rect.top && y <= item.rect.bottom) {
          return { hoverDay: item.day, hoverPeriod: item.period, overTrash: false };
        }
      }
      return { hoverDay: null, hoverPeriod: null, overTrash: false };
    };

    const handlePointerMove = (e: PointerEvent) => {
      const pending = ttPendingOriginRef.current;
      if (pending && !ttDragRef.current) {
        const dist = Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY);
        if (dist > 8) {
          cancelPending();
        }
        return;
      }

      const active = ttDragRef.current;
      if (!active) return;
      const target = resolveDropTarget(e.clientX, e.clientY);
      setTtDragState((prev) =>
        prev
          ? {
              ...prev,
              clientX: e.clientX,
              clientY: e.clientY,
              hoverDay: target.hoverDay,
              hoverPeriod: target.hoverPeriod,
              overTrash: target.overTrash,
            }
          : null
      );
    };

    const finishDrag = () => {
      const active = ttDragRef.current;
      cancelPending();
      if (!active) return;

      ttSuppressClickUntilRef.current = Date.now() + 320;
      const dragged = active.course;

      if (active.overTrash) {
        void hapticMedium();
        propsRef.current.onDeleteCourse(dragged.id);
      } else if (
        active.hoverDay !== null &&
        active.hoverPeriod !== null &&
        (active.hoverDay !== dragged.day || active.hoverPeriod !== dragged.period)
      ) {
        const targetDay = active.hoverDay;
        const targetPeriod = active.hoverPeriod;
        const activeCourses = propsRef.current.plans[propsRef.current.activePlan] ?? [];
        const draggedSpan = getCourseSpanPeriods(dragged);
        if (targetPeriod + draggedSpan - 1 > 14) {
          propsRef.current.onToast?.('時限の範囲外には移動できません');
          setTtDragState(null);
          ttCellRectsRef.current = [];
          return;
        }
        const overlaps = activeCourses.filter(
          (x) => x.id !== dragged.id && courseSlotsOverlap(x, { day: targetDay, period: targetPeriod, spanPeriods: draggedSpan })
        );
        if (overlaps.length > 1) {
          propsRef.current.onToast?.('移動先の連続コマに複数の講義が重なっています');
          setTtDragState(null);
          ttCellRectsRef.current = [];
          return;
        }
        const occupant = overlaps[0] ?? null;
        if (occupant) {
          const occupantMoved = { day: dragged.day, period: dragged.period, spanPeriods: getCourseSpanPeriods(occupant) };
          const swapCollision = activeCourses.some(
            (x) =>
              x.id !== dragged.id &&
              x.id !== occupant.id &&
              (courseSlotsOverlap(x, occupantMoved) ||
                courseSlotsOverlap(occupantMoved, { day: targetDay, period: targetPeriod, spanPeriods: draggedSpan }))
          );
          if (swapCollision) {
            propsRef.current.onToast?.('連続コマが重なるため入れ替えできません');
            setTtDragState(null);
            ttCellRectsRef.current = [];
            return;
          }
        }

        void hapticLight();
        if (occupant && propsRef.current.onSwapCourses) {
          propsRef.current.onSwapCourses(
            dragged.id,
            { day: targetDay, period: targetPeriod },
            occupant.id,
            { day: dragged.day, period: dragged.period }
          );
        } else {
          propsRef.current.onUpdateCourse(dragged.id, { day: targetDay, period: targetPeriod });
          if (occupant) {
            propsRef.current.onUpdateCourse(occupant.id, { day: dragged.day, period: dragged.period });
          }
        }

        setTtDropBounceId(dragged.id);
        window.setTimeout(() => setTtDropBounceId(null), 420);
      }

      setTtDragState(null);
      ttCellRectsRef.current = [];
    };

    const cancelActiveDrag = () => {
      cancelPending();
      if (!ttDragRef.current) return;
      ttDragRef.current = null;
      ttCellRectsRef.current = [];
      setTtDragState(null);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) cancelActiveDrag();
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    window.addEventListener('blur', cancelActiveDrag);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelActiveDrag();
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      window.removeEventListener('blur', cancelActiveDrag);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const isTimetableDragging = ttDragState !== null;
  useEffect(() => {
    if (!isTimetableDragging) return;
    const preventDragScroll = (e: TouchEvent) => {
      if (ttDragRef.current && e.cancelable) e.preventDefault();
    };
    window.addEventListener('touchmove', preventDragScroll, { passive: false });
    return () => window.removeEventListener('touchmove', preventDragScroll);
  }, [isTimetableDragging]);

  const handleCoursePointerDown = (e: React.PointerEvent<HTMLButtonElement>, course: TimetableCourse) => {
    if (e.button !== 0 || ttDragRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const offsetX = startX - rect.left;
    const offsetY = startY - rect.top;

    ttPendingOriginRef.current = {
      course,
      startX,
      startY,
      offsetX,
      offsetY,
      cardW: rect.width,
      cardH: rect.height,
    };
    setTtPressCourseId(course.id);

    if (ttPendingTimerRef.current !== null) {
      window.clearTimeout(ttPendingTimerRef.current);
    }
    ttPendingTimerRef.current = window.setTimeout(() => {
      const origin = ttPendingOriginRef.current;
      if (!origin) return;
      ttPendingTimerRef.current = null;
      ttPendingOriginRef.current = null;
      setTtPressCourseId(null);

      // Snapshot grid cell bounding boxes once at drag activation
      const cells = ttGridRef.current?.querySelectorAll<HTMLElement>('[data-tt-cell="true"]') ?? [];
      ttCellRectsRef.current = Array.from(cells)
        .map((el) => ({
          day: Number(el.dataset.ttDay),
          period: Number(el.dataset.ttPeriod),
          rect: el.getBoundingClientRect(),
        }))
        .filter((item) => Number.isFinite(item.day) && Number.isFinite(item.period));


      setTtDragState({
        course: origin.course,
        clientX: origin.startX,
        clientY: origin.startY,
        offsetX: origin.offsetX,
        offsetY: origin.offsetY,
        cardW: origin.cardW,
        cardH: origin.cardH,
        hoverDay: origin.course.day,
        hoverPeriod: origin.course.period,
        overTrash: false,
      });
    }, 280);
  };

  const shareSheet = useExpandableSheet({ onClose: () => setShareOpen(false) });
  const courseSheet = useExpandableSheet({ onClose: () => setDetailCourseId(null) });
  const addSlotSheet = useExpandableSheet({ onClose: () => setAddSlot(null) });
  const toolsSheet = useExpandableSheet({ onClose: () => setToolsMenuOpen(false) });

  useEffect(() => {
    setExamTipsShowAll(false);
    setGradeTab('goal');
    if (pendingTutorialTabRef.current) {
      setDetailTab(pendingTutorialTabRef.current);
      pendingTutorialTabRef.current = null;
    } else {
      setDetailTab('manage');
    }
  }, [detailCourseId]);

  const detailCourseIdRef = useRef<string | null>(null);
  detailCourseIdRef.current = detailCourseId;
  const updateAttendanceRef = useRef(updateCourseAttendance);
  updateAttendanceRef.current = updateCourseAttendance;
  const prevTutorialStepRef = useRef<string | null>(null);

  useEffect(() => {
    const onSubaction = (ev: Event) => {
      const current = propsRef.current;
      if (!current.tutorialActive) return;
      const stepId = (ev as CustomEvent<{ stepId?: string }>).detail?.stepId ?? null;
      const enteredAttendance =
        stepId === 'timetable_attendance' && prevTutorialStepRef.current !== 'timetable_attendance';
      prevTutorialStepRef.current = stepId;
      if (enteredAttendance) {
        const list = current.plans[current.activePlan] ?? EMPTY_TIMETABLE;
        const targetCourse =
          (detailCourseIdRef.current
            ? list.find((c) => c.id === detailCourseIdRef.current)
            : undefined) ??
          list.find((c) => Boolean(findCatalogEntryForCourse(current.courseCatalog, c, current.uni))) ??
          list[0];
        if (targetCourse) {
          updateAttendanceRef.current?.(targetCourse, (prev) => ({
            ...prev,
            present: 0,
            late: 0,
            absent: 0,
          }));
        }
      }
    };
    window.addEventListener('komanavi-tutorial-subaction', onSubaction);
    return () => window.removeEventListener('komanavi-tutorial-subaction', onSubaction);
  }, []);

  useEffect(() => {
    const onRecover = (ev: Event) => {
      const current = propsRef.current;
      const detail = (ev as CustomEvent<{ stepId?: string; targetId?: string }>).detail;
      const stepId = detail?.stepId;
      const targetId = detail?.targetId;
      if (stepId === '__tutorial_end__') {
        setToolsMenuOpen(false);
        setImportOpen(false);
        setProfProfileName(null);
        setDetailCourseId(null);
        pendingTutorialTabRef.current = null;
        setDetailTab('manage');
        setArchiveOpen(false);
        setShareOpen(false);
        setGpaModalOpen(false);
        setAddSlot(null);
        return;
      }
      if (!current.tutorialActive) return;
      if (stepId === 'timetable_tools_import') {
        setToolsMenuOpen(true);
      } else if (stepId === 'timetable_course') {
        setToolsMenuOpen(false);
        setProfProfileName(null);
        setDetailCourseId(null);
        const list = current.plans[current.activePlan] ?? EMPTY_TIMETABLE;
        if (list.length === 0 && current.courseCatalog[0]) {
          const seed = current.courseCatalog[0];
          current.onAddCourse({
            day: seed.day,
            period: seed.period,
            name: seed.title,
            room: seed.room,
            prof: seed.professor,
            credits: seed.credits,
            colorIdx: pickDistinctDayColor(list, seed.day, [], { period: seed.period, seedKey: seed.title }),
            grade: 'A+',
            category: seed.category,
            courseCode: seed.courseCode,
            absences: 0,
            examInfo: seed.examInfo,
            reviews: seed.userReviews.map((r) => r.comment),
          });
        }
      } else if (
        stepId === 'timetable_attendance' ||
        stepId === 'past_exam_ai' ||
        stepId === 'my_ai_tutor' ||
        stepId === 'professor_pentagon'
      ) {
        setToolsMenuOpen(false);
        const targetTab: CourseDetailTab =
          targetId === 'tutorial-prof-profile-btn' || targetId === 'tutorial-prof-style-tag'
            ? 'reviews'
            : targetId === 'tutorial-past-exam-more' ||
                targetId === 'tutorial-ai-tutor-sample' ||
                targetId === 'tutorial-ai-tutor-run' ||
                stepId === 'my_ai_tutor' ||
                stepId === 'professor_pentagon'
              ? 'ai'
              : 'manage';
        if (targetId !== 'tutorial-prof-style-tag') {
          setProfProfileName(null);
        }
        pendingTutorialTabRef.current = targetTab;
        setDetailTab(targetTab);
        if (stepId === 'past_exam_ai') {
          setExamTipsShowAll(false);
        }
        const list = current.plans[current.activePlan] ?? EMPTY_TIMETABLE;
        const alreadyOpen = detailCourseIdRef.current
          ? list.find((c) => c.id === detailCourseIdRef.current)
          : undefined;
        const resolvedCourse =
          alreadyOpen ??
          list.find((c) => {
            const cat = findCatalogEntryForCourse(current.courseCatalog, c, current.uni);
            return Boolean(cat && cat.aiStudyTips.length > 4);
          }) ??
          list.find((c) => Boolean(findCatalogEntryForCourse(current.courseCatalog, c, current.uni))) ??
          list[0];
        if (resolvedCourse) {
          setDetailCourseId(resolvedCourse.id);
          if (stepId === 'timetable_attendance') {
            updateAttendanceRef.current?.(resolvedCourse, (prev) => ({ ...prev, present: 0, late: 0, absent: 0 }));
          }
          if (targetId === 'tutorial-prof-style-tag' && resolvedCourse.prof) {
            setProfProfileName(resolvedCourse.prof);
          }
        } else if (current.courseCatalog[0]) {
          const seed = current.courseCatalog[0];
          const courseId = current.onAddCourse({
            day: seed.day,
            period: seed.period,
            name: seed.title,
            room: seed.room,
            prof: seed.professor,
            credits: seed.credits,
            colorIdx: pickDistinctDayColor(list, seed.day, [], { period: seed.period, seedKey: seed.title }),
            grade: 'A+',
            category: seed.category,
            courseCode: seed.courseCode,
            absences: 0,
            examInfo: seed.examInfo,
            reviews: seed.userReviews.map((r) => r.comment),
          });
          setDetailCourseId(courseId);
          if (targetId === 'tutorial-prof-style-tag' && seed.professor) {
            setProfProfileName(seed.professor);
          }
        }
      }
    };
    window.addEventListener('komanavi-tutorial-recover', onRecover);
    return () => window.removeEventListener('komanavi-tutorial-recover', onRecover);
  }, []);

  useEffect(() => {
    setIsNativeApp(isNativeRuntime());
    setLastCalendarSync(readLastCalendarSyncState());
  }, []);

  const handleSyncTimetableToCalendar = async () => {
    if (isCalendarSyncing) return;
    setIsCalendarSyncing(true);
    try {
      const rawSem = getCurrentSemester();
      const semMatch = /^(\d{4})-(spring|fall)$/i.exec(rawSem);
      const activeSemesterLabel = semMatch
        ? `${semMatch[1]}${semMatch[2].toLowerCase() === 'spring' ? '春学期' : '秋学期'}`
        : rawSem;
      const result = await syncTimetableToDeviceCalendar({
        uni: props.uni,
        faculty: props.faculty,
        semester: activeSemesterLabel,
        planName: props.activePlan,
        courses,
        classHours,
      });
      if (result.lastSync) {
        setLastCalendarSync(result.lastSync);
      }
      setToolsMenuOpen(false);
      if (result.ok) {
        setCalendarSyncPopupResult(result);
      } else {
        props.onToast?.(result.message);
      }
    } finally {
      setIsCalendarSyncing(false);
    }
  };

  useOverlayLock(toolsMenuOpen, () => setToolsMenuOpen(false));
  useOverlayLock(importOpen, () => setImportOpen(false));
  useOverlayLock(gpaModalOpen, () => setGpaModalOpen(false));
  useOverlayLock(shareOpen, () => setShareOpen(false));
  useOverlayLock(Boolean(detailCourseId), () => setDetailCourseId(null));
  useOverlayLock(Boolean(addSlot), () => setAddSlot(null));
  useOverlayLock(apiKeyRequiredOpen, () => setApiKeyRequiredOpen(false));
  useOverlayLock(Boolean(calendarSyncPopupResult), () => setCalendarSyncPopupResult(null));

  const courses = props.plans[props.activePlan] ?? EMPTY_TIMETABLE;
  const displayColorById = useMemo(() => resolveDisplayColorMap(courses), [courses]);
  const resolveCourseColorIdx = useCallback(
    (course: TimetableCourse) => displayColorById.get(course.id) ?? normalizeTimetableColorIdx(course.colorIdx),
    [displayColorById]
  );
  const preferredCampus = resolveCampusForFaculty(props.uni, props.faculty, undefined, props.year);
  const campusTravelConflicts = useMemo(
    () => findCampusTravelConflicts(courses.map((course) => ({
      day: course.day,
      period: course.period,
      spanPeriods: course.spanPeriods,
      campus: course.campus,
      title: course.name,
    }))),
    [courses]
  );
  const [planMenuOpen, setPlanMenuOpen] = useState(false);
  useDismissOnOutside(planMenuOpen, () => setPlanMenuOpen(false), {
    ignoreSelectors: ['[data-plan-picker]'],
    dismissOnEscape: false,
    dismissOnScroll: true,
  });
  useOverlayLock(planMenuOpen, () => setPlanMenuOpen(false));
  const scaleSpec = GPA_SCALES[props.graduationSettings.gpaScale];
  const { totalCredits, gpa } = useMemo(() => {
    let creditsSum = 0;
    let gpaCreditDenom = 0;
    let weightedSum = 0;
    for (const c of courses) {
      const cr = Number(c.credits) || 2;
      creditsSum += cr;
      const pts = getGradePoints(getEffectiveCourseGrade(c), props.graduationSettings.gpaScale, c.passFail);
      if (pts !== null) {
        gpaCreditDenom += cr;
        weightedSum += cr * pts;
      }
    }
    return {
      totalCredits: creditsSum,
      gpa: gpaCreditDenom > 0 ? (weightedSum / gpaCreditDenom).toFixed(2) : '0.00',
    };
  }, [courses, props.graduationSettings.gpaScale]);
  const uniMeta = getUniversityMeta(props.uni);
  const classHours = useMemo(() => getClassHours(props.uni, props.faculty), [props.uni, props.faculty]);
  const displayPeriods = useMemo(() => {
    const count = computeVisiblePeriodCount(courses);
    return Array.from({ length: count }, (_, idx) => {
      const num = idx + 1;
      const fallback = PERIODS[idx]?.time ?? FALLBACK_PERIOD_START_TIMES[num] ?? '';
      return { num, time: classHours?.[num - 1]?.[0] ?? fallback };
    });
  }, [classHours, courses]);
  const [capOverflowPopupOpen, setCapOverflowPopupOpen] = useState(false);
  const lastCapAlertKeyRef = useRef<string>('');
  useOverlayLock(capOverflowPopupOpen, () => setCapOverflowPopupOpen(false));
  const studentCapSpec = getSemesterCapForStudent(props.uni, props.faculty, props.year);
  const representativeCap = studentCapSpec.capLimit || getDefaultCapForUniversity(props.uni);
  const effectiveCapLimit = props.graduationSettings.capLimit || representativeCap;
  const capOverflowCredits = Math.max(0, totalCredits - effectiveCapLimit);

  useEffect(() => {
    if (capOverflowCredits <= 0) {
      lastCapAlertKeyRef.current = '';
      setCapOverflowPopupOpen(false);
      return;
    }
    if (props.tutorialActive) return;
    const alertKey = `${props.activePlan}:${totalCredits}:${effectiveCapLimit}`;
    if (lastCapAlertKeyRef.current !== alertKey) {
      lastCapAlertKeyRef.current = alertKey;
      setCapOverflowPopupOpen(true);
    }
  }, [capOverflowCredits, props.activePlan, props.tutorialActive, totalCredits, effectiveCapLimit]);
  const activeCourse = detailCourseId ? courses.find((c) => c.id === detailCourseId) ?? null : null;
  const liveNowMs = useChatClockTick(15_000);
  const liveNowDate = useMemo(() => new Date(liveNowMs), [liveNowMs]);

  // Compute genuine real-time JST status ("授業中" / "次の授業") for HUD, grid highlights, and widgets
  const liveTimetableStatus = useMemo(
    () =>
      resolveLiveTimetableStatus({
        courses,
        classHours,
        nowMs: liveNowMs,
        totalPeriods: displayPeriods.length,
      }),
    [courses, classHours, liveNowMs, displayPeriods.length]
  );
  const nextHudCourse = liveTimetableStatus.course;
  const nextHudSchedule = nextHudCourse
    ? `${DAYS[nextHudCourse.day] ?? '土'}${formatCoursePeriodLabel(nextHudCourse)}${
        liveTimetableStatus.window
          ? ` (${liveTimetableStatus.mode === 'in_progress'
              ? `${liveTimetableStatus.window.startLabel}~${liveTimetableStatus.window.endLabel}`
              : liveTimetableStatus.window.startLabel})`
          : ''
      }${cleanRoomLabel(nextHudCourse.room) ? ` · ${cleanRoomLabel(nextHudCourse.room)}` : ''}`
    : '';

  const [courseCrowdSummaries, setCourseCrowdSummaries] = useState<CourseCancelCrowdSummaryRow[]>([]);
  const [crowdReportDetail, setCrowdReportDetail] = useState('');
  const [crowdReportSubmitting, setCrowdReportSubmitting] = useState(false);

  const refreshCourseCrowdSummaries = useCallback(async () => {
    const rows = await fetchCourseCancelCrowdSummaries(props.uni);
    setCourseCrowdSummaries(rows);
  }, [props.uni]);

  useEffect(() => {
    void refreshCourseCrowdSummaries();
  }, [refreshCourseCrowdSummaries]);

  const { externalOpenCourseTarget, onClearExternalOpenCourseTarget } = props;
  useEffect(() => {
    if (!externalOpenCourseTarget) return;
    const rawName = (externalOpenCourseTarget.courseName ?? '').trim();
    const normTarget = normalizeCourseCrowdTitle(rawName);
    const matched =
      (rawName
        ? courses.find((c) => c.name === rawName) ??
          courses.find((c) => {
            const normCourse = normalizeCourseCrowdTitle(c.name);
            return (
              normTarget.length >= 2 &&
              (normCourse.includes(normTarget) || normTarget.includes(normCourse))
            );
          })
        : null) ??
      nextHudCourse ??
      courses[0] ??
      null;
    if (matched) {
      setToolsMenuOpen(false);
      setImportOpen(false);
      setAddSlot(null);
      setArchiveOpen(false);
      setShareOpen(false);
      setGpaModalOpen(false);
      setDetailCourseId(matched.id);
    }
    onClearExternalOpenCourseTarget?.();
  }, [externalOpenCourseTarget, courses, nextHudCourse, onClearExternalOpenCourseTarget]);

  const handleSubmitCourseCrowdReport = useCallback(
    async (reportType: CourseCancelReportType) => {
      if (!activeCourse || crowdReportSubmitting) return;
      setCrowdReportSubmitting(true);
      try {
        const res = await submitCourseCancelReport({
          uniOrId: props.uni,
          userId: props.userId,
          courseTitle: activeCourse.name,
          dayOfWeek: activeCourse.day,
          period: activeCourse.period,
          reportType,
          detail: crowdReportDetail,
        });
        if (!res.ok) {
          props.onToast?.(res.error || '報告を送信できませんでした');
          return;
        }
        setCrowdReportDetail('');
        await refreshCourseCrowdSummaries();
        props.onToast?.(`${formatCourseReportLabel(reportType)}として共有しました（他の学生にも表示されます）`);
      } finally {
        setCrowdReportSubmitting(false);
      }
    },
    [activeCourse, crowdReportDetail, crowdReportSubmitting, props, refreshCourseCrowdSummaries]
  );

  useEffect(() => {
    setAddSlotQuery('');
    setNewSpanPeriods(1);
    setAddSlotFacultyScope(studentFaculty ? 'my_faculty' : 'all');
  }, [addSlot, studentFaculty]);

  const ritsumeiMockCodeSet = useMemo(
    () => new Set(RITSUMEI_SYLLABUS.map((s) => s.courseCode)),
    []
  );

  const syllabusList = useMemo(() => {
    const raw =
      props.syllabusCourses && props.syllabusCourses.length > 0
        ? props.syllabusCourses
        : IS_DEMO_SEED_ENABLED && props.uni === '立命館大学'
          ? RITSUMEI_SYLLABUS
          : [];
    if (props.uni === '立命館大学') return raw;
    return raw.filter((s) => !ritsumeiMockCodeSet.has(s.courseCode));
  }, [props.syllabusCourses, props.uni, ritsumeiMockCodeSet]);

  const addSlotCandidates = useMemo(() => {
    if (!addSlot) return [];
    type CandidateItem = SyllabusCourseEntry & {
      facultyName?: string;
      category?: string;
      overallRating: number;
      easinessRating: number;
      reviewCount: number;
    };
    const byCode = new Map<string, CandidateItem>();
    const ownCatalog = props.courseCatalog.filter((c) => c.universityName === props.uni);
    for (const c of ownCatalog) {
      byCode.set(c.courseCode, {
        courseCode: c.courseCode,
        day: c.day,
        period: c.period,
        campus: (c.campus || c.campusName || '').replace(/キャンパス$/, ''),
        facultyName: resolveCourseFacultyName(c),
        category: c.category,
        title: c.title,
        room: cleanRoomLabel(c.room) || '未定',
        professor: c.professor,
        credits: c.credits,
        evalBreakdown: c.evalBreakdown,
        examInfo: c.examInfo,
        tags: c.tags,
        summary: c.summary,
        sampleReview: c.sampleReview,
        overallRating: c.overallRating,
        easinessRating: c.easinessRating,
        reviewCount: c.userReviews.length,
      });
    }
    for (const s of syllabusList) {
      if (byCode.has(s.courseCode)) continue;
      byCode.set(s.courseCode, {
        ...s,
        facultyName: resolveCourseFacultyName(s),
        overallRating: IS_DEMO_SEED_ENABLED ? 4.2 : 0,
        easinessRating: IS_DEMO_SEED_ENABLED ? 4.0 : 0,
        reviewCount: IS_DEMO_SEED_ENABLED && s.sampleReview ? 1 : 0,
      });
    }

    const all = Array.from(byCode.values());
    const facultyFiltered =
      addSlotFacultyScope === 'my_faculty' && studentFaculty
        ? all.filter((item) => matchesStudentFaculty(item.facultyName, item.category, studentFaculty))
        : all;
    const pool =
      addSlotFacultyScope === 'my_faculty' && studentFaculty && facultyFiltered.length === 0 && !addSlotQuery.trim()
        ? all
        : facultyFiltered;

    const q = addSlotQuery.trim();
    const matched = q
      ? pool.filter((item) =>
          courseMatchesSearchQuery(
            [item.title, item.professor, item.courseCode, item.room, item.campus, item.facultyName ?? '', ...item.tags],
            q
          )
        )
      : pool;

    matched.sort((a, b) => {
      const aExact = a.day === addSlot.day && a.period === addSlot.period ? 1 : 0;
      const bExact = b.day === addSlot.day && b.period === addSlot.period ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return b.overallRating - a.overallRating;
    });

    return q ? matched.slice(0, 30) : matched.slice(0, 12);
  }, [addSlot, addSlotFacultyScope, addSlotQuery, props.courseCatalog, props.uni, studentFaculty, syllabusList]);

  useEffect(() => {
    prewarmViralCardAssets();
  }, []);

  useEffect(() => {
    if (!shareOpen) {
      setSharePreviewUrl(null);
      return;
    }
    if (!shareCanvasEl) return;
    let cancelled = false;
    const drawShareCanvas = async () => {
      const [logoImg, templateImg] = await Promise.all([
        loadBrandLogoImage(),
        loadSketchTemplateImage(),
        ensureUiFontsReady(`${props.uni || uniMeta.shortName || ''}マイ時間割試算GPA${gpa}`),
      ]);
      if (cancelled) return;

      const dataUrl = renderEditorialIphoneScene({
        targetCanvas: shareCanvasEl,
        universityName: props.uni || uniMeta.shortName || 'キャンパス',
        planBadge: `PLAN ${props.activePlan}`,
        logoImg,
        templateImg,
        renderPhoneScreen: (ctx, scr) => {
          const { contentY, contentH, uiFont } = scr;
          drawEditorialPhoneHeader(ctx, scr, 'マイ時間割', `試算GPA ${gpa} / ${scaleSpec.max.toFixed(1)}`);

          // Full Timetable Grid (1~6限 default, expanding automatically if 7+限 exists)
          const visiblePeriods = displayPeriods;
          const gx = scr.screenInnerLeft + 6;
          const gy = contentY;
          const gw = scr.screenInnerRight - scr.screenInnerLeft - 12;
          const gh = contentH;
          const leftW = gw * 0.072;
          const colW = (gw - leftW) / 5;
          const headH = gh * 0.064;
          const rowH = (gh - headH) / Math.max(6, visiblePeriods.length);

          ctx.fillStyle = '#F9FAFB';
          drawRoundedRect(ctx, gx, gy, gw, gh, 24);
          ctx.fill();
          ctx.save();
          ctx.clip();
          drawEditorialScreenGrain(ctx, scr.canvasW, scr.canvasH);
          ctx.restore();
          ctx.strokeStyle = '#D1D6DB';
          ctx.lineWidth = 2;
          ctx.stroke();

          // Day Header Row
          DAYS.forEach((d, i) => {
            const cx = gx + leftW + i * colW;
            ctx.fillStyle = '#191F28';
            ctx.font = `700 27px ${uiFont}`;
            ctx.textAlign = 'center';
            ctx.fillText(d, cx + colW / 2, gy + headH * 0.7);
            ctx.textAlign = 'left';

            ctx.strokeStyle = '#F2F4F6';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(cx, gy);
            ctx.lineTo(cx, gy + gh);
            ctx.stroke();
          });

          // Header horizontal divider
          ctx.strokeStyle = '#E5E8EB';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(gx, gy + headH);
          ctx.lineTo(gx + gw, gy + headH);
          ctx.stroke();

          visiblePeriods.forEach((p, r) => {
            const ry = gy + headH + r * rowH;
            if (r > 0) {
              ctx.strokeStyle = '#F2F4F6';
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.moveTo(gx, ry);
              ctx.lineTo(gx + gw, ry);
              ctx.stroke();
            }

            // Period column
            ctx.fillStyle = '#191F28';
            ctx.font = `700 28px ${uiFont}`;
            ctx.textAlign = 'center';
            ctx.fillText(String(p.num), gx + leftW / 2, ry + rowH * 0.5);
            ctx.fillStyle = '#6B7684';
            ctx.font = `600 13px ${uiFont}`;
            ctx.fillText(p.time, gx + leftW / 2, ry + rowH * 0.66);
            ctx.textAlign = 'left';

            DAYS.forEach((_, cIdx) => {
              const cx = gx + leftW + cIdx * colW;
              const hit = findCourseCoveringSlot(courses, cIdx, p.num);
              if (hit && !hit.isAnchor) {
                return;
              }
              const course = hit?.course;
              if (course) {
                const spanRows = Math.min(getCourseSpanPeriods(course), Math.max(1, visiblePeriods.length - r));
                const col = getTimetableColorSpec(resolveCourseColorIdx(course));
                const tileX = cx + 2.5;
                const tileY = ry + 3.5;
                const tileW = colW - 5;
                const tileH = rowH * spanRows - 7;

                ctx.fillStyle = col.bg;
                drawRoundedRect(ctx, tileX, tileY, tileW, tileH, 16);
                ctx.fill();

                // Title: fixed crisp 21px font left-aligned cleanly inside wide cell width
                const textCenterX = tileX + tileW / 2;
                const titleX = tileX + 11;
                const titleMaxW = tileW - 14;
                const room = course.room?.trim();
                const badgeHeight = 18;
                const badgeY = tileY + tileH - badgeHeight - 5;
                const fontSize = 21;
                const maxLinesLimit = spanRows > 1 ? 6 : 3;
                ctx.font = `700 ${fontSize}px ${uiFont}`;
                const lines = wrapSmartCanvasLines(ctx, course.name, titleMaxW, maxLinesLimit, {
                  keepKanaWeight: true,
                });

                const lineGap = Math.round(fontSize * 1.14);
                const areaTop = tileY + 5;
                const areaBottom = room ? badgeY - 3 : tileY + tileH - 5;
                const textBlockH = fontSize + Math.max(0, lines.length - 1) * lineGap;
                const firstBaselineY = Math.round(
                  areaTop + Math.max(0, (areaBottom - areaTop - textBlockH) / 2) + fontSize * 0.86
                );

                ctx.fillStyle = col.ink;
                ctx.font = `700 ${fontSize}px ${uiFont}`;
                ctx.save();
                ctx.textAlign = 'left';
                lines.forEach((line, lIdx) => {
                  fillEditorialText(ctx, line, titleX, firstBaselineY + lIdx * lineGap, {
                    maxWidth: titleMaxW,
                    keepKanaWeight: true,
                  });
                });

                if (room) {
                  ctx.textAlign = 'center';
                  ctx.font = `700 14px ${uiFont}`;
                  const horizontalPadding = 6;
                  const maxBadgeWidth = tileW - 22;
                  const roomLabel = fitTextWithEllipsis(ctx, room, maxBadgeWidth - horizontalPadding * 2);
                  const badgeWidth = Math.min(maxBadgeWidth, measureEditorialTextWidth(ctx, roomLabel) + horizontalPadding * 2);
                  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
                  drawRoundedRect(ctx, textCenterX - badgeWidth / 2, badgeY, badgeWidth, badgeHeight, badgeHeight / 2);
                  ctx.fill();
                  ctx.fillStyle = '#4E5968';
                  ctx.textBaseline = 'middle';
                  fillEditorialText(ctx, roomLabel, textCenterX, badgeY + badgeHeight / 2, {
                    keepKanaWeight: true,
                  });
                }
                ctx.restore();
              } else {
                ctx.fillStyle = '#D1D6DB';
                ctx.font = `700 22px ${uiFont}`;
                ctx.textAlign = 'center';
                ctx.fillText('·', cx + colW / 2, ry + rowH / 2 + 6);
                ctx.textAlign = 'left';
              }
            });
          });
        },
      });

      setSharePreviewUrl(dataUrl);
    };
    void drawShareCanvas();
    return () => {
      cancelled = true;
    };
  }, [shareOpen, shareCanvasEl, props.activePlan, props.uni, uniMeta.shortName, props.faculty, scaleSpec.max, courses, gpa, totalCredits, effectiveCapLimit, displayPeriods, resolveCourseColorIdx]);

  const buildTimetableShareSpec = () =>
    buildViralCardSpec({
      loopId: 'timetable_card',
      universityName: props.uni,
      title: `マイ時間割 Plan ${props.activePlan}`,
      subtitle: `${courses.length}科目履修`,
      metrics: [
        { label: '試算GPA', value: gpa },
        { label: '履修単位', value: `${totalCredits}/${effectiveCapLimit}単位` },
      ],
      highlightColors: courses.slice(0, 3).map((c) => getTimetableColorSpec(resolveCourseColorIdx(c))),
      highlights: courses.slice(0, 3).map((c) => c.name),
    });

  // Synchronous click handlers preserve User Gesture Activation on Samsung Internet & iOS Safari
  const handleDownloadShareImage = () => {
    const filename = `komanavi-timetable-plan-${props.activePlan}.png`;
    if (isIosDevice() && sharePreviewUrl) {
      const outcome = saveOrShareViralCardSync(buildTimetableShareSpec(), sharePreviewUrl, 'share');
      if (outcome === 'shared') {
        return;
      }
    }

    const ok = sharePreviewUrl
      ? saveDataUrlPngSync(sharePreviewUrl, filename)
      : shareCanvasEl
        ? saveCanvasAsPngSync(shareCanvasEl, filename).ok
        : false;
    if (ok) {
      props.onToast?.('画像を保存しました');
    } else {
      props.onToast?.('画像を長押しして「画像を保存」をお試しください');
    }
  };

  const handleShareTimetableSheet = () => {
    const readyUrl =
      sharePreviewUrl ??
      (() => {
        try {
          return shareCanvasEl?.toDataURL('image/png', 1.0) ?? null;
        } catch {
          return null;
        }
      })();
    const outcome = saveOrShareViralCardSync(buildTimetableShareSpec(), readyUrl, 'share');
    if (outcome !== 'shared' && outcome !== 'downloaded') {
      props.onToast?.('共有できない場合は「PNGとして保存」をお使いください');
    }
  };

  const handlePickSyllabus = (entry: SyllabusCourseEntry) => {
    if (!addSlot) return;
    void hapticLight();
    const distinctColor = pickDistinctDayColor(courses, addSlot.day, [], {
      period: addSlot.period,
      seedKey: entry.title,
    });
    const { maxAbsences } = inferCourseMaxAbsences({
      evalBreakdown: entry.evalBreakdown,
      examInfo: entry.examInfo,
      reviews: entry.sampleReview ? [entry.sampleReview] : [],
      tags: entry.tags,
    });
    props.onAddCourse({
      day: addSlot.day,
      period: addSlot.period,
      name: entry.title,
      room: cleanRoomLabel(entry.room) || '未定',
      prof: entry.professor,
      credits: entry.credits,
      colorIdx: distinctColor,
      grade: 'A+',
      courseCode: entry.courseCode,
      absences: 0,
      maxAbsences,
      examInfo: entry.examInfo,
      reviews: [],
    });
    setAddSlot(null);
  };

  const linkedCatalog = activeCourse
    ? findCatalogEntryForCourse(props.courseCatalog, activeCourse, props.uni)
    : null;

  const activeCourseCacheKey = activeCourse
    ? buildCourseAiCacheKey(
        linkedCatalog?.universityName || props.uni,
        linkedCatalog?.courseCode ?? activeCourse.courseCode ?? activeCourse.name
      )
    : '';

  const resolvedExamTips: string[] = useMemo(() => {
    if (!activeCourse) return [];
    const localHit = localCourseTipsMap[activeCourseCacheKey];
    if (localHit && localHit.tips.length >= 8) return localHit.tips;
    if (linkedCatalog && linkedCatalog.aiStudyTips.length >= 8) return linkedCatalog.aiStudyTips;
    const savedMap = loadSavedCourseAiTipsCache();
    const cached = savedMap[activeCourseCacheKey];
    if (cached && Array.isArray(cached.aiStudyTips) && cached.aiStudyTips.length >= 8) {
      return cached.aiStudyTips;
    }
    const baseTips = linkedCatalog?.aiStudyTips ?? localHit?.tips ?? [];
    if (props.tutorialActive && baseTips.length < 8) {
      const evalHint = (activeCourse.examInfo || '').trim() || '定期試験・出席・平常点の総合評価';
      const profHint = activeCourse.prof ? `${activeCourse.prof}先生の` : '';
      const fallbackTips = [
        `【出題形式・全体傾向】${activeCourse.name}では${evalHint}をベースに、講義内の基本概念と論点の理解が問われます。`,
        `【評価配分・重点領域】${profHint}配布レジュメの太字語句と授業中に強調された例題を中心に復習すると得点に直結します。`,
        '【頻出論点①】前半第1〜6回の基礎理論と定義の正確な説明が小問・選択問題で頻出です。',
        '【頻出論点②】後半第7〜14回の応用ケース・比較問題が配点の高い記述設問になりやすい傾向です。',
        '【持ち込み・解答形式】持ち込み規定は試験前週の告知で最終確認し、定義語と結論を先に書く構成を徹底しましょう。',
        '【時間配分のコツ】基礎小問を前半20分で確実に処理し、記述・応用問題へ後半の時間を残すのが安定します。',
        '【直前チェックリスト】小テスト・課題の復習ポイントと典型パターンを1枚にまとめて見直しましょう。',
        '【高評価の取り方】出席回数の確保と課題期限厳守を徹底したうえで、典型問題を確実に得点するのが最短ルートです。',
      ];
      return [...baseTips, ...fallbackTips.slice(baseTips.length)].slice(0, 8);
    }
    return baseTips;
  }, [activeCourse, activeCourseCacheKey, linkedCatalog, localCourseTipsMap, props.tutorialActive]);

  const resolvedTipsNotice =
    localCourseTipsMap[activeCourseCacheKey]?.notice ??
    linkedCatalog?.copyrightSafeNotice ??
    '公開シラバス＋AI構造化要約 · 著作物転載なし';

  const resolvedByokGeminiKey = useMemo(() => {
    if (isGeminiByokKeyLike(props.byokGeminiKey)) return props.byokGeminiKey!.trim();
    return readLocalByokGeminiKey();
  }, [props.byokGeminiKey]);

  const resolvedExamQualityTier: QualityTier = useMemo(() => {
    if (!activeCourse) return 'standard';
    const localHit = localCourseTipsMap[activeCourseCacheKey];
    if (localHit?.qualityTier) return localHit.qualityTier;
    if (localHit?.modelName) return classifyQualityTier(localHit.modelName);
    if (linkedCatalog?.aiQualityTier) return linkedCatalog.aiQualityTier;
    if (linkedCatalog?.aiModelUsed) return classifyQualityTier(linkedCatalog.aiModelUsed);
    const saved = loadSavedCourseAiTipsCache()[activeCourseCacheKey];
    if (saved?.qualityTier) return saved.qualityTier;
    if (saved?.modelName) return classifyQualityTier(saved.modelName);
    return 'standard';
  }, [activeCourse, activeCourseCacheKey, linkedCatalog, localCourseTipsMap]);

  useEffect(() => {
    setExamTipsError(null);
  }, [activeCourse?.id]);

  const handleRefreshLinkedExamTips = async (
    options: boolean | { forceRefresh?: boolean; upgrade?: boolean } = true
  ) => {
    const forceRefresh = typeof options === 'boolean' ? options : Boolean(options.forceRefresh);
    const upgrade = typeof options === 'boolean' ? false : Boolean(options.upgrade);
    if (!activeCourse || examTipsRefreshing) return;
    setExamTipsRefreshing(true);
    setExamTipsError(null);
    const codeKey = linkedCatalog?.courseCode ?? activeCourse.courseCode ?? activeCourse.name;
    const targetCacheKey = buildCourseAiCacheKey(linkedCatalog?.universityName || props.uni, codeKey);
    const res = await generateAndPublishCourseTips({
      courseId: linkedCatalog?.id,
      universityId: linkedCatalog?.universityId ?? getUniversityId(props.uni),
      courseCode: codeKey,
      forceRefresh,
      upgrade,
      universityName: linkedCatalog?.universityName || props.uni,
      courseTitle: linkedCatalog?.title ?? activeCourse.name,
      professor: linkedCatalog?.professor ?? activeCourse.prof,
      evalBreakdown: linkedCatalog?.evalBreakdown ?? activeCourse.examInfo,
      examInfo: linkedCatalog?.examInfo ?? activeCourse.examInfo,
      attendancePolicy: linkedCatalog?.attendancePolicy,
      tags: linkedCatalog?.tags,
      summaryJp: linkedCatalog?.summary.jp,
      userProvider: props.byokAiProvider,
      userApiKey: resolvedByokGeminiKey || props.byokGeminiKey,
    });
    if (
      res.errorCode === 'BYOK_INVALID_KEY' ||
      res.errorCode === 'BYOK_QUOTA_EXCEEDED' ||
      res.errorCode === 'DAILY_LIMIT_EXCEEDED' ||
      (upgrade && res.error)
    ) {
      const errMsg = res.error ?? 'AI分析に失敗しました。';
      setExamTipsError({ code: res.errorCode, message: errMsg });
      props.onToast?.(errMsg);
      setExamTipsRefreshing(false);
      return;
    }
    const resolvedTier = res.qualityTier ?? classifyQualityTier(res.modelName);
    setLocalCourseTipsMap((prev) => ({
      ...prev,
      [targetCacheKey]: {
        tips: res.tips,
        notice: res.attribution,
        qualityTier: resolvedTier,
        modelName: res.modelName,
      },
    }));
    props.onUpdateCourseTips?.(codeKey, res.tips, res.attribution, {
      summaryJp: res.summaryJp,
      tags: res.tags,
      sampleReview: res.sampleReview,
      modelName: res.modelName,
      qualityTier: resolvedTier,
      billingSource: res.billingSource,
    });
    setExamTipsRefreshing(false);
  };

  useEffect(() => {
    if (!activeCourse || detailTab !== 'ai' || resolvedExamTips.length >= 8 || examTipsRefreshing) return;
    void handleRefreshLinkedExamTips(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCourse?.id, activeCourseCacheKey, detailTab]);

  const summaryCourseTitle = linkedCatalog?.title ?? activeCourse?.name;
  const summaryProfessor = linkedCatalog?.professor ?? activeCourse?.prof;
  const summaryCourseCode = activeCourse ? linkedCatalog?.courseCode ?? activeCourse.courseCode ?? activeCourse.name : null;
  const summaryReviews = linkedCatalog?.userReviews;
  useEffect(() => {
    setInlineReviewSummary(null);
    if (summaryCourseCode === null || props.tutorialActive) {
      setCollectiveSignal(null);
      return;
    }
    let cancelled = false;
    setCollectiveSignal(getAggregatedCourseExamSignals(props.uni, summaryCourseCode));
    void fetchRemoteCourseExamSignals(props.uni, summaryCourseCode).then((agg) => {
      if (!cancelled) setCollectiveSignal(agg);
    });
    if (!summaryCourseTitle || !summaryReviews?.length) {
      return () => {
        cancelled = true;
      };
    }
    void generateInlineStudentReviewSummary({
      courseTitle: summaryCourseTitle,
      professor: summaryProfessor ?? '',
      reviews: summaryReviews,
      byokProvider: props.byokAiProvider,
      byokApiKey: props.byokGeminiKey,
    }).then((res) => {
      if (!cancelled) setInlineReviewSummary(res);
    });
    return () => {
      cancelled = true;
    };
  }, [
    summaryCourseTitle,
    summaryProfessor,
    summaryCourseCode,
    summaryReviews,
    props.uni,
    props.byokAiProvider,
    props.byokGeminiKey,
    props.tutorialActive,
  ]);

  const getActiveByokKey = () =>
    props.byokGeminiKey?.trim() ||
    (typeof window !== 'undefined' ? localStorage.getItem('komanavi_byok_api_key')?.trim() ?? '' : '');

  const requestClearAllCourses = () => {
    if (clearingAll || courses.length === 0) return;
    setPendingConfirm({
      title: `Plan ${props.activePlan} の講義をすべて削除しますか？`,
      message: `登録中の${courses.length}科目をすべて削除します（他のプランは残ります）。元に戻せません。`,
      confirmLabel: 'すべて削除する',
      danger: true,
      onConfirm: () => {
        setPendingConfirm(null);
        void (async () => {
          setClearingAll(true);
          try {
            const cleared = await props.onImportCourses([]);
            if (cleared) {
              setDetailCourseId(null);
              setAddSlot(null);
            } else {
              props.onToast?.('一括削除できませんでした。もう一度試してください');
            }
          } finally {
            setClearingAll(false);
          }
        })();
      },
    });
  };

  const firstTutorialCourseId =
    courses.reduce<TimetableCourse | null>((best, cur) => {
      if (!best) return cur;
      return cur.day < best.day || (cur.day === best.day && cur.period < best.period) ? cur : best;
    }, null)?.id ?? null;

  return (
    <div className="h-full overflow-y-auto no-scrollbar flex flex-col bg-[var(--kn-surface)]">
      <AppHeader
        variant="canvas"
        className="max-[359px]:!px-2.5 max-[359px]:!gap-1"
        left={
          <div data-plan-picker className="relative min-w-0">
            <button type="button" aria-expanded={planMenuOpen}
              className="kn-press min-h-[44px] max-w-full flex items-center gap-1 whitespace-nowrap text-[14px] font-bold tracking-tight"
              onClick={() => setPlanMenuOpen(!planMenuOpen)}>
              <span className="kn-chapter-title shrink-0 inline-flex h-7 items-center !leading-none">時間割</span>
              <span className="inline-flex h-7 min-w-0 items-center leading-none">
                <span className="hidden min-[380px]:inline mr-1">·</span>
                <span className="truncate">Plan {props.activePlan}</span>
              </span>
              <CampusIcon name="chevronDown" className="w-3.5 h-3.5 shrink-0" />
            </button>
            {planMenuOpen && (
                <div className="absolute top-full left-0 w-44 rounded-2xl bg-[var(--kn-surface)] p-1.5 shadow-lg">
                  {enabledPlans.map((plan) => (
                    <button key={plan} type="button" aria-pressed={props.activePlan === plan}
                      className="kn-press w-full text-left rounded-xl px-3 min-h-[44px] text-[14px] font-bold aria-pressed:bg-brand-soft aria-pressed:text-ink-primary"
                      onClick={() => { setPlanMenuOpen(false); props.onSelectPlan(plan); }}>
                      Plan {plan}
                    </button>
                  ))}
                  {enabledPlans.length < 3 && (
                    <button type="button" className="kn-press w-full text-left px-3 min-h-[44px] text-[13px] font-bold text-[var(--kn-brand)]"
                      onClick={() => {
                        setPlanMenuOpen(false);
                        setEnabledPlans(['A', 'B', 'C']);
                        props.onSelectPlan('C');
                      }}>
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
              onClick={() => setTaskOverviewOpen(true)}
              className="min-h-[44px] min-w-[40px] px-1 min-[380px]:px-2.5 py-1.5 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1 transition-colors kn-press"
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
              aria-label="講義検索"
              onClick={() => props.onOpenCourseSearch()}
            >
              <CampusIcon name="search" className="w-3.5 h-3.5" />
              <span>講義検索</span>
            </HeaderPill>
            <button
              type="button"
              data-tutorial-target="tutorial-timetable-import"
              aria-label="時間割の管理・取込メニュー"
              onClick={() => setToolsMenuOpen(true)}
              className="min-h-[44px] px-1 kn-control text-[var(--kn-text-primary)] text-[12px] font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-0.5 transition-colors kn-press"
            >
              <span className="hidden min-[360px]:inline">管理</span>
              <CampusIcon name="chevronDown" className="w-3.5 h-3.5 text-[var(--kn-text-secondary)] max-[359px]:!hidden" />
              <span aria-hidden="true" className="text-[17px] min-[360px]:hidden">•••</span>
            </button>
          </>
        }
      />

      {props.accountRoleMode === 'obog' && (
        <div className="mx-3.5 mt-1.5 px-3.5 py-2.5 rounded-2xl bg-[var(--kn-surface-subtle)] flex items-center justify-between gap-2 text-[12px]">
          <span className="font-bold text-[var(--kn-text-primary)] inline-flex items-center gap-1.5">
            <AppIcon name="gradCap" className="w-3.5 h-3.5 text-[var(--kn-text-primary)]" />
            <span>OB/OG 履歴ビュー</span>
          </span>
          <span className="text-[var(--kn-text-secondary)] truncate">過去の履修一覧</span>
        </div>
      )}

      {campusTravelConflicts.length > 0 && (
        <div className="mx-3.5 mt-1.5 rounded-xl bg-[#FFF9E7] px-3 py-2 text-[11px] font-semibold text-[#333D4B]">
          キャンパス間の移動時間に注意（例: {campusTravelConflicts[0].fromCampus} → {campusTravelConflicts[0].toCampus}）
        </div>
      )}

      <div className="bg-[var(--kn-bg)] px-3.5 pb-2 space-y-1.5 shrink-0">
        <button
          type="button"
          disabled={!nextHudCourse}
          onClick={() => {
            if (!nextHudCourse) return;
            setAiOutput(null);
            setAiPrompt('');
            setDetailCourseId(nextHudCourse.id);
          }}
          className={`${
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
            onClick={() => setGpaModalOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setGpaModalOpen(true);
              }
            }}
            className={`kn-toss-credit-card ${capOverflowCredits > 0 ? 'kn-toss-credit-card-warn' : ''} min-h-[54px] flex-1 min-w-0 rounded-[20px] px-4 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer kn-press`}
          >
            <div className="flex-1 min-w-0 flex items-center gap-3.5">
              <div className="flex-1 min-w-0">
                <div className="text-[11px] font-semibold text-white/80 leading-none">予想GPA</div>
                <div className="mt-1 flex items-baseline gap-1 whitespace-nowrap">
                  <span className="font-extrabold text-[18px] leading-none tracking-[-0.02em] tabular-nums text-white">{gpa}</span>
                  <span className="text-[11px] font-medium text-white/75">/{scaleSpec.max.toFixed(1)}</span>
                </div>
              </div>
              <span className="h-7 w-px bg-white/25 shrink-0" aria-hidden="true" />
              <div className="flex-[1.2] min-w-0 space-y-1.5">
                <div className="flex items-center justify-between gap-1.5 whitespace-nowrap">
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
                        setCapOverflowPopupOpen(true);
                      }}
                      className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-white/20 hover:bg-white/30 text-[11px] font-bold text-white whitespace-nowrap smooth-tap"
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
        <div className="w-full grow shrink-0 flex flex-col">
          <div className="grid grid-cols-[34px_repeat(5,minmax(0,1fr))] border-b border-[#F2F4F6] bg-[#FFFFFF] shrink-0">
            <div className="w-full py-1 text-center font-num text-[11px] font-semibold text-[var(--kn-text-secondary)]">限</div>
            {DAYS.map((d, idx) => {
              const isTodayJst = idx === liveTimetableStatus.jst.dayIndex;
              return (
                <div
                  key={d}
                  className="py-1 text-center text-[13px] font-bold border-l border-[#F2F4F6] flex items-center justify-center"
                >
                  <span
                    aria-current={isTodayJst ? 'date' : undefined}
                    title={isTodayJst ? '今日' : undefined}
                    className={`inline-grid h-5 min-w-5 px-1 place-items-center rounded-full ${
                      isTodayJst ? 'bg-[#ECFDF5] text-[#059669]' : 'text-[var(--kn-text-secondary)]'
                    }`}
                  >{d}</span>
                </div>
              );
            })}
          </div>

          <div
            className="grow shrink-0 grid grid-cols-[34px_repeat(5,minmax(0,1fr))]"
            style={{ gridTemplateRows: `repeat(${displayPeriods.length}, minmax(50px, 1fr))` }}
          >
            {displayPeriods.map((per, rowIdx) => {
              const isCurrentPeriod = per.num === liveTimetableStatus.activePeriodNum;
              return (
              <React.Fragment key={per.num}>
                <div
                  style={{ gridColumn: 1, gridRow: rowIdx + 1 }}
                  className={`w-full py-1 flex flex-col items-center justify-center overflow-hidden ${
                    isCurrentPeriod ? 'bg-[#ECFDF5]' : 'bg-[#FFFFFF]'
                  } ${
                    rowIdx > 0 ? 'border-t border-[#F2F4F6]' : ''
                  }`}
                >
                  <span className={`font-num text-[11px] leading-none font-bold ${isCurrentPeriod ? 'text-[#059669]' : 'text-[var(--kn-text-primary)]'}`}>{per.num}</span>
                  <span className={`font-num text-[11px] leading-none tracking-[-0.04em] whitespace-nowrap mt-1 ${isCurrentPeriod ? 'text-[#059669]' : 'text-[var(--kn-text-secondary)]'}`}>
                    {per.time}
                  </span>
                </div>

                {DAYS.map((dayLabel, dayIdx) => {
                  const hit = findCourseCoveringSlot(courses, dayIdx, per.num);
                  if (hit && !hit.isAnchor) {
                    return null;
                  }
                  const c = hit?.course ?? null;
                  const rowSpan = c ? Math.min(hit?.spanPeriods ?? 1, displayPeriods.length - rowIdx) : 1;
                  const isHoverTarget =
                    ttDragState !== null &&
                    !ttDragState.overTrash &&
                    ttDragState.hoverDay === dayIdx &&
                    ttDragState.hoverPeriod === per.num &&
                    (ttDragState.course.day !== dayIdx || ttDragState.course.period !== per.num);

                  if (!c) {
                    const isEmptyTutorialSlot = courses.length === 0 && dayIdx === 0 && per.num === 2;
                    return (
                      <button
                        key={`${dayLabel}-${per.num}`}
                        data-tt-cell="true"
                        data-tt-day={dayIdx}
                        data-tt-period={per.num}
                        data-tutorial-target={isEmptyTutorialSlot ? 'tutorial-timetable-course' : undefined}
                        data-tutorial-empty-slot={isEmptyTutorialSlot ? 'true' : undefined}
                        style={{ gridColumn: dayIdx + 2, gridRow: rowIdx + 1 }}
                        onClick={() => {
                          if (Date.now() < ttSuppressClickUntilRef.current || ttDragState) return;
                          if (props.tutorialActive && isEmptyTutorialSlot && props.courseCatalog[0]) {
                            const seed = props.courseCatalog[0];
                            const courseId = props.onAddCourse({
                              day: seed.day,
                              period: seed.period,
                              name: seed.title,
                              room: seed.room,
                              prof: seed.professor,
                              credits: seed.credits,
                              colorIdx: pickDistinctDayColor(courses, seed.day, [], { period: seed.period, seedKey: seed.title }),
                              grade: 'A+',
                              category: seed.category,
                              courseCode: seed.courseCode,
                              absences: 0,
                              examInfo: seed.examInfo,
                              reviews: seed.userReviews.map((r) => r.comment),
                            });
                            setDetailCourseId(courseId);
                            return;
                          }
                          const hasOwnSyllabus =
                            props.courseCatalog.some((item) => item.universityName === props.uni) ||
                            syllabusList.length > 0;
                          setAddMode(hasOwnSyllabus ? 'syllabus' : 'manual');
                          setNewColorIdx(pickDistinctDayColor(courses, dayIdx, [], { period: per.num }));
                          setNewColorLocked(false);
                          setAddSlot({ day: dayIdx, period: per.num });
                        }}
                        aria-label={`${dayLabel}曜${per.num}限に講義追加`}
                        className={`border-l border-[#F2F4F6] ${
                          rowIdx > 0 ? 'border-t' : ''
                        } flex items-center justify-center transition-colors duration-150 ${
                          isHoverTarget
                            ? 'bg-[#191F28]/10 ring-2 ring-inset ring-[var(--kn-border-focus)] text-[var(--kn-text-primary)]'
                            : 'text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-bg)]'
                        }`}
                      >
                        {isHoverTarget ? (
                          <span className="px-1.5 py-0.5 kn-tag bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]">
                            移動
                          </span>
                        ) : (
                          <span className="text-[14px] font-medium text-[#D1D6DB]">+</span>
                        )}
                      </button>
                    );
                  }

                  const tone = courseTone(resolveCourseColorIdx(c));
                  const roomLabel = cleanRoomLabel(c.room);
                  const showRoom = Boolean(roomLabel && roomLabel !== '未定');
                  const isDraggingThis = ttDragState?.course.id === c.id;
                  const isPressingThis = ttPressCourseId === c.id && !ttDragState;
                  const isBounceTarget = ttDropBounceId === c.id;
                  const routineKey = buildCourseRoutineKey(c, props.uni);
                  const attEval = evaluateAttendanceState(getAttendanceRecord(c));
                  const upcomingTaskCount = countUpcomingTasksWithin7Days(routineStore.tasks, routineKey, liveNowDate);

                  return (
                    <button
                      type="button"
                      aria-label={`${dayLabel}曜${formatCoursePeriodLabel(c)} ${c.name} · ${roomLabel || '教室未定'}`}
                      key={`${dayLabel}-${per.num}`}
                      data-tt-cell="true"
                      data-tt-day={dayIdx}
                      data-tt-period={per.num}
                      data-tutorial-target={c.id === firstTutorialCourseId ? 'tutorial-timetable-course' : undefined}
                      data-tutorial-empty-slot="false"
                      style={{
                        gridColumn: dayIdx + 2,
                        gridRow: `${rowIdx + 1} / span ${rowSpan}`,
                      }}
                      onPointerDown={(e) => handleCoursePointerDown(e, c)}
                      onContextMenu={(e) => e.preventDefault()}
                      onClick={() => {
                        if (Date.now() < ttSuppressClickUntilRef.current || ttDragState) return;
                        setAiOutput(null);
                        setAiPrompt('');
                        setDetailCourseId(c.id);
                      }}
                      className={`border-l border-[#F2F4F6] ${
                        rowIdx > 0 ? 'border-t' : ''
                      } p-[2px] cursor-pointer relative select-none transition-transform duration-150 ${
                        isPressingThis ? 'scale-[0.95]' : ''
                      } ${isHoverTarget ? 'scale-[1.04] z-10' : ''} ${isBounceTarget ? 'tt-drop-pop' : ''}`}
                    >
                      <div
                        className={`${tone} rounded-[12px] border-0 shadow-none relative flex h-full w-full min-w-0 flex-col items-stretch gap-0.5 px-1.5 py-1.5 text-left kn-press transition-opacity duration-150 ${
                          c.status === 'cancelled'
                            ? 'opacity-65 ring-1 ring-[#F04452]/60'
                            : c.status === 'makeup'
                              ? 'ring-1 ring-brand/60'
                              : ''
                        } ${isDraggingThis ? 'opacity-25 scale-95 ring-1 ring-dashed ring-[#6B7684]' : ''} ${
                          isHoverTarget ? 'ring-2 ring-[#191F28] shadow-md' : ''
                        }`}
                      >
                        {(attEval.status !== 'safe' || upcomingTaskCount > 0) && (
                          <div className="absolute top-1 right-1 flex items-center gap-0.5 pointer-events-none">
                            {attEval.status !== 'safe' && (
                              <span
                                title={attEval.badgeText}
                                className={`w-1.5 h-1.5 rounded-full ${
                                  attEval.status === 'danger' ? 'bg-[#F04452]' : 'bg-[#FE9800]'
                                }`}
                              />
                            )}
                            {upcomingTaskCount > 0 && (
                              <span className="font-num text-[11px] leading-none px-1 py-[1.5px] rounded bg-[#191F28] text-[#FFFFFF]">
                                {upcomingTaskCount > 9 ? '9+' : upcomingTaskCount}
                              </span>
                            )}
                          </div>
                        )}
                        <div className={`space-y-0.5 ${attEval.status !== 'safe' || upcomingTaskCount > 0 ? 'pt-2' : ''}`}>
                          {rowSpan > 1 && (
                            <div className="font-num text-[11px] font-bold kn-course-room leading-none text-left">
                              {formatCoursePeriodLabel(c)}
                            </div>
                          )}
                          <div
                            className={`kn-course-title text-left font-semibold text-[11px] leading-[1.3] tracking-[-0.02em] text-[#191F28] ${
                              rowSpan > 1 ? 'line-clamp-4' : showRoom ? 'line-clamp-2' : 'line-clamp-3'
                            } ${
                              c.status === 'cancelled' ? 'line-through' : ''
                            }`}
                          >
                            {formatCourseNameForDisplay(c.name)}
                          </div>
                        </div>
                        {(isHoverTarget || showRoom) && (
                          <div className="mt-auto">
                            {isHoverTarget ? (
                              <span className="font-num px-1.5 py-0.5 kn-tag bg-[#191F28] text-[#FFFFFF]">
                                入替
                              </span>
                            ) : (
                              showRoom && <TimetableRoomMarquee room={roomLabel} />
                            )}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </React.Fragment>
              );
            })}
          </div>
        </div>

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
                        setAiOutput(null);
                        setAiPrompt('');
                        setDetailCourseId(c.id);
                      }}
                      className="px-3 py-1.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] font-num text-[11px] font-bold text-[var(--kn-text-primary)] transition-colors kn-press"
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
            <div className="absolute inset-x-0 bottom-3 px-4 flex justify-center">
              <div
                ref={ttTrashRef}
                data-tt-trash-zone="true"
                className={`w-full max-w-[360px] py-3.5 px-4 rounded-2xl border-2 flex items-center justify-center gap-2 transition-[transform,opacity] duration-150 tt-trash-slide-up ${
                  ttDragState.overTrash ? 'scale-[1.04] shadow-xl' : 'shadow-xl'
                }`}
                style={{
                  backgroundColor: ttDragState.overTrash ? '#D22030' : '#191F28',
                  borderColor: ttDragState.overTrash ? '#A51926' : '#333D4B',
                  color: '#FFFFFF',
                }}
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 6h18" />
                  <path d="M8 6V4h8v2" />
                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                </svg>
                <span className="text-[12px] font-bold tracking-wide">
                  {ttDragState.overTrash ? '指を離して時間割から削除' : '下にドラッグして時間割から削除'}
                </span>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      <TimetableOverlays values={{
        activeCourse,
        activeCourseByKey,
        activePlanTasks,
        addMode,
        addSlot,
        addSlotCandidates,
        addSlotFacultyScope,
        addSlotQuery,
        addSlotSheet,
        addTask,
        allReviewsOpen,
        apiKeyRequiredOpen,
        archiveOpen,
        calendarSyncPopupResult,
        capOverflowCredits,
        capOverflowPopupOpen,
        classHours,
        clearingAll,
        collectiveSignal,
        courseCrowdSummaries,
        courseSheet,
        courseTone,
        courses,
        crowdReportDetail,
        crowdReportSubmitting,
        deleteTask,
        detailScrollBodyRef,
        detailTab,
        detailTabSwipe,
        effectiveCapLimit,
        examTipsError,
        examTipsRefreshing,
        examTipsShowAll,
        getActiveByokKey,
        getAttendanceRecord,
        gpa,
        gpaModalOpen,
        gradeTab,
        handleDownloadShareImage,
        handlePickSyllabus,
        handleRefreshLinkedExamTips,
        handleShareTimetableSheet,
        handleSubmitCourseCrowdReport,
        handleSyncTimetableToCalendar,
        importOpen,
        inlineReviewSummary,
        isCalendarSyncing,
        isMasterUser,
        isNativeApp,
        lastCalendarSync,
        linkedCatalog,
        newColorIdx,
        newColorLocked,
        newCredits,
        newName,
        newProf,
        newRoom,
        newSpanPeriods,
        palette,
        pendingConfirm,
        proStatus,
        profProfileName,
        props,
        requestClearAllCourses,
        resolveCourseColorIdx,
        resolvedExamQualityTier,
        resolvedExamTips,
        resolvedTipsNotice,
        reviewWriteOpen,
        routineStore,
        scaleSpec,
        selectDetailTab,
        setAddMode,
        setAddSlot,
        setAddSlotFacultyScope,
        setAddSlotQuery,
        setAllReviewsOpen,
        setApiKeyRequiredOpen,
        setArchiveOpen,
        setCalendarSyncPopupResult,
        setCapOverflowPopupOpen,
        setCrowdReportDetail,
        setDetailCourseId,
        setExamTipsShowAll,
        setGpaModalOpen,
        setGradeTab,
        setImportOpen,
        setNewColorIdx,
        setNewColorLocked,
        setNewCredits,
        setNewName,
        setNewProf,
        setNewRoom,
        setNewSpanPeriods,
        setPendingConfirm,
        setProStatus,
        setProfProfileName,
        setReviewWriteOpen,
        setShareCanvasEl,
        setShareOpen,
        setSummaryLang,
        setTaskOverviewOpen,
        setToolsMenuOpen,
        setViralShareInput,
        shareOpen,
        sharePreviewUrl,
        shareSheet,
        studentCapSpec,
        studentFaculty,
        summaryLang,
        taskOverviewOpen,
        toggleTaskCompleted,
        toolsMenuOpen,
        toolsSheet,
        totalCredits,
        updateCourseAttendance,
        viralShareInput
      }} />
    </div>
  );
}

export const TimetableChapter = memoWithStableCallbacks(TimetableChapterInner);
