import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export type FollowListKind = 'following' | 'followers';

export interface CampusFollowSummary {
  targetUserId: string;
  followingCount: number;
  followerCount: number;
  isFollowing: boolean;
}

export interface CampusFollowUserItem {
  id: string;
  nickname: string;
  avatarUrl?: string;
  faculty?: string;
  grade?: string;
  isFollowingByMe: boolean;
}

export interface ToggleCampusFollowResult {
  ok: boolean;
  following: boolean;
  followerCount: number;
  followingCount: number;
  error?: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function fetchMyFollowingIdsRemote(options?: { isGuest?: boolean }): Promise<string[]> {
  if (options?.isGuest || !isSupabaseConfigured || !supabase) return [];
  const { data: sessionData } = await supabase.auth.getSession();
  const me = sessionData.session?.user?.id;
  if (!me) return [];

  const { data, error } = await supabase
    .from('user_follows')
    .select('following_id')
    .eq('follower_id', me);

  if (error || !Array.isArray(data)) return [];
  return data
    .map((row) => String((row as { following_id?: unknown }).following_id ?? ''))
    .filter((id) => UUID_RE.test(id));
}

export async function fetchFollowSummaryRemote(
  userId?: string | null,
  options?: { isGuest?: boolean }
): Promise<CampusFollowSummary> {
  const empty: CampusFollowSummary = {
    targetUserId: userId ?? '',
    followingCount: 0,
    followerCount: 0,
    isFollowing: false,
  };
  if (options?.isGuest || !isSupabaseConfigured || !supabase) return empty;
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session?.user?.id) return empty;
  if (userId && !UUID_RE.test(userId)) return empty;

  const { data, error } = await supabase.rpc('get_campus_follow_summary', {
    p_user_id: userId && UUID_RE.test(userId) ? userId : null,
  });

  if (error || !Array.isArray(data) || data.length === 0) return empty;
  const row = data[0] as {
    target_user_id?: unknown;
    following_count?: unknown;
    follower_count?: unknown;
    is_following?: unknown;
  };
  return {
    targetUserId: String(row.target_user_id ?? userId ?? ''),
    followingCount: Math.max(0, Number(row.following_count ?? 0) || 0),
    followerCount: Math.max(0, Number(row.follower_count ?? 0) || 0),
    isFollowing: Boolean(row.is_following),
  };
}

export async function listCampusFollowsRemote(
  userId: string | null,
  kind: FollowListKind,
  options?: { limit?: number; offset?: number; isGuest?: boolean }
): Promise<CampusFollowUserItem[]> {
  if (options?.isGuest || !isSupabaseConfigured || !supabase) return [];
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session?.user?.id) return [];
  if (userId && !UUID_RE.test(userId)) return [];

  const { data, error } = await supabase.rpc('list_campus_follows', {
    p_user_id: userId && UUID_RE.test(userId) ? userId : null,
    p_kind: kind,
    p_limit: options?.limit ?? 50,
    p_offset: options?.offset ?? 0,
  });

  if (error || !Array.isArray(data)) return [];
  return data.map((raw) => {
    const row = raw as Record<string, unknown>;
    return {
      id: String(row.id ?? ''),
      nickname: String(row.nickname ?? '在学生'),
      avatarUrl: typeof row.avatar_url === 'string' && row.avatar_url.trim() ? row.avatar_url : undefined,
      faculty: typeof row.faculty === 'string' && row.faculty.trim() ? row.faculty : undefined,
      grade: typeof row.grade === 'string' && row.grade.trim() ? row.grade : undefined,
      isFollowingByMe: Boolean(row.is_following_by_me),
    };
  }).filter((u) => UUID_RE.test(u.id));
}

export async function toggleCampusFollowRemote(
  targetUserId: string,
  options?: { isGuest?: boolean }
): Promise<ToggleCampusFollowResult> {
  if (options?.isGuest || !isSupabaseConfigured || !supabase) {
    return { ok: false, following: false, followerCount: 0, followingCount: 0, error: 'AUTH_REQUIRED' };
  }
  if (!UUID_RE.test(targetUserId)) {
    return { ok: false, following: false, followerCount: 0, followingCount: 0, error: 'INVALID_USER' };
  }

  const { data, error } = await supabase.rpc('toggle_campus_follow', {
    p_target_user_id: targetUserId,
  });

  if (error || !data || typeof data !== 'object') {
    return {
      ok: false,
      following: false,
      followerCount: 0,
      followingCount: 0,
      error: error?.message ?? 'FOLLOW_TOGGLE_FAILED',
    };
  }

  const res = data as Record<string, unknown>;
  return {
    ok: true,
    following: Boolean(res.following),
    followerCount: Math.max(0, Number(res.follower_count ?? 0) || 0),
    followingCount: Math.max(0, Number(res.following_count ?? 0) || 0),
  };
}
