import type { PostItem } from '../../types/komanavi.ts';
import { count, diversify, HOUR_MS, isRankable, timeDecay, timestamp, type RankingSafetyOptions } from './scoringUtils.ts';

export const MIN_HOT_REQUIRED_LIKES = 5;
const ACTIVE_WINDOW_HOURS = 7 * 24;
const HOT_RECENT_HOURS = 72;

export type BoardRankingPost = Pick<PostItem, 'id' | 'board' | 'likes' | 'comments'> & Partial<PostItem>;

export interface BoardRankingOptions extends RankingSafetyOptions {
  boardActiveUsers?: number;
  universityBaseLikes?: number;
  customBoardThreshold?: number | null;
  popularWindowHours?: number | 'all';
  excludeBoardTypes?: ReadonlySet<string>;
  excludePost?: (post: BoardRankingPost) => boolean;
  firstPromotedAtMs?: number;
}

export function boardPostAge(post: BoardRankingPost, nowMs: number): number {
  const created = timestamp(post.createdAtIso);
  if (created !== undefined) return Math.max(0, (nowMs - created) / HOUR_MS);
  return Number.isFinite(post.createdMinutesAgo) ? count(post.createdMinutesAgo) / 60 : Infinity;
}

export function isBoardPostRankable(post: BoardRankingPost, options?: RankingSafetyOptions): boolean {
  return isRankable({
    id: post.id, authorId: post.authorId, reportsCount: post.reports,
    hidden: post.hidden, blinded: post.blinded, deleted: post.deleted,
  }, options);
}

export function countBoardActiveUsers(posts: readonly BoardRankingPost[], nowMs: number, safety?: RankingSafetyOptions): Map<string, number> {
  const boards = new Map<string, Set<string>>();
  for (const post of posts) {
    if (!isBoardPostRankable(post, safety) || post.isOfficial || post.isAutoGuide) continue;
    const users = boards.get(post.board) ?? new Set<string>();
    boards.set(post.board, users);
    const author = post.authorId || (!post.anon && post.author);
    if (author && boardPostAge(post, nowMs) <= ACTIVE_WINDOW_HOURS) users.add(author);
    for (const comment of post.comments) {
      const date = timestamp(comment.createdAtIso);
      const isRecent = date === undefined
        ? boardPostAge(post, nowMs) <= ACTIVE_WINDOW_HOURS
        : date <= nowMs && nowMs - date <= ACTIVE_WINDOW_HOURS * HOUR_MS;
      if (!isRecent || comment.anonNum != null || (!comment.authorId && /^(?:匿名\d*|主)$/.test(comment.author))) continue;
      const commenter = comment.authorId || comment.author;
      if (commenter && !safety?.blockedUserIds?.has(commenter)) users.add(commenter);
    }
  }
  return new Map([...boards].map(([board, users]) => [board, users.size]));
}

function weightedEngagement(post: BoardRankingPost): number {
  return count(post.likes) + Math.max(count(post.commentCount), post.comments.length) * 1.5 + count(post.bookmarks) * 1.2;
}

type BoardViewInput = Pick<PostItem, 'likes' | 'views' | 'comments' | 'commentCount'>;

function estimateViews(post: BoardViewInput): number {
  return count(post.likes) * 8 + Math.max(count(post.commentCount), post.comments.length) * 10 + 12;
}

export function getEffectivePostViews(post: BoardViewInput): number {
  return Math.max(count(post.views), estimateViews(post));
}

export function computeHotScore(post: BoardRankingPost, nowMs: number): number {
  return weightedEngagement(post) * timeDecay(boardPostAge(post, nowMs), 1.45);
}

export function getRequiredHotLikes(options: BoardRankingOptions): number {
  const scale = Math.max(0.5, Math.log2(2 + count(options.boardActiveUsers)) / 5.2);
  const adaptive = Math.round((count(options.universityBaseLikes) || 6) * scale);
  const preferred = typeof options.customBoardThreshold === 'number' && options.customBoardThreshold >= MIN_HOT_REQUIRED_LIKES
    ? Math.ceil(options.customBoardThreshold)
    : adaptive;
  return Math.min(18, Math.max(MIN_HOT_REQUIRED_LIKES, preferred));
}

