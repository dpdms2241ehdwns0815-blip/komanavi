import { withRequestTimeout } from '@/lib/requestTimeout';
import { resolvePublicAppOrigin } from '@/lib/appUrl';
import { invalidateCachedStoragePrefix } from '@/lib/localJsonCache';
import { LOCAL_CHAT_DB_NAME, clearLocalChatHotCache } from '@/lib/localChatStore';
import { dedupeOneTimeSystemMessages } from '@/lib/localChatMerge';
import {
  applyKakaoReinstallDmPolicy,
  getOrInitChatDeviceAnchorMs,
  type PolicyDmRoomMeta,
} from '@/lib/chatReinstallPolicy';
import type { Session } from '@supabase/supabase-js';
import {
  collectNonAnonymousAuthorIds,
  mapMaskedCommentRow,
  mapMaskedPostRow,
  type AuthorProfileLookup,
  type MaskedCommentRowInput,
  type MaskedPostRowInput,
} from '@/lib/anonymousAuthorMask';
import type { CourseCatalogItem } from '@/data/courseCatalog';
import { getSupportedUniversity, getUniversityCatalogAliasIds, matchesUniversityEmail, normalizeUniversityCatalogId, UNIVERSITIES } from '@/data/universities';
import { RITSUMEI_SYLLABUS, type SyllabusCourseEntry } from '@/data/syllabus';
import { cleanRoomLabel } from '@/lib/cleanRoomLabel';
import { formatChatBubbleTime } from '@/lib/chatTimestamp';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { coerceCourseTextField } from '@/lib/textNormalize';
import { OFFICIAL_BOARDS, TT_COLORS } from '@/data/constants';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { dispatchSocialPushEvent, unregisterNativePushToken } from '@/lib/liveLocationAndPush';
import { clearPublicImageCache } from '@/lib/media/publicImageCache';
import { closeDeviceGalleryDb } from '@/lib/deviceGallery';
import type { CafeteriaUserPrefs } from '@/lib/cafeteriaPayload';
import { formatSocialChatPushPreview } from '@/lib/pushNavigation';
import { classifyQualityTier } from '@/lib/aiModelPolicy';
import { getCurrentSemester } from '@/config/appMode';
import { mapKomaDiscoveryProfile } from '@/lib/komaProfileMapper';
import { IS_DEMO_SEED_ENABLED } from '@/data/seed';
import {
  buildChatSystemEventText,
  decodeRemoteChatBody,
  decodeRemoteCircleBadge,
  encodeRemoteChatBody,
  encodeRemoteCircleBadge,
} from '@/lib/chatMessageEnvelope';
import { encodeFleaSpotFallback, normalizeWorldCoordinates } from '@/lib/fleaMeetupSpot';
import {
  encodeCourseTagIntoBody,
  type FleaPostStatus,
} from '@/lib/boardPostMeta';
import { collapseConsecutiveTimetableCourses, getCourseCoveredPeriods } from '@/lib/timetableSpan';
import { sortMessagesChronologically } from '@/lib/threadSort';
import {
  isVerifiedAdminAccount,
  normalizeProvisionalStatus,
  normalizeVerificationTier,
  triggerAdminAlertPush,
} from '@/lib/freshmanAdmission';
import { normalizeConveniencePushPrefs } from '@/types/komanavi';
import type {
  AccountRoleMode,
  AppNotificationItem,
  BoardDirectoryItem,
  BoardPostImage,
  ByokAiProvider,
  CampusConveniencePushPrefs,
  CampusMapData,
  CampusName,
  ChatMessage,
  ChatSystemEventKind,
  CircleBadgeConfig,
  CourseCategory,
  CourseUserReview,
  DmThread,
  DmThreadMember,
  FontPresetId,
  GradeLabel,
  GraduationSettings,
  KomaPhotoItem,
  KomaProfile,
  KomaPurposeBadge,
  KomaSpecs,
  KomaThread,
  ProvisionalStatus,
  VerificationTier,
  MapRadiusMeters,
  NoticeItem,
  PlanCode,
  PostItem,
  SemesterArchiveRecord,
  SupportTicketItem,
  ThemeMode,
  TimetableCourse,
  UniversityName,
} from '@/types/komanavi';

const STORAGE_KEY = 'komanavi_state_v1';
const ACTIVE_SCOPE_STORAGE_KEY = 'komanavi_active_state_key_v1';
let lastRecordedScopeKey: string | null = null;
export const SEMESTER_CURRENT = getCurrentSemester();
export { getCurrentSemester };

export function scopedStateKey(userId?: string | null): string {
  const clean = (userId || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return clean ? `${STORAGE_KEY}_${clean}` : STORAGE_KEY;
}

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

export function loadPersistedState(userId?: string | null): Partial<PersistedAppState> | null {
  if (typeof window === 'undefined') return null;
  try {
    const key = userId
      ? scopedStateKey(userId)
      : window.localStorage.getItem(ACTIVE_SCOPE_STORAGE_KEY) || STORAGE_KEY;
    const raw =
      window.localStorage.getItem(key) ??
      (key !== STORAGE_KEY ? window.localStorage.getItem(STORAGE_KEY) : null);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<PersistedAppState>;
  } catch {
    return null;
  }
}

export function savePersistedState(snapshot: PersistedAppState, userId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const key = scopedStateKey(userId);
    const serialized = JSON.stringify(snapshot);
    window.localStorage.setItem(key, serialized);
    if (lastRecordedScopeKey !== key) {
      window.localStorage.setItem(ACTIVE_SCOPE_STORAGE_KEY, key);
      lastRecordedScopeKey = key;
    }
  } catch {
    // Ignore storage quota errors (e.g., oversized custom avatar upload)
  }
}

const USER_PREFS_STORAGE_PREFIX = 'komanavi_user_prefs_v1_';
const MEMBER_PRESERVED_LOCAL_PREFIXES = [
  'komanavi_initial_setup_done_v1_',
  'komanavi_tutorial_done_v1_',
  'komanavi_transit_follow_v1_',
  'komanavi_course_routine_v1_',
  'komanavi_hidden_posts_v1_',
  USER_PREFS_STORAGE_PREFIX,
];

function isPersistentMemberScope(scope?: string | null): boolean {
  const normalized = (scope || '').trim().toLowerCase();
  if (!normalized) return false;
  if (
    normalized === 'local' ||
    normalized.startsWith('local_') ||
    normalized === 'local-student' ||
    normalized === 'member_local' ||
    normalized.startsWith('guest')
  ) {
    return false;
  }
  return true;
}

function isMemberPreservedLocalKey(key: string): boolean {
  for (const prefix of MEMBER_PRESERVED_LOCAL_PREFIXES) {
    if (!key.startsWith(prefix)) continue;
    return isPersistentMemberScope(key.slice(prefix.length));
  }
  return false;
}

export function loadMemberUserPrefs(userId?: string | null): RemoteUserAppPrefs | null {
  if (typeof window === 'undefined' || !isPersistentMemberScope(userId)) return null;
  try {
    const raw = window.localStorage.getItem(`${USER_PREFS_STORAGE_PREFIX}${String(userId).trim()}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as RemoteUserAppPrefs) : null;
  } catch {
    return null;
  }
}

export function saveMemberUserPrefs(userId: string | null | undefined, prefs: RemoteUserAppPrefs): void {
  if (typeof window === 'undefined' || !isPersistentMemberScope(userId)) return;
  try {
    window.localStorage.setItem(`${USER_PREFS_STORAGE_PREFIX}${String(userId).trim()}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearMemberUserPrefs(userId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (userId) {
      window.localStorage.removeItem(`${USER_PREFS_STORAGE_PREFIX}${String(userId).trim()}`);
      return;
    }
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const k = window.localStorage.key(i);
      if (k?.startsWith(USER_PREFS_STORAGE_PREFIX)) {
        window.localStorage.removeItem(k);
      }
    }
  } catch {
    // No-op
  }
}

export function clearMemberPreservedLocalState(): void {
  if (typeof window === 'undefined') return;
  try {
    invalidateCachedStoragePrefix('komanavi_tutorial_done_v1_');
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (MEMBER_PRESERVED_LOCAL_PREFIXES.some((prefix) => k.startsWith(prefix))) {
        window.localStorage.removeItem(k);
      }
    }
  } catch {
    // No-op
  }
}

export function clearPersistedState(): void {
  lastRecordedScopeKey = null;
  invalidateCachedStoragePrefix('komanavi_');
  clearLocalChatHotCache();
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove = [
      STORAGE_KEY,
      ACTIVE_SCOPE_STORAGE_KEY,
      'komanavi_my_koma_qa_v1',
      'komanavi_iine_balance_v2',
      'komanavi_review_iine_reward_v2',
      'komanavi_request_balance_v2',
      'komanavi_review_request_reward_v2',
      'komanavi_att_prompted_v1',
      'komanavi_koma_overlay_style_v1',
      'komanavi_koma_now_status_v1',
      'komanavi_koma_voice_intro_v1',
    ];
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (isMemberPreservedLocalKey(k)) continue;
      if ((k.startsWith('komanavi_') && k !== DELETION_COOLDOWN_KEY) || k.startsWith('kn.location.optIn.')) {
        window.localStorage.removeItem(k);
      }
    }
  } catch {
    // No-op
  }
}

export async function clearDeviceIndexedDbCaches(): Promise<void> {
  await Promise.allSettled([clearPublicImageCache(), closeDeviceGalleryDb()]);
  if (typeof indexedDB === 'undefined') return;
  const dbNames = [
    LOCAL_CHAT_DB_NAME,
    'komanavi_chat_thumb_cache_v1',
    'komanavi_public_image_cache_v1',
    'komanavi_device_gallery_v1',
    'komanavi_catalog_v3',
    'komanavi_catalog_v2',
  ];
  await Promise.all(
    dbNames.map(
      (name) =>
        new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          const timer = typeof setTimeout !== 'undefined' ? setTimeout(finish, 500) : null;
          try {
            const req = indexedDB.deleteDatabase(name);
            req.onsuccess = () => {
              if (timer) clearTimeout(timer);
              finish();
            };
            req.onerror = () => {
              if (timer) clearTimeout(timer);
              finish();
            };
            req.onblocked = () => {
              if (timer) clearTimeout(timer);
              finish();
            };
          } catch {
            if (timer) clearTimeout(timer);
            finish();
          }
        })
    )
  );
}

export function getUniversityId(uni: UniversityName): string {
  return normalizeUniversityCatalogId(uni);
}

export function getUniversityNameById(id: string): UniversityName {
  return getSupportedUniversity(id)?.name ?? id;
}

function mapNoticeCategory(category: string, isImportant: boolean, title?: string, campusCode?: string | null): string {
  if (category === 'transit') return isImportant ? '重要 · 交通' : '交通';
  if (category === 'course') return '履修中';
  if (category === 'circle') return 'サークル';
  if (category === 'university') {
    const cleanTitle = (title ?? '').trim();
    const code = (campusCode ?? '').trim().toLowerCase();
    if (code === 'cafeteria' || /^【(?:学食|生協食堂)】/.test(cleanTitle)) return '学食';
    if (code === 'academic_calendar' || /^【(?:学年暦|学事予定)】/.test(cleanTitle)) return '学年暦';
    if (code === 'shuttle' || /^【(?:シャトルバス|連絡バス|学内バス)】/.test(cleanTitle)) {
      return isImportant ? '重要 · バス' : 'シャトルバス';
    }
    if (code === 'campus_life' || /^【図書館】/.test(cleanTitle)) return '図書館';
    if (/^【(?:開館時間|学生生活|キャンパス案内)】/.test(cleanTitle)) return '学内案内';
    return '大学公式';
  }
  return 'お知らせ';
}

function formatRelativeJa(iso?: string | null): string {
  return formatNoticeRelativeDate(iso);
}

function formatNoticeTimestampJa(iso?: string | null): string {
  return formatNoticeRelativeDate(iso);
}

export async function getActiveSession(): Promise<Session | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session ?? null;
}

export function subscribeAuthState(cb: (session: Session | null) => void): () => void {
  if (!isSupabaseConfigured || !supabase) return () => {};
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    cb(session ?? null);
  });
  return () => data.subscription.unsubscribe();
}

/** Must match Supabase Auth > Email > OTP length. */
export const OTP_LENGTH = 6;
/** Resend cooldown (seconds), aligned with Supabase `max_frequency` (1m). */
export const OTP_RESEND_COOLDOWN_SEC = 60;

export function isSessionAdmin(
  user?: { email?: string | null; app_metadata?: Record<string, unknown> | null } | null
): boolean {
  return isVerifiedAdminAccount(user);
}

export function isValidAcademicEmail(email: string, university?: string): boolean {
  if (university !== undefined && !getSupportedUniversity(university)) return false;
  return matchesUniversityEmail(email, university);
}

export const MIN_PASSWORD_LENGTH = 8;

/**
 * Translate raw Supabase Auth, Cloudflare Turnstile / CAPTCHA, SMTP, and network errors
 * into clean Japanese messages so technical English strings never surface in the UI.
 */
export function formatSupabaseAuthErrorJa(
  message: string,
  fallback = '認証処理中にエラーが発生しました。時間をおいて再度お試しください。'
): string {
  const trimmed = (message ?? '').trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();

  if (
    lower.includes('captcha') ||
    lower.includes('captcha_token') ||
    lower.includes('turnstile') ||
    lower.includes('request disallowed')
  ) {
    return 'セキュリティ確認（CAPTCHA）の認証が完了していないため処理できませんでした。画面の認証チェックを完了するか、時間をおいて再度お試しください。';
  }
  if (lower.includes('invalid login credentials') || lower.includes('invalid_credentials')) {
    return 'メールアドレスまたはパスワードが正しくありません。';
  }
  if (lower.includes('email not confirmed') || lower.includes('confirm your email')) {
    return 'メール認証が完了していません。新規登録から認証を行ってください。';
  }
  if (lower.includes('user already registered') || lower.includes('already exists') || lower.includes('already been registered')) {
    return 'このメールアドレスはすでに登録されています。ログインをお試しください。';
  }
  if (lower.includes('user not found')) {
    return '該当するアカウントが見つかりませんでした。';
  }
  if (
    lower.includes('rate limit') ||
    lower.includes('over_email_send_rate_limit') ||
    lower.includes('only request this after') ||
    lower.includes('too many requests') ||
    lower.includes('429')
  ) {
    return '試行回数が上限に達したか、送信間隔が短すぎます。1分ほど待ってから再度お試しください。';
  }
  if (lower.includes('same password') || lower.includes('different from the old')) {
    return '現在と同じパスワードは設定できません。別のパスワードを入力してください。';
  }
  if (lower.includes('weak password') || lower.includes('should be at least') || lower.includes('password should be')) {
    return `パスワードは${MIN_PASSWORD_LENGTH}文字以上で入力してください。`;
  }
  if (lower.includes('token has expired') || lower.includes('invalid token') || (lower.includes('otp') && lower.includes('expired'))) {
    return '認証コードの有効期限が切れているか正しくありません。コードを再送信してください。';
  }
  if (
    lower.includes('535') ||
    lower.includes('badcredentials') ||
    lower.includes('sending') ||
    lower.includes('smtp') ||
    lower.includes('unexpected_failure')
  ) {
    return 'メール送信（SMTP認証）に失敗しました。時間をおいて再度お試しください。';
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('load failed') ||
    lower.includes('timeout') ||
    lower.includes('aborted')
  ) {
    return '通信に失敗しました。インターネット接続をご確認のうえ、再度お試しください。';
  }
  if (lower.includes('signups not allowed') || lower.includes('signup is disabled')) {
    return '現在、新規登録が一時的に停止されています。';
  }
  if (lower.includes('provisional_account_read_only')) {
    return '仮登録の期限切れまたは書類確認未完了のため閲覧専用となっています。大学メール（.ac.jp）連携で本認証を完了してください。';
  }
  if (lower.includes('verified_student_required_for_flea')) {
    return 'フリマ・譲渡掲示板への出品は、大学メール（.ac.jp）本認証の完了後にご利用いただけます。';
  }
  if (lower.includes('verified_student_required_for_review')) {
    return '講義レビューの投稿は、大学メール（.ac.jp）本認証の完了後にご利用いただけます。';
  }
  if (lower.includes('unable to validate email address') || lower.includes('invalid email')) {
    return 'メールアドレスの形式が正しくありません。';
  }
  if (!/[\u3040-\u30ff\u4e00-\u9faf]/.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}

function formatSupabaseOtpError(message: string): string {
  return formatSupabaseAuthErrorJa(message, '認証メールの送信に失敗しました。時間をおいて再度お試しください。');
}

let lastOtpDeliveryMode: 'edge-resend' | 'supabase-auth' | 'demo' = 'supabase-auth';

async function readEdgeFunctionErrorPayload(
  fnErr: unknown
): Promise<{ ok?: boolean; error?: string; code?: string } | null> {
  try {
    const ctx = (fnErr as { context?: Response } | null)?.context;
    if (!ctx || typeof ctx.clone !== 'function') return null;
    const parsed = (await ctx.clone().json()) as { ok?: boolean; error?: string; code?: string };
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export async function requestUniversityEmailOtp(
  email: string,
  universityName?: string,
  captchaToken?: string | null
): Promise<{ ok: boolean; mode?: 'edge-resend' | 'supabase-auth' | 'demo'; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const isExempt = await isDeletionCooldownExemptEmail(cleanEmail);
  if (!IS_DEMO_SEED_ENABLED && !isExempt && !isValidAcademicEmail(cleanEmail, universityName)) {
    return { ok: false, error: '対象の大学メールアドレス（.ac.jp 等）を入力してください。' };
  }
  const cooldown = await checkAccountDeletionCooldown(cleanEmail);
  if (cooldown.blocked) {
    return {
      ok: false,
      error: `退会後30日間は同じメールアドレスでの新規再登録はできません（残り${cooldown.daysLeft ?? 30}日）。`,
    };
  }
  if (!isSupabaseConfigured || !supabase) {
    if (IS_DEMO_SEED_ENABLED && process.env.NODE_ENV !== 'production') {
      lastOtpDeliveryMode = 'demo';
      return { ok: true, mode: 'demo' };
    }
    return { ok: false, error: '認証サーバーが未設定です。' };
  }

  try {
    const universityId = universityName ? getUniversityId(universityName) : undefined;
    const { data: fnData, error: fnErr } = await supabase.functions.invoke('send-university-otp', {
      body: {
        action: 'send',
        email: cleanEmail,
        universityId,
        universityName,
        ...(captchaToken ? { turnstileToken: captchaToken } : {}),
      },
    });
    if (fnData && typeof fnData === 'object') {
      const payload = fnData as { ok?: boolean; delivery?: string; error?: string; code?: string };
      if (payload.ok === false) {
        return {
          ok: false,
          error: payload.error
            ? formatSupabaseAuthErrorJa(payload.error, '認証メールの送信に失敗しました。')
            : '認証メールの送信に失敗しました。',
        };
      }
      if (payload.ok === true) {
        lastOtpDeliveryMode = payload.delivery === 'resend' ? 'edge-resend' : 'supabase-auth';
        return { ok: true, mode: lastOtpDeliveryMode };
      }
    }
    if (fnErr) {
      const errPayload = await readEdgeFunctionErrorPayload(fnErr);
      if (errPayload?.code === 'TURNSTILE_HOSTNAME_MISMATCH' || errPayload?.code === 'TURNSTILE_ACTION_MISMATCH' || errPayload?.code === 'TURNSTILE_SECRET_MISSING') {
        return { ok: false, error: '認証サーバーの設定を確認できません。サポートにお問い合わせください。' };
      }
      if (errPayload?.error) return { ok: false, error: formatSupabaseAuthErrorJa(errPayload.error, '認証リクエストが拒否されました。') };
    }
  } catch {
    // A timeout can occur after Siteverify has already consumed the token.
  }
  return { ok: false, error: '認証サーバーに接続できませんでした。もう一度お試しください。' };
}

export async function verifyUniversityEmailOtp(
  email: string,
  token: string,
  universityName?: UniversityName
): Promise<{ ok: boolean; session?: Session | null; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanCode = token.replace(/\D/g, '').slice(0, OTP_LENGTH);
  if (cleanCode.length !== OTP_LENGTH) {
    return { ok: false, error: `${OTP_LENGTH}桁の認証コードを入力してください。` };
  }
  if (!isSupabaseConfigured || !supabase) {
    if (process.env.NODE_ENV !== 'production' && IS_DEMO_SEED_ENABLED) {
      return { ok: true, session: null };
    }
    return { ok: false, error: '認証サーバーが未設定のため認証できません。' };
  }

  if (lastOtpDeliveryMode === 'edge-resend') {
    try {
      const universityId = universityName ? getUniversityId(universityName) : undefined;
      const { data: fnData, error: fnErr } = await supabase.functions.invoke('send-university-otp', {
        body: {
          action: 'verify',
          email: cleanEmail,
          code: cleanCode,
          ...(universityName ? { universityName, universityId } : {}),
        },
      });
      if (!fnErr && fnData?.ok) {
        return { ok: true, session: null };
      }
      if (fnData && fnData.ok === false) {
        return {
          ok: false,
          error: fnData.error
            ? formatSupabaseAuthErrorJa(String(fnData.error), '認証コードが違います。もう一度ご確認ください。')
            : '認証コードが違います。もう一度ご確認ください。',
        };
      }
      if (fnErr) {
        const errPayload = await readEdgeFunctionErrorPayload(fnErr);
        return {
          ok: false,
          error: errPayload?.error
            ? formatSupabaseAuthErrorJa(errPayload.error, '認証コードが違います。もう一度ご確認ください。')
            : '認証コードが違います。もう一度ご確認ください。',
        };
      }
    } catch {
      return { ok: false, error: '認証サーバーに接続できませんでした。もう一度お試しください。' };
    }
  }

  const { data, error } = await supabase.auth.verifyOtp({
    email: cleanEmail,
    token: cleanCode,
    type: 'email',
  });
  if (error) {
    return { ok: false, error: '認証コードが違います。もう一度ご確認ください。' };
  }
  return { ok: true, session: data.session ?? null };
}

export async function signOutSupabase(): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  await unregisterNativePushToken();
  await supabase.auth.signOut();
}

function formatSupabasePasswordError(message: string): string {
  return formatSupabaseAuthErrorJa(message);
}

export async function signInWithUniversityPassword(
  email: string,
  password: string,
  captchaToken?: string | null
): Promise<{ ok: boolean; session?: Session | null; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, error: '大学メールアドレスを正しく入力してください。' };
  }
  if (!password) {
    return { ok: false, error: 'パスワードを入力してください。' };
  }
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: '認証サーバーに接続できません。時間をおいて再度お試しください。' };
  }
  const { data, error } = await supabase.auth.signInWithPassword({
    email: cleanEmail,
    password,
    ...(captchaToken ? { options: { captchaToken } } : {}),
  });
  if (error) {
    return { ok: false, error: formatSupabasePasswordError(error.message) };
  }
  return { ok: true, session: data.session ?? null };
}

