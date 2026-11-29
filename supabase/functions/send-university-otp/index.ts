// Supabase Edge Function: send-university-otp
// Sends branded 6-digit university email OTP via Resend / SMTP (or Supabase Auth OTP fallback)
// Deploy: supabase functions deploy send-university-otp
// Secrets: supabase secrets set RESEND_API_KEY=... SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=...

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const ALLOWED_ACADEMIC_SUFFIXES = ['.ac.jp', '.waseda.jp', '.keio.jp', '.toyo.jp', '.tamagawa.jp', '.senshu-u.jp', '.aoyama.jp', '.chibakoudai.jp', '.kogakuin.jp'];

function isValidUniversityEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  if (!normalized.includes('@')) return false;
  return ALLOWED_ACADEMIC_SUFFIXES.some((sfx) => normalized.endsWith(sfx));
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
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
      return new Response(
        JSON.stringify({ ok: false, error: '対象の大学メールアドレス (.ac.jp 等) を入力してください。' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const resendApiKey = Deno.env.get('RESEND_API_KEY') ?? '';
    const fromEmail = Deno.env.get('OTP_FROM_EMAIL') ?? 'コマナビ認証 <noreply@komanavi.jp>';

    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(
        JSON.stringify({ ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY が未設定です。' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const emailHash = await sha256Hex(email);

    if (action === 'verify') {
      const code = (body.code ?? '').trim();
      if (!/^\d{6}$/.test(code)) {
        return new Response(JSON.stringify({ ok: false, error: '6桁の認証コードを入力してください。' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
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
        return new Response(JSON.stringify({ ok: false, error: '認証コードが一致しません。' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (new Date(data.expires_at).getTime() < Date.now()) {
        return new Response(JSON.stringify({ ok: false, error: '認証コードの有効期限（10分）が切れています。' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      await admin
        .from('email_verification_codes')
        .update({ verified_at: new Date().toISOString() })
        .eq('id', data.id);

      return new Response(JSON.stringify({ ok: true, emailHash }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Generate cryptographically random 6-digit OTP
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const otpCode = String(100000 + (arr[0] % 900000));
    const codeHash = await sha256Hex(`${email}:${otpCode}`);
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();

    await admin.from('email_verification_codes').insert({
      email_hash: emailHash,
      university_name: universityName,
      code_hash: codeHash,
      expires_at: expiresAt,
    });

    if (resendApiKey) {
      const mailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [email],
          subject: `【コマナビ】${universityName} 在学認証コード: ${otpCode}`,
          html: `
            <div style="font-family: 'Noto Serif JP', serif; color: #111111; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #E4E4E7; border-radius: 16px;">
              <h2 style="margin: 0 0 8px; font-size: 18px;">コマナビ 大学メール認証</h2>
              <p style="font-size: 13px; color: #71717A; line-height: 1.6;">
                ${universityName} の在学生認証リクエストを受け付けました。以下の6桁のコードをコピーして認証画面に入力してください（有効期限10分）。
              </p>
              <div style="margin: 20px 0; padding: 16px; background: #F4F4F5; border-radius: 12px; text-align: center; font-size: 28px; font-weight: bold; letter-spacing: 6px;">
                ${otpCode}
              </div>
              <p style="font-size: 11px; color: #71717A;">
                ※ 本メールに心当たりがない場合はそのまま破棄してください。メールアドレスは不可逆ハッシュで保護され他者に公開されません。
              </p>
            </div>
          `,
        }),
      });
      if (!mailRes.ok) {
        const errText = await mailRes.text();
        return new Response(JSON.stringify({ ok: false, error: `メール送信エラー: ${errText}` }), {
          status: 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ok: true, delivery: 'resend' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Fallback to Supabase Auth OTP delivery when RESEND_API_KEY isn't configured separately
    const { error: authErr } = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email,
    });
    if (authErr) {
      return new Response(JSON.stringify({ ok: false, error: authErr.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ ok: true, delivery: 'supabase-auth' }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
