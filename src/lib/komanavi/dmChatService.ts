import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { dispatchSocialPushEvent } from '@/lib/liveLocationAndPush';
import { formatSocialChatPushPreview } from '@/lib/pushNavigation';
import { buildChatSystemEventText, encodeRemoteChatBody, encodeRemoteCircleBadge } from '@/lib/chatMessageEnvelope';
import type { ChatMessage, ChatSystemEventKind, CircleBadgeConfig } from '@/types/komanavi';
import { REMOTE_UUID_RE, isMissingColumnPostgrestError, nextRealtimeChannelSeq } from '@/lib/komanavi/shared';
import {
  DM_MESSAGE_BASE_SELECT,
  getDmMessageSelect,
  hasDmClientMessageIdColumn,
  mapRemoteDmMessageRow,
  markDmClientMessageIdColumnMissing,
  type RemoteDmMessageRow,
} from '@/lib/komanavi/dmMessageRow';

export async function sendRemoteDmMessage(
  roomId: string,
  senderId: string,
  body: string,
  extra?: Partial<ChatMessage>
): Promise<{ ok: boolean; messageId?: string; message?: ChatMessage; error?: string }> {
  if (!isSupabaseConfigured || !supabase) return { ok: false, error: 'SUPABASE_NOT_CONFIGURED' };
  const legacyId = extra?.id && REMOTE_UUID_RE.test(extra.id) ? extra.id : undefined;
  const rawClientId = extra?.clientMessageId && REMOTE_UUID_RE.test(extra.clientMessageId)
    ? extra.clientMessageId
    : undefined;
  const clientMessageId = rawClientId ?? legacyId ?? crypto.randomUUID();
  const encodedBody = encodeRemoteChatBody(body, extra);
  const baseRow: {
    id: string;
    room_id: string;
    sender_id: string;
    msg_type: 'text';
    body: string;
    client_message_id?: string;
  } = {
    id: clientMessageId,
    room_id: roomId,
    sender_id: senderId,
    msg_type: 'text',
    body: encodedBody,
  };
  const useClientMessageIdCol = hasDmClientMessageIdColumn();
  const insertRow = useClientMessageIdCol ? { ...baseRow, client_message_id: clientMessageId } : baseRow;
  const initial = await supabase
    .from('messages')
    .insert(insertRow)
    .select(getDmMessageSelect())
    .single();
  let insertedRow = (initial.data as RemoteDmMessageRow | null) ?? null;
  let error = initial.error;
  if (error && useClientMessageIdCol && isMissingColumnPostgrestError(error)) {
    markDmClientMessageIdColumnMissing();
    const retry = await supabase
      .from('messages')
      .insert(baseRow)
      .select(DM_MESSAGE_BASE_SELECT)
      .single();
    insertedRow = (retry.data as RemoteDmMessageRow | null) ?? null;
    error = retry.error;
  }
  if (error) {
    if (error.code === '23505') {
      // A retry may follow an insert whose response was lost. Only acknowledge a row in this room from this sender.
      const selectCols = getDmMessageSelect();
      const { data: existing } = await supabase.from('messages')
        .select(selectCols)
        .eq('room_id', roomId)
        .eq('sender_id', senderId)
        .eq(hasDmClientMessageIdColumn() && !legacyId ? 'client_message_id' : 'id', clientMessageId)
        .maybeSingle();
      const message = existing && mapRemoteDmMessageRow(existing as RemoteDmMessageRow, senderId);
      if (message) return { ok: true, messageId: message.id, message };
    }
    return { ok: false, error: error.message };
  }
  if (extra?.from !== 'system') {
    const previewText = formatSocialChatPushPreview({
      text: body,
      mediaType: extra?.mediaType,
      msgType: extra?.viewMode === 'once' ? 'onetime' : undefined,
      fileName: extra?.fileName,
      fallback: 'メッセージ',
    });
    void dispatchSocialPushEvent({ eventType: 'dm', roomId, previewText });
  }
  if (!insertedRow?.id) return { ok: false, error: 'MESSAGE_INSERT_EMPTY' };
  const mapped = mapRemoteDmMessageRow(insertedRow, senderId);
  const confirmed = mapped && !mapped.clientMessageId ? { ...mapped, clientMessageId } : mapped;
  return { ok: true, messageId: insertedRow.id, message: confirmed ?? undefined };
}

