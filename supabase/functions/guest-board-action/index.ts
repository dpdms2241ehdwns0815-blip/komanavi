// =============================================================================
// KomaNavi Edge Function: guest-board-action
//   Server-validated anonymous-only posting, commenting, and self-deletion for
//   unauthenticated guests on general official boards.
//   Security invariants:
//   - Direct `anon` table writes remain denied; all writes go through here.
//   - Guests are ALWAYS forced to `is_anonymous = true` (`author_id = null`).
//   - `フリマ・譲ります` and minor boards are strictly forbidden (`403`).
//   - Strict per-device + per-IP HMAC rate limits via `check_rate_limit_v10`:
//       * create_post:  3 / hour,  8 / day
//       * add_comment: 10 / hour, 30 / day
//   - Images capped at max 2, validated against configured R2 public base URL,
//     and linked `media_assets` are confirmed strictly AFTER DB insert succeeds.
// =============================================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import {
  BASE_CORS_HEADERS,
  enforceRateLimit,
  getClientIp,
  jsonResponse,
  sha256Hex,
} from '../_shared/security.ts';

const GUEST_MAX_IMAGES_PER_POST = 2;
const FORBIDDEN_BOARD_RE = /(フリマ|譲ります|譲渡)/;
const MODERATION_PATTERNS: RegExp[] = [
  /(セフレ|せふれ|ワンナイト|わんないと|ヤリモク|やりもく|ホテル行こ|ホテルいか|体目的|エッチしよ)/i,
  /(出会い系|異性紹介|恋人募集中|彼氏募集中|彼女募集中|恋活マッチング)/i,
  /(パパ活|ぱぱかつ|ママ活|ままかつ|援助交際|援交|割り切り|わりきり|プチ援助|お手当|おてあて|ホ別|ゴム有|生で)/i,
  /(副業紹介|日給[0-9０-９]+万|簡単に稼げ|不労所得|投資サロン|バイナリーオプション|マルチ商法|ねずみ講|ネズミ講|ネットワークビジネス)/i,
  /(闇バイト|ヤミバイト|やみばいと|受け子|出し子|口座買取|口座売買|大麻|違法薬物|テスト代行|レポート代行|代筆します)/i,
  /(死ね|しね|殺す|ころす|キモい|きもい|クズ|くず|ブス|デブ|自殺しろ)/i,
];

function containsBlockedContent(text: string): boolean {
  const normalized = text.normalize('NFKC');
  return MODERATION_PATTERNS.some((re) => re.test(normalized));
}

function sanitizeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

interface SanitizedGuestImage {
  url: string;
  thumbUrl?: string;
  objectKey?: string;
  assetId?: string;
  mode: 'standard';
  width?: number;
  height?: number;
  bytes?: number;
}

