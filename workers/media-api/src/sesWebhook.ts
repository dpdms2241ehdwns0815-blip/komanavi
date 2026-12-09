/**
 * Phase A5: Amazon SES Bounce & Complaint Suppression Webhook (AWS SNS -> Edge Worker)
 *
 * - Protects Amazon SES sender reputation & prevents wasted OTP emails to invalid/complained mailboxes.
 * - Validates SNS message type (`SubscriptionConfirmation` / `Notification`) and optional TopicArn allowlist.
 * - Extracts Permanent Bounces & Complaints, normalizes & hashes email addresses (SHA-256) for privacy,
 *   and records them in `public.email_suppressions`.
 */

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
  allowedTopicArn?: string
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

  if (allowedTopicArn && topicArn !== allowedTopicArn) {
    return { ok: false, status: 403, error: 'TOPIC_ARN_MISMATCH' };
  }

  if (msgType === 'SubscriptionConfirmation') {
    const subscribeUrl = String(envelope.SubscribeURL ?? '');
    if (!subscribeUrl.startsWith('https://sns.')) {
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
          subType: bounceSubType,
          diagnosticCode: typeof rec.diagnosticCode === 'string' ? rec.diagnosticCode.slice(0, 300) : null,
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
        subType,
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
