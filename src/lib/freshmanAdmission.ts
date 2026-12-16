import { getSupportedUniversity } from '@/data/universities';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import type { FreshmanAdmissionVerificationRow, UniversityName } from '@/types/komanavi';

function resolveUniversityId(uni: UniversityName): string {
  return getSupportedUniversity(uni)?.id ?? '';
}
export {
  ADMISSION_CERT_UPLOAD_GUIDE_TEXT,
  PROVISIONAL_ACJP_DEADLINE_ISO,
  PROVISIONAL_INTAKE_YEAR,
  PROVISIONAL_UPGRADE_BANNER_TEXT,
  canPostFleaMarket,
  canWriteCourseReview,
  isProvisionalFreshman,
  isProvisionalReadOnly,
  isVerifiedAdminAccount,
  normalizeExamNumberForHash,
  normalizeProvisionalStatus,
  normalizeVerificationTier,
} from '@/lib/freshmanAdmissionPolicy';

async function readEdgeErrorPayload(
  fnErr: unknown
): Promise<{ ok?: boolean; code?: string; error?: string; reason?: string; aiSummary?: string } | null> {
  try {
    const ctx = (fnErr as { context?: Response } | null)?.context;
    if (!ctx || typeof ctx.clone !== 'function') return null;
    const parsed = (await ctx.clone().json()) as {
      ok?: boolean;
      code?: string;
      error?: string;
      reason?: string;
      aiSummary?: string;
    };
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export async function requestFreshmanPersonalOtp(params: {
  email: string;
  university: UniversityName;
  turnstileToken?: string | null;
}): Promise<{ ok: boolean; code?: string; error?: string }> {
  const cleanEmail = params.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, code: 'INVALID_EMAIL', error: '有効なメールアドレスを入力してください。' };
  }
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'NOT_CONFIGURED', error: '認証サーバーに接続できません。' };
  }
  try {
    const { data, error } = await supabase.functions.invoke<{ ok?: boolean; code?: string; error?: string }>(
      'verify-freshman-admission',
      {
        body: {
          action: 'send_otp',
          email: cleanEmail,
          universityId: resolveUniversityId(params.university),
          universityName: params.university,
          turnstileToken: params.turnstileToken ?? undefined,
        },
      }
    );
    if (!error && data?.ok) return { ok: true };
    const payload = error ? await readEdgeErrorPayload(error) : data;
    return {
      ok: false,
      code: payload?.code,
      error: payload?.error || '確認コードの送信に失敗しました。時間をおいて再度お試しください。',
    };
  } catch {
    return { ok: false, error: '通信に失敗しました。接続をご確認のうえ再試行してください。' };
  }
}

export async function verifyFreshmanPersonalOtp(params: {
  email: string;
  code: string;
  university: UniversityName;
}): Promise<{ ok: boolean; code?: string; error?: string }> {
  const cleanEmail = params.email.trim().toLowerCase();
  const digits = params.code.replace(/\D/g, '').slice(0, 6);
  if (digits.length !== 6) {
    return { ok: false, code: 'INVALID_FORMAT', error: '6桁の確認コードを入力してください。' };
  }
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, code: 'NOT_CONFIGURED', error: '認証サーバーに接続できません。' };
  }
  try {
    const { data, error } = await supabase.functions.invoke<{ ok?: boolean; code?: string; error?: string }>(
      'verify-freshman-admission',
      {
        body: {
          action: 'verify_otp',
          email: cleanEmail,
          code: digits,
          universityId: resolveUniversityId(params.university),
          universityName: params.university,
        },
      }
    );
    if (!error && data?.ok) return { ok: true };
    const payload = error ? await readEdgeErrorPayload(error) : data;
    return {
      ok: false,
      code: payload?.code,
      error: payload?.error || '確認コードが正しくありません。',
    };
  } catch {
    return { ok: false, error: '認証確認中に通信エラーが発生しました。' };
  }
}

