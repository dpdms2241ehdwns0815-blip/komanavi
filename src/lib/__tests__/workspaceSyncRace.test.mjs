import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

const { createWorkspaceSyncGuard, resolveEffectiveSyncSessionUid } = await import(
  '../workspaceSyncGuard.ts'
);

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('[QA-05] Out-of-order async responses: newer request #2 wins and delayed request #1 is discarded', async () => {
  const guard = createWorkspaceSyncGuard();
  const state = { nickname: 'initial', plansCount: 0, remoteSynced: false };
  let activeSessionUid = 'user-a';

  const req1Deferred = createDeferred();
  const req2Deferred = createDeferred();

  const runSync = async (uid, deferred) => {
    const reqSeq = guard.begin(uid);
    const payload = await deferred.promise;
    if (!guard.isCurrent(reqSeq, uid, activeSessionUid)) return false;
    state.nickname = payload.nickname;
    state.plansCount = payload.plansCount;
    state.remoteSynced = true;
    return true;
  };

  const p1 = runSync('user-a', req1Deferred);
  const p2 = runSync('user-a', req2Deferred);

  // Request #2 resolves first with fresher data
  req2Deferred.resolve({ nickname: 'fresh-name', plansCount: 5 });
  assert.equal(await p2, true);
  assert.deepEqual(state, { nickname: 'fresh-name', plansCount: 5, remoteSynced: true });

  // Request #1 arrives late with stale data and must be completely discarded
  req1Deferred.resolve({ nickname: 'stale-name', plansCount: 1 });
  assert.equal(await p1, false);
  assert.deepEqual(state, { nickname: 'fresh-name', plansCount: 5, remoteSynced: true });
});

test('[QA-05] Logout during in-flight sync discards response (including after rapid same-UID re-login)', async () => {
  const guard = createWorkspaceSyncGuard();
  const state = { nickname: '', posts: [], remoteSynced: false };
  let activeSessionUid = 'user-a';

  const reqBeforeLogout = createDeferred();
  const reqSeq = guard.begin('user-a');
  const inFlight = (async () => {
    const payload = await reqBeforeLogout.promise;
    if (!guard.isCurrent(reqSeq, 'user-a', activeSessionUid)) return false;
    state.nickname = payload.nickname;
    state.posts = payload.posts;
    state.remoteSynced = true;
    return true;
  })();

  // User logs out while request is in flight
  activeSessionUid = null;
  guard.invalidate();

  // Even if user immediately logs back in as the same UID before reqBeforeLogout settles,
  // the invalidated pre-logout generation must remain rejected.
  activeSessionUid = 'user-a';
  reqBeforeLogout.resolve({ nickname: 'pre-logout-ghost', posts: ['ghost-post'] });

  assert.equal(await inFlight, false);
  assert.deepEqual(state, { nickname: '', posts: [], remoteSynced: false });

  // Also verify direct activeSessionUid === null rejection without invalidate()
  const guard2 = createWorkspaceSyncGuard();
  const seq2 = guard2.begin('user-a');
  assert.equal(guard2.isCurrent(seq2, 'user-a', null), false);
});

test('[QA-05] Cross-account switch discards account A response and applies account B cleanly', async () => {
  const guard = createWorkspaceSyncGuard();
  const applied = [];
  let activeSessionUid = 'user-a';

  const deferredA = createDeferred();
  const deferredB = createDeferred();

  const runAccountSync = async (uid, deferred) => {
    const seq = guard.begin(uid);
    const data = await deferred.promise;
    if (!guard.isCurrent(seq, uid, activeSessionUid)) return false;
    applied.push(data);
    return true;
  };

  const syncA = runAccountSync('user-a', deferredA);

  // Switch to account B before account A finishes
  activeSessionUid = 'user-b';
  const syncB = runAccountSync('user-b', deferredB);

  // Account A resolves after switch -> must be dropped
  deferredA.resolve({ uid: 'user-a', nickname: 'Alice' });
  assert.equal(await syncA, false);
  assert.deepEqual(applied, []);

  // Account B resolves -> must be applied
  deferredB.resolve({ uid: 'user-b', nickname: 'Bob' });
  assert.equal(await syncB, true);
  assert.deepEqual(applied, [{ uid: 'user-b', nickname: 'Bob' }]);
});