export async function requestUniversityPasswordReset(
  email: string,
  captchaToken?: string | null
): Promise<{ ok: boolean; mode?: 'edge-resend' | 'supabase-auth' | 'demo'; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, error: '登録済みの大学メールアドレスを入力してください。' };
  }
  if (!isSupabaseConfigured || !supabase) {
    if (IS_DEMO_SEED_ENABLED && process.env.NODE_ENV !== 'production') {
      return { ok: true, mode: 'demo' };
    }
    return { ok: false, error: '認証サーバーが未設定です。' };
  }

  try {
    const { data: fnData, error: fnErr } = await supabase.functions.invoke('send-university-otp', {
      body: {
        action: 'send_reset',
        email: cleanEmail,
        ...(captchaToken ? { turnstileToken: captchaToken } : {}),
      },
    });
    if (fnData && typeof fnData === 'object') {
      const payload = fnData as { ok?: boolean; delivery?: string; error?: string; code?: string };
      if (payload.code === 'USER_NOT_FOUND') return { ok: true, mode: 'edge-resend' };
      if (payload.ok === false) {
        return { ok: false, error: '再設定メールの送信に失敗しました。時間をおいて再度お試しください。' };
      }
      if (payload.ok === true) {
        return {
          ok: true,
          mode: payload.delivery === 'resend' ? 'edge-resend' : 'supabase-auth',
        };
      }
    }
    if (fnErr) {
      const errPayload = await readEdgeFunctionErrorPayload(fnErr);
      if (errPayload?.code === 'USER_NOT_FOUND') return { ok: true, mode: 'edge-resend' };
      // A reachable Edge Function's HTTP error is authoritative. Do not fall
      // back to another provider after an explicit rejection.
      const responseContext = (fnErr as { context?: { status?: unknown } }).context;
      if (typeof responseContext?.status === 'number' && responseContext.status >= 400) {
        return { ok: false, error: '再設定メールの送信に失敗しました。時間をおいて再度お試しください。' };
      }
    }
  } catch {
    // Fall through to Supabase Auth recovery email only when Edge Function is unreachable
  }

  const redirectTo = resolvePublicAppOrigin();
  const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo,
    ...(captchaToken ? { captchaToken } : {}),
  });
  if (error) {
    // Recovery dispatch must not disclose provider-side account lookup results.
    return { ok: true, mode: 'supabase-auth' };
  }
  return { ok: true, mode: 'supabase-auth' };
}

export async function confirmUniversityPasswordReset(params: {
  email: string;
  code: string;
  newPassword: string;
  mode?: 'edge-resend' | 'supabase-auth' | 'demo';
}): Promise<{ ok: boolean; error?: string }> {
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanCode = params.code.replace(/\D/g, '').slice(0, OTP_LENGTH);
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, error: '大学メールアドレスを正しく入力してください。' };
  }
  if (cleanCode.length !== OTP_LENGTH) {
    return { ok: false, error: `${OTP_LENGTH}桁の確認コードを入力してください。` };
  }
  if (params.newPassword.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, error: `パスワードは${MIN_PASSWORD_LENGTH}文字以上で入力してください。` };
  }
  if (!isSupabaseConfigured || !supabase) {
    if (IS_DEMO_SEED_ENABLED && process.env.NODE_ENV !== 'production') {
      return { ok: true };
    }
    return { ok: false, error: '認証サーバーが未設定です。' };
  }

  if (params.mode !== 'supabase-auth') {
    try {
      const { data: fnData, error: fnErr } = await supabase.functions.invoke('send-university-otp', {
        body: {
          action: 'confirm_reset',
          email: cleanEmail,
          code: cleanCode,
          newPassword: params.newPassword,
        },
      });
      if (fnData && typeof fnData === 'object') {
        const payload = fnData as { ok?: boolean; error?: string };
        if (payload.ok === true) {
          return { ok: true };
        }
        return { ok: false, error: payload.error ?? 'パスワードの変更に失敗しました。' };
      }
      if (fnErr) {
        const errPayload = await readEdgeFunctionErrorPayload(fnErr);
        if (errPayload?.error) {
          return { ok: false, error: errPayload.error };
        }
      }
    } catch {
      return { ok: false, error: '認証サーバーに接続できませんでした。もう一度お試しください。' };
    }
  }

  const { error: otpErr } = await supabase.auth.verifyOtp({
    email: cleanEmail,
    token: cleanCode,
    type: 'recovery',
  });
  if (otpErr) {
    return { ok: false, error: '確認コードが違います。もう一度ご確認ください。' };
  }

  const { error: pwErr } = await supabase.auth.updateUser({ password: params.newPassword });
  if (pwErr) {
    return { ok: false, error: formatSupabasePasswordError(pwErr.message) };
  }
  return { ok: true };
}

export async function setUniversityAccountPassword(
  password: string,
  fallbackEmail?: string,
  captchaToken?: string | null,
  universityName?: UniversityName
): Promise<{ ok: boolean; session?: Session | null; sessionRequired?: boolean; accountAlreadyExists?: boolean; error?: string }> {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, error: `パスワードは${MIN_PASSWORD_LENGTH}文字以上で入力してください。` };
  }
  if (!isSupabaseConfigured || !supabase) {
    if (IS_DEMO_SEED_ENABLED && process.env.NODE_ENV !== 'production') {
      return { ok: true, session: null };
    }
    return { ok: false, error: '認証サーバーが未設定のためパスワードを保存できません。' };
  }

  const { data: sessData } = await supabase.auth.getSession();
  if (sessData.session?.user) {
    const { data, error } = await supabase.auth.updateUser({ password });
    if (error) {
      return { ok: false, error: formatSupabasePasswordError(error.message) };
    }
    void data;
    return { ok: true, session: sessData.session };
  }

  const cleanEmail = fallbackEmail?.trim().toLowerCase();
  if (cleanEmail) {
    if (lastOtpDeliveryMode === 'edge-resend') {
      try {
        const universityId = universityName ? getUniversityId(universityName) : undefined;
        const { data: fnData, error: fnErr } = await supabase.functions.invoke('send-university-otp', {
          body: {
            action: 'complete_signup',
            email: cleanEmail,
            newPassword: password,
            ...(universityName ? { universityName, universityId } : {}),
          },
        });
        if (!fnErr && fnData?.ok) {
          if (typeof fnData.hashedToken === 'string' && fnData.hashedToken) {
            const { data: otpSessionData, error: otpSessionErr } = await supabase.auth.verifyOtp({
              token_hash: fnData.hashedToken,
              type: 'email',
            });
            if (!otpSessionErr && otpSessionData.session) {
              return { ok: true, session: otpSessionData.session };
            }
          }
          const { data: pwSessionData, error: pwSessionErr } = await supabase.auth.signInWithPassword({
            email: cleanEmail,
            password,
            ...(captchaToken ? { options: { captchaToken } } : {}),
          });
          if (!pwSessionErr && pwSessionData.session) {
            return { ok: true, session: pwSessionData.session };
          }
          return { ok: false, session: null, sessionRequired: true, error: '登録は完了しましたがログイン状態を確認できません。ログイン画面から再度ログインしてください。' };
        }
        if (fnData && fnData.ok === false) {
          if (fnData.code === 'ACCOUNT_ALREADY_EXISTS') {
            return {
              ok: false,
              accountAlreadyExists: true,
              error: 'このメールアドレスは既に登録されています。ログイン画面または「パスワードをお忘れですか？」をご利用ください。',
            };
          }
          if (fnData.error) {
            return {
              ok: false,
              error: formatSupabaseAuthErrorJa(String(fnData.error), 'パスワードの設定に失敗しました。'),
            };
          }
        }
        if (fnErr) {
          const errPayload = await readEdgeFunctionErrorPayload(fnErr);
          if (errPayload?.code === 'ACCOUNT_ALREADY_EXISTS') {
            return {
              ok: false,
              accountAlreadyExists: true,
              error: 'このメールアドレスは既に登録されています。ログイン画面または「パスワードをお忘れですか？」をご利用ください。',
            };
          }
          if (errPayload?.error) {
            return {
              ok: false,
              error: formatSupabaseAuthErrorJa(String(errPayload.error), 'パスワードの設定に失敗しました。'),
            };
          }
          return {
            ok: false,
            error: 'アカウント登録処理に失敗しました。通信状況をご確認のうえ再試行してください。',
          };
        }
      } catch {
        return {
          ok: false,
          error: '認証サーバーに接続できませんでした。もう一度お試しください。',
        };
      }
    }

    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      ...(captchaToken ? { options: { captchaToken } } : {}),
    });
    if (error) {
      return { ok: false, error: formatSupabasePasswordError(error.message) };
    }
    if (
      !data.session &&
      data.user &&
      Array.isArray(data.user.identities) &&
      data.user.identities.length === 0
    ) {
      return {
        ok: false,
        accountAlreadyExists: true,
        error: 'このメールアドレスは既に登録されています。ログイン画面または「パスワードをお忘れですか？」をご利用ください。',
      };
    }
    if (!data.session) return { ok: false, session: null, sessionRequired: true, error: '確認メールを送信しました。メール認証後、ログインして続行してください。' };
    return { ok: true, session: data.session };
  }

  return { ok: false, error: '認証セッションを確認できません。認証コードを再度確認してください。' };
}

const VALID_REMOTE_GRADES = new Set([
  '1回生',
  '2回生',
  '3回生',
  '4回生',
  '5回生',
  '6回生',
  '1年生',
  '2年生',
  '3年生',
  '4年生',
  '5年生',
  '6年生',
  '院生',
]);

function coerceValidRemoteGrade(rawGrade: string, uniName: UniversityName): string {
  const trimmed = String(rawGrade ?? '').trim();
  const isKansai = getSupportedUniversity(uniName)?.region === '関西';
  if (trimmed === '院生') return '院生';
  const digit = trimmed.match(/^([1-6])/)?.[1];
  if (digit) {
    return isKansai ? `${digit}回生` : `${digit}年生`;
  }
  if (VALID_REMOTE_GRADES.has(trimmed)) return trimmed;
  return isKansai ? '1回生' : '1年生';
}

export async function upsertRemoteProfile(params: {
  uni: UniversityName;
  nickname: string;
  faculty: string;
  year: string;
  doodleIdx: number;
  permLocation: boolean;
  permPush: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured || !supabase) return { ok: false };
  const uniId = getUniversityId(params.uni);
  const safeFaculty = params.faculty.trim();
  const safeGrade = coerceValidRemoteGrade(params.year, params.uni);
  const { error } = await supabase.rpc('upsert_my_profile', {
    p_university_id: uniId,
    p_nickname: params.nickname.trim() || 'コマナビ生',
    p_faculty: safeFaculty,
    p_grade: safeGrade,
    p_doodle_no: Math.max(1, Math.min(35, params.doodleIdx + 1)),
    p_location_sharing: params.permLocation,
    p_push_enabled: params.permPush,
  });
  return error ? { ok: false, error: formatSupabaseAuthErrorJa(error.message, 'プロフィールの保存に失敗しました。') } : { ok: true };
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

const BASE_USER_SETTING_KEYS = new Set([
  'nickname',
  'avatar_type',
  'custom_photo_key',
  'faculty',
  'grade',
  'doodle_no',
  'location_sharing_enabled',
  'push_enabled',
  'ad_free_until',
]);

function isMissingColumnPostgrestError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '');
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    /column .* does not exist/i.test(msg) ||
    /could not find the '.*' column/i.test(msg)
  );
}

export async function updateRemoteUserSettings(
  userId: string,
  patch: RemoteUserSettingsPatch
): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured || !supabase) return { ok: false, error: 'アカウント同期を利用できません。' };
  const { error } = await supabase.from('users').update(patch).eq('id', userId);
  if (!error) return { ok: true };
  if (isMissingColumnPostgrestError(error)) {
    const basePatch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) {
      if (BASE_USER_SETTING_KEYS.has(k) && v !== undefined) {
        basePatch[k] = v;
      }
    }
    if (Object.keys(basePatch).length === 0) {
      return { ok: true };
    }
    const { error: baseErr } = await supabase.from('users').update(basePatch).eq('id', userId);
    return baseErr ? { ok: false, error: formatSupabaseAuthErrorJa(baseErr.message, '設定を保存できませんでした。') } : { ok: true };
  }
  return { ok: false, error: formatSupabaseAuthErrorJa(error.message, '設定を保存できませんでした。') };
}

export async function saveRemoteIdentityProfile(params: {
  nickname: string;
  avatarType: 'photo' | 'doodle';
  customPhotoUrl: string | null;
  doodleIdx: number;
}): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured || !supabase) return { ok: false, error: 'アカウント同期を利用できません。' };
  const cleanNick = params.nickname.trim() || 'コマナビ生';
  const cleanPhoto = params.avatarType === 'photo' ? params.customPhotoUrl : null;
  const cleanDoodle = Math.max(1, Math.min(35, params.doodleIdx + 1));
  const { data, error } = await supabase.rpc('update_my_identity_profile', {
    p_nickname: cleanNick,
    p_avatar_type: params.avatarType,
    p_custom_photo_key: cleanPhoto,
    p_doodle_no: cleanDoodle,
  });
  if (!error && data === true) return { ok: true };
  const { data: userData } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));
  const uid = userData?.user?.id;
  if (uid) {
    const { data: updatedRow, error: directErr } = await supabase
      .from('users')
      .update({
        nickname: cleanNick.slice(0, 16),
        avatar_type: params.avatarType,
        custom_photo_key: cleanPhoto,
        doodle_no: cleanDoodle,
      })
      .eq('id', uid)
      .select('id')
      .maybeSingle();
    if (!directErr && updatedRow?.id) return { ok: true };
  }
  if (error) return { ok: false, error: formatSupabaseAuthErrorJa(error.message, 'プロフィール同期に失敗しました。') };
  return { ok: false, error: 'プロフィールが保存されませんでした。再度ログインしてお試しください。' };
}

