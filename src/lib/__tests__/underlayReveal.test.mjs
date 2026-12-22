import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

const {
  DEFAULT_UNDERLAY_COOLDOWN_MS,
  DEFAULT_UNDERLAY_DEBOUNCE_MS,
  SCHEDULE_NOTICE_APPLIED_EVENT,
  TIMETABLE_OCR_IMPORTED_EVENT,
  buildCancelNoticeAppliedUnderlay,
  buildCancelNoticeTimetableConfirmUnderlay,
  buildCourseAddedUnderlaySuggestion,
  buildRoutineCompletedUnderlaySuggestion,
  createUnderlayRevealState,
  reduceUnderlayState,
  resolveTimetableAddUnderlay,
  shouldTriggerUnderlay,
} = await import('../underlayReveal.ts');

test('1. shouldTriggerUnderlay blocks reveal during tutorial or when another modal/overlay is open', () => {
  const initial = createUnderlayRevealState();
  const now = 1_700_000_000_000;

  assert.equal(
    shouldTriggerUnderlay({
      id: 'timetable_course_added_share',
      nowMs: now,
      state: initial,
      tutorialActive: true,
      hasActiveOverlay: false,
    }),
    false
  );

  assert.equal(
    shouldTriggerUnderlay({
      id: 'timetable_course_added_share',
      nowMs: now,
      state: initial,
      tutorialActive: false,
      hasActiveOverlay: true,
    }),
    false
  );

  assert.equal(
    shouldTriggerUnderlay({
      id: '   ',
      nowMs: now,
      state: initial,
      tutorialActive: false,
      hasActiveOverlay: false,
    }),
    false
  );

  assert.equal(
    shouldTriggerUnderlay({
      id: 'timetable_course_added_share',
      nowMs: now,
      state: initial,
      tutorialActive: false,
      hasActiveOverlay: false,
    }),
    true
  );
});

test('2. shouldTriggerUnderlay prevents duplicate reveal within cooldown or same session', () => {
  const suggestion = buildCourseAddedUnderlaySuggestion();
  const t0 = 1_700_000_000_000;

  let state = createUnderlayRevealState();
  state = reduceUnderlayState(state, { type: 'SHOW', suggestion, nowMs: t0 });
  state = reduceUnderlayState(state, { type: 'DISMISS' });

  // Inside default 90s cooldown -> blocked
  assert.equal(
    shouldTriggerUnderlay({
      id: suggestion.id,
      nowMs: t0 + DEFAULT_UNDERLAY_COOLDOWN_MS - 1,
      state,
    }),
    false
  );

  // Different suggestion ID -> allowed immediately
  assert.equal(
    shouldTriggerUnderlay({
      id: 'routine_task_completed_remaining',
      nowMs: t0 + 5_000,
      state,
    }),
    true
  );

  // After cooldown elapses -> allowed again
  assert.equal(
    shouldTriggerUnderlay({
      id: suggestion.id,
      nowMs: t0 + DEFAULT_UNDERLAY_COOLDOWN_MS,
      state,
    }),
    true
  );

  // Same-session suppression blocks even after cooldown
  assert.equal(
    shouldTriggerUnderlay({
      id: suggestion.id,
      nowMs: t0 + DEFAULT_UNDERLAY_COOLDOWN_MS * 10,
      state,
      suppressSameSession: true,
    }),
    false
  );
});

test('3. reduceUnderlayState handles SHOW -> TRIGGER_ACTION and SHOW -> DISMISS accurately', () => {
  const courseSuggestion = buildCourseAddedUnderlaySuggestion();
  const routineSuggestion = buildRoutineCompletedUnderlaySuggestion({
    kind: 'task_completed',
    remainingIncompleteCount: 3,
  });

  let state = createUnderlayRevealState();

  // No-op when inactive
  assert.equal(reduceUnderlayState(state, { type: 'DISMISS' }), state);
  assert.equal(reduceUnderlayState(state, { type: 'TRIGGER_ACTION' }), state);

  // SHOW -> TRIGGER_ACTION
  state = reduceUnderlayState(state, {
    type: 'SHOW',
    suggestion: courseSuggestion,
    nowMs: 1000,
  });
  assert.deepEqual(state.active, courseSuggestion);
  assert.equal(state.lastTriggeredAtById[courseSuggestion.id], 1000);
  assert.equal(state.lastActionId, null);

  state = reduceUnderlayState(state, { type: 'TRIGGER_ACTION' });
  assert.equal(state.active, null);
  assert.equal(state.lastActionId, 'open_timetable_share');
  assert.equal(state.dismissCount, 0);

  // SHOW -> DISMISS
  state = reduceUnderlayState(state, {
    type: 'SHOW',
    suggestion: routineSuggestion,
    nowMs: 2000,
  });
  assert.equal(state.active?.label, '未完了の課題（あと3件）を見る');
  assert.equal(state.lastActionId, null);

  state = reduceUnderlayState(state, { type: 'DISMISS' });
  assert.equal(state.active, null);
  assert.equal(state.dismissCount, 1);

  // Zero remaining tasks suggestion
  const allDone = buildRoutineCompletedUnderlaySuggestion({
    kind: 'attendance_recorded',
    remainingIncompleteCount: 0,
  });
  assert.equal(allDone.label, 'すべての課題が完了しました・時間割へ');
  assert.equal(allDone.actionId, 'return_to_timetable');
  assert.equal(DEFAULT_UNDERLAY_DEBOUNCE_MS, 500);
});

