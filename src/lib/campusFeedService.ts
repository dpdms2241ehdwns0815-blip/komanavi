import {
  encodeFeedFreePeriodTags,
  extractFeedFreePeriodFromTags,
  type CampusFeedCategory,
  type CampusFeedComment,
  type CampusFeedPost,
  type CampusIcebreakerRequest,
  type IcebreakerPurposeTag,
  type PhotoFilterPreset,
} from '@/lib/campusFeed';
import { triggerAdminAlertPush } from '@/lib/freshmanAdmission';
import { uploadGroupCoverImage } from '@/lib/campusGroupService';
import { fetchPublicUsersByIds, getUniversityId } from '@/lib/komanaviService';
import { dispatchSocialPushEvent } from '@/lib/liveLocationAndPush';
import { formatNoticeRelativeDate } from '@/lib/noticeDate';
import { withRequestTimeout } from '@/lib/requestTimeout';
import { supabase } from '@/lib/supabase';

type FeedCommentRow = {
  id: string;
  author_id?: string | null;
  author_name: string;
  author_meta?: string | null;
  author_doodle_no?: number | null;
  author_avatar_url?: string | null;
  parent_comment_id?: string | null;
  reply_to_author_name?: string | null;
  text: string;
  created_at: string;
};

type FeedPostRow = {
  id: string;
  university_id: string;
  author_id: string;
  author_name?: string | null;
  author_faculty?: string | null;
  author_year?: string | null;
  author_doodle_no?: number | null;
  author_avatar_url?: string | null;
  author_bio?: string | null;
  category: CampusFeedCategory;
  caption: string;
  photo_url?: string | null;
  photo_urls?: string[] | null;
  filter_preset?: string | null;
  photo_scene?: string | null;
  spot_label?: string | null;
  linked_group_id?: string | null;
  linked_group_title?: string | null;
  tags?: string[] | null;
  report_count?: number | null;
  like_count?: number | null;
  bookmark_count?: number | null;
  share_count?: number | null;
  views?: number | null;
  is_blinded?: boolean | null;
  is_deleted?: boolean | null;
  liked_by_me?: boolean | null;
  bookmarked_by_me?: boolean | null;
  created_at: string;
  comments?: FeedCommentRow[] | null;
};

export interface PersonalFeedPrefs {
  bookmarkedIds: string[];
  hiddenIds: string[];
}

const VALID_SCENES = new Set<NonNullable<CampusFeedPost['photoScene']>>([
  'campus_coffee',
  'library_desk',
  'sunset_walk',
  'studio_camera',
  'circle_stage',
]);

const VALID_FILTERS = new Set<PhotoFilterPreset>(['none', 'mono', 'film', 'vivid']);

const VALID_CATEGORIES = new Set<CampusFeedCategory>([
  '交流',
  '日常・スナップ',
  'カフェ・学食',
  '勉強・ゼミ',
  '就活・資格',
  'サークル・趣味',
]);

export function formatFeedRelativeJa(iso?: string | null): string {
  return formatNoticeRelativeDate(iso);
}

export function mapRemoteFeedComment(row: FeedCommentRow): CampusFeedComment {
  const doodleIdx =
    typeof row.author_doodle_no === 'number' && Number.isFinite(row.author_doodle_no)
      ? Math.max(0, Math.min(34, Math.round(row.author_doodle_no) - 1))
      : undefined;
  return {
    id: row.id,
    ...(row.author_id ? { authorId: row.author_id } : {}),
    authorName: row.author_name || '在学生',
    authorMeta: row.author_meta || '在学生',
    ...(typeof doodleIdx === 'number' ? { authorDoodleIdx: doodleIdx } : {}),
    ...(row.author_avatar_url ? { authorAvatarUrl: row.author_avatar_url } : {}),
    ...(row.parent_comment_id ? { parentCommentId: row.parent_comment_id } : {}),
    ...(row.reply_to_author_name ? { replyToAuthorName: row.reply_to_author_name } : {}),
    text: row.text,
    time: formatFeedRelativeJa(row.created_at),
    createdAtIso: row.created_at,
  };
}

