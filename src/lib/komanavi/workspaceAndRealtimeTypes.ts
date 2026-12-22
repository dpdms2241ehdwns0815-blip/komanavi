import type { SyllabusCourseEntry } from '@/data/syllabus';
import type { RemoteUserAppPrefs } from '@/lib/komanavi/authProfileService';
import type { BoardDirectoryItem, CampusConveniencePushPrefs, CampusName, DmThread, KomaPhotoItem, KomaProfile, KomaPurposeBadge, KomaSpecs, NoticeItem, PlanCode, PostItem, ProvisionalStatus, TimetableCourse, UniversityName, VerificationTier } from '@/types/komanavi';

export interface RemoteMyKomaProfile {
  photos: KomaPhotoItem[];
  konomiCards: string[];
  specs: KomaSpecs;
  gender?: '男性' | '女性' | '非公開';
  purposeBadge: KomaPurposeBadge;
  showGender?: boolean;
  showFaculty: boolean;
  showGrade: boolean;
  qa: Array<{ q: string; a: string }>;
}

export interface RemoteWorkspaceSnapshot {
  profile: {
    uni: UniversityName;
    nickname: string;
    customPhotoUrl: string | null;
    faculty: string;
    year: string;
    doodleIdx: number;
    exp: number;
    permLocation: boolean;
    permPush: boolean;
    adFreeContributor: boolean;
    initialSetupDone: boolean;
    selectedCampus: CampusName | null;
    favoriteStations: string[];
    favoriteLines: string[];
    firstPeriodReminder: boolean;
    academicNoticePush: boolean;
    conveniencePushPrefs: CampusConveniencePushPrefs;
    appPrefs: RemoteUserAppPrefs | null;
    verificationTier: VerificationTier;
    provisionalIntakeYear: number | null;
    acJpUpgradeDeadline: string | null;
    provisionalStatus: ProvisionalStatus;
  } | null;
  myKomaProfile?: RemoteMyKomaProfile | null;
  boardDirectory: BoardDirectoryItem[];
  notices: NoticeItem[];
  posts: PostItem[];
  syllabusCourses: SyllabusCourseEntry[];
  planIds: Partial<Record<PlanCode, string>>;
  plans: Record<PlanCode, TimetableCourse[]>;
  dmThreads: DmThread[];
  komaProfiles: KomaProfile[];
}

export const BASE_USER_PROFILE_SELECT =
  'university_id, nickname, faculty, grade, doodle_no, avatar_type, custom_photo_key, exp_points, location_sharing_enabled, push_enabled, ad_free_until';
export const EXTENDED_USER_PROFILE_SELECT = `${BASE_USER_PROFILE_SELECT}, initial_setup_done, selected_campus, favorite_stations, favorite_lines, first_period_reminder, academic_notice_push, app_prefs, verification_tier, provisional_intake_year, ac_jp_upgrade_deadline, provisional_status`;

export type RemoteUserRow = {
  university_id: string | null;
  nickname: string;
  faculty: string;
  grade: string;
  doodle_no: number | null;
  avatar_type: string | null;
  custom_photo_key: string | null;
  exp_points: number | null;
  location_sharing_enabled: boolean | null;
  push_enabled: boolean | null;
  ad_free_until: string | null;
  initial_setup_done?: boolean | null;
  selected_campus?: string | null;
  favorite_stations?: string[] | null;
  favorite_lines?: string[] | null;
  first_period_reminder?: boolean | null;
  academic_notice_push?: boolean | null;
  app_prefs?: RemoteUserAppPrefs | null;
  verification_tier?: string | null;
  provisional_intake_year?: number | null;
  ac_jp_upgrade_deadline?: string | null;
  provisional_status?: string | null;
};

export const VALID_KOMA_PURPOSE_BADGES = new Set<KomaPurposeBadge>([
  '学内交流',
  'ゼミ・研究仲間',
  'ごはん・カフェ仲間',
  'テスト勉強仲間',
  '趣味・サークル仲間',
  '空きコマ雑談',
]);

export interface RemoteUpdateEventInfo {
  table?: string;
  eventType?: string;
  senderId?: string;
  roomId?: string;
}
