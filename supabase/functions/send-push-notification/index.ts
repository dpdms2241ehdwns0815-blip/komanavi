// Supabase Edge Function: send-push-notification (v11.0 Hardened Admin Function + FCM HTTP v1)
// Dispatches native iOS/Android push notifications via FCM HTTP v1 (Service Account OAuth2)
// with legacy FCM_SERVER_KEY fallback, respecting user notification preferences.
// Auth: Requires timing-safe match of SUPABASE_SERVICE_ROLE_KEY (Bearer) or X-Internal-Secret (INTERNAL_CRON_SECRET)
// Deploy: npx supabase functions deploy send-push-notification --no-verify-jwt

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import { BASE_CORS_HEADERS, jsonResponse, verifyInternalAdminAuth } from '../_shared/security.ts';
import { logStructured } from '../_shared/structuredLog.ts';

interface FirebaseServiceAccount {
  project_id: string;
  private_key: string;
  client_email: string;
  token_uri?: string;
}

const cachedTokensByProject = new Map<string, { accessToken: string; expiresAtMs: number }>();
let cachedApnsJwt: { cacheKey: string; token: string; expiresAtMs: number } | null = null;

interface ApnsConfig {
  keyId: string;
  teamId: string;
  privateKeyPem: string;
  bundleId: string;
  useSandbox: boolean;
  allowSandboxFallback: boolean;
}

/** Raw Apple APNs device tokens emitted by UIApplication didRegisterForRemoteNotifications are 64 hex chars. */
function isRawApnsDeviceToken(token: string): boolean {
  return /^[0-9a-f]{64}$/i.test(token.trim());
}

function readApnsConfigFromEnv(): ApnsConfig | null {
  const keyId = (Deno.env.get('APNS_KEY_ID') ?? '').trim();
  const teamId = (Deno.env.get('APNS_TEAM_ID') ?? '').trim();
  const privateKeyPem = (Deno.env.get('APNS_PRIVATE_KEY') ?? '').trim();
  if (!keyId || !teamId || !privateKeyPem) return null;
  const bundleId = (Deno.env.get('APNS_BUNDLE_ID') ?? 'jp.komanavi.app').trim() || 'jp.komanavi.app';
  const useSandbox = (Deno.env.get('APNS_USE_SANDBOX') ?? '').trim().toLowerCase() === 'true';
  const allowSandboxFallback =
    (Deno.env.get('APNS_ALLOW_SANDBOX_FALLBACK') ?? 'true').trim().toLowerCase() !== 'false';
  return { keyId, teamId, privateKeyPem, bundleId, useSandbox, allowSandboxFallback };
}

/** Converts DER-encoded ECDSA signature to raw IEEE P1363 (r || s, 64 bytes) if WebCrypto returns DER, or passes through 64-byte raw signature. */
function ensureP1363EcdsaSignature(sig: Uint8Array): Uint8Array {
  if (sig.length === 64) return sig;
  if (sig.length < 8 || sig[0] !== 0x30) return sig;
  let offset = 2;
  if (sig[1] & 0x80) {
    offset = 2 + (sig[1] & 0x7f);
  }
  if (sig[offset] !== 0x02) return sig;
  const rLen = sig[offset + 1];
  const rStart = offset + 2;
  const rBytes = sig.slice(rStart, rStart + rLen);
  const sTagIdx = rStart + rLen;
  if (sig[sTagIdx] !== 0x02) return sig;
  const sLen = sig[sTagIdx + 1];
  const sStart = sTagIdx + 2;
  const sBytes = sig.slice(sStart, sStart + sLen);

  const out = new Uint8Array(64);
  const rClean = rBytes.length > 32 ? rBytes.slice(rBytes.length - 32) : rBytes;
  const sClean = sBytes.length > 32 ? sBytes.slice(sBytes.length - 32) : sBytes;
  out.set(rClean, 32 - rClean.length);
  out.set(sClean, 64 - sClean.length);
  return out;
}

