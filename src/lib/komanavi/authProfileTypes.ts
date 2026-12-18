import type { CafeteriaUserPrefs } from '@/lib/cafeteriaPayload';
import type { AccountRoleMode, BoardDirectoryItem, ByokAiProvider, CampusConveniencePushPrefs, CampusMapData, CampusName, DmThread, FontPresetId, GraduationSettings, KomaPhotoItem, KomaProfile, KomaPurposeBadge, KomaSpecs, KomaThread, MapRadiusMeters, PlanCode, PostItem, SemesterArchiveRecord, ThemeMode, TimetableCourse, UniversityName } from '@/types/komanavi';

export interface PersistedAppState {
  onboarded: boolean;
  uni: UniversityName;
  email: string;
  doodleIdx: number;
  customPhotoUrl: string | null;
  nickname: string;
  faculty: string;
  year: string;
  permPush: boolean;
  permLocation: boolean;
  permStorage?: boolean;
  permClipboard?: boolean;
  permCamera?: boolean;
  permMicrophone?: boolean;
  permCalendar?: boolean;
  firstPeriodReminder?: boolean;
  academicNoticePush?: boolean;
  convenienceNoticePush?: CampusConveniencePushPrefs;
  cafeteriaPrefs?: CafeteriaUserPrefs;
  mapRadiusMeters?: MapRadiusMeters;
  fontId: FontPresetId;
  themeMode?: ThemeMode;
  accountRoleMode?: AccountRoleMode;
  exp: number;
  peerDriftPts?: number;
  purchasedLikes?: number;
  byokAiProvider?: ByokAiProvider;
  boardDirectory: BoardDirectoryItem[];
  posts: PostItem[];
  activePlan: PlanCode;
  enabledPlans?: PlanCode[];
  plans: Record<PlanCode, TimetableCourse[]>;
  semesterArchives?: SemesterArchiveRecord[];
  graduationSettings?: GraduationSettings;
  strikes?: number;
  accountRoleVerifiedAt?: string;
  myNote: string;
  myNoteRemaining: number;
  myNoteExpiresAt?: string | null;
  readNoteIds?: string[];
  tutorialSeen?: boolean;
  dismissedTips?: string[];
  blockedAuthors?: string[];
  officialAccountVerified?: boolean;
  publicKonomiCards?: string[];
  myPrivateCustomCards?: string[];
  komaPurposeBadge?: KomaPurposeBadge;
  dailyLikesUsed?: number;
  komaGenderSelf?: '男性' | '女性' | '非公開';
  komaShowGender?: boolean;
  komaShowFaculty?: boolean;
  komaShowGrade?: boolean;
  dmThreads: DmThread[];
  selectedCampus: CampusName;
  campusData: Record<CampusName, CampusMapData>;
  komaProfiles: KomaProfile[];
  komaThreads: KomaThread[];
  myKonomiCards?: string[];
  mySpecs?: KomaSpecs;
  myPhotos?: KomaPhotoItem[];
}

export interface RemoteUserAppPrefs {
  faculty?: string;
  year?: string;
  selectedCampus?: CampusName | null;
  firstPeriodReminder?: boolean;
  academicNoticePush?: boolean;
  convenienceNoticePush?: CampusConveniencePushPrefs;
  cafeteriaPrefs?: CafeteriaUserPrefs;
  themeMode?: ThemeMode;
  fontId?: FontPresetId;
  accountRoleMode?: AccountRoleMode;
  activePlan?: PlanCode;
  enabledPlans?: PlanCode[];
  tutorialSeen?: boolean;
  tutorialCompletedSteps?: string[];
  dismissedTips?: string[];
  mapRadiusMeters?: MapRadiusMeters;
  graduationSettings?: GraduationSettings;
  semesterArchives?: SemesterArchiveRecord[];
}

export type RemoteUserSettingsPatch = Partial<{
  nickname: string;
  avatar_type: string | null;
  custom_photo_key: string | null;
  faculty: string;
  grade: string;
  doodle_no: number;
  location_sharing_enabled: boolean;
  push_enabled: boolean;
  ad_free_until: string | null;
  initial_setup_done: boolean;
  selected_campus: string | null;
  favorite_stations: string[];
  favorite_lines: string[];
  first_period_reminder: boolean;
  academic_notice_push: boolean;
  app_prefs: RemoteUserAppPrefs;
}>;

export type SameUniversityPublicProfile = {
  id: string;
  nickname: string;
  faculty?: string | null;
  grade?: string | null;
  doodle_no?: number | null;
  custom_photo_key?: string | null;
  exp_points?: number | null;
};

