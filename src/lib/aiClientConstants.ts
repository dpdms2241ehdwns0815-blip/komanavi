import type { BillingSource, QualityTier } from '@/lib/aiModelPolicy';

export const GEMINI_FREE_KEY_URL = 'https://aistudio.google.com/apikey';

export interface ByokAiCapabilityItem {
  id: string;
  title: string;
  summary: string;
  advantage: string;
}

export interface ByokMediaAttachment {
  name: string;
  mimeType: string;
  dataUrl: string;
  mediaType: 'image' | 'audio' | 'video' | 'file';
  durationSec?: number;
}

export interface LiveCourseAiTipsResponse {
  ok: boolean;
  source?: 'cache' | 'syllabus' | 'rag_reviews' | 'batch_warmup' | 'pending';
  modelUsed?: string;
  qualityTier?: QualityTier;
  cached?: boolean;
  upgraded?: boolean;
  billingSource?: BillingSource;
  alreadyUpgraded?: boolean;
  summaryJp?: string;
  tags?: string[];
  aiStudyTips?: string[];
  sampleReview?: string;
  copyrightSafeNotice?: string;
  lastAiSyncedAt?: string;
  errorCode?: string;
  error?: string;
}

export const COURSE_TIPS_CACHE_KEY = 'komanavi_course_ai_tips_v1';

export interface PersistedCourseAiTipEntry {
  summaryJp: string;
  tags: string[];
  aiStudyTips: string[];
  sampleReview?: string;
  attribution: string;
  source: 'user-byok' | 'app-gemini';
  modelName?: string;
  qualityTier?: QualityTier;
  updatedAt: string;
}

export function buildStructuredFallbackEightTips(params: {
  universityName: string;
  courseTitle: string;
  professor: string;
  evalBreakdown: string;
  examInfo?: string;
  attendancePolicy?: string;
  tags?: string[];
}): string[] {
  const evalStr = params.evalBreakdown || '公開シラバス準拠';
  const examStr = params.examInfo || '期末試験・レポート中心';
  const attStr = params.attendancePolicy || 'シラバス記載の出席要件に準拠';
  const tagHint = (params.tags ?? []).slice(0, 3).join('・') || '標準構成';
  return [
    `① 【出題構成・配点解剖】${params.courseTitle}の評価配分は「${evalStr}」です。配点比重の大きい項目へ学習時間を優先配分することが得点安定の近道です。`,
    `② 【頻出論点・過去問傾向】「${examStr}」形式に合わせて、配布レジュメの太字キーワードと章末まとめを中心に頻出テーマを構造化して整理しておきましょう。`,
    `③ 【持込ルール・準備テンプレ】${examStr.includes('持込') || (params.tags ?? []).some((t) => t.includes('持込')) ? '持込条件（六法・自筆ノート・印刷可否）を事前確認し、条文・概念索引シートを1枚作成すると本番で迷いません。' : '持込不可の場合は基本定義・具体例・対比表の3点セットを前日までに暗記カード化するのが有効です。'}`,
    `④ 【成績評価・出席・小課題のリアル】出席基準は「${attStr}」です。小テストやリアクション提出がある場合は1回の未提出がGPAに直結するため締切管理を徹底してください。`,
    `⑤ 【教授の攻略プロファイル】${params.professor}先生の講義は「${tagHint}」の傾向があります。講義内で繰り返し強調される論点・参考事例をメモしておくと記述問題で高評価を得やすくなります。`,
    `⑥ 【S/A+狙い vs 単位防衛(C) 2ルート戦略】S/A+狙いは一次資料の論理比較と結論の明確化、単位防衛(C)狙いは出席・課題の満点維持＋基礎用語の取りこぼしゼロを徹底します。`,
    `⑦ 【楽単・鬼単の境界線】課題・試験の負荷は評価配分(${evalStr})に比例します。試験100%型は一発勝負リスクに備え2週間前着手、平常点型は毎回の出席確保が境界線です。`,
    `⑧ 【指定教科書・参考文献の必要性】初回講義の配布資料・シラバス指定欄を確認し、講義スライド中心なら図書館参考書・レジュメ併用で十分対応可能です。`,
  ];
}

export type ByokExclusiveToolId =
  | 'mock_exam'
  | 'report_blueprint'
  | 'seven_day_plan'
  | 'professor_deep_qa';

export interface ByokExclusiveToolDef {
  id: ByokExclusiveToolId;
  icon: string;
  label: string;
  shortDesc: string;
}

export interface ExamPlannerCourseInput {
  id?: string;
  name: string;
  credits: number;
  grade: string;
  actualGrade?: string;
  absences: number;
  examInfo: string;
  evalBreakdown?: string;
}
