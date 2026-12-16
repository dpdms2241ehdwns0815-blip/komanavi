// Supabase Edge Function: admin-moderation
// Admin-only 1-tap moderation actions:
//   - delete_content_and_purge: Permanently deletes a post/feed/group AND enqueues/purges R2 & Storage media
//   - ban_user: Permanently bans a user in Supabase Auth (`ban_duration: 876000h`), revokes tokens/pings, optionally deletes offending content
// Deploy: npx supabase functions deploy admin-moderation --no-verify-jwt

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import {
  enqueueAndPurgeMediaImmediately,
  extractMediaTargetsFromStrings,
  type PurgeTargetItem,
} from '../_shared/mediaPurge.ts';
import {
  BASE_CORS_HEADERS,
  jsonResponse,
  verifySupabaseUserJwt,
} from '../_shared/security.ts';
import { logStructured } from '../_shared/structuredLog.ts';

type ContentTargetType = 'post' | 'feed' | 'group';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractOpenChatMediaRefsFromBody(rawBody: string): string[] {
  const clean = (rawBody ?? '').trim();
  const prefix = clean.startsWith('__KN_CHAT_V1__:')
    ? '__KN_CHAT_V1__:'
    : clean.startsWith('__KNM__:')
      ? '__KNM__:'
      : null;
  if (!prefix) {
    return clean.includes('r2chat:') ? [clean] : [];
  }
  try {
    const parsed = JSON.parse(clean.slice(prefix.length)) as Record<string, unknown>;
    const refs: string[] = [];
    const mu = parsed.mu ?? parsed.mediaUrl;
    if (typeof mu === 'string' && mu.trim()) refs.push(mu.trim());
    const mus = parsed.mus ?? parsed.mediaUrls;
    if (Array.isArray(mus)) {
      for (const item of mus) {
        if (typeof item === 'string' && item.trim()) refs.push(item.trim());
      }
    }
    return refs;
  } catch {
    return [];
  }
}

