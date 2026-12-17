import { getSupportedUniversity, getUniversityCatalogAliasIds, getUniversityMeta } from '@/data/universities';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export const KOMATOMO_UNLOCK_DEFAULT_THRESHOLD = 50;
export const HUB_FORCE_OPEN_UNIVERSITY_IDS = new Set(['ritsumei', 'ritsumeikan']);

export interface KomatomoUnlockStatus {
  universityId: string;
  verifiedCount: number;
  threshold: number;
  remainingCount: number;
  progressPercent: number;
  isUnlocked: boolean;
  isForceOpen: boolean;
  unlockedAt: string | null;
  source: 'rpc' | 'fallback';
}

export interface KomatomoUnlockRpcRow {
  university_id?: string | null;
  verified_count?: number | string | null;
  threshold?: number | string | null;
  is_unlocked?: boolean | null;
  is_force_open?: boolean | null;
  unlocked_at?: string | null;
}

const sessionUnlockCache = new Map<string, KomatomoUnlockStatus>();
const inFlightUnlockFetches = new Map<string, Promise<KomatomoUnlockStatus>>();

/**
 * Resolves canonical ID and DB aliases so `ritsumei` and `ritsumeikan` (plus
 * legacy school IDs) always map to the same university unlock record.
 */
export function resolveKomatomoUnlockAliases(universityIdOrName: string): {
  canonicalId: string;
  aliases: string[];
} {
  const raw = universityIdOrName.trim();
  const normalizedLower = raw.toLowerCase();
  const matched = getSupportedUniversity(raw);
  const canonicalId =
    matched?.id ??
    (normalizedLower === 'ritsumeikan'
      ? 'ritsumei'
      : normalizedLower || getUniversityMeta(raw).id);

  const aliasSet = new Set<string>([canonicalId]);
  if (matched) {
    for (const id of getUniversityCatalogAliasIds(matched.id)) {
      if (id) aliasSet.add(id.toLowerCase());
    }
  }
  if (canonicalId === 'ritsumei' || normalizedLower === 'ritsumeikan') {
    aliasSet.add('ritsumei');
    aliasSet.add('ritsumeikan');
  }

  return {
    canonicalId,
    aliases: Array.from(aliasSet),
  };
}

/**
 * Pure unlock evaluator used for RPC response normalization, fallback construction,
 * and unit testing all threshold/permanent/hub invariants.
 */
export function evaluateKomatomoUnlockStatus(params: {
  universityId: string;
  verifiedCount?: number | string | null;
  threshold?: number | string | null;
  isForceOpen?: boolean | null;
  unlockedAt?: string | null;
  isUnlockedHint?: boolean | null;
  source?: 'rpc' | 'fallback';
}): KomatomoUnlockStatus {
  const { canonicalId } = resolveKomatomoUnlockAliases(params.universityId);
  const rawThreshold = Number(params.threshold ?? KOMATOMO_UNLOCK_DEFAULT_THRESHOLD);
  const threshold = Number.isFinite(rawThreshold) && rawThreshold >= 1
    ? Math.floor(rawThreshold)
    : KOMATOMO_UNLOCK_DEFAULT_THRESHOLD;

  const rawCount = Number(params.verifiedCount ?? 0);
  const verifiedCount = Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 0;

  const unlockedAt =
    typeof params.unlockedAt === 'string' && params.unlockedAt.trim().length > 0
      ? params.unlockedAt.trim()
      : null;

  const isForceOpen = Boolean(params.isForceOpen);
  const isUnlocked =
    isForceOpen ||
    unlockedAt !== null ||
    verifiedCount >= threshold ||
    Boolean(params.isUnlockedHint);

  const remainingCount = isUnlocked ? 0 : Math.max(0, threshold - verifiedCount);
  const progressPercent = isUnlocked
    ? 100
    : Math.max(0, Math.min(100, Math.round((verifiedCount / threshold) * 100)));

  return {
    universityId: canonicalId,
    verifiedCount,
    threshold,
    remainingCount,
    progressPercent,
    isUnlocked,
    isForceOpen,
    unlockedAt,
    source: params.source ?? 'rpc',
  };
}