export async function unsendRemoteDmMessage(
  roomId: string,
  messageId: string,
  senderId: string
): Promise<{ ok: boolean; error?: string }> {
  if (
    !isSupabaseConfigured ||
    !supabase ||
    !REMOTE_UUID_RE.test(roomId) ||
    !REMOTE_UUID_RE.test(messageId) ||
    !REMOTE_UUID_RE.test(senderId)
  ) {
    return { ok: true };
  }
  const { error } = await supabase
    .from('messages')
    .delete()
    .eq('id', messageId)
    .eq('room_id', roomId)
    .eq('sender_id', senderId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function sendRemoteDmSystemEvent(params: {
  roomId: string;
  senderId: string;
  kind: ChatSystemEventKind;
  actorName: string;
  detail?: string;
  text?: string;
  messageId?: string;
}): Promise<{ ok: boolean; messageId?: string }> {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(params.roomId) || !REMOTE_UUID_RE.test(params.senderId)) {
    return { ok: false };
  }
  const text = (params.text ?? buildChatSystemEventText(params.kind, params.actorName, params.detail)).trim();
  if (!text) return { ok: false };
  const res = await sendRemoteDmMessage(params.roomId, params.senderId, text, {
    id: params.messageId,
    from: 'system',
    sysKind: params.kind,
    actorName: params.actorName,
  });
  return { ok: res.ok, messageId: res.messageId };
}

export async function markRemoteChatRoomRead(
  roomId: string,
  userId: string,
  readAtIso?: string
): Promise<void> {
  if (
    !isSupabaseConfigured ||
    !supabase ||
    !REMOTE_UUID_RE.test(roomId) ||
    !REMOTE_UUID_RE.test(userId)
  ) {
    return;
  }
  await supabase
    .from('chat_members')
    .update({ last_read_at: readAtIso || new Date().toISOString() })
    .eq('room_id', roomId)
    .eq('user_id', userId);
}

export async function createRemoteChatRoom(params: {
  universityId: string;
  creatorId: string;
  roomType: 'friend' | 'circle';
  title: string;
  circleBadge?: CircleBadgeConfig | null;
  memberUserIds?: string[];
  initialSystemId?: string;
  initialSystemText?: string;
  initialMessage?: string;
  initialExtra?: Partial<ChatMessage>;
}): Promise<{ ok: boolean; roomId?: string; messageSent?: boolean; message?: ChatMessage; inviteWarning?: boolean; error?: string }> {
  if (!isSupabaseConfigured || !supabase || !/^[0-9a-f-]{36}$/i.test(params.creatorId)) {
    return { ok: false, error: 'NOT_AUTHENTICATED' };
  }
  const roomId = crypto.randomUUID();
  const cleanTitle = params.title.trim().slice(0, 48) || 'キャンパスチャット';
  const dbRoomType = params.roomType === 'friend' ? 'dm' : 'circle';
  const encodedBadge = encodeRemoteCircleBadge(params.circleBadge);
  const peerIds = Array.from(new Set(params.memberUserIds ?? [])).filter(
    (uid) => REMOTE_UUID_RE.test(uid) && uid !== params.creatorId
  );

  let resolvedRoomId = roomId;
  let reusedExistingDm = false;
  let inviteWarning = false;

  if (dbRoomType === 'dm' && peerIds.length === 1) {
    const rejoinRes = await supabase.rpc('open_or_rejoin_dm_room', {
      p_university_id: params.universityId,
      p_peer_id: peerIds[0],
      p_title: cleanTitle,
      p_room_id: roomId,
    });
    if (!rejoinRes.error && rejoinRes.data) {
      const row = Array.isArray(rejoinRes.data) ? rejoinRes.data[0] : rejoinRes.data;
      if (row && typeof (row as { room_id?: unknown }).room_id === 'string') {
        resolvedRoomId = (row as { room_id: string }).room_id;
        reusedExistingDm = Boolean((row as { reused?: unknown }).reused);
      }
    } else if (rejoinRes.error) {
      const msg = rejoinRes.error.message ?? '';
      if (/CHAT_USER_BLOCKED|CHAT_CREATE_FORBIDDEN|CHAT_PEER_NOT_FOUND|CHAT_INVALID_PEER/.test(msg)) {
        return { ok: false, error: msg };
      }
      // Fallback for DBs where open_or_rejoin_dm_room migration isn't applied yet
      const { error: roomErr } = await supabase.rpc('create_chat_room_secure', {
        p_room_id: roomId, p_university_id: params.universityId, p_room_type: dbRoomType,
        p_title: cleanTitle, p_circle_badge: encodedBadge ?? 'none',
      });
      if (roomErr) return { ok: false, error: roomErr.message };
      const invited = await inviteRemoteChatMembers(roomId, peerIds);
      if (!invited) inviteWarning = true;
    }
  } else {
    const { error: roomErr } = await supabase.rpc('create_chat_room_secure', {
      p_room_id: roomId, p_university_id: params.universityId, p_room_type: dbRoomType,
      p_title: cleanTitle, p_circle_badge: encodedBadge ?? 'none',
    });
    if (roomErr) return { ok: false, error: roomErr.message };
    if (peerIds.length > 0) {
      const invited = await inviteRemoteChatMembers(roomId, peerIds);
      if (!invited) {
        inviteWarning = true;
      }
    }
  }
  // Insert system event strictly BEFORE initial user message so DB `created_at`
  // ordering matches KakaoTalk (room creation / invite banner always precedes messages).
  if (!reusedExistingDm && params.initialSystemText?.trim()) {
    await sendRemoteDmMessage(resolvedRoomId, params.creatorId, params.initialSystemText.trim(), {
      ...(params.initialSystemId ? { id: params.initialSystemId } : {}),
      from: 'system',
      sysKind: params.roomType === 'circle' ? 'create' : 'invite',
    });
  }
  const hasInitialMessage = Boolean(
    params.initialMessage?.trim() || params.initialExtra?.mediaUrl || params.initialExtra?.fileName
  );
  if (hasInitialMessage) {
    const msgRes = await sendRemoteDmMessage(
      resolvedRoomId,
      params.creatorId,
      (params.initialMessage ?? '').trim() || 'メディアを送信しました',
      params.initialExtra
    );
    return {
      ok: true,
      roomId: resolvedRoomId,
      messageSent: msgRes.ok,
      message: msgRes.message,
      inviteWarning,
      ...(msgRes.ok ? {} : { error: msgRes.error }),
    };
  }
  return { ok: true, roomId: resolvedRoomId, messageSent: true, inviteWarning };
}

export interface FleaDmRoomResult {
  ok: boolean;
  roomId?: string;
  sellerId?: string;
  sellerName?: string;
  sellerDoodle?: number;
  sellerAvatarUrl?: string | null;
  postTitle?: string;
  created?: boolean;
  error?: string;
}

export async function openOrCreateFleaMarketDmRemote(postId: string): Promise<FleaDmRoomResult> {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(postId)) {
    return { ok: false, error: 'INVALID_POST_ID' };
  }
  const { data, error } = await supabase.rpc('create_or_get_flea_dm_room', {
    p_post_id: postId,
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row.room_id !== 'string') {
    return { ok: false, error: 'FLEA_DM_CREATE_FAILED' };
  }
  return {
    ok: true,
    roomId: row.room_id,
    sellerId: typeof row.seller_id === 'string' ? row.seller_id : undefined,
    sellerName: typeof row.seller_name === 'string' ? row.seller_name : 'フリマ出品者',
    sellerDoodle: typeof row.seller_doodle === 'number' ? row.seller_doodle : 0,
    sellerAvatarUrl: typeof row.seller_avatar_url === 'string' ? row.seller_avatar_url : null,
    postTitle: typeof row.post_title === 'string' ? row.post_title : undefined,
    created: Boolean(row.created),
  };
}

export async function renameRemoteChatRoom(roomId: string, nextTitle: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(roomId)) return false;
  const clean = nextTitle.trim().slice(0, 48);
  if (!clean) return false;
  const { error } = await supabase.from('chat_rooms').update({ title: clean }).eq('id', roomId);
  return !error;
}

