// Supabase Edge Function: upgrade-provisional-acjp
// Upgrades an authenticated `provisional_freshman` account to `verified_student`
// via 1-time university `.ac.jp` OTP verification while preserving the exact same
// `auth.users.id` UUID (friends, DMs, posts, timetable, KomaTomo 100% preserved).
// Deploy: npx supabase functions deploy upgrade-provisional-acjp --no-verify-jwt

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import { isNonAcJpDevBypassAllowed } from '../_shared/devBypass.ts';
import {
  BASE_CORS_HEADERS,
  enforceRateLimitV10,
  getClientIp,
  jsonResponse,
  sha256Hex,
  timingSafeEqualStr,
  verifySupabaseUserJwt,
} from '../_shared/security.ts';
import { resolveTurnstileAllowedHostnames, verifyTurnstileToken } from '../_shared/turnstile.ts';

const OTP_RATE_MIN_MAX = 3;
const OTP_RATE_DAY_MAX = 10;
const OTP_MAX_FAILED_ATTEMPTS = 5;
const OTP_LOCKOUT_MS = 15 * 60_000;
const BRAND_LOGO_URL = 'https://pub-1a5d0ae0d2584b69a53167d8a47bd6da.r2.dev/assets/brand/komanavi-logo.png?v=5';

const UNIVERSITY_ID_ALIASES: Record<string, string> = {
  aoyama: 'aogaku',
  kwansei: 'kwangaku',
  ritsumeikan: 'ritsumei',
  tokyo: 'utokyo',
  todai: 'utokyo',
  kyodai: 'kyoto',
  handai: 'osaka',
  titech: 'isct',
  chibakoudai: 'chibatech',
};

