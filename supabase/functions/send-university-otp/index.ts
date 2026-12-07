// Supabase Edge Function: send-university-otp (v11.0 Hardened Onboarding Function)
// Security Upgrades:
//   - Live `universities.domain` DB whitelist validation
//   - Atomic rate limiting via `check_rate_limit_v10`: 3/min & 10/day -> HTTP 429
//   - Peppered SHA-256 OTP hash storage (never stores plaintext OTP)
//   - Strict 5-attempt wrong-OTP lockout (`failed_attempts >= 5` -> 15-min lock + 429)
// Deploy: npx supabase functions deploy send-university-otp --no-verify-jwt

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import {
  BASE_CORS_HEADERS,
  enforceRateLimitV10,
  getClientIp,
  jsonResponse,
  sha256Hex,
  timingSafeEqualStr,
} from '../_shared/security.ts';
import { verifyTurnstileToken } from '../_shared/turnstile.ts';

const MASTER_BYPASS_EMAILS = new Set(['wootama0@protonmail.ch']);
const OTP_RATE_MIN_MAX = 3;
const OTP_RATE_DAY_MAX = 10;
const OTP_MAX_FAILED_ATTEMPTS = 5;
const OTP_LOCKOUT_MS = 15 * 60_000;

function extractEmailDomain(email: string): string {
  const parts = email.trim().toLowerCase().split('@');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return '';
  return parts[1];
}

function normalizeListedDomain(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@+/, '').replace(/^\.+/, '');
}

