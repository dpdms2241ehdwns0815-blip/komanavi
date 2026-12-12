

import { getUniversityId } from '@/lib/komanaviService';
import { readCachedJson, writeCachedJson } from '@/lib/localJsonCache';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export interface TutorPredictedQuestion {
  id: string;
  weekNum: number;
  qType: '論述' | '択一' | '比較・記述';
  weightLabel: string;
  question: string;
  choices?: string[];
  correctChoiceIdx?: number;
  modelAnswer: string;
  deductionPoints: string[];
  rubricKeywords: string[];
  needsReview?: boolean;
  mastered?: boolean;
}

export interface TutorConceptBlock {
  topic: string;
  explanation: string;
  keywords: string[];
}

export interface TutorPastExamDiff {
  scopeChanges: string[];
  carryInChange: string;
  priorityAdvice: string;
}

export interface TutorWeekAnalysisRecord {
  weekNum: number;
  analyzedAt: string;
  rawPurged: boolean;
  professorHighlights: string[];
  coreConcepts: TutorConceptBlock[];
  predictedQuestions: TutorPredictedQuestion[];
  pastExamDiff: TutorPastExamDiff;
  extractedSignal: {
    emphasizedTopics: string[];
    carryInRule: string | null;
    examFormatSignal: string | null;
    scopeChangeNote: string | null;
  };
  modelLabel: string;
}

export interface CourseExamSignalAggregate {
  universityId: string;
  courseCode: string;
  signalCount: number;
  activeUpdateUnlocked: boolean; // true when >= 3 signals accumulated
  topTopics: string[];
  latestCarryInRule: string | null;
  latestExamFormat: string | null;
  latestScopeChange: string | null;
  updatedAt: string;
}

const TUTOR_NOTEBOOK_STORAGE_KEY = 'komanavi_ai_tutor_notebooks_v1';
const EXAM_SIGNALS_STORAGE_KEY = 'komanavi_course_exam_signals_v1';

function buildCourseKey(uni: string, courseCodeOrTitle: string): string {
  return `${getUniversityId(uni)}::${courseCodeOrTitle.trim().toUpperCase()}`;
}

export function loadTutorWeekRecords(
  uni: string,
  courseCodeOrTitle: string
): Record<number, TutorWeekAnalysisRecord> {
  if (typeof window === 'undefined') return {};
  const all = readCachedJson<Record<string, Record<number, TutorWeekAnalysisRecord>>>(
    TUTOR_NOTEBOOK_STORAGE_KEY,
    {}
  );
  return all[buildCourseKey(uni, courseCodeOrTitle)] ?? {};
}

export function saveTutorWeekRecord(
  uni: string,
  courseCodeOrTitle: string,
  record: TutorWeekAnalysisRecord
): Record<number, TutorWeekAnalysisRecord> {
  if (typeof window === 'undefined') return { [record.weekNum]: record };
  const all = {
    ...readCachedJson<Record<string, Record<number, TutorWeekAnalysisRecord>>>(
      TUTOR_NOTEBOOK_STORAGE_KEY,
      {}
    ),
  };
  const cKey = buildCourseKey(uni, courseCodeOrTitle);
  const nextCourse = { ...(all[cKey] ?? {}), [record.weekNum]: record };
  all[cKey] = nextCourse;
  writeCachedJson(TUTOR_NOTEBOOK_STORAGE_KEY, all);
  if (isSupabaseConfigured && supabase) {
    void (async () => {
      try {
        const { data: sess } = await supabase.auth.getSession();
        const uid = sess.session?.user?.id;
        if (!uid) return;
        await supabase.from('ai_tutor_notebooks').upsert({
          user_id: uid,
          course_key: cKey,
          records: nextCourse,
          updated_at: new Date().toISOString(),
        });
      } catch {
        // non-fatal local cache fallback
      }
    })();
  }
  return nextCourse;
}

interface StoredSignalItem {
  contributorId: string;
  weekNum: number;
  emphasizedTopics: string[];
  carryInRule: string | null;
  examFormatSignal: string | null;
  scopeChangeNote: string | null;
  createdAt: string;
}

export function getAggregatedCourseExamSignals(
  uni: string,
  courseCodeOrTitle: string
): CourseExamSignalAggregate {
  const universityId = getUniversityId(uni);
  const courseCode = courseCodeOrTitle.trim().toUpperCase();
  const key = `${universityId}::${courseCode}`;
  let list: StoredSignalItem[] = [];

  if (typeof window !== 'undefined') {
    const map = readCachedJson<Record<string, StoredSignalItem[]>>(EXAM_SIGNALS_STORAGE_KEY, {});
    list = map[key] ?? [];
  }

  return aggregateSignalItems(universityId, courseCode, list);
}

function aggregateSignalItems(
  universityId: string,
  courseCode: string,
  list: StoredSignalItem[]
): CourseExamSignalAggregate {
  const topicFreq: Record<string, number> = {};
  let latestCarryInRule: string | null = null;
  let latestExamFormat: string | null = null;
  let latestScopeChange: string | null = null;

  list.forEach((s) => {
    s.emphasizedTopics.forEach((t) => {
      const clean = t.trim();
      if (clean) topicFreq[clean] = (topicFreq[clean] ?? 0) + 1;
    });
    if (s.carryInRule) latestCarryInRule = s.carryInRule;
    if (s.examFormatSignal) latestExamFormat = s.examFormatSignal;
    if (s.scopeChangeNote) latestScopeChange = s.scopeChangeNote;
  });

  const topTopics = Object.entries(topicFreq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([t]) => t);

  return {
    universityId,
    courseCode,
    signalCount: list.length,
    activeUpdateUnlocked: list.length >= 3,
    topTopics,
    latestCarryInRule,
    latestExamFormat,
    latestScopeChange,
    updatedAt: list[list.length - 1]?.createdAt ?? new Date().toISOString(),
  };
}

