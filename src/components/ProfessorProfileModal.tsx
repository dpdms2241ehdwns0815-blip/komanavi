'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { DAYS, PROFESSOR_STYLE_TAGS } from '@/data/constants';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import { AppIcon } from '@/components/AppIcon';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
import { EmptyStateCard } from '@/components/ui/EmptyStateCard';
import { cleanRoomLabel } from '@/lib/cleanRoomLabel';
import { getUniversityId } from '@/lib/komanaviService';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { coerceCourseTextField, normalizeCourseSearchText } from '@/lib/textNormalize';
import { useOverlayLock } from '@/lib/overlayNavigation';
import {
  getExpandableSheetFrameClass,
  getExpandableSheetOverlayClass,
  useExpandableSheet,
} from '@/lib/useSwipeToClose';
import type { UniversityName } from '@/types/komanavi';

const PROF_STYLE_STORAGE_KEY = 'komanavi_professor_style_votes_v1';
const PROF_AXIS_STORAGE_KEY = 'komanavi_professor_axis_ratings_v1';

export type ProfAxisId = 'clarity' | 'responsiveness' | 'fairness' | 'mentoring' | 'examPrep';

export interface ProfAxisScores {
  clarity: number;
  responsiveness: number;
  fairness: number;
  mentoring: number;
  examPrep: number;
}

const PROF_AXIS_DEFS: { id: ProfAxisId; label: string; shortLabel: string; hint: string }[] = [
  { id: 'clarity', label: '説明のわかりやすさ', shortLabel: '伝達力', hint: '板書・スライド構造と例示の明瞭さ' },
  { id: 'responsiveness', label: '質問・連絡のしやすさ', shortLabel: '質問対応', hint: '授業後質問・メール・相談の丁寧さ' },
  { id: 'fairness', label: '採点・評価の公平性', shortLabel: '公平性', hint: 'シラバス基準との一致・一貫性' },
  { id: 'mentoring', label: 'ゼミ・研究指導の丁寧さ', shortLabel: '指導力', hint: '演習・実験・卒論での添削や助言' },
  { id: 'examPrep', label: '試験・課題の対策しやすさ', shortLabel: '対策容易', hint: '過去問傾向・配布資料・課題負荷のバランス' },
];

