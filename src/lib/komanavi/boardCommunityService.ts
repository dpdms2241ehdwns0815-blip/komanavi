import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { dispatchSocialPushEvent } from '@/lib/liveLocationAndPush';
import { encodeFleaSpotFallback, normalizeWorldCoordinates } from '@/lib/fleaMeetupSpot';
import { encodeCourseTagIntoBody, type FleaPostStatus } from '@/lib/boardPostMeta';
import { triggerAdminAlertPush } from '@/lib/freshmanAdmission';
import type { BoardDirectoryItem, BoardPostImage, OfficialBadgeLabel, SupportTicketItem, UniversityName } from '@/types/komanavi';
import { getUniversityId, REMOTE_UUID_RE } from '@/lib/komanavi/shared';
import { formatSupabaseAuthErrorJa } from '@/lib/komanavi/authProfileService';

export async function createRemoteMinorBoard(
  uni: UniversityName,
  userId: string,
  name: string,
  customSlug?: string
): Promise<BoardDirectoryItem | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  const uniId = getUniversityId(uni);
  const slug = customSlug?.trim() || `m-${Date.now().toString(36)}`;
  const { data, error } = await supabase
    .from('boards')
    .insert({
      university_id: uniId,
      slug,
      name,
      is_official: false,
      is_minor: true,
      sort_order: 200,
      manager_user_id: userId,
    })
    .select('id, name, is_minor')
    .single();
  if (error || !data) return null;

  await supabase.from('board_favorites').upsert({
    user_id: userId,
    board_id: data.id,
    is_favorite: true,
    last_visited_at: new Date().toISOString(),
  });

  return { id: data.id, name: data.name, minor: true, fav: true };
}

export async function setRemoteBoardFavorite(userId: string, boardId: string, isFav: boolean): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  await supabase.from('board_favorites').upsert({
    user_id: userId,
    board_id: boardId,
    is_favorite: isFav,
    last_visited_at: new Date().toISOString(),
  });
}

export async function createRemotePost(params: {
  uni: UniversityName;
  userId: string;
  boardId: string;
  isAnonymous: boolean;
  title: string;
  body: string;
  courseTag?: string;
  images?: BoardPostImage[];
  embedUrl?: string | null;
  fleaStatus?: FleaPostStatus | '手渡し完了';
  fleaSpot?: string;
  fleaSpotCoords?: { lat: number; lng: number } | null;
  fleaPrice?: number | null;
}): Promise<{ id: string } | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  const basePayload = {
    university_id: getUniversityId(params.uni),
    board_id: params.boardId,
    author_id: params.userId,
    is_anonymous: params.isAnonymous,
    title: params.title,
    body: encodeCourseTagIntoBody(params.body, params.courseTag),
    like_count: 0,
  };
  const hasMedia = (params.images && params.images.length > 0) || Boolean(params.embedUrl);
  const normCoords = params.fleaSpotCoords
    ? normalizeWorldCoordinates(params.fleaSpotCoords.lat, params.fleaSpotCoords.lng)
    : null;
  const hasFleaPrice = typeof params.fleaPrice === 'number' && Number.isFinite(params.fleaPrice) && params.fleaPrice >= 0;
  const normPrice = hasFleaPrice ? Math.floor(params.fleaPrice as number) : null;
  const hasFleaSpot = Boolean(params.fleaSpot?.trim() || normCoords || hasFleaPrice);
  const fleaSpotLabel = (params.fleaSpot ?? '').trim() || (normCoords ? 'マップ指定の手渡し場所' : '正門前');

  const fullPayload = {
    ...basePayload,
    ...(hasMedia
      ? {
          images: params.images ?? [],
          embed_url: params.embedUrl ?? null,
        }
      : {}),
    ...(hasFleaSpot
      ? {
          flea_status: params.fleaStatus ?? '募集中',
          flea_spot: fleaSpotLabel,
          ...(normCoords ? { flea_lat: normCoords.lat, flea_lng: normCoords.lng } : {}),
          ...(normPrice !== null ? { flea_price: normPrice } : {}),
        }
      : {}),
  };

  let { data, error } = await supabase
    .from('posts')
    .insert(fullPayload)
    .select('id')
    .single();

  // Graceful fallback if DB migration for `flea_price`/`flea_lat`/`flea_lng` or `images`/`embed_url` has not yet been applied
  if (error && (error.code === '42703' || error.code === 'PGRST204' || /flea_price|flea_lat|flea_lng|images|embed_url/i.test(error.message ?? ''))) {
    const missingMediaCols = /images|embed_url/i.test(error.message ?? '');
    if (missingMediaCols && hasMedia) return null;
    const encodedSpotPayload = {
      ...basePayload,
      ...(!missingMediaCols && hasMedia
        ? {
            images: params.images ?? [],
            embed_url: params.embedUrl ?? null,
          }
        : {}),
      ...(hasFleaSpot
        ? {
            flea_status: params.fleaStatus ?? '募集中',
            flea_spot: encodeFleaSpotFallback(fleaSpotLabel, normCoords, normPrice),
          }
        : {}),
    };
    const retry = await supabase
      .from('posts')
      .insert(encodedSpotPayload)
      .select('id')
      .single();
    data = retry.data;
    error = retry.error;

    if (error && (error.code === '42703' || error.code === 'PGRST204')) {
      if (hasMedia) return null;
      const bareRetry = await supabase
        .from('posts')
        .insert(basePayload)
        .select('id')
        .single();
      data = bareRetry.data;
      error = bareRetry.error;
    }
  }

  if (error || !data) {
    if (/UNMODERATED_DATA_URL_FORBIDDEN/i.test(error?.message ?? '')) {
      throw new Error('UNMODERATED_DATA_URL_FORBIDDEN');
    }
    return null;
  }

  return { id: data.id };
}

