'use client';

import React, { useEffect, useMemo, useState } from 'react';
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
import { getUniversityMeta } from '@/data/universities';
import {
  USER_BYOK_EXCLUSIVE_TOOLS,
  generateAndPublishCourseTips,
  generateWithPreferredAi,
  runNoteSummaryAndQuizWithByok,
  runPlanExamPlanner,
  runUserByokExclusiveTool,
  splitAiTipHeading,
  type ByokExclusiveToolId,
} from '@/lib/aiClient';
import { getUniversityId } from '@/lib/komanaviService';
import { buildGoogleCalendarCourseUrl, exportTimetableIcs } from '@/lib/native';
import { useOverlayLock } from '@/lib/overlayNavigation';
import { useSwipeToClose } from '@/lib/useSwipeToClose';
import { AdMobBannerPreview } from '@/components/AdMobBannerPreview';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ContextualTipBanner } from '@/components/ContextualTipBanner';
import { CourseArchiveSheet } from '@/components/CourseArchiveSheet';
import { AllCourseReviewsModal, StarRatingPickerModal } from '@/components/CourseReviewsSheet';
import { GpaSimulatorModal } from '@/components/GpaSimulatorModal';
import { ModalPortal } from '@/components/ModalPortal';
import { ProfessorProfileModal } from '@/components/ProfessorProfileModal';
import { ReviewBoostBanner } from '@/components/ReviewBoostBanner';
import { ReviewWriteModal } from '@/components/ReviewWriteModal';
import { SyllabusFactCard } from '@/components/SyllabusFactCard';
import { TimetableImportModal } from '@/components/TimetableImportModal';
import { loadLocalReviewRewardStatus, type ReviewRewardStatus } from '@/lib/iapService';
import { moderateCourseReview, STANDARD_REVIEW_MIN_CHARS } from '@/lib/reviewGuard';
import type {
  AccountRoleMode,
  ByokAiProvider,
  CourseCategory,
  GradeLabel,
  GraduationSettings,
  PlanCode,
  ThemeMode,
  TimetableCourse,
  UniversityName,
} from '@/types/komanavi';

interface TimetableChapterProps {
  uni: UniversityName;
  activePlan: PlanCode;
  plans: Record<PlanCode, TimetableCourse[]>;
  syllabusCourses?: SyllabusCourseEntry[];
  courseCatalog: CourseCatalogItem[];
  graduationSettings: GraduationSettings;
  themeMode?: ThemeMode;
  accountRoleMode?: AccountRoleMode;
  permCalendar?: boolean;
  onOpenCalendarSettings?: () => void;
  onCopyPlan?: (fromPlan: PlanCode, toPlan: PlanCode) => void;
  byokAiProvider?: ByokAiProvider;
  byokGeminiKey?: string;
  userId?: string | null;
  authorLabel?: string;
  doodleIdx?: number;
  customPhotoUrl?: string | null;
  showDelayedTip?: boolean;
  onDismissTip?: () => void;
  onSelectPlan: (p: PlanCode) => void;
  onImportCourses: (courses: Omit<TimetableCourse, 'id'>[]) => void;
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
  onAddCourse: (course: Omit<TimetableCourse, 'id'>) => void;
  onUpdateGraduationSettings: (patch: Partial<GraduationSettings>) => void;
  onOpenCourseSearch: (initialQuery?: string, courseCode?: string | null) => void;
  onNavigateToAiSettings?: () => void;
  onUpdateCourseTips?: (
    courseCode: string,
    aiStudyTips: string[],
    attribution?: string,
    extra?: { summaryJp?: string; tags?: string[]; sampleReview?: string }
  ) => void;
  onOpenLegalReport?: (target: string) => void;
  onToast?: (msg: string) => void;
}

interface FriendDraftPreset {
  id: string;
  name: string;
  busyKeys: string[];
  isCustom?: boolean;
}

const FRIEND_TIMETABLE_PRESETS: FriendDraftPreset[] = [
  { id: 'haruka', name: 'はるか · 法学', busyKeys: ['0-1', '0-2', '1-1', '2-1', '2-4', '3-1', '4-2'] },
  { id: 'kenji', name: 'けんじ · 経営', busyKeys: ['0-2', '0-3', '1-2', '1-4', '2-2', '3-2', '4-1', '4-3'] },
];

function customDraftStorageKey(userId?: string | null): string {
  const clean = (userId || 'local-student').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return `komanavi_custom_friend_drafts_v1_${clean}`;
}

function parseKomanaviDraftCode(raw: string): { planLabel: string; busyKeys: string[] } | null {
  const clean = raw.trim();
  const match = clean.match(/KOMANAVI-DRAFT:([A-D]):([0-4]-[1-6](?:,[0-4]-[1-6])*)?/i);
  if (!match) return null;
  const planLabel = match[1].toUpperCase();
  const pairs = (match[2] || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^[0-4]-[1-6]$/.test(s));
  return { planLabel, busyKeys: Array.from(new Set(pairs)) };
}