export type SameUniversityPublicProfile = {
  id: string;
  nickname: string;
  faculty?: string | null;
  grade?: string | null;
  doodle_no?: number | null;
  custom_photo_key?: string | null;
  exp_points?: number | null;
};

async function querySameUniversityPublicProfiles(
  userIds: string[] | null
): Promise<SameUniversityPublicProfile[]> {
  if (!isSupabaseConfigured || !supabase) return [];
  const { data, error } = await supabase.rpc('get_same_university_public_profiles', {
    p_user_ids: userIds,
  });
  if (!error && Array.isArray(data)) {
    return data as SameUniversityPublicProfile[];
  }
  return [];
}

export async function fetchPublicUsersByIds(
  userIds: string[]
): Promise<SameUniversityPublicProfile[]> {
  if (userIds.length === 0) return [];
  return querySameUniversityPublicProfiles(userIds);
}

export async function fetchSameUniversityPublicProfiles(): Promise<SameUniversityPublicProfile[]> {
  return querySameUniversityPublicProfiles(null);
}

export async function deleteRemoteUserAccount(userId: string, email?: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;

  const { error: rpcError } = await supabase.rpc('delete_my_account_immediately_v10', {
    p_email: email || null,
  });
  if (rpcError) {
    throw new Error(`ACCOUNT_DELETE_FAILED: ${rpcError.message}`);
  }
  await supabase.auth.signOut();
}

const BASE_USER_PROFILE_SELECT =
  'university_id, nickname, faculty, grade, doodle_no, avatar_type, custom_photo_key, exp_points, location_sharing_enabled, push_enabled, ad_free_until';
const EXTENDED_USER_PROFILE_SELECT = `${BASE_USER_PROFILE_SELECT}, initial_setup_done, selected_campus, favorite_stations, favorite_lines, first_period_reminder, academic_notice_push, app_prefs, verification_tier, provisional_intake_year, ac_jp_upgrade_deadline, provisional_status`;

type RemoteUserRow = {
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

const VALID_KOMA_PURPOSE_BADGES = new Set<KomaPurposeBadge>([
  '学内交流',
  'ゼミ・研究仲間',
  'ごはん・カフェ仲間',
  'テスト勉強仲間',
  '趣味・サークル仲間',
  '空きコマ雑談',
]);

function mapRemoteMyKomaProfileRow(raw: Record<string, unknown> | null | undefined): RemoteMyKomaProfile | null {
  if (!raw || raw.is_active === false) return null;
  const rawPhotos = Array.isArray(raw.photos) ? raw.photos : [];
  const photos: KomaPhotoItem[] = rawPhotos
    .map((entry): KomaPhotoItem | null => {
      if (!entry || typeof entry !== 'object') return null;
      const item = entry as Record<string, unknown>;
      const rawUrl =
        typeof item.customUrl === 'string' && item.customUrl.trim()
          ? item.customUrl.trim()
          : typeof item.r2_key === 'string' && item.r2_key.trim()
            ? item.r2_key.trim()
            : '';
      const scene = (typeof item.scene === 'string' && item.scene.trim()
        ? item.scene.trim()
        : 'campus_coffee') as KomaPhotoItem['scene'];
      return {
        scene,
        caption: typeof item.caption === 'string' ? item.caption : '',
        ...(rawUrl ? { customUrl: rawUrl } : {}),
      };
    })
    .filter((p): p is KomaPhotoItem => Boolean(p));

  if (photos.length === 0) return null;

  const specsRaw = raw.specs && typeof raw.specs === 'object' ? (raw.specs as Record<string, unknown>) : {};
  const specStr = (key: keyof KomaSpecs, fallback = ''): string =>
    typeof specsRaw[key] === 'string' ? String(specsRaw[key]) : fallback;

  const rawPurpose = typeof specsRaw.purposeBadge === 'string' ? specsRaw.purposeBadge.trim() : '';
  const purposeBadge: KomaPurposeBadge = VALID_KOMA_PURPOSE_BADGES.has(rawPurpose as KomaPurposeBadge)
    ? (rawPurpose as KomaPurposeBadge)
    : '学内交流';

  const konomiPrimary = sanitizeStringArray(raw.konomi_cards);
  const konomiCards = konomiPrimary.length > 0 ? konomiPrimary : sanitizeStringArray(raw.tags);

  const qa = Array.isArray(raw.qa_answers)
    ? (raw.qa_answers as Array<Record<string, unknown>>)
        .map((item) => ({
          q: typeof item?.q === 'string' ? item.q : '',
          a: typeof item?.a === 'string' ? item.a : '',
        }))
        .filter((item) => item.q || item.a)
        .slice(0, 5)
    : [];

  return {
    photos,
    konomiCards,
    specs: {
      ...(typeof specsRaw.age === 'string' && specsRaw.age ? { age: specsRaw.age } : {}),
      birthplace: specStr('birthplace', ''),
      mbti: specStr('mbti', '未設定'),
      holiday: specStr('holiday', ''),
      meetPref: specStr('meetPref', ''),
      bio: specStr('bio', ''),
    },
    purposeBadge,
    showFaculty: typeof specsRaw.showFaculty === 'boolean' ? specsRaw.showFaculty : true,
    showGrade: typeof specsRaw.showGrade === 'boolean' ? specsRaw.showGrade : true,
    qa,
  };
}

function sanitizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean)));
}

