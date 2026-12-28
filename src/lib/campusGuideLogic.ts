import type { OfficialBadgeLabel, PostGuideRichContent, PostItem } from '../types/komanavi.ts';

export const OFFICIAL_GUIDE_ID_PREFIX = 'official_guide_';
export const GUIDE_CHARS_PER_MINUTE = 500;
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

function appendTextCount(value: string | undefined): number {
  if (!value) return 0;
  return value.replace(/\s+/g, '').length;
}

export function countGuideReadableCharacters(
  guideRich: Pick<
    PostGuideRichContent,
    'subtitle' | 'leadParagraphs' | 'speechPair' | 'pointBox' | 'sections' | 'faqs' | 'closing'
  >
): number {
  let total = appendTextCount(guideRich.subtitle);
  for (const p of guideRich.leadParagraphs ?? []) total += appendTextCount(p);
  for (const s of guideRich.speechPair ?? []) total += appendTextCount(s.text);
  if (guideRich.pointBox) {
    total += appendTextCount(guideRich.pointBox.title);
    for (const item of guideRich.pointBox.items) total += appendTextCount(item);
  }
  for (const section of guideRich.sections) {
    total += appendTextCount(section.heading);
    for (const p of section.paragraphs ?? []) total += appendTextCount(p);
    for (const row of section.summaryTable ?? []) {
      total += appendTextCount(row.label) + appendTextCount(row.value);
    }
    for (const bullet of section.bullets ?? []) {
      total += appendTextCount(bullet.title) + appendTextCount(bullet.detail);
    }
    for (const step of section.timelineSteps ?? []) {
      total += appendTextCount(step.title) + appendTextCount(step.detail);
    }
    if (section.checklist) {
      total += appendTextCount(section.checklist.title);
      for (const item of section.checklist.items) total += appendTextCount(item);
    }
    for (const chip of section.chips ?? []) total += appendTextCount(chip);
    if (section.callout) {
      total += appendTextCount(section.callout.title) + appendTextCount(section.callout.body);
    }
    for (const sub of section.subsections ?? []) {
      total += appendTextCount(sub.heading);
      for (const p of sub.paragraphs) total += appendTextCount(p);
      for (const bullet of sub.bullets ?? []) {
        total += appendTextCount(bullet.title) + appendTextCount(bullet.detail);
      }
    }
  }
  for (const faq of guideRich.faqs ?? []) {
    total += appendTextCount(faq.q) + appendTextCount(faq.a);
  }
  if (guideRich.closing) {
    total += appendTextCount(guideRich.closing.heading);
    for (const p of guideRich.closing.paragraphs) total += appendTextCount(p);
  }
  return total;
}

export function formatGuideReadingTimeLabel(
  guideRich: Pick<
    PostGuideRichContent,
    'subtitle' | 'leadParagraphs' | 'speechPair' | 'pointBox' | 'sections' | 'faqs' | 'closing'
  >
): string {
  const chars = countGuideReadableCharacters(guideRich);
  const minutes = Math.max(1, Math.ceil(chars / GUIDE_CHARS_PER_MINUTE));
  return `読了目安 ${minutes}分`;
}

export function formatGuideUpdatedLabel(lastVerifiedAt: string): string {
  const match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(lastVerifiedAt.trim());
  if (!match) {
    throw new Error(`Invalid guide lastVerifiedAt format: "${lastVerifiedAt}" (expected YYYY-MM or YYYY-MM-DD)`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new Error(`Invalid month in guide lastVerifiedAt: "${lastVerifiedAt}"`);
  }
  return `最終確認 ${year}年${month}月`;
}

export function attachGuideMetadata(
  guideRich: PostGuideRichContent,
  lastVerifiedAt: string
): PostGuideRichContent {
  return {
    ...guideRich,
    updatedLabel: formatGuideUpdatedLabel(lastVerifiedAt),
    readingTimeLabel: formatGuideReadingTimeLabel(guideRich),
  };
}