function sanitizeGuestImages(raw: unknown, allowedPublicBase: string): SanitizedGuestImage[] {
  if (!Array.isArray(raw)) return [];
  const out: SanitizedGuestImage[] = [];
  const basePrefix = allowedPublicBase.replace(/\/+$/, '');
  for (const item of raw) {
    if (out.length >= GUEST_MAX_IMAGES_PER_POST) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const url = sanitizeHttpsUrl(rec.url);
    if (!url) continue;
    if (basePrefix && !url.startsWith(`${basePrefix}/`)) continue;
    const thumbUrl = sanitizeHttpsUrl(rec.thumbUrl);
    if (thumbUrl && basePrefix && !thumbUrl.startsWith(`${basePrefix}/`)) continue;
    const assetId =
      typeof rec.assetId === 'string' && /^[0-9a-f-]{36}$/i.test(rec.assetId.trim())
        ? rec.assetId.trim()
        : undefined;
    const objectKey =
      typeof rec.objectKey === 'string' && rec.objectKey.startsWith('board/guest/') && !rec.objectKey.includes('..')
        ? rec.objectKey.slice(0, 240)
        : undefined;
    out.push({
      url,
      ...(thumbUrl ? { thumbUrl } : {}),
      ...(objectKey ? { objectKey } : {}),
      ...(assetId ? { assetId } : {}),
      mode: 'standard',
      ...(typeof rec.width === 'number' && rec.width > 0 && rec.width <= 4096 ? { width: Math.round(rec.width) } : {}),
      ...(typeof rec.height === 'number' && rec.height > 0 && rec.height <= 4096 ? { height: Math.round(rec.height) } : {}),
      ...(typeof rec.bytes === 'number' && rec.bytes > 0 && rec.bytes <= 180_000 ? { bytes: Math.round(rec.bytes) } : {}),
    });
  }
  return out;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: BASE_CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
  const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ ok: false, error: 'SERVER_MISCONFIGURED' }, 500);
  }

  const rawDeviceId = (req.headers.get('x-guest-device-id') ?? '').trim();
  if (rawDeviceId.length < 16 || rawDeviceId.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(rawDeviceId)) {
    return jsonResponse({ ok: false, code: 'INVALID_GUEST_DEVICE', error: '端末識別子が無効です。' }, 400);
  }

  const deviceHash = await sha256Hex(`komanavi-guest:${rawDeviceId}`);
  const clientIp = getClientIp(req);

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: 'INVALID_JSON' }, 400);
  }

  const action = String(body.action ?? '').trim();
  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
  const r2PublicBase = (Deno.env.get('R2_PUBLIC_MEDIA_URL') ?? 'https://media.komanavi.app').trim();

  // ---------------------------------------------------------------------------
  // 1) CREATE POST (anonymous-only, general official boards only)
  // ---------------------------------------------------------------------------
  if (action === 'create_post') {
    const universityId = String(body.universityId ?? '').trim();
    const boardName = String(body.boardName ?? '').trim();
    const title = String(body.title ?? '').trim().slice(0, 80);
    const content = String(body.body ?? '').trim().slice(0, 2000);
    const courseTag = String(body.courseTag ?? '').trim().replace(/^#+/, '').slice(0, 40);
    const embedUrl = sanitizeHttpsUrl(body.embedUrl);
    const images = sanitizeGuestImages(body.images, r2PublicBase);

    if (!universityId || !boardName || !title || !content) {
      return jsonResponse({ ok: false, code: 'MISSING_FIELDS', error: 'タイトルと本文を入力してください。' }, 400);
    }
    if (FORBIDDEN_BOARD_RE.test(boardName)) {
      return jsonResponse(
        { ok: false, code: 'GUEST_BOARD_FORBIDDEN', error: 'フリマ・譲渡掲示板への投稿は在学生認証が必要です。' },
        403
      );
    }
    if (containsBlockedContent(`${title}\n${content}`)) {
      return jsonResponse(
        { ok: false, code: 'CONTENT_MODERATION_BLOCKED', error: 'ガイドラインに違反する表現が含まれているため投稿できません。' },
        400
      );
    }

    // Strict server-side rate limits (device + IP)
    const rlDevHour = await enforceRateLimit(
      admin,
      `guest_post:dev:${deviceHash}:1h`,
      3,
      3600,
      '投稿の上限に達しました。しばらく待ってから試してください。'
    );
    if (rlDevHour) return rlDevHour;
    const rlIpHour = await enforceRateLimit(
      admin,
      `guest_post:ip:${clientIp}:1h`,
      6,
      3600,
      '投稿の上限に達しました。しばらく待ってから試してください。'
    );
    if (rlIpHour) return rlIpHour;
    const rlDevDay = await enforceRateLimit(
      admin,
      `guest_post:dev:${deviceHash}:24h`,
      8,
      86400,
      '本日の投稿上限に達しました。'
    );
    if (rlDevDay) return rlDevDay;

    // Resolve official non-minor board for university
    const { data: boardRow, error: boardErr } = await admin
      .from('boards')
      .select('id, name, is_minor')
      .eq('university_id', universityId)
      .eq('name', boardName)
      .limit(1)
      .maybeSingle();

    if (boardErr || !boardRow || boardRow.is_minor || FORBIDDEN_BOARD_RE.test(boardRow.name)) {
      return jsonResponse(
        { ok: false, code: 'GUEST_BOARD_FORBIDDEN', error: 'この掲示板への投稿は在学生認証が必要です。' },
        403
      );
    }

    // Verify any guest image assetIds belong to this deviceHash
    const assetIds = images.map((img) => img.assetId).filter((id): id is string => Boolean(id));
    if (assetIds.length > 0) {
      const { data: ownedAssets } = await admin
        .from('media_assets')
        .select('id')
        .in('id', assetIds)
        .eq('guest_device_hash', deviceHash)
        .eq('purpose', 'board');
      const ownedSet = new Set((ownedAssets ?? []).map((a) => String((a as { id: string }).id)));
      for (const id of assetIds) {
        if (!ownedSet.has(id)) {
          return jsonResponse({ ok: false, code: 'INVALID_GUEST_ASSET', error: '画像情報の確認に失敗しました。' }, 403);
        }
      }
    }

    const finalBody = courseTag ? `${content}\n\n[講義:${courseTag}]` : content;
    const { data: inserted, error: insErr } = await admin
      .from('posts')
      .insert({
        university_id: universityId,
        board_id: boardRow.id,
        author_id: null,
        guest_device_hash: deviceHash,
        is_anonymous: true,
        anon_map: {},
        title,
        body: finalBody,
        images,
        embed_url: embedUrl,
        hashtags: courseTag ? [courseTag] : [],
        circle_badge: 'none',
      })
      .select('id, created_at')
      .single();

    if (insErr || !inserted) {
      return jsonResponse({ ok: false, code: 'POST_INSERT_FAILED', error: '投稿を保存できませんでした。' }, 500);
    }

    // Confirm pending guest media_assets strictly AFTER post insert
    if (assetIds.length > 0) {
      await admin
        .from('media_assets')
        .update({ status: 'attached', updated_at: new Date().toISOString() })
        .in('id', assetIds)
        .eq('guest_device_hash', deviceHash);
    }

    return jsonResponse({
      ok: true,
      postId: inserted.id,
      createdAt: inserted.created_at,
    });
  }

  // ---------------------------------------------------------------------------
  // 2) ADD COMMENT (anonymous-only, general official boards only)
  // ---------------------------------------------------------------------------
  if (action === 'add_comment') {
    const postId = String(body.postId ?? '').trim();
    const universityId = String(body.universityId ?? '').trim();
    const text = String(body.text ?? '').trim().slice(0, 500);
    const replyToLabel = String(body.replyToLabel ?? '').trim().slice(0, 32);

    if (!postId || !universityId || !text || !/^[0-9a-f-]{36}$/i.test(postId)) {
      return jsonResponse({ ok: false, code: 'MISSING_FIELDS', error: 'コメントを入力してください。' }, 400);
    }
    if (containsBlockedContent(text)) {
      return jsonResponse(
        { ok: false, code: 'CONTENT_MODERATION_BLOCKED', error: 'ガイドラインに違反する表現が含まれているため送信できません。' },
        400
      );
    }

    const rlDevHour = await enforceRateLimit(
      admin,
      `guest_comment:dev:${deviceHash}:1h`,
      10,
      3600,
      'コメントの上限に達しました。しばらく待ってから試してください。'
    );
    if (rlDevHour) return rlDevHour;
    const rlIpHour = await enforceRateLimit(
      admin,
      `guest_comment:ip:${clientIp}:1h`,
      20,
      3600,
      'コメントの上限に達しました。しばらく待ってから試してください。'
    );
    if (rlIpHour) return rlIpHour;
    const rlDevDay = await enforceRateLimit(
      admin,
      `guest_comment:dev:${deviceHash}:24h`,
      30,
      86400,
      '本日のコメント上限に達しました。'
    );
    if (rlDevDay) return rlDevDay;

    const { data: postRow, error: postErr } = await admin
      .from('posts')
      .select('id, university_id, board_id, guest_device_hash, anon_map, comment_count, is_blinded, boards!inner(name, is_minor)')
      .eq('id', postId)
      .eq('university_id', universityId)
      .eq('is_blinded', false)
      .maybeSingle();

    if (postErr || !postRow) {
      return jsonResponse({ ok: false, code: 'POST_NOT_FOUND', error: '投稿が見つかりませんでした。' }, 404);
    }

    const boardInfo = Array.isArray(postRow.boards) ? postRow.boards[0] : postRow.boards;
    if (!boardInfo || boardInfo.is_minor || FORBIDDEN_BOARD_RE.test(String(boardInfo.name ?? ''))) {
      return jsonResponse(
        { ok: false, code: 'GUEST_BOARD_FORBIDDEN', error: 'この掲示板へのコメントは在学生認証が必要です。' },
        403
      );
    }

    const isOp = Boolean(postRow.guest_device_hash && postRow.guest_device_hash === deviceHash);
    const anonMap =
      postRow.anon_map && typeof postRow.anon_map === 'object' && !Array.isArray(postRow.anon_map)
        ? { ...(postRow.anon_map as Record<string, number>) }
        : {};
    const mapKey = `guest:${deviceHash}`;
    let anonLabel = '匿名 · 主';
    let anonNum: number | undefined;
    if (!isOp) {
      if (typeof anonMap[mapKey] === 'number' && anonMap[mapKey] > 0) {
        anonNum = anonMap[mapKey];
      } else {
        const existingNums = Object.values(anonMap).filter((n) => typeof n === 'number' && Number.isFinite(n));
        anonNum = (existingNums.length > 0 ? Math.max(...existingNums) : 0) + 1;
        anonMap[mapKey] = anonNum;
      }
      anonLabel = `匿名${anonNum}`;
    }

    const finalText = replyToLabel ? `@${replyToLabel} ${text}` : text;
    const { data: inserted, error: cErr } = await admin
      .from('post_comments')
      .insert({
        post_id: postId,
        author_id: null,
        guest_device_hash: deviceHash,
        is_anonymous: true,
        anon_label: anonLabel,
        body: finalText,
      })
      .select('id, created_at')
      .single();

    if (cErr || !inserted) {
      return jsonResponse({ ok: false, code: 'COMMENT_INSERT_FAILED', error: 'コメントを送信できませんでした。' }, 500);
    }

    await admin
      .from('posts')
      .update({
        anon_map: anonMap,
        comment_count: Math.max(0, Number(postRow.comment_count ?? 0)) + 1,
      })
      .eq('id', postId);

    return jsonResponse({
      ok: true,
      commentId: inserted.id,
      anonLabel,
      anonNum: isOp ? null : anonNum ?? null,
      isOp,
      createdAt: inserted.created_at,
    });
  }

  // ---------------------------------------------------------------------------
  // 3) DELETE OWN GUEST POST / COMMENT (same deviceHash only)
  // ---------------------------------------------------------------------------
  if (action === 'delete_post') {
    const postId = String(body.postId ?? '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(postId)) {
      return jsonResponse({ ok: false, error: 'INVALID_POST_ID' }, 400);
    }
    const { data: existing } = await admin
      .from('posts')
      .select('id, images')
      .eq('id', postId)
      .eq('guest_device_hash', deviceHash)
      .maybeSingle();
    if (!existing) {
      return jsonResponse({ ok: false, error: 'FORBIDDEN_OR_NOT_FOUND' }, 404);
    }
    const assetIds = Array.isArray(existing.images)
      ? existing.images
          .map((img) => (img && typeof img === 'object' ? (img as { assetId?: unknown }).assetId : null))
          .filter((id): id is string => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id))
      : [];
    const { error: delErr } = await admin
      .from('posts')
      .delete()
      .eq('id', postId)
      .eq('guest_device_hash', deviceHash);
    if (delErr) {
      return jsonResponse({ ok: false, error: 'DELETE_FAILED' }, 500);
    }
    if (assetIds.length > 0) {
      await admin
        .from('media_assets')
        .update({ status: 'deleted', updated_at: new Date().toISOString() })
        .in('id', assetIds)
        .eq('guest_device_hash', deviceHash);
    }
    return jsonResponse({ ok: true });
  }

  if (action === 'delete_comment') {
    const commentId = String(body.commentId ?? '').trim();
    const postId = String(body.postId ?? '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(commentId) || !/^[0-9a-f-]{36}$/i.test(postId)) {
      return jsonResponse({ ok: false, error: 'INVALID_ID' }, 400);
    }
    const { data: deleted, error: delErr } = await admin
      .from('post_comments')
      .delete()
      .eq('id', commentId)
      .eq('post_id', postId)
      .eq('guest_device_hash', deviceHash)
      .select('id');
    if (delErr || !deleted || deleted.length === 0) {
      return jsonResponse({ ok: false, error: 'FORBIDDEN_OR_NOT_FOUND' }, 404);
    }
    const { data: postRow } = await admin
      .from('posts')
      .select('comment_count')
      .eq('id', postId)
      .maybeSingle();
    if (postRow) {
      await admin
        .from('posts')
        .update({ comment_count: Math.max(0, Number(postRow.comment_count ?? 1) - 1) })
        .eq('id', postId);
    }
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ ok: false, error: 'UNSUPPORTED_ACTION' }, 400);
});