function loadStoredMap<T>(storageKey: string): Record<string, T> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, T>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveStoredMap<T>(storageKey: string, map: Record<string, T>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function normalizeProfessorLookupName(name: string): string {
  return normalizeCourseSearchText(name);
}

export interface ProfessorAggregateSummary {
  professorName: string;
  universityName: string;
  courses: CourseCatalogItem[];
  avgOverall: number;
  avgEasiness: number;
  avgFulfillment: number;
  avgWorkload: number;
  totalReviews: number;
  defaultStyleTags: string[];
  hasSeminarCourse: boolean;
  baselineAxisScores: ProfAxisScores;
  baseEndorsements: Record<string, number>;
}

export function buildProfessorAggregates(
  catalog: CourseCatalogItem[],
  uni: UniversityName
): ProfessorAggregateSummary[] {
  const byNorm = new Map<string, CourseCatalogItem[]>();
  const displayNames = new Map<string, string>();
  const ownCatalog = catalog.filter((c) => c.universityName === uni);

  for (const c of ownCatalog) {
    const norm = normalizeProfessorLookupName(c.professor);
    if (!norm || norm === '担当教員' || norm === '未定') continue;
    const list = byNorm.get(norm) ?? [];
    list.push(c);
    byNorm.set(norm, list);
    if (!displayNames.has(norm)) displayNames.set(norm, c.professor);
  }

  return Array.from(byNorm.entries())
    .map(([norm, list]) => {
      const n = list.length;
      const avgOverall = list.reduce((s, c) => s + c.overallRating, 0) / n;
      const avgEasiness = list.reduce((s, c) => s + c.easinessRating, 0) / n;
      const avgFulfillment = list.reduce((s, c) => s + c.fulfillmentRating, 0) / n;
      const avgWorkload = list.reduce((s, c) => s + c.workloadRating, 0) / n;
      const totalReviews = list.reduce((s, c) => s + c.userReviews.length, 0);
      const hasSeminarCourse = list.some((c) => /ゼミ|演習|実験|研究|卒業/.test(c.title));

      const autoTags: string[] = [];
      if (avgFulfillment >= 4.3) autoTags.push('説明が丁寧');
      if (list.some((c) => coerceCourseTextField(c.attendancePolicy, '').includes('出席重視'))) autoTags.push('出席厳格');
      if (
        avgEasiness >= 4.2 ||
        list.some((c) => Array.isArray(c.tags) && c.tags.some((t) => String(t).includes('楽単') || String(t).includes('持込')))
      ) {
        autoTags.push('試験対策しやすい');
      }
      if (list.some((c) => coerceCourseTextField(c.evalBreakdown, '').includes('%'))) autoTags.push('採点基準が明確');
      if (avgOverall >= 4.3) autoTags.push('質問しやすい');

      // Only synthesize baseline endorsement counts & scores in QA/Mockup or when real student reviews exist
      const hasRealData = IS_DEMO_SEED_ENABLED || totalReviews > 0;
      const baseEndorsements: Record<string, number> = {};
      for (let i = 0; i < PROFESSOR_STYLE_TAGS.length; i++) {
        const tag = PROFESSOR_STYLE_TAGS[i];
        if (!hasRealData) {
          baseEndorsements[tag] = 0;
        } else {
          const baseSeed = Math.max(2, totalReviews * 3 + n * 2);
          const boost = autoTags.includes(tag) ? Math.round(avgOverall * 2) : ((norm.charCodeAt(0) + i) % 3);
          baseEndorsements[tag] = Math.max(1, Math.round(baseSeed * 0.6) + boost);
        }
      }

      const clampAxis = (v: number) =>
        hasRealData && v > 0 ? Number(Math.min(5, Math.max(3.0, v)).toFixed(1)) : 0;
      const clarity = clampAxis(avgFulfillment);
      const responsiveness = clampAxis((avgOverall + avgFulfillment) / 2);
      const fairness = clampAxis((avgOverall + avgWorkload) / 2);
      const mentoring = clampAxis(hasSeminarCourse ? avgFulfillment + 0.1 : avgOverall - 0.1);
      const examPrep = clampAxis((avgEasiness + avgWorkload) / 2);

      return {
        professorName: displayNames.get(norm) ?? list[0].professor,
        universityName: uni,
        courses: list,
        avgOverall: Number(avgOverall.toFixed(1)),
        avgEasiness: Number(avgEasiness.toFixed(1)),
        avgFulfillment: Number(avgFulfillment.toFixed(1)),
        avgWorkload: Number(avgWorkload.toFixed(1)),
        totalReviews,
        defaultStyleTags: Array.from(new Set(autoTags)),
        hasSeminarCourse,
        baselineAxisScores: { clarity, responsiveness, fairness, mentoring, examPrep },
        baseEndorsements,
      };
    })
    .sort((a, b) => b.courses.length - a.courses.length || b.avgOverall - a.avgOverall);
}

function FiveAxisPentagonRadar({ scores }: { scores: ProfAxisScores }) {
  const cx = 125;
  const cy = 92;
  const maxR = 52;
  const values = [scores.clarity, scores.responsiveness, scores.examPrep, scores.fairness, scores.mentoring];
  // Top (clarity), Top-Right (responsiveness), Bottom-Right (examPrep), Bottom-Left (fairness), Top-Left (mentoring)
  const angles = [0, 1, 2, 3, 4].map((i) => -Math.PI / 2 + (i * 2 * Math.PI) / 5);

  const pt = (idx: number, ratio: number) => {
    const a = angles[idx];
    return [cx + Math.cos(a) * maxR * ratio, cy + Math.sin(a) * maxR * ratio] as const;
  };

  const dataPoly = values
    .map((val, i) => {
      const r = Math.max(0.18, Math.min(1, val / 5));
      const [x, y] = pt(i, r);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const ring = (ratio: number) =>
    [0, 1, 2, 3, 4]
      .map((i) => {
        const [x, y] = pt(i, ratio);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  return (
    <svg viewBox="0 0 250 182" className="komanavi-radar-svg w-full max-w-[260px] mx-auto block" aria-label="教授5軸五角形レーダーチャート">
      {[0.4, 0.7, 1.0].map((r) => (
        <polygon key={r} points={ring(r)} fill="none" stroke="var(--kn-border-strong)" strokeWidth="1" />
      ))}
      {angles.map((_, idx) => {
        const [x2, y2] = pt(idx, 1.0);
        return <line key={idx} x1={cx} y1={cy} x2={x2} y2={y2} stroke="var(--kn-border-strong)" strokeWidth="1" />;
      })}
      <polygon points={dataPoly} fill="rgba(17, 17, 17, 0.14)" stroke="var(--kn-text-primary)" strokeWidth="1.8" />
      {values.map((val, i) => {
        const [x, y] = pt(i, Math.max(0.18, Math.min(1, val / 5)));
        return <circle key={i} cx={x} cy={y} r="3.2" fill="var(--kn-text-primary)" />;
      })}
      <text x={cx} y={24} textAnchor="middle" className="fill-[var(--kn-text-primary)] text-[10.5px] font-bold">
        伝達力 {scores.clarity.toFixed(1)}
      </text>
      <text x={cx + maxR + 10} y={76} textAnchor="start" className="fill-[var(--kn-text-primary)] text-[10.5px] font-bold">
        質問 {scores.responsiveness.toFixed(1)}
      </text>
      <text x={cx + 38} y={160} textAnchor="start" className="fill-[var(--kn-text-primary)] text-[10.5px] font-bold">
        対策 {scores.examPrep.toFixed(1)}
      </text>
      <text x={cx - 38} y={160} textAnchor="end" className="fill-[var(--kn-text-primary)] text-[10.5px] font-bold">
        公平 {scores.fairness.toFixed(1)}
      </text>
      <text x={cx - maxR - 10} y={76} textAnchor="end" className="fill-[var(--kn-text-primary)] text-[10.5px] font-bold">
        指導 {scores.mentoring.toFixed(1)}
      </text>
    </svg>
  );
}

interface ProfessorProfileModalProps {
  uni: UniversityName;
  professorName: string;
  catalog: CourseCatalogItem[];
  onSelectCourse: (courseCode: string, courseTitle: string) => void;
  onClose: () => void;
}

export function ProfessorProfileModal({
  uni,
  professorName,
  catalog,
  onSelectCourse,
  onClose,
}: ProfessorProfileModalProps) {
  const swipe = useExpandableSheet({ onClose });
  useOverlayLock(true, onClose);

  const storageKey = `${uni}::${normalizeProfessorLookupName(professorName)}`;
  const [myStyleVotes, setMyStyleVotes] = useState<string[]>([]);
  const [remoteStyleCounts, setRemoteStyleCounts] = useState<Record<string, number>>({});
  const [myAxisRatings, setMyAxisRatings] = useState<Partial<ProfAxisScores>>({});
  const [ratingFormOpen, setRatingFormOpen] = useState(false);

  useEffect(() => {
    setMyStyleVotes(loadStoredMap<string[]>(PROF_STYLE_STORAGE_KEY)[storageKey] ?? []);
    setRemoteStyleCounts({});
    setMyAxisRatings(loadStoredMap<Partial<ProfAxisScores>>(PROF_AXIS_STORAGE_KEY)[storageKey] ?? {});
    setRatingFormOpen(false);

    if (!isSupabaseConfigured || !supabase || !professorName.trim()) return;
    let cancelled = false;
    const uniId = getUniversityId(uni);
    const profKey = professorName.trim();
    void (async () => {
      try {
        const [{ data: sess }, { data: rows }] = await Promise.all([
          supabase.auth.getSession(),
          supabase
            .from('professor_style_votes')
            .select('style_tag, voter_user_id')
            .eq('university_id', uniId)
            .eq('professor_name', profKey),
        ]);
        if (cancelled || !rows) return;
        const counts: Record<string, number> = {};
        const mine: string[] = [];
        const uid = sess.session?.user?.id ?? null;
        for (const r of rows as Array<{ style_tag: string; voter_user_id: string | null }>) {
          counts[r.style_tag] = (counts[r.style_tag] ?? 0) + 1;
          if (uid && r.voter_user_id === uid) mine.push(r.style_tag);
        }
        setRemoteStyleCounts(counts);
        if (uid) {
          setMyStyleVotes(mine);
        }
      } catch {
        // Keep local fallback
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [storageKey, uni, professorName]);

  const summary = useMemo(() => {
    const all = buildProfessorAggregates(catalog, uni);
    const targetNorm = normalizeProfessorLookupName(professorName);
    const exact = all.find((p) => normalizeProfessorLookupName(p.professorName) === targetNorm);
    if (exact) return exact;
    const partial = all.find(
      (p) =>
        normalizeProfessorLookupName(p.professorName).includes(targetNorm) ||
        targetNorm.includes(normalizeProfessorLookupName(p.professorName))
    );
    if (partial) return partial;
    // Always synthesize a clean baseline professor profile so 5-axis radar & style endorsement tags
    // remain accessible (and Step 7 of the interactive tutorial never clips or dead-ends).
    const emptyAxes: ProfAxisScores = IS_DEMO_SEED_ENABLED
      ? { clarity: 4.2, responsiveness: 4.1, fairness: 4.2, mentoring: 4.0, examPrep: 4.1 }
      : { clarity: 0, responsiveness: 0, fairness: 0, mentoring: 0, examPrep: 0 };
    return {
      professorName: professorName || '担当教員',
      courses: [],
      avgOverall: IS_DEMO_SEED_ENABLED ? 4.2 : 0,
      avgEasiness: IS_DEMO_SEED_ENABLED ? 4.0 : 0,
      avgFulfillment: IS_DEMO_SEED_ENABLED ? 4.2 : 0,
      avgWorkload: IS_DEMO_SEED_ENABLED ? 3.9 : 0,
      totalReviews: 0,
      hasSeminarCourse: false,
      baselineAxisScores: emptyAxes,
      baseEndorsements: (IS_DEMO_SEED_ENABLED
        ? {
            '説明が丁寧': 3,
            '試験対策しやすい': 2,
            '採点基準が明確': 2,
            '質問しやすい': 2,
            '板書・スライド明快': 1,
          }
        : {
            '説明が丁寧': 0,
            '試験対策しやすい': 0,
            '採点基準が明確': 0,
            '質問しやすい': 0,
            '板書・スライド明快': 0,
          }) as Record<string, number>,
    };
  }, [catalog, professorName, uni]);

  const effectiveAxisScores: ProfAxisScores = useMemo(() => {
    const base = summary?.baselineAxisScores ?? {
      clarity: 0,
      responsiveness: 0,
      fairness: 0,
      mentoring: 0,
      examPrep: 0,
    };
    const blend = (id: ProfAxisId): number => {
      const mine = myAxisRatings[id];
      if (!mine) return base[id];
      if (base[id] <= 0) return Number(mine.toFixed(1));
      const weight = Math.max(3, summary?.totalReviews ?? 3);
      return Number(((base[id] * weight + mine) / (weight + 1)).toFixed(1));
    };
    return {
      clarity: blend('clarity'),
      responsiveness: blend('responsiveness'),
      fairness: blend('fairness'),
      mentoring: blend('mentoring'),
      examPrep: blend('examPrep'),
    };
  }, [myAxisRatings, summary]);

  const toggleStyleTag = (tag: string) => {
    const currentlyVoted = myStyleVotes.includes(tag);
    setMyStyleVotes((prev) => {
      const next = prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag];
      const map = loadStoredMap<string[]>(PROF_STYLE_STORAGE_KEY);
      map[storageKey] = next;
      saveStoredMap(PROF_STYLE_STORAGE_KEY, map);
      return next;
    });
    setRemoteStyleCounts((prev) => ({
      ...prev,
      [tag]: Math.max(0, (prev[tag] ?? 0) + (currentlyVoted ? -1 : 1)),
    }));
    if (isSupabaseConfigured && supabase && professorName.trim()) {
      const uniId = getUniversityId(uni);
      const profKey = professorName.trim();
      void supabase.auth.getSession().then(async ({ data: sess }) => {
        const uid = sess.session?.user?.id;
        if (!uid || !supabase) return;
        if (currentlyVoted) {
          await supabase
            .from('professor_style_votes')
            .delete()
            .eq('university_id', uniId)
            .eq('professor_name', profKey)
            .eq('style_tag', tag)
            .eq('voter_user_id', uid);
        } else {
          await supabase.from('professor_style_votes').upsert(
            {
              university_id: uniId,
              professor_name: profKey,
              style_tag: tag,
              voter_user_id: uid,
            },
            { onConflict: 'university_id,professor_name,style_tag,voter_user_id' }
          );
        }
      });
    }
  };

  const setAxisScore = (axis: ProfAxisId, val: number) => {
    setMyAxisRatings((prev) => {
      const next = { ...prev, [axis]: val };
      const map = loadStoredMap<Partial<ProfAxisScores>>(PROF_AXIS_STORAGE_KEY);
      map[storageKey] = next;
      saveStoredMap(PROF_AXIS_STORAGE_KEY, map);
      return next;
    });
  };

  const recentReviews = useMemo(() => {
    if (!summary) return [];
    return summary.courses
      .flatMap((c) =>
        c.userReviews.map((rev) => ({
          ...rev,
          courseTitle: c.title,
          courseCode: c.courseCode,
        }))
      )
      .slice(0, 6);
  }, [summary]);

  return (
    <ModalPortal>
      <div ref={swipe.overlayRef} className={getExpandableSheetOverlayClass(swipe.isFullscreen, 'z-50')}>
        <div onClick={onClose} className="absolute inset-0 bg-[#111111]/35 anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.bodyHandlers}
          className={`${getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'max-h-[88dvh] h-[88dvh] sm:h-[780px]')} !bg-[var(--kn-bg)] text-[var(--kn-text-primary)] shadow-[var(--kn-shadow-sheet)] ${
            swipe.isFullscreen ? '' : 'rounded-t-[var(--kn-radius-sheet)]'
          }`}
        >
          <div
            ref={swipe.headerDragZoneRef}
            {...swipe.headerHandlers}
            className="px-4 pt-2 pb-2.5 bg-[var(--kn-bg)] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full bg-[var(--kn-surface)] text-[11px] font-bold text-[var(--kn-text-primary)]">
                    教授プロフィール · {uni}
                  </span>
                  {summary && (
                    <span className="font-num text-[11px] font-semibold text-[var(--kn-text-secondary)]">
                      担当{summary.courses.length}科目
                    </span>
                  )}
                </div>
                <h3 className="kn-h2 mt-1.5 truncate">
                  {summary?.professorName ?? professorName}
                </h3>
                <p className="kn-meta mt-0.5 truncate">
                  担当科目の平均実績・5軸評価・指導スタイル推薦
                </p>
              </div>
              <button
                type="button"
                aria-label="閉じる"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-[var(--kn-surface)] text-[var(--kn-text-secondary)] hover:text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)] flex items-center justify-center shrink-0 transition-colors smooth-tap"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            ref={swipe.scrollRef}
            className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-3.5 pt-1 safe-sheet-pb space-y-3.5 bg-[var(--kn-bg)]"
          >
            {!summary ? (
              <EmptyStateCard
                borderless
                icon="gradCap"
                title="公開講義データがまだありません"
                description="シラバス・講義評価が登録されると自動で集計されます"
              />
            ) : (
              <>
                {/* 1. Aggregated Course Scores */}
                <div className="kn-section-card p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">担当講義の総合集計</span>
                    <span className="font-num text-[11px] text-[var(--kn-text-secondary)]">
                      レビュー合計 {summary.totalReviews}件
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-center">
                    {[
                      { k: '総合', v: summary.avgOverall },
                      { k: '楽単', v: summary.avgEasiness },
                      { k: '充実', v: summary.avgFulfillment },
                      { k: '課題少', v: summary.avgWorkload },
                    ].map((m) => (
                      <div key={m.k} className="p-2.5 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)]">
                        <div className="text-[11px] text-[var(--kn-text-secondary)]">{m.k}</div>
                        <div className="font-num text-[13px] font-bold text-[var(--kn-text-primary)] mt-0.5">
                          {m.v > 0 ? `★ ${m.v.toFixed(1)}` : '未評価'}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 2. 5-Axis Pentagon Academic & Mentoring Radar Evaluation */}
                <div className="kn-section-card p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-[var(--kn-text-primary)]">学習・指導 5軸評価</div>
                      <div className="text-[11px] text-[var(--kn-text-secondary)]">授業・試験対策・研究指導の5指標</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRatingFormOpen((v) => !v)}
                      className="px-3 py-1.5 rounded-full bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors smooth-tap"
                    >
                      {ratingFormOpen ? '完了 ∧' : '★ 5軸を評価'}
                    </button>
                  </div>

                  <FiveAxisPentagonRadar scores={effectiveAxisScores} />

                  <div className="space-y-2">
                    {PROF_AXIS_DEFS.map((ax) => {
                      const val = effectiveAxisScores[ax.id];
                      const myVote = myAxisRatings[ax.id];
                      return (
                        <div key={ax.id} className="p-3 rounded-[var(--kn-radius-sm)] bg-[var(--kn-surface-subtle)] space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[12px] font-bold text-[var(--kn-text-primary)]">
                                {ax.label}
                                {ax.id === 'mentoring' && !summary.hasSeminarCourse && (
                                  <span className="ml-1 text-[11px] font-normal text-[var(--kn-text-secondary)]">
                                    (ゼミ基準)
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-[var(--kn-text-secondary)] truncate">{ax.hint}</div>
                            </div>
                            <span className="font-num text-[12px] font-bold text-[var(--kn-text-primary)] shrink-0">
                              ★ {val.toFixed(1)}
                            </span>
                          </div>
                          {ratingFormOpen ? (
                            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--kn-border-subtle)]">
                              <span className="text-[11px] text-[var(--kn-text-secondary)]">あなたの評価</span>
                              <div className="flex items-center gap-1">
                                {[1, 2, 3, 4, 5].map((star) => (
                                  <button
                                    key={star}
                                    type="button"
                                    onClick={() => setAxisScore(ax.id, star)}
                                    className={`text-[16px] leading-none px-0.5 ${
                                      star <= (myVote ?? 0)
                                        ? 'text-[var(--kn-text-primary)]'
                                        : 'text-[var(--kn-text-muted)]'
                                    }`}
                                  >
                                    ★
                                  </button>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <div className="h-1.5 rounded-full bg-[var(--kn-border-subtle)] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[var(--kn-brand)]"
                                style={{ width: `${Math.min(100, Math.round((val / 5) * 100))}%` }}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 3. LinkedIn-style Skill Endorsements */}
                <div className="kn-section-card p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-bold text-[var(--kn-text-primary)]">スキル・指導スタイル推薦</span>
                    <span className="text-[11px] text-[var(--kn-text-secondary)]">タップで推薦 (+1)</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {PROFESSOR_STYLE_TAGS.map((tag, idx) => {
                      const voted = myStyleVotes.includes(tag);
                      const remoteCount = remoteStyleCounts[tag];
                      const count =
                        typeof remoteCount === 'number'
                          ? (summary.baseEndorsements[tag] ?? 0) + remoteCount
                          : (summary.baseEndorsements[tag] ?? 1) + (voted ? 1 : 0);
                      return (
                        <button
                          key={tag}
                          type="button"
                          data-tutorial-target={idx === 0 ? 'tutorial-prof-style-tag' : undefined}
                          onClick={() => toggleStyleTag(tag)}
                          className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition-colors inline-flex items-center gap-1.5 smooth-tap ${
                            voted
                              ? 'bg-[var(--kn-brand)] text-[var(--kn-brand-ink)]'
                              : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] hover:bg-[var(--kn-surface-hover)]'
                          }`}
                        >
                          <span>{tag}</span>
                          <span
                            className={`font-num text-[11px] px-1.5 py-0.5 leading-none rounded-full ${
                              voted
                                ? 'bg-white/20 text-[var(--kn-brand-ink)]'
                                : 'bg-[var(--kn-surface)] text-[var(--kn-text-secondary)]'
                            }`}
                          >
                            +{count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 4. Courses Taught */}
                <div className="space-y-2">
                  <div className="text-[13px] font-bold text-[var(--kn-text-primary)] px-1">
                    担当講義一覧 ({summary.courses.length}科目)
                  </div>
                  {summary.courses.map((course) => (
                    <button
                      key={course.courseCode}
                      type="button"
                      onClick={() => {
                        onClose();
                        onSelectCourse(course.courseCode, course.title);
                      }}
                      className="kn-section-card w-full text-left p-3.5 hover:bg-[#FAFAFA] transition-colors space-y-1.5 smooth-tap"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-num text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] shrink-0">
                            {DAYS[course.day] ?? '月'}{course.period} · {course.credits}単位
                          </span>
                          <span className="font-num text-[11px] text-[var(--kn-text-secondary)] truncate">
                            {course.courseCode}
                          </span>
                        </div>
                        <span className="font-num text-[12px] font-bold text-[var(--kn-text-primary)] shrink-0">
                          ★ {course.overallRating.toFixed(1)} ›
                        </span>
                      </div>
                      <div className="text-[14px] font-bold text-[var(--kn-text-primary)]">{course.title}</div>
                      <div className="text-[12px] text-[var(--kn-text-secondary)] truncate">
                        {cleanRoomLabel(course.room) || '教室未定'} · {course.evalBreakdown}
                      </div>
                    </button>
                  ))}
                </div>

                {recentReviews.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[13px] font-bold text-[var(--kn-text-primary)] px-1">
                      受講生コメントハイライト
                    </div>
                    {recentReviews.map((rev) => (
                      <div key={rev.id} className="kn-section-card p-3.5 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--kn-text-secondary)]">
                          <span className="font-bold text-[var(--kn-text-primary)] truncate">{rev.courseTitle}</span>
                          <span className="font-num shrink-0">
                            総合★{rev.overall} · {rev.examFormat}
                          </span>
                        </div>
                        <p className="text-[12px] text-[var(--kn-text-primary)] leading-[1.58]">{rev.comment}</p>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
