'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import {
  COURSE_CATEGORIES,
  DAYS,
  FALLBACK_PERIOD_START_TIMES,
  GPA_SCALES,
  PERIODS,
  TT_COLORS,
  TT_COLORS_DARK,
  getEffectiveCourseGrade,
  getGradePoints,
  pickDistinctDayColor,
} from '@/data/constants';
import {
  computeVisiblePeriodCount,
  courseSlotsOverlap,
  findCourseCoveringSlot,
  formatCoursePeriodLabel,
  getCourseSpanPeriods,
} from '@/lib/timetableSpan';
import { findCatalogEntryForCourse, type CourseCatalogItem } from '@/data/courseCatalog';
import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import { RITSUMEI_SYLLABUS, type SyllabusCourseEntry } from '@/data/syllabus';
import { getDefaultCapForUniversity, getSemesterCapForStudent, getUniversityMeta } from '@/data/universities';
import { resolveCampusForFaculty } from '@/data/universityFaculties';
import { cleanRoomLabel } from '@/lib/cleanRoomLabel';
import { courseMatchesSearchQuery, inferCourseMaxAbsences } from '@/lib/textNormalize';
import {
  USER_BYOK_EXCLUSIVE_TOOLS,
  buildCourseAiCacheKey,
  generateAndPublishCourseTips,
  generateWithPreferredAi,
  loadSavedCourseAiTipsCache,
  runNoteSummaryAndQuizWithByok,
  runPlanExamPlanner,
  runUserByokExclusiveTool,
  splitAiTipHeading,
  type ByokExclusiveToolId,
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
import { canonicalizeCampusName, findCampusTravelConflicts } from '@/lib/timetableMatcherCore';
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
import { useOverlayLock } from '@/lib/overlayNavigation';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
  useSwipeToClose,
} from '@/lib/useSwipeToClose';
import { AdMobBannerPreview } from '@/components/AdMobBannerPreview';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { AppHeader } from '@/components/ui/AppHeader';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { ReviewBoostBanner } from '@/components/ReviewBoostBanner';
import { CourseRoutinePanel } from '@/components/timetable/CourseRoutinePanel';
import { useCourseRoutine } from '@/hooks/useCourseRoutine';
import { memoWithStableCallbacks } from '@/hooks/useStableCallback';
import {
  buildCourseRoutineKey,
  countUpcomingTasksWithin7Days,
  evaluateAttendanceState,
} from '@/lib/courseRoutine';
import { SyllabusFactCard } from '@/components/SyllabusFactCard';

const CourseArchiveSheet = dynamic(
  () => import('@/components/CourseArchiveSheet').then((m) => m.CourseArchiveSheet),
  { ssr: false }
);
const AllCourseReviewsModal = dynamic(
  () => import('@/components/CourseReviewsSheet').then((m) => m.AllCourseReviewsModal),
  { ssr: false }
);
const StarRatingPickerModal = dynamic(
  () => import('@/components/CourseReviewsSheet').then((m) => m.StarRatingPickerModal),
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
  drawCanvasPastelCrayonCell,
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
  moderateCourseReview,
  STANDARD_REVIEW_MIN_CHARS,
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
  ThemeMode,
  TimetableCourse,
  UniversityName,
} from '@/types/komanavi';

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
  themeMode?: ThemeMode;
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
  onSelectPlan: (p: PlanCode) => void;
  onImportCourses: (
    courses: Omit<TimetableCourse, 'id'>[],
    matchedCatalogItems?: CourseCatalogItem[]
  ) => Promise<boolean>;
  onUpdateCourse: (courseId: string, patch: Partial<TimetableCourse>) => void;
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
    }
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
  onSaveSemesterArchive?: (semesterLabel: string) => void;
  isGuest?: boolean;
  onRequireAuthGate?: (reasonText: string, title?: string) => void;
}

const EMPTY_TIMETABLE: readonly TimetableCourse[] = [];

function TimetableRoomMarquee({ room }: { room: string }) {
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
      const next = measure.scrollWidth > viewport.clientWidth + 2;
      setIsOverflowing((current) => (current === next ? current : next));
    };
    recalc();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(recalc);
    observer.observe(viewport);
    observer.observe(measure);
    return () => observer.disconnect();
  }, [room]);

  const shouldAnimate = isOverflowing && !prefersReducedMotion;

  return (
    <span
      ref={viewportRef}
      title={room}
      className={`relative block w-full min-w-0 overflow-hidden text-center text-[9.5px] tracking-tight font-medium opacity-85 leading-tight ${
        shouldAnimate ? 'komanavi-marquee-mask' : ''
      }`}
    >
      <span ref={measureRef} aria-hidden="true" className="pointer-events-none absolute w-max whitespace-nowrap opacity-0">
        {room}
      </span>
      {shouldAnimate ? (
        <span className="komanavi-marquee-loop" aria-hidden="true">
          <span className="pr-8">{room}</span>
          <span className="pr-8">{room}</span>
        </span>
      ) : (
        <span className="block truncate">{room}</span>
      )}
      {shouldAnimate && <span className="sr-only">{room}</span>}
    </span>
  );
}

function NextClassTicker({ text }: { text: string }) {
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
    const recalc = () => setIsOverflowing(measure.scrollWidth > viewport.clientWidth + 4);
    recalc();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(recalc);
    observer.observe(viewport);
    observer.observe(measure);
    return () => observer.disconnect();
  }, [text]);

  const shouldAnimate = isOverflowing && !prefersReducedMotion;
  return (
    <span
      ref={viewportRef}
      title={text}
      className={`relative block flex-1 min-w-0 overflow-hidden font-num text-[12px] font-semibold text-[var(--kn-text-primary)] ${
        shouldAnimate ? 'komanavi-marquee-mask' : ''
      }`}
    >
      <span ref={measureRef} aria-hidden="true" className="pointer-events-none absolute w-max whitespace-nowrap opacity-0">
        {text}
      </span>
      {shouldAnimate ? (
        <span className="komanavi-marquee-loop" aria-hidden="true">
          <span className="pr-8">{text}</span>
          <span className="pr-8">{text}</span>
        </span>
      ) : (
        <span className="block truncate">{text}</span>
      )}
      {shouldAnimate && <span className="sr-only">{text}</span>}
    </span>
  );
}

