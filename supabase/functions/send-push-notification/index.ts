// Supabase Edge Function: send-push-notification (v11.0 Hardened Admin Function)
// Dispatches native iOS/Android push notifications (FCM / APNs) respecting user notification preferences
// Auth: Requires timing-safe match of SUPABASE_SERVICE_ROLE_KEY (Bearer) or X-Internal-Secret (INTERNAL_CRON_SECRET)
// Deploy: npx supabase functions deploy send-push-notification --no-verify-jwt

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import { BASE_CORS_HEADERS, jsonResponse, verifyInternalAdminAuth } from '../_shared/security.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: BASE_CORS_HEADERS });
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  const auth = await verifyInternalAdminAuth(req);
  if (!auth.ok) {
    return jsonResponse({ ok: false, code: 'UNAUTHORIZED', error: 'Unauthorized' }, 401);
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      targetUserId?: string;
      kind?: 'asiato' | 'dm' | 'first_period' | 'cancel_notice';
      title?: string;
      message?: string;
    };

    const targetUserId = (body.targetUserId ?? '').trim();
    const kind = body.kind ?? 'dm';
    const title = (body.title ?? 'コマナビ').trim().slice(0, 120);
    const message = (body.message ?? '').trim().slice(0, 500);

    if (!targetUserId || !message) {
      return jsonResponse({ ok: false, error: 'targetUserId と message は必須です。' }, 400);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const fcmServerKey = Deno.env.get('FCM_SERVER_KEY') ?? '';

    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
    const { data: tokens } = await admin
      .from('push_tokens')
      .select('platform, token, asiato_enabled, first_period_enabled, dm_enabled')
      .eq('user_id', targetUserId);

    const eligible = (tokens ?? []).filter((row) => {
      if (kind === 'asiato') return Boolean(row.asiato_enabled);
      if (kind === 'first_period') return Boolean(row.first_period_enabled);
      if (kind === 'dm') return row.dm_enabled !== false;
      return true;
    });

    if (eligible.length === 0) {
      return jsonResponse({ ok: true, sent: 0, skipped: true }, 200);
    }

    let sent = 0;
    if (fcmServerKey) {
      await Promise.all(
        eligible.map(async (item) => {
          const res = await fetch('https://fcm.googleapis.com/fcm/send', {
            method: 'POST',
            headers: {
              Authorization: `key=${fcmServerKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              to: item.token,
              notification: { title, body: message },
              data: { kind },
            }),
          });
          if (res.ok) sent += 1;
        })
      );
    }

    return jsonResponse({ ok: true, sent, eligible: eligible.length }, 200);
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) }, 500);
  }
});
