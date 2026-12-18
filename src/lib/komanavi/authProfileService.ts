import { resolvePublicAppOrigin } from '@/lib/appUrl';
import { invalidateCachedStoragePrefix } from '@/lib/localJsonCache';
import { LOCAL_CHAT_DB_NAME, clearLocalChatHotCache } from '@/lib/localChatStore';
import type { Session } from '@supabase/supabase-js';
import { getSupportedUniversity, matchesUniversityEmail } from '@/data/universities';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { unregisterNativePushToken } from '@/lib/liveLocationAndPush';
import { clearPublicImageCache } from '@/lib/media/publicImageCache';
import { closeDeviceGalleryDb } from '@/lib/deviceGallery';
import type { CafeteriaUserPrefs } from '@/lib/cafeteriaPayload';
import { IS_DEMO_SEED_ENABLED } from '@/data/seed';
import { isVerifiedAdminAccount } from '@/lib/freshmanAdmission';
import type { AccountRoleMode, BoardDirectoryItem, ByokAiProvider, CampusConveniencePushPrefs, CampusMapData, CampusName, DmThread, FontPresetId, GraduationSettings, KomaPhotoItem, KomaProfile, KomaPurposeBadge, KomaSpecs, KomaThread, MapRadiusMeters, PlanCode, PostItem, SemesterArchiveRecord, ThemeMode, TimetableCourse, UniversityName } from '@/types/komanavi';
import { getUniversityId, isMissingColumnPostgrestError } from '@/lib/komanavi/shared';

const STORAGE_KEY = 'komanavi_state_v1';
const ACTIVE_SCOPE_STORAGE_KEY = 'komanavi_active_state_key_v1';
let lastRecordedScopeKey: string | null = null;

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