export function TimetableChapter(props: TimetableChapterProps) {
  const [examMode, setExamMode] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [gpaModalOpen, setGpaModalOpen] = useState(false);
  const [draftCompareOpen, setDraftCompareOpen] = useState(false);
  const [customFriends, setCustomFriends] = useState<FriendDraftPreset[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(customDraftStorageKey(props.userId));
      return raw ? (JSON.parse(raw) as FriendDraftPreset[]) : [];
    } catch {
      return [];
    }
  });
  const [pasteFriendName, setPasteFriendName] = useState('');
  const [pasteDraftInput, setPasteDraftInput] = useState('');
  const [selectedFriendPreset, setSelectedFriendPreset] = useState<string>('haruka');
  const [copySourcePlan, setCopySourcePlan] = useState<PlanCode>('A');
  const [detailCourseId, setDetailCourseId] = useState<string | null>(null);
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
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(customDraftStorageKey(props.userId));
        setCustomFriends(raw ? (JSON.parse(raw) as FriendDraftPreset[]) : []);
      } catch {
        setCustomFriends([]);
      }
    }
  }, [props.userId]);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiOutput, setAiOutput] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [copiedAiAnswer, setCopiedAiAnswer] = useState(false);
  const [noteQuizOpen, setNoteQuizOpen] = useState(false);
  const [noteQuizText, setNoteQuizText] = useState('');
  const [noteQuizImage, setNoteQuizImage] = useState<string | null>(null);
  const [examTipsRefreshing, setExamTipsRefreshing] = useState(false);
  const [gradeTab, setGradeTab] = useState<'goal' | 'actual'>('goal');
  const [profProfileName, setProfProfileName] = useState<string | null>(null);
  const [addSlot, setAddSlot] = useState<{ day: number; period: number } | null>(null);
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
  const [shareCanvasEl, setShareCanvasEl] = useState<HTMLCanvasElement | null>(null);

  const draftSwipe = useSwipeToClose({ onClose: () => setDraftCompareOpen(false) });
  const shareSwipe = useSwipeToClose({ onClose: () => setShareOpen(false) });
  const courseSwipe = useSwipeToClose({ onClose: () => setDetailCourseId(null) });
  const addSlotSwipe = useSwipeToClose({ onClose: () => setAddSlot(null) });
  const toolsSwipe = useSwipeToClose({ onClose: () => setToolsMenuOpen(false) });

  useEffect(() => {
    setExamTipsShowAll(false);
    setGradeTab('goal');
    setCopiedAiAnswer(false);
    setNoteQuizOpen(false);
  }, [detailCourseId]);

  useEffect(() => {
    const onRecover = (ev: Event) => {
      const stepId = (ev as CustomEvent<{ stepId?: string }>).detail?.stepId;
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
        const list = props.plans[props.activePlan] ?? [];
        const withCatalog =
          list.find((c) => {
            const cat = findCatalogEntryForCourse(props.courseCatalog, c);
            return Boolean(cat && cat.aiStudyTips.length > 4);
          }) ??
          list.find((c) => Boolean(findCatalogEntryForCourse(props.courseCatalog, c))) ??
          list[0];
        if (withCatalog) {
          setDetailCourseId(withCatalog.id);
        } else if (props.courseCatalog[0]) {
          const seed = props.courseCatalog[0];
          props.onAddCourse({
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
        }
      }
    };
    window.addEventListener('komanavi-tutorial-recover', onRecover);
    return () => window.removeEventListener('komanavi-tutorial-recover', onRecover);
  }, [props.plans, props.activePlan, props.courseCatalog, props.onAddCourse]);

  useOverlayLock(toolsMenuOpen, () => setToolsMenuOpen(false));
  useOverlayLock(importOpen, () => setImportOpen(false));
  useOverlayLock(gpaModalOpen, () => setGpaModalOpen(false));
  useOverlayLock(draftCompareOpen, () => setDraftCompareOpen(false));
  useOverlayLock(shareOpen, () => setShareOpen(false));
  useOverlayLock(Boolean(detailCourseId), () => setDetailCourseId(null));
  useOverlayLock(Boolean(addSlot), () => setAddSlot(null));
  useOverlayLock(apiKeyRequiredOpen, () => setApiKeyRequiredOpen(false));

  const courses = props.plans[props.activePlan] ?? [];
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
  const activeCourse = detailCourseId ? courses.find((c) => c.id === detailCourseId) ?? null : null;

  // Compute Next Class HUD for Lockscreen / Widget preview
  const nextHudCourse = useMemo(() => {
    const ordered = [...courses].filter((c) => c.status !== 'cancelled').sort((a, b) => a.day - b.day || a.period - b.period);
    return ordered[0] ?? courses[0] ?? null;
  }, [courses]);

  const allFriendDrafts = useMemo(
    () => [...FRIEND_TIMETABLE_PRESETS, ...customFriends],
    [customFriends]
  );

  // Compute Shared Free Periods for #5 Draft Comparison
  const commonFreeSlots = useMemo(() => {
    const myBusy = new Set(courses.map((c) => `${c.day}-${c.period}`));
    const friend = allFriendDrafts.find((f) => f.id === selectedFriendPreset) ?? allFriendDrafts[0];
    const friendBusy = new Set<string>(friend?.busyKeys ?? []);
    const matches: { day: number; period: number; label: string }[] = [];
    for (let d = 0; d < 5; d++) {
      for (let p = 1; p <= 5; p++) {
        const key = `${d}-${p}`;
        if (!myBusy.has(key) && !friendBusy.has(key)) {
          matches.push({ day: d, period: p, label: `${DAYS[d]}曜 ${p}限` });
        }
      }
    }
    return matches;
  }, [courses, selectedFriendPreset, allFriendDrafts]);

  const syllabusList = props.syllabusCourses && props.syllabusCourses.length > 0 ? props.syllabusCourses : RITSUMEI_SYLLABUS;
  const slotSyllabus = addSlot
    ? syllabusList.filter((s) => s.day === addSlot.day && s.period === addSlot.period)
    : [];
  const fallbackSyllabus = addSlot
    ? syllabusList.filter((s) => !(s.day === addSlot.day && s.period === addSlot.period)).slice(0, 4)
    : [];

  useEffect(() => {
    if (!shareOpen || !shareCanvasEl) return;
    let cancelled = false;
    const drawShareCanvas = async () => {
      try {
        if (document.fonts?.ready) await document.fonts.ready;
      } catch {
        // Ignore font readiness errors and draw immediately
      }
      if (cancelled) return;
      const canvas = shareCanvasEl;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const activeFont =
        getComputedStyle(document.documentElement).getPropertyValue('--font-sans').trim() ||
        '"Noto Serif JP", serif';

      const W = 720;
      const H = 900;
      canvas.width = W;
      canvas.height = H;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = '#111111';
      ctx.font = `bold 28px ${activeFont}`;
      ctx.fillText(`コマナビ 時間割 · Plan ${props.activePlan}`, 40, 64);

      ctx.fillStyle = '#71717A';
      ctx.font = `600 18px ${activeFont}`;
      ctx.fillText(`${props.uni} 2027 春学期 · GPA ${gpa}/${scaleSpec.max.toFixed(1)} · ${totalCredits}単位`, 40, 96);

      const gx = 40;
      const gy = 130;
      const gw = 640;
      const gh = 670;
      const leftW = 54;
      const headH = 44;
      const colW = (gw - leftW) / 5;
      const rowH = (gh - headH) / 5;

      ctx.strokeStyle = '#E4E4E7';
      ctx.lineWidth = 2;
      ctx.strokeRect(gx, gy, gw, gh);

      DAYS.forEach((d, i) => {
        const cx = gx + leftW + i * colW;
        ctx.fillStyle = '#FAFAFA';
        ctx.fillRect(cx, gy, colW, headH);
        ctx.strokeRect(cx, gy, colW, headH);
        ctx.fillStyle = '#111111';
        ctx.font = `bold 18px ${activeFont}`;
        ctx.fillText(d, cx + colW / 2 - 9, gy + 28);
      });

      PERIODS.forEach((p, r) => {
        const ry = gy + headH + r * rowH;
        ctx.fillStyle = '#FAFAFA';
        ctx.fillRect(gx, ry, leftW, rowH);
        ctx.strokeRect(gx, ry, leftW, rowH);
        ctx.fillStyle = '#111111';
        ctx.font = `bold 18px ${activeFont}`;
        ctx.fillText(String(p.num), gx + 20, ry + rowH / 2 + 6);

        DAYS.forEach((_, cIdx) => {
          const cx = gx + leftW + cIdx * colW;
          ctx.strokeStyle = '#E4E4E7';
          ctx.strokeRect(cx, ry, colW, rowH);
          const course = courses.find((x) => x.day === cIdx && x.period === p.num);
          if (course) {
            const col = TT_COLORS[course.colorIdx] ?? TT_COLORS[0];
            ctx.fillStyle = col.bg;
            ctx.fillRect(cx + 6, ry + 6, colW - 12, rowH - 12);
            ctx.fillStyle = col.ink;
            ctx.font = `bold 15px ${activeFont}`;
            ctx.fillText(course.name.slice(0, 7), cx + 14, ry + 34);
            ctx.font = `500 13px ${activeFont}`;
            ctx.fillText(course.room.slice(0, 8), cx + 14, ry + 58);
          }
        });
      });

      ctx.fillStyle = '#71717A';
      ctx.font = `600 16px ${activeFont}`;
      ctx.fillText(`#春から${uniMeta.shortName} · komanavi.jp`, 40, 855);
    };
    void drawShareCanvas();
    return () => {
      cancelled = true;
    };
  }, [shareOpen, shareCanvasEl, props.activePlan, props.uni, uniMeta.shortName, scaleSpec.max, courses, gpa, totalCredits]);

  const handleDownloadShareImage = () => {
    if (!shareCanvasEl) return;
    const url = shareCanvasEl.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `komanavi-plan-${props.activePlan}.png`;
    a.click();
  };

  const handlePickSyllabus = (entry: SyllabusCourseEntry) => {
    if (!addSlot) return;
    const distinctColor = pickDistinctDayColor(courses, addSlot.day);
    props.onAddCourse({
      day: addSlot.day,
      period: addSlot.period,
      name: entry.title,
      room: entry.room,
      prof: entry.professor,
      credits: entry.credits,
      colorIdx: distinctColor,
      grade: 'A+',
      courseCode: entry.courseCode,
      absences: 0,
      examInfo: entry.examInfo,
      reviews: [`[${entry.evalBreakdown}] ${entry.sampleReview}`],
    });
    setAddSlot(null);
  };

  const linkedCatalog = activeCourse
    ? findCatalogEntryForCourse(props.courseCatalog, activeCourse)
    : null;

  const handleRefreshLinkedExamTips = async (forceRefresh = true) => {
    if (!activeCourse || examTipsRefreshing) return;
    setExamTipsRefreshing(true);
    const byokKey =
      props.byokGeminiKey?.trim() ||
      (typeof window !== 'undefined' ? localStorage.getItem('komanavi_byok_api_key')?.trim() ?? '' : '');
    const res = await generateAndPublishCourseTips({
      courseId: linkedCatalog?.id,
      universityId: linkedCatalog?.universityId ?? getUniversityId(props.uni),
      courseCode: linkedCatalog?.courseCode ?? activeCourse.courseCode ?? activeCourse.name,
      forceRefresh,
      universityName: linkedCatalog?.universityName || props.uni,
      courseTitle: linkedCatalog?.title ?? activeCourse.name,
      professor: linkedCatalog?.professor ?? activeCourse.prof,
      evalBreakdown: linkedCatalog?.evalBreakdown ?? activeCourse.examInfo,
      examInfo: linkedCatalog?.examInfo ?? activeCourse.examInfo,
      attendancePolicy: linkedCatalog?.attendancePolicy,
      tags: linkedCatalog?.tags,
      summaryJp: linkedCatalog?.summary.jp,
      userProvider: props.byokAiProvider ?? 'gemini',
      userApiKey: byokKey,
    });
    const codeKey = linkedCatalog?.courseCode ?? activeCourse.courseCode ?? activeCourse.name;
    props.onUpdateCourseTips?.(codeKey, res.tips, res.attribution, {
      summaryJp: res.summaryJp,
      tags: res.tags,
      sampleReview: res.sampleReview,
    });
    setExamTipsRefreshing(false);
    props.onToast?.(`${res.attribution} で更新しました`);
  };

  useEffect(() => {
    if (!activeCourse || !linkedCatalog || linkedCatalog.aiStudyTips.length >= 8 || examTipsRefreshing) return;
    void handleRefreshLinkedExamTips(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCourse?.id, linkedCatalog?.courseCode]);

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
    if (!byokKey) {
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
    if (res.ok && res.text && res.source === 'user-byok') {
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
    if (!byokKey) {
      setApiKeyRequiredOpen(true);
      return;
    }
    setAiLoading(true);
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
    if (!byokKey) {
      setApiKeyRequiredOpen(true);
      return;
    }
    setAiLoading(true);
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

  return (
    <div className="pb-16">
      <header className="sticky top-0 z-20 glass-bar px-4 pt-3 pb-2.5 border-b border-[#E4E4E7] flex items-center justify-between gap-2">
        <h1 className="text-[16px] font-bold tracking-tight text-[#111111] whitespace-nowrap shrink-0">時間割</h1>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => props.onOpenCourseSearch()}
            className="px-2.5 py-1.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10.5px] font-semibold text-[#111111] hover:border-[#111111] whitespace-nowrap shrink-0 transition"
          >
            講義検索
          </button>
          <button
            data-tutorial-target="tutorial-timetable-exam"
            onClick={() => setExamMode(!examMode)}
            className={`px-2.5 py-1.5 rounded-full border text-[10.5px] font-semibold whitespace-nowrap shrink-0 smooth-tap ${
              examMode ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A]'
            }`}
          >
            試験
          </button>
          <button
            type="button"
            data-tutorial-target="tutorial-timetable-import"
            onClick={() => setToolsMenuOpen(true)}
            className="px-2.5 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold whitespace-nowrap shrink-0 smooth-tap"
          >
            管理・取込 ▾
          </button>
        </div>
      </header>

      {props.showDelayedTip && props.onDismissTip && (
        <ContextualTipBanner
          doodleIdx={props.doodleIdx ?? 0}
          customPhotoUrl={props.customPhotoUrl ?? null}
          badge="時間割ガイド"
          text="講義タップで評価・AI対策を確認できます。取込や保存は右上のメニューから。"
          onDismiss={props.onDismissTip}
        />
      )}

      {props.accountRoleMode === 'obog' && (
        <div className="mx-4 mt-2.5 px-3 py-1.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2 text-[10.5px]">
          <span className="font-bold text-[#111111]">🎓 OB/OGモード: 履修実績アーカイブ閲覧中</span>
          <span className="text-[#71717A] truncate">振り返り・後輩アドバイス用に表示</span>
        </div>
      )}

      {totalCredits > props.graduationSettings.capLimit && (
        <div className="mx-4 mt-2 px-3 py-1.5 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-between gap-2 text-[10.5px]">
          <span className="font-bold text-[#B91C1C]">
            ⚠️ Plan {props.activePlan} が履修CAP上限（{props.graduationSettings.capLimit}単位）を
            {totalCredits - props.graduationSettings.capLimit}単位超過しています
          </span>
        </div>
      )}

      {/* Next-Class Live HUD Bar */}
      <div className="px-4 pt-2.5">
        <div className="px-3 py-1.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center gap-2">
          <span className="font-num text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#111111] text-[#FFFFFF] shrink-0">
            NEXT
          </span>
          <span className="text-[11px] font-semibold text-[#111111] truncate">
            {nextHudCourse
              ? `${DAYS[nextHudCourse.day]}${nextHudCourse.period} (${PERIODS[nextHudCourse.period - 1]?.time}) ${nextHudCourse.name} · ${nextHudCourse.room}`
              : '次の予定なし · +から履修追加'}
          </span>
        </div>
      </div>

      {/* Exam D-Day Pack Summary Banner */}
      {examMode && (
        <div className="mx-4 mt-2 px-3 py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] flex items-center justify-between gap-2 anim-pop">
          <div className="min-w-0 flex-1">
            <div className="font-num text-[11px] font-bold truncate">期末テスト D-14 · 全{courses.length}科目</div>
          </div>
          <span className="font-num text-[10px] font-bold px-2.5 py-1 rounded-full bg-[#FFFFFF]/15 whitespace-nowrap shrink-0">
            集中モード
          </span>
        </div>
      )}

      {/* 2-Row Split: Row 1 = Plan A~D, Row 2 = GPA & CAP */}
      <div className="px-4 pt-2.5 pb-2.5 flex flex-col gap-2">
        <div className="grid grid-cols-4 gap-1 bg-[#F4F4F5] p-1 rounded-2xl border border-[#E4E4E7]">
          {(['A', 'B', 'C', 'D'] as PlanCode[]).map((p) => (
            <button
              key={p}
              onClick={() => props.onSelectPlan(p)}
              className={`py-1.5 px-2 rounded-xl font-num text-[11px] font-bold whitespace-nowrap shrink-0 text-center transition ${
                props.activePlan === p ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A] hover:text-[#111111]'
              }`}
            >
              Plan {p}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setGpaModalOpen(true)}
          className="w-full flex items-center gap-2 font-num text-[11px] hover:opacity-80 transition"
        >
          <div className="flex-1 px-3 py-1.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-center whitespace-nowrap shrink-0">
            <span className="text-[#71717A]">GPA</span>
            <span className="font-bold text-[#111111] ml-1.5">{gpa}</span>
            <span className="text-[#71717A] text-[9.5px]">/{scaleSpec.max.toFixed(1)}</span>
          </div>
          <div className="flex-1 px-3 py-1.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-center whitespace-nowrap shrink-0">
            <span className="text-[#71717A]">CAP</span>
            <span
              className={`font-bold ml-1.5 ${
                totalCredits > props.graduationSettings.capLimit ? 'text-[#EF4444]' : 'text-[#111111]'
              }`}
            >
              {totalCredits}
            </span>
            <span className="text-[#71717A] text-[9.5px]">/{props.graduationSettings.capLimit}</span>
          </div>
        </button>
      </div>

      <div className="px-3 pt-1">
        <div className="rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] overflow-hidden">
          <div className="grid grid-cols-[34px_repeat(5,minmax(0,1fr))] border-b border-[#E4E4E7] bg-[#FAFAFA]">
            <div className="py-2 text-center font-num text-[9.5px] font-semibold text-[#71717A]">限</div>
            {DAYS.map((d) => (
              <div key={d} className="py-2 text-center text-[11px] font-bold text-[#111111] border-l border-[#E4E4E7]">
                {d}
              </div>
            ))}
          </div>

          {PERIODS.map((per) => (
            <div key={per.num} className="grid grid-cols-[34px_repeat(5,minmax(0,1fr))] border-b last:border-b-0 border-[#E4E4E7] min-h-[82px]">
              <div className="py-2 flex flex-col items-center justify-center bg-[#FAFAFA]">
                <span className="font-num text-[11px] font-bold text-[#111111]">{per.num}</span>
                <span className="font-num text-[8px] text-[#71717A] mt-0.5">{per.time}</span>
              </div>

              {DAYS.map((dayLabel, dayIdx) => {
                const c = courses.find((x) => x.day === dayIdx && x.period === per.num);
                if (!c) {
                  const isEmptyTutorialSlot = courses.length === 0 && dayIdx === 0 && per.num === 2;
                  return (
                    <button
                      key={dayLabel}
                      data-tutorial-target={isEmptyTutorialSlot ? 'tutorial-timetable-course' : undefined}
                      data-tutorial-empty-slot={isEmptyTutorialSlot ? 'true' : undefined}
                      onClick={() => {
                        setAddMode('syllabus');
                        setNewColorIdx(pickDistinctDayColor(courses, dayIdx));
                        setAddSlot({ day: dayIdx, period: per.num });
                      }}
                      aria-label={`${dayLabel}曜${per.num}限に講義追加`}
                      className="border-l border-[#E4E4E7] flex items-center justify-center text-[#E4E4E7] hover:text-[#111111] hover:bg-[#FAFAFA] transition"
                    >
                      <span className="text-[14px] font-medium">+</span>
                    </button>
                  );
                }
                const col = palette[c.colorIdx] ?? palette[0];
                return (
                  <div
                    key={dayLabel}
                    data-tutorial-target="tutorial-timetable-course"
                    data-tutorial-empty-slot="false"
                    onClick={() => {
                      setAiOutput(null);
                      setAiPrompt('');
                      setDetailCourseId(c.id);
                    }}
                    className="border-l border-[#E4E4E7] p-1 cursor-pointer"
                  >
                    <div
                      className={`w-full h-full rounded-xl p-1.5 flex flex-col justify-between smooth-tap ${
                        c.status === 'cancelled' ? 'opacity-65 ring-1 ring-[#EF4444]/60' : ''
                      }`}
                      style={{ background: col.bg, color: col.ink }}
                    >
                      <div className={`text-[10.5px] font-bold leading-tight line-clamp-2 ${c.status === 'cancelled' ? 'line-through' : ''}`}>
                        {c.name}
                      </div>
                      <div className="mt-1">
                        {c.status === 'cancelled' ? (
                          <span className="font-num text-[8px] font-bold px-1 rounded bg-[#EF4444] text-[#FFFFFF]">
                            休講
                          </span>
                        ) : examMode ? (
                          <div className="text-[8.5px] font-semibold leading-tight opacity-90 line-clamp-2">{c.examInfo}</div>
                        ) : (
                          <div className="flex items-center justify-between gap-0.5">
                            <span className="text-[8.5px] font-medium truncate opacity-85">{c.room}</span>
                            {c.actualGrade && (
                              <span className="font-num text-[8px] font-bold px-1 rounded bg-[#111111]/12 shrink-0">
                                {c.actualGrade}
                              </span>
                            )}
                            {c.absences >= Math.max(1, (c.maxAbsences ?? 4) - 1) && (
                              <span className="font-num text-[8px] font-bold px-1 rounded bg-[#EF4444] text-[#FFFFFF] shrink-0">
                                欠{c.absences}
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

        <AdMobBannerPreview className="mt-3" />
      </div>

      {/* Friend Timetable Draft Share & Common Free-Period Compare Modal (#5) */}
      {draftCompareOpen && (
        <ModalPortal>
          <div className="absolute inset-0 z-40 flex items-end justify-center sm:p-4">
            <div onClick={() => setDraftCompareOpen(false)} className="absolute inset-0 bg-[#111111]/25 backdrop-blur-[1px]" />
            <div ref={draftSwipe.sheetRef} {...draftSwipe.sheetHandlers} className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 anim-up space-y-3.5 will-change-transform">
              <div {...draftSwipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto cursor-grab" />
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-[15px] font-bold text-[#111111]">履修ドラフト共有 · 共通空きコマ比較</h3>
                  
                </div>
                <button onClick={() => setDraftCompareOpen(false)} className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]">
                  ✕
                </button>
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {allFriendDrafts.map((fr) => (
                  <div key={fr.id} className="relative flex items-center shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedFriendPreset(fr.id)}
                      className={`py-2 px-3 rounded-2xl border text-[11px] font-bold smooth-tap ${
                        selectedFriendPreset === fr.id
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#111111]'
                      }`}
                    >
                      {fr.name}
                    </button>
                    {fr.isCustom && (
                      <button
                        type="button"
                        aria-label="削除"
                        onClick={() => {
                          const next = customFriends.filter((x) => x.id !== fr.id);
                          setCustomFriends(next);
                          if (selectedFriendPreset === fr.id) setSelectedFriendPreset('haruka');
                          if (typeof window !== 'undefined') {
                            window.localStorage.setItem(customDraftStorageKey(props.userId), JSON.stringify(next));
                          }
                        }}
                        className="ml-1 w-5 h-5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[9px] text-[#71717A]"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                <div className="text-[10.5px] font-bold text-[#111111]">友だちのドラフトコードを取り込む</div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    maxLength={14}
                    value={pasteFriendName}
                    onChange={(e) => setPasteFriendName(e.target.value)}
                    placeholder="友だち名 (例: さくら)"
                    className="w-28 bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px]"
                  />
                  <input
                    type="text"
                    value={pasteDraftInput}
                    onChange={(e) => setPasteDraftInput(e.target.value)}
                    placeholder="KOMANAVI-DRAFT:A:0-1,1-2..."
                    className="flex-1 min-w-0 bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 font-num text-[10.5px]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const parsed = parseKomanaviDraftCode(pasteDraftInput);
                      if (!parsed) {
                        props.onToast?.('KOMANAVI-DRAFT:A:0-1,1-2... 形式のコードを貼付してください');
                        return;
                      }
                      const newEntry: FriendDraftPreset = {
                        id: `custom_${Date.now()}`,
                        name: `${pasteFriendName.trim() || '友だち'} · Plan ${parsed.planLabel}`,
                        busyKeys: parsed.busyKeys,
                        isCustom: true,
                      };
                      const next = [...customFriends, newEntry];
                      setCustomFriends(next);
                      setSelectedFriendPreset(newEntry.id);
                      setPasteFriendName('');
                      setPasteDraftInput('');
                      if (typeof window !== 'undefined') {
                        window.localStorage.setItem(customDraftStorageKey(props.userId), JSON.stringify(next));
                      }
                      props.onToast?.(`「${newEntry.name}」の空きコマ比較を追加しました`);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold shrink-0"
                  >
                    比較追加
                  </button>
                </div>
              </div>
              <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-[#111111]">共通空きコマ一覧</span>
                  <span className="font-num font-bold text-[#10B981]">{commonFreeSlots.length}コマ合致</span>
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-[140px] overflow-y-auto no-scrollbar">
                  {commonFreeSlots.map((slot) => (
                    <span
                      key={slot.label}
                      className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] font-num text-[10.5px] font-semibold text-[#111111]"
                    >
                      {slot.label}
                    </span>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const busyStr = courses.map((c) => `${c.day}-${c.period}`).join(',');
                  try {
                    await navigator.clipboard.writeText(`KOMANAVI-DRAFT:${props.activePlan}:${busyStr}`);
                    props.onToast?.('自分の履修ドラフトコードをコピーしました');
                  } catch {
                    props.onToast?.('ドラフトコードを生成しました');
                  }
                }}
                className="w-full py-2.5 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[12px] font-bold smooth-tap"
              >
                ドラフトをコピー
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Share Timetable Image Modal */}
      {shareOpen && (
        <ModalPortal>
          <div className="absolute inset-0 z-40 flex items-end justify-center sm:p-4">
            <div onClick={() => setShareOpen(false)} className="absolute inset-0 bg-[#111111]/25 backdrop-blur-[1px]" />
            <div ref={shareSwipe.sheetRef} {...shareSwipe.sheetHandlers} className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 anim-up will-change-transform">
              <div {...shareSwipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-3 cursor-grab" />
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-[15px] font-bold text-[#111111]">時間割シェア画像 · X / IG</h3>
                  <p className="text-[11px] text-[#71717A]">#春から{uniMeta.shortName} 用の画像を生成します</p>
                </div>
                <button onClick={() => setShareOpen(false)} className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]">
                  ✕
                </button>
              </div>
              <canvas ref={setShareCanvasEl} className="w-full rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF]" />
              <button
                onClick={handleDownloadShareImage}
                className="mt-3.5 w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold"
              >
                PNGとして保存
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Course Detail Modal with Unified 3-Part Flex Layout & Balanced AI Tutor */}
      {activeCourse && (
        <ModalPortal>
          <div className="absolute inset-0 z-40 flex items-end justify-center sm:p-4">
          <div onClick={() => setDetailCourseId(null)} className="absolute inset-0 bg-[#111111]/25 backdrop-blur-[1px]" />
          <div ref={courseSwipe.sheetRef} {...courseSwipe.sheetHandlers} className="relative w-full max-w-[430px] max-h-[88dvh] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] flex flex-col overflow-hidden anim-up will-change-transform">
            {/* Fixed Top Header (shrink-0) */}
            <div className="shrink-0 px-5 pt-3 pb-3 border-b border-[#E4E4E7] bg-[#FFFFFF]">
              <div {...courseSwipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-2.5 cursor-grab" />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span
                    className="inline-block font-num text-[10.5px] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0"
                    style={{
                      background: (palette[activeCourse.colorIdx] ?? palette[0]).bg,
                      color: (palette[activeCourse.colorIdx] ?? palette[0]).ink,
                    }}
                  >
                    {DAYS[activeCourse.day]}曜 {activeCourse.period}限 · {activeCourse.credits}単位
                  </span>
                  <h3 className="text-[16.5px] font-bold text-[#111111] mt-1.5 leading-snug">{activeCourse.name}</h3>
                  <div className="text-[11.5px] text-[#71717A] mt-0.5 flex items-center gap-2 flex-wrap">
                    <span>{activeCourse.room} ·</span>
                    <button
                      type="button"
                      onClick={() => setProfProfileName(activeCourse.prof)}
                      className="font-semibold text-[#111111] underline underline-offset-2 hover:opacity-75 smooth-tap"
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
                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border whitespace-nowrap shrink-0 ${
                        activeCourse.status === 'cancelled'
                          ? 'bg-[#EF4444] border-[#EF4444] text-[#FFFFFF]'
                          : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                      }`}
                    >
                      {activeCourse.status === 'cancelled' ? '休講中 · 解除' : '休講マーク'}
                    </button>
                    <a
                      href={buildGoogleCalendarCourseUrl(props.uni, activeCourse)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-[#FAFAFA] border border-[#E4E4E7] text-[#111111] hover:border-[#111111] whitespace-nowrap shrink-0"
                    >
                      📅 Googleカレンダーに追加 ↗
                    </a>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setArchiveOpen(true)}
                    className="px-2.5 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[10px] font-bold text-[#111111] hover:border-[#111111] whitespace-nowrap shrink-0 smooth-tap"
                  >
                    まとめ
                  </button>
                  <button
                    onClick={() => setDetailCourseId(null)}
                    className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px] whitespace-nowrap shrink-0"
                  >
                    ✕
                  </button>
                </div>
              </div>
            </div>

            {/* Scrollable Body (flex-1 min-h-0 overflow-y-auto pt-3) */}
            <div ref={courseSwipe.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 pt-3 pb-4">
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
                        gradeTab === t.id ? 'bg-[#FFFFFF] text-[#111111] shadow-xs' : 'text-[#71717A]'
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

            <div className="mt-3 p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[12px] font-bold text-[#111111]">欠席カウンター</span>
                    {activeCourse.absences >= Math.max(1, (activeCourse.maxAbsences ?? 4) - 1) && (
                      <span className="px-2 py-0.5 rounded-full bg-[#EF4444]/10 text-[#EF4444] text-[9.5px] font-bold">
                        {activeCourse.absences > (activeCourse.maxAbsences ?? 4) ? '上限超過' : '落単注意'}
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-[#71717A] mt-0.5">
                    許容上限 {activeCourse.maxAbsences ?? 4}回 · {(activeCourse.maxAbsences ?? 4) + 1}回目で不可リスク
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => props.onUpdateCourse(activeCourse.id, { absences: Math.max(0, activeCourse.absences - 1) })}
                    className="w-8 h-8 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] font-bold text-[14px] text-[#111111]"
                  >
                    −
                  </button>
                  <span
                    className={`font-num text-[13px] font-bold min-w-[46px] text-center ${
                      activeCourse.absences >= Math.max(1, (activeCourse.maxAbsences ?? 4) - 1)
                        ? 'text-[#EF4444]'
                        : 'text-[#111111]'
                    }`}
                  >
                    {activeCourse.absences} / {activeCourse.maxAbsences ?? 4}回
                  </span>
                  <button
                    data-tutorial-target="tutorial-attendance-plus"
                    onClick={() =>
                      props.onUpdateCourse(activeCourse.id, {
                        absences: Math.min((activeCourse.maxAbsences ?? 4) + 2, activeCourse.absences + 1),
                      })
                    }
                    className="w-8 h-8 rounded-full bg-[#111111] text-[#FFFFFF] font-bold text-[14px]"
                  >
                    ＋
                  </button>
                </div>
              </div>
              <div className="space-y-1">
                <div className="w-full h-1.5 rounded-full bg-[#E4E4E7] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      activeCourse.absences >= Math.max(1, (activeCourse.maxAbsences ?? 4) - 1)
                        ? 'bg-[#EF4444]'
                        : 'bg-[#10B981]'
                    }`}
                    style={{
                      width: `${Math.min(100, Math.round((activeCourse.absences / Math.max(1, activeCourse.maxAbsences ?? 4)) * 100))}%`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] text-[#71717A]">
                  <span>許容上限設定</span>
                  <div className="flex items-center gap-1">
                    {[3, 4, 5, 6].map((lim) => (
                      <button
                        key={lim}
                        type="button"
                        onClick={() => props.onUpdateCourse(activeCourse.id, { maxAbsences: lim })}
                        className={`px-1.5 py-0.5 rounded font-num text-[9.5px] font-bold border ${
                          (activeCourse.maxAbsences ?? 4) === lim
                            ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                            : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A]'
                        }`}
                      >
                        {lim}回
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-3 p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7]">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11.5px] font-bold text-[#111111]">ブロックカラー · 8色</span>
                  <span className="font-num text-[9.5px] font-semibold px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111]">
                    {activeCourse.colorLocked ? '🔒 固定中' : '自動 · 同曜日重複なし'}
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
                <>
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

                  {/* Bilingual Syllabus Summary & Tags integrated directly */}
                  <div className="p-2.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-bold text-[#111111]">シラバス要約 · JP / EN</span>
                      <div className="flex items-center gap-1 bg-[#FFFFFF] p-0.5 rounded-lg border border-[#E4E4E7]">
                        {(['jp', 'en'] as const).map((l) => (
                          <button
                            key={l}
                            type="button"
                            onClick={() => setSummaryLang(l)}
                            className={`px-1.5 py-0.5 rounded font-num text-[9px] font-bold uppercase ${
                              summaryLang === l ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A]'
                            }`}
                          >
                            {l}
                          </button>
                        ))}
                      </div>
                    </div>
                    <p className="text-[11px] text-[#111111]/90 leading-[1.6]">{linkedCatalog.summary[summaryLang]}</p>
                    <div className="text-[9.5px] text-[#71717A] pt-1 border-t border-[#E4E4E7]">
                      評価: {linkedCatalog.evalBreakdown} · 出席: {linkedCatalog.attendancePolicy}
                    </div>
                  </div>

                  {/* 8-item AI Exam Prep (Shows 1-4 immediately; expand 5-8 via もっと見る without extra collapse step) */}
                  <div className="rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] overflow-hidden">
                    <div className="px-2.5 py-2 flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0 text-left">
                        <span className="text-[10.5px] font-bold text-[#111111] truncate">過去問傾向・AI試験対策</span>
                        <span className="font-num text-[9px] px-1.5 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] whitespace-nowrap shrink-0">
                          {linkedCatalog.aiStudyTips.length}項目
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={examTipsRefreshing}
                          onClick={() => void handleRefreshLinkedExamTips(true)}
                          className="px-2 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[9.5px] font-semibold text-[#111111] hover:border-[#111111] disabled:opacity-50 whitespace-nowrap shrink-0 smooth-tap"
                        >
                          {examTipsRefreshing ? '更新中...' : '↻ 再生成'}
                        </button>
                        {props.onOpenLegalReport && (
                          <button
                            type="button"
                            onClick={() => {
                              const tgt = `${linkedCatalog.courseCode} ${activeCourse.name}`;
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
                      {(examTipsShowAll
                        ? linkedCatalog.aiStudyTips
                        : linkedCatalog.aiStudyTips.slice(0, 4)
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
                      {linkedCatalog.aiStudyTips.length > 4 && (
                        <button
                          type="button"
                          data-tutorial-target="tutorial-past-exam-more"
                          onClick={() => setExamTipsShowAll((v) => !v)}
                          className="w-full py-1.5 rounded-lg bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-bold text-[#111111] hover:border-[#111111] smooth-tap"
                        >
                          {examTipsShowAll
                            ? '5〜8項目を折りたたむ ∧'
                            : `もっと見る（残り${linkedCatalog.aiStudyTips.length - 4}項目） ∨`}
                        </button>
                      )}
                      {linkedCatalog.copyrightSafeNotice && (
                        <div className="text-[9px] text-[#71717A] pt-0.5 truncate">
                          {linkedCatalog.copyrightSafeNotice}
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}

              {/* Personal API AI Tutor */}
              <div
                data-tutorial-target="tutorial-my-ai-tutor"
                className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-bold text-[#111111] truncate">マイAIチューター</span>
                  <span className="text-[10px] font-medium text-[#71717A] whitespace-nowrap shrink-0">
                    {props.byokGeminiKey?.trim()
                      ? `${(props.byokAiProvider ?? 'gemini') === 'openai' ? 'ChatGPT API連携' : 'Gemini API連携'}`
                      : '個人API未登録 · 設定が必要'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() => void runHybridAiTutor('report')}
                    className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-semibold text-[#111111] hover:border-[#111111] whitespace-nowrap shrink-0"
                  >
                    レポート構成
                  </button>
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() => void runHybridAiTutor('pass_plan')}
                    className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-semibold text-[#111111] hover:border-[#111111] whitespace-nowrap shrink-0"
                  >
                    F回避・目標達成
                  </button>
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() => void runHybridAiTutor('summary')}
                    className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-semibold text-[#111111] hover:border-[#111111] whitespace-nowrap shrink-0"
                  >
                    要点整理
                  </button>
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() => void runHybridAiTutor('exam_plan')}
                    className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-semibold text-[#111111] hover:border-[#111111] whitespace-nowrap shrink-0"
                  >
                    全科目試験プラン
                  </button>
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() => void runHybridAiTutor('weekly')}
                    className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-semibold text-[#111111] hover:border-[#111111] whitespace-nowrap shrink-0"
                  >
                    週間バランス診断
                  </button>
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() => {
                      if (!getActiveByokKey()) {
                        setApiKeyRequiredOpen(true);
                        return;
                      }
                      setNoteQuizOpen((v) => !v);
                    }}
                    className={`px-2.5 py-1 rounded-full border text-[10px] font-semibold whitespace-nowrap shrink-0 ${
                      noteQuizOpen
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#111111] hover:border-[#111111]'
                    }`}
                  >
                    ノート・資料クイズ
                  </button>
                </div>

                {/* Integrated 4 BYOK Drills */}
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {USER_BYOK_EXCLUSIVE_TOOLS.map((tool) => (
                    <button
                      key={tool.id}
                      type="button"
                      disabled={aiLoading}
                      onClick={() => void runByokDrillInTutor(tool.id, tool.label)}
                      className="px-2 py-0.5 rounded-lg bg-[#FFFFFF] border border-[#E4E4E7] text-[9.5px] font-medium text-[#71717A] hover:text-[#111111] hover:border-[#111111] whitespace-nowrap shrink-0"
                    >
                      {tool.icon} {tool.label}
                    </button>
                  ))}
                </div>

                {noteQuizOpen && (
                  <div className="p-2.5 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-2 anim-fade">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-bold text-[#111111]">
                        ノート・資料から1分要約＆予想クイズ
                      </span>
                      <span className="text-[9px] text-[#71717A]">個人API連携専用</span>
                    </div>
                    <textarea
                      rows={3}
                      value={noteQuizText}
                      onChange={(e) => setNoteQuizText(e.target.value)}
                      placeholder="授業メモやレジュメの文章を貼り付け（または下の写真選択）..."
                      className="w-full bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl p-2 text-[10.5px] focus:outline-none focus:border-[#111111] resize-none"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <label className="px-2.5 py-1 rounded-lg bg-[#F4F4F5] border border-[#E4E4E7] text-[10px] font-semibold text-[#111111] cursor-pointer">
                        {noteQuizImage ? '📷 画像選択済' : '📷 ノート写真を選択'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            const reader = new FileReader();
                            reader.onload = () => setNoteQuizImage(String(reader.result ?? ''));
                            reader.readAsDataURL(f);
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        disabled={aiLoading}
                        onClick={() => void runNoteQuizInTutor()}
                        className="px-3 py-1 rounded-lg bg-[#111111] text-[#FFFFFF] text-[10px] font-bold shrink-0"
                      >
                        {aiLoading ? '生成中...' : '要約・クイズ生成'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && aiPrompt.trim()) void runHybridAiTutor('ask');
                    }}
                    placeholder="AIにこの講義・試験対策を質問..."
                    className="flex-1 bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1 text-[11px]"
                  />
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() => void runHybridAiTutor('ask')}
                    className="px-2.5 py-1 rounded-xl bg-[#111111] text-[#FFFFFF] text-[10px] font-bold whitespace-nowrap shrink-0"
                  >
                    {aiLoading ? '解析中' : 'AI質問'}
                  </button>
                </div>
                {aiOutput && (
                  <div className="p-3 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-2">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E4E4E7]">
                      <span className="text-[10px] font-bold text-[#71717A]">AI回答</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyAiOutput()}
                        aria-label="回答をコピー"
                        className="px-2.5 py-1 rounded-lg bg-[#F4F4F5] border border-[#E4E4E7] text-[10px] font-semibold text-[#111111] hover:border-[#111111] flex items-center gap-1 smooth-tap"
                      >
                        {copiedAiAnswer ? '✓ コピー済' : '📋 コピー'}
                      </button>
                    </div>
                    <div className="text-[11px] text-[#111111] whitespace-pre-line leading-[1.68]">
                      {aiOutput}
                    </div>
                  </div>
                )}
              </div>

              <SyllabusFactCard
                evalBreakdown={linkedCatalog?.evalBreakdown ?? activeCourse.examInfo}
                examInfo={activeCourse.examInfo}
                attendancePolicy={linkedCatalog?.attendancePolicy ?? 'シラバス準拠'}
                tags={linkedCatalog?.tags ?? []}
                academicYear={linkedCatalog?.academicYear}
                reviewCount={linkedCatalog?.userReviews.length ?? activeCourse.reviews.length}
                onStartReview={() => setReviewWriteOpen(true)}
              />

              {/* Image 5 Complete Student Reviews & Multi-Criteria Rating Form */}
              <div className="space-y-2 pt-1">
                <ReviewBoostBanner status={proStatus} onOpenWrite={() => setReviewWriteOpen(true)} />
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
                      15秒ガイドで投稿 ›
                    </button>
                  </div>
                </div>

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
          <div className="absolute inset-0 z-40 flex items-end justify-center sm:p-4">
          <div onClick={() => setAddSlot(null)} className="absolute inset-0 bg-[#111111]/25 backdrop-blur-[1px]" />
          <div ref={addSlotSwipe.sheetRef} {...addSlotSwipe.sheetHandlers} className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 max-h-[84vh] overflow-y-auto no-scrollbar anim-up will-change-transform">
            <div {...addSlotSwipe.handleHandlers} className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-3 cursor-grab" />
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
              <div className="flex items-center gap-1 bg-[#F4F4F5] p-1 rounded-2xl border border-[#E4E4E7]">
                <button
                  onClick={() => setAddMode('syllabus')}
                  className={`px-3 py-1 rounded-xl text-[11px] font-bold transition ${
                    addMode === 'syllabus' ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A]'
                  }`}
                >
                  シラバス検索
                </button>
                <button
                  onClick={() => setAddMode('manual')}
                  className={`px-3 py-1 rounded-xl text-[11px] font-bold transition ${
                    addMode === 'manual' ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A]'
                  }`}
                >
                  手入力
                </button>
              </div>

              {addMode === 'syllabus' && (
                <div className="flex items-center gap-1 bg-[#F4F4F5] p-1 rounded-2xl border border-[#E4E4E7]">
                  {(['jp', 'en'] as const).map((lang) => (
                    <button
                      key={lang}
                      onClick={() => setSummaryLang(lang)}
                      className={`px-2 py-0.5 rounded-xl font-num text-[10px] font-bold uppercase ${
                        summaryLang === lang ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A]'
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
                {[...slotSyllabus, ...fallbackSyllabus].map((item) => {
                  const isExactSlot = item.day === addSlot.day && item.period === addSlot.period;
                  return (
                    <div key={item.courseCode} className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7]">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-num text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111]">
                              {item.campus} · {isExactSlot ? '同時限開講' : `${DAYS[item.day]}${item.period}候補`}
                            </span>
                            <span className="font-num text-[10px] text-[#71717A]">{item.courseCode}</span>
                          </div>
                          <div className="text-[13.5px] font-bold text-[#111111] mt-1">{item.title}</div>
                          <div className="text-[11px] text-[#71717A]">
                            {item.room} · {item.professor} · {item.evalBreakdown}
                          </div>
                        </div>
                        <button
                          onClick={() => handlePickSyllabus(item)}
                          className="px-3 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold shrink-0"
                        >
                          追加
                        </button>
                      </div>
                      <p className="text-[11.5px] text-[#111111]/85 mt-2 leading-relaxed">{item.summary[summaryLang]}</p>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {item.tags.map((tg) => (
                          <span key={tg} className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-medium text-[#71717A]">
                            {tg}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-3">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="講義名 例: 商法総則"
                  className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2.5 text-[13px] font-bold focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111]"
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={newRoom}
                    onChange={(e) => setNewRoom(e.target.value)}
                    placeholder="教室"
                    className="bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3 py-2 text-[12px] font-semibold focus:outline-none focus:bg-[#FFFFFF]"
                  />
                  <input
                    type="text"
                    value={newProf}
                    onChange={(e) => setNewProf(e.target.value)}
                    placeholder="担当教員"
                    className="bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3 py-2 text-[12px] font-semibold focus:outline-none focus:bg-[#FFFFFF]"
                  />
                  <select
                    value={newCredits}
                    onChange={(e) => setNewCredits(Number(e.target.value))}
                    className="bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3 py-2 text-[12px] font-num font-semibold"
                  >
                    <option value={2}>2単位</option>
                    <option value={1}>1単位</option>
                    <option value={4}>4単位</option>
                  </select>
                </div>
                <div>
                  <div className="text-[11px] font-semibold text-[#71717A] mb-1.5">ブロックカラー</div>
                  <div className="grid grid-cols-8 gap-1.5">
                    {TT_COLORS.map((sw) => (
                      <button
                        key={sw.id}
                        type="button"
                        onClick={() => setNewColorIdx(sw.id)}
                        className={`h-7 rounded-full border ${
                          newColorIdx === sw.id ? 'border-[#111111] border-[2px]' : 'border-[#E4E4E7]'
                        }`}
                        style={{ background: sw.bg }}
                      />
                    ))}
                  </div>
                </div>
                <button
                  onClick={() => {
                    if (!newName.trim()) return;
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
                      examInfo: '期末試験・レポート',
                      reviews: ['新規追加された講義です。'],
                    });
                    setNewName('');
                    setNewRoom('');
                    setNewProf('');
                    setAddSlot(null);
                  }}
                  className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold"
                >
                  時間割に登録
                </button>
              </div>
            )}
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Unified Tools Action Sheet Modal (Unclutters Top Header) */}
      {toolsMenuOpen && (
        <ModalPortal>
          <div className="absolute inset-0 z-40 flex items-end justify-center sm:p-4">
            <div onClick={() => setToolsMenuOpen(false)} className="absolute inset-0 bg-[#111111]/25 backdrop-blur-[1px]" />
            <div ref={toolsSwipe.sheetRef} {...toolsSwipe.sheetHandlers} className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 anim-up space-y-2.5 will-change-transform">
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
                    <div className="text-[13px] font-bold text-[#111111]">📷 時間割AI自動取込 (写真・PDF)</div>
                    
                  </div>
                  <span className="text-[#71717A]">›</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setToolsMenuOpen(false);
                    setDraftCompareOpen(true);
                  }}
                  className="w-full p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between text-left hover:border-[#111111] smooth-tap"
                >
                  <div>
                    <div className="text-[13px] font-bold text-[#111111]">👥 履修ドラフト共有・共通空きコマ比較</div>
                    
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
                    <div className="text-[13px] font-bold text-[#111111]">🖼 時間割シェア画像保存 (PNG)</div>
                    <div className="text-[10.5px] text-[#71717A]">#春から{uniMeta.shortName} 用カードを書き出し</div>
                  </div>
                  <span className="text-[#71717A]">›</span>
                </button>
                {props.onCopyPlan && (
                  <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                    <div className="text-[12px] font-bold text-[#111111]">
                      📋 別プランから現在の Plan {props.activePlan} へ複製
                    </div>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={copySourcePlan}
                        onChange={(e) => setCopySourcePlan(e.target.value as PlanCode)}
                        className="flex-1 bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-bold"
                      >
                        {(['A', 'B', 'C', 'D'] as PlanCode[])
                          .filter((p) => p !== props.activePlan)
                          .map((p) => (
                            <option key={p} value={p}>
                              Plan {p}（{(props.plans[p] ?? []).length}科目）
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          const src = copySourcePlan === props.activePlan ? (['A', 'B', 'C', 'D'] as PlanCode[]).find((x) => x !== props.activePlan) ?? 'A' : copySourcePlan;
                          props.onCopyPlan?.(src, props.activePlan);
                          setToolsMenuOpen(false);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11px] font-bold shrink-0"
                      >
                        複製する
                      </button>
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (props.permCalendar === false) {
                      props.onOpenCalendarSettings?.();
                      props.onToast?.('マイページでOSカレンダー連携をONにすると自動同期ガイドも有効になります（.ics書き出しを実行します）');
                    }
                    setToolsMenuOpen(false);
                    exportTimetableIcs(props.uni, courses);
                  }}
                  className="w-full p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between text-left hover:border-[#111111] smooth-tap"
                >
                  <div>
                    <div className="text-[13px] font-bold text-[#111111]">📅 端末OSカレンダーへ出力 (.ics)</div>
                    <div className="text-[10.5px] text-[#71717A]">
                      {props.permCalendar ? 'カレンダー連携 ON · 同期準備完了' : '現在連携OFF（.icsダウンロード可）'}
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
          activePlan={props.activePlan}
          byokAiProvider={props.byokAiProvider}
          byokApiKey={props.byokGeminiKey}
          onClose={() => setImportOpen(false)}
          onApplyCourses={props.onImportCourses}
        />
      )}

      {gpaModalOpen && (
        <GpaSimulatorModal
          activePlan={props.activePlan}
          courses={courses}
          settings={props.graduationSettings}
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
            if (rewardUnlocked) {
              props.onToast?.('レビュー3件達成！購入ストック +10いいねが加算されました');
            } else {
              props.onToast?.('在学生レビューを投稿しました');
            }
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

      {apiKeyRequiredOpen && (
        <ModalPortal>
          <div className="absolute inset-0 z-[60] flex items-center justify-center p-5">
            <div
              onClick={() => setApiKeyRequiredOpen(false)}
              className="absolute inset-0 bg-[#111111]/45 backdrop-blur-[2px] anim-fade"
            />
            <div className="relative w-full max-w-[340px] bg-[#FFFFFF] rounded-3xl border border-[#E4E4E7] p-5 shadow-xl anim-pop space-y-3 text-center">
              <div className="w-10 h-10 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] mx-auto flex items-center justify-center text-[18px]">
                🔑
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