export async function updateRemoteChatCircleBadge(
  roomId: string,
  badge: CircleBadgeConfig | null
): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(roomId)) return false;
  const encoded = encodeRemoteCircleBadge(badge) ?? 'none';
  const { error } = await supabase.from('chat_rooms').update({ circle_badge: encoded }).eq('id', roomId);
  return !error;
}

export async function inviteRemoteChatMembers(roomId: string, userIds: string[]): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(roomId)) return false;
  const valid = Array.from(new Set(userIds)).filter((id) => REMOTE_UUID_RE.test(id));
  if (valid.length === 0) return false;
  const { error } = await supabase.rpc('invite_chat_members_secure', { p_room_id: roomId, p_user_ids: valid });
  return !error;
}

export async function listRemoteChatInvitations(): Promise<Array<{ room_id: string; title: string | null; created_at: string }>> {
  if (!isSupabaseConfigured || !supabase) return [];
  const { data, error } = await supabase.rpc('list_my_chat_invitations');
  return error ? [] : (data ?? []);
}

export async function declineRemoteChatInvitation(roomId: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(roomId)) return false;
  const { error } = await supabase.from('chat_invitations').delete().eq('room_id', roomId);
  return !error;
}

export async function acceptRemoteChatInvitation(roomId: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(roomId)) return false;
  const { error } = await supabase.rpc('accept_chat_invitation', { p_room_id: roomId });
  return !error;
}

