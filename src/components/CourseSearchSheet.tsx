'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DAYS } from '@/data/constants';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import {
  USER_BYOK_EXCLUSIVE_TOOLS,
  generateAndPublishCourseTips,
  runUserByokExclusiveTool,
  splitAiTipHeading,
  type ByokExclusiveToolId,
} from '@/lib/aiClient';
import { getUniversityId } from '@/lib/komanaviService';
import { getUniversityMeta } from '@/data/universities';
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
import { moderateCourseReview, STANDARD_REVIEW_MIN_CHARS } from '@/lib/reviewGuard';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { AllCourseReviewsModal, StarRatingPickerModal } from '@/components/CourseReviewsSheet';
import { ModalPortal } from '@/components/ModalPortal';
import { ProfessorProfileModal, buildProfessorAggregates } from '@/components/ProfessorProfileModal';
import { ReviewBoostBanner } from '@/components/ReviewBoostBanner';
import { ReviewWriteModal } from '@/components/ReviewWriteModal';
import { SyllabusFactCard } from '@/components/SyllabusFactCard';
import { useSwipeToClose } from '@/lib/useSwipeToClose';
import type { ByokAiProvider, PlanCode, TimetableCourse, UniversityName } from '@/types/komanavi';

interface CourseSearchSheetProps {
  uni: UniversityName;
  activePlan: PlanCode;
  initialQuery?: string;
  initialCourseCode?: string | null;
  catalog: CourseCatalogItem[];
  byokAiProvider?: ByokAiProvider;
  byokApiKey?: string;
  currentUserId?: string | null;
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
    extra?: { summaryJp?: string; tags?: string[]; sampleReview?: string }
  ) => void;
  onOpenLegalReport?: (target: string) => void;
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
  byokAiProvider = 'gemini',
  byokApiKey = '',
  currentUserId,
  onToast,
  onClose,
  onAddToTimetable,
  onOpenTimetableImport,
  onAddCourseReview,
  onDeleteCourseReview,
  onUpdateCourseTips,
  onOpenLegalReport,
}: CourseSearchSheetProps) {
  const [query, setQuery] = useState(initialQuery);
  const [tagFilter, setTagFilter] = useState<string>('すべて');
  const [v10Filter, setV10Filter] = useState<'none' | 'rakutan' | 'no_exam' | 'online'>('none');
  const [sortBy, setSortBy] = useState<'overall' | 'rakutan' | 'fulfillment' | 'reviews'>('overall');
  const [v10Courses, setV10Courses] = useState<V10CourseSearchResult[] | null>(null);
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
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);
  const swipe = useSwipeToClose({ onClose });

  const [revOverall, setRevOverall] = useState(5);
  const [revEasiness, setRevEasiness] = useState(4);
  const [revFulfillment, setRevFulfillment] = useState(5);
  const [revWorkload, setRevWorkload] = useState(4);
  const [revAttendance, setRevAttendance] = useState('毎回確認');
  const [revExamFormat, setRevExamFormat] = useState('筆記 · 持込可');
  const [revComment, setRevComment] = useState('');
  const [crawling, setCrawling] = useState(false);
  const [crawlNotice, setCrawlNotice] = useState<string | null>(null);
  const [byokToolRunning, setByokToolRunning] = useState<ByokExclusiveToolId | null>(null);
  const [byokToolOutput, setByokToolOutput] = useState<{ title: string; text: string; model?: string } | null>(null);
  const autoRequestedIdsRef = useRef<Set<string>>(new Set());
  const uniId = (getUniversityMeta(uni)?.id ?? '').toLowerCase();
  const showByodBanner = ['keio', 'tokai', 'omu'].includes(uniId);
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

  // v10 RPC fast search integration (`searchCoursesV10`)
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setV10Courses(null);
      return;
    }
    const client = supabase;
    let cancelled = false;
    const t = setTimeout(async () => {
      setV10Loading(true);
      try {
        const res = await searchCoursesV10(client, {
          universityId: getUniversityId(uni),
          keyword: query.trim() || undefined,
          noFinalExam: v10Filter === 'no_exam',
          onlineOnly: v10Filter === 'online',
          minRakutan: v10Filter === 'rakutan' ? 75 : 0,
          sortBy: v10Filter === 'rakutan' ? 'rakutan' : 'rating',
          limit: 40,
        });
        if (!cancelled) setV10Courses(res);
      } catch {
        if (!cancelled) setV10Courses(null);
      } finally {
        if (!cancelled) setV10Loading(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, uni, v10Filter]);

  const mergedCatalog = React.useMemo<CourseCatalogItem[]>(() => {
    const ownLocal = catalog.filter((c) => c.universityName === uni);
    if (!v10Courses || v10Courses.length === 0) return ownLocal;
    const byCode = new Map<string, CourseCatalogItem>();
    for (const c of ownLocal) byCode.set(c.courseCode, c);
    for (const v of v10Courses) {
      if (byCode.has(v.course_code)) continue;
      const autoTags: string[] = [];
      if (v.rakutan_score >= 75) autoTags.push('#楽単傾向');
      if (v.structured_tags?.has_final_exam === false) autoTags.push('#テストなし');
      if (v.structured_tags?.delivery_mode === 'オンライン') autoTags.push('#オンライン');
      if (v.structured_tags?.open_book_exam) autoTags.push('#六法持込可');
      byCode.set(v.course_code, {
        id: v.id,
        universityId: getUniversityId(uni),
        universityName: uni,
        campusName: v.campus_name ?? 'メイン',
        courseCode: v.course_code,
        day: v.day ?? 0,
        period: v.period ?? 1,
        campus: (v.campus_name as CourseCatalogItem['campus']) || '衣笠',
        title: v.title,
        room: v.room ?? '未定',
        professor: v.professor_name ?? '担当教員',
        credits: Number(v.credits) || 2,
        category: (v.category as CourseCatalogItem['category']) || '専門選択',
        evalBreakdown: v.eval_breakdown ?? '公開シラバス基準',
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
  }, [catalog, uni, v10Courses]);

  const ownUniCatalog = mergedCatalog;
  const q = query.trim().toLowerCase();
  const filtered = ownUniCatalog
    .filter((c) => {
      const matchQ =
        !q ||
        c.title.toLowerCase().includes(q) ||
        c.professor.toLowerCase().includes(q) ||
        c.courseCode.toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q));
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
  const matchingProfessors = q
    ? buildProfessorAggregates(ownUniCatalog, uni).filter((p) => p.professorName.toLowerCase().includes(q))
    : [];

  const activeCourse = selectedCode ? ownUniCatalog.find((c) => c.courseCode === selectedCode) ?? null : null;

  const handleRefreshAiSummary = useCallback(async (course: CourseCatalogItem, forceRefresh = false) => {
    setCrawling(true);
    setCrawlNotice(null);
    if (isSupabaseConfigured && supabase && course.id && /^[0-9a-f-]{36}$/i.test(course.id) && !byokApiKey.trim()) {
      try {
        const v10 = await getCourseAiTipsV10(supabase, course.id, forceRefresh);
        if (v10?.ok && Array.isArray(v10.aiStudyTips) && v10.aiStudyTips.length >= 8) {
          onUpdateCourseTips?.(course.courseCode, v10.aiStudyTips, '公式Gemini API · v10同期', {
            summaryJp: v10.summaryJp,
            tags: v10.tags,
            sampleReview: v10.sampleReview,
          });
          setCrawlNotice('公式Gemini API · v10同期：反映しました。');
          setCrawling(false);
          return;
        }
      } catch {
        // fallback to generateAndPublishCourseTips
      }
    }
    const result = await generateAndPublishCourseTips({
      courseId: course.id,
      universityId: course.universityId ?? getUniversityId(uni),
      courseCode: course.courseCode,
      forceRefresh,
      universityName: course.universityName || uni,
      courseTitle: course.title,
      professor: course.professor,
      evalBreakdown: course.evalBreakdown,
      examInfo: course.examInfo,
      attendancePolicy: course.attendancePolicy,
      tags: course.tags,
      summaryJp: course.summary.jp,
      userProvider: byokAiProvider,
      userApiKey: byokApiKey,
    });
    onUpdateCourseTips?.(course.courseCode, result.tips, result.attribution, {
      summaryJp: result.summaryJp,
      tags: result.tags,
      sampleReview: result.sampleReview,
    });
    setCrawlNotice(`${result.attribution}：反映しました。`);
    setCrawling(false);
  }, [byokAiProvider, byokApiKey, onUpdateCourseTips, uni]);

  useEffect(() => {
    if (!activeCourse || activeCourse.aiStudyTips.length >= 8 || crawling) return;
    const reqKey = `${activeCourse.courseCode}:${activeCourse.id ?? 'local'}`;
    if (autoRequestedIdsRef.current.has(reqKey)) return;
    autoRequestedIdsRef.current.add(reqKey);
    void handleRefreshAiSummary(activeCourse, false);
  }, [activeCourse, crawling, handleRefreshAiSummary]);

  return (
    <>
    <ModalPortal>
      <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
        <div onClick={onClose} className="absolute inset-0 bg-[#111111]/25 backdrop-blur-[1px]" />
        <div ref={swipe.sheetRef} {...swipe.sheetHandlers} className="relative w-full max-w-[430px] h-[90dvh] sm:h-[800px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] flex flex-col overflow-hidden anim-up will-change-transform">
          <div className="p-4 pb-3 border-b border-[#E4E4E7] shrink-0">
            <div className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-2.5" />
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[15.5px] font-bold text-[#111111] truncate">
                  {activeCourse ? activeCourse.title : '講義・教授検索 & 過去問対策'}
                </h3>
                {activeCourse ? (
                  <div className="text-[10.5px] text-[#71717A] flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setProfProfileName(activeCourse.professor)}
                      className="font-semibold text-[#111111] underline underline-offset-2 hover:opacity-75 smooth-tap"
                    >
                      {activeCourse.professor} ›
                    </button>
                    <span>· {activeCourse.universityName}</span>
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
                      className="font-num px-1.5 py-0.5 rounded bg-[#F4F4F5] border border-[#E4E4E7] text-[9.5px] font-bold text-[#111111]"
                    >
                      {activeCourse.courseCode} ⧉
                    </button>
                    <a
                      href={buildGoogleCalendarCourseUrl(activeCourse.universityName || uni, {
                        day: activeCourse.day,
                        period: activeCourse.period,
                        name: activeCourse.title,
                        room: activeCourse.room,
                        prof: activeCourse.professor,
                        examInfo: activeCourse.examInfo,
                      })}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2 py-0.5 rounded bg-[#FAFAFA] border border-[#E4E4E7] text-[9.5px] font-semibold text-[#111111] hover:border-[#111111]"
                    >
                      📅 カレンダー登録
                    </a>
                  </div>
                ) : (
                  <p className="text-[10.5px] text-[#71717A] truncate">
                    講義名・教授名で検索 · 講義評価・教授プロフィール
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
                    className="px-2.5 py-1 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[10.5px] font-semibold text-[#111111]"
                  >
                    一覧へ
                  </button>
                )}
                <button onClick={onClose} className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]">
                  ✕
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
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {([
                    { id: 'none' as const, label: 'すべて' },
                    { id: 'rakutan' as const, label: '✨ 楽単順' },
                    { id: 'no_exam' as const, label: '📝 試験なし' },
                    { id: 'online' as const, label: '💻 オンライン' },
                  ]).map((vf) => (
                    <button
                      key={vf.id}
                      type="button"
                      onClick={() => setV10Filter(vf.id)}
                      className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border shrink-0 transition ${
                        v10Filter === vf.id
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#111111]'
                      }`}
                    >
                      {vf.label}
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
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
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

          <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] space-y-3">
            {!activeCourse && showByodBanner && (
              <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[12px] font-bold text-[#111111]">
                      📷 時間割スクショ自動登録(OCR) / 授業手動登録
                    </div>
                    <p className="text-[10.5px] text-[#71717A] leading-relaxed mt-0.5">
                      {uni}は認証付きポータル保護対象のため、公開カタログ検索とあわせて時間割スクショのAI自動読み取り・手動授業登録をご利用いただけます。
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {onOpenTimetableImport && (
                    <button
                      type="button"
                      onClick={onOpenTimetableImport}
                      className="px-3 py-1.5 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11px] font-bold smooth-tap"
                    >
                      📷 時間割スクショ自動登録(OCR)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setManualOpen((v) => !v)}
                    className="px-3 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] text-[11px] font-bold hover:border-[#111111] transition smooth-tap"
                  >
                    ✏️ {manualOpen ? '手動登録を閉じる' : '授業手動登録'}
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
              filtered.length === 0 && matchingProfessors.length === 0 ? (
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
                              <span className="px-2 py-0.5 rounded-full bg-[#111111] text-[#FFFFFF] text-[9px] font-bold">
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

                  {filtered.map((item, idx) => (
                    <div
                      key={item.courseCode}
                      data-tutorial-target={idx === 0 ? 'tutorial-course-card' : undefined}
                      onClick={() => setSelectedCode(item.courseCode)}
                      className="p-3.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] cursor-pointer hover:bg-[#FAFAFA] transition space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-num text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111]">
                              {item.universityName} · {DAYS[item.day] ?? '月'}{item.period}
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
                            · {item.room} · {item.credits}単位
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
                            <span key={t} className="px-2 py-0.5 rounded-full bg-[#FAFAFA] border border-[#E4E4E7] text-[9.5px] text-[#71717A]">
                              {t}
                            </span>
                          ))}
                        </div>
                        <span className="text-[10.5px] font-bold text-[#111111] shrink-0">講義評価・対策 ›</span>
                      </div>
                    </div>
                  ))}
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

                {/* Copyright-Safe AI Exam Prep (Always shows 1-4; Expandable 5-8 via もっと見る) */}
                <div className="rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] overflow-hidden">
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0 text-left">
                      <span className="text-[11.5px] font-bold text-[#111111] whitespace-nowrap">過去問傾向・AI試験対策</span>
                      <span className="font-num text-[9.5px] px-1.5 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] font-semibold whitespace-nowrap shrink-0">
                        {activeCourse.aiStudyTips.length}項目
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRefreshAiSummary(activeCourse, true)}
                      disabled={crawling}
                      className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-semibold text-[#111111] hover:border-[#111111] disabled:opacity-50 whitespace-nowrap shrink-0 smooth-tap"
                    >
                      {crawling ? '生成中...' : '↻ 再生成'}
                    </button>
                  </div>
                  <div className="px-3.5 pb-3.5 pt-2 border-t border-[#E4E4E7] space-y-2">
                    {activeCourse.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {activeCourse.tags.map((t) => (
                          <span key={t} className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[9.5px] font-semibold text-[#111111]">
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                    {crawling && activeCourse.aiStudyTips.length < 8 ? (
                      <div className="py-3 text-[11px] text-[#71717A]">
                        8項目のAI試験対策を生成中...
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {(examTipsShowAll
                          ? activeCourse.aiStudyTips
                          : activeCourse.aiStudyTips.slice(0, 4)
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
                        {activeCourse.aiStudyTips.length > 4 && (
                          <button
                            type="button"
                            onClick={() => setExamTipsShowAll((v) => !v)}
                            className="w-full py-2 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] text-[10.5px] font-bold text-[#111111] hover:border-[#111111] smooth-tap"
                          >
                            {examTipsShowAll
                              ? '5〜8項目を折りたたむ ∧'
                              : `もっと見る（残り${activeCourse.aiStudyTips.length - 4}項目） ∨`}
                          </button>
                        )}
                      </div>
                    )}
                    <div className="pt-2 border-t border-[#E4E4E7] flex items-center justify-between gap-2">
                      <div className="text-[9.5px] text-[#71717A] flex items-center gap-1.5 min-w-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] shrink-0" />
                        <span className="truncate">{activeCourse.copyrightSafeNotice}</span>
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

                <SyllabusFactCard
                  evalBreakdown={activeCourse.evalBreakdown}
                  examInfo={activeCourse.examInfo}
                  attendancePolicy={activeCourse.attendancePolicy}
                  tags={activeCourse.tags}
                  academicYear={activeCourse.academicYear}
                  reviewCount={activeCourse.userReviews.length}
                  onStartReview={() => setReviewModalOpen(true)}
                />

                {/* User-API-Exclusive Extended AI Content Panel */}
                <div className="p-3.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[11.5px] font-bold text-[#111111]">マイAPI専用AIツール</span>
                      <span
                        className={`font-num text-[9px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap shrink-0 ${
                          byokApiKey.trim()
                            ? 'bg-[#10B981]/12 border-[#10B981]/40 text-[#065F46] komanavi-pastel-green'
                            : 'bg-[#F4F4F5] border-[#E4E4E7] text-[#71717A]'
                        }`}
                      >
                        {byokApiKey.trim() ? '個人API連携済' : '個人API未連携'}
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {USER_BYOK_EXCLUSIVE_TOOLS.map((tool) => {
                      const unlocked = Boolean(byokApiKey.trim());
                      const running = byokToolRunning === tool.id;
                      return (
                        <button
                          key={tool.id}
                          type="button"
                          disabled={byokToolRunning !== null}
                          onClick={async () => {
                            if (!unlocked) {
                              setByokToolOutput({
                                title: tool.label,
                                text: 'マイページ →「マイAI API 連携」からご自身のGeminiまたはChatGPT APIキーを登録すると利用できます。',
                              });
                              return;
                            }
                            setByokToolRunning(tool.id);
                            const res = await runUserByokExclusiveTool({
                              toolId: tool.id,
                              provider: byokAiProvider,
                              apiKey: byokApiKey,
                              universityName: activeCourse.universityName || uni,
                              courseTitle: activeCourse.title,
                              professor: activeCourse.professor,
                              evalBreakdown: activeCourse.evalBreakdown,
                              examInfo: activeCourse.examInfo,
                              summaryJp: activeCourse.summary.jp,
                            });
                            setByokToolRunning(null);
                            if (res.ok && res.text) {
                              setByokToolOutput({ title: tool.label, text: res.text, model: res.modelUsed });
                            } else {
                              setByokToolOutput({
                                title: tool.label,
                                text: res.error ?? '生成に失敗しました。APIキーをご確認ください。',
                              });
                            }
                          }}
                          className={`p-2.5 rounded-xl border text-left transition smooth-tap ${
                            unlocked
                              ? 'bg-[#FAFAFA] border-[#E4E4E7] hover:border-[#111111]'
                              : 'bg-[#F4F4F5]/70 border-[#E4E4E7] opacity-75'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-bold text-[#111111] truncate">
                              {tool.icon} {tool.label}
                            </span>
                            {!unlocked && <span className="text-[9.5px] shrink-0">🔒</span>}
                          </div>
                          <div className="text-[9.5px] text-[#71717A] mt-0.5 line-clamp-2">
                            {running ? '生成中...' : tool.shortDesc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  {byokToolOutput && (
                    <div className="p-3 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5 anim-fade">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[#111111]">{byokToolOutput.title}</span>
                        <button
                          type="button"
                          onClick={() => setByokToolOutput(null)}
                          className="text-[10px] font-semibold text-[#71717A]"
                        >
                          ✕
                        </button>
                      </div>
                      {byokToolOutput.model && (
                        <div className="font-num text-[9px] text-[#10B981] font-semibold">
                          生成エンジン: {byokToolOutput.model}（ユーザーAPI）
                        </div>
                      )}
                      <div className="text-[11px] text-[#111111]/90 whitespace-pre-line leading-[1.68]">
                        {byokToolOutput.text}
                      </div>
                    </div>
                  )}
                </div>

                {/* Reviews + Multi-Criteria Rating Form */}
                <div className="space-y-2">
                  <ReviewBoostBanner status={proStatus} onOpenWrite={() => setReviewModalOpen(true)} />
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
                  onAddToTimetable({
                    day: activeCourse.day,
                    period: activeCourse.period,
                    name: activeCourse.title,
                    room: activeCourse.room,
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
                Plan {activePlan} · {DAYS[activeCourse.day] ?? '月'}{activeCourse.period}限 に追加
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
