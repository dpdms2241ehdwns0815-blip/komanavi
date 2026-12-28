export const GUIDE_CHECKLIST_KEY_PREFIX = 'kn_guide_checklist_v1';
export const GUIDE_HELPFUL_KEY_PREFIX = 'kn_guide_helpful_v1';
export const GUIDE_BOOKMARKS_STORAGE_KEY = 'kn_guide_bookmarks_v1';
export const GUIDE_SUPPORT_EMAIL = 'support@komanavi.app';

export interface GuideHelpfulState {
  helpful: boolean;
  count: number;
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function buildGuideChecklistKey(postId: string, sectionId: string): string {
  return `${GUIDE_CHECKLIST_KEY_PREFIX}:${postId}:${sectionId}`;
}

export function buildGuideHelpfulKey(postId: string): string {
  return `${GUIDE_HELPFUL_KEY_PREFIX}:${postId}`;
}

export function readGuideChecklistState(postId: string, sectionId: string): Record<number, boolean> {
  const storage = getSafeStorage();
  if (!storage || !postId || !sectionId) return {};
  try {
    const raw = storage.getItem(buildGuideChecklistKey(postId, sectionId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const next: Record<number, boolean> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const idx = Number(k);
      if (Number.isInteger(idx) && idx >= 0 && v === true) next[idx] = true;
    }
    return next;
  } catch {
    return {};
  }
}

export function writeGuideChecklistState(
  postId: string,
  sectionId: string,
  state: Record<number, boolean>
): void {
  const storage = getSafeStorage();
  if (!storage || !postId || !sectionId) return;
  try {
    storage.setItem(buildGuideChecklistKey(postId, sectionId), JSON.stringify(state));
  } catch {
    // Ignore quota/privacy storage errors so offline/private reading stays usable.
  }
}

export function readGuideHelpfulState(postId: string): GuideHelpfulState {
  const storage = getSafeStorage();
  if (!storage || !postId) return { helpful: false, count: 0 };
  try {
    const raw = storage.getItem(buildGuideHelpfulKey(postId));
    if (!raw) return { helpful: false, count: 0 };
    const parsed = JSON.parse(raw);
    const helpful = Boolean(parsed?.helpful);
    const count = typeof parsed?.count === 'number' && Number.isFinite(parsed.count) && parsed.count >= 0
      ? Math.floor(parsed.count)
      : helpful ? 1 : 0;
    return { helpful, count };
  } catch {
    return { helpful: false, count: 0 };
  }
}

export function toggleGuideHelpfulState(postId: string): GuideHelpfulState {
  const current = readGuideHelpfulState(postId);
  const next: GuideHelpfulState = current.helpful
    ? { helpful: false, count: Math.max(0, current.count - 1) }
    : { helpful: true, count: current.count + 1 };
  const storage = getSafeStorage();
  if (storage && postId) {
    try {
      storage.setItem(buildGuideHelpfulKey(postId), JSON.stringify(next));
    } catch {
      // Ignore quota/privacy storage errors.
    }
  }
  return next;
}

export function readGuideBookmarks(): string[] {
  const storage = getSafeStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(GUIDE_BOOKMARKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((item): item is string => typeof item === 'string' && item.length > 0))];
  } catch {
    return [];
  }
}

export function toggleGuideBookmark(postId: string): { bookmarked: boolean; ids: string[] } {
  const current = readGuideBookmarks();
  const exists = current.includes(postId);
  const ids = exists ? current.filter((id) => id !== postId) : [...current, postId];
  const storage = getSafeStorage();
  if (storage && postId) {
    try {
      storage.setItem(GUIDE_BOOKMARKS_STORAGE_KEY, JSON.stringify(ids));
    } catch {
      // Ignore quota/privacy storage errors.
    }
  }
  return { bookmarked: !exists, ids };
}

export function buildGuideCorrectionSubject(universityName: string, guideTitle: string): string {
  return `[ガイド修正提案] ${universityName} - ${guideTitle}`;
}

export function buildGuideCorrectionBody(universityName: string, guideTitle: string): string {
  return [
    `大学名: ${universityName}`,
    `対象ガイド: ${guideTitle}`,
    '',
    '修正・更新が必要な箇所:',
    '（例: 学食の営業時間、バス路線・リンク切れ、最新日程など）',
    '',
    '正しい情報・参考URL（任意）:',
    '',
  ].join('\n');
}

export function buildGuideCorrectionMailtoUrl(universityName: string, guideTitle: string): string {
  const subject = buildGuideCorrectionSubject(universityName, guideTitle);
  const body = buildGuideCorrectionBody(universityName, guideTitle);
  return `mailto:${GUIDE_SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function selectRelatedGuides<T extends { id: string }>(
  allGuides: T[],
  currentPostId: string,
  limit = 2
): T[] {
  if (!Array.isArray(allGuides) || allGuides.length <= 1 || limit <= 0) return [];
  const currentIdx = allGuides.findIndex((item) => item.id === currentPostId);
  const result: T[] = [];
  if (currentIdx >= 0) {
    for (let offset = 1; offset < allGuides.length && result.length < limit; offset++) {
      const candidate = allGuides[(currentIdx + offset) % allGuides.length];
      if (candidate && candidate.id !== currentPostId) result.push(candidate);
    }
    return result;
  }
  return allGuides.filter((item) => item.id !== currentPostId).slice(0, limit);
}