export async function leaveRemoteChatRoom(roomId: string, userId: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(roomId) || !REMOTE_UUID_RE.test(userId)) {
    return false;
  }
  const rpcRes = await supabase.rpc('leave_chat_room_clean', { p_room_id: roomId });
  if (!rpcRes.error) {
    return rpcRes.data !== false;
  }
  const { error } = await supabase
    .from('chat_members')
    .delete()
    .eq('room_id', roomId)
    .eq('user_id', userId);
  return !error;
}

/** Fetches only the current user's active DM room delta. Message RLS remains the membership boundary. */
export async function fetchRemoteDmRoomMessages(
  roomId: string,
  userId: string,
  afterIso?: string | null
): Promise<ChatMessage[]> {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(roomId) || !REMOTE_UUID_RE.test(userId)) return [];
  const { data: sessionData } = await supabase.auth.getSession();
  if (sessionData.session?.user.id !== userId) return [];
  const runSelect = (selectCols: string) => {
    let query = supabase!
      .from('messages')
      .select(selectCols)
      .eq('room_id', roomId)
      .order('created_at', { ascending: Boolean(afterIso) })
      .limit(500);
    if (afterIso) query = query.gte('created_at', afterIso);
    return query;
  };
  let { data, error } = await runSelect(getDmMessageSelect());
  if (error && hasDmClientMessageIdColumn() && isMissingColumnPostgrestError(error)) {
    markDmClientMessageIdColumnMissing();
    const retry = await runSelect(DM_MESSAGE_BASE_SELECT);
    data = retry.data;
    error = retry.error;
  }
  if (error || !data) return [];
  const rows = (afterIso ? data : [...data].reverse()) as unknown as RemoteDmMessageRow[];
  return rows.map((row) => mapRemoteDmMessageRow(row, userId)).filter((msg): msg is ChatMessage => msg !== null);
}

export async function fetchRemoteRoomPeerReadAtMs(
  roomId: string,
  myUserId: string
): Promise<number> {
  if (
    !isSupabaseConfigured ||
    !supabase ||
    !REMOTE_UUID_RE.test(roomId) ||
    !REMOTE_UUID_RE.test(myUserId)
  ) {
    return 0;
  }
  const { data } = await supabase
    .from('chat_members')
    .select('user_id, last_read_at')
    .eq('room_id', roomId)
    .neq('user_id', myUserId);
  let maxMs = 0;
  for (const row of data ?? []) {
    const iso = (row as { last_read_at?: string | null }).last_read_at;
    const ms = iso ? Date.parse(iso) : 0;
    if (Number.isFinite(ms) && ms > maxMs) maxMs = ms;
  }
  return maxMs;
}

/** Realtime is subscribed only while a UUID DM room is open. */
export function subscribeRemoteDmRoomMessages(
  roomId: string,
  onMessage: (insertedMsg?: ChatMessage) => void,
  onReadStateChange?: (userId: string, readAtMs: number) => void,
  currentUserId?: string | null,
  onMessageDeleted?: (deletedMessageId: string) => void
): () => void {
  if (!isSupabaseConfigured || !supabase || !REMOTE_UUID_RE.test(roomId)) return () => {};
  const client = supabase;
  const channel = client
    .channel(`komanavi-dm-room-${roomId}-${nextRealtimeChannelSeq()}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'messages', filter: `room_id=eq.${roomId}` },
      (payload) => {
        const nextRow = payload.new as RemoteDmMessageRow | undefined;
        const mapped = nextRow ? mapRemoteDmMessageRow(nextRow, currentUserId) : null;
        onMessage(mapped ?? undefined);
      }
    )
    .on(
      'postgres_changes',
      { event: 'DELETE', schema: 'public', table: 'messages', filter: `room_id=eq.${roomId}` },
      (payload) => {
        const oldRow = payload.old as { id?: string } | undefined;
        if (oldRow?.id) {
          onMessageDeleted?.(String(oldRow.id));
        } else {
          onMessage(undefined);
        }
      }
    );
  if (onReadStateChange) {
    channel.on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'chat_members',
        filter: `room_id=eq.${roomId}`,
      },
      (payload) => {
        const nextRow = payload.new as { user_id?: string; last_read_at?: string | null } | undefined;
        if (!nextRow?.user_id || !nextRow.last_read_at) return;
        const ms = Date.parse(nextRow.last_read_at);
        if (Number.isFinite(ms) && ms > 0) {
          onReadStateChange(nextRow.user_id, ms);
        }
      }
    );
  }
  channel.subscribe();
  return () => { void client.removeChannel(channel); };
}
