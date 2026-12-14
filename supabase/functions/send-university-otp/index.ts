// Supabase Edge Function: send-university-otp (v11.1 Signup OTP & In-App Password Reset)
// Security Upgrades:
//   - Live `universities.domain` DB whitelist validation
//   - Atomic rate limiting via `check_rate_limit_v10`: 3/min & 10/day -> HTTP 429
//   - Peppered SHA-256 OTP hash storage (never stores plaintext OTP)
//   - Strict 5-attempt wrong-OTP lockout (`failed_attempts >= 5` -> 15-min lock + 429)
//   - Unified KomaNavi registration-style HTML email for both signup OTP and password reset OTP
// Deploy: npx supabase functions deploy send-university-otp --no-verify-jwt

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import { logStructured } from '../_shared/structuredLog.ts';
import {
  BASE_CORS_HEADERS,
  enforceRateLimitV10,
  getClientIp,
  jsonResponse,
  sha256Hex,
  timingSafeEqualStr,
} from '../_shared/security.ts';
import { resolveTurnstileAllowedHostnames, verifyTurnstileToken } from '../_shared/turnstile.ts';
import { isNonAcJpDevBypassAllowed } from '../_shared/devBypass.ts';

const OTP_RATE_MIN_MAX = 3;
const OTP_RATE_DAY_MAX = 10;
const OTP_MAX_FAILED_ATTEMPTS = 5;
const OTP_LOCKOUT_MS = 15 * 60_000;
const MIN_PASSWORD_LENGTH = 8;
const PASSWORD_RESET_OTP_EXPIRY_MS = 10 * 60_000;
const PASSWORD_RESET_SCOPE = 'PASSWORD_RESET';
const BRAND_LOGO_URL = 'https://pub-1a5d0ae0d2584b69a53167d8a47bd6da.r2.dev/assets/brand/komanavi-logo.png?v=5';

type OtpAction = 'send' | 'verify' | 'complete_signup' | 'send_reset' | 'confirm_reset';

function isNonAcJpDevBypassEnabled(): boolean {
  return isNonAcJpDevBypassAllowed(
    Deno.env.get('ALLOW_NON_AC_JP') === 'true',
    Deno.env.get('SUPABASE_URL')
  );
}

function extractEmailDomain(email: string): string {
  const parts = email.trim().toLowerCase().split('@');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return '';
  return parts[1];
}

function normalizeListedDomain(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@+/, '').replace(/^\.+/, '');
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const OTP_EMAIL_SERIF_FONT =
  "'Noto Serif JP','Noto Serif','Hiragino Mincho ProN','Yu Mincho','MS PMincho',Georgia,'Times New Roman',serif";