export async function submitFreshmanAdmissionSignup(params: {
  email: string;
  password: string;
  university: UniversityName;
  nickname: string;
  faculty?: string;
  doodleIdx: number;
  consentAccepted: boolean;
  imageBase64: string;
  mimeType: string;
}): Promise<{
  ok: boolean;
  code?: string;
  error?: string;
  accountAlreadyExists?: boolean;
  duplicateExamNumber?: boolean;
  detectedFaculty?: string | null;
  aiSummary?: string;
}> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: '認証サーバーに接続できません。' };
  }
  const cleanEmail = params.email.trim().toLowerCase();
  try {
    const { data, error } = await supabase.functions.invoke<{
      ok?: boolean;
      code?: string;
      error?: string;
      hashedToken?: string | null;
      aiResult?: { detectedFaculty?: string | null; summary?: string };
    }>('verify-freshman-admission', {
      body: {
        action: 'submit_admission',
        email: cleanEmail,
        password: params.password,
        universityId: resolveUniversityId(params.university),
        universityName: params.university,
        nickname: params.nickname,
        faculty: params.faculty ?? '',
        doodleIdx: params.doodleIdx,
        consentAccepted: params.consentAccepted,
        imageBase64: params.imageBase64,
        mimeType: params.mimeType,
      },
    });

    if (!error && data?.ok) {
      let signedIn = false;
      if (data.hashedToken) {
        const { data: verifyRes, error: verifyErr } = await supabase.auth.verifyOtp({
          token_hash: data.hashedToken,
          type: 'magiclink',
        });
        if (!verifyErr && verifyRes.session) {
          signedIn = true;
        }
      }
      if (!signedIn) {
        await supabase.auth.signInWithPassword({ email: cleanEmail, password: params.password });
      }
      return {
        ok: true,
        detectedFaculty: data.aiResult?.detectedFaculty ?? null,
        aiSummary: data.aiResult?.summary,
      };
    }

    const payload = error ? await readEdgeErrorPayload(error) : data;
    return {
      ok: false,
      code: payload?.code,
      accountAlreadyExists: payload?.code === 'ACCOUNT_ALREADY_EXISTS',
      duplicateExamNumber: payload?.code === 'DUPLICATE_EXAM_NUMBER',
      aiSummary: (payload as { aiSummary?: string } | null)?.aiSummary,
      error: payload?.error || '合格通知書の確認・仮登録に失敗しました。',
    };
  } catch {
    return { ok: false, error: '通信に失敗しました。接続をご確認のうえ再試行してください。' };
  }
}

export async function requestAcJpUpgradeOtp(params: {
  acJpEmail: string;
  turnstileToken?: string | null;
}): Promise<{ ok: boolean; code?: string; error?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: '認証サーバーに接続できません。' };
  }
  try {
    const { data, error } = await supabase.functions.invoke<{ ok?: boolean; code?: string; error?: string }>(
      'upgrade-provisional-acjp',
      {
        body: {
          action: 'send_upgrade_otp',
          email: params.acJpEmail.trim().toLowerCase(),
          turnstileToken: params.turnstileToken ?? undefined,
        },
      }
    );
    if (!error && data?.ok) return { ok: true };
    const payload = error ? await readEdgeErrorPayload(error) : data;
    return {
      ok: false,
      code: payload?.code,
      error: payload?.error || '本認証コードの送信に失敗しました。',
    };
  } catch {
    return { ok: false, error: '通信エラーが発生しました。' };
  }
}

