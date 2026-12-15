import { chunkKeysForDelete, deleteR2ObjectsViaS3 } from './r2Presign.ts';
import type { BucketKind, MediaApiEnv, MediaAssetRow, MediaPurgeQueueRow } from './types.ts';

export interface CleanupStoreAdapter {
  listOrphanAndDeletedAssets(cutoffIso: string, limit: number): Promise<MediaAssetRow[]>;
  listExpiredChatAssets?(chatCutoffIso: string, limit: number): Promise<MediaAssetRow[]>;
  markAssetsPurged(ids: string[]): Promise<void>;
  listQueuedAccountPurges?(limit: number): Promise<MediaPurgeQueueRow[]>;
  deleteQueuedAccountPurges?(ids: string[]): Promise<void>;
  purgeExpiredServerMessages?(retentionDays: number): Promise<number>;
}

export interface CleanupSummary {
  scanned: number;
  purgedIds: number;
  queuedPurgedIds: number;
  expiredChatAssetsPurged?: number;
  expiredMessagesPurged?: number;
  publicKeysDeleted: number;
  privateKeysDeleted: number;
  batches: number;
  storageObjectsDeleted: number;
  processedCount: number;
  successCount: number;
  failureCount: number;
  maxWaitMs: number;
  lastSuccessAt: string;
}

export const DEFAULT_CHAT_MEDIA_TTL_DAYS = 30;

/**
 * Scheduled cleanup handler (KakaoTalk-style TTL + orphan/account deletion purge):
 * 1) Finds `media_assets` where `(status = 'pending' AND created_at < now() - 24h) OR status = 'deleted'`
 *    AND expired `chat_private` assets older than `CHAT_MEDIA_TTL_DAYS` (default 30d)
 *    AND queued entries from `media_purge_queue` (enqueued during user account deletion)
 * 2) Groups object_key + thumb_key by bucket (`public` -> R2_MEDIA, `chat_private` -> R2_CHAT_PRIVATE)
 * 3) Deletes objects in batches up to 1,000 keys (native R2 binding or S3 DeleteObjects API)
 * 4) Marks `media_assets` rows `'purged'`, deletes completed queue rows, and trims expired server chat messages
 */