test('[QA-05] Normal latest request & cold-boot INITIAL_SESSION pre-commit resolution pass safely without false drop', async () => {
  const guard = createWorkspaceSyncGuard();

  // 1) Normal steady-state request
  const seq1 = guard.begin('user-steady');
  assert.equal(guard.isCurrent(seq1, 'user-steady', 'user-steady'), true);
  assert.equal(guard.isCurrent(seq1, '', 'user-steady'), false);

  // 2) Cold-boot INITIAL_SESSION: sessionUserIdRef is still null before React commits setSessionUserId(uid)
  const bootGuard = createWorkspaceSyncGuard();
  const bootSeq = bootGuard.begin('user-boot');
  const effectivePreCommit = resolveEffectiveSyncSessionUid({
    activeRefUid: null,
    wasCommittedAtEntry: false,
    guardTargetUid: bootGuard.getTargetUid(),
  });
  assert.equal(effectivePreCommit, 'user-boot');
  assert.equal(bootGuard.isCurrent(bootSeq, 'user-boot', effectivePreCommit), true);

  // 3) If synchronous logout/invalidate runs during pre-commit boot, effective UID becomes null -> rejected
  bootGuard.invalidate();
  const effectiveAfterInvalidate = resolveEffectiveSyncSessionUid({
    activeRefUid: null,
    wasCommittedAtEntry: false,
    guardTargetUid: bootGuard.getTargetUid(),
  });
  assert.equal(effectiveAfterInvalidate, null);
  assert.equal(bootGuard.isCurrent(bootSeq, 'user-boot', effectiveAfterInvalidate), false);

  // 4) Normal committed session that later logs out (activeRefUid becomes null) -> rejected even before invalidate
  const effectiveAfterLogout = resolveEffectiveSyncSessionUid({
    activeRefUid: null,
    wasCommittedAtEntry: true,
    guardTargetUid: 'user-steady',
  });
  assert.equal(effectiveAfterLogout, null);
  assert.equal(guard.isCurrent(seq1, 'user-steady', effectiveAfterLogout), false);
});

test('[QA-05] useWorkspaceSync wires workspaceSyncGuard across all await boundaries and keeps stable callbacks', () => {
  const workspaceSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useWorkspaceSync.ts'), 'utf8');
  const hookSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useKomaSync.ts'), 'utf8');

  assert.ok(workspaceSrc.includes("from '@/lib/workspaceSyncGuard'"));
  assert.ok(workspaceSrc.includes('createWorkspaceSyncGuard()'));
  assert.ok(workspaceSrc.includes('useKomaSync(latestRef, restoreLocalTimetable'));
  assert.ok(hookSrc.includes('resolveEffectiveSyncSessionUid('));
  assert.ok(hookSrc.includes('syncGuardRef.current.begin(uid)'));
  assert.ok(workspaceSrc.includes('syncGuardRef.current.invalidate()'));

  // Guard checks must exist immediately after fetchRemoteWorkspace, seed import, notifications, migration, and photo backfill
  assert.match(
    hookSrc,
    /fetchRemoteWorkspace\(uid,\s*fallbackUni(?:,\s*adminPreviewUni)?\)[\s\S]{0,220}if \(!isCurrentSync\(\)\) return;/
  );
  assert.match(
    hookSrc,
    /await import\('@\/data\/seed'\)[\s\S]{0,120}if \(!isCurrentSync\(\)\) return;/
  );
  assert.match(
    hookSrc,
    /fetchInAppNotifications\(uid\)[\s\S]{0,160}if \(!isCurrentSync\(\)\) return;/
  );
  assert.match(
    hookSrc,
    /handleAuthenticatedSync\([\s\S]{0,420}if \(!isCurrentSync\(\)\) return;/
  );
  assert.match(
    hookSrc,
    /syncKomaPhotosToStorage\(uid,\s*snap\.myPhotos\)\.then\(\(uploadedPhotos\) => \{\s*if \(!isCurrentSync\(\)\) return;/
  );

  // Guard check after fetchRemoteWorkspace must occur BEFORE mutating tutorialDeferredSyncRef
  const fetchEndIdx = hookSrc.indexOf('fetchIncomingIcebreakerRequests(uid),');
  const guardAfterFetchIdx = hookSrc.indexOf('if (!isCurrentSync()) return;', fetchEndIdx);
  const tutorialDeferIdx = hookSrc.indexOf('cur.tutorialDeferredSyncRef.current = true;', fetchEndIdx);
  assert.ok(fetchEndIdx > 0 && guardAfterFetchIdx > fetchEndIdx && tutorialDeferIdx > guardAfterFetchIdx);

  // Stability contracts preserved: callbacks depend on stable refs and helper callbacks.
  assert.match(hookSrc, /const syncFromSupabase = useCallback\(async \(uid: string, fallbackUni: UniversityName\) => \{/);
  assert.match(hookSrc, /\[applyRemoteKoma, applyRemotePlanIds, applyRemoteTimetable, handleSyncConflict, latestRef, syncGuardRef, syncProfile\]/);
  assert.match(
    workspaceSrc,
    /\[applySyncedPlanSlotIds, remotePlanIdsRef, sessionUserIdRef, setPlans, setRemotePlanIds, syncUniRef\]/
  );
});
