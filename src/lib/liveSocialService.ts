'use client';

import {
  collectNonAnonymousAuthorIds,
  mapMaskedCommentRow,
  mapMaskedPostRow,
  type AuthorProfileLookup,
  type MaskedCommentRowInput,
  type MaskedPostRowInput,
} from '@/lib/anonymousAuthorMask';
import {
  moderatePublicImageUpload,
  NSFW_BLOCKED_MESSAGE_JA,
  uploadImageHybrid,
} from '@/lib/media/mediaUploadClient';
import { mapKomaDiscoveryProfile } from '@/lib/komaProfileMapper';
import type { MediaPurpose, MediaQualityMode } from '@/lib/media/imageProcessor';
import { sharedRealtimeManager } from '@/lib/realtimeManager';
import { dispatchSocialPushEvent } from '@/lib/liveLocationAndPush';
import { formatSocialChatPushPreview } from '@/lib/pushNavigation';
import { decodeRemoteChatBody, encodeRemoteChatBody } from '@/lib/chatMessageEnvelope';
import {
  applyKakaoReinstallKomaPolicy,
  getOrInitChatDeviceAnchorMs,
} from '@/lib/chatReinstallPolicy';
import { formatChatBubbleTime } from '@/lib/chatTimestamp';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

// Tracks thread IDs whose updated_at we just touched in sendLiveKomaMessageRemote
// so the resulting komatomo_threads UPDATE realtime echo does not trigger a full thread refetch.
const recentlyTouchedKomaThreadUpdates = new Map<string, number>();
import {
  computeStatusNoteRemainingMinutes,
  createStatusNoteExpiresAt,
} from '@/lib/statusNoteTimer';
import { sortMessagesChronologically } from '@/lib/threadSort';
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
  gender?: '男性' | '女性' | '非公開';
  showGender?: boolean;
  showFaculty: boolean;
  showGrade: boolean;
  purposeBadge: KomaPurposeBadge;
  konomiCards: string[];
  specs: KomaSpecs;
  photos: KomaPhotoItem[];
  freeSlots: string[];
  qa?: Array<{ q: string; a: string }>;
}


function formatRelativeJa(iso?: string | null): string {
  return formatNoticeRelativeDate(iso);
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
        ? supabase.rpc('get_same_university_public_profiles', { p_user_ids: userIds })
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
    const nowMs = Date.now();

    return notesRes.data
      .filter((n) => !currentUserId || n.user_id !== currentUserId)
      .flatMap((n) => {
        const remainingMin = computeStatusNoteRemainingMinutes(n.expires_at, 0, nowMs);
        if (remainingMin <= 0) return [];
        const u = userMap.get(n.user_id);
        if (!u) return [];
        return [
          {
            id: n.id,
            threadId: n.user_id,
            name: u.nickname,
            doodleIdx: u.doodleIdx,
            text: n.body,
            remaining: remainingMin,
            expiresAt: n.expires_at,
            unread: !readSet.has(n.id),
            friendsOnly: true,
          },
        ];
      });
  } catch {
    return [];
  }
}

