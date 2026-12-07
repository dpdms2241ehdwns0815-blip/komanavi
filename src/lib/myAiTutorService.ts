import { callUserByokAi, detectByokProviderFromKey, generateWithPreferredAi } from '@/lib/aiClient';
import { getUniversityId } from '@/lib/komanaviService';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { coerceCourseTextField } from '@/lib/textNormalize';
import type { ByokAiProvider } from '@/types/komanavi';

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

// Strictly BYOK-only: never expose or consume app-level Gemini key inside My AI Tutor
const APP_DEFAULT_GEMINI_KEY = '';

const EMPHASIS_TRIGGER_RE =
  /(試験に出|テストに出|期末に出|必出|重要|ポイント|覚えて|配点|減点|持ち込み|持込|ここ出ます|頻出|判例|定義|比較)/;

export function isProfessorEmphasisLine(text: string): boolean {
  return EMPHASIS_TRIGGER_RE.test(text);
}

function buildCourseKey(uni: string, courseCodeOrTitle: string): string {
  return `${getUniversityId(uni)}::${courseCodeOrTitle.trim().toUpperCase()}`;
}

export function loadTutorWeekRecords(
  uni: string,
  courseCodeOrTitle: string
): Record<number, TutorWeekAnalysisRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(TUTOR_NOTEBOOK_STORAGE_KEY);
    if (!raw) return {};
    const all = JSON.parse(raw) as Record<string, Record<number, TutorWeekAnalysisRecord>>;
    return all[buildCourseKey(uni, courseCodeOrTitle)] ?? {};
  } catch {
    return {};
  }
}

export function saveTutorWeekRecord(
  uni: string,
  courseCodeOrTitle: string,
  record: TutorWeekAnalysisRecord
): Record<number, TutorWeekAnalysisRecord> {
  if (typeof window === 'undefined') return { [record.weekNum]: record };
  try {
    const raw = window.localStorage.getItem(TUTOR_NOTEBOOK_STORAGE_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, Record<number, TutorWeekAnalysisRecord>>) : {};
    const cKey = buildCourseKey(uni, courseCodeOrTitle);
    const nextCourse = { ...(all[cKey] ?? {}), [record.weekNum]: record };
    all[cKey] = nextCourse;
    window.localStorage.setItem(TUTOR_NOTEBOOK_STORAGE_KEY, JSON.stringify(all));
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
  } catch {
    return { [record.weekNum]: record };
  }
}

export async function fetchRemoteTutorWeekRecords(
  uni: string,
  courseCodeOrTitle: string
): Promise<Record<number, TutorWeekAnalysisRecord>> {
  const local = loadTutorWeekRecords(uni, courseCodeOrTitle);
  if (!isSupabaseConfigured || !supabase) return local;
  try {
    const { data: sess } = await supabase.auth.getSession();
    const uid = sess.session?.user?.id;
    if (!uid) return local;
    const cKey = buildCourseKey(uni, courseCodeOrTitle);
    const { data, error } = await supabase
      .from('ai_tutor_notebooks')
      .select('records')
      .eq('user_id', uid)
      .eq('course_key', cKey)
      .maybeSingle();
    if (error || !data?.records || typeof data.records !== 'object') return local;
    const merged = { ...(data.records as Record<number, TutorWeekAnalysisRecord>), ...local };
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(TUTOR_NOTEBOOK_STORAGE_KEY);
        const all = raw ? (JSON.parse(raw) as Record<string, Record<number, TutorWeekAnalysisRecord>>) : {};
        all[cKey] = merged;
        window.localStorage.setItem(TUTOR_NOTEBOOK_STORAGE_KEY, JSON.stringify(all));
      } catch {
        // ignore quota
      }
    }
    return merged;
  } catch {
    return local;
  }
}

