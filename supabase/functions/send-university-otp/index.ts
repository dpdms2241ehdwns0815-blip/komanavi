// Supabase Edge Function: send-university-otp
// Fast university email OTP dispatch & verification via Resend (or Supabase Auth fallback)
// Deploy: supabase functions deploy send-university-otp
// Secrets: supabase secrets set RESEND_API_KEY=... SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=...

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const ALLOWED_ACADEMIC_SUFFIXES = [
  '.ac.jp',
  '.waseda.jp',
  '.keio.jp',
  '.toyo.jp',
  '.tamagawa.jp',
  '.senshu-u.jp',
  '.aoyama.jp',
  '.chibakoudai.jp',
  '.kogakuin.jp',
];

function isValidUniversityEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  if (!normalized.includes('@')) return false;
  return ALLOWED_ACADEMIC_SUFFIXES.some((sfx) => normalized.endsWith(sfx));
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function jsonResp(payload: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = (await req.json()) as {
      action?: 'send' | 'verify';
      email?: string;
      universityName?: string;
      code?: string;
    };
    const action = body.action ?? 'send';
    const email = (body.email ?? '').trim().toLowerCase();
    const universityName = (body.universityName ?? '大学').trim();

    if (!isValidUniversityEmail(email)) {
      return jsonResp({
        ok: false,
        code: 'INVALID_DOMAIN',
        error: '対象の大学メールアドレス（.ac.jp 等）を入力してください。',
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const resendApiKey = Deno.env.get('RESEND_API_KEY') ?? '';
    const fromEmail = Deno.env.get('OTP_FROM_EMAIL') ?? 'コマナビ認証 <noreply@komanavi.jp>';

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResp({
        ok: false,
        code: 'CONFIG_MISSING',
        error: 'サーバー認証設定が未完了です。',
      });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const emailHash = await sha256Hex(email);

    if (action === 'verify') {
      const code = (body.code ?? '').replace(/\D/g, '').slice(0, 6);
      if (!/^\d{6}$/.test(code)) {
        return jsonResp({
          ok: false,
          code: 'INVALID_FORMAT',
          error: '6桁の数字を入力してください。',
        });
      }

      const codeHash = await sha256Hex(`${email}:${code}`);
      const { data, error } = await admin
        .from('email_verification_codes')
        .select('id, expires_at, verified_at')
        .eq('email_hash', emailHash)
        .eq('code_hash', codeHash)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error || !data) {
        return jsonResp({
          ok: false,
          code: 'INVALID_OTP',
          error: '認証コードが違います。もう一度ご確認ください。',
        });
      }
      if (new Date(data.expires_at).getTime() < Date.now()) {
        return jsonResp({
          ok: false,
          code: 'EXPIRED_OTP',
          error: '認証コードの有効期限が切れています。再送信してください。',
        });
      }

      // Mark verified without blocking response unnecessarily
      void admin
        .from('email_verification_codes')
        .update({ verified_at: new Date().toISOString() })
        .eq('id', data.id);

      return jsonResp({ ok: true, emailHash });
    }

    // Fast parallel OTP generation + DB insert + email delivery
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const otpCode = String(100000 + (arr[0] % 900000));
    const codeHash = await sha256Hex(`${email}:${otpCode}`);
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();

    const insertPromise = admin.from('email_verification_codes').insert({
      email_hash: emailHash,
      university_name: universityName,
      code_hash: codeHash,
      expires_at: expiresAt,
    });

    if (resendApiKey) {
      const mailPromise = fetch('https://api.resend.com/emails', {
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
                ${universityName} の認証コードです（有効期限10分）。
              </p>
              <div style="margin: 18px 0; padding: 14px; background: #F4F4F5; border-radius: 12px; text-align: center; font-size: 28px; font-weight: bold; letter-spacing: 6px;">
                ${otpCode}
              </div>
            </div>
          `,
        }),
      });

      const [, mailRes] = await Promise.all([insertPromise, mailPromise]);
      if (!mailRes.ok) {
        const errText = await mailRes.text();
        return jsonResp({ ok: false, code: 'MAIL_ERROR', error: `メール送信に失敗しました: ${errText}` });
      }
      return jsonResp({ ok: true, delivery: 'resend' });
    }

    const [, authResult] = await Promise.all([
      insertPromise,
      admin.auth.admin.generateLink({ type: 'magiclink', email }),
    ]);

    if (authResult.error) {
      return jsonResp({ ok: false, code: 'AUTH_ERROR', error: authResult.error.message });
    }
    return jsonResp({ ok: true, delivery: 'supabase-auth' });
  } catch (err) {
    return jsonResp({ ok: false, code: 'INTERNAL_ERROR', error: String(err) });
  }
});
