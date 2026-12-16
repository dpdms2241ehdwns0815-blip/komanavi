/**
 * KomaNavi Hybrid Media Edge Worker (`workers/media-api`)
 *
 * Security & Architecture (Phase A1):
 * 1) Supabase JWKS (ECC P-256 / ES256) in-memory cached verification (`exp`, `iss`, `aud`, `sub`)
 * 2) 4-Layer Upload Gate:
 *    - Per-user rate limit: 30/hr, 100/day -> HTTP 429
 *    - Strict byte caps & mode policy:
 *        avatar <= 122,880 B (hd -> HTTP 400)
 *        standard <= 204,800 B, hd <= 512,000 B, thumb <= 40,960 B (avatar thumb <= 25,600 B)
 *    - AWS SigV4 Presigned PUT (60s expiry) binding `Content-Length` & `Content-Type`
 *    - Hybrid bucket isolation:
 *        public (`R2_BUCKET_MEDIA`): avatar/{uid}/{uuid}.webp, board/{yyyy-mm}/{uuid}.webp, course_note/{yyyy-mm}/{uuid}.webp
 *        private (`R2_BUCKET_CHAT_PRIVATE`): chat/{thread_id}/{uid}/{uuid}-{rand16}.webp
 *        `GET /media/chat/{key}` verifies JWT + thread participant (`chat_members`/`komatomo_threads`/`campus_group_members`),
 *        streaming with `Cache-Control: private, no-store`
 * 3) Strictly NEVER accesses `R2_BUCKET_RAW` (`komanavi-raw-syllabi`)
 * 4) Weekly Cron Trigger purges orphan `pending > 24h` & `deleted` assets in batches up to 1,000
 */

import { runWeeklyMediaCleanup, type CleanupStoreAdapter } from './cleanup.ts';
import { verifySupabaseJwt } from './jwks.ts';
import { createR2PresignedPutUrl } from './r2Presign.ts';
import { UserUploadRateLimiter } from './rateLimit.ts';
import { detectImageMime, validateUploadedObject } from './uploadValidation.ts';
import { parseSesSnsWebhookPayload, recordSesSuppressionsToSupabase } from './sesWebhook.ts';
import type {
  BucketKind,
  MediaApiEnv,
  MediaAssetRow,
  MediaPurgeQueueRow,
  MediaPurpose,
  MediaQualityMode,
  PresignRequestBody,
} from './types.ts';

export const STRICT_BYTE_CAPS = {
  avatar: 122_880, // 120 KB
  standard: 409_600, // 400 KB
  hd: 1_572_864, // 1.5 MB
  thumbAvatar: 25_600, // 25 KB
  thumbDefault: 98_304, // 96 KB (640px Retina thumb)
} as const;

export const GUEST_BOARD_UPLOAD_CAPS = {
  mainBytes: 163_840, // 160 KB strict cap for unauthenticated guests
  thumbBytes: 32_768, // 32 KB strict thumb cap
  maxPerHour: 4,
  maxPerDay: 8,
  maxIpPerHour: 8,
} as const;

const GUEST_DEVICE_ID_RE = /^[A-Za-z0-9._:-]{16,128}$/;
const GUEST_ALLOWED_MIMES = new Set(['image/webp', 'image/jpeg', 'image/png']);

async function sha256HexWorker(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function timingSafeSecretMatch(a: string, b: string): Promise<boolean> {
  if (!a || !b) return false;
  const [da, db] = await Promise.all([sha256HexWorker(a), sha256HexWorker(b)]);
  let diff = 0;
  for (let i = 0; i < da.length; i++) {
    diff |= da.charCodeAt(i) ^ db.charCodeAt(i);
  }
  return diff === 0;
}

function encodeBytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function shouldModerationScanPurpose(purpose: MediaPurpose, threadId?: string): boolean {
  if (purpose !== 'chat') return true;
  // Strictly exclude 1:1 personal DMs; only scan 3+ group open chats (`group_<id>`)
  return typeof threadId === 'string' && threadId.startsWith('group_');
}

async function runEdgeNsfwImageCheck(params: {
  env: MediaApiEnv;
  fetcher: typeof fetch;
  purpose: MediaPurpose;
  threadId?: string;
  assetId?: string;
  bucketKind: BucketKind;
  objectKey: string;
  thumbKey?: string | null;
  ownerId?: string | null;
  imageBytes: Uint8Array;
  contentType: string;
}): Promise<{ checked: boolean; isNsfw: boolean; error?: string }> {
  const secret = (params.env.INTERNAL_CRON_SECRET ?? '').trim();
  const explicitUrl = (params.env.MODERATE_IMAGE_URL ?? '').trim();
  if (!secret && !explicitUrl) {
    return { checked: false, isNsfw: false };
  }
  if (!shouldModerationScanPurpose(params.purpose, params.threadId)) {
    return { checked: false, isNsfw: false };
  }
  const baseUrl = (params.env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const endpoint = explicitUrl || (baseUrl ? `${baseUrl}/functions/v1/moderate-image` : '');
  if (!endpoint) return { checked: false, isNsfw: false };

  try {
    const resp = await params.fetcher(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(secret ? { 'X-Internal-Secret': secret } : {}),
        ...(params.env.SUPABASE_SERVICE_ROLE_KEY
          ? { Authorization: `Bearer ${params.env.SUPABASE_SERVICE_ROLE_KEY}` }
          : {}),
      },
      body: JSON.stringify({
        purpose: params.purpose,
        threadId: params.threadId,
        assetId: params.assetId,
        bucketKind: params.bucketKind,
        objectKey: params.objectKey,
        thumbKey: params.thumbKey ?? undefined,
        ownerId: params.ownerId ?? undefined,
        mimeType: params.contentType,
        imageBase64: encodeBytesToBase64(params.imageBytes),
      }),
    });
    const json = (await resp.json().catch(() => ({}))) as { is_nsfw?: boolean; error?: string };
    if (resp.status === 422 || json.is_nsfw === true) {
      return {
        checked: true,
        isNsfw: true,
        error: json.error || '不適切な画像（性的・露骨な表現）が検出されたためアップロードできません。',
      };
    }
    return { checked: resp.ok, isNsfw: false };
  } catch {
    return { checked: false, isNsfw: false };
  }
}

const VALID_PURPOSES = new Set<MediaPurpose>(['avatar', 'board', 'chat', 'course_note']);
const VALID_MODES = new Set<MediaQualityMode>(['standard', 'hd']);
const VALID_CONTENT_TYPES = new Set(['image/webp', 'image/jpeg', 'image/png', 'image/heic']);
const SHA256_RE = /^[a-f0-9]{64}$/i;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

export interface MediaStoreAdapter extends CleanupStoreAdapter {
  findReusableAsset(params: {
    ownerId: string;
    purpose: MediaPurpose;
    mode: MediaQualityMode;
    sha256: string;
    threadId?: string;
  }): Promise<MediaAssetRow | null>;
  insertPendingAsset(row: Omit<MediaAssetRow, 'id' | 'created_at'>): Promise<MediaAssetRow>;
  confirmAsset(assetId: string, ownerId: string): Promise<boolean>;
  getPendingAsset(assetId: string, ownerId: string): Promise<MediaAssetRow | null>;
  markAssetDeleted(assetId: string, ownerId: string): Promise<boolean>;
  isThreadParticipant(threadId: string, userId: string): Promise<boolean>;
}

const DEFAULT_ALLOWED_ORIGINS = ['capacitor://localhost', 'https://localhost'] as const;

function buildCorsHeaders(req: Request, env: MediaApiEnv): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const configured = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowed = configured.length > 0 ? configured : [...DEFAULT_ALLOWED_ORIGINS];
  const allowOrigin = origin && allowed.includes(origin) ? origin : allowed[0];
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Guest-Device-Id',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  cors: Record<string, string>,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      ...cors,
      ...extraHeaders,
    },
  });
}