export async function fetchRemoteWorkspace(
  userId: string,
  fallbackUni: UniversityName
): Promise<RemoteWorkspaceSnapshot | null> {
  if (!isSupabaseConfigured || !supabase) return null;

  let userRow: RemoteUserRow | null = null;
  const extendedUserRes = await supabase
    .from('users')
    .select(EXTENDED_USER_PROFILE_SELECT)
    .eq('id', userId)
    .maybeSingle();
  if (!extendedUserRes.error) {
    userRow = (extendedUserRes.data as RemoteUserRow | null) ?? null;
  } else if (isMissingColumnPostgrestError(extendedUserRes.error)) {
    const baseUserRes = await supabase
      .from('users')
      .select(BASE_USER_PROFILE_SELECT)
      .eq('id', userId)
      .maybeSingle();
    userRow = (baseUserRes.data as RemoteUserRow | null) ?? null;
  }

  const uniId = userRow?.university_id ?? getUniversityId(fallbackUni);
  const resolvedUni = getUniversityNameById(uniId);

  const pendingInvitations = await listRemoteChatInvitations();
  if (pendingInvitations.length > 0) {
    await Promise.all(
      pendingInvitations.map((inv) => acceptRemoteChatInvitation(inv.room_id))
    );
  }

  const [
    boardsRes,
    favsRes,
    noticesRes,
    postsRes,
    likesRes,
    reportsRes,
    plansRes,
    roomsRes,
    komaRes,
    komaLikesRes,
    pushTokensRes,
    myKomaRes,
  ] = await Promise.all([
    supabase
      .from('boards')
      .select('id, name, is_official, is_minor, sort_order')
      .eq('university_id', uniId)
      .order('sort_order', { ascending: true }),
    supabase.from('board_favorites').select('board_id, is_favorite, last_visited_at').eq('user_id', userId),
    supabase
      .from('university_notices')
      .select('id, category, is_important, title, body, published_at, course_id, course_title, source_url, campus_code, expires_at, metadata')
      .eq('university_id', uniId)
      .order('published_at', { ascending: false })
      .limit(20),
    supabase.rpc('get_masked_board_posts', {
      p_university_id: uniId,
      p_board_id: null,
      p_before_created_at: null,
      p_limit: 50,
    }),
    supabase.from('post_likes').select('post_id').eq('user_id', userId),
    supabase.from('post_reports').select('post_id').eq('reporter_id', userId),
    supabase
      .from('timetable_plans')
      .select('id, plan_code')
      .eq('user_id', userId)
      .eq('semester', getCurrentSemester()),
    supabase
      .from('chat_rooms')
      .select('id, room_type, title, circle_badge, created_at, is_anonymous_peer, peer_withdrawn')
      .eq('university_id', uniId)
      .order('created_at', { ascending: false })
      .limit(20),
    supabase.rpc('get_komatomo_discovery_profiles'),
    supabase.from('komatomo_likes').select('to_user_id').eq('from_user_id', userId),
    supabase.from('push_tokens').select('favorite_stations, favorite_lines').eq('user_id', userId),
    supabase
      .from('komatomo_profiles')
      .select('user_id, university_id, is_active, photos, qa_answers, tags, konomi_cards, specs, gender')
      .eq('user_id', userId)
      .limit(1),
  ]);

  let resolvedMyKomaRow = Array.isArray(myKomaRes?.data)
    ? (myKomaRes.data[0] as Record<string, unknown> | undefined) ?? null
    : null;
  if (myKomaRes?.error && isMissingColumnPostgrestError(myKomaRes.error)) {
    const fallbackMyKomaRes = await supabase
      .from('komatomo_profiles')
      .select('user_id, university_id, is_active, photos, qa_answers, tags, konomi_cards, specs')
      .eq('user_id', userId)
      .limit(1);
    resolvedMyKomaRow = Array.isArray(fallbackMyKomaRes?.data)
      ? (fallbackMyKomaRes.data[0] as Record<string, unknown> | undefined) ?? null
      : null;
  }
  const myKomaProfile = mapRemoteMyKomaProfileRow(resolvedMyKomaRow);

  const favMap = new Map<string, { is_favorite: boolean; last_visited_at: string }>();
  for (const f of favsRes.data ?? []) {
    favMap.set(f.board_id, { is_favorite: f.is_favorite, last_visited_at: f.last_visited_at });
  }

  const boardNameById = new Map<string, string>();
  const existingBoardNames = new Set<string>();
  const boardDirectory: BoardDirectoryItem[] = (boardsRes.data ?? []).map((b) => {
    boardNameById.set(b.id, b.name);
    existingBoardNames.add(b.name.trim());
    const favEntry = favMap.get(b.id);
    return {
      id: b.id,
      name: b.name,
      minor: Boolean(b.is_minor),
      fav: favEntry ? Boolean(favEntry.is_favorite) : false,
    };
  });
  for (const officialName of OFFICIAL_BOARDS) {
    if (!existingBoardNames.has(officialName)) {
      boardDirectory.push({
        id: `official_${officialName}`,
        name: officialName,
        minor: false,
        fav: false,
      });
    }
  }

  const resolvedNoticeRows =
    noticesRes.error && isMissingColumnPostgrestError(noticesRes.error)
      ? (
          await supabase
            .from('university_notices')
            .select('id, category, is_important, title, body, published_at, course_id, course_title, source_url, campus_code, expires_at')
            .eq('university_id', uniId)
            .order('published_at', { ascending: false })
            .limit(20)
        ).data ?? []
      : noticesRes.data ?? [];

  const notices: NoticeItem[] = resolvedNoticeRows.map((n) => {
    const rawCat = String(n.category ?? 'university');
    const category: NoticeItem['category'] =
      rawCat === 'transit' || rawCat === 'university' || rawCat === 'course' || rawCat === 'circle'
        ? rawCat
        : 'university';
    const campusCode = (n as { campus_code?: string | null }).campus_code ?? null;
    const expiresAtIso = (n as { expires_at?: string | null }).expires_at ?? null;
    return {
      id: n.id,
      important: Boolean(n.is_important),
      tag: mapNoticeCategory(category, Boolean(n.is_important), n.title, campusCode),
      title: n.title,
      time: formatNoticeTimestampJa(n.published_at),
      detail: n.body,
      category,
      campusCode,
      expiresAtIso,
      courseId: (n as { course_id?: string | null }).course_id ?? null,
      courseTitle: (n as { course_title?: string | null }).course_title ?? null,
      sourceUrl: (n as { source_url?: string | null }).source_url ?? null,
      publishedAtIso: n.published_at ?? null,
      metadata: (n as { metadata?: Record<string, unknown> | null }).metadata ?? null,
    };
  });

  const rawPosts: MaskedPostRowInput[] =
    !postsRes.error && postsRes.data ? (postsRes.data as MaskedPostRowInput[]) : [];
  const postIds = rawPosts.map((p) => p.id);

  let rawComments: MaskedCommentRowInput[] = [];
  if (postIds.length > 0) {
    const rpcCommentsRes = await supabase.rpc('get_masked_post_comments', { p_post_ids: postIds });
    rawComments = !rpcCommentsRes.error
      ? ((rpcCommentsRes.data ?? []) as MaskedCommentRowInput[])
      : [];
  }

  // Strictly exclude `is_anonymous = true` rows from any `users` table lookup
  const authorIds = collectNonAnonymousAuthorIds([...rawPosts, ...rawComments]);

  const authorMap = new Map<string, AuthorProfileLookup>();
  if (authorIds.length > 0) {
    const authorsData = await fetchPublicUsersByIds(authorIds);
    for (const a of authorsData) {
      authorMap.set(a.id, { nickname: a.nickname, exp: a.exp_points ?? 0 });
    }
  }

  const likedPostSet = new Set((likesRes.data ?? []).map((l) => l.post_id));
  const reportedPostSet = new Set((reportsRes.data ?? []).map((r) => r.post_id));
  const commentsByPost = new Map<string, PostItem['comments']>();

  for (const c of rawComments) {
    const list = commentsByPost.get(c.post_id) ?? [];
    list.push(
      mapMaskedCommentRow({
        row: c,
        currentUserId: userId,
        authorMap,
        formatTime: formatRelativeJa,
        includeRankInAnonAuthor: true,
      })
    );
    commentsByPost.set(c.post_id, list);
  }

  const posts: PostItem[] = rawPosts.map((p) =>
    mapMaskedPostRow({
      row: p,
      boardName: boardNameById.get(p.board_id) ?? '何でも板',
      currentUserId: userId,
      authorMap,
      liked: likedPostSet.has(p.id),
      reportedByMe: reportedPostSet.has(p.id),
      comments: commentsByPost.get(p.id) ?? [],
      formatTime: formatRelativeJa,
      includeRankInAnonAuthor: true,
    })
  );

  const syllabusCourses: SyllabusCourseEntry[] =
    IS_DEMO_SEED_ENABLED && resolvedUni === '立命館大学' ? RITSUMEI_SYLLABUS : [];

  const planIds: Partial<Record<PlanCode, string>> = {};
  const plans: Record<PlanCode, TimetableCourse[]> = { A: [], B: [], C: [] };
  const planIdToCode = new Map<string, PlanCode>();
  for (const pl of plansRes.data ?? []) {
    const rawCode = String(pl.plan_code ?? '').toUpperCase();
    const code: PlanCode | null = rawCode === 'A' || rawCode === 'B' || rawCode === 'C' ? rawCode : null;
    if (code) {
      planIds[code] = pl.id;
      planIdToCode.set(pl.id, code);
    }
  }

  const remotePlanUuidList = Object.values(planIds).filter((v): v is string => Boolean(v));
  if (remotePlanUuidList.length > 0) {
    const primaryRes = await supabase
      .from('timetable_items')
      .select('id, plan_id, day_of_week, period, custom_title, custom_room, custom_prof, credits, color_idx, target_grade, actual_grade, absences, course_status, category, pass_fail, color_locked')
      .in('plan_id', remotePlanUuidList);

    const itemsData =
      primaryRes.error && !primaryRes.data
        ? (
            await supabase
              .from('timetable_items')
              .select('id, plan_id, day_of_week, period, custom_title, custom_room, custom_prof, credits, color_idx, target_grade, absences')
              .in('plan_id', remotePlanUuidList)
          ).data
        : primaryRes.data;

    for (const item of (itemsData ?? []) as Array<Record<string, unknown>>) {
      const code = planIdToCode.get(String(item.plan_id ?? ''));
      if (!code) continue;
      const rawStatus = String(item.course_status ?? 'normal');
      const status: TimetableCourse['status'] =
        rawStatus === 'cancelled' || rawStatus === 'makeup' ? rawStatus : 'normal';
      const rawCat = typeof item.category === 'string' ? item.category : '';
      const validCat = (['教養', '外国語', '専門必修', '専門選択', '自由'] as const).includes(rawCat as CourseCategory)
        ? (rawCat as CourseCategory)
        : undefined;
      plans[code].push({
        id: String(item.id),
        day: Number(item.day_of_week ?? 0),
        period: Number(item.period ?? 1),
        name: String(item.custom_title ?? ''),
        room: String(item.custom_room ?? '未定'),
        prof: String(item.custom_prof ?? '担当教員'),
        credits: Number(item.credits) || 2,
        colorIdx: Number(item.color_idx ?? 0),
        ...(typeof item.color_locked === 'boolean' ? { colorLocked: item.color_locked } : {}),
        grade: (item.target_grade as GradeLabel) ?? 'A+',
        ...(item.actual_grade ? { actualGrade: item.actual_grade as GradeLabel } : {}),
        ...(validCat ? { category: validCat } : {}),
        ...(typeof item.pass_fail === 'boolean' ? { passFail: item.pass_fail } : {}),
        absences: Number(item.absences ?? 0),
        status,
        examInfo: '期末試験・レポート',
        reviews: [],
      });
    }
    plans.A = collapseConsecutiveTimetableCourses(plans.A);
    plans.B = collapseConsecutiveTimetableCourses(plans.B);
    plans.C = collapseConsecutiveTimetableCourses(plans.C);
  }

  let resolvedRoomsData = (roomsRes.data ?? []) as Array<{
    id: string;
    room_type: string;
    title: string | null;
    circle_badge: string | null;
    created_at: string;
    is_anonymous_peer?: boolean | null;
    peer_withdrawn?: boolean | null;
  }>;
  if (roomsRes.error && isMissingColumnPostgrestError(roomsRes.error)) {
    const fallbackWithAnon = await supabase
      .from('chat_rooms')
      .select('id, room_type, title, circle_badge, created_at, is_anonymous_peer')
      .eq('university_id', uniId)
      .order('created_at', { ascending: false })
      .limit(20);
    if (fallbackWithAnon.error && isMissingColumnPostgrestError(fallbackWithAnon.error)) {
      const fallbackRoomsRes = await supabase
        .from('chat_rooms')
        .select('id, room_type, title, circle_badge, created_at')
        .eq('university_id', uniId)
        .order('created_at', { ascending: false })
        .limit(20);
      resolvedRoomsData = (fallbackRoomsRes.data ?? []) as typeof resolvedRoomsData;
    } else {
      resolvedRoomsData = (fallbackWithAnon.data ?? []) as typeof resolvedRoomsData;
    }
  }
  const roomsData = resolvedRoomsData;
  const anonymousPeerRoomIds = new Set(
    roomsData
      .filter(
        (r) =>
          Boolean(r.is_anonymous_peer) ||
          (r.room_type === 'dm' && typeof r.title === 'string' && r.title.startsWith('フリマ: '))
      )
      .map((r) => r.id)
  );
  const roomIds = roomsData.map((r) => r.id);
  type DmPeerStateRow = {
    room_id: string;
    active_peer_count: number;
    pending_invite_count: number;
    peer_withdrawn: boolean;
    peer_left_room?: boolean;
    peer_id?: string | null;
    peer_name?: string | null;
    peer_avatar_url?: string | null;
    peer_doodle_no?: number | null;
  };
  type RoomMemberSelectRow = {
    room_id: string;
    user_id: string;
    role: string | null;
    last_read_at?: string | null;
    history_cleared_at?: string | null;
  };
  const fetchRoomMembersRows = async (): Promise<{ data: RoomMemberSelectRow[] }> => {
    if (!supabase) return { data: [] };
    const res = await supabase
      .from('chat_members')
      .select('room_id, user_id, role, last_read_at, history_cleared_at')
      .in('room_id', roomIds);
    if (res.error && isMissingColumnPostgrestError(res.error)) {
      const fb = await supabase
        .from('chat_members')
        .select('room_id, user_id, role, last_read_at')
        .in('room_id', roomIds);
      return { data: (fb.data ?? []) as RoomMemberSelectRow[] };
    }
    return { data: (res.data ?? []) as RoomMemberSelectRow[] };
  };
  const [msgsRes, roomMembersRes, peerStatesRes] =
    roomIds.length > 0
      ? await Promise.all([
          supabase
            .from('messages')
            .select('id, room_id, sender_id, body, created_at')
            .in('room_id', roomIds)
            .order('created_at', { ascending: false })
            .limit(1000)
            .then((res) => ({
              ...res,
              data: Array.isArray(res.data) ? [...res.data].reverse() : res.data,
            })),
          fetchRoomMembersRows(),
          supabase
            .rpc('get_my_dm_room_peer_states', { p_room_ids: roomIds })
            .then((res) => (res.error ? { data: null } : res)),
        ])
      : [
          { data: [] as { id: string; room_id: string; sender_id: string; body: string | null; created_at: string }[] },
          { data: [] as RoomMemberSelectRow[] },
          { data: null as DmPeerStateRow[] | null },
        ];
  const peerStateByRoom = new Map<string, DmPeerStateRow>(
    Array.isArray(peerStatesRes?.data)
      ? (peerStatesRes.data as DmPeerStateRow[]).map((row) => [row.room_id, row])
      : []
  );

  const memberUserIds = Array.from(
    new Set(
      (roomMembersRes.data ?? [])
        .filter((m) => !(anonymousPeerRoomIds.has(m.room_id) && m.user_id !== userId))
        .map((m) => m.user_id)
        .filter((id): id is string => Boolean(id && /^[0-9a-f-]{36}$/i.test(id)))
    )
  );
  const memberProfiles =
    memberUserIds.length > 0 ? await fetchPublicUsersByIds(memberUserIds) : [];
  const memberProfileMap = new Map(memberProfiles.map((u) => [u.id, u]));

  const membersByRoom = new Map<string, DmThreadMember[]>();
  const managersByRoom = new Map<string, string[]>();
  const myLastReadAtByRoom = new Map<string, number>();
  const myClearedAtByRoom = new Map<string, number>();
  const peerLastReadAtByRoom = new Map<string, number>();
  for (const row of roomMembersRes.data ?? []) {
    const isAnonPeerRow = anonymousPeerRoomIds.has(row.room_id) && row.user_id !== userId;
    const prof = isAnonPeerRow ? undefined : memberProfileMap.get(row.user_id);
    const isWithdrawnMember = !isAnonPeerRow && row.user_id !== userId && !prof;
    const displayName = isAnonPeerRow
      ? 'フリマ出品者'
      : isWithdrawnMember
        ? '退会済みユーザー'
        : (prof?.nickname?.trim() || 'キャンパスメンバー');
    const isMgr = row.role === 'owner' || row.role === 'admin';
    const rawReadIso = typeof row.last_read_at === 'string' ? row.last_read_at : null;
    const readAtMs = rawReadIso ? Date.parse(rawReadIso) : 0;
    if (Number.isFinite(readAtMs) && readAtMs > 0) {
      if (row.user_id === userId) {
        myLastReadAtByRoom.set(row.room_id, Math.max(myLastReadAtByRoom.get(row.room_id) ?? 0, readAtMs));
      } else {
        peerLastReadAtByRoom.set(row.room_id, Math.max(peerLastReadAtByRoom.get(row.room_id) ?? 0, readAtMs));
      }
    }
    if (row.user_id === userId && typeof row.history_cleared_at === 'string') {
      const clearedAtMs = Date.parse(row.history_cleared_at);
      if (Number.isFinite(clearedAtMs) && clearedAtMs > 0) {
        myClearedAtByRoom.set(row.room_id, Math.max(myClearedAtByRoom.get(row.room_id) ?? 0, clearedAtMs));
      }
    }
    const list = membersByRoom.get(row.room_id) ?? [];
    list.push({
      id: isAnonPeerRow ? `anon_peer_${row.room_id}` : row.user_id,
      name: displayName,
      avatarUrl: isAnonPeerRow || isWithdrawnMember ? null : (prof?.custom_photo_key ?? null),
      sub: isAnonPeerRow ? 'フリマ取引' : isWithdrawnMember ? '退会したユーザー' : isMgr ? 'マネージャー' : 'メンバー',
      doodleIdx: isAnonPeerRow || isWithdrawnMember ? 0 : Math.max(0, Math.min(34, (prof?.doodle_no ?? 1) - 1)),
      role: isMgr ? 'manager' : 'member',
      ...(isWithdrawnMember ? { isWithdrawn: true } : {}),
    });
    membersByRoom.set(row.room_id, list);
    if (isMgr && !isAnonPeerRow && !isWithdrawnMember) {
      const mgrs = managersByRoom.get(row.room_id) ?? [];
      if (!mgrs.includes(displayName)) mgrs.push(displayName);
      managersByRoom.set(row.room_id, mgrs);
    }
  }

  const msgsByRoom = new Map<string, DmThread['messages']>();
  for (const m of msgsRes.data ?? []) {
    const myClearedAtMs = myClearedAtByRoom.get(m.room_id) ?? 0;
    if (myClearedAtMs > 0) {
      const msgTs = Date.parse(m.created_at);
      if (Number.isFinite(msgTs) && msgTs <= myClearedAtMs) {
        continue;
      }
    }
    const list = msgsByRoom.get(m.room_id) ?? [];
    const decoded = decodeRemoteChatBody(m.body);
    const isSystem = decoded.extra.from === 'system';
    const resolvedFrom: ChatMessage['from'] = isSystem
      ? 'system'
      : m.sender_id === userId
        ? 'me'
        : 'them';
    list.push({
      id: m.id,
      senderId: m.sender_id,
      text: decoded.text,
      ...decoded.extra,
      from: resolvedFrom,
      ...(isSystem ? {} : { deliveryStatus: 'sent' as const }),
      time: formatChatBubbleTime(m.created_at),
      createdAtIso: m.created_at,
    });
    msgsByRoom.set(m.room_id, list);
  }

  const dmRoomMetaById = new Map<string, PolicyDmRoomMeta>(
    roomsData.map((r) => [
      r.id,
      {
        createdAtIso: r.created_at,
        myLastReadAtMs: myLastReadAtByRoom.get(r.id) ?? 0,
        isAnonFleaRoom: anonymousPeerRoomIds.has(r.id),
      },
    ])
  );
  const rawDmThreads: DmThread[] = roomsData
    .filter((r) => r.room_type !== 'komatomo')
    .map((r, idx) => {
      const msgs = dedupeOneTimeSystemMessages(sortMessagesChronologically(msgsByRoom.get(r.id) ?? []));
      const cat: DmThread['category'] =
        r.room_type === 'circle' ? 'サークル' : r.room_type === 'notice' ? '公式・通知' : '友だち';
      const circleBadge = decodeRemoteCircleBadge(r.circle_badge);
      const lastMsgIso = msgs.length > 0 ? msgs[msgs.length - 1].createdAtIso ?? r.created_at : r.created_at;
      const roomMembers = membersByRoom.get(r.id);
      const managerNames = managersByRoom.get(r.id);
      const isAnonFleaRoom = anonymousPeerRoomIds.has(r.id);
      const peerState = peerStateByRoom.get(r.id);
      const activeDirectPeer =
        cat === '友だち' && !isAnonFleaRoom
          ? roomMembers?.find((member) => member.id !== userId)
          : undefined;
      const rpcDirectPeer: DmThreadMember | undefined =
        cat === '友だち' &&
        !isAnonFleaRoom &&
        !activeDirectPeer &&
        peerState &&
        !peerState.peer_withdrawn &&
        peerState.peer_name
          ? {
              id: peerState.peer_id ?? `peer_${r.id}`,
              name: peerState.peer_name,
              avatarUrl: peerState.peer_avatar_url ?? null,
              sub: '友だち',
              doodleIdx: Math.max(0, Math.min(34, (peerState.peer_doodle_no ?? 1) - 1)),
              role: 'member',
            }
          : undefined;
      const directPeer = activeDirectPeer ?? rpcDirectPeer;
      const resolvedMembers =
        rpcDirectPeer && roomMembers
          ? [...roomMembers, rpcDirectPeer]
          : roomMembers;
      const rawRoomTitle = typeof r.title === 'string' ? r.title.trim() : '';
      const hasLivePeerState = Boolean(
        peerState &&
          !peerState.peer_withdrawn &&
          (peerState.peer_name ||
            peerState.peer_id ||
            peerState.peer_left_room ||
            peerState.active_peer_count > 0 ||
            peerState.pending_invite_count > 0)
      );
      const isWithdrawnDm =
        cat === '友だち' &&
        !hasLivePeerState &&
        (Boolean(peerState?.peer_withdrawn) ||
          Boolean(r.peer_withdrawn) ||
          Boolean(directPeer?.isWithdrawn) ||
          (!isAnonFleaRoom &&
            !directPeer &&
            !peerState &&
            (msgs.some((m) => m.from === 'them') ||
              rawRoomTitle === '学生' ||
              rawRoomTitle === '退会済みユーザー' ||
              rawRoomTitle === '')));
      const myReadAtMs = myLastReadAtByRoom.get(r.id) ?? 0;
      const myClearedAtMs = myClearedAtByRoom.get(r.id) ?? 0;
      const peerReadAtMs = peerLastReadAtByRoom.get(r.id) ?? 0;
      let latestIncomingMs = 0;
      for (const msg of msgs) {
        if (msg.from !== 'them' || !msg.createdAtIso) continue;
        const ts = Date.parse(msg.createdAtIso);
        if (Number.isFinite(ts) && ts > latestIncomingMs) latestIncomingMs = ts;
      }
      return {
        id: r.id,
        ...(!isAnonFleaRoom && !isWithdrawnDm && directPeer?.id ? { profileId: directPeer.id } : {}),
        category: cat,
        name: isWithdrawnDm
          ? '退会済みユーザー'
          : isAnonFleaRoom
            ? (rawRoomTitle || 'フリマ出品者')
            : (directPeer?.name ?? (rawRoomTitle && rawRoomTitle !== '学生' ? rawRoomTitle : 'キャンパスチャット')),
        avatarUrl: isAnonFleaRoom || isWithdrawnDm ? null : (directPeer?.avatarUrl ?? null),
        sub: isWithdrawnDm
          ? '退会したユーザー'
          : isAnonFleaRoom
            ? 'フリマ取引'
            : circleBadge?.label ??
              (cat === 'サークル'
                ? resolvedMembers && resolvedMembers.length > 0
                  ? `メンバー: ${resolvedMembers.map((m) => m.name).join('・')}`
                  : 'グループチャット'
                : cat),
        doodleIdx: isWithdrawnDm ? 0 : (directPeer?.doodleIdx ?? (idx * 5) % 35),
        unread: Boolean(latestIncomingMs > 0 && latestIncomingMs > myReadAtMs),
        ...(isAnonFleaRoom ? { isAnonymousPeer: true } : {}),
        ...(isWithdrawnDm ? { peerWithdrawn: true } : {}),
        ...(peerReadAtMs > 0 ? { peerLastReadAtMs: peerReadAtMs } : {}),
        ...(myClearedAtMs > 0 ? { historyClearedAtMs: myClearedAtMs } : {}),
        time: formatNoticeRelativeDate(lastMsgIso),
        lastMessageAt: lastMsgIso,
        circleBadge,
        ...(resolvedMembers && resolvedMembers.length > 0 ? { members: resolvedMembers } : {}),
        ...(managerNames && managerNames.length > 0 ? { managerNames } : {}),
        messages: msgs,
      };
    });
  const chatDeviceAnchorMs = getOrInitChatDeviceAnchorMs(userId);
  const dmThreads: DmThread[] = applyKakaoReinstallDmPolicy({
    threads: rawDmThreads,
    metaByRoomId: dmRoomMetaById,
    anchorMs: chatDeviceAnchorMs,
  });

  const komaLikedSet = new Set((komaLikesRes.data ?? []).map((l) => l.to_user_id));
  const komaRows = (komaRes.data ?? []) as Array<{
    user_id: string;
    nickname: string | null;
    faculty: string | null;
    grade: string | null;
    doodle_no: number | null;
    photos: unknown;
    qa_answers: unknown;
    tags: unknown;
    specs?: Record<string, unknown> | null;
    gender?: string | null;
    free_slots?: unknown;
  }>;
  const komaPublicProfiles = komaRows.length > 0
    ? await fetchPublicUsersByIds(komaRows.map((row) => row.user_id))
    : [];
  const komaPublicProfileById = new Map(komaPublicProfiles.map((profile) => [profile.id, profile]));
  const komaProfiles: KomaProfile[] = komaRows.map((kp, idx) => {
    const accountProfile = komaPublicProfileById.get(kp.user_id);
    return mapKomaDiscoveryProfile({ ...kp, nickname: accountProfile?.nickname || kp.nickname, faculty: accountProfile?.faculty || kp.faculty, grade: accountProfile?.grade || kp.grade, doodle_no: accountProfile?.doodle_no ?? kp.doodle_no, custom_photo_key: accountProfile?.custom_photo_key, liked: komaLikedSet.has(kp.user_id), createdOrder: idx + 1 });
  });

  const pushTokenRows = Array.isArray(pushTokensRes?.data)
    ? (pushTokensRes.data as Array<{ favorite_stations?: unknown; favorite_lines?: unknown }>)
    : [];
  const pushTokenStations = sanitizeStringArray(pushTokenRows.flatMap((row) => (Array.isArray(row.favorite_stations) ? row.favorite_stations : [])));
  const pushTokenLines = sanitizeStringArray(pushTokenRows.flatMap((row) => (Array.isArray(row.favorite_lines) ? row.favorite_lines : [])));
  const userStations = sanitizeStringArray(userRow?.favorite_stations);
  const userLines = sanitizeStringArray(userRow?.favorite_lines);
  const resolvedFavoriteStations = userStations.length > 0 ? userStations : pushTokenStations;
  const resolvedFavoriteLines = userLines.length > 0 ? userLines : pushTokenLines;
  const remoteAppPrefs =
    userRow?.app_prefs && typeof userRow.app_prefs === 'object' ? (userRow.app_prefs as RemoteUserAppPrefs) : null;
  const hasRemoteCourses = plans.A.length + plans.B.length + plans.C.length > 0;
  const resolvedInitialSetupDone =
    typeof userRow?.initial_setup_done === 'boolean'
      ? userRow.initial_setup_done || hasRemoteCourses || resolvedFavoriteStations.length > 0 || resolvedFavoriteLines.length > 0
      : hasRemoteCourses || resolvedFavoriteStations.length > 0 || resolvedFavoriteLines.length > 0;
  const rawSelectedCampus =
    typeof userRow?.selected_campus === 'string' && userRow.selected_campus.trim()
      ? (userRow.selected_campus.trim() as CampusName)
      : remoteAppPrefs?.selectedCampus && typeof remoteAppPrefs.selectedCampus === 'string'
        ? remoteAppPrefs.selectedCampus
        : null;

  const resolvedProfileFaculty = (() => {
    const rowFac = typeof userRow?.faculty === 'string' ? userRow.faculty.trim() : '';
    if (rowFac && rowFac !== '未設定') return rowFac;
    const prefFac = typeof remoteAppPrefs?.faculty === 'string' ? remoteAppPrefs.faculty.trim() : '';
    if (prefFac && prefFac !== '未設定') return prefFac;
    return '';
  })();
  const resolvedProfileYear = (() => {
    const rowGrade = typeof userRow?.grade === 'string' ? userRow.grade.trim() : '';
    if (rowGrade) return rowGrade;
    const prefYear = typeof remoteAppPrefs?.year === 'string' ? remoteAppPrefs.year.trim() : '';
    return prefYear;
  })();

  return {
    profile: userRow
      ? {
          uni: resolvedUni,
          nickname: userRow.nickname,
          customPhotoUrl: userRow.custom_photo_key ?? null,
          faculty: resolvedProfileFaculty,
          year: resolvedProfileYear,
          doodleIdx: Math.max(0, Math.min(34, (userRow.doodle_no ?? 1) - 1)),
          exp: userRow.exp_points ?? 0,
          permLocation: Boolean(userRow.location_sharing_enabled),
          permPush: Boolean(userRow.push_enabled),
          adFreeContributor: Boolean(userRow.ad_free_until && new Date(userRow.ad_free_until) > new Date()),
          initialSetupDone: resolvedInitialSetupDone,
          selectedCampus: rawSelectedCampus,
          favoriteStations: resolvedFavoriteStations,
          favoriteLines: resolvedFavoriteLines,
          firstPeriodReminder:
            typeof userRow.first_period_reminder === 'boolean'
              ? userRow.first_period_reminder
              : typeof remoteAppPrefs?.firstPeriodReminder === 'boolean'
                ? remoteAppPrefs.firstPeriodReminder
                : true,
          academicNoticePush:
            typeof userRow.academic_notice_push === 'boolean'
              ? userRow.academic_notice_push
              : typeof remoteAppPrefs?.academicNoticePush === 'boolean'
                ? remoteAppPrefs.academicNoticePush
                : true,
          conveniencePushPrefs: normalizeConveniencePushPrefs(remoteAppPrefs?.convenienceNoticePush),
          appPrefs: remoteAppPrefs,
          verificationTier: normalizeVerificationTier(userRow.verification_tier),
          provisionalIntakeYear:
            typeof userRow.provisional_intake_year === 'number' ? userRow.provisional_intake_year : null,
          acJpUpgradeDeadline:
            typeof userRow.ac_jp_upgrade_deadline === 'string' ? userRow.ac_jp_upgrade_deadline : null,
          provisionalStatus: normalizeProvisionalStatus(userRow.provisional_status),
        }
      : null,
    boardDirectory,
    notices,
    posts,
    syllabusCourses,
    planIds,
    plans,
    dmThreads,
    komaProfiles,
    myKomaProfile,
  };
}

