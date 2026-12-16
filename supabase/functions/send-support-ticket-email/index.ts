// Supabase Edge Function: send-support-ticket-email
// Forwards bug reports & inquiries with exact title and body to KomaNavi support addresses
// and dispatches an instant admin remote push (`adminTab: 'tickets'`).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import { notifyAdminsViaPush } from '../_shared/adminPush.ts';
import {
  BASE_CORS_HEADERS,
  jsonResponse,
} from '../_shared/security.ts';

const SUPPORT_RECIPIENTS = [
  'wootama0@protonmail.ch',
  'komanavi.official@gmail.com',
];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: BASE_CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      subject?: string;
      detail?: string;
      email?: string | null;
      category?: string;
      uni?: string | null;
      ticketId?: string;
    };

    const subject = (body.subject ?? '').trim().slice(0, 200);
    const detail = (body.detail ?? '').trim().slice(0, 5000);
    if (!subject || !detail) {
      return jsonResponse({ ok: false, error: '件名と本文を入力してください' }, 400);
    }

    const resendApiKey = (Deno.env.get('RESEND_API_KEY') ?? '').trim();
    const fromEmail = (Deno.env.get('SUPPORT_FROM_EMAIL') ?? Deno.env.get('OTP_FROM_EMAIL') ?? '').trim() || 'KomaNavi Support <onboarding@resend.dev>';
    const reporterEmail = (body.email ?? '').trim();
    const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
    const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
    const internalCronSecret = (Deno.env.get('INTERNAL_CRON_SECRET') ?? '').trim();

    if (supabaseUrl && serviceRoleKey) {
      const admin = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      void notifyAdminsViaPush({
        admin,
        supabaseUrl,
        serviceRoleKey,
        internalCronSecret,
        adminTab: 'tickets',
        title: `お問い合わせ受付 (${(body.category ?? 'other').slice(0, 16)})`,
        message: subject.slice(0, 90),
        sourceRef: body.ticketId ? `ticket:${body.ticketId}` : undefined,
        extraData: body.ticketId ? { ticketId: String(body.ticketId) } : undefined,
      }).catch(() => {});
    }

    if (!resendApiKey) {
      return jsonResponse({
        ok: false,
        code: 'MAIL_NOT_CONFIGURED',
        recipients: SUPPORT_RECIPIENTS,
      }, 200);
    }

    const payload: Record<string, unknown> = {
      from: fromEmail,
      to: SUPPORT_RECIPIENTS,
      subject,
      text: detail,
    };
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reporterEmail)) {
      payload.reply_to = reporterEmail;
    }

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return jsonResponse({ ok: false, code: 'MAIL_SEND_FAILED', error: errText }, 502);
    }

    return jsonResponse({ ok: true, recipients: SUPPORT_RECIPIENTS }, 200);
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : 'Mail dispatch error' },
      500
    );
  }
});
