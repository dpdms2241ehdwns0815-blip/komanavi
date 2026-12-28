export type UniversityName = string;
export type PlanCode = 'A' | 'B' | 'C';
export type GpaScaleId = '5.0' | '4.3' | '4.0';
export type CourseCategory = '教養' | '外国語' | '専門必修' | '専門選択' | '自由';
export type GradeLabel = 'A+' | 'S' | 'A' | 'B' | 'C' | 'D' | 'F' | 'P';
export type MsgFilter = 'すべて' | '友だち' | 'サークル' | '公式・通知';
export type CampusName = string;
export type FontPresetId = 'standard';
export type ThemeMode = 'light';
export type AccountRoleMode = 'student' | 'obog';
export type VerificationTier = 'provisional_freshman' | 'verified_student';
export type ProvisionalStatus = 'pending_review' | 'approved' | 'rejected' | 'expired';

export interface FreshmanAdmissionVerificationRow {
  id: string;
  user_id: string;
  university_id: string;
  intake_year: number;
  r2_object_key: string;
  exam_number_hmac: string | null;
  ai_detected_university: string | null;
  ai_detected_faculty: string | null;
  ai_is_passed: boolean;
  ai_tampering_risk: 'low' | 'medium' | 'high';
  ai_confidence: number;
  ai_summary: string | null;
  status: 'pending_review' | 'ai_rejected' | 'approved' | 'rejected';
  reject_reason: string | null;
  purge_enqueued_at: string | null;
  created_at: string;
  reviewed_at: string | null;
}
export type ByokAiProvider = 'gemini' | 'openai';
export type MapRadiusMeters = 500 | 1000 | 1500;
export type KomaPurposeBadge =
  | '学内交流'
  | 'ゼミ・研究仲間'
  | 'ごはん・カフェ仲間'
  | 'テスト勉強仲間'
  | '趣味・サークル仲間'
  | '空きコマ雑談';

export interface CampusBoundaryDef {
  code: string;
  name: string;
  station: string;
  /** Additional student-used commuter stations around this campus */
  nearbyStations?: string[];
  /** Primary & commuter rail lines serving this campus */
  railLines?: string[];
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
  nameEn?: string;
  shortName: string;
  domain: string;
  mono: string;
  region: '北海道・東北' | '関東' | '中部・北陸' | '関西' | '中国・四国' | '九州・沖縄';
  tier: 'top' | 'large' | 'both';
  gpaScale: GpaScaleId;
  /** Representative half-year CAP credit limit for this university */
  capLimit?: number;
  logoPath?: string;
  campusRadiusMode?: 'urban' | 'suburban';
  syllabusUrl: string;
  campusNames: string[];
  showCatalogFallback: boolean;
  campuses: CampusBoundaryDef[];
}

export interface SemesterArchiveRecord {
  id: string;
  semesterCode?: string;
  semesterLabel: string;
  savedAt: string;
  courses: TimetableCourse[];
  earnedCredits: number;
  gpaCredits?: number;
  termGpa: number;
  gpaScale?: GpaScaleId;
}

export interface SupportTicketItem {
  id: string;
  userId?: string | null;
  universityId?: string | null;
  email?: string | null;
  category: 'bug' | 'feature' | 'account' | 'other';
  subject: string;
  detail: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  adminNote?: string | null;
  createdAt: string;
}

