import { normalizeBoardPostImages, sanitizeExternalMediaUrl } from '@/lib/boardMedia';
import { extractCourseTagFromBody, normalizeFleaPostStatus } from '@/lib/boardPostMeta';
import { parseFleaSpotValue } from '@/lib/fleaMeetupSpot';
import {
  GUEST_UNIQUE_POST_LIMIT,
  getGuestDeviceHashHex,
  getOrCreateGuestDeviceId,
  markGuestReadLimitSaturated,
  recordGuestViewedPost,
} from '@/lib/guestSession';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { BoardPostImage, PostComment, PostItem } from '@/types/komanavi';

export const GUEST_BOARD_MAX_IMAGES = 2;

export function isGuestWritableBoardName(boardName: string): boolean {
  const clean = boardName.trim();
  if (!clean) return false;
  return !/(フリマ|譲ります|譲渡)/.test(clean);
}

function formatRelativeTimeJa(iso?: string | null): { label: string; minutesAgo: number } {
  if (!iso) return { label: '最近', minutesAgo: 120 };
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return { label: '最近', minutesAgo: 120 };
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (diffMin < 1) return { label: 'たった今', minutesAgo: 0 };
  if (diffMin < 60) return { label: `${diffMin}分前`, minutesAgo: diffMin };
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return { label: `${diffHours}時間前`, minutesAgo: diffMin };
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return { label: `${diffDays}日前`, minutesAgo: diffMin };
  const d = new Date(ts);
  return { label: `${d.getMonth() + 1}/${d.getDate()}`, minutesAgo: diffMin };
}

export async function fetchGuestBoardList(
  universityId: string,
  options?: { category?: string | null; limit?: number; offset?: number }
): Promise<PostItem[]> {
  if (!isSupabaseConfigured || !supabase || !universityId) return [];
  try {
    const safeLimit = Math.max(1, Math.min(60, options?.limit ?? 40));
    const safeOffset = Math.max(0, options?.offset ?? 0);
    const deviceHash = await getGuestDeviceHashHex();
    const { data, error } = await supabase.rpc('get_guest_board_list', {
      p_university_id: universityId,
      p_category: options?.category ?? null,
      p_limit: safeLimit,
      p_offset: safeOffset,
      p_device_hash: deviceHash,
    });
    if (error || !Array.isArray(data)) return [];
    return (data as Array<Record<string, unknown>>).map((row) => {
      const createdAt = typeof row.created_at === 'string' ? row.created_at : null;
      const rel = formatRelativeTimeJa(createdAt);
      const commentCount = Math.max(0, Number(row.comments_count ?? 0) || 0);
      const boardName = typeof row.category === 'string' && row.category ? row.category : '何でも板';
      const isAnon = row.is_anonymous !== false;
      const authorNick =
        !isAnon && typeof row.author_nickname === 'string' && row.author_nickname.trim()
          ? row.author_nickname.trim()
          : '匿名';
      const rawBody =
        typeof row.body === 'string'
          ? row.body
          : typeof row.excerpt === 'string'
            ? row.excerpt
            : '';
      const { cleanBody, courseTag } = extractCourseTagFromBody(rawBody);
      const images = normalizeBoardPostImages(row.images);
      const embedUrl = sanitizeExternalMediaUrl(typeof row.embed_url === 'string' ? row.embed_url : null);
      const isFlea = boardName === 'フリマ・譲ります';
      const parsedSpot = isFlea
        ? parseFleaSpotValue(
            typeof row.flea_spot === 'string' ? row.flea_spot : null,
            typeof row.flea_lat === 'number' ? row.flea_lat : null,
            typeof row.flea_lng === 'number' ? row.flea_lng : null,
            typeof row.flea_price === 'number' ? row.flea_price : null
          )
        : null;
      return {
        id: String(row.id ?? ''),
        board: boardName,
        author: authorNick,
        anon: isAnon,
        isMine: Boolean(row.is_mine),
        time: rel.label,
        createdAtIso: createdAt ?? undefined,
        createdMinutesAgo: rel.minutesAgo,
        title: typeof row.title === 'string' ? row.title : '',
        body: cleanBody,
        ...(courseTag ? { courseTag } : {}),
        ...(images.length > 0 ? { images } : {}),
        ...(embedUrl ? { embedUrl } : {}),
        ...(isFlea
          ? {
              fleaStatus: normalizeFleaPostStatus(typeof row.flea_status === 'string' ? row.flea_status : null),
              fleaSpot: parsedSpot?.label ?? '正門前',
              ...(parsedSpot?.coords ? { fleaSpotCoords: parsedSpot.coords } : {}),
              ...(parsedSpot?.price !== undefined && parsedSpot?.price !== null ? { fleaPrice: parsedSpot.price } : {}),
            }
          : {}),
        likes: Math.max(0, Number(row.likes_count ?? 0) || 0),
        liked: false,
        reports: 0,
        reportedByMe: false,
        blinded: false,
        hidden: false,
        comments: [],
        commentCount,
        guestPreviewOnly: true,
        guestHasImage: images.length > 0 || Boolean(row.has_image),
      };
    });
  } catch {
    return [];
  }
}

