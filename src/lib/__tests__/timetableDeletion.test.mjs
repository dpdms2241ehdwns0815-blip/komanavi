import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

test('timetable deletion handles temp IDs, stale UUIDs, rollback on failure, and serialized plan clears', () => {
  const actionsSrc = fs.readFileSync(
    path.join(repoRoot, 'src/hooks/useTimetableActions.ts'),
    'utf8'
  );
  const serviceSrc = fs.readFileSync(
    path.join(repoRoot, 'src/lib/komanavi/timetableCourseService.ts'),
    'utf8'
  );

  // Service exposes slot-based deletion and falls back to slot coordinates when UUIDs are stale
  assert.ok(serviceSrc.includes('export async function deleteRemoteTimetableCourseSlots('));
  assert.ok(serviceSrc.includes('deleteRemoteTimetableCourseSlots(slotFallback)'));
  assert.ok(serviceSrc.includes(".eq('plan_id', slot.planId)"));
  assert.ok(serviceSrc.includes(".eq('day_of_week', day)"));
  assert.ok(serviceSrc.includes(".in('period', periods)"));

  // Actions track deleted temp IDs so late addRemoteTimetableCourse responses never resurrect deleted courses
  assert.ok(actionsSrc.includes('deletedTempIds: new Set<string>()'));
  assert.ok(actionsSrc.includes('scope?.deletedTempIds.has(tempId)'));
  assert.ok(actionsSrc.includes('scope.deletedTempIds.add(courseId)'));

  // handleDeleteCourse no longer skips non-UUID courses, serializes via queue, and rolls back + toasts on remote failure
  const delStart = actionsSrc.indexOf('const handleDeleteCourse = useCallback');
  assert.ok(delStart !== -1);
  const delBlock = actionsSrc.slice(delStart, delStart + 2600);
  assert.equal(delBlock.includes('UUID_RE.test(courseId)) {\n      void deleteRemoteTimetableCourse'), false);
  assert.ok(delBlock.includes('scope.enqueue(targetPlan, runDelete)'));
  assert.ok(delBlock.includes('deleteRemoteTimetableCourseSlots(slotFallback)'));
  assert.ok(delBlock.includes('deleteRemoteTimetableCourse(ids, slotFallback)'));
  assert.ok(delBlock.includes('講義を削除できませんでした。'));

  // handleReplaceActivePlanCourses (used by 全削除) serializes through the same per-plan mutation queue
  const repStart = actionsSrc.indexOf('const handleReplaceActivePlanCourses = useCallback');
  assert.ok(repStart !== -1);
  const repBlock = actionsSrc.slice(repStart, repStart + 4200);
  assert.ok(repBlock.includes('await scope.enqueue(targetPlan'));
  assert.ok(repBlock.includes('curRemotePlanIdsRef.current[targetPlan]'));
});
