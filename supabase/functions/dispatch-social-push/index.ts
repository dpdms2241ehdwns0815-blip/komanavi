// Supabase Edge Function: dispatch-social-push (v1.0 Verified Social FCM Dispatch)
// Verifies authenticated user JWT + DB membership/relationship/block status before
// fanning out remote push notifications via internal `send-push-notification`.
// Deploy: npx supabase functions deploy dispatch-social-push --no-verify-jwt

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import {
  BASE_CORS_HEADERS,
  enforceRateLimitV10,
  jsonResponse,
  verifySupabaseUserJwt,
} from '../_shared/security.ts';

type SocialPushEventType =
  | 'dm'
  | 'koma_dm'
  | 'group_chat'
  | 'asiato'
  | 'talk_request'
  | 'koma_match';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function clipPreview(raw?: string, maxLen = 90): string {
  const clean = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

async function resolveVerifiedRecipients(params: {
  admin: SupabaseClient;
  senderId: string;
  senderName: string;
  eventType: SocialPushEventType;
  roomId?: string;
  threadId?: string;
  groupId?: string;
  targetUserId?: string;
  previewText?: string;
}): Promise<{
  ok: boolean;
  code?: string;
  recipients: string[];
  title: string;
  body: string;
  data: Record<string, string>;
}> {
  const { admin, senderId, senderName, eventType, roomId, threadId, groupId, targetUserId, previewText } = params;
  const preview = clipPreview(previewText);

  if (eventType === 'dm') {
    if (!roomId || !UUID_RE.test(roomId)) {
      return { ok: false, code: 'INVALID_ROOM_ID', recipients: [], title: '', body: '', data: {} };
    }
    const { data: members } = await admin
      .from('chat_members')
      .select('user_id')
      .eq('room_id', roomId);
    const ids = (members ?? []).map((m) => String(m.user_id));
    if (!ids.includes(senderId)) {
      return { ok: false, code: 'FORBIDDEN_NOT_MEMBER', recipients: [], title: '', body: '', data: {} };
    }
    return {
      ok: true,
      recipients: ids.filter((id) => id !== senderId),
      title: `${senderName}さんからメッセージ`,
      body: preview || '新しいメッセージが届きました。',
      data: { type: 'dm', targetTab: '4', roomId },
    };
  }

  if (eventType === 'koma_dm') {
    if (!threadId || !UUID_RE.test(threadId)) {
      return { ok: false, code: 'INVALID_THREAD_ID', recipients: [], title: '', body: '', data: {} };
    }
    const { data: thread } = await admin
      .from('komatomo_threads')
      .select('id, user_a, user_b')
      .eq('id', threadId)
      .maybeSingle();
    if (!thread || (thread.user_a !== senderId && thread.user_b !== senderId)) {
      return { ok: false, code: 'FORBIDDEN_NOT_PARTICIPANT', recipients: [], title: '', body: '', data: {} };
    }
    const peerId = thread.user_a === senderId ? String(thread.user_b) : String(thread.user_a);
    return {
      ok: true,
      recipients: peerId !== senderId ? [peerId] : [],
      title: `${senderName}さん（コマ友トーク）`,
      body: preview || '新しいメッセージが届きました。',
      data: { type: 'koma_dm', targetTab: '3', threadId },
    };
  }

  if (eventType === 'group_chat') {
    if (!groupId || !UUID_RE.test(groupId)) {
      return { ok: false, code: 'INVALID_GROUP_ID', recipients: [], title: '', body: '', data: {} };
    }
    const [{ data: groupRow }, { data: members }] = await Promise.all([
      admin.from('campus_groups').select('id, host_user_id, title').eq('id', groupId).maybeSingle(),
      admin.from('campus_group_members').select('user_id, is_active').eq('group_id', groupId).eq('is_active', true),
    ]);
    if (!groupRow) {
      return { ok: false, code: 'GROUP_NOT_FOUND', recipients: [], title: '', body: '', data: {} };
    }
    const memberIds = (members ?? []).map((m) => String(m.user_id));
    if (groupRow.host_user_id !== senderId && !memberIds.includes(senderId)) {
      return { ok: false, code: 'FORBIDDEN_NOT_GROUP_MEMBER', recipients: [], title: '', body: '', data: {} };
    }
    return {
      ok: true,
      recipients: memberIds.filter((id) => id !== senderId),
      title: groupRow.title || 'グループチャット',
      body: preview ? `${senderName}: ${preview}` : `${senderName}さんがメッセージを送信しました。`,
      data: { type: 'group_chat', targetTab: '3', groupId },
    };
  }

  if (!targetUserId || !UUID_RE.test(targetUserId) || targetUserId === senderId) {
    return { ok: false, code: 'INVALID_TARGET_USER', recipients: [], title: '', body: '', data: {} };
  }

  if (eventType === 'asiato') {
    const [{ data: v10Fp }, { data: legacyFp }] = await Promise.all([
      admin
        .from('koma_footprints')
        .select('id')
        .eq('viewer_user_id', senderId)
        .eq('target_user_id', targetUserId)
        .limit(1)
        .maybeSingle(),
      admin
        .from('komatomo_footprints')
        .select('id')
        .eq('visitor_id', senderId)
        .eq('target_id', targetUserId)
        .limit(1)
        .maybeSingle(),
    ]);
    if (!v10Fp && !legacyFp) {
      return { ok: false, code: 'FORBIDDEN_NO_FOOTPRINT', recipients: [], title: '', body: '', data: {} };
    }
    return {
      ok: true,
      recipients: [targetUserId],
      title: '新しい足あとがつきました',
      body: `${senderName}さんがあなたのプロフィールを閲覧しました。`,
      data: { type: 'asiato', targetTab: '3', profileId: senderId },
    };
  }

  if (eventType === 'talk_request') {
    const [{ data: iceReq }, { data: likeRow }] = await Promise.all([
      admin
        .from('campus_icebreaker_requests')
        .select('id')
        .eq('sender_id', senderId)
        .eq('recipient_id', targetUserId)
        .limit(1)
        .maybeSingle(),
      admin
        .from('komatomo_likes')
        .select('from_user_id')
        .eq('from_user_id', senderId)
        .eq('to_user_id', targetUserId)
        .limit(1)
        .maybeSingle(),
    ]);
    if (!iceReq && !likeRow) {
      return { ok: false, code: 'FORBIDDEN_NO_REQUEST', recipients: [], title: '', body: '', data: {} };
    }
    return {
      ok: true,
      recipients: [targetUserId],
      title: 'トークリクエストが届きました',
      body: preview ? `${senderName}さん: ${preview}` : `${senderName}さんからトークリクエストが届きました。`,
      data: { type: 'talk_request', targetTab: '3', profileId: senderId },
    };
  }

  // koma_match
  const [userA, userB] = senderId < targetUserId ? [senderId, targetUserId] : [targetUserId, senderId];
  const [{ data: thread }, { data: reqStatus }] = await Promise.all([
    admin.from('komatomo_threads').select('id').eq('user_a', userA).eq('user_b', userB).maybeSingle(),
    admin
      .from('koma_talk_request_statuses')
      .select('status')
      .eq('user_id', senderId)
      .eq('profile_id', targetUserId)
      .eq('status', 'accepted')
      .maybeSingle(),
  ]);
  if (!thread && !reqStatus) {
    return { ok: false, code: 'FORBIDDEN_NO_MATCH', recipients: [], title: '', body: '', data: {} };
  }
  return {
    ok: true,
    recipients: [targetUserId],
    title: 'コマ友マッチが成立しました',
    body: `${senderName}さんとトークできるようになりました。`,
    data: {
      type: 'koma_match',
      targetTab: '3',
      profileId: senderId,
      ...(thread?.id ? { threadId: String(thread.id) } : {}),
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: BASE_CORS_HEADERS });
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim().replace(/\/$/, '');
    const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
    const internalCronSecret = (Deno.env.get('INTERNAL_CRON_SECRET') ?? '').trim();

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ ok: false, error: 'CONFIG_MISSING' }, 500);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const authRes = await verifySupabaseUserJwt(req, admin);
    if (!authRes.ok) return authRes.response;
    if (authRes.isInternalAdmin || !UUID_RE.test(authRes.userId)) {
      return jsonResponse({ ok: false, code: 'USER_JWT_REQUIRED', error: 'User JWT required' }, 401);
    }

    if (!authRes.isMaster) {
      const rateBlocked = await enforceRateLimitV10(
        admin,
        `social_push:${authRes.userId}`,
        40,
        60,
        '通知送信が多すぎます。少し待ってから再試行してください。'
      );
      if (rateBlocked) return rateBlocked;
    }

    const body = (await req.json().catch(() => ({}))) as {
      eventType?: SocialPushEventType;
      roomId?: string;
      threadId?: string;
      groupId?: string;
      targetUserId?: string;
      previewText?: string;
    };

    const eventType = body.eventType;
    if (
      eventType !== 'dm' &&
      eventType !== 'koma_dm' &&
      eventType !== 'group_chat' &&
      eventType !== 'asiato' &&
      eventType !== 'talk_request' &&
      eventType !== 'koma_match'
    ) {
      return jsonResponse({ ok: false, code: 'INVALID_EVENT_TYPE', error: 'Invalid eventType' }, 400);
    }

    const { data: senderRow } = await admin
      .from('users')
      .select('nickname')
      .eq('id', authRes.userId)
      .maybeSingle();
    const senderName = (senderRow?.nickname ?? '').trim() || 'キャンパスメンバー';

    const resolved = await resolveVerifiedRecipients({
      admin,
      senderId: authRes.userId,
      senderName,
      eventType,
      roomId: body.roomId,
      threadId: body.threadId,
      groupId: body.groupId,
      targetUserId: body.targetUserId,
      previewText: body.previewText,
    });

    if (!resolved.ok) {
      return jsonResponse({ ok: false, code: resolved.code || 'FORBIDDEN', error: 'Forbidden' }, 403);
    }

    const candidateIds = Array.from(new Set(resolved.recipients.filter((id) => id && id !== authRes.userId)));
    if (candidateIds.length === 0) {
      return jsonResponse({ ok: true, attempted: 0, sent: 0 }, 200);
    }

    // Respect bidirectional blocks (user_blocks matches by userId or nickname)
    const { data: blocks } = await admin
      .from('user_blocks')
      .select('blocker_id, blocked_label')
      .in('blocker_id', [authRes.userId, ...candidateIds]);

    const { data: candidateUsers } = await admin
      .from('users')
      .select('id, nickname')
      .in('id', candidateIds);
    const nickById = new Map<string, string>();
    for (const u of candidateUsers ?? []) {
      nickById.set(String(u.id), String(u.nickname ?? '').trim());
    }

    const blockedBySender = new Set<string>();
    const blockersOfSender = new Set<string>();
    for (const b of blocks ?? []) {
      const blocker = String(b.blocker_id ?? '');
      const label = String(b.blocked_label ?? '').trim();
      if (blocker === authRes.userId && label) blockedBySender.add(label);
      if (blocker !== authRes.userId && (label === authRes.userId || (senderName && label === senderName))) {
        blockersOfSender.add(blocker);
      }
    }

    const unblockedIds = candidateIds.filter((uid) => {
      if (blockersOfSender.has(uid)) return false;
      const nick = nickById.get(uid) ?? '';
      if (blockedBySender.has(uid) || (nick && blockedBySender.has(nick))) return false;
      return true;
    });

    if (unblockedIds.length === 0) {
      return jsonResponse({ ok: true, attempted: 0, sent: 0 }, 200);
    }

    // Narrow to users with registered push tokens before invoking send-push-notification
    const { data: tokenRows } = await admin
      .from('push_tokens')
      .select('user_id')
      .in('user_id', unblockedIds);
    const targetIdsWithToken = Array.from(new Set((tokenRows ?? []).map((t) => String(t.user_id))));
    if (targetIdsWithToken.length === 0) {
      return jsonResponse({ ok: true, attempted: 0, sent: 0 }, 200);
    }

    const endpoint = `${supabaseUrl}/functions/v1/send-push-notification`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${serviceRoleKey}`,
    };
    if (internalCronSecret) headers['X-Internal-Secret'] = internalCronSecret;

    let attempted = 0;
    let sent = 0;
    for (let i = 0; i < targetIdsWithToken.length; i += 8) {
      const batch = targetIdsWithToken.slice(i, i + 8);
      const settled = await Promise.allSettled(
        batch.map(async (targetUserId) => {
          attempted += 1;
          const res = await fetch(endpoint, {
            method: 'POST',
            signal: AbortSignal.timeout(8_000),
            headers,
            body: JSON.stringify({
              targetUserId,
              kind: eventType,
              title: resolved.title,
              message: resolved.body,
              data: resolved.data,
            }),
          });
          if (!res.ok) return 0;
          const json = (await res.json().catch(() => null)) as { ok?: boolean; sent?: number } | null;
          return json?.ok ? Number(json.sent ?? 0) : 0;
        })
      );
      for (const s of settled) {
        if (s.status === 'fulfilled') sent += s.value;
      }
    }

    return jsonResponse({ ok: true, attempted, sent }, 200);
  } catch (err) {
    console.error('dispatch-social-push: failed', err instanceof Error ? err.name : 'UnknownError');
    return jsonResponse({ ok: false, error: 'SOCIAL_PUSH_DISPATCH_FAILED' }, 500);
  }
});