export type FetchGuestPostDetailResult =
  | {
      ok: true;
      post: PostItem;
      alreadyRead: boolean;
      used: number;
      remaining: number;
      limit: number;
    }
  | {
      ok: false;
      limitReached: boolean;
      used?: number;
      limit?: number;
      error?: string;
    };

const GUEST_POST_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function fetchGuestPostDetail(
  postId: string,
  universityId: string
): Promise<FetchGuestPostDetailResult> {
  if (!isSupabaseConfigured || !supabase || !postId || !universityId || !GUEST_POST_UUID_RE.test(postId)) {
    return { ok: false, limitReached: false, error: '投稿を取得できませんでした。' };
  }
  try {
    const deviceHash = await getGuestDeviceHashHex();
    const { data, error } = await supabase.rpc('get_guest_post_detail', {
      p_post_id: postId,
      p_university_id: universityId,
      p_device_hash: deviceHash,
    });

    if (error || !data || typeof data !== 'object') {
      return { ok: false, limitReached: false, error: '投稿の詳細を取得できませんでした。' };
    }

    const res = data as {
      ok?: boolean;
      code?: string;
      already_read?: boolean;
      used?: number;
      remaining?: number;
      limit?: number;
      post?: Record<string, unknown>;
      comments?: Array<Record<string, unknown>>;
    };

    if (!res.ok) {
      if (res.code === 'GUEST_READ_LIMIT_REACHED') {
        markGuestReadLimitSaturated();
        return {
          ok: false,
          limitReached: true,
          used: Number(res.used ?? GUEST_UNIQUE_POST_LIMIT),
          limit: Number(res.limit ?? GUEST_UNIQUE_POST_LIMIT),
        };
      }
      return { ok: false, limitReached: false, error: 'この投稿は表示できません。' };
    }

    recordGuestViewedPost(postId);

    const p = res.post ?? {};
    const createdAt = typeof p.created_at === 'string' ? p.created_at : null;
    const rel = formatRelativeTimeJa(createdAt);
    const boardName = typeof p.category === 'string' && p.category ? p.category : '何でも板';
    const isAnonPost = p.is_anonymous !== false;
    const postAuthorNick =
      !isAnonPost && typeof p.author_nickname === 'string' && p.author_nickname.trim()
        ? p.author_nickname.trim()
        : '匿名';

    const mappedComments: PostComment[] = Array.isArray(res.comments)
      ? res.comments.map((c, idx) => {
          const cTime = formatRelativeTimeJa(typeof c.created_at === 'string' ? c.created_at : null);
          const isOp = Boolean(c.is_op);
          const isAnonComment = c.is_anonymous !== false;
          const anonLabel =
            typeof c.anon_label === 'string' && c.anon_label.trim()
              ? c.anon_label.trim()
              : `匿名${idx + 1}`;
          const commentAuthor = isOp
            ? '匿名 · 主'
            : !isAnonComment && typeof c.author_nickname === 'string' && c.author_nickname.trim()
              ? c.author_nickname.trim()
              : anonLabel;
          const anonNumMatch = anonLabel.match(/(\d+)$/);
          return {
            id: String(c.id ?? `gc_${idx}`),
            author: commentAuthor,
            anonNum: isOp ? undefined : anonNumMatch ? Number(anonNumMatch[1]) : idx + 1,
            isOp,
            isMine: Boolean(c.is_mine),
            text: typeof c.body === 'string' ? c.body : '',
            time: cTime.label,
            createdAtIso: typeof c.created_at === 'string' ? c.created_at : undefined,
            upvotes: Math.max(0, Number(c.upvotes ?? 0) || 0),
            downvotes: Math.max(0, Number(c.downvotes ?? 0) || 0),
          };
        })
      : [];

    const images = normalizeBoardPostImages(p.images);
    const embedUrl = sanitizeExternalMediaUrl(typeof p.embed_url === 'string' ? p.embed_url : null);
    const rawBody = typeof p.content === 'string' ? p.content : typeof p.body === 'string' ? p.body : '';
    const { cleanBody: fullBody, courseTag } = extractCourseTagFromBody(rawBody);
    const isFlea = boardName === 'フリマ・譲ります';
    const parsedSpot = isFlea
      ? parseFleaSpotValue(
          typeof p.flea_spot === 'string' ? p.flea_spot : null,
          typeof p.flea_lat === 'number' ? p.flea_lat : null,
          typeof p.flea_lng === 'number' ? p.flea_lng : null,
          typeof p.flea_price === 'number' ? p.flea_price : null
        )
      : null;

    const mappedPost: PostItem = {
      id: String(p.id ?? postId),
      board: boardName,
      author: postAuthorNick,
      anon: isAnonPost,
      isMine: Boolean(p.is_mine),
      time: rel.label,
      createdAtIso: createdAt ?? undefined,
      createdMinutesAgo: rel.minutesAgo,
      title: typeof p.title === 'string' ? p.title : '',
      body: fullBody,
      ...(courseTag ? { courseTag } : {}),
      ...(images.length > 0 ? { images } : {}),
      ...(embedUrl ? { embedUrl } : {}),
      ...(isFlea
        ? {
            fleaStatus: normalizeFleaPostStatus(typeof p.flea_status === 'string' ? p.flea_status : null),
            fleaSpot: parsedSpot?.label ?? '正門前',
            ...(parsedSpot?.coords ? { fleaSpotCoords: parsedSpot.coords } : {}),
            ...(parsedSpot?.price !== undefined && parsedSpot?.price !== null ? { fleaPrice: parsedSpot.price } : {}),
          }
        : {}),
      likes: Math.max(0, Number(p.likes_count ?? 0) || 0),
      liked: false,
      reports: 0,
      reportedByMe: false,
      blinded: false,
      hidden: false,
      comments: mappedComments,
      commentCount: mappedComments.length,
      guestPreviewOnly: false,
      guestHasImage: images.length > 0,
    };

    return {
      ok: true,
      post: mappedPost,
      alreadyRead: Boolean(res.already_read),
      used: Number(res.used ?? 1),
      remaining: Number(res.remaining ?? GUEST_UNIQUE_POST_LIMIT),
      limit: Number(res.limit ?? GUEST_UNIQUE_POST_LIMIT),
    };
  } catch {
    return { ok: false, limitReached: false, error: '投稿の詳細を取得できませんでした。' };
  }
}

