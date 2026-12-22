import type { CampusFeedPost } from '../campusFeed.ts';
import {
  count, diversify, HOUR_MS, isRankable, logNorm, matchesValue, matchesYear,
  normalizeMatch, normalizeSlotLabel, timeDecay, timestamp, type RankingSafetyOptions,
} from './scoringUtils.ts';

export interface FeedRankingContext extends RankingSafetyOptions {
  isGuest?: boolean;
  followingIds?: ReadonlySet<string>;
  recentInteractionAuthorIds?: ReadonlySet<string>;
  faculty?: string;
  year?: string;
  currentFreePeriodLabel?: string;
  weeklyFreeSlotLabels?: readonly string[];
  interestTags?: readonly string[];
  authorInterests?: ReadonlyMap<string, readonly string[]>;
  seenPostIds?: ReadonlySet<string>;
}

function createdAt(post: CampusFeedPost): number | undefined {
  return timestamp(post.createdAtIso) ?? timestamp(post.createdAt);
}

function postAge(post: CampusFeedPost, nowMs: number): number {
  return Math.max(0, (nowMs - (createdAt(post) ?? nowMs - 24 * HOUR_MS)) / HOUR_MS);
}

export function isFeedPostRankable(post: CampusFeedPost, options?: RankingSafetyOptions): boolean {
  return isRankable({
    id: post.id, authorId: post.authorId, reportsCount: post.reportCount,
    hidden: post.hiddenByMe, blinded: post.blinded, deleted: post.deleted,
  }, options);
}

export function computeFeedPopularScore(post: CampusFeedPost, nowMs: number): number {
  const ageHours = postAge(post, nowMs);
  const likes = count(post.likeCount);
  const comments = post.comments.length;
  const saves = count(post.bookmarkCount) + count(post.shareCount);
  const engagement = likes * 2 + comments * 3 + saves * 2.5 + logNorm(post.views ?? 0) * 0.6;
  const velocity = ageHours <= 6 && likes + comments >= 3 ? 1.15 : 1;
  return (engagement + 0.5) * velocity * timeDecay(ageHours, 1.35);
}

function rankFeed<T extends CampusFeedPost>(posts: readonly T[], score: (post: T) => number, options: RankingSafetyOptions): T[] {
  const ranked = posts.filter((post) => isFeedPostRankable(post, options))
    .map((post) => ({ post, score: score(post), createdMs: createdAt(post) ?? -Infinity }))
    .sort((a, b) => b.score - a.score || b.createdMs - a.createdMs || a.post.id.localeCompare(b.post.id))
    .map(({ post }) => post);
  return diversify(ranked, [(post) => post.authorId]);
}

export function sortFeedByPopular<T extends CampusFeedPost>(posts: readonly T[], nowMs: number, options: RankingSafetyOptions = {}): T[] {
  return rankFeed(posts, (post) => computeFeedPopularScore(post, nowMs), options);
}

function matchesFreePeriod(post: CampusFeedPost, context: FeedRankingContext): boolean {
  const label = post.freePeriodLabel;
  if (!label) return false;
  if (matchesValue(label, context.currentFreePeriodLabel)) return true;
  const ms = createdAt(post);
  if (ms === undefined) return false;
  const weekday = '日月火水木金土'[new Date(ms + 9 * HOUR_MS).getUTCDay()];
  const slot = `${weekday}${normalizeSlotLabel(label).replace(/空き$/, '')}`;
  return context.weeklyFreeSlotLabels?.some((value) => normalizeSlotLabel(value) === slot) ?? false;
}

export function sortFeedByRecommended<T extends CampusFeedPost>(posts: readonly T[], nowMs: number, context: FeedRankingContext = {}): T[] {
  const interests = new Set(context.interestTags?.map(normalizeMatch).filter(Boolean));
  const hasPersonalContext = !context.isGuest && Boolean(context.followingIds?.size || context.recentInteractionAuthorIds?.size
    || (normalizeMatch(context.faculty) && normalizeMatch(context.faculty) !== '在学生')
    || normalizeMatch(context.year) || context.currentFreePeriodLabel || context.weeklyFreeSlotLabels?.length || interests.size);
  return rankFeed(posts, (post) => {
    const popularScore = computeFeedPopularScore(post, nowMs);
    const freshness = timeDecay(postAge(post, nowMs), 1.15, 3);
    const coldStartScore = 0.6 * (popularScore / (1 + popularScore)) + 0.4 * (freshness / timeDecay(0, 1.15, 3));
    if (context.isGuest) return coldStartScore;
    const fatigue = context.seenPostIds?.has(post.id) ? 0.65 : 1;
    if (!hasPersonalContext) return coldStartScore * fatigue;

    const tags = new Set([...post.tags, ...(context.authorInterests?.get(post.authorId) ?? [])].map(normalizeMatch));
    const overlap = [...tags].filter((tag) => interests.has(tag)).length;
    const affinity = (context.followingIds?.has(post.authorId) ? 3 : 0)
      + (context.recentInteractionAuthorIds?.has(post.authorId) ? 1.5 : 0)
      + (matchesValue(context.faculty, post.authorFaculty) ? 2 : 0)
      + (matchesYear(context.year, post.authorYear) ? 1 : 0)
      + (matchesFreePeriod(post, context) ? 2.5 : 0)
      + Math.min(2.4, overlap * 0.8);
    const attachment = post.photoUrl || post.photoUrls?.length || post.linkedGroupId ? 0.4 : 0;
    return (affinity + logNorm(popularScore) * 2.2 + attachment) * freshness * fatigue;
  }, context);
}