test('4. UnderlayRevealLayout and dead-end wiring uphold CSS, accessibility, and debounce contracts', () => {
  const touchedFiles = [
    'src/lib/underlayReveal.ts',
    'src/hooks/useUnderlayReveal.ts',
    'src/components/ui/UnderlayRevealLayout.tsx',
    'src/components/TimetableChapter.tsx',
    'src/components/timetable/TimetableChapterMain.tsx',
    'src/components/timetable/TimetableChapterLayout.tsx',
    'src/components/timetable/TimetablePeriodDetailOverlay.tsx',
    'src/components/timetable/CourseRoutinePanel.tsx',
    'src/components/timetable/CourseDetailOverlay.tsx',
  ];

  for (const rel of touchedFiles) {
    const src = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.equal(
      /var\(--kn-[^)]+\)\/\d+/.test(src),
      false,
      `${rel} must contain zero Tailwind v3 var(--kn-*)/NN modifiers`
    );
    assert.equal(
      src.includes('transition-all'),
      false,
      `${rel} must not use transition-all`
    );
  }

  const layoutSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/ui/UnderlayRevealLayout.tsx'),
    'utf8'
  );
  assert.ok(layoutSrc.includes('role="region"'));
  assert.ok(layoutSrc.includes('aria-live="polite"'));
  assert.ok(layoutSrc.includes('prefers-reduced-motion: reduce'));
  assert.ok(layoutSrc.includes("e.key === 'Escape'"));
  assert.ok(layoutSrc.includes('env(safe-area-inset-bottom'));
  assert.ok(layoutSrc.includes('kn-press'));
  assert.ok(layoutSrc.includes('borderBottomLeftRadius'));
  assert.ok(layoutSrc.includes('translate3d'));

  const detailSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/timetable/CourseDetailOverlay.tsx'),
    'utf8'
  );
  assert.ok(detailSrc.includes('DEFAULT_UNDERLAY_DEBOUNCE_MS'));
  assert.ok(detailSrc.includes('<UnderlayRevealLayout'));
  assert.ok(detailSrc.includes('onAttendanceRecorded'));
  assert.ok(detailSrc.includes('onTaskCompleted'));

  const ttLayoutSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/timetable/TimetableChapterLayout.tsx'),
    'utf8'
  );
  assert.ok(ttLayoutSrc.includes('<UnderlayRevealLayout'));
  assert.ok(ttLayoutSrc.includes('<TimetableOverlays'));
});

test('5. resolveTimetableAddUnderlay prioritizes guest cloud-save once, then branches ocr_import vs manual_or_syllabus', () => {
  const guestFirstManual = resolveTimetableAddUnderlay({
    isGuest: true,
    source: 'manual_or_syllabus',
    alreadySuggestedGuestSave: false,
  });
  assert.deepEqual(guestFirstManual, {
    id: 'timetable-guest-save',
    eyebrow: '時間割をクラウドに保存',
    label: '大学メール認証で時間割を保存',
    actionId: 'open-auth-gate',
  });

  const guestFirstOcr = resolveTimetableAddUnderlay({
    isGuest: true,
    source: 'ocr_import',
    alreadySuggestedGuestSave: false,
  });
  assert.equal(guestFirstOcr.actionId, 'open-auth-gate');
  assert.equal(guestFirstOcr.id, 'timetable-guest-save');

  const guestSecondManual = resolveTimetableAddUnderlay({
    isGuest: true,
    source: 'manual_or_syllabus',
    alreadySuggestedGuestSave: true,
  });
  assert.deepEqual(guestSecondManual, {
    id: 'timetable_course_added_share',
    eyebrow: '講義を追加しました',
    label: '時間割を画像でシェア',
    actionId: 'open-share',
  });

  const guestSecondOcr = resolveTimetableAddUnderlay({
    isGuest: true,
    source: 'ocr_import',
    alreadySuggestedGuestSave: true,
  });
  assert.deepEqual(guestSecondOcr, {
    id: 'timetable-ocr-share',
    eyebrow: '時間割を取り込みました',
    label: '時間割を画像でシェア',
    actionId: 'open-share',
  });

  const authUserManual = resolveTimetableAddUnderlay({
    isGuest: false,
    source: 'manual_or_syllabus',
    alreadySuggestedGuestSave: false,
  });
  assert.equal(authUserManual.actionId, 'open-share');
  assert.equal(authUserManual.eyebrow, '講義を追加しました');

  const authUserOcr = resolveTimetableAddUnderlay({
    isGuest: false,
    source: 'ocr_import',
    alreadySuggestedGuestSave: false,
  });
  assert.equal(authUserOcr.actionId, 'open-share');
  assert.equal(authUserOcr.id, 'timetable-ocr-share');
  assert.equal(authUserOcr.eyebrow, '時間割を取り込みました');
});

