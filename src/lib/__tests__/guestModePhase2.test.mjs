import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readPageMainViewSource } from './pageMainViewSource.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

registerHooks({
  resolve(specifier, context, nextResolve) {
    let targetBase = null;
    if (specifier.startsWith('@/')) {
      targetBase = path.join(REPO_ROOT, 'src', specifier.slice(2));
    } else if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      context.parentURL?.startsWith('file://') &&
      !path.extname(specifier)
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      targetBase = path.resolve(parentDir, specifier);
    }

    if (targetBase) {
      for (const candidate of [targetBase, `${targetBase}.ts`, `${targetBase}.tsx`, path.join(targetBase, 'index.ts')]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return nextResolve(new URL(`file:///${candidate.replace(/\\/g, '/')}`).href, context);
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

function withMockWindowStorage(fn) {
  const store = new Map();
  const prevWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  return Promise.resolve()
    .then(() => fn(store))
    .finally(() => {
      if (prevWindow === undefined) delete globalThis.window;
      else globalThis.window = prevWindow;
    });
}

test('guestSession: auth mode resolution, 4-post unique quota & non-deducting re-read, and SHA-256 device hash format', async () => {
  const {
    GUEST_UNIQUE_POST_LIMIT,
    checkGuestPostReadQuota,
    getGuestDeviceHashHex,
    getOrCreateGuestDeviceId,
    loadGuestSessionState,
    recordGuestViewedPost,
    resolveAppAuthMode,
    saveGuestSessionState,
    buildGuestAiHeaders,
    registerGuestTurnstileRequester,
    primeGuestTurnstileToken,
  } = await import('../guestSession.ts');

  assert.equal(GUEST_UNIQUE_POST_LIMIT, 4);
  assert.equal(resolveAppAuthMode({ isGuest: false, hasAuthenticatedSession: false }), 'none');
  assert.equal(resolveAppAuthMode({ isGuest: true, hasAuthenticatedSession: false }), 'guest');
  assert.equal(resolveAppAuthMode({ isGuest: true, hasAuthenticatedSession: true }), 'authenticated');

  // 4-post unique read metering
  assert.deepEqual(checkGuestPostReadQuota('p1', []), {
    allowed: true,
    alreadyRead: false,
    used: 0,
    remaining: 4,
    limit: 4,
  });

  const viewedFour = ['p1', 'p2', 'p3', 'p4'];
  // Re-reading already opened post (#1) does NOT block and marks alreadyRead
  assert.deepEqual(checkGuestPostReadQuota('p1', viewedFour), {
    allowed: true,
    alreadyRead: true,
    used: 4,
    remaining: 0,
    limit: 4,
  });
  // Opening a 5th distinct post is blocked
  assert.deepEqual(checkGuestPostReadQuota('p5', viewedFour), {
    allowed: false,
    alreadyRead: false,
    used: 4,
    remaining: 0,
    limit: 4,
  });

  // Device hash format must match Phase 1 SQL (`char_length between 16 and 128`)
  const h1 = await getGuestDeviceHashHex('guest-device-alpha-123456');
  const h2 = await getGuestDeviceHashHex('guest-device-alpha-123456');
  const h3 = await getGuestDeviceHashHex('guest-device-beta-123456');
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.ok(h1.length >= 16 && h1.length <= 128);
  assert.match(h1, /^[0-9a-f]+$/);

  await withMockWindowStorage(async () => {
    const devId = getOrCreateGuestDeviceId();
    assert.ok(devId.startsWith('guest-') && devId.length >= 16);
    assert.equal(getOrCreateGuestDeviceId(), devId);

    saveGuestSessionState({ isGuest: true, universityId: 'todai', viewedPostIds: [] });
    recordGuestViewedPost('post_1');
    recordGuestViewedPost('post_1'); // duplicate does not consume extra quota
    recordGuestViewedPost('post_2');
    const st = loadGuestSessionState();
    assert.deepEqual(st.viewedPostIds, ['post_1', 'post_2']);

    // Turnstile omitted when site key unset (local dev), included when configured
    const prevKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    primeGuestTurnstileToken(null);
    const localHeaders = await buildGuestAiHeaders();
    assert.equal(localHeaders['x-guest-device-id'], devId);
    assert.equal('x-turnstile-token' in localHeaders, false);

    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = '1x00000000000000000000AA';
    registerGuestTurnstileRequester(async () => 'ts-tok-guest-verified');
    const prodHeaders = await buildGuestAiHeaders();
    assert.equal(prodHeaders['x-guest-device-id'], devId);
    assert.equal(prodHeaders['x-turnstile-token'], 'ts-tok-guest-verified');

    registerGuestTurnstileRequester(null);
    primeGuestTurnstileToken(null);
    if (prevKey === undefined) delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    else process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = prevKey;
  });
});

test('useGuestMigration: university mismatch reset, empty-account auto migrate, conflict zero-loss merge, and routine migration', async () => {
  const {
    evaluateGuestMigrationDecision,
    mergeGuestCoursesAsSeparatePlan,
    migrateGuestCourseRoutineToUser,
  } = await import('../../hooks/useGuestMigration.ts');
  const { buildCourseRoutineStorageKey, serializeCourseRoutineStore } = await import('../courseRoutine.ts');

  const sampleCourse = (id, name) => ({
    id,
    day: 0,
    period: 1,
    name,
    room: 'A101',
    prof: '山田',
    credits: 2,
    colorIdx: 0,
    grade: 'A+',
    absences: 0,
    examInfo: '期末試験',
    reviews: [],
  });

  // 1. Not in guest mode -> pass through
  assert.equal(
    evaluateGuestMigrationDecision({
      wasGuest: false,
      guestUniversityId: 'ritsumei',
      authUniversityId: 'ritsumei',
      guestPlans: { A: [sampleCourse('g1', '法学')], B: [], C: [] },
      remotePlans: { A: [], B: [], C: [] },
    }),
    'not_in_guest_mode'
  );

  // 2. University mismatch -> reset cleanly
  assert.equal(
    evaluateGuestMigrationDecision({
      wasGuest: true,
      guestUniversityId: 'ritsumei',
      authUniversityId: 'todai',
      guestPlans: { A: [sampleCourse('g1', '法学')], B: [], C: [] },
      remotePlans: { A: [], B: [], C: [] },
    }),
    'university_mismatch'
  );

  // 3. Same uni + empty remote account -> auto migrate
  assert.equal(
    evaluateGuestMigrationDecision({
      wasGuest: true,
      guestUniversityId: 'ritsumei',
      authUniversityId: 'ritsumei',
      guestPlans: { A: [sampleCourse('g1', '法学')], B: [], C: [] },
      remotePlans: { A: [], B: [], C: [] },
    }),
    'auto_migrate_to_empty_account'
  );

  // 4. Same uni + existing remote courses -> prompt conflict
  const remotePlans = { A: [sampleCourse('r1', '憲法')], B: [], C: [] };
  const guestPlans = { A: [sampleCourse('g1', '民法')], B: [], C: [] };
  assert.equal(
    evaluateGuestMigrationDecision({
      wasGuest: true,
      guestUniversityId: 'ritsumei',
      authUniversityId: 'ritsumei',
      guestPlans,
      remotePlans,
    }),
    'prompt_conflict'
  );

  // 5. Conflict merge keeps remote Plan A intact and puts guest courses on Plan B
  const { merged, targetPlan } = mergeGuestCoursesAsSeparatePlan(remotePlans, guestPlans, 'A');
  assert.equal(targetPlan, 'B');
  assert.equal(merged.A[0].name, '憲法');
  assert.equal(merged.B[0].name, '民法');

  // 6. Guest routine attendance & tasks migration to authenticated user scope
  await withMockWindowStorage(async (store) => {
    const sem = '2026_spring';
    const guestKey = buildCourseRoutineStorageKey('guest', sem);
    const userKey = buildCourseRoutineStorageKey('user-uuid-123', sem);

    store.set(
      guestKey,
      serializeCourseRoutineStore({
        version: 1,
        attendanceByCourse: {
          '0-1|民法': {
            courseKey: '0-1|民法',
            present: 4,
            absent: 1,
            late: 0,
            maxAbsences: 4,
            latePerAbsence: 3,
            updatedAt: '2026-05-01T00:00:00.000Z',
          },
        },
        tasks: [
          {
            id: 'task_g1',
            courseKey: '0-1|民法',
            courseName: '民法',
            title: '小テスト提出',
            type: '課題',
            dueAt: '2026-05-10T10:00:00.000Z',
            reminder: 'none',
            completed: false,
            createdAt: '2026-05-01T00:00:00.000Z',
            updatedAt: '2026-05-01T00:00:00.000Z',
          },
        ],
      })
    );

    migrateGuestCourseRoutineToUser('user-uuid-123', { semester: sem });
    const migratedRaw = store.get(userKey);
    assert.ok(migratedRaw, 'User routine storage must contain migrated guest routine');
    const migrated = JSON.parse(migratedRaw);
    assert.equal(migrated.attendanceByCourse['0-1|民法'].present, 4);
    assert.equal(migrated.tasks[0].title, '小テスト提出');
    assert.equal(store.has(guestKey), false, 'Guest routine key cleaned up after migration');

    // Discard mode wipes guest routine without copying (distinct semester key avoiding earlier read cache sentinel)
    const guestKey2 = buildCourseRoutineStorageKey('guest', '2027_spring');
    const userKey2 = buildCourseRoutineStorageKey('user-uuid-123', '2027_spring');
    store.set(guestKey2, serializeCourseRoutineStore({ version: 1, attendanceByCourse: {}, tasks: [] }));
    migrateGuestCourseRoutineToUser('user-uuid-123', { semester: '2027_spring', discardGuestRoutine: true });
    assert.equal(store.has(guestKey2), false);
    assert.equal(store.has(userKey2), false);
  });
});

test('Tutorial copy branching & Phase 2 realtime/UI/CSS safety guarantees', () => {
  const tutorialSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/tutorial/TutorialStepDefinitions.ts'), 'utf8');
  assert.match(tutorialSrc, /export function getInteractiveTutorialSteps\(isGuest:\s*boolean\)/);
  assert.match(tutorialSrc, /if\s*\(!isGuest\)\s*return\s+INTERACTIVE_TUTORIAL_STEPS;/);
  assert.match(tutorialSrc, /const GUEST_STEP_OVERRIDES[\s\S]*\.ac\.jp/);
  assert.match(tutorialSrc, /1日10回/);

  // Realtime isolation checks on hooks & map
  const liveSocialSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/hooks/useUniversityLiveSocial.ts'), 'utf8');
  assert.match(liveSocialSrc, /if\s*\([^)]*isGuest[^)]*\)\s*return;/);

  const sessionSyncSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/hooks/useSupabaseSessionSync.ts'), 'utf8');
  assert.match(sessionSyncSrc, /if\s*\(!sessionUserId\s*\|\|\s*isGuest\s*\|\|\s*!isSupabaseConfigured\)\s*return;/);

  const liveNoticeSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/hooks/useLiveNoticeAlerts.ts'), 'utf8');
  assert.match(liveNoticeSrc, /enableRealtime:\s*Boolean\(sessionUserId\s*&&\s*!isGuest\)/);

  const pageSrc = readPageMainViewSource() + fs.readFileSync(path.join(REPO_ROOT, 'src/components/home/HomePageContent.tsx'), 'utf8');
  const tutorialFlowSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/useTutorialFlow.ts'), 'utf8');
  assert.match(pageSrc, /maybeOpenPostTutorialGuestPopup[\s\S]*?\} = useTutorialFlow\(/);
  // Post-tutorial popup is strictly gated by isGuestRef.current
  assert.match(tutorialFlowSrc, /maybeOpenPostTutorialGuestPopup[\s\S]*if\s*\(!isGuestRef\.current\)\s*return\s+false;/);
  assert.match(tutorialFlowSrc, /variant:\s*'post_tutorial'/);

  // Zero Tailwind v3 CSS var opacity (`var(--kn-*)/NN`) & zero transition-all on Phase 2 guest popups
  for (const rel of [
    'src/components/GuestEntryPopup.tsx',
    'src/components/AuthGateSheet.tsx',
    'src/components/MessagesChapter.tsx',
    'src/components/KomaTomoChapter.tsx',
    'src/components/MapChapter.tsx',
    'src/components/HomeBoardChapter.tsx',
    'src/components/TimetableChapter.tsx',
    'src/components/CourseSearchSheet.tsx',
    'src/components/MyPageOverlay.tsx',
    'src/components/OnboardingView.tsx',
    'src/components/TutorialOverlay.tsx',
  ]) {
    const content = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
    assert.equal(
      /var\(--kn-[^)]+\)\//.test(content),
      false,
      `${rel} must not contain var(--kn-*)/NN Tailwind v3 syntax`
    );
  }
  for (const popupRel of ['src/components/GuestEntryPopup.tsx', 'src/components/AuthGateSheet.tsx']) {
    const content = fs.readFileSync(path.join(REPO_ROOT, popupRel), 'utf8');
    assert.equal(/transition-all/.test(content), false, `${popupRel} must not use transition-all`);
  }
});
