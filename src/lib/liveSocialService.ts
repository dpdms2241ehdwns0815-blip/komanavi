'use client';

import {
  collectNonAnonymousAuthorIds,
  mapMaskedCommentRow,
  mapMaskedPostRow,
  type AuthorProfileLookup,
  type MaskedCommentRowInput,
  type MaskedPostRowInput,
} from '@/lib/anonymousAuthorMask';
import { uploadImageHybrid } from '@/lib/media/mediaUploadClient';
import type { MediaPurpose, MediaQualityMode } from '@/lib/media/imageProcessor';
import { sharedRealtimeManager } from '@/lib/realtimeManager';
import { dispatchSocialPushEvent } from '@/lib/liveLocationAndPush';
import { decodeRemoteChatBody, encodeRemoteChatBody } from '@/lib/chatMessageEnvelope';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type {
  ChatMessage,
  FriendNote,
  KomaThread,
  KomaPhotoItem,
  KomaProfile,
  KomaPurposeBadge,
  KomaSpecs,
  PostItem,
} from '@/types/komanavi';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KOMA_PHOTO_BUCKET = 'komatomo-photos';

export interface UniversityRealtimeParams {
  universityId: string;
  myUserId: string;
  onNewFootprint?: (viewerNickname: string) => void;
  onBoardChanged?: () => void;
  onNoteChanged?: () => void;
  onKomaThreadChanged?: () => void;
}

export interface UpsertLiveKomaProfileInput {
  userId: string;
  universityId: string;
  nickname: string;
  faculty: string;
  yearNum: number;
  gender: '男性' | '女性' | '非公開';
  showGender: boolean;
  showFaculty: boolean;
  showGrade: boolean;
  purposeBadge: KomaPurposeBadge;
  konomiCards: string[];
  specs: KomaSpecs;
  photos: KomaPhotoItem[];
  freeSlots: string[];
  asiatoNotifEnabled: boolean;
}