export function toggleQuestionStatusInStorage(
  uni: string,
  courseCodeOrTitle: string,
  weekNum: number,
  questionId: string,
  patch: { needsReview?: boolean; mastered?: boolean }
): Record<number, TutorWeekAnalysisRecord> {
  const current = loadTutorWeekRecords(uni, courseCodeOrTitle);
  const weekRec = current[weekNum];
  if (!weekRec) return current;
  const updated: TutorWeekAnalysisRecord = {
    ...weekRec,
    predictedQuestions: weekRec.predictedQuestions.map((q) =>
      q.id === questionId ? { ...q, ...patch } : q
    ),
  };
  return saveTutorWeekRecord(uni, courseCodeOrTitle, updated);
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
    try {
      const raw = window.localStorage.getItem(EXAM_SIGNALS_STORAGE_KEY);
      const map = raw ? (JSON.parse(raw) as Record<string, StoredSignalItem[]>) : {};
      list = map[key] ?? [];
    } catch {
      list = [];
    }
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
      try {
        const raw = window.localStorage.getItem(EXAM_SIGNALS_STORAGE_KEY);
        const map = raw ? (JSON.parse(raw) as Record<string, StoredSignalItem[]>) : {};
        for (const item of map[`${localAgg.universityId}::${localAgg.courseCode}`] ?? []) {
          mergedMap.set(`${item.contributorId}::${item.weekNum}`, item);
        }
      } catch {
        // ignore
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
      try {
        const raw = window.localStorage.getItem(EXAM_SIGNALS_STORAGE_KEY);
        const map = raw ? (JSON.parse(raw) as Record<string, StoredSignalItem[]>) : {};
        map[`${localAgg.universityId}::${localAgg.courseCode}`] = mergedList;
        window.localStorage.setItem(EXAM_SIGNALS_STORAGE_KEY, JSON.stringify(map));
      } catch {
        // ignore
      }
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
    try {
      const raw = window.localStorage.getItem(EXAM_SIGNALS_STORAGE_KEY);
      const map = raw ? (JSON.parse(raw) as Record<string, StoredSignalItem[]>) : {};
      const existing = map[key] ?? [];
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
      map[key] = filtered;
      window.localStorage.setItem(EXAM_SIGNALS_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // ignore quota
    }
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

/**
 * Downscales board/handout photo to <=1024px JPEG (0.76) for fast multimodal upload,
 * ready to be discarded immediately after inference.
 */
export async function compressLecturePhotoForAi(file: File): Promise<string> {
  const raw = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result ?? ''));
    r.onerror = () => reject(new Error('read failed'));
    r.readAsDataURL(file);
  });
  if (typeof window === 'undefined' || !raw.startsWith('data:image/')) return raw;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(raw);
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.76));
    };
    img.onerror = () => resolve(raw);
    img.src = raw;
  });
}