export async function runWeeklyMediaCleanup(
  env: MediaApiEnv,
  store: CleanupStoreAdapter,
  options?: { nowMs?: number; batchLimit?: number; fetcher?: typeof fetch }
): Promise<CleanupSummary> {
  const nowMs = options?.nowMs ?? Date.now();
  const batchLimit = options?.batchLimit ?? 1000;
  const parsedChatTtl = Number(env.CHAT_MEDIA_TTL_DAYS ?? DEFAULT_CHAT_MEDIA_TTL_DAYS);
  const chatTtlDays = Number.isFinite(parsedChatTtl) ? Math.max(7, Math.floor(parsedChatTtl)) : DEFAULT_CHAT_MEDIA_TTL_DAYS;
  const cutoffIso = new Date(nowMs - 24 * 3_600_000).toISOString();
  const chatCutoffIso = new Date(nowMs - chatTtlDays * 24 * 3_600_000).toISOString();
  const [orphanRows, expiredChatRows, queuedRows] = await Promise.all([
    store.listOrphanAndDeletedAssets(cutoffIso, batchLimit),
    store.listExpiredChatAssets ? store.listExpiredChatAssets(chatCutoffIso, batchLimit) : Promise.resolve([]),
    store.listQueuedAccountPurges ? store.listQueuedAccountPurges(batchLimit) : Promise.resolve([]),
  ]);
  const expiredChatIdSet = new Set(expiredChatRows.map((r) => r.id));
  const rowById = new Map<string, MediaAssetRow>();
  for (const r of orphanRows) rowById.set(r.id, r);
  for (const r of expiredChatRows) rowById.set(r.id, r);
  const rows = Array.from(rowById.values());
  const createdAtValues = [...rows, ...queuedRows]
    .map((row) => Date.parse(row.created_at))
    .filter((value) => Number.isFinite(value));
  const maxWaitMs = createdAtValues.length > 0
    ? Math.max(0, nowMs - Math.min(...createdAtValues))
    : 0;
  const lastSuccessAt = new Date(nowMs).toISOString();

  let expiredMessagesPurged = 0;
  if (store.purgeExpiredServerMessages) {
    try {
      expiredMessagesPurged = await store.purgeExpiredServerMessages(chatTtlDays);
    } catch {
      expiredMessagesPurged = 0;
    }
  }

  if (rows.length === 0 && queuedRows.length === 0) {
    const emptySummary = {
      scanned: 0,
      purgedIds: 0,
      queuedPurgedIds: 0,
      expiredChatAssetsPurged: 0,
      expiredMessagesPurged,
      publicKeysDeleted: 0,
      privateKeysDeleted: 0,
      batches: 0,
      storageObjectsDeleted: 0,
      processedCount: 0,
      successCount: 0,
      failureCount: 0,
      maxWaitMs: 0,
      lastSuccessAt,
    };
    console.info(JSON.stringify({ event: 'media_cleanup_complete', ...emptySummary }));
    return emptySummary;
  }

  let batches = 0;
  let publicKeysDeleted = 0;
  let privateKeysDeleted = 0;
  let storageObjectsDeleted = 0;
  let successCount = 0;
  const deletedKeys: Record<BucketKind, Set<string>> = { public: new Set(), chat_private: new Set() };
  const storageCompleted = new Set<string>();
  try {
  const keysByBucket: Record<BucketKind, string[]> = {
    public: [],
    chat_private: [],
  };
  for (const row of rows) {
    const target = row.bucket_kind === 'chat_private' ? keysByBucket.chat_private : keysByBucket.public;
    if (row.object_key) target.push(row.object_key);
    if (row.thumb_key) target.push(row.thumb_key);
  }
  for (const qRow of queuedRows) {
    if (qRow.storage_bucket) continue;
    const target = qRow.bucket_type === 'chat_private' ? keysByBucket.chat_private : keysByBucket.public;
    if (qRow.object_key) target.push(qRow.object_key);
    if (qRow.thumb_key) target.push(qRow.thumb_key);
  }

  const storageRows = queuedRows.filter((row) => row.storage_bucket);
  for (const row of storageRows) {
    const keys = [row.object_key, row.thumb_key].filter((key): key is string => Boolean(key));
    if (keys.length === 0) continue;
    const response = await (options?.fetcher ?? fetch)(
      `${env.SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/${encodeURIComponent(row.storage_bucket!)}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ prefixes: keys }),
      }
    );
    if (!response.ok) throw new Error(`STORAGE_PURGE_FAILED:${response.status}`);
    storageObjectsDeleted += keys.length;
    storageCompleted.add(row.id);
    batches += 1;
  }

  // Delete public media keys (R2_BUCKET_MEDIA)
  const publicChunks = chunkKeysForDelete(keysByBucket.public, 1000);
  for (const chunk of publicChunks) {
    if (env.R2_MEDIA) {
      await env.R2_MEDIA.delete(chunk);
      chunk.forEach((key) => deletedKeys.public.add(key));
    } else {
      const result = await deleteR2ObjectsViaS3({
        accountId: env.R2_ACCOUNT_ID,
        accessKeyId: env.R2_ACCESS_KEY_ID,
        secretAccessKey: env.R2_SECRET_ACCESS_KEY,
        bucket: env.R2_BUCKET_MEDIA,
        keys: chunk,
        fetcher: options?.fetcher,
      });
      result.deletedKeys.forEach((key) => deletedKeys.public.add(key));
    }
    batches += 1;
    publicKeysDeleted = deletedKeys.public.size;
  }

  // Delete private chat keys (R2_BUCKET_CHAT_PRIVATE)
  const privateChunks = chunkKeysForDelete(keysByBucket.chat_private, 1000);
  for (const chunk of privateChunks) {
    if (env.R2_CHAT_PRIVATE) {
      await env.R2_CHAT_PRIVATE.delete(chunk);
      chunk.forEach((key) => deletedKeys.chat_private.add(key));
    } else {
      const result = await deleteR2ObjectsViaS3({
        accountId: env.R2_ACCOUNT_ID,
        accessKeyId: env.R2_ACCESS_KEY_ID,
        secretAccessKey: env.R2_SECRET_ACCESS_KEY,
        bucket: env.R2_BUCKET_CHAT_PRIVATE,
        keys: chunk,
        fetcher: options?.fetcher,
      });
      result.deletedKeys.forEach((key) => deletedKeys.chat_private.add(key));
    }
    batches += 1;
    privateKeysDeleted = deletedKeys.chat_private.size;
  }

  const complete = (kind: BucketKind, main: string, thumb: string | null) =>
    (!main || deletedKeys[kind].has(main)) && (!thumb || deletedKeys[kind].has(thumb));
  const ids = rows.filter((r) => complete(r.bucket_kind, r.object_key, r.thumb_key)).map((r) => r.id);
  if (ids.length > 0) {
    await store.markAssetsPurged(ids);
    successCount += ids.length;
  }
  const queuedIds = queuedRows.filter((r) => r.storage_bucket ? storageCompleted.has(r.id) :
    complete(r.bucket_type, r.object_key, r.thumb_key)).map((r) => r.id);
  if (queuedIds.length > 0 && store.deleteQueuedAccountPurges) {
    await store.deleteQueuedAccountPurges(queuedIds);
    successCount += queuedIds.length;
  }
  const summary = {
    scanned: rows.length + queuedRows.length,
    purgedIds: ids.length,
    queuedPurgedIds: queuedIds.length,
    expiredChatAssetsPurged: ids.filter((id) => expiredChatIdSet.has(id)).length,
    expiredMessagesPurged,
    publicKeysDeleted,
    privateKeysDeleted,
    batches,
    storageObjectsDeleted,
    processedCount: rows.length + queuedRows.length,
    successCount,
    failureCount: rows.length + queuedRows.length - successCount,
    maxWaitMs,
    lastSuccessAt,
  };
  console.info(JSON.stringify({ event: 'media_cleanup_complete', ...summary }));
  return summary;
  } catch {
    const failureCount = Math.max(1, rows.length + queuedRows.length - successCount);
    console.error(JSON.stringify({
      event: 'media_cleanup_failed',
      scanned: rows.length + queuedRows.length,
      processedCount: rows.length + queuedRows.length,
      successCount,
      maxWaitMs,
      failureCount,
      lastSuccessAt: null,
    }));
    throw Object.assign(new Error('MEDIA_PURGE_BATCH_FAILED'), {
      scanned: rows.length + queuedRows.length, processedCount: rows.length + queuedRows.length,
      successCount, maxWaitMs, failureCount,
    });
  }
}
