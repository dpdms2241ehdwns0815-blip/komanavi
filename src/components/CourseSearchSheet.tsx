'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DAYS, pickDistinctDayColor } from '@/data/constants';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import {
  buildCourseAiCacheKey,
  generateAndPublishCourseTips,
  loadSavedCourseAiTipsCache,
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
import { cleanRoomLabel } from '@/lib/cleanRoomLabel';
import { AppIcon } from '@/components/AppIcon';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { getUniversityId } from '@/lib/komanaviService';
import { getSupportedUniversity } from '@/data/universities';
import {
  getCourseAiTipsV10,
  searchCoursesV10,
  type V10CourseSearchResult,
} from '@/lib/komanaviClientV10';
import { loadLocalReviewRewardStatus, type ReviewRewardStatus } from '@/lib/iapService';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { buildGoogleCalendarCourseUrl } from '@/lib/native';
import { useOverlayLock } from '@/lib/overlayNavigation';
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
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { AllCourseReviewsModal, StarRatingPickerModal } from '@/components/CourseReviewsSheet';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { MyAiTutorPanel } from '@/components/MyAiTutorPanel';
import { ProfessorProfileModal, buildProfessorAggregates } from '@/components/ProfessorProfileModal';
import { ReviewWriteModal } from '@/components/ReviewWriteModal';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import {
  coerceCourseTextField,
  courseMatchesSearchQuery,
  normalizeCourseSearchText,
} from '@/lib/textNormalize';
import {
  queryCourseSearchWorker,
  syncCourseSearchWorkerIndex,
} from '@/lib/catalog/courseSearchWorkerClient';
import {
  formatFacultyBadgeLabel,
  isStudentFacultyFilterable,
  matchesStudentFaculty,
  resolveCourseFacultyName,
  type SearchableCourseRecord,
} from '@/lib/catalog/courseSearchEngine';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import type { ByokAiProvider, PlanCode, TimetableCourse, UniversityName } from '@/types/komanavi';

interface CourseSearchSheetProps {
  uni: UniversityName;
  userFaculty?: string;
  activePlan: PlanCode;
  initialQuery?: string;
  initialCourseCode?: string | null;
  initialProfessorName?: string | null;
  catalog: CourseCatalogItem[];
  r2CatalogUnavailable?: boolean;
  byokAiProvider?: ByokAiProvider;
  byokApiKey?: string;
  currentUserId?: string | null;
  userEmail?: string;
  isAdminUser?: boolean;
  onToast?: (msg: string) => void;
  onClose: () => void;
  onAddToTimetable: (course: Omit<TimetableCourse, 'id'>) => void;
  onOpenTimetableImport?: () => void;
  onAddCourseReview: (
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
  onNavigateToAiSettings?: () => void;
  isGuest?: boolean;
  onRequireAuthGate?: (reasonText: string, title?: string) => void;
}

function stripLeadingUniversityName(text: string, universityName: string): string {
  const trimmed = text.trim();
  const uniTrimmed = universityName.trim();
  if (!trimmed || !uniTrimmed) return trimmed;
  if (!trimmed.startsWith(uniTrimmed)) return trimmed;
  return trimmed.slice(uniTrimmed.length).replace(/^[\s・·:：]+/, '').trimStart();
}

function formatCourseCardDisplayTag(rawTag: string): string | null {
  const trimmed = rawTag.trim();
  if (!trimmed) return null;
  if (/^lang:/i.test(trimmed)) {
    const lang = trimmed.slice(5).trim();
    if (!lang || lang === '日本語') return null;
    return lang;
  }
  return trimmed;
}

const isCourseNoExam = (c: CourseCatalogItem): boolean =>
  c.tags.some((t) => t.includes('試験なし') || t.includes('テストなし')) ||
  c.examInfo.includes('試験なし') ||
  c.examInfo.includes('テストなし');

const isCourseOnline = (c: CourseCatalogItem): boolean =>
  c.tags.some((t) => t.includes('オンライン') || t.includes('オンデマンド')) ||
  c.room.includes('オンライン') ||
  c.room.includes('オンデマンド');

const isCourseRakutan = (c: CourseCatalogItem): boolean =>
  c.easinessRating >= 4.0 || c.tags.some((t) => t.includes('楽単'));

const isCourseEnglish = (c: CourseCatalogItem): boolean =>
  c.tags.some((t) => /^lang:/i.test(t) && t !== 'lang:日本語');

function StarRow({ score }: { score: number }) {
  const filled = Math.round(score);
  return (
    <span className="font-num text-[11px] tracking-tight text-ink-primary">
      {'★'.repeat(Math.max(0, Math.min(5, filled)))}
      <span className="text-[#D1D6DB]">{'★'.repeat(Math.max(0, 5 - filled))}</span>
    </span>
  );
}

export function CourseSearchSheet({
  uni,
  userFaculty = '',
  activePlan,
  initialQuery = '',
  initialCourseCode = null,
  initialProfessorName = null,
  catalog,
  r2CatalogUnavailable,
  byokAiProvider = 'gemini',
  byokApiKey = '',
  currentUserId,
  userEmail = '',
  isAdminUser = false,
  onToast,
  onClose,
  onAddToTimetable,
  onOpenTimetableImport,
  onAddCourseReview,
  onDeleteCourseReview,
  onUpdateCourseTips,
  onOpenLegalReport,
  onNavigateToAiSettings,
  isGuest = false,
  onRequireAuthGate,
}: CourseSearchSheetProps) {
  const studentFaculty = isStudentFacultyFilterable(userFaculty) ? userFaculty.trim() : '';
  const [facultyScope, setFacultyScope] = useState<'my_faculty' | 'all'>(() =>
    studentFaculty ? 'my_faculty' : 'all'
  );
  useEffect(() => {
    setFacultyScope(studentFaculty ? 'my_faculty' : 'all');
  }, [studentFaculty]);
  const [query, setQuery] = useState(initialQuery);
  const deferredQuery = React.useDeferredValue(query);
  const [visibleLimit, setVisibleLimit] = useState(24);
  const [tagFilter, setTagFilter] = useState<string>('すべて');
  const [v10Filter, setV10Filter] = useState<'none' | 'rakutan' | 'no_exam' | 'online'>('none');
  const [sortBy, setSortBy] = useState<'overall' | 'rakutan' | 'fulfillment' | 'reviews'>('overall');
  const [v10Result, setV10Result] = useState<{ universityId: string; courses: V10CourseSearchResult[] } | null>(null);
  const [v10Loading, setV10Loading] = useState(false);
  const [selectedCode, setSelectedCode] = useState<string | null>(initialCourseCode);
  const [profProfileName, setProfProfileName] = useState<string | null>(initialProfessorName);
  const [lang, setLang] = useState<'jp' | 'en'>('jp');
  const [examTipsShowAll, setExamTipsShowAll] = useState(false);
  const [proStatus, setProStatus] = useState<ReviewRewardStatus>(() => loadLocalReviewRewardStatus(currentUserId));

  useEffect(() => {
    setProStatus(loadLocalReviewRewardStatus(currentUserId));
  }, [currentUserId]);
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [starPickerOpen, setStarPickerOpen] = useState(false);
  const [allReviewsOpen, setAllReviewsOpen] = useState(false);
  const [inlineModError, setInlineModError] = useState<string | null>(null);
  const [inlineChecking, setInlineChecking] = useState(false);
  const chipDrag = useHorizontalDragScroll();
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);
  const swipe = useExpandableSheet({ onClose });

