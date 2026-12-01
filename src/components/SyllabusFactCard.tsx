'use client';

import React, { useMemo } from 'react';
import type { V10StructuredTags } from '@/lib/komanaviClientV10';

interface SyllabusFactCardProps {
  evalBreakdown: string;
  examInfo: string;
  attendancePolicy: string;
  tags: string[];
  academicYear?: string;
  structuredTags?: V10StructuredTags;
  rakutanScore?: number;
  reviewCount: number;
  onStartReview?: () => void;
}

function parseEvalRatios(evalStr: string, st?: V10StructuredTags): { exam: number; report: number; other: number } {
  if (st && (st.exam_ratio != null || st.report_ratio != null || st.participation_ratio != null)) {
    const exam = Math.max(0, Number(st.exam_ratio ?? 0));
    const report = Math.max(0, Number(st.report_ratio ?? 0));
    const other = Math.max(0, Number(st.participation_ratio ?? Math.max(0, 100 - exam - report)));
    const sum = exam + report + other;
    if (sum > 0) {
      return {
        exam: Math.round((exam / sum) * 100),
        report: Math.round((report / sum) * 100),
        other: Math.max(0, 100 - Math.round((exam / sum) * 100) - Math.round((report / sum) * 100)),
      };
    }
  }

  const examM = evalStr.match(/(?:試験|テスト|期末)[^\d]*(\d{1,3})\s*%/);
  const reportM = evalStr.match(/(?:レポート|報告|課題)[^\d]*(\d{1,3})\s*%/);
  const otherM = evalStr.match(/(?:平常|出席|発表|参加|小テスト)[^\d]*(\d{1,3})\s*%/);
  const exam = examM ? Number(examM[1]) : 0;
  const report = reportM ? Number(reportM[1]) : 0;
  const other = otherM ? Number(otherM[1]) : Math.max(0, 100 - exam - report);
  const sum = exam + report + other;
  if (sum > 0 && (examM || reportM || otherM)) {
    return {
      exam: Math.round((exam / sum) * 100),
      report: Math.round((report / sum) * 100),
      other: Math.max(0, 100 - Math.round((exam / sum) * 100) - Math.round((report / sum) * 100)),
    };
  }
  return { exam: 50, report: 30, other: 20 };
}

export function SyllabusFactCard({
  evalBreakdown,
  examInfo,
  attendancePolicy,
  tags,
  academicYear = '2026年度',
  structuredTags,
  rakutanScore,
  reviewCount,
  onStartReview,
}: SyllabusFactCardProps) {
  const ratios = useMemo(() => parseEvalRatios(evalBreakdown, structuredTags), [evalBreakdown, structuredTags]);

  const computedRakutan = useMemo(() => {
    if (typeof rakutanScore === 'number') return Math.max(10, Math.min(100, rakutanScore));
    let score = 60;
    if (tags.some((t) => t.includes('楽単'))) score += 22;
    if (tags.some((t) => t.includes('テストなし'))) score += 14;
    if (tags.some((t) => t.includes('持込'))) score += 10;
    if (tags.some((t) => t.includes('鬼単'))) score -= 28;
    return Math.max(15, Math.min(98, score));
  }, [rakutanScore, tags]);

  const factChips = useMemo(() => {
    const chips: string[] = [];
    if (structuredTags?.has_final_exam === false || tags.some((t) => t.includes('テストなし')) || examInfo.includes('テストなし')) {
      chips.push('定期試験なし');
    }
    if (structuredTags?.delivery_mode === 'オンライン' || tags.some((t) => t.includes('オンライン'))) {
      chips.push('オンライン');
    }
    if (structuredTags?.attendance_required === false || attendancePolicy.includes('確認なし')) {
      chips.push('出席確認なし');
    }
    if (structuredTags?.open_book_exam || tags.some((t) => t.includes('持込')) || examInfo.includes('持込可')) {
      const combined = `${evalBreakdown} ${examInfo} ${tags.join(' ')}`;
      if (/六法/.test(combined)) {
        chips.push('六法・条文 持込可');
      } else if (/電卓/.test(combined)) {
        chips.push('電卓・資料 持込可');
      } else if (/自筆ノート|手書きノート|ノート/.test(combined) && /資料|教科書|プリント|レジュメ/.test(combined)) {
        chips.push('ノート・配布資料 持込可');
      } else if (/ノート/.test(combined)) {
        chips.push('自筆ノート 持込可');
      } else if (/教科書|参考書/.test(combined)) {
        chips.push('教科書・参考文献 持込可');
      } else if (/プリント|レジュメ|紙資料|A4/.test(combined)) {
        chips.push('紙資料・レジュメ 持込可');
      } else {
        chips.push('指定資料・ノート 持込可');
      }
    }
    if (chips.length === 0) {
      chips.push(...tags.slice(0, 3).map((t) => t.replace(/^#/, '')));
    }
    return chips.slice(0, 4);
  }, [attendancePolicy, examInfo, structuredTags, tags]);

  return (
    <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-[#111111]">公式シラバス 要点・評価分析</span>
        <span className="font-num text-[9px] font-semibold px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[#71717A] whitespace-nowrap shrink-0">
          {academicYear} 公式シラバスより自動抽出
        </span>
      </div>

      {/* Rakutan Gauge */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px]">
          <span className="font-semibold text-[#71717A]">シラバス推定 楽単度</span>
          <span className="font-num font-bold text-[#111111]">{computedRakutan} / 100</span>
        </div>
        <div className="h-2 rounded-full bg-[#E4E4E7] overflow-hidden">
          <div
            className="h-full rounded-full bg-[#10B981] transition-all"
            style={{ width: `${computedRakutan}%` }}
          />
        </div>
      </div>

      {/* Key Fact Chips */}
      {factChips.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {factChips.map((chip) => (
            <span
              key={chip}
              className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E4E4E7] text-[9.5px] font-bold text-[#111111]"
            >
              ✓ {chip}
            </span>
          ))}
        </div>
      )}

      {/* Evaluation Ratio Bar */}
      <div className="space-y-1">
        <div className="h-2 rounded-full overflow-hidden flex bg-[#E4E4E7]">
          {ratios.exam > 0 && <div className="bg-[#111111]" style={{ width: `${ratios.exam}%` }} />}
          {ratios.report > 0 && <div className="bg-[#10B981]" style={{ width: `${ratios.report}%` }} />}
          {ratios.other > 0 && <div className="bg-[#A1A1AA]" style={{ width: `${ratios.other}%` }} />}
        </div>
        <div className="flex items-center justify-between text-[9.5px] font-num text-[#71717A]">
          <span>■ 試験 {ratios.exam}%</span>
          <span className="text-[#065F46]">■ レポート {ratios.report}%</span>
          <span>■ 平常点 {ratios.other}%</span>
        </div>
      </div>

      {reviewCount === 0 && onStartReview && (
        <button
          type="button"
          onClick={onStartReview}
          className="w-full py-2 px-3 rounded-xl bg-[#111111] text-[#FFFFFF] text-[10.5px] font-bold smooth-tap"
        >
          この講義の最初のレビュアーになって、Pro 30日無料に近づこう！ ›
        </button>
      )}
    </div>
  );
}
