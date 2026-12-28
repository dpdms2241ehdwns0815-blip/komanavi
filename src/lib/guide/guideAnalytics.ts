export const GUIDE_ANALYTICS_STORAGE_KEY = 'kn_guide_analytics_v1';

export type GuideAnalyticsEventName =
  | 'guide_open'
  | 'guide_cta_click'
  | 'guide_helpful_toggle';

export interface GuideAnalyticsMeta {
  category?: string;
  actionId?: string;
  helpful?: boolean;
}

export type GuideAnalyticsCounts = Record<GuideAnalyticsEventName, number>;

const EMPTY_COUNTS: GuideAnalyticsCounts = {
  guide_open: 0,
  guide_cta_click: 0,
  guide_helpful_toggle: 0,
};

function sanitizeMeta(meta?: GuideAnalyticsMeta): GuideAnalyticsMeta {
  if (!meta) return {};
  const clean: GuideAnalyticsMeta = {};
  if (typeof meta.category === 'string' && meta.category.trim()) {
    clean.category = meta.category.trim().slice(0, 48);
  }
  if (typeof meta.actionId === 'string' && meta.actionId.trim()) {
    clean.actionId = meta.actionId.trim().slice(0, 48);
  }
  if (typeof meta.helpful === 'boolean') {
    clean.helpful = meta.helpful;
  }
  return clean;
}

export function readGuideAnalyticsCounts(): GuideAnalyticsCounts {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return { ...EMPTY_COUNTS };
    const raw = window.localStorage.getItem(GUIDE_ANALYTICS_STORAGE_KEY);
    if (!raw) return { ...EMPTY_COUNTS };
    const parsed = JSON.parse(raw);
    return {
      guide_open: typeof parsed?.guide_open === 'number' && parsed.guide_open >= 0 ? Math.floor(parsed.guide_open) : 0,
      guide_cta_click: typeof parsed?.guide_cta_click === 'number' && parsed.guide_cta_click >= 0 ? Math.floor(parsed.guide_cta_click) : 0,
      guide_helpful_toggle: typeof parsed?.guide_helpful_toggle === 'number' && parsed.guide_helpful_toggle >= 0 ? Math.floor(parsed.guide_helpful_toggle) : 0,
    };
  } catch {
    return { ...EMPTY_COUNTS };
  }
}

/**
 * Records anonymous, aggregate-only guide interaction counts locally.
 * Strictly omits any personal identifiers (no email, no userId, no IP).
 */
export function trackGuideEvent(
  event: GuideAnalyticsEventName,
  meta?: GuideAnalyticsMeta
): GuideAnalyticsCounts {
  const counts = readGuideAnalyticsCounts();
  counts[event] = (counts[event] ?? 0) + 1;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(GUIDE_ANALYTICS_STORAGE_KEY, JSON.stringify(counts));
    }
  } catch {
    // Keep guide interactions working offline and in restricted storage modes.
  }
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(
        new CustomEvent('komanavi:guide-analytics', {
          detail: { event, ...sanitizeMeta(meta) },
        })
      );
    }
  } catch {
    // Optional listener hook must never disrupt UI.
  }
  return counts;
}
