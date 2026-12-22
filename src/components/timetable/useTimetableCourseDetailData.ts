import { useEffect, useMemo, useState } from 'react';
import { findCatalogEntryForCourse } from '@/data/courseCatalog';
import { generateAndPublishCourseTips, loadSavedCourseAiTipsCache, buildCourseAiCacheKey } from '@/lib/aiClient';
import { classifyQualityTier, isGeminiByokKeyLike, readLocalByokGeminiKey, type QualityTier } from '@/lib/aiModelPolicy';
import { getUniversityId } from '@/lib/komanaviService';
import { fetchRemoteCourseExamSignals, getAggregatedCourseExamSignals, type CourseExamSignalAggregate } from '@/lib/myAiTutorService';
import { generateInlineStudentReviewSummary, type InlineReviewAiSummary } from '@/lib/reviewGuard';
import type { TimetableCourse } from '@/types/komanavi';
import type { TimetableChapterProps } from '../TimetableChapter';

export function useTimetableCourseDetailData(args: { props: TimetableChapterProps; activeCourse: TimetableCourse | null; detailTab: 'manage' | 'ai' | 'reviews'; localCourseTipsMap: Record<string, { tips: string[]; notice: string; qualityTier?: QualityTier; modelName?: string }>; setLocalCourseTipsMap: React.Dispatch<React.SetStateAction<Record<string, { tips: string[]; notice: string; qualityTier?: QualityTier; modelName?: string }>>>; examTipsRefreshing: boolean; setExamTipsRefreshing: React.Dispatch<React.SetStateAction<boolean>>; setExamTipsError: React.Dispatch<React.SetStateAction<{ code?: string; message: string } | null>>; setInlineReviewSummary: React.Dispatch<React.SetStateAction<InlineReviewAiSummary | null>>; setCollectiveSignal: React.Dispatch<React.SetStateAction<CourseExamSignalAggregate | null>>; clearingAll: boolean; setClearingAll: React.Dispatch<React.SetStateAction<boolean>>; courses: readonly TimetableCourse[]; setPendingConfirm: React.Dispatch<React.SetStateAction<{ title: string; message: string; confirmLabel: string; danger?: boolean; onConfirm: () => void } | null>>; setDetailCourseId: React.Dispatch<React.SetStateAction<string | null>>; setAddSlot: React.Dispatch<React.SetStateAction<{ day: number; period: number } | null>> }) {
  const { props, activeCourse, detailTab, localCourseTipsMap, setLocalCourseTipsMap, examTipsRefreshing, setExamTipsRefreshing, setExamTipsError, setInlineReviewSummary, setCollectiveSignal, clearingAll, setClearingAll, courses, setPendingConfirm, setDetailCourseId, setAddSlot } = args;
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
  }, [activeCourse?.id, setExamTipsError]);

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
    setCollectiveSignal,
    setInlineReviewSummary,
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

  return { linkedCatalog, activeCourseCacheKey, resolvedExamTips, resolvedTipsNotice, resolvedExamQualityTier, handleRefreshLinkedExamTips, getActiveByokKey, requestClearAllCourses };
}
