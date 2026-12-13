/**
 * Phase A5: Amazon SES Bounce & Complaint Suppression Webhook (AWS SNS -> Edge Worker)
 *
 * - Protects Amazon SES sender reputation & prevents wasted OTP emails to invalid/complained mailboxes.
 * - Validates SNS message type (`SubscriptionConfirmation` / `Notification`) and optional TopicArn allowlist.
 * - Extracts Permanent Bounces & Complaints, normalizes & hashes email addresses (SHA-256) for privacy,
 *   and records them in `public.email_suppressions`.
 */

import { X509Certificate, verify } from 'node:crypto';
import { Buffer } from 'node:buffer';

export function isSnsUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      /^sns\.[a-z0-9-]+\.amazonaws\.com$/.test(url.hostname);
  } catch { return false; }
}

export function snsStringToSign(envelope: Record<string, unknown>): string {
  const fields = envelope.Type === 'Notification'
    ? ['Message', 'MessageId', ...(envelope.Subject !== undefined ? ['Subject'] : []), 'Timestamp', 'TopicArn', 'Type']
    : ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type'];
  return fields.map((field) => {
    if (typeof envelope[field] !== 'string' || !envelope[field]) throw new Error('SNS_FIELD_MISSING');
    return `${field}\n${envelope[field]}\n`;
  }).join('');
}

export async function verifySnsSignature(envelope: Record<string, unknown>, fetcher: typeof fetch = fetch): Promise<boolean> {
  try {
    const certUrl = String(envelope.SigningCertURL ?? '');
    if (!isSnsUrl(certUrl) || !/^\/SimpleNotificationService-[a-zA-Z0-9_-]+\.pem$/.test(new URL(certUrl).pathname) ||
      new URL(certUrl).search || new URL(certUrl).hash) return false;
    const version = envelope.SignatureVersion;
    if (version !== '1' && version !== '2') return false;
    if (typeof envelope.Signature !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(envelope.Signature)) return false;
    const canonical = snsStringToSign(envelope);
    // HTTPS to an exact SNS endpoint authenticates the source of the certificate. No redirects.
    const response = await fetcher(certUrl, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!response.ok || !response.body) return false;
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > 32_768) { await reader.cancel(); return false; }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const cert = new X509Certificate(Buffer.concat(chunks));
    const now = Date.now();
    if (now < Date.parse(cert.validFrom) || now > Date.parse(cert.validTo) || cert.publicKey.asymmetricKeyType !== 'rsa') return false;
    return verify(version === '2' ? 'RSA-SHA256' : 'RSA-SHA1', Buffer.from(canonical), cert.publicKey, Buffer.from(envelope.Signature, 'base64'));
  } catch { return false; }
}

function safeClassification(value: string): string {
  return new Set(['General', 'NoEmail', 'Suppressed', 'OnAccountSuppressionList', 'abuse', 'auth-failure', 'fraud', 'not-spam', 'other', 'virus']).has(value)
    ? value : 'other';
}

export interface SesSuppressionEntry {
  emailNormalized: string;
  emailSha256: string;
  reason: 'hard_bounce' | 'complaint';
  subType: string;
  diagnosticCode: string | null;
  sesMessageId: string | null;
  occurredAt: string;
}

export interface ParsedSesWebhookResult {
  ok: true;
  kind: 'subscription_confirmation' | 'notification' | 'ignored';
  subscribeUrl?: string;
  suppressions: SesSuppressionEntry[];
}