export function mapRemoteFeedPost(row: FeedPostRow, universityName: string): CampusFeedPost {
  const urls = Array.isArray(row.photo_urls)
    ? row.photo_urls.filter((u): u is string => typeof u === 'string' && u.length > 0)
    : [];
  const primaryPhoto = row.photo_url || urls[0] || undefined;
  const resolvedCategory: CampusFeedCategory = VALID_CATEGORIES.has(row.category)
    ? row.category
    : '日常・スナップ';
  const resolvedFilter: PhotoFilterPreset =
    row.filter_preset && VALID_FILTERS.has(row.filter_preset as PhotoFilterPreset)
      ? (row.filter_preset as PhotoFilterPreset)
      : 'none';
  const resolvedScene =
    row.photo_scene && VALID_SCENES.has(row.photo_scene as NonNullable<CampusFeedPost['photoScene']>)
      ? (row.photo_scene as NonNullable<CampusFeedPost['photoScene']>)
      : undefined;

  const parsedFreeTags = extractFeedFreePeriodFromTags(Array.isArray(row.tags) ? row.tags : []);
  return {
    id: row.id,
    universityName,
    authorId: row.author_id,
    authorName: row.author_name || '在学生',
    authorFaculty: row.author_faculty || '在学生',
    authorYear: row.author_year || '',
    authorDoodleIdx: Math.max(0, Math.min(34, ((row.author_doodle_no ?? 1) || 1) - 1)),
    authorAvatarUrl: row.author_avatar_url || undefined,
    authorBio: row.author_bio || undefined,
    authorTemp: 36.8,
    category: resolvedCategory,
    caption: row.caption,
    photoUrl: primaryPhoto,
    photoUrls: urls.length > 0 ? urls : primaryPhoto ? [primaryPhoto] : undefined,
    filterPreset: resolvedFilter,
    photoScene: resolvedScene,
    spotLabel: row.spot_label || undefined,
    ...(parsedFreeTags.freePeriodLabel ? { freePeriodLabel: parsedFreeTags.freePeriodLabel } : {}),
    linkedGroupId: row.linked_group_id || undefined,
    linkedGroupTitle: row.linked_group_title || undefined,
    tags: parsedFreeTags.tags,
    createdAt: formatFeedRelativeJa(row.created_at),
    createdAtIso: row.created_at,
    likeCount: typeof row.like_count === 'number' ? row.like_count : 0,
    bookmarkCount: row.bookmark_count ?? undefined,
    shareCount: row.share_count ?? undefined,
    views: row.views ?? undefined,
    blinded: Boolean(row.is_blinded),
    deleted: Boolean(row.is_deleted),
    likedByMe: Boolean(row.liked_by_me),
    ...(typeof row.bookmarked_by_me === 'boolean' ? { bookmarked: row.bookmarked_by_me } : {}),
    reportCount: row.report_count ?? 0,
    comments: Array.isArray(row.comments) ? row.comments.map(mapRemoteFeedComment) : [],
  };
}

