'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import {
  COURSE_CATEGORIES,
  DAYS,
  GPA_SCALES,
  PERIODS,
  TT_COLORS,
  TT_COLORS_DARK,
  getEffectiveCourseGrade,
  getGradePoints,
  pickDistinctDayColor,
} from '@/data/constants';
import { findCatalogEntryForCourse, type CourseCatalogItem } from '@/data/courseCatalog';
import { RITSUMEI_SYLLABUS, type SyllabusCourseEntry } from '@/data/syllabus';
import { getDefaultCapForUniversity, getSemesterCapForStudent, getUniversityMeta } from '@/data/universities';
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
import { getUniversityId, isMasterUniversityEmail } from '@/lib/komanaviService';
import { getClassHours } from '@/data/classHours';
import { buildGoogleCalendarCourseUrl, exportTimetableIcs } from '@/lib/native';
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
  fitTextWithEllipsis,
  isIosDevice,
  loadBrandLogoImage,
  loadSketchTemplateImage,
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
}

const EMPTY_TIMETABLE: readonly TimetableCourse[] = [];

function TimetableChapterInner(props: TimetableChapterProps) {
  const isMasterUser = isMasterUniversityEmail(props.userEmail ?? '');
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [autoRecordSignal, setAutoRecordSignal] = useState(0);
  const [inlineReviewSummary, setInlineReviewSummary] = useState<InlineReviewAiSummary | null>(null);
  const [collectiveSignal, setCollectiveSignal] = useState<CourseExamSignalAggregate | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [gpaModalOpen, setGpaModalOpen] = useState(false);
  const [semesterArchiveOpen, setSemesterArchiveOpen] = useState(false);
  const [archiveLabelInput, setArchiveLabelInput] = useState('2026秋学期');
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
    userScope: props.userId || props.userEmail || 'local',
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
        void hapticLight();
        const targetDay = active.hoverDay;
        const targetPeriod = active.hoverPeriod;
        const activeCourses = propsRef.current.plans[propsRef.current.activePlan] ?? [];
        const occupant = activeCourses.find(
          (x) => x.day === targetDay && x.period === targetPeriod && x.id !== dragged.id
        );

        propsRef.current.onUpdateCourse(dragged.id, { day: targetDay, period: targetPeriod });
        if (occupant) {
          propsRef.current.onUpdateCourse(occupant.id, { day: dragged.day, period: dragged.period });
          propsRef.current.onToast?.(`「${dragged.name}」と「${occupant.name}」を入れ替えました`);
        } else {
          propsRef.current.onToast?.(`「${dragged.name}」を${DAYS[targetDay]}${targetPeriod}限へ移動しました`);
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

  useOverlayLock(toolsMenuOpen, () => setToolsMenuOpen(false));
  useOverlayLock(importOpen, () => setImportOpen(false));
  useOverlayLock(gpaModalOpen, () => setGpaModalOpen(false));
  useOverlayLock(semesterArchiveOpen, () => setSemesterArchiveOpen(false));
  useOverlayLock(shareOpen, () => setShareOpen(false));
  useOverlayLock(Boolean(detailCourseId), () => setDetailCourseId(null));
  useOverlayLock(Boolean(addSlot), () => setAddSlot(null));
  useOverlayLock(apiKeyRequiredOpen, () => setApiKeyRequiredOpen(false));

  const courses = props.plans[props.activePlan] ?? EMPTY_TIMETABLE;
  const palette = props.themeMode === 'dark' ? TT_COLORS_DARK : TT_COLORS;
  const scaleSpec = GPA_SCALES[props.graduationSettings.gpaScale];
  const totalCredits = courses.reduce((sum, c) => sum + (Number(c.credits) || 2), 0);
  let gpaCreditDenom = 0;
  let weightedSum = 0;
  for (const c of courses) {
    const cr = Number(c.credits) || 2;
    const pts = getGradePoints(getEffectiveCourseGrade(c), props.graduationSettings.gpaScale, c.passFail);
    if (pts !== null) {
      gpaCreditDenom += cr;
      weightedSum += cr * pts;
    }
  }
  const gpa = gpaCreditDenom > 0 ? (weightedSum / gpaCreditDenom).toFixed(2) : '0.00';
  const uniMeta = getUniversityMeta(props.uni);
  const classHours = useMemo(() => getClassHours(props.uni, props.faculty), [props.uni, props.faculty]);
  const displayPeriods = useMemo(
    () => PERIODS.map(({ num }) => ({ num, time: classHours?.[num - 1]?.[0] ?? '' })),
    [classHours]
  );
  const studentCapSpec = getSemesterCapForStudent(props.uni, props.faculty, props.year);
  const representativeCap = studentCapSpec.capLimit || getDefaultCapForUniversity(props.uni);
  const effectiveCapLimit = props.graduationSettings.capLimit || representativeCap;
  const activeCourse = detailCourseId ? courses.find((c) => c.id === detailCourseId) ?? null : null;

  // Compute Next Class HUD for Lockscreen / Widget preview
  const nextHudCourse = useMemo(() => {
    const ordered = [...courses].filter((c) => c.status !== 'cancelled').sort((a, b) => a.day - b.day || a.period - b.period);
    return ordered[0] ?? courses[0] ?? null;
  }, [courses]);

  useEffect(() => {
    setAddSlotQuery('');
  }, [addSlot]);

  const syllabusList = props.syllabusCourses && props.syllabusCourses.length > 0 ? props.syllabusCourses : RITSUMEI_SYLLABUS;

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
        campus: c.campus,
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
        overallRating: 4.2,
        easinessRating: 4.0,
        reviewCount: s.sampleReview ? 1 : 0,
      });
    }

    const all = Array.from(byCode.values());
    const q = addSlotQuery.trim();
    const matched = q
      ? all.filter((item) =>
          courseMatchesSearchQuery(
            [item.title, item.professor, item.courseCode, item.room, ...item.tags],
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
          const { innerX, innerW, contentY, contentH, uiFont } = scr;
          drawEditorialPhoneHeader(ctx, scr, 'マイ時間割', `試算GPA ${gpa} / ${scaleSpec.max.toFixed(1)}`);

          // Large 5x5 Timetable Grid filling the phone width (period col 8.5%, 5 day cols 18.3%, header 6.5%, 5 rows 18.7%)
          const visiblePeriods = displayPeriods.slice(0, 5);
          const gx = innerX;
          const gy = contentY;
          const gw = innerW;
          const gh = contentH;
          const leftW = gw * 0.085;
          const colW = gw * 0.183;
          const headH = gh * 0.065;
          const rowH = gh * 0.187;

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
              const course = courses.find((x) => x.day === cIdx && x.period === p.num);
              if (course) {
                const col = TT_COLORS[course.colorIdx] ?? TT_COLORS[0];
                const tileX = cx + 6;
                const tileY = ry + 5;
                const tileW = colW - 12;
                const tileH = rowH - 10;

                drawCanvasPastelCrayonCell(ctx, tileX, tileY, tileW, tileH, 16, col.bg);

                // Left ink accent stripe
                ctx.fillStyle = col.ink;
                drawRoundedRect(ctx, tileX + 6, tileY + 10, 5, tileH - 20, 2.5);
                ctx.fill();

                // Title: left-aligned beside ink stripe, picking largest font fitting without truncation
                const titleX = tileX + 18;
                const textCenterX = tileX + tileW / 2;
                const titleMaxW = tileW - 28;
                const room = course.room?.trim();
                const roomBlockH = room ? 34 : 0;
                const maxTitleH = tileH - roomBlockH - 14;
                let fontSize = 23;
                let lines: string[] = [];
                for (const fs of [23, 21, 19, 17, 15, 13.5]) {
                  fontSize = fs;
                  ctx.font = `700 ${fs}px ${uiFont}`;
                  lines = wrapSmartCanvasLines(ctx, course.name, titleMaxW, 4);
                  const noEllipsis = !lines.some((l) => l.includes('…'));
                  // Reject sizes that would split an English word mid-way (e.g. "Academi / c")
                  const words = course.name.match(/[A-Za-z0-9.+_-]+/g) ?? [];
                  const wordsIntact = words.every((w) => ctx.measureText(w).width <= titleMaxW);
                  if (noEllipsis && wordsIntact && lines.length * Math.round(fs * 1.2) <= maxTitleH) break;
                }

                const lineGap = Math.round(fontSize * 1.2);
                ctx.fillStyle = col.ink;
                ctx.font = `700 ${fontSize}px ${uiFont}`;
                ctx.save();
                ctx.textAlign = 'left';
                lines.forEach((line, lIdx) => {
                  ctx.fillText(line, titleX, tileY + 12 + fontSize + lIdx * lineGap);
                });

                if (room) {
                  ctx.textAlign = 'center';
                  ctx.font = `700 14px ${uiFont}`;
                  const horizontalPadding = 6;
                  const maxBadgeWidth = tileW - 32;
                  const roomLabel = fitTextWithEllipsis(ctx, room, maxBadgeWidth - horizontalPadding * 2);
                  const badgeWidth = Math.min(maxBadgeWidth, ctx.measureText(roomLabel).width + horizontalPadding * 2);
                  const badgeHeight = 19;
                  const badgeY = tileY + tileH - badgeHeight - 7;
                  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
                  drawRoundedRect(ctx, textCenterX - badgeWidth / 2, badgeY, badgeWidth, badgeHeight, badgeHeight / 2);
                  ctx.fill();
                  ctx.fillStyle = col.ink;
                  ctx.textBaseline = 'middle';
                  ctx.fillText(roomLabel, textCenterX, badgeY + badgeHeight / 2);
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
      reviews: [entry.sampleReview],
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
      reviews: [`[${entry.evalBreakdown}] ${entry.sampleReview}`],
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
    return linkedCatalog?.aiStudyTips ?? localHit?.tips ?? [];
  }, [activeCourse, activeCourseCacheKey, linkedCatalog, localCourseTipsMap]);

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
      props.onToast?.('すでに高精度AIで分析済みのため、キャッシュを表示しました');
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
    if (summaryCourseCode === null) {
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
    <div className="pb-16">
      <AppHeader
        title="時間割"
        right={
          <>
            <button
              type="button"
              onClick={() => setTaskOverviewOpen(true)}
              className="px-2.5 sm:px-3 py-1.5 rounded-full bg-surface-card border border-line-subtle text-xs font-semibold text-ink-primary hover:border-line-strong whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-colors"
            >
              <span>課題</span>
              {incompleteTaskCount > 0 && (
                <span className="font-num text-[10px] font-bold px-1.5 py-0.5 leading-none rounded-full bg-[#111111] text-[#FFFFFF]">
                  {incompleteTaskCount > 99 ? '99+' : incompleteTaskCount}
                </span>
              )}
            </button>
            <button
              type="button"
              data-tutorial-target="tutorial-course-search-btn"
              onClick={() => props.onOpenCourseSearch()}
              className="px-2.5 sm:px-3 py-1.5 rounded-full bg-surface-card border border-line-subtle text-xs font-semibold text-ink-primary hover:border-line-strong whitespace-nowrap shrink-0 transition-colors"
            >
              講義検索
            </button>
            <button
              type="button"
              data-tutorial-target="tutorial-timetable-import"
              onClick={() => setToolsMenuOpen(true)}
              className="px-2.5 sm:px-3 py-1.5 rounded-full bg-brand hover:bg-brand-hover text-white text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1 smooth-tap"
            >
              <span>管理・取込</span>
              <AppIcon name="chevronDown" className="w-3.5 h-3.5" />
            </button>
          </>
        }
      />

      {props.accountRoleMode === 'obog' && (
        <div className="mx-4 mt-2.5 px-3 py-1.5 rounded-2xl bg-surface-card border border-line-subtle flex items-center justify-between gap-2 text-[11px]">
          <span className="font-bold text-ink-primary inline-flex items-center gap-1.5">
            <AppIcon name="gradCap" className="w-3.5 h-3.5 text-brand" />
            <span>OB/OG 履歴ビュー</span>
          </span>
          <span className="text-ink-secondary truncate">過去の履修一覧</span>
        </div>
      )}

      {totalCredits > effectiveCapLimit && (
        <div className="mx-4 mt-2 px-3 py-1.5 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-between gap-2 text-[11px]">
          <span className="font-bold text-[#B91C1C] inline-flex items-center gap-1.5">
            <AppIcon name="alert" className="w-3.5 h-3.5 shrink-0" />
            <span>
              Plan {props.activePlan} が履修CAP上限（{studentCapSpec.basisLabel} {effectiveCapLimit}単位）を
              {totalCredits - effectiveCapLimit}単位超過しています
            </span>
          </span>
        </div>
      )}

      {/* Next-Class Live HUD Bar */}
      <div className="px-4 pt-2.5">
        <div className="px-3.5 py-2 rounded-[16px] bg-[#FAF9F6] flex items-center gap-2">
          <span className="text-[11px] font-bold text-[#111111] shrink-0">
            次の授業
          </span>
          <span className="text-[12px] font-semibold text-[#111111] truncate">
            {nextHudCourse
              ? `${DAYS[nextHudCourse.day]}${nextHudCourse.period}${displayPeriods[nextHudCourse.period - 1]?.time ? ` (${displayPeriods[nextHudCourse.period - 1].time})` : ''} ${nextHudCourse.name}${cleanRoomLabel(nextHudCourse.room) ? ` / ${cleanRoomLabel(nextHudCourse.room)}` : ''}`
              : '登録なし（+ から講義を追加）'}
          </span>
        </div>
      </div>

      {/* 2-Row Split: Row 1 = Plan A/B (+Plan C up to 3), Row 2 = GPA & CAP */}
      <div className="px-4 pt-2.5 pb-2.5 flex flex-col gap-2">
        <div className="flex items-center gap-1 bg-[#F4F4F5] p-1 rounded-[16px]">
          {enabledPlans.map((p) => (
            <button
              key={p}
              onClick={() => props.onSelectPlan(p)}
              className={`flex-1 py-1.5 px-2 rounded-[12px] font-num text-xs font-bold whitespace-nowrap shrink-0 text-center transition-colors ${
                props.activePlan === p ? 'bg-[#FFFFFF] text-[#111111] shadow-[0_1px_3px_rgba(0,0,0,0.08)]' : 'text-[#71717A] hover:text-[#111111]'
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
              className="py-1.5 px-2.5 rounded-[12px] font-num text-[11px] font-bold text-[#111111] bg-[#FFFFFF]/80 hover:bg-[#FFFFFF] whitespace-nowrap shrink-0 transition-colors"
            >
              + プラン追加
            </button>
          )}
        </div>
        <div className="w-full flex items-center gap-2 font-num text-xs">
          <button
            type="button"
            onClick={() => setGpaModalOpen(true)}
            className="flex-1 min-w-0 flex items-center gap-2 hover:opacity-80 transition-opacity"
          >
            <div className="flex-1 px-3 py-1.5 rounded-[14px] bg-[#FAF9F6] flex items-center justify-center whitespace-nowrap shrink-0">
              <span className="text-[#71717A]">GPA</span>
              <span className="font-bold text-[#111111] ml-1.5">{gpa}</span>
              <span className="text-[#71717A] text-[11px]">/{scaleSpec.max.toFixed(1)}</span>
            </div>
            <div className="flex-1 px-3 py-1.5 rounded-[14px] bg-[#FAF9F6] flex items-center justify-center whitespace-nowrap shrink-0">
              <span className="text-[#71717A]">CAP</span>
              <span
                className={`font-bold ml-1.5 ${
                  totalCredits > effectiveCapLimit ? 'text-[#EF4444]' : 'text-[#111111]'
                }`}
              >
                {totalCredits}
              </span>
              <span className="text-[#71717A] text-[11px]">/{effectiveCapLimit}</span>
            </div>
          </button>
        </div>
      </div>

      <div
        ref={ttGridRef}
        data-no-chapter-swipe={ttDragState ? 'strict' : undefined}
        className={`w-full max-w-full overflow-x-hidden px-2.5 sm:px-3 pt-1 ${ttDragState ? 'select-none' : ''}`}
        style={ttDragState ? { touchAction: 'none' } : undefined}
      >
        <div className="rounded-2xl border border-line-subtle bg-surface-card overflow-hidden">
          <div className="grid grid-cols-[36px_repeat(5,minmax(0,1fr))] border-b border-line-subtle bg-surface-subtle">
            <div className="w-9 py-2 text-center font-num text-[11px] font-semibold text-ink-secondary">限</div>
            {DAYS.map((d) => (
              <div key={d} className="py-2 text-center text-xs font-bold text-ink-primary border-l border-line-subtle">
                {d}
              </div>
            ))}
          </div>

          {displayPeriods.map((per) => (
            <div key={per.num} className="grid grid-cols-[36px_repeat(5,minmax(0,1fr))] border-b last:border-b-0 border-[#E4E4E7] min-h-[82px]">
              <div className="w-9 py-2 flex flex-col items-center justify-center bg-[#FAFAFA]">
                <span className="font-num text-[11px] font-bold text-[#111111]">{per.num}</span>
                <span className="font-num text-[8px] tracking-tight text-[#71717A] mt-0.5">{per.time}</span>
              </div>

              {DAYS.map((dayLabel, dayIdx) => {
                const c = courses.find((x) => x.day === dayIdx && x.period === per.num);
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
                      key={dayLabel}
                      data-tt-cell="true"
                      data-tt-day={dayIdx}
                      data-tt-period={per.num}
                      data-tutorial-target={isEmptyTutorialSlot ? 'tutorial-timetable-course' : undefined}
                      data-tutorial-empty-slot={isEmptyTutorialSlot ? 'true' : undefined}
                      onClick={() => {
                        if (Date.now() < ttSuppressClickUntilRef.current || ttDragState) return;
                        setAddMode('syllabus');
                        setNewColorIdx(pickDistinctDayColor(courses, dayIdx));
                        setAddSlot({ day: dayIdx, period: per.num });
                      }}
                      aria-label={`${dayLabel}曜${per.num}限に講義追加`}
                      className={`border-l border-[#E4E4E7] flex items-center justify-center transition-colors duration-150 ${
                        isHoverTarget
                          ? 'bg-[#111111]/10 ring-2 ring-inset ring-[#111111] text-[#111111]'
                          : 'text-[#E4E4E7] hover:text-[#111111] hover:bg-[#FAFAFA]'
                      }`}
                    >
                      {isHoverTarget ? (
                        <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF]">
                          移動
                        </span>
                      ) : (
                        <span className="text-[14px] font-medium">+</span>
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
                const upcomingTaskCount = countUpcomingTasksWithin7Days(routineStore.tasks, routineKey);

                return (
                  <div
                    key={dayLabel}
                    data-tt-cell="true"
                    data-tt-day={dayIdx}
                    data-tt-period={per.num}
                    data-tutorial-target="tutorial-timetable-course"
                    data-tutorial-empty-slot="false"
                    onPointerDown={(e) => handleCoursePointerDown(e, c)}
                    onContextMenu={(e) => e.preventDefault()}
                    onClick={() => {
                      if (Date.now() < ttSuppressClickUntilRef.current || ttDragState) return;
                      setAiOutput(null);
                      setAiPrompt('');
                      setDetailCourseId(c.id);
                    }}
                    className={`border-l border-[#E4E4E7] p-0.5 sm:p-1 cursor-pointer relative select-none transition-transform duration-150 ${
                      isPressingThis ? 'scale-[0.95]' : ''
                    } ${isHoverTarget ? 'scale-[1.04] z-10' : ''} ${isBounceTarget ? 'tt-drop-pop' : ''}`}
                  >
                    <div
                      className={`crayon-timetable-cell relative flex h-full w-full min-w-0 flex-col justify-between rounded-xl px-1 pl-1.5 py-1.5 before:pointer-events-none before:absolute before:inset-y-1.5 before:left-0.5 before:w-[2px] before:rounded-full before:bg-current before:opacity-80 smooth-tap transition-[transform,opacity] duration-150 ${
                        c.status === 'cancelled' ? 'opacity-65 ring-1 ring-[#EF4444]/60' : ''
                      } ${isDraggingThis ? 'opacity-25 scale-95 ring-1 ring-dashed ring-[#71717A]' : ''} ${
                        isHoverTarget ? 'ring-2 ring-[#111111] shadow-md' : ''
                      }`}
                      style={{ backgroundColor: col.bg, color: col.ink }}
                    >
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
                      <div className={`text-left text-[10px] font-bold leading-tight line-clamp-2 break-words ${c.status === 'cancelled' ? 'line-through' : ''}`}>
                        {c.name}
                      </div>
                      <div className="mt-1 text-center">
                        {isHoverTarget ? (
                          <span className="font-num text-[8.5px] font-bold px-1.5 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF]">
                            入替
                          </span>
                        ) : c.status === 'cancelled' ? (
                          <span className="font-num text-[9px] font-semibold text-[#111111]">
                            休講
                          </span>
                        ) : (
                          <div className="flex flex-wrap items-center justify-center gap-x-1 gap-y-0.5">
                            {cleanRoomLabel(c.room) && (
                              <span className="w-full truncate text-center text-[9.5px] tracking-tight font-medium opacity-85 leading-tight">{cleanRoomLabel(c.room)}</span>
                            )}
                            {c.actualGrade && (
                              <span className="font-num text-[8px] font-bold px-1 rounded bg-[#111111]/15 shrink-0">
                                {c.actualGrade}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {courses.some((c) => c.day > 4 || c.period > 5) && (
          <div className="mt-2.5 p-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
            <div className="text-[10.5px] font-bold text-[#71717A]">土曜・6限以降</div>
            <div className="flex flex-wrap gap-1.5">
              {courses
                .filter((c) => c.day > 4 || c.period > 5)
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
                      className="px-2.5 py-1 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] text-[11px] font-bold text-[#111111] smooth-tap"
                    >
                      {dayCh}{c.period} · {classHours?.[c.period - 1]?.[0] ? `${classHours[c.period - 1][0]} · ` : ''}{c.name}
                    </button>
                  );
                })}
            </div>
          </div>
        )}

        <div className="mt-2 flex justify-end">
          <button
            type="button"
            disabled={clearingAll || courses.length === 0}
            onClick={requestClearAllCourses}
            aria-label={`Plan ${props.activePlan} の講義をすべて削除`}
            className="px-2.5 py-1.5 rounded-xl bg-surface-card border border-line-subtle enabled:hover:border-[#EF4444]/60 text-[#DC2626] font-sans text-[11px] font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1 disabled:opacity-45 smooth-tap"
          >
            <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 6h18" />
              <path d="M8 6V4h8v2" />
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
            </svg>
            <span>全削除</span>
          </button>
        </div>

        <AdMobBannerPreview className="mt-3" />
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
            <div onClick={() => setShareOpen(false)} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
            <div
              ref={shareSheet.sheetRef}
              {...shareSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(shareSheet.isFullscreen, shareSheet.hasSheetInteracted, 'max-h-[90dvh]')}
            >
              <div
                ref={shareSheet.headerDragZoneRef}
                {...shareSheet.headerHandlers}
                className="px-5 pt-3 pb-3 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={shareSheet.grabberProps} isFullscreen={shareSheet.isFullscreen} />
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-[15px] font-bold text-[#111111]">時間割シェア画像</h3>
                    <p className="text-[11px] text-[#71717A]">選択中のプランを高画質PNG画像として保存できます</p>
                  </div>
                  <button onClick={() => setShareOpen(false)} className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]">
                    ✕
                  </button>
                </div>
              </div>
              <div
                ref={shareSheet.scrollRef}
                className={`flex-1 overflow-y-auto no-scrollbar p-5 flex flex-col ${
                  shareSheet.isFullscreen ? 'gap-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]' : 'gap-3'
                }`}
              >
                <canvas ref={setShareCanvasEl} className="hidden" />
                <div className={`${shareSheet.isFullscreen ? 'flex-1 min-h-0 flex items-center justify-center' : ''}`}>
                  {sharePreviewUrl ? (
                    <Image
                      src={sharePreviewUrl}
                      alt="時間割シェア画像"
                      {...VIRAL_CARD_IMAGE_SIZE}
                      className={`w-full h-auto object-contain mx-auto rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] select-none ${
                        shareSheet.isFullscreen ? 'max-h-[70dvh]' : 'max-h-[56dvh]'
                      }`}
                    />
                  ) : (
                    <div className="w-full h-64 rounded-2xl border border-[#E4E4E7] bg-[#FAFAFA] flex items-center justify-center text-[11.5px] text-[#71717A]">
                      高画質画像を生成中...
                    </div>
                  )}
                </div>
                <div className="mt-auto shrink-0 space-y-2.5">
                  <p className="text-[10.5px] text-[#71717A] text-center">
                    ※ iPhone/iPadでは画像を長押しして「写真に追加」もできます
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={!sharePreviewUrl}
                      onClick={handleDownloadShareImage}
                      className="h-[48px] rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold smooth-tap disabled:opacity-50"
                    >
                      PNGとして保存
                    </button>
                    <button
                      type="button"
                      disabled={!sharePreviewUrl}
                      onClick={handleShareTimetableSheet}
                      className="h-[48px] rounded-2xl bg-[#F4F4F5] text-[#111111] text-[13px] font-bold smooth-tap disabled:opacity-50"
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
          <div onClick={() => setDetailCourseId(null)} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
          <div
            ref={courseSheet.sheetRef}
            {...courseSheet.bodyHandlers}
            className={getExpandableSheetFrameClass(courseSheet.isFullscreen, courseSheet.hasSheetInteracted, 'max-h-[88dvh]')}
          >
            {/* Fixed Top Header (shrink-0) */}
            <div
              ref={courseSheet.headerDragZoneRef}
              {...courseSheet.headerHandlers}
              className="shrink-0 px-5 pt-3 pb-3 border-b border-[#E4E4E7] bg-[#FFFFFF] cursor-grab active:cursor-grabbing select-none"
            >
              <SheetGrabberBar grabberProps={courseSheet.grabberProps} isFullscreen={courseSheet.isFullscreen} />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span
                    className={`inline-block font-num text-[10.5px] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0 ${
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
                    {DAYS[activeCourse.day]}曜 {activeCourse.period}限 · {activeCourse.credits}単位
                  </span>
                  <h3 className="text-[16.5px] font-bold text-[#111111] mt-1.5 leading-snug">{activeCourse.name}</h3>
                  <div className="text-[11.5px] text-[#71717A] mt-1 flex items-center gap-1.5 flex-wrap">
                    <span>{cleanRoomLabel(activeCourse.room) || '教室未定'} ·</span>
                    <button
                      type="button"
                      onClick={() => setProfProfileName(activeCourse.prof)}
                      className="font-semibold text-[#111111] hover:opacity-75 smooth-tap"
                    >
                      {activeCourse.prof} ›
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        props.onUpdateCourse(activeCourse.id, {
                          status: activeCourse.status === 'cancelled' ? 'normal' : 'cancelled',
                        })
                      }
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap shrink-0 transition ${
                        activeCourse.status === 'cancelled'
                          ? 'crayon-pink-badge'
                          : 'bg-[#F4F4F5] text-[#52525B] hover:bg-[#EAEAEF]'
                      }`}
                    >
                      {activeCourse.status === 'cancelled' ? '休講中 · 解除' : '休講マーク'}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const url = buildGoogleCalendarCourseUrl(props.uni, activeCourse, classHours?.[activeCourse.period - 1]);
                        window.open(url, '_blank', 'noopener,noreferrer');
                        props.onToast?.('Googleカレンダーの予定作成画面を開きました');
                      }}
                      className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#F4F4F5] text-[#111111] hover:bg-[#EAEAEF] whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition"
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
                        className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#F4F4F5] text-[#111111] hover:bg-[#EAEAEF] whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition"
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
                    className="px-3 py-1 rounded-full bg-[#F4F4F5] text-[10.5px] font-bold text-[#111111] hover:bg-[#EAEAEF] whitespace-nowrap shrink-0 smooth-tap"
                  >
                    まとめ
                  </button>
                  <button
                    onClick={() => setDetailCourseId(null)}
                    aria-label="閉じる"
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] text-[#52525B] flex items-center justify-center whitespace-nowrap shrink-0 smooth-tap"
                  >
                    <AppIcon name="close" className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Scrollable Body (flex-1 min-h-0 overflow-y-auto pt-3) */}
            <div ref={courseSheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 pt-3 pb-4">
            <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center rounded-xl bg-[#E4E4E7]/70 p-0.5 border border-[#E4E4E7]">
                  {([
                    { id: 'goal' as const, label: '目標成績' },
                    { id: 'actual' as const, label: '確定成績' },
                  ]).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setGradeTab(t.id)}
                      className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold transition ${
                        gradeTab === t.id ? 'bg-[#FFFFFF] text-[#111111] shadow-sm' : 'text-[#71717A]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5 font-num text-[10.5px]">
                  <span className="text-[#71717A]">
                    目標: <strong className="text-[#111111]">{activeCourse.grade}</strong>
                  </span>
                  {activeCourse.actualGrade && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9.5px] font-bold">
                      確定 {activeCourse.actualGrade}
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-6 gap-1">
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
                      className={`py-2 rounded-xl border text-center transition ${
                        active ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111]'
                      }`}
                    >
                      <div className="font-num text-[11.5px] font-bold">{g.label}</div>
                      <div className={`font-num text-[8.5px] ${active ? 'text-[#FFFFFF]/80' : 'text-[#71717A]'}`}>
                        {g.pts === null ? '除外' : g.pts.toFixed(1)}
                      </div>
                    </button>
                  );
                })}
              </div>

              {gradeTab === 'actual' && (
                <div className="flex items-center justify-between gap-2 text-[10px] text-[#71717A]">
                  <span>確定成績を入力するとGPA計算に実績が優先反映されます</span>
                  {activeCourse.actualGrade && (
                    <button
                      type="button"
                      onClick={() => props.onUpdateCourse(activeCourse.id, { actualGrade: undefined })}
                      className="text-[#111111] font-semibold underline shrink-0"
                    >
                      確定を解除
                    </button>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#E4E4E7]">
                <span className="text-[10.5px] font-semibold text-[#71717A]">
                  科目区分 · {scaleSpec.label}
                </span>
                <select
                  value={activeCourse.category ?? '専門選択'}
                  onChange={(e) =>
                    props.onUpdateCourse(activeCourse.id, { category: e.target.value as CourseCategory })
                  }
                  className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1 text-[11px] font-semibold"
                >
                  {COURSE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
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

            <div className="mt-3 p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7]">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11.5px] font-bold text-[#111111]">ブロックカラー · 8色</span>
                  <span className={`font-num text-[9.5px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${activeCourse.colorLocked ? 'crayon-yellow-badge' : 'crayon-neutral-badge'}`}>
                    {activeCourse.colorLocked && <AppIcon name="lock" className="w-2.5 h-2.5" />}
                    <span>{activeCourse.colorLocked ? '固定中' : '自動 · 同曜日重複なし'}</span>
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
                  className="text-[10px] font-semibold text-[#71717A] hover:text-[#111111] underline"
                >
                  {activeCourse.colorLocked ? '自動に戻す' : '色を固定'}
                </button>
              </div>
              <div className="grid grid-cols-8 gap-1.5">
                {TT_COLORS.map((sw) => (
                  <button
                    key={sw.id}
                    onClick={() => props.onUpdateCourse(activeCourse.id, { colorIdx: sw.id, colorLocked: true })}
                    aria-label={sw.name}
                    className={`h-7 rounded-full border smooth-tap ${
                      activeCourse.colorIdx === sw.id ? 'border-[#111111] border-[2px] scale-105' : 'border-[#E4E4E7]'
                    }`}
                    style={{ background: sw.bg }}
                  />
                ))}
              </div>
            </div>

            <div className="mt-3 p-3.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[12px] font-bold text-[#111111]">講義評価・過去問対策</div>
                  <div className="font-num text-[10px] text-[#71717A] truncate">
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
                    className="px-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold whitespace-nowrap smooth-tap"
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
                    <div key={s.k} className="p-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7]">
                      <div className="text-[9.5px] text-[#71717A]">{s.k}</div>
                      <div className="font-num text-[12px] font-bold text-[#111111]">★ {s.v.toFixed(1)}</div>
                    </div>
                  ))}
                </div>
              )}

              {/* App-API 8-item Course Evaluation & Past-Exam Prep (Always visible for ALL courses) */}
              <div className="rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] overflow-hidden">
                <div className="px-2.5 py-2 flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0 text-left flex-wrap">
                    <span className="text-[10.5px] font-bold text-[#111111] truncate">過去問傾向・AI試験対策</span>
                    <span className="crayon-neutral-badge font-num text-[9px] px-1.5 py-0.5 rounded-full whitespace-nowrap shrink-0">
                      {resolvedExamTips.length || 8}項目
                    </span>
                    {resolvedExamQualityTier === 'high' && (
                      <span className="crayon-purple-badge text-[9px] px-1.5 py-0.5 rounded-full font-semibold whitespace-nowrap shrink-0">
                        高精度分析済み
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {resolvedExamQualityTier !== 'high' && resolvedExamTips.length < 8 && (
                      <button
                        type="button"
                        disabled={examTipsRefreshing}
                        onClick={() => void handleRefreshLinkedExamTips(true)}
                        className="px-2 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[9.5px] font-semibold text-[#111111] hover:border-[#111111] disabled:opacity-50 whitespace-nowrap shrink-0 smooth-tap"
                      >
                        {examTipsRefreshing ? '更新中...' : '↻ 再取得'}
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
                        className="text-[9px] font-semibold text-[#71717A] hover:text-[#EF4444] underline whitespace-nowrap shrink-0"
                      >
                        申告
                      </button>
                    )}
                  </div>
                </div>
                <div className="px-2.5 pb-2.5 pt-1.5 border-t border-[#E4E4E7] space-y-1.5">
                  {examTipsError && (
                    <div className="p-2 rounded-lg bg-[#FFFFFF] border border-[#E4E4E7] space-y-1.5">
                      <p className="text-[10.5px] font-semibold text-[#111111] leading-relaxed">
                        {examTipsError.message}
                      </p>
                      {(examTipsError.code === 'DAILY_LIMIT_EXCEEDED' ||
                        examTipsError.code === 'BYOK_INVALID_KEY' ||
                        examTipsError.code === 'BYOK_QUOTA_EXCEEDED') &&
                        props.onNavigateToAiSettings && (
                          <button
                            type="button"
                            onClick={props.onNavigateToAiSettings}
                            className="px-2.5 py-1 rounded-lg bg-[#111111] text-[#FFFFFF] text-[9.5px] font-bold smooth-tap"
                          >
                            無料Geminiキーを設定・確認する →
                          </button>
                        )}
                    </div>
                  )}
                  {collectiveSignal && collectiveSignal.activeUpdateUnlocked && (
                    <div className="p-2 rounded-lg bg-[#FAFAFA] border border-[#E4E4E7] space-y-0.5">
                      <div className="text-[10px] font-bold text-[#111111]">
                        今期受講生シグナル反映（匿名{collectiveSignal.signalCount}件集約）
                      </div>
                      {collectiveSignal.topTopics.length > 0 && (
                        <div className="text-[10px] text-[#52525B]">
                          強調トピック: {collectiveSignal.topTopics.join('・')}
                        </div>
                      )}
                      {collectiveSignal.latestCarryInRule && (
                        <div className="text-[10px] text-[#52525B]">
                          持込・実施ルール: {collectiveSignal.latestCarryInRule}
                        </div>
                      )}
                    </div>
                  )}
                  {examTipsRefreshing && resolvedExamTips.length < 8 ? (
                    <div className="py-3 text-[10.5px] text-[#71717A]">
                      8項目の過去問対策・評価傾向を生成中...
                    </div>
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
                            className="p-2 rounded-lg bg-[#FFFFFF] border border-[#E4E4E7] space-y-0.5"
                          >
                            {parsed.heading && (
                              <div className="text-[10.5px] font-bold text-[#111111] leading-snug">
                                {parsed.heading}
                              </div>
                            )}
                            <div className="text-[10.5px] text-[#3F3F46] leading-[1.58]">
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
                          className="w-full py-1.5 rounded-lg bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-bold text-[#111111] hover:border-[#111111] smooth-tap"
                        >
                          {examTipsShowAll
                            ? '5〜8項目を折りたたむ ∧'
                            : `もっと見る（残り${resolvedExamTips.length - 4}項目） ∨`}
                        </button>
                      )}
                    </>
                  )}
                  <div className="text-[9px] text-[#71717A] pt-0.5 truncate">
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
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11.5px] font-bold text-[#111111]">
                    在学生レビュー・過去問メモ · {linkedCatalog ? linkedCatalog.userReviews.length : activeCourse.reviews.length}件
                  </div>
                  <div className="flex items-center gap-2">
                    {linkedCatalog && linkedCatalog.userReviews.length > 5 && (
                      <button
                        type="button"
                        onClick={() => setAllReviewsOpen(true)}
                        className="text-[10px] font-bold text-[#111111] underline smooth-tap"
                      >
                        全{linkedCatalog.userReviews.length}件・AI要約 ›
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setReviewWriteOpen(true)}
                      className="text-[10px] font-bold text-[#111111] underline smooth-tap"
                    >
                      レビューを投稿 ›
                    </button>
                  </div>
                </div>

                {inlineReviewSummary && (
                  <div className="p-3 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-bold text-[#111111]">在学生レビューAI要約</span>
                      <span className="font-num text-[9px] text-[#71717A]">
                        投稿{inlineReviewSummary.reviewCount}件から集計
                      </span>
                    </div>
                    <p className="text-[10.5px] font-semibold text-[#111111] leading-[1.55]">
                      {inlineReviewSummary.headline}
                    </p>
                    <div className="text-[10px] text-[#3F3F46] leading-[1.55]">
                      ・{inlineReviewSummary.examPoint}
                    </div>
                    <div className="text-[10px] text-[#3F3F46] leading-[1.55]">
                      ・{inlineReviewSummary.attendancePoint}
                    </div>
                  </div>
                )}

                {linkedCatalog &&
                  linkedCatalog.userReviews.slice(0, 5).map((rev) => {
                    const isMine = Boolean(
                      props.onDeleteCourseReview &&
                        (rev.isMine || (props.userId && rev.authorUserId === props.userId))
                    );
                    return (
                      <div key={rev.id} className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[10px] text-[#71717A] font-num">
                          <span className="font-semibold text-[#111111] truncate">{rev.authorLabel}</span>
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
                                className="text-[#EF4444] font-bold underline"
                              >
                                削除
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="text-[11.5px] text-[#111111] leading-relaxed">{rev.comment}</p>
                      </div>
                    );
                  })}

                {linkedCatalog && linkedCatalog.userReviews.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setAllReviewsOpen(true)}
                    className="w-full py-2.5 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[11px] font-bold text-[#111111] hover:border-[#111111] smooth-tap"
                  >
                    すべてのレビューを見る（全{linkedCatalog.userReviews.length}件）＆ AI 5項目要約 ›
                  </button>
                )}

                {(!linkedCatalog || linkedCatalog.userReviews.length === 0) && activeCourse.reviews.slice(0, 5).map((r, i) => (
                  <div key={i} className="p-2.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[11.5px] text-[#111111] leading-relaxed">
                    {r}
                  </div>
                ))}

                <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#111111]">授業評価・対策メモを投稿 · {STANDARD_REVIEW_MIN_CHARS}文字以上</span>
                    <span className={`font-num text-[9.5px] font-semibold ${reviewInput.trim().length >= STANDARD_REVIEW_MIN_CHARS ? 'text-[#059669]' : 'text-[#71717A]'}`}>
                      {reviewInput.trim().length}/{STANDARD_REVIEW_MIN_CHARS}文字
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStarPickerOpen(true)}
                    className="w-full p-2.5 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] text-left transition space-y-1.5 smooth-tap"
                  >
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-bold text-[#111111]">評価スコア設定</span>
                      <span className="font-bold text-[#111111] underline">タップして星評価を変更 ›</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 font-num text-[10.5px]">
                      <div className="px-2 py-1 rounded-lg bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between">
                        <span className="text-[#71717A]">総合評価</span>
                        <span className="font-bold text-[#111111]">★{revOverall}</span>
                      </div>
                      <div className="px-2 py-1 rounded-lg bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between">
                        <span className="text-[#71717A]">楽単度</span>
                        <span className="font-bold text-[#111111]">★{revEasiness}</span>
                      </div>
                      <div className="px-2 py-1 rounded-lg bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between">
                        <span className="text-[#71717A]">講義充実</span>
                        <span className="font-bold text-[#111111]">★{revFulfillment}</span>
                      </div>
                      <div className="px-2 py-1 rounded-lg bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between">
                        <span className="text-[#71717A]">課題の少なさ</span>
                        <span className="font-bold text-[#111111]">★{revWorkload}</span>
                      </div>
                    </div>
                  </button>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={revAttendance}
                      onChange={(e) => setRevAttendance(e.target.value)}
                      className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[10.5px] font-semibold"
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
                      className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[10.5px]"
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
                    className="w-full bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-3 py-2 text-[11.5px] focus:outline-none focus:border-[#111111] resize-none"
                  />
                  {inlineModError && (
                    <div className="px-2.5 py-1.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[10.5px] font-semibold text-[#B91C1C]">
                      {inlineModError}
                    </div>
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
                    className="w-full py-2 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold disabled:opacity-60 smooth-tap"
                  >
                    {inlineChecking ? 'AI内容チェック中...' : '投稿する'}
                  </button>
                </div>
              </div>
            </div>

            </div>

            {/* Fixed Bottom Footer (shrink-0 + Safe Area) */}
            <div className="shrink-0 px-5 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] sm:pb-3.5 border-t border-[#E4E4E7] bg-[#FFFFFF]">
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
                className="w-full py-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-[#EF4444] text-[12px] font-semibold whitespace-nowrap shrink-0"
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
          <div onClick={() => setAddSlot(null)} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
          <div
            ref={addSlotSheet.sheetRef}
            {...addSlotSheet.bodyHandlers}
            className={getExpandableSheetFrameClass(addSlotSheet.isFullscreen, addSlotSheet.hasSheetInteracted, 'max-h-[84dvh]')}
          >
            <div
              ref={addSlotSheet.headerDragZoneRef}
              {...addSlotSheet.headerHandlers}
              className="px-5 pt-3 pb-2 shrink-0 cursor-grab active:cursor-grabbing select-none"
            >
              <SheetGrabberBar grabberProps={addSlotSheet.grabberProps} isFullscreen={addSlotSheet.isFullscreen} />
            </div>
            <div
              ref={addSlotSheet.scrollRef}
              className={`flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 pb-5 flex flex-col ${
                addSlotSheet.isFullscreen ? 'pb-[max(1.25rem,env(safe-area-inset-bottom))]' : ''
              }`}
            >
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-[15px] font-bold text-[#111111]">講義を追加 · Plan {props.activePlan}</h3>
                <p className="font-num text-[11px] text-[#71717A]">
                  {DAYS[addSlot.day]}曜 {addSlot.period}限
                </p>
              </div>
              <button onClick={() => setAddSlot(null)} className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]">
                ✕
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="grid grid-cols-2 gap-1 bg-[#F4F4F5] p-1 rounded-[15px]">
                <button
                  onClick={() => setAddMode('syllabus')}
                  className={`px-3 py-1.5 rounded-[11px] text-[11.5px] font-bold transition ${
                    addMode === 'syllabus' ? 'bg-[#FFFFFF] text-[#111111] shadow-[0_1px_3px_rgba(0,0,0,0.08)]' : 'text-[#71717A] hover:text-[#111111]'
                  }`}
                >
                  シラバス検索
                </button>
                <button
                  onClick={() => setAddMode('manual')}
                  className={`px-3 py-1.5 rounded-[11px] text-[11.5px] font-bold transition ${
                    addMode === 'manual' ? 'bg-[#FFFFFF] text-[#111111] shadow-[0_1px_3px_rgba(0,0,0,0.08)]' : 'text-[#71717A] hover:text-[#111111]'
                  }`}
                >
                  手入力
                </button>
              </div>

              {addMode === 'syllabus' && (
                <div className="grid grid-cols-2 gap-0.5 bg-[#F4F4F5] p-1 rounded-[13px]">
                  {(['jp', 'en'] as const).map((lang) => (
                    <button
                      key={lang}
                      onClick={() => setSummaryLang(lang)}
                      className={`px-2.5 py-1 rounded-[9px] font-num text-[10.5px] font-bold uppercase transition ${
                        summaryLang === lang ? 'bg-[#FFFFFF] text-[#111111] shadow-[0_1px_3px_rgba(0,0,0,0.08)]' : 'text-[#71717A]'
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
                <div className="flex items-center gap-1.5 bg-[#F4F4F5] focus-within:bg-[#FFFFFF] focus-within:ring-[1.5px] focus-within:ring-[#111111] rounded-[15px] px-3.5 py-2 transition">
                  <AppIcon name="search" className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
                  <input
                    type="text"
                    value={addSlotQuery}
                    onChange={(e) => setAddSlotQuery(e.target.value)}
                    placeholder="講義名・教授名・コードで検索..."
                    className="flex-1 min-w-0 bg-transparent text-[12.5px] text-[#111111] placeholder:text-[#71717A] focus:outline-none"
                  />
                  {addSlotQuery.trim() && (
                    <button
                      type="button"
                      onClick={() => setAddSlotQuery('')}
                      aria-label="クリア"
                      className="w-5 h-5 rounded-full bg-black/[0.08] text-[#52525B] text-[10px] font-bold flex items-center justify-center shrink-0"
                    >
                      ✕
                    </button>
                  )}
                </div>

                {addSlotCandidates.length === 0 ? (
                  <div className="py-10 px-4 text-center rounded-[20px] bg-[#FAF9F6] text-[12px] text-[#71717A]">
                    一致する講義が見つかりませんでした
                  </div>
                ) : (
                  addSlotCandidates.map((item) => {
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
                        className="p-4 rounded-[20px] bg-[#FAF9F6] hover:bg-[#F4F4F5] cursor-pointer transition space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`${isExactSlot ? 'crayon-blue-badge' : 'crayon-neutral-badge'} font-num text-[9.5px] font-bold px-2 py-0.5 rounded-full`}>
                                {item.campus ? `${item.campus} · ` : ''}{isExactSlot ? '同時限開講' : `${DAYS[item.day] ?? '月'}${item.period}候補`}
                              </span>
                              <span className="font-num text-[10.5px] font-bold text-[#111111]">
                                ★ {item.overallRating.toFixed(1)}
                              </span>
                              <span className="font-num text-[10px] text-[#71717A]">
                                楽単 {item.easinessRating.toFixed(1)}
                              </span>
                            </div>
                            <div className="text-[14px] font-bold text-[#111111] mt-1.5 leading-snug">{item.title}</div>
                            {cleanMeta && (
                              <div className="text-[11.5px] text-[#71717A] mt-0.5 truncate">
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
                            className="px-3.5 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold shrink-0 smooth-tap"
                          >
                            追加
                          </button>
                        </div>
                        <p className="text-[11.5px] text-[#52525B] leading-relaxed line-clamp-2">{item.summary[summaryLang]}</p>
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            {item.tags.slice(0, 3).map((tg) => (
                              tg.startsWith('#') ? (
                                <span key={tg} className="text-[11px] font-medium text-[#2563EB] truncate max-w-[180px]">
                                  {tg}
                                </span>
                              ) : (
                                <span key={tg} className="px-2 py-0.5 rounded-full bg-[#FFFFFF] text-[#52525B] text-[10px] font-semibold">
                                  {tg}
                                </span>
                              )
                            ))}
                          </div>
                          <span className="text-[11px] font-semibold text-[#71717A] shrink-0">詳細 ›</span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <div className={`flex flex-col ${addSlotSheet.isFullscreen ? 'flex-1 gap-4 pt-2' : 'gap-3'}`}>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="講義名 例: 商法総則"
                  className={`w-full bg-[#FAF9F6] rounded-[18px] px-4 font-bold focus:outline-none focus:bg-[#FFFFFF] focus:ring-[1.5px] focus:ring-[#111111] transition ${
                    addSlotSheet.isFullscreen ? 'py-4 text-[16px]' : 'py-3 text-[13.5px]'
                  }`}
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={newRoom}
                    onChange={(e) => setNewRoom(e.target.value)}
                    placeholder="教室"
                    className={`bg-[#FAF9F6] rounded-[16px] px-3.5 font-semibold focus:outline-none focus:bg-[#FFFFFF] focus:ring-[1.5px] focus:ring-[#111111] ${
                      addSlotSheet.isFullscreen ? 'py-3.5 text-[14px]' : 'py-2.5 text-[12px]'
                    }`}
                  />
                  <input
                    type="text"
                    value={newProf}
                    onChange={(e) => setNewProf(e.target.value)}
                    placeholder="担当教員"
                    className={`bg-[#FAF9F6] rounded-[16px] px-3.5 font-semibold focus:outline-none focus:bg-[#FFFFFF] focus:ring-[1.5px] focus:ring-[#111111] ${
                      addSlotSheet.isFullscreen ? 'py-3.5 text-[14px]' : 'py-2.5 text-[12px]'
                    }`}
                  />
                  <select
                    value={newCredits}
                    onChange={(e) => setNewCredits(Number(e.target.value))}
                    className={`bg-[#FAF9F6] rounded-[16px] px-3 font-num font-semibold focus:outline-none ${
                      addSlotSheet.isFullscreen ? 'py-3.5 text-[14px]' : 'py-2.5 text-[12px]'
                    }`}
                  >
                    <option value={2}>2単位</option>
                    <option value={1}>1単位</option>
                    <option value={4}>4単位</option>
                  </select>
                </div>
                <div>
                  <div className="text-[11px] font-semibold text-[#71717A] mb-2">ブロックカラー</div>
                  <div className="grid grid-cols-8 gap-2">
                    {TT_COLORS.map((sw) => (
                      <button
                        key={sw.id}
                        type="button"
                        onClick={() => setNewColorIdx(sw.id)}
                        className={`${addSlotSheet.isFullscreen ? 'h-9' : 'h-7'} rounded-full border transition ${
                          newColorIdx === sw.id ? 'border-[#111111] border-[2px] scale-105' : 'border-[#E4E4E7]'
                        }`}
                        style={{ background: sw.bg }}
                      />
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!newName.trim()) return;
                    void hapticLight();
                    const { maxAbsences } = inferCourseMaxAbsences({
                      examInfo: '期末試験・レポート',
                      reviews: [],
                    });
                    props.onAddCourse({
                      day: addSlot.day,
                      period: addSlot.period,
                      name: newName.trim(),
                      room: newRoom.trim() || '未定',
                      prof: newProf.trim() || '担当教員',
                      credits: newCredits,
                      colorIdx: newColorIdx,
                      grade: 'A+',
                      absences: 0,
                      maxAbsences,
                      examInfo: '期末試験・レポート',
                      reviews: ['新規追加された講義です。'],
                    });
                    setNewName('');
                    setNewRoom('');
                    setNewProf('');
                    setAddSlot(null);
                  }}
                  className="mt-auto shrink-0 w-full h-[50px] rounded-[16px] bg-[#111111] text-[#FFFFFF] text-[14px] font-bold shadow-[0_6px_18px_rgba(17,17,17,0.12)] smooth-tap"
                >
                  時間割に登録
                </button>
              </div>
            )}
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Unified Tools Action Sheet Modal (Unclutters Top Header) */}
      {toolsMenuOpen && (
        <ModalPortal>
          <div className="absolute inset-0 z-40 flex items-end justify-center sm:p-4">
            <div onClick={() => setToolsMenuOpen(false)} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
            <div ref={toolsSwipe.sheetRef} {...toolsSwipe.sheetHandlers} className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 anim-up space-y-2.5">
              <div {...toolsSwipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-1 cursor-grab" />
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-[15px] font-bold text-[#111111]">時間割管理・便利ツール</h3>
                  
                </div>
                <button onClick={() => setToolsMenuOpen(false)} className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]">
                  ✕
                </button>
              </div>
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  data-tutorial-target="tutorial-tools-import-btn"
                  onClick={() => {
                    setToolsMenuOpen(false);
                    setImportOpen(true);
                  }}
                  className="w-full p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between text-left hover:border-[#111111] smooth-tap"
                >
                  <div>
                    <div className="text-[13px] font-bold text-[#111111] flex items-center gap-1.5">
                      <AppIcon name="camera" className="w-4 h-4" />
                      <span>時間割AI自動取込 (写真・PDF)</span>
                    </div>
                    
                  </div>
                  <span className="text-[#71717A]">›</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolsMenuOpen(false);
                    setShareOpen(true);
                  }}
                  className="w-full p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between text-left hover:border-[#111111] smooth-tap"
                >
                  <div>
                    <div className="text-[13px] font-bold text-[#111111] flex items-center gap-1.5">
                      <AppIcon name="image" className="w-4 h-4" />
                      <span>時間割シェア画像保存 (PNG)</span>
                    </div>
                    <div className="text-[10.5px] text-[#71717A]">選択中のプランを高画質画像として書き出し</div>
                  </div>
                  <span className="text-[#71717A]">›</span>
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
                  className="w-full p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between text-left hover:border-[#111111] smooth-tap"
                >
                  <div>
                    <div className="text-[13px] font-bold text-[#111111] flex items-center gap-1.5">
                      <AppIcon name="gradCap" className="w-4 h-4" />
                      <span>成績・GPAカードを保存 (.PNG)</span>
                    </div>
                    <div className="text-[10.5px] text-[#71717A]">GPAと成績上位ベスト3科目を高画質PNG画像で保存</div>
                  </div>
                  <span className="text-[#71717A]">›</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolsMenuOpen(false);
                    exportTimetableIcs(props.uni, courses, classHours);
                    props.onToast?.('時間割 .ics ファイルをダウンロードしました');
                  }}
                  className="w-full p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between text-left hover:border-[#111111] smooth-tap"
                >
                  <div>
                    <div className="text-[13px] font-bold text-[#111111] flex items-center gap-1.5">
                      <AppIcon name="calendar" className="w-4 h-4" />
                      <span>端末OSカレンダーへ出力 (.ics)</span>
                    </div>
                    <div className="text-[10.5px] text-[#71717A]">
                      ワンタップで Apple / Google カレンダー取込ファイルを保存
                    </div>
                  </div>
                  <span className="text-[#71717A]">›</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolsMenuOpen(false);
                    setSemesterArchiveOpen(true);
                  }}
                  className="w-full p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between text-left hover:border-[#111111] smooth-tap"
                >
                  <div>
                    <div className="text-[13px] font-bold text-[#111111] flex items-center gap-1.5">
                      <AppIcon name="folder" className="w-4 h-4" />
                      <span>学期切替・過去学期アーカイブ</span>
                    </div>
                    <div className="text-[10.5px] text-[#71717A]">
                      現在の時間割を履歴保存 · {(props.semesterArchives ?? []).length}学期分を保存済
                    </div>
                  </div>
                  <span className="text-[#71717A]">›</span>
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
            <div onClick={() => setSemesterArchiveOpen(false)} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
            <div
              ref={semesterArchiveSheet.sheetRef}
              {...semesterArchiveSheet.bodyHandlers}
              className={getExpandableSheetFrameClass(semesterArchiveSheet.isFullscreen, semesterArchiveSheet.hasSheetInteracted, 'max-h-[84dvh]')}
            >
              <div
                ref={semesterArchiveSheet.headerDragZoneRef}
                {...semesterArchiveSheet.headerHandlers}
                className="px-5 pt-3 pb-3 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
              >
                <SheetGrabberBar grabberProps={semesterArchiveSheet.grabberProps} isFullscreen={semesterArchiveSheet.isFullscreen} />
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-[15px] font-bold text-[#111111]">学期アーカイブ・履歴保存</h3>
                    <p className="text-[10.5px] text-[#71717A] mt-0.5">現在のPlan {props.activePlan}を過去学期として記録できます</p>
                  </div>
                  <button onClick={() => setSemesterArchiveOpen(false)} className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]">
                    ✕
                  </button>
                </div>
              </div>
              <div className="p-5 pb-3 space-y-3 shrink-0">
              {props.onSaveSemesterArchive && (
                <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex gap-2">
                  <input
                    type="text"
                    value={archiveLabelInput}
                    onChange={(e) => setArchiveLabelInput(e.target.value)}
                    placeholder="例: 2026秋学期"
                    className="flex-1 min-w-0 bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-3 py-1.5 text-[11.5px] font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const lbl = archiveLabelInput.trim() || '2026秋学期';
                      props.onSaveSemesterArchive?.(lbl);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11px] font-bold shrink-0"
                  >
                    現在を保存
                  </button>
                </div>
              )}
              </div>
              <div ref={semesterArchiveSheet.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 pb-5 space-y-2">
                {(props.semesterArchives ?? []).length === 0 ? (
                  <div className="py-10 text-center text-[11.5px] text-[#71717A] bg-[#FAFAFA] rounded-2xl border border-[#E4E4E7]">
                    保存済みの過去学期データはありません
                  </div>
                ) : (
                  (props.semesterArchives ?? []).map((arch) => {
                    const expanded = viewingArchiveId === arch.id;
                    return (
                      <div key={arch.id} className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                        <button
                          type="button"
                          onClick={() => setViewingArchiveId(expanded ? null : arch.id)}
                          className="w-full flex items-center justify-between text-left"
                        >
                          <div>
                            <div className="text-[13px] font-bold text-[#111111]">{arch.semesterLabel}</div>
                            <div className="font-num text-[10px] text-[#71717A]">
                              {arch.courses.length}科目 · {arch.earnedCredits}単位 · GPA {arch.termGpa.toFixed(2)}
                            </div>
                          </div>
                          <span className="text-[11px] text-[#71717A]">{expanded ? '▲' : '▼'}</span>
                        </button>
                        {expanded && (
                          <div className="pt-2 border-t border-[#E4E4E7] space-y-1">
                            {arch.courses.map((c) => (
                              <div key={c.id} className="flex items-center justify-between text-[11px] bg-[#FFFFFF] px-2.5 py-1.5 rounded-xl border border-[#E4E4E7]">
                                <span className="font-semibold truncate">{DAYS[c.day]}{c.period} {c.name}</span>
                                <span className="font-num text-[#71717A] shrink-0">{c.actualGrade ?? c.grade} · {c.credits}単位</span>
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
              className="absolute inset-0 bg-[#111111]/45 anim-fade"
            />
            <div className="relative w-full max-w-[340px] bg-[#FFFFFF] rounded-3xl border border-[#E4E4E7] p-5 shadow-xl anim-pop space-y-3 text-center">
              <div className="w-10 h-10 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] mx-auto flex items-center justify-center text-[#111111]">
                <AppIcon name="key" className="w-5 h-5" />
              </div>
              <h3 className="text-[15px] font-bold text-[#111111]">個人AI APIキーが未登録です</h3>
              <p className="text-[11.5px] text-[#71717A] leading-relaxed">
                マイAIチューターは、ご自身のGeminiまたはChatGPT APIキーを登録している場合のみ利用できます。設定ページからAPIキーを登録してください。
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setApiKeyRequiredOpen(false)}
                  className="py-2.5 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[12px] font-semibold text-[#71717A] smooth-tap"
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
                  className="py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12px] font-bold smooth-tap"
                >
                  API設定へ移動 ›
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