export function evaluateBoardPopularPost(post: BoardRankingPost, nowMs: number, options: BoardRankingOptions = {}) {
  const requiredLikes = getRequiredHotLikes(options);
  const minimum = Math.max(3, Math.floor(requiredLikes * 0.6));
  const window = options.popularWindowHours ?? 14 * 24;
  const isBoardPopular = isBoardPostRankable(post, options)
    && (window === 'all' || boardPostAge(post, nowMs) <= window)
    && (count(post.likes) >= minimum || weightedEngagement(post) >= minimum * 1.8);
  return { isBoardPopular, hotScore: computeHotScore(post, nowMs), requiredLikes };
}

export function evaluateGlobalHotPromotion(post: BoardRankingPost, nowMs: number, options: BoardRankingOptions = {}) {
  const popular = evaluateBoardPopularPost(post, nowMs, options);
  const effectiveViews = count(post.effectiveViews ?? post.views ?? estimateViews(post));
  const engagementRate = count(post.likes) / Math.max(effectiveViews, 1);
  let reason: 'promoted' | 'unsafe' | 'excluded' | 'insufficient_likes' | 'low_engagement_rate' = 'promoted';
  if (!isBoardPostRankable(post, options)) reason = 'unsafe';
  else if (options.excludeBoardTypes?.has(post.board) || options.excludePost?.(post)) reason = 'excluded';
  else if (count(post.likes) < popular.requiredLikes) reason = 'insufficient_likes';
  else if (effectiveViews >= 30 && engagementRate < 0.03) reason = 'low_engagement_rate';
  return { ...popular, isHotPromoted: reason === 'promoted', reason };
}

/** Store the first observed transition into HOT, and use creation time for already eligible posts. */
export function recordHotPromotions<T extends BoardRankingPost>(posts: readonly T[], previous: Readonly<Record<string, number>>, nowMs: number, options: (post: T) => BoardRankingOptions): Readonly<Record<string, number>> {
  const updated = new Map(Object.entries(previous));
  let changed = false;
  for (const post of posts) {
    const recorded = updated.get(post.id);
    if (recorded) continue;
    const qualifies = evaluateGlobalHotPromotion(post, nowMs, options(post)).isHotPromoted;
    const age = boardPostAge(post, nowMs);
    const startsAt = recorded === 0 || !Number.isFinite(age) ? nowMs : nowMs - age * HOUR_MS;
    const next = qualifies ? Math.max(1, startsAt) : 0;
    if (recorded !== next) {
      updated.set(post.id, next);
      changed = true;
    }
  }
  return changed ? Object.fromEntries([...updated].slice(-300)) : previous;
}

export function sortBoardPopularPosts<T extends BoardRankingPost>(posts: readonly T[], nowMs: number, options: BoardRankingOptions = {}): T[] {
  const ranked = posts.map((post) => ({ post, ...evaluateBoardPopularPost(post, nowMs, options) }))
    .filter((item) => item.isBoardPopular)
    .sort((a, b) => b.hotScore - a.hotScore || boardPostAge(a.post, nowMs) - boardPostAge(b.post, nowMs))
    .map(({ post }) => post);
  return diversify(ranked, [(post) => post.authorId || (!post.anon ? post.author : undefined)]);
}

export function sortGlobalHotPosts<T extends BoardRankingPost>(posts: readonly T[], nowMs: number, options: (post: T) => BoardRankingOptions): T[] {
  const ranked = posts.map((post) => {
    const settings = options(post);
    return { post, settings, ...evaluateGlobalHotPromotion(post, nowMs, settings) };
  })
    .filter((item) => item.isHotPromoted)
    .map((item) => {
      const promotedAt = timestamp(item.post.hotPromotedAt) ?? item.settings.firstPromotedAtMs;
      const hoursSincePromotion = promotedAt === undefined ? boardPostAge(item.post, nowMs) : (nowMs - promotedAt) / HOUR_MS;
      return { ...item, recent: hoursSincePromotion <= HOT_RECENT_HOURS };
    });
  const keys = [(post: T) => post.authorId || (!post.anon ? post.author : undefined), (post: T) => post.board];
  ranked.sort((a, b) => b.hotScore - a.hotScore || boardPostAge(a.post, nowMs) - boardPostAge(b.post, nowMs));
  const recent = diversify(ranked.filter((item) => item.recent).map(({ post }) => post), keys);
  const older = diversify(ranked.filter((item) => !item.recent).map(({ post }) => post), keys, recent);
  return [...recent, ...older];
}
