'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { COURSE_CATEGORIES, pickDistinctDayColor } from '@/data/constants';
import { INITIAL_COURSE_CATALOG, type CourseCatalogItem } from '@/data/courseCatalog';
import {
  SAMPLE_TIMETABLE_FILENAME,
  buildSampleTimetableImageDataUrl,
  extractTextFromPdfFile,
  extractTimetableFromDataUrl,
  extractTimetableFromImage,
  parseTimetableFromText,
  renderPdfFirstPageToDataUrl,
  toTimetableCoursePayload,
  type ParsedCourseDraft,
  type TimetableVisionPerf,
} from '@/lib/timetableParser';
import {
  loadPrioritizedCatalogForUniversity,
  matchExtractedSlotsToCatalog,
  type ExtractedTimetableSlot,
  type MatchedTimetableReviewItem,
  type TimetableMatchPerf,
} from '@/lib/timetableMatcher';
import { hapticLight, hapticSuccess } from '@/lib/haptics';
import { ModalPortal } from '@/components/ModalPortal';
import { AppIcon } from '@/components/AppIcon';
import { useSwipeToClose } from '@/lib/useSwipeToClose';
import type {
  ByokAiProvider,
  CourseCategory,
  PlanCode,
  TimetableCourse,
  UniversityName,
} from '@/types/komanavi';

const DAY_LABELS_WITH_SAT = ['月', '火', '水', '木', '金', '土'] as const;

interface TimetableImportModalProps {
  uni?: UniversityName;
  activePlan: PlanCode;
  byokAiProvider?: ByokAiProvider;
  byokApiKey?: string;
  tutorialActive?: boolean;
  courseCatalog?: CourseCatalogItem[];
  existingCourseCount?: number;
  onOpenCourseSearch?: (initialQuery?: string) => void;
  onClose: () => void;
  onApplyCourses: (
    courses: Omit<TimetableCourse, 'id'>[],
    matchedCatalogItems?: CourseCatalogItem[]
  ) => void;
}

const SAMPLE_PORTAL_TEXT = `月1 基礎マクロ経済学 / 伊藤 健二 / 1号館 101 / 2単位
火2 Academic Writing / M. Smith / 2号館 203 / 2単位
水3 データサイエンス基礎 / 佐々木 美咲 / 情報棟 A室 / 2単位
木2 民法総則Ⅰ / 高木 誠 / 3号館 302 / 2単位
金3 現代メディア社会論 / 渡辺 直樹 / 4号館 405 / 2単位`;

function draftsToExtractedSlots(drafts: ParsedCourseDraft[]): ExtractedTimetableSlot[] {
  return drafts.map((d) => ({
    day: d.day,
    period: d.period,
    spanPeriods: d.spanPeriods,
    rawTitle: d.name,
    rawProfessor: d.prof,
    rawRoom: d.room,
    rawCode: d.courseCode,
    credits: d.credits,
    confidence: d.confidence,
    category: d.category,
    colorIdx: d.colorIdx,
  }));
}