export async function createRemoteMinorBoard(
  uni: UniversityName,
  userId: string,
  name: string,
  customSlug?: string
): Promise<BoardDirectoryItem | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  const uniId = getUniversityId(uni);
  const slug = customSlug?.trim() || `m-${Date.now().toString(36)}`;
  const { data, error } = await supabase
    .from('boards')
    .insert({
      university_id: uniId,
      slug,
      name,
      is_official: false,
      is_minor: true,
      sort_order: 200,
      manager_user_id: userId,
    })
    .select('id, name, is_minor')
    .single();
  if (error || !data) return null;

  await supabase.from('board_favorites').upsert({
    user_id: userId,
    board_id: data.id,
    is_favorite: true,
    last_visited_at: new Date().toISOString(),
  });

  return { id: data.id, name: data.name, minor: true, fav: true };
}

export async function setRemoteBoardFavorite(userId: string, boardId: string, isFav: boolean): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  await supabase.from('board_favorites').upsert({
    user_id: userId,
    board_id: boardId,
    is_favorite: isFav,
    last_visited_at: new Date().toISOString(),
  });
}

export async function createRemotePost(params: {
  uni: UniversityName;
  userId: string;
  boardId: string;
  isAnonymous: boolean;
  title: string;
  body: string;
  courseTag?: string;
  images?: BoardPostImage[];
  embedUrl?: string | null;
  fleaStatus?: FleaPostStatus | '手渡し完了';
  fleaSpot?: string;
  fleaSpotCoords?: { lat: number; lng: number } | null;
  fleaPrice?: number | null;
}): Promise<{ id: string } | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  const basePayload = {
    university_id: getUniversityId(params.uni),
    board_id: params.boardId,
    author_id: params.userId,
    is_anonymous: params.isAnonymous,
    title: params.title,
    body: encodeCourseTagIntoBody(params.body, params.courseTag),
    like_count: 0,
  };
  const hasMedia = (params.images && params.images.length > 0) || Boolean(params.embedUrl);
  const normCoords = params.fleaSpotCoords
    ? normalizeWorldCoordinates(params.fleaSpotCoords.lat, params.fleaSpotCoords.lng)
    : null;
  const hasFleaPrice = typeof params.fleaPrice === 'number' && Number.isFinite(params.fleaPrice) && params.fleaPrice >= 0;
  const normPrice = hasFleaPrice ? Math.floor(params.fleaPrice as number) : null;
  const hasFleaSpot = Boolean(params.fleaSpot?.trim() || normCoords || hasFleaPrice);
  const fleaSpotLabel = (params.fleaSpot ?? '').trim() || (normCoords ? 'マップ指定の手渡し場所' : '正門前');

  const fullPayload = {
    ...basePayload,
    ...(hasMedia
      ? {
          images: params.images ?? [],
          embed_url: params.embedUrl ?? null,
        }
      : {}),
    ...(hasFleaSpot
      ? {
          flea_status: params.fleaStatus ?? '募集中',
          flea_spot: fleaSpotLabel,
          ...(normCoords ? { flea_lat: normCoords.lat, flea_lng: normCoords.lng } : {}),
          ...(normPrice !== null ? { flea_price: normPrice } : {}),
        }
      : {}),
  };

  let { data, error } = await supabase
    .from('posts')
    .insert(fullPayload)
    .select('id')
    .single();

  // Graceful fallback if DB migration for `flea_price`/`flea_lat`/`flea_lng` or `images`/`embed_url` has not yet been applied
  if (error && (error.code === '42703' || error.code === 'PGRST204' || /flea_price|flea_lat|flea_lng|images|embed_url/i.test(error.message ?? ''))) {
    const missingMediaCols = /images|embed_url/i.test(error.message ?? '');
    if (missingMediaCols && hasMedia) return null;
    const encodedSpotPayload = {
      ...basePayload,
      ...(!missingMediaCols && hasMedia
        ? {
            images: params.images ?? [],
            embed_url: params.embedUrl ?? null,
          }
        : {}),
      ...(hasFleaSpot
        ? {
            flea_status: params.fleaStatus ?? '募集中',
            flea_spot: encodeFleaSpotFallback(fleaSpotLabel, normCoords, normPrice),
          }
        : {}),
    };
    const retry = await supabase
      .from('posts')
      .insert(encodedSpotPayload)
      .select('id')
      .single();
    data = retry.data;
    error = retry.error;

    if (error && (error.code === '42703' || error.code === 'PGRST204')) {
      if (hasMedia) return null;
      const bareRetry = await supabase
        .from('posts')
        .insert(basePayload)
        .select('id')
        .single();
      data = bareRetry.data;
      error = bareRetry.error;
    }
  }

  if (error || !data) return null;

  return { id: data.id };
}

export async function setRemotePostLike(postId: string, userId: string, liked: boolean): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  if (liked) {
    const { error } = await supabase.from('post_likes').upsert({ post_id: postId, user_id: userId });
    if (!error) {
      void dispatchSocialPushEvent({
        eventType: 'post_like',
        postId,
      });
    }
  } else {
    await supabase.from('post_likes').delete().eq('post_id', postId).eq('user_id', userId);
  }
}

export async function addRemotePostComment(params: {
  postId: string;
  userId: string;
  isAnonymous: boolean;
  anonLabel: string;
  body: string;
}): Promise<{ id: string } | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  const { data, error } = await supabase
    .from('post_comments')
    .insert({
      post_id: params.postId,
      author_id: params.userId,
      is_anonymous: params.isAnonymous,
      anon_label: params.anonLabel,
      body: params.body,
    })
    .select('id')
    .single();
  if (error || !data) return null;
  void dispatchSocialPushEvent({
    eventType: 'post_comment',
    postId: params.postId,
    previewText: params.body,
  });
  return { id: data.id };
}

export async function adminDeleteContentAndPurge(params: {
  targetType: 'post' | 'feed' | 'group';
  targetId: string;
}): Promise<{ ok: boolean; queuedCount?: number; purgedCount?: number; error?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'サーバー接続が未設定です。' };
  }
  const { data, error } = await supabase.functions.invoke('admin-moderation', {
    body: {
      action: 'delete_content_and_purge',
      targetType: params.targetType,
      targetId: params.targetId,
    },
  });
  const rec = (data ?? {}) as { ok?: boolean; queuedCount?: number; purgedCount?: number; error?: string };
  if (error || !rec.ok) {
    return {
      ok: false,
      error: rec.error || error?.message || 'コンテンツの完全削除に失敗しました。',
    };
  }
  return {
    ok: true,
    queuedCount: Number(rec.queuedCount ?? 0),
    purgedCount: Number(rec.purgedCount ?? 0),
  };
}

export async function adminBanUser(params: {
  userId: string;
  reason?: string;
  alsoDeleteContent?: { targetType: 'post' | 'feed' | 'group'; targetId: string };
}): Promise<{ ok: boolean; deletedContent?: { queuedCount: number; purgedCount: number } | null; error?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'サーバー接続が未設定です。' };
  }
  const { data, error } = await supabase.functions.invoke('admin-moderation', {
    body: {
      action: 'ban_user',
      userId: params.userId,
      ...(params.reason ? { reason: params.reason } : {}),
      ...(params.alsoDeleteContent ? { alsoDeleteContent: params.alsoDeleteContent } : {}),
    },
  });
  const rec = (data ?? {}) as {
    ok?: boolean;
    deletedContent?: { queuedCount: number; purgedCount: number } | null;
    error?: string;
  };
  if (error || !rec.ok) {
    return {
      ok: false,
      error: rec.error || error?.message || 'アカウントの永久停止に失敗しました。',
    };
  }
  return {
    ok: true,
    deletedContent: rec.deletedContent ?? null,
  };
}

export async function submitRemotePostReport(
  postId: string,
  userId: string
): Promise<{ reportCount: number; blinded: boolean; authorStrikes?: number } | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  if (!/^[0-9a-f-]{36}$/i.test(postId) || !/^[0-9a-f-]{36}$/i.test(userId)) {
    throw new Error('通報対象の投稿を確認できませんでした。');
  }
  const { data: rpcData, error: rpcErr } = await supabase.rpc('report_board_post_with_strike_v10', {
    p_post_id: postId,
    p_reporter_id: userId,
  });
  if (rpcErr || !rpcData) {
    throw new Error(
      formatSupabaseAuthErrorJa(
        rpcErr?.message ?? '',
        '投稿の通報を保存できませんでした。通信状態を確認して再試行してください。'
      )
    );
  }
  const r = rpcData as { report_count?: number; is_blinded?: boolean; author_strikes?: number };
  void triggerAdminAlertPush({
    eventKind: 'post_report',
    targetId: postId,
  });
  return {
    reportCount: Number(r.report_count ?? 1),
    blinded: Boolean(r.is_blinded),
    authorStrikes: typeof r.author_strikes === 'number' ? r.author_strikes : undefined,
  };
}

const VALID_TARGET_GRADES = new Set(['A+', 'S', 'A', 'B', 'C', 'D', 'F', 'P']);

function sanitizeRemoteCoursePayload(course: TimetableCourse) {
  const rawDay = Number(course.day);
  const rawPeriod = Number(course.period);
  const rawCredits = Number(course.credits);
  const rawColor = Math.trunc(Number(course.colorIdx) || 0);
  const normalizedColor = ((rawColor % TT_COLORS.length) + TT_COLORS.length) % TT_COLORS.length;
  const rawAbsences = Math.trunc(Number(course.absences) || 0);
  const rawTargetGrade = typeof course.grade === 'string' ? course.grade.trim() : '';
  const rawActualGrade = typeof course.actualGrade === 'string' ? course.actualGrade.trim() : '';
  const validCategories: CourseCategory[] = ['教養', '外国語', '専門必修', '専門選択', '自由'];
  const normalizedCategory: CourseCategory = validCategories.includes(course.category as CourseCategory)
    ? (course.category as CourseCategory)
    : '専門選択';

  return {
    day_of_week: Number.isInteger(rawDay) ? Math.max(0, Math.min(5, rawDay)) : 0,
    period: Number.isInteger(rawPeriod) ? Math.max(1, Math.min(14, rawPeriod)) : 1,
    custom_title: String(course.name ?? '').trim() || '講義',
    custom_room: String(course.room ?? '').trim() || '未定',
    custom_prof: String(course.prof ?? '').trim() || '担当教員',
    credits: Number.isFinite(rawCredits) && rawCredits > 0 ? Math.min(12, rawCredits) : 2,
    color_idx: normalizedColor,
    color_locked: Boolean(course.colorLocked),
    target_grade: VALID_TARGET_GRADES.has(rawTargetGrade) ? rawTargetGrade : 'A+',
    actual_grade: rawActualGrade && VALID_TARGET_GRADES.has(rawActualGrade) ? rawActualGrade : null,
    category: normalizedCategory,
    pass_fail: Boolean(course.passFail),
    absences: Math.max(0, Math.min(15, rawAbsences)),
  };
}

export async function addRemoteTimetableCourse(
  planId: string,
  course: Omit<TimetableCourse, 'id'>
): Promise<{ id: string; remoteSlotIds?: string[] } | null> {
  if (!isSupabaseConfigured || !supabase || !planId) return null;
  const coveredPeriods = getCourseCoveredPeriods(course).filter((p) => p >= 1 && p <= 14);
  const periodsToSync = coveredPeriods.length > 0 ? coveredPeriods : [Math.max(1, Math.min(14, Math.trunc(course.period || 1)))];

  const slotIds: string[] = [];
  for (const period of periodsToSync) {
    const normalized = sanitizeRemoteCoursePayload({ ...course, period, id: 'temp' });
    const basePayload = {
      plan_id: planId,
      day_of_week: normalized.day_of_week,
      period: normalized.period,
      custom_title: normalized.custom_title,
      custom_room: normalized.custom_room,
      custom_prof: normalized.custom_prof,
      credits: normalized.credits,
      color_idx: normalized.color_idx,
      target_grade: normalized.target_grade,
      absences: normalized.absences,
    };
    const payload: Record<string, unknown> = {
      ...basePayload,
      category: normalized.category,
      pass_fail: normalized.pass_fail,
      color_locked: normalized.color_locked,
    };
    if (normalized.actual_grade) payload.actual_grade = normalized.actual_grade;
    if (course.status && course.status !== 'normal') payload.course_status = course.status;
    let { data, error } = await supabase
      .from('timetable_items')
      .upsert(payload, { onConflict: 'plan_id,day_of_week,period' })
      .select('id')
      .single();
    if (error) {
      const fallback = await supabase
        .from('timetable_items')
        .upsert(basePayload, { onConflict: 'plan_id,day_of_week,period' })
        .select('id')
        .single();
      data = fallback.data;
      error = fallback.error;
    }
    if (!error && data?.id) {
      slotIds.push(data.id);
    }
  }
  if (slotIds.length === 0) return null;
  return {
    id: slotIds[0],
    ...(slotIds.length > 1 ? { remoteSlotIds: slotIds } : {}),
  };
}

export async function updateRemoteTimetableCourse(
  itemIdOrIds: string | string[],
  patch: Partial<TimetableCourse>
): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const targetIds = (Array.isArray(itemIdOrIds) ? itemIdOrIds : [itemIdOrIds]).filter(Boolean);
  if (targetIds.length === 0) return;

  const dbPatch: Record<string, unknown> = {};
  if (patch.name !== undefined) dbPatch.custom_title = patch.name;
  if (patch.room !== undefined) dbPatch.custom_room = patch.room;
  if (patch.prof !== undefined) dbPatch.custom_prof = patch.prof;
  if (patch.credits !== undefined) dbPatch.credits = patch.credits;
  if (patch.colorIdx !== undefined) dbPatch.color_idx = patch.colorIdx;
  if (patch.colorLocked !== undefined) dbPatch.color_locked = Boolean(patch.colorLocked);
  if (patch.grade !== undefined) dbPatch.target_grade = patch.grade;
  if ('actualGrade' in patch) dbPatch.actual_grade = patch.actualGrade ?? null;
  if (patch.category !== undefined) dbPatch.category = patch.category;
  if (patch.passFail !== undefined) dbPatch.pass_fail = Boolean(patch.passFail);
  if (patch.absences !== undefined) dbPatch.absences = patch.absences;
  if (patch.status !== undefined) dbPatch.course_status = patch.status;
  if (Object.keys(dbPatch).length === 0) return;
  const { error } = await supabase.from('timetable_items').update(dbPatch).in('id', targetIds);
  if (
    error &&
    ('actual_grade' in dbPatch ||
      'course_status' in dbPatch ||
      'category' in dbPatch ||
      'pass_fail' in dbPatch ||
      'color_locked' in dbPatch)
  ) {
    delete dbPatch.actual_grade;
    delete dbPatch.course_status;
    delete dbPatch.category;
    delete dbPatch.pass_fail;
    delete dbPatch.color_locked;
    if (Object.keys(dbPatch).length > 0) {
      await supabase.from('timetable_items').update(dbPatch).in('id', targetIds);
    }
  }
}

export async function deleteRemoteTimetableCourse(itemIdOrIds: string | string[]): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const targetIds = (Array.isArray(itemIdOrIds) ? itemIdOrIds : [itemIdOrIds]).filter(Boolean);
  if (targetIds.length === 0) return;
  await supabase.from('timetable_items').delete().in('id', targetIds);
}

export async function replaceRemoteTimetablePlanAtomic(params: {
  planId?: string;
  nextCourses: TimetableCourse[];
  userId?: string;
  uni?: UniversityName;
  planCode?: PlanCode;
}): Promise<{ ok: true; idBySlot: Map<string, string>; resolvedPlanId: string } | { ok: false; error: string }> {
  const { nextCourses, userId, uni, planCode } = params;
  const client = supabase;
  const errorMessage = 'サーバーに時間割を保存できませんでした。通信状況を確認して再試行してください。';
  if (!isSupabaseConfigured || !client) return { ok: false, error: errorMessage };

  let activePlanId = params.planId || '';
  if (!activePlanId && userId && uni && planCode) {
    activePlanId = (await ensureRemoteTimetablePlanId({ userId, uni, planCode })) ?? '';
  }
  if (!activePlanId) return { ok: false, error: errorMessage };

  const seenRemoteSlots = new Set<string>();
  const sanitizedCourses: ReturnType<typeof sanitizeRemoteCoursePayload>[] = [];
  for (const course of nextCourses) {
    const periods = getCourseCoveredPeriods(course).filter((p) => p >= 1 && p <= 14);
    for (const p of periods) {
      const slotKey = `${course.day}-${p}`;
      if (seenRemoteSlots.has(slotKey)) continue;
      seenRemoteSlots.add(slotKey);
      sanitizedCourses.push(sanitizeRemoteCoursePayload({ ...course, period: p }));
    }
  }

  const tryRpc = async (targetPlanId: string) => {
    return withRequestTimeout(15_000, (signal) =>
      client
        .rpc('replace_timetable_plan', {
          p_plan_id: targetPlanId,
          p_courses: sanitizedCourses,
        })
        .abortSignal(signal)
    );
  };

  try {
    let { data, error } = await tryRpc(activePlanId);
    if (error && userId && uni && planCode) {
      const refreshedId = await ensureRemoteTimetablePlanId({ userId, uni, planCode });
      if (refreshedId && refreshedId !== activePlanId) {
        activePlanId = refreshedId;
        const retry = await tryRpc(activePlanId);
        data = retry.data;
        error = retry.error;
      }
    }

    if (!error) {
      const rows = (data ?? []) as { id: string; day_of_week: number; period: number }[];
      return {
        ok: true,
        resolvedPlanId: activePlanId,
        idBySlot: new Map(rows.map((row) => [`${row.day_of_week}-${row.period}`, row.id])),
      };
    }

    // Fallback when RPC fails despite valid authenticated ownership (e.g., RPC not deployed or PostgREST quirk)
    const { error: delErr } = await client.from('timetable_items').delete().eq('plan_id', activePlanId);
    if (delErr) return { ok: false, error: errorMessage };
    if (sanitizedCourses.length === 0) {
      return { ok: true, resolvedPlanId: activePlanId, idBySlot: new Map() };
    }
    const insertRows = sanitizedCourses.map((c) => ({ ...c, plan_id: activePlanId }));
    let { data: inserted, error: insErr } = await client
      .from('timetable_items')
      .insert(insertRows)
      .select('id, day_of_week, period');
    if (insErr) {
      const baseInsertRows = sanitizedCourses.map((c) => ({
        plan_id: activePlanId,
        day_of_week: c.day_of_week,
        period: c.period,
        custom_title: c.custom_title,
        custom_room: c.custom_room,
        custom_prof: c.custom_prof,
        credits: c.credits,
        color_idx: c.color_idx,
        target_grade: c.target_grade,
        absences: c.absences,
      }));
      const retryInsert = await client
        .from('timetable_items')
        .insert(baseInsertRows)
        .select('id, day_of_week, period');
      inserted = retryInsert.data;
      insErr = retryInsert.error;
    }
    if (insErr) return { ok: false, error: errorMessage };

    const rows = (inserted ?? []) as { id: string; day_of_week: number; period: number }[];
    return {
      ok: true,
      resolvedPlanId: activePlanId,
      idBySlot: new Map(rows.map((row) => [`${row.day_of_week}-${row.period}`, row.id])),
    };
  } catch {
    return { ok: false, error: errorMessage };
  }
}

