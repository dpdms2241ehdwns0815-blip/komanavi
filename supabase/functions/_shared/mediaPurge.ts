import { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import { deleteR2PrivateObject, resolveR2BucketConfigFromEnv } from './r2Private.ts';
import { timingSafeEqualStr } from './security.ts';

export interface PurgeTargetItem {
  ownerId?: string | null;
  assetId?: string | null;
  objectKey: string;
  thumbKey?: string | null;
  bucketType: 'public' | 'chat_private';
  storageBucket?: string | null;
}

const KNOWN_STORAGE_BUCKETS = new Set(['avatars', 'post-images', 'komatomo-photos', 'chat-media']);
const KNOWN_R2_PREFIXES = ['board/', 'avatar/', 'course_note/', 'chat/'];

export function extractR2ObjectKeyFromRef(rawRef: string): { bucketType: 'public' | 'chat_private'; objectKey: string } | null {
  const clean = (rawRef ?? '').trim();
  if (!clean) return null;
  if (clean.startsWith('r2chat:')) {
    const key = clean.slice('r2chat:'.length).replace(/^\/+/, '');
    return key ? { bucketType: 'chat_private', objectKey: key } : null;
  }
  if (/^https?:\/\//i.test(clean)) {
    try {
      const parsed = new URL(clean);
      const path = parsed.pathname.replace(/^\/+/, '');
      for (const prefix of KNOWN_R2_PREFIXES) {
        const idx = path.indexOf(prefix);
        if (idx >= 0) {
          const objectKey = path.slice(idx);
          return {
            bucketType: prefix === 'chat/' ? 'chat_private' : 'public',
            objectKey,
          };
        }
      }
      return null;
    } catch {
      return null;
    }
  }
  for (const prefix of KNOWN_R2_PREFIXES) {
    if (clean.startsWith(prefix)) {
      return {
        bucketType: prefix === 'chat/' ? 'chat_private' : 'public',
        objectKey: clean,
      };
    }
  }
  return null;
}

export function extractStorageObjectFromPublicUrl(rawUrl: string): { storageBucket: string; objectKey: string } | null {
  const clean = (rawUrl ?? '').trim();
  if (!/^https?:\/\//i.test(clean)) return null;
  try {
    const parsed = new URL(clean);
    const match = parsed.pathname.match(/\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/);
    if (!match?.[1] || !match[2]) return null;
    const storageBucket = decodeURIComponent(match[1]);
    if (!KNOWN_STORAGE_BUCKETS.has(storageBucket)) return null;
    return {
      storageBucket,
      objectKey: decodeURIComponent(match[2]),
    };
  } catch {
    return null;
  }
}

export function extractMediaTargetsFromStrings(
  refs: Array<string | null | undefined>,
  ownerId?: string | null
): PurgeTargetItem[] {
  const seen = new Set<string>();
  const out: PurgeTargetItem[] = [];
  for (const raw of refs) {
    if (!raw || typeof raw !== 'string') continue;
    const storageHit = extractStorageObjectFromPublicUrl(raw);
    if (storageHit) {
      const dedup = `st:${storageHit.storageBucket}:${storageHit.objectKey}`;
      if (!seen.has(dedup)) {
        seen.add(dedup);
        out.push({
          ownerId: ownerId ?? null,
          objectKey: storageHit.objectKey,
          bucketType: 'public',
          storageBucket: storageHit.storageBucket,
        });
      }
      continue;
    }
    const r2Hit = extractR2ObjectKeyFromRef(raw);
    if (r2Hit) {
      const dedup = `r2:${r2Hit.bucketType}:${r2Hit.objectKey}`;
      if (!seen.has(dedup)) {
        seen.add(dedup);
        out.push({
          ownerId: ownerId ?? null,
          objectKey: r2Hit.objectKey,
          bucketType: r2Hit.bucketType,
        });
      }
    }
  }
  return out;
}

/**
 * Enqueues media objects into `public.media_purge_queue`, marks any owned `media_assets`
 * rows `deleted`, and attempts immediate physical deletion from R2 / Supabase Storage.
 * Any objects that cannot be physically deleted right away remain safely in `media_purge_queue`
 * for `workers/media-api` scheduled cleanup.
 */
export async function enqueueAndPurgeMediaImmediately(
  admin: SupabaseClient,
  targets: PurgeTargetItem[]
): Promise<{ queuedCount: number; purgedCount: number }> {
  const normalized = targets.filter((t) => Boolean(t.objectKey?.trim()));
  if (normalized.length === 0) {
    return { queuedCount: 0, purgedCount: 0 };
  }

  const assetIds = Array.from(
    new Set(normalized.map((t) => t.assetId).filter((id): id is string => typeof id === 'string' && id.trim().length > 0))
  );
  const objectKeys = Array.from(new Set(normalized.filter((t) => !t.storageBucket).map((t) => t.objectKey)));

  if (assetIds.length > 0) {
    await admin
      .from('media_assets')
      .update({ status: 'deleted', updated_at: new Date().toISOString() })
      .in('id', assetIds);
  }
  if (objectKeys.length > 0) {
    await admin
      .from('media_assets')
      .update({ status: 'deleted', updated_at: new Date().toISOString() })
      .in('object_key', objectKeys);
  }

  const queueRows = normalized.map((t) => ({
    owner_id: t.ownerId ?? null,
    object_key: t.objectKey,
    thumb_key: t.thumbKey ?? null,
    bucket_type: t.bucketType,
    ...(t.storageBucket ? { storage_bucket: t.storageBucket } : {}),
  }));

  const { data: insertedQueue } = await admin
    .from('media_purge_queue')
    .insert(queueRows)
    .select('id, object_key, thumb_key, bucket_type, storage_bucket');

  const inserted = (insertedQueue ?? []) as Array<{
    id: string;
    object_key: string;
    thumb_key: string | null;
    bucket_type: 'public' | 'chat_private';
    storage_bucket: string | null;
  }>;

  const completedQueueIds: string[] = [];
  const purgedObjectKeys: string[] = [];

  for (const row of inserted) {
    const keysToDelete = [row.object_key, row.thumb_key].filter((k): k is string => Boolean(k && k.trim()));
    if (keysToDelete.length === 0) continue;

    if (row.storage_bucket) {
      try {
        const { error } = await admin.storage.from(row.storage_bucket).remove(keysToDelete);
        if (!error) {
          completedQueueIds.push(row.id);
        }
      } catch {
        // Leave in media_purge_queue for cron retry
      }
      continue;
    }

    const r2Cfg = resolveR2BucketConfigFromEnv(row.bucket_type === 'chat_private' ? 'chat_private' : 'public');
    if (r2Cfg) {
      try {
        const results = await Promise.all(
          keysToDelete.map((objectKey) => deleteR2PrivateObject({ config: r2Cfg, objectKey }))
        );
        if (results.every((r) => r.ok)) {
          completedQueueIds.push(row.id);
          purgedObjectKeys.push(row.object_key);
        }
      } catch {
        // Leave in media_purge_queue for cron retry or worker /media/purge-now
      }
    }
  }

  // Fallback: if direct R2 S3 credentials are hosted only on Cloudflare Worker, trigger Worker /media/purge-now
  const workerBase = (Deno.env.get('MEDIA_API_BASE_URL') ?? '').trim().replace(/\/+$/, '');
  const internalSecret = (Deno.env.get('INTERNAL_CRON_SECRET') ?? '').trim();
  const remainingQueue = inserted.filter((r) => !completedQueueIds.includes(r.id) && !r.storage_bucket);
  if (remainingQueue.length > 0 && workerBase && internalSecret) {
    try {
      const resp = await fetch(`${workerBase}/media/purge-now`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Secret': internalSecret,
        },
        body: JSON.stringify({ queueIds: remainingQueue.map((r) => r.id) }),
        signal: AbortSignal.timeout(8_000),
      });
      if (resp.ok) {
        for (const r of remainingQueue) {
          completedQueueIds.push(r.id);
          purgedObjectKeys.push(r.object_key);
        }
      }
    } catch {
      // Leave in media_purge_queue for scheduled worker cron
    }
  }

  if (completedQueueIds.length > 0) {
    await admin.from('media_purge_queue').delete().in('id', completedQueueIds);
  }
  if (purgedObjectKeys.length > 0) {
    await admin
      .from('media_assets')
      .update({ status: 'purged', updated_at: new Date().toISOString() })
      .in('object_key', purgedObjectKeys);
  }

  return {
    queuedCount: inserted.length || queueRows.length,
    purgedCount: completedQueueIds.length,
  };
}

export function extractBearerOrInternal(req: Request, expectedSecret: string): Promise<boolean> {
  const header = (req.headers.get('x-internal-secret') ?? '').trim();
  return expectedSecret && header ? timingSafeEqualStr(header, expectedSecret) : Promise.resolve(false);
}
