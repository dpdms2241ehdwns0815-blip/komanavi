import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';

export interface InAppNotificationDraft {
  user_id: string;
  kind: string;
  title: string;
  body: string;
  target_tab: number;
  source_ref: string;
  /** Optional metadata forwarded to push `data` payload (not stored as DB column). */
  extra_data?: Record<string, string>;
}

export type NoticePushKind =
  | 'cancel_notice'
  | 'transit_notice'
  | 'academic_notice'
  | 'cafeteria_notice'
  | 'calendar_notice'
  | 'shuttle_notice'
  | 'campus_life_notice';

export interface NotificationDispatchSummary {
  insertedCount: number;
  pushAttempted: number;
  pushSent: number;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Inserts only genuinely new `in_app_notifications` rows (compatible with partial
 * unique index `(user_id, source_ref) WHERE source_ref IS NOT NULL`) and dispatches
 * native FCM/APNs push notifications via `send-push-notification` for users with
 * registered `push_tokens`.
 */
export async function insertFreshInAppNotificationsAndDispatchPush(params: {
  admin: SupabaseClient;
  supabaseUrl: string;
  serviceRoleKey: string;
  internalCronSecret?: string;
  rows: InAppNotificationDraft[];
  pushKind: NoticePushKind;
}): Promise<NotificationDispatchSummary> {
  const { admin, supabaseUrl, serviceRoleKey, internalCronSecret = '', rows, pushKind } = params;
  if (rows.length === 0) {
    return { insertedCount: 0, pushAttempted: 0, pushSent: 0 };
  }

  // 1. In-memory dedup by (user_id, source_ref)
  const dedupedMap = new Map<string, InAppNotificationDraft>();
  for (const row of rows) {
    if (!row.user_id || !row.source_ref) continue;
    const key = `${row.user_id}::${row.source_ref}`;
    if (!dedupedMap.has(key)) dedupedMap.set(key, row);
  }
  const deduped = Array.from(dedupedMap.values());
  if (deduped.length === 0) {
    return { insertedCount: 0, pushAttempted: 0, pushSent: 0 };
  }

  // 2. Check existing (user_id, source_ref) pairs to avoid partial-index ON CONFLICT errors
  //    and ensure push notifications are sent only once per new notice.
  const uniqueRefs = Array.from(new Set(deduped.map((r) => r.source_ref)));
  const uniqueUserIds = Array.from(new Set(deduped.map((r) => r.user_id)));
  const existingKeys = new Set<string>();

  for (const refChunk of chunkArray(uniqueRefs, 40)) {
    for (const userChunk of chunkArray(uniqueUserIds, 100)) {
      const { data: existingRows } = await admin
        .from('in_app_notifications')
        .select('user_id, source_ref')
        .in('source_ref', refChunk)
        .in('user_id', userChunk);
      for (const ex of existingRows ?? []) {
        if (ex.user_id && ex.source_ref) {
          existingKeys.add(`${ex.user_id}::${ex.source_ref}`);
        }
      }
    }
  }

  const freshRows = deduped.filter((r) => !existingKeys.has(`${r.user_id}::${r.source_ref}`));
  if (freshRows.length === 0) {
    return { insertedCount: 0, pushAttempted: 0, pushSent: 0 };
  }

  // 3. Insert fresh notifications with race-safe duplicate fallback (strip extra_data before DB insert)
  const dbRowFromDraft = (d: InAppNotificationDraft) => ({
    user_id: d.user_id,
    kind: d.kind,
    title: d.title,
    body: d.body,
    target_tab: d.target_tab,
    source_ref: d.source_ref,
  });
  const insertedDrafts: InAppNotificationDraft[] = [];
  for (const chunk of chunkArray(freshRows, 200)) {
    const dbChunk = chunk.map(dbRowFromDraft);
    const { error: insertErr } = await admin.from('in_app_notifications').insert(dbChunk);
    if (!insertErr) {
      insertedDrafts.push(...chunk);
      continue;
    }
    if (insertErr.code === '23505') {
      for (const single of chunk) {
        const { error: singleErr } = await admin.from('in_app_notifications').insert(dbRowFromDraft(single));
        if (!singleErr) insertedDrafts.push(single);
      }
    }
  }

  if (insertedDrafts.length === 0) {
    return { insertedCount: 0, pushAttempted: 0, pushSent: 0 };
  }

  // 4. Filter down to users that actually registered a native push token
  const cleanBaseUrl = supabaseUrl.trim().replace(/\/$/, '');
  const cleanServiceRole = serviceRoleKey.trim();
  const cleanCronSecret = internalCronSecret.trim();
  if (!cleanBaseUrl || (!cleanServiceRole && !cleanCronSecret)) {
    return { insertedCount: insertedDrafts.length, pushAttempted: 0, pushSent: 0 };
  }

  const insertedUserIds = Array.from(new Set(insertedDrafts.map((r) => r.user_id)));
  const tokenUsers = new Set<string>();
  for (const userChunk of chunkArray(insertedUserIds, 100)) {
    const { data: tokenRows } = await admin
      .from('push_tokens')
      .select('user_id')
      .in('user_id', userChunk);
    for (const row of tokenRows ?? []) {
      if (row.user_id) tokenUsers.add(String(row.user_id));
    }
  }

  const pushTargets = insertedDrafts.filter((r) => tokenUsers.has(r.user_id));
  if (pushTargets.length === 0) {
    return { insertedCount: insertedDrafts.length, pushAttempted: 0, pushSent: 0 };
  }

  // 5. Invoke send-push-notification Edge Function in bounded batches
  const endpoint = `${cleanBaseUrl}/functions/v1/send-push-notification`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cleanServiceRole) headers.Authorization = `Bearer ${cleanServiceRole}`;
  if (cleanCronSecret) headers['X-Internal-Secret'] = cleanCronSecret;

  let pushAttempted = 0;
  let pushSent = 0;

  for (const batch of chunkArray(pushTargets, 8)) {
    const settled = await Promise.allSettled(
      batch.map(async (target) => {
        pushAttempted += 1;
        const res = await fetch(endpoint, {
          method: 'POST',
          signal: AbortSignal.timeout(8_000),
          headers,
          body: JSON.stringify({
            targetUserId: target.user_id,
            kind: pushKind,
            title: target.title,
            message: target.body,
            data: {
              type: pushKind,
              targetTab: target.target_tab,
              sourceRef: target.source_ref,
              ...(target.extra_data ?? {}),
            },
          }),
        });
        if (!res.ok) return 0;
        const json = (await res.json().catch(() => null)) as { ok?: boolean; sent?: number } | null;
        return json?.ok ? Number(json.sent ?? 0) : 0;
      })
    );
    for (const item of settled) {
      if (item.status === 'fulfilled') pushSent += item.value;
    }
  }

  return {
    insertedCount: insertedDrafts.length,
    pushAttempted,
    pushSent,
  };
}
