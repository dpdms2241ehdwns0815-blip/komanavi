// Supabase Edge Function: dispatch-social-push (v1.0 Verified Social FCM Dispatch)
// Verifies authenticated user JWT + DB membership/relationship/block status before
// fanning out remote push notifications via internal `send-push-notification`.
// Deploy: npx supabase functions deploy dispatch-social-push --no-verify-jwt

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import { logStructured } from '../_shared/structuredLog.ts';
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
  | 'group_join'
  | 'group_event'
  | 'talk_request'
  | 'koma_match'
  | 'post_comment'
  | 'feed_comment'
  | 'post_like'
  | 'koma_id_result'
  | 'support_reply';

const VALID_SOCIAL_EVENT_TYPES = new Set<SocialPushEventType>([
  'dm',
  'koma_dm',
  'group_chat',
  'group_join',
  'group_event',
  'talk_request',
  'koma_match',
  'post_comment',
  'feed_comment',
  'post_like',
  'koma_id_result',
  'support_reply',
]);

const ENGAGEMENT_MILESTONES = [5, 10, 25, 50, 100, 250, 500, 1000];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function clipPreview(raw?: string, maxLen = 64): string {
  const clean = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

async function resolveVerifiedRecipients(params: {
  admin: SupabaseClient;
  senderId: string;
  senderName: string;
  isAdmin: boolean;
  eventType: SocialPushEventType;
  roomId?: string;
  threadId?: string;
  groupId?: string;
  postId?: string;
  ticketId?: string;
  verificationId?: string;
  status?: string;
  targetUserId?: string;
  previewText?: string;
}): Promise<{
  ok: boolean;
  code?: string;
  recipients: string[];
  title: string;
  body: string;
  data: Record<string, string>;
  isAdminSystem?: boolean;
  inAppDraft?: {
    kind: string;
    targetTab: number;
    sourceRefPrefix: string;
  };
}> {
  const {
    admin,
    senderId,
    senderName,
    isAdmin,
    eventType,
    roomId,
    threadId,
    groupId,
    postId,
    ticketId,
    verificationId,
    status,
    targetUserId,
    previewText,
  } = params;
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
      title: senderName,
      body: preview || 'メッセージを送信しました',
      data: { type: 'dm', targetTab: '2', roomId },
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
      title: senderName,
      body: preview || 'メッセージを送信しました',
      data: { type: 'koma_dm', targetTab: '4', threadId, profileId: senderId },
    };
  }

  if (eventType === 'group_chat' || eventType === 'group_join' || eventType === 'group_event') {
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
    const isHost = groupRow.host_user_id === senderId;
    const isMember = memberIds.includes(senderId);
    if (!isHost && !isMember) {
      return { ok: false, code: 'FORBIDDEN_NOT_GROUP_MEMBER', recipients: [], title: '', body: '', data: {} };
    }
    const groupTitle = clipPreview(groupRow.title || 'グループチャット', 28);
    if (eventType === 'group_join') {
      const hostId = String(groupRow.host_user_id ?? '');
      return {
        ok: true,
        recipients: hostId && hostId !== senderId ? [hostId] : [],
        title: groupTitle,
        body: `${senderName}さんが参加しました`,
        data: { type: 'group_join', targetTab: '4', groupId },
        inAppDraft: {
          kind: 'match',
          targetTab: 4,
          sourceRefPrefix: `group:${groupId}:join:${senderId}`,
        },
      };
    }
    if (eventType === 'group_event') {
      const allGroupUsers = Array.from(new Set([String(groupRow.host_user_id ?? ''), ...memberIds])).filter(
        (id) => UUID_RE.test(id) && id !== senderId
      );
      return {
        ok: true,
        recipients: allGroupUsers,
        title: groupTitle,
        body: preview ? `${senderName} · ${preview}` : `${senderName}さんが新しい予定を追加しました`,
        data: { type: 'group_event', targetTab: '4', groupId },
        inAppDraft: {
          kind: 'match',
          targetTab: 4,
          sourceRefPrefix: `group:${groupId}:event:${Date.now()}`,
        },
      };
    }
    return {
      ok: true,
      recipients: memberIds.filter((id) => id !== senderId),
      title: groupTitle,
      body: preview ? `${senderName}: ${preview}` : `${senderName}さんがメッセージを送信`,
      data: { type: 'group_chat', targetTab: '4', groupId },
    };
  }

  if (eventType === 'post_comment') {
    if (!postId || !UUID_RE.test(postId)) {
      return { ok: false, code: 'INVALID_POST_ID', recipients: [], title: '', body: '', data: {} };
    }
    const [{ data: commentRow }, { count: exactComments }, { data: postRow }] = await Promise.all([
      admin
        .from('post_comments')
        .select('id, body')
        .eq('post_id', postId)
        .eq('author_id', senderId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      admin.from('post_comments').select('*', { count: 'exact', head: true }).eq('post_id', postId),
      admin.from('posts').select('id, author_id, title').eq('id', postId).maybeSingle(),
    ]);
    if (!commentRow || !postRow) {
      return { ok: false, code: 'FORBIDDEN_NO_POST_COMMENT', recipients: [], title: '', body: '', data: {} };
    }
    const ownerId = String(postRow.author_id ?? '');
    const totalComments = Number(exactComments ?? 0);
    if (!ENGAGEMENT_MILESTONES.includes(totalComments) || !UUID_RE.test(ownerId) || ownerId === senderId) {
      return { ok: true, recipients: [], title: '', body: '', data: {} };
    }
    const milestoneRef = `post:${postId}:comment:${totalComments}`;
    const { data: alreadyNotified } = await admin
      .from('in_app_notifications')
      .select('id')
      .eq('user_id', ownerId)
      .eq('source_ref', milestoneRef)
      .maybeSingle();
    if (alreadyNotified) {
      return { ok: true, recipients: [], title: '', body: '', data: {} };
    }
    const postTitle = clipPreview(String(postRow.title ?? ''), 24) || '掲示板';
    return {
      ok: true,
      recipients: [ownerId],
      title: postTitle,
      body: `コメントが${totalComments}件に達しました`,
      data: { type: 'post_comment', targetTab: '0', postId },
      inAppDraft: {
        kind: 'reply',
        targetTab: 0,
        sourceRefPrefix: milestoneRef,
      },
    };
  }

  if (eventType === 'post_like') {
    if (!postId || !UUID_RE.test(postId)) {
      return { ok: false, code: 'INVALID_POST_ID', recipients: [], title: '', body: '', data: {} };
    }
    const [{ data: likeRow }, { count: exactCount }, { data: postRow }] = await Promise.all([
      admin.from('post_likes').select('post_id').eq('post_id', postId).eq('user_id', senderId).maybeSingle(),
      admin.from('post_likes').select('*', { count: 'exact', head: true }).eq('post_id', postId),
      admin.from('posts').select('id, author_id, title, like_count').eq('id', postId).maybeSingle(),
    ]);
    if (!likeRow || !postRow) {
      return { ok: false, code: 'FORBIDDEN_NO_POST_LIKE', recipients: [], title: '', body: '', data: {} };
    }
    const ownerId = String(postRow.author_id ?? '');
    const totalLikes = Math.max(Number(postRow.like_count ?? 0), Number(exactCount ?? 0));
    if (!ENGAGEMENT_MILESTONES.includes(totalLikes) || !UUID_RE.test(ownerId) || ownerId === senderId) {
      return { ok: true, recipients: [], title: '', body: '', data: {} };
    }
    const milestoneRef = `post:${postId}:like:${totalLikes}`;
    const { data: alreadyNotified } = await admin
      .from('in_app_notifications')
      .select('id')
      .eq('user_id', ownerId)
      .eq('source_ref', milestoneRef)
      .maybeSingle();
    if (alreadyNotified) {
      return { ok: true, recipients: [], title: '', body: '', data: {} };
    }
    const postTitle = clipPreview(String(postRow.title ?? ''), 24) || '掲示板';
    return {
      ok: true,
      recipients: [ownerId],
      title: postTitle,
      body: `いいねが${totalLikes}件に達しました`,
      data: { type: 'post_like', targetTab: '0', postId },
      inAppDraft: {
        kind: 'like',
        targetTab: 0,
        sourceRefPrefix: milestoneRef,
      },
    };
  }

  if (eventType === 'feed_comment') {
    if (!postId || !UUID_RE.test(postId)) {
      return { ok: false, code: 'INVALID_POST_ID', recipients: [], title: '', body: '', data: {} };
    }
    const [{ data: feedComment }, { count: exactFeedComments }, { data: feedPost }] = await Promise.all([
      admin
        .from('campus_feed_comments')
        .select('id, body')
        .eq('post_id', postId)
        .eq('author_id', senderId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      admin.from('campus_feed_comments').select('*', { count: 'exact', head: true }).eq('post_id', postId),
      admin.from('campus_feed_posts').select('id, author_id, caption').eq('id', postId).maybeSingle(),
    ]);
    if (!feedComment || !feedPost) {
      return { ok: false, code: 'FORBIDDEN_NO_FEED_COMMENT', recipients: [], title: '', body: '', data: {} };
    }
    const ownerId = String(feedPost.author_id ?? '');
    const totalFeedComments = Number(exactFeedComments ?? 0);
    if (!ENGAGEMENT_MILESTONES.includes(totalFeedComments) || !UUID_RE.test(ownerId) || ownerId === senderId) {
      return { ok: true, recipients: [], title: '', body: '', data: {} };
    }
    const milestoneRef = `feed:${postId}:comment:${totalFeedComments}`;
    const { data: alreadyNotified } = await admin
      .from('in_app_notifications')
      .select('id')
      .eq('user_id', ownerId)
      .eq('source_ref', milestoneRef)
      .maybeSingle();
    if (alreadyNotified) {
      return { ok: true, recipients: [], title: '', body: '', data: {} };
    }
    const feedTitle = clipPreview(String(feedPost.caption ?? ''), 24) || 'キャンパスフィード';
    return {
      ok: true,
      recipients: [ownerId],
      title: feedTitle,
      body: `コメントが${totalFeedComments}件に達しました`,
      data: { type: 'feed_comment', targetTab: '4', postId },
      inAppDraft: {
        kind: 'footprint',
        targetTab: 4,
        sourceRefPrefix: milestoneRef,
      },
    };
  }

  if (eventType === 'koma_id_result') {
    if (!isAdmin) {
      return { ok: false, code: 'FORBIDDEN_ADMIN_REQUIRED', recipients: [], title: '', body: '', data: {} };
    }
    if (!verificationId || !UUID_RE.test(verificationId)) {
      return { ok: false, code: 'INVALID_VERIFICATION_ID', recipients: [], title: '', body: '', data: {} };
    }
    const { data: verifyRow } = await admin
      .from('koma_id_verifications')
      .select('id, user_id, ai_status')
      .eq('id', verificationId)
      .maybeSingle();
    if (!verifyRow || !UUID_RE.test(String(verifyRow.user_id ?? ''))) {
      return { ok: false, code: 'VERIFICATION_NOT_FOUND', recipients: [], title: '', body: '', data: {} };
    }
    const ownerId = String(verifyRow.user_id);
    const decision = status === 'rejected' || verifyRow.ai_status === 'rejected' ? 'rejected' : 'verified';
    return {
      ok: true,
      isAdminSystem: true,
      recipients: [ownerId],
      title: '本人確認',
      body:
        decision === 'verified'
          ? '学生証の確認が完了しました'
          : '再提出が必要です · 内容を確認してください',
      data: { type: 'koma_id_result', targetTab: '4', status: decision },
      inAppDraft: {
        kind: 'verify',
        targetTab: 4,
        sourceRefPrefix: `verify:${verificationId}:${decision}`,
      },
    };
  }

  if (eventType === 'support_reply') {
    if (!isAdmin) {
      return { ok: false, code: 'FORBIDDEN_ADMIN_REQUIRED', recipients: [], title: '', body: '', data: {} };
    }
    if (!ticketId || !UUID_RE.test(ticketId)) {
      return { ok: false, code: 'INVALID_TICKET_ID', recipients: [], title: '', body: '', data: {} };
    }
    const { data: ticketRow } = await admin
      .from('user_support_tickets')
      .select('id, user_id, subject, status, admin_note')
      .eq('id', ticketId)
      .maybeSingle();
    if (!ticketRow || !UUID_RE.test(String(ticketRow.user_id ?? ''))) {
      return { ok: false, code: 'TICKET_NOT_FOUND', recipients: [], title: '', body: '', data: {} };
    }
    const effectiveStatus = String(status || ticketRow.status || 'in_progress');
    const statusLabel =
      effectiveStatus === 'resolved'
        ? '解決済み'
        : effectiveStatus === 'closed'
          ? '完了'
          : effectiveStatus === 'in_progress'
            ? '対応中'
            : '受付中';
    const notePreview = preview || clipPreview(String(ticketRow.admin_note ?? ''), 56);
    return {
      ok: true,
      isAdminSystem: true,
      recipients: [String(ticketRow.user_id)],
      title: 'サポートからの返信',
      body: notePreview ? `${statusLabel} · ${notePreview}` : `対応ステータス: ${statusLabel}`,
      data: { type: 'support_reply', targetTab: '0', ticketId, status: effectiveStatus },
      inAppDraft: {
        kind: 'system',
        targetTab: 0,
        sourceRefPrefix: `ticket:${ticketId}:${effectiveStatus}:${notePreview.slice(0, 12) || 'status'}`,
      },
    };
  }

  if (!targetUserId || !UUID_RE.test(targetUserId) || targetUserId === senderId) {
    return { ok: false, code: 'INVALID_TARGET_USER', recipients: [], title: '', body: '', data: {} };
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
      title: senderName,
      body: preview ? `リクエスト: ${preview}` : 'トークリクエストを送信しました',
      data: { type: 'talk_request', targetTab: '4', profileId: senderId },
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
    title: senderName,
    body: 'コマ友マッチしました · メッセージを送れます',
    data: {
      type: 'koma_match',
      targetTab: '4',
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

    if (!authRes.isAdmin) {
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
      postId?: string;
      ticketId?: string;
      verificationId?: string;
      status?: string;
      targetUserId?: string;
      previewText?: string;
    };

    const eventType = body.eventType;
    if (!eventType || !VALID_SOCIAL_EVENT_TYPES.has(eventType)) {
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
      isAdmin: Boolean(authRes.isAdmin),
      eventType,
      roomId: body.roomId,
      threadId: body.threadId,
      groupId: body.groupId,
      postId: body.postId,
      ticketId: body.ticketId,
      verificationId: body.verificationId,
      status: body.status,
      targetUserId: body.targetUserId,
      previewText: body.previewText,
    });

    if (!resolved.ok) {
      return jsonResponse({ ok: false, code: resolved.code || 'FORBIDDEN', error: 'Forbidden' }, 403);
    }

    const candidateIds = Array.from(
      new Set(resolved.recipients.filter((id) => id && (resolved.isAdminSystem || id !== authRes.userId)))
    );
    if (candidateIds.length === 0) {
      return jsonResponse({ ok: true, attempted: 0, sent: 0 }, 200);
    }

    let unblockedIds = candidateIds;
    if (!resolved.isAdminSystem) {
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

      unblockedIds = candidateIds.filter((uid) => {
        if (blockersOfSender.has(uid)) return false;
        const nick = nickById.get(uid) ?? '';
        if (blockedBySender.has(uid) || (nick && blockedBySender.has(nick))) return false;
        return true;
      });
    }

    if (unblockedIds.length === 0) {
      return jsonResponse({ ok: true, attempted: 0, sent: 0 }, 200);
    }

    if (resolved.inAppDraft) {
      const inAppRows = unblockedIds.map((uid) => ({
        user_id: uid,
        kind: resolved.inAppDraft!.kind,
        title: resolved.title.slice(0, 120),
        body: resolved.body.slice(0, 240),
        target_tab: resolved.inAppDraft!.targetTab,
        source_ref: resolved.inAppDraft!.sourceRefPrefix,
      }));
      await admin
        .from('in_app_notifications')
        .insert(inAppRows)
        .then(() => undefined)
        .catch(() => undefined);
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
    logStructured('error', 'social_push_dispatch_failed', {
      requestType: 'social_push', errorCode: err instanceof Error ? err.name : 'UNKNOWN_ERROR', count: 1,
    });
    return jsonResponse({ ok: false, error: 'SOCIAL_PUSH_DISPATCH_FAILED' }, 500);
  }
});