async function getApnsJwtToken(cfg: ApnsConfig): Promise<string> {
  const nowMs = Date.now();
  const cacheKey = `${cfg.teamId}:${cfg.keyId}`;
  // Apple requires APNs provider tokens to be refreshed within 60 minutes (refresh every 45 min).
  if (cachedApnsJwt && cachedApnsJwt.cacheKey === cacheKey && cachedApnsJwt.expiresAtMs - 60_000 > nowMs) {
    return cachedApnsJwt.token;
  }

  const nowSec = Math.floor(nowMs / 1000);
  const headerB64 = encodeJsonBase64Url({ alg: 'ES256', kid: cfg.keyId });
  const claimB64 = encodeJsonBase64Url({ iss: cfg.teamId, iat: nowSec });
  const signingInput = `${headerB64}.${claimB64}`;

  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToPkcs8Bytes(cfg.privateKeyPem),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );
  const rawSig = ensureP1363EcdsaSignature(new Uint8Array(sigBuf));
  const token = `${signingInput}.${toBase64Url(rawSig)}`;
  cachedApnsJwt = { cacheKey, token, expiresAtMs: nowMs + 45 * 60_000 };
  return token;
}

async function sendApnsDirectPush(params: {
  cfg: ApnsConfig;
  deviceToken: string;
  title: string;
  message: string;
  badgeCount: number;
  collapseTag?: string;
  data: Record<string, string>;
}): Promise<{ ok: boolean; status: number; reason: string; shouldPrune: boolean }> {
  const jwt = await getApnsJwtToken(params.cfg);
  const payload = JSON.stringify({
    aps: {
      alert: { title: params.title, body: params.message },
      sound: 'default',
      badge: params.badgeCount,
      ...(params.collapseTag ? { 'thread-id': params.collapseTag } : {}),
    },
    ...params.data,
  });

  const attemptHost = async (sandbox: boolean): Promise<{ ok: boolean; status: number; reason: string }> => {
    const host = sandbox ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com';
    const headers: Record<string, string> = {
      authorization: `bearer ${jwt}`,
      'apns-topic': params.cfg.bundleId,
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'content-type': 'application/json',
    };
    if (params.collapseTag) {
      headers['apns-collapse-id'] = params.collapseTag.slice(0, 64);
    }
    const res = await fetch(`${host}/3/device/${encodeURIComponent(params.deviceToken)}`, {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers,
      body: payload,
    });
    if (res.ok) return { ok: true, status: res.status, reason: 'OK' };
    const errBody = (await res.json().catch(() => null)) as { reason?: string } | null;
    return { ok: false, status: res.status, reason: errBody?.reason || String(res.status) };
  };

  let first = await attemptHost(params.cfg.useSandbox);
  if (
    !first.ok &&
    !params.cfg.useSandbox &&
    params.cfg.allowSandboxFallback &&
    (first.reason === 'BadDeviceToken' || first.reason === 'DeviceTokenNotForTopic')
  ) {
    const sandboxRetry = await attemptHost(true);
    if (sandboxRetry.ok) {
      return { ok: true, status: sandboxRetry.status, reason: 'OK_SANDBOX', shouldPrune: false };
    }
    first = sandboxRetry;
  }

  const shouldPrune = first.status === 410 || first.reason === 'Unregistered' || first.reason === 'BadDeviceToken';
  return { ok: first.ok, status: first.status, reason: first.reason, shouldPrune };
}

function parseServiceAccounts(rawList: string[]): FirebaseServiceAccount[] {
  const seenProjects = new Set<string>();
  const out: FirebaseServiceAccount[] = [];
  for (const raw of rawList) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as Partial<FirebaseServiceAccount>;
      if (
        typeof parsed.project_id === 'string' &&
        parsed.project_id.trim() &&
        typeof parsed.private_key === 'string' &&
        parsed.private_key.trim() &&
        typeof parsed.client_email === 'string' &&
        parsed.client_email.trim() &&
        !seenProjects.has(parsed.project_id.trim())
      ) {
        seenProjects.add(parsed.project_id.trim());
        out.push({
          project_id: parsed.project_id.trim(),
          private_key: parsed.private_key,
          client_email: parsed.client_email.trim(),
          token_uri: typeof parsed.token_uri === 'string' ? parsed.token_uri : undefined,
        });
      }
    } catch {
      // Ignore malformed optional service account JSON
    }
  }
  return out;
}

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