export interface AppNotificationItem {
  id: string;
  sourceRef?: string | null;
  kind: 'reply' | 'match' | 'cancel' | 'verify' | 'system' | 'like' | 'footprint' | 'koma_msg';
  title: string;
  body: string;
  time: string;
  createdAtIso?: string | null;
  read: boolean;
  targetTab?: number;
  targetPostId?: string;
  targetThreadId?: string;
  targetGroupId?: string;
  targetFeedId?: string;
  targetTicketId?: string;
  komaAction?: 'likes' | 'messages' | 'requests' | 'profile';
  komaProfileId?: string;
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

export interface BoardMemberRequest {
  userId: string;
  name: string;
  faculty?: string;
  requestedAt: string;
}

export interface BoardDirectoryItem {
  id: string;
  name: string;
  minor: boolean;
  fav: boolean;
  slug?: string;
  description?: string;
  category?: string;
  visibility?: 'public' | 'private';
  memberOnly?: boolean;
  privateMemberView?: boolean;
  managerId?: string;
  managerName?: string;
  subManagerIds?: string[];
  memberIds?: string[];
  pendingMemberRequests?: BoardMemberRequest[];
  createdAt?: string;
  nameEditedOnce?: boolean;
}

export type NoticeKind =
  | 'transit'
  | 'course'
  | 'academic_calendar'
  | 'cafeteria'
  | 'shuttle'
  | 'campus_life'
  | 'university'
  | 'circle';

export type CampusConveniencePushKind = 'cafeteria' | 'academicCalendar' | 'shuttle' | 'campusLife';

export interface CampusConveniencePushPrefs {
  cafeteria: boolean;
  academicCalendar: boolean;
  shuttle: boolean;
  campusLife: boolean;
}

export const DEFAULT_CAMPUS_CONVENIENCE_PUSH_PREFS: CampusConveniencePushPrefs = {
  cafeteria: true,
  academicCalendar: true,
  shuttle: true,
  campusLife: true,
};

export function normalizeConveniencePushPrefs(raw: unknown): CampusConveniencePushPrefs {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_CAMPUS_CONVENIENCE_PUSH_PREFS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    cafeteria: obj.cafeteria !== false,
    academicCalendar:
      obj.academicCalendar !== false && obj.academic_calendar !== false,
    shuttle: obj.shuttle !== false,
    campusLife: obj.campusLife !== false && obj.campus_life !== false,
  };
}

export interface NoticeItem {
  id: string;
  important: boolean;
  tag: string;
  title: string;
  time: string;
  detail: string;
  category?: 'transit' | 'university' | 'course' | 'circle';
  noticeKind?: NoticeKind;
  campusCode?: string | null;
  expiresAtIso?: string | null;
  courseTitle?: string | null;
  courseId?: string | null;
  sourceUrl?: string | null;
  publishedAtIso?: string | null;
  matchedCourseId?: string | null;
  noticeAction?: 'cancelled' | 'makeup' | 'room_change' | null;
  metadata?: Record<string, unknown> | null;
}

export interface PostComment {
  id: string;
  author: string;
  authorId?: string;
  authorRankBadge?: string;
  text: string;
  time: string;
  createdAtIso?: string;
  isOp?: boolean;
  isMine?: boolean;
  anonNum?: number;
  replyToLabel?: string;
  upvotes?: number;
  downvotes?: number;
  myVote?: 'up' | 'down' | null;
}

export interface BoardPostImage {
  assetId?: string;
  url: string;
  thumbUrl: string;
  width: number;
  height: number;
  mode?: 'standard' | 'hd';
  objectKey?: string;
  thumbKey?: string;
}

export type OfficialBadgeLabel = '公式ガイド' | '学校紹介' | '運営お知らせ';

export type PostGuideCtaKind = 'course_search' | 'compose_board' | 'open_board' | 'external_url';

export interface PostGuideCta {
  id: string;
  label: string;
  kind: PostGuideCtaKind;
  targetBoard?: string;
  searchQuery?: string;
  url?: string;
  primary?: boolean;
}

export interface PostGuideMetric {
  label: string;
  value: string;
  sub?: string;
}

export interface PostGuideSubsection {
  id: string;
  heading: string;
  paragraphs: string[];
  highlights?: string[];
  bullets?: Array<{ title: string; detail: string; highlight?: boolean }>;
  photo?: PostGuideImageAsset | null;
}

export interface PostGuideSection {
  id: string;
  heading: string;
  paragraphs?: string[];
  highlights?: string[];
  photo?: PostGuideImageAsset | null;
  subsections?: PostGuideSubsection[];
  summaryTable?: Array<{ label: string; value: string }>;
  bullets?: Array<{ title: string; detail: string; highlight?: boolean }>;
  timelineSteps?: Array<{ step: string; title: string; detail: string }>;
  checklist?: { title: string; items: string[] };
  chips?: string[];
  links?: Array<{ label: string; description?: string; url: string; badge?: string }>;
  callout?: { tone?: 'info' | 'tip' | 'accent'; title: string; body: string };
}

export interface PostGuideSpeechItem {
  role: 'student' | 'guide';
  speaker: string;
  avatarUrl: string;
  text: string;
}

export interface PostGuideFaqItem {
  q: string;
  a: string;
}

export interface PostGuideImageAsset {
  url: string;
  thumbUrl?: string;
  width?: number;
  height?: number;
  alt: string;
  caption?: string;
  credit?: string;
  author?: string;
  license?: string;
  sourceUrl?: string;
  fetchedAt?: string;
  fit?: 'contain';
  aspect?: 'landscape' | 'portrait';
}