async function isWhitelistedUniversityEmail(admin: SupabaseClient, email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return false;
  if (MASTER_BYPASS_EMAILS.has(normalized)) return true;

  const emailDomain = extractEmailDomain(normalized);
  if (!emailDomain) return false;

  const { data: rows, error } = await admin.from('universities').select('domain');
  if (error || !rows || rows.length === 0) {
    console.error('[OTP Whitelist Error] Failed to load universities.domain', error);
    return false;
  }

  for (const row of rows as Array<{ domain?: string | null }>) {
    const listed = normalizeListedDomain(row.domain ?? '');
    if (!listed) continue;
    if (emailDomain === listed || emailDomain.endsWith(`.${listed}`)) {
      return true;
    }
  }
  return false;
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
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const resendApiKey = Deno.env.get('RESEND_API_KEY') ?? '';
    const useResendOtp = Deno.env.get('USE_RESEND_OTP') === 'true';
    // Default uses Resend free test sender until domain verification; set OTP_FROM_EMAIL
    // (e.g. "KomaNavi 認証 <auth@komanavi.com>") in Supabase Secrets to switch with zero code changes.
    const fromEmail = (Deno.env.get('OTP_FROM_EMAIL') ?? '').trim() || 'KomaNavi 認証 <onboarding@resend.dev>';
    const otpPepper = Deno.env.get('OTP_PEPPER') ?? Deno.env.get('INTERNAL_CRON_SECRET') ?? 'komanavi-v11-otp';

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ ok: false, code: 'CONFIG_MISSING', error: 'サーバー認証設定が未完了です。' }, 500);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const clientIp = getClientIp(req);
    const body = (await req.json().catch(() => ({}))) as {
      action?: 'send' | 'verify';
      email?: string;
      universityName?: string;
      code?: string;
      turnstileToken?: string;
    };
    const action = body.action === 'verify' ? 'verify' : 'send';
    const email = (body.email ?? '').trim().toLowerCase();
    const isMasterEmail = MASTER_BYPASS_EMAILS.has(email);
    const universityName = (body.universityName ?? '大学').trim().slice(0, 60);

    // 0. Cloudflare Turnstile Bot Protection (enforced on OTP send when TURNSTILE_SECRET_KEY is configured, bypassed for master)
    if (action === 'send' && !isMasterEmail) {
      const turnstileSecret = Deno.env.get('TURNSTILE_SECRET_KEY') ?? '';
      const tsRes = await verifyTurnstileToken({
        token: body.turnstileToken,
        secretKey: turnstileSecret,
        remoteIp: clientIp,
        expectedAction: 'auth_otp',
      });
      if (!tsRes.ok) {
        return jsonResponse(
          {
            ok: false,
            code: tsRes.error || 'TURNSTILE_FAILED',
            error: 'ボット対策認証の確認に失敗しました。画面を再確認のうえもう一度お試しください。',
          },
          403
        );
      }
    }

    // 1. Atomic IP rate limiting via check_rate_limit_v10 (3/min, 10/day -> HTTP 429, bypassed for master)
    if (!isMasterEmail) {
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
    }

    // 2. Strict `universities.domain` DB whitelist validation
    const allowedDomain = await isWhitelistedUniversityEmail(admin, email);
    if (!allowedDomain) {
      return jsonResponse(
        {
          ok: false,
          code: 'INVALID_DOMAIN',
          error: '対応大学の公式メールアドレス（universities.domain登録ドメイン）を入力してください。',
        },
        400
      );
    }

    const emailHash = await sha256Hex(email);

    // 2.5. Amazon SES Bounce / Complaint Suppression Check (protects sender reputation)
    if (action === 'send') {
      const { data: suppressed } = await admin
        .from('email_suppressions')
        .select('reason')
        .eq('email_sha256', emailHash)
        .maybeSingle();
      if (suppressed?.reason) {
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

    // 4. VERIFY action with 5-attempt lockout
    if (action === 'verify') {
      const code = (body.code ?? '').replace(/\D/g, '').slice(0, 6);
      if (!/^\d{6}$/.test(code)) {
        return jsonResponse({ ok: false, code: 'INVALID_FORMAT', error: '6桁の数字を入力してください。' }, 400);
      }

      const { data: latest, error } = await admin
        .from('email_verification_codes')
        .select('id, code_hash, expires_at, verified_at, failed_attempts, locked_until')
        .eq('email_hash', emailHash)
        .is('verified_at', null)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error || !latest) {
        return jsonResponse(
          { ok: false, code: 'INVALID_OTP', error: '有効な認証コードが見つかりません。再送信してください。' },
          400
        );
      }

      const nowMs = Date.now();
      if (latest.locked_until && new Date(latest.locked_until).getTime() > nowMs) {
        return jsonResponse(
          {
            ok: false,
            code: 'OTP_LOCKED',
            error: '認証コードの入力ミスが5回に達したため一時ロックされました。新しいコードを再送信してください。',
          },
          429
        );
      }

      if ((latest.failed_attempts ?? 0) >= OTP_MAX_FAILED_ATTEMPTS) {
        return jsonResponse(
          {
            ok: false,
            code: 'OTP_LOCKED',
            error: '試行回数上限（5回）を超えました。新しい認証コードを再送信してください。',
          },
          429
        );
      }

      if (new Date(latest.expires_at).getTime() < nowMs) {
        return jsonResponse(
          { ok: false, code: 'EXPIRED_OTP', error: '認証コードの有効期限が切れています。再送信してください。' },
          400
        );
      }

      const expectedHash = await sha256Hex(`${otpPepper}:${email}:${code}`);
      const isMatch = await timingSafeEqualStr(String(latest.code_hash ?? ''), expectedHash);

      if (!isMatch) {
        const nextAttempts = Number(latest.failed_attempts ?? 0) + 1;
        const lockedUntil = nextAttempts >= OTP_MAX_FAILED_ATTEMPTS ? new Date(nowMs + OTP_LOCKOUT_MS).toISOString() : null;
        await admin
          .from('email_verification_codes')
          .update({
            failed_attempts: nextAttempts,
            ...(lockedUntil ? { locked_until: lockedUntil } : {}),
          })
          .eq('id', latest.id);

        if (nextAttempts >= OTP_MAX_FAILED_ATTEMPTS) {
          return jsonResponse(
            {
              ok: false,
              code: 'OTP_LOCKED',
              remainingAttempts: 0,
              error: '認証コードを5回連続で間違えたためロックされました。新しいコードを再送信してください。',
            },
            429
          );
        }

        return jsonResponse(
          {
            ok: false,
            code: 'INVALID_OTP',
            remainingAttempts: OTP_MAX_FAILED_ATTEMPTS - nextAttempts,
            error: `認証コードが違います（残り${OTP_MAX_FAILED_ATTEMPTS - nextAttempts}回）。`,
          },
          400
        );
      }

      await admin
        .from('email_verification_codes')
        .update({ verified_at: new Date().toISOString() })
        .eq('id', latest.id);

      return jsonResponse({ ok: true, emailHash }, 200);
    }

    // 5. SEND action: Resend (opt-in when USE_RESEND_OTP=true) or Supabase Auth Custom SMTP OTP
    if (useResendOtp && resendApiKey) {
      const arr = new Uint32Array(1);
      crypto.getRandomValues(arr);
      const otpCode = String(100000 + (arr[0] % 900000));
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
        const mailRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [email],
            subject: `【コマナビ】${universityName} 認証コード: ${otpCode}`,
            html: `
              <div style="font-family: 'Noto Serif JP', sans-serif; color: #111111; max-width: 440px; margin: 0 auto; padding: 24px; border: 1px solid #E4E4E7; border-radius: 16px;">
                <h2 style="margin: 0 0 8px; font-size: 17px;">コマナビ 大学メール認証</h2>
                <p style="font-size: 13px; color: #71717A; line-height: 1.6;">
                  ${universityName} の認証コードです（有効期限10分・5回誤入力で自動ロック）。
                </p>
                <div style="margin: 18px 0; padding: 14px; background: #F4F4F5; border-radius: 12px; text-align: center; font-size: 28px; font-weight: bold; letter-spacing: 6px;">
                  ${otpCode}
                </div>
              </div>
            `,
          }),
        });
        if (!mailRes.ok) {
          const errText = await mailRes.text();
          return jsonResponse({ ok: false, code: 'MAIL_ERROR', error: `メール送信に失敗しました: ${errText}` }, 502);
        }
        return jsonResponse({ ok: true, delivery: 'resend' }, 200);
      }
    }

    const authClient = createClient(supabaseUrl, supabaseAnonKey || serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: otpErr } = await authClient.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true },
    });

    if (otpErr) {
      return jsonResponse({ ok: false, code: 'AUTH_ERROR', error: otpErr.message }, 502);
    }
    return jsonResponse({ ok: true, delivery: 'supabase-auth' }, 200);
  } catch (err) {
    return jsonResponse({ ok: false, code: 'INTERNAL_ERROR', error: String(err) }, 500);
  }
});