export async function confirmAcJpUpgradeOtp(params: {
  acJpEmail: string;
  code: string;
}): Promise<{ ok: boolean; email?: string; code?: string; error?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: '認証サーバーに接続できません。' };
  }
  try {
    const { data, error } = await supabase.functions.invoke<{
      ok?: boolean;
      email?: string;
      code?: string;
      error?: string;
    }>('upgrade-provisional-acjp', {
      body: {
        action: 'confirm_upgrade_otp',
        email: params.acJpEmail.trim().toLowerCase(),
        code: params.code.replace(/\D/g, '').slice(0, 6),
      },
    });
    if (!error && data?.ok) {
      await supabase.auth.refreshSession().catch(() => {});
      return { ok: true, email: data.email ?? params.acJpEmail.trim().toLowerCase() };
    }
    const payload = error ? await readEdgeErrorPayload(error) : data;
    return {
      ok: false,
      code: payload?.code,
      error: payload?.error || '本認証コードの確認に失敗しました。',
    };
  } catch {
    return { ok: false, error: '通信エラーが発生しました。' };
  }
}

export async function fetchAdminFreshmanVerifications(
  statusFilter: 'pending_review' | 'all' = 'pending_review'
): Promise<FreshmanAdmissionVerificationRow[]> {
  if (!isSupabaseConfigured || !supabase) return [];
  let q = supabase
    .from('freshman_admission_verifications')
    .select(
      'id, user_id, university_id, intake_year, r2_object_key, exam_number_hmac, ai_detected_university, ai_detected_faculty, ai_is_passed, ai_tampering_risk, ai_confidence, ai_summary, status, reject_reason, purge_enqueued_at, created_at, reviewed_at'
    )
    .order('created_at', { ascending: false })
    .limit(60);
  if (statusFilter === 'pending_review') {
    q = q.eq('status', 'pending_review');
  }
  const { data, error } = await q;
  if (error || !Array.isArray(data)) return [];
  return data as FreshmanAdmissionVerificationRow[];
}

export async function fetchAdminFreshmanImage(
  verificationId: string
): Promise<{ ok: boolean; dataUrl?: string; error?: string }> {
  if (!isSupabaseConfigured || !supabase) return { ok: false, error: '接続エラー' };
  try {
    const { data, error } = await supabase.functions.invoke<{
      ok?: boolean;
      dataUrl?: string;
      error?: string;
    }>('verify-freshman-admission', {
      body: {
        action: 'get_admin_image',
        verificationId,
      },
    });
    if (!error && data?.ok && data.dataUrl) {
      return { ok: true, dataUrl: data.dataUrl };
    }
    const payload = error ? await readEdgeErrorPayload(error) : data;
    return { ok: false, error: payload?.error || '画像を取得できませんでした（削除済みの可能性があります）。' };
  } catch {
    return { ok: false, error: '画像の読み込みに失敗しました。' };
  }
}

export async function reviewAdminFreshmanAdmission(params: {
  verificationId: string;
  decision: 'approved' | 'rejected';
  rejectReason?: string;
}): Promise<{ ok: boolean; error?: string; r2ObjectKey?: string }> {
  if (!isSupabaseConfigured || !supabase) return { ok: false, error: '接続エラー' };
  const { data, error } = await supabase.rpc('admin_review_freshman_admission', {
    p_verification_id: params.verificationId,
    p_decision: params.decision,
    p_reject_reason: params.rejectReason?.trim() || null,
  });
  if (error) {
    return { ok: false, error: error.message || '審査結果の保存に失敗しました。' };
  }
  const res = (data ?? {}) as { r2_object_key?: string };
  if (res.r2_object_key) {
    // Trigger immediate best-effort physical R2 delete in addition to media_purge_queue
    void supabase.functions
      .invoke('verify-freshman-admission', {
        body: {
          action: 'purge_admission_image',
          r2ObjectKey: res.r2_object_key,
        },
      })
      .catch(() => {});
  }
  return { ok: true, r2ObjectKey: res.r2_object_key };
}

/** Fire-and-forget server-verified admin operational push relay (reports & tickets). */
export async function triggerAdminAlertPush(params: {
  eventKind: 'post_report' | 'feed_report' | 'group_report' | 'takedown_report' | 'support_ticket';
  targetId: string;
  summary?: string;
}): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  try {
    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session?.access_token) return;
    await supabase.functions.invoke('notify-admin-event', {
      body: params,
    });
  } catch {
    // Non-blocking operational alert
  }
}
