'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DAYS } from '@/data/constants';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import {
  USER_BYOK_EXCLUSIVE_TOOLS,
  buildCourseAiCacheKey,
  generateAndPublishCourseTips,
  loadSavedCourseAiTipsCache,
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
import { cleanRoomLabel } from '@/lib/cleanRoomLabel';
import { AppIcon } from '@/components/AppIcon';
import { getUniversityId, isMasterUniversityEmail } from '@/lib/komanaviService';
import { getSupportedUniversity } from '@/data/universities';
import {
  getCourseAiTipsV10,
  searchCoursesV10,
  type V10CourseSearchResult,
  type V10StructuredTags,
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
import { ReviewBoostBanner } from '@/components/ReviewBoostBanner';
import { ReviewWriteModal } from '@/components/ReviewWriteModal';
import { SkeletonLoader } from '@/components/SkeletonLoader';
import { SyllabusFactCard } from '@/components/SyllabusFactCard';
import {
  coerceCourseTextField,
  courseMatchesSearchQuery,
  normalizeCourseSearchText,
} from '@/lib/textNormalize';
import {
  queryCourseSearchWorker,
  syncCourseSearchWorkerIndex,
} from '@/lib/catalog/courseSearchWorkerClient';
import type { SearchableCourseRecord } from '@/lib/catalog/courseSearchEngine';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import { useHorizontalDragScroll } from '@/lib/useHorizontalDragScroll';
import type { ByokAiProvider, PlanCode, TimetableCourse, UniversityName } from '@/types/komanavi';

interface CourseSearchSheetProps {
  uni: UniversityName;
  activePlan: PlanCode;
  initialQuery?: string;
  initialCourseCode?: string | null;
  catalog: CourseCatalogItem[];
  r2CatalogUnavailable?: boolean;
  byokAiProvider?: ByokAiProvider;
  byokApiKey?: string;
  currentUserId?: string | null;
  userEmail?: string;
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
    }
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
}

function StarRow({ score }: { score: number }) {
  const filled = Math.round(score);
  return (
    <span className="font-num text-[11px] tracking-tight text-[#111111]">
      {'★'.repeat(Math.max(0, Math.min(5, filled)))}
      <span className="text-[#D4D4D8]">{'★'.repeat(Math.max(0, 5 - filled))}</span>
    </span>
  );
}