function pemToPkcs8Bytes(pem: string): Uint8Array<ArrayBuffer> {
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
  const existing = cachedTokensByProject.get(sa.project_id);
  if (existing && existing.expiresAtMs - 60_000 > nowMs) {
    return existing.accessToken;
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
    signal: AbortSignal.timeout(10_000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`OAuth2 token exchange failed (${tokenRes.status})`);
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!tokenJson.access_token) {
    throw new Error('OAuth2 token response missing access_token');
  }
  cachedTokensByProject.set(sa.project_id, {
    accessToken: tokenJson.access_token,
    expiresAtMs: nowMs + (Number(tokenJson.expires_in) || 3600) * 1000,
  });
  return tokenJson.access_token;
}

type PushKind =
  | 'dm'
  | 'koma_dm'
  | 'group_chat'
  | 'group_join'
  | 'group_approved'
  | 'group_event'
  | 'talk_request'
  | 'koma_match'
  | 'post_comment'
  | 'feed_comment'
  | 'post_like'
  | 'first_period'
  | 'cancel_notice'
  | 'transit_notice'
  | 'academic_notice'
  | 'cafeteria_notice'
  | 'calendar_notice'
  | 'shuttle_notice'
  | 'campus_life_notice'
  | 'support_reply'
  | 'admin_alert';

function sanitizePushData(kind: PushKind, raw?: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = { kind };
  if (!raw || typeof raw !== 'object') return out;
  const allowedKeys = new Set([
    'type',
    'targetTab',
    'adminTab',
    'verificationId',
    'reportId',
    'roomId',
    'threadId',
    'groupId',
    'postId',
    'ticketId',
    'status',
    'profileId',
    'courseKey',
    'taskId',
    'sourceRef',
    'noticeKind',
    'courseName',
    'lineName',
  ]);
  for (const [k, v] of Object.entries(raw)) {
    if (!allowedKeys.has(k) || v === null || v === undefined) continue;
    const str = String(v).trim().slice(0, 120);
    if (str) out[k] = str;
  }
  if (!out.type) out.type = kind;
  return out;
}