export async function setRemotePostLike(postId: string, userId: string, liked: boolean): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  if (liked) {
    const { error } = await supabase.from('post_likes').upsert({ post_id: postId, user_id: userId });
    if (!error) {
      void dispatchSocialPushEvent({
        eventType: 'post_like',
        postId,
      });
    }
  } else {
    await supabase.from('post_likes').delete().eq('post_id', postId).eq('user_id', userId);
  }
}

export async function addRemotePostComment(params: {
  postId: string;
  userId: string;
  isAnonymous: boolean;
  anonLabel: string;
  body: string;
}): Promise<{ id: string } | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  const { data, error } = await supabase
    .from('post_comments')
    .insert({
      post_id: params.postId,
      author_id: params.userId,
      is_anonymous: params.isAnonymous,
      anon_label: params.anonLabel,
      body: params.body,
    })
    .select('id')
    .single();
  if (error || !data) return null;
  void dispatchSocialPushEvent({
    eventType: 'post_comment',
    postId: params.postId,
    previewText: params.body,
  });
  return { id: data.id };
}

export async function adminCreateOfficialPost(params: {
  universityId: string;
  boardName: string;
  title: string;
  body: string;
  officialBadge?: OfficialBadgeLabel;
  hotPinned?: boolean;
  hotPinDays?: number | null;
}): Promise<{ ok: boolean; id?: string; error?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'サーバー接続が未設定です。' };
  }
  const { data, error } = await supabase.rpc('admin_create_official_post', {
    p_university_id: params.universityId,
    p_board_name: params.boardName,
    p_title: params.title.trim(),
    p_body: params.body.trim(),
    p_official_badge: params.officialBadge ?? '公式ガイド',
    p_hot_pinned: params.hotPinned ?? true,
    p_hot_pin_days: params.hotPinDays ?? null,
  });
  if (error) {
    return {
      ok: false,
      error: error.message || '公式ガイド投稿の作成に失敗しました。',
    };
  }
  const rec = (data ?? {}) as { ok?: boolean; id?: string };
  if (!rec.ok || !rec.id) {
    return { ok: false, error: '公式ガイド投稿を保存できませんでした。' };
  }
  return { ok: true, id: rec.id };
}