function buildKomaNaviAuthEmailHtml(params: {
  title: string;
  descriptionHtml: string;
  code: string;
  helperText: string;
}): string {
  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Serif:wght@400;600;700&family=Noto+Serif+JP:wght@400;600;700&display=swap" />
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Noto+Serif:wght@400;600;700&family=Noto+Serif+JP:wght@400;600;700&display=swap');
    body, table, td, p, span { font-family:${OTP_EMAIL_SERIF_FONT}; }
  </style>
</head>
<body style="margin:0;padding:0;background:#FAFAFA;font-family:${OTP_EMAIL_SERIF_FONT};color:#111111;">
<div style="margin:0;padding:32px 16px;background:#FAFAFA;font-family:${OTP_EMAIL_SERIF_FONT};color:#111111;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:440px;margin:0 auto;font-family:${OTP_EMAIL_SERIF_FONT};">
    <tr>
      <td style="background:#FFFFFF;border:1px solid #E4E4E7;border-radius:24px;padding:32px 26px 26px;font-family:${OTP_EMAIL_SERIF_FONT};">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td align="center" style="padding-bottom:6px;">
              <img src="${BRAND_LOGO_URL}"
                   width="96" height="96" alt="コマナビ"
                   style="display:block;width:96px;height:96px;border-radius:24px;border:1px solid #E4E4E7;" />
            </td>
          </tr>
          <tr>
            <td align="center" style="padding-top:10px;font-family:${OTP_EMAIL_SERIF_FONT};">
              <span style="font-family:${OTP_EMAIL_SERIF_FONT};font-size:20px;font-weight:700;letter-spacing:-0.02em;color:#111111;">コマナビ</span>
              <span style="font-family:${OTP_EMAIL_SERIF_FONT};font-size:11px;font-weight:600;color:#71717A;letter-spacing:0.04em;">&nbsp;KomaNavi</span>
            </td>
          </tr>
        </table>

        <p style="margin:22px 0 6px;text-align:center;font-family:${OTP_EMAIL_SERIF_FONT};font-size:17px;font-weight:700;letter-spacing:-0.01em;color:#111111;">
          ${escapeHtml(params.title)}
        </p>
        <p style="margin:0 0 18px;text-align:center;font-family:${OTP_EMAIL_SERIF_FONT};font-size:12.5px;line-height:1.7;color:#71717A;">
          ${params.descriptionHtml}
        </p>

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td align="center" style="background:#F4F4F5;border:1.5px solid #111111;border-radius:16px;padding:18px 8px;font-family:${OTP_EMAIL_SERIF_FONT};">
              <span style="font-family:${OTP_EMAIL_SERIF_FONT};font-variant-numeric:tabular-nums;font-size:30px;font-weight:700;letter-spacing:8px;color:#111111;">${escapeHtml(params.code)}</span>
            </td>
          </tr>
        </table>

        <p style="margin:12px 0 0;text-align:center;font-family:${OTP_EMAIL_SERIF_FONT};font-size:11px;color:#71717A;">
          ${escapeHtml(params.helperText)}
        </p>

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:22px;">
          <tr><td style="border-top:1px solid #E4E4E7;font-size:0;line-height:0;height:1px;">&nbsp;</td></tr>
        </table>

        <p style="margin:16px 0 0;text-align:center;font-family:${OTP_EMAIL_SERIF_FONT};font-size:11px;line-height:1.7;color:#A1A1AA;">
          お心当たりがない場合は、このメールを破棄してください。<br />
          コードを他人に共有しないでください。
        </p>
      </td>
    </tr>
    <tr>
      <td align="center" style="padding-top:16px;font-family:${OTP_EMAIL_SERIF_FONT};font-size:10.5px;color:#A1A1AA;">
        © KomaNavi · 大学生のための時間割・履修アプリ
      </td>
    </tr>
  </table>
</div>
</body>
</html>`;
}

const UNIVERSITY_ID_ALIASES: Record<string, string> = {
  aoyama: 'aogaku',
  kwansei: 'kwangaku',
  ritsumeikan: 'ritsumei',
  tokyo: 'utokyo',
  todai: 'utokyo',
  kyodai: 'kyoto',
  handai: 'osaka',
  titech: 'isct',
};

function matchesListedDomain(emailDomain: string, listedDomain: string): boolean {
  const listed = normalizeListedDomain(listedDomain);
  if (!listed) return false;
  return emailDomain === listed || emailDomain.endsWith(`.${listed}`);
}

async function isWhitelistedUniversityEmail(
  admin: SupabaseClient,
  email: string,
  options?: { universityId?: string; universityName?: string; requireUniversityMatch?: boolean }
): Promise<{ ok: true } | { ok: false; code: 'INVALID_DOMAIN' | 'UNIVERSITY_DOMAIN_MISMATCH'; error: string }> {
  if (isNonAcJpDevBypassEnabled()) return { ok: true };
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    return { ok: false, code: 'INVALID_DOMAIN', error: '対応大学の公式メールアドレス（.ac.jp 等）を入力してください。' };
  }

  const emailDomain = extractEmailDomain(normalized);
  if (!emailDomain) {
    return { ok: false, code: 'INVALID_DOMAIN', error: '対応大学の公式メールアドレス（.ac.jp 等）を入力してください。' };
  }

  const { data: rows, error } = await admin.from('universities').select('id, name, short_name, domain');
  if (error || !rows || rows.length === 0) {
    logStructured('error', 'otp_university_lookup_failed', {
      requestType: 'otp_university_lookup', errorCode: error?.code ?? 'INVALID_RESPONSE', outcome: 'unavailable', count: 1,
    });
    return { ok: false, code: 'INVALID_DOMAIN', error: '対応大学の公式メールアドレス（.ac.jp 等）を入力してください。' };
  }

  const uniRows = rows as Array<{
    id?: string | null;
    name?: string | null;
    short_name?: string | null;
    domain?: string | null;
  }>;

  const rawUniId = (options?.universityId ?? '').trim().toLowerCase();
  const canonicalUniId = UNIVERSITY_ID_ALIASES[rawUniId] ?? rawUniId;
  const rawUniName = (options?.universityName ?? '').trim();
  const explicitName = rawUniName && rawUniName !== '大学' && rawUniName !== PASSWORD_RESET_SCOPE ? rawUniName : '';

  if (options?.requireUniversityMatch && !canonicalUniId && !explicitName) {
    return {
      ok: false,
      code: 'UNIVERSITY_DOMAIN_MISMATCH',
      error: '大学を選択したうえで、その大学の公式メールアドレス（.ac.jp 等）を入力してください。',
    };
  }

  if (canonicalUniId || explicitName) {
    const matchedUniversities = uniRows.filter((row) => {
      const rowId = (row.id ?? '').trim().toLowerCase();
      const rowName = (row.name ?? '').trim();
      const rowShort = (row.short_name ?? '').trim();
      if (canonicalUniId && (rowId === canonicalUniId || rowId === rawUniId)) return true;
      if (explicitName && (rowName === explicitName || rowShort === explicitName)) return true;
      return false;
    });

    if (matchedUniversities.length === 0) {
      return {
        ok: false,
        code: 'UNIVERSITY_DOMAIN_MISMATCH',
        error: '選択した大学が登録対象外です。一覧から大学を選び直してください。',
      };
    }

    const domainMatched = matchedUniversities.some((row) => matchesListedDomain(emailDomain, row.domain ?? ''));
    if (!domainMatched) {
      return {
        ok: false,
        code: 'UNIVERSITY_DOMAIN_MISMATCH',
        error: '選択した大学の公式メールアドレス（ドメイン）と一致しません。',
      };
    }
    return { ok: true };
  }

  for (const row of uniRows) {
    if (matchesListedDomain(emailDomain, row.domain ?? '')) {
      return { ok: true };
    }
  }
  return { ok: false, code: 'INVALID_DOMAIN', error: '対応大学の公式メールアドレス（.ac.jp 等）を入力してください。' };
}

function generateSixDigitOtp(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}

async function sendResendEmail(params: {
  resendApiKey: string;
  fromEmail: string;
  toEmail: string;
  subject: string;
  html: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const mailRes = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: params.fromEmail,
      to: [params.toEmail],
      subject: params.subject,
      html: params.html,
    }),
  });
  if (!mailRes.ok) {
    const errText = await mailRes.text().catch(() => '');
    return { ok: false, error: `メール送信に失敗しました: ${errText}` };
  }
  return { ok: true };
}

async function verifyStoredOtp(params: {
  admin: SupabaseClient;
  email: string;
  emailHash: string;
  code: string;
  otpPepper: string;
  purpose: 'signup' | 'reset';
}): Promise<{ ok: true; recordId: string } | { ok: false; response: Response }> {
  let query = params.admin
    .from('email_verification_codes')
    .select('id, code_hash, expires_at, verified_at, failed_attempts, locked_until')
    .eq('email_hash', params.emailHash)
    .is('verified_at', null);

  if (params.purpose === 'reset') {
    query = query.eq('university_name', PASSWORD_RESET_SCOPE);
  } else {
    query = query.neq('university_name', PASSWORD_RESET_SCOPE);
  }

  const { data: latest, error } = await query.order('created_at', { ascending: false }).limit(1).maybeSingle();

  if (error || !latest) {
    return {
      ok: false,
      response: jsonResponse(
        { ok: false, code: 'INVALID_OTP', error: '有効な確認コードが見つかりません。再送信してください。' },
        400
      ),
    };
  }

  const nowMs = Date.now();
  if (latest.locked_until && new Date(latest.locked_until).getTime() > nowMs) {
    return {
      ok: false,
      response: jsonResponse(
        {
          ok: false,
          code: 'OTP_LOCKED',
          error: '確認コードの入力ミスが5回に達したため一時ロックされました。新しいコードを再送信してください。',
        },
        429
      ),
    };
  }

  if ((latest.failed_attempts ?? 0) >= OTP_MAX_FAILED_ATTEMPTS) {
    return {
      ok: false,
      response: jsonResponse(
        {
          ok: false,
          code: 'OTP_LOCKED',
          error: '試行回数上限（5回）を超えました。新しい確認コードを再送信してください。',
        },
        429
      ),
    };
  }

  if (new Date(latest.expires_at).getTime() < nowMs) {
    return {
      ok: false,
      response: jsonResponse(
        { ok: false, code: 'EXPIRED_OTP', error: '確認コードの有効期限が切れています。再送信してください。' },
        400
      ),
    };
  }

  const hashInput =
    params.purpose === 'reset'
      ? `${params.otpPepper}:reset:${params.email}:${params.code}`
      : `${params.otpPepper}:${params.email}:${params.code}`;
  const expectedHash = await sha256Hex(hashInput);
  const isMatch = await timingSafeEqualStr(String(latest.code_hash ?? ''), expectedHash);

  if (!isMatch) {
    const nextAttempts = Number(latest.failed_attempts ?? 0) + 1;
    const lockedUntil =
      nextAttempts >= OTP_MAX_FAILED_ATTEMPTS ? new Date(nowMs + OTP_LOCKOUT_MS).toISOString() : null;
    await params.admin
      .from('email_verification_codes')
      .update({
        failed_attempts: nextAttempts,
        ...(lockedUntil ? { locked_until: lockedUntil } : {}),
      })
      .eq('id', latest.id);

    if (nextAttempts >= OTP_MAX_FAILED_ATTEMPTS) {
      return {
        ok: false,
        response: jsonResponse(
          {
            ok: false,
            code: 'OTP_LOCKED',
            remainingAttempts: 0,
            error: '確認コードを5回連続で間違えたためロックされました。新しいコードを再送信してください。',
          },
          429
        ),
      };
    }

    return {
      ok: false,
      response: jsonResponse(
        {
          ok: false,
          code: 'INVALID_OTP',
          remainingAttempts: OTP_MAX_FAILED_ATTEMPTS - nextAttempts,
          error: `確認コードが違います（残り${OTP_MAX_FAILED_ATTEMPTS - nextAttempts}回）。`,
        },
        400
      ),
    };
  }

  return { ok: true, recordId: latest.id };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: BASE_CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const resendApiKey = (Deno.env.get('RESEND_API_KEY') ?? '').trim();
    const useResendOtp = Deno.env.get('USE_RESEND_OTP') === 'true';
    const fromEmail = (Deno.env.get('OTP_FROM_EMAIL') ?? '').trim() || 'KomaNavi 認証 <onboarding@resend.dev>';
    const otpPepper = (Deno.env.get('OTP_PEPPER') ?? '').trim();
    if (!otpPepper) {
      return jsonResponse({ ok: false, code: 'OTP_PEPPER_MISSING', error: 'サーバーの認証シークレットが未設定です。' }, 503);
    }

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ ok: false, code: 'CONFIG_MISSING', error: 'サーバー認証設定が未完了です。' }, 500);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const clientIp = getClientIp(req);
    const body = (await req.json().catch(() => ({}))) as {
      action?: OtpAction;
      email?: string;
      universityId?: string;
      universityName?: string;
      code?: string;
      newPassword?: string;
      turnstileToken?: string;
    };
    const action: OtpAction =
      body.action === 'verify' ||
      body.action === 'complete_signup' ||
      body.action === 'send_reset' ||
      body.action === 'confirm_reset'
        ? body.action
        : 'send';
    const email = (body.email ?? '').trim().toLowerCase();
    const universityId = (body.universityId ?? '').trim().slice(0, 60);
    const universityName = (body.universityName ?? '大学').trim().slice(0, 60);
    const isSendAction = action === 'send' || action === 'send_reset';
    const cleanTurnstileToken = typeof body.turnstileToken === 'string' ? body.turnstileToken.trim() : '';

    // 0. Cloudflare Turnstile Bot Protection (always verified once at the Edge before dispatch)
    if (isSendAction) {
      const turnstileSecret = Deno.env.get('TURNSTILE_SECRET_KEY') ?? '';
      const tsRes = await verifyTurnstileToken({
        token: cleanTurnstileToken,
        secretKey: turnstileSecret,
        remoteIp: clientIp,
        expectedAction: 'auth_otp',
        allowedHostnames: resolveTurnstileAllowedHostnames(Deno.env.get('TURNSTILE_ALLOWED_HOSTNAMES')),
        allowBypass: isNonAcJpDevBypassEnabled(),
      });
      if (!tsRes.ok) {
        return jsonResponse(
          {
            ok: false,
            code: tsRes.error || 'TURNSTILE_FAILED',
            error: 'ボット対策認証の確認に失敗しました。画面を再確認のうえもう一度お試しください。',
          },
          tsRes.error === 'TURNSTILE_SECRET_MISSING' ? 503 : 403
        );
      }
    }

    // 1. Atomic IP rate limiting via check_rate_limit_v10 (3/min, 10/day -> HTTP 429)
    const ipMinBlocked = await enforceRateLimitV10(
      admin,
      `otp:${action}:min:ip:${clientIp}`,
      OTP_RATE_MIN_MAX,
      60,
      '認証リクエストが多すぎます（1分間に3回まで）。1分後に再試行してください。'
    );
    if (ipMinBlocked) return ipMinBlocked;

    const ipDayBlocked = await enforceRateLimitV10(
      admin,
      `otp:${action}:day:ip:${clientIp}`,
      OTP_RATE_DAY_MAX,
      86400,
      '本日の認証リクエスト上限（1日10回）に達しました。明日再度お試しください。'
    );
    if (ipDayBlocked) return ipDayBlocked;

    // 2. Basic email format & SHA-256 hash
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResponse(
        {
          ok: false,
          code: 'INVALID_EMAIL',
          error: '有効なメールアドレスを入力してください。',
        },
        400
      );
    }

    const emailHash = await sha256Hex(email);
    const envExemptHashes = new Set(
      (Deno.env.get('OTP_EXEMPT_EMAIL_HASHES') ?? '')
        .split(',')
        .map((v) => v.trim().toLowerCase())
        .filter((v) => /^[0-9a-f]{64}$/.test(v))
    );
    let isCooldownExempt = envExemptHashes.has(emailHash);
    if (!isCooldownExempt) {
      const { data: exemptRow } = await admin
        .from('deletion_cooldown_exemptions')
        .select('email_hash')
        .eq('email_hash', emailHash)
        .maybeSingle();
      if (exemptRow?.email_hash) {
        isCooldownExempt = true;
      }
    }

    // 2.1. Strict `universities.domain` DB whitelist validation + requested university binding
    // (bypassed only for explicit SHA-256 admin/QA exemptions)
    if (!isCooldownExempt) {
      const domainCheck = await isWhitelistedUniversityEmail(admin, email, {
        universityId,
        universityName: body.universityName,
        requireUniversityMatch: action === 'send',
      });
      if (!domainCheck.ok) {
        return jsonResponse(
          {
            ok: false,
            code: domainCheck.code,
            error: domainCheck.error,
          },
          400
        );
      }
    }

    // 2.2. Server-enforced 30-day account deletion cooldown on signup OTP send/verify
    if ((action === 'send' || action === 'verify') && !isCooldownExempt) {
      const { data: cooldownRow } = await admin
        .from('deleted_account_cooldowns')
        .select('recoverable_until, recovered_at')
        .eq('email_hash', emailHash)
        .maybeSingle();
      if (cooldownRow?.recoverable_until && !cooldownRow.recovered_at) {
        const remainMs = new Date(String(cooldownRow.recoverable_until)).getTime() - Date.now();
        if (remainMs > 0) {
          const daysLeft = Math.max(1, Math.ceil(remainMs / 86_400_000));
          return jsonResponse(
            {
              ok: false,
              code: 'DELETION_COOLDOWN_ACTIVE',
              daysLeft,
              recoverableUntil: cooldownRow.recoverable_until,
              error: `退会後30日間は同じメールアドレスでの新規再登録はできません（残り${daysLeft}日）。`,
            },
            403
          );
        }
      }
    }

    // 2.5. Amazon SES Bounce / Complaint Suppression Check
    let resetDeliverySuppressed = false;
    if (isSendAction) {
      const { data: suppressed } = await admin
        .from('email_suppressions')
        .select('reason')
        .eq('email_sha256', emailHash)
        .maybeSingle();
      resetDeliverySuppressed = Boolean(suppressed?.reason);
      if (suppressed?.reason && action !== 'send_reset') {
        return jsonResponse(
          {
            ok: false,
            code: 'EMAIL_SUPPRESSED',
            error:
              'このメールアドレスは配信不可（バウンスまたは受信拒否）として保護ブロックされています。アドレスの綴りをご確認ください。',
          },
          403
        );
      }
    }

    // 3. Per-email atomic rate limiting (3/min, 10/day -> HTTP 429)
    const emailMinBlocked = await enforceRateLimitV10(
      admin,
      `otp:${action}:min:email:${emailHash}`,
      OTP_RATE_MIN_MAX,
      60,
      'このメールアドレスへの認証リクエストが多すぎます（1分間に3回まで）。'
    );
    if (emailMinBlocked) return emailMinBlocked;

    const emailDayBlocked = await enforceRateLimitV10(
      admin,
      `otp:${action}:day:email:${emailHash}`,
      OTP_RATE_DAY_MAX,
      86400,
      'このメールアドレスの本日の認証上限（1日10回）に達しました。'
    );
    if (emailDayBlocked) return emailDayBlocked;

    // 4A. VERIFY signup OTP with 5-attempt lockout
    if (action === 'verify') {
      const code = (body.code ?? '').replace(/\D/g, '').slice(0, 6);
      if (!/^\d{6}$/.test(code)) {
        return jsonResponse({ ok: false, code: 'INVALID_FORMAT', error: '6桁の数字を入力してください。' }, 400);
      }
      const verified = await verifyStoredOtp({
        admin,
        email,
        emailHash,
        code,
        otpPepper,
        purpose: 'signup',
      });
      if (!verified.ok) return verified.response;

      await admin
        .from('email_verification_codes')
        .update({ verified_at: new Date().toISOString() })
        .eq('id', verified.recordId);

      return jsonResponse({ ok: true, emailHash }, 200);
    }

    // 4A-2. COMPLETE signup after OTP verification: create/confirm auth user with chosen password
    if (action === 'complete_signup') {
      const newPassword = body.newPassword ?? '';
      if (newPassword.length < MIN_PASSWORD_LENGTH) {
        return jsonResponse(
          { ok: false, code: 'WEAK_PASSWORD', error: `パスワードは${MIN_PASSWORD_LENGTH}文字以上で入力してください。` },
          400
        );
      }

      const verifiedCutoffIso = new Date(Date.now() - 30 * 60 * 1000).toISOString();
      const { data: verifiedRows, error: verErr } = await admin
        .from('email_verification_codes')
        .select('id, verified_at')
        .eq('email_hash', emailHash)
        .neq('university_name', PASSWORD_RESET_SCOPE)
        .not('verified_at', 'is', null)
        .gte('verified_at', verifiedCutoffIso)
        .order('verified_at', { ascending: false })
        .limit(1);

      const verifiedRec = verifiedRows?.[0];
      if (verErr || !verifiedRec?.id) {
        return jsonResponse(
          {
            ok: false,
            code: 'OTP_NOT_VERIFIED',
            error: 'メール認証の有効期限が切れています。もう一度認証コードを送信して確認してください。',
          },
          400
        );
      }

      // Create user cleanly without overwriting an existing registered account's password
      const { data: createdData, error: createErr } = await admin.auth.admin.createUser({
        email,
        password: newPassword,
        email_confirm: true,
      });
      if (createErr || !createdData?.user?.id) {
        const errCode = (createErr as { code?: string } | null)?.code ?? '';
        const errStatus = (createErr as { status?: number } | null)?.status ?? 0;
        const errMsg = createErr?.message ?? '';
        const alreadyExists =
          errCode === 'email_exists' ||
          errStatus === 422 ||
          /already\s*(?:been\s*)?registered|already\s*exists|email\s*exists/i.test(errMsg);
        if (alreadyExists) {
          return jsonResponse(
            {
              ok: false,
              code: 'ACCOUNT_ALREADY_EXISTS',
              error: 'このメールアドレスは既に登録されています。ログインまたはパスワード再設定をご利用ください。',
            },
            409
          );
        }
        return jsonResponse(
          {
            ok: false,
            code: 'USER_PROVISION_FAILED',
            error: createErr?.message || 'アカウントの作成に失敗しました。時間をおいて再度お試しください。',
          },
          400
        );
      }

      // Generate a fresh, unsent magiclink so the client can exchange its token_hash.
      const { data: sessionLinkData } = await admin.auth.admin.generateLink({
        type: 'magiclink',
        email,
      });

      await admin.from('email_verification_codes').delete().eq('id', verifiedRec.id);

      return jsonResponse(
        {
          ok: true,
          mode: 'edge-complete-signup',
          hashedToken: sessionLinkData?.properties?.hashed_token ?? null,
        },
        200
      );
    }

    // 4B. SEND password reset 6-digit code via Resend (same branded layout as signup, zero broken links)
    if (action === 'send_reset') {
      const delivery = resendApiKey ? 'resend' : 'supabase-auth';
      try {
        if (resetDeliverySuppressed) return jsonResponse({ ok: true, delivery }, 200);
        const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
          type: 'recovery',
          email,
        });
        if (linkErr) {
          const linkCode = (linkErr as { code?: string } | null)?.code ?? '';
          const linkStatus = (linkErr as { status?: number } | null)?.status ?? 0;
          const isMissingUser =
            linkCode === 'user_not_found' ||
            linkStatus === 404 ||
            /user\s*not\s*found/i.test(linkErr.message ?? '');
          if (isMissingUser) {
            return jsonResponse({ ok: true, delivery }, 200);
          }
          logStructured('error', 'password_reset_lookup_failed', {
            requestType: 'password_reset', errorCode: linkCode || 'RESET_LOOKUP_FAILED', count: 1,
          });
          return jsonResponse(
            {
              ok: false,
              code: 'RESET_LOOKUP_FAILED',
              error: '再設定メールの準備に失敗しました。時間をおいて再度お試しください。',
            },
            502
          );
        }
        if (!linkData?.user?.id) {
          return jsonResponse({ ok: true, delivery }, 200);
        }

        if (resendApiKey) {
          const resetCode = generateSixDigitOtp();
          const codeHash = await sha256Hex(`${otpPepper}:reset:${email}:${resetCode}`);
          const expiresAt = new Date(Date.now() + PASSWORD_RESET_OTP_EXPIRY_MS).toISOString();

          const insertRes = await admin
            .from('email_verification_codes')
            .insert({
              email_hash: emailHash,
              university_name: PASSWORD_RESET_SCOPE,
              code_hash: codeHash,
              expires_at: expiresAt,
              failed_attempts: 0,
              locked_until: null,
            })
            .select('id')
            .single();

          if (insertRes.error || !insertRes.data?.id) {
            logStructured('error', 'password_reset_code_store_failed', {
              requestType: 'password_reset', errorCode: insertRes.error?.code ?? 'OTP_STORE_FAILED', count: 1,
            });
            return jsonResponse(
              {
                ok: false,
                code: 'RESET_STORE_FAILED',
                error: '再設定コードの発行に失敗しました。時間をおいて再度お試しください。',
              },
              500
            );
          }

          const mailRes = await sendResendEmail({
            resendApiKey,
            fromEmail,
            toEmail: email,
            subject: `【コマナビ】パスワード再設定コード: ${resetCode}`,
            html: buildKomaNaviAuthEmailHtml({
              title: 'パスワード再設定',
              descriptionHtml:
                'アプリ画面に以下の6桁の確認コードを入力して、<br />新しいパスワードを設定してください。有効期限は10分です。',
              code: resetCode,
              helperText: 'コードをコピーしてアプリの「パスワード再設定」画面に貼り付けてください',
            }),
          });
          if (!mailRes.ok) {
            logStructured('error', 'password_reset_delivery_failed', {
              requestType: 'password_reset_email', outcome: 'failed', count: 1,
            });
            await admin.from('email_verification_codes').delete().eq('id', insertRes.data.id);
            return jsonResponse(
              {
                ok: false,
                code: 'MAIL_ERROR',
                error: '再設定メールの送信に失敗しました。時間をおいて再度お試しください。',
              },
              502
            );
          }
          return jsonResponse({ ok: true, delivery }, 200);
        }

        // Siteverify already validated cleanTurnstileToken in Step 0, but GoTrue rejects
        // service-role /recover when captchaToken is omitted (no captcha_token found).
        const gotrueCaptchaToken = cleanTurnstileToken || (isNonAcJpDevBypassEnabled() ? 'dev-bypass' : '');
        const { error: resetErr } = await admin.auth.resetPasswordForEmail(
          email,
          gotrueCaptchaToken ? { captchaToken: gotrueCaptchaToken } : undefined
        );
        if (resetErr) {
          logStructured('error', 'password_reset_delivery_failed', {
            requestType: 'password_reset_email', outcome: 'failed', count: 1,
          });
          return jsonResponse(
            {
              ok: false,
              code: 'RESET_DELIVERY_FAILED',
              error: '再設定メールの送信に失敗しました。時間をおいて再度お試しください。',
            },
            502
          );
        }
        return jsonResponse({ ok: true, delivery }, 200);
      } catch {
        logStructured('error', 'password_reset_request_failed', { requestType: 'password_reset', errorCode: 'RESET_REQUEST_FAILED', count: 1 });
        return jsonResponse(
          {
            ok: false,
            code: 'RESET_REQUEST_FAILED',
            error: '再設定メールの送信中にエラーが発生しました。時間をおいて再度お試しください。',
          },
          500
        );
      }
    }

    // 4C. CONFIRM password reset with 6-digit OTP + new password
    if (action === 'confirm_reset') {
      const code = (body.code ?? '').replace(/\D/g, '').slice(0, 6);
      if (!/^\d{6}$/.test(code)) {
        return jsonResponse({ ok: false, code: 'INVALID_FORMAT', error: '6桁の確認コードを入力してください。' }, 400);
      }
      const newPassword = body.newPassword ?? '';
      if (newPassword.length < MIN_PASSWORD_LENGTH) {
        return jsonResponse(
          { ok: false, code: 'WEAK_PASSWORD', error: `パスワードは${MIN_PASSWORD_LENGTH}文字以上で入力してください。` },
          400
        );
      }

      const verified = await verifyStoredOtp({
        admin,
        email,
        emailHash,
        code,
        otpPepper,
        purpose: 'reset',
      });
      if (!verified.ok) return verified.response;

      const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
        type: 'recovery',
        email,
      });
      if (linkErr || !linkData?.user?.id) {
        return jsonResponse(
          { ok: false, code: 'INVALID_OTP', error: '確認コードが無効か期限切れです。再送信してもう一度お試しください。' },
          400
        );
      }

      const { error: updateErr } = await admin.auth.admin.updateUserById(linkData.user.id, {
        password: newPassword,
        email_confirm: true,
      });
      if (updateErr) {
        return jsonResponse(
          { ok: false, code: 'PASSWORD_UPDATE_FAILED', error: updateErr.message || 'パスワードの更新に失敗しました。' },
          400
        );
      }

      await admin
        .from('email_verification_codes')
        .update({ verified_at: new Date().toISOString() })
        .eq('id', verified.recordId);

      return jsonResponse({ ok: true, mode: 'edge-reset' }, 200);
    }

    // 5. SEND signup action: Resend (opt-in when USE_RESEND_OTP=true) or Supabase Auth Custom SMTP OTP
    if (useResendOtp && resendApiKey) {
      const otpCode = generateSixDigitOtp();
      const codeHash = await sha256Hex(`${otpPepper}:${email}:${otpCode}`);
      const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();

      const insertRes = await admin.from('email_verification_codes').insert({
        email_hash: emailHash,
        university_name: universityName,
        code_hash: codeHash,
        expires_at: expiresAt,
        failed_attempts: 0,
        locked_until: null,
      });

      if (!insertRes.error) {
        const mailRes = await sendResendEmail({
          resendApiKey,
          fromEmail,
          toEmail: email,
          subject: `【コマナビ】${universityName} 認証コード: ${otpCode}`,
          html: buildKomaNaviAuthEmailHtml({
            title: '大学メール認証',
            descriptionHtml: `${escapeHtml(universityName)} の認証コードです（有効期限10分・5回誤入力で自動ロック）。`,
            code: otpCode,
            helperText: 'コードをコピーしてアプリに貼り付けるだけで認証できます',
          }),
        });
        if (!mailRes.ok) {
          return jsonResponse({ ok: false, code: 'MAIL_ERROR', error: mailRes.error }, 502);
        }
        return jsonResponse({ ok: true, delivery: 'resend' }, 200);
      }
    }

    // Siteverify already validated cleanTurnstileToken in Step 0, but GoTrue rejects
    // service-role /otp when captchaToken is omitted (no captcha_token found).
    const gotrueCaptchaToken = cleanTurnstileToken || (isNonAcJpDevBypassEnabled() ? 'dev-bypass' : '');
    const { error: otpErr } = await admin.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: true,
        ...(gotrueCaptchaToken ? { captchaToken: gotrueCaptchaToken } : {}),
      },
    });

    if (otpErr) {
      return jsonResponse({ ok: false, code: 'AUTH_ERROR', error: otpErr.message }, 502);
    }
    return jsonResponse({ ok: true, delivery: 'supabase-auth' }, 200);
  } catch (err) {
    return jsonResponse({ ok: false, code: 'INTERNAL_ERROR', error: String(err) }, 500);
  }
});