function buildAndroidCollapseTag(kind: PushKind, data: Record<string, string>): string | undefined {
  if (kind === 'admin_alert') return `admin:${data.adminTab || 'alert'}`;
  if (kind === 'dm' && data.roomId) return `dm:${data.roomId}`;
  if ((kind === 'koma_dm' || kind === 'koma_match') && data.threadId) return `koma:${data.threadId}`;
  if (
    (kind === 'group_chat' || kind === 'group_join' || kind === 'group_approved' || kind === 'group_event') &&
    data.groupId
  ) {
    return `group:${data.groupId}`;
  }
  if ((kind === 'post_comment' || kind === 'post_like') && data.postId) return `post:${data.postId}`;
  if (kind === 'feed_comment' && data.postId) return `feed:${data.postId}`;
  if (kind === 'talk_request' && data.profileId) return `req:${data.profileId}`;
  if (kind === 'transit_notice' && data.lineName) return `transit:${data.lineName}`;
  if (kind === 'cancel_notice' && data.courseName) return `cancel:${data.courseName}`;
  if (
    kind === 'cafeteria_notice' ||
    kind === 'shuttle_notice' ||
    kind === 'calendar_notice' ||
    kind === 'campus_life_notice'
  ) {
    return `conv:${kind}`;
  }
  return undefined;
}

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
      kind?: PushKind;
      title?: string;
      message?: string;
      badge?: number;
      data?: Record<string, unknown>;
    };

    const targetUserId = (body.targetUserId ?? '').trim();
    const kind: PushKind = body.kind ?? 'dm';
    const rawTitle = (body.title ?? 'コマナビ').replace(/\s+/g, ' ').trim();
    const rawMessage = (body.message ?? '').replace(/\s+/g, ' ').trim();
    const title = rawTitle.length > 60 ? `${rawTitle.slice(0, 59)}…` : rawTitle;
    const message = rawMessage.length > 140 ? `${rawMessage.slice(0, 139)}…` : rawMessage;
    const rawBadge =
      typeof body.badge === 'number'
        ? body.badge
        : typeof body.data?.badge === 'number'
          ? body.data.badge
          : typeof body.data?.badge === 'string'
            ? Number(body.data.badge)
            : 1;
    const badgeCount = Number.isFinite(rawBadge) ? Math.max(0, Math.min(99, Math.floor(rawBadge))) : 1;
    const fcmData = sanitizePushData(kind, body.data);
    const collapseTag = buildAndroidCollapseTag(kind, fcmData);

    if (!targetUserId || !message) {
      return jsonResponse({ ok: false, error: 'targetUserId と message は必須です。' }, 400);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const fcmSaRaw = Deno.env.get('FCM_SERVICE_ACCOUNT_JSON') ?? '';
    const fcmQaSaRaw = Deno.env.get('FCM_QA_SERVICE_ACCOUNT_JSON') ?? '';
    const fcmServerKey = Deno.env.get('FCM_SERVER_KEY') ?? '';
    const serviceAccounts = parseServiceAccounts([fcmSaRaw, fcmQaSaRaw]);
    const apnsConfig = readApnsConfigFromEnv();

    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
    let tokens: Array<{
      platform: string;
      token: string;
      asiato_enabled?: boolean;
      first_period_enabled?: boolean;
      dm_enabled?: boolean;
      academic_notice_enabled?: boolean;
      convenience_push_prefs?: Record<string, unknown> | null;
    }> | null = null;
    let tokenError: { code?: string; message?: string } | null = null;

    const fullTokenRes = await admin
      .from('push_tokens')
      .select('platform, token, asiato_enabled, first_period_enabled, dm_enabled, academic_notice_enabled, convenience_push_prefs')
      .eq('user_id', targetUserId);
    if (
      fullTokenRes.error &&
      (String(fullTokenRes.error.code || '') === '42703' ||
        String(fullTokenRes.error.code || '') === 'PGRST204' ||
        /convenience_push_prefs/i.test(String(fullTokenRes.error.message || '')))
    ) {
      const legacyTokenRes = await admin
        .from('push_tokens')
        .select('platform, token, asiato_enabled, first_period_enabled, dm_enabled, academic_notice_enabled')
        .eq('user_id', targetUserId);
      tokens = legacyTokenRes.data as typeof tokens;
      tokenError = legacyTokenRes.error;
    } else {
      tokens = fullTokenRes.data as typeof tokens;
      tokenError = fullTokenRes.error;
    }

    if (tokenError) {
      logStructured('error', 'push_token_lookup_failed', {
        requestType: 'push_registration', errorCode: tokenError.code ?? 'TOKEN_LOOKUP_FAILED', count: 1,
      });
      return jsonResponse({ ok: false, error: 'PUSH_TOKEN_LOOKUP_FAILED' }, 503);
    }

    const isConvenienceKind =
      kind === 'cafeteria_notice' ||
      kind === 'calendar_notice' ||
      kind === 'shuttle_notice' ||
      kind === 'campus_life_notice';

    let userAppConveniencePrefs: Record<string, unknown> | null = null;
    if (isConvenienceKind && (tokens ?? []).some((row) => !row.convenience_push_prefs)) {
      const { data: userPrefRow } = await admin
        .from('users')
        .select('app_prefs, push_enabled')
        .eq('id', targetUserId)
        .maybeSingle();
      if (userPrefRow?.push_enabled === false) {
        return jsonResponse({ ok: true, sent: 0, skipped: true }, 200);
      }
      const rawAppPrefs = userPrefRow?.app_prefs as Record<string, unknown> | null | undefined;
      if (rawAppPrefs?.convenienceNoticePush && typeof rawAppPrefs.convenienceNoticePush === 'object') {
        userAppConveniencePrefs = rawAppPrefs.convenienceNoticePush as Record<string, unknown>;
      }
    }

    const isConvenienceCategoryEnabled = (
      rowPrefs: Record<string, unknown> | null | undefined,
      targetKind: PushKind
    ): boolean => {
      const prefs = rowPrefs ?? userAppConveniencePrefs;
      if (!prefs || typeof prefs !== 'object') return true;
      if (targetKind === 'cafeteria_notice') return prefs.cafeteria !== false;
      if (targetKind === 'calendar_notice') {
        return prefs.academicCalendar !== false && prefs.academic_calendar !== false;
      }
      if (targetKind === 'shuttle_notice') return prefs.shuttle !== false;
      if (targetKind === 'campus_life_notice') {
        return prefs.campusLife !== false && prefs.campus_life !== false;
      }
      return true;
    };

    const eligible = (tokens ?? []).filter((row) => {
      if (kind === 'first_period') return Boolean(row.first_period_enabled);
      if (kind === 'academic_notice' || kind === 'cancel_notice') {
        return row.academic_notice_enabled !== false;
      }
      if (isConvenienceKind) {
        return row.dm_enabled !== false && isConvenienceCategoryEnabled(row.convenience_push_prefs, kind);
      }
      if (
        kind === 'dm' ||
        kind === 'koma_dm' ||
        kind === 'group_chat' ||
        kind === 'group_join' ||
        kind === 'group_approved' ||
        kind === 'group_event' ||
        kind === 'talk_request' ||
        kind === 'koma_match' ||
        kind === 'post_comment' ||
        kind === 'feed_comment' ||
        kind === 'post_like'
      ) {
        return row.dm_enabled !== false;
      }
      return true;
    });

    if (eligible.length === 0) {
      return jsonResponse({ ok: true, sent: 0, skipped: true }, 200);
    }

    let sent = 0;
    let mode: 'fcm_v1' | 'apns_direct' | 'fcm_v1+apns_direct' | 'fcm_legacy' | 'unconfigured' = 'unconfigured';
    const errors: string[] = [];

    // Split raw 64-hex iOS APNs device tokens from FCM registration tokens so iOS APNs tokens are NEVER
    // rejected by FCM HTTP v1 (HTTP 400 INVALID_ARGUMENT) and erroneously pruned from push_tokens.
    const apnsTargets = eligible.filter(
      (item) => item.platform === 'ios' && isRawApnsDeviceToken(item.token)
    );
    const fcmTargets = eligible.filter(
      (item) => !(item.platform === 'ios' && isRawApnsDeviceToken(item.token))
    );

    if (apnsTargets.length > 0) {
      if (apnsConfig) {
        mode = 'apns_direct';
        const apnsResults = await Promise.allSettled(
          apnsTargets.map(async (item) => {
            const res = await sendApnsDirectPush({
              cfg: apnsConfig,
              deviceToken: item.token.trim(),
              title,
              message,
              badgeCount,
              collapseTag,
              data: fcmData,
            });
            if (res.ok) {
              sent += 1;
              return;
            }
            errors.push(`ios:APNS:${res.status}:${res.reason}`);
            if (res.shouldPrune) {
              await admin
                .from('push_tokens')
                .delete()
                .eq('user_id', targetUserId)
                .eq('platform', item.platform)
                .eq('token', item.token);
            }
          })
        );
        apnsResults.forEach((result) => {
          if (result.status === 'rejected') errors.push('ios:APNS:NETWORK_ERROR');
        });
      } else {
        // Keep valid iOS APNs tokens intact until APNS_KEY_ID/APNS_TEAM_ID/APNS_PRIVATE_KEY are set.
        errors.push('ios:APNS_UNCONFIGURED');
      }
    }

    if (fcmTargets.length > 0 && serviceAccounts.length > 0) {
      mode = mode === 'apns_direct' ? 'fcm_v1+apns_direct' : 'fcm_v1';
      const accountContexts = await Promise.all(
        serviceAccounts.map(async (sa) => ({
          projectId: sa.project_id,
          accessToken: await getFcmV1AccessToken(sa),
          endpoint: `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`,
        }))
      );

      const results = await Promise.allSettled(
        fcmTargets.map(async (item) => {
          let lastStatus = 0;
          let lastErrCode = '';
          let delivered = false;
          let shouldPrune = false;

          for (let saIdx = 0; saIdx < accountContexts.length; saIdx += 1) {
            const ctx = accountContexts[saIdx];
            const res = await fetch(ctx.endpoint, {
              method: 'POST',
              signal: AbortSignal.timeout(10_000),
              headers: {
                Authorization: `Bearer ${ctx.accessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                message: {
                  token: item.token,
                  notification: { title, body: message },
                  data: fcmData,
                  android: {
                    priority: 'high',
                    ...(collapseTag ? { collapse_key: collapseTag } : {}),
                    notification: {
                      channel_id: 'komanavi_default',
                      icon: 'ic_stat_komanavi',
                      color: '#111111',
                      notification_priority: 'PRIORITY_HIGH',
                      default_sound: true,
                    },
                  },
                  apns: {
                    payload: {
                      aps: {
                        sound: 'default',
                        badge: badgeCount,
                        ...(collapseTag ? { 'thread-id': collapseTag } : {}),
                      },
                    },
                  },
                },
              }),
            });
            if (res.ok) {
              delivered = true;
              sent += 1;
              break;
            }
            const errJson = (await res.json().catch(() => null)) as {
              error?: { status?: string; details?: Array<{ errorCode?: string }> };
            } | null;
            lastStatus = res.status;
            lastErrCode =
              errJson?.error?.details?.find((d) => d?.errorCode)?.errorCode ||
              errJson?.error?.status ||
              String(res.status);

            const isSenderMismatch = lastErrCode === 'SENDER_ID_MISMATCH' || lastStatus === 403;
            if (isSenderMismatch && saIdx < accountContexts.length - 1) {
              continue;
            }
            shouldPrune =
              lastStatus === 404 ||
              lastErrCode === 'UNREGISTERED' ||
              lastErrCode === 'INVALID_ARGUMENT' ||
              isSenderMismatch;
            break;
          }

          if (!delivered && lastStatus > 0) {
            errors.push(`${item.platform}:${lastStatus}:${lastErrCode}`);
            if (shouldPrune) {
              await admin
                .from('push_tokens')
                .delete()
                .eq('user_id', targetUserId)
                .eq('platform', item.platform)
                .eq('token', item.token);
            }
          }
        })
      );
      results.forEach((result, index) => {
        if (result.status === 'rejected') errors.push(`${fcmTargets[index].platform}:NETWORK_ERROR`);
      });
    } else if (fcmTargets.length > 0 && fcmServerKey) {
      mode = mode === 'apns_direct' ? 'fcm_v1+apns_direct' : 'fcm_legacy';
      const results = await Promise.allSettled(
        fcmTargets.map(async (item) => {
          const res = await fetch('https://fcm.googleapis.com/fcm/send', {
            method: 'POST',
            signal: AbortSignal.timeout(10_000),
            headers: {
              Authorization: `key=${fcmServerKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              to: item.token,
              notification: { title, body: message },
              data: fcmData,
            }),
          });
          if (res.ok) {
            sent += 1;
          } else {
            errors.push(`${item.platform}:${res.status}`);
          }
        })
      );
      results.forEach((result, index) => {
        if (result.status === 'rejected') errors.push(`${fcmTargets[index].platform}:NETWORK_ERROR`);
      });
    } else if (mode === 'unconfigured') {
      return jsonResponse({ ok: false, mode, sent, eligible: eligible.length, error: 'PUSH_PROVIDER_UNAVAILABLE', ...(errors.length ? { errors } : {}) }, 503);
    }

    return jsonResponse(
      { ok: true, mode, sent, eligible: eligible.length, ...(errors.length ? { errors } : {}) },
      200
    );
  } catch (err) {
    logStructured('error', 'push_notification_request_failed', {
      requestType: 'push_delivery', errorCode: err instanceof Error ? err.name : 'UNKNOWN_ERROR', count: 1,
    });
    return jsonResponse({ ok: false, error: 'PUSH_DELIVERY_FAILED' }, 500);
  }
});
