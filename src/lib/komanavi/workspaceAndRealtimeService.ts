import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { dispatchSocialPushEvent } from '@/lib/liveLocationAndPush';
import type { AppNotificationItem, UniversityName } from '@/types/komanavi';
import { getUniversityId, nextRealtimeChannelSeq } from '@/lib/komanavi/shared';
import { fetchRemoteWorkspace as fetchWorkspaceSnapshot } from '@/lib/komanavi/workspaceService';
import type { RemoteUpdateEventInfo, RemoteWorkspaceSnapshot } from '@/lib/komanavi/workspaceAndRealtimeTypes';

export type { RemoteMyKomaProfile, RemoteUpdateEventInfo, RemoteWorkspaceSnapshot } from '@/lib/komanavi/workspaceAndRealtimeTypes';

export async function fetchRemoteWorkspace(
  userId: string,
  fallbackUni: UniversityName,
  overrideUni?: UniversityName | null
): Promise<RemoteWorkspaceSnapshot | null> {
  return fetchWorkspaceSnapshot(userId, fallbackUni, overrideUni);
}

export async function toggleRemoteKomaLike(
  fromUserId: string,
  toUserId: string,
  liked: boolean,
  likeMessage?: string,
  isMutualMatch?: boolean
): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  if (liked) {
    const { error } = await supabase
      .from('komatomo_likes')
      .upsert({ from_user_id: fromUserId, to_user_id: toUserId, ...(likeMessage ? { like_message: likeMessage } : {}) });
    if (!error) {
      void dispatchSocialPushEvent({
        eventType: isMutualMatch ? 'koma_match' : 'talk_request',
        targetUserId: toUserId,
        previewText: likeMessage,
      });
    }
  } else {
    await supabase.from('komatomo_likes').delete().eq('from_user_id', fromUserId).eq('to_user_id', toUserId);
  }
}