export function buildSampleLectureInputs(courseTitle: string, weekNum: number): {
  transcript: string;
  emphasizedLines: string[];
  resumeText: string;
} {
  const isLaw = /(法|憲法|民法|刑法)/.test(courseTitle);
  const isEcon = /(経済|経営|商|会計|マクロ|ミクロ)/.test(courseTitle);
  const isData = /(データ|情報|統計|AI|アルゴリズム|プログラミング)/.test(courseTitle);

  if (isLaw) {
    const lines = [
      `[04:12] 本日の第${weekNum}回は意思表示の瑕疵と第三者保護要件を中心に解説します。`,
      `[14:35] ★教授強調: 94条2項の類推適用における「善意・無過失」の判断基準は期末試験の事例論述で必出です。`,
      `[28:10] 判例の規範定立とあてはめを分けて書かないと大きく減点するので注意してください。`,
      `[41:50] ★教授強調: 今年の期末試験はポケット六法のみ持込可、書き込みのある六法や自筆ノートは持込不可に変更します。`,
    ];
    return {
      transcript: lines.join('\n'),
      emphasizedLines: [lines[1], lines[3]],
      resumeText: `[p.1] 第${weekNum}回配布レジュメ：虚偽表示（94条）と権利外観法理 / 重要判例：最判昭和45年9月22日 / 論述構成：①条文摘示 ②保護要件（外観の存在・帰責性・信頼） ③事案へのあてはめ`,
    };
  }
  if (isEcon) {
    const lines = [
      `[05:20] 第${weekNum}回はIS-LM分析と財政・金融政策の効果比較を扱います。`,
      `[19:05] ★教授強調: 流動性の罠が生じる局面での財政政策と金融政策の有効性比較は期末試験に出ます。`,
      `[35:40] グラフのシフト方向だけでなく、利子率と投資への波及経路を文章で説明できるようにしてください。`,
      `[48:15] ★教授強調: 今期は計算小問2題＋論述1題の構成で、電卓・資料の持ち込みは不可です。`,
    ];
    return {
      transcript: lines.join('\n'),
      emphasizedLines: [lines[1], lines[3]],
      resumeText: `[p.1] 第${weekNum}回レジュメ：財市場均衡（IS曲線）と貨幣市場均衡（LM曲線）/ クラウディング・アウト発生条件と政策ミックス`,
    };
  }
  if (isData) {
    const lines = [
      `[03:40] 第${weekNum}回は回帰分析・決定係数と過学習（Overfitting）の防止手法を学びます。`,
      `[17:25] ★教授強調: 訓練誤差と汎化誤差の違い、交差検証（Cross-Validation）の手順は期末テストで必ず出題します。`,
      `[33:10] p値の誤用（「帰無仮説が正しい確率」と誤答するケース）は毎年減点対象になります。`,
      `[46:00] ★教授強調: 今期の試験はA4自筆ノート1枚（両面可・印刷不可）のみ持込可とします。`,
    ];
    return {
      transcript: lines.join('\n'),
      emphasizedLines: [lines[1], lines[3]],
      resumeText: `[p.1] 第${weekNum}回資料：最小二乗法・決定係数 R^2・正則化（Lasso / Ridge）とk分割交差検証の基礎`,
    };
  }

  const lines = [
    `[04:15] 第${weekNum}回は「${courseTitle}」の主要理論フレームワークと実証事例を整理します。`,
    `[18:40] ★教授強調: 配布レジュメ第2節の対比表と専門用語の定義は期末試験の記述問題に出題します。`,
    `[34:20] 単なる用語暗記ではなく、具体例を1つ挙げて論理展開しないと満点にはなりません。`,
    `[47:10] ★教授強調: 今期は自筆ノートのみ持込可（プリント貼付は不可）で実施します。`,
  ];
  return {
    transcript: lines.join('\n'),
    emphasizedLines: [lines[1], lines[3]],
    resumeText: `[p.1] 第${weekNum}回レジュメ：${courseTitle} 核心概念の定義・先行研究の対比・ケーススタディ要点整理`,
  };
}