export async function ensureRemoteTimetablePlanId(params: {
  userId: string;
  uni: UniversityName;
  planCode: PlanCode;
}): Promise<string | null> {
  if (!isSupabaseConfigured || !supabase || !params.userId) return null;
  const semester = getCurrentSemester();
  const uniId = getUniversityId(params.uni);
  try {
    const { data: existing } = await supabase
      .from('timetable_plans')
      .select('id')
      .eq('user_id', params.userId)
      .eq('semester', semester)
      .eq('plan_code', params.planCode)
      .maybeSingle();
    if (existing?.id) return String(existing.id);

    let { data: created, error } = await supabase
      .from('timetable_plans')
      .upsert(
        {
          user_id: params.userId,
          university_id: uniId,
          semester,
          plan_code: params.planCode,
          is_primary: params.planCode === 'A',
        },
        { onConflict: 'user_id,semester,plan_code' }
      )
      .select('id')
      .single();
    if (!error && created?.id) return String(created.id);

    // If public.users row wasn't provisioned yet (FK 23503), bootstrap profile then retry
    if (error && (error.code === '23503' || /foreign key|users/i.test(error.message ?? ''))) {
      const { error: profileError } = await supabase.rpc('upsert_my_profile', {
        p_university_id: uniId,
        p_nickname: 'コマナビ生',
        p_faculty: '未設定',
        // public.users.grade has a check constraint; an empty string makes this
        // recovery path fail and leaves timetable_plans blocked by its FK.
        p_grade: '1回生',
        p_doodle_no: 1,
        p_location_sharing: false,
        p_push_enabled: false,
      });
      if (profileError) return null;
      const retryUpsert = await supabase
        .from('timetable_plans')
        .upsert(
          {
            user_id: params.userId,
            university_id: uniId,
            semester,
            plan_code: params.planCode,
            is_primary: params.planCode === 'A',
          },
          { onConflict: 'user_id,semester,plan_code' }
        )
        .select('id')
        .single();
      created = retryUpsert.data;
      error = retryUpsert.error;
      if (!error && created?.id) return String(created.id);
    }

    const { data: retry } = await supabase
      .from('timetable_plans')
      .select('id')
      .eq('user_id', params.userId)
      .eq('semester', semester)
      .eq('plan_code', params.planCode)
      .maybeSingle();
    return retry?.id ? String(retry.id) : null;
  } catch {
    return null;
  }
}

const REMOTE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function sendRemoteDmMessage(
  roomId: string,
  senderId: string,
  body: string,
  extra?: Partial<ChatMessage>
): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  if (!isSupabaseConfigured || !supabase) return { ok: false, error: 'SUPABASE_NOT_CONFIGURED' };
  const clientMsgId = extra?.id && REMOTE_UUID_RE.test(extra.id) ? extra.id : crypto.randomUUID();
  const encodedBody = encodeRemoteChatBody(body, extra);
  const { error } = await supabase.from('messages').insert({
    id: clientMsgId,
    room_id: roomId,
    sender_id: senderId,
    msg_type: 'text',
    body: encodedBody,
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  if (extra?.from !== 'system') {
    const previewText = formatSocialChatPushPreview({
      text: body,
      mediaType: extra?.mediaType,
      msgType: extra?.viewMode === 'once' ? 'onetime' : undefined,
      fileName: extra?.fileName,
      fallback: 'メッセージ',
    });
    void dispatchSocialPushEvent({ eventType: 'dm', roomId, previewText });
  }
  return { ok: true, messageId: clientMsgId };
}

export async function sendRemoteDmSystemEvent(params: {
  roomId: string;
  senderId: string;
  kind: ChatSystemEventKind;
  actorName: string;
  detail?: string;
  text?: string;
  messageId?: string;
}): Promise<{ ok: boolean; messageId?: string }> {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(params.roomId) || !REMOTE_UUID_RE.test(params.senderId)) {
    return { ok: false };
  }
  const text = (params.text ?? buildChatSystemEventText(params.kind, params.actorName, params.detail)).trim();
  if (!text) return { ok: false };
  const res = await sendRemoteDmMessage(params.roomId, params.senderId, text, {
    id: params.messageId,
    from: 'system',
    sysKind: params.kind,
    actorName: params.actorName,
  });
  return { ok: res.ok, messageId: res.messageId };
}

export async function markRemoteChatRoomRead(
  roomId: string,
  userId: string,
  readAtIso?: string
): Promise<void> {
  if (
    !isSupabaseConfigured ||
    !supabase ||
    !REMOTE_UUID_RE.test(roomId) ||
    !REMOTE_UUID_RE.test(userId)
  ) {
    return;
  }
  await supabase
    .from('chat_members')
    .update({ last_read_at: readAtIso || new Date().toISOString() })
    .eq('room_id', roomId)
    .eq('user_id', userId);
}

export async function createRemoteChatRoom(params: {
  universityId: string;
  creatorId: string;
  roomType: 'friend' | 'circle';
  title: string;
  circleBadge?: CircleBadgeConfig | null;
  memberUserIds?: string[];
  initialSystemId?: string;
  initialSystemText?: string;
  initialMessage?: string;
  initialExtra?: Partial<ChatMessage>;
}): Promise<{ ok: boolean; roomId?: string; messageSent?: boolean; inviteWarning?: boolean; error?: string }> {
  if (!isSupabaseConfigured || !supabase || !/^[0-9a-f-]{36}$/i.test(params.creatorId)) {
    return { ok: false, error: 'NOT_AUTHENTICATED' };
  }
  const roomId = crypto.randomUUID();
  const cleanTitle = params.title.trim().slice(0, 48) || 'キャンパスチャット';
  const dbRoomType = params.roomType === 'friend' ? 'dm' : 'circle';
  const encodedBadge = encodeRemoteCircleBadge(params.circleBadge);
  const peerIds = Array.from(new Set(params.memberUserIds ?? [])).filter(
    (uid) => REMOTE_UUID_RE.test(uid) && uid !== params.creatorId
  );

  let resolvedRoomId = roomId;
  let reusedExistingDm = false;
  let inviteWarning = false;

  if (dbRoomType === 'dm' && peerIds.length === 1) {
    const rejoinRes = await supabase.rpc('open_or_rejoin_dm_room', {
      p_university_id: params.universityId,
      p_peer_id: peerIds[0],
      p_title: cleanTitle,
      p_room_id: roomId,
    });
    if (!rejoinRes.error && rejoinRes.data) {
      const row = Array.isArray(rejoinRes.data) ? rejoinRes.data[0] : rejoinRes.data;
      if (row && typeof (row as { room_id?: unknown }).room_id === 'string') {
        resolvedRoomId = (row as { room_id: string }).room_id;
        reusedExistingDm = Boolean((row as { reused?: unknown }).reused);
      }
    } else if (rejoinRes.error) {
      const msg = rejoinRes.error.message ?? '';
      if (/CHAT_USER_BLOCKED|CHAT_CREATE_FORBIDDEN|CHAT_PEER_NOT_FOUND|CHAT_INVALID_PEER/.test(msg)) {
        return { ok: false, error: msg };
      }
      // Fallback for DBs where open_or_rejoin_dm_room migration isn't applied yet
      const { error: roomErr } = await supabase.rpc('create_chat_room_secure', {
        p_room_id: roomId, p_university_id: params.universityId, p_room_type: dbRoomType,
        p_title: cleanTitle, p_circle_badge: encodedBadge ?? 'none',
      });
      if (roomErr) return { ok: false, error: roomErr.message };
      const invited = await inviteRemoteChatMembers(roomId, peerIds);
      if (!invited) inviteWarning = true;
    }
  } else {
    const { error: roomErr } = await supabase.rpc('create_chat_room_secure', {
      p_room_id: roomId, p_university_id: params.universityId, p_room_type: dbRoomType,
      p_title: cleanTitle, p_circle_badge: encodedBadge ?? 'none',
    });
    if (roomErr) return { ok: false, error: roomErr.message };
    if (peerIds.length > 0) {
      const invited = await inviteRemoteChatMembers(roomId, peerIds);
      if (!invited) {
        inviteWarning = true;
      }
    }
  }
  // Insert system event strictly BEFORE initial user message so DB `created_at`
  // ordering matches KakaoTalk (room creation / invite banner always precedes messages).
  if (!reusedExistingDm && params.initialSystemText?.trim()) {
    await sendRemoteDmMessage(resolvedRoomId, params.creatorId, params.initialSystemText.trim(), {
      ...(params.initialSystemId ? { id: params.initialSystemId } : {}),
      from: 'system',
      sysKind: params.roomType === 'circle' ? 'create' : 'invite',
    });
  }
  const hasInitialMessage = Boolean(
    params.initialMessage?.trim() || params.initialExtra?.mediaUrl || params.initialExtra?.fileName
  );
  if (hasInitialMessage) {
    const msgRes = await sendRemoteDmMessage(
      resolvedRoomId,
      params.creatorId,
      (params.initialMessage ?? '').trim() || 'メディアを送信しました',
      params.initialExtra
    );
    return {
      ok: true,
      roomId: resolvedRoomId,
      messageSent: msgRes.ok,
      inviteWarning,
      ...(msgRes.ok ? {} : { error: msgRes.error }),
    };
  }
  return { ok: true, roomId: resolvedRoomId, messageSent: true, inviteWarning };
}

export interface FleaDmRoomResult {
  ok: boolean;
  roomId?: string;
  sellerId?: string;
  sellerName?: string;
  sellerDoodle?: number;
  sellerAvatarUrl?: string | null;
  postTitle?: string;
  created?: boolean;
  error?: string;
}

export async function openOrCreateFleaMarketDmRemote(postId: string): Promise<FleaDmRoomResult> {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(postId)) {
    return { ok: false, error: 'INVALID_POST_ID' };
  }
  const { data, error } = await supabase.rpc('create_or_get_flea_dm_room', {
    p_post_id: postId,
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row.room_id !== 'string') {
    return { ok: false, error: 'FLEA_DM_CREATE_FAILED' };
  }
  return {
    ok: true,
    roomId: row.room_id,
    sellerId: typeof row.seller_id === 'string' ? row.seller_id : undefined,
    sellerName: typeof row.seller_name === 'string' ? row.seller_name : 'フリマ出品者',
    sellerDoodle: typeof row.seller_doodle === 'number' ? row.seller_doodle : 0,
    sellerAvatarUrl: typeof row.seller_avatar_url === 'string' ? row.seller_avatar_url : null,
    postTitle: typeof row.post_title === 'string' ? row.post_title : undefined,
    created: Boolean(row.created),
  };
}

export async function renameRemoteChatRoom(roomId: string, nextTitle: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(roomId)) return false;
  const clean = nextTitle.trim().slice(0, 48);
  if (!clean) return false;
  const { error } = await supabase.from('chat_rooms').update({ title: clean }).eq('id', roomId);
  return !error;
}

export async function updateRemoteChatCircleBadge(
  roomId: string,
  badge: CircleBadgeConfig | null
): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(roomId)) return false;
  const encoded = encodeRemoteCircleBadge(badge) ?? 'none';
  const { error } = await supabase.from('chat_rooms').update({ circle_badge: encoded }).eq('id', roomId);
  return !error;
}

export async function inviteRemoteChatMembers(roomId: string, userIds: string[]): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(roomId)) return false;
  const valid = Array.from(new Set(userIds)).filter((id) => REMOTE_UUID_RE.test(id));
  if (valid.length === 0) return false;
  const { error } = await supabase.rpc('invite_chat_members_secure', { p_room_id: roomId, p_user_ids: valid });
  return !error;
}

export async function listRemoteChatInvitations(): Promise<Array<{ room_id: string; title: string | null; created_at: string }>> {
  if (!isSupabaseConfigured || !supabase) return [];
  const { data, error } = await supabase.rpc('list_my_chat_invitations');
  return error ? [] : (data ?? []);
}

export async function declineRemoteChatInvitation(roomId: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(roomId)) return false;
  const { error } = await supabase.from('chat_invitations').delete().eq('room_id', roomId);
  return !error;
}

export async function acceptRemoteChatInvitation(roomId: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(roomId)) return false;
  const { error } = await supabase.rpc('accept_chat_invitation', { p_room_id: roomId });
  return !error;
}

export async function listRemoteCourseReviews(courseId: string) {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(courseId)) return [];
  const { data, error } = await supabase.rpc('list_public_course_reviews', { p_course_ids: [courseId] });
  return error ? [] : (data ?? []);
}

export async function leaveRemoteChatRoom(roomId: string, userId: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(roomId) || !REMOTE_UUID_RE.test(userId)) {
    return false;
  }
  const rpcRes = await supabase.rpc('leave_chat_room_clean', { p_room_id: roomId });
  if (!rpcRes.error) {
    return rpcRes.data !== false;
  }
  const { error } = await supabase
    .from('chat_members')
    .delete()
    .eq('room_id', roomId)
    .eq('user_id', userId);
  return !error;
}

export async function toggleRemoteKomaLike(
  fromUserId: string,
  toUserId: string,
  liked: boolean,
  likeMessage?: string,
  isMutualMatch?: boolean
): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  if (liked) {
    const { error } = await supabase
      .from('komatomo_likes')
      .upsert({ from_user_id: fromUserId, to_user_id: toUserId, ...(likeMessage ? { like_message: likeMessage } : {}) });
    if (!error) {
      void dispatchSocialPushEvent({
        eventType: isMutualMatch ? 'koma_match' : 'talk_request',
        targetUserId: toUserId,
        previewText: likeMessage,
      });
    }
  } else {
    await supabase.from('komatomo_likes').delete().eq('from_user_id', fromUserId).eq('to_user_id', toUserId);
  }
}

export async function submitRemoteCourseReview(params: {
  uni: UniversityName;
  courseId?: string;
  userId: string;
  overall: number;
  easiness: number;
  fulfillment: number;
  workload: number;
  attendance: string;
  examFormat: string;
  comment: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured || !supabase || !params.courseId) return { ok: true };
  const { error } = await supabase.from('course_reviews').insert({
    university_id: getUniversityId(params.uni),
    course_id: params.courseId,
    author_id: params.userId,
    overall_rating: params.overall,
    easiness_rating: params.easiness,
    fulfillment_rating: params.fulfillment,
    workload_rating: params.workload,
    attendance_policy: params.attendance,
    exam_format: params.examFormat,
    key_topics: '構造化レビュー',
    comment: params.comment,
  });
  return error
    ? { ok: false, error: formatSupabaseAuthErrorJa(error.message, 'レビューを保存できませんでした。') }
    : { ok: true };
}

export async function deleteRemotePost(postId: string, userId: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase) return true;
  if (!/^[0-9a-f-]{36}$/i.test(postId)) return true;
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return false;
  const { data, error } = await supabase
    .from('posts')
    .delete()
    .eq('id', postId)
    .select('id');
  return !error && Array.isArray(data) && data.length > 0;
}

export async function deleteRemotePostComment(commentId: string, userId: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase) return true;
  if (!/^[0-9a-f-]{36}$/i.test(commentId)) return true;
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return false;
  const { data, error } = await supabase
    .from('post_comments')
    .delete()
    .eq('id', commentId)
    .select('id');
  return !error && Array.isArray(data) && data.length > 0;
}

export async function deleteRemoteCourseReview(reviewId: string, userId: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase) return true;
  if (!/^[0-9a-f-]{36}$/i.test(reviewId) || !/^[0-9a-f-]{36}$/i.test(userId)) return true;
  const { error } = await supabase.from('course_reviews').delete().eq('id', reviewId).eq('author_id', userId);
  return !error;
}

const SUPPORT_TICKETS_LOCAL_KEY = 'komanavi_support_tickets_v1';

export const SUPPORT_REPORT_RECIPIENTS = [
  'support@komanavi.app',
] as const;

export function buildSupportMailtoHref(subject: string, detail: string): string {
  const to = SUPPORT_REPORT_RECIPIENTS.join(',');
  return `mailto:${to}?subject=${encodeURIComponent(subject.trim())}&body=${encodeURIComponent(detail.trim())}`;
}