function TimetableChapterInner(props: TimetableChapterProps) {
  const isMasterUser = Boolean(props.isAdminUser);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [autoRecordSignal, setAutoRecordSignal] = useState(0);
  const [inlineReviewSummary, setInlineReviewSummary] = useState<InlineReviewAiSummary | null>(null);
  const [collectiveSignal, setCollectiveSignal] = useState<CourseExamSignalAggregate | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [gpaModalOpen, setGpaModalOpen] = useState(false);
  const [semesterArchiveOpen, setSemesterArchiveOpen] = useState(false);
  const [archiveLabelInput, setArchiveLabelInput] = useState('2026秋学期');
  const [isNativeApp, setIsNativeApp] = useState(false);
  const [isCalendarSyncing, setIsCalendarSyncing] = useState(false);
  const [lastCalendarSync, setLastCalendarSync] = useState<CalendarSyncLastState | null>(null);
  const [calendarSyncPopupResult, setCalendarSyncPopupResult] = useState<CalendarSyncResult | null>(null);
  const [viewingArchiveId, setViewingArchiveId] = useState<string | null>(null);
  const [enabledPlans, setEnabledPlans] = useState<PlanCode[]>(() =>
    (props.plans.C ?? []).length > 0 || props.activePlan === 'C' ? ['A', 'B', 'C'] : ['A', 'B']
  );
  const [detailCourseId, setDetailCourseId] = useState<string | null>(null);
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
    onSyncCourseAbsence: props.onUpdateCourse,
  });
  const [reviewInput, setReviewInput] = useState('');
  const [revOverall, setRevOverall] = useState(5);
  const [revEasiness, setRevEasiness] = useState(4);
  const [revFulfillment, setRevFulfillment] = useState(5);
  const [revWorkload, setRevWorkload] = useState(4);
  const [revAttendance, setRevAttendance] = useState('毎回確認');
  const [revExamFormat, setRevExamFormat] = useState('筆記 · 持込可');
  const [reviewWriteOpen, setReviewWriteOpen] = useState(false);
  const [starPickerOpen, setStarPickerOpen] = useState(false);
  const [allReviewsOpen, setAllReviewsOpen] = useState(false);
  const [inlineModError, setInlineModError] = useState<string | null>(null);
  const [inlineChecking, setInlineChecking] = useState(false);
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
  const [aiLoading, setAiLoading] = useState(false);
  const [copiedAiAnswer, setCopiedAiAnswer] = useState(false);
  const [noteQuizOpen, setNoteQuizOpen] = useState(false);
  const [noteQuizText, setNoteQuizText] = useState('');
  const [noteQuizImage, setNoteQuizImage] = useState<string | null>(null);
  const [examTipsRefreshing, setExamTipsRefreshing] = useState(false);
  const [examTipsError, setExamTipsError] = useState<{ code?: string; message: string } | null>(null);
  const [localCourseTipsMap, setLocalCourseTipsMap] = useState<
    Record<string, { tips: string[]; notice: string; qualityTier?: QualityTier; modelName?: string }>
  >({});
  const [gradeTab, setGradeTab] = useState<'goal' | 'actual'>('goal');
  const [profProfileName, setProfProfileName] = useState<string | null>(null);
  const [addSlot, setAddSlot] = useState<{ day: number; period: number } | null>(null);
  const [addSlotQuery, setAddSlotQuery] = useState('');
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

    const handleTouchMovePreventScroll = (e: TouchEvent) => {
      if (ttDragRef.current && e.cancelable) {
        e.preventDefault();
      }
    };

    const finishDrag = () => {
      const active = ttDragRef.current;
      cancelPending();
      if (!active) return;

      ttSuppressClickUntilRef.current = Date.now() + 320;
      const dragged = active.course;

      if (active.overTrash) {
        void hapticMedium();
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate([12, 32, 16]);
        }
        propsRef.current.onDeleteCourse(dragged.id);
        propsRef.current.onToast?.(`「${dragged.name}」を時間割から削除しました`);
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
        propsRef.current.onUpdateCourse(dragged.id, { day: targetDay, period: targetPeriod });
        if (occupant) {
          propsRef.current.onUpdateCourse(occupant.id, { day: dragged.day, period: dragged.period });
          propsRef.current.onToast?.(`「${dragged.name}」と「${occupant.name}」を入れ替えました`);
        } else {
          propsRef.current.onToast?.(
            `「${dragged.name}」を${DAYS[targetDay]}${formatCoursePeriodLabel({ period: targetPeriod, spanPeriods: draggedSpan })}へ移動しました`
          );
        }

        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(14);
        }
        setTtDropBounceId(dragged.id);
        window.setTimeout(() => setTtDropBounceId(null), 420);
      }

      setTtDragState(null);
      ttCellRectsRef.current = [];
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    window.addEventListener('touchmove', handleTouchMovePreventScroll, { passive: false });

    return () => {
      cancelPending();
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      window.removeEventListener('touchmove', handleTouchMovePreventScroll);
    };
  }, []);

  const handleCoursePointerDown = (e: React.PointerEvent<HTMLDivElement>, course: TimetableCourse) => {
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

      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(20);
      }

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
  const toolsSwipe = useSwipeToClose({ onClose: () => setToolsMenuOpen(false) });
  const semesterArchiveSheet = useExpandableSheet({ onClose: () => setSemesterArchiveOpen(false) });

  useEffect(() => {
    setExamTipsShowAll(false);
    setGradeTab('goal');
    setCopiedAiAnswer(false);
    setNoteQuizOpen(false);
  }, [detailCourseId]);

  useEffect(() => {
    const onRecover = (ev: Event) => {
      const current = propsRef.current;
      const stepId = (ev as CustomEvent<{ stepId?: string }>).detail?.stepId;
      if (stepId === '__tutorial_end__') {
        setToolsMenuOpen(false);
        setImportOpen(false);
        setProfProfileName(null);
        setDetailCourseId(null);
        setArchiveOpen(false);
        setShareOpen(false);
        setGpaModalOpen(false);
        setSemesterArchiveOpen(false);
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
      } else if (
        stepId === 'timetable_attendance' ||
        stepId === 'past_exam_ai' ||
        stepId === 'my_ai_tutor' ||
        stepId === 'professor_pentagon'
      ) {
        setToolsMenuOpen(false);
        setProfProfileName(null);
        if (stepId === 'past_exam_ai') {
          setExamTipsShowAll(false);
        }
        const list = current.plans[current.activePlan] ?? EMPTY_TIMETABLE;
        const withCatalog =
          list.find((c) => {
            const cat = findCatalogEntryForCourse(current.courseCatalog, c, current.uni);
            return Boolean(cat && cat.aiStudyTips.length > 4);
          }) ??
          list.find((c) => Boolean(findCatalogEntryForCourse(current.courseCatalog, c, current.uni))) ??
          list[0];
        if (withCatalog) {
          setDetailCourseId(withCatalog.id);
        } else if (current.courseCatalog[0]) {
          const seed = current.courseCatalog[0];
          const courseId = current.onAddCourse({
            day: seed.day,
            period: seed.period,
            name: seed.title,
            room: seed.room,
            prof: seed.professor,
            credits: seed.credits,
            colorIdx: 0,
            grade: 'A+',
            category: seed.category,
            courseCode: seed.courseCode,
            absences: 0,
            examInfo: seed.examInfo,
            reviews: seed.userReviews.map((r) => r.comment),
          });
          setDetailCourseId(courseId);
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
      const result = await syncTimetableToDeviceCalendar({
        uni: props.uni,
        faculty: props.faculty,
        semester: archiveLabelInput,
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
  useOverlayLock(semesterArchiveOpen, () => setSemesterArchiveOpen(false));
  useOverlayLock(shareOpen, () => setShareOpen(false));
  useOverlayLock(Boolean(detailCourseId), () => setDetailCourseId(null));
  useOverlayLock(Boolean(addSlot), () => setAddSlot(null));
  useOverlayLock(apiKeyRequiredOpen, () => setApiKeyRequiredOpen(false));
  useOverlayLock(Boolean(calendarSyncPopupResult), () => setCalendarSyncPopupResult(null));

  const courses = props.plans[props.activePlan] ?? EMPTY_TIMETABLE;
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
  const palette = props.themeMode === 'dark' ? TT_COLORS_DARK : TT_COLORS;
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
  const studentCapSpec = getSemesterCapForStudent(props.uni, props.faculty, props.year);
  const representativeCap = studentCapSpec.capLimit || getDefaultCapForUniversity(props.uni);
  const effectiveCapLimit = props.graduationSettings.capLimit || representativeCap;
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
  const nextHudText = nextHudCourse
    ? `${DAYS[nextHudCourse.day] ?? '土'}${formatCoursePeriodLabel(nextHudCourse)}${
        liveTimetableStatus.window
          ? ` (${liveTimetableStatus.mode === 'in_progress'
              ? `${liveTimetableStatus.window.startLabel}~${liveTimetableStatus.window.endLabel}`
              : liveTimetableStatus.window.startLabel})`
          : ''
      } ${nextHudCourse.name}${cleanRoomLabel(nextHudCourse.room) ? ` / ${cleanRoomLabel(nextHudCourse.room)}` : ''}`
    : '登録なし（+ から講義を追加）';

  useEffect(() => {
    setAddSlotQuery('');
    setNewSpanPeriods(1);
  }, [addSlot]);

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
        overallRating: IS_DEMO_SEED_ENABLED ? 4.2 : 0,
        easinessRating: IS_DEMO_SEED_ENABLED ? 4.0 : 0,
        reviewCount: IS_DEMO_SEED_ENABLED && s.sampleReview ? 1 : 0,
      });
    }

    const all = Array.from(byCode.values());
    const q = addSlotQuery.trim();
    const matched = q
      ? all.filter((item) =>
          courseMatchesSearchQuery(
            [item.title, item.professor, item.courseCode, item.room, item.campus, ...item.tags],
            q
          )
        )
      : all;

    matched.sort((a, b) => {
      const aExact = a.day === addSlot.day && a.period === addSlot.period ? 1 : 0;
      const bExact = b.day === addSlot.day && b.period === addSlot.period ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return b.overallRating - a.overallRating;
    });

    return q ? matched.slice(0, 30) : matched.slice(0, 12);
  }, [addSlot, addSlotQuery, props.courseCatalog, props.uni, syllabusList]);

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
        ensureUiFontsReady(),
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

          ctx.fillStyle = '#FDFDFB';
          drawRoundedRect(ctx, gx, gy, gw, gh, 24);
          ctx.fill();
          ctx.save();
          ctx.clip();
          drawEditorialScreenGrain(ctx, scr.canvasW, scr.canvasH);
          ctx.restore();
          ctx.strokeStyle = '#D4D4D8';
          ctx.lineWidth = 2;
          ctx.stroke();

          // Day Header Row
          DAYS.forEach((d, i) => {
            const cx = gx + leftW + i * colW;
            ctx.fillStyle = '#111111';
            ctx.font = `700 27px ${uiFont}`;
            ctx.textAlign = 'center';
            ctx.fillText(d, cx + colW / 2, gy + headH * 0.7);
            ctx.textAlign = 'left';

            ctx.strokeStyle = '#F0F0F2';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(cx, gy);
            ctx.lineTo(cx, gy + gh);
            ctx.stroke();
          });

          // Header horizontal divider
          ctx.strokeStyle = '#E4E4E7';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(gx, gy + headH);
          ctx.lineTo(gx + gw, gy + headH);
          ctx.stroke();

          visiblePeriods.forEach((p, r) => {
            const ry = gy + headH + r * rowH;
            if (r > 0) {
              ctx.strokeStyle = '#F0F0F2';
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.moveTo(gx, ry);
              ctx.lineTo(gx + gw, ry);
              ctx.stroke();
            }

            // Period column
            ctx.fillStyle = '#111111';
            ctx.font = `700 28px ${uiFont}`;
            ctx.textAlign = 'center';
            ctx.fillText(String(p.num), gx + leftW / 2, ry + rowH * 0.5);
            ctx.fillStyle = '#71717A';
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
                const col = TT_COLORS[course.colorIdx] ?? TT_COLORS[0];
                const tileX = cx + 2.5;
                const tileY = ry + 3.5;
                const tileW = colW - 5;
                const tileH = rowH * spanRows - 7;

                drawCanvasPastelCrayonCell(ctx, tileX, tileY, tileW, tileH, 16, col.bg);

                // Left ink accent stripe
                ctx.fillStyle = col.ink;
                drawRoundedRect(ctx, tileX + 4.5, tileY + 8, 3.5, tileH - 16, 2);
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
                  ctx.fillStyle = col.ink;
                  ctx.textBaseline = 'middle';
                  fillEditorialText(ctx, roomLabel, textCenterX, badgeY + badgeHeight / 2, {
                    keepKanaWeight: true,
                  });
                }
                ctx.restore();
              } else {
                ctx.fillStyle = '#D4D4D8';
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
  }, [shareOpen, shareCanvasEl, props.activePlan, props.uni, uniMeta.shortName, props.faculty, scaleSpec.max, courses, gpa, totalCredits, effectiveCapLimit, displayPeriods]);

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
      highlights: courses.slice(0, 3).map((c) => c.name),
    });

  // Synchronous click handlers preserve User Gesture Activation on Samsung Internet & iOS Safari
  const handleDownloadShareImage = () => {
    const filename = `komanavi-timetable-plan-${props.activePlan}.png`;
    if (isIosDevice() && sharePreviewUrl) {
      const outcome = saveOrShareViralCardSync(buildTimetableShareSpec(), sharePreviewUrl, 'share');
      if (outcome === 'shared') {
        props.onToast?.('「画像を保存」で写真アプリに保存できます');
        return;
      }
    }

    const ok = sharePreviewUrl
      ? saveDataUrlPngSync(sharePreviewUrl, filename)
      : shareCanvasEl
        ? saveCanvasAsPngSync(shareCanvasEl, filename)
        : false;
    if (ok) {
      props.onToast?.('高画質時間割画像 (PNG) を保存しました');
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
    if (outcome === 'shared') {
      props.onToast?.('シェアシートを開きました');
    } else if (outcome === 'downloaded') {
      props.onToast?.('高画質時間割画像 (PNG) を保存しました');
    } else {
      props.onToast?.('共有できない場合は「PNGとして保存」をお使いください');
    }
  };

  const handlePickSyllabus = (entry: SyllabusCourseEntry) => {
    if (!addSlot) return;
    void hapticLight();
    const distinctColor = pickDistinctDayColor(courses, addSlot.day);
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
    if (res.alreadyUpgraded) {
      props.onToast?.('分析済みの内容を表示しました');
    } else if (upgrade || forceRefresh) {
      props.onToast?.(`${res.attribution} で更新しました`);
    }
  };

  useEffect(() => {
    if (!activeCourse || resolvedExamTips.length >= 8 || examTipsRefreshing) return;
    void handleRefreshLinkedExamTips(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCourse?.id, activeCourseCacheKey]);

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

  const handleCopyAiOutput = async () => {
    if (!aiOutput) return;
    try {
      await navigator.clipboard.writeText(aiOutput);
      setCopiedAiAnswer(true);
      setTimeout(() => setCopiedAiAnswer(false), 1800);
      props.onToast?.('回答をコピーしました');
    } catch {
      props.onToast?.('コピーに失敗しました');
    }
  };

  const getActiveByokKey = () =>
    props.byokGeminiKey?.trim() ||
    (typeof window !== 'undefined' ? localStorage.getItem('komanavi_byok_api_key')?.trim() ?? '' : '');

  const runHybridAiTutor = async (
    mode: 'report' | 'pass_plan' | 'summary' | 'weekly' | 'exam_plan' | 'ask'
  ) => {
    if (!activeCourse) return;
    if (mode === 'ask' && !aiPrompt.trim()) return;
    const byokKey = getActiveByokKey();
    if (!byokKey && !isMasterUser) {
      setApiKeyRequiredOpen(true);
      return;
    }
    const provider: ByokAiProvider = props.byokAiProvider ?? 'gemini';

    if (mode === 'exam_plan') {
      setAiLoading(true);
      const res = await runPlanExamPlanner({
        provider,
        apiKey: byokKey,
        uni: props.uni,
        activePlan: props.activePlan,
        daysLeft: 7,
        courses: courses.map((c) => {
          const cat = findCatalogEntryForCourse(props.courseCatalog, c);
          return {
            id: c.id,
            name: c.name,
            credits: c.credits,
            grade: c.grade,
            actualGrade: c.actualGrade,
            absences: c.absences,
            examInfo: c.examInfo,
            evalBreakdown: cat?.evalBreakdown,
          };
        }),
      });
      setAiLoading(false);
      setCopiedAiAnswer(false);
      setAiOutput(`【${res.attributionLabel}】\n${res.text}`);
      return;
    }

    const modeTitle =
      mode === 'report'
        ? '今週のレポート構成アウトライン'
        : mode === 'pass_plan'
          ? 'F回避・目標達成コーチ（GPA×欠席シミュレーション）'
          : mode === 'summary'
            ? 'AI要点整理・過去問対策'
            : mode === 'weekly'
              ? '週間時間割・CAP負荷バランス診断'
              : aiPrompt.trim();

    const weeklySummary = courses
      .map((c) => `${DAYS[c.day]}${c.period} ${c.name} · ${c.credits}単位 · ${c.examInfo}`)
      .join(' / ');

    setAiLoading(true);
    const userPrompt =
      mode === 'weekly'
        ? `現在の履修Plan ${props.activePlan} 合計${totalCredits}/${props.graduationSettings.capLimit}単位 現GPA ${gpa}: ${weeklySummary}\nテスト集中・空きコマ活用・落単リスクの観点で日本語で診断してください。`
        : buildStructuredPromptForCourse(modeTitle);
    const res = await generateWithPreferredAi({
      userProvider: provider,
      userApiKey: byokKey,
      systemPrompt: `${props.uni}の成績攻略・履修管理に詳しい大学生メンターとして、見やすい改行・箇条書きで簡潔に回答してください。`,
      userPrompt,
    });
    setAiLoading(false);
    setCopiedAiAnswer(false);
    if (res.ok && res.text && (res.source === 'user-byok' || isMasterUser)) {
      setAiOutput(`【${res.attributionLabel}】\n${res.text}`);
      if (mode === 'ask') setAiPrompt('');
      return;
    }

    setAiOutput(
      res.error
        ? `個人API呼び出しエラー: ${res.error}\nマイページの「マイAI API 連携」でAPIキー設定をご確認ください。`
        : '登録済みの個人APIに接続できませんでした。APIキーまたは通信環境をご確認ください。'
    );
  };

  const runByokDrillInTutor = async (toolId: ByokExclusiveToolId, label: string) => {
    if (!activeCourse) return;
    const byokKey = getActiveByokKey();
    if (!byokKey && !isMasterUser) {
      setApiKeyRequiredOpen(true);
      return;
    }
    setAiLoading(true);
    if (!byokKey && isMasterUser) {
      const res = await generateWithPreferredAi({
        userProvider: props.byokAiProvider ?? 'gemini',
        systemPrompt: 'あなたは日本の大学生向け履修・試験対策の専門チューターです。日本語で実践的なガイドを作成してください。',
        userPrompt: `大学: ${linkedCatalog?.universityName || props.uni}\n講義名: ${activeCourse.name}\n担当教員: ${activeCourse.prof}\n評価基準: ${linkedCatalog?.evalBreakdown ?? activeCourse.examInfo}\n試験情報: ${activeCourse.examInfo}\n\nツール「${label}」の内容を作成してください。`,
      });
      setAiLoading(false);
      setCopiedAiAnswer(false);
      setAiOutput(res.ok && res.text ? `【${label} · ${res.attributionLabel}】\n${res.text}` : `【${label}】\n${buildStructuredPromptForCourse(label)}`);
      return;
    }
    const res = await runUserByokExclusiveTool({
      toolId,
      provider: props.byokAiProvider ?? 'gemini',
      apiKey: byokKey,
      universityName: linkedCatalog?.universityName || props.uni,
      courseTitle: activeCourse.name,
      professor: activeCourse.prof,
      evalBreakdown: linkedCatalog?.evalBreakdown ?? activeCourse.examInfo,
      examInfo: activeCourse.examInfo,
      summaryJp: linkedCatalog?.summary.jp ?? `${activeCourse.name}（${activeCourse.prof}）`,
    });
    setAiLoading(false);
    setCopiedAiAnswer(false);
    if (res.ok && res.text) {
      setAiOutput(`【${label} · ${res.modelUsed ?? '個人API'}】\n${res.text}`);
    } else {
      setAiOutput(res.error ?? '生成に失敗しました。APIキーをご確認ください。');
    }
  };

  const runNoteQuizInTutor = async () => {
    if (!activeCourse) return;
    const byokKey = getActiveByokKey();
    if (!byokKey && !isMasterUser) {
      setApiKeyRequiredOpen(true);
      return;
    }
    setAiLoading(true);
    if (!byokKey && isMasterUser) {
      const res = await generateWithPreferredAi({
        userProvider: props.byokAiProvider ?? 'gemini',
        systemPrompt: '日本の大学生向けに講義資料を要約し、予想クイズを3問作成してください。',
        userPrompt: `科目「${activeCourse.name}」の資料を要約し予想小テスト3問を作成してください。\n${noteQuizText.trim() || '(シラバス・講義情報ベース)'}`,
      });
      setAiLoading(false);
      setCopiedAiAnswer(false);
      if (res.ok && res.text) {
        setAiOutput(`【ノート1分要約・予想クイズ · ${res.attributionLabel}】\n${res.text}`);
        setNoteQuizOpen(false);
      } else {
        setAiOutput(res.error ?? 'ノート解析に失敗しました。');
      }
      return;
    }
    const res = await runNoteSummaryAndQuizWithByok({
      provider: props.byokAiProvider ?? 'gemini',
      apiKey: byokKey,
      courseTitle: activeCourse.name,
      noteText: noteQuizText,
      imageDataUrl: noteQuizImage,
    });
    setAiLoading(false);
    setCopiedAiAnswer(false);
    if (res.ok && res.text) {
      setAiOutput(`【ノート1分要約・予想クイズ · ${res.modelUsed ?? '個人API'}】\n${res.text}`);
      setNoteQuizOpen(false);
    } else {
      setAiOutput(res.error ?? 'ノート解析に失敗しました。');
    }
  };

  const requestClearAllCourses = () => {
    if (clearingAll || courses.length === 0) return;
    setPendingConfirm({
      title: `Plan ${props.activePlan} の講義をすべて削除しますか？`,
      message: `登録中の ${courses.length}科目を時間割からすべて削除します（他のプランは保持されます）。この操作は元に戻せません。`,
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
              props.onToast?.(`Plan ${props.activePlan} の講義をすべて削除しました`);
            } else {
              props.onToast?.('講義の一括削除に失敗しました。通信状況を確認して再試行してください。');
            }
          } finally {
            setClearingAll(false);
          }
        })();
      },
    });
  };

  return (
    <div className="h-full overflow-y-auto no-scrollbar pb-3 flex flex-col bg-[var(--kn-surface)]">
      <AppHeader
        variant="default"
        title="時間割"
        right={
          <>
            <button
              type="button"
              aria-label={`課題一覧${incompleteTaskCount > 0 ? `（未完了${incompleteTaskCount}件）` : ''}`}
              onClick={() => setTaskOverviewOpen(true)}
              className="min-h-[36px] px-2.5 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-colors kn-press"
            >
              <AppIcon name="note" className="w-3.5 h-3.5 text-[var(--kn-text-secondary)]" />
              {incompleteTaskCount > 0 && (
                <span className="font-num text-[11px] font-bold text-[var(--kn-text-primary)] leading-none">
                  {incompleteTaskCount > 99 ? '99+' : incompleteTaskCount}
                </span>
              )}
            </button>
            <button
              type="button"
              data-tutorial-target="tutorial-course-search-btn"
              onClick={() => props.onOpenCourseSearch()}
              className="min-h-[36px] px-3 py-1.5 rounded-full bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-colors kn-press"
            >
              <AppIcon name="search" className="w-3.5 h-3.5" />
              <span>講義検索</span>
            </button>
            <button
              type="button"
              data-tutorial-target="tutorial-timetable-import"
              aria-label="時間割の管理・取込メニュー"
              onClick={() => setToolsMenuOpen(true)}
              className="min-h-[36px] px-2.5 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[12px] font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-0.5 transition-colors kn-press"
            >
              <span>管理</span>
              <AppIcon name="chevronDown" className="w-3.5 h-3.5 text-[var(--kn-text-secondary)]" />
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

      {totalCredits > effectiveCapLimit && (
        <div className="mx-3.5 mt-1.5 px-3.5 py-2.5 rounded-2xl bg-[#FEF2F2] flex items-center justify-between gap-2 text-[11px]">
          <span className="font-bold text-[#DC2626] inline-flex items-center gap-1.5">
            <AppIcon name="alert" className="w-3.5 h-3.5 shrink-0" />
            <span>
              Plan {props.activePlan} が履修CAP上限（{studentCapSpec.basisLabel}{' '}
              <span className="font-num">{effectiveCapLimit}</span>単位）を
              <span className="font-num">{totalCredits - effectiveCapLimit}</span>単位超過しています
            </span>
          </span>
        </div>
      )}

      {campusTravelConflicts.length > 0 && (
        <div className="mx-3.5 mt-1.5 rounded-xl bg-[#FEF3C7] px-3 py-2 text-[11px] font-semibold text-[#92400E]">
          キャンパス移動時間不足注意（例: {campusTravelConflicts[0].fromCampus} → {campusTravelConflicts[0].toCampus}）
        </div>
      )}

      {/* Full-Width Pure-White Control Strip: Live Next-Class HUD + Plan A/B/C + GPA & CAP */}
      <div className="bg-[var(--kn-surface)] px-3.5 pt-2 pb-3 space-y-2.5 shrink-0">
        <button
          type="button"
          disabled={!nextHudCourse}
          onClick={() => {
            if (!nextHudCourse) return;
            setAiOutput(null);
            setAiPrompt('');
            setDetailCourseId(nextHudCourse.id);
          }}
          className="w-full pb-2 border-b border-[var(--kn-border-subtle)] flex items-center gap-2 text-left disabled:cursor-default kn-press"
        >
          <span
            className={`inline-flex items-center gap-1 text-[11px] font-bold shrink-0 ${
              liveTimetableStatus.mode === 'in_progress'
                ? 'text-[#059669]'
                : 'text-[var(--kn-text-muted)]'
            }`}
          >
            {liveTimetableStatus.mode === 'in_progress' && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#059669] animate-pulse" aria-hidden="true" />
            )}
            <span>{liveTimetableStatus.badgeText}</span>
          </span>
          {liveTimetableStatus.countdownText && (
            <span
              className={`font-num text-[10px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${
                liveTimetableStatus.mode === 'in_progress'
                  ? 'bg-[#ECFDF5] text-[#059669]'
                  : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
              }`}
            >
              {liveTimetableStatus.countdownText}
            </span>
          )}
          <NextClassTicker text={nextHudText} />
        </button>

        <div className="flex items-center gap-1 bg-[var(--kn-surface-subtle)] p-1 rounded-[var(--kn-radius-sm)]">
          {enabledPlans.map((p) => (
            <button
              key={p}
              onClick={() => props.onSelectPlan(p)}
              className={`flex-1 py-1.5 px-2 rounded-[10px] font-num text-[12px] font-bold whitespace-nowrap shrink-0 text-center transition-colors ${
                props.activePlan === p
                  ? 'bg-[var(--kn-surface)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-xs)]'
                  : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
              }`}
            >
              Plan {p}
            </button>
          ))}
          {enabledPlans.length < 3 && (
            <button
              type="button"
              onClick={() => {
                setEnabledPlans(['A', 'B', 'C']);
                props.onSelectPlan('C');
                props.onToast?.('Plan C を追加しました（最大3プラン）');
              }}
              className="py-1.5 px-2.5 rounded-[10px] font-num text-[11px] font-bold text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface)] whitespace-nowrap shrink-0 transition-colors"
            >
              + プラン追加
            </button>
          )}
        </div>

        <div className="w-full flex items-center gap-2 font-num text-[12px]">
          <button
            type="button"
            onClick={() => setGpaModalOpen(true)}
            className="flex-1 min-w-0 flex items-center gap-2 hover:opacity-85 transition-opacity smooth-tap"
          >
            <div className="flex-1 px-3 py-1.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] flex items-center justify-center whitespace-nowrap shrink-0">
              <span className="text-[var(--kn-text-secondary)]">GPA</span>
              <span className="font-bold text-[var(--kn-text-primary)] ml-1.5">{gpa}</span>
              <span className="text-[var(--kn-text-secondary)] text-[11px]">/{scaleSpec.max.toFixed(1)}</span>
            </div>
            <div className="flex-1 px-3 py-1.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] flex items-center justify-center whitespace-nowrap shrink-0">
              <span className="text-[var(--kn-text-secondary)]">CAP</span>
              <span
                className={`font-bold ml-1.5 ${
                  totalCredits > effectiveCapLimit ? 'text-[var(--kn-status-danger)]' : 'text-[var(--kn-text-primary)]'
                }`}
              >
                {totalCredits}
              </span>
              <span className="text-[var(--kn-text-secondary)] text-[11px]">/{effectiveCapLimit}</span>
            </div>
          </button>
        </div>
      </div>

      <div className="h-2.5 bg-[var(--kn-bg)] shrink-0" aria-hidden="true" />

      <div
        ref={ttGridRef}
        data-no-chapter-swipe={ttDragState ? 'strict' : undefined}
        className={`flex-1 shrink-0 flex flex-col w-full max-w-full overflow-x-hidden bg-[var(--kn-surface)] ${ttDragState ? 'select-none' : ''}`}
        style={ttDragState ? { touchAction: 'none' } : undefined}
      >
        <div className="w-full flex-1 flex flex-col overflow-hidden">
          <div className="grid grid-cols-[36px_repeat(5,minmax(0,1fr))] border-b border-[var(--kn-border-subtle)] bg-[#F8F9FB] shrink-0">
            <div className="w-9 py-1.5 text-center font-num text-[11px] font-semibold text-[var(--kn-text-secondary)]">限</div>
            {DAYS.map((d, idx) => {
              const isTodayJst = idx === liveTimetableStatus.jst.dayIndex;
              return (
                <div
                  key={d}
                  className={`py-1.5 text-center text-[12px] font-bold border-l border-[var(--kn-border-subtle)] flex items-center justify-center gap-1 ${
                    isTodayJst ? 'text-[#111111]' : 'text-[var(--kn-text-primary)]'
                  }`}
                >
                  <span>{d}</span>
                  {isTodayJst && (
                    <span
                      title="今日"
                      className="w-1.5 h-1.5 rounded-full bg-[#059669] shrink-0"
                    />
                  )}
                </div>
              );
            })}
          </div>

          <div
            className="flex-1 grid grid-cols-[36px_repeat(5,minmax(0,1fr))]"
            style={{ gridTemplateRows: `repeat(${displayPeriods.length}, minmax(50px, 1fr))` }}
          >
            {displayPeriods.map((per, rowIdx) => {
              const isCurrentPeriod = per.num === liveTimetableStatus.activePeriodNum;
              return (
              <React.Fragment key={per.num}>
                <div
                  style={{ gridColumn: 1, gridRow: rowIdx + 1 }}
                  className={`w-9 py-1.5 flex flex-col items-center justify-center overflow-hidden ${
                    isCurrentPeriod ? 'bg-[#ECFDF5]' : 'bg-[#F8F9FB]'
                  } ${
                    rowIdx > 0 ? 'border-t border-[var(--kn-border-subtle)]' : ''
                  }`}
                >
                  <span className={`font-num text-[11px] leading-none font-bold ${isCurrentPeriod ? 'text-[#059669]' : 'text-[var(--kn-text-primary)]'}`}>{per.num}</span>
                  <span className={`font-num text-[9.5px] leading-none tracking-[-0.04em] whitespace-nowrap mt-1 ${isCurrentPeriod ? 'text-[#059669]' : 'text-[var(--kn-text-secondary)]'}`}>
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
                          const hasOwnSyllabus =
                            props.courseCatalog.some((item) => item.universityName === props.uni) ||
                            syllabusList.length > 0;
                          setAddMode(hasOwnSyllabus ? 'syllabus' : 'manual');
                          setNewColorIdx(pickDistinctDayColor(courses, dayIdx));
                          setAddSlot({ day: dayIdx, period: per.num });
                        }}
                        aria-label={`${dayLabel}曜${per.num}限に講義追加`}
                        className={`border-l border-[var(--kn-border-subtle)] ${
                          rowIdx > 0 ? 'border-t' : ''
                        } flex items-center justify-center transition-colors duration-150 ${
                          isHoverTarget
                            ? 'bg-[#111111]/10 ring-2 ring-inset ring-[var(--kn-border-focus)] text-[var(--kn-text-primary)]'
                            : 'text-[var(--kn-text-muted)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-bg)]'
                        }`}
                      >
                        {isHoverTarget ? (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]">
                            移動
                          </span>
                        ) : (
                          <span className="text-[14px] font-medium opacity-55">+</span>
                        )}
                      </button>
                    );
                  }

                  const col = palette[c.colorIdx] ?? palette[0];
                  const isDraggingThis = ttDragState?.course.id === c.id;
                  const isPressingThis = ttPressCourseId === c.id && !ttDragState;
                  const isBounceTarget = ttDropBounceId === c.id;
                  const routineKey = buildCourseRoutineKey(c, props.uni);
                  const attEval = evaluateAttendanceState(getAttendanceRecord(c));
                  const upcomingTaskCount = countUpcomingTasksWithin7Days(routineStore.tasks, routineKey, liveNowDate);
                  const isLiveInProgress =
                    liveTimetableStatus.mode === 'in_progress' && liveTimetableStatus.course?.id === c.id;
                  const isLiveNextToday =
                    liveTimetableStatus.mode === 'upcoming_today' && liveTimetableStatus.course?.id === c.id;

                  return (
                    <div
                      key={`${dayLabel}-${per.num}`}
                      data-tt-cell="true"
                      data-tt-day={dayIdx}
                      data-tt-period={per.num}
                      data-tutorial-target="tutorial-timetable-course"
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
                      className={`border-l border-[var(--kn-border-subtle)] ${
                        rowIdx > 0 ? 'border-t' : ''
                      } p-0.5 sm:p-1 cursor-pointer relative select-none transition-transform duration-150 ${
                        isPressingThis ? 'scale-[0.95]' : ''
                      } ${isHoverTarget ? 'scale-[1.04] z-10' : ''} ${isBounceTarget ? 'tt-drop-pop' : ''}`}
                    >
                      <div
                        className={`crayon-timetable-cell relative flex h-full w-full min-w-0 flex-col justify-center gap-1 rounded-xl px-1.5 pl-2 py-2 before:pointer-events-none before:absolute before:inset-y-1.5 before:left-0.5 before:w-[2px] before:rounded-full before:bg-current before:opacity-80 kn-press transition-opacity duration-150 ${
                          c.status === 'cancelled'
                            ? 'opacity-65 ring-1 ring-[#EF4444]/60'
                            : isLiveInProgress
                              ? 'ring-[1.5px] ring-[#059669]'
                              : isLiveNextToday
                                ? 'ring-1 ring-[#111111]/30'
                                : c.status === 'makeup'
                                  ? 'ring-1 ring-[#0284C7]/60'
                                  : ''
                        } ${isDraggingThis ? 'opacity-25 scale-95 ring-1 ring-dashed ring-[#71717A]' : ''} ${
                          isHoverTarget ? 'ring-2 ring-[#111111] shadow-md' : ''
                        }`}
                        style={{ backgroundColor: col.bg, color: col.ink }}
                      >
                        {isLiveInProgress && (
                          <span
                            title="授業中"
                            className="absolute top-1 left-1.5 w-1.5 h-1.5 rounded-full bg-[#059669] animate-pulse pointer-events-none"
                          />
                        )}
                        {(attEval.status !== 'safe' || upcomingTaskCount > 0) && (
                          <div className="absolute top-1 right-1 flex items-center gap-0.5 pointer-events-none">
                            {attEval.status !== 'safe' && (
                              <span
                                title={attEval.badgeText}
                                className={`w-1.5 h-1.5 rounded-full ${
                                  attEval.status === 'danger' ? 'bg-[#EF4444]' : 'bg-[#F59E0B]'
                                }`}
                              />
                            )}
                            {upcomingTaskCount > 0 && (
                              <span className="font-num text-[8px] font-bold leading-none px-1 py-[1.5px] rounded-full bg-[#111111] text-[#FFFFFF]">
                                {upcomingTaskCount > 9 ? '9+' : upcomingTaskCount}
                              </span>
                            )}
                          </div>
                        )}
                        <div className="space-y-0.5">
                          {rowSpan > 1 && (
                            <div className="font-num text-[8.5px] font-bold opacity-80 leading-none text-left">
                              {formatCoursePeriodLabel(c)}
                            </div>
                          )}
                          <div
                            className={`text-left font-semibold ${
                              c.name.length > 9 ? 'text-[9.5px] leading-tight' : 'text-[10.5px] leading-snug'
                            } ${rowSpan > 1 ? 'line-clamp-4' : 'line-clamp-2'} break-words ${
                              c.status === 'cancelled' ? 'line-through' : ''
                            }`}
                          >
                            {c.name}
                          </div>
                        </div>
                        <div className="text-center">
                          {isHoverTarget ? (
                            <span className="font-num text-[8.5px] font-bold px-1.5 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF]">
                              入替
                            </span>
                          ) : (
                            cleanRoomLabel(c.room) && (
                            <TimetableRoomMarquee room={cleanRoomLabel(c.room)} />
                            )
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </React.Fragment>
              );
            })}
          </div>
        </div>

        <div className="h-2.5 bg-[var(--kn-bg)]" aria-hidden="true" />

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

        <div className="px-3.5 pt-2.5 flex justify-end">
          <button
            type="button"
            disabled={clearingAll || courses.length === 0}
            onClick={requestClearAllCourses}
            aria-label={`Plan ${props.activePlan} の講義をすべて削除`}
            className="px-3 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] hover:bg-[#FEF2F2] text-[#DC2626] font-sans text-[11px] font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1 disabled:opacity-40 transition-colors kn-press"
          >
            <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 6h18" />
              <path d="M8 6V4h8v2" />
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
            </svg>
            <span>全削除</span>
          </button>
        </div>

        <AdMobBannerPreview className="mt-3 px-3.5" />
      </div>

      {/* Floating Drag Ghost + Slide-Up Bottom Trash Zone during Long-Press Drag */}
      {ttDragState && (
        <ModalPortal>
          <div className="absolute inset-0 z-50 pointer-events-none select-none overflow-hidden">
            {/* Floating Course Tile Ghost */}
            {(() => {
              const dragCol = palette[ttDragState.course.colorIdx] ?? palette[0];
              return (
                <div
                  className={`fixed pointer-events-none z-50 rounded-xl px-2.5 py-1.5 flex flex-col justify-between before:pointer-events-none before:absolute before:inset-y-1.5 before:left-1 before:w-[2px] before:rounded-full before:bg-current before:opacity-80 transition-transform duration-100 ${
                    ttDragState.overTrash
                      ? 'scale-90 opacity-85 ring-2 ring-[#EF4444]'
                      : 'crayon-timetable-cell scale-[1.08] rotate-[1.5deg]'
                  }`}
                  style={{
                    left: ttDragState.clientX - ttDragState.offsetX,
                    top: ttDragState.clientY - ttDragState.offsetY,
                    width: Math.max(64, ttDragState.cardW),
                    height: Math.max(64, ttDragState.cardH),
                    backgroundColor: ttDragState.overTrash ? '#FEE2E2' : dragCol.bg,
                    color: ttDragState.overTrash ? '#B91C1C' : dragCol.ink,
                    boxShadow: '0 20px 36px -8px rgba(17, 17, 17, 0.28)',
                  }}
                >
                  <div className="text-[10.5px] font-bold leading-tight line-clamp-2">
                    {ttDragState.course.name}
                  </div>
                  <div className="text-[8.5px] font-bold truncate opacity-90">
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
                  backgroundColor: ttDragState.overTrash ? '#DC2626' : '#18181B',
                  borderColor: ttDragState.overTrash ? '#991B1B' : '#3F3F46',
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
            <div onClick={() => setShareOpen(false)} className="absolute inset-0 bg-[#111111]/35 anim-fade" />
            <div
              ref={shareSheet.sheetRef}
              {...shareSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(shareSheet.isFullscreen, shareSheet.hasSheetInteracted, 'max-h-[90dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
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
                    <p className="kn-meta truncate mt-0.5">選択中のプランを高画質PNG画像として保存</p>
                  </div>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={() => setShareOpen(false)}
                    className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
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
                      高画質画像を生成中...
                    </div>
                  )}
                </div>
                <div className="mt-auto shrink-0 space-y-2.5">
                  <p className="text-[11px] text-[var(--kn-text-secondary)] text-center">
                    ※ iPhone/iPadでは画像を長押しして「写真に追加」もできます
                  </p>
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
          <div onClick={() => setDetailCourseId(null)} className="absolute inset-0 bg-[#111111]/35 anim-fade" />
          <div
            ref={courseSheet.sheetRef}
            {...courseSheet.bodyHandlers}
            className={`${getExpandableSheetFrameClass(courseSheet.isFullscreen, courseSheet.hasSheetInteracted, 'max-h-[88dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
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
                    className={`inline-block font-num text-[11px] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0 ${
                      (
                        [
                          'crayon-pink-badge',
                          'crayon-green-badge',
                          'crayon-amber-badge',
                          'crayon-blue-badge',
                          'crayon-purple-badge',
                          'crayon-yellow-badge',
                          'crayon-amber-badge',
                          'crayon-neutral-badge',
                        ] as const
                      )[Math.abs(activeCourse.colorIdx ?? 0) % 8]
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
                    <div className="inline-flex items-center gap-0.5 bg-[var(--kn-surface-subtle)] p-0.5 rounded-full shrink-0">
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
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors smooth-tap ${
                              isActiveStatus
                                ? st.id === 'cancelled'
                                  ? 'crayon-pink-badge'
                                  : st.id === 'makeup'
                                    ? 'bg-[#0284C7] text-[#FFFFFF]'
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
                        props.onToast?.('Googleカレンダーの予定作成画面を開きました');
                      }}
                      className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-colors"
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
                        className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-colors"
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
                    className="px-3 py-1.5 rounded-full bg-[var(--kn-surface-subtle)] text-[11px] font-bold text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] whitespace-nowrap shrink-0 transition-colors smooth-tap"
                  >
                    まとめ
                  </button>
                  <button
                    onClick={() => setDetailCourseId(null)}
                    aria-label="閉じる"
                    className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Scrollable Body (flex-1 min-h-0 overflow-y-auto pt-3) */}
            <div ref={courseSheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-3.5 pb-4 space-y-3.5">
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
                      className={`px-2.5 py-1 rounded-[var(--kn-radius-xs)] text-[11px] font-bold transition-colors ${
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
                    <span className="px-2 py-0.5 rounded-full bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold">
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
                      <div className={`font-num text-[10px] ${active ? 'opacity-80' : 'text-[var(--kn-text-secondary)]'}`}>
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
                          props.onToast?.(
                            spanOpt > 1
                              ? `${formatCoursePeriodLabel({ period: activeCourse.period, spanPeriods: spanOpt })}の連続講義に設定しました`
                              : `${activeCourse.period}限のみの講義に変更しました`
                          );
                        }}
                        className={`px-2.5 py-1 rounded-[var(--kn-radius-xs)] font-num text-[11px] font-bold transition-colors smooth-tap disabled:opacity-40 ${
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

            <div className="kn-card-subtle p-4">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[12px] font-bold text-[var(--kn-text-primary)]">ブロックカラー · 8色</span>
                  <span className={`font-num text-[11px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${activeCourse.colorLocked ? 'crayon-yellow-badge' : 'crayon-neutral-badge'}`}>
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
                          activeCourse.day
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
              <div className="grid grid-cols-8 gap-2">
                {TT_COLORS.map((sw) => (
                  <button
                    key={sw.id}
                    onClick={() => props.onUpdateCourse(activeCourse.id, { colorIdx: sw.id, colorLocked: true })}
                    aria-label={sw.name}
                    className={`h-7 rounded-full border smooth-tap ${
                      activeCourse.colorIdx === sw.id
                        ? 'border-[var(--kn-border-focus)] border-[2px] scale-105'
                        : 'border-[var(--kn-border-subtle)]'
                    }`}
                    style={{ background: sw.bg }}
                  />
                ))}
              </div>
            </div>

            <div className="kn-card p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">講義評価・過去問対策</div>
                  <div className="font-num text-[11px] text-[var(--kn-text-secondary)] truncate">
                    {linkedCatalog
                      ? `${linkedCatalog.academicYear ?? '2026年度'}基準 · レビュー${linkedCatalog.userReviews.length}件 + AI要約`
                      : `試験: ${activeCourse.examInfo}`}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    data-tutorial-target="tutorial-prof-profile-btn"
                    onClick={() => setProfProfileName(activeCourse.prof)}
                    className="px-3 py-1 rounded-full bg-[#111111] text-white text-[11px] font-bold whitespace-nowrap smooth-tap"
                  >
                    教授プロフィール ›
                  </button>
                </div>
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

              {/* App-API 8-item Course Evaluation & Past-Exam Prep (Always visible for ALL courses) */}
              <div className="rounded-[var(--kn-radius-md)] bg-[var(--kn-surface-subtle)] overflow-hidden">
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0 text-left flex-wrap">
                    <span className="text-[12px] font-bold text-[var(--kn-text-primary)] truncate">過去問傾向・AI試験対策</span>
                    <span className="crayon-neutral-badge font-num text-[11px] px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">
                      {resolvedExamTips.length || 8}項目
                    </span>
                    {resolvedExamQualityTier === 'high' && (
                      <span className="crayon-purple-badge text-[11px] px-2 py-0.5 rounded-full font-semibold whitespace-nowrap shrink-0">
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
                        className="px-2.5 py-1 rounded-full bg-[var(--kn-surface)] text-[11px] font-semibold text-[var(--kn-text-primary)] disabled:opacity-50 whitespace-nowrap shrink-0 smooth-tap"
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
                        className="text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-status-danger)] underline whitespace-nowrap shrink-0"
                      >
                        申告
                      </button>
                    )}
                  </div>
                </div>
                <div className="px-3.5 pb-3.5 pt-2 border-t border-[var(--kn-border-subtle)] space-y-2">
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
                        今期受講生シグナル反映（匿名{collectiveSignal.signalCount}件集約）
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

              {/* Always-Open BYOK My AI Tutor (Strictly User API Key Gated) */}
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

              {/* Student Reviews + Dynamic AI Summary */}
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between gap-2">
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
                              '全件の授業レビューと過去問メモの閲覧には、在学生認証（.ac.jp）が必要です。',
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
                            '授業レビューと過去問メモの投稿には、在学生認証（.ac.jp）が必要です。',
                            'レビュー投稿は在学生認証が必要です'
                          );
                          return;
                        }
                        setReviewWriteOpen(true);
                      }}
                      className="text-[11px] font-bold text-[var(--kn-text-primary)] underline smooth-tap"
                    >
                      レビューを投稿 ›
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

                <div className="kn-card-subtle p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-bold text-[var(--kn-text-primary)]">
                      授業評価・対策メモを投稿 · {STANDARD_REVIEW_MIN_CHARS}文字以上
                    </span>
                    <span
                      className={`font-num text-[11px] font-semibold ${
                        reviewInput.trim().length >= STANDARD_REVIEW_MIN_CHARS
                          ? 'text-[var(--kn-status-success)]'
                          : 'text-[var(--kn-text-secondary)]'
                      }`}
                    >
                      {reviewInput.trim().length}/{STANDARD_REVIEW_MIN_CHARS}文字
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStarPickerOpen(true)}
                    className="w-full p-3 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] text-left transition space-y-2 smooth-tap"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-[var(--kn-text-primary)]">評価スコア設定</span>
                      <span className="font-bold text-[var(--kn-text-primary)] underline">星評価を変更 ›</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 font-num text-[11px]">
                      <div className="px-2.5 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] flex items-center justify-between">
                        <span className="text-[var(--kn-text-secondary)]">総合評価</span>
                        <span className="font-bold text-[var(--kn-text-primary)]">★{revOverall}</span>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] flex items-center justify-between">
                        <span className="text-[var(--kn-text-secondary)]">楽単度</span>
                        <span className="font-bold text-[var(--kn-text-primary)]">★{revEasiness}</span>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] flex items-center justify-between">
                        <span className="text-[var(--kn-text-secondary)]">講義充実</span>
                        <span className="font-bold text-[var(--kn-text-primary)]">★{revFulfillment}</span>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] flex items-center justify-between">
                        <span className="text-[var(--kn-text-secondary)]">課題の少なさ</span>
                        <span className="font-bold text-[var(--kn-text-primary)]">★{revWorkload}</span>
                      </div>
                    </div>
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={revAttendance}
                      onChange={(e) => setRevAttendance(e.target.value)}
                      className="bg-[var(--kn-surface)] rounded-[var(--kn-radius-sm)] px-2.5 py-2 text-[12px] font-semibold text-[var(--kn-text-primary)] focus:outline-none"
                    >
                      <option value="毎回確認">出席: 毎回確認</option>
                      <option value="時々確認">出席: 時々確認</option>
                      <option value="課題で代替">出席: 課題代替</option>
                      <option value="自由・確認なし">出席: 確認なし</option>
                    </select>
                    <input
                      type="text"
                      value={revExamFormat}
                      onChange={(e) => setRevExamFormat(e.target.value)}
                      placeholder="試験形式 例: 六法持込可"
                      className="bg-[var(--kn-surface)] rounded-[var(--kn-radius-sm)] px-2.5 py-2 text-[12px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={reviewInput}
                    onChange={(e) => {
                      setReviewInput(e.target.value);
                      if (inlineModError) setInlineModError(null);
                    }}
                    placeholder={`出題傾向・教授の採点スタイルなど（${STANDARD_REVIEW_MIN_CHARS}文字以上）...`}
                    className="w-full bg-[var(--kn-surface)] rounded-[var(--kn-radius-sm)] px-3 py-2 text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--kn-border-focus)] resize-none"
                  />
                  {inlineModError && (
                    <p role="alert" className="px-1 text-[12px] font-semibold text-[#DC2626]">
                      {inlineModError}
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={inlineChecking}
                    onClick={async () => {
                      setInlineModError(null);
                      setInlineChecking(true);
                      const check = await moderateCourseReview({
                        text: reviewInput,
                        isRewardEvent: false,
                        byokProvider: props.byokAiProvider,
                        byokApiKey: getActiveByokKey(),
                      });
                      setInlineChecking(false);
                      if (!check.ok) {
                        setInlineModError(check.error ?? 'レビュー内容を見直してください。');
                        return;
                      }
                      const txt = reviewInput.trim();
                      const courseKey = linkedCatalog?.courseCode ?? activeCourse.courseCode ?? activeCourse.name;
                      const payload = {
                        overall: revOverall,
                        easiness: revEasiness,
                        fulfillment: revFulfillment,
                        workload: revWorkload,
                        attendance: revAttendance,
                        examFormat: revExamFormat,
                        comment: txt,
                      };
                      setPendingConfirm({
                        title: 'このレビューを投稿しますか？',
                        message: `${activeCourse.name}の授業評価・対策メモを公開します。`,
                        confirmLabel: '投稿する',
                        onConfirm: () => {
                          setPendingConfirm(null);
                          props.onAddReview(activeCourse.id, txt);
                          props.onAddCourseReview?.(courseKey, payload);
                          setReviewInput('');
                          props.onToast?.('レビューを投稿しました');
                        },
                      });
                    }}
                    className="w-full h-10 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[13px] font-bold disabled:opacity-60 transition-colors smooth-tap"
                  >
                    {inlineChecking ? 'AI内容チェック中...' : '投稿する'}
                  </button>
                </div>
              </div>
            </div>

            </div>

            {/* Fixed Bottom Footer (shrink-0 + Safe Area) */}
            <div className="shrink-0 px-4 pt-3 safe-sheet-pb sm:pb-3.5 border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface-elevated)]">
              <button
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
                className="w-full h-10 rounded-[var(--kn-radius-md)] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] text-[13px] font-bold whitespace-nowrap shrink-0 transition-colors smooth-tap"
              >
                この講義を削除
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Empty Slot Add Course Modal (Syllabus Quick-Pick with JP/KR/EN AI Summary OR Manual) */}
      {addSlot && (
        <ModalPortal>
          <div ref={addSlotSheet.overlayRef} className={getExpandableSheetOverlayClass(addSlotSheet.isFullscreen, 'z-40')}>
          <div onClick={() => setAddSlot(null)} className="absolute inset-0 bg-[#111111]/35 anim-fade" />
          <div
            ref={addSlotSheet.sheetRef}
            {...addSlotSheet.bodyHandlers}
            className={`${getExpandableSheetFrameClass(addSlotSheet.isFullscreen, addSlotSheet.hasSheetInteracted, 'max-h-[84dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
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
                  onClick={() => setAddSlot(null)}
                  className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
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
                      className={`px-2.5 py-1 rounded-[var(--kn-radius-xs)] font-num text-[11px] font-bold uppercase transition-colors ${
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

                {addSlotCandidates.length === 0 ? (
                  <EmptyStateCard
                    icon="search"
                    title="一致する講義が見つかりませんでした"
                    action={
                      <button
                        type="button"
                        onClick={() => {
                          if (addSlotQuery.trim()) setNewName(addSlotQuery.trim());
                          setAddMode('manual');
                        }}
                        className="kn-btn-primary px-4 py-2 text-[12px] font-bold smooth-tap"
                      >
                        {addSlotQuery.trim()
                          ? `「${addSlotQuery.trim()}」を手入力で1秒登録 ›`
                          : 'このコマを手入力で1秒登録 ›'}
                      </button>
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
                        className="text-[11.5px] font-bold text-[var(--kn-text-primary)] underline shrink-0 smooth-tap"
                      >
                        手入力で1秒登録 ›
                      </button>
                    </div>
                  {addSlotCandidates.map((item) => {
                    const isExactSlot = item.day === addSlot.day && item.period === addSlot.period;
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
                              <span className={`${isExactSlot ? 'crayon-yellow-badge' : 'crayon-neutral-badge'} font-num text-[11px] font-bold px-2 py-0.5 rounded-full`}>
                                {item.campus ? `${item.campus.replace(/キャンパス$/, '')} · ` : ''}{isExactSlot ? '同時限開講' : `${DAYS[item.day] ?? '月'}${item.period}候補`}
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
                            className="px-3.5 py-1.5 rounded-full bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 transition-colors smooth-tap"
                          >
                            追加
                          </button>
                        </div>
                        <p className="text-[12px] text-[var(--kn-text-secondary)] leading-[1.55] line-clamp-2">{item.summary[summaryLang]}</p>
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            {item.tags.slice(0, 3).map((tg) => (
                              tg.startsWith('#') ? (
                                <span key={tg} className="text-[11px] font-medium text-[#2563EB] truncate max-w-[180px]">
                                  {tg}
                                </span>
                              ) : (
                                <span key={tg} className="px-2 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] text-[11px] font-semibold">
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
                  setAddSlot(null);
                }}
                className={`flex flex-col ${addSlotSheet.isFullscreen ? 'flex-1 gap-4 pt-1' : 'gap-3'}`}
              >
                <input
                  type="text"
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="講義名 例: 商法総則"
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
                          className={`py-2 px-2 rounded-[var(--kn-radius-sm)] font-num text-[11.5px] font-bold border transition-colors smooth-tap disabled:opacity-40 ${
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
                  <div className="grid grid-cols-8 gap-2">
                    {TT_COLORS.map((sw) => (
                      <button
                        key={sw.id}
                        type="button"
                        onClick={() => setNewColorIdx(sw.id)}
                        className={`${addSlotSheet.isFullscreen ? 'h-9' : 'h-7'} rounded-full border transition ${
                          newColorIdx === sw.id
                            ? 'border-[var(--kn-border-focus)] border-[2px] scale-105'
                            : 'border-[var(--kn-border-subtle)]'
                        }`}
                        style={{ background: sw.bg }}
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
          <div className="absolute inset-0 z-40 flex items-end justify-center p-0">
            <div onClick={() => setToolsMenuOpen(false)} className="absolute inset-0 bg-[#111111]/35 anim-fade" />
            <div
              ref={toolsSwipe.sheetRef}
              {...toolsSwipe.sheetHandlers}
              className="relative w-full max-w-full bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] rounded-t-[var(--kn-radius-sheet)] shadow-[var(--kn-shadow-sheet)] p-4 safe-sheet-pb anim-up space-y-3"
            >
              <div {...toolsSwipe.handleHandlers} className="w-10 h-1 bg-[var(--kn-border-strong)] rounded-full mx-auto cursor-grab" />
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--kn-border-subtle)]">
                <h3 className="kn-title">時間割管理・便利ツール</h3>
                <button
                  type="button"
                  aria-label="閉じる"
                  onClick={() => setToolsMenuOpen(false)}
                  className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-2">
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
                      選択中のプランを高画質画像として書き出し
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
                      GPAと成績上位ベスト3科目を高画質PNGで保存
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
                        {isNativeApp ? 'カレンダーにワンタップ自動同期' : '端末OSカレンダーへ出力 (.ics)'}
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
                <button
                  type="button"
                  onClick={() => {
                    setToolsMenuOpen(false);
                    setSemesterArchiveOpen(true);
                  }}
                  className="kn-card-subtle w-full p-3.5 hover:bg-[var(--kn-surface-hover)] flex items-center justify-between text-left transition-colors smooth-tap"
                >
                  <div className="min-w-0 pr-2">
                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)] flex items-center gap-2">
                      <AppIcon name="folder" className="w-4 h-4 shrink-0" />
                      <span>学期切替・過去学期アーカイブ</span>
                    </div>
                    <div className="text-[11px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                      履歴保存 · {(props.semesterArchives ?? []).length}学期分を保存済
                    </div>
                  </div>
                  <AppIcon name="chevronRight" className="w-4 h-4 text-[var(--kn-text-muted)] shrink-0" />
                </button>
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

      {semesterArchiveOpen && (
        <ModalPortal>
          <div ref={semesterArchiveSheet.overlayRef} className={getExpandableSheetOverlayClass(semesterArchiveSheet.isFullscreen, 'z-50')}>
            <div onClick={() => setSemesterArchiveOpen(false)} className="absolute inset-0 bg-[#111111]/35 anim-fade" />
            <div
              ref={semesterArchiveSheet.sheetRef}
              {...semesterArchiveSheet.bodyHandlers}
              className={`${getExpandableSheetFrameClass(semesterArchiveSheet.isFullscreen, semesterArchiveSheet.hasSheetInteracted, 'max-h-[84dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
                semesterArchiveSheet.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
              }`}
            >
              <div
                ref={semesterArchiveSheet.headerDragZoneRef}
                {...semesterArchiveSheet.headerHandlers}
                className="px-4 pt-2 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={semesterArchiveSheet.grabberProps} isFullscreen={semesterArchiveSheet.isFullscreen} />
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="kn-title truncate">学期アーカイブ・履歴保存</h3>
                    <p className="kn-meta truncate mt-0.5">現在のPlan {props.activePlan}を過去学期として記録</p>
                  </div>
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={() => setSemesterArchiveOpen(false)}
                    className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                  >
                    <AppIcon name="close" className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="p-4 pb-3 shrink-0">
              {props.onSaveSemesterArchive && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={archiveLabelInput}
                    onChange={(e) => setArchiveLabelInput(e.target.value)}
                    placeholder="例: 2026秋学期"
                    className="kn-input flex-1 min-w-0 px-3 py-2 text-[13px] font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const lbl = archiveLabelInput.trim() || '2026秋学期';
                      props.onSaveSemesterArchive?.(lbl);
                    }}
                    className="px-4 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold shrink-0 transition-colors smooth-tap"
                  >
                    現在を保存
                  </button>
                </div>
              )}
              </div>
              <div ref={semesterArchiveSheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 safe-sheet-pb space-y-2.5">
                {(props.semesterArchives ?? []).length === 0 ? (
                  <EmptyStateCard icon="folder" title="保存済みの過去学期データはありません" />
                ) : (
                  (props.semesterArchives ?? []).map((arch) => {
                    const expanded = viewingArchiveId === arch.id;
                    return (
                      <div key={arch.id} className="kn-card p-3.5 space-y-2.5">
                        <button
                          type="button"
                          onClick={() => setViewingArchiveId(expanded ? null : arch.id)}
                          className="w-full flex items-center justify-between text-left"
                        >
                          <div>
                            <div className="text-[14px] font-bold text-[var(--kn-text-primary)]">{arch.semesterLabel}</div>
                            <div className="font-num text-[11px] text-[var(--kn-text-secondary)]">
                              {arch.courses.length}科目 · {arch.earnedCredits}単位 · GPA {arch.termGpa.toFixed(2)}
                            </div>
                          </div>
                          <AppIcon
                            name="chevronDown"
                            className={`w-4 h-4 text-[var(--kn-text-secondary)] transition-transform ${expanded ? 'rotate-180' : ''}`}
                          />
                        </button>
                        {expanded && (
                          <div className="pt-2.5 border-t border-[var(--kn-border-subtle)] space-y-1.5">
                            {arch.courses.map((c) => (
                              <div key={c.id} className="flex items-center justify-between text-[12px] bg-[var(--kn-surface-subtle)] px-3 py-2 rounded-[var(--kn-radius-sm)]">
                                <span className="font-semibold text-[var(--kn-text-primary)] truncate">
                                  {DAYS[c.day]}{c.period} {c.name}
                                </span>
                                <span className="font-num text-[11px] text-[var(--kn-text-secondary)] shrink-0 ml-2">
                                  {c.actualGrade ?? c.grade} · {c.credits}単位
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {gpaModalOpen && (
        <GpaSimulatorModal
          activePlan={props.activePlan}
          courses={courses}
          settings={props.graduationSettings}
          capBasisLabel={studentCapSpec.basisLabel}
          capBasisNote={studentCapSpec.note}
          recommendedCap={studentCapSpec.capLimit}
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
          onSuccess={({ review, nextStatus, rewardUnlocked }) => {
            setProStatus(nextStatus);
            const code = activeCourse.courseCode ?? linkedCatalog?.courseCode;
            if (code && props.onAddCourseReview) {
              props.onAddCourseReview(code, review);
            } else {
              props.onAddReview(activeCourse.id, review.comment);
            }
            props.onToast?.('在学生レビューを投稿しました');
          }}
          onClose={() => setReviewWriteOpen(false)}
        />
      )}

      <StarRatingPickerModal
        open={starPickerOpen}
        overall={revOverall}
        easiness={revEasiness}
        fulfillment={revFulfillment}
        workload={revWorkload}
        onChange={(next) => {
          setRevOverall(next.overall);
          setRevEasiness(next.easiness);
          setRevFulfillment(next.fulfillment);
          setRevWorkload(next.workload);
        }}
        onClose={() => setStarPickerOpen(false)}
      />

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
              className="absolute inset-0 bg-[#111111]/40 anim-fade"
            />
            <div className="relative w-full max-w-[340px] bg-[var(--kn-surface-elevated)] rounded-[var(--kn-radius-sheet)] border border-[var(--kn-border-subtle)] p-5 shadow-[var(--kn-shadow-sheet)] anim-pop space-y-3 text-center">
              <div className="w-10 h-10 rounded-full bg-[var(--kn-surface-subtle)] mx-auto flex items-center justify-center text-[var(--kn-text-primary)]">
                <AppIcon name="key" className="w-5 h-5" />
              </div>
              <h3 className="kn-title">個人AI APIキーが未登録です</h3>
              <p className="kn-meta leading-[1.6]">
                マイAIチューターはご自身のAPIキーを登録している場合のみ利用できます。設定から登録してください。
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

      {calendarSyncPopupResult && (
        <ModalPortal>
          <div className="absolute inset-0 z-[60] flex items-center justify-center p-5">
            <div
              onClick={() => setCalendarSyncPopupResult(null)}
              className="absolute inset-0 bg-[#111111]/40 anim-fade"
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
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-secondary)] font-num">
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