export interface PostGuideRichContent {
  universityName: string;
  universityShortName: string;
  heroImage?: PostGuideImageAsset | null;
  secondaryImage?: PostGuideImageAsset | null;
  categoryLabel: string;
  subtitle: string;
  updatedLabel?: string;
  readingTimeLabel?: string;
  leadParagraphs?: string[];
  speechPair?: PostGuideSpeechItem[];
  pointBox?: {
    title: string;
    items: string[];
  };
  sections: PostGuideSection[];
  faqs?: PostGuideFaqItem[];
  closing?: {
    heading: string;
    paragraphs: string[];
  };
}

export interface PostItem {
  id: string;
  board: string;
  author: string;
  authorId?: string | null;
  authorRankBadge?: string;
  isObOg?: boolean;
  isOfficial?: boolean;
  officialBadge?: OfficialBadgeLabel;
  hotPinned?: boolean;
  hotPinUntil?: string | null;
  hotPromotedAt?: string;
  isAutoGuide?: boolean;
  guideCtas?: PostGuideCta[];
  guideRich?: PostGuideRichContent;
  anon: boolean;
  isMine?: boolean;
  myAnonIndex?: number;
  time: string;
  createdAtIso?: string;
  createdMinutesAgo?: number;
  title: string;
  body: string;
  images?: BoardPostImage[];
  embedUrl?: string | null;
  likes: number;
  liked: boolean;
  views?: number;
  effectiveViews?: number;
  bookmarks?: number;
  reports: number;
  reportedByMe: boolean;
  blinded: boolean;
  hidden: boolean;
  deleted?: boolean;
  fleaStatus?: '募集中' | '取引中' | '取引完了' | '手渡し完了';
  courseTag?: string;
  fleaSpot?: string;
  fleaSpotCoords?: { lat: number; lng: number } | null;
  fleaPrice?: number | null;
  comments: PostComment[];
  commentCount?: number;
  guestPreviewOnly?: boolean;
  guestHasImage?: boolean;
}

export interface TimetableCourse {
  id: string;
  day: number; // 0..5 (Mon..Sat)
  period: number; // 1..7+ (DB sync 1..6)
  /** Number of consecutive periods occupied by this single course (default 1). */
  spanPeriods?: number;
  /** Internal remote Supabase row IDs when a spanned course maps to multiple timetable_items rows. */
  remoteSlotIds?: string[];
  name: string;
  room: string;
  prof: string;
  credits: number;
  colorIdx: number; // TT_COLORS index
  colorLocked?: boolean;
  grade: GradeLabel;
  actualGrade?: GradeLabel;
  category?: CourseCategory;
  passFail?: boolean;
  courseCode?: string;
  campus?: string;
  syllabusUrl?: string;
  absences: number;
  maxAbsences?: number;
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
  /** Last JST semester code observed for automatic semester-end credit rollover (e.g. "2026-fall") */
  lastActiveSemester?: string;
}

export interface FriendNote {
  id: string;
  threadId: string;
  name: string;
  doodleIdx: number;
  text: string;
  remaining: number;
  expiresAt?: string;
  unread: boolean;
  friendsOnly?: boolean;
}

export type ChatMediaType = 'text' | 'image' | 'video' | 'audio' | 'file' | 'voice';
export type ChatViewMode = 'once' | 'replay' | 'keep';
export type ChatDeliveryStatus = 'sending' | 'sent' | 'failed';
export type ChatSystemEventKind =
  | 'join'
  | 'leave'
  | 'create'
  | 'invite'
  | 'rename'
  | 'role'
  | 'kick'
  | 'approve'
  | 'safety'
  | 'cover'
  | 'notice'
  | 'schedule'
  | 'poll';

export interface ChatMessage {
  id?: string;
  clientMessageId?: string;
  senderId?: string;
  from: 'me' | 'them' | 'system';
  text: string;
  time: string;
  createdAtIso?: string;
  sysKind?: ChatSystemEventKind;
  systemKind?: string;
  actorName?: string;
  deliveryStatus?: ChatDeliveryStatus;
  mediaType?: ChatMediaType;
  mediaUrl?: string;
  mediaUrls?: string[];
  mediaWidth?: number;
  mediaHeight?: number;
  scene?: KomaPhotoItem['scene'];
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  voiceDurationSec?: number;
  viewMode?: ChatViewMode;
  maxViews?: number | null;
  viewCount?: number;
  replyToId?: string;
  replyPreview?: string;
  reactions?: Record<string, number>;
  myReaction?: string;
}