const FEED_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function fetchLiveCampusFeedPosts(
  universityName: string,
  limit = 60,
  cancellation?: AbortSignal
): Promise<CampusFeedPost[]> {
  const client = supabase;
  if (!client) throw new Error('FEED_AUTH_REQUIRED');
  const { data, error } = await withRequestTimeout(
    12_000,
    (signal) => client.rpc('list_campus_feed_posts', { p_limit: limit }).abortSignal(signal),
    cancellation
  );
  if (error) throw error;
  const rows = (data ?? []) as FeedPostRow[];
  const missingAvatarIds = Array.from(
    new Set(
      rows.flatMap((row) => [
        ...(!row.author_avatar_url && FEED_UUID_RE.test(row.author_id) ? [row.author_id] : []),
        ...((row.comments ?? [])
          .filter((c) => !c.author_avatar_url && c.author_id && FEED_UUID_RE.test(c.author_id))
          .map((c) => c.author_id as string)),
      ])
    )
  );
  const profilesById = new Map<string, { id: string; nickname?: string | null; doodle_no?: number | null; custom_photo_key?: string | null }>();
  if (missingAvatarIds.length > 0) {
    try {
      const profileRes = await client.rpc('get_same_university_public_profiles', { p_user_ids: missingAvatarIds });
      for (const p of (profileRes.data ?? []) as Array<{ id: string; nickname?: string | null; doodle_no?: number | null; custom_photo_key?: string | null }>) {
        profilesById.set(p.id, p);
      }
    } catch {
      // ignore fallback profile lookup failure
    }
  }
  return rows.map((row) => {
    const prof = profilesById.get(row.author_id);
    const enrichedRow: FeedPostRow = {
      ...row,
      author_name: prof?.nickname || row.author_name,
      author_doodle_no: row.author_doodle_no ?? prof?.doodle_no,
      author_avatar_url: row.author_avatar_url || prof?.custom_photo_key || null,
      comments: Array.isArray(row.comments)
        ? row.comments.map((c) => {
            const cp = c.author_id ? profilesById.get(c.author_id) : undefined;
            return cp
              ? {
                  ...c,
                  author_name: cp.nickname || c.author_name,
                  author_doodle_no: c.author_doodle_no ?? cp.doodle_no,
                  author_avatar_url: c.author_avatar_url || cp.custom_photo_key || null,
                }
              : c;
          })
        : [],
    };
    return mapRemoteFeedPost(enrichedRow, universityName);
  });
}

export async function createLiveCampusFeedPost(
  universityName: string,
  input: {
    category: CampusFeedCategory;
    caption: string;
    photoUrls?: string[];
    filterPreset?: PhotoFilterPreset;
    photoScene?: CampusFeedPost['photoScene'];
    spotLabel?: string;
    freePeriodLabel?: string;
    linkedGroupId?: string;
    tags?: string[];
  }
): Promise<CampusFeedPost> {
  const client = supabase;
  if (!client) throw new Error('FEED_AUTH_REQUIRED');
  const payload = {
    category: input.category,
    caption: input.caption.trim(),
    photo_url: input.photoUrls?.[0] ?? null,
    photo_urls: input.photoUrls ?? [],
    filter_preset: input.filterPreset ?? 'none',
    photo_scene: input.photoScene ?? null,
    spot_label: input.spotLabel?.trim() || null,
    linked_group_id: input.linkedGroupId?.trim() || null,
    tags: encodeFeedFreePeriodTags(input.tags ?? [], input.freePeriodLabel),
  };
  const { data, error } = await withRequestTimeout(15_000, (signal) =>
    client.rpc('create_campus_feed_post', { p_input: payload }).abortSignal(signal)
  );
  if (error) throw error;
  if (!data) throw new Error('FEED_CREATE_FAILED');
  return mapRemoteFeedPost(data as FeedPostRow, universityName);
}

export async function addLiveCampusFeedComment(
  postId: string,
  body: string,
  parentCommentId?: string | null
): Promise<CampusFeedComment> {
  const client = supabase;
  if (!client) throw new Error('FEED_AUTH_REQUIRED');
  const trimmed = body.trim();
  let { data, error } = await withRequestTimeout(12_000, (signal) =>
    client
      .rpc('add_campus_feed_comment_v2', {
        p_post_id: postId,
        p_body: trimmed,
        p_parent_comment_id: parentCommentId ?? null,
      })
      .abortSignal(signal)
  );
  if (error && /add_campus_feed_comment_v2|Could not find the function|42883|PGRST202/i.test(error.message ?? '')) {
    ({ data, error } = await withRequestTimeout(12_000, (signal) =>
      client.rpc('add_campus_feed_comment', { p_post_id: postId, p_body: trimmed }).abortSignal(signal)
    ));
  }
  if (error) throw error;
  if (!data) throw new Error('FEED_COMMENT_FAILED');
  void dispatchSocialPushEvent({
    eventType: 'feed_comment',
    postId,
    previewText: trimmed,
  });
  return mapRemoteFeedComment(data as FeedCommentRow);
}

