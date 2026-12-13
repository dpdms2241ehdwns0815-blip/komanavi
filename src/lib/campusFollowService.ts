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
const LOCAL_FOLLOW_KEY_PREFIX = 'komanavi_campus_follows_v1_';

function readLocalFollowingIds(scope = 'local'): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${LOCAL_FOLLOW_KEY_PREFIX}${scope}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string' && v.length > 0) : [];
  } catch {
    return [];
  }
}

function writeLocalFollowingIds(ids: string[], scope = 'local'): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${LOCAL_FOLLOW_KEY_PREFIX}${scope}`, JSON.stringify(Array.from(new Set(ids))));
  } catch {
    // ignore storage quota errors
  }
}

function toggleLocalFollowingId(targetUserId: string, scope = 'local'): ToggleCampusFollowResult {
  const current = readLocalFollowingIds(scope);
  const exists = current.includes(targetUserId);
  const next = exists ? current.filter((id) => id !== targetUserId) : [...current, targetUserId];
  writeLocalFollowingIds(next, scope);
  return {
    ok: true,
    following: !exists,
    followerCount: !exists ? 1 : 0,
    followingCount: next.length,
  };
}

export async function fetchMyFollowingIdsRemote(options?: { isGuest?: boolean }): Promise<string[]> {
  if (options?.isGuest) return [];
  if (!isSupabaseConfigured || !supabase) return readLocalFollowingIds();
  const { data: sessionData } = await supabase.auth.getSession();
  const me = sessionData.session?.user?.id;
  if (!me) return readLocalFollowingIds();

  const { data, error } = await supabase
    .from('user_follows')
    .select('following_id')
    .eq('follower_id', me);

  if (error || !Array.isArray(data)) return readLocalFollowingIds(me);
  const remoteIds = data
    .map((row) => String((row as { following_id?: unknown }).following_id ?? ''))
    .filter((id) => UUID_RE.test(id));
  const localIds = readLocalFollowingIds(me);
  return Array.from(new Set([...remoteIds, ...localIds]));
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
  if (options?.isGuest) {
    return { ok: false, following: false, followerCount: 0, followingCount: 0, error: 'AUTH_REQUIRED' };
  }
  if (!targetUserId.trim()) {
    return { ok: false, following: false, followerCount: 0, followingCount: 0, error: 'INVALID_USER' };
  }
  if (!isSupabaseConfigured || !supabase) {
    return toggleLocalFollowingId(targetUserId);
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const me = sessionData.session?.user?.id ?? 'local';
  if (!UUID_RE.test(targetUserId)) {
    return toggleLocalFollowingId(targetUserId, me);
  }

  const { data, error } = await supabase.rpc('toggle_campus_follow', {
    p_target_user_id: targetUserId,
  });

  if (error) {
    const msg = error.message ?? '';
    const code = (error as { code?: string }).code ?? '';
    if (code === 'PGRST202' || code === '42883' || /could not find the function/i.test(msg)) {
      return toggleLocalFollowingId(targetUserId, me);
    }
    return {
      ok: false,
      following: false,
      followerCount: 0,
      followingCount: 0,
      error: msg || 'FOLLOW_TOGGLE_FAILED',
    };
  }

  if (!data || typeof data !== 'object') {
    return {
      ok: false,
      following: false,
      followerCount: 0,
      followingCount: 0,
      error: 'FOLLOW_TOGGLE_FAILED',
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
