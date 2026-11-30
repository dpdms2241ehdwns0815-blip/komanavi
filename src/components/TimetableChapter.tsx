'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  COURSE_CATEGORIES,
  DAYS,
  GPA_SCALES,
  PERIODS,
  TT_COLORS,
  TT_COLORS_DARK,
  getGradePoints,
  pickDistinctDayColor,
} from '@/data/constants';
import { findCatalogEntryForCourse, type CourseCatalogItem } from '@/data/courseCatalog';
import { RITSUMEI_SYLLABUS, type SyllabusCourseEntry } from '@/data/syllabus';
import { getUniversityMeta } from '@/data/universities';
import { generateWithPreferredAi } from '@/lib/aiClient';
import { exportTimetableIcs } from '@/lib/native';
import { ContextualTipBanner } from '@/components/ContextualTipBanner';
import { GpaSimulatorModal } from '@/components/GpaSimulatorModal';
import { ModalPortal } from '@/components/ModalPortal';
import { TimetableImportModal } from '@/components/TimetableImportModal';
import type {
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
  adFreeContributor: boolean;
  themeMode?: ThemeMode;
  byokAiProvider?: ByokAiProvider;
  byokGeminiKey?: string;
  doodleIdx?: number;
  customPhotoUrl?: string | null;
  showDelayedTip?: boolean;
  onDismissTip?: () => void;
  onSelectPlan: (p: PlanCode) => void;
  onImportCourses: (courses: Omit<TimetableCourse, 'id'>[]) => void;
  onUpdateCourse: (courseId: string, patch: Partial<TimetableCourse>) => void;
  onAddReview: (courseId: string, text: string) => void;
  onDeleteCourse: (courseId: string) => void;
  onAddCourse: (course: Omit<TimetableCourse, 'id'>) => void;
  onUpdateGraduationSettings: (patch: Partial<GraduationSettings>) => void;
  onOpenCourseSearch: (initialQuery?: string, courseCode?: string | null) => void;
  onPublishCourseAiTip?: (courseCode: string, tipText: string, attribution: string) => void;
  onOpenLegalReport?: (target: string) => void;
  onToast?: (msg: string) => void;
}

const FRIEND_TIMETABLE_PRESETS = [
  { id: 'haruka', name: 'はるか · 法学', busyKeys: ['0-1', '0-2', '1-1', '2-1', '2-4', '3-1', '4-2'] },
  { id: 'kenji', name: 'けんじ · 経営', busyKeys: ['0-2', '0-3', '1-2', '1-4', '2-2', '3-2', '4-1', '4-3'] },
] as const;