export async function toggleLiveCampusFeedLike(
  postId: string
): Promise<{ likeCount: number; likedByMe: boolean }> {
  const client = supabase;
  if (!client) throw new Error('FEED_AUTH_REQUIRED');
  const { data, error } = await withRequestTimeout(12_000, (signal) =>
    client.rpc('toggle_campus_feed_like', { p_post_id: postId }).abortSignal(signal)
  );
  if (error) throw error;
  const row = (data ?? {}) as { like_count?: number; liked_by_me?: boolean };
  return {
    likeCount: Number(row.like_count ?? 0),
    likedByMe: Boolean(row.liked_by_me),
  };
}

export async function toggleLiveCampusFeedBookmark(postId: string): Promise<boolean> {
  const client = supabase;
  if (!client) throw new Error('FEED_AUTH_REQUIRED');
  const { data, error } = await withRequestTimeout(12_000, (signal) =>
    client.rpc('toggle_campus_feed_bookmark', { p_post_id: postId }).abortSignal(signal)
  );
  if (error) throw error;
  return Boolean(data);
}

export async function updateLiveCampusFeedPost(
  postId: string,
  input: { caption: string; spotLabel?: string }
): Promise<{ id: string; caption: string; spotLabel?: string }> {
  const client = supabase;
  if (!client) throw new Error('FEED_AUTH_REQUIRED');
  const { data, error } = await withRequestTimeout(12_000, (signal) =>
    client
      .rpc('update_campus_feed_post', {
        p_post_id: postId,
        p_input: {
          caption: input.caption.trim(),
          spot_label: input.spotLabel?.trim() ?? '',
        },
      })
      .abortSignal(signal)
  );
  if (error) throw error;
  const row = (data ?? {}) as { id?: string; caption?: string; spot_label?: string | null };
  return {
    id: row.id || postId,
    caption: row.caption ?? input.caption.trim(),
    spotLabel: row.spot_label || undefined,
  };
}

export async function uploadCampusFeedImage(
  file: File,
  userId?: string | null,
  requireRemoteUrl = false,
  options?: {
    label?: string;
    pathPrefix?: string;
    onProgress?: (pct: number) => void;
  }
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  return uploadGroupCoverImage(file, userId, requireRemoteUrl, {
    label: options?.label ?? 'フィード写真',
    purpose: 'board',
    mode: 'standard',
    pathPrefix: options?.pathPrefix ?? 'feed_photo',
    onProgress: options?.onProgress,
  });
}

export async function deleteLiveCampusFeedPost(postId: string): Promise<void> {
  const client = supabase;
  if (!client) throw new Error('FEED_AUTH_REQUIRED');
  const { error } = await withRequestTimeout(12_000, (signal) =>
    client.rpc('delete_campus_feed_post', { p_post_id: postId }).abortSignal(signal)
  );
  if (error) throw error;
}

export async function reportLiveCampusFeedPost(
  postId: string
): Promise<{ reportCount: number; isBlinded: boolean }> {
  const client = supabase;
  if (!client) throw new Error('FEED_AUTH_REQUIRED');
  const { data, error } = await withRequestTimeout(12_000, (signal) =>
    client.rpc('report_campus_feed_post', { p_post_id: postId }).abortSignal(signal)
  );
  if (error) throw error;
  void triggerAdminAlertPush({ eventKind: 'feed_report', targetId: postId });
  const row = (data ?? {}) as { report_count?: number; is_blinded?: boolean };
  return {
    reportCount: Number(row.report_count ?? 1),
    isBlinded: Boolean(row.is_blinded),
  };
}

const PREFS_PREFIX = 'komanavi_campus_feed_prefs_v1_';

export function loadPersonalFeedPrefs(userId: string): PersonalFeedPrefs {
  if (typeof window === 'undefined' || !userId) return { bookmarkedIds: [], hiddenIds: [] };
  try {
    const raw = window.localStorage.getItem(`${PREFS_PREFIX}${userId}`);
    if (!raw) return { bookmarkedIds: [], hiddenIds: [] };
    const parsed = JSON.parse(raw) as Partial<PersonalFeedPrefs>;
    return {
      bookmarkedIds: Array.isArray(parsed.bookmarkedIds) ? parsed.bookmarkedIds.filter((x): x is string => typeof x === 'string') : [],
      hiddenIds: Array.isArray(parsed.hiddenIds) ? parsed.hiddenIds.filter((x): x is string => typeof x === 'string') : [],
    };
  } catch {
    return { bookmarkedIds: [], hiddenIds: [] };
  }
}

