'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DAYS } from '@/data/constants';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import {
  USER_BYOK_EXCLUSIVE_TOOLS,
  generateAndPublishCourseTips,
  runUserByokExclusiveTool,
  type ByokExclusiveToolId,
} from '@/lib/aiClient';
import { ModalPortal } from '@/components/ModalPortal';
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
  onClose: () => void;
  onAddToTimetable: (course: Omit<TimetableCourse, 'id'>) => void;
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
  onClose,
  onAddToTimetable,
  onAddCourseReview,
  onUpdateCourseTips,
  onOpenLegalReport,
}: CourseSearchSheetProps) {
  const [query, setQuery] = useState(initialQuery);
  const [tagFilter, setTagFilter] = useState<string>('すべて');
  const [selectedCode, setSelectedCode] = useState<string | null>(initialCourseCode);
  const [lang, setLang] = useState<'jp' | 'en'>('jp');
  const [examTipsOpen, setExamTipsOpen] = useState(true);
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

  useEffect(() => {
    setSelectedCode(initialCourseCode);
  }, [initialCourseCode]);

  const ownUniCatalog = catalog.filter((c) => c.universityName === uni);
  const q = query.trim().toLowerCase();
  const filtered = ownUniCatalog.filter((c) => {
    const matchQ =
      !q ||
      c.title.toLowerCase().includes(q) ||
      c.professor.toLowerCase().includes(q) ||
      c.courseCode.toLowerCase().includes(q) ||
      c.tags.some((t) => t.toLowerCase().includes(q));
    const matchTag = tagFilter === 'すべて' || c.tags.includes(tagFilter);
    return matchQ && matchTag;
  });

  const activeCourse = selectedCode ? ownUniCatalog.find((c) => c.courseCode === selectedCode) ?? null : null;

  const handleRefreshAiSummary = useCallback(async (course: CourseCatalogItem, forceRefresh = false) => {
    setCrawling(true);
    setCrawlNotice(null);
    const result = await generateAndPublishCourseTips({
      courseId: course.id,
      forceRefresh,
      universityName: course.universityName || uni,
      courseTitle: course.title,
      professor: course.professor,
      evalBreakdown: course.evalBreakdown,
      userProvider: byokAiProvider,
      userApiKey: byokApiKey,
    });
    onUpdateCourseTips?.(course.courseCode, result.tips, result.attribution, {
      summaryJp: result.summaryJp,
      tags: result.tags,
      sampleReview: result.sampleReview,
    });
    setCrawlNotice(`${result.attribution}：全ユーザー向けガイドへ反映しました。`);
    setCrawling(false);
  }, [byokAiProvider, byokApiKey, onUpdateCourseTips, uni]);

  useEffect(() => {
    if (!activeCourse?.id || activeCourse.aiStudyTips.length > 0 || crawling) return;
    if (autoRequestedIdsRef.current.has(activeCourse.id)) return;
    autoRequestedIdsRef.current.add(activeCourse.id);
    void handleRefreshAiSummary(activeCourse, false);
  }, [activeCourse, crawling, handleRefreshAiSummary]);

  return (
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
                <p className="text-[10.5px] text-[#71717A] truncate">
                  {activeCourse
                    ? `${activeCourse.professor} · ${activeCourse.universityName}`
                    : '講義名・教授名で検索 · 多面評価＆AI試験対策'}
                </p>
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
                  {['すべて', '#テストなし', '#六法持込可', '#出席重視', '#楽単傾向'].map((tg) => (
                    <button
                      key={tg}
                      onClick={() => setTagFilter(tg)}
                      className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border shrink-0 transition ${
                        tagFilter === tg
                          ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                          : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#71717A]'
                      }`}
                    >
                      {tg}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] space-y-3">
            {!activeCourse ? (
              filtered.length === 0 ? (
                <div className="py-12 text-center text-[12px] text-[#71717A] bg-[#FAFAFA] rounded-2xl border border-[#E4E4E7]">
                  該当する講義・教授が見つかりませんでした
                </div>
              ) : (
                filtered.map((item) => (
                  <div
                    key={item.courseCode}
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
                          担当: <span className="font-semibold text-[#111111]">{item.professor}</span> · {item.room} · {item.credits}単位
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
                      <span className="text-[10.5px] font-bold text-[#111111] shrink-0">対策・評価 ›</span>
                    </div>
                  </div>
                ))
              )
            ) : (
              <div className="space-y-4">
                {/* Multi-Criteria Professor & Course Star Ratings + Year Credibility Badge */}
                <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11.5px] font-bold text-[#111111]">教授・講義 多面評価</span>
                    <span className="font-num text-[9.5px] px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] font-semibold">
                      {activeCourse.academicYear ?? '2026年度'}基準 · レビュー{activeCourse.userReviews.length}件 + AI要約 · {activeCourse.lastAiSyncedAt}
                    </span>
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

                {/* Collapsible Copyright-Safe AI Exam Prep (Toggleable like Recent/Favorite Boards) */}
                <div className="rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] overflow-hidden">
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setExamTipsOpen((v) => !v)}
                      className="flex items-center gap-1.5 min-w-0 text-left"
                    >
                      <span className="text-[11.5px] font-bold text-[#111111]">過去問傾向・AI試験対策</span>
                      <span className="font-num text-[9.5px] px-1.5 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#111111] font-semibold">
                        {activeCourse.aiStudyTips.length}項目
                      </span>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {examTipsOpen && (
                        <button
                          onClick={() => void handleRefreshAiSummary(activeCourse, false)}
                          disabled={crawling}
                          className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-semibold text-[#111111] hover:border-[#111111]"
                        >
                          {crawling ? '更新中...' : 'AI更新'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setExamTipsOpen((v) => !v)}
                        aria-label="過去問傾向・AI試験対策を開閉"
                        className="w-7 h-7 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[11px] font-bold text-[#71717A] smooth-tap"
                      >
                        {examTipsOpen ? '∧' : '∨'}
                      </button>
                    </div>
                  </div>
                  {examTipsOpen && (
                    <div className="px-3.5 pb-3.5 pt-2 border-t border-[#E4E4E7] space-y-2 anim-fade">
                      {activeCourse.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {activeCourse.tags.map((t) => (
                            <span key={t} className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[9.5px] font-semibold text-[#111111]">
                              {t}
                            </span>
                          ))}
                        </div>
                      )}
                      {crawling && activeCourse.aiStudyTips.length === 0 ? (
                        <div className="py-3 text-[11px] text-[#71717A]">
                          AI試験対策を生成中...
                        </div>
                      ) : (
                        <ul className="space-y-1.5 text-[11.5px] text-[#111111]/90 list-disc pl-4">
                          {activeCourse.aiStudyTips.map((tip, idx) => (
                            <li key={idx}>{tip}</li>
                          ))}
                        </ul>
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
                            className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[9.5px] font-semibold text-[#71717A] hover:text-[#EF4444] shrink-0"
                          >
                            誤情報申告
                          </button>
                        )}
                      </div>
                      {crawlNotice && <div className="text-[10px] font-medium text-[#111111]">{crawlNotice}</div>}
                    </div>
                  )}
                </div>

                {/* User-API-Exclusive Extended AI Content Panel */}
                <div className="p-3.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[11.5px] font-bold text-[#111111]">マイAPI専用AIツール</span>
                      <span
                        className={`font-num text-[9px] font-bold px-2 py-0.5 rounded-full border ${
                          byokApiKey.trim()
                            ? 'bg-[#10B981]/12 border-[#10B981]/40 text-[#065F46] komanavi-pastel-green'
                            : 'bg-[#F4F4F5] border-[#E4E4E7] text-[#71717A]'
                        }`}
                      >
                        {byokApiKey.trim() ? 'API連携済 · 全機能開放' : '🔒 マイAPI登録で開放'}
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
                                text: 'マイページ →「マイAI API 連携」からご自身のGemini / ChatGPT APIキーを登録すると、この専用コンテンツを無制限に生成できます。',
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
                  <div className="text-[11.5px] font-bold text-[#111111]">
                    在学生レビュー・過去問メモ · {activeCourse.userReviews.length}件
                  </div>
                  {activeCourse.userReviews.map((rev) => (
                    <div key={rev.id} className="p-3 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-[#71717A] font-num">
                        <span className="font-semibold text-[#111111]">{rev.authorLabel}</span>
                        <span>
                          総合★{rev.overall} · 楽単★{rev.easiness} · {rev.examFormat}
                        </span>
                      </div>
                      <p className="text-[12px] text-[#111111] leading-relaxed">{rev.comment}</p>
                    </div>
                  ))}

                  <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
                    <div className="text-[11px] font-bold text-[#111111]">授業評価・対策メモを投稿 · リアルタイム反映</div>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { label: '総合評価', val: revOverall, set: setRevOverall },
                        { label: '楽単度', val: revEasiness, set: setRevEasiness },
                        { label: '講義充実度', val: revFulfillment, set: setRevFulfillment },
                        { label: '課題の少なさ', val: revWorkload, set: setRevWorkload },
                      ].map((row) => (
                        <div key={row.label} className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5">
                          <div className="text-[9.5px] text-[#71717A]">{row.label}</div>
                          <div className="flex items-center gap-0.5 mt-0.5">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <button
                                key={star}
                                type="button"
                                onClick={() => row.set(star)}
                                className={`text-[13px] leading-none ${
                                  star <= row.val ? 'text-[#111111]' : 'text-[#D4D4D8]'
                                }`}
                              >
                                ★
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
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
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={revComment}
                        onChange={(e) => setRevComment(e.target.value)}
                        placeholder="出題傾向・教授の採点スタイルなど..."
                        className="flex-1 bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-3 py-1.5 text-[11.5px]"
                      />
                      <button
                        onClick={() => {
                          if (!revComment.trim()) return;
                          onAddCourseReview(activeCourse.courseCode, {
                            overall: revOverall,
                            easiness: revEasiness,
                            fulfillment: revFulfillment,
                            workload: revWorkload,
                            attendance: revAttendance,
                            examFormat: revExamFormat,
                            comment: revComment.trim(),
                          });
                          setRevComment('');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11px] font-bold shrink-0"
                      >
                        投稿
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {activeCourse && (
            <div className="p-4 border-t border-[#E4E4E7] bg-[#FFFFFF] shrink-0">
              <button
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
  );
}