export async function fetchRemoteCourseExamSignals(
  uni: string,
  courseCodeOrTitle: string
): Promise<CourseExamSignalAggregate> {
  const localAgg = getAggregatedCourseExamSignals(uni, courseCodeOrTitle);
  if (!isSupabaseConfigured || !supabase) return localAgg;
  try {
    const { data, error } = await supabase
      .from('course_exam_signals')
      .select('contributor_hash, week_num, emphasized_topics, carry_in_rule, exam_format_signal, scope_change_note, created_at')
      .eq('university_id', localAgg.universityId)
      .eq('course_code', localAgg.courseCode)
      .order('created_at', { ascending: true })
      .limit(100);
    if (error || !data || data.length === 0) return localAgg;

    const mergedMap = new Map<string, StoredSignalItem>();
    if (typeof window !== 'undefined') {
      const map = readCachedJson<Record<string, StoredSignalItem[]>>(EXAM_SIGNALS_STORAGE_KEY, {});
      for (const item of map[`${localAgg.universityId}::${localAgg.courseCode}`] ?? []) {
        mergedMap.set(`${item.contributorId}::${item.weekNum}`, item);
      }
    }
    for (const row of data) {
      const k = `${row.contributor_hash}::${row.week_num}`;
      mergedMap.set(k, {
        contributorId: String(row.contributor_hash),
        weekNum: Number(row.week_num ?? 1),
        emphasizedTopics: Array.isArray(row.emphasized_topics) ? (row.emphasized_topics as string[]) : [],
        carryInRule: (row.carry_in_rule as string | null) ?? null,
        examFormatSignal: (row.exam_format_signal as string | null) ?? null,
        scopeChangeNote: (row.scope_change_note as string | null) ?? null,
        createdAt: String(row.created_at ?? new Date().toISOString()),
      });
    }
    const mergedList = Array.from(mergedMap.values());
    if (typeof window !== 'undefined') {
      const map = {
        ...readCachedJson<Record<string, StoredSignalItem[]>>(EXAM_SIGNALS_STORAGE_KEY, {}),
        [`${localAgg.universityId}::${localAgg.courseCode}`]: mergedList,
      };
      writeCachedJson(EXAM_SIGNALS_STORAGE_KEY, map);
    }
    return aggregateSignalItems(localAgg.universityId, localAgg.courseCode, mergedList);
  } catch {
    return localAgg;
  }
}

async function hashContributorAnon(seed: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`koma_sig::${seed}`));
    return Array.from(new Uint8Array(buf))
      .slice(0, 8)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return `anon_${Math.abs(seed.length * 2654435761).toString(16)}`;
}

/**
 * Saves ONLY de-identified exam metadata signals (`course_exam_signals`).
 * Raw PDFs, transcripts, and photos are never persisted.
 */
export async function recordAnonymousCourseExamSignal(params: {
  uni: string;
  courseCodeOrTitle: string;
  weekNum: number;
  userId?: string | null;
  emphasizedTopics: string[];
  carryInRule: string | null;
  examFormatSignal: string | null;
  scopeChangeNote: string | null;
}): Promise<CourseExamSignalAggregate> {
  const universityId = getUniversityId(params.uni);
  const courseCode = params.courseCodeOrTitle.trim().toUpperCase();
  const key = `${universityId}::${courseCode}`;
  const contributorHash = await hashContributorAnon(`${params.userId || 'local'}_${params.weekNum}`);

  if (typeof window !== 'undefined') {
    const prevMap = readCachedJson<Record<string, StoredSignalItem[]>>(EXAM_SIGNALS_STORAGE_KEY, {});
    const existing = prevMap[key] ?? [];
    const filtered = existing.filter(
      (x) => !(x.contributorId === contributorHash && x.weekNum === params.weekNum)
    );
    filtered.push({
      contributorId: contributorHash,
      weekNum: params.weekNum,
      emphasizedTopics: params.emphasizedTopics.slice(0, 5),
      carryInRule: params.carryInRule,
      examFormatSignal: params.examFormatSignal,
      scopeChangeNote: params.scopeChangeNote,
      createdAt: new Date().toISOString(),
    });
    writeCachedJson(EXAM_SIGNALS_STORAGE_KEY, { ...prevMap, [key]: filtered });
  }

  // Non-blocking remote anonymous insert when authenticated
  if (isSupabaseConfigured && supabase) {
    void (async () => {
      try {
        const { data: sess } = await supabase.auth.getSession();
        if (!sess.session) return;
        await supabase.from('course_exam_signals').insert({
          university_id: universityId,
          course_code: courseCode,
          academic_year: 2026,
          week_num: params.weekNum,
          contributor_hash: contributorHash,
          emphasized_topics: params.emphasizedTopics.slice(0, 5),
          carry_in_rule: params.carryInRule,
          exam_format_signal: params.examFormatSignal,
          scope_change_note: params.scopeChangeNote,
        });
      } catch {
        // ignore if migration not yet applied remotely
      }
    })();
  }

  return getAggregatedCourseExamSignals(params.uni, params.courseCodeOrTitle);
}