export async function adminUpdatePostOfficialPin(params: {
  postId: string;
  isOfficial?: boolean;
  hotPinned?: boolean;
  officialBadge?: OfficialBadgeLabel | null;
  hotPinDays?: number | null;
}): Promise<{
  ok: boolean;
  isOfficial?: boolean;
  officialBadge?: OfficialBadgeLabel | null;
  hotPinned?: boolean;
  hotPinUntil?: string | null;
  error?: string;
}> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'サーバー接続が未設定です。' };
  }
  const { data, error } = await supabase.rpc('admin_update_post_official_pin', {
    p_post_id: params.postId,
    p_is_official: params.isOfficial ?? null,
    p_hot_pinned: params.hotPinned ?? null,
    p_official_badge: params.officialBadge ?? null,
    p_hot_pin_days: params.hotPinDays ?? null,
  });
  if (error) {
    return {
      ok: false,
      error: error.message || '公式・HOT固定状態の更新に失敗しました。',
    };
  }
  const rec = (data ?? {}) as {
    ok?: boolean;
    is_official?: boolean;
    official_badge?: OfficialBadgeLabel | null;
    hot_pinned?: boolean;
    hot_pin_until?: string | null;
  };
  return {
    ok: Boolean(rec.ok),
    isOfficial: Boolean(rec.is_official),
    officialBadge: rec.official_badge ?? null,
    hotPinned: Boolean(rec.hot_pinned),
    hotPinUntil: rec.hot_pin_until ?? null,
  };
}

export async function adminDeleteContentAndPurge(params: {
  targetType: 'post' | 'feed' | 'group';
  targetId: string;
}): Promise<{ ok: boolean; queuedCount?: number; purgedCount?: number; error?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'サーバー接続が未設定です。' };
  }
  const { data, error } = await supabase.functions.invoke('admin-moderation', {
    body: {
      action: 'delete_content_and_purge',
      targetType: params.targetType,
      targetId: params.targetId,
    },
  });
  const rec = (data ?? {}) as { ok?: boolean; queuedCount?: number; purgedCount?: number; error?: string };
  if (error || !rec.ok) {
    return {
      ok: false,
      error: rec.error || error?.message || 'コンテンツの完全削除に失敗しました。',
    };
  }
  return {
    ok: true,
    queuedCount: Number(rec.queuedCount ?? 0),
    purgedCount: Number(rec.purgedCount ?? 0),
  };
}

export async function adminBanUser(params: {
  userId: string;
  reason?: string;
  alsoDeleteContent?: { targetType: 'post' | 'feed' | 'group'; targetId: string };
}): Promise<{ ok: boolean; deletedContent?: { queuedCount: number; purgedCount: number } | null; error?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'サーバー接続が未設定です。' };
  }
  const { data, error } = await supabase.functions.invoke('admin-moderation', {
    body: {
      action: 'ban_user',
      userId: params.userId,
      ...(params.reason ? { reason: params.reason } : {}),
      ...(params.alsoDeleteContent ? { alsoDeleteContent: params.alsoDeleteContent } : {}),
    },
  });
  const rec = (data ?? {}) as {
    ok?: boolean;
    deletedContent?: { queuedCount: number; purgedCount: number } | null;
    error?: string;
  };
  if (error || !rec.ok) {
    return {
      ok: false,
      error: rec.error || error?.message || 'アカウントの永久停止に失敗しました。',
    };
  }
  return {
    ok: true,
    deletedContent: rec.deletedContent ?? null,
  };
}

export async function submitRemotePostReport(
  postId: string,
  userId: string
): Promise<{ reportCount: number; blinded: boolean; authorStrikes?: number } | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  if (!/^[0-9a-f-]{36}$/i.test(postId) || !/^[0-9a-f-]{36}$/i.test(userId)) {
    throw new Error('通報対象の投稿を確認できませんでした。');
  }
  const { data: rpcData, error: rpcErr } = await supabase.rpc('report_board_post_with_strike_v10', {
    p_post_id: postId,
    p_reporter_id: userId,
  });
  if (rpcErr || !rpcData) {
    throw new Error(
      formatSupabaseAuthErrorJa(
        rpcErr?.message ?? '',
        '投稿の通報を保存できませんでした。通信状態を確認して再試行してください。'
      )
    );
  }
  const r = rpcData as { report_count?: number; is_blinded?: boolean; author_strikes?: number };
  void triggerAdminAlertPush({
    eventKind: 'post_report',
    targetId: postId,
  });
  return {
    reportCount: Number(r.report_count ?? 1),
    blinded: Boolean(r.is_blinded),
    authorStrikes: typeof r.author_strikes === 'number' ? r.author_strikes : undefined,
  };
}