export function subscribeRemoteUpdates(
  uni: UniversityName,
  onRefreshNeeded: (info?: RemoteUpdateEventInfo) => void,
  userId?: string | null
): () => void {
  if (!isSupabaseConfigured || !supabase) return () => {};
  const client = supabase;
  const uniId = getUniversityId(uni);
  const safeUid =
    typeof userId === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)
      ? userId
      : null;

  let channel = client
    .channel(`komanavi-live-${uniId}-${safeUid ?? 'anon'}-${nextRealtimeChannelSeq()}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'posts', filter: `university_id=eq.${uniId}` },
      () => onRefreshNeeded()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'boards', filter: `university_id=eq.${uniId}` },
      () => onRefreshNeeded()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'university_notices', filter: `university_id=eq.${uniId}` },
      () => onRefreshNeeded()
    )
    .on('postgres_changes', { event: '*', schema: 'public', table: 'post_comments' }, () => onRefreshNeeded())
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'chat_rooms', filter: `university_id=eq.${uniId}` },
      () => onRefreshNeeded()
    )
    .on('postgres_changes', { event: '*', schema: 'public', table: 'course_reviews' }, () => onRefreshNeeded())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'course_ai_insights' }, () => onRefreshNeeded());

  if (safeUid) {
    channel = channel
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'timetable_plans', filter: `user_id=eq.${safeUid}` },
        () => onRefreshNeeded()
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'timetable_items' }, () => onRefreshNeeded())
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'board_favorites', filter: `user_id=eq.${safeUid}` },
        () => onRefreshNeeded()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_members', filter: `user_id=eq.${safeUid}` },
        (payload) => {
          const row = (payload?.new ?? payload?.old) as { room_id?: string } | undefined;
          onRefreshNeeded({ table: 'chat_members', eventType: payload?.eventType, roomId: row?.room_id });
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_invitations', filter: `user_id=eq.${safeUid}` },
        () => onRefreshNeeded()
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, (payload) => {
        const row = (payload?.new ?? payload?.old) as { sender_id?: string; room_id?: string } | undefined;
        onRefreshNeeded({ table: 'messages', eventType: payload?.eventType, senderId: row?.sender_id, roomId: row?.room_id });
      })
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'users', filter: `id=eq.${safeUid}` },
        () => onRefreshNeeded()
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'komatomo_likes' }, () => onRefreshNeeded());
  }

  channel.subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

function isMessageInAppNotificationRow(row: Record<string, unknown>): boolean {
  const rawKind = String(row.kind ?? '').trim().toLowerCase();
  const sourceRef = typeof row.source_ref === 'string' ? row.source_ref.trim().toLowerCase() : '';
  const targetTab = typeof row.target_tab === 'number' ? row.target_tab : Number(row.target_tab);
  return (
    rawKind === 'dm' ||
    rawKind === 'koma_msg' ||
    rawKind === 'match' ||
    rawKind === 'chat' ||
    rawKind === 'message' ||
    rawKind === 'group_chat' ||
    rawKind === 'group_invite' ||
    rawKind === 'chat_invite' ||
    sourceRef.startsWith('dm:') ||
    sourceRef.startsWith('koma_dm:') ||
    sourceRef.startsWith('group:') ||
    sourceRef.startsWith('group_chat:') ||
    sourceRef.startsWith('chat:') ||
    sourceRef.startsWith('room:') ||
    sourceRef.startsWith('msg:') ||
    sourceRef.startsWith('message:') ||
    sourceRef.startsWith('talk_req:') ||
    sourceRef.startsWith('koma_match:') ||
    targetTab === 2
  );
}

function mapInAppNotificationRow(row: Record<string, unknown>): AppNotificationItem {
  const rawKind = String(row.kind ?? 'system');
  const allowedKinds: AppNotificationItem['kind'][] = [
    'reply',
    'match',
    'cancel',
    'verify',
    'system',
    'like',
    'footprint',
    'koma_msg',
  ];
  const kind = allowedKinds.includes(rawKind as AppNotificationItem['kind'])
    ? (rawKind as AppNotificationItem['kind'])
    : 'system';
  const sourceRef = typeof row.source_ref === 'string' ? row.source_ref.trim() : '';
  const targetPostId = sourceRef.match(/^post:([0-9a-f-]{36}|[^:]+)/i)?.[1];
  const targetThreadId = sourceRef.match(/^dm:([0-9a-f-]{36}|[^:]+)/i)?.[1];
  const targetGroupId = sourceRef.match(/^group:([0-9a-f-]{36}|[^:]+)/i)?.[1];
  const targetFeedId = sourceRef.match(/^feed:([0-9a-f-]{36}|[^:]+)/i)?.[1];
  const targetTicketId = sourceRef.match(/^ticket:([0-9a-f-]{36}|[^:]+)/i)?.[1];
  const createdAtIso = row.created_at ? String(row.created_at) : null;
  return {
    id: String(row.id),
    ...(sourceRef ? { sourceRef } : {}),
    kind,
    title: String(row.title ?? ''),
    body: String(row.body ?? ''),
    time: formatNoticeRelativeDate(createdAtIso),
    createdAtIso,
    read: Boolean(row.is_read),
    targetTab:
      typeof row.target_tab === 'number'
        ? row.target_tab
        : targetFeedId
          ? 4
          : targetTicketId
            ? 0
            : undefined,
    targetPostId,
    targetThreadId,
    targetGroupId,
    targetFeedId,
    targetTicketId,
  };
}

export async function fetchInAppNotifications(userId: string): Promise<AppNotificationItem[]> {
  if (!isSupabaseConfigured || !supabase || !/^[0-9a-f-]{36}$/i.test(userId)) return [];
  try {
    const { data, error } = await supabase
      .from('in_app_notifications')
      .select('id, kind, title, body, is_read, target_tab, source_ref, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error || !Array.isArray(data)) return [];
    return data
      .filter((r) => !isMessageInAppNotificationRow(r as Record<string, unknown>))
      .map((r) => mapInAppNotificationRow(r as Record<string, unknown>));
  } catch {
    return [];
  }
}

export async function insertInAppNotification(params: {
  userId: string;
  kind: AppNotificationItem['kind'];
  title: string;
  body: string;
  targetTab?: number;
  sourceRef?: string;
}): Promise<AppNotificationItem | null> {
  if (!isSupabaseConfigured || !supabase || !/^[0-9a-f-]{36}$/i.test(params.userId)) return null;
  try {
    if (params.sourceRef) {
      const { data: existing } = await supabase
        .from('in_app_notifications')
        .select('id, kind, title, body, is_read, target_tab, source_ref, created_at')
        .eq('user_id', params.userId)
        .eq('source_ref', params.sourceRef)
        .limit(1)
        .maybeSingle();
      if (existing?.id) return mapInAppNotificationRow(existing as Record<string, unknown>);
    }
    const { data, error } = await supabase
      .from('in_app_notifications')
      .insert({
        user_id: params.userId,
        kind: params.kind,
        title: params.title,
        body: params.body,
        target_tab: params.targetTab ?? null,
        source_ref: params.sourceRef ?? null,
        is_read: false,
      })
      .select('id, kind, title, body, is_read, target_tab, source_ref, created_at')
      .single();
    if (error || !data) return null;
    return mapInAppNotificationRow(data as Record<string, unknown>);
  } catch {
    return null;
  }
}

export async function markInAppNotificationReadRemote(notificationId: string, userId: string): Promise<void> {
  if (
    !isSupabaseConfigured ||
    !supabase ||
    !/^[0-9a-f-]{36}$/i.test(userId) ||
    !/^[0-9a-f-]{36}$/i.test(notificationId)
  ) {
    return;
  }
  try {
    await supabase
      .from('in_app_notifications')
      .update({ is_read: true })
      .eq('id', notificationId)
      .eq('user_id', userId);
  } catch {
    // ignore
  }
}

export async function markAllInAppNotificationsReadRemote(userId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !/^[0-9a-f-]{36}$/i.test(userId)) return;
  try {
    await supabase
      .from('in_app_notifications')
      .update({ is_read: true })
      .eq('user_id', userId)
      .eq('is_read', false);
  } catch {
    // ignore
  }
}

export async function deleteInAppNotificationRemote(notificationId: string, userId: string): Promise<void> {
  if (
    !isSupabaseConfigured ||
    !supabase ||
    !/^[0-9a-f-]{36}$/i.test(userId) ||
    !/^[0-9a-f-]{36}$/i.test(notificationId)
  ) {
    return;
  }
  try {
    await supabase
      .from('in_app_notifications')
      .delete()
      .eq('id', notificationId)
      .eq('user_id', userId);
  } catch {
    // ignore
  }
}

export async function deleteAllInAppNotificationsRemote(userId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !/^[0-9a-f-]{36}$/i.test(userId)) return;
  try {
    await supabase
      .from('in_app_notifications')
      .delete()
      .eq('user_id', userId);
  } catch {
    // ignore
  }
}

export function subscribeInAppNotifications(
  userId: string,
  onNewNotification: (item: AppNotificationItem) => void
): () => void {
  if (!isSupabaseConfigured || !supabase || !/^[0-9a-f-]{36}$/i.test(userId)) return () => {};
  const client = supabase;
  const ch = client
    .channel(`komanavi-inapp-notif-${userId}-${nextRealtimeChannelSeq()}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'in_app_notifications', filter: `user_id=eq.${userId}` },
      (payload) => {
        if (payload.new && typeof payload.new === 'object') {
          const row = payload.new as Record<string, unknown>;
          if (isMessageInAppNotificationRow(row)) return;
          onNewNotification(mapInAppNotificationRow(row));
        }
      }
    )
    .subscribe();
  return () => {
    void client.removeChannel(ch);
  };
}

export async function applyRemoteOfficialAccount(params: {
  userId: string | null;
  uni: UniversityName;
  organizationName: string;
  departmentRole: string;
  officialEmail: string;
  badgeTier: 'official_verified' | 'club_certified';
}): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  const { error } = await supabase.from('university_official_accounts').insert({
    university_id: getUniversityId(params.uni),
    admin_user_id: params.userId,
    organization_name: params.organizationName,
    department_role: params.departmentRole,
    official_email: params.officialEmail,
    badge_tier: params.badgeTier,
  });
  if (error) throw new Error(error.message);
}