export function TimetableImportModal({
  uni = '立命館大学',
  activePlan,
  byokAiProvider = 'gemini',
  byokApiKey = '',
  tutorialActive = false,
  courseCatalog = INITIAL_COURSE_CATALOG,
  existingCourseCount = 0,
  onOpenCourseSearch,
  onClose,
  onApplyCourses,
}: TimetableImportModalProps) {
  const swipe = useSwipeToClose({ onClose });
  const [tab, setTab] = useState<'file' | 'text'>('file');
  const [rawText, setRawText] = useState('');
  const [samplePreviewUrl, setSamplePreviewUrl] = useState<string | null>(null);
  const [reviewItems, setReviewItems] = useState<MatchedTimetableReviewItem[]>([]);
  const [expandedAltId, setExpandedAltId] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [searchingItemId, setSearchingItemId] = useState<string | null>(null);
  const [inlineSearchQuery, setInlineSearchQuery] = useState('');
  const [catalogSourceLabel, setCatalogSourceLabel] = useState<string>('');
  const [activeUniCatalog, setActiveUniCatalog] = useState<CourseCatalogItem[]>(courseCatalog);
  const preloadPerfRef = React.useRef<{ catalog_load_ms: number; source_tier: string; course_count: number } | null>(null);
  const pipelinePerfRef = React.useRef<Record<string, string | number>>({});
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Preload prioritized R2 / IndexedDB local catalog (with Supabase fallback) on mount / uni change
  useEffect(() => {
    let cancelled = false;
    void loadPrioritizedCatalogForUniversity({
      universityName: uni,
      existingCatalog: courseCatalog,
    }).then((res) => {
      if (cancelled) return;
      if (res.catalog.length > 0) setActiveUniCatalog(res.catalog);
      if (res.perf) preloadPerfRef.current = res.perf;
      setCatalogSourceLabel(
        res.source === 'r2-indexeddb'
          ? 'R2ローカルシラバス連携'
          : res.source === 'supabase-courses'
            ? '公開シラバスDB連携'
            : '内蔵シラバス照合'
      );
    });
    return () => {
      cancelled = true;
    };
  }, [uni, courseCatalog]);

  const runMatchingPipeline = async (
    drafts: ParsedCourseDraft[],
    sourceNote: string,
    perfCtx?: { startedAtMs: number; visionPerf?: TimetableVisionPerf }
  ) => {
    if (drafts.length === 0) {
      setReviewItems([]);
      setStatusNote(sourceNote);
      if (perfCtx?.visionPerf) {
        console.log('[TIMETABLE_PERF] scan->empty');
        console.table([
          {
            ...perfCtx.visionPerf,
            catalog_load_ms: 0,
            prep_ms: 0,
            match_ms: 0,
            total_ms: Number((performance.now() - perfCtx.startedAtMs).toFixed(1)),
          },
        ]);
      }
      return;
    }
    const catStartMs = performance.now();
    let catalog = activeUniCatalog;
    let catSourceTier = preloadPerfRef.current?.source_tier ?? 'memory';
    let catLoadMs = 0;
    if (catalog.length === 0) {
      const res = await loadPrioritizedCatalogForUniversity({
        universityName: uni,
        existingCatalog: courseCatalog,
      });
      catalog = res.catalog;
      catLoadMs = res.perf?.catalog_load_ms ?? Number((performance.now() - catStartMs).toFixed(2));
      catSourceTier = res.perf?.source_tier ?? res.source;
      if (catalog.length > 0) setActiveUniCatalog(catalog);
      setCatalogSourceLabel(
        res.source === 'r2-indexeddb'
          ? 'R2ローカルシラバス連携'
          : res.source === 'supabase-courses'
            ? '公開シラバスDB連携'
            : '内蔵シラバス照合'
      );
    } else {
      catLoadMs = Number((performance.now() - catStartMs).toFixed(2));
    }

    const matchPerf: TimetableMatchPerf = { prep_ms: 0, match_ms: 0, catalog_count: catalog.length, slot_count: drafts.length };
    const matched = matchExtractedSlotsToCatalog(draftsToExtractedSlots(drafts), catalog, matchPerf);
    const uiRenderStart = performance.now();
    setReviewItems(matched);
    setExpandedAltId(null);
    setEditingItemId(null);
    setSearchingItemId(null);
    setStatusNote(sourceNote);

    const totalScanMs = perfCtx ? Number((performance.now() - perfCtx.startedAtMs).toFixed(1)) : 0;
    const vPerf = perfCtx?.visionPerf;
    const summaryRow = {
      preprocess_ms: vPerf?.preprocess_ms ?? 0,
      image_resolution: vPerf?.image_resolution ?? '-',
      image_kb: vPerf?.image_kb ?? 0,
      vision_api_ms: vPerf?.vision_api_ms ?? 0,
      model_used: vPerf?.model_used ?? '-',
      extracted_count: vPerf?.extracted_count ?? drafts.length,
      catalog_load_ms: catLoadMs,
      preload_ms: preloadPerfRef.current?.catalog_load_ms ?? 0,
      catalog_source: catSourceTier,
      catalog_count: catalog.length,
      prep_ms: matchPerf.prep_ms,
      match_ms: matchPerf.match_ms,
      review_state_ms: Number((performance.now() - uiRenderStart).toFixed(2)),
      scan_total_ms: totalScanMs,
    };
    pipelinePerfRef.current = summaryRow;
    console.log('[TIMETABLE_PERF] scan->review');
    console.table([summaryRow]);
  };

  const handleRunSampleImageDemo = async () => {
    const startedAtMs = performance.now();
    setBusy(true);
    setStatusNote(null);
    try {
      const imgUrl = buildSampleTimetableImageDataUrl(uni || '大学ポータル');
      setSamplePreviewUrl(imgUrl);
      const res = await extractTimetableFromDataUrl(imgUrl, SAMPLE_TIMETABLE_FILENAME);
      await runMatchingPipeline(
        res.courses,
        `チュートリアル用時間割から ${res.courses.length}科目を自動認識し、シラバスと照合しました。`,
        { startedAtMs, visionPerf: res.perf }
      );
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const startedAtMs = performance.now();
    setBusy(true);
    setSamplePreviewUrl(null);
    setStatusNote(null);

    try {
      const byokOpt = byokApiKey.trim() ? { provider: byokAiProvider, apiKey: byokApiKey } : undefined;
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        const text = await extractTextFromPdfFile(file).catch(() => '');
        const parsed = parseTimetableFromText(text);
        setRawText(text.slice(0, 1800));
        if (parsed.length > 0) {
          await runMatchingPipeline(parsed, `PDFから ${parsed.length}件の講義を抽出し照合しました。`, { startedAtMs });
        } else {
          const pageImg = await renderPdfFirstPageToDataUrl(file);
          const vis = await extractTimetableFromDataUrl(pageImg ?? '', file.name, byokOpt);
          if (vis.courses.length > 0) {
            await runMatchingPipeline(vis.courses, `PDF画像認識で ${vis.courses.length}件の講義を抽出しました。`, { startedAtMs, visionPerf: vis.perf });
          } else {
            setTab('text');
            setStatusNote(vis.error ?? 'PDFから講義を検出できませんでした。文字列貼付をお試しください。');
          }
        }
      } else {
        const res = await extractTimetableFromImage(file, byokOpt);
        await runMatchingPipeline(
          res.courses,
          res.courses.length > 0
            ? res.source === 'user-byok-vision'
              ? `あなたのVision AI (${byokAiProvider === 'gemini' ? 'Gemini' : 'OpenAI'}) で ${res.courses.length}件を解析し照合しました。`
              : `AI画像認識で ${res.courses.length}件の講義を抽出し照合しました。`
            : res.error ?? '講義を読み取れませんでした。',
          { startedAtMs, visionPerf: res.perf }
        );
      }
    } catch {
      setStatusNote('ファイル処理中にエラーが発生しました。別画像または文字列貼付をお試しください。');
    } finally {
      setBusy(false);
    }
  };

  const handleParseText = async () => {
    const startedAtMs = performance.now();
    const parsed = parseTimetableFromText(rawText);
    if (parsed.length === 0) {
      setStatusNote('曜日・時限（例: 月1 基礎マクロ経済学 / 1号館 101）を含む行が見つかりませんでした。');
      return;
    }
    await runMatchingPipeline(parsed, `${parsed.length}件の講義を抽出し、シラバスと照合しました。`, { startedAtMs });
  };

  const handleSelectCandidate = (itemId: string, cand: CourseCatalogItem) => {
    void hapticLight();
    setReviewItems((prev) =>
      prev.map((item) =>
        item.id !== itemId
          ? item
          : {
              ...item,
              status: 'matched',
              selectedCandidate: cand,
              editedName: cand.title,
              editedRoom:
                cand.room && cand.room !== '公開シラバス準拠' ? cand.room : item.editedRoom,
              editedProf:
                cand.professor && cand.professor !== '公開シラバス準拠'
                  ? cand.professor
                  : item.editedProf,
              editedCredits: cand.credits || item.editedCredits,
              editedCategory: cand.category || item.editedCategory,
              editedCourseCode: cand.courseCode,
              editedSyllabusUrl: cand.syllabusUrl,
            }
      )
    );
    setExpandedAltId(null);
  };

  const patchReviewItem = (itemId: string, patch: Partial<MatchedTimetableReviewItem>) => {
    setReviewItems((prev) =>
      prev.map((it) => (it.id === itemId ? { ...it, ...patch } : it))
    );
  };

  const summary = useMemo(() => {
    let matchedCount = 0;
    let confirmCount = 0;
    let unmatchedCount = 0;
    let includedCount = 0;
    for (const it of reviewItems) {
      if (!it.included) continue;
      includedCount += 1;
      if (it.status === 'matched') matchedCount += 1;
      else if (it.status === 'needs_confirmation') confirmCount += 1;
      else unmatchedCount += 1;
    }
    return { matchedCount, confirmCount, unmatchedCount, includedCount };
  }, [reviewItems]);

  // Prioritize needs_confirmation cards first, then unmatched, then matched
  const orderedReviewItems = useMemo(() => {
    const rank: Record<MatchedTimetableReviewItem['status'], number> = {
      needs_confirmation: 0,
      unmatched: 1,
      matched: 2,
    };
    return [...reviewItems].sort((a, b) => rank[a.status] - rank[b.status]);
  }, [reviewItems]);

  const inlineSearchResults = useMemo(() => {
    const q = inlineSearchQuery.trim().toLowerCase();
    if (!searchingItemId) return [];
    const pool = activeUniCatalog.length > 0 ? activeUniCatalog : courseCatalog;
    if (!q) return pool.slice(0, 6);
    return pool
      .filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          c.professor.toLowerCase().includes(q) ||
          c.courseCode.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [searchingItemId, inlineSearchQuery, activeUniCatalog, courseCatalog]);

  const handleConfirmReplaceTimetable = () => {
    const active = reviewItems.filter((it) => it.included && it.editedName.trim());
    if (active.length === 0) return;

    void hapticSuccess();
    const usedByDay: Record<number, number[]> = {};
    const matchedCatalogItems: CourseCatalogItem[] = [];
    const seenCatalogKeys = new Set<string>();
    const assigned = active.map((it) => {
      if (it.selectedCandidate) {
        const ck = `${it.selectedCandidate.courseCode}|${it.selectedCandidate.professor}`;
        if (!seenCatalogKeys.has(ck)) {
          seenCatalogKeys.add(ck);
          matchedCatalogItems.push(it.selectedCandidate);
        }
      }
      const extra = usedByDay[it.editedDay] ?? [];
      const colorIdx = pickDistinctDayColor([], it.editedDay, extra);
      usedByDay[it.editedDay] = [...extra, colorIdx];
      const basePayload = toTimetableCoursePayload({
        day: it.editedDay,
        period: it.editedPeriod,
        name: it.editedName.trim(),
        room: it.editedRoom.trim() || '未定',
        prof: it.editedProf.trim() || '担当教員',
        credits: Math.max(1, Math.min(6, Number(it.editedCredits) || 2)),
        category: it.editedCategory,
        colorIdx,
        courseCode: it.editedCourseCode,
      });
      return {
        ...basePayload,
        ...(it.editedCourseCode ? { courseCode: it.editedCourseCode } : {}),
        ...(it.editedSyllabusUrl ? { syllabusUrl: it.editedSyllabusUrl } : {}),
        examInfo: it.selectedCandidate?.examInfo ?? basePayload.examInfo,
      };
    });
    onApplyCourses(assigned, matchedCatalogItems);
  };

  return (
    <ModalPortal>
      <div className="absolute inset-0 z-50 flex items-end justify-center sm:p-4">
        <div onClick={onClose} className="absolute inset-0 bg-[#111111]/35 anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.sheetHandlers}
          className="relative w-full max-w-[430px] max-h-[88dvh] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 flex flex-col overflow-hidden anim-up"
        >
          <div
            {...swipe.handleHandlers}
            className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto -mt-1 mb-2.5 cursor-grab shrink-0"
          />
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#E4E4E7] shrink-0">
            <div>
              <h3 className="text-[15.5px] font-bold text-[#111111]">
                時間割 自動取り込み（Plan {activePlan}）
              </h3>
              <p className="text-[11px] text-[#71717A] mt-0.5">
                {uni} · スクショ・PDFから一括解析して公式シラバスと連携します
              </p>
            </div>
            <button
              onClick={onClose}
              className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px] shrink-0"
              aria-label="閉じる"
            >
              ✕
            </button>
          </div>

          <div className="flex gap-1.5 mt-3 shrink-0">
            <button
              type="button"
              onClick={() => setTab('file')}
              className={`flex-1 py-2 rounded-2xl text-[11.5px] font-bold border smooth-tap inline-flex items-center justify-center gap-1.5 ${
                tab === 'file'
                  ? 'bg-[#111111] text-[#FFFFFF] border-[#111111]'
                  : 'bg-[#FAFAFA] text-[#71717A] border-[#E4E4E7]'
              }`}
            >
              <AppIcon name="camera" className="w-3.5 h-3.5" />
              <span>画像・PDFをAI読取</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('text')}
              className={`flex-1 py-2 rounded-2xl text-[11.5px] font-bold border smooth-tap inline-flex items-center justify-center gap-1.5 ${
                tab === 'text'
                  ? 'bg-[#111111] text-[#FFFFFF] border-[#111111]'
                  : 'bg-[#FAFAFA] text-[#71717A] border-[#E4E4E7]'
              }`}
            >
              <AppIcon name="note" className="w-3.5 h-3.5" />
              <span>ポータル文字列を貼付</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto no-scrollbar py-3 space-y-3">
            {tab === 'file' ? (
              <div className="space-y-2.5">
                <label className="block p-4 rounded-2xl border border-dashed border-[#18181B]/30 bg-[#FAFAFA] hover:border-[#111111] cursor-pointer text-center space-y-1.5">
                  <div className="text-[12.5px] font-bold text-[#111111]">
                    {busy ? 'AI解析・シラバス照合中...' : '時間割スクショ・登録画面PDFを選択'}
                  </div>
                  <div className="text-[10.5px] text-[#71717A]">
                    JPG / PNG / PDF対応 · EXIF自動補正・最大1600px最適化 · 端末外に公開保存されません
                  </div>
                  <input
                    type="file"
                    accept=".pdf,image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={handleFileUpload}
                  />
                </label>

                {tutorialActive && (
                  <button
                    type="button"
                    data-tutorial-target="tutorial-import-sample-btn"
                    disabled={busy}
                    onClick={() => void handleRunSampleImageDemo()}
                    className="w-full py-2.5 px-3.5 rounded-2xl bg-[#FAFAFA] border border-[#111111]/25 hover:border-[#111111] text-[11.5px] font-bold text-[#111111] flex items-center justify-between gap-2 transition-colors smooth-tap"
                  >
                    <span className="inline-flex items-center gap-2 text-left">
                      <AppIcon name="sparkles" className="w-4 h-4 shrink-0" />
                      <span>チュートリアル：仮想の時間割を準備しました（試してみる）</span>
                    </span>
                    <span className="text-[10px] font-bold text-[#52525B] shrink-0">自動認識 ▶</span>
                  </button>
                )}

                {tutorialActive && samplePreviewUrl && (
                  <div className="rounded-2xl overflow-hidden border border-[#E4E4E7] bg-[#FAFAFA] p-2 space-y-1.5 anim-fade">
                    <div className="text-[10px] font-semibold text-[#71717A] px-1">
                      チュートリアル用 仮想時間割画像
                    </div>
                    <img
                      src={samplePreviewUrl}
                      alt="仮想時間割"
                      className="w-full h-auto rounded-xl border border-[#E4E4E7]"
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[#111111]">大学ポータルの履修一覧テキスト</span>
                  <button
                    type="button"
                    onClick={() => {
                      setRawText(SAMPLE_PORTAL_TEXT);
                      setStatusNote(null);
                    }}
                    className="text-[10.5px] font-bold text-[#111111] underline"
                  >
                    入力例をセット
                  </button>
                </div>
                <textarea
                  rows={5}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder="例：&#10;月1 基礎マクロ経済学 / 伊藤 健二 / 1号館 101 / 2単位&#10;火2 Academic Writing / M. Smith / 2号館 203"
                  className="w-full rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] p-3 text-[12px] text-[#111111] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111]"
                />
                <button
                  type="button"
                  onClick={() => void handleParseText()}
                  className="w-full py-2.5 rounded-2xl bg-[#F4F4F5] border border-[#E4E4E7] hover:border-[#111111] text-[12px] font-bold text-[#111111] smooth-tap"
                >
                  テキストを解析してシラバス照合する
                </button>
              </div>
            )}

            {statusNote && (
              <div className="px-3 py-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[11px] font-medium text-[#111111]">
                {statusNote}
              </div>
            )}

            {reviewItems.length > 0 && (
              <div className="space-y-2.5">
                {/* Summary Status Header */}
                <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-bold text-[#111111]">
                      認識結果レビュー（登録対象 {summary.includedCount}件）
                    </span>
                    {catalogSourceLabel && (
                      <span className="text-[9.5px] font-semibold text-[#71717A]">
                        {catalogSourceLabel}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                    <span className="px-2 py-0.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46]">
                      自動連携 {summary.matchedCount}件
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E]">
                      要確認 {summary.confirmCount}件
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#52525B]">
                      未一致 {summary.unmatchedCount}件
                    </span>
                  </div>
                </div>

                {/* Ordered Cards: Disambiguation Questions FIRST, then Unmatched, then Compact Matched */}
                {orderedReviewItems.map((it) => {
                  const dayLabel = DAY_LABELS_WITH_SAT[it.editedDay] ?? '月';
                  const showCandidates =
                    it.status === 'needs_confirmation' || expandedAltId === it.id;
                  const showInlineSearch = searchingItemId === it.id;
                  const showEditForm =
                    editingItemId === it.id || it.status === 'unmatched';
                  return (
                    <div
                      key={it.id}
                      className={`p-3 rounded-2xl border space-y-2 ${
                        !it.included
                          ? 'bg-[#FAFAFA] border-[#E4E4E7] opacity-60'
                          : it.status === 'needs_confirmation'
                            ? 'bg-[#FFFBEB]/65 border-[#F59E0B]/45'
                            : it.status === 'matched'
                              ? 'bg-[#FFFFFF] border-[#E4E4E7]'
                              : 'bg-[#FFFFFF] border-[#D4D4D8]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={it.included}
                            onChange={(e) => patchReviewItem(it.id, { included: e.target.checked })}
                            aria-label={`${it.editedName}を登録に含める`}
                            className="w-4 h-4 mt-0.5 accent-[#111111] shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-num text-[10.5px] font-bold text-[#111111]">
                                {dayLabel}曜{it.editedPeriod}限
                              </span>
                              {it.extracted.isSpanContinuation && (
                                <span className="text-[9.5px] font-semibold text-[#71717A]">
                                  （連続枠）
                                </span>
                              )}
                              <span
                                className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold shrink-0 ${
                                  it.status === 'matched'
                                    ? 'bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]'
                                    : it.status === 'needs_confirmation'
                                      ? 'bg-[#FEF3C7] text-[#92400E] border border-[#FCD34D]'
                                      : 'bg-[#F4F4F5] text-[#52525B] border border-[#E4E4E7]'
                                }`}
                              >
                                {it.status === 'matched'
                                  ? '自動連携 ✓'
                                  : it.status === 'needs_confirmation'
                                    ? '要確認'
                                    : '未一致'}
                              </span>
                            </div>
                            <div className="text-[12.5px] font-bold text-[#111111] truncate mt-0.5">
                              {it.editedName}
                            </div>
                            <div className="text-[10.5px] text-[#71717A] truncate">
                              {it.editedProf} · {it.editedRoom} · {it.editedCredits}単位
                              {it.editedCourseCode ? ` · ${it.editedCourseCode}` : ''}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                          {it.candidates.length > 0 && it.status !== 'needs_confirmation' && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedAltId((prev) => (prev === it.id ? null : it.id))
                              }
                              className="text-[10px] font-bold text-[#52525B] underline"
                            >
                              {showCandidates ? '閉じる' : '別候補'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (showInlineSearch) {
                                setSearchingItemId(null);
                              } else {
                                setSearchingItemId(it.id);
                                setInlineSearchQuery(it.editedName || it.extracted.rawTitle);
                              }
                            }}
                            className="text-[10px] font-bold text-[#111111] underline"
                          >
                            {showInlineSearch ? '検索閉じる' : 'シラバス検索'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setEditingItemId((prev) => (prev === it.id ? null : it.id))
                            }
                            className="text-[10px] font-bold text-[#52525B] underline"
                          >
                            {editingItemId === it.id ? '完了' : '編集'}
                          </button>
                        </div>
                      </div>

                      {/* 1-Tap Disambiguation Card for Same-Name / Ambiguous Candidates */}
                      {showCandidates && it.candidates.length > 0 && (
                        <div className="p-2.5 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-1.5">
                          <div className="text-[11px] font-bold text-[#111111]">
                            {dayLabel}曜{it.editedPeriod}限『{it.extracted.rawTitle}』の担当教員・クラスを選択してください
                          </div>
                          <div className="space-y-1">
                            {it.candidates.slice(0, 5).map((cand, cIdx) => {
                              const picked =
                                it.selectedCandidate?.courseCode === cand.course.courseCode &&
                                it.selectedCandidate?.professor === cand.course.professor;
                              return (
                                <button
                                  key={`${cand.course.courseCode}-${cIdx}`}
                                  type="button"
                                  onClick={() => handleSelectCandidate(it.id, cand.course)}
                                  className={`w-full px-2.5 py-2 rounded-xl border text-left transition-colors smooth-tap flex items-center justify-between gap-2 ${
                                    picked
                                      ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                                      : 'bg-[#FAFAFA] border-[#E4E4E7] hover:border-[#111111] text-[#111111]'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <div className="text-[11.5px] font-bold truncate">
                                      {cand.course.title}
                                    </div>
                                    <div
                                      className={`text-[10px] truncate ${
                                        picked ? 'text-[#E4E4E7]' : 'text-[#71717A]'
                                      }`}
                                    >
                                      担当: {cand.course.professor} · {cand.course.campus} · {cand.course.room} · {cand.course.credits}単位 ({cand.course.courseCode})
                                    </div>
                                  </div>
                                  <span
                                    className={`text-[9.5px] font-bold shrink-0 px-1.5 py-0.5 rounded-full ${
                                      picked
                                        ? 'bg-[#FFFFFF]/15 text-[#FFFFFF]'
                                        : 'bg-[#FFFFFF] border border-[#E4E4E7] text-[#52525B]'
                                    }`}
                                  >
                                    {picked ? '選択中 ✓' : `一致 ${Math.round(cand.score * 100)}%`}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Inline Quick Syllabus Search (links course without losing scan state) */}
                      {showInlineSearch && (
                        <div className="p-2.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <input
                              value={inlineSearchQuery}
                              onChange={(e) => setInlineSearchQuery(e.target.value)}
                              placeholder="講義名・教員名・科目コードで検索"
                              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#E4E4E7] text-[11.5px] focus:outline-none focus:border-[#111111]"
                            />
                            {onOpenCourseSearch && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onOpenCourseSearch(inlineSearchQuery || it.editedName);
                                }}
                                className="text-[10px] font-bold text-[#52525B] underline shrink-0"
                              >
                                詳細検索
                              </button>
                            )}
                          </div>
                          {inlineSearchResults.length === 0 ? (
                            <div className="text-[10.5px] text-[#71717A] py-1">
                              一致するシラバスが見つかりませんでした。下の編集欄でそのまま登録できます。
                            </div>
                          ) : (
                            <div className="space-y-1 max-h-[150px] overflow-y-auto no-scrollbar">
                              {inlineSearchResults.map((cand, sIdx) => (
                                <button
                                  key={`quick-${cand.courseCode}-${sIdx}`}
                                  type="button"
                                  onClick={() => {
                                    handleSelectCandidate(it.id, cand);
                                    setSearchingItemId(null);
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] text-left smooth-tap"
                                >
                                  <div className="text-[11px] font-bold text-[#111111] truncate">
                                    {cand.title}
                                  </div>
                                  <div className="text-[9.5px] text-[#71717A] truncate">
                                    {cand.professor} · {DAY_LABELS_WITH_SAT[cand.day] ?? '月'}{cand.period}限 · {cand.room} · {cand.credits}単位 ({cand.courseCode})
                                  </div>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Direct Inline Edit Grid (shown on toggle or for unmatched items) */}
                      {showEditForm && (
                        <div className="space-y-1.5 pt-1 border-t border-[#E4E4E7]">
                          <div className="flex items-center gap-1.5">
                            <input
                              value={it.editedName}
                              onChange={(e) => patchReviewItem(it.id, { editedName: e.target.value })}
                              placeholder="講義名"
                              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#FAFAFA] border border-[#E4E4E7] text-[12px] font-bold text-[#111111] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111]"
                            />
                            <select
                              value={it.editedDay}
                              onChange={(e) =>
                                patchReviewItem(it.id, { editedDay: Number(e.target.value) })
                              }
                              aria-label="曜日"
                              className="bg-[#F4F4F5] border border-[#E4E4E7] rounded-lg px-2 py-1.5 text-[11px] font-bold text-[#111111]"
                            >
                              {DAY_LABELS_WITH_SAT.map((d, di) => (
                                <option key={d} value={di}>
                                  {d}
                                </option>
                              ))}
                            </select>
                            <select
                              value={it.editedPeriod}
                              onChange={(e) =>
                                patchReviewItem(it.id, { editedPeriod: Number(e.target.value) })
                              }
                              aria-label="時限"
                              className="bg-[#F4F4F5] border border-[#E4E4E7] rounded-lg px-2 py-1.5 text-[11px] font-bold text-[#111111]"
                            >
                              {[1, 2, 3, 4, 5, 6].map((p) => (
                                <option key={p} value={p}>
                                  {p}限
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="grid grid-cols-3 gap-1.5 text-[10.5px]">
                            <input
                              value={it.editedProf}
                              onChange={(e) => patchReviewItem(it.id, { editedProf: e.target.value })}
                              placeholder="担当教員"
                              className="px-2 py-1.5 rounded-lg bg-[#FAFAFA] border border-[#E4E4E7] text-[#111111]"
                            />
                            <input
                              value={it.editedRoom}
                              onChange={(e) => patchReviewItem(it.id, { editedRoom: e.target.value })}
                              placeholder="教室"
                              className="px-2 py-1.5 rounded-lg bg-[#FAFAFA] border border-[#E4E4E7] text-[#111111]"
                            />
                            <select
                              value={it.editedCategory}
                              onChange={(e) =>
                                patchReviewItem(it.id, {
                                  editedCategory: e.target.value as CourseCategory,
                                })
                              }
                              aria-label="科目区分"
                              className="px-1.5 py-1.5 rounded-lg bg-[#FAFAFA] border border-[#E4E4E7] text-[#111111]"
                            >
                              {COURSE_CATEGORIES.map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {reviewItems.length > 0 && (
            <div className="pt-2.5 border-t border-[#E4E4E7] shrink-0 space-y-2">
              <div className="px-3 py-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[10.5px] text-[#52525B] leading-snug">
                登録確定すると現在の Plan {activePlan}（
                {existingCourseCount > 0 ? `既存 ${existingCourseCount}科目` : '現在の登録講義'}
                ）を削除し、上の {summary.includedCount}科目で一括更新します。他のプランには影響しません。
              </div>
              <button
                type="button"
                data-tutorial-target="tutorial-import-apply-btn"
                disabled={summary.includedCount === 0 || busy}
                onClick={handleConfirmReplaceTimetable}
                className="w-full py-3 rounded-2xl bg-[#111111] disabled:bg-[#E4E4E7] disabled:text-[#71717A] text-[#FFFFFF] text-[12.5px] font-bold smooth-tap"
              >
                現在の時間割を削除して新しい時間割を登録する（{summary.includedCount}件）
              </button>
            </div>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
