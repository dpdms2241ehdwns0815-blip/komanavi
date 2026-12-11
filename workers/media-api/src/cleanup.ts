import { chunkKeysForDelete, deleteR2ObjectsViaS3 } from './r2Presign.ts';
import type { BucketKind, KomaIdPurgeRow, MediaApiEnv, MediaAssetRow, MediaPurgeQueueRow } from './types.ts';

export interface CleanupStoreAdapter {
  listOrphanAndDeletedAssets(cutoffIso: string, limit: number): Promise<MediaAssetRow[]>;
  markAssetsPurged(ids: string[]): Promise<void>;
  listQueuedAccountPurges?(limit: number): Promise<MediaPurgeQueueRow[]>;
  deleteQueuedAccountPurges?(ids: string[]): Promise<void>;
  listExpiredKomaIdDocs?(cutoffIso: string, limit: number): Promise<KomaIdPurgeRow[]>;
  clearExpiredKomaIdDocPaths?(ids: string[]): Promise<void>;
}

export interface CleanupSummary {
  scanned: number;
  purgedIds: number;
  queuedPurgedIds: number;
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

/**
 * Scheduled cleanup handler:
 * 1) Finds `media_assets` where `(status = 'pending' AND created_at < now() - 24h) OR status = 'deleted'`
 *    AND queued entries from `media_purge_queue` (enqueued during user account deletion)
 * 2) Groups object_key + thumb_key by bucket (`public` -> R2_MEDIA, `chat_private` -> R2_CHAT_PRIVATE)
 * 3) Deletes objects in batches up to 1,000 keys (native R2 binding or S3 DeleteObjects API)
 * 4) Marks `media_assets` rows `'purged'`, deletes completed queue rows, and removes expired ID originals
 */
export async function runWeeklyMediaCleanup(
  env: MediaApiEnv,
  store: CleanupStoreAdapter,
  options?: { nowMs?: number; batchLimit?: number; fetcher?: typeof fetch }
): Promise<CleanupSummary> {
  const nowMs = options?.nowMs ?? Date.now();
  const batchLimit = options?.batchLimit ?? 1000;
  const cutoffIso = new Date(nowMs - 24 * 3_600_000).toISOString();
  const [rows, queuedRows, expiredIdRows] = await Promise.all([
    store.listOrphanAndDeletedAssets(cutoffIso, batchLimit),
    store.listQueuedAccountPurges ? store.listQueuedAccountPurges(batchLimit) : Promise.resolve([]),
    store.listExpiredKomaIdDocs ? store.listExpiredKomaIdDocs(new Date(nowMs).toISOString(), batchLimit) : Promise.resolve([]),
  ]);
  const createdAtValues = [...rows, ...queuedRows]
    .map((row) => Date.parse(row.created_at))
    .concat(expiredIdRows.map((row) => Date.parse(row.storage_expires_at)))
    .filter((value) => Number.isFinite(value));
  const maxWaitMs = createdAtValues.length > 0
    ? Math.max(0, nowMs - Math.min(...createdAtValues))
    : 0;
  const lastSuccessAt = new Date(nowMs).toISOString();

  if (rows.length === 0 && queuedRows.length === 0 && expiredIdRows.length === 0) {
    return {
      scanned: 0,
      purgedIds: 0,
      queuedPurgedIds: 0,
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
  }

  let batches = 0;
  let publicKeysDeleted = 0;
  let privateKeysDeleted = 0;
  let storageObjectsDeleted = 0;
  let successCount = 0;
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
    batches += 1;
  }

  for (const row of expiredIdRows) {
    const response = await (options?.fetcher ?? fetch)(
      `${env.SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/koma-id-verify`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ prefixes: [row.storage_path] }),
      }
    );
    if (!response.ok) throw new Error(`ID_DOCUMENT_PURGE_FAILED:${response.status}`);
    storageObjectsDeleted += 1;
    batches += 1;
  }

  // Delete public media keys (R2_BUCKET_MEDIA)
  const publicChunks = chunkKeysForDelete(keysByBucket.public, 1000);
  for (const chunk of publicChunks) {
    if (env.R2_MEDIA) {
      await env.R2_MEDIA.delete(chunk);
    } else {
      await deleteR2ObjectsViaS3({
        accountId: env.R2_ACCOUNT_ID,
        accessKeyId: env.R2_ACCESS_KEY_ID,
        secretAccessKey: env.R2_SECRET_ACCESS_KEY,
        bucket: env.R2_BUCKET_MEDIA,
        keys: chunk,
        fetcher: options?.fetcher,
      });
    }
    batches += 1;
    publicKeysDeleted += chunk.length;
  }

  // Delete private chat keys (R2_BUCKET_CHAT_PRIVATE)
  const privateChunks = chunkKeysForDelete(keysByBucket.chat_private, 1000);
  for (const chunk of privateChunks) {
    if (env.R2_CHAT_PRIVATE) {
      await env.R2_CHAT_PRIVATE.delete(chunk);
    } else {
      await deleteR2ObjectsViaS3({
        accountId: env.R2_ACCOUNT_ID,
        accessKeyId: env.R2_ACCESS_KEY_ID,
        secretAccessKey: env.R2_SECRET_ACCESS_KEY,
        bucket: env.R2_BUCKET_CHAT_PRIVATE,
        keys: chunk,
        fetcher: options?.fetcher,
      });
    }
    batches += 1;
    privateKeysDeleted += chunk.length;
  }

  const ids = rows.map((r) => r.id);
  if (ids.length > 0) {
    await store.markAssetsPurged(ids);
    successCount += ids.length;
  }
  const queuedIds = queuedRows.map((r) => r.id);
  if (queuedIds.length > 0 && store.deleteQueuedAccountPurges) {
    await store.deleteQueuedAccountPurges(queuedIds);
    successCount += queuedIds.length;
  }
  const expiredIdIds = expiredIdRows.map((row) => row.id);
  if (expiredIdIds.length > 0) {
    if (!store.clearExpiredKomaIdDocPaths) throw new Error('ID_DOCUMENT_STORE_UPDATE_UNAVAILABLE');
    await store.clearExpiredKomaIdDocPaths(expiredIdIds);
    successCount += expiredIdIds.length;
  }

  return {
    scanned: rows.length + queuedRows.length + expiredIdRows.length,
    purgedIds: ids.length,
    queuedPurgedIds: queuedIds.length,
    publicKeysDeleted,
    privateKeysDeleted,
    batches,
    storageObjectsDeleted,
    processedCount: rows.length + queuedRows.length + expiredIdRows.length,
    successCount,
    failureCount: 0,
    maxWaitMs,
    lastSuccessAt,
  };
  } catch {
    throw Object.assign(new Error('MEDIA_PURGE_BATCH_FAILED'), {
      scanned: rows.length + queuedRows.length + expiredIdRows.length,
      processedCount: rows.length + queuedRows.length + expiredIdRows.length,
      successCount,
      maxWaitMs,
      failureCount: Math.max(1, rows.length + queuedRows.length + expiredIdRows.length - successCount),
    });
  }
}