export type OfficialVerificationTier = 'official_verified' | 'unverified_summary' | 'club_certified';
export type CircleBadgeTone = 'blue' | 'yellow' | 'green' | 'pink' | 'purple' | 'amber' | 'neutral';

export interface CircleBadgeConfig {
  label: string;
  tone: CircleBadgeTone;
}

export interface DmThreadMember {
  id: string;
  name: string;
  avatarUrl?: string | null;
  sub: string;
  doodleIdx: number;
  role: 'manager' | 'member';
  isWithdrawn?: boolean;
}

export interface DmThread {
  id: string;
  clientTempId?: string;
  profileId?: string;
  category: Exclude<MsgFilter, 'すべて'>;
  name: string;
  avatarUrl?: string | null;
  sub: string;
  doodleIdx: number;
  unread: boolean;
  isAnonymousPeer?: boolean;
  peerWithdrawn?: boolean;
  peerLastReadAtMs?: number;
  historyClearedAtMs?: number;
  time: string;
  lastMessageAt?: number | string;
  officialTier?: OfficialVerificationTier;
  officialRole?: string;
  circleBadge?: CircleBadgeConfig | null;
  members?: DmThreadMember[];
  managerNames?: string[];
  messages: ChatMessage[];
}

export interface MapPin {
  id: string;
  threadId: string;
  name: string;
  avatarUrl?: string | null;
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
  nearbyStations?: string[];
  railLines?: string[];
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
  age?: string;
  height?: string;
  birthplace: string;
  bloodType?: string;
  mbti: string;
  alcohol?: string;
  smoking?: string;
  holiday: string;
  replyPace?: string;
  meetPref: string;
  bio: string;
  showFollowStats?: boolean;
  showGroups?: boolean;
}

export interface KomaProfile {
  id: string;
  name: string;
  avatarUrl?: string | null;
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
  receivedLike?: 'normal' | 'super';
  receivedMessage?: string;
  superLikedAt?: string;
  matched?: boolean;
  idVerified?: boolean;
  isObOg?: boolean;
  isTodayPick?: boolean;
  commonCourses?: string[];
  nowCampusSpot?: string;
  nowSpotExpiresLabel?: string;
  voiceIntroUrl?: string;
  voiceIntroDurationSec?: number;
  icebreakerAnswer?: string;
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
  clientMessageId?: string;
  from: 'me' | 'them' | 'system';
  type: 'text' | 'onetime';
  text?: string;
  createdAtIso?: string;
  deliveryStatus?: ChatDeliveryStatus;
  sysKind?: ChatSystemEventKind;
  systemKind?: string;
  actorName?: string;
  scene?: KomaPhotoItem['scene'];
  label?: string;
  opened?: boolean;
  mediaType?: ChatMediaType;
  mediaUrl?: string;
  mediaUrls?: string[];
  mediaWidth?: number;
  mediaHeight?: number;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  voiceDurationSec?: number;
  viewMode?: ChatViewMode;
  maxViews?: number | null;
  viewCount?: number;
  replyToId?: string;
  replyPreview?: string;
  time: string;
}

export interface KomaThread {
  id: string;
  clientTempId?: string;
  profileId: string;
  name: string;
  avatarUrl?: string | null;
  sub: string;
  doodleIdx: number;
  unread: boolean;
  isAnonymousPeer?: boolean;
  peerWithdrawn?: boolean;
  peerLastReadAtMs?: number;
  historyClearedAtMs?: number;
  time: string;
  messages: KomaMessage[];
}

export interface CourseUserReview {
  id: string;
  authorLabel: string;
  isMine?: boolean;
  authorUserId?: string;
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

// =============================================================================
// KomaNavi v5/v6 Shared JP Master Types (used by komanavi_v6_engines.ts)
// =============================================================================
export type JapanRegion =
  | '北海道・東北'
  | '関東'
  | '中部・北陸'
  | '関西'
  | '中国・四国'
  | '九州・沖縄';

export type UniversityTier = 'top' | 'large' | 'both';
export type GpaScale = '5.0' | '4.3' | '4.0';
export type CampusRadiusMode = 'urban' | 'suburban';

export type CourseSemester =
  | '春学期'
  | '秋学期'
  | '通年'
  | 'Sセメスター'
  | 'Aセメスター'
  | '前期'
  | '後期'
  | '集中'
  | 'その他';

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
  center: [number, number];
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
  language: 'ja';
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
  day: number;
  period: number;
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
  source: 'cache' | 'generated';
  data: CourseAiTipsRowJP;
}