async function deleteContentAndPurgeR2(
  admin: SupabaseClient,
  adminUserId: string,
  targetType: ContentTargetType,
  targetId: string
): Promise<{
  ok: true;
  ownerId: string | null;
  queuedCount: number;
  purgedCount: number;
} | { ok: false; status: number; error: string }> {
  let ownerId: string | null = null;
  const targets: PurgeTargetItem[] = [];

  if (targetType === 'post') {
    const { data: post } = await admin
      .from('posts')
      .select('id, author_id, images')
      .eq('id', targetId)
      .maybeSingle();
    if (!post) return { ok: false, status: 404, error: 'POST_NOT_FOUND' };
    ownerId = typeof post.author_id === 'string' ? post.author_id : null;

    const rawImages = Array.isArray(post.images) ? post.images : [];
    const stringRefs: string[] = [];
    for (const img of rawImages) {
      if (typeof img === 'string') {
        stringRefs.push(img);
        continue;
      }
      if (img && typeof img === 'object') {
        const rec = img as Record<string, unknown>;
        const assetId = typeof rec.assetId === 'string' ? rec.assetId : null;
        const objectKey = typeof rec.objectKey === 'string' ? rec.objectKey : null;
        const thumbKey = typeof rec.thumbKey === 'string' ? rec.thumbKey : null;
        if (objectKey) {
          targets.push({
            ownerId,
            assetId,
            objectKey,
            thumbKey,
            bucketType: objectKey.startsWith('chat/') ? 'chat_private' : 'public',
          });
        } else {
          if (typeof rec.url === 'string') stringRefs.push(rec.url);
          if (typeof rec.thumbUrl === 'string') stringRefs.push(rec.thumbUrl);
        }
      }
    }
    targets.push(...extractMediaTargetsFromStrings(stringRefs, ownerId));

    const { error: delErr } = await admin.from('posts').delete().eq('id', targetId);
    if (delErr) return { ok: false, status: 500, error: 'POST_DELETE_FAILED' };
  } else if (targetType === 'feed') {
    const { data: feed } = await admin
      .from('campus_feed_posts')
      .select('id, author_id, photo_url, photo_urls')
      .eq('id', targetId)
      .maybeSingle();
    if (!feed) return { ok: false, status: 404, error: 'FEED_NOT_FOUND' };
    ownerId = typeof feed.author_id === 'string' ? feed.author_id : null;

    const refs: Array<string | null | undefined> = [
      typeof feed.photo_url === 'string' ? feed.photo_url : null,
      ...(Array.isArray(feed.photo_urls)
        ? feed.photo_urls.filter((x): x is string => typeof x === 'string')
        : []),
    ];
    targets.push(...extractMediaTargetsFromStrings(refs, ownerId));

    const { error: delErr } = await admin.from('campus_feed_posts').delete().eq('id', targetId);
    if (delErr) return { ok: false, status: 500, error: 'FEED_DELETE_FAILED' };
  } else if (targetType === 'group') {
    const { data: group } = await admin
      .from('campus_groups')
      .select('id, host_user_id, cover_image_url')
      .eq('id', targetId)
      .maybeSingle();
    if (!group) return { ok: false, status: 404, error: 'GROUP_NOT_FOUND' };
    ownerId = typeof group.host_user_id === 'string' ? group.host_user_id : null;

    const { data: msgRows } = await admin
      .from('campus_group_messages')
      .select('body')
      .eq('group_id', targetId)
      .limit(500);
    const refs: Array<string | null | undefined> = [
      typeof group.cover_image_url === 'string' ? group.cover_image_url : null,
    ];
    for (const row of (msgRows ?? []) as Array<{ body?: string | null }>) {
      if (row.body) refs.push(...extractOpenChatMediaRefsFromBody(row.body));
    }
    targets.push(...extractMediaTargetsFromStrings(refs, ownerId));

    const { error: delErr } = await admin.from('campus_groups').delete().eq('id', targetId);
    if (delErr) return { ok: false, status: 500, error: 'GROUP_DELETE_FAILED' };
  } else {
    return { ok: false, status: 400, error: 'INVALID_TARGET_TYPE' };
  }

  const purgeRes = await enqueueAndPurgeMediaImmediately(admin, targets);

  await admin
    .from('security_audit_logs')
    .insert({
      actor_id: adminUserId,
      event_type: 'admin_delete_content',
      target_type: targetType,
      target_id: targetId,
      metadata: {
        owner_id: ownerId,
        queued: purgeRes.queuedCount,
        purged: purgeRes.purgedCount,
      },
    })
    .then(() => {})
    .catch(() => {});

  return {
    ok: true,
    ownerId,
    queuedCount: purgeRes.queuedCount,
    purgedCount: purgeRes.purgedCount,
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: BASE_CORS_HEADERS });
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
  }

  try {
    const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
    const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ ok: false, error: 'CONFIG_MISSING' }, 503);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const auth = await verifySupabaseUserJwt(req, admin);
    if (!auth.ok) return auth.response;

    const cleanEmail = (auth.email ?? '').trim().toLowerCase();
    if (!auth.isAdmin || cleanEmail === 'reviewer@komanavi.app') {
      return jsonResponse({ ok: false, error: 'ADMIN_REQUIRED' }, 403);
    }

    const body = (await req.json().catch(() => ({}))) as {
      action?: string;
      targetType?: ContentTargetType;
      targetId?: string;
      userId?: string;
      reason?: string;
      alsoDeleteContent?: { targetType?: ContentTargetType; targetId?: string };
    };

    const action = String(body.action ?? '').trim();

    if (action === 'delete_content_and_purge') {
      const targetType = body.targetType;
      const targetId = String(body.targetId ?? '').trim();
      if (
        (targetType !== 'post' && targetType !== 'feed' && targetType !== 'group') ||
        !UUID_RE.test(targetId)
      ) {
        return jsonResponse({ ok: false, error: 'INVALID_TARGET' }, 400);
      }

      const res = await deleteContentAndPurgeR2(admin, auth.userId, targetType, targetId);
      if (!res.ok) {
        return jsonResponse({ ok: false, error: res.error }, res.status);
      }
      logStructured('info', 'admin_content_deleted_and_purged', {
        requestType: `admin_delete_${targetType}`,
        outcome: 'deleted',
        count: 1,
      });
      return jsonResponse({
        ok: true,
        targetType,
        targetId,
        queuedCount: res.queuedCount,
        purgedCount: res.purgedCount,
      });
    }

    if (action === 'ban_user') {
      const targetUserId = String(body.userId ?? '').trim();
      if (!UUID_RE.test(targetUserId)) {
        return jsonResponse({ ok: false, error: 'INVALID_USER_ID' }, 400);
      }
      if (targetUserId === auth.userId) {
        return jsonResponse({ ok: false, error: 'CANNOT_BAN_SELF' }, 400);
      }

      const { data: targetUserData } = await admin.auth.admin.getUserById(targetUserId);
      if (targetUserData?.user?.app_metadata?.role === 'admin') {
        return jsonResponse({ ok: false, error: 'CANNOT_BAN_ADMIN' }, 403);
      }

      const { error: banErr } = await admin.auth.admin.updateUserById(targetUserId, {
        ban_duration: '876000h', // ~100 years permanent ban
      });
      if (banErr) {
        return jsonResponse({ ok: false, error: 'AUTH_BAN_FAILED' }, 500);
      }

      await Promise.allSettled([
        admin
          .from('student_profiles')
          .update({
            strike_count: 99,
            posting_restricted_until: '2099-12-31T23:59:59Z',
          })
          .eq('user_id', targetUserId),
        admin.from('push_tokens').delete().eq('user_id', targetUserId),
        admin.from('location_pings').delete().eq('user_id', targetUserId),
      ]);

      let deleteSummary: { queuedCount: number; purgedCount: number } | null = null;
      if (
        body.alsoDeleteContent &&
        (body.alsoDeleteContent.targetType === 'post' ||
          body.alsoDeleteContent.targetType === 'feed' ||
          body.alsoDeleteContent.targetType === 'group') &&
        UUID_RE.test(String(body.alsoDeleteContent.targetId ?? ''))
      ) {
        const delRes = await deleteContentAndPurgeR2(
          admin,
          auth.userId,
          body.alsoDeleteContent.targetType,
          String(body.alsoDeleteContent.targetId)
        );
        if (delRes.ok) {
          deleteSummary = {
            queuedCount: delRes.queuedCount,
            purgedCount: delRes.purgedCount,
          };
        }
      }

      await admin
        .from('security_audit_logs')
        .insert({
          actor_id: auth.userId,
          event_type: 'admin_ban_user',
          target_type: 'user',
          target_id: targetUserId,
          metadata: {
            reason: (body.reason ?? 'admin_moderation_ban').slice(0, 200),
            also_deleted: Boolean(deleteSummary),
          },
        })
        .then(() => {})
        .catch(() => {});

      logStructured('info', 'admin_user_banned', {
        requestType: 'admin_ban_user',
        outcome: 'banned',
        count: 1,
      });

      return jsonResponse({
        ok: true,
        bannedUserId: targetUserId,
        deletedContent: deleteSummary,
      });
    }

    return jsonResponse({ ok: false, error: 'UNSUPPORTED_ACTION' }, 400);
  } catch {
    return jsonResponse({ ok: false, error: 'INTERNAL_ERROR' }, 500);
  }
});