export async function fetchMyStatusNoteRemote(
  userId: string
): Promise<{ body: string; expiresAt: string; remaining: number } | null> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(userId)) return null;
  try {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const { data, error } = await supabase
      .from('status_notes')
      .select('body, expires_at')
      .eq('user_id', userId)
      .gt('expires_at', nowIso)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data?.body || !data?.expires_at) return null;
    const remaining = computeStatusNoteRemainingMinutes(data.expires_at, 0, nowMs);
    if (remaining <= 0) return null;
    return {
      body: data.body,
      expiresAt: data.expires_at,
      remaining,
    };
  } catch {
    return null;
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

const PURPOSE_BADGE_TO_CATEGORY: Record<KomaPurposeBadge, string> = {
  学内交流: 'campus_friend',
  'ゼミ・研究仲間': 'seminar_research',
  'ごはん・カフェ仲間': 'meal_cafe',
  テスト勉強仲間: 'study_group',
  '趣味・サークル仲間': 'circle_hobby',
  空きコマ雑談: 'free_slot',
};

export async function upsertLiveKomaProfile(
  profile: UpsertLiveKomaProfileInput
): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(profile.userId)) {
    return { ok: false };
  }
  try {
    const cleanPhotos = profile.photos.slice(0, 5).map((photo) => ({
      scene: photo.scene,
      caption: (photo.caption ?? '').trim().slice(0, 20),
      ...(photo.customUrl ? { customUrl: photo.customUrl } : {}),
    }));
    const nowIso = new Date().toISOString();
    const payload = {
      user_id: profile.userId,
      university_id: profile.universityId,
      is_active: true,
      campus_purpose_category: PURPOSE_BADGE_TO_CATEGORY[profile.purposeBadge] ?? 'campus_friend',
      is_community_guideline_accepted: true,
      guideline_accepted_at: nowIso,
      photos: cleanPhotos,
      tags: profile.konomiCards,
      konomi_cards: profile.konomiCards,
      ...(Array.isArray(profile.qa) ? { qa_answers: profile.qa.slice(0, 5) } : {}),
      specs: {
        ...profile.specs,
        showFaculty: profile.showFaculty,
        showGrade: profile.showGrade,
        purposeBadge: profile.purposeBadge,
        freeSlots: profile.freeSlots,
        yearNum: profile.yearNum,
      },
      updated_at: nowIso,
    };
    const { error } = await supabase
      .from('komatomo_profiles')
      .upsert(payload, { onConflict: 'user_id' });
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
      .channel(`${channelKey}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`)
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
          { event: 'INSERT', schema: 'public', table: 'komatomo_messages' },
          (payload) => {
            const senderId = (payload?.new as { sender_id?: string } | undefined)?.sender_id;
            if (senderId && senderId === params.myUserId) return;
            params.onKomaThreadChanged?.();
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'komatomo_threads', filter: `university_id=eq.${params.universityId}` },
          (payload) => {
            if (payload?.eventType === 'UPDATE') {
              const updatedId = (payload?.new as { id?: string } | undefined)?.id;
              const touchedAt = updatedId ? recentlyTouchedKomaThreadUpdates.get(updatedId) : undefined;
              if (touchedAt && Date.now() - touchedAt < 3500) {
                return;
              }
            }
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
// Keep NSFW_BLOCKED_MESSAGE_JA imported for callers/re-export clarity
export { NSFW_BLOCKED_MESSAGE_JA };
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
    if (hybrid.nsfwBlocked) {
      return null;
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
    const mod = await moderatePublicImageUpload({
      purpose,
      blob: uploadBlob,
      contentType: uploadBlob.type || parsed.blob.type,
      storageBucket: bucket,
      storagePath: objectPath,
    });
    if (mod.isNsfw) {
      await supabase.storage.from(bucket).remove([objectPath]).catch(() => {});
      return null;
    }
    const { data } = supabase.storage.from(bucket).getPublicUrl(objectPath);
    return data?.publicUrl ?? null;
  } catch {
    return null;
  }
}

export const HIDDEN_POSTS_STORAGE_PREFIX = 'komanavi_hidden_posts_v1_';

export function buildHiddenPostsStorageKey(scope?: string | null): string {
  const clean = (scope || 'local').trim().replace(/[^a-zA-Z0-9._@-]/g, '_') || 'local';
  return `${HIDDEN_POSTS_STORAGE_PREFIX}${clean}`;
}

export function loadHiddenPostIds(scope?: string | null): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(buildHiddenPostsStorageKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(new Set(parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)));
  } catch {
    return [];
  }
}

export function saveHiddenPostIds(scope: string | null | undefined, ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const unique = Array.from(new Set(ids.filter((v) => typeof v === 'string' && v.trim().length > 0))).slice(-300);
    const key = buildHiddenPostsStorageKey(scope);
    if (unique.length === 0) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(unique));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function applyHiddenPostIds<T extends { id: string; hidden?: boolean }>(
  posts: T[],
  hiddenIds: Iterable<string>
): T[] {
  const set = hiddenIds instanceof Set ? hiddenIds : new Set(hiddenIds);
  if (set.size === 0) return posts;
  let changed = false;
  const next = posts.map((p) => {
    if (set.has(p.id) && !p.hidden) {
      changed = true;
      return { ...p, hidden: true };
    }
    return p;
  });
  return changed ? next : posts;
}

