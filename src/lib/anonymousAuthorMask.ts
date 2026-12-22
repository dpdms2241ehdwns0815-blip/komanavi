import { getRankForExp } from '@/data/constants';
import {
  extractCourseTagFromBody,
  normalizeFleaPostStatus,
} from '@/lib/boardPostMeta';
import { normalizeBoardPostImages, sanitizeExternalMediaUrl } from '@/lib/boardMedia';
import { parseFleaSpotValue } from '@/lib/fleaMeetupSpot';
import type { OfficialBadgeLabel, PostComment, PostItem } from '@/types/komanavi';

const VALID_OFFICIAL_BADGES = new Set<OfficialBadgeLabel>(['公式ガイド', '学校紹介', '運営お知らせ']);

export function normalizeOfficialBadge(raw?: string | null): OfficialBadgeLabel | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim() as OfficialBadgeLabel;
  return VALID_OFFICIAL_BADGES.has(trimmed) ? trimmed : undefined;
}

export interface MaskedPostRowInput {
  id: string;
  board_id: string;
  author_id?: string | null;
  is_mine?: boolean | null;
  is_anonymous: boolean;
  author_nickname?: string | null;
  author_exp_points?: number | null;
  title: string;
  body: string;
  images?: unknown;
  embed_url?: string | null;
  flea_status?: string | null;
  flea_spot?: string | null;
  flea_lat?: number | null;
  flea_lng?: number | null;
  flea_price?: number | null;
  like_count?: number | null;
  report_count?: number | null;
  is_blinded?: boolean | null;
  is_official?: boolean | null;
  official_badge?: string | null;
  hot_pinned?: boolean | null;
  hot_pin_until?: string | null;
  created_at: string;
}

export interface MaskedCommentRowInput {
  id: string;
  post_id: string;
  author_id?: string | null;
  is_mine?: boolean | null;
  is_op?: boolean | null;
  is_anonymous: boolean;
  anon_label?: string | null;
  author_nickname?: string | null;
  author_exp_points?: number | null;
  body: string;
  upvotes?: number | null;
  downvotes?: number | null;
  created_at: string;
}

export interface AuthorProfileLookup {
  nickname: string;
  exp: number;
}

/**
 * Collects unique `author_id` values ONLY from non-anonymous rows.
 * Anonymous posts/comments must never trigger secondary `users` lookups.
 */
export function collectNonAnonymousAuthorIds(
  rows: ReadonlyArray<{ is_anonymous: boolean; author_id?: string | null; author_nickname?: string | null }>
): string[] {
  const ids = new Set<string>();
  for (const r of rows) {
    if (r.is_anonymous) continue;
    if (r.author_nickname) continue;
    if (typeof r.author_id === 'string' && r.author_id.trim()) {
      ids.add(r.author_id);
    }
  }
  return Array.from(ids);
}

export function sanitizePostRowForClient<T extends { is_anonymous: boolean; author_id?: string | null; author_nickname?: string | null }>(
  row: T
): T {
  if (!row.is_anonymous) return row;
  return {
    ...row,
    author_id: null,
    author_nickname: null,
    ...(Object.prototype.hasOwnProperty.call(row, 'author_exp_points') ? { author_exp_points: null } : {}),
  };
}

export function mapMaskedCommentRow(params: {
  row: MaskedCommentRowInput;
  currentUserId: string | null;
  authorMap?: ReadonlyMap<string, AuthorProfileLookup>;
  formatTime: (iso: string) => string;
  includeRankInAnonAuthor?: boolean;
}): PostComment {
  const { row, currentUserId, authorMap, formatTime, includeRankInAnonAuthor } = params;
  const isAnon = Boolean(row.is_anonymous);
  const safeAuthorId = isAnon ? null : row.author_id ?? null;
  const lookup = safeAuthorId ? authorMap?.get(safeAuthorId) : undefined;
  const exp = isAnon ? 0 : row.author_exp_points ?? lookup?.exp ?? 0;
  const rank = getRankForExp(exp);
  const rankBadge = `Lv.${rank.lv} ${rank.label}`;

  const isMine =
    typeof row.is_mine === 'boolean'
      ? row.is_mine
      : Boolean(currentUserId && row.author_id && row.author_id === currentUserId);
  const isOp = typeof row.is_op === 'boolean' ? row.is_op : row.anon_label === '主';

  const cleanAnonLabel = (row.anon_label || '匿名').trim() || '匿名';
  const anonNumMatch = /^匿名(\d+)$/.exec(cleanAnonLabel);
  const safeNickname = isAnon ? null : lookup?.nickname ?? row.author_nickname ?? '在学生';

  const author = isAnon
    ? cleanAnonLabel
    : includeRankInAnonAuthor
      ? `${safeNickname} · Lv.${rank.lv}`
      : safeNickname || '在学生';

  return {
    id: row.id,
    author,
    ...(safeAuthorId ? { authorId: safeAuthorId } : {}),
    ...(isAnon ? {} : { authorRankBadge: rankBadge }),
    ...(isOp ? { isOp: true } : {}),
    isMine,
    ...(anonNumMatch ? { anonNum: Number(anonNumMatch[1]) } : {}),
    text: row.body,
    time: formatTime(row.created_at),
    createdAtIso: row.created_at,
    ...(typeof row.upvotes === 'number' ? { upvotes: row.upvotes } : {}),
    ...(typeof row.downvotes === 'number' ? { downvotes: row.downvotes } : {}),
  };
}

