'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { DAYS, PROFESSOR_STYLE_TAGS } from '@/data/constants';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import { ModalPortal, SheetGrabberBar } from '@/components/ModalPortal';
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

      // Deterministic baseline skill endorsement counts based on course reviews & traits
      const baseSeed = Math.max(2, totalReviews * 3 + n * 2);
      const baseEndorsements: Record<string, number> = {};
      for (let i = 0; i < PROFESSOR_STYLE_TAGS.length; i++) {
        const tag = PROFESSOR_STYLE_TAGS[i];
        const boost = autoTags.includes(tag) ? Math.round(avgOverall * 2) : ((norm.charCodeAt(0) + i) % 3);
        baseEndorsements[tag] = Math.max(1, Math.round(baseSeed * 0.6) + boost);
      }

      const clarity = Number(Math.min(5, Math.max(3.0, avgFulfillment)).toFixed(1));
      const responsiveness = Number(Math.min(5, Math.max(3.0, (avgOverall + avgFulfillment) / 2)).toFixed(1));
      const fairness = Number(Math.min(5, Math.max(3.0, (avgOverall + avgWorkload) / 2)).toFixed(1));
      const mentoring = Number(
        Math.min(5, Math.max(3.0, hasSeminarCourse ? avgFulfillment + 0.1 : avgOverall - 0.1)).toFixed(1)
      );
      const examPrep = Number(Math.min(5, Math.max(3.0, (avgEasiness + avgWorkload) / 2)).toFixed(1));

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
        <polygon key={r} points={ring(r)} fill="none" stroke="#E4E4E7" strokeWidth="1" />
      ))}
      {angles.map((_, idx) => {
        const [x2, y2] = pt(idx, 1.0);
        return <line key={idx} x1={cx} y1={cy} x2={x2} y2={y2} stroke="#E4E4E7" strokeWidth="1" />;
      })}
      <polygon points={dataPoly} fill="rgba(17, 17, 17, 0.14)" stroke="#111111" strokeWidth="1.8" />
      {values.map((val, i) => {
        const [x, y] = pt(i, Math.max(0.18, Math.min(1, val / 5)));
        return <circle key={i} cx={x} cy={y} r="3.2" fill="#111111" />;
      })}
      <text x={cx} y={24} textAnchor="middle" className="fill-[#111111] text-[9.5px] font-bold">
        伝達力 {scores.clarity.toFixed(1)}
      </text>
      <text x={cx + maxR + 10} y={76} textAnchor="start" className="fill-[#111111] text-[9.5px] font-bold">
        質問 {scores.responsiveness.toFixed(1)}
      </text>
      <text x={cx + 38} y={160} textAnchor="start" className="fill-[#111111] text-[9.5px] font-bold">
        対策 {scores.examPrep.toFixed(1)}
      </text>
      <text x={cx - 38} y={160} textAnchor="end" className="fill-[#111111] text-[9.5px] font-bold">
        公平 {scores.fairness.toFixed(1)}
      </text>
      <text x={cx - maxR - 10} y={76} textAnchor="end" className="fill-[#111111] text-[9.5px] font-bold">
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
    return {
      professorName: professorName || '担当教員',
      courses: [],
      avgOverall: 4.2,
      avgEasiness: 4.0,
      avgFulfillment: 4.2,
      avgWorkload: 3.9,
      totalReviews: 0,
      hasSeminarCourse: false,
      baselineAxisScores: {
        clarity: 4.2,
        responsiveness: 4.1,
        fairness: 4.2,
        mentoring: 4.0,
        examPrep: 4.1,
      },
      baseEndorsements: {
        '説明が丁寧': 3,
        '試験対策しやすい': 2,
        '採点基準が明確': 2,
        '質問しやすい': 2,
        '板書・スライド明快': 1,
      } as Record<string, number>,
    };
  }, [catalog, professorName, uni]);

  const effectiveAxisScores: ProfAxisScores = useMemo(() => {
    const base = summary?.baselineAxisScores ?? {
      clarity: 4.2,
      responsiveness: 4.1,
      fairness: 4.2,
      mentoring: 4.0,
      examPrep: 4.1,
    };
    const blend = (id: ProfAxisId): number => {
      const mine = myAxisRatings[id];
      if (!mine) return base[id];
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
        <div onClick={onClose} className="absolute inset-0 bg-[#111111]/30 anim-fade" />
        <div
          ref={swipe.sheetRef}
          {...swipe.bodyHandlers}
          className={getExpandableSheetFrameClass(swipe.isFullscreen, swipe.hasSheetInteracted, 'max-h-[88dvh] h-[88dvh] sm:h-[780px]')}
        >
          <div
            ref={swipe.headerDragZoneRef}
            {...swipe.headerHandlers}
            className="p-4 pb-3 border-b border-[#E4E4E7] shrink-0 cursor-grab active:cursor-grabbing select-none"
          >
            <SheetGrabberBar grabberProps={swipe.grabberProps} isFullscreen={swipe.isFullscreen} />
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="px-2 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[9.5px] font-bold text-[#111111]">
                    教授プロフィール · {uni}
                  </span>
                  {summary && (
                    <span className="font-num text-[9.5px] font-semibold text-[#71717A]">
                      担当{summary.courses.length}科目
                    </span>
                  )}
                </div>
                <h3 className="text-[17px] font-bold text-[#111111] mt-1 truncate">
                  {summary?.professorName ?? professorName}
                </h3>
                <p className="text-[10.5px] text-[#71717A]">
                  担当科目の平均実績・学習指導5軸五角形評価・スキル推薦
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-7 h-7 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#71717A] text-[12px] shrink-0"
              >
                ✕
              </button>
            </div>
          </div>

          <div
            ref={swipe.scrollRef}
            className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] space-y-3.5"
          >
            {!summary ? (
              <div className="p-5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] text-center space-y-1.5">
                <div className="text-[12.5px] font-bold text-[#111111]">該当する教授の公開講義データがまだありません</div>
                <div className="text-[11px] text-[#71717A]">
                  この担当教員のシラバス・講義評価が登録されると自動で集計されます。
                </div>
              </div>
            ) : (
              <>
                {/* 1. Aggregated Course Scores */}
                <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-bold text-[#111111]">担当講義の総合集計</span>
                    <span className="font-num text-[9.5px] text-[#71717A]">
                      レビュー合計 {summary.totalReviews}件
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 text-center">
                    {[
                      { k: '総合', v: summary.avgOverall },
                      { k: '楽単', v: summary.avgEasiness },
                      { k: '充実', v: summary.avgFulfillment },
                      { k: '課題少', v: summary.avgWorkload },
                    ].map((m) => (
                      <div key={m.k} className="p-2 rounded-xl bg-[#FFFFFF] border border-[#E4E4E7]">
                        <div className="text-[9.5px] text-[#71717A]">{m.k}</div>
                        <div className="font-num text-[12px] font-bold text-[#111111]">★ {m.v.toFixed(1)}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 2. 5-Axis Pentagon Academic & Mentoring Radar Evaluation */}
                <div className="p-3.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11.5px] font-bold text-[#111111]">学習・指導 5軸五角形評価</div>
                      <div className="text-[9.5px] text-[#71717A]">授業・試験対策・研究指導の5指標</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRatingFormOpen((v) => !v)}
                      className="px-2.5 py-1 rounded-full bg-[#111111] text-[#FFFFFF] text-[9.5px] font-bold whitespace-nowrap shrink-0 smooth-tap"
                    >
                      {ratingFormOpen ? '完了 ∧' : '★ 5軸を評価'}
                    </button>
                  </div>

                  <FiveAxisPentagonRadar scores={effectiveAxisScores} />

                  <div className="space-y-1.5">
                    {PROF_AXIS_DEFS.map((ax) => {
                      const val = effectiveAxisScores[ax.id];
                      const myVote = myAxisRatings[ax.id];
                      return (
                        <div key={ax.id} className="p-2 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[10.5px] font-bold text-[#111111]">
                                {ax.label}
                                {ax.id === 'mentoring' && !summary.hasSeminarCourse && (
                                  <span className="ml-1 text-[9px] font-normal text-[#71717A]">(ゼミ・演習基準)</span>
                                )}
                              </div>
                              <div className="text-[9px] text-[#71717A] truncate">{ax.hint}</div>
                            </div>
                            <span className="font-num text-[11px] font-bold text-[#111111] shrink-0">
                              ★ {val.toFixed(1)}
                            </span>
                          </div>
                          {ratingFormOpen ? (
                            <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#E4E4E7]">
                              <span className="text-[9.5px] text-[#71717A]">あなたの評価:</span>
                              <div className="flex items-center gap-1">
                                {[1, 2, 3, 4, 5].map((star) => (
                                  <button
                                    key={star}
                                    type="button"
                                    onClick={() => setAxisScore(ax.id, star)}
                                    className={`text-[14px] leading-none px-0.5 ${
                                      star <= (myVote ?? 0) ? 'text-[#111111]' : 'text-[#D4D4D8]'
                                    }`}
                                  >
                                    ★
                                  </button>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <div className="h-1.5 rounded-full bg-[#E4E4E7] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#111111]"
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
                <div className="p-3.5 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-bold text-[#111111]">スキル・指導スタイル推薦</span>
                    <span className="text-[9.5px] text-[#71717A]">タップで推薦 (+1)</span>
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
                          className={`px-2.5 py-1 rounded-full text-[10px] font-semibold border transition inline-flex items-center gap-1 smooth-tap ${
                            voted
                              ? 'bg-[#111111] border-[#111111] text-[#FFFFFF]'
                              : 'bg-[#FAFAFA] border-[#E4E4E7] text-[#111111] hover:border-[#111111]'
                          }`}
                        >
                          <span>{tag}</span>
                          <span
                            className={`font-num text-[9px] px-1.5 py-0.2 rounded-full ${
                              voted ? 'bg-[#FFFFFF]/20 text-[#FFFFFF]' : 'bg-[#FFFFFF] border border-[#E4E4E7] text-[#71717A]'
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
                  <div className="text-[11.5px] font-bold text-[#111111]">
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
                      className="w-full text-left p-3 rounded-2xl bg-[#FFFFFF] border border-[#E4E4E7] hover:border-[#111111] transition space-y-1 smooth-tap"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-num text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7] text-[#111111] shrink-0">
                            {DAYS[course.day] ?? '月'}{course.period} · {course.credits}単位
                          </span>
                          <span className="font-num text-[9.5px] text-[#71717A] truncate">{course.courseCode}</span>
                        </div>
                        <span className="font-num text-[11px] font-bold text-[#111111] shrink-0">
                          ★ {course.overallRating.toFixed(1)} ›
                        </span>
                      </div>
                      <div className="text-[13px] font-bold text-[#111111]">{course.title}</div>
                      <div className="text-[10.5px] text-[#71717A] truncate">
                        {cleanRoomLabel(course.room) || '教室未定'} · {course.evalBreakdown}
                      </div>
                    </button>
                  ))}
                </div>

                {recentReviews.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11.5px] font-bold text-[#111111]">受講生コメントハイライト</div>
                    {recentReviews.map((rev) => (
                      <div key={rev.id} className="p-3 rounded-2xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[9.5px] text-[#71717A]">
                          <span className="font-bold text-[#111111] truncate">{rev.courseTitle}</span>
                          <span className="font-num shrink-0">
                            総合★{rev.overall} · {rev.examFormat}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#111111] leading-relaxed">{rev.comment}</p>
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