export async function deleteRemotePost(postId: string, userId: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase) return true;
  if (!/^[0-9a-f-]{36}$/i.test(postId)) return true;
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return false;
  const { data, error } = await supabase
    .from('posts')
    .delete()
    .eq('id', postId)
    .select('id');
  return !error && Array.isArray(data) && data.length > 0;
}

export async function deleteRemotePostComment(commentId: string, userId: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase) return true;
  if (!/^[0-9a-f-]{36}$/i.test(commentId)) return true;
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return false;
  const { data, error } = await supabase
    .from('post_comments')
    .delete()
    .eq('id', commentId)
    .select('id');
  return !error && Array.isArray(data) && data.length > 0;
}

const SUPPORT_TICKETS_LOCAL_KEY = 'komanavi_support_tickets_v1';

export const SUPPORT_REPORT_RECIPIENTS = [
  'support@komanavi.app',
] as const;

export function buildSupportMailtoHref(subject: string, detail: string): string {
  const to = SUPPORT_REPORT_RECIPIENTS.join(',');
  return `mailto:${to}?subject=${encodeURIComponent(subject.trim())}&body=${encodeURIComponent(detail.trim())}`;
}

export async function submitSupportTicket(params: {
  userId?: string | null;
  uni?: string | null;
  email?: string | null;
  category: SupportTicketItem['category'];
  subject: string;
  detail: string;
}): Promise<SupportTicketItem & { emailDispatched: boolean }> {
  const localItem: SupportTicketItem & { emailDispatched: boolean } = {
    id: `tkt_${Date.now()}`,
    userId: params.userId ?? null,
    universityId: params.uni ? getUniversityId(params.uni) : null,
    email: params.email ?? null,
    category: params.category,
    subject: params.subject.trim(),
    detail: params.detail.trim(),
    status: 'open',
    adminNote: null,
    createdAt: new Date().toISOString(),
    emailDispatched: false,
  };

  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(SUPPORT_TICKETS_LOCAL_KEY);
      const prev: SupportTicketItem[] = raw ? JSON.parse(raw) : [];
      window.localStorage.setItem(SUPPORT_TICKETS_LOCAL_KEY, JSON.stringify([localItem, ...prev].slice(0, 100)));
    } catch {
      // ignore
    }
  }

  if (isSupabaseConfigured && supabase) {
    try {
      const { data } = await supabase
        .from('user_support_tickets')
        .insert({
          user_id: params.userId && /^[0-9a-f-]{36}$/i.test(params.userId) ? params.userId : null,
          university_id: localItem.universityId,
          email: localItem.email,
          category: localItem.category,
          subject: localItem.subject,
          detail: localItem.detail,
        })
        .select('id, created_at')
        .single();
      if (data?.id) {
        localItem.id = String(data.id);
        localItem.createdAt = String(data.created_at ?? localItem.createdAt);
      }
    } catch {
      // local copy retained
    }

    try {
      const { data: mailRes } = await supabase.functions.invoke<{ ok?: boolean }>(
        'send-support-ticket-email',
        {
          body: {
            ticketId: localItem.id,
            category: localItem.category,
            uni: localItem.universityId,
            email: localItem.email,
            subject: localItem.subject,
            detail: localItem.detail,
          },
        }
      );
      if (mailRes?.ok) {
        localItem.emailDispatched = true;
      }
    } catch {
      // fallback to mailto launcher below if server email relay is unavailable
    }
  }
  return localItem;
}

