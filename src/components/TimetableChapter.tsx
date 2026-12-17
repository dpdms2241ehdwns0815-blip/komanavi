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

const CourseArchiveSheet = dynamic(
  () => import('@/components/CourseArchiveSheet').then((m) => m.CourseArchiveSheet),
  { ssr: false }
);
const AllCourseReviewsModal = dynamic(
  () => import('@/components/CourseReviewsSheet').then((m) => m.AllCourseReviewsModal),
  { ssr: false }
);
const GpaSimulatorModal = dynamic(
  () => import('@/components/GpaSimulatorModal').then((m) => m.GpaSimulatorModal),
  { ssr: false }
);
const MyAiTutorPanel = dynamic(
  () => import('@/components/MyAiTutorPanel').then((m) => m.MyAiTutorPanel),
  { ssr: false }
);
const ProfessorProfileModal = dynamic(
  () => import('@/components/ProfessorProfileModal').then((m) => m.ProfessorProfileModal),
  { ssr: false }
);
const TaskOverviewSheet = dynamic(
  () => import('@/components/timetable/TaskOverviewSheet').then((m) => m.TaskOverviewSheet),
  { ssr: false }
);
const ReviewWriteModal = dynamic(
  () => import('@/components/ReviewWriteModal').then((m) => m.ReviewWriteModal),
  { ssr: false }
);
const TimetableImportModal = dynamic(
  () => import('@/components/TimetableImportModal').then((m) => m.TimetableImportModal),
  { ssr: false }
);
const ViralShareModal = dynamic(
  () => import('@/components/ViralShareModal').then((m) => m.ViralShareModal),
  { ssr: false }
);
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

