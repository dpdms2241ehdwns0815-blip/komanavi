'use client';

import React from 'react';
import {
  ALCOHOL_OPTIONS,
  BLOOD_TYPE_OPTIONS,
  KOMA_PURPOSE_BADGES,
  MBTI_OPTIONS,
  PREFECTURES_47,
  SMOKING_OPTIONS,
} from '@/data/constants';
import { getFacultiesForUniversity } from '@/data/universityFaculties';
import type { UniversityName } from '@/types/komanavi';

interface KomaFilterDrawerProps {
  uni: UniversityName;
  gradeLabels: string[];
  activeFilterCount: number;
  filterFaculty: string;
  setFilterFaculty: (v: string) => void;
  filterYearNum: string;
  setFilterYearNum: (v: string) => void;
  filterPurpose: string;
  setFilterPurpose: (v: string) => void;
  filterAgeBand: 'すべて' | '18to20' | '21to23' | '24plus';
  setFilterAgeBand: (v: 'すべて' | '18to20' | '21to23' | '24plus') => void;
  filterBloodType: string;
  setFilterBloodType: (v: string) => void;
  filterMbti: string;
  setFilterMbti: (v: string) => void;
  filterHeightBand: 'すべて' | 'under160' | '160to175' | 'over175';
  setFilterHeightBand: (v: 'すべて' | 'under160' | '160to175' | 'over175') => void;
  filterBirthplace: string;
  setFilterBirthplace: (v: string) => void;
  filterAlcohol: string;
  setFilterAlcohol: (v: string) => void;
  filterSmoking: string;
  setFilterSmoking: (v: string) => void;
  excludeSameDeptAndYear: boolean;
  setExcludeSameDeptAndYear: (v: boolean) => void;
  onResetAll: () => void;
}

export function KomaFilterDrawer(props: KomaFilterDrawerProps) {
  return (
    <div className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2 anim-pop">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold text-[#111111]">詳細検索条件 · 10項目</span>
        {props.activeFilterCount > 0 && (
          <button type="button" onClick={props.onResetAll} className="text-[10px] font-semibold text-[#EF4444]">
            条件リセット
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <select
          value={props.filterFaculty}
          onChange={(e) => props.setFilterFaculty(e.target.value)}
          className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
        >
          <option value="すべて">学部: すべて</option>
          {getFacultiesForUniversity(props.uni).map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
        <select
          value={props.filterYearNum}
          onChange={(e) => props.setFilterYearNum(e.target.value)}
          className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
        >
          <option value="すべて">学年: すべて</option>
          {[1, 2, 3, 4].map((num, idx) => (
            <option key={num} value={String(num)}>
              {props.gradeLabels[idx] ?? `${num}年`}
            </option>
          ))}
        </select>
        <select
          value={props.filterPurpose}
          onChange={(e) => props.setFilterPurpose(e.target.value)}
          className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
        >
          <option value="すべて">目的: すべて</option>
          {KOMA_PURPOSE_BADGES.map((badge) => (
            <option key={badge} value={badge}>
              {badge}
            </option>
          ))}
        </select>
        <select
          value={props.filterAgeBand}
          onChange={(e) => props.setFilterAgeBand(e.target.value as KomaFilterDrawerProps['filterAgeBand'])}
          className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
        >
          <option value="すべて">年齢: すべて</option>
          <option value="18to20">18〜20歳</option>
          <option value="21to23">21〜23歳</option>
          <option value="24plus">24歳〜</option>
        </select>
        <select
          value={props.filterBloodType}
          onChange={(e) => props.setFilterBloodType(e.target.value)}
          className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
        >
          <option value="すべて">血液型: すべて</option>
          {BLOOD_TYPE_OPTIONS.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
        <select
          value={props.filterMbti}
          onChange={(e) => props.setFilterMbti(e.target.value)}
          className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
        >
          <option value="すべて">MBTI: すべて</option>
          {MBTI_OPTIONS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <select
          value={props.filterHeightBand}
          onChange={(e) => props.setFilterHeightBand(e.target.value as KomaFilterDrawerProps['filterHeightBand'])}
          className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
        >
          <option value="すべて">身長: 指定なし</option>
          <option value="under160">身長: 〜159cm</option>
          <option value="160to175">身長: 160〜175cm</option>
          <option value="over175">身長: 176cm〜</option>
        </select>
        <select
          value={props.filterBirthplace}
          onChange={(e) => props.setFilterBirthplace(e.target.value)}
          className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
        >
          <option value="すべて">出身地: すべて</option>
          {PREFECTURES_47.map((pref) => (
            <option key={pref} value={pref}>
              出身: {pref}
            </option>
          ))}
        </select>
        <select
          value={props.filterAlcohol}
          onChange={(e) => props.setFilterAlcohol(e.target.value)}
          className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
        >
          <option value="すべて">お酒: すべて</option>
          {ALCOHOL_OPTIONS.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <select
          value={props.filterSmoking}
          onChange={(e) => props.setFilterSmoking(e.target.value)}
          className="bg-[#FFFFFF] border border-[#E4E4E7] rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
        >
          <option value="すべて">タバコ: すべて</option>
          {SMOKING_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>
      <label className="flex items-center gap-2 pt-1 text-[10.5px] font-medium text-[#111111] cursor-pointer">
        <input
          type="checkbox"
          checked={props.excludeSameDeptAndYear}
          onChange={(e) => props.setExcludeSameDeptAndYear(e.target.checked)}
          className="w-3.5 h-3.5 accent-[#111111]"
        />
        <span>自分の同学部・同学年を一覧から隠す</span>
      </label>
    </div>
  );
}
