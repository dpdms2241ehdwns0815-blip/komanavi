// =============================================================================
// KomaNavi Edge Function: guest-board-action
//   Guests are read-only on general official boards (`create_post` and
//   `add_comment` return 403 `GUEST_READ_ONLY` requiring `.ac.jp` auth).
//   Self-deletion (`delete_post` / `delete_comment`) remains available strictly
//   for legacy items created by the same `guest_device_hash`.
// =============================================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import {
  BASE_CORS_HEADERS,
  jsonResponse,
  sha256Hex,
} from '../_shared/security.ts';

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

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: 'INVALID_JSON' }, 400);
  }

  const action = String(body.action ?? '').trim();
  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

  // ---------------------------------------------------------------------------
  // 1) CREATE POST / ADD COMMENT (Read-only for guests — requires .ac.jp auth)
  // ---------------------------------------------------------------------------
  if (action === 'create_post' || action === 'add_comment') {
    return jsonResponse(
      {
        ok: false,
        code: 'GUEST_READ_ONLY',
        error: '掲示板への投稿・コメントには在学生認証（.ac.jp）が必要です。',
      },
      403
    );
  }

  // ---------------------------------------------------------------------------
  // 2) DELETE OWN LEGACY GUEST POST / COMMENT (same deviceHash only)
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
