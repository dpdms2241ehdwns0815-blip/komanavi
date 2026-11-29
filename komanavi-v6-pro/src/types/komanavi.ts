// =============================================================================
// KomaNavi v5 Shared TypeScript Types (Japanese-Only Production Schema)
// Aligned 100% with komanavi_v5_jp_schema.sql & komanavi_all50_master_jp.json
// =============================================================================

export type JapanRegion =
  | "北海道・東北"
  | "関東"
  | "中部・北陸"
  | "関西"
  | "中国・四国"
  | "九州・沖縄";

export type UniversityTier = "top" | "large" | "both";
export type GpaScale = "5.0" | "4.3" | "4.0";
export type CampusRadiusMode = "urban" | "suburban";

export type CourseSemester =
  | "春学期"
  | "秋学期"
  | "通年"
  | "Sセメスター"
  | "Aセメスター"
  | "前期"
  | "後期"
  | "集中"
  | "その他";

export type CourseCategory =
  | "教養"
  | "外国語"
  | "専門必修"
  | "専門選択"
  | "自由";

export interface AcademicRulesJP {
  requiredTotalCredits: number;
  capLimitPerSemester: number | null;
  gpaFormulaNote: string;
  reverifyCycle: string;
}

export interface FacultyMasterJP {
  name: string;
  departments: string[];
  creditRuleNote: string;
}

export interface CampusMasterJP {
  code: string;
  name: string;
  station: string;
  roadMain: string;
  roadSub: string;
  riverName: string;
  center: [number, number]; // [lat, lng]
  boundary: [number, number][];
}

export interface UniversityMasterJP {
  id: string;
  name: string;
  shortName: string;
  domain: string;
  mono: string;
  region: JapanRegion;
  tier: UniversityTier;
  gpaScale: GpaScale;
  campusRadiusMode: CampusRadiusMode;
  syllabusPublicUrl: string;
  academicRules: AcademicRulesJP;
  faculties: FacultyMasterJP[];
  campuses: CampusMasterJP[];
}

export interface MasterBundleJP {
  batchId: string;
  generatedAt: string;
  language: "ja";
  totalUniversities: number;
  universities: UniversityMasterJP[];
}

export interface CourseRowJP {
  id: string;
  university_id: string;
  academic_year: string;
  semester: CourseSemester;
  course_code: string;
  title: string;
  faculty_name: string | null;
  campus_name: string | null;
  professor_name: string | null;
  day: number; // 0=月 .. 5=土, 6=集中/オンデマンド
  period: number; // 1..6, 0=不定
  room: string | null;
  credits: number;
  category: CourseCategory | null;
  eval_breakdown: string | null;
  exam_info: string | null;
  attendance_policy: string | null;
  syllabus_url: string | null;
  overall_rating: number | null;
  easiness_rating: number | null;
  fulfillment_rating: number | null;
  workload_rating: number | null;
}

export interface CourseAiTipsRowJP {
  course_id: string;
  summary_jp: string;
  tags: [string, string, string, string];
  ai_study_tips: [string, string, string, string, string, string, string, string];
  sample_review: string | null;
  model_name: string;
  copyright_safe_notice: string;
  last_ai_synced_at: string;
}

export interface CourseAiTipsApiResponse {
  source: "cache" | "generated";
  data: CourseAiTipsRowJP;
}
