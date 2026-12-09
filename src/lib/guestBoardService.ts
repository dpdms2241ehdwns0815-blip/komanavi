import { normalizeBoardPostImages, sanitizeExternalMediaUrl } from '@/lib/boardMedia';
import {
  GUEST_UNIQUE_POST_LIMIT,
  getGuestDeviceHashHex,
  markGuestReadLimitSaturated,
  recordGuestViewedPost,
} from '@/lib/guestSession';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { PostComment, PostItem } from '@/types/komanavi';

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
    const safeLimit = Math.max(1, Math.min(50, options?.limit ?? 30));
    const safeOffset = Math.max(0, options?.offset ?? 0);
    const { data, error } = await supabase.rpc('get_guest_board_list', {
      p_university_id: universityId,
      p_category: options?.category ?? null,
      p_limit: safeLimit,
      p_offset: safeOffset,
    });
    if (error || !Array.isArray(data)) return [];
    return (data as Array<Record<string, unknown>>).map((row) => {
      const createdAt = typeof row.created_at === 'string' ? row.created_at : null;
      const rel = formatRelativeTimeJa(createdAt);
      const commentCount = Math.max(0, Number(row.comments_count ?? 0) || 0);
      return {
        id: String(row.id ?? ''),
        board: typeof row.category === 'string' && row.category ? row.category : '何でも板',
        author: '在学生',
        anon: true,
        isMine: false,
        time: rel.label,
        createdAtIso: createdAt ?? undefined,
        createdMinutesAgo: rel.minutesAgo,
        title: typeof row.title === 'string' ? row.title : '',
        body: typeof row.excerpt === 'string' ? row.excerpt : '',
        likes: Math.max(0, Number(row.likes_count ?? 0) || 0),
        liked: false,
        reports: 0,
        reportedByMe: false,
        blinded: false,
        hidden: false,
        comments: [],
        commentCount,
        guestPreviewOnly: true,
        guestHasImage: Boolean(row.has_image),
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

export async function fetchGuestPostDetail(
  postId: string,
  universityId: string
): Promise<FetchGuestPostDetailResult> {
  if (!isSupabaseConfigured || !supabase || !postId || !universityId) {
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
    const mappedComments: PostComment[] = Array.isArray(res.comments)
      ? res.comments.map((c, idx) => {
          const cTime = formatRelativeTimeJa(typeof c.created_at === 'string' ? c.created_at : null);
          const isOp = Boolean(c.is_op);
          const anonLabel =
            typeof c.anon_label === 'string' && c.anon_label.trim()
              ? c.anon_label.trim()
              : `匿名${idx + 1}`;
          return {
            id: String(c.id ?? `gc_${idx}`),
            author: isOp ? '投稿者' : anonLabel,
            anonNum: isOp ? undefined : idx + 1,
            isOp,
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
    const fullBody = typeof p.content === 'string' ? p.content : typeof p.body === 'string' ? p.body : '';

    const mappedPost: PostItem = {
      id: String(p.id ?? postId),
      board: typeof p.category === 'string' && p.category ? p.category : '何でも板',
      author: '投稿者',
      anon: true,
      isMine: false,
      time: rel.label,
      createdAtIso: createdAt ?? undefined,
      createdMinutesAgo: rel.minutesAgo,
      title: typeof p.title === 'string' ? p.title : '',
      body: fullBody,
      ...(images.length > 0 ? { images } : {}),
      ...(embedUrl ? { embedUrl } : {}),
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
      remaining: Number(res.remaining ?? GUEST_UNIQUE_POST_LIMIT - 1),
      limit: Number(res.limit ?? GUEST_UNIQUE_POST_LIMIT),
    };
  } catch {
    return { ok: false, limitReached: false, error: '投稿の詳細を取得できませんでした。' };
  }
}