export async function createGuestBoardPost(params: {
  universityId: string;
  boardName: string;
  title: string;
  body: string;
  courseTag?: string;
  images?: BoardPostImage[];
  embedUrl?: string | null;
}): Promise<{ ok: true; postId: string; createdAt: string } | { ok: false; error: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'サーバーに接続できませんでした' };
  }
  try {
    const { data, error } = await supabase.functions.invoke('guest-board-action', {
      headers: { 'x-guest-device-id': getOrCreateGuestDeviceId() },
      body: {
        action: 'create_post',
        universityId: params.universityId,
        boardName: params.boardName,
        title: params.title,
        body: params.body,
        ...(params.courseTag ? { courseTag: params.courseTag } : {}),
        ...(params.images && params.images.length > 0
          ? { images: params.images.slice(0, GUEST_BOARD_MAX_IMAGES) }
          : {}),
        ...(params.embedUrl ? { embedUrl: params.embedUrl } : {}),
      },
    });
    const res = data as { ok?: boolean; postId?: string; createdAt?: string; error?: string } | null;
    if (error || !res?.ok || !res.postId) {
      return { ok: false, error: res?.error || '投稿を保存できませんでした' };
    }
    return {
      ok: true,
      postId: res.postId,
      createdAt: res.createdAt || new Date().toISOString(),
    };
  } catch {
    return { ok: false, error: '投稿を保存できませんでした' };
  }
}

export async function addGuestBoardComment(params: {
  universityId: string;
  postId: string;
  text: string;
  replyToLabel?: string;
}): Promise<
  | { ok: true; commentId: string; anonLabel: string; anonNum?: number; isOp: boolean; createdAt: string }
  | { ok: false; error: string }
> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'サーバーに接続できませんでした' };
  }
  try {
    const { data, error } = await supabase.functions.invoke('guest-board-action', {
      headers: { 'x-guest-device-id': getOrCreateGuestDeviceId() },
      body: {
        action: 'add_comment',
        universityId: params.universityId,
        postId: params.postId,
        text: params.text,
        ...(params.replyToLabel ? { replyToLabel: params.replyToLabel } : {}),
      },
    });
    const res = data as {
      ok?: boolean;
      commentId?: string;
      anonLabel?: string;
      anonNum?: number | null;
      isOp?: boolean;
      createdAt?: string;
      error?: string;
    } | null;
    if (error || !res?.ok || !res.commentId) {
      return { ok: false, error: res?.error || 'コメントを送信できませんでした' };
    }
    return {
      ok: true,
      commentId: res.commentId,
      anonLabel: res.anonLabel || '匿名',
      ...(typeof res.anonNum === 'number' ? { anonNum: res.anonNum } : {}),
      isOp: Boolean(res.isOp),
      createdAt: res.createdAt || new Date().toISOString(),
    };
  } catch {
    return { ok: false, error: 'コメントを送信できませんでした' };
  }
}

export async function deleteGuestBoardPost(postId: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase) return false;
  try {
    const { data, error } = await supabase.functions.invoke('guest-board-action', {
      headers: { 'x-guest-device-id': getOrCreateGuestDeviceId() },
      body: { action: 'delete_post', postId },
    });
    return !error && Boolean((data as { ok?: boolean } | null)?.ok);
  } catch {
    return false;
  }
}

export async function deleteGuestBoardComment(postId: string, commentId: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase) return false;
  try {
    const { data, error } = await supabase.functions.invoke('guest-board-action', {
      headers: { 'x-guest-device-id': getOrCreateGuestDeviceId() },
      body: { action: 'delete_comment', postId, commentId },
    });
    return !error && Boolean((data as { ok?: boolean } | null)?.ok);
  } catch {
    return false;
  }
}