  const [revOverall, setRevOverall] = useState(5);
  const [revEasiness, setRevEasiness] = useState(4);
  const [revFulfillment, setRevFulfillment] = useState(5);
  const [revWorkload, setRevWorkload] = useState(4);
  const [revAttendance, setRevAttendance] = useState('毎回確認');
  const [revExamFormat, setRevExamFormat] = useState('筆記 · 持込可');
  const [revComment, setRevComment] = useState('');
  const [crawling, setCrawling] = useState(false);
  const [crawlNotice, setCrawlNotice] = useState<string | null>(null);
  const [crawlError, setCrawlError] = useState<{ code?: string; message: string } | null>(null);
  const [localTipsMap, setLocalTipsMap] = useState<
    Record<string, { tips: string[]; notice: string; qualityTier?: QualityTier; modelName?: string }>
  >({});
  const [inlineReviewSummary, setInlineReviewSummary] = useState<InlineReviewAiSummary | null>(null);
  const [collectiveSignal, setCollectiveSignal] = useState<CourseExamSignalAggregate | null>(null);
  const [byokToolRunning, setByokToolRunning] = useState<ByokExclusiveToolId | null>(null);
  const [byokToolOutput, setByokToolOutput] = useState<{ title: string; text: string; model?: string } | null>(null);
  const autoRequestedIdsRef = useRef<Set<string>>(new Set());
  const university = getSupportedUniversity(uni);
  const uniId = university?.id;
  const v10Courses = v10Result?.universityId === uniId ? v10Result?.courses : undefined;
  const [manualOpen, setManualOpen] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualDay, setManualDay] = useState<number>(0);
  const [manualPeriod, setManualPeriod] = useState<number>(1);
  const [manualSpanPeriods, setManualSpanPeriods] = useState<number>(1);
  const [manualProf, setManualProf] = useState('');
  const [manualRoom, setManualRoom] = useState('');
  const [manualCredits, setManualCredits] = useState<number>(2);
  const [detailSpanPeriods, setDetailSpanPeriods] = useState<number>(1);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    setSelectedCode(initialCourseCode);
    setExamTipsShowAll(false);
  }, [initialCourseCode]);

  useEffect(() => {
    setProfProfileName(initialProfessorName);
  }, [initialProfessorName]);

  useEffect(() => {
    setExamTipsShowAll(false);
    setDetailSpanPeriods(1);
  }, [selectedCode]);

  const activeSheetCloseRef = useRef(onClose);
  activeSheetCloseRef.current = onClose;
  useOverlayLock(true, () => activeSheetCloseRef.current());
  useOverlayLock(Boolean(selectedCode), () => {
    setSelectedCode(null);
    setCrawlNotice(null);
  });
  useOverlayLock(Boolean(byokToolOutput), () => setByokToolOutput(null));

  // Reset rendered slice limit whenever search/filter/sort changes
  useEffect(() => {
    setVisibleLimit(24);
  }, [deferredQuery, tagFilter, v10Filter, sortBy, uni]);

  // v10 RPC fast search integration (`searchCoursesV10`) — skip on empty initial open so first paint is instant
  useEffect(() => {
    if (!uniId || !isSupabaseConfigured || !supabase || (!deferredQuery.trim() && v10Filter === 'none')) {
      setV10Result(null);
      setV10Loading(false);
      return;
    }
    const client = supabase;
    let cancelled = false;
    const t = setTimeout(async () => {
      setV10Loading(true);
      try {
        const res = await searchCoursesV10(client, {
          universityId: uniId,
          keyword: deferredQuery.trim() || undefined,
          noFinalExam: v10Filter === 'no_exam',
          onlineOnly: v10Filter === 'online',
          minRakutan: v10Filter === 'rakutan' ? 75 : 0,
          sortBy: v10Filter === 'rakutan' ? 'rakutan' : 'rating',
          limit: 40,
        });
        if (!cancelled) setV10Result({ universityId: uniId, courses: res });
      } catch {
        if (!cancelled) setV10Result(null);
      } finally {
        if (!cancelled) setV10Loading(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [deferredQuery, uniId, v10Filter]);

  const mergedCatalog = React.useMemo<CourseCatalogItem[]>(() => {
    if (!university) return [];
    const normalizeFaculty = (item: CourseCatalogItem): CourseCatalogItem => {
      const resolved = resolveCourseFacultyName(item);
      if (!resolved || resolved === item.facultyName) return item;
      return { ...item, facultyName: resolved };
    };
    const ownLocal = catalog
      .filter((c) => c.universityName === university.name)
      .map(normalizeFaculty);
    if (!v10Courses || v10Courses.length === 0) return ownLocal;
    const byCode = new Map<string, CourseCatalogItem>();
    for (const c of ownLocal) byCode.set(c.courseCode, c);
    for (const v of v10Courses) {
      if (byCode.has(v.course_code)) continue;
      const autoTags: string[] = [];
      if (v.rakutan_score >= 75) autoTags.push('#楽単傾向');
      if (v.structured_tags?.has_final_exam === false) autoTags.push('#テストなし');
      if (v.structured_tags?.delivery_mode === 'オンライン') autoTags.push('#オンライン');
      if (v.structured_tags?.open_book_exam) autoTags.push('#持込可');
      const v10Category = (v.category as CourseCatalogItem['category']) || '専門選択';
      const v10SummaryJp = `${v.title}（${v.professor_name ?? '担当教員'}）の公開シラバスデータです。`;
      byCode.set(v.course_code, {
        id: v.id,
        universityId: university.id,
        universityName: university.name,
        facultyName: resolveCourseFacultyName({
          facultyName: v.faculty_name,
          courseCode: v.course_code,
          title: v.title,
          professor: v.professor_name,
          category: v10Category,
          tags: autoTags,
          summary: { jp: v10SummaryJp },
        }),
        campusName: v.campus_name ?? 'メイン',
        courseCode: v.course_code,
        day: v.day ?? 0,
        period: v.period ?? 1,
        campus: ((v.campus_name || 'メイン') as CourseCatalogItem['campus']),
        title: v.title,
        room: cleanRoomLabel(v.room) || '未定',
        professor: v.professor_name ?? '担当教員',
        credits: Number(v.credits) || 2,
        category: v10Category,
        evalBreakdown: coerceCourseTextField(v.eval_breakdown, '公開シラバス基準'),
        examInfo: v.structured_tags?.has_final_exam === false ? 'テストなし・レポート' : '期末試験・レポート',
        tags: autoTags.length > 0 ? autoTags : ['#標準構成'],
        summary: {
          jp: v10SummaryJp,
          en: `Course overview for ${v.title}.`,
        },
        sampleReview: '',
        overallRating: v.rakutan_score ? Number((v.rakutan_score / 20).toFixed(1)) : 0,
        easinessRating: v.rakutan_score ? Number((v.rakutan_score / 20).toFixed(1)) : 0,
        fulfillmentRating: 0,
        workloadRating: 0,
        attendancePolicy: v.structured_tags?.attendance_required === false ? '出席確認なし' : 'シラバス準拠',
        aiStudyTips: [],
        lastAiSyncedAt: v.has_ai_tips ? 'AI対策準備済' : '2026年度基準',
        copyrightSafeNotice: '公開シラバス構成サマリー',
        userReviews: [],
      });
    }
    return Array.from(byCode.values());
  }, [catalog, university, v10Courses]);

  const ownUniCatalog = mergedCatalog;
  const usingCatalogFallback = university?.showCatalogFallback && r2CatalogUnavailable;
  const catalogByCode = React.useMemo(() => {
    const map = new Map<string, CourseCatalogItem>();
    for (const item of ownUniCatalog) map.set(item.courseCode, item);
    return map;
  }, [ownUniCatalog]);

  const effectiveFacultyFilter =
    facultyScope === 'my_faculty' && studentFaculty ? studentFaculty : undefined;

  const facultyEligibleCatalog = React.useMemo(() => {
    if (!effectiveFacultyFilter) return ownUniCatalog;
    const eligible = ownUniCatalog.filter((c) =>
      matchesStudentFaculty(c.facultyName, c.category, effectiveFacultyFilter)
    );
    // Safety fallback: if a catalog has faculty labels none of which match the user's string at all, keep searchable
    return eligible.length > 0 ? eligible : ownUniCatalog;
  }, [ownUniCatalog, effectiveFacultyFilter]);

  const activeFacultyFilterForSearch =
    effectiveFacultyFilter && facultyEligibleCatalog.length < ownUniCatalog.length
      ? effectiveFacultyFilter
      : undefined;

  const searchableRecords = React.useMemo<SearchableCourseRecord[]>(
    () =>
      ownUniCatalog.map((c) => ({
        courseCode: c.courseCode,
        title: c.title,
        professor: c.professor,
        room: c.room,
        campus: c.campusName ?? c.campus ?? '',
        faculty: c.facultyName ?? '',
        day: c.day,
        period: c.period,
        credits: c.credits,
        category: c.category,
        evalBreakdown: c.evalBreakdown,
        examInfo: c.examInfo,
        tags: c.tags,
        overallRating: c.overallRating,
        easinessRating: c.easinessRating,
        fulfillmentRating: c.fulfillmentRating,
        reviewCount: c.userReviews.length,
      })),
    [ownUniCatalog]
  );

  const workerVersionKey = React.useMemo(
    () =>
      `${uniId}:${ownUniCatalog.length}:${ownUniCatalog[0]?.courseCode ?? ''}:${ownUniCatalog[0]?.facultyName ?? ''}:${ownUniCatalog[ownUniCatalog.length - 1]?.courseCode ?? ''}:${ownUniCatalog[ownUniCatalog.length - 1]?.facultyName ?? ''}`,
    [uniId, ownUniCatalog]
  );

  const [workerMatchedCodes, setWorkerMatchedCodes] = useState<string[] | null>(null);
  const [workerSearchMeta, setWorkerSearchMeta] = useState<{ tookMs: number; engine: 'worker' | 'main-thread' } | null>(null);

  // Pre-warm Web Worker inverted index off the main thread AFTER first paint (skip delay when query/filter is active)
  useEffect(() => {
    if (!uniId || searchableRecords.length === 0) return;
    if (deferredQuery.trim() || tagFilter !== 'すべて' || v10Filter !== 'none' || sortBy !== 'overall' || activeFacultyFilterForSearch) {
      void syncCourseSearchWorkerIndex(uniId, searchableRecords, workerVersionKey);
      return;
    }
    const id = window.setTimeout(() => {
      void syncCourseSearchWorkerIndex(uniId, searchableRecords, workerVersionKey);
    }, 80);
    return () => window.clearTimeout(id);
  }, [uniId, searchableRecords, workerVersionKey, deferredQuery, tagFilter, v10Filter, sortBy, activeFacultyFilterForSearch]);

  // Execute 0ms Web Worker search when user types or changes filters/sort
  useEffect(() => {
    if (!uniId || (!deferredQuery.trim() && tagFilter === 'すべて' && v10Filter === 'none' && sortBy === 'overall' && !activeFacultyFilterForSearch)) {
      setWorkerMatchedCodes(null);
      return;
    }
    let cancelled = false;
    setWorkerMatchedCodes(null);
    void queryCourseSearchWorker(uniId, searchableRecords, workerVersionKey, {
      query: deferredQuery,
      tagFilter,
      v10Filter,
      facultyFilter: activeFacultyFilterForSearch,
      sortBy,
      limit: 240,
    }).then((res) => {
      if (cancelled) return;
      setWorkerMatchedCodes(res.hits.map((h) => h.courseCode));
      setWorkerSearchMeta({ tookMs: res.tookMs, engine: res.engine });
    });
    return () => {
      cancelled = true;
    };
  }, [uniId, searchableRecords, workerVersionKey, deferredQuery, tagFilter, v10Filter, sortBy, activeFacultyFilterForSearch]);

  const qNorm = normalizeCourseSearchText(deferredQuery);
  const filtered = React.useMemo(() => {
    if (workerMatchedCodes) {
      const resolved: CourseCatalogItem[] = [];
      for (const code of workerMatchedCodes) {
        const hit = catalogByCode.get(code);
        if (hit && (!activeFacultyFilterForSearch || matchesStudentFaculty(hit.facultyName, hit.category, activeFacultyFilterForSearch))) {
          resolved.push(hit);
        }
      }
      return resolved;
    }
    // Instant zero-scan fast path on initial open
    if (!deferredQuery.trim() && tagFilter === 'すべて' && v10Filter === 'none' && sortBy === 'overall') {
      return facultyEligibleCatalog;
    }
    return facultyEligibleCatalog
      .filter((c) => {
        const matchQ = courseMatchesSearchQuery(
          [c.title, c.professor, c.courseCode, c.room, c.campusName ?? c.campus ?? '', c.facultyName ?? '', ...c.tags],
          deferredQuery
        );
        const cleanTagFilter = tagFilter.replace(/^#/, '');
        const matchTag =
          tagFilter === 'すべて' ||
          c.tags.includes(tagFilter) ||
          c.tags.some((t) => t.replace(/^#/, '') === cleanTagFilter) ||
          (tagFilter === '#持込可' &&
            (c.tags.some((t) => t.includes('持込可') || t.includes('持ち込み可')) ||
              c.examInfo.includes('持込可') ||
              c.examInfo.includes('持ち込み可'))) ||
          (tagFilter === '#出席重視' &&
            (c.tags.some((t) => t.includes('出席重視')) ||
              c.evalBreakdown.includes('平常点') ||
              c.evalBreakdown.includes('出席') ||
              c.attendancePolicy.includes('毎回'))) ||
          (tagFilter === '英語開講' && isCourseEnglish(c));
        const matchV10 =
          v10Filter === 'none' ||
          (v10Filter === 'no_exam' && isCourseNoExam(c)) ||
          (v10Filter === 'online' && isCourseOnline(c)) ||
          (v10Filter === 'rakutan' && isCourseRakutan(c));
        return matchQ && matchTag && matchV10;
      })
      .sort((a, b) => {
        const effectiveSort = v10Filter === 'rakutan' ? 'rakutan' : sortBy;
        if (effectiveSort === 'rakutan') {
          const scoreA = a.easinessRating > 0 ? a.easinessRating : (a.tags.some((t) => t.includes('楽単')) ? 4.0 : 0);
          const scoreB = b.easinessRating > 0 ? b.easinessRating : (b.tags.some((t) => t.includes('楽単')) ? 4.0 : 0);
          return scoreB - scoreA;
        }
        if (effectiveSort === 'fulfillment') return b.fulfillmentRating - a.fulfillmentRating;
        if (effectiveSort === 'reviews') return b.userReviews.length - a.userReviews.length;
        return b.overallRating - a.overallRating;
      });
  }, [workerMatchedCodes, catalogByCode, facultyEligibleCatalog, activeFacultyFilterForSearch, deferredQuery, tagFilter, v10Filter, sortBy]);

  const availableV10Chips = React.useMemo(() => {
    const chips = [
      { id: 'none' as const, label: 'すべて', icon: null, matches: null },
      { id: 'rakutan' as const, label: '楽単順', icon: 'sparkles' as const, matches: isCourseRakutan },
      { id: 'no_exam' as const, label: '試験なし', icon: 'note' as const, matches: isCourseNoExam },
      { id: 'online' as const, label: 'オンライン', icon: 'laptop' as const, matches: isCourseOnline },
    ];
    return chips.filter(
      (chip) =>
        chip.matches === null ||
        v10Filter === chip.id ||
        facultyEligibleCatalog.length === 0 ||
        facultyEligibleCatalog.some(chip.matches)
    );
  }, [facultyEligibleCatalog, v10Filter]);

  const availableExtraTagChips = React.useMemo(() => {
    const candidates: Array<{ tag: string; label: string; matches: (c: CourseCatalogItem) => boolean }> = [
      {
        tag: '#持込可',
        label: '#持込可',
        matches: (c) =>
          c.tags.some((t) => t.includes('持込可') || t.includes('持ち込み可')) ||
          c.examInfo.includes('持込可') ||
          c.examInfo.includes('持ち込み可'),
      },
      {
        tag: '#出席重視',
        label: '#出席重視',
        matches: (c) =>
          c.tags.some((t) => t.includes('出席重視')) ||
          c.evalBreakdown.includes('平常点') ||
          c.evalBreakdown.includes('出席') ||
          c.attendancePolicy.includes('毎回'),
      },
      {
        tag: 'ハイブリッド',
        label: 'ハイブリッド',
        matches: (c) => c.tags.some((t) => t.replace(/^#/, '') === 'ハイブリッド'),
      },
      {
        tag: '対面',
        label: '対面',
        matches: (c) => c.tags.some((t) => t.replace(/^#/, '') === '対面'),
      },
      {
        tag: '英語開講',
        label: '英語開講',
        matches: isCourseEnglish,
      },
    ];
    return candidates.filter(
      (cand) => tagFilter === cand.tag || facultyEligibleCatalog.some((c) => cand.matches(c))
    );
  }, [facultyEligibleCatalog, tagFilter]);
  const matchingProfessors = qNorm
    ? buildProfessorAggregates(facultyEligibleCatalog, uni).filter((p) =>
        normalizeCourseSearchText(p.professorName).includes(qNorm)
      )
    : [];

  const activeCourse = selectedCode
    ? ownUniCatalog.find((c) => c.courseCode === selectedCode || c.title === selectedCode) ?? null
    : null;
  const officialSyllabusUrl = activeCourse?.syllabusUrl && /^https?:\/\//i.test(activeCourse.syllabusUrl)
    ? activeCourse.syllabusUrl
    : university?.syllabusUrl;
  const hasTimetableSlot = activeCourse && activeCourse.day >= 0 && activeCourse.day <= 5
    && activeCourse.period >= 1 && activeCourse.period <= 14;

  const activeCourseCacheKey = activeCourse
    ? buildCourseAiCacheKey(activeCourse.universityName || uni, activeCourse.courseCode)
    : '';

  const resolvedActiveTips: string[] = React.useMemo(() => {
    if (!activeCourse) return [];
    const localHit = localTipsMap[activeCourseCacheKey];
    if (localHit && localHit.tips.length >= 8) return localHit.tips;
    if (activeCourse.aiStudyTips.length >= 8) return activeCourse.aiStudyTips;
    const saved = loadSavedCourseAiTipsCache()[activeCourseCacheKey];
    if (saved && Array.isArray(saved.aiStudyTips) && saved.aiStudyTips.length >= 8) {
      return saved.aiStudyTips;
    }
    return activeCourse.aiStudyTips;
  }, [activeCourse, activeCourseCacheKey, localTipsMap]);

  const resolvedActiveNotice =
    localTipsMap[activeCourseCacheKey]?.notice ?? activeCourse?.copyrightSafeNotice ?? '';

  const resolvedByokGeminiKey = React.useMemo(() => {
    if (isGeminiByokKeyLike(byokApiKey)) return byokApiKey.trim();
    return readLocalByokGeminiKey();
  }, [byokApiKey]);

  const hasByokGeminiKey = Boolean(resolvedByokGeminiKey);
  const isMasterUser = Boolean(isAdminUser);

  const resolvedActiveQualityTier: QualityTier = React.useMemo(() => {
    if (!activeCourse) return 'standard';
    const localHit = localTipsMap[activeCourseCacheKey];
    if (localHit?.qualityTier) return localHit.qualityTier;
    if (localHit?.modelName) return classifyQualityTier(localHit.modelName);
    if (activeCourse.aiQualityTier) return activeCourse.aiQualityTier;
    if (activeCourse.aiModelUsed) return classifyQualityTier(activeCourse.aiModelUsed);
    const saved = loadSavedCourseAiTipsCache()[activeCourseCacheKey];
    if (saved?.qualityTier) return saved.qualityTier;
    if (saved?.modelName) return classifyQualityTier(saved.modelName);
    return 'standard';
  }, [activeCourse, activeCourseCacheKey, localTipsMap]);

  useEffect(() => {
    setCrawlError(null);
  }, [selectedCode]);

  useEffect(() => {
    if (!activeCourse) {
      setInlineReviewSummary(null);
      setCollectiveSignal(null);
      return;
    }
    let cancelled = false;
    setCollectiveSignal(getAggregatedCourseExamSignals(uni, activeCourse.courseCode));
    void fetchRemoteCourseExamSignals(uni, activeCourse.courseCode).then((agg) => {
      if (!cancelled) setCollectiveSignal(agg);
    });
    if (activeCourse.userReviews.length === 0) {
      setInlineReviewSummary(null);
      return () => {
        cancelled = true;
      };
    }
    void generateInlineStudentReviewSummary({
      courseTitle: activeCourse.title,
      professor: activeCourse.professor,
      reviews: activeCourse.userReviews,
      byokProvider: byokAiProvider,
      byokApiKey,
    }).then((res) => {
      if (!cancelled) setInlineReviewSummary(res);
    });
    return () => {
      cancelled = true;
    };
  }, [activeCourse, uni, byokAiProvider, byokApiKey]);

  const handleRefreshAiSummary = useCallback(async (
    course: CourseCatalogItem,
    options: boolean | { forceRefresh?: boolean; upgrade?: boolean } = false
  ) => {
    const forceRefresh = typeof options === 'boolean' ? options : Boolean(options.forceRefresh);
    const upgrade = typeof options === 'boolean' ? false : Boolean(options.upgrade);

    setCrawling(true);
    setCrawlNotice(null);
    setCrawlError(null);

    const cacheKey = buildCourseAiCacheKey(course.universityName || uni, course.courseCode);
    const byokGeminiKey = resolvedByokGeminiKey || undefined;

    if (isSupabaseConfigured && supabase && course.id && /^[0-9a-f-]{36}$/i.test(course.id)) {
      try {
        const v10 = await getCourseAiTipsV10(supabase, course.id, {
          forceRefresh,
          upgrade,
          byokGeminiKey,
        });
        if (v10?.ok && Array.isArray(v10.aiStudyTips) && v10.aiStudyTips.length >= 8) {
          const qualityTier = v10.qualityTier ?? classifyQualityTier(v10.modelUsed);
          const notice =
            qualityTier === 'high'
              ? 'AI要約 · シラバス解析'
              : 'AI構造化要約 · シラバス解析';
          setLocalTipsMap((prev) => ({
            ...prev,
            [cacheKey]: {
              tips: v10.aiStudyTips!,
              notice,
              qualityTier,
              modelName: v10.modelUsed,
            },
          }));
          onUpdateCourseTips?.(course.courseCode, v10.aiStudyTips, notice, {
            summaryJp: v10.summaryJp,
            tags: v10.tags,
            sampleReview: v10.sampleReview,
            modelName: v10.modelUsed,
            qualityTier,
            billingSource: v10.billingSource,
          });
          if (v10.alreadyUpgraded) {
            setCrawlNotice('分析済みの内容を表示しました。');
          } else if (upgrade || forceRefresh) {
            setCrawlNotice(
              qualityTier === 'high'
                ? '設定したAPIキーで再分析しました。'
                : `${notice}：反映しました。`
            );
          }
          setCrawling(false);
          return;
        }
        if (
          v10?.errorCode === 'BYOK_INVALID_KEY' ||
          v10?.errorCode === 'BYOK_QUOTA_EXCEEDED' ||
          v10?.errorCode === 'DAILY_LIMIT_EXCEEDED' ||
          upgrade
        ) {
          const errMsg = v10?.error ?? 'AI分析できませんでした';
          setCrawlError({ code: v10?.errorCode, message: errMsg });
          onToast?.(errMsg);
          setCrawling(false);
          return;
        }
      } catch {
        if (upgrade) {
          const errMsg = 'Gemini APIキーで再分析できませんでした。設定を確認してください';
          setCrawlError({ message: errMsg });
          onToast?.(errMsg);
          setCrawling(false);
          return;
        }
      }
    }

    const result = await generateAndPublishCourseTips({
      courseId: course.id,
      universityId: course.universityId ?? getUniversityId(uni),
      courseCode: course.courseCode,
      forceRefresh,
      upgrade,
      universityName: course.universityName || uni,
      courseTitle: course.title,
      professor: course.professor,
      evalBreakdown: course.evalBreakdown,
      examInfo: course.examInfo,
      attendancePolicy: course.attendancePolicy,
      tags: course.tags,
      summaryJp: course.summary.jp,
      userProvider: byokAiProvider,
      userApiKey: byokGeminiKey ?? byokApiKey,
    });

    if (
      result.errorCode === 'BYOK_INVALID_KEY' ||
      result.errorCode === 'BYOK_QUOTA_EXCEEDED' ||
      result.errorCode === 'DAILY_LIMIT_EXCEEDED' ||
      (upgrade && result.error)
    ) {
      const errMsg = result.error ?? 'AI分析できませんでした';
      setCrawlError({ code: result.errorCode, message: errMsg });
      onToast?.(errMsg);
      setCrawling(false);
      return;
    }

    const resolvedTier = result.qualityTier ?? classifyQualityTier(result.modelName);
    setLocalTipsMap((prev) => ({
      ...prev,
      [cacheKey]: {
        tips: result.tips,
        notice: result.attribution,
        qualityTier: resolvedTier,
        modelName: result.modelName,
      },
    }));
    onUpdateCourseTips?.(course.courseCode, result.tips, result.attribution, {
      summaryJp: result.summaryJp,
      tags: result.tags,
      sampleReview: result.sampleReview,
      modelName: result.modelName,
      qualityTier: resolvedTier,
      billingSource: result.billingSource,
    });
    if (upgrade || forceRefresh) {
      setCrawlNotice(`${result.attribution}：反映しました。`);
    }
    setCrawling(false);
  }, [byokAiProvider, byokApiKey, onToast, onUpdateCourseTips, resolvedByokGeminiKey, uni]);

  useEffect(() => {
    if (!activeCourse || resolvedActiveTips.length >= 8 || crawling) return;
    const reqKey = `${activeCourse.courseCode}:${activeCourse.id ?? 'local'}`;
    if (autoRequestedIdsRef.current.has(reqKey)) return;
    autoRequestedIdsRef.current.add(reqKey);
    void handleRefreshAiSummary(activeCourse, false);
  }, [activeCourse, resolvedActiveTips.length, crawling, handleRefreshAiSummary]);

  return (
    <>
    <ModalPortal>
      <div ref={swipe.overlayRef} className={getExpandableSheetOverlayClass(swipe.isFullscreen, 'z-50')}>
        <div onClick={onClose} className="absolute inset-0 bg-[#191F28]/35 anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.bodyHandlers}
          className={`${getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'h-[90dvh]')} bg-[var(--kn-surface-elevated)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
            swipe.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
          }`}
        >
          <div
            ref={swipe.headerDragZoneRef}
            {...swipe.headerHandlers}
            className={`px-4 pt-2 ${activeCourse ? 'pb-3 border-b border-[var(--kn-border-subtle)]' : 'pb-2'} shrink-0 cursor-grab active:cursor-grabbing select-none`}
          >
            <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    if (activeCourse) {
                      setSelectedCode(null);
                      setCrawlNotice(null);
                    } else {
                      onClose();
                    }
                  }}
                  aria-label={activeCourse ? '検索結果一覧へ戻る' : '検索を閉じる'}
                  className="w-9 h-9 -ml-1.5 rounded-full text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-subtle)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                >
                  <AppIcon name="chevronLeft" className="w-4 h-4" />
                </button>
                <div className="min-w-0">
                  <h3 className="kn-title truncate">
                    {activeCourse ? activeCourse.title : '講義・先生を探す'}
                  </h3>
                {activeCourse ? (
                  <div className="text-[12px] text-[var(--kn-text-secondary)] flex items-center gap-2 flex-wrap mt-1">
                    <button
                      type="button"
                      onClick={() => setProfProfileName(activeCourse.professor)}
                      className="font-semibold text-[var(--kn-text-primary)] underline underline-offset-2 hover:opacity-75 inline-flex items-center gap-0.5 smooth-tap"
                    >
                      <span>{activeCourse.professor}</span>
                      <AppIcon name="chevronRight" className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(activeCourse.courseCode);
                        } catch {
                          onToast?.(`科目コード: ${activeCourse.courseCode}`);
                        }
                      }}
                      className="font-num px-2 py-0.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] text-[11px] font-semibold text-[var(--kn-text-primary)] inline-flex items-center gap-1 smooth-tap"
                    >
                      <span>{activeCourse.courseCode}</span>
                      <AppIcon name="copy" className="w-3 h-3 text-[var(--kn-text-secondary)]" />
                    </button>
                    {hasTimetableSlot && <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const url = buildGoogleCalendarCourseUrl(activeCourse.universityName || uni, {
                          day: activeCourse.day,
                          period: activeCourse.period,
                          name: activeCourse.title,
                          room: activeCourse.room,
                          prof: activeCourse.professor,
                          examInfo: activeCourse.examInfo,
                        });
                        window.open(url, '_blank', 'noopener,noreferrer');
                      }}
                      className="px-2 py-0.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-primary)] inline-flex items-center gap-1 transition-colors smooth-tap"
                    >
                      <AppIcon name="calendar" className="w-3 h-3" />
                      <span>カレンダー追加</span>
                    </button>}
                    {officialSyllabusUrl && (
                      <a href={officialSyllabusUrl} target="_blank" rel="noopener noreferrer" className="text-[11px] font-semibold text-[var(--kn-text-primary)] inline-flex items-center gap-0.5 hover:underline">
                        <span>公式シラバス</span>
                        <AppIcon name="externalLink" className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ) : (
                  <p className="kn-meta truncate mt-0.5">
                    講義名・先生名・コードでシラバスと評価を検索
                  </p>
                )}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!activeCourse && (
                  <button
                    type="button"
                    onClick={() => setManualOpen((v) => !v)}
                    className={`px-3 py-1.5 kn-control text-[12px] font-bold inline-flex items-center gap-1 transition-colors smooth-tap ${
                      manualOpen
                        ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                        : 'bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)]'
                    }`}
                  >
                    <AppIcon name="edit" className="w-3 h-3" />
                    <span>{manualOpen ? '手入力を閉じる' : '+ 手入力'}</span>
                  </button>
                )}
                {activeCourse && (
                  <button
                    onClick={() => {
                      setSelectedCode(null);
                      setCrawlNotice(null);
                    }}
                    className="px-3 py-1.5 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-primary)] inline-flex items-center gap-0.5 transition-colors smooth-tap"
                  >
                    <AppIcon name="chevronLeft" className="w-3.5 h-3.5" />
                    <span>一覧</span>
                  </button>
                )}
                <button
                  onClick={onClose}
                  aria-label="閉じる"
                  className="w-8 h-8 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {!activeCourse && (
            <div className="px-4 pt-1 pb-3 border-b border-[var(--kn-border-subtle)] shrink-0 space-y-2">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="講義名・教授名・コード"
                className="kn-input w-full h-10 px-3.5 text-[13px]"
              />
              <div {...chipDrag.handlers} className="-mx-4 px-4 flex items-center gap-1.5 overflow-x-auto no-scrollbar cursor-grab active:cursor-grabbing select-none">
                {studentFaculty ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setFacultyScope('my_faculty')}
                      className={`px-3 py-1 kn-control text-[11px] font-bold shrink-0 transition-colors smooth-tap ${
                        facultyScope === 'my_faculty'
                          ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                      }`}
                    >
                      {studentFaculty}・共通
                    </button>
                    <button
                      type="button"
                      onClick={() => setFacultyScope('all')}
                      className={`px-3 py-1 kn-control text-[11px] font-semibold shrink-0 transition-colors smooth-tap ${
                        facultyScope === 'all'
                          ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                      }`}
                    >
                      全学部
                    </button>
                    <span aria-hidden="true" className="w-[1px] h-4 bg-[var(--kn-border-subtle)] shrink-0 mx-0.5" />
                  </>
                ) : (
                  <>
                    <span className="px-3 py-1 kn-control text-[11px] font-bold shrink-0 bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]">
                      全学部
                    </span>
                    <span aria-hidden="true" className="w-[1px] h-4 bg-[var(--kn-border-subtle)] shrink-0 mx-0.5" />
                  </>
                )}
                {availableV10Chips.map((vf) => (
                  <button
                    key={vf.id}
                    type="button"
                    onClick={() => setV10Filter(vf.id)}
                    className={`px-3 py-1 kn-control text-[11px] font-semibold shrink-0 transition-colors inline-flex items-center gap-1 smooth-tap ${
                      v10Filter === vf.id
                        ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                        : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)]'
                    }`}
                  >
                    {vf.icon && <AppIcon name={vf.icon} className="w-3 h-3" />}
                    <span>{vf.label}</span>
                  </button>
                ))}
                {availableExtraTagChips.map((chip) => (
                  <button
                    key={chip.tag}
                    type="button"
                    onClick={() => setTagFilter((prev) => (prev === chip.tag ? 'すべて' : chip.tag))}
                    className={`px-3 py-1 kn-control text-[11px] font-semibold shrink-0 transition-colors smooth-tap ${
                      tagFilter === chip.tag
                        ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                        : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
                {v10Loading && <span className="text-[11px] text-[var(--kn-text-muted)] shrink-0">検索中...</span>}
              </div>
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <div className="flex items-center gap-1.5 shrink-0 min-w-0">
                  <span className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">並び替え</span>
                  <span className="font-num text-[11px] text-[var(--kn-text-muted)]">
                    該当 {filtered.length.toLocaleString()}件
                  </span>
                </div>
                <div {...chipDrag.handlers} className="flex items-center gap-1 overflow-x-auto no-scrollbar cursor-grab active:cursor-grabbing select-none">
                  {[
                    { id: 'overall' as const, label: '総合★' },
                    { id: 'rakutan' as const, label: '楽単★' },
                    { id: 'fulfillment' as const, label: '充実★' },
                    { id: 'reviews' as const, label: 'レビュー数' },
                  ].map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSortBy(s.id)}
                      className={`px-2.5 py-1 rounded-[var(--kn-radius-xs)] text-[11px] font-bold shrink-0 transition-colors smooth-tap ${
                        sortBy === s.id
                          ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div ref={swipe.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-3.5 pt-3 safe-sheet-pb space-y-3 bg-[var(--kn-bg)]">
            {!activeCourse && (ownUniCatalog.length === 0 || usingCatalogFallback || manualOpen) && (
              <div className="kn-section-card p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)] flex items-center gap-1.5">
                      <AppIcon name="camera" className="w-4 h-4" />
                      <span>時間割OCR / 授業手動登録</span>
                    </div>
                    <p className="text-[11px] text-[var(--kn-text-secondary)] leading-relaxed mt-1">
                      {ownUniCatalog.length === 0
                        ? '講義データがありません。読取や手動登録を使えます'
                        : usingCatalogFallback
                          ? 'オフライン講義データがありません。手動登録できます'
                          : '曜日・時限を指定して授業を登録できます'}
                    </p>
                    {officialSyllabusUrl && (
                      <a href={officialSyllabusUrl} target="_blank" rel="noopener noreferrer" className="text-[11px] font-semibold text-[var(--kn-text-primary)] underline mt-1 inline-block">
                        公式シラバス ↗
                      </a>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {onOpenTimetableImport && (
                    <button
                      type="button"
                      onClick={onOpenTimetableImport}
                      className="px-3.5 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[12px] font-bold inline-flex items-center gap-1.5 smooth-tap"
                    >
                      <AppIcon name="camera" className="w-3.5 h-3.5" />
                      <span>スクショ自動登録(OCR)</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setManualOpen((v) => !v)}
                    className="px-3.5 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[var(--kn-text-primary)] text-[12px] font-bold transition-colors inline-flex items-center gap-1.5 smooth-tap"
                  >
                    <AppIcon name="edit" className="w-3.5 h-3.5" />
                    <span>{manualOpen ? '手動登録を閉じる' : '授業手動登録'}</span>
                  </button>
                </div>
                {manualOpen && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const title = manualTitle.trim();
                      if (!title) return;
                      onAddToTimetable({
                        day: manualDay,
                        period: manualPeriod,
                        ...(manualSpanPeriods > 1 ? { spanPeriods: manualSpanPeriods } : {}),
                        name: title,
                        room: manualRoom.trim() || '未定',
                        prof: manualProf.trim() || '担当教員未設定',
                        credits: manualCredits || 2,
                        colorIdx: pickDistinctDayColor([], manualDay, [], {
                          period: manualPeriod,
                          spanPeriods: manualSpanPeriods,
                          seedKey: title,
                        }),
                        grade: 'A',
                        category: '専門選択',
                        courseCode: `MAN-${Date.now().toString(36).toUpperCase()}`,
                        absences: 0,
                        examInfo: '手動登録',
                        reviews: [],
                      });
                      setManualTitle('');
                      setManualProf('');
                      setManualRoom('');
                      setManualSpanPeriods(1);
                      setManualOpen(false);
                      onClose();
                    }}
                    className="pt-2.5 border-t border-[var(--kn-border-subtle)] space-y-2"
                  >
                    <input
                      type="text"
                      value={manualTitle}
                      onChange={(e) => setManualTitle(e.target.value)}
                      placeholder="授業名"
                      className="w-full bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-3 py-2 text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--kn-border-focus)]"
                    />
                    <div className="grid grid-cols-3 gap-1.5">
                      <select
                        value={manualDay}
                        onChange={(e) => setManualDay(Number(e.target.value))}
                        className="bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-2.5 py-2 text-[12px] text-[var(--kn-text-primary)] focus:outline-none"
                      >
                        {DAYS.slice(0, 6).map((d, idx) => (
                          <option key={d} value={idx}>
                            {d}曜
                          </option>
                        ))}
                      </select>
                      <select
                        value={manualPeriod}
                        onChange={(e) => setManualPeriod(Number(e.target.value))}
                        className="bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-2.5 py-2 text-[12px] text-[var(--kn-text-primary)] focus:outline-none"
                      >
                        {[1, 2, 3, 4, 5, 6, 7].map((p) => (
                          <option key={p} value={p}>
                            {p}限
                          </option>
                        ))}
                      </select>
                      <select
                        value={manualSpanPeriods}
                        onChange={(e) => setManualSpanPeriods(Number(e.target.value))}
                        aria-label="連続コマ数"
                        className="bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-2.5 py-2 text-[12px] font-num text-[var(--kn-text-primary)] focus:outline-none"
                      >
                        <option value={1}>1コマ</option>
                        <option value={2}>2コマ連続</option>
                        <option value={3}>3コマ連続</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <input
                        type="text"
                        value={manualProf}
                        onChange={(e) => setManualProf(e.target.value)}
                        placeholder="担当教員"
                        className="bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-2.5 py-2 text-[12px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={manualRoom}
                        onChange={(e) => setManualRoom(e.target.value)}
                        placeholder="教室"
                        className="bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-2.5 py-2 text-[12px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none"
                      />
                      <input
                        type="number"
                        min={0.5}
                        max={8}
                        step={0.5}
                        value={manualCredits}
                        onChange={(e) => setManualCredits(Number(e.target.value) || 2)}
                        className="bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-2.5 py-2 text-[12px] font-num text-[var(--kn-text-primary)] focus:outline-none"
                        placeholder="単位"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={!manualTitle.trim()}
                      className="w-full h-10 rounded-[var(--kn-radius-sm)] bg-[var(--kn-brand)] disabled:opacity-45 text-[var(--kn-brand-ink)] text-[13px] font-bold smooth-tap"
                    >
                      + Plan {activePlan} に手動追加
                    </button>
                  </form>
                )}
              </div>
            )}
            {!activeCourse ? (
              v10Loading && filtered.length === 0 ? (
                <SkeletonLoader variant="search" />
              ) : filtered.length === 0 && matchingProfessors.length === 0 ? (
                <EmptyStateCard
                  borderless
                  emoji="🔍"
                  title="一致する講義・教授がありません"
                  action={
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {facultyScope === 'my_faculty' && studentFaculty && (
                        <button
                          type="button"
                          onClick={() => setFacultyScope('all')}
                          className="kn-btn-primary px-4 py-2 text-[12px] smooth-tap"
                        >
                          全学部の講義から探す ›
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (query.trim()) setManualTitle(query.trim());
                          setManualOpen(true);
                        }}
                        className={`${facultyScope === 'my_faculty' && studentFaculty ? 'px-4 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[12px] font-bold' : 'kn-btn-primary px-4 py-2 text-[12px]'} smooth-tap`}
                      >
                        {query.trim() ? `「${query.trim()}」を手入力で登録 ›` : '手入力で1秒登録 ›'}
                      </button>
                      {(query.trim() || tagFilter !== 'すべて' || v10Filter !== 'none') && (
                        <button
                          type="button"
                          onClick={() => {
                            setQuery('');
                            setTagFilter('すべて');
                            setV10Filter('none');
                          }}
                          className="px-4 py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[12px] font-bold smooth-tap"
                        >
                          検索をリセット
                        </button>
                      )}
                    </div>
                  }
                />
              ) : (
                <>
                  {matchingProfessors.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[11px] font-bold text-[var(--kn-text-secondary)] px-1">
                        一致した教授プロフィール ({matchingProfessors.length}名)
                      </div>
                      {matchingProfessors.slice(0, 4).map((prof) => (
                        <button
                          key={prof.professorName}
                          type="button"
                          onClick={() => setProfProfileName(prof.professorName)}
                          className="kn-section-card w-full text-left p-3.5 hover:bg-[#F9FAFB] transition-colors flex items-center justify-between gap-2 smooth-tap"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="crayon-purple-badge px-2 py-0.5 kn-tag">
                                教授
                              </span>
                              <span className="text-[14px] font-bold text-[var(--kn-text-primary)] truncate">
                                {prof.professorName}
                              </span>
                            </div>
                            <div className="text-[12px] text-[var(--kn-text-secondary)] mt-0.5 truncate">
                              担当{prof.courses.length}科目 · レビュー{prof.totalReviews}件 · {prof.defaultStyleTags.slice(0, 2).join(' · ') || '全科目集計済'}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-num text-[13px] font-bold text-[var(--kn-text-primary)]">
                              {prof.avgOverall > 0 ? `★ ${prof.avgOverall.toFixed(1)}` : '未評価'}
                            </div>
                            <div className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">授業一覧 ›</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {filtered.slice(0, visibleLimit).map((item, idx) => {
                    const facultyBadge = formatFacultyBadgeLabel(item.facultyName, studentFaculty);
                    return (
                    <div
                      key={item.courseCode}
                      data-tutorial-target={idx === 0 ? 'tutorial-course-card' : undefined}
                      onClick={() => setSelectedCode(item.courseCode)}
                      className="kn-section-card p-4 cursor-pointer hover:bg-[#F9FAFB] transition-colors smooth-tap space-y-2 komanavi-list-item"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="crayon-blue-badge font-num px-2 py-0.5 kn-tag">
                              {[
                                facultyBadge,
                                (item.campusName || item.campus)
                                  ? (item.campusName || item.campus || '').replace(/キャンパス$/, '')
                                  : '',
                                DAYS[item.day] && item.period > 0 ? `${DAYS[item.day]}${item.period}` : '時限未定',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                            <span className="font-num text-[11px] text-[var(--kn-text-muted)]">{item.courseCode}</span>
                          </div>
                          <div className="kn-title mt-1.5">{item.title}</div>
                          <div className="text-[12px] text-[var(--kn-text-secondary)] mt-0.5">
                            担当:{' '}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setProfProfileName(item.professor);
                              }}
                              className="font-semibold text-[var(--kn-text-primary)] underline underline-offset-2 hover:opacity-75"
                            >
                              {item.professor}
                            </button>{' '}
                            {cleanRoomLabel(item.room) ? `· ${cleanRoomLabel(item.room)} ` : ''}· {item.credits}単位
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-num text-[13px] font-bold text-[var(--kn-text-primary)]">
                            {item.overallRating > 0 ? `★ ${item.overallRating.toFixed(1)}` : '未評価'}
                          </div>
                          <div className="font-num text-[11px] text-[var(--kn-text-secondary)]">
                            {item.easinessRating > 0 ? `楽単 ${item.easinessRating.toFixed(1)}` : `レビュー ${item.userReviews.length}件`}
                          </div>
                        </div>
                      </div>
                      {(() => {
                        const summaryText = stripLeadingUniversityName(item.summary.jp, item.universityName || uni)
                          || item.evalBreakdown?.trim()
                          || '';
                        if (!summaryText) return null;
                        return (
                          <p className="text-[12px] text-[var(--kn-text-secondary)] line-clamp-2 leading-[1.55]">
                            {summaryText}
                          </p>
                        );
                      })()}
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex flex-wrap gap-1.5">
                          {Array.from(
                            new Set(
                              item.tags
                                .map((raw) => formatCourseCardDisplayTag(raw))
                                .filter((t): t is string => Boolean(t))
                            )
                          )
                            .slice(0, 3)
                            .map((t) => (
                              t.startsWith('#') ? (
                                <span key={t} className="text-[11px] font-semibold text-brand">
                                  {t}
                                </span>
                              ) : (
                                <span key={t} className="crayon-neutral-badge px-2 py-0.5 kn-tag">
                                  {t}
                                </span>
                              )
                            ))}
                        </div>
                        <span className="text-[11px] font-bold text-[var(--kn-text-primary)] shrink-0">講義評価・対策 ›</span>
                      </div>
                    </div>
                    );
                  })}
                  {filtered.length > visibleLimit && (
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((n) => n + 30)}
                      className="kn-btn-secondary w-full py-2.5 text-[12px] smooth-tap"
                    >
                      さらに表示（残り {filtered.length - visibleLimit}件）
                    </button>
                  )}
                </>
              )
            ) : (
              <div className="space-y-3.5">
                {/* Multi-Criteria Course Star Ratings + Clickable Professor Profile */}
                <div className="kn-section-card p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">講義 多面評価</span>
                    <button
                      type="button"
                      onClick={() => setProfProfileName(activeCourse.professor)}
                      className="px-2.5 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-bold text-[var(--kn-text-primary)] transition-colors smooth-tap"
                    >
                      教授プロフィール: {activeCourse.professor} ›
                    </button>
                  </div>
                  <div className="font-num text-[11px] text-[var(--kn-text-secondary)]">
                    {activeCourse.academicYear ?? '2026年度'}基準 · レビュー{activeCourse.userReviews.length}件 + AI要約 · {activeCourse.lastAiSyncedAt}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { label: '総合おすすめ', val: activeCourse.overallRating },
                      { label: '楽単度', val: activeCourse.easinessRating },
                      { label: '講義の充実度', val: activeCourse.fulfillmentRating },
                      { label: '課題の負担軽さ', val: activeCourse.workloadRating },
                    ].map((metric) => (
                      <div key={metric.label} className="p-2.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)]">
                        <div className="text-[11px] text-[var(--kn-text-secondary)]">{metric.label}</div>
                        <div className="flex items-center justify-between mt-0.5">
                          <StarRow score={metric.val} />
                          <span className="font-num text-[13px] font-bold text-[var(--kn-text-primary)]">
                            {metric.val > 0 ? metric.val.toFixed(1) : '—'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="text-[12px] text-[var(--kn-text-secondary)] pt-1">
                    出席ポリシー: <span className="font-semibold text-[var(--kn-text-primary)]">{activeCourse.attendancePolicy}</span>
                  </div>
                </div>

                {/* Bilingual AI Summary (Japanese / English Only) */}
                <div className="kn-section-card p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">シラバス AI 要約</span>
                    <div className="flex items-center gap-0.5 bg-[var(--kn-surface-subtle)] p-0.5 rounded-[var(--kn-radius-sm)]">
                      {(['jp', 'en'] as const).map((l) => (
                        <button
                          key={l}
                          onClick={() => setLang(l)}
                          className={`px-2.5 py-0.5 rounded-[var(--kn-radius-xs)] font-num text-[11px] font-bold uppercase transition-colors ${
                            lang === l
                              ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                              : 'text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                          }`}
                        >
                          {l}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="text-[13px] text-[var(--kn-text-primary)] leading-[1.68]">
                    {stripLeadingUniversityName(activeCourse.summary[lang], activeCourse.universityName || uni)}
                  </p>
                  <div className="text-[11px] text-[var(--kn-text-secondary)] pt-2 border-t border-[var(--kn-border-subtle)]">
                    評価基準: {activeCourse.evalBreakdown} · 試験: {activeCourse.examInfo}
                  </div>
                </div>

                {/* App-API 8-Item Course Evaluation & Past-Exam Prep (Always shows 1-4; Expandable 5-8 via もっと見る) */}
                <div className="kn-section-card overflow-hidden">
                  <div className="px-4 py-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0 text-left flex-wrap">
                      <span className="text-[13px] font-bold text-[var(--kn-text-primary)] whitespace-nowrap">過去問傾向・AI試験対策</span>
                      <span className="crayon-neutral-badge font-num px-2 py-0.5 kn-tag whitespace-nowrap shrink-0">
                        {resolvedActiveTips.length || 8}項目
                      </span>
                      {resolvedActiveQualityTier === 'high' && (
                        <span className="crayon-purple-badge px-2 py-0.5 kn-tag whitespace-nowrap shrink-0">
                          分析済み
                        </span>
                      )}
                    </div>
                    {resolvedActiveQualityTier !== 'high' && resolvedActiveTips.length < 8 && (
                      <button
                        type="button"
                        onClick={() => void handleRefreshAiSummary(activeCourse, true)}
                        disabled={crawling}
                        className="px-3 py-1 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[11px] font-semibold text-[var(--kn-text-primary)] disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors smooth-tap"
                      >
                        {crawling ? '分析中...' : '↻ 再分析'}
                      </button>
                    )}
                  </div>
                  <div className="px-4 pb-4 pt-2.5 border-t border-[var(--kn-border-subtle)] space-y-2">
                    {crawlError && (
                      <div className="p-3 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] space-y-1.5">
                        <p className="text-[12px] font-semibold text-[var(--kn-text-primary)] leading-relaxed">
                          {crawlError.message}
                        </p>
                        {(crawlError.code === 'DAILY_LIMIT_EXCEEDED' ||
                          crawlError.code === 'BYOK_INVALID_KEY' ||
                          crawlError.code === 'BYOK_QUOTA_EXCEEDED') &&
                          onNavigateToAiSettings && (
                            <button
                              type="button"
                              onClick={onNavigateToAiSettings}
                              className="px-3 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold smooth-tap"
                            >
                              AI設定を開く →
                            </button>
                          )}
                      </div>
                    )}
                    {activeCourse.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {activeCourse.tags.map((t) => (
                          t.startsWith('#') ? (
                            <span key={t} className="text-[11px] font-semibold text-brand">
                              {t}
                            </span>
                          ) : (
                            <span key={t} className="crayon-neutral-badge px-2 py-0.5 kn-tag">
                              {t}
                            </span>
                          )
                        ))}
                      </div>
                    )}
                    {crawling && resolvedActiveTips.length < 8 ? (
                      <div className="py-3 text-[12px] text-[var(--kn-text-secondary)]">
                        試験対策をまとめています...
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {collectiveSignal && collectiveSignal.activeUpdateUnlocked && (
                          <div className="p-3 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] space-y-0.5">
                            <div className="text-[12px] font-bold text-[var(--kn-text-primary)]">
                              今期の受講メモ {collectiveSignal.signalCount}件
                            </div>
                            {collectiveSignal.topTopics.length > 0 && (
                              <div className="text-[12px] text-[var(--kn-text-secondary)]">
                                注目トピック: {collectiveSignal.topTopics.join('・')}
                              </div>
                            )}
                            {collectiveSignal.latestCarryInRule && (
                              <div className="text-[12px] text-[var(--kn-text-secondary)]">
                                持込・試験形式: {collectiveSignal.latestCarryInRule}
                              </div>
                            )}
                          </div>
                        )}
                        {(examTipsShowAll
                          ? resolvedActiveTips
                          : resolvedActiveTips.slice(0, 4)
                        ).map((tip, idx) => {
                          const parsed = splitAiTipHeading(tip);
                          return (
                            <div
                              key={idx}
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
                        {resolvedActiveTips.length > 4 && (
                          <button
                            type="button"
                            onClick={() => setExamTipsShowAll((v) => !v)}
                            className="w-full py-2 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface)] text-[12px] font-bold text-[var(--kn-text-primary)] smooth-tap"
                          >
                            {examTipsShowAll
                              ? '閉じる ∧'
                              : `残り${resolvedActiveTips.length - 4}件を見る ∨`}
                          </button>
                        )}
                      </div>
                    )}
                    <div className="pt-2 border-t border-[var(--kn-border-subtle)] flex items-center justify-between gap-2">
                      <div className="text-[12px] text-[var(--kn-text-secondary)] flex items-center gap-1.5 min-w-0">
                        <span className="truncate">{resolvedActiveNotice}</span>
                      </div>
                      {onOpenLegalReport && (
                        <button
                          type="button"
                          onClick={() => onOpenLegalReport(`${activeCourse.courseCode} ${activeCourse.title}`)}
                          className="px-2.5 py-0.5 kn-control bg-[var(--kn-surface)] text-[11px] font-semibold text-[var(--kn-text-secondary)] hover:text-[var(--kn-status-danger)] whitespace-nowrap shrink-0"
                        >
                          誤情報申告
                        </button>
                      )}
                    </div>
                    {crawlNotice && <div className="text-[11px] font-medium text-[var(--kn-text-primary)]">{crawlNotice}</div>}
                  </div>
                </div>

                {/* Always-Open BYOK My AI Tutor */}
                <MyAiTutorPanel
                  uni={uni}
                  userId={currentUserId}
                  courseCodeOrTitle={activeCourse.courseCode}
                  courseTitle={activeCourse.title}
                  professor={activeCourse.professor}
                  evalBreakdown={activeCourse.evalBreakdown}
                  examInfo={activeCourse.examInfo}
                  pastTips={resolvedActiveTips}
                  reviewComments={activeCourse.userReviews.map((r) => r.comment)}
                  byokProvider={byokAiProvider}
                  byokApiKey={byokApiKey}
                  isMasterUser={isMasterUser}
                  onNavigateToAiSettings={onNavigateToAiSettings}
                />

                {/* Reviews + Multi-Criteria Rating Form */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">
                      在学生レビュー・過去問メモ · {activeCourse.userReviews.length}件
                    </div>
                    {activeCourse.userReviews.length > 5 && (
                      <button
                        type="button"
                        onClick={() => setAllReviewsOpen(true)}
                        className="text-[11px] font-bold text-[var(--kn-text-primary)] underline smooth-tap"
                      >
                        全{activeCourse.userReviews.length}件・AI要約 ›
                      </button>
                    )}
                  </div>
                  {inlineReviewSummary && (
                    <div className="kn-section-card p-3.5 space-y-1.5">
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
                  {activeCourse.userReviews.slice(0, isGuest ? 3 : 5).map((rev) => {
                    const isMine = Boolean(
                      onDeleteCourseReview && (rev.isMine || (currentUserId && rev.authorUserId === currentUserId))
                    );
                    return (
                      <div key={rev.id} className="kn-section-card p-3.5 space-y-1">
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
                                      onDeleteCourseReview?.(activeCourse.courseCode, rev.id);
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
                        <p className="text-[13px] text-[var(--kn-text-primary)] leading-[1.58]">{rev.comment}</p>
                      </div>
                    );
                  })}

                  {activeCourse.userReviews.length > (isGuest ? 3 : 5) && (
                    <button
                      type="button"
                      onClick={() => {
                        if (isGuest) {
                          onRequireAuthGate?.(
                            '全件のレビュー閲覧には在学生認証が必要です。',
                            '在学生認証が必要です'
                          );
                          return;
                        }
                        setAllReviewsOpen(true);
                      }}
                      className="w-full py-2.5 kn-control bg-[var(--kn-surface)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-bold text-[var(--kn-text-primary)] transition-colors smooth-tap"
                    >
                      レビューをすべて見る ({activeCourse.userReviews.length}) ›
                    </button>
                  )}

                  <div className="kn-section-card p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-bold text-[var(--kn-text-primary)]">
                        授業評価・対策メモを投稿 · {STANDARD_REVIEW_MIN_CHARS}文字以上
                      </span>
                      <span
                        className={`font-num text-[11px] font-semibold ${
                          revComment.trim().length >= STANDARD_REVIEW_MIN_CHARS
                            ? 'text-[var(--kn-status-success)]'
                            : 'text-[var(--kn-text-secondary)]'
                        }`}
                      >
                        {revComment.trim().length}/{STANDARD_REVIEW_MIN_CHARS}文字
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStarPickerOpen(true)}
                      className="w-full p-3 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] text-left transition-colors space-y-2 smooth-tap"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-[var(--kn-text-primary)]">評価スコア設定</span>
                        <span className="font-bold text-[var(--kn-text-primary)] underline">星評価を変更 ›</span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 font-num text-[11px]">
                        <div className="px-2.5 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface)] flex items-center justify-between">
                          <span className="text-[var(--kn-text-secondary)]">総合評価</span>
                          <span className="font-bold text-[var(--kn-text-primary)]">★{revOverall}</span>
                        </div>
                        <div className="px-2.5 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface)] flex items-center justify-between">
                          <span className="text-[var(--kn-text-secondary)]">楽単度</span>
                          <span className="font-bold text-[var(--kn-text-primary)]">★{revEasiness}</span>
                        </div>
                        <div className="px-2.5 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface)] flex items-center justify-between">
                          <span className="text-[var(--kn-text-secondary)]">講義充実</span>
                          <span className="font-bold text-[var(--kn-text-primary)]">★{revFulfillment}</span>
                        </div>
                        <div className="px-2.5 py-1.5 rounded-[var(--kn-radius-xs)] bg-[var(--kn-surface)] flex items-center justify-between">
                          <span className="text-[var(--kn-text-secondary)]">課題の少なさ</span>
                          <span className="font-bold text-[var(--kn-text-primary)]">★{revWorkload}</span>
                        </div>
                      </div>
                    </button>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={revAttendance}
                        onChange={(e) => setRevAttendance(e.target.value)}
                        className="bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-2.5 py-2 text-[12px] font-semibold text-[var(--kn-text-primary)] focus:outline-none"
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
                        placeholder="試験形式"
                        className="bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-2.5 py-2 text-[12px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={revComment}
                      onChange={(e) => {
                        setRevComment(e.target.value);
                        if (inlineModError) setInlineModError(null);
                      }}
                      placeholder={`レビューを入力 (${STANDARD_REVIEW_MIN_CHARS}文字以上)`}
                      className="w-full bg-[var(--kn-surface-subtle)] rounded-[var(--kn-radius-sm)] px-3 py-2 text-[13px] text-[var(--kn-text-primary)] placeholder:text-[var(--kn-text-muted)] focus:outline-none focus:bg-[var(--kn-surface)] focus:ring-1 focus:ring-[var(--kn-border-focus)] resize-none"
                    />
                    {inlineModError && (
                      <p role="alert" className="px-1 text-[12px] font-semibold text-[#D22030]">
                        {inlineModError}
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={inlineChecking}
                      onClick={async () => {
                        if (isGuest) {
                          onRequireAuthGate?.(
                            'レビュー投稿には在学生認証が必要です。',
                            '在学生認証が必要です'
                          );
                          return;
                        }
                        setInlineModError(null);
                        setInlineChecking(true);
                        const check = await moderateCourseReview({
                          text: revComment,
                          isRewardEvent: false,
                          byokProvider: byokAiProvider,
                          byokApiKey,
                        });
                        setInlineChecking(false);
                        if (!check.ok) {
                          setInlineModError(check.error ?? 'レビュー内容を見直してください。');
                          return;
                        }
                        const payload = {
                          overall: revOverall,
                          easiness: revEasiness,
                          fulfillment: revFulfillment,
                          workload: revWorkload,
                          attendance: revAttendance,
                          examFormat: revExamFormat,
                          comment: revComment.trim(),
                        };
                        setPendingConfirm({
                          title: 'このレビューを投稿しますか？',
                          message: `${activeCourse.title}の授業評価・対策メモを在学生全体に公開します。`,
                          confirmLabel: '投稿する',
                          onConfirm: () => {
                            setPendingConfirm(null);
                            onAddCourseReview(activeCourse.courseCode, payload);
                            setRevComment('');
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
            )}
          </div>

          {activeCourse && (
            <div className="px-4 pt-3 safe-sheet-pb border-t border-[var(--kn-border-subtle)] bg-[var(--kn-surface-elevated)] shrink-0 space-y-2">
              {hasTimetableSlot && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                    連続コマ選択
                  </span>
                  <div className="flex items-center gap-1">
                    {([1, 2, 3] as const).map((spanOpt) => (
                      <button
                        key={spanOpt}
                        type="button"
                        onClick={() => setDetailSpanPeriods(spanOpt)}
                        className={`px-2.5 py-1 rounded-[var(--kn-radius-xs)] font-num text-[11px] font-bold transition-colors smooth-tap ${
                          detailSpanPeriods === spanOpt
                            ? 'bg-[var(--kn-text-primary)] text-[var(--kn-surface)]'
                            : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)]'
                        }`}
                      >
                        {spanOpt === 1
                          ? `${activeCourse.period}限のみ`
                          : `${activeCourse.period}〜${activeCourse.period + spanOpt - 1}限`}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <button
                data-tutorial-target="tutorial-course-add-btn"
                onClick={() => {
                  if (!hasTimetableSlot) {
                    setManualTitle(activeCourse.title);
                    setManualProf(activeCourse.professor);
                    setManualRoom(cleanRoomLabel(activeCourse.room));
                    setManualCredits(activeCourse.credits || 2);
                    setManualOpen(true);
                    setSelectedCode(null);
                    return;
                  }
                  onAddToTimetable({
                    day: activeCourse.day,
                    period: activeCourse.period,
                    ...(detailSpanPeriods > 1 ? { spanPeriods: detailSpanPeriods } : {}),
                    name: activeCourse.title,
                    room: cleanRoomLabel(activeCourse.room) || '未定',
                    prof: activeCourse.professor,
                    credits: activeCourse.credits,
                    colorIdx: pickDistinctDayColor([], activeCourse.day, [], {
                      period: activeCourse.period,
                      spanPeriods: detailSpanPeriods,
                      seedKey: activeCourse.title,
                    }),
                    grade: 'A+',
                    category: activeCourse.category,
                    courseCode: activeCourse.courseCode,
                    absences: 0,
                    examInfo: activeCourse.examInfo,
                    reviews: activeCourse.userReviews.map((r) => r.comment),
                  });
                  onClose();
                }}
                className="w-full h-11 rounded-[var(--kn-radius-md)] bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[14px] font-bold transition-colors smooth-tap"
              >
                {hasTimetableSlot
                  ? detailSpanPeriods > 1
                    ? `Plan ${activePlan} · ${DAYS[activeCourse.day]}${activeCourse.period}〜${activeCourse.period + detailSpanPeriods - 1}限 に追加`
                    : `Plan ${activePlan} · ${DAYS[activeCourse.day]}${activeCourse.period}限 に追加`
                  : '曜日・時限を指定して追加'}
              </button>
            </div>
          )}
        </div>
      </div>
    </ModalPortal>

    {profProfileName && (
      <ProfessorProfileModal
        uni={uni}
        professorName={profProfileName}
        catalog={catalog}
        onSelectCourse={(courseCode) => {
          setSelectedCode(courseCode);
          setCrawlNotice(null);
        }}
        onClose={() => setProfProfileName(null)}
      />
    )}

    {reviewModalOpen && activeCourse && (
      <ReviewWriteModal
        courseTitle={activeCourse.title}
        courseCode={activeCourse.courseCode}
        courseId={activeCourse.id}
        userId={currentUserId}
        authorLabel="匿名在学生"
        currentStatus={proStatus}
        byokProvider={byokAiProvider}
        byokApiKey={byokApiKey}
        onSuccess={({ review, nextStatus, persistedRemotely }) => {
          setProStatus(nextStatus);
          onAddCourseReview(activeCourse.courseCode, review, { persistedRemotely });
        }}
        onClose={() => setReviewModalOpen(false)}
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

    {activeCourse && (
      <AllCourseReviewsModal
        open={allReviewsOpen}
        courseTitle={activeCourse.title}
        professor={activeCourse.professor}
        reviews={activeCourse.userReviews}
        currentUserId={currentUserId}
        byokProvider={byokAiProvider}
        byokApiKey={byokApiKey}
        onDeleteReview={
          onDeleteCourseReview
            ? (reviewId) => onDeleteCourseReview(activeCourse.courseCode, reviewId)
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
    </>
  );
}