export interface ParsedSesWebhookError {
  ok: false;
  status: number;
  error: string;
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function parseSesSnsWebhookPayload(
  rawBody: string,
  allowedTopicArn?: string,
  fetcher: typeof fetch = fetch
): Promise<ParsedSesWebhookResult | ParsedSesWebhookError> {
  let envelope: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: 'INVALID_JSON' };
    }
    envelope = parsed as Record<string, unknown>;
  } catch {
    return { ok: false, status: 400, error: 'INVALID_JSON' };
  }

  const msgType = String(envelope.Type ?? '');
  const topicArn = String(envelope.TopicArn ?? '');

  if (!allowedTopicArn?.trim()) return { ok: false, status: 503, error: 'SNS_TOPIC_NOT_CONFIGURED' };
  if (topicArn !== allowedTopicArn.trim()) {
    return { ok: false, status: 403, error: 'TOPIC_ARN_MISMATCH' };
  }

  if (!['Notification', 'SubscriptionConfirmation', 'UnsubscribeConfirmation'].includes(msgType) ||
    !(await verifySnsSignature(envelope, fetcher))) {
    return { ok: false, status: 403, error: 'SNS_SIGNATURE_INVALID' };
  }
  if (msgType === 'SubscriptionConfirmation') {
    const subscribeUrl = String(envelope.SubscribeURL ?? '');
    if (!isSnsUrl(subscribeUrl)) {
      return { ok: false, status: 400, error: 'INVALID_SUBSCRIBE_URL' };
    }
    return { ok: true, kind: 'subscription_confirmation', subscribeUrl, suppressions: [] };
  }

  if (msgType !== 'Notification') {
    return { ok: true, kind: 'ignored', suppressions: [] };
  }

  let sesEvent: Record<string, unknown>;
  try {
    const parsedMsg =
      typeof envelope.Message === 'string'
        ? JSON.parse(envelope.Message)
        : (envelope.Message ?? {});
    if (!parsedMsg || typeof parsedMsg !== 'object' || Array.isArray(parsedMsg)) {
      return { ok: false, status: 400, error: 'INVALID_SNS_MESSAGE_JSON' };
    }
    sesEvent = parsedMsg as Record<string, unknown>;
  } catch {
    return { ok: false, status: 400, error: 'INVALID_SNS_MESSAGE_JSON' };
  }

  const notificationType = String(sesEvent.notificationType ?? sesEvent.eventType ?? '');
  const mailObj = (sesEvent.mail ?? {}) as Record<string, unknown>;
  const sesMessageId = typeof mailObj.messageId === 'string' ? mailObj.messageId : null;
  const suppressions: SesSuppressionEntry[] = [];

  if (notificationType === 'Bounce') {
    const bounce = (sesEvent.bounce ?? {}) as Record<string, unknown>;
    const bounceType = String(bounce.bounceType ?? '');
    const bounceSubType = String(bounce.bounceSubType ?? 'General');
    const occurredAt = String(bounce.timestamp ?? new Date().toISOString());

    // Suppress Permanent (hard) bounces immediately; allow transient retries to pass
    if (bounceType === 'Permanent') {
      const recipients = Array.isArray(bounce.bouncedRecipients) ? bounce.bouncedRecipients : [];
      for (const r of recipients) {
        if (!r || typeof r !== 'object') continue;
        const rec = r as Record<string, unknown>;
        const rawEmail = String(rec.emailAddress ?? '').trim().toLowerCase();
        if (!rawEmail || !rawEmail.includes('@')) continue;
        suppressions.push({
          emailNormalized: rawEmail,
          emailSha256: await sha256Hex(rawEmail),
          reason: 'hard_bounce',
          subType: safeClassification(bounceSubType),
          diagnosticCode: typeof rec.status === 'string' && /^[245]\.\d{1,3}\.\d{1,3}$/.test(rec.status) ? rec.status : null,
          sesMessageId,
          occurredAt,
        });
      }
    }
  } else if (notificationType === 'Complaint') {
    const complaint = (sesEvent.complaint ?? {}) as Record<string, unknown>;
    const subType = String(complaint.complaintFeedbackType ?? 'abuse');
    const occurredAt = String(complaint.timestamp ?? new Date().toISOString());
    const recipients = Array.isArray(complaint.complainedRecipients) ? complaint.complainedRecipients : [];
    for (const r of recipients) {
      if (!r || typeof r !== 'object') continue;
      const rec = r as Record<string, unknown>;
      const rawEmail = String(rec.emailAddress ?? '').trim().toLowerCase();
      if (!rawEmail || !rawEmail.includes('@')) continue;
      suppressions.push({
        emailNormalized: rawEmail,
        emailSha256: await sha256Hex(rawEmail),
        reason: 'complaint',
        subType: safeClassification(subType),
        diagnosticCode: null,
        sesMessageId,
        occurredAt,
      });
    }
  }

  return { ok: true, kind: 'notification', suppressions };
}

export async function recordSesSuppressionsToSupabase(params: {
  supabaseUrl: string;
  serviceRoleKey: string;
  entries: SesSuppressionEntry[];
  fetchImpl?: typeof fetch;
}): Promise<number> {
  if (params.entries.length === 0) return 0;
  const doFetch = params.fetchImpl ?? fetch;
  const rows = params.entries.map((e) => ({
    email_sha256: e.emailSha256,
    reason: e.reason,
    sub_type: e.subType,
    diagnostic_code: e.diagnosticCode,
    ses_message_id: e.sesMessageId,
    suppressed_at: e.occurredAt,
  }));

  const resp = await doFetch(
    `${params.supabaseUrl.replace(/\/+$/, '')}/rest/v1/email_suppressions?on_conflict=email_sha256`,
    {
      method: 'POST',
      headers: {
        apikey: params.serviceRoleKey,
        Authorization: `Bearer ${params.serviceRoleKey}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(rows),
    }
  );
  if (!resp.ok) {
    throw new Error(`SUPABASE_SUPPRESSION_UPSERT_FAILED_${resp.status}`);
  }
  return rows.length;
}