function formatRelativeJa(iso?: string | null): string {
  if (!iso) return 'たった今';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'たった今';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}分前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}時間前`;
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function parseDataUrlToBlob(dataUrl: string): { blob: Blob; ext: string } | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  const mimeType = match[1];
  const base64 = match[2];
  const byteStr = atob(base64);
  const bytes = new Uint8Array(byteStr.length);
  for (let i = 0; i < byteStr.length; i++) {
    bytes[i] = byteStr.charCodeAt(i);
  }
  const rawExt = mimeType.split('/')[1] ?? 'jpg';
  const ext = rawExt.replace('jpeg', 'jpg').replace(/[^a-zA-Z0-9]/g, '') || 'jpg';
  return { blob: new Blob([bytes], { type: mimeType }), ext };
}

export interface BoardPostsCursorOptions {
  beforeCreatedAt?: string;
  boardId?: string;
  limit?: number;
}

export async function fetchLiveBoardPosts(
  universityId: string,
  options?: BoardPostsCursorOptions
): Promise<PostItem[]> {
  if (!isSupabaseConfigured || !supabase || !universityId) return [];
  const pageSize = Math.max(1, Math.min(50, options?.limit ?? 30));
  try {
    const buildPostsQuery = (source: 'v_posts_masked' | 'posts') => {
      const cols =
        source === 'v_posts_masked'
          ? 'id, board_id, author_id, is_mine, is_anonymous, author_nickname, author_exp_points, title, body, like_count, report_count, is_blinded, created_at'
          : 'id, board_id, author_id, is_anonymous, title, body, like_count, report_count, is_blinded, created_at';
      let q = supabase!
        .from(source)
        .select(cols)
        .eq('university_id', universityId)
        .eq('is_blinded', false)
        .order('created_at', { ascending: false })
        .limit(pageSize);
      if (options?.boardId) {
        q = q.eq('board_id', options.boardId);
      }
      if (options?.beforeCreatedAt) {
        q = q.lt('created_at', options.beforeCreatedAt);
      }
      return q;
    };

    const [boardsRes, rpcPostsRes, authRes] = await Promise.all([
      supabase.from('boards').select('id, name').eq('university_id', universityId),
      supabase.rpc('get_masked_board_posts', {
        p_university_id: universityId,
        p_board_id: options?.boardId ?? null,
        p_before_created_at: options?.beforeCreatedAt ?? null,
        p_limit: pageSize,
      }),
      supabase.auth.getUser(),
    ]);

    let postsRes: { data: unknown[] | null; error: unknown } = rpcPostsRes;
    if (postsRes.error) {
      const viewPostsRes = await buildPostsQuery('v_posts_masked');
      postsRes = viewPostsRes.error ? await buildPostsQuery('posts') : viewPostsRes;
    }
    if (postsRes.error || !postsRes.data || postsRes.data.length === 0) return [];

    const boardNameById = new Map<string, string>();
    for (const b of boardsRes.data ?? []) {
      boardNameById.set(b.id, b.name);
    }

    const rawPosts = postsRes.data as unknown as MaskedPostRowInput[];
    const postIds = rawPosts.map((p) => p.id);
    const currentUserId = authRes.data.user?.id ?? null;

    const [rpcCommentsRes, likesRes, reportsRes] = await Promise.all([
      supabase.rpc('get_masked_post_comments', { p_post_ids: postIds }),
      currentUserId
        ? supabase.from('post_likes').select('post_id').eq('user_id', currentUserId).in('post_id', postIds)
        : Promise.resolve({ data: [] as { post_id: string }[] }),
      currentUserId
        ? supabase.from('post_reports').select('post_id').eq('reporter_id', currentUserId).in('post_id', postIds)
        : Promise.resolve({ data: [] as { post_id: string }[] }),
    ]);

    let rawComments: MaskedCommentRowInput[] = (rpcCommentsRes.data ?? []) as MaskedCommentRowInput[];
    if (rpcCommentsRes.error) {
      const maskedCommentsRes = await supabase
        .from('v_post_comments_masked')
        .select('id, post_id, author_id, is_mine, is_op, is_anonymous, anon_label, author_nickname, author_exp_points, body, upvotes, downvotes, created_at')
        .in('post_id', postIds)
        .order('created_at', { ascending: true });
      if (maskedCommentsRes.error) {
        const fallbackCommentsRes = await supabase
          .from('post_comments')
          .select('id, post_id, author_id, is_anonymous, anon_label, body, created_at')
          .in('post_id', postIds)
          .order('created_at', { ascending: true });
        rawComments = (fallbackCommentsRes.data ?? []) as MaskedCommentRowInput[];
      } else {
        rawComments = (maskedCommentsRes.data ?? []) as MaskedCommentRowInput[];
      }
    }

    // Strictly exclude `is_anonymous = true` rows from any `users` table lookup
    const authorIds = collectNonAnonymousAuthorIds([...rawPosts, ...rawComments]);

    const authorMap = new Map<string, AuthorProfileLookup>();
    if (authorIds.length > 0) {
      const { data: authorsData } = await supabase
        .from('users')
        .select('id, nickname, exp_points')
        .in('id', authorIds);
      for (const a of authorsData ?? []) {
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

export async function fetchLiveFriendNotes(universityId: string): Promise<FriendNote[]> {
  if (!isSupabaseConfigured || !supabase || !universityId) return [];
  try {
    const nowIso = new Date().toISOString();
    const [notesRes, authRes] = await Promise.all([
      supabase
        .from('status_notes')
        .select('id, user_id, body, expires_at, created_at')
        .eq('university_id', universityId)
        .gt('expires_at', nowIso)
        .order('created_at', { ascending: false })
        .limit(30),
      supabase.auth.getUser(),
    ]);

    if (notesRes.error || !notesRes.data || notesRes.data.length === 0) return [];

    const userIds = Array.from(new Set(notesRes.data.map((n) => n.user_id).filter(Boolean)));
    const noteIds = notesRes.data.map((n) => n.id);
    const currentUserId = authRes.data.user?.id ?? null;

    const [usersRes, readsRes] = await Promise.all([
      userIds.length > 0
        ? supabase.from('users').select('id, nickname, doodle_no').in('id', userIds)
        : Promise.resolve({ data: [] as { id: string; nickname: string; doodle_no: number | null }[] }),
      currentUserId
        ? supabase.from('status_note_reads').select('note_id').eq('reader_id', currentUserId).in('note_id', noteIds)
        : Promise.resolve({ data: [] as { note_id: string }[] }),
    ]);

    const userMap = new Map<string, { nickname: string; doodleIdx: number }>();
    for (const u of usersRes.data ?? []) {
      userMap.set(u.id, {
        nickname: u.nickname || '学生',
        doodleIdx: Math.max(0, Math.min(34, (u.doodle_no ?? 1) - 1)),
      });
    }
    const readSet = new Set((readsRes.data ?? []).map((r) => r.note_id));

    return notesRes.data.map((n) => {
      const u = userMap.get(n.user_id);
      const remainingMin = Math.max(
        1,
        Math.min(60, Math.ceil((new Date(n.expires_at).getTime() - Date.now()) / 60_000))
      );
      return {
        id: n.id,
        threadId: n.user_id,
        name: u?.nickname ?? '学生',
        doodleIdx: u?.doodleIdx ?? 0,
        text: n.body,
        remaining: remainingMin,
        unread: !readSet.has(n.id),
        friendsOnly: true,
      };
    });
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
      .from('v_komatomo_discovery')
      .select('user_id, university_id, nickname, faculty, grade, doodle_no, photos, qa_answers, tags')
      .eq('university_id', universityId)
      .limit(50);

    if (UUID_RE.test(myUserId)) {
      query = query.neq('user_id', myUserId);
    }

    const [discRes, likesRes, footprintsRes, v10FootprintsRes] = await Promise.all([
      query,
      UUID_RE.test(myUserId)
        ? supabase.from('komatomo_likes').select('to_user_id, like_message').eq('from_user_id', myUserId)
        : Promise.resolve({ data: [] as { to_user_id: string; like_message: string | null }[] }),
      UUID_RE.test(myUserId)
        ? supabase.from('komatomo_footprints').select('visitor_id, visited_at').eq('target_id', myUserId)
        : Promise.resolve({ data: [] as { visitor_id: string; visited_at: string }[] }),
      UUID_RE.test(myUserId)
        ? supabase.from('koma_footprints').select('viewer_user_id, viewed_at').eq('target_user_id', myUserId)
        : Promise.resolve({ data: [] as { viewer_user_id: string; viewed_at: string }[] }),
    ]);

    if (discRes.error || !discRes.data || discRes.data.length === 0) return [];

    const likeMap = new Map<string, string | undefined>();
    for (const l of likesRes.data ?? []) {
      likeMap.set(l.to_user_id, l.like_message ?? undefined);
    }

    const footprintTimeMap = new Map<string, number>();
    const footprintMap = new Map<string, string>();
    const recordFp = (visitorId: string, iso: string) => {
      if (!visitorId || !iso) return;
      const ms = new Date(iso).getTime();
      const prevMs = footprintTimeMap.get(visitorId) ?? -1;
      if (ms >= prevMs) {
        footprintTimeMap.set(visitorId, ms);
        footprintMap.set(visitorId, formatRelativeJa(iso));
      }
    };
    for (const fp of footprintsRes.data ?? []) {
      recordFp(fp.visitor_id, fp.visited_at);
    }
    for (const fp of v10FootprintsRes.data ?? []) {
      recordFp(fp.viewer_user_id, fp.viewed_at);
    }

    return discRes.data.map((kp, idx) => {
      const rawPhotos = Array.isArray(kp.photos)
        ? (kp.photos as { scene?: KomaPhotoItem['scene']; caption?: string; customUrl?: string }[])
        : [];
      const rawQa = Array.isArray(kp.qa_answers)
        ? (kp.qa_answers as { q?: string; a?: string }[])
        : [];
      const gradeStr = String(kp.grade ?? '2回生');
      const yearNum = Number(gradeStr.match(/^(\d)/)?.[1] ?? '2');
      const tags = Array.isArray(kp.tags) ? (kp.tags as string[]) : [];

      return {
        id: kp.user_id,
        name: kp.nickname,
        ageOrYear: gradeStr,
        sub: `${kp.faculty} · ${gradeStr}`,
        faculty: kp.faculty,
        yearNum,
        showGender: false,
        showFaculty: true,
        showGrade: true,
        purposeBadge: '友だち探し',
        doodleIdx: Math.max(0, Math.min(34, (kp.doodle_no ?? 1) - 1)),
        liked: likeMap.has(kp.user_id),
        likeMessage: likeMap.get(kp.user_id),
        promotedToMap: false,
        footprintAt: footprintMap.get(kp.user_id),
        createdOrder: idx + 1,
        freeMatch: [],
        konomiCards: tags,
        specs: {
          height: '非公開',
          birthplace: '日本',
          bloodType: '非公開',
          mbti: '非公開',
          alcohol: 'ときどき飲む',
          smoking: '吸わない',
          holiday: '土日休み',
          replyPace: '1日に数回',
          meetPref: 'まずはメッセージから',
          bio: `${kp.faculty} ${gradeStr}のキャンパスメンバーです。`,
        },
        photos: rawPhotos.map((ph) => ({
          scene: ph.scene ?? 'campus_coffee',
          caption: ph.caption ?? '',
          ...(ph.customUrl ? { customUrl: ph.customUrl } : {}),
        })),
        qa: rawQa.map((q) => ({ q: q.q ?? '', a: q.a ?? '' })),
      };
    });
  } catch {
    return [];
  }
}

export async function syncKomaPhotosToStorage(
  userId: string,
  photos: KomaPhotoItem[]
): Promise<KomaPhotoItem[]> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(userId) || photos.length === 0) {
    return photos;
  }

  const client = supabase;
  return Promise.all(
    photos.map(async (photo, idx) => {
      if (!photo.customUrl || !photo.customUrl.startsWith('data:')) {
        return photo;
      }
      try {
        const parsed = parseDataUrlToBlob(photo.customUrl);
        if (!parsed) return photo;
        const objectPath = `${userId}/koma_${Date.now()}_${idx}.${parsed.ext}`;
        const { error: uploadErr } = await client.storage
          .from(KOMA_PHOTO_BUCKET)
          .upload(objectPath, parsed.blob, { upsert: true, contentType: parsed.blob.type });
        if (uploadErr) return photo;
        const { data } = client.storage.from(KOMA_PHOTO_BUCKET).getPublicUrl(objectPath);
        if (!data?.publicUrl) return photo;
        return { ...photo, customUrl: data.publicUrl };
      } catch {
        return photo;
      }
    })
  );
}

export async function upsertLiveKomaProfile(
  profile: UpsertLiveKomaProfileInput
): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(profile.userId)) {
    return { ok: false };
  }
  try {
    const { error } = await supabase.from('komatomo_profiles').upsert({
      user_id: profile.userId,
      university_id: profile.universityId,
      is_active: true,
      photos: profile.photos,
      tags: profile.konomiCards,
      konomi_cards: profile.konomiCards,
      specs: {
        ...profile.specs,
        gender: profile.gender,
        showGender: profile.showGender,
        showFaculty: profile.showFaculty,
        showGrade: profile.showGrade,
        purposeBadge: profile.purposeBadge,
        freeSlots: profile.freeSlots,
        asiatoNotifEnabled: profile.asiatoNotifEnabled,
        yearNum: profile.yearNum,
      },
      updated_at: new Date().toISOString(),
    });
    return error ? { ok: false, error: error.message } : { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function subscribeUniversityRealtime(params: UniversityRealtimeParams): () => void {
  if (!isSupabaseConfigured || !supabase || !params.universityId) return () => {};
  const client = supabase;
  const channelKey = `komanavi-uni-social-${params.universityId}-${UUID_RE.test(params.myUserId) ? params.myUserId : 'anon'}`;

  return sharedRealtimeManager.subscribe(channelKey, () => {
    let channel = client
      .channel(channelKey)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'posts', filter: `university_id=eq.${params.universityId}` },
        () => {
          params.onBoardChanged?.();
        }
      )
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'post_comments' }, () => {
        params.onBoardChanged?.();
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'status_notes', filter: `university_id=eq.${params.universityId}` },
        () => {
          params.onNoteChanged?.();
        }
      );

    if (UUID_RE.test(params.myUserId)) {
      channel = channel
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'komatomo_footprints',
            filter: `target_id=eq.${params.myUserId}`,
          },
          (payload) => {
            const visitorId = (payload.new as { visitor_id?: string } | null)?.visitor_id;
            if (!visitorId || !params.onNewFootprint) return;
            void client
              .from('users')
              .select('nickname')
              .eq('id', visitorId)
              .maybeSingle()
              .then(({ data }) => {
                params.onNewFootprint?.(data?.nickname || 'キャンパスメンバー');
              });
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'koma_footprints',
            filter: `target_user_id=eq.${params.myUserId}`,
          },
          (payload) => {
            const visitorId = (payload.new as { viewer_user_id?: string } | null)?.viewer_user_id;
            if (!visitorId || !params.onNewFootprint) return;
            void client
              .from('users')
              .select('nickname')
              .eq('id', visitorId)
              .maybeSingle()
              .then(({ data }) => {
                params.onNewFootprint?.(data?.nickname || 'キャンパスメンバー');
              });
          }
        )
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'komatomo_messages' },
          () => {
            params.onKomaThreadChanged?.();
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'komatomo_threads', filter: `university_id=eq.${params.universityId}` },
          () => {
            params.onKomaThreadChanged?.();
          }
        );
    }

    channel.subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  });
}

// =============================================================================
// Phase 2 Complete Extensions: Avatars/Post Storage, KomaTomo Chat & 1-Time Photo,
// Author Blocks, Flea Status, 60-Min Notes Write/Read, & Server Rank EXP Sync
// =============================================================================

export async function uploadImageToBucket(
  bucket: 'avatars' | 'post-images' | 'komatomo-photos',
  userId: string,
  dataUrl: string,
  prefix: string,
  mode: MediaQualityMode = 'standard'
): Promise<string | null> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(userId) || !dataUrl.startsWith('data:')) {
    return null;
  }
  const parsed = parseDataUrlToBlob(dataUrl);
  if (!parsed) return null;

  const purpose: MediaPurpose = bucket === 'post-images' ? 'board' : 'avatar';
  const effectiveMode: MediaQualityMode = purpose === 'avatar' ? 'standard' : mode;

  // Phase A1 Hybrid 2-Tier WebP + R2 Zero-Egress Pipeline (safe fallback to compressed Blob on Supabase)
  let uploadBlob: Blob = parsed.blob;
  let uploadExt = parsed.ext;
  try {
    const hybrid = await uploadImageHybrid({
      file: parsed.blob,
      purpose,
      mode: effectiveMode,
    });
    if (hybrid.ok && hybrid.publicUrl) {
      return hybrid.publicUrl;
    }
    if (hybrid.processed?.blob) {
      uploadBlob = hybrid.processed.blob;
      uploadExt = hybrid.processed.ext;
    }
  } catch {
    // Non-destructive fallback to original blob if browser Canvas/WebP fails
  }

  const objectPath = `${userId}/${prefix}_${Date.now()}.${uploadExt}`;
  try {
    const { error } = await supabase.storage
      .from(bucket)
      .upload(objectPath, uploadBlob, { upsert: true, contentType: uploadBlob.type || parsed.blob.type });
    if (error) return null;
    const { data } = supabase.storage.from(bucket).getPublicUrl(objectPath);
    return data?.publicUrl ?? null;
  } catch {
    return null;
  }
}

export async function fetchBlockedAuthorsRemote(userId: string): Promise<string[]> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(userId)) return [];
  try {
    const { data, error } = await supabase
      .from('user_blocks')
      .select('blocked_label')
      .eq('blocker_id', userId);
    if (error || !data) return [];
    return data.map((r) => r.blocked_label);
  } catch {
    return [];
  }
}

export async function blockAuthorRemote(
  userId: string,
  universityId: string,
  blockedLabel: string
): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(userId) || !blockedLabel.trim()) return;
  try {
    await supabase.from('user_blocks').upsert({
      blocker_id: userId,
      university_id: universityId,
      blocked_label: blockedLabel.trim(),
    });
  } catch {
    // ignore offline error
  }
}

export async function clearBlockedAuthorsRemote(userId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(userId)) return;
  try {
    await supabase.from('user_blocks').delete().eq('blocker_id', userId);
  } catch {
    // ignore
  }
}

export async function updatePostFleaStatusRemote(
  postId: string,
  fleaStatus: '募集中' | '取引中' | '手渡し完了'
): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(postId)) return;
  try {
    await supabase.from('posts').update({ flea_status: fleaStatus }).eq('id', postId);
  } catch {
    // ignore
  }
}

export async function upsertMyStatusNoteRemote(params: {
  userId: string;
  universityId: string;
  body: string;
}): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(params.userId)) return;
  try {
    await supabase.from('status_notes').delete().eq('user_id', params.userId);
    if (!params.body.trim()) return;
    await supabase.from('status_notes').insert({
      user_id: params.userId,
      university_id: params.universityId,
      body: params.body.trim(),
      expires_at: new Date(Date.now() + 60 * 60_000).toISOString(),
    });
  } catch {
    // ignore
  }
}

export async function markStatusNoteReadRemote(noteId: string, readerId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(noteId) || !UUID_RE.test(readerId)) return;
  try {
    await supabase.from('status_note_reads').upsert({
      note_id: noteId,
      reader_id: readerId,
      read_at: new Date().toISOString(),
    });
  } catch {
    // ignore
  }
}

export async function syncUserRankExpRemote(params: {
  userId: string;
  universityId: string;
  expPoints: number;
}): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(params.userId)) return;
  try {
    await supabase.rpc('sync_user_rank_exp', {
      p_user_id: params.userId,
      p_university_id: params.universityId,
      p_exp_points: Math.max(0, Math.round(params.expPoints)),
    });
  } catch {
    // ignore
  }
}

export async function createOrGetLiveKomaThread(params: {
  universityId: string;
  myUserId: string;
  peerUserId: string;
}): Promise<string | null> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(params.myUserId) || !UUID_RE.test(params.peerUserId)) {
    return null;
  }
  const [userA, userB] =
    params.myUserId < params.peerUserId
      ? [params.myUserId, params.peerUserId]
      : [params.peerUserId, params.myUserId];
  try {
    const { data: existing } = await supabase
      .from('komatomo_threads')
      .select('id')
      .eq('user_a', userA)
      .eq('user_b', userB)
      .maybeSingle();
    if (existing?.id) return existing.id;

    const { data: created } = await supabase
      .from('komatomo_threads')
      .insert({ university_id: params.universityId, user_a: userA, user_b: userB })
      .select('id')
      .single();
    return created?.id ?? null;
  } catch {
    return null;
  }
}

export async function sendLiveKomaMessageRemote(params: {
  threadId: string;
  senderId: string;
  msgType: 'text' | 'onetime';
  body?: string;
  scene?: string;
  photoUrl?: string;
  extra?: Partial<ChatMessage>;
}): Promise<string | null> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(params.threadId) || !UUID_RE.test(params.senderId)) {
    return null;
  }
  try {
    const encodedBody = params.msgType === 'onetime'
      ? (params.body ?? null)
      : encodeRemoteChatBody(params.body ?? '', params.extra);
    const resolvedPhotoUrl = params.photoUrl ?? params.extra?.mediaUrl ?? null;
    const { data, error } = await supabase
      .from('komatomo_messages')
      .insert({
        thread_id: params.threadId,
        sender_id: params.senderId,
        msg_type: params.msgType,
        body: encodedBody,
        scene: params.scene ?? params.extra?.scene ?? null,
        photo_url: resolvedPhotoUrl,
        expires_at: params.msgType === 'onetime' ? new Date(Date.now() + 24 * 3600_000).toISOString() : null,
      })
      .select('id')
      .single();
    await supabase
      .from('komatomo_threads')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', params.threadId);
    if (!error && data?.id) {
      void dispatchSocialPushEvent({
        eventType: 'koma_dm',
        threadId: params.threadId,
        previewText: params.msgType === 'onetime' ? '1回表示の写真を送信しました' : (params.body || 'メディアを送信しました'),
      });
    }
    return data?.id ?? null;
  } catch {
    return null;
  }
}

export async function markLiveOneTimePhotoOpenedRemote(messageId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(messageId)) return;
  try {
    await supabase
      .from('komatomo_messages')
      .update({ is_opened: true, opened_at: new Date().toISOString() })
      .eq('id', messageId);
  } catch {
    // ignore
  }
}

export async function fetchLiveKomaThreads(
  universityId: string,
  myUserId: string
): Promise<KomaThread[]> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(myUserId)) return [];
  try {
    const { data: threads } = await supabase
      .from('komatomo_threads')
      .select('id, user_a, user_b, updated_at')
      .eq('university_id', universityId)
      .or(`user_a.eq.${myUserId},user_b.eq.${myUserId}`)
      .order('updated_at', { ascending: false })
      .limit(30);
    if (!threads || threads.length === 0) return [];

    const threadIds = threads.map((t) => t.id);
    const peerIds = threads.map((t) => (t.user_a === myUserId ? t.user_b : t.user_a));

    const [msgsRes, peersRes] = await Promise.all([
      supabase
        .from('komatomo_messages')
        .select('id, thread_id, sender_id, msg_type, body, scene, photo_url, is_opened, created_at')
        .in('thread_id', threadIds)
        .order('created_at', { ascending: true }),
      supabase.from('users').select('id, nickname, faculty, grade, doodle_no').in('id', peerIds),
    ]);

    const peerMap = new Map(
      (peersRes.data ?? []).map((u) => [
        u.id,
        {
          name: u.nickname || '学生',
          sub: `${u.faculty ?? ''} · ${u.grade ?? ''}`.trim(),
          doodleIdx: Math.max(0, Math.min(34, (u.doodle_no ?? 1) - 1)),
        },
      ])
    );

    const msgsByThread = new Map<string, KomaThread['messages']>();
    for (const m of msgsRes.data ?? []) {
      const list = msgsByThread.get(m.thread_id) ?? [];
      if (m.msg_type === 'onetime') {
        list.push({
          id: m.id,
          from: m.sender_id === myUserId ? 'me' : 'them',
          type: 'onetime',
          scene: (m.scene as 'campus_coffee') ?? 'campus_coffee',
          mediaUrl: m.photo_url ?? undefined,
          label: '1回表示の写真 · 10秒',
          opened: Boolean(m.is_opened),
          time: formatRelativeJa(m.created_at),
          createdAtIso: m.created_at,
        });
      } else {
        const decoded = decodeRemoteChatBody(m.body);
        list.push({
          id: m.id,
          from: m.sender_id === myUserId ? 'me' : 'them',
          type: 'text',
          text: decoded.text,
          mediaType: decoded.extra.mediaType,
          mediaUrl: decoded.extra.mediaUrl ?? m.photo_url ?? undefined,
          scene: (decoded.extra.scene ?? (m.scene as KomaPhotoItem['scene'] | undefined)),
          fileName: decoded.extra.fileName,
          fileSize: decoded.extra.fileSize,
          mimeType: decoded.extra.mimeType,
          voiceDurationSec: decoded.extra.voiceDurationSec,
          viewMode: decoded.extra.viewMode,
          maxViews: decoded.extra.maxViews,
          replyToId: decoded.extra.replyToId,
          replyPreview: decoded.extra.replyPreview,
          time: formatRelativeJa(m.created_at),
          createdAtIso: m.created_at,
        });
      }
      msgsByThread.set(m.thread_id, list);
    }

    return threads.map((t) => {
      const peerId = t.user_a === myUserId ? t.user_b : t.user_a;
      const peer = peerMap.get(peerId);
      const threadMsgs = msgsByThread.get(t.id) ?? [];
      const lastMsg = threadMsgs[threadMsgs.length - 1];
      return {
        id: t.id,
        profileId: peerId,
        name: peer?.name ?? '学生',
        sub: peer?.sub ?? '',
        doodleIdx: peer?.doodleIdx ?? 0,
        unread: Boolean(lastMsg && lastMsg.from === 'them'),
        time: formatRelativeJa(t.updated_at),
        messages: threadMsgs,
      };
    });
  } catch {
    return [];
  }
}

export async function fetchKomaRequestStatuses(
  userId: string
): Promise<Record<string, 'accepted' | 'declined'>> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(userId)) return {};
  try {
    const { data, error } = await supabase
      .from('koma_talk_request_statuses')
      .select('peer_id, decision')
      .eq('user_id', userId);
    if (error || !data) return {};
    const out: Record<string, 'accepted' | 'declined'> = {};
    for (const row of data) {
      if (row.decision === 'accepted' || row.decision === 'declined') {
        out[String(row.peer_id)] = row.decision;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export async function upsertKomaRequestStatus(
  userId: string,
  peerId: string,
  decision: 'accepted' | 'declined'
): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(userId) || !peerId) return;
  try {
    await supabase.from('koma_talk_request_statuses').upsert({
      user_id: userId,
      peer_id: peerId,
      decision,
      updated_at: new Date().toISOString(),
    });
  } catch {
    // non-fatal offline fallback
  }
}
