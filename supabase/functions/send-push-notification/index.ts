// Supabase Edge Function: send-push-notification
// Dispatches native iOS/Android push notifications (FCM / APNs) respecting user notification preferences
// Deploy: npx supabase functions deploy send-push-notification

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const body = (await req.json()) as {
      targetUserId?: string;
      kind?: 'asiato' | 'dm' | 'first_period' | 'cancel_notice';
      title?: string;
      message?: string;
    };

    const targetUserId = (body.targetUserId ?? '').trim();
    const kind = body.kind ?? 'dm';
    const title = (body.title ?? 'コマナビ').trim();
    const message = (body.message ?? '').trim();

    if (!targetUserId || !message) {
      return new Response(JSON.stringify({ ok: false, error: 'targetUserId と message は必須です。' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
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
      return new Response(JSON.stringify({ ok: true, sent: 0, skipped: true }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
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

    return new Response(JSON.stringify({ ok: true, sent, eligible: eligible.length }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
