/**
 * Pure generation & session-UID race guard for remote workspace synchronization (QA-05).
 *
 * Prevents out-of-order responses, post-logout stale completions, and cross-account
 * responses from overwriting newer state or empty/switched sessions.
 */

export interface WorkspaceSyncGuard {
  /** Issues a monotonically increasing request generation sequence for `uid`. */
  begin(uid: string): number;
  /** Invalidates all previously issued generations (logout, deletion, session expiry, account switch). */
  invalidate(): number;
  /**
   * Returns true only when:
   * 1) `seq` matches the latest issued generation,
   * 2) `expectedUid` is non-empty and matches the latest target UID, and
   * 3) `activeSessionUid` strictly equals `expectedUid`.
   */
  isCurrent(seq: number, expectedUid: string, activeSessionUid: string | null): boolean;
  /** Latest issued generation sequence number. */
  getSeq(): number;
  /** Target UID of the latest active generation, or null if idle/invalidated. */
  getTargetUid(): string | null;
}

export function createWorkspaceSyncGuard(): WorkspaceSyncGuard {
  let latestSeq = 0;
  let targetUid: string | null = null;

  return {
    begin(uid: string): number {
      const normalized = uid.trim();
      latestSeq += 1;
      targetUid = normalized.length > 0 ? normalized : null;
      return latestSeq;
    },
    invalidate(): number {
      latestSeq += 1;
      targetUid = null;
      return latestSeq;
    },
    isCurrent(seq: number, expectedUid: string, activeSessionUid: string | null): boolean {
      const normalizedExpected = expectedUid.trim();
      if (!normalizedExpected) return false;
      if (seq !== latestSeq) return false;
      if (targetUid !== normalizedExpected) return false;
      if (activeSessionUid !== normalizedExpected) return false;
      return true;
    },
    getSeq(): number {
      return latestSeq;
    },
    getTargetUid(): string | null {
      return targetUid;
    },
  };
}

/**
 * Resolves the active session UID for a workspace sync guard check without
 * false-dropping cold-boot `INITIAL_SESSION` / `SIGNED_IN` syncs that begin
 * synchronously after `setSessionUserId(uid)` before React commits the render
 * updating `sessionUserIdRef.current`.
 */
export function resolveEffectiveSyncSessionUid(params: {
  activeRefUid: string | null;
  wasCommittedAtEntry: boolean;
  guardTargetUid: string | null;
}): string | null {
  if (params.activeRefUid !== null) return params.activeRefUid;
  if (!params.wasCommittedAtEntry) return params.guardTargetUid;
  return null;
}