test('6. buildCancelNoticeAppliedUnderlay formats single/plural counts and post-navigation timetable confirm cleanly', () => {
  assert.deepEqual(buildCancelNoticeAppliedUnderlay(1), {
    id: 'cancel-notice-applied',
    eyebrow: '時間割に反映しました',
    label: '反映した時間割を確認する',
    actionId: 'go-to-timetable',
  });

  assert.deepEqual(buildCancelNoticeAppliedUnderlay(3), {
    id: 'cancel-notice-applied',
    eyebrow: '3件を時間割に反映しました',
    label: '反映した時間割を確認する',
    actionId: 'go-to-timetable',
  });

  assert.equal(buildCancelNoticeAppliedUnderlay(0).eyebrow, '時間割に反映しました');

  const confirmWithCourse = buildCancelNoticeTimetableConfirmUnderlay(1, 'course-123');
  assert.equal(confirmWithCourse.eyebrow, '時間割に反映しました');
  assert.equal(confirmWithCourse.label, '反映した講義の詳細を確認する');
  assert.equal(confirmWithCourse.actionId, 'open-applied-course');

  const confirmMultiNoCourse = buildCancelNoticeTimetableConfirmUnderlay(2, null);
  assert.equal(confirmMultiNoCourse.eyebrow, '2件を時間割に反映しました');
  assert.equal(confirmMultiNoCourse.actionId, 'open-share');
});

test('7. UnderlayRevealLayout static design audit and new dead-end wiring contracts hold strictly', () => {
  const layoutSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/ui/UnderlayRevealLayout.tsx'),
    'utf8'
  );
  const globalsSrc = fs.readFileSync(
    path.join(repoRoot, 'src/app/globals.css'),
    'utf8'
  );

  // Zero hardcoded HEX, zero half-pixel font sizes, zero dark:, zero var(--kn-*)/NN, zero transition-all
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(layoutSrc), false, 'UnderlayRevealLayout must have 0 hardcoded HEX');
  assert.equal(/\d+\.5px/.test(layoutSrc), false, 'UnderlayRevealLayout must have 0 half-pixel font sizes');
  assert.equal(/\bdark:/.test(layoutSrc), false, 'UnderlayRevealLayout must have 0 dark: classes');
  assert.equal(/var\(--kn-[^)]+\)\/\d+/.test(layoutSrc), false, 'UnderlayRevealLayout must have 0 var(--kn-*)/NN');
  assert.equal(layoutSrc.includes('transition-all'), false, 'UnderlayRevealLayout must have 0 transition-all');

  // Semantic tokens, integer typography, touch target, and idle transform: none release
  for (const token of [
    '--kn-underlay-surface',
    '--kn-underlay-ink',
    '--kn-underlay-muted',
    '--kn-underlay-glow',
  ]) {
    assert.ok(globalsSrc.includes(token), `globals.css missing token ${token}`);
    assert.ok(layoutSrc.includes(`var(${token})`), `UnderlayRevealLayout missing var(${token})`);
  }
  assert.ok(layoutSrc.includes('text-[14px]'));
  assert.ok(layoutSrc.includes('text-[12px]'));
  assert.ok(layoutSrc.includes('w-9 h-9'));
  assert.ok(layoutSrc.includes('<AppIcon name="close"'));
  assert.match(layoutSrc, /:\s*'none'/);

  // Dead-end #3/#4/#5 wiring verification
  const importModalSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/TimetableImportModal.tsx'),
    'utf8'
  );
  const overlaysSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/timetable/TimetableOverlays.tsx'),
    'utf8'
  );
  const appOverlaysSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/AppOverlaysHost.tsx'),
    'utf8'
  );
  const timetableActionsSrc = fs.readFileSync(
    path.join(repoRoot, 'src/hooks/useTimetableActions.ts'),
    'utf8'
  );
  const timetableChapterSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/TimetableChapter.tsx'),
    'utf8'
  );

  assert.ok(importModalSrc.includes('onImportComplete?.()'));
  assert.ok(overlaysSrc.includes("onImportComplete={() => notifyCourseAdded?.('ocr_import')}"));
  assert.ok(appOverlaysSrc.includes('TIMETABLE_OCR_IMPORTED_EVENT'));
  assert.ok(timetableActionsSrc.includes('SCHEDULE_NOTICE_APPLIED_EVENT'));
  assert.ok(timetableChapterSrc.includes('resolveTimetableAddUnderlay'));
  assert.ok(timetableChapterSrc.includes("verificationTier !== 'provisional_freshman'"));
  assert.ok(timetableChapterSrc.includes("item.actionId === 'open-auth-gate'"));
  assert.ok(timetableChapterSrc.includes('buildCancelNoticeTimetableConfirmUnderlay'));
  assert.equal(SCHEDULE_NOTICE_APPLIED_EVENT, 'komanavi-schedule-notice-applied');
  assert.equal(TIMETABLE_OCR_IMPORTED_EVENT, 'komanavi-timetable-ocr-imported');
});
