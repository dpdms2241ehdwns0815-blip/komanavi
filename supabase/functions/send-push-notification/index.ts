// Supabase Edge Function: send-push-notification
// Dispatches native iOS/Android push notifications via FCM HTTP v1 (Service Account OAuth2)
// with legacy FCM_SERVER_KEY fallback, respecting user notification preferences.
// Deploy: npx supabase functions deploy send-push-notification
// Secrets: FCM_SERVICE_ACCOUNT_JSON (from data/firebase-service-account.json)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface FirebaseServiceAccount {
  project_id: string;
  private_key: string;
  client_email: string;
  token_uri?: string;
}

let cachedToken: { accessToken: string; expiresAtMs: number; projectId: string } | null = null;

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeJsonBase64Url(obj: Record<string, unknown>): string {
  return toBase64Url(new TextEncoder().encode(JSON.stringify(obj)));
}

function pemToPkcs8Bytes(pem: string): Uint8Array {
  const b64 = pem
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

async function getFcmV1AccessToken(sa: FirebaseServiceAccount): Promise<string> {
  const nowMs = Date.now();
  if (cachedToken && cachedToken.projectId === sa.project_id && cachedToken.expiresAtMs - 60_000 > nowMs) {
    return cachedToken.accessToken;
  }

  const nowSec = Math.floor(nowMs / 1000);
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const headerB64 = encodeJsonBase64Url({ alg: 'RS256', typ: 'JWT' });
  const claimB64 = encodeJsonBase64Url({
    iss: sa.client_email,
    sub: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: tokenUri,
    iat: nowSec,
    exp: nowSec + 3600,
  });
  const signingInput = `${headerB64}.${claimB64}`;

  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToPkcs8Bytes(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signatureBuf = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );
  const assertion = `${signingInput}.${toBase64Url(new Uint8Array(signatureBuf))}`;

  const tokenRes = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`OAuth2 token exchange failed (${tokenRes.status}): ${(await tokenRes.text()).slice(0, 300)}`);
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!tokenJson.access_token) {
    throw new Error('OAuth2 token response missing access_token');
  }
  cachedToken = {
    accessToken: tokenJson.access_token,
    expiresAtMs: nowMs + (Number(tokenJson.expires_in) || 3600) * 1000,
    projectId: sa.project_id,
  };
  return cachedToken.accessToken;
}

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
    const fcmSaRaw = Deno.env.get('FCM_SERVICE_ACCOUNT_JSON') ?? '';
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
    let mode: 'fcm_v1' | 'fcm_legacy' | 'unconfigured' = 'unconfigured';
    const errors: string[] = [];

    if (fcmSaRaw.trim()) {
      mode = 'fcm_v1';
      const sa = JSON.parse(fcmSaRaw) as FirebaseServiceAccount;
      const accessToken = await getFcmV1AccessToken(sa);
      const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`;

      await Promise.all(
        eligible.map(async (item) => {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message: {
                token: item.token,
                notification: { title, body: message },
                data: { kind },
                android: { priority: 'high' },
                apns: { payload: { aps: { sound: 'default' } } },
              },
            }),
          });
          if (res.ok) {
            sent += 1;
          } else {
            errors.push(`${item.platform}:${res.status}`);
          }
        })
      );
    } else if (fcmServerKey) {
      mode = 'fcm_legacy';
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
          if (res.ok) {
            sent += 1;
          } else {
            errors.push(`${item.platform}:${res.status}`);
          }
        })
      );
    }

    return new Response(
      JSON.stringify({ ok: true, mode, sent, eligible: eligible.length, ...(errors.length ? { errors } : {}) }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
