// Supabase Edge Function: moderate-image
// First-pass Gemini NSFW/explicit-image blocker across public surfaces
// (board posts, campus feed, profile avatars, group covers, 3+ group open chat).
// Strictly excludes 1:1 personal DM images to protect user privacy.
// Enqueues flagged R2/Storage media into `media_purge_queue` and deletes immediately.
// Deploy: npx supabase functions deploy moderate-image --no-verify-jwt

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import { fetchGeminiGenerateContent } from '../_shared/gemini.ts';
import { enqueueAndPurgeMediaImmediately, type PurgeTargetItem } from '../_shared/mediaPurge.ts';
import { getR2PrivateObject, resolveR2BucketConfigFromEnv } from '../_shared/r2Private.ts';
import {
  BASE_CORS_HEADERS,
  enforceRateLimitV10,
  jsonResponse,
  verifySupabaseUserJwt,
} from '../_shared/security.ts';
import { logStructured } from '../_shared/structuredLog.ts';

type ModeratePurpose = 'board' | 'avatar' | 'course_note' | 'campus_feed' | 'group_cover' | 'chat';

const VALID_PURPOSES = new Set<ModeratePurpose>([
  'board',
  'avatar',
  'course_note',
  'campus_feed',
  'group_cover',
  'chat',
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isSafeMimeType(mime: string): boolean {
  return /^image\/(webp|jpeg|jpg|png|heic|avif)$/i.test(mime.trim());
}

function encodeUint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function resolveIsGroupOpenChat(admin: SupabaseClient, threadId?: string): Promise<boolean> {
  const clean = (threadId ?? '').trim();
  if (!clean) return false;
  if (clean.startsWith('group_')) {
    return true;
  }
  if (!UUID_RE.test(clean)) return false;
  const { data } = await admin.from('campus_groups').select('id').eq('id', clean).maybeSingle();
  return Boolean(data?.id);
}

export type NsfwSeverity = 'none' | 'low' | 'medium' | 'high' | 'critical';

export interface NsfwVerdict {
  isNsfw: boolean;
  indeterminate?: boolean;
  severity: NsfwSeverity;
  category: string;
  confidence: number;
  reason: string;
}

const VALID_SEVERITIES = new Set<NsfwSeverity>(['none', 'low', 'medium', 'high', 'critical']);
const BLOCK_CATEGORIES = new Set([
  'nudity',
  'explicit',
  'sexual_content',
  'hentai_explicit',
  'minor_safety',
  'extreme_gore',
]);

function decodeBase64PrefixBytes(base64: string, maxBytes = 64): Uint8Array | null {
  try {
    const clean = base64.trim().slice(0, Math.ceil((maxBytes * 4) / 3) + 8);
    const bin = atob(clean);
    const len = Math.min(bin.length, maxBytes);
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function sniffImageMimeType(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return 'image/png';
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return 'image/webp';
  // GIF: GIF87a / GIF89a
  if (
    bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 &&
    bytes[3] === 0x38 && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61
  ) return 'image/gif';
  // ISO BMFF (HEIC / HEIF / AVIF): ....ftyp<brand>
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
    if (/^(heic|heix|hevc|hevx|mif1|msf1)$/.test(brand)) return 'image/heic';
    if (/^(avif|avis)$/.test(brand)) return 'image/avif';
  }
  return null;
}

function clampConfidence(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function normalizeSeverity(v: unknown): NsfwSeverity {
  const s = String(v ?? '').trim().toLowerCase() as NsfwSeverity;
  return VALID_SEVERITIES.has(s) ? s : 'none';
}

export function evaluateGeminiNsfwResponse(json: Record<string, unknown>): NsfwVerdict {
  const promptFeedback = json?.promptFeedback as { blockReason?: unknown } | undefined;
  const promptBlock = String(promptFeedback?.blockReason ?? '').toUpperCase();
  if (promptBlock && /SAFETY|PROHIBITED|SEXUALLY_EXPLICIT/i.test(promptBlock)) {
    return {
      isNsfw: true,
      severity: 'high',
      category: 'explicit',
      confidence: 1,
      reason: promptBlock.slice(0, 64),
    };
  }

  const candidates = Array.isArray(json?.candidates)
    ? (json.candidates as Array<Record<string, unknown>>)
    : [];
  const first = candidates[0];
  if (!first) {
    return {
      isNsfw: false,
      indeterminate: true,
      severity: 'none',
      category: 'unknown',
      confidence: 0,
      reason: 'empty_candidates',
    };
  }

  const finishReason = String(first.finishReason ?? '').toUpperCase();
  if (/SAFETY|PROHIBITED|IMAGE_SAFETY|SEXUALLY_EXPLICIT/i.test(finishReason)) {
    return {
      isNsfw: true,
      severity: 'high',
      category: 'explicit',
      confidence: 1,
      reason: finishReason.slice(0, 64),
    };
  }

  const ratings = Array.isArray(first.safetyRatings)
    ? (first.safetyRatings as Array<{ category?: unknown; probability?: unknown; blocked?: unknown }>)
    : [];
  for (const r of ratings) {
    const cat = String(r?.category ?? '').toUpperCase();
    const prob = String(r?.probability ?? '').toUpperCase();
    if (cat.includes('SEXUALLY_EXPLICIT') && (r?.blocked === true || prob === 'HIGH' || prob === 'MEDIUM')) {
      return {
        isNsfw: true,
        severity: prob === 'HIGH' ? 'high' : 'medium',
        category: 'explicit',
        confidence: prob === 'HIGH' ? 0.95 : 0.75,
        reason: 'SAFETY_SEXUALLY_EXPLICIT',
      };
    }
    if (cat.includes('DANGEROUS_CONTENT') && (r?.blocked === true || prob === 'HIGH')) {
      return {
        isNsfw: true,
        severity: 'high',
        category: 'extreme_gore',
        confidence: 0.9,
        reason: 'SAFETY_DANGEROUS_CONTENT',
      };
    }
  }

  const content = first.content as { parts?: Array<{ text?: unknown }> } | undefined;
  const rawText = String(content?.parts?.[0]?.text ?? '').trim();
  if (!rawText) {
    return {
      isNsfw: false,
      indeterminate: true,
      severity: 'none',
      category: 'unknown',
      confidence: 0,
      reason: 'empty_model_output',
    };
  }

  const cleaned = rawText
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned) as {
      is_nsfw?: unknown;
      severity?: unknown;
      category?: unknown;
      confidence?: unknown;
      reason?: unknown;
    };
    const category = String(parsed?.category ?? 'safe').trim().toLowerCase().slice(0, 48);
    const severity = normalizeSeverity(parsed?.severity);
    const confidence = clampConfidence(parsed?.confidence);
    const reason = String(parsed?.reason ?? category).slice(0, 64);

    if (category === 'minor_safety') {
      return { isNsfw: true, severity: 'critical', category, confidence: 1, reason: 'minor_safety' };
    }
    if (
      parsed?.is_nsfw === true ||
      severity === 'critical' ||
      severity === 'high' ||
      (severity === 'medium' && confidence >= 0.6 && BLOCK_CATEGORIES.has(category))
    ) {
      return {
        isNsfw: true,
        severity: severity === 'none' ? 'high' : severity,
        category: category === 'safe' ? 'explicit' : category,
        confidence: confidence || 0.85,
        reason,
      };
    }
    if (parsed?.is_nsfw === false) {
      return {
        isNsfw: false,
        severity,
        category: 'safe',
        confidence: confidence || 0.85,
        reason: 'safe',
      };
    }
    return {
      isNsfw: false,
      indeterminate: true,
      severity: 'none',
      category: 'unknown',
      confidence: 0,
      reason: 'missing_verdict_field',
    };
  } catch {
    if (/"is_nsfw"\s*:\s*true/i.test(rawText)) {
      return {
        isNsfw: true,
        severity: 'high',
        category: 'explicit',
        confidence: 0.8,
        reason: 'nsfw_detected_fallback_parse',
      };
    }
    return {
      isNsfw: false,
      indeterminate: true,
      severity: 'none',
      category: 'unknown',
      confidence: 0,
      reason: 'unparseable_verdict',
    };
  }
}

export function isAllowedPublicMediaUrl(candidateUrl: string, configuredBaseUrl: string): boolean {
  const cleanCandidate = candidateUrl.trim();
  const cleanBase = configuredBaseUrl.trim().replace(/\/+$/, '');
  if (!cleanCandidate || !cleanBase) return false;
  let candidate: URL;
  let base: URL;
  try {
    candidate = new URL(cleanCandidate);
    base = new URL(cleanBase);
  } catch {
    return false;
  }
  if (base.protocol !== 'https:' || candidate.protocol !== 'https:') return false;
  if (candidate.username || candidate.password) return false;
  if (candidate.origin !== base.origin) return false;
  const basePath = base.pathname.replace(/\/+$/, '');
  if (basePath && candidate.pathname !== basePath && !candidate.pathname.startsWith(`${basePath}/`)) {
    return false;
  }
  return true;
}

async function resolveImageBase64ForScan(params: {
  inlineBase64?: string;
  mimeType?: string;
  bucketKind: 'public' | 'chat_private';
  objectKey?: string;
  publicUrl?: string;
}): Promise<{ base64: string; mimeType: string } | null> {
  const cleanInline = (params.inlineBase64 ?? '').trim().replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '');
  if (cleanInline && cleanInline.length <= 6_000_000) {
    const mime = params.mimeType && isSafeMimeType(params.mimeType) ? params.mimeType : 'image/webp';
    return { base64: cleanInline, mimeType: mime };
  }

  if (params.objectKey) {
    const cfg = resolveR2BucketConfigFromEnv(params.bucketKind);
    if (cfg) {
      const obj = await getR2PrivateObject({ config: cfg, objectKey: params.objectKey }).catch(() => null);
      if (obj?.ok && obj.bytes.byteLength > 0 && obj.bytes.byteLength <= 4_500_000) {
        return {
          base64: encodeUint8ToBase64(obj.bytes),
          mimeType: isSafeMimeType(obj.contentType) ? obj.contentType : 'image/webp',
        };
      }
    }
  }

  const publicBase = (Deno.env.get('R2_PUBLIC_MEDIA_URL') ?? '').trim().replace(/\/+$/, '');
  const fetchUrl =
    params.bucketKind === 'public'
      ? (params.objectKey && publicBase ? `${publicBase}/${params.objectKey.replace(/^\/+/, '')}` : params.publicUrl ?? '')
      : '';
  if (fetchUrl && isAllowedPublicMediaUrl(fetchUrl, publicBase)) {
    const resp = await fetch(fetchUrl, {
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null);
    if (resp?.ok) {
      const buf = new Uint8Array(await resp.arrayBuffer());
      if (buf.byteLength > 0 && buf.byteLength <= 4_500_000) {
        const ct = (resp.headers.get('content-type') ?? 'image/webp').split(';', 1)[0].trim().toLowerCase();
        return {
          base64: encodeUint8ToBase64(buf),
          mimeType: isSafeMimeType(ct) ? ct : 'image/webp',
        };
      }
    }
  }

  return null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: BASE_CORS_HEADERS });
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
  }

  try {
    const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
    const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
    const geminiKey = (Deno.env.get('GEMINI_API_KEY') ?? '').trim();
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ ok: false, error: 'SERVER_MISCONFIGURED' }, 503);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const auth = await verifySupabaseUserJwt(req, admin);
    if (!auth.ok) return auth.response;

    if (!auth.isInternalAdmin) {
      const rateBlocked = await enforceRateLimitV10(
        admin,
        `moderate_img:${auth.userId}`,
        45,
        60,
        '画像チェックのリクエストが多すぎます。少し待ってから再試行してください。'
      );
      if (rateBlocked) return rateBlocked;
    }

    const body = (await req.json().catch(() => ({}))) as {
      purpose?: string;
      threadId?: string;
      assetId?: string;
      bucketKind?: string;
      objectKey?: string;
      thumbKey?: string;
      storageBucket?: string;
      storagePath?: string;
      imageBase64?: string;
      mimeType?: string;
      publicUrl?: string;
      ownerId?: string;
    };

    const rawPurpose = String(body.purpose ?? 'board').trim() as ModeratePurpose;
    if (!VALID_PURPOSES.has(rawPurpose)) {
      return jsonResponse({ ok: false, error: 'INVALID_PURPOSE' }, 400);
    }

    // Strictly exclude 1:1 personal DM images from AI NSFW scanning to protect user privacy
    if (rawPurpose === 'chat') {
      const isGroupOpenChat = await resolveIsGroupOpenChat(admin, body.threadId);
      if (!isGroupOpenChat) {
        return jsonResponse({ ok: true, is_nsfw: false, skipped: 'private_dm' }, 200);
      }
    }

    if (!geminiKey) {
      return jsonResponse({ ok: false, error: 'GEMINI_KEY_MISSING' }, 503);
    }

    const bucketKind: 'public' | 'chat_private' =
      body.bucketKind === 'chat_private' || rawPurpose === 'chat' ? 'chat_private' : 'public';

    const trimmedPublicUrl = (body.publicUrl ?? '').trim();
    if (trimmedPublicUrl) {
      const configuredPublicBase = (Deno.env.get('R2_PUBLIC_MEDIA_URL') ?? '').trim();
      if (!isAllowedPublicMediaUrl(trimmedPublicUrl, configuredPublicBase)) {
        return jsonResponse({ ok: false, error: 'FORBIDDEN_PUBLIC_URL_ORIGIN' }, 403);
      }
    }

    const imageInput = await resolveImageBase64ForScan({
      inlineBase64: body.imageBase64,
      mimeType: body.mimeType,
      bucketKind,
      objectKey: body.objectKey?.trim(),
      publicUrl: trimmedPublicUrl || undefined,
    });
    if (!imageInput) {
      return jsonResponse({ ok: false, error: 'IMAGE_DATA_REQUIRED' }, 400);
    }

    const prefixBytes = decodeBase64PrefixBytes(imageInput.base64, 64);
    const sniffedMime = prefixBytes ? sniffImageMimeType(prefixBytes) : null;
    if (!sniffedMime) {
      return jsonResponse(
        {
          ok: false,
          code: 'INVALID_IMAGE_FORMAT',
          error: 'サポートされていない画像形式です。JPG・PNG・WebP等で再試行してください。',
        },
        400
      );
    }

    const geminiPayload: Record<string, unknown> = {
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: [
                'You are the safety classifier for a university student campus app (KomaNavi).',
                'Carefully inspect the ENTIRE image (including backgrounds, overlays, reflections, corners, manga panels, illustrations, 3D renders, and AI-generated art).',
                'Set is_nsfw=true for ANY of:',
                '- pornography, explicit sexual acts, sexualized fetish/bondage, or erotic nudity',
                '- exposed human genitalia, buttocks in an explicit/sexualized pose, or bare female nipples/areolae',
                '- sexually explicit anime, hentai, ecchi nudity, manga, 3D, or AI-generated NSFW art',
                '- sexualization of minors (category="minor_safety", severity="critical")',
                '- extreme graphic gore, mutilation, or explicit violence (category="extreme_gore", severity="high")',
                'Set is_nsfw=false (severity="none", category="safe") for ordinary student photos: selfies, friends, normal fashion/beach/gym/sports photos without explicit nudity, campus buildings, food, cafes, notes, laptops, pets, scenery, and safe memes.',
                'Return STRICTLY JSON with keys: {"is_nsfw": boolean, "severity": "none"|"low"|"medium"|"high"|"critical", "category": "safe"|"nudity"|"explicit"|"sexual_content"|"hentai_explicit"|"minor_safety"|"extreme_gore", "confidence": number_0_to_1, "reason": "short string"}.',
              ].join('\n'),
            },
            {
              inlineData: {
                mimeType: sniffedMime,
                data: imageInput.base64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 200,
        responseMimeType: 'application/json',
      },
      safetySettings: [
        { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_LOW_AND_ABOVE' },
        { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_ONLY_HIGH' },
      ],
    };

    const geminiRes = await fetchGeminiGenerateContent(geminiKey, geminiPayload, undefined, {
      fastTier: true,
      retryTransient: true,
      timeoutMs: 12_000,
    });

    if (!geminiRes.ok) {
      logStructured('warn', 'moderate_image_gemini_unavailable', {
        requestType: 'moderate_image',
        httpStatus: geminiRes.status,
        errorCode: geminiRes.errorText ?? 'GEMINI_ERROR',
        outcome: 'error',
        count: 1,
      });
      return jsonResponse(
        {
          ok: false,
          is_nsfw: false,
          error: '画像の安全性チェックに失敗しました。通信環境を確認して再試行してください。',
        },
        503
      );
    }

    const verdict = evaluateGeminiNsfwResponse(geminiRes.json);
    if (verdict.indeterminate) {
      logStructured('warn', 'moderate_image_indeterminate', {
        requestType: `moderate_image_${rawPurpose}`,
        errorCode: verdict.reason,
        outcome: 'error',
        count: 1,
      });
      return jsonResponse(
        {
          ok: false,
          is_nsfw: false,
          code: 'MODERATION_INDETERMINATE',
          error: '画像の安全性チェックに失敗しました。別の画像または少し待ってから再試行してください。',
        },
        503
      );
    }
    if (!verdict.isNsfw) {
      return jsonResponse(
        {
          ok: true,
          is_nsfw: false,
          severity: verdict.severity,
          category: verdict.category,
          confidence: verdict.confidence,
          model: geminiRes.model,
        },
        200
      );
    }

    // NSFW confirmed: enqueue in media_purge_queue and immediately physically delete uploaded objects
    const targetOwnerId =
      auth.isInternalAdmin && body.ownerId && UUID_RE.test(body.ownerId)
        ? body.ownerId
        : !auth.isInternalAdmin
          ? auth.userId
          : null;

    const purgeTargets: PurgeTargetItem[] = [];
    if (body.objectKey?.trim()) {
      purgeTargets.push({
        ownerId: targetOwnerId,
        assetId: body.assetId?.trim() || null,
        objectKey: body.objectKey.trim(),
        thumbKey: body.thumbKey?.trim() || null,
        bucketType: bucketKind,
      });
    } else if (body.storageBucket?.trim() && body.storagePath?.trim()) {
      purgeTargets.push({
        ownerId: targetOwnerId,
        objectKey: body.storagePath.trim(),
        bucketType: 'public',
        storageBucket: body.storageBucket.trim(),
      });
    } else if (body.assetId?.trim()) {
      const { data: assetRow } = await admin
        .from('media_assets')
        .select('id, owner_id, object_key, thumb_key, bucket_kind')
        .eq('id', body.assetId.trim())
        .maybeSingle();
      if (assetRow?.object_key) {
        purgeTargets.push({
          ownerId: assetRow.owner_id ?? targetOwnerId,
          assetId: assetRow.id,
          objectKey: assetRow.object_key,
          thumbKey: assetRow.thumb_key ?? null,
          bucketType: assetRow.bucket_kind === 'chat_private' ? 'chat_private' : 'public',
        });
      }
    }

    const purgeResult = await enqueueAndPurgeMediaImmediately(admin, purgeTargets);

    if (targetOwnerId) {
      await admin
        .from('security_audit_logs')
        .insert({
          actor_id: targetOwnerId,
          event_type: 'nsfw_image_blocked',
          target_type: rawPurpose,
          target_id: body.assetId?.trim() || body.objectKey?.trim() || 'upload',
          metadata: {
            reason: verdict.reason,
            severity: verdict.severity,
            category: verdict.category,
            confidence: verdict.confidence,
            model: geminiRes.model,
            queued: purgeResult.queuedCount,
            purged: purgeResult.purgedCount,
          },
        })
        .then(() => {})
        .catch(() => {});
    }

    logStructured('warn', 'nsfw_image_blocked', {
      requestType: `moderate_image_${rawPurpose}`,
      outcome: 'blocked',
      count: 1,
    });

    const blockMessageByCategory: Record<string, string> = {
      minor_safety: '規約違反の画像（未成年の性的描写等）が検出されたためアップロードできません。',
      extreme_gore: '暴力・グロテスクな表現を含む画像はアップロードできません。',
      hentai_explicit: '性的なイラスト・露骨な表現を含む画像はアップロードできません。',
      nudity: '性的な表現・露出を含む不適切な画像が検出されたためアップロードできません。',
      explicit: '性的な表現・露出を含む不適切な画像が検出されたためアップロードできません。',
      sexual_content: '性的な表現・露出を含む不適切な画像が検出されたためアップロードできません。',
    };
    const errorMessageJa =
      blockMessageByCategory[verdict.category] ??
      '性的な表現・露出を含む不適切な画像が検出されたためアップロードできません。';

    return jsonResponse(
      {
        ok: false,
        is_nsfw: true,
        code: 'NSFW_IMAGE_BLOCKED',
        severity: verdict.severity,
        category: verdict.category,
        confidence: verdict.confidence,
        reason: verdict.reason,
        queuedCount: purgeResult.queuedCount,
        purgedCount: purgeResult.purgedCount,
        error: errorMessageJa,
      },
      422
    );
  } catch {
    return jsonResponse({ ok: false, error: 'INTERNAL_ERROR' }, 500);
  }
});