export function CourseSearchSheet({
  uni,
  activePlan,
  initialQuery = '',
  initialCourseCode = null,
  catalog,
  r2CatalogUnavailable,
  byokAiProvider = 'gemini',
  byokApiKey = '',
  currentUserId,
  userEmail = '',
  onToast,
  onClose,
  onAddToTimetable,
  onOpenTimetableImport,
  onAddCourseReview,
  onDeleteCourseReview,
  onUpdateCourseTips,
  onOpenLegalReport,
  onNavigateToAiSettings,
}: CourseSearchSheetProps) {
  const [query, setQuery] = useState(initialQuery);
  const deferredQuery = React.useDeferredValue(query);
  const [visibleLimit, setVisibleLimit] = useState(24);
  const [tagFilter, setTagFilter] = useState<string>('すべて');
  const [v10Filter, setV10Filter] = useState<'none' | 'rakutan' | 'no_exam' | 'online'>('none');
  const [sortBy, setSortBy] = useState<'overall' | 'rakutan' | 'fulfillment' | 'reviews'>('overall');
  const [v10Result, setV10Result] = useState<{ universityId: string; courses: V10CourseSearchResult[] } | null>(null);
  const [v10Loading, setV10Loading] = useState(false);
  const [selectedCode, setSelectedCode] = useState<string | null>(initialCourseCode);
  const [profProfileName, setProfProfileName] = useState<string | null>(null);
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
  const [manualProf, setManualProf] = useState('');
  const [manualRoom, setManualRoom] = useState('');
  const [manualCredits, setManualCredits] = useState<number>(2);

  useEffect(() => {
    setSelectedCode(initialCourseCode);
    setExamTipsShowAll(false);
  }, [initialCourseCode]);

  useEffect(() => {
    setExamTipsShowAll(false);
  }, [selectedCode]);

  useOverlayLock(true, onClose);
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
    const ownLocal = catalog.filter((c) => c.universityName === university.name);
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
      byCode.set(v.course_code, {
        id: v.id,
        universityId: university.id,
        universityName: university.name,
        campusName: v.campus_name ?? 'メイン',
        courseCode: v.course_code,
        day: v.day ?? 0,
        period: v.period ?? 1,
        campus: ((v.campus_name || 'メイン') as CourseCatalogItem['campus']),
        title: v.title,
        room: cleanRoomLabel(v.room) || '未定',
        professor: v.professor_name ?? '担当教員',
        credits: Number(v.credits) || 2,
        category: (v.category as CourseCatalogItem['category']) || '専門選択',
        evalBreakdown: coerceCourseTextField(v.eval_breakdown, '公開シラバス基準'),
        examInfo: v.structured_tags?.has_final_exam === false ? 'テストなし・レポート' : '期末試験・レポート',
        tags: autoTags.length > 0 ? autoTags : ['#標準構成'],
        summary: {
          jp: `${v.title}（${v.professor_name ?? '担当教員'}）の公開シラバスデータです。`,
          en: `Course overview for ${v.title}.`,
        },
        sampleReview: '',
        overallRating: Number(((v.rakutan_score || 70) / 20).toFixed(1)),
        easinessRating: Number(((v.rakutan_score || 70) / 20).toFixed(1)),
        fulfillmentRating: 4.3,
        workloadRating: 4.2,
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

  const searchableRecords = React.useMemo<SearchableCourseRecord[]>(
    () =>
      ownUniCatalog.map((c) => ({
        courseCode: c.courseCode,
        title: c.title,
        professor: c.professor,
        room: c.room,
        campus: c.campusName ?? c.campus ?? '',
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
    () => `${uniId}:${ownUniCatalog.length}:${ownUniCatalog[0]?.courseCode ?? ''}:${ownUniCatalog[ownUniCatalog.length - 1]?.courseCode ?? ''}`,
    [uniId, ownUniCatalog]
  );

  const [workerMatchedCodes, setWorkerMatchedCodes] = useState<string[] | null>(null);
  const [workerSearchMeta, setWorkerSearchMeta] = useState<{ tookMs: number; engine: 'worker' | 'main-thread' } | null>(null);

  // Pre-warm Web Worker inverted index off the main thread AFTER first paint (80ms delay -> 0ms open lag)
  useEffect(() => {
    if (!uniId || searchableRecords.length === 0) return;
    const id = window.setTimeout(() => {
      void syncCourseSearchWorkerIndex(uniId, searchableRecords, workerVersionKey);
    }, 80);
    return () => window.clearTimeout(id);
  }, [uniId, searchableRecords, workerVersionKey]);

  // Execute 0ms Web Worker search when user types or changes filters/sort
  useEffect(() => {
    if (!uniId || (!deferredQuery.trim() && tagFilter === 'すべて' && v10Filter === 'none' && sortBy === 'overall')) {
      setWorkerMatchedCodes(null);
      return;
    }
    let cancelled = false;
    void queryCourseSearchWorker(uniId, searchableRecords, workerVersionKey, {
      query: deferredQuery,
      tagFilter,
      v10Filter,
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
  }, [uniId, searchableRecords, workerVersionKey, deferredQuery, tagFilter, v10Filter, sortBy]);

  const qNorm = normalizeCourseSearchText(deferredQuery);
  const filtered = React.useMemo(() => {
    if (workerMatchedCodes) {
      const resolved: CourseCatalogItem[] = [];
      for (const code of workerMatchedCodes) {
        const hit = catalogByCode.get(code);
        if (hit) resolved.push(hit);
      }
      return resolved;
    }
    // Instant zero-scan fast path on initial open
    if (!deferredQuery.trim() && tagFilter === 'すべて' && v10Filter === 'none' && sortBy === 'overall') {
      return ownUniCatalog;
    }
    return ownUniCatalog
      .filter((c) => {
        const matchQ = courseMatchesSearchQuery(
          [c.title, c.professor, c.courseCode, c.room, ...c.tags],
          deferredQuery
        );
        const matchTag = tagFilter === 'すべて' || c.tags.includes(tagFilter);
        const matchV10 =
          v10Filter === 'none' ||
          (v10Filter === 'no_exam' && (c.tags.includes('#テストなし') || c.examInfo.includes('テストなし'))) ||
          (v10Filter === 'online' && c.tags.includes('#オンライン')) ||
          (v10Filter === 'rakutan' && (c.easinessRating >= 4.0 || c.tags.includes('#楽単傾向')));
        return matchQ && matchTag && matchV10;
      })
      .sort((a, b) => {
        const effectiveSort = v10Filter === 'rakutan' ? 'rakutan' : sortBy;
        if (effectiveSort === 'rakutan') return b.easinessRating - a.easinessRating;
        if (effectiveSort === 'fulfillment') return b.fulfillmentRating - a.fulfillmentRating;
        if (effectiveSort === 'reviews') return b.userReviews.length - a.userReviews.length;
        return b.overallRating - a.overallRating;
      });
  }, [workerMatchedCodes, catalogByCode, ownUniCatalog, deferredQuery, tagFilter, v10Filter, sortBy]);
  const matchingProfessors = qNorm
    ? buildProfessorAggregates(ownUniCatalog, uni).filter((p) =>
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
    && activeCourse.period >= 1 && activeCourse.period <= 6;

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
  const isMasterUser = isMasterUniversityEmail(userEmail);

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
              ? '高精度AI分析済み · 公認シラバス解析'
              : '公式Gemini API · AI構造化要約';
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
            setCrawlNotice('高精度AIで分析済みのため、キャッシュを表示しました。');
          } else if (upgrade || forceRefresh) {
            setCrawlNotice(
              qualityTier === 'high'
                ? '高精度AI（自分のキー）で再分析し反映しました。'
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
          const errMsg = v10?.error ?? 'AI分析の実行に失敗しました。';
          setCrawlError({ code: v10?.errorCode, message: errMsg });
          onToast?.(errMsg);
          setCrawling(false);
          return;
        }
      } catch {
        if (upgrade) {
          const errMsg = 'ご自身のGemini APIキーでの再分析に失敗しました。キー設定を確認してください。';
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
      const errMsg = result.error ?? 'AI分析に失敗しました。';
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
        <div onClick={onClose} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.bodyHandlers}
          className={getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'h-[90dvh] sm:h-[800px]')}
        >
          <div
            ref={swipe.headerDragZoneRef}
            {...swipe.headerHandlers}
            className="p-4 pb-3 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-ink-primary truncate">
                  {activeCourse ? activeCourse.title : '講義・先生を探す'}
                </h3>
                {activeCourse ? (
                  <div className="text-xs text-ink-secondary flex items-center gap-2 flex-wrap mt-0.5">
                    <button
                      type="button"
                      onClick={() => setProfProfileName(activeCourse.professor)}
                      className="font-semibold text-ink-primary underline underline-offset-2 hover:opacity-75 inline-flex items-center gap-0.5 smooth-tap"
                    >
                      <span>{activeCourse.professor}</span>
                      <AppIcon name="chevronRight" className="w-3.5 h-3.5" />
                    </button>
                    <span>{activeCourse.universityName}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(activeCourse.courseCode);
                          onToast?.(`科目コード「${activeCourse.courseCode}」をコピーしました`);
                        } catch {
                          onToast?.(`科目コード: ${activeCourse.courseCode}`);
                        }
                      }}
                      className="font-num px-2 py-0.5 rounded-md bg-surface-subtle border border-line-subtle text-[11px] font-semibold text-ink-primary inline-flex items-center gap-1"
                    >
                      <span>{activeCourse.courseCode}</span>
                      <AppIcon name="copy" className="w-3 h-3 text-ink-secondary" />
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
                      className="px-2 py-0.5 rounded-md bg-surface-subtle border border-line-subtle text-[11px] font-semibold text-ink-primary hover:border-line-strong inline-flex items-center gap-1"
                    >
                      <AppIcon name="calendar" className="w-3 h-3" />
                      <span>カレンダー追加</span>
                    </button>}
                    {officialSyllabusUrl && (
                      <a href={officialSyllabusUrl} target="_blank" rel="noopener noreferrer" className="text-[11px] font-semibold text-brand inline-flex items-center gap-0.5 hover:underline">
                        <span>公式シラバス</span>
                        <AppIcon name="externalLink" className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-ink-secondary truncate mt-0.5">
                    講義名・先生名・コードでシラバスと評価を検索
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {activeCourse && (
                  <button
                    onClick={() => {
                      setSelectedCode(null);
                      setCrawlNotice(null);
                    }}
                    className="px-2.5 py-1 rounded-full bg-surface-subtle border border-line-subtle text-xs font-semibold text-ink-primary inline-flex items-center gap-0.5"
                  >
                    <AppIcon name="chevronLeft" className="w-3.5 h-3.5" />
                    <span>一覧</span>
                  </button>
                )}
                <button
                  onClick={onClose}
                  aria-label="閉じる"
                  className="w-8 h-8 rounded-full bg-surface-subtle border border-line-subtle text-ink-secondary hover:text-ink-primary flex items-center justify-center"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
            </div>

            {!activeCourse && (
              <div className="mt-3 space-y-2">
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="講義名・教授名・コード・大学名 例: 松田 / 憲法 / 早稲田"
                  className="w-full bg-[#F4F4F5] border border-[#E4E4E7] rounded-2xl px-3.5 py-2 text-[12.5px] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111]"
                />
                <div {...chipDrag.handlers} className="flex items-center gap-1.5 overflow-x-auto no-scrollbar cursor-grab active:cursor-grabbing select-none">
                  {([
                    { id: 'none' as const, label: 'すべて', icon: null },
                    { id: 'rakutan' as const, label: '楽単順', icon: 'sparkles' as const },
                    { id: 'no_exam' as const, label: '試験なし', icon: 'note' as const },
                    { id: 'online' as const, label: 'オンライン', icon: 'laptop' as const },
                  ]).map((vf) => (
                    <button
                      key={vf.id}
                      type="button"
                      onClick={() => setV10Filter(vf.id)}
                      className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border shrink-0 transition inline-flex items-center gap-1 ${
                        v10Filter === vf.id
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#111111]'
                      }`}
                    >
                      {vf.icon && <AppIcon name={vf.icon} className="w-3 h-3" />}
                      <span>{vf.label}</span>
                    </button>
                  ))}
                  {['#六法持込可', '#出席重視'].map((tg) => (
                    <button
                      key={tg}
                      onClick={() => setTagFilter((prev) => (prev === tg ? 'すべて' : tg))}
                      className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border shrink-0 transition ${
                        tagFilter === tg
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                      }`}
                    >
                      {tg}
                    </button>
                  ))}
                  {v10Loading && <span className="text-[9.5px] text-[#71717A] shrink-0">検索中...</span>}
                </div>
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[10px] font-semibold text-[#71717A] shrink-0">並び替え</span>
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
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border shrink-0 ${
                          sortBy === s.id
                            ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                            : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A]'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div ref={swipe.scrollRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] space-y-3">
            {!activeCourse && (ownUniCatalog.length === 0 || usingCatalogFallback || manualOpen) && (
              <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[12px] font-bold text-[#111111] flex items-center gap-1.5">
                      <AppIcon name="camera" className="w-3.5 h-3.5" />
                      <span>時間割スクショ自動登録(OCR) / 授業手動登録</span>
                    </div>
                    <p className="text-[10.5px] text-[#71717A] leading-relaxed mt-0.5">
                      {ownUniCatalog.length === 0
                        ? '現在、検索できる講義データがありません。時間割の読み取りや手動登録をご利用ください。'
                        : usingCatalogFallback
                          ? 'オフライン用の講義カタログが未取得です。手動登録も利用できます。'
                          : '曜日・時限を指定して授業を登録できます。'}
                    </p>
                    {officialSyllabusUrl && (
                      <a href={officialSyllabusUrl} target="_blank" rel="noopener noreferrer" className="text-[10.5px] font-semibold underline">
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
                      className="px-3 py-1.5 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11px] font-bold inline-flex items-center gap-1.5 smooth-tap"
                    >
                      <AppIcon name="camera" className="w-3.5 h-3.5" />
                      <span>時間割スクショ自動登録(OCR)</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setManualOpen((v) => !v)}
                    className="px-3 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] text-[11px] font-bold hover:border-[#111111] transition inline-flex items-center gap-1.5 smooth-tap"
                  >
                    <AppIcon name="edit" className="w-3.5 h-3.5" />
                    <span>{manualOpen ? '手動登録を閉じる' : '授業手動登録'}</span>
                  </button>
                </div>
                {manualOpen && (
                  <div className="pt-2 border-t border-[#E4E4E7] space-y-2">
                    <input
                      type="text"
                      value={manualTitle}
                      onChange={(e) => setManualTitle(e.target.value)}
                      placeholder="授業名 例: マクロ経済学"
                      className="w-full bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-3 py-1.5 text-[11.5px] focus:outline-none focus:border-[#111111]"
                    />
                    <div className="grid grid-cols-3 gap-1.5">
                      <select
                        value={manualDay}
                        onChange={(e) => setManualDay(Number(e.target.value))}
                        className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2 py-1.5 text-[11px]"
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
                        className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2 py-1.5 text-[11px]"
                      >
                        {[1, 2, 3, 4, 5, 6].map((p) => (
                          <option key={p} value={p}>
                            {p}限
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={0.5}
                        max={8}
                        step={0.5}
                        value={manualCredits}
                        onChange={(e) => setManualCredits(Number(e.target.value) || 2)}
                        className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2 py-1.5 text-[11px]"
                        placeholder="単位"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={manualProf}
                        onChange={(e) => setManualProf(e.target.value)}
                        placeholder="担当教員 (任意)"
                        className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px]"
                      />
                      <input
                        type="text"
                        value={manualRoom}
                        onChange={(e) => setManualRoom(e.target.value)}
                        placeholder="教室 (任意)"
                        className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const title = manualTitle.trim();
                        if (!title) return;
                        onAddToTimetable({
                          day: manualDay,
                          period: manualPeriod,
                          name: title,
                          room: manualRoom.trim() || '未定',
                          prof: manualProf.trim() || '担当教員未設定',
                          credits: manualCredits || 2,
                          colorIdx: (manualDay + manualPeriod) % 6,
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
                        setManualOpen(false);
                      }}
                      className="w-full py-2 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11.5px] font-bold smooth-tap"
                    >
                      + Plan {activePlan} に手動追加
                    </button>
                  </div>
                )}
              </div>
            )}
            {!activeCourse ? (
              v10Loading && filtered.length === 0 ? (
                <SkeletonLoader variant="search" />
              ) : filtered.length === 0 && matchingProfessors.length === 0 ? (
                <div className="py-12 px-4 text-center text-[12px] text-[#71717A] bg-[#FAFAFA] rounded-2xl border border-[#E4E4E7] space-y-2.5">
                  <div>該当する講義・教授が見つかりませんでした</div>
                  {(query.trim() || tagFilter !== 'すべて' || v10Filter !== 'none') && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery('');
                        setTagFilter('すべて');
                        setV10Filter('none');
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[11px] font-bold smooth-tap"
                    >
                      検索・絞り込みをリセット
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {matchingProfessors.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[10.5px] font-bold text-[#71717A] px-0.5">
                        一致した教授プロフィール ({matchingProfessors.length}名)
                      </div>
                      {matchingProfessors.slice(0, 4).map((prof) => (
                        <button
                          key={prof.professorName}
                          type="button"
                          onClick={() => setProfProfileName(prof.professorName)}
                          className="w-full text-left p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111] transition flex items-center justify-between gap-2 smooth-tap"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="crayon-purple-badge px-2 py-0.5 rounded-full text-[9px] font-bold">
                                教授プロフィール
                              </span>
                              <span className="text-[13px] font-bold text-[#111111] truncate">
                                {prof.professorName}
                              </span>
                            </div>
                            <div className="text-[10.5px] text-[#71717A] mt-0.5 truncate">
                              担当{prof.courses.length}科目 · レビュー{prof.totalReviews}件 · {prof.defaultStyleTags.slice(0, 2).join(' · ') || '全科目集計済'}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-num text-[12px] font-bold text-[#111111]">★ {prof.avgOverall.toFixed(1)}</div>
                            <div className="text-[9.5px] font-semibold text-[#71717A]">授業一覧 ›</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {filtered.slice(0, visibleLimit).map((item, idx) => (
                    <div
                      key={item.courseCode}
                      data-tutorial-target={idx === 0 ? 'tutorial-course-card' : undefined}
                      onClick={() => setSelectedCode(item.courseCode)}
                      className="p-3.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] cursor-pointer hover:bg-[#FAFAFA] transition space-y-2 komanavi-list-item"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="crayon-blue-badge font-num text-[9.5px] font-bold px-2 py-0.5 rounded-full">
                              {item.universityName} · {DAYS[item.day] && item.period > 0 ? `${DAYS[item.day]}${item.period}` : '時限未定'}
                            </span>
                            <span className="font-num text-[10px] text-[#71717A]">{item.courseCode}</span>
                          </div>
                          <div className="text-[14px] font-bold text-[#111111] mt-1">{item.title}</div>
                          <div className="text-[11.5px] text-[#71717A]">
                            担当:{' '}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setProfProfileName(item.professor);
                              }}
                              className="font-semibold text-[#111111] underline underline-offset-2 hover:opacity-75"
                            >
                              {item.professor}
                            </button>{' '}
                            {cleanRoomLabel(item.room) ? `· ${cleanRoomLabel(item.room)} ` : ''}· {item.credits}単位
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-num text-[12px] font-bold text-[#111111]">★ {item.overallRating.toFixed(1)}</div>
                          <div className="font-num text-[9.5px] text-[#71717A]">楽単 {item.easinessRating.toFixed(1)}</div>
                        </div>
                      </div>
                      <p className="text-[11.5px] text-[#71717A] line-clamp-2">{item.summary.jp}</p>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex flex-wrap gap-1">
                          {item.tags.slice(0, 3).map((t) => (
                            t.startsWith('#') ? (
                              <span key={t} className="text-[10px] font-semibold text-[#2563EB]">
                                {t}
                              </span>
                            ) : (
                              <span key={t} className="crayon-neutral-badge px-2 py-0.5 rounded-full text-[9.5px]">
                                {t}
                              </span>
                            )
                          ))}
                        </div>
                        <span className="text-[10.5px] font-bold text-[#111111] shrink-0">講義評価・対策 ›</span>
                      </div>
                    </div>
                  ))}
                  {filtered.length > visibleLimit && (
                    <button
                      type="button"
                      onClick={() => setVisibleLimit((n) => n + 30)}
                      className="w-full py-2.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#111111] text-[11.5px] font-bold text-[#111111] smooth-tap"
                    >
                      さらに表示（残り {filtered.length - visibleLimit}件）
                    </button>
                  )}
                </>
              )
            ) : (
              <div className="space-y-4">
                {/* Multi-Criteria Course Star Ratings + Clickable Professor Profile */}
                <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11.5px] font-bold text-[#111111]">講義 多面評価</span>
                    <button
                      type="button"
                      onClick={() => setProfProfileName(activeCourse.professor)}
                      className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[9.5px] font-bold text-[#111111] hover:border-[#111111] smooth-tap"
                    >
                      教授プロフィール: {activeCourse.professor} ›
                    </button>
                  </div>
                  <div className="font-num text-[9.5px] text-[#71717A]">
                    {activeCourse.academicYear ?? '2026年度'}基準 · レビュー{activeCourse.userReviews.length}件 + AI要約 · {activeCourse.lastAiSyncedAt}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { label: '総合おすすめ', val: activeCourse.overallRating },
                      { label: '楽単度', val: activeCourse.easinessRating },
                      { label: '講義の充実度', val: activeCourse.fulfillmentRating },
                      { label: '課題の負担軽さ', val: activeCourse.workloadRating },
                    ].map((metric) => (
                      <div key={metric.label} className="p-2.5 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7]">
                        <div className="text-[10px] text-[#71717A]">{metric.label}</div>
                        <div className="flex items-center justify-between mt-0.5">
                          <StarRow score={metric.val} />
                          <span className="font-num text-[12px] font-bold text-[#111111]">{metric.val.toFixed(1)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="text-[10.5px] text-[#71717A] pt-1">
                    出席ポリシー: <span className="font-semibold text-[#111111]">{activeCourse.attendancePolicy}</span>
                  </div>
                </div>

                {/* Bilingual AI Summary (Japanese / English Only) */}
                <div className="p-3.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11.5px] font-bold text-[#111111]">シラバス AI 要約 · JP / EN</span>
                    <div className="flex items-center gap-1 bg-[#F4F4F5] p-0.5 rounded-xl border border-[#E4E4E7]">
                      {(['jp', 'en'] as const).map((l) => (
                        <button
                          key={l}
                          onClick={() => setLang(l)}
                          className={`px-2 py-0.5 rounded-lg font-num text-[9.5px] font-bold uppercase ${
                            lang === l ? 'bg-[#111111] text-[#FFFFFF]' : 'text-[#71717A]'
                          }`}
                        >
                          {l}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="text-[12px] text-[#111111]/90 leading-[1.7] tracking-[0.015em]">{activeCourse.summary[lang]}</p>
                  <div className="text-[10.5px] text-[#71717A] pt-1 border-t border-[#E4E4E7]">
                    評価基準: {activeCourse.evalBreakdown} · 試験: {activeCourse.examInfo}
                  </div>
                </div>

                {/* App-API 8-Item Course Evaluation & Past-Exam Prep (Always shows 1-4; Expandable 5-8 via もっと見る) */}
                <div className="rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] overflow-hidden">
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0 text-left flex-wrap">
                      <span className="text-[11.5px] font-bold text-[#111111] whitespace-nowrap">過去問傾向・AI試験対策</span>
                      <span className="crayon-neutral-badge font-num text-[9.5px] px-1.5 py-0.5 rounded-full font-semibold whitespace-nowrap shrink-0">
                        {resolvedActiveTips.length || 8}項目
                      </span>
                      {resolvedActiveQualityTier === 'high' && (
                        <span className="crayon-purple-badge text-[9.5px] px-2 py-0.5 rounded-full font-semibold whitespace-nowrap shrink-0">
                          高精度分析済み
                        </span>
                      )}
                    </div>
                    {resolvedActiveQualityTier !== 'high' && resolvedActiveTips.length < 8 && (
                      <button
                        type="button"
                        onClick={() => void handleRefreshAiSummary(activeCourse, true)}
                        disabled={crawling}
                        className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-semibold text-[#111111] hover:border-[#111111] disabled:opacity-50 whitespace-nowrap shrink-0 smooth-tap"
                      >
                        {crawling ? '生成中...' : '↻ 再取得'}
                      </button>
                    )}
                  </div>
                  <div className="px-3.5 pb-3.5 pt-2 border-t border-[#E4E4E7] space-y-2">
                    {crawlError && (
                      <div className="p-2.5 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-1.5">
                        <p className="text-[11px] font-semibold text-[#111111] leading-relaxed">
                          {crawlError.message}
                        </p>
                        {(crawlError.code === 'DAILY_LIMIT_EXCEEDED' ||
                          crawlError.code === 'BYOK_INVALID_KEY' ||
                          crawlError.code === 'BYOK_QUOTA_EXCEEDED') &&
                          onNavigateToAiSettings && (
                            <button
                              type="button"
                              onClick={onNavigateToAiSettings}
                              className="px-2.5 py-1 rounded-lg bg-[#111111] text-[#FFFFFF] text-[10px] font-bold smooth-tap"
                            >
                              無料Geminiキーを設定・確認する →
                            </button>
                          )}
                      </div>
                    )}
                    {activeCourse.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {activeCourse.tags.map((t) => (
                          t.startsWith('#') ? (
                            <span key={t} className="text-[10px] font-semibold text-[#2563EB]">
                              {t}
                            </span>
                          ) : (
                            <span key={t} className="crayon-neutral-badge px-2 py-0.5 rounded-full text-[9.5px] font-semibold">
                              {t}
                            </span>
                          )
                        ))}
                      </div>
                    )}
                    {crawling && resolvedActiveTips.length < 8 ? (
                      <div className="py-3 text-[11px] text-[#71717A]">
                        8項目のAI試験対策を生成中...
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {collectiveSignal && collectiveSignal.activeUpdateUnlocked && (
                          <div className="p-2.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-0.5">
                            <div className="text-[10.5px] font-bold text-[#111111]">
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
                        {(examTipsShowAll
                          ? resolvedActiveTips
                          : resolvedActiveTips.slice(0, 4)
                        ).map((tip, idx) => {
                          const parsed = splitAiTipHeading(tip);
                          return (
                            <div
                              key={idx}
                              className="p-2.5 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-0.5"
                            >
                              {parsed.heading && (
                                <div className="text-[11px] font-bold text-[#111111] leading-snug">
                                  {parsed.heading}
                                </div>
                              )}
                              <div className="text-[11px] text-[#3F3F46] leading-[1.6]">
                                {parsed.body}
                              </div>
                            </div>
                          );
                        })}
                        {resolvedActiveTips.length > 4 && (
                          <button
                            type="button"
                            onClick={() => setExamTipsShowAll((v) => !v)}
                            className="w-full py-2 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] text-[10.5px] font-bold text-[#111111] hover:border-[#111111] smooth-tap"
                          >
                            {examTipsShowAll
                              ? '5〜8項目を折りたたむ ∧'
                              : `もっと見る（残り${resolvedActiveTips.length - 4}項目） ∨`}
                          </button>
                        )}
                      </div>
                    )}
                    <div className="pt-2 border-t border-[#E4E4E7] flex items-center justify-between gap-2">
                      <div className="text-[9.5px] text-[#71717A] flex items-center gap-1.5 min-w-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] shrink-0" />
                        <span className="truncate">{resolvedActiveNotice}</span>
                      </div>
                      {onOpenLegalReport && (
                        <button
                          type="button"
                          onClick={() => onOpenLegalReport(`${activeCourse.courseCode} ${activeCourse.title}`)}
                          className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[9.5px] font-semibold text-[#71717A] hover:text-[#EF4444] whitespace-nowrap shrink-0"
                        >
                          誤情報申告
                        </button>
                      )}
                    </div>
                    {crawlNotice && <div className="text-[10px] font-medium text-[#111111]">{crawlNotice}</div>}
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
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11.5px] font-bold text-[#111111]">
                      在学生レビュー・過去問メモ · {activeCourse.userReviews.length}件
                    </div>
                    {activeCourse.userReviews.length > 5 && (
                      <button
                        type="button"
                        onClick={() => setAllReviewsOpen(true)}
                        className="text-[10.5px] font-bold text-[#111111] underline smooth-tap"
                      >
                        全{activeCourse.userReviews.length}件・AI要約 ›
                      </button>
                    )}
                  </div>
                  {inlineReviewSummary && (
                    <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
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
                  {activeCourse.userReviews.slice(0, 5).map((rev) => {
                    const isMine = Boolean(
                      onDeleteCourseReview && (rev.isMine || (currentUserId && rev.authorUserId === currentUserId))
                    );
                    return (
                      <div key={rev.id} className="p-3 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-1">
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
                                      onDeleteCourseReview?.(activeCourse.courseCode, rev.id);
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
                        <p className="text-[12px] text-[#111111] leading-relaxed">{rev.comment}</p>
                      </div>
                    );
                  })}

                  {activeCourse.userReviews.length > 5 && (
                    <button
                      type="button"
                      onClick={() => setAllReviewsOpen(true)}
                      className="w-full py-2.5 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] text-[11px] font-bold text-[#111111] hover:border-[#111111] smooth-tap"
                    >
                      すべてのレビューを見る（全{activeCourse.userReviews.length}件）＆ AI 5項目要約 ›
                    </button>
                  )}

                  <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#111111]">授業評価・対策メモを投稿 · {STANDARD_REVIEW_MIN_CHARS}文字以上</span>
                      <span className={`font-num text-[9.5px] font-semibold ${revComment.trim().length >= STANDARD_REVIEW_MIN_CHARS ? 'text-[#059669]' : 'text-[#71717A]'}`}>
                        {revComment.trim().length}/{STANDARD_REVIEW_MIN_CHARS}文字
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
                      value={revComment}
                      onChange={(e) => {
                        setRevComment(e.target.value);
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
                            onToast?.('レビューを投稿しました');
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
            )}
          </div>

          {activeCourse && (
            <div className="p-4 border-t border-[#E4E4E7] bg-[#FFFFFF] shrink-0">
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
                    name: activeCourse.title,
                    room: cleanRoomLabel(activeCourse.room) || '未定',
                    prof: activeCourse.professor,
                    credits: activeCourse.credits,
                    colorIdx: 0,
                    grade: 'A+',
                    category: activeCourse.category,
                    courseCode: activeCourse.courseCode,
                    absences: 0,
                    examInfo: activeCourse.examInfo,
                    reviews: activeCourse.userReviews.map((r) => r.comment),
                  });
                  onClose();
                }}
                className="w-full py-3 rounded-2xl bg-[#111111] text-[#FFFFFF] text-[13px] font-bold"
              >
                {hasTimetableSlot ? `Plan ${activePlan} · ${DAYS[activeCourse.day]}${activeCourse.period}限 に追加` : '曜日・時限を指定して追加'}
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
        onSuccess={({ review, nextStatus }) => {
          setProStatus(nextStatus);
          onAddCourseReview(activeCourse.courseCode, review);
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