function buildHighPrecisionLocalAnalysis(params: {
  courseTitle: string;
  professor: string;
  weekNum: number;
  evalBreakdown: string;
  examInfo: string;
  pastTips: string[];
  reviewNotes: string[];
  transcript: string;
  emphasizedLines: string[];
  resumeText: string;
}): Omit<TutorWeekAnalysisRecord, 'analyzedAt' | 'rawPurged' | 'modelLabel'> {
  const {
    courseTitle,
    professor,
    weekNum,
    evalBreakdown,
    examInfo,
    transcript,
    emphasizedLines,
    resumeText,
  } = params;

  const combinedRaw = `${transcript}\n${resumeText}`;
  const carryMatch = combinedRaw.match(/(ポケット六法のみ持込可|六法[^\n。]*持込可|A4自筆ノート[^\n。]*持込可|自筆ノート[^\n。]*持込可|持込不可|持ち込みは不可)/);
  const detectedCarryIn = carryMatch
    ? carryMatch[1]
    : examInfo.includes('持込')
      ? examInfo
      : 'シラバス・初回案内基準（要確認）';

  const isEssay = /(論述|記述|レポート|事例)/.test(`${examInfo} ${evalBreakdown} ${combinedRaw}`);
  const mainQType: '論述' | '択一' | '比較・記述' = isEssay ? '論述' : '比較・記述';

  const highlights =
    emphasizedLines.length > 0
      ? emphasizedLines.map((l) => l.replace(/^\[\d{2}:\d{2}\]\s*(★教授強調:\s*)?/, '').trim())
      : [
          `第${weekNum}回で扱った基本定義と対比構造の正確な記述（評価基準: ${evalBreakdown}）`,
          `単なる暗記ではなく「定義 → 根拠・メカニズム → 具体例/あてはめ」の3段構成で解答すること`,
        ];

  const resumeSnippet = resumeText.replace(/\[p\.\d+\]\s*/g, '').trim().slice(0, 140);
  const transcriptSnippet = transcript
    .split('\n')
    .map((l) => l.replace(/^\[\d{2}:\d{2}\]\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(' ');

  const coreConcepts: TutorConceptBlock[] = [
    {
      topic: `第${weekNum}回 核心テーマと定義整理`,
      explanation:
        resumeSnippet ||
        transcriptSnippet ||
        `${courseTitle}（${professor}）第${weekNum}回の主要概念と評価直結論点の整理です。`,
      keywords: ['基本定義', '論理展開', '重要概念'],
    },
    {
      topic: '高評価答案の構成フレームワーク',
      explanation:
        '結論を冒頭1文目で明示し、授業内で示された基準・根拠を引用した上で具体例（または事案）へあてはめる構成が最も安定します。',
      keywords: ['結論先出し', '根拠明示', '減点回避'],
    },
  ];

  const baseId = `wq_${weekNum}_${Date.now().toString(36)}`;
  const predictedQuestions: TutorPredictedQuestion[] = [
    {
      id: `${baseId}_1`,
      weekNum,
      qType: mainQType,
      weightLabel: '配点大 · 本命',
      question: `【第${weekNum}回・最重要論点】${highlights[0]}について、基本定義と成立要件（またはメカニズム）を明示した上で具体的に論じなさい。`,
      modelAnswer: `①まず対象概念の定義を正確に述べ、②授業で強調された要件・波及経路を段階的に示した上で、③具体的な事例・ケースに当てはめて結論を導く。`,
      deductionPoints: [
        '定義を省略して結論や感覚的な意見だけを書くこと',
        '要件の列挙にとどまり、具体例・事案へのあてはめが欠落すること',
      ],
      rubricKeywords: ['定義の明示', '要件・根拠の論理接続', '具体例へのあてはめ'],
    },
    {
      id: `${baseId}_2`,
      weekNum,
      qType: '比較・記述',
      weightLabel: '配点中 · 頻出対比',
      question: `第${weekNum}回の講義資料で対比された2つの概念（または原則と例外）の相違点を2点挙げ、それぞれが適用される条件を説明しなさい。`,
      modelAnswer: `原則形態の趣旨を述べた上で、例外・対概念が必要となる背景（不都合の回避や前提条件の違い）を対比軸を揃えて記述する。`,
      deductionPoints: ['一方の説明のみに終始し、比較軸（何がどう異なるか）が不明確な記述'],
      rubricKeywords: ['原則と例外の区別', '適用条件の対比'],
    },
    {
      id: `${baseId}_3`,
      weekNum,
      qType: '択一',
      weightLabel: '基礎確認 · 必答',
      question: `「${courseTitle}」第${weekNum}回の講義内容および試験・評価上の注意点として、最も適切なものはどれか。`,
      choices: [
        '結論だけでなく、講義で扱った定義・根拠とプロセスを明記して解答する',
        '専門用語の定義は採点対象外のため省略してよい',
        '配布レジュメの太字箇所や授業中の強調事項は期末試験の範囲外である',
        '持込条件は自己判断でプリント類を持ち込んでよい',
      ],
      correctChoiceIdx: 0,
      modelAnswer: '正解は1。採点では結論の妥当性以上に「定義→根拠→結論」のプロセスが重視されます。',
      deductionPoints: ['用語定義の曖昧さや、持込ルール違反による失格リスク'],
      rubricKeywords: ['定義重視', 'プロセス採点'],
    },
    {
      id: `${baseId}_4`,
      weekNum,
      qType: '択一',
      weightLabel: '基礎確認 · ルール',
      question: `今期の「${courseTitle}」における試験準備・持込条件の対応として適切なものはどれか。`,
      choices: [
        `確認された条件（${detectedCarryIn}）を厳守し、許可範囲内で索引・復習を整える`,
        '昨年度の噂だけを頼りに未許可の資料を持ち込む',
        '出席・平常点の評価比率を確認せず期末試験のみに頼る',
        '減点対象となる典型的な誤答パターンを確認しない',
      ],
      correctChoiceIdx: 0,
      modelAnswer: `正解は1。今期条件「${detectedCarryIn}」に合わせて事前準備を行うことが必須です。`,
      deductionPoints: ['年度による持込条件変更の見落とし'],
      rubricKeywords: ['持込条件遵守', '評価配分確認'],
    },
    {
      id: `${baseId}_5`,
      weekNum,
      qType: '論述',
      weightLabel: '応用 · S/A+分岐',
      question: `第${weekNum}回のテーマに関連して、授業内で指摘された「受講生が陥りやすい誤解・減点パターン」を挙げ、正しい論理構成で解説しなさい。`,
      modelAnswer: `典型的な誤解の原因（前提条件の混同など）を指摘し、講義レジュメの定義に立ち返って正確な因果関係・規範を説明する。`,
      deductionPoints: ['因果関係と相関関係、または原則要件と例外要件を取り違えること'],
      rubricKeywords: ['誤答パターンの回避', '正確な概念定義'],
    },
  ];

  const scopeChangeNote = `第${weekNum}回講義にて「${highlights[0].slice(0, 38)}」が重点範囲として強調`;

  return {
    weekNum,
    professorHighlights: highlights,
    coreConcepts,
    predictedQuestions,
    pastExamDiff: {
      scopeChanges: [
        `今期第${weekNum}回では「${highlights[0].slice(0, 42)}」が重点論点として扱われています。`,
        `従来の評価基準（${evalBreakdown}）に加え、授業内の口頭補足・減点注意箇所の比重が高まっています。`,
      ],
      carryInChange: `持込・実施条件: ${detectedCarryIn}（従来情報: ${examInfo || 'シラバス準拠'}）`,
      priorityAdvice: `まず第${weekNum}回の「★強調ポイント」と予想問題問1・問2の模範解答フレームを10分で復習してください。`,
    },
    extractedSignal: {
      emphasizedTopics: highlights.map((h) => h.slice(0, 32)).slice(0, 3),
      carryInRule: detectedCarryIn,
      examFormatSignal: examInfo || evalBreakdown,
      scopeChangeNote,
    },
  };
}

/**
 * Runs unified 10x AI Lecture Analysis (<10s) combining:
 * [Live Transcript + Resume PDF Text + Board Photos] + [Syllabus + Past Exam 8 Tips + Student Reviews + Collective Signals]
 * and immediately purges raw inputs via caller cleanup.
 */
export async function analyzeLectureMaterialsWithAi(params: {
  uni: string;
  courseCodeOrTitle: string;
  courseTitle: string;
  professor: string;
  weekNum: number;
  evalBreakdown: unknown;
  examInfo: unknown;
  attendancePolicy?: unknown;
  pastTips: string[];
  reviewComments: string[];
  transcript: string;
  emphasizedLines: string[];
  resumeText: string;
  photoDataUrls: string[];
  userId?: string | null;
  byokProvider?: ByokAiProvider;
  byokApiKey?: string;
}): Promise<{
  record: TutorWeekAnalysisRecord;
  signalAggregate: CourseExamSignalAggregate;
}> {
  const evalStr = coerceCourseTextField(params.evalBreakdown, '公開シラバス準拠');
  const examStr = coerceCourseTextField(params.examInfo, '期末試験・レポート');
  const existingSignals = getAggregatedCourseExamSignals(params.uni, params.courseCodeOrTitle);

  const fallback = buildHighPrecisionLocalAnalysis({
    courseTitle: params.courseTitle,
    professor: params.professor,
    weekNum: params.weekNum,
    evalBreakdown: evalStr,
    examInfo: examStr,
    pastTips: params.pastTips,
    reviewNotes: params.reviewComments,
    transcript: params.transcript,
    emphasizedLines: params.emphasizedLines,
    resumeText: params.resumeText,
  });

  const systemPrompt =
    '日本の大学講義の学習解析AIです。録音字幕・レジュメ抽出文・シラバス・過去問傾向を統合し、著作権を侵害せず（原文丸写し禁止）厳密なJSONのみを出力してください。';

  const promptText = [
    `【講義情報】${params.uni} / ${params.courseTitle}（${params.professor}）第${params.weekNum}回`,
    `評価配分: ${evalStr} / 試験情報: ${examStr}`,
    params.pastTips.length > 0 ? `既存過去問傾向: ${params.pastTips.slice(0, 3).join(' / ')}` : '',
    params.reviewComments.length > 0 ? `先輩レビュー傾向: ${params.reviewComments.slice(0, 4).join(' / ')}` : '',
    existingSignals.topTopics.length > 0 ? `今期受講生シグナル: ${existingSignals.topTopics.join('・')}` : '',
    params.emphasizedLines.length > 0 ? `【★授業中の教授強調発言】\n${params.emphasizedLines.join('\n')}` : '',
    params.transcript.trim() ? `【講義録音字幕】\n${params.transcript.slice(0, 3500)}` : '',
    params.resumeText.trim() ? `【レジュメPDF抽出テキスト】\n${params.resumeText.slice(0, 3500)}` : '',
    `以下のJSONスキーマで出力してください（予想問題は5〜7問、うち択一2問以上＋論述/比較3問以上）:`,
    `{
  "professorHighlights": ["教授が試験に出る・重要と強調した要点1", "要点2"],
  "coreConcepts": [{"topic":"見出し","explanation":"わかりやすい解説(80〜150字)","keywords":["語句1","語句2"]}],
  "predictedQuestions": [
    {
      "qType": "論述 または 択一 または 比較・記述",
      "weightLabel": "配点大・本命 など",
      "question": "問題文",
      "choices": ["選択肢1","選択肢2","選択肢3","選択肢4"],
      "correctChoiceIdx": 0,
      "modelAnswer": "模範解答・解説",
      "deductionPoints": ["減点ポイント1","減点ポイント2"],
      "rubricKeywords": ["採点キーワード1","採点キーワード2"]
    }
  ],
  "pastExamDiff": {
    "scopeChanges": ["例年傾向と今期講義範囲の比較1", "比較2"],
    "carryInChange": "持込条件（六法・自筆ノート等）の確認と変化",
    "priorityAdvice": "最優先の学習アクション"
  },
  "extractedSignal": {
    "emphasizedTopics": ["匿名集約用の出題トピックタグ(最大3個、個人名・著作物除外)"],
    "carryInRule": "持込ルール短文 または null",
    "examFormatSignal": "試験形式短文 または null",
    "scopeChangeNote": "範囲変化メモ(40字以内) または null"
  }
}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  let parsedAi: Record<string, unknown> | null = null;
  let modelLabel = '講義統合アナライザー';

  const userKey = (params.byokApiKey ?? '').trim();
  const activeGeminiKey =
    (userKey && (params.byokProvider ?? detectByokProviderFromKey(userKey)) === 'gemini' ? userKey : '') ||
    APP_DEFAULT_GEMINI_KEY;

  // Multimodal Vision + Text fast path when board photos exist & Gemini key available
  if (params.photoDataUrls.length > 0 && activeGeminiKey) {
    try {
      const imageParts = params.photoDataUrls
        .slice(0, 3)
        .map((url) => {
          const m = url.match(/^data:([^;]+);base64,(.+)$/);
          return m ? { inlineData: { mimeType: m[1], data: m[2] } } : null;
        })
        .filter((x): x is { inlineData: { mimeType: string; data: string } } => Boolean(x));

      const isUserGeminiKey = Boolean(userKey && (params.byokProvider ?? detectByokProviderFromKey(userKey)) === 'gemini');
      const visionModel = isUserGeminiKey ? 'gemini-4-hydrogen' : 'gemini-3.1-flash-lite';
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${visionModel}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': activeGeminiKey,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ parts: [{ text: promptText }, ...imageParts] }],
            generationConfig: { temperature: 0.3, responseMimeType: 'application/json' },
          }),
        }
      );
      if (resp.ok) {
        const json = (await resp.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const raw = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        if (raw) {
          parsedAi = JSON.parse(raw.replace(/```json\s*|```/gi, '').trim()) as Record<string, unknown>;
          modelLabel = 'Gemini 4 Vision 統合解析';
        }
      }
    } catch {
      // fall through to text AI / structured synthesis
    }
  }

  if (!parsedAi) {
    if (userKey) {
      const provider = params.byokProvider ?? detectByokProviderFromKey(userKey) ?? 'gemini';
      const byokRes = await callUserByokAi({
        provider,
        apiKey: userKey,
        systemPrompt,
        userPrompt: promptText,
        jsonMode: true,
      });
      if (byokRes.ok && byokRes.text) {
        try {
          parsedAi = JSON.parse(byokRes.text.replace(/```json\s*|```/gi, '').trim()) as Record<string, unknown>;
          modelLabel = byokRes.modelUsed ?? 'Gemini 4';
        } catch {
          parsedAi = null;
        }
      }
    } else {
      const prefRes = await generateWithPreferredAi({
        userProvider: params.byokProvider,
        userApiKey: params.byokApiKey,
        systemPrompt,
        userPrompt: promptText,
      });
      if (prefRes.ok && prefRes.text) {
        try {
          parsedAi = JSON.parse(prefRes.text.replace(/```json\s*|```/gi, '').trim()) as Record<string, unknown>;
          modelLabel = prefRes.attributionLabel;
        } catch {
          parsedAi = null;
        }
      }
    }
  }

  let finalBody = fallback;
  if (parsedAi) {
    const rawQs = Array.isArray(parsedAi.predictedQuestions) ? parsedAi.predictedQuestions : [];
    const normalizedQs: TutorPredictedQuestion[] =
      rawQs.length >= 3
        ? rawQs.slice(0, 10).map((item, idx) => {
            const q = (item ?? {}) as Record<string, unknown>;
            const rawChoices = Array.isArray(q.choices)
              ? q.choices.map((c) => String(c ?? '').trim()).filter(Boolean)
              : undefined;
            const qType: TutorPredictedQuestion['qType'] =
              q.qType === '択一' || (rawChoices && rawChoices.length >= 3)
                ? '択一'
                : q.qType === '比較・記述'
                  ? '比較・記述'
                  : '論述';
            return {
              id: `aiq_${params.weekNum}_${Date.now().toString(36)}_${idx}`,
              weekNum: params.weekNum,
              qType,
              weightLabel: String(q.weightLabel ?? `問${idx + 1}`),
              question: String(q.question ?? fallback.predictedQuestions[0].question),
              choices: qType === '択一' ? rawChoices : undefined,
              correctChoiceIdx:
                qType === '択一' ? Math.max(0, Math.min((rawChoices?.length ?? 4) - 1, Number(q.correctChoiceIdx) || 0)) : undefined,
              modelAnswer: String(q.modelAnswer ?? ''),
              deductionPoints: Array.isArray(q.deductionPoints)
                ? q.deductionPoints.map((d) => String(d ?? '')).filter(Boolean)
                : ['根拠の省略に注意'],
              rubricKeywords: Array.isArray(q.rubricKeywords)
                ? q.rubricKeywords.map((k) => String(k ?? '')).filter(Boolean)
                : ['重要概念の明示'],
            };
          })
        : fallback.predictedQuestions;

    const rawHighlights = Array.isArray(parsedAi.professorHighlights)
      ? parsedAi.professorHighlights.map((h) => String(h ?? '').trim()).filter(Boolean)
      : [];
    const rawConcepts = Array.isArray(parsedAi.coreConcepts)
      ? parsedAi.coreConcepts
          .map((c) => {
            const o = (c ?? {}) as Record<string, unknown>;
            return {
              topic: String(o.topic ?? '').trim(),
              explanation: String(o.explanation ?? '').trim(),
              keywords: Array.isArray(o.keywords) ? o.keywords.map((k) => String(k ?? '').trim()).filter(Boolean) : [],
            };
          })
          .filter((c) => c.topic && c.explanation)
      : [];

    const diffObj = (parsedAi.pastExamDiff ?? {}) as Record<string, unknown>;
    const sigObj = (parsedAi.extractedSignal ?? {}) as Record<string, unknown>;

    finalBody = {
      weekNum: params.weekNum,
      professorHighlights: rawHighlights.length > 0 ? rawHighlights : fallback.professorHighlights,
      coreConcepts: rawConcepts.length > 0 ? rawConcepts : fallback.coreConcepts,
      predictedQuestions: normalizedQs,
      pastExamDiff: {
        scopeChanges:
          Array.isArray(diffObj.scopeChanges) && diffObj.scopeChanges.length > 0
            ? diffObj.scopeChanges.map((s) => String(s ?? ''))
            : fallback.pastExamDiff.scopeChanges,
        carryInChange: String(diffObj.carryInChange ?? fallback.pastExamDiff.carryInChange),
        priorityAdvice: String(diffObj.priorityAdvice ?? fallback.pastExamDiff.priorityAdvice),
      },
      extractedSignal: {
        emphasizedTopics:
          Array.isArray(sigObj.emphasizedTopics) && sigObj.emphasizedTopics.length > 0
            ? sigObj.emphasizedTopics.map((t) => String(t ?? '').slice(0, 32)).filter(Boolean)
            : fallback.extractedSignal.emphasizedTopics,
        carryInRule: sigObj.carryInRule ? String(sigObj.carryInRule).slice(0, 60) : fallback.extractedSignal.carryInRule,
        examFormatSignal: sigObj.examFormatSignal
          ? String(sigObj.examFormatSignal).slice(0, 60)
          : fallback.extractedSignal.examFormatSignal,
        scopeChangeNote: sigObj.scopeChangeNote
          ? String(sigObj.scopeChangeNote).slice(0, 60)
          : fallback.extractedSignal.scopeChangeNote,
      },
    };
  }

  const record: TutorWeekAnalysisRecord = {
    ...finalBody,
    analyzedAt: new Date().toISOString(),
    rawPurged: true,
    modelLabel,
  };

  saveTutorWeekRecord(params.uni, params.courseCodeOrTitle, record);

  const signalAggregate = await recordAnonymousCourseExamSignal({
    uni: params.uni,
    courseCodeOrTitle: params.courseCodeOrTitle,
    weekNum: params.weekNum,
    userId: params.userId,
    emphasizedTopics: record.extractedSignal.emphasizedTopics,
    carryInRule: record.extractedSignal.carryInRule,
    examFormatSignal: record.extractedSignal.examFormatSignal,
    scopeChangeNote: record.extractedSignal.scopeChangeNote,
  });

  return { record, signalAggregate };
}
