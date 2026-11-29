export type UniversityName = string;
export type PlanCode = 'A' | 'B' | 'C' | 'D';
export type GpaScaleId = '5.0' | '4.3' | '4.0';
export type CourseCategory = '教養' | '外国語' | '専門必修' | '専門選択' | '自由';
export type GradeLabel = 'A+' | 'S' | 'A' | 'B' | 'C' | 'D' | 'F' | 'P';
export type MsgFilter = 'すべて' | '友だち' | 'サークル' | '公式・通知';
export type CampusName = string;
export type FontPresetId = 'standard' | 'gothic' | 'maru' | 'custom';
export type ThemeMode = 'light' | 'dark';
export type AccountRoleMode = 'student' | 'obog';
export type ByokAiProvider = 'gemini' | 'openai';
export type MapRadiusMeters = 300 | 500 | 1000;
export type KomaPurposeBadge =
  | '友だち探し'
  | '恋活・マッチング'
  | 'ごはん・カフェ仲間'
  | 'テスト勉強仲間'
  | '趣味・サークル仲間'
  | '空きコマ雑談';

export interface CampusBoundaryDef {
  code: string;
  name: string;
  station: string;
  roadMain: string;
  roadSub: string;
  riverName: string;
  center: [number, number]; // [lat, lng]
  /** Approximate campus outer perimeter polygon vertices [lat, lng] */
  boundary: [number, number][];
}

export interface UniversityMaster {
  id: string;
  name: string;
  shortName: string;
  domain: string;
  mono: string;
  region: '北海道・東北' | '関東' | '中部・北陸' | '関西' | '中国・四国' | '九州・沖縄';
  tier: 'top' | 'large' | 'both';
  gpaScale: GpaScaleId;
  logoPath?: string;
  campusRadiusMode?: 'urban' | 'suburban';
  campuses: CampusBoundaryDef[];
}

export interface RankTier {
  lv: number;
  label: string;
  exp: number;
}

export interface DoodleAsset {
  no: string;
  name: string;
}

export interface BoardDirectoryItem {
  id: string;
  name: string;
  minor: boolean;
  fav: boolean;
}

export interface NoticeItem {
  id: string;
  important: boolean;
  tag: string;
  title: string;
  time: string;
  detail: string;
}

export interface PostComment {
  id: string;
  author: string;
  authorRankBadge?: string;
  text: string;
  time: string;
  isOp?: boolean;
  anonNum?: number;
  replyToLabel?: string;
}

export interface PostItem {
  id: string;
  board: string;
  author: string;
  authorRankBadge?: string;
  anon: boolean;
  isMine?: boolean;
  myAnonIndex?: number;
  time: string;
  createdMinutesAgo?: number;
  title: string;
  body: string;
  likes: number;
  liked: boolean;
  reports: number;
  reportedByMe: boolean;
  blinded: boolean;
  hidden: boolean;
  fleaStatus?: '募集中' | '取引中' | '手渡し完了';
  fleaSpot?: string;
  comments: PostComment[];
}

export interface TimetableCourse {
  id: string;
  day: number; // 0..4 (Mon..Fri)
  period: number; // 1..5
  name: string;
  room: string;
  prof: string;
  credits: number;
  colorIdx: number; // 0..7
  colorLocked?: boolean;
  grade: GradeLabel;
  category?: CourseCategory;
  passFail?: boolean;
  courseCode?: string;
  absences: number;
  examInfo: string;
  status?: 'normal' | 'cancelled' | 'makeup';
  reviews: string[];
}

export interface GraduationSettings {
  gpaScale: GpaScaleId;
  requiredTotalCredits: number;
  capLimit: number;
  targetGpa: number;
  earnedByCategory: Record<CourseCategory, number>;
  priorGpa: number;
}

export interface FriendNote {
  id: string;
  threadId: string;
  name: string;
  doodleIdx: number;
  text: string;
  remaining: number;
  unread: boolean;
  friendsOnly?: boolean;
}

export interface ChatMessage {
  from: 'me' | 'them';
  text: string;
  time: string;
}

export type OfficialVerificationTier = 'official_verified' | 'unverified_summary' | 'club_certified';

export interface DmThread {
  id: string;
  category: Exclude<MsgFilter, 'すべて'>;
  name: string;
  sub: string;
  doodleIdx: number;
  unread: boolean;
  time: string;
  officialTier?: OfficialVerificationTier;
  officialRole?: string;
  messages: ChatMessage[];
}

export interface MapPin {
  id: string;
  threadId: string;
  name: string;
  sub: string;
  doodleIdx: number;
  /** Coarse zone coordinates (privacy-blurred, never exact user GPS) */
  lat: number;
  lng: number;
  /** Coarse area label (e.g. 'キャンパス外周 1km圏内') — no meters or exact buildings */
  zoneLabel: string;
}

export interface CampusMapData {
  campusCode: string;
  station: string;
  roadMain: string;
  roadSub: string;
  riverName: string;
  center: [number, number];
  boundary: [number, number][];
  pins: MapPin[];
}

export interface KomaPhotoItem {
  scene: 'matcha_film' | 'kyoto_walk' | 'library_desk' | 'vinyl_corner' | 'campus_coffee' | 'evening_sky';
  caption: string;
  customUrl?: string;
}

export interface KomaQaItem {
  q: string;
  a: string;
}

export interface KomaSpecs {
  height: string;
  birthplace: string;
  bloodType: string;
  mbti: string;
  alcohol: string;
  smoking: string;
  holiday: string;
  replyPace: string;
  meetPref: string;
  bio: string;
}

export interface KomaProfile {
  id: string;
  name: string;
  ageOrYear: string;
  sub: string;
  gender?: '男性' | '女性' | '非公開';
  faculty?: string;
  yearNum?: number; // 1..5
  showGender?: boolean;
  showFaculty?: boolean;
  showGrade?: boolean;
  purposeBadge?: KomaPurposeBadge;
  doodleIdx: number;
  liked: boolean;
  likeMessage?: string;
  promotedToMap: boolean;
  footprintAt?: string;
  createdOrder?: number;
  freeMatch: string[];
  konomiCards: string[];
  specs: KomaSpecs;
  photos: KomaPhotoItem[];
  qa: KomaQaItem[];
}

export interface KomaMessage {
  id: string;
  from: 'me' | 'them';
  type: 'text' | 'onetime';
  text?: string;
  scene?: KomaPhotoItem['scene'];
  label?: string;
  opened?: boolean;
  time: string;
}

export interface KomaThread {
  id: string;
  profileId: string;
  name: string;
  sub: string;
  doodleIdx: number;
  unread: boolean;
  time: string;
  messages: KomaMessage[];
}

export interface CourseUserReview {
  id: string;
  authorLabel: string;
  overall: number; // 1..5
  easiness: number; // 1..5
  fulfillment?: number; // 1..5
  workload?: number; // 1..5 (5 = light workload)
  attendance: string;
  examFormat: string;
  comment: string;
  createdAt: string;
}

export interface CampusCrowdSpot {
  id: string;
  name: string;
  category: '図書館' | '学食' | 'カフェ';
  level: '余裕' | '普通' | '混雑';
  votes: number;
}

export interface MiniGatherCard {
  id: string;
  campus: CampusName;
  authorName: string;
  doodleIdx: number;
  spot: string;
  title: string;
  remainingMin: number;
  spotsLeft: number;
  joined?: boolean;
}