export async function submitSupportTicket(params: {
  userId?: string | null;
  uni?: string | null;
  email?: string | null;
  category: SupportTicketItem['category'];
  subject: string;
  detail: string;
}): Promise<SupportTicketItem & { emailDispatched: boolean }> {
  const localItem: SupportTicketItem & { emailDispatched: boolean } = {
    id: `tkt_${Date.now()}`,
    userId: params.userId ?? null,
    universityId: params.uni ? getUniversityId(params.uni) : null,
    email: params.email ?? null,
    category: params.category,
    subject: params.subject.trim(),
    detail: params.detail.trim(),
    status: 'open',
    adminNote: null,
    createdAt: new Date().toISOString(),
    emailDispatched: false,
  };

  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(SUPPORT_TICKETS_LOCAL_KEY);
      const prev: SupportTicketItem[] = raw ? JSON.parse(raw) : [];
      window.localStorage.setItem(SUPPORT_TICKETS_LOCAL_KEY, JSON.stringify([localItem, ...prev].slice(0, 100)));
    } catch {
      // ignore
    }
  }

  if (isSupabaseConfigured && supabase) {
    try {
      const { data } = await supabase
        .from('user_support_tickets')
        .insert({
          user_id: params.userId && /^[0-9a-f-]{36}$/i.test(params.userId) ? params.userId : null,
          university_id: localItem.universityId,
          email: localItem.email,
          category: localItem.category,
          subject: localItem.subject,
          detail: localItem.detail,
        })
        .select('id, created_at')
        .single();
      if (data?.id) {
        localItem.id = String(data.id);
        localItem.createdAt = String(data.created_at ?? localItem.createdAt);
      }
    } catch {
      // local copy retained
    }

    try {
      const { data: mailRes } = await supabase.functions.invoke<{ ok?: boolean }>(
        'send-support-ticket-email',
        {
          body: {
            ticketId: localItem.id,
            category: localItem.category,
            uni: localItem.universityId,
            email: localItem.email,
            subject: localItem.subject,
            detail: localItem.detail,
          },
        }
      );
      if (mailRes?.ok) {
        localItem.emailDispatched = true;
      }
    } catch {
      // fallback to mailto launcher below if server email relay is unavailable
    }
  }
  return localItem;
}

export async function fetchSupportTickets(): Promise<SupportTicketItem[]> {
  let localList: SupportTicketItem[] = [];
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(SUPPORT_TICKETS_LOCAL_KEY);
      if (raw) localList = JSON.parse(raw) as SupportTicketItem[];
    } catch {
      localList = [];
    }
  }

  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('user_support_tickets')
        .select('id, user_id, university_id, email, category, subject, detail, status, admin_note, created_at')
        .order('created_at', { ascending: false })
        .limit(80);
      if (!error && data) {
        const remote = (data as Array<Record<string, unknown>>).map((r) => ({
          id: String(r.id),
          userId: r.user_id ? String(r.user_id) : null,
          universityId: r.university_id ? String(r.university_id) : null,
          email: r.email ? String(r.email) : null,
          category: (String(r.category ?? 'bug') as SupportTicketItem['category']),
          subject: String(r.subject ?? ''),
          detail: String(r.detail ?? ''),
          status: (String(r.status ?? 'open') as SupportTicketItem['status']),
          adminNote: r.admin_note ? String(r.admin_note) : null,
          createdAt: String(r.created_at ?? new Date().toISOString()),
        }));
        const remoteIds = new Set(remote.map((x) => x.id));
        return [...remote, ...localList.filter((l) => !remoteIds.has(l.id))];
      }
    } catch {
      // fall through to local
    }
  }
  return localList;
}

export async function updateSupportTicketStatus(params: {
  ticketId: string;
  status: SupportTicketItem['status'];
  adminNote?: string;
}): Promise<void> {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(SUPPORT_TICKETS_LOCAL_KEY);
      if (raw) {
        const prev = JSON.parse(raw) as SupportTicketItem[];
        const next = prev.map((t) =>
          t.id === params.ticketId
            ? { ...t, status: params.status, adminNote: params.adminNote ?? t.adminNote }
            : t
        );
        window.localStorage.setItem(SUPPORT_TICKETS_LOCAL_KEY, JSON.stringify(next));
      }
    } catch {
      // ignore
    }
  }

  if (isSupabaseConfigured && supabase && /^[0-9a-f-]{36}$/i.test(params.ticketId)) {
    try {
      const { error } = await supabase
        .from('user_support_tickets')
        .update({
          status: params.status,
          admin_note: params.adminNote ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', params.ticketId);
      if (!error) {
        void dispatchSocialPushEvent({
          eventType: 'support_reply',
          ticketId: params.ticketId,
          status: params.status,
          previewText: params.adminNote,
        });
      }
    } catch {
      // ignore
    }
  }
}

let realtimeChannelSeq = 0;

export interface RemoteUpdateEventInfo {
  table?: string;
  senderId?: string;
  roomId?: string;
}

export function subscribeRemoteUpdates(
  uni: UniversityName,
  onRefreshNeeded: (info?: RemoteUpdateEventInfo) => void,
  userId?: string | null
): () => void {
  if (!isSupabaseConfigured || !supabase) return () => {};
  const client = supabase;
  const uniId = getUniversityId(uni);
  const safeUid =
    typeof userId === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)
      ? userId
      : null;

  realtimeChannelSeq += 1;
  let channel = client
    .channel(`komanavi-live-${uniId}-${safeUid ?? 'anon'}-${realtimeChannelSeq}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'posts', filter: `university_id=eq.${uniId}` },
      () => onRefreshNeeded()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'boards', filter: `university_id=eq.${uniId}` },
      () => onRefreshNeeded()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'university_notices', filter: `university_id=eq.${uniId}` },
      () => onRefreshNeeded()
    )
    .on('postgres_changes', { event: '*', schema: 'public', table: 'post_comments' }, () => onRefreshNeeded())
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'chat_rooms', filter: `university_id=eq.${uniId}` },
      () => onRefreshNeeded()
    )
    .on('postgres_changes', { event: '*', schema: 'public', table: 'course_reviews' }, () => onRefreshNeeded())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'course_ai_insights' }, () => onRefreshNeeded());

  if (safeUid) {
    channel = channel
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'timetable_plans', filter: `user_id=eq.${safeUid}` },
        () => onRefreshNeeded()
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'timetable_items' }, () => onRefreshNeeded())
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'board_favorites', filter: `user_id=eq.${safeUid}` },
        () => onRefreshNeeded()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_members', filter: `user_id=eq.${safeUid}` },
        () => onRefreshNeeded()
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_invitations', filter: `user_id=eq.${safeUid}` },
        () => onRefreshNeeded()
      )
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        const row = payload?.new as { sender_id?: string; room_id?: string } | undefined;
        onRefreshNeeded({ table: 'messages', senderId: row?.sender_id, roomId: row?.room_id });
      })
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'users', filter: `id=eq.${safeUid}` },
        () => onRefreshNeeded()
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'komatomo_likes' }, () => onRefreshNeeded());
  }

  channel.subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

/** Fetches only the current user's active DM room delta. Message RLS remains the membership boundary. */
export async function fetchRemoteDmRoomMessages(
  roomId: string,
  userId: string,
  afterIso?: string | null
): Promise<ChatMessage[]> {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(roomId) || !REMOTE_UUID_RE.test(userId)) return [];
  const { data: sessionData } = await supabase.auth.getSession();
  if (sessionData.session?.user.id !== userId) return [];
  let query = supabase
    .from('messages')
    .select('id, room_id, sender_id, body, created_at')
    .eq('room_id', roomId)
    .order('created_at', { ascending: Boolean(afterIso) })
    .limit(500);
  if (afterIso) query = query.gte('created_at', afterIso);
  const { data, error } = await query;
  if (error || !data) return [];
  const rows = afterIso ? data : [...data].reverse();
  return rows.map((row) => {
    const decoded = decodeRemoteChatBody(row.body);
    const isSystem = decoded.extra.from === 'system';
    return {
      id: row.id,
      senderId: row.sender_id,
      text: decoded.text,
      ...decoded.extra,
      from: isSystem ? 'system' : row.sender_id === userId ? 'me' : 'them',
      ...(isSystem ? {} : { deliveryStatus: 'sent' as const }),
      time: formatChatBubbleTime(row.created_at),
      createdAtIso: row.created_at,
    };
  });
}

export async function fetchRemoteRoomPeerReadAtMs(
  roomId: string,
  myUserId: string
): Promise<number> {
  if (
    !isSupabaseConfigured ||
    !supabase ||
    !REMOTE_UUID_RE.test(roomId) ||
    !REMOTE_UUID_RE.test(myUserId)
  ) {
    return 0;
  }
  const { data } = await supabase
    .from('chat_members')
    .select('user_id, last_read_at')
    .eq('room_id', roomId)
    .neq('user_id', myUserId);
  let maxMs = 0;
  for (const row of data ?? []) {
    const iso = (row as { last_read_at?: string | null }).last_read_at;
    const ms = iso ? Date.parse(iso) : 0;
    if (Number.isFinite(ms) && ms > maxMs) maxMs = ms;
  }
  return maxMs;
}

function mapRemoteDmMessageRow(
  row: { id?: string; sender_id?: string; body?: string; created_at?: string },
  currentUserId?: string | null
): ChatMessage | null {
  if (!row?.id || typeof row.body !== 'string' || !row.created_at) return null;
  const decoded = decodeRemoteChatBody(row.body);
  const isSystem = decoded.extra.from === 'system';
  return {
    id: row.id,
    senderId: row.sender_id,
    text: decoded.text,
    ...decoded.extra,
    from: isSystem ? 'system' : currentUserId && row.sender_id === currentUserId ? 'me' : 'them',
    ...(isSystem ? {} : { deliveryStatus: 'sent' as const }),
    time: formatChatBubbleTime(row.created_at),
    createdAtIso: row.created_at,
  };
}

/** Realtime is subscribed only while a UUID DM room is open. */
export function subscribeRemoteDmRoomMessages(
  roomId: string,
  onMessage: (insertedMsg?: ChatMessage) => void,
  onReadStateChange?: (userId: string, readAtMs: number) => void,
  currentUserId?: string | null
): () => void {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(roomId)) return () => {};
  const client = supabase;
  realtimeChannelSeq += 1;
  const channel = client
    .channel(`komanavi-dm-room-${roomId}-${realtimeChannelSeq}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'messages', filter: `room_id=eq.${roomId}` },
      (payload) => {
        const nextRow = payload?.new as
          | { id?: string; sender_id?: string; body?: string; created_at?: string }
          | undefined;
        const mapped = nextRow ? mapRemoteDmMessageRow(nextRow, currentUserId) : null;
        onMessage(mapped ?? undefined);
      }
    );
  if (onReadStateChange) {
    channel.on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'chat_members',
        filter: `room_id=eq.${roomId}`,
      },
      (payload) => {
        const nextRow = payload.new as { user_id?: string; last_read_at?: string | null } | undefined;
        if (!nextRow?.user_id || !nextRow.last_read_at) return;
        const ms = Date.parse(nextRow.last_read_at);
        if (Number.isFinite(ms) && ms > 0) {
          onReadStateChange(nextRow.user_id, ms);
        }
      }
    );
  }
  channel.subscribe();
  return () => { void client.removeChannel(channel); };
}

function isMessageInAppNotificationRow(row: Record<string, unknown>): boolean {
  const rawKind = String(row.kind ?? '').trim().toLowerCase();
  const sourceRef = typeof row.source_ref === 'string' ? row.source_ref.trim().toLowerCase() : '';
  const targetTab = typeof row.target_tab === 'number' ? row.target_tab : Number(row.target_tab);
  return (
    rawKind === 'dm' ||
    rawKind === 'koma_msg' ||
    rawKind === 'match' ||
    rawKind === 'chat' ||
    rawKind === 'message' ||
    rawKind === 'group_chat' ||
    rawKind === 'group_invite' ||
    rawKind === 'chat_invite' ||
    sourceRef.startsWith('dm:') ||
    sourceRef.startsWith('koma_dm:') ||
    sourceRef.startsWith('group:') ||
    sourceRef.startsWith('group_chat:') ||
    sourceRef.startsWith('chat:') ||
    sourceRef.startsWith('room:') ||
    sourceRef.startsWith('msg:') ||
    sourceRef.startsWith('message:') ||
    sourceRef.startsWith('talk_req:') ||
    sourceRef.startsWith('koma_match:') ||
    targetTab === 2
  );
}

function mapInAppNotificationRow(row: Record<string, unknown>): AppNotificationItem {
  const rawKind = String(row.kind ?? 'system');
  const allowedKinds: AppNotificationItem['kind'][] = [
    'reply',
    'match',
    'cancel',
    'verify',
    'system',
    'like',
    'footprint',
    'koma_msg',
  ];
  const kind = allowedKinds.includes(rawKind as AppNotificationItem['kind'])
    ? (rawKind as AppNotificationItem['kind'])
    : 'system';
  const sourceRef = typeof row.source_ref === 'string' ? row.source_ref.trim() : '';
  const targetPostId = sourceRef.match(/^post:([0-9a-f-]{36}|[^:]+)/i)?.[1];
  const targetThreadId = sourceRef.match(/^dm:([0-9a-f-]{36}|[^:]+)/i)?.[1];
  const targetGroupId = sourceRef.match(/^group:([0-9a-f-]{36}|[^:]+)/i)?.[1];
  const targetFeedId = sourceRef.match(/^feed:([0-9a-f-]{36}|[^:]+)/i)?.[1];
  const targetTicketId = sourceRef.match(/^ticket:([0-9a-f-]{36}|[^:]+)/i)?.[1];
  const createdAtIso = row.created_at ? String(row.created_at) : null;
  return {
    id: String(row.id),
    ...(sourceRef ? { sourceRef } : {}),
    kind,
    title: String(row.title ?? ''),
    body: String(row.body ?? ''),
    time: formatNoticeRelativeDate(createdAtIso),
    createdAtIso,
    read: Boolean(row.is_read),
    targetTab:
      typeof row.target_tab === 'number'
        ? row.target_tab
        : targetFeedId
          ? 4
          : targetTicketId
            ? 0
            : undefined,
    targetPostId,
    targetThreadId,
    targetGroupId,
    targetFeedId,
    targetTicketId,
  };
}

export async function fetchInAppNotifications(userId: string): Promise<AppNotificationItem[]> {
  if (!isSupabaseConfigured || !supabase || !/^[0-9a-f-]{36}$/i.test(userId)) return [];
  try {
    const { data, error } = await supabase
      .from('in_app_notifications')
      .select('id, kind, title, body, is_read, target_tab, source_ref, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error || !Array.isArray(data)) return [];
    return data
      .filter((r) => !isMessageInAppNotificationRow(r as Record<string, unknown>))
      .map((r) => mapInAppNotificationRow(r as Record<string, unknown>));
  } catch {
    return [];
  }
}

export async function insertInAppNotification(params: {
  userId: string;
  kind: AppNotificationItem['kind'];
  title: string;
  body: string;
  targetTab?: number;
  sourceRef?: string;
}): Promise<AppNotificationItem | null> {
  if (!isSupabaseConfigured || !supabase || !/^[0-9a-f-]{36}$/i.test(params.userId)) return null;
  try {
    if (params.sourceRef) {
      const { data: existing } = await supabase
        .from('in_app_notifications')
        .select('id, kind, title, body, is_read, target_tab, source_ref, created_at')
        .eq('user_id', params.userId)
        .eq('source_ref', params.sourceRef)
        .limit(1)
        .maybeSingle();
      if (existing?.id) return mapInAppNotificationRow(existing as Record<string, unknown>);
    }
    const { data, error } = await supabase
      .from('in_app_notifications')
      .insert({
        user_id: params.userId,
        kind: params.kind,
        title: params.title,
        body: params.body,
        target_tab: params.targetTab ?? null,
        source_ref: params.sourceRef ?? null,
        is_read: false,
      })
      .select('id, kind, title, body, is_read, target_tab, source_ref, created_at')
      .single();
    if (error || !data) return null;
    return mapInAppNotificationRow(data as Record<string, unknown>);
  } catch {
    return null;
  }
}

export async function markInAppNotificationReadRemote(notificationId: string, userId: string): Promise<void> {
  if (
    !isSupabaseConfigured ||
    !supabase ||
    !/^[0-9a-f-]{36}$/i.test(userId) ||
    !/^[0-9a-f-]{36}$/i.test(notificationId)
  ) {
    return;
  }
  try {
    await supabase
      .from('in_app_notifications')
      .update({ is_read: true })
      .eq('id', notificationId)
      .eq('user_id', userId);
  } catch {
    // ignore
  }
}

export async function markAllInAppNotificationsReadRemote(userId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !/^[0-9a-f-]{36}$/i.test(userId)) return;
  try {
    await supabase
      .from('in_app_notifications')
      .update({ is_read: true })
      .eq('user_id', userId)
      .eq('is_read', false);
  } catch {
    // ignore
  }
}

export async function deleteInAppNotificationRemote(notificationId: string, userId: string): Promise<void> {
  if (
    !isSupabaseConfigured ||
    !supabase ||
    !/^[0-9a-f-]{36}$/i.test(userId) ||
    !/^[0-9a-f-]{36}$/i.test(notificationId)
  ) {
    return;
  }
  try {
    await supabase
      .from('in_app_notifications')
      .delete()
      .eq('id', notificationId)
      .eq('user_id', userId);
  } catch {
    // ignore
  }
}

export async function deleteAllInAppNotificationsRemote(userId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !/^[0-9a-f-]{36}$/i.test(userId)) return;
  try {
    await supabase
      .from('in_app_notifications')
      .delete()
      .eq('user_id', userId);
  } catch {
    // ignore
  }
}

