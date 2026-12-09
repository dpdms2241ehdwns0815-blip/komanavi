import type { FriendNote } from '@/types/komanavi';

export const STATUS_NOTE_DURATION_MINUTES = 12 * 60;
export const STATUS_NOTE_DURATION_MS = STATUS_NOTE_DURATION_MINUTES * 60_000;

export interface StatusNoteRemainingDetails {
  remainingMin: number;
  remainingSec: number;
  remainingMs: number;
  expired: boolean;
  hasDeadline: boolean;
}

/** Creates an ISO expiration timestamp `durationMinutes` (default 720m / 12h) from `nowMs`. */
export function createStatusNoteExpiresAt(
  nowMs = Date.now(),
  durationMinutes = STATUS_NOTE_DURATION_MINUTES
): string {
  const safeMinutes = Number.isFinite(durationMinutes) && durationMinutes > 0 ? durationMinutes : STATUS_NOTE_DURATION_MINUTES;
  return new Date(nowMs + safeMinutes * 60_000).toISOString();
}

/**
 * Computes exact remaining time for a status note from its `expiresAt` ISO timestamp,
 * falling back to `fallbackRemaining` (in minutes) when no valid `expiresAt` exists.
 */
export function computeStatusNoteRemainingDetails(
  expiresAt?: string | null,
  fallbackRemaining = 0,
  nowMs = Date.now()
): StatusNoteRemainingDetails {
  if (typeof expiresAt === 'string' && expiresAt.trim().length > 0) {
    const parsedMs = Date.parse(expiresAt);
    if (Number.isFinite(parsedMs)) {
      const remainingMs = Math.max(0, parsedMs - nowMs);
      if (remainingMs <= 0) {
        return {
          remainingMin: 0,
          remainingSec: 0,
          remainingMs: 0,
          expired: true,
          hasDeadline: true,
        };
      }
      const remainingMin = Math.max(1, Math.ceil(remainingMs / 60_000));
      const remainingSec = Math.max(1, Math.floor(remainingMs / 1000));
      return {
        remainingMin,
        remainingSec,
        remainingMs,
        expired: false,
        hasDeadline: true,
      };
    }
  }

  const safeFallback = Number.isFinite(fallbackRemaining) ? Math.max(0, Math.round(fallbackRemaining)) : 0;
  return {
    remainingMin: safeFallback,
    remainingSec: safeFallback * 60,
    remainingMs: safeFallback * 60_000,
    expired: safeFallback <= 0,
    hasDeadline: false,
  };
}

/** Returns remaining whole minutes (rounded up while active, 0 when expired). */
export function computeStatusNoteRemainingMinutes(
  expiresAt?: string | null,
  fallbackRemaining = 0,
  nowMs = Date.now()
): number {
  return computeStatusNoteRemainingDetails(expiresAt, fallbackRemaining, nowMs).remainingMin;
}

/** Formats remaining time cleanly (`残り12h`..`残り1h` while >= 1h, then minutes from 0h59m: `残り59m`, `残8m`, or `残42s`). */
export function formatStatusNoteRemainingLabel(
  expiresAt?: string | null,
  fallbackRemaining = 0,
  nowMs = Date.now(),
  options?: { compactSoon?: boolean; unitStyle?: 'short' | 'ja' }
): string {
  const details = computeStatusNoteRemainingDetails(expiresAt, fallbackRemaining, nowMs);
  if (details.expired) return '';

  const compactSoon = options?.compactSoon ?? false;
  const unitStyle = options?.unitStyle ?? 'short';

  if (details.hasDeadline && details.remainingMs < 60_000) {
    const sec = Math.min(59, Math.max(1, details.remainingSec));
    return unitStyle === 'ja' ? `残り ${sec}秒` : compactSoon ? `残${sec}s` : `残り${sec}s`;
  }

  if (details.remainingMin >= 60) {
    const hours = Math.floor(details.remainingMin / 60);
    return unitStyle === 'ja' ? `残り ${hours}時間` : `残り${hours}h`;
  }

  if (unitStyle === 'ja') {
    return `残り ${details.remainingMin}分`;
  }
  const isSoon = details.remainingMin <= 10;
  return compactSoon && isSoon ? `残${details.remainingMin}m` : `残り${details.remainingMin}m`;
}

/**
 * Resolves `myNote` state against `nowMs`, backfilling `myNoteExpiresAt` for legacy
 * snapshots and clearing the note automatically once expired.
 */