interface TimetableChapterProps {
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
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiOutput, setAiOutput] = useState<string | null>(null);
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

  const hasByokGeminiKey = Boolean(resolvedByokGeminiKey);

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

  const buildStructuredPromptForCourse = (modeLabel: string): string => {
    if (!activeCourse) return '';
    const evalInfo = linkedCatalog?.evalBreakdown ?? activeCourse.examInfo;
    const tips = linkedCatalog?.aiStudyTips.join(' / ') ?? activeCourse.reviews.join(' / ');
    const safeLeft = Math.max(0, 4 - activeCourse.absences);
    return [
      `あなたは${props.uni}の成績攻略に詳しい大学生メンターです。`,
      `以下の講義情報をもとに「${modeLabel}」を作成してください。`,
      `- 科目: ${activeCourse.name} · ${activeCourse.prof} (${activeCourse.credits}単位)`,
      `- 評価・試験形式: ${evalInfo}`,
      `- 出席状況: 欠席${activeCourse.absences}回（残り許容目安 ${safeLeft}回）`,
      `- 目標評価: ${activeCourse.grade}${activeCourse.actualGrade ? ` / 確定成績: ${activeCourse.actualGrade}` : ''}`,
      `- 現在のPlan ${props.activePlan}: 合計${totalCredits}/${props.graduationSettings.capLimit}単位 · 試算GPA ${gpa}`,
      `- シラバス・在学生知見: ${tips || '公開シラバス基準'}`,
      `出力条件: 1) 最優先アクション 2) 配点に沿った時間配分 3) 目標達成・落単回避チェックリスト`,
    ].join('\n');
  };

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

      {/* Share Timetable Image Modal */}
      {shareOpen && (
        <ModalPortal>
          <div ref={shareSheet.overlayRef} className={getExpandableSheetOverlayClass(shareSheet.isFullscreen, 'z-40')}>
            <div onClick={shareSheet.animateClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
            <div
              ref={shareSheet.sheetRef}
              {...shareSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(shareSheet.isFullscreen, shareSheet.hasSheetInteracted, 'h-[80dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
                shareSheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
              }`}
            >
              <div
                ref={shareSheet.headerDragZoneRef}
                {...shareSheet.headerHandlers}
                className="px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={shareSheet.grabberProps} isFullscreen={shareSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="kn-title truncate">時間割シェア画像</h3>
                  </div>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={shareSheet.animateClose}
                    className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div
                ref={shareSheet.scrollRef}
                className="flex-1 overflow-y-auto no-scrollbar p-4 safe-sheet-pb flex flex-col gap-3.5"
              >
                <canvas ref={setShareCanvasEl} className="hidden" />
                <div className={`${shareSheet.isFullscreen ? 'flex-1 min-h-0 flex items-center justify-center' : ''}`}>
                  {sharePreviewUrl ? (
                    <Image
                      src={sharePreviewUrl}
                      alt="時間割シェア画像"
                      {...VIRAL_CARD_IMAGE_SIZE}
                      className={`w-full h-auto object-contain mx-auto rounded-[var(--kn-radius-md)] border border-[var(--kn-border-subtle)] bg-[var(--kn-surface)] select-none ${
                        shareSheet.isFullscreen ? 'max-h-[70dvh]' : 'max-h-[56dvh]'
                      }`}
                    />
                  ) : (
                    <div className="w-full h-64 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] flex items-center justify-center text-[12px] text-[var(--kn-text-secondary)]">
                      画像を生成中...
                    </div>
                  )}
                </div>
                <div className="mt-auto shrink-0 space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={!sharePreviewUrl}
                      onClick={handleDownloadShareImage}
                      className="h-11 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors smooth-tap disabled:opacity-50"
                    >
                      PNGとして保存
                    </button>
                    <button
                      type="button"
                      disabled={!sharePreviewUrl}
                      onClick={handleShareTimetableSheet}
                      className="h-11 rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[13px] font-bold transition-colors smooth-tap disabled:opacity-50"
                    >
                      アプリへ共有
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Course Detail Modal with Unified 3-Part Flex Layout & Balanced AI Tutor */}
      {activeCourse && (
        <ModalPortal>
          <div ref={courseSheet.overlayRef} className={getExpandableSheetOverlayClass(courseSheet.isFullscreen, 'z-40')}>
          <div onClick={courseSheet.animateClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
          <div
            ref={courseSheet.sheetRef}
            {...courseSheet.bodyHandlers}
            className={`${getExpandableSheetFrameClass(courseSheet.isFullscreen, courseSheet.hasSheetInteracted, 'h-[80dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
              courseSheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
            }`}
          >
            {/* Fixed Top Header (shrink-0) */}
            <div
              ref={courseSheet.headerDragZoneRef}
              {...courseSheet.headerHandlers}
              className="shrink-0 px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] bg-[var(--kn-surface-elevated)] cursor-grab active:cursor-grabbing select-none"
            >
              <SheetGrabberBar grabberProps={courseSheet.grabberProps} isFullscreen={courseSheet.isFullscreen} />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span
                    className={`inline-block font-num px-2.5 py-0.5 kn-tag whitespace-nowrap shrink-0 ${
                      courseTone(resolveCourseColorIdx(activeCourse))
                    }`}
                  >
                    {['月', '火', '水', '木', '金', '土'][activeCourse.day] ?? '月'}曜 {formatCoursePeriodLabel(activeCourse)} · {activeCourse.credits}単位
                  </span>
                  <h3 className="kn-h2 mt-1.5 leading-[1.35]">{activeCourse.name}</h3>
                  <div className="text-[12px] text-[var(--kn-text-secondary)] mt-1 flex items-center gap-1.5 flex-wrap">
                    <span>{cleanRoomLabel(activeCourse.room) || '教室未定'} ·</span>
                    <button
                      type="button"
                      onClick={() => setProfProfileName(activeCourse.prof)}
                      className="font-semibold text-[var(--kn-text-primary)] hover:opacity-75 smooth-tap"
                    >
                      {activeCourse.prof} ›
                    </button>
                    <div className="inline-flex items-center gap-0.5 bg-[var(--kn-surface-subtle)] p-0.5 rounded-[var(--kn-radius-sm)] shrink-0">
                      {([
                        { id: 'normal', label: '通常' },
                        { id: 'cancelled', label: '休講' },
                        { id: 'makeup', label: '補講' },
                      ] as const).map((st) => {
                        const isActiveStatus = (activeCourse.status ?? 'normal') === st.id;
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => props.onUpdateCourse(activeCourse.id, { status: st.id })}
                            className={`px-2 py-0.5 kn-control text-[11px] font-semibold whitespace-nowrap transition-colors smooth-tap ${
                              isActiveStatus
                                ? st.id === 'cancelled'
                                  ? 'crayon-pink-badge'
                                  : st.id === 'makeup'
                                    ? 'crayon-blue-badge'
                                    : 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                                : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                            }`}
                          >
                            {st.label}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const span = getCourseSpanPeriods(activeCourse);
                        const startT = classHours?.[activeCourse.period - 1]?.[0];
                        const endT = classHours?.[activeCourse.period + span - 2]?.[1] ?? classHours?.[activeCourse.period - 1]?.[1];
                        const calRange: readonly [string, string] | undefined = startT && endT ? [startT, endT] : classHours?.[activeCourse.period - 1];
                        const url = buildGoogleCalendarCourseUrl(props.uni, activeCourse, calRange);
                        window.open(url, '_blank', 'noopener,noreferrer');
                      }}
                      className="px-2.5 py-0.5 kn-control text-[11px] font-semibold bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-colors"
                    >
                      <AppIcon name="calendar" className="w-3 h-3" />
                      <span>カレンダー追加 ↗</span>
                    </button>
                    {(activeCourse.syllabusUrl || linkedCatalog?.syllabusUrl) && (
                      <a
                        href={activeCourse.syllabusUrl || linkedCatalog?.syllabusUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="px-2.5 py-0.5 kn-control text-[11px] font-semibold bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-colors"
                      >
                        <AppIcon name="book" className="w-3 h-3" />
                        <span>公式シラバス ↗</span>
                      </a>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setArchiveOpen(true)}
                    className="px-3 py-1.5 kn-control bg-[var(--kn-surface-subtle)] text-[11px] font-bold text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] whitespace-nowrap shrink-0 transition-colors smooth-tap"
                  >
                    まとめ
                  </button>
                  <button
                    onClick={courseSheet.animateClose}
                    aria-label="閉じる"
                    className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="mt-3">
                <SegmentedTabs
                  value={detailTab}
                  onChange={selectDetailTab}
                  options={[
                    { value: 'manage' as const, label: '管理', tutorialTarget: 'tutorial-detail-tab-manage' },
                    { value: 'ai' as const, label: 'AI対策', tutorialTarget: 'tutorial-detail-tab-ai' },
                    {
                      value: 'reviews' as const,
                      label:
                        (linkedCatalog ? linkedCatalog.userReviews.length : activeCourse.reviews.length) > 0
                          ? `レビュー · ${linkedCatalog ? linkedCatalog.userReviews.length : activeCourse.reviews.length}`
                          : 'レビュー',
                      tutorialTarget: 'tutorial-detail-tab-reviews',
                    },
                  ]}
                />
              </div>
            </div>

            {/* Scrollable Body (3 Focused Tabs: 管理 / AI対策 / レビュー with horizontal swipe) */}
            <div
              ref={(node) => {
                detailScrollBodyRef.current = node;
                courseSheet.scrollRef(node);
              }}
              {...detailTabSwipe}
              className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar px-4 pt-3.5 safe-sheet-pb sm:pb-5"
            >
            <div data-community-panel="" className="space-y-3.5 will-change-transform">
            {detailTab === 'manage' && (
              <>
                <CourseRoutinePanel
                  course={activeCourse}
                  uni={props.uni}
                  attendance={getAttendanceRecord(activeCourse)}
                  tasks={routineStore.tasks}
                  onUpdateAttendance={updateCourseAttendance}
                  onAddTask={addTask}
                  onToggleTask={toggleTaskCompleted}
                  onDeleteTask={deleteTask}
                  onToast={props.onToast}
                />

                <div className="kn-card-subtle p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-bold text-[var(--kn-text-primary)]">
                      休講・教室変更を共有（今日の学生報告）
                    </span>
                    <span className="text-[11px] font-semibold text-[var(--kn-text-muted)] shrink-0">
                      {DAYS[activeCourse.day] ?? '月'}曜{formatCoursePeriodLabel(activeCourse)}
                    </span>
                  </div>
                  {(() => {
                    const normActive = normalizeCourseCrowdTitle(activeCourse.name);
                    const matchedCrowd = courseCrowdSummaries.filter((row) => {
                      const sameSlot = row.dayOfWeek === activeCourse.day && row.period === activeCourse.period;
                      const normRow = normalizeCourseCrowdTitle(row.courseTitle);
                      const sameTitle =
                        normRow.length >= 2 &&
                        normActive.length >= 2 &&
                        (normRow.includes(normActive) || normActive.includes(normRow));
                      return sameSlot || sameTitle;
                    });
                    if (matchedCrowd.length === 0) {
                      return (
                        <p className="text-[11px] text-[var(--kn-text-muted)] leading-relaxed">
                          まだ報告はありません
                        </p>
                      );
                    }
                    return (
                      <div className="space-y-1.5">
                        {matchedCrowd.slice(0, 3).map((row) => (
                          <div
                            key={`${row.dayOfWeek}-${row.period}-${row.courseTitle}-${row.reportType}`}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)]"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#EFF6FF] text-[#2563EB]">
                                  {formatCourseReportLabel(row.reportType)}
                                </span>
                                <span className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate">
                                  {row.courseTitle}
                                </span>
                              </div>
                              {row.latestDetail && (
                                <p className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 break-words">
                                  {row.latestDetail}
                                </p>
                              )}
                            </div>
                            <span className="font-num text-[11px] font-bold text-[var(--kn-text-primary)] shrink-0">
                              {row.reportCount}名報告
                            </span>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                  <input
                    type="text"
                    value={crowdReportDetail}
                    onChange={(e) => setCrowdReportDetail(e.target.value)}
                    maxLength={80}
                    placeholder="補足メモ（任意：変更後の教室名や掲示場所など）"
                    className="w-full h-9 px-3 rounded-xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[12px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)]"
                  />
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { type: 'cancelled', label: '休講を報告' },
                        { type: 'makeup', label: '補講を報告' },
                        { type: 'room_change', label: '教室変更' },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.type}
                        type="button"
                        disabled={crowdReportSubmitting}
                        onClick={() => void handleSubmitCourseCrowdReport(item.type)}
                        className="h-9 px-2 rounded-xl bg-[var(--kn-surface)] border border-[var(--kn-border-subtle)] text-[11px] font-bold text-[var(--kn-text-primary)] active:scale-[0.98] disabled:opacity-50"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="kn-card-subtle p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] p-0.5">
                      {([
                        { id: 'goal' as const, label: '目標成績' },
                        { id: 'actual' as const, label: '確定成績' },
                      ]).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setGradeTab(t.id)}
                          className={`px-2.5 py-1 kn-control text-[11px] font-bold transition-colors ${
                            gradeTab === t.id
                              ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                              : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5 font-num text-[11px]">
                      <span className="text-[var(--kn-text-secondary)]">
                        目標: <strong className="text-[var(--kn-text-primary)]">{activeCourse.grade}</strong>
                      </span>
                      {activeCourse.actualGrade && (
                        <span className="px-2 py-0.5 kn-tag bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]">
                          確定 {activeCourse.actualGrade}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-6 gap-1.5">
                    {scaleSpec.grades.map((g) => {
                      const selectedGrade = gradeTab === 'actual' ? activeCourse.actualGrade : activeCourse.grade;
                      const active = selectedGrade === g.label;
                      return (
                        <button
                          key={g.label}
                          type="button"
                          onClick={() =>
                            props.onUpdateCourse(
                              activeCourse.id,
                              gradeTab === 'actual'
                                ? {
                                    actualGrade: g.label as GradeLabel,
                                    passFail: g.pts === null,
                                  }
                                : {
                                    grade: g.label as GradeLabel,
                                    passFail: g.pts === null,
                                  }
                            )
                          }
                          className={`py-2 rounded-[var(--kn-radius-sm)] text-center transition-colors smooth-tap ${
                            active
                              ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                              : 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)]'
                          }`}
                        >
                          <div className="font-num text-[12px] font-bold">{g.label}</div>
                          <div className={`font-num text-[11px] ${active ? 'opacity-80' : 'text-[var(--kn-text-secondary)]'}`}>
                            {g.pts === null ? '除外' : g.pts.toFixed(1)}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {gradeTab === 'actual' && (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--kn-text-secondary)]">
                      <span>確定成績を入力するとGPA計算に優先反映されます</span>
                      {activeCourse.actualGrade && (
                        <button
                          type="button"
                          onClick={() => props.onUpdateCourse(activeCourse.id, { actualGrade: undefined })}
                          className="text-[var(--kn-text-primary)] font-semibold underline shrink-0"
                        >
                          確定を解除
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--kn-border-subtle)]">
                    <span className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                      科目区分 · {scaleSpec.label}
                    </span>
                    <select
                      value={activeCourse.category ?? '専門選択'}
                      onChange={(e) =>
                        props.onUpdateCourse(activeCourse.id, { category: e.target.value as CourseCategory })
                      }
                      className="bg-[var(--kn-surface)] rounded-[var(--kn-radius-sm)] px-2.5 py-1.5 text-[12px] font-semibold text-[var(--kn-text-primary)] focus:outline-none"
                    >
                      {COURSE_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--kn-border-subtle)]">
                    <span className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                      連続コマ数
                    </span>
                    <div className="flex items-center gap-1">
                      {([1, 2, 3] as const).map((spanOpt) => {
                        const currentSpan = getCourseSpanPeriods(activeCourse);
                        const wouldExceed = activeCourse.period + spanOpt - 1 > 14;
                        const hasCollision =
                          !wouldExceed &&
                          spanOpt > currentSpan &&
                          courses.some(
                            (other) =>
                              other.id !== activeCourse.id &&
                              courseSlotsOverlap(other, {
                                day: activeCourse.day,
                                period: activeCourse.period,
                                spanPeriods: spanOpt,
                              })
                          );
                        const disabled = wouldExceed || hasCollision;
                        return (
                          <button
                            key={spanOpt}
                            type="button"
                            disabled={disabled}
                            onClick={() => {
                              props.onUpdateCourse(activeCourse.id, { spanPeriods: spanOpt });
                            }}
                            className={`px-2.5 py-1 kn-control font-num text-[11px] font-bold transition-colors smooth-tap disabled:opacity-40 ${
                              currentSpan === spanOpt
                                ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                                : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                            }`}
                          >
                            {spanOpt}コマ
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="kn-card-subtle p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[12px] font-bold text-[var(--kn-text-primary)]">ブロックカラー</span>
                      <span className={`font-num px-2 py-0.5 kn-tag inline-flex items-center gap-1 ${activeCourse.colorLocked ? 'crayon-yellow-badge' : 'crayon-neutral-badge'}`}>
                        {activeCourse.colorLocked && <AppIcon name="lock" className="w-2.5 h-2.5" />}
                        <span>{activeCourse.colorLocked ? '固定中' : '自動'}</span>
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeCourse.colorLocked) {
                          props.onUpdateCourse(activeCourse.id, {
                            colorLocked: false,
                            colorIdx: pickDistinctDayColor(
                              courses.filter((x) => x.id !== activeCourse.id),
                              activeCourse.day,
                              [],
                              {
                                period: activeCourse.period,
                                spanPeriods: activeCourse.spanPeriods,
                                seedKey: activeCourse.name,
                              }
                            ),
                          });
                        } else {
                          props.onUpdateCourse(activeCourse.id, { colorLocked: true });
                        }
                      }}
                      className="text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] underline shrink-0"
                    >
                      {activeCourse.colorLocked ? '自動に戻す' : '色を固定'}
                    </button>
                  </div>
                  <div className="grid grid-cols-8 gap-1.5">
                    {palette.map((color, index) => (
                      <button
                        key={index}
                        onClick={() => props.onUpdateCourse(activeCourse.id, { colorIdx: index, colorLocked: true })}
                        aria-label={`カラー ${index + 1}`}
                        className={`h-7 ${color} kn-control border smooth-tap ${
                          resolveCourseColorIdx(activeCourse) === index
                            ? 'border-[var(--kn-border-focus)] border-[2px] scale-105'
                            : 'border-[var(--kn-border-subtle)]'
                        }`}
                        aria-pressed={resolveCourseColorIdx(activeCourse) === index}
                      />
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setPendingConfirm({
                      title: `「${activeCourse.name}」を削除しますか？`,
                      message: `Plan ${props.activePlan} の時間割からこの講義を削除します。`,
                      confirmLabel: '削除する',
                      danger: true,
                      onConfirm: () => {
                        setPendingConfirm(null);
                        props.onDeleteCourse(activeCourse.id);
                        setDetailCourseId(null);
                      },
                    })
                  }
                  className="w-full h-10 rounded-[var(--kn-radius-md)] bg-[#FFEEEE] hover:bg-[#FFEEEE] text-[#D22030] text-[13px] font-bold whitespace-nowrap shrink-0 transition-colors smooth-tap"
                >
                  この講義を削除
                </button>
              </>
            )}

            {detailTab === 'ai' && (
              <>
                {/* App-API 8-item Course Evaluation & Past-Exam Prep */}
                <div className="kn-toss-soft-violet-surface rounded-[20px] overflow-hidden">
                  <div className="kn-toss-ai-aurora px-3.5 py-2.5 flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0 text-left flex-wrap">
                      <AppIcon name="sparkles" className="w-3.5 h-3.5 text-white shrink-0" />
                      <span className="text-[12.5px] font-extrabold text-white truncate">過去問傾向・AI試験対策</span>
                      <span className="font-num px-2 py-0.5 rounded-full bg-white/20 text-[11px] font-bold text-white whitespace-nowrap shrink-0">
                        {resolvedExamTips.length || 8}項目
                      </span>
                      {resolvedExamQualityTier === 'high' && (
                        <span className="px-2 py-0.5 rounded-full bg-white/25 text-[11px] font-bold text-white whitespace-nowrap shrink-0">
                          分析済み
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {resolvedExamQualityTier !== 'high' && resolvedExamTips.length < 8 && (
                        <button
                          type="button"
                          disabled={examTipsRefreshing}
                          onClick={() => void handleRefreshLinkedExamTips(true)}
                          className="px-2.5 py-1 kn-control bg-white/20 hover:bg-white/30 border border-white/25 text-[11px] font-bold text-white disabled:opacity-50 whitespace-nowrap shrink-0 smooth-tap"
                        >
                          {examTipsRefreshing ? '分析中...' : '↻ 再分析'}
                        </button>
                      )}
                      {props.onOpenLegalReport && (
                        <button
                          type="button"
                          onClick={() => {
                            const tgt = `${linkedCatalog?.courseCode ?? activeCourse.courseCode ?? ''} ${activeCourse.name}`.trim();
                            setDetailCourseId(null);
                            props.onOpenLegalReport?.(tgt);
                          }}
                          className="text-[11px] font-semibold text-white/85 hover:text-white underline whitespace-nowrap shrink-0"
                        >
                          申告
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="px-3.5 pb-3.5 pt-2.5 space-y-2">
                    {examTipsError && (
                      <div className="p-2.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] space-y-1.5">
                        <p className="text-[12px] font-semibold text-[var(--kn-text-primary)] leading-relaxed">
                          {examTipsError.message}
                        </p>
                        {(examTipsError.code === 'DAILY_LIMIT_EXCEEDED' ||
                          examTipsError.code === 'BYOK_INVALID_KEY' ||
                          examTipsError.code === 'BYOK_QUOTA_EXCEEDED') &&
                          props.onNavigateToAiSettings && (
                            <button
                              type="button"
                              onClick={props.onNavigateToAiSettings}
                              className="px-3 py-1 rounded-[var(--kn-radius-xs)] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold smooth-tap"
                            >
                              AI設定を開く →
                            </button>
                          )}
                      </div>
                    )}
                    {collectiveSignal && collectiveSignal.activeUpdateUnlocked && (
                      <div className="p-2.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] space-y-0.5">
                        <div className="text-[11px] font-bold text-[var(--kn-text-primary)]">
                          今期の受講生メモを反映（{collectiveSignal.signalCount}件）
                        </div>
                        {collectiveSignal.topTopics.length > 0 && (
                          <div className="text-[11px] text-[var(--kn-text-secondary)]">
                            強調トピック: {collectiveSignal.topTopics.join('・')}
                          </div>
                        )}
                        {collectiveSignal.latestCarryInRule && (
                          <div className="text-[11px] text-[var(--kn-text-secondary)]">
                            持込・実施ルール: {collectiveSignal.latestCarryInRule}
                          </div>
                        )}
                      </div>
                    )}
                    {examTipsRefreshing && resolvedExamTips.length < 8 ? (
                      <SkeletonLoader variant="examTips" />
                    ) : (
                      <>
                        {(examTipsShowAll
                          ? resolvedExamTips
                          : resolvedExamTips.slice(0, 4)
                        ).map((tip, i) => {
                          const parsed = splitAiTipHeading(tip);
                          return (
                            <div
                              key={i}
                              className="p-3 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] space-y-0.5"
                            >
                              {parsed.heading && (
                                <div className="text-[12px] font-bold text-[var(--kn-text-primary)] leading-snug">
                                  {parsed.heading}
                                </div>
                              )}
                              <div className="text-[12px] text-[var(--kn-text-secondary)] leading-[1.6]">
                                {parsed.body}
                              </div>
                            </div>
                          );
                        })}
                        {resolvedExamTips.length > 4 && (
                          <button
                            type="button"
                            data-tutorial-target="tutorial-past-exam-more"
                            onClick={() => setExamTipsShowAll((v) => !v)}
                            className="w-full py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] text-[12px] font-bold text-[var(--kn-text-primary)] smooth-tap"
                          >
                            {examTipsShowAll
                              ? '5〜8項目を折りたたむ ∧'
                              : `もっと見る（残り${resolvedExamTips.length - 4}項目） ∨`}
                          </button>
                        )}
                      </>
                    )}
                    <div className="text-[11px] text-[var(--kn-text-muted)] pt-0.5 truncate">
                      {resolvedTipsNotice}
                    </div>
                  </div>
                </div>

                {/* Always-Open BYOK My AI Tutor + External AI App Handoff */}
                <MyAiTutorPanel
                  uni={props.uni}
                  userId={props.userId}
                  courseCodeOrTitle={linkedCatalog?.courseCode ?? activeCourse.courseCode ?? activeCourse.name}
                  courseTitle={linkedCatalog?.title ?? activeCourse.name}
                  professor={linkedCatalog?.professor ?? activeCourse.prof}
                  evalBreakdown={linkedCatalog?.evalBreakdown ?? activeCourse.examInfo}
                  examInfo={linkedCatalog?.examInfo ?? activeCourse.examInfo}
                  pastTips={resolvedExamTips}
                  reviewComments={
                    linkedCatalog
                      ? linkedCatalog.userReviews.map((r) => r.comment)
                      : activeCourse.reviews
                  }
                  byokProvider={props.byokAiProvider}
                  byokApiKey={props.byokGeminiKey}
                  isMasterUser={isMasterUser}
                  tutorialActive={props.tutorialActive}
                  onNavigateToAiSettings={() => {
                    setDetailCourseId(null);
                    props.onNavigateToAiSettings?.();
                  }}
                />
              </>
            )}

            {detailTab === 'reviews' && (
              <div className="space-y-3">
                <div className="kn-card p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">講義評価・教授情報</div>
                      <div className="font-num text-[11px] text-[var(--kn-text-secondary)] truncate">
                        {linkedCatalog
                          ? `${linkedCatalog.academicYear ?? '2026年度'}基準 · レビュー${linkedCatalog.userReviews.length}件`
                          : `試験: ${activeCourse.examInfo}`}
                      </div>
                    </div>
                    <button
                      type="button"
                      data-tutorial-target="tutorial-prof-profile-btn"
                      onClick={() => setProfProfileName(activeCourse.prof)}
                      className="px-3 py-1 kn-control bg-[#191F28] text-white text-[11px] font-bold whitespace-nowrap shrink-0 smooth-tap"
                    >
                      教授プロフィール ›
                    </button>
                  </div>

                  {linkedCatalog && (
                    <div className="grid grid-cols-4 gap-1.5 text-center">
                      {[
                        { k: '総合', v: linkedCatalog.overallRating },
                        { k: '楽単', v: linkedCatalog.easinessRating },
                        { k: '充実', v: linkedCatalog.fulfillmentRating },
                        { k: '課題少', v: linkedCatalog.workloadRating },
                      ].map((s) => (
                        <div key={s.k} className="p-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)]">
                          <div className="text-[11px] text-[var(--kn-text-secondary)]">{s.k}</div>
                          <div className="font-num text-[13px] font-bold text-[var(--kn-text-primary)]">★ {s.v.toFixed(1)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Student Reviews + Dynamic AI Summary */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <div className="text-[12px] font-bold text-[var(--kn-text-primary)]">
                      在学生レビュー・過去問メモ · {linkedCatalog ? linkedCatalog.userReviews.length : activeCourse.reviews.length}件
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {linkedCatalog && linkedCatalog.userReviews.length > (props.isGuest ? 3 : 5) && (
                        <button
                          type="button"
                          onClick={() => {
                            if (props.isGuest) {
                              props.onRequireAuthGate?.(
                                '授業レビューの閲覧には在学生認証が必要です。',
                                '在学生認証が必要です'
                              );
                              return;
                            }
                            setAllReviewsOpen(true);
                          }}
                          className="text-[11px] font-bold text-[var(--kn-text-primary)] underline smooth-tap"
                        >
                          全{linkedCatalog.userReviews.length}件 ›
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (props.isGuest) {
                            props.onRequireAuthGate?.(
                              '授業レビューの投稿には在学生認証が必要です。',
                              'レビュー投稿は在学生認証が必要です'
                            );
                            return;
                          }
                          if (props.verificationTier === 'provisional_freshman') {
                            props.onOpenAcJpUpgrade?.(
                              '講義レビューの投稿は、大学メール（.ac.jp）の本認証完了後にご利用いただけます。'
                            );
                            return;
                          }
                          setReviewWriteOpen(true);
                        }}
                        className="px-2.5 py-1 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold smooth-tap"
                      >
                        レビューを投稿
                      </button>
                    </div>
                  </div>

                  {inlineReviewSummary && (
                    <div className="kn-card-subtle p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-bold text-[var(--kn-text-primary)]">在学生レビューAI要約</span>
                        <span className="font-num text-[11px] text-[var(--kn-text-secondary)]">
                          投稿{inlineReviewSummary.reviewCount}件から集計
                        </span>
                      </div>
                      <p className="text-[12px] font-semibold text-[var(--kn-text-primary)] leading-[1.55]">
                        {inlineReviewSummary.headline}
                      </p>
                      <div className="text-[11px] text-[var(--kn-text-secondary)] leading-[1.55]">
                        ・{inlineReviewSummary.examPoint}
                      </div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)] leading-[1.55]">
                        ・{inlineReviewSummary.attendancePoint}
                      </div>
                    </div>
                  )}

                  {linkedCatalog &&
                    linkedCatalog.userReviews.slice(0, props.isGuest ? 3 : 5).map((rev) => {
                      const isMine = Boolean(
                        props.onDeleteCourseReview &&
                          (rev.isMine || (props.userId && rev.authorUserId === props.userId))
                      );
                      return (
                        <div key={rev.id} className="kn-card-subtle p-3.5 space-y-1">
                          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--kn-text-secondary)] font-num">
                            <span className="font-semibold text-[var(--kn-text-primary)] truncate">{rev.authorLabel}</span>
                            <div className="flex items-center gap-2 shrink-0">
                              <span>
                                総合★{rev.overall} · 楽単★{rev.easiness} · {rev.examFormat}
                              </span>
                              {isMine && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingConfirm({
                                      title: 'このレビューを削除しますか？',
                                      message: 'あなたが投稿した授業評価・過去問メモを削除します。',
                                      confirmLabel: '削除する',
                                      danger: true,
                                      onConfirm: () => {
                                        setPendingConfirm(null);
                                        props.onDeleteCourseReview?.(linkedCatalog.courseCode, rev.id);
                                      },
                                    })
                                  }
                                  className="text-[var(--kn-status-danger)] font-bold underline"
                                >
                                  削除
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="text-[12px] text-[var(--kn-text-primary)] leading-[1.58]">{rev.comment}</p>
                        </div>
                      );
                    })}

                  {linkedCatalog && linkedCatalog.userReviews.length > 5 && (
                    <button
                      type="button"
                      onClick={() => setAllReviewsOpen(true)}
                      className="kn-btn-secondary w-full py-2.5 text-[12px] smooth-tap"
                    >
                      すべてのレビューを見る（全{linkedCatalog.userReviews.length}件）＆ AI 5項目要約 ›
                    </button>
                  )}

                  {(!linkedCatalog || linkedCatalog.userReviews.length === 0) && activeCourse.reviews.slice(0, 5).map((r, i) => (
                    <div key={i} className="kn-card-subtle p-3 text-[12px] text-[var(--kn-text-primary)] leading-[1.58]">
                      {r}
                    </div>
                  ))}

                  {(!linkedCatalog || linkedCatalog.userReviews.length === 0) && activeCourse.reviews.length === 0 && (
                    <div className="kn-card-subtle p-5 text-center space-y-2.5">
                      <p className="text-[12px] text-[var(--kn-text-secondary)]">
                        まだレビューが投稿されていません
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          if (props.isGuest) {
                            props.onRequireAuthGate?.(
                              '授業レビューの投稿には在学生認証が必要です。',
                              'レビュー投稿は在学生認証が必要です'
                            );
                            return;
                          }
                          if (props.verificationTier === 'provisional_freshman') {
                            props.onOpenAcJpUpgrade?.(
                              '講義レビューの投稿は、大学メール（.ac.jp）の本認証完了後にご利用いただけます。'
                            );
                            return;
                          }
                          setReviewWriteOpen(true);
                        }}
                        className="px-4 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold smooth-tap"
                      >
                        最初のレビューを投稿する
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
            </div>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Empty Slot Add Course Modal (Syllabus Quick-Pick with JP/KR/EN AI Summary OR Manual) */}
      {addSlot && (
        <ModalPortal>
          <div ref={addSlotSheet.overlayRef} className={getExpandableSheetOverlayClass(addSlotSheet.isFullscreen, 'z-40')}>
          <div onClick={addSlotSheet.animateClose} className="absolute inset-0 kn-overlay-scrim anim-fade" />
          <div
            ref={addSlotSheet.sheetRef}
            {...addSlotSheet.bodyHandlers}
            className={`${getExpandableSheetFrameClass(addSlotSheet.isFullscreen, addSlotSheet.hasSheetInteracted, 'h-[78dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
              addSlotSheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
            }`}
          >
            <div
              ref={addSlotSheet.headerDragZoneRef}
              {...addSlotSheet.headerHandlers}
              className="px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
            >
              <SheetGrabberBar grabberProps={addSlotSheet.grabberProps} isFullscreen={addSlotSheet.isFullscreen} />
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="kn-title truncate">講義を追加 · Plan {props.activePlan}</h3>
                  <p className="font-num kn-meta mt-0.5">
                    {DAYS[addSlot.day]}曜 {formatCoursePeriodLabel({ period: addSlot.period, spanPeriods: addMode === 'manual' ? newSpanPeriods : 1 })}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="閉じる"
                  onClick={addSlotSheet.animateClose}
                  className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div
              ref={addSlotSheet.scrollRef}
              className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-4 safe-sheet-pb flex flex-col"
            >
            <div className="flex items-center justify-between gap-2 mb-3">
              <SegmentedTabs
                className="flex-1"
                value={addMode}
                onChange={setAddMode}
                options={[
                  { value: 'syllabus', label: 'シラバス検索' },
                  { value: 'manual', label: '手入力' },
                ]}
              />

              {addMode === 'syllabus' && (
                <div className="grid grid-cols-2 gap-0.5 bg-[var(--kn-surface-subtle)] p-1 rounded-[var(--kn-radius-sm)] shrink-0">
                  {(['jp', 'en'] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setSummaryLang(lang)}
                      className={`px-2.5 py-1 kn-control font-num text-[11px] font-bold uppercase transition-colors ${
                        summaryLang === lang
                          ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                          : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                      }`}
                    >
                      {lang}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {addMode === 'syllabus' ? (
              <div className="space-y-2.5">
                <div className="relative">
                  <AppIcon name="search" className="w-4 h-4 text-[var(--kn-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={addSlotQuery}
                    onChange={(e) => setAddSlotQuery(e.target.value)}
                    placeholder="講義名・教授名・コードで検索..."
                    className="kn-input w-full h-10 pl-10 pr-9 text-[13px]"
                  />
                  {addSlotQuery.trim() && (
                    <button
                      type="button"
                      onClick={() => setAddSlotQuery('')}
                      aria-label="クリア"
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center"
                    >
                      <AppIcon name="close" className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {studentFaculty ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAddSlotFacultyScope('my_faculty')}
                      className={`px-3 py-1 kn-control text-[11px] font-bold transition-colors smooth-tap ${
                        addSlotFacultyScope === 'my_faculty'
                          ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                      }`}
                    >
                      {studentFaculty}・共通
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddSlotFacultyScope('all')}
                      className={`px-3 py-1 kn-control text-[11px] font-semibold transition-colors smooth-tap ${
                        addSlotFacultyScope === 'all'
                          ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                      }`}
                    >
                      全学部
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <span className="px-3 py-1 kn-control text-[11px] font-bold bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]">
                      全学部
                    </span>
                  </div>
                )}

                {addSlotCandidates.length === 0 ? (
                  <EmptyStateCard
                    emoji="🔍"
                    title="一致する講義がありません"
                    action={
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {addSlotFacultyScope === 'my_faculty' && studentFaculty && (
                          <button
                            type="button"
                            onClick={() => setAddSlotFacultyScope('all')}
                            className="kn-btn-primary px-4 py-2 text-[12px] font-bold smooth-tap"
                          >
                            全学部の講義から探す ›
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (addSlotQuery.trim()) setNewName(addSlotQuery.trim());
                            setAddMode('manual');
                          }}
                          className={`${addSlotFacultyScope === 'my_faculty' && studentFaculty ? 'px-4 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[12px] font-bold' : 'kn-btn-primary px-4 py-2 text-[12px] font-bold'} smooth-tap`}
                        >
                          {addSlotQuery.trim()
                            ? `「${addSlotQuery.trim()}」を手入力で追加 ›`
                            : 'このコマを手入力で追加 ›'}
                        </button>
                      </div>
                    }
                  />
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2 px-1">
                      <span className="text-[11px] text-[var(--kn-text-secondary)]">
                        未登録の科目もその場で追加できます
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (addSlotQuery.trim()) setNewName(addSlotQuery.trim());
                          setAddMode('manual');
                        }}
                        className="text-[12px] font-bold text-[var(--kn-text-primary)] underline shrink-0 smooth-tap"
                      >
                        手入力で1秒登録 ›
                      </button>
                    </div>
                  {addSlotCandidates.map((item) => {
                    const isExactSlot = item.day === addSlot.day && item.period === addSlot.period;
                    const facultyBadge = formatFacultyBadgeLabel(item.facultyName, studentFaculty);
                    const roomOnly = cleanRoomLabel(item.room);
                    const evalText = item.evalBreakdown && item.evalBreakdown !== '公開シラバス準拠' ? item.evalBreakdown : '';
                    const cleanMeta = [roomOnly, item.professor, evalText].filter(Boolean).join(' · ');
                    return (
                      <div
                        key={item.courseCode}
                        onClick={() => {
                          setAddSlot(null);
                          props.onOpenCourseSearch(item.title, item.courseCode);
                        }}
                        className="kn-card p-4 hover:bg-[var(--kn-bg)] cursor-pointer transition-colors space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`${isExactSlot ? 'crayon-yellow-badge' : 'crayon-neutral-badge'} font-num px-2 py-0.5 kn-tag`}>
                                {facultyBadge ? `${facultyBadge} · ` : ''}{item.campus ? `${item.campus.replace(/キャンパス$/, '')} · ` : ''}{isExactSlot ? `${DAYS[item.day] ?? '月'}${item.period}` : `${DAYS[item.day] ?? '月'}${item.period}候補`}
                              </span>
                              {item.overallRating > 0 ? (
                                <>
                                  <span className="font-num text-[11px] font-bold text-[var(--kn-text-primary)]">
                                    ★ {item.overallRating.toFixed(1)}
                                  </span>
                                  <span className="font-num text-[11px] text-[var(--kn-text-secondary)]">
                                    楽単 {item.easinessRating.toFixed(1)}
                                  </span>
                                </>
                              ) : (
                                <span className="font-num text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                                  未評価 · レビュー 0件
                                </span>
                              )}
                            </div>
                            <div className="text-[14px] font-bold text-[var(--kn-text-primary)] mt-1.5 leading-snug">{item.title}</div>
                            {cleanMeta && (
                              <div className="text-[12px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                                {cleanMeta}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handlePickSyllabus(item);
                            }}
                            className="px-3.5 py-1.5 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 transition-colors smooth-tap"
                          >
                            追加
                          </button>
                        </div>
                        <p className="text-[12px] text-[var(--kn-text-secondary)] leading-[1.55] line-clamp-2">{item.summary[summaryLang]}</p>
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            {item.tags.slice(0, 3).map((tg) => (
                              tg.startsWith('#') ? (
                                <span key={tg} className="text-[11px] font-medium text-brand truncate max-w-[180px]">
                                  {tg}
                                </span>
                              ) : (
                                <span key={tg} className="px-2 py-0.5 kn-tag bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]">
                                  {tg}
                                </span>
                              )
                            ))}
                          </div>
                          <span className="text-[11px] font-semibold text-[var(--kn-text-secondary)] shrink-0">詳細 ›</span>
                        </div>
                      </div>
                    );
                  })}
                  </>
                )}
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newName.trim()) return;
                  void hapticLight();
                  const { maxAbsences } = inferCourseMaxAbsences({
                    examInfo: '期末試験・レポート',
                    reviews: [],
                  });
                  props.onAddCourse({
                    day: addSlot.day,
                    period: addSlot.period,
                    ...(newSpanPeriods > 1 ? { spanPeriods: newSpanPeriods } : {}),
                    name: newName.trim(),
                    room: newRoom.trim() || '未定',
                    prof: newProf.trim() || '担当教員',
                    credits: newCredits,
                    colorIdx: newColorIdx,
                    ...(newColorLocked ? { colorLocked: true } : {}),
                    grade: 'A+',
                    absences: 0,
                    maxAbsences,
                    examInfo: '期末試験・レポート',
                    reviews: [],
                  });
                  setNewName('');
                  setNewRoom('');
                  setNewProf('');
                  setNewSpanPeriods(1);
                  setNewColorLocked(false);
                  setAddSlot(null);
                }}
                className={`flex flex-col ${addSlotSheet.isFullscreen ? 'flex-1 gap-4 pt-1' : 'gap-3'}`}
              >
                <input
                  type="text"
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="講義名"
                  className={`kn-input w-full px-3.5 font-bold ${
                    addSlotSheet.isFullscreen ? 'py-3.5 text-[15px]' : 'py-3 text-[14px]'
                  }`}
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={newRoom}
                    onChange={(e) => setNewRoom(e.target.value)}
                    placeholder="教室"
                    className={`kn-input px-3 font-semibold ${
                      addSlotSheet.isFullscreen ? 'py-3 text-[14px]' : 'py-2.5 text-[13px]'
                    }`}
                  />
                  <input
                    type="text"
                    value={newProf}
                    onChange={(e) => setNewProf(e.target.value)}
                    placeholder="担当教員"
                    className={`kn-input px-3 font-semibold ${
                      addSlotSheet.isFullscreen ? 'py-3 text-[14px]' : 'py-2.5 text-[13px]'
                    }`}
                  />
                  <select
                    value={newCredits}
                    onChange={(e) => setNewCredits(Number(e.target.value))}
                    className={`kn-input px-2.5 font-num font-semibold ${
                      addSlotSheet.isFullscreen ? 'py-3 text-[14px]' : 'py-2.5 text-[13px]'
                    }`}
                  >
                    <option value={2}>2単位</option>
                    <option value={1}>1単位</option>
                    <option value={4}>4単位</option>
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[12px] font-semibold text-[var(--kn-text-secondary)]">コマ数（連続）</span>
                    <span className="font-num text-[11px] font-bold text-[var(--kn-text-primary)]">
                      {DAYS[addSlot.day]}曜 {formatCoursePeriodLabel({ period: addSlot.period, spanPeriods: newSpanPeriods })}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([1, 2, 3] as const).map((spanOpt) => {
                      const disabled = addSlot.period + spanOpt - 1 > 14;
                      const rangeLabel =
                        spanOpt === 1
                          ? `${addSlot.period}限のみ`
                          : `${addSlot.period}〜${addSlot.period + spanOpt - 1}限`;
                      return (
                        <button
                          key={spanOpt}
                          type="button"
                          disabled={disabled}
                          onClick={() => setNewSpanPeriods(spanOpt)}
                          className={`py-2 px-2 rounded-[var(--kn-radius-sm)] font-num text-[12px] font-bold border transition-colors smooth-tap disabled:opacity-40 ${
                            newSpanPeriods === spanOpt
                              ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] border-[var(--kn-brand)]'
                              : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] border-[var(--kn-border-subtle)] hover:text-[var(--kn-text-primary)]'
                          }`}
                        >
                          {spanOpt}コマ（{rangeLabel}）
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <div className="text-[12px] font-semibold text-[var(--kn-text-secondary)] mb-2">ブロックカラー</div>
                  <div className="grid grid-cols-4 gap-2">
                    {palette.map((color, index) => (
                      <button
                        key={index}
                        type="button"
                        onClick={() => {
                          setNewColorIdx(index);
                          setNewColorLocked(true);
                        }}
                        className={`${addSlotSheet.isFullscreen ? 'h-9' : 'h-7'} ${color} kn-control border transition ${
                          normalizeTimetableColorIdx(newColorIdx) === index
                            ? 'border-[var(--kn-border-focus)] border-[2px] scale-105'
                            : 'border-[var(--kn-border-subtle)]'
                        }`}
                        aria-label={`カラー ${index + 1}`}
                        aria-pressed={normalizeTimetableColorIdx(newColorIdx) === index}
                      />
                    ))}
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={!newName.trim()}
                  className="mt-auto shrink-0 w-full h-11 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] disabled:opacity-45 text-[var(--kn-brand-ink)] text-[14px] font-bold transition-colors smooth-tap"
                >
                  時間割に登録
                </button>
              </form>
            )}
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Unified Tools Action Sheet Modal (Unclutters Top Header) */}
      {toolsMenuOpen && (
        <ModalPortal>
          <div ref={toolsSheet.overlayRef} className={getExpandableSheetOverlayClass(toolsSheet.isFullscreen, 'z-40')}>
            <div onClick={toolsSheet.animateClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
            <div
              ref={toolsSheet.sheetRef}
              {...toolsSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(toolsSheet.isFullscreen, toolsSheet.hasSheetInteracted, 'h-[74dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
                toolsSheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
              }`}
            >
              <div
                ref={toolsSheet.headerDragZoneRef}
                {...toolsSheet.headerHandlers}
                className="px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={toolsSheet.grabberProps} isFullscreen={toolsSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <h3 className="kn-title">時間割管理</h3>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={toolsSheet.animateClose}
                    className="w-[44px] h-[44px] rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div ref={toolsSheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-4 safe-sheet-pb space-y-2">
                <button
                  type="button"
                  data-tutorial-target="tutorial-tools-import-btn"
                  onClick={() => {
                    setToolsMenuOpen(false);
                    setImportOpen(true);
                  }}
                  className="kn-card-subtle w-full p-3.5 hover:bg-[var(--kn-surface-hover)] flex items-center justify-between text-left transition-colors smooth-tap"
                >
                  <div className="min-w-0 pr-2">
                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)] flex items-center gap-2">
                      <AppIcon name="camera" className="w-4 h-4 shrink-0" />
                      <span>時間割AI自動取込 (写真・PDF)</span>
                    </div>
                    <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                      スクショ・PDF・文字列からシラバス連携で一括登録
                    </div>
                  </div>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolsMenuOpen(false);
                    setShareOpen(true);
                  }}
                  className="kn-card-subtle w-full p-3.5 hover:bg-[var(--kn-surface-hover)] flex items-center justify-between text-left transition-colors smooth-tap"
                >
                  <div className="min-w-0 pr-2">
                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)] flex items-center gap-2">
                      <AppIcon name="image" className="w-4 h-4 shrink-0" />
                      <span>時間割シェア画像保存 (PNG)</span>
                    </div>
                    <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                      選択中のプランをPNG画像で書き出し
                    </div>
                  </div>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolsMenuOpen(false);
                    const topGradeCourses = [...courses]
                      .sort((a, b) => {
                        const pa = getGradePoints(getEffectiveCourseGrade(a), props.graduationSettings.gpaScale, a.passFail) ?? -1;
                        const pb = getGradePoints(getEffectiveCourseGrade(b), props.graduationSettings.gpaScale, b.passFail) ?? -1;
                        if (pb !== pa) return pb - pa;
                        return (Number(b.credits) || 0) - (Number(a.credits) || 0);
                      })
                      .slice(0, 3);
                    setViralShareInput({
                      loopId: 'gpa_milestone_card',
                      universityName: props.uni,
                      title: `GPA ${gpa} · 成績サマリー`,
                      subtitle: `${props.uni} Plan ${props.activePlan} (${scaleSpec.label})`,
                      metrics: [
                        { label: '見込/実績GPA', value: gpa },
                        { label: '登録単位', value: `${totalCredits}/${effectiveCapLimit}` },
                        { label: '履修科目数', value: `${courses.length}科目` },
                      ],
                      highlightColors: topGradeCourses.map((c) => getTimetableColorSpec(resolveCourseColorIdx(c))),
                      highlights: topGradeCourses.map(
                        (c) => `${c.name}｜${getEffectiveCourseGrade(c)}｜${DAYS[c.day]}${c.period}・${c.credits}単位`
                      ),
                      planLabel: `PLAN ${props.activePlan}`,
                      shareParams: { gpa, credits: String(totalCredits), plan: props.activePlan },
                    });
                  }}
                  className="kn-card-subtle w-full p-3.5 hover:bg-[var(--kn-surface-hover)] flex items-center justify-between text-left transition-colors smooth-tap"
                >
                  <div className="min-w-0 pr-2">
                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)] flex items-center gap-2">
                      <AppIcon name="gradCap" className="w-4 h-4 shrink-0" />
                      <span>成績・GPAカードを保存 (.PNG)</span>
                    </div>
                    <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                      GPAと上位3科目をPNGで保存
                    </div>
                  </div>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                </button>
                <button
                  type="button"
                  disabled={isCalendarSyncing}
                  onClick={() => {
                    void handleSyncTimetableToCalendar();
                  }}
                  className="kn-card-subtle w-full p-3.5 hover:bg-[var(--kn-surface-hover)] flex items-center justify-between text-left transition-colors smooth-tap disabled:opacity-60"
                >
                  <div className="min-w-0 pr-2">
                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)] flex items-center gap-2">
                      <AppIcon name="calendar" className="w-4 h-4 shrink-0" />
                      <span className="truncate">
                        {isNativeApp ? 'カレンダーに自動連携' : 'カレンダーに出力 (.ics)'}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                      {isNativeApp
                        ? formatCalendarSyncBadgeLabel(lastCalendarSync)
                          ? `${formatCalendarSyncBadgeLabel(lastCalendarSync)} · Apple / Google カレンダー自動更新`
                          : 'Apple / Google カレンダーへ時間割を自動登録・更新'
                        : 'Apple / Google カレンダー取込ファイルを保存'}
                    </div>
                  </div>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                </button>
                <div className="border-t border-[#F2F4F6] pt-2">
                  <button
                    type="button"
                    disabled={clearingAll || courses.length === 0}
                    onClick={() => { setToolsMenuOpen(false); requestClearAllCourses(); }}
                    aria-label={`Plan ${props.activePlan} の講義をすべて削除`}
                    className="w-full min-h-[44px] px-3 text-[#F04452] text-[14px] font-bold inline-flex items-center justify-center gap-2 disabled:opacity-40 kn-press"
                  >
                    <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 6h18" />
                      <path d="M8 6V4h8v2" />
                      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                    </svg>
                    <span>全削除</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {importOpen && (
        <TimetableImportModal
          uni={props.uni}
          faculty={props.faculty}
          year={props.year}
          userEmail={props.userEmail}
          activePlan={props.activePlan}
          byokAiProvider={props.byokAiProvider}
          byokApiKey={props.byokGeminiKey}
          tutorialActive={props.tutorialActive}
          courseCatalog={props.courseCatalog}
          existingCourseCount={courses.length}
          onOpenCourseSearch={(q) => props.onOpenCourseSearch(q ?? '', null)}
          onQuickAddCourse={(course) => {
            props.onAddCourse(course);
            setImportOpen(false);
          }}
          onClose={() => setImportOpen(false)}
          onApplyCourses={async (imported, matchedCatalogItems) => {
            const saved = await props.onImportCourses(imported, matchedCatalogItems);
            if (saved) setImportOpen(false);
            return saved;
          }}
        />
      )}

      <ViralShareModal
        input={viralShareInput}
        onClose={() => setViralShareInput(null)}
        onToast={props.onToast}
      />

      {gpaModalOpen && (
        <GpaSimulatorModal
          activePlan={props.activePlan}
          courses={courses}
          settings={props.graduationSettings}
          semesterArchives={props.semesterArchives}
          capBasisLabel={studentCapSpec.basisLabel}
          capBasisNote={studentCapSpec.note}
          recommendedCap={studentCapSpec.capLimit}
          onSaveSemesterArchive={props.onSaveSemesterArchive}
          onDeleteSemesterArchive={props.onDeleteSemesterArchive}
          onUpdateSettings={props.onUpdateGraduationSettings}
          onClose={() => setGpaModalOpen(false)}
        />
      )}

      {profProfileName && (
        <ProfessorProfileModal
          uni={props.uni}
          professorName={profProfileName}
          catalog={props.courseCatalog}
          onSelectCourse={(courseCode, courseTitle) => {
            setDetailCourseId(null);
            props.onOpenCourseSearch(courseTitle, courseCode);
          }}
          onClose={() => setProfProfileName(null)}
        />
      )}

      {archiveOpen && (
        <CourseArchiveSheet
          uni={props.uni}
          catalog={props.courseCatalog}
          onSelectCourse={(courseCode, courseTitle) => {
            setArchiveOpen(false);
            const matched = courses.find(
              (c) => (c.courseCode && c.courseCode === courseCode) || c.name === courseTitle
            );
            if (matched) {
              setDetailCourseId(matched.id);
            } else {
              setDetailCourseId(null);
              props.onOpenCourseSearch(courseTitle, courseCode);
            }
          }}
          onClose={() => setArchiveOpen(false)}
        />
      )}

      {reviewWriteOpen && activeCourse && (
        <ReviewWriteModal
          courseTitle={activeCourse.name}
          courseCode={activeCourse.courseCode ?? linkedCatalog?.courseCode ?? activeCourse.name}
          courseId={linkedCatalog?.id}
          userId={props.userId}
          authorLabel={props.authorLabel ?? '在学生'}
          currentStatus={proStatus}
          byokProvider={props.byokAiProvider}
          byokApiKey={getActiveByokKey()}
          onSuccess={({ review, nextStatus, persistedRemotely }) => {
            setProStatus(nextStatus);
            const code = activeCourse.courseCode ?? linkedCatalog?.courseCode;
            if (code && props.onAddCourseReview) {
              props.onAddCourseReview(code, review, { persistedRemotely });
            } else {
              props.onAddReview(activeCourse.id, review.comment);
            }
          }}
          onClose={() => setReviewWriteOpen(false)}
        />
      )}

      {activeCourse && linkedCatalog && (
        <AllCourseReviewsModal
          open={allReviewsOpen}
          courseTitle={activeCourse.name}
          professor={activeCourse.prof}
          reviews={linkedCatalog.userReviews}
          currentUserId={props.userId}
          byokProvider={props.byokAiProvider}
          byokApiKey={getActiveByokKey()}
          onDeleteReview={
            props.onDeleteCourseReview
              ? (reviewId) => props.onDeleteCourseReview?.(linkedCatalog.courseCode, reviewId)
              : undefined
          }
          onClose={() => setAllReviewsOpen(false)}
        />
      )}

      {pendingConfirm && (
        <ConfirmDialog
          open
          title={pendingConfirm.title}
          message={pendingConfirm.message}
          confirmLabel={pendingConfirm.confirmLabel}
          danger={pendingConfirm.danger}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={pendingConfirm.onConfirm}
        />
      )}

      <TaskOverviewSheet
        open={taskOverviewOpen}
        onClose={() => setTaskOverviewOpen(false)}
        activePlan={props.activePlan}
        tasks={activePlanTasks}
        courseByKey={activeCourseByKey}
        onToggleTask={toggleTaskCompleted}
        onDeleteTask={deleteTask}
        onJumpToCourse={(courseId) => setDetailCourseId(courseId)}
      />

      {apiKeyRequiredOpen && (
        <ModalPortal>
          <div className="absolute inset-0 z-[60] flex items-center justify-center p-5">
            <div
              onClick={() => setApiKeyRequiredOpen(false)}
              className="absolute inset-0 bg-[#191F28]/40 anim-fade"
            />
            <div className="relative w-full max-w-[340px] bg-[var(--kn-surface-elevated)] rounded-[var(--kn-radius-sheet)] border border-[var(--kn-border-subtle)] p-5 shadow-[var(--kn-shadow-sheet)] anim-pop space-y-3 text-center">
              <div className="w-10 h-10 rounded-full bg-[var(--kn-surface-subtle)] mx-auto flex items-center justify-center text-[var(--kn-text-primary)]">
                <AppIcon name="key" className="w-5 h-5" />
              </div>
              <h3 className="kn-title">個人AI APIキーが未登録です</h3>
              <p className="kn-meta leading-[1.6]">
                マイAIチューターは自分のAPIキーを登録すると使えます。
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setApiKeyRequiredOpen(false)}
                  className="h-10 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] text-[13px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] transition-colors smooth-tap"
                >
                  閉じる
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setApiKeyRequiredOpen(false);
                    setDetailCourseId(null);
                    props.onNavigateToAiSettings?.();
                  }}
                  className="h-10 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors smooth-tap"
                >
                  API設定へ ›
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {capOverflowPopupOpen && capOverflowCredits > 0 && (
        <ModalPortal>
          <div className="absolute inset-0 z-[60] flex items-center justify-center p-5">
            <div
              onClick={() => setCapOverflowPopupOpen(false)}
              className="absolute inset-0 bg-[#191F28]/40 anim-fade"
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="cap-overflow-popup-title"
              className="relative w-full max-w-[344px] bg-[var(--kn-surface-elevated)] rounded-[26px] border border-[var(--kn-border-subtle)] p-5 shadow-[var(--kn-shadow-sheet)] anim-pop space-y-4 text-center"
            >
              <div className="kn-toss-warn-orb w-12 h-12 rounded-2xl mx-auto flex items-center justify-center text-white">
                <AppIcon name="alert" className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h3 id="cap-overflow-popup-title" className="text-[16px] font-extrabold tracking-[-0.02em] text-[var(--kn-text-primary)]">
                  履修CAP上限を超過しています
                </h3>
                <p className="text-[12.5px] leading-[1.6] text-[var(--kn-text-secondary)]">
                  Plan {props.activePlan} が履修CAP上限（{studentCapSpec.basisLabel}{' '}
                  <span className="font-num font-bold text-[var(--kn-text-primary)]">{effectiveCapLimit}単位</span>）を
                  <span className="font-num font-bold text-[#E11D48]">{capOverflowCredits}単位</span>超過しています。
                </p>
              </div>
              <div className="kn-toss-soft-coral-surface rounded-2xl px-4 py-3 flex items-center justify-between text-left font-num">
                <div>
                  <div className="text-[11px] font-semibold text-[#9F1239]">現在の登録単位</div>
                  <div className="text-[18px] font-extrabold text-[#BE123C] tabular-nums mt-0.5">
                    {totalCredits}
                    <span className="text-[12px] font-semibold text-[#9F1239] ml-0.5">/ {effectiveCapLimit}単位</span>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-[#FFE4E6] text-[#BE123C] text-[12px] font-extrabold tabular-nums">
                  +{capOverflowCredits}単位
                </span>
              </div>
              <div className="space-y-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setCapOverflowPopupOpen(false);
                    setGpaModalOpen(true);
                  }}
                  className="kn-toss-btn-gradient w-full h-11 rounded-[14px] text-[13.5px] font-bold smooth-tap"
                >
                  単位・CAPを確認する
                </button>
                <button
                  type="button"
                  onClick={() => setCapOverflowPopupOpen(false)}
                  className="w-full h-10 rounded-[14px] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-secondary)] text-[13px] font-bold transition-colors smooth-tap"
                >
                  閉じる
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {calendarSyncPopupResult && (
        <ModalPortal>
          <div className="absolute inset-0 z-[60] flex items-center justify-center p-5">
            <div
              onClick={() => setCalendarSyncPopupResult(null)}
              className="absolute inset-0 bg-[#191F28]/40 anim-fade"
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="calendar-sync-complete-title"
              className="relative w-full max-w-[340px] bg-[var(--kn-surface-elevated)] rounded-[var(--kn-radius-sheet)] border border-[var(--kn-border-subtle)] p-5 shadow-[var(--kn-shadow-sheet)] anim-pop space-y-3 text-center"
            >
              <div className="w-11 h-11 rounded-full bg-[var(--kn-surface-subtle)] mx-auto flex items-center justify-center text-[var(--kn-text-primary)]">
                <AppIcon name="calendar" className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 id="calendar-sync-complete-title" className="kn-title">
                  カレンダーに連携しました
                </h3>
                <p className="kn-meta leading-[1.6]">
                  {calendarSyncPopupResult.fallbackIcs
                    ? `${calendarSyncPopupResult.syncedCount}件の授業を含む時間割ファイル（.ics）を保存しました。ファイルを開くとApple・Googleカレンダーに取り込めます。`
                    : `${calendarSyncPopupResult.syncedCount}件の授業を「${calendarSyncPopupResult.calendarName}」に自動連携しました。`}
                </p>
              </div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 kn-control bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)] font-num">
                <span>Plan {props.activePlan}</span>
                <span>·</span>
                <span>{calendarSyncPopupResult.syncedCount}件の授業</span>
              </div>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setCalendarSyncPopupResult(null)}
                  className="w-full h-10 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold transition-colors smooth-tap"
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}

export const TimetableChapter = memoWithStableCallbacks(TimetableChapterInner);
