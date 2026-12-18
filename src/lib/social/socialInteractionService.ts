'use client';

import {
  collectNonAnonymousAuthorIds,
  mapMaskedCommentRow,
  mapMaskedPostRow,
  type AuthorProfileLookup,
  type MaskedCommentRowInput,
  type MaskedPostRowInput,
} from '@/lib/anonymousAuthorMask';
import { mapKomaDiscoveryProfile } from '@/lib/komaProfileMapper';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { BoardPostsCursorOptions } from '../liveSocialTypes';
import type { KomaProfile, PostItem } from '@/types/komanavi';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function formatRelativeJa(iso?: string | null): string {
  return formatNoticeRelativeDate(iso);
}

export async function fetchLiveBoardPosts(
  universityId: string,
  options?: BoardPostsCursorOptions
): Promise<PostItem[]> {
  if (!isSupabaseConfigured || !supabase || !universityId) return [];
  const pageSize = Math.max(1, Math.min(50, options?.limit ?? 30));
  try {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    // This endpoint is intentionally authenticated. Guests use get_guest_board_list.
    if (authError || !authData.user?.id) return [];

    const [boardsRes, rpcPostsRes] = await Promise.all([
      supabase.from('boards').select('id, name').eq('university_id', universityId),
      supabase.rpc('get_masked_board_posts', {
        p_university_id: universityId,
        p_board_id: options?.boardId ?? null,
        p_before_created_at: options?.beforeCreatedAt ?? null,
        p_limit: pageSize,
      }),
    ]);

    const postsRes: { data: unknown[] | null; error: unknown } = rpcPostsRes;
    if (postsRes.error || !postsRes.data || postsRes.data.length === 0) return [];

    const boardNameById = new Map<string, string>();
    for (const b of boardsRes.data ?? []) {
      boardNameById.set(b.id, b.name);
    }

    const rawPosts = postsRes.data as unknown as MaskedPostRowInput[];
    const postIds = rawPosts.map((p) => p.id);
    const currentUserId = authData.user.id;

    const [rpcCommentsRes, likesRes, reportsRes] = await Promise.all([
      supabase.rpc('get_masked_post_comments', { p_post_ids: postIds }),
      currentUserId
        ? supabase.from('post_likes').select('post_id').eq('user_id', currentUserId).in('post_id', postIds)
        : Promise.resolve({ data: [] as { post_id: string }[] }),
      currentUserId
        ? supabase.from('post_reports').select('post_id').eq('reporter_id', currentUserId).in('post_id', postIds)
        : Promise.resolve({ data: [] as { post_id: string }[] }),
    ]);

    const rawComments: MaskedCommentRowInput[] = !rpcCommentsRes.error
      ? ((rpcCommentsRes.data ?? []) as MaskedCommentRowInput[])
      : [];

    // Strictly exclude `is_anonymous = true` rows from any `users` table lookup
    const authorIds = collectNonAnonymousAuthorIds([...rawPosts, ...rawComments]);

    const authorMap = new Map<string, AuthorProfileLookup>();
    if (authorIds.length > 0) {
      const { data: authorsData } = await supabase.rpc('get_same_university_public_profiles', {
        p_user_ids: authorIds,
      });
      for (const a of (authorsData as Array<{ id: string; nickname: string; exp_points?: number | null }> | null) ?? []) {
        authorMap.set(a.id, { nickname: a.nickname, exp: a.exp_points ?? 0 });
      }
    }

    const likedSet = new Set((likesRes.data ?? []).map((l) => l.post_id));
    const reportedSet = new Set((reportsRes.data ?? []).map((r) => r.post_id));
    const commentsByPost = new Map<string, PostItem['comments']>();

    for (const c of rawComments) {
      const list = commentsByPost.get(c.post_id) ?? [];
      list.push(
        mapMaskedCommentRow({
          row: c,
          currentUserId,
          authorMap,
          formatTime: formatRelativeJa,
          includeRankInAnonAuthor: false,
        })
      );
      commentsByPost.set(c.post_id, list);
    }

    return rawPosts.map((p) =>
      mapMaskedPostRow({
        row: p,
        boardName: boardNameById.get(p.board_id) ?? '何でも板',
        currentUserId,
        authorMap,
        liked: likedSet.has(p.id),
        reportedByMe: reportedSet.has(p.id),
        comments: commentsByPost.get(p.id) ?? [],
        formatTime: formatRelativeJa,
        includeRankInAnonAuthor: false,
      })
    );
  } catch {
    return [];
  }
}

export async function fetchLiveKomaProfiles(
  universityId: string,
  myUserId: string
): Promise<KomaProfile[]> {
  if (!isSupabaseConfigured || !supabase || !universityId) return [];
  try {
    let query = supabase
    const [discRes, likesRes] = await Promise.all([
      supabase.rpc('get_komatomo_discovery_profiles'),
      UUID_RE.test(myUserId)
        ? supabase.from('komatomo_likes').select('to_user_id, like_message').eq('from_user_id', myUserId)
        : Promise.resolve({ data: [] as { to_user_id: string; like_message: string | null }[] }),
    ]);

    if (discRes.error || !discRes.data || discRes.data.length === 0) return [];

    const publicProfilesRes = await supabase.rpc('get_same_university_public_profiles', {
      p_user_ids: (discRes.data as Array<{ user_id: string }>).map((row) => row.user_id),
    });
    const publicProfileById = new Map(
      ((publicProfilesRes.data ?? []) as Array<{
        id: string;
        nickname?: string | null;
        faculty?: string | null;
        grade?: string | null;
        doodle_no?: number | null;
        custom_photo_key?: string | null;
      }>).map((row) => [row.id, row])
    );
    const likeMap = new Map<string, string | undefined>();
    for (const l of likesRes.data ?? []) {
      likeMap.set(l.to_user_id, l.like_message ?? undefined);
    }

    return (discRes.data as Array<{
      user_id: string;
      university_id: string;
      nickname: string | null;
      faculty: string | null;
      grade: string | null;
      doodle_no: number | null;
      photos: unknown;
      qa_answers: unknown;
      tags: unknown;
      gender?: string | null;
      free_slots?: unknown;
      specs?: Record<string, unknown> | null;
    }>).map((kp, idx) => {
      const accountProfile = publicProfileById.get(kp.user_id);
      return mapKomaDiscoveryProfile({ ...kp, nickname: accountProfile?.nickname || kp.nickname, faculty: accountProfile?.faculty || kp.faculty, grade: accountProfile?.grade || kp.grade, doodle_no: accountProfile?.doodle_no ?? kp.doodle_no, custom_photo_key: accountProfile?.custom_photo_key, liked: likeMap.has(kp.user_id), likeMessage: likeMap.get(kp.user_id), createdOrder: idx + 1 });
    });
  } catch {
    return [];
  }
}