export function savePersonalFeedPrefs(userId: string, prefs: PersonalFeedPrefs): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.localStorage.setItem(
      `${PREFS_PREFIX}${userId}`,
      JSON.stringify({
        bookmarkedIds: prefs.bookmarkedIds.slice(-300),
        hiddenIds: prefs.hiddenIds.slice(-300),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function applyPersonalFeedPrefs(posts: CampusFeedPost[], prefs: PersonalFeedPrefs): CampusFeedPost[] {
  const bookmarked = new Set(prefs.bookmarkedIds);
  const hidden = new Set(prefs.hiddenIds);
  return posts.map((p) => ({
    ...p,
    bookmarked: bookmarked.has(p.id) || Boolean(p.bookmarked),
    hiddenByMe: hidden.has(p.id) || Boolean(p.hiddenByMe),
  }));
}

export function campusFeedError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error);
  if (msg.includes('FEED_AUTH_REQUIRED')) return '大学アカウントへのログインが必要です。';
  if (msg.includes('FEED_INVALID_LINKED_GROUP')) return '選択された関連グループチャットが見つかりません。';
  if (msg.includes('FEED_INVALID_CAPTION')) return '本文を1〜500文字で入力してください。';
  if (msg.includes('FEED_INVALID_COMMENT')) return 'コメントを1〜300文字で入力してください。';
  if (msg.includes('FEED_POST_NOT_FOUND')) return '対象の投稿が見つからないか、操作権限がありません。';
  if (error instanceof DOMException && error.name === 'TimeoutError') return '通信がタイムアウトしました。再度お試しください。';
  return 'キャンパスフィードの読み込みに失敗しました。通信状況をご確認ください。';
}

const ICEBREAKER_EMPTY_SENTINEL = '\u200B';

function encodeIcebreakerIntroMessage(raw: string): string {
  const cleaned = raw.replace(/\u200B/g, '').trim().slice(0, 180);
  if (cleaned.length >= 4) return cleaned;
  return cleaned.padEnd(4, ICEBREAKER_EMPTY_SENTINEL);
}

function decodeIcebreakerIntroMessage(raw: unknown): string {
  return String(raw ?? '').replace(/\u200B/g, '').trim();
}

export interface IncomingIcebreakerRequest {
  id: string;
  senderId: string;
  senderName: string;
  senderFaculty: string;
  senderGrade: string;
  senderDoodleIdx: number;
  senderAvatarUrl: string | null;
  message: string;
  createdAtIso: string;
}

export async function fetchLiveIcebreakerRequests(userId: string): Promise<CampusIcebreakerRequest[]> {
  const client = supabase;
  if (!client || !/^[0-9a-f-]{36}$/i.test(userId)) return [];
  try {
    const { data, error } = await withRequestTimeout(10_000, (signal) =>
      client
        .from('campus_icebreaker_requests')
        .select('id, recipient_id, purpose_tag, intro_message, status, created_at')
        .eq('sender_id', userId)
        .order('created_at', { ascending: false })
        .limit(100)
        .abortSignal(signal)
    );
    if (error || !data) return [];
    return data.map((r) => {
      const iso = String(r.created_at ?? new Date().toISOString());
      return {
        id: String(r.id),
        targetAuthorId: String(r.recipient_id),
        targetAuthorName: '在学生',
        purpose: (String(r.purpose_tag || '趣味・サークル').replace(/^[^\p{L}\p{N}]+/u, '') || '趣味・サークル') as IcebreakerPurposeTag,
        message: decodeIcebreakerIntroMessage(r.intro_message),
        status:
          r.status === 'accepted'
            ? 'accepted'
            : r.status === 'declined'
              ? 'declined'
              : 'pending',
        createdDateKey: iso.slice(0, 10),
        createdAt: iso,
      };
    });
  } catch {
    return [];
  }
}

export async function fetchIncomingIcebreakerRequests(userId: string): Promise<IncomingIcebreakerRequest[]> {
  const client = supabase;
  if (!client || !/^[0-9a-f-]{36}$/i.test(userId)) return [];
  try {
    const { data, error } = await withRequestTimeout(10_000, (signal) =>
      client
        .from('campus_icebreaker_requests')
        .select('id, sender_id, intro_message, status, created_at')
        .eq('recipient_id', userId)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(50)
        .abortSignal(signal)
    );
    if (error || !data || data.length === 0) return [];
    const senderIds = Array.from(
      new Set(
        data
          .map((row) => String(row.sender_id ?? ''))
          .filter((id) => /^[0-9a-f-]{36}$/i.test(id))
      )
    );
    const profiles = senderIds.length > 0 ? await fetchPublicUsersByIds(senderIds) : [];
    const profileMap = new Map(profiles.map((p) => [p.id, p]));
    return data.map((row) => {
      const senderId = String(row.sender_id ?? '');
      const prof = profileMap.get(senderId);
      const doodleNo = Number(prof?.doodle_no ?? 1);
      return {
        id: String(row.id),
        senderId,
        senderName: prof?.nickname || '在学生',
        senderFaculty: prof?.faculty || '',
        senderGrade: prof?.grade || '',
        senderDoodleIdx: Number.isFinite(doodleNo) ? Math.max(0, Math.min(34, doodleNo - 1)) : 0,
        senderAvatarUrl: prof?.custom_photo_key ?? null,
        message: decodeIcebreakerIntroMessage(row.intro_message),
        createdAtIso: String(row.created_at ?? new Date().toISOString()),
      };
    });
  } catch {
    return [];
  }
}

export async function updateIcebreakerRequestStatus(
  requestId: string,
  status: 'accepted' | 'declined'
): Promise<boolean> {
  const client = supabase;
  if (!client || !/^[0-9a-f-]{36}$/i.test(requestId)) return false;
  try {
    const { data, error } = await withRequestTimeout(10_000, (signal) =>
      client
        .from('campus_icebreaker_requests')
        .update({ status })
        .eq('id', requestId)
        .select('sender_id')
        .abortSignal(signal)
        .maybeSingle()
    );
    if (error) return false;
    if (status === 'accepted' && data?.sender_id) {
      void dispatchSocialPushEvent({
        eventType: 'koma_match',
        targetUserId: String(data.sender_id),
        previewText: 'トークリクエストを承認しました',
      });
    }
    return true;
  } catch {
    return false;
  }
}

export async function sendLiveIcebreakerRequest(params: {
  universityName: string;
  senderId: string;
  recipientId: string;
  purpose?: IcebreakerPurposeTag | '';
  message: string;
}): Promise<{ ok: boolean; error?: string }> {
  const client = supabase;
  if (!client || !/^[0-9a-f-]{36}$/i.test(params.senderId) || !/^[0-9a-f-]{36}$/i.test(params.recipientId)) {
    return { ok: false };
  }
  try {
    const universityId = getUniversityId(params.universityName);
    const cleanMessage = params.message.replace(/\u200B/g, '').trim();
    const { error } = await withRequestTimeout(10_000, (signal) =>
      client
        .from('campus_icebreaker_requests')
        .insert({
          university_id: universityId,
          sender_id: params.senderId,
          recipient_id: params.recipientId,
          purpose_tag: params.purpose || '趣味・サークル',
          intro_message: encodeIcebreakerIntroMessage(cleanMessage),
        })
        .abortSignal(signal)
    );
    if (error) {
      if (error.code === '23505') {
        return { ok: false, error: 'この相手には承認待ちのトークリクエストが送信済みです。' };
      }
      return { ok: false, error: error.message };
    }
    void dispatchSocialPushEvent({
      eventType: 'talk_request',
      targetUserId: params.recipientId,
      previewText: cleanMessage || 'トークリクエストが届きました',
    });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