/**
 * Safe offline/local fallback when RPC is unavailable.
 * Hub university 立命館大学 (`ritsumei` / `ritsumeikan`) stays unlocked at 0 members.
 */
export function buildKomatomoUnlockFallback(universityIdOrName: string): KomatomoUnlockStatus {
  const { canonicalId } = resolveKomatomoUnlockAliases(universityIdOrName);
  const isHubOpen = HUB_FORCE_OPEN_UNIVERSITY_IDS.has(canonicalId);
  return evaluateKomatomoUnlockStatus({
    universityId: canonicalId,
    verifiedCount: 0,
    threshold: KOMATOMO_UNLOCK_DEFAULT_THRESHOLD,
    isForceOpen: isHubOpen,
    unlockedAt: null,
    source: 'fallback',
  });
}

export function normalizeKomatomoUnlockRpcRow(
  row: KomatomoUnlockRpcRow | null | undefined,
  requestedUniversityId: string
): KomatomoUnlockStatus {
  if (!row || typeof row !== 'object') {
    return buildKomatomoUnlockFallback(requestedUniversityId);
  }
  const { canonicalId } = resolveKomatomoUnlockAliases(row.university_id || requestedUniversityId);
  const isHubOpen = HUB_FORCE_OPEN_UNIVERSITY_IDS.has(canonicalId);
  return evaluateKomatomoUnlockStatus({
    universityId: canonicalId,
    verifiedCount: row.verified_count,
    threshold: row.threshold,
    isForceOpen: Boolean(row.is_force_open) || isHubOpen,
    unlockedAt: row.unlocked_at,
    isUnlockedHint: row.is_unlocked,
    source: 'rpc',
  });
}

export function getCachedKomatomoUnlockStatus(universityIdOrName: string): KomatomoUnlockStatus | null {
  const { canonicalId } = resolveKomatomoUnlockAliases(universityIdOrName);
  return sessionUnlockCache.get(canonicalId) ?? null;
}

export function clearKomatomoUnlockCache(): void {
  sessionUnlockCache.clear();
  inFlightUnlockFetches.clear();
}

/**
 * One-shot session-cached RPC query for the university's verified-member unlock status.
 * Never subscribes to Realtime or touches `public.users` directly.
 */
export async function fetchKomatomoUnlockStatus(
  universityIdOrName: string,
  options?: { forceRefresh?: boolean }
): Promise<KomatomoUnlockStatus> {
  const { canonicalId } = resolveKomatomoUnlockAliases(universityIdOrName);
  const forceRefresh = Boolean(options?.forceRefresh);

  if (!forceRefresh) {
    const cached = sessionUnlockCache.get(canonicalId);
    if (cached) return cached;
    const pending = inFlightUnlockFetches.get(canonicalId);
    if (pending) return pending;
  }

  if (!isSupabaseConfigured || !supabase) {
    const fallback = buildKomatomoUnlockFallback(canonicalId);
    sessionUnlockCache.set(canonicalId, fallback);
    return fallback;
  }

  const client = supabase;
  const promise = (async (): Promise<KomatomoUnlockStatus> => {
    try {
      const { data, error } = await client.rpc('get_university_komatomo_unlock_status', {
        p_university_id: canonicalId,
      });
      if (error) {
        const previous = sessionUnlockCache.get(canonicalId);
        if (previous) return previous;
        return buildKomatomoUnlockFallback(canonicalId);
      }
      const row = Array.isArray(data)
        ? ((data[0] as KomatomoUnlockRpcRow | undefined) ?? null)
        : ((data as KomatomoUnlockRpcRow | null) ?? null);
      const status = normalizeKomatomoUnlockRpcRow(row, canonicalId);
      sessionUnlockCache.set(canonicalId, status);
      return status;
    } catch {
      const previous = sessionUnlockCache.get(canonicalId);
      if (previous) return previous;
      return buildKomatomoUnlockFallback(canonicalId);
    } finally {
      inFlightUnlockFetches.delete(canonicalId);
    }
  })();

  inFlightUnlockFetches.set(canonicalId, promise);
  return promise;
}
