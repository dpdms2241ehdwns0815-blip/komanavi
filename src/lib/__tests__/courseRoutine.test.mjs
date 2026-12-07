import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith('@/')) return nextResolve(specifier, context);
    const base = path.join(repoRoot, 'src', specifier.slice(2));
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return nextResolve(new URL(`file:///${candidate.replace(/\\/g, '/')}`).href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

const {
  buildCourseRoutineKey,
  buildCourseRoutineStorageKey,
  collectRetainedCourseKeys,
  computeEffectiveAbsences,
  computeTaskDDay,
  countUpcomingTasksWithin7Days,
  evaluateAttendanceState,
  parseCourseRoutineStore,
  pruneOrphanRoutineEntries,
  serializeCourseRoutineStore,
  shouldTriggerAttendanceRiskAlert,
  sortCourseTasks,
} = await import('../courseRoutine.ts');

const {
  buildAttendanceRiskMessage,
  computeAttendanceAlertNotificationId,
  computeTaskNotificationId,
  computeTaskReminderTriggerAt,
  notifyAttendanceRiskWarning,
  syncTaskReminderNotification,
} = await import('../taskNotifications.ts');

test('1. Attendance effective absence calculation converts 3 lates = 1 absence when enabled and evaluates safe/warning/danger', () => {
  assert.equal(computeEffectiveAbsences(1, 2, 3), 1);
  assert.equal(computeEffectiveAbsences(1, 3, 3), 2);
  assert.equal(computeEffectiveAbsences(1, 7, 3), 3);
  assert.equal(computeEffectiveAbsences(1, 7, 0), 1);

  const safeEval = evaluateAttendanceState({ absent: 1, late: 2, maxAbsences: 4, latePerAbsence: 3 });
  assert.equal(safeEval.effectiveAbsences, 1);
  assert.equal(safeEval.remainingAbsences, 3);
  assert.equal(safeEval.status, 'safe');
  assert.equal(safeEval.badgeText, '残り3回');

  const warnEval = evaluateAttendanceState({ absent: 2, late: 3, maxAbsences: 4, latePerAbsence: 3 });
  assert.equal(warnEval.effectiveAbsences, 3);
  assert.equal(warnEval.remainingAbsences, 1);
  assert.equal(warnEval.status, 'warning');
  assert.equal(warnEval.badgeText, 'あと1回');

  const dangerEval = evaluateAttendanceState({ absent: 3, late: 3, maxAbsences: 4, latePerAbsence: 3 });
  assert.equal(dangerEval.effectiveAbsences, 4);
  assert.equal(dangerEval.remainingAbsences, 0);
  assert.equal(dangerEval.status, 'danger');
  assert.equal(dangerEval.badgeText, '落単注意');

  // Toggle late conversion OFF moves back to safe/warning accordingly
  const lateOffEval = evaluateAttendanceState({ absent: 2, late: 5, maxAbsences: 4, latePerAbsence: 0 });
  assert.equal(lateOffEval.effectiveAbsences, 2);
  assert.equal(lateOffEval.status, 'safe');
});

test('2. Task D-Day labels, sorting (incomplete first by nearest dueAt, completed last), and 7-day cell badge count', () => {
  const now = new Date(2026, 4, 10, 12, 0, 0); // May 10, 2026 12:00 local

  const overdueDue = new Date(2026, 4, 10, 9, 0, 0).toISOString();
  const todayDue = new Date(2026, 4, 10, 23, 59, 0).toISOString();
  const tomorrowDue = new Date(2026, 4, 11, 18, 0, 0).toISOString();
  const day7Due = new Date(2026, 4, 17, 23, 59, 0).toISOString();
  const day8Due = new Date(2026, 4, 18, 10, 0, 0).toISOString();

  assert.equal(computeTaskDDay(overdueDue, now).label, '期限切れ');
  assert.equal(computeTaskDDay(todayDue, now).label, '今日締切');
  assert.equal(computeTaskDDay(tomorrowDue, now).label, 'あと1日');
  assert.equal(computeTaskDDay(day7Due, now).label, 'あと7日');
  assert.equal(computeTaskDDay(day8Due, now).label, 'あと8日');

  const courseKey = '立命館大学::code::CS101';
  const base = {
    courseKey,
    courseName: '情報工学入門',
    type: '課題',
    reminder: '24h',
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  const tasks = [
    { ...base, id: 't_done_soon', title: '完了済み', dueAt: todayDue, completed: true, completedAt: now.toISOString() },
    { ...base, id: 't_day8', title: '8日後', dueAt: day8Due, completed: false },
    { ...base, id: 't_day7', title: '7日後', dueAt: day7Due, completed: false },
    { ...base, id: 't_today', title: '今日', dueAt: todayDue, completed: false },
    { ...base, id: 't_tmrw', title: '明日', dueAt: tomorrowDue, completed: false },
    { ...base, id: 't_other', title: '別講義', courseKey: '立命館大学::code::ENG201', dueAt: tomorrowDue, completed: false },
  ];

  const sorted = sortCourseTasks(tasks);
  assert.deepEqual(
    sorted.map((t) => t.id),
    ['t_today', 't_tmrw', 't_other', 't_day7', 't_day8', 't_done_soon']
  );

  // Within 7 days for CS101 incomplete only: today + tomorrow + day7 = 3 (day8, completed, and ENG201 excluded)
  assert.equal(countUpcomingTasksWithin7Days(tasks, courseKey, now), 3);
});

test('3. Stable course keys survive OCR re-imports and orphan pruning removes only courses absent across all plans', () => {
  const original = { id: 'local_1', day: 0, period: 1, name: '線形代数', courseCode: 'MATH101', room: 'R1', prof: 'P1', credits: 2, colorIdx: 0, grade: 'A+', absences: 1, examInfo: '', reviews: [] };
  const reimportedWithNewUuid = { ...original, id: '9d8e7c6b-5a4f-4123-89ab-0123456789ab' };
  const removedCourse = { id: 'local_2', day: 2, period: 3, name: '経済学', room: 'R2', prof: 'P2', credits: 2, colorIdx: 1, grade: 'A', absences: 0, examInfo: '', reviews: [] };
  const planBKeeper = { id: 'b_1', day: 1, period: 2, name: '英語表現', courseCode: 'ENG102', room: 'R3', prof: 'P3', credits: 2, colorIdx: 2, grade: 'A', absences: 0, examInfo: '', reviews: [] };

  const mathKey = buildCourseRoutineKey(original, '立命館大学');
  assert.equal(mathKey, buildCourseRoutineKey(reimportedWithNewUuid, '立命館大学'));
  const econKey = buildCourseRoutineKey(removedCourse, '立命館大学');
  const engKey = buildCourseRoutineKey(planBKeeper, '立命館大学');

  const store = {
    version: 1,
    attendanceByCourse: {
      [mathKey]: { courseKey: mathKey, present: 4, late: 1, absent: 1, maxAbsences: 4, latePerAbsence: 3, updatedAt: '2026-04-10T00:00:00Z' },
      [econKey]: { courseKey: econKey, present: 2, late: 0, absent: 0, maxAbsences: 4, latePerAbsence: 3, updatedAt: '2026-04-10T00:00:00Z' },
      [engKey]: { courseKey: engKey, present: 3, late: 0, absent: 0, maxAbsences: 4, latePerAbsence: 3, updatedAt: '2026-04-10T00:00:00Z' },
    },
    tasks: [
      { id: 'task_math', courseKey: mathKey, courseName: '線形代数', title: '課題1', type: '課題', dueAt: '2026-05-01T14:59:00Z', reminder: '24h', completed: false, createdAt: '2026-04-10T00:00:00Z', updatedAt: '2026-04-10T00:00:00Z' },
      { id: 'task_econ', courseKey: econKey, courseName: '経済学', title: '削除される課題', type: 'テスト', dueAt: '2026-05-02T14:59:00Z', reminder: '3h', completed: false, createdAt: '2026-04-10T00:00:00Z', updatedAt: '2026-04-10T00:00:00Z' },
    ],
  };

  // Plan A replaced with reimported MATH101 (removing 経済学), Plan B still keeps 英語表現
  const retained = collectRetainedCourseKeys({ A: [reimportedWithNewUuid], B: [planBKeeper], C: [] }, '立命館大学');
  const pruned = pruneOrphanRoutineEntries(store, retained);
  assert.equal(pruned.changed, true);
  assert.deepEqual(pruned.removedTaskIds, ['task_econ']);
  assert.ok(pruned.store.attendanceByCourse[mathKey]);
  assert.ok(pruned.store.attendanceByCourse[engKey]);
  assert.equal(pruned.store.attendanceByCourse[econKey], undefined);
  assert.equal(pruned.store.tasks.length, 1);

  const key = buildCourseRoutineStorageKey('User-123@ritsumei.ac.jp', '2026-spring');
  assert.ok(key.startsWith('komanavi_course_routine_v1_'));
  const roundtrip = parseCourseRoutineStore(serializeCourseRoutineStore(pruned.store));
  assert.equal(roundtrip.tasks[0]?.id, 'task_math');
});

test('4. Local notification bridge avoids reserved ID 101, skips past reminders, and no-ops safely in non-native environments', async () => {
  const nid = computeTaskNotificationId('task_sample_123');
  assert.ok(Number.isInteger(nid) && nid >= 100_000 && nid !== 101);
  assert.equal(nid, computeTaskNotificationId('task_sample_123'));

  const now = new Date('2026-05-10T10:00:00.000Z');
  const futureDue = '2026-05-12T10:00:00.000Z';
  const trigger24 = computeTaskReminderTriggerAt(futureDue, '24h', now);
  const trigger3 = computeTaskReminderTriggerAt(futureDue, '3h', now);
  assert.equal(trigger24?.toISOString(), '2026-05-11T10:00:00.000Z');
  assert.equal(trigger3?.toISOString(), '2026-05-12T07:00:00.000Z');
  assert.equal(computeTaskReminderTriggerAt(futureDue, 'none', now), null);

  // Due 2 hours from now -> 24h & 3h reminders are already in the past -> null
  assert.equal(computeTaskReminderTriggerAt('2026-05-10T12:00:00.000Z', '24h', now), null);
  assert.equal(computeTaskReminderTriggerAt('2026-05-10T12:00:00.000Z', '3h', now), null);

  // Should cleanly return false without throwing on Node / web runtime
  const ok = await syncTaskReminderNotification({
    id: 'task_sample_123',
    courseKey: 'k1',
    courseName: 'テスト',
    title: '提出',
    type: '課題',
    dueAt: futureDue,
    reminder: '24h',
    completed: false,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  });
  assert.equal(ok, false);
});

test('5. Absence risk warning fires strictly when crossing into or worsening warning/danger state', async () => {
  const courseKey = 'ritsumei::code::LAW101';
  const safe0 = evaluateAttendanceState({ absent: 0, late: 0, maxAbsences: 4, latePerAbsence: 3 });
  const safe1 = evaluateAttendanceState({ absent: 1, late: 0, maxAbsences: 4, latePerAbsence: 3 });
  const safe2Late2 = evaluateAttendanceState({ absent: 2, late: 2, maxAbsences: 4, latePerAbsence: 3 });
  const warnFromLate = evaluateAttendanceState({ absent: 2, late: 3, maxAbsences: 4, latePerAbsence: 3 });
  const danger4 = evaluateAttendanceState({ absent: 4, late: 0, maxAbsences: 4, latePerAbsence: 3 });
  const danger5 = evaluateAttendanceState({ absent: 5, late: 0, maxAbsences: 4, latePerAbsence: 3 });

  assert.equal(shouldTriggerAttendanceRiskAlert(courseKey, safe0, safe1).shouldAlert, false);
  const lateCross = shouldTriggerAttendanceRiskAlert(courseKey, safe2Late2, warnFromLate);
  assert.equal(lateCross.shouldAlert, true);
  assert.equal(lateCross.severity, 'warning');
  assert.equal(lateCross.sourceRef, `attendance_risk_${courseKey}_warning_3`);

  const dangerCross = shouldTriggerAttendanceRiskAlert(courseKey, warnFromLate, danger4);
  assert.equal(dangerCross.shouldAlert, true);
  assert.equal(dangerCross.severity, 'danger');
  assert.equal(dangerCross.sourceRef, `attendance_risk_${courseKey}_danger_4`);

  const dangerDeepen = shouldTriggerAttendanceRiskAlert(courseKey, danger4, danger5);
  assert.equal(dangerDeepen.shouldAlert, true);
  assert.equal(dangerDeepen.severity, 'danger');

  // Improving (decrementing) attendance must NOT re-trigger alerts
  assert.equal(shouldTriggerAttendanceRiskAlert(courseKey, danger4, warnFromLate).shouldAlert, false);

  const aid = computeAttendanceAlertNotificationId(courseKey);
  assert.ok(aid >= 50_000 && aid < 99_000 && aid !== 101);

  const warnMsg = buildAttendanceRiskMessage('憲法学I', warnFromLate);
  assert.ok(warnMsg.title.includes('欠席警戒') && warnMsg.body.includes('3/4回'));

  const dangerMsg = buildAttendanceRiskMessage('憲法学I', danger4);
  assert.ok(dangerMsg.title.includes('落単危険') && dangerMsg.body.includes('4/4回'));

  assert.equal(
    await notifyAttendanceRiskWarning({ courseKey, courseName: '憲法学I', evaluation: warnFromLate }),
    false
  );
});
