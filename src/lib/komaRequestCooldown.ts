import { readCachedJson, writeCachedJson } from '@/lib/localJsonCache';

export const KOMA_REQUEST_VALID_MS = 3 * 24 * 60 * 60 * 1000;
export const KOMA_REJECT_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;

export interface KomaRequestCooldownEntry {
  sentAtMs?: number;
  rejectedAtMs?: number;
}

export type KomaRequestCooldownMap = Record<string, KomaRequestCooldownEntry>;

function getCooldownStorageKey(scope: string): string {
  const clean = (scope || 'local').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `komanavi_koma_req_cooldowns_v1_${clean}`;
}

export function loadKomaRequestCooldowns(scope: string): KomaRequestCooldownMap {
  return readCachedJson<KomaRequestCooldownMap>(getCooldownStorageKey(scope), {});
}

export function saveKomaRequestCooldowns(scope: string, map: KomaRequestCooldownMap): void {
  writeCachedJson(getCooldownStorageKey(scope), map);
}

export function recordKomaRequestSent(
  scope: string,
  profileId: string,
  nowMs = Date.now()
): KomaRequestCooldownMap {
  const prev = loadKomaRequestCooldowns(scope);
  const next: KomaRequestCooldownMap = {
    ...prev,
    [profileId]: {
      ...(prev[profileId] ?? {}),
      sentAtMs: nowMs,
    },
  };
  saveKomaRequestCooldowns(scope, next);
  return next;
}

export function recordKomaRequestRejected(
  scope: string,
  profileId: string,
  nowMs = Date.now()
): KomaRequestCooldownMap {
  const prev = loadKomaRequestCooldowns(scope);
  const next: KomaRequestCooldownMap = {
    ...prev,
    [profileId]: {
      ...(prev[profileId] ?? {}),
      rejectedAtMs: nowMs,
    },
  };
  saveKomaRequestCooldowns(scope, next);
  return next;
}

export function formatRemainingDurationJa(remainingMs: number): string {
  const safeMs = Math.max(0, remainingMs);
  const days = Math.floor(safeMs / 86_400_000);
  if (days >= 1) return `あと${days}日`;
  const hours = Math.max(1, Math.ceil(safeMs / 3_600_000));
  return `あと${hours}時間`;
}

export interface KomaRequestBlockStatus {
  blocked: boolean;
  reason: 'rejected_cooldown' | 'sent_cooldown' | null;
  remainingMs: number;
  message: string | null;
}

/**
 * Checks KomaTomo talk request rate limits for a target profile:
 * - Sent request expires after 3 days and blocks re-sending to the same user for 3 days.
 * - Declined/rejected request blocks requesting the same user for 1 month (30 days).
 */
export function getKomaRequestBlockStatus(
  map: KomaRequestCooldownMap,
  profileId: string,
  nowMs = Date.now()
): KomaRequestBlockStatus {
  const entry = map[profileId];
  if (!entry) {
    return { blocked: false, reason: null, remainingMs: 0, message: null };
  }
  if (typeof entry.rejectedAtMs === 'number' && entry.rejectedAtMs > 0) {
    const remaining = entry.rejectedAtMs + KOMA_REJECT_COOLDOWN_MS - nowMs;
    if (remaining > 0) {
      return {
        blocked: true,
        reason: 'rejected_cooldown',
        remainingMs: remaining,
        message: `辞退されたため1ヶ月間再申請できません（${formatRemainingDurationJa(remaining)}）`,
      };
    }
  }
  if (typeof entry.sentAtMs === 'number' && entry.sentAtMs > 0) {
    const remaining = entry.sentAtMs + KOMA_REQUEST_VALID_MS - nowMs;
    if (remaining > 0) {
      return {
        blocked: true,
        reason: 'sent_cooldown',
        remainingMs: remaining,
        message: `申請有効期限3日間のため再申請できません（${formatRemainingDurationJa(remaining)}）`,
      };
    }
  }
  return { blocked: false, reason: null, remainingMs: 0, message: null };
}

export function isIncomingKomaRequestExpired(
  createdAtIso?: string | null,
  nowMs = Date.now()
): boolean {
  if (!createdAtIso) return false;
  const parsed = Date.parse(createdAtIso);
  if (!Number.isFinite(parsed) || parsed <= 0) return false;
  return nowMs - parsed > KOMA_REQUEST_VALID_MS;
}