export async function fetchSupportTickets(): Promise<SupportTicketItem[]> {
  let localList: SupportTicketItem[] = [];
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(SUPPORT_TICKETS_LOCAL_KEY);
      if (raw) localList = JSON.parse(raw) as SupportTicketItem[];
    } catch {
      localList = [];
    }
  }

  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('user_support_tickets')
        .select('id, user_id, university_id, email, category, subject, detail, status, admin_note, created_at')
        .order('created_at', { ascending: false })
        .limit(80);
      if (!error && data) {
        const remote = (data as Array<Record<string, unknown>>).map((r) => ({
          id: String(r.id),
          userId: r.user_id ? String(r.user_id) : null,
          universityId: r.university_id ? String(r.university_id) : null,
          email: r.email ? String(r.email) : null,
          category: (String(r.category ?? 'bug') as SupportTicketItem['category']),
          subject: String(r.subject ?? ''),
          detail: String(r.detail ?? ''),
          status: (String(r.status ?? 'open') as SupportTicketItem['status']),
          adminNote: r.admin_note ? String(r.admin_note) : null,
          createdAt: String(r.created_at ?? new Date().toISOString()),
        }));
        const remoteIds = new Set(remote.map((x) => x.id));
        return [...remote, ...localList.filter((l) => !remoteIds.has(l.id))];
      }
    } catch {
      // fall through to local
    }
  }
  return localList;
}

export async function updateSupportTicketStatus(params: {
  ticketId: string;
  status: SupportTicketItem['status'];
  adminNote?: string;
}): Promise<void> {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(SUPPORT_TICKETS_LOCAL_KEY);
      if (raw) {
        const prev = JSON.parse(raw) as SupportTicketItem[];
        const next = prev.map((t) =>
          t.id === params.ticketId
            ? { ...t, status: params.status, adminNote: params.adminNote ?? t.adminNote }
            : t
        );
        window.localStorage.setItem(SUPPORT_TICKETS_LOCAL_KEY, JSON.stringify(next));
      }
    } catch {
      // ignore
    }
  }

  if (isSupabaseConfigured && supabase && /^[0-9a-f-]{36}$/i.test(params.ticketId)) {
    try {
      const { error } = await supabase
        .from('user_support_tickets')
        .update({
          status: params.status,
          admin_note: params.adminNote ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', params.ticketId);
      if (!error) {
        void dispatchSocialPushEvent({
          eventType: 'support_reply',
          ticketId: params.ticketId,
          status: params.status,
          previewText: params.adminNote,
        });
      }
    } catch {
      // ignore
    }
  }
}

export async function submitRemoteTakedownReport(params: {
  userId: string | null;
  uni: UniversityName;
  category: string;
  target: string;
  detail: string;
  contactEmail?: string;
}): Promise<string> {
  if (!isSupabaseConfigured || !supabase) throw new Error('申告サーバーに接続できません。support@komanavi.app までご連絡ください。');
  const { data, error } = await supabase.from('content_takedown_reports').insert({
    reporter_user_id: params.userId,
    university_id: getUniversityId(params.uni),
    category: params.category,
    target_ref: params.target,
    detail: params.detail,
    contact_email: params.contactEmail || null,
  }).select('id').single();
  if (error || !data?.id) throw new Error(error?.message || '申告を保存できませんでした。support@komanavi.app までご連絡ください。');
  const reportId = String(data.id);
  void triggerAdminAlertPush({
    eventKind: 'takedown_report',
    targetId: reportId,
    summary: `${params.category}: ${params.detail.slice(0, 60)}`,
  });
  return reportId;
}

export async function submitChatSafetyReport(params: {
  reporterId: string;
  targetUserId: string;
  universityId: string;
  messageId: string;
  messageText: string;
}): Promise<string> {
  if (!isSupabaseConfigured || !supabase) throw new Error('通報を送信できません。通信状態を確認して再試行してください。');
  const { data, error } = await supabase.from('content_takedown_reports').insert({
    reporter_user_id: params.reporterId,
    university_id: params.universityId,
    category: 'チャットメッセージの通報',
    target_ref: `message:${params.messageId}; user:${params.targetUserId}`,
    detail: params.messageText.slice(0, 1500) || '本文なしのメッセージ',
  }).select('id').single();
  if (error || !data?.id) throw new Error(error?.message || '通報を保存できませんでした。再試行してください。');
  const reportId = String(data.id);
  void triggerAdminAlertPush({
    eventKind: 'takedown_report',
    targetId: reportId,
    summary: `チャット通報: ${params.messageText.slice(0, 60)}`,
  });
  return reportId;
}
