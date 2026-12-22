import type { OfficialBadgeLabel, PostItem } from '../types/komanavi.ts';

export const OFFICIAL_GUIDE_ID_PREFIX = 'official_guide_';
export { MIN_HOT_REQUIRED_LIKES } from './ranking/boardHotRanking.ts';

export function isOfficialGuidePostId(postId?: string | null): boolean {
  return typeof postId === 'string' && postId.startsWith(OFFICIAL_GUIDE_ID_PREFIX);
}

export function isOfficialProtectedPost(
  post?: Pick<PostItem, 'id' | 'isOfficial' | 'isAutoGuide'> | null
): boolean {
  if (!post) return false;
  return Boolean(post.isOfficial || post.isAutoGuide || isOfficialGuidePostId(post.id));
}

export function getOfficialPostBadgeLabel(
  post?: Pick<PostItem, 'id' | 'isOfficial' | 'isAutoGuide' | 'officialBadge'> | null
): OfficialBadgeLabel | null {
  if (!post || !isOfficialProtectedPost(post)) return null;
  return post.officialBadge ?? '公式ガイド';
}

export function isHotPinnedActive(
  post: Pick<PostItem, 'hotPinned' | 'hotPinUntil'>,
  nowMs: number = Date.now()
): boolean {
  if (!post.hotPinned) return false;
  if (!post.hotPinUntil) return true;
  const untilMs = Date.parse(post.hotPinUntil);
  return !Number.isFinite(untilMs) || untilMs > nowMs;
}