export function subscribeInAppNotifications(
  userId: string,
  onNewNotification: (item: AppNotificationItem) => void
): () => void {
  if (!isSupabaseConfigured || !supabase || !/^[0-9a-f-]{36}$/i.test(userId)) return () => {};
  const client = supabase;
  realtimeChannelSeq += 1;
  const ch = client
    .channel(`komanavi-inapp-notif-${userId}-${realtimeChannelSeq}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'in_app_notifications', filter: `user_id=eq.${userId}` },
      (payload) => {
        if (payload.new && typeof payload.new === 'object') {
          const row = payload.new as Record<string, unknown>;
          if (isMessageInAppNotificationRow(row)) return;
          onNewNotification(mapInAppNotificationRow(row));
        }
      }
    )
    .subscribe();
  return () => {
    void client.removeChannel(ch);
  };
}

export async function submitRemoteTakedownReport(params: {
  userId: string | null;
  uni: UniversityName;
  category: string;
  target: string;
  detail: string;
  contactEmail?: string;
}): Promise<string> {
  if (!isSupabaseConfigured || !supabase) throw new Error('申告サーバーに接続できません。support@komanavi.app までご連絡ください。');
  const { data, error } = await supabase.from('content_takedown_reports').insert({
    reporter_user_id: params.userId,
    university_id: getUniversityId(params.uni),
    category: params.category,
    target_ref: params.target,
    detail: params.detail,
    contact_email: params.contactEmail || null,
  }).select('id').single();
  if (error || !data?.id) throw new Error(error?.message || '申告を保存できませんでした。support@komanavi.app までご連絡ください。');
  const reportId = String(data.id);
  void triggerAdminAlertPush({
    eventKind: 'takedown_report',
    targetId: reportId,
    summary: `${params.category}: ${params.detail.slice(0, 60)}`,
  });
  return reportId;
}

export async function submitChatSafetyReport(params: {
  reporterId: string;
  targetUserId: string;
  universityId: string;
  messageId: string;
  messageText: string;
}): Promise<string> {
  if (!isSupabaseConfigured || !supabase) throw new Error('通報を送信できません。通信状態を確認して再試行してください。');
  const { data, error } = await supabase.from('content_takedown_reports').insert({
    reporter_user_id: params.reporterId,
    university_id: params.universityId,
    category: 'チャットメッセージの通報',
    target_ref: `message:${params.messageId}; user:${params.targetUserId}`,
    detail: params.messageText.slice(0, 1500) || '本文なしのメッセージ',
  }).select('id').single();
  if (error || !data?.id) throw new Error(error?.message || '通報を保存できませんでした。再試行してください。');
  const reportId = String(data.id);
  void triggerAdminAlertPush({
    eventKind: 'takedown_report',
    targetId: reportId,
    summary: `チャット通報: ${params.messageText.slice(0, 60)}`,
  });
  return reportId;
}

export async function applyRemoteOfficialAccount(params: {
  userId: string | null;
  uni: UniversityName;
  organizationName: string;
  departmentRole: string;
  officialEmail: string;
  badgeTier: 'official_verified' | 'club_certified';
}): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const { error } = await supabase.from('university_official_accounts').insert({
    university_id: getUniversityId(params.uni),
    admin_user_id: params.userId,
    organization_name: params.organizationName,
    department_role: params.departmentRole,
    official_email: params.officialEmail,
    badge_tier: params.badgeTier,
  });
  if (error) throw new Error(error.message);
}

export async function publishRemoteKonomiCard(label: string, userId: string | null): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  await supabase.from('public_konomi_cards').upsert(
    { label, creator_user_id: userId },
    { onConflict: 'label', ignoreDuplicates: true }
  );
}

export async function submitUniversityUpdateRequest(requestedName: string, requesterEmail?: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  await supabase.from('university_update_requests').insert({
    requested_name: requestedName,
    requester_email: requesterEmail || null,
  });
}

export interface LiveUniversityV6 {
  id: string;
  name: string;
  short_name: string;
  domain: string;
  mono: string;
  region: string;
  tier: string;
  gpa_scale: string;
  campus_radius_mode: string;
}

export interface LiveCampusV6 {
  id: string;
  university_id: string;
  code: string;
  name: string;
  station: string;
  road_main: string | null;
  road_sub: string | null;
  river_name: string | null;
  center_lat: number;
  center_lng: number;
  boundary: [number, number][];
}

export interface LiveCourseAiTipsV6 {
  summary_jp?: string;
  tags?: string[];
  ai_study_tips?: string[];
  sample_review?: string | null;
  model_name?: string;
  copyright_safe_notice?: string;
  last_ai_synced_at?: string;
  status?: string;
}

export interface LiveCourseV6 {
  id: string;
  university_id: string;
  academic_year: string;
  semester: string;
  course_code: string;
  title: string;
  faculty_name: string | null;
  campus_name: string | null;
  professor_name: string | null;
  day: number | null;
  period: number | null;
  room: string | null;
  credits: number;
  category: string | null;
  eval_breakdown: string | null;
  exam_info: string | null;
  attendance_policy: string | null;
  overall_rating: number | null;
  easiness_rating: number | null;
  fulfillment_rating: number | null;
  workload_rating: number | null;
  syllabus_url?: string | null;
  course_ai_tips?: LiveCourseAiTipsV6 | LiveCourseAiTipsV6[] | null;
  public_reviews?: CourseUserReview[];
}

export interface LiveV6DirectorySnapshot {
  universities: LiveUniversityV6[];
  campuses: LiveCampusV6[];
  courses: LiveCourseV6[];
  coursesCount: number;
  error?: string;
}

export const LIVE_COURSE_V6_SELECT_COLUMNS =
  'id, university_id, academic_year, semester, course_code, title, faculty_name, campus_name, professor_name, day, period, room, credits, category, eval_breakdown, exam_info, attendance_policy, overall_rating, easiness_rating, fulfillment_rating, workload_rating, syllabus_url';

export async function fetchLiveV6DirectoryData(universityId = 'utokyo'): Promise<LiveV6DirectorySnapshot> {
  if (!isSupabaseConfigured || !supabase) {
    return { universities: [], campuses: [], courses: [], coursesCount: 0, error: 'Supabase not configured' };
  }
  const university = getSupportedUniversity(universityId);
  if (!university) return { universities: [], campuses: [], courses: [], coursesCount: 0 };
  const supportedIds = Array.from(
    new Set(UNIVERSITIES.flatMap((u) => getUniversityCatalogAliasIds(u.id)))
  );
  const courseAliasIds = getUniversityCatalogAliasIds(university.id);

  const [univRes, campusRes, courseRes] = await Promise.all([
    supabase
      .from('universities')
      .select('id, name, short_name, domain, mono, region, tier, gpa_scale, campus_radius_mode')
      .in('id', supportedIds)
      .order('name', { ascending: true })
      .range(0, 999),
    supabase
      .from('campuses')
      .select('id, university_id, code, name, station, road_main, road_sub, river_name, center_lat, center_lng, boundary')
      .in('university_id', supportedIds)
      .range(0, 999),
    supabase
      .from('courses')
      .select(LIVE_COURSE_V6_SELECT_COLUMNS, { count: 'exact' })
      .in('university_id', courseAliasIds.length > 0 ? courseAliasIds : [university.id])
      .order('course_code', { ascending: true })
      .range(0, 999),
  ]);

  const errMsg = univRes.error?.message || campusRes.error?.message || courseRes.error?.message;
  return {
    universities: (univRes.data as LiveUniversityV6[] | null) ?? [],
    campuses: (campusRes.data as LiveCampusV6[] | null) ?? [],
    courses: (courseRes.data as LiveCourseV6[] | null) ?? [],
    coursesCount: courseRes.count ?? (courseRes.data?.length ?? 0),
    ...(errMsg ? { error: errMsg } : {}),
  };
}

export async function fetchLiveV6CoursesByUniversity(
  universityId: string,
  options?: { lightweight?: boolean; academicYear?: string }
): Promise<{ courses: LiveCourseV6[]; count: number; error?: string }> {
  const sb = supabase;
  if (!isSupabaseConfigured || !sb) {
    return { courses: [], count: 0, error: 'Supabase not configured' };
  }
  const aliasIds = getUniversityCatalogAliasIds(universityId);
  if (!aliasIds.length) return { courses: [], count: 0 };
  const PAGE_SIZE = 1000;
  const MAX_COURSES = 20_000;

  if (options?.lightweight) {
    const baseCols =
      'id, university_id, course_code, title, professor_name, room, day, period, credits, category, semester, academic_year, campus_name, syllabus_url';
    const makePageQuery = (offset: number, withYear: boolean) => {
      const q = sb
        .from('courses')
        .select(baseCols)
        .in('university_id', aliasIds)
        .order('course_code', { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);
      return withYear && options.academicYear ? q.ilike('academic_year', `${options.academicYear}%`) : q;
    };
    const rows: LiveCourseV6[] = [];
    let lastError: string | undefined;
    for (let offset = 0; offset < MAX_COURSES; offset += PAGE_SIZE) {
      const { data, error } = await makePageQuery(offset, Boolean(options.academicYear));
      if (error) {
        lastError = error.message;
        break;
      }
      const chunk = (data as LiveCourseV6[] | null) ?? [];
      rows.push(...chunk);
      if (chunk.length < PAGE_SIZE) break;
    }
    return {
      courses: rows,
      count: rows.length,
      ...(lastError ? { error: lastError } : {}),
    };
  }

  // R2-First decoupled schema: never embed `course_ai_tips` in `.from('courses')`
  // because `course_ai_tips_course_id_fkey` was dropped (embedded join throws PostgREST PGRST200).
  const courses: LiveCourseV6[] = [];
  let totalCount: number | null = null;
  let lastError: string | undefined;
  for (let offset = 0; offset < MAX_COURSES; offset += PAGE_SIZE) {
    const { data, count, error } = await sb
      .from('courses')
      .select(LIVE_COURSE_V6_SELECT_COLUMNS, offset === 0 ? { count: 'exact' } : undefined)
      .in('university_id', aliasIds)
      .order('course_code', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) {
      lastError = error.message;
      break;
    }
    if (offset === 0 && typeof count === 'number') totalCount = count;
    const chunk = (data as LiveCourseV6[] | null) ?? [];
    courses.push(...chunk);
    if (chunk.length < PAGE_SIZE) break;
  }

  if (!lastError && courses.length) {
    const reviewRows: Record<string, unknown>[] = [];
    const tipsByCourseId = new Map<string, LiveCourseAiTipsV6>();
    for (let i = 0; i < courses.length; i += 500) {
      const idBatch = courses.slice(i, i + 500).map((course) => course.id);
      const [reviews, tips] = await Promise.all([
        sb.rpc('list_public_course_reviews', { p_course_ids: idBatch }),
        sb
          .from('course_ai_tips')
          .select(
            'course_id, summary_jp, tags, ai_study_tips, sample_review, model_name, copyright_safe_notice, last_ai_synced_at, status'
          )
          .in('course_id', idBatch),
      ]);
      if (!reviews.error && Array.isArray(reviews.data)) {
        reviewRows.push(...(reviews.data as Record<string, unknown>[]));
      }
      if (!tips.error && Array.isArray(tips.data)) {
        for (const row of tips.data as Array<LiveCourseAiTipsV6 & { course_id?: string }>) {
          if (row.course_id) {
            tipsByCourseId.set(row.course_id, row);
          }
        }
      }
    }
    for (const course of courses) {
      const matchedTip = tipsByCourseId.get(course.id);
      if (matchedTip) {
        course.course_ai_tips = matchedTip;
      }
      course.public_reviews = reviewRows
        .filter((row) => row.course_id === course.id)
        .map((row): CourseUserReview => ({
          id: String(row.id), authorLabel: '匿名', isMine: row.is_mine === true,
          overall: Number(row.overall_rating), easiness: Number(row.easiness_rating),
          fulfillment: Number(row.fulfillment_rating), workload: Number(row.workload_rating),
          attendance: String(row.attendance_policy), examFormat: String(row.exam_format),
          comment: String(row.comment), createdAt: String(row.created_at),
        }));
    }
  }
  return {
    courses,
    count: totalCount ?? courses.length,
    ...(lastError ? { error: lastError } : {}),
  };
}

export function mapLiveCoursesToCatalogItems(
  courses: LiveCourseV6[],
  universityName: string
): CourseCatalogItem[] {
  const validCategories: CourseCategory[] = ['教養', '外国語', '専門必修', '専門選択', '自由'];
  return courses.map((c) => {
    const rawTips = Array.isArray(c.course_ai_tips) ? c.course_ai_tips[0] : c.course_ai_tips;
    const readyTips =
      rawTips && rawTips.status === 'ready' && Array.isArray(rawTips.ai_study_tips)
        ? rawTips.ai_study_tips
        : [];
    const category: CourseCategory = validCategories.includes(c.category as CourseCategory)
      ? (c.category as CourseCategory)
      : '専門選択';
    const dayNum = typeof c.day === 'number' && c.day >= 0 && c.day <= 5 ? c.day : 0;
    const periodNum = typeof c.period === 'number' && c.period >= 1 && c.period <= 14 ? c.period : 1;
    const shortCampus = c.campus_name ? c.campus_name.replace(/キャンパス$/, '').trim() : '';

    return {
      id: c.id,
      universityId: c.university_id,
      universityName,
      facultyName: c.faculty_name?.trim() || undefined,
      campusName: c.campus_name ?? undefined,
      academicYear: `${c.academic_year}年度`,
      syllabusUrl: c.syllabus_url ?? undefined,
      courseCode: c.course_code,
      day: dayNum,
      period: periodNum,
      campus: shortCampus,
      title: c.title,
      room: cleanRoomLabel(c.room) || '公開シラバス準拠',
      professor: c.professor_name ?? '公開シラバス準拠',
      credits: Number(c.credits) || 2,
      category,
      evalBreakdown: coerceCourseTextField(c.eval_breakdown, '公開シラバス準拠'),
      examInfo: coerceCourseTextField(c.exam_info, '公開シラバス準拠'),
      tags:
        rawTips?.tags && rawTips.tags.length > 0
          ? rawTips.tags
          : [`#${c.semester}`, `#${c.faculty_name ?? 'シラバス'}`],
      summary: {
        jp:
          rawTips?.summary_jp ??
          `${c.faculty_name ? `${c.faculty_name}` : ''}${c.semester ? `（${c.semester}）` : ''}の公開シラバスデータです。`,
        en: `${c.title} (${c.academic_year} ${c.semester})`,
      },
      sampleReview: rawTips?.sample_review ?? '',
      overallRating: Number(c.overall_rating ?? 0),
      easinessRating: Number(c.easiness_rating ?? 0),
      fulfillmentRating: Number(c.fulfillment_rating ?? 0),
      workloadRating: Number(c.workload_rating ?? 0),
      attendancePolicy: coerceCourseTextField(c.attendance_policy, '公開シラバス準拠'),
      aiStudyTips: readyTips,
      aiModelUsed: rawTips?.model_name,
      aiQualityTier: classifyQualityTier(rawTips?.model_name),
      lastAiSyncedAt: rawTips?.last_ai_synced_at
        ? `${rawTips.last_ai_synced_at.slice(0, 10)} · ${rawTips.model_name ?? 'Gemini'}`
        : '未生成 · 初回クリックでAI生成',
      copyrightSafeNotice:
        rawTips?.copyright_safe_notice ?? '公開シラバス構造化データ · 著作物転載なし',
      userReviews: c.public_reviews ?? [],
    };
  });
}

const DELETION_COOLDOWN_KEY = 'komanavi_deleted_cooldowns_v1';
const COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Irreversible SHA-256 digests of master admin & designated general QA accounts
 * exempted from the 30-day post-deletion re-registration cooldown.
 */
const COOLDOWN_EXEMPT_EMAIL_HASHES = new Set([
  '29f47bb9c3f4768fc15e46498005ae5b3dc861db9a569ff65f2121529eacde02',
  'aff53cd01d1745e73e069e814d82fe0072cbc5f8bae81f5388354459815f417c',
  '44a90d2e2250d0839f9b9ab3ad897679c8da3e51cfdd7116470ee3081fa160a4',
]);

async function hashEmailSha256(email: string): Promise<string> {
  const norm = email.trim().toLowerCase();
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(norm));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return norm;
}

export async function isDeletionCooldownExemptEmail(email: string): Promise<boolean> {
  const clean = email.trim().toLowerCase();
  if (!clean.includes('@')) return false;
  const emailHash = await hashEmailSha256(clean);
  return COOLDOWN_EXEMPT_EMAIL_HASHES.has(emailHash);
}

export async function recordAccountDeletionCooldown(email: string): Promise<void> {
  if (!email.includes('@')) return;
  if (await isDeletionCooldownExemptEmail(email)) return;
  const emailHash = await hashEmailSha256(email);
  const now = Date.now();
  const recoverableUntil = new Date(now + COOLDOWN_MS).toISOString();

  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(DELETION_COOLDOWN_KEY);
      const map: Record<string, string> = raw ? JSON.parse(raw) : {};
      map[emailHash] = recoverableUntil;
      window.localStorage.setItem(DELETION_COOLDOWN_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage failure
    }
  }
}

export async function checkAccountDeletionCooldown(email: string): Promise<{
  blocked: boolean;
  recoverableUntil?: string;
  daysLeft?: number;
}> {
  if (!email.includes('@')) return { blocked: false };
  const emailHash = await hashEmailSha256(email);
  if (COOLDOWN_EXEMPT_EMAIL_HASHES.has(emailHash)) {
    return { blocked: false };
  }

  let untilIso: string | null = null;

  if (isSupabaseConfigured && supabase) {
    try {
      const { data } = await supabase.rpc('check_deletion_cooldown_v1', {
        p_email_hash: emailHash,
      });
      if (data && typeof data === 'object') {
        const res = data as { blocked?: boolean; exempt?: boolean; recoverable_until?: string; days_left?: number };
        if (res.exempt) return { blocked: false };
        if (res.blocked && res.recoverable_until) {
          untilIso = String(res.recoverable_until);
        }
      }
    } catch {
      // Fall back to local cache if offline
    }
  }

  if (!untilIso && typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(DELETION_COOLDOWN_KEY);
      const map: Record<string, string> = raw ? JSON.parse(raw) : {};
      if (map[emailHash]) untilIso = map[emailHash];
    } catch {
      // Ignore
    }
  }

  if (!untilIso) return { blocked: false };
  const remainMs = new Date(untilIso).getTime() - Date.now();
  if (remainMs <= 0) return { blocked: false };
  return {
    blocked: true,
    recoverableUntil: untilIso,
    daysLeft: Math.max(1, Math.ceil(remainMs / (24 * 60 * 60 * 1000))),
  };
}

export async function adminClearDeletionCooldown(
  email: string
): Promise<{ ok: boolean; cleared?: boolean; error?: string }> {
  const clean = email.trim().toLowerCase();
  if (!clean.includes('@')) return { ok: false, error: '有効なメールアドレスを入力してください。' };
  const emailHash = await hashEmailSha256(clean);

  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(DELETION_COOLDOWN_KEY);
      const map: Record<string, string> = raw ? JSON.parse(raw) : {};
      delete map[emailHash];
      window.localStorage.setItem(DELETION_COOLDOWN_KEY, JSON.stringify(map));
    } catch {
      // Ignore
    }
  }

  if (!isSupabaseConfigured || !supabase) {
    return { ok: true, cleared: true };
  }
  const { data, error } = await supabase.rpc('admin_clear_deletion_cooldown_v1', {
    p_email: clean,
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  const payload = (data ?? {}) as { ok?: boolean; cleared?: boolean; error?: string };
  return {
    ok: Boolean(payload.ok),
    cleared: Boolean(payload.cleared),
    error: payload.error,
  };
}
