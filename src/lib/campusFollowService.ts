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
  doodleIdx?: number;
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

function normalizeLocalFollowScope(scope?: string | null): string {
  const s = (scope ?? '').trim();
  if (!s || s === 'local-student' || s === 'local') return 'local';
  return s;
}

function readLocalFollowingIds(scope = 'local'): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${LOCAL_FOLLOW_KEY_PREFIX}${normalizeLocalFollowScope(scope)}`);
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
    window.localStorage.setItem(
      `${LOCAL_FOLLOW_KEY_PREFIX}${normalizeLocalFollowScope(scope)}`,
      JSON.stringify(Array.from(new Set(ids)))
    );
  } catch {
    // ignore storage quota errors
  }
}

export function removeLocalFollowingIds(blockedIds: readonly string[], scope?: string | null): void {
  if (blockedIds.length === 0) return;
  const blocked = new Set(blockedIds);
  for (const targetScope of Array.from(new Set(['local', normalizeLocalFollowScope(scope)]))) {
    const current = readLocalFollowingIds(targetScope);
    const filtered = current.filter((id) => !blocked.has(id));
    if (filtered.length !== current.length) {
      writeLocalFollowingIds(filtered, targetScope);
    }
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
  options?: { isGuest?: boolean; isSelf?: boolean }
): Promise<CampusFollowSummary> {
  const empty: CampusFollowSummary = {
    targetUserId: userId ?? '',
    followingCount: 0,
    followerCount: 0,
    isFollowing: false,
  };
  if (options?.isGuest) return empty;

  const isLocalSelfTarget = (scope: string) =>
    Boolean(options?.isSelf) || !userId || userId === scope || userId === 'local-student' || userId === 'local';

  const buildLocalSummary = (scope: string): CampusFollowSummary => {
    const localIds = readLocalFollowingIds(scope);
    if (isLocalSelfTarget(scope)) {
      return {
        targetUserId: userId || scope,
        followingCount: localIds.length,
        followerCount: 0,
        isFollowing: false,
      };
    }
    const isFollowing = Boolean(userId && localIds.includes(userId));
    return {
      targetUserId: userId ?? '',
      followingCount: 0,
      followerCount: isFollowing ? 1 : 0,
      isFollowing,
    };
  };

  if (!isSupabaseConfigured || !supabase) return buildLocalSummary('local');
  const { data: sessionData } = await supabase.auth.getSession();
  const me = sessionData.session?.user?.id;
  if (!me) return buildLocalSummary('local');
  if (userId && !UUID_RE.test(userId)) return buildLocalSummary(me);

  const { data, error } = await supabase.rpc('get_campus_follow_summary', {
    p_user_id: userId && UUID_RE.test(userId) ? userId : null,
  });

  if (error || !Array.isArray(data) || data.length === 0) return buildLocalSummary(me);
  const row = data[0] as {
    target_user_id?: unknown;
    following_count?: unknown;
    follower_count?: unknown;
    is_following?: unknown;
  };
  const localIds = readLocalFollowingIds(me);
  const remoteFollowingCount = Math.max(0, Number(row.following_count ?? 0) || 0);
  const remoteFollowerCount = Math.max(0, Number(row.follower_count ?? 0) || 0);
  const isSelf = isLocalSelfTarget(me);
  return {
    targetUserId: String(row.target_user_id ?? userId ?? me),
    followingCount: isSelf ? Math.max(remoteFollowingCount, localIds.length) : remoteFollowingCount,
    followerCount: !isSelf && userId && localIds.includes(userId) ? Math.max(remoteFollowerCount, 1) : remoteFollowerCount,
    isFollowing: Boolean(row.is_following) || Boolean(userId && localIds.includes(userId)),
  };
}

export async function listCampusFollowsRemote(
  userId: string | null,
  kind: FollowListKind,
  options?: { limit?: number; offset?: number; isGuest?: boolean }
): Promise<CampusFollowUserItem[]> {
  const buildLocalList = (scope: string): CampusFollowUserItem[] => {
    if (kind !== 'following') return [];
    const localIds = readLocalFollowingIds(scope);
    return localIds.map((id) => ({
      id,
      nickname: '',
      isFollowingByMe: true,
    }));
  };

  if (options?.isGuest) return [];
  if (!isSupabaseConfigured || !supabase) return buildLocalList('local');
  const { data: sessionData } = await supabase.auth.getSession();
  const me = sessionData.session?.user?.id;
  if (!me) return buildLocalList('local');
  const isSelf = !userId || userId === me || userId === 'local-student' || userId === 'local';
  if (userId && !UUID_RE.test(userId)) return isSelf ? buildLocalList(me) : [];

  const { data, error } = await supabase.rpc('list_campus_follows', {
    p_user_id: userId && UUID_RE.test(userId) ? userId : null,
    p_kind: kind,
    p_limit: options?.limit ?? 50,
    p_offset: options?.offset ?? 0,
  });

  if (error || !Array.isArray(data)) return isSelf ? buildLocalList(me) : [];
  const remoteRows = data.map((raw) => {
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

  if (!isSelf || kind !== 'following') return remoteRows;
  const seenIds = new Set(remoteRows.map((r) => r.id));
  const localExtras = buildLocalList(me).filter((item) => !seenIds.has(item.id));
  return [...remoteRows, ...localExtras];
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