function isDevBypassEnabled(): boolean {
  return isNonAcJpDevBypassAllowed(
    Deno.env.get('ALLOW_NON_AC_JP') === 'true',
    Deno.env.get('SUPABASE_URL')
  );
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function generateSixDigitOtp(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}

function matchesListedDomain(email: string, listedDomain: string): boolean {
  const parts = email.trim().toLowerCase().split('@');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  const emailDomain = parts[1];
  const listed = listedDomain.trim().toLowerCase().replace(/^@+/, '').replace(/^\.+/, '');
  if (!listed) return false;
  return emailDomain === listed || emailDomain.endsWith(`.${listed}`);
}

async function validateUniversityEmailForUser(
  admin: SupabaseClient,
  email: string,
  userUniversityId: string
): Promise<{ ok: true; universityName: string } | { ok: false; error: string }> {
  const canonicalId = UNIVERSITY_ID_ALIASES[userUniversityId.toLowerCase()] ?? userUniversityId.toLowerCase();
  const { data: rows } = await admin.from('universities').select('id, name, domain');
  const matched = (rows as Array<{ id?: string; name?: string; domain?: string }> | null)?.find((r) => {
    const rid = (r.id ?? '').trim().toLowerCase();
    return rid === canonicalId || rid === userUniversityId.toLowerCase();
  });
  if (!matched) {
    return { ok: false, error: '所属大学の設定を確認できませんでした。' };
  }
  if (!isDevBypassEnabled() && !matchesListedDomain(email, matched.domain ?? '')) {
    return {
      ok: false,
      error: `${matched.name ?? '所属大学'}の公式メールアドレス（${matched.domain ?? '.ac.jp'}）を入力してください。`,
    };
  }
  return { ok: true, universityName: String(matched.name ?? '大学') };
}

function buildUpgradeEmailHtml(universityName: string, code: string): string {
  const font = "'Noto Serif JP','Noto Serif','Hiragino Mincho ProN','Yu Mincho',Georgia,serif";
  return `<!DOCTYPE html>
<html lang="ja">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width,initial-scale=1.0" /></head>
<body style="margin:0;padding:32px 16px;background:#FAFAFA;font-family:${font};color:#111111;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:440px;margin:0 auto;">
    <tr>
      <td style="background:#FFFFFF;border:1px solid #E4E4E7;border-radius:24px;padding:32px 26px;">
        <div style="text-align:center;margin-bottom:14px;">
          <img src="${BRAND_LOGO_URL}" width="72" height="72" alt="コマナビ" style="border-radius:18px;border:1px solid #E4E4E7;" />
        </div>
        <p style="margin:0 0 8px;text-align:center;font-size:17px;font-weight:700;color:#111111;">大学メール（.ac.jp）本認証コード</p>
        <p style="margin:0 0 18px;text-align:center;font-size:12.5px;line-height:1.7;color:#71717A;">
          ${escapeHtml(universityName)} の本認証コードです（有効期限10分）。<br />
          認証完了後も、現在の友だち・トーク・投稿・時間割はすべてそのまま引き継がれます。
        </p>
        <div style="text-align:center;background:#F4F4F5;border:1.5px solid #111111;border-radius:16px;padding:16px 8px;">
          <span style="font-variant-numeric:tabular-nums;font-size:30px;font-weight:700;letter-spacing:8px;color:#111111;">${escapeHtml(code)}</span>
        </div>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: BASE_CORS_HEADERS });
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
    const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
    const otpPepper = (Deno.env.get('OTP_PEPPER') ?? '').trim();
    const resendApiKey = (Deno.env.get('RESEND_API_KEY') ?? '').trim();
    const fromEmail = (Deno.env.get('OTP_FROM_EMAIL') ?? '').trim() || 'KomaNavi 認証 <onboarding@resend.dev>';

    if (!supabaseUrl || !serviceRoleKey || !otpPepper) {
      return jsonResponse({ ok: false, code: 'CONFIG_MISSING', error: 'サーバー設定が未完了です。' }, 503);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const auth = await verifySupabaseUserJwt(req, admin);
    if (!auth.ok) return auth.response;
    const userId = auth.userId;

    const body = (await req.json().catch(() => ({}))) as {
      action?: 'send_upgrade_otp' | 'confirm_upgrade_otp';
      email?: string;
      code?: string;
      turnstileToken?: string;
    };
    const action = body.action === 'confirm_upgrade_otp' ? 'confirm_upgrade_otp' : 'send_upgrade_otp';
    const email = (body.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResponse({ ok: false, code: 'INVALID_EMAIL', error: '有効な大学メールアドレスを入力してください。' }, 400);
    }

    const clientIp = getClientIp(req);
    const minBlocked = await enforceRateLimitV10(
      admin,
      `acjp_upgrade:${action}:min:${userId}:${clientIp}`,
      OTP_RATE_MIN_MAX,
      60,
      '認証リクエストが多すぎます。1分後に再試行してください。'
    );
    if (minBlocked) return minBlocked;

    const dayBlocked = await enforceRateLimitV10(
      admin,
      `acjp_upgrade:${action}:day:${userId}`,
      OTP_RATE_DAY_MAX,
      86400,
      '本日の認証リクエスト上限に達しました。'
    );
    if (dayBlocked) return dayBlocked;

    const { data: userRow } = await admin
      .from('users')
      .select('id, university_id, verification_tier')
      .eq('id', userId)
      .maybeSingle();

    if (!userRow?.university_id) {
      return jsonResponse({ ok: false, code: 'PROFILE_NOT_FOUND', error: 'ユーザープロフィールが見つかりません。' }, 404);
    }
    if (userRow.verification_tier === 'verified_student') {
      return jsonResponse({ ok: true, alreadyVerified: true, verificationTier: 'verified_student' }, 200);
    }

    const domainCheck = await validateUniversityEmailForUser(admin, email, String(userRow.university_id));
    if (!domainCheck.ok) {
      return jsonResponse({ ok: false, code: 'UNIVERSITY_DOMAIN_MISMATCH', error: domainCheck.error }, 400);
    }

    const emailHash = await sha256Hex(email);
    const upgradeScope = `ACJP_UPGRADE:${userId}`;

    // Reject if another account already holds this .ac.jp email hash
    const { data: existingHolder } = await admin
      .from('users')
      .select('id')
      .eq('email_hash', emailHash)
      .neq('id', userId)
      .maybeSingle();
    if (existingHolder?.id) {
      return jsonResponse(
        {
          ok: false,
          code: 'EMAIL_ALREADY_IN_USE',
          error: 'この大学メールアドレスはすでに別のアカウントに登録されています。',
        },
        409
      );
    }

    if (action === 'send_upgrade_otp') {
      const turnstileSecret = Deno.env.get('TURNSTILE_SECRET_KEY') ?? '';
      const tsRes = await verifyTurnstileToken({
        token: typeof body.turnstileToken === 'string' ? body.turnstileToken.trim() : '',
        secretKey: turnstileSecret,
        remoteIp: clientIp,
        expectedAction: 'auth_otp',
        allowedHostnames: resolveTurnstileAllowedHostnames(Deno.env.get('TURNSTILE_ALLOWED_HOSTNAMES')),
        allowBypass: isDevBypassEnabled(),
      });
      if (!tsRes.ok) {
        return jsonResponse(
          { ok: false, code: tsRes.error || 'TURNSTILE_FAILED', error: 'セキュリティ確認（CAPTCHA）に失敗しました。' },
          tsRes.error === 'TURNSTILE_SECRET_MISSING' ? 503 : 403
        );
      }

      const otpCode = generateSixDigitOtp();
      const codeHash = await sha256Hex(`${otpPepper}:acjp_upgrade:${userId}:${email}:${otpCode}`);
      const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();

      const { error: insertErr } = await admin.from('email_verification_codes').insert({
        email_hash: emailHash,
        university_name: upgradeScope,
        code_hash: codeHash,
        expires_at: expiresAt,
        failed_attempts: 0,
        locked_until: null,
      });
      if (insertErr) {
        return jsonResponse({ ok: false, code: 'OTP_STORE_FAILED', error: '認証コードの発行に失敗しました。' }, 500);
      }

      if (!resendApiKey) {
        return jsonResponse({ ok: false, code: 'MAIL_NOT_CONFIGURED', error: 'メール送信設定が未完了です。' }, 503);
      }

      const mailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [email],
          subject: `【コマナビ】${domainCheck.universityName} 本認証コード: ${otpCode}`,
          html: buildUpgradeEmailHtml(domainCheck.universityName, otpCode),
        }),
      });
      if (!mailRes.ok) {
        return jsonResponse({ ok: false, code: 'MAIL_ERROR', error: '認証メールの送信に失敗しました。' }, 502);
      }

      return jsonResponse({ ok: true, delivery: 'resend' }, 200);
    }

    // confirm_upgrade_otp
    const code = (body.code ?? '').replace(/\D/g, '').slice(0, 6);
    if (!/^\d{6}$/.test(code)) {
      return jsonResponse({ ok: false, code: 'INVALID_FORMAT', error: '6桁の認証コードを入力してください。' }, 400);
    }

    const { data: latest } = await admin
      .from('email_verification_codes')
      .select('id, code_hash, expires_at, failed_attempts, locked_until')
      .eq('email_hash', emailHash)
      .eq('university_name', upgradeScope)
      .is('verified_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!latest) {
      return jsonResponse({ ok: false, code: 'INVALID_OTP', error: '有効な確認コードが見つかりません。再送信してください。' }, 400);
    }
    const nowMs = Date.now();
    if ((latest.locked_until && new Date(latest.locked_until).getTime() > nowMs) || (latest.failed_attempts ?? 0) >= OTP_MAX_FAILED_ATTEMPTS) {
      return jsonResponse({ ok: false, code: 'OTP_LOCKED', error: '試行回数上限を超えました。新しいコードを再送信してください。' }, 429);
    }
    if (new Date(latest.expires_at).getTime() < nowMs) {
      return jsonResponse({ ok: false, code: 'EXPIRED_OTP', error: '確認コードの有効期限が切れています。' }, 400);
    }

    const expectedHash = await sha256Hex(`${otpPepper}:acjp_upgrade:${userId}:${email}:${code}`);
    const matched = await timingSafeEqualStr(String(latest.code_hash ?? ''), expectedHash);
    if (!matched) {
      const nextAttempts = Number(latest.failed_attempts ?? 0) + 1;
      await admin
        .from('email_verification_codes')
        .update({
          failed_attempts: nextAttempts,
          ...(nextAttempts >= OTP_MAX_FAILED_ATTEMPTS
            ? { locked_until: new Date(nowMs + OTP_LOCKOUT_MS).toISOString() }
            : {}),
        })
        .eq('id', latest.id);
      return jsonResponse(
        {
          ok: false,
          code: nextAttempts >= OTP_MAX_FAILED_ATTEMPTS ? 'OTP_LOCKED' : 'INVALID_OTP',
          error: `確認コードが違います（残り${Math.max(0, OTP_MAX_FAILED_ATTEMPTS - nextAttempts)}回）。`,
        },
        nextAttempts >= OTP_MAX_FAILED_ATTEMPTS ? 429 : 400
      );
    }

    // Upgrade auth.users email in-place -> preserves exact same UUID and all existing data
    const { error: authUpdateErr } = await admin.auth.admin.updateUserById(userId, {
      email,
      email_confirm: true,
      user_metadata: {
        verification_tier: 'verified_student',
      },
    });
    if (authUpdateErr) {
      const isConflict = /already\s*(?:been\s*)?registered|already\s*exists|email\s*exists/i.test(
        authUpdateErr.message ?? ''
      );
      return jsonResponse(
        {
          ok: false,
          code: isConflict ? 'EMAIL_ALREADY_IN_USE' : 'AUTH_UPDATE_FAILED',
          error: isConflict
            ? 'この大学メールアドレスはすでに別のアカウントに登録されています。'
            : '大学メールの連携に失敗しました。時間をおいて再度お試しください。',
        },
        isConflict ? 409 : 400
      );
    }

    await admin
      .from('users')
      .update({
        email_hash: emailHash,
        verification_tier: 'verified_student',
        provisional_status: 'approved',
        ac_jp_upgrade_deadline: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId);

    await admin.from('email_verification_codes').delete().eq('id', latest.id);

    return jsonResponse(
      {
        ok: true,
        email,
        verificationTier: 'verified_student',
        provisionalStatus: 'approved',
      },
      200
    );
  } catch {
    return jsonResponse({ ok: false, code: 'INTERNAL_ERROR', error: '本認証処理中にエラーが発生しました。' }, 500);
  }
});