export function normalizeBlockedAuthorsFromRows(
  rows: Array<{ blocked_label?: unknown; blocked_user_id?: unknown }>,
  rpcUuids: unknown[] = []
): string[] {
  const rowUuids = rows
    .map((r) => (typeof r.blocked_user_id === 'string' ? r.blocked_user_id.trim() : ''))
    .filter((id) => UUID_RE.test(id));
  const cleanRpcUuids = rpcUuids
    .map((id) => String(id ?? '').trim())
    .filter((id) => UUID_RE.test(id));
  // Only retain legacy nickname labels from rows that have NO canonical blocked_user_id UUID,
  // preventing duplicate [nickname, uuid] entries for the same blocked user.
  const legacyOnlyLabels = rows
    .filter((r) => !(typeof r.blocked_user_id === 'string' && UUID_RE.test(r.blocked_user_id.trim())))
    .map((r) => String(r.blocked_label ?? '').trim())
    .filter((label) => label.length > 0 && label !== '匿名' && !label.startsWith('anon_post:'));
  return [...new Set([...rowUuids, ...cleanRpcUuids, ...legacyOnlyLabels])];
}

export async function fetchBlockedAuthorsRemote(userId: string): Promise<string[]> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(userId)) return [];
  try {
    const [{ data, error }, { data: blockedIds, error: idsError }] = await Promise.all([
      supabase
        .from('user_blocks')
        .select('blocked_label, blocked_user_id')
        .eq('blocker_id', userId),
      supabase.rpc('get_my_blocked_user_ids'),
    ]);
    if (error && idsError) throw error;
    return normalizeBlockedAuthorsFromRows(
      (data ?? []) as Array<{ blocked_label?: unknown; blocked_user_id?: unknown }>,
      Array.isArray(blockedIds) ? (blockedIds as unknown[]) : []
    );
  } catch {
    return [];
  }
}

export async function blockAuthorRemote(
  userId: string,
  universityId: string,
  blockedLabel: string,
  blockedUserId?: string
): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(userId)) return;
  const cleanLabel = blockedLabel.trim();
  if (!cleanLabel) return;
  try {
    if (blockedUserId && UUID_RE.test(blockedUserId)) {
      const { error } = await supabase.rpc('block_user', {
        p_blocked_user_id: blockedUserId,
        p_university_id: universityId,
        p_legacy_label: cleanLabel === '匿名' ? '' : cleanLabel,
      });
      if (error) throw error;
      return;
    }
    if (cleanLabel === '匿名') {
      throw new Error('ANONYMOUS_LABEL_BLOCK_FORBIDDEN');
    }
    const { error } = await supabase.from('user_blocks').upsert({
      blocker_id: userId,
      university_id: universityId,
      blocked_label: cleanLabel,
    });
    if (error) throw error;
  } catch {
    throw new Error('ブロックを保存できませんでした。通信状態を確認して再試行してください。');
  }
}

export async function blockPostAuthorRemote(postId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(postId)) return;
  const { error } = await supabase.rpc('block_post_author', {
    p_post_id: postId,
  });
  if (error) {
    throw new Error('ブロックを保存できませんでした。通信状態を確認して再試行してください。');
  }
}

export async function unblockUserRemote(blockedUserIdOrLabel: string, blockerUserId?: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase) return false;
  const clean = blockedUserIdOrLabel.trim();
  if (!clean) return false;
  try {
    if (UUID_RE.test(clean)) {
      const { error } = await supabase.rpc('unblock_user', {
        p_blocked_user_id: clean,
      });
      return !error;
    }
    if (blockerUserId && UUID_RE.test(blockerUserId)) {
      const { error } = await supabase
        .from('user_blocks')
        .delete()
        .eq('blocker_id', blockerUserId)
        .eq('blocked_label', clean);
      return !error;
    }
    return false;
  } catch {
    return false;
  }
}