export function resolveMyStatusNoteState(
  input: {
    myNote: string;
    myNoteRemaining: number;
    myNoteExpiresAt?: string | null;
  },
  nowMs = Date.now()
): {
  myNote: string;
  myNoteRemaining: number;
  myNoteExpiresAt: string | null;
} {
  const cleanNote = typeof input.myNote === 'string' ? input.myNote.trim() : '';
  if (!cleanNote) {
    return { myNote: '', myNoteRemaining: 0, myNoteExpiresAt: null };
  }

  if (typeof input.myNoteExpiresAt === 'string' && input.myNoteExpiresAt.trim().length > 0) {
    const details = computeStatusNoteRemainingDetails(input.myNoteExpiresAt, 0, nowMs);
    if (details.expired) {
      return { myNote: '', myNoteRemaining: 0, myNoteExpiresAt: null };
    }
    return {
      myNote: cleanNote,
      myNoteRemaining: details.remainingMin,
      myNoteExpiresAt: input.myNoteExpiresAt,
    };
  }

  const fallbackMin = Number.isFinite(input.myNoteRemaining) ? Math.max(0, Math.round(input.myNoteRemaining)) : 0;
  if (fallbackMin <= 0) {
    return { myNote: '', myNoteRemaining: 0, myNoteExpiresAt: null };
  }

  return {
    myNote: cleanNote,
    myNoteRemaining: fallbackMin,
    myNoteExpiresAt: createStatusNoteExpiresAt(nowMs, fallbackMin),
  };
}

/** Attaches `expiresAt` deadlines to notes that only have a static `remaining` minute count. */
export function ensureFriendNotesExpiresAt(notes: FriendNote[], nowMs = Date.now()): FriendNote[] {
  return notes
    .filter((n) => n.remaining > 0)
    .map((n) => {
      if (typeof n.expiresAt === 'string' && Number.isFinite(Date.parse(n.expiresAt))) {
        return n;
      }
      return {
        ...n,
        expiresAt: createStatusNoteExpiresAt(nowMs, n.remaining),
      };
    });
}

/**
 * Reconciles `FriendNote[]` with current wall-clock time:
 * - updates `remaining` minutes from `expiresAt`
 * - drops notes whose deadline has expired
 * - preserves array identity if nothing changed
 */
export function reconcileFriendNotesWithClock(notes: FriendNote[], nowMs = Date.now()): FriendNote[] {
  let changed = false;
  const next: FriendNote[] = [];

  for (const n of notes) {
    const hasValidExpiresAt = typeof n.expiresAt === 'string' && Number.isFinite(Date.parse(n.expiresAt));
    const expiresAt = hasValidExpiresAt
      ? n.expiresAt!
      : n.remaining > 0
        ? createStatusNoteExpiresAt(nowMs, n.remaining)
        : undefined;

    if (!expiresAt) {
      changed = true;
      continue;
    }

    const remaining = computeStatusNoteRemainingMinutes(expiresAt, n.remaining, nowMs);
    if (remaining <= 0) {
      changed = true;
      continue;
    }

    if (remaining !== n.remaining || expiresAt !== n.expiresAt) {
      changed = true;
      next.push({ ...n, remaining, expiresAt });
    } else {
      next.push(n);
    }
  }

  return changed ? next : notes;
}

/**
 * Returns the delay in ms until the next minute transition or expiration across
 * `myNoteExpiresAt` and `friendNotes`, or `null` when no active timed notes exist.
 */
export function getNextStatusNoteTickDelayMs(
  myNoteExpiresAt?: string | null,
  friendNotes: FriendNote[] = [],
  nowMs = Date.now()
): number | null {
  const deadlines: number[] = [];
  if (typeof myNoteExpiresAt === 'string' && myNoteExpiresAt.trim().length > 0) {
    const ms = Date.parse(myNoteExpiresAt);
    if (Number.isFinite(ms)) deadlines.push(ms);
  }
  for (const n of friendNotes) {
    if (typeof n.expiresAt === 'string' && n.expiresAt.trim().length > 0) {
      const ms = Date.parse(n.expiresAt);
      if (Number.isFinite(ms)) deadlines.push(ms);
    }
  }
  if (deadlines.length === 0) return null;

  let minDelayMs = Infinity;
  for (const deadlineMs of deadlines) {
    const diffMs = deadlineMs - nowMs;
    if (diffMs <= 0) return 50;
    if (diffMs <= 60_000) {
      minDelayMs = Math.min(minDelayMs, diffMs + 50);
    } else {
      const rem = diffMs % 60_000;
      const toNextMin = (rem === 0 ? 60_000 : rem) + 50;
      minDelayMs = Math.min(minDelayMs, toNextMin);
    }
  }

  return Number.isFinite(minDelayMs) ? Math.max(50, Math.min(60_050, minDelayMs)) : null;
}