export function TimetableChapter(props: TimetableChapterProps) {
  const [examMode, setExamMode] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [gpaModalOpen, setGpaModalOpen] = useState(false);
  const [draftCompareOpen, setDraftCompareOpen] = useState(false);
  const [selectedFriendPreset, setSelectedFriendPreset] = useState<string>('haruka');
  const [detailCourseId, setDetailCourseId] = useState<string | null>(null);
  const [reviewInput, setReviewInput] = useState('');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiOutput, setAiOutput] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [addSlot, setAddSlot] = useState<{ day: number; period: number } | null>(null);
  const [addMode, setAddMode] = useState<'syllabus' | 'manual'>('syllabus');
  const [summaryLang, setSummaryLang] = useState<'jp' | 'en'>('jp');
  const [examTipsOpen, setExamTipsOpen] = useState(true);
  const [newName, setNewName] = useState('');
  const [newRoom, setNewRoom] = useState('');
  const [newProf, setNewProf] = useState('');
  const [newCredits, setNewCredits] = useState(2);
  const [newColorIdx, setNewColorIdx] = useState(0);

  const [shareOpen, setShareOpen] = useState(false);
  const [shareCanvasEl, setShareCanvasEl] = useState<HTMLCanvasElement | null>(null);

  const courses = props.plans[props.activePlan] ?? [];
  const palette = props.themeMode === 'dark' ? TT_COLORS_DARK : TT_COLORS;
  const scaleSpec = GPA_SCALES[props.graduationSettings.gpaScale];
  const totalCredits = courses.reduce((sum, c) => sum + (Number(c.credits) || 2), 0);
  let gpaCreditDenom = 0;
  let weightedSum = 0;
  for (const c of courses) {
    const cr = Number(c.credits) || 2;
    const pts = getGradePoints(c.grade, props.graduationSettings.gpaScale, c.passFail);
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

  // Compute Shared Free Periods for #5 Draft Comparison
  const commonFreeSlots = useMemo(() => {
    const myBusy = new Set(courses.map((c) => `${c.day}-${c.period}`));
    const friend = FRIEND_TIMETABLE_PRESETS.find((f) => f.id === selectedFriendPreset) ?? FRIEND_TIMETABLE_PRESETS[0];
    const friendBusy = new Set<string>(friend.busyKeys);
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
  }, [courses, selectedFriendPreset]);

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

  const buildStructuredPromptForCourse = (modeLabel: string): string => {
    if (!activeCourse) return '';
    const evalInfo = linkedCatalog?.evalBreakdown ?? activeCourse.examInfo;
    const tips = linkedCatalog?.aiStudyTips.join(' / ') ?? activeCourse.reviews.join(' / ');
    return [
      `あなたは${props.uni}の成績A+攻略に強い大学生メンターです。`,
      `以下の講義情報をもとに「${modeLabel}」を作成してください。`,
      `- 科目: ${activeCourse.name} · ${activeCourse.prof}`,
      `- 評価・試験形式: ${evalInfo}`,
      `- 現在の欠席状況: ${activeCourse.absences}/4回 · 目標評価: ${activeCourse.grade}`,
      `- シラバス・在学生知見: ${tips || '標準シラバス基準'}`,
      `出力条件: 1) 最優先アクション 2) 配点に沿った時間配分 3) 落単回避チェックリスト`,
    ].join('\n');
  };

  const handleCopyOneTapPrompt = async () => {
    if (!activeCourse) return;
    const prompt = buildStructuredPromptForCourse('テスト・レポート完全対策プラン');
    try {
      await navigator.clipboard.writeText(prompt);
      props.onToast?.('ChatGPT / Gemini用プロンプトをコピーしました · 0円利用可');
    } catch {
      setAiOutput(`【1タップ複製用プロンプト · コピーしてChatGPT/Geminiへ】\n${prompt}`);
    }
  };

  const runHybridAiTutor = async (mode: 'report' | 'pass_plan' | 'summary' | 'weekly' | 'ask') => {
    if (!activeCourse) return;
    const modeTitle =
      mode === 'report'
        ? '今週のレポート構成アウトライン'
        : mode === 'pass_plan'
          ? 'F回避・出席&試験戦略プラン'
          : mode === 'summary'
            ? 'AI要点整理・過去問対策'
            : mode === 'weekly'
              ? '週間時間割・CAP負荷バランス診断'
              : aiPrompt.trim();
    if (mode === 'ask' && !modeTitle) return;

    const provider: ByokAiProvider = props.byokAiProvider ?? 'gemini';
    const byokKey =
      props.byokGeminiKey?.trim() ||
      (typeof window !== 'undefined' ? localStorage.getItem('komanavi_byok_api_key')?.trim() ?? '' : '');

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
      systemPrompt: `${props.uni}の成績A+攻略・履修管理に詳しい大学生メンターとして、見やすい改行・箇条書きで簡潔に回答してください。`,
      userPrompt,
    });
    setAiLoading(false);
    if (res.ok && res.text) {
      setAiOutput(`【${res.attributionLabel}】\n${res.text}`);
      if (mode === 'ask') setAiPrompt('');
      return;
    }

    // Zero-cost deterministic structured tutor synthesis
    if (mode === 'report') {
      setAiOutput(
        `【レポート構成案 · ${activeCourse.name}】\n1. 序論: 「${linkedCatalog?.summary.jp?.slice(0, 45) ?? activeCourse.name}」の中心命題を定義\n2. 本論①: 評価基準 ${linkedCatalog?.evalBreakdown ?? activeCourse.examInfo} に沿う一次資料2点の対比\n3. 結論: 講義キーワードを引用した総括`
      );
    } else if (mode === 'pass_plan') {
      const safeLeft = Math.max(0, 4 - activeCourse.absences);
      setAiOutput(
        `【F回避・単位防衛プラン】\n・残り欠席許容: あと ${safeLeft}回 · 現在 ${activeCourse.absences}/4回\n・最優先配点: ${linkedCatalog?.evalBreakdown ?? activeCourse.examInfo}\n・戦略: ${
          linkedCatalog?.aiStudyTips[0] ?? 'レジュメ章末キーワードと締切課題の期限内提出を最優先してください。'
        }`
      );
    } else if (mode === 'weekly') {
      const byDayCount = DAYS.map((d, di) => `${d}:${courses.filter((c) => c.day === di).length}コマ`).join(' / ');
      setAiOutput(
        `【週間履修バランス診断 · Plan ${props.activePlan}】\n・履修負荷: ${totalCredits}/${props.graduationSettings.capLimit}単位 · 試算GPA ${gpa}\n・曜日分布: ${byDayCount}\n・提案: マイページから Gemini / ChatGPT APIキーを連携すると全科目の試験日程重複まで自動分析できます。`
      );
    } else if (mode === 'summary') {
      const tip = linkedCatalog
        ? `${linkedCatalog.summary.jp}\n評価: ${linkedCatalog.evalBreakdown}\n・${linkedCatalog.aiStudyTips.join('\n・')}`
        : `${activeCourse.name} · ${activeCourse.prof} の試験形式は「${activeCourse.examInfo}」です。`;
      setAiOutput(`【AI要点整理】\n${tip}`);
    } else {
      const q = aiPrompt.trim();
      const contextTip = linkedCatalog?.aiStudyTips[0] ?? `${activeCourse.examInfo} に沿った対策を優先してください。`;
      setAiOutput(`【ローカル補助回答】「${q}」:\n${activeCourse.name} · ${activeCourse.prof} では、${contextTip}`);
      setAiPrompt('');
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
            onClick={() => setExamMode(!examMode)}
            className={`px-2.5 py-1.5 rounded-full border text-[10.5px] font-semibold whitespace-nowrap shrink-0 smooth-tap ${
              examMode ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]' : 'bg-[#FFFFFF] border-[#E4E4E7] text-[#71717A]'
            }`}
          >
            試験
          </button>
          <button
            type="button"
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
                  return (
                    <button
                      key={dayLabel}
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
                            {c.absences >= 3 && (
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

        {!props.adFreeContributor && (
          <div className="mt-3 p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-[#111111] truncate">春学期 教科書・ポケット六法 学内買取キャンペーン</div>
              <div className="text-[10px] text-[#71717A] truncate">キャンパス周辺ピックアップ対応</div>
            </div>
            <span className="font-num text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#FFFFFF] border border-[#E4E4E7] text-[#71717A] shrink-0">
              PR
            </span>
          </div>
        )}
      </div>

      {/* Friend Timetable Draft Share & Common Free-Period Compare Modal (#5) */}
      {draftCompareOpen && (
        <ModalPortal>
          <div className="absolute inset-0 z-40 flex items-end justify-center sm:p-4">
            <div onClick={() => setDraftCompareOpen(false)} className="absolute inset-0 bg-[#111111]/25 backdrop-blur-[1px]" />
            <div className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 anim-up space-y-3.5">
              <div className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto" />
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-[15px] font-bold text-[#111111]">履修ドラフト共有 · 共通空きコマ比較</h3>
                  
                </div>
                <button onClick={() => setDraftCompareOpen(false)} className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px]">
                  ✕
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                {FRIEND_TIMETABLE_PRESETS.map((fr) => (
                  <button
                    key={fr.id}
                    type="button"
                    onClick={() => setSelectedFriendPreset(fr.id)}
                    className={`flex-1 py-2 px-3 rounded-2xl border text-[11px] font-bold smooth-tap ${
                      selectedFriendPreset === fr.id
                        ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                        : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#111111]'
                    }`}
                  >
                    {fr.name}
                  </button>
                ))}
              </div>
              <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-[#111111]">共通空きコマ一覧</span>
                  <span className="font-num font-bold text-[#10B981]">{commonFreeSlots.length}コマ合致</span>
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-[160px] overflow-y-auto no-scrollbar">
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
            <div className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 anim-up">
              <div className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-3" />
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
          <div className="relative w-full max-w-[430px] max-h-[88dvh] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] flex flex-col overflow-hidden anim-up">
            {/* Fixed Top Header (shrink-0) */}
            <div className="shrink-0 px-5 pt-3 pb-3 border-b border-[#E4E4E7] bg-[#FFFFFF]">
              <div className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-2.5" />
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
                    <span>
                      {activeCourse.room} · {activeCourse.prof}
                    </span>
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
                  </div>
                </div>
                <button
                  onClick={() => setDetailCourseId(null)}
                  className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px] whitespace-nowrap shrink-0"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Scrollable Body (flex-1 min-h-0 overflow-y-auto pt-3) */}
            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 pt-3 pb-4">
            <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-bold text-[#111111]">目標成績 · {scaleSpec.label}反映</span>
                <span className="font-num text-[11px] font-bold text-[#111111]">現在: {activeCourse.grade}</span>
              </div>
              <div className="grid grid-cols-6 gap-1">
                {scaleSpec.grades.map((g) => {
                  const active = activeCourse.grade === g.label;
                  return (
                    <button
                      key={g.label}
                      onClick={() =>
                        props.onUpdateCourse(activeCourse.id, {
                          grade: g.label as GradeLabel,
                          passFail: g.pts === null,
                        })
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
              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#E4E4E7]">
                <span className="text-[10.5px] font-semibold text-[#71717A]">科目区分</span>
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

            <div className="mt-3 p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between">
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[12px] font-bold text-[#111111]">欠席カウンター</span>
                  {activeCourse.absences >= 3 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#EF4444]/10 text-[#EF4444] text-[9.5px] font-bold">落単注意</span>
                  )}
                </div>
                <div className="text-[10.5px] text-[#71717A] mt-0.5">5回で自動F</div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => props.onUpdateCourse(activeCourse.id, { absences: Math.max(0, activeCourse.absences - 1) })}
                  className="w-8 h-8 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] font-bold text-[14px] text-[#111111]"
                >
                  −
                </button>
                <span className={`font-num text-[13px] font-bold min-w-[44px] text-center ${activeCourse.absences >= 3 ? 'text-[#EF4444]' : 'text-[#111111]'}`}>
                  {activeCourse.absences} / 4回
                </span>
                <button
                  onClick={() => props.onUpdateCourse(activeCourse.id, { absences: Math.min(5, activeCourse.absences + 1) })}
                  className="w-8 h-8 rounded-full bg-[#111111] text-[#FFFFFF] font-bold text-[14px]"
                >
                  ＋
                </button>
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
                  <div className="text-[12px] font-bold text-[#111111]">教授評価・過去問対策</div>
                  <div className="font-num text-[10px] text-[#71717A] truncate">
                    {linkedCatalog
                      ? `${linkedCatalog.academicYear ?? '2026年度'}基準 · レビュー${linkedCatalog.userReviews.length}件 + AI要約`
                      : `試験: ${activeCourse.examInfo}`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const name = activeCourse.name;
                    const code = linkedCatalog?.courseCode ?? null;
                    setDetailCourseId(null);
                    props.onOpenCourseSearch(name, code);
                  }}
                  className="px-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold whitespace-nowrap shrink-0 smooth-tap"
                >
                  教授評価・詳細 ›
                </button>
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
                  <div className="rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] overflow-hidden">
                    <div className="px-2.5 py-2 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setExamTipsOpen((v) => !v)}
                        className="text-[10.5px] font-bold text-[#111111] text-left"
                      >
                        過去問傾向・AI試験対策
                      </button>
                      <div className="flex items-center gap-1.5">
                        {examTipsOpen && props.onOpenLegalReport && (
                          <button
                            type="button"
                            onClick={() => {
                              const tgt = `${linkedCatalog.courseCode} ${activeCourse.name}`;
                              setDetailCourseId(null);
                              props.onOpenLegalReport?.(tgt);
                            }}
                            className="text-[9.5px] font-semibold text-[#71717A] hover:text-[#EF4444] underline"
                          >
                            誤情報申告
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setExamTipsOpen((v) => !v)}
                          aria-label="過去問傾向を開閉"
                          className="w-6 h-6 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-bold text-[#71717A] smooth-tap"
                        >
                          {examTipsOpen ? '∧' : '∨'}
                        </button>
                      </div>
                    </div>
                    {examTipsOpen && (
                      <div className="px-2.5 pb-2.5 pt-1.5 border-t border-[#E4E4E7] space-y-1 anim-fade">
                        {linkedCatalog.aiStudyTips.slice(0, 2).map((tip, i) => (
                          <div key={i} className="text-[11px] text-[#111111] leading-relaxed">
                            • {tip}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* Hybrid User AI Tutor (Gemini & ChatGPT BYOK + 0-Yen Prompt Export) */}
              <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-bold text-[#111111] truncate">マイAIチューター</span>
                    
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-medium text-[#71717A] truncate">
                      {props.byokGeminiKey
                        ? `${(props.byokAiProvider ?? 'gemini') === 'openai' ? 'ChatGPT API連携' : 'Gemini API連携'}`
                        : 'API未連携 · 0円モード'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyOneTapPrompt()}
                      className="px-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold whitespace-nowrap shrink-0 smooth-tap"
                    >
                      📋 プロンプト複製
                    </button>
                  </div>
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
                    F回避・試験戦略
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
                    onClick={() => void runHybridAiTutor('weekly')}
                    className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[10px] font-semibold text-[#111111] hover:border-[#111111] whitespace-nowrap shrink-0"
                  >
                    週間バランス診断
                  </button>
                </div>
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
                  <div className="space-y-1.5">
                    <div className="p-2.5 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7] text-[11px] text-[#111111] whitespace-pre-line leading-[1.68]">
                      {aiOutput}
                    </div>
                    {props.onPublishCourseAiTip && (
                      <button
                        type="button"
                        onClick={() => {
                          const code = linkedCatalog?.courseCode ?? activeCourse.courseCode ?? activeCourse.name;
                          const attribution = props.byokGeminiKey
                            ? `ユーザー登録${(props.byokAiProvider ?? 'gemini') === 'openai' ? 'ChatGPT' : 'Gemini'} APIで生成・公開`
                            : '公式Gemini APIで生成・公開';
                          props.onPublishCourseAiTip?.(code, aiOutput, attribution);
                        }}
                        className="w-full py-2 rounded-xl bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold smooth-tap"
                      >
                        公開ガイドへ登録
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="text-[10.5px] font-bold text-[#71717A]">授業評価・過去問メモ</div>
                {activeCourse.reviews.map((r, i) => (
                  <div key={i} className="p-2.5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-[11.5px] text-[#111111] leading-relaxed">
                    {r}
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={reviewInput}
                  onChange={(e) => setReviewInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && reviewInput.trim()) {
                      props.onAddReview(activeCourse.id, reviewInput.trim());
                      setReviewInput('');
                    }
                  }}
                  placeholder="出題傾向・評価メモを追記..."
                  className="flex-1 bg-[#F4F4F5] border border-[#E4E4E7] rounded-xl px-3 py-1.5 text-[11.5px] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#111111]"
                />
                <button
                  onClick={() => {
                    if (!reviewInput.trim()) return;
                    props.onAddReview(activeCourse.id, reviewInput.trim());
                    setReviewInput('');
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#111111] text-[#FFFFFF] text-[11px] font-semibold whitespace-nowrap shrink-0"
                >
                  追加
                </button>
              </div>
            </div>

            </div>

            {/* Fixed Bottom Footer (shrink-0 + Safe Area) */}
            <div className="shrink-0 px-5 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] sm:pb-3.5 border-t border-[#E4E4E7] bg-[#FFFFFF]">
              <button
                onClick={() => {
                  props.onDeleteCourse(activeCourse.id);
                  setDetailCourseId(null);
                }}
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
          <div className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 max-h-[84vh] overflow-y-auto no-scrollbar anim-up">
            <div className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-3" />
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
            <div className="relative w-full max-w-[430px] bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] p-5 anim-up space-y-2.5">
              <div className="w-9 h-1 bg-[#E4E4E7] rounded-full mx-auto mb-1" />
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
                <button
                  type="button"
                  onClick={() => {
                    setToolsMenuOpen(false);
                    exportTimetableIcs(props.uni, courses);
                  }}
                  className="w-full p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] flex items-center justify-between text-left hover:border-[#111111] smooth-tap"
                >
                  <div>
                    <div className="text-[13px] font-bold text-[#111111]">📅 端末OSカレンダーへ出力 (.ics)</div>
                    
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
    </div>
  );
}