export function mapMaskedPostRow(params: {
  row: MaskedPostRowInput;
  boardName: string;
  currentUserId: string | null;
  authorMap?: ReadonlyMap<string, AuthorProfileLookup>;
  liked: boolean;
  reportedByMe: boolean;
  comments: PostComment[];
  formatTime: (iso: string) => string;
  includeRankInAnonAuthor?: boolean;
}): PostItem {
  const {
    row,
    boardName,
    currentUserId,
    authorMap,
    liked,
    reportedByMe,
    comments,
    formatTime,
    includeRankInAnonAuthor,
  } = params;

  const isOfficial = Boolean(row.is_official);
  const officialBadge = isOfficial ? (normalizeOfficialBadge(row.official_badge) ?? '公式ガイド') : undefined;
  const hotPinned = Boolean(row.hot_pinned);
  const hotPinUntil = typeof row.hot_pin_until === 'string' ? row.hot_pin_until : null;

  const isAnon = isOfficial ? false : Boolean(row.is_anonymous);
  const safeAuthorId = isAnon || isOfficial ? null : row.author_id ?? null;
  const lookup = safeAuthorId ? authorMap?.get(safeAuthorId) : undefined;
  const exp = isAnon || isOfficial ? 0 : row.author_exp_points ?? lookup?.exp ?? 0;
  const rank = getRankForExp(exp);
  const rankBadge = `Lv.${rank.lv} ${rank.label}`;

  const isMine = isOfficial
    ? false
    : typeof row.is_mine === 'boolean'
      ? row.is_mine
      : Boolean(currentUserId && row.author_id && row.author_id === currentUserId);
  const safeNickname = isOfficial
    ? 'コマナビ'
    : isAnon
      ? null
      : lookup?.nickname ?? row.author_nickname ?? '在学生';

  const author = isOfficial
    ? 'コマナビ'
    : isAnon
      ? '匿名'
      : includeRankInAnonAuthor
        ? `${safeNickname} · Lv.${rank.lv}`
        : safeNickname || '在学生';

  const minutesAgo = Math.max(0, Math.floor((Date.now() - new Date(row.created_at).getTime()) / 60_000));
  const images = normalizeBoardPostImages(row.images);
  const embedUrl = sanitizeExternalMediaUrl(row.embed_url);
  const { cleanBody, courseTag } = extractCourseTagFromBody(row.body);
  const hasFleaFields =
    boardName === 'フリマ・譲ります' ||
    Boolean(row.flea_spot) ||
    typeof row.flea_lat === 'number' ||
    typeof row.flea_lng === 'number' ||
    typeof row.flea_price === 'number';
  const validFleaStatus = hasFleaFields ? normalizeFleaPostStatus(row.flea_status) : undefined;
  const parsedFlea = hasFleaFields
    ? parseFleaSpotValue(row.flea_spot, row.flea_lat, row.flea_lng, row.flea_price)
    : null;

  return {
    id: row.id,
    board: boardName,
    author,
    ...(safeAuthorId ? { authorId: safeAuthorId } : {}),
    ...(isAnon || isOfficial ? {} : { authorRankBadge: rankBadge }),
    ...(isOfficial ? { isOfficial: true, officialBadge } : {}),
    ...(hotPinned ? { hotPinned: true, hotPinUntil } : {}),
    anon: isAnon,
    isMine,
    time: formatTime(row.created_at),
    createdAtIso: row.created_at,
    createdMinutesAgo: minutesAgo,
    title: row.title,
    body: cleanBody,
    ...(courseTag ? { courseTag } : {}),
    ...(images.length > 0 ? { images } : {}),
    ...(embedUrl ? { embedUrl } : {}),
    ...(hasFleaFields
      ? {
          fleaStatus: validFleaStatus ?? '募集中',
          fleaSpot: parsedFlea?.label ?? '正門前',
          ...(parsedFlea?.coords ? { fleaSpotCoords: parsedFlea.coords } : {}),
          ...(parsedFlea?.price !== undefined && parsedFlea?.price !== null ? { fleaPrice: parsedFlea.price } : {}),
        }
      : {}),
    likes: row.like_count ?? 0,
    liked,
    reports: row.report_count ?? 0,
    reportedByMe,
    blinded: Boolean(row.is_blinded),
    hidden: false,
    comments,
  };
}