function randomHex(byteLen: number): string {
  const arr = new Uint8Array(byteLen);
  crypto.getRandomValues(arr);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function buildMediaObjectKeys(params: {
  purpose: MediaPurpose;
  userId: string;
  ext: 'webp' | 'jpg' | 'png' | 'heic';
  threadId?: string;
  now?: Date;
}): { bucketKind: BucketKind; objectKey: string; thumbKey: string } {
  const now = params.now ?? new Date();
  const yyyyMm = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const uuid = crypto.randomUUID();

  if (params.purpose === 'chat') {
    const safeThread = (params.threadId ?? '').replace(/[^a-zA-Z0-9_-]/g, '');
    const rand16 = randomHex(8); // 16 hex chars
    const base = `chat/${safeThread}/${params.userId}/${uuid}-${rand16}`;
    return {
      bucketKind: 'chat_private',
      objectKey: `${base}.${params.ext}`,
      thumbKey: `${base}_thumb.${params.ext}`,
    };
  }

  if (params.purpose === 'avatar') {
    const base = `avatar/${params.userId}/${uuid}`;
    return {
      bucketKind: 'public',
      objectKey: `${base}.${params.ext}`,
      thumbKey: `${base}_thumb.${params.ext}`,
    };
  }

  const base = `${params.purpose}/${yyyyMm}/${uuid}`;
  return {
    bucketKind: 'public',
    objectKey: `${base}.${params.ext}`,
    thumbKey: `${base}_thumb.${params.ext}`,
  };
}

export function validatePresignPayload(
  body: Partial<PresignRequestBody>
): { ok: true; data: PresignRequestBody } | { ok: false; error: string } {
  if (!body.purpose || !VALID_PURPOSES.has(body.purpose)) {
    return { ok: false, error: 'INVALID_PURPOSE' };
  }
  if (!body.mode || !VALID_MODES.has(body.mode)) {
    return { ok: false, error: 'INVALID_MODE' };
  }
  if (body.purpose === 'avatar' && body.mode === 'hd') {
    return { ok: false, error: 'AVATAR_HD_NOT_ALLOWED' };
  }
  if (!body.contentType || !VALID_CONTENT_TYPES.has(body.contentType)) {
    return { ok: false, error: 'UNSUPPORTED_CONTENT_TYPE' };
  }
  if (typeof body.bytes !== 'number' || !Number.isSafeInteger(body.bytes) || body.bytes <= 0) {
    return { ok: false, error: 'INVALID_BYTES' };
  }
  const maxBytes =
    body.purpose === 'avatar'
      ? STRICT_BYTE_CAPS.avatar
      : body.mode === 'hd'
        ? STRICT_BYTE_CAPS.hd
        : STRICT_BYTE_CAPS.standard;
  if (body.bytes > maxBytes) {
    return { ok: false, error: `BYTES_EXCEED_CAP:${maxBytes}` };
  }
  const maxSide = body.purpose === 'avatar' ? 800 : body.mode === 'hd' ? 2560 : 1600;
  if ([body.width, body.height].some((value) => value !== undefined && (!Number.isSafeInteger(value) || value <= 0 || value > maxSide))) {
    return { ok: false, error: 'DIMENSIONS_EXCEED_CAP' };
  }

  if (body.thumbBytes !== undefined) {
    const thumbMaxSide = body.purpose === 'avatar' ? 160 : 320;
    if ([body.thumbWidth, body.thumbHeight].some((value) => value !== undefined && (!Number.isSafeInteger(value) || value <= 0 || value > thumbMaxSide))) {
      return { ok: false, error: 'THUMB_DIMENSIONS_EXCEED_CAP' };
    }
    const thumbCap =
      body.purpose === 'avatar' ? STRICT_BYTE_CAPS.thumbAvatar : STRICT_BYTE_CAPS.thumbDefault;
    if (
      typeof body.thumbBytes !== 'number' ||
      !Number.isSafeInteger(body.thumbBytes) ||
      body.thumbBytes <= 0 ||
      body.thumbBytes > thumbCap
    ) {
      return { ok: false, error: `THUMB_BYTES_EXCEED_CAP:${thumbCap}` };
    }
    if (body.thumbContentType && !VALID_CONTENT_TYPES.has(body.thumbContentType)) {
      return { ok: false, error: 'UNSUPPORTED_THUMB_CONTENT_TYPE' };
    }
  }

  if (typeof body.sha256 !== 'string' || !SHA256_RE.test(body.sha256)) {
    return { ok: false, error: 'INVALID_SHA256' };
  }

  if (body.purpose === 'chat') {
    if (typeof body.threadId !== 'string' || !SAFE_ID_RE.test(body.threadId)) {
      return { ok: false, error: 'CHAT_THREAD_ID_REQUIRED' };
    }
  }

  return { ok: true, data: body as PresignRequestBody };
}

/**
 * Default PostgREST Store Adapter backed by Supabase Service Role (never exposes raw keys).
 */
export function createSupabaseRestMediaStore(
  env: MediaApiEnv,
  fetcher: typeof fetch = fetch
): MediaStoreAdapter {
  const rawBaseUrl = (env.SUPABASE_URL ?? '').trim();
  if (!rawBaseUrl) {
    throw new Error('SUPABASE_URL_MISSING');
  }
  const baseUrl = rawBaseUrl.replace(/\/+$/, '');
  const authHeaders = {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json',
  };

  return {
    async findReusableAsset({ ownerId, purpose, mode, sha256, threadId }) {
      // Never share an assetId across owners or board/course_note posts: deleting one post or account
      // must never purge another user's or another post's R2 image.
      if (purpose === 'board' || purpose === 'course_note') return null;
      if (purpose === 'chat' && !threadId) return null;
      const ownerFilter = `&owner_id=eq.${encodeURIComponent(ownerId)}`;
      const threadFilter = purpose === 'chat' && threadId ? `&thread_id=eq.${encodeURIComponent(threadId)}` : '';
      const url =
        `${baseUrl}/rest/v1/media_assets` +
        `?select=id,owner_id,purpose,mode,bucket_kind,object_key,thumb_key,sha256,bytes,width,height,status,thread_id,created_at` +
        `&sha256=eq.${encodeURIComponent(sha256)}` +
        `&purpose=eq.${encodeURIComponent(purpose)}` +
        `&mode=eq.${encodeURIComponent(mode)}` +
        `&status=eq.attached${ownerFilter}${threadFilter}&limit=1`;
      const resp = await fetcher(url, { headers: authHeaders });
      if (!resp.ok) return null;
      const rows = (await resp.json()) as MediaAssetRow[];
      return rows[0] ?? null;
    },

    async insertPendingAsset(row) {
      const resp = await fetcher(`${baseUrl}/rest/v1/media_assets`, {
        method: 'POST',
        headers: { ...authHeaders, Prefer: 'return=representation' },
        body: JSON.stringify(row),
      });
      if (!resp.ok) {
        throw new Error(`SUPABASE_INSERT_MEDIA_FAILED:${resp.status}`);
      }
      const inserted = (await resp.json()) as MediaAssetRow[];
      if (!Array.isArray(inserted) || !inserted[0]) {
        throw new Error('SUPABASE_INSERT_MEDIA_EMPTY');
      }
      return inserted[0];
    },

    async getPendingAsset(assetId, ownerId) {
      const response = await fetcher(`${baseUrl}/rest/v1/media_assets?select=*&id=eq.${encodeURIComponent(assetId)}&owner_id=eq.${encodeURIComponent(ownerId)}&status=eq.pending&limit=1`, { headers: authHeaders });
      if (!response.ok) return null;
      return ((await response.json()) as MediaAssetRow[])[0] ?? null;
    },

    async confirmAsset(assetId, ownerId) {
      const url =
        `${baseUrl}/rest/v1/media_assets` +
        `?id=eq.${encodeURIComponent(assetId)}&owner_id=eq.${encodeURIComponent(ownerId)}&status=eq.pending`;
      const resp = await fetcher(url, {
        method: 'PATCH',
        headers: { ...authHeaders, Prefer: 'return=representation' },
        body: JSON.stringify({ status: 'attached', updated_at: new Date().toISOString() }),
      });
      if (!resp.ok) return false;
      const rows = (await resp.json()) as MediaAssetRow[];
      return rows.length > 0;
    },

    async markAssetDeleted(assetId, ownerId) {
      const url =
        `${baseUrl}/rest/v1/media_assets` +
        `?id=eq.${encodeURIComponent(assetId)}&owner_id=eq.${encodeURIComponent(ownerId)}`;
      const resp = await fetcher(url, {
        method: 'PATCH',
        headers: { ...authHeaders, Prefer: 'return=representation' },
        body: JSON.stringify({ status: 'deleted', updated_at: new Date().toISOString() }),
      });
      if (!resp.ok) return false;
      const rows = (await resp.json()) as MediaAssetRow[];
      return rows.length > 0;
    },

    async isThreadParticipant(threadId, userId) {
      const checkCampusGroupMember = async (groupId: string): Promise<boolean> => {
        if (!SAFE_ID_RE.test(groupId)) return false;
        const memberResp = await fetcher(
          `${baseUrl}/rest/v1/campus_group_members?select=user_id&group_id=eq.${encodeURIComponent(groupId)}&user_id=eq.${encodeURIComponent(userId)}&is_active=eq.true&limit=1`,
          { headers: authHeaders }
        );
        if (!memberResp.ok) return false;
        const memberRows = (await memberResp.json()) as Array<{ user_id: string }>;
        if (memberRows.length === 0) return false;

        const groupResp = await fetcher(
          `${baseUrl}/rest/v1/campus_groups?select=id,extras&id=eq.${encodeURIComponent(groupId)}&limit=1`,
          { headers: authHeaders }
        );
        if (!groupResp.ok) return false;
        const groupRows = (await groupResp.json()) as Array<{
          id: string;
          extras?: { bannedUserIds?: unknown } | null;
        }>;
        if (groupRows.length === 0) return false;
        const banned = groupRows[0]?.extras?.bannedUserIds;
        if (Array.isArray(banned) && banned.includes(userId)) {
          return false;
        }
        return true;
      };

      // Open chat / campus groups pass `group_<groupId>`
      if (threadId.startsWith('group_')) {
        return checkCampusGroupMember(threadId.slice('group_'.length));
      }

      // Check standard chat_members table first
      const dmResp = await fetcher(
        `${baseUrl}/rest/v1/chat_members?select=user_id&room_id=eq.${encodeURIComponent(threadId)}&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
        { headers: authHeaders }
      );
      if (dmResp.ok) {
        const rows = (await dmResp.json()) as Array<{ user_id: string }>;
        if (rows.length > 0) return true;
      }

      // Check komatomo_threads (user_a or user_b) and exclude blocked pairs
      const komaResp = await fetcher(
        `${baseUrl}/rest/v1/komatomo_threads?select=id,user_a,user_b&id=eq.${encodeURIComponent(threadId)}&or=(user_a.eq.${encodeURIComponent(userId)},user_b.eq.${encodeURIComponent(userId)})&limit=1`,
        { headers: authHeaders }
      );
      if (komaResp.ok) {
        const rows = (await komaResp.json()) as Array<{ id: string; user_a?: string; user_b?: string }>;
        if (rows.length > 0) {
          const row = rows[0];
          const peerId = row.user_a === userId ? row.user_b : row.user_a;
          if (peerId) {
            const blockResp = await fetcher(
              `${baseUrl}/rest/v1/user_blocks?select=id&or=(and(blocker_id.eq.${encodeURIComponent(userId)},blocked_user_id.eq.${encodeURIComponent(peerId)}),and(blocker_id.eq.${encodeURIComponent(peerId)},blocked_user_id.eq.${encodeURIComponent(userId)}))&limit=1`,
              { headers: authHeaders }
            );
            if (blockResp.ok) {
              const blockRows = (await blockResp.json()) as Array<{ id: string }>;
              if (blockRows.length > 0) return false;
            }
          }
          return true;
        }
      }

      // Fallback: bare campus_groups UUID without `group_` prefix
      return checkCampusGroupMember(threadId);
    },

    async listOrphanAndDeletedAssets(cutoffIso, limit) {
      const filter = `or=(status.eq.deleted,and(status.eq.pending,created_at.lt.${encodeURIComponent(cutoffIso)}))`;
      const url =
        `${baseUrl}/rest/v1/media_assets` +
        `?select=id,owner_id,purpose,mode,bucket_kind,object_key,thumb_key,sha256,bytes,width,height,status,thread_id,created_at` +
        `&${filter}&limit=${limit}`;
      const resp = await fetcher(url, { headers: authHeaders });
      if (!resp.ok) throw new Error(`LIST_ORPHANS_FAILED:${resp.status}`);
      return (await resp.json()) as MediaAssetRow[];
    },

    async listExpiredChatAssets(chatCutoffIso, limit) {
      const url =
        `${baseUrl}/rest/v1/media_assets` +
        `?select=id,owner_id,purpose,mode,bucket_kind,object_key,thumb_key,sha256,bytes,width,height,status,thread_id,created_at` +
        `&bucket_kind=eq.chat_private&status=eq.attached&created_at=lt.${encodeURIComponent(chatCutoffIso)}&limit=${limit}`;
      const resp = await fetcher(url, { headers: authHeaders });
      if (!resp.ok) return [];
      return (await resp.json()) as MediaAssetRow[];
    },

    async purgeExpiredServerMessages(retentionDays) {
      const resp = await fetcher(`${baseUrl}/rest/v1/rpc/purge_expired_chat_messages`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ p_retention_days: retentionDays }),
      });
      if (!resp.ok) return 0;
      const body = await resp.json().catch(() => 0);
      return typeof body === 'number' && Number.isFinite(body) ? body : 0;
    },

    async markAssetsPurged(ids) {
      if (ids.length === 0) return;
      const encoded = ids.map((id) => encodeURIComponent(id)).join(',');
      const resp = await fetcher(`${baseUrl}/rest/v1/media_assets?id=in.(${encoded})`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ status: 'purged', updated_at: new Date().toISOString() }),
      });
      if (!resp.ok) throw new Error(`MARK_PURGED_FAILED:${resp.status}`);
    },

    async listQueuedAccountPurges(limit) {
      const url =
        `${baseUrl}/rest/v1/media_purge_queue` +
        `?select=id,object_key,thumb_key,bucket_type,storage_bucket,created_at&order=created_at.asc&limit=${limit}`;
      const resp = await fetcher(url, { headers: authHeaders });
      if (!resp.ok) throw new Error(`LIST_PURGE_QUEUE_FAILED:${resp.status}`);
      return (await resp.json()) as MediaPurgeQueueRow[];
    },

    async deleteQueuedAccountPurges(ids) {
      if (ids.length === 0) return;
      const encoded = ids.map((id) => encodeURIComponent(id)).join(',');
      const resp = await fetcher(`${baseUrl}/rest/v1/media_purge_queue?id=in.(${encoded})`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      if (!resp.ok) throw new Error(`DELETE_PURGE_QUEUE_FAILED:${resp.status}`);
    },

  };
}

export interface MediaApiHandlerDeps {
  rateLimiter?: UserUploadRateLimiter;
  fetcher?: typeof fetch;
  storeFactory?: (env: MediaApiEnv) => MediaStoreAdapter;
}

async function checkUploadRateLimitRpc(
  env: MediaApiEnv,
  fetcher: typeof fetch,
  key: string,
  maxHits: number,
  windowSec: number
): Promise<{ allowed: boolean; count?: number; retry_after_sec?: number }> {
  const baseUrl = (env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (!baseUrl || !serviceRoleKey) throw new Error('RATE_LIMIT_CONFIG_MISSING');

  const response = await fetcher(`${baseUrl}/rest/v1/rpc/check_rate_limit_v10`, {
    method: 'POST',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_key: key, p_max: maxHits, p_window_sec: windowSec }),
  });
  if (!response.ok) throw new Error('RATE_LIMIT_RPC_FAILED');
  const result = (await response.json()) as {
    allowed?: unknown;
    count?: unknown;
    retry_after_sec?: unknown;
  };
  if (typeof result?.allowed !== 'boolean') throw new Error('RATE_LIMIT_RPC_INVALID_RESPONSE');
  return {
    allowed: result.allowed,
    ...(typeof result.count === 'number' ? { count: result.count } : {}),
    ...(typeof result.retry_after_sec === 'number' ? { retry_after_sec: result.retry_after_sec } : {}),
  };
}

export function createMediaApiHandler(deps: MediaApiHandlerDeps = {}) {
  const fetcher = deps.fetcher ?? fetch;

  async function authenticate(req: Request, env: MediaApiEnv): Promise<
    | { ok: true; userId: string }
    | { ok: false; status: number; error: string }
  > {
    const authHeader = req.headers.get('Authorization') ?? '';
    if (!authHeader.startsWith('Bearer ')) {
      return { ok: false, status: 401, error: 'MISSING_BEARER_TOKEN' };
    }
    const token = authHeader.slice(7).trim();
    const rawSupabaseUrl = (env.SUPABASE_URL ?? '').trim();
    const expectedIssuer =
      env.SUPABASE_JWT_ISSUER || (rawSupabaseUrl ? `${rawSupabaseUrl.replace(/\/+$/, '')}/auth/v1` : '');
    if (!expectedIssuer) {
      return { ok: false, status: 500, error: 'SUPABASE_ISSUER_NOT_CONFIGURED' };
    }
    const verified = await verifySupabaseJwt({
      token,
      jwksUrl: env.SUPABASE_JWKS_URL,
      expectedIssuer,
      expectedAudience: 'authenticated',
      fetcher,
    });
    if (!verified.ok) {
      return { ok: false, status: 401, error: verified.error };
    }
    return { ok: true, userId: verified.claims.sub };
  }

  async function enforceUploadRateLimit(
    env: MediaApiEnv,
    userId: string,
    cors: Record<string, string>
  ): Promise<Response | null> {
    const rateLimiter =
      deps.rateLimiter ??
      new UserUploadRateLimiter((key, maxHits, windowSec) =>
        checkUploadRateLimitRpc(env, fetcher, key, maxHits, windowSec)
      );
    const rl = await rateLimiter.checkAndConsume(userId);
    if (!rl.available) {
      return jsonResponse({ ok: false, error: 'UPLOAD_RATE_LIMIT_UNAVAILABLE' }, 503, cors, {
        'Retry-After': String(rl.retryAfterSec),
      });
    }
    if (!rl.allowed) {
      return jsonResponse(
        {
          ok: false,
          error: 'UPLOAD_RATE_LIMIT_EXCEEDED',
          retryAfterSec: rl.retryAfterSec,
        },
        429,
        cors,
        { 'Retry-After': String(rl.retryAfterSec) }
      );
    }
    return null;
  }

  async function fetchHandler(req: Request, env: MediaApiEnv): Promise<Response> {
    const cors = buildCorsHeaders(req, env);
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(req.url);
    const pathname = url.pathname;

    if (req.method === 'GET' && pathname === '/health') {
      return jsonResponse({ ok: true, service: 'komanavi-media-api' }, 200, cors);
    }

    const store = deps.storeFactory
      ? deps.storeFactory(env)
      : createSupabaseRestMediaStore(env, fetcher);

    // -------------------------------------------------------------------------
    // POST /media/purge-now — Internal immediate R2 purge triggered by Edge
    // -------------------------------------------------------------------------
    if (req.method === 'POST' && pathname === '/media/purge-now') {
      const secret = (env.INTERNAL_CRON_SECRET ?? '').trim();
      const header = (req.headers.get('X-Internal-Secret') ?? '').trim();
      if (!secret || !(await timingSafeSecretMatch(header, secret))) {
        return jsonResponse({ ok: false, error: 'FORBIDDEN' }, 403, cors);
      }
      const summary = await runWeeklyMediaCleanup(env, store, { fetcher });
      return jsonResponse({ ok: true, ...summary }, 200, cors);
    }

    // -------------------------------------------------------------------------
    // GET /media/chat/{key} — Authenticated Private Chat Media Proxy
    // -------------------------------------------------------------------------
    if (req.method === 'GET' && pathname.startsWith('/media/chat/')) {
      const auth = await authenticate(req, env);
      if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status, cors);

      let rawKey: string;
      try {
        rawKey = decodeURIComponent(pathname.slice('/media/chat/'.length));
      } catch {
        return jsonResponse({ ok: false, error: 'INVALID_CHAT_MEDIA_KEY' }, 400, cors);
      }
      if (!rawKey.startsWith('chat/') || rawKey.includes('..')) {
        return jsonResponse({ ok: false, error: 'INVALID_CHAT_MEDIA_KEY' }, 400, cors);
      }

      const segments = rawKey.split('/');
      if (segments.length !== 4 || !segments[1] || !segments[2] || !segments[3]) {
        return jsonResponse({ ok: false, error: 'INVALID_CHAT_MEDIA_PATH' }, 400, cors);
      }
      const threadId = segments[1];
      const isAuthorized = await store.isThreadParticipant(threadId, auth.userId);
      if (!isAuthorized) {
        return jsonResponse({ ok: false, error: 'FORBIDDEN_CHAT_MEDIA' }, 403, cors);
      }

      if (!env.R2_CHAT_PRIVATE) {
        return jsonResponse({ ok: false, error: 'PRIVATE_BUCKET_UNAVAILABLE' }, 503, cors);
      }
      const obj = await env.R2_CHAT_PRIVATE.get(rawKey);
      if (!obj || !obj.body) {
        return jsonResponse({ ok: false, error: 'NOT_FOUND' }, 404, cors);
      }

      const rawContentType = (obj.httpMetadata?.contentType ?? '').split(';', 1)[0].trim().toLowerCase();
      const safeContentTypes = new Set([
        'image/jpeg', 'image/png', 'image/webp', 'image/avif',
        'audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/webm', 'audio/wav',
        'video/mp4', 'video/webm',
      ]);
      const contentType = safeContentTypes.has(rawContentType) ? rawContentType : 'application/octet-stream';
      return new Response(obj.body as BodyInit, {
        status: 200,
        headers: {
          ...cors,
          'Content-Type': contentType,
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    // -------------------------------------------------------------------------
    // POST /media/guest-upload — Strictly Capped Guest Board Image Upload
    //   * Public `board` Standard images ONLY (never chat_private / HD / avatar)
    //   * Max 160KB main / 32KB thumb, magic-byte verified WebP/JPEG/PNG
    //   * Strict rate limits: 4/hr & 8/day per guest device, 8/hr per IP
    //   * Stored `status='pending'` under `board/guest/{hash}/...` (auto-purged
    //     in 24h if not confirmed by `guest-board-action` post publish)
    // -------------------------------------------------------------------------
    if (req.method === 'POST' && pathname === '/media/guest-upload') {
      const rawDeviceId = (req.headers.get('X-Guest-Device-Id') ?? '').trim();
      if (!GUEST_DEVICE_ID_RE.test(rawDeviceId)) {
        return jsonResponse({ ok: false, error: 'INVALID_GUEST_DEVICE' }, 400, cors);
      }

      const contentTypeHeader = (req.headers.get('Content-Type') ?? '').toLowerCase();
      if (!contentTypeHeader.includes('multipart/form-data')) {
        return jsonResponse({ ok: false, error: 'MULTIPART_REQUIRED' }, 400, cors);
      }

      let form: FormData;
      try {
        form = await req.formData();
      } catch {
        return jsonResponse({ ok: false, error: 'INVALID_FORM_DATA' }, 400, cors);
      }

      const purpose = String(form.get('purpose') ?? 'board');
      const mode = String(form.get('mode') ?? 'standard');
      if (purpose !== 'board') {
        return jsonResponse({ ok: false, error: 'GUEST_BOARD_ONLY' }, 403, cors);
      }
      if (mode !== 'standard') {
        return jsonResponse({ ok: false, error: 'GUEST_STANDARD_ONLY' }, 400, cors);
      }

      const mainPart = form.get('main');
      if (!(mainPart instanceof Blob) || mainPart.size <= 0) {
        return jsonResponse({ ok: false, error: 'MISSING_MAIN_FILE' }, 400, cors);
      }
      if (mainPart.size > GUEST_BOARD_UPLOAD_CAPS.mainBytes) {
        return jsonResponse(
          { ok: false, error: `GUEST_BYTES_EXCEED_CAP:${GUEST_BOARD_UPLOAD_CAPS.mainBytes}` },
          400,
          cors
        );
      }

      const thumbPart = form.get('thumb');
      const thumbBlob = thumbPart instanceof Blob && thumbPart.size > 0 ? thumbPart : null;
      if (thumbBlob && thumbBlob.size > GUEST_BOARD_UPLOAD_CAPS.thumbBytes) {
        return jsonResponse(
          { ok: false, error: `GUEST_THUMB_BYTES_EXCEED_CAP:${GUEST_BOARD_UPLOAD_CAPS.thumbBytes}` },
          400,
          cors
        );
      }

      const sha256 = String(form.get('sha256') ?? '').trim().toLowerCase();
      if (!SHA256_RE.test(sha256)) {
        return jsonResponse({ ok: false, error: 'INVALID_SHA256' }, 400, cors);
      }
      const width = Number(form.get('width') ?? '') || undefined;
      const height = Number(form.get('height') ?? '') || undefined;
      if ([width, height].some((v) => v !== undefined && (!Number.isSafeInteger(v) || v <= 0 || v > 1600))) {
        return jsonResponse({ ok: false, error: 'DIMENSIONS_EXCEED_CAP' }, 400, cors);
      }

      const mainMime = (mainPart.type || String(form.get('contentType') ?? '')).split(';')[0].trim().toLowerCase();
      if (!GUEST_ALLOWED_MIMES.has(mainMime)) {
        return jsonResponse({ ok: false, error: 'UNSUPPORTED_CONTENT_TYPE' }, 400, cors);
      }
      const thumbMime = thumbBlob
        ? (thumbBlob.type || String(form.get('thumbContentType') ?? mainMime)).split(';')[0].trim().toLowerCase()
        : undefined;
      if (thumbMime && !GUEST_ALLOWED_MIMES.has(thumbMime)) {
        return jsonResponse({ ok: false, error: 'UNSUPPORTED_THUMB_CONTENT_TYPE' }, 400, cors);
      }

      const deviceHash = await sha256HexWorker(`komanavi-guest:${rawDeviceId}`);
      const clientIp =
        req.headers.get('cf-connecting-ip')?.trim() ||
        (req.headers.get('x-forwarded-for') ?? '').split(',')[0]?.trim() ||
        'unknown';
      const ipHash = await sha256HexWorker(`komanavi-guest-ip:${clientIp}`);

      // Strict server-side guest upload rate limits (fail-closed)
      const guestBuckets: Array<[string, number, number]> = [
        [`guest_media:dev:${deviceHash}:1h`, GUEST_BOARD_UPLOAD_CAPS.maxPerHour, 3600],
        [`guest_media:dev:${deviceHash}:24h`, GUEST_BOARD_UPLOAD_CAPS.maxPerDay, 86400],
        [`guest_media:ip:${ipHash}:1h`, GUEST_BOARD_UPLOAD_CAPS.maxIpPerHour, 3600],
      ];
      try {
        for (const [key, maxHits, windowSec] of guestBuckets) {
          const rl = await checkUploadRateLimitRpc(env, fetcher, key, maxHits, windowSec);
          if (!rl.allowed) {
            const retryAfterSec = Math.max(1, rl.retry_after_sec ?? windowSec);
            return jsonResponse(
              { ok: false, error: 'GUEST_UPLOAD_RATE_LIMIT_EXCEEDED', retryAfterSec },
              429,
              cors,
              { 'Retry-After': String(retryAfterSec) }
            );
          }
        }
      } catch {
        return jsonResponse({ ok: false, error: 'UPLOAD_RATE_LIMIT_UNAVAILABLE' }, 503, cors);
      }

      const mainBytes = new Uint8Array(await mainPart.arrayBuffer());
      if (mainBytes.byteLength !== mainPart.size || detectImageMime(mainBytes.subarray(0, 64)) !== mainMime) {
        return jsonResponse({ ok: false, error: 'UPLOAD_VALIDATION_FAILED' }, 400, cors);
      }

      let thumbBytesArr: Uint8Array | null = null;
      if (thumbBlob) {
        thumbBytesArr = new Uint8Array(await thumbBlob.arrayBuffer());
        const expectedThumbMime = thumbMime || mainMime;
        if (
          thumbBytesArr.byteLength !== thumbBlob.size ||
          detectImageMime(thumbBytesArr.subarray(0, 64)) !== expectedThumbMime
        ) {
          return jsonResponse({ ok: false, error: 'THUMB_VALIDATION_FAILED' }, 400, cors);
        }
      }

      if (!env.R2_MEDIA?.put) {
        return jsonResponse({ ok: false, error: 'R2_BINDING_UNAVAILABLE' }, 503, cors);
      }

      const ext = mainMime === 'image/jpeg' ? 'jpg' : mainMime === 'image/png' ? 'png' : 'webp';
      const uuid = crypto.randomUUID();
      const baseKey = `board/guest/${deviceHash.slice(0, 16)}/${uuid}`;
      const objectKey = `${baseKey}.${ext}`;
      const thumbKey = `${baseKey}_thumb.${ext}`;
      const cacheControl = 'public, max-age=31536000, immutable';

      await env.R2_MEDIA.put(objectKey, mainBytes, {
        httpMetadata: { contentType: mainMime, cacheControl },
      });
      if (thumbBytesArr) {
        await env.R2_MEDIA.put(thumbKey, thumbBytesArr, {
          httpMetadata: { contentType: thumbMime || mainMime, cacheControl },
        });
      }

      const inserted = await store.insertPendingAsset({
        owner_id: null,
        guest_device_hash: deviceHash,
        purpose: 'board',
        mode: 'standard',
        bucket_kind: 'public',
        object_key: objectKey,
        thumb_key: thumbBytesArr ? thumbKey : null,
        sha256,
        bytes: mainBytes.byteLength,
        content_type: mainMime,
        thumb_content_type: thumbBytesArr ? thumbMime || mainMime : null,
        thumb_bytes: thumbBytesArr ? thumbBytesArr.byteLength : null,
        width: width ?? null,
        height: height ?? null,
        status: 'pending',
        thread_id: null,
      });

      const nsfwCheck = await runEdgeNsfwImageCheck({
        env,
        fetcher,
        purpose: 'board',
        assetId: inserted.id,
        bucketKind: 'public',
        objectKey,
        thumbKey: thumbBytesArr ? thumbKey : null,
        imageBytes: mainBytes,
        contentType: mainMime,
      });
      if (nsfwCheck.isNsfw) {
        await env.R2_MEDIA.delete([objectKey, ...(thumbBytesArr ? [thumbKey] : [])]);
        return jsonResponse(
          { ok: false, is_nsfw: true, code: 'NSFW_IMAGE_BLOCKED', error: nsfwCheck.error },
          422,
          cors
        );
      }

      const publicBase = (env.R2_PUBLIC_MEDIA_URL ?? '').replace(/\/+$/, '');
      return jsonResponse(
        {
          ok: true,
          deduplicated: false,
          moderationChecked: nsfwCheck.checked,
          assetId: inserted.id,
          bucketKind: 'public',
          objectKey,
          thumbKey: thumbBytesArr ? thumbKey : undefined,
          publicUrl: publicBase ? `${publicBase}/${objectKey}` : undefined,
          thumbUrl: publicBase && thumbBytesArr ? `${publicBase}/${thumbKey}` : undefined,
        },
        200,
        cors
      );
    }

    // -------------------------------------------------------------------------
    // POST /media/upload — Direct Worker-Proxied R2 Upload (avoids R2 PUT CORS)
    // -------------------------------------------------------------------------
    if (req.method === 'POST' && pathname === '/media/upload') {
      const auth = await authenticate(req, env);
      if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status, cors);

      const contentTypeHeader = (req.headers.get('Content-Type') ?? '').toLowerCase();
      if (!contentTypeHeader.includes('multipart/form-data')) {
        return jsonResponse({ ok: false, error: 'MULTIPART_REQUIRED' }, 400, cors);
      }

      let form: FormData;
      try {
        form = await req.formData();
      } catch {
        return jsonResponse({ ok: false, error: 'INVALID_FORM_DATA' }, 400, cors);
      }

      const mainPart = form.get('main');
      if (!(mainPart instanceof Blob)) {
        return jsonResponse({ ok: false, error: 'MISSING_MAIN_FILE' }, 400, cors);
      }
      const thumbPart = form.get('thumb');
      const thumbBlob = thumbPart instanceof Blob && thumbPart.size > 0 ? thumbPart : null;

      const purpose = String(form.get('purpose') ?? '') as MediaPurpose;
      const mode = String(form.get('mode') ?? 'standard') as MediaQualityMode;
      const sha256 = String(form.get('sha256') ?? '').trim().toLowerCase();
      const threadId = String(form.get('threadId') ?? '').trim() || undefined;
      const deferConfirm = String(form.get('deferConfirm') ?? '') === 'true';
      const width = Number(form.get('width') ?? '') || undefined;
      const height = Number(form.get('height') ?? '') || undefined;
      const thumbWidth = Number(form.get('thumbWidth') ?? '') || undefined;
      const thumbHeight = Number(form.get('thumbHeight') ?? '') || undefined;
      const mainMime = (mainPart.type || String(form.get('contentType') ?? '')).split(';')[0].trim().toLowerCase();
      const thumbMime = thumbBlob
        ? (thumbBlob.type || String(form.get('thumbContentType') ?? mainMime)).split(';')[0].trim().toLowerCase()
        : undefined;

      const validated = validatePresignPayload({
        purpose,
        mode,
        contentType: mainMime,
        bytes: mainPart.size,
        sha256,
        width,
        height,
        thumbBytes: thumbBlob ? thumbBlob.size : undefined,
        thumbWidth,
        thumbHeight,
        thumbContentType: thumbMime,
        threadId,
      });
      if (!validated.ok) {
        return jsonResponse({ ok: false, error: validated.error }, 400, cors);
      }
      const data = validated.data;

      const rateLimitResponse = await enforceUploadRateLimit(env, auth.userId, cors);
      if (rateLimitResponse) return rateLimitResponse;

      if (data.purpose === 'chat') {
        const isMember = await store.isThreadParticipant(data.threadId!, auth.userId);
        if (!isMember) {
          return jsonResponse({ ok: false, error: 'FORBIDDEN_THREAD' }, 403, cors);
        }
      }

      const mainBytes = new Uint8Array(await mainPart.arrayBuffer());
      if (mainBytes.byteLength !== data.bytes || detectImageMime(mainBytes.subarray(0, 64)) !== data.contentType) {
        return jsonResponse({ ok: false, error: 'UPLOAD_VALIDATION_FAILED' }, 400, cors);
      }

      let thumbBytesArr: Uint8Array | null = null;
      if (thumbBlob && data.thumbBytes) {
        thumbBytesArr = new Uint8Array(await thumbBlob.arrayBuffer());
        const expectedThumbMime = data.thumbContentType || data.contentType;
        if (
          thumbBytesArr.byteLength !== data.thumbBytes ||
          detectImageMime(thumbBytesArr.subarray(0, 64)) !== expectedThumbMime
        ) {
          return jsonResponse({ ok: false, error: 'THUMB_VALIDATION_FAILED' }, 400, cors);
        }
      }

      const reusable =
        data.purpose === 'board'
          ? null
          : await store.findReusableAsset({
              ownerId: auth.userId,
              purpose: data.purpose,
              mode: data.mode,
              sha256: data.sha256.toLowerCase(),
              threadId: data.threadId,
            });
      const publicBase = (env.R2_PUBLIC_MEDIA_URL ?? '').replace(/\/+$/, '');
      if (reusable) {
        return jsonResponse(
          {
            ok: true,
            deduplicated: true,
            assetId: reusable.id,
            bucketKind: reusable.bucket_kind,
            objectKey: reusable.object_key,
            thumbKey: reusable.thumb_key,
            publicUrl:
              reusable.bucket_kind === 'public' && publicBase
                ? `${publicBase}/${reusable.object_key}`
                : undefined,
            thumbUrl:
              reusable.bucket_kind === 'public' && publicBase && reusable.thumb_key
                ? `${publicBase}/${reusable.thumb_key}`
                : undefined,
          },
          200,
          cors
        );
      }

      const ext = data.contentType === 'image/jpeg' ? 'jpg' : data.contentType === 'image/png' ? 'png' : data.contentType === 'image/heic' ? 'heic' : 'webp';
      const { bucketKind, objectKey, thumbKey } = buildMediaObjectKeys({
        purpose: data.purpose,
        userId: auth.userId,
        ext,
        threadId: data.threadId,
      });
      const bucket = bucketKind === 'chat_private' ? env.R2_CHAT_PRIVATE : env.R2_MEDIA;
      if (!bucket?.put) {
        return jsonResponse({ ok: false, error: 'R2_BINDING_UNAVAILABLE' }, 503, cors);
      }

      const cacheControl = bucketKind === 'chat_private' ? 'private, no-store' : 'public, max-age=31536000, immutable';
      await bucket.put(objectKey, mainBytes, {
        httpMetadata: { contentType: data.contentType, cacheControl },
      });
      if (thumbBytesArr && data.thumbBytes) {
        await bucket.put(thumbKey, thumbBytesArr, {
          httpMetadata: { contentType: data.thumbContentType || data.contentType, cacheControl },
        });
      }

      const inserted = await store.insertPendingAsset({
        owner_id: auth.userId,
        purpose: data.purpose,
        mode: data.mode,
        bucket_kind: bucketKind,
        object_key: objectKey,
        thumb_key: thumbBytesArr ? thumbKey : null,
        sha256: data.sha256.toLowerCase(),
        bytes: data.bytes,
        content_type: data.contentType,
        thumb_content_type: thumbBytesArr ? data.thumbContentType || data.contentType : null,
        thumb_bytes: thumbBytesArr ? data.thumbBytes ?? null : null,
        width: data.width ?? null,
        height: data.height ?? null,
        status: deferConfirm ? 'pending' : 'attached',
        thread_id: data.purpose === 'chat' ? (data.threadId ?? null) : null,
      });

      const nsfwCheck = await runEdgeNsfwImageCheck({
        env,
        fetcher,
        purpose: data.purpose,
        threadId: data.threadId,
        assetId: inserted.id,
        bucketKind,
        objectKey,
        thumbKey: thumbBytesArr ? thumbKey : null,
        ownerId: auth.userId,
        imageBytes: mainBytes,
        contentType: data.contentType,
      });
      if (nsfwCheck.isNsfw) {
        await bucket.delete([objectKey, ...(thumbBytesArr ? [thumbKey] : [])]);
        await store.markAssetDeleted(inserted.id, auth.userId);
        return jsonResponse(
          { ok: false, is_nsfw: true, code: 'NSFW_IMAGE_BLOCKED', error: nsfwCheck.error },
          422,
          cors
        );
      }

      return jsonResponse(
        {
          ok: true,
          deduplicated: false,
          moderationChecked: nsfwCheck.checked,
          assetId: inserted.id,
          bucketKind,
          objectKey,
          thumbKey: thumbBytesArr ? thumbKey : undefined,
          publicUrl: bucketKind === 'public' && publicBase ? `${publicBase}/${objectKey}` : undefined,
          thumbUrl: bucketKind === 'public' && publicBase && thumbBytesArr ? `${publicBase}/${thumbKey}` : undefined,
        },
        200,
        cors
      );
    }

    // -------------------------------------------------------------------------
    // POST /media/presign — 4-Layer Gate + SigV4 Presigned PUT (60s)
    // -------------------------------------------------------------------------
    if (req.method === 'POST' && pathname === '/media/presign') {
      const auth = await authenticate(req, env);
      if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status, cors);

      const rateLimitResponse = await enforceUploadRateLimit(env, auth.userId, cors);
      if (rateLimitResponse) return rateLimitResponse;

      const rawBody = (await req.json().catch(() => null)) as Partial<PresignRequestBody> | null;
      if (!rawBody) {
        return jsonResponse({ ok: false, error: 'INVALID_JSON' }, 400, cors);
      }

      const validated = validatePresignPayload(rawBody);
      if (!validated.ok) {
        return jsonResponse({ ok: false, error: validated.error }, 400, cors);
      }
      const data = validated.data;

      // For private chat uploads, verify caller belongs to the target thread
      if (data.purpose === 'chat' && data.threadId) {
        const isMember = await store.isThreadParticipant(data.threadId, auth.userId);
        if (!isMember) {
          return jsonResponse({ ok: false, error: 'FORBIDDEN_THREAD' }, 403, cors);
        }
      }

      // Scoped SHA-256 Deduplication (disabled for board/course_note to avoid shared object_key deletion)
      const reusable =
        data.purpose === 'board' || data.purpose === 'course_note'
          ? null
          : await store.findReusableAsset({
              ownerId: auth.userId,
              purpose: data.purpose,
              mode: data.mode,
              sha256: data.sha256.toLowerCase(),
              threadId: data.threadId,
            });
      const publicBase = (env.R2_PUBLIC_MEDIA_URL ?? '').replace(/\/+$/, '');
      if (reusable) {
        return jsonResponse(
          {
            ok: true,
            deduplicated: true,
            assetId: reusable.id,
            bucketKind: reusable.bucket_kind,
            objectKey: reusable.object_key,
            thumbKey: reusable.thumb_key,
            publicUrl:
              reusable.bucket_kind === 'public' && publicBase
                ? `${publicBase}/${reusable.object_key}`
                : undefined,
            thumbUrl:
              reusable.bucket_kind === 'public' && publicBase && reusable.thumb_key
                ? `${publicBase}/${reusable.thumb_key}`
                : undefined,
          },
          200,
          cors
        );
      }

      const ext = data.contentType === 'image/jpeg' ? 'jpg' : data.contentType === 'image/png' ? 'png' : data.contentType === 'image/heic' ? 'heic' : 'webp';
      const { bucketKind, objectKey, thumbKey } = buildMediaObjectKeys({
        purpose: data.purpose,
        userId: auth.userId,
        ext,
        threadId: data.threadId,
      });
      const targetBucket =
        bucketKind === 'chat_private' ? env.R2_BUCKET_CHAT_PRIVATE : env.R2_BUCKET_MEDIA;

      const inserted = await store.insertPendingAsset({
        owner_id: auth.userId,
        purpose: data.purpose,
        mode: data.mode,
        bucket_kind: bucketKind,
        object_key: objectKey,
        thumb_key: data.thumbBytes ? thumbKey : null,
        sha256: data.sha256.toLowerCase(),
        bytes: data.bytes,
        content_type: data.contentType,
        thumb_content_type: data.thumbBytes ? data.thumbContentType || data.contentType : null,
        thumb_bytes: data.thumbBytes ?? null,
        width: data.width ?? null,
        height: data.height ?? null,
        status: 'pending',
        thread_id: data.purpose === 'chat' ? (data.threadId ?? null) : null,
      });

      const uploadUrl = await createR2PresignedPutUrl({
        accountId: env.R2_ACCOUNT_ID,
        accessKeyId: env.R2_ACCESS_KEY_ID,
        secretAccessKey: env.R2_SECRET_ACCESS_KEY,
        bucket: targetBucket,
        objectKey,
        contentType: data.contentType,
        contentLength: data.bytes,
        expiresSec: 60,
      });

      let thumbUploadUrl: string | undefined;
      if (data.thumbBytes) {
        thumbUploadUrl = await createR2PresignedPutUrl({
          accountId: env.R2_ACCOUNT_ID,
          accessKeyId: env.R2_ACCESS_KEY_ID,
          secretAccessKey: env.R2_SECRET_ACCESS_KEY,
          bucket: targetBucket,
          objectKey: thumbKey,
          contentType: data.thumbContentType || data.contentType,
          contentLength: data.thumbBytes,
          expiresSec: 60,
        });
      }

      return jsonResponse(
        {
          ok: true,
          deduplicated: false,
          assetId: inserted.id,
          bucketKind,
          objectKey,
          thumbKey: data.thumbBytes ? thumbKey : undefined,
          uploadUrl,
          thumbUploadUrl,
          publicUrl:
            bucketKind === 'public' && publicBase ? `${publicBase}/${objectKey}` : undefined,
          thumbUrl:
            bucketKind === 'public' && publicBase && data.thumbBytes
              ? `${publicBase}/${thumbKey}`
              : undefined,
          cacheControl:
            bucketKind === 'public'
              ? 'public, max-age=31536000, immutable'
              : 'private, no-store',
        },
        200,
        cors
      );
    }

    // -------------------------------------------------------------------------
    // POST /media/confirm — Transitions `pending` -> `attached`
    // -------------------------------------------------------------------------
    if (req.method === 'POST' && pathname === '/media/confirm') {
      const auth = await authenticate(req, env);
      if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status, cors);

      const body = (await req.json().catch(() => null)) as { assetId?: string } | null;
      if (typeof body?.assetId !== 'string' || !SAFE_ID_RE.test(body.assetId)) {
        return jsonResponse({ ok: false, error: 'ASSET_ID_REQUIRED' }, 400, cors);
      }

      const asset = await store.getPendingAsset(body.assetId, auth.userId);
      if (!asset) return jsonResponse({ ok: false, error: 'ASSET_NOT_FOUND_OR_FORBIDDEN' }, 404, cors);
      if (asset.purpose === 'chat' && (!asset.thread_id || !await store.isThreadParticipant(asset.thread_id, auth.userId))) {
        return jsonResponse({ ok: false, error: 'FORBIDDEN_THREAD' }, 403, cors);
      }
      const bucket = asset.bucket_kind === 'chat_private' ? env.R2_CHAT_PRIVATE : env.R2_MEDIA;
      if (!bucket) return jsonResponse({ ok: false, error: 'BUCKET_UNAVAILABLE' }, 503, cors);
      const cap = asset.purpose === 'avatar' ? STRICT_BYTE_CAPS.avatar : asset.mode === 'hd' ? STRICT_BYTE_CAPS.hd : STRICT_BYTE_CAPS.standard;
      const mainObj = await bucket.get(asset.object_key);
      const thumbObj = asset.thumb_key ? await bucket.get(asset.thumb_key) : null;
      const mainValid = await validateUploadedObject(mainObj, asset.content_type, asset.bytes, cap);
      const thumbValid = !asset.thumb_key || await validateUploadedObject(thumbObj, asset.thumb_content_type,
        asset.thumb_bytes, asset.purpose === 'avatar' ? STRICT_BYTE_CAPS.thumbAvatar : STRICT_BYTE_CAPS.thumbDefault);
      if (!mainValid || !thumbValid) {
        await bucket.delete([asset.object_key, ...(asset.thumb_key ? [asset.thumb_key] : [])]);
        await store.markAssetDeleted(asset.id, auth.userId);
        return jsonResponse({ ok: false, error: 'UPLOAD_CONTENT_MISMATCH' }, 400, cors);
      }
      if (mainObj?.body && shouldModerationScanPurpose(asset.purpose, asset.thread_id ?? undefined)) {
        const buf =
          mainObj.body instanceof ArrayBuffer
            ? new Uint8Array(mainObj.body)
            : mainObj.body instanceof Uint8Array
              ? mainObj.body
              : new Uint8Array(await new Response(mainObj.body).arrayBuffer());
        const nsfwCheck = await runEdgeNsfwImageCheck({
          env,
          fetcher,
          purpose: asset.purpose,
          threadId: asset.thread_id ?? undefined,
          assetId: asset.id,
          bucketKind: asset.bucket_kind,
          objectKey: asset.object_key,
          thumbKey: asset.thumb_key,
          ownerId: auth.userId,
          imageBytes: buf,
          contentType: asset.content_type || 'image/webp',
        });
        if (nsfwCheck.isNsfw) {
          await bucket.delete([asset.object_key, ...(asset.thumb_key ? [asset.thumb_key] : [])]);
          await store.markAssetDeleted(asset.id, auth.userId);
          return jsonResponse(
            { ok: false, is_nsfw: true, code: 'NSFW_IMAGE_BLOCKED', error: nsfwCheck.error },
            422,
            cors
          );
        }
      }
      const updated = await store.confirmAsset(body.assetId, auth.userId);
      if (!updated) {
        return jsonResponse({ ok: false, error: 'ASSET_NOT_FOUND_OR_FORBIDDEN' }, 404, cors);
      }
      return jsonResponse({ ok: true, status: 'attached' }, 200, cors);
    }

    // -------------------------------------------------------------------------
    // POST /media/delete — Marks asset `deleted` for weekly batch purge
    // -------------------------------------------------------------------------
    if (req.method === 'POST' && pathname === '/media/delete') {
      const auth = await authenticate(req, env);
      if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status, cors);

      const body = (await req.json().catch(() => null)) as { assetId?: string } | null;
      if (typeof body?.assetId !== 'string' || !SAFE_ID_RE.test(body.assetId)) {
        return jsonResponse({ ok: false, error: 'ASSET_ID_REQUIRED' }, 400, cors);
      }

      const marked = await store.markAssetDeleted(body.assetId, auth.userId);
      if (!marked) {
        return jsonResponse({ ok: false, error: 'ASSET_NOT_FOUND_OR_FORBIDDEN' }, 404, cors);
      }
      return jsonResponse({ ok: true, status: 'deleted' }, 200, cors);
    }

    // -------------------------------------------------------------------------
    // POST /webhooks/ses — Amazon SES Bounce / Complaint SNS Suppression Webhook
    // -------------------------------------------------------------------------
    if (req.method === 'POST' && pathname === '/webhooks/ses') {
      const rawBody = await req.text();
      const parsed = await parseSesSnsWebhookPayload(rawBody, env.SES_SNS_TOPIC_ARN, fetcher);
      if (!parsed.ok) {
        return jsonResponse({ ok: false, error: parsed.error }, parsed.status, cors);
      }
      if (parsed.kind === 'subscription_confirmation' && parsed.subscribeUrl) {
        const confirmation = await fetcher(parsed.subscribeUrl, { redirect: 'error', signal: AbortSignal.timeout(5000) });
        if (!confirmation.ok) return jsonResponse({ ok: false, error: 'SNS_CONFIRMATION_FAILED' }, 502, cors);
        return jsonResponse({ ok: true, confirmed: true }, 200, cors);
      }
      if (parsed.suppressions.length > 0 && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
        await recordSesSuppressionsToSupabase({
          supabaseUrl: env.SUPABASE_URL,
          serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
          entries: parsed.suppressions,
          fetchImpl: fetcher,
        });
      }
      return jsonResponse(
        { ok: true, kind: parsed.kind, suppressedCount: parsed.suppressions.length },
        200,
        cors
      );
    }

    return jsonResponse({ ok: false, error: 'NOT_FOUND' }, 404, cors);
  }

  async function scheduledHandler(_event: unknown, env: MediaApiEnv): Promise<void> {
    const store = deps.storeFactory
      ? deps.storeFactory(env)
      : createSupabaseRestMediaStore(env, fetcher);
    const rawBaseUrl = (env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
    const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
    if (!deps.storeFactory && rawBaseUrl && serviceRoleKey) {
      const rpcHeaders = {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        'Content-Type': 'application/json',
      };
      await Promise.allSettled([
        fetcher(`${rawBaseUrl}/rest/v1/rpc/enqueue_stale_freshman_admission_purges`, {
          method: 'POST',
          headers: rpcHeaders,
          body: JSON.stringify({ p_older_than_hours: 72 }),
        }),
        fetcher(`${rawBaseUrl}/rest/v1/rpc/expire_overdue_provisional_freshmen`, {
          method: 'POST',
          headers: rpcHeaders,
          body: '{}',
        }),
      ]);
    }
    try {
      const summary = await runWeeklyMediaCleanup(env, store, { fetcher });
      console.info(JSON.stringify({
        event: 'media_purge_batch',
        requestType: 'scheduled_cleanup',
        outcome: 'complete',
        count: summary.scanned,
        processedCount: summary.processedCount,
        successCount: summary.successCount,
        failureCount: summary.failureCount,
        maxWaitMs: summary.maxWaitMs,
        lastSuccessAt: summary.lastSuccessAt,
      }));
    } catch (error) {
      const failure = error as { scanned?: unknown; processedCount?: unknown; successCount?: unknown; maxWaitMs?: unknown; failureCount?: unknown };
      console.error(JSON.stringify({
        event: 'media_purge_batch',
        requestType: 'scheduled_cleanup',
        outcome: 'retry_pending',
        count: typeof failure.scanned === 'number' ? failure.scanned : 0,
        processedCount: typeof failure.processedCount === 'number' ? failure.processedCount : 0,
        successCount: typeof failure.successCount === 'number' ? failure.successCount : 0,
        failureCount: typeof failure.failureCount === 'number' ? failure.failureCount : 1,
        maxWaitMs: typeof failure.maxWaitMs === 'number' ? failure.maxWaitMs : 0,
      }));
      throw new Error('MEDIA_PURGE_BATCH_FAILED');
    }
  }

  return {
    fetch: fetchHandler,
    scheduled: scheduledHandler,
  };
}

const worker = createMediaApiHandler();
export default worker;