export async function clearBlockedAuthorsRemote(userId: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(userId)) return false;
  try {
    const { error: rpcErr } = await supabase.rpc('clear_my_user_blocks');
    if (!rpcErr) return true;
    const { error } = await supabase.from('user_blocks').delete().eq('blocker_id', userId);
    return !error;
  } catch {
    return false;
  }
}

export async function updatePostFleaStatusRemote(
  postId: string,
  fleaStatus: '募集中' | '取引中' | '取引完了' | '手渡し完了'
): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(postId)) return false;
  try {
    const { data, error } = await supabase
      .from('posts')
      .update({ flea_status: fleaStatus })
      .eq('id', postId)
      .select('id');
    return !error && Array.isArray(data) && data.length > 0;
  } catch {
    return false;
  }
}

export async function upsertMyStatusNoteRemote(params: {
  userId: string;
  universityId: string;
  body: string;
  expiresAt?: string;
}): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(params.userId)) return;
  try {
    await supabase.from('status_notes').delete().eq('user_id', params.userId);
    if (!params.body.trim()) return;
    const expiresAt =
      typeof params.expiresAt === 'string' && Number.isFinite(Date.parse(params.expiresAt))
        ? params.expiresAt
        : createStatusNoteExpiresAt();
    await supabase.from('status_notes').insert({
      user_id: params.userId,
      university_id: params.universityId,
      body: params.body.trim(),
      expires_at: expiresAt,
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
  clientMessageId?: string;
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
    const insertPayload: Record<string, unknown> = {
      thread_id: params.threadId,
      sender_id: params.senderId,
      msg_type: params.msgType,
      body: encodedBody,
      scene: params.scene ?? params.extra?.scene ?? null,
      photo_url: resolvedPhotoUrl,
      expires_at: params.msgType === 'onetime' ? new Date(Date.now() + 24 * 3600_000).toISOString() : null,
    };
    if (params.clientMessageId && UUID_RE.test(params.clientMessageId)) {
      insertPayload.id = params.clientMessageId;
    }
    const { data, error } = await supabase
      .from('komatomo_messages')
      .insert(insertPayload)
      .select('id')
      .single();
    const touchNow = Date.now();
    recentlyTouchedKomaThreadUpdates.set(params.threadId, touchNow);
    if (recentlyTouchedKomaThreadUpdates.size > 40) {
      for (const [tid, ts] of recentlyTouchedKomaThreadUpdates) {
        if (touchNow - ts > 10_000) recentlyTouchedKomaThreadUpdates.delete(tid);
      }
    }
    void supabase
      .from('komatomo_threads')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', params.threadId);
    if (!error && data?.id && params.extra?.from !== 'system') {
      void dispatchSocialPushEvent({
        eventType: 'koma_dm',
        threadId: params.threadId,
        previewText: formatSocialChatPushPreview({
          text: params.body,
          mediaType: params.extra?.mediaType,
          msgType: params.msgType,
          fileName: params.extra?.fileName,
          fallback: 'メディアを送信しました',
        }),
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
      .select('id, user_a, user_b, created_at, updated_at')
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
      supabase.rpc('get_same_university_public_profiles', { p_user_ids: peerIds }),
    ]);

    const peerRows =
      (peersRes.data as Array<{
        id: string;
        nickname?: string | null;
        faculty?: string | null;
        grade?: string | null;
        doodle_no?: number | null;
        custom_photo_key?: string | null;
      }> | null) ?? [];
    const peerMap = new Map(
      peerRows.map((u) => [
        u.id,
        {
          name: u.nickname?.trim() || 'キャンパスメンバー',
          sub: [u.faculty, u.grade].filter(Boolean).join(' · '),
          doodleIdx: Math.max(0, Math.min(34, (u.doodle_no ?? 1) - 1)),
          avatarUrl: u.custom_photo_key ?? null,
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
          time: formatChatBubbleTime(m.created_at),
          createdAtIso: m.created_at,
        });
      } else {
        const decoded = decodeRemoteChatBody(m.body);
        list.push({
          id: m.id,
          from: decoded.extra.from === 'system' ? 'system' : m.sender_id === myUserId ? 'me' : 'them',
          type: 'text',
          text: decoded.text,
          sysKind: decoded.extra.sysKind,
          actorName: decoded.extra.actorName,
          mediaType: decoded.extra.mediaType,
          mediaUrl: decoded.extra.mediaUrl ?? m.photo_url ?? undefined,
          mediaUrls: decoded.extra.mediaUrls,
          mediaWidth: decoded.extra.mediaWidth,
          mediaHeight: decoded.extra.mediaHeight,
          scene: (decoded.extra.scene ?? (m.scene as KomaPhotoItem['scene'] | undefined)),
          fileName: decoded.extra.fileName,
          fileSize: decoded.extra.fileSize,
          mimeType: decoded.extra.mimeType,
          voiceDurationSec: decoded.extra.voiceDurationSec,
          viewMode: decoded.extra.viewMode,
          maxViews: decoded.extra.maxViews,
          replyToId: decoded.extra.replyToId,
          replyPreview: decoded.extra.replyPreview,
          time: formatChatBubbleTime(m.created_at),
          createdAtIso: m.created_at,
        });
      }
      msgsByThread.set(m.thread_id, list);
    }

    const createdAtByThreadId = new Map<string, string | null | undefined>(
      threads.map((t) => [t.id, (t as { created_at?: string | null }).created_at ?? t.updated_at])
    );
    const rawThreads: KomaThread[] = threads.map((t) => {
      const peerId = t.user_a === myUserId ? t.user_b : t.user_a;
      const peer = peerMap.get(peerId);
      const isWithdrawn = !peer;
      const threadMsgs = sortMessagesChronologically(msgsByThread.get(t.id) ?? []);
      const lastMsg = threadMsgs[threadMsgs.length - 1];
      return {
        id: t.id,
        profileId: peerId,
        name: isWithdrawn ? '退会済みユーザー' : peer.name,
        avatarUrl: isWithdrawn ? null : (peer.avatarUrl ?? null),
        sub: isWithdrawn ? '退会したユーザー' : peer.sub,
        doodleIdx: isWithdrawn ? 0 : peer.doodleIdx,
        unread: Boolean(lastMsg && lastMsg.from === 'them'),
        ...(isWithdrawn ? { peerWithdrawn: true } : {}),
        time: formatRelativeJa(lastMsg?.createdAtIso ?? t.updated_at),
        messages: threadMsgs,
      };
    });
    const chatDeviceAnchorMs = getOrInitChatDeviceAnchorMs(myUserId);
    return applyKakaoReinstallKomaPolicy({
      threads: rawThreads,
      createdAtByThreadId,
      anchorMs: chatDeviceAnchorMs,
    });
  } catch {
    return [];
  }
}

export async function deleteRemoteKomaThread(threadId: string, myUserId: string): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(threadId) || !UUID_RE.test(myUserId)) {
    return false;
  }
  try {
    const { error } = await supabase
      .from('komatomo_threads')
      .delete()
      .eq('id', threadId)
      .or(`user_a.eq.${myUserId},user_b.eq.${myUserId}`);
    return !error;
  } catch {
    return false;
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

export async function fetchKomaRequestCooldownTimestamps(
  userId: string
): Promise<Record<string, { declinedAtMs?: number }>> {
  if (!isSupabaseConfigured || !supabase || !UUID_RE.test(userId)) return {};
  try {
    const { data, error } = await supabase
      .from('koma_talk_request_statuses')
      .select('peer_id, decision, updated_at')
      .eq('user_id', userId);
    if (error || !data) return {};
    const out: Record<string, { declinedAtMs?: number }> = {};
    for (const row of data) {
      if (row.decision === 'declined' && row.updated_at) {
        const ts = Date.parse(String(row.updated_at));
        if (Number.isFinite(ts) && ts > 0) {
          out[String(row.peer_id)] = { declinedAtMs: ts };
        }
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
